/**
 * Whether a registered action can be run from a menu item or a toolbar button —
 * ONE rule, read by both. ROADMAP 3.5.3.
 *
 * ⚠⚠ **Extracted from `MenuBar.tsx`'s `enabled` so the toolbar cannot grow its own.**
 * The toolbar's brief was "greyed exactly when the action is unavailable (the
 * menu's rule)", and a second copy of that rule is the two-copies defect this repo
 * keeps paying for — Undo live on the toolbar and greyed in Edit, or the reverse,
 * the first time either copy changed. `actionAvailability.test.ts` asserts both
 * renderers call this.
 *
 * The rule, unchanged from the menu's:
 * - an action that is not REGISTERED is unavailable (a dev build shows it greyed;
 *   `withBuiltOnly` removes it elsewhere);
 * - Undo and Redo are unavailable when their stacks are empty, Today when the
 *   timeline does not reach today, and Zoom to selection when nothing is selected —
 *   the actions whose availability is state rather than existence;
 * - everything else registered is available, and refuses with a SENTENCE when its
 *   arguments or the document do not allow it (Indent with no row selected).
 */

import { nothingToDo, type NothingToDoState } from "../model/nothingToDo";
import { NOTHING_SELECTED } from "../model/timelineSurface";

export interface AvailabilityState {
  canUndo: boolean;
  canRedo: boolean;
  /**
   * Why Today cannot scroll — the timeline does not reach today (`todayOffTimeline`) — or null /
   * absent when it can. Read from the same window `view.today` and `Mod+T` refuse by (2026-10-06).
   */
  todayOff?: string | null;
  /**
   * True when no row is selected, so *Zoom to selection* has nothing to fit — greyed, with
   * `NOTHING_SELECTED`, the sentence the action itself refuses with. Absent reads as "something
   * is", so a caller that does not know the selection greys nothing by it (2026-10-06).
   */
  nothingSelected?: boolean;
  /**
   * Why *Link selected tasks* / *Unlink selected tasks* would refuse the selection as it stands —
   * fewer than two tasks, no links between them — or null/absent when they can run. The sentences are
   * the actions' own (`model/linkChain.ts`), so the grey and the refusal cannot disagree (2026-10-07).
   */
  linkWhy?: string | null;
  unlinkWhy?: string | null;
  setHammockWhy?: string | null;
  clearHammockWhy?: string | null;
  /**
   * Whether a scenario is open for editing (0.6.5) — *Return to the live schedule* greys without
   * one. Absent reads as "one is", so a caller that does not know greys nothing by it.
   */
  scenarioOpen?: boolean;
  /**
   * Whether this schedule is open in a shared session (0.6.6) — *Share a scenario with the room…*
   * greys without one: there is nobody to share with. Absent reads as "it is".
   */
  inRoom?: boolean;
  /** Whether a colleague has shared a scenario with the room (0.6.6) — *Look at a shared scenario…* greys without one. */
  roomScenarios?: boolean;
  /** Whether a schedule is currently open (false on the start screen). */
  documentOpen?: boolean;
}

/** The sentences a greyed Undo and Redo give, on the menu row and the toolbar button alike. */
export const UNAVAILABLE = {
  undo: "Nothing to undo.",
  redo: "Nothing to redo.",
  stopEditing: "No scenario is open — the live schedule is the one on screen.",
  share: "This schedule is not shared — there is nobody to share a scenario with.",
  view: "Nobody has shared a scenario with the room.",
  close: "No schedule is currently open.",
} as const;

/**
 * Why a registered action is unavailable by STATE right now — an empty stack, a timeline that does
 * not reach today — or null. ⚠ The one place these rules live: `actionAvailable` greys by it and
 * `greyedWhy` says it, so the grey and its reason cannot disagree.
 */
function stateWhy(action: string, state: AvailabilityState): string | null {
  if (action === "edit.undo") return state.canUndo ? null : UNAVAILABLE.undo;
  if (action === "edit.redo") return state.canRedo ? null : UNAVAILABLE.redo;
  if (action === "view.today") return state.todayOff || null;
  if (action === "view.zoomToSelection") return state.nothingSelected ? NOTHING_SELECTED : null;
  if (action === "rows.link") return state.linkWhy || null;
  if (action === "rows.unlink") return state.unlinkWhy || null;
  if (action === "row.setHammock") return state.setHammockWhy || null;
  if (action === "row.clearHammock") return state.clearHammockWhy || null;
  if (action === "schedule.scenario.stopEditing") return state.scenarioOpen === false ? UNAVAILABLE.stopEditing : null;
  if (action === "schedule.scenario.share") return state.inRoom === false ? UNAVAILABLE.share : null;
  if (action === "schedule.scenario.view") return state.roomScenarios === false ? UNAVAILABLE.view : null;
  if (action === "file.close") return state.documentOpen === false ? UNAVAILABLE.close : null;
  return null;
}

export function actionAvailable(action: string | null, has: (name: string) => boolean, state: AvailabilityState): boolean {
  if (!action || !has(action)) return false;
  return stateWhy(action, state) === null;
}

/** Everything the greyed-reason answer reads — the stacks and the timeline, and the view `nothingToDo` asks about. */
export interface Availability {
  state: AvailabilityState;
  idle: NothingToDoState;
}

/**
 * ⚠⚠ **The ONE sentence a greyed item shows** — the menu row's hover and the toolbar button's
 * tooltip both read it (fixed 2026-10-06: a greyed Redo on the toolbar said nothing while the menu
 * could have). The state rules above first, then "would change nothing" (`model/nothingToDo.ts`).
 * Null when the action is not greyed for a reason this knows — an unbuilt action says so itself.
 */
export function greyedWhy(action: string | null, params: Record<string, unknown> | undefined, a: Availability): string | null {
  if (!action) return null;
  return stateWhy(action, a.state) ?? nothingToDo(action, params, a.idle);
}
