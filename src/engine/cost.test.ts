/**
 * §8.2's cost sources.
 *
 * ⚠ The load-bearing assertions are the unit matrix and the refusals. A cost is a
 * number somebody puts in a valuation, so every conversion that needs a figure
 * nobody supplied must return `null` rather than a plausible wrong answer —
 * `allocation.ts` takes the same line and for the same reason.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { accrue, assignmentCost, costMapFor, costOfFor, costReadersFor, costWeightedPercent, currencyExposureSummary, rowCosts, type RowCost } from "./cost";
import { ResourceSchema, type Resource } from "../model/resource";
import { AssignmentSchema, type Assignment } from "../model/assignment";
import { newId } from "../model/ids";
import type { ScheduleResult, TaskResult } from "./schedule/types";
import { toDayIndex } from "../model/dates";

const rate = (name: string, amount: number, unit: "hour" | "day" | "unit", from: string | null = null) => ({
  id: newId("rate"),
  name,
  amount,
  unit,
  effectiveFrom: from,
});

function person(over: Partial<Resource> = {}): Resource {
  return ResourceSchema.parse({
    id: "res_mason",
    kind: "person",
    name: "A. Mason",
    ...over,
  });
}

const assign = (over: Partial<Assignment> = {}): Assignment =>
  AssignmentSchema.parse({ id: newId("assignment"), resourceId: "res_mason", ...over });

function task(over: Partial<TaskResult> & { id: string }): TaskResult {
  const start = over.start ?? "2026-03-02";
  const finish = over.finish ?? "2026-03-06";
  return {
    start,
    finish,
    /**
     * ⚠⚠ DERIVED, and the `as TaskResult` below is GONE. That cast is what let
     * this fixture ship a TaskResult with no `startDay` — `tsc` was satisfied
     * and five cost tests then did arithmetic on `undefined`. **A cast on a
     * fixture hides exactly the field a new one is most likely to miss.**
     * ⚠ Derived from the dates so the two can never disagree; a fixture whose
     * `startDay` contradicted its `start` could assert a result the engine
     * cannot produce, and would pass.
     */
    startDay: toDayIndex(start),
    finishDay: toDayIndex(finish),
    earlyStart: "2026-03-02",
    earlyFinish: "2026-03-06",
    lateStart: "2026-03-02",
    lateFinish: "2026-03-06",
    totalFloat: 0,
    freeFloat: 0,
    critical: false,
    status: "notStarted",
    remainingDays: 5,
    percentCompleteDuration: 0,
    role: "task",
    explanation: { otherPredecessors: [], calendar: { id: "c", source: "project" }, nonWorkingDaysInSpan: [] },
    ...over,
  };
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

// ── the unit matrix ──────────────────────────────────────────────────────────

test("percent × day rate × duration", () => {
  const r = person({ rates: [rate("standard", 300, "day")] });
  assert.equal(assignmentCost(assign({ units: 50 }), r, 10, "2026-03-02"), 1500);
  assert.equal(assignmentCost(assign({ units: 100 }), r, 10, "2026-03-02"), 3000);
});

test("headcount × day rate × duration", () => {
  const r = person({ rates: [rate("standard", 300, "day")] });
  assert.equal(
    assignmentCost(assign({ units: 3, unitKind: "headcount" }), r, 10, "2026-03-02"),
    9000,
  );
});

test("percent × hourly rate needs hoursPerDay, and uses it", () => {
  const bare = person({ rates: [rate("standard", 40, "hour")] });
  assert.equal(assignmentCost(assign({ units: 100 }), bare, 10, "2026-03-02"), null);

  const withHours = person({
    rates: [rate("standard", 40, "hour")],
    capacity: [{ from: null, hoursPerDay: 8, percent: null, count: null }],
  });
  assert.equal(assignmentCost(assign({ units: 100 }), withHours, 10, "2026-03-02"), 3200);
});

