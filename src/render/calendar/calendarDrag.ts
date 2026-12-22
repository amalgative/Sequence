/**
 * What a drag on the Calendar view MEANS — §6.4's "drag to reschedule with the same auto/manual
 * flow as §6.2", for a move and for the finish edge (0.6.6). Pure: a plan and a preview, never a
 * write. `CalendarView.tsx` only works out which day is under the pointer.
 *
 * ## A move is the Gantt's move, day for day
 *
 * A day cell is a day, as a Gantt column is, so the days the pointer travelled go straight to
 * `planBarDrag`'s `move` — the same function the Gantt's drag and its `Alt`+`Shift`+arrow call. Every
 * rule comes with it: an unstarted auto row gains a Start No Earlier Than (or Must Start On, by
 * Settings) and what follows moves by logic; a manual row's start moves; a started or finished row
 * moves its ACTUAL dates and stops at the data date; a move earlier stops where logic allows and the
 * notice names what it waits on; a summary is refused. One `setCells` batch, one undo step.
 *
 * ## ⚠⚠ The finish edge lands ON the day it is dropped on — counted in the task's WORKING days
 *
 * On the Gantt a day column is one working day of duration (`gantt/resize.ts`'s header — a column is
 * a unit of LENGTH, and the ghost shows where the finish will fall). On a calendar the cell under the
 * pointer is a DATE, and a finish dragged from Friday to Monday that then ends on Wednesday — the
 * Gantt's arithmetic across a weekend — would read as the calendar ignoring the drop. So the
 * calendar counts the working days between the old finish and the day dropped on, ON THE TASK'S OWN
 * CALENDAR (its Calendar cell, the people driving it, the project's — `../dragSnap.ts`), and hands
 * THAT to `planBarDrag`'s `resize-finish`. The duration arithmetic is still `resize.ts`'s (an elapsed
 * `3ed` stays elapsed and counts calendar days, never below a day), so only the unit of the pointer's
 * travel differs, and it differs because the surface does.
 *
 * - Dropped on a day the task does not work, the finish lands on the last working day before it,
 *   and the notice says so in `dragSnap`'s words.
 * - A FINISHED row's finish edge moves its Actual finish by calendar days — an actual is a date, not
 *   a length — exactly as the Gantt's does (`scheduleMove.proposeActualMove`).
 * - A milestone has no finish edge (`MILESTONE_RESIZE_REFUSAL`); a summary is not on the calendar.
 */

import type { Sheet } from "../../model";
import { findSystemColumn } from "../../model";
import { fromDayIndex, type DateStr, type DayIndex } from "../../model/dates";
import { parseDuration } from "../../model/duration";
import { hoursPerDayOf } from "../../model/scheduleSettings";
import type { ScheduleResult, TaskResult } from "../../engine/schedule/types";
import { planBarDrag, previewDrag, type DragPlan, type DragPreview } from "../gantt/dragPreview";
import { proposeActualMove, SUMMARY_REFUSAL, type MoveLimit } from "../scheduleMove";
import { MILESTONE_RESIZE_REFUSAL } from "../gantt/nudge";
import { calendarWords, finishSnapSentence, rowCalendars, type SnapSay } from "../dragSnap";
import type { CalendarGrid } from "./layout";

/** What a calendar drag holds: the whole span (or milestone), or either edge. */
export type CalendarDragZone = "move" | "start" | "finish";

export interface CalendarDragInput {
  sheet: Sheet;
  result: ScheduleResult;
  rowId: string;
  zone: CalendarDragZone;
  /** The day under the pointer when the drag began. */
  fromDay: DayIndex;
  /** The day under the pointer now. */
  overDay: DayIndex;
  /** `logicEarliest` for the row — read only for a move EARLIER on an unstarted row, as the Gantt does. */
  earliest?: MoveLimit | null;
  /** The as-of date for actuals with no data date. */
  today?: DateStr;
}

