import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultHeaderAlign, headerAnchor, headerBandHeight, headerTextRoom } from "./headerAngle";

test("§12.7 — at 0° a header is bounded by its COLUMN WIDTH", () => {
  assert.equal(headerTextRoom(0, 120, 400), 120);
  // The band cannot constrain a level header: it consumes no height beyond its line.
  assert.equal(headerTextRoom(0, 120, 5), 120);
});

test("§12.7 — at 90° it is bounded by the BAND HEIGHT instead", () => {
  assert.equal(headerTextRoom(90, 120, 400), 400);
  // …and the column stops constraining it entirely, which is the whole point:
  // a vertical header in a 20px column may still say "Predecessors".
  assert.equal(headerTextRoom(90, 20, 400), 400);
});

test("⚠⚠ between them BOTH bounds apply, and taking either alone is the bug", () => {
  // Using only the column lets a steep header run off the top of the page;
  // using only the band truncates a shallow one that had room to spare.
  const width = 100;
  const band = 100;

  // 60°: the band binds — 100/cos60 = 200 across, but 100/sin60 ≈ 115 up.
  const steep = headerTextRoom(60, width, band);
  assert.ok(Math.abs(steep - band / Math.sin(Math.PI / 3)) < 0.01, `got ${steep}`);
  assert.ok(steep < width / Math.cos(Math.PI / 3), "the column bound was taken when the band was tighter");

  // 30°: the column binds — 100/cos30 ≈ 115 across, but 100/sin30 = 200 up.
  const shallow = headerTextRoom(30, width, band);
  assert.ok(Math.abs(shallow - width / Math.cos(Math.PI / 6)) < 0.01, `got ${shallow}`);
});

test("⚠ nothing jumps as the angle is dragged through 0 or 90", () => {
  // §12.7 allows ANY angle, so the ends must be limits rather than special cases.
  const near0 = headerTextRoom(0.05, 120, 400);
  assert.ok(Math.abs(near0 - headerTextRoom(0, 120, 400)) < 1, `0.05° gave ${near0}`);
  const near90 = headerTextRoom(89.95, 120, 400);
  assert.ok(Math.abs(near90 - headerTextRoom(90, 120, 400)) < 5, `89.95° gave ${near90}`);
});

test("out-of-range angles are clamped, never inverted", () => {
  assert.equal(headerTextRoom(-30, 120, 400), headerTextRoom(0, 120, 400));
  assert.equal(headerTextRoom(120, 120, 400), headerTextRoom(90, 120, 400));
});

test("§12.7 — the band GROWS with the angle, or rotation buys nothing", () => {
  const texts = [200, 150, 90];
  const cols = [80, 80, 80];
  const level = headerBandHeight(0, texts, cols, 14, 300);
  const diagonal = headerBandHeight(45, texts, cols, 14, 300);
  const vertical = headerBandHeight(90, texts, cols, 14, 300);

  assert.equal(level, 14, "a level header is one line tall whatever it says");
  assert.ok(diagonal > level, "the band did not grow for a diagonal header");
  assert.ok(vertical > diagonal, "the band did not grow further for a vertical one");
});

test("⚠ the band is capped, and never shorter than a line", () => {
  // A stated maximum, or one long header turns the sheet into a header.
  assert.equal(headerBandHeight(90, [10_000], [80], 14, 120), 120);
  // And a shallow angle must not collapse the row to nothing.
  assert.ok(headerBandHeight(3, [200], [80], 14, 300) >= 14);
});

test("⚠⚠ the band is sized to the TRUNCATED text, not the natural width", () => {
  // A header longer than its bound is cut to fit, so sizing the band to the
  // untruncated text leaves a strip of empty paper above every header.
  const narrow = headerBandHeight(90, [10_000], [80], 14, 200);
  const modest = headerBandHeight(90, [150], [80], 14, 200);
  assert.ok(narrow > modest, "the control — a longer header does need more band");
  // At 45° the column also bounds it, so a 10,000px header cannot claim 10,000px
  // of band: `headerTextRoom` caps it first.
  const capped = headerBandHeight(45, [10_000], [80], 14, 5000);
  const bound = headerTextRoom(45, 80, 5000) * Math.sin(Math.PI / 4);
  assert.ok(capped <= bound + 14, `band ${capped} exceeds the text's own bound ${bound}`);
});

