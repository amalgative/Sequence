import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formulaSource, overridesColumnFormula } from "./parse";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");

/**
 * §3.6's PRECEDENCE, stated once and read by everything.
 *
 * ## ⛔⛔ WHY THIS FILE IS ABOUT THE SHAPE AND NOT ONLY THE ANSWERS
 *
 * Three things need to know which formula a cell runs: the evaluator, the grid's DISPLAY, and the
 * grid's override FLAG. Written separately they would agree on the day and drift on the next
 * change — which is not a hypothetical here. This repo has paid for four copies of one version
 * rule, a Stamp shortcut its keymap never bound, and an interchange table that under-reported the
 * product for weeks. So the rule is a function, and this pins that it stays one.
 */

test("⛔⛔ THE CELL WINS, THE TYPED VALUE WINS, AND ONLY AN EMPTY CELL TAKES THE COLUMN'S", () => {
  const COL = "=[Cost]@row * 2";

  assert.equal(formulaSource(COL, "=1+1"), "cell", "a cell formula wins — that is what an override is");
  assert.equal(formulaSource(COL, 42), "value", "and so does a typed number");
  assert.equal(formulaSource(COL, "hello"), "value");
  assert.equal(formulaSource(COL, false), "value", "false is a value somebody chose");
  assert.equal(formulaSource(COL, []), "value", "an EMPTY ARRAY is a cleared multi-select, not an empty cell");

  assert.equal(formulaSource(COL, undefined), "column", "absent is empty");
  assert.equal(formulaSource(COL, null), "column", "null is empty");
  assert.equal(formulaSource(COL, ""), "column", "and so is an empty string");

  // ⚠ No column formula: an empty cell has nothing to run, and a cell formula still does.
  assert.equal(formulaSource(undefined, ""), "empty");
  assert.equal(formulaSource(undefined, "=1+1"), "cell");
});

test("⛔⛔ THE FLAG FIRES FOR A TYPED VALUE, WHICH IS THE CASE THAT NEEDS IT", () => {
  /*
   * ⚠⚠ A cell FORMULA is visibly a formula the moment you open it. A TYPED VALUE looks like every
   * other cell — one row disagreeing with its whole column, for no reason a reader can see, because
   * somebody typed over it months ago. **Flagging only the formula case would leave the confusing
   * one silent.**
   */
  const COL = "=[Cost]@row * 2";
  assert.equal(overridesColumnFormula(COL, 42), true, "a typed value overrides — and is flagged");
  assert.equal(overridesColumnFormula(COL, "=1+1"), true, "a cell formula overrides");
  assert.equal(overridesColumnFormula(COL, ""), false, "an empty cell is the ordinary case");
  assert.equal(overridesColumnFormula(COL, undefined), false);

  // ⚠⚠ THE CONTROL. With no column formula there is nothing to override, and a grid that flagged
  // every ordinary cell in the sheet would be worse than one that flagged none.
  assert.equal(overridesColumnFormula(undefined, 42), false, "no column formula, nothing to override");
  assert.equal(overridesColumnFormula(undefined, "=1+1"), false);
});

test("⛔⛔ ALL THREE READERS USE THE ONE FUNCTION — none restates the rule", () => {
  /*
   * ⚠ The assertion that actually prevents the drift. Any of these could have been written as
   * `isFormula(raw) ? … : col.formula` inline, which is correct today and is a second copy.
   */
  const evaluate = read("src/engine/formula/evaluate.ts");
  assert.match(evaluate, /const source = formulaSource\(col\.formula, cellRaw\)/, "the evaluator asks");

  const grid = read("src/render/grid/Grid.tsx");
  assert.match(grid, /const source = formulaSource\(col\.formula, raw\)/, "the display asks");
  assert.match(grid, /overridesColumnFormula\(col\.formula, row\.cells\[col\.id\]\)/, "the flag asks");

  /*
   * ⚠⚠ AND THE DISPLAY NO LONGER ASKS THE WRONG QUESTION. It used to be `isFormula(raw)`, which is
   * false for a column formula because the CELL is empty — so a column formula computed correctly
   * in the engine and rendered BLANK in the grid. The number existed and nobody could see it.
   */
  assert.doesNotMatch(
    grid,
    /if \(isFormula\(raw\) && formulas\)/,
    "the display must not go back to asking only whether the CELL holds a formula",
  );
});

test("⚠ the flag is visible, not only a tooltip", () => {
  /*
   * ⚠ A `title` is not a flag: you have to already suspect something to hover. The case that needs
   * flagging is the one nobody suspects.
   * ⚠ And it is a corner wedge rather than a background tint — a tint fights §3.5's conditional
   * formatting for the same pixels, and that formatting is the reader's own rule, not ours.
   */
  const grid = read("src/render/grid/Grid.tsx");
  const gridRow = read("src/render/grid/GridRow.tsx");
  assert.match(gridRow, /data-override-flag/, "there is a rendered marker");
  assert.match(gridRow, /aria-hidden/, "and it is decorative — the title carries the words");
  assert.match(grid, /overrides this column's formula/, "the title says what it means");
});
