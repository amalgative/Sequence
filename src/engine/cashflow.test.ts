/**
 * §8.7's time-phased cost and S-curve.
 *
 * ⚠ Every figure is hand-computed from the fixture, not read back from the
 * implementation — `plan.md` §4.4's rule for the engine. Where a test ALSO
 * compares against another engine function (`earnedValueFor`, `costOfFor`) it
 * carries a hand figure beside it, because two functions agreeing is not the
 * same as either being right.
 *
 * **The fixture**, used throughout unless a test says otherwise:
 *
 *   `a`  £300 fixed, 2026-03-30 (Mon) … 2026-04-02 (Thu) — four days across a
 *        month end, so start / finish / prorated land in DIFFERENT months.
 *   Accruals vary per test.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CASHFLOW_NOTES,
  periodsFor,
  sCurve,
  timePhasedCost,
  type CashflowSheet,
  type PeriodUnit,
} from "./cashflow";
import { costOfFor } from "./cost";
import { earnedValueFor, rollUpEarnedValue } from "./earnedValue";
import type { ScheduleResult, TaskResult } from "./schedule/types";
import { toDayIndex } from "../model/dates";
import type { Accrual } from "../model/accrual";

const near = (actual: number | null | undefined, expected: number, what: string) =>
  assert.ok(
    actual !== null && actual !== undefined && Math.abs(actual - expected) < 0.001,
    `${what}: ${actual} ≠ ${expected}`,
  );

// ── fixtures ─────────────────────────────────────────────────────────────────

function task(id: string, start: string, finish: string, role: TaskResult["role"] = "task"): TaskResult {
  return {
    id,
    start,
    finish,
    // ⚠ Derived from the strings, as `cost.test.ts` insists — a fixture whose
    // day index contradicted its date could assert what the engine never emits.
    startDay: toDayIndex(start),
    finishDay: toDayIndex(finish),
    earlyStart: start,
    earlyFinish: finish,
    lateStart: start,
    lateFinish: finish,
    totalFloat: 0,
    freeFloat: 0,
    critical: false,
    status: "notStarted",
    remainingDays: 0,
    percentCompleteDuration: 0,
    role,
    explanation: { otherPredecessors: [], calendar: { id: "c", source: "project" }, nonWorkingDaysInSpan: [] },
  } as TaskResult;
}

const result = (...tasks: TaskResult[]): ScheduleResult =>
  ({
    tasks: new Map(tasks.map((t) => [t.id, t])),
    cycles: [],
    projectStart: tasks[0]?.start ?? "2026-01-01",
    projectFinish: tasks[0]?.finish ?? "2026-01-01",
    projectStartDay: toDayIndex(tasks[0]?.start ?? "2026-01-01"),
    projectFinishDay: toDayIndex(tasks[0]?.finish ?? "2026-01-01"),
    openEnds: { noPredecessor: [], noSuccessor: [] },
    warnings: [],
  }) as ScheduleResult;

const COLUMNS = [
  { id: "c_fixed", system: "fixedCost" },
  { id: "c_acc", system: "fixedCostAccrual" },
  { id: "c_qty", system: "quantity" },
  { id: "c_rate", system: "unitRate" },
  { id: "c_phys", system: "percentCompletePhysical" },
  { id: "c_ac", system: "actualCost" },
];

interface RowSpec {
  id: string;
  parentId?: string | null;
  fixed?: number;
  accrual?: Accrual;
  qty?: number;
  rate?: number;
  physical?: number;
  actual?: number;
}

const row = (r: RowSpec) => ({
  id: r.id,
  parentId: r.parentId ?? null,
  cells: {
    ...(r.fixed !== undefined ? { c_fixed: r.fixed } : {}),
    ...(r.accrual !== undefined ? { c_acc: r.accrual } : {}),
    ...(r.qty !== undefined ? { c_qty: r.qty } : {}),
    ...(r.rate !== undefined ? { c_rate: r.rate } : {}),
    // ⚠ Stored as the grid stores it, 0–1: `physical: 30` is a typed "30%".
    ...(r.physical !== undefined ? { c_phys: r.physical / 100 } : {}),
    ...(r.actual !== undefined ? { c_ac: r.actual } : {}),
  },
});

function sheet(rows: RowSpec[], over: Partial<CashflowSheet> = {}): CashflowSheet {
  return {
    costingEnabled: true,
    assignments: {},
    columns: COLUMNS,
    rows: rows.map(row),
    schedule: { dataDate: null, primaryBaselineId: null },
    baselines: [],
    ...over,
  };
}

const byLabel = <P extends { label: string }>(periods: P[], label: string): P => {
  const p = periods.find((x) => x.label === label);
  assert.ok(p, `no period labelled ${label} in ${periods.map((x) => x.label).join(", ")}`);
  return p;
};

// ── periodsFor ───────────────────────────────────────────────────────────────

test("months cover the span in whole calendar months, including a leap February", () => {
  const p = periodsFor("2028-01-17", "2028-03-02", "month");
  assert.deepEqual(p, [
    { start: "2028-01-01", end: "2028-01-31", label: "2028-01" },
    { start: "2028-02-01", end: "2028-02-29", label: "2028-02" },
    { start: "2028-03-01", end: "2028-03-31", label: "2028-03" },
  ]);
  // CONTROL: a non-leap February ends on the 28th. An "add 30 days" or a fixed
  // month length would get one of these two wrong.
  assert.equal(periodsFor("2027-02-10", "2027-02-10", "month")[0].end, "2027-02-28");
});

test("months cross a year end without skipping December or January", () => {
  const p = periodsFor("2026-11-20", "2027-01-03", "month");
  assert.deepEqual(p.map((x) => x.label), ["2026-11", "2026-12", "2027-01"]);
  assert.equal(p[1].end, "2026-12-31");
  assert.equal(p[2].start, "2027-01-01");
});

test("weeks start on MONDAY, and a Sunday belongs to the week before it", () => {
  // 2026-03-08 is a Sunday; its week began Monday 2026-03-02.
  const sunday = periodsFor("2026-03-08", "2026-03-08", "week");
  assert.deepEqual(sunday, [{ start: "2026-03-02", end: "2026-03-08", label: "2026-W10" }]);
  // CONTROL: the next day, a Monday, is a new week — not the same one again.
  const monday = periodsFor("2026-03-09", "2026-03-09", "week");
  assert.equal(monday[0].start, "2026-03-09");
  assert.equal(monday[0].label, "2026-W11");
});

test("weeks crossing a year end carry the ISO week-year", () => {
  // Wed 2026-12-30 … Tue 2027-01-05. 2026 has 53 ISO weeks (1 Jan 2026 was a Thursday).
  const p = periodsFor("2026-12-30", "2027-01-05", "week");
  assert.deepEqual(p, [
    { start: "2026-12-28", end: "2027-01-03", label: "2026-W53" },
    { start: "2027-01-04", end: "2027-01-10", label: "2027-W01" },
  ]);
  // CONTROL: the week of Mon 2024-12-30 has its Thursday in 2025, so it is
  // 2025-W01 — labelling by the Monday's year would call it 2024-W53, which does
  // not exist.
  assert.equal(periodsFor("2024-12-31", "2024-12-31", "week")[0].label, "2025-W01");
});

test("quarters cross a year end and align to Jan / Apr / Jul / Oct", () => {
  const p = periodsFor("2026-11-15", "2027-02-01", "quarter");
  assert.deepEqual(p, [
    { start: "2026-10-01", end: "2026-12-31", label: "2026-Q4" },
    { start: "2027-01-01", end: "2027-03-31", label: "2027-Q1" },
  ]);
  // CONTROL: a mid-quarter month (May) starts the SECOND quarter, not a quarter of its own.
  assert.deepEqual(periodsFor("2026-05-20", "2026-05-20", "quarter")[0], {
    start: "2026-04-01",
    end: "2026-06-30",
    label: "2026-Q2",
  });
});

test("periods tile the span with no gap and no overlap, for every unit", () => {
  for (const unit of ["week", "month", "quarter"] as PeriodUnit[]) {
    const p = periodsFor("2025-06-11", "2027-08-19", unit);
    assert.ok(toDayIndex(p[0].start) <= toDayIndex("2025-06-11"), `${unit}: first period starts after from`);
    assert.ok(toDayIndex(p[p.length - 1].end) >= toDayIndex("2027-08-19"), `${unit}: last period ends before to`);
    for (let i = 1; i < p.length; i++) {
      assert.equal(toDayIndex(p[i].start), toDayIndex(p[i - 1].end) + 1, `${unit}: gap/overlap at ${p[i].label}`);
    }
    // CONTROL: labels are unique — two periods under one name is the ISO
    // week-year bug in another form.
    assert.equal(new Set(p.map((x) => x.label)).size, p.length, `${unit}: duplicate label`);
  }
});

test("periodsFor refuses a reversed span rather than answering 'nothing'", () => {
  assert.throws(() => periodsFor("2026-03-02", "2026-03-01", "month"), RangeError);
  // CONTROL: a single day is a legal span, and yields its one period.
  assert.equal(periodsFor("2026-03-01", "2026-03-01", "month").length, 1);
});

// ── timePhasedCost ───────────────────────────────────────────────────────────

const monthEnd = (accrual: Accrual) =>
  timePhasedCost(
    sheet([{ id: "a", fixed: 300, accrual }]),
    result(task("a", "2026-03-30", "2026-04-02")),
    [],
    "month",
  );

test("a fixed cost accrued at START lands in the start's month", () => {
  const t = monthEnd("start");
  near(byLabel(t.periods, "2026-03").amount, 300, "March");
  // CONTROL: nothing in April. Swapping start and finish moves all £300 here.
  near(byLabel(t.periods, "2026-04").amount, 0, "April");
});

test("a fixed cost accrued at FINISH lands in the finish's month", () => {
  const t = monthEnd("finish");
  near(byLabel(t.periods, "2026-04").amount, 300, "April");
  near(byLabel(t.periods, "2026-03").amount, 0, "March");
});

test("a PRORATED fixed cost splits by days either side of the boundary", () => {
  // Four days: 30, 31 March and 1, 2 April — £75 a day, £150 each side.
  const t = monthEnd("prorated");
  near(byLabel(t.periods, "2026-03").amount, 150, "March");
  near(byLabel(t.periods, "2026-04").amount, 150, "April");
});

test("⚠⚠ summary rows are excluded — by the engine's role AND by the sheet's parentId", () => {
  // The realistic case: the engine marked the parent a summary.
  const realistic = timePhasedCost(
    sheet([{ id: "p", fixed: 1000 }, { id: "c", parentId: "p", fixed: 400 }]),
    result(task("p", "2026-03-02", "2026-03-06", "summary"), task("c", "2026-03-02", "2026-03-06")),
    [],
    "month",
  );
  assert.equal(realistic.total, 400);

  // ⚠ The parentId case: a result that still calls the parent a TASK (stale, or
  // built before the child was indented). `rowCosts` would cost it; the sheet's
  // own hierarchy says it rolls up a child, so it must not be spread too.
  const byParentId = timePhasedCost(
    sheet([{ id: "p", fixed: 1000 }, { id: "c", parentId: "p", fixed: 400 }]),
    result(task("p", "2026-03-02", "2026-03-06"), task("c", "2026-03-02", "2026-03-06")),
    [],
    "month",
  );
  // CONTROL: 1400 is what counting the parent as a leaf gives.
  assert.equal(byParentId.total, 400);
  near(byParentId.periods[byParentId.periods.length - 1].cumulative, 400, "cumulative");
});

test("cumulative ends at the total, and the total is the Cost column's sum", () => {
  const s = sheet([
    { id: "a", fixed: 300, accrual: "start" },
    // Quantity cost — 12 × £25 = £300 — spread with the work regardless of accrual.
    { id: "b", qty: 12, rate: 25 },
    { id: "m", fixed: 50, accrual: "finish" },
  ]);
  const r = result(
    task("a", "2026-01-26", "2026-02-10"),
    task("b", "2026-02-20", "2026-04-15"),
    task("m", "2026-05-04", "2026-05-04", "milestone"),
  );
  const t = timePhasedCost(s, r, [], "month");

  assert.equal(t.total, 650);
  near(t.periods[t.periods.length - 1].cumulative, 650, "last cumulative");
  // Agrees with what the grid shows, row by row.
  const costOf = costOfFor(s, r, []);
  assert.equal(t.total, ["a", "b", "m"].reduce((sum, id) => sum + costOf(id)!, 0));
  // CONTROL: the running total is monotone and the amounts sum to it — a
  // cumulative that restarted per period would still end somewhere plausible.
  let run = 0;
  for (const p of t.periods) {
    run += p.amount;
    near(p.cumulative, run, `cumulative at ${p.label}`);
  }
  assert.deepEqual(t.periods.map((p) => p.label), ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05"]);
  near(byLabel(t.periods, "2026-05").amount, 50, "the milestone's £50");
});

test("timePhasedCost says why it is empty", () => {
  // ⚠ A FRESH result per call: `costMapFor` memoises on the result's identity,
  // so reusing one across differently-priced sheets reads the first sheet's costs.
  const r = () => result(task("a", "2026-03-02", "2026-03-06"));
  const off = timePhasedCost(sheet([{ id: "a", fixed: 100 }], { costingEnabled: false }), r(), [], "month");
  assert.deepEqual(off.notes, [CASHFLOW_NOTES.costingOff]);
  assert.equal(off.total, null);
  assert.deepEqual(off.periods, []);

  const noSchedule = timePhasedCost(sheet([{ id: "a", fixed: 100 }]), null, [], "month");
  assert.deepEqual(noSchedule.notes, [CASHFLOW_NOTES.noSchedule]);

  // ⚠ Unpriced is not £0 — `total` is null, not 0.
  const unpriced = timePhasedCost(sheet([{ id: "a" }]), r(), [], "month");
  assert.deepEqual(unpriced.notes, [CASHFLOW_NOTES.noCosts]);
  assert.equal(unpriced.total, null);

  // CONTROL: the same sheet priced has periods, a total and NO notes.
  const priced = timePhasedCost(sheet([{ id: "a", fixed: 100 }]), r(), [], "month");
  assert.deepEqual(priced.notes, []);
  assert.equal(priced.total, 100);
});

test("an indeterminate cost is flagged as a floor", () => {
  // A quantity with no unit rate — `rowCosts` marks it indeterminate.
  const t = timePhasedCost(
    sheet([{ id: "a", fixed: 100 }, { id: "b", qty: 10 }]),
    result(task("a", "2026-03-02", "2026-03-06"), task("b", "2026-03-02", "2026-03-06")),
    [],
    "month",
  );
  assert.deepEqual(t.indeterminate, ["b"]);
  assert.deepEqual(t.notes, [CASHFLOW_NOTES.indeterminate(1)]);
  assert.equal(t.total, 100);
});

// ── sCurve ───────────────────────────────────────────────────────────────────

const BASELINE = (rows: Record<string, { start: string; finish: string; cost: number | null }>) => ({
  schedule: { dataDate: null, primaryBaselineId: "bsl_1" },
  baselines: [{ id: "bsl_1", rows }],
});

test("⚠⚠ the baseline curve is spread over the BASELINE's dates, not the current ones", () => {
  // Planned in January, slipped to March.
  const s = sheet([{ id: "a", fixed: 600 }], BASELINE({ a: { start: "2026-01-05", finish: "2026-01-09", cost: 600 } }));
  const c = sCurve(s, result(task("a", "2026-03-02", "2026-03-06")), [], "month");

  assert.deepEqual(c.periods.map((p) => p.label), ["2026-01", "2026-02", "2026-03"]);
  near(byLabel(c.periods, "2026-01").baseline, 600, "baseline in January");
  near(byLabel(c.periods, "2026-03").planned, 600, "planned in March");
  // CONTROL: spreading the baseline over the CURRENT dates would put it in March.
  near(byLabel(c.periods, "2026-03").baseline, 0, "baseline in March");
  near(byLabel(c.periods, "2026-01").planned, 0, "planned in January");
  near(byLabel(c.periods, "2026-02").baselineCumulative, 600, "baseline cumulative holds");
  assert.equal(c.baselineTotal, 600);
  assert.equal(c.plannedTotal, 600);
});

test("the baseline curve is PRORATED even where the current row accrues at start", () => {
  // Baseline 30 Mar … 2 Apr: £150 each side. The current accrual (start) is not
  // the baseline's — a baseline stores a total, not an accrual.
  const s = sheet(
    [{ id: "a", fixed: 300, accrual: "start" }],
    BASELINE({ a: { start: "2026-03-30", finish: "2026-04-02", cost: 300 } }),
  );
  const c = sCurve(s, result(task("a", "2026-03-30", "2026-04-02")), [], "month");
  near(byLabel(c.periods, "2026-03").baseline, 150, "baseline March");
  near(byLabel(c.periods, "2026-04").baseline, 150, "baseline April");
  // CONTROL: the planned series on the same dates DOES honour the start accrual.
  near(byLabel(c.periods, "2026-03").planned, 300, "planned March");
});

/**
 * Two leaves under a summary, baselined, measured on 2026-03-31:
 *
 *   a  BAC £1000, 2026-03-02 … 2026-03-31 → fully planned by the data date
 *      Physical 30% → EV 300. Actual £400.
 *   b  BAC £500,  2026-04-01 … 2026-04-30 → nothing planned yet
 *      Physical 50% → EV 250. Actual £100.
 *   EV = 550 · AC = 500 · PV = 1000 · BAC = 1500
 */
