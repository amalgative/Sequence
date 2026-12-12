import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { DEFAULT_CALENDAR } from "../calendar/calendar";
import type { ScheduleInput, TaskInput } from "./types";

/**
 * §4.3's float on work IN PROGRESS — found on 2026-09-28 making the amalgative.com
 * Sequence hero, where a driving task one day behind plan read 1d of float and
 * fell off the critical path.
 *
 * ⚠⚠ **The float of a started row is the float of its REMAINDER.** Its early
 * start is an actual and cannot slip, so `late start − early start` has to be
 * taken on the work still to do: the remainder's early start (the data date) and
 * its late start (late finish less the REMAINING duration). The engine used the
 * actual start and a late start derived from the WHOLE duration, and the two
 * errors cancelled exactly when elapsed + remaining = duration — on plan, and
 * only on plan.
 *
 * Every expected value below was counted by hand against a 2026 wall calendar on
 * the default Mon–Fri calendar. March 2026: Mon 2, 9, 16, 23, 30.
 */
const base = (tasks: TaskInput[], extra: Partial<ScheduleInput> = {}): ScheduleInput => ({
  tasks,
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
  projectStart: "2026-03-02",
  ...extra,
});
const fs = (from: string) => [{ from, type: "FS" as const, lagDays: 0 }];

test("a driving task ONE DAY BEHIND plan has 0d float and stays critical — the hero's case", () => {
  // A: 10d, started Mon 2 Mar. Data date Mon 9 Mar, so 5 days are worked and on
  // plan it would be 50% done. It is 40% done, so 6d remain (one day behind):
  // Mon 9 → Mon 16 Mar. B: 2d FS → Tue 17, Wed 18. The finish is Wed 18.
  // A drives B and B drives the finish: A's remainder can slip NOT AT ALL.
  const r = schedule(
    base(
      [
        { id: "A", durationDays: 10, actualStart: "2026-03-02", percentCompleteDuration: 40 },
        { id: "B", durationDays: 2, predecessors: fs("A") },
      ],
      { dataDate: "2026-03-09" },
    ),
  );
  const a = r.tasks.get("A")!;
  assert.equal(a.remainingDays, 6);
  assert.equal(a.finish, "2026-03-16");
  assert.equal(r.projectFinish, "2026-03-18");
  assert.equal(a.lateFinish, "2026-03-16");
  // The remainder's late start: 6 working days back from Mon 16 is Mon 9.
  assert.equal(a.lateStart, "2026-03-09", "the late start of the work still to do");
  assert.equal(a.totalFloat, 0, "was 1: late start from the WHOLE 10d (Tue 3) minus the actual start (Mon 2)");
  assert.equal(a.critical, true);
});

test("a driving task well behind plan still has 0d float", () => {
  // A: 10d from Mon 2 Mar, data date Mon 16 Mar — 10 days worked, and only 50%
  // done, so 5d remain: Mon 16 → Fri 20. B: 3d FS → Mon 23 – Wed 25.
  const r = schedule(
    base(
      [
        { id: "A", durationDays: 10, actualStart: "2026-03-02", percentCompleteDuration: 50 },
        { id: "B", durationDays: 3, predecessors: fs("A") },
      ],
      { dataDate: "2026-03-16" },
    ),
  );
  const a = r.tasks.get("A")!;
  assert.equal(a.finish, "2026-03-20");
  assert.equal(r.projectFinish, "2026-03-25");
  assert.equal(a.totalFloat, 0, "was 5: Mon 9 (20 Mar less 10d) minus Mon 2");
  assert.equal(a.critical, true);
  assert.equal(r.tasks.get("B")!.totalFloat, 0);
});

test("a non-driving task in progress has exactly its remainder's slack", () => {
  // A: 10d from Mon 2 Mar, data date Mon 9, 6d remain → finishes Mon 16.
  // C: 12d, unstarted, no logic → Mon 9 → Tue 24 Mar, and that is the finish.
  // A can finish as late as Tue 24: Tue 17, 18, 19, 20, 23, 24 = 6 working days.
  const r = schedule(
    base(
      [
        { id: "A", durationDays: 10, actualStart: "2026-03-02", remainingDurationDays: 6 },
        { id: "C", durationDays: 12 },
      ],
      { dataDate: "2026-03-09" },
    ),
  );
  const a = r.tasks.get("A")!;
  assert.equal(r.projectFinish, "2026-03-24");
  assert.equal(a.lateFinish, "2026-03-24");
  assert.equal(a.lateStart, "2026-03-17", "6 working days back from Tue 24");
  assert.equal(a.totalFloat, 6, "was 7: Wed 11 (24 Mar less 10d) minus Mon 2");
  assert.equal(a.critical, false);
});

test("an SS successor does not bound a row that has already STARTED", () => {
  // A: 10d from Mon 2 Mar, data date Mon 16, 3d remain → Mon 16 – Wed 18.
  // B: 15d, SS from A, unstarted → the data date, Mon 16 → Fri 3 Apr (the finish).
  // B needed A to START, and it has; A's remaining work can run to Fri 3 Apr:
  // Thu 19, Fri 20, 23–27 (5), 30, 31, 1, 2, 3 Apr = 12 working days.
  const r = schedule(
    base(
      [
        { id: "A", durationDays: 10, actualStart: "2026-03-02", remainingDurationDays: 3 },
        { id: "B", durationDays: 15, predecessors: [{ from: "A", type: "SS", lagDays: 0 }] },
      ],
      { dataDate: "2026-03-16" },
    ),
  );
  const a = r.tasks.get("A")!;
  assert.equal(a.finish, "2026-03-18");
  assert.equal(r.projectFinish, "2026-04-03");
  assert.equal(a.lateFinish, "2026-04-03", "was Fri 27 Mar: B's late start carried as if A had not begun");
  assert.equal(a.totalFloat, 12);
});

