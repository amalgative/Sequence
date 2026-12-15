/**
 * §12.1 Multi-Sheet Reports & Sheet Summary Reports engine.
 *
 * Extends single-sheet `runReport` (`model/reportRun.ts`) across sibling sheets
 * (`allProjectSheets`, `sheets`, `namePattern`) and implements portfolio-level
 * Sheet Summary Reports (`mode: "sheetSummary"`, one row per source sheet).
 *
 * Imports ONLY from `../model` and sibling `engine/` modules (`architecture.test.ts`).
 */

import { activeBaseline } from "../model/baseline";
import { arrange } from "../model/arrange";
import { isDerived, type Column, type ColumnId, type Row, type RowId, type Sheet } from "../model";
import { toDayIndex } from "../model/dates";
import { makeValueReader, type ValueReader } from "../model/formatting";
import type { CostCode } from "../model/costCode";
import type { Report } from "../model/report";
import {
  columnByName,
  isEditableInReport,
  resolveReportSources,
  runReport,
  type ReportColumn,
  type ReportLine,
  type ReportResult,
} from "../model/reportRun";
import { scheduleProject } from "./bridge";
import { evaluateChangeControl, isChangeControlSheet } from "./changeControl";
import { leafRowIds, projectEarnedValue } from "./earnedValue";
import { evaluateSovSheet, isSovSheet } from "./scheduleOfValues";
import type { ScheduleResult } from "./schedule/types";

export interface RunProjectReportOptions {
  activeSheet: Sheet;
  sheets: readonly Sheet[];
  report: Report;
  activeDerived?: ScheduleResult | null;
  costCodes?: readonly CostCode[];
}

const SHEET_COL_ID = "__sheet__" as ColumnId;

function summaryColumnDefs(): Column[] {
  const mk = (id: string, name: string, type: Column["type"], width: number): Column => ({
    id: id as ColumnId,
    name,
    type,
    options: {},
    width,
    hidden: false,
  });
  return [
    mk("col_sum_sheet", "Sheet", "dropdown", 180),
    mk("col_sum_kind", "Kind", "dropdown", 120),
    mk("col_sum_rows", "Rows", "number", 75),
    mk("col_sum_start", "Project start", "date", 110),
    mk("col_sum_finish", "Project finish", "date", 110),
    mk("col_sum_bl_finish", "Baseline finish", "date", 110),
    mk("col_sum_var", "Finish variance (d)", "number", 120),
    mk("col_sum_crit", "Critical tasks", "number", 100),
    mk("col_sum_budget", "Budget (BAC)", "currency", 125),
    mk("col_sum_actual", "Actual / Certified", "currency", 130),
  ];
}

export const SHEET_SUMMARY_COLUMN_NAMES = summaryColumnDefs().map((c) => c.name);

function latestBaselineFinish(sheet: Sheet): string | null {
  const bl = activeBaseline(sheet);
  if (!bl) return null;
  let latest: string | null = null;
  for (const row of Object.values(bl.rows)) {
    if (!row.finish) continue;
    if (latest === null || row.finish > latest) latest = row.finish;
  }
  return latest;
}

function sheetKindLabel(sh: Sheet): string {
  if (sh.scheduleEnabled) return "Schedule";
  if (isSovSheet(sh)) return sh.sov?.direction === "incoming" ? "SOV (in)" : "SOV (out)";
  if (isChangeControlSheet(sh)) return "Change Control";
  return "Table";
}

