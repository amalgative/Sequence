import {
  costAndChangesStarterDraft,
  designPhaseStarterDraft,
  executiveSummaryStarterDraft,
  scheduleHealthStarterDraft,
  trackerBoardStarterDraft,
  type DashboardDraftSpec,
  type StarterSheetHint,
} from "../model/dashboard";

export interface WidgetKindMeta {
  kind: string;
  label: string;
  summary: string;
}

export const WIDGET_KIND_CATALOG: readonly WidgetKindMeta[] = [
  { kind: "metric", label: "KPI Metric", summary: "Count, sum, average, min, or max of any column with optional colour thresholds." },
  { kind: "chart", label: "Chart", summary: "Column, bar, donut, pie, line, area, stacked, or scatter breakdown." },
  { kind: "gantt", label: "Gantt Snapshot", summary: "Live plotted timeline preview scaled cleanly inside a card." },
  { kind: "quality", label: "Schedule Quality", summary: "Pass/fail schedule health summary and checks needing attention." },
  { kind: "resourceLoad", label: "Resource Load", summary: "Heatmap of assigned hours vs. capacity per period." },
  { kind: "costSummary", label: "Cost Summary", summary: "Budget, planned, earned, actual, and Change Control figures." },
  { kind: "earnedValue", label: "CPI / SPI & EAC", summary: "Earned value cost and schedule performance indices and forecast." },
  { kind: "sCurve", label: "Cost S-Curve", summary: "Cumulative planned vs. actual cost over time." },
  { kind: "report", label: "Report Table", summary: "Embed any saved report table live inside this dashboard." },
  { kind: "shortcuts", label: "Quick Links", summary: "One-click buttons to open views, reports, or project URLs." },
  { kind: "text", label: "Notes / Image", summary: "Rich project note, status narrative, or site photo." },
];

export function defaultWidgetForKind(kind: string, sheet: StarterSheetHint): Record<string, unknown> {
  const firstColumn = sheet.columns[0]?.name ?? "Task Name";
  const categoryCol =
    sheet.columns.find((c) => c.type === "dropdown")?.name ??
    sheet.columns.find((c) => c.type === "contact")?.name ??
    firstColumn;
  switch (kind) {
    case "metric":
      return { kind, title: "", span: 1, column: firstColumn, fn: "count", source: { reportId: null }, good: null, bad: null };
    case "chart":
      return { kind, title: "", span: 2, chart: "column", category: categoryCol, value: firstColumn, fn: "count", source: { reportId: null }, series: null };
    case "sCurve":
      return { kind, title: "", span: 2, unit: "month" };
    case "resourceLoad":
      return { kind, title: "", span: 3, unit: "week", resourceId: null };
    case "report":
      return { kind, title: "", span: 2, reportId: "" };
    case "gantt":
      return { kind, title: "", span: 3, templateId: null };
    case "shortcuts":
      return { kind, title: "", span: 1, links: [] };
    case "text":
      return { kind, title: "", span: 1, text: "", image: null };
    default:
      return { kind, title: "", span: 1 };
  }
}

export interface StarterOption {
  id: "executive" | "health" | "tracker" | "cost" | "designPhase";
  title: string;
  description: string;
  build: (sheet: StarterSheetHint, existingNames: readonly string[]) => DashboardDraftSpec;
}

export const DASHBOARD_STARTERS: readonly StarterOption[] = [
  {
    id: "executive",
    title: "Executive Summary",
    description: "Key metrics, status breakdown chart, quality summary, and timeline snapshot.",
    build: (sheet, names) => executiveSummaryStarterDraft(sheet, names),
  },
  {
    id: "designPhase",
    title: "Design Phase Gate (30% · 60% · 90% · IFC)",
    description: "Phase deliverables, discipline split, schedule quality, and design-to-build timeline.",
    build: (sheet, names) => designPhaseStarterDraft(sheet, names),
  },
  {
    id: "health",
    title: "Schedule Health & Resources",
    description: "Schedule quality checks, float metric, critical split, resource load, and timeline.",
    build: (sheet, names) => scheduleHealthStarterDraft(sheet, names),
  },
  {
    id: "tracker",
    title: "Board & Tracker Overview",
    description: "Work items, status lanes chart, owner/priority chart, and notes (no schedule widgets).",
    build: (sheet, names) => trackerBoardStarterDraft(sheet, names),
  },
  {
    id: "cost",
    title: "Cost & Change Control",
    description: "Budget summary, CPI/SPI performance indices, cost S-curve, and schedule quality.",
    build: (_sheet, names) => costAndChangesStarterDraft(names),
  },
];
