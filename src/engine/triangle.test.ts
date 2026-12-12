/**
 * §7.4's duration triangle.
 *
 * ⚠ The tests that matter most are the ones asserting a duration does NOT move:
 * two of §7.4's three modes hold the duration on a units change, and every row
 * written before this landed reads as the default. A triangle that moved dates
 * in Fixed Duration would re-plan every resourced programme on open — the exact
 * defect §7.4 cites the established desktop scheduler for.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  closeTriangle,
  DEFAULT_DURATION_TYPE,
  drivingUnits,
  durationAfterUnitsChange,
  toDurationType,
  workDays,
} from "./triangle";
import { DURATION_TYPES, type DurationType } from "../model/duration";
import { AssignmentSchema, type Assignment } from "../model/assignment";
import { ResourceSchema, type Resource } from "../model/resource";
import { newId } from "../model/ids";

const assignment = (over: Partial<Assignment> = {}): Assignment =>
  AssignmentSchema.parse({ id: newId("assignment"), resourceId: "res_a", ...over });

const person = (over: Record<string, unknown> = {}): Resource =>
  ResourceSchema.parse({ id: newId("resource"), kind: "person", name: "A", ...over });

const resolves = (r: Resource | null) => () => r;

const retarget = (
  type: DurationType,
  durationDays: number,
  unitsBefore: number | null,
  unitsAfter: number | null,
) => durationAfterUnitsChange({ type, durationDays, unitsBefore, unitsAfter });

// ── the default ──────────────────────────────────────────────────────────────

test("⚠⚠ the default is Fixed Duration — §7.4 names the opposite a known confusion", () => {
  assert.equal(DEFAULT_DURATION_TYPE, "fixedDuration");
});

test("⚠ an empty or unknown cell reads as the default, so old rows do not move", () => {
  assert.equal(toDurationType(""), "fixedDuration");
  assert.equal(toDurationType(undefined), "fixedDuration");
  assert.equal(toDurationType("Fixed Work"), "fixedDuration", "the LABEL is not the value");
  assert.equal(toDurationType("fixedWork"), "fixedWork");
});

// ── what holds ───────────────────────────────────────────────────────────────

test("⚠⚠ Fixed Duration does not move a duration when units change", () => {
  // ⚠ But it DOES record the work — §7.4: "Fixed Duration — Duration holds.
  // Changing units changes work." This returned a bare null once, which left the
  // Work column stale on every row that was not Fixed Work.
  assert.deepEqual(retarget("fixedDuration", 10, 1, 2), { durationDays: null, workDays: 20 });
});

test("⚠⚠ Fixed Units does not move a duration when units change", () => {
  // The held quantity is the one that was just edited, so duration still holds
  // and it is work that recomputes — §7.4's second row.
  assert.deepEqual(retarget("fixedUnits", 10, 1, 2), { durationDays: null, workDays: 20 });
});

test("⚠⚠ Fixed Work SHORTENS — §7.4's 'adding resources shortens duration'", () => {
  const r = retarget("fixedWork", 10, 1, 2);
  assert.deepEqual(r, { durationDays: 5, workDays: 10 });
});

test("Fixed Work lengthens when resource is removed", () => {
  const r = retarget("fixedWork", 5, 2, 1);
  assert.deepEqual(r, { durationDays: 10, workDays: 10 });
});

test("work is duration × units", () => {
  assert.equal(workDays(10, 2), 20);
  assert.equal(workDays(0, 3), 0);
});

// ── the refusals, each for its own reason ────────────────────────────────────

test("⚠ no duration change when the recomputation lands on the same day", () => {
  // ⚠ `durationDays: null` rather than a whole null result — the work is still
  // recorded, which is what makes the round trip exact.
  assert.deepEqual(retarget("fixedWork", 10, 2, 2), { durationDays: null, workDays: 20 });
});

test("⚠⚠ resourcing a previously unresourced row does NOT collapse it", () => {
  // unitsBefore 0 means there is no PRIOR work to hold, so the first assignment
  // establishes work at the authored duration and moves nothing: a 10-day wall
  // somebody has just put a gang on is still a ten-day wall.
  assert.deepEqual(retarget("fixedWork", 10, 0, 3), { durationDays: null, workDays: 30 });
});

test("⚠⚠ stored work is HELD, so an odd duration round-trips exactly", () => {
  // The compounding bug driving found. Re-deriving work from the rounded 3d
  // reads it as 6 and gives 6d back; holding 5 gives 5d.
  const shortened = durationAfterUnitsChange({
    type: "fixedWork",
    durationDays: 5,
    unitsBefore: 1,
    unitsAfter: 2,
    storedWork: 5,
  });
  assert.deepEqual(shortened, { durationDays: 3, workDays: 5 });

  const back = durationAfterUnitsChange({
    type: "fixedWork",
    durationDays: 3,
    unitsBefore: 2,
    unitsAfter: 1,
    storedWork: 5,
  });
  assert.deepEqual(back, { durationDays: 5, workDays: 5 }, "re-derivation would give 6d");
});

test("⚠⚠ stored work is IGNORED once it no longer describes the row", () => {
  // A duration edited by hand, by levelling or by a fragnet must not be undone
  // by the next assignment restoring a duration from a stale work figure.
  const r = durationAfterUnitsChange({
    type: "fixedWork",
    durationDays: 20,
    unitsBefore: 1,
    unitsAfter: 2,
    storedWork: 5,
  });
  assert.deepEqual(r, { durationDays: 10, workDays: 20 }, "the stale work of 5 was trusted");
});

test("⚠⚠ removing the LAST driving resource does not stretch to infinity", () => {
  // 10 × 1 / 0 is Infinity. The last duration stands until somebody resources it.
  assert.equal(retarget("fixedWork", 10, 1, 0), null);
});

test("⚠ an indeterminate unit count moves nothing, on either side", () => {
  assert.equal(retarget("fixedWork", 10, null, 2), null);
  assert.equal(retarget("fixedWork", 10, 1, null), null);
});

test("⚠⚠ adding people NEVER turns a task into a milestone", () => {
  // 1 × 1 / 4 = 0.25, which Math.round takes to 0 — and a zero-duration row is a
  // milestone. That would delete the work while looking like an improvement.
  // ⚠ The floor lands on the duration it already had, so the duration does not
  // move — while the work is still recorded.
  assert.deepEqual(retarget("fixedWork", 1, 1, 4), { durationDays: null, workDays: 1 });
  // A longer row floors at 1 rather than vanishing, and that IS a change.
  assert.deepEqual(retarget("fixedWork", 2, 1, 100), { durationDays: 1, workDays: 2 });
});

test("⚠ a milestone stays a milestone", () => {
  assert.equal(retarget("fixedWork", 0, 1, 2), null);
});

test("durations stay whole days", () => {
  // 10 × 1 / 3 = 3.33 → 3, not 3.3333333333333335.
  assert.equal(retarget("fixedWork", 10, 1, 3)?.durationDays, 3);
});

// ── driving units ────────────────────────────────────────────────────────────

test("percent units are a fraction of one full-time unit", () => {
  const units = drivingUnits([assignment({ units: 50, unitKind: "percent" })], resolves(person()), "2026-01-05");
  assert.equal(units, 0.5);
});

test("headcount units count as whole people", () => {
  const units = drivingUnits(
    [assignment({ units: 3, unitKind: "headcount" })],
    resolves(person()),
    "2026-01-05",
  );
  assert.equal(units, 3);
});

test("⚠⚠ a NON-DRIVING assignment does not shorten anything", () => {
  // §7.3: it "contributes cost and workload but never influences duration".
  // Counting the inspector would shorten the row for adding an inspector.
  const units = drivingUnits(
    [
      assignment({ units: 100, unitKind: "percent" }),
      assignment({ units: 100, unitKind: "percent", driving: false }),
    ],
    resolves(person()),
    "2026-01-05",
  );
  assert.equal(units, 1);
});

test("⚠ an hours assignment against a resource stating no hours is INDETERMINATE", () => {
  // Not a floor: a duration computed from a partial count is a confident wrong
  // date, which is worse than declining to move the row.
  const units = drivingUnits(
    [assignment({ units: 4, unitKind: "hours" })],
    resolves(person()),
    "2026-01-05",
  );
  assert.equal(units, null);
});

test("⚠ an hours assignment resolves once the resource states hours per day", () => {
  const r = person({ capacity: [{ from: null, hoursPerDay: 8, percent: null, count: null }] });
  const units = drivingUnits([assignment({ units: 4, unitKind: "hours" })], resolves(r), "2026-01-05");
  assert.equal(units, 0.5);
});

test("⚠ hours convert at the capacity in force on THAT date, not the latest", () => {
  // §7.1's non-retroactive rule, one layer down — `demandOf`'s own header.
  const r = person({
    capacity: [
      { from: null, hoursPerDay: 8, percent: null, count: null },
      { from: "2026-07-01", hoursPerDay: 4, percent: null, count: null },
    ],
  });
  const a = [assignment({ units: 4, unitKind: "hours" })];
  assert.equal(drivingUnits(a, resolves(r), "2026-05-01"), 0.5);
  assert.equal(drivingUnits(a, resolves(r), "2026-07-15"), 1);
});

test("no assignments is zero units, not indeterminate", () => {
  assert.equal(drivingUnits([], resolves(null), "2026-01-05"), 0);
});

test("⚠ an UNKNOWN resource is not indeterminate for percent units", () => {
  // A sheet from another workspace still states 100% of somebody.
  const units = drivingUnits(
    [assignment({ units: 100, unitKind: "percent" })],
    resolves(null),
    "2026-01-05",
  );
  assert.equal(units, 1);
});

// ── the other two edges: a CELL edit ─────────────────────────────────────────

const close = (
  type: DurationType,
  edited: "duration" | "work",
  durationDays: number,
  units: number | null,
  editedWork?: number | null,
) => closeTriangle({ type, edited, durationDays, editedWork, units });

test("⚠⚠ editing DURATION re-derives work in every mode", () => {
  // §7.4: "Fixed Units — Units hold. Changing duration changes work."
  for (const type of DURATION_TYPES) {
    assert.deepEqual(
      close(type, "duration", 10, 2),
      { durationDays: null, workDays: 20 },
      `${type} did not re-derive work from an edited duration`,
    );
  }
});

test("⚠⚠ on Fixed Work a hand-edited DURATION wins — assignments are not rescaled", () => {
  // Holding the work would mean rescaling assignments, and §7.4 does not say
  // WHICH one. A row with a gang and an inspector has no obvious answer, so the
  // edit wins rather than the spec being answered by accident.
  assert.deepEqual(close("fixedWork", "duration", 20, 1), { durationDays: null, workDays: 20 });
});

test("⚠⚠ editing WORK on a Fixed Work row moves the duration", () => {
  // The held quantity, so the duration follows — the gesture that makes the
  // column worth authoring.
  assert.deepEqual(close("fixedWork", "work", 10, 2, 40), { durationDays: 20, workDays: 40 });
});

test("⚠⚠ editing WORK on the other two modes RESTORES it, never accepts it", () => {
  // Work is determined by the other two there, so an edit is not an
  // instruction. Leaving the typed figure would put a number on screen that
  // contradicts the row it describes.
  for (const type of ["fixedDuration", "fixedUnits"] as const) {
    assert.deepEqual(
      close(type, "work", 10, 2, 999),
      { durationDays: null, workDays: 20 },
      `${type} accepted an authored work figure`,
    );
  }
});

test("⚠ a work edit that lands on the same duration does not move it", () => {
  assert.deepEqual(close("fixedWork", "work", 10, 2, 20), { durationDays: null, workDays: 20 });
});

test("⚠ closing refuses on an unresourced row — 0 units has no triangle", () => {
  // `w / 0` is Infinity and `d × 0` is 0; the row keeps what it has.
  assert.equal(close("fixedWork", "work", 10, 0, 40), null);
  assert.equal(close("fixedDuration", "duration", 10, 0), null);
});

test("⚠ closing refuses on indeterminate units and on a milestone", () => {
  assert.equal(close("fixedWork", "duration", 10, null), null);
  assert.equal(close("fixedWork", "duration", 0, 2), null);
});

test("⚠ a work edit of zero or nonsense is refused rather than collapsing the row", () => {
  assert.equal(close("fixedWork", "work", 10, 2, 0), null);
  assert.equal(close("fixedWork", "work", 10, 2, null), null);
});

test("⚠⚠ a work edit NEVER turns a task into a milestone", () => {
  // 1 person-day over 4 units rounds to 0 — the floor is what stops it.
  assert.deepEqual(close("fixedWork", "work", 10, 4, 1), { durationDays: 1, workDays: 1 });
});

/**
 * ⚠⚠ **`if (unitsAfter <= 0) return null;` APPEARS TWICE AND ONLY ONE WAS
 * TESTED.** *"Removing the LAST driving resource does not stretch to infinity"*
 * covers the **Fixed Work** copy; the copy guarding the Fixed Duration and Fixed
 * Units branch had nothing on it, and relaxing it to `< 0` left the suite green.
 *
 * ⛔ What the relaxed guard writes is `workDays(durationDays, 0)` — **0** — so
 * unassigning the last resource from a Fixed Duration row WIPES the recorded
 * work to zero while the duration correctly stays put. The Work column then
 * reads 0 on a row that still has ten days of it. **One of a pair tested is a
 * pair not tested** — the fourth time this record has caught that shape.
 */
