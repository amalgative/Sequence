/**
 * Unified wheel-zoom helpers for Board (Design Board & Kanban), Network, and Calendar views.
 *
 * Handles `Ctrl` / `Cmd` / `Shift` + wheel zoom, including the browser convention
 * where `Shift + vertical wheel` is delivered on `deltaX` with `deltaY === 0`.
 */

export interface WheelZoomEventLike {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  deltaX: number;
  deltaY: number;
  deltaMode: number;
}

const LINE_PX = 16;
const MAX_WHEEL_DELTA_PX = 60;

/** Returns true when a wheel event should zoom the canvas / adjust scale. */
export function shouldCanvasWheelZoom(
  e: Pick<WheelZoomEventLike, "ctrlKey" | "metaKey" | "shiftKey">,
): boolean {
  return Boolean(e.ctrlKey || e.metaKey || e.shiftKey);
}

/**
 * Convert a wheel event's dominant axis delta to clamped pixels.
 * Reading the dominant axis handles platforms that remap Shift+wheel to `deltaX`.
 */
export function wheelZoomDeltaPx(
  e: Pick<WheelZoomEventLike, "deltaX" | "deltaY" | "deltaMode">,
  pagePx = 800,
): number {
  const raw = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  const px = e.deltaMode === 1 ? raw * LINE_PX : e.deltaMode === 2 ? raw * pagePx : raw;
  if (!Number.isFinite(px)) return 0;
  return Math.max(-MAX_WHEEL_DELTA_PX, Math.min(MAX_WHEEL_DELTA_PX, px));
}

/** Exponential zoom update clamped to `[min, max]`, rounded to 3 decimal places. */
export function nextZoomFromWheel(
  current: number,
  deltaPx: number,
  min: number,
  max: number,
  sensitivity = 0.0025,
): number {
  const next = current * Math.exp(-deltaPx * sensitivity);
  return Math.max(min, Math.min(max, Math.round(next * 1000) / 1000));
}

/** Discrete pixel-height zoom update (e.g. Calendar month day-card height). */
export function nextStepSizeFromWheel(
  current: number,
  deltaPx: number,
  min: number,
  max: number,
  pxPerEvent = 0.35,
): number {
  const next = Math.round(current - deltaPx * pxPerEvent);
  return Math.max(min, Math.min(max, next));
}
