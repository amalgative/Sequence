import type { Column, Row, Sheet } from "../model";
import { findSystemColumn } from "../model";
import { formatCell } from "../model/coerce";
import { currencySymbol } from "../model/costSettings";
import { isMultiSelectDropdown, parseMultiDropdown } from "../model/dropdownValues";
import type { ChartFn, ChartType, Dashboard, Widget } from "../model/dashboard";
import { makeValueReader, type ValueReader } from "../model/formatting";
import { columnByName, numericSummaryValues, runReport, summarise, type ReportResult } from "../model/reportRun";
import type { CostCode } from "../model/costCode";
import type { ReportSummaryFn } from "../model/report";
import { activeBaseline } from "../model/baseline";
import { buildSubmittalPackageIndex } from "../model/suiteInterop";
import { projectEarnedValue } from "./earnedValue";
import { scheduleSheet } from "./bridge";
import { qualityScore } from "./schedule/quality";
import { qualityChecksFor } from "./schedule/qualityFor";
import { evaluateBudgetRevision, type ChangeControlSummary } from "./changeControl";
import { evaluateSheet, formulaValue, summaryFormulaValue } from "./formula/evaluate";
import { isFormula } from "./formula/parse";
import { evaluateSummaryScenarios } from "./summaryScenarios";
import { runProjectReport } from "./projectReport";
import { bucketLabel, type LoadUnit, type ResourceLoadResult } from "./resourceLoad";

/**
 * §12.2 — what each dashboard widget SHOWS, computed once for both renderers.
 *
 * ⛔ The screen (`ui/DashboardView.tsx`, Chart.js) and the page (`output/dashboardPage.ts`, the
 * plotter's ops) draw from THIS, never from their own reading of the schedule. Two renderers each
 * summing a column is how a printed dashboard comes to disagree with the one on screen.
 *
 * ⚠ Pure. The quality result and the S-curve come IN (`DashboardInputs`): the quality check reads
 * the person's own thresholds (Settings ▸ Scheduling ▸ Quality), which this layer may not see, and
 * one computation of it is shared by the check action, the panel and this — a dashboard grading
 * the programme differently from the Quality panel beside it would be worse than no widget.
 *
 * ⚠ Rows come from the whole schedule's WORK rows (not the summary rows, which roll up their
 * children and would count the same work twice — the report runner's rule), or from a saved
 * report's rows when the widget names one.
 */

export interface QualitySummary {
  passed: number;
  failed: number;
  notApplicable: number;
  checks: { name: string; status: string; detail?: string }[];
}

/** §8.7's S-curve as the dashboard needs it — computed by `engine/cashflow.ts`. */
export interface SCurveData {
  periods: { label: string; end: string }[];
  planned: (number | null)[];
  baseline: (number | null)[];
  earned: { date: string; value: number } | null;
  actual: { date: string; value: number } | null;
  /** §12.3 — earned and actual at the data dates of earlier SNAPSHOTS, oldest first. */
  earnedHistory?: { date: string; value: number }[];
  actualHistory?: { date: string; value: number }[];
  currency?: string;
  notes: string[];
}

export interface DashboardGlobalFilter {
  text?: string;
  owner?: string;
  startFrom?: string;
  finishTo?: string;
  criticalOnly?: boolean;
}

export interface DashboardInputs {
  sheet: Sheet;
  read: ValueReader;
  quality: QualitySummary | null;
  /** `null` when the schedule has no costing — the widget says so rather than drawing zeros. */
  sCurve: (unit: "week" | "month" | "quarter") => SCurveData | null;
  /** The views on this sheet, so a shortcut can say when its target is gone. */
  viewIds: string[];
  /**
   * §12.3 — the LATEST snapshot of this dashboard, for §12.2's trend arrows. `undefined` when
   * there is none, and the metric says so.
   */
  previous?: { data: DashboardData; name: string } | null;
  /**
   * §8.2 — the plan's total cost over the work rows (`engine/cost.ts`'s `scheduledCostTotal`, the
   * grid's Total cost column summed). It needs the schedule result and the resource pool, which
   * this pure layer does not hold, so it comes in. ⚠ Absent reads as "nothing priced", never 0.
   */
  scheduledCost?: { total: number | null; indeterminate: number };
  /**
   * §7.5 for this schedule — the resource-load reading (`engine/resourceLoad.ts`), or why there
   * is none. It needs the schedule result, the pool and the person's first day of the week, none
   * of which this pure layer holds, so it comes in. ⚠ Absent reads as "cannot be shown", never as
   * an idle programme.
   */
  resourceLoad?: (
    unit: LoadUnit,
    resourceId: string | null,
    scope?: "activeSheet" | "allProjectSheets",
  ) => { blocked: string } | { result: ResourceLoadResult };
  /** Rolled-up Change Control ledger summary across sibling project sheets, when present. */
  changeControl?: ChangeControlSummary | null;
  /** Sibling project sheets for multi-sheet & sheet-summary report widgets (§12.1). */
  sheets?: readonly Sheet[];
  /** Per-sheet scheduled cost reader for cross-sheet costSummary rollups. */
  scheduledCostOfSheet?: (sh: Sheet) => { total: number | null; indeterminate: number };
  /** Per-sheet quality reader for cross-sheet quality rollups. */
  qualityOfSheet?: (sh: Sheet) => QualitySummary | null;
  /** Workspace cost codes for sheet-summary SOV evaluations. */
  costCodes?: readonly CostCode[];
  /** Optional interactive cross-filter triggered by clicking a chart bar or slice. */
  crossFilter?: { column: string; value: string; sourceWidgetId?: string } | null;
  /** Optional dashboard-wide filter bar state (text, owner, date range, criticality). */
  globalFilter?: DashboardGlobalFilter | null;
}

/** The most periods a resource-load widget lays across — past this it says so and stops. */
export const RESOURCE_LOAD_MAX_PERIODS = 104;

/** One cell of the resource-load heatmap: a resource in a period. */
export interface LoadCell {
  /** The busiest day's load, in percent of one full-time unit. */
  peak: number;
  /** The period's lowest capacity, in percent. */
  capacity: number;
  /** Over capacity on at least one day — levelling's days. */
  over: boolean;
  overDays: number;
  personDays: number;
  /** Some day could not be measured (hours with no hours-per-day). */
  indeterminate: boolean;
}

/**
 * Said wherever costing is off — what it means AND how to turn it on, because a widget that only
 * says "off" gets left off, and one that shows 0 says the programme cost nothing.
 */
export const COSTING_OFF_NOTE =
  "Costing is not enabled on this schedule, so there is no cost to show. Turn it on in the Resources panel — tick “Costing on this project”.";

/** One line of the cost summary. `raw` null is "cannot be measured", and `value` is then "". */
export interface CostFigure {
  key: "bac" | "approvedDelta" | "revisedBac" | "pendingDelta" | "committed" | "scheduled" | "pv" | "ev" | "ac";
  label: string;
  value: string;
  raw: number | null;
}

/** CPI or SPI: the ratio, and red below 1 (over cost / behind), green at or above. */
export interface PerformanceIndex {
  value: string;
  raw: number | null;
  status: "good" | "bad" | "neutral";
}

