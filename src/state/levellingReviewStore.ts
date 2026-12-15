import { create } from "zustand";
import type { Sheet } from "../model";
import type { Baseline } from "../model/baseline";
import type { Resource } from "../model/resource";
import type { ScheduleResult } from "../engine/schedule/types";
import { selectionWithResult, type LevellingOptions, type LevellingProposal, type LevellingSelection } from "../engine/levelling";

/**
 * The levelling review (0.6.6, "Levelling you approve") — §7.6's proposal while a person is
 * looking at it: the options it was made with, which moves are ticked, and what the ticked set
 * would do to the finish and to the Gantt.
 *
 * ⚠ Holds a proposal and the person's choices, never an edit. Nothing here touches the schedule:
 * applying goes through `schedule.levelApply`, the one path that writes, as ONE undo step.
 *
 * ⚠⚠ **The proposal is tied to the sheet it was made against** (`basis.sheet`, by identity). The
 * Gantt draws the ghost bars and the load chart the proposed load only while that is still the
 * sheet on screen: an edit made while reviewing — a colleague's arriving, an undo, opening a
 * scenario — makes the proposal about a schedule that no longer exists, and the review asks for a
 * fresh one (keeping the person's ticks for the moves that are still proposed).
 */

/** The review's options, in the conductor's terms — `schedule.levelPropose`'s params. */
export interface LevelReviewOptions {
  /** Keep the finish date: move tasks only within their float (§7.6's default). */
  withinFloatOnly: boolean;
  /** People to level; empty is everyone. */
  resourceIds: string[];
  /** The only tasks that may move; empty is any. */
  rowIds: string[];
  /** A number column: lower is protected. null is "most float moves first". */
  priorityColumnId: string | null;
  windowFrom: string | null;
  windowTo: string | null;
}

export const DEFAULT_REVIEW_OPTIONS: LevelReviewOptions = {
  withinFloatOnly: true,
  resourceIds: [],
  rowIds: [],
  priorityColumnId: null,
  windowFrom: null,
  windowTo: null,
};

/** The options as `proposeLevelling` reads them — the window only when BOTH ends are given. */
export function engineOptions(o: LevelReviewOptions): LevellingOptions {
  return {
    withinFloatOnly: o.withinFloatOnly,
    ...(o.resourceIds.length ? { resourceIds: o.resourceIds } : {}),
    ...(o.rowIds.length ? { rowIds: o.rowIds } : {}),
    ...(o.priorityColumnId ? { priorityColumnId: o.priorityColumnId } : {}),
    ...(o.windowFrom && o.windowTo ? { window: { from: o.windowFrom, to: o.windowTo } } : {}),
  };
}

/** What a proposal was made against. */
export interface ReviewBasis {
  sheet: Sheet;
  pool: Resource[];
  /** The scenario open for editing when it was made, or null for the live schedule. */
  scenarioId: string | null;
}

interface LevellingReviewState {
  open: boolean;
  options: LevelReviewOptions;
  proposal: LevellingProposal | null;
  basis: ReviewBasis | null;
  /** Ticked move row ids. */
  accepted: string[];
  /** What the ticked set would do — recomputed on every tick. */
  selection: LevellingSelection | null;
  /** The ticked set's schedule — the load chart draws its load. */
  result: ScheduleResult | null;
  /** The rows the ticked set would move, as ghost bars (the Compare scenarios drawing). */
  ghost: Baseline | null;
  show: (options?: Partial<LevelReviewOptions>) => void;
  setOptions: (options: Partial<LevelReviewOptions>) => void;
  /**
   * A fresh proposal. `keepChoices`: a move still proposed keeps the tick it had (a re-proposal
   * after an edit should not undo the person's reading); a new one arrives ticked.
   */
  setProposal: (proposal: LevellingProposal, basis: ReviewBasis, keepChoices?: boolean) => void;
  toggle: (rowId: string) => void;
  acceptAll: () => void;
  rejectAll: () => void;
  close: () => void;
}

