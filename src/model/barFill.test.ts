import { test } from "node:test";
import assert from "node:assert/strict";
import { barPolygon, milestonePoints } from "./barShape";
import {
  BarFillSchema,
  clipSegmentToCircle,
  clipSegmentToPolygon,
  clipToRect,
  contrastBand,
  polygonBounds,
  fillSegments,
  flattenFill,
  gradientEndpoints,
  hatchSegments,
  isSolidFill,
  rgbOf,
  type FillRect,
} from "./barFill";

const RECT: FillRect = { x: 100, y: 50, w: 80, h: 20 };

test("⚠ a bare colour string is still a valid fill", () => {
  // The compatibility control. Every existing rule, palette entry and shipped
  // template writes a string; the richer fills are additions to the union, and
  // if this ever fails every bar in the product loses its colour at once.
  const parsed = BarFillSchema.parse("#c0392b");
  assert.equal(parsed, "#c0392b");
  assert.equal(isSolidFill(parsed), true);
  assert.equal(flattenFill(parsed), "#c0392b");
});

test("every rich fill still flattens to one colour", () => {
  // So a legend swatch, a board card or a mono variant never has to special-case
  // "this fill has no colour".
  assert.equal(flattenFill({ kind: "hatch", color: "#333333", angleDeg: 45, spacing: 4, weight: 1 }), "#333333");
  assert.equal(
    flattenFill({ kind: "hatch", color: "#333333", background: "#eeeeee", angleDeg: 45, spacing: 4, weight: 1 }),
    "#eeeeee",
    "a background is what the bar reads as, not the ink",
  );
  assert.equal(
    flattenFill({ kind: "pattern", style: "dots", color: "#111111", spacing: 5, weight: 1 }),
    "#111111",
  );
});

test("⚠ a gradient flattens to its MIDPOINT, not to either end", () => {
  // Either end misrepresents half the bar. Black→white must read as mid grey.
  assert.equal(flattenFill({ kind: "gradient", from: "#000000", to: "#ffffff", angleDeg: 0 }), "#808080");
  assert.equal(flattenFill({ kind: "gradient", from: "#ff0000", to: "#0000ff", angleDeg: 0 }), "#800080");
});

test("an unparseable colour reads as mid grey rather than throwing", () => {
  // A fill is DATA (invariant 5) — hand-edited or from an older build. A throw
  // here happens inside a render loop.
  assert.deepEqual(rgbOf("nonsense"), [128, 128, 128]);
  assert.deepEqual(rgbOf("#fff"), [255, 255, 255], "short form still works");
  assert.deepEqual(rgbOf("#FF0000"), [255, 0, 0], "and case does not matter");
});

test("hatch segments stay inside the rect", () => {
  const segs = hatchSegments(RECT, { angleDeg: 45, spacing: 5 });
  assert.ok(segs.length > 0, "a hatch that draws nothing is not a hatch");
  for (const [x1, y1, x2, y2] of segs) {
    for (const [x, y] of [[x1, y1], [x2, y2]]) {
      assert.ok(x >= RECT.x - 0.001 && x <= RECT.x + RECT.w + 0.001, `x ${x} escaped the bar`);
      assert.ok(y >= RECT.y - 0.001 && y <= RECT.y + RECT.h + 0.001, `y ${y} escaped the bar`);
    }
  }
});

test("⚠ hatching is anchored to the PAGE, so neighbouring bars line up", () => {
  // Two bars side by side on the same row must continue one another's hatch.
  // Anchoring to each rect's own origin makes every bar restart its phase, which
  // reads as a seam down the middle of a split bar.
  const left = hatchSegments({ x: 100, y: 50, w: 40, h: 20 }, { spacing: 5 });
  const right = hatchSegments({ x: 140, y: 50, w: 40, h: 20 }, { spacing: 5 });
  assert.ok(left.length > 0 && right.length > 0);

  // The projection of each line onto the hatch normal must fall on one lattice.
  const nx = -Math.sin(Math.PI / 4);
  const ny = Math.cos(Math.PI / 4);
  const phase = (seg: number[]) => {
    const d = seg[0] * nx + seg[1] * ny;
    return ((d % 5) + 5) % 5;
  };
  const near = (a: number, b: number) => Math.min(Math.abs(a - b), 5 - Math.abs(a - b)) < 0.001;
  assert.ok(near(phase(left[0]), phase(right[0])), "the two bars hatch out of phase");
});

