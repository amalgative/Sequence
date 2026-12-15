/**
 * Moving a bar a day at a time from the keyboard — the timeline's `Alt`+`Shift`+`←`/`→` and the
 * `row.nudge` action (2026-10-03).
 *
 * ⚠⚠ **A nudge IS a one-day drag, and nothing else.** It goes through `planBarDrag` with the
 * `move` zone, so every rule the drag has, the key has: an unstarted auto row gains a Start No
 * Earlier Than and its successors follow; a STARTED or FINISHED row moves its actual dates; a move
 * earlier stops at the earliest date logic allows and an actual stops at the as-of date, and the
 * notice says which; a summary is refused with the drag's own sentence; a manual row's start moves.
 * Writing a second set of rules for the key would be two doors disagreeing about one gesture.
 *
 * ⚠ **One undo step per press — decided, not defaulted.** The history has no way to fold a later
 * commit into an earlier one, and inventing a time window in which presses merge would make "what
 * does Undo reverse?" depend on how fast somebody types. Each press is one `setCells` batch and
 * one notice whose Undo reverses exactly that press — the notice's own rule (`noticeStore.ts`).
 */

import { useSheetStore } from "../../store/sheetStore";
import { useNoticeStore } from "../../state/noticeStore";
import { useSettingsStore } from "../../state/settingsStore";
import { formatDate } from "../../model/displayFormat";
import type { Sheet } from "../../model";
import type { DateStr } from "../../model/dates";
import type { ScheduleResult } from "../../engine/schedule/types";
import { setBarNudger, setBarResizer, setBarsMover, type NudgeOutcome } from "../../model/barNudgeSurface";
import { planGroupMove } from "./groupMove";
import { logicEarliest, rowNameOf, SUMMARY_REFUSAL, type MoveLimit } from "../scheduleMove";
import { commitDragPlan, planBarDrag, previewDrag, type CommitDeps, type DragPlan } from "./dragPreview";
import { liveSnapSay } from "../dragSnap";
import { todayLocal } from "./viewport";

export interface NudgeInput {
  sheet: Sheet;
  result: ScheduleResult;
  rowId: string;
  /** Whole days; negative is earlier. */
  days: number;
  nameOf: (rowId: string) => string;
  fmt?: (d: DateStr) => string;
  today?: DateStr;
  /** `logicEarliest`, injectable for a test. */
  earliestOf?: (sheet: Sheet, rowId: string) => MoveLimit | null;
}

/**
 * What one nudge would write, and its sentence — the drag's plan for a `days`-column move.
 *
 * ⚠ The logic limit is asked for only when it can matter, exactly as the drag asks it: a move
 * EARLIER on an UNSTARTED row. Logic does not hold an actual, and a move later never meets it.
 */
export function planNudge(input: NudgeInput): DragPlan {
  const { sheet, result, rowId, days, nameOf } = input;
  if (!Number.isInteger(days) || !days) return { writes: [], text: "It did not move.", tone: "refusal" };
  const unstarted = result.tasks.get(rowId)?.status === "notStarted";
  const earliest = days < 0 && unstarted ? (input.earliestOf ?? logicEarliest)(sheet, rowId) : null;
  const plan = planBarDrag({
    sheet,
    result,
    drag: { rowId, zone: "move", dxDays: days },
    earliest,
    nameOf,
    ...(input.fmt ? { fmt: input.fmt } : {}),
    ...(input.today ? { today: input.today } : {}),
  });
  // `planBarDrag` answers null only for a move under half a day, which a whole non-zero day is not.
  return plan ?? { writes: [], text: "It did not move.", tone: "refusal" };
}

/**
 * Nudge `rowId` by `days` on the live sheet: plan, commit in ONE batch, and say so with Undo.
 * The same commit the drag's release uses (`commitDragPlan`), so a locked row is refused in the
 * drag's words and "moved" is measured rather than assumed.
 */
