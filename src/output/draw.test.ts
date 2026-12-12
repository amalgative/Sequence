import { test } from "node:test";
import assert from "node:assert/strict";
import {
  arrowHead,
  clipOpsToRect,
  clipToRect,
  estimateTextWidth,
  fillOps,
  fitText,
  hatchLines,
  type DrawOp,
  type MeasureText,
  type Rect,
} from "./draw";

const rect: Rect = { x: 100, y: 50, w: 200, h: 80 };

test("text that fits comes back untouched", () => {
  const t = "Concrete pour";
  assert.equal(fitText(t, 10, estimateTextWidth(t, 10) + 1), t);
});

test("text that does not fit is truncated with an ellipsis, and the RESULT fits", () => {
  // The bug this guards is the obvious one: truncating to N characters and then
  // appending "…", which makes the string longer than the box it was cut for.
  const t = "Install mechanical services to level 4 riser";
  const width = 60;
  const cut = fitText(t, 10, width);
  assert.ok(cut.endsWith("…"));
  assert.ok(cut.length < t.length);
  assert.ok(estimateTextWidth(cut, 10) <= width, "the ellipsis is inside the budget, not beyond it");
});

test("a box too small for even an ellipsis draws nothing", () => {
  // A column of lone "…" tells the reader strictly less than blank space does.
  assert.equal(fitText("Anything", 10, 2), "");
  assert.equal(fitText("Anything", 10, 0), "");
  assert.equal(fitText("Anything", 10, -5), "");
});

test("⛔ draw.ts:399 — a ZERO-SIZE font in a zero-width box still draws nothing", () => {
  /**
   * ⛔⛔ **THE TRAP THAT KEPT THIS ROW OPEN.** `:399`'s mutant is
   * `maxWidth <= 0` → `maxWidth < 0`, and the test three lines above ALREADY
   * passes `maxWidth === 0`. It does not discriminate, because with `size: 10`
   * the ellipsis is 5.4px wide, so `w(ellipsis) > 0` and `:403` returns `""`
   * two lines later anyway. **The same answer by a different route.**
   *
   * ▶▶ **THE MISSING INGREDIENT IS `size === 0`, NOT `maxWidth`.** At size 0
   * every string measures 0, so `:401`'s `w(text) <= maxWidth` is `0 <= 0` and
   * the mutant returns the WHOLE STRING from a box with no width in it — a
   * label painted at zero point size, invisible on screen and overlapping
   * everything beside it in any consumer that substitutes a minimum size.
   *
   * ⚠ A degenerate font size is not hypothetical: a template scaled to fit a
   * tiny tile computes one.
   */
  assert.equal(fitText("hello", 0, 0), "", "a zero-width box returned text rather than nothing");
});

test("⛔ draw.ts:408 — a prefix that fits EXACTLY is kept, not thrown away", () => {
  /**
   * The binary search's own comparison: `w(prefix + ellipsis) <= maxWidth` →
   * `<`. They differ on exactly one input — a prefix whose measured width
   * EQUALS the budget — and a column sized to fit `n` characters is precisely
   * that input, so the mutant silently drops a character from every label in a
   * table whose columns were measured rather than guessed.
   *
   * ✅ **THE BOUNDARY IS COMPUTED WITH THE CODE'S OWN ESTIMATOR, so both sides
   * are the same float expression and the equality is exact by construction.**
   * There is no coincidence being hoped for.
   *
   * ⚠⚠ **REACHABLE IS NOT ENOUGH — THE SEARCH MUST ACTUALLY VISIT IT.** With
   * `text.length === 4` the first iteration is `lo = 0, hi = 4`, so
   * `mid = ceil(4 / 2) = 2` and `"ab…"` is the FIRST thing measured. That is
   * why the fixture is four characters and the budget is the width of the
   * two-character prefix: the boundary is not merely inside the range, it is
   * the search's opening move.
   *   pristine: `16.2 <= 16.2` → `lo = 2` → … → `"ab…"`
   *   mutant:   `16.2 < 16.2` is false → `hi = 1` → … → `"a…"`
   */
  const budget = estimateTextWidth("ab…", 10);
  assert.ok(estimateTextWidth("abcd", 10) > budget, "the control — the full string must NOT fit");
  assert.ok(estimateTextWidth("…", 10) <= budget, "the control — the ellipsis alone must fit");
  assert.equal(
    fitText("abcd", 10, budget),
    "ab…",
    "a prefix measuring exactly the budget was rejected, costing one character",
  );
});

