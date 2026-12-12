/**
 * §3.2's paste — ten survivors in one method, and they divide cleanly into
 * "where the rows go" and "how deep they sit".
 *
 * ⚠⚠ **The only existing paste test asserts `rowsAdded > 0` and that the keys
 * come out well formed.** Nothing asserted where the new rows were PARENTED,
 * what the indent pass did, whether a flat paste left the sheet's own hierarchy
 * alone, or what the overflow report said — so every one of those lines could be
 * inverted without a red test.
 *
 * ⛔⛔ **THE INDENT PASS IS THE DANGEROUS HALF.** It runs only when some line is
 * indented (`indents.some((n) => n > 0)`), and `>= 0` is ALWAYS TRUE — so a
 * perfectly flat paste onto rows that are children of a phase would run the pass
 * at depth 0 and **re-parent them all to the top level**. Pasting values into a
 * phase's tasks is the most ordinary edit there is.
 *
 * ⚠ The depth stack needs a block that goes DOWN a level and then deeper again:
 * `Math.min` truncates the stack so a skipped level has no parent to point at,
 * and `Math.max` leaves a stale id from an earlier branch standing there. A
 * block that only ever descends cannot tell them apart.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createScheduleSheet, createRow } from "../model/factory";
import { ordersWellFormed } from "../model/rowOrder";
import type { ColumnId, RowId } from "../model";

const s = () => useSheetStore.getState();
const rows = () => s().sheet.rows;
const nameCol = (): ColumnId => s().sheet.columns[0].id;
const names = () => rows().map((r) => String(r.cells[nameCol()] ?? ""));
const parentOf = (id: RowId) => rows().find((r) => r.id === id)!.parentId;

/** `n` flat rows named Alpha, Bravo, … */
function flat(n: number): RowId[] {
  const base = createScheduleSheet("Programme");
  const col = base.columns[0].id;
  useSheetStore.getState().setSheet({
    ...base,
    rows: ["Alpha", "Bravo", "Charlie", "Delta"].slice(0, n).map((v, i) => createRow({ [col]: v }, null, "abcd"[i])),
  });
  return s().sheet.rows.map((r) => r.id);
}

/** A phase with two children — so the LAST row of the sheet has a parent. */
function nested(): { phase: RowId; kids: RowId[] } {
  const base = createScheduleSheet("Programme");
  const col = base.columns[0].id;
  const phase = createRow({ [col]: "Phase" }, null, "a");
  const one = createRow({ [col]: "One" }, phase.id, "a");
  const two = createRow({ [col]: "Two" }, phase.id, "b");
  useSheetStore.getState().setSheet({ ...base, rows: [phase, one, two] });
  return { phase: phase.id, kids: [one.id, two.id] };
}

test("⚠⚠ a paste at the FIRST row is a paste, not a refusal", () => {
  /**
   * ⚠ `startRow < 0` and `startRow <= 0` differ on one input, and it is the top
   * of the sheet. Under the mutant `pasteAt` returns an empty report and writes
   * nothing — indistinguishable from a paste of nothing.
   */
  const ids = flat(3);
  const report = s().pasteAt("Zulu", ids[0], nameCol());
  assert.equal(report.cellsPasted, 1, "a paste at the first row pasted nothing");
  assert.deepEqual(names(), ["Zulu", "Bravo", "Charlie"]);
});

test("⚠⚠ a paste expands to fit — by exactly the number of rows it is short", () => {
  const ids = flat(2);
  const report = s().pasteAt("One\nTwo\nThree\nFour", ids[0], nameCol());
  assert.equal(report.rowsAdded, 2, "the sheet grew by the wrong number of rows");
  assert.equal(rows().length, 4);
  assert.deepEqual(names(), ["One", "Two", "Three", "Four"]);
});

test("⚠⚠ a paste that exactly fills the sheet adds NO row", () => {
  /**
   * ⚠ The boundary is `needed === 0`, and `i <= needed` runs once there — one
   * blank row appended to the bottom of every exactly-fitting paste, which is
   * the commonest paste of all.
   */
  const ids = flat(3);
  const report = s().pasteAt("One\nTwo\nThree", ids[0], nameCol());
  assert.equal(report.rowsAdded, 0, "an exactly-fitting paste still grew the sheet");
  assert.equal(rows().length, 3, "an exactly-fitting paste added a blank row");
});

test("⚠⚠ rows added to fit join the sibling set the sheet ENDS in", () => {
  /**
   * ⚠ The new rows take the last row's parent. Read as `rows[rows.length]` that
   * is `undefined`, so they fall out to the top level instead — a paste into the
   * tasks of a phase silently leaving half its rows outside it.
   */
  const { phase, kids } = nested();
  s().pasteAt("Three\nFour", kids[1], nameCol());
  assert.equal(rows().length, 4, "the paste did not extend the sheet");
  const added = rows()[3];
  assert.equal(added.parentId, phase, "a row added to fit left the phase it was pasted into");
});

test("⚠⚠ a FLAT paste leaves the sheet's own hierarchy alone", () => {
  /**
   * ⛔⛔ The indent pass must not run at all for a block with no indentation.
   * `some((n) => n >= 0)` is true for every block ever pasted, and the pass at
   * depth 0 sets every touched row's parent to `null` — pasting two values into
   * a phase's tasks would pull them out of the phase.
   */
  const { phase, kids } = nested();
  s().pasteAt("One edited\nTwo edited", kids[0], nameCol());
  assert.deepEqual(names(), ["Phase", "One edited", "Two edited"], "the values did not land");
  assert.equal(parentOf(kids[0]), phase, "a flat paste pulled a row out of its phase");
  assert.equal(parentOf(kids[1]), phase, "a flat paste pulled a row out of its phase");
});

