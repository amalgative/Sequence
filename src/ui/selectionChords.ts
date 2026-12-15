/**
 * The chords that act on THE SELECTED ROWS from either surface — *Link selected tasks*
 * (`Ctrl`/`Cmd`+`L`), *Unlink selected tasks* (`Ctrl`/`Cmd`+`Shift`+`U`) and, since 2026-10-18,
 * *Duplicate* (`Ctrl`/`Cmd`+`Shift`+`D`). One listener in `App.tsx` dispatches all three, because
 * they share everything that matters: a selection made by Ctrl-clicking bars is acted on with the
 * timeline focused, the action shows its own notice with Undo, and a refusal is said by the listener.
 *
 * ⚠ An explicit list, not "whatever the registry resolved" — there is no generic dispatch loop in
 * this app by design (`App.tsx`'s `Mod+P` note says what assuming one cost).
 * ⚠ Not while typing in a text field (a panel's search box): the chord is the field's there. The
 * registry's `!editing` covers the grid's own cell editor; this covers every other field.
 *
 * Pure but for the registry lookup — no store, no dispatch.
 */

import { commandFor, type ChordEvent, type WhenContext } from "../keys";

export const SELECTION_CHORD_COMMANDS = ["rows.link", "rows.unlink", "rows.duplicate"] as const;
export type SelectionChordCommand = (typeof SELECTION_CHORD_COMMANDS)[number];

/** Whether a keydown's target is somewhere a person types — where a chord belongs to the field. */
export function typingIn(target: unknown): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}

/** The selection command this keystroke means here, or null to let it through. */
export function selectionChordFor(e: ChordEvent & { target?: unknown }, ctx: WhenContext): SelectionChordCommand | null {
  const command = commandFor(e, ctx);
  if (!command || !(SELECTION_CHORD_COMMANDS as readonly string[]).includes(command)) return null;
  if (typingIn(e.target)) return null;
  return command as SelectionChordCommand;
}