test("a segment entirely inside the rect survives whole", () => {
  const seg = clipToRect(120, 60, 280, 120, rect);
  assert.deepEqual(seg, [120, 60, 280, 120]);
});

test("a segment entirely outside the rect is dropped", () => {
  assert.equal(clipToRect(0, 0, 50, 20, rect), null);
  assert.equal(clipToRect(400, 200, 500, 300, rect), null);
});

test("a crossing segment is clipped to the boundary", () => {
  // Horizontal, entering the left edge and leaving the right.
  const seg = clipToRect(0, 90, 400, 90, rect);
  assert.ok(seg);
  assert.equal(seg![0], 100);
  assert.equal(seg![2], 300);
  assert.equal(seg![1], 90);
});

test("hatching stays inside the rect it fills", () => {
  const lines = hatchLines(rect, { spacing: 8, stroke: "#000" });
  assert.ok(lines.length > 5, "a 200×80 box at 8px spacing is many lines");
  for (const l of lines) {
    for (const [x, y] of [
      [l.x1, l.y1],
      [l.x2, l.y2],
    ]) {
      assert.ok(x >= rect.x - 1e-6 && x <= rect.x + rect.w + 1e-6, `x ${x} escaped the rect`);
      assert.ok(y >= rect.y - 1e-6 && y <= rect.y + rect.h + 1e-6, `y ${y} escaped the rect`);
    }
  }
});

test("hatch phase is anchored to the page, so neighbouring bars line up", () => {
  // Two bars at different x, hatched identically. If the phase were anchored to
  // each rect's own origin, a run of progress-hatched bars would show a visible
  // seam at every bar boundary.
  const a = hatchLines({ x: 100, y: 50, w: 40, h: 20 }, { spacing: 10, stroke: "#000" });
  const b = hatchLines({ x: 140, y: 50, w: 40, h: 20 }, { spacing: 10, stroke: "#000" });
  assert.ok(a.length > 0 && b.length > 0);
  // Where the two boxes abut, the diagonal leaving one must be the diagonal
  // arriving at the other: same normal-offset lattice, so offsets are congruent.
  const offset = (l: { x1: number; y1: number }) => {
    const nx = -Math.sin(Math.PI / 4);
    const ny = Math.cos(Math.PI / 4);
    return l.x1 * nx + l.y1 * ny;
  };
  for (const l of [...a, ...b]) {
    const rem = Math.abs(offset(l) % 10);
    assert.ok(rem < 1e-6 || Math.abs(rem - 10) < 1e-6, "every hatch line sits on the same 10px lattice");
  }
});

test("a degenerate rect hatches to nothing rather than looping forever", () => {
  assert.deepEqual(hatchLines({ x: 0, y: 0, w: 0, h: 50 }, { spacing: 4, stroke: "#000" }), []);
  assert.deepEqual(hatchLines(rect, { spacing: 0, stroke: "#000" }), []);
  /**
   * ⛔ **THE ZERO-HEIGHT MIRROR, AND IT IS NOT REDUNDANT WITH THE ZERO-WIDTH
   * CASE ABOVE.** `:719`'s guard is three clauses on one line and the recorded
   * mutant weakens only the LAST of them: `rect.h <= 0` → `rect.h < 0`, so a
   * zero-height rect walks straight past it. ⚠ `clipToRect` is Liang-Barsky
   * and does NOT reject a segment against a zero-height box — it returns a
   * ZERO-LENGTH segment — so the mutant emits degenerate `line` ops rather
   * than nothing. A bar collapsed to a hairline by a fully zoomed-out
   * timescale is exactly this input.
   *
   * ⚠ The `spacing: 0` case above cannot stand in for it: that clause is the
   * FIRST of the three and is filed `equivalent` in its own right.
   */
  assert.deepEqual(
    hatchLines({ x: 100, y: 50, w: 40, h: 0 }, { spacing: 8, angleDeg: 45, stroke: "#000" }),
    [],
    "a zero-height rect hatched into degenerate zero-length lines",
  );
});

/* ── found by mutation, 2026-09-07 ─────────────────────────────────────────
 *
 * `arrowHead` had no test in THIS file at all — `svg.test.ts` imports it, and
 * every assertion there is about the `<polygon>` the SVG emitter writes. Three
 * rows survived behind that indirection.
 */