/** Execute any §12.1 report across single-sheet, multi-sheet, or sheet-summary scope. */
export function runProjectReport(opts: RunProjectReportOptions): ReportResult {
  const { activeSheet, sheets, report, activeDerived = null, costCodes = [] } = opts;
  const resolved = resolveReportSources(activeSheet, sheets, report.sources);

  if (resolved.sheets.length === 0) {
    return {
      ok: false,
      name: report.name,
      error: resolved.problems[0] ?? `No sheets matched the configured sources for "${report.name}".`,
    };
  }

  const isSingleThisSchedule =
    report.mode !== "sheetSummary" &&
    resolved.sheets.length === 1 &&
    resolved.sheets[0]!.id === activeSheet.id &&
    report.sources.length === 1 &&
    report.sources[0]!.kind === "thisSchedule" &&
    resolved.problems.length === 0;

  if (isSingleThisSchedule) {
    const derived = activeDerived ?? (activeSheet.scheduleEnabled ? scheduleProject(sheets, activeSheet.id) : null);
    const read = makeValueReader(activeSheet.columns, activeSheet.rows, derived, activeBaseline(activeSheet));
    return runReport(activeSheet, report, read);
  }

  if (report.mode === "sheetSummary") {
    return runSheetSummaryReport(activeSheet, sheets, resolved, report, activeDerived, costCodes);
  }

  return runMultiSheetRowReport(activeSheet, sheets, resolved, report, activeDerived);
}

function runSheetSummaryReport(
  activeSheet: Sheet,
  allSheets: readonly Sheet[],
  resolved: { sheets: Sheet[]; scope: string; problems: string[] },
  report: Report,
  activeDerived: ScheduleResult | null,
  costCodes: readonly CostCode[],
): ReportResult {
  const cols = summaryColumnDefs();
  const baseCurrency = activeSheet.cost?.baseCurrency ?? "USD";
  const exchangeRates = activeSheet.cost?.exchangeRates ?? [];
  const asOf = activeSheet.schedule.dataDate ?? activeSheet.schedule.projectStart ?? "1970-01-01";

  const rows: Row[] = [];
  const rowOrigin = new Map<string, { sheetId: string; sheetName: string }>();

  for (let i = 0; i < resolved.sheets.length; i++) {
    const sh = resolved.sheets[i]!;
    const vId = `sum_${String(sh.id)}` as RowId;
    rowOrigin.set(String(vId), { sheetId: String(sh.id), sheetName: sh.name });

    const schedResult = sh.scheduleEnabled
      ? (sh.id === activeSheet.id ? (activeDerived ?? scheduleProject(allSheets, sh.id)) : scheduleProject(allSheets, sh.id))
      : null;

    const blFinish = sh.scheduleEnabled ? latestBaselineFinish(sh) : null;
    const projFinish = schedResult?.projectFinish ?? null;
    let finishVar: number | null = null;
    if (projFinish && blFinish) {
      try {
        finishVar = toDayIndex(projFinish) - toDayIndex(blFinish);
      } catch {
        finishVar = null;
      }
    }
    const criticalCount = schedResult
      ? [...schedResult.tasks.values()].filter((t) => t.critical).length
      : null;

    let budgetBac: number | null = null;
    let actualOrCertified: number | null = null;

    if (isSovSheet(sh)) {
      const ev = evaluateSovSheet(sh, allSheets, costCodes, baseCurrency, exchangeRates, asOf);
      budgetBac = ev.totals.revisedContractSum;
      actualOrCertified = ev.totals.certifiedTotal;
    } else if (isChangeControlSheet(sh)) {
      const cc = evaluateChangeControl([sh], baseCurrency, exchangeRates, asOf);
      budgetBac = cc.approvedBudgetDelta;
      actualOrCertified = cc.actualTotal;
    } else if (sh.costingEnabled) {
      const ev = projectEarnedValue(sh, sh.cost?.eacFormula ?? "cpi");
      budgetBac = ev.project.bac;
      actualOrCertified = ev.project.ac;
    }

    rows.push({
      id: vId,
      order: String.fromCharCode(97 + Math.min(i, 25)) + String(i),
      parentId: null,
      cells: {
        col_sum_sheet: sh.name,
        col_sum_kind: sheetKindLabel(sh),
        col_sum_rows: leafRowIds(sh).length,
        col_sum_start: schedResult?.projectStart ?? null,
        col_sum_finish: projFinish,
        col_sum_bl_finish: blFinish,
        col_sum_var: finishVar,
        col_sum_crit: criticalCount,
        col_sum_budget: budgetBac,
        col_sum_actual: actualOrCertified,
      },
    });
  }

  const virtualSheet: Sheet = {
    ...activeSheet,
    name: "Sheet Summary",
    columns: cols,
    rows,
    scheduleEnabled: false,
  };
  const read: ValueReader = (rowId, colId) =>
    rows.find((r) => r.id === rowId)?.cells[colId] ?? undefined;

  const result = runReport(virtualSheet, { ...report, includeSummaryRows: true }, read);
  if (!result.ok) return result;

  const lines: ReportLine[] = result.lines.map((line) => {
    if (line.kind !== "row") return line;
    const orig = rowOrigin.get(line.rowId);
    return orig ? { ...line, sheetId: orig.sheetId, sheetName: orig.sheetName } : line;
  });

  return {
    ...result,
    scope: `Sheet summary — ${resolved.scope}`,
    columns: result.columns.map((c) => ({ ...c, editable: false })),
    lines,
    problems: [...resolved.problems, ...result.problems],
  };
}

