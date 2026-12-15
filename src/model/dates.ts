/**
 * Dates as integers.
 *
 * The engine works in **day indices** — whole days since 1970-01-01 — never in
 * `Date` objects. Three reasons, all of them things that bite schedulers:
 *
 * 1. **No timezones.** A programme's "3 March" is the same day in Perth and
 *    London. `Date` drags an offset around and eventually a task starts a day
 *    early for someone in a different zone.
 * 2. **No clock.** `plan.md` invariant 1 — the data date is an input, never
 *    `Date.now()`. Nothing in this directory can read the current time.
 * 3. **Arithmetic is arithmetic.** Adding working days to an integer is a
 *    lookup; adding it to a `Date` is a minefield of DST and month lengths.
 *
 * Conversion happens at the edges only. Everything inside is an integer.
 */

/** `YYYY-MM-DD`. The only date format that crosses the engine boundary. */
export type DateStr = string;

/** Whole days since the epoch. Negative is before 1970 and is perfectly legal. */
export type DayIndex = number;

const MS_PER_DAY = 86_400_000;
const DATE_RE = /^(-?\d{4,})-(\d{2})-(\d{2})$/;
/** `fromDayIndex`'s memo — see the note there. */
const DATE_TEXT = new Map<DayIndex, DateStr>();
const DATE_TEXT_LIMIT = 1 << 16;
const padded = (n: number, w: number) => String(Math.abs(n)).padStart(w, "0");

/**
 * `toDayIndex`'s memo (0.6.6 performance pass) — `fromDayIndex`'s, the other way. The load chart,
 * levelling and the non-working-day reading parse the same few thousand dates over and over: each
 * summary's explanation lists every non-working day in its span as text, and levelling reads them
 * all again after every move it tries — a sixth of a proposal on a 6,700-row programme. The answer is
 * a pure function of the text, so a remembered index is the same index.
 * ⚠ Only a date that PASSED every check is remembered: anything else is checked, and refused, every
 * time. ⚠ BOUNDED like `DATE_TEXT`: once full, new dates are simply parsed again.
 */
const DAY_OF_TEXT = new Map<DateStr, DayIndex>();

export function toDayIndex(date: DateStr): DayIndex {
  const known = DAY_OF_TEXT.get(date);
  if (known !== undefined) return known;
  const m = DATE_RE.exec(date);
  if (!m) throw new Error(`Not a YYYY-MM-DD date: ${JSON.stringify(date)}`);
  const [, y, mo, d] = m;
  const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d));
  if (Number.isNaN(ms)) throw new Error(`Invalid date: ${date}`);
  const idx = ms / MS_PER_DAY;
  // Round-trip guard: Date.UTC happily accepts 2026-02-31 and rolls it forward.
  if (fromDayIndex(idx) !== date) throw new Error(`Invalid calendar date: ${date}`);
  if (DAY_OF_TEXT.size < DATE_TEXT_LIMIT) DAY_OF_TEXT.set(date, idx);
  return idx;
}

export function fromDayIndex(day: DayIndex): DateStr {
  /**
   * ⚠⚠ **Memoised, because the engine asks for the same few thousand days hundreds of
   * thousands of times.** Each summary's explanation lists every non-working day in its span
   * (`nonWorkingDaysIn`), so a 5,000-row programme formatted ~10⁶ dates per pass and this
   * function was over half of `schedule()` (measured 2026-10-02). The answer is a pure function
   * of `day`, so a cached string is the same string.
   *
   * ⚠ BOUNDED: a programme spans a few thousand days, and once the cache is full new days are
   * simply formatted again rather than evicting anything — no growth, and no eviction order to
   * reason about.
   */
  const hit = DATE_TEXT.get(day);
  if (hit !== undefined) return hit;
  const d = new Date(day * MS_PER_DAY);
  const y = d.getUTCFullYear();
  const text = `${y < 0 ? "-" : ""}${padded(y, 4)}-${padded(d.getUTCMonth() + 1, 2)}-${padded(d.getUTCDate(), 2)}`;
  if (DATE_TEXT.size < DATE_TEXT_LIMIT) DATE_TEXT.set(day, text);
  return text;
}