test("⛔ draw.ts:320 — TWO guards on one line, and they fail in opposite directions", () => {
  /**
   * ⛔⛔ **ONE LINE, TWO RECORDED MUTANTS, NO SHARED FIXTURE.** `:320` is
   * `if (points.length < 2 || size <= 0) return null;` and each clause is
   * mutated separately. An input that exercises one leaves the other agreeing
   * with the original, so **two assertions, and neither may be deleted as a
   * duplicate of the other.**
   */

  // `size <= 0` → `size < 0`. At size 0 the mutant falls through and builds a
  // triangle whose three vertices are the SAME POINT — a zero-area polygon
  // painted on top of the line's endpoint.
  assert.equal(
    arrowHead(
      [
        [0, 0],
        [10, 0],
      ],
      0,
    ),
    null,
    "a zero-size arrowhead must be no head at all, not three coincident points",
  );

  // `points.length < 2` → `points.length <= 2`, which throws away every
  // two-point polyline — the ordinary shape of a single link between two bars.
  // ⛔ `svg.test.ts`'s degenerate-segment fixture ALSO passes two points and
  // CANNOT catch this: there the pristine code reaches `null` through the
  // length check at `:326` while the mutant reaches it through the count check
  // at `:320`. Same observable, different cause. **The segment must be REAL.**
  const head = arrowHead(
    [
      [0, 0],
      [10, 0],
    ],
    10,
  );
  assert.ok(head, "a two-point polyline is a link between two bars and must still get a head");
  assert.deepEqual(head![0], [10, 0], "the tip is the polyline's end");
});

test("⛔ draw.ts:326 — a segment EXACTLY 1e-9 long is real and still gets a head", () => {
  /**
   * `len < 1e-9` → `len <= 1e-9`, so the boundary itself is the only input that
   * separates them.
   * ✅ **`Math.hypot(x, 0)` IS `|x|` EXACTLY — there is no rounding to hope
   * about here.** The fixture computes the boundary rather than approaching it:
   * a horizontal segment of length `1e-9` makes `len === 1e-9` bit for bit.
   *
   * ⚠ **The existing fixture in `svg.test.ts` is ONE VALUE away and cannot be
   * reused**: `[[5, 5], [5, 5]]` has length **0**, and `0 < 1e-9` and
   * `0 <= 1e-9` are both true. Right shape, wrong number.
   */
  assert.equal(Math.hypot(1e-9, 0), 1e-9, "the control — the boundary must be exact, not approached");
  const head = arrowHead(
    [
      [0, 0],
      [1e-9, 0],
    ],
    6,
  );
  assert.ok(head, "a segment exactly on the degeneracy threshold was treated as degenerate");
  assert.deepEqual(head![0], [1e-9, 0], "the tip is the polyline's end");

  // The control on the other side: genuinely coincident points still get none.
  assert.equal(
    arrowHead(
      [
        [5, 5],
        [5, 5],
      ],
      6,
    ),
    null,
  );
});

test("⛔ draw.ts:749 — the LAST hatch line, the one that lands exactly on `max`", () => {
  /**
   * `for (let d = first; d <= max; d += spacing)` → `d < max`, which drops the
   * final line whenever it falls exactly on the far edge of the projected
   * range. Every hatched bar then loses its last stripe and the fill stops
   * short of the boundary.
   *
   * ✅ **`angleDeg: 0` REMOVES THE TRIGONOMETRY ENTIRELY.** The normal is
   * `(-0, 1)`, so every corner projection is just its `y` coordinate: the range
   * is [50, 70], `first` is `ceil(50 / 10) * 10 = 50`, and the loop visits
   * 50, 60, 70. **Integers throughout — there is no float coincidence to rely
   * on.** The mutant stops at 60.
   */
  const lines = hatchLines(
    { x: 100, y: 50, w: 40, h: 20 },
    { spacing: 10, angleDeg: 0, stroke: "#000" },
  );
  assert.equal(lines.length, 3, "the hatch stopped one line short of the rect's far edge");
  assert.deepEqual(
    lines.map((l) => l.y1),
    [50, 60, 70],
    "the line lying exactly on the end of the range was dropped",
  );
});

