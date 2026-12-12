/**
 * Working calendars — `spec.md` §4.1, ROADMAP 1.1.
 *
 * Every row may carry its own working pattern, which means "add 5 days" is a
 * **calendar walk, not arithmetic**, and that walk is the engine's hot path
 * (`plan.md` §4.2). So a calendar is compiled once into a prefix-sum index over
 * the project window, after which:
 *
 * - "is this day working?"            → one array read
 * - "count working days a..b"         → one subtraction
 * - "the nth working day from here"   → one binary search
 *
 * Assignment precedence is **row → resource → project** (§4.1). The row wins
 * because in construction the activity's working pattern is the fact and the
 * crew is substitutable.
 */

import { shiftHours, shiftMinutes, type ShiftDef } from "../../model/shifts";
import { isMilestone } from "../../model/duration";
import {
  dayOfWeek,
  addMinutes,
  fromDayIndex,
  instant,
  MINUTES_PER_DAY,
  toInstantStr,
  toDayIndex,
  toMinuteOfDay,
  WEEKDAY_NAMES,
  type DateStr,
  type DayIndex,
  type Instant,
  type WeekdayName,
} from "../../model/dates";

export interface CalendarDef {
  id: string;
  name: string;
  /** Which weekdays are working. Default: Mon–Fri. */
  workdays: WeekdayName[];
  /**
   * Hours in a working day.
   *
   * ⚠⚠ **DERIVED when `shifts` is present, and stating both is an ERROR** — see
   * `shiftMinutes`. One fact in two places, silently disagreeing, is this
   * codebase's most-repeated defect; a calendar whose shifts say seven hours
   * while this says eight would convert `40h` against one and schedule against
   * the other.
   */
  hoursPerDay?: number;
  /**
   * §4.1's working day, as one or more **shift windows**.
   *
   * ⚠ Absent means day-grained: the calendar knows how MUCH work fits in a day
   * and not WHEN, which is every stored programme today and stays correct while
   * `hourPrecision` is off (§4.2).
   *
   * ⚠⚠ **A break is the GAP BETWEEN shifts, not a concept of its own** —
   * `[08:00–12:00, 13:00–17:00]` is an eight-hour day with an hour for lunch.
   * Modelling breaks separately would let a break sit outside every shift, a
   * state with no meaning that every reader would have to handle.
   *
   * ⚠ A shift whose end is at or before its start **runs past midnight** —
   * §4.1's `Night shift`, `[22:00–06:00]`. It belongs to the day it STARTS on.
   */
  shifts?: ShiftDef[];
  /**
   * Exceptions run in **both** directions (§4.1) — a site shutdown removes a
   * working day, a Saturday pour adds one. `working: false` beats the weekday
   * pattern; `working: true` overrides a non-working weekday.
   */
  exceptions?: { date: DateStr; working: boolean; note?: string }[];
}

export const DEFAULT_CALENDAR: CalendarDef = {
  id: "cal_default",
  name: "Standard 5-day",
  workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
  hoursPerDay: 8,
};

/** A compiled calendar. Build once per window, then query freely. */
export class WorkingCalendar {
  readonly id: string;
  readonly name: string;
  readonly hoursPerDay: number;
  /** §4.1's shift windows, or `null` on a day-grained calendar. */
  readonly shifts: readonly ShiftDef[] | null;
  /**
   * The same windows as minutes, sorted by start — the form the arithmetic uses.
   *
   * ⚠ Sorted ONCE here because `elapsed` inside a day is defined by the order
   * they are walked in. Sorting at each call would be the same list ordered by
   * whoever asked, and two callers could disagree about a moment.
   */
  private readonly windows: readonly { start: number; length: number }[] | null;
  /** Working minutes in one working day. 0 when day-grained. */
  private readonly minutesPerDay: number;
  private readonly from: DayIndex;
  private readonly to: DayIndex;
  /** `cum[i]` = working days in `[from, from+i]` inclusive. */
  private readonly cum: Int32Array;
  private readonly working: Uint8Array;