/**
 * Working days from `from` to `to` on `isWorking`, signed: the working days in `(from, to]` when
 * `to` is later, minus those in `(to, from]` when it is earlier. So moving a finish from `from` to
 * `to` changes a working-day duration by exactly this.
 */
export function workingDayDelta(isWorking: (d: DayIndex) => boolean, from: DayIndex, to: DayIndex): number {
  let n = 0;
  if (to > from) for (let d = from + 1; d <= to; d++) n += isWorking(d) ? 1 : 0;
  else for (let d = to + 1; d <= from; d++) n -= isWorking(d) ? 1 : 0;
  return n;
}

/**
 * Count working days between `fromDay` and `toDay` inclusive (order-independent),
 * always returning at least `1` so drag-creating across a weekend still creates a 1-day task.
 */
export function countWorkingDaysInclusive(
  fromDay: DayIndex,
  toDay: DayIndex,
  isWorking: (d: DayIndex) => boolean,
): number {
  const start = Math.min(fromDay, toDay);
  const end = Math.max(fromDay, toDay);
  let count = 0;
  for (let d = start; d <= end; d++) {
    if (isWorking(d)) count++;
  }
  return Math.max(1, count);
}

/** Compute the ISO-8601 week number (1–53) for a `DayIndex` in UTC. */
export function isoWeekNumber(day: DayIndex): number {
  const iso = fromDayIndex(day);
  const dt = new Date(`${iso}T00:00:00Z`);
  // Thursday in current week decides the ISO year.
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  return Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

const CAL_ANCHOR_PREFIX = "sequence.calendar.anchor.";

/** Read the last-viewed Calendar anchor ISO date (`YYYY-MM-DD`) for `sheetId`. */
export function readCalendarAnchorForSheet(sheetId: string): string | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(`${CAL_ANCHOR_PREFIX}${sheetId}`);
    return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

/** Persist the last-viewed Calendar anchor ISO date (`YYYY-MM-DD`) for `sheetId`. */
export function writeCalendarAnchorForSheet(sheetId: string, anchor: string): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (/^\d{4}-\d{2}-\d{2}$/.test(anchor)) {
      localStorage.setItem(`${CAL_ANCHOR_PREFIX}${sheetId}`, anchor);
    }
  } catch {
    // ignore storage errors
  }
}

const refusal = (text: string): DragPlan => ({ writes: [], text, tone: "refusal" });

/**
 * The plan for releasing a calendar drag here, or `null` when the pointer is back where it began.
 * See the header for the two zones' rules.
 */
export function planCalendarDrag(input: CalendarDragInput, say: SnapSay): DragPlan | null {
  const { sheet, result, rowId, zone, fromDay, overDay } = input;
  const days = overDay - fromDay;
  if (days === 0) return null;
  const task = result.tasks.get(rowId);
  if (!task) return refusal("That row is not scheduled.");
  const common = { sheet, result, nameOf: say.nameOf, ...(say.fmt ? { fmt: say.fmt } : {}), ...(input.today ? { today: input.today } : {}) };

  if (zone === "move") {
    const unstarted = task.status === "notStarted";
    return planBarDrag({ ...common, drag: { rowId, zone: "move", dxDays: days }, earliest: days < 0 && unstarted ? (input.earliest ?? null) : null });
  }

  if (task.role === "summary") return refusal(SUMMARY_REFUSAL);
  if (task.role === "milestone") return refusal(MILESTONE_RESIZE_REFUSAL);
  if (zone === "start") {
    const unstarted = task.status === "notStarted";
    return planBarDrag({
      ...common,
      drag: { rowId, zone: "resize-start", dxDays: days },
      earliest: days < 0 && unstarted ? (input.earliest ?? null) : null,
    });
  }
  // A FINISHED row's finish edge is its Actual finish — a date, moved by calendar days.
  if (proposeActualMove(sheet, result, rowId, days, "finish", input.today) !== null) {
    return planBarDrag({ ...common, drag: { rowId, zone: "resize-finish", dxDays: days } });
  }
  const dropped = task.finishDay + days;
  const dx = finishDelta(sheet, task, rowId, dropped);
  if (dx === 0) {
    const cals = rowCalendars(sheet, Math.min(task.finishDay, dropped), Math.max(task.finishDay, dropped));
    return refusal(finishSnapSentence(cals, task, dropped, task.finishDay, say.nameOf(rowId), say) ?? "It did not change.");
  }
  const plan = planBarDrag({ ...common, drag: { rowId, zone: "resize-finish", dxDays: dx } });
  if (!plan) return null;
  // Shortening a one-day task "writes" one day again — nothing to do, and nothing to undo.
  const row = sheet.rows.find((r) => r.id === rowId);
  if (plan.writes.every((w) => String(row?.cells[w.columnId as never] ?? "") === w.value)) {
    return refusal("It is already as short as it can be — one day.");
  }
  return plan;
}

