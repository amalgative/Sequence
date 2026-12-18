import type { Sheet } from "../model";
import type { ScheduleResult } from "./schedule/types";

export interface ExecutiveMilestoneGate {
  readonly rowId: string;
  readonly title: string;
  readonly date: string;
  readonly dayIndex: number;
  readonly critical: boolean;
  readonly complete: boolean;
}

/**
 * Extract chronologically ordered milestone gates from a scheduled sheet for
 * Executive Client View strips and plotted output title headers.
 */
export function extractExecutiveMilestoneGates(
  sheet: Sheet,
  derived: ScheduleResult | null,
  limit = 8,
): ExecutiveMilestoneGate[] {
  if (!derived || limit <= 0) return [];
  const titleCol = sheet.columns[0];
  const gates: { gate: ExecutiveMilestoneGate; rowOrder: number }[] = [];

  sheet.rows.forEach((row, idx) => {
    const task = derived.tasks.get(row.id);
    if (!task || task.role !== "milestone") return;
    const rawTitle = titleCol ? String(row.cells[titleCol.id] ?? "").trim() : "";
    const title = rawTitle || `Milestone ${idx + 1}`;
    gates.push({
      rowOrder: idx,
      gate: {
        rowId: String(row.id),
        title,
        date: task.finish,
        dayIndex: task.finishDay,
        critical: Boolean(task.critical),
        complete: (task.percentCompleteDuration ?? 0) >= 100,
      },
    });
  });

  gates.sort((a, b) => a.gate.dayIndex - b.gate.dayIndex || a.rowOrder - b.rowOrder);
  return gates.slice(0, limit).map((x) => x.gate);
}
