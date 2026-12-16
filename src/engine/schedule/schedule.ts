/**
 * The forward and backward passes — `spec.md` §4.3–§4.6, ROADMAP 1.5–1.7, 1.10.
 *
 * Pure in, pure out (`plan.md` A3). No I/O, no DOM, no clock — the data date is
 * an input. The same input always produces the same output, which is what lets
 * the client and the server both run this and agree by construction (A4).
 *
 * Two things here are not the textbook algorithm, and both are deliberate:
 *
 * - **Negative float is preserved, never clamped** (§4.3). Negative float is
 *   information: it is the schedule telling you a hard constraint cannot be met.
 *   Clamping it at zero is how a programme lies.
 * - **Every date carries its reason** (`plan.md` invariant 3). The passes emit
 *   the driving predecessor, the binding constraint, the calendar and the float
 *   as they go. §4.9's panel is a *view* of engine output, not a second
 *   calculation — computing it later would mean re-deriving what was thrown away.
 */

import {
  compileCalendars,
  DEFAULT_CALENDAR,
  WorkingCalendar,
  type CalendarDef,
} from "../calendar/calendar";
import {
  fromDayIndex,
  instant,
  MINUTES_PER_DAY,
  toDayIndex,
  type DateStr,
  type DayIndex,
  type Instant,
} from "../../model/dates";
import { buildGraph, describeCycle } from "./graph";
import type {
  Cycle,
  Explanation,
  Link,
  ScheduleInput,
  ScheduleResult,
  TaskInput,
  TaskResult,
  TaskSegment,
  TaskStatus,
} from "./types";
import type { ConstraintType, RelationshipType } from "../../model";
import { isMilestone } from "../../model/duration";

interface Working {
  input: TaskInput;
  cal: WorkingCalendar;
  calSource: "row" | "resource" | "project";
  es: DayIndex;
  ef: DayIndex;
  ls: DayIndex;
  lf: DayIndex;
  explanation: Explanation;
  hasChildren: boolean;
  freeFloat: number;
  /**
   * WHICH successor `freeFloat` was measured against — §4.9 item 4's *"and what
   * would consume them"*. Undefined when the row has no successors, where free
   * float runs to the project finish and there is nothing to name.
   */
  freeFloatBoundBy?: { id: string; type: RelationshipType; andOthers: number };
  status: TaskStatus;
  remainingDays: number;
  /**
   * Where the REMAINING work of an in-progress row starts — the data date, or
   * later under retained logic. Undefined on every other row.
   *
   * ⚠⚠ **An in-progress row's float is the float of its remainder** (§4.3 read
   * with §4.7). `es` stays the actual start, because that is the fact the bar is
   * drawn from; but a start that has happened cannot slip, so measuring
   * `late start − early start` from it compared a late start derived from the
   * row's WHOLE duration with an early start that was history. On-plan progress
   * hid it — elapsed + remaining = duration makes the two errors cancel — and any
   * row behind or ahead of plan showed float it did not have: a driving task one
   * day behind read 1d of float and dropped off the critical path.
   */
  rs?: DayIndex;
  /** Set by `finish()` — see `totalFloatOf`. */
  totalFloat: number;
  percentComplete: number;
  /** §4.8 — set on summaries only, when the rollup weighting is chosen. */
  rollupBasis?: "duration" | "cost";
  /** §4.8's summary Duration — see `TaskResult.spanDays`. Summaries only. */
  spanDays?: number;
  /**
   * §4.2's pauses still ahead of a STARTED row's remaining work, in working days — what its
   * remainder's span adds to the remaining duration. Set by the forward pass; the backward pass
   * lays the same span back. 0 on every other row.
   */
  pauseAhead: number;
}

/**
 * ## The pass's TIME AXIS — the boundary `plan.md` §7.9 said did not exist
 *
 * ⚠⚠ **§620 recorded *"there is no boundary to convert at — every module
 * converts its own fields at the point of use"*, and concluded a tree-wide
 * funnel was the prerequisite. Measured against the pass, that is the wrong
 * scope.** `schedule.ts` needs a boundary; the other 23 files convert STORED
 * data and are none of its business. This is that boundary, and only that.
 *
 * A `TimePoint` is wherever the pass is currently counting: a `DayIndex` today,
 * and an absolute minute once §4.2's hour precision drives the arithmetic. The
 * pass body never needs to know which — **measured, not assumed**: of the ~38
 * sites touching `es`/`ef`/`ls`/`lf`, all but the conversions below are
 * comparisons, `Math.min`/`Math.max` and assignment, every one of which holds on
 * any axis that increases with time. The calendar-aware work was already funnelled
 * through `finishFor`, `startFor`, `shift`, `floatBetween` and the calendar itself.
 *
 * ⚠⚠ **So the ONLY thing that must change per axis is where a DATE becomes a
 * point and back** — which is exactly what this interface is, and why
 * `dateBoundary.test.ts` fails if a raw `toDayIndex`/`fromDayIndex` reappears on
 * pass state. ⚠ A `TimePoint` is a bare number rather than a struct because
 * within one `schedule()` call the axis is uniform; the struct in `model/dates.ts`
 * guards the OTHER problem, mixing units across the 27 files that take a
 * `DayIndex`, and that reasoning does not transfer here.
 */
type TimePoint = number;

interface TimeAxis {
  /**
   * A stored `YYYY-MM-DD` becoming the EARLIEST point belonging to that date —
   * the moment a span beginning on it starts at.
   */
  fromDate(date: DateStr): TimePoint;
  /**
   * The LATEST point belonging to that date — the moment a span ending on it
   * stops at.
   *
   * ⚠⚠ **A stored date is a DAY, and a day is an interval.** Which end of it is
   * meant depends entirely on what the field is for, and on the day axis the
   * question is invisible because a day IS the unit: both answers are the same
   * index, which is why nothing has ever had to ask. On a minute axis they are
   * 1,439 minutes apart, and using the wrong one is a whole day of error.
   *
   * ⚠ `finishNoLaterThan 16th` is satisfied by stopping at 17:00 on the 16th, so
   * its bound is the END of the 16th; `startNoEarlierThan 16th` is satisfied by
   * starting at 08:00, so its bound is the BEGINNING. Every date the pass reads
   * is one or the other, and each one is now stated.
   */
  endOfDate(date: DateStr): TimePoint;
  /** A point becoming the date it falls on — display and interchange. */
  toDate(at: TimePoint): DateStr;
  /** The day a point falls on: `TaskResult.startDay`, always a whole day. */
  dayOf(at: TimePoint): DayIndex;
  /**
   * The precise moment, or `undefined` when this axis has no time of day.
   *
   * ⚠ The only place the pass's own unit becomes visible outside it. A
   * day-grained axis answers `undefined` rather than midnight, so a consumer
   * cannot draw a time that was never scheduled.
   */
  momentOf(at: TimePoint): Instant | undefined;

  /* ── The calendar-aware operations ────────────────────────────────────────
   *
   * ⚠⚠ **These live on the axis rather than beside the pass because they are
   * the ONLY arithmetic that differs per unit.** Everything else the pass does
   * with a point — compare it, take a `Math.min`, assign it — is true of any
   * axis that increases with time. Leaving these as free functions would mean a
   * second copy of the pass to call the other set, which is the duplication
   * this codebase treats as a defect in itself.
   *
   * ⚠ Each takes the calendar because §4.1 resolves it per ROW, so there is no
   * one calendar an axis could hold.
   */

  /**
   * Where a task of `t`'s duration starting at `start` finishes.
   * ⚠ Its SPAN: the work plus any pauses it carries (§4.2's split task, `pauseDays`).
   */
  finishOf(cal: WorkingCalendar, start: TimePoint, t: TaskInput): TimePoint;
  /** The mirror: where it must start to finish at `finish`. */
  startOf(cal: WorkingCalendar, finish: TimePoint, t: TaskInput): TimePoint;
  /**
   * `days` of CALENDAR time as points on this axis — how far an elapsed row's pause reaches.
   * Ceiled on the day axis exactly as `elapsedDays` ceils an elapsed duration.
   */
  elapsedUnits(days: number): number;
  /** `n` DAYS of lag from `at`. Negative is a lead. */
  shift(cal: WorkingCalendar, at: TimePoint, n: number, elapsed?: boolean): TimePoint;
  /**
   * The earliest a successor may start, given a predecessor finishing at
   * `finish` — an FS link's whole rule, plus `lagDays`.
   *
   * ⚠⚠ **This exists because `shift(cal, p.ef, 1 + lagDays)` conflated two
   * different units and the day axis hid it.** `ef` is the last unit WORKED, so
   * the successor begins one unit later; the `1` is *one unit of separation*
   * while `lagDays` is *days of lag*. On the day axis both are days and adding
   * them is correct. On a minute axis the separation is ONE MINUTE and the lag
   * is still days, and `1 + lagDays` would be a day and a half of nonsense.
   */
  afterFinish(cal: WorkingCalendar, finish: TimePoint, lagDays: number, elapsed?: boolean): TimePoint;
  /**
   * The backward pass's mirror: the LATEST point `x` with `afterFinish(cal, x, lagDays, elapsed) <=
   * start` — the exact inverse, on the same (successor's) calendar.
   *
   * ⚠⚠ **Not snapped to anything.** The answer may be a day the SUCCESSOR's calendar does not work
   * (a Sunday before a Monday start), and whether the predecessor can finish there is a question
   * for the PREDECESSOR's calendar, which the caller asks. Snapping it here, on the successor's
   * calendar, is how a 7-day row lost the weekend it really has.
   */
  beforeStart(cal: WorkingCalendar, start: TimePoint, lagDays: number, elapsed?: boolean): TimePoint;
  /**
   * The exact inverse of `shift`: the LATEST point `x` with `shift(cal, x, n, elapsed) <= at`.
   *
   * ⚠ Not `shift(cal, at, -n)`. Forwards, a working-day shift lands on a working point, so a bound
   * `at` on a non-working day (an elapsed successor's Sunday late start) is really the working point
   * BEFORE it — and `shift(at, 0)` snaps it FORWARD, the wrong way, handing out a day of float.
   */
  unshift(cal: WorkingCalendar, at: TimePoint, n: number, elapsed?: boolean): TimePoint;
  /** Slack between two points, in WORKING DAYS — float's unit, on every axis. */
  between(cal: WorkingCalendar, a: TimePoint, b: TimePoint): number;
  /** The first working point at or after `at`. */
  snapForward(cal: WorkingCalendar, at: TimePoint): TimePoint;
  /** The last working point at or before `at`. */
  snapBackward(cal: WorkingCalendar, at: TimePoint): TimePoint;
  /** Non-working days inside a span — §4.9's explanation. */
  nonWorkingDaysIn(cal: WorkingCalendar, a: TimePoint, b: TimePoint): DateStr[];
  /**
   * WORKING DAYS occupied by a span that starts at `a` and whose last unit
   * worked is `b` — §4.8's summary Duration. Inclusive of both ends, so a span
   * of one working day is 1, which `between` (a distance) would call 0.
   */
  workingDaysIn(cal: WorkingCalendar, a: TimePoint, b: TimePoint, exclusiveEnd?: boolean): number;
}

