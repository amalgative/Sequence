/**
 * Premade report presets (§12.1) adapted cleanly to whichever columns the open sheet carries.
 *
 * Pure module (`model/`): imports ONLY sibling `model/*` modules.
 */

import { uniqueDashboardName, type StarterSheetHint } from "./dashboard";
import type { ReportMode, ReportSource, ReportSummaryFn } from "./report";

export interface ReportPresetDraft {
  name: string;
  description: string;
  sources: ReportSource[];
  mode?: ReportMode;
  columns: string[];
  filter: {
    combinator: "and" | "or";
    conditions: { column: string; op: "equals" | "notEquals" | "contains" | "notContains" | "isEmpty" | "isNotEmpty" | "greaterThan" | "lessThan"; value?: unknown }[];
  };
  groupBy: string[];
  sort: { column: string; dir: "asc" | "desc" }[];
  summaries: { column: string; fn: ReportSummaryFn }[];
  includeSummaryRows: boolean;
}

export interface ReportPresetOption {
  id: string;
  title: string;
  description: string;
  build: (sheet: StarterSheetHint, existingNames: readonly string[]) => ReportPresetDraft;
}

const findCol = (sheet: StarterSheetHint, pred: (c: StarterSheetHint["columns"][number]) => boolean) =>
  sheet.columns.find(pred)?.name;