test("a degenerate rect hatches nothing rather than looping forever", () => {
  assert.deepEqual(hatchSegments({ x: 0, y: 0, w: 0, h: 10 }, { spacing: 4 }), []);
  assert.deepEqual(hatchSegments({ x: 0, y: 0, w: 10, h: 10 }, { spacing: 0 }), []);
  assert.deepEqual(hatchSegments({ x: 0, y: 0, w: 10, h: 10 }, { spacing: -3 }), []);
});

test("crosshatch draws both directions; dots draw a lattice", () => {
  const cross = fillSegments(
    { kind: "pattern", style: "crosshatch", color: "#000", spacing: 5, weight: 1 },
    RECT,
  );
  const one = hatchSegments(RECT, { angleDeg: 45, spacing: 5 });
  assert.ok(cross.length > one.length, "crosshatch is not denser than a single hatch");

  const dots = fillSegments(
    { kind: "pattern", style: "dots", color: "#000", spacing: 5, weight: 1 },
    RECT,
  );
  assert.ok(dots.length > 0);
  for (const [x1, y1, x2, y2] of dots) {
    assert.ok(Math.abs(x2 - x1) < 0.1 && y1 === y2, "a dot is a near-zero-length segment");
    assert.ok(x1 >= RECT.x && x1 <= RECT.x + RECT.w && y1 >= RECT.y && y1 <= RECT.y + RECT.h);
  }
});

test("a gradient spans the whole rect at any angle", () => {
  // ⚠ Too short a line leaves a flat band of pure `from` and pure `to` at the
  // ends, which reads as a badly centred bar rather than a gradient.
  for (const angleDeg of [0, 45, 90, 135, 180, -30]) {
    const { x0, y0, x1, y1 } = gradientEndpoints(
      { kind: "gradient", from: "#000", to: "#fff", angleDeg },
      RECT,
    );
    const len = Math.hypot(x1 - x0, y1 - y0);
    const along = Math.abs(Math.cos((angleDeg * Math.PI) / 180)) * RECT.w +
      Math.abs(Math.sin((angleDeg * Math.PI) / 180)) * RECT.h;
    assert.ok(Math.abs(len - along) < 0.001, `angle ${angleDeg} does not span the box`);
    // And it is centred on the rect, so the midpoint colour lands mid-bar.
    assert.ok(Math.abs((x0 + x1) / 2 - (RECT.x + RECT.w / 2)) < 0.001);
    assert.ok(Math.abs((y0 + y1) / 2 - (RECT.y + RECT.h / 2)) < 0.001);
  }
});

test("0° runs left to right and 90° runs top to bottom", () => {
  const h = gradientEndpoints({ kind: "gradient", from: "#000", to: "#fff", angleDeg: 0 }, RECT);
  assert.ok(h.x1 > h.x0 && Math.abs(h.y1 - h.y0) < 0.001);
  const v = gradientEndpoints({ kind: "gradient", from: "#000", to: "#fff", angleDeg: 90 }, RECT);
  assert.ok(v.y1 > v.y0 && Math.abs(v.x1 - v.x0) < 0.001);
});

test("clipToRect refuses a segment that misses entirely", () => {
  assert.equal(clipToRect(0, 0, 10, 0, RECT), null);
  assert.ok(clipToRect(90, 60, 200, 60, RECT), "a line straight through must clip, not vanish");
});

