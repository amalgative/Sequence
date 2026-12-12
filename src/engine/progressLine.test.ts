import { test } from "node:test";
import assert from "node:assert/strict";
import { progressLine } from "./progressLine";
import { DEFAULT_CALENDAR, WorkingCalendar } from "./calendar/calendar";
import { toDayIndex, fromDayIndex } from "../model/dates";
import type { TaskResult } from "./schedule/types";

// A Mon–Fri calendar over 2026, which is the whole point: every assertion below
// is in WORKING days, so a deviation that crosses a weekend must not gain two.
const CAL = new WorkingCalendar(
  DEFAULT_CALENDAR,
  toDayIndex("2025-12-01"),
  toDayIndex("2027-12-31"),
);

const calendarFor = () => CAL;

/** 2026-01-05 is a Monday. */
const MON = "2026-01-05";

function task(over: Partial<TaskResult> & Pick<TaskResult, "id">): TaskResult {
  const start = over.start ?? MON;
  const finish = over.finish ?? "2026-01-16";
  return {
    start,
    finish,
    /**
     * ⚠⚠ DERIVED FROM THE DATES ABOVE, never passed in separately. `startDay`
     * and `start` are the same moment expressed twice, and a fixture that let
     * them disagree could assert a result the engine can never produce — which
     * is worse than no fixture, because it would pass.
     */
    startDay: toDayIndex(start),
    finishDay: toDayIndex(finish),
    earlyStart: MON,
    earlyFinish: "2026-01-16",
    lateStart: MON,
    lateFinish: "2026-01-16",
    totalFloat: 0,
    freeFloat: 0,
    critical: true,
    status: "notStarted",
    remainingDays: 10,
    percentCompleteDuration: 0,
    role: "task",
    explanation: {} as TaskResult["explanation"],
    ...over,
  };
}

const run = (results: TaskResult[], dataDate: string) =>
  progressLine({
    rows: results.map((r) => ({ id: r.id, result: r })),
    dataDate,
    calendarFor,
  });

test("an on-plan programme draws a STRAIGHT line at the data date", () => {
  // The property the whole rule exists for: a straight line means on plan, so
  // every kink is worth looking at. Complete, not-yet-due, and exactly-on-track
  // rows must all sit on the data date.
  const dataDate = "2026-01-12"; // the Monday after; 5 working days elapsed
  const points = run(
    [
      task({ id: "done", status: "complete", percentCompleteDuration: 100 }),
      task({ id: "future", start: "2026-01-19", finish: "2026-01-23" }),
      // 10 working days Mon 5th–Fri 16th; 5 done by the 12th is exactly on track.
      task({ id: "onTrack", status: "inProgress", percentCompleteDuration: 50 }),
    ],
    dataDate,
  );

  assert.deepEqual(
    points.map((p) => fromDayIndex(p.day)),
    [dataDate, dataDate, dataDate],
  );
  assert.deepEqual(points.map((p) => p.deviationDays), [0, 0, 0]);
});

test("a row that should have started deviates LEFT to its start", () => {
  // §4.7's "deviating left for behind", and the case people actually scan for.
  const points = run([task({ id: "late" })], "2026-01-09");
  assert.equal(fromDayIndex(points[0].day), MON, "the line falls back to the start");
  assert.equal(points[0].deviationDays, -4, "four WORKING days behind");
});

test("an in-progress row behind plan deviates left, in working days", () => {
  // 10 working days Mon 5th – Fri 16th. By Mon 12th five are elapsed; 20% done
  // is two days of work, so the front sits on Wed 7th — three working days back.
  //
  // ⚠ The weekend is the point. Wed 7th to Mon 12th is FIVE calendar days and
  // three working ones; a deviation reported in calendar days would count the
  // Sat and Sun and overstate the delay by two.
  const points = run(
    [task({ id: "behind", status: "inProgress", percentCompleteDuration: 20 })],
    "2026-01-12",
  );
  assert.equal(fromDayIndex(points[0].day), "2026-01-07");
  assert.equal(points[0].deviationDays, -3, "three WORKING days, not five calendar ones");
});

test("a row ahead of plan deviates RIGHT — §4.7 requires both directions", () => {
  // ⚠ The control for the whole "outstanding work" rule. It would be easy to
  // write a version that can only ever report lateness, and it would look
  // entirely correct on a late programme.
  //
  // 80% of ten days is eight days done by Mon 12th, when only five have elapsed.
  const points = run(
    [task({ id: "ahead", status: "inProgress", percentCompleteDuration: 80 })],
    "2026-01-12",
  );
  assert.equal(fromDayIndex(points[0].day), "2026-01-15");
  assert.equal(points[0].deviationDays, 3, "three working days ahead — 8 done against 5 elapsed");
});

