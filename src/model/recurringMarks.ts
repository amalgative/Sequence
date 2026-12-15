/**
 * A RECURRING task's line — one mark per occurrence on the task's own row — as the one geometry rule
 * the screen Gantt and the plotter share (0.6.5).
 *
 * A recurring task is a summary whose children are its occurrences (`model/recurrence.ts`). Drawn as
 * an ordinary summary it is one long spine from the first meeting to the last, so a weekly site
 * meeting reads as a six-month activity. So its line is a hairline across the span with a small block
 * on each occurrence (a diamond for a milestone one), which says "this happens on these days" and stays
 * readable folded.
 *
 * ⚠⚠ **The printed Gantt drew the ordinary summary spine until this was shared** — the screen
 * (`render/gantt/recurringBar.ts`) had the marks and the page (`output/plot.ts`) did not.
 *
 * The screen and the page each map a day span to x in their own units, so this takes that mapping
 * as an argument (`splitPieces`' shape) and owns everything else: which rows are the occurrences, that
 * only the ones the schedule placed are drawn, that a milestone is a point, and the time order.
 *
 * Pure, and in `model/` because both `render/` and `output/` may import it and neither may import the
 * other's — no engine types: a placed task is anything with a `role`.
 */

import { occurrenceRowsBySeries, occurrencesOf } from "./recurrence";
import type { Sheet } from "./sheet";

/** One occurrence's mark on the recurring task's line, in the caller's units. */
export interface OccurrenceMark {
  rowId: string;
  x: number;
  /** 0 for a milestone occurrence — it is drawn as a diamond on its day. */
  width: number;
  milestone: boolean;
}

/**
 * The line's proportions, as multiples of the ordinary SUMMARY SPINE's thickness on the same surface
 * — so a recurring task's line weighs what a summary's does wherever it is drawn. The screen's 5px
 * spine gives its 1px hairline, 8px marks, 5px diamonds and 2px narrowest mark; the page scales the
 * same ratios from its own spine.
 */
export const RECURRING_LINE = {
  /** The hairline across the task's span. */
  hairline: 0.2,
  /** A mark's height, centred on the line. */
  mark: 1.6,
  /** A milestone occurrence's diamond, centre to point. */
  diamond: 1,
  /** The narrowest a mark is drawn, so a sub-day occurrence still shows. */
  minMark: 0.4,
} as const;

/**
 * One recurring task's occurrence marks — only occurrences the schedule placed, in time order.
 * Empty when the row does not repeat. `span` maps a placed task to its x and width.
 */
export function occurrenceMarksOf<T extends { role: string }>(
  sheet: Pick<Sheet, "rows" | "columns" | "recurrences">,
  summaryId: string,
  tasks: ReadonlyMap<string, T>,
  span: (t: T) => { x: number; width: number },
): OccurrenceMark[] {
  return marksOf(
    occurrencesOf(sheet, summaryId).map((o) => o.rowId),
    tasks,
    span,
  );
}

/** One series' marks from its occurrence row ids in sheet order — only the placed ones, time-sorted. */
function marksOf<T extends { role: string }>(
  rowIds: readonly string[],
  tasks: ReadonlyMap<string, T>,
  span: (t: T) => { x: number; width: number },
): OccurrenceMark[] {
  const marks: OccurrenceMark[] = [];
  for (const rowId of rowIds) {
    const t = tasks.get(rowId);
    if (!t) continue;
    const milestone = t.role === "milestone";
    const r = span(t);
    marks.push({ rowId, x: r.x, width: milestone ? 0 : r.width, milestone });
  }
  return marks.sort((a, b) => a.x - b.x);
}

/**
 * Every recurring task's occurrence marks, by the task's row id. ⚠ An empty map for a sheet where
 * nothing repeats, so every other summary is drawn exactly as before.
 *
 * ⚠ ONE pass over the rows for every series (`occurrenceRowsBySeries`), not one per series — the
 * screen Gantt asks whenever the schedule or the zoom changes (0.6.5 performance pass).
 */
export function occurrenceMarks<T extends { role: string }>(
  sheet: Pick<Sheet, "rows" | "columns" | "recurrences">,
  tasks: ReadonlyMap<string, T>,
  span: (t: T) => { x: number; width: number },
): Map<string, OccurrenceMark[]> {
  const out = new Map<string, OccurrenceMark[]>();
  for (const [summaryId, rows] of occurrenceRowsBySeries(sheet)) {
    const marks = marksOf(
      rows.map((r) => String(r.id)),
      tasks,
      span,
    );
    if (marks.length > 0) out.set(summaryId, marks);
  }
  return out;
}