const evSheet = (over: Partial<CashflowSheet> = {}) =>
  sheet(
    [
      { id: "p" },
      { id: "a", parentId: "p", fixed: 1000, physical: 30, actual: 400 },
      { id: "b", parentId: "p", fixed: 500, physical: 50, actual: 100 },
    ],
    {
      schedule: { dataDate: "2026-03-31", primaryBaselineId: "bsl_1" },
      baselines: [
        {
          id: "bsl_1",
          rows: {
            // ⚠ A summary's baseline cost is captured as null (`takeBaseline`
            // uses `costOfFor`, which has no entry for a summary).
            p: { start: "2026-03-02", finish: "2026-04-30", cost: null },
            a: { start: "2026-03-02", finish: "2026-03-31", cost: 1000 },
            b: { start: "2026-04-01", finish: "2026-04-30", cost: 500 },
          },
        },
      ],
      ...over,
    },
  );
const evResult = () =>
  result(
    task("p", "2026-03-02", "2026-04-30", "summary"),
    task("a", "2026-03-02", "2026-03-31"),
    task("b", "2026-04-01", "2026-04-30"),
  );

test("⚠⚠ EV and AC are single POINTS at the data date, equal to earned value's totals", () => {
  const s = evSheet();
  const c = sCurve(s, evResult(), [], "month");

  // Hand figures first.
  assert.deepEqual(c.earned, { date: "2026-03-31", value: 550 });
  assert.deepEqual(c.actual, { date: "2026-03-31", value: 500 });
  // …and the same numbers `cost.earnedValue` reports.
  const rolled = rollUpEarnedValue(["a", "b"].map((id) => earnedValueFor(s, id)));
  assert.equal(c.earned!.value, rolled.ev);
  assert.equal(c.actual!.value, rolled.ac);

  // CONTROL: no per-period earned or actual is fabricated — the periods carry
  // planned and baseline only, and the notes say why.
  for (const p of c.periods) {
    assert.ok(!("earned" in p) && !("actual" in p), `${p.label} carries a fabricated EV/AC value`);
  }
  assert.ok(c.notes.includes(CASHFLOW_NOTES.noHistory));
});