test("a task due to start ON the data date has not failed to start", () => {
  // The off-by-one that would put a red kink against every task starting today.
  const points = run([task({ id: "today", start: "2026-01-12" })], "2026-01-12");
  assert.equal(points[0].deviationDays, 0);
});

test("a COMPLETE row sits on the line even if it finished long ago", () => {
  // The rejected literal reading would deviate it far left and read as the most
  // desperately late row on the job.
  const points = run(
    [task({ id: "old", status: "complete", percentCompleteDuration: 100, finish: "2026-01-06" })],
    "2026-02-02",
  );
  assert.equal(fromDayIndex(points[0].day), "2026-02-02");
  assert.equal(points[0].deviationDays, 0, "finished is not behind");
});

test("summaries are skipped, exactly as the CPM passes skip them", () => {
  // §4.8 makes a summary's percentage a duration-weighted rollup of its
  // children, so plotting it draws the same information twice and hangs a
  // deviation on a row that does no work.
  const points = run(
    [
      task({ id: "sum", role: "summary", status: "inProgress", percentCompleteDuration: 20 }),
      task({ id: "child", status: "inProgress", percentCompleteDuration: 20 }),
    ],
    "2026-01-12",
  );
  assert.deepEqual(points.map((p) => p.rowId), ["child"]);
});

test("a row with no engine result is skipped rather than plotted at zero", () => {
  const points = progressLine({
    rows: [{ id: "ghost", result: undefined }],
    dataDate: "2026-01-12",
    calendarFor,
  });
  assert.deepEqual(points, []);
});

test("a progress front past the calendar's window degrades instead of throwing", () => {
  // ⚠ `addWorkingDays` throws a RangeError past its compiled window, and a throw
  // in here takes the whole timeline down with it. A bad imported percentage on
  // a very long task reaches this.
  const narrow = new WorkingCalendar(
    { ...DEFAULT_CALENDAR, id: "narrow", name: "Narrow" },
    toDayIndex("2026-01-01"),
    toDayIndex("2026-01-20"),
  );
  assert.throws(
    () => narrow.addWorkingDays(toDayIndex(MON), 5000),
    RangeError,
    "the control — this is the throw being defended against",
  );

  const points = progressLine({
    rows: [
      {
        id: "huge",
        result: task({
          id: "huge",
          status: "inProgress",
          percentCompleteDuration: 50,
          finish: "2030-01-01",
        }),
      },
    ],
    dataDate: "2026-01-12",
    calendarFor: () => narrow,
  });
  assert.equal(points.length, 1, "the row still plots");
  assert.equal(Number.isFinite(points[0].day), true);
});

/* -- six surviving mutants, 2026-09-17 ------------------------------------- */

/**
 * ⛔⛔ THE SWEEP RETURNED **6 OF 14** — 43%, the second-richest file today, and
 * every one of them a boundary in §4.7's progress line:
 *
 * ```
 * :80   start >= dataDay   → `>`    a row due to start TODAY reads as failed to start
 * :91   total <= 0         → `<`    a zero-length span divides by nothing
 * :94   done <= 0          → `<`    zero progress is treated as some
 * :95   done >= total      → `>`    a row at 100% stops short of its finish
 * :118  b - a + 1          → `+ 2`  the no-calendar day count, inclusive by one
 * :122  b - a + 1          → `+ 2`  the same count on the throwing-calendar path
 * ```
 *
 * ⚠⚠ The line is DRAWN, so none of these produces an error — they move the front
 * of a progress line by a day or a task, on a chart somebody reads to decide
 * whether a job is behind. The existing tests check direction (left, right,
 * straight) and never the exact day at an edge.
 */

test("⛔⛔ ZERO PROGRESS SITS AT THE START, and 100% SITS AT THE FINISH", () => {
  /*
   * `done <= 0 → start` and `done >= total → finish` are the two ends of the
   * in-progress case. `<` lets a zero-progress row fall through to a calendar
   * walk of zero days — the same answer by luck — while `>` stops a finished row
   * one day short of its own finish, which reads as "nearly done" forever.
   */
  const at0 = run([task({ id: "a", status: "inProgress", percentCompleteDuration: 0 })], "2026-01-12");
  const at100 = run([task({ id: "a", status: "inProgress", percentCompleteDuration: 100 })], "2026-01-12");

  assert.equal(at0[0].day, toDayIndex(MON), "0% sits on the row's start");
  assert.equal(at100[0].day, toDayIndex("2026-01-16"), "⛔ 100% sits on the row's FINISH, not a day before");

  // ⚠ The control: a midpoint must be neither end, or both assertions are
  // satisfied by a function that always returns the start.
  const mid = run([task({ id: "a", status: "inProgress", percentCompleteDuration: 50 })], "2026-01-12");
  assert.ok(
    mid[0].day > toDayIndex(MON) && mid[0].day < toDayIndex("2026-01-16"),
    `50% sits between the ends, got ${mid[0].day}`,
  );
});

