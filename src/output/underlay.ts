/**
 * §6.6's underlay behind the GANTT's bars — where it goes, for the screen and the page alike.
 *
 * ⚠⚠ **Anchored across the page in TIME, not in pixels.** `x` and `scale` are fractions of the
 * project's SPAN (its first working day to its last), so a site plan placed under "Substructure"
 * stays under Substructure at any zoom, on any page size, and in print — the thing §6.6 wants it
 * for: "so temporal phases read against physical zones". A pixel or page-fraction anchor would
 * slide off its phase the moment somebody zoomed. `y` is a fraction of the rows' height.
 *
 * ⚠ The height follows the picture's own aspect ratio, as on the Milestone Map, so zooming in makes
 * the plan larger rather than stretched.
 *
 * Pure, so `Gantt.tsx` and `plot.ts` cannot disagree about it.
 */

import type { Underlay } from "../model/underlay";

export interface GanttFrame {
  /** Day (fractional allowed) → x, on this surface. Linear in the day. */
  dayX: (day: number) => number;
  pxPerDay: number;
  projectStartDay: number;
  projectFinishDay: number;
  /** The rows' band on this surface. */
  bodyY: number;
  bodyH: number;
}

export function ganttUnderlayRect(u: Underlay, f: GanttFrame): { x: number; y: number; w: number; h: number } {
  const span = Math.max(1, f.projectFinishDay - f.projectStartDay + 1);
  const w = u.scale * span * f.pxPerDay;
  return {
    x: f.dayX(f.projectStartDay + u.x * span),
    y: f.bodyY + u.y * f.bodyH,
    w,
    h: (w * u.height) / u.width,
  };
}
