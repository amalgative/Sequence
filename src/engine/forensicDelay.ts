import { findSystemColumn, type Sheet } from "../model";
import type { Baseline } from "../model/baseline";
import { toDayIndex } from "../model/dates";
import { parseDuration } from "../model/duration";
import { rowLabel } from "../model/rowLabel";
import { hoursPerDayOf } from "../model/scheduleSettings";
import { calendarsFor, scheduleSheet } from "./bridge";
import { compileCalendars, DEFAULT_CALENDAR, type WorkingCalendar } from "./calendar/calendar";
import type { ScheduleResult } from "./schedule/types";

export const DELAY_CATEGORIES = [
  "excusable-compensable",
  "excusable-non-compensable",
  "non-excusable",
  "concurrent",
  "none",
] as const;

export type DelayCategory = (typeof DELAY_CATEGORIES)[number];

export interface DelayCauseInput {
  readonly category: DelayCategory;
  readonly note?: string;
}

export interface AsPlannedVsAsBuiltRow {
  readonly rowId: string;
  readonly name: string;
  readonly plannedStart: string | null;
  readonly plannedFinish: string | null;
  readonly actualOrCurrentStart: string | null;
  readonly actualOrCurrentFinish: string | null;
  readonly startVarianceDays: number | null;
  readonly finishVarianceDays: number | null;
  readonly critical: boolean;
  readonly category: DelayCategory;
  readonly note: string;
}

export interface CategoryTotals {
  readonly excusableCompensableDays: number;
  readonly excusableNonCompensableDays: number;
  readonly nonExcusableDays: number;
  readonly concurrentDays: number;
}

export interface AsPlannedVsAsBuiltReport {
  readonly baselineId: string;
  readonly baselineName: string;
  readonly plannedFinish: string | null;
  readonly currentFinish: string | null;
  readonly projectFinishVarianceDays: number | null;
  readonly rows: readonly AsPlannedVsAsBuiltRow[];
  readonly totals: CategoryTotals;
}

export interface TiaDelayEvent {
  readonly id: string;
  readonly name: string;
  readonly targetRowId: string;
  readonly addedDays: number;
  readonly category: DelayCategory;
  readonly note?: string;
}

export interface TiaReport {
  readonly preImpactFinish: string | null;
  readonly postImpactFinish: string | null;
  readonly milestoneRowId: string | null;
  readonly preImpactMilestoneFinish: string | null;
  readonly postImpactMilestoneFinish: string | null;
  readonly totalImpactDays: number;
  readonly newlyCriticalRowIds: readonly string[];
  readonly eventsApplied: readonly {
    readonly id: string;
    readonly name: string;
    readonly targetRowId: string;
    readonly addedDays: number;
    readonly category: DelayCategory;
  }[];
  readonly totals: CategoryTotals;
  readonly warnings: readonly string[];
}

export interface CollapsedRemoval {
  readonly rowId: string;
  readonly subtractDays: number;
  readonly category: DelayCategory;
}

export interface CollapsedAsBuiltReport {
  readonly currentFinish: string | null;
  readonly butForFinish: string | null;
  readonly recoverableDays: number;
  readonly appliedRemovals: readonly {
    readonly rowId: string;
    readonly name: string;
    readonly subtractedDays: number;
    readonly category: DelayCategory;
  }[];
  readonly totals: CategoryTotals;
  readonly warnings: readonly string[];
}

function projectWorkingCal(sheet: Sheet): WorkingCalendar {
  const defs = calendarsFor(sheet);
  const fromDay = toDayIndex("2015-01-01");
  const toDay = toDayIndex("2045-12-31");
  const compiled = compileCalendars(defs.length > 0 ? defs : [DEFAULT_CALENDAR], fromDay, toDay);
  const pid = sheet.schedule.projectCalendar?.id;
  return (pid ? compiled.get(pid) : undefined) ?? compiled.values().next().value!;
}