  constructor(def: CalendarDef, from: DayIndex, to: DayIndex) {
    if (to < from) throw new Error("Calendar window ends before it starts");
    this.id = def.id;
    this.name = def.name;
    /**
     * ⚠⚠ **Shifts WIN and a disagreement THROWS**, rather than one quietly
     * shadowing the other. If both are stated and differ, the programme would
     * convert `40h` against one number and schedule against the other — the
     * defect shape this repo keeps finding, made unreachable here.
     *
     * ⚠ No stored calendar carries `shifts` yet, so nothing can trip this on
     * data that already exists.
     */
    this.shifts = def.shifts ?? null;
    if (def.shifts) {
      const minutes = shiftMinutes(def.shifts);
      // ⚠⚠ THE SHARED computation — `hoursPerDayOf` calls the same one, so
      // the stored side and the engine cannot answer this differently again.
      const derived = shiftHours(def.shifts);
      if (def.hoursPerDay !== undefined && def.hoursPerDay !== derived) {
        throw new Error(
          `Calendar "${def.id}" states hoursPerDay ${def.hoursPerDay} but its shifts work ${derived}`,
        );
      }
      this.hoursPerDay = derived;
      this.minutesPerDay = minutes;
      this.windows = def.shifts
        .map((shift) => {
          const start = toMinuteOfDay(shift.start);
          const end = toMinuteOfDay(shift.end);
          return { start, length: (end - start + MINUTES_PER_DAY) % MINUTES_PER_DAY };
        })
        .sort((a, b) => a.start - b.start);
    } else {
      this.hoursPerDay = def.hoursPerDay ?? 8;
      this.minutesPerDay = 0;
      this.windows = null;
    }
    this.from = from;
    this.to = to;

    const workdayMask = new Array(7).fill(false);
    for (const d of def.workdays) {
      const i = WEEKDAY_NAMES.indexOf(d);
      if (i < 0) throw new Error(`Unknown weekday: ${d}`);
      workdayMask[i] = true;
    }
    const overrides = new Map<DayIndex, boolean>();
    for (const e of def.exceptions ?? []) overrides.set(toDayIndex(e.date), e.working);

    /**
     * ⚠ Three flat passes — the week's pattern, the exceptions laid over it, then the running
     * count — rather than one pass asking the exception map and `dayOfWeek` for every day. The
     * engine sizes this window generously (`windowFor` in `schedule.ts`): ~290,000 days per
     * calendar on a 10,000-row programme, compiled on every recalculation. The per-day map lookup
     * was most of that; the answer is the same day for day (`calendarCompile.test.ts` pins it against
     * the per-day definition).
     * ⚠ An exception whose `working` is missing falls back to the weekday, as `??` did: the LAST
     * entry for a date is the one the map holds, so a later blank entry still un-sets an earlier one.
     */
    const n = to - from + 1;
    const working = new Uint8Array(n);
    const cum = new Int32Array(n);
    let dow = dayOfWeek(from);
    for (let i = 0; i < n; i++) {
      working[i] = workdayMask[dow] ? 1 : 0;
      if (++dow === 7) dow = 0;
    }
    for (const [day, isWorking] of overrides) {
      if (isWorking === undefined || isWorking === null) continue;
      const i = day - from;
      if (i >= 0 && i < n) working[i] = isWorking ? 1 : 0;
    }
    let running = 0;
    for (let i = 0; i < n; i++) {
      running += working[i]!;
      cum[i] = running;
    }
    this.working = working;
    this.cum = cum;
  }

  /** True if the calendar has no working day at all — a definable, fatal mistake. */
  get isEmpty(): boolean {
    return this.cum.length === 0 || this.cum[this.cum.length - 1] === 0;
  }

  private idx(day: DayIndex): number {
    if (day < this.from || day > this.to) {
      throw new RangeError(
        `Day ${fromDayIndex(day)} is outside calendar "${this.id}" window ` +
          `${fromDayIndex(this.from)}..${fromDayIndex(this.to)}. Widen the window: ` +
          `the engine sizes it from the project's dates, so this means a date escaped that estimate.`,
      );
    }
    return day - this.from;
  }

  isWorking(day: DayIndex): boolean {
    return this.working[this.idx(day)] === 1;
  }

