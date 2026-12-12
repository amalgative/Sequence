/**
 * §4.1's project calendar, end to end.
 *
 * ⚠⚠ **The engine implemented calendars from the beginning and NOTHING COULD
 * SUPPLY ONE.** `scheduleSheet(sheet, calendars?)` took the argument and all
 * seven of its callers passed nothing, so `projectCalendarId` was always the
 * built-in Monday-to-Friday and every programme in the product ran five-day
 * weeks with no exceptions. Found 2026-08-20 by a menu audit.
 *
 * ⚠ So these assertions are about DATES MOVING, not about a field storing a
 * value. A test that checked `sheet.schedule.projectCalendar` would have passed
 * on the day the calendar reached nothing at all — which is precisely the state
 * this whole area was in.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { scheduleSheet, calendarsFor } from "../engine/bridge";
import { DEFAULT_CALENDAR } from "../engine/calendar/calendar";

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
}
const finish = () => useSheetStore.getState().derived?.projectFinish ?? null;
const calendar = () => useSheetStore.getState().sheet.schedule.projectCalendar;

test("a programme with no calendar of its own uses the built-in Monday–Friday", () => {
  reset();
  assert.equal(calendar(), null);
  assert.deepEqual(calendarsFor(useSheetStore.getState().sheet), [DEFAULT_CALENDAR]);
});

test("⚠⚠ a SIX-DAY week finishes the programme EARLIER — the calendar reaches the engine", async () => {
  // The assertion that could not have passed before: same logic, same
  // durations, more working days, so the walk ends sooner. If this only checked
  // that the field was stored it would pass with the engine still on Mon–Fri.
  reset();
  const before = finish();
  assert.ok(before, "the fixture must schedule, or this guard proves nothing");
  const r = await conductor.dispatch("schedule.setCalendar", {
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
    name: "6-day site",
  });
  assert.equal(r.ok, true);
  assert.ok(finish()! < before!, `finish stayed at ${finish()} on a six-day week (was ${before})`);
});

test("⚠ a FOUR-day week finishes LATER, so the direction is not an accident", async () => {
  reset();
  const before = finish();
  await conductor.dispatch("schedule.setCalendar", {
    workdays: ["monday", "tuesday", "wednesday", "thursday"],
  });
  assert.ok(finish()! > before!, `finish stayed at ${finish()} on a four-day week (was ${before})`);
});

test("⚠⚠ a SHUTDOWN pushes the finish out — exceptions reach the engine too", async () => {
  // §4.1's exceptions are the half that makes a calendar worth having: the
  // weekday pattern is the easy part, and a Christmas shutdown is what actually
  // moves a programme.
  reset();
  const plain = finish();
  const start = useSheetStore.getState().sheet.schedule.dataDate ?? "2026-01-05";
  // Ten working days off, immediately after the start.
  const off = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(`${start}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return { date: d.toISOString().slice(0, 10), working: false };
  });
  const r = await conductor.dispatch("schedule.setCalendar", {
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    exceptions: off,
  });
  assert.equal(r.ok, true);
  assert.ok(finish()! > plain!, `a fortnight of shutdown did not move the finish from ${plain}`);
});

test("⚠⚠ an exception can ADD a working day — §4.1 runs both ways", async () => {
  // The direction every other tool forgets. A Saturday pour is a working day
  // inside a non-working weekend, and a calendar that can only take days away
  // cannot express it.
  reset();
  const plain = finish();
  const saturdays = ["2026-01-10", "2026-01-17", "2026-01-24", "2026-01-31", "2026-02-07"].map(
    (date) => ({ date, working: true }),
  );
  await conductor.dispatch("schedule.setCalendar", {
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    exceptions: saturdays,
  });
  /**
   * ⚠ STRICTLY earlier, and it had to be corrected to that. Written as `<=` this
   * passed while the exceptions were being DROPPED on the way through — a break
   * that removed them entirely left it green, because "no change" satisfies
   * "not later". On this fixture five working Saturdays move the finish from
   * 2026-02-03 to 2026-01-30, so the strict form is available and the loose one
   * was a guard that could not fail.
   */
  assert.ok(
    finish()! < plain!,
    `adding five working Saturdays did not pull the finish in: ${plain} → ${finish()}`,
  );
});

test("⚠ null restores the built-in, and the dates come back with it", async () => {
  reset();
  const original = finish();
  await conductor.dispatch("schedule.setCalendar", {
    workdays: ["monday", "tuesday", "wednesday"],
  });
  assert.notEqual(finish(), original);
  const r = await conductor.dispatch("schedule.setCalendar", { workdays: null });
  assert.equal(r.ok, true);
  assert.equal(calendar(), null);
  assert.equal(finish(), original, "clearing the calendar did not restore the original dates");
});

test("⚠⚠ a calendar with NO working day is refused, not stored", async () => {
  // Every duration is a walk over working days — "the nth working day from
  // here" — so a calendar with none searches forward for a day that never
  // comes. Refusing at the edge is the difference between a message and a hang.
  reset();
  const r = await conductor.dispatch("schedule.setCalendar", { workdays: [] });
  assert.equal(r.ok, false);
  assert.equal(calendar(), null, "an unworkable calendar was stored");
});

