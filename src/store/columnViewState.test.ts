/**
 * The column operations whose fixtures agreed with their own mutants — sort,
 * width, and the out-of-range move.
 *
 * ⚠⚠ **Each of these already HAD a test, and each test chose the one input where
 * the right answer and the wrong one coincide.** That is the recurring shape in
 * this store, and it is worth stating per case rather than in general:
 *
 * - `moveColumn`'s clamp is tested by moving the **first** column to 9999. Both
 *   `columns.length - 1` and `columns.length` splice it onto the end, because
 *   splicing at one past the last index of the shortened array appends either
 *   way. **Only moving the LAST column out of range separates them**, and there
 *   the difference is not the order at all — it is that the correct reading
 *   makes `from === to` and commits nothing, while the mutant lands an undo step
 *   for a move that changes no column.
 * - `toggleSort` is asserted through the conductor action, one press at a time.
 *   Its ladder is asc → desc → off and **each rung needs the press before it**.
 * - `setColumnWidth`'s minimum is `Math.max(48, …)`. Turned into `Math.min`, a
 *   width of 48 or less is unchanged — so a fixture that only checks the floor
 *   proves nothing. **The discriminating width is a wide one.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createColumn, createScheduleSheet, createRow } from "../model/factory";
import type { ColumnId } from "../model";

const columns = () => useSheetStore.getState().sheet.columns;
const view = () => useSheetStore.getState().view;

function seeded(): { a: ColumnId; b: ColumnId } {
  const base = createScheduleSheet("Programme");
  const a = createColumn("Trade", "text");
  const b = createColumn("Note", "text");
  useSheetStore.getState().setSheet({
    ...base,
    columns: [...base.columns, a, b],
    rows: [createRow({})],
  });
  return { a: a.id, b: b.id };
}

test("⚠⚠ moving the LAST column past the end is a no-op — and lands no undo step", () => {
  seeded();
  const ids = columns().map((c) => c.id);
  const last = ids[ids.length - 1];
  const before = useSheetStore.getState().past.length;

  useSheetStore.getState().moveColumn(last, 9999);

  assert.deepEqual(columns().map((c) => c.id), ids, "the column list changed");
  assert.equal(
    useSheetStore.getState().past.length,
    before,
    "a move that changed no column still pushed onto the undo stack",
  );
});

test("⚠ the control — moving a column that really does move IS one undo step", () => {
  seeded();
  const ids = columns().map((c) => c.id);
  const before = useSheetStore.getState().past.length;
  useSheetStore.getState().moveColumn(ids[0], 9999);
  assert.equal(columns()[columns().length - 1].id, ids[0], "the clamp dropped the column");
  assert.equal(useSheetStore.getState().past.length, before + 1);
});

test("⚠⚠ toggleSort climbs asc → desc → off on ONE column", () => {
  const { a } = seeded();
  useSheetStore.getState().toggleSort(a);
  assert.deepEqual(view().sort, [{ columnId: a, dir: "asc" }], "the first press is not ascending");

  useSheetStore.getState().toggleSort(a);
  assert.deepEqual(view().sort, [{ columnId: a, dir: "desc" }], "the second press did not reach descending");

  useSheetStore.getState().toggleSort(a);
  assert.deepEqual(view().sort, [], "the third press did not clear the sort");
});

test("⚠⚠ toggling a DIFFERENT column starts that column at ascending", () => {
  /**
   * ⚠ The press before it is what makes this discriminating: with a sort already
   * standing on another column, a reading that fails to notice the column
   * changed carries the previous column's RUNG across, and the new column opens
   * descending — sorted the opposite way to every other first press.
   */
  const { a, b } = seeded();
  useSheetStore.getState().toggleSort(a);
  assert.deepEqual(view().sort, [{ columnId: a, dir: "asc" }]);

  useSheetStore.getState().toggleSort(b);
  assert.deepEqual(view().sort, [{ columnId: b, dir: "asc" }], "a second column did not start ascending");
});

test("⚠⚠ a width WIDER than the minimum is kept, and only the named column moves", () => {
  const { a, b } = seeded();
  const others = columns().filter((c) => c.id !== a).map((c) => [c.id, c.width]);

  useSheetStore.getState().setColumnWidth(a, 240);

  assert.equal(columns().find((c) => c.id === a)!.width, 240, "a wide column was capped rather than floored");
  assert.deepEqual(
    columns().filter((c) => c.id !== a).map((c) => [c.id, c.width]),
    others,
    "setting one column's width moved the others",
  );
  assert.ok(b);
});

test("⚠ a width BELOW the minimum is raised to 48", () => {
  const { a } = seeded();
  useSheetStore.getState().setColumnWidth(a, 10);
  assert.equal(columns().find((c) => c.id === a)!.width, 48);
});

test("⚠ a width is a display preference — it never reaches the undo stack", () => {
  const { a } = seeded();
  const before = useSheetStore.getState().past.length;
  useSheetStore.getState().setColumnWidth(a, 240);
  assert.equal(useSheetStore.getState().past.length, before, "a drag frame landed on the undo stack");
});
