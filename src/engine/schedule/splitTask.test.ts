/**
 * §4.2's split task — a pause in a row's work, in the ENGINE (2026-10-07).
 *
 * The rules under test (`spec.md` §4.2): Duration stays the work; a pause pushes the finish out by
 * its days in the row's own unit (working days of its calendar, calendar days on an `ed` row);
 * successors follow the finish and the start as for any row; the backward pass lays the same span
 * back, so float is the same answer from either side; a started row pauses only its remaining
 * work; and a programme with no pause produces byte-for-byte the result it always did.
 *
 * ⚠ Every pushed date is asserted beside its CONTROL — the same row without the pause — so a
 * mutant that drops the pause (or counts it twice) fails in one direction or the other.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { DEFAULT_CALENDAR, type CalendarDef } from "../calendar/calendar";
import type { ScheduleInput, TaskInput } from "./types";
import { scheduleSheet } from "../bridge";
import { demoSheet } from "../../model/factory";
import type { Sheet } from "../../model";

// 2026-01-05 is a Monday.
const run = (tasks: TaskInput[], extra: Partial<ScheduleInput> = {}) =>
  schedule({ tasks, calendars: [DEFAULT_CALENDAR], projectCalendarId: DEFAULT_CALENDAR.id, projectStart: "2026-01-05", ...extra });
const seg = (r: ReturnType<typeof run>, id: string) => r.tasks.get(id)!.segments?.map((s) => [s.start, s.finish, s.splitIndex ?? null]);

test("a 2-day pause after 3 days of work pushes a 5d task's finish out by 2 WORKING days — control: no pause", () => {
  const plain = run([{ id: "A", durationDays: 5 }]);
  assert.equal(plain.tasks.get("A")!.finish, "2026-01-09", "control: Mon→Fri");
  assert.equal(plain.tasks.get("A")!.segments, undefined, "control: an unsplit task has no pieces");
  const r = run([{ id: "A", durationDays: 5, splits: [{ after: 3, days: 2 }] }]);
  const a = r.tasks.get("A")!;
  assert.equal(a.start, "2026-01-05");
  assert.equal(a.finish, "2026-01-13", "Mon–Wed worked, Thu–Fri paused, the weekend, Mon–Tue worked");
  assert.deepEqual(seg(r, "A"), [["2026-01-05", "2026-01-07", null], ["2026-01-12", "2026-01-13", 0]]);
  assert.deepEqual(a.explanation.pauses, [{ after: 3, days: 2 }]);
  assert.equal(a.remainingDays, 5, "the pause is not work: remaining is still the duration");
});

test("a WEEKEND inside a pause is not counted — a 1-working-day pause on a Friday resumes Monday", () => {
  const r = run([{ id: "A", durationDays: 5, splits: [{ after: 4, days: 1 }] }]);
  assert.deepEqual(seg(r, "A"), [["2026-01-05", "2026-01-08", null], ["2026-01-12", "2026-01-12", 0]]);
  assert.equal(r.tasks.get("A")!.finish, "2026-01-12");
});

test("on a 7-day calendar the same pause DOES use the weekend — the row's own calendar", () => {
  const seven: CalendarDef = { id: "seven", name: "7-day", workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] };
  const r = schedule({
    tasks: [{ id: "A", durationDays: 5, calendarId: "seven", splits: [{ after: 4, days: 1 }] }],
    calendars: [DEFAULT_CALENDAR, seven],
    projectCalendarId: DEFAULT_CALENDAR.id,
    projectStart: "2026-01-05",
  });
  assert.deepEqual(seg(r, "A"), [["2026-01-05", "2026-01-08", null], ["2026-01-10", "2026-01-10", 0]], "Fri paused, Sat worked");
});

test("successors follow the pushed FINISH (FS) but not a START that did not move (SS)", () => {
  const tasks = (splits?: TaskInput["splits"]): TaskInput[] => [
    { id: "A", durationDays: 5, ...(splits ? { splits } : {}) },
    { id: "FS", durationDays: 1, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    { id: "SS", durationDays: 1, predecessors: [{ from: "A", type: "SS", lagDays: 1 }] },
    { id: "FF", durationDays: 1, predecessors: [{ from: "A", type: "FF", lagDays: 0 }] },
  ];
  const plain = run(tasks());
  const split = run(tasks([{ after: 3, days: 2 }]));
  assert.equal(plain.tasks.get("FS")!.start, "2026-01-12", "control");
  assert.equal(split.tasks.get("FS")!.start, "2026-01-14", "two working days later");
  assert.equal(split.tasks.get("FF")!.finish, "2026-01-13", "FF finishes with the pushed finish");
  assert.equal(split.tasks.get("SS")!.start, plain.tasks.get("SS")!.start, "the start did not move, so SS did not");
});

test("⚠ backward pass and float are SYMMETRIC: work 5 + pause 2 has exactly the late dates and float of a 7-day span", () => {
  const net = (a: TaskInput): TaskInput[] => [
    a,
    { id: "B", durationDays: 2, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    { id: "C", durationDays: 15 },
  ];
  const split = run(net({ id: "A", durationDays: 5, splits: [{ after: 3, days: 2 }] }));
  const span = run(net({ id: "A", durationDays: 7 }));
  for (const id of ["A", "B"]) {
    const s = split.tasks.get(id)!;
    const p = span.tasks.get(id)!;
    assert.deepEqual(
      [s.start, s.finish, s.lateStart, s.lateFinish, s.totalFloat, s.freeFloat],
      [p.start, p.finish, p.lateStart, p.lateFinish, p.totalFloat, p.freeFloat],
      `${id}: a split row reads differently from the forward and backward side`,
    );
  }
  assert.equal(split.tasks.get("A")!.totalFloat, 6, "C's 15 days less A+B's 9");
  // Control: the unsplit 5d A has two more days of float — the pause really consumed them.
  assert.equal(run(net({ id: "A", durationDays: 5 })).tasks.get("A")!.totalFloat, 8);
});

test("a pause on the driving chain makes the chain critical and moves the project finish", () => {
  const r = run([
    { id: "A", durationDays: 5, splits: [{ after: 2, days: 3 }] },
    { id: "B", durationDays: 2, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    { id: "C", durationDays: 9 },
  ]);
  assert.equal(r.projectFinish, "2026-01-16", "A ends Wed 14 (5 work + 3 pause), B Thu–Fri");
  assert.equal(r.tasks.get("A")!.critical, true);
  assert.equal(r.tasks.get("C")!.totalFloat, 1);
});

test("an ELAPSED row pauses in CALENDAR days — a 3-day pause in a 7ed cure is 3 days whatever the weekday", () => {
  const r = run([
    { id: "Cure", durationDays: 7, elapsed: true, splits: [{ after: 2, days: 3 }] },
    { id: "Strip", durationDays: 2, predecessors: [{ from: "Cure", type: "FS", lagDays: 0 }] },
  ]);
  assert.deepEqual(seg(r, "Cure"), [["2026-01-05", "2026-01-06", null], ["2026-01-10", "2026-01-14", 0]]);
  assert.equal(r.tasks.get("Cure")!.finish, "2026-01-14", "control would be 01-11: seven calendar days");
  assert.equal(run([{ id: "Cure", durationDays: 7, elapsed: true }]).tasks.get("Cure")!.finish, "2026-01-11");
  assert.equal(r.tasks.get("Strip")!.start, "2026-01-15");
  assert.equal(r.tasks.get("Cure")!.totalFloat, 0, "the backward pass lays the elapsed pause back too");
});

test("a STARTED row pauses only its remaining work — a pause in the work already done moves nothing", () => {
  // 6d task, 2 done (actual start Mon 05, data date Wed 07), 4 left. Pause A is in history; B is ahead.
  const base: TaskInput = { id: "A", durationDays: 6, actualStart: "2026-01-05", remainingDurationDays: 4 };
  const succ: TaskInput = { id: "B", durationDays: 1, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] };
  const opts = { dataDate: "2026-01-07" };
  const plain = run([base, succ], opts);
  assert.equal(plain.tasks.get("A")!.finish, "2026-01-12", "control: 4 days from Wed");
  const history = run([{ ...base, splits: [{ after: 1, days: 5 }] }, succ], opts);
  assert.equal(history.tasks.get("A")!.finish, "2026-01-12", "a pause in the work already done changes nothing");
  assert.equal(history.tasks.get("A")!.segments, undefined, "and is not drawn");
  const ahead = run([{ ...base, splits: [{ after: 4, days: 2 }] }, succ], opts);
  const a = ahead.tasks.get("A")!;
  assert.equal(a.finish, "2026-01-14", "the pause after 4 days (2 days into the remainder) pushes 2 days");
  assert.deepEqual(seg(ahead, "A"), [["2026-01-05", "2026-01-08", null], ["2026-01-13", "2026-01-14", 0]]);
  assert.equal(ahead.tasks.get("B")!.start, "2026-01-15");
  assert.equal(a.totalFloat, 0, "the backward pass lays the started row's pause back as well");
  assert.equal(a.lateStart, "2026-01-07", "the remainder's late start is where it resumes");
});

/**
 * ⚠ Pinned by the 0.6.5 mutation sweep. `pausesWithin` takes the pauses STRICTLY inside the work it
 * lays; a pause sitting exactly where the remainder resumes (after 2 days, with 2 done) is at its
 * start, not inside it — as `after 0d` is refused on an unstarted row — and moves nothing.
 */
