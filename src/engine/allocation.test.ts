/**
 * Per-resource daily load — §7.6's input.
 *
 * ⚠ The load-bearing assertions are the ones about what is NOT counted: a
 * summary (double-books its children), a completed row (history), and an hours
 * assignment with no `hoursPerDay` (guessing 8 would move real dates on invented
 * arithmetic).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  availableOn,
  dailyLoad,
  demandOf,
  overAllocations,
  spanOf,
  workingDayReaderFor,
} from "./allocation";
import { ResourceSchema, type Resource } from "../model/resource";
import { AssignmentSchema, type Assignment } from "../model/assignment";
import { newId } from "../model/ids";
import { toDayIndex } from "../model/dates";
import type { ScheduleResult, TaskResult } from "./schedule/types";

function task(over: Partial<TaskResult> & { id: string }): TaskResult {
  return {
    start: "2026-03-02",
    finish: "2026-03-04",
    earlyStart: "2026-03-02",
    earlyFinish: "2026-03-04",
    lateStart: "2026-03-02",
    lateFinish: "2026-03-04",
    totalFloat: 0,
    freeFloat: 0,
    critical: false,
    status: "notStarted",
    remainingDays: 3,
    percentCompleteDuration: 0,
    role: "task",
    explanation: {
      otherPredecessors: [],
      calendar: { id: "c", source: "project" },
      nonWorkingDaysInSpan: [],
    },
    ...over,
  } as TaskResult;
}

const result = (...tasks: TaskResult[]): ScheduleResult =>
  ({
    tasks: new Map(tasks.map((t) => [t.id, t])),
    cycles: [],
    projectStart: "2026-03-02",
    projectFinish: "2026-03-31",
    // ⚠ DERIVED from the strings above, never stated separately — the two
    // are one moment expressed twice, and a fixture that let them disagree
    // could assert a result the engine can never produce, and would pass.
    projectStartDay: toDayIndex("2026-03-02"),
    projectFinishDay: toDayIndex("2026-03-31"),
    openEnds: { noPredecessor: [], noSuccessor: [] },
    warnings: [],
  }) as ScheduleResult;

const mason: Resource = ResourceSchema.parse({
  id: "res_mason",
  kind: "person",
  name: "A. Mason",
});

const assign = (resourceId: string, over: Partial<Assignment> = {}): Assignment =>
  AssignmentSchema.parse({ id: newId("assignment"), resourceId, ...over });

// ── the unit problem ─────────────────────────────────────────────────────────

test("percent is taken as given; a headcount is 100 each", () => {
  assert.equal(demandOf(assign("r", { units: 50 }), mason, "2026-03-02"), 50);
  assert.equal(
    demandOf(assign("r", { units: 3, unitKind: "headcount" }), mason, "2026-03-02"),
    300,
  );
});

test("⚠⚠ hours with no hoursPerDay is INDETERMINATE, never guessed at 8", () => {
  // Guessing would move real dates on invented arithmetic. `mason` states no
  // capacity at all, which is the common case.
  assert.equal(demandOf(assign("r", { units: 4, unitKind: "hours" }), mason, "2026-03-02"), null);

  // ⚠ The control: WITH stated hours it converts, so the null above is about the
  // missing figure and not about hours being unsupported.
  const withHours = ResourceSchema.parse({
    ...mason,
    capacity: [{ from: null, hoursPerDay: 8, percent: null, count: null }],
  });
  assert.equal(demandOf(assign("r", { units: 4, unitKind: "hours" }), withHours, "2026-03-02"), 50);
});

test("⚠⚠ hoursPerDay is resolved AT THE DATE, not at the latest step", () => {
  // The bug this pins was live for one edit: the converter asked for capacity at
  // "9999-12-31", so March's hours converted at July's shift pattern. §7.1 dates
  // capacity for the same reason it dates rates.
  const shifting = ResourceSchema.parse({
    ...mason,
    capacity: [
      { from: null, hoursPerDay: 8, percent: null, count: null },
      { from: "2026-07-01", hoursPerDay: 10, percent: null, count: null },
    ],
  });
  const a = assign("r", { units: 4, unitKind: "hours" });
  assert.equal(demandOf(a, shifting, "2026-03-02"), 50, "March must use the 8-hour day");
  assert.equal(demandOf(a, shifting, "2026-08-02"), 40, "August must use the 10-hour day");
});

test("capacity: percent as given, a crew counts ×100, nothing means full-time", () => {
  assert.equal(availableOn(mason, "2026-03-02"), 100);
  const halfTime = ResourceSchema.parse({
    ...mason,
    capacity: [{ from: null, hoursPerDay: null, percent: 50, count: null }],
  });
  assert.equal(availableOn(halfTime, "2026-03-02"), 50);
  const gang = ResourceSchema.parse({
    id: "res_gang",
    kind: "crew",
    name: "Gang",
    capacity: [{ from: null, hoursPerDay: null, percent: null, count: 4 }],
  });
  assert.equal(availableOn(gang, "2026-03-02"), 400);
});

test("⚠ an UNKNOWN resource is assumed full-time, not zero", () => {
  // Zero would report every row against it as over-allocated — turning "I cannot
  // see your workspace's pool" into "your plan is broken".
  assert.equal(availableOn(null, "2026-03-02"), 100);
});

test("⚠ hoursPerDay alone does not make somebody part-time", () => {
  // It is the conversion rate for an hours assignment, not a capacity statement.
  const eight = ResourceSchema.parse({
    ...mason,
    capacity: [{ from: null, hoursPerDay: 8, percent: null, count: null }],
  });
  assert.equal(availableOn(eight, "2026-03-02"), 100);
});

// ── spans ────────────────────────────────────────────────────────────────────

test("⚠ a sub-range is CLAMPED to the row, not trusted", () => {
  // A sub-range left behind by a row that later moved would otherwise load the
  // resource on days the work is not happening.
  const a = assign("res_mason", { from: "2026-02-01", to: "2026-12-31" });
  const span = spanOf(a, "2026-03-02", "2026-03-04")!;
  assert.equal(span.from, spanOf(assign("x"), "2026-03-02", "2026-03-04")!.from);
  assert.equal(span.to, spanOf(assign("x"), "2026-03-02", "2026-03-04")!.to);
});

test("a sub-range entirely outside the row contributes nothing", () => {
  assert.equal(spanOf(assign("x", { from: "2027-01-01" }), "2026-03-02", "2026-03-04"), null);
});

// ── daily load ───────────────────────────────────────────────────────────────

test("two rows on one resource on one day add up, and over-allocate", () => {
  const loads = dailyLoad(
    result(
      task({ id: "a", start: "2026-03-02", finish: "2026-03-02" }),
      task({ id: "b", start: "2026-03-02", finish: "2026-03-02" }),
    ),
    { a: [assign("res_mason")], b: [assign("res_mason")] },
    [mason],
  );
  assert.equal(loads.length, 1, "one resource, one day");
  assert.equal(loads[0].allocated, 200);
  assert.equal(loads[0].available, 100);
  assert.deepEqual(loads[0].rowIds.sort(), ["a", "b"]);
  assert.equal(overAllocations(loads).length, 1);
});

test("⚠ one row at 100% is NOT over-allocated — the control", () => {
  // Without this, an `overAllocations` that returned everything would pass above.
  const loads = dailyLoad(
    result(task({ id: "a", start: "2026-03-02", finish: "2026-03-02" })),
    { a: [assign("res_mason")] },
    [mason],
  );
  assert.equal(loads[0].allocated, 100);
  assert.deepEqual(overAllocations(loads), []);
});

test("⚠⚠ a SUMMARY does not double-book its children", () => {
  const loads = dailyLoad(
    result(
      task({ id: "parent", role: "summary", start: "2026-03-02", finish: "2026-03-02" }),
      task({ id: "child", start: "2026-03-02", finish: "2026-03-02" }),
    ),
    { parent: [assign("res_mason")], child: [assign("res_mason")] },
    [mason],
  );
  assert.equal(loads[0].allocated, 100, "the summary's assignment was counted");
  assert.deepEqual(loads[0].rowIds, ["child"]);
});

test("⚠ a COMPLETE row carries no load — it is history", () => {
  const loads = dailyLoad(
    result(task({ id: "a", status: "complete", start: "2026-03-02", finish: "2026-03-02" })),
    { a: [assign("res_mason")] },
    [mason],
  );
  assert.deepEqual(loads, []);
});

test("non-working days carry no load", () => {
  // ⚠ The middle day is computed from `toDayIndex`, not hardcoded — the first
  // version guessed an index that matched nothing, so the predicate excluded
  // EVERY day and the test still passed against "fewer than three".
  const middle = toDayIndex("2026-03-03");
  const loads = dailyLoad(
    result(task({ id: "a", start: "2026-03-02", finish: "2026-03-04" })),
    { a: [assign("res_mason")] },
    [mason],
    { isWorkingDay: (d) => d === middle },
  );
  assert.equal(loads.length, 1, "expected exactly the one working day");
  assert.equal(loads[0].date, "2026-03-03");

  // ⚠ The control: with every day working the same span gives three, so the
  // assertion above is about the predicate and not about the span being short.
  const all = dailyLoad(
    result(task({ id: "a", start: "2026-03-02", finish: "2026-03-04" })),
    { a: [assign("res_mason")] },
    [mason],
  );
  assert.equal(all.length, 3);
});

test("⚠⚠ an indeterminate day is never reported as over-allocated", () => {
  // Even though the determinable part already exceeds capacity: the figure is a
  // floor, and §7.6 requires NAMING the over-allocation being resolved. A number
  // that might be wrong is not a reason to move somebody's dates.
  const loads = dailyLoad(
    result(
      task({ id: "a", start: "2026-03-02", finish: "2026-03-02" }),
      task({ id: "b", start: "2026-03-02", finish: "2026-03-02" }),
    ),
    {
      a: [assign("res_mason", { units: 150 })],
      b: [assign("res_mason", { units: 4, unitKind: "hours" })],
    },
    [mason],
  );
  assert.equal(loads[0].indeterminate, true);
  assert.equal(loads[0].allocated, 150, "the determinable part is still reported");
  assert.deepEqual(loads[0].rowIds.sort(), ["a", "b"], "the indeterminate row is still listed");
  assert.deepEqual(overAllocations(loads), [], "acted on a figure it admits is incomplete");
});

test("a crew of four takes four heads without complaint", () => {
  const gang = ResourceSchema.parse({
    id: "res_gang",
    kind: "crew",
    name: "Gang",
    capacity: [{ from: null, hoursPerDay: null, percent: null, count: 4 }],
  });
  const loads = dailyLoad(
    result(task({ id: "a", start: "2026-03-02", finish: "2026-03-02" })),
    { a: [assign("res_gang", { units: 4, unitKind: "headcount" })] },
    [gang],
  );
  assert.equal(loads[0].allocated, 400);
  assert.equal(loads[0].available, 400);
  assert.deepEqual(overAllocations(loads), [], "four heads in a gang of four is fine");

  // ⚠ The control: a fifth head is not.
  const over = dailyLoad(
    result(task({ id: "a", start: "2026-03-02", finish: "2026-03-02" })),
    { a: [assign("res_gang", { units: 5, unitKind: "headcount" })] },
    [gang],
  );
  assert.equal(overAllocations(over).length, 1);
});

// ── the working-day reader ───────────────────────────────────────────────────

test("⚠⚠ the reader unions EVERY task's non-working days, not the first one's", () => {
  /**
   * ⚠ **A mutation that read only the first task survived against the demo
   * programme**, because its summary row spans the whole thing and its
   * non-working days are a superset of every other row's. That made the union
   * look tested when nothing exercised it. Here the first task has none.
   */
  const clean = task({ id: "a", start: "2026-03-02", finish: "2026-03-04" });
  const spanning = task({
    id: "b",
    start: "2026-03-05",
    finish: "2026-03-10",
    explanation: {
      otherPredecessors: [],
      calendar: { id: "c", source: "project" },
      nonWorkingDaysInSpan: ["2026-03-07", "2026-03-08"],
    },
  });

  const isWorkingDay = workingDayReaderFor(result(clean, spanning));
  assert.equal(isWorkingDay(toDayIndex("2026-03-07")), false);
  assert.equal(isWorkingDay(toDayIndex("2026-03-08")), false);
  // ⚠ And the days either side stay working — the reader is not blanking a range.
  assert.equal(isWorkingDay(toDayIndex("2026-03-06")), true);
  assert.equal(isWorkingDay(toDayIndex("2026-03-09")), true);
});

