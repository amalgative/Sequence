/**
 * The calendars §4.7's progress line is measured against — `plan.md` D-series.
 *
 * ⚠⚠ **Found by `tools/symbol-reach.mjs` on 2026-09-02: its one export was named by
 * no test anywhere.** It is also a file the mutation sweep can barely touch, so nothing
 * had measured it from either direction.
 *
 * ⚠⚠ **0.6.5: it compiled the built-in Monday-to-Friday for every row** while the dates
 * came from the sheet's own calendars. On a four-day week an in-progress row's front
 * landed on a Friday nobody works, and its "days behind" counted the Fridays. Each case
 * below asserts a date and a count only the RIGHT calendar produces, beside the same
 * programme on the built-in week as its control.
 *
 * ⚠⚠ **ONE DECISION, TWO READERS.** `Gantt.tsx` compiles this to DRAW the progress
 * line; `ScheduleView.tsx` compiles it to SAY how far a row deviates. Its header:
 * *"If those two disagreed, the timeline would speak a different number from the one
 * it is drawing, and nothing would ever catch it — a chart and an announcement have
 * no common assertion between them."* This file is that common assertion.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { progressCalendarFor } from "./progressCalendar";
import { timelineWindow } from "./viewport";
import { scheduleSheet } from "../../engine/bridge";
import { progressLine } from "../../engine/progressLine";
import { DEFAULT_CALENDAR, type CalendarDef } from "../../engine/calendar/calendar";
import { AssignmentSchema } from "../../model/assignment";
import { createRow, createScheduleSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import { dayOfWeek, fromDayIndex, toDayIndex } from "../../model/dates";
import type { Row, Sheet } from "../../model";

const WINDOW = { from: "2026-03-01", to: "2026-06-01" };

/** Monday to Thursday — the four-day week. */
const FOUR_DAY: CalendarDef = {
  id: "cal_four",
  name: "Four-day week",
  workdays: ["monday", "tuesday", "wednesday", "thursday"],
  hoursPerDay: 10,
};

/**
 * Two rows, each 8d, started Monday 2 November 2026 and a quarter done, data date Monday 16th.
 * `buildCells` adds to the first row's cells.
 */
function programme(buildCells: (col: (s: string) => string) => Record<string, unknown> = () => ({})): { sheet: Sheet; build: Row; other: Row } {
  const base = createScheduleSheet("Progress");
  const col = (s: string) => base.columns.find((c) => c.system === s)!.id;
  const name = base.columns[0]!.id;
  const cells = (n: string) => ({
    [name]: n,
    [col("duration")]: "8d",
    [col("actualStart")]: "2026-11-02",
    [col("percentCompleteDuration")]: 0.25,
  });
  const build = createRow({ ...cells("Build"), ...buildCells(col) }, null, orderBetween(null, null));
  const other = createRow(cells("Other"), null, orderBetween(build.order ?? null, null));
  const sheet: Sheet = {
    ...base,
    schedule: { ...base.schedule, projectStart: "2026-11-02", dataDate: "2026-11-16" },
    rows: [build, other],
  };
  return { sheet, build, other };
}

/** Where each row's point lands, and how far it deviates — as the Gantt draws and the timeline says it. */
function points(sheet: Sheet) {
  const derived = scheduleSheet(sheet)!;
  const calendarFor = progressCalendarFor(sheet, derived, timelineWindow(derived));
  const pts = progressLine({
    rows: sheet.rows.map((r) => ({ id: r.id, result: derived.tasks.get(r.id) })),
    dataDate: sheet.schedule.dataDate!,
    calendarFor,
  });
  return new Map(pts.map((p) => [p.rowId, { date: fromDayIndex(p.day), behind: p.deviationDays }]));
}

test("control: on the built-in week a quarter of 8d lands on Friday 6 November, 6 working days behind", () => {
  const { sheet, build } = programme();
  assert.deepEqual(points(sheet).get(build.id), { date: "2026-11-06", behind: -6 });
});

