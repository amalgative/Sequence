/**
 * What dragging a bar's edge does to its DURATION — §3.2, §6.4.
 *
 * ## ⚠⚠ Why this is a module and not four lines in `Gantt.tsx`
 *
 * It was four lines in `Gantt.tsx`, and they destroyed sub-day durations:
 * `finishDay - startDay + 1` is a count of whole DAYS, so a `4h` task measured
 * as 1 and was rewritten `1d` or `2d` by any drag that moved at all — while a
 * drag shorter than half a day column rounded to zero and did nothing. **The
 * one gesture a user is most likely to try on a Gantt silently threw away the
 * sub-day duration they had just set.**
 *
 * ## ⚠⚠ A DAY COLUMN IS ONE WORKING DAY — the whole of the model
 *
 * Dragging edits a DURATION, and a duration is working time. So half a day
 * column is half a working day, whatever wall-clock hours that day happens to
 * run and wherever its breaks fall.
 *
 * ⚠ The alternative — converting pixels to wall-clock minutes and asking the
 * calendar how much working time that spans — sounds more precise and is worse:
 * dragging a bar across a lunch break would add the lunch to the task, so the
 * same gesture would mean different durations at different times of day. **The
 * bar's wall-clock position is a rendering detail; the duration is the fact.**
 */

import { formatDuration, parseDuration } from "../../model/duration";
import type { CellValue } from "../../model";

export interface ResizeRequest {
  /** The duration cell as it stands. */
  cell: CellValue | undefined;
  /** How far the edge moved, in day COLUMNS. Fractional — it is not rounded yet. */
  dxDays: number;
  /** Hours in a working day on the applicable calendar (§4.2). */
  hoursPerDay: number;
  /** Which edge is being dragged. */
  edge: "start" | "finish";
  /**
   * Whether the schedule is running at hour precision. ⚠ When it is NOT, a
   * duration below a day cannot be planned anyway (`plan.md` §7.9), so rounding
   * to whole days is the honest answer rather than a limitation.
   */
  hourPrecision: boolean;
}

/**
 * The duration to write, or `null` when the drag is too small to mean anything.
 *
 * ⚠ `null` rather than the unchanged duration: writing a cell to the value it
 * already holds would put an entry on the undo stack for a gesture that changed
 * nothing, and §2.2 says a drag is one gesture.
 */
export function resizedDuration(req: ResizeRequest): string | null {
  const { cell, dxDays, hoursPerDay, edge, hourPrecision } = req;
  const direction = edge === "finish" ? 1 : -1;

  let current = { days: 1, elapsed: false };
  if (typeof cell === "number") {
    current = parseDuration(cell, hoursPerDay);
  } else {
    const trimmed = String(cell ?? "").trim();
    if (trimmed) {
      try {
        current = parseDuration(trimmed, hoursPerDay);
      } catch {
        current = { days: 1, elapsed: false };
      }
    }
  }
  // ⚠ An ELAPSED duration stays elapsed: `3ed` is a cure time, and turning it
  // into working days because somebody nudged its edge would silently move the
  // task off the calendar it was deliberately kept away from.
  const unit = current.elapsed ? "ed" : "d";

  if (!hourPrecision) {
    const days = Math.round(dxDays) * direction;
    if (days === 0) return null;
    // ⚠ Whole days, and never below one: a zero-day row is a MILESTONE (§4.2),
    // which is a different kind of thing from a very short task.
    const next = Math.max(1, Math.round(current.days) + days);
    return `${next}${unit}`;
  }

  const hours = Math.round(dxDays * hoursPerDay) * direction;
  if (hours === 0) return null;
  const nextHours = Math.max(1, Math.round(current.days * hoursPerDay) + hours);
  /**
   * ⚠ Written back in whole DAYS when it lands on one, and in hours otherwise.
   * A user who drags a `4h` task out to a full day should see `1d`, not `8h` —
   * `formatDuration` is the same function every other writer of this cell uses.
   */
  return nextHours % hoursPerDay === 0
    ? formatDuration({ days: nextHours / hoursPerDay, elapsed: current.elapsed })
    : `${nextHours}h`;
}