test("⛔ draw.ts:544 — `inkOf` carries an opacity WHEN IT HAS ONE and does not invent the key when it has not", () => {
  /**
   * ⛔⛔ **ASSERTED ON THE DrawOp, NEVER THROUGH SVG, AND THE DIRECTION IS WHY.**
   * `...(opacity !== undefined ? { opacity } : {})` → `===` swaps the two cases:
   *   - with an opacity SET the op LOSES it — visible anywhere, including SVG;
   *   - with opacity ABSENT the op GAINS `opacity: undefined` — and `svg.ts`'s
   *     `attr()` drops `undefined` to `""`, so **the rendered string is
   *     byte-identical**. That half is invisible to every assertion made on
   *     output and is only observable on the op itself.
   * ▶▶ Hence `"opacity" in op`, on the ops a fill builder returns.
   */
  const hatch = { kind: "hatch" as const, color: "#003366", angleDeg: 45, spacing: 10, weight: 2 };
  const box: Rect = { x: 0, y: 0, w: 60, h: 30 };

  const faded = fillOps(box, hatch, { opacity: 0.5 }).filter((o) => o.op === "line");
  assert.ok(faded.length > 0, "the control — the hatch produced no line ops at all");
  for (const o of faded) {
    assert.equal(o.opacity, 0.5, "a faded hatch line was drawn at full strength");
  }

  const plain = fillOps(box, hatch).filter((o) => o.op === "line");
  assert.ok(plain.length > 0, "the control — the hatch produced no line ops at all");
  for (const o of plain) {
    assert.ok(
      !("opacity" in o),
      "an op with no opacity carries no `opacity` key — an explicit `undefined` is not the same object",
    );
  }
});

// ---------------------------------------------------------------------------
// §12.11 — fitting with real metrics rather than a flat average
// ---------------------------------------------------------------------------

/** A measurer where `W` is wide and `I` is narrow — what an average cannot see. */
const realish: MeasureText = (text, size, bold) =>
  [...text].reduce((w, c) => w + size * (c === "W" ? 1.0 : c === "I" ? 0.25 : 0.5), 0) *
  (bold ? 1.1 : 1);

test("⚠⚠ the flat estimator truncates narrow text that would have FIT", () => {
  // `estimateTextWidth` gives every character 0.54em, so a string of `I` measures
  // the same as a string of `W`. Against Liberation Sans that is +94% on the
  // first and −43% on the second: one truncates while there is room, the other
  // overflows its column.
  const narrow = "IIIIIIIIIIII";
  const room = 12 * 10 * 0.4; // comfortably fits the real width, not the estimate

  assert.ok(fitText(narrow, 10, room).endsWith("…"), "the control — the estimator truncates it");
  assert.equal(fitText(narrow, 10, room, realish), narrow, "real metrics still truncated it");
});

test("⚠ and it OVERFLOWS wide text, which the real measure refuses to", () => {
  const wide = "WWWWWWWWWW";
  const room = 10 * 10 * 0.6;
  assert.equal(fitText(wide, 10, room), wide, "the control — the estimator thinks it fits");
  assert.ok(fitText(wide, 10, room, realish).endsWith("…"), "real metrics let it overflow");
});

test("⚠ bold is measured as bold, or a header fits by a hair and then does not", () => {
  const s = "Task name";
  const room = realish(s, 10, false) + 0.5;
  assert.equal(fitText(s, 10, room, realish, false), s, "the control — it fits unbolded");
  assert.ok(
    fitText(s, 10, room, realish, true).endsWith("…"),
    "bold text was measured with the regular face and will overflow when drawn",
  );
});

test("no measurer means exactly the old behaviour", () => {
  // The fallback is not a degradation — it is what every label was fitted with
  // until 2026-08-19, so a caller without faces is no worse off than before.
  const t = "Install mechanical services to level 4 riser";
  assert.equal(fitText(t, 9, 60), fitText(t, 9, 60, estimateTextWidth));
});

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────────
 *
 * ⚠⚠ **AN OP DROPPED HERE IS SIMPLY ABSENT FROM THE PAGE.** `clipToRect` is the
 * last thing between a display list and a drawing, and it fails silently by
 * construction: nothing reports a culled op, and the page still opens.
 */