/**
 * Whole days — what every programme uses, and what `hourPrecision: false` means.
 *
 * ⚠ `dayOf` is the identity because on this axis a point IS a day. That is the
 * line that stops being trivial when the minute axis arrives, and it is why
 * `startDay`/`finishDay` go through it rather than reading `w.es` directly.
 *
 * ⚠⚠ `fromDate` and `endOfDate` are THE SAME FUNCTION here, and that is the
 * whole reason the distinction has never had to be made: a day is the unit, so
 * its first and last points are one index. Stating it twice is what lets the
 * minute axis answer differently without touching a single call site.
 */
const DAY_AXIS: TimeAxis = {
  fromDate: toDayIndex,
  endOfDate: toDayIndex,
  toDate: fromDayIndex,
  dayOf: (at) => at,
  // ⚠ There is no time of day on this axis, and saying so is the point.
  momentOf: () => undefined,

  /** Elapsed durations ignore every calendar (§4.2), so they get their own arithmetic. */
  // ⚠ `pauseDays(t)` — §4.2's split task: the pauses lengthen the SPAN, the work stays the work.
  finishOf(cal, start, t) {
    if (t.elapsed) {
      const d = elapsedDays(t);
      return d === 0 ? start : start + d + pauseDays(t) - 1;
    }
    return cal.finishOf(start, t.durationDays + pauseDays(t));
  },
  startOf(cal, finish, t) {
    if (t.elapsed) {
      const d = elapsedDays(t);
      return d === 0 ? finish : finish - d - pauseDays(t) + 1;
    }
    if (isMilestone(t.durationDays)) return cal.snapBackward(finish);
    return cal.subWorkingDays(cal.snapBackward(finish), t.durationDays + pauseDays(t) - 1);
  },
  elapsedUnits: (days) => Math.ceil(days),
  /**
   * ⛔ An ELAPSED lag counts calendar days and then lands on `cal`'s next working day, exactly as a
   * working-day lag always has (`addWorkingDays` snaps). Without the snap, FS+1ed after a Thursday
   * finish STARTED a Mon–Fri successor on Saturday, and an FF bound on a Saturday was snapped BACK
   * to Friday by `startOf` — finishing the successor before the link allowed. `unshift` undoes the
   * snap; `linkMirror.test.ts`.
   * ⚠ CEILED, as `elapsedDays` ceils a duration: an import's `0.5ed` (12 hours) would otherwise be a
   * half-day index no calendar can find. A working-day lag rounds the same way (`addWorkingDays`
   * searches an integer cumulative count), so `+0.5ed` and `+0.5d` agree.
   */
  shift(cal, at, n, elapsed) {
    if (elapsed) return cal.snapForward(at + Math.ceil(n));
    return n >= 0 ? cal.addWorkingDays(at, n) : cal.subWorkingDays(at, -n);
  },
  /** Working days from `a` to `b`, signed. 0 when they are the same working day. */
  between(cal, a, b) {
    if (b >= a) return cal.countWorkingDays(a, b) - 1;
    return -(cal.countWorkingDays(b, a) - 1);
  },
  snapForward: (cal, at) => cal.snapForward(at),
  snapBackward: (cal, at) => cal.snapBackward(at),
  nonWorkingDaysIn: (cal, a, b) => cal.nonWorkingDaysIn(a, b),
  workingDaysIn: (cal, a, b) => cal.countWorkingDays(a, b),

  /**
   * ⛔⛔ **The next working day AFTER the finish — `snapForward(finish + 1)` — and NOT
   * `shift(finish, 1 + lagDays)`.** They agree whenever the finish is a working day, which is
   * why the old form survived: `addWorkingDays` SNAPS a non-working start forward before it
   * counts, so a predecessor finishing on a Sunday (a 7ed cure, §4.2; a typed actual) became
   * Monday + 1 = TUESDAY, and every row upstream of the successor read a phantom day of float.
   * Found 2026-10-03 on the worked example's Cure → Strip formwork; `nonWorkingFinish.test.ts`.
   * ⚠ This is the minute axis's rule below, at day grain. A working-day lag counts from that
   * Monday; an ELAPSED lag counts calendar days from the day after the finish, and then lands on
   * the next working day (`shift`).
   */
  afterFinish(cal, finish, lagDays, elapsed) {
    if (elapsed) return this.shift(cal, finish + 1, lagDays, true);
    const next = cal.snapForward(finish + 1);
    return lagDays === 0 ? next : this.shift(cal, next, lagDays);
  },
  /**
   * ⚠ Snap the start BACK, undo the lag, then the point just before: a successor's working-day
   * start is a working day in the forward pass, so a late start on a Saturday really means
   * "Friday". ⚠⚠ The point before is a CALENDAR day — `- 1`, not one working day — because the
   * forward pass's `snapForward(finish + 1)` maps a Friday, Saturday and Sunday finish to the same
   * Monday; which of them the predecessor can use is its own calendar's business (`backwardPass`).
   * An ELAPSED lag is plain calendar arithmetic, as forwards, from the snapped-back start.
   */
  beforeStart(cal, start, lagDays, elapsed) {
    return this.unshift(cal, start, lagDays, elapsed) - 1;
  },
  /**
   * ⚠ Snap BACK first, for an elapsed lag too: forwards the answer is `snapForward(x + n)`, and
   * `snapForward(y) <= at` exactly when `y <= snapBackward(at)`. Undoing the lag from `at` itself
   * read an elapsed successor's Sunday late start as reachable from Friday + 1ed — which really
   * starts it Monday.
   */
  unshift(cal, at, n, elapsed) {
    const s = cal.snapBackward(at);
    if (elapsed) return s - Math.ceil(n);
    return n === 0 ? s : this.shift(cal, s, -n);
  },
};

/**
 * §4.2's hour precision — the same pass, counted in minutes.
 *
 * A point is an absolute minute since the epoch, `day × 1440 + minute`. It stays
 * a plain integer that increases with time, which is the only property the pass
 * body relies on, so **nothing outside this object changes to schedule by the
 * hour.**
 *
 * ⚠⚠ **`ef` is the LAST MINUTE WORKED, not the moment work stops**, mirroring
 * the day axis where `ef` is the last DAY worked (`spec.md`'s inclusive dates).
 * `finishOfMinutes` answers with the stop moment — 12:00, not 11:59 — so every
 * conversion here is off by that one minute, deliberately and in one direction.
 * Reading a stop moment as a finish would report a task ending at 17:00 as
 * finishing on the day whose work begins at 17:00 for a night shift.
 *
 * ⚠⚠ **Elapsed durations are NOT ceiled here, and that is a real difference.**
 * `elapsedDays` rounds up because a `DayIndex` cannot hold half a day; a minute
 * axis can, so `0.5ed` is twelve hours of calendar time rather than a whole day.
 * The ceiling was a limit of the representation, not a rule of §4.2.
 */
const at = (p: TimePoint): Instant => instant(Math.floor(p / MINUTES_PER_DAY), p % MINUTES_PER_DAY);
const pt = (i: Instant): TimePoint => i.day * MINUTES_PER_DAY + i.minute;
/** A duration in days becoming working minutes on this calendar. */
const workMin = (cal: WorkingCalendar, days: number): number =>
  Math.round(days * cal.hoursPerDay * 60);

const MINUTE_AXIS: TimeAxis = {
  fromDate: (d) => toDayIndex(d) * MINUTES_PER_DAY,
  endOfDate: (d) => toDayIndex(d) * MINUTES_PER_DAY + MINUTES_PER_DAY - 1,
  toDate: (p) => fromDayIndex(Math.floor(p / MINUTES_PER_DAY)),
  dayOf: (p) => Math.floor(p / MINUTES_PER_DAY),
  momentOf: (p) => at(p),

  // ⚠ §4.2's pauses are whole days of the row's own unit, so they convert exactly as the work does.
  finishOf(cal, start, t) {
    const from = pt(cal.snapForwardInstant(at(start)));
    if (t.elapsed) {
      const m = Math.round(t.durationDays * MINUTES_PER_DAY);
      return m === 0 ? from : from + m + pauseDays(t) * MINUTES_PER_DAY - 1;
    }
    const m = workMin(cal, t.durationDays);
    if (m === 0) return from; // a milestone is a point in time
    return pt(cal.finishOfMinutes(at(from), m + workMin(cal, pauseDays(t)))) - 1;
  },
  startOf(cal, finish, t) {
    if (t.elapsed) {
      const m = Math.round(t.durationDays * MINUTES_PER_DAY);
      return m === 0 ? finish : finish - m - pauseDays(t) * MINUTES_PER_DAY + 1;
    }
    const m = workMin(cal, t.durationDays);
    if (m === 0) return pt(cal.snapBackwardInstant(at(finish)));
    // ⚠ `finish` is the last minute worked; `startOfMinutes` takes the STOP.
    return pt(cal.startOfMinutes(at(finish + 1), m + workMin(cal, pauseDays(t))));
  },
  elapsedUnits: (days) => Math.round(days * MINUTES_PER_DAY),
  /** ⛔ The day axis's rule: an elapsed lag lands on `cal`'s next working MINUTE. */
  shift(cal, point, n, elapsed) {
    if (elapsed) return pt(cal.snapForwardInstant(at(point + Math.round(n * MINUTES_PER_DAY))));
    const m = workMin(cal, n);
    if (m === 0) return pt(cal.snapForwardInstant(at(point)));
    return m > 0
      ? pt(cal.addWorkingMinutes(at(point), m))
      : pt(cal.subWorkingMinutes(at(point), -m));
  },
  /**
   * Float, still in WORKING DAYS — the unit `TaskResult.totalFloat` documents,
   * on every axis. It is simply no longer whole: half a day of slack is half a
   * day, and rounding it would be inventing certainty this axis exists to avoid.
   *
   * ⚠ No `- 1` here, unlike the day axis. That subtraction is what makes an
   * INCLUSIVE count of days behave like a distance; minutes are already a
   * distance. Both give 0 for one point and 1 for consecutive working days.
   */
  between(cal, a, b) {
    const from = cal.snapForwardInstant(at(Math.min(a, b)));
    const to = cal.snapForwardInstant(at(Math.max(a, b)));
    const days = cal.workingMinutesBetween(from, to) / (cal.hoursPerDay * 60);
    return b >= a ? days : -days;
  },
  snapForward: (cal, p) => pt(cal.snapForwardInstant(at(p))),
  snapBackward: (cal, p) => pt(cal.snapBackwardInstant(at(p))),
  nonWorkingDaysIn(cal, a, b) {
    return cal.nonWorkingDaysIn(Math.floor(a / MINUTES_PER_DAY), Math.floor(b / MINUTES_PER_DAY));
  },
  // ⚠ `b` is the last minute WORKED, so the span runs to the minute after it —
  // except when `b` is a point milestone (`exclusiveEnd`), which consumes zero minutes.
  workingDaysIn(cal, a, b, exclusiveEnd = false) {
    if (b < a) return 0;
    const from = cal.snapForwardInstant(at(a));
    const to = cal.snapForwardInstant(at(exclusiveEnd ? b : b + 1));
    return cal.workingMinutesBetween(from, to) / (cal.hoursPerDay * 60);
  },

  /**
   * ⚠⚠ One unit of separation is ONE MINUTE here, and this is the method that
   * makes two four-hour tasks in series occupy a single day — §4.2's whole ask.
   */
  afterFinish(cal, finish, lagDays, elapsed) {
    // ⚠ Elapsed: the lag runs from the moment work stops, then snaps — even a zero lag.
    if (elapsed) return this.shift(cal, finish + 1, lagDays, true);
    const next = pt(cal.snapForwardInstant(at(finish + 1)));
    return lagDays === 0 ? next : this.shift(cal, next, lagDays);
  },
  /** The day axis's rule, at minute grain: the minute before the un-lagged start. */
  beforeStart(cal, start, lagDays, elapsed) {
    return this.unshift(cal, start, lagDays, elapsed) - 1;
  },
  unshift(cal, point, n, elapsed) {
    const s = cal.snapBackwardInstant(at(point));
    if (elapsed) return pt(s) - Math.round(n * MINUTES_PER_DAY);
    const m = workMin(cal, n);
    if (m === 0) return pt(s);
    return m > 0 ? pt(cal.subWorkingMinutes(s, m)) : pt(cal.addWorkingMinutes(s, -m));
  },
};