/**
 * How far a finish dropped on `dropped` changes the row's duration, in its duration's own unit:
 * calendar days for an elapsed duration, otherwise working days on the row's own calendar.
 */
function finishDelta(sheet: Sheet, task: TaskResult, rowId: string, dropped: DayIndex): number {
  const durCol = findSystemColumn(sheet.columns, "duration");
  const cell = sheet.rows.find((r) => r.id === rowId)?.cells[durCol?.id ?? ""];
  let elapsed = false;
  try {
    elapsed = parseDuration(typeof cell === "number" ? cell : String(cell ?? "1d"), hoursPerDayOf(sheet.schedule)).elapsed;
  } catch {
    elapsed = false;
  }
  if (elapsed) return dropped - task.finishDay;
  const cals = rowCalendars(sheet, Math.min(task.finishDay, dropped), Math.max(task.finishDay, dropped));
  const cal = cals.of(task);
  return workingDayDelta((d) => cal.isWorking(d), task.finishDay, dropped);
}

/**
 * The plan AND its preview — the ghosts, and the snap sentence when the drop was on a day the task
 * does not work (a move's start, through `previewDrag`; a finish edge's, added here). What the
 * Calendar draws while the pointer is held, and exactly what release commits.
 */
export function previewCalendarDrag(input: CalendarDragInput, say: SnapSay): DragPreview | null {
  const plan = planCalendarDrag(input, say);
  if (!plan) return null;
  const preview = previewDrag(input.sheet, input.result, plan, say);
  if (input.zone !== "finish" || plan.writes.length === 0) return preview;
  const task = input.result.tasks.get(input.rowId);
  const landed = preview.ghosts.get(input.rowId)?.finishDay;
  if (!task || landed === undefined) return preview;
  const dropped = task.finishDay + (input.overDay - input.fromDay);
  const cals = rowCalendars(input.sheet, Math.min(dropped, landed), Math.max(dropped, landed));
  const snapped = finishSnapSentence(cals, task, dropped, landed, say.nameOf(input.rowId), say);
  return snapped ? { ...preview, plan: { ...preview.plan, text: `${preview.plan.text} ${snapped}` } } : preview;
}

/** A ghost's piece in one week — where a held drag would put a row, drawn over the grid. */
export interface GhostSegment {
  rowId: string;
  /** Index into `grid.weeks`. */
  week: number;
  fromCol: number;
  toCol: number;
  lane: number;
  milestone: boolean;
}

/**
 * The ghosts of a preview, cut into the grid's weeks, each on its row's own lane (one lane per row
 * for the whole grid — `layout.ts`). A row the grid does not show (outside the range, or filtered
 * out) has no lane to sit on and gets no ghost.
 */
