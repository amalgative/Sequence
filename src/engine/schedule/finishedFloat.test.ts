import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { checkQuality } from "./quality";
import { freeFloatConsumer, totalFloatConsumer } from "./floatConsumers";
import { DEFAULT_CALENDAR } from "../calendar/calendar";
import type { ScheduleInput, TaskInput } from "./types";

/**
 * A FINISHED row has NO float — blank, as the established CPM schedulers show it.
 *
 * Owner's ruling, 2026-10-02, on a question open since 2026-09-29: blank, as
 * those schedulers show it. After d3a6266 a finished task's total float read `0` (or hindsight slack,
 * 4d on the hero's finished chain). They leave BOTH total and free float blank on
 * a completed activity, and so does this engine: `null` at the source, so every
 * reader — grid, panel, exports, conditional formats, quality checks — gets the
 * same answer.
 *
 * Every expected value was counted by hand on the default Mon–Fri calendar.
 * March 2026: Mon 2, 9, 16, 23, 30.
 */
const base = (tasks: TaskInput[], extra: Partial<ScheduleInput> = {}): ScheduleInput => ({
  tasks,
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
  projectStart: "2026-03-02",
  dataDate: "2026-03-09",
  ...extra,
});
const fs = (from: string) => [{ from, type: "FS" as const, lagDays: 0 }];

/**
 * D: 3d, done Mon 2 – Wed 4. A: 10d from Mon 2, 6d left → Mon 9 – Mon 16.
 * B: 2d FS A → Tue 17 – Wed 18, the finish. C: 3d, no logic → Mon 9 – Wed 11,
 * 5d of slack to Wed 18. Q: 2d FS D → Mon 9 – Tue 10, 6d of slack.
 * F = {F1 done Mon 2 – Tue 3, F2 done Wed 4 – Thu 5}: a phase that is all history.
 */
const programme = (extra: Partial<ScheduleInput> = {}) =>
  base(
    [
      { id: "D", durationDays: 3, actualStart: "2026-03-02", actualFinish: "2026-03-04" },
      { id: "A", durationDays: 10, actualStart: "2026-03-02", remainingDurationDays: 6 },
      { id: "B", durationDays: 2, predecessors: fs("A") },
      { id: "C", durationDays: 3 },
      { id: "Q", durationDays: 2, predecessors: fs("D") },
      { id: "F", durationDays: 0 },
      { id: "F1", parentId: "F", durationDays: 2, actualStart: "2026-03-02", actualFinish: "2026-03-03" },
      { id: "F2", parentId: "F", durationDays: 2, actualStart: "2026-03-04", actualFinish: "2026-03-05", predecessors: fs("F1") },
    ],
    extra,
  );

test("a FINISHED task has no total float and no free float — null, not 0", () => {
  const r = schedule(programme());
  const d = r.tasks.get("D")!;
  assert.equal(d.status, "complete", "the fixture's D must be finished, or this proves nothing");
  assert.equal(d.totalFloat, null, "a finished task's total float is BLANK, as in the established schedulers — it read 0");
  assert.equal(d.freeFloat, null, "and its free float too — the established schedulers leave both blank");
  assert.equal(d.critical, false);
  // Nothing on a finished row can be consumed, so nothing is named as consuming it.
  assert.equal(d.explanation.freeFloatBoundBy, undefined);
  assert.equal(totalFloatConsumer(r, "D"), null);
  assert.equal(freeFloatConsumer(r, "D"), null);
});

