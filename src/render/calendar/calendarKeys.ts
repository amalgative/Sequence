/**
 * The Calendar and the Board by keyboard (0.6.6) — invariant 9: nothing only by mouse.
 *
 * Which keystroke means which action, resolved through the keybinding REGISTRY (`keys/defaults.ts`)
 * with the surface's own context, so a rebinding moves it and the menu labels the chord the key
 * fires. Pure, so the resolution is testable without a page.
 *
 * ⚠ The context says `grid: false`. `Alt`+`Shift`+`←` on the grid is Outdent and `Mod`+`Shift`+`→`
 * extends the selection; on these two surfaces they are the drags. Resolving with the shell's
 * default context (`grid` true when the timeline is not focused) would hand them to the outline.
 */

import { bindingFor, type ChordEvent } from "../../keys";
import { isDesktopSurface } from "../../state/surface";

/** The commands each surface answers by key — anything else resolved is left alone. */
const CALENDAR_COMMANDS = new Set(["row.nudge", "row.resize"]);
const BOARD_COMMANDS = new Set(["board.moveCard"]);

export interface SurfaceKeyAction {
  action: string;
  /** The binding's own arguments — `days` for the calendar's, `step` for the board's. */
  params: Record<string, number>;
}

function resolve(e: ChordEvent, surface: "calendar" | "board", allowed: Set<string>, arg: string): SurfaceKeyAction | null {
  const ctx = { app: true, grid: false, timeline: false, calendar: surface === "calendar", board: surface === "board", editing: false, desktop: isDesktopSurface() };
  const b = bindingFor(e, ctx);
  if (!b || !allowed.has(b.command)) return null;
  const n = Number(b.args?.[arg]);
  if (!Number.isInteger(n) || n === 0) return null;
  return { action: b.command, params: { [arg]: n } };
}

/** What a keystroke on the Calendar view does: move the focused task (`days`) or change its length. */
export function calendarKeyAction(e: ChordEvent): SurfaceKeyAction | null {
  return resolve(e, "calendar", CALENDAR_COMMANDS, "days");
}

/** What a keystroke on the Board does: move the focused card `step` lanes. */
export function boardKeyAction(e: ChordEvent): SurfaceKeyAction | null {
  return resolve(e, "board", BOARD_COMMANDS, "step");
}
