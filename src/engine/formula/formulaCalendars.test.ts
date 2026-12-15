/**
 * §3.6: `WORKDAY` and `NETWORKDAYS` "honour the row's calendar, §4.1".
 *
 * ⚠⚠ **Until 0.6.5 both compiled the built-in Monday-to-Friday**, from before a sheet could hold a
 * calendar — so on a four-day week `WORKDAY` landed on Fridays nobody works and `NETWORKDAYS` counted
 * them, and a holiday was a working day, beside dates the engine had planned on the sheet's own week.
 * Each case asserts an answer only the RIGHT calendar gives, beside a Monday-to-Friday control.
 *
 * The row's calendar is §4.1's: its own Calendar cell, else the people driving it, else the project's
 * — the calendar the engine planned that row on, so the last test holds the two together.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateSheet, formulaError, formulaValue } from "./evaluate";
import { rowCalendarResolver, scheduleCalendarsFor, scheduleSheet } from "../bridge";
import { compileCalendars, type CalendarDef } from "../calendar/calendar";
import { AssignmentSchema } from "../../model/assignment";
import { createColumn, createRow, createScheduleSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import { toDayIndex } from "../../model/dates";
import type { Row, Sheet } from "../../model";

/** Monday to Thursday, with Tuesday 10 November 2026 off — the four-day week and a holiday. */
const FOUR_DAY: CalendarDef = {
  id: "cal_four",
  name: "Four-day week",
  workdays: ["monday", "tuesday", "wednesday", "thursday"],
  hoursPerDay: 10,
  exceptions: [{ date: "2026-11-10", working: false }],
};

/** Monday to Saturday — a row's own calendar that is neither the project's nor a person's. */
const SIX_DAY: CalendarDef = {
  id: "cal_six",
  name: "Six-day week",
  workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
  hoursPerDay: 8,
};

/** Thursday 5 November 2026 + 2 working days, and the working days Monday 2 – Friday 13 November. */
const NEXT = '=WORKDAY("2026-11-05", 2)';
const COUNT = '=NETWORKDAYS("2026-11-02", "2026-11-13")';

/** Monday-to-Friday: Fri 6, Mon 9 → the 9th; two full weeks → 10. */
const STANDARD = { next: "2026-11-09", count: 10 };
/** Four-day + holiday: Mon 9, (Tue 10 off), Wed 11 → the 11th; 4 + 3 → 7. */
const FOUR = { next: "2026-11-11", count: 7 };
/** Six-day: Fri 6, Sat 7 → the 7th; Mon 2–Sat 7, then Mon 9–Fri 13 → 6 + 5 = 11. */
const SIX = { next: "2026-11-07", count: 11 };

function programme(buildCells: (col: (s: string) => string) => Record<string, unknown> = () => ({})) {
  const base = createScheduleSheet("Formulas");
  const col = (s: string) => base.columns.find((c) => c.system === s)!.id;
  const name = base.columns[0]!.id;
  const next = createColumn("Next", "text", { width: 100 });
  const count = createColumn("Count", "number", { width: 100 });
  const cells = (n: string) => ({ [name]: n, [col("duration")]: "5d", [next.id]: NEXT, [count.id]: COUNT });
  const build = createRow({ ...cells("Build"), ...buildCells(col) }, null, orderBetween(null, null));
  const other = createRow(cells("Other"), null, orderBetween(build.order ?? null, null));
  const sheet: Sheet = {
    ...base,
    columns: [...base.columns, next, count],
    schedule: { ...base.schedule, projectStart: "2026-11-02" },
    rows: [build, other],
  };
  return { sheet, build, other, next, count };
}

function answers(p: ReturnType<typeof programme>, sheet: Sheet, row: Row) {
  const r = evaluateSheet(sheet);
  for (const c of [p.next, p.count]) assert.equal(formulaError(r, row.id, c.id), undefined, `no error in ${c.name}`);
  return { next: formulaValue(r, row.id, p.next.id), count: formulaValue(r, row.id, p.count.id) };
}

const withPerson = (sheet: Sheet, row: Row, workdays: CalendarDef["workdays"]): Sheet => ({
  ...sheet,
  resourcingEnabled: true,
  assignments: { [String(row.id)]: [AssignmentSchema.parse({ id: "asg_1", resourceId: "res_crew" })] },
  resourceCalendars: {
    res_crew: { baseCalendarId: null, workdays, exceptions: [{ date: "2026-11-10", working: false }] },
  } as Sheet["resourceCalendars"],
});

