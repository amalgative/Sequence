import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "../conductor/actions";
import { useSheetStore } from "./sheetStore";
import { createScheduleSheet, demoSheet } from "../model/factory";
import { placementParams } from "../state/columnDialogStore";

/**
 * The SELECTION follows the document that was opened (found driving the 0.6.4 sweep, 2026-10-06).
 *
 * `setSheet` and `replaceSheet` — the Worked example, every importer, a scenario — installed the new
 * sheet and kept the selection that pointed into the OLD one: the empty scaffolding sheet behind the
 * start screen. Nothing showed it until Insert ▸ Column… placed the new column "to the right of" that
 * dead column id, and `column.insert` refused it — "No column "col_…" on this sheet." — so a column
 * could not be added from the menu on a schedule just opened. Typing into the grid before clicking a
 * cell went nowhere for the same reason.
 */

const onSheet = () => {
  const s = useSheetStore.getState();
  return {
    row: s.selection.rowId === null || s.sheet.rows.some((r) => r.id === s.selection.rowId),
    column: s.selection.columnId === null || s.sheet.columns.some((c) => c.id === s.selection.columnId),
  };
};

test("opening the Worked example moves the selection onto ITS rows and columns", async () => {
  useSheetStore.getState().newSheet();
  const before = useSheetStore.getState().selection.columnId;
  assert.ok(before, "control: the sheet it replaces has a selected column");
  const r = await conductor.dispatch("file.openDemo", {});
  assert.equal(r.ok, true);
  assert.ok(
    !useSheetStore.getState().sheet.columns.some((c) => c.id === before),
    "control: the demo does not happen to share the old column's id",
  );
  assert.deepEqual(onSheet(), { row: true, column: true });
});

test("Insert ▸ Column… on a schedule just opened adds the column (it was refused)", async () => {
  useSheetStore.getState().newSheet();
  await conductor.dispatch("file.openDemo", {});
  const st = useSheetStore.getState();
  const count = st.sheet.columns.length;
  const r = await conductor.dispatch("column.insert", {
    name: "Status",
    type: "symbol",
    symbolSet: "ryg",
    ...placementParams({ at: "selected" }, st.selection.columnId),
  });
  const refusal = !r.ok ? r.error : (r.result as { error?: string } | null)?.error;
  assert.equal(refusal, undefined, `the insert must not be refused: ${refusal}`);
  assert.equal(useSheetStore.getState().sheet.columns.length, count + 1);
});

test("replaceSheet (an import) moves the selection onto the imported sheet", () => {
  useSheetStore.getState().newSheet();
  useSheetStore.getState().replaceSheet(demoSheet());
  assert.deepEqual(onSheet(), { row: true, column: true });
});

test("a whole-sheet edit of the SAME schedule keeps the selection where it was", () => {
  useSheetStore.getState().setSheet(demoSheet());
  const st = useSheetStore.getState();
  const row = st.sheet.rows[3]!;
  const col = st.sheet.columns[1]!;
  st.select(row.id, col.id);
  useSheetStore.getState().setSheet({ ...useSheetStore.getState().sheet, name: "Renamed" });
  const sel = useSheetStore.getState().selection;
  assert.equal(sel.rowId, row.id);
  assert.equal(sel.columnId, col.id);
});

test("a blank sheet opened over another one selects its first cell", () => {
  useSheetStore.getState().setSheet(demoSheet());
  const fresh = createScheduleSheet("Second");
  useSheetStore.getState().setSheet(fresh);
  const sel = useSheetStore.getState().selection;
  assert.equal(sel.rowId, fresh.rows[0]?.id ?? null);
  assert.equal(sel.columnId, fresh.columns[0]?.id ?? null);
});
