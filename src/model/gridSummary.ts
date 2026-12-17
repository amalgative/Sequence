import type { Column, ColumnId, Row, RowId } from "./index";
import type { ValueReader } from "./formatting";
import { parseDuration } from "./duration";
import { parsePercent } from "./parseNumeric";
import { formatDate, type DateFormat } from "./displayFormat";

/**
 * Per-column aggregation choices for the Grid Summary Footer Bar.
 *
 * Pure and self-contained inside `model/` so summary computation stays consistent
 * across views and tests without DOM or engine circularity.
 */
export type SummaryAgg = "none" | "count" | "nonEmpty" | "sum" | "avg" | "min" | "max" | "earliest" | "latest";

export const SUMMARY_AGG_LABELS: Record<SummaryAgg, string> = {
  none: "None",
  count: "Count",
  nonEmpty: "Filled",
  sum: "Sum",
  avg: "Average",
  min: "Min",
  max: "Max",
  earliest: "Earliest",
  latest: "Latest",
};

const NUMERIC_TYPES = new Set<Column["type"]>(["number", "currency", "percent", "duration"]);

/** Default summary aggregation chosen for a column when the user has not customized it. */
export function defaultSummaryAggFor(col: Column, columnIndex: number): SummaryAgg {
  if (columnIndex === 0) return "count";
  if (col.type === "checkbox") return "count";
  if (col.type === "percent") return "avg";
  if (col.type === "number" || col.type === "currency" || col.type === "duration") return "sum";
  if (col.type === "date") return col.system === "start" ? "earliest" : "latest";
  return "none";
}

/** Valid summary aggregation options offered for a given column type. */
export function availableSummaryAggs(col: Column): SummaryAgg[] {
  if (NUMERIC_TYPES.has(col.type)) {
    return ["sum", "avg", "min", "max", "nonEmpty", "count", "none"];
  }
  if (col.type === "date") {
    return ["earliest", "latest", "nonEmpty", "count", "none"];
  }
  return ["count", "nonEmpty", "none"];
}

function isEmptyCell(raw: unknown): boolean {
  if (raw === null || raw === undefined || raw === "") return true;
  if (Array.isArray(raw)) return raw.length === 0;
  return String(raw).trim() === "";
}

function parseNumericCell(raw: unknown, col: Column, hoursPerDay: number): number | null {
  if (isEmptyCell(raw)) return null;
  if (col.type === "duration") {
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    try {
      return parseDuration(String(raw), hoursPerDay).days;
    } catch {
      return null;
    }
  }
  if (col.type === "percent") {
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return raw >= -1 && raw <= 1 ? raw * 100 : raw;
    }
    const p = parsePercent(String(raw));
    return p.ok && typeof p.value === "number" ? p.value * 100 : null;
  }
  const cleaned = typeof raw === "number" ? raw : Number(String(raw).replace(/[$,%\s,]/g, ""));
  return Number.isFinite(cleaned) ? cleaned : null;
}

function formatSummaryNumber(n: number, col: Column, currencySymbol: string, locale?: string): string {
  const rounded = Math.abs(n - Math.round(n)) < 1e-6 ? Math.round(n) : Number(n.toFixed(2));
  if (col.type === "duration") return `${rounded}d`;
  if (col.type === "percent") return `${rounded}%`;
  if (col.type === "currency") {
    return `${currencySymbol}${rounded.toLocaleString(locale, { maximumFractionDigits: 2 })}`;
  }
  return rounded.toLocaleString(locale, { maximumFractionDigits: 2 });
}

/**
 * Compute a displayable summary string for one column over `rows`.
 *
 * For `sum` and `avg`, summary parent rows in `summaryParentIds` are skipped whenever at least one
 * non-summary row is present so hierarchy rollups never double-count work.
 */
export function computeColumnSummary(args: {
  readonly col: Column;
  readonly rows: readonly Row[];
  readonly read?: ValueReader;
  readonly agg: SummaryAgg;
  readonly summaryParentIds?: ReadonlySet<string>;
  readonly hoursPerDay?: number;
  readonly dateFormat?: DateFormat;
  readonly locale?: string;
  readonly currencySymbol?: string;
}): string {
  const {
    col,
    rows,
    read,
    agg,
    summaryParentIds,
    hoursPerDay = 8,
    dateFormat = "iso",
    locale,
    currencySymbol = "$",
  } = args;

  if (agg === "none" || rows.length === 0) return "";

  const valOf = (r: Row): unknown => (read ? read(r.id as RowId, col.id as ColumnId) : r.cells[col.id]);

  if (agg === "count") {
    if (col.type === "checkbox") {
      let checked = 0;
      for (const r of rows) {
        const v = valOf(r);
        if (v === true || v === "true") checked += 1;
      }
      return `✓ ${checked}`;
    }
    return String(rows.length);
  }

  if (agg === "nonEmpty") {
    let filled = 0;
    for (const r of rows) {
      const v = valOf(r);
      if (col.type === "checkbox") {
        if (v === true || v === "true") filled += 1;
      } else if (!isEmptyCell(v)) {
        filled += 1;
      }
    }
    return String(filled);
  }

  if (agg === "earliest" || agg === "latest") {
    let best: string | null = null;
    for (const r of rows) {
      const raw = valOf(r);
      if (typeof raw !== "string") continue;
      const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim());
      if (!m) continue;
      const iso = m[1]!;
      if (best === null || (agg === "earliest" ? iso < best : iso > best)) {
        best = iso;
      }
    }
    if (!best) return "";
    return formatDate(best, dateFormat, locale);
  }

  const leafCandidates =
    summaryParentIds && summaryParentIds.size > 0
      ? rows.filter((r) => !summaryParentIds.has(String(r.id)))
      : rows;
  const numericRows = leafCandidates.length > 0 ? leafCandidates : rows;

  const nums: number[] = [];
  for (const r of numericRows) {
    const n = parseNumericCell(valOf(r), col, hoursPerDay);
    if (n !== null) nums.push(n);
  }
  if (nums.length === 0) return "";

  let out = 0;
  if (agg === "sum") {
    out = nums.reduce((a, b) => a + b, 0);
  } else if (agg === "avg") {
    out = nums.reduce((a, b) => a + b, 0) / nums.length;
  } else if (agg === "min") {
    out = Math.min(...nums);
  } else if (agg === "max") {
    out = Math.max(...nums);
  }

  const formatted = formatSummaryNumber(out, col, currencySymbol, locale);
  if (agg === "avg") return `Avg ${formatted}`;
  if (agg === "min") return `Min ${formatted}`;
  if (agg === "max") return `Max ${formatted}`;
  return formatted;
}