test("⛔ the PROJECT calendar: a four-day week puts the front on Monday the 9th, 4 days behind — never a Friday", () => {
  const { sheet, build } = programme();
  const fourDay: Sheet = { ...sheet, schedule: { ...sheet.schedule, projectCalendar: FOUR_DAY } };
  const at = points(fourDay).get(build.id)!;
  /**
   * The engine plans Build 2–24 November on Mondays to Thursdays: 14 working days, a quarter of
   * which rounds to 4 — Mon 2, Tue 3, Wed 4, Thu 5 — so the front is Monday 9th. Counted on the
   * built-in week the same row came out 17 days long, its front on Friday 6th, and "6 days behind":
   * two of those six were Fridays this programme does not work.
   */
  assert.deepEqual(at, { date: "2026-11-09", behind: -4 });
  assert.notEqual(dayOfWeek(toDayIndex(at.date)), 5, "the progress front sits on a Friday nobody works");
});

test("⛔ the project calendar's HOLIDAY: a day off inside the span is not counted as a day behind", () => {
  const { sheet, build } = programme();
  const shutdown: CalendarDef = {
    id: "cal_site",
    name: "Site",
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    hoursPerDay: 8,
    exceptions: [{ date: "2026-11-11", working: false }],
  };
  const withHoliday: Sheet = { ...sheet, schedule: { ...sheet.schedule, projectCalendar: shutdown } };
  const derived = scheduleSheet(withHoliday)!;
  const task = derived.tasks.get(build.id)!;
  assert.ok(task.explanation.nonWorkingDaysInSpan.includes("2026-11-11"), "the fixture: the engine steps over the 11th");
  // 2–6, 9, 10, 12, 13, 16… — the front after a quarter is the same Friday, but between it and the data
  // date the 11th is not a working day: 5 behind, not the built-in week's 6.
  assert.deepEqual(points(withHoliday).get(build.id), { date: "2026-11-06", behind: -5 });
});

test("⛔ a ROW's calendar: the row naming the four-day week is measured on it, its neighbour on the project's", () => {
  const { sheet, build, other } = programme((col) => ({ [col("calendar")]: FOUR_DAY.id }));
  const withRowCalendar: Sheet = { ...sheet, schedule: { ...sheet.schedule, calendars: [FOUR_DAY] } };
  const at = points(withRowCalendar);
  assert.deepEqual(at.get(build.id), { date: "2026-11-09", behind: -4 }, "the row's own calendar");
  assert.deepEqual(at.get(other.id), { date: "2026-11-06", behind: -6 }, "control: its neighbour, on the project week");
});

test("⛔ a PERSON's calendar (§4.1's resource term): the row they drive is measured on their week", () => {
  const { sheet, build, other } = programme();
  const resourced: Sheet = {
    ...sheet,
    resourcingEnabled: true,
    assignments: { [String(build.id)]: [AssignmentSchema.parse({ id: "asg_1", resourceId: "res_crew" })] },
    resourceCalendars: {
      res_crew: { baseCalendarId: null, workdays: ["monday", "tuesday", "wednesday", "thursday"], exceptions: [] },
    } as Sheet["resourceCalendars"],
  };
  const derived = scheduleSheet(resourced)!;
  assert.equal(derived.tasks.get(build.id)!.explanation.calendar.source, "resource", "the fixture: the person's calendar drives the row");
  const at = points(resourced);
  assert.deepEqual(at.get(build.id), { date: "2026-11-09", behind: -4 }, "the person's own week");
  assert.deepEqual(at.get(other.id), { date: "2026-11-06", behind: -6 }, "control: an unassigned row, on the project week");
});

