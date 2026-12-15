import { DEFAULT_CALENDAR, compileCalendars, type CalendarDef, type WorkingCalendar } from "../../engine/calendar/calendar";
import { toDayIndex } from "../../model/dates";

/**
 * The calendar §4.7's progress line is measured against.
 *
 * ⚠⚠ **ONE DECISION, TWO READERS — and it became two readers on 2026-08-28.**
 * `Gantt.tsx` compiles this to DRAW the line; `ScheduleView.tsx` compiles it to
 * SAY how far a row deviates. **If those two disagreed, the timeline would speak
 * a different number from the one it is drawing**, and nothing would ever catch
 * it — a chart and an announcement have no common assertion between them.
 *
 * ⚠ That is not hypothetical arithmetic. `progressLine` degrades to PLAIN days
 * when handed no calendar, so an announcement that simply passed `undefined`
 * would report calendar days beside a chart drawn in working days, and be wrong
 * by exactly the weekends — most visibly on the rows most worth hearing about.
 *
 * ⚠ Both callers pass the same `timelineWindow(derived)`, so the two compilations
 * are identical rather than merely similar. `buildTimescale` derives its own
 * `from`/`to` from those same strings by `toDayIndex`, which is why lifting this
 * out of `Gantt.tsx` changed no number.
 *
 * ⚠ **±400 days of padding, and it is load-bearing.** `addWorkingDays` THROWS
 * past the compiled window rather than extrapolating, and a progress front can
 * legitimately land outside the programme's own span — a badly imported
 * percentage on a long task will do it. `progressLine` catches and degrades, so
 * too narrow a window is a silent unit change, not a crash.
 *
 * ⚠ Follows `projectCalendar` when present (falling back to `DEFAULT_CALENDAR`).
 * When per-row calendars arrive on progress lines, this is the seam that grows a
 * `rowId`, and `progressLine` already takes `calendarFor(rowId)` for that reason.
 */
export function compileProgressCalendar(
  window_: { from: string; to: string } | null | undefined,
  projectCalendar?: CalendarDef | null,
): WorkingCalendar | undefined {
  if (!window_) return undefined;
  const cal = projectCalendar ?? DEFAULT_CALENDAR;
  return compileCalendars(
    [cal],
    toDayIndex(window_.from) - 400,
    toDayIndex(window_.to) + 400,
  ).get(cal.id);
}
