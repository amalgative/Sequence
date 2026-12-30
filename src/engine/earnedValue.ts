/**
 * §8.5's earned value, computed at the data date.
 *
 * > §8.5: *"Computed at the data date, on **% Complete (Physical)** (§4.7) …
 * > PV (BCWS), EV (BCWP), AC (ACWP), CV, SV, **CPI**, **SPI**, EAC (with
 * > selectable formula …), ETC, VAC, TCPI. The formula in use is named on every
 * > report that carries an EAC. An unlabelled EAC is a number three people will
 * > compute three ways."*
 *
 * ⚠ Pure and clock-free (A3). The data date comes in; `Date.now()` never does —
 * §4.7 makes the data date the schedule's "now" and substituting the wall clock
 * would report a programme against a date nobody set.
 *
 * ## ⚠⚠ EV is on PHYSICAL percent, and there is no fallback
 *
 * §4.7 gives three progress measures their own columns and their own consumers:
 * Duration drives the forecast, **Physical drives earned value**, Units drives
 * cost actuals. §0.1 names conflating them as the ambiguity removed from the established
 * CPM schedulers.
 *
 * So a row with no Physical percent yields **no EV** — it does not quietly fall
 * back to the duration percentage, which is the one measure that always exists
 * and is therefore the tempting substitute. A CPI computed from duration
 * progress is a number that looks exactly like a CPI and is not one.
 *
 * ## ⚠⚠ Everything that cannot be computed is `null` WITH A REASON
 *
 * Eleven metrics over four inputs, any of which may be absent, gives a great many
 * ways to produce a plausible zero. Each result therefore carries `missing`, and
 * a caller printing an EV report is expected to show it — invariant 8's "no
 * silent truncation" applied to arithmetic rather than to a list.
 */

import { activeBaseline } from "../model/baseline";
import type { EacFormula } from "../model/costSettings";
import { toDayIndex } from "../model/dates";
import { percentToEngine } from "../model/percentScale";


/** How each formula reads, for the label §8.5 requires on every report. */
export const EAC_FORMULA_LABELS: Record<EacFormula, string> = {
  cpi: "BAC ÷ CPI — assumes the cost performance so far continues",
  spiCpi: "AC + (BAC − EV) ÷ (CPI × SPI) — assumes both cost and schedule performance continue",
  remainingAtBudget: "AC + (BAC − EV) — assumes the remaining work runs to budget",
};

/**
 * The same three, short enough for a picker's trigger.
 *
 * ⚠ Kept as its own map rather than derived by splitting `EAC_FORMULA_LABELS`
 * on the dash: the long label is prose §8.5 requires printed beside the number,
 * and prose gets reworded. A control's text would then change with it, silently.
 */
export const EAC_FORMULA_NAMES: Record<EacFormula, string> = {
  cpi: "BAC ÷ CPI",
  spiCpi: "AC + (BAC − EV) ÷ (CPI × SPI)",
  remainingAtBudget: "AC + (BAC − EV)",
};

export interface EarnedValue {
  rowId: string;
  /** Budget at completion — the baseline cost. */
  bac: number | null;
  /** Planned value (BCWS) — the baseline cost due by the data date. */
  pv: number | null;
  /** Earned value (BCWP) — BAC × physical percent. */
  ev: number | null;
  /** Actual cost (ACWP) — incurred to the data date. */
  ac: number | null;
  cv: number | null;
  sv: number | null;
  cpi: number | null;
  spi: number | null;
  eac: number | null;
  etc: number | null;
  vac: number | null;
  tcpi: number | null;
  /**
   * ⚠⚠ **Always present, even when `eac` is null.** §8.5: "The formula in use is
   * named on every report that carries an EAC." Carrying it on the result rather
   * than leaving the caller to remember is what makes that hard to get wrong.
   */
  formula: EacFormula;
  /**
   * Why a metric above is null, in words. Empty when everything computed.
   */
  missing: string[];
}

export interface EarnedValueInput {
  rowId: string;
  /** §4.7's "now". */
  dataDate: string;
  /** The row as the baseline captured it — `null` cost means uncosted (§5.1). */
  baselineRow?: { start: string; finish: string; cost: number | null };
  /** §4.7's % Complete (Physical), 0–100. Absent means no EV. */
  physicalPercent?: number | null;
  /** §8.4's Actual, incurred to the data date. */
  actualCost?: number | null;
  formula?: EacFormula;
}