/**
 * ## §4.2's sub-day seam — `Instant`
 *
 * ⚠⚠ **NOTHING USES THIS YET, AND THAT IS THE POINT.** It is step one of
 * `plan.md` §7.9 item 4, landed alone so that **the existing suite staying green
 * is the proof it changed nothing.** Sub-day scheduling goes behind
 * `schedule.hourPrecision`, which is still `false` everywhere.
 *
 * ### ⚠⚠ Why a STRUCT and not a branded number
 *
 * The obvious representation is minutes-since-epoch as a `number`, and the
 * obvious safety is a brand — `number & { __instant }`. **Both are wrong here,
 * and the reason is the whole design.**
 *
 * `DayIndex` is a bare `number`. A branded number **is assignable to its base
 * type**, so `dayOf` an `Instant` passed to any of the ~27 files that take a
 * `DayIndex` would COMPILE SILENTLY and schedule against a minute count as
 * though it were a day. That is precisely the failure `plan.md` §7.9 says to
 * avoid: *"a float changes 27 files' arithmetic with NO compiler error — the
 * failure is a subtly wrong schedule, not a broken build."*
 *
 * A struct cannot be passed where a number is expected. **Every site that must
 * think about time becomes a compile error rather than a silent wrong answer**,
 * which is the only way a change this wide can be made safely. ⚠ The same
 * reasoning that declared `SheetStoreLike` rather than widening `StoreLike`.
 *
 * ### The three properties this file exists for still hold
 *
 * 1. **No timezones** — a `minute` is an offset into the programme's own day,
 *    not a UTC clock reading.
 * 2. **No clock** — nothing here reads `Date.now()`, and nothing here may.
 * 3. **Arithmetic is arithmetic** — `addMinutes` is integer addition with a
 *    carry, not a `Date` mutation.
 */

/** Minutes in a day. Not configurable: this is a calendar fact, not a setting. */
export const MINUTES_PER_DAY = 1440;

/**
 * A moment: a whole day, plus minutes into that day.
 *
 * ⚠ `minute` is always `0 <= minute < 1440` — `instant()` normalises, so there
 * is exactly ONE representation of any moment and two `Instant`s can be compared
 * field by field. An un-normalised `{ day: 1, minute: 1500 }` would compare
 * wrongly against `{ day: 2, minute: 60 }`, which is the same moment.
 */
export interface Instant {
  readonly day: DayIndex;
  readonly minute: number;
}

/**
 * Build an `Instant`, normalising minutes that overflow or go negative.
 *
 * ⚠ Floor division, not truncation: `instant(0, -30)` is half an hour before
 * the epoch — the day BEFORE at 23:30 — and `Math.trunc` would give day 0,
 * minute -30, which is not a moment at all. Negative days are legal here for
 * the same reason they are legal for `DayIndex`.
 */
export function instant(day: DayIndex, minute = 0): Instant {
  if (!Number.isInteger(day)) throw new Error(`Instant day must be a whole number: ${day}`);
  if (!Number.isInteger(minute)) throw new Error(`Instant minute must be a whole number: ${minute}`);
  const carry = Math.floor(minute / MINUTES_PER_DAY);
  return { day: day + carry, minute: minute - carry * MINUTES_PER_DAY };
}

/** Midnight at the start of a day — how a day-grained value becomes an `Instant`. */
export function startOfDay(day: DayIndex): Instant {
  return { day, minute: 0 };
}

/**
 * The day an `Instant` falls on — how it becomes day-grained again.
 *
 * ⚠⚠ **This is the CONVERSION BOUNDARY, and it LOSES the time.** Every caller
 * is a place that has decided the time does not matter; while `hourPrecision`
 * is false that is every caller, and when it is true each one is a decision
 * somebody has to make deliberately.
 */