/**
 * Elapsed days, as a WHOLE number — the unit a `DayIndex` is counted in.
 *
 * ⚠⚠ **`durationDays` is a FLOAT and always has been**: `parseDuration` returns
 * `0.5` for `4h`, and its regex accepts decimals deliberately, so `0.5ed` is a
 * duration a user can type into a cell. Elapsed durations ignore every calendar
 * (§4.2) and so are added straight to a day index — which made that `0.5ed` the
 * index `20457.5`, an index `snapForward` can never match, and blanked every
 * date on the programme. See `bridge.test.ts`.
 *
 * ⚠ **CEIL, not round, and not a rejection.** The working-day path already
 * ceils without saying so: `finishOf` is `addWorkingDays(s, days - 1)`, whose
 * binary search over an INTEGER cumulative array turns `cum >= c + 0.5` into
 * `cum >= c + 1`. So `4h` occupies one whole day, and this is how the elapsed
 * path says the same thing. While `hourPrecision` is off, a sub-day duration
 * occupies a whole day — `plan.md` §7.9.
 */
function elapsedDays(t: TaskInput): number {
  return Math.ceil(t.durationDays);
}

/**
 * §4.2's split task — the pauses that fall strictly inside `total` days of work laid from `worked`
 * days in, each with its OFFSET into that work (days of work before it starts) and its index in
 * the row's pauses.
 *
 * ⚠⚠ ONE reading, for the passes and for the drawn pieces: an unstarted row lays its whole work
 * (`worked` 0, `total` its duration); a started row lays only its remainder, and a pause in the
 * work already done is history (§4.7) — it is not ahead of anything, so it moves nothing.
 */
export function pausesWithin(
  t: Pick<TaskInput, "splits">,
  worked: number,
  total: number,
): { offset: number; days: number; index: number }[] {
  const out: { offset: number; days: number; index: number }[] = [];
  (t.splits ?? []).forEach((s, index) => {
    const offset = s.after - worked;
    if (offset > 0 && offset < total && s.days > 0) out.push({ offset, days: s.days, index });
  });
  return out;
}

/** The days an unstarted row's pauses add to its span. 0 without any — the row lays as it always did. */
function pauseDays(t: TaskInput): number {
  if (!t.splits || t.splits.length === 0) return 0;
  return pausesWithin(t, 0, t.durationDays).reduce((n, p) => n + p.days, 0);
}

/**
 * Reusable structure and compiled calendars across repeated passes that only vary
 * task constraints (`constraint` / `constraintDate`), such as resource levelling.
 */
export interface ScheduleReuseCache {
  parentIds?: Set<string>;
  hammockIds?: Set<string>;
  graph?: ReturnType<typeof buildGraph>;
  strippedPreds?: Map<string, Link[]>;
  openEnds?: { noPredecessor: string[]; noSuccessor: string[] };
  warningsStructural?: string[];
  cycles?: Cycle[];
  calendars?: Map<string, WorkingCalendar>;
  calFrom?: DayIndex;
  calTo?: DayIndex;
}

