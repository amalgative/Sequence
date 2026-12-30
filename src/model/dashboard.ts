import { z } from "zod";
import { idSchema } from "./ids";
import { REPORT_SUMMARY_FNS } from "./report";

/**
 * §12.2 — a **dashboard**: a grid of widgets over this schedule.
 *
 * ⛔ Owner's rulings, 2026-09-23: **all eight** of §12.2's widgets, shipping in **0.6.2** alongside
 * §12.1's reports; and a widget **prints as SVG and draws on screen with a chart library** — so it is DATA here, and
 * two renderers draw it: `ui/DashboardView.tsx` on screen (Chart.js for charts) and
 * `output/dashboardPage.ts` for PDF/SVG/PNG, through the plotter's own drawing ops. The data is
 * computed ONCE (`engine/dashboard.ts`) so the screen and the page cannot disagree about a number.
 *
 * ⚠ **Scope as §12.1's**: "per project or per portfolio" — this is one schedule's dashboard until
 * `plan.md` D20 says what a Project is. Every source is this schedule or one of its reports.
 *
 * ⚠ **Per-viewer permissions (§12.2's last paragraph) are server-side** (invariant 6) and there is
 * no server until Phase 4: a dashboard here shows what the schedule holds, and says so.
 *
 * ⚠ Saved on the sheet, like views and reports, so it travels with the file. It shares file
 * schema 7 with reports: no release has written 7 yet, so one bump covers both.
 */

export const CHART_TYPES = ["bar", "column", "stacked", "line", "area", "pie", "donut", "scatter"] as const;
export type ChartType = (typeof CHART_TYPES)[number];
export const CHART_FNS = ["count", "sum", "average", "min", "max"] as const;
export type ChartFn = (typeof CHART_FNS)[number];
export const PERIOD_UNITS = ["week", "month", "quarter"] as const;
/** The resource-load widget's periods — §7.5's "day, week or month granularity". */
export const RESOURCE_LOAD_UNITS = ["day", "week", "month"] as const;
/** Resource load scope: active sheet or aggregated across every scheduled sheet in the project. */
export const RESOURCE_LOAD_SCOPES = ["activeSheet", "allProjectSheets"] as const;
export type ResourceLoadScope = (typeof RESOURCE_LOAD_SCOPES)[number];

const base = {
  id: idSchema("widget"),
  title: z.string().default(""),
  /** How many grid columns the widget spans. */
  span: z.number().int().min(1).max(4).default(1),
};

/** Where a widget's rows come from: the whole schedule, a saved report's rows, or all project sheets. */
const Source = z.object({ reportId: z.string().nullable().default(null), allProjectSheets: z.boolean().optional() }).strict();