function runMultiSheetRowReport(
  activeSheet: Sheet,
  allSheets: readonly Sheet[],
  resolved: { sheets: Sheet[]; scope: string; problems: string[] },
  report: Report,
  activeDerived: ScheduleResult | null,
): ReportResult {
  const problems = [...resolved.problems];

  // Unified columns keyed by lowercase trimmed name in first-seen visible order.
  const unifiedCols: Column[] = [];
  const byNameLower = new Map<string, Column>();
  const sheetColMap = new Map<string, Record<string, string>>(); // colId -> { sheetId: srcColId }

  const sheetCol: Column = {
    id: SHEET_COL_ID,
    name: "Sheet",
    type: "dropdown",
    options: { values: resolved.sheets.map((s) => s.name) },
    width: 150,
    hidden: false,
  };
  unifiedCols.push(sheetCol);
  byNameLower.set("sheet", sheetCol);
  sheetColMap.set(SHEET_COL_ID, {});

  for (const sh of resolved.sheets) {
    for (const col of sh.columns) {
      const key = col.name.trim().toLowerCase();
      if (!key || key === "sheet") continue;
      let uni = byNameLower.get(key);
      if (!uni) {
        uni = {
          ...col,
          id: `ucol_${unifiedCols.length}` as ColumnId,
          hidden: col.hidden,
        };
        unifiedCols.push(uni);
        byNameLower.set(key, uni);
        sheetColMap.set(uni.id, {});
      } else if (!col.hidden && uni.hidden) {
        uni.hidden = false;
      }
      sheetColMap.get(uni.id)![String(sh.id)] = col.id;
    }
  }

  const collectedRows: Row[] = [];
  const rowOrigin = new Map<string, { sheetId: string; sheetName: string; origRowId: string }>();
  let sheetsEvaluated = 0;

  for (const sh of resolved.sheets) {
    const derived = sh.scheduleEnabled
      ? (sh.id === activeSheet.id ? (activeDerived ?? scheduleProject(allSheets, sh.id)) : scheduleProject(allSheets, sh.id))
      : null;
    const baseReader = makeValueReader(sh.columns, sh.rows, derived, activeBaseline(sh));
    const readWithSheet: ValueReader = (rowId, colId) =>
      colId === SHEET_COL_ID ? sh.name : baseReader(rowId, colId);

    const shWithVirtualSheetCol: Sheet = {
      ...sh,
      columns: [sheetCol, ...sh.columns],
    };

    const conditions = [];
    let missingFilterCol: string | null = null;
    for (const c of report.filter.conditions) {
      const col = columnByName(shWithVirtualSheetCol, c.column);
      if (!col) {
        missingFilterCol = c.column;
        break;
      }
      conditions.push({ columnId: col.id, op: c.op, ...(c.value !== undefined ? { value: c.value } : {}) });
    }
    if (missingFilterCol) {
      problems.push(`Sheet "${sh.name}" lacks filtered column "${missingFilterCol}" and was omitted.`);
      continue;
    }

    sheetsEvaluated++;
    const parents = new Set(
      sh.rows.map((r) => r.parentId).filter((p): p is NonNullable<typeof p> => p != null).map(String),
    );
    const arranged = arrange(shWithVirtualSheetCol, {
      read: readWithSheet,
      filter: conditions.length ? { combinator: report.filter.combinator, conditions } : undefined,
      flatten: true,
    }).filter((a) => !a.contextOnly && (report.includeSummaryRows || !parents.has(String(a.row.id))));

    for (const a of arranged) {
      const vId = `${sh.id}::${a.row.id}` as RowId;
      rowOrigin.set(String(vId), {
        sheetId: String(sh.id),
        sheetName: sh.name,
        origRowId: String(a.row.id),
      });
      const cells: Record<string, unknown> = {
        [SHEET_COL_ID]: sh.name,
      };
      for (const uni of unifiedCols) {
        if (uni.id === SHEET_COL_ID) continue;
        const srcColId = sheetColMap.get(uni.id)?.[String(sh.id)];
        if (!srcColId) continue;
        const v = baseReader(a.row.id, srcColId as ColumnId);
        if (v !== undefined) cells[uni.id] = v;
      }
      collectedRows.push({
        id: vId,
        order: String(collectedRows.length),
        parentId: null,
        cells: cells as Row["cells"],
      });
    }
  }

  if (sheetsEvaluated === 0 && report.filter.conditions.length > 0) {
    const missingName = report.filter.conditions[0]!.column;
    return {
      ok: false,
      name: report.name,
      error: `"${report.name}" filters on "${missingName}", which none of the source sheets have. Running it without that condition would answer a wider question than its name asks, so it was not run.`,
    };
  }

  // If the caller explicitly chose columns and omitted "Sheet", keep their columns; otherwise include Sheet first.
  const virtualSheet: Sheet = {
    ...activeSheet,
    name: resolved.scope,
    columns: unifiedCols,
    rows: collectedRows,
    scheduleEnabled: false,
  };
  const virtualRead: ValueReader = (rowId, colId) =>
    collectedRows.find((r) => r.id === rowId)?.cells[colId] ?? undefined;

  // Filter was already strictly enforced per source sheet above.
  const inner = runReport(
    virtualSheet,
    {
      ...report,
      filter: { combinator: "and", conditions: [] },
      includeSummaryRows: true,
    },
    virtualRead,
  );
  if (!inner.ok) return inner;

  const columns: ReportColumn[] = inner.columns.map((c) => {
    if (c.id === SHEET_COL_ID) {
      return { ...c, editable: false };
    }
    const mapping = sheetColMap.get(c.id) ?? {};
    const anyEditable = Object.entries(mapping).some(([sid, cid]) => {
      const sh = resolved.sheets.find((s) => String(s.id) === sid);
      const col = sh?.columns.find((x) => x.id === cid);
      return col ? isEditableInReport(col) : false;
    });
    const derivedStatic = isDerived(c.type as Column["type"]);
    return {
      ...c,
      editable: !derivedStatic && anyEditable,
      sheetColumnIds: mapping,
    };
  });

  const lines: ReportLine[] = inner.lines.map((line) => {
    if (line.kind !== "row") return line;
    const orig = rowOrigin.get(line.rowId);
    return orig
      ? { ...line, rowId: orig.origRowId, sheetId: orig.sheetId, sheetName: orig.sheetName }
      : line;
  });

  return {
    ...inner,
    scope: resolved.scope,
    columns,
    lines,
    problems: [...problems, ...inner.problems],
  };
}
