/**
 * The calendars a printed plot and the Gantt image draw with — `PlotInput.calendar` for the
 * non-working shading and `PlotInput.calendarFor` for §4.7's progress line.
 *
 * ⚠⚠ **Until 0.6.5 neither caller set either**, so every page shaded Saturday and Sunday whatever the
 * project calendar said, keyed it "Non-working (Sat/Sun)", and measured the progress line in plain
 * calendar days — beside a screen that shades the project calendar and measures each row on the
 * calendar it was planned on. §12.5: a page may look different from the screen, never disagree.
 *
 * ⚠ The SAME two decisions as the screen's, not a second derivation of them:
 *   - shading is the PROJECT calendar (`bridge.projectWorkingCalendar`), as `nonWorkingShading.ts`
 *     shades the timeline — a column of days belongs to every row in it;
 *   - each row's progress point is measured on the calendar the engine planned it on, through the very
 *     function the Gantt uses (`engine/progressCalendar.progressCalendarFor`).
 * ⚠ Compiled over `window_` padded by ±400 days, `progressCalendarFor`'s padding, so a plot's span
 * (the result's own, or the image's range) is always inside it. The plotter still falls back to the
 * built-in week for a day outside, rather than losing the page over its shading.
 */

import { projectWorkingCalendar } from "../engine/bridge";
import type { WorkingCalendar } from "../engine/calendar/calendar";
import { progressCalendarFor, type ProgressCalendarFor } from "../engine/progressCalendar";
import type { ScheduleResult } from "../engine/schedule/types";
import type { Sheet } from "../model";
import { toDayIndex, type DateStr } from "../model/dates";

export interface PlotCalendars {
  /** The project calendar — the shading. `null` only if it cannot be compiled (the engine refuses it too). */
  calendar: WorkingCalendar | null;
  /** Each row's calendar for the progress line. */
  calendarFor: ProgressCalendarFor;
}

/**
 * @param sheet the WHOLE sheet — a person's calendar is built from the rows they drive.
 * @param result the engine's result, whose rows name the calendar each was planned on.
 * @param window_ the days the page covers; the result's own span when absent.
 */
export function plotCalendarsFor(
  sheet: Sheet,
  result: ScheduleResult,
  window_: { from: DateStr; to: DateStr } = { from: result.projectStart, to: result.projectFinish },
): PlotCalendars {
  let calendar: WorkingCalendar | null = null;
  let calendarFor: ProgressCalendarFor = () => undefined;
  try {
    calendar = projectWorkingCalendar(sheet, toDayIndex(window_.from) - 400, toDayIndex(window_.to) + 400);
    calendarFor = progressCalendarFor(sheet, result, window_);
  } catch {
    // A calendar the engine could not compile either: the page keeps the built-in week rather than failing.
  }
  return { calendar, calendarFor };
}
