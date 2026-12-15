import type { CellValue, Sheet } from "../../model";
import { findSystemColumn } from "../../model/column";
import { parseDuration } from "../../model/duration";
import { hoursPerDayOf } from "../../model/scheduleSettings";
import type { ScheduleResult } from "../../engine/schedule/types";

export interface ProgressDragPlan {
  writes: Array<{ rowId: string; columnId: string; value: CellValue }>;
  text: string;
}

/**
 * Plan atomic cell updates for dragging a Gantt bar's progress handle (`zone === "progress"`).
 *
 * Updates `% Complete (Duration)`, `Remaining Duration` (matching the default `remainingDuration`
 * engine progress basis), and `Actual Start` / `Actual Finish` when reaching or leaving 100% / 0%,
 * so the drag immediately recomputes progress in one undoable batch.
 */
export function planProgressDrag(input: {
  sheet: Sheet;
  result: ScheduleResult;
  rowId: string;
  pct: number;
  nameOf: (id: string) => string;
}): ProgressDragPlan | null {
  const { sheet, result, rowId, nameOf } = input;
  const row = sheet.rows.find((r) => String(r.id) === rowId);
  const task = result.tasks.get(rowId);
  if (!row || !task || task.role === "summary" || task.role === "hammock" || task.role === "milestone") {
    return null;
  }

  const clamped = Math.max(0, Math.min(1, input.pct));
  const rounded = Math.round(clamped * 100) / 100;
  const wholePct = Math.round(rounded * 100);

  const durationCol = findSystemColumn(sheet.columns, "duration");
  const remainingCol = findSystemColumn(sheet.columns, "remainingDuration");
  const pctCol = findSystemColumn(sheet.columns, "percentCompleteDuration");
  const actualStartCol = findSystemColumn(sheet.columns, "actualStart");
  const actualFinishCol = findSystemColumn(sheet.columns, "actualFinish");

  const durationDays =
    durationCol
      ? (parseDuration(String(row.cells[durationCol.id] ?? ""), hoursPerDayOf(sheet.schedule))?.days ?? 0)
      : 0;
  const remDays = Math.max(0, Math.round(durationDays * (1 - rounded) * 10) / 10);

  const writes: ProgressDragPlan["writes"] = [];
  if (pctCol) {
    writes.push({ rowId, columnId: pctCol.id, value: rounded <= 0 ? "" : rounded });
  }
  if (remainingCol) {
    writes.push({
      rowId,
      columnId: remainingCol.id,
      value: rounded <= 0 ? "" : rounded >= 1 ? "0d" : `${remDays}d`,
    });
  }
  if (actualFinishCol) {
    if (rounded >= 1) {
      writes.push({ rowId, columnId: actualFinishCol.id, value: task.finish });
      if (actualStartCol && !row.cells[actualStartCol.id]) {
        writes.push({ rowId, columnId: actualStartCol.id, value: task.start });
      }
    } else if (row.cells[actualFinishCol.id]) {
      writes.push({ rowId, columnId: actualFinishCol.id, value: "" });
    }
  }
  if (actualStartCol && rounded <= 0 && row.cells[actualStartCol.id]) {
    writes.push({ rowId, columnId: actualStartCol.id, value: "" });
  }

  const name = nameOf(rowId) || "Row";
  const text =
    wholePct >= 100
      ? `${name} marked 100% complete.`
      : wholePct <= 0
        ? `${name} reset to 0% complete.`
        : `${name}: ${wholePct}% complete (${remDays}d remaining).`;

  return { writes, text };
}
