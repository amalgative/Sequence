/**
 * `applyRemoteRowDelete`'s presence check — `some((r) => r.id === rowId)`.
 *
 * ⚠⚠ **THE `some(x => x.id === wanted)` INVERSION IS INVISIBLE ON THE HAPPY
 * PATH, AND THE TWO READINGS FAIL ON OPPOSITE INPUTS**, so this needs two
 * fixtures and the existing suite has neither:
 *
 * - with **more than one row**, `some(r => r.id !== rowId)` is TRUE for ANY id,
 *   **including one no row carries** — so a delete naming a row that is not
 *   here stops being a no-op. Nothing is removed, but a new sheet is built, the
 *   engine runs, the formulas run and the file is marked dirty, for every
 *   already-applied delete a room re-delivers.
 * - with **exactly one row**, it is FALSE, and a perfectly valid delete of the
 *   last row is silently refused. The fixture above cannot see that, because two
 *   rows always leave the mutant something to be true about.
 *
 * ▶▶ **The discriminating call names an id that does NOT exist**, and the second
 * fixture holds exactly ONE row. ⚠ `dirty` cannot serve as the observable —
 * `setSheet` is itself a commit, so the fixture is dirty before anything is
 * applied. **The observable is sheet identity.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createScheduleSheet } from "../model/factory";
import type { RowId } from "../model";

const A1 = "row_aaaaaaaaaaaaaaaaaaaaa1" as RowId;
const A2 = "row_aaaaaaaaaaaaaaaaaaaaa2" as RowId;
const ABSENT = "row_zzzzzzzzzzzzzzzzzzzzz9" as RowId;

function seeded(ids: RowId[]): void {
  const base = createScheduleSheet("Convergence");
  useSheetStore.getState().setSheet({
    ...base,
    rows: ids.map((id, i) => ({ id, parentId: null, order: "abcdefg"[i], cells: {} })),
  });
}

const rowIds = () => useSheetStore.getState().sheet.rows.map((r) => r.id);

test("⚠⚠ a delete naming a row this client does not have changes nothing at all", () => {
  seeded([A1, A2]);
  const before = useSheetStore.getState().sheet;

  useSheetStore.getState().applyRemoteRowDelete(ABSENT);

  assert.equal(
    useSheetStore.getState().sheet,
    before,
    "a delete for a row that is not here still replaced the sheet, the schedule and the formulas",
  );
  assert.deepEqual(rowIds(), [A1, A2]);
});

test("⚠⚠ deleting the ONLY row on the sheet really deletes it", () => {
  seeded([A1]);
  useSheetStore.getState().applyRemoteRowDelete(A1);
  assert.deepEqual(rowIds(), [], "the last row on the sheet could not be deleted");
});

test("⚠ the control — a delete naming a row that IS here removes it", () => {
  seeded([A1, A2]);
  useSheetStore.getState().applyRemoteRowDelete(A1);
  assert.deepEqual(rowIds(), [A2]);
});
