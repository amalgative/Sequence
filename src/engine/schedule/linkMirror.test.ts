/**
 * ⛔ The backward pass reads a link EXACTLY as the forward pass does — the same calendar, the same
 * kind of lag — only in reverse.
 *
 * ## Found 2026-10-03, fixing the weekend-finish bug (97b2feb)
 *
 * The forward pass lays a link on the SUCCESSOR's calendar and honours an ELAPSED lag (`+3ed`,
 * calendar days, §4.2/§4.4). The backward pass (and free float) laid the same link on the
 * PREDECESSOR's calendar and treated every lag as working days. Two quirks, one cause:
 *
 * 1. **Elapsed lag.** A 5d task Mon 2 – Fri 6 with FS+3ed: its successor starts Tue 10 (Sat, Sun,
 *    Mon are the three days). Backwards, three WORKING days before Tue 10 is Thu 5, so the
 *    predecessor "had to finish" Wed 4 — two days of NEGATIVE float on a chain that is on time.
 * 2. **Which calendar.** A 7-day row feeding a Mon–Fri row with FS+2d: forwards, two Mon–Fri days
 *    after the finish. Backwards, two 7-day days — the weekend counted as lag — handing the
 *    predecessor phantom float (or, the other way round, phantom negative float).
 *
 * Every case sits beside a CONTROL where the quirk cannot matter — one calendar, a working-day lag —
 * which reads the same before and after the fix.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { drivingPathBack, drivingPathForward } from "./drivingPath";
import { DEFAULT_CALENDAR, type CalendarDef } from "../calendar/calendar";
import type { Link, ScheduleInput, TaskInput } from "./types";

const SEVEN_DAY: CalendarDef = {
  id: "cal_7",
  name: "7-day",
  workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
  hoursPerDay: 8,
};

/** Mon 2 Mar 2026 unless stated; Mon–Fri project calendar, plus a 7-day one to name. */
const run = (tasks: TaskInput[], projectStart = "2026-03-02"): ReturnType<typeof schedule> =>
  schedule({
    tasks,
    calendars: [DEFAULT_CALENDAR, SEVEN_DAY],
    projectCalendarId: DEFAULT_CALENDAR.id,
    projectStart,
  } satisfies ScheduleInput);

const link = (from: string, type: Link["type"], lagDays: number, lagElapsed = false): Link[] => [
  { from, type, lagDays, ...(lagElapsed ? { lagElapsed: true } : {}) },
];
const row = (r: ReturnType<typeof schedule>, id: string) => r.tasks.get(id)!;

// ─── Quirk 1: an ELAPSED lag is calendar days backwards too ─────────────────────────────────────

test("⛔ FS+3ed over a weekend: the predecessor is on time — float 0, not -2", () => {
  // A 5d Mon 2 – Fri 6 → +3ed (Sat 7, Sun 8, Mon 9) → B 1d Tue 10, the last row.
  const r = run([{ id: "A", durationDays: 5 }, { id: "B", durationDays: 1, predecessors: link("A", "FS", 3, true) }]);
  assert.equal(row(r, "B").start, "2026-03-10", "the forward pass already counts the lag as calendar days");
  assert.equal(row(r, "A").lateFinish, "2026-03-06", "A may finish Fri 6 and no later");
  assert.equal(row(r, "A").totalFloat, 0, "the whole chain is the longest path");
  assert.equal(row(r, "A").freeFloat, 0, "B follows A's lag immediately");
});

test("control: FS+3d — a working-day lag — reads float 0 before and after", () => {
  const r = run([{ id: "A", durationDays: 5 }, { id: "B", durationDays: 1, predecessors: link("A", "FS", 3) }]);
  assert.equal(row(r, "B").start, "2026-03-12", "three WORKING days: Mon 9, Tue 10, Wed 11");
  assert.equal(row(r, "A").lateFinish, "2026-03-06");
  assert.equal(row(r, "A").totalFloat, 0);
  assert.equal(row(r, "A").freeFloat, 0);
});