test("⚠ a rotated header is anchored at the BOTTOM of its band", () => {
  // It reads bottom-to-top, so the text ascends away from the cell it labels.
  // Anchoring at the top leaves the far end nowhere near its own column.
  const level = headerAnchor({ angleDeg: 0, columnX: 100, columnWidth: 80, bandTop: 10, bandHeight: 40, pad: 4, align: "start", textLength: 0 });
  assert.equal(level.y, 30, "a level header sits on the band's middle");

  const turned = headerAnchor({ angleDeg: 90, columnX: 100, columnWidth: 80, bandTop: 10, bandHeight: 40, pad: 4, align: "start", textLength: 0 });
  assert.equal(turned.y, 46, "a rotated header did not anchor at the band's foot");
});

test("⚠⚠ §12.7 — a rotated header CLEARS the column rule", () => {
  // The defect this clause was written for: the rule is drawn AT `columnX`, a
  // rotated header's baseline runs along it, and the line came out struck
  // through the glyphs. Found by looking at the raster, not by any assertion.
  const x = 100;
  const start = headerAnchor({ angleDeg: 90, columnX: x, columnWidth: 80, bandTop: 10, bandHeight: 40, pad: 4, align: "start", textLength: 0 });
  const level = headerAnchor({ angleDeg: 0, columnX: x, columnWidth: 80, bandTop: 10, bandHeight: 40, pad: 4, align: "start", textLength: 0 });
  /**
   * ⚠ Compared against the LEVEL header, not against the rule's own x. A first
   * version asserted `start.x > x`, which is true of the buggy position too —
   * `columnX + pad` is greater than `columnX`. A rotated run's glyphs hang to one
   * side of its baseline, so it needs MORE clearance than a level one, and that
   * difference is the thing being tested.
   */
  assert.ok(
    start.x > level.x,
    `a rotated "start" header is no further from the rule than a level one (${start.x} vs ${level.x})`,
  );
});

test("§12.7 — alignment places the header across its column", () => {
  const x = 100;
  const w = 80;
  const box = { columnX: x, columnWidth: w, bandTop: 10, bandHeight: 40, pad: 4, textLength: 0 };
  const mid = headerAnchor({ ...box, angleDeg: 90, align: "middle" });
  const end = headerAnchor({ ...box, angleDeg: 90, align: "end" });
  const start = headerAnchor({ ...box, angleDeg: 90, align: "start" });
  assert.ok(start.x < mid.x && mid.x < end.x, "the three alignments are not in order");
  // …and none of them lands on either rule.
  assert.ok(end.x < x + w, `an "end" header overruns its own column at ${end.x}`);
});

/**
 * ⚠⚠ **The defect this replaced, and it was found by RASTERISING a plot.** The
 * rotated branch placed the run's START at the aligned position, so on the demo
 * programme at 45° "Total flo…" ran 32px into a 92px neighbour and "Start" sat
 * wholly in the right half of a column it was supposedly centred in. Every test
 * above passed throughout, because all of them exercise 90°, where the extent is
 * zero and the two placements agree.
 */
test("⚠⚠ §12.7 — a rotated header stays INSIDE its own column", () => {
  const x = 100;
  const w = 200;
  const pad = 4;
  // Long enough that its horizontal extent is most of the column: the case that
  // overhung. `headerTextRoom` is what a caller would have bounded it by.
  const textLength = headerTextRoom(45, w - 2 * pad, 1000);
  const cos = Math.cos(Math.PI / 4);
  for (const align of ["start", "middle", "end"] as const) {
    const at = headerAnchor({
      angleDeg: 45,
      columnX: x,
      columnWidth: w,
      bandTop: 10,
      bandHeight: 200,
      pad,
      align,
      textLength,
    });
    assert.ok(at.x >= x, `"${align}": the run starts left of its own column, at ${at.x}`);
    const rightEnd = at.x + textLength * cos;
    assert.ok(
      rightEnd <= x + w,
      `"${align}": the run ends ${(rightEnd - (x + w)).toFixed(1)}px past its column's right rule`,
    );
  }
});

