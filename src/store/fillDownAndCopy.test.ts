/**
 * `fillDown` and `copyBlock` — the two places the store looks a row up by id and
 * then walks from it.
 *
 * ⚠⚠ **`find`/`findIndex` inverted is invisible whenever the answer happens to
 * be the first row**, which is what every existing fixture asks for. Each of the
 * four lookups here is exercised from a row that is NOT first, so the wrong
 * answer is a different row rather than the same one.
 *
 * ⛔⛔ **AND `fillDown`'s LOOP BOUND IS A CRASH, NOT A MISCOUNT.** The guard is
 * `i <= count && at + i < rows.length`; loosen the second half to `<=`, or turn
 * the `&&` into `||`, and the loop reads `rows[at + i]` one past the end and
 * spreads `undefined.cells`. **A fill dragged past the last row is an ordinary
 * gesture** — it is how you fill to the bottom — and nothing covered it.
 *
 * ⚠ The count boundary is inclusive: `fillDown(row, col, 2)` writes TWO rows,
 * not one. `i < count` and `i <= count` differ by exactly one row, so the
 * assertion names which rows changed AND which did not.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createColumn, createScheduleSheet, createRow } from "../model/factory";
import type { ColumnId, RowId } from "../model";

const s = () => useSheetStore.getState();
const rows = () => s().sheet.rows;
const nameCol = (): ColumnId => s().sheet.columns[0].id;
const nameAt = (i: number) => rows()[i].cells[nameCol()] ?? null;

/** Four rows, each with a distinct name, keyed in order. */
function seeded(): RowId[] {
  const base = createScheduleSheet("Programme");
  const col = base.columns[0].id;
  useSheetStore.getState().setSheet({
    ...base,
    rows: ["Alpha", "Bravo", "Charlie", "Delta"].map((n, i) =>
      createRow({ [col]: n }, null, "abcd"[i]),
    ),
  });
  return s().sheet.rows.map((r) => r.id);
}

test("⚠⚠ a fill starts from the row NAMED, not from the first row", () => {
  const ids = seeded();
  s().fillDown(ids[1], nameCol(), 1);
  assert.deepEqual(
    [nameAt(0), nameAt(1), nameAt(2), nameAt(3)],
    ["Alpha", "Bravo", "Bravo", "Delta"],
    "the fill took its value or its start from the wrong row",
  );
});

test("⚠⚠ a fill from the FIRST row works — the index-0 boundary", () => {
  /**
   * ⚠ `at < 0` and `at <= 0` differ on exactly one input, and it is the most
   * ordinary one there is: filling down from the top of the sheet.
   */
  const ids = seeded();
  s().fillDown(ids[0], nameCol(), 2);
  assert.deepEqual(
    [nameAt(0), nameAt(1), nameAt(2), nameAt(3)],
    ["Alpha", "Alpha", "Alpha", "Delta"],
    "a fill starting at the first row did nothing",
  );
});

test("⚠⚠ `count` is inclusive — a count of two writes two rows and stops", () => {
  const ids = seeded();
  s().fillDown(ids[0], nameCol(), 2);
  assert.equal(nameAt(2), "Alpha", "the last row of the range was not filled");
  assert.equal(nameAt(3), "Delta", "the fill ran past the range it was given");
});

test("⚠⚠ a fill dragged PAST the last row stops at the last row", () => {
  /**
   * ⛔ Past the bound the loop reads `rows[at + i]`, which is `undefined`, and
   * spreads its `cells`. This is not a miscount — it throws, and dragging a fill
   * handle to the bottom of the sheet is how anybody fills a column.
   */
  const ids = seeded();
  s().fillDown(ids[2], nameCol(), 99);
  assert.deepEqual(
    [nameAt(0), nameAt(1), nameAt(2), nameAt(3)],
    ["Alpha", "Bravo", "Charlie", "Charlie"],
    "a fill past the end wrote the wrong rows",
  );
  assert.equal(rows().length, 4, "a fill past the end added or lost rows");
});

test("⚠⚠ copyBlock copies the ROW named", () => {
  const ids = seeded();
  assert.equal(s().copyBlock([ids[1]], [nameCol()]), "Bravo", "the wrong ROW was copied");
  assert.equal(s().copyBlock([ids[2]], [nameCol()]), "Charlie", "the wrong ROW was copied");
  assert.equal(
    s().copyBlock([ids[1], ids[2]], [nameCol()]),
    "Bravo\nCharlie",
    "a two-row block did not round-trip",
  );
});

test("⚠⚠ copyBlock renders each cell with the COLUMN it came from", () => {
  /**
   * ⛔⛔ **THE FIRST DRAFT OF THIS TEST PASSED UNDER THE MUTANT AND PROVED
   * NOTHING.** The cell is read by id and only the *rendering* column is looked
   * up, so with a text and a duration column the wrong column produces the same
   * string and the control came back GREEN. `editText` branches on the column
   * type for exactly two types — `percent` and `checkbox` — so those are the
   * only values that can tell the right column from the wrong one.
   *
   * ⚠ A percent is stored as a fraction and copied as a whole number: 0.25 goes
   * out as `25`, and rendered by any other column it goes out as `0.25` — the
   * silent hundredfold error a paste back into a spreadsheet would carry.
   */
  const ids = seeded();
  const base = s().sheet;
  const pct = createColumn("Complete", "percent");
  const check = createColumn("Approved", "checkbox");
  useSheetStore.getState().setSheet({ ...base, columns: [...base.columns, pct, check] });
  s().setCell(ids[1], pct.id, 0.25);
  s().setCell(ids[1], check.id, true);

  assert.equal(s().copyBlock([ids[1]], [pct.id]), "25", "a percent was rendered by the wrong column");
  assert.equal(s().copyBlock([ids[1]], [check.id]), "yes", "a checkbox was rendered by the wrong column");
  assert.equal(
    s().copyBlock([ids[1]], [nameCol(), pct.id]),
    "Bravo\t25",
    "a mixed row did not render each cell with its own column",
  );
});