test("⚠⚠ an HOURS assignment is a TOTAL — it never multiplies by the span", () => {
  // Sixteen hours on a ten-day task is sixteen hours, not sixteen a day. Getting
  // this backwards inflates the cost by the length of the task, silently, and
  // looks plausible on a short one.
  const r = person({ rates: [rate("standard", 40, "hour")] });
  assert.equal(assignmentCost(assign({ units: 16, unitKind: "hours" }), r, 10, "2026-03-02"), 640);

  // ⚠ The control: the SAME assignment over a one-day span costs the same.
  assert.equal(assignmentCost(assign({ units: 16, unitKind: "hours" }), r, 1, "2026-03-02"), 640);
});

test("hours against a DAY rate converts through hoursPerDay", () => {
  const r = person({
    rates: [rate("standard", 320, "day")],
    capacity: [{ from: null, hoursPerDay: 8, percent: null, count: null }],
  });
  // 16 hours is two days at 320.
  assert.equal(assignmentCost(assign({ units: 16, unitKind: "hours" }), r, 10, "2026-03-02"), 640);
});

test("a `unit` rate is a consumable — quantity × unit cost, no duration", () => {
  const concrete = ResourceSchema.parse({
    id: "res_mason",
    kind: "material",
    name: "C32/40",
    unitOfMeasure: "m³",
    rates: [rate("standard", 95, "unit")],
  });
  assert.equal(assignmentCost(assign({ units: 12 }), concrete, 10, "2026-03-02"), 1140);
  // ⚠ The control: span length is irrelevant to a consumable.
  assert.equal(assignmentCost(assign({ units: 12 }), concrete, 1, "2026-03-02"), 1140);
});

// ── the refusals ─────────────────────────────────────────────────────────────

test("⚠⚠ NO RATE is not free — it is unknown", () => {
  // Reporting zero would put a plausible total on a programme nobody has costed.
  assert.equal(assignmentCost(assign(), person(), 10, "2026-03-02"), null);
  assert.equal(assignmentCost(assign(), null, 10, "2026-03-02"), null);
});

test("⚠ a rate under a DIFFERENT name does not answer", () => {
  const r = person({ rates: [rate("weekend", 450, "day")] });
  assert.equal(assignmentCost(assign({ rateName: "standard" }), r, 10, "2026-03-02"), null);
  assert.equal(assignmentCost(assign({ rateName: "weekend" }), r, 10, "2026-03-02"), 4500);
});

test("⚠⚠ the rate is resolved at the row's date — §7.1's non-retroactive rule", () => {
  const r = person({
    rates: [rate("standard", 300, "day", "2026-01-01"), rate("standard", 360, "day", "2026-07-01")],
  });
  assert.equal(assignmentCost(assign(), r, 10, "2026-06-30"), 3000, "June must cost at 300");
  assert.equal(assignmentCost(assign(), r, 10, "2026-07-01"), 3600, "July must cost at 360");
});

// ── rowCosts ─────────────────────────────────────────────────────────────────

test("the three sources are summed and reported separately", () => {
  const r = person({ rates: [rate("standard", 100, "day")] });
  const costs = rowCosts(
    result(task({ id: "a" })),
    { a: [assign({ units: 100 })] },
    [r],
    {
      workingDaysBetween: () => 5,
      fixedCostOf: () => 250,
      quantityOf: () => 10,
      unitRateOf: () => 30,
    },
  );
  assert.equal(costs[0].resource, 500);
  assert.equal(costs[0].fixed, 250);
  assert.equal(costs[0].quantity, 300);
  assert.equal(costs[0].total, 1050);
  assert.equal(costs[0].indeterminate, false);
});

test("⚠⚠ a QUANTITY with no unit rate is unpriced, not free", () => {
  // §16.2's quantities arrive from Build with no price at all, so this is the
  // common case rather than the odd one.
  const costs = rowCosts(result(task({ id: "a" })), {}, [], {
    quantityOf: () => 40,
    unitRateOf: () => null,
  });
  assert.equal(costs[0].quantity, 0);
  assert.equal(costs[0].indeterminate, true, "an unpriced quantity was reported as costed");
});

