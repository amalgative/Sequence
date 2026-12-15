/**
 * §4.1's resource calendars — a person's own week, hours and leave, and the tasks they drive
 * following it. The rule under test (`resourceCalendar.ts`'s header):
 *
 *   row calendar → the driving people's calendar (one person: theirs; several: the days they all
 *   work) → project calendar.
 *
 * ⚠ Every date asserted here is a date the project calendar alone would NOT produce, and each test
 * says so with a control — a test that passes on the project calendar measures nothing.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { scheduleSheet, sheetToScheduleInput, calendarsFor } from "./bridge";
import { DEFAULT_CALENDAR } from "./calendar/calendar";
import {
  explainCalendar,
  peopleCalendars,
  personCalendarDef,
  resourceCalendarPlan,
  sharedCalendarDef,
  sharedCalendarId,
  worksOn,
} from "./resourceCalendar";
import { createRow, createScheduleSheet } from "../model/factory";
import { orderBetween } from "../model/order";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import { MONDAY_TO_FRIDAY, ResourceCalendarSchema, type ResourceCalendar } from "../model/resourceCalendar";
import { fromDayIndex, toDayIndex } from "../model/dates";
import type { Sheet } from "../model";

const ALICE = "res_alice";
const BOB = "res_bob";

/** One 5-day task starting Monday 2 March 2026, assigned as given. */
function oneTask(
  people: { id: string; driving?: boolean }[],
  calendars: Record<string, Partial<ResourceCalendar>>,
  extra: (sheet: Sheet, rowCells: Record<string, unknown>) => void = () => {},
): { sheet: Sheet; rowId: string } {
  const base = createScheduleSheet("Resource calendars");
  const dur = base.columns.find((c) => c.system === "duration")!.id;
  const cells: Record<string, unknown> = { [base.columns[0].id]: "Wall", [dur]: "5d" };
  extra(base, cells);
  const row = createRow(cells, null, orderBetween(null, null));
  const rowId = String(row.id);
  const sheet: Sheet = {
    ...base,
    schedule: { ...base.schedule, projectStart: "2026-03-02" },
    rows: [row],
    resourcingEnabled: true,
    assignments: {
      [rowId]: people.map((p) =>
        AssignmentSchema.parse({ id: newId("assignment"), resourceId: p.id, driving: p.driving ?? true }),
      ),
    },
    resourceCalendars: Object.fromEntries(
      Object.entries(calendars).map(([id, c]) => [id, ResourceCalendarSchema.parse(c)]),
    ),
  };
  return { sheet, rowId };
}

const leave = (...dates: string[]) => dates.map((date) => ({ date, working: false }));
const finishOf = (sheet: Sheet, rowId: string) => scheduleSheet(sheet)!.tasks.get(rowId)!.finish;

test("⛔ a task one person drives finishes later across THEIR leave", () => {
  const { sheet, rowId } = oneTask([{ id: ALICE }], { [ALICE]: { exceptions: leave("2026-03-04", "2026-03-05") } });
  // Mon 2 – Fri 6 on the project calendar; two days off mid-week push it to Tue 10.
  assert.equal(finishOf(sheet, rowId), "2026-03-10");
  // Control: the same task with nobody's calendar finishes on the Friday.
  assert.equal(finishOf({ ...sheet, resourceCalendars: {} }, rowId), "2026-03-06");
});

test("⛔ a person's own WEEK — a four-day week stretches a five-day task", () => {
  const { sheet, rowId } = oneTask([{ id: ALICE }], {
    [ALICE]: { workdays: ["monday", "tuesday", "wednesday", "thursday"] },
  });
  assert.equal(finishOf(sheet, rowId), "2026-03-09", "Mon–Thu, then the next Monday");
  const r = scheduleSheet(sheet)!.tasks.get(rowId)!;
  assert.equal(r.explanation.calendar.source, "resource");
  assert.equal(r.explanation.calendar.id, `resource:${ALICE}`);
});

test("⛔ the row's own Calendar cell WINS over the person's (§4.1: row → resource → project)", () => {
  const { sheet, rowId } = oneTask(
    [{ id: ALICE }],
    { [ALICE]: { exceptions: leave("2026-03-04", "2026-03-05") } },
    (s, cells) => {
      cells[s.columns.find((c) => c.system === "calendar")!.id] = DEFAULT_CALENDAR.id;
    },
  );
  assert.equal(finishOf(sheet, rowId), "2026-03-06", "the row's calendar ignored the leave");
  assert.equal(scheduleSheet(sheet)!.tasks.get(rowId)!.explanation.calendar.source, "row");
});