test("⚠⚠ indentation is stripped from the FIRST column only", () => {
  /**
   * ⚠ `stripIndent` has exactly one caller and it is this ternary. Inverted, the
   * leading whitespace stays in the name cell — every pasted child named with a
   * visible indent in front of it — and the columns that never carry
   * indentation are stripped instead.
   *
   * ⛔⛔ **INDENTATION HERE MEANS SPACES, NOT TABS, AND THE FIRST DRAFT OF THIS
   * TEST GOT IT WRONG.** `parseTsv` runs before `detectIndent` and a tab is a
   * FIELD SEPARATOR to it, so `"Phase\n\tChild"` parses as `[["Phase"], ["",
   * "Child"]]` — an empty name and "Child" pasted into the SECOND column, where
   * it fails to coerce. `detectIndent`'s `usesTabs` branch is reachable only
   * from a QUOTED leading tab, which no plain paste produces.
   */
  const ids = flat(1);
  s().pasteAt("Phase\n  Child", ids[0], nameCol());
  assert.deepEqual(names(), ["Phase", "Child"], "the indent was left in the pasted name");
});

test("⚠⚠ a pasted child is parented one level UP, not to its own neighbour", () => {
  const ids = flat(1);
  s().pasteAt("Phase\n  Child one\n  Child two", ids[0], nameCol());
  assert.deepEqual(names(), ["Phase", "Child one", "Child two"]);
  const [p, c1, c2] = rows().map((r) => r.id);
  assert.equal(parentOf(c1), p, "the first child was not parented to the phase");
  assert.equal(parentOf(c2), p, "the second child was parented to its sibling");
});

test("⚠⚠ a block that comes back OUT and then dives deeper does not adopt a stale branch", () => {
  /**
   * ▶▶ The fixture that separates `Math.min` from `Math.max` on the depth stack.
   * With `min` the stack is truncated when the depth drops, so the level that was
   * skipped has nothing in it and the deep row falls to the top level. With `max`
   * the stack keeps the id from the EARLIER branch, and the deep row is adopted
   * by a row it has nothing to do with.
   *
   * ⚠ A block that only ever descends cannot tell them apart — the stack is never
   * asked to shrink.
   */
  const ids = flat(1);
  s().pasteAt("A\n  B\nC\n    D", ids[0], nameCol());
  assert.deepEqual(names(), ["A", "B", "C", "D"], "the block did not paste as four rows");
  const [a, b, c, d] = rows().map((r) => r.id);

  assert.equal(parentOf(b), a, "B is not under A");
  assert.equal(parentOf(c), null, "C did not come back out to the top level");
  assert.equal(parentOf(d), null, `D was adopted by a row from an earlier branch`);
  assert.notEqual(parentOf(d), b, "D was adopted by B, which is in a different branch");
  assert.ok(ordersWellFormed(rows()), "the paste left the keys mis-ordered");
});

test("⚠⚠ a paste wider than the sheet REPORTS how far it overflowed", () => {
  /**
   * ⚠ `Math.max` accumulates the WIDEST overflow across the block; `Math.min`
   * against a starting zero can only ever report zero, so the report says the
   * paste fitted. §3.2's rule is that nothing is silently dropped, and the
   * report is the whole of "not silently".
   */
  const ids = flat(1);
  const width = s().sheet.columns.length;
  const line = Array.from({ length: width + 3 }, (_, i) => `v${i}`).join("\t");
  const report = s().pasteAt(line, ids[0], nameCol());
  assert.equal(report.columnsOverflowed, 3, "the overflow was not reported");
});

/* ─── Two mutants in this method are EQUIVALENT, and the arguments live here ───
 *
 * ⛔ **DO NOT RETRY THESE.** Both were re-applied and both left every assertion
 * above green; each was then chased to the reason rather than filed as "no
 * fixture found".
 *
 * ▶▶ **`parentId: depth >= 0 ? (stack[depth - 1] ?? null) : null`** — exhaustive
 * over the only case that differs. `depth` is a count of leading indents, so it
 * is never negative; at `depth === 0` the mutant takes the true branch and reads
 * `stack[-1]`, which is `undefined`, and `?? null` makes it `null` — precisely
 * the value the false branch returns. **The two branches compute the same thing
 * at the only index where they disagree.**
 *
 * ▶▶ **`prevOrder = prevOrder === null ? orderAtEnd(…) : orderBetween(…)`** —
 * this one is NOT equivalent by inspection, and it took a measurement to settle.
 * Inverting it really does mint DIFFERENT key strings. But the keys this loop
 * mints are declared provisional by the code itself — *"⚠ These are PROVISIONAL.
 * The indent pass below can re-parent any of them… `reconcileOrders` at the end
 * is what settles it"* — and `pasteAt` runs that repair unconditionally before
 * it sets state.
 *
 * **Measured both ways on four fixtures** — a one-row sheet, a three-row sheet, a
 * nested sheet, and one whose existing keys (`x`, `y`, `z`) sort ABOVE anything
 * the mutant can mint, which is the case where a naive key would land the new
 * rows in the wrong place. In every one: the same rows, the same array order,
 * the same parenting, the same order when sorted BY KEY, and `ordersWellFormed`
 * true. Only the literal key strings differ.
 *
 * ⚠⚠ **A test that pinned those strings would pin the key MINTER, not the paste**
 * — it would go red on any change to `orderBetween`, which is exactly the
 * brittleness `reconcileOrders` exists to absorb. So this is recorded as
 * equivalent rather than closed with a test nobody should have to keep.
 */