test("⛔ an elapsed lag that can absorb a weekend gives the predecessor that float", () => {
  // A 2d Mon 2 – Tue 3 → FS+2ed → B 1d Fri 6. C 6d (Mon 2 – Mon 9) sets the finish, so B may start
  // Mon 9. A may finish as late as Fri 6: +2ed is Sat 7 – Sun 8, and B still starts Mon 9.
  const r = run([
    { id: "A", durationDays: 2 },
    { id: "B", durationDays: 1, predecessors: link("A", "FS", 2, true) },
    { id: "C", durationDays: 6 },
  ]);
  assert.equal(row(r, "B").start, "2026-03-06");
  assert.equal(row(r, "B").lateStart, "2026-03-09");
  assert.equal(row(r, "A").lateFinish, "2026-03-06", "Fri 6 — not Wed 4 (three working days before Mon 9)");
  assert.equal(row(r, "A").totalFloat, 3);
});

test("⛔ SS+5ed from a Wednesday: the successor's late start is reached back in calendar days", () => {
  // Project starts Wed 4. A 1d Wed 4 → SS+5ed → B 1d Mon 9, the last row.
  const r = run([{ id: "A", durationDays: 1 }, { id: "B", durationDays: 1, predecessors: link("A", "SS", 5, true) }], "2026-03-04");
  assert.equal(row(r, "B").start, "2026-03-09");
  assert.equal(row(r, "A").lateStart, "2026-03-04", "Wed 4, not Mon 2 (five working days before Mon 9)");
  assert.equal(row(r, "A").totalFloat, 0);
  assert.equal(row(r, "A").freeFloat, 0);
});

test("⛔ FF+5ed from a Wednesday: the same, on the finish", () => {
  const r = run([{ id: "A", durationDays: 1 }, { id: "B", durationDays: 1, predecessors: link("A", "FF", 5, true) }], "2026-03-04");
  assert.equal(row(r, "B").finish, "2026-03-09");
  assert.equal(row(r, "A").lateFinish, "2026-03-04", "Wed 4, not Mon 2");
  assert.equal(row(r, "A").totalFloat, 0);
  assert.equal(row(r, "A").freeFloat, 0);
});

test("control: SS+5d and FF+5d from a Wednesday — working-day lags — read float 0 before and after", () => {
  for (const type of ["SS", "FF"] as const) {
    const r = run([{ id: "A", durationDays: 1 }, { id: "B", durationDays: 1, predecessors: link("A", type, 5) }], "2026-03-04");
    assert.equal(row(r, "A").totalFloat, 0, type);
    assert.equal(row(r, "A").freeFloat, 0, type);
  }
});

// ─── Quirk 2: the link runs on the SUCCESSOR's calendar, both ways ───────────────────────────────

test("⛔ a 7-day predecessor feeding a Mon–Fri successor with FS+2d has NO float", () => {
  // A (7-day) 3d Mon 2 – Wed 4 → FS+2d on B's Mon–Fri calendar (Thu 5, Fri 6) → B 1d Mon 9, last.
  // If A finished Fri 6, two Mon–Fri days of lag would push B to Wed 11: A has no float at all.
  const r = run([
    { id: "A", durationDays: 3, calendarId: SEVEN_DAY.id },
    { id: "B", durationDays: 1, predecessors: link("A", "FS", 2) },
  ]);
  assert.equal(row(r, "B").start, "2026-03-09");
  assert.equal(row(r, "A").lateFinish, "2026-03-04", "Wed 4 — not Fri 6 (the lag counted as Sat 7 – Sun 8)");
  assert.equal(row(r, "A").totalFloat, 0);
  assert.equal(row(r, "A").freeFloat, 0);
});

test("⛔ a Mon–Fri predecessor feeding a 7-day successor with FS+2d has no NEGATIVE float", () => {
  // A 5d Mon 2 – Fri 6 → FS+2d on B's 7-day calendar (Sat 7, Sun 8) → B 1d Mon 9, last.
  const r = run([
    { id: "A", durationDays: 5 },
    { id: "B", durationDays: 1, calendarId: SEVEN_DAY.id, predecessors: link("A", "FS", 2) },
  ]);
  assert.equal(row(r, "B").start, "2026-03-09");
  assert.equal(row(r, "A").lateFinish, "2026-03-06", "Fri 6 — not Wed 4 (three Mon–Fri days before Mon 9)");
  assert.equal(row(r, "A").totalFloat, 0);
  assert.equal(row(r, "A").freeFloat, 0);
});

