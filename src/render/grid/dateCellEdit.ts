/**
 * Direct grid editing for scheduled Start and Finish dates.
 *
 * Keeps `model/column.ts`'s `isDerivedColumn` and `isManualEditableDateCell` untouched so
 * automation, search, exports, and replication still respect engine ownership, while giving
 * human grid users direct Start/Finish date input and calendar picking:
 * - Start: routes through `proposeMove` / `proposeActualMove` (constraints, manual dates, or actuals)
 * - Finish: recalculates working-day (or elapsed) duration when unstarted/inProgress, or moves actualFinish when complete
 */

import { findSystemColumn, type Sheet } from "../../model";
import { toDayIndex, type DateStr } from "../../model/dates";
import { parseDuration } from "../../model/duration";
import { hoursPerDayOf } from "../../model/scheduleSettings";
import { rowCalendarResolver } from "../../engine/bridge";
import { compileCalendars } from "../../engine/calendar/calendar";
import type { ScheduleResult } from "../../engine/schedule/types";
import {
  logicEarliest,
  moveNoticeText,
  moveWrites,
  proposeActualMove,
  proposeMove,
  type MoveWrite,
} from "../scheduleMove";

export interface GridDateEditPlan {
  writes: MoveWrite[];
  notice?: string;
  tone?: "info" | "refusal";
  error?: string;
}

/**
 * Whether a grid `Start` or `Finish` cell is directly editable by the user
 * (any task row, auto or manual, excluding summaries and hammocks).
 */
export function isEditableScheduleDateCell(
  col: { system?: string | null },
  role?: string,
): boolean {
  return (col.system === "start" || col.system === "finish") && role !== "summary" && role !== "hammock";
}

function parseDurationOrDefault(cell: unknown, hoursPerDay: number): { days: number; elapsed: boolean } {
  if (typeof cell === "number") return parseDuration(cell, hoursPerDay);
  const trimmed = String(cell ?? "").trim();
  if (!trimmed) return { days: 1, elapsed: false };
  try {
    return parseDuration(trimmed, hoursPerDay);
  } catch {
    return { days: 1, elapsed: false };
  }
}

export function planGridScheduleDateEdit(input: {
  sheet: Sheet;
  derived: ScheduleResult;
  rowId: string;
  field: "start" | "finish";
  targetDate: DateStr | null;
  nameOf: (rowId: string) => string;
  fmt?: (d: DateStr) => string;
  today?: DateStr;
}): GridDateEditPlan {
  const { sheet, derived, rowId, field, targetDate, nameOf } = input;
  const fmt = input.fmt ?? ((d: DateStr) => d);
  const task = derived.tasks.get(rowId);
  const row = sheet.rows.find((r) => String(r.id) === rowId);
  if (!task || !row || task.role === "summary" || task.role === "hammock") {
    return { writes: [] };
  }

  if (field === "start") {
    if (targetDate === null) {
      const constraintCol = findSystemColumn(sheet.columns, "constraint");
      const dateCol = findSystemColumn(sheet.columns, "constraintDate");
      if (!constraintCol || !dateCol) return { writes: [] };
      const hasConstraint =
        String(row.cells[constraintCol.id] ?? "").trim() !== "" ||
        String(row.cells[dateCol.id] ?? "").trim() !== "";
      if (!hasConstraint) return { writes: [] };
      return {
        writes: [
          { rowId, columnId: constraintCol.id, value: "" },
          { rowId, columnId: dateCol.id, value: "" },
        ],
        notice: `${nameOf(rowId) || "The row"}: cleared date constraint.`,
        tone: "info",
      };
    }

    if (targetDate === task.start) return { writes: [] };
    const days = toDayIndex(targetDate) - task.startDay;
    const proposal =
      task.status !== "notStarted"
        ? proposeActualMove(sheet, derived, rowId, days, "start", input.today)
        : proposeMove(sheet, derived, rowId, days, days < 0 ? logicEarliest(sheet, rowId) : null, input.today);
    if (!proposal) return { writes: [] };
    const writes = moveWrites(proposal);
    const hasLimit =
      (proposal.kind === "noop" || proposal.kind === "constraint") && !!proposal.limit;
    const hasActualLimit =
      (proposal.kind === "noop" || proposal.kind === "actual") && !!proposal.actualLimit;
    return {
      writes,
      notice: moveNoticeText(proposal, nameOf, fmt),
      tone: writes.length === 0 || hasLimit || hasActualLimit ? "refusal" : "info",
    };
  }

  // field === "finish"
  if (targetDate === null || targetDate === task.finish) return { writes: [] };
  if (task.status === "complete") {
    const days = toDayIndex(targetDate) - task.finishDay;
    const proposal = proposeActualMove(sheet, derived, rowId, days, "finish", input.today);
    if (!proposal) return { writes: [] };
    const writes = moveWrites(proposal);
    const hasActualLimit =
      (proposal.kind === "noop" || proposal.kind === "actual") && !!proposal.actualLimit;
    return {
      writes,
      notice: moveNoticeText(proposal, nameOf, fmt),
      tone: writes.length === 0 || hasActualLimit ? "refusal" : "info",
    };
  }

  const targetDay = toDayIndex(targetDate);
  if (targetDay < task.startDay) {
    return { writes: [], error: "Finish date cannot be before Start date." };
  }
  const durCol = findSystemColumn(sheet.columns, "duration");
  if (!durCol) {
    return { writes: [], error: "This sheet has no Duration column." };
  }
  const parsed = parseDurationOrDefault(row.cells[durCol.id], hoursPerDayOf(sheet.schedule));
  let value: string;
  if (parsed.elapsed) {
    const days = Math.max(1, targetDay - task.startDay + 1);
    value = `${days}ed`;
  } else {
    const resolver = rowCalendarResolver(sheet);
    const calId = task.explanation.calendar.id || resolver.idOf(row);
    const def = resolver.defs.find((d) => d.id === calId) ?? resolver.defs[0]!;
    const cal = compileCalendars(
      [def],
      Math.min(task.startDay, targetDay) - 7,
      Math.max(task.startDay, targetDay) + 7,
    ).get(def.id)!;
    const workingDays = Math.max(1, cal.countWorkingDays(task.startDay, targetDay));
    value = `${workingDays}d`;
  }
  return {
    writes: [{ rowId, columnId: durCol.id, value }],
    notice: `${nameOf(rowId) || "The row"}: duration ${value}.`,
    tone: "info",
  };
}
