/**
 * The timeline's wheel gestures — ruled 2026-10-03.
 *
 * - **Ctrl+scroll** (Cmd+scroll on a Mac, and a trackpad PINCH, which every browser delivers as a
 *   wheel event with `ctrlKey` set) zooms the timescale, **anchored at the pointer**: the date under
 *   the cursor before the gesture is the date under it after.
 * - **Shift+scroll** pans sideways. A horizontal trackpad swipe already arrives as `deltaX` and pans
 *   natively, so it is left alone.
 * - **Plain scroll** stays what it was — rows, vertically.
 *
 * Pure, so the anchoring arithmetic and the normalisation are testable without a canvas or a DOM.
 * `Gantt.tsx` owns the listener (non-passive, so it can stop the browser's own page zoom) and the
 * frame coalescing; this module owns every number.
 */

import { MAX_PX_PER_DAY, MIN_PX_PER_DAY } from "./hitTest";

export type WheelIntent = "zoom" | "pan" | "scroll";

/** The slice of a `WheelEvent` the decision needs — a plain object in a test. */
export interface WheelLike {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  deltaX: number;
  deltaY: number;
  /** 0 pixels, 1 lines, 2 pages — `WheelEvent.DOM_DELTA_*`. */
  deltaMode: number;
}

/**
 * Which gesture a wheel event is.
 *
 * ⚠ `metaKey` as well as `ctrlKey`, on every platform rather than only on a Mac: a Mac user's
 * habit is Cmd, a pinch is `ctrlKey` everywhere, and no platform gives Cmd+scroll another meaning
 * a timeline would want. ⚠ Zoom beats pan when both modifiers are held — the stronger request.
 */
export function wheelIntent(e: Pick<WheelLike, "ctrlKey" | "metaKey" | "shiftKey">): WheelIntent {
  if (e.ctrlKey || e.metaKey) return "zoom";
  if (e.shiftKey) return "pan";
  return "scroll";
}

/** Pixels per wheel LINE — what Firefox reports a notch in (3 lines). */
export const LINE_PX = 16;

/**
 * A wheel delta in PIXELS, whatever unit the browser reported it in.
 *
 * ⚠⚠ The same notch is ~100 px in Chromium, 3 LINES in Firefox, and a page in some accessibility
 * setups. Without this a Firefox notch zoomed 1/30th as far as a Chromium one.
 */
export function wheelPixels(delta: number, deltaMode: number, pagePx = 800): number {
  if (deltaMode === 1) return delta * LINE_PX;
  if (deltaMode === 2) return delta * pagePx;
  return delta;
}

/**
 * How strongly a pixel of wheel zooms: `factor = exp(-px * ZOOM_PER_PX)`.
 *
 * ⚠ Exponential, so zooming in by N pixels and back out by N lands exactly where it started, and a
 * burst of small trackpad deltas compounds to the same zoom as one big delta of their sum — which
 * is what makes a pinch smooth rather than stepped.
 */
export const ZOOM_PER_PX = 0.01;

/**
 * The most one event may contribute, in pixels.
 *
 * ⚠⚠ **This is what keeps a MOUSE from being jumpy while a trackpad stays proportional.** A mouse
 * notch reports ~100 px, which at `ZOOM_PER_PX` would zoom ×2.7 a click; clamped to 40 it zooms
 * ×1.49 — the same step as the + and − buttons (`ZOOM_STEP` 1.5). A trackpad sends deltas of a few
 * pixels, far under the clamp, so a pinch is unaffected and follows the fingers.
 */
export const MAX_ZOOM_PX_PER_EVENT = 40;

/** The zoom multiplier for one wheel event. Above 1 zooms in (wheel up / pinch out). */
export function wheelZoomFactor(e: Pick<WheelLike, "deltaY" | "deltaMode">, pagePx = 800): number {
  const px = wheelPixels(e.deltaY, e.deltaMode, pagePx);
  const clamped = Math.max(-MAX_ZOOM_PX_PER_EVENT, Math.min(MAX_ZOOM_PX_PER_EVENT, px));
  return Math.exp(-clamped * ZOOM_PER_PX);
}

export interface ZoomAtInput {
  pxPerDay: number;
  /** The timeline's horizontal scroll, in px. */
  scrollLeft: number;
  /** The pointer, in px from the timeline viewport's LEFT EDGE (not the page). */
  pointerX: number;
  factor: number;
  min?: number;
  max?: number;
}

export interface ZoomAtResult {
  pxPerDay: number;
  scrollLeft: number;
  /** The anchor: days from the timeline's origin to the point under the pointer. Fractional. */
  anchorDays: number;
}

/**
 * Zoom by `factor` so the point under the pointer stays under the pointer.
 *
 * The timeline maps a day `d` to `x = (d - from) * pxPerDay`, and `from` does not move with zoom
 * (`viewport.drawnWindow` only ever extends the END). So the pointer's day offset is
 * `(scrollLeft + pointerX) / pxPerDay`, and holding it under `pointerX` at the new scale needs
 * `scrollLeft' = anchorDays * pxPerDay' - pointerX`.
 *
 * ⚠ Clamped to `[min, max]` — the same bounds as the buttons — and the scroll to ≥ 0. At the left
 * edge of the programme there is nothing further left to scroll to, so the anchor slides there:
 * the one place it cannot hold, and the place nobody is zooming toward anything off-screen.
 */
export function zoomAt(input: ZoomAtInput): ZoomAtResult {
  const { pxPerDay, scrollLeft, pointerX, factor } = input;
  const min = input.min ?? MIN_PX_PER_DAY;
  const max = input.max ?? MAX_PX_PER_DAY;
  const anchorDays = (scrollLeft + pointerX) / pxPerDay;
  const next = Math.max(min, Math.min(max, pxPerDay * factor));
  return { pxPerDay: next, scrollLeft: Math.max(0, anchorDays * next - pointerX), anchorDays };
}

/**
 * How far a Shift+wheel pans, in px — the dominant axis, normalised.
 *
 * ⚠ The dominant axis rather than `deltaY` alone: some platforms already turn Shift+wheel into a
 * `deltaX` before the page sees it (macOS does), and reading only `deltaY` there would pan nothing.
 */
export function panPixels(e: Pick<WheelLike, "deltaX" | "deltaY" | "deltaMode">, pagePx = 800): number {
  const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  return wheelPixels(d, e.deltaMode, pagePx);
}

/** The new scroll after a pan, kept inside the content. */
export function panTo(scrollLeft: number, deltaPx: number, maxScroll: number): number {
  return Math.max(0, Math.min(Math.max(0, maxScroll), scrollLeft + deltaPx));
}