test("the baseline curve at the data date reads §8.5's PV", () => {
  const s = evSheet();
  const c = sCurve(s, evResult(), [], "month");
  const rolled = rollUpEarnedValue(["a", "b"].map((id) => earnedValueFor(s, id)));
  // The data date is 31 March, the end of the March period.
  near(byLabel(c.periods, "2026-03").baselineCumulative, 1000, "baseline cumulative at the data date");
  near(byLabel(c.periods, "2026-03").baselineCumulative, rolled.pv!, "equals rolled-up PV");
  // CONTROL: the summary's null baseline and its children are not both counted
  // — BAC is 1500, not 3000 or 1500 + anything.
  assert.equal(c.baselineTotal, 1500);
  near(c.periods[c.periods.length - 1].baselineCumulative, 1500, "ends at BAC");
  near(c.periods[c.periods.length - 1].plannedCumulative, 1500, "planned ends at total");
});

test("the periods reach the data date even when it lies after all the work", () => {
  const s = evSheet({ schedule: { dataDate: "2026-07-15", primaryBaselineId: "bsl_1" } });
  const c = sCurve(s, evResult(), [], "month");
  assert.equal(c.periods[c.periods.length - 1].label, "2026-07");
  // CONTROL: without the data date the chart would stop at April.
  const undated = sCurve(evSheet({ schedule: { dataDate: null, primaryBaselineId: "bsl_1" } }), evResult(), [], "month");
  assert.equal(undated.periods[undated.periods.length - 1].label, "2026-04");
});

