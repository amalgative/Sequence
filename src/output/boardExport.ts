import type { ScheduleResult } from "../engine/schedule/types";
import type { Column, Row, Sheet } from "../model";
import type { PackPageSize } from "../model/pack";
import { assignmentsFor } from "../model/assignment";
import { canGroupBy, cellKey, laneKeysFor, laneLabelFor } from "../model/boardLanes";
import { formatCell } from "../model/coerce";
import { isMultiSelectDropdown, parseMultiDropdown } from "../model/dropdownValues";
import type { MeasureText, PlottedPage } from "./draw";
import { tablePages, type PackTable } from "./packPages";

export interface BoardExportFilter {
  search?: string;
  criticalOnly?: boolean;
  overdueOnly?: boolean;
  assignedOnly?: boolean;
  tag?: string | null;
  today?: string;
}

export interface BoardExportInput {
  sheet: Sheet;
  derived?: ScheduleResult | null;
  groupByColumnId?: string | null;
  swimlaneColumnId?: string | null;
  swimlaneByPeople?: boolean;
  resourceNameOf?: (resourceId: string) => string;
  wipLimits?: Readonly<Record<string, number>>;
  hideDates?: boolean;
  filter?: BoardExportFilter;
}

export interface BoardExportItem {
  rowNumber: number;
  rowId: string;
  laneKey: string;
  laneLabel: string;
  swimlaneLabel: string;
  title: string;
  start: string;
  finish: string;
  percentComplete: string;
  owner: string;
  critical: boolean;
  overdue: boolean;
  flags: string[];
  laneCount: number;
  wipLimit: number | null;
}

export interface BoardExportExtract {
  groupColumnName: string;
  laneSummaries: { key: string; label: string; count: number; wipLimit: number | null }[];
  items: BoardExportItem[];
}

