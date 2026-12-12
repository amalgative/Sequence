/**
 * The one selection the grid and the timeline share — `./rowSelection.ts` and the store's
 * `setSelection`/`select`/`extendSelection` (decided 2026-10-06: several bars at once).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sameRows, selectedRowIds, selectRowSet, toggleRow } from "./rowSelection";
import { useSheetStore, type Selection } from "./sheetStore";
import { createRow, createScheduleSheet } from "../model/factory";
import type { Sheet } from "../model";

const ORDER = ["a", "b", "c", "d", "e"];
const one = (id: string): Selection => ({ rowId: id as never, columnId: "col" as never, anchorRowId: id as never, anchorColumnId: "col" as never });

test("the selected rows are the range PLUS the rows picked one at a time, in display order", () => {
  assert.deepEqual(selectedRowIds(one("c"), ORDER), ["c"]);
  assert.deepEqual(selectedRowIds({ ...one("d"), anchorRowId: "b" as never }, ORDER), ["b", "c", "d"], "anchor to active");
  assert.deepEqual(selectedRowIds({ ...one("b"), anchorRowId: "d" as never }, ORDER), ["b", "c", "d"], "either direction");
  assert.deepEqual(selectedRowIds({ ...one("e"), rows: ["e", "a"] as never }, ORDER), ["a", "e"], "a set, in ORDER, not in the order picked");
  assert.deepEqual(selectedRowIds({ ...one("b"), anchorRowId: "a" as never, rows: ["d"] as never }, ORDER), ["a", "b", "d"], "the union");
  assert.deepEqual(selectedRowIds({ ...one("b"), rows: ["b", "gone"] as never }, ORDER), ["b"], "an id not on display is not selected");
  assert.deepEqual(selectedRowIds({ rowId: null, columnId: null }, ORDER), []);
  // The FIRST displayed row (index 0) as the active row: a range from it, and it alone.
  assert.deepEqual(selectedRowIds({ ...one("a"), anchorRowId: "c" as never }, ORDER), ["a", "b", "c"], "a range from the top row");
  assert.deepEqual(selectedRowIds({ ...one("a"), anchorRowId: "hidden" as never }, ORDER), ["a"], "the top row, its anchor hidden");
  // A range whose anchor is not displayed (filtered out) is the active row alone, not the whole sheet.
  assert.deepEqual(selectedRowIds({ ...one("c"), anchorRowId: "hidden" as never }, ORDER), ["c"]);
});

test("Ctrl/Cmd-click toggles: the clicked row joins (and becomes the anchor), or leaves", () => {
  let s = toggleRow(one("b"), "d", "col", ORDER);
  assert.deepEqual(selectedRowIds(s, ORDER), ["b", "d"]);
  assert.equal(s.rowId, "d", "the clicked row is active");
  assert.equal(s.anchorRowId, "d", "and the anchor, so Shift-click extends from it");
  s = toggleRow(s, "a", "col", ORDER);
  assert.deepEqual(selectedRowIds(s, ORDER), ["a", "b", "d"]);
  s = toggleRow(s, "b", "col", ORDER);
  assert.deepEqual(selectedRowIds(s, ORDER), ["a", "d"], "toggled off");
  assert.ok(s.rowId === "a" || s.rowId === "d", "the active row is still a selected one");
  // From a RANGE: the toggle keeps every row of it.
  const range = toggleRow({ ...one("c"), anchorRowId: "a" as never }, "e", "col", ORDER);
  assert.deepEqual(selectedRowIds(range, ORDER), ["a", "b", "c", "e"]);
});

test("the LAST selected row cannot be toggled off — a click meaning 'not this one' does not leave nothing", () => {
  const s = one("c");
  assert.equal(toggleRow(s, "c", "col", ORDER), s);
  const two = toggleRow(s, "e", "col", ORDER);
  const back = toggleRow(two, "e", "col", ORDER);
  assert.deepEqual(selectedRowIds(back, ORDER), ["c"]);
  assert.equal(back.rows, undefined, "one row needs no set");
});

test("a rubber band selects exactly its rows — or adds them, with the modifier", () => {
  const replaced = selectRowSet(one("a"), ["d", "b"], "col", ORDER);
  assert.deepEqual(selectedRowIds(replaced, ORDER), ["b", "d"]);
  assert.equal(replaced.rowId, "b", "the first in display order is active");
  const added = selectRowSet(one("a"), ["d", "b"], "col", ORDER, true);
  assert.deepEqual(selectedRowIds(added, ORDER), ["a", "b", "d"]);
  const s = one("a");
  assert.equal(selectRowSet(s, [], "col", ORDER), s, "an empty band leaves the selection alone");
  assert.equal(sameRows(["a", "b"], ["a", "b"]), true);
  assert.equal(sameRows(["a", "b"], ["b", "a"]), false);
  assert.equal(sameRows(["a"], ["a", "b"]), false);
});

test("⛔ the store: a plain select and a Shift-extend both let go of rows picked one at a time", () => {
  const base = createScheduleSheet();
  const rows = ["A", "B", "C", "D"].map((n) => createRow({ [base.columns[0].id]: n }));
  useSheetStore.getState().replaceSheet({ ...base, rows } as Sheet);
  const st = () => useSheetStore.getState();
  const order = rows.map((r) => r.id as string);
  const col = base.columns[0].id;
  st().select(rows[0].id, col);
  st().setSelection(toggleRow(st().selection, order[2], col, order));
  assert.deepEqual(selectedRowIds(st().selection, order), [order[0], order[2]], "setSelection writes the toggle");
  // Shift-click from the anchor (the last toggled row) runs a RANGE in row order.
  st().extendSelection(rows[3].id, col);
  assert.equal(st().selection.rows, undefined);
  assert.deepEqual(selectedRowIds(st().selection, order), [order[2], order[3]], "from the anchor, C, to D");
  st().setSelection(toggleRow(st().selection, order[0], col, order));
  assert.ok(st().selection.rows, "control: a set again");
  st().select(rows[1].id, col);
  assert.deepEqual(selectedRowIds(st().selection, order), [order[1]], "a plain click is one row");
});