test("⚠⚠ removing the last resource never writes ZERO work — in ANY mode", () => {
  for (const type of DURATION_TYPES) {
    assert.equal(
      durationAfterUnitsChange({ type, durationDays: 10, unitsBefore: 1, unitsAfter: 0 }),
      null,
      `${type} wrote something when the last driving resource was removed`,
    );
  }
});

/**
 * ⚠⚠ **A STORED WORK OF ZERO, ON A ONE-DAY ROW — the only shape that can tell
 * `storedWork > 0` from `>= 0` apart.** `stillDescribes(0, units, duration)` is
 * `Math.max(1, Math.round(0 / units)) === duration`, which is `1 === duration`:
 * on any row longer than a day the stale-work check rejects the zero anyway and
 * both readings agree. **At exactly one day they part.**
 *
 * ⛔ And they part in both directions at once: the mutant holds 0 as the work,
 * so it computes `Math.max(1, Math.round(0 / unitsAfter))` = 1, decides the
 * duration has not changed, and returns `{ durationDays: null, workDays: 0 }`.
 * The row **neither lengthens when a resource is removed nor keeps its work**.
 */
test("⚠⚠ a stored work of ZERO is not work — a one-day Fixed Work row still lengthens", () => {
  const r = durationAfterUnitsChange({
    type: "fixedWork",
    durationDays: 1,
    unitsBefore: 2,
    unitsAfter: 1,
    storedWork: 0,
  });
  assert.deepEqual(
    r,
    { durationDays: 2, workDays: 2 },
    "zero was held as the row's work, so it neither lengthened nor kept its work",
  );
});

test("⚠ the control: a stored work that DOES describe the row is still honoured", () => {
  // The test above must not pass by making `storedWork` ignored altogether.
  // 5 person-days on a 5d row at 1 unit describes it exactly, and is held.
  const r = durationAfterUnitsChange({
    type: "fixedWork",
    durationDays: 5,
    unitsBefore: 1,
    unitsAfter: 2,
    storedWork: 5,
  });
  assert.deepEqual(r, { durationDays: 3, workDays: 5 }, "the stored figure was not held");
});
