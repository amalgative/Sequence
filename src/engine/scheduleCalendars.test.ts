/**
 * `scheduleCalendarsFor` and `projectWorkingCalendar` — the two answers a surface asks the bridge for
 * when it draws or counts working days the way the schedule was planned (0.6.5).
 *
 * ⚠⚠ `scheduleCalendarsFor` must be EXACTLY the calendars the engine is handed: a row's
 * `explanation.calendar.id` is looked up in it, and a person's calendar exists nowhere else. So it is
 * compared with the engine input itself, on a sheet where a person's calendar adds one.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarsFor, projectWorkingCalendar, scheduleCalendarsFor, sheetToScheduleInput } from "./bridge";
import { AssignmentSchema } from "../model/assignment";
import { createRow, createScheduleSheet } from "../model/factory";
import { orderBetween } from "../model/order";
import { toDayIndex } from "../model/dates";
import type { Sheet } from "../model";

function sheet(): Sheet {
  const base = createScheduleSheet("Calendars");
  const col = (s: string) => base.columns.find((c) => c.system === s)!.id;
  const row = createRow({ [base.columns[0]!.id]: "Build", [col("duration")]: "5d" }, null, orderBetween(null, null));
  return { ...base, rows: [row] };
}

test("⛔ nobody with a calendar of their own: what `calendarsFor` gives, and nothing more", () => {
  const s = sheet();
  const calendars = scheduleCalendarsFor(s);
  assert.deepEqual(calendars, calendarsFor(s));
  assert.equal(calendars.length, 1);
});

test("⛔ a person's calendar: exactly the engine input's calendars, the person's among them", () => {
  const s = sheet();
  const row = s.rows[0]!;
  const resourced: Sheet = {
    ...s,
    resourcingEnabled: true,
    assignments: { [String(row.id)]: [AssignmentSchema.parse({ id: "asg_1", resourceId: "res_crew" })] },
    resourceCalendars: {
      res_crew: { baseCalendarId: null, workdays: ["monday", "tuesday"], exceptions: [] },
    } as Sheet["resourceCalendars"],
  };
  const got = scheduleCalendarsFor(resourced);
  assert.deepEqual(got, sheetToScheduleInput(resourced, calendarsFor(resourced)).calendars);
  assert.equal(got.length, 2, "the person's calendar is missing — only the input would know the row's calendar");
});

test("⛔ `projectWorkingCalendar` is the PROJECT's calendar, not the built-in week", () => {
  const s = sheet();
  const fri = toDayIndex("2026-11-06");
  assert.equal(projectWorkingCalendar(s, fri - 10, fri + 10).isWorking(fri), true, "control: the built-in week works Fridays");
  const four: Sheet = {
    ...s,
    schedule: {
      ...s.schedule,
      projectCalendar: { id: "cal_four", name: "Four", workdays: ["monday", "tuesday", "wednesday", "thursday"], hoursPerDay: 10 },
      // A row calendar beside it must not be mistaken for the project's.
      calendars: [{ id: "cal_seven", name: "Seven", workdays: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] }],
    },
  };
  const cal = projectWorkingCalendar(four, fri - 10, fri + 10);
  assert.equal(cal.id, "cal_four");
  assert.equal(cal.isWorking(fri), false);
});