export const WidgetSchema = z.discriminatedUnion("kind", [
  z
    .object({
      ...base,
      kind: z.literal("metric"),
      source: Source.default({ reportId: null }),
      column: z.string(),
      fn: z.enum(REPORT_SUMMARY_FNS),
      /** §12.2's "conditional colour": red at or beyond `bad`, green at or beyond `good`. */
      good: z.number().nullable().default(null),
      bad: z.number().nullable().default(null),
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal("chart"),
      chart: z.enum(CHART_TYPES),
      source: Source.default({ reportId: null }),
      /** The category axis (or slice), a column name. For `scatter`, the X value column. */
      category: z.string(),
      /** The value, a column name; `count` needs none that is numeric. For `scatter`, the Y column. */
      value: z.string(),
      fn: z.enum(CHART_FNS).default("sum"),
      /** `stacked` only: the column whose values split each bar. */
      series: z.string().nullable().default(null),
    })
    .strict(),
  z.object({ ...base, kind: z.literal("sCurve"), unit: z.enum(PERIOD_UNITS).default("month") }).strict(),
  /**
   * §8.1's "§12's cost widgets" — the programme's money at the data date: budget at completion,
   * the plan's total cost, planned, earned and actual. ⚠ No settings: every figure is the one
   * `cost.earnedValue` and the Total cost column already report.
   */
  z.object({ ...base, kind: z.literal("costSummary"), scope: z.enum(RESOURCE_LOAD_SCOPES).optional() }).strict(),
  /**
   * §8.5's CPI and SPI, with the EAC and the formula that produced it named. ⚠ The formula is
   * NOT a widget setting: it is the programme's (`sheet.cost.eacFormula`, owner's ruling
   * 2026-08-13), so a dashboard cannot quote a different forecast from the panel beside it.
   */
  z.object({ ...base, kind: z.literal("earnedValue"), scope: z.enum(RESOURCE_LOAD_SCOPES).optional() }).strict(),
  /**
   * §7.5's heatmap for THIS schedule — resources down, periods across, each cell the busiest
   * day's load against capacity, over-allocation coloured by severity with the figure shown.
   * ⚠ `scope: "allProjectSheets"` aggregates shared resources across sibling sheets in the project.
   * ⚠ Read from `engine/resourceLoad.ts`, the reading levelling uses — a red cell is a day
   * levelling would act on. `resourceId` null = every resource the schedule assigns.
   */
  z
    .object({
      ...base,
      kind: z.literal("resourceLoad"),
      unit: z.enum(RESOURCE_LOAD_UNITS).default("week"),
      resourceId: z.string().nullable().default(null),
      scope: z.enum(RESOURCE_LOAD_SCOPES).optional(),
    })
    .strict(),
  z.object({ ...base, kind: z.literal("report"), reportId: z.string() }).strict(),
  z
    .object({
      ...base,
      kind: z.literal("gantt"),
      /** An output template's id (§12.5); none = the first. Its timescale is the widget's. */
      templateId: z.string().nullable().default(null),
    })
    .strict(),
  z.object({ ...base, kind: z.literal("quality"), scope: z.enum(RESOURCE_LOAD_SCOPES).optional() }).strict(),
  z
    .object({
      ...base,
      kind: z.literal("shortcuts"),
      links: z
        .array(
          z
            .object({
              label: z.string().min(1),
              target: z.discriminatedUnion("kind", [
                z.object({ kind: z.literal("report"), id: z.string() }).strict(),
                z.object({ kind: z.literal("view"), id: z.string() }).strict(),
                z.object({ kind: z.literal("url"), url: z.string().url() }).strict(),
              ]),
            })
            .strict(),
        )
        .default([]),
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal("text"),
      text: z.string().default(""),
      /** §12.2's "rich text / image": a logo or photo, as a URL or a data URL. */
      image: z.string().nullable().default(null),
    })
    .strict(),
  z.object({ ...base, kind: z.literal("designApprovals") }).strict(),
  z.object({ ...base, kind: z.literal("submittalReadiness") }).strict(),
  z.object({ ...base, kind: z.literal("workbookSummary") }).strict(),
]);
export type Widget = z.infer<typeof WidgetSchema>;
export type WidgetKind = Widget["kind"];

export const DashboardSchema = z
  .object({
    id: idSchema("dashboard"),
    name: z.string().min(1),
    description: z.string().optional(),
    /** Grid columns; widgets flow left to right and wrap. */
    columns: z.number().int().min(1).max(4).default(3),
    widgets: z.array(WidgetSchema).default([]),
    createdAt: z.string().optional(),
  })
  .strict();
export type Dashboard = z.infer<typeof DashboardSchema>;

export function uniqueDashboardName(base: string, existingNames: readonly string[]): string {
  const taken = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  let name = base;
  let suffix = 2;
  while (taken.has(name.toLowerCase())) {
    name = `${base} ${suffix}`;
    suffix += 1;
  }
  return name;
}

export interface StarterSheetHint {
  scheduleEnabled?: boolean;
  columns: readonly { name: string; type: string; system?: string; hidden?: boolean; options?: Record<string, unknown> }[];
}

const INTERNAL_CATEGORY_SYSTEM_COLS = new Set(["durationType", "constraintType", "lagType", "percentCompleteType"]);