  /** Working days in `[a, b]` **inclusive** — `spec.md`'s date convention. */
  countWorkingDays(a: DayIndex, b: DayIndex): number {
    if (b < a) return 0;
    const hi = this.cum[this.idx(b)];
    const lo = a > this.from ? this.cum[this.idx(a) - 1] : 0;
    return hi - lo;
  }

  /** The first working day at or after `day`. Snapping forward is the default. */
  snapForward(day: DayIndex): DayIndex {
    for (let d = day; d <= this.to; d++) if (this.working[d - this.from] === 1) return d;
    throw new RangeError(`No working day at or after ${fromDayIndex(day)} in "${this.id}"`);
  }

  /** The last working day at or before `day`. Used by the backward pass. */
  snapBackward(day: DayIndex): DayIndex {
    for (let d = day; d >= this.from; d--) if (this.working[d - this.from] === 1) return d;
    throw new RangeError(`No working day at or before ${fromDayIndex(day)} in "${this.id}"`);
  }

  /**
   * The finish of a task starting on `start` and lasting `days` working days.
   *
   * **Dates are inclusive** (`spec.md` Conventions): a task starting Monday with
   * a 5d duration finishes Friday, not the following Monday. The start day is
   * working day number one.
   *
   * A milestone is a point in time, so finish === start — the rule is
   * `model/duration.isMilestone`, which every site that asks now shares. ⚠ It
   * was written out here and in four other places, and a mutation of the
   * function itself left the whole suite green because nothing called it.
   */
  finishOf(start: DayIndex, days: number): DayIndex {
    if (days < 0) throw new Error(`Negative duration: ${days}`);
    const s = this.snapForward(start);
    if (isMilestone(days)) return s;
    return this.addWorkingDays(s, days - 1);
  }

