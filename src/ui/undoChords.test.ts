/**
 * Undo / Redo from the TIMELINE (2026-10-19) — `./undoChords.ts`, the listener `App.tsx` runs for
 * every surface that is not the grid's own.
 *
 * ⚠ Each case has a CONTROL: the keystroke the listener must let go — one the grid already handled
 * (`defaultPrevented`), one typed into a field, and a neighbouring chord that is not Undo — so a
 * listener that took everything, or one that ran on top of the grid's, goes red here.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { UNDO_CHORD_COMMANDS, undoChordFor } from "./undoChords";
import { chordFromEvent, DEFAULT_BINDINGS, KeyRegistry } from "../keys";

const GRID = { app: true, grid: true, timeline: false, editing: false, desktop: true };
const TIMELINE = { app: true, grid: false, timeline: true, editing: false, desktop: true };
const ctrlZ = { key: "z", code: "KeyZ", ctrlKey: true };
/** Shift makes the key a capital, as a browser reports it. */
const ctrlShiftZ = { key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true };
const ctrlY = { key: "y", code: "KeyY", ctrlKey: true };

test("Ctrl+Z is Undo with the TIMELINE focused", () => {
  assert.equal(undoChordFor(ctrlZ, TIMELINE), "edit.undo");
});

test("Ctrl+Shift+Z and Ctrl+Y are Redo with the TIMELINE focused", () => {
  assert.equal(undoChordFor(ctrlShiftZ, TIMELINE), "edit.redo");
  assert.equal(undoChordFor(ctrlY, TIMELINE), "edit.redo");
});

test("Cmd+Z / Cmd+Shift+Z on a Mac resolve to Undo / Redo in the shell's context", () => {
  // ⚠ The singleton registry is this machine's platform, so the Mac half is asked of a Mac registry.
  const mac = { mac: true };
  const reg = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], mac);
  const cmd = (e: object) => reg.resolve(chordFromEvent(e as never, mac)!, TIMELINE)?.command;
  assert.equal(cmd({ key: "z", code: "KeyZ", metaKey: true }), "edit.undo");
  assert.equal(cmd({ key: "Z", code: "KeyZ", metaKey: true, shiftKey: true }), "edit.redo");
});

test("⚠ no double fire: a keystroke the GRID already handled (defaultPrevented) is let go; control: the same keystroke unhandled is Undo", () => {
  assert.equal(undoChordFor({ ...ctrlZ, defaultPrevented: true }, GRID), null);
  assert.equal(undoChordFor({ ...ctrlShiftZ, defaultPrevented: true }, GRID), null);
  assert.equal(undoChordFor({ ...ctrlZ, defaultPrevented: false }, GRID), "edit.undo", "control");
});

test("control: a neighbouring chord is not this listener's — Ctrl+X is Cut, not Undo", () => {
  assert.equal(undoChordFor({ key: "x", code: "KeyX", ctrlKey: true }, GRID), null);
  assert.equal(undoChordFor({ key: "z", code: "KeyZ" }, TIMELINE), null, "a bare Z is a letter");
});

test("not while a cell editor is open — the editor has the key", () => {
  assert.equal(undoChordFor(ctrlZ, { ...GRID, editing: true }), null);
});

test("not while typing in a text field — the field's own undo; control: a non-field element, Undo", () => {
  // ⚠ Node has no DOM: the three element classes the rule asks about, stood in for this test only.
  const g = globalThis as Record<string, unknown>;
  const saved = ["HTMLElement", "HTMLInputElement", "HTMLTextAreaElement"].map((k) => [k, g[k]] as const);
  class El { isContentEditable = false; }
  class Input extends El {}
  class TextArea extends El {}
  Object.assign(g, { HTMLElement: El, HTMLInputElement: Input, HTMLTextAreaElement: TextArea });
  try {
    assert.equal(undoChordFor({ ...ctrlZ, target: new Input() }, TIMELINE), null, "an input");
    assert.equal(undoChordFor({ ...ctrlY, target: new TextArea() }, TIMELINE), null, "a text area");
    assert.equal(undoChordFor({ ...ctrlZ, target: new El() }, TIMELINE), "edit.undo", "control: the timeline's own element");
  } finally {
    for (const [k, v] of saved) if (v === undefined) delete g[k];
    else g[k] = v;
  }
});

test("the list is exactly Undo and Redo", () => {
  assert.deepEqual([...UNDO_CHORD_COMMANDS], ["edit.undo", "edit.redo"]);
});

test("App.tsx LISTENS for it and dispatches it — matched on the call, not on a comment", () => {
  const app = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
  assert.match(
    app,
    /const command = undoChordFor\(e, shellContext\(\)\);\s*if \(!command\) return;[\s\S]{0,260}?e\.preventDefault\(\);\s*void conductor\.dispatch\(command, \{\}\);/,
    "App.tsx no longer dispatches the undo chords — Undo with the timeline focused is dead again",
  );
});