test("a STARTED row's pause exactly where the remainder resumes is not inside it, and moves nothing", () => {
  const base: TaskInput = { id: "A", durationDays: 6, actualStart: "2026-01-05", remainingDurationDays: 4 };
  const opts = { dataDate: "2026-01-07" };
  assert.equal(run([base], opts).tasks.get("A")!.finish, "2026-01-12", "control: 4 days from Wed");
  const atEdge = run([{ ...base, splits: [{ after: 2, days: 2 }] }], opts).tasks.get("A")!;
  assert.equal(atEdge.finish, "2026-01-12");
  assert.equal(atEdge.segments, undefined);
  // Control: one day further in, it IS inside the remainder and pushes the finish by its two days.
  assert.equal(run([{ ...base, splits: [{ after: 3, days: 2 }] }], opts).tasks.get("A")!.finish, "2026-01-14");
});

/**
 * ⚠ Pinned by the 0.6.5 mutation sweep. The compiled window is sized from each row's SPAN, and a
 * pause lengthens the span exactly as work would; leave the pause out of the sizing and a long one
 * (a permit lapsing for two years) runs the row off the end of the window.
 */
test("a LONG pause is inside the compiled window — 1 day, 500 days paused, 1 day ends where 502 days of work would", () => {
  const work = run([{ id: "A", durationDays: 502 }]).tasks.get("A")!.finish;
  const paused = run([{ id: "A", durationDays: 2, splits: [{ after: 1, days: 500 }] }]).tasks.get("A")!;
  assert.equal(paused.finish, work);
  assert.equal(paused.start, "2026-01-05");
});