/**
 * ⛔⛔ **A DEGENERATE CLIP IS A ZERO-LENGTH SEGMENT, NOT A REJECTION — AND
 * ANOTHER ROW'S VERDICT RESTS ON THAT.** `draw.ts:719`'s second row is filed
 * `closed` on exactly this premise: *"a zero-height rect survives `clipToRect`
 * (Liang-Barsky returns a zero-length SEGMENT, not a rejection), so `hatchLines`
 * emits 3 degenerate ops where pristine emits 0"*. If this function started
 * returning `null` here instead, that argument would silently stop holding.
 *
 * ⚠⚠ **AND NOTHING GUARDED IT.** `model/barFill.ts` carried NO ROWS AT ALL until
 * the 2026-09-08 sweep, which is the `⛔ file absent from record` cell of the
 * equivalence table — the sweep could never signal that this premise had moved.
 * The sweep then found the decisive mutant alive: `:202` `if (t < t0) return
 * null` → `t <= t0`. On the fixture below the last edge gives `t === t0 === 0.5`,
 * so `<=` rejects and the premise inverts. The test above cannot see it — it
 * only asks "misses entirely → null" and "straight through → truthy", and both
 * readings agree on those.
 *
 * ⚠ The assertion must read the COORDINATES. `assert.ok(clipToRect(...))` passes
 * under the original and fails under the mutant by accident of truthiness, but it
 * does not say what the segment IS, and a segment clipped to the wrong place is
 * the failure this whole function exists to prevent.
 */
test("⚠⚠ a degenerate clip returns a ZERO-LENGTH segment, not null — draw.ts:719's premise", () => {
  const flat: FillRect = { x: 0, y: 10, w: 100, h: 0 };

  // A diagonal crossing the flat rect touches it at exactly one point.
  assert.deepEqual(
    clipToRect(0, 0, 100, 20, flat),
    [50, 10, 50, 10],
    "a diagonal across a ZERO-HEIGHT rect was not clipped to the single point it touches",
  );

  // A line lying along the flat rect keeps its full width — the degenerate axis
  // must not collapse the other one.
  assert.deepEqual(
    clipToRect(-50, 10, 150, 10, flat),
    [0, 10, 100, 10],
    "a line running ALONG a zero-height rect was not clipped to the rect's width",
  );

  // The same on the other axis, or the argument covers only half the shape.
  const thin: FillRect = { x: 0, y: 0, w: 0, h: 40 };
  assert.deepEqual(
    clipToRect(-10, 0, 10, 40, thin),
    [0, 20, 0, 20],
    "a diagonal across a ZERO-WIDTH rect was not clipped to the single point it touches",
  );

  // ⛔ The control: a genuine miss must still be refused, or the assertions above
  // would be satisfied by a function that never returns null at all.
  assert.equal(clipToRect(0, 30, 100, 40, flat), null, "a line that misses the flat rect was accepted");
});

// ---------------------------------------------------------------------------
// Clipping a fill to a shape that is not a rectangle — `sequence.barStyles`' gap
// ---------------------------------------------------------------------------

/** §12.7's chevron at a known size: the notch cuts into the LEFT edge. */
const CHEVRON = barPolygon("chevron", 0, 0, 100, 20)!;

test("⚠⚠ a hatch line is clipped to a CONCAVE outline, not to its bounding box", () => {
  // The whole reason a polygon clip exists. A chevron's notch is a bite out of
  // its left edge, so a rect clip — which is what the hatch machinery uses —
  // keeps the part of the line that crosses the notch and the bar hatches
  // outside its own shape.
  //
  // At y = 10 the chevron's notch reaches x = 10 (`notch = min(h/2, w/2)`), so a
  // line across the middle must START at 10 and not at 0.
  const parts = clipSegmentToPolygon([-50, 10, 150, 10], CHEVRON);
  assert.equal(parts.length, 1, `expected one run inside the chevron, got ${parts.length}`);
  assert.ok(Math.abs(parts[0][0] - 10) < 0.01, `the run starts at ${parts[0][0]}, inside the notch`);
  assert.ok(Math.abs(parts[0][2] - 100) < 0.01, `the run ends at ${parts[0][2]}, not at the point`);
});

test("a line missing the shape entirely produces nothing", () => {
  assert.deepEqual(clipSegmentToPolygon([-50, -30, 150, -30], CHEVRON), []);
});

