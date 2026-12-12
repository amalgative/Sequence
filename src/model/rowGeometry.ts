/**
 * Row and bar geometry — `spec.md` §6.2 and §3.5's `barHeight`.
 *
 * ⚠ **This lives in `model/` because THREE surfaces need the same answer**, not
 * two. The grid and the Gantt are one view aligned row for row, and §12's
 * plotter draws the same programme on a page. §5's dependency rule runs
 * model → engine → render, so geometry the plotter also needs cannot sit in
 * `render/` — that is the same move `barFill.ts` and `barShape.ts` already made,
 * and for the same reason: an SVG, a canvas and a PDF must not disagree.
 *
 * `render/layout.ts` re-exports everything here, so the renderer still reads its
 * geometry from one place and its ~30 call sites are untouched.
 */

import { DEFAULT_ROW_HEIGHT } from "./view";

/** The default inset of a bar inside its row, top and bottom. */
export const BAR_INSET = 5;

export interface BarGeometry {
  /** y of the bar's top edge, absolute. */
  top: number;
  height: number;
}

/**
 * The default bar height as a FRACTION of its row.
 *
 * ⚠ §3.5's `barHeight` is a fraction, not pixels — see the note on
 * `barGeometry`. This is what an unstyled bar gets on SCREEN, and it is derived
 * from the old inset so an untouched sheet looks exactly as it did. §12's
 * templates carry their own default (`bar.height`) and pass it explicitly: a
 * page is not obliged to look like the screen (§12.5).
 */
export const DEFAULT_BAR_FRACTION = (DEFAULT_ROW_HEIGHT - BAR_INSET * 2) / DEFAULT_ROW_HEIGHT;

/**
 * Where a bar sits inside its row — §6.2's "row height and bar height
 * adjustable, including the data-driven bar height of §3.5".
 *
 * ⚠ **`fraction`, not pixels.** A page row and a screen row are different
 * scales entirely (mm ÷ dpi against CSS px), so a pixel height that looked
 * right on screen printed as a hairline. A fraction means the same thing at any
 * row height and any dpi, and it matches §12.7's own `height` field.
 *
 * ⚠ **Not clamped to the row.** A fraction above 1 is deliberate and allowed —
 * the ROW grows to fit it instead (`rowHeightFor`), so a taller bar stays
 * aligned with its grid row rather than overdrawing its neighbours.
 *
 * ⚠ **One function, because three callers need the same answer.** The Gantt
 * draws the bar AND registers a hit box for dragging it, and the plotter draws
 * it again on a page; copies of this arithmetic mean you grab a bar somewhere
 * the bar is not, or print one at a height the screen never showed.
 */
export function barGeometry(
  rowTop: number,
  rowHeight: number,
  fraction?: number,
  fallback: number = DEFAULT_BAR_FRACTION,
): BarGeometry {
  const f = fraction !== undefined && fraction > 0 ? fraction : fallback;
  const h = Math.max(1, rowHeight * Math.min(f, 1));
  return { top: rowTop + (rowHeight - h) / 2, height: h };
}

/**
 * How tall one row must be to hold its bar.
 *
 * ⚠ A bar taller than its row is what forces this: without it a 1.5× bar would
 * overdraw the rows above and below, and the grid — which knows nothing about
 * bars — would keep drawing 26px rows beside it. The row grows instead, so the
 * two panels stay aligned, which is the property everything here exists to
 * protect. On a page the same holds between the printed grid and the printed
 * timeline, and additionally decides how many rows fit on a sheet.
 */
export function rowHeightFor(
  baseHeight: number,
  fraction?: number,
  fallback: number = DEFAULT_BAR_FRACTION,
): number {
  const f = fraction !== undefined && fraction > 0 ? fraction : fallback;
  return Math.round(baseHeight * Math.max(1, f));
}

export interface RowMetrics {
  /** Height of each display LINE, in order. */
  heights: number[];
  /** Cumulative y of each line's top. One longer than `heights`; last is the total. */
  offsets: number[];
  total: number;
}

/**
 * Turn per-line heights into cumulative offsets.
 *
 * ⚠ Rows stopped being uniform the moment a bar could outgrow one, so
 * `i * ROW_HEIGHT` is no longer a position and `Math.floor(y / ROW_HEIGHT)` is
 * no longer a line. Every such site goes through this instead — the grid's
 * virtualizer, the Gantt's bar placement, both pointer hit-tests, and the
 * plotter's pagination.
 */
export function rowMetrics(heights: number[]): RowMetrics {
  const offsets = new Array<number>(heights.length + 1);
  offsets[0] = 0;
  for (let i = 0; i < heights.length; i++) offsets[i + 1] = offsets[i] + heights[i];
  return { heights, offsets, total: offsets[heights.length] };
}

/**
 * The line index at page position `y`, clamped to the list.
 *
 * ⚠ A binary search rather than a division. With uniform rows the division was
 * correct and this is what replaces it; getting it wrong puts a click on the
 * wrong task, which is the failure this whole module exists to prevent.
 */
export function lineAt(m: RowMetrics, y: number): number {
  if (m.heights.length === 0) return 0;
  if (y <= 0) return 0;
  if (y >= m.total) return m.heights.length - 1;
  let lo = 0;
  let hi = m.heights.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (m.offsets[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
