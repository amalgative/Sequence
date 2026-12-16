/**
 * Where the pointer is over a bar — `spec.md` §6.2, ROADMAP 3.2.
 *
 * Pure, so the zone boundaries are testable without a canvas. They matter more
 * than they look: an edge grab zone that is too wide makes moving a short bar
 * impossible, and one that is too narrow makes resizing a long bar a game. Both
 * failures feel like the application is broken rather than fiddly.
 *
 * §6.2's four gestures: drag the body to move, drag either edge to change
 * duration, drag the progress handle to set % complete, drag from the link
 * handle to another bar to create logic.
 */

export type Zone = "move" | "resize-start" | "resize-finish" | "progress" | "link" | "none";

/** Pixels either side of a bar edge that count as a resize grab. */
export const EDGE = 5;

/**
 * The furthest the timescale zooms in, in pixels per day — §6.2's `+` button.
 *
 * ⚠⚠ **It was 60, and 60 was set when every bar was a whole day.** §4.2's sub-day
 * work made two things unreachable at that ceiling, and BOTH are arithmetic
 * rather than opinion:
 *
 * - **A four-hour bar could never be resized.** It spans 4 of a day's 24
 *   wall-clock hours, so at 60 it is 10px — under `EDGE * 3`, below which
 *   `zoneAt` deliberately makes the WHOLE bar a move target so a narrow bar
 *   stays movable. It needed 90.
 * - **The hour tier could never be chosen automatically.** `timescale.ts` wants
 *   about 8px an hour before it will pick one, which is 192 a day. Explicitly
 *   choosing `Day / hour` worked; the density heuristic could never reach it.
 *
 * ⚠ 240 clears both with room: a four-hour bar is 40px — a comfortable target
 * rather than a bare 15 — and the hour band lands in three-hour columns.
 *
 * ⚠⚠ **The consequence was named before the choice, not discovered after it**
 * (2026-08-26): a DAY-GRAINED programme zoomed past 192 now picks the hour
 * band too, showing hours for a schedule that carries no sub-day information —
 * the noise §4.2 says day-grained planning exists to avoid. Accepted as the price
 * of one ceiling for everyone rather than a zoom limit that changes underfoot.
 */
export const MAX_PX_PER_DAY = 240;

/**
 * The floor, and the step both zoom controls take.
 *
 * ⚠⚠ **Here rather than beside the buttons because there are now TWO callers.**
 * The toolbar's `−`/`+` held `Math.max(0.4, z / 1.5)` and `Math.min(MAX, z * 1.5)`
 * inline, and `keymap.md` line 212 specifies the same operation on the keyboard.
 * Two copies of a step factor drift the moment either is tuned, and nothing in
 * this repository would have caught it — the numbers are not in any register and
 * a grep for `1.5` finds arithmetic everywhere.
 */
export const MIN_PX_PER_DAY = 0.4;
export const ZOOM_STEP = 1.5;

/** One zoom step in, clamped. `pxPerDay` grows, so the programme shows less. */
export const zoomIn = (z: number): number => Math.min(MAX_PX_PER_DAY, z * ZOOM_STEP);
/** One zoom step out, clamped. */
export const zoomOut = (z: number): number => Math.max(MIN_PX_PER_DAY, z / ZOOM_STEP);

/** The link handle sits just off the bar's right end. */
export const LINK_HANDLE = 9;

export interface BarBox {
  x: number;
  width: number;
  y: number;
  height: number;
  role: "task" | "summary" | "milestone" | "hammock";
}

/**
 * `progressAt` is where along the bar the progress handle currently sits, 0–1.
 * The handle is only grabbable near that point, so dragging the middle of a
 * half-done bar still moves it.
 */
export function zoneAt(
  bar: BarBox,
  px: number,
  py: number,
  progressAt: number,
): Zone {
  if (py < bar.y || py > bar.y + bar.height) return "none";
  // A hammock is driven by its endpoints and cannot be dragged, resized, or linked from (§4.11).
  if (bar.role === "hammock") return "none";

  const right = bar.x + bar.width;
  if (px > right && px <= right + LINK_HANDLE) return "link";
  if (px < bar.x - EDGE || px > right + EDGE) return "none";

  // A summary derives its span (§4.8), so there is nothing here to drag. Saying
  // "none" is better than accepting the drag and silently doing nothing.
  if (bar.role === "summary") return "none";

  // A milestone is a point: it can only move.
  if (bar.role === "milestone") return "move";

  // Edges win over the body. Wide bars keep full EDGE (5px) grips; narrow bars
  // (such as unset or 1-day bars at default 14px/day zoom) scale the inner grip
  // down so both edges remain resizable while keeping the middle grabbable to move.
  if (bar.width >= EDGE * 3) {
    if (px <= bar.x + EDGE) return "resize-start";
    if (px >= right - EDGE) return "resize-finish";
  } else {
    const inner = Math.min(EDGE, Math.floor(bar.width / 4));
    if (inner > 0) {
      if (px <= bar.x + inner) return "resize-start";
      if (px >= right - inner) return "resize-finish";
    } else {
      if (px < bar.x) return "resize-start";
      if (px === right) return "resize-finish";
    }
  }

  const handleX = bar.x + bar.width * progressAt;
  if (Math.abs(px - handleX) <= EDGE && progressAt > 0) return "progress";

  return "move";
}

/** The cursor that tells the user what the zone will do before they commit. */
export function cursorFor(zone: Zone): string {
  switch (zone) {
    case "resize-start":
    case "resize-finish":
      return "ew-resize";
    case "move":
      return "grab";
    case "progress":
      return "col-resize";
    case "link":
      return "crosshair";
    default:
      return "default";
  }
}
