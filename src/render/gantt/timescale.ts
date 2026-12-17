/**
 * The timescale — `spec.md` §6.2, ROADMAP 3.1.
 *
 * Pure: a date window and a zoom in, pixel positions and header tiers out. No
 * canvas, no React, so the arithmetic every bar depends on is testable directly.
 *
 * §6.2 asks for a **two-tier header** (months over weeks, say) that stays legible
 * as the zoom moves from days to years. The tier pair is chosen from the pixels
 * available per day rather than from a fixed set of zoom levels: a fixed ladder
 * always has a step where the labels collide or the header goes empty, and the
 * user hits it at the worst moment — while showing the programme to a client.
 */

import { narrowWeekdays, shortMonths } from "../../i18n/format";
import {
  dayOfWeek,
  fromDayIndex,
  MINUTES_PER_DAY,
  toDayIndex,
  type DateStr,
  type DayIndex,
  type Instant,
} from "../../model/dates";
import { startOfWeek, type WeekStart } from "../../model/displayFormat";

/**
 * ⚠ The unit vocabulary moved to `model/view.ts` — the view schema, this module
 * and the toolbar all need the same list, and §5's rule runs model → render.
 * Re-exported so every existing importer of `timescale` keeps working.
 */
export type { TierUnit } from "../../model/view";
export { TIER_UNITS } from "../../model/view";
import type { TierUnit, TimescalePair } from "../../model/view";

export interface Tick {
  /** Left edge, in pixels from the timeline's origin. */
  x: number;
  width: number;
  label: string;
  /** First day of the period, for hit-testing and overlays. */
  day: DayIndex;
}

