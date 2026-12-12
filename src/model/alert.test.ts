/**
 * §5.3's seven alerts.
 *
 * ⚠ The load-bearing assertions are the ones about what does NOT fire: a summary
 * (its float is its children's), a non-driving predecessor (it pushed nothing),
 * and — the one that matters most — a condition that is still true since the last
 * evaluation. Firing on state would re-alert on every recalculation, and a
 * recalculation happens on every edit.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_THRESHOLDS,
  alertKey,
  evaluateAlerts,
  firedSince,
  type Alert,
} from "./alert";
import { captureBaseline } from "./baseline";
import type { ScheduleResult, TaskResult } from "../engine/schedule/types";
import { toDayIndex } from "./dates";

const DATA_DATE = "2026-04-10";

function task(over: Partial<TaskResult> & { id: string }): TaskResult {
  const start = over.start ?? "2026-04-01";
  const finish = over.finish ?? "2026-04-30";
  return {
    start,
    finish,
    /**
     * ⚠⚠ DERIVED, and the `as TaskResult` below is GONE — the THIRD cast today
     * hiding a missing field. It let this fixture ship a TaskResult with no
     * `startDay`, so `tsc` was satisfied and seven alert tests then did
     * arithmetic on `undefined`. **A cast on a fixture hides exactly the field
     * a new one is most likely to miss.**
     */
    startDay: toDayIndex(start),
    finishDay: toDayIndex(finish),
    earlyStart: "2026-04-01",
    earlyFinish: "2026-04-30",
    lateStart: "2026-04-01",
    lateFinish: "2026-04-30",
    totalFloat: 20,
    freeFloat: 20,
    critical: false,
    status: "notStarted",
    remainingDays: 10,
    percentCompleteDuration: 0,
    role: "task",
    explanation: { otherPredecessors: [], calendar: { id: "c", source: "project" }, nonWorkingDaysInSpan: [] },
    ...over,
  };
}

function result(...tasks: TaskResult[]): ScheduleResult {
  // ⚠ The four project-level fields are here because `ScheduleResult` requires
  // them, not because any rule reads one — `rowModel.test.ts` records the same
  // about its Gantt fields. A cast would hide a field a rule later needs.
  return {
    tasks: new Map(tasks.map((t) => [t.id, t])),
    cycles: [],
    projectStart: "2026-04-01",
    projectFinish: "2026-04-30",
    // ⚠ DERIVED from the strings above, never stated separately — the two
    // are one moment expressed twice, and a fixture that let them disagree
    // could assert a result the engine can never produce, and would pass.
    projectStartDay: toDayIndex("2026-04-01"),
    projectFinishDay: toDayIndex("2026-04-30"),
    openEnds: { noPredecessor: [], noSuccessor: [] },
    warnings: [],
  } as ScheduleResult;
}

const rules = (as: Alert[]) => as.map((a) => a.rule).sort();

// ── the state rules ───────────────────────────────────────────────────────────

test("a row past its finish and not complete is overdue, and the cause says by how much", () => {
  const as = evaluateAlerts({
    result: result(task({ id: "r", finish: "2026-04-05", status: "inProgress" })),
    dataDate: DATA_DATE,
  });
  const overdue = as.find((a) => a.rule === "overdue");
  assert.ok(overdue);
  assert.match(overdue.cause, /5 days past its finish/);
});

test("⚠ a COMPLETE row past its finish is not overdue — it is done", () => {
  const as = evaluateAlerts({
    result: result(task({ id: "r", finish: "2026-04-05", status: "complete" })),
    dataDate: DATA_DATE,
  });
  assert.ok(!as.some((a) => a.rule === "overdue"));
});

test("float below the threshold fires; at or above it does not", () => {
  const below = evaluateAlerts({ result: result(task({ id: "r", totalFloat: 2 })), dataDate: DATA_DATE });
  const above = evaluateAlerts({ result: result(task({ id: "r", totalFloat: 20 })), dataDate: DATA_DATE });
  assert.ok(below.some((a) => a.rule === "floatBelow"));
  assert.ok(!above.some((a) => a.rule === "floatBelow"));
});

