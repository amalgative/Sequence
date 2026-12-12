/**
 * §7.3's assignment EDIT — `updateAssignment`, term by term.
 *
 * ⚠⚠ **Neither `updateAssignment` nor `setAssignmentRange` had a test.** They are
 * reached from `resource.updateAssignment` and `resource.setAssignmentRange`;
 * `state/permissionsStore.ts` has an unrelated method of the same name, which is
 * why a grep for one looks covered.
 *
 * ⚠⚠ **THE NO-OP GUARD IS A CONJUNCTION OVER FOUR IDENTITIES, AND IT NEEDS A
 * FIXTURE PER TERM.**
 *
 *     next.units === a.units && next.unitKind === a.unitKind &&
 *     next.rateName === a.rateName && next.driving === a.driving
 *
 * Invert ONE term and the conjunction reads the same for every patch that
 * changes some OTHER field — the earlier terms already short-circuit it false.
 * It only diverges for a patch that changes **that term and nothing else**:
 * there the mutant finds all four "equal", returns the assignment untouched, and
 * **the edit is silently dropped**. ▶▶ A single test patching several fields at
 * once proves exactly one of the four.
 *
 * ⚠ The units term dies to any changing patch, which is why it was already
 * covered and `unitKind` and `rateName` were not. **The covered term is the one
 * that tells you the fixture is too coarse, not that the guard is safe.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createScheduleSheet, createRow } from "../model/factory";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import type { RowId } from "../model";

const assignmentsOf = (id: RowId) => useSheetStore.getState().sheet.assignments[id] ?? [];

/**
 * One row carrying one assignment with every field explicitly set.
 *
 * ⚠ Explicit, not defaulted: a patch that "changes" a field to the value the
 * schema would have defaulted it to is not a change, and a fixture built on
 * defaults cannot tell the two apart.
 */
function seeded(): { rowId: RowId; assignmentId: string } {
  const base = createScheduleSheet("Programme");
  useSheetStore.getState().setSheet({ ...base, rows: [createRow({})] });
  const rowId = useSheetStore.getState().sheet.rows[0].id;
  const assignment = AssignmentSchema.parse({
    id: newId("assignment"),
    resourceId: "res_x",
    units: 100,
    unitKind: "percent",
    rateName: "standard",
    driving: true,
    from: null,
    to: null,
  });
  useSheetStore.getState().assign(rowId, assignment);
  return { rowId, assignmentId: assignment.id };
}

test("⚠⚠ a patch that changes ONLY the unit KIND lands", () => {
  const { rowId, assignmentId } = seeded();
  useSheetStore.getState().updateAssignment(rowId, assignmentId, { unitKind: "headcount" });
  assert.equal(assignmentsOf(rowId)[0].unitKind, "headcount", "a unitKind-only edit was dropped as a no-op");
  assert.equal(assignmentsOf(rowId)[0].units, 100, "the edit carried a field it was not given");
});

test("⚠⚠ a patch that changes ONLY the rate NAME lands", () => {
  const { rowId, assignmentId } = seeded();
  useSheetStore.getState().updateAssignment(rowId, assignmentId, { rateName: "overtime" });
  assert.equal(assignmentsOf(rowId)[0].rateName, "overtime", "a rateName-only edit was dropped as a no-op");
});

test("⚠ a patch that changes ONLY `driving` lands", () => {
  const { rowId, assignmentId } = seeded();
  useSheetStore.getState().updateAssignment(rowId, assignmentId, { driving: false });
  assert.equal(assignmentsOf(rowId)[0].driving, false, "a driving-only edit was dropped as a no-op");
});

test("⚠ a patch that changes ONLY the units lands", () => {
  const { rowId, assignmentId } = seeded();
  useSheetStore.getState().updateAssignment(rowId, assignmentId, { units: 50 });
  assert.equal(assignmentsOf(rowId)[0].units, 50, "a units-only edit was dropped as a no-op");
});

test("⚠⚠ a patch that changes NOTHING stays off the undo stack", () => {
  /**
   * The guard's own purpose, and the other direction of every case above. ⚠ The
   * assertion is on the undo stack rather than on the values, which are equal
   * either way — a no-op that commits is invisible in the data and obvious the
   * next time somebody presses undo.
   */
  const { rowId, assignmentId } = seeded();
  const before = useSheetStore.getState().past.length;
  const sheetBefore = useSheetStore.getState().sheet;

  useSheetStore.getState().updateAssignment(rowId, assignmentId, {
    units: 100,
    unitKind: "percent",
    rateName: "standard",
    driving: true,
  });

  assert.equal(useSheetStore.getState().past.length, before, "an edit that changed nothing landed an undo step");
  assert.equal(useSheetStore.getState().sheet, sheetBefore, "an edit that changed nothing replaced the sheet");
});

test("⚠ a patch aimed at an assignment this row does not carry changes nothing", () => {
  const { rowId } = seeded();
  const sheetBefore = useSheetStore.getState().sheet;
  useSheetStore.getState().updateAssignment(rowId, newId("assignment"), { units: 7 });
  assert.equal(useSheetStore.getState().sheet, sheetBefore, "an unknown assignment id still wrote");
});