export type WidgetData =
  | {
      kind: "metric";
      value: string;
      raw: number | null;
      status: "good" | "bad" | "neutral";
      label: string;
      /** §12.2's trend arrow — against the latest snapshot (§12.3), or none. */
      /** `text` is the change written as the value is ("+14,300.00"); absent on a trend frozen before it existed. */
      trend: { direction: "up" | "down" | "flat"; delta: number; since: string; text?: string } | null;
      notes: string[];
    }
  | { kind: "chart"; chart: ChartType; labels: string[]; series: { name: string; values: number[] }[]; points: { x: number; y: number; label: string }[]; notes: string[] }
  | { kind: "sCurve"; data: SCurveData | null; notes: string[] }
  /**
   * §8.1's cost widgets. ⚠ `off` is the costing-off explanation, and when it is set `figures` /
   * every index is null — the widget says why instead of showing a confident zero.
   */
  | { kind: "costSummary"; off: string | null; dataDate: string | null; figures: CostFigure[] | null; notes: string[] }
  | {
      kind: "earnedValue";
      off: string | null;
      dataDate: string | null;
      cpi: PerformanceIndex | null;
      spi: PerformanceIndex | null;
      /** The forecast at completion, and — ALWAYS, even when it is blank — the formula that makes it. */
      eac: { value: string; raw: number | null } | null;
      vac: { value: string; raw: number | null } | null;
      formula: string;
      formulaLabel: string;
      notes: string[];
    }
  /**
   * §7.5's heatmap, this schedule only. ⚠ `off` is why there is nothing to show (resourcing off,
   * nothing assigned…) and how to fix it; then `resources` is empty and the widget says `off`.
   */
  | {
      kind: "resourceLoad";
      off: string | null;
      unit: LoadUnit;
      periods: { label: string; start: string; end: string }[];
      resources: { id: string; name: string; peak: number; overDays: number; cells: LoadCell[] }[];
      notes: string[];
    }
  | { kind: "report"; result: ReportResult | null; notes: string[] }
  | { kind: "gantt"; templateId: string | null; notes: string[] }
  | { kind: "quality"; summary: QualitySummary | null; notes: string[] }
  | { kind: "shortcuts"; links: { label: string; target: Extract<Widget, { kind: "shortcuts" }>["links"][number]["target"]; broken: string | null }[]; notes: string[] }
  | { kind: "text"; text: string; image: string | null; notes: string[] }
  | {
      kind: "designApprovals";
      total: number;
      approved: number;
      revise: number;
      hold: number;
      pending: number;
      approvalRate: number | null;
      boardCount: number;
      notes: string[];
    }
  | {
      kind: "submittalReadiness";
      total: number;
      ready: number;
      inReview: number;
      needsAction: number;
      draft: number;
      readyRate: number | null;
      buckets: { label: string; count: number; tone: "good" | "warn" | "bad" | "neutral" }[];
      byKind: { kind: string; count: number }[];
      notes: string[];
    }
  | {
      kind: "workbookSummary";
      kpis: { name: string; value: string; raw: number | string | boolean | null; type: string; computed: boolean }[];
      scenarios: { name: string; primaryKpi: string; value: string; delta: number | null; deltaPct: number | null }[];
      costSplit: { label: string; amount: number }[];
      carbonSummary?: { totalTCo2e: number; lowCarbonTCo2e: number | null; savedPct: number | null };
      notes: string[];
    };

export interface DashboardData {
  name: string;
  columns: number;
  /** ⚠ Always said, as reports say it: one schedule's dashboard, never a portfolio's. */
  scope: string;
  widgets: { id: string; title: string; span: number; data: WidgetData }[];
}

export function dashboardData(dashboard: Dashboard, inputs: DashboardInputs): DashboardData {
  const previousById = new Map((inputs.previous?.data.widgets ?? []).map((w) => [w.id, w.data]));
  const usesAllSheets = dashboard.widgets.some(
    (w) =>
      ((w.kind === "metric" || w.kind === "chart") && w.source.allProjectSheets === true) ||
      ((w.kind === "resourceLoad" || w.kind === "costSummary" || w.kind === "earnedValue" || w.kind === "quality") &&
        w.scope === "allProjectSheets") ||
      w.kind === "designApprovals" ||
      w.kind === "submittalReadiness",
  );
  const sheetCount = inputs.sheets?.length ?? 1;
  return {
    name: dashboard.name,
    columns: dashboard.columns,
    scope: usesAllSheets
      ? `All project sheets (${sheetCount}).`
      : `This schedule only (${inputs.sheet.name || "untitled"}).`,
    widgets: dashboard.widgets.map((w) => ({ id: w.id, title: w.title || defaultTitle(w), span: Math.min(w.span, dashboard.columns), data: withTrend(widgetData(w, inputs), previousById.get(w.id), inputs.previous?.name) })),
  };
}

function defaultTitle(w: Widget): string {
  switch (w.kind) {
    case "metric":
      return `${w.fn} of ${w.column}`;
    case "chart":
      return `${w.value} by ${w.category}`;
    case "sCurve":
      return "S-curve";
    case "costSummary":
      return "Cost";
    case "earnedValue":
      return "Cost and schedule performance";
    case "resourceLoad":
      return "Resource load";
    case "report":
      return "Report";
    case "gantt":
      return "Gantt";
    case "quality":
      return "Schedule quality";
    case "shortcuts":
      return "Shortcuts";
    case "text":
      return "";
    case "designApprovals":
      return "Design Approvals";
    case "submittalReadiness":
      return "Submittal Readiness";
    case "workbookSummary":
      return "5D Workbook & VE Summary";
  }
}

interface SourceEntry {
  row: Row;
  readCell: (colName: string) => unknown;
  colNamed: (colName: string) => Column | undefined;
  ownerText?: string;
  startIso?: string;
  finishIso?: string;
  isCritical?: boolean;
  searchText?: string;
}

function makeSourceEntry(sh: Sheet, shRead: ValueReader, row: Row): SourceEntry {
  const startCol = findSystemColumn(sh.columns, "start");
  const finishCol = findSystemColumn(sh.columns, "finish");
  const critCol = findSystemColumn(sh.columns, "critical");
  const ownerCol = sh.columns.find((c) => c.system === "owner" || c.type === "contact");
  const assignCol = sh.columns.find((c) => c.system === "resourceAssignment" || c.type === "resourceAssignment");
  const rawOwner = ownerCol ? shRead(row.id, ownerCol.id) : undefined;
  const rawAssign = assignCol ? shRead(row.id, assignCol.id) : undefined;
  const ownerText = [rawOwner, rawAssign]
    .filter((v) => v != null && String(v).trim() !== "")
    .map((v) => String(v).trim())
    .join(" ");
  const startRaw = startCol ? shRead(row.id, startCol.id) : undefined;
  const finishRaw = finishCol ? shRead(row.id, finishCol.id) : undefined;
  const startIso = typeof startRaw === "string" && /^\d{4}-\d{2}-\d{2}/.test(startRaw) ? startRaw.slice(0, 10) : undefined;
  const finishIso = typeof finishRaw === "string" && /^\d{4}-\d{2}-\d{2}/.test(finishRaw) ? finishRaw.slice(0, 10) : undefined;
  const critRaw = critCol ? shRead(row.id, critCol.id) : undefined;
  const isCritical = critRaw === true || critRaw === "●" || critRaw === "true";
  const searchParts: string[] = [];
  for (const c of sh.columns) {
    const v = shRead(row.id, c.id);
    if (v != null && String(v).trim() !== "") searchParts.push(formatCell(v as never, c));
  }
  return {
    row,
    readCell: (colName) => {
      const c = columnByName(sh, colName);
      return c ? shRead(row.id, c.id) : undefined;
    },
    colNamed: (colName) => columnByName(sh, colName),
    ownerText,
    startIso,
    finishIso,
    isCritical,
    searchText: searchParts.join(" ").toLowerCase(),
  };
}