/**
 * ⚠⚠ **`hoursPerDay: 0` IS A VALID CAPACITY STEP** — `CapacityStepSchema` types
 * it `z.number().nonnegative()`, so zero passes validation — and until this test
 * the guard that catches it could be relaxed from `<= 0` to `< 0` with the whole
 * suite green.
 *
 * ⛔ What the relaxed guard computes is `(units / 0) * 100` — **Infinity** — and
 * because the conversion did not fail, `indeterminate` stays FALSE. So the day
 * is reported as over-allocated by an infinite amount, `overAllocations` keeps
 * it, and **levelling acts on it**: real dates moved on a division by zero. That
 * is the precise failure the module header exists to prevent — *"a levelling
 * proposal built on an invented working day would move real dates on made-up
 * arithmetic"* — reached by a route the header did not consider, since zero is
 * not an invented number but a stated one.
 *
 * ⚠ The existing indeterminate tests all use a resource stating NO hours at all,
 * which takes the `hours === null` branch and never reaches the comparison.
 */
test("⚠⚠ a resource stating ZERO hours a day is indeterminate, not infinite", () => {
  const zeroHours = ResourceSchema.parse({
    id: newId("resource"),
    kind: "person",
    name: "Nil",
    capacity: [{ from: null, hoursPerDay: 0 }],
  });
  const eightHours = AssignmentSchema.parse({
    id: newId("assignment"),
    resourceId: zeroHours.id,
    unitKind: "hours",
    units: 8,
  });
  assert.equal(
    demandOf(eightHours, zeroHours, "2026-03-02"),
    null,
    "zero hours a day is not a working day to divide by",
  );
});

test("⚠ the control: the same assignment against a resource stating 8h resolves", () => {
  // Without this, the test above passes against a `demandOf` that returned null
  // for every hours assignment ever made.
  const eight = ResourceSchema.parse({
    id: newId("resource"),
    kind: "person",
    name: "Full",
    capacity: [{ from: null, hoursPerDay: 8 }],
  });
  const a = AssignmentSchema.parse({
    id: newId("assignment"),
    resourceId: eight.id,
    unitKind: "hours",
    units: 8,
  });
  assert.equal(demandOf(a, eight, "2026-03-02"), 100, "eight hours of an eight-hour day is 100%");
});