/**
 * The share of a baseline's cost planned to be complete by `dataDate`.
 *
 * ⚠ Prorated across the baseline's own span, which is §8.2's default accrual.
 * A fixed cost set to accrue at start or finish would front- or back-load this,
 * and that refinement waits until §8.4's Budget column distinguishes the two —
 * stated rather than silently approximated.
 *
 * ⚠ Calendar-proportional. The baseline stores working days too, so a
 * working-day curve is possible later; the difference is a few percent mid-span
 * and zero at both ends, which is where PV is actually read.
 */
export function plannedValue(
  baselineRow: { start: string; finish: string; cost: number | null },
  dataDate: string,
): number | null {
  if (baselineRow.cost === null) return null;
  const start = toDayIndex(baselineRow.start);
  const finish = toDayIndex(baselineRow.finish);
  const now = toDayIndex(dataDate);
  if (now < start) return 0;
  if (now >= finish) return baselineRow.cost;
  const span = finish - start + 1;
  // +1 because the span is inclusive: on the start date one day is planned.
  return baselineRow.cost * ((now - start + 1) / span);
}

/**
 * §8.5's eleven metrics for one row.
 *
 * ⚠ Every division guards its denominator. A CPI of `Infinity` from a zero
 * actual cost is not "infinitely efficient", it is "nothing has been spent", and
 * printing the first is how a dashboard ends up celebrating an unstarted job.
 */
export function earnedValue(input: EarnedValueInput): EarnedValue {
  const formula = input.formula ?? "cpi";
  const missing: string[] = [];

  const bac = input.baselineRow?.cost ?? null;
  if (!input.baselineRow) missing.push("This row is not in the baseline, so it has no budget.");
  else if (bac === null) missing.push("The baseline captured no cost for this row, so there is no budget to measure against.");

  const pv = input.baselineRow ? plannedValue(input.baselineRow, input.dataDate) : null;

  /**
   * ⚠⚠ **PHYSICAL only.** See the header — falling back to the duration
   * percentage would produce a CPI that looks exactly like a CPI and is not one.
   */
  const physical = input.physicalPercent ?? null;
  if (physical === null) {
    missing.push(
      "No % Complete (Physical) on this row, so nothing is earned yet — earned value is measured on Physical, never Duration.",
    );
  }
  const ev = bac !== null && physical !== null ? bac * (physical / 100) : null;

  const ac = input.actualCost ?? null;
  if (ac === null) missing.push("No actual cost recorded, so cost performance cannot be measured.");

  const cv = ev !== null && ac !== null ? ev - ac : null;
  const sv = ev !== null && pv !== null ? ev - pv : null;

  // ⚠ A zero denominator is not a ratio. Nothing spent is not infinite
  // efficiency, and nothing planned is not infinite schedule performance.
  const cpi = ev !== null && ac !== null && ac !== 0 ? ev / ac : null;
  const spi = ev !== null && pv !== null && pv !== 0 ? ev / pv : null;

  let eac: number | null = null;
  if (bac !== null && ev !== null) {
    if (formula === "remainingAtBudget") {
      eac = ac !== null ? ac + (bac - ev) : null;
    } else if (formula === "cpi") {
      eac = cpi !== null && cpi !== 0 ? bac / cpi : null;
    } else {
      const factor = cpi !== null && spi !== null ? cpi * spi : null;
      eac = ac !== null && factor !== null && factor !== 0 ? ac + (bac - ev) / factor : null;
    }
  }

  const etc = eac !== null && ac !== null ? eac - ac : null;
  const vac = bac !== null && eac !== null ? bac - eac : null;
  /**
   * TCPI — the efficiency the remaining work must run at to finish on budget.
   *
   * ⚠ `BAC − AC` of zero means the budget is exactly spent: there is no money
   * left, so no efficiency finishes the job and the answer is not a number.
   */
  const tcpi = bac !== null && ev !== null && ac !== null && bac - ac !== 0 ? (bac - ev) / (bac - ac) : null;

  return { rowId: input.rowId, bac, pv, ev, ac, cv, sv, cpi, spi, eac, etc, vac, tcpi, formula, missing };
}

