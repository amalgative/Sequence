import type { ScheduleResult } from "../engine/schedule/types";
import type { Sheet } from "../model";
import { activeBaseline, varianceFor, type Baseline, type VarianceStatus } from "../model/baseline";
import { formatCell } from "../model/coerce";
import type { PackPageSize } from "../model/pack";
import type { MeasureText, PlottedPage } from "./draw";
import { tablePages, type PackTable } from "./packPages";

export interface BaselineVarianceRow {
  rowNumber: number;
  rowId: string;
  name: string;
  critical: boolean;
  baselineStart: string;
  baselineFinish: string;
  currentStart: string;
  currentFinish: string;
  startVarDays: number | null;
  finishVarDays: number | null;
  status: VarianceStatus;
}

export interface BaselineVarianceSummary {
  baselineId: string | null;
  baselineName: string;
  total: number;
  baselined: number;
  slipped: number;
  onTime: number;
  early: number;
  unbaselined: number;
  criticalSlipped: number;
  maxFinishSlipDays: number;
  avgFinishSlipDays: number | null;
  rows: BaselineVarianceRow[];
}

function csvCell(v: string): string {
  const s = String(v ?? "");
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[,"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const STATUS_LABELS: Record<VarianceStatus, string> = {
  late: "Slipped",
  onPlan: "On time",
  early: "Early",
  unbaselined: "Unbaselined",
};

/**
 * Compute project baseline variance scorecard & row-level deltas against the selected or active baseline.
 */
export function extractBaselineVariance(
  sheet: Sheet,
  derived: ScheduleResult | null,
  baselineId?: string | null,
): BaselineVarianceSummary {
  const base: Baseline | undefined = activeBaseline(sheet, baselineId);
  if (!base) {
    return {
      baselineId: null,
      baselineName: "",
      total: 0,
      baselined: 0,
      slipped: 0,
      onTime: 0,
      early: 0,
      unbaselined: 0,
      criticalSlipped: 0,
      maxFinishSlipDays: 0,
      avgFinishSlipDays: null,
      rows: [],
    };
  }

  const titleCol = sheet.columns[0];
  const rows: BaselineVarianceRow[] = [];
  let slipped = 0;
  let onTime = 0;
  let early = 0;
  let unbaselined = 0;
  let criticalSlipped = 0;
  let maxFinishSlipDays = 0;
  let sumFinishVar = 0;
  let baselined = 0;

  sheet.rows.forEach((row, idx) => {
    const t = derived?.tasks.get(row.id);
    if (derived && t?.role === "summary") return;
    const name = titleCol ? formatCell(row.cells[titleCol.id] ?? null, titleCol).trim() || "(Untitled)" : row.id;
    const v = varianceFor(
      base,
      row.id,
      t ? { start: t.start, finish: t.finish, durationDays: t.finishDay - t.startDay + 1 } : undefined,
    );
    const critical = Boolean(t?.critical);
    if (v.status === "late") {
      slipped++;
      if (critical) criticalSlipped++;
    } else if (v.status === "onPlan") {
      onTime++;
    } else if (v.status === "early") {
      early++;
    } else {
      unbaselined++;
    }
    if (v.finishDays !== null) {
      baselined++;
      sumFinishVar += v.finishDays;
      if (v.finishDays > maxFinishSlipDays) maxFinishSlipDays = v.finishDays;
    }
    rows.push({
      rowNumber: idx + 1,
      rowId: row.id,
      name,
      critical,
      baselineStart: v.baseline?.start ?? "",
      baselineFinish: v.baseline?.finish ?? "",
      currentStart: t?.start ?? "",
      currentFinish: t?.finish ?? "",
      startVarDays: v.startDays,
      finishVarDays: v.finishDays,
      status: v.status,
    });
  });

  return {
    baselineId: base.id,
    baselineName: base.name,
    total: rows.length,
    baselined,
    slipped,
    onTime,
    early,
    unbaselined,
    criticalSlipped,
    maxFinishSlipDays,
    avgFinishSlipDays: baselined > 0 ? Math.round((sumFinishVar / baselined) * 10) / 10 : null,
    rows,
  };
}

function fmtVar(n: number | null): string {
  if (n === null) return "";
  if (n === 0) return "0";
  return n > 0 ? `+${n}` : String(n);
}

/** Export active baseline variance scorecard as RFC-4180 CSV. */
export function baselineVarianceToCsv(
  sheet: Sheet,
  derived: ScheduleResult | null,
  baselineId?: string | null,
): { csv: string; summary: BaselineVarianceSummary } {
  const summary = extractBaselineVariance(sheet, derived, baselineId);
  const lines: string[] = [
    [
      "Baseline Variance",
      sheet.name || "Schedule",
      summary.baselineName || "None",
      `${summary.slipped} slipped`,
      `${summary.onTime} on time`,
      `${summary.early} early`,
      `Max slip ${summary.maxFinishSlipDays}d`,
    ]
      .map(csvCell)
      .join(","),
    [
      "Row",
      "Task",
      "Critical",
      "Baseline Start",
      "Baseline Finish",
      "Current Start",
      "Current Finish",
      "Start Var (d)",
      "Finish Var (d)",
      "Status",
    ]
      .map(csvCell)
      .join(","),
  ];

  for (const r of summary.rows) {
    lines.push(
      [
        String(r.rowNumber),
        r.name,
        r.critical ? "Yes" : "",
        r.baselineStart,
        r.baselineFinish,
        r.currentStart,
        r.currentFinish,
        fmtVar(r.startVarDays),
        fmtVar(r.finishVarDays),
        STATUS_LABELS[r.status],
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return { csv: lines.join("\r\n"), summary };
}

/** Build a `PackTable` summarizing baseline variances for paginated vector PDF output. */
export function baselineVarianceTable(
  sheet: Sheet,
  derived: ScheduleResult | null,
  baselineId?: string | null,
): { table: PackTable; summary: BaselineVarianceSummary } {
  const summary = extractBaselineVariance(sheet, derived, baselineId);
  const sorted = [...summary.rows].sort(
    (a, b) => (b.finishVarDays ?? -99999) - (a.finishVarDays ?? -99999) || a.rowNumber - b.rowNumber,
  );
  const table: PackTable = {
    title: `${sheet.name || "Schedule"} — Baseline Variance (${summary.baselineName || "Active"})`,
    notes: [
      `${summary.baselined} baselined · ${summary.slipped} slipped · ${summary.onTime} on time · ${summary.early} early · Max slip ${summary.maxFinishSlipDays}d · ${summary.criticalSlipped} critical slipped`,
    ],
    columns: [
      { name: "Row", width: 0.55, align: "right" },
      { name: "Task", width: 2.6, align: "left" },
      { name: "Base Start", width: 0.95, align: "left" },
      { name: "Base Finish", width: 0.95, align: "left" },
      { name: "Cur Start", width: 0.95, align: "left" },
      { name: "Cur Finish", width: 0.95, align: "left" },
      { name: "Fin Var", width: 0.75, align: "right" },
      { name: "Status", width: 1.0, align: "left" },
    ],
    rows: sorted.map((r) => ({
      cells: [
        String(r.rowNumber),
        r.name + (r.critical ? " [C]" : ""),
        r.baselineStart || "—",
        r.baselineFinish || "—",
        r.currentStart || "—",
        r.currentFinish || "—",
        r.finishVarDays === null ? "—" : `${fmtVar(r.finishVarDays)}d`,
        STATUS_LABELS[r.status],
      ],
      bold: r.status === "late" && r.critical,
    })),
    empty: "No baselined tasks available.",
  };
  return { table, summary };
}

/** Render baseline variance scorecard into paginated vector PDF pages. */
export function baselineVarianceToPdfPages(
  sheet: Sheet,
  derived: ScheduleResult | null,
  opts: {
    baselineId?: string | null;
    family: string;
    measure?: MeasureText;
    size?: PackPageSize;
    accent?: string;
  },
): { pages: PlottedPage[]; summary: BaselineVarianceSummary } {
  const { table, summary } = baselineVarianceTable(sheet, derived, opts.baselineId);
  const pages = tablePages({
    table,
    style: {
      size: opts.size ?? "A4 landscape",
      family: opts.family,
      measure: opts.measure,
      accent: opts.accent,
    },
  });
  return { pages, summary };
}