test("⚠ a row with a rate-less assignment is indeterminate, and still sums the rest", () => {
  const costs = rowCosts(result(task({ id: "a" })), { a: [assign()] }, [person()], {
    fixedCostOf: () => 900,
  });
  assert.equal(costs[0].indeterminate, true);
  assert.equal(costs[0].total, 900, "the determinable part must still be reported as a floor");
});

test("⚠ a SUMMARY carries no cost of its own — its children's would double-count", () => {
  const r = person({ rates: [rate("standard", 100, "day")] });
  const costs = rowCosts(
    result(task({ id: "parent", role: "summary" }), task({ id: "child" })),
    { parent: [assign()], child: [assign()] },
    [r],
    { workingDaysBetween: () => 1 },
  );
  assert.deepEqual(costs.map((c) => c.rowId), ["child"]);
});

test("a COMPLETE row still costs — the money was spent", () => {
  const r = person({ rates: [rate("standard", 100, "day")] });
  const costs = rowCosts(
    result(task({ id: "a", status: "complete" })),
    { a: [assign()] },
    [r],
    { workingDaysBetween: () => 4 },
  );
  assert.equal(costs[0].resource, 400);
});

// ── accrual ──────────────────────────────────────────────────────────────────

test("§8.2's accrual puts the FIXED amount at the start, the finish, or spreads it", () => {
  const cost: RowCost = { rowId: "a", resource: 0, fixed: 300, quantity: 0, total: 300, indeterminate: false , priced: true };
  const atStart = accrue(cost, "2026-03-02", "2026-03-04", "start");
  assert.equal(atStart.length, 3);
  assert.equal(atStart[0].amount, 300);
  assert.equal(atStart[2].amount, 0);

  const atFinish = accrue(cost, "2026-03-02", "2026-03-04", "finish");
  assert.equal(atFinish[0].amount, 0);
  assert.equal(atFinish[2].amount, 300);

  const spread = accrue(cost, "2026-03-02", "2026-03-04", "prorated");
  for (const e of spread) assert.equal(e.amount, 100);
});

test("⚠ resource and quantity cost are always prorated — the accrual is the FIXED amount's", () => {
  // §8.2 attaches the setting to the fixed amount alone: resource cost is
  // incurred as the work happens, and a quantity accrues with the work using it.
  const cost: RowCost = { rowId: "a", resource: 300, fixed: 0, quantity: 0, total: 300, indeterminate: false , priced: true };
  const atStart = accrue(cost, "2026-03-02", "2026-03-04", "start");
  for (const e of atStart) assert.equal(e.amount, 100, "resource cost front-loaded by an accrual");
});

test("the whole cost is accounted for, whatever the accrual", () => {
  const cost: RowCost = { rowId: "a", resource: 150, fixed: 300, quantity: 60, total: 510, indeterminate: false , priced: true };
  for (const accrual of ["start", "finish", "prorated"] as const) {
    const total = accrue(cost, "2026-03-02", "2026-03-06", accrual).reduce((s, e) => s + e.amount, 0);
    assert.ok(Math.abs(total - 510) < 1e-9, `${accrual} lost or invented money`);
  }
});

// ── §1.9's cost-weighted rollup ──────────────────────────────────────────────

test("⚠⚠ weighted by cost, not averaged — the gap 1.9 has carried since Phase 1", () => {
  // §4.8's reasoning about the duration rollup, applied to money: a £2m row at
  // 10% and a £10k row at 100% is not 55% complete.
  const costs: RowCost[] = [
    { rowId: "big", resource: 2_000_000, fixed: 0, quantity: 0, total: 2_000_000, indeterminate: false, priced: true },
    { rowId: "small", resource: 10_000, fixed: 0, quantity: 0, total: 10_000, indeterminate: false, priced: true },
  ];
  const percent = (id: string) => (id === "big" ? 10 : 100);
  const r = costWeightedPercent(costs, percent);
  assert.ok(r.percent > 10 && r.percent < 11, `expected ~10.4%, got ${r.percent}`);

  // ⚠ The control: an unweighted average would say 55, which is the wrong answer
  // this function exists to avoid.
  assert.notEqual(Math.round(r.percent), 55);
});

