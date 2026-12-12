/**
 * §4.2's sub-day seam — step one of `plan.md` §7.9 item 4.
 *
 * ⚠⚠ **`Instant` IS NOT USED BY ANY PRODUCTION CODE YET, and that is deliberate.**
 * It landed alone so that **the rest of the suite staying green is the proof it
 * changed nothing.** Sub-day scheduling goes behind `schedule.hourPrecision`,
 * which is `false` everywhere and guarded by `scheduleSettings.test.ts`.
 *
 * ⚠ These tests therefore assert the SEAM, not a feature. What they are really
 * defending is the property that makes the remaining 27-file change safe: an
 * `Instant` cannot be mistaken for a `DayIndex`.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MINUTES_PER_DAY,
  addMinutes,
  compareInstants,
  fromMinuteOfDay,
  toMinuteOfDay,
  dayOf,
  fromDayIndex,
  instant,
  minuteOf,
  minutesBetween,
  parseInstant,
  startOfDay,
  toDayIndex,
  toInstantStr,
} from "./dates";

test("⚠⚠ an Instant is a STRUCT, so it cannot be passed where a DayIndex is expected", () => {
  /**
   * ⚠⚠ **This is the whole reason for the design, and it is a compile-time
   * property, so the assertion below is only its shadow.** `DayIndex` is a bare
   * `number`. Had `Instant` been a branded number — `number & { __instant }` —
   * it would be ASSIGNABLE to `number`, and handing one to any of the ~27 files
   * that take a `DayIndex` would compile silently and schedule against a minute
   * count as though it were a day.
   *
   * `plan.md` §7.9: *"a float changes 27 files' arithmetic with NO compiler
   * error — the failure is a subtly wrong schedule, not a broken build."*
   *
   * ⚠ What a runtime test CAN check is that the two are not interchangeable by
   * accident: an Instant is an object, a DayIndex is a number.
   */
  const at = instant(19_000, 9 * 60 + 30);
  assert.equal(typeof at, "object");
  assert.equal(typeof dayOf(at), "number");
  assert.notEqual(typeof at, typeof dayOf(at));
});

test("minutes normalise, so one moment has exactly ONE representation", () => {
  // Two Instants for the same moment must compare equal field by field, or
  // every comparison in the engine becomes representation-dependent.
  assert.deepEqual(instant(1, MINUTES_PER_DAY + 60), instant(2, 60));
  assert.deepEqual(instant(3, 0), startOfDay(3));
  assert.equal(compareInstants(instant(1, MINUTES_PER_DAY + 60), instant(2, 60)), 0);
});

test("⚠ negative minutes floor into the PREVIOUS day, they do not truncate", () => {
  // `Math.trunc` would give { day: 0, minute: -30 }, which is not a moment.
  // Negative days are legal here for the same reason they are for DayIndex.
  const before = instant(0, -30);
  assert.deepEqual(before, { day: -1, minute: MINUTES_PER_DAY - 30 });
  assert.equal(minuteOf(before), 1410);
  assert.deepEqual(instant(0, -MINUTES_PER_DAY), { day: -1, minute: 0 });
});

test("the conversion boundary round-trips, and dayOf LOSES the time deliberately", () => {
  const day = toDayIndex("2026-03-03");
  assert.equal(dayOf(startOfDay(day)), day);
  assert.equal(fromDayIndex(dayOf(instant(day, 17 * 60))), "2026-03-03");
  // ⚠ The loss is the point: every caller of `dayOf` is a place that has decided
  // the time does not matter. While hourPrecision is false that is every caller.
  assert.equal(dayOf(instant(day, 0)), dayOf(instant(day, 1439)));
});

test("arithmetic is integer arithmetic with a carry — no Date, no DST", () => {
  const nine = instant(19_000, 9 * 60);
  assert.deepEqual(addMinutes(nine, 90), instant(19_000, 10 * 60 + 30));
  assert.deepEqual(addMinutes(nine, -10 * 60), instant(18_999, 23 * 60));
  assert.equal(minutesBetween(nine, addMinutes(nine, 3 * MINUTES_PER_DAY)), 3 * MINUTES_PER_DAY);
  assert.equal(minutesBetween(addMinutes(nine, 60), nine), -60, "backwards is negative");
});

