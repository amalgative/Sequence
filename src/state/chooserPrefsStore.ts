/**
 * What the file chooser remembers between sessions — favourites and the folder
 * to open in.
 *
 * ⚠⚠ **A config blob, NOT a §18 setting**, and that is deliberate.
 * `settingsTree.test.ts` reads `spec.md` §18.2.1 and fails unless every
 * specified section is rendered or listed in `PLANNED_SECTIONS` — so a setting
 * is a SPEC change and an entry in a tree a person browses. Where a dialog last
 * pointed is not a preference anybody goes looking for; it is dialog state that
 * happens to outlive the window. `resourcePoolStore` is the precedent for the
 * mechanism.
 *
 * ⚠ Favourites are persisted rather than held in memory because the chooser
 * offers an add/remove control for them. An unpersisted favourite would be a
 * control that appears to work and forgets — `schema.ts`'s "a switch wired to
 * nothing is worse than a missing feature", arriving through the back door.
 */

import { create } from "zustand";
import { configLoad, configSave } from "../ipc/commands";

/** The workspace-level blob name. Lowercase slug — the Rust side validates it. */
const CONFIG_NAME = "file-chooser";

/**
 * ⚠⚠ **`workingFolder` was deleted from here on 2026-08-13, unused.** It was
 * stored, persisted and hydrated, and `FileChooser` read it as the middle rung
 * of "last used → working folder → home" — but **nothing in Sequence ever called
 * `setWorkingFolder`**, so it was permanently `""` and that rung could never
 * fire.
 *
 * ⚠ Draft has the control this port left behind: a `workingFolderCommand` that
 * asks for a folder and stores it. Editor does not wire it either, so the gap
 * arrived WITH the chooser rather than being lost here.
 *
 * ⚠ Deleted rather than wired, on the owner's call. There was no switch on
 * screen — only dead code behind one — and Sequence has no project-folder concept
 * for a working folder to mean. `FileChooser`'s prop stays optional and
 * untouched, because Draft uses it; Sequence simply passes nothing.
 */
interface Persisted {
  favourites: string[];
}

/**
 * ⚠ Fire-and-forget, on `resourcePoolStore.persist`'s precedent: persisting is a
 * side effect of editing, not part of it, and a failed write must not roll back
 * what the person can already see.
 */
async function persist(state: Persisted): Promise<void> {
  try {
    await configSave(CONFIG_NAME, JSON.stringify(state));
  } catch {
    // Nothing actionable — the choice is still live in this session.
  }
}

interface ChooserPrefsState extends Persisted {
  setFavourites: (next: string[]) => void;
  /** Read the workspace blob. Called once at startup. */
  hydrate: () => Promise<void>;
}

/**
 * The favourites a stored blob can contribute — strings only.
 *
 * ⚠⚠ **EXPORTED SO IT CAN BE TESTED, and it was inline until 2026-09-01**, where
 * a mutation of it survived the whole suite. The store's own comment says why it
 * exists: *"this blob is a file on disk and a hand-edited one must not put
 * `undefined` into a path list the chooser will call `isDir` on."* Inverting the
 * `typeof` keeps exactly the entries that are NOT strings — **the list becomes
 * the junk it was written to exclude**, and the chooser then calls `isDir` on
 * every one of them.
 *
 * ⚠ A non-array is `[]` rather than a throw: a corrupt blob costs the memory,
 * never the launch.
 */
export function usableFavourites(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((p): p is string => typeof p === "string") : [];
}

export const useChooserPrefsStore = create<ChooserPrefsState>((set) => ({
  favourites: [],

  setFavourites: (next) => {
    set({ favourites: next });
    void persist({ favourites: next });
  },

  hydrate: async () => {
    try {
      const raw = await configLoad(CONFIG_NAME);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<Persisted>;
      set({
        // ⚠ Filtered to strings rather than trusted: this blob is a file on
        // disk and a hand-edited one must not put `undefined` into a path list
        // the chooser will call `isDir` on.
        favourites: usableFavourites(parsed.favourites),
      });
    } catch {
      // A corrupt blob is not worth failing a launch over — the chooser simply
      // starts with no memory, which is its first-run state anyway.
    }
  },
}));
