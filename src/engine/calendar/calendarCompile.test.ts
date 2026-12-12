/**
 * The compiled calendar, day for day, against the definition it is compiled from.
 *
 * ⚠ `WorkingCalendar`'s constructor lays the week's pattern down, the exceptions over it, then
 * counts — three flat passes, because the engine compiles a window of ~290,000 days per calendar
 * on every recalculation of a 10,000-row programme. This file holds the shortcut to the plain
 * definition: a day is working when its exception says so, and otherwise when its weekday is in
 * the list. `isWorking` and the running count are compared for EVERY day of the window.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { WorkingCalendar, type CalendarDef } from "./calendar";
import { dayOfWeek, fromDayIndex, toDayIndex, WEEKDAY_NAMES, type DayIndex } from "../../model/dates";
import { scheduleSheet } from "../bridge";
import { largeSchedule } from "../../../test/perf/largeSchedule";

/** The definition, one day at a time — what the compiled arrays must agree with. */
function definedWorking(def: CalendarDef, day: DayIndex): boolean {
  let verdict: boolean | undefined;
  for (const e of def.exceptions ?? []) if (toDayIndex(e.date) === day) verdict = e.working;
  return verdict ?? def.workdays.includes(WEEKDAY_NAMES[dayOfWeek(day)]!);
}

function assertMatchesDefinition(def: CalendarDef, from: DayIndex, to: DayIndex): void {
  const cal = new WorkingCalendar(def, from, to);
  let running = 0;
  for (let day = from; day <= to; day++) {
    const want = definedWorking(def, day);
    if (want) running++;
    if (cal.isWorking(day) !== want) {
      assert.fail(`${def.id}: ${fromDayIndex(day)} compiled as ${cal.isWorking(day) ? "working" : "not working"}, defined as ${want ? "working" : "not working"}`);
    }
    if (cal.countWorkingDays(from, day) !== running) {
      assert.fail(`${def.id}: ${cal.countWorkingDays(from, day)} working days to ${fromDayIndex(day)}, defined as ${running}`);
    }
  }
}

const FIVE: CalendarDef["workdays"] = ["monday", "tuesday", "wednesday", "thursday", "friday"];

test("every weekday pattern compiles to its definition, from a window starting on each weekday", () => {
  const patterns: CalendarDef["workdays"][] = [
    FIVE,
    ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
    [...WEEKDAY_NAMES],
    ["wednesday"],
    ["sunday", "saturday"],
    [],
  ];
  const start = toDayIndex("2026-03-02");
  for (const [p, workdays] of patterns.entries()) {
    for (let offset = 0; offset < 7; offset++) {
      assertMatchesDefinition({ id: `cal_w${p}`, name: "w", workdays }, start + offset, start + offset + 40);
    }
  }
});

test("exceptions land on their own day — both ways, at the window's edges, and outside it", () => {
  const from = toDayIndex("2026-03-02");
  const to = toDayIndex("2026-04-30");
  const def: CalendarDef = {
    id: "cal_ex",
    name: "ex",
    workdays: FIVE,
    exceptions: [
      { date: "2026-03-02", working: false }, // the window's first day
      { date: "2026-03-07", working: true }, // a Saturday made working
      { date: "2026-03-18", working: false }, // a Wednesday taken out
      { date: "2026-04-30", working: false }, // the window's last day
      { date: "2026-02-27", working: false }, // before the window — must not shift anything
      { date: "2026-05-04", working: true }, // after it
    ],
  };
  assertMatchesDefinition(def, from, to);
  const cal = new WorkingCalendar(def, from, to);
  assert.equal(cal.isWorking(toDayIndex("2026-03-07")), true, "the Saturday exception works");
  assert.equal(cal.isWorking(toDayIndex("2026-03-18")), false, "the Wednesday exception does not");
  assert.equal(cal.isWorking(toDayIndex("2026-03-02")), false, "the first day's exception holds");
  assert.equal(cal.isWorking(toDayIndex("2026-04-30")), false, "the last day's exception holds");
});