test("notes: costing off returns nothing at all", () => {
  const c = sCurve(evSheet({ costingEnabled: false }), evResult(), [], "month");
  assert.deepEqual(c.notes, [CASHFLOW_NOTES.costingOff]);
  assert.deepEqual(c.periods, []);
  assert.equal(c.earned, null);
  assert.equal(c.actual, null);
  // CONTROL: the same sheet with costing on draws all four.
  const on = sCurve(evSheet(), evResult(), [], "month");
  assert.ok(on.periods.length > 0 && on.earned && on.actual && on.baselineTotal !== null && on.plannedTotal !== null);
  assert.deepEqual(on.notes, [CASHFLOW_NOTES.noHistory]);
});

test("notes: no baseline — baseline series is null, planned still drawn", () => {
  const c = sCurve(evSheet({ schedule: { dataDate: "2026-03-31", primaryBaselineId: null } }), evResult(), [], "month");
  assert.ok(c.notes.includes(CASHFLOW_NOTES.noBaseline));
  assert.equal(c.baselineTotal, null);
  assert.ok(c.periods.every((p) => p.baseline === null && p.baselineCumulative === null));
  // CONTROL: planned survives the missing baseline.
  assert.equal(c.plannedTotal, 1500);
  // No baseline means no budget, so nothing is earned — but actual cost stands.
  assert.equal(c.earned, null);
  assert.ok(c.notes.includes(CASHFLOW_NOTES.noEarned));
  assert.deepEqual(c.actual, { date: "2026-03-31", value: 500 });
});

