/**
 * Undo and Redo from ANY surface — `Ctrl`/`Cmd`+`Z`, `Ctrl`/`Cmd`+`Shift`+`Z`, and the `Ctrl`+`Y`
 * alias (2026-10-19).
 *
 * ⚠⚠ **The chords were bound `app && !editing` and only the GRID listened.** `edit.undo` and
 * `edit.redo` sat in `Grid`'s `COMMANDS` table and nowhere else, so with the timeline focused —
 * right after duplicating or linking from a bar, which is exactly when a person reaches for Undo —
 * the keystroke went nowhere. The binding's `when` clause said "anywhere"; the only listener said
 * "the grid".
 *
 * ⚠⚠ **No double fire: the grid keeps its own handler and this one stands down behind it.** The
 * grid's `onKeyDown` runs first (React's root listener sits below `window`) and calls
 * `preventDefault` whenever it runs a command, so a keystroke the grid already undid arrives here
 * `defaultPrevented` and is let go. That is the general statement — "something already handled
 * this" — rather than a second copy of the grid's own focus test.
 *
 * ⚠ Not while typing in a text field: a panel's search box has its own undo, and the keystroke is
 * the field's. The registry's `!editing` covers the grid's own cell editor.
 *
 * Pure but for the registry lookup — no store, no dispatch.
 */

import { commandFor, type ChordEvent, type WhenContext } from "../keys";
import { typingIn } from "./selectionChords";

export const UNDO_CHORD_COMMANDS = ["edit.undo", "edit.redo"] as const;
export type UndoChordCommand = (typeof UNDO_CHORD_COMMANDS)[number];

/** Undo or Redo if this keystroke means one here and nothing has handled it yet, else null. */
export function undoChordFor(
  e: ChordEvent & { target?: unknown; defaultPrevented?: boolean },
  ctx: WhenContext,
): UndoChordCommand | null {
  if (e.defaultPrevented) return null;
  const command = commandFor(e, ctx);
  if (!command || !(UNDO_CHORD_COMMANDS as readonly string[]).includes(command)) return null;
  if (typingIn(e.target)) return null;
  return command as UndoChordCommand;
}
