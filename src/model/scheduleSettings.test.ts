/**
 * §4.2's `hourPrecision` — the flag sub-day scheduling goes behind.
 *
 * ⚠ This file exists for ONE reason: the flag is declared and read by nothing,
 * It gained its first READER on 2026-08-24 — `hasSubDayDuration` — but still has
 * no writer and no UI, and a field like that is the thing a future tidy-up
 * deletes. Deleting it is a breaking change to stored data — see the test.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { ScheduleSettingsSchema, hasSubDayDuration, hoursPerDayOf } from "./scheduleSettings";
import { WorkingCalendar } from "../engine/calendar/calendar";
import { toDayIndex } from "./dates";

test("⚠⚠ §4.2's `hourPrecision` has no WRITER — and must not be tidied away", () => {
  /**
   * ⚠ It has ONE reader since 2026-08-24 — `hasSubDayDuration`, which decides
   * whether §4.9's panel says a sub-day duration was planned as a whole day —
   * but still **no writer and no UI**, and it is the gate `plan.md` §7.9 item 4
   * goes behind. ⚠ This comment said "no reader" until that landed; **one fact
   * in two places, and this is the copy that rots.**
   *
   * ⚠⚠ **The trap this test exists for is DELETION.** `ScheduleSettingsSchema`
   * is `.strict()` and this field has a `.default(false)`, so every sheet ever
   * saved carries the key. Removing the field as dead weight makes those
   * documents FAIL TO PARSE — a breaking change to stored data dressed as a
   * cleanup. The assertion below fails the moment it is removed.
   *
   * ⚠ It also pins the default. When item 4 lands, sub-day scheduling must stay
   * OFF for existing programmes: a stored sheet that silently re-planned at hour
   * precision would be the worst possible way to ship it.
   */
  const parsed = ScheduleSettingsSchema.parse({});
  assert.equal(parsed.hourPrecision, false, "§4.2 says off by default");

  // ⚠ The deletion guard: a stored sheet carrying the key must still parse.
  assert.doesNotThrow(
    () => ScheduleSettingsSchema.parse({ hourPrecision: false }),
    "hourPrecision was removed from a .strict() schema — every stored sheet carries this key",
  );
});

test("⚠⚠ hasSubDayDuration keys off the AUTHORED duration — not the remainder, not the span", () => {
  /**
   * The predicate behind §4.9's *"planned as a whole day"* note. It exists
   * because a sub-day duration is accepted, echoed as `0.5d remaining`, and then
   * ignored by the schedule — so the panel has to say which of the two the plan
   * actually used.
   *
   * ⚠⚠ The two tempting keys are both WRONG, and this test is mostly here to
   * stop someone "simplifying" to them:
   *   · `remainingDays < 1` — true of a TWO-DAY task three-quarters done, where
   *     the half day is real and the note would be a lie.
   *   · `start === finish` — true of a ONE-DAY task half done, whose day
   *     genuinely is whole, so the note would be noise.
   */
  const off = { hourPrecision: false };

  assert.equal(hasSubDayDuration(off, "4h"), true, "4h is half a day");
  assert.equal(hasSubDayDuration(off, "2h"), true);
  assert.equal(hasSubDayDuration(off, "0.5d"), true);
  // ⚠ ELAPSED counts too — a 0.5ed is half a day and is ignored the same way.
  assert.equal(hasSubDayDuration(off, "0.5ed"), true, "elapsed sub-day is still sub-day");

  assert.equal(hasSubDayDuration(off, "1d"), false, "a whole day is not sub-day");
  assert.equal(hasSubDayDuration(off, "12h"), false, "1.5 days is not sub-day");
  assert.equal(hasSubDayDuration(off, "2d"), false);

  // ⚠ A blank or half-typed cell is not a finding — the grid already complains.
  assert.equal(hasSubDayDuration(off, ""), false);
  assert.equal(hasSubDayDuration(off, undefined), false);
  assert.equal(hasSubDayDuration(off, "5x"), false, "nonsense must not assert anything");

  // ⚠⚠ With hour precision ON the note must vanish: the schedule then HONOURS
  // the fraction, so saying "planned as a whole day" would be false.
  assert.equal(hasSubDayDuration({ hourPrecision: true }, "4h"), false);

  // ⚠ And the CALENDAR decides what an hour is worth: on a ten-hour day, 4h is
  // 0.4 of a day and still sub-day, while 10h is exactly one and is not.
  const tenHour = {
    hourPrecision: false,
    projectCalendar: { id: "c", name: "Ten", workdays: ["monday"], hoursPerDay: 10 },
  } as Parameters<typeof hasSubDayDuration>[0];
  assert.equal(hasSubDayDuration(tenHour, "4h"), true);
  assert.equal(hasSubDayDuration(tenHour, "10h"), false, "10h on a ten-hour day is a whole day");
  assert.equal(hasSubDayDuration(off, "10h"), false, "10h on an eight-hour day is over a day");
});

