/**
 * `placeRemoteRow` AT ITS EDGES — the row at index 0, and the op that changes
 * nothing.
 *
 * ⚠⚠ **`sheetStore.test.ts` already drives `applyRemoteRow`, and every one of
 * its fixtures re-places the row at index 1.** `placeRemoteRow` finds the row
 * with `findIndex` and then asks `at >= 0` twice; at every index but ZERO,
 * `at > 0` answers the same, so the whole existing suite reads identically under
 * the mutant. **A guard whose boundary is 0 needs a fixture AT 0**, and an
 * `indexOf`-style search is the shape that most often hides one.
 *
 * ⚠ The two `at >= 0` sites fail DIFFERENTLY and both are asserted here rather
 * than being taken as one fact:
 *   - the first decides whether the row is REBUILT (`existing`), so `at > 0`
 *     mints a fresh row and **the cells are lost**;
 *   - the second decides whether the row is REMOVED before being re-inserted, so
 *     `at > 0` leaves it in place and **the row is duplicated**.
 * A length assertion alone would miss the first; a cell assertion alone would
 * miss the second.
 *
 * ⚠⚠ **And a redundant op must return the SAME array.** `placeRemoteRow`'s own
 * docblock promises it — *"Returns the SAME array when nothing changed, so a
 * caller can tell a no-op from a write without comparing contents"* — and
 * `applyRemoteRow`/`applyRemoteRows` read exactly that with `rows === sheet.rows`
 * before calling `set`. Inverting either half of the no-op guard makes an echoed
 * op a WRITE: a new sheet object, a fresh engine pass and a fresh formula pass,
 * for every duplicate a room ever delivers. ⛔ `dirty` cannot see it — `setSheet`
 * is a commit, so the fixture is already dirty. **The observable is identity.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createScheduleSheet } from "../model/factory";
import type { ColumnId, RowId } from "../model";

const A1 = "row_aaaaaaaaaaaaaaaaaaaaa1" as RowId;
const A2 = "row_aaaaaaaaaaaaaaaaaaaaa2" as RowId;

/**
 * Two top-level rows, keyed `n` and `t`, with the FIRST one carrying a value.
 *
 * ⚠ The cell is the point: an empty row survives being rebuilt from scratch
 * indistinguishably from one that was moved.
 */
function seeded(): ColumnId {
  const base = createScheduleSheet("Convergence");
  const nameCol = base.columns[0].id;
  useSheetStore.getState().setSheet({
    ...base,
    rows: [
      { id: A1, parentId: null, order: "n", cells: { [nameCol]: "Excavate" } },
      { id: A2, parentId: null, order: "t", cells: {} },
    ],
  });
  return nameCol;
}

const rows = () => useSheetStore.getState().sheet.rows;

test("⚠⚠ a remote op on the row at INDEX 0 moves it — it neither duplicates nor empties it", () => {
  const nameCol = seeded();
  assert.equal(rows()[0].id, A1, "the fixture does not put the subject at index 0");

  // `z` sorts after `t`, so the row really does move — a no-op would prove nothing.
  useSheetStore.getState().applyRemoteRow({ rowId: A1, parentId: null, order: "z" });

  assert.equal(rows().length, 2, "the first row was duplicated rather than moved");
  assert.equal(new Set(rows().map((r) => r.id)).size, 2, "two rows now share an id");
  assert.equal(
    rows().find((r) => r.id === A1)!.cells[nameCol],
    "Excavate",
    "the row was minted afresh rather than moved — its cells were lost",
  );
  assert.deepEqual(rows().map((r) => r.id), [A2, A1], "the new key did not decide the order");
});

test("⚠⚠ an op that changes NOTHING returns the same sheet — an echo is not an edit", () => {
  seeded();
  const before = useSheetStore.getState().sheet;

  // A2 already sits at `t` under no parent. This op asserts what is already true.
  useSheetStore.getState().applyRemoteRow({ rowId: A2, parentId: null, order: "t" });

  assert.equal(
    useSheetStore.getState().sheet,
    before,
    "an op that changed nothing still replaced the sheet, and with it the engine and formula passes",
  );
});

test("⚠ the control — an op that changes ONE of the two DOES write", () => {
  /**
   * ⚠ Without this the test above passes for a `placeRemoteRow` that never
   * writes at all. Both halves of the guard are exercised: a differing `order`
   * with the same parent, and a differing parent with the same order.
   */
  seeded();
  const start = useSheetStore.getState().sheet;
  useSheetStore.getState().applyRemoteRow({ rowId: A2, parentId: null, order: "z" });
  assert.notEqual(useSheetStore.getState().sheet, start, "a re-ordering op wrote nothing");

  const mid = useSheetStore.getState().sheet;
  useSheetStore.getState().applyRemoteRow({ rowId: A2, parentId: A1, order: "z" });
  assert.notEqual(useSheetStore.getState().sheet, mid, "a re-parenting op wrote nothing");
  assert.equal(rows().find((r) => r.id === A2)!.parentId, A1);
});
