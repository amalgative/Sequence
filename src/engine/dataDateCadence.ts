import { fromDayIndex, toDayIndex } from "../model/dates";
import type { DataDateCadence } from "./settings/schema";

export interface DataDateCadenceStatus {
  cadence: DataDateCadence;
  currentDataDate: string | null;
  nextDate: string | null;
  overdueDays: number;
  status: "unconfigured" | "noDataDate" | "onTrack" | "dueToday" | "overdue";
}

function daysInMonth(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

/**
 * Compute the next reporting date from `isoDate` under `cadence` without reading the wall clock.
 */
export function advanceByCadence(
  isoDate: string,
  cadence: Exclude<DataDateCadence, "none">,
): string {
  if (cadence === "weekly") return fromDayIndex(toDayIndex(isoDate) + 7);
  if (cadence === "fortnightly") return fromDayIndex(toDayIndex(isoDate) + 14);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return fromDayIndex(toDayIndex(isoDate) + 30);
  let y = Number(m[1]);
  let mo = Number(m[2]) + 1;
  const d = Number(m[3]);
  if (mo > 12) {
    y += 1;
    mo = 1;
  }
  const clamped = Math.min(d, daysInMonth(y, mo));
  return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

/**
 * Evaluate whether a schedule's data date is on track, due today, or overdue relative to `today`.
 */
export function evaluateDataDateCadence(
  currentDataDate: string | null | undefined,
  cadence: DataDateCadence,
  today: string,
): DataDateCadenceStatus {
  if (cadence === "none") {
    return {
      cadence,
      currentDataDate: currentDataDate ?? null,
      nextDate: null,
      overdueDays: 0,
      status: "unconfigured",
    };
  }
  if (!currentDataDate) {
    return {
      cadence,
      currentDataDate: null,
      nextDate: today,
      overdueDays: 0,
      status: "noDataDate",
    };
  }
  const nextDate = advanceByCadence(currentDataDate, cadence);
  const diff = toDayIndex(today) - toDayIndex(nextDate);
  const overdueDays = Math.max(0, diff);
  const status: DataDateCadenceStatus["status"] =
    diff > 0 ? "overdue" : diff === 0 ? "dueToday" : "onTrack";
  return {
    cadence,
    currentDataDate,
    nextDate,
    overdueDays,
    status,
  };
}
