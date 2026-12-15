import { create } from "zustand";

/**
 * The board's two axes (§6.3) — which column makes the lanes, and what makes the swimlanes: nothing,
 * a column, or the PEOPLE on each task (0.6.6).
 *
 * ⚠ Here rather than in `BoardView`'s own state so the conductor's `board.setLanes`,
 * `board.setSwimlanes` and `board.moveCard` read and set the same choice the screen shows — an
 * agent's "swimlanes by person" and the menu's must be one setting, not two.
 *
 * ⚠⚠ **Saved with a view** (§6.8: a view carries its type-specific settings). `saveView` records
 * them and `applyView` restores them through `state/savedViewSettings.ts`, which translates these
 * strings to the file's `board` shape (`model/view.ts`). That key was taught to 0.6.5 before it
 * shipped (ruled 2026-10-21), so it rides under schema 9 with no number of its own and a 0.6.5 user
 * saving a 0.6.6 file keeps it. ⚠ `PEOPLE_SWIMLANES` never reaches the file — it becomes
 * `{ by: "people" }` there, so no column id can be mistaken for it.
 */

/** The swimlane choice that means "the people on each task", not a column. */
export const PEOPLE_SWIMLANES = "@people";

interface BoardViewState {
  /** The lane column's id, or null for the first column that can be lanes. */
  lanesBy: string | null;
  /** "" for none, a column id, or `PEOPLE_SWIMLANES`. */
  swimlanesBy: string;
  setLanesBy: (columnId: string | null) => void;
  setSwimlanesBy: (by: string) => void;
}

export const useBoardViewStore = create<BoardViewState>((set) => ({
  lanesBy: null,
  swimlanesBy: "",
  setLanesBy: (lanesBy) => set((s) => ({ lanesBy, swimlanesBy: s.swimlanesBy === lanesBy ? "" : s.swimlanesBy })),
  setSwimlanesBy: (swimlanesBy) => set({ swimlanesBy }),
}));

// ⚠ A probe handle, dev builds only, like `__sqResourceLoad`.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqBoardView?: unknown }).__sqBoardView = useBoardViewStore;
}
