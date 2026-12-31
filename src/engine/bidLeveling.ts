/**
 * Subcontractor Bid-Leveling engine: compares N bidder columns against an
 * Estimator Baseline, auto-plugs scope gaps, flags >15% unit-price outliers,
 * computes per-division awards, and plans 1-click promotion to SOV or Schedule.
 *
 * Pure `engine/` module (imports only `model/` and `./formula/evaluate`).
 */

import type { Column, Row, Sheet } from "../model";
import { formulaValue, type EvaluationResult, type Value } from "./formula/evaluate";

export interface BidColumnDetection {
  readonly codeColumnId: string | null;
  readonly descColumnId: string | null;
  readonly baselineColumnId: string | null;
  readonly bidderColumnIds: readonly string[];
}

export interface BidLevelingOptions {
  readonly codeColumnId?: string;
  readonly descColumnId?: string;
  readonly baselineColumnId?: string;
  readonly bidderColumnIds?: readonly string[];
  readonly autoPlugScopeGaps?: boolean;
  readonly outlierThresholdPct?: number;
  /** Map of division key (e.g. `"03"` or row id) -> selected winning bidder column id. */
  readonly divisionAwards?: Readonly<Record<string, string>>;
}

export type BidCellOutlier = "none" | "high" | "low";

export interface BidLeveledCell {
  readonly bidderColumnId: string;
  readonly bidderName: string;
  readonly rawAmount: number | null;
  readonly leveledAmount: number;
  readonly plugged: boolean;
  readonly varianceAmount: number;
  readonly variancePct: number;
  readonly outlier: BidCellOutlier;
}

export interface BidLeveledRow {
  readonly rowId: string;
  readonly csiCode: string;
  readonly division: string;
  readonly description: string;
  readonly baselineAmount: number;
  readonly cells: readonly BidLeveledCell[];
  readonly winningBidderColumnId: string | null;
  readonly winningBidderName: string;
  readonly awardedAmount: number;
  readonly awardedPlugged: boolean;
}

export interface BidderSummary {
  readonly columnId: string;
  readonly bidderName: string;
  readonly rawTotal: number;
  readonly scopePlugTotal: number;
  readonly leveledTotal: number;
  readonly spreadVsBaseline: number;
  readonly spreadPct: number;
  readonly scopeGapCount: number;
  readonly outlierHighCount: number;
  readonly outlierLowCount: number;
  readonly rank: number;
  readonly isApparentLow: boolean;
}

export interface DivisionAwardSummary {
  readonly division: string;
  readonly baselineTotal: number;
  readonly lineCount: number;
  readonly selectedBidderColumnId: string | null;
  readonly selectedBidderName: string;
  readonly selectedTotal: number;
  readonly apparentLowBidderColumnId: string | null;
  readonly apparentLowTotal: number;
}

export interface BidLevelingAnalysis {
  readonly baselineColumnId: string;
  readonly baselineColumnName: string;
  readonly autoPlugScopeGaps: boolean;
  readonly outlierThresholdPct: number;
  readonly baselineTotal: number;
  readonly bidders: readonly BidderSummary[];
  readonly rows: readonly BidLeveledRow[];
  readonly divisions: readonly DivisionAwardSummary[];
  readonly combinedAwardTotal: number;
  readonly combinedSpreadVsBaseline: number;
  readonly combinedSpreadPct: number;
}

export interface BidAwardPromotionItem {
  readonly itemNo: string;
  readonly csiCode: string;
  readonly division: string;
  readonly description: string;
  readonly winningBidder: string;
  readonly awardedAmount: number;
  readonly baselineAmount: number;
  readonly plugged: boolean;
}

const HELPER_COL_RE = /\b(var|variance|%|pct|status|rank|spread|plug|qty|quantity|unit|rate|notes?|comments?)\b/i;

function resolveCol(sheet: Sheet, ref?: string): Column | null {
  if (!ref || !ref.trim()) return null;
  const exact = sheet.columns.find((c) => String(c.id) === ref);
  if (exact) return exact;
  const lower = ref.trim().toLowerCase();
  return sheet.columns.find((c) => c.name.trim().toLowerCase() === lower) ?? null;
}

function cleanBidderLabel(name: string): string {
  return name.replace(/\s*\((?:leveled|quote|bid|base)\)\s*$/i, "").trim() || name;
}

