/**
 * A RECURRING task on the Gantt — its occurrences drawn on the task's own line (0.6.5).
 *
 * A recurring task is a summary whose children are its occurrences (`model/recurrence.ts`), and an
 * ordinary summary bar would draw one long spine from the first meeting to the last — a weekly site
 * meeting would read as a six-month activity. So the task's line shows a hairline across the span with
 * a small block at each occurrence (a diamond for a milestone one), which says "this happens on these
 * days" at a glance and stays readable folded: a new recurring task is inserted folded shut, so the
 * programme carries one line per series instead of fifty.
 *
 * ⚠ The rule itself is `model/recurringMarks.ts`, shared with the plotter so the printed programme
 * draws the same marks; this is the screen's day-to-x mapping (`barRect`) on top of it.
 *
 * Pure — the rectangles only; `Gantt.tsx` paints them.
 */

import type { Sheet } from "../../model";
import { occurrenceMarks, type OccurrenceMark } from "../../model/recurringMarks";
import type { TaskResult } from "../../engine/schedule/types";
import { barRect, type Timescale } from "./timescale";

export type { OccurrenceMark };

/**
 * Every recurring task's occurrence marks, by the task's row id — only occurrences the schedule
 * placed, in time order. ⚠ An empty map for a sheet where nothing repeats, so every other summary
 * is drawn exactly as before.
 */
export function recurringMarks(
  ts: Timescale,
  sheet: Pick<Sheet, "rows" | "columns" | "recurrences">,
  tasks: ReadonlyMap<string, Pick<TaskResult, "role" | "startDay" | "finishDay" | "startAt" | "finishAt">>,
): Map<string, OccurrenceMark[]> {
  return occurrenceMarks(sheet, tasks, (t) => barRect(ts, t.startDay, t.finishDay, t.startAt, t.finishAt));
}
