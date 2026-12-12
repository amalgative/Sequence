/**
 * §5.1's baselines — what a snapshot records, and what deleting one touches.
 *
 * ⚠⚠ **`deleteBaseline`'s filter inverted keeps ONLY the baseline you deleted**,
 * and on a sheet holding one baseline that is the same empty list the correct
 * reading produces. The same fixture fault hides the primary-pointer guard
 * beside it: with one baseline, the one you delete is always the primary, so
 * `=== baselineId` and `!== baselineId` clear it either way. **Two baselines,
 * and delete the one that is NOT primary.**
 *
 * ⚠⚠ **`durationDays` is INCLUSIVE — `+ 1` — and the discriminating row is the
 * shortest one there is.** A task whose start and finish fall on the same day
 * spans one day, not zero and not two; asserting it on a longer bar means
 * recomputing the calendar arithmetic in the test, which is the same expression
 * asserting itself.
 *
 * ⚠ `partial` is a boundary at equality: `targets.length < sheet.rows.length`
 * versus `<=` differ only when the baseline covers EVERY row — which is the
 * ordinary case, and the one no fixture had. A full baseline wrongly marked
 * partial makes §5.1's "must not let the rows it skipped look like they were on
 * plan" apply to a sheet that skipped nothing.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { demoSheet } from "../model/factory";

const s = () => useSheetStore.getState();
const baselines = () => s().sheet.baselines;
const ids = () => baselines().map((b) => b.id);

const reset = () => useSheetStore.getState().setSheet(demoSheet());

test("⚠⚠ a baseline taken over every row is NOT partial", () => {
  reset();
  s().takeBaseline("Rev A", "2026-03-01T09:00:00.000Z");
  assert.equal(baselines().length, 1, "the fixture took no baseline");
  assert.equal(baselines()[0].partial, false, "a baseline covering the whole sheet reported as partial");
});

test("⚠ the control — a baseline over a SELECTION is partial", () => {
  reset();
  const some = s().sheet.rows.slice(0, 2).map((r) => r.id);
  assert.ok(some.length < s().sheet.rows.length, "the selection is the whole sheet — nothing is proven");
  s().takeBaseline("Rev A", "2026-03-01T09:00:00.000Z", "", some);
  assert.equal(baselines()[0].partial, true, "a selection baseline did not report as partial");
});

test("⚠⚠ a row that starts and finishes on one day is baselined as ONE day, not two", () => {
  /**
   * ⚠ The shortest row there is, chosen because the assertion is then a
   * constant rather than a second copy of the expression under test. Every
   * longer bar would need the test to redo the calendar arithmetic.
   */
  reset();
  s().takeBaseline("Rev A", "2026-03-01T09:00:00.000Z");
  const rows = Object.values(baselines()[0].rows);
  const sameDay = rows.filter((r) => r.start === r.finish);
  assert.ok(sameDay.length > 0, "the fixture has no single-day row — the assertion below is vacuous");
  for (const r of sameDay) {
    assert.equal(r.durationDays, 1, `a row starting and finishing on ${r.start} was baselined as ${r.durationDays} days`);
  }
});

test("⚠⚠ deleting one baseline leaves every OTHER baseline standing", () => {
  reset();
  s().takeBaseline("Rev A", "2026-03-01T09:00:00.000Z");
  s().takeBaseline("Rev B", "2026-04-01T09:00:00.000Z");
  const [a, b] = ids();
  assert.equal(baselines().length, 2, "the fixture holds one baseline — the mutant would look correct");

  s().deleteBaseline(b);

  assert.deepEqual(ids(), [a], "deleting one baseline took the other with it");
});

test("⚠⚠ deleting a NON-primary baseline leaves the primary pointer alone", () => {
  /**
   * ⚠ §5.1 makes the FIRST baseline primary and later ones do not steal it, so
   * with two on the sheet the second is the one that is safe to delete — and it
   * is the only fixture in which `=== baselineId` and `!== baselineId` disagree.
   */
  reset();
  s().takeBaseline("Rev A", "2026-03-01T09:00:00.000Z");
  s().takeBaseline("Rev B", "2026-04-01T09:00:00.000Z");
  const [a, b] = ids();
  assert.equal(s().sheet.schedule.primaryBaselineId, a, "the first baseline is not primary — the fixture assumes it is");

  s().deleteBaseline(b);

  assert.equal(s().sheet.schedule.primaryBaselineId, a, "deleting an unrelated baseline cleared the primary");
});

test("⚠ deleting the PRIMARY baseline clears the pointer — no dangling reference", () => {
  reset();
  s().takeBaseline("Rev A", "2026-03-01T09:00:00.000Z");
  s().takeBaseline("Rev B", "2026-04-01T09:00:00.000Z");
  const [a] = ids();
  s().deleteBaseline(a);
  assert.equal(s().sheet.schedule.primaryBaselineId, null, "the primary still points at a deleted baseline");
});
