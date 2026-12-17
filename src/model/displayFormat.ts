/**
 * §18.2.1's **Grid ▸ Dates and units** — how a stored value is SHOWN.
 *
 * > §18.2.1: *"Dates and units — Date display format, first day of the week,
 * > duration display (`d` / `ed`, §4.2), number and currency format"*, scoped
 * > *"Workspace standard, user override for their own screen only"*.
 *
 * ⚠⚠ **STORAGE IS UNTOUCHED AND DELIBERATELY SO.** A date cell holds the ISO
 * string `toDayIndex`/`fromDayIndex` speak, a duration cell holds `coerce`'s
 * canonical `"5d"` / `"7ed"`, a number holds a number. **Only the rendering
 * changes.** The alternative — storing
 * what the user chose to see — is the defect `settingsTree.ts` records for quiet
 * hours in another costume: the storage format becoming the interface, after
 * which every reader has to know a preference to read a file.
 *
 * ⚠ Pure and INJECTED, never reading a store. `model/` may not import `state/`,
 * and the precedent is `engine/allocation.ts` taking its working-day predicate
 * and `engine/schedule/quality.ts` taking its thresholds. The resolved format
 * arrives as an argument or the default applies.
 *
 * ⚠⚠ **THE DEFAULT IS TODAY'S BEHAVIOUR, WITH ONE STATED EXCEPTION.** `iso`,
 * `short` and Monday are exactly what the product did before this existed, so
 * nobody's screen moves on upgrade. **`numberGrouping` is the exception**: a
 * `currency` column already grouped, because `toLocaleString` groups by default,
 * while a `number` column did not — it was `String(value)`. One default cannot
 * preserve both, so it preserves currency and **a number column begins grouping
 * thousands**, which is the reading that matches the currency column beside it.
 * A budget of `1000000` is worse than `1,000,000` and nobody chose the first.
 */

import { dayOfWeek, type DayIndex } from "./dates";
import type { Duration } from "./duration";
import { isEnglishTag, shortMonths } from "./locales";