test("a FINISHED successor takes no float from a row still in progress", () => {
  // The hero's facade: A in progress; W started SS+2 behind it and has finished;
  // Z follows A. W's dates are actuals, so W waits on nothing.
  // A: 10d from Mon 2 Mar, data date Mon 16, 4d remain → Mon 16 – Thu 19.
  // Z: 2d FS → Fri 20, Mon 23. The finish is Mon 23, and A drives it: 0d.
  // W → M FS, M a finished milestone, so W's late dates were being pulled back
  // to Fri 13 and A's with them — the day of float that was never there.
  const r = schedule(
    base(
      [
        { id: "A", durationDays: 10, actualStart: "2026-03-02", remainingDurationDays: 4 },
        {
          id: "W",
          durationDays: 5,
          actualStart: "2026-03-04",
          actualFinish: "2026-03-10",
          predecessors: [{ from: "A", type: "FS", lagDays: 0 }],
        },
        { id: "M", durationDays: 0, actualStart: "2026-03-12", actualFinish: "2026-03-12", predecessors: fs("W") },
        { id: "Z", durationDays: 2, predecessors: fs("A") },
      ],
      { dataDate: "2026-03-16" },
    ),
  );
  const a = r.tasks.get("A")!;
  assert.equal(r.projectFinish, "2026-03-23");
  assert.equal(a.lateFinish, "2026-03-19");
  assert.equal(a.totalFloat, 0);
  assert.equal(a.critical, true);
});

test("a summary's float is the least of its unfinished children's (§4.8)", () => {
  // The first case again, inside a phase P beside a finished child D.
  // P's span arithmetic (min late start − min early start) reads Tue 3 − Mon 2
  // = 1d before the fix and Mon 9 − Mon 2 = 5d after it; neither is §4.8's
  // "minimum across the subtree", which is A's 0d.
  const r = schedule(
    base(
      [
        { id: "P", durationDays: 0 },
        { id: "A", parentId: "P", durationDays: 10, actualStart: "2026-03-02", percentCompleteDuration: 40 },
        { id: "D", parentId: "P", durationDays: 3, actualStart: "2026-03-02", actualFinish: "2026-03-04" },
        { id: "B", durationDays: 2, predecessors: fs("A") },
      ],
      { dataDate: "2026-03-09" },
    ),
  );
  const p = r.tasks.get("P")!;
  assert.equal(p.role, "summary");
  assert.equal(p.totalFloat, 0);
  assert.equal(p.critical, true);
});

test("a FINISHED child's history does not set its summary's float", () => {
  // P = {D finished, A in progress}. Q, outside P, follows D and is the finish.
  // D: Mon 2 – Wed 4, done. Q: 12d FS from D, unstarted → the data date, Mon 9
  // → Tue 24. A: 10d from Mon 2, 6d remain → Mon 9 – Mon 16, 6d of slack to Tue 24
  // (as above). D's own figure is history — Wed 4 against a late finish of Fri 6,
  // 2d — and P's float is A's 6d, the only child with anything left to slip.
  const r = schedule(
    base(
      [
        { id: "P", durationDays: 0 },
        { id: "D", parentId: "P", durationDays: 3, actualStart: "2026-03-02", actualFinish: "2026-03-04" },
        { id: "A", parentId: "P", durationDays: 10, actualStart: "2026-03-02", remainingDurationDays: 6 },
        { id: "Q", durationDays: 12, predecessors: fs("D") },
      ],
      { dataDate: "2026-03-09" },
    ),
  );
  assert.equal(r.projectFinish, "2026-03-24");
  // ⚠ Was `2` — "the finished child's history, for contrast". Since the owner's
  // ruling of 2026-10-02 (blank, as the established schedulers show it) a finished row has NO float at all;
  // its history is still what P must ignore, and P reading 6 below proves it.
  assert.equal(r.tasks.get("D")!.totalFloat, null, "a finished row has no float");
  assert.equal(r.tasks.get("A")!.totalFloat, 6);
  assert.equal(r.tasks.get("P")!.totalFloat, 6);
});

test("a summary whose children are all unstarted keeps the float it always had", () => {
  // Control for the rule above: with nothing started, the minimum across the
  // subtree and the old span arithmetic agree. P = {A 5d, C 2d}, both → B 3d.
  // A: Mon 2 – Fri 6; C: Mon 2 – Tue 3 with 3d slack; B: Mon 9 – Wed 11.
  const r = schedule(
    base([
      { id: "P", durationDays: 0 },
      { id: "A", parentId: "P", durationDays: 5 },
      { id: "C", parentId: "P", durationDays: 2 },
      { id: "B", durationDays: 3, predecessors: [...fs("A"), ...fs("C")] },
    ]),
  );
  assert.equal(r.tasks.get("C")!.totalFloat, 3);
  assert.equal(r.tasks.get("P")!.totalFloat, 0);
});