function pickCategoryCol(sheet: StarterSheetHint): string {
  // Inline check avoids a module cycle: sheet -> dashboard -> dropdownValues -> sheet.
  const isCandidate = (c: StarterSheetHint["columns"][number]) =>
    !c.hidden && (!c.system || !INTERNAL_CATEGORY_SYSTEM_COLS.has(c.system));
  const preferred = ["phase", "status", "discipline", "priority", "stage", "category", "assignee", "owner"];
  for (const want of preferred) {
    const hit = sheet.columns.find((c) => isCandidate(c) && c.type === "dropdown" && c.name.trim().toLowerCase() === want);
    if (hit) return hit.name;
  }
  const dropdown = sheet.columns.find((c) => isCandidate(c) && c.type === "dropdown" && c.options?.multiSelect !== true);
  if (dropdown) return dropdown.name;
  const tag = sheet.columns.find((c) => isCandidate(c) && c.type === "dropdown");
  if (tag) return tag.name;
  const contact = sheet.columns.find((c) => isCandidate(c) && c.type === "contact");
  if (contact) return contact.name;
  const sym = sheet.columns.find((c) => isCandidate(c) && c.type === "symbol");
  if (sym) return sym.name;
  return sheet.columns[0]?.name ?? "Task Name";
}

function pickColName(sheet: StarterSheetHint, predicate: (c: StarterSheetHint["columns"][number]) => boolean, fallback: string): string {
  return sheet.columns.find(predicate)?.name ?? fallback;
}

export type DashboardDraftSpec = {
  name: string;
  columns: number;
  widgets: Record<string, unknown>[];
};

/** Build a 1-click Executive Summary dashboard adapted to the active sheet's columns. */
export function executiveSummaryStarterDraft(
  sheet: StarterSheetHint,
  existingNames: readonly string[],
): DashboardDraftSpec {
  const titleCol = sheet.columns[0]?.name ?? "Task Name";
  const catCol = pickCategoryCol(sheet);
  const pctCol = pickColName(sheet, (c) => c.system === "percentCompleteDuration" || c.type === "percent", titleCol);
  const durCol = pickColName(sheet, (c) => c.system === "duration" || c.type === "duration", titleCol);
  const budgetCol = sheet.columns.find((c) => c.type === "currency")?.name ?? null;

  const widgets: Record<string, unknown>[] = [
    { kind: "metric", title: "Total tasks", span: 1, column: titleCol, fn: "count", source: { reportId: null }, good: null, bad: null },
  ];
  if (sheet.scheduleEnabled) {
    widgets.push({ kind: "metric", title: "Average % Complete", span: 1, column: pctCol, fn: "average", source: { reportId: null }, good: 0.75, bad: 0.25 });
    widgets.push({ kind: "metric", title: "Total Duration", span: 1, column: durCol, fn: "sum", source: { reportId: null }, good: null, bad: null });
    widgets.push({ kind: "chart", title: `Tasks by ${catCol}`, span: 2, chart: "column", category: catCol, value: titleCol, fn: "count", source: { reportId: null }, series: null });
    widgets.push({ kind: "quality", title: "Schedule quality", span: 1 });
    widgets.push({ kind: "gantt", title: "Schedule overview", span: 3, templateId: null });
  } else {
    widgets.push({ kind: "metric", title: `Completed / ${catCol}`, span: 1, column: catCol, fn: "count", source: { reportId: null }, good: null, bad: null });
    if (budgetCol) {
      widgets.push({ kind: "metric", title: `Total ${budgetCol}`, span: 1, column: budgetCol, fn: "sum", source: { reportId: null }, good: null, bad: null });
    }
    widgets.push({ kind: "chart", title: `Items by ${catCol}`, span: 2, chart: "column", category: catCol, value: titleCol, fn: "count", source: { reportId: null }, series: null });
    widgets.push({ kind: "text", title: "Summary notes", span: 1, text: "Click any bar in a chart to cross-filter matching items.", image: null });
  }

  return {
    name: uniqueDashboardName("Executive Summary", existingNames),
    columns: 3,
    widgets,
  };
}

