import { create } from "zustand";

/**
 * The Find and replace dialog's on-screen state, and the cells it is highlighting in the grid.
 *
 * ⚠ Nothing here is a preference or part of the file: what somebody last searched for is not
 * written to the schedule, and the highlight goes when the dialog closes.
 */

export type FindScope = "all" | "columns" | "selection";

/** What the dialog opens with — `edit.findReplace` may fill any of it in. */
export interface FindPrefill {
  find?: string;
  replace?: string;
  matchCase?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
  scope?: FindScope;
}

/** A cell, as the grid keys it. */
export const cellKey = (rowId: string, columnId: string) => `${rowId}|${columnId}`;

interface FindReplaceUi {
  open: boolean;
  /** Bumped on every open, so an already-open dialog re-reads `prefill` and takes focus. */
  openCount: number;
  prefill: FindPrefill;
  /** Every matching cell, for the grid to tint. Empty when nothing is being searched. */
  matches: ReadonlySet<string>;
  /** The match the person last stepped to. */
  current: string | null;
  show: (prefill?: FindPrefill) => void;
  hide: () => void;
  highlight: (matches: ReadonlySet<string>, current: string | null) => void;
}

const NONE: ReadonlySet<string> = new Set();

export const useFindReplaceStore = create<FindReplaceUi>((set) => ({
  open: false,
  openCount: 0,
  prefill: {},
  matches: NONE,
  current: null,
  show: (prefill) => set((s) => ({ open: true, openCount: s.openCount + 1, prefill: prefill ?? {} })),
  // ⚠ The highlight goes WITH the dialog — tinted cells nobody can explain are worse than none.
  hide: () => set({ open: false, matches: NONE, current: null }),
  highlight: (matches, current) => set({ matches, current }),
}));