test("⚠ a FINISHED row has no float (null) and does not fire float-below — blank is not 0", () => {
  // Ruled 2026-10-02: blank, as the established schedulers show it. The engine gives a finished row
  // `null` float. `null < 5` is TRUE in JavaScript, so without the guard every
  // finished row would alert as nearly out of float. The control is the same row
  // with a number below the threshold — it fires, so the rule is live here.
  const done = evaluateAlerts({
    result: result(task({ id: "r", status: "complete", totalFloat: null, freeFloat: null })),
    dataDate: DATA_DATE,
  });
  const live = evaluateAlerts({ result: result(task({ id: "r", totalFloat: 0 })), dataDate: DATA_DATE });
  assert.ok(live.some((a) => a.rule === "floatBelow"), "CONTROL — 0d float must fire");
  assert.ok(!done.some((a) => a.rule === "floatBelow"), "a finished row alerted on float it does not have");
});

test("⚠ the threshold is a PARAMETER, not a constant", () => {
  const as = evaluateAlerts({
    result: result(task({ id: "r", totalFloat: 10 })),
    dataDate: DATA_DATE,
    thresholds: { floatBelowDays: 12 },
  });
  assert.ok(as.some((a) => a.rule === "floatBelow"));
  assert.equal(DEFAULT_THRESHOLDS.floatBelowDays, 5, "the default must not have moved");
});

test("a not-started row due within the window fires; one starting later does not", () => {
  const soon = evaluateAlerts({
    result: result(task({ id: "r", start: "2026-04-14", finish: "2026-05-30" })),
    dataDate: DATA_DATE,
  });
  const later = evaluateAlerts({
    result: result(task({ id: "r", start: "2026-06-01", finish: "2026-06-30" })),
    dataDate: DATA_DATE,
  });
  assert.ok(soon.some((a) => a.rule === "dueNoStart"));
  assert.ok(!later.some((a) => a.rule === "dueNoStart"));
});

test("⚠ a row already IN PROGRESS is not 'due to start' — it started", () => {
  const as = evaluateAlerts({
    result: result(task({ id: "r", start: "2026-04-14", finish: "2026-05-30", status: "inProgress" })),
    dataDate: DATA_DATE,
  });
  assert.ok(!as.some((a) => a.rule === "dueNoStart"));
});

// ── summaries ─────────────────────────────────────────────────────────────────

test("⚠⚠ a SUMMARY produces no alerts — its float is its children's, rolled up", () => {
  // Alerting on both is alerting twice for one fact, and it is why the CPM passes
  // and `progressLine` both skip summaries too.
  const as = evaluateAlerts({
    result: result(task({ id: "s", role: "summary", totalFloat: 0, critical: true, finish: "2026-04-01" })),
    dataDate: DATA_DATE,
  });
  assert.deepEqual(as, []);
});

// ── the baseline rules ────────────────────────────────────────────────────────

const baseline = captureBaseline({
  id: "b1",
  name: "Rev C",
  takenAt: "2026-03-14",
  partial: false,
  rows: {
    slipped: { start: "2026-04-01", finish: "2026-04-10", durationDays: 8 },
    onPlan: { start: "2026-04-01", finish: "2026-04-30", durationDays: 8 },
  },
});

test("a finish past the baseline finish fires, and the cause names the days", () => {
  const as = evaluateAlerts({
    result: result(task({ id: "slipped", finish: "2026-04-17" })),
    dataDate: DATA_DATE,
    baseline,
  });
  const slip = as.find((a) => a.rule === "baselineSlip");
  assert.ok(slip);
  assert.match(slip.cause, /7 days after its baseline/);
});

test("⚠ with NO baseline the baseline rules cannot fire at all", () => {
  // Blank means unbaselined, never 0 — the rule §5.2's variance columns follow.
  const as = evaluateAlerts({
    result: result(task({ id: "slipped", finish: "2026-04-17" })),
    dataDate: DATA_DATE,
  });
  assert.ok(!as.some((a) => a.rule === "baselineSlip"));
  assert.ok(!as.some((a) => a.rule === "pushedByPredecessor"));
});

