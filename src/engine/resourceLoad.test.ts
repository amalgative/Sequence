/**
 * The resource-load reading the chart under the Gantt, the dashboard's widget and
 * `resource.load` draw — `engine/resourceLoad.ts` over `allocation.ts`'s `scheduleLoad`.
 *
 * ⚠⚠ **The fixture is the REAL worked example, scheduled by the engine**, with Blinding's
 * predecessor cleared so it starts beside Excavate — the probe's fixture, so a number here and
 * a bar on screen are the same number. By hand (Mon 5 Jan 2026 start, Mon–Fri weeks):
 *
 *   Excavate            Mon 5 – Fri 9 Jan     A. Mason 100%
 *   Blinding            Mon 5 – Tue 6 Jan     A. Mason 100%
 *   Rebar and formwork  Wed 7 – Wed 14 Jan    A. Mason 50%  (spans Sat 10 / Sun 11)
 *
 *   Mason by day: 5→200, 6→200, 7→150, 8→150, 9→150, 10→0, 11→0, 12→50, 13→50, 14→50.
 *   Over capacity (100%): 5, 6, 7, 8, 9 — five days. Person-days: 2+2+1.5×3+0.5×3 = 10.
 *
 * ⚠ Every test checks the fixture really loads what it claims first: an assertion about red
 * buckets on a programme with none passes whatever the code does.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LOAD_BLOCKERS,
  bucketEnd,
  bucketLabel,
  bucketStart,
  capacityRuns,
  leaveRuns,
  loadBlocker,
  programmeSpan,
  resourceLoad,
  type LoadBucket,
} from "./resourceLoad";
import { overAllocations, scheduleLoad } from "./allocation";
import { proposeLevelling } from "./levelling";
import { scheduleSheet } from "./bridge";
import { demoSheet } from "../model/factory";
import { AssignmentSchema, type AssignmentsByRow } from "../model/assignment";
import { CapacityStepSchema, ResourceSchema, type Resource } from "../model/resource";
import { newId } from "../model/ids";
import { toDayIndex } from "../model/dates";
import type { Sheet } from "../model";

const mason: Resource = ResourceSchema.parse({ id: "res_mason", kind: "person", name: "A. Mason" });
const crane: Resource = ResourceSchema.parse({ id: "res_crane", kind: "equipment", name: "Crane" });

const assign = (resourceId: string, over: Record<string, unknown> = {}) =>
  AssignmentSchema.parse({ id: newId("assignment"), resourceId, ...over });

/** The worked example with Blinding beside Excavate, and resourcing on. */
function overlapping(): { sheet: Sheet; id: (name: string) => string } {
  const base = demoSheet();
  const nameCol = base.columns[0].id;
  const pred = base.columns.find((c) => c.system === "predecessors")!.id;
  const id = (name: string) => String(base.rows.find((r) => r.cells[nameCol] === name)!.id);
  const rows = base.rows.map((r) => (String(r.id) === id("Blinding") ? { ...r, cells: { ...r.cells, [pred]: null } } : r));
  return { sheet: { ...base, rows, resourcingEnabled: true }, id };
}

function fixture(extra: (id: (n: string) => string) => AssignmentsByRow = () => ({})) {
  const { sheet, id } = overlapping();
  const assignments: AssignmentsByRow = {
    [id("Excavate")]: [assign(mason.id)],
    [id("Blinding")]: [assign(mason.id)],
    [id("Rebar and formwork")]: [assign(mason.id, { units: 50 })],
    ...extra(id),
  };
  const withA = { ...sheet, assignments };
  const result = scheduleSheet(withA)!;
  return { sheet: withA, assignments, result, id };
}

const byDate = (buckets: LoadBucket[]) => Object.fromEntries(buckets.map((b) => [b.start, b]));

test("⚠ the fixture is what the header says — dates, a weekend inside Rebar, and a real clash", () => {
  const { result, id } = fixture();
  const t = (n: string) => result.tasks.get(id(n))!;
  assert.deepEqual([t("Excavate").start, t("Excavate").finish], ["2026-01-05", "2026-01-09"]);
  assert.deepEqual([t("Blinding").start, t("Blinding").finish], ["2026-01-05", "2026-01-06"]);
  assert.deepEqual([t("Rebar and formwork").start, t("Rebar and formwork").finish], ["2026-01-07", "2026-01-14"]);
  assert.ok((t("Rebar and formwork").explanation?.nonWorkingDaysInSpan ?? []).includes("2026-01-10"), "Rebar spans no weekend");
});