test("⛔ SEVERAL people: the task works only the days they ALL work", () => {
  // Alice off Wednesday, Bob off Thursday. Shared working time loses both days.
  const { sheet, rowId } = oneTask([{ id: ALICE }, { id: BOB }], {
    [ALICE]: { exceptions: leave("2026-03-04") },
    [BOB]: { exceptions: leave("2026-03-05") },
  });
  assert.equal(finishOf(sheet, rowId), "2026-03-10");
  const r = scheduleSheet(sheet)!.tasks.get(rowId)!;
  assert.equal(r.explanation.calendar.id, sharedCalendarId([ALICE, BOB]));
  // Controls: either person alone loses only their own day.
  assert.equal(finishOf({ ...sheet, assignments: { [rowId]: sheet.assignments[rowId]!.slice(0, 1) } }, rowId), "2026-03-09");
  assert.equal(finishOf({ ...sheet, assignments: { [rowId]: sheet.assignments[rowId]!.slice(1) } }, rowId), "2026-03-09");
});

test("⛔ a driving person with NO calendar of their own counts as working the project calendar", () => {
  // Alice works Saturdays too; Bob has no calendar. Shared: Mon–Fri only, so Saturday buys nothing.
  const { sheet, rowId } = oneTask([{ id: ALICE }, { id: BOB }], {
    [ALICE]: { workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"], exceptions: leave("2026-03-03") },
  });
  assert.equal(finishOf(sheet, rowId), "2026-03-09", "Alice's Saturday is not Bob's");
  // Control: Alice alone uses her Saturday and finishes on it.
  assert.equal(finishOf({ ...sheet, assignments: { [rowId]: sheet.assignments[rowId]!.slice(0, 1) } }, rowId), "2026-03-07");
});

test("⛔ a NON-DRIVING person's leave never moves the task (§7.3)", () => {
  const { sheet, rowId } = oneTask([{ id: ALICE, driving: false }], { [ALICE]: { exceptions: leave("2026-03-04") } });
  assert.equal(finishOf(sheet, rowId), "2026-03-06");
  // Control: driving, the same leave moves it.
  const driving = { ...sheet, assignments: { [rowId]: [{ ...sheet.assignments[rowId]![0]!, driving: true }] } };
  assert.equal(finishOf(driving, rowId), "2026-03-09");
});

test("⚠ resourcing OFF: nobody's calendar applies — the way back to the project calendar", () => {
  const { sheet, rowId } = oneTask([{ id: ALICE }], { [ALICE]: { exceptions: leave("2026-03-04") } });
  assert.equal(finishOf({ ...sheet, resourcingEnabled: false }, rowId), "2026-03-06");
  assert.equal(finishOf(sheet, rowId), "2026-03-09", "control");
});

test("⚠ a person's base calendar that no longer exists is SAID, and the project calendar stands in", () => {
  const { sheet, rowId } = oneTask([{ id: ALICE }], { [ALICE]: { baseCalendarId: "cal_gone", exceptions: leave("2026-03-04") } });
  const r = scheduleSheet(sheet)!;
  assert.ok(r.warnings.some((w) => w.includes("cal_gone")), r.warnings.join(" | "));
  assert.equal(r.tasks.get(rowId)!.finish, "2026-03-09", "the leave still applies, on the project's week");
});

test("⚠ people who share NO working weekday leave the task on the project calendar, and say so", () => {
  const { sheet, rowId } = oneTask([{ id: ALICE }, { id: BOB }], {
    [ALICE]: { workdays: ["monday", "tuesday"] },
    [BOB]: { workdays: ["thursday", "friday"] },
  });
  const r = scheduleSheet(sheet)!;
  assert.ok(r.warnings.some((w) => w.includes("share no working weekday")), r.warnings.join(" | "));
  assert.equal(r.tasks.get(rowId)!.finish, "2026-03-06");
  assert.equal(r.tasks.get(rowId)!.explanation.calendar.source, "project");
});

test("⚠ a person based on ANOTHER calendar: that calendar's week, with their leave over it", () => {
  const { sheet, rowId } = oneTask([{ id: ALICE }], { [ALICE]: { baseCalendarId: "cal_six", exceptions: leave("2026-03-03") } });
  const withSix: Sheet = {
    ...sheet,
    schedule: {
      ...sheet.schedule,
      calendars: [{ id: "cal_six", name: "Six-day", workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] }],
    },
  };
  // Mon, (Tue off), Wed, Thu, Fri, Sat — five days by Saturday.
  assert.equal(finishOf(withSix, rowId), "2026-03-07");
});