test("control: on the built-in week WORKDAY and NETWORKDAYS count Monday to Friday", () => {
  const p = programme();
  assert.deepEqual(answers(p, p.sheet, p.build), STANDARD);
});

test("⛔ the PROJECT calendar: a four-day week and a holiday — never a Friday, never the holiday", () => {
  const p = programme();
  const four: Sheet = { ...p.sheet, schedule: { ...p.sheet.schedule, projectCalendar: FOUR_DAY } };
  assert.deepEqual(answers(p, four, p.build), FOUR);
  assert.deepEqual(answers(p, four, p.other), FOUR, "every row with no calendar of its own");
});

test("⛔ a ROW's calendar: the row naming the four-day week counts on it, its neighbour on the project's", () => {
  const p = programme((col) => ({ [col("calendar")]: FOUR_DAY.id }));
  const sheet: Sheet = { ...p.sheet, schedule: { ...p.sheet.schedule, calendars: [FOUR_DAY] } };
  assert.deepEqual(answers(p, sheet, p.build), FOUR, "the row's own calendar");
  assert.deepEqual(answers(p, sheet, p.other), STANDARD, "control: its neighbour, on the project week");
});

test("⛔ a PERSON's calendar (§4.1's resource term): the row they drive counts on their week", () => {
  const p = programme();
  const sheet = withPerson(p.sheet, p.build, ["monday", "tuesday", "wednesday", "thursday"]);
  assert.deepEqual(answers(p, sheet, p.build), FOUR, "the person's own week and day off");
  assert.deepEqual(answers(p, sheet, p.other), STANDARD, "control: an unassigned row, on the project week");
});

test("⛔ the row's own calendar WINS over the person's — §4.1's first term", () => {
  const p = programme((col) => ({ [col("calendar")]: SIX_DAY.id }));
  const sheet = withPerson(
    { ...p.sheet, schedule: { ...p.sheet.schedule, calendars: [SIX_DAY] } },
    p.build,
    ["monday", "tuesday", "wednesday", "thursday"],
  );
  assert.deepEqual(answers(p, sheet, p.build), SIX);
});

test("a row naming a calendar that does not exist counts on the project's, as the engine plans it", () => {
  const p = programme((col) => ({ [col("calendar")]: "cal_gone" }));
  const sheet: Sheet = { ...p.sheet, schedule: { ...p.sheet.schedule, projectCalendar: FOUR_DAY } };
  assert.deepEqual(answers(p, sheet, p.build), FOUR);
});

test("⚠⚠ the formula's calendar IS the engine's — for every row of every fixture above", () => {
  /**
   * The evaluator decides from the sheet alone (`rowCalendarResolver`), because it runs where no
   * schedule result exists. This holds that decision to the one the engine records on each row.
   */
  const p = programme((col) => ({ [col("calendar")]: SIX_DAY.id }));
  const plain = programme();
  const sheets: Sheet[] = [
    plain.sheet,
    { ...plain.sheet, schedule: { ...plain.sheet.schedule, projectCalendar: FOUR_DAY } },
    withPerson(plain.sheet, plain.build, ["monday", "tuesday", "wednesday", "thursday"]),
    withPerson(plain.sheet, plain.build, ["tuesday", "wednesday"]),
    { ...p.sheet, schedule: { ...p.sheet.schedule, calendars: [SIX_DAY] } },
    withPerson({ ...p.sheet, schedule: { ...p.sheet.schedule, calendars: [SIX_DAY] } }, p.build, ["monday"]),
    p.sheet, // names a calendar the sheet does not define
  ];
  for (const sheet of sheets) {
    const derived = scheduleSheet(sheet)!;
    const resolver = rowCalendarResolver(sheet);
    const defs = scheduleCalendarsFor(sheet);
    assert.deepEqual(resolver.defs.map((d) => d.id), defs.map((d) => d.id), "the same calendars as the engine is handed");
    const compiled = compileCalendars(defs, toDayIndex("2026-01-01"), toDayIndex("2027-12-31"));
    const result = evaluateSheet(sheet);
    const nextCol = sheet.columns.find((c) => c.name === "Next")!;
    for (const row of sheet.rows) {
      const engineId = derived.tasks.get(row.id)!.explanation.calendar.id;
      assert.equal(resolver.idOf(row), engineId, `row ${row.id}: the engine planned it on ${engineId}`);
      const cal = compiled.get(engineId)!;
      const expected = cal.addWorkingDays(toDayIndex("2026-11-05"), 2);
      assert.equal(toDayIndex(String(formulaValue(result, row.id, nextCol.id))), expected, `row ${row.id}: WORKDAY on ${engineId}`);
    }
  }
});