/** Build a Schedule Health & Resource Utilization starter dashboard. */
export function scheduleHealthStarterDraft(
  sheet: StarterSheetHint,
  existingNames: readonly string[],
): DashboardDraftSpec {
  const titleCol = sheet.columns[0]?.name ?? "Task Name";
  const critCol = pickColName(sheet, (c) => c.system === "critical", pickCategoryCol(sheet));
  const floatCol = pickColName(sheet, (c) => c.system === "totalFloat", pickCategoryCol(sheet));
  return {
    name: uniqueDashboardName("Schedule Health & Resources", existingNames),
    columns: 3,
    widgets: [
      { kind: "quality", title: "Schedule quality checks", span: 1 },
      { kind: "metric", title: "Minimum Total Float", span: 1, column: floatCol, fn: "min", source: { reportId: null }, good: 5, bad: 0 },
      { kind: "chart", title: `Work by ${critCol}`, span: 1, chart: "donut", category: critCol, value: titleCol, fn: "count", source: { reportId: null }, series: null },
      { kind: "resourceLoad", title: "Resource workload", span: 3, unit: "week", resourceId: null },
      { kind: "gantt", title: "Timeline snapshot", span: 3, templateId: null },
    ],
  };
}

/** Build a 5D Estimating, Pay-App & Value-Engineering starter dashboard for non-schedule workbooks. */
export function workbook5dStarterDraft(
  sheet: StarterSheetHint,
  existingNames: readonly string[],
): DashboardDraftSpec {
  const titleCol = sheet.columns[0]?.name ?? "Item";
  const catCol =
    sheet.columns.find((c) => /^(csi code|cost code|bidalternate|category|description|takeoff item|cost component)$/i.test(c.name.trim()))?.name ??
    pickCategoryCol(sheet);
  const altCol =
    sheet.columns.find((c) => /^(bidalternate|status|level|category)$/i.test(c.name.trim()) && c.name !== catCol)?.name ??
    catCol;
  const moneyCol =
    sheet.columns.find((c) => /^(included bid|bid price|scheduled value|total completed & stored|direct cost|amount)$/i.test(c.name.trim()))?.name ??
    sheet.columns.find((c) => c.type === "currency")?.name ??
    sheet.columns.find((c) => c.type === "number")?.name ??
    titleCol;

  return {
    name: uniqueDashboardName("5D Estimating & VE Summary", existingNames),
    columns: 3,
    widgets: [
      { kind: "workbookSummary", title: "5D Summary KPIs & VE Scenarios", span: 2 },
      { kind: "metric", title: `Total ${moneyCol}`, span: 1, column: moneyCol, fn: "sum", source: { reportId: null }, good: null, bad: null },
      { kind: "chart", title: `${moneyCol} by ${catCol}`, span: 2, chart: "column", category: catCol, value: moneyCol, fn: "sum", source: { reportId: null }, series: null },
      { kind: "chart", title: `Split by ${altCol}`, span: 1, chart: "donut", category: altCol, value: moneyCol, fn: "sum", source: { reportId: null }, series: null },
    ],
  };
}

/** Build an unscheduled Kanban / Tracker starter dashboard with zero schedule-only widgets. */
export function trackerBoardStarterDraft(
  sheet: StarterSheetHint,
  existingNames: readonly string[],
): DashboardDraftSpec {
  const titleCol = sheet.columns[0]?.name ?? "Item";
  const catCol = pickCategoryCol(sheet);
  const secondaryCol =
    sheet.columns.find((c) => c.name !== catCol && (c.type === "contact" || c.type === "dropdown" || c.type === "symbol"))?.name ??
    catCol;
  return {
    name: uniqueDashboardName("Tracker Overview", existingNames),
    columns: 3,
    widgets: [
      { kind: "metric", title: "Total items", span: 1, column: titleCol, fn: "count", source: { reportId: null }, good: null, bad: null },
      { kind: "chart", title: `By ${catCol}`, span: 2, chart: "column", category: catCol, value: titleCol, fn: "count", source: { reportId: null }, series: null },
      { kind: "chart", title: `By ${secondaryCol}`, span: 2, chart: "bar", category: secondaryCol, value: titleCol, fn: "count", source: { reportId: null }, series: null },
      { kind: "text", title: "Board notes", span: 1, text: "Click any bar to cross-filter matching cards across this dashboard.", image: null },
    ],
  };
}