/** Signed working-day difference `(to - from)` using `cal`. */
function workingDayDelta(cal: WorkingCalendar, fromDate: string, toDate: string): number {
  const x = cal.snapForward(toDayIndex(fromDate));
  const y = cal.snapForward(toDayIndex(toDate));
  if (x === y) return 0;
  if (y > x) return cal.countWorkingDays(x, y) - 1;
  return -(cal.countWorkingDays(y, x) - 1);
}

function accumulateCategory(totals: {
  excusableCompensableDays: number;
  excusableNonCompensableDays: number;
  nonExcusableDays: number;
  concurrentDays: number;
}, category: DelayCategory, days: number): void {
  if (days <= 0) return;
  switch (category) {
    case "excusable-compensable":
      totals.excusableCompensableDays += days;
      break;
    case "excusable-non-compensable":
      totals.excusableNonCompensableDays += days;
      break;
    case "non-excusable":
      totals.nonExcusableDays += days;
      break;
    case "concurrent":
      totals.concurrentDays += days;
      break;
    case "none":
      break;
  }
}

export function asPlannedVsAsBuilt(
  sheet: Sheet,
  baseline: Baseline,
  derived: ScheduleResult | null,
  causesByRowId: Readonly<Record<string, DelayCauseInput>> = {},
): AsPlannedVsAsBuiltReport {
  const cal = projectWorkingCal(sheet);
  const actualStartCol = findSystemColumn(sheet.columns, "actualStart");
  const actualFinishCol = findSystemColumn(sheet.columns, "actualFinish");
  const parentIds = new Set(
    sheet.rows.map((r) => (r.parentId ? String(r.parentId) : null)).filter((p): p is string => Boolean(p)),
  );

  const totals = {
    excusableCompensableDays: 0,
    excusableNonCompensableDays: 0,
    nonExcusableDays: 0,
    concurrentDays: 0,
  };

  let plannedFinish: string | null = null;
  let currentFinish: string | null = derived?.projectFinish ?? null;
  const rows: AsPlannedVsAsBuiltRow[] = [];

  for (const row of sheet.rows) {
    const id = String(row.id);
    if (parentIds.has(id)) continue;
    const baseRow = baseline.rows[id];
    const task = derived?.tasks.get(id);
    const pStart = baseRow?.start ?? null;
    const pFinish = baseRow?.finish ?? null;

    const aStartRaw = actualStartCol ? row.cells[actualStartCol.id] : undefined;
    const aFinishRaw = actualFinishCol ? row.cells[actualFinishCol.id] : undefined;
    const curStart =
      typeof aStartRaw === "string" && aStartRaw ? aStartRaw : (task?.start ?? null);
    const curFinish =
      typeof aFinishRaw === "string" && aFinishRaw ? aFinishRaw : (task?.finish ?? null);

    if (pFinish && (!plannedFinish || pFinish > plannedFinish)) plannedFinish = pFinish;
    if (!derived && curFinish && (!currentFinish || curFinish > currentFinish)) currentFinish = curFinish;

    const startVar = pStart && curStart ? workingDayDelta(cal, pStart, curStart) : null;
    const finishVar = pFinish && curFinish ? workingDayDelta(cal, pFinish, curFinish) : null;
    const cause = causesByRowId[id];
    const category: DelayCategory = cause?.category ?? (finishVar && finishVar > 0 ? "non-excusable" : "none");
    if (finishVar && finishVar > 0) {
      accumulateCategory(totals, category, finishVar);
    }

    rows.push({
      rowId: id,
      name: rowLabel([row], sheet.columns, id),
      plannedStart: pStart,
      plannedFinish: pFinish,
      actualOrCurrentStart: curStart,
      actualOrCurrentFinish: curFinish,
      startVarianceDays: startVar,
      finishVarianceDays: finishVar,
      critical: task?.critical ?? false,
      category,
      note: cause?.note ?? "",
    });
  }

  const projectFinishVarianceDays =
    plannedFinish && currentFinish ? workingDayDelta(cal, plannedFinish, currentFinish) : null;

  return {
    baselineId: baseline.id,
    baselineName: baseline.name,
    plannedFinish,
    currentFinish,
    projectFinishVarianceDays,
    rows,
    totals,
  };
}