test("⚠⚠ an op sitting exactly ON the clip edge is kept, not culled", () => {
  // ⚠ Two mutants, both turning a strict comparison into an inclusive one:
  //
  //   `:477` `Math.max(...ys) < y0` → `<=`, so a polyline whose LOWEST point is
  //          exactly on the top edge is dropped entirely.
  //   `:489` `op.x > x1 || op.y > y1` → `>=`, so text on the right or bottom
  //          edge is dropped.
  //
  // ⚠⚠ **Every existing fixture here sits comfortably inside or comfortably
  // outside.** The boundary is the case that decides whether a bar touching the
  // edge of a tile survives the cut, and on a paginated plot that is every bar
  // at every tile seam.
  const rect: Rect = { x: 0, y: 0, w: 100, h: 100 };

  const onTopEdge = clipOpsToRect(
    [{ op: "polyline", points: [[10, 0], [50, -20]], stroke: "#000000", strokeWidth: 1 }] as DrawOp[],
    rect,
  );
  assert.equal(onTopEdge.length, 1, "a polyline touching the top edge was culled");

  const corners = clipOpsToRect(
    [
      { op: "text", x: 100, y: 50, text: "right edge", size: 10, family: "s", fill: "#000000" },
      { op: "text", x: 50, y: 100, text: "bottom edge", size: 10, family: "s", fill: "#000000" },
      { op: "text", x: 50, y: 50, text: "inside", size: 10, family: "s", fill: "#000000" },
    ] as DrawOp[],
    rect,
  );
  assert.equal(corners.length, 3, "text on the right or bottom edge was culled");

  // ⚠ The control on the other side, or "keep everything" would pass: genuinely
  // outside must still go.
  const outside = clipOpsToRect(
    [{ op: "text", x: 101, y: 50, text: "past it", size: 10, family: "s", fill: "#000000" }] as DrawOp[],
    rect,
  );
  assert.deepEqual(outside, [], "an op past the edge was kept");
});

/**
 * ⚠⚠ **`draw.ts:403` IS AN EQUIVALENT MUTANT — PROVEN, NOT ASSUMED.**
 * `if (w(ellipsis) > maxWidth) return ""` → `>=` changes nothing, because the
 * function ends `return lo === 0 ? "" : …`. At exactly the ellipsis's own width
 * the strict form falls through, the binary search finds room for no characters,
 * and `lo === 0` returns the same `""` the mutant returns early.
 *
 * ⚠ **The early return is an optimisation, not a decision** — the same shape as
 * `ics.ts:57`'s 75-octet guard, and worth recording for the same reason: a
 * session that reads `> ` versus `>=` on a truncation boundary will assume it
 * matters.
 *
 * ⚠⚠ **And the fixture that found this had its own arguments the wrong way
 * round.** `fitText(text, size, maxWidth)` puts SIZE before WIDTH; the first
 * draft passed a 5.4pt font in a 10px column and asserted against the answer to
 * a question nobody asked. It failed loudly only because the expected value was
 * pinned to a measured width rather than a round number.
 */

/* ── the clip boundary itself, one op kind at a time ───────────────────────
 *
 * ⚠⚠ **EIGHTEEN MUTANTS SURVIVED THIS FILE FOR ONE REASON: NO FIXTURE SAT ON
 * THE EDGE.** Every guard in `clipOpsToRect` is a strict comparison against
 * `x0`/`x1`/`y0`/`y1`, and every boundary mutant (`<`→`<=`, `>`→`>=`) differs
 * from the original on exactly ONE input — a coordinate EQUAL to the edge.
 * The suite was comfortably inside or comfortably outside everywhere, so the
 * mutants were invisible while the happy path stayed fully covered.
 *
 * The property, stated once for all five kinds:
 *   **an op lying EXACTLY ON the clip boundary is KEPT; one entirely OUTSIDE
 *   is CULLED.**
 *
 * ⛔ **Two mutant SHAPES live on `:476`/`:477` and they need DIFFERENT
 * fixtures.** The boundary shifts need an op FLUSH to the edge. The `max`/`min`
 * SWAPS (`Math.max(...xs) < x0` → `Math.min(...xs) < x0`, and
 * `Math.min(...xs) > x1` → `Math.max(...xs) > x1`) are untouched by a flush
 * fixture: they differ only when a polygon **STRADDLES** the edge, so its max
 * and min fall on opposite sides. Hence the separate straddling tests below —
 * deleting them silently reopens four rows while every other assertion here
 * still passes.
 *
 * ⚠ **Every assertion names WHICH op survived, never how many.** A count is
 * satisfiable by any other op in the fixture, and this repository has shipped
 * exactly that mistake. `OpSource.from` is inert in every backend, so it is
 * free to use as an identity tag here.
 *
 * ⚠ **Every culled case carries a CONTROL that the op was PRESENT BEFORE the
 * clip.** Otherwise "it is absent afterwards" also passes when it was never
 * there — the assertion would hold with `clipOpsToRect` returning `[]`.
 */

