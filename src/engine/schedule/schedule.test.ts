import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { describeCycle } from "./graph";
import { parseDuration } from "../../model/duration";
import { DEFAULT_CALENDAR } from "../calendar/calendar";
import type { ScheduleInput, TaskInput } from "./types";
import type { CalendarDef } from "../calendar/calendar";

/**
 * Every date below was worked out by hand against a 2026 wall calendar, then the
 * engine was made to agree — not the other way round (`plan.md` §4.4). March 2026
 * starts on a Sunday; 2026-03-02 is the first Monday.
 */
const base = (tasks: TaskInput[], extra: Partial<ScheduleInput> = {}): ScheduleInput => ({
  tasks,
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
  projectStart: "2026-03-02",
  ...extra,
});

const task = (id: string, durationDays: number, rest: Partial<TaskInput> = {}): TaskInput => ({
  id,
  durationDays,
  ...rest,
});

test("a simple FS chain lands where a scheduler would put it by hand", () => {
  const r = schedule(
    base([
      task("A", 5),
      task("B", 3, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
    ]),
  );
  const a = r.tasks.get("A")!;
  const b = r.tasks.get("B")!;
  assert.equal(a.start, "2026-03-02");
  assert.equal(a.finish, "2026-03-06", "Mon + 5d is inclusive → Friday");
  assert.equal(b.start, "2026-03-09", "the next WORKING day, so Monday not Saturday");
  assert.equal(b.finish, "2026-03-11");
  assert.equal(r.projectFinish, "2026-03-11");
});

test("everything on the only path is critical, with zero float", () => {
  const r = schedule(
    base([
      task("A", 5),
      task("B", 3, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
    ]),
  );
  for (const id of ["A", "B"]) {
    assert.equal(r.tasks.get(id)!.totalFloat, 0, id);
    assert.equal(r.tasks.get(id)!.critical, true, id);
  }
});

test("a parallel branch gets float, and only the long path is critical", () => {
  //  A(5) ─┬─ B(10) ─┬─ D
  //        └─ C(2) ──┘        C has 8 days of slack.
  const r = schedule(
    base([
      task("A", 5),
      task("B", 10, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
      task("C", 2, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
      task("D", 1, {
        predecessors: [
          { from: "B", type: "FS", lagDays: 0 },
          { from: "C", type: "FS", lagDays: 0 },
        ],
      }),
    ]),
  );
  assert.equal(r.tasks.get("B")!.totalFloat, 0);
  assert.equal(r.tasks.get("B")!.critical, true);
  assert.equal(r.tasks.get("C")!.totalFloat, 8);
  assert.equal(r.tasks.get("C")!.critical, false);
  // D is driven by B, the longer branch — and §4.9 must say so by name.
  assert.equal(r.tasks.get("D")!.explanation.drivingPredecessor?.id, "B");
  const other = r.tasks.get("D")!.explanation.otherPredecessors;
  assert.equal(other.length, 1);
  assert.equal(other[0].id, "C");
  assert.equal(other[0].slackDays, 8, "C could slip 8 days before it drove D");
});

test("free float and total float are different numbers, and both matter", () => {
  // C has 8d of total float but 8d of free float too, since D is its only
  // successor. Add a second successor tight against C and free float collapses.
  const r = schedule(
    base([
      task("A", 5),
      task("B", 10, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
      task("C", 2, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
      task("D", 1, {
        predecessors: [
          { from: "B", type: "FS", lagDays: 0 },
          { from: "C", type: "FS", lagDays: 0 },
        ],
      }),
    ]),
  );
  const c = r.tasks.get("C")!;
  assert.equal(c.totalFloat, 8);
  assert.equal(c.freeFloat, 8);
  assert.equal(r.tasks.get("B")!.freeFloat, 0);
});

test("lag and lead both work, and a lead really does pull the successor back", () => {
  const withLag = schedule(
    base([
      task("A", 5),
      task("B", 2, { predecessors: [{ from: "A", type: "FS", lagDays: 3 }] }),
    ]),
  );
  // Fri finish → +3 working days of lag → Wed 11th.
  assert.equal(withLag.tasks.get("B")!.start, "2026-03-12");

  const withLead = schedule(
    base([
      task("A", 10),
      task("B", 2, { predecessors: [{ from: "A", type: "FS", lagDays: -3 }] }),
    ]),
  );
  // A finishes Fri 13th; a 3-day lead starts B three working days earlier.
  assert.equal(withLead.tasks.get("A")!.finish, "2026-03-13");
  assert.equal(withLead.tasks.get("B")!.start, "2026-03-11");
});

test("all four relationship types behave as specified", () => {
  const mk = (type: "FS" | "SS" | "FF" | "SF") =>
    schedule(
      base([task("A", 5), task("B", 3, { predecessors: [{ from: "A", type, lagDays: 0 }] })]),
    ).tasks.get("B")!;

  assert.equal(mk("FS").start, "2026-03-09", "FS: starts after A finishes");
  assert.equal(mk("SS").start, "2026-03-02", "SS: starts no earlier than A starts");
  assert.equal(mk("FF").finish, "2026-03-06", "FF: finishes no earlier than A finishes");
  // SF is a LOWER BOUND on B's finish, not an equality — B still starts as early
  // as everything else allows. With A at the project start the bound is already
  // satisfied on day one, so it does not move B at all.
  assert.equal(mk("SF").finish, "2026-03-04", "SF: bound already met, B runs early");
});

test("SF binds when the predecessor's start is actually later", () => {
  // The rarest relationship, and the one most often written into a programme
  // without being understood. Push A out and the bound does real work.
  const r = schedule(
    base([
      task("A", 5, { constraint: "startNoEarlierThan", constraintDate: "2026-03-16" }),
      task("B", 3, { predecessors: [{ from: "A", type: "SF", lagDays: 0 }] }),
    ]),
  );
  assert.equal(r.tasks.get("A")!.start, "2026-03-16");
  assert.equal(r.tasks.get("B")!.finish, "2026-03-16", "B may not finish before A starts");
  assert.equal(r.tasks.get("B")!.start, "2026-03-12", "3 working days back: Thu, Fri, Mon");
});

test("elapsed durations ignore the calendar entirely", () => {
  // spec.md §4.2 — a 7-day concrete cure is 7 CALENDAR days. Read as working
  // days it becomes a week and a half, and the pour is late.
  const r = schedule(
    base([
      task("Pour", 1),
      task("Cure", 7, {
        elapsed: true,
        predecessors: [{ from: "Pour", type: "FS", lagDays: 0 }],
      }),
    ]),
  );
  assert.equal(r.tasks.get("Pour")!.finish, "2026-03-02");
  assert.equal(r.tasks.get("Cure")!.start, "2026-03-03");
  assert.equal(r.tasks.get("Cure")!.finish, "2026-03-09", "7 calendar days, weekend included");
});

test("a milestone is a point in time", () => {
  const r = schedule(
    base([
      task("A", 5),
      task("M", 0, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
    ]),
  );
  const m = r.tasks.get("M")!;
  assert.equal(m.start, m.finish);
  assert.equal(m.role, "milestone");
});

test("a row calendar beats the project calendar", () => {
  const sevenDay = {
    id: "cal_7",
    name: "7-day",
    workdays: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
  } as const;
  const r = schedule(
    base([task("A", 7, { calendarId: "cal_7" })], {
      calendars: [DEFAULT_CALENDAR, { ...sevenDay, workdays: [...sevenDay.workdays] }],
    }),
  );
  assert.equal(r.tasks.get("A")!.finish, "2026-03-08", "7 straight days, no weekend skip");
  assert.equal(r.tasks.get("A")!.explanation.calendar.id, "cal_7");
  assert.equal(r.tasks.get("A")!.explanation.calendar.source, "row");
});

test("a hard constraint drives float NEGATIVE, and it is not clamped", () => {
  // spec.md §4.3. Negative float is the schedule saying the date cannot be met.
  // Every tool that clamps at zero is hiding exactly the thing you need to see.
  const r = schedule(
    base([
      task("A", 10),
      task("B", 10, {
        predecessors: [{ from: "A", type: "FS", lagDays: 0 }],
        constraint: "finishNoLaterThan",
        constraintDate: "2026-03-20",
      }),
    ]),
  );
  const b = r.tasks.get("B")!;
  assert.ok(b.totalFloat! < 0, `expected negative float, got ${b.totalFloat}`);
  assert.equal(b.totalFloat, -5);
  assert.equal(r.tasks.get("A")!.totalFloat, -5, "the shortfall propagates back up the chain");
});

test("Start No Earlier Than pushes forward and says so", () => {
  const r = schedule(
    base([task("A", 3, { constraint: "startNoEarlierThan", constraintDate: "2026-03-16" })]),
  );
  const a = r.tasks.get("A")!;
  assert.equal(a.start, "2026-03-16");
  assert.equal(a.explanation.bindingConstraint?.type, "startNoEarlierThan");
  assert.match(String(a.explanation.bindingConstraint?.effect), /pushed the start forward/);
});

test("a deadline flags without moving anything", () => {
  // §4.5 — most people reaching for Must Finish On actually want this.
  const r = schedule(base([task("A", 10, { deadline: "2026-03-06" })]));
  const a = r.tasks.get("A")!;
  assert.equal(a.finish, "2026-03-13", "the deadline did NOT pull the finish in");
  assert.equal(a.explanation.deadlineMissed?.deadline, "2026-03-06");
  assert.equal(a.explanation.deadlineMissed?.byDays, 5);
  assert.match(r.warnings.join(" "), /past its deadline/);
});

test("a manual row keeps its dates and is FLAGGED when they contradict its logic", () => {
  // §4.6 — never silently accepted, never silently corrected. This is the single
  // biggest source of desktop-scheduler programmes that are quietly wrong.
  const r = schedule(
    base([
      task("A", 10),
      task("B", 2, {
        predecessors: [{ from: "A", type: "FS", lagDays: 0 }],
        scheduling: "manual",
        manualStart: "2026-03-04",
        manualFinish: "2026-03-05",
      }),
    ]),
  );
  const b = r.tasks.get("B")!;
  assert.equal(b.start, "2026-03-04", "the user's date is honoured");
  assert.ok(b.explanation.manualConflict, "and the contradiction is reported");
  assert.match(b.explanation.manualConflict!, /before its logic allows/);
  assert.match(r.warnings.join(" "), /before its logic allows/);
});

test("a cycle is reported row by row, not as 'circular reference'", () => {
  // §4.4 — the whole point. On a 400-row programme "circular reference found"
  // costs an afternoon of bisecting logic by hand.
  const r = schedule(
    base([
      task("A", 1, { predecessors: [{ from: "C", type: "FS", lagDays: 0 }] }),
      task("B", 1, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
      task("C", 1, { predecessors: [{ from: "B", type: "SS", lagDays: 0 }] }),
    ]),
  );
  assert.equal(r.cycles.length, 1);
  assert.deepEqual(new Set(r.cycles[0].path.map((p) => p.id)), new Set(["A", "B", "C"]));
  assert.equal(r.tasks.size, 0, "nothing is scheduled past a cycle");
  assert.match(describeCycle(r.cycles[0]), /—(FS|SS)→/);
});

/**
 * ⚠⚠ **§4.4: cycles are reported *"as the full cycle, listed row by row with the
 * relationship types, **not** as `circular reference found`"*.** The warning
 * carried a COUNT until 2026-08-28 — the exact shape that clause forbids by
 * name — while `describeCycle` sat written, tested and uncalled.
 *
 * ⚠ **The assertion is on the WARNING, not on `describeCycle`.** The test above
 * already proved the function works, and it passed for as long as nothing called
 * it. **A test on the producer cannot notice that no one consumes it** — which is
 * why this repo keeps shipping written-and-uncalled code. This one fails on the
 * pre-fix tree.
 *
 * ⚠ Deliberately NOT asserting the exact separator or wording — it pins that the
 * ROWS and the RELATIONSHIP TYPES reach the reader, which is what §4.4 requires.
 */
/**
 * ⚠⚠ **`describeCycle` threw on an empty path, and NOTHING NOTICED for as long as
 * nothing called it.** The moment four refusals started naming their loops, a
 * stub `{ path: [] }` in `compression.test.ts` turned a refusal MESSAGE into a
 * `TypeError` — **a renderer crashing while reporting an error, which is worse
 * than the count it replaced.** Guarded in `describeCycle` itself so a fifth
 * caller cannot reintroduce it; pinned here so the guard cannot be removed.
 */
test("⚠ describeCycle does not throw on an empty path — a renderer must not crash mid-refusal", () => {
  assert.equal(describeCycle({ path: [] } as never), "(a cycle with no recorded path)");
});

test("⚠⚠ the cycle WARNING names the loop — §4.4 forbids reporting it as a count", () => {
  const r = schedule(
    base([
      task("A", 1, { predecessors: [{ from: "C", type: "FS", lagDays: 0 }] }),
      task("B", 1, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
      task("C", 1, { predecessors: [{ from: "B", type: "SS", lagDays: 0 }] }),
    ]),
  );
  const w = r.warnings.join(" ");
  for (const id of ["A", "B", "C"]) {
    assert.ok(w.includes(id), `the warning must name row ${id} — §4.4 asks for the cycle row by row, got: ${w}`);
  }
  assert.match(w, /—(FS|SS)→/, "and the RELATIONSHIP TYPES, which is the half a row list alone would lose");
});

test("a dangling predecessor is reported, never silently dropped", () => {
  const r = schedule(
    base([task("A", 1, { predecessors: [{ from: "GHOST", type: "FS", lagDays: 0 }] })]),
  );
  assert.match(r.warnings.join(" "), /GHOST, which does not exist/);
  assert.equal(r.tasks.get("A")!.start, "2026-03-02", "and the row still schedules");
});

test("open ends are counted for §5.4 without being treated as errors", () => {
  const r = schedule(
    base([
      task("A", 5),
      task("B", 3, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
      task("Orphan", 2),
    ]),
  );
  assert.deepEqual(r.openEnds.noPredecessor.sort(), ["A", "Orphan"]);
  assert.deepEqual(r.openEnds.noSuccessor.sort(), ["B", "Orphan"]);
  assert.equal(r.warnings.length, 0, "open ends are information, not warnings");
});

test("a summary derives its span from its children and does not schedule itself", () => {
  const r = schedule(
    base([
      task("P", 0),
      task("A", 5, { parentId: "P" }),
      task("B", 3, { parentId: "P", predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
    ]),
  );
  const p = r.tasks.get("P")!;
  assert.equal(p.role, "summary");
  assert.equal(p.start, "2026-03-02", "earliest child start");
  assert.equal(p.finish, "2026-03-11", "latest child finish");
});

test("the engine is deterministic — same input, identical output", () => {
  // plan.md A3/A4. If this ever fails, the client and the server can disagree
  // about a date, and there is no way to tell which one is lying.
  const input = base([
    task("A", 5),
    task("B", 3, { predecessors: [{ from: "A", type: "FS", lagDays: 2 }] }),
    task("C", 4, { predecessors: [{ from: "A", type: "SS", lagDays: 1 }] }),
  ]);
  const a = schedule(input);
  const b = schedule(input);
  assert.deepEqual([...a.tasks.entries()], [...b.tasks.entries()]);
  assert.equal(a.projectFinish, b.projectFinish);
});

test("rescheduling its own output changes nothing (idempotence)", () => {
  const input = base([
    task("A", 5),
    task("B", 3, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
  ]);
  const once = schedule(input);
  const twice = schedule({ ...input, projectStart: once.projectStart });
  assert.equal(once.tasks.get("B")!.start, twice.tasks.get("B")!.start);
  assert.equal(once.projectFinish, twice.projectFinish);
});

test("durations parse the way a scheduler writes them", () => {
  assert.deepEqual(parseDuration("5d"), { days: 5, elapsed: false });
  assert.deepEqual(parseDuration("3ed"), { days: 3, elapsed: true });
  assert.deepEqual(parseDuration("2w"), { days: 10, elapsed: false });
  assert.deepEqual(parseDuration("40h"), { days: 5, elapsed: false });
  assert.deepEqual(parseDuration("40h", 10), { days: 4, elapsed: false }, "10-hour days");
  assert.deepEqual(parseDuration("0"), { days: 0, elapsed: false });
  assert.throws(() => parseDuration("soon"), /Cannot read duration/);
});

// ---------------------------------------------------------------------------
// Progress and the data date — §4.7
// ---------------------------------------------------------------------------

test("unstarted work cannot be planned in the past", () => {
  const r = schedule(
    base([task("A", 5), task("B", 3, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] })], {
      dataDate: "2026-03-16",
    }),
  );
  assert.equal(r.tasks.get("A")!.start, "2026-03-16", "pushed to the data date");
  assert.equal(r.tasks.get("A")!.status, "notStarted");
});

test("a completed row keeps its actuals and stops being critical", () => {
  const r = schedule(
    base(
      [
        task("A", 5, { actualStart: "2026-03-02", actualFinish: "2026-03-05" }),
        task("B", 3, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
      ],
      { dataDate: "2026-03-09" },
    ),
  );
  const a = r.tasks.get("A")!;
  assert.equal(a.status, "complete");
  assert.equal(a.start, "2026-03-02");
  assert.equal(a.finish, "2026-03-05", "actuals are facts — the data date does not move them");
  assert.equal(a.remainingDays, 0);
  assert.equal(a.critical, false, "history cannot be on the path to the finish");
  assert.equal(r.tasks.get("B")!.start, "2026-03-09", "successor starts at the data date");
});

test("an in-progress row forecasts its remainder from the data date", () => {
  const r = schedule(
    base([task("A", 10, { actualStart: "2026-03-02", remainingDurationDays: 4 })], {
      dataDate: "2026-03-16",
    }),
  );
  const a = r.tasks.get("A")!;
  assert.equal(a.status, "inProgress");
  assert.equal(a.start, "2026-03-02", "the actual start, not the plan");
  assert.equal(a.remainingDays, 4);
  assert.equal(a.finish, "2026-03-19", "4 working days from Mon 16 Mar");
});

test("remaining duration is derived from % complete when not stated", () => {
  const r = schedule(
    base([task("A", 10, { actualStart: "2026-03-02", percentCompleteDuration: 60 })], {
      dataDate: "2026-03-16",
    }),
  );
  assert.equal(r.tasks.get("A")!.remainingDays, 4, "10d at 60% leaves 4d");
});

test("out-of-sequence progress: RETAINED LOGIC makes the remainder wait", () => {
  // B started before A finished. Default behaviour: B's remaining work still
  // waits for A. This is the answer the established CPM schedulers give by default, and §4.7 keeps it.
  const r = schedule(
    base(
      [
        task("A", 20, { actualStart: "2026-03-02", remainingDurationDays: 15 }),
        task("B", 5, {
          predecessors: [{ from: "A", type: "FS", lagDays: 0 }],
          actualStart: "2026-03-03",
          remainingDurationDays: 3,
        }),
      ],
      { dataDate: "2026-03-09", outOfSequence: "retainedLogic" },
    ),
  );
  const a = r.tasks.get("A")!;
  const b = r.tasks.get("B")!;
  assert.equal(a.finish, "2026-03-27", "15d of remainder from Mon 9 Mar");
  assert.equal(b.start, "2026-03-03", "the actual start stands either way");
  assert.equal(b.finish, "2026-04-01", "3d of remainder, but only after A finishes");
  assert.equal(b.explanation.progress?.outOfSequence, "retainedLogic");
  assert.match(String(b.explanation.progress?.note), /still waits/);
});

test("out-of-sequence progress: PROGRESS OVERRIDE lets the remainder proceed", () => {
  // Same input, one setting different, and a materially different answer — which
  // is exactly why §4.7 puts this on every printed schedule instead of burying it.
  const r = schedule(
    base(
      [
        task("A", 20, { actualStart: "2026-03-02", remainingDurationDays: 15 }),
        task("B", 5, {
          predecessors: [{ from: "A", type: "FS", lagDays: 0 }],
          actualStart: "2026-03-03",
          remainingDurationDays: 3,
        }),
      ],
      { dataDate: "2026-03-09", outOfSequence: "progressOverride" },
    ),
  );
  const b = r.tasks.get("B")!;
  assert.equal(b.finish, "2026-03-11", "3d from the data date, not waiting for A");
  assert.equal(b.explanation.progress?.outOfSequence, "progressOverride");
  assert.match(String(b.explanation.progress?.note), /proceeds from the data date/);
});

test("an actual finish after the data date is flagged as an invalid date", () => {
  // DCMA check 9. An actual in the future is either a typo or wishful thinking.
  const r = schedule(
    base([task("A", 5, { actualStart: "2026-03-02", actualFinish: "2026-03-20" })], {
      dataDate: "2026-03-09",
    }),
  );
  assert.match(r.warnings.join(" "), /actual finish after the data date/);
});

test("a driving predecessor is not claimed when the data date set the date", () => {
  // A finished a fortnight ago, so B's logic bound is in the past and it is the
  // data date that actually sets the start. Naming A here would be the exact
  // misdirection §4.9 exists to remove.
  const r = schedule(
    base(
      [
        task("A", 2, { actualStart: "2026-03-02", actualFinish: "2026-03-04" }),
        task("B", 3, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
      ],
      { dataDate: "2026-03-16" },
    ),
  );
  const b = r.tasks.get("B")!;
  assert.equal(b.start, "2026-03-16");
  assert.equal(b.explanation.drivingPredecessor, undefined, "A did not set this date");
  assert.equal(b.explanation.otherPredecessors[0].id, "A", "but A is still listed, with slack");
});

test("summary % complete is WEIGHTED by duration, not averaged", () => {
  // §4.8. A 1-day task at 100% and a 99-day task at 20% average to 60%. They are
  // actually 20.8% done. The unweighted number is how a programme reports more
  // than half finished on a job that has barely started.
  const r = schedule(
    base(
      [
        task("P", 0),
        task("Quick", 1, {
          parentId: "P",
          actualStart: "2026-03-02",
          actualFinish: "2026-03-02",
        }),
        task("Long", 99, {
          parentId: "P",
          actualStart: "2026-03-02",
          remainingDurationDays: 79,
        }),
      ],
      { dataDate: "2026-03-30" },
    ),
  );
  assert.equal(r.tasks.get("Quick")!.percentCompleteDuration, 100);
  assert.equal(r.tasks.get("Long")!.percentCompleteDuration, 20.2);
  const p = r.tasks.get("P")!;
  assert.equal(p.percentCompleteDuration, 21, "weighted — an average would say 60");
  assert.equal(p.remainingDays, 79, "remaining rolls up as a sum");
});

test("leaf % complete is ELAPSED vs the current total, not the original plan", () => {
  // §4.7 — "% Complete (Duration) | Elapsed vs total duration".
  //
  // ⚠ This asserted 60 until 2026-07-28, from `(10 - 4) / 10`. A 10-day task
  // started Mon 2 Mar has consumed TEN working days by Mon 16 Mar and still has
  // four to go, so it is 10/14 done. Reporting 60% — less than two-thirds — after
  // the entire planned duration has already been spent understates a job that is
  // visibly overrunning, which is the opposite of what an update is for.
  //
  // The denominator is the task's CURRENT total (elapsed + remaining), because
  // once a task grows its original estimate is no longer its duration.
  const r = schedule(
    base([task("A", 10, { actualStart: "2026-03-02", remainingDurationDays: 4 })], {
      dataDate: "2026-03-16",
    }),
  );
  assert.equal(r.tasks.get("A")!.percentCompleteDuration, 71.4);
});

test("⚠ % complete can never go NEGATIVE when a task overruns its plan", () => {
  // The bug this definition replaced. `(d - remaining) / d` on a 2-day task with
  // 8 days left gives **-300%**, and §4.8's duration-weighted rollup carried the
  // negative straight up into the summary.
  //
  // "This 2-day job actually has 8 days left" is the most ordinary progress
  // update there is. It was unreachable only because no `remainingDuration`
  // column existed to type it into.
  const r = schedule(
    base(
      [
        task("P", 0),
        task("A", 2, { parentId: "P", actualStart: "2026-03-02", remainingDurationDays: 8 }),
      ],
      { dataDate: "2026-03-06" },
    ),
  );

  const a = r.tasks.get("A")!;
  // Mon 2 – Fri 6 Mar: four working days elapsed, eight to go → 4/12.
  assert.equal(a.percentCompleteDuration, 33.3);
  assert.ok(a.percentCompleteDuration >= 0, "a percentage went negative");
  assert.ok(
    r.tasks.get("P")!.percentCompleteDuration >= 0,
    "the summary inherited a negative from its child",
  );
});

test("⚠ a TYPED percentage survives the round trip, even with an Actual Start", () => {
  // Found by driving the app after the change above: typing 20% on a started row
  // reported **66.7%** back, because the engine derived a remaining from the
  // percentage and then re-derived a percentage from the elapsed time.
  //
  // A cell that answers with a different number than was typed into it is a
  // worse bug than the negative the elapsed rule was introduced to kill. §4.7
  // lists % Complete (Duration) as a column a person fills in.
  const r = schedule(
    base([task("A", 2, { actualStart: "2026-03-02", percentCompleteDuration: 20 })], {
      dataDate: "2026-03-06",
    }),
  );
  assert.equal(r.tasks.get("A")!.percentCompleteDuration, 20);
});

test("a stated REMAINING still wins over a stated percentage, as remainingOf does", () => {
  // The precedence has to match `remainingOf`, or the two disagree about which
  // input the user meant.
  const r = schedule(
    base(
      [
        task("A", 2, {
          actualStart: "2026-03-02",
          percentCompleteDuration: 20,
          remainingDurationDays: 8,
        }),
      ],
      { dataDate: "2026-03-06" },
    ),
  );
  assert.equal(r.tasks.get("A")!.remainingDays, 8);
  assert.equal(r.tasks.get("A")!.percentCompleteDuration, 33.3, "elapsed 4 of 12");
});

test("without an Actual Start there is no elapsed, so the old definition stands", () => {
  // The fallback path — floored at zero, because it has the same failure mode.
  const r = schedule(
    base([task("A", 10, { remainingDurationDays: 4 })], { dataDate: "2026-03-16" }),
  );
  assert.equal(r.tasks.get("A")!.percentCompleteDuration, 60);

  const overrun = schedule(
    base([task("B", 2, { remainingDurationDays: 8 })], { dataDate: "2026-03-16" }),
  );
  assert.equal(overrun.tasks.get("B")!.percentCompleteDuration, 0, "floored, never negative");
});

test("a summary's explanation reports its ROLLED-UP progress, not its own", () => {
  // The explanation is written during the forward pass, before rollup. Without a
  // re-sync the §4.9 panel says "0d remaining" on a summary whose children have
  // three weeks left — which is exactly what the first run of the grid showed.
  const r = schedule(
    base([
      task("P", 0),
      task("A", 10, { parentId: "P" }),
      task("B", 5, { parentId: "P", predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
    ]),
  );
  const p = r.tasks.get("P")!;
  assert.equal(p.remainingDays, 15);
  assert.equal(p.explanation.progress?.remainingDays, 15, "the panel must not show 0");
  assert.match(String(p.explanation.progress?.note), /Rolled up/);
});

test("a summary is NOT scheduled as a task, even when it carries a duration", () => {
  // Found by pasting over a linked milestone: the pasted row kept the old
  // predecessor, became a summary, and was still scheduled as a 10d task — which
  // dragged its predecessor's late dates back and gave a perfectly healthy chain
  // -10d of float. A summary derives; it never participates.
  const r = schedule(
    base([
      task("A", 5),
      task("B", 5, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
      // A summary with its own duration AND a stale predecessor — both ignored.
      task("S", 10, { predecessors: [{ from: "B", type: "FS", lagDays: 0 }] }),
      task("S1", 4, { parentId: "S" }),
      task("S2", 2, { parentId: "S" }),
    ]),
  );
  for (const id of ["A", "B"]) {
    assert.ok(r.tasks.get(id)!.totalFloat! >= 0, `${id} must not have invented negative float`);
  }
  const s = r.tasks.get("S")!;
  assert.equal(s.role, "summary");
  assert.equal(s.start, "2026-03-02", "derived from its children, not from its logic");
  assert.equal(s.finish, "2026-03-05", "the later of S1 (4d) and S2 (2d)");
  assert.match(r.warnings.join(" "), /is a summary and carries logic, which is ignored/);
});

test("a task depending on a summary is warned about, not silently obeyed", () => {
  const r = schedule(
    base([
      task("S", 0),
      task("S1", 5, { parentId: "S" }),
      task("After", 2, { predecessors: [{ from: "S", type: "FS", lagDays: 0 }] }),
    ]),
  );
  assert.match(r.warnings.join(" "), /depends on summary row/);
  assert.equal(r.tasks.get("After")!.start, "2026-03-02", "the ignored link does not delay it");
});

test("a constraint date does NOT become the project start", () => {
  // Found by dragging a bar in the Gantt. The project start was briefly inferred
  // from "the earliest date anywhere in the sheet", so writing a Start No Earlier
  // Than constraint moved the project start to meet it — and the constraint then
  // reported as non-binding, because by the time it was evaluated the project had
  // already moved. Project start is explicit now; this pins it.
  const r = schedule(
    base([
      task("A", 5, { constraint: "startNoEarlierThan", constraintDate: "2026-03-16" }),
      task("B", 2),
    ]),
  );
  assert.equal(r.projectStart, "2026-03-02", "unchanged by A's constraint");
  assert.equal(r.tasks.get("B")!.start, "2026-03-02", "B still starts at the project start");
  assert.equal(r.tasks.get("A")!.start, "2026-03-16");
  // And because the project did not move, the constraint is correctly reported
  // as the thing that set A's date (§4.9).
  assert.equal(r.tasks.get("A")!.explanation.bindingConstraint?.type, "startNoEarlierThan");
  assert.match(String(r.tasks.get("A")!.explanation.bindingConstraint?.effect), /pushed the start/);
});

test("progress typed as a percentage actually reaches the engine (§2.1 ↔ §4.7)", async () => {
  // ⚠ Found by driving the app. Percent is STORED 0–1 and the engine's
  // `percentCompleteDuration` is 0–100; the bridge passed the fraction through
  // unconverted, so "50%" arrived as 0.5% and a half-built 5-day task reported
  // 0% complete with 5 of 5 days remaining. Silent, plausible, and invisible to
  // every test in this suite.
  const { demoSheet } = await import("../../model/factory");
  const { scheduleSheet, sheetToScheduleInput } = await import("../bridge");
  const { parsePercent } = await import("../../model/coerce");

  const sheet = demoSheet();
  const pctCol = sheet.columns.find((c) => c.system === "percentCompleteDuration")!;
  const row = sheet.rows.find((r) => r.parentId)!;

  const typed = parsePercent("50%");
  assert.equal(typed.ok && typed.value, 0.5, "the grid stores a fraction");
  row.cells[pctCol.id] = 0.5;

  const input = sheetToScheduleInput(sheet);
  const task = input.tasks.find((tk) => tk.id === row.id)!;
  assert.equal(task.percentCompleteDuration, 50, "the engine is handed 0–100");

  const r = scheduleSheet(sheet)!.tasks.get(row.id)!;
  // Not exactly 50: remaining is whole WORKING days, so a 5-day task half done
  // leaves ceil(2.5) = 3 days, i.e. 2 of 5 complete = 40%. That rounding is the
  // engine being honest about days; what matters here is that the figure is in
  // the right region instead of the 0% the unconverted fraction produced.
  assert.ok(
    r.percentCompleteDuration >= 40 && r.percentCompleteDuration <= 60,
    `expected roughly half complete, got ${r.percentCompleteDuration}%`,
  );
  assert.ok(
    r.remainingDays > 0 && r.remainingDays < task.durationDays,
    `half done should leave part of the task, not all ${r.remainingDays} of ${task.durationDays} days`,
  );
});

test("a percent cell above 1 is not multiplied into nonsense", async () => {
  // parsePercent never yields one, but an imported or hand-edited sheet can.
  const { percentToEngine } = await import("../bridge");
  assert.equal(percentToEngine(0.5), 50);
  assert.equal(percentToEngine(1), 100);
  assert.equal(percentToEngine(50), 50, "already 0–100, left alone");
  assert.equal(percentToEngine(null), undefined);
  assert.equal(percentToEngine("50"), undefined);
});

test("a summary's free float never exceeds its total float", async () => {
  // ⚠ Found by importing a exactly this: a real-shaped programme rather than the
  // 8-row demo. Links to and from a summary are stripped from the graph, so
  // every summary had ZERO successors and took the open-end branch of the
  // free-float pass — earning "float to the project finish". On an imported
  // programme that read 239 days of free float against 56 of total float, on
  // EVERY summary row. Free float above total float is impossible in CPM.
  const { schedule } = await import("./schedule");
  const { DEFAULT_CALENDAR } = await import("../calendar/calendar");

  const r = schedule({
    tasks: [
      { id: "phase", durationDays: 0 },
      { id: "a", parentId: "phase", durationDays: 5 },
      { id: "b", parentId: "phase", durationDays: 5, predecessors: [{ from: "a", type: "FS", lagDays: 0 }] },
      // A long independent chain, so the project finish is far past the phase
      // and the old code had somewhere large to float to.
      { id: "long", durationDays: 60 },
    ],
    calendars: [DEFAULT_CALENDAR],
    projectCalendarId: DEFAULT_CALENDAR.id,
    projectStart: "2026-01-05",
  });

  for (const [id, t] of r.tasks) {
    // ⚠ Nothing here is finished, so neither float is null — asserted, not assumed.
    assert.ok(
      t.freeFloat !== null && t.totalFloat !== null && t.freeFloat <= t.totalFloat,
      `${id} (${t.role}) has free float ${t.freeFloat} above total float ${t.totalFloat}`,
    );
  }

  const phase = r.tasks.get("phase")!;
  assert.equal(phase.role, "summary");
  const kids = ["a", "b"].map((k) => r.tasks.get(k)!.freeFloat!);
  assert.equal(phase.freeFloat, Math.min(...kids), "a summary's free float is its tightest child's");
});

test("§4.8 — a summary weights % Complete by budget cost when every child carries one", () => {
  // §4.8: "% Complete (weighted by duration, or by budget cost where costing is
  // enabled — a project setting)". ROADMAP 1.9 called this landed on 2026-08-12;
  // `costWeightedPercent` was written and correct, and nothing ever called it.
  //
  // ⚠ The fixture makes the two bases disagree VIOLENTLY on purpose — 90% against
  // 1%. A fixture where duration and cost weighting land near each other cannot
  // tell you which one ran, and would pass with the feature reverted.
  const kids = (weighted: boolean): TaskInput[] => [
    task("P", 0),
    // Short and expensive, and finished.
    task("Dear", 1, {
      parentId: "P",
      percentCompleteDuration: 100,
      ...(weighted ? { rollupWeight: 900 } : {}),
    }),
    // Long and cheap, and untouched.
    task("Cheap", 99, {
      parentId: "P",
      percentCompleteDuration: 0,
      ...(weighted ? { rollupWeight: 100 } : {}),
    }),
  ];

  const byCost = schedule(base(kids(true), { dataDate: "2026-03-30" }));
  assert.equal(
    byCost.tasks.get("P")!.percentCompleteDuration,
    90,
    "cost-weighted: £900 of £1000 is done",
  );

  // The control. Same programme, no weights — the existing duration behaviour,
  // unchanged, which is what a sheet with costing off must still get.
  const byDuration = schedule(base(kids(false), { dataDate: "2026-03-30" }));
  assert.equal(
    byDuration.tasks.get("P")!.percentCompleteDuration,
    1,
    "duration-weighted: 1 day of 100 is done",
  );
});

test("§4.8 — PARTIAL costing falls back to duration rather than weighting the priced subset", () => {
  // ⚠⚠ The case that decided the implementation. Weighting across only the costed
  // children would report this summary **100% complete** — the priced child is
  // finished — while an unpriced 99-day child sits at zero. A single percentage
  // in a cell has no way to add "across 1 of 2 rows", which is the caveat
  // `costWeightedPercent` relies on being able to return.
  const r = schedule(
    base(
      [
        task("P", 0),
        task("Priced", 1, { parentId: "P", percentCompleteDuration: 100, rollupWeight: 900 }),
        task("Unpriced", 99, { parentId: "P", percentCompleteDuration: 0 }),
      ],
      { dataDate: "2026-03-30" },
    ),
  );
  assert.equal(
    r.tasks.get("P")!.percentCompleteDuration,
    1,
    "an unpriced child must not be silently dropped out of its own package",
  );
});

test("§4.8 — a zero or negative budget cost is no basis to weight on", () => {
  // ⚠ Zero cost is not zero progress. A row priced at nothing carries no weight,
  // so the summary falls back to duration rather than dividing by a zero
  // denominator or letting one row own the whole package.
  const r = schedule(
    base(
      [
        task("P", 0),
        task("Free", 1, { parentId: "P", percentCompleteDuration: 100, rollupWeight: 0 }),
        task("Priced", 99, { parentId: "P", percentCompleteDuration: 0, rollupWeight: 100 }),
      ],
      { dataDate: "2026-03-30" },
    ),
  );
  assert.equal(r.tasks.get("P")!.percentCompleteDuration, 1, "fell back to duration");
});

test("§4.8 — a summary RECORDS which basis weighted it, and a leaf records none", () => {
  // ⚠⚠ **`costWeighted` was a local `const` and the choice left no trace.** §4.8
  // says "rollup weighting is stated in the column header tooltip", and no
  // surface could state it: the number was all a reader got. Found 2026-08-21 by
  // sweeping spec clauses that name a surface and counting that surface's
  // consumers — the shape a field sweep cannot see, because the VALUE has
  // readers; it is the CLAUSE that has none.
  const priced = schedule(
    base([
      task("P", 0),
      task("Dear", 1, { parentId: "P", percentCompleteDuration: 100, rollupWeight: 900 }),
      task("Cheap", 99, { parentId: "P", percentCompleteDuration: 0, rollupWeight: 100 }),
    ]),
  );
  assert.equal(priced.tasks.get("P")!.rollupBasis, "cost");

  const partial = schedule(
    base([
      task("P", 0),
      task("Priced", 1, { parentId: "P", percentCompleteDuration: 100, rollupWeight: 900 }),
      task("Unpriced", 99, { parentId: "P", percentCompleteDuration: 0 }),
    ]),
  );
  assert.equal(partial.tasks.get("P")!.rollupBasis, "duration", "partial costing falls back");

  // ⚠ Not "duration" on a leaf — `undefined`. Nothing was weighted, and saying
  // "weighted by duration" of a row with no children is a sentence that would be
  // shown to somebody and would be false.
  assert.equal(priced.tasks.get("Dear")!.rollupBasis, undefined, "a leaf weighted nothing");
});

test("⚠⚠ §4.8 — two sibling summaries on ONE sheet can be weighted on DIFFERENT bases", () => {
  // This is the whole reason the basis is recorded per row rather than stated
  // once for the sheet. Cost weighting is all-or-nothing PER SUMMARY, so a single
  // programme can hold both at the same moment — and two summaries both reading
  // "50%" can mean different things three rows apart.
  //
  // ⚠ A settings-panel sentence ("weights by budget cost where every child is
  // priced") is true and cannot answer which one THIS row used. That is the gap
  // between the surface §4.8 names and the surface that shipped.
  const r = schedule(
    base([
      task("AllPriced", 0),
      task("A1", 1, { parentId: "AllPriced", percentCompleteDuration: 100, rollupWeight: 900 }),
      task("A2", 99, { parentId: "AllPriced", percentCompleteDuration: 0, rollupWeight: 100 }),
      task("PartPriced", 0),
      task("B1", 1, { parentId: "PartPriced", percentCompleteDuration: 100, rollupWeight: 900 }),
      task("B2", 99, { parentId: "PartPriced", percentCompleteDuration: 0 }),
    ]),
  );
  assert.equal(r.tasks.get("AllPriced")!.rollupBasis, "cost");
  assert.equal(r.tasks.get("PartPriced")!.rollupBasis, "duration");
  // And they disagree about the answer, which is what makes the label load-bearing.
  assert.equal(r.tasks.get("AllPriced")!.percentCompleteDuration, 90);
  assert.equal(r.tasks.get("PartPriced")!.percentCompleteDuration, 1);
});

test("⚠⚠ hour precision without shifts WARNS and keeps the dates — it does not blank them", () => {
  /**
   * §4.2's hour precision needs a working day with a shape (§4.1's `shifts`).
   * A calendar stating only `hoursPerDay` knows how MUCH work fits in a day and
   * not WHEN, so sub-day scheduling has nowhere to place the work.
   *
   * ⚠⚠ **A WARNING, NOT A THROW, and the reason is a defect fixed earlier the
   * same day.** `scheduleSheet` catches anything the engine throws and blanks
   * EVERY date on the programme — one bad cell wiping a whole schedule, with a
   * message naming a subject that was not at fault. Refusing loudly and
   * carrying on day-grained tells the user what did not happen and costs them
   * nothing they already had.
   */
  const tasks = [task("A", 5), task("B", 3, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] })];

  // ⚠ The control FIRST: with the setting off there is no warning at all, or
  // every existing programme would grow one.
  const off = schedule(base(tasks));
  assert.deepEqual(off.warnings, [], "a day-grained programme was warned about hour precision");

  const on = schedule(base(tasks, { hourPrecision: true }));
  assert.equal(on.warnings.length, 1, "hour precision without shifts said nothing");
  assert.match(on.warnings[0]!, /Hour precision is on/);
  assert.match(on.warnings[0]!, /cal_default/, "the warning did not name the calendar at fault");

  // ⚠⚠ The dates are UNTOUCHED — this is the half that matters.
  assert.equal(on.tasks.size, 2, "the programme was blanked");
  for (const id of ["A", "B"]) {
    assert.equal(on.tasks.get(id)!.start, off.tasks.get(id)!.start, `${id} start moved`);
    assert.equal(on.tasks.get(id)!.finish, off.tasks.get(id)!.finish, `${id} finish moved`);
  }
  assert.equal(on.projectFinish, off.projectFinish);
});

test("⚠ a calendar WITH shifts satisfies hour precision, and only the bare ones are named", () => {
  const shifts = [{ start: "08:00", end: "16:00" }];
  const shifted = { ...DEFAULT_CALENDAR, id: "cal_shift", hoursPerDay: undefined, shifts };

  const clean = schedule(
    base([task("A", 5)], {
      hourPrecision: true,
      calendars: [shifted],
      projectCalendarId: "cal_shift",
    }),
  );
  assert.deepEqual(clean.warnings, [], "a calendar with shifts was warned about anyway");

  /**
   * ⚠ §4.1's precedence is row → project, so the calendars that matter are the
   * ones rows actually use. A programme carrying a bare calendar it schedules
   * nothing on is still warned — deliberately: the alternative is deciding for
   * the user which of their calendars they meant, and a calendar defined and
   * unused is worth telling them about while they are turning the setting on.
   */
  const mixed = schedule(
    base([task("A", 5, { calendarId: "cal_shift" })], {
      hourPrecision: true,
      calendars: [shifted, DEFAULT_CALENDAR],
      projectCalendarId: "cal_shift",
    }),
  );
  assert.equal(mixed.warnings.length, 1);
  assert.match(mixed.warnings[0]!, /cal_default/, "the bare calendar was not named");
  assert.doesNotMatch(mixed.warnings[0]!, /cal_shift/, "the calendar WITH shifts was named as at fault");
});

/** 08:00-12:00, 13:00-17:00 — eight hours with an hour for lunch. */
const OFFICE_CAL = {
  ...DEFAULT_CALENDAR,
  id: "cal_office",
  hoursPerDay: undefined,
  shifts: [
    { start: "08:00", end: "12:00" },
    { start: "13:00", end: "17:00" },
  ],
};
const hourly = (tasks: TaskInput[], extra: Partial<ScheduleInput> = {}) =>
  schedule(
    base(tasks, { calendars: [OFFICE_CAL], projectCalendarId: "cal_office", hourPrecision: true, ...extra }),
  );

test("⚠⚠ §4.2 DELIVERED: two 4h tasks in series occupy ONE day", () => {
  /**
   * The sentence this whole slice exists for. `parseDuration("4h")` has been
   * `{ days: 0.5 }` since durations were written, the engine has carried the
   * fraction into `remainingDays` and SHOWN it in §4.9's panel — and the dates
   * ignored it: two 4h tasks took two days, exactly like two 1d tasks.
   */
  const tasks = [
    task("A", 0.5),
    task("B", 0.5, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
    task("C", 1, { predecessors: [{ from: "B", type: "FS", lagDays: 0 }] }),
  ];

  // ⚠ The control first, and it is the OLD behaviour — three tasks, three days.
  const day = schedule(base(tasks, { calendars: [OFFICE_CAL], projectCalendarId: "cal_office" }));
  assert.equal(day.tasks.get("A")!.finish, "2026-03-02");
  assert.equal(day.tasks.get("B")!.start, "2026-03-03", "the control is not day-grained — this proves nothing");
  assert.equal(day.projectFinish, "2026-03-04");

  const hour = hourly(tasks);
  assert.deepEqual(hour.warnings, [], "a calendar with shifts was warned about");
  assert.equal(hour.tasks.get("A")!.start, "2026-03-02");
  assert.equal(hour.tasks.get("A")!.finish, "2026-03-02");
  // ⚠⚠ The line that is the feature: B is on the SAME DAY as A.
  assert.equal(hour.tasks.get("B")!.start, "2026-03-02", "the second 4h task still took its own day");
  assert.equal(hour.tasks.get("B")!.finish, "2026-03-02");
  assert.equal(hour.tasks.get("C")!.start, "2026-03-03");
  // ⚠ And the programme really is a day shorter, not merely relabelled.
  assert.equal(hour.projectFinish, "2026-03-03", "the project finish did not move");
});

test("⚠ hour precision respects the break, and a whole day still ends the day", () => {
  // 5h from 08:00 crosses lunch and finishes at 14:00 — still the same day.
  const five = hourly([task("A", 0.625)]); // 5h of an 8h day
  assert.equal(five.tasks.get("A")!.finish, "2026-03-02");

  // ⚠ A task longer than the working day still spills over, so the minute axis
  // has not simply collapsed everything into one day.
  const six = hourly([task("A", 1.5)]);
  assert.equal(six.tasks.get("A")!.start, "2026-03-02");
  assert.equal(six.tasks.get("A")!.finish, "2026-03-03", "1.5 days no longer spans two days");

  // ⚠ And the weekend is still the weekend.
  const week = hourly([task("A", 5)]);
  assert.equal(week.tasks.get("A")!.finish, "2026-03-06", "Mon + 5d is inclusive → Friday");
});

test("⚠⚠ ONE bare calendar and the WHOLE programme stays day-grained", () => {
  /**
   * ⚠ Deliberate, and the alternative is worse: scheduling some rows by the hour
   * and others by the day produces a programme whose float is computed in two
   * different units, with nothing on screen saying so. §4.1 resolves calendars
   * per ROW, so a single bare one is enough to make that mixture possible.
   */
  const tasks = [
    task("A", 0.5),
    task("B", 0.5, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
  ];
  const mixed = hourly(tasks, { calendars: [OFFICE_CAL, DEFAULT_CALENDAR] });
  assert.equal(mixed.warnings.length, 1, "the bare calendar was not reported");
  assert.match(mixed.warnings[0]!, /cal_default/);
  // ⚠ Day-grained: B takes its own day, exactly as before hour precision existed.
  assert.equal(mixed.tasks.get("B")!.start, "2026-03-03", "it scheduled by the hour on a bare calendar");
});

test("⚠ a fractional ELAPSED duration is no longer rounded up on the minute axis", () => {
  /**
   * ⚠⚠ `elapsedDays` ceils because a `DayIndex` cannot hold half a day — a limit
   * of the REPRESENTATION, not a rule of §4.2 (see a150e4d, where not ceiling it
   * blanked the programme). A minute axis can hold it, so `0.5ed` is twelve
   * hours of calendar time.
   */
  const day = schedule(
    base([task("A", 0.5, { elapsed: true })], { calendars: [OFFICE_CAL], projectCalendarId: "cal_office" }),
  );
  assert.equal(day.tasks.get("A")!.finish, "2026-03-02", "the day axis stopped occupying a whole day");

  // 12 elapsed hours from the start of Monday's work still ends on Monday...
  const hour = hourly([task("A", 0.5, { elapsed: true })]);
  assert.equal(hour.tasks.get("A")!.finish, "2026-03-02");
  // ...while a full elapsed day from 08:00 runs into Tuesday, which the ceiled
  // day axis could never express.
  assert.equal(hourly([task("A", 1, { elapsed: true })]).tasks.get("A")!.finish, "2026-03-03");
});

test("⚠⚠ the precise moments leave the engine ONLY when hour precision is in effect", () => {
  /**
   * Until now the minute detail was computed and then DISCARDED at
   * `buildResults` — `toDate` gave a `YYYY-MM-DD` and `dayOf` a whole day — so
   * nothing downstream could draw a time of day even in principle. §4.2's
   * presentation half starts here.
   *
   * ⚠⚠ **Absent, not midnight, on a day-grained schedule.** Emitting `00:00`
   * would give every consumer a number to draw with that means nothing: a
   * one-day task would span 00:00 to 00:00 and render as zero-width. Absence
   * makes the consumer decide.
   */
  const tasks = [task("A", 0.5), task("B", 0.5, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] })];

  const day = schedule(base(tasks, { calendars: [OFFICE_CAL], projectCalendarId: "cal_office" }));
  for (const id of ["A", "B"]) {
    assert.equal(day.tasks.get(id)!.startAt, undefined, `${id} grew a time of day with precision off`);
    assert.equal(day.tasks.get(id)!.finishAt, undefined, `${id} grew a finish time with precision off`);
  }

  const hour = hourly(tasks);
  const a = hour.tasks.get("A")!;
  const b = hour.tasks.get("B")!;

  // 08:00–12:00 then 13:00–17:00, on the same day.
  assert.deepEqual(a.startAt, { day: a.startDay, minute: 8 * 60 }, "A did not start at 08:00");
  assert.deepEqual(b.startAt, { day: b.startDay, minute: 13 * 60 }, "B did not start after the break");

  /**
   * ⚠ `finishAt` is the last MINUTE WORKED, matching `finishDay` being the last
   * DAY worked. Work stops one minute later — 11:59 for a morning that ends at
   * noon — which is what keeps `dayOf(finishAt)` equal to `finishDay` instead of
   * spilling onto the next day for a shift that ends at midnight.
   */
  assert.deepEqual(a.finishAt, { day: a.finishDay, minute: 11 * 60 + 59 }, "A did not finish at 11:59");
  assert.deepEqual(b.finishAt, { day: b.finishDay, minute: 16 * 60 + 59 }, "B did not finish at 16:59");

  // ⚠ The day fields still agree with the precise ones, or a consumer mixing
  // them would place a bar on one day and label it with another.
  for (const t of [a, b]) {
    assert.equal(t.startAt!.day, t.startDay, "startAt disagrees with startDay");
    assert.equal(t.finishAt!.day, t.finishDay, "finishAt disagrees with finishDay");
  }
});

/**
 * ⚠⚠ **A 350-WORKING-DAY ROW WITH AN SS SUCCESSOR CRASHED THE SCHEDULER.**
 * Not a quality check, not a synthetic input — `schedule()` itself raised
 * `RangeError: … runs past calendar "cal_default"'s window` on a plain call.
 * Sixteen months is an ordinary long-lead item (a transformer, a TBM, a bridge
 * span), and one SS link beside it was enough.
 *
 * ⚠⚠ **`windowFor` sized the compiled calendar from the FORWARD span only.**
 * The backward pass can slide a predecessor's late start out to its SS
 * successor's and then add the predecessor's whole duration on top, so the
 * window needs the span PLUS the longest single duration.
 *
 * ⚠ **FS and FF at the same duration were always fine**, which is why nothing
 * caught it: every long-duration fixture in this suite is a CHAIN, so the one
 * link type that can do this had never been put beside a long row. **The gap was
 * the fixture, not the assertion** — again, and this time in the engine core.
 *
 * ⚠ Found while writing a mutation kill for DCMA check 4, whose check 12
 * perturbs a critical row by `highDays * 15` = 660 days and so walked straight
 * into it. **The mutation did not find this; the fixture the mutation forced me
 * to build did.**
 */
test("⚠⚠ a very long row with an SS successor schedules instead of throwing", () => {
  // 349d was the last width that worked and 350d was the first that threw.
  for (const durationDays of [349, 350, 500, 900]) {
    const r = schedule(
      base([
        task("Long lead", durationDays),
        task("After it", 5, { predecessors: [{ from: "Long lead", type: "FS", lagDays: 0 }] }),
        task("Alongside", 5, { predecessors: [{ from: "Long lead", type: "SS", lagDays: 0 }] }),
      ]),
    );
    assert.ok(r.projectFinish > "2027-01-01", `${durationDays}d scheduled`);
    assert.equal(r.tasks.get("Long lead")!.status, "notStarted");
  }
});

test("⚠ the same shape under FS and FF — the control that says SS was the difference", () => {
  // Neither of these ever threw. They are here so that narrowing the window
  // again shows up as the SS case ALONE rather than as long durations in
  // general — a regression test whose control is in the same file.
  for (const type of ["FS", "FF"] as const) {
    const r = schedule(
      base([
        task("Long lead", 500),
        task("Alongside", 5, { predecessors: [{ from: "Long lead", type, lagDays: 0 }] }),
      ]),
    );
    assert.ok(r.projectFinish > "2027-01-01", type);
  }
});

/**
 * ⚠⚠ **THE SAME WINDOW ESTIMATE, TWO MORE WAYS TO ESCAPE IT.** Hunting the class
 * the SS crash belonged to rather than stopping at the instance found two more,
 * both from reading `windowFor` and both then MEASURED.
 *
 * **1. The actuals were not in the list of dates the window is sized from.**
 * Every other date a caller supplies was: constraint, deadline, both manual
 * dates, calendar exceptions, `projectStart`, `dataDate`, `imposedFinish`. Only
 * the padding kept a historical actual inside the window, and the boundary was
 * EXACTLY the padding — 425 calendar days back threw, 424 was fine, and the pad
 * for that fixture computes to 424.
 *
 * **2. The `1.6` scale assumed a five-day week and said so.** *"Working days are
 * at most 7/5 of calendar days"* is true for `DEFAULT_CALENDAR` and for nothing
 * else `CalendarDef` permits.
 */
test("⚠⚠ an actual from years before the project start still schedules", () => {
  // A re-baselined programme: the work began in 2016, the plan is dated 2026.
  for (const year of [2024, 2021, 2016, 2006]) {
    const r = schedule(
      base(
        [
          task("Began long ago", 5, {
            actualStart: `${year}-01-05`,
            actualFinish: "2026-03-06",
          }),
          task("Next", 5, { predecessors: [{ from: "Began long ago", type: "FS", lagDays: 0 }] }),
        ],
        { dataDate: "2026-03-02" },
      ),
    );
    assert.ok(r.projectFinish >= "2026-03-06", `${year} scheduled`);
  }
});

test("⚠ the same date as a CONSTRAINT always worked — the control that says the FIELD was the difference", () => {
  // This never threw, because a constraint date was already collected. It is
  // here so that dropping the actuals from that list again shows up as the
  // actuals alone rather than as old dates in general.
  const r = schedule(
    base([task("Pinned", 5, { constraint: "startNoEarlierThan", constraintDate: "2016-01-05" })]),
  );
  assert.ok(r.projectFinish > "2016-01-05");
});

test("⚠⚠ a sparse working week is scheduled, not assumed to be five days", () => {
  // A specialist who attends one day a week: a working day is worth SEVEN
  // calendar days, and the old constant was short by a factor of five. Measured
  // boundary before the fix: a one-day week threw at 108d, a two-day week at
  // 1349d, and three, four and five-day weeks survived to 4000d — which is why
  // the constant went unnoticed for as long as it did.
  const oneDay = { id: "cal_1", name: "Mondays only", workdays: ["monday"] as const, hoursPerDay: 8 };
  const twoDay = {
    id: "cal_2",
    name: "Two days",
    workdays: ["monday", "thursday"] as const,
    hoursPerDay: 8,
  };
  for (const [cal, durationDays] of [
    [oneDay, 200],
    [oneDay, 1000],
    [twoDay, 1349],
  ] as const) {
    const r = schedule({
      tasks: [task("Long haul", durationDays)],
      calendars: [{ ...cal, workdays: [...cal.workdays] }],
      projectCalendarId: cal.id,
      projectStart: "2026-03-02",
    });
    assert.ok(r.projectFinish > "2026-03-02", `${cal.name} ${durationDays}d`);
  }
});

/**
 * ⚠⚠ **THE CLASS, NOT THE THREE INSTANCES.** Three separate ways out of
 * `windowFor`'s estimate were found in one session — a long row with an SS
 * successor, an actual predating the project start, and a working week shorter
 * than five days. Three fixes and three regressions close three shapes; this
 * closes the *class*, by generating programmes and asserting only that the
 * schedule does not fall off its own calendar.
 *
 * ⚠⚠ **THE CONTROL IS THE WHOLE POINT AND IT WAS RUN.** Against the engine as
 * it stood before those fixes, this generator produced **205 window failures in
 * 400 programmes — 51%** — in three distinct shapes: *ran past the end* (127),
 * *date outside window* (55) and *ran before the start* (23). Against the fixed
 * engine, on the identical seed, **zero**. ⚠ A generator whose control has not
 * been run measures nothing; this record has that lesson written in four places.
 *
 * ⚠ The generator is a fixed-seed LCG rather than `Math.random`, so a failure is
 * reproducible from its index and the suite stays deterministic (A3).
 */
test("⚠⚠ no generated programme falls off its own calendar — the window class", () => {
  let seed = 20260901;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  const day = (n: number) =>
    new Date(Date.UTC(2026, 2, 2) + n * 86_400_000).toISOString().slice(0, 10);

  const WEEKS = [
    ["monday", "tuesday", "wednesday", "thursday", "friday"],
    ["monday", "tuesday", "wednesday", "thursday"],
    ["monday", "wednesday", "friday"],
    ["monday", "thursday"],
    ["monday"],
    ["saturday", "sunday"],
  ] as const;
  const TYPES = ["FS", "SS", "FF", "SF"] as const;

  for (let i = 0; i < 200; i++) {
    const calendars = [
      {
        id: "cal_r",
        name: "generated",
        workdays: [...pick(WEEKS)] as CalendarDef["workdays"],
        hoursPerDay: 8,
      },
    ];
    const tasks: TaskInput[] = [];
    const n = 1 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) {
      const t: TaskInput = { id: `T${k}`, durationDays: Math.floor(rnd() * 900) };
      if (k > 0 && rnd() < 0.8) {
        t.predecessors = [
          { from: `T${k - 1}`, type: pick(TYPES), lagDays: Math.floor((rnd() - 0.5) * 400) },
        ];
      }
      if (rnd() < 0.3) t.actualStart = day(-Math.floor(rnd() * 4000));
      if (rnd() < 0.15) {
        t.constraint = "startNoEarlierThan";
        t.constraintDate = day(Math.floor((rnd() - 0.5) * 2000));
      }
      if (rnd() < 0.1) t.deadline = day(Math.floor(rnd() * 2000));
      tasks.push(t);
    }
    const input: ScheduleInput = {
      tasks,
      calendars,
      projectCalendarId: "cal_r",
      projectStart: "2026-03-02",
      ...(rnd() < 0.3 ? { dataDate: "2026-03-02" } : {}),
      ...(rnd() < 0.2 ? { imposedFinish: day(Math.floor(rnd() * 3000)) } : {}),
    };
    try {
      schedule(input);
    } catch (e) {
      const m = (e as Error).message;
      // ⚠ Only the WINDOW messages are this test's business. Anything else the
      // engine chooses to reject is a different guard doing its job, and
      // swallowing it here would make this a test of nothing.
      if (/outside calendar|runs past calendar|runs before calendar/.test(m)) {
        assert.fail(`programme #${i} fell off its calendar: ${m}\n${JSON.stringify(input)}`);
      }
      throw e;
    }
  }
});

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────── */

test("⚠⚠ a manual row starting EXACTLY when its logic allows is not a conflict", () => {
  // ⚠ The mutant: `if (ms < es)` → `<=`, which flags a manual row whose date
  // agrees with its predecessors perfectly. §4.6's contract is that a manual row
  // is "never silently accepted and never silently corrected" — **and a warning
  // raised against a row that is right is the third failure, not a safe
  // default.** A user who is warned about correct rows stops reading warnings.
  //
  // ⚠⚠ The existing test above puts the manual start twelve days BEFORE the
  // logic, which is comfortably on one side of the comparison. **The boundary is
  // the case that was never asked**, and 2026-03-16 is where A's ten days finish
  // and B may begin — worked out from the chain above rather than restated.
  const r = schedule(
    base([
      task("A", 10),
      task("B", 2, {
        predecessors: [{ from: "A", type: "FS", lagDays: 0 }],
        scheduling: "manual",
        manualStart: "2026-03-16",
        manualFinish: "2026-03-17",
      }),
    ]),
  );
  const b = r.tasks.get("B")!;
  assert.equal(b.start, "2026-03-16", "the fixture is not on the boundary — this guard measures nothing");
  assert.equal(
    b.explanation.manualConflict,
    undefined,
    "a manual row that agrees with its logic was reported as contradicting it",
  );
  assert.doesNotMatch(r.warnings.join(" "), /before its logic allows/);
});

/**
 * ⚠⚠ **THREE `schedule.ts` SURVIVORS ARE EQUIVALENT AND ONE IS UNREACHABLE.**
 * All four proven by control — the mutant applied and the FULL suite still green
 * — and the distinction between the two labels is kept on purpose.
 *
 * **Equivalent** — the mutant computes the same answer:
 * - **`:623`** — `if (sLB > startLB) startLB = sLB` → `>=`. Assigning a value
 *   equal to the one already there is not a change.
 * - **`:900`** — `if (p && work.has(p))` → `||`. With `||`, a row whose parent is
 *   outside the scheduled set adds an entry to `childrenOf` under that parent's
 *   id — and `rollup` only ever reads `childrenOf.get(w.input.id)` for `w` drawn
 *   from `work`, so the entry is never read.
 * - **`:944`** — `kids.length > 0 &&` → `>= 0`. **`rollup` returns early when
 *   `!kids || kids.length === 0`**, so by the time this line runs the length is
 *   always positive. ⚠ Without that early return the mutant would divide by a
 *   zero weight and yield `NaN`, which is why the guard reads as load-bearing.
 *
 * **Unreachable** — the mutant would compute a different answer, on an input
 * that cannot arrive:
 * - **`:204`** — `return n >= 0 ? addWorkingDays(at, n) : subWorkingDays(at, -n)`
 *   → `n > 0`. At `n === 0` the two snap OPPOSITE WAYS on a non-working day:
 *   forward to Monday, backward to Friday. ⚠⚠ **That is exactly the defect this
 *   record closed at `calendar.ts:247`** — *"nought working days before Saturday"
 *   has an answer, and which way a zero-length move rounds is the whole
 *   question. But `n === 0` reaches here only through `axis.shift(cal, p.es, 0)`
 *   and `(cal, p.ef, 0)` for a zero-lag SS or FF link, and `p.es`/`p.ef` are
 *   points the engine has already snapped. **The difference needs a non-working
 *   `at`, and no caller has one.**
 *
 * ⛔ **Unreachable is not equivalent**, and the line would start mattering the
 * moment `shift` took a date a user typed.
 */
