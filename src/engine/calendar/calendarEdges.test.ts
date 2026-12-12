/**
 * Calendar boundaries a mutation sweep found unguarded, 2026-08-31.
 *
 * ⚠⚠ **EVERYTHING IN THIS PRODUCT STANDS ON THE CALENDAR**, and six single-line
 * changes to it left the whole suite green. This closes the one with a plainly
 * observable difference; the rest are recorded in `HANDOFF.md` as located and
 * unclaimed rather than quietly dropped.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CALENDAR, WorkingCalendar } from "./calendar";
import { fromDayIndex, toDayIndex } from "../../model/dates";

const cal = () => new WorkingCalendar(DEFAULT_CALENDAR, toDayIndex("2026-01-01"), toDayIndex("2027-01-01"));
const day = (d: string) => toDayIndex(d);
const asDate = (i: number) => fromDayIndex(i);

/**
 * ⛔⛔ **`subWorkingDays(day, 0)` SNAPS BACKWARD, AND THE GUARD ABOVE IT COULD
 * TAKE THAT AWAY.** `if (n < 0) return this.addWorkingDays(day, -n)` becoming
 * `n <= 0` sends the zero case to `addWorkingDays`, which snaps FORWARD — so a
 * Saturday would resolve to Monday where it must resolve to Friday.
 *
 * ⚠ **Zero is not a no-op here.** "Nought working days before Saturday" has an
 * answer, and it is the last working day at or before it. Which direction a
 * zero-length move rounds is the whole question, and nothing asked it.
 */
test("⛔⛔ NOUGHT WORKING DAYS BEFORE A SATURDAY IS THE FRIDAY, not the Monday", () => {
  const c = cal();
  // 2026-03-07 is a Saturday; 03-06 is the Friday and 03-09 the Monday.
  assert.equal(asDate(c.subWorkingDays(day("2026-03-07"), 0)), "2026-03-06", "a zero-day move snapped forward");
  // ⚠ The control: the forward direction really is different, so the assertion
  // above distinguishes two answers rather than restating one.
  assert.equal(asDate(c.addWorkingDays(day("2026-03-07"), 0)), "2026-03-09", "addWorkingDays no longer snaps forward");
});

test("⚠ and on a working day, nought days moves nowhere in either direction", () => {
  const c = cal();
  assert.equal(asDate(c.subWorkingDays(day("2026-03-06"), 0)), "2026-03-06");
  assert.equal(asDate(c.addWorkingDays(day("2026-03-06"), 0)), "2026-03-06");
});