export function nudgeRow(rowId: string, days: number, deps?: Partial<CommitDeps>): NudgeOutcome {
  const st = useSheetStore.getState();
  const show: CommitDeps["show"] = deps?.show ?? ((text, opts) => void useNoticeStore.getState().show(text, opts));
  // ⚠ EVERY outcome is said in the notice, these early refusals too — `shown: true` is a promise the
  // action relies on to stay quiet itself (`model/barNudgeSurface.ts`).
  const refuse = (text: string): NudgeOutcome => {
    show(text, { tone: "refusal", undoAfter: null });
    return { moved: false, text, tone: "refusal", shown: true };
  };
  if (!st.derived) return refuse("The schedule has not been calculated yet.");
  if (!st.sheet.rows.some((r) => r.id === rowId)) return refuse("That row no longer exists.");
  const dateFormat = useSettingsStore.getState().settings.grid.dateFormat;
  const plan = planNudge({
    sheet: st.sheet,
    result: st.derived,
    rowId,
    days,
    nameOf: rowNameOf(st.sheet),
    fmt: (d) => formatDate(d, dateFormat),
    today: todayLocal(),
  });
  // ⚠ Through the drag's preview, for its snap sentence (`../dragSnap.ts`): a press that lands the
  // start on a day the task does not work says so, in the drag's words. One engine run per press.
  const said0 = previewDrag(st.sheet, st.derived, plan, liveSnapSay(st.sheet)).plan;
  let said: { text: string; tone: "info" | "refusal" } = { text: said0.text, tone: said0.tone };
  const moved = commitDragPlan(said0, {
    getSheet: deps?.getSheet ?? (() => useSheetStore.getState().sheet),
    setCells: deps?.setCells ?? ((writes) => useSheetStore.getState().setCells(writes as never)),
    show: (text, opts) => {
      said = { text, tone: opts.tone };
      show(text, opts);
    },
  });
  return { moved, text: said.text, tone: said.tone, shown: true };
}

/** Why a milestone has no finish edge to drag — one wording for the Calendar's handle and the key. */
export const MILESTONE_RESIZE_REFUSAL = "A milestone has no length to change — give it a duration to make it a task.";

/**
 * What lengthening (or shortening) a row by `days` WORKING days does — dragging its finish edge
 * that far on the Gantt, exactly: `planBarDrag`'s `resize-finish`, so an unstarted or started row's
 * duration changes by `resize.ts`'s arithmetic (an elapsed `3ed` stays elapsed, a sub-day duration
 * keeps its hours, never below one day), and a FINISHED row's actual finish moves, never before its
 * actual start or past the as-of date (§4.7). A summary and a milestone are refused in words.
 */
export function planResize(input: Omit<NudgeInput, "earliestOf">): DragPlan {
  const { sheet, result, rowId, days, nameOf } = input;
  const refuse = (text: string): DragPlan => ({ writes: [], text, tone: "refusal" });
  if (!Number.isInteger(days) || !days) return refuse("It did not change.");
  const task = result.tasks.get(rowId);
  if (!task) return refuse("That row is not scheduled.");
  if (task.role === "summary") return refuse(SUMMARY_REFUSAL);
  if (task.role === "milestone") return refuse(MILESTONE_RESIZE_REFUSAL);
  const plan = planBarDrag({
    sheet,
    result,
    drag: { rowId, zone: "resize-finish", dxDays: days },
    nameOf,
    ...(input.fmt ? { fmt: input.fmt } : {}),
    ...(input.today ? { today: input.today } : {}),
  });
  const shortest = "It is already as short as it can be — one day.";
  if (!plan) return refuse(days < 0 ? shortest : "It did not change.");
  // ⚠ `resizedDuration` never goes below a day, so shortening a 1d task "writes" 1d again. Writing a
  // cell to the value it holds would put an Undo on the notice for a press that changed nothing.
  const row = sheet.rows.find((r) => r.id === rowId);
  if (plan.writes.length > 0 && plan.writes.every((w) => String(row?.cells[w.columnId as never] ?? "") === w.value)) {
    return refuse(days < 0 ? shortest : "It did not change.");
  }
  return plan;
}

/**
 * Lengthen or shorten `rowId` by `days` on the live sheet — `row.resize`, and the Calendar's
 * `Alt`+`Shift`+`=`/`-`. Planned by `planResize`, committed in ONE batch by the drag's own
 * `commitDragPlan` (a locked row refused in its words), and said with Undo.
 */
