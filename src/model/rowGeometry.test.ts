import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BAR_FRACTION, barGeometry, lineAt, rowHeightFor, rowMetrics } from "./rowGeometry";

/**
 * ⛔⛔ **THIS MODULE HAD NO TEST FILE AT ALL UNTIL 2026-09-08.** Everything that
 * exercised it did so through `plot.ts` — 72 test files reach it transitively and
 * not one addressed it directly. Its own docblock says a mistake here *"puts a
 * click on the wrong task, which is the failure this whole module exists to
 * prevent"*, and the grid's virtualizer, the Gantt's bar placement, both pointer
 * hit-tests and the plotter's pagination all go through these four functions.
 *
 * ⚠⚠ It was also the `⛔ file absent from record` cell of the 2026-09-07
 * equivalence table: `plot.ts:733` is filed `equivalent` on a premise about
 * `rowMetrics`, and while this file carried no rows nothing could ever report
 * that the premise had moved. The 2026-09-08 sweep found 8 survivors in 21
 * mutants here; these tests close the ones that are closable.
 */

test("⚠⚠ a zero bar fraction falls back — it does not collapse the bar to a hairline", () => {
  /**
   * `fraction > 0` → `fraction >= 0` admits a stored ZERO as a real fraction.
   * `Math.max(1, rowHeight * Math.min(0, 1))` is then **1**: a one-pixel bar,
   * which reads as a hairline artefact rather than as a bar, on every row whose
   * fraction happens to be 0. The guard exists so 0 means "unset", like
   * `undefined`.
   */
  const fallback = barGeometry(10, 26);
  const zero = barGeometry(10, 26, 0);
  assert.deepEqual(zero, fallback, "a stored 0 was treated as a real fraction rather than as unset");
  assert.equal(zero.height, 26 * DEFAULT_BAR_FRACTION, "the fallback fraction did not decide the height");
  // ⛔ Named explicitly: 1 is what the mutant produces, and it is a legal height,
  // so an assertion that only checked `height > 0` would pass under both.
  assert.notEqual(zero.height, 1, "the bar collapsed to a 1px hairline");
});

test("⚠⚠ a zero fraction falls back in rowHeightFor too — and the DEFAULT fallback cannot show it", () => {
  /**
   * ⛔⛔ **THE OBVIOUS FIXTURE PROVES NOTHING HERE, AND THAT IS THE WHOLE POINT.**
   * `rowHeightFor` ends in `Math.round(baseHeight * Math.max(1, f))`, and
   * `DEFAULT_BAR_FRACTION` is `(DEFAULT_ROW_HEIGHT - 10) / DEFAULT_ROW_HEIGHT`,
   * which is BELOW 1. So `Math.max(1, f)` clamps the fallback and the mutated
   * reading to the SAME 1, and `rowHeightFor(26, 0)` returns 26 either way.
   * ▶▶ It only discriminates with an explicit fallback ABOVE 1 — the case that
   * matters, because a fraction over 1 is exactly when the ROW has to grow.
   */
  assert.equal(rowHeightFor(26, 0), 26, "the control — with the default fallback both readings agree");
  assert.equal(
    rowHeightFor(26, 0, 1.5),
    39,
    "a stored 0 was read as a real fraction, so the row never grew for its tall bar",
  );
});

test("⚠⚠ y = 0 is the FIRST line even when that line has zero height", () => {
  /**
   * `y <= 0` → `y < 0` looks unreachable — at `y === 0` the binary search
   * "obviously" lands on 0 anyway. It does, **unless the first line has zero
   * height**: then `offsets[1]` is also 0, `offsets[mid] <= y` holds at mid 1,
   * and the search walks PAST the row the click was on.
   * ⚠ Found by exhaustively searching 3279 height shapes against every half-unit
   * y (2026-09-08); a leading zero is the ONLY shape that separates the two
   * readings, which is why no ordinary fixture reaches it.
   */
  const collapsed = rowMetrics([0, 20, 20]);
  assert.equal(lineAt(collapsed, 0), 0, "a click at the very top landed past a zero-height first row");
  // The control: the same metrics still resolve ordinary positions correctly, or
  // the assertion above could be satisfied by a function that always returns 0.
  assert.equal(lineAt(collapsed, 10), 1);
  assert.equal(lineAt(collapsed, 25), 2);
});

test("the ordinary hit-test: every y inside a line resolves to that line", () => {
  // The control this file needs before any of the boundary claims above mean
  // anything — uneven rows, which is the whole reason this module exists.
  const m = rowMetrics([10, 30, 5, 20]);
  assert.deepEqual(m.offsets, [0, 10, 40, 45, 65]);
  assert.equal(m.total, 65);
  for (const [y, line] of [
    [0, 0], [9.9, 0],
    [10, 1], [39.9, 1],
    [40, 2], [44.9, 2],
    [45, 3], [64.9, 3],
  ] as [number, number][]) {
    assert.equal(lineAt(m, y), line, `y=${y} resolved to the wrong line`);
  }
  // Clamped at both ends rather than running off the list.
  assert.equal(lineAt(m, -100), 0);
  assert.equal(lineAt(m, 1e6), 3);
  assert.equal(lineAt(rowMetrics([]), 5), 0, "an empty list must not index off the end");
});

test("⚠ rowMetrics is a prefix sum, so a longer input only APPENDS", () => {
  /**
   * ⚠⚠ **`plot.ts:733`'s equivalence rests on exactly this**, and this is the
   * only place it is stated as a test rather than as prose in a note. A longer
   * `heights` array must leave every earlier offset identical — that is what
   * makes over-slicing the input harmless there.
   */
  const short = rowMetrics([10, 30, 5]);
  const long = rowMetrics([10, 30, 5, 20, 7]);
  assert.deepEqual(long.offsets.slice(0, short.offsets.length), short.offsets, "an extra row moved an earlier offset");
  assert.equal(short.total, 45);
  assert.equal(long.total, 72);
});
