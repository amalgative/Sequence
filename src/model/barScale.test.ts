import { test } from "node:test";
import assert from "node:assert/strict";
import { numericExtent, scaledFraction } from "./barScale";

test("the extent is the min and max of the numeric values", () => {
  assert.deepEqual(numericExtent([10, 4, 7]), { min: 4, max: 10 });
  assert.deepEqual(numericExtent(["10", "4"]), { min: 4, max: 10 }, "numeric strings count");
});

test("⚠ blanks are SKIPPED, not counted as zero", () => {
  // A blank Budget is "nobody has costed this". Folding it in as 0 drags the
  // bottom of the scale down and squashes every real value against the top.
  assert.deepEqual(numericExtent([100, null, undefined, "", 200]), { min: 100, max: 200 });
  assert.equal(numericExtent([null, "", "text"]), null, "nothing usable at all");
});

test("a column of text has no extent, rather than an extent of NaN", () => {
  assert.equal(numericExtent(["a", "b"]), null);
});

test("§3.5 — the smallest value gets the floor, the largest the fixed height", () => {
  const e = { min: 100, max: 500 };
  assert.equal(scaledFraction(100, e, 0.2, 0.8), 0.2);
  assert.equal(scaledFraction(500, e, 0.2, 0.8), 0.8);
  // And the middle is linear.
  assert.equal(scaledFraction(300, e, 0.2, 0.8), 0.5);
});

test("⚠ every uncertain case falls back to the FIXED height, never to zero", () => {
  // A zero-height bar is not a small bar, it is an invisible task — a row
  // vanishing from a programme because its Budget cell was empty is far worse
  // than one drawn at the default size.
  const e = { min: 100, max: 500 };
  for (const v of [null, undefined, "", "not a number", NaN]) {
    assert.equal(scaledFraction(v, e, 0.2, 0.8), 0.8, `value ${String(v)}`);
  }
  assert.equal(scaledFraction(300, null, 0.2, 0.8), 0.8, "no extent at all");
});

test("⚠ every row holding the SAME number is 0/0 — and every bar is fixed-height", () => {
  // The division that would produce NaN. Equal bars is the right answer, and
  // the height they share is the fixed one: a programme where every task costs
  // the same must not plot as a page of hairlines.
  assert.equal(scaledFraction(400, { min: 400, max: 400 }, 0.2, 0.8), 0.8);
});

test("a value outside the extent is clamped, not extrapolated", () => {
  // Nothing should produce this, but a bar taller than the tallest is a
  // rendering fault rather than data, and clamping keeps it inside the row.
  const e = { min: 100, max: 500 };
  assert.equal(scaledFraction(9_999, e, 0.2, 0.8), 0.8);
  assert.equal(scaledFraction(-9_999, e, 0.2, 0.8), 0.2);
});

test("negative values scale like any other — a range can start below zero", () => {
  const e = { min: -100, max: 100 };
  assert.equal(scaledFraction(-100, e, 0.2, 0.8), 0.2);
  assert.equal(scaledFraction(0, e, 0.2, 0.8), 0.5);
});