export function applyGlobalFilter(
  entries: SourceEntry[],
  gf: DashboardInputs["globalFilter"],
): SourceEntry[] {
  if (!gf) return entries;
  const text = gf.text?.trim().toLowerCase() ?? "";
  const owner = gf.owner?.trim().toLowerCase() ?? "";
  const startFrom = gf.startFrom?.trim() ?? "";
  const finishTo = gf.finishTo?.trim() ?? "";
  const critOnly = gf.criticalOnly === true;
  if (!text && !owner && !startFrom && !finishTo && !critOnly) return entries;
  return entries.filter((entry) => {
    if (critOnly && !entry.isCritical) return false;
    if (text && !(entry.searchText ?? "").includes(text)) return false;
    if (owner && !(entry.ownerText ?? "").toLowerCase().includes(owner)) return false;
    if (startFrom || finishTo) {
      const s = entry.startIso ?? entry.finishIso ?? "";
      const f = entry.finishIso ?? entry.startIso ?? "";
      if (!s || !f) return false;
      if (startFrom && f < startFrom) return false;
      if (finishTo && s > finishTo) return false;
    }
    return true;
  });
}

function applyCrossFilter(
  entries: SourceEntry[],
  widgetId: string,
  crossFilter: DashboardInputs["crossFilter"],
): SourceEntry[] {
  if (!crossFilter || (crossFilter.sourceWidgetId && crossFilter.sourceWidgetId === widgetId)) return entries;
  const want = crossFilter.value.trim().toLowerCase();
  return entries.filter((entry) => {
    const col = entry.colNamed(crossFilter.column);
    if (!col) return false;
    const raw = entry.readCell(crossFilter.column);
    if (col.type === "dropdown" && isMultiSelectDropdown(col) && typeof raw === "string") {
      return parseMultiDropdown(raw).some((t) => t.trim().toLowerCase() === want);
    }
    const text = (formatCell((raw ?? null) as never, col) || "(blank)").trim().toLowerCase();
    return text === want;
  });
}

/** The rows a widget reads — the schedule's work rows, all project sheets, or a saved report's rows. */
function sourceRows(
  source: { reportId: string | null; allProjectSheets?: boolean },
  inputs: DashboardInputs,
  notes: string[],
  widgetId?: string,
): SourceEntry[] | null {
  const { sheet, read } = inputs;
  const filter = (list: SourceEntry[]) => {
    const globalFiltered = applyGlobalFilter(list, inputs.globalFilter);
    return widgetId ? applyCrossFilter(globalFiltered, widgetId, inputs.crossFilter) : globalFiltered;
  };
  if (!source.reportId && source.allProjectSheets) {
    const projectSheets = inputs.sheets && inputs.sheets.length > 0 ? inputs.sheets : [sheet];
    const entries: SourceEntry[] = [];
    const readerCache = new Map<string, ValueReader>();
    for (const sh of projectSheets) {
      const shParents = new Set(sh.rows.map((r) => r.parentId).filter((p) => p != null).map(String));
      let shRead = readerCache.get(String(sh.id));
      if (!shRead) {
        if (sh.id === sheet.id) {
          shRead = read;
        } else {
          const derived = sh.scheduleEnabled ? scheduleSheet(sh) : null;
          shRead = makeValueReader(sh.columns, sh.rows, derived, activeBaseline(sh));
        }
        readerCache.set(String(sh.id), shRead);
      }
      for (const row of sh.rows) {
        if (shParents.has(String(row.id))) continue;
        entries.push(makeSourceEntry(sh, shRead, row));
      }
    }
    return filter(entries);
  }
  const reportId = source.reportId;
  if (!reportId) {
    const parents = new Set(sheet.rows.map((r) => r.parentId).filter((p) => p != null).map(String));
    return filter(
      sheet.rows
        .filter((r) => !parents.has(String(r.id)))
        .map((row) => makeSourceEntry(sheet, read, row)),
    );
  }
  const report = (sheet.reports ?? []).find((r) => r.id === reportId);
  if (!report) {
    notes.push("The report this widget reads is no longer on this schedule.");
    return null;
  }
  const isMultiSheet =
    Boolean(inputs.sheets && inputs.sheets.length > 1) &&
    ((report.sources?.length ?? 0) > 1 || report.sources?.[0]?.kind !== "thisSchedule");
  if (isMultiSheet && inputs.sheets) {
    const projResult = runProjectReport({
      activeSheet: sheet,
      sheets: inputs.sheets,
      report,
      costCodes: inputs.costCodes ?? [],
    });
    if (!projResult.ok) {
      notes.push(projResult.error);
      return null;
    }
    const sheetById = new Map(inputs.sheets.map((sh) => [String(sh.id), sh]));
    const readerCache = new Map<string, ValueReader>([[String(sheet.id), read]]);
    const entries: SourceEntry[] = [];
    for (const line of projResult.lines) {
      if (line.kind !== "row") continue;
      const origin = (line.sheetId && sheetById.get(line.sheetId)) || sheet;
      const row = origin.rows.find((r) => String(r.id) === line.rowId);
      if (!row) continue;
      let originRead = readerCache.get(String(origin.id));
      if (!originRead) {
        const derived = origin.scheduleEnabled ? scheduleSheet(origin) : null;
        originRead = makeValueReader(origin.columns, origin.rows, derived, activeBaseline(origin));
        readerCache.set(String(origin.id), originRead);
      }
      entries.push(makeSourceEntry(origin, originRead, row));
    }
    return filter(entries);
  }
  const result = runReport(sheet, report, read);
  if (!result.ok) {
    notes.push(result.error);
    return null;
  }
  const ids = new Set(result.lines.flatMap((l) => (l.kind === "row" ? [l.rowId] : [])));
  return filter(
    sheet.rows
      .filter((r) => ids.has(r.id))
      .map((row) => makeSourceEntry(sheet, read, row)),
  );
}

