/**
 * Fill series — `spec.md` §3.2, ROADMAP 2.4.
 *
 * "**Fill handle** drags in all four directions. Dragging a date series
 * increments by working days by default, calendar days with `Alt` held.
 * Double-clicking the handle fills down to the extent of the adjacent column."
 *
 * Pure: cells in, cells out. The one thing it needs from the outside is whether
 * a given day is a working day, and that arrives as a predicate rather than a
 * calendar object — invariant 1 keeps the engine away from the UI, and this
 * module is the other side of that seam.
 *
 * ## What a fill means, and why "copy" is the fallback rather than the rule
 *
 * The desktop and online spreadsheets both infer: one number copies, two numbers establish a step,
 * a date steps by a day, `Zone 1` becomes `Zone 2`. A fill handle that only ever
 * repeats the source is not a fill handle — it is a slow copy-paste, and the
 * first date column someone drags will tell them the feature is broken.
 *
 * So the rule is: detect a series from the source cells if one is there, and
 * fall back to repeating them cyclically if not. Repeating CYCLICALLY, not
 * repeating the last value — dragging a two-cell A/B pattern down six rows is
 * how people stripe a column, and it is what both reference products do.
 */

import type { CellValue, Column } from "./index";
import { fromDayIndex, toDayIndex } from "./dates";

/** Whether a day index is a working day. Supplied by the caller (invariant 1). */
export type IsWorkingDay = (day: number) => boolean;

export interface FillOptions {
  /**
   * §3.2 — "increments by working days by default, calendar days with `Alt`".
   *
   * ⚠ The default is the *unusual* one. Every other product steps a date by
   * calendar days; Sequence steps by working days because a programme's dates are
   * working dates, and a filled column that lands tasks on Sundays is wrong in a
   * way the user has to notice and undo by hand.
   */
  calendarDays?: boolean;
  isWorkingDay?: IsWorkingDay;
}

export type SeriesKind = "repeat" | "number" | "date" | "textNumber";

export interface Series {
  kind: SeriesKind;
  /** Step per position. Meaningless for `repeat`. */
  step: number;
}

const TRAILING_NUMBER = /^(.*?)(\d+)$/;

/** Read a cell as a number if it honestly is one. `""` and `null` are not 0. */
function asNumber(v: CellValue): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function asDateDay(v: CellValue): number | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  try {
    return toDayIndex(v);
  } catch {
    return null;
  }
}

/**
 * What series the source cells describe.
 *
 * ⚠ **One cell never establishes a step for numbers.** The spreadsheets' behaviour, and
 * the right one: dragging a single `5` down produces five 5s, not 5/6/7/8. A
 * lone number is far more often a quantity being applied to a range than the
 * start of a count, and guessing wrong silently corrupts a column of data.
 * Dates are the exception — a single date IS a series, because §3.2 says so and
 * because nobody drags a date meaning "the same date twelve times".
 */
export function detectSeries(source: CellValue[], column?: Column): Series {
  const clean = source.filter((v) => v !== null && v !== undefined && v !== "");
  if (clean.length === 0) return { kind: "repeat", step: 0 };

  // Dates first: a single date is a series (see above).
  const days = source.map(asDateDay);
  if (days.every((d) => d !== null)) {
    if (days.length === 1) return { kind: "date", step: 1 };
    const step = days[1]! - days[0]!;
    // An even step across every pair, or it is not a series.
    const even = days.every((d, i) => i === 0 || d! - days[i - 1]! === step);
    return even && step !== 0 ? { kind: "date", step } : { kind: "date", step: 1 };
  }

  // ⚠ Checkboxes and dropdowns are never a series — `true, false` is not a step
  // of −1, and "In progress" following "Not started" is a guess about workflow
  // that this module has no business making.
  if (column && (column.type === "checkbox" || column.type === "dropdown")) {
    return { kind: "repeat", step: 0 };
  }

  const numbers = source.map(asNumber);
  if (numbers.every((n) => n !== null) && numbers.length >= 2) {
    const step = numbers[1]! - numbers[0]!;
    const even = numbers.every((n, i) => i === 0 || n! - numbers[i - 1]! === step);
    if (even && step !== 0) return { kind: "number", step };
  }

  // `Zone 1` → `Zone 2`. Only when every source shares the same prefix, so
  // `Zone 1, Level 2` stays a repeating pattern rather than becoming Zone 3.
  const parts = source.map((v) => (typeof v === "string" ? TRAILING_NUMBER.exec(v) : null));
  if (parts.every((m) => m !== null) && parts.every((m) => m![1] === parts[0]![1])) {
    if (parts.length === 1) return { kind: "repeat", step: 0 };
    const step = Number(parts[1]![2]) - Number(parts[0]![2]);
    const even = parts.every(
      (m, i) => i === 0 || Number(m![2]) - Number(parts[i - 1]![2]) === step,
    );
    if (even && step !== 0) return { kind: "textNumber", step };
  }

  return { kind: "repeat", step: 0 };
}