test("⚠⚠ §12.7 — the SPARE width goes where the alignment says", () => {
  // "The alignment is where the room it does not need goes." A short header has
  // room to spare in every direction; only the alignment decides which way.
  const x = 100;
  const w = 200;
  const cos = Math.cos(Math.PI / 4);
  const textLength = 40;
  const box = { columnX: x, columnWidth: w, bandTop: 10, bandHeight: 200, pad: 4, textLength };
  const gaps = (align: "start" | "middle" | "end") => {
    const at = headerAnchor({ ...box, angleDeg: 45, align });
    return { left: at.x - x, right: x + w - (at.x + textLength * cos) };
  };
  const start = gaps("start");
  const middle = gaps("middle");
  const end = gaps("end");

  assert.ok(start.left < middle.left && middle.left < end.left, "the three alignments are not in order");
  // ⚠ The substance: `start` puts nearly all the spare width on the RIGHT and
  // `end` nearly all of it on the LEFT. The broken version failed this — it sent
  // the spare left in every case, so `start` and `middle` differed by a constant
  // and neither depended on how long the text was.
  assert.ok(start.right > start.left * 5, `"start" left ${start.right.toFixed(1)}px on the right`);
  assert.ok(end.left > end.right * 5, `"end" left ${end.left.toFixed(1)}px on the left`);
  assert.ok(
    Math.abs(middle.left - middle.right) < 8,
    `"middle" is not centred: ${middle.left.toFixed(1)} left against ${middle.right.toFixed(1)} right`,
  );
});

test("⚠ nothing JUMPS sideways as the angle is dragged off 0", () => {
  // The module's own header promises the ends are limits rather than special
  // cases, and the horizontal placement was the one thing that was not: the
  // half-body shift that clears the column rule was a constant, so a header
  // moved sideways by the whole of it the instant the angle stopped being zero.
  const box = { columnX: 100, columnWidth: 200, bandTop: 10, bandHeight: 200, pad: 4, textLength: 40 };
  const level = headerAnchor({ ...box, angleDeg: 0, align: "start" });
  const nudged = headerAnchor({ ...box, angleDeg: 0.05, align: "start" });
  assert.ok(
    Math.abs(nudged.x - level.x) < 0.5,
    `0.05° moved the header ${Math.abs(nudged.x - level.x).toFixed(2)}px sideways`,
  );
});

test("⚠ a LEVEL header uses the text op's own anchor, a rotated one does not", () => {
  // For rotated text the anchor runs ALONG the baseline, which is the vertical —
  // so `middle` there would centre the header's LENGTH in the band and leave a
  // long one hanging off the top.
  assert.equal(headerAnchor({ angleDeg: 0, columnX: 100, columnWidth: 80, bandTop: 10, bandHeight: 40, pad: 4, align: "middle", textLength: 0 }).anchor, "middle");
  assert.equal(headerAnchor({ angleDeg: 0, columnX: 100, columnWidth: 80, bandTop: 10, bandHeight: 40, pad: 4, align: "end", textLength: 0 }).anchor, "end");
  assert.equal(headerAnchor({ angleDeg: 90, columnX: 100, columnWidth: 80, bandTop: 10, bandHeight: 40, pad: 4, align: "middle", textLength: 0 }).anchor, "start");
});

test("§12.7 — the default alignment depends on the ANGLE", () => {
  // A level header starts at the leading edge, where it sits over the cells it
  // names; a rotated one is centred. One default for both makes one wrong.
  assert.equal(defaultHeaderAlign(0), "start");
  assert.equal(defaultHeaderAlign(45), "middle");
  assert.equal(defaultHeaderAlign(90), "middle");
});

/**
 * ⛔⛔ **THE `< 1e-6` GUARDS ARE REACHABLE, AND "AN EXACT-FLOAT COINCIDENCE" IS
 * THE WRONG REASON TO REFUSE THEM.** Five sites in this module compare `sin` or
 * `cos` against `1e-6`, and `<` differs from `<=` only where the value is
 * EXACTLY `1e-6`. That is the shape this record has refused three times before
 * and been wrong every time. The question is not whether a float lands there by
 * chance — it is whether a TEST CAN COMPUTE THE INPUT.
 *
 * ▶▶ **It can.** `Math.sin(rad(EPS_ANGLE))` is exactly `1e-6`, found by binary
 * search over doubles (2026-09-08) and asserted below rather than assumed. The
 * angle round-trips through its own decimal literal, so it survives being
 * written down.
 *
 * ⚠⚠ **`cos` IS THE OPPOSITE, AND IT WAS MEASURED TOO.** No double angle gives
 * `Math.cos(rad(a)) === 1e-6`: either side of the crossing the representable
 * values are `1.00000000042e-6` and `9.99999999979e-7`, which step straight over
 * it. So `headerTextRoom`'s `cos < 1e-6` cannot be separated from `<=` through
 * this path at all — recorded as `equivalent` on that measurement, not on a
 * guess about floats.
 */
const EPS_ANGLE = 0.000057295779513091865;