test("a FINISHED row's dates are its actuals — a pause it carries is history, not drawn and not added", () => {
  const r = run([{ id: "A", durationDays: 5, actualStart: "2026-01-05", actualFinish: "2026-01-13", splits: [{ after: 3, days: 2 }] }], { dataDate: "2026-01-20" });
  const a = r.tasks.get("A")!;
  assert.deepEqual([a.start, a.finish], ["2026-01-05", "2026-01-13"]);
  assert.equal(a.segments, undefined);
  // Control: the same row unfinished IS drawn in pieces.
  assert.equal(run([{ id: "A", durationDays: 5, splits: [{ after: 3, days: 2 }] }]).tasks.get("A")!.segments?.length, 2);
});

test("a pause past the end of the work, or on a summary, does nothing and is REPORTED", () => {
  const r = run([
    { id: "P", durationDays: 1, splits: [{ after: 1, days: 2 }] },
    { id: "A", durationDays: 3, parentId: "P" },
    { id: "T", durationDays: 3, splits: [{ after: 3, days: 2 }] },
  ]);
  assert.equal(r.tasks.get("T")!.finish, "2026-01-07", "a pause after the last day of work does nothing");
  assert.ok(r.warnings.some((w) => /Row T pauses after 3 day\(s\) of work but has 3/.test(w)), r.warnings.join(" | "));
  assert.ok(r.warnings.some((w) => /Row P is a summary and carries a pause/.test(w)));
  assert.equal(r.tasks.get("P")!.finish, "2026-01-07", "a summary still spans its child");
  // Control: a pause inside the work raises neither.
  assert.deepEqual(run([{ id: "T", durationDays: 4, splits: [{ after: 3, days: 2 }] }]).warnings, []);
});

