/**
 * The selection when its row goes away (2026-10-07): after Undo of an inserted or duplicated
 * row the selection went on naming the deleted row, and the detail pane said "Not scheduled — this
 * row has no computed dates" about a row that was not there.
 *
 * The rule is `survivingSelection` (`./rowSelection.ts`), applied by the store's own `set` to every
 * change of the rows — so these drive the store through the doors a person and a collaborator use
 * (insert, duplicate, Undo, delete, a remote delete), not the function alone.
 *
 * ⚠ Each case has a CONTROL: the row the selection lands on is asserted by id, and is never the row
 * it was on (gone) nor the first row of the sheet (what a "reset to the top" mutant would give).
 *
 * Fixture, top to bottom: A, B, C, D, E.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { keepSelectionOnRows, useSheetStore } from "./sheetStore";
import { selectedRowIds, survivingSelection } from "./rowSelection";
import { setDisplayOrderReader } from "./displayOrder";
import { createScheduleSheet } from "../model/factory";
import type { RowId, Sheet } from "../model";

const st = () => useSheetStore.getState();
const ID = (k: string) => `row_${k.repeat(21)}${k}` as RowId;
const [A, B, C, D, E] = ["a", "b", "c", "d", "e"].map(ID) as [RowId, RowId, RowId, RowId, RowId];

function seeded(): string {
  const base = createScheduleSheet("Selection");
  const sheet: Sheet = { ...base, rows: [A, B, C, D, E].map((id, i) => ({ id, parentId: null, order: "bdfhj"[i]!, cells: {} })) };
  st().replaceSheet(sheet);
  const col = st().sheet.columns[0]!.id as string;
  return col;
}
const ids = () => st().sheet.rows.map((r) => r.id as string);
const alive = () => new Set(ids());

test("Undo of an inserted row: the selection goes back to the row it was inserted under", () => {
  const col = seeded();
  st().select(B, col as never);
  const added = st().addRow(B, "below");
  st().select(added, col as never);
  assert.equal(st().selection.rowId, added, "the new row is selected");
  st().undo();
  assert.ok(!alive().has(added), "Undo removed the row");
  assert.equal(st().selection.rowId, B, "the row above the gap — B, where the insert came from");
  assert.equal(st().selection.anchorRowId, B, "and the anchor with it: no range reaching back to a deleted row");
});

test("Undo of a duplicate: the copies go, the selection lands on the row above them", () => {
  const col = seeded();
  st().select(C, col as never);
  const plan = st().duplicateRows([C]);
  assert.ok(plan, "duplicated");
  const copy = plan!.rows[0]!.id as string;
  assert.equal(st().selection.rowId, copy, "the copy is selected after duplicating");
  st().undo();
  assert.ok(!alive().has(copy));
  assert.equal(st().selection.rowId, C, "the original, which sat directly above its copy");
});

test("delete: the row above the gap; the FIRST row deleted falls to the row below", () => {
  const col = seeded();
  st().select(D, col as never);
  st().deleteRows([D]);
  assert.equal(st().selection.rowId, C, "deleting D selects C, the row above it");
  st().select(A, col as never);
  st().deleteRows([A]);
  assert.equal(st().selection.rowId, B, "nothing above A, so the row below");
});

test("a collaborator's delete moves the selection exactly as a local one does", () => {
  const col = seeded();
  st().select(E, col as never);
  st().applyRemoteRowDelete(E);
  assert.equal(st().selection.rowId, D);
});

test("every row gone: nothing selected, rather than a row that is not there", () => {
  const col = seeded();
  st().select(C, col as never);
  st().deleteRows([A, B, C, D, E]);
  assert.equal(st().sheet.rows.length, 0);
  assert.equal(st().selection.rowId, null);
  assert.equal(st().selection.columnId, col, "the column is kept for the next click");
});

test("⚠ 'above' is the order the view SHOWED — a reversed view picks the sheet's row BELOW", () => {
  const col = seeded();
  // A view sorted the other way round: E, D, C, B, A. C's neighbour above on screen is D.
  setDisplayOrderReader(() => [E, D, C, B, A]);
  try {
    st().select(C, col as never);
    st().deleteRows([C]);
    assert.equal(st().selection.rowId, D, "D was above C on screen, though below it in the sheet");
  } finally {
    setDisplayOrderReader(null);
  }
});

test("a selection that survives is left exactly as it was — same object, nothing rewritten", () => {
  const col = seeded();
  st().select(B, col as never);
  const before = st().selection;
  st().deleteRows([E]);
  assert.equal(st().selection, before);
});

test("several rows picked: the ones that went are dropped, the rest stay — and no row joins them", () => {
  const col = seeded();
  st().setSelection({ rowId: D, columnId: col as never, anchorRowId: D, anchorColumnId: col as never, rows: [B, D, E] });
  st().deleteRows([D]);
  assert.deepEqual(selectedRowIds(st().selection, ids()), [B, E], "B and E still selected, D gone — and C, never picked, not added");
  assert.equal(st().selection.rowId, B, "the active row moved to B, the nearest picked row above D (C is nearer but was not picked)");
});

test("⚠ a write that brings its OWN selection with the new rows keeps it — a restored backup opens on its first row", () => {
  const col = seeded();
  st().select(C, col as never);
  const other = createScheduleSheet("Restored");
  const X = ID("x");
  st().openAsNew({ sheet: { ...other, rows: [{ id: X, parentId: null, order: "m", cells: {} }] }, path: "", json: false }, "Restored");
  // C is gone, and nothing of the old document survives — a rule applied blindly would clear it.
  // ⚠ The door end to end only: `replacingDocument` writes the new selection a step EARLIER, so
  // this cannot tell which selection the rule reads. The next test pins that.
  assert.equal(st().selection.rowId, X, "the opened document's own first row, as `openAsNew` chose");
});

test("⚠ keepSelectionOnRows: a selection written in the SAME write as the rows is the one checked, not the old one", () => {
  const col = seeded();
  st().select(C, col as never);
  const before = st();
  const rows = before.sheet.rows.filter((r) => r.id !== C);
  const patch = keepSelectionOnRows(before, { sheet: { ...before.sheet, rows }, selection: { rowId: E, columnId: col as never } });
  // Control: repairing the OLD selection (C, gone) would give B, the row above it.
  assert.equal(patch.selection?.rowId, E);
});

/* -- the function alone: the edges the store cannot easily reach ------------------------------ */