test("⚠⚠ the control — EPS_ANGLE really does put sin EXACTLY on the 1e-6 boundary", () => {
  // Without this every assertion below is about some arbitrary small angle.
  const sin = Math.sin((Math.min(90, Math.max(0, EPS_ANGLE)) * Math.PI) / 180);
  assert.equal(sin, 1e-6, "EPS_ANGLE no longer lands on the guard; re-derive it before reading failures below");
  assert.equal(sin < 1e-6, false, "the guard's own comparison must be FALSE here — that is what `<` and `<=` disagree about");
});

test("⚠⚠ §12.7 — exactly on the level threshold a header is ROTATED, not level", () => {
  // `defaultHeaderAlign`: `sin < 1e-6 ? "start" : "middle"`. At the boundary the
  // guard is false, so the header is rotated and centres.
  assert.equal(defaultHeaderAlign(EPS_ANGLE), "middle", "a header exactly ON the threshold was treated as level");
  // The controls either side, or the assertion above says nothing about the boundary.
  assert.equal(defaultHeaderAlign(0), "start");
  assert.equal(defaultHeaderAlign(45), "middle");
});

test("⚠⚠ §12.7 — exactly on the threshold the ANCHOR takes the rotated branch", () => {
  // `headerAnchor`: `const level = sin < 1e-6`. The two branches put `y` in
  // different places — a level run is centred in the band, a rotated one sits at
  // its BOTTOM — so `y` is what tells them apart.
  const at = headerAnchor({
    angleDeg: EPS_ANGLE, columnX: 0, columnWidth: 100,
    bandTop: 0, bandHeight: 40, pad: 4, align: "start", textLength: 10,
  });
  assert.equal(at.y, 40 - 4, "a header exactly ON the threshold was anchored as LEVEL (centred), not rotated");
  const level = headerAnchor({
    angleDeg: 0, columnX: 0, columnWidth: 100,
    bandTop: 0, bandHeight: 40, pad: 4, align: "start", textLength: 10,
  });
  assert.equal(level.y, 20, "the control — a genuinely level header is centred in its band");
});

test("⚠⚠ §12.7 — exactly on the threshold the BAND bound still applies", () => {
  /**
   * `headerBandHeight`: `if (sin < 1e-6) return lineHeight`. At the boundary the
   * guard is false, so the function goes on to compute — and its LAST line caps
   * the answer at `bandMax`. ⚠ The two readings only part when `bandMax` is
   * BELOW `lineHeight`: the early return ignores the cap, the computed path
   * honours it. That case is already this file's `the band is capped` scenario.
   */
  assert.equal(headerBandHeight(EPS_ANGLE, [50], [100], 12, 5), 5, "the band cap was skipped by an early return at the threshold");
  assert.equal(headerBandHeight(0, [50], [100], 12, 5), 12, "the control — a genuinely level header takes the early return");
});

test("⚠⚠ §12.7 — exactly on the threshold the BAND still bounds the text room", () => {
  /**
   * `headerTextRoom`: `sin < 1e-6 ? Infinity : bandMax / sin`. At the boundary
   * the vertical bound is REAL, not infinite. ⚠ It only shows on geometry where
   * `bandMax / 1e-6` is the smaller of the two bounds — an enormous column
   * against a shallow band — because otherwise the width bound wins under both
   * readings and the answer is the same.
   */
  assert.equal(headerTextRoom(EPS_ANGLE, 2e6, 1), 1e6, "the vertical bound went to Infinity exactly ON the threshold");
  assert.equal(headerTextRoom(0, 2e6, 1), 2e6, "the control — at a genuinely level angle the band does not constrain");
});

test("⚠ when NEITHER bound constrains, the room falls back to the column width", () => {
  /**
   * `headerTextRoom`'s final `Number.isFinite(room) ? … : Math.max(0, columnWidth)`.
   * ⚠⚠ With finite inputs this branch is UNREACHABLE: `room` is `min(byWidth,
   * byBand)` and at every angle at least one of them is finite — at 0° the width
   * bound is, at 90° the band bound is. It is a defensive arm, and an infinite
   * bound is the only thing that reaches it. `Math.min(0, …)` there would return
   * ZERO room and silently truncate every header away.
   */
  assert.equal(headerTextRoom(45, Infinity, Infinity), Infinity, "an unconstrained header was given zero room");
  assert.equal(headerTextRoom(45, 100, Infinity), 100 / Math.cos(Math.PI / 4), "the control — one finite bound is still honoured");
});