test("⛔ daily load is assignments × units, on WORKING days only", () => {
  const { sheet, result } = fixture();
  const r = resourceLoad(result, sheet.assignments, [mason], { unit: "day" });
  assert.equal(r.series.length, 1);
  const d = byDate(r.series[0].buckets);
  const peaks = Object.fromEntries(Object.entries(d).map(([k, b]) => [k, b.peak]));
  assert.deepEqual(peaks, {
    "2026-01-05": 200,
    "2026-01-06": 200,
    "2026-01-07": 150,
    "2026-01-08": 150,
    "2026-01-09": 150,
    // ⚠ The weekend inside Rebar's span carries NOTHING — Rebar is on those days, the work is not.
    "2026-01-10": 0,
    "2026-01-11": 0,
    "2026-01-12": 50,
    "2026-01-13": 50,
    "2026-01-14": 50,
  });
  assert.equal(r.series[0].personDays, 10, "2 + 2 + 1.5 × 3 + 0.5 × 3");
  assert.equal(r.series[0].peak, 200);
  // Each row's share is its own units: the parts are the whole, by construction.
  const jan7 = d["2026-01-07"];
  assert.deepEqual(
    jan7.rows.map((x) => [x.atPeak, x.personDays]).sort(),
    [
      [100, 1],
      [50, 0.5],
    ].sort(),
  );
  assert.equal(
    jan7.rows.reduce((n, x) => n + x.atPeak, 0),
    jan7.peak,
  );
});

test("⛔ the range defaults to the loaded days, and a given range is laid out in full", () => {
  const { sheet, result } = fixture();
  assert.deepEqual(resourceLoad(result, sheet.assignments, [mason], { unit: "day" }).range, { from: "2026-01-05", to: "2026-01-14" });
  const wide = resourceLoad(result, sheet.assignments, [mason], { unit: "day", from: "2026-01-01", to: "2026-01-31" });
  assert.equal(wide.series[0].buckets.length, 31, "every day of the range has a bucket, idle or not");
  assert.equal(byDate(wide.series[0].buckets)["2026-01-02"].peak, 0);
});

test("⚠ a ONE-DAY range is a range — one bucket, not 'nothing to chart'", () => {
  // Mutation sweep 2026-10-06: from = to sits ON the refusal's boundary.
  const { sheet, result } = fixture();
  const one = resourceLoad(result, sheet.assignments, [mason], { unit: "day", from: "2026-01-05", to: "2026-01-05" });
  assert.deepEqual(one.range, { from: "2026-01-05", to: "2026-01-05" });
  assert.equal(one.series[0].buckets.length, 1);
  assert.equal(resourceLoad(result, sheet.assignments, [mason], { unit: "day", from: "2026-01-06", to: "2026-01-05" }).range, null, "control: backwards is nothing");
});

test("⛔ a date sub-range is respected — Excavate on 7–8 Jan only loads 7 and 8", () => {
  const { sheet, result, id } = fixture();
  const assignments = { ...sheet.assignments, [id("Excavate")]: [assign(mason.id, { from: "2026-01-07", to: "2026-01-08" })] };
  const d = byDate(resourceLoad(result, assignments, [mason], { unit: "day" }).series[0].buckets);
  assert.equal(d["2026-01-05"].peak, 100, "Excavate's sub-range starts on the 7th; only Blinding is here");
  assert.equal(d["2026-01-07"].peak, 150);
  assert.equal(d["2026-01-08"].peak, 150);
  assert.equal(d["2026-01-09"].peak, 50, "and ends on the 8th; only Rebar is here");
});

test("⚠ units: a headcount is 100 a head; hours convert by the resource's hours per day — or are indeterminate", () => {
  const { sheet, result, id } = fixture();
  const solo = { [id("Excavate")]: [assign(mason.id, { units: 2, unitKind: "headcount" })] };
  assert.equal(resourceLoad(result, solo, [mason], { unit: "day" }).series[0].peak, 200);

  const hourly: Resource = ResourceSchema.parse({ ...mason, capacity: [CapacityStepSchema.parse({ from: null, hoursPerDay: 8 })] });
  const hours = { [id("Excavate")]: [assign(mason.id, { units: 4, unitKind: "hours" })] };
  assert.equal(resourceLoad(result, hours, [hourly], { unit: "day" }).series[0].peak, 50, "4 h of an 8 h day");

  // No hours per day: the day is a floor, flagged, and NEVER red.
  const floor = { [id("Excavate")]: [assign(mason.id, { units: 40, unitKind: "hours" })], [id("Blinding")]: [assign(mason.id, { units: 150 })] };
  const s = resourceLoad(result, floor, [mason], { unit: "day" }).series[0];
  const jan5 = byDate(s.buckets)["2026-01-05"];
  assert.equal(jan5.indeterminateDays, 1);
  assert.equal(jan5.peak, 150, "the determinable part");
  assert.equal(jan5.over, false, "a day that cannot be measured is not called over capacity");
  void sheet;
});