const CLIP_BOX: Rect = { x: 0, y: 0, w: 100, h: 100 };

/** The ids of the ops that survived the clip, in paint order. */
const kept = (ops: DrawOp[]): (string | undefined)[] => clipOpsToRect(ops, CLIP_BOX).map((o) => o.from);

/** The control: these ids really were handed to the clip in the first place. */
function wasSubmitted(ops: DrawOp[], ...ids: string[]): void {
  for (const id of ids) {
    assert.ok(
      ops.some((o) => o.from === id),
      `control failed: "${id}" was never in the input, so its absence afterwards proves nothing`,
    );
  }
}

test("draw.ts:460 — a rect CLAMPED to zero width or zero height is culled, one with area is kept", () => {
  // ⚠ This guard runs AFTER `clampX`/`clampY`, so it is about a CLAMPED
  // zero-area rect, not a raw one. A rect flush to the left edge clamps to zero
  // WIDTH while keeping its full height; the mirror case keeps its width and
  // loses its height. Both mutants (`nw <= 0` → `nw < 0`, `nh <= 0` → `nh < 0`)
  // let exactly one of those two through as a degenerate sliver.
  const ops: DrawOp[] = [
    // Right edge lands exactly on x0 → nw === 0, nh === 40.
    { from: "rect-flush-to-x0", op: "rect", x: -30, y: 20, w: 30, h: 40, fill: "#111111" },
    // Bottom edge lands exactly on y0 → nw === 40, nh === 0.
    { from: "rect-flush-to-y0", op: "rect", x: 20, y: -30, w: 40, h: 30, fill: "#222222" },
    // Fully outside on both axes → nw === 0 AND nh === 0.
    { from: "rect-fully-outside", op: "rect", x: -100, y: -100, w: 20, h: 20, fill: "#333333" },
    { from: "rect-inside", op: "rect", x: 10, y: 10, w: 20, h: 20, fill: "#444444" },
    { from: "rect-exactly-the-box", op: "rect", x: 0, y: 0, w: 100, h: 100, fill: "#555555" },
  ];
  wasSubmitted(ops, "rect-flush-to-x0", "rect-flush-to-y0", "rect-fully-outside");

  assert.deepEqual(
    kept(ops),
    ["rect-inside", "rect-exactly-the-box"],
    "a rect that clamps to zero width or zero height must be dropped, not emitted as a sliver",
  );
});

test("draw.ts:476 — a polygon whose extreme x sits exactly ON x0 or x1 is kept; one past the edge is culled", () => {
  const ops: DrawOp[] = [
    // max(xs) === x0 exactly: the polygon touches the left edge from outside.
    { from: "poly-max-x-on-x0", op: "polygon", points: [[-20, 40], [0, 40], [-10, 60]], fill: "#111111" },
    // min(xs) === x1 exactly: it touches the right edge from outside.
    { from: "poly-min-x-on-x1", op: "polygon", points: [[100, 40], [120, 40], [110, 60]], fill: "#222222" },
    // One pixel further out on each side — genuinely gone.
    { from: "poly-past-x0", op: "polygon", points: [[-30, 40], [-1, 40], [-20, 60]], fill: "#333333" },
    { from: "poly-past-x1", op: "polygon", points: [[101, 40], [130, 40], [120, 60]], fill: "#444444" },
  ];
  wasSubmitted(ops, "poly-past-x0", "poly-past-x1");

  assert.deepEqual(
    kept(ops),
    ["poly-max-x-on-x0", "poly-min-x-on-x1"],
    "a polygon touching x0 or x1 must survive and be clamped onto the edge, not dropped",
  );
});

