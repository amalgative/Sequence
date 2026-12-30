/**
 * 2D Pivot / Cross-Tab Matrix engine for non-schedule & 5D workbooks.
 *
 * Pure `engine/` module (imports only `model/` and `./formula/evaluate`).
 */

import type { Column, Row, Sheet } from "../model";
import { formulaValue, type EvaluationResult, type Value } from "./formula/evaluate";

export const PIVOT_AGGS = ["sum", "count", "average", "min", "max"] as const;
export type PivotAgg = (typeof PIVOT_AGGS)[number];

export interface PivotConfig {
  /** Column id or case-insensitive column name for matrix rows. */
  readonly rowField: string;
  /** Optional column id or case-insensitive column name for matrix columns (omit for 1D rollup). */
  readonly colField?: string;
  /** Optional numeric/currency/formula column for aggregation (required unless `agg === "count"`). */
  readonly valueField?: string;
  readonly agg?: PivotAgg;
  /** When false (default), excludes WBS summary parent rows to avoid double-counting. */
  readonly includeSummaryRows?: boolean;
}

export interface PivotMatrixResult {
  readonly rowFieldName: string;
  readonly colFieldName: string | null;
  readonly valueFieldName: string | null;
  readonly agg: PivotAgg;
  readonly rowKeys: readonly string[];
  readonly colKeys: readonly string[];
  readonly cells: readonly (readonly number[])[];
  readonly counts: readonly (readonly number[])[];
  readonly matchingRowIds: readonly (readonly (readonly string[])[])[];
  readonly rowTotals: readonly number[];
  readonly colTotals: readonly number[];
  readonly grandTotal: number;
  readonly sourceRowsEvaluated: number;
}

function resolveColumn(sheet: Sheet, ref?: string): Column | null {
  if (!ref || !ref.trim()) return null;
  const exact = sheet.columns.find((c) => String(c.id) === ref);
  if (exact) return exact;
  const lower = ref.trim().toLowerCase();
  return sheet.columns.find((c) => c.name.trim().toLowerCase() === lower) ?? null;
}

function readCellValue(
  row: Row,
  col: Column,
  formulas: EvaluationResult | null,
): Value {
  if (formulas) {
    const fv = formulaValue(formulas, row.id, col.id);
    if (fv !== null) return fv;
  }
  const raw = row.cells[col.id];
  if (raw === undefined || raw === null) return null;
  if (Array.isArray(raw)) return raw.join(", ");
  return raw as Value;
}