test("⚠ indeterminate and zero-cost rows are EXCLUDED and counted", () => {
  const costs: RowCost[] = [
    { rowId: "priced", resource: 100, fixed: 0, quantity: 0, total: 100, indeterminate: false , priced: true },
    { rowId: "unpriced", resource: 0, fixed: 0, quantity: 0, total: 0, indeterminate: true , priced: true },
    { rowId: "free", resource: 0, fixed: 0, quantity: 0, total: 0, indeterminate: false , priced: true },
  ];
  const r = costWeightedPercent(costs, () => 50);
  assert.equal(r.weighted, 1);
  assert.equal(r.excluded, 2);
  assert.equal(r.percent, 50);
});

test("⚠ an entirely uncosted programme reports 0 weighted rows, not 0% progress", () => {
  // Reporting 0% would be a confident wrong answer; the caller sees nothing was
  // weighted and can fall back to §4.8's duration weighting.
  const costs: RowCost[] = [
    { rowId: "a", resource: 0, fixed: 0, quantity: 0, total: 0, indeterminate: false , priced: true },
  ];
  const r = costWeightedPercent(costs, () => 80);
  assert.equal(r.weighted, 0);
  assert.equal(r.percent, 0);
});

// ── readers built from the sheet's own columns ───────────────────────────────

test("costReadersFor reads §8's columns, and a blank cell is null not zero", () => {
  const sheet = {
    columns: [
      { id: "c_fixed", system: "fixedCost" },
      { id: "c_rate", system: "unitRate" },
      { id: "c_acc", system: "fixedCostAccrual" },
      { id: "c_qty", system: "quantity" },
    ],
    rows: [
      { id: "a", cells: { c_fixed: 500, c_rate: 30, c_acc: "finish", c_qty: 10 } },
      { id: "blank", cells: {} },
    ],
  };
  const r = costReadersFor(sheet);
  assert.equal(r.fixedCostOf!("a"), 500);
  assert.equal(r.unitRateOf!("a"), 30);
  assert.equal(r.quantityOf!("a"), 10);
  assert.equal(r.accrualOf!("a"), "finish");

  // ⚠ The distinction that matters: no fixed cost is NOT a fixed cost of zero.
  assert.equal(r.fixedCostOf!("blank"), null);
  assert.equal(r.unitRateOf!("blank"), null);
  // ⚠ An unrecognised accrual falls back to prorated rather than throwing — the
  // cell is a dropdown and a stale value must not stop the sheet costing.
  assert.equal(r.accrualOf!("blank"), "prorated");
});

test("⚠⚠ costMapFor memoises on the RESULT's identity, so it cannot go stale", () => {
  // The store sets `derived` in eight places; a parallel `costs` field would go
  // stale the moment a ninth was added. A new result must mean a new map.
  const r = person({ rates: [rate("standard", 100, "day")] });
  const first = result(task({ id: "a" }));
  const m1 = costMapFor(first, { a: [assign()] }, [r], { workingDaysBetween: () => 2 });
  const m2 = costMapFor(first, { a: [assign()] }, [r], { workingDaysBetween: () => 2 });
  assert.equal(m1, m2, "the same result recomputed instead of hitting the cache");

  // ⚠ The control: a NEW result is a new map with new numbers, so the cache
  // cannot serve a stale cost after a recalculation.
  const second = result(task({ id: "a" }));
  const m3 = costMapFor(second, { a: [assign()] }, [r], { workingDaysBetween: () => 5 });
  assert.notEqual(m1, m3);
  assert.equal(m1.get("a")!.resource, 200);
  assert.equal(m3.get("a")!.resource, 500);
});

