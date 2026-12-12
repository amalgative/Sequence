/**
 * The engine's behaviour when a row has MORE THAN ONE of something, and when it
 * has NONE.
 *
 * ⚠⚠ **Every one of these was found by MUTATION, not by reading.** A sweep of 45
 * single-operator changes to the engine on 2026-08-31 left 18 alive, and the
 * ones below are the day-axis cluster: the whole suite stayed green with
 * `Math.max` swapped for `Math.min` where bounds from several links are
 * combined, and with the fallbacks for empty input inverted.
 *
 * ⚠⚠ **THE THEME IS THE SAME ONE THE EXPORTERS HAD THAT MORNING.** Every fixture
 * in this tree gives a row at most ONE predecessor, so every place that combines
 * two of them — `Math.max` over finish lower bounds in the forward pass,
 * `Math.min` over start upper bounds in the backward pass — was free to be
 * wrong. **Fan-in and fan-out are the ordinary case in a real programme**, and
 * getting either backwards produces a schedule that reschedules cleanly and is
 * simply wrong.
 *
 * ⚠ March 2026 starts on a Sunday; **2026-03-02 is the first Monday**, which is
 * the convention `schedule.test.ts` established and these follow.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { DEFAULT_CALENDAR } from "../calendar/calendar";
import type { ScheduleInput, TaskInput } from "./types";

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

/* ── fan-IN: two predecessors, and the LATER bound must win ───────────────── */

/**
 * ⛔⛔ **`Math.min` HERE LEFT THE WHOLE SUITE GREEN.** `finishLB` combines the
 * finish lower bounds of every predecessor that imposes one — which is FF and SF
 * links, not FS or SS — and nothing in this tree had ever given a row two of
 * them.
 *
 * ⚠ Taking the EARLIER of two lower bounds is the classic form of this defect:
 * the programme still schedules, every date is a real working day, and the row
 * simply starts before its logic allows.
 */
test("⛔⛔ TWO FF PREDECESSORS — the LATER finish governs, not the earlier", () => {
  //  A(5) finishes Fri 03-06 ┐
  //  B(2) finishes Tue 03-03 ┴─FF→ C(1)   C may not finish before EITHER.
  const r = schedule(
    base([
      task("A", 5),
      task("B", 2),
      task("C", 1, {
        predecessors: [
          { from: "A", type: "FF", lagDays: 0 },
          { from: "B", type: "FF", lagDays: 0 },
        ],
      }),
    ]),
  );
  assert.equal(r.tasks.get("A")!.finish, "2026-03-06", "Mon + 5d inclusive → Friday");
  assert.equal(r.tasks.get("B")!.finish, "2026-03-03", "Mon + 2d inclusive → Tuesday");
  // ⚠ The whole test: 03-06, never B's 03-03.
  assert.equal(
    r.tasks.get("C")!.finish,
    "2026-03-06",
    "C took the EARLIER of its two finish bounds — it is scheduled before A allows",
  );
});

/* ── fan-OUT: two successors, and the EARLIER bound must win ──────────────── */

/**
 * ⛔⛔ **`Math.max` HERE LEFT THE WHOLE SUITE GREEN**, in the backward pass this
 * time, where a row's late start is bounded by every SS successor. Taking the
 * LATER of two upper bounds hands a row float it does not have — and float is
 * what the critical path is computed from, so the programme reports the wrong
 * rows as critical.
 */
test("⛔⛔ TWO SS SUCCESSORS — the TIGHTER late start governs, and A stays critical", () => {
  //  A(1) ─SS→ B(10) ─FS→ D(1)      B is the long chain, so it binds A.
  //       └─SS→ C(2)                C is slack and must not loosen A.
  const r = schedule(
    base([
      task("A", 1),
      task("B", 10, { predecessors: [{ from: "A", type: "SS", lagDays: 0 }] }),
      task("C", 2, { predecessors: [{ from: "A", type: "SS", lagDays: 0 }] }),
      task("D", 1, { predecessors: [{ from: "B", type: "FS", lagDays: 0 }] }),
    ]),
  );
  assert.equal(r.tasks.get("A")!.totalFloat, 0, "A took the LOOSER of its two successors' bounds");
  assert.equal(r.tasks.get("A")!.critical, true, "A is on the driving path and must read critical");
  // ⚠ The control that makes the assertion above mean something: C really is
  // slack, so a bound taken from C would be visibly different from B's.
  assert.ok(r.tasks.get("C")!.totalFloat! > 0, "C has no float, so this fixture proves nothing");
});

