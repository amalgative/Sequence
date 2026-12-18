import { create } from "zustand";
import { recentLoad, recentSave } from "../ipc/commands";
import { useSettingsStore } from "./settingsStore";

/** A recently-opened `.ammg` programme, most-recent first in the list. */
export interface RecentFile {
  path: string; // where the file lives
  name: string; // display filename
  openedAt: number; // epoch ms of the most recent open
  pinned?: boolean;
}

/**
 * How many entries the Open Recent list keeps, when nobody has said otherwise.
 *
 * ⚠⚠ **This used to BE the cap, and that was the whole defect.** The list was
 * persisted and worked; only the number was unauthorable, so `PLANNED_SECTIONS`
 * carried a row telling people the list "keeps a fixed twelve". Its own
 * engineering note had already worked out the fix — *"what is needed is a field
 * to make the cap authorable, not the persistence"* — and nobody had done it.
 *
 * ⚠ It stays exported as the DEFAULT, which is what `schema.ts` parses to when
 * a settings file has no opinion. It is no longer read as the cap.
 */
export const RECENT_LIMIT = 12;

/**
 * The live cap.
 *
 * ⚠ Read at CALL TIME rather than captured, because a person can change it in
 * Settings while the app is running and the next open must honour the new
 * value, not the one in force when this module loaded.
 *
 * ⚠ `getState()` rather than the hook — this is store code, not a component,
 * and subscribing here would be a re-render nobody asked for.
 */
function recentLimit(): number {
  return useSettingsStore.getState().settings.files.recentLimit;
}

interface RecentFilesStore {
  recent: RecentFile[];
  /** Record an open (moves an existing path to the front, dedups, caps). */
  record: (file: { path: string; name: string }) => void;
  /** Pin or unpin a recent file so it stays at the top of the Start Screen list. */
  togglePin: (path: string) => void;
  /** Drop a single entry by path. */
  remove: (path: string) => void;
  /** Clear the whole list. */
  clear: () => void;
  /** Replace the list wholesale (used when hydrating from disk). */
  hydrate: (recent: RecentFile[]) => void;
}

/**
 * The Open Recent list — most-recent first.
 *
 * ⚠ FORKED from the editor and left unwired since Phase 0, which is why its
 * comments described PDFs and `.amed` files. Now populated by open and save-as
 * and read by File ▸ Open Recent.
 *
 * Persisted through `ipc/commands`' `recentLoad`/`recentSave` — the config dir
 * on desktop, localStorage in the browser. The whole chain (Rust commands, IPC
 * helpers, this store) existed from Phase 0 with nothing joining it up.
 */
/**
 * Write the list through to disk.
 *
 * ⚠ Fire-and-forget, and deliberately so: a recent-files list is a convenience,
 * and a failed write must not interrupt the open that triggered it. The cost of
 * losing it is one menu being short next launch.
 */
function persist(recent: RecentFile[]): void {
  void recentSave(JSON.stringify(recent)).catch(() => {});
}

/**
 * Is this one entry off disk a usable one?
 *
 * ⚠⚠ **EXPORTED SO IT CAN BE TESTED, and it was inline until 2026-09-01.** Two
 * mutations of it survived sweep fourteen: inverting every `typeof` accepts only
 * MALFORMED entries, and `&&` → `||` accepts an entry with any ONE of the three
 * fields. **A guard over data read from disk that nothing tests is the shape
 * `collabStore.onHistory` has too** — both exist precisely because the value
 * crossed a boundary, and neither was exercised.
 *
 * ⚠ `openedAt` is checked as a NUMBER rather than merely present: the list sorts
 * on it, and a string there sorts lexically — `"9"` after `"10"` — which is a
 * recent-files list in an order nobody can explain.
 */
export function isRecentFile(r: unknown): r is RecentFile {
  const v = r as RecentFile | null | undefined;
  return typeof v?.path === "string" && typeof v?.name === "string" && typeof v?.openedAt === "number";
}

/** Read the list back at boot. Anything unparseable is treated as no list. */
export async function hydrateRecentFiles(): Promise<void> {
  try {
    const json = await recentLoad();
    if (!json) return;
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return;
    useRecentFilesStore.getState().hydrate(parsed.filter(isRecentFile));
  } catch {
    // A corrupt recent.json is not worth a broken launch.
  }
}

export const useRecentFilesStore = create<RecentFilesStore>((set) => ({
  recent: [],
  record: ({ path, name }) =>
    set((s) => {
      const prev = s.recent.find((r) => r.path === path);
      const recent = [
        { path, name, openedAt: Date.now(), ...(prev?.pinned ? { pinned: true } : {}) },
        ...s.recent.filter((r) => r.path !== path),
      ].slice(0, recentLimit());
      persist(recent);
      return { recent };
    }),
  togglePin: (path) =>
    set((s) => {
      const recent = s.recent.map((r) => (r.path === path ? { ...r, pinned: !r.pinned } : r));
      persist(recent);
      return { recent };
    }),
  remove: (path) =>
    set((s) => {
      const recent = s.recent.filter((r) => r.path !== path);
      persist(recent);
      return { recent };
    }),
  clear: () => {
    persist([]);
    return set({ recent: [] });
  },
  hydrate: (recent) => set({ recent: recent.slice(0, recentLimit()) }),
}));
