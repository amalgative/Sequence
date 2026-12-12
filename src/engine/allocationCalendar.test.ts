/**
 * `workingDayReaderFor` over the REAL demo programme.
 *
 * ⚠ Separate from `allocation.test.ts` on purpose. That file builds synthetic
 * `TaskResult`s, which is right for the arithmetic and useless here: the whole
 * question is whether the reader agrees with what the ENGINE actually emitted,
 * and a hand-written `nonWorkingDaysInSpan` would agree with itself.
 *
 * ⚠⚠ The load-bearing assertion is the weekend one. `dailyLoad` defaults to
 * every day working, and the same default charged `engine/cost.ts` 33% too much
 * before driving caught it — over-allocation would have reported a Saturday
 * conflict on a Monday-to-Friday programme.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { dailyLoad, overAllocations, workingDayReaderFor } from "./allocation";
import { scheduleSheet } from "./bridge";
import { demoSheet } from "../model/factory";
import { AssignmentSchema } from "../model/assignment";
import { ResourceSchema, type Resource } from "../model/resource";
import { newId } from "../model/ids";
import { toDayIndex } from "../model/dates";

const sheet = demoSheet();
const result = scheduleSheet(sheet)!;

/**
 * ⚠⚠ **"Rebar and formwork", NOT "Excavate" — and the first draft used Excavate.**
 * It runs Mon 5 – Fri 9 January and spans no weekend, so the working-day reader
 * and the every-day default agreed exactly and the test passed while proving
 * nothing. The guard at the bottom of the last test is what caught it. This row
 * runs Wed 14 – Wed 21 January, across a Saturday and a Sunday.
 */
const rebar = sheet.rows.find(
  (r) => r.cells[sheet.columns[0].id] === "Rebar and formwork",
)!;

const mason: Resource = ResourceSchema.parse({
  id: newId("resource"),
  name: "A. Mason",
  kind: "person",
});

test("⚠⚠ the reader marks the engine's non-working days non-working", () => {
  const isWorkingDay = workingDayReaderFor(result);
  const anyNonWorking = [...result.tasks].flatMap(
    ([, t]) => t.explanation?.nonWorkingDaysInSpan ?? [],
  );
  assert.ok(anyNonWorking.length > 0, "the demo programme spans no non-working day");
  for (const d of anyNonWorking) {
    assert.equal(isWorkingDay(toDayIndex(d)), false, `${d} was reported as a working day`);
  }
});

test("⚠ a day the engine never mentioned is working — the reader owns no calendar", () => {
  // Nothing is scheduled in 2030, so no assignment can load it. Claiming it is
  // non-working would be a statement about a calendar this reader does not have.
  assert.equal(workingDayReaderFor(result)(toDayIndex("2030-06-15")), true);
});

test("⚠⚠ two assignments on one row over-allocate, and only on working days", () => {
  // What the panel shows. Two 100% assignments of the same person to one row is
  // 200% of one full-time unit — the simplest real conflict there is.
  const assignments = {
    [String(rebar.id)]: [
      AssignmentSchema.parse({ id: newId("assignment"), resourceId: mason.id }),
      AssignmentSchema.parse({ id: newId("assignment"), resourceId: mason.id }),
    ],
  };

  const over = overAllocations(
    dailyLoad(result, assignments, [mason], { isWorkingDay: workingDayReaderFor(result) }),
  );

  assert.ok(over.length > 0, "200% on one row reported no over-allocation");
  for (const d of over) {
    assert.equal(d.allocated, 200);
    assert.equal(d.available, 100);
    assert.deepEqual(d.rowIds, [String(rebar.id)]);
    // ⚠ The conflict names the row, so the panel can print it rather than an id.
    const day = new Date(`${d.date}T00:00:00Z`).getUTCDay();
    assert.ok(day !== 0 && day !== 6, `${d.date} is a weekend`);
  }

  // ⚠ And the weekend really was excluded, rather than the row happening to
  // avoid one: without the reader the same call reports MORE days.
  const naive = overAllocations(dailyLoad(result, assignments, [mason], {}));
  assert.ok(
    naive.length > over.length,
    "the default calendar reported no extra days, so this test proves nothing",
  );
});