function adjustRowDuration(
  sheet: Sheet,
  deltasByRowId: ReadonlyMap<string, number>,
): { sheet: Sheet; warnings: string[]; actualDeltas: Map<string, number> } {
  const durCol = findSystemColumn(sheet.columns, "duration");
  if (!durCol) return { sheet, warnings: ["Sheet has no Duration column."], actualDeltas: new Map() };

  const hoursPerDay = hoursPerDayOf(sheet.schedule);
  const warnings: string[] = [];
  const actualDeltas = new Map<string, number>();

  const nextRows = sheet.rows.map((r) => {
    const id = String(r.id);
    const delta = deltasByRowId.get(id);
    if (!delta) return r;
    const raw = r.cells[durCol.id];
    let currentDays = 0;
    let elapsed = false;
    if (raw !== undefined && raw !== null && raw !== "") {
      try {
        const d = parseDuration(raw as string | number, hoursPerDay);
        currentDays = d.days;
        elapsed = d.elapsed;
      } catch {
        warnings.push(`Could not parse duration for row "${rowLabel(sheet.rows, sheet.columns, id)}".`);
        return r;
      }
    }
    const nextDays = Math.max(0, currentDays + delta);
    actualDeltas.set(id, Math.round((nextDays - currentDays) * 100) / 100);
    return {
      ...r,
      cells: {
        ...r.cells,
        [durCol.id]: `${nextDays}${elapsed ? "ed" : "d"}`,
      },
    };
  });

  return { sheet: { ...sheet, rows: nextRows }, warnings, actualDeltas };
}

export function runTimeImpactAnalysis(
  sheet: Sheet,
  events: readonly TiaDelayEvent[],
  options: { readonly milestoneRowId?: string | null } = {},
): TiaReport {
  const cals = calendarsFor(sheet);
  const cal = projectWorkingCal(sheet);
  const before = scheduleSheet(sheet, cals);
  const deltas = new Map<string, number>();
  for (const ev of events) {
    if (!Number.isFinite(ev.addedDays) || ev.addedDays <= 0) continue;
    deltas.set(ev.targetRowId, (deltas.get(ev.targetRowId) ?? 0) + ev.addedDays);
  }
  const adjusted = adjustRowDuration(sheet, deltas);
  const after = scheduleSheet(adjusted.sheet, cals);

  const preFinish = before?.projectFinish ?? null;
  const postFinish = after?.projectFinish ?? null;
  const milestoneRowId = options.milestoneRowId ?? null;
  const preMs = milestoneRowId ? (before?.tasks.get(milestoneRowId)?.finish ?? null) : null;
  const postMs = milestoneRowId ? (after?.tasks.get(milestoneRowId)?.finish ?? null) : null;

  const targetBefore = milestoneRowId ? preMs : preFinish;
  const targetAfter = milestoneRowId ? postMs : postFinish;
  const totalImpactDays =
    targetBefore && targetAfter ? workingDayDelta(cal, targetBefore, targetAfter) : 0;

  const newlyCriticalRowIds: string[] = [];
  if (after && before) {
    for (const [id, t] of after.tasks) {
      if (t.role === "summary" || !t.critical) continue;
      if (!before.tasks.get(id)?.critical) newlyCriticalRowIds.push(id);
    }
  }

  const totals = {
    excusableCompensableDays: 0,
    excusableNonCompensableDays: 0,
    nonExcusableDays: 0,
    concurrentDays: 0,
  };
  const eventsApplied = events.map((ev) => {
    accumulateCategory(totals, ev.category, ev.addedDays);
    return {
      id: ev.id,
      name: ev.name,
      targetRowId: ev.targetRowId,
      addedDays: ev.addedDays,
      category: ev.category,
    };
  });

  return {
    preImpactFinish: preFinish,
    postImpactFinish: postFinish,
    milestoneRowId,
    preImpactMilestoneFinish: preMs,
    postImpactMilestoneFinish: postMs,
    totalImpactDays,
    newlyCriticalRowIds,
    eventsApplied,
    totals,
    warnings: adjusted.warnings,
  };
}