test("⚠⚠ no window: every row measures in plain days, and the caller must not paper over it", () => {
  /**
   * ⚠ **`progressLine` degrades to PLAIN days when handed no calendar**, so a caller
   * that passed `undefined` would report calendar days beside a chart drawn in
   * working days. Answering `undefined` here is correct; it is the CALLERS that must
   * not reach this state, which is what the source guard below is for.
   */
  const { sheet, build } = programme();
  const derived = scheduleSheet(sheet)!;
  assert.equal(progressCalendarFor(sheet, derived, null)(build.id), undefined);
  assert.equal(progressCalendarFor(sheet, derived, undefined)(build.id), undefined);
  // A row the result does not know is measured on the project calendar, not on plain days.
  assert.equal(progressCalendarFor(sheet, derived, WINDOW)("row_unknown")?.id, "cal_default");
});

test("⚠⚠ the compiled window is padded by EXACTLY ±400 days — asserted AT the bound", () => {
  /**
   * ⚠⚠ **The padding is load-bearing.** `addWorkingDays` THROWS past the compiled
   * window rather than extrapolating, and a progress front can legitimately land
   * outside the programme's span. `progressLine` catches and degrades, so **too narrow
   * a window is a silent UNIT CHANGE, not a crash**.
   * ⚠ So this lands ON the boundary in both directions rather than either side of it.
   */
  const { sheet, build } = programme();
  const cal = progressCalendarFor(sheet, scheduleSheet(sheet), WINDOW)(build.id)!;
  const from = toDayIndex(WINDOW.from);
  const to = toDayIndex(WINDOW.to);

  assert.doesNotThrow(() => cal.isWorking(from - 400), "the window is narrower than 400 days before the start");
  assert.doesNotThrow(() => cal.isWorking(to + 400), "the window is narrower than 400 days after the end");
  assert.throws(() => cal.isWorking(from - 401), "the window is WIDER than the documented 400 days before the start");
  assert.throws(() => cal.isWorking(to + 401), "the window is WIDER than the documented 400 days after the end");
  assert.doesNotThrow(() => cal.addWorkingDays(to + 390, 5), "what the padding is FOR");
});

test("⚠⚠ BOTH readers still go through this function — a source guard", () => {
  /**
   * ⚠⚠ **The real risk is not arithmetic, it is one caller drifting.** If somebody
   * inlined `compileCalendars(...)` into `Gantt.tsx` — or passed `undefined` from
   * `ScheduleView.tsx` — the tests above would all still pass while the chart and the
   * announcement began speaking different units. So this asserts the call AND that no
   * caller compiles its own.
   */
  for (const caller of ["src/render/gantt/Gantt.tsx", "src/render/ScheduleView.tsx"]) {
    const src = readFileSync(caller, "utf8");
    assert.match(src, /progressCalendarFor\(sheet, derived, /, `${caller} no longer uses the shared progress calendars`);
    assert.doesNotMatch(
      src,
      /compileCalendars\s*\(/,
      `${caller} compiles its OWN calendar — the chart and the announcement can now disagree`,
    );
  }
});

test("progressCalendarFor honours projectCalendar workdays and exceptions within ±400 padding", () => {
  const base = createScheduleSheet("PC test");
  const sheet: Sheet = {
    ...base,
    schedule: {
      ...base.schedule,
      projectCalendar: {
        ...DEFAULT_CALENDAR,
        id: "cal_6day",
        name: "Six-day + site shutdown",
        workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
        exceptions: [{ date: "2026-04-06", working: false }],
      },
    },
  };
  const cal = progressCalendarFor(sheet, null, WINDOW)("any")!;
  assert.equal(cal.id, "cal_6day");
  // 2026-04-04 is Saturday (working in 6-day week); 2026-04-06 is Monday shutdown exception
  assert.equal(cal.isWorking(toDayIndex("2026-04-04")), true);
  assert.equal(cal.isWorking(toDayIndex("2026-04-06")), false);
  const from = toDayIndex(WINDOW.from);
  const to = toDayIndex(WINDOW.to);
  assert.doesNotThrow(() => cal.isWorking(from - 400));
  assert.throws(() => cal.isWorking(to + 401));
});
