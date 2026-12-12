/**
 * Where the load chart under the Gantt draws each bucket — pure, so the alignment with
 * the Gantt is testable without a canvas.
 *
 * ⚠⚠ **Aligned to the Gantt by construction, not by a second idea of the timescale.**
 * The Gantt places a day at `(day − from) × pxPerDay` (`gantt/timescale.ts`'s `xOf`)
 * and scrolls by `scrollLeft`; the chart takes the SAME `from` (the timeline window's,
 * `gantt/viewport.ts`), the SAME `pxPerDay` (the view's zoom state) and the Gantt's own
 * `scrollLeft`, read live. A week bucket is therefore exactly as wide as the week in
 * the header above it, and a bar sits under the days its tasks occupy.
 */

import type { LoadBucket } from "../engine/resourceLoad";

export interface LoadViewport {
  /** The timeline window's first day, as a day index. */
  fromDay: number;
  pxPerDay: number;
  /** The Gantt's horizontal scroll, in CSS px. */
  scrollLeft: number;
}

/** A bucket's left edge and width on screen, in CSS px from the chart's left edge. */
export function bucketRect(b: Pick<LoadBucket, "startDay" | "endDay">, v: LoadViewport): { x: number; w: number } {
  return {
    x: (b.startDay - v.fromDay) * v.pxPerDay - v.scrollLeft,
    w: (b.endDay - b.startDay + 1) * v.pxPerDay,
  };
}

/** The bucket under an x, or -1. */
export function bucketAt(buckets: readonly Pick<LoadBucket, "startDay" | "endDay">[], x: number, v: LoadViewport): number {
  const day = Math.floor((x + v.scrollLeft) / v.pxPerDay) + v.fromDay;
  return buckets.findIndex((b) => day >= b.startDay && day <= b.endDay);
}

/**
 * The value at the top of the chart: the highest of every bucket's peak and every
 * capacity, with headroom, and never below one full-time unit — so the scale does not
 * jump as the reader scrolls, and an idle resource still shows its capacity line.
 */
export function chartMax(peaks: readonly number[], capacities: readonly number[]): number {
  const top = Math.max(100, ...peaks, ...capacities);
  return top * 1.15;
}

/** A value's y, with 0 at `base` and `max` at `top`. */
export function yOf(value: number, max: number, top: number, base: number): number {
  return base - (Math.max(0, value) / max) * (base - top);
}

/**
 * The stacked segments of one bucket: the rows on its peak day, bottom up, in the
 * order given (the sheet's row order, so a row keeps its place and colour from one
 * bucket to the next). ⚠ They sum to the bucket's peak because `byRow` sums to
 * `allocated` — the engine records both in one loop.
 */
export function stackSegments(
  b: Pick<LoadBucket, "rows">,
  rowOrder: readonly string[],
): { rowId: string; from: number; to: number }[] {
  const at = new Map(b.rows.filter((r) => r.atPeak > 0).map((r) => [r.rowId, r.atPeak]));
  const ordered = [...at.keys()].sort((a, c) => {
    const ia = rowOrder.indexOf(a);
    const ic = rowOrder.indexOf(c);
    return (ia < 0 ? Infinity : ia) - (ic < 0 ? Infinity : ic) || a.localeCompare(c);
  });
  let sum = 0;
  return ordered.map((rowId) => {
    const from = sum;
    sum += at.get(rowId)!;
    return { rowId, from, to: sum };
  });
}