test("control: with NO lag the two rules agree — a 7-day predecessor before a Monday may finish SUNDAY", () => {
  // A (7-day) 3d Mon 2 – Wed 4 → FS → B 3d (Mon–Fri) Thu 5 – Mon 9. C 8d Mon 2 – Wed 11 sets the
  // finish, so B may start Mon 9 — and A may finish Sun 8, a day A works, since B still starts
  // Monday. Green before the fix too: with no lag only the one-day gap is counted. ⚠ It is here to
  // pin that the gap is ONE CALENDAR DAY put on A's calendar — not one of B's working days (Fri 6).
  const r = run([
    { id: "A", durationDays: 3, calendarId: SEVEN_DAY.id },
    { id: "B", durationDays: 3, predecessors: link("A", "FS", 0) },
    { id: "C", durationDays: 8 },
  ]);
  assert.equal(row(r, "B").lateStart, "2026-03-09");
  assert.equal(row(r, "A").lateFinish, "2026-03-08", "Sun 8 — A works Sundays");
  assert.equal(row(r, "A").totalFloat, 4, "Mon 2 … Fri 6 as its latest start, on A's own 7-day calendar");
});

test("control: the same chains on ONE calendar read the same before and after", () => {
  const sameFs = run([{ id: "A", durationDays: 3 }, { id: "B", durationDays: 1, predecessors: link("A", "FS", 2) }]);
  assert.equal(row(sameFs, "B").start, "2026-03-09");
  assert.equal(row(sameFs, "A").lateFinish, "2026-03-04");
  assert.equal(row(sameFs, "A").totalFloat, 0);
  assert.equal(row(sameFs, "A").freeFloat, 0);
  const seven = run([
    { id: "A", durationDays: 5, calendarId: SEVEN_DAY.id },
    { id: "B", durationDays: 1, calendarId: SEVEN_DAY.id, predecessors: link("A", "FS", 2) },
  ]);
  assert.equal(row(seven, "B").start, "2026-03-09", "7-day: Fri 6 finish, Sat 7 – Sun 8 lag, Mon 9");
  assert.equal(row(seven, "A").lateFinish, "2026-03-06");
  assert.equal(row(seven, "A").totalFloat, 0);
});

test("⛔ SS+2d from a 7-day row into a Mon–Fri row counts the lag on the successor's days", () => {
  // A (7-day) 1d from Thu 5 (project start) → SS+2d on B's calendar: Thu 5 + 2 Mon–Fri days = Mon 9.
  // B 1d Mon 9, last. A starting Fri 6 would push B to Tue 10: A's start has no float.
  const r = run(
    [
      { id: "A", durationDays: 1, calendarId: SEVEN_DAY.id },
      { id: "B", durationDays: 1, predecessors: link("A", "SS", 2) },
    ],
    "2026-03-05",
  );
  assert.equal(row(r, "B").start, "2026-03-09");
  assert.equal(row(r, "A").lateStart, "2026-03-05", "Thu 5 — not Sat 7 (two 7-day days before Mon 9)");
  assert.equal(row(r, "A").totalFloat, 0);
  assert.equal(row(r, "A").freeFloat, 0);
});

// ─── The mirror of the forward snap: a successor's non-working late date is read BACK ──────────

test("⚠ SS+0 into an elapsed row whose late start is a Sunday: the predecessor must start by the Friday", () => {
  // C 7d Mon 2 – Tue 10 sets the finish, so S 3ed's late dates read Sun 8 – Tue 10. Forwards, SS+0
  // starts S on the first working day at or after P's start, so P starting Mon 9 would run S Mon 9
  // – Wed 11, past the finish. P must start by Fri 6. (Before this, `shift(Sun 8, 0)` snapped the
  // bound FORWARD to Mon 9 — not one of the two quirks, but the same missing inverse.)
  const r = run([
    { id: "P", durationDays: 1 },
    { id: "S", durationDays: 3, elapsed: true, predecessors: link("P", "SS", 0) },
    { id: "C", durationDays: 7 },
  ]);
  assert.equal(row(r, "S").lateStart, "2026-03-08", "control: S's late start is the Sunday");
  assert.equal(row(r, "P").lateStart, "2026-03-06", "Fri 6, not Mon 9");
  assert.equal(row(r, "P").totalFloat, 4);
});

// ─── The same rules by the hour (§4.2's hour precision runs its own arithmetic) ─────────────────