test("⚠⚠ only the DRIVING predecessor pushes — a late non-driver invents no chain", () => {
  const driven = task({
    id: "onPlan",
    finish: "2026-04-30",
    explanation: {
      otherPredecessors: [{ id: "slipped", type: "FS", slackDays: 3 }],
      calendar: { id: "c", source: "project" },
      nonWorkingDaysInSpan: [],
    },
  });
  const as = evaluateAlerts({
    result: result(driven, task({ id: "slipped", finish: "2026-04-17" })),
    dataDate: DATA_DATE,
    baseline,
  });
  assert.ok(
    !as.some((a) => a.rule === "pushedByPredecessor"),
    "a non-driving predecessor being late did not push anything",
  );
});

test("a late DRIVING predecessor does push, and the cause names it", () => {
  const driven = task({
    id: "onPlan",
    finish: "2026-04-30",
    explanation: {
      drivingPredecessor: { id: "slipped", type: "FS", lagDays: 0 },
      otherPredecessors: [],
      calendar: { id: "c", source: "project" },
      nonWorkingDaysInSpan: [],
    },
  });
  const as = evaluateAlerts({
    result: result(driven, task({ id: "slipped", finish: "2026-04-17" })),
    dataDate: DATA_DATE,
    baseline,
    nameOf: (id) => (id === "slipped" ? "Excavate" : "Blinding"),
  });
  const pushed = as.find((a) => a.rule === "pushedByPredecessor");
  assert.ok(pushed);
  assert.match(pushed.cause, /pushed by Excavate/);
});

// ── stale in progress ─────────────────────────────────────────────────────────

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

test("an in-progress row untouched beyond the window fires", () => {
  const as = evaluateAlerts({
    result: result(task({ id: "r", status: "inProgress" })),
    dataDate: DATA_DATE,
    now: NOW,
    lastChangedAt: () => NOW - 20 * DAY,
  });
  assert.ok(as.some((a) => a.rule === "staleInProgress"));
});

test("⚠⚠ `null` from the history DISABLES the rule — it does not mean 'never touched'", () => {
  // A programme whose history has been trimmed must not report every in-progress
  // row as abandoned.
  const as = evaluateAlerts({
    result: result(task({ id: "r", status: "inProgress" })),
    dataDate: DATA_DATE,
    now: NOW,
    lastChangedAt: () => null,
  });
  assert.ok(!as.some((a) => a.rule === "staleInProgress"));
});

test("⚠ without a history seam at all the rule is simply absent", () => {
  const as = evaluateAlerts({
    result: result(task({ id: "r", status: "inProgress" })),
    dataDate: DATA_DATE,
  });
  assert.ok(!as.some((a) => a.rule === "staleInProgress"));
});

// ── transitions: the flood control ────────────────────────────────────────────

test("⚠⚠ a condition still true since the last evaluation fires NOTHING", () => {
  // The whole reason `firedSince` exists. Firing on state would re-alert on every
  // recalculation, and a recalculation happens on every edit.
  const now = evaluateAlerts({ result: result(task({ id: "r", critical: true })), dataDate: DATA_DATE });
  assert.deepEqual(firedSince(now, now), []);
});

test("a row that goes critical fires once", () => {
  const before = evaluateAlerts({ result: result(task({ id: "r" })), dataDate: DATA_DATE });
  const after = evaluateAlerts({ result: result(task({ id: "r", critical: true })), dataDate: DATA_DATE });
  assert.deepEqual(rules(firedSince(before, after)), ["wentCritical"]);
});

test("⚠ a DIFFERENT row going critical is news even while the first still is", () => {
  const before = evaluateAlerts({ result: result(task({ id: "a", critical: true })), dataDate: DATA_DATE });
  const after = evaluateAlerts({
    result: result(task({ id: "a", critical: true }), task({ id: "b", critical: true })),
    dataDate: DATA_DATE,
  });
  const fired = firedSince(before, after);
  assert.equal(fired.length, 1);
  assert.equal(fired[0].rowId, "b");
});