test("every clipped run lies inside the outline it was clipped to", () => {
  // Sampled rather than reasoned about: the notch is one concavity, and an
  // implementation that got it right by luck for a horizontal line is what this
  // catches. `flag` is the other concave shape in the product.
  const flag = milestonePoints("flag", 50, 50, 12).points!;
  for (const shape of [CHEVRON, flag]) {
    const box = polygonBounds(shape);
    for (const seg of hatchSegments(box, { angleDeg: 30, spacing: 2 })) {
      for (const run of clipSegmentToPolygon(seg, shape)) {
        // Both ENDS and the midpoint: an interval whose ends touch the outline
        // can still bridge a concavity between them.
        const pts: [number, number][] = [
          [run[0], run[1]],
          [(run[0] + run[2]) / 2, (run[1] + run[3]) / 2],
          [run[2], run[3]],
        ];
        for (const [px, py] of pts) {
          assert.ok(
            insideOrOn(px, py, shape),
            `(${px.toFixed(2)}, ${py.toFixed(2)}) is outside the shape it was clipped to`,
          );
        }
      }
    }
  }
});

/** Point-in-polygon with a tolerance, since clipped ends sit ON the outline. */
function insideOrOn(px: number, py: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  if (inside) return true;
  // On an edge, within half a pixel.
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const dx = xj - xi;
    const dy = yj - yi;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - xi) * dx + (py - yi) * dy) / len2));
    if (Math.hypot(px - (xi + t * dx), py - (yi + t * dy)) <= 0.5) return true;
  }
  return false;
}

test("a circular milestone clips to the CHORD, not to the square around it", () => {
  // A circle is the one milestone shape reported rather than approximated, so it
  // needs its own clip.
  //
  // ⚠⚠ **OFF-CENTRE, deliberately.** The first version of this measured a chord
  // through the centre, where the true chord and the circle's bounding BOX are
  // the same ±10 — so it passed with the clip degenerated to a rectangle, which
  // is the exact mistake it exists to catch. Six above the centre of a radius-10
  // circle the chord is ±8 and the box is still ±10.
  const run = clipSegmentToCircle([-100, 56, 100, 56], 0, 50, 10);
  assert.ok(run, "an off-centre line through the circle was clipped away entirely");
  const half = Math.sqrt(10 * 10 - 6 * 6);
  assert.ok(Math.abs(run[0] + half) < 0.01, `the chord starts at ${run[0]}, not at ${-half}`);
  assert.ok(Math.abs(run[2] - half) < 0.01, `the chord ends at ${run[2]}, not at ${half}`);

  // And a corner of the bounding box, which a rect clip keeps and a circle drops.
  assert.equal(
    clipSegmentToCircle([9, 59, 9.5, 59.5], 0, 50, 10),
    null,
    "a segment in the corner of the bounding box survived — the clip is a box",
  );

  assert.equal(clipSegmentToCircle([-100, 80, 100, 80], 0, 50, 10), null, "a miss must clip away");
  // A pattern fill's dot is a near-zero-length segment: in or out, no interval.
  assert.ok(clipSegmentToCircle([0, 50, 0, 50], 0, 50, 10), "a dot at the centre was dropped");
  assert.equal(clipSegmentToCircle([99, 50, 99, 50], 0, 50, 10), null);
});

test("polygonBounds is the box the fill is generated over", () => {
  const b = polygonBounds(CHEVRON);
  assert.deepEqual(b, { x: 0, y: 0, w: 100, h: 20 });
});

/**
 * ⛔⛔ **MID GREY LANDS EXACTLY ON THE LUMA THRESHOLD, AND NOTHING TESTED IT.**
 * `contrastBand` picks its direction on `y < 128`, and `#808080` has a Rec. 709
 * luma of **exactly 128** — `0.2126·128 + 0.7152·128 + 0.0722·128 === 128` in
 * doubles, verified 2026-09-08, because the three weights sum to exactly 1.
 * `<` and `<=` therefore disagree on the single most ordinary grey there is, and
 * they disagree about DIRECTION: one darkens the band, the other lightens it.
 *
 * ⚠ The assertion compares against the input, not against a literal hex: the
 * claim is which WAY the band moves, and a hardcoded expected value would also
 * pass if the shift constants changed underneath it.
 */