  /** `n` working days after `day`, where `day` itself must be working. n may be 0. */
  addWorkingDays(day: DayIndex, n: number): DayIndex {
    if (n < 0) return this.subWorkingDays(day, -n);
    const s = this.snapForward(day);
    if (n === 0) return s;
    const target = this.cum[this.idx(s)] + n;
    // Binary search the first index whose cumulative count reaches `target`.
    let lo = this.idx(s);
    let hi = this.cum.length - 1;
    if (this.cum[hi] < target) {
      throw new RangeError(
        `Adding ${n} working days to ${fromDayIndex(s)} runs past calendar "${this.id}"'s window`,
      );
    }
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] >= target) hi = mid;
      else lo = mid + 1;
    }
    return this.from + lo;
  }

  /** `n` working days before `day`. */
  subWorkingDays(day: DayIndex, n: number): DayIndex {
    if (n < 0) return this.addWorkingDays(day, -n);
    const s = this.snapBackward(day);
    if (n === 0) return s;
    const target = this.cum[this.idx(s)] - n;
    if (target < 1) {
      throw new RangeError(
        `Subtracting ${n} working days from ${fromDayIndex(s)} runs before calendar "${this.id}"'s window`,
      );
    }
    let lo = 0;
    let hi = this.idx(s);
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] >= target) hi = mid;
      else lo = mid + 1;
    }
    return this.from + lo;
  }

  /** Non-working days consumed inside `[a, b]` — surfaced by §4.9's explanation. */
  nonWorkingDaysIn(a: DayIndex, b: DayIndex): DateStr[] {
    const out: DateStr[] = [];
    for (let d = a; d <= b; d++) if (!this.isWorking(d)) out.push(fromDayIndex(d));
    return out;
  }

  /* ── §4.2's hour precision: the same calendar, counted in minutes ──────────
   *
   * ⚠⚠ **The whole of this section is expressed as a WORKING-MINUTE ORDINAL** —
   * how many working minutes of this calendar have elapsed before a moment —
   * because that turns every question below into integer addition on ONE axis.
   * `cum` already counts working DAYS, and a working day is `minutesPerDay`
   * minutes, so the ordinal is `workingDaysBefore(day) × minutesPerDay +
   * minutes into that day's shifts`. No second cumulative array is needed.
   *
   * ⚠ Everything here REQUIRES shifts. A day-grained calendar knows how much
   * work fits in a day and not when, and answering anyway would mean inventing
   * a working day's shape — which is the decision this design refused to make
   * implicitly.
   */

  private requireWindows(): readonly { start: number; length: number }[] {
    if (!this.windows) {
      throw new Error(
        `Calendar "${this.id}" has no shifts, so it cannot answer a question about minutes. ` +
          `Hour precision needs a working day with a shape.`,
      );
    }
    return this.windows;
  }

  /** Working days strictly before `day`. */
  private workingDaysBefore(day: DayIndex): number {
    if (day <= this.from) return 0;
    return this.cum[this.idx(day - 1)]!;
  }

  /**
   * Which day's shift an instant falls in, and how far into that day's work.
   *
   * ⚠⚠ **The owning day is not always `at.day`.** A shift may run past midnight
   * (§4.1's `Night shift`), so 03:00 on Tuesday can be Monday's working time.
   * A shift is shorter than a day, so it can spill into the NEXT day only —
   * which is why exactly two candidates are tried and no loop is needed.
   */
  private locate(at: Instant): { day: DayIndex; elapsed: number } | null {
    const windows = this.requireWindows();
    const absolute = at.day * MINUTES_PER_DAY + at.minute;
    for (const day of [at.day, at.day - 1]) {
      if (day < this.from || day > this.to) continue;
      if (this.working[this.idx(day)] !== 1) continue;
      let elapsed = 0;
      for (const w of windows) {
        const start = day * MINUTES_PER_DAY + w.start;
        if (absolute >= start && absolute < start + w.length) {
          return { day, elapsed: elapsed + (absolute - start) };
        }
        elapsed += w.length;
      }
    }
    return null;
  }

  /** Is work happening at this moment? */
  isWorkingInstant(at: Instant): boolean {
    return this.locate(at) !== null;
  }

  /**
   * The first working moment at or after `at` — `snapForward`'s minute twin.
   *
   * ⚠ Days ascend and each day's windows are sorted, so absolute shift starts
   * ascend too: the FIRST start at or after `at` is the earliest one, and the
   * scan can stop the moment it finds one.
   */
  snapForwardInstant(at: Instant): Instant {
    const windows = this.requireWindows();
    if (this.locate(at)) return at;
    const absolute = at.day * MINUTES_PER_DAY + at.minute;
    for (let day = Math.max(at.day, this.from); day <= this.to; day++) {
      if (this.working[this.idx(day)] !== 1) continue;
      for (const w of windows) {
        const start = day * MINUTES_PER_DAY + w.start;
        if (start >= absolute) return instant(day, w.start);
      }
    }
    throw new RangeError(`No working minute at or after ${toInstantStr(at)} in "${this.id}"`);
  }

  /** Working minutes elapsed before `at`. `at` must be a working moment. */
  private ordinalOf(at: Instant): number {
    const here = this.locate(at);
    if (!here) throw new RangeError(`No work happens at ${toInstantStr(at)} in "${this.id}"`);
    return this.workingDaysBefore(here.day) * this.minutesPerDay + here.elapsed;
  }

  /** The inverse: the moment `n` working minutes into this calendar's window. */
  private instantAtOrdinal(n: number): Instant {
    const windows = this.requireWindows();
    if (n < 0) throw new RangeError(`Working minutes run before calendar "${this.id}"'s window`);
    const target = Math.floor(n / this.minutesPerDay) + 1;
    let remaining = n % this.minutesPerDay;
    if (this.cum[this.cum.length - 1]! < target) {
      throw new RangeError(`Working minutes run past calendar "${this.id}"'s window`);
    }
    let lo = 0;
    let hi = this.cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid]! >= target) hi = mid;
      else lo = mid + 1;
    }
    const day = this.from + lo;
    for (const w of windows) {
      // ⚠ `instant()` carries a wrapping shift into the next day for us — a
      // night shift's 23:00 + 120 minutes is 01:00 tomorrow, normalised once.
      if (remaining < w.length) return instant(day, w.start + remaining);
      remaining -= w.length;
    }
    /* c8 ignore next */
    throw new Error(`Unreachable: ${remaining} minutes left over within one day`);
  }

  /**
   * The last working moment at or before `at` — `snapBackward`'s minute twin.
   *
   * ⚠ Days descend and each day's windows are walked in reverse, so absolute
   * shift ENDS descend too and the first one at or before `at` is the latest.
   */
  snapBackwardInstant(at: Instant): Instant {
    const windows = this.requireWindows();
    if (this.locate(at)) return at;
    const absolute = at.day * MINUTES_PER_DAY + at.minute;
    for (let day = Math.min(at.day, this.to); day >= this.from; day--) {
      if (this.working[this.idx(day)] !== 1) continue;
      for (let i = windows.length - 1; i >= 0; i--) {
        const w = windows[i]!;
        // ⚠ The LAST worked minute of the window, not its exclusive end.
        const last = day * MINUTES_PER_DAY + w.start + w.length - 1;
        if (last <= absolute) return instant(day, w.start + w.length - 1);
      }
    }
    throw new RangeError(`No working minute at or before ${toInstantStr(at)} in "${this.id}"`);
  }

  /**
   * The mirror of `finishOfMinutes`: where work must START to stop at `finish`.
   *
   * ⚠ `finish` is the moment work STOPS, so the last minute actually worked is
   * the one before it — the same off-by-one `finishOfMinutes` documents, taken
   * the other way round.
   */
  startOfMinutes(finish: Instant, minutes: number): Instant {
    if (minutes < 0) throw new Error(`Negative duration: ${minutes}`);
    if (minutes === 0) return this.snapBackwardInstant(finish);
    const lastWorked = this.snapBackwardInstant(addMinutes(finish, -1));
    return this.instantAtOrdinal(this.ordinalOf(lastWorked) - minutes + 1);
  }

  /** `n` working minutes after `at`, snapping forward first if `at` is idle. */
  addWorkingMinutes(at: Instant, minutes: number): Instant {
    return this.instantAtOrdinal(this.ordinalOf(this.snapForwardInstant(at)) + minutes);
  }

  /**
   * `n` working minutes BEFORE `at`, snapping backward first.
   *
   * ⚠ Backward, not forward — the mirror of `subWorkingDays`. Snapping the
   * wrong way at an idle moment would silently cross a weekend before counting.
   */
  subWorkingMinutes(at: Instant, minutes: number): Instant {
    return this.instantAtOrdinal(this.ordinalOf(this.snapBackwardInstant(at)) - minutes);
  }

  /**
   * Working minutes from `a` to `b`, signed. Both must be working moments.
   *
   * ⚠ A DISTANCE, so there is no inclusive `- 1` here — that correction belongs
   * to counting whole days, where the first day counts as one. Two consecutive
   * working minutes are one minute apart, not two.
   */
  workingMinutesBetween(a: Instant, b: Instant): number {
    return this.ordinalOf(b) - this.ordinalOf(a);
  }

  /**
   * When a task of `minutes` working minutes starting at `start` STOPS.
   *
   * ⚠⚠ **The last worked minute plus one, NOT the ordinal plus `minutes`**, and
   * the difference is real. An ordinal identifies a minute of work, so the
   * moment after a full day's work and the moment the next day's work begins
   * share one ordinal — 17:00 Monday and 08:00 Tuesday are the same point on
   * that axis but different `Instant`s. Taking the LAST worked minute and adding
   * one lands on 17:00 Monday, which is what a reader means by "it finishes at
   * five", and keeps `dayOf` agreeing with day-grained `finishOf`.
   *
   * ⚠ `minutes === 0` is a milestone: a point in time, so finish === start —
   * the same rule `finishOf` states for a zero-day duration.
   */
  finishOfMinutes(start: Instant, minutes: number): Instant {
    if (minutes < 0) throw new Error(`Negative duration: ${minutes}`);
    const from = this.snapForwardInstant(start);
    if (minutes === 0) return from;
    return addMinutes(this.instantAtOrdinal(this.ordinalOf(from) + minutes - 1), 1);
  }
}

/** Compile a set of definitions over one shared window. */
export function compileCalendars(
  defs: CalendarDef[],
  from: DayIndex,
  to: DayIndex,
): Map<string, WorkingCalendar> {
  const out = new Map<string, WorkingCalendar>();
  for (const def of defs) out.set(def.id, new WorkingCalendar(def, from, to));
  return out;
}