test("⚠ a row that recovers and relapses alerts AGAIN — it is news both times", () => {
  const critical = evaluateAlerts({ result: result(task({ id: "r", critical: true })), dataDate: DATA_DATE });
  const clear = evaluateAlerts({ result: result(task({ id: "r" })), dataDate: DATA_DATE });
  assert.equal(firedSince(critical, clear).length, 0, "recovering is not an alert");
  assert.equal(firedSince(clear, critical).length, 1, "relapsing is");
});

test("alertKey is rule AND row, so two rules on one row are distinct", () => {
  assert.notEqual(
    alertKey({ rule: "overdue", rowId: "r", owner: null, cause: "" }),
    alertKey({ rule: "floatBelow", rowId: "r", owner: null, cause: "" }),
  );
});

// ── §5.3's own requirement ────────────────────────────────────────────────────

test("⚠ EVERY alert carries a cause naming why, not just that something changed", () => {
  const as = evaluateAlerts({
    result: result(
      task({ id: "r", critical: true, totalFloat: 0, finish: "2026-04-05", status: "inProgress" }),
    ),
    dataDate: DATA_DATE,
  });
  assert.ok(as.length >= 3, "expected several rules to fire on this row");
  for (const a of as) assert.ok(a.cause.length > 10, `${a.rule} has no readable cause`);
});

// ── §7.7's owner: who the alert is FOR ───────────────────────────────────────

test("⚠ EVERY rule that fires stamps the row's owner", () => {
  // Not one rule spot-checked: a rule added later that forgets the owner files a
  // notification addressed to nobody, and the compiler only catches the omission
  // because `Alert.owner` is required. This catches it being wired to the wrong
  // row.
  const as = evaluateAlerts({
    result: result(
      task({ id: "r", critical: true, totalFloat: 0, finish: "2026-04-05", status: "inProgress" }),
    ),
    dataDate: DATA_DATE,
    ownerOf: (id) => (id === "r" ? "ann@example.com" : null),
  });
  assert.ok(as.length >= 3, "fixture fires too few rules for this to prove anything");
  for (const a of as) assert.equal(a.owner, "ann@example.com", `${a.rule} lost the owner`);
});

test("each row's alerts carry THAT row's owner", () => {
  const as = evaluateAlerts({
    result: result(
      task({ id: "a", finish: "2026-04-05", status: "inProgress" }),
      task({ id: "b", finish: "2026-04-05", status: "inProgress" }),
    ),
    dataDate: DATA_DATE,
    ownerOf: (id) => (id === "a" ? "ann" : "bob"),
  });
  assert.equal(as.find((x) => x.rowId === "a")!.owner, "ann");
  assert.equal(as.find((x) => x.rowId === "b")!.owner, "bob");
});

test("with no reader every alert is unowned — a sheet with no Owner column", () => {
  const as = evaluateAlerts({
    result: result(task({ id: "r", finish: "2026-04-05", status: "inProgress" })),
    dataDate: DATA_DATE,
  });
  assert.ok(as.length > 0);
  for (const a of as) assert.equal(a.owner, null);
});

test("⚠⚠ reassigning a row does NOT re-fire its alerts", () => {
  // The regression this guards is the flood arriving through the field added to
  // fix delivery. If `owner` joined `alertKey`, typing a name into the Owner cell
  // of a forty-row programme would file forty alerts about nothing having
  // happened — which is precisely what `firedSince` exists to prevent.
  const late = () => result(task({ id: "r", finish: "2026-04-05", status: "inProgress" }));
  const unowned = evaluateAlerts({ result: late(), dataDate: DATA_DATE });
  const owned = evaluateAlerts({ result: late(), dataDate: DATA_DATE, ownerOf: () => "ann" });

  // ⚠ The control: the two evaluations genuinely DIFFER, so a `firedSince` that
  // compared whole objects would report something. Without this the test passes
  // on two identical lists and proves nothing.
  assert.ok(unowned.length > 0, "fixture fires nothing");
  assert.notDeepEqual(unowned, owned, "the owner did not actually change");

  assert.deepEqual(firedSince(unowned, owned), [], "assigning an owner re-fired the alerts");
  assert.deepEqual(firedSince(owned, unowned), [], "clearing an owner re-fired the alerts");
});