function toFiniteNumber(v: Value): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v === null || v === "") return null;
  const cleaned = String(v).replace(/[$,\s%]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function aggregate(values: readonly number[], count: number, agg: PivotAgg): number {
  if (agg === "count") return count;
  if (values.length === 0) return 0;
  if (agg === "sum") return values.reduce((a, b) => a + b, 0);
  if (agg === "average") return values.reduce((a, b) => a + b, 0) / values.length;
  if (agg === "min") return Math.min(...values);
  return Math.max(...values);
}

/** Compute a deterministic 2D cross-tab pivot matrix over `sheet`. */
export function computePivotMatrix(
  sheet: Sheet,
  formulas: EvaluationResult | null,
  config: PivotConfig,
): PivotMatrixResult | { readonly error: string } {
  const agg: PivotAgg = config.agg ?? "sum";
  const rowCol = resolveColumn(sheet, config.rowField);
  if (!rowCol) return { error: `Row field "${config.rowField}" was not found on "${sheet.name}".` };

  const colCol = config.colField ? resolveColumn(sheet, config.colField) : null;
  if (config.colField && !colCol) {
    return { error: `Column field "${config.colField}" was not found on "${sheet.name}".` };
  }

  const valCol = config.valueField ? resolveColumn(sheet, config.valueField) : null;
  if (agg !== "count" && !valCol) {
    return { error: `Value field "${config.valueField ?? ""}" is required for "${agg}" aggregation.` };
  }

  const parentIds = new Set<string>();
  if (!config.includeSummaryRows) {
    for (const r of sheet.rows) {
      if (r.parentId) parentIds.add(String(r.parentId));
    }
  }

  const rowKeySet = new Set<string>();
  const colKeySet = new Set<string>();
  const buckets = new Map<string, { nums: number[]; count: number; rowIds: string[] }>();
  let sourceRowsEvaluated = 0;

  for (const row of sheet.rows) {
    if (!config.includeSummaryRows && parentIds.has(String(row.id))) continue;
    const firstVal = String(row.cells[sheet.columns[0]?.id ?? ""] ?? "").trim().toUpperCase();
    if (firstVal === "TOTAL") continue;

    sourceRowsEvaluated++;
    const rRaw = readCellValue(row, rowCol, formulas);
    const rKey = rRaw === null || String(rRaw).trim() === "" ? "(Blank)" : String(rRaw).trim();
    const cRaw = colCol ? readCellValue(row, colCol, formulas) : "Total";
    const cKey = cRaw === null || String(cRaw).trim() === "" ? "(Blank)" : String(cRaw).trim();

    rowKeySet.add(rKey);
    colKeySet.add(cKey);
    const bKey = `${rKey}\u0000${cKey}`;
    let bucket = buckets.get(bKey);
    if (!bucket) {
      bucket = { nums: [], count: 0, rowIds: [] };
      buckets.set(bKey, bucket);
    }
    bucket.count++;
    bucket.rowIds.push(String(row.id));
    if (valCol) {
      const n = toFiniteNumber(readCellValue(row, valCol, formulas));
      if (n !== null) bucket.nums.push(n);
    }
  }

  const rowKeys = [...rowKeySet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const colKeys = colCol
    ? [...colKeySet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    : ["Total"];

  const cells: number[][] = [];
  const counts: number[][] = [];
  const matchingRowIds: string[][][] = [];
  const rowTotals: number[] = [];
  const colNums: number[][] = colKeys.map(() => []);
  const colCounts: number[] = colKeys.map(() => 0);
  const allNums: number[] = [];
  let allCount = 0;

  for (const rKey of rowKeys) {
    const rowVals: number[] = [];
    const rowCts: number[] = [];
    const rowMatches: string[][] = [];
    const rNums: number[] = [];
    let rCount = 0;

    colKeys.forEach((cKey, ci) => {
      const b = buckets.get(`${rKey}\u0000${cKey}`);
      const nums = b?.nums ?? [];
      const ct = b?.count ?? 0;
      rowVals.push(aggregate(nums, ct, agg));
      rowCts.push(ct);
      rowMatches.push(b?.rowIds ?? []);
      rNums.push(...nums);
      rCount += ct;
      colNums[ci]!.push(...nums);
      colCounts[ci] = (colCounts[ci] ?? 0) + ct;
      allNums.push(...nums);
      allCount += ct;
    });

    cells.push(rowVals);
    counts.push(rowCts);
    matchingRowIds.push(rowMatches);
    rowTotals.push(aggregate(rNums, rCount, agg));
  }

  const colTotals = colKeys.map((_, ci) => aggregate(colNums[ci]!, colCounts[ci]!, agg));
  const grandTotal = aggregate(allNums, allCount, agg);

  return {
    rowFieldName: rowCol.name,
    colFieldName: colCol?.name ?? null,
    valueFieldName: valCol?.name ?? null,
    agg,
    rowKeys,
    colKeys,
    cells,
    counts,
    matchingRowIds,
    rowTotals,
    colTotals,
    grandTotal,
    sourceRowsEvaluated,
  };
}

function csvSafe(v: string | number): string {
  const s = String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[,"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Serialize a computed pivot matrix to RFC-4180 CSV. */
export function pivotMatrixToCsv(result: PivotMatrixResult): string {
  const header = [
    result.rowFieldName,
    ...result.colKeys,
    ...(result.colFieldName ? ["Total"] : []),
  ];
  const lines = [header.map(csvSafe).join(",")];
  result.rowKeys.forEach((rk, ri) => {
    const rowCells = result.cells[ri]!.map((n) => Math.round(n * 100) / 100);
    const cols: (string | number)[] = [
      rk,
      ...rowCells,
      ...(result.colFieldName ? [Math.round(result.rowTotals[ri]! * 100) / 100] : []),
    ];
    lines.push(cols.map(csvSafe).join(","));
  });
  const totalRow: (string | number)[] = [
    "TOTAL",
    ...result.colTotals.map((n) => Math.round(n * 100) / 100),
    ...(result.colFieldName ? [Math.round(result.grandTotal * 100) / 100] : []),
  ];
  lines.push(totalRow.map(csvSafe).join(","));
  return `${lines.join("\n")}\n`;
}