export function schedule(input: ScheduleInput, reuse?: ScheduleReuseCache): ScheduleResult {
  // ⚠ What the bridge had to work around comes first — see `ScheduleInput.notes`.
  const warnings: string[] = input.notes ? [...input.notes] : [];

  let parentIds: Set<string>;
  let hammockIds: Set<string>;
  let graph: ReturnType<typeof buildGraph>;
  let strippedPreds: Map<string, Link[]>;
  let cachedOpenEnds: { noPredecessor: string[]; noSuccessor: string[] };

  if (
    reuse?.parentIds &&
    reuse.hammockIds &&
    reuse.graph &&
    reuse.strippedPreds &&
    reuse.openEnds &&
    reuse.warningsStructural &&
    reuse.cycles
  ) {
    parentIds = reuse.parentIds;
    hammockIds = reuse.hammockIds;
    graph = reuse.graph;
    strippedPreds = reuse.strippedPreds;
    cachedOpenEnds = reuse.openEnds;
    warnings.push(...reuse.warningsStructural);
    if (reuse.cycles.length > 0) {
      return emptyCycleResult(input.projectStart, warnings, reuse.cycles);
    }
  } else {
    const structWarnings: string[] = [];
    // §1.3/§4.8 — a summary DERIVES its span from its subtree. It must therefore be
    // kept out of the passes entirely, not scheduled and then overwritten: while it
    // is in the graph its own typed duration and its own logic act on real tasks,
    // and a summary carrying a stale predecessor will drag its predecessor's late
    // dates backwards and manufacture negative float across a chain that is fine.
    // That is exactly what a paste over a linked milestone produced.
    parentIds = new Set(
      input.tasks.map((t) => t.parentId).filter((p): p is string => Boolean(p)),
    );
    const taskIds = new Set(input.tasks.map((t) => t.id));
    hammockIds = new Set<string>();
    for (const t of input.tasks) {
      if (t.hammockUnreadable !== undefined) {
        structWarnings.push(`Row ${t.id}'s hammock binding could not be read (${t.hammockUnreadable}), so it schedules as an ordinary row.`);
      }
      if (!t.hammock) continue;
      if (parentIds.has(t.id)) {
        structWarnings.push(
          `Row ${t.id} is a summary and carries hammock endpoints, which are ignored — ` +
            `a summary's dates come from its children.`,
        );
        continue;
      }
      hammockIds.add(t.id);
    }

    for (const t of input.tasks) {
      if (!parentIds.has(t.id)) continue;
      if ((t.predecessors ?? []).length > 0) {
        structWarnings.push(
          `Row ${t.id} is a summary and carries logic, which is ignored — a summary's ` +
            `dates come from its children. Move the relationship to a task.`,
        );
      }
    }

    // §4.11 — check for cycles BEFORE stripping disallowed links from or onto hammocks:
    // "no logic may make it a predecessor: a row that both follows and leads its own span
    // is a cycle, and the engine (§4.3) must reject it as one rather than quietly picking an order."
    if (hammockIds.size > 0) {
      const kidsOf = new Map<string, string[]>();
      for (const t of input.tasks) {
        if (t.parentId && taskIds.has(t.parentId)) {
          const list = kidsOf.get(t.parentId);
          if (list) list.push(t.id);
          else kidsOf.set(t.parentId, [t.id]);
        }
      }
      const cycleTasks: TaskInput[] = input.tasks.map((t) => {
        if (parentIds.has(t.id)) {
          return {
            ...t,
            predecessors: (kidsOf.get(t.id) ?? []).map((cid) => ({ from: cid, type: "FS", lagDays: 0 })),
          };
        }
        if (hammockIds.has(t.id)) {
          const h = t.hammock!;
          const vLinks: Link[] = [];
          const seenKeys = new Set<string>();
          const pushEndpoint = (ep: { rowId: string; end: "start" | "finish" }, type: "SS" | "FS" | "SF" | "FF") => {
            if (!taskIds.has(ep.rowId)) return;
            const k = `${ep.rowId}:${type}`;
            if (seenKeys.has(k)) return;
            seenKeys.add(k);
            vLinks.push({ from: ep.rowId, type, lagDays: 0 });
          };
          pushEndpoint(h.start, h.start.end === "start" ? "SS" : "FS");
          pushEndpoint(h.finish, h.finish.end === "start" ? "SF" : "FF");
          return { ...t, predecessors: vLinks };
        }
        return {
          ...t,
          predecessors: (t.predecessors ?? []).filter((l) => !parentIds.has(l.from)),
        };
      });
      const combinedGraph = buildGraph(cycleTasks);
      if (combinedGraph.cycles.length > 0) {
        warnings.push(...structWarnings);
        if (reuse) {
          reuse.parentIds = parentIds;
          reuse.hammockIds = hammockIds;
          reuse.graph = combinedGraph;
          reuse.strippedPreds = new Map();
          reuse.openEnds = { noPredecessor: [], noSuccessor: [] };
          reuse.warningsStructural = structWarnings;
          reuse.cycles = combinedGraph.cycles;
        }
        return emptyCycleResult(input.projectStart, warnings, combinedGraph.cycles);
      }
    }

    const leaves = input.tasks.filter((t) => !parentIds.has(t.id) && !hammockIds.has(t.id));
    for (const t of input.tasks) {
      if (!hammockIds.has(t.id)) continue;
      if ((t.predecessors ?? []).length > 0) {
        structWarnings.push(
          `Row ${t.id} is a hammock and carries predecessor logic, which is ignored — ` +
            `a hammock's dates come from its endpoints.`,
        );
      }
    }
    strippedPreds = new Map<string, Link[]>();
    // One filtered copy, used by BOTH the graph and the working set. Filtering only
    // the graph would leave the forward pass reading the unfiltered predecessors off
    // the original task, and the dropped link would quietly still apply.
    const scheduled = leaves.map((t) => {
      const filtered = (t.predecessors ?? []).filter((l) => !parentIds.has(l.from) && !hammockIds.has(l.from));
      strippedPreds.set(t.id, filtered);
      return {
        ...t,
        // Drop links pointing AT a summary or AT a hammock (§4.11: driven, never driving).
        predecessors: filtered,
      };
    });
    graph = buildGraph(scheduled);
    for (const t of leaves) {
      for (const l of t.predecessors ?? []) {
        if (parentIds.has(l.from)) {
          structWarnings.push(
            `Row ${t.id} depends on summary row ${l.from}, which is ignored for the ` +
              `same reason. Link to the child that actually finishes.`,
          );
        } else if (hammockIds.has(l.from)) {
          structWarnings.push(
            `Row ${t.id} lists hammock row ${l.from} as a predecessor, which is ignored — ` +
              `a hammock is driven, never driving. Link to its finish endpoint instead.`,
          );
        }
      }
    }

    /**
     * §4.2's split task, said where it does nothing — never silently. A pause on a summary (its
     * span is its children's), a hammock, one past the end of the row's work, and a Splits cell
     * that does not read at all.
     */
    for (const t of input.tasks) {
      if (t.splitsUnreadable !== undefined) {
        structWarnings.push(`Row ${t.id}'s pauses could not be read (${t.splitsUnreadable}), so it runs without one.`);
      }
      if (!t.splits || t.splits.length === 0) continue;
      if (parentIds.has(t.id)) {
        structWarnings.push(`Row ${t.id} is a summary and carries a pause, which is ignored — pause one of its tasks.`);
        continue;
      }
      if (hammockIds.has(t.id)) {
        structWarnings.push(`Row ${t.id} is a hammock and carries a pause, which is ignored — a hammock takes its span from its endpoints.`);
        continue;
      }
      for (const sp of t.splits) {
        if (sp.after >= t.durationDays) {
          structWarnings.push(
            `Row ${t.id} pauses after ${sp.after} day(s) of work but has ${t.durationDays}, so that pause does nothing.`,
          );
        }
      }
    }

    for (const d of graph.danglingLinks) {
      structWarnings.push(`Row ${d.to} lists predecessor ${d.from}, which does not exist on this sheet.`);
    }

    warnings.push(...structWarnings);
    cachedOpenEnds = graph.cycles.length > 0 ? { noPredecessor: [], noSuccessor: [] } : openEnds(graph, leaves);

    if (reuse) {
      reuse.parentIds = parentIds;
      reuse.hammockIds = hammockIds;
      reuse.graph = graph;
      reuse.strippedPreds = strippedPreds;
      reuse.openEnds = cachedOpenEnds;
      reuse.warningsStructural = structWarnings;
      reuse.cycles = graph.cycles;
    }

    // Cycles stop everything. §4.4 — report the loop, do not guess past it.
    if (graph.cycles.length > 0) {
      return emptyCycleResult(input.projectStart, warnings, graph.cycles);
    }
  }

  const { from, to } = windowFor(input);
  let calendars: Map<string, WorkingCalendar>;
  if (reuse?.calendars && reuse.calFrom !== undefined && reuse.calTo !== undefined && from >= reuse.calFrom && to <= reuse.calTo) {
    calendars = reuse.calendars;
  } else {
    const defs: CalendarDef[] = input.calendars.length > 0 ? input.calendars : [DEFAULT_CALENDAR];
    const compileTo = reuse ? to + 180 : to;
    calendars = compileCalendars(defs, from, compileTo);
    if (reuse) {
      reuse.calendars = calendars;
      reuse.calFrom = from;
      reuse.calTo = compileTo;
    }
  }
  const projectCal =
    calendars.get(input.projectCalendarId) ?? calendars.values().next().value!;
  /**
   * §4.2's hour precision needs a working day with a SHAPE.
   *
   * ⚠⚠ **A WARNING, NOT A THROW, and the reason is a defect fixed earlier
   * today.** `scheduleSheet` catches anything thrown here and blanks EVERY date
   * on the programme — one bad cell wiping a whole schedule, with the message
   * naming a subject that was not at fault. Refusing loudly and carrying on
   * day-grained tells the user exactly what did not happen and costs them
   * nothing they already had.
   *
   * ⚠ The calendars that matter are the ones ROWS actually use (§4.1's
   * precedence: row → project), so this checks every compiled calendar rather
   * than the project's alone — a programme whose rows all name a shift calendar
   * should not be warned about a project calendar nothing schedules on.
   */
  const bare = input.hourPrecision
    ? [...calendars.values()].filter((c) => c.shifts === null).map((c) => c.id)
    : [];

  /**
   * ⚠ One axis per call, chosen once — never per row. §4.1 resolves CALENDARS
   * per row, but a programme counted in two units could not compare one row's
   * dates with another's, which is the entire job of the passes.
   *
   * ⚠⚠ **Every calendar in play must carry shifts, not merely the project's.**
   * A single bare calendar and the whole programme stays day-grained, with the
   * warning below saying which one and why. Scheduling some rows by the hour and
   * others by the day would produce a programme whose float is computed in two
   * different units and nothing on screen would say so.
   */
  const axis: TimeAxis = input.hourPrecision && bare.length === 0 ? MINUTE_AXIS : DAY_AXIS;
  /**
   * ⚠⚠ Through the AXIS, not `projectCal.snapForward`. That call survived the
   * move because the pattern that rewrote every other site needed a lowercase
   * `cal` and this reads `projectCal` — so it would have handed a minute count
   * to a day-indexed snap, silently, on the very first line of every
   * hour-precision programme. A rename is not a sweep.
   */
  const projectStart = axis.snapForward(projectCal, axis.fromDate(input.projectStart));

  if (input.hourPrecision) {
    if (bare.length > 0) {
      warnings.push(
        `Hour precision is on, but ${bare.length === 1 ? `calendar "${bare[0]}" defines` : `calendars ${bare.map((id) => `"${id}"`).join(", ")} define`} ` +
          `no shifts, so ${bare.length === 1 ? "it has" : "they have"} no working day for the schedule to place work inside. ` +
          `These rows stay day-grained.`,
      );
    }
  }

  const work = new Map<string, Working>();
  for (const t of input.tasks) {
    const rowCal = t.calendarId ? calendars.get(t.calendarId) : undefined;
    if (t.calendarId && !rowCal) {
      warnings.push(`Row ${t.id} names calendar "${t.calendarId}", which is not defined.`);
    }
    // §4.1's three terms. ⚠ "resource" changes only what the explanation SAYS — see `calendarFrom`.
    const calSource = rowCal ? (t.calendarFrom === "resource" ? "resource" : "row") : "project";
    const taskForWork = strippedPreds.has(t.id)
      ? { ...t, predecessors: strippedPreds.get(t.id) }
      : t;
    work.set(t.id, {
      input: taskForWork,
      cal: rowCal ?? projectCal,
      calSource,
      es: projectStart,
      ef: projectStart,
      ls: projectStart,
      lf: projectStart,
      hasChildren: false,
      freeFloat: 0,
      totalFloat: 0,
      pauseAhead: 0,
      status: "notStarted",
      remainingDays: t.durationDays,
      percentComplete: 0,
      explanation: {
        otherPredecessors: [],
        calendar: { id: (rowCal ?? projectCal).id, source: calSource },
        nonWorkingDaysInSpan: [],
      },
    });
  }
  for (const t of input.tasks) {
    if (t.parentId && work.has(t.parentId)) work.get(t.parentId)!.hasChildren = true;
  }

  const dataDate = input.dataDate ? axis.fromDate(input.dataDate) : null;
  const outOfSequence = input.outOfSequence ?? "retainedLogic";
  // §4.7. ⚠ Resolved ONCE and handed to both readers — `forwardPass`'s
  // `remainingOf` and the rollup's `leafPercent` — because the two deriving
  // their answer from different conventions is the cell that disagrees with
  // itself, not a smaller version of the same bug.
  const progressBasis = input.progressBasis ?? "remainingDuration";
  forwardPass(graph.order, work, projectStart, dataDate, outOfSequence, progressBasis, warnings, axis);

  const leafFinishes = [...work.values()]
    .filter((w) => !w.hasChildren && !hammockIds.has(w.input.id))
    .map((w) => w.ef);
  for (const id of hammockIds) {
    const h = work.get(id)?.input.hammock;
    if (!h) continue;
    const broken = !work.has(h.start.rowId) || !work.has(h.finish.rowId);
    if (broken && h.fallback) leafFinishes.push(axis.endOfDate(h.fallback.to));
  }
  const computedFromLeaves = leafFinishes.length > 0 ? Math.max(...leafFinishes) : projectStart;
  const minFloor = input.minProjectFinish ? axis.endOfDate(input.minProjectFinish) : computedFromLeaves;
  const computedFinish = Math.max(computedFromLeaves, minFloor);
  const projectFinish = input.imposedFinish ? axis.endOfDate(input.imposedFinish) : computedFinish;

  backwardPass(graph, work, projectFinish, axis);
  finish(input, graph, work, projectStart, projectFinish, warnings, axis, hammockIds);

  return {
    tasks: buildResults(work, input.criticalThresholdDays ?? 0, axis, hammockIds),
    projectStart: axis.toDate(projectStart),
    projectFinish: axis.toDate(projectFinish),
    // ⚠ The SAME locals, which are already indices — not a re-derivation.
    // ⚠ Through `dayOf` for the same reason as `startDay` below: these are DAY
    // fields and `projectStart` is a point on the pass's axis.
    projectStartDay: axis.dayOf(projectStart),
    projectFinishDay: axis.dayOf(projectFinish),
    cycles: [],
    openEnds: cachedOpenEnds,
    warnings,
  };
}

function emptyCycleResult(projectStart: DateStr, warnings: string[], cycles: Cycle[]): ScheduleResult {
  const projectStartDay = toDayIndex(projectStart);
  return {
    tasks: new Map(),
    projectStart,
    projectFinish: projectStart,
    projectStartDay,
    projectFinishDay: projectStartDay,
    cycles,
    openEnds: { noPredecessor: [], noSuccessor: [] },
    warnings: [
      ...warnings,
      `${cycles.length} dependency cycle(s) — nothing was scheduled. Break a link in each: ` +
        cycles.map(describeCycle).join("; "),
    ],
  };
}

/**
 * The calendar window. Sized from the data rather than guessed: every date the
 * input mentions, plus room for the whole critical path and its lags, plus a
 * year of slack at each end. A `RangeError` out of `WorkingCalendar` means this
 * estimate was wrong, which is a bug here and not in the caller's data.
 *
 * ⚠ Generous by design — ~290,000 days per calendar on a 10,000-row programme — and compiled on
 * every pass, which is why `WorkingCalendar`'s constructor is three flat array passes. Exported
 * for the time budget that holds that compile down (`largeScheduleTime.test.ts`).
 */
