/**
 * §3.4's `view.sort` and `view.clearSort`.
 *
 * ⚠⚠ **Sorting worked and had no registered capability.** `Data ▸ Sort…` named
 * `data.sort`, registered nowhere, and the only way to sort was to click a grid
 * header — a person could and an agent could not (invariant 9). The Toolbar even
 * reports "sorted · the sheet's own order is unchanged" about a state nothing
 * outside the grid could produce.
 *
 * ⚠ `toggleSort` stays the header's verb (asc → desc → off). These go through
 * `setSort`, because cycling a toggle the right number of times to land on
 * "desc" is not a capability.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { createScheduleSheet, createRow } from "../model/factory";

const err = (r: unknown) => String((r as { result?: { error?: string } }).result?.error ?? "");
const sortState = () => useSheetStore.getState().view.sort;

function sheet() {
  const base = createScheduleSheet("Programme");
  const nameId = base.columns[0].id;
  useSheetStore.getState().setSheet({
    ...base,
    rows: [createRow({ [nameId]: "Beta" }), createRow({ [nameId]: "Alpha" })],
  });
  // ⚠ `setSheet` does NOT reset the view, so a sort from a previous test would
  // leak in and make the next assertion read as a defect. See the note at the
  // foot of this file — whether loading a FILE should clear a stale sort is a
  // real question this test deliberately does not answer.
  useSheetStore.getState().setSort([]);
  return base.columns[0];
}

test("view.sort takes a column NAME, and defaults to ascending", async () => {
  const col = sheet();
  const r = await conductor.dispatch("view.sort", { column: col.name });
  assert.equal(err(r), "");
  assert.deepEqual(sortState(), [{ columnId: col.id, dir: "asc" }]);
});

test("⚠ an explicit direction is honoured — the thing a toggle cannot express", async () => {
  const col = sheet();
  await conductor.dispatch("view.sort", { column: col.name, dir: "desc" });
  assert.deepEqual(sortState(), [{ columnId: col.id, dir: "desc" }]);

  // ⚠ And asking for the SAME direction again is idempotent. `toggleSort` would
  // have advanced to "off" here, which is exactly why this does not use it.
  await conductor.dispatch("view.sort", { column: col.name, dir: "desc" });
  assert.deepEqual(sortState(), [{ columnId: col.id, dir: "desc" }]);
});

test("view.clearSort returns to the sheet's own order", async () => {
  const col = sheet();
  await conductor.dispatch("view.sort", { column: col.name });
  assert.equal(sortState().length, 1);
  await conductor.dispatch("view.clearSort");
  assert.deepEqual(sortState(), []);
});

test("⚠ sorting NEVER reorders the sheet — §3.4's break from a spreadsheet", async () => {
  const col = sheet();
  const before = useSheetStore.getState().sheet.rows.map((r) => r.cells[col.id]);
  await conductor.dispatch("view.sort", { column: col.name });
  const after = useSheetStore.getState().sheet.rows.map((r) => r.cells[col.id]);
  // Still Beta, Alpha — the DISPLAY sorts, the data does not. A sort that moved
  // rows would make "clear" impossible to honour.
  assert.deepEqual(after, before);
  assert.deepEqual(after, ["Beta", "Alpha"]);
});

test("an unknown column is refused and names what the sheet has", async () => {
  sheet();
  const r = await conductor.dispatch("view.sort", { column: "Nope" });
  assert.match(err(r), /No column "Nope"/);
  assert.match(err(r), /This sheet has:/);
  assert.deepEqual(sortState(), []);
});

/**
 * ⚠⚠ **Found by this file's own state leak, and it was a real defect.**
 *
 * The helper above needed `setSort([])` because `setSheet` does not reset the
 * view — which raised the question of what `File ▸ New` does. It reset the
 * sheet, the selection and the undo stack and **left the view alone**, so a
 * search, filter, grouping and sort from the PREVIOUS programme survived.
 *
 * Driven before the fix: with a search of "Excavate" set, a new sheet plus one
 * row called "Site setup" rendered **nothing** — one row in the model, zero on
 * screen. To a person: "I made a new file, added a row, and it vanished."
 *
 * ⚠ `sort` and `groupBy` were worse than invisible — both key on a
 * COLUMN ID from a sheet that no longer exists, so they pointed at a dead
 * column rather than at the wrong one.
 */
test("⚠⚠ File ▸ New clears the previous sheet's view, not just its rows", async () => {
  const col = sheet();
  await conductor.dispatch("view.sort", { column: col.name, dir: "desc" });
  useSheetStore.getState().setSearch("Excavate");
  useSheetStore.getState().setGroupBy(col.id as never);
  assert.equal(sortState().length, 1);

  useSheetStore.getState().newSheet();

  const v = useSheetStore.getState().view;
  assert.deepEqual(v.sort, [], "a sort keyed to a column that no longer exists survived");
  assert.equal(v.search, "", "the previous sheet's search hid rows in the new one");
  assert.deepEqual(v.groupBy, [], "grouping pointed at a dead column");

  // ⚠ And the row you add next is actually VISIBLE — the thing the user saw.
  useSheetStore.getState().addRow();
  const s2 = useSheetStore.getState();
  const nameCol = s2.sheet.columns[0];
  s2.setCell(s2.sheet.rows[0].id, nameCol.id, "Site setup");
  assert.equal(useSheetStore.getState().view.search, "", "a stale search would hide this row");
});
