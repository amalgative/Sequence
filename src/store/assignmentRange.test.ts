/**
 * §7.3's date sub-range — `setAssignmentRange`, which had no test at all.
 *
 * ⚠⚠ **ONE LINE CARRIES FOUR MUTABLE OPERATORS AND ALL FOUR SURVIVED**:
 *
 *     if (a.id !== assignmentId || (a.from === from && a.to === to)) return a;
 *
 * It answers two questions at once — *is this the assignment named*, and *does it
 * already have this range* — and each of the four readings goes wrong on a
 * DIFFERENT input:
 *
 * | mutant | the input that sees it |
 * |---|---|
 * | `a.id === assignmentId` | a row carrying a SECOND assignment: the target is skipped and the bystander is re-dated |
 * | `a.from !== from` | a range that moves only the **start** — the edit is dropped |
 * | `a.to !== to` | a range that moves only the **end** — the edit is dropped |
 * | `&&` → `\|\|` | either one-ended move — the edit is dropped |
 *
 * ⚠⚠ **And a range set to what it already is must land NO undo step.** Two of the
 * four turn that no-op into a commit, and no assertion about the dates can see
 * it: the values are right either way. **The observable is the undo stack.**
 *
 * ▶▶ So a single test that moves both ends of the only assignment on the row —
 * the obvious one to write — proves none of the four.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createScheduleSheet, createRow } from "../model/factory";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import type { RowId } from "../model";

const at = (rowId: RowId, id: string) =>
  (useSheetStore.getState().sheet.assignments[rowId] ?? []).find((a) => a.id === id)!;

/**
 * One row carrying TWO assignments, both with a stated range.
 *
 * ⚠ The second is not decoration: with one assignment on the row, a reading that
 * dates every assignment BUT the one named has nothing to date, and looks
 * identical to one that dates the right one.
 */
function seeded(): { rowId: RowId; target: string; bystander: string } {
  const base = createScheduleSheet("Programme");
  useSheetStore.getState().setSheet({ ...base, rows: [createRow({})] });
  const rowId = useSheetStore.getState().sheet.rows[0].id;
  const mk = (resourceId: string) =>
    AssignmentSchema.parse({
      id: newId("assignment"),
      resourceId,
      units: 100,
      from: "2026-03-01",
      to: "2026-03-31",
    });
  const target = mk("res_a");
  const bystander = mk("res_b");
  useSheetStore.getState().assign(rowId, target);
  useSheetStore.getState().assign(rowId, bystander);
  return { rowId, target: target.id, bystander: bystander.id };
}

test("⚠⚠ a range that moves only the START lands", () => {
  const { rowId, target } = seeded();
  useSheetStore.getState().setAssignmentRange(rowId, target, "2026-03-10", "2026-03-31");
  assert.equal(at(rowId, target).from, "2026-03-10", "a start-only move was dropped");
  assert.equal(at(rowId, target).to, "2026-03-31", "the end moved as well");
});

test("⚠⚠ a range that moves only the END lands", () => {
  const { rowId, target } = seeded();
  useSheetStore.getState().setAssignmentRange(rowId, target, "2026-03-01", "2026-04-15");
  assert.equal(at(rowId, target).to, "2026-04-15", "an end-only move was dropped");
  assert.equal(at(rowId, target).from, "2026-03-01", "the start moved as well");
});

test("⚠⚠ it dates the assignment NAMED and leaves the other one alone", () => {
  const { rowId, target, bystander } = seeded();
  useSheetStore.getState().setAssignmentRange(rowId, target, "2026-05-01", "2026-05-31");

  assert.equal(at(rowId, target).from, "2026-05-01", "the named assignment was not dated");
  assert.equal(at(rowId, bystander).from, "2026-03-01", "the OTHER assignment was re-dated");
  assert.equal(at(rowId, bystander).to, "2026-03-31", "the OTHER assignment was re-dated");
});

test("⚠⚠ setting the range it already has lands no undo step", () => {
  const { rowId, target } = seeded();
  const before = useSheetStore.getState().past.length;
  const sheetBefore = useSheetStore.getState().sheet;

  useSheetStore.getState().setAssignmentRange(rowId, target, "2026-03-01", "2026-03-31");

  assert.equal(useSheetStore.getState().past.length, before, "re-stating a range landed an undo step");
  assert.equal(useSheetStore.getState().sheet, sheetBefore, "re-stating a range replaced the sheet");
});

test("⚠ clearing both ends returns the assignment to the row's own dates", () => {
  const { rowId, target } = seeded();
  useSheetStore.getState().setAssignmentRange(rowId, target, null, null);
  assert.equal(at(rowId, target).from, null);
  assert.equal(at(rowId, target).to, null);
});