/**
 * §8.5's "available per row, per summary … and per project" — the totals.
 *
 * ⚠⚠ **Summed, then divided — never an average of the ratios.** The mean of
 * per-row CPIs weights a £500 row equally with a £2m one, which is §4.8's
 * unweighted-average mistake wearing a different hat. Summing the money first
 * makes the weighting automatic and correct.
 *
 * ⚠ Rows contributing nothing to a total are counted in `excluded`, so a report
 * can say what it covered rather than implying the whole programme.
 */
export function rollUpEarnedValue(
  rows: EarnedValue[],
  formula: EacFormula = "cpi",
  dataDateRowId = "__project",
): EarnedValue {
  const sum = (pick: (e: EarnedValue) => number | null): number | null => {
    const vals = rows.map(pick).filter((v): v is number => v !== null);
    return vals.length === 0 ? null : vals.reduce((a, b) => a + b, 0);
  };

  const bac = sum((e) => e.bac);
  const pv = sum((e) => e.pv);
  const ev = sum((e) => e.ev);
  const ac = sum((e) => e.ac);
  const excluded = rows.filter((e) => e.bac === null || e.ev === null).length;

  const rolled = earnedValue({
    rowId: dataDateRowId,
    // ⚠ The date is irrelevant here: PV is summed from the rows, which already
    // resolved it. A second date would be a second opinion about "now".
    dataDate: "1970-01-01",
    baselineRow: bac === null ? undefined : { start: "1970-01-01", finish: "1970-01-01", cost: bac },
    physicalPercent: bac !== null && bac !== 0 && ev !== null ? (ev / bac) * 100 : null,
    actualCost: ac,
    formula,
  });

  return {
    ...rolled,
    // ⚠ PV comes from the rows, not from `rolled` — the synthetic single-day
    // baseline above would report the whole budget as planned.
    pv,
    sv: ev !== null && pv !== null ? ev - pv : null,
    spi: ev !== null && pv !== null && pv !== 0 ? ev / pv : null,
    missing:
      excluded > 0
        ? [`${excluded} of ${rows.length} rows have no budget or nothing earned, and are not in these totals.`]
        : [],
  };
}

/**
 * §8.5 for one row of a sheet — the one call every surface makes.
 *
 * ⚠ Same shape and the same reason as `costOfFor`: three surfaces assembling
 * "which column is the physical percent" for themselves is how the plotter and
 * the grid came to disagree about a baseline.
 *
 * ⚠⚠ **Always returns a result, never `null`.** A programme with no data date or
 * no primary baseline still has an answer — "here is why this cannot be
 * measured" — and a caller handed `null` can only render a blank box. `missing`
 * carries the reason, which is what §8.5's reports have to print.
 */
export function earnedValueFor(
  sheet: {
    costingEnabled?: boolean;
    columns: { id: string; system?: string | null }[];
    rows: { id: string; cells: Record<string, unknown> }[];
    schedule?: { dataDate?: string | null; primaryBaselineId?: string | null };
    baselines?: { id: string; rows: Record<string, { start: string; finish: string; cost: number | null }> }[];
  },
  rowId: string,
  formula: EacFormula = "cpi",
): EarnedValue {
  const blocked = (reason: string): EarnedValue => ({
    rowId, bac: null, pv: null, ev: null, ac: null, cv: null, sv: null,
    cpi: null, spi: null, eac: null, etc: null, vac: null, tcpi: null,
    formula, missing: [reason],
  });

  if (!sheet.costingEnabled) return blocked("Costing is not enabled on this project.");
  const dataDate = sheet.schedule?.dataDate ?? null;
  // ⚠ §8.5 computes AT THE DATA DATE. Without one there is no "now" to measure
  // against, and substituting the wall clock would report a programme against a
  // date nobody set — §4.7's rule, and the one §5.3's alerts follow too.
  if (!dataDate) return blocked("No data date set, so there is no point in time to measure against.");

  const baseline = activeBaseline(sheet);
  const num = (system: string): number | null => {
    const col = sheet.columns.find((c) => c.system === system);
    if (!col) return null;
    const raw = sheet.rows.find((r) => String(r.id) === rowId)?.cells[col.id];
    if (raw === null || raw === undefined || raw === "") return null;
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) ? n : null;
  };

  return earnedValue({
    rowId,
    dataDate,
    baselineRow: baseline?.rows[rowId],
    // ⚠⚠ THROUGH `percentToEngine`. The cell is the grid's 0–1 (100% is stored as 1) and
    // `earnedValue` takes 0–100; reading the cell raw earned a hundredth of the value — every EV,
    // CPI and S-curve earned point for a typed % Physical. The tests seeded `30`, which is the
    // engine's scale, not what the grid writes, so none of them saw it.
    physicalPercent: percentToEngine(num("percentCompletePhysical")) ?? null,
    actualCost: num("actualCost"),
    formula,
  });
}