/** Build a pre-configured 4-widget Cost & Change Control starter dashboard draft with a unique name. */
export function costAndChangesStarterDraft(existingNames: readonly string[]): DashboardDraftSpec {
  return {
    name: uniqueDashboardName("Cost & Change Control", existingNames),
    columns: 3,
    widgets: [
      { kind: "costSummary", title: "Budget & Change Control", span: 2 },
      { kind: "earnedValue", title: "Performance (CPI / SPI)", span: 1 },
      { kind: "sCurve", title: "Cost S-curve", span: 2, unit: "month" },
      { kind: "quality", title: "Schedule quality", span: 1 },
    ],
  };
}

/** Build a Design Phase Gate (30% SD · 60% DD · 90% CD · 100% IFC) dashboard draft. */
export function designPhaseStarterDraft(
  sheet: StarterSheetHint,
  existingNames: readonly string[],
  opts?: { allProjectSheets?: boolean },
): DashboardDraftSpec {
  const titleCol = sheet.columns[0]?.name ?? "Task Name";
  const phaseCol =
    sheet.columns.find((c) => /^phase$/i.test(c.name.trim()))?.name ??
    pickCategoryCol(sheet);
  const disciplineCol =
    sheet.columns.find((c) => /^(discipline|trade|status|owner)$/i.test(c.name.trim()) && c.name !== phaseCol)?.name ??
    pickCategoryCol(sheet);
  const pctCol = pickColName(sheet, (c) => c.system === "percentCompleteDuration" || c.type === "percent", titleCol);
  const source = opts?.allProjectSheets ? { reportId: null, allProjectSheets: true } : { reportId: null };

  const widgets: Record<string, unknown>[] = [
    { kind: "metric", title: "Total Deliverables", span: 1, column: titleCol, fn: "count", source, good: null, bad: null },
  ];
  if (sheet.scheduleEnabled) {
    widgets.push({ kind: "metric", title: "Average % Complete", span: 1, column: pctCol, fn: "average", source, good: 0.75, bad: 0.25 });
    widgets.push({ kind: "quality", title: "Schedule Health", span: 1 });
  } else {
    widgets.push({ kind: "metric", title: "Phases Tracked", span: 1, column: phaseCol, fn: "count", source, good: null, bad: null });
    widgets.push({
      kind: "text",
      title: "Phase Gates",
      span: 1,
      text: "30% SD · 60% DD · 90% CD · 100% IFC · CA — click any chart bar to cross-filter matching items.",
      image: null,
    });
  }
  widgets.push({ kind: "chart", title: "Deliverables by Phase", span: 2, chart: "column", category: phaseCol, value: titleCol, fn: "count", source, series: null });
  widgets.push({ kind: "chart", title: "By Discipline", span: 1, chart: "bar", category: disciplineCol, value: titleCol, fn: "count", source, series: null });
  if (sheet.scheduleEnabled) {
    widgets.push({ kind: "gantt", title: "Design & Build Timeline", span: 3, templateId: null });
  }

  return {
    name: uniqueDashboardName("Design Phase Gate (30% · 60% · 90% · IFC)", existingNames),
    columns: 3,
    widgets,
  };
}

/** Build a Milestone & Deadlines Watch starter dashboard. */
export function milestoneDeadlinesStarterDraft(
  sheet: StarterSheetHint,
  existingNames: readonly string[],
): DashboardDraftSpec {
  const titleCol = sheet.columns[0]?.name ?? "Task Name";
  const finishCol = pickColName(sheet, (c) => c.system === "finish" || c.type === "date", titleCol);
  const startCol = pickColName(sheet, (c) => c.system === "start" || c.type === "date", finishCol);
  const catCol = pickCategoryCol(sheet);
  const widgets: Record<string, unknown>[] = [
    { kind: "metric", title: "Total items", span: 1, column: titleCol, fn: "count", source: { reportId: null }, good: null, bad: null },
    { kind: "metric", title: "Earliest start", span: 1, column: startCol, fn: "earliest", source: { reportId: null }, good: null, bad: null },
    { kind: "metric", title: "Latest finish", span: 1, column: finishCol, fn: "latest", source: { reportId: null }, good: null, bad: null },
    { kind: "chart", title: `Work by ${catCol}`, span: 2, chart: "bar", category: catCol, value: titleCol, fn: "count", source: { reportId: null }, series: null },
    { kind: "quality", title: "Schedule quality", span: 1 },
  ];
  if (sheet.scheduleEnabled) {
    widgets.push({ kind: "gantt", title: "Milestone & Schedule Watch", span: 3, templateId: null });
  }
  return {
    name: uniqueDashboardName("Milestones & Deadlines Watch", existingNames),
    columns: 3,
    widgets,
  };
}

