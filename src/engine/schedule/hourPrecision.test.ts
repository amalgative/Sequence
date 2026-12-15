/**
 * §4.2's hour precision, asserted at the MINUTE.
 *
 * ⚠⚠ **FIVE MUTATIONS TO THE MINUTE AXIS SURVIVED THE WHOLE SUITE** on
 * 2026-08-31 — the arithmetic in `startOf`, `finishOf`, `afterFinish`,
 * `beforeStart` and `between`. Hour precision was already tested, and every one
 * of those tests asserts a DAY: *"two 4h tasks in series occupy one day"*. A
 * day-grained assertion cannot see a minute-grained error, and the axis exists
 * to compute minutes.
 *
 * ⚠⚠ **`schedule.setHourPrecision` IS A SHIPPED ACTION.** This is not code
 * behind an unreleased flag — a person or an agent can turn it on today, given
 * a calendar with shifts.
 *
 * ⚠ **Every time below was worked out by hand against the calendar first**, per
 * this directory's rule, and the engine was then found to agree. The calendar is
 * 08:00–12:00 and 13:00–17:00: eight hours with an hour for lunch. March 2026
 * starts on a Sunday, so 2026-03-02 is the first Monday.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { DEFAULT_CALENDAR } from "../calendar/calendar";
import type { Instant } from "../../model/dates";
import type { ScheduleInput, TaskInput } from "./types";

const OFFICE = {
  ...DEFAULT_CALENDAR,
  id: "cal_office",
  hoursPerDay: undefined,
  shifts: [
    { start: "08:00", end: "12:00" },
    { start: "13:00", end: "17:00" },
  ],
};

const hourly = (tasks: TaskInput[], extra: Partial<ScheduleInput> = {}) =>
  schedule({
    tasks,
    calendars: [OFFICE],
    projectCalendarId: "cal_office",
    projectStart: "2026-03-02",
    hourPrecision: true,
    ...extra,
  });

/** `Instant` → `HH:MM`, so a failure names a time rather than a minute count. */
const at = (i: Instant | null | undefined) =>
  i ? `${String(Math.floor(i.minute / 60)).padStart(2, "0")}:${String(i.minute % 60).padStart(2, "0")}` : "—";

const task = (id: string, durationDays: number, rest: Partial<TaskInput> = {}): TaskInput => ({
  id,
  durationDays,
  ...rest,
});