// ── the shared reader every surface uses ─────────────────────────────────────

test("⚠⚠ costOfFor answers null for every row when costing is OFF", () => {
  // §8.1 makes costing opt-in, and a project that has not opted in must render
  // BLANK rather than zero — without each of the three callers remembering to
  // check the flag themselves, which is how one of them would forget.
  const r = person({ rates: [rate("standard", 100, "day")] });
  const sheet = {
    costingEnabled: false,
    assignments: { a: [assign()] },
    columns: [] as { id: string; system?: string | null }[],
    rows: [{ id: "a", cells: {} }],
  };
  const res = result(task({ id: "a" }));
  assert.equal(costOfFor(sheet, res, [r])("a"), null);

  // ⚠ The control: switched on, the SAME sheet costs — so the null above is the
  // flag and not a broken reader.
  assert.ok((costOfFor({ ...sheet, costingEnabled: true }, res, [r])("a") ?? 0) > 0);
});

test("costOfFor is null with no schedule result, and for an unknown row", () => {
  const sheet = { costingEnabled: true, assignments: {}, columns: [], rows: [] };
  assert.equal(costOfFor(sheet, null, [])("a"), null);
  assert.equal(costOfFor(sheet, result(task({ id: "a" })), [])("nope"), null);
});

test("⚠⚠ the grid, the detail panel and the page get the SAME number", () => {
  // The reason all three were wired in one commit. `model/derived.ts` exists
  // because the plotter and the grid once carried separate copies of this switch
  // and disagreed about a baseline; money is the worst field to have two answers
  // for, so this pins that one reader feeds all three.
  const r = person({ rates: [rate("standard", 100, "day")] });
  const sheet = {
    costingEnabled: true,
    assignments: { a: [assign()] },
    columns: [{ id: "c_fixed", system: "fixedCost" }],
    rows: [{ id: "a", cells: { c_fixed: 250 } }],
  };
  const res = result(task({ id: "a" }));

  const reader = costOfFor(sheet, res, [r]);
  const viaGrid = reader("a");
  const viaPanel = reader("a");
  const viaPage = costOfFor(sheet, res, [r])("a");

  assert.equal(viaGrid, viaPanel);
  assert.equal(viaGrid, viaPage, "a second reader over the same sheet disagreed");
  assert.ok(viaGrid !== null && viaGrid > 250, "the fixed cost alone was returned");
});

// ── two defects found by driving the running app ─────────────────────────────

test("⚠⚠ resource cost uses WORKING days, not calendar days", () => {
  // Found by driving: "Rebar and formwork" runs Wed 14 → Wed 21 January, six
  // working days across eight calendar ones, and was costed over all eight — a
  // 33% overcharge on any task spanning a weekend, which is most of them.
  // ⚠ The span is read from the engine's own `nonWorkingDaysInSpan` rather than
  // recomputed from a calendar (invariant 3).
  const r = person({ rates: [rate("standard", 100, "day")] });
  const spanning = task({
    id: "a",
    start: "2026-01-14",
    finish: "2026-01-21",
    explanation: {
      otherPredecessors: [],
      calendar: { id: "c", source: "project" },
      nonWorkingDaysInSpan: ["2026-01-17", "2026-01-18"],
    },
  } as never);

  const costs = rowCosts(result(spanning), { a: [assign()] }, [r]);
  assert.equal(costs[0].resource, 600, "costed over calendar days instead of working days");

  // ⚠ The control: with NO weekend in the span the two agree, which is why a
  // short fixture never showed this.
  const short = task({ id: "b", start: "2026-01-14", finish: "2026-01-16" });
  assert.equal(rowCosts(result(short), { b: [assign()] }, [r])[0].resource, 300);
});