function readNum(row: Row, col: Column, formulas: EvaluationResult | null): number | null {
  let v: Value = null;
  if (formulas) {
    const fv = formulaValue(formulas, row.id, col.id);
    if (fv !== null) v = fv;
  }
  if (v === null) {
    const raw = row.cells[col.id];
    v = raw === undefined || raw === null ? null : Array.isArray(raw) ? raw.join(", ") : (raw as Value);
  }
  if (v === null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  if (!s || /^(excluded|n\/a|none|tbd|-)$/i.test(s)) return null;
  const n = Number(s.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function readText(row: Row, col: Column | null, formulas: EvaluationResult | null): string {
  if (!col) return "";
  if (formulas) {
    const fv = formulaValue(formulas, row.id, col.id);
    if (fv !== null) return String(fv).trim();
  }
  const raw = row.cells[col.id];
  if (raw === undefined || raw === null) return "";
  return Array.isArray(raw) ? raw.join(", ").trim() : String(raw).trim();
}

/** Auto-detect CSI code, description, baseline, and subcontractor bidder columns on a sheet. */
export function detectBidLevelingColumns(sheet: Sheet): BidColumnDetection {
  const codeCol =
    sheet.columns.find((c) => /^(csi(\s*code)?|division|div|uniformat|code)$/i.test(c.name.trim())) ?? null;
  const descCol =
    sheet.columns.find((c) => /^(scope(\s*description)?|description(\s*of\s*work)?|item|task\s*name|name)$/i.test(c.name.trim())) ??
    sheet.columns[0] ??
    null;
  const baselineCol =
    sheet.columns.find((c) => /(estimator\s*baseline|baseline|engineer'?s?\s*estimate|budget)/i.test(c.name.trim())) ??
    null;

  const bidderCols = sheet.columns.filter((c) => {
    if (c.hidden || c.system) return false;
    if (c.id === baselineCol?.id || c.id === codeCol?.id || c.id === descCol?.id) return false;
    if (c.type !== "currency" && c.type !== "number") return false;
    if (HELPER_COL_RE.test(c.name)) return false;
    return true;
  });

  return {
    codeColumnId: codeCol ? String(codeCol.id) : null,
    descColumnId: descCol ? String(descCol.id) : null,
    baselineColumnId: baselineCol ? String(baselineCol.id) : null,
    bidderColumnIds: bidderCols.map((c) => String(c.id)),
  };
}

function divisionOf(csiCode: string, fallback: string): string {
  const m = /^(\d{2})\b/.exec(csiCode.trim());
  if (m) return `Div ${m[1]}`;
  const u = /^([A-G]\d{2})\b/i.exec(csiCode.trim());
  if (u) return u[1]!.toUpperCase();
  return csiCode.trim() || fallback || "General";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Evaluate a Subcontractor Bid-Leveling matrix over `sheet`. */
export function evaluateBidLeveling(
  sheet: Sheet,
  formulas: EvaluationResult | null,
  opts: BidLevelingOptions = {},
): BidLevelingAnalysis | { readonly error: string } {
  const detected = detectBidLevelingColumns(sheet);
  const baselineCol = resolveCol(sheet, opts.baselineColumnId ?? detected.baselineColumnId ?? undefined);
  if (!baselineCol) {
    return { error: "Select an Estimator Baseline numeric/currency column to run Bid Leveling." };
  }
  const codeCol = resolveCol(sheet, opts.codeColumnId ?? detected.codeColumnId ?? undefined);
  const descCol = resolveCol(sheet, opts.descColumnId ?? detected.descColumnId ?? undefined) ?? sheet.columns[0] ?? null;

  const bidderIds =
    opts.bidderColumnIds && opts.bidderColumnIds.length > 0
      ? opts.bidderColumnIds
      : detected.bidderColumnIds;
  const bidderCols = bidderIds
    .map((id) => resolveCol(sheet, id))
    .filter((c): c is Column => c !== null && c.id !== baselineCol.id);
  if (bidderCols.length === 0) {
    return { error: "Add or select at least one subcontractor bidder currency/number column." };
  }

  const autoPlugScopeGaps = opts.autoPlugScopeGaps ?? true;
  const outlierThresholdPct = Math.max(1, opts.outlierThresholdPct ?? 15);
  const divisionAwards = opts.divisionAwards ?? {};

  const parentIds = new Set(sheet.rows.map((r) => r.parentId).filter(Boolean).map(String));

  // First pass: accumulate leveled cells & per-division bidder totals.
  interface RawRowEval {
    rowId: string;
    csiCode: string;
    division: string;
    description: string;
    baselineAmount: number;
    cells: BidLeveledCell[];
  }
  const rawRows: RawRowEval[] = [];
  const divMap = new Map<string, { baseline: number; count: number; byBidder: Map<string, number> }>();

  const bidderAccum = new Map<
    string,
    {
      name: string;
      rawTotal: number;
      plugTotal: number;
      leveledTotal: number;
      gaps: number;
      highOutliers: number;
      lowOutliers: number;
    }
  >(
    bidderCols.map((c) => [
      String(c.id),
      {
        name: cleanBidderLabel(c.name),
        rawTotal: 0,
        plugTotal: 0,
        leveledTotal: 0,
        gaps: 0,
        highOutliers: 0,
        lowOutliers: 0,
      },
    ]),
  );

  let baselineTotal = 0;

  for (const row of sheet.rows) {
    if (parentIds.has(String(row.id))) continue;
    const firstText = readText(row, sheet.columns[0] ?? null, formulas).toUpperCase();
    const codeText = readText(row, codeCol, formulas);
    if (firstText === "TOTAL" || codeText.toUpperCase() === "TOTAL") continue;

    const baselineAmount = readNum(row, baselineCol, formulas) ?? 0;
    const descText = readText(row, descCol, formulas) || codeText || `Row ${rawRows.length + 1}`;
    const division = divisionOf(codeText, descText);

    const anyBidderHasValue = bidderCols.some((bc) => (readNum(row, bc, formulas) ?? 0) > 0);
    if (baselineAmount <= 0 && !anyBidderHasValue) continue;

    baselineTotal += baselineAmount;
    let divEntry = divMap.get(division);
    if (!divEntry) {
      divEntry = { baseline: 0, count: 0, byBidder: new Map() };
      divMap.set(division, divEntry);
    }
    divEntry.baseline += baselineAmount;
    divEntry.count += 1;

    const cells: BidLeveledCell[] = bidderCols.map((bc) => {
      const bId = String(bc.id);
      const acc = bidderAccum.get(bId)!;
      const raw = readNum(row, bc, formulas);
      const isGap = (raw === null || raw <= 0) && baselineAmount > 0;
      const plugged = isGap && autoPlugScopeGaps;
      const leveled = plugged ? baselineAmount : (raw ?? 0);
      const varianceAmount = round2(leveled - baselineAmount);
      const variancePct = baselineAmount > 0 ? round2((varianceAmount / baselineAmount) * 100) : 0;
      let outlier: BidCellOutlier = "none";
      if (!plugged && baselineAmount > 0) {
        if (variancePct > outlierThresholdPct) outlier = "high";
        else if (variancePct < -outlierThresholdPct) outlier = "low";
      }

      if (raw !== null && raw > 0) acc.rawTotal += raw;
      if (plugged) {
        acc.plugTotal += baselineAmount;
        acc.gaps += 1;
      } else if (isGap) {
        acc.gaps += 1;
      }
      acc.leveledTotal += leveled;
      if (outlier === "high") acc.highOutliers += 1;
      if (outlier === "low") acc.lowOutliers += 1;

      divEntry!.byBidder.set(bId, (divEntry!.byBidder.get(bId) ?? 0) + leveled);

      return {
        bidderColumnId: bId,
        bidderName: acc.name,
        rawAmount: raw,
        leveledAmount: round2(leveled),
        plugged,
        varianceAmount,
        variancePct,
        outlier,
      };
    });

    rawRows.push({
      rowId: String(row.id),
      csiCode: codeText,
      division,
      description: descText,
      baselineAmount: round2(baselineAmount),
      cells,
    });
  }

  // Rank bidders ascending by leveledTotal (rank 1 = Apparent Low).
  const sortedTotals = [...bidderAccum.entries()].sort((a, b) => a[1].leveledTotal - b[1].leveledTotal);
  const rankByBidder = new Map<string, number>();
  sortedTotals.forEach(([bId], idx) => rankByBidder.set(bId, idx + 1));
  const apparentLowId = sortedTotals[0]?.[0] ?? null;

  const bidders: BidderSummary[] = bidderCols.map((bc) => {
    const bId = String(bc.id);
    const acc = bidderAccum.get(bId)!;
    const spread = round2(acc.leveledTotal - baselineTotal);
    const spreadPct = baselineTotal > 0 ? round2((spread / baselineTotal) * 100) : 0;
    return {
      columnId: bId,
      bidderName: acc.name,
      rawTotal: round2(acc.rawTotal),
      scopePlugTotal: round2(acc.plugTotal),
      leveledTotal: round2(acc.leveledTotal),
      spreadVsBaseline: spread,
      spreadPct,
      scopeGapCount: acc.gaps,
      outlierHighCount: acc.highOutliers,
      outlierLowCount: acc.lowOutliers,
      rank: rankByBidder.get(bId) ?? 1,
      isApparentLow: bId === apparentLowId,
    };
  });

  // Division award resolution (explicit user selection -> apparent low in that division).
  const divisions: DivisionAwardSummary[] = [...divMap.entries()].map(([division, info]) => {
    const sortedDiv = [...info.byBidder.entries()].sort((a, b) => a[1] - b[1]);
    const divLowId = sortedDiv[0]?.[0] ?? apparentLowId;
    const divLowTotal = sortedDiv[0]?.[1] ?? 0;
    const chosenId =
      divisionAwards[division] && bidderAccum.has(divisionAwards[division]!)
        ? divisionAwards[division]!
        : divLowId;
    const chosenTotal = chosenId ? (info.byBidder.get(chosenId) ?? 0) : 0;
    return {
      division,
      baselineTotal: round2(info.baseline),
      lineCount: info.count,
      selectedBidderColumnId: chosenId,
      selectedBidderName: chosenId ? (bidderAccum.get(chosenId)?.name ?? "") : "",
      selectedTotal: round2(chosenTotal),
      apparentLowBidderColumnId: divLowId,
      apparentLowTotal: round2(divLowTotal),
    };
  });
  const selectedByDiv = new Map(divisions.map((d) => [d.division, d.selectedBidderColumnId]));

  let combinedAwardTotal = 0;
  const rows: BidLeveledRow[] = rawRows.map((rr) => {
    const winnerId =
      (divisionAwards[rr.rowId] && bidderAccum.has(divisionAwards[rr.rowId]!)
        ? divisionAwards[rr.rowId]!
        : selectedByDiv.get(rr.division)) ?? apparentLowId;
    const winCell = rr.cells.find((c) => c.bidderColumnId === winnerId) ?? rr.cells[0];
    const awardedAmount = winCell?.leveledAmount ?? rr.baselineAmount;
    combinedAwardTotal += awardedAmount;
    return {
      ...rr,
      winningBidderColumnId: winCell?.bidderColumnId ?? null,
      winningBidderName: winCell?.bidderName ?? "",
      awardedAmount: round2(awardedAmount),
      awardedPlugged: winCell?.plugged ?? false,
    };
  });

  const combinedSpreadVsBaseline = round2(combinedAwardTotal - baselineTotal);
  const combinedSpreadPct =
    baselineTotal > 0 ? round2((combinedSpreadVsBaseline / baselineTotal) * 100) : 0;

  return {
    baselineColumnId: String(baselineCol.id),
    baselineColumnName: baselineCol.name,
    autoPlugScopeGaps,
    outlierThresholdPct,
    baselineTotal: round2(baselineTotal),
    bidders,
    rows,
    divisions,
    combinedAwardTotal: round2(combinedAwardTotal),
    combinedSpreadVsBaseline,
    combinedSpreadPct,
  };
}

/** Convert a leveled bid analysis into deterministic award line items for SOV / Schedule promotion. */
export function buildAwardPromotionPlan(analysis: BidLevelingAnalysis): BidAwardPromotionItem[] {
  return analysis.rows.map((r, idx) => ({
    itemNo: String(idx + 1).padStart(2, "0"),
    csiCode: r.csiCode || r.division,
    division: r.division,
    description: r.description,
    winningBidder: r.winningBidderName,
    awardedAmount: r.awardedAmount,
    baselineAmount: r.baselineAmount,
    plugged: r.awardedPlugged,
  }));
}

function csvCell(v: string | number | boolean): string {
  const s = String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Serialize a Subcontractor Bid-Leveling analysis to RFC-4180 CSV. */
export function bidLevelingToCsv(analysis: BidLevelingAnalysis): string {
  const header = [
    "CSI Code",
    "Scope Description",
    "Estimator Baseline",
    ...analysis.bidders.map((b) => b.bidderName),
    "Awarded Bidder",
    "Awarded Amount",
    "Plugged",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const r of analysis.rows) {
    const bidderVals = analysis.bidders.map((b) => {
      const cell = r.cells.find((c) => c.bidderColumnId === b.columnId);
      return cell ? cell.leveledAmount : 0;
    });
    lines.push(
      [
        r.csiCode || r.division,
        r.description,
        r.baselineAmount,
        ...bidderVals,
        r.winningBidderName,
        r.awardedAmount,
        r.awardedPlugged ? "Yes" : "No",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  lines.push(
    [
      "TOTAL",
      "",
      analysis.baselineTotal,
      ...analysis.bidders.map((b) => b.leveledTotal),
      "Selected Split Award",
      analysis.combinedAwardTotal,
      "",
    ]
      .map(csvCell)
      .join(","),
  );
  return lines.join("\n");
}
