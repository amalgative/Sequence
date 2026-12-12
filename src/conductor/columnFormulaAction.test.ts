import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { evaluateSheet, formulaValue } from "../engine/formula/evaluate";

/**
 * ⚠ `dispatch` wraps every answer as `{ ok, result }` — the handler's own return is one level down.
 * Read unwrapped, a refusal looks like a success with an odd shape, which is how the first version
 * of this file "passed" two assertions it should have failed.
 */
async function call(params: Record<string, unknown>): Promise<{ error?: string; formula?: string | null }> {
  const r = (await conductor.dispatch("column.setFormula", params)) as { result?: unknown };
  return (r.result ?? {}) as { error?: string; formula?: string | null };
}

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
}
const sheet = () => useSheetStore.getState().sheet;
const columnNamed = (name: string) => sheet().columns.find((c) => c.name === name)!;

/**
 * `column.setFormula` — §3.6's column formula, as a person or an agent reaches it.
 *
 * ⚠ The ENGINE's behaviour is covered in `engine/formula/formula.test.ts`: what wins, what is never
 * overwritten, and that a row added later is computed. This file is about the DOOR — what it
 * refuses, and that what it stores actually reaches the evaluator.
 */

test("⛔⛔ AN UNPARSEABLE FORMULA IS REFUSED HERE, NOT SHOWN ON EVERY ROW", () => {
  /*
   * ⚠⚠ THE REASON THE VALIDATION IS AT THE DOOR. A bad column formula stored successfully would
   * produce the SAME error on every row of the column at once — a wall of identical red that says
   * nothing about where it came from, on a column somebody may not have been looking at. Refusing
   * once, at the point of authorship, is the whole difference.
   */
  reset();
  const col = columnNamed("Duration");
  const before = col.formula;

  return Promise.all([
    call({ columnId: col.id, formula: "=[Nope" }),
    call({ columnId: col.id, formula: "Duration * 2" }),
    call({ columnId: col.id }),
    call({ columnId: "col_does_not_exist", formula: "=1+1" }),
  ]).then(([unparseable, noEquals, nothing, badColumn]) => {

    assert.match(String(unparseable.error), /./, "an unparseable formula is refused");
    assert.match(String(noEquals.error), /starts with "="/, "and one without a leading = says so");
    assert.match(String(nothing.error), /clear: true/, "passing neither says what to pass");
    assert.match(String(badColumn.error), /No such column/);

    // ⚠⚠ AND NOTHING WAS STORED BY ANY OF THEM. A refusal that still writes is worse than no
    // refusal: the caller is told no and the sheet says yes.
    assert.equal(columnNamed("Duration").formula, before, "a refused call leaves the column alone");
  });
});

test("⛔⛔ WHAT THE ACTION STORES IS WHAT THE EVALUATOR USES", async () => {
  /*
   * ⚠ The join that no unit test on either side can make: the action writes `column.formula`, and
   * the evaluator reads it. Each is covered alone; this is the only place they meet.
   */
  reset();
  const pct = columnNamed("% Complete");
  const r = await call({ columnId: pct.id, formula: "=1 + 1" });
  assert.equal(r.error, undefined, `refused: ${r.error}`);
  assert.equal(r.formula, "=1 + 1");
  assert.equal(columnNamed("% Complete").formula, "=1 + 1", "stored on the column");

  const evaluated = evaluateSheet(sheet());
  const firstRow = sheet().rows[0];
  assert.equal(formulaValue(evaluated, firstRow.id, pct.id), 2, "and the evaluator computed it");
});

test("⛔ `clear` removes it, and removes the KEY rather than emptying it", async () => {
  /*
   * ⚠ `ColumnSchema` is `.strict()` and a column round-trips through it on save, so a
   * present-but-undefined key is not the same thing as an absent one to every reader downstream.
   * An empty string would make "has a column formula" two questions instead of one.
   */
  reset();
  const col = columnNamed("Duration");
  await call({ columnId: col.id, formula: "=2 + 2" });
  assert.equal(columnNamed("Duration").formula, "=2 + 2");

  await call({ columnId: col.id, clear: true });
  assert.equal(columnNamed("Duration").formula, undefined, "gone");
  assert.ok(
    !Object.prototype.hasOwnProperty.call(columnNamed("Duration"), "formula"),
    "and the key itself is gone, not set to undefined",
  );
});

test("⚠ it is undoable — a column formula is one deliberate choice, like an angle", async () => {
  /*
   * ⚠ Routed through `commit()`, so it joins the undo stack. The store's own note draws the line: a
   * width is a drag with a hundred intermediate frames and burying undo in them hides the edits
   * somebody wants back; a formula is one deliberate act, and undoing it is what a reader expects.
   */
  reset();
  const col = columnNamed("Duration");
  await call({ columnId: col.id, formula: "=3 + 3" });
  assert.equal(columnNamed("Duration").formula, "=3 + 3");

  useSheetStore.getState().undo();
  assert.equal(columnNamed("Duration").formula, undefined, "undo takes it back off");
});