export const REPORT_PRESETS: readonly ReportPresetOption[] = [
  {
    id: "critical-watch",
    title: "Critical & Near-Critical Watch",
    description: "Filter critical tasks (or low-float items) sorted chronologically.",
    build: (sheet, names) => {
      const taskCol = sheet.columns[0]?.name ?? "Task Name";
      const startCol = findCol(sheet, (c) => c.system === "start");
      const floatCol = findCol(sheet, (c) => c.system === "totalFloat");
      const critCol = findCol(sheet, (c) => c.system === "critical");
      return {
        name: uniqueDashboardName("Critical & Near-Critical Watch", names),
        description: "Critical path and low-float items ordered by start.",
        sources: [{ kind: "thisSchedule" }],
        columns: [],
        filter: floatCol
          ? { combinator: "and", conditions: [{ column: floatCol, op: "lessThan", value: "5" }] }
          : critCol
            ? { combinator: "and", conditions: [{ column: critCol, op: "equals", value: "Yes" }] }
            : { combinator: "and", conditions: [] },
        groupBy: [],
        sort: startCol ? [{ column: startCol, dir: "asc" }] : [],
        summaries: [{ column: taskCol, fn: "count" }, ...(floatCol ? [{ column: floatCol, fn: "min" as const }] : [])],
        includeSummaryRows: false,
      };
    },
  },
  {
    id: "open-incomplete",
    title: "Incomplete & Open Work",
    description: "All non-complete items sorted by finish date or status.",
    build: (sheet, names) => {
      const taskCol = sheet.columns[0]?.name ?? "Task Name";
      const pctCol = findCol(sheet, (c) => c.system === "percentCompleteDuration" || c.type === "percent");
      const statusCol = findCol(sheet, (c) => /^(status|phase)$/i.test(c.name.trim()) || c.type === "dropdown");
      const finishCol = findCol(sheet, (c) => c.system === "finish");
      return {
        name: uniqueDashboardName("Incomplete & Open Work", names),
        description: "Remaining items excluding completed rows.",
        sources: [{ kind: "thisSchedule" }],
        columns: [],
        filter: pctCol
          ? { combinator: "and", conditions: [{ column: pctCol, op: "lessThan", value: "100" }] }
          : statusCol
            ? { combinator: "and", conditions: [{ column: statusCol, op: "notEquals", value: "Done" }] }
            : { combinator: "and", conditions: [] },
        groupBy: statusCol ? [statusCol] : [],
        sort: finishCol ? [{ column: finishCol, dir: "asc" }] : [],
        summaries: [{ column: taskCol, fn: "count" }],
        includeSummaryRows: false,
      };
    },
  },
  {
    id: "milestones-dates",
    title: "Milestones & Key Dates",
    description: "Zero-duration gates and key target dates ordered chronologically.",
    build: (sheet, names) => {
      const taskCol = sheet.columns[0]?.name ?? "Task Name";
      const durCol = findCol(sheet, (c) => c.system === "duration" || c.type === "duration");
      const finishCol = findCol(sheet, (c) => c.system === "finish" || c.type === "date");
      return {
        name: uniqueDashboardName("Milestones & Key Dates", names),
        description: "Zero-duration milestones and gate dates.",
        sources: [{ kind: "thisSchedule" }],
        columns: [],
        filter: durCol
          ? { combinator: "and", conditions: [{ column: durCol, op: "equals", value: "0" }] }
          : { combinator: "and", conditions: [] },
        groupBy: [],
        sort: finishCol ? [{ column: finishCol, dir: "asc" }] : [],
        summaries: [
          { column: taskCol, fn: "count" },
          ...(finishCol ? [{ column: finishCol, fn: "earliest" as const }, { column: finishCol, fn: "latest" as const }] : []),
        ],
        includeSummaryRows: false,
      };
    },
  },
  {
    id: "by-status-phase",
    title: "Grouped by Status / Phase",
    description: "Tasks rolled up into Status or Phase sections with section counts.",
    build: (sheet, names) => {
      const taskCol = sheet.columns[0]?.name ?? "Task Name";
      const groupCol =
        findCol(sheet, (c) => /^(status|phase)$/i.test(c.name.trim())) ??
        findCol(sheet, (c) => c.type === "dropdown") ??
        taskCol;
      const durCol = findCol(sheet, (c) => c.system === "duration" || c.type === "duration");
      return {
        name: uniqueDashboardName(`Grouped by ${groupCol}`, names),
        description: `Work items grouped by ${groupCol} with subtotals.`,
        sources: [{ kind: "thisSchedule" }],
        columns: [],
        filter: { combinator: "and", conditions: [] },
        groupBy: groupCol !== taskCol ? [groupCol] : [],
        sort: [{ column: groupCol, dir: "asc" }],
        summaries: [{ column: taskCol, fn: "count" }, ...(durCol ? [{ column: durCol, fn: "sum" as const }] : [])],
        includeSummaryRows: false,
      };
    },
  },
  {
    id: "by-owner",
    title: "Work by Owner / Assignee",
    description: "Assignments grouped per owner or responsible discipline.",
    build: (sheet, names) => {
      const taskCol = sheet.columns[0]?.name ?? "Task Name";
      const ownerCol =
        findCol(sheet, (c) => c.type === "contact" || c.system === "owner" || c.type === "resourceAssignment") ??
        findCol(sheet, (c) => c.type === "dropdown") ??
        taskCol;
      const startCol = findCol(sheet, (c) => c.system === "start");
      return {
        name: uniqueDashboardName("Work by Owner", names),
        description: "Rows grouped by assignee or responsible role.",
        sources: [{ kind: "thisSchedule" }],
        columns: [],
        filter: { combinator: "and", conditions: [] },
        groupBy: ownerCol !== taskCol ? [ownerCol] : [],
        sort: startCol ? [{ column: startCol, dir: "asc" }] : [],
        summaries: [{ column: taskCol, fn: "count" }],
        includeSummaryRows: false,
      };
    },
  },
  {
    id: "cost-budget",
    title: "Cost & Budget Rollup",
    description: "All items with summed currency / budget totals at the bottom.",
    build: (sheet, names) => {
      const taskCol = sheet.columns[0]?.name ?? "Task Name";
      const currencyCols = sheet.columns.filter((c) => c.type === "currency").map((c) => c.name);
      const groupCol = findCol(sheet, (c) => /^(phase|status|trade|discipline)$/i.test(c.name.trim()));
      return {
        name: uniqueDashboardName("Cost & Budget Rollup", names),
        description: "Cost and budget figures with column totals.",
        sources: [{ kind: "thisSchedule" }],
        columns: [],
        filter: { combinator: "and", conditions: [] },
        groupBy: groupCol ? [groupCol] : [],
        sort: [],
        summaries: [
          { column: taskCol, fn: "count" },
          ...currencyCols.slice(0, 3).map((col) => ({ column: col, fn: "sum" as const })),
        ],
        includeSummaryRows: false,
      };
    },
  },
  {
    id: "all-sheet-portfolio",
    title: "All-Sheet Portfolio Summary",
    description: "Executive rollup with one summary row per sheet across the whole workbook.",
    build: (_sheet, names) => ({
      name: uniqueDashboardName("All-Sheet Portfolio Summary", names),
      description: "One summary row per project sheet in this workbook.",
      sources: [{ kind: "allProjectSheets" }],
      mode: "sheetSummary",
      columns: [],
      filter: { combinator: "and", conditions: [] },
      groupBy: [],
      sort: [],
      summaries: [{ column: "Scheduled Tasks", fn: "sum" }],
      includeSummaryRows: false,
    }),
  },
  {
    id: "cross-sheet-master",
    title: "Cross-Sheet Master Task List",
    description: "Unified row table across every project sheet, grouped by Sheet.",
    build: (sheet, names) => {
      const taskCol = sheet.columns[0]?.name ?? "Task Name";
      return {
        name: uniqueDashboardName("Cross-Sheet Master Task List", names),
        description: "All rows combined across every workbook sheet.",
        sources: [{ kind: "allProjectSheets" }],
        mode: "rows",
        columns: [],
        filter: { combinator: "and", conditions: [] },
        groupBy: ["Sheet"],
        sort: [],
        summaries: [{ column: taskCol, fn: "count" }],
        includeSummaryRows: false,
      };
    },
  },
];
