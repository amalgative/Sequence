/**
 * `Ctrl`/`Cmd`+`Shift`+`D` — *Duplicate* (2026-10-18), bound from the grid AND the timeline, through
 * the listener `App.tsx` shares with *Link selected* / *Unlink selected* (`./selectionChords.ts`).
 *
 * ⚠ Each case has a CONTROL: the neighbouring chord that must NOT be Duplicate (`Ctrl`+`D` is Fill
 * down, `Ctrl`+`Shift`+`D` while typing is the field's), so a binding matched loosely, or a list
 * that took every command, goes red here.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SELECTION_CHORD_COMMANDS, selectionChordFor } from "./selectionChords";
import { commandFor, DEFAULT_BINDINGS, UNWIRED } from "../keys";
import { conductor } from "../conductor/conductor";
import "../conductor/actions";

const GRID = { app: true, grid: true, timeline: false, editing: false, desktop: true };
const TIMELINE = { app: true, grid: false, timeline: true, editing: false, desktop: true };
/** `Ctrl`+`Shift`+`D` as a browser reports it: Shift makes the key a capital. */
const ctrlShiftD = { key: "D", code: "KeyD", ctrlKey: true, shiftKey: true };

test("Ctrl+Shift+D is Duplicate with the GRID focused", () => {
  assert.equal(selectionChordFor(ctrlShiftD, GRID), "rows.duplicate");
});

test("Ctrl+Shift+D is Duplicate with the TIMELINE focused — a selection of bars is duplicated there", () => {
  assert.equal(selectionChordFor(ctrlShiftD, TIMELINE), "rows.duplicate");
});

test("control: Ctrl+D without Shift is still Fill down, and is not this listener's", () => {
  const ctrlD = { key: "d", code: "KeyD", ctrlKey: true };
  assert.equal(commandFor(ctrlD, GRID), "grid.fillDown");
  assert.equal(selectionChordFor(ctrlD, GRID), null);
});

test("not while typing in a cell — the editor has the key", () => {
  assert.equal(selectionChordFor(ctrlShiftD, { ...GRID, editing: true }), null);
});

test("not while typing in a text field (a panel's search box) — the field has the key; control: anywhere else, Duplicate", () => {
  // ⚠ Node has no DOM: the three element classes the rule asks about, stood in for this test only.
  const g = globalThis as Record<string, unknown>;
  const saved = ["HTMLElement", "HTMLInputElement", "HTMLTextAreaElement"].map((k) => [k, g[k]] as const);
  class El { isContentEditable = false; }
  class Input extends El {}
  class TextArea extends El {}
  Object.assign(g, { HTMLElement: El, HTMLInputElement: Input, HTMLTextAreaElement: TextArea });
  try {
    assert.equal(selectionChordFor({ ...ctrlShiftD, target: new Input() }, GRID), null, "an input");
    assert.equal(selectionChordFor({ ...ctrlShiftD, target: new TextArea() }, TIMELINE), null, "a text area");
    const editable = Object.assign(new El(), { isContentEditable: true });
    assert.equal(selectionChordFor({ ...ctrlShiftD, target: editable }, GRID), null, "an editable element");
    assert.equal(selectionChordFor({ ...ctrlShiftD, target: new El() }, GRID), "rows.duplicate", "control: the grid's own element");
  } finally {
    for (const [k, v] of saved) if (v === undefined) delete g[k];
    else g[k] = v;
  }
});

test("the listener's list is exactly the three selection chords, and every one is bound", () => {
  assert.deepEqual([...SELECTION_CHORD_COMMANDS].sort(), ["rows.duplicate", "rows.link", "rows.unlink"]);
  for (const c of SELECTION_CHORD_COMMANDS) {
    assert.ok(DEFAULT_BINDINGS.some((b) => b.command === c), `${c} has a shipped chord`);
    assert.ok(conductor.has(c), `${c} is a registered action`);
  }
});

test("the binding is the shipped one: Mod+Shift+D, app-wide, not while editing; and no longer listed as unbound", () => {
  const b = DEFAULT_BINDINGS.find((x) => x.command === "rows.duplicate");
  assert.equal(b?.key, "Mod+Shift+D");
  assert.equal(b?.when, "app && !editing");
  assert.ok(!UNWIRED.some((u) => u.key === "Mod+Shift+D"), "Mod+Shift+D is bound, so it is not in the unbound register");
});

test("App.tsx's selection listener dispatches through selectionChordFor and preventDefaults", () => {
  const src = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
  const at = src.indexOf("selectionChordFor(e, shellContext())");
  assert.ok(at > 0, "App.tsx resolves the selection chords through selectionChordFor");
  // ⚠ Up to this listener's own registration, so a preventDefault in the NEXT listener cannot pass for it.
  const body = src.slice(at, src.indexOf("window.addEventListener", at));
  assert.match(body, /e\.preventDefault\(\)/, "the browser's own Ctrl+Shift+D (bookmark all tabs) is stopped");
  assert.match(body, /conductor\.dispatch\(command, \{\}\)/, "and the resolved command is what is dispatched");
});