/** Build a Multi-Sheet Portfolio Overview dashboard bound directly to all project sheets. */
export function portfolioMultiSheetStarterDraft(
  sheet: StarterSheetHint,
  existingNames: readonly string[],
): DashboardDraftSpec {
  const titleCol = sheet.columns[0]?.name ?? "Task Name";
  const catCol = pickCategoryCol(sheet);
  const pctCol = pickColName(sheet, (c) => c.system === "percentCompleteDuration" || c.type === "percent", titleCol);
  const source = { reportId: null, allProjectSheets: true };
  const widgets: Record<string, unknown>[] = [
    { kind: "metric", title: "Total Project Items", span: 1, column: titleCol, fn: "count", source, good: null, bad: null },
    { kind: "metric", title: "Portfolio % Complete", span: 1, column: pctCol, fn: "average", source, good: 0.75, bad: 0.25 },
    { kind: "quality", title: "Active Sheet Health", span: 1 },
    { kind: "chart", title: `All Sheets by ${catCol}`, span: 2, chart: "column", category: catCol, value: titleCol, fn: "count", source, series: null },
    { kind: "text", title: "Portfolio Scope", span: 1, text: "Metrics and charts aggregate every sheet in this workbook live. Click any bar to cross-filter.", image: null },
  ];
  if (sheet.scheduleEnabled) {
    widgets.push({ kind: "gantt", title: "Master Timeline Preview", span: 3, templateId: null });
  }
  return {
    name: uniqueDashboardName("Multi-Sheet Portfolio Overview", existingNames),
    columns: 3,
    widgets,
  };
}

/** Build a Weekly Field & Team Lookahead starter dashboard. */
export function weeklyLookaheadStarterDraft(
  sheet: StarterSheetHint,
  existingNames: readonly string[],
): DashboardDraftSpec {
  const titleCol = sheet.columns[0]?.name ?? "Task Name";
  const ownerCol = pickColName(sheet, (c) => c.type === "contact" || c.system === "owner" || c.type === "resourceAssignment", pickCategoryCol(sheet));
  const statusCol = pickCategoryCol(sheet);
  const widgets: Record<string, unknown>[] = [
    { kind: "metric", title: "Active items", span: 1, column: titleCol, fn: "count", source: { reportId: null }, good: null, bad: null },
    { kind: "chart", title: `Workload by ${ownerCol}`, span: 2, chart: "bar", category: ownerCol, value: titleCol, fn: "count", source: { reportId: null }, series: null },
    { kind: "chart", title: `By ${statusCol}`, span: 1, chart: "donut", category: statusCol, value: titleCol, fn: "count", source: { reportId: null }, series: null },
    { kind: "resourceLoad", title: "Weekly Resource Load", span: 2, unit: "week", resourceId: null },
  ];
  if (sheet.scheduleEnabled) {
    widgets.push({ kind: "gantt", title: "Near-Term Lookahead", span: 3, templateId: null });
  }
  return {
    name: uniqueDashboardName("Weekly Field & Team Lookahead", existingNames),
    columns: 3,
    widgets,
  };
}