test("⛔ the capacity line follows the profile, steps where it changes, and a period takes its LOWEST day", () => {
  const { sheet, result } = fixture();
  const halfFrom8th: Resource = ResourceSchema.parse({
    ...mason,
    capacity: [
      CapacityStepSchema.parse({ from: null, percent: 100 }),
      CapacityStepSchema.parse({ from: "2026-01-08", percent: 50 }),
    ],
  });
  const s = resourceLoad(result, sheet.assignments, [halfFrom8th], { unit: "day" }).series[0];
  assert.deepEqual(
    s.capacity.map((c) => [c.start, c.end, c.capacity]),
    [
      ["2026-01-05", "2026-01-07", 100],
      ["2026-01-08", "2026-01-14", 50],
    ],
  );
  const d = byDate(s.buckets);
  assert.equal(d["2026-01-07"].capacity, 100);
  assert.equal(d["2026-01-08"].capacity, 50);
  // Rebar's 50% on the 12th meets a 50% capacity — at capacity, not over.
  assert.equal(d["2026-01-12"].over, false);
  assert.equal(d["2026-01-08"].over, true);
  const week = resourceLoad(result, sheet.assignments, [halfFrom8th], { unit: "week" }).series[0].buckets[0];
  assert.equal(week.capacity, 50, "the week holding the step takes the lower figure");
  // ⚠ And the other direction: a resource that GROWS mid-week still has the smaller figure for
  // that week — the lowest day, not the last day (the falling case above cannot tell them apart).
  const doubledFrom8th: Resource = ResourceSchema.parse({
    ...mason,
    capacity: [CapacityStepSchema.parse({ from: null, percent: 50 }), CapacityStepSchema.parse({ from: "2026-01-08", percent: 100 })],
  });
  assert.equal(resourceLoad(result, sheet.assignments, [doubledFrom8th], { unit: "week" }).series[0].buckets[0].capacity, 50);
  // No profile at all: one full-time unit, the engine's default.
  assert.deepEqual(capacityRuns(mason, { from: "2026-01-05", to: "2026-01-06" }).map((c) => c.capacity), [100]);
});

test("⛔⛔ a red bucket IS a day levelling would resolve — the same list, not a second reading", () => {
  /**
   * ⚠ The control that matters: a clash on a row that SPANS A WEEKEND. Crane is on Rebar twice at
   * 60%, so 120% on every day Rebar runs. Levelling's old reading (`dailyLoad(…, {})`, every day
   * working) called Saturday 10 and Sunday 11 over-allocated; the chart never would. Equal lists
   * are only possible because both now call `scheduleLoad`.
   */
  const { sheet: unstarted, id } = fixture((n) => ({
    [n("Rebar and formwork")]: [assign(mason.id, { units: 50 }), assign(crane.id, { units: 60 }), assign(crane.id, { units: 60 })],
  }));
  // ⚠ Every clashing row STARTED (an actual start on its own start day): levelling never moves a
  // row that is underway, so it can move nothing and every over-allocated day comes back
  // unresolved — the whole of its list.
  const actual = unstarted.columns.find((c) => c.system === "actualStart")!.id;
  const startedOn = new Map([
    [id("Excavate"), "2026-01-05"],
    [id("Blinding"), "2026-01-05"],
    [id("Rebar and formwork"), "2026-01-07"],
  ]);
  const sheet = {
    ...unstarted,
    rows: unstarted.rows.map((r) => (startedOn.has(String(r.id)) ? { ...r, cells: { ...r.cells, [actual]: startedOn.get(String(r.id))! } } : r)),
  };
  const result = scheduleSheet(sheet)!;
  assert.equal(result.tasks.get(id("Excavate"))!.start, "2026-01-05", "fixture: starting the rows moved nothing");
  const pool = [mason, crane];
  const p = proposeLevelling(sheet, sheet.assignments, pool, { withinFloatOnly: false });
  assert.equal(p.moves.length, 0, "fixture: levelling should be unable to move a started row");
  const levelling = p.unresolved.map((u) => `${u.resourceId} ${u.date}`).sort();
  assert.ok(levelling.length > 0, "fixture: levelling sees no clash, so this test could not fail");

  for (const unit of ["day", "week", "month"] as const) {
    const chart = resourceLoad(result, sheet.assignments, pool, { unit })
      .series.flatMap((s) => s.buckets.flatMap((b) => b.overDays.map((d) => `${s.resourceId} ${d}`)))
      .sort();
    assert.deepEqual(chart, levelling, `by ${unit}, the chart's red days are levelling's`);
  }
  assert.ok(!levelling.includes(`${crane.id} 2026-01-10`), "a Saturday is never over-allocated");
  assert.ok(levelling.includes(`${crane.id} 2026-01-12`), "control: the Monday after it is");
  void id;
});

