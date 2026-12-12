import { test } from "node:test";
import assert from "node:assert/strict";
import { BAR_SHAPES, bandRect, barPolygon, hairlineRect, milestonePoints, splitBands } from "./barShape";

test("only a chevron is a polygon; the rest stay rects", () => {
  // ⚠ Returning null rather than four points is deliberate — a rect op can carry
  // a corner radius and a dash pattern that a polygon cannot, so the common case
  // must keep the richer primitive.
  assert.equal(barPolygon("rectangle", 0, 0, 100, 20), null);
  assert.equal(barPolygon("rounded", 0, 0, 100, 20), null);
  assert.equal(barPolygon("hairline", 0, 0, 100, 20), null);
  assert.ok(barPolygon("chevron", 0, 0, 100, 20));
});

test("a chevron points RIGHT and stays inside its box", () => {
  const pts = barPolygon("chevron", 10, 5, 100, 20)!;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  assert.ok(Math.min(...xs) >= 10 - 0.001 && Math.max(...xs) <= 110 + 0.001);
  assert.ok(Math.min(...ys) >= 5 - 0.001 && Math.max(...ys) <= 25 + 0.001);

  // The tip is the rightmost point and sits on the vertical centre line.
  const tip = pts.reduce((a, b) => (b[0] > a[0] ? b : a));
  assert.equal(tip[0], 110);
  assert.equal(tip[1], 15);
});

test("⚠ a very short chevron degenerates rather than folding back on itself", () => {
  // The notch is clamped to half the width; without that the leading edge
  // crosses the trailing one and the bar draws as a bow tie.
  const pts = barPolygon("chevron", 0, 0, 6, 40)!;
  const xs = pts.map((p) => p[0]);
  assert.ok(Math.min(...xs) >= -0.001, "the notch reached back past the bar's start");
  assert.ok(Math.max(...xs) <= 6 + 0.001);
});

test("a hairline is a thin band on the row's centre line", () => {
  const r = hairlineRect(10, 100, 80, 26, 16);
  assert.equal(r.x, 10);
  assert.equal(r.w, 80);
  assert.ok(r.h >= 1 && r.h < 16, "a hairline that is bar-height is not a hairline");
  // Centred on the row, so a hairline lines up with the bars above and below.
  assert.ok(Math.abs(r.y + r.h / 2 - (100 + 26 / 2)) < 2);
});

test("every milestone shape is drawable, and a circle says so", () => {
  // ⚠ The circle is reported rather than approximated: a many-sided polygon
  // standing in for a circle prints visibly faceted at plot scale.
  assert.equal(milestonePoints("circle", 50, 50, 6).circle, true);
  for (const kind of ["diamond", "triangle", "square", "flag"] as const) {
    const g = milestonePoints(kind, 50, 50, 6);
    assert.ok(g.points && g.points.length >= 3, `${kind} produced no outline`);
    assert.equal(g.circle, undefined);
  }
});

test("milestone shapes are centred on the point they mark", () => {
  // A diamond whose centroid drifts puts the marker off its own date.
  const g = milestonePoints("diamond", 50, 40, 6).points!;
  const cx = g.reduce((a, p) => a + p[0], 0) / g.length;
  const cy = g.reduce((a, p) => a + p[1], 0) / g.length;
  assert.ok(Math.abs(cx - 50) < 0.001 && Math.abs(cy - 40) < 0.001);
});

// ---------------------------------------------------------------------------
// §12.7's `split` and `banded` — defined 2026-07-29
// ---------------------------------------------------------------------------

test("split and banded stay rects — only a chevron is a polygon", () => {
  assert.equal(barPolygon("split", 0, 0, 100, 20), null);
  assert.equal(barPolygon("banded", 0, 0, 100, 20), null);
});

test("both new shapes are offered — §12.7 lists six and six now draw", () => {
  assert.deepEqual([...BAR_SHAPES], ["rectangle", "rounded", "chevron", "hairline", "split", "banded"]);
});

/**
 * ⚠ The property that matters: a split bar covers exactly the box a rectangle of
 * the same style would. Otherwise switching shape appears to change the bar's
 * HEIGHT, and §3.5's data-driven height would silently be measuring something
 * else on a split bar than on a plain one.
 */
test("⚠ a split bar's two bands cover exactly the parent box, with no seam", () => {
  for (const h of [1, 2, 3, 7, 16, 21, 40]) {
    const { upper, lower } = splitBands(10, 100, 80, h);
    assert.equal(upper.x, 10);
    assert.equal(lower.x, 10);
    assert.equal(upper.w, 80);
    assert.equal(lower.w, 80);
    assert.equal(upper.y, 100, `h=${h}: the upper band left the top of the box`);
    // No gap and no overlap: the lower band starts exactly where the upper ends.
    assert.equal(lower.y, upper.y + upper.h, `h=${h}: a seam opened between the bands`);
    assert.ok(
      lower.y + lower.h >= 100 + h - 0.001,
      `h=${h}: the pair fell short of the box — page would show through the bar`,
    );
  }
});

test("neither band ever collapses to nothing, even at a 1px bar", () => {
  const { upper, lower } = splitBands(0, 0, 50, 1);
  assert.ok(upper.h >= 1, "the upper band vanished");
  assert.ok(lower.h >= 1, "the lower band vanished");
});

test("a banded bar's band is the middle third, inside the bar", () => {
  const band = bandRect(10, 100, 80, 30);
  assert.equal(band.x, 10);
  assert.equal(band.w, 80);
  assert.equal(band.y, 110, "the band is not on the middle third");
  assert.equal(band.h, 10);
  // ⚠ Strictly INSIDE: the band is an annotation on the bar, so it must never
  // reach either edge — a band flush to the top reads as a two-tone bar instead.
  assert.ok(band.y > 100 && band.y + band.h < 130);
});

test("a band survives a very short bar rather than rounding to zero", () => {
  const band = bandRect(0, 0, 40, 2);
  assert.ok(band.h >= 1, "the band vanished on a thin bar");
});
