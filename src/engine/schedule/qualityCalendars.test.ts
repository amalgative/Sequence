/**
 * The quality checks grade the programme on the SHEET's calendars — the same ones its dates came from.
 *
 * ⚠⚠ Found in 0.6.5: `qualityChecksFor` built its engine input with `sheetToScheduleInput(sheet)` and
 * no calendars, which defaults to the built-in Monday-to-Friday. The dates on screen came from
 * `scheduleSheet`, which asks the sheet (`calendarsFor`). DCMA 12 re-runs the engine on that input with
 * one critical row lengthened, then compares the new finish with the real one — so on any programme not
 * on the built-in week it compared a finish worked out on the wrong calendar with the right one, and
 * could report "the path is broken" on a path that is fine.
 *
 * ⚠ Each case carries its CONTROL: the same programme on the built-in week passes, so a test that
 * passed because DCMA 12 always passes cannot pass here. And each case asserts the moved finish is a
 * date only the sheet's own calendar produces.
 *
 * ⚠ DCMA 12 is the check that reads the calendars: the rest grade the schedule result (built on the
 * right calendars by the store) and the input's rows, dates and links, none of which a calendar changes.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { qualityChecksFor } from "./qualityFor";
import { scheduleSheet } from "../bridge";
import type { CalendarDef } from "../calendar/calendar";
import { createRow, createScheduleSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import { encodeLink } from "../../model/predecessorCell";
import { dayOfWeek, toDayIndex } from "../../model/dates";
import type { Row, Sheet } from "../../model";

// highDays 1 → DCMA 12 adds 15 days to the first critical row.
const SETTINGS = { highDays: 1, tolerancePercent: 5, checksSkipped: [] as string[] };

/** Mondays only — 20 working days is 20 weeks, where the built-in week does it in four. */
const MONDAYS: CalendarDef = { id: "cal_mondays", name: "Mondays only", workdays: ["monday"], hoursPerDay: 8 };

/** Start → Build (20d) → Finish from Monday 2 November 2026; `buildCells` adds to Build's cells. */
function programme(buildCells: (col: (s: string) => string) => Record<string, unknown> = () => ({})): Sheet {
  const base = createScheduleSheet("Calendars");
  const col = (s: string) => base.columns.find((c) => c.system === s)!.id;
  const name = base.columns[0]!.id;
  const fs = (from: Row) => [encodeLink({ from: String(from.id), type: "FS", lagDays: 0 })];
  let order: string | null = null;
  const next = () => (order = orderBetween(order, null));
  const start = createRow({ [name]: "Start", [col("duration")]: "0d" }, null, next());
  const build = createRow(
    { [name]: "Build", [col("duration")]: "20d", [col("predecessors")]: fs(start), ...buildCells(col) },
    null,
    next(),
  );
  const finish = createRow({ [name]: "Finish", [col("duration")]: "0d", [col("predecessors")]: fs(build) }, null, next());
  return { ...base, schedule: { ...base.schedule, projectStart: "2026-11-02" }, rows: [start, build, finish] };
}

const dcma12 = (sheet: Sheet) => {
  const derived = scheduleSheet(sheet);
  return { derived: derived!, check: qualityChecksFor(sheet, derived, SETTINGS)!.find((c) => c.ref === "12")! };
};

test("control: on the built-in week, DCMA 12 passes", () => {
  const { derived, check } = dcma12(programme());
  // ⚠ A 0d milestone holds a day of its own here, so Build runs Tue 3 – Mon 30 Nov and Finish is Tue 1 Dec.
  assert.equal(derived.projectFinish, "2026-12-01");
  assert.equal(check.status, "pass");
  assert.match(check.note ?? "", /moved to 2026-12-21/, "15 more weekdays");
});

test("⛔ the PROJECT calendar: DCMA 12 re-plans on the sheet's own week, not the built-in one", () => {
  const sheet = programme();
  const onMondays: Sheet = { ...sheet, schedule: { ...sheet.schedule, projectCalendar: MONDAYS } };
  const { derived, check } = dcma12(onMondays);
  // The fixture: the dates really are Mondays only — Build runs 9 Nov to 22 March, Finish on Monday 29th.
  assert.equal(derived.projectFinish, "2027-03-29");
  // On the built-in week the lengthened plan finishes in late December — before 29 March — which is how
  // the old code reported "the path is broken" here.
  assert.equal(check.status, "pass", check.note ?? "");
  assert.deepEqual(check.rows, []);
  // 15 more Mondays. A date only the sheet's own calendar produces.
  const moved = /moved to (\d{4}-\d{2}-\d{2})/.exec(check.note ?? "")?.[1];
  assert.equal(moved, "2027-07-05");
  assert.equal(dayOfWeek(toDayIndex(moved!)), 1, "a Monday");
});

test("⛔ a ROW's calendar: DCMA 12 knows the calendar the row names", () => {
  const sheet = programme((col) => ({ [col("calendar")]: MONDAYS.id }));
  const withRowCalendar: Sheet = { ...sheet, schedule: { ...sheet.schedule, calendars: [MONDAYS] } };
  const { derived, check } = dcma12(withRowCalendar);
  // Build on Mondays to 22 March; Finish on the project's own week, the Tuesday after.
  assert.equal(derived.projectFinish, "2027-03-23", "the fixture: Build runs on Mondays");
  assert.equal(check.status, "pass", check.note ?? "");
  assert.deepEqual(check.rows, []);
  assert.match(check.note ?? "", /moved to 2027-07-06/, "15 more Mondays, then the Tuesday");
});