test("⚠ an explicit `calendars` argument still overrides the sheet's own", () => {
  // `scheduleSheet`'s parameter is kept: a scenario or a test comparing two
  // calendars needs to say which, and removing it to 'simplify' would take that
  // away. The sheet is consulted only when the caller does not.
  reset();
  const sheet = { ...useSheetStore.getState().sheet };
  sheet.schedule = { ...sheet.schedule, projectCalendar: { id: "c", name: "4-day", workdays: ["monday", "tuesday", "wednesday", "thursday"] } };
  const own = scheduleSheet(sheet)!;
  const forced = scheduleSheet(sheet, [DEFAULT_CALENDAR])!;
  assert.notEqual(own.projectFinish, forced.projectFinish, "the explicit argument was ignored");
});

test("⚠ the result reports the FINISH, not just the calendar it stored", async () => {
  // Invariant 8. A calendar change re-plans the programme, and the finish is
  // the number somebody actually wanted to know.
  reset();
  const r = await conductor.dispatch("schedule.setCalendar", {
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
  });
  assert.equal(r.ok, true);
  const value = r.ok === true ? (r.result as { projectFinish: string | null }) : null;
  assert.ok(value?.projectFinish, "no finish date reported");
});

// ---------------------------------------------------------------------------
// SWEEP TWENTY-THREE — §4.1's shifts-versus-hoursPerDay rule, eight survivors.
//
// ⚠⚠ **The rule is "one fact, one answer": with shifts present the working day's
// length is DERIVED from them, so a stored `hoursPerDay` saying otherwise is the
// disagreement this codebase has already been bitten by twice.** The guard, the
// comparison and the two conditional spreads that carry it out were ALL alive —
// eight mutants across four lines, and every one of them either accepts a
// contradiction or drops a value the caller supplied.
//
// ⚠ A guard over TWO identities needs a fixture per combination: shifts alone,
// hours alone, both agreeing, both disagreeing. Any one of them on its own leaves
// at least three of the eight untouched.
// ---------------------------------------------------------------------------

const SHIFTS = [
  { start: "08:00", end: "12:00" },
  { start: "13:00", end: "17:00" },
]; // eight hours

test("⛔⛔ SHIFTS ALONE are stored, and no hoursPerDay is invented beside them", async () => {
  reset();
  const r = await conductor.dispatch("schedule.setCalendar", {
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    shifts: SHIFTS,
  });
  assert.equal(r.ok, true, `shifts alone were refused: ${String(r.ok === false && r.error)}`);

  const cal = calendar()!;
  assert.deepEqual(cal.shifts, SHIFTS, "the shifts were not stored");
  // ⚠⚠ The half that matters: with shifts, the length is DERIVED. Storing it too
  // recreates the two-answers-for-one-fact bug the guard above refuses.
  assert.equal(cal.hoursPerDay, undefined, "hoursPerDay was stored beside shifts that already imply it");
});

test("⛔⛔ hoursPerDay ALONE is stored — the other side of the same spread", async () => {
  reset();
  const r = await conductor.dispatch("schedule.setCalendar", {
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    hoursPerDay: 7.5,
  });
  assert.equal(r.ok, true, `hoursPerDay alone was refused: ${String(r.ok === false && r.error)}`);

  const cal = calendar()!;
  assert.equal(cal.hoursPerDay, 7.5, "hoursPerDay was dropped when given on its own");
  assert.equal(cal.shifts, undefined, "shifts were invented");
});

test("⛔⛔ shifts WITH a matching hoursPerDay is accepted, and still stores only the shifts", async () => {
  // ⚠ The agreeing case is what separates `derived !== hoursPerDay` from `===`:
  // inverted, the only combination that is CORRECT is the one that throws.
  reset();
  const r = await conductor.dispatch("schedule.setCalendar", {
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    shifts: SHIFTS,
    hoursPerDay: 8,
  });
  assert.equal(r.ok, true, `a matching pair was refused: ${String(r.ok === false && r.error)}`);

  const cal = calendar()!;
  assert.deepEqual(cal.shifts, SHIFTS);
  assert.equal(cal.hoursPerDay, undefined, "an agreeing hoursPerDay was stored beside the shifts anyway");
});

test("⛔⛔ shifts CONTRADICTING hoursPerDay is REFUSED, and the message names both", async () => {
  // §4.1's reason, written above the guard: one fact with two answers, and
  // `hoursPerDayOf` read the stored number while the engine derived its own.
  reset();
  const before = calendar();
  const r = await conductor.dispatch("schedule.setCalendar", {
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    shifts: SHIFTS,
    hoursPerDay: 6,
  });
  assert.equal(r.ok, false, "shifts working 8 hours were accepted alongside hoursPerDay 6");
  const msg = String(r.ok === false && r.error);
  assert.match(msg, /8/, "the refusal does not say what the shifts actually work");
  assert.match(msg, /6/, "the refusal does not name the number it was given");
  assert.deepEqual(calendar(), before, "a refused calendar was written anyway");
});