const OFFICE_SHIFTS = [
  { start: "08:00", end: "12:00" },
  { start: "13:00", end: "17:00" },
];
const OFFICE: CalendarDef = { ...DEFAULT_CALENDAR, id: "cal_office", hoursPerDay: undefined, shifts: OFFICE_SHIFTS };
const OFFICE_7: CalendarDef = { ...SEVEN_DAY, id: "cal_office_7", hoursPerDay: undefined, shifts: OFFICE_SHIFTS };
const hourly = (tasks: TaskInput[]): ReturnType<typeof schedule> =>
  schedule({
    tasks,
    calendars: [OFFICE, OFFICE_7],
    projectCalendarId: OFFICE.id,
    projectStart: "2026-03-02",
    hourPrecision: true,
  });

test("⛔ by the hour: FS+3ed over a weekend leaves the predecessor on time", () => {
  // A 5d Mon 2 08:00 – Fri 6 16:59. +3ed runs to Mon 9 17:00, so B 4h works Tue 10 08:00 – 11:59.
  // (B's start, snapped to Tue 10 08:00, is asserted further down.)
  const r = hourly([{ id: "A", durationDays: 5 }, { id: "B", durationDays: 0.5, predecessors: link("A", "FS", 3, true) }]);
  assert.deepEqual(r.warnings, [], "both calendars carry shifts, so this really is the minute axis");
  assert.equal(row(r, "B").finish, "2026-03-10");
  assert.equal(row(r, "A").lateFinish, "2026-03-06");
  assert.equal(row(r, "A").totalFloat, 0);
  assert.equal(row(r, "A").freeFloat, 0);
});

test("⛔ by the hour: a 7-day predecessor's FS+2d runs on the Mon–Fri successor's calendar", () => {
  // A (7-day shifts) 3d Mon 2 – Wed 4 16:59 → FS+2d on B's calendar: Thu 5 and Fri 6 → B Mon 9 08:00.
  const r = hourly([
    { id: "A", durationDays: 3, calendarId: OFFICE_7.id },
    { id: "B", durationDays: 0.5, predecessors: link("A", "FS", 2) },
  ]);
  assert.equal(row(r, "B").start, "2026-03-09");
  assert.equal(row(r, "A").lateFinish, "2026-03-04", "Wed 4 — not Fri 6");
  assert.equal(row(r, "A").totalFloat, 0);
  assert.equal(row(r, "A").freeFloat, 0);
});

test("⛔ by the hour: a LEAD into a Mon–Fri row is undone on that row's calendar", () => {
  // A (7-day shifts) 5d Mon 2 – Fri 6 16:59 → FS-1d: one Mon–Fri day before Mon 9 08:00 → B Fri 6
  // 08:00, 3d to Tue 10. A could finish as late as Sun 8 16:59 — the next Mon–Fri minute is still
  // Mon 9 08:00 — so it has two of its own (7-day) days of float. Read on A's calendar, the lead
  // was a 7-day day and A "had to" finish Fri 6.
  const r = hourly([
    { id: "A", durationDays: 5, calendarId: OFFICE_7.id },
    { id: "B", durationDays: 3, predecessors: link("A", "FS", -1) },
  ]);
  assert.equal(row(r, "B").start, "2026-03-06");
  assert.equal(row(r, "A").lateFinish, "2026-03-08", "Sun 8 — not Fri 6");
  assert.equal(row(r, "A").totalFloat, 2);
});

test("⚠ by the hour: SS+0 into an elapsed row whose late start is Saturday evening reads it BACK to Friday", () => {
  // C 7d Mon 2 08:00 – Tue 10 16:59 sets the finish, so S 3ed's late start is Sat 7 17:00 — not a
  // working minute. Forwards S starts at the first working minute at or after P's start, so P's
  // latest start is Fri 6 16:59; snapping S's bound FORWARD would let P start Mon 9 and S overrun.
  const r = hourly([
    { id: "P", durationDays: 0.5 },
    { id: "S", durationDays: 3, elapsed: true, predecessors: link("P", "SS", 0) },
    { id: "C", durationDays: 7 },
  ]);
  assert.equal(row(r, "S").lateStart, "2026-03-07", "control: S's late start is the Saturday");
  assert.equal(row(r, "P").lateStart, "2026-03-06", "Fri 6, not Mon 9");
});