export function widgetData(w: Widget, inputs: DashboardInputs): WidgetData {
  const notes: string[] = [];
  const { sheet } = inputs;
  switch (w.kind) {
    case "metric": {
      const col =
        columnByName(sheet, w.column) ??
        inputs.sheets?.map((s) => columnByName(s, w.column)).find((c): c is Column => Boolean(c));
      const rows = sourceRows(w.source, inputs, notes, w.id);
      if (!col) notes.push(`"${w.column}" is not a column in this schedule.`);
      if (!col || !rows) return { kind: "metric", value: "", raw: null, status: "neutral", label: labelOf(w.fn, w.column), trend: null, notes };
      const values = rows.map((entry) => entry.readCell(w.column));
      const value = summarise(w.fn, col, values);
      const raw = rawSummary(w.fn, col, values);
      // ⚠ The trend arrow is added by `withTrend`, against the latest snapshot — see there.
      return { kind: "metric", value, raw, status: statusOf(raw, w.good, w.bad), label: labelOf(w.fn, w.column), trend: null, notes };
    }
    case "chart":
      return chartData(w, inputs, notes);
    case "sCurve": {
      const data = inputs.sCurve(w.unit);
      if (!data) notes.push(COSTING_OFF_NOTE);
      return { kind: "sCurve", data, notes: [...notes, ...(data?.notes ?? [])] };
    }
    case "costSummary":
      return costSummaryData(inputs, w.scope);
    case "earnedValue":
      return earnedValueData(inputs, w.scope);
    case "resourceLoad":
      return resourceLoadData(w.unit, w.resourceId, inputs, w.scope);
    case "report": {
      const report = (sheet.reports ?? []).find((r) => r.id === w.reportId);
      if (!report) notes.push("The report this widget shows is no longer on this schedule.");
      const result = report
        ? runProjectReport({
            activeSheet: sheet,
            sheets: inputs.sheets ?? [sheet],
            report,
            costCodes: inputs.costCodes ?? [],
          })
        : null;
      return { kind: "report", result, notes };
    }
    case "gantt":
      return { kind: "gantt", templateId: w.templateId, notes };
    case "quality":
      return qualityWidgetData(inputs, w.scope);
    case "shortcuts":
      return {
        kind: "shortcuts",
        links: w.links.map((l) => {
          const t = l.target;
          const broken =
            t.kind === "report" && !(sheet.reports ?? []).some((r) => r.id === t.id)
              ? "That report is no longer on this schedule."
              : t.kind === "view" && !inputs.viewIds.includes(t.id)
                ? "That view is no longer on this schedule."
                : null;
          return { label: l.label, target: t, broken };
        }),
        notes,
      };
    case "text":
      return { kind: "text", text: w.text, image: w.image, notes };
    case "designApprovals":
      return designApprovalsData(inputs);
    case "submittalReadiness":
      return submittalReadinessData(inputs);
    case "workbookSummary":
      return workbookSummaryData(inputs);
  }
}