test("an UNREADABLE Splits cell is laid without a pause and SAID, never silently dropped", () => {
  const r = run([{ id: "A", durationDays: 3, splitsUnreadable: '"soon" is not a pause' }]);
  assert.equal(r.tasks.get("A")!.finish, "2026-01-07");
  assert.ok(r.warnings.some((w) => /Row A's pauses could not be read/.test(w)));
});

test("hour precision: a pause is whole days of the calendar's hours, and the pieces carry their moments", () => {
  const shifted: CalendarDef = { id: "cal_default", name: "Shifts", workdays: DEFAULT_CALENDAR.workdays, shifts: [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }] };
  const go = (splits?: TaskInput["splits"]) =>
    schedule({
      tasks: [
        { id: "A", durationDays: 2, ...(splits ? { splits } : {}) },
        { id: "B", durationDays: 0.5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
      ],
      calendars: [shifted],
      projectCalendarId: shifted.id,
      projectStart: "2026-01-05",
      hourPrecision: true,
    });
  const plain = go();
  const r = go([{ after: 1, days: 1 }]);
  assert.equal(plain.tasks.get("A")!.finish, "2026-01-06", "control");
  assert.equal(r.tasks.get("A")!.finish, "2026-01-07", "one working day later");
  assert.deepEqual(r.tasks.get("A")!.finishAt, { day: r.tasks.get("A")!.finishDay, minute: 16 * 60 + 59 }, "finishes at the end of Wednesday's work");
  const segs = r.tasks.get("A")!.segments!;
  assert.equal(segs.length, 2);
  assert.deepEqual([segs[1]!.start, segs[1]!.startAt?.minute], ["2026-01-07", 8 * 60], "resumes at 08:00 Wednesday");
  assert.equal(r.tasks.get("B")!.start, "2026-01-08");
  assert.equal(r.tasks.get("A")!.totalFloat, 0);
});

test("a MANUAL row's typed finish is the person's: a piece is never drawn past it", () => {
  const r = run([{ id: "M", durationDays: 5, scheduling: "manual", manualStart: "2026-01-05", manualFinish: "2026-01-08", splits: [{ after: 3, days: 2 }] }]);
  const m = r.tasks.get("M")!;
  assert.equal(m.finish, "2026-01-08");
  assert.equal(m.segments, undefined, "the pause would start after the typed finish — the bar is drawn whole");
});

test("⛔ a programme with NO pause is byte-identical: the worked example with an empty Splits column, and without one", () => {
  const sheet = demoSheet() as Sheet;
  const without: Sheet = { ...sheet, columns: sheet.columns.filter((c) => c.system !== "splits") };
  assert.notEqual(without.columns.length, sheet.columns.length, "control: the worked example carries the Splits column");
  const a = scheduleSheet(sheet)!;
  const b = scheduleSheet(without)!;
  const dump = (r: typeof a) => JSON.stringify({ ...r, tasks: [...r.tasks.entries()] });
  assert.equal(dump(a), dump(b));
  assert.ok(![...a.tasks.values()].some((t) => "segments" in t || "pauses" in t.explanation), "no key is even present");
  // And an empty list on the input is the same as none.
  const tasks: TaskInput[] = [{ id: "A", durationDays: 5 }, { id: "B", durationDays: 2, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }];
  assert.equal(dump(run(tasks)), dump(run(tasks.map((t) => ({ ...t, splits: [] })))));
});
