import type { Sheet } from "../model";
import { toDayIndex } from "../model/dates";
import { scheduleProject } from "./bridge";
import type { ScheduleResult } from "./schedule/types";

export interface SheetPortfolioEntry {
  sheetId: string;
  name: string;
  scheduleEnabled: boolean;
  totalRows: number;
  scheduledTasks: number;
  milestones: number;
  completedTasks: number;
  overdueTasks: number;
  criticalTasks: number;
  earliestStart: string | null;
  latestFinish: string | null;
  averagePercentComplete: number;
}

export interface PortfolioSummary {
  sheetCount: number;
  totalRows: number;
  scheduledTasks: number;
  milestones: number;
  completedTasks: number;
  overdueTasks: number;
  criticalTasks: number;
  earliestStart: string | null;
  latestFinish: string | null;
  averagePercentComplete: number;
  sheets: SheetPortfolioEntry[];
}

export function computePortfolioSummary(
  projectSheets: readonly Sheet[],
  activeSheetId: string,
  activeDerived: ScheduleResult | null,
  todayIso: string,
): PortfolioSummary {
  const todayDay = toDayIndex(todayIso.slice(0, 10));
  const entries: SheetPortfolioEntry[] = [];

  for (const s of projectSheets) {
    const derived =
      !s.scheduleEnabled
        ? null
        : String(s.id) === activeSheetId
          ? activeDerived
          : scheduleProject(projectSheets, s.id);

    let scheduledTasks = 0;
    let milestones = 0;
    let completedTasks = 0;
    let overdueTasks = 0;
    let criticalTasks = 0;
    let pctSum = 0;
    let earliestStart: string | null = null;
    let latestFinish: string | null = null;

    if (derived) {
      for (const task of derived.tasks.values()) {
        if (task.role === "summary") continue;
        scheduledTasks++;
        if (task.role === "milestone") milestones++;
        if (task.critical) criticalTasks++;
        const pct = task.percentCompleteDuration ?? 0;
        pctSum += pct;
        if (pct >= 100) completedTasks++;
        else if (task.finishDay < todayDay) overdueTasks++;
        if (!earliestStart || task.start < earliestStart) earliestStart = task.start;
        if (!latestFinish || task.finish > latestFinish) latestFinish = task.finish;
      }
    }

    entries.push({
      sheetId: String(s.id),
      name: s.name,
      scheduleEnabled: s.scheduleEnabled,
      totalRows: s.rows.length,
      scheduledTasks,
      milestones,
      completedTasks,
      overdueTasks,
      criticalTasks,
      earliestStart,
      latestFinish,
      averagePercentComplete: scheduledTasks > 0 ? Math.round(pctSum / scheduledTasks) : 0,
    });
  }

  let totalRows = 0;
  let scheduledTasks = 0;
  let milestones = 0;
  let completedTasks = 0;
  let overdueTasks = 0;
  let criticalTasks = 0;
  let earliestStart: string | null = null;
  let latestFinish: string | null = null;
  let weightedPct = 0;

  for (const e of entries) {
    totalRows += e.totalRows;
    scheduledTasks += e.scheduledTasks;
    milestones += e.milestones;
    completedTasks += e.completedTasks;
    overdueTasks += e.overdueTasks;
    criticalTasks += e.criticalTasks;
    weightedPct += e.averagePercentComplete * e.scheduledTasks;
    if (e.earliestStart && (!earliestStart || e.earliestStart < earliestStart)) earliestStart = e.earliestStart;
    if (e.latestFinish && (!latestFinish || e.latestFinish > latestFinish)) latestFinish = e.latestFinish;
  }

  return {
    sheetCount: entries.length,
    totalRows,
    scheduledTasks,
    milestones,
    completedTasks,
    overdueTasks,
    criticalTasks,
    earliestStart,
    latestFinish,
    averagePercentComplete: scheduledTasks > 0 ? Math.round(weightedPct / scheduledTasks) : 0,
    sheets: entries,
  };
}
