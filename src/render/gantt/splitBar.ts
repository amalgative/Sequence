/**
 * A SPLIT bar on the Gantt — §4.2's pause and resume, drawn and handled (2026-10-07).
 *
 * A task whose work stops and restarts is drawn as its PIECES, with a thin line through each gap
 * joining them, so it still reads as one activity. Pure: the pieces' rectangles, what is under the
 * pointer, and what dragging a later piece means — `Gantt.tsx` only paints and dispatches.
 *
 * ⚠⚠ **The line through a gap is SOLID, not dotted.** The desktop schedulers draw a split's gap dotted, and
 * §6.2 reserves dash for one meaning only on this canvas — a dependency whose other end you cannot
 * see — and says nothing else may use it. A dotted joint would read as a hidden link.
 *
 * - Dragging the FIRST piece moves the whole task (every piece with it) — an ordinary move.
 * - Dragging a LATER piece lengthens or shortens the pause before it, at least one day; what
 *   follows the task moves with the finish, previewed and committed as one step like any drag.
 * - Right-click on a gap offers *Remove split* for that pause; on a piece, *Split task here*.
 */

import type { Sheet } from "../../model";
import type { ScheduleResult, TaskResult } from "../../engine/schedule/types";
import { pauseDelta, planSplitDays } from "../../engine/splitEdit";
import { barRect, type Timescale } from "./timescale";
import type { DragPlan } from "./dragPreview";

/** One piece of a split bar, in content pixels, with the pause before it (none on the first). */
export interface PieceRect {
  x: number;
  width: number;
  splitIndex?: number;
}

/** The pieces of `task`'s bar, or null when its work is not interrupted (draw it whole). */
export function pieceRects(ts: Timescale, task: Pick<TaskResult, "segments">): PieceRect[] | null {
  const segs = task.segments;
  if (!segs || segs.length < 2) return null;
  return segs.map((s) => ({
    ...barRect(ts, s.startDay, s.finishDay, s.startAt, s.finishAt),
    ...(s.splitIndex !== undefined ? { splitIndex: s.splitIndex } : {}),
  }));
}

/** The gaps between pieces — where the joining line is drawn, and where *Remove split* is offered. */
export function gapRects(pieces: readonly PieceRect[]): { x: number; width: number; splitIndex: number }[] {
  const out: { x: number; width: number; splitIndex: number }[] = [];
  for (let i = 1; i < pieces.length; i++) {
    const prev = pieces[i - 1]!;
    const here = pieces[i]!;
    const x = prev.x + prev.width;
    out.push({ x, width: Math.max(0, here.x - x), splitIndex: here.splitIndex! });
  }
  return out;
}

/** What is under the pointer on a split bar: a later piece (its pause), a gap, or neither. */
export type SplitHit = { kind: "piece"; index: number; splitIndex?: number } | { kind: "gap"; splitIndex: number } | null;

export function splitHitAt(pieces: readonly PieceRect[] | null, px: number): SplitHit {
  if (!pieces) return null;
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]!;
    if (px >= p.x && px <= p.x + p.width) return { kind: "piece", index: i, ...(p.splitIndex !== undefined ? { splitIndex: p.splitIndex } : {}) };
  }
  const gap = gapRects(pieces).find((g) => px > g.x && px < g.x + g.width);
  return gap ? { kind: "gap", splitIndex: gap.splitIndex } : null;
}

export interface SplitDragInput {
  sheet: Sheet;
  result: ScheduleResult;
  rowId: string;
  /** Which pause the dragged piece follows. */
  splitIndex: number;
  /** How far the pointer has gone, in day COLUMNS. */
  dxDays: number;
  nameOf: (rowId: string) => string;
}

/**
 * What releasing a dragged LATER piece here would do: the pause before it, longer or shorter by
 * the row's own days the piece's start crossed — never under one day. `null` when it would change
 * nothing (under half a day column, or no working day crossed).
 *
 * ⚠ The SAME write `row.setSplit` makes (`planSplitDays`), so a drag and the action cannot mean
 * two different things.
 */
export function planSplitDrag(input: SplitDragInput): DragPlan | null {
  const { sheet, result, rowId, splitIndex, nameOf } = input;
  const dx = Math.round(input.dxDays);
  if (dx === 0) return null;
  const task = result.tasks.get(rowId);
  const seg = task?.segments?.find((s) => s.splitIndex === splitIndex);
  if (!task || !seg) return null;
  const pause = task.explanation.pauses?.[task.segments!.indexOf(seg) - 1]?.days;
  if (pause === undefined) return null;
  const delta = pauseDelta(sheet, result, rowId, seg.startDay, dx);
  const days = Math.max(1, pause + delta);
  if (days === pause) {
    return delta < 0
      ? { writes: [], text: `${nameOf(rowId) || "The row"}: a pause is at least one day — use Remove split to close it.`, tone: "refusal" }
      : null;
  }
  const plan = planSplitDays(sheet, result, rowId, splitIndex, days, nameOf(rowId));
  if ("error" in plan) return { writes: [], text: plan.error, tone: "refusal" };
  return {
    writes: [{ rowId: plan.rowId, columnId: plan.columnId, value: plan.value }],
    text: plan.text,
    tone: "info",
  };
}
