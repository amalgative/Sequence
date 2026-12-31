/**
 * Vector PDF report builders for non-schedule 5D workbooks:
 *   1. AIA G702/G703 Payment Application (Cover Certificate + G703 Continuation + 5D Cost Split)
 *   2. Subcontractor Bid-Leveling & Award Recommendation
 *   3. 2D Cross-Tab Pivot Matrix
 *
 * Uses `tablePages` (`./packPages`) -> `pagesToPdf` (`./pdf`) for full-vector PDF output.
 */

import type { Sheet } from "../model";
import type { PackPageSize } from "../model/pack";
import { evaluateSheet, formulaValue, summaryFormulaValue } from "../engine/formula/evaluate";
import { isFormula } from "../engine/formula/parse";
import type { BidLevelingAnalysis } from "../engine/bidLeveling";
import type { BimReconciliationAnalysis } from "../engine/bimReconciliation";
import type { PivotMatrixResult } from "../engine/pivotMatrix";
import type { SummaryScenarioComparison } from "../engine/summaryScenarios";
import type { MeasureText, PlottedPage } from "./draw";
import { tablePages, type PackTable } from "./packPages";

function fmtMoney(v: number): string {
  const abs = Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return v < 0 ? `-$${abs}` : `$${abs}`;
}

function fmtNum(v: number): string {
  return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function readCellNum(sheet: Sheet, evalRes: ReturnType<typeof evaluateSheet>, rowId: string, colName: string): number {
  const col = sheet.columns.find((c) => c.name.trim().toLowerCase() === colName.toLowerCase());
  if (!col) return 0;
  const row = sheet.rows.find((r) => String(r.id) === rowId);
  if (!row) return 0;
  const raw = row.cells[col.id];
  const isF = (typeof raw === "string" && raw.trimStart().startsWith("=")) || Boolean(col.formula);
  const v = isF ? formulaValue(evalRes, row.id, col.id) : raw;
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[$,%\s,]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function readCellStr(sheet: Sheet, rowId: string, colName: string): string {
  const col = sheet.columns.find((c) => c.name.trim().toLowerCase() === colName.toLowerCase());
  if (!col) return "";
  const row = sheet.rows.find((r) => String(r.id) === rowId);
  return row ? String(row.cells[col.id] ?? "").trim() : "";
}

/** Build paginated vector PDF pages for a multi-tab AIA G702/G703 5D Pay Application workbook. */
export function payAppWorkbookToPdfPages(
  sheets: readonly Sheet[],
  opts: {
    family: string;
    measure?: MeasureText;
    size?: PackPageSize;
    accent?: string;
    projectTitle?: string;
  },
): { pages: PlottedPage[] } {
  const g702 = sheets.find((s) => /g702/i.test(s.name)) ?? null;
  const g703 =
    sheets.find((s) => /g703|continuation/i.test(s.name)) ??
    sheets.find((s) => s.columns.some((c) => c.name.trim().toLowerCase() === "scheduled value")) ??
    sheets[0]!;
  const split = sheets.find((s) => /cost\s*split|5d/i.test(s.name) && s.id !== g702?.id && s.id !== g703.id) ?? null;

  const g703Eval = evaluateSheet(g703, sheets);
  const g702Eval = g702 ? evaluateSheet(g702, sheets) : null;
  const splitEval = split ? evaluateSheet(split, sheets) : null;

  const getSummaryStr = (sh: Sheet | null, ev: ReturnType<typeof evaluateSheet> | null, name: string): string => {
    const f = (sh?.summaryFields ?? []).find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
    if (!f) return "";
    const v = isFormula(f.value) && ev ? summaryFormulaValue(ev, f.id) : f.value;
    if (v === null || v === undefined) return "";
    if (typeof v === "number" && f.type === "percent") return `${Math.round(v * 1000) / 10}%`;
    return String(v);
  };

  const appNo = getSummaryStr(g702 ?? g703, g702Eval ?? g703Eval, "Application No") || "1";
  const periodTo = getSummaryStr(g702 ?? g703, g702Eval ?? g703Eval, "Period To") || new Date().toISOString().slice(0, 10);
  const retainagePct = getSummaryStr(g702 ?? g703, g702Eval ?? g703Eval, "Retainage %") || "10%";

  const splitSummaryNote = (() => {
    if (!split || !splitEval) return null;
    const parts = split.rows
      .map((r) => {
        const label = String(r.cells[split.columns[0]!.id] ?? "").trim();
        const amt = readCellNum(split, splitEval, String(r.id), split.columns[1]?.name ?? "Amount");
        return label && label.toUpperCase() !== "TOTAL" ? `${label}: ${fmtMoney(amt)}` : null;
      })
      .filter((x): x is string => Boolean(x));
    return parts.length > 0 ? `5D Cost Split — ${parts.join(" · ")}` : null;
  })();

  const coverRows: { cells: string[]; bold?: boolean }[] = [];
  if (g702 && g702Eval) {
    const labelCol = g702.columns[0]!;
    const amtCol = g702.columns[1] ?? g702.columns[0]!;
    for (const r of g702.rows) {
      const lbl = String(r.cells[labelCol.id] ?? "").trim();
      if (!lbl) continue;
      const amt = readCellNum(g702, g702Eval, String(r.id), amtCol.name);
      const isKeyLine = /current payment due|contract sum to date|original contract/i.test(lbl);
      coverRows.push({ cells: [lbl, fmtMoney(amt)], bold: isKeyLine });
    }
  } else {
    let sched = 0;
    let work = 0;
    let stored = 0;
    let ret = 0;
    for (const r of g703.rows) {
      sched += readCellNum(g703, g703Eval, String(r.id), "Scheduled Value");
      work += readCellNum(g703, g703Eval, String(r.id), "Work Completed");
      stored += readCellNum(g703, g703Eval, String(r.id), "Stored Materials");
      ret += readCellNum(g703, g703Eval, String(r.id), "Retainage");
    }
    coverRows.push(
      { cells: ["1. Original Contract Sum", fmtMoney(sched)], bold: true },
      { cells: ["2. Total Completed & Stored to Date", fmtMoney(work + stored)] },
      { cells: ["3. Total Retainage", fmtMoney(ret)] },
      { cells: ["4. Total Earned Less Retainage", fmtMoney(work + stored - ret)], bold: true },
      { cells: ["5. Balance to Finish (Including Retainage)", fmtMoney(Math.max(0, sched - (work + stored - ret)))] },
    );
  }
  coverRows.push(
    { cells: ["", ""] },
    { cells: ["Contractor Certification: ___________________________", "Date: ______________"] },
    { cells: ["Architect Certificate for Payment: __________________", "Date: ______________"] },
  );

  const coverTable: PackTable = {
    title: `${opts.projectTitle?.trim() || g702?.name || g703.name} — Application #${appNo} (G702 Summary)`,
    notes: [
      `Application No: #${appNo} · Period To: ${periodTo} · Retainage: ${retainagePct}`,
      ...(splitSummaryNote ? [splitSummaryNote] : []),
    ],
    columns: [
      { name: "Application & Certificate for Payment Line", width: 4.8, align: "left" },
      { name: "Amount (USD)", width: 1.8, align: "right" },
    ],
    rows: coverRows,
    empty: "No summary lines recorded.",
  };

  let totSched = 0;
  let totPrev = 0;
  let totThis = 0;
  let totStored = 0;
  let totComp = 0;
  let totBal = 0;
  let totRet = 0;

  const contRows = g703.rows
    .filter((r) => String(r.cells[g703.columns[0]!.id] ?? "").trim().toUpperCase() !== "TOTAL")
    .map((r) => {
      const id = String(r.id);
      const itemNo = readCellStr(g703, id, "Item No.") || "—";
      const csi = readCellStr(g703, id, "CSI Code") || "—";
      const desc = readCellStr(g703, id, "Description of Work") || "(Untitled)";
      const sched = readCellNum(g703, g703Eval, id, "Scheduled Value");
      const prev = readCellNum(g703, g703Eval, id, "Previous Application");
      const thisP = readCellNum(g703, g703Eval, id, "This Period");
      const work = readCellNum(g703, g703Eval, id, "Work Completed") || prev + thisP;
      const stored = readCellNum(g703, g703Eval, id, "Stored Materials");
      const comp = work + stored;
      const pct = sched > 0 ? Math.round((comp / sched) * 1000) / 10 : 0;
      const bal = readCellNum(g703, g703Eval, id, "Balance to Finish");
      const ret = readCellNum(g703, g703Eval, id, "Retainage");
      totSched += sched;
      totPrev += prev;
      totThis += thisP;
      totStored += stored;
      totComp += comp;
      totBal += bal;
      totRet += ret;
      return {
        cells: [itemNo, csi, desc, fmtMoney(sched), fmtMoney(prev), fmtMoney(thisP), fmtMoney(stored), fmtMoney(comp), `${pct}%`, fmtMoney(bal), fmtMoney(ret)],
      };
    });

  const totPct = totSched > 0 ? Math.round((totComp / totSched) * 1000) / 10 : 0;
  contRows.push({
    cells: ["", "", "TOTAL", fmtMoney(totSched), fmtMoney(totPrev), fmtMoney(totThis), fmtMoney(totStored), fmtMoney(totComp), `${totPct}%`, fmtMoney(totBal), fmtMoney(totRet)],
    bold: true,
  } as { cells: string[]; bold?: boolean });

  const contTable: PackTable = {
    title: `${g703.name} — Application #${appNo} Continuation Sheet`,
    notes: [`Period To: ${periodTo} · Retainage: ${retainagePct} · ${contRows.length - 1} line item(s)`],
    columns: [
      { name: "Item", width: 0.55, align: "left" },
      { name: "CSI", width: 0.85, align: "left" },
      { name: "Description of Work", width: 2.2, align: "left" },
      { name: "Scheduled", width: 0.95, align: "right" },
      { name: "Prev App", width: 0.9, align: "right" },
      { name: "This Period", width: 0.9, align: "right" },
      { name: "Stored", width: 0.8, align: "right" },
      { name: "Total Comp", width: 0.95, align: "right" },
      { name: "%", width: 0.55, align: "right" },
      { name: "Balance", width: 0.9, align: "right" },
      { name: "Retainage", width: 0.85, align: "right" },
    ],
    rows: contRows,
    empty: "No continuation rows.",
  };

  const style = {
    size: opts.size ?? "A4 landscape",
    family: opts.family,
    measure: opts.measure,
    accent: opts.accent,
  };
  return {
    pages: [
      ...tablePages({ table: coverTable, style }),
      ...tablePages({ table: contTable, style }),
    ],
  };
}

/** Build paginated vector PDF pages for a Subcontractor Bid-Leveling & Award Recommendation report. */
export function bidLevelingToPdfPages(
  analysis: BidLevelingAnalysis,
  opts: { family: string; measure?: MeasureText; size?: PackPageSize; accent?: string; title?: string },
): { pages: PlottedPage[] } {
  const style = {
    size: opts.size ?? "A4 landscape",
    family: opts.family,
    measure: opts.measure,
    accent: opts.accent,
  };

  const apparentLowName = analysis.bidders.find((b) => b.isApparentLow)?.bidderName ?? "—";
  const summaryTable: PackTable = {
    title: `${opts.title?.trim() || "Subcontractor Bid Leveling"} — Bidder Summary`,
    notes: [
      `Estimator Baseline: ${fmtMoney(analysis.baselineTotal)} · Apparent Low: ${apparentLowName} · Combined Award Total: ${fmtMoney(analysis.combinedAwardTotal)}`,
      `Outlier threshold: +/-${analysis.outlierThresholdPct}%`,
    ],
    columns: [
      { name: "Rank", width: 0.6, align: "right" },
      { name: "Subcontractor", width: 2.2, align: "left" },
      { name: "Raw Quote", width: 1.1, align: "right" },
      { name: "Scope Plugs", width: 1.0, align: "right" },
      { name: "Leveled Total", width: 1.15, align: "right" },
      { name: "Spread %", width: 0.85, align: "right" },
      { name: "Gaps", width: 0.6, align: "right" },
      { name: "Outliers", width: 0.7, align: "right" },
    ],
    rows: analysis.bidders.map((b) => ({
      cells: [
        `#${b.rank}`,
        b.isApparentLow ? `${b.bidderName} (Low)` : b.bidderName,
        fmtMoney(b.rawTotal),
        fmtMoney(b.scopePlugTotal),
        fmtMoney(b.leveledTotal),
        `${b.spreadPct >= 0 ? "+" : ""}${b.spreadPct}%`,
        String(b.scopeGapCount),
        String(b.outlierHighCount + b.outlierLowCount),
      ],
      bold: b.isApparentLow,
    })),
    empty: "No bidders evaluated.",
  };

  const detailTable: PackTable = {
    title: `${opts.title?.trim() || "Subcontractor Bid Leveling"} — Line-by-Line Awards`,
    notes: [`[Plug] = baseline scope-gap plug · [!] = outlier exceeding +/-${analysis.outlierThresholdPct}%`],
    columns: [
      { name: "CSI", width: 0.85, align: "left" },
      { name: "Scope Description", width: 2.2, align: "left" },
      { name: "Baseline", width: 1.0, align: "right" },
      ...analysis.bidders.map((b) => ({ name: b.bidderName, width: 1.1, align: "right" as const })),
      { name: "Selected Winner", width: 1.3, align: "left" },
      { name: "Awarded", width: 1.0, align: "right" },
    ],
    rows: [
      ...analysis.rows.map((r) => ({
        cells: [
          r.csiCode || "—",
          r.description,
          fmtMoney(r.baselineAmount),
          ...r.cells.map((c) => {
            const tag = c.plugged ? " [Plug]" : c.outlier !== "none" ? " [!]" : "";
            return `${fmtMoney(c.leveledAmount)}${tag}`;
          }),
          r.winningBidderName || "—",
          fmtMoney(r.awardedAmount),
        ],
      })),
      {
        cells: [
          "",
          "COMBINED AWARD TOTAL",
          fmtMoney(analysis.baselineTotal),
          ...analysis.bidders.map((b) => fmtMoney(b.leveledTotal)),
          apparentLowName,
          fmtMoney(analysis.combinedAwardTotal),
        ],
        bold: true,
      },
    ],
    empty: "No leveling rows.",
  };

  return {
    pages: [
      ...tablePages({ table: summaryTable, style }),
      ...tablePages({ table: detailTable, style }),
    ],
  };
}

/** Build paginated vector PDF pages for a 2D Cross-Tab Pivot Matrix. */
export function pivotMatrixToPdfPages(
  pivot: PivotMatrixResult,
  opts: { family: string; measure?: MeasureText; size?: PackPageSize; accent?: string; title?: string },
): { pages: PlottedPage[] } {
  const valLabel = pivot.valueFieldName ?? "Rows";
  const table: PackTable = {
    title: `${opts.title?.trim() || "Pivot Matrix"} — ${pivot.agg.toUpperCase()}(${valLabel}) by ${pivot.rowFieldName}`,
    notes: [`${pivot.sourceRowsEvaluated} source row(s) · Grand Total: ${fmtNum(pivot.grandTotal)}`],
    columns: [
      { name: pivot.rowFieldName, width: 2.2, align: "left" },
      ...pivot.colKeys.map((h) => ({ name: h, width: 1.1, align: "right" as const })),
      ...(pivot.colFieldName ? [{ name: "Row Total", width: 1.15, align: "right" as const }] : []),
    ],
    rows: [
      ...pivot.rowKeys.map((rk, ri) => ({
        cells: [
          rk,
          ...pivot.cells[ri]!.map((v) => fmtNum(v)),
          ...(pivot.colFieldName ? [fmtNum(pivot.rowTotals[ri]!)] : []),
        ],
      })),
      {
        cells: [
          "GRAND TOTAL",
          ...pivot.colTotals.map((v) => fmtNum(v)),
          ...(pivot.colFieldName ? [fmtNum(pivot.grandTotal)] : []),
        ],
        bold: true,
      },
    ],
    empty: "No rows aggregated.",
  };

  return {
    pages: tablePages({
      table,
      style: {
        size: opts.size ?? "A4 landscape",
        family: opts.family,
        measure: opts.measure,
        accent: opts.accent,
      },
    }),
  };
}

/** Build a paginated A4 landscape PDF for 2D Redline vs 3D Draft BIM Quantity Reconciliation. */
export function bimReconciliationToPdfPages(
  analysis: BimReconciliationAnalysis,
  opts: { family: string; measure?: MeasureText; size?: PackPageSize; accent?: string; title?: string },
): { pages: PlottedPage[] } {
  const table: PackTable = {
    title: `${opts.title?.trim() || "2D vs 3D Quantity Reconciliation"} — BIM Variance Report`,
    notes: [
      `2D (${analysis.qty2dColumnName}): ${fmtNum(analysis.total2d)} · 3D (${analysis.qty3dColumnName}): ${fmtNum(analysis.total3d)} · Reconciled: ${fmtNum(analysis.totalReconciled)}`,
      `Tolerance: +/-${analysis.tolerancePct}% · Flagged Variances: ${analysis.flaggedCount} / ${analysis.rows.length} · Default Strategy: ${analysis.defaultStrategy}`,
    ],
    columns: [
      { name: "Space", width: 1.1, align: "left" },
      { name: "CSI", width: 0.85, align: "left" },
      { name: "Description", width: 2.3, align: "left" },
      { name: "2D Qty", width: 0.9, align: "right" },
      { name: "3D BIM", width: 0.9, align: "right" },
      { name: "Delta (%)", width: 1.05, align: "right" },
      { name: "Strategy", width: 0.85, align: "left" },
      { name: "Reconciled", width: 0.95, align: "right" },
    ],
    rows: [
      ...analysis.rows.map((r) => ({
        cells: [
          r.space,
          r.csiCode,
          r.description,
          fmtNum(r.qty2d),
          fmtNum(r.qty3d),
          `${r.delta >= 0 ? "+" : ""}${fmtNum(r.delta)} (${r.deltaPct >= 0 ? "+" : ""}${r.deltaPct}%)${r.flagged ? " !" : ""}`,
          r.strategy,
          fmtNum(r.reconciledQty),
        ],
        bold: r.flagged,
      })),
      {
        cells: [
          "TOTAL",
          "",
          `${analysis.rows.length} line(s)`,
          fmtNum(analysis.total2d),
          fmtNum(analysis.total3d),
          `${analysis.totalDelta >= 0 ? "+" : ""}${fmtNum(analysis.totalDelta)}`,
          analysis.defaultStrategy,
          fmtNum(analysis.totalReconciled),
        ],
        bold: true,
      },
    ],
    empty: "No 2D/3D quantity rows found.",
  };

  return {
    pages: tablePages({
      table,
      style: {
        size: opts.size ?? "A4 landscape",
        family: opts.family,
        measure: opts.measure,
        accent: opts.accent,
      },
    }),
  };
}

function fmtScenarioVal(v: string | number | boolean | null, type: string): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") {
    if (type === "percent") return `${Math.round(v * 1000) / 10}%`;
    if (type === "currency") return fmtMoney(v);
    return String(Math.round(v * 10000) / 10000);
  }
  return String(v);
}

