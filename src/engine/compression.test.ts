/**
 * §5.6's compression assistant.
 *
 * ⚠ The load-bearing assertion is the exclusion of rows WITH FLOAT. Shortening
 * one moves nothing — §4.3's float is exactly the slack before the finish reacts
 * — so listing it sends somebody to spend money on a row that is not the
 * constraint. That is the mistake the whole feature exists to prevent, and every
 * fixture here therefore contains a floating row for the test to fail on.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { compressionCandidates } from "./compression";
import { ResourceSchema, type Resource } from "../model/resource";
import { AssignmentSchema, type AssignmentsByRow } from "../model/assignment";
import { newId } from "../model/ids";
import type { RowCost } from "./cost";
import type { ScheduleResult, TaskResult } from "./schedule/types";
import { toDayIndex } from "../model/dates";

const mason: Resource = ResourceSchema.parse({
  id: "res_mason",
  kind: "person",
  name: "A. Mason",
});

function task(over: Partial<TaskResult> & { id: string }): TaskResult {
  return {
    start: "2026-03-02",
    finish: "2026-03-06",
    earlyStart: "2026-03-02",
    earlyFinish: "2026-03-06",
    lateStart: "2026-03-02",
    lateFinish: "2026-03-06",
    totalFloat: 0,
    freeFloat: 0,
    critical: true,
    status: "notStarted",
    remainingDays: 5,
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

const names: Record<string, string> = {
  long: "Rebar and formwork",
  short: "Blinding",
  floaty: "Landscaping",
  done: "Site setup",
  parent: "Substructure",
  gate: "Slab complete",
};
const nameOf = (id: string) => names[id] ?? id;

const costed = (rowId: string, total: number): [string, RowCost] => [
  rowId,
  { rowId, resource: total, fixed: 0, quantity: 0, total, indeterminate: false, priced: true },
];

// ── who is a candidate ───────────────────────────────────────────────────────

test("⚠⚠ only CRITICAL rows are candidates — float means shortening moves nothing", () => {
  const r = compressionCandidates(
    result(
      task({ id: "long", remainingDays: 10 }),
      task({ id: "floaty", critical: false, totalFloat: 12, remainingDays: 20 }),
    ),
    nameOf,
  );
  assert.deepEqual(r.candidates.map((c) => c.rowId), ["long"]);
  // ⚠ The control: the floating row is LONGER, so a ranking that ignored
  // criticality would have put it first rather than dropped it.
  assert.equal(r.candidates.length, 1, "a row with 12 days of float was offered for crashing");
});

test("summaries, completed rows and milestones are not candidates", () => {
  const r = compressionCandidates(
    result(
      task({ id: "long", remainingDays: 10 }),
      task({ id: "parent", role: "summary", remainingDays: 30 }),
      task({ id: "done", status: "complete", remainingDays: 8 }),
      // ⚠ A milestone can be critical and has no duration to shorten; proposing
      // one would be proposing nothing.
      task({ id: "gate", role: "milestone", remainingDays: 0 }),
    ),
    nameOf,
  );
  assert.deepEqual(r.candidates.map((c) => c.rowId), ["long"]);
});

test("candidates rank by duration, longest first, and reproducibly", () => {
  const r = compressionCandidates(
    result(
      task({ id: "short", remainingDays: 2 }),
      task({ id: "long", remainingDays: 10 }),
    ),
    nameOf,
  );
  assert.deepEqual(r.candidates.map((c) => c.name), ["Rebar and formwork", "Blinding"]);

  // ⚠ Ties break on row id, so two runs agree — a ranking that shuffled could
  // not be reviewed.
  const tied = compressionCandidates(
    result(task({ id: "b", remainingDays: 5 }), task({ id: "a", remainingDays: 5 })),
    nameOf,
  );
  assert.deepEqual(tied.candidates.map((c) => c.rowId), ["a", "b"]);
});

test("a cycle blocks the report with a reason, rather than an empty list", () => {
  const r = compressionCandidates(
    { ...result(task({ id: "long" })), cycles: [{ path: [] }] } as ScheduleResult,
    nameOf,
  );
  assert.match(r.blocked ?? "", /cycle/i);
  assert.deepEqual(r.candidates, []);
});

// ── what each candidate carries ──────────────────────────────────────────────

test("§5.6's four facts: duration, float, resources and cost", () => {
  const assignments: AssignmentsByRow = {
    long: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: mason.id })],
  };
  const r = compressionCandidates(
    result(task({ id: "long", remainingDays: 10 })),
    nameOf,
    assignments,
    [mason],
    new Map([costed("long", 3000)]),
  );
  const c = r.candidates[0];
  assert.equal(c.durationDays, 10);
  assert.equal(c.totalFloat, 0);
  assert.deepEqual(c.resources, ["A. Mason"]);
  assert.equal(c.cost, 3000);
  assert.equal(c.dailyCost, 300);
});

test("⚠ a resource this workspace cannot see is NAMED as unknown, not dropped", () => {
  // The pool is workspace-level and a sheet travels — `resolveAssignments`'
  // reasoning. A candidate listing no resources when it has one is misleading.
  const r = compressionCandidates(
    result(task({ id: "long" })),
    nameOf,
    { long: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: "res_elsewhere" })] },
    [],
  );
  assert.deepEqual(r.candidates[0].resources, ["Unknown resource"]);
});

test("⚠ an UNCOSTED row reports null cost and null daily rate, not zero", () => {
  const r = compressionCandidates(result(task({ id: "long", remainingDays: 10 })), nameOf);
  assert.equal(r.candidates[0].cost, null);
  assert.equal(r.candidates[0].dailyCost, null);
});

test("⚠ a zero-day row does not report an infinite daily cost", () => {
  // Dividing by zero gives Infinity, which renders as "infinitely expensive to
  // touch" — the opposite of the truth.
  const r = compressionCandidates(
    result(task({ id: "long", remainingDays: 0 })),
    nameOf,
    {},
    [],
    new Map([costed("long", 500)]),
  );
  assert.equal(r.candidates[0].dailyCost, null);
});

// ── the gap §5.6 names and does not define ───────────────────────────────────

test("⚠⚠ COST TO CRASH is null on every row, with the reason attached", () => {
  // §5.6 names it and defines no crash model; §7.4's duration triangle — which
  // decides what adding resource does to a duration — is unbuilt. Inventing a
  // figure would put a made-up number in front of somebody choosing what to
  // compress, which is the one place it does real damage.
  const r = compressionCandidates(
    result(task({ id: "long", remainingDays: 10 })),
    nameOf,
    {},
    [],
    new Map([costed("long", 3000)]),
  );
  assert.equal(r.candidates[0].costToCrash, null);
  // ⚠⚠ Was `/§7\.4/`. See panelActions.test.ts — a section number a planner
  // cannot open is not what makes this caveat useful; naming the missing model is.
  assert.match(r.costToCrashNote, /crash model/i);
  assert.ok(r.costToCrashNote.length > 60, "the gap is asserted without being explained");

  // ⚠ The control: the DAILY cost is present, so the null above is about the
  // crash model specifically and not about cost being unavailable.
  assert.equal(r.candidates[0].dailyCost, 300);
});