test("⛔ draw.ts:476 — a polygon STRADDLING x0 or x1 is kept: max and min are on opposite sides and the wrong one decides", () => {
  // ⛔⛔ **THIS IS THE FIXTURE FAMILY A FLUSH TEST CANNOT REPLACE.** The two
  // max/min swaps at `:476` — `Math.max(...xs) < x0` → `Math.min(...xs) < x0`,
  // and `Math.min(...xs) > x1` → `Math.max(...xs) > x1` — agree with the
  // original on every polygon that lies wholly on one side of an edge. They
  // differ only when the polygon SPANS the edge, because that is the only
  // arrangement where max and min give different answers to "outside?".
  // A straddling bar is not an edge case on a tiled plot: it is every bar at
  // every tile seam, and under the mutant it vanishes from BOTH pages.
  const ops: DrawOp[] = [
    // min(xs) = -20 < x0 <= max(xs) = 30 — spans the LEFT edge.
    { from: "poly-straddling-x0", op: "polygon", points: [[-20, 40], [30, 40], [5, 60]], fill: "#111111" },
    // min(xs) = 70 <= x1 < max(xs) = 130 — spans the RIGHT edge.
    { from: "poly-straddling-x1", op: "polygon", points: [[70, 40], [130, 40], [100, 60]], fill: "#222222" },
    // The control: something that really is outside still goes.
    { from: "poly-wholly-past-x1", op: "polygon", points: [[110, 40], [130, 40], [120, 60]], fill: "#333333" },
  ];
  wasSubmitted(ops, "poly-wholly-past-x1");

  assert.deepEqual(
    kept(ops),
    ["poly-straddling-x0", "poly-straddling-x1"],
    "a polygon crossing the clip edge must be kept and clamped — it is on this tile as well as the next",
  );
});

test("draw.ts:477 — a polygon whose lowest y sits exactly ON y1 is kept; one past the edge is culled", () => {
  // ⚠ `Math.min(...ys) > y1` → `>= y1` differs from the original on exactly one
  // input: min(ys) EXACTLY y1. The STRADDLING mutant on this same line is a
  // different shape and lives in its own test below — do not fold them back
  // together, because one fixture does not cover both.
  const ops: DrawOp[] = [
    // min(ys) === y1 exactly: it touches the bottom edge from below.
    { from: "poly-min-y-on-y1", op: "polygon", points: [[40, 100], [60, 120], [50, 110]], fill: "#111111" },
    { from: "poly-past-y1", op: "polygon", points: [[40, 101], [60, 140], [50, 120]], fill: "#222222" },
  ];
  wasSubmitted(ops, "poly-past-y1");

  assert.deepEqual(
    kept(ops),
    ["poly-min-y-on-y1"],
    "a polygon touching y1 must survive; only one wholly below it is culled",
  );
});

test("⛔ draw.ts:477 — a polygon STRADDLING y1 is kept: max and min are on opposite sides and the wrong one decides", () => {
  // ⛔⛔ **THE Y MIRROR OF THE STRADDLING FIXTURE, AND IT IS ALSO IRREPLACEABLE.**
  // `Math.min(...ys) > y1` → `Math.max(...ys) > y1` agrees with the original on
  // every polygon lying wholly above or wholly below y1. It differs ONLY here,
  // where min(ys) = 70 is inside the box and max(ys) = 130 is past the bottom
  // edge — the arrangement of a bar cut by a horizontal tile seam.
  const ops: DrawOp[] = [
    { from: "poly-straddling-y1", op: "polygon", points: [[40, 70], [60, 130], [50, 90]], fill: "#111111" },
    { from: "poly-wholly-past-y1", op: "polygon", points: [[40, 110], [60, 140], [50, 120]], fill: "#222222" },
  ];
  wasSubmitted(ops, "poly-wholly-past-y1");

  assert.deepEqual(
    kept(ops),
    ["poly-straddling-y1"],
    "a polygon crossing y1 must be kept and clamped — it is on this tile as well as the next",
  );
});

