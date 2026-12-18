import type { Column, Row } from "./index";
import type { ValueReader } from "./formatting";
import { isMilestone, parseDuration, type Duration } from "./duration";

export interface QuickFilterState {
  readonly text: string;
  readonly criticalOnly: boolean;
  readonly milestonesOnly: boolean;
  readonly incompleteOnly: boolean;
  readonly overdueOnly: boolean;
  readonly slippedOnly: boolean;
  readonly dueIn7DaysOnly: boolean;
  readonly thisWeekOnly: boolean;
  readonly inProgressOnly: boolean;
  readonly unassignedOnly: boolean;
  readonly boardLinkedOnly: boolean;
  readonly approvedOnly: boolean;
  readonly reviseOnly: boolean;
  readonly submittalsOnly: boolean;
}

export const EMPTY_QUICK_FILTER: QuickFilterState = {
  text: "",
  criticalOnly: false,
  milestonesOnly: false,
  incompleteOnly: false,
  overdueOnly: false,
  slippedOnly: false,
  dueIn7DaysOnly: false,
  thisWeekOnly: false,
  inProgressOnly: false,
  unassignedOnly: false,
  boardLinkedOnly: false,
  approvedOnly: false,
  reviseOnly: false,
  submittalsOnly: false,
};

/** True when at least one quick filter criterion is active. */
export function isQuickFilterActive(f: QuickFilterState): boolean {
  return (
    f.text.trim() !== "" ||
    f.criticalOnly ||
    f.milestonesOnly ||
    f.incompleteOnly ||
    f.overdueOnly ||
    f.slippedOnly ||
    f.dueIn7DaysOnly ||
    f.thisWeekOnly ||
    f.inProgressOnly ||
    f.unassignedOnly ||
    f.boardLinkedOnly ||
    f.approvedOnly ||
    f.reviseOnly ||
    f.submittalsOnly
  );
}

/** Pure predicate used by Grid and Gantt together via `arrange()` / `buildRowModel()`. */
export function matchesQuickFilter(args: {
  readonly row: Row;
  readonly columns: readonly Column[];
  readonly read?: ValueReader;
  readonly filter: QuickFilterState;
  readonly isCritical?: boolean;
  readonly taskRole?: "task" | "milestone" | "summary" | "hammock";
  readonly percentComplete?: number;
  readonly startDay?: number;
  readonly finishDay?: number;
  readonly deadlineMissed?: boolean;
  readonly slipped?: boolean;
  readonly todayDay?: number;
  readonly hasAssignee?: boolean;
  readonly hasStudioBoard?: boolean;
  readonly studioBoardApproval?: "approved" | "revise" | "hold" | null;
  readonly hasSubmittals?: boolean;
}): boolean {
  const { row, columns, read, filter } = args;
  if (filter.criticalOnly && !args.isCritical) return false;
  if (filter.boardLinkedOnly && !args.hasStudioBoard) return false;
  if (filter.approvedOnly && args.studioBoardApproval !== "approved") return false;
  if (filter.reviseOnly && args.studioBoardApproval !== "revise") return false;
  if (filter.submittalsOnly && !args.hasSubmittals) return false;
  if (filter.milestonesOnly) {
    if (args.taskRole !== undefined) {
      if (args.taskRole !== "milestone") return false;
    } else {
      const durCol = columns.find((c) => c.system === "duration");
      const rawDur = durCol ? row.cells[durCol.id] : undefined;
      let parsed: Duration | null = null;
      if (typeof rawDur === "number" || typeof rawDur === "string") {
        try {
          parsed = parseDuration(rawDur);
        } catch {
          parsed = null;
        }
      }
      if (!parsed || !isMilestone(parsed)) return false;
    }
  }
  const pct = args.percentComplete ?? 0;
  if (filter.incompleteOnly && pct >= 100) return false;
  if (filter.inProgressOnly && !(pct > 0 && pct < 100)) return false;
  if (filter.unassignedOnly) {
    if (args.hasAssignee === true) return false;
    if (args.hasAssignee === undefined) {
      const assignedInCells = columns.some((c) => {
        if (c.system !== "owner" && c.type !== "contact" && c.type !== "resourceAssignment") return false;
        const v = read ? read(row.id, c.id) : row.cells[c.id];
        if (v === null || v === undefined) return false;
        if (Array.isArray(v)) return v.length > 0;
        return String(v).trim() !== "";
      });
      if (assignedInCells) return false;
    }
  }
  if (filter.overdueOnly) {
    if (pct >= 100) return false;
    const pastToday =
      args.finishDay !== undefined &&
      args.todayDay !== undefined &&
      args.finishDay < args.todayDay;
    if (!args.deadlineMissed && !pastToday) return false;
  }
  if (filter.slippedOnly && !args.slipped) return false;
  if (filter.dueIn7DaysOnly) {
    if (pct >= 100) return false;
    if (
      args.finishDay === undefined ||
      args.todayDay === undefined ||
      args.finishDay < args.todayDay ||
      args.finishDay > args.todayDay + 7
    ) {
      return false;
    }
  }
  if (filter.thisWeekOnly) {
    if (args.todayDay === undefined) return false;
    const offset = (((args.todayDay + 3) % 7) + 7) % 7;
    const weekStart = args.todayDay - offset;
    const weekEnd = weekStart + 6;
    const overlapsSpan =
      args.startDay !== undefined &&
      args.finishDay !== undefined &&
      args.finishDay >= weekStart &&
      args.startDay <= weekEnd;
    const startsInWeek =
      args.startDay !== undefined && args.startDay >= weekStart && args.startDay <= weekEnd;
    const finishesInWeek =
      args.finishDay !== undefined && args.finishDay >= weekStart && args.finishDay <= weekEnd;
    if (!overlapsSpan && !startsInWeek && !finishesInWeek) return false;
  }
  const needle = filter.text.trim().toLowerCase();
  if (needle !== "") {
    const hit = columns.some((c) => {
      const v = read ? read(row.id, c.id) : row.cells[c.id];
      if (v === null || v === undefined || v === "") return false;
      return String(v).toLowerCase().includes(needle);
    });
    if (!hit) return false;
  }
  return true;
}