export function windowFor(input: ScheduleInput): { from: DayIndex; to: DayIndex } {
  const mentioned = [input.projectStart, input.dataDate, input.imposedFinish]
    .filter((d): d is string => typeof d === "string")
    .map(toDayIndex);
  for (const t of input.tasks) {
    /**
     * ⚠⚠ **THE ACTUALS BELONG IN THIS LIST AND WERE MISSING FROM IT.** Every
     * other date a caller can supply was collected here — constraint, deadline,
     * both manual dates, the calendar exceptions, `projectStart`, `dataDate`,
     * `imposedFinish` — and `actualStart`/`actualFinish` were not, so the only
     * thing keeping a historical actual inside the window was the padding.
     *
     * ⛔ **Measured: an actual `pad` days or more before `projectStart` threw**
     * `Day … is outside calendar … window`. With a two-task fixture that pad is
     * **424 days**, so a programme re-planned with actuals from fourteen months
     * back — an ordinary re-baseline — did not schedule at all.
     * ⚠⚠ **The control is exact**: the SAME date supplied as a `constraintDate`
     * schedules fine, because a constraint was already in this list. The
     * difference was the field, not the date.
     */
    for (const d of [
      t.constraintDate,
      t.deadline,
      t.manualStart,
      t.manualFinish,
      t.actualStart,
      t.actualFinish,
      t.hammock?.fallback?.from,
      t.hammock?.fallback?.to,
    ]) {
      if (d) mentioned.push(toDayIndex(d));
    }
  }
  for (const c of input.calendars) {
    for (const e of c.exceptions ?? []) mentioned.push(toDayIndex(e.date));
  }
  // ⚠ A pause lengthens a row's span exactly as more work would (§4.2's split task).
  const spanOf = (t: TaskInput) => Math.max(0, t.durationDays) + (t.splits ?? []).reduce((m, s) => m + Math.max(0, s.days), 0);
  const span =
    input.tasks.reduce((n, t) => n + spanOf(t), 0) +
    input.tasks.reduce(
      (n, t) => n + (t.predecessors ?? []).reduce((m, l) => m + Math.abs(l.lagDays), 0),
      0,
    );
  /**
   * ⚠⚠ **The BACKWARD pass can place a task’s late start at the project finish
   * and then add that task’s WHOLE duration on top**, so the window has to cover
   * the forward span PLUS the longest single duration. The span alone is not
   * enough and this threw on ordinary data: a **350-working-day** row — a
   * long-lead item, sixteen months — with an **SS** successor that has float
   * raised `RangeError` out of `WorkingCalendar` from a plain `schedule()`
   * call, no quality check involved.
   *
   * ⚠⚠ **An SS link leaves the predecessor’s late start free to slide out to its
   * successor’s**, and `finishOf(thatLateStart, 350)` then ran off the end of
   * the compiled window. **FS and FF at the same duration are fine**, which is
   * exactly why it survived: every long-duration fixture in this suite is a
   * chain, so the one link type that can do this was never combined with a long
   * row. ⚠ The docblock above already said a `RangeError` here is a bug in this
   * function rather than in the caller’s data — it was right, for four months.
   */
  const longest = input.tasks.reduce((n, t) => Math.max(n, spanOf(t)), 0);
  /**
   * ⚠⚠ **THE SCALE IS READ FROM THE CALENDARS RATHER THAN ASSUMED.** This line
   * said *"Working days are at most 7/5 of calendar days"* and hard-coded
   * `1.6` — **true for a five-day week and for nothing else.** `CalendarDef`
   * takes any `workdays` list, so a one-day week makes a working day worth
   * SEVEN calendar days and the estimate is short by a factor of five.
   *
   * ⛔ Measured, single task, no links: a **one-day** week threw at **108d** —
   * about two years of a specialist who attends once a week — and a **two-day**
   * week at 1349d. Three, four and five-day weeks survived to 4000d, which is
   * why the constant went unnoticed.
   *
   * ⚠ `7 / fewestWorkdays` is the worst-case ratio; the `1.2` keeps a margin
   * wider than the one `1.6` carried over `7/5`, so a five-day project's window
   * grows slightly rather than shrinking. ⚠ Calendars are sparse by WEEKDAY
   * here; a calendar made sparse instead by a long run of `exceptions` is not
   * covered by this and would need the exception count, not the weekday list.
   */
  const fewestWorkdays = input.calendars.reduce(
    (n, c) => Math.min(n, Math.max(1, c.workdays.length)),
    5,
  );
  const pad = Math.ceil((span + longest) * ((7 / fewestWorkdays) * 1.2)) + 400;
  return { from: Math.min(...mentioned) - pad, to: Math.max(...mentioned) + pad };
}

/** Working days still to do. Derived from % complete only when not stated. */
/**
 * ⚠⚠ **`basis` DECIDES WHICH OF TWO STATED NUMBERS WINS (§4.7, §18.2.1).**
 * Before 2026-09-01 remaining always did, in this function and in `leafPercent`,
 * and nothing on screen said so. The default keeps that behaviour exactly.
 *
 * ⚠ `actualFinish` still beats both. A closed row has no remainder whatever
 * either column says, and that is a fact rather than a convention.
 */
function remainingOf(t: TaskInput, basis: "remainingDuration" | "percentComplete"): number {
  if (t.actualFinish) return 0;
  const fromPercent = (): number | null => {
    if (t.percentCompleteDuration === undefined) return null;
    const pct = Math.min(100, Math.max(0, t.percentCompleteDuration));
    return Math.round(t.durationDays * (1 - pct / 100));
  };
  if (basis === "percentComplete") {
    const p = fromPercent();
    if (p !== null) return p;
  }
  if (t.remainingDurationDays !== undefined) return Math.max(0, t.remainingDurationDays);
  const p = fromPercent();
  return p !== null ? p : t.durationDays;
}

function statusOf(t: TaskInput): TaskStatus {
  if (t.actualFinish) return "complete";
  if (t.actualStart) return "inProgress";
  return "notStarted";
}

function forwardPass(
  order: string[],
  work: Map<string, Working>,
  projectStart: TimePoint,
  dataDate: TimePoint | null,
  outOfSequence: "retainedLogic" | "progressOverride",
  progressBasis: "remainingDuration" | "percentComplete",
  warnings: string[],
  axis: TimeAxis,
): void {
  for (const id of order) {
    const w = work.get(id)!;
    const t = w.input;
    const cal = w.cal;

    let startLB = projectStart;
    let finishLB: DayIndex | null = null;
    let driverInfo: Explanation["drivingPredecessor"] | undefined;
    const candidates: { id: string; type: string; lagDays: number; lagElapsed?: boolean; startEquiv: DayIndex }[] = [];

    for (const link of t.predecessors ?? []) {
      const p = work.get(link.from);
      if (!p) continue;
      let sLB = projectStart;
      let fLB: DayIndex | null = null;
      switch (link.type) {
        case "FS":
          sLB = axis.afterFinish(cal, p.ef, link.lagDays, link.lagElapsed);
          break;
        case "SS":
          sLB = axis.shift(cal, p.es, link.lagDays, link.lagElapsed);
          break;
        case "FF":
          fLB = axis.shift(cal, p.ef, link.lagDays, link.lagElapsed);
          break;
        case "SF":
          fLB = axis.shift(cal, p.es, link.lagDays, link.lagElapsed);
          break;
      }
      const startEquiv = fLB !== null ? axis.startOf(cal, fLB, t) : sLB;
      candidates.push({ id: link.from, type: link.type, lagDays: link.lagDays, lagElapsed: link.lagElapsed, startEquiv });
      if (fLB !== null) finishLB = finishLB === null ? fLB : Math.max(finishLB, fLB);
      if (sLB > startLB) startLB = sLB;
    }

    let logicStart = startLB;
    if (finishLB !== null) logicStart = Math.max(logicStart, axis.startOf(cal, finishLB, t));

    const status = statusOf(t);
    const remaining = remainingOf(t, progressBasis);
    w.status = status;
    w.remainingDays = remaining;

    if (status === "complete") {
      // Actuals are facts. Logic, constraints and the data date do not move them.
      // ⚠ `plan.md` §7.9 recorded this as one of three no-op round trips and
      // left it: the fallback stringified `logicStart` only to re-parse it.
      w.es = t.actualStart ? axis.fromDate(t.actualStart) : logicStart;
      w.ef = axis.endOfDate(t.actualFinish!);
      w.explanation.progress = { status, remainingDays: 0, note: "Actual dates — complete." };
      if (dataDate !== null && w.ef > dataDate) {
        warnings.push(
          `Row ${t.id} is marked complete with an actual finish after the data date. ` +
            `DCMA check 9 counts this as an invalid date.`,
        );
      }
    } else if (status === "inProgress") {
      w.es = axis.fromDate(t.actualStart!);
      // Remaining work cannot happen in the past.
      let remStart = dataDate !== null ? axis.snapForward(cal, dataDate) : axis.snapForward(cal, w.es);
      let ooo: "retainedLogic" | "progressOverride" | undefined;
      if (logicStart > remStart) {
        // Out of sequence: this row started before a predecessor was ready.
        ooo = outOfSequence;
        if (outOfSequence === "retainedLogic") remStart = logicStart;
        // progressOverride: the remainder proceeds from the data date regardless.
      }
      // §4.2 — the pauses still ahead of the remaining work push its finish, as they would an
      // unstarted row's. In working days, as the remainder itself is counted.
      w.pauseAhead =
        remaining > 0 ? pausesWithin(t, t.durationDays - remaining, remaining).reduce((n, p) => n + p.days, 0) : 0;
      w.ef =
        remaining > 0
          ? cal.finishOf(remStart, remaining + w.pauseAhead)
          : Math.max(remStart, axis.snapForward(cal, w.es));
      w.rs = remStart;
      w.explanation.progress = {
        status,
        remainingDays: remaining,
        outOfSequence: ooo,
        note:
          ooo === "retainedLogic"
            ? "Started out of sequence; the remainder still waits for its predecessor (retained logic)."
            : ooo === "progressOverride"
              ? "Started out of sequence; the remainder proceeds from the data date (progress override)."
              : undefined,
      };
    } else {
      let es = logicStart;
      // Unstarted work cannot be planned in the past either.
      if (dataDate !== null) es = Math.max(es, axis.snapForward(cal, dataDate));

      const applied = applyEarlyConstraint(t, cal, es, axis);
      es = applied.es;
      if (applied.explain) w.explanation.bindingConstraint = applied.explain;

      if (t.scheduling === "manual") {
        const ms = t.manualStart ? axis.fromDate(t.manualStart) : es;
        const mf = t.manualFinish ? axis.endOfDate(t.manualFinish) : axis.finishOf(cal, ms, t);
        // §4.6 — logic is recorded and drawn but does not move a manual row. A row
        // whose dates contradict its own logic is flagged, never silently accepted
        // and never silently corrected.
        if (ms < es) {
          const by = axis.between(cal, ms, es);
          w.explanation.manualConflict =
            `Starts ${by} working day(s) before its logic allows — its predecessors ` +
            `do not finish until ${axis.toDate(es)}.`;
          warnings.push(`Row ${t.id}: ${w.explanation.manualConflict}`);
        }
        w.es = ms;
        w.ef = mf;
      } else {
        w.es = es;
        w.ef = axis.finishOf(cal, es, t);
      }
      w.explanation.progress = { status, remainingDays: remaining };
    }

    // The driving predecessor is the one whose bound the row actually landed on.
    // If a constraint, the data date or a manual date pushed it later, nothing is
    // driving it — saying "predecessor X" when a constraint set the date is the
    // exact misdirection §4.9 exists to remove.
    let latest = -Infinity;
    let driverIdx = -1;
    candidates.forEach((c, i) => {
      if (c.startEquiv > latest) {
        latest = c.startEquiv;
        driverIdx = i;
      }
    });
    if (driverIdx >= 0 && w.es === latest && status === "notStarted") {
      const d = candidates[driverIdx];
      driverInfo = { id: d.id, type: d.type as never, lagDays: d.lagDays, ...(d.lagElapsed ? { lagElapsed: true as const } : {}) };
    }
    w.explanation.drivingPredecessor = driverInfo;
    w.explanation.otherPredecessors = candidates
      .filter((_, i) => i !== (driverInfo ? driverIdx : -1))
      .map((c) => ({
        id: c.id,
        type: c.type as never,
        slackDays: axis.between(cal, c.startEquiv, w.es),
      }));
  }
}