test("draw.ts:485 — a circle centred exactly ON any of the four edges is kept; one pixel past any edge is culled", () => {
  // ⚠ A circle is kept whole or dropped whole — a milestone diamond is never
  // squashed against the seam — so its centre landing on the edge is the single
  // input that separates all four boundary mutants from the original.
  const ops: DrawOp[] = [
    { from: "circle-cx-on-x0", op: "circle", cx: 0, cy: 50, r: 4, fill: "#111111" },
    { from: "circle-cx-on-x1", op: "circle", cx: 100, cy: 50, r: 4, fill: "#222222" },
    { from: "circle-cy-on-y0", op: "circle", cx: 50, cy: 0, r: 4, fill: "#333333" },
    { from: "circle-cy-on-y1", op: "circle", cx: 50, cy: 100, r: 4, fill: "#444444" },
    { from: "circle-past-x0", op: "circle", cx: -1, cy: 50, r: 4, fill: "#555555" },
    { from: "circle-past-x1", op: "circle", cx: 101, cy: 50, r: 4, fill: "#666666" },
    { from: "circle-past-y0", op: "circle", cx: 50, cy: -1, r: 4, fill: "#777777" },
    { from: "circle-past-y1", op: "circle", cx: 50, cy: 101, r: 4, fill: "#888888" },
  ];
  wasSubmitted(ops, "circle-past-x0", "circle-past-x1", "circle-past-y0", "circle-past-y1");

  assert.deepEqual(
    kept(ops),
    ["circle-cx-on-x0", "circle-cx-on-x1", "circle-cy-on-y0", "circle-cy-on-y1"],
    "a circle centred on an edge belongs to this tile; only one past the edge belongs to the next",
  );
});

test("draw.ts:489 — a text anchor exactly ON any of the four edges is kept; one pixel past any edge is culled", () => {
  const ops: DrawOp[] = [
    { from: "text-x-on-x0", op: "text", x: 0, y: 50, text: "left edge", size: 10, family: "s", fill: "#000000" },
    { from: "text-y-on-y0", op: "text", x: 50, y: 0, text: "top edge", size: 10, family: "s", fill: "#000000" },
    { from: "text-x-on-x1", op: "text", x: 100, y: 50, text: "right edge", size: 10, family: "s", fill: "#000000" },
    { from: "text-y-on-y1", op: "text", x: 50, y: 100, text: "bottom edge", size: 10, family: "s", fill: "#000000" },
    { from: "text-past-x0", op: "text", x: -1, y: 50, text: "past left", size: 10, family: "s", fill: "#000000" },
    { from: "text-past-y0", op: "text", x: 50, y: -1, text: "past top", size: 10, family: "s", fill: "#000000" },
    { from: "text-past-x1", op: "text", x: 101, y: 50, text: "past right", size: 10, family: "s", fill: "#000000" },
    { from: "text-past-y1", op: "text", x: 50, y: 101, text: "past bottom", size: 10, family: "s", fill: "#000000" },
  ];
  wasSubmitted(ops, "text-past-x0", "text-past-y0", "text-past-x1", "text-past-y1");

  assert.deepEqual(
    kept(ops),
    ["text-x-on-x0", "text-y-on-y0", "text-x-on-x1", "text-y-on-y1"],
    "a label anchored on the tile seam must print on this tile, not be dropped by both",
  );
});

test("draw.ts:495 — an image anchored exactly ON any of the four edges is kept; one pixel past any edge is culled", () => {
  // ⚠ The image guard is a byte-for-byte copy of the text guard two cases
  // above it, so it needs its OWN fixture: killing the text mutants says
  // nothing at all about this line. That is why the record carries these four
  // rows separately, at `occ: 1` of the same source text.
  const ops: DrawOp[] = [
    { from: "image-x-on-x0", op: "image", x: 0, y: 50, w: 10, h: 10, src: "a.png" },
    { from: "image-y-on-y0", op: "image", x: 50, y: 0, w: 10, h: 10, src: "b.png" },
    { from: "image-x-on-x1", op: "image", x: 100, y: 50, w: 10, h: 10, src: "c.png" },
    { from: "image-y-on-y1", op: "image", x: 50, y: 100, w: 10, h: 10, src: "d.png" },
    { from: "image-past-x0", op: "image", x: -1, y: 50, w: 10, h: 10, src: "e.png" },
    { from: "image-past-y0", op: "image", x: 50, y: -1, w: 10, h: 10, src: "f.png" },
    { from: "image-past-x1", op: "image", x: 101, y: 50, w: 10, h: 10, src: "g.png" },
    { from: "image-past-y1", op: "image", x: 50, y: 101, w: 10, h: 10, src: "h.png" },
  ];
  wasSubmitted(ops, "image-past-x0", "image-past-y0", "image-past-x1", "image-past-y1");

  assert.deepEqual(
    kept(ops),
    ["image-x-on-x0", "image-y-on-y0", "image-x-on-x1", "image-y-on-y1"],
    "a logo anchored on the page edge is kept whole; only one past the edge is dropped",
  );
});