test("⚠⚠ an UNPRICED row is blank, not zero — and priced-at-nothing still shows", () => {
  // Found by driving: every row of an eight-row programme rendered `0`, because
  // a row with nothing on it produces a perfectly correct total of zero.
  // `Grid.tsx`'s own rule: "zero renders BLANK, not 0 — a grid of noughts reads
  // as data".
  const r = person({ rates: [rate("standard", 100, "day")] });
  const sheet = {
    costingEnabled: true,
    assignments: { priced: [assign()] } as Record<string, Assignment[]>,
    columns: [{ id: "c_fixed", system: "fixedCost" }],
    rows: [
      { id: "priced", cells: {} },
      { id: "bare", cells: {} },
      { id: "free", cells: { c_fixed: 0 } },
    ],
  };
  const res = result(task({ id: "priced" }), task({ id: "bare" }), task({ id: "free" }));
  const costOf = costOfFor(sheet, res, [r]);

  assert.ok((costOf("priced") ?? 0) > 0);
  assert.equal(costOf("bare"), null, "a row with no cost basis reported a number");
  // ⚠ A typed zero IS an answer — "priced at nothing" differs from "unpriced".
  assert.equal(costOf("free"), 0);
});

test("⚠ an assignment with no rate still counts as PRICED — it must stay findable", () => {
  // The row has been costed; we merely cannot say how much. Blanking it would
  // hide exactly the rows a costing pass needs to find.
  const costs = rowCosts(result(task({ id: "a" })), { a: [assign()] }, [person()]);
  assert.equal(costs[0].indeterminate, true);
  assert.equal(costs[0].priced, true);
});

// ── §7.3's date sub-range ────────────────────────────────────────────────────

/**
 * ⚠⚠ Every assignment used to be costed over the ROW's working days, whatever
 * its sub-range said. That was invisible while nothing could author `from`/`to`
 * — they were always null — and became a live overcharge the moment §7.3's
 * editor shipped. Same shape as the weekend defect this file already records.
 */

const week = (over: Partial<TaskResult> = {}) =>
  task({ id: "r1", start: "2026-03-02", finish: "2026-03-06", ...over }); // Mon–Fri

const poolOf = (r: Resource) => [r];
const dayRate = () => person({ rates: [rate("standard", 100, "day")] });

const costOfRow = (a: Assignment, t = week()) =>
  rowCosts(result(t), { r1: [a] }, poolOf(dayRate()))[0];

test("⚠ with no sub-range the whole row is costed — the existing behaviour", () => {
  assert.equal(costOfRow(assign({ units: 100 })).resource, 500); // 5 days × 100
});

test("⚠⚠ a sub-range costs only the days it covers", () => {
  // Two days of a five-day task is 200, not 500.
  const c = costOfRow(assign({ units: 100, from: "2026-03-02", to: "2026-03-03" }));
  assert.equal(c.resource, 200);
});

test("⚠ an open-ended sub-range is clamped to the row, never past it", () => {
  // `to` beyond the finish must not charge for days the work does not occupy.
  const c = costOfRow(assign({ units: 100, from: "2026-03-04", to: "2026-12-31" }));
  assert.equal(c.resource, 300, "Wed–Fri is three days");
});

test("⚠ a `from` before the row start is clamped too", () => {
  const c = costOfRow(assign({ units: 100, from: "2025-01-01", to: "2026-03-03" }));
  assert.equal(c.resource, 200);
});

test("⚠⚠ a sub-range that misses the row costs NOTHING and is not indeterminate", () => {
  // The resource is genuinely not on this work — a different answer from
  // "we cannot say", which would flag the row as uncosted.
  const c = costOfRow(assign({ units: 100, from: "2026-04-01", to: "2026-04-10" }));
  assert.equal(c.resource, 0);
  assert.equal(c.indeterminate, false);
});