test("⚠⚠ a colour exactly ON the luma threshold darkens — 128 is not 'light'", () => {
  const grey = rgbOf("#808080");
  assert.equal(0.2126 * grey[0] + 0.7152 * grey[1] + 0.0722 * grey[2], 128, "the control — #808080 no longer lands exactly on the threshold");
  const band = rgbOf(contrastBand("#808080"));
  assert.ok(band[0] < grey[0], `a mid grey's band was LIGHTENED (${band[0]}) instead of darkened (${grey[0]})`);
  // The controls either side, or the assertion above cannot tell a threshold bug
  // from a function that always darkens.
  assert.ok(rgbOf(contrastBand("#000000"))[0] > 0, "black must lighten");
  assert.ok(rgbOf(contrastBand("#ffffff"))[0] < 255, "white must darken");
});

/**
 * ⚠⚠ **THE CIRCLE'S THREE BOUNDARIES, AND TWO OF THEM ARE THE SAME POINT SEEN
 * TWICE.** `clipSegmentToCircle` has a zero-length fast path (`<= r·r`), a
 * discriminant sign test (`disc < 0`) and an empty-interval test (`t1 <= t0`).
 * All three are `<`/`<=` boundaries and none had a fixture sitting on it.
 *
 * ✅ **The inputs are EXACT, not near-misses**: `3² + 4² === 25` and a segment
 * tangent to a circle gives `disc === 0` exactly (both verified 2026-09-08), so
 * these sit ON the boundary rather than close to it.
 */
test("⚠⚠ a dot exactly ON the circle's edge is INSIDE it", () => {
  // `fx² + fy² <= r²` — the zero-length fast path, which is how a PATTERN fill's
  // dots are clipped. A dot on the rim belongs to the shape.
  const onRim: [number, number, number, number] = [3, 4, 3, 4];
  assert.deepEqual(clipSegmentToCircle(onRim, 0, 0, 5), onRim, "a dot exactly on the rim was dropped");
  assert.equal(clipSegmentToCircle([3, 4.0001, 3, 4.0001], 0, 0, 5), null, "the control — a dot just outside is dropped");
  assert.deepEqual(clipSegmentToCircle([0, 0, 0, 0], 0, 0, 5), [0, 0, 0, 0], "the control — a dot at the centre is kept");
});

test("⚠⚠ a segment merely TANGENT to the circle clips to nothing, not to a point", () => {
  /**
   * `t1 <= t0` — the empty-interval test. A tangent line touches at exactly one
   * `t`, so `t0 === t1 === 0.5` and there is no interval to draw. `t1 < t0`
   * would emit a ZERO-LENGTH segment instead: a stray dot on the edge of every
   * circular milestone, which is exactly the artefact `clipSegmentToCircle`
   * exists to avoid.
   */
  assert.equal(clipSegmentToCircle([-10, 5, 10, 5], 0, 0, 5), null, "a tangent segment produced a zero-length artefact");
  // The control: a chord one unit lower really does clip to a real interval, so
  // the assertion above is about tangency and not about the whole function
  // refusing everything.
  const chord = clipSegmentToCircle([-10, 4, 10, 4], 0, 0, 5);
  assert.ok(chord, "the control — a genuine chord was refused");
  assert.ok(chord[2] - chord[0] > 1, "the control — the chord has real length");
});

/**
 * ⚠⚠ **THE SAME GUARD SHAPE AS `draw.ts:719`, AND THE SAME SPLIT: TWO ROWS ON
 * ONE LINE WITH UNRELATED FATES.** `spacing <= 0 || rect.w <= 0 || rect.h <= 0`
 * carries a `spacing` row and a `rect.h` row. ⛔ Only the `rect.h` one is
 * ordinary — see the record for why `spacing < 0` is equivalent (`Math.ceil(min /
 * 0) * 0` is `NaN`, and `NaN <= max` is false, so the loop never runs either way).
 *
 * A zero-HEIGHT rect is different because `clipToRect` accepts it: it returns a
 * zero-length SEGMENT rather than a rejection (proved by this file's
 * `a degenerate clip returns a ZERO-LENGTH segment` test), so the mutant emits
 * degenerate hatch segments where the original emits nothing at all.
 */
