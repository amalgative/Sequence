/**
 * §11's QUESTIONS — what automation is waiting to ask a person.
 *
 * - **Paused runs** (§11.1): a rule that would act on more than N rows at once pauses and asks.
 * - **Catch-up** (owner's ruling, 2026-09-24): time-based rules that came due while the app was
 *   closed are listed on open — "3 rules came due while this was closed. Run them now?" — and
 *   nothing runs until the person answers.
 *
 * ⚠ Held HERE rather than on the sheet: a question is about this session, not the programme. The
 * sheet keeps the ANSWER — every pause, decline, skip and run lands in the rule's history — so a
 * question lost by closing the app is still on record as asked and never answered.
 */

import { create } from "zustand";

export interface PausedRun {
  id: string;
  ruleId: string;
  ruleName: string;
  rows: string[];
  cause: string;
  depth: number;
  chain: string[];
  /** Time-based runs carry the clock they would advance. */
  through: number | null;
  at: number;
  /** What it would do, in words — the rule's sentence. */
  sentence: string;
}

export interface CatchUpItem {
  ruleId: string;
  ruleName: string;
  sentence: string;
  /** How many times it came due (recurring), or how many rows' dates were reached. */
  count: number;
  /** "came due 3 times" / "4 rows reached Finish". */
  summary: string;
  lastDue: number;
  through: number;
  rows: string[];
}

interface AutomationState {
  paused: PausedRun[];
  /** `null` when nothing is being asked. */
  catchUp: CatchUpItem[] | null;
  addPaused: (p: PausedRun) => void;
  removePaused: (id: string) => void;
  setCatchUp: (items: CatchUpItem[] | null) => void;
  clear: () => void;
}

export const useAutomationStore = create<AutomationState>((set) => ({
  paused: [],
  catchUp: null,
  addPaused: (p) => set((s) => ({ paused: [...s.paused, p] })),
  removePaused: (id) => set((s) => ({ paused: s.paused.filter((p) => p.id !== id) })),
  setCatchUp: (items) => set({ catchUp: items && items.length ? items : null }),
  clear: () => set({ paused: [], catchUp: null }),
}));

// ⚠ A probe handle, dev builds only, like `__sqNotice`: importing this module from a page gives a
//   SECOND instance after any hot update, whose writes go nowhere.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqAutomation?: typeof useAutomationStore }).__sqAutomation = useAutomationStore;
}
