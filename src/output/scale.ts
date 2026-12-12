/**
 * The output timescale — `spec.md` §12.8, `plan.md` A9.
 *
 * Pure: a day window and a tier spec in, positioned header cells out.
 *
 * **Why this is not `render/gantt/timescale.ts`.** The screen's timescale solves
 * a different problem: it picks a *pair* of tiers automatically from the pixels
 * available per day, so the header degrades gracefully as the user zooms. Zoom
 * is the input, and there is no user choice to honour.
 *
 * §12.8 inverts both halves. The template *states* up to **three** tiers, each
 * with its own unit, format and alignment, and the scale is fixed by the page
 * (mm/day) rather than by a zoom control. And it adds units the screen has no
 * concept of — ISO week numbers, project-relative weeks and fiscal years —
 * because a client who thinks in contract weeks should not be handed calendar
 * dates. An auto-chosen pair cannot express "Week 34"; a stated tier can.
 *
 * They also differ in a way that only shows up on paper: **output ticks are
 * clipped to the page's day window.** A tiled A3 set starts mid-month, so page
 * two's first month cell is a partial one that must be drawn at partial width
 * and labelled only if the remnant is wide enough. The screen never tiles, so
 * its ticks always run whole.
 */

import {
  dayOfWeek,
  fromDayIndex,
  MINUTES_PER_DAY,
  toDayIndex,
  type DayIndex,
  type Instant,
} from "../model/dates";

export type OutputTierUnit =
  | "day"
  | "week"
  | "month"
  | "quarter"
  | "year"
  | "fiscalYear"
  /** §12.8 — "Week 34", counted from the project start rather than the calendar. */
  | "projectWeek";

export type TierAlign = "start" | "middle" | "end";

export interface TierSpec {
  unit: OutputTierUnit;
  /**
   * A named format for the unit. Unknown names fall back to the unit's default
   * rather than throwing — a template from a newer version should plot, not fail.
   *
   * - `day`: `d` · `dow-d` · `d-mmm`
   * - `week`: `d-mmm` (commencing) · `iso` (W11) · `week-n` (Week 34)
   * - `month`: `mmm` · `mmm-yyyy` · `mm`
   * - `quarter`: `q` · `q-yyyy`
   * - `year` / `fiscalYear`: `yyyy` · `yy`
   * - `projectWeek`: `week-n` · `n`
   */
  format?: string;
  align?: TierAlign;
}

export interface ScaleCell {
  /** Left edge in page pixels, relative to the timeline origin of THIS page. */
  x: number;
  width: number;
  label: string;
  /** First day of the period — the true one, even when clipped off the page. */
  day: DayIndex;
  /** The period runs off one edge of this page (§12.6 tiling). */
  clipped: boolean;
}

export interface OutputScale {
  from: DayIndex;
  to: DayIndex;
  pxPerDay: number;
  width: number;
  /** Coarsest first. One to three, exactly as the template stated. */
  tiers: { spec: TierSpec; cells: ScaleCell[] }[];
}