export function resizeRow(rowId: string, days: number, deps?: Partial<CommitDeps>): NudgeOutcome {
  const st = useSheetStore.getState();
  const show: CommitDeps["show"] = deps?.show ?? ((text, opts) => void useNoticeStore.getState().show(text, opts));
  const refuse = (text: string): NudgeOutcome => {
    show(text, { tone: "refusal", undoAfter: null });
    return { moved: false, text, tone: "refusal", shown: true };
  };
  if (!st.derived) return refuse("The schedule has not been calculated yet.");
  if (!st.sheet.rows.some((r) => r.id === rowId)) return refuse("That row no longer exists.");
  const dateFormat = useSettingsStore.getState().settings.grid.dateFormat;
  const plan = planResize({
    sheet: st.sheet,
    result: st.derived,
    rowId,
    days,
    nameOf: rowNameOf(st.sheet),
    fmt: (d) => formatDate(d, dateFormat),
    today: todayLocal(),
  });
  let said: { text: string; tone: "info" | "refusal" } = { text: plan.text, tone: plan.tone };
  const moved = commitDragPlan(plan, {
    getSheet: deps?.getSheet ?? (() => useSheetStore.getState().sheet),
    setCells: deps?.setCells ?? ((writes) => useSheetStore.getState().setCells(writes as never)),
    show: (text, opts) => {
      said = { text, tone: opts.tone };
      show(text, opts);
    },
  });
  return { moved, text: said.text, tone: said.tone, shown: true };
}

/**
 * Move SEVERAL rows by `days` on the live sheet (2026-10-06) — each through its own rule
 * (`./groupMove.ts`), committed as ONE batch with ONE notice and Undo, through the same
 * `commitDragPlan` a drag's release uses.
 *
 * ⚠ ONE row is `nudgeRow`, exactly: a selection of one is not a group, and its notice says what was
 * written ("Excavate: Start No Earlier Than …") rather than "Moved 1 task".
 */
export function moveRows(rowIds: readonly string[], days: number, deps?: Partial<CommitDeps>): NudgeOutcome {
  const st = useSheetStore.getState();
  const show: CommitDeps["show"] = deps?.show ?? ((text, opts) => void useNoticeStore.getState().show(text, opts));
  const refuse = (text: string): NudgeOutcome => {
    show(text, { tone: "refusal", undoAfter: null });
    return { moved: false, text, tone: "refusal", shown: true };
  };
  const present = new Set(st.sheet.rows.map((r) => r.id as string));
  const ids = [...new Set(rowIds)].filter((id) => present.has(id));
  if (ids.length === 0) return refuse(rowIds.length ? "Those rows no longer exist." : "Select the bars to move first.");
  if (ids.length === 1) return nudgeRow(ids[0]!, days, deps);
  if (!st.derived) return refuse("The schedule has not been calculated yet.");
  if (!Number.isInteger(days) || !days) return refuse("It did not move.");
  const dateFormat = useSettingsStore.getState().settings.grid.dateFormat;
  const plan = planGroupMove({
    sheet: st.sheet,
    result: st.derived,
    rowIds: ids,
    days,
    nameOf: rowNameOf(st.sheet),
    fmt: (d) => formatDate(d, dateFormat),
    today: todayLocal(),
  });
  let said: { text: string; tone: "info" | "refusal" } = { text: plan.text, tone: plan.tone };
  const moved = commitDragPlan(plan, {
    getSheet: deps?.getSheet ?? (() => useSheetStore.getState().sheet),
    setCells: deps?.setCells ?? ((writes) => useSheetStore.getState().setCells(writes as never)),
    show: (text, opts) => {
      said = { text, tone: opts.tone };
      show(text, opts);
    },
  });
  return { moved, text: said.text, tone: said.tone, shown: true };
}

// ⚠ Published on LOAD, not on mount: a nudge is a change to the sheet, not to a viewport, so the
// action must work whichever surfaces are open. `ScheduleView` imports this module, so inside the
// app it has always loaded before anything can dispatch `row.nudge`.
setBarNudger(nudgeRow);
setBarsMover(moveRows);
setBarResizer(resizeRow);