/**
 * The SF branch of the same combination, which is a SEPARATE line and was a
 * separate survivor.
 *
 * ⚠⚠ **Asserted RELATIONALLY rather than against a hand-computed date.** The
 * claim is "the looser successor changes nothing", so the test compares the same
 * programme with and without it. That is exactly what `Math.min` promises and
 * what `Math.max` breaks, and it needs no arithmetic of mine to be right.
 */
test("⛔⛔ TWO SF SUCCESSORS — adding the LOOSER one must not move the predecessor", () => {
  const tight: TaskInput[] = [
    task("A", 1),
    task("B", 10, { predecessors: [{ from: "A", type: "SF", lagDays: 0 }] }),
    task("D", 1, { predecessors: [{ from: "B", type: "FS", lagDays: 0 }] }),
  ];
  const withLoose: TaskInput[] = [...tight, task("C", 2, { predecessors: [{ from: "A", type: "SF", lagDays: 0 }] })];

  const a1 = schedule(base(tight)).tasks.get("A")!;
  const a2 = schedule(base(withLoose)).tasks.get("A")!;
  assert.equal(
    a2.totalFloat,
    a1.totalFloat,
    "a second, looser SF successor changed A's float — the tighter bound is not winning",
  );
  assert.equal(a2.lateStart, a1.lateStart, "and its late start moved for the same reason");
});

/* ── none of something ────────────────────────────────────────────────────── */

/**
 * ⛔⛔ **THE DEFAULT CALENDAR HAD NEVER BEEN REACHED.** `schedule()` falls back
 * to `DEFAULT_CALENDAR` when the input names no calendars, and inverting that
 * condition — so an empty list is used AS the calendar list — left the suite
 * green. Every test in this tree passes `[DEFAULT_CALENDAR]` explicitly, so the
 * fallback beside them was decoration.
 */
test("⛔⛔ NO CALENDARS AT ALL — the shipped default is used, and weekends still hold", () => {
  const r = schedule({
    tasks: [task("A", 5)],
    calendars: [],
    projectCalendarId: "cal_missing",
    projectStart: "2026-03-02",
  });
  assert.equal(r.tasks.get("A")!.start, "2026-03-02");
  // ⚠ Friday, not Saturday — which is the proof that a real working calendar was
  // used rather than an empty one that would count every day.
  assert.equal(r.tasks.get("A")!.finish, "2026-03-06", "the default calendar's weekend was not applied");
});

/**
 * ⛔⛔ **AN EMPTY PROGRAMME.** `projectFinish` falls back to the project start
 * when there are no leaf finishes to take a maximum of, and inverting that left
 * the suite green — because `Math.max()` of nothing is `-Infinity`, and nothing
 * ever asked.
 */
test("⛔⛔ NO TASKS AT ALL — the project finishes where it starts, not at -Infinity", () => {
  const r = schedule(base([]));
  assert.equal(r.projectFinish, "2026-03-02", "an empty programme did not fall back to the project start");
  assert.equal(r.tasks.size, 0);
});

/* ── constraints, and a branch that could be made ALWAYS TRUE ─────────────── */

/**
 * ⛔⛔ **THIS BRANCH COULD BE TURNED INTO A TAUTOLOGY AND NOTHING NOTICED.**
 * The backward pass narrows a row's late finish for START-type late constraints:
 *
 *     if (t.constraint === "startNoLaterThan" || t.constraint === "mustStartOn")
 *
 * Replacing both `===` with `!==` makes that condition true for EVERY row that
 * carries a constraint date — a row can never be neither — so the bound is
 * applied to constraints it has nothing to do with. **The whole suite stayed
 * green**, which means no test had a dated constraint of any OTHER kind whose
 * float that bound would move.
 *
 * ⚠ The fixture below is the one that notices: a `startNoEarlierThan` date that
 * is ALREADY SATISFIED and therefore should change nothing. Under the mutation
 * it pulls the late finish back to where the row would have finished had it
 * started on that date, and the row reports NEGATIVE float it has not got.
 */
