/**
 * Moving a bar by whole days, reachable by NAME — the `row.nudge` action and the timeline's
 * `Alt`+`Shift`+`←`/`→`.
 *
 * ⚠⚠ **Why a seam: the move RULES are the drag's, and the drag lives in `render/`.** A nudge must
 * do exactly what dragging the bar a day would — an unstarted auto row gains a Start No Earlier
 * Than, a started or finished one moves its actual dates, logic and the as-of date stop it with a
 * reason, and the notice carries Undo (`render/scheduleMove.ts`, `render/gantt/dragPreview.ts`).
 * The conductor may not import `render/` (`architecture.test.ts` — that arm was closed on purpose),
 * and a second copy of the rules here would be two surfaces disagreeing about what a move means.
 * So `render/gantt/nudge.ts` publishes the one implementation when it loads, and the action calls
 * it — the shape `timelineSurface.ts` and `viewSurfaces.ts` already use.
 *
 * Deliberately tiny and holding no state of its own.
 */

/** What a nudge did. `moved` is measured — a locked row refuses with `moved: false`. */
export interface NudgeOutcome {
  moved: boolean;
  /** The sentence the notice showed — what was written, or why nothing was. */
  text: string;
  tone: "info" | "refusal";
  /**
   * Whether the app's notice has ALREADY said `text`. ⚠ The action reads this so a menu or palette
   * run does not say a refusal twice — once in the notice and again as the menu's error (found
   * 2026-10-03). False only where no notice could be shown (the move is not loaded).
   */
  shown: boolean;
}

export type BarNudger = (rowId: string, days: number) => NudgeOutcome;

let nudger: BarNudger | null = null;

/** Published by `render/gantt/nudge.ts` as it loads. `null` withdraws it (tests). */
export function setBarNudger(fn: BarNudger | null): void {
  nudger = fn;
}

/** The refusal before the schedule's drawing code has loaded — never seen inside the app. */
export const NO_NUDGER = "The schedule is not open, so there is no bar to move.";

export function nudgeBar(rowId: string, days: number): NudgeOutcome {
  return nudger ? nudger(rowId, days) : { moved: false, text: NO_NUDGER, tone: "refusal", shown: false };
}

/**
 * Moving SEVERAL bars by the same days — the `rows.move` action, `row.nudge` with several rows
 * selected, and the timeline's Alt+Shift+←/→ on a multi-selection (2026-10-06). Published by
 * the same module for the same reason: each row's rule is the drag's (`render/gantt/groupMove.ts`).
 * `moved` is true when ANY row moved; one undo step and one notice for all of them.
 */
export type BarsMover = (rowIds: readonly string[], days: number) => NudgeOutcome;

let mover: BarsMover | null = null;

/** Published by `render/gantt/nudge.ts` as it loads. `null` withdraws it (tests). */
export function setBarsMover(fn: BarsMover | null): void {
  mover = fn;
}

export function moveBars(rowIds: readonly string[], days: number): NudgeOutcome {
  return mover ? mover(rowIds, days) : { moved: false, text: NO_NUDGER, tone: "refusal", shown: false };
}

/**
 * Lengthening or shortening a bar by whole working days — the `row.resize` action and the
 * Calendar's `Alt`+`Shift`+`=`/`-` (0.6.6). Published by the same module for the same reason: it IS
 * the finish-edge drag (`render/gantt/nudge.ts`'s `planResize`), and the edge's rules live in `render/`.
 */
export type BarResizer = (rowId: string, days: number) => NudgeOutcome;

let resizer: BarResizer | null = null;

/** Published by `render/gantt/nudge.ts` as it loads. `null` withdraws it (tests). */
export function setBarResizer(fn: BarResizer | null): void {
  resizer = fn;
}

export function resizeBar(rowId: string, days: number): NudgeOutcome {
  return resizer ? resizer(rowId, days) : { moved: false, text: NO_NUDGER, tone: "refusal", shown: false };
}