test("⛔ a bucket is red exactly when it holds an over-allocated day", () => {
  const { sheet, result } = fixture();
  for (const unit of ["day", "week", "month"] as const) {
    for (const b of resourceLoad(result, sheet.assignments, [mason], { unit, from: "2026-01-01", to: "2026-02-28" }).series[0].buckets) {
      assert.equal(b.over, b.overDays.length > 0, `${unit} ${b.start}`);
    }
  }
  const over = overAllocations(scheduleLoad(result, sheet.assignments, [mason])).map((o) => o.date);
  assert.deepEqual(over, ["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09"]);
});

test("⛔ weekly and monthly buckets fold the days: peak, person-days, over days, and the rows off the peak day", () => {
  const { sheet, result, id } = fixture();
  const weeks = resourceLoad(result, sheet.assignments, [mason], { unit: "week" }).series[0].buckets;
  assert.deepEqual(
    weeks.map((w) => [w.start, w.end]),
    [
      ["2026-01-05", "2026-01-11"],
      ["2026-01-12", "2026-01-18"],
    ],
    "Monday weeks",
  );
  const [w1, w2] = weeks;
  assert.equal(w1.peak, 200);
  assert.equal(w1.peakDate, "2026-01-05");
  assert.equal(w1.personDays, 8.5, "2 + 2 + 1.5 × 3");
  assert.deepEqual(w1.overDays, ["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09"]);
  assert.equal(w2.peak, 50);
  assert.equal(w2.over, false);
  assert.equal(w2.personDays, 1.5);
  // ⚠ Rebar is not on the peak day (the 5th) but it loads the week — listed, not lost.
  const rebar = w1.rows.find((r) => r.rowId === id("Rebar and formwork"))!;
  assert.deepEqual([rebar.atPeak, rebar.personDays], [0, 1.5]);
  assert.deepEqual(
    w1.rows.map((r) => [r.rowId, r.personDays]),
    [
      [id("Excavate"), 5],
      [id("Blinding"), 2],
      [id("Rebar and formwork"), 1.5],
    ],
    "most person-days first: Excavate 5, Blinding 2, Rebar 1.5",
  );

  const sunday = resourceLoad(result, sheet.assignments, [mason], { unit: "week", weekStart: "sunday" }).series[0].buckets;
  assert.deepEqual([sunday[0].start, sunday[0].end], ["2026-01-04", "2026-01-10"], "a Sunday week starts on the 4th");

  const months = resourceLoad(result, sheet.assignments, [mason], { unit: "month" }).series[0].buckets;
  assert.equal(months.length, 1);
  assert.deepEqual([months[0].start, months[0].end, months[0].peak, months[0].personDays], ["2026-01-01", "2026-01-31", 200, 10]);
  assert.equal(months[0].overDays.length, 5);
});

test("⚠ bucket boundaries — weeks by the person's first day, months by the calendar, a leap February", () => {
  const d = (s: string) => toDayIndex(s);
  assert.equal(bucketStart("week", d("2026-01-07")), d("2026-01-05"));
  assert.equal(bucketStart("week", d("2026-01-07"), "sunday"), d("2026-01-04"));
  assert.equal(bucketEnd("week", d("2026-01-05")), d("2026-01-11"));
  assert.equal(bucketStart("month", d("2028-02-17")), d("2028-02-01"));
  assert.equal(bucketEnd("month", d("2028-02-01")), d("2028-02-29"));
  assert.equal(bucketEnd("month", d("2026-12-01")), d("2026-12-31"), "December rolls into the next year");
  assert.equal(bucketStart("day", d("2026-01-07")), d("2026-01-07"));
  assert.equal(bucketLabel("week", "2026-01-05"), "w/c 5 Jan");
  assert.equal(bucketLabel("month", "2026-01-01"), "Jan 2026");
  assert.equal(bucketLabel("day", "2026-03-09"), "9 Mar");
});

