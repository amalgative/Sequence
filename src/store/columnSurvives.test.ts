/**
 * The selection when its COLUMN goes away (2026-10-18): insert a column, select a cell in it, Undo —
 * the rows were repaired (`selectionSurvives.test.ts`) and the column was not, so the selection went
 * on naming a column that no longer existed.
 *
 * The rule is `survivingColumn` (`./rowSelection.ts`), applied by the store's own `set` beside the
 * row rule (`keepSelectionOnRows`) — so the first cases drive the store through Insert and Undo, not
 * the function alone.
 *
 * ⚠ Each case has a CONTROL: the column the selection lands on is asserted by id, and is never the
 * column it was on (gone), never the first column (what a "reset to the start" mutant gives) and
 * never the column on the OTHER side of the gap (what a "right first" mutant gives).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { keepSelectionOnRows, useSheetStore } from "./sheetStore";
import { survivingColumn } from "./rowSelection";
import { createScheduleSheet } from "../model/factory";
import type { RowId, Sheet } from "../model";

const st = () => useSheetStore.getState();
const ID = (k: string) => `row_${k.repeat(21)}${k}` as RowId;
const [A, B, C] = ["a", "b", "c"].map(ID) as [RowId, RowId, RowId];

/** A schedule sheet with three rows; returns its VISIBLE columns, left to right. */
function seeded(): string[] {
  const base = createScheduleSheet("Columns");
  const sheet: Sheet = { ...base, rows: [A, B, C].map((id, i) => ({ id, parentId: null, order: "bdf"[i]!, cells: {} })) };
  st().replaceSheet(sheet);
  return st().sheet.columns.filter((c) => !c.hidden).map((c) => c.id as string);
}
const columnIds = () => st().sheet.columns.map((c) => c.id as string);

test("Undo of an inserted column: the selection goes back to the column it was inserted after", () => {
  const shown = seeded();
  const [first, , x] = shown as [string, string, string];
  assert.ok(x && x !== first, "fixture: a third visible column, so the first column is a distinct answer");
  const made = st().addColumn("Inspector", "text", x as never);
  assert.ok(made, "the column was inserted");
  const all = columnIds();
  const right = all[all.indexOf(made as string) + 1];
  assert.ok(right && right !== x, "fixture: a column to the RIGHT of the new one, so right-first is a distinct answer");
  st().select(B, made as never);
  assert.equal(st().selection.columnId, made, "the new column's cell is selected");
  st().undo();
  assert.ok(!columnIds().includes(made as string), "Undo removed the column");
  assert.equal(st().selection.columnId, x, "the column to its left — the one it was inserted after");
  assert.equal(st().selection.anchorColumnId, x, "and the anchor with it: no range reaching back to a gone column");
  assert.equal(st().selection.rowId, B, "the row is untouched — it still exists");
});

test("Undo of an inserted column: a range anchored on a surviving column keeps its anchor", () => {
  const shown = seeded();
  const [, y, x] = shown as [string, string, string];
  const made = st().addColumn("Inspector", "text", x as never);
  st().select(A, y as never);
  st().extendSelection(C, made as never);
  assert.equal(st().selection.anchorColumnId, y, "fixture: a range from y to the new column");
  st().undo();
  assert.equal(st().selection.columnId, x, "the active column moved off the gone one");
  assert.equal(st().selection.anchorColumnId, y, "the anchor still exists, so it stays");
});

test("a change of the columns that removes nothing leaves the selection itself alone", () => {
  const shown = seeded();
  const x = shown[2]!;
  st().select(B, x as never);
  const sel = st().selection;
  st().setColumnWidth(shown[1] as never, 222);
  st().addColumn("Inspector", "text", shown[1] as never);
  assert.equal(st().selection, sel, "the same object — nothing was repaired because nothing was gone");
});

test("⚠ keepSelectionOnRows: a write that removes a ROW and a COLUMN repairs both, in one write", () => {
  const shown = seeded();
  const x = shown[2]!;
  const made = st().addColumn("Inspector", "text", x as never) as string;
  st().select(C, made as never);
  const before = st();
  const sheet = { ...before.sheet, rows: before.sheet.rows.filter((r) => r.id !== C), columns: before.sheet.columns.filter((c) => c.id !== made) };
  const patch = keepSelectionOnRows(before, { sheet });
  assert.equal(patch.selection?.rowId, B, "the row above the gone row");
  assert.equal(patch.selection?.columnId, x, "AND the column left of the gone column");
});

test("⚠ keepSelectionOnRows: a selection written in the SAME write as the columns is the one checked", () => {
  const shown = seeded();
  const made = st().addColumn("Inspector", "text", shown[2] as never) as string;
  st().select(B, made as never);
  const before = st();
  const sheet = { ...before.sheet, columns: before.sheet.columns.filter((c) => c.id !== made) };
  const patch = keepSelectionOnRows(before, { sheet, selection: { rowId: A, columnId: shown[1] as never } });
  // Control: repairing the OLD selection (the gone column) would give shown[2], the column left of it.
  assert.equal(patch.selection?.columnId, shown[1]);
});

/* -- the function alone: the edges the store cannot easily reach ------------------------------ */

const col = (id: string, hidden = false) => ({ id, hidden });

test("survivingColumn: a hidden column is never chosen — the nearest VISIBLE one is", () => {
  const sel = { rowId: A, columnId: "g" as never, anchorRowId: A, anchorColumnId: "g" as never };
  // Before: n, h (hidden), g, r. g went; h is nearer on the left but hidden, so n.
  const out = survivingColumn(sel, [col("n"), col("h", true), col("r")], ["n", "h", "g", "r"]);
  assert.equal(out.columnId, "n");
  assert.equal(out.anchorColumnId, "n");
});

test("survivingColumn: nothing to the left — the nearest to the right", () => {
  const sel = { rowId: A, columnId: "g" as never };
  const out = survivingColumn(sel, [col("h", true), col("r"), col("s")], ["g", "h", "r", "s"]);
  assert.equal(out.columnId, "r");
});

test("survivingColumn: a column the order does not know — the first VISIBLE column", () => {
  const sel = { rowId: A, columnId: "zz" as never };
  const out = survivingColumn(sel, [col("h", true), col("v"), col("w")], ["h", "v", "w"]);
  assert.equal(out.columnId, "v", "not h (hidden), not w");
});

test("survivingColumn: an anchor that went becomes the active column", () => {
  const sel = { rowId: A, columnId: "r" as never, anchorRowId: B, anchorColumnId: "g" as never };
  const out = survivingColumn(sel, [col("n"), col("r")], ["n", "g", "r"]);
  assert.equal(out.columnId, "r", "the active column still exists");
  assert.equal(out.anchorColumnId, "r", "the anchor went, so the range collapses onto the active column");
  assert.equal(out.anchorRowId, B, "the rows are not this rule's");
});

test("survivingColumn: no column selected, or the columns all there — the selection itself", () => {
  const none = { rowId: null, columnId: null };
  assert.equal(survivingColumn(none, [col("n")], ["n", "g"]), none);
  const fine = { rowId: A, columnId: "n" as never, anchorColumnId: "n" as never };
  assert.equal(survivingColumn(fine, [col("n")], ["n", "g"]), fine);
});