test("CONTROL — in-progress and unstarted rows keep their float, hand-counted", () => {
  const r = schedule(programme());
  assert.equal(r.projectFinish, "2026-03-18");
  const a = r.tasks.get("A")!;
  assert.equal(a.status, "inProgress");
  assert.equal(a.totalFloat, 0, "in progress: the float of its remainder, unchanged by this rule");
  assert.equal(a.freeFloat, 0);
  assert.equal(a.critical, true);
  assert.equal(r.tasks.get("B")!.totalFloat, 0);
  const c = r.tasks.get("C")!;
  assert.equal(c.status, "notStarted");
  assert.equal(c.totalFloat, 5, "Thu 12, Fri 13, Mon 16, Tue 17, Wed 18");
  assert.equal(c.freeFloat, 5);
  assert.equal(r.tasks.get("Q")!.totalFloat, 6, "Wed 11 … Wed 18");
  // A FINISHED predecessor still leaves its successor's float alone.
  assert.equal(r.tasks.get("Q")!.freeFloat, 6);
});

test("a summary whose children are ALL finished has no float either", () => {
  const r = schedule(programme());
  const f = r.tasks.get("F")!;
  assert.equal(f.role, "summary");
  assert.equal(f.status, "complete");
  assert.equal(f.totalFloat, null);
  assert.equal(f.freeFloat, null);
  assert.equal(f.critical, false);
});

test("a summary's FREE float ignores a finished child, as its total float already did", () => {
  // P = {D done Mon 2 – Wed 4, A in progress, 6d left → Mon 9 – Mon 16}. Q, outside
  // P, follows D: 12d from the data date, Mon 9 → Tue 24, the finish. D's free
  // float WAS Thu 5, Fri 6 = 2d before Q; A drives nothing and has Tue 17 … Tue 24
  // = 6d to the finish. P's free float is A's 6d — D has none. It read 2.
  const r = schedule(
    base([
      { id: "P", durationDays: 0 },
      { id: "D", parentId: "P", durationDays: 3, actualStart: "2026-03-02", actualFinish: "2026-03-04" },
      { id: "A", parentId: "P", durationDays: 10, actualStart: "2026-03-02", remainingDurationDays: 6 },
      { id: "Q", durationDays: 12, predecessors: fs("D") },
    ]),
  );
  assert.equal(r.projectFinish, "2026-03-24");
  assert.equal(r.tasks.get("A")!.freeFloat, 6);
  const p = r.tasks.get("P")!;
  assert.equal(p.freeFloat, 6, "a finished child's free float took the phase's — it read 2");
  assert.equal(p.totalFloat, 6);
  // §4.3's invariant still holds: rolled-up free float never exceeds total.
  assert.ok(p.freeFloat! <= p.totalFloat!);
});

test("a finished task is never critical, even where the arithmetic gives it negative float", () => {
  // An imposed finish of Mon 2 Mar pulls every late date into the past: the live
  // rows go deeply negative, and so would the finished ones' if they were counted.
  const r = schedule(programme({ imposedFinish: "2026-03-02" }));
  assert.ok(r.tasks.get("A")!.totalFloat! < 0, "CONTROL — the live rows are negative, so the imposed finish bites");
  assert.equal(r.tasks.get("A")!.critical, true);
  for (const id of ["D", "F1", "F2", "F"]) {
    const t = r.tasks.get(id)!;
    assert.equal(t.totalFloat, null, `${id} is finished and has no float`);
    assert.equal(t.critical, false, `${id} is finished and must not be critical`);
  }
});

test("quality: CPLI reads the worst LIVE float — a finished row's blank is not 0", () => {
  // Imposed finish Fri 20 Mar, two working days after the Wed 18 finish: every live
  // row gains 2d, so the worst live float is +2 (A, B) and CPLI is above 1.
  // A finished row read as 0 would make the worst 0 and CPLI exactly 1.
  const input = programme({ imposedFinish: "2026-03-20" });
  const r = schedule(input);
  assert.equal(r.tasks.get("A")!.totalFloat, 2, "CONTROL — the imposed finish gives the critical rows 2d");
  const cpli = checkQuality(input, r).find((c) => c.ref === "13")!;
  assert.equal(cpli.status, "pass");
  assert.ok((cpli.value as number) > 1, `CPLI ${cpli.value} — the finished rows were read as 0 float`);
});