/** The ticked set's figures — one schedule run, through the engine's own evaluation. */
function evaluate(proposal: LevellingProposal | null, basis: ReviewBasis | null, accepted: string[], options: LevelReviewOptions) {
  if (!proposal || !basis) return { selection: null, result: null, ghost: null };
  const { selection, result } = selectionWithResult(
    basis.sheet,
    basis.sheet.assignments,
    basis.pool,
    proposal,
    accepted,
    engineOptions(options),
  );
  return { selection, result, ghost: ghostOf(selection) };
}

/**
 * The rows the selection moves, as a baseline-shaped object — what the Gantt's ghost-bar drawing
 * (a baseline, or a scenario in Compare scenarios) already reads. ⚠ Only the rows that MOVE: a row
 * the selection leaves alone draws no ghost, as a row a baseline never covered draws none.
 * ⚠ Never stored: rebuilt from the selection, never added to `sheet.baselines`.
 */
export function ghostOf(selection: LevellingSelection | null): Baseline | null {
  if (!selection || selection.changed.length === 0) return null;
  const rows: Baseline["rows"] = {};
  for (const c of selection.changed) {
    rows[c.rowId] = { start: c.after.start, finish: c.after.finish, durationDays: 0, cost: null };
  }
  return { id: "ghost:levelling", name: "Levelling proposal", takenAt: "", takenBy: "", rows, partial: true };
}

export const useLevellingReviewStore = create<LevellingReviewState>((set, get) => ({
  open: false,
  options: DEFAULT_REVIEW_OPTIONS,
  proposal: null,
  basis: null,
  accepted: [],
  selection: null,
  result: null,
  ghost: null,
  show: (options) =>
    set({
      open: true,
      options: { ...DEFAULT_REVIEW_OPTIONS, ...options },
      proposal: null,
      basis: null,
      accepted: [],
      selection: null,
      result: null,
      ghost: null,
    }),
  setOptions: (options) => set({ options: { ...get().options, ...options } }),
  setProposal: (proposal, basis, keepChoices = false) => {
    const st = get();
    const previous = new Set(st.proposal?.moves.map((m) => m.rowId) ?? []);
    const ticked = new Set(st.accepted);
    const accepted = proposal.moves
      .filter((m) => !keepChoices || !previous.has(m.rowId) || ticked.has(m.rowId))
      .map((m) => m.rowId);
    set({ proposal, basis, accepted, ...evaluate(proposal, basis, accepted, st.options) });
  },
  toggle: (rowId) => {
    const st = get();
    if (!st.proposal?.moves.some((m) => m.rowId === rowId)) return;
    const accepted = st.accepted.includes(rowId) ? st.accepted.filter((id) => id !== rowId) : [...st.accepted, rowId];
    set({ accepted, ...evaluate(st.proposal, st.basis, accepted, st.options) });
  },
  acceptAll: () => {
    const st = get();
    const accepted = st.proposal?.moves.map((m) => m.rowId) ?? [];
    set({ accepted, ...evaluate(st.proposal, st.basis, accepted, st.options) });
  },
  rejectAll: () => {
    const st = get();
    set({ accepted: [], ...evaluate(st.proposal, st.basis, [], st.options) });
  },
  close: () => set({ open: false, proposal: null, basis: null, accepted: [], selection: null, result: null, ghost: null }),
}));

/**
 * The ghost bars to draw for `sheet`, or null — only while the review is open AND its proposal was
 * made against this very sheet (see the header).
 */
export function reviewGhostFor(s: Pick<LevellingReviewState, "open" | "basis" | "ghost">, sheet: Sheet): Baseline | null {
  return s.open && s.basis?.sheet === sheet ? s.ghost : null;
}

// ⚠ A probe handle, dev builds only, like `__sqResourceLoad`.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqLevelling?: unknown }).__sqLevelling = useLevellingReviewStore;
}