/** Build a Risk, Critical Path & Float Watch starter dashboard. */
export function riskFloatStarterDraft(
  sheet: StarterSheetHint,
  existingNames: readonly string[],
): DashboardDraftSpec {
  const titleCol = sheet.columns[0]?.name ?? "Task Name";
  const floatCol = pickColName(sheet, (c) => c.system === "totalFloat", titleCol);
  const freeFloatCol = pickColName(sheet, (c) => c.system === "freeFloat", floatCol);
  const critCol = pickColName(sheet, (c) => c.system === "critical", pickCategoryCol(sheet));
  const catCol = pickCategoryCol(sheet);
  return {
    name: uniqueDashboardName("Risk, Critical Path & Float Watch", existingNames),
    columns: 3,
    widgets: [
      { kind: "metric", title: "Lowest Total Float (d)", span: 1, column: floatCol, fn: "min", source: { reportId: null }, good: 5, bad: 0 },
      { kind: "metric", title: "Lowest Free Float (d)", span: 1, column: freeFloatCol, fn: "min", source: { reportId: null }, good: 3, bad: 0 },
      { kind: "quality", title: "Logic & Quality Score", span: 1 },
      { kind: "chart", title: `Criticality (${critCol})`, span: 1, chart: "pie", category: critCol, value: titleCol, fn: "count", source: { reportId: null }, series: null },
      { kind: "chart", title: `Exposure by ${catCol}`, span: 2, chart: "column", category: catCol, value: titleCol, fn: "count", source: { reportId: null }, series: null },
      { kind: "gantt", title: "Critical Chain Timeline", span: 3, templateId: null },
    ],
  };
}

/** Build a Kanban Flow & Workload (No Dates) starter dashboard with stacked breakdown. */
export function kanbanThroughputStarterDraft(
  sheet: StarterSheetHint,
  existingNames: readonly string[],
): DashboardDraftSpec {
  const titleCol = sheet.columns[0]?.name ?? "Card";
  const laneCol = pickCategoryCol(sheet);
  const splitCol =
    sheet.columns.find((c) => c.name !== laneCol && (c.type === "dropdown" || c.type === "contact" || c.type === "symbol"))?.name ??
    null;
  const tagCol = sheet.columns.find((c) => c.type === "dropdown" && c.options?.multiSelect === true)?.name ?? laneCol;
  return {
    name: uniqueDashboardName("Kanban Flow & WIP", existingNames),
    columns: 3,
    widgets: [
      { kind: "metric", title: "Total Cards", span: 1, column: titleCol, fn: "count", source: { reportId: null }, good: null, bad: null },
      { kind: "metric", title: "Categorised", span: 1, column: laneCol, fn: "count", source: { reportId: null }, good: null, bad: null },
      { kind: "text", title: "WIP Guidance", span: 1, text: "Click any bar or slice below to filter this dashboard and jump directly to matching cards.", image: null },
      { kind: "chart", title: `Cards by ${laneCol}`, span: 2, chart: splitCol ? "stacked" : "column", category: laneCol, value: titleCol, fn: "count", source: { reportId: null }, series: splitCol },
      { kind: "chart", title: `Tags / Labels (${tagCol})`, span: 1, chart: "donut", category: tagCol, value: titleCol, fn: "count", source: { reportId: null }, series: null },
    ],
  };
}

/** Build a Design Studio & Submittals executive dashboard highlighting Design Board sign-offs and linked submittal readiness. */
export function studioExecutiveStarterDraft(
  sheet: StarterSheetHint,
  existingNames: readonly string[],
): DashboardDraftSpec {
  const titleCol = sheet.columns[0]?.name ?? "Task Name";
  const catCol = pickCategoryCol(sheet);
  const widgets: Record<string, unknown>[] = [
    { kind: "designApprovals", title: "Design Approvals", span: 1 },
    { kind: "submittalReadiness", title: "Submittal Readiness", span: 2 },
    { kind: "metric", title: "Deliverables & Tasks", span: 1, column: titleCol, fn: "count", source: { reportId: null }, good: null, bad: null },
    { kind: "chart", title: `Workstreams by ${catCol}`, span: 2, chart: "column", category: catCol, value: titleCol, fn: "count", source: { reportId: null }, series: null },
  ];
  if (sheet.scheduleEnabled) {
    widgets.push({ kind: "gantt", title: "Programme Schedule Overview", span: 3, templateId: null });
  }
  return {
    name: uniqueDashboardName("Design Studio & Submittals", existingNames),
    columns: 3,
    widgets,
  };
}