function workbookSummaryData(inputs: DashboardInputs): WidgetData {
  const sheet = inputs.sheet;
  const projectSheets = inputs.sheets && inputs.sheets.length > 0 ? inputs.sheets : [sheet];
  const evalRes = evaluateSheet(sheet, projectSheets);
  const fields = sheet.summaryFields ?? [];

  const fmtVal = (v: string | number | boolean | null, type: string): string => {
    if (v === null || v === undefined || v === "") return "—";
    if (typeof v === "boolean") return v ? "Yes" : "No";
    if (typeof v === "number") {
      if (type === "percent") return `${Math.round(v * 1000) / 10}%`;
      if (type === "currency") {
        const sym = currencySymbol(sheet.cost?.baseCurrency ?? "USD");
        return `${sym}${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      }
      return String(Math.round(v * 10000) / 10000);
    }
    return String(v);
  };

  const kpis = fields.map((f) => {
    const computed = isFormula(f.value);
    const raw = computed ? (summaryFormulaValue(evalRes, f.id) ?? null) : f.value;
    return {
      name: f.name,
      value: fmtVal(raw, f.type),
      raw,
      type: f.type,
      computed,
    };
  });

  const comparison = evaluateSummaryScenarios(sheet, projectSheets);
  const primaryOut = comparison.outputRows[comparison.outputRows.length - 1] ?? null;
  const scenarios =
    primaryOut && comparison.columns.length > 1
      ? comparison.columns.map((col, idx) => ({
          name: col.name,
          primaryKpi: primaryOut.name,
          value: fmtVal(primaryOut.values[idx] ?? null, primaryOut.type),
          delta: primaryOut.deltas[idx] ?? null,
          deltaPct: primaryOut.deltaPcts[idx] ?? null,
        }))
      : [];

  // Extract 5D Cost Split (Labor / Material / Equipment / Subcontractor) from a sibling `5D Cost Split` tab or active columns.
  const costSplit: { label: string; amount: number }[] = [];
  const splitSheet = projectSheets.find((s) => /cost split/i.test(s.name));
  if (splitSheet && splitSheet.columns.length >= 2) {
    const sEval = evaluateSheet(splitSheet, projectSheets);
    const lblCol = splitSheet.columns[0]!;
    const amtCol = splitSheet.columns.find((c) => /amount|cost|value/i.test(c.name)) ?? splitSheet.columns[1]!;
    for (const r of splitSheet.rows) {
      const label = String(r.cells[lblCol.id] ?? "").trim();
      const raw = r.cells[amtCol.id];
      const hasF = isFormula(raw) || ((raw === undefined || raw === null || (typeof raw === "string" && raw === "")) && isFormula(amtCol.formula));
      const v = hasF ? formulaValue(sEval, r.id, amtCol.id) : raw;
      const num = typeof v === "number" ? v : Number(v);
      if (label && Number.isFinite(num) && num > 0) costSplit.push({ label, amount: Math.round(num * 100) / 100 });
    }
  } else {
    const splitNames = ["Labor", "Material", "Equipment", "Subcontractor"] as const;
    for (const nm of splitNames) {
      const col = sheet.columns.find((c) => c.name.trim().toLowerCase() === nm.toLowerCase());
      if (!col) continue;
      let sum = 0;
      for (const r of sheet.rows) {
        const raw = r.cells[col.id];
        const hasF = isFormula(raw) || ((raw === undefined || raw === null || (typeof raw === "string" && raw === "")) && isFormula(col.formula));
        const v = hasF ? formulaValue(evalRes, r.id, col.id) : raw;
        const num = typeof v === "number" ? v : Number(v);
        if (Number.isFinite(num)) sum += num;
      }
      if (sum > 0) costSplit.push({ label: nm, amount: Math.round(sum * 100) / 100 });
    }
  }

  // Extract 6D Embodied Carbon totals (tCO2e / Low-Carbon Alt tCO2e) when carbon columns are present.
  const sumCarbonCol = (col: Column | undefined): number => {
    if (!col) return 0;
    const firstCol = sheet.columns[0];
    let sum = 0;
    for (const r of sheet.rows) {
      if (firstCol && String(r.cells[firstCol.id] ?? "").trim().toUpperCase() === "TOTAL") continue;
      const raw = r.cells[col.id];
      const hasF =
        isFormula(raw) ||
        ((raw === undefined || raw === null || (typeof raw === "string" && raw === "")) && isFormula(col.formula));
      const v = hasF ? formulaValue(evalRes, r.id, col.id) : raw;
      const num = typeof v === "number" ? v : Number(v);
      if (Number.isFinite(num)) sum += num;
    }
    return Math.round(sum * 100) / 100;
  };
  const tCol = sheet.columns.find((c) => /^(tco2e|activecarbontco2e|embodied carbon \(tco2e\))$/i.test(c.name.trim()));
  const kgCol = sheet.columns.find((c) => /^(embodiedcarbonkg|kgco2e|embodied carbon \(kgco2e\))$/i.test(c.name.trim()));
  const lowCCol = sheet.columns.find((c) => /^(lowcarbontco2e|low-carbon alt \(tco2e\))$/i.test(c.name.trim()));
  const totalTCo2e = tCol ? sumCarbonCol(tCol) : kgCol ? Math.round((sumCarbonCol(kgCol) / 1000) * 100) / 100 : 0;
  const lowCarbonVal = lowCCol ? sumCarbonCol(lowCCol) : 0;
  const carbonSummary =
    totalTCo2e > 0
      ? {
          totalTCo2e,
          lowCarbonTCo2e: lowCarbonVal > 0 ? lowCarbonVal : null,
          savedPct:
            lowCarbonVal > 0 && lowCarbonVal < totalTCo2e
              ? Math.round(((totalTCo2e - lowCarbonVal) / totalTCo2e) * 1000) / 10
              : null,
        }
      : undefined;

  const notes: string[] = [];
  if (kpis.length === 0 && costSplit.length === 0 && !carbonSummary) {
    notes.push("Add Sheet Summary variables ([OH&P %]#, [Grand Total Bid]#) or 5D cost columns to populate this card.");
  }
  return {
    kind: "workbookSummary",
    kpis,
    scenarios,
    costSplit,
    ...(carbonSummary ? { carbonSummary } : {}),
    notes,
  };
}

function designApprovalsData(inputs: DashboardInputs): WidgetData {
  const projectSheets = inputs.sheets && inputs.sheets.length > 0 ? inputs.sheets : [inputs.sheet];
  let total = 0;
  let approved = 0;
  let revise = 0;
  let hold = 0;
  let pending = 0;
  let boardCount = 0;

  for (const sh of projectSheets) {
    const cards = sh.moodboard?.cards;
    if (!cards) continue;
    const entries = Object.values(cards).filter((box) => !box.hidden);
    if (entries.length > 0) boardCount += 1;
    for (const box of entries) {
      total += 1;
      if (box.approval === "approved") approved += 1;
      else if (box.approval === "revise") revise += 1;
      else if (box.approval === "hold") hold += 1;
      else pending += 1;
    }
  }

  const approvalRate = total > 0 ? Math.round((approved / total) * 1000) / 1000 : null;
  const notes =
    total === 0
      ? ["No placed Design Board cards yet. Pin concepts or finish boards to track client sign-off."]
      : [`Tracking ${total} placed card${total === 1 ? "" : "s"} across ${boardCount} Design Board${boardCount === 1 ? "" : "s"}.`];

  return {
    kind: "designApprovals",
    total,
    approved,
    revise,
    hold,
    pending,
    approvalRate,
    boardCount,
    notes,
  };
}

function submittalReadinessData(inputs: DashboardInputs): WidgetData {
  const projectSheets = inputs.sheets && inputs.sheets.length > 0 ? inputs.sheets : [inputs.sheet];
  const rows = buildSubmittalPackageIndex(projectSheets);
  let ready = 0;
  let inReview = 0;
  let needsAction = 0;
  let draft = 0;
  const kindCounts = new Map<string, number>();

  for (const r of rows) {
    const state = r.approval.trim() || r.status.trim();
    if (/(revise|reject|hold|overdue|stale|action|blocked)/i.test(state)) needsAction += 1;
    else if (/(approved|issued|final|signed|complete|current|done)/i.test(state)) ready += 1;
    else if (/(review|submitted|pending|waiting|in progress)/i.test(state)) inReview += 1;
    else draft += 1;

    const kind =
      r.companionApp === "draft"
        ? "Draft"
        : r.companionApp === "redline"
          ? "Redline"
          : /\.pdf$/i.test(r.documentName)
            ? "PDF"
            : /\.(dwg|dxf|ifc|rvt)$/i.test(r.documentName)
              ? "CAD / BIM"
              : "Document";
    kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
  }

  const total = rows.length;
  const readyRate = total > 0 ? Math.round((ready / total) * 1000) / 1000 : null;
  const byKind = [...kindCounts.entries()]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));

  const notes =
    total === 0
      ? ["No linked submittals yet. Attach PDFs or link Draft/Redline documents from the Documents panel."]
      : [`Aggregated from ${total} linked project submittal${total === 1 ? "" : "s"}.`];

  return {
    kind: "submittalReadiness",
    total,
    ready,
    inReview,
    needsAction,
    draft,
    readyRate,
    buckets: [
      { label: "Ready / Issued", count: ready, tone: "good" },
      { label: "In Review", count: inReview, tone: "warn" },
      { label: "Needs Action", count: needsAction, tone: "bad" },
      { label: "Draft", count: draft, tone: "neutral" },
    ],
    byKind,
    notes,
  };
}

function qualityWidgetData(
  inputs: DashboardInputs,
  scope: "activeSheet" | "allProjectSheets" = "activeSheet",
): WidgetData {
  const { sheet } = inputs;
  if (scope !== "allProjectSheets" || !inputs.sheets || inputs.sheets.length <= 1) {
    const notes: string[] = [];
    if (!inputs.quality) notes.push("This sheet has no schedule, so there is nothing to check.");
    return { kind: "quality", summary: inputs.quality, notes };
  }
  const perSheet: { sheet: Sheet; summary: QualitySummary }[] = [];
  for (const sh of inputs.sheets) {
    if (!sh.scheduleEnabled) continue;
    let summary: QualitySummary | null = null;
    if (sh.id === sheet.id && inputs.quality) {
      summary = inputs.quality;
    } else if (inputs.qualityOfSheet) {
      summary = inputs.qualityOfSheet(sh);
    } else {
      const derived = scheduleSheet(sh);
      const checks = qualityChecksFor(sh, derived, { highDays: 20, tolerancePercent: 5, checksSkipped: [] });
      const score = checks ? qualityScore(checks) : null;
      if (checks && score) {
        summary = {
          passed: score.passed,
          failed: score.failed,
          notApplicable: score.notApplicable,
          checks: checks.map((c) => ({ name: `${c.ref} ${c.name}`, status: c.status, ...(c.note ? { detail: c.note } : {}) })),
        };
      }
    }
    if (summary) perSheet.push({ sheet: sh, summary });
  }
  if (perSheet.length === 0) {
    return { kind: "quality", summary: null, notes: ["No scheduled sheets in this project."] };
  }
  const passed = perSheet.reduce((s, x) => s + x.summary.passed, 0);
  const failed = perSheet.reduce((s, x) => s + x.summary.failed, 0);
  const notApplicable = perSheet.reduce((s, x) => s + x.summary.notApplicable, 0);
  const mergedChecks = perSheet.flatMap((x) =>
    x.summary.checks.slice(0, 6).map((c) => ({
      ...c,
      name: `${x.sheet.name}: ${c.name}`,
    })),
  );
  return {
    kind: "quality",
    summary: { passed, failed, notApplicable, checks: mergedChecks },
    notes: [`Portfolio rollup across ${perSheet.length} scheduled sheet${perSheet.length === 1 ? "" : "s"}.`],
  };
}

/** Said on every resource-load widget: §7.5 is cross-project by default, and this is not. */
export const LOAD_SCOPE_NOTE = "This schedule only — load from other projects sharing these people is not included.";

/**
 * §7.5's heatmap for this schedule. ⛔ Every cell is READ from the resource-load reading the chart
 * under the Gantt and levelling use; nothing is summed here.
 */
function resourceLoadData(
  unit: LoadUnit,
  resourceId: string | null,
  inputs: DashboardInputs,
  scope: "activeSheet" | "allProjectSheets" = "activeSheet",
): WidgetData {
  const empty = { kind: "resourceLoad" as const, unit, periods: [], resources: [] };
  const got = inputs.resourceLoad?.(unit, resourceId, scope) ?? { blocked: "Resource load cannot be shown here." };
  if ("blocked" in got) return { ...empty, off: got.blocked, notes: [] };
  const { result } = got;
  const notes: string[] = [
    scope === "allProjectSheets"
      ? "All project sheets — combined load across every resourced schedule sharing this pool."
      : LOAD_SCOPE_NOTE,
  ];
  if (resourceId && !result.series.length) notes.push("The resource this widget shows has no load on this schedule — it is assigned to no work still to do, or is no longer in the pool. Edit the widget to choose another.");
  const all = result.series[0]?.buckets ?? [];
  const shown = all.slice(0, RESOURCE_LOAD_MAX_PERIODS);
  // ⚠ Invariant 8 — a widget that stops early says so, and how to see the rest.
  if (all.length > shown.length) notes.push(`Showing the first ${shown.length} of ${all.length} periods — choose a longer period to see the whole programme.`);
  if (result.series.some((s) => s.indeterminateDays > 0)) notes.push("Some days cannot be measured: an assignment is in hours and its resource has no hours per day. They are never shown as over capacity.");
  return {
    ...empty,
    off: null,
    periods: shown.map((b) => ({ label: bucketLabel(unit, b.start), start: b.start, end: b.end })),
    resources: result.series.map((s) => ({
      id: s.resourceId,
      name: s.name ?? "Unknown resource",
      peak: s.peak,
      overDays: s.overDays,
      cells: s.buckets.slice(0, shown.length).map((b) => ({
        peak: b.peak,
        capacity: b.capacity,
        over: b.over,
        overDays: b.overDays.length,
        personDays: b.personDays,
        indeterminate: b.indeterminateDays > 0,
      })),
    })),
    notes,
  };
}

/**
 * A heatmap cell's shade, for both renderers: how far over (red, deeper the further) or how
 * full (the neutral series colour, deeper the fuller). §7.5's "coloured by severity". `null` for
 * an idle cell, which is left unpainted.
 */
export function loadSeverity(cell: Pick<LoadCell, "peak" | "capacity" | "over">): { tone: "over" | "load"; strength: number } | null {
  if (cell.peak <= 0) return null;
  const ratio = cell.capacity > 0 ? cell.peak / cell.capacity : 2;
  if (cell.over) return { tone: "over", strength: Math.min(1, 0.45 + (ratio - 1) * 0.55) };
  return { tone: "load", strength: Math.min(0.6, 0.12 + ratio * 0.45) };
}

/**
 * Money as the grid writes it — through the Total cost column's own format, so the tile and the
 * cell beside it print one figure the same way. A sheet without that column still gets a currency.
 */
function moneyOf(sheet: DashboardInputs["sheet"]): (v: number | null) => string {
  const col = sheet.columns.find((c) => c.system === "cost");
  const baseCurrency = sheet.cost?.baseCurrency ?? "USD";
  const opts = col?.options ?? {};
  const existingSymbol = typeof opts.symbol === "string" && opts.symbol ? opts.symbol : undefined;
  const existingCurrency = typeof opts.currency === "string" && opts.currency.trim() ? opts.currency.trim() : undefined;
  const fallbackSymbol =
    existingSymbol ??
    (existingCurrency
      ? currencySymbol(existingCurrency)
      : !col || baseCurrency !== "USD"
        ? currencySymbol(baseCurrency)
        : "");
  const effectiveCol = {
    type: col?.type ?? "currency",
    options: {
      ...opts,
      currency: existingCurrency ?? baseCurrency,
      ...(fallbackSymbol ? { symbol: fallbackSymbol } : {}),
    },
  } as unknown as Column;
  return (v) => (v === null ? "" : formatCell(v as never, effectiveCol));
}

/**
 * Why the programme's earned value has nothing to say, in words a person can act on — or nothing.
 * ⚠ The rows' own reasons are per ROW ("this row is not in the baseline"); a tile needs the one
 * that applies to the whole programme, so the two whole-programme causes are named here.
 */
function earnedValueBlockers(sheet: DashboardInputs["sheet"]): string[] {
  const out: string[] = [];
  if (!sheet.schedule?.dataDate) out.push("No data date is set, so nothing can be measured yet — set one from Schedule ▸ Set the data date….");
  if (!activeBaseline(sheet)) out.push("No baseline has been taken, so there is no budget to measure against — take one from Schedule ▸ Baselines ▸ Take a baseline….");
  return out;
}

/**
 * §8.1's cost summary. ⛔ Every figure is READ: earned value from `projectEarnedValue` (the reader
 * `cost.earnedValue` and the S-curve share) and the plan's total from the grid's own cost map.
 */
function sumNullable(vals: (number | null)[]): number | null {
  const nums = vals.filter((v): v is number => v !== null && Number.isFinite(v));
  return nums.length > 0 ? nums.reduce((a, b) => a + b, 0) : null;
}

function costSummaryData(
  inputs: DashboardInputs,
  scope: "activeSheet" | "allProjectSheets" = "activeSheet",
): WidgetData {
  const { sheet } = inputs;
  const dataDate = sheet.schedule?.dataDate ?? null;
  if (scope === "allProjectSheets" && inputs.sheets && inputs.sheets.length > 1) {
    const costSheets = inputs.sheets.filter((sh) => sh.costingEnabled);
    if (costSheets.length === 0) {
      return { kind: "costSummary", off: COSTING_OFF_NOTE, dataDate, figures: null, notes: [] };
    }
    const money = moneyOf(sheet);
    const evList = costSheets.map((sh) => projectEarnedValue(sh, sh.cost?.eacFormula ?? "cpi").project);
    const schedList = costSheets.map((sh) =>
      sh.id === sheet.id
        ? inputs.scheduledCost ?? { total: null, indeterminate: 0 }
        : inputs.scheduledCostOfSheet?.(sh) ?? { total: null, indeterminate: 0 },
    );
    const bac = sumNullable(evList.map((e) => e.bac));
    const pv = sumNullable(evList.map((e) => e.pv));
    const ev = sumNullable(evList.map((e) => e.ev));
    const ac = sumNullable(evList.map((e) => e.ac));
    const scheduledTotal = sumNullable(schedList.map((s) => s.total));
    const fig = (key: CostFigure["key"], label: string, raw: number | null): CostFigure => ({
      key,
      label,
      value: money(raw),
      raw,
    });
    const notes = [`Portfolio rollup across ${costSheets.length} costing-enabled sheet${costSheets.length === 1 ? "" : "s"}.`];
    return {
      kind: "costSummary",
      off: null,
      dataDate,
      figures: [
        fig("bac", "Budget at completion (baseline cost)", bac),
        fig("scheduled", "Total cost (current plan)", scheduledTotal),
        fig("pv", "Planned value to the data date", pv),
        fig("ev", "Earned value", ev),
        fig("ac", "Actual cost", ac),
      ],
      notes,
    };
  }
  if (!sheet.costingEnabled) return { kind: "costSummary", off: COSTING_OFF_NOTE, dataDate, figures: null, notes: [] };
  const money = moneyOf(sheet);
  const p = projectEarnedValue(sheet, sheet.cost?.eacFormula ?? "cpi").project;
  const scheduled = inputs.scheduledCost ?? { total: null, indeterminate: 0 };
  const notes = earnedValueBlockers(sheet);
  const blocked = notes.length > 0;
  if (scheduled.total === null) notes.push("No row is priced yet — give rows a fixed cost, a quantity and a unit rate, or a resource with a rate.");
  else if (scheduled.indeterminate > 0) {
    notes.push(`${scheduled.indeterminate} row${scheduled.indeterminate === 1 ? "'s" : "s'"} cost could not be fully worked out, so the total cost is a minimum.`);
  }
  if (!blocked) {
    if (p.bac === null) notes.push("The baseline captured no cost, so there is no budget at completion — take a new baseline once rows are priced.");
    else if (p.ev === null) notes.push("No row has a % Physical yet, so nothing is earned — earned value is measured on % Physical, never on the duration percentage.");
    if (p.ac === null) notes.push("No actual cost has been entered, so actual cost cannot be shown.");
    notes.push(...p.missing);
  }
  const fig = (key: CostFigure["key"], label: string, raw: number | null): CostFigure => ({ key, label, value: money(raw), raw });
  const cc = inputs.changeControl && inputs.changeControl.sheetCount > 0 ? inputs.changeControl : null;
  if (cc) {
    const rev = evaluateBudgetRevision(p.bac ?? 0, cc);
    notes.push(
      `Approved budget changes and commitments reflect ${cc.sheetCount} Change Control sheet${cc.sheetCount === 1 ? "" : "s"} (${cc.baseCurrency}).`,
    );
    if (cc.missingRates.length > 0) {
      notes.push(`Missing exchange rate for ${cc.missingRates.join(", ")} in Change Control lines.`);
    }
    return {
      kind: "costSummary",
      off: null,
      dataDate,
      figures: [
        fig("bac", "Budget at completion (baseline cost)", p.bac),
        fig("approvedDelta", "Approved budget changes", rev.approvedBudgetDelta),
        fig("revisedBac", "Revised budget (BAC)", p.bac !== null ? rev.revisedBac : null),
        fig("pendingDelta", "Pending changes", rev.pendingBudgetDelta),
        fig("committed", "Committed (Change Control)", rev.committedTotal),
        fig("scheduled", "Total cost (current plan)", scheduled.total),
        fig("pv", "Planned value to the data date", p.pv),
        fig("ev", "Earned value", p.ev),
        fig("ac", "Actual cost", p.ac),
      ],
      notes,
    };
  }
  // ⚠ Budget and Committed are Record's figures (approved budget, placed orders). Nothing here
  //   reads Record, so they are SAID to be absent rather than shown as blanks that look like zero.
  notes.push("Approved budget and committed cost are kept in Amalgative Record, which is not connected to this schedule, so neither is shown.");
  return {
    kind: "costSummary",
    off: null,
    dataDate,
    figures: [
      fig("bac", "Budget at completion (baseline cost)", p.bac),
      fig("scheduled", "Total cost (current plan)", scheduled.total),
      fig("pv", "Planned value to the data date", p.pv),
      fig("ev", "Earned value", p.ev),
      fig("ac", "Actual cost", p.ac),
    ],
    notes,
  };
}

/** A CPI or SPI: below 1 is over cost (or behind), and is red. */
function indexOf(raw: number | null): PerformanceIndex {
  return { value: raw === null ? "" : raw.toFixed(2), raw, status: raw === null ? "neutral" : raw < 1 ? "bad" : "good" };
}

/**
 * §8.5's CPI and SPI with the EAC — and the formula NAMED, from the programme's own setting, on
 * every result including a blank one ("an unlabelled EAC is a number three people will compute
 * three ways").
 */
function earnedValueData(
  inputs: DashboardInputs,
  scope: "activeSheet" | "allProjectSheets" = "activeSheet",
): WidgetData {
  const { sheet } = inputs;
  const dataDate = sheet.schedule?.dataDate ?? null;
  const activeFormula = sheet.cost?.eacFormula ?? "cpi";
  const pev = projectEarnedValue(sheet, activeFormula);
  const named = { formula: pev.formula, formulaLabel: pev.formulaLabel };
  if (scope === "allProjectSheets" && inputs.sheets && inputs.sheets.length > 1) {
    const costSheets = inputs.sheets.filter((sh) => sh.costingEnabled);
    if (costSheets.length === 0) {
      return { kind: "earnedValue", off: COSTING_OFF_NOTE, dataDate, cpi: null, spi: null, eac: null, vac: null, ...named, notes: [] };
    }
    const money = moneyOf(sheet);
    const evList = costSheets.map((sh) => projectEarnedValue(sh, activeFormula).project);
    const bac = sumNullable(evList.map((e) => e.bac));
    const pv = sumNullable(evList.map((e) => e.pv));
    const ev = sumNullable(evList.map((e) => e.ev));
    const ac = sumNullable(evList.map((e) => e.ac));
    const cpiRaw = ev !== null && ac !== null && ac > 0 ? ev / ac : null;
    const spiRaw = ev !== null && pv !== null && pv > 0 ? ev / pv : null;
    const eacRaw = bac !== null && cpiRaw !== null && cpiRaw > 0 ? bac / cpiRaw : null;
    const vacRaw = bac !== null && eacRaw !== null ? bac - eacRaw : null;
    return {
      kind: "earnedValue",
      off: null,
      dataDate,
      cpi: indexOf(cpiRaw),
      spi: indexOf(spiRaw),
      eac: { value: money(eacRaw), raw: eacRaw },
      vac: { value: money(vacRaw), raw: vacRaw },
      ...named,
      notes: [`Portfolio rollup across ${costSheets.length} costing-enabled sheet${costSheets.length === 1 ? "" : "s"}.`],
    };
  }
  if (!sheet.costingEnabled) return { kind: "earnedValue", off: COSTING_OFF_NOTE, dataDate, cpi: null, spi: null, eac: null, vac: null, ...named, notes: [] };
  const p = pev.project;
  const money = moneyOf(sheet);
  const notes = earnedValueBlockers(sheet);
  if (!notes.length) {
    if (p.cpi === null) {
      notes.push(
        p.ev === null
          ? "Nothing is earned yet (no % Physical), so CPI cannot be worked out."
          : p.ac === null
            ? "No actual cost has been entered, so CPI cannot be worked out."
            : "Nothing has been spent yet, so CPI cannot be worked out.",
      );
    }
    if (p.spi === null) notes.push(p.ev === null ? "Nothing is earned yet (no % Physical), so SPI cannot be worked out." : "Nothing was planned by the data date, so SPI cannot be worked out.");
    notes.push(...p.missing);
  }
  return {
    kind: "earnedValue",
    off: null,
    dataDate,
    cpi: indexOf(p.cpi),
    spi: indexOf(p.spi),
    eac: { value: money(p.eac), raw: p.eac },
    vac: { value: money(p.vac), raw: p.vac },
    ...named,
    notes,
  };
}

function labelOf(fn: ReportSummaryFn, column: string): string {
  const word = { count: "Count", sum: "Total", average: "Average", min: "Lowest", max: "Highest", earliest: "Earliest", latest: "Latest", worst: "Worst" }[fn];
  return `${word} ${column}`;
}

/** The metric as a NUMBER, for §12.2's conditional colour — or null for a date or text. */
function rawSummary(fn: ReportSummaryFn, col: Column, values: unknown[]): number | null {
  const present = values.filter((v) => v !== null && v !== undefined && v !== "");
  if (fn === "count") return present.length;
  const nums = numericSummaryValues(col, present);
  if (!nums.length || fn === "earliest" || fn === "latest") return null;
  switch (fn) {
    case "sum":
      return nums.reduce((a, b) => a + b, 0);
    case "average":
      return nums.reduce((a, b) => a + b, 0) / nums.length;
    case "min":
      return Math.min(...nums);
    case "max":
      return Math.max(...nums);
    case "worst":
      if (col.system === "totalFloat" || col.system === "freeFloat") return Math.min(...nums);
      if (col.system === "startVariance" || col.system === "finishVariance") return Math.max(...nums);
      return null;
  }
}

/**
 * §12.2's "conditional colour". `bad` and `good` are thresholds in the metric's own units, and
 * which side is bad is read from their ORDER: `bad` above `good` means higher is worse (cost,
 * variance); `bad` below `good` means lower is worse (float). One of them alone colours one side.
 */
export function statusOf(raw: number | null, good: number | null, bad: number | null): "good" | "bad" | "neutral" {
  if (raw === null) return "neutral";
  const higherIsWorse = good !== null && bad !== null ? bad > good : null;
  if (bad !== null) {
    if (higherIsWorse === false ? raw <= bad : raw >= bad) return "bad";
  }
  if (good !== null) {
    if (higherIsWorse === false ? raw >= good : higherIsWorse === true ? raw <= good : raw >= good) return "good";
  }
  return "neutral";
}

function chartData(w: Extract<Widget, { kind: "chart" }>, inputs: DashboardInputs, notes: string[]): WidgetData {
  const { sheet } = inputs;
  const empty: WidgetData = { kind: "chart", chart: w.chart, labels: [], series: [], points: [], notes };
  const rows = sourceRows(w.source, inputs, notes, w.id);
  const findCol = (name: string) =>
    columnByName(sheet, name) ??
    rows?.map((e) => e.colNamed(name)).find((c): c is Column => Boolean(c));
  const cat = findCol(w.category);
  const val = findCol(w.value);
  if (!cat) notes.push(`"${w.category}" is not a column in this schedule.`);
  if (!val && w.fn !== "count") notes.push(`"${w.value}" is not a column in this schedule.`);
  if (!rows || !cat || (!val && w.fn !== "count")) return empty;

  if (w.chart === "scatter") {
    const points = rows.flatMap((entry) => {
      const x = numberOf(entry.readCell(w.category));
      const y = val ? numberOf(entry.readCell(w.value)) : NaN;
      return Number.isFinite(x) && Number.isFinite(y)
        ? [{ x, y, label: String(entry.row.cells[sheet.columns[0]?.id ?? ""] ?? entry.readCell("Task Name") ?? "") }]
        : [];
    });
    const skipped = rows.length - points.length;
    if (skipped > 0) notes.push(`${skipped} row${skipped === 1 ? "" : "s"} left out: a scatter needs a number on both axes.`);
    return { ...empty, points };
  }

  const text = (entry: SourceEntry, colName: string, fallbackCol: Column) => {
    const col = entry.colNamed(colName) ?? fallbackCol;
    return formatCell((entry.readCell(colName) ?? null) as never, col) || "(blank)";
  };
  const labels = [...new Set(rows.map((e) => text(e, w.category, cat)))];
  const seriesCol = w.chart === "stacked" && w.series ? findCol(w.series) : undefined;
  if (w.chart === "stacked" && w.series && !seriesCol) notes.push(`"${w.series}" is not a column in this schedule.`);
  const seriesNames = seriesCol ? [...new Set(rows.map((e) => text(e, w.series!, seriesCol)))] : [w.value];
  const series = seriesNames.map((name) => ({
    name,
    values: labels.map((label) =>
      aggregate(
        w.fn,
        // ⚠ A chart's COUNT counts ROWS ("tasks by trade"), whatever the value column holds — a
        //   row with a blank budget is still a task. (A report summary's count counts VALUES.)
        rows
          .filter((e) => text(e, w.category, cat) === label && (!seriesCol || text(e, w.series!, seriesCol) === name))
          .map((e) => (val && w.fn !== "count" ? e.readCell(w.value) : 1)),
      ),
    ),
  }));
  if (w.fn !== "count" && series.every((s) => s.values.every((v) => v === 0)) && rows.length > 0) {
    notes.push(`"${w.value}" holds no numbers to ${w.fn} — every bar is zero.`);
  }
  return { ...empty, labels, series };
}

/**
 * A cell as a number, or NaN when it holds none. ⚠ A CLEARED cell is `null` (the grid's `coerce` stores an emptied
 * number as null) and `Number(null)` is 0 — so a bare `Number` plotted a cleared budget at zero and averaged it in as
 * one, while a cell never typed in (`undefined` → NaN) was left out. Found by the 0.6.2 mutation sweep.
 */
const numberOf = (v: unknown): number => (v === null || v === undefined || v === "" ? NaN : Number(v));

export function aggregate(fn: ChartFn, values: unknown[]): number {
  if (fn === "count") return values.filter((v) => v !== null && v !== undefined && v !== "").length;
  const nums = values.map(numberOf).filter((n) => Number.isFinite(n));
  if (!nums.length) return 0;
  switch (fn) {
    case "sum":
      return nums.reduce((a, b) => a + b, 0);
    case "average":
      return nums.reduce((a, b) => a + b, 0) / nums.length;
    case "min":
      return Math.min(...nums);
    case "max":
      return Math.max(...nums);
  }
}

/**
 * §12.2's trend arrow, against §12.3's latest snapshot of the SAME dashboard (matched by widget
 * id). ⚠ No snapshot, or a widget the snapshot did not have, is SAID — an arrow drawn against
 * nothing would be a trend invented from a single number.
 */
function withTrend(d: WidgetData, previous: WidgetData | undefined, since: string | undefined): WidgetData {
  if (d.kind !== "metric") return d;
  if (!since) return { ...d, notes: [...d.notes, "No trend yet — take a snapshot of this dashboard, and the next one shows the change since."] };
  if (!previous || previous.kind !== "metric" || previous.raw === null || d.raw === null) {
    return { ...d, notes: [...d.notes, `No trend — "${since}" has no comparable value for this widget.`] };
  }
  const delta = d.raw - previous.raw;
  return { ...d, trend: { direction: delta > 0 ? "up" : delta < 0 ? "down" : "flat", delta, since, text: deltaText(delta, d.value) } };
}

/**
 * The change, written the way the value above it is — its symbol, its grouping, its decimals.
 * ⚠ Found by the docs capture: "26,900.00" over "▲ +14300" reads as two different numbers.
 * Taken FROM the formatted value rather than re-derived from the column, so the two cannot disagree.
 */
export function deltaText(delta: number, value: string, bcp47 = "en-US"): string {
  const decimals = value.match(/\.(\d+)\D*$/)?.[1].length ?? 0;
  const symbol = value.match(/^[^\d-]*/)?.[0] ?? "";
  // ⚠ A percent is stored 0–1 and SHOWN ×100 (`model/coerce.ts` formatCell) — the change must be too.
  const percent = value.endsWith("%");
  const body = Math.abs(percent ? delta * 100 : delta).toLocaleString(bcp47, { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: value.includes(",") });
  return `${delta > 0 ? "+" : delta < 0 ? "−" : "±"}${symbol}${body}${percent ? "%" : ""}`;
}