/** ⚠ The value is what is STORED; the label is what a person picks. */
export const DATE_FORMATS = ["iso", "dmy", "mdy", "medium"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

export const DATE_FORMAT_CHOICES: readonly { value: DateFormat; label: string }[] = [
  { value: "iso", label: "YYYY-MM-DD (2026-01-05)" },
  { value: "mdy", label: "MM/DD/YYYY (01/05/2026)" },
  { value: "dmy", label: "DD/MM/YYYY (05/01/2026)" },
  { value: "medium", label: "D Mon YYYY (5 Jan 2026)" },
];

export function columnDateFormat(col?: { options?: Record<string, unknown> }): DateFormat | null {
  const raw = col?.options?.dateFormat;
  return typeof raw === "string" && (DATE_FORMATS as readonly string[]).includes(raw)
    ? (raw as DateFormat)
    : null;
}

export function resolveDateFormat(
  col?: { options?: Record<string, unknown> },
  globalFormat: DateFormat = "iso",
): DateFormat {
  return columnDateFormat(col) ?? globalFormat;
}

export const DURATION_DISPLAYS = ["short", "long"] as const;
export type DurationDisplay = (typeof DURATION_DISPLAYS)[number];

/**
 * ⚠ Two options rather than seven. §18.2.1 says "first day of the week", and the
 * only two a construction programme is ever set to are Monday (ISO, and every
 * calendar this product ships) and Sunday (North America). Offering Wednesday
 * would be a control nobody uses standing next to one everybody does.
 */
export const WEEK_STARTS = ["monday", "sunday"] as const;
export type WeekStart = (typeof WEEK_STARTS)[number];

export interface DisplayFormat {
  dateFormat: DateFormat;
  firstDayOfWeek: WeekStart;
  durationDisplay: DurationDisplay;
  numberGrouping: boolean;
  /** Optional BCP-47 locale tag for rendering localized months and numbers. */
  locale?: string;
}

export const DEFAULT_DISPLAY_FORMAT: DisplayFormat = {
  dateFormat: "iso",
  firstDayOfWeek: "monday",
  durationDisplay: "short",
  numberGrouping: true,
};

const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

/**
 * Render a stored ISO date for display.
 *
 * ⚠ **Anything that is not a well-formed ISO date is returned UNCHANGED.** A
 * date cell can legitimately hold text a user typed that has not been coerced
 * yet, and rewriting it into a shape it does not have would lose what they
 * wrote. Returning it verbatim is what `formatCell`'s `default` branch did
 * before this existed, so the fallback is not new behaviour.
 */
export function formatDate(iso: string, format: DateFormat = "iso", bcp47 = "en-US"): string {
  const m = /^(-?\d{4,})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const [, y, mo, d] = m;
  switch (format) {
    case "iso":
      return iso;
    case "dmy":
      return `${d}/${mo}/${y}`;
    case "mdy":
      return `${mo}/${d}/${y}`;
    case "medium": {
      const months = isEnglishTag(bcp47) ? MONTHS_SHORT : shortMonths(bcp47);
      const name = months[Number(mo) - 1];
      // ⚠ A month outside 1–12 cannot be named, so the ISO form stands rather
      // than printing `undefined` beside a real day and year.
      if (!name) return iso;
      return `${Number(d)} ${name} ${y}`;
    }
  }
}

/**
 * Render a duration for display — §4.2's `d` and `ed`.
 *
 * ⚠ `short` is `formatDuration`'s output exactly, so the two cannot drift: the
 * long form is a rendering OF the short one's parts, not a second parser.
 */
export function formatDurationDisplay(d: Duration, style: DurationDisplay = "short"): string {
  if (style === "short") return `${d.days}${d.elapsed ? "ed" : "d"}`;
  const unit = d.elapsed ? "elapsed day" : "day";
  return `${d.days} ${unit}${d.days === 1 ? "" : "s"}`;
}

/**
 * Render a number for display.
 *
 * ⚠ `minimumFractionDigits` is passed through rather than fixed, because a
 * currency column wants two and a plain number wants none — and the caller is
 * the only one that knows which it is holding.
 */
export function formatNumber(
  value: number,
  grouping: boolean,
  minimumFractionDigits = 0,
  bcp47?: string,
): string {
  if (!Number.isFinite(value)) return String(value);
  return numberFormat(grouping, minimumFractionDigits, bcp47).format(value);
}

/**
 * ⚠⚠ **One `Intl.NumberFormat` per option set, kept.** `value.toLocaleString(locale, options)` is
 * DEFINED as `new Intl.NumberFormat(locale, options).format(value)` (ECMA-402), so this is the same
 * text — but building the formatter is the expensive half, and doing it per cell made number
 * formatting the largest single cost of a CSV export (2026-10-02). Two booleans × a handful of
 * fraction counts: the map stays tiny.
 */
const NUMBER_FORMATS = new Map<string, Intl.NumberFormat>();
function numberFormat(grouping: boolean, minimumFractionDigits: number, bcp47?: string): Intl.NumberFormat {
  const key = `${bcp47 ?? ""}|${grouping}|${minimumFractionDigits}`;
  let f = NUMBER_FORMATS.get(key);
  if (!f) {
    f = new Intl.NumberFormat(bcp47 || undefined, {
      useGrouping: grouping,
      minimumFractionDigits,
      // ⚠ Without this, `toLocaleString` caps at three decimals and silently
      // rounds a stored 1.23456 to 1.235 on screen while the file keeps the rest.
      maximumFractionDigits: Math.max(minimumFractionDigits, 3),
    });
    NUMBER_FORMATS.set(key, f);
  }
  return f;
}

/**
 * Render a duration CELL — the canonical `"5d"` / `"7ed"` string `coerce` stores.
 *
 * ⚠⚠ **Takes the stored string rather than a `Duration`, on purpose.** `coerce`
 * deliberately keeps its own duration regex rather than importing
 * `model/duration.ts`, and `coerce.ts`'s header records a real runtime import
 * cycle (`formatting → coerce → dropdownValues → sheet → formatting`) that `tsc`
 * says nothing about and that fails on first import. Handing the parse to this
 * module keeps `coerce` importing one thing instead of two.
 *
 * ⚠ Anything not in the canonical form is returned UNCHANGED, for the same
 * reason `formatDate` does: a cell may hold what somebody typed before it was
 * coerced, and rewriting it would lose it.
 */
export function formatStoredDuration(stored: string, style: DurationDisplay = "short"): string {
  const m = /^(-?\d+(?:\.\d+)?)(ed|d)$/.exec(stored.trim());
  if (!m) return stored;
  return formatDurationDisplay({ days: Number(m[1]), elapsed: m[2] === "ed" }, style);
}

/**
 * The first day of the week `day` falls in.
 *
 * ⚠⚠ **This was hard-coded to ISO Monday inside `render/gantt/timescale.ts`**,
 * as `day - ((dow + 6) % 7)`, with the comment *"ISO: Monday is day 1"*. It is
 * here now because the timescale is not the only thing that needs it and
 * because a week start is a MODEL fact, not a rendering one — the same reason
 * `dates.ts` owns date arithmetic rather than each caller doing its own.
 */
export function startOfWeek(day: DayIndex, firstDay: WeekStart = "monday"): DayIndex {
  const dow = dayOfWeek(day);
  // `dayOfWeek` is 0 = Sunday. Monday-start weeks shift by six so Sunday lands
  // at the END of the week that began six days earlier, which is what ISO says.
  return firstDay === "sunday" ? day - dow : day - ((dow + 6) % 7);
}