test("⛔ the shared calendar agrees with 'everybody works this day' on EVERY date — not sampled", () => {
  const calendars = [MONDAY_TO_FRIDAY];
  const a = personCalendarDef(ALICE, ResourceCalendarSchema.parse({
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
    exceptions: [...leave("2026-03-04", "2026-03-10"), { date: "2026-03-08", working: true }],
  }), calendars);
  const b = personCalendarDef(BOB, ResourceCalendarSchema.parse({
    exceptions: [...leave("2026-03-05"), { date: "2026-03-14", working: true }, { date: "2026-03-08", working: true }],
  }), calendars);
  const shared = sharedCalendarDef([a, b], "x", "x");
  for (let d = toDayIndex("2026-02-20"); d <= toDayIndex("2026-03-31"); d++) {
    const date = fromDayIndex(d);
    assert.equal(worksOn(shared, date), worksOn(a, date) && worksOn(b, date), date);
  }
  // Both work Sunday 8 March by exception, so the shared calendar does too.
  assert.equal(worksOn(shared, "2026-03-08"), true);
});

test("⚠ the built-in week io restates is the engine's own", () => {
  assert.deepEqual(MONDAY_TO_FRIDAY, DEFAULT_CALENDAR);
});

test("⚠ a person's leave is LEAVE only on days the programme works", () => {
  const { sheet } = oneTask([{ id: ALICE }], { [ALICE]: { exceptions: leave("2026-03-04", "2026-03-07") } });
  const people = peopleCalendars(sheet, calendarsFor(sheet))!;
  assert.equal(people.onLeave(ALICE, toDayIndex("2026-03-04")), true);
  assert.equal(people.onLeave(ALICE, toDayIndex("2026-03-07")), false, "a Saturday is the week, not leave");
  assert.equal(people.onLeave(BOB, toDayIndex("2026-03-04")), false, "no calendar, no leave");
  assert.equal(people.works(BOB, toDayIndex("2026-03-04")), undefined);
  assert.equal(peopleCalendars({ ...sheet, resourceCalendars: {} }, calendarsFor(sheet)), null);
});

test("§4.9's line names the PERSON, not the id it compiles under", () => {
  const names = (id: string) => ({ [ALICE]: "Alice", [BOB]: "Bob" })[id];
  assert.equal(explainCalendar({ id: `resource:${ALICE}`, source: "resource" }, names), "Alice's own calendar (the person driving this row)");
  assert.equal(
    explainCalendar({ id: sharedCalendarId([BOB, ALICE]), source: "resource" }, names),
    "the days Alice and Bob all work (the people driving this row)",
  );
  assert.equal(explainCalendar({ id: "cal_default", source: "project" }, names), "cal_default (from the project)");
});

test("⚠ the input carries the person's calendar beside the sheet's own, after the project's", () => {
  const { sheet, rowId } = oneTask([{ id: ALICE }], { [ALICE]: { exceptions: leave("2026-03-04") } });
  const input = sheetToScheduleInput(sheet, calendarsFor(sheet));
  assert.equal(input.calendars[0]!.id, DEFAULT_CALENDAR.id, "the project calendar stays first");
  assert.deepEqual(input.calendars.map((c) => c.id), [DEFAULT_CALENDAR.id, `resource:${ALICE}`]);
  assert.equal(input.tasks.find((t) => t.id === rowId)!.calendarFrom, "resource");
});

/*
 * ── Pinned by the 0.6.5 mutation sweep ──────────────────────────────────────────────────────────
 * Each test below sits ON the value that separates the code from a one-token change to it.
 */

test("⚠ a sheet with NO calendar list: a person's calendar starts from the built-in week, not a throw", () => {
  // The model's resolver throws on an empty list; the engine's wrapper stands the built-in week in.
  const def = personCalendarDef(ALICE, ResourceCalendarSchema.parse({ exceptions: leave("2026-03-04") }), []);
  assert.deepEqual(def.workdays, DEFAULT_CALENDAR.workdays);
  assert.equal(worksOn(def, "2026-03-04"), false);
});