// ─── An elapsed lag's answer lands on the SUCCESSOR's next working moment ───────────────────────
//
// Found with the fix above (3463e7a), fixed after it. Forwards, a start reached through an ELAPSED
// lag was not put on the successor's calendar: FS+1ed after a Thursday finish showed a Mon–Fri
// successor STARTING Saturday (its finish was right, because `finishOf` snaps before it counts).
// FF/SF were worse: a finish bound on a Saturday was snapped BACK to Friday by `startOf`, so the
// successor finished a day before the link allowed. A working-day lag always landed on a working
// day; an elapsed one now does too — and the backward pass undoes that snap exactly.

test("⛔ FS+1ed after a Thursday finish starts a Mon–Fri successor on MONDAY, not Saturday", () => {
  // A 4d Mon 2 – Thu 5 → +1ed (Fri 6) → the next calendar day is Sat 7 → B's next working day, Mon 9.
  const r = run([{ id: "A", durationDays: 4 }, { id: "B", durationDays: 1, predecessors: link("A", "FS", 1, true) }]);
  assert.equal(row(r, "B").start, "2026-03-09", "Mon 9 — B does not work Saturdays");
  assert.equal(row(r, "B").finish, "2026-03-09");
  assert.equal(row(r, "B").totalFloat, 0);
  assert.equal(row(r, "A").lateFinish, "2026-03-06", "A finishing Fri 6 still starts B Mon 9: one real day of float");
  assert.equal(row(r, "A").totalFloat, 1);
});

test("control: FS+1ed with no weekend in the way lands where it always did", () => {
  // A 2d Mon 2 – Tue 3 → +1ed (Wed 4) → B Thu 5, a working day either way.
  const r = run([{ id: "A", durationDays: 2 }, { id: "B", durationDays: 1, predecessors: link("A", "FS", 1, true) }]);
  assert.equal(row(r, "B").start, "2026-03-05");
  assert.equal(row(r, "A").totalFloat, 0);
});

test("⛔ SS+1ed from a Friday start starts the successor Monday", () => {
  // Project starts Fri 6. A 1d Fri 6 → SS+1ed → Sat 7 → B Mon 9.
  const r = run([{ id: "A", durationDays: 1 }, { id: "B", durationDays: 1, predecessors: link("A", "SS", 1, true) }], "2026-03-06");
  assert.equal(row(r, "B").start, "2026-03-09");
  assert.equal(row(r, "A").totalFloat, 0, "A starting Mon 9 would start B Tue 10");
});

test("⛔ FF+1ed from a Friday finish: the successor finishes MONDAY — never before the link allows", () => {
  // Project starts Fri 6. A 1d Fri 6 → FF+1ed → B may finish no earlier than Sat 7 → Mon 9.
  // Before the fix `startOf` snapped the Saturday bound BACK: B finished Fri 6, a day early.
  const r = run([{ id: "A", durationDays: 1 }, { id: "B", durationDays: 1, predecessors: link("A", "FF", 1, true) }], "2026-03-06");
  assert.equal(row(r, "B").finish, "2026-03-09");
  assert.equal(row(r, "B").start, "2026-03-09");
  assert.equal(row(r, "A").totalFloat, 0);
});

test("control: FF+1ed from a Wednesday finish — no weekend — reads the same before and after", () => {
  const r = run([{ id: "A", durationDays: 1 }, { id: "B", durationDays: 1, predecessors: link("A", "FF", 1, true) }], "2026-03-04");
  assert.equal(row(r, "B").finish, "2026-03-05");
});

test("⛔ an ELAPSED successor reached through an elapsed lag starts on a working day too", () => {
  // A 4d Mon 2 – Thu 5 → FS+1ed → Sat 7 → S 3ed starts Mon 9 (its calendar's next working day) and
  // runs Mon 9 – Wed 11. An elapsed row's START is a working point everywhere else in the pass.
  const r = run([
    { id: "A", durationDays: 4 },
    { id: "S", durationDays: 3, elapsed: true, predecessors: link("A", "FS", 1, true) },
  ]);
  assert.equal(row(r, "S").start, "2026-03-09");
  assert.equal(row(r, "S").finish, "2026-03-11");
});

/**
 * ⛔ The empirical mirror: hold `id` to its own late start with a start-no-earlier-than and the
 * project finish must NOT move; hold it to `later` (its next working day) and it MUST. Whatever the
 * backward pass computed, this asks the forward pass whether it was true.
 */
