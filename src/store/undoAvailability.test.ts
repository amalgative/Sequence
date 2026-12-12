/**
 * Three predicates whose boundary is ZERO — and `>= 0` is always true.
 *
 * ⚠⚠ **`canUndo`, `canRedo` and `hasChildren` all end in `.length > 0`, and all
 * three survived the sweep.** Turned into `>= 0` each returns `true`
 * unconditionally, and the consequence is squarely in front of the person:
 *
 * - **`canUndo`** — Edit ▸ Undo is enabled on a sheet nobody has edited, and
 *   `undo()` on an empty stack does nothing, so the menu item is a dead control.
 * - **`canRedo`** — the same for Redo, which is enabled far more often than it
 *   is meaningful.
 * - **`hasChildren`** — **every row becomes a summary.** Role is emergent from
 *   this predicate (§1.3), so a sheet of plain tasks would draw every row with a
 *   twisty, grey its date cells as rolled-up, and refuse edits to them.
 *
 * ▶▶ **A boundary at zero is only tested by a fixture that IS zero**, and none
 * of the existing ones is: the undo tests all edit first, and every
 * `hasChildren` caller asks about a row that has children. **The assertion that
 * matters is the FALSE one**, which is why each test below asserts both.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore, hasChildren } from "./sheetStore";

const s = () => useSheetStore.getState();

test("⚠⚠ a sheet nobody has edited can NOT be undone", () => {
  s().newSheet();
  assert.equal(s().past.length, 0, "the fixture starts with history — the assertion below is vacuous");
  assert.equal(s().canUndo(), false, "Undo is offered on an untouched sheet");

  // The control: one edit and it becomes available.
  s().addRow();
  assert.equal(s().canUndo(), true, "Undo is unavailable after an edit");
});

test("⚠⚠ nothing can be redone until something has been undone", () => {
  s().newSheet();
  s().addRow();
  assert.equal(s().future.length, 0, "the fixture starts with a redo stack — the assertion below is vacuous");
  assert.equal(s().canRedo(), false, "Redo is offered when nothing has been undone");

  s().undo();
  assert.equal(s().canRedo(), true, "Redo is unavailable after an undo");

  // ⚠ And it goes away again once the redo is spent — the boundary from the
  // other side, which a test that only ever undoes cannot reach.
  s().redo();
  assert.equal(s().canRedo(), false, "Redo stayed available with nothing left to redo");
});

test("⚠⚠ a row with no children is NOT a summary — §1.3's role is emergent from this", () => {
  s().newSheet();
  const parent = s().addRow();
  const child = s().addRow(parent);

  assert.equal(hasChildren(s().sheet, child), false, "a childless row reports as a summary");
  assert.equal(hasChildren(s().sheet, parent), false, "the fixture indented nothing — the control below is vacuous");

  // The control: indent the second row and the first becomes a summary.
  s().indent(child);
  assert.equal(hasChildren(s().sheet, parent), true, "an indented-into row is not a summary");
  assert.equal(hasChildren(s().sheet, child), false, "the child reports children of its own");
});
