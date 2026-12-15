/**
 * No store write leaves the selection naming a row or column that is not on the sheet (2026-10-20).
 *
 * `keepSelectionOnRows` (`./sheetStore.ts`) used to repair the selection only when the write CHANGED
 * the rows (or the columns). A selection that already named a gone row stayed dangling through every
 * write that left the rows alone — and a selection WRITTEN naming a gone row (the one a timeline
 * drag-select puts back on Escape, captured before a collaborator deleted one of its rows) was never
 * checked at all. Now every write that brings a sheet or a selection is checked.
 *
 * ⚠ A dangling selection cannot be made through the store's own doors any more — that is the point —
 * so the cases that need one already in place write it with zustand's raw `setState`, which goes
 * round the store's `set` (and so round the repair). Each then makes ONE write that leaves the rows
 * (or the columns) alone and asserts the gone id is dropped by it.
 *
 * ⚠ Each case has a CONTROL: the gone id is asserted to be on the selection before the write, so a
 * fixture that never made it dangle cannot pass.
 *
 * Fixture, top to bottom: A, B, C, D, E. `GONE` is a row id that is never on the sheet.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { keepSelectionOnRows, useSheetStore, type Selection } from "./sheetStore";
import { createScheduleSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import { toWireColumn } from "../model/columnSync";
import type { ColumnId, RowId, Sheet } from "../model";

const st = () => useSheetStore.getState();
const ID = (k: string) => `row_${k.repeat(21)}${k}` as RowId;
const [A, B, C, D, E] = ["a", "b", "c", "d", "e"].map(ID) as [RowId, RowId, RowId, RowId, RowId];
const GONE = ID("z");
const GONE_COL = "col_gonegonegonegonegone01" as ColumnId;
const SCN = "scn_dangling00000000000000001";

/** Five rows on a schedule sheet; returns the visible columns, left to right. */
function seeded(scenarios = false): ColumnId[] {
  const base = createScheduleSheet("Dangling");
  const sheet: Sheet = { ...base, rows: [A, B, C, D, E].map((id, i) => ({ id, parentId: null, order: "bdfhj"[i]!, cells: {} })) };
  st().replaceSheet(scenarios ? { ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Plan B", createdAt: "2026-10-20T00:00:00Z" })] } : sheet);
  return st().sheet.columns.filter((c) => !c.hidden).map((c) => c.id);
}

/** Write `selection` round the store's `set` — the only way left to make it dangle. */
function dangle(selection: Selection): void {
  useSheetStore.setState({ selection });
  assert.deepEqual(st().selection, selection, "control: the dangling selection is in place before the write");
}

const rowIds = () => new Set(st().sheet.rows.map((r) => r.id as string));
const colIds = () => new Set(st().sheet.columns.map((c) => c.id as string));
/** Every row and column id the selection names. */
function named(sel: Selection): { rows: string[]; columns: string[] } {
  return {
    rows: [sel.rowId, sel.anchorRowId, ...(sel.rows ?? [])].filter((x): x is RowId => !!x),
    columns: [sel.columnId, sel.anchorColumnId].filter((x): x is ColumnId => !!x),
  };
}
function assertNoneDangling(what: string): void {
  const sel = st().selection;
  const rows = rowIds();
  const cols = colIds();
  const n = named(sel);
  assert.deepEqual(n.rows.filter((id) => !rows.has(id)), [], `${what}: no gone ROW on the selection (${JSON.stringify(sel)})`);
  assert.deepEqual(n.columns.filter((id) => !cols.has(id)), [], `${what}: no gone COLUMN on the selection (${JSON.stringify(sel)})`);
}

/* -- the two sweep survivors: a write that leaves the rows (columns) alone still repairs ---------- */

test("a write that changes the COLUMNS but not the rows drops a gone ROW the selection already named", () => {
  const cols = seeded();
  // ⚠ Only a PICKED row is gone — the active row and the anchor both exist.
  dangle({ rowId: B, columnId: cols[1]!, anchorRowId: B, anchorColumnId: cols[1]!, rows: [B, GONE, D] });
  const rowsBefore = st().sheet.rows;
  st().setColumnWidth(cols[2]!, 222);
  assert.equal(st().sheet.rows, rowsBefore, "fixture: the write left the rows alone");
  assertNoneDangling("after a column-width write");
  assert.equal(st().selection.rowId, B, "the active row still exists, so it stays");
  assert.deepEqual(st().selection.rows, [B, D], "the picked rows that exist are kept");
});

test("a write that changes the ROWS but not the columns drops a gone COLUMN the selection already named", () => {
  const cols = seeded();
  // ⚠ Only the ANCHOR column is gone — the active column exists.
  dangle({ rowId: C, columnId: cols[1]!, anchorRowId: C, anchorColumnId: GONE_COL });
  const colsBefore = st().sheet.columns;
  st().setCell(C, cols[0]!, "Renamed");
  assert.equal(st().sheet.columns, colsBefore, "fixture: the write left the columns alone");
  assert.notEqual(st().sheet.rows.find((r) => r.id === C)?.cells[cols[0]!], undefined, "fixture: the write landed");
  assertNoneDangling("after a cell edit");
  assert.equal(st().selection.anchorColumnId, cols[1], "the gone anchor becomes the active column");
  assert.equal(st().selection.rowId, C, "the row is untouched — it still exists");
});

test("keepSelectionOnRows: a sheet write with the SAME rows and columns still repairs both", () => {
  const cols = seeded();
  dangle({ rowId: GONE, columnId: GONE_COL, anchorRowId: GONE, anchorColumnId: GONE_COL });
  const before = st();
  const patch = keepSelectionOnRows(before, { sheet: { ...before.sheet, name: "Renamed" } });
  assert.ok(patch.selection, "the selection was rewritten");
  assert.equal(patch.selection.rowId, null, "a row the sheet never had has no neighbour — nothing selected");
  assert.equal(patch.selection.columnId, cols[0], "a column the sheet never had falls to the first visible one");
});

/* -- a selection WRITTEN naming a gone row is checked too ----------------------------------------- */

test("a selection put back after a collaborator deleted one of its rows does not bring the row back", () => {
  const cols = seeded();
  // What the timeline's drag-select holds: the selection from before the drag, to restore on Escape.
  st().setSelection({ rowId: D, columnId: cols[0]!, anchorRowId: D, anchorColumnId: cols[0]!, rows: [B, D] });
  const held = st().selection;
  st().applyRemoteRowDelete(D);
  assert.ok(!rowIds().has(D), "fixture: the collaborator's delete landed");
  st().setSelection(held); // Escape
  assertNoneDangling("after restoring the held selection");
  assert.equal(st().selection.rowId, B, "B, the picked row that is left");
});

test("select() naming a row or column that is not on the sheet selects nothing rather than a ghost", () => {
  const cols = seeded();
  st().select(GONE, GONE_COL);
  assertNoneDangling("after select()");
  assert.equal(st().selection.rowId, null);
  assert.equal(st().selection.columnId, cols[0], "the first visible column, ready for the next click");
});

/* -- remote ops and scenarios go through the same repair ------------------------------------------ */

test("a collaborator's COLUMN op (rows untouched) drops a gone row the selection named", () => {
  const cols = seeded();
  const made = st().addColumn("Inspector", "text", cols[1]!) as ColumnId;
  assert.ok(made, "fixture: a user column to delete remotely");
  dangle({ rowId: GONE, columnId: made, anchorRowId: GONE, anchorColumnId: made });
  const rowsBefore = st().sheet.rows;
  assert.equal(st().applyRemoteColumn(made, null, undefined), null, "the remote delete was accepted");
  assert.ok(!colIds().has(made), "fixture: the column is gone");
  assert.equal(st().sheet.rows, rowsBefore, "fixture: the op left the rows alone");
  assertNoneDangling("after a remote column delete");
});

test("a collaborator's ADDED column (rows untouched) drops a gone row the selection named", () => {
  const cols = seeded();
  const source = st().sheet.columns.find((c) => c.id === cols[0])!;
  const fresh = "col_freshfreshfreshfresh01";
  dangle({ rowId: A, columnId: cols[0]!, anchorRowId: GONE, anchorColumnId: cols[0]! });
  const wire = { ...toWireColumn({ ...source, id: fresh as never, system: undefined }), name: "Remote" };
  delete (wire as Record<string, unknown>).system;
  assert.equal(st().applyRemoteColumn(fresh, wire, null), null, "the remote add was accepted");
  assert.ok(colIds().has(fresh), "fixture: the column arrived");
  assertNoneDangling("after a remote column add");
  assert.equal(st().selection.anchorRowId, A, "the gone anchor becomes the active row");
});

test("opening a scenario and coming back leave nothing dangling", () => {
  const cols = seeded(true);
  dangle({ rowId: C, columnId: GONE_COL, anchorRowId: GONE, anchorColumnId: cols[0]! });
  assert.equal(st().editScenario(SCN), null, "the scenario opened");
  assertNoneDangling("inside the scenario");
  dangle({ rowId: GONE, columnId: cols[0]!, anchorRowId: B, anchorColumnId: GONE_COL });
  st().stopEditingScenario();
  assert.equal(st().scenarioEdit, null, "fixture: back on the live schedule");
  assertNoneDangling("back on the live schedule");
});

/* -- cheap, and no re-render for nothing ---------------------------------------------------------- */

test("a write that drops nothing keeps the selection OBJECT — the same one, not an equal copy", () => {
  const cols = seeded();
  st().setSelection({ rowId: D, columnId: cols[1]!, anchorRowId: B, anchorColumnId: cols[0]!, rows: [A, D] });
  const sel = st().selection;
  st().setCell(D, cols[0]!, "Edited"); // the rows change
  assert.equal(st().selection, sel, "a cell edit");
  st().setColumnWidth(cols[2]!, 180); // the columns change
  assert.equal(st().selection, sel, "a column width");
  st().setSearch("x"); // neither
  assert.equal(st().selection, sel, "a view write");
  st().setSelection(sel); // the selection itself, all of it alive
  assert.equal(st().selection, sel, "the same selection written again");
});

test("keepSelectionOnRows: nothing selected, or nothing gone — the patch itself comes back", () => {
  const cols = seeded();
  st().setSelection({ rowId: null, columnId: null });
  const before = st();
  const patch = { sheet: { ...before.sheet, name: "Renamed" } };
  assert.equal(keepSelectionOnRows(before, patch), patch, "an empty selection");
  st().select(B, cols[0]!);
  const again = { sheet: { ...st().sheet, name: "Again" } };
  assert.equal(keepSelectionOnRows(st(), again), again, "a selection whose ids all exist");
});