test("notes: an uncosted baseline draws no baseline curve rather than a flat zero", () => {
  const s = sheet([{ id: "a", fixed: 100 }], BASELINE({ a: { start: "2026-03-02", finish: "2026-03-06", cost: null } }));
  const c = sCurve(s, result(task("a", "2026-03-02", "2026-03-06")), [], "month");
  assert.ok(c.notes.includes(CASHFLOW_NOTES.baselineUncosted));
  assert.equal(c.baselineTotal, null);
  assert.ok(c.periods.every((p) => p.baselineCumulative === null));
  // CONTROL: the "no baseline" note is a different reason and is NOT given.
  assert.ok(!c.notes.includes(CASHFLOW_NOTES.noBaseline));
});

test("notes: baseline cost for rows no longer leaves is named, with its amount", () => {
  // `gone` was deleted since the baseline. `p` was a leaf at capture (it has a
  // cost) and has since been decomposed into `c`, which was never baselined.
  const s = sheet(
    [{ id: "p" }, { id: "c", parentId: "p", fixed: 200 }, { id: "a", fixed: 100 }],
    BASELINE({
      a: { start: "2026-03-02", finish: "2026-03-06", cost: 100 },
      p: { start: "2026-03-02", finish: "2026-03-06", cost: 250 },
      gone: { start: "2026-03-02", finish: "2026-03-06", cost: 75 },
    }),
  );
  const r = result(task("p", "2026-03-02", "2026-03-06", "summary"), task("c", "2026-03-02", "2026-03-06"), task("a", "2026-03-02", "2026-03-06"));
  const c = sCurve(s, r, [], "month");
  assert.ok(c.notes.includes(CASHFLOW_NOTES.baselineExcluded(2, 325)), c.notes.join(" | "));
  // CONTROL: the curve itself carries only the leaf's £100.
  assert.equal(c.baselineTotal, 100);
});

