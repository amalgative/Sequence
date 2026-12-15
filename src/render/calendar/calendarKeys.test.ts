/**
 * The Calendar's and the Board's drags by keyboard (0.6.6, invariant 9) — which keystroke means
 * which action on each surface, resolved through the shipped registry, and how the menus and Help
 * label those chords.
 *
 * ⚠ Each surface's chord is the GRID's outline chord too, so every case asserts the other surface's
 * reading beside it — a resolver that ignored its surface would pass a test that only asked one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { boardKeyAction, calendarKeyAction } from "./calendarKeys";
import { bindingFor, describeWhen, detectPlatform, shortcutLabel, surfaceNote, CALENDAR_NOTE, BOARD_NOTE, TIMELINE_NOTE, keys, KeyRegistry } from "../../keys";

const PLATFORM = detectPlatform();

const ev = (key: string, code: string, mods: { alt?: boolean; shift?: boolean; ctrl?: boolean } = {}) => ({
  key,
  code,
  altKey: !!mods.alt,
  shiftKey: !!mods.shift,
  ctrlKey: !!mods.ctrl,
  metaKey: false,
});
const AS = { alt: true, shift: true };

test("⛔ on the Calendar, Alt+Shift+arrows move the task a day or a week — the grid reads the same chords as the outline", () => {
  assert.deepEqual(calendarKeyAction(ev("ArrowLeft", "ArrowLeft", AS)), { action: "row.nudge", params: { days: -1 } });
  assert.deepEqual(calendarKeyAction(ev("ArrowRight", "ArrowRight", AS)), { action: "row.nudge", params: { days: 1 } });
  assert.deepEqual(calendarKeyAction(ev("ArrowUp", "ArrowUp", AS)), { action: "row.nudge", params: { days: -7 } });
  assert.deepEqual(calendarKeyAction(ev("ArrowDown", "ArrowDown", AS)), { action: "row.nudge", params: { days: 7 } });
  // The grid's reading of the same four — what the Calendar must NOT do.
  const grid = { app: true, grid: true, timeline: false, calendar: false, board: false, editing: false, desktop: true };
  assert.equal(bindingFor(ev("ArrowLeft", "ArrowLeft", AS), grid)?.command, "row.outdent");
  assert.equal(bindingFor(ev("ArrowUp", "ArrowUp", AS), grid)?.command, "row.moveUp");
});

test("⛔ on the Calendar, Alt+Shift+= and - make the task a working day longer or shorter (row.resize)", () => {
  assert.deepEqual(calendarKeyAction(ev("+", "Equal", AS)), { action: "row.resize", params: { days: 1 } });
  assert.deepEqual(calendarKeyAction(ev("_", "Minus", AS)), { action: "row.resize", params: { days: -1 } });
  // Not on the Board, and not without the modifiers.
  assert.equal(boardKeyAction(ev("+", "Equal", AS)), null);
  assert.equal(calendarKeyAction(ev("=", "Equal")), null);
});

test("⛔ on the Board, Alt+Shift+←/→ move the focused card a lane — and nothing else the Calendar answers", () => {
  assert.deepEqual(boardKeyAction(ev("ArrowLeft", "ArrowLeft", AS)), { action: "board.moveCard", params: { step: -1 } });
  assert.deepEqual(boardKeyAction(ev("ArrowRight", "ArrowRight", AS)), { action: "board.moveCard", params: { step: 1 } });
  assert.equal(boardKeyAction(ev("ArrowUp", "ArrowUp", AS)), null, "a week is the Calendar's, not the Board's");
});

test("a key with no binding on the surface is left alone", () => {
  assert.equal(calendarKeyAction(ev("a", "KeyA")), null);
  assert.equal(calendarKeyAction(ev("ArrowLeft", "ArrowLeft")), null, "a bare arrow is not a drag");
});

test("⛔ a person's own bindings: one scoped to the GRID does not fire on the Calendar, and an app-wide one is not a drag", () => {
  keys.replaceLayer({
    name: "user",
    bindings: [
      // Scoped to the grid: on the Calendar it must not resolve at all.
      { key: "Alt+Shift+Y", command: "row.nudge", when: "grid && !editing", args: { days: 3 } },
      // App-wide, and carrying a `days` — but not a command the Calendar answers.
      { key: "Alt+Shift+U", command: "row.insert", when: "app", args: { days: 2 } },
      // Control: the person's own Calendar binding does fire.
      { key: "Alt+Shift+I", command: "row.nudge", when: "calendar && !editing", args: { days: 14 } },
    ],
  });
  try {
    assert.equal(calendarKeyAction(ev("Y", "KeyY", AS)), null, "a grid-scoped binding fired on the Calendar");
    assert.equal(calendarKeyAction(ev("U", "KeyU", AS)), null, "the Calendar ran a command it does not answer");
    assert.deepEqual(calendarKeyAction(ev("I", "KeyI", AS)), { action: "row.nudge", params: { days: 14 } });
  } finally {
    keys.replaceLayer({ name: "user", bindings: [] });
  }
});

test("⛔ the menus label each chord with the one surface it works on — never as though the grid took it", () => {
  const note = (command: string, args: Record<string, number>) => surfaceNote(keys.bindingsFor(command, args)[0]!);
  assert.equal(note("row.resize", { days: 1 }), CALENDAR_NOTE);
  assert.equal(note("board.moveCard", { step: 1 }), BOARD_NOTE);
  assert.equal(note("row.nudge", { days: 7 }), CALENDAR_NOTE);
  assert.equal(note("row.nudge", { days: 1 }), TIMELINE_NOTE, "the day's nudge is the Gantt's first, as before");
  assert.equal(note("row.indent", {}), "", "a grid chord carries no note");
  // A binding that works on the grid AND the Board is not the Board's alone, and says nothing.
  const both = new KeyRegistry([{ name: "t", bindings: [{ key: "F6", command: "x", when: "(grid || board) && !editing" }] }], PLATFORM);
  assert.equal(surfaceNote(both.bindingsFor("x")[0]!), "");
  assert.ok(shortcutLabel("row.resize", { days: 1 })!.endsWith(" (Calendar)"));
  // Help says where, in words.
  assert.equal(describeWhen("calendar && !editing"), "In the Calendar view, except while typing in a cell");
  assert.equal(describeWhen("board && !editing"), "On the Board, except while typing in a cell");
});