export function ghostSegments(grid: CalendarGrid, ghosts: ReadonlyMap<string, Pick<TaskResult, "startDay" | "finishDay" | "role">>): GhostSegment[] {
  const laneOf = new Map<string, number>();
  for (const w of grid.weeks) for (const s of w.segments) laneOf.set(s.rowId, s.lane);
  const out: GhostSegment[] = [];
  grid.weeks.forEach((w, week) => {
    const first = w.days[0]!;
    const last = w.days[6]!;
    for (const [rowId, t] of ghosts) {
      const lane = laneOf.get(rowId);
      if (lane === undefined || t.finishDay < first || t.startDay > last) continue;
      out.push({ rowId, week, fromCol: Math.max(t.startDay, first) - first, toCol: Math.min(t.finishDay, last) - first, lane, milestone: t.role === "milestone" });
    }
  });
  return out;
}

/**
 * The rows the Calendar draws, in order: every row but the summaries, narrowed to one person's (or
 * to nobody's) when the person filter is on (`state/calendarViewStore.ts`).
 *
 * ⚠ **A recurring task's own row is a summary, so it is not drawn — chosen, 0.6.6.** On the Gantt a
 * recurring task is a hairline with a mark per occurrence, because its summary bar would run from
 * the first meeting to the last and read as a six-month activity (`gantt/recurringBar.ts`). On a
 * calendar every occurrence already sits on its own day — the occurrences ARE the marks — so the
 * series row would add only that misleading span. Each occurrence is an ordinary row and moves on
 * its own, as on the Gantt.
 *
 * `lensRowIds` is §5.5's look-ahead's row set when that mode is on — it already leaves summaries out.
 */
export function calendarRowIds(
  sheet: Pick<Sheet, "rows" | "assignments">,
  result: ScheduleResult,
  person: string | null,
  nobody: string,
  lensRowIds?: Iterable<string> | null,
): string[] {
  const ids = lensRowIds ? [...lensRowIds] : sheet.rows.map((r) => r.id as string).filter((id) => result.tasks.get(id)?.role !== "summary");
  if (!person) return ids;
  const on = (id: string) => (sheet.assignments?.[id] ?? []).map((a) => a.resourceId);
  return ids.filter((id) => (person === nobody ? on(id).length === 0 : on(id).includes(person)));
}

/** The days inside a row's span that ITS calendar does not work and the project's does, in words. */
export interface OwnDaysOff {
  days: ReadonlySet<DayIndex>;
  /** Which calendar says so — "A. Mason's own calendar (the person driving this row)". */
  words: string;
}

/**
 * §6.4's resource-calendar overlay (0.6.6): for each shown row planned on a calendar OTHER than the
 * project's, the days within `[from, to]` and within its span that it does not work while the
 * project does — a person's leave, a four-day crew in a five-day project.
 *
 * ⚠ Only those days. A project day off is already washed across the whole day cell (it belongs to
 * every row in it), so marking it again on each span would draw one fact twice; what the wash
 * CANNOT show is a day off that is only this task's. The two must look different, and do: the
 * wash is the cell, this is a hatch on the span itself, named in its tooltip and accessible name.
 */
export function ownDaysOff(
  sheet: Sheet,
  result: ScheduleResult,
  rowIds: readonly string[],
  from: DayIndex,
  to: DayIndex,
  personName?: SnapSay["personName"],
): Map<string, OwnDaysOff> {
  const out = new Map<string, OwnDaysOff>();
  let cals: ReturnType<typeof rowCalendars> | null = null;
  for (const id of rowIds) {
    const task = result.tasks.get(id);
    if (!task || task.role !== "task") continue;
    cals ??= rowCalendars(sheet, from, to);
    if (cals.idOf(task) === cals.projectId) continue;
    const own = cals.of(task);
    const days = new Set<DayIndex>();
    for (let d = Math.max(task.startDay, from); d <= Math.min(task.finishDay, to); d++) {
      if (!own.isWorking(d) && cals.project.isWorking(d)) days.add(d);
    }
    if (days.size > 0) out.set(id, { days, words: calendarWords(cals, task, personName) });
  }
  return out;
}