test("⚠ the shared DAY: identical shifts are kept, anything else is the SHORTEST day in hours", () => {
  const early = [{ start: "07:00", end: "15:00" }];
  const late = [{ start: "09:00", end: "15:00" }];
  const week = DEFAULT_CALENDAR.workdays;
  const withShifts = (id: string, shifts: { start: string; end: string }[]) => ({ id, name: id, workdays: week, shifts });
  // Same shifts on both: the shifts survive, so an hour-precision programme stays one.
  const same = sharedCalendarDef([withShifts("a", early), withShifts("b", early)], "x", "x");
  assert.deepEqual(same.shifts, early);
  assert.equal(same.hoursPerDay, undefined);
  // Different shifts: no single window is true for both, so the shorter day (6h, not 8h), day-grained.
  const differ = sharedCalendarDef([withShifts("a", early), withShifts("b", late)], "x", "x");
  assert.equal(differ.shifts, undefined);
  assert.equal(differ.hoursPerDay, 6);
  // Hours only: the shorter of 10 and 6.
  const hours = sharedCalendarDef(
    [{ id: "a", name: "a", workdays: week, hoursPerDay: 10 }, { id: "b", name: "b", workdays: week, hoursPerDay: 6 }],
    "x",
    "x",
  );
  assert.equal(hours.hoursPerDay, 6);
  // An EMPTY shift list is no shifts at all — the day is told in hours, never as `shifts: []`.
  const empty = sharedCalendarDef(
    [{ id: "a", name: "a", workdays: week, shifts: [], hoursPerDay: 7 }, { id: "b", name: "b", workdays: week, shifts: [], hoursPerDay: 7 }],
    "x",
    "x",
  );
  assert.equal(empty.shifts, undefined);
  assert.equal(empty.hoursPerDay, 7);
});

/** A sheet for `resourceCalendarPlan`, one row per entry, each row driven by the people given. */
function planOf(rowsDrivenBy: string[][], calendars: Record<string, Partial<ResourceCalendar>>) {
  const rows = rowsDrivenBy.map((_, i) => ({ id: `row_${i}` }));
  const assignments = Object.fromEntries(
    rowsDrivenBy.map((people, i) => [
      `row_${i}`,
      people.map((p) => AssignmentSchema.parse({ id: newId("assignment"), resourceId: p, driving: true })),
    ]),
  );
  const resourceCalendars = Object.fromEntries(
    Object.entries(calendars).map(([id, c]) => [id, ResourceCalendarSchema.parse(c)]),
  );
  return resourceCalendarPlan({ rows, assignments, resourceCalendars, resourcingEnabled: true }, [MONDAY_TO_FRIDAY], () => undefined);
}

test("⚠ a person with NO base calendar is based on the project's, and nothing is said about it", () => {
  const plan = planOf([[ALICE]], { [ALICE]: { exceptions: leave("2026-03-04") } });
  assert.deepEqual(plan.warnings, []);
  // Control: a base that is not defined IS said.
  assert.equal(planOf([[ALICE]], { [ALICE]: { baseCalendarId: "cal_gone" } }).warnings.length, 1);
});

test("⚠ people who share no weekday are reported ONCE per set, however many rows they drive together", () => {
  const plan = planOf([[ALICE, BOB], [BOB, ALICE], [ALICE, BOB]], {
    [ALICE]: { workdays: ["monday", "tuesday"] },
    [BOB]: { workdays: ["thursday", "friday"] },
  });
  assert.equal(plan.warnings.length, 1, plan.warnings.join(" | "));
  assert.equal(plan.byRow.size, 0, "every row they share stays on the project calendar");
});

test("⚠ the LOAD reads a person's WORKING exception too — a Saturday they work is a day they work", () => {
  const { sheet } = oneTask([{ id: ALICE }], {
    [ALICE]: { exceptions: [{ date: "2026-03-07", working: true }, ...leave("2026-03-04")] },
  });
  const people = peopleCalendars(sheet, calendarsFor(sheet))!;
  assert.equal(people.works(ALICE, toDayIndex("2026-03-07")), true, "Saturday 7 March, worked by exception");
  assert.equal(people.works(ALICE, toDayIndex("2026-03-04")), false, "Wednesday 4 March, on leave");
  assert.equal(people.works(ALICE, toDayIndex("2026-03-14")), false, "control: an ordinary Saturday");
});
