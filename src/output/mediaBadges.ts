/**
 * §6.6's media on the GANTT — "Available in Gantt and Milestone Map".
 *
 * Where each row's pictures are drawn: small thumbnails to the LEFT of the row's bar, row-high, so
 * they sit in the space before the work rather than over the right-hand label every bar carries by
 * default (§6.2's `right` slot is the task name). A second picture on the same row sits further left.
 *
 * ⛔ **Positioned from the BAR, which is positioned from the engine's dates** — so a picture is
 * bound to its row exactly as §6.6 asks: change a duration and the bar moves, and the picture with
 * it. Nothing here stores an x.
 *
 * Pure, so the anchoring is testable without a canvas; `Gantt.tsx` only draws what it is handed and
 * hit-tests the same boxes, so what is clicked is what was drawn.
 *
 * ⚠⚠ **In `output/`, and ONE function for the screen and the page.** It lived in `render/gantt/`
 * until the printed Gantt drew pictures too (`output/plot.ts`), and `output` may not import
 * `render`. Two copies of "where does a row's picture go" would be the screen and the PDF
 * disagreeing about it — so the plotter's diamond size is a PARAMETER (`BarPlace.half`), not a
 * reason for a second function.
 */

import type { Media } from "../model/milestoneMap";

export interface MediaBadge {
  id: string;
  rowId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** What to draw — the thumbnail when there is one. The modal shows the full copy. */
  src: string;
}

export interface BarPlace {
  /** The bar's left edge — for a milestone, the START of its day (the diamond is centred on it). */
  x: number;
  /** The row's top and height: the thumbnail is centred in the row, a little shorter than it. */
  y: number;
  h: number;
  role: "task" | "summary" | "milestone" | "hammock";
  /** A milestone diamond's half-width. The screen's is 6 (`Gantt.tsx`); the plotter's scales with its row. */
  half?: number;
}

/** A thumbnail is never wider than this many times its height, so a panorama cannot swallow the row. */
const MAX_ASPECT = 1.8;
const GAP = 4;

/**
 * @param minX The surface's left edge. ⚠ A picture that would start before it is HELD at it —
 *   overlapping its bar's start — rather than placed off the surface. Found by testing the printed
 *   Gantt: at a fixed scale the timeline starts on the project's first day, the first task's
 *   picture sat left of that, and `clipOpsToRect` (which keeps an image whole or drops it) dropped
 *   it from the page without a word.
 */
export function mediaBadges(media: readonly Media[] | undefined, bars: ReadonlyMap<string, BarPlace>, pxPerDay: number, minX = -Infinity): MediaBadge[] {
  const out: MediaBadge[] = [];
  const nextRight = new Map<string, number>();
  for (const m of media ?? []) {
    const bar = bars.get(m.rowId);
    if (!bar) continue;
    const h = Math.max(8, bar.h - 6);
    const w = Math.min(h * MAX_ASPECT, (h * m.width) / m.height);
    // A milestone's diamond is centred on its day and ~6px wide; a bar starts at its x.
    const barLeft = bar.role === "milestone" ? bar.x + pxPerDay / 2 - (bar.half ?? 6) - 1 : bar.x;
    const right = nextRight.get(m.rowId) ?? barLeft - GAP;
    const x = Math.max(minX, right - w);
    out.push({ id: m.id, rowId: m.rowId, x, y: bar.y + (bar.h - h) / 2, w, h, src: m.thumb || m.src });
    nextRight.set(m.rowId, x - GAP);
  }
  return out;
}

/** The badge under a point, if any — what a click on the timeline opens. */
export function badgeAt(badges: readonly MediaBadge[], x: number, y: number): MediaBadge | null {
  for (let i = badges.length - 1; i >= 0; i--) {
    const b = badges[i];
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
  }
  return null;
}
