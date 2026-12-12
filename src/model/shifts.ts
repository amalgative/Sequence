/**
 * §4.1's working day, as shift windows — `plan.md` §4.2's hour precision.
 *
 * ## ⚠⚠ Why this is in `model/` and not beside the calendar
 *
 * It began in `engine/calendar/calendar.ts`, which is where a working calendar
 * belongs. But `hoursPerDayOf` — in `model/scheduleSettings.ts` — has to answer
 * *"how long is a working day"* too, and `model` depends on NOTHING (`plan.md`
 * §5, enforced by `architecture.test.ts`). It could not reach up for the
 * arithmetic, so it did its own thing and **the two disagreed**.
 *
 * ⚠ Splitting by WHAT IS IMPORTED, the way that emptied `MODEL_REACHES_UP`:
 * this is vocabulary about `HH:MM` windows and knows nothing about scheduling —
 * the same shape as `menus.ts` and `viewSurfaces.ts` when they moved. It rests
 * on `dates.ts` alone.
 */

import { fromMinuteOfDay, MINUTES_PER_DAY, toMinuteOfDay } from "./dates";

/** One continuous working period within a day, as `HH:MM` clock times. */
export interface ShiftDef {
  /** `HH:MM`, 24-hour. */
  start: string;
  /** `HH:MM`. At or before `start` means the shift runs past midnight. */
  end: string;
}

/**
 * Total working minutes in a day of shifts — and the only validator of them.
 *
 * ⚠⚠ **Coverage is counted on a 1440-slot day rather than by comparing
 * intervals.** A shift may wrap past midnight, so interval comparison is
 * circular arithmetic, and circular arithmetic done in the head is where the
 * off-by-one lives. Marking each minute cannot get the wrap wrong, and 1440
 * bytes is nothing. **Clarity is the point here, not cleverness.**
 *
 * ⚠ Rejected, all for the same reason — the failure would otherwise be SILENT:
 *
 * - **No shifts at all.** A calendar on which nothing can ever be scheduled.
 * - **`end === start`.** Ambiguous between zero hours and twenty-four, and a
 *   reader cannot tell which was meant. §4.1 names no round-the-clock calendar;
 *   `7-day` means seven working DAYS, each with a shift inside it.
 * - **Overlapping shifts.** The same minute worked twice would make a day's
 *   total exceed the time in it.
 */
export function shiftMinutes(shifts: readonly ShiftDef[]): number {
  if (shifts.length === 0) throw new Error("A calendar with no shifts has no working time");
  const covered = new Uint8Array(MINUTES_PER_DAY);
  let total = 0;
  for (const shift of shifts) {
    const start = toMinuteOfDay(shift.start);
    const end = toMinuteOfDay(shift.end);
    const length = (end - start + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    if (length === 0) {
      throw new Error(
        `Shift ${shift.start}-${shift.end} is ambiguous: give an end that differs from its start`,
      );
    }
    for (let i = 0; i < length; i++) {
      const minute = (start + i) % MINUTES_PER_DAY;
      if (covered[minute] === 1) {
        throw new Error(`Shifts overlap at ${fromMinuteOfDay(minute)}`);
      }
      covered[minute] = 1;
    }
    total += length;
  }
  return total;
}

/**
 * The hours a day of these shifts works — **the one computation**, so the stored
 * side and the engine cannot answer differently.
 *
 * ⚠⚠ That is not a tidy-up. `WorkingCalendar` derived this from the shifts while
 * `hoursPerDayOf` read a stored `hoursPerDay` that shifts had stopped writing,
 * so a ten-hour pattern was 8 on one side and 10 on the other: `40h` converted
 * to five days and was then worked at ten hours a day.
 */
export function shiftHours(shifts: readonly ShiftDef[]): number {
  return shiftMinutes(shifts) / 60;
}