test("survivingSelection: an anchor that went becomes the active row; a surviving anchor keeps its range", () => {
  const sel = { rowId: D, columnId: null, anchorRowId: B, anchorColumnId: null };
  const order = [A, B, C, D, E];
  const gone = survivingSelection(sel, new Set([A, C, D, E]), order, order);
  assert.equal(gone.rowId, D);
  assert.equal(gone.anchorRowId, D, "B went, so the range collapses onto D");
  const kept = survivingSelection(sel, new Set([A, B, C, E]), order, order);
  assert.equal(kept.rowId, C, "D went; C is above it");
  assert.equal(kept.anchorRowId, B, "B is still there, so the range is B..C");
});

test("survivingSelection: a row the view was not showing is placed by the sheet's order", () => {
  const sel = { rowId: C, columnId: null };
  // The view showed only A and E (a filter); C is not in it — the sheet's order says B is above.
  const out = survivingSelection(sel, new Set([A, B, D, E]), [A, E], [A, B, C, D, E]);
  assert.equal(out.rowId, B);
});

/**
 * ⚠ Pinned by the 0.6.5 mutation sweep: what is left of a PICKED set. A list of one that is just the
 * active row is no list; one picked row beside a different active row is kept; none is no list.
 */
test("survivingSelection: the picked rows that are left — none, just the active row, or one beside it", () => {
  const order = [A, B, C, D, E];
  // Picked B and D, D active; D goes. B is left and becomes the active row — a list of just it is no list.
  const onlyActive = survivingSelection({ rowId: D, columnId: null, rows: [B, D] }, new Set([A, B, C, E]), order, order);
  assert.equal(onlyActive.rowId, B);
  assert.equal("rows" in onlyActive, false);
  // Active A (not picked) beside picked B and C; C goes. B is left beside A, and stays picked.
  const beside = survivingSelection({ rowId: A, columnId: null, rows: [B, C] }, new Set([A, B, D, E]), order, order);
  assert.equal(beside.rowId, A);
  assert.deepEqual(beside.rows, [B]);
  // Picked only C, active C; C goes. Nothing picked is left — no list, not an empty one.
  const none = survivingSelection({ rowId: C, columnId: null, rows: [C] }, new Set([A, B, D, E]), order, order);
  assert.equal(none.rowId, B);
  assert.equal("rows" in none, false);
});
