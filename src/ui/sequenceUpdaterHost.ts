import { check as tauriCheck } from "@tauri-apps/plugin-updater";
import { hasTauri, installSource } from "../ipc/commands";
import { asSource } from "./installSource";
import type { InstallSource, UpdateOffer, UpdaterHost } from "../updater/core/host";

/**
 * Sequence's implementation of the update seam.
 *
 * ⛔⛔ **PORTED FROM Redline's `main:src/updater/redlineUpdaterHost.ts`, 2026-09-14.
 * Everything below this block is byte-identical to theirs except the exported name**, which is how
 * it stays diffable — theirs descends from Draft's `26bca893`, and all three should agree about
 * what "check, download, install" means. Sequence's notes go HERE and nowhere below.
 * ⚠ The one line: Redline CASTS the ipc result to `InstallSource`; Sequence validates it,
 * because the list exists precisely because Rust can answer something unknown.
 *
 * ⛔⛔ **IT LIVES IN `ui/`, NOT IN `updater/`, AND THAT IS ARCHITECTURE RATHER THAN TASTE.**
 * `src/updater/` is the VENDORED module from `amalgative-support`, and `architecture.test.ts`
 * gives it `updater: []` — it may import NOTHING of ours. Its own comment says why: *"if this
 * list ever needs an entry, that is a finding, not a fix — a vendored module reaching into its
 * host's layers is the fork rotting in place."* I put this file there first and the dependency
 * rule caught it within the minute. The seam belongs on our side of the line, beside
 * `UpdatesSettings.tsx`, which the same file already records as the updater's seam.
 *
 * ⚠ The endpoint and public key live in `tauri.conf.json` (`plugins.updater`), not here.
 * `src/updaterConfig.test.ts` pins them against what `publish.mjs` actually writes, so the updater
 * cannot end up fetching a URL nobody publishes and reporting "up to date" forever.
 *
 * ⚠⚠ **NOTHING IN THIS REPOSITORY CAN RUN THIS.** `check()` needs the Tauri runtime, and `npm test`
 * has no Tauri and no cargo. `isSupported()` returning `hasTauri()` is what keeps that honest: in a
 * browser dev build the UI must ask rather than assume, or it would offer "Install and restart" for
 * something it cannot do.
 */

/** The pending update, held between `check()` and `download()` — a Tauri HANDLE. */
let pending: Awaited<ReturnType<typeof tauriCheck>> | null = null;

/** ⚠ Starts at the SAFE value: `unknown` withholds the install button. */
let cachedSource: InstallSource = "unknown";

/** Read the install source once, at startup (the panel needs it during render). */
export async function primeInstallSource(): Promise<void> {
  if (!hasTauri()) return;
  try {
    // ⚠ VALIDATED, not cast — `installSource()` returns a bare string and the Rust side may
    // say something this build has never heard of. See `installSource.ts`.
    cachedSource = asSource(await installSource());
  } catch {
    // ⚠ Left at `unknown`. A failed read must not become a self-updating source.
  }
}

export const sequenceUpdaterHost: UpdaterHost = {
  isSupported: () => hasTauri(),
  installSource: () => cachedSource,

  async check(): Promise<UpdateOffer | null> {
    if (!hasTauri()) return null;
    pending = await tauriCheck();
    if (!pending) return null;
    // The static manifest carries no length; the download response supplies it.
    return { version: pending.version, notes: pending.body ?? null, bytes: null };
  },

  async download(onProgress) {
    if (!pending) throw new Error("no update has been checked for");
    let done = 0;
    let total: number | null = null;
    await pending.download((ev) => {
      if (ev.event === "Started") total = ev.data.contentLength ?? null;
      else if (ev.event === "Progress") {
        done += ev.data.chunkLength;
        onProgress(done, total);
      } else if (ev.event === "Finished" && total !== null) onProgress(total, total);
    });
  },

  /**
   * ⚠⚠ `install()` does NOT restart on Linux or macOS (Draft read the plugin: the
   * `exit` is in the Windows branch, after the installer is launched). So relaunch
   * explicitly — `process:allow-restart` is granted in `capabilities/default.json`.
   * On Windows the installer has already ended this process, and relaunch never runs.
   */
  async installAndRestart() {
    if (!pending) throw new Error("no update has been downloaded");
    await pending.install();
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  },
};