test("⚠⚠ non-working days inside a sub-range are excluded, as they are for a row", () => {
  // The weekend defect, one level down: a sub-range spanning a Saturday must
  // not charge for it either.
  const t = week({
    start: "2026-03-02",
    finish: "2026-03-09",
    explanation: {
      otherPredecessors: [],
      calendar: { id: "c", source: "project" },
      nonWorkingDaysInSpan: ["2026-03-07", "2026-03-08"],
    },
  } as Partial<TaskResult>);
  const c = costOfRow(assign({ units: 100, from: "2026-03-05", to: "2026-03-09" }), t);
  // Thu, Fri, Mon — the Sat and Sun in the sub-range are not charged.
  assert.equal(c.resource, 300);
});

test("⚠ an HOURS assignment is a total and is NOT prorated by the sub-range", () => {
  // The rule this file's header exists for: hours are the whole assignment, so
  // narrowing the window does not reduce them.
  const r = person({ rates: [rate("standard", 50, "hour")] });
  const c = rowCosts(
    result(week()),
    { r1: [assign({ units: 16, unitKind: "hours", from: "2026-03-02", to: "2026-03-03" })] },
    poolOf(r),
  )[0];
  assert.equal(c.resource, 800); // 16 × 50, span-independent
});

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────── */

test("⚠⚠ the FALLBACK working-day count is inclusive, and the exclusion is too", () => {
  // ⚠ Two mutants:
  //
  //   `:143` `to - from + 1` → `+ 2` in the DEFAULT `workingDaysBetween`, the one
  //          used whenever a caller supplies no reader. Every duration-derived
  //          cost comes out one day too high.
  //   `:207` `i <= span.to` → `<`, so a non-working day falling exactly on the
  //          span's LAST day is not excluded and the day count is one too many.
  //
  // ⚠⚠ **Every existing test here passes `workingDaysBetween: () => 5`**, which
  // replaces the fallback entirely — so the default had never been executed.
  // **A stub is a fixture that hides the thing beside it.**
  const r = person({ rates: [rate("standard", 100, "day")] });
  const at = (start: string, finish: string) =>
    rowCosts(result(task({ id: "a", start, finish })), { a: [assign({ units: 100 })] }, [r], {})[0]!.resource;

  // ⚠ Observed through the RESOURCE cost, because `RowCost` carries no day
  // count: one day of a £100/day person is £100 and no other number.
  assert.equal(at("2026-03-02", "2026-03-02"), 100, "a one-day task did not cost one day");
  assert.equal(at("2026-03-02", "2026-03-06"), 500, "Monday to Friday inclusive is five days");
});

/**
 * ⚠⚠ **`cost.ts:143` IS DEAD CODE, AND THAT IS THE FINDING.** The `??` fallback
 * `(from, to) => Math.max(0, to - from + 1)` **can never be invoked**: line 165
 * reads `readers.workingDaysBetween ? workingDaysBetween(…) : …`, so the wrapper
 * is called only when a reader exists — in which case it IS the reader.
 *
 * ⚠⚠ **And `to - from + 1` is precisely the defect the docblock above records
 * driving having found**: *"Rebar and formwork running Wed 14th to Wed 21st was
 * costed over EIGHT days instead of its six — a 33% overcharge on any task
 * spanning a weekend, which is most of them"*. The fix moved the real count onto
 * `nonWorkingDaysInSpan`; **the old arithmetic was left behind as an unreachable
 * default.** Recorded rather than deleted — removing it is a source change to a
 * costing path, not a classification.
 *
 * ⛔ **`cost.ts:207` IS STILL OPEN AND IS NOT EQUIVALENT.** `i >= span.from &&
 * i <= span.to` → `<` stops excluding a non-working day that falls on the span's
 * LAST day, so the assignment is costed a day too long. ⚠ It is reachable
 * because `span` comes from an ASSIGNMENT's own `from`/`to` — dates a user
 * types, not dates the engine snapped — so `span.to` can be a Saturday. **The
 * fixture needs an assignment sub-range ending on a non-working day that the
 * task's `nonWorkingDaysInSpan` also lists**, and none exists.
 */