test("a date named twice takes its LAST entry, and an entry with no verdict falls back to the weekday", () => {
  const from = toDayIndex("2026-03-02");
  const to = from + 20;
  const def = {
    id: "cal_twice",
    name: "twice",
    workdays: FIVE,
    exceptions: [
      { date: "2026-03-04", working: false },
      { date: "2026-03-04", working: true }, // the later entry wins: a working Wednesday
      { date: "2026-03-05", working: false },
      { date: "2026-03-05", working: undefined }, // a blank later entry: Thursday's weekday rule again
      { date: "2026-03-07", working: undefined }, // Saturday, blank: still not working
    ],
  } as unknown as CalendarDef;
  const cal = new WorkingCalendar(def, from, to);
  assert.equal(cal.isWorking(toDayIndex("2026-03-04")), true);
  assert.equal(cal.isWorking(toDayIndex("2026-03-05")), true);
  assert.equal(cal.isWorking(toDayIndex("2026-03-07")), false);
  assert.equal(cal.countWorkingDays(from, to), 15);
});

/**
 * ⚠⚠ WORK — compiling a window asks the exception map nothing per DAY.
 *
 * The engine's window is ~290,000 days per calendar on the 10,000-row programme, compiled on every
 * pass. The per-day `overrides.get(day) ?? weekday` was most of that compile (~20 ms of a ~90 ms
 * recalculation); laying the exceptions over the week's pattern touches each exception once.
 * Deterministic: `Map.prototype.get` is counted, not timed.
 */
test("⚠⚠ WORK — a 290,000-day window is compiled without a per-day exception lookup", () => {
  const { sheet } = largeSchedule({ rows: 600 });
  const def = { ...(sheet.schedule.projectCalendar as unknown as CalendarDef) };
  assert.ok((def.exceptions ?? []).length >= 10, "the fixture's calendar carries its shutdown");
  const from = toDayIndex("2000-01-03");
  const to = from + 290_000;
  const realGet = Map.prototype.get;
  let gets = 0;
  Map.prototype.get = function (this: Map<unknown, unknown>, key: unknown) {
    gets++;
    return realGet.call(this, key);
  };
  try {
    new WorkingCalendar(def, from, to);
  } finally {
    Map.prototype.get = realGet;
  }
  assert.ok(gets <= 1_000, `compiling ${to - from + 1} days made ${gets} map lookups — one per day is the slow path back`);
});

/**
 * ⚠ Through the ENGINE, on the 10,000-row programme: a shutdown day added to the project calendar
 * must move work. The schedule is recompiled from the sheet on every pass, so this is what an
 * edit to a calendar's exceptions has to reach.
 */
test("an exception added to the project calendar moves the 10,000-row schedule", () => {
  const { sheet, leafIds } = largeSchedule({ rows: 10_000 });
  const before = scheduleSheet(sheet)!;
  // A leaf on the project calendar that is still to run and spans more than one day.
  const victim = leafIds
    .map((id) => before.tasks.get(id)!)
    .find((t) => t.explanation.calendar.source === "project" && t.role === "task" && t.finishDay - t.startDay >= 4 && t.startDay > toDayIndex("2026-06-01"))!;
  assert.ok(victim, "the fixture has a multi-day project-calendar leaf after June");
  let day = victim.startDay + 1;
  while (dayOfWeek(day) === 0 || dayOfWeek(day) === 6) day++;
  const pc = sheet.schedule.projectCalendar!;
  const edited = {
    ...sheet,
    schedule: { ...sheet.schedule, projectCalendar: { ...pc, exceptions: [...(pc.exceptions ?? []), { date: fromDayIndex(day), working: false, note: "Inspection" }] } },
  };
  const after = scheduleSheet(edited)!;
  const moved = after.tasks.get(victim.id)!;
  assert.ok(
    moved.finishDay > victim.finishDay,
    `a non-working ${fromDayIndex(day)} inside ${victim.id} (${victim.start}..${victim.finish}) left it finishing ${moved.finish}`,
  );
  assert.equal(after.projectFinishDay >= before.projectFinishDay, true);
});
