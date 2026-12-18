import type { Column, Row, Sheet } from ".";
import { arrange } from "./arrange";
import { formatCell } from "./coerce";
import { GROUPABLE_COLUMN_TYPES, isDerived, isDerivedColumn, isGroupable } from "./column";
import { parseDuration } from "./duration";

/** The groupable types as a person reads them — "single-choice, contact, symbol and date". */
export function groupableWords(): string {
  const word: Record<string, string> = { dropdown: "single-choice" };
  const words = GROUPABLE_COLUMN_TYPES.map((t) => word[t] ?? t);
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}
import type { ValueReader } from "./formatting";
import { groupRows } from "./group";
import type { Report, ReportSource, ReportSummaryFn } from "./report";

/** §12.1's report RUNNER — the schema and the reasoning are in `report.ts`. */

export interface ReportColumn {
  id: string;
  name: string;
  type: string;
  /** §12.1's "editable in place" — false for a derived value (a date the engine owns, a formula). */
  editable: boolean;
  /** Multi-sheet mapping (`sheetId -> source columnId`) for in-place editing across sibling sheets. */
  sheetColumnIds?: Record<string, string>;
}

export type ReportLine =
  | { kind: "group"; depth: number; label: string; count: number; subtotals: Record<string, string> }
  | { kind: "row"; rowId: string; depth: number; values: Record<string, unknown>; text: Record<string, string>; sheetId?: string; sheetName?: string };

export interface ReportSummaryResult {
  column: string;
  fn: ReportSummaryFn;
  /** Formatted as the column formats — or "" when the function has nothing to work on. */
  value: string;
}

export type ReportResult =
  | {
      ok: true;
      name: string;
      /** ⚠ Always said: this is one schedule's report, never a portfolio's (see the header). */
      scope: string;
      columns: ReportColumn[];
      lines: ReportLine[];
      rowCount: number;
      summaries: ReportSummaryResult[];
      /** Every name that did not resolve, and every function that had nothing to add up. */
      problems: string[];
    }
  | { ok: false; name: string; error: string };

/** A column by NAME, ignoring case and surrounding space — the key §12.1 matches on. */
export function columnByName(sheet: Sheet, name: string): Column | undefined {
  const want = name.trim().toLowerCase();
  return sheet.columns.find((c) => c.name.trim().toLowerCase() === want);
}

export function isEditableInReport(column: Column): boolean {
  return !isDerived(column.type) && !isDerivedColumn(column);
}

