/**
 * `toDayIndex` remembers the dates it has read (0.6.6 performance pass) — `fromDayIndex`'s memo, the
 * other way — and still refuses every date that is not one, every time.
 *
 * The load chart, levelling and `nonWorkingDaysOf` read the same few thousand date strings over and
 * over (every summary lists each non-working day in its span), and levelling reads them all again
 * after every move. ⚠ Counted (calls to `Date.UTC`, which every fresh parse makes), never timed —
 * `largeSchedulePerf.test.ts`'s way with `fromDayIndex`. Proved red by breaking the source
 * (`tools/mutation-control.mjs`; the cases are in the handback).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { fromDayIndex, toDayIndex } from "./dates";

/** Run `fn` counting `Date.UTC` calls. */
function countingUtc(fn: () => void): number {
  const real = Date.UTC;
  let n = 0;
  Date.UTC = ((...args: Parameters<typeof Date.UTC>) => {
    n++;
    return real(...args);
  }) as typeof Date.UTC;
  try {
    fn();
  } finally {
    Date.UTC = real;
  }
  return n;
}

test("⚠⚠ a date read once is not parsed again", () => {
  const days = Array.from({ length: 1500 }, (_, i) => fromDayIndex(19_000 + i));
  const first = countingUtc(() => days.forEach((d) => toDayIndex(d)));
  const again = countingUtc(() => {
    for (let k = 0; k < 3; k++) days.forEach((d) => toDayIndex(d));
  });
  assert.ok(first > 0, "the probe cannot see a parse");
  assert.equal(again, 0, `reading the same ${days.length} dates three more times parsed ${again} of them again`);
  // The remembered answer is the formula's.
  days.forEach((d, i) => assert.equal(toDayIndex(d), 19_000 + i));
});

test("⚠⚠ a string that is not a date is refused every time — never remembered", () => {
  toDayIndex("2026-02-28");
  for (let k = 0; k < 3; k++) {
    assert.throws(() => toDayIndex("2026-02-31"), /Invalid calendar date/);
    assert.throws(() => toDayIndex("2026-13-01"), /Invalid/);
    assert.throws(() => toDayIndex("26-02-28"), /Not a YYYY-MM-DD date/);
    assert.throws(() => toDayIndex(""), /Not a YYYY-MM-DD date/);
  }
  assert.equal(toDayIndex("2026-02-28"), toDayIndex("2026-03-01") - 1);
  assert.equal(toDayIndex(fromDayIndex(-1)), -1, "before 1970 is a date like any other");
});
