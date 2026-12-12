import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { DEFAULT_CALENDAR, type CalendarDef } from "../calendar/calendar";
import { derivedCellText, summaryDurationText } from "../../model/derived";
import type { ScheduleInput, TaskInput } from "./types";

/**
 * §4.8's summary DURATION — *"working days between, on the summary's calendar"*.
 *
 * Found on 2026-09-28 making the amalgative.com Sequence hero: every phase of an
 * imported programme showed `1d` in the Duration column, the value its import
 * left in the cell, because nothing derived it. Dates below were counted by hand
 * against a 2026 wall calendar. March 2026: Mon 2, 9, 16, 23, 30.
 */
const base = (tasks: TaskInput[], extra: Partial<ScheduleInput> = {}): ScheduleInput => ({
  tasks,
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
  projectStart: "2026-03-02",
  ...extra,
});
const fs = (from: string) => [{ from, type: "FS" as const, lagDays: 0 }];

/** P = { A 5d, B 3d FS from A }: A Mon 2 – Fri 6, B Mon 9 – Wed 11. */
const phase = (pExtra: Partial<TaskInput> = {}): TaskInput[] => [
  // ⚠ The `1` is the imported cell's value — exactly what the hero showed.
  { id: "P", durationDays: 1, ...pExtra },
  { id: "A", parentId: "P", durationDays: 5 },
  { id: "B", parentId: "P", durationDays: 3, predecessors: fs("A") },
];

test("a summary's duration is the working days of its span, not its cell", () => {
  const r = schedule(base(phase()));
  const p = r.tasks.get("P")!;
  assert.equal(p.start, "2026-03-02");
  assert.equal(p.finish, "2026-03-11");
  // Mon 2 – Fri 6 is 5, Mon 9 – Wed 11 is 3: 8 working days.
  assert.equal(p.spanDays, 8);
});

test("the span is counted on the CALENDAR — a holiday inside it is not a working day", () => {
  // Tue 10 Mar is a site shutdown: B runs Mon 9, Wed 11, Thu 12. The span Mon 2
  // – Thu 12 is 9 weekdays and 8 working days.
  const cal: CalendarDef = {
    ...DEFAULT_CALENDAR,
    exceptions: [{ date: "2026-03-10", working: false, note: "shutdown" }],
  };
  const r = schedule(base(phase(), { calendars: [cal] }));
  assert.equal(r.tasks.get("P")!.finish, "2026-03-12");
  assert.equal(r.tasks.get("P")!.spanDays, 8, "9 would be a weekday count");
});

test("…on the SUMMARY's calendar, not the project's", () => {
  // The same children on the 5-day project calendar, but P itself names a 7-day
  // calendar: Mon 2 – Wed 11 is 10 days on it.
  const seven: CalendarDef = {
    id: "cal_seven",
    name: "7-day",
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
    hoursPerDay: 8,
  };
  const r = schedule(base(phase({ calendarId: "cal_seven" }), { calendars: [DEFAULT_CALENDAR, seven] }));
  assert.equal(r.tasks.get("P")!.finish, "2026-03-11");
  assert.equal(r.tasks.get("P")!.spanDays, 10);
});

test("nested summaries each count their own span; a task carries no span", () => {
  // Q = { P = {A, B}, C 2d FS from B }: C Thu 12 – Fri 13, so Q is Mon 2 – Fri 13.
  const r = schedule(
    base([
      { id: "Q", durationDays: 1 },
      ...phase({ parentId: "Q" }),
      { id: "C", parentId: "Q", durationDays: 2, predecessors: fs("B") },
    ]),
  );
  assert.equal(r.tasks.get("P")!.spanDays, 8);
  assert.equal(r.tasks.get("Q")!.spanDays, 10);
  assert.equal("spanDays" in r.tasks.get("A")!, false, "a task's duration is its authored one");
});

test("a summary of nothing but milestones is 0d, not the 1d its single day would count", () => {
  const r = schedule(
    base([
      { id: "P", durationDays: 1 },
      { id: "M1", parentId: "P", durationDays: 0 },
      { id: "M2", parentId: "P", durationDays: 0 },
    ]),
  );
  assert.equal(r.tasks.get("P")!.spanDays, 0);
});

test("the Duration cell shows the span on a summary and defers to the cell on a task", () => {
  const r = schedule(base(phase()));
  const col = { system: "duration" };
  assert.equal(summaryDurationText(col, r.tasks.get("P")), "8d");
  assert.equal(derivedCellText(col, r.tasks.get("P"), "P", undefined), "8d", "the detail panel and the plotter read this");
  assert.equal(summaryDurationText(col, r.tasks.get("A")), null);
  assert.equal(derivedCellText(col, r.tasks.get("A"), "A", undefined), null, "a task's cell is authored");
  assert.equal(summaryDurationText({ system: "finish" }, r.tasks.get("P")), null);
  // ⚠ The grid's display style applies, as it does to an authored duration.
  assert.equal(summaryDurationText(col, r.tasks.get("P"), "long"), "8 days");
});