test("⚠⚠ a degenerate rect hatches to NOTHING — the zero-height case, not the zero-spacing one", () => {
  assert.deepEqual(hatchSegments({ x: 0, y: 0, w: 100, h: 0 }, { spacing: 10 }), [], "a zero-HEIGHT rect produced hatch segments");
  assert.deepEqual(hatchSegments({ x: 0, y: 0, w: 0, h: 100 }, { spacing: 10 }), [], "a zero-WIDTH rect produced hatch segments");
  // The control: the same call on a real rect hatches, or the assertions above
  // are satisfied by a function that never returns anything.
  assert.ok(hatchSegments({ x: 0, y: 0, w: 100, h: 100 }, { spacing: 10 }).length > 0, "the control — a real rect hatched nothing");
});

/**
 * ⚠⚠ **THE DEGENERATE CLIP HAS TWO SIDES, AND ONE FIXTURE ONLY COVERS ONE.**
 * Liang-Barsky splits every edge into an ENTERING constraint (`p[i] < 0`, which
 * raises `t0`) and a LEAVING one (`p[i] > 0`, which lowers `t1`). A degenerate
 * clip is `t0 === t1`, and which of the two comparisons decides it depends on
 * WHICH DIRECTION THE SEGMENT RUNS: reverse the line and the deciding edge moves
 * from the `t < t0` test to the `t > t1` test.
 *
 * ⛔ So the forward diagonal above kills `:202` and leaves `:199` alive, and this
 * reversed one does the opposite. **Same geometry, same answer, opposite row** —
 * measured both ways 2026-09-08. A single fixture here looks like it covers the
 * degenerate case and covers half of it.
 */
test("⚠⚠ a degenerate clip survives in BOTH directions — the entering bound too", () => {
  const flat = { x: 0, y: 10, w: 100, h: 0 };
  // Reversed: the same diagonal walked from the other end.
  assert.deepEqual(
    clipToRect(100, 20, 0, 0, flat),
    [50, 10, 50, 10],
    "a REVERSED diagonal across a zero-height rect was rejected rather than clipped to its point",
  );
  // The control: it agrees with the forward direction, or the two assertions are
  // about different geometry rather than about direction.
  assert.deepEqual(clipToRect(0, 0, 100, 20, flat), clipToRect(100, 20, 0, 0, flat), "the clip is not direction-symmetric");
});

/** A unit square with integer corners, so every crossing parameter is exact. */
const SQUARE: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];

/**
 * ⛔⛔ **A TRIANGLE IS THE SMALLEST REAL POLYGON, AND THE GUARD THAT REJECTS
 * DEGENERATE ONES SITS EXACTLY ON IT.** `polygon.length < 3` → `<= 3` makes
 * `clipSegmentToPolygon` refuse EVERY TRIANGLE — and `milestonePoints` emits
 * triangles, so this is not a hypothetical shape. The file's existing polygon
 * tests all use the chevron (7 points) and the milestone diamond, so nothing
 * sat on the boundary.
 */
test("⚠⚠ a TRIANGLE clips — 3 is the smallest real polygon, not a degenerate one", () => {
  assert.deepEqual(
    clipSegmentToPolygon([-5, 2, 15, 2], [[0, 0], [10, 0], [5, 10]]),
    [[1, 2, 9, 2]],
    "a triangle was refused as degenerate",
  );
  // The controls either side: two points really is degenerate, four still works.
  assert.deepEqual(clipSegmentToPolygon([-5, 2, 15, 2], [[0, 0], [10, 0]]), []);
  assert.ok(clipSegmentToPolygon([-5, 5, 15, 5], SQUARE).length > 0);
});

