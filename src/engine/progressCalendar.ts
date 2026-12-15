import { compileCalendars } from "./calendar/calendar";
import type { WorkingCalendar } from "./calendar/calendar";
import { scheduleCalendarsFor } from "./bridge";
import type { ScheduleResult } from "./schedule/types";
import type { Sheet } from "../model";
import { toDayIndex } from "../model/dates";

/** Which calendar §4.7's progress line measures a row on — `progressLine`'s `calendarFor`. */
export type ProgressCalendarFor = (rowId: string) => WorkingCalendar | undefined;

/**
 * The calendars §4.7's progress line is measured against — each row on THE CALENDAR THE ENGINE
 * PLANNED IT ON: its own Calendar cell, else the people driving it (§4.1's resource term), else the
 * project's.
 *
 * ⚠⚠ **Until 0.6.5 this compiled `DEFAULT_CALENDAR` for every row**, from when a sheet could hold no
 * calendar at all. The dates came from the sheet's own calendars (`bridge.calendarsFor`) while the
 * line counted the built-in Monday-to-Friday between them — so on a four-day week a row's front landed
 * on a day nobody works, and "3 days behind" counted the Fridays.
 * ⚠ The row's calendar is read from the result (`explanation.calendar.id`, which always names a
 * defined calendar), not worked out again here: the engine already decided, and a second decision is
 * a second answer. The definitions come from `scheduleCalendarsFor`, the list the engine was handed —
 * a person's calendar exists nowhere else.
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
 * ⚠⚠ **And the PAGE is a third and fourth reader (0.6.5).** A printed plot and the Gantt image draw
 * the same line through `output/plotCalendars.ts`, which calls this — which is why it lives in
 * `engine/` and not beside the Gantt: `conductor/` and `output/` may not import `render/`. Until
 * then the page passed no per-row calendar, and its line counted plain calendar days.
 * `render/gantt/progressCalendar.ts` re-exports it for the screen's two readers.
 *
 * ⚠ Both screen callers pass the same `timelineWindow(derived)`, so the two compilations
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
 * ⚠ No window → every row `undefined` (plain days). The callers only ask with a schedule.
 */
export function progressCalendarFor(
  sheet: Sheet,
  result: ScheduleResult | null | undefined,
  window_: { from: string; to: string } | null | undefined,
): ProgressCalendarFor {
  if (!window_) return () => undefined;
  const defs = scheduleCalendarsFor(sheet);
  const compiled = compileCalendars(defs, toDayIndex(window_.from) - 400, toDayIndex(window_.to) + 400);
  const project = compiled.get(defs[0]!.id);
  return (rowId) => {
    const id = result?.tasks.get(rowId)?.explanation?.calendar.id;
    return (id !== undefined ? compiled.get(id) : undefined) ?? project;
  };
}
