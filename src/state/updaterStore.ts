import { create } from "zustand";
import { IDLE, shouldCheck, type UpdateState } from "../updater/core/policy";
import type { UpdaterHost } from "../updater/core/host";

/**
 * The update flow's live state — ported from Redline's `main:src/state/
 * updaterStore.ts`, 2026-09-14. Body byte-identical below bar the default host.
 *
 * ⚠ The DECISIONS live in the vendored `updater/core/policy.ts` and are pure; this holds the
 * result and calls the host.
 *
 * ⛔⛔ **THE HOST IS INJECTED, WHERE REDLINE IMPORTS IT — AND THAT IS THE LAYERING, NOT A
 * PREFERENCE.** Their store imports `redlineUpdaterHost` directly. Sequence's host lives in `ui/`
 * (the vendored `updater/` tree may import nothing of ours, so the seam has to sit on our side),
 * and `architecture.test.ts` gives `state` no `ui` — importing it would be a CYCLE, since `ui`
 * already imports `state`.
 *
 * ▶▶ So the default host is one that cannot do anything, and `ui` calls `setHost` at startup.
 * ⚠⚠ **A forgotten injection is SILENT** — the app would simply never find an update — so
 * `src/updaterWiring.test.ts` pins that something actually injects it.
 */

/**
 * The default: a host that reports it cannot self-update.
 *
 * ⚠ `isSupported: false` is the SAFE value, the same direction `unknown` is for an install source.
 * A default that claimed support would offer "Install and restart" before anything was wired.
 */
const NO_HOST: UpdaterHost = {
  isSupported: () => false,
  check: async () => null,
  download: async () => {},
  installAndRestart: async () => {
    throw new Error("no updater host has been installed");
  },
};

interface UpdaterStore extends UpdateState {
  readonly host: UpdaterHost;
  /** Run a check. `explicit` is a user-initiated one, which reports either way. */
  runCheck(now: number, autoCheck: boolean, explicit?: boolean): Promise<void>;
  startDownload(): Promise<void>;
  dismiss(): void;
  reset(): void;
  /** Tests and probes only: swap the platform seam. */
  setHost(host: UpdaterHost): void;
}

export const useUpdaterStore = create<UpdaterStore>((set, get) => ({
  ...IDLE,
  host: NO_HOST,

  async runCheck(now, autoCheck, explicit = false) {
    const s = get();
    if (!s.host.isSupported()) return;
    /**
     * ⚠⚠ The IN-FLIGHT guard binds an explicit check too (Draft's defect, found
     * by using the app): Help ▸ Check for Updates… on a finished download threw
     * the download away. The caller still reads the state back and reports it.
     */
    if (s.stage === "checking" || s.stage === "downloading" || s.stage === "ready") return;
    // ⚠ The interval and the switch govern only the SILENT check.
    if (!explicit && !shouldCheck(now, s, autoCheck)) return;

    set({ stage: "checking", error: null });
    try {
      const offer = await s.host.check();
      if (!offer) {
        set({ stage: "idle", version: null, notes: null, firstSeenMs: null, lastCheckedMs: now });
        return;
      }
      const sameOffer = get().version === offer.version && get().firstSeenMs !== null;
      set({
        stage: "available",
        version: offer.version,
        notes: offer.notes,
        bytesTotal: offer.bytes,
        bytesDone: 0,
        error: null,
        firstSeenMs: sameOffer ? get().firstSeenMs : now,
        lastCheckedMs: now,
      });
    } catch (e) {
      // ⚠ A failed check keeps `lastCheckedMs` moving, or an offline machine retries every tick.
      set({ stage: "error", error: String(e), lastCheckedMs: now });
    }
  },

  async startDownload() {
    const s = get();
    if (s.stage !== "available") return;
    set({ stage: "downloading", bytesDone: 0 });
    try {
      await s.host.download((done, total) => set({ bytesDone: done, bytesTotal: total }));
      set({ stage: "ready" });
    } catch (e) {
      set({ stage: "error", error: String(e) });
    }
  },

  /** "Later" — closes the panel and NOTHING else; the offer and its clock stand. */
  dismiss() {
    /* intentionally empty */
  },

  reset() {
    set({ ...IDLE });
  },

  setHost(host) {
    set({ ...IDLE, host });
  },
}));

// Dev-only handle, matching `__sqStore`, `__sqCollab`, `__sqOutput` and the rest.
//
// ⚠⚠ **It exists because the update flow could not be DRIVEN.** Nothing in a dev build can make
// `stage` become `available`: reaching it needs a real signed release on `dl.amalgative.com` and a
// Tauri host, so the status-bar indicator and §5's panel were unreachable from a browser and the
// only "proof" they worked was that the source said so. That is the exact failure this whole
// surface exists to fix — parts that are individually correct and never once looked at.
//
// ⚠ `import()`ing this module from a console gives a SECOND store instance with its own stage,
// which a probe reads as the feature being broken. This handle is the one the app uses.
//
// ⚠ `import.meta.env` is Vite's and does not exist in Node, so it is PROBED rather than read —
// `state/` is reachable from the conductor, which the server dispatches headlessly.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqUpdater?: unknown }).__sqUpdater = useUpdaterStore;
}