export interface Timescale {
  from: DayIndex;
  to: DayIndex;
  pxPerDay: number;
  upper: { unit: TierUnit; ticks: Tick[] };
  lower: { unit: TierUnit; ticks: Tick[] };
  width: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Tier pairs, coarsest first. The first pair whose *lower* tier still has room
 * for a label wins, so the header degrades gracefully instead of stepping.
 */
const PAIRS: { upper: TierUnit; lower: TierUnit; minPxPerLower: number }[] = [
  /**
   * ⚠ §4.2's hours, and it takes a lot of zoom: a day must be ~192px before an
   * hour column is 8px. That is deliberate — hours on a normal programme are the
   * noise §4.2 says day-grained planning exists to avoid.
   */
  { upper: "day", lower: "hour", minPxPerLower: 8 },
  { upper: "week", lower: "day", minPxPerLower: 18 },
  { upper: "month", lower: "week", minPxPerLower: 34 },
  { upper: "quarter", lower: "month", minPxPerLower: 42 },
  { upper: "year", lower: "quarter", minPxPerLower: 40 },
  { upper: "year", lower: "year", minPxPerLower: 0 },
];

function daysIn(unit: TierUnit, day: DayIndex): number {
  const d = new Date(fromDayIndex(day) + "T00:00:00Z");
  switch (unit) {
    // ⚠ Never reached: `ticksFor` handles hours itself, because they are the one
    // tier that does not advance in whole days. Stated rather than left to the
    // exhaustiveness check, so a reader is not left wondering what 1/24 means.
    case "hour":
      return 1;
    case "day":
      return 1;
    case "week":
      return 7;
    case "month":
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    case "quarter": {
      const q = Math.floor(d.getUTCMonth() / 3);
      const start = Date.UTC(d.getUTCFullYear(), q * 3, 1);
      const end = Date.UTC(d.getUTCFullYear(), q * 3 + 3, 1);
      return (end - start) / 86_400_000;
    }
    case "year": {
      const start = Date.UTC(d.getUTCFullYear(), 0, 1);
      const end = Date.UTC(d.getUTCFullYear() + 1, 0, 1);
      return (end - start) / 86_400_000;
    }
  }
}

/** The first day of the period `unit` containing `day`. Weeks start Monday. */
export function startOf(unit: TierUnit, day: DayIndex, weekStart: WeekStart = "monday"): DayIndex {
  const d = new Date(fromDayIndex(day) + "T00:00:00Z");
  switch (unit) {
    // An hour belongs to the day that contains it.
    case "hour":
      return day;
    case "day":
      return day;
    case "week":
      /**
       * ⚠⚠ **THIS WAS HARD-CODED TO ISO MONDAY**, and §18.2.1's Grid ▸ Dates and
       * units asks for "first day of the week". The arithmetic moved to
       * `model/displayFormat.startOfWeek` — a week start is a model fact, and
       * the timescale is not the only thing that will want it.
       */
      return startOfWeek(day, weekStart);
    case "month":
      return toDayIndex(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`);
    case "quarter":
      return toDayIndex(`${d.getUTCFullYear()}-${pad(Math.floor(d.getUTCMonth() / 3) * 3 + 1)}-01`);
    case "year":
      return toDayIndex(`${d.getUTCFullYear()}-01-01`);
  }
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * The narrowest day column that still says the weekday ("W 14"); below it a day reads "14".
 *
 * ⚠⚠ It was 26, and every two-digit day CLIPPED between 26 and 33px — "M 12" drew as "M 1" — which
 * is where the look-ahead's fitted Gantt lands on a normal window (2026-10-06). The header paints a
 * label from `x + 4` inside a clip ending at `x + width - 3`: `width - 7` px of room. The widest
 * label, "W 28", is 25.7px in the header's 11px system-ui, so 33 fits it and 34 allows a wider face.
 */
export const WEEKDAY_MIN_PX = 34;

/**
 * Where a header tick's label is painted, or `null` when too little of the tick is on screen to
 * hold one. `viewLeft` is the timeline x at the left edge of what is visible.
 *
 * ⚠ A label starts at the VISIBLE part of its period (2026-10-06). It was painted from the tick's
 * own left edge, and the first month's tick starts left of the timeline (the window opens a few
 * days before the first task) — so every schedule opened with its first month reading "n 2026".
 * The label now rides the left edge while its period is on screen. The 22 px gate, the 4 px text
 * inset and the 3 px clip margins are the ones the header always drew with.
 *
 * ⚠ `labelWidth` (the painted width of `tick.label`): a label riding the edge whose period is
 * nearly off screen is NOT drawn rather than drawn cut — "29 D" for the week of 29 Dec is the same
 * clipping one label along. A tick wholly on screen keeps its old behaviour whatever its width.
 */
export function tickLabelPlace(tick: Tick, viewLeft: number, labelWidth = 0): { x: number; clipLeft: number; clipWidth: number } | null {
  const left = Math.max(tick.x, viewLeft);
  const visible = tick.x + tick.width - left;
  if (visible <= 22) return null;
  if (left > tick.x && labelWidth > visible - 7) return null;
  return { x: left + 4, clipLeft: left + 3, clipWidth: visible - 6 };
}

function label(unit: TierUnit, day: DayIndex, pxPerDay: number, bcp47 = "en-US"): string {
  const d = new Date(fromDayIndex(day) + "T00:00:00Z");
  const months = bcp47.startsWith("en") ? MONTHS : shortMonths(bcp47);
  const wdays = narrowWeekdays(bcp47);
  switch (unit) {
    // ⚠ `hourTicks` labels its own, because the hour is not in this signature.
    case "hour":
      return "";
    case "day":
      // Narrower than `WEEKDAY_MIN_PX` there is only room for the number, so drop the weekday
      // rather than letting "M 12" clip to "M 1".
      return pxPerDay >= WEEKDAY_MIN_PX ? `${wdays[dayOfWeek(day)]} ${d.getUTCDate()}` : String(d.getUTCDate());
    case "week":
      return `${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
    case "month":
      return pxPerDay * 28 >= 70
        ? `${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`
        : months[d.getUTCMonth()];
    case "quarter":
      return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
    case "year":
      return String(d.getUTCFullYear());
  }
}

/**
 * §4.2's hour band — one tick per band of hours, widening as the zoom drops.
 *
 * ⚠⚠ **A tick per BAND, not a tick per hour with thinned labels — and that was
 * my first version.** `Gantt.tsx` only paints a tick's label when
 * `tick.width > 22`, so an hourly tick at 8px would have carried a label that
 * was COMPUTED AND SILENTLY DISCARDED: a bare grid with no numbers on it, and
 * nothing anywhere saying why. One tick per band makes the gate work by
 * construction, and matches how every other tier already behaves.
 *
 * ⚠ Positions MULTIPLY BEFORE DIVIDING — `(hour * pxPerDay) / 24`, never
 * `pxPerDay * (hour / 24)`. The same conditioning `barRect` needs, for the same
 * reason: a grid line and the bar edge that should meet it must land on one pixel.
 */
function hourTicks(from: DayIndex, to: DayIndex, pxPerDay: number): Tick[] {
  const pxPerHour = pxPerDay / 24;
  // ⚠ 26px is the label gate (22) plus the 4px of padding the drawing adds.
  const step = [1, 2, 3, 4, 6, 12].find((s) => s * pxPerHour >= 26) ?? 24;
  const width = step * pxPerHour;
  const out: Tick[] = [];
  for (let day = from; day <= to; day++) {
    for (let hour = 0; hour < 24; hour += step) {
      out.push({
        x: (day - from) * pxPerDay + (hour * pxPerDay) / 24,
        width,
        // ⚠ `08:00` where it fits, `08` where it does not — the same degradation
        // the day tier makes between "M 5" and "5".
        label: width >= 44 ? `${pad(hour)}:00` : pad(hour),
        day,
      });
    }
  }
  return out;
}

function ticksFor(
  unit: TierUnit,
  from: DayIndex,
  to: DayIndex,
  pxPerDay: number,
  weekStart: WeekStart = "monday",
  bcp47 = "en-US",
): Tick[] {
  if (unit === "hour") return hourTicks(from, to, pxPerDay);
  const out: Tick[] = [];
  let day = startOf(unit, from, weekStart);
  while (day <= to) {
    const len = daysIn(unit, day);
    out.push({
      x: (day - from) * pxPerDay,
      width: len * pxPerDay,
      label: label(unit, day, pxPerDay, bcp47),
      day,
    });
    day += len;
  }
  return out;
}

/**
 * §6.2's timescale.
 *
 * ⚠ `chosen` overrides the density heuristic — the user's answer to "what are
 * the columns". `null`/absent keeps the original behaviour, which is what every
 * caller had: the first pair whose lower tier still has room for a label, so
 * the header degrades as you zoom instead of stepping.
 */
export function buildTimescale(
  fromDate: DateStr,
  toDate: DateStr,
  pxPerDay: number,
  chosen?: TimescalePair | null,
  /**
   * §18.2.1's "first day of the week". ⚠ Defaults to Monday, which is what this
   * module did before the option existed, so no caller changed by gaining it.
   */
  weekStart: WeekStart = "monday",
  bcp47 = "en-US",
): Timescale {
  const from = toDayIndex(fromDate);
  const to = toDayIndex(toDate);
  const pair =
    chosen ??
    PAIRS.find((p) => {
      const lowerDays =
        p.lower === "hour"
          ? 1 / 24
          : p.lower === "day"
            ? 1
            : p.lower === "week"
              ? 7
              : p.lower === "month"
                ? 30
                : p.lower === "quarter"
                  ? 91
                  : 365;
      return lowerDays * pxPerDay >= p.minPxPerLower;
    }) ?? PAIRS[PAIRS.length - 1];

  return {
    from,
    to,
    pxPerDay,
    upper: { unit: pair.upper, ticks: ticksFor(pair.upper, from, to, pxPerDay, weekStart, bcp47) },
    lower: { unit: pair.lower, ticks: ticksFor(pair.lower, from, to, pxPerDay, weekStart, bcp47) },
    width: (to - from + 1) * pxPerDay,
  };
}

/** Pixel x for the START of a day. A bar's right edge is `xOf(finish + 1)`. */
export function xOf(ts: Timescale, day: DayIndex): number {
  return (day - ts.from) * ts.pxPerDay;
}

export function xOfDate(ts: Timescale, date: DateStr): number {
  return xOf(ts, toDayIndex(date));
}

/**
 * Whether a date falls inside the drawn window.
 *
 * ⚠ Overlays MUST check this. `xOfDate` extrapolates happily past either end, so
 * an out-of-window today line still draws — pinned somewhere near the edge,
 * looking exactly like a today line that is telling you where today is. On a
 * programme that finished last year that is a confident lie. Nothing is drawn
 * instead.
 */
export function isInWindow(ts: Timescale, date: DateStr): boolean {
  const d = toDayIndex(date);
  return d >= ts.from && d <= ts.to;
}

/** The day under a pixel — for hit-testing a drag. */
export function dayAt(ts: Timescale, x: number): DayIndex {
  return ts.from + Math.floor(x / ts.pxPerDay);
}

/**
 * A bar spans its start day through its finish day **inclusive** — the same
 * convention as the engine (`spec.md` Conventions). A one-day task is one day
 * wide, not zero, which is the off-by-one every Gantt gets wrong once.
 */
/**
 * Where a bar sits and how wide it is.
 *
 * ⚠⚠ **This took `DateStr`s and re-parsed them, and the caller was handing it
 * the ENGINE'S OWN OUTPUT** — `barRect(ts, r.start, r.finish)`, per row, per
 * frame. That is the family `engine/dateReparse.test.ts` pins as closed, and its
 * enumeration could not see this one: the conversion happens **one call deeper,
 * on a parameter named `start`**, while the guard looks for `toDayIndex(x.start)`.
 * ⚠ **A guard that matches a member expression is blind to the same value passed
 * as an argument.** It takes the indices the scheduler already had now.
 *
 * ⚠ §4.2: when the schedule was made at hour precision the task carries the
 * precise moments, and the bar is drawn to them. `finishAt` is the last minute
 * WORKED, so the bar ends one minute later — where work actually stops.
 *
 * ⚠⚠ The whole-day floor (`Math.max(pxPerDay, …)`) must NOT apply to a sub-day
 * bar: it exists so a one-day task is a full day wide, and applying it to a
 * four-hour task would draw exactly the full-day bar this feature removes. A
 * 1px floor keeps a very short task visible when zoomed out.
 */
export function barRect(
  ts: Timescale,
  startDay: DayIndex,
  finishDay: DayIndex,
  startAt?: Instant,
  finishAt?: Instant,
): { x: number; width: number } {
  if (startAt && finishAt) {
    /**
     * ⚠ Minutes are scaled by MULTIPLYING before dividing, never by building a
     * fractional day first. `startDay + 480/1440` then × pxPerDay put 08:00 at
     * `7.999999999970896` on a 24px day — the bar a pixel left of where the
     * label says, and every zoom level a different amount wrong.
     */
    const offset = (minute: number) => (minute * ts.pxPerDay) / MINUTES_PER_DAY;
    const x = xOf(ts, startDay) + offset(startAt.minute);
    // ⚠ `finishAt` is the last minute WORKED, so the bar runs to the end of it.
    const end = xOf(ts, finishDay) + offset(finishAt.minute + 1);
    return { x, width: Math.max(1, end - x) };
  }
  return {
    x: xOf(ts, startDay),
    width: Math.max(ts.pxPerDay, (finishDay - startDay + 1) * ts.pxPerDay),
  };
}