/** Step a date by `n` working days, skipping non-working ones. */
function addWorkingDays(day: number, n: number, isWorking: IsWorkingDay): number {
  if (n === 0) return day;
  const dir = n > 0 ? 1 : -1;
  let remaining = Math.abs(n);
  let d = day;
  // Bounded so a calendar with no working days at all cannot hang the UI — a
  // seven-day non-working week is a legal (if useless) calendar, and an
  // unbounded loop here would freeze the app rather than produce a bad date.
  let guard = 0;
  while (remaining > 0 && guard++ < 100_000) {
    d += dir;
    if (isWorking(d)) remaining--;
  }
  return d;
}

/**
 * The values a fill produces.
 *
 * `source` is the cells being dragged FROM, in the drag's own direction, and
 * `count` is how many new cells to produce. Filling backwards (up or left) is
 * the same operation with a reversed source and a negated step — the caller
 * reverses, so this stays one code path rather than two that can disagree.
 */
export function fillValues(
  source: CellValue[],
  count: number,
  opts: FillOptions = {},
  column?: Column,
): CellValue[] {
  if (count <= 0 || source.length === 0) return [];
  const series = detectSeries(source, column);
  const out: CellValue[] = [];

  if (series.kind === "repeat") {
    // Cyclic, not last-value — see the module note. `source.length` is never 0
    // here, so the modulo is safe.
    for (let i = 0; i < count; i++) out.push(source[i % source.length] ?? null);
    return out;
  }

  if (series.kind === "date") {
    const last = asDateDay(source[source.length - 1])!;
    const isWorking = opts.isWorkingDay;
    for (let i = 1; i <= count; i++) {
      const delta = series.step * i;
      const day =
        opts.calendarDays || !isWorking ? last + delta : addWorkingDays(last, delta, isWorking);
      out.push(fromDayIndex(day));
    }
    return out;
  }

  if (series.kind === "number") {
    const last = asNumber(source[source.length - 1])!;
    for (let i = 1; i <= count; i++) out.push(last + series.step * i);
    return out;
  }

  // textNumber
  const m = TRAILING_NUMBER.exec(String(source[source.length - 1]))!;
  const prefix = m[1];
  const lastNum = Number(m[2]);
  // Keep the source's zero-padding: `Zone 01` should not become `Zone 2`.
  const width = m[2].length;
  const pad = m[2].startsWith("0") ? width : 0;
  for (let i = 1; i <= count; i++) {
    const n = lastNum + series.step * i;
    out.push(`${prefix}${pad ? String(Math.abs(n)).padStart(pad, "0") : String(n)}`);
  }
  return out;
}

/**
 * How far a double-click on the handle should fill — §3.2's "fills down to the
 * extent of the adjacent column".
 *
 * ⚠ **Adjacent means the column to the LEFT, then the right.** That is the
 * spreadsheets' rule and it matters: the left neighbour is usually the name or WBS
 * column that defines how far the table goes, while the right neighbour may be
 * an empty column that would stop the fill at zero.
 *
 * Returns the number of rows to fill below `fromIndex`, which is 0 when there is
 * no neighbour with any content — a double-click that would fill nothing must
 * do nothing rather than fill to the bottom of a 20,000-row sheet.
 */
export function fillDownExtent(
  columnValues: { left: CellValue[]; right: CellValue[] },
  fromIndex: number,
): number {
  const has = (v: CellValue) => v !== null && v !== undefined && v !== "";
  for (const side of [columnValues.left, columnValues.right]) {
    if (side.length === 0) continue;
    let end = fromIndex;
    while (end + 1 < side.length && has(side[end + 1])) end++;
    if (end > fromIndex) return end - fromIndex;
  }
  return 0;
}