test("⚠ which resources: those the sheet assigns, in pool order — including one this workspace cannot name", () => {
  const { sheet, result, id } = fixture((n) => ({ [n("Cure")]: [assign("res_elsewhere")] }));
  const r = resourceLoad(result, sheet.assignments, [crane, mason], { unit: "week" });
  assert.deepEqual(r.series.map((s) => [s.resourceId, s.name]), [
    [mason.id, "A. Mason"],
    ["res_elsewhere", null],
  ], "Crane is in the pool but unassigned, so it is not charted; the unknown resource is");
  const only = resourceLoad(result, sheet.assignments, [crane, mason], { unit: "week", resourceIds: [crane.id] });
  assert.equal(only.range, null, "asked for Crane alone, which loads nothing: no range, no chart");
  void id;
});

test("⛔ nothing to chart is SAID, with how to get there — never an empty chart", () => {
  const { sheet, result, id } = fixture();
  assert.equal(loadBlocker({ ...sheet, resourcingEnabled: false }, [mason], result), LOAD_BLOCKERS.resourcingOff);
  assert.match(LOAD_BLOCKERS.resourcingOff, /Resources panel/);
  assert.match(LOAD_BLOCKERS.resourcingOff, /Resourcing on this project/);
  assert.equal(loadBlocker(sheet, [mason], null), LOAD_BLOCKERS.noSchedule);
  assert.equal(loadBlocker({ ...sheet, assignments: {} }, [], result), LOAD_BLOCKERS.noResources);
  assert.equal(loadBlocker({ ...sheet, assignments: {} }, [mason], result), LOAD_BLOCKERS.noAssignments);
  // A row whose assignment list has been emptied is not an assignment.
  assert.equal(loadBlocker({ ...sheet, assignments: { [id("Excavate")]: [] } }, [mason], result), LOAD_BLOCKERS.noAssignments);
  assert.match(LOAD_BLOCKERS.noAssignments, /Assign to row/);
  // Only the summary is assigned — it carries no load.
  const summaryId = String(sheet.rows[0].id);
  assert.equal(result.tasks.get(summaryId)?.role, "summary", "fixture: row 1 is the summary");
  assert.equal(loadBlocker({ ...sheet, assignments: { [summaryId]: [assign(mason.id)] } }, [mason], result), LOAD_BLOCKERS.nothingToDo);
  assert.equal(loadBlocker(sheet, [mason], result), null, "control: the fixture itself has load");
  void id;
});

test("⚠ the programme's span is its work rows' first start to last finish", () => {
  const { result } = fixture();
  assert.deepEqual(programmeSpan(result), { from: "2026-01-05", to: "2026-01-27" });
});

test("⚠ the programme's span skips SUMMARIES, and one work row on one day is a span of that day", () => {
  // Mutation sweep 2026-10-06: a summary wider than its work (or alone) must not set the span.
  const t = (role: string, startDay: number, finishDay: number) => ({ role, startDay, finishDay });
  const fake = (tasks: [string, ReturnType<typeof t>][]) => ({ tasks: new Map(tasks) }) as unknown as Parameters<typeof programmeSpan>[0];
  const day = toDayIndex("2026-01-05");
  assert.deepEqual(programmeSpan(fake([["s", t("summary", day - 10, day + 10)], ["a", t("task", day, day + 2)]])), { from: "2026-01-05", to: "2026-01-07" });
  assert.deepEqual(programmeSpan(fake([["m", t("milestone", day, day)]])), { from: "2026-01-05", to: "2026-01-05" });
  assert.equal(programmeSpan(fake([["s", t("summary", day, day + 3)]])), null, "only a summary: no work, no span");
});

/**
 * ⚠ Pinned by the 0.6.5 mutation sweep. A person's leave as RUNS: consecutive days are one run, a
 * day back at work splits them, and a leave day ON the range's last day is still drawn. The people
 * calendar is a stub so the runs are the only thing under test.
 */
test("leaveRuns: consecutive days are ONE run, a gap splits them, and the range's last day counts", () => {
  const off = new Set(["2026-03-03", "2026-03-04", "2026-03-05", "2026-03-09", "2026-03-13"].map(toDayIndex));
  const people = { works: () => undefined, hours: () => undefined, onLeave: (_id: string, d: number) => off.has(d) };
  const runs = leaveRuns("res_x", { from: "2026-03-02", to: "2026-03-13" }, people);
  assert.deepEqual(
    runs.map((r) => [r.start, r.end]),
    [
      ["2026-03-03", "2026-03-05"],
      ["2026-03-09", "2026-03-09"],
      ["2026-03-13", "2026-03-13"],
    ],
  );
  assert.deepEqual(leaveRuns("res_x", { from: "2026-03-02", to: "2026-03-13" }, null), [], "no calendars, no leave");
});
