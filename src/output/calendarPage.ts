import type { PackPageSize } from "../model/pack";
import type { MeasureText, PlottedPage } from "./draw";
import { tablePages, type PackTable } from "./packPages";

export interface CalendarExportRow {
  date: string;
  endDate?: string;
  name: string;
  critical?: boolean;
  milestone?: boolean;
  kind?: string;
}

/**
 * Convert visible Calendar View tasks/milestones into a clean printable `PackTable`
 * ordered chronologically by start date.
 */
export function calendarTable(input: {
  title: string;
  mode: "month" | "week" | "agenda";
  anchor: string;
  subtitle?: string;
  rows: readonly CalendarExportRow[];
}): PackTable {
  const sorted = [...input.rows].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const modeLabel = input.mode === "month" ? "Month" : input.mode === "week" ? "Week" : "Agenda";
  return {
    title: `${input.title || "Calendar"} — ${modeLabel} (${input.anchor})`,
    notes: [
      `${sorted.length} item${sorted.length === 1 ? "" : "s"}${input.subtitle ? ` · ${input.subtitle}` : ""}`,
    ],
    columns: [
      { name: "Start", width: 1.15, align: "left" },
      { name: "Finish", width: 1.15, align: "left" },
      { name: "Task / Milestone", width: 4.0, align: "left" },
      { name: "Type", width: 1.0, align: "left" },
      { name: "Critical", width: 0.9, align: "left" },
    ],
    rows: sorted.map((r) => ({
      cells: [
        r.date,
        r.endDate ?? r.date,
        r.name,
        r.milestone ? "Milestone" : r.kind ?? "Task",
        r.critical ? "Yes" : "",
      ],
      bold: Boolean(r.critical || r.milestone),
    })),
    empty: "No scheduled items in this calendar view.",
  };
}

/** Render Calendar View tasks into vector `PlottedPage[]` for direct PDF export. */
export function calendarToPdfPages(input: {
  title: string;
  mode: "month" | "week" | "agenda";
  anchor: string;
  subtitle?: string;
  rows: readonly CalendarExportRow[];
  family: string;
  measure?: MeasureText;
  size?: PackPageSize;
  accent?: string;
}): PlottedPage[] {
  return tablePages({
    table: calendarTable(input),
    style: {
      size: input.size ?? "A4 landscape",
      family: input.family,
      measure: input.measure,
      accent: input.accent,
    },
  });
}