test("⛔⛔ AN FS SUCCESSOR STARTS AT THE NEXT WORKING MINUTE — across lunch, and across midnight", () => {
  //  Each task is 4h. A fills the morning; B the afternoon; C spills to Tuesday.
  const r = hourly([
    task("A", 0.5),
    task("B", 0.5, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
    task("C", 0.5, { predecessors: [{ from: "B", type: "FS", lagDays: 0 }] }),
  ]);
  const A = r.tasks.get("A")!, B = r.tasks.get("B")!, C = r.tasks.get("C")!;

  // ⚠ The finish is the LAST MINUTE WORKED, so four hours from 08:00 ends 11:59.
  assert.equal(`${A.start} ${at(A.startAt)}`, "2026-03-02 08:00");
  assert.equal(`${A.finish} ${at(A.finishAt)}`, "2026-03-02 11:59", "4h from 08:00 does not end at 11:59");

  // ⚠⚠ 13:00, not 12:00: the hour between the shifts is not working time, and
  // the successor may not start inside it.
  assert.equal(`${B.start} ${at(B.startAt)}`, "2026-03-02 13:00", "B started during lunch");
  assert.equal(`${B.finish} ${at(B.finishAt)}`, "2026-03-02 16:59");

  // ⚠ And past the end of the day it rolls to the next day's first minute.
  assert.equal(`${C.start} ${at(C.startAt)}`, "2026-03-03 08:00", "C did not roll to the next working day");
  assert.equal(`${C.finish} ${at(C.finishAt)}`, "2026-03-03 11:59");
});

test("⛔⛔ A LAG IS WORKING TIME TOO — 4h of lag consumes the afternoon shift", () => {
  //  A ends 11:59. Four working hours of lag run 13:00–17:00, so B is Tuesday.
  const r = hourly([
    task("A", 0.5),
    task("B", 0.5, { predecessors: [{ from: "A", type: "FS", lagDays: 0.5 }] }),
  ]);
  const B = r.tasks.get("B")!;
  assert.equal(
    `${B.start} ${at(B.startAt)}`,
    "2026-03-03 08:00",
    "the lag was not spent in working time — it must consume 13:00 to 17:00 and land on Tuesday",
  );
  assert.equal(`${B.finish} ${at(B.finishAt)}`, "2026-03-03 11:59");
});

test("⛔⛔ FLOAT IS MEASURED IN WORKING MINUTES — three spare hours is 0.375 of a day", () => {
  //  A ─┬─ B(4h) ─┬─ D      B drives; C is one hour and may start any time
  //     └─ C(1h) ─┘         between 13:00 and 16:00, so it has 3h of float.
  const r = hourly([
    task("A", 0.5),
    task("B", 0.5, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
    task("C", 0.125, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
    task("D", 0.5, {
      predecessors: [
        { from: "B", type: "FS", lagDays: 0 },
        { from: "C", type: "FS", lagDays: 0 },
      ],
    }),
  ]);
  const C = r.tasks.get("C")!;
  assert.equal(`${C.start} ${at(C.startAt)}`, "2026-03-02 13:00");
  assert.equal(`${C.finish} ${at(C.finishAt)}`, "2026-03-02 13:59", "1h from 13:00 does not end at 13:59");

  // ⚠⚠ Three working hours out of an eight-hour day. A float measured on the
  // DAY axis would report 0 here, which is the whole reason this axis exists.
  assert.equal(C.totalFloat, 0.375, "C's float is not three working hours");
  // ⚠ The control: the driving chain really is tight, so 0.375 is a difference
  // rather than a number everything happens to have.
  for (const id of ["A", "B", "D"]) {
    assert.equal(r.tasks.get(id)!.totalFloat, 0, `${id} should be critical`);
  }
});

/**
 * ⛔⛔ **A HANDOVER THAT DOES NOT LAND ON A SHIFT BOUNDARY**, which is the shape
 * every test above was blind to. When a task ends at 11:59, the next minute is
 * lunch and the snap forward hides an off-by-one: 12:00 and 12:01 both resolve
 * to 13:00. **Ending mid-shift removes the snap**, so the successor's start is
 * the arithmetic itself.
 */
test("⛔⛔ MID-SHIFT: a 2h task ends 09:59 and its successor starts 10:00, not 10:01", () => {
  const r = hourly([
    task("A", 0.25),
    task("B", 0.125, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
  ]);
  const A = r.tasks.get("A")!, B = r.tasks.get("B")!;
  assert.equal(`${A.finish} ${at(A.finishAt)}`, "2026-03-02 09:59", "2h from 08:00 does not end at 09:59");
  assert.equal(
    `${B.start} ${at(B.startAt)}`,
    "2026-03-02 10:00",
    "the successor did not take the very next working minute",
  );
  assert.equal(`${B.finish} ${at(B.finishAt)}`, "2026-03-02 10:59");
});

/**
 * ⛔⛔ **A LAG ON A LINK THAT IS NOT CRITICAL**, so the BACKWARD pass has to
 * subtract it. Every lag above sat on a driving chain, where every float is zero
 * and a bound that failed to move is invisible.
 */
test("⛔⛔ A LAGGED LINK OFF THE CRITICAL PATH — the lag comes back out of the late dates", () => {
  //  X(6h) alone sets the project finish: 08:00–11:59 is four hours, then
  //  13:00–14:59 is two more, so X ends 14:59. ⚠ NOT 15:59 — the first version
  //  of this comment forgot the lunch hour, and the engine was right.
  //  A(2h) 08:00–09:59, then a 1h lag, then B(1h) 11:00–11:59.
  //  B may finish as late as X does, so the branch carries real float.
  const r = hourly([
    task("X", 0.75),
    task("A", 0.25),
    task("B", 0.125, { predecessors: [{ from: "A", type: "FS", lagDays: 0.125 }] }),
  ]);
  const A = r.tasks.get("A")!, B = r.tasks.get("B")!, X = r.tasks.get("X")!;
  assert.equal(`${X.finish} ${at(X.finishAt)}`, "2026-03-02 14:59", "6h from 08:00 does not end at 14:59");
  assert.equal(`${B.start} ${at(B.startAt)}`, "2026-03-02 11:00", "the 1h lag was not spent in working time");

  assert.equal(X.totalFloat, 0, "X drives the programme and must be critical");
  // ⚠⚠ B runs 11:00–11:59 and may run until 14:59, so its late start is 14:00.
  // From 11:00 to 14:00 is 11:00–12:00 and 13:00–14:00 — two working hours,
  // a quarter of an eight-hour day.
  assert.equal(B.totalFloat, 0.25, "B's float is not two working hours");
  // ⚠⚠ AND A'S FLOAT DEPENDS ON THE LAG COMING BACK OUT. B's late start is
  // 14:00; an hour of working time before that is 13:00; the working minute
  // before 13:00 is 11:59, so A must finish by then. A ends 09:59, which is two
  // working hours earlier — the same quarter day.
  assert.equal(A.totalFloat, 0.25, "A's float did not have the lag subtracted from its late finish");
});

/**
 * ⛔⛔ **AN ELAPSED DURATION UNDER HOUR PRECISION**, which is the narrowest
 * corner of this axis and the last of the five survivors. `startOf`'s elapsed
 * branch — `finish - m + 1` — runs only when a task carries an elapsed duration
 * AND hour precision is on AND the backward pass has to derive its start.
 * Nothing in this tree had all three at once.
 *
 * ⚠ Elapsed means WALL-CLOCK: six hours from 08:00 ends at 13:59, straight
 * through the lunch the working duration would have skipped. That is the whole
 * difference between `6h` and `6eh`, and it is why the branch exists.
 */
test("⛔⛔ AN ELAPSED TASK IGNORES THE SHIFTS, and its float is still working time", () => {
  const r = hourly([
    task("X", 0.75),
    task("E", 0.25, { elapsed: true }),
  ]);
  const X = r.tasks.get("X")!, E = r.tasks.get("E")!;
  assert.equal(`${X.finish} ${at(X.finishAt)}`, "2026-03-02 14:59", "the driving chain moved");

  // ⚠ 08:00 + 6 wall-clock hours − 1 minute. A WORKING 6h would have ended at
  // 14:59, an hour later, because it would have stopped for lunch.
  assert.equal(`${E.start} ${at(E.startAt)}`, "2026-03-02 08:00");
  assert.equal(`${E.finish} ${at(E.finishAt)}`, "2026-03-02 13:59", "an elapsed 6h did not run through lunch");

  // ⚠⚠ E may finish as late as X, at 14:59, so its late start is 09:00 — one
  // hour of WORKING time after its early start, which is an eighth of a day.
  // The float is measured on the working calendar even though the duration is
  // not, and that is the pairing this test exists to pin.
  assert.equal(E.totalFloat, 0.125, "an elapsed task's float is not one working hour");
});

test("summary ending in a point milestone under hourPrecision does not gain a +1/480d float tail", () => {
  const r = hourly([
    task("S", 1),
    task("A", 5, { parentId: "S" }),
    task("M", 0, { parentId: "S", predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
  ]);
  assert.equal(r.tasks.get("S")!.spanDays, 5);
});
