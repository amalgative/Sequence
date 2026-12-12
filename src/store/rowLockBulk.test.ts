import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { demoSheet } from "../model/factory";
import type { ColumnId, RowId } from "../model";

/**
 * §2.2's row lock over the BULK writes. ⚠ Found by the support-site capture, 2026-09-24: `setCell`, `setCells` and
 * paste respected a lock, while Fill down (Ctrl+D) and Cut (Ctrl+X) wrote straight into a locked row — as did fill
 * right, fill series in both directions, and Delete over a range, by the same gap. Each is pinned here against its
 * own UNLOCKED control, so a test that passes because the write did nothing at all cannot pass.
 */

const store = () => useSheetStore.getState();
const fresh = () => {
  store().setSheet(demoSheet());
  const rows = store().sheet.rows.filter((r) => r.parentId !== null).slice(0, 4);
  const col = store().sheet.columns.find((c) => c.name === "Owner") ?? store().sheet.columns.find((c) => !c.system)!;
  store().setCell(rows[0].id, col.id, "Ann");
  store().setCell(rows[1].id, col.id, "Bea");
  store().setCell(rows[2].id, col.id, "Cy");
  return { rows, col: col.id as ColumnId };
};
const cell = (rowId: RowId, col: ColumnId) => store().sheet.rows.find((r) => r.id === rowId)!.cells[col];

test("⛔ Fill down leaves a locked row alone, fills the unlocked one, and says how many it skipped", () => {
  const { rows, col } = fresh();
  store().setRowsLocked([rows[1].id], true);
  const before = store().lockSkipped?.at ?? 0;
  store().fillDown(rows[0].id, col, 2);
  assert.equal(cell(rows[1].id, col), "Bea", "Fill down wrote into a locked row");
  assert.equal(cell(rows[2].id, col), "Ann", "the unlocked row was not filled — the control");
  assert.equal(store().lockSkipped?.rows, 1);
  assert.ok((store().lockSkipped?.at ?? 0) > before, "the skip was not announced");
});

test("⛔ Cut / Delete over a range (clearBlock) keeps a locked row's cells", () => {
  const { rows, col } = fresh();
  store().setRowsLocked([rows[0].id], true);
  store().clearBlock([rows[0].id, rows[1].id], [col]);
  assert.equal(cell(rows[0].id, col), "Ann", "Cut/Delete cleared a locked row");
  assert.equal(cell(rows[1].id, col), "", "the unlocked row was not cleared — the control");
});

test("⛔ Fill right and fill series (down and across) leave a locked row alone", () => {
  const { rows, col } = fresh();
  const other = store().sheet.columns.find((c) => !c.system && c.id !== col && c.type === "text");
  store().setRowsLocked([rows[0].id], true);
  if (other) {
    store().fillRight([rows[0].id, rows[1].id], col, [other.id as ColumnId]);
    assert.notEqual(cell(rows[0].id, other.id as ColumnId), "Ann", "Fill right wrote into a locked row");
    assert.equal(cell(rows[1].id, other.id as ColumnId), "Bea", "fill right did not reach the unlocked row — the control");
    store().fillSeriesAcross([rows[0].id], [col], [other.id as ColumnId], false);
    assert.notEqual(cell(rows[0].id, other.id as ColumnId), "Ann", "fill series across wrote into a locked row");
  }
  store().fillSeries([col], [rows[2].id], [rows[0].id, rows[3].id], false);
  assert.equal(cell(rows[0].id, col), "Ann", "fill series wrote into a locked row");
  assert.equal(cell(rows[3].id, col), "Cy", "fill series did not reach the unlocked row — the control");
});

test("⚠ nothing locked: no skip is announced", () => {
  const { rows, col } = fresh();
  store().fillDown(rows[0].id, col, 1);
  const seen = store().lockSkipped?.at;
  store().fillDown(rows[0].id, col, 1);
  assert.equal(store().lockSkipped?.at, seen, "a fill with nothing locked announced a skip");
});