function applyEarlyConstraint(
  t: TaskInput,
  cal: WorkingCalendar,
  es: TimePoint,
  axis: TimeAxis,
): { es: TimePoint; explain?: Explanation["bindingConstraint"] } {
  if (!t.constraint || t.constraint === "asap" || t.constraint === "alap") return { es };
  if (!t.constraintDate) return { es };
  // ⚠ Two readings of one stored date, and which applies is per CONSTRAINT.
  const c = axis.fromDate(t.constraintDate);
  const cEnd = axis.endOfDate(t.constraintDate);
  const type = t.constraint as ConstraintType;
  switch (type) {
    case "startNoEarlierThan":
      return c > es
        ? { es: axis.snapForward(cal, c), explain: { type, date: t.constraintDate, effect: `pushed the start forward to ${t.constraintDate}` } }
        : { es };
    case "mustStartOn":
      return {
        es: axis.snapForward(cal, c),
        explain: { type, date: t.constraintDate, effect: `pinned the start to ${t.constraintDate}` },
      };
    case "finishNoEarlierThan": {
      const need = axis.startOf(cal, cEnd, t);
      return need > es
        ? { es: need, explain: { type, date: t.constraintDate, effect: `pushed the finish out to ${t.constraintDate}` } }
        : { es };
    }
    case "mustFinishOn":
      return {
        es: axis.startOf(cal, cEnd, t),
        explain: { type, date: t.constraintDate, effect: `pinned the finish to ${t.constraintDate}` },
      };
    default:
      return { es }; // SNLT / FNLT cap the late dates only.
  }
}

/**
 * ⛔ The latest an ELAPSED row may finish and still let its FS successor start by `succLs` — the
 * exact inverse of `afterFinish` for a row that works every calendar day (§4.2).
 *
 * ⚠ It may finish on a SUNDAY before a Monday successor, so "the last working day before the
 * successor" (`beforeStart`) is wrong for it: with the forward fix alone, a 7ed cure ending Sun 15
 * had its late finish snapped back to Fri 13 and the chain read NEGATIVE phantom float. ⚠ But its
 * START is always a working point (the forward pass snaps an elapsed row's start forward too), so
 * the latest finish is the one reached from the latest WORKING start: a 1ed row before a Monday
 * successor still has to finish Friday, because it cannot start on the Sunday.
 * Found 2026-10-03 with `afterFinish`'s fix; `nonWorkingFinish.test.ts`.
 */
function elapsedLatestFinish(axis: TimeAxis, cal: WorkingCalendar, t: TaskInput, latest: TimePoint): TimePoint {
  // `latest` is `beforeStart`'s raw answer: the point before the successor's real start, less lag.
  const latestStart = axis.snapBackward(cal, axis.startOf(cal, latest, t));
  return axis.finishOf(cal, latestStart, t);
}

/**
 * ⛔⛔ **The latest this row may finish (FS, FF) or start (SS, SF) and still let ONE successor keep
 * the date `succStart`/`succFinish` names — the forward pass's link, read backwards.**
 *
 * ⚠⚠ The forward pass lays every link on the SUCCESSOR's calendar and honours an elapsed lag
 * (`lagElapsed`, calendar days), so this does too: the link's arithmetic runs on `succCal` with the
 * link's own `elapsed`, and only the ANSWER is then put on this row's calendar — a working row can
 * only finish or start on a day it works. Until 2026-10-03 the backward pass ran the link on the
 * PREDECESSOR's calendar and treated every lag as working days: FS+3ed over a weekend read two days
 * of NEGATIVE float on an on-time chain, and a 7-day row feeding a Mon–Fri one counted the weekend
 * as lag and read phantom float. `linkMirror.test.ts`; `spec.md` §4.4.
 *
 * ⚠ One function for the backward pass AND free float, so the two cannot disagree about a link
 * again — the backward pass passes the successor's LATE dates, free float its EARLY ones.
 */
function latestByLink(
  axis: TimeAxis,
  cal: WorkingCalendar,
  t: TaskInput,
  link: { type: RelationshipType; lagDays: number; lagElapsed?: boolean },
  succCal: WorkingCalendar,
  succStart: TimePoint,
  succFinish: TimePoint,
): { finish: TimePoint } | { start: TimePoint } {
  const { lagDays, lagElapsed } = link;
  switch (link.type) {
    case "FS": {
      const x = axis.beforeStart(succCal, succStart, lagDays, lagElapsed);
      // ⚠ An ELAPSED row may finish on a non-working day — see `elapsedLatestFinish`.
      return { finish: t.elapsed ? elapsedLatestFinish(axis, cal, t, x) : axis.snapBackward(cal, x) };
    }
    case "FF": {
      const x = axis.unshift(succCal, succFinish, lagDays, lagElapsed);
      return { finish: t.elapsed ? x : axis.snapBackward(cal, x) };
    }
    case "SS":
      return { start: axis.snapBackward(cal, axis.unshift(succCal, succStart, lagDays, lagElapsed)) };
    case "SF":
      return { start: axis.snapBackward(cal, axis.unshift(succCal, succFinish, lagDays, lagElapsed)) };
  }
}

function backwardPass(
  graph: ReturnType<typeof buildGraph>,
  work: Map<string, Working>,
  projectFinish: TimePoint,
  axis: TimeAxis,
): void {
  for (let i = graph.order.length - 1; i >= 0; i--) {
    const id = graph.order[i];
    const w = work.get(id)!;
    const t = w.input;
    const cal = w.cal;
    const succs = graph.successors.get(id) ?? [];

    let lf = projectFinish;
    let ls: DayIndex | null = null;
    // ⚠ A started row's START is an actual. SS and SF successors bound only the
    // start, so once it has happened they have nothing left to bound: letting
    // them through turned "the successor's late start minus the lag" into a late
    // FINISH for the whole row and took float off a remainder that owes them
    // nothing — measured on 2026-09-28, where a brick facade started on time
    // took a day of float from a window package that had already finished.
    const started = w.status === "inProgress";
    for (const s of succs) {
      const sw = work.get(s.id)!;
      if (started && (s.type === "SS" || s.type === "SF")) continue;
      // ⚠ And a FINISHED successor waits on nothing: its dates are actuals, so
      // its late dates are history and bound no predecessor's remaining work.
      // ⚠ Only for a row with work left: between two finished rows there is no
      // remainder to protect, and their float stays the history it always was.
      if (sw.status === "complete" && w.status !== "complete") continue;
      // ⛔ On the SUCCESSOR's calendar, with the link's elapsed flag — see `latestByLink`.
      const bound = latestByLink(axis, cal, t, s, sw.cal, sw.ls, sw.lf);
      if ("finish" in bound) lf = Math.min(lf, bound.finish);
      else ls = ls === null ? bound.start : Math.min(ls, bound.start);
    }
    if (ls !== null) lf = Math.min(lf, axis.finishOf(cal, ls, t));

    // Late-type constraints. These are the ones that can drive float negative,
    // and §4.3 says negative float is preserved and displayed, never clamped.
    if (t.constraintDate) {
      const c = axis.fromDate(t.constraintDate);
      if (t.constraint === "finishNoLaterThan" || t.constraint === "mustFinishOn") {
        lf = Math.min(lf, axis.endOfDate(t.constraintDate));
      }
      if (t.constraint === "startNoLaterThan" || t.constraint === "mustStartOn") {
        lf = Math.min(lf, axis.finishOf(cal, c, t));
      }
    }

    w.lf = lf;
    // ⚠ In progress: the late start of the REMAINDER, which is the only part of
    // the row that can still move — see `Working.rs`. The remainder is counted
    // in working days on the row's calendar, exactly as the forward pass laid it.
    // ⚠ With the pauses still ahead of it (§4.2), and `splits` cleared so they are not counted twice.
    w.ls = started
      ? axis.startOf(cal, lf, { ...t, durationDays: w.remainingDays + w.pauseAhead, elapsed: false, splits: undefined })
      : axis.startOf(cal, lf, t);

    // ALAP consumes the row's float (§4.5) — the early dates move out to the late.
    // ⚠ Not on a started row: its early start is an actual and ALAP cannot move it.
    if (t.constraint === "alap" && !t.elapsed && !started) {
      w.es = w.ls;
      w.ef = w.lf;
    }
  }
}

/**
 * §4.7's "% Complete (Duration) — elapsed vs total duration", for a leaf.
 *
 * ⚠ **The denominator is the CURRENT total, not the original estimate.** It used
 * to be `(durationDays - remainingDays) / durationDays`, which is fine until a
 * task grows: a 2-day task reported as having 8 days left came out at **-300%**,
 * and the duration-weighted rollup (§4.8) then carried the negative up into its
 * summary. "This 2-day job actually has 8 days left" is the single most common
 * progress update there is, so this was not an edge case — it was simply
 * unreachable, because no `remainingDuration` column existed to type it into
 * until 2026-07-28.
 *
 * Once a task has grown, its total IS elapsed + remaining. §4.7's own words are
 * "elapsed vs total duration", and that is what this now computes: the 2-day
 * task, four days in with eight to go, reports 33% rather than -300% or a
 * conservative 0%.
 *
 * ⚠ Elapsed needs an Actual Start and a data date. Without either there is no
 * elapsed to measure, so it falls back to the original definition — floored at
 * zero, because the fallback has exactly the same failure mode.
 */