test("⛔⛔ A ROW DUE TO START TODAY HAS NOT FAILED TO START", () => {
  /*
   * `start >= dataDay` — the equality is the case. With `>`, a row starting ON
   * the data date deviates LEFT to its own start, which says "this should have
   * begun and has not" about work due to begin today.
   * ⚠ There is a test above for this; it is kept and this one pins the
   * NEIGHBOURS, because one sample at the edge cannot show where the edge is.
   */
  const day = (d: string) => run([task({ id: "a", start: d, finish: "2026-01-30" })], "2026-01-12")[0].day;
  assert.equal(day("2026-01-12"), toDayIndex("2026-01-12"), "⛔ starting TODAY is on the line");
  assert.equal(day("2026-01-13"), toDayIndex("2026-01-12"), "starting tomorrow is on the line");
  assert.equal(day("2026-01-09"), toDayIndex("2026-01-09"), "⚠ starting last Friday and not started deviates left");
});

test("⛔⛔ A ROW ON NON-WORKING DAYS — where three of these boundaries actually live", () => {
  /*
   * ⚠⚠ THE FIXTURES ABOVE ALL SIT ON WEEKDAYS, which is why half this file's
   * mutants survived them. Measured on the default calendar:
   *   `addWorkingDays(Saturday, 0)` → **Monday**, not Saturday
   *   `countWorkingDays(Saturday, Saturday)` → **0**
   * Both boundaries need a row the weekend touches.
   *
   * ⛔ `done <= 0 → start` vs `<`: at zero progress the mutant falls through to a
   * zero-day calendar walk, which SNAPS a Saturday start forward to Monday — the
   * progress front lands two days after the work it represents.
   */
  const SAT = "2026-01-10";
  const zeroOnSaturday = run(
    [task({ id: "a", start: SAT, finish: "2026-01-23", status: "inProgress", percentCompleteDuration: 0 })],
    "2026-01-16",
  );
  assert.equal(
    zeroOnSaturday[0].day,
    toDayIndex(SAT),
    "⛔ zero progress sits on the row's own start, even when that is a non-working day",
  );

  /*
   * ⛔ `total <= 0 → dataDay` vs `<`: a row whose whole span is non-working has
   * zero working days in it. The mutant divides nothing and returns the START
   * instead of the data date, deviating a row that cannot have fallen behind
   * because there was never any working time in it.
   */
  const weekendOnly = run(
    [task({ id: "a", start: SAT, finish: "2026-01-11", status: "inProgress", percentCompleteDuration: 50 })],
    "2026-01-16",
  );
  assert.equal(
    weekendOnly[0].day,
    toDayIndex("2026-01-16"),
    "⛔ a span with no working days in it sits on the data date",
  );
});

test("⛔⛔ WITHOUT A CALENDAR, AND BEYOND ONE, THE DAY COUNT IS INCLUSIVE", () => {
  /*
   * `count()` degrades to `b - a + 1` twice — once when there is no calendar at
   * all, and once when the calendar THROWS because the span escaped its compiled
   * window. Both were `+ 1 → + 2` survivors: every duration one day too long, so
   * the progress front lands short on every row that takes either path.
   *
   * ⚠ Both paths are exercised, because they are two copies of the same
   * arithmetic and a test of one says nothing about the other.
   */
  const noCal = progressLine({
    rows: [{ id: "a", result: task({ id: "a", start: MON, finish: "2026-01-16", status: "inProgress", percentCompleteDuration: 50 }) }],
    dataDate: "2026-01-12",
    calendarFor: () => undefined,
  });
  // 2026-01-05 → 2026-01-16 inclusive is 12 plain days; half of 12 is 6; start + 6.
  assert.equal(noCal[0].day, toDayIndex(MON) + 6, `no calendar: plain inclusive days, got ${noCal[0].day}`);

  /*
   * ⚠ Beyond the compiled window the calendar throws and `count`/`advance` fall
   * back to the same plain arithmetic. CAL covers 2025-12-01 → 2027-12-31.
   */
  const beyond = run(
    [task({ id: "a", start: "2030-01-07", finish: "2030-01-18", status: "inProgress", percentCompleteDuration: 50 })],
    "2030-01-14",
  );
  assert.equal(
    beyond[0].day,
    toDayIndex("2030-01-07") + 6,
    `outside the window it degrades to the same inclusive count, got ${beyond[0].day}`,
  );
});
