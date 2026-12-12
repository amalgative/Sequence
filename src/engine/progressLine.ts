/**
 * The progress line — `spec.md` §4.7, §6.2's fifth overlay.
 *
 * §4.7 gives it one sentence: "**Progress line** on the Gantt, drawn at the data
 * date, deviating left for behind and right for ahead." That fixes the direction
 * and nothing else, so the rule below is a decision, recorded here because the
 * alternatives produce charts that disagree about who is late.
 *
 * ## The rule: OUTSTANDING WORK, not the literal progress front
 *
 * A row deviates only when it has a problem, or is genuinely ahead:
 *
 * | Row | Point | Why |
 * |---|---|---|
 * | Complete | the data date | Nothing is outstanding. A finished task is not behind |
 * | Not started, starts on or after the data date | the data date | Not due yet — silence is correct |
 * | Not started, should have started | its **start** | Deviates left. This is the one people look for |
 * | In progress | where its work has actually reached | Left if behind, right if it has burned more duration than has elapsed |
 *
 * ⚠ **The rejected reading is the literal one** — every row plotted at the date
 * its work has reached, with no special cases. It is less code and it is what
 * "progress line" sounds like, but on a *perfectly on-plan* programme the line
 * then wanders the full width of the chart, because completed work sits far left
 * and future work far right. The signal anyone actually wants — who is behind —
 * drowns in movement that means nothing. Here a straight line means on plan and
 * every kink is something to look at.
 *
 * ⚠ It still deviates **right**, which §4.7 requires: an in-progress row that has
 * burned 60% of its duration in three days of a ten-day task has a front beyond
 * the data date.
 *
 * Pure: results in, points out. No canvas, no React, no clock — the data date is
 * an input, as invariant 1 requires of everything that reasons about time.
 */

import type { WorkingCalendar } from "./calendar/calendar";
import { toDayIndex, type DateStr, type DayIndex } from "../model/dates";
import type { TaskResult } from "./schedule/types";

export interface ProgressPoint {
  rowId: string;
  /** The day this row's outstanding work sits at. Equal to the data date when on plan. */
  day: DayIndex;
  /**
   * Signed working days from the data date — negative behind, positive ahead.
   * Carried so a caller can style or explain a deviation without recomputing it.
   */
  deviationDays: number;
}

export interface ProgressLineInput {
  /** Rows in DISPLAY order. The line is drawn top to bottom through these. */
  rows: { id: string; result: TaskResult | undefined }[];
  dataDate: DateStr;
  /** Resolves a row's calendar. Returning undefined falls back to plain days. */
  calendarFor: (rowId: string) => WorkingCalendar | undefined;
}

/**
 * Where a single row's outstanding work has reached.
 *
 * Returns the data date itself when the row has nothing to say, which is what
 * makes the line straight on an on-plan programme.
 */
function pointFor(
  result: TaskResult,
  dataDay: DayIndex,
  cal: WorkingCalendar | undefined,
): DayIndex {
  // Summaries are excluded by the caller; milestones have no duration to be part
  // way through, so they are either done (on the line) or late (at their date).
  if (result.status === "complete") return dataDay;

  // ⚠ The engine's own index, not a re-parse of its own output.
  const start = result.startDay;

  if (result.status === "notStarted") {
    // Not due yet — nothing outstanding, so no deviation. ⚠ `>=` not `>`: a task
    // due to start ON the data date has not failed to start.
    if (start >= dataDay) return dataDay;
    // Should have started and has not. The whole task is outstanding, so the
    // line falls back to where the work was supposed to begin.
    return start;
  }

  // In progress. The front is `%` of the way through the task's own working
  // duration, measured on the row's calendar — "add 5 days" is a calendar walk,
  // not arithmetic (plan.md §4.2).
  const finish = result.finishDay;
  const total = count(cal, start, finish);
  if (total <= 0) return dataDay;

  const done = Math.round((result.percentCompleteDuration / 100) * total);
  if (done <= 0) return start;
  if (done >= total) return finish;

  /**
   * ⚠ `done`, not `done - 1`. The point being plotted is the progress FRONT —
   * the boundary work has reached — not the last day worked. With five of ten
   * days done from a Monday start, the last day worked is Friday but the front
   * is the following Monday, and the front is what has to coincide with the data
   * date for an on-plan row to sit on the line.
   *
   * The `-1` version passed the "ahead" test and failed the on-plan one, which
   * is the giveaway: it shifted every in-progress row one working day left, so
   * it read as a uniform day of lateness across the whole job.
   */
  return advance(cal, start, done);
}

/**
 * ⚠ `countWorkingDays` throws outside the compiled window too, not just
 * `addWorkingDays` — and that is the one that actually fired first, on a task
 * whose finish escaped the window. Both need the guard, so every calendar call
 * in this module goes through a helper that degrades to plain days.
 */
function count(cal: WorkingCalendar | undefined, a: DayIndex, b: DayIndex): number {
  if (!cal) return b - a + 1;
  try {
    return cal.countWorkingDays(a, b);
  } catch {
    return b - a + 1;
  }
}

/**
 * ⚠ `addWorkingDays` THROWS when it runs past the compiled calendar's window,
 * and a throw here takes the whole timeline down. The window is sized to the
 * programme, so a row whose progress front lands outside it is unusual but
 * entirely reachable — a badly imported percentage on a very long task will do
 * it. Degrade to plain days rather than losing the chart.
 */
function advance(cal: WorkingCalendar | undefined, from: DayIndex, days: number): DayIndex {
  if (!cal) return from + days;
  try {
    return cal.addWorkingDays(from, days);
  } catch {
    return from + days;
  }
}

/**
 * The polyline, in display order.
 *
 * ⚠ Summaries are skipped, exactly as the CPM passes skip them (`schedule.ts`).
 * A summary's percentage is a duration-weighted rollup of its children (§4.8),
 * so plotting it would draw the same information twice and put a deviation on a
 * row that does no work.
 */
export function progressLine(input: ProgressLineInput): ProgressPoint[] {
  const dataDay = toDayIndex(input.dataDate);
  const out: ProgressPoint[] = [];

  for (const row of input.rows) {
    const result = row.result;
    if (!result || result.role === "summary") continue;
    const cal = input.calendarFor(row.id);
    const day = pointFor(result, dataDay, cal);
    // Signed working days, so "3 days behind" means three WORKING days — the
    // unit the rest of the engine reports float and variance in.
    const deviationDays =
      day >= dataDay
        ? Math.max(0, count(cal, dataDay, day) - 1)
        : -Math.max(0, count(cal, day, dataDay) - 1);
    out.push({ rowId: row.id, day, deviationDays });
  }

  return out;
}
