import type { Column, ColumnId, Row, RowId } from "./index";
import type { ValueReader } from "./formatting";
import { parseDuration } from "./duration";

export type SelectionSummaryKind = "number" | "currency" | "percent" | "duration" | "mixed";

export interface SelectionSummary {
  readonly count: number;
  readonly numericCount: number;
  readonly sum: number;
  readonly avg: number;
  readonly min: number;
  readonly max: number;
  readonly kind: SelectionSummaryKind;
}

const SUMMARY_NUMERIC_TYPES = new Set(["number", "currency", "percent", "duration"]);

function parseNumericValue(raw: unknown, type: Column["type"], hoursPerDay: number): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (!SUMMARY_NUMERIC_TYPES.has(type)) {
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    return null;
  }
  if (type === "duration") {
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    try {
      return parseDuration(String(raw), hoursPerDay).days;
    } catch {
      return null;
    }
  }
  const n = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(n)) return null;
  if (type === "percent") {
    return n >= -1 && n <= 1 ? n * 100 : n;
  }
  return n;
}

/**
 * Compute live summary stats when 2+ cells are selected.
 * Returns null when fewer than 2 cells are selected.
 */
export function summarizeSelection(args: {
  readonly rows: readonly Row[];
  readonly columns: readonly Column[];
  readonly rowIndices: readonly number[];
  readonly colIndices: readonly number[];
  readonly read?: ValueReader;
  readonly hoursPerDay?: number;
}): SelectionSummary | null {
  const { rows, columns, rowIndices, colIndices, read, hoursPerDay = 8 } = args;
  const totalCells = rowIndices.length * colIndices.length;
  if (totalCells < 2) return null;

  const kinds = new Set<string>();
  let numericCount = 0;
  let sum = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (const ri of rowIndices) {
    const row = rows[ri];
    if (!row) continue;
    for (const ci of colIndices) {
      const col = columns[ci];
      if (!col) continue;
      const raw = read ? read(row.id as RowId, col.id as ColumnId) : row.cells[col.id];
      const val = parseNumericValue(raw, col.type, hoursPerDay);
      if (val === null) continue;
      numericCount += 1;
      sum += val;
      if (val < min) min = val;
      if (val > max) max = val;
      if (SUMMARY_NUMERIC_TYPES.has(col.type)) kinds.add(col.type);
      else kinds.add("number");
    }
  }

  const kind: SelectionSummaryKind =
    kinds.size === 1
      ? ([...kinds][0] as SelectionSummaryKind)
      : kinds.size > 1
        ? "mixed"
        : "number";

  return {
    count: totalCells,
    numericCount,
    sum,
    avg: numericCount > 0 ? sum / numericCount : 0,
    min: numericCount > 0 ? min : 0,
    max: numericCount > 0 ? max : 0,
    kind,
  };
}

function fmtStat(n: number, kind: SelectionSummaryKind, currencySymbol = "$"): string {
  const rounded = Math.abs(n - Math.round(n)) < 1e-6 ? Math.round(n) : Number(n.toFixed(2));
  if (kind === "currency") {
    return `${currencySymbol}${rounded.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  }
  if (kind === "percent") return `${rounded}%`;
  if (kind === "duration") return `${rounded}d`;
  return rounded.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function formatSelectionSummary(s: SelectionSummary, currencySymbol = "$"): {
  countLabel: string;
  sumLabel: string | null;
  avgLabel: string | null;
  minLabel: string | null;
  maxLabel: string | null;
} {
  return {
    countLabel: `Cells: ${s.count}`,
    sumLabel: s.numericCount > 0 ? `Sum: ${fmtStat(s.sum, s.kind, currencySymbol)}` : null,
    avgLabel: s.numericCount > 0 ? `Avg: ${fmtStat(s.avg, s.kind, currencySymbol)}` : null,
    minLabel: s.numericCount > 0 ? `Min: ${fmtStat(s.min, s.kind, currencySymbol)}` : null,
    maxLabel: s.numericCount > 0 ? `Max: ${fmtStat(s.max, s.kind, currencySymbol)}` : null,
  };
}
