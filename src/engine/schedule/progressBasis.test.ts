/**
 * §4.7 — which of two stated numbers wins, and §18.2.1's Scheduling ▸ Progress
 * row that makes it a choice.
 *
 * ⚠⚠ **REMAINING HAS ALWAYS WON AND NOTHING ON SCREEN SAID SO.** `remainingOf`
 * tested `remainingDurationDays` before `percentCompleteDuration` and
 * `leafPercent` mirrored it, so a firm that progresses by percentage and lets
 * remaining fall out of it had the opposite convention applied silently. The
 * default here is that behaviour exactly: **no stored programme re-plans
 * because this field was added underneath it**, which is the rule
 * `projectCalendar`'s `null` is held to.
 *
 * ⚠⚠ **THE FIXTURE STATES BOTH, AND THEY DISAGREE ON PURPOSE.** A 10-day task
 * with `remainingDurationDays: 8` and `percentCompleteDuration: 60` says "2 days
 * done" one way and "6 days done" the other. A fixture where the two agreed
 * would let a reader that ignored the setting pass every assertion below —
 * `quality.test.ts` records that shape as how check 4's six lines survived.
 *
 * ⚠ **Both readers are asserted, not one.** A forecast built from `remainingOf`
 * and a percentage reported by `leafPercent` under different conventions is the
 * cell that answers back with a different number than was typed into it, which
 * `leafPercent`'s own docblock calls the worse bug of the two.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import type { ScheduleInput, TaskInput } from "./types";
import { DEFAULT_CALENDAR } from "../calendar/calendar";

/** The built-in Monday-to-Friday, as every other engine test uses it. */
const CAL = { calendars: [DEFAULT_CALENDAR], projectCalendarId: DEFAULT_CALENDAR.id };

const TASK: TaskInput = {
  id: "a",
  durationDays: 10,
  remainingDurationDays: 8,
  percentCompleteDuration: 60,
};

function run(basis?: "remainingDuration" | "percentComplete") {
  const input: ScheduleInput = {
    ...CAL,
    tasks: [TASK],
    projectStart: "2026-01-05",
    ...(basis ? { progressBasis: basis } : {}),
  };
  const r = schedule(input);
  const t = r.tasks.get("a");
  assert.ok(t, "the fixture did not schedule");
  return t;
}

test("⚠ the fixture's two statements really do disagree, or nothing below proves anything", () => {
  // 8 days remaining of 10 is 20% done; a stated 60% is 4 days remaining. If
  // these ever coincide this file becomes a green light rather than a guard.
  assert.notEqual(TASK.remainingDurationDays, Math.round(10 * (1 - 60 / 100)));
});

test("the shipped default is remaining duration — the behaviour that shipped", () => {
  const t = run();
  assert.equal(t.percentCompleteDuration, 20, "the stated 60% overruled the remaining duration");
});

test("⚠ an ABSENT progressBasis and an explicit remainingDuration are the same schedule", () => {
  // What stops a stored programme re-planning the day the field was added.
  assert.deepEqual(run(), run("remainingDuration"));
});

test("⚠⚠ on percentComplete the STATED percentage wins, in both readers", () => {
  const t = run("percentComplete");
  // `leafPercent` — the number reported back.
  assert.equal(t.percentCompleteDuration, 60, "the percentage was not honoured");
  // `remainingOf` — the number the forecast is built from. 40% of 10 days.
  assert.equal(
    t.explanation.progress?.remainingDays,
    4,
    "the remainder is still the stated remaining duration, so the two readers disagree",
  );
});

test("⚠ each basis falls back to the OTHER number when its own is absent", () => {
  const percentOnly = schedule({
    ...CAL,
    tasks: [{ id: "a", durationDays: 10, percentCompleteDuration: 60 }],
    projectStart: "2026-01-05",
  }).tasks.get("a")!;
  assert.equal(percentOnly.percentCompleteDuration, 60, "the default lost a percentage with no rival");

  const remainingOnly = schedule({
    ...CAL,
    tasks: [{ id: "a", durationDays: 10, remainingDurationDays: 8 }],
    projectStart: "2026-01-05",
    progressBasis: "percentComplete",
  }).tasks.get("a")!;
  assert.equal(remainingOnly.percentCompleteDuration, 20, "percentComplete lost a remaining with no rival");
});

test("⛔ an Actual Finish still beats both, whichever basis is set", () => {
  // A closed row has no remainder whatever either column says. That is a fact,
  // not a convention, and the setting must not reach it.
  for (const basis of ["remainingDuration", "percentComplete"] as const) {
    const t = schedule({
      ...CAL,
      tasks: [{ ...TASK, actualStart: "2026-01-05", actualFinish: "2026-01-09" }],
      projectStart: "2026-01-05",
      progressBasis: basis,
    }).tasks.get("a")!;
    assert.equal(t.percentCompleteDuration, 100, `${basis} did not close out a finished row`);
    assert.equal(t.explanation.progress?.remainingDays, 0, `${basis} left a remainder on a finished row`);
  }
});

/**
 * ⚠⚠ **THIS TEST EXISTS BECAUSE A BREAK-TEST DID NOT GO RED.** Removing the
 * basis from `leafPercent` left every assertion above passing — and for a good
 * reason rather than a weak fixture: with no Actual Start, `leafPercent`'s
 * fallback derives the percentage from the remainder, and on `percentComplete`
 * the remainder was itself derived from the percentage, so it round-trips to
 * the same number. **The two readers agreeing by arithmetic is the right
 * outcome and it hides the parameter.**
 *
 * What separates them is the ELAPSED branch, which only runs with an Actual
 * Start and a data date: there `leafPercent` measures time actually spent and
 * gets an answer that is nobody's stated number. That is the branch the
 * original docblock was written about — *"with an Actual Start recorded, a
 * typed 20% came back as 66.7%"* — and it is where the basis has to decide.
 *
 * ⚠ **A control that passes against the unfixed code is not a control**, and
 * this repo's own rule is that the sweep must re-find a known positive first.
 * The positive is below.
 */
test("⚠⚠ with an Actual Start, the basis decides against the ELAPSED calculation", () => {
  const started: TaskInput = {
    id: "a",
    durationDays: 10,
    actualStart: "2026-01-05",
    remainingDurationDays: 8,
    percentCompleteDuration: 60,
  };
  const at = (basis?: "remainingDuration" | "percentComplete") =>
    schedule({
      ...CAL,
      tasks: [started],
      projectStart: "2026-01-05",
      // Five working days after the start, so elapsed is real and not zero.
      dataDate: "2026-01-12",
      ...(basis ? { progressBasis: basis } : {}),
    }).tasks.get("a")!.percentCompleteDuration;

  // Default: the remainder is taken as stated (8 days), elapsed is 5 working
  // days, so the report is 5/13 — neither of the two numbers on the row.
  const elapsed = at();
  assert.ok(elapsed > 0 && elapsed < 60, `the elapsed branch did not run — got ${elapsed}`);
  assert.equal(at("remainingDuration"), elapsed, "an explicit default changed the answer");
  // On `percentComplete` the stated number survives the round trip, which is
  // the whole promise of the setting.
  assert.equal(at("percentComplete"), 60, "the stated percentage was overruled by the elapsed calculation");
});