/**
 * The rows that carry money: the ones with no children, in sheet order.
 *
 * ⚠⚠ **Only leaves.** A summary's cost IS its children's, so a total over both
 * counts every pound twice — and a doubled S-curve is still an S, so nothing
 * about its shape gives it away. Decided from `parentId` rather than from the
 * schedule result's `role`, so a sheet with no schedule result still gets the
 * right set, and a baseline row for a task that has SINCE been decomposed is
 * not counted on top of its children. (`schedule()` decides `role: "summary"`
 * from the same children, so the two agree whenever both exist.)
 */
export function leafRowIds(sheet: { rows: { id: string; parentId?: string | null }[] }): string[] {
  const parents = new Set(
    sheet.rows.map((r) => r.parentId).filter((p): p is string => !!p).map(String),
  );
  return sheet.rows.map((r) => String(r.id)).filter((id) => !parents.has(id));
}

/** §8.5 for the whole programme: per row, rolled up, and the formula named. */
export interface ProjectEarnedValue {
  formula: EacFormula;
  /** §8.5: "the formula in use is named on every report that carries an EAC". */
  formulaLabel: string;
  project: EarnedValue;
  rows: EarnedValue[];
}

/**
 * ⛔ **THE one reader of the programme's earned value.** `cost.earnedValue`, the
 * S-curve's earned and actual points and the dashboard's cost widgets all call
 * this, so the figure an agent reads, the point on the chart and the number on
 * the tile are one computation — never three that agree until one of them is
 * edited. Rows are `leafRowIds`'s, each through `earnedValueFor`, summed by
 * `rollUpEarnedValue`.
 */
export function projectEarnedValue(
  sheet: Parameters<typeof earnedValueFor>[0] & { rows: { id: string; parentId?: string | null; cells: Record<string, unknown> }[] },
  formula: EacFormula = "cpi",
): ProjectEarnedValue {
  const leaves = leafRowIds(sheet);
  if (!sheet.costingEnabled || !sheet.schedule?.dataDate) {
    const rows = leaves.map((id) => earnedValueFor(sheet, id, formula));
    return { formula, formulaLabel: EAC_FORMULA_LABELS[formula], project: rollUpEarnedValue(rows, formula), rows };
  }

  const dataDate = sheet.schedule.dataDate;
  const baseline = activeBaseline(sheet);
  const physCol = sheet.columns.find((c) => c.system === "percentCompletePhysical");
  const actualCol = sheet.columns.find((c) => c.system === "actualCost");
  const rowsById = new Map<string, (typeof sheet.rows)[number]>();
  for (const r of sheet.rows) rowsById.set(String(r.id), r);

  const readNum = (row: (typeof sheet.rows)[number] | undefined, colId: string | undefined): number | null => {
    if (!row || !colId) return null;
    const raw = row.cells[colId];
    if (raw === null || raw === undefined || raw === "") return null;
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) ? n : null;
  };

  const rows = leaves.map((id) => {
    const row = rowsById.get(id);
    return earnedValue({
      rowId: id,
      dataDate,
      baselineRow: baseline?.rows[id],
      physicalPercent: percentToEngine(readNum(row, physCol?.id)) ?? null,
      actualCost: readNum(row, actualCol?.id),
      formula,
    });
  });
  return { formula, formulaLabel: EAC_FORMULA_LABELS[formula], project: rollUpEarnedValue(rows, formula), rows };
}