function assertLateStartIsExact(tasks: TaskInput[], id: string, expectedLateStart: string, later: string): void {
  const base = run(tasks);
  assert.equal(row(base, id).lateStart, expectedLateStart, `${id}'s late start`);
  const pinned = (date: string) =>
    run(tasks.map((t) => (t.id === id ? { ...t, constraint: "startNoEarlierThan" as const, constraintDate: date } : t)))
      .projectFinish;
  assert.equal(pinned(expectedLateStart), base.projectFinish, `${id} starting ${expectedLateStart} must not move the finish`);
  assert.notEqual(pinned(later), base.projectFinish, `${id} starting ${later} must move the finish`);
}

test("⛔ mirror: SS+1ed into an elapsed row whose late start is a Sunday — the predecessor must start THURSDAY", () => {
  // C 7d Mon 2 – Tue 10 sets the finish; S 3ed's late dates are Sun 8 – Tue 10. Forwards, S starts
  // at the first working day at or after P's start + 1ed. P on Fri 6 → Sat 7 → S Mon 9 – Wed 11,
  // past the finish. P on Thu 5 → S Fri 6. So P's latest start is Thu 5 (float 3), not Fri 6.
  const tasks: TaskInput[] = [
    { id: "P", durationDays: 1 },
    { id: "S", durationDays: 3, elapsed: true, predecessors: link("P", "SS", 1, true) },
    { id: "C", durationDays: 7 },
  ];
  const r = run(tasks);
  assert.equal(row(r, "S").lateStart, "2026-03-08", "control: S's late start is the Sunday");
  assert.equal(row(r, "P").totalFloat, 3);
  assertLateStartIsExact(tasks, "P", "2026-03-05", "2026-03-06");
});

test("⛔ mirror: FF+1ed into an elapsed row whose late finish is a Saturday — the predecessor must finish THURSDAY", () => {
  // C 7d Mon 2 – Tue 10 sets the finish. D 2d FS after B must start Mon 9, so B 2ed may finish Sat
  // 7 at the latest (started Fri 6, a working day). FF+1ed: B finishes no earlier than the first
  // working day at or after A's finish + 1ed. A on Fri 6 → Sat 7 → Mon 9: B, then D, run late.
  // A on Thu 5 → Fri 6. So A's latest start (1d: and finish) is Thu 5, not Fri 6.
  const tasks: TaskInput[] = [
    { id: "A", durationDays: 1 },
    { id: "B", durationDays: 2, elapsed: true, predecessors: link("A", "FF", 1, true) },
    { id: "D", durationDays: 2, predecessors: link("B", "FS", 0) },
    { id: "C", durationDays: 7 },
  ];
  assert.equal(row(run(tasks), "B").lateFinish, "2026-03-07", "control: B's late finish is the Saturday");
  assertLateStartIsExact(tasks, "A", "2026-03-05", "2026-03-06");
});

test("control (mirror): FS+1ed after a Thursday finish — the late start agrees with the forward pass", () => {
  // C 6d Mon 2 – Mon 9 sets the finish. A 4d → FS+1ed → B 1d. A finishing Fri 6 still starts B Mon 9,
  // so A may start Tue 3; starting Wed 4 finishes it Mon 9 → B Wed 11.
  const tasks: TaskInput[] = [
    { id: "A", durationDays: 4 },
    { id: "B", durationDays: 1, predecessors: link("A", "FS", 1, true) },
    { id: "C", durationDays: 6 },
  ];
  assertLateStartIsExact(tasks, "A", "2026-03-03", "2026-03-04");
});

test("⛔ by the hour: FS+3ed after a Friday finish starts the successor Tuesday 08:00", () => {
  // A 5d Mon 2 – Fri 6 16:59 → the lag ends Mon 9 17:00, the moment work stops → Tue 10 08:00.
  const r = hourly([{ id: "A", durationDays: 5 }, { id: "B", durationDays: 0.5, predecessors: link("A", "FS", 3, true) }]);
  assert.equal(row(r, "B").start, "2026-03-10");
  assert.equal(row(r, "B").startAt?.minute, 8 * 60, "08:00 — the calendar's first working minute");
});