test("⛔⛔ A SATISFIED startNoEarlierThan CHANGES NOTHING — it is not a late constraint", () => {
  //  P(5) 03-02..03-06 → A(5) 03-09..03-13 → B(5) 03-16..03-20
  //  A also carries "start no earlier than 03-02", which it already does.
  const r = schedule(
    base([
      task("P", 5),
      task("A", 5, {
        predecessors: [{ from: "P", type: "FS", lagDays: 0 }],
        constraint: "startNoEarlierThan",
        constraintDate: "2026-03-02",
      }),
      task("B", 5, { predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }),
    ]),
  );
  const a = r.tasks.get("A")!;
  assert.equal(a.start, "2026-03-09", "the constraint is satisfied and must not move the early dates");
  // ⚠ The assertion: an EARLY constraint must not narrow the LATE finish.
  assert.equal(
    a.totalFloat,
    0,
    "an early-type constraint was treated as a late one — the row reports float it has not got",
  );
});

/* ── progress arithmetic at its boundary ──────────────────────────────────── */

/**
 * ⛔⛔ **`total <= 0` COULD BECOME `total < 0` AND NOTHING NOTICED.** That guard
 * exists so a row whose elapsed and remaining are BOTH zero returns a percentage
 * instead of dividing by it. Loosening it leaves `(0 / 0) * 100` — **`NaN`, on a
 * percent-complete a person reads.**
 *
 * ⚠ The state it needs is ordinary and not exotic: work that started on the data
 * date and is already finished, so nothing has elapsed and nothing remains.
 */
test("⛔⛔ NOTHING ELAPSED AND NOTHING REMAINING — the percentage is 100, never NaN", () => {
  /**
   * ⚠⚠ **NO `actualFinish`, and that is what makes this fixture reach the
   * guard.** The first version of this test set one, which makes the row
   * COMPLETE — and `leafPercent` returns 100 on its first line for a complete
   * row, so the arithmetic below was never entered. **The test passed under the
   * mutation as happily as without it**, which is the shape this file exists to
   * catch, written into this file by me.
   *
   * ⚠ The state that does reach it is ordinary: work started on the data date
   * with nothing left to do, not yet marked finished.
   */
  const r = schedule(
    base([task("A", 5, { actualStart: "2026-03-02", remainingDurationDays: 0 })], {
      dataDate: "2026-03-02",
    }),
  );
  // ⚠ `percentCompleteDuration` on the RESULT — `percentComplete` is the
  // engine's internal `Working` field and reads `undefined` from out here. The
  // first version of this test asserted the internal name and failed for that
  // reason rather than for the defect's.
  const pct = r.tasks.get("A")!.percentCompleteDuration;
  assert.ok(Number.isFinite(pct), `percentComplete came back ${pct}`);
  assert.equal(pct, 100, "complete work on the data date must read 100");
});

/* ── one of something, versus several, in the PROSE ───────────────────────── */

/**
 * ⛔⛔ **THE PRONOUN SWAP SURVIVED THE SUITE.** The hour-precision warning picks
 * between *"calendar X defines … it has"* and *"calendars X, Y define … they
 * have"*, and inverting that choice — so one calendar reads "they have" and two
 * read "it has" — left everything green. The existing test matches
 * `/Hour precision is on/` and `/cal_default/` and never reads the sentence.
 *
 * ⚠ Same class as the Settings panel's *"Output, Advanced are not groups"*,
 * found by driving the same day: **a string that is grammatical to a matcher
 * and wrong to a reader.** Here it is cheap to pin, because the engine's
 * warnings are data rather than pixels.
 */
const noShiftCalendar = (id: string) => ({ ...DEFAULT_CALENDAR, id });

test("⛔⛔ ONE bare calendar reads as ONE — 'calendar … defines … it has'", () => {
  const r = schedule(base([task("A", 2)], { hourPrecision: true }));
  const w = r.warnings[0] ?? "";
  assert.match(w, /calendar "[^"]+" defines/, "the singular did not use 'calendar … defines'");
  assert.match(w, /so it has no working day/, "one calendar was described as 'they'");
  assert.doesNotMatch(w, /they have/);
});

test("⛔⛔ TWO bare calendars read as MANY — 'calendars … define … they have'", () => {
  const r = schedule(
    base([task("A", 2)], {
      hourPrecision: true,
      calendars: [noShiftCalendar("cal_one"), noShiftCalendar("cal_two")],
      projectCalendarId: "cal_one",
    }),
  );
  const w = r.warnings[0] ?? "";
  assert.match(w, /calendars .* define/, "the plural did not use 'calendars … define'");
  assert.match(w, /so they have no working day/, "two calendars were described as 'it'");
  assert.doesNotMatch(w, /so it has/);
});