test("notes: no data date — no EV or AC point, curves still drawn", () => {
  const c = sCurve(evSheet({ schedule: { dataDate: null, primaryBaselineId: "bsl_1" } }), evResult(), [], "month");
  assert.ok(c.notes.includes(CASHFLOW_NOTES.noDataDate));
  assert.equal(c.earned, null);
  assert.equal(c.actual, null);
  assert.equal(c.dataDate, null);
  // CONTROL: the time-independent series are unaffected.
  assert.equal(c.baselineTotal, 1500);
  assert.equal(c.plannedTotal, 1500);
});

test("notes: nothing physical and nothing actual — no EV point, no AC point", () => {
  const s = sheet(
    [{ id: "a", fixed: 100 }],
    {
      schedule: { dataDate: "2026-03-04", primaryBaselineId: "bsl_1" },
      baselines: [{ id: "bsl_1", rows: { a: { start: "2026-03-02", finish: "2026-03-06", cost: 100 } } }],
    },
  );
  const c = sCurve(s, result(task("a", "2026-03-02", "2026-03-06")), [], "month");
  assert.ok(c.notes.includes(CASHFLOW_NOTES.noEarned));
  assert.ok(c.notes.includes(CASHFLOW_NOTES.noActual));
  assert.equal(c.earned, null);
  assert.equal(c.actual, null);
  // CONTROL: a zero Physical is a measurement, not an absence — EV is a £0 point.
  const zero = sheet(
    [{ id: "a", fixed: 100, physical: 0, actual: 0 }],
    { schedule: s.schedule, baselines: s.baselines },
  );
  const z = sCurve(zero, result(task("a", "2026-03-02", "2026-03-06")), [], "month");
  assert.deepEqual(z.earned, { date: "2026-03-04", value: 0 });
  assert.deepEqual(z.actual, { date: "2026-03-04", value: 0 });
});

