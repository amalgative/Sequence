import { projectWorkingCalendar } from "../../engine/bridge";
import type { Sheet } from "../../model";

/** Saturday or Sunday — the built-in week's days off, kept only as the fallback below. */
function weekend(day: number): boolean {
  const dow = (((day + 4) % 7) + 7) % 7;
  return dow === 0 || dow === 6;
}

/**
 * Which days the timeline shades as non-working: the PROJECT calendar's — its working week and its
 * dated exceptions — over `[from, to]`, through `bridge.projectWorkingCalendar`.
 *
 * ⚠⚠ **Until 0.6.5 the Gantt's `draw` wrote out Saturday-and-Sunday inline**, so a four-day week left
 * its Fridays unshaded and a site shutdown was invisible, beside bars the engine had planned over
 * those days. The project's, not a row's: a column of the timeline belongs to every row in it.
 * ⚠ A calendar that cannot be compiled, or a day outside the window, falls back to the built-in week
 * rather than blanking the chart over its shading.
 */
export function nonWorkingDayOf(sheet: Sheet, from: number, to: number): (day: number) => boolean {
  try {
    const cal = projectWorkingCalendar(sheet, from, to);
    return (day) => {
      try {
        return !cal.isWorking(day);
      } catch {
        return weekend(day);
      }
    };
  } catch {
    return weekend;
  }
}