test("⚠⚠ a non-working day ON the sub-range's LAST day is still excluded", () => {
  // ⚠ The mutant: `i >= span.from && i <= span.to` → `i < span.to`, which stops
  // excluding a non-working day that falls exactly on the assignment's own last
  // day — so the assignment is costed one day longer than it is worked.
  //
  // ⚠⚠ **IT IS REACHABLE BECAUSE `span.to` IS A DATE A USER TYPED.** A task's
  // finish is a working day the engine snapped, so a non-working day can never
  // equal it — but `spanOf(assignment, …)` clamps the ASSIGNMENT's own `from`
  // and `to`, and nothing stops somebody ending a resource's involvement on a
  // Saturday. **That is the difference between the row's dates and the
  // assignment's, and it is why the guard is inclusive at both ends.**
  //
  // ⚠ 2026-03-07 is a Saturday; the task runs Mon 2nd to Fri 13th over it.
  const r = person({ rates: [rate("standard", 100, "day")] });
  const t = task({
    id: "a",
    start: "2026-03-02",
    finish: "2026-03-13",
    explanation: {
      otherPredecessors: [],
      calendar: { id: "c", source: "project" },
      nonWorkingDaysInSpan: ["2026-03-07", "2026-03-08"],
    },
  });
  const costs = rowCosts(
    result(t),
    { a: [assign({ units: 100, from: "2026-03-02", to: "2026-03-07" })] },
    [r],
    {},
  );
  // Mon 2nd to Sat 7th is six calendar days; the Saturday is not worked, so five.
  assert.equal(costs[0]!.resource, 500, "the non-working day on the sub-range's last day was charged");
});

test("currencyExposureSummary reports per-currency native totals, converted base totals, and missing FX counts", () => {
  const eurPerson = person({
    id: "res_eur" as Resource["id"],
    rates: [{ ...rate("standard", 200, "day"), currency: "EUR" }],
  });
  const jpyPerson = person({
    id: "res_jpy" as Resource["id"],
    rates: [{ ...rate("standard", 10000, "day"), currency: "JPY" }],
  });
  const t1 = task({ id: "t1", start: "2026-03-02", finish: "2026-03-06" }); // 5 days
  const t2 = task({ id: "t2", start: "2026-03-02", finish: "2026-03-03" }); // 2 days
  const sheet = {
    costingEnabled: true,
    cost: {
      baseCurrency: "USD",
      exchangeRates: [{ currency: "EUR", rateToBase: 1.1, effectiveFrom: null }],
    },
    assignments: {
      t1: [assign({ resourceId: "res_eur", units: 100 })],
      t2: [assign({ resourceId: "res_jpy", units: 100 })],
    },
    columns: [
      { id: "c_fix", system: "fixedCost", options: { currency: "USD" } },
    ],
    rows: [
      { id: "t1", parentId: null, cells: { c_fix: 500 } },
      { id: "t2", parentId: null, cells: {} },
    ],
  };

  const exposure = currencyExposureSummary(sheet, result(t1, t2), [eurPerson, jpyPerson]);
  assert.deepEqual(
    exposure.map((e) => e.currency),
    ["USD", "EUR", "JPY"],
  );
  // Base currency USD comes first
  assert.equal(exposure[0]!.fixedNative, 500);
  assert.equal(exposure[0]!.convertedToBase, 500);
  assert.equal(exposure[0]!.missingRateCount, 0);
  // EUR converts at 1.1 -> 1000 * 1.1 = 1100
  assert.equal(exposure[1]!.resourceNative, 1000);
  assert.ok(Math.abs((exposure[1]!.convertedToBase ?? 0) - 1100) < 1e-6);
  // JPY has no rate -> convertedToBase null and missingRateCount 1
  assert.equal(exposure[2]!.resourceNative, 20000);
  assert.equal(exposure[2]!.convertedToBase, null);
  assert.equal(exposure[2]!.missingRateCount, 1);
});