export function dayOf(at: Instant): DayIndex {
  return at.day;
}

/** Minutes into the day, `0 <= minute < 1440`. */
export function minuteOf(at: Instant): number {
  return at.minute;
}

/** Integer addition with a carry. Negative `minutes` moves backwards. */
export function addMinutes(at: Instant, minutes: number): Instant {
  return instant(at.day, at.minute + minutes);
}

/** Whole minutes from `a` to `b`; negative when `b` is earlier. */
export function minutesBetween(a: Instant, b: Instant): number {
  return (b.day - a.day) * MINUTES_PER_DAY + (b.minute - a.minute);
}

/** Ordering, for sorts and comparisons. Negative, zero or positive. */
export function compareInstants(a: Instant, b: Instant): number {
  return a.day !== b.day ? a.day - b.day : a.minute - b.minute;
}

/**
 * `YYYY-MM-DDTHH:MM` — the only sub-day format that may cross the boundary,
 * and the exact analogue of `DateStr`.
 *
 * ⚠ No seconds, no zone, no `Z`. §4.2 asks for HOUR precision; inventing a
 * second field would be inventing a requirement, and a `Z` would be the
 * timezone this file's header refuses.
 */
export function toInstantStr(at: Instant): string {
  return `${fromDayIndex(at.day)}T${fromMinuteOfDay(at.minute)}`;
}

const TIME_RE = /^(\d{2}):(\d{2})$/;

/**
 * `HH:MM` → minutes from midnight, `0 <= n < 1440`.
 *
 * ⚠ The time-of-day half of `DateStr`/`toDayIndex`, and it exists for the same
 * reason: §4.1's shift windows are STORED as `HH:MM` and computed in minutes,
 * so exactly one function may cross between them. `24:00` is rejected — a day
 * ends at `23:59` and midnight is `00:00` of the next day, which is what
 * `instant()`'s carry already expresses.
 */
export function toMinuteOfDay(text: string): number {
  const m = TIME_RE.exec(text);
  if (!m) throw new Error(`Not an HH:MM time of day: ${JSON.stringify(text)}`);
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours > 23 || minutes > 59) throw new Error(`Not a time of day: ${JSON.stringify(text)}`);
  return hours * 60 + minutes;
}

/** Minutes from midnight → `HH:MM`. The inverse of `toMinuteOfDay`. */
export function fromMinuteOfDay(minute: number): string {
  if (!Number.isInteger(minute) || minute < 0 || minute >= MINUTES_PER_DAY) {
    throw new Error(`Not a minute of the day: ${minute}`);
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
}

const INSTANT_RE = /^(.*)T(\d{2}):(\d{2})$/;

/**
 * Parse `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`.
 *
 * ⚠ A bare `DateStr` is accepted and means midnight, so a stored day-grained
 * programme reads back unchanged. **That compatibility is what lets item 4 land
 * incrementally** rather than as one migration.
 */
export function parseInstant(text: string): Instant {
  const m = INSTANT_RE.exec(text);
  if (!m) return startOfDay(toDayIndex(text));
  const [, date, hh, mm] = m;
  // ⚠ One definition of what a time of day is. Parsing it a second time here is
  // how the two copies would come to disagree about `24:00`.
  let minute: number;
  try {
    minute = toMinuteOfDay(`${hh}:${mm}`);
  } catch {
    throw new Error(`Not a time of day: ${JSON.stringify(text)}`);
  }
  return { day: toDayIndex(date!), minute };
}

/** 0 = Sunday … 6 = Saturday. 1970-01-01 was a Thursday. */
export function dayOfWeek(day: DayIndex): number {
  return (((day + 4) % 7) + 7) % 7;
}

export const WEEKDAY_NAMES = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

export type WeekdayName = (typeof WEEKDAY_NAMES)[number];