test("⚠⚠ ONE answer to 'how long is a working day' — the stored side and the engine agree", () => {
  /**
   * ⚠⚠ **They did not, and this is the defect that test exists for.** Shift
   * windows made `hoursPerDay` DERIVED — `WorkingCalendar` computes it from the
   * shifts and refuses a stored value that disagrees. But `hoursPerDayOf` reads
   * the STORED calendar, which no longer carries one, so it fell through to the
   * 8-hour default and never looked at the shifts at all.
   *
   * On a ten-hour shift pattern that gave TWO answers to one question: 8 here
   * and 10 in the engine, so `40h` was stored as 5 days and then worked at ten
   * hours a day — **fifty hours of work for a row the user called forty.**
   *
   * ⚠ It is the same defect §7.9 item 2 closed in August (*"`40h` ignored the
   * calendar's hours"*), re-opened through a different door: the reader was
   * wired, and then the writer was taken away from underneath it.
   *
   * ⚠⚠ **The guard against it is not a comparison, it is that there is only one
   * computation.** This test asserts the two agree; the fix is that they share
   * the arithmetic rather than each doing their own.
   */
  const window = (from: string, to: string) => ({ start: from, end: to });
  const cases = [
    { name: "eight hours with a lunch break", shifts: [window("08:00", "12:00"), window("13:00", "17:00")], hours: 8 },
    { name: "a ten-hour day", shifts: [window("07:00", "12:00"), window("13:00", "18:00")], hours: 10 },
    { name: "a six-hour day", shifts: [window("09:00", "15:00")], hours: 6 },
    { name: "a wrapping night shift", shifts: [window("22:00", "06:00")], hours: 8 },
  ];

  for (const c of cases) {
    const calendar = {
      id: "cal_project",
      name: "Project calendar",
      workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"] as never,
      shifts: c.shifts,
    };
    const stored = hoursPerDayOf({ projectCalendar: calendar as never });
    const engine = new WorkingCalendar(
      calendar as never,
      toDayIndex("2026-01-01"),
      toDayIndex("2026-06-01"),
    ).hoursPerDay;

    // ⚠ The instrument: the fixture must actually be the day it claims, or the
    // two could agree on a wrong number and this would pass saying nothing.
    assert.equal(engine, c.hours, `${c.name}: the fixture is not ${c.hours}h`);
    assert.equal(
      stored,
      engine,
      `${c.name}: the stored calendar says ${stored}h a day and the engine works ${engine}h. ` +
        "A duration typed as hours converts against the first and is scheduled against the second.",
    );
  }

  // ⚠ A calendar with NO shifts keeps the old behaviour exactly: its own stated
  // hours, or 8. Deriving must not have moved the day-grained answer.
  assert.equal(hoursPerDayOf({ projectCalendar: null }), 8, "no calendar is still 8h");
  assert.equal(
    hoursPerDayOf({ projectCalendar: { id: "c", name: "n", workdays: [] as never } as never }),
    8,
    "a calendar stating nothing is still 8h",
  );
  assert.equal(
    hoursPerDayOf({ projectCalendar: { id: "c", name: "n", workdays: [] as never, hoursPerDay: 10 } as never }),
    10,
    "a day-grained calendar's own hoursPerDay stopped being read",
  );
});
