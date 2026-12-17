/**
 * Baseline & float erosion trend analysis — `spec.md` §5.1–5.2.
 *
 * Pure engine derivation over captured immutable baselines plus the live schedule
 * result (`derived`), comparing how projected finish dates and float evolve.
 */

import type { Sheet } from "../model";
import { fromDayIndex, toDayIndex } from "../model/dates";
import type { ScheduleResult } from "./schedule/types";

export interface BaselineTrendPoint {
  readonly id: string;
  readonly label: string;
  readonly isCurrent: boolean;
  readonly takenAt: string;
  readonly projectFinish: string | null;
  readonly projectFinishDay: number | null;
  /** Working/calendar day delta relative to the earliest baseline (`+N` means later finish). */
  readonly finishDriftDays: number;
  /** Rows whose finish moved later than in the initial baseline. */
  readonly slippedRows: number;
  readonly criticalCount: number | null;
  readonly avgFloatDays: number | null;
}

export function computeBaselineTrend(
  sheet: Sheet,
  derived: ScheduleResult | null,
): BaselineTrendPoint[] {
  const ordered = [...sheet.baselines].sort((a, b) => a.takenAt.localeCompare(b.takenAt));
  if (ordered.length === 0) return [];

  const summaryIds = new Set<string>();
  for (const row of sheet.rows) {
    if (row.parentId) summaryIds.add(String(row.parentId));
  }

  const firstBl = ordered[0]!;
  const firstRowFinishDay = new Map<string, number>();
  for (const [rowId, blRow] of Object.entries(firstBl.rows)) {
    if (!blRow.finish) continue;
    firstRowFinishDay.set(rowId, toDayIndex(blRow.finish));
  }

  let anchorFinishDay: number | null = null;
  for (const [rowId, day] of firstRowFinishDay) {
    if (summaryIds.has(rowId) && firstRowFinishDay.size > 1) continue;
    if (anchorFinishDay === null || day > anchorFinishDay) anchorFinishDay = day;
  }

  const points: BaselineTrendPoint[] = ordered.map((b, idx) => {
    let maxDay: number | null = null;
    let slippedRows = 0;
    for (const [rowId, blRow] of Object.entries(b.rows)) {
      if (!blRow.finish) continue;
      const d = toDayIndex(blRow.finish);
      if (!(summaryIds.has(rowId) && Object.keys(b.rows).length > 1)) {
        if (maxDay === null || d > maxDay) maxDay = d;
      }
      if (idx > 0) {
        const initDay = firstRowFinishDay.get(rowId);
        if (initDay !== undefined && d > initDay) slippedRows += 1;
      }
    }
    const drift = anchorFinishDay !== null && maxDay !== null ? maxDay - anchorFinishDay : 0;
    return {
      id: b.id,
      label: b.name,
      isCurrent: false,
      takenAt: b.takenAt.slice(0, 10),
      projectFinish: maxDay !== null ? fromDayIndex(maxDay) : null,
      projectFinishDay: maxDay,
      finishDriftDays: drift,
      slippedRows,
      criticalCount: null,
      avgFloatDays: null,
    };
  });

  // Live ("Current") point from engine result
  let curMaxDay: number | null = derived?.projectFinishDay ?? null;
  let slippedCurrent = 0;
  let criticalCount = 0;
  let floatSum = 0;
  let floatCount = 0;

  if (derived) {
    for (const [rowId, t] of derived.tasks) {
      if (t.role !== "summary") {
        if (curMaxDay === null || t.finishDay > curMaxDay) curMaxDay = t.finishDay;
        const initDay = firstRowFinishDay.get(String(rowId));
        if (initDay !== undefined && t.finishDay > initDay) slippedCurrent += 1;
        if (t.critical) criticalCount += 1;
        if (typeof t.totalFloat === "number" && Number.isFinite(t.totalFloat)) {
          floatSum += t.totalFloat;
          floatCount += 1;
        }
      }
    }
  }

  points.push({
    id: "__current__",
    label: "Current",
    isCurrent: true,
    takenAt: sheet.schedule.dataDate || "",
    projectFinish: curMaxDay !== null ? fromDayIndex(curMaxDay) : (derived?.projectFinish ?? null),
    projectFinishDay: curMaxDay,
    finishDriftDays: anchorFinishDay !== null && curMaxDay !== null ? curMaxDay - anchorFinishDay : 0,
    slippedRows: slippedCurrent,
    criticalCount: derived ? criticalCount : null,
    avgFloatDays: floatCount > 0 ? Math.round((floatSum / floatCount) * 10) / 10 : null,
  });

  return points;
}