export function runReport(sheet: Sheet, report: Report, read: ValueReader): ReportResult {
  const problems: string[] = [];
  const scope = `This schedule only (${sheet.name || "untitled"}).`;

  // ⛔ A filter that cannot be applied is a refusal, not a problem — see the header.
  const conditions = [];
  for (const c of report.filter.conditions) {
    const col = columnByName(sheet, c.column);
    if (!col) {
      return {
        ok: false,
        name: report.name,
        error: `"${report.name}" filters on "${c.column}", which this schedule has no column called. Running it without that condition would answer a wider question than its name asks, so it was not run.`,
      };
    }
    conditions.push({ columnId: col.id, op: c.op, ...(c.value !== undefined ? { value: c.value } : {}) });
  }

  const resolve = (names: string[], what: string): Column[] =>
    names.flatMap((n) => {
      const col = columnByName(sheet, n);
      if (!col) problems.push(`${what} "${n}" is not a column in this schedule.`);
      return col ? [col] : [];
    });

  const shown = report.columns.length ? resolve(report.columns, "Column") : sheet.columns.filter((c) => !c.hidden);
  const sort = report.sort.flatMap((s) => {
    const col = columnByName(sheet, s.column);
    if (!col) problems.push(`Sort column "${s.column}" is not a column in this schedule.`);
    return col ? [{ columnId: col.id, dir: s.dir }] : [];
  });
  const groupBy = resolve(report.groupBy, "Group").filter((c) => {
    if (isGroupable(c)) return true;
    // ⚠ Said from `GROUPABLE_COLUMN_TYPES`, not typed out: the first version named "checkbox",
    //   which is not groupable, and "date", which is — the support-site author caught it.
    problems.push(`"${c.name}" cannot be grouped by — only ${groupableWords()} columns can.`);
    return false;
  });

  /*
   * ⚠⚠ "Has children" is decided from the SHEET, not from `arrange`'s `hasChildren`. Found by driving:
   * with a filter active `arrange` FLATTENS, and a flattened row reports no children — so the
   * Substructure summary row came through a report that excludes summary rows, beside the very
   * rows it rolls up.
   */
  const parents = new Set(sheet.rows.map((r) => r.parentId).filter((p): p is NonNullable<typeof p> => p != null).map(String));
  const arranged = arrange(sheet, {
    read,
    sort,
    filter: conditions.length ? { combinator: report.filter.combinator, conditions } : undefined,
    flatten: true,
  }).filter((a) => !a.contextOnly && (report.includeSummaryRows || !parents.has(String(a.row.id))));

  const rowLine = (row: Row, depth: number): ReportLine => {
    const values: Record<string, unknown> = {};
    const text: Record<string, string> = {};
    for (const col of shown) {
      const v = read(row.id, col.id) ?? null;
      values[col.id] = v;
      text[col.id] = formatCell(v as never, col);
    }
    return { kind: "row", rowId: row.id, depth, values, text };
  };

  const lines: ReportLine[] = [];
  if (groupBy.length === 0) {
    for (const a of arranged) lines.push(rowLine(a.row, 0));
  } else {
    const grouped = groupRows({ sheet, rows: arranged, groupBy, read });
    let i = 0;
    for (const h of grouped.headers) {
      const subtotals: Record<string, string> = {};
      for (const col of shown) if (h.summary[col.id] !== undefined) subtotals[col.id] = h.summary[col.id];
      lines.push({ kind: "group", depth: h.depth, label: h.label, count: h.count, subtotals });
      while (i < grouped.rows.length && grouped.keyOf[i] === h.key) {
        lines.push(rowLine(grouped.rows[i].row, h.depth + 1));
        i += 1;
      }
    }
  }

  const rows = arranged.map((a) => a.row);
  const summaries = report.summaries.flatMap((s) => {
    const col = columnByName(sheet, s.column);
    if (!col) {
      problems.push(`Summary column "${s.column}" is not a column in this schedule.`);
      return [];
    }
    const value = summarise(s.fn, col, rows.map((r) => read(r.id, col.id)));
    if (value === "" && rows.length > 0) problems.push(`${label(s.fn)} of "${col.name}" has nothing to work on — ${why(s.fn, col)}.`);
    return [{ column: col.name, fn: s.fn, value }];
  });

  return {
    ok: true,
    name: report.name,
    scope,
    columns: shown.map((c) => ({ id: c.id, name: c.name, type: c.type, editable: isEditableInReport(c) })),
    lines,
    rowCount: rows.length,
    summaries,
    problems,
  };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;
const empty = (v: unknown) => v === null || v === undefined || v === "";

/**
 * One §12.1 summary over a column's values.
 *
 * ⚠ **"worst" means the late or tight end, and which end that is depends on the column.** A
 * variance is days LATE, positive (`varianceColumns`), so the worst is the largest; a float is
 * slack, so the worst is the smallest — negative float is the one a scheduler must see first.
 * Any other column has no "worst", and says so rather than guessing a direction.
 */
export function numericSummaryValues(column: Pick<Column, "type">, present: unknown[]): number[] {
  const out: number[] = [];
  for (const v of present) {
    if (column.type === "duration") {
      if (typeof v === "number" && Number.isFinite(v)) {
        out.push(v);
        continue;
      }
      if (typeof v === "string") {
        try {
          out.push(parseDuration(v).days);
          continue;
        } catch {
          // ignore unparseable duration cell
        }
      }
    }
    const n = Number(v);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function formatNumberSummary(n: number, col: Column): string {
  const rounded = Math.round(n * 100) / 100;
  return col.type === "duration" ? formatCell(`${rounded}d` as never, col) : formatCell(n as never, col);
}

export function summarise(fn: ReportSummaryFn, column: Pick<Column, "type" | "system">, values: unknown[]): string {
  const present = values.filter((v) => !empty(v));
  if (fn === "count") return String(present.length);
  const col = column as Column;
  const dates = present.filter((v): v is string => typeof v === "string" && ISO_DATE.test(v)).sort();
  const nums = numericSummaryValues(col, present);
  switch (fn) {
    case "earliest":
      return dates.length ? formatCell(dates[0] as never, col) : "";
    case "latest":
      return dates.length ? formatCell(dates[dates.length - 1] as never, col) : "";
    case "sum":
      return nums.length ? formatNumberSummary(nums.reduce((a, b) => a + b, 0), col) : "";
    case "average":
      return nums.length ? formatNumberSummary(nums.reduce((a, b) => a + b, 0) / nums.length, col) : "";
    case "min":
      return dates.length ? formatCell(dates[0] as never, col) : nums.length ? formatNumberSummary(Math.min(...nums), col) : "";
    case "max":
      return dates.length ? formatCell(dates[dates.length - 1] as never, col) : nums.length ? formatNumberSummary(Math.max(...nums), col) : "";
    case "worst": {
      if (!nums.length) return "";
      if (column.system === "totalFloat" || column.system === "freeFloat") return formatNumberSummary(Math.min(...nums), col);
      if (column.system === "startVariance" || column.system === "finishVariance") return formatNumberSummary(Math.max(...nums), col);
      return "";
    }
  }
}

function label(fn: ReportSummaryFn): string {
  return { count: "Count", sum: "Sum", average: "Average", min: "Minimum", max: "Maximum", earliest: "Earliest", latest: "Latest", worst: "Worst" }[fn];
}

function why(fn: ReportSummaryFn, col: Column): string {
  if (fn === "earliest" || fn === "latest") return "it holds no dates";
  if (fn === "worst") return col.system ? "no row has a value" : "worst applies to a variance or float column";
  return "it holds no numbers";
}

/** Case-insensitive glob (`*`, `?`) or substring match against a sheet name (§12.1). */
export function matchesSheetNamePattern(name: string, pattern: string): boolean {
  const trimmed = pattern.trim();
  if (!trimmed) return false;
  if (!/[*?]/.test(trimmed)) {
    return name.toLowerCase().includes(trimmed.toLowerCase());
  }
  const escaped = trimmed.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`, "i").test(name);
}

/** Resolve configured report sources against the project's sheets without silent dropping. */
export function resolveReportSources(
  activeSheet: Sheet,
  allSheets: readonly Sheet[],
  sources: readonly ReportSource[],
): { sheets: Sheet[]; scope: string; problems: string[] } {
  const projectList = allSheets.some((s) => s.id === activeSheet.id) ? [...allSheets] : [activeSheet, ...allSheets];
  const matchedIds = new Set<string>();
  const problems: string[] = [];

  for (const src of sources) {
    if (src.kind === "thisSchedule") {
      matchedIds.add(String(activeSheet.id));
    } else if (src.kind === "allProjectSheets") {
      for (const sh of projectList) matchedIds.add(String(sh.id));
    } else if (src.kind === "sheets") {
      for (const id of src.sheetIds) {
        if (projectList.some((sh) => String(sh.id) === id)) {
          matchedIds.add(id);
        } else {
          problems.push(`Source sheet "${id}" is no longer in this project.`);
        }
      }
    } else if (src.kind === "namePattern") {
      let count = 0;
      for (const sh of projectList) {
        if (matchesSheetNamePattern(sh.name, src.pattern)) {
          matchedIds.add(String(sh.id));
          count++;
        }
      }
      if (count === 0) {
        problems.push(`No project sheet matches the pattern "${src.pattern}".`);
      }
    }
  }

  const resolved = projectList.filter((sh) => matchedIds.has(String(sh.id)));
  const scope =
    resolved.length === 1 && resolved[0]!.id === activeSheet.id && sources.every((s) => s.kind === "thisSchedule")
      ? `This schedule only (${activeSheet.name || "untitled"}).`
      : resolved.length === 0
        ? "No matching project sheets."
        : resolved.length <= 4
          ? `${resolved.length} project sheet${resolved.length === 1 ? "" : "s"} (${resolved.map((s) => s.name || "untitled").join(", ")}).`
          : `${resolved.length} project sheets.`;

  return { sheets: resolved, scope, problems };
}
