/**
 * Whether this person has seen the welcome tour (`ui/tour.ts`).
 *
 * ⚠⚠ **A config blob, NOT a setting** — `chooserPrefsStore`'s reasoning exactly. A setting is a
 * spec row and an entry in a tree a person browses (§18.2's "no hidden settings"); "you have already
 * been shown round" is not a preference anybody goes looking for. It is written to the OS config
 * directory on the desktop and to `localStorage` only in the browser — `configSave`'s own split.
 *
 * ## ⚠⚠ AN EXISTING INSTALL IS NOT A FIRST LAUNCH
 *
 * The blob is new, so every install that predates it has none — and reading "no blob" as "never
 * seen" would put a first-run tour in front of everyone who upgrades. The tour is for the FIRST
 * launch (2026-10-03). So a missing blob beside a non-empty Open Recent list — somebody who
 * has already opened schedules here — counts as seen, and is written down so the answer does not
 * change if they later clear that list. Help ▸ Take the tour is still there for them.
 *
 * ⚠ The disk is reached through an injected `TourIo`, so the round trip can be tested: this suite
 * has no `localStorage` and no Tauri, and a store test through `configLoad` would read `null`
 * whatever the code did (`permissionsRoundTrip.test.ts` records a test that passed that way).
 */

import { create, type StoreApi, type UseBoundStore } from "zustand";
import { configLoad, configSave, recentLoad } from "../ipc/commands";
import { isRecentFile } from "./recentFilesStore";

/** The blob's name. Lowercase slug — the Rust side validates it (`configName.test.ts`). */
const CONFIG_NAME = "welcome-tour";

export interface TourIo {
  load: () => Promise<string | null>;
  save: (json: string) => Promise<void>;
  /** The raw Open Recent list, for telling an existing install from a new one. */
  loadRecent: () => Promise<string | null>;
}

export const DISK_IO: TourIo = {
  load: () => configLoad(CONFIG_NAME),
  save: (json) => configSave(CONFIG_NAME, json),
  loadRecent: () => recentLoad(),
};

export interface TourStoreState {
  seen: boolean;
  /** The disk has been read. ⚠ Until then `seen: false` means "not known", not "not seen". */
  hydrated: boolean;
  hydrate: () => Promise<void>;
  markSeen: () => void;
}

/** Did a stored blob record the tour as seen? A hand-edited or corrupt blob reads as not seen. */
export function seenFromBlob(raw: string | null): boolean {
  if (!raw) return false;
  try {
    return (JSON.parse(raw) as { seen?: unknown }).seen === true;
  } catch {
    return false;
  }
}

/**
 * Does the stored Open Recent list name at least one file? Read through `isRecentFile`, the list's
 * own guard, so a list the menu would show as empty is not history here either. Unreadable is "no".
 */
export function hasRecentHistory(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) && parsed.some(isRecentFile);
  } catch {
    return false;
  }
}

export function createTourStore(io: TourIo): UseBoundStore<StoreApi<TourStoreState>> {
  /**
   * ⚠ Fire-and-forget, on `chooserPrefsStore.persist`'s precedent: a failed write must not bring
   * the tour back on screen in THIS session — it is closed, and the person closed it.
   */
  const persist = async () => {
    try {
      await io.save(JSON.stringify({ seen: true }));
    } catch {
      // Nothing actionable — at worst the tour is offered once more on the next launch.
    }
  };

  return create<TourStoreState>((set, get) => ({
    seen: false,
    hydrated: false,

    hydrate: async () => {
      let seen = false;
      try {
        seen = seenFromBlob(await io.load());
        if (!seen && hasRecentHistory(await io.loadRecent())) {
          seen = true;
          void persist();
        }
      } catch {
        // ⚠ A read that FAILS is not a first launch either: offering the tour to everyone whose
        // config directory is unreadable would repeat it every launch, since the write fails too.
        seen = true;
      }
      // ⚠ A dismissal that landed while the read was in flight wins — never un-see.
      set({ seen: seen || get().seen, hydrated: true });
    },

    markSeen: () => {
      set({ seen: true });
      void persist();
    },
  }));
}

export const useTourStore = createTourStore(DISK_IO);

/**
 * The one door into the tour — `ui/updatePanelSurface.ts`'s shape, for its reason: the tour's open
 * state belongs to `App`, and the conductor's `help.tour` (behind Help ▸ Take the tour) cannot reach
 * into a component. ⚠ Here in `state/` rather than beside the tour in `ui/`, because the conductor
 * may not import `ui/` (`architecture.test.ts`). Unset — a test, or before `App` mounts — opening
 * reports `false` rather than throwing.
 */
let openImpl: (() => void) | null = null;

export function setOpenTour(fn: (() => void) | null): void {
  openImpl = fn;
}

export function openTour(): boolean {
  if (!openImpl) return false;
  openImpl();
  return true;
}