test("⚠ `YYYY-MM-DDTHH:MM` — no seconds, no zone, and a bare date means midnight", () => {
  assert.equal(toInstantStr(instant(toDayIndex("2026-03-03"), 9 * 60 + 5)), "2026-03-03T09:05");
  assert.equal(toInstantStr(startOfDay(toDayIndex("2026-03-03"))), "2026-03-03T00:00");

  // ⚠⚠ A bare DateStr parses to midnight. That compatibility is what lets item 4
  // land incrementally instead of as one migration of every stored programme.
  assert.deepEqual(parseInstant("2026-03-03"), startOfDay(toDayIndex("2026-03-03")));
  assert.deepEqual(parseInstant("2026-03-03T09:05"), instant(toDayIndex("2026-03-03"), 545));

  // Round-trip through the string form.
  const at = instant(toDayIndex("2026-12-31"), 23 * 60 + 59);
  assert.deepEqual(parseInstant(toInstantStr(at)), at);
});

test("⚠ a bad time of day is REFUSED, not rolled forward", () => {
  // `Date` would happily accept 25:00 and roll it into the next day. This file's
  // header refuses that class of silence, and so does `toDayIndex` one level up.
  assert.throws(() => parseInstant("2026-03-03T25:00"), /Not a time of day/);
  assert.throws(() => parseInstant("2026-03-03T09:60"), /Not a time of day/);
  assert.throws(() => parseInstant("2026-02-31"), /Invalid calendar date/);
  assert.throws(() => instant(1.5), /whole number/);
  assert.throws(() => instant(1, 0.5), /whole number/);
});

test("⚠⚠ nothing here reads the clock — invariant 1, one level down", () => {
  // `plan.md` invariant 1: the data date is an INPUT, never `Date.now()`.
  // A seam that reached for the clock would breach it in the one file whose
  // header promises it does not.
  const source = readFileSync(new URL("./dates.ts", import.meta.url), "utf8");
  const code = source.replace(/\/\*\*[\s\S]*?\*\//g, "").replace(/\/\/.*/g, "");
  assert.doesNotMatch(code, /Date\.now\(\)/, "dates.ts reads the clock");
  assert.doesNotMatch(code, /new Date\(\)/, "dates.ts reads the clock");
});

test("⚠ HH:MM is the time-of-day boundary, and it round-trips", () => {
  /**
   * §4.1's shift windows are STORED as `HH:MM` and COMPUTED in minutes, so
   * exactly one function may cross between them — the time-of-day half of
   * `toDayIndex`/`fromDayIndex`.
   *
   * ⚠ `24:00` is refused. A day ends at `23:59`; midnight is `00:00` of the
   * next day, which `instant()`'s carry already expresses. Accepting both
   * spellings would give one moment two representations, which is the property
   * the normalisation above exists to prevent.
   */
  for (const [text, minute] of [
    ["00:00", 0],
    ["08:00", 480],
    ["12:30", 750],
    ["23:59", MINUTES_PER_DAY - 1],
  ] as const) {
    assert.equal(toMinuteOfDay(text), minute, `${text} did not read as ${minute}`);
    assert.equal(fromMinuteOfDay(minute), text, `${minute} did not write as ${text}`);
  }

  for (const bad of ["24:00", "08:60", "8:00", "0800", "08:00:00", "", "-01:00"]) {
    assert.throws(() => toMinuteOfDay(bad), `${JSON.stringify(bad)} was accepted as a time`);
  }

  // ⚠ The inverse refuses what it could never have produced.
  for (const bad of [-1, MINUTES_PER_DAY, 1.5]) {
    assert.throws(() => fromMinuteOfDay(bad), `${bad} was formatted as a time`);
  }
});

test("⚠ parseInstant and toMinuteOfDay share ONE definition of a time of day", () => {
  /**
   * ⚠⚠ **They did not.** `parseInstant` carried its own `hours > 23 || minutes
   * > 59` check, so the rule was written twice and the two copies could drift
   * about `24:00` — this repo's most common defect shape, in the one file whose
   * whole job is being the boundary.
   *
   * The check that matters is not that they agree today but that there is only
   * one place for them to disagree from: the SOURCE carries the rule once.
   */
  // ⚠⚠ Comments stripped FIRST. A guard that counts its own explanatory prose
  // is this repo's most-repeated instrument failure — and a doc comment quoting
  // the rule is exactly what a future reader would write next to it.
  const src = readFileSync(new URL("./dates.ts", import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
  const copies = src.split("hours > 23 || minutes > 59").length - 1;
  assert.equal(copies, 1, "the time-of-day rule is stated more than once in dates.ts");

  // And they really do agree at the boundary they would have drifted on.
  assert.throws(() => parseInstant("2026-01-05T24:00"));
  assert.equal(parseInstant("2026-01-05T23:59").minute, toMinuteOfDay("23:59"));
});
