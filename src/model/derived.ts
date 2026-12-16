/**
 * How an engine-owned column DISPLAYS — `plan.md` A5, `spec.md` §5.2.
 *
 * ⚠ **This existed twice before it existed once.** `render/grid/Grid.tsx` and
 * `output/plot.ts` each carried the same switch over the same system columns,
 * and §3.7's row detail panel was about to make it three. Two copies of "what
 * does the Critical column show" is two chances for the screen and the page to
 * answer differently — the failure this product keeps finding, most recently
 * when the plotter and the Gantt built their value readers without the baseline
 * and a variance-keyed rule matched in the grid and nowhere else.
 *
 * ⚠ Derived values are never read from `row.cells` (A5): they live in the
 * schedule result and are recomputed, never stored and never replicated.
 */

import { BASELINE_COLUMNS, baselineCellValue, type Baseline } from "./baseline";
import type { TaskResult } from "../engine/schedule/types";
import { formatDate, formatStoredDuration, resolveDateFormat, type DateFormat, type DurationDisplay } from "./displayFormat";

/**
 * §4.8's summary Duration and §4.11's hammock Duration — *"working days between,
 * on the row's calendar"* — or `null` when this row's Duration cell is authored.
 *
 * ⚠⚠ **Duration is an AUTHORED column on a task and a DERIVED one on a
 * summary or hammock**, so it cannot join `isDerivedColumn`'s list: that is keyed on the
 * column alone and would make every task's duration read-only. The row decides,
 * and `result.spanDays` is present exactly when the engine says the row is a
 * summary or hammock. Found 2026-09-28: every phase of an imported programme showed the
 * `1d` its import had left in the cell.
 */
export function summaryDurationText(
  col: { system?: string | null },
  result: TaskResult | undefined,
  style?: DurationDisplay,
): string | null {
  if (col.system !== "duration" || result?.spanDays === undefined) return null;
  const clean = Math.round(result.spanDays * 1000) / 1000;
  return formatStoredDuration(`${clean}d`, style);
}

/**
 * The display text for an engine-owned column, or `null` when the column is not
 * one — the caller then reads the authored cell.
 *
 * ⚠ `null` is also what an UNBASELINED variance returns, and that is the same
 * answer on purpose: both render blank. "An unbaselined row is not zero
 * variance" — zero means on plan, blank means we never said.
 */
function roundMoney(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function derivedCellText(
  col: { system?: string | null; options?: Record<string, unknown> },
  result: TaskResult | undefined,
  rowId: string,
  baseline: Baseline | undefined,
  /**
   * §8.2's computed total for this row, from `engine/cost.ts`.
   *
   * ⚠ Optional so the three callers can be wired one at a time — but ⚠⚠ **all
   * three must pass it**, or the grid, §3.7's detail panel and §12's page
   * disagree about what a row costs. That is the exact failure this module's
   * header was written about, and a cost is the worst field to have two answers
   * for.
   *
   * ⚠ `undefined` renders blank, and `undefined` is not `0`. An uncosted row has
   * no cost, and a confident £0 on a programme nobody has priced is §5.1's
   * blank-is-not-zero rule applied to money.
   */
  cost?: number | null,
  dateFormat?: DateFormat,
): string | null {
  const effectiveDateFmt = resolveDateFormat(col, dateFormat ?? "iso");
  if (col.system && (BASELINE_COLUMNS as readonly string[]).includes(col.system)) {
    // ⚠ `cost` is passed through for §8.4's Cost variance, which needs BOTH the
    // baseline figure and the current one — and renders blank without either.
    const v = baselineCellValue(col.system, rowId, result, baseline, cost);
    if (v === null) return null;
    if (typeof v === "number") {
      const n = col.system === "baselineCost" || col.system === "costVariance" ? roundMoney(v) : v;
      // Positive is late, and a signed number is how a variance is read: "+4" is
      // four days late, and a bare "4" makes the reader look for a legend.
      return n > 0 ? `+${n}` : String(n);
    }
    return formatDate(v, effectiveDateFmt);
  }
  /**
   * ⚠ Checked BEFORE the `!result` guard below, because a cost does not need a
   * schedule result: §8.1 lets a project cost-load rows with fixed amounts and no
   * resources, and a fixed cost is real on a row the engine never scheduled.
   */
  if (col.system === "cost") {
    return cost === null || cost === undefined ? null : String(roundMoney(cost));
  }
  if (!result || !col.system) return null;
  // ⚠ Before the switch: `duration` is not an engine column, except on a summary.
  const span = summaryDurationText(col, result);
  if (span !== null) return span;
  switch (col.system) {
    case "start":
      return formatDate(result.start, effectiveDateFmt);
    case "finish":
      return formatDate(result.finish, effectiveDateFmt);
    // ⚠⚠ BLANK on a finished row — `null` from the engine, which `String()`
    // would have printed as the word "null". Ruled 2026-10-02 (blank,
    // as the established schedulers show it); it read `0`. Every surface that shows the cell — grid, row
    // detail, CSV, XLSX, print/PDF, search — reads it through here.
    case "totalFloat":
      return result.totalFloat === null ? null : String(result.totalFloat);
    /**
     * ⚠ Added with the column (§2.3). `formatting.ts` had been reading
     * `res.freeFloat` for conditional rules since before a column existed, so a
     * rule could colour a row by free float while no cell could show it — the
     * display half is what was missing, not the value.
     */
    case "freeFloat":
      return result.freeFloat === null ? null : String(result.freeFloat);
    case "critical":
      return result.critical ? "●" : "";
    case "percentCompleteDuration":
      return `${result.percentCompleteDuration}%`;
    default:
      return null;
  }
}