test("notes: EV's own coverage note is carried beside a partial EV point", () => {
  // `b` has no Physical, so the EV point covers only `a`.
  const s = sheet(
    [{ id: "a", fixed: 100, physical: 50 }, { id: "b", fixed: 100 }],
    {
      schedule: { dataDate: "2026-03-04", primaryBaselineId: "bsl_1" },
      baselines: [{
        id: "bsl_1",
        rows: {
          a: { start: "2026-03-02", finish: "2026-03-06", cost: 100 },
          b: { start: "2026-03-02", finish: "2026-03-06", cost: 100 },
        },
      }],
    },
  );
  const c = sCurve(s, result(task("a", "2026-03-02", "2026-03-06"), task("b", "2026-03-02", "2026-03-06")), [], "month");
  assert.deepEqual(c.earned, { date: "2026-03-04", value: 50 });
  assert.ok(c.notes.includes("1 of 2 rows have no budget or nothing earned, and are not in these totals."), c.notes.join(" | "));
});

test("notes: no costs, and no schedule — each series says why, the others survive", () => {
  const baselined = BASELINE({ a: { start: "2026-03-02", finish: "2026-03-06", cost: 100 } });

  const unpriced = sCurve(sheet([{ id: "a" }], baselined), result(task("a", "2026-03-02", "2026-03-06")), [], "month");
  assert.ok(unpriced.notes.includes(CASHFLOW_NOTES.noCosts));
  assert.equal(unpriced.plannedTotal, null);
  assert.ok(unpriced.periods.every((p) => p.planned === null && p.plannedCumulative === null));
  // CONTROL: the baseline still stands.
  assert.equal(unpriced.baselineTotal, 100);

  const unscheduled = sCurve(sheet([{ id: "a", fixed: 100 }], baselined), null, [], "month");
  assert.ok(unscheduled.notes.includes(CASHFLOW_NOTES.noSchedule));
  assert.equal(unscheduled.plannedTotal, null);
  assert.equal(unscheduled.baselineTotal, 100);
  assert.deepEqual(unscheduled.periods.map((p) => p.label), ["2026-03"]);
});