test("⛔ by the hour: FS+1ed after a Thursday finish starts a Mon–Fri successor Monday 08:00", () => {
  // A 4d Mon 2 – Thu 5 16:59 → Thu 17:00 + 24h = Fri 17:00, after work stops → Mon 9 08:00.
  const r = hourly([{ id: "A", durationDays: 4 }, { id: "B", durationDays: 0.5, predecessors: link("A", "FS", 1, true) }]);
  assert.equal(row(r, "B").start, "2026-03-09");
  assert.equal(row(r, "B").startAt?.minute, 8 * 60);
});

test("control by the hour: FS+1ed ending inside working hours starts exactly there", () => {
  // A 2h Mon 2 08:00 – 09:59 → 10:00 + 24h = Tue 3 10:00, a working minute: no snap to make.
  const r = hourly([{ id: "A", durationDays: 0.25 }, { id: "B", durationDays: 0.5, predecessors: link("A", "FS", 1, true) }]);
  assert.equal(row(r, "B").start, "2026-03-03");
  assert.equal(row(r, "B").startAt?.minute, 10 * 60);
});

test("⛔ by the hour mirror: SS+1ed into an elapsed row whose late start is Saturday evening", () => {
  // C 7d sets the finish (Tue 10 16:59); S 3ed's late start is Sat 7 17:00. Forwards S starts at the
  // first working minute at or after P's start + 24h, so P must start by the minute whose +24h is
  // the last working minute before Sat 17:00 — Fri 16:59 — i.e. Thu 5 16:59. Not Fri 6.
  const r = hourly([
    { id: "P", durationDays: 0.5 },
    { id: "S", durationDays: 3, elapsed: true, predecessors: link("P", "SS", 1, true) },
    { id: "C", durationDays: 7 },
  ]);
  assert.equal(row(r, "S").lateStart, "2026-03-07", "control: S's late start is the Saturday");
  assert.equal(row(r, "P").lateStart, "2026-03-05", "Thu 5, not Fri 6");
});

test("⛔ a FRACTIONAL elapsed lag (an import's 12 hours) rounds up to whole days, as a working one does", () => {
  // Schedule XML and XER both carry lag in minutes/hours, so `0.5ed` arrives from an import. On the
  // day axis a half-day index is a day no calendar can find: the pass threw (with the snap) or
  // blanked every date (without it). Rounded UP like a working-day lag: A ends Tue 3, so +0.5ed
  // and +0.5d both start the successor Thu 5, a lead of -0.5 in both leaves it Wed 4.
  for (const [lag, start] of [[0.5, "2026-03-05"], [0.25, "2026-03-05"], [1.5, "2026-03-06"], [-0.5, "2026-03-04"]] as const) {
    const r = run([
      { id: "A", durationDays: 2 },
      { id: "B", durationDays: 1, predecessors: link("A", "FS", lag, true) },
      { id: "C", durationDays: 1, predecessors: link("A", "FS", lag) },
    ]);
    assert.equal(row(r, "C").start, start, `control: a working ${lag}d lag`);
    assert.equal(row(r, "B").start, start, `an elapsed ${lag}ed lag`);
    assert.equal(row(r, "A").totalFloat, 0, `${lag}: the mirror reads the same whole days back`);
  }
});

// ─── "Why is this date?" names an elapsed lag as elapsed ─────────────────────────────────────────

test("⛔ the explanation and the driving path say the driving lag is ELAPSED — `+1ed`, not `+1d`", () => {
  const r = run([
    { id: "A", durationDays: 4 },
    { id: "B", durationDays: 1, predecessors: link("A", "FS", 1, true) },
    { id: "C", durationDays: 1, predecessors: link("B", "FS", 1) },
  ]);
  assert.deepEqual(row(r, "B").explanation.drivingPredecessor, { id: "A", type: "FS", lagDays: 1, lagElapsed: true });
  assert.deepEqual(row(r, "C").explanation.drivingPredecessor, { id: "B", type: "FS", lagDays: 1 }, "control: a working lag carries no flag");
  const hops = drivingPathBack(r, "C").map((h) => [h.id, h.lagDays, h.lagElapsed ?? false]);
  assert.deepEqual(hops, [
    ["A", undefined, false],
    ["B", 1, true],
    ["C", 1, false],
  ]);
  const forward = drivingPathForward(r, "A").map((h) => [h.id, h.lagElapsed ?? false]);
  assert.deepEqual(forward, [
    ["A", false],
    ["B", true],
    ["C", false],
  ]);
});