/** Build a paginated A4 landscape PDF comparing 5D Value-Engineering Summary Scenarios. */
export function summaryScenariosToPdfPages(
  comparison: SummaryScenarioComparison,
  opts: { family: string; measure?: MeasureText; size?: PackPageSize; accent?: string; title?: string },
): { pages: PlottedPage[] } {
  const table: PackTable = {
    title: `${opts.title?.trim() || comparison.sheetName} — 5D VE Scenario Comparison`,
    notes: [
      `${comparison.columns.length} scenarios compared (Live + ${Math.max(0, comparison.columns.length - 1)} saved snapshots). Deltas shown vs Current (Live).`,
    ],
    columns: [
      { name: "Summary Variable / KPI", width: 2.3, align: "left" },
      ...comparison.columns.map((c) => ({
        name: c.name,
        width: 1.4,
        align: "right" as const,
      })),
    ],
    rows: [
      ...comparison.inputRows.map((r) => ({
        cells: [r.name, ...r.values.map((v) => fmtScenarioVal(v, r.type))],
      })),
      ...comparison.outputRows.map((r) => ({
        cells: [
          r.name,
          ...r.values.map((v, idx) => {
            const base = fmtScenarioVal(v, r.type);
            if (idx === 0) return base;
            const d = r.deltas[idx];
            const dp = r.deltaPcts[idx];
            if (d === null || d === 0) return base;
            const sign = d > 0 ? "+" : "";
            const pctStr = dp !== null ? ` (${sign}${dp}%)` : "";
            return `${base} [${sign}${fmtMoney(d)}${pctStr}]`;
          }),
        ],
        bold: true,
      })),
    ],
    empty: "No Sheet Summary fields or scenarios defined.",
  };

  return {
    pages: tablePages({
      table,
      style: {
        size: opts.size ?? "A4 landscape",
        family: opts.family,
        measure: opts.measure,
        accent: opts.accent,
      },
    }),
  };
}