test("the indeterminate floor is noted on the S-curve too", () => {
  const c = sCurve(
    sheet([{ id: "a", fixed: 100 }, { id: "b", qty: 3 }]),
    result(task("a", "2026-03-02", "2026-03-06"), task("b", "2026-03-02", "2026-03-06")),
    [],
    "week",
  );
  assert.ok(c.notes.includes(CASHFLOW_NOTES.indeterminate(1)));
  assert.equal(c.plannedTotal, 100);
  assert.deepEqual(c.periods.map((p) => p.label), ["2026-W10"]);
});

test("⚠ a reversed baseline span still places its cost, on its start day", () => {
  // Not something the engine emits, but a baseline is stored data and a
  // hand-edited file can carry one. `accrue()` on it yields NO entries, which
  // would drop the money from the curve while keeping it in the total.
  const s = sheet([{ id: "a" }], BASELINE({ a: { start: "2026-03-10", finish: "2026-03-05", cost: 100 } }));
  const c = sCurve(s, result(task("a", "2026-03-02", "2026-03-06")), [], "month");
  assert.equal(c.baselineTotal, 100);
  // CONTROL: the curve ends where the total says it does.
  near(c.periods[c.periods.length - 1].baselineCumulative, 100, "baseline cumulative");
});

test("⚠ a reversed CURRENT span (defensive) lands on its start rather than vanishing or throwing", () => {
  // The engine does not emit finish < start; this pins the guard, not a real
  // schedule. Unguarded, `accrue()` at START indexes an empty list and throws.
  const t = timePhasedCost(
    sheet([{ id: "a", fixed: 100, accrual: "start" }]),
    result(task("a", "2026-03-10", "2026-03-05")),
    [],
    "month",
  );
  assert.equal(t.total, 100);
  // CONTROL: and the money is in the curve, not just the total.
  near(byLabel(t.periods, "2026-03").amount, 100, "March");
});

test("⚠ the notes' own words: one row HAS and IS and is IT, two rows HAVE and ARE and are THEM", () => {
  assert.equal(
    CASHFLOW_NOTES.indeterminate(1),
    "1 row has a cost that could not be fully computed (a missing rate or hours-per-day), so the planned figures are a floor.",
  );
  assert.equal(
    CASHFLOW_NOTES.indeterminate(2),
    "2 rows have a cost that could not be fully computed (a missing rate or hours-per-day), so the planned figures are a floor.",
  );
  assert.equal(
    CASHFLOW_NOTES.baselineExcluded(1, 100.004),
    "1 baselined row carrying 100 of baseline cost is not in the baseline curve — deleted since the baseline, or now a summary. Earned value's totals leave it out too, so the two agree.",
  );
  assert.equal(
    CASHFLOW_NOTES.baselineExcluded(2, 325.5),
    "2 baselined rows carrying 325.5 of baseline cost are not in the baseline curve — deleted since the baseline, or now a summary. Earned value's totals leave them out too, so the two agree.",
  );
});