function leafPercent(
  w: Working,
  dataDate: TimePoint | null,
  axis: TimeAxis,
  basis: "remainingDuration" | "percentComplete",
): number {
  if (w.status === "complete") return 100;

  /**
   * ⚠ **A stated percentage is reported back unchanged.** §4.7 lists
   * "% Complete (Duration)" as a column a person fills in, and the elapsed
   * calculation below must not overrule it: with an Actual Start recorded, a
   * typed 20% came back as 66.7%, because the engine derived a remaining from
   * the percentage and then re-derived a percentage from the elapsed time. A
   * cell that answers back with a different number than was typed into it is a
   * worse bug than the negative this function was written to kill.
   *
   * The precedence deliberately mirrors `remainingOf`: whichever of the two the
   * user actually stated is the one that survives the round trip.
   */
  const stated =
    w.input.percentCompleteDuration !== undefined
      ? Math.min(100, Math.max(0, w.input.percentCompleteDuration))
      : null;
  // ⚠ On `percentComplete` a stated percentage wins outright; on the default it
  // wins only where no remaining duration was stated. `remainingOf` makes the
  // mirror-image choice and the two are handed the same `basis`.
  if (stated !== null && (basis === "percentComplete" || w.input.remainingDurationDays === undefined)) {
    return stated;
  }

  const remaining = w.remainingDays;
  const actualStart = w.input.actualStart ? axis.fromDate(w.input.actualStart) : null;

  if (actualStart !== null && dataDate !== null && dataDate >= actualStart) {
    // Working days already spent. `- 1` because the count is inclusive of both
    // ends and the data date itself has not been worked yet.
    const elapsed = Math.max(0, w.cal.countWorkingDays(actualStart, dataDate) - 1);
    const total = elapsed + remaining;
    if (total <= 0) return remaining <= 0 ? 100 : 0;
    return (elapsed / total) * 100;
  }

  const d = w.input.durationDays;
  if (d === 0) return 0;
  return Math.max(0, ((d - remaining) / d) * 100);
}

function finish(
  input: ScheduleInput,
  graph: ReturnType<typeof buildGraph>,
  work: Map<string, Working>,
  projectStart: TimePoint,
  projectFinish: TimePoint,
  warnings: string[],
  axis: TimeAxis,
  hammockIds: ReadonlySet<string>,
): void {
  const dataDate = input.dataDate ? axis.fromDate(input.dataDate) : null;
  const progressBasis = input.progressBasis ?? "remainingDuration";

  const childrenOf = new Map<string, Working[]>();
  for (const w of work.values()) {
    const p = w.input.parentId;
    if (p && work.has(p)) {
      if (!childrenOf.has(p)) childrenOf.set(p, []);
      childrenOf.get(p)!.push(w);
    }
  }

  // Step 1: regular leaves (neither summary nor hammock) — percent, free float, total float.
  for (const w of work.values()) {
    const id = w.input.id;
    if (w.hasChildren || hammockIds.has(id)) continue;
    w.percentComplete = leafPercent(w, dataDate, axis, progressBasis);

    const succs = graph.successors.get(id) ?? [];
    if (succs.length === 0) {
      w.freeFloat = axis.between(w.cal, w.ef, projectFinish);
    } else {
      let min = Infinity;
      let tightest: { id: string; type: RelationshipType } | undefined;
      let tied = 0;
      for (const s of succs) {
        const sw = work.get(s.id)!;
        const cal = w.cal;
        let slack: number;
        if (!w.input.elapsed) {
          const latest = latestByLink(axis, cal, w.input, s, sw.cal, sw.es, sw.ef);
          slack = "finish" in latest ? axis.between(cal, w.ef, latest.finish) : axis.between(cal, w.es, latest.start);
        } else {
          const e = s.lagElapsed;
          switch (s.type) {
            case "FS":
              slack = axis.between(cal, axis.afterFinish(sw.cal, w.ef, s.lagDays, e), sw.es);
              break;
            case "SS":
              slack = axis.between(cal, axis.shift(sw.cal, w.es, s.lagDays, e), sw.es);
              break;
            case "FF":
              slack = axis.between(cal, axis.shift(sw.cal, w.ef, s.lagDays, e), sw.ef);
              break;
            case "SF":
              slack = axis.between(cal, axis.shift(sw.cal, w.es, s.lagDays, e), sw.ef);
              break;
          }
        }
        if (slack < min) {
          min = slack;
          tightest = { id: s.id, type: s.type };
          tied = 0;
        } else if (slack === min) {
          tied += 1;
        }
      }
      w.freeFloat = Number.isFinite(min) ? min : 0;
      w.freeFloatBoundBy = tightest ? { ...tightest, andOthers: tied } : undefined;
    }

    w.totalFloat = axis.between(w.cal, w.rs ?? w.es, w.ls);
  }

  // Step 2: derived rows — hammocks (§4.11) and summaries (§4.8) — evaluated in dependency order.
  const evaluated = new Set<string>();
  const visiting = new Set<string>();
  const evalDerived = (id: string): void => {
    if (evaluated.has(id)) return;
    const w = work.get(id);
    if (!w) return;
    if (!w.hasChildren && !hammockIds.has(id)) {
      evaluated.add(id);
      return;
    }
    if (visiting.has(id)) return;
    visiting.add(id);

    if (hammockIds.has(id)) {
      const h = w.input.hammock!;
      const workS = work.get(h.start.rowId);
      const workF = work.get(h.finish.rowId);

      if (workS && workF) {
        evalDerived(h.start.rowId);
        evalDerived(h.finish.rowId);
        const rawEs = h.start.end === "start" ? workS.es : workS.ef;
        const rawEf = h.finish.end === "start" ? workF.es : workF.ef;
        const inverted = rawEf < rawEs;
        if (inverted) {
          warnings.push(
            `Row ${id}: hammock finish endpoint (${axis.toDate(rawEf)}) is earlier than its start endpoint (${axis.toDate(rawEs)}).`,
          );
        }
        w.es = rawEs;
        w.ef = inverted ? rawEs : rawEf;
        const rawLs = h.start.end === "start" ? workS.ls : workS.lf;
        const rawLf = h.finish.end === "start" ? workF.ls : workF.lf;
        w.ls = rawLs;
        w.lf = Math.max(rawLs, rawLf);
        w.spanDays = w.ef >= w.es ? axis.workingDaysIn(w.cal, w.es, w.ef) : 0;

        const bothComplete = workS.status === "complete" && workF.status === "complete";
        const anyStarted = workS.status !== "notStarted" || workF.status !== "notStarted";
        if (w.input.actualFinish || bothComplete) {
          w.status = "complete";
          w.remainingDays = 0;
          w.percentComplete = 100;
        } else if (w.input.actualStart || anyStarted) {
          w.status = "inProgress";
          const remStart = dataDate !== null ? Math.max(w.es, axis.snapForward(w.cal, dataDate)) : w.es;
          w.remainingDays = remStart <= w.ef ? axis.workingDaysIn(w.cal, remStart, w.ef) : 0;
          w.percentComplete =
            w.input.percentCompleteDuration !== undefined
              ? Math.min(100, Math.max(0, w.input.percentCompleteDuration))
              : w.spanDays > 0
                ? Math.max(0, ((w.spanDays - w.remainingDays) / w.spanDays) * 100)
                : 0;
        } else {
          w.status = "notStarted";
          w.remainingDays = w.spanDays;
          w.percentComplete = 0;
        }

        const finishFloat = axis.between(w.cal, w.ef, w.lf);
        w.totalFloat =
          workS.status === "complete"
            ? finishFloat
            : Math.min(axis.between(w.cal, w.es, w.ls), finishFloat);
        w.freeFloat = axis.between(w.cal, w.ef, projectFinish);
        w.explanation.hammock = {
          start: { id: h.start.rowId, end: h.start.end },
          finish: { id: h.finish.rowId, end: h.finish.end },
          broken: false,
          ...(inverted ? { inverted: true } : {}),
        };
        w.explanation.progress = {
          status: w.status,
          remainingDays: w.remainingDays,
          note: "Driven by hammock endpoints.",
        };
      } else {
        // §4.11: broken hammock — reports broken and keeps its last span rather than collapsing to zero.
        const startMissing = !workS;
        const finishMissing = !workF;
        let fallbackUsed = false;
        if (h.fallback) {
          w.es = axis.fromDate(h.fallback.from);
          w.ef = Math.max(w.es, axis.endOfDate(h.fallback.to));
          fallbackUsed = true;
        } else if (workS) {
          evalDerived(h.start.rowId);
          w.es = h.start.end === "start" ? workS.es : workS.ef;
          w.ef = axis.finishOf(w.cal, w.es, { ...w.input, durationDays: Math.max(1, w.input.durationDays), splits: undefined });
        } else if (workF) {
          evalDerived(h.finish.rowId);
          w.ef = h.finish.end === "start" ? workF.es : workF.ef;
          w.es = axis.startOf(w.cal, w.ef, { ...w.input, durationDays: Math.max(1, w.input.durationDays), splits: undefined });
        } else {
          w.es = projectStart;
          w.ef = axis.finishOf(w.cal, w.es, { ...w.input, durationDays: Math.max(1, w.input.durationDays), splits: undefined });
        }
        w.ls = w.es;
        w.lf = w.ef;
        w.spanDays = w.ef >= w.es ? axis.workingDaysIn(w.cal, w.es, w.ef) : 0;
        w.status = w.input.actualFinish ? "complete" : w.input.actualStart ? "inProgress" : "notStarted";
        w.remainingDays = w.status === "complete" ? 0 : w.spanDays;
        w.percentComplete = w.status === "complete" ? 100 : 0;
        w.totalFloat = 0;
        w.freeFloat = axis.between(w.cal, w.ef, projectFinish);
        const lost =
          startMissing && finishMissing
            ? "start and finish endpoints were"
            : startMissing
              ? "start endpoint was"
              : "finish endpoint was";
        warnings.push(
          `Row ${id} is a broken hammock — its ${lost} deleted. Keeping its last span (${axis.toDate(w.es)} to ${axis.toDate(w.ef)}).`,
        );
        w.explanation.hammock = {
          start: { id: h.start.rowId, end: h.start.end, ...(startMissing ? { missing: true } : {}) },
          finish: { id: h.finish.rowId, end: h.finish.end, ...(finishMissing ? { missing: true } : {}) },
          broken: true,
          fallbackUsed,
        };
        w.explanation.progress = {
          status: w.status,
          remainingDays: w.remainingDays,
          note: "Broken hammock — keeping its last span.",
        };
      }
      visiting.delete(id);
      evaluated.add(id);
      return;
    }

    // Summary rollup (§4.8)
    const kids = childrenOf.get(id) ?? [];
    for (const k of kids) evalDerived(k.input.id);
    if (kids.length === 0) {
      visiting.delete(id);
      evaluated.add(id);
      return;
    }
    w.es = Math.min(...kids.map((k) => k.es));
    w.ef = Math.max(...kids.map((k) => k.ef));
    const allMilestones = kids.every(
      (k) => k.spanDays === 0 || (!k.hasChildren && !hammockIds.has(k.input.id) && isMilestone(k.input.durationDays)),
    );
    const endIsMilestoneOnly = kids
      .filter((k) => k.ef === w.ef)
      .every((k) => !k.hasChildren && !hammockIds.has(k.input.id) && isMilestone(k.input.durationDays));
    w.spanDays = allMilestones ? 0 : axis.workingDaysIn(w.cal, w.es, w.ef, endIsMilestoneOnly);
    w.ls = Math.min(...kids.map((k) => k.ls));
    w.lf = Math.max(...kids.map((k) => k.lf));
    w.remainingDays = kids.reduce((n, k) => n + k.remainingDays, 0);

    const costWeighted =
      kids.length > 0 &&
      kids.every((k) => k.input.rollupWeight !== undefined && k.input.rollupWeight > 0);
    w.rollupBasis = costWeighted ? "cost" : "duration";
    if (costWeighted) {
      const weight = kids.reduce((n, k) => n + (k.input.rollupWeight ?? 0), 0);
      w.percentComplete =
        kids.reduce((n, k) => n + k.percentComplete * (k.input.rollupWeight ?? 0), 0) / weight;
    } else {
      const durWeightOf = (k: Working) => (hammockIds.has(k.input.id) ? (k.spanDays ?? k.input.durationDays) : k.input.durationDays);
      const weight = kids.reduce((n, k) => n + durWeightOf(k), 0);
      w.percentComplete =
        weight === 0
          ? kids.reduce((n, k) => n + k.percentComplete, 0) / kids.length
          : kids.reduce((n, k) => n + k.percentComplete * durWeightOf(k), 0) / weight;
    }
    w.status =
      w.percentComplete >= 100 ? "complete" : w.percentComplete > 0 ? "inProgress" : "notStarted";

    // Free float rollup (least among live children, or all children if all complete)
    let bestFf: Working | undefined;
    const anyLive = kids.some((k) => k.status !== "complete");
    for (const k of kids) {
      if (anyLive && k.status === "complete") continue;
      if (!bestFf || k.freeFloat < bestFf.freeFloat) bestFf = k;
    }
    w.freeFloat = bestFf ? bestFf.freeFloat : w.freeFloat;
    w.freeFloatBoundBy = bestFf?.freeFloatBoundBy;

    // Total float rollup (least among unfinished children)
    const liveTf = kids.filter((k) => k.status !== "complete");
    w.totalFloat =
      liveTf.length > 0
        ? Math.min(...liveTf.map((k) => k.totalFloat))
        : axis.between(w.cal, w.es, w.ls);

    w.explanation.progress = {
      status: w.status,
      remainingDays: w.remainingDays,
      note: "Rolled up from this summary's children.",
    };

    visiting.delete(id);
    evaluated.add(id);
  };

  for (const id of work.keys()) evalDerived(id);

  for (const w of work.values()) {
    w.explanation.nonWorkingDaysInSpan =
      w.ef >= w.es ? axis.nonWorkingDaysIn(w.cal, w.es, w.ef) : [];

    // A deadline never moves the schedule; it raises a flag when passed (§4.5).
    if (w.input.deadline) {
      const dl = axis.endOfDate(w.input.deadline);
      if (w.ef > dl) {
        const by = axis.between(w.cal, dl, w.ef);
        w.explanation.deadlineMissed = { deadline: w.input.deadline, byDays: by };
        warnings.push(`Row ${w.input.id} finishes ${by} working day(s) past its deadline.`);
      }
    }
  }
}