/**
 * ⛔⛔ **THREE ROWS MEET ON ONE FIXTURE, AND IT IS THE ONE CASE INTEGER GEOMETRY
 * MAKES EXACT.** A segment running along a polygon's own EDGE puts every
 * boundary comparison in this function simultaneously on its threshold:
 *   - `pointInPolygon`'s `px < …` — the midpoint `(0, 5)` lies exactly ON the
 *     left edge, so `px` equals the crossing x rather than being left of it;
 *   - `u >= 0` — the crossing with the bottom edge has `u === 0` exactly;
 *   - `u <= 1` — the crossing with the top edge has `u === 1` exactly.
 * ⚠ Each is a SEPARATE row with a separate failure: loosen `px <` and the
 * midpoint reads as outside so the whole run is dropped; tighten either `u`
 * bound and a crossing is lost so the run extends past the shape. **The single
 * assertion below distinguishes all three, because each breaks it differently.**
 *
 * ⚠⚠ This is the case a hatch line along a bar's own edge produces, which is
 * routine at 0° and 90° — not a contrived input.
 */
test("⚠⚠ a segment along the polygon's own EDGE is clipped to the edge, exactly", () => {
  assert.deepEqual(
    clipSegmentToPolygon([0, -5, 0, 15], SQUARE),
    [[0, 0, 0, 10]],
    "a run along the left edge was dropped, or was not clipped to the edge's extent",
  );
  // The control: a run just OUTSIDE the same edge keeps nothing, so the
  // assertion above is about the boundary and not about the function accepting
  // everything it is handed.
  assert.deepEqual(clipSegmentToPolygon([-0.001, -5, -0.001, 15], SQUARE), []);
  // And a run through the middle is unaffected by any of it.
  assert.deepEqual(clipSegmentToPolygon([-5, 5, 15, 5], SQUARE), [[0, 5, 10, 5]]);
});

/**
 * ⚠⚠ **A HATCH LINE LANDING EXACTLY ON THE FAR EDGE IS STILL A HATCH LINE.**
 * `d <= max` → `d < max` drops it. At 0° the projections are the rect's own `y`
 * values, so `min`, `max` and every `d` are exact integers and the last line
 * lands precisely on `max` — no floating-point luck involved.
 * ⚠ The existing hatch tests all use 45°, where the projections are irrational
 * and nothing lands on the bound.
 */
test("⚠⚠ the hatch line that lands exactly ON the far edge is drawn", () => {
  const segs = hatchSegments({ x: 0, y: 0, w: 10, h: 10 }, { angleDeg: 0, spacing: 5 });
  assert.equal(segs.length, 3, "the hatch line exactly on the far edge was dropped (expected y = 0, 5 and 10)");
  assert.deepEqual(segs.map((s) => s[1]).sort((a, b) => a - b), [0, 5, 10]);
});

/**
 * ⚠⚠ **THE SAME BOUNDARY TWICE, ON TWO AXES, AND ONE FIXTURE MUST SHOW BOTH.**
 * The dot lattice runs `y <= rect.y + rect.h` and `x <= rect.x + rect.w`. A
 * square rect and a spacing that divides it puts a dot exactly on BOTH far
 * edges; tightening either bound loses a whole row or a whole column.
 * ⚠ `assert.equal(dots.length, 9)` alone would not say WHICH bound broke — 6
 * either way — so the corner is named directly.
 */
test("⚠⚠ the dot lattice includes the far edges — both of them", () => {
  const dots = fillSegments(
    { kind: "pattern", style: "dots", color: "#000", spacing: 5, weight: 1 },
    { x: 0, y: 0, w: 10, h: 10 },
  );
  assert.equal(dots.length, 9, "the lattice lost a row or a column at the far edge");
  const at = (x: number, y: number) => dots.some((d) => d[0] === x && d[1] === y);
  assert.ok(at(10, 0), "no dot on the far RIGHT edge — the x bound was tightened");
  assert.ok(at(0, 10), "no dot on the far BOTTOM edge — the y bound was tightened");
  assert.ok(at(10, 10), "no dot in the far corner");
});

