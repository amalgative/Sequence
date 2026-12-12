import { test } from "node:test";
import assert from "node:assert/strict";
import { BASELINE_COLUMNS, baselineCellValue, captureBaseline } from "./baseline";
import { createScheduleSheet } from "./factory";
import { SCHEDULE_SYSTEM_COLUMNS } from "./column";

const baseline = captureBaseline({
  id: "baseline_1",
  name: "Rev C — approved 2026-03-14",
  takenAt: "2026-03-14",
  partial: true, // `late` is covered; `never` deliberately is not
  rows: {
    late: { start: "2026-04-01", finish: "2026-04-10", durationDays: 8 },
    onPlan: { start: "2026-04-01", finish: "2026-04-10", durationDays: 8 },
    early: { start: "2026-04-01", finish: "2026-04-10", durationDays: 8 },
  },
});

const late = { start: "2026-04-03", finish: "2026-04-17" };
const onPlan = { start: "2026-04-01", finish: "2026-04-10" };
const early = { start: "2026-04-01", finish: "2026-04-06" };

test("all four variance columns are real system columns", () => {
  // They were declared in SCHEDULE_SYSTEM_COLUMNS long before anything created
  // or resolved them — a name with no column behind it. This asserts the two
  // lists agree, so the next one cannot be half-added the same way.
  for (const c of BASELINE_COLUMNS) {
    assert.ok(
      (SCHEDULE_SYSTEM_COLUMNS as readonly string[]).includes(c),
      `${c} is not a system column`,
    );
  }
  const sheet = createScheduleSheet("Programme");
  for (const c of BASELINE_COLUMNS) {
    const col = sheet.columns.find((x) => x.system === c);
    assert.ok(col, `a scheduled sheet has no ${c} column`);
    assert.equal(col!.hidden, true, `${c} should start hidden — nobody has baselined yet`);
  }
});

test("finish variance is calendar days, positive for late", () => {
  // 04-10 → 04-17 is a week late. In WORKING days it is five, and "five days
  // late" to a client who counts on a calendar starts an argument — §5.1 chose
  // calendar days for exactly this.
  assert.equal(baselineCellValue("finishVariance", "late", late, baseline), 7);
  assert.equal(baselineCellValue("startVariance", "late", late, baseline), 2);
});

test("early is negative, on plan is zero", () => {
  assert.equal(baselineCellValue("finishVariance", "early", early, baseline), -4);
  assert.equal(baselineCellValue("startVariance", "early", early, baseline), 0);
  assert.equal(baselineCellValue("finishVariance", "onPlan", onPlan, baseline), 0);
});

test("⚠ an unbaselined row is null, and null is NOT zero", () => {
  // The whole point of the column. Zero says "this row is running to the plan";
  // null says "we never said what this row was meant to do". A row the baseline
  // never covered reporting 0 is a false all-clear on a monthly report.
  for (const c of BASELINE_COLUMNS) {
    assert.equal(baselineCellValue(c, "never", late, baseline), null, `${c} claimed a value`);
  }
  // And with no baseline at all, nothing has a variance — not even a row that
  // plainly moved.
  for (const c of BASELINE_COLUMNS) {
    assert.equal(baselineCellValue(c, "late", late, undefined), null, `${c} without a baseline`);
  }
});

test("zero and null are distinguishable, not both falsy-blank", () => {
  // The bug this guards: `value || ""` renders 0 and null identically, and the
  // on-plan rows silently join the never-said ones.
  const zero = baselineCellValue("finishVariance", "onPlan", onPlan, baseline);
  const none = baselineCellValue("finishVariance", "never", onPlan, baseline);
  assert.equal(zero, 0);
  assert.equal(none, null);
  assert.notEqual(Object.is(zero, none), true);
});

test("the baseline date columns print what was promised, not what happened", () => {
  assert.equal(baselineCellValue("baselineStart", "late", late, baseline), "2026-04-01");
  assert.equal(baselineCellValue("baselineFinish", "late", late, baseline), "2026-04-10");
  // ⚠ Not the current dates — a "Baseline finish" column showing today's finish
  // is worse than no column, because it looks authoritative.
  assert.notEqual(baselineCellValue("baselineFinish", "late", late, baseline), late.finish);
});

test("a row with no current dates has no variance either", () => {
  // Unscheduled, not on time. Same rule as unbaselined, from the other side.
  assert.equal(baselineCellValue("finishVariance", "late", undefined, baseline), null);
});

test("an unknown system column resolves to null rather than guessing", () => {
  assert.equal(baselineCellValue("totalFloat", "late", late, baseline), null);
});
