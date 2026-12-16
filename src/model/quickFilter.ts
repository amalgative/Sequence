import type { Column, Row } from "./index";
import type { ValueReader } from "./formatting";
import { isMilestone, parseDuration, type Duration } from "./duration";

export interface QuickFilterState {
  readonly text: string;
  readonly criticalOnly: boolean;
  readonly milestonesOnly: boolean;
  readonly incompleteOnly: boolean;
  readonly overdueOnly: boolean;
}

export const EMPTY_QUICK_FILTER: QuickFilterState = {
  text: "",
  criticalOnly: false,
  milestonesOnly: false,
  incompleteOnly: false,
  overdueOnly: false,
};

/** True when at least one quick filter criterion is active. */
export function isQuickFilterActive(f: QuickFilterState): boolean {
  return (
    f.text.trim() !== "" ||
    f.criticalOnly ||
    f.milestonesOnly ||
    f.incompleteOnly ||
    f.overdueOnly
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
  readonly finishDay?: number;
  readonly deadlineMissed?: boolean;
  readonly todayDay?: number;
}): boolean {
  const { row, columns, read, filter } = args;
  if (filter.criticalOnly && !args.isCritical) return false;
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
  if (filter.overdueOnly) {
    if (pct >= 100) return false;
    const pastToday =
      args.finishDay !== undefined &&
      args.todayDay !== undefined &&
      args.finishDay < args.todayDay;
    if (!args.deadlineMissed && !pastToday) return false;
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