export interface ScaleInput {
  /** Inclusive day window for this page. */
  from: DayIndex;
  to: DayIndex;
  pxPerDay: number;
  tiers: TierSpec[];
  /** Day 1 of "Week 1" for `projectWeek`, and the origin for project-relative labels. */
  projectStart: DayIndex;
  /** 1–12. July (7) is the common UK construction default. */
  fiscalYearStartMonth?: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function utc(day: DayIndex): Date {
  return new Date(fromDayIndex(day) + "T00:00:00Z");
}

/** Monday of the week containing `day` — ISO, matching the engine and the screen. */
export function startOfWeek(day: DayIndex): DayIndex {
  return day - ((dayOfWeek(day) + 6) % 7);
}

/**
 * ISO-8601 week number. Not "the nth Monday": ISO weeks belong to the year
 * containing their Thursday, so 1 January is often week 52 or 53 of the year
 * before, and a schedule that prints W1 against it is wrong in a way a
 * programme manager will notice immediately.
 */
export function isoWeek(day: DayIndex): { week: number; year: number } {
  const thursday = startOfWeek(day) + 3;
  const d = utc(thursday);
  const year = d.getUTCFullYear();
  const jan4 = toDayIndex(`${year}-01-04`);
  const week = Math.floor((thursday - (startOfWeek(jan4) + 3)) / 7) + 1;
  return { week, year };
}

/** The fiscal year `day` falls in, labelled by the calendar year it ENDS in. */
export function fiscalYearOf(day: DayIndex, startMonth: number): { year: number; start: DayIndex } {
  const d = utc(day);
  const month = d.getUTCMonth() + 1;
  const calYear = d.getUTCFullYear();
  // Before the start month, we are still in the FY that began last year.
  const beginYear = month >= startMonth ? calYear : calYear - 1;
  return {
    year: startMonth === 1 ? beginYear : beginYear + 1,
    start: toDayIndex(`${beginYear}-${pad(startMonth)}-01`),
  };
}

/** First day of the period containing `day`. */
function startOf(unit: OutputTierUnit, day: DayIndex, input: ScaleInput): DayIndex {
  const d = utc(day);
  switch (unit) {
    case "day":
      return day;
    case "week":
      return startOfWeek(day);
    case "projectWeek": {
      // Counted from the project start, NOT from a Monday — "Week 1" means the
      // first week of the contract, which begins on the day the contract does.
      const offset = day - input.projectStart;
      return input.projectStart + Math.floor(offset / 7) * 7;
    }
    case "month":
      return toDayIndex(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`);
    case "quarter":
      return toDayIndex(`${d.getUTCFullYear()}-${pad(Math.floor(d.getUTCMonth() / 3) * 3 + 1)}-01`);
    case "year":
      return toDayIndex(`${d.getUTCFullYear()}-01-01`);
    case "fiscalYear":
      return fiscalYearOf(day, input.fiscalYearStartMonth ?? 7).start;
  }
}

/** Length of the period starting at `day`, in days. */
function lengthOf(unit: OutputTierUnit, day: DayIndex, input: ScaleInput): number {
  const d = utc(day);
  switch (unit) {
    case "day":
      return 1;
    case "week":
    case "projectWeek":
      return 7;
    case "month":
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    case "quarter": {
      const q = Math.floor(d.getUTCMonth() / 3);
      return (Date.UTC(d.getUTCFullYear(), q * 3 + 3, 1) - Date.UTC(d.getUTCFullYear(), q * 3, 1)) / 86_400_000;
    }
    case "year":
      return (Date.UTC(d.getUTCFullYear() + 1, 0, 1) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000;
    case "fiscalYear": {
      const m = input.fiscalYearStartMonth ?? 7;
      const y = d.getUTCFullYear();
      return (Date.UTC(y + 1, m - 1, 1) - Date.UTC(y, m - 1, 1)) / 86_400_000;
    }
  }
}

function labelFor(spec: TierSpec, day: DayIndex, input: ScaleInput): string {
  const d = utc(day);
  const fmt = spec.format;
  switch (spec.unit) {
    case "day":
      if (fmt === "dow-d") return `${"SMTWTFS"[dayOfWeek(day)]} ${d.getUTCDate()}`;
      if (fmt === "d-mmm") return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
      return String(d.getUTCDate());
    case "week": {
      if (fmt === "iso") {
        const { week } = isoWeek(day);
        return `W${pad(week)}`;
      }
      if (fmt === "week-n") return `Week ${projectWeekNumber(day, input)}`;
      return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
    }
    case "projectWeek": {
      const n = projectWeekNumber(day, input);
      return fmt === "n" ? String(n) : `Week ${n}`;
    }
    case "month":
      if (fmt === "mmm-yyyy") return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
      if (fmt === "mm") return pad(d.getUTCMonth() + 1);
      return MONTHS[d.getUTCMonth()];
    case "quarter": {
      const q = Math.floor(d.getUTCMonth() / 3) + 1;
      return fmt === "q" ? `Q${q}` : `Q${q} ${d.getUTCFullYear()}`;
    }
    case "year":
      return fmt === "yy" ? pad(d.getUTCFullYear() % 100) : String(d.getUTCFullYear());
    case "fiscalYear": {
      const { year } = fiscalYearOf(day, input.fiscalYearStartMonth ?? 7);
      return fmt === "yyyy" ? `FY ${year}` : `FY${pad(year % 100)}`;
    }
  }
}

/**
 * 1-based week of the contract. Week 1 contains the project start, and days
 * *before* it count backwards (Week 0, −1) rather than clamping — a programme
 * that plots pre-contract enabling works should say so, not stack it all onto
 * Week 1.
 */
export function projectWeekNumber(day: DayIndex, input: ScaleInput): number {
  return Math.floor((day - input.projectStart) / 7) + 1;
}

export function buildOutputScale(input: ScaleInput): OutputScale {
  const { from, to, pxPerDay } = input;
  const specs = input.tiers.slice(0, 3);

  const tiers = specs.map((spec) => {
    const cells: ScaleCell[] = [];
    let day = startOf(spec.unit, from, input);
    while (day <= to) {
      const len = lengthOf(spec.unit, day, input);
      const periodEnd = day + len - 1;
      // Clip to the page window (§12.6). A tile begins mid-period, and the cell
      // it begins in must be drawn at the width that is actually on this page.
      const visibleStart = Math.max(day, from);
      const visibleEnd = Math.min(periodEnd, to);
      cells.push({
        x: (visibleStart - from) * pxPerDay,
        width: (visibleEnd - visibleStart + 1) * pxPerDay,
        label: labelFor(spec, day, input),
        day,
        clipped: visibleStart !== day || visibleEnd !== periodEnd,
      });
      day = periodEnd + 1;
    }
    return { spec, cells };
  });

  return { from, to, pxPerDay, width: (to - from + 1) * pxPerDay, tiers };
}

/** Pixel x for the start of a day, relative to this page's timeline origin. */
export function xOfDay(scale: { from: DayIndex; pxPerDay: number }, day: DayIndex): number {
  return (day - scale.from) * scale.pxPerDay;
}

/**
 * A bar spans start through finish **inclusive** — the engine's convention
 * (`spec.md` Conventions) and the screen's. A one-day task is one day wide.
 */
export function barSpan(
  scale: { from: DayIndex; pxPerDay: number },
  startDay: DayIndex,
  finishDay: DayIndex,
  startAt?: Instant,
  finishAt?: Instant,
): { x: number; width: number } {
  if (startAt && finishAt) {
    /**
     * §4.2 — the same rule the SCREEN follows (`render/gantt/timescale.ts`).
     *
     * ⚠⚠ **The screen and the deliverable must not disagree about a bar.** This
     * repo has already shipped one split of exactly that kind — every text run in
     * every exported PDF placed by a double transform, correct on screen — and it
     * was found by rasterising, not by reading.
     *
     * ⚠ Minutes are scaled by MULTIPLYING before dividing, never via a fractional
     * day: `startDay + 480/1440` then × pxPerDay puts 08:00 fractionally short and
     * differently short at every scale.
     *
     * ⚠ The whole-day floor is NOT applied here — it exists so a one-day task is a
     * full day wide, and it would redraw the full-day bar this removes.
     */
    const offset = (minute: number) => (minute * scale.pxPerDay) / MINUTES_PER_DAY;
    const x = xOfDay(scale, startDay) + offset(startAt.minute);
    // ⚠ `finishAt` is the last minute WORKED; the bar runs to the end of it.
    const end = xOfDay(scale, finishDay) + offset(finishAt.minute + 1);
    return { x, width: Math.max(1, end - x) };
  }
  const x = xOfDay(scale, startDay);
  return { x, width: Math.max(scale.pxPerDay, (finishDay - startDay + 1) * scale.pxPerDay) };
}