function csvCell(v: string): string {
  return /[,"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function resolveGroupColumn(sheet: Sheet, groupByColumnId?: string | null): Column | null {
  if (groupByColumnId) {
    const exact = sheet.columns.find((c) => c.id === groupByColumnId && canGroupBy(c));
    if (exact) return exact;
  }
  return sheet.columns.find(canGroupBy) ?? null;
}

function ownerTextFor(
  sheet: Sheet,
  row: Row,
  ownerCol: Column | undefined,
  resourceNameOf?: (resourceId: string) => string,
): string {
  const assigned = assignmentsFor(sheet.assignments ?? {}, row.id)
    .map((a) => resourceNameOf?.(a.resourceId) ?? a.resourceId)
    .filter(Boolean);
  if (assigned.length > 0) return [...new Set(assigned)].join(", ");
  if (ownerCol) return formatCell(row.cells[ownerCol.id] ?? null, ownerCol).trim();
  return "";
}

/**
 * Extract filtered Kanban board cards grouped by lane/swimlane with WIP counts
 * for CSV and vector PDF export.
 */
export function extractBoardExportData(input: BoardExportInput): BoardExportExtract {
  const { sheet, derived, filter } = input;
  const groupCol = resolveGroupColumn(sheet, input.groupByColumnId);
  if (!groupCol) {
    return { groupColumnName: "", laneSummaries: [], items: [] };
  }
  const swimCol =
    !input.swimlaneByPeople && input.swimlaneColumnId && input.swimlaneColumnId !== groupCol.id
      ? (sheet.columns.find((c) => c.id === input.swimlaneColumnId && canGroupBy(c)) ?? null)
      : null;

  const titleCol = sheet.columns[0];
  const ownerCol = sheet.columns.find((c) => c.type === "contact" || /\b(owner|assignee)\b/i.test(c.name));
  const pctCol = sheet.columns.find((c) => c.system === "percentCompleteDuration");
  const tagCol = sheet.columns.find((c) => c.type === "dropdown" && isMultiSelectDropdown(c));

  const workRows = sheet.rows.filter((r) => !derived || derived.tasks.get(r.id)?.role !== "summary");
  const laneKeys = laneKeysFor(groupCol, workRows);
  const rowIndexMap = new Map(sheet.rows.map((r, i) => [r.id, i + 1]));
  const query = (filter?.search ?? "").trim().toLowerCase();
  const tagFilter = (filter?.tag ?? "").trim();
  const today = filter?.today ?? sheet.schedule.dataDate ?? "";
  const hideDates = Boolean(input.hideDates || !sheet.scheduleEnabled);

  const byLane = new Map<string, BoardExportItem[]>();
  for (const key of laneKeys) byLane.set(key, []);

  for (const row of workRows) {
    const task = derived?.tasks.get(row.id);
    const title = titleCol ? formatCell(row.cells[titleCol.id] ?? null, titleCol).trim() || "(Untitled)" : row.id;
    const owner = ownerTextFor(sheet, row, ownerCol, input.resourceNameOf);
    const pctNum = task
      ? Math.max(0, Math.min(100, Math.round(task.percentCompleteDuration)))
      : pctCol && typeof row.cells[pctCol.id] === "number"
        ? Math.max(0, Math.min(100, Math.round(Number(row.cells[pctCol.id]) <= 1 && Number(row.cells[pctCol.id]) > 0 ? Number(row.cells[pctCol.id]) * 100 : Number(row.cells[pctCol.id]))))
        : null;
    const start = hideDates ? "" : (task?.start ?? "");
    const finish = hideDates ? "" : (task?.finish ?? "");
    const critical = !hideDates && Boolean(task?.critical);
    const overdue = !hideDates && Boolean(today && finish && finish < today && (pctNum ?? 0) < 100);
    const tags = tagCol && typeof row.cells[tagCol.id] === "string" ? parseMultiDropdown(String(row.cells[tagCol.id])) : [];

    if (tagFilter && !tags.includes(tagFilter)) continue;
    if (filter?.criticalOnly && !critical) continue;
    if (filter?.overdueOnly && !overdue) continue;
    if (filter?.assignedOnly && !owner) continue;
    if (query) {
      const hay = `${title} ${owner} ${tags.join(" ")}`.toLowerCase();
      if (!hay.includes(query)) continue;
    }

    const lKey = cellKey(row.cells[groupCol.id], groupCol);
    const lLabel = laneLabelFor(groupCol, lKey);
    let swimLabel = "";
    if (input.swimlaneByPeople) {
      swimLabel = owner || "Nobody assigned";
    } else if (swimCol) {
      swimLabel = laneLabelFor(swimCol, cellKey(row.cells[swimCol.id], swimCol));
    }

    const flags: string[] = [];
    if (critical) flags.push("Critical");
    if (overdue) flags.push("Overdue");
    if (!hideDates && task?.role === "milestone") flags.push("Milestone");
    if (tags.length > 0) flags.push(...tags);

    const item: BoardExportItem = {
      rowNumber: rowIndexMap.get(row.id) ?? 0,
      rowId: row.id,
      laneKey: lKey,
      laneLabel: lLabel,
      swimlaneLabel: swimLabel,
      title,
      start,
      finish,
      percentComplete: pctNum === null ? "" : `${pctNum}%`,
      owner,
      critical,
      overdue,
      flags,
      laneCount: 0,
      wipLimit: null,
    };
    const bucket = byLane.get(lKey) ?? [];
    bucket.push(item);
    byLane.set(lKey, bucket);
  }

  const laneSummaries: BoardExportExtract["laneSummaries"] = [];
  const items: BoardExportItem[] = [];
  for (const key of laneKeys) {
    const label = laneLabelFor(groupCol, key);
    const bucket = byLane.get(key) ?? [];
    const rawLimit = input.wipLimits?.[key];
    const wipLimit = typeof rawLimit === "number" && Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : null;
    laneSummaries.push({ key, label, count: bucket.length, wipLimit });
    for (const item of bucket) {
      items.push({
        ...item,
        laneCount: bucket.length,
        wipLimit,
      });
    }
  }

  return { groupColumnName: groupCol.name, laneSummaries, items };
}

/** Format Kanban board lanes and cards as RFC-4180 CSV. */
export function boardToCsv(input: BoardExportInput): {
  csv: string;
  rowCount: number;
  laneCount: number;
} {
  const data = extractBoardExportData(input);
  const lines: string[] = [
    ["Lane", "Swimlane", "Row", "Task", "Start", "Finish", "% Complete", "Owner", "Critical", "Lane WIP", "Flags"]
      .map(csvCell)
      .join(","),
  ];
  for (const item of data.items) {
    const wipText = item.wipLimit !== null ? `${item.laneCount} / ${item.wipLimit}` : String(item.laneCount);
    lines.push(
      [
        item.laneLabel,
        item.swimlaneLabel,
        String(item.rowNumber),
        item.title,
        item.start,
        item.finish,
        item.percentComplete,
        item.owner,
        item.critical ? "Yes" : "",
        wipText,
        item.flags.join("; "),
      ]
        .map((c) => csvCell(String(c)))
        .join(","),
    );
  }
  return {
    csv: lines.join("\r\n"),
    rowCount: data.items.length,
    laneCount: data.laneSummaries.length,
  };
}

/** Build a `PackTable` of the current Kanban board grouped by lane with WIP summary notes. */
export function boardTable(input: BoardExportInput): {
  table: PackTable;
  rowCount: number;
  laneCount: number;
} {
  const data = extractBoardExportData(input);
  const wipSummary = data.laneSummaries
    .map((l) => `${l.label}: ${l.count}${l.wipLimit !== null ? `/${l.wipLimit}` : ""}`)
    .join(" · ");
  const activeFilters: string[] = [];
  if (input.filter?.criticalOnly) activeFilters.push("Critical only");
  if (input.filter?.overdueOnly) activeFilters.push("Overdue only");
  if (input.filter?.assignedOnly) activeFilters.push("Assigned only");
  if (input.filter?.tag) activeFilters.push(`Tag: ${input.filter.tag}`);
  if (input.filter?.search?.trim()) activeFilters.push(`Search: “${input.filter.search.trim()}”`);

  const notes = [
    `${data.items.length} card${data.items.length === 1 ? "" : "s"} across ${data.laneSummaries.length} lanes${data.groupColumnName ? ` (grouped by ${data.groupColumnName})` : ""}`,
  ];
  if (wipSummary) notes.push(`Lane WIP — ${wipSummary}`);
  if (activeFilters.length > 0) notes.push(`Filters: ${activeFilters.join(" · ")}`);

  const table: PackTable = {
    title: `${input.sheet.name || "Schedule"} — Board`,
    notes,
    columns: [
      { name: "Lane", width: 1.35, align: "left" },
      { name: "Swimlane", width: 1.1, align: "left" },
      { name: "Row", width: 0.55, align: "right" },
      { name: "Task", width: 2.35, align: "left" },
      { name: "Start", width: 0.95, align: "left" },
      { name: "Finish", width: 0.95, align: "left" },
      { name: "%", width: 0.55, align: "right" },
      { name: "Owner", width: 1.1, align: "left" },
      { name: "Flags", width: 1.1, align: "left" },
    ],
    rows: data.items.map((item) => ({
      cells: [
        item.laneLabel,
        item.swimlaneLabel || "—",
        String(item.rowNumber),
        item.title,
        item.start || "—",
        item.finish || "—",
        item.percentComplete || "—",
        item.owner || "—",
        item.flags.join(", "),
      ],
      bold: item.critical || item.overdue,
    })),
    empty: "No cards match the current board filters.",
  };
  return {
    table,
    rowCount: data.items.length,
    laneCount: data.laneSummaries.length,
  };
}

/** Render Kanban board lanes and cards into vector `PlottedPage[]` for direct PDF export. */
export function boardToPdfPages(
  input: BoardExportInput,
  opts: {
    family: string;
    measure?: MeasureText;
    size?: PackPageSize;
    accent?: string;
  },
): { pages: PlottedPage[]; rowCount: number; laneCount: number } {
  const built = boardTable(input);
  const pages = tablePages({
    table: built.table,
    style: {
      size: opts.size ?? "A4 landscape",
      family: opts.family,
      measure: opts.measure,
      accent: opts.accent,
    },
  });
  return {
    pages,
    rowCount: built.rowCount,
    laneCount: built.laneCount,
  };
}