/**
 * ⛔⛔ **A SEGMENT THAT STOPS INSIDE THE SHAPE IS WHAT THE `&&` CHAIN IS FOR.**
 * The crossing test is `t > 0 && t < 1 && u >= 0 && u <= 1`, and `t < 1` is what
 * stops a crossing BEYOND the segment's end from being collected. Every other
 * polygon fixture in this file runs a line clean through the shape, where no
 * crossing lies past the end and the bound never does any work.
 *
 * ⚠⚠ Here the segment ends at the square's middle, and the RIGHT edge is crossed
 * by its extension at `t === 1.5` with `u === 0.5` — inside the edge, outside the
 * segment. Collecting it invents an interval past the end and the run is painted
 * to `x = 10` instead of stopping at `x = 5`. **Three separate mutations of this
 * one line collect it** (loosening `t < 1`, or breaking the chain into an `||` at
 * any of its three joins), and this single assertion catches all of them because
 * they all produce the same over-long run.
 */
test("⚠⚠ a run that ENDS inside the shape stops there — crossings past the end are not collected", () => {
  assert.deepEqual(
    clipSegmentToPolygon([-5, 5, 5, 5], SQUARE),
    [[0, 5, 5, 5]],
    "the run was painted past the segment's own end",
  );
  // The control: the same line taken all the way through does reach the far edge,
  // so the assertion above is about the segment's end and not about clipping.
  assert.deepEqual(clipSegmentToPolygon([-5, 5, 15, 5], SQUARE), [[0, 5, 10, 5]]);
});

/**
 * ⚠⚠ **TWO KEPT INTERVALS THAT MEET ARE ONE SEGMENT, AND ONLY A CONCAVE SHAPE
 * SHOWS IT.** `out[out.length - 1]` reads the run just emitted so a crossing the
 * line passes STRAIGHT THROUGH is joined rather than emitted twice. Read
 * `out[out.length]` instead and it is always `undefined`, so the join never
 * happens and the same pixels are painted by two ops.
 *
 * ⚠ The chevron's notch tip is at `(10, 10)` and a vertical line through it
 * enters at `y = 0`, crosses the tip, and leaves at `y = 20` without ever being
 * outside — the one shape in this file that produces two abutting intervals.
 * Every existing polygon test either misses the tip or runs horizontally.
 */
test("⚠⚠ a line through the chevron's notch TIP emits ONE run, not two", () => {
  const chevron = barPolygon("chevron", 0, 0, 100, 20)!;
  const runs = clipSegmentToPolygon([10, -10, 10, 30], chevron);
  assert.equal(runs.length, 1, `the run was split at the notch tip into ${runs.length} ops painting the same pixels`);
  assert.deepEqual(runs, [[10, 0, 10, 20]]);
});

/**
 * ⚠⚠ **THE ZERO-WIDTH TOLERANCE, TESTED AT EXACTLY ITS OWN VALUE.**
 * `if (t1 - t0 <= 1e-9) continue` drops an interval the segment merely touched.
 * `<` instead of `<=` keeps an interval of exactly `1e-9` — a sub-nanometre op
 * emitted into the page for every vertex a hatch line grazes.
 *
 * ✅ The crossing is EXACT, not near: a vertical polygon edge at `x = 1e-9`
 * against a horizontal segment from `(0,0)` to `(1,0)` gives `t === 1e-9`
 * exactly (verified 2026-09-08), because with `dx = 1`, `dy = 0` and a vertical
 * edge the parameter reduces to the edge's own `x`. The polygon lies to the LEFT
 * so the interval's midpoint is genuinely inside and only the tolerance decides.
 */
test("⚠⚠ an interval of exactly the tolerance is dropped, not drawn", () => {
  const left: [number, number][] = [[1e-9, -1], [1e-9, 1], [-10, 1], [-10, -1]];
  assert.deepEqual(clipSegmentToPolygon([0, 0, 1, 0], left), [], "a 1e-9-long interval was emitted as a drawing op");
  // The control: widen it past the tolerance and it IS drawn, so the assertion
  // above is about the boundary rather than about the polygon being missed.
  const wider: [number, number][] = [[1e-3, -1], [1e-3, 1], [-10, 1], [-10, -1]];
  assert.equal(clipSegmentToPolygon([0, 0, 1, 0], wider).length, 1, "the control — a real interval was dropped too");
});