export function runCollapsedAsBuilt(
  sheet: Sheet,
  removals: readonly CollapsedRemoval[],
): CollapsedAsBuiltReport {
  const cals = calendarsFor(sheet);
  const cal = projectWorkingCal(sheet);
  const before = scheduleSheet(sheet, cals);
  const deltas = new Map<string, number>();
  for (const rem of removals) {
    if (!Number.isFinite(rem.subtractDays) || rem.subtractDays <= 0) continue;
    deltas.set(rem.rowId, (deltas.get(rem.rowId) ?? 0) - rem.subtractDays);
  }
  const adjusted = adjustRowDuration(sheet, deltas);
  const after = scheduleSheet(adjusted.sheet, cals);

  const curFinish = before?.projectFinish ?? null;
  const butForFinish = after?.projectFinish ?? null;
  const recoverableDays =
    curFinish && butForFinish ? Math.max(0, workingDayDelta(cal, butForFinish, curFinish)) : 0;

  const totals = {
    excusableCompensableDays: 0,
    excusableNonCompensableDays: 0,
    nonExcusableDays: 0,
    concurrentDays: 0,
  };
  const appliedRemovals = removals.map((rem) => {
    const subtracted = Math.max(0, -(adjusted.actualDeltas.get(rem.rowId) ?? 0));
    accumulateCategory(totals, rem.category, subtracted);
    return {
      rowId: rem.rowId,
      name: rowLabel(sheet.rows, sheet.columns, rem.rowId),
      subtractedDays: subtracted,
      category: rem.category,
    };
  });

  return {
    currentFinish: curFinish,
    butForFinish,
    recoverableDays,
    appliedRemovals,
    totals,
    warnings: adjusted.warnings,
  };
}

export function forensicDelayToMarkdown(report: AsPlannedVsAsBuiltReport): string {
  const lines = [
    `# Forensic Delay Analysis — ${report.baselineName}`,
    "",
    `- Planned finish: ${report.plannedFinish ?? "—"}`,
    `- Current finish: ${report.currentFinish ?? "—"}`,
    `- Net finish variance: ${report.projectFinishVarianceDays !== null ? `${report.projectFinishVarianceDays}d` : "—"}`,
    `- Excusable compensable: ${report.totals.excusableCompensableDays}d | Excusable non-compensable: ${report.totals.excusableNonCompensableDays}d | Non-excusable: ${report.totals.nonExcusableDays}d | Concurrent: ${report.totals.concurrentDays}d`,
    "",
    "| Task | Planned | Current / Actual | Start Δ | Finish Δ | Critical | Category |",
    "|---|---|---|---:|---:|:---:|---|",
  ];
  for (const r of report.rows) {
    lines.push(
      `| ${r.name} | ${r.plannedStart ?? "—"} → ${r.plannedFinish ?? "—"} | ${r.actualOrCurrentStart ?? "—"} → ${r.actualOrCurrentFinish ?? "—"} | ${r.startVarianceDays ?? "—"} | ${r.finishVarianceDays ?? "—"} | ${r.critical ? "Yes" : "No"} | ${r.category} |`,
    );
  }
  return lines.join("\n");
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function forensicDelayToCsv(report: AsPlannedVsAsBuiltReport): string {
  const out = [
    "rowId,task,plannedStart,plannedFinish,currentStart,currentFinish,startVarianceDays,finishVarianceDays,critical,category,note",
  ];
  for (const r of report.rows) {
    out.push(
      [
        r.rowId,
        r.name,
        r.plannedStart ?? "",
        r.plannedFinish ?? "",
        r.actualOrCurrentStart ?? "",
        r.actualOrCurrentFinish ?? "",
        r.startVarianceDays ?? "",
        r.finishVarianceDays ?? "",
        r.critical,
        r.category,
        r.note,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return out.join("\n");
}

export function forensicDelayToJson(report: AsPlannedVsAsBuiltReport): string {
  return JSON.stringify(report, null, 2);
}