function buildResults(
  work: Map<string, Working>,
  threshold: number,
  axis: TimeAxis,
  hammockIds: ReadonlySet<string>,
): Map<string, TaskResult> {
  const out = new Map<string, TaskResult>();
  for (const [id, w] of work) {
    /**
     * ⚠⚠ **A FINISHED row has NO float — `null`, shown blank, as the established schedulers show it.**
     * Ruled 2026-10-02 (blank); it read `0` after d3a6266,
     * and hindsight slack (4d on the hero's finished chain) where its successors
     * were in progress. Nothing about a finished row can slip, so any number here
     * is history that a reader would take as live. Both floats, because those
     * schedulers leave both blank on a completed activity. ⚠ Done HERE, once, so every
     * reader — grid, panel, exports, conditional formats, quality checks — gets
     * the same answer instead of each special-casing `status`.
     */
    const done = w.status === "complete";
    const isHammock = !w.hasChildren && hammockIds.has(id);
    // ⚠ Computed in `finish()`, where a summary can see its subtree (§4.8).
    const totalFloat = done ? null : w.totalFloat;
    const freeFloat = done ? null : w.freeFloat;
    // ⚠ Written onto the explanation rather than onto `TaskResult`: it is an
    // ANSWER TO A QUESTION, not a scheduled value, and invariant 3 keeps those apart.
    // ⚠ Not on a finished row: there is no free float left for anything to consume.
    if (w.freeFloatBoundBy && !done) w.explanation.freeFloatBoundBy = w.freeFloatBoundBy;
    out.set(id, {
      id,
      start: axis.toDate(w.es),
      finish: axis.toDate(w.ef),
      /**
       * ⚠ The same values, not a re-derivation — see `TaskResult.startDay`.
       *
       * ⚠⚠ Through `dayOf` because these fields are DAYS and `w.es` is a point
       * on whatever axis the pass is running. Today that is the identity; on a
       * minute axis reading `w.es` here would put a minute count in a field
       * every consumer treats as a day — **silently**, since both are `number`.
       * That is precisely the failure `model/dates.ts` refuses to allow across
       * modules, kept out of this one by giving it a single named exit.
       */
      startDay: axis.dayOf(w.es),
      finishDay: axis.dayOf(w.ef),
      // ⚠ Spread, so the keys are ABSENT on a day-grained schedule rather than
      // present and undefined — `startAt` in a result means it was scheduled.
      ...(axis.momentOf(w.es) ? { startAt: axis.momentOf(w.es) } : {}),
      ...(axis.momentOf(w.ef) ? { finishAt: axis.momentOf(w.ef) } : {}),
      earlyStart: axis.toDate(w.es),
      earlyFinish: axis.toDate(w.ef),
      lateStart: axis.toDate(w.ls),
      lateFinish: axis.toDate(w.lf),
      totalFloat,
      freeFloat,
      // A completed row or a driven hammock row cannot be critical (§4.11).
      critical: !done && !isHammock && w.totalFloat <= threshold,
      status: w.status,
      remainingDays: w.remainingDays,
      percentCompleteDuration: Math.round(w.percentComplete * 10) / 10,
      rollupBasis: w.rollupBasis,
      // ⚠ Spread, so the key is ABSENT on a normal task — its duration is the authored one.
      ...(w.spanDays !== undefined ? { spanDays: w.spanDays } : {}),
      // ⚠ Spread, so the key is ABSENT on any row whose work is not interrupted (§4.2).
      ...segmentsOf(w, axis),
      // ⚠ The AUTHORITATIVE role, and `model/duration.isMilestone` is the rule
      // it applies. Summary > hammock (§4.11) > milestone > task.
      role: w.hasChildren ? "summary" : isHammock ? "hammock" : isMilestone(w.input.durationDays) ? "milestone" : "task",
      explanation: w.explanation,
    });
  }
  return out;
}

/**
 * §4.2's split task as drawn — `TaskResult.segments`, and the pauses that made them on the
 * explanation. Empty (no keys) on any row whose work is not interrupted.
 *
 * ⚠⚠ Laid by the SAME axis arithmetic the passes used for the whole span — `finishOf` for a piece
 * of work, `afterFinish` (or plain calendar days, elapsed) for a pause — so the last piece ends
 * where the passes put the finish. It is still clamped to `ef`: a manual row's typed finish is the
 * person's, and a piece is never drawn past it (one that would start after it is not drawn).
 */
function segmentsOf(w: Working, axis: TimeAxis): { segments?: TaskSegment[] } {
  const t = w.input;
  if (!t.splits || w.hasChildren || w.status === "complete") return {};
  const started = w.status === "inProgress";
  const worked = started ? t.durationDays - w.remainingDays : 0;
  const total = started ? w.remainingDays : t.durationDays;
  const pauses = pausesWithin(t, worked, total);
  if (pauses.length === 0) return {};
  // A started row's remainder is laid in working days from where it resumes (`rs`), as the forward
  // pass laid it; its first piece is DRAWN from the actual start.
  const elapsed = !started && !!t.elapsed;
  const piece = (n: number): TaskInput => ({ id: t.id, durationDays: n, elapsed });
  const cal = w.cal;
  const out: TaskSegment[] = [];
  const seg = (from: TimePoint, to: TimePoint, splitIndex?: number): TaskSegment => ({
    start: axis.toDate(from),
    finish: axis.toDate(to),
    startDay: axis.dayOf(from),
    finishDay: axis.dayOf(to),
    ...(axis.momentOf(from) ? { startAt: axis.momentOf(from) } : {}),
    ...(axis.momentOf(to) ? { finishAt: axis.momentOf(to) } : {}),
    ...(splitIndex !== undefined ? { splitIndex } : {}),
  });
  let drawFrom = w.es;
  let layFrom = started ? (w.rs ?? w.es) : w.es;
  let done = 0;
  let before: number | undefined;
  for (const p of pauses) {
    const end = axis.finishOf(cal, layFrom, piece(p.offset - done));
    out.push(seg(drawFrom, end, before));
    const resume = elapsed ? end + 1 + axis.elapsedUnits(p.days) : axis.afterFinish(cal, end, p.days);
    if (resume > w.ef) {
      // A manual row's typed finish falls inside (or before) this pause: the piece is not split
      // off — it is drawn on to the finish with the rest. (A piece ending AT or past the finish
      // always lands here, since the resume is after it.)
      out.pop();
      break;
    }
    drawFrom = layFrom = resume;
    done = p.offset;
    before = p.index;
  }
  if (out.length === 0) return {};
  out.push(seg(drawFrom, w.ef, before));
  // The pauses actually drawn — each piece after the first names the one before it.
  w.explanation.pauses = out.slice(1).map((sg) => {
    const p = pauses.find((x) => x.index === sg.splitIndex)!;
    return { after: t.splits![p.index]!.after, days: p.days };
  });
  return { segments: out };
}

function openEnds(
  graph: ReturnType<typeof buildGraph>,
  tasks: TaskInput[],
): { noPredecessor: string[]; noSuccessor: string[] } {
  const noPredecessor: string[] = [];
  const noSuccessor: string[] = [];
  for (const t of tasks) {
    if ((graph.predecessors.get(t.id) ?? []).length === 0) noPredecessor.push(t.id);
    if ((graph.successors.get(t.id) ?? []).length === 0) noSuccessor.push(t.id);
  }
  return { noPredecessor, noSuccessor };
}
