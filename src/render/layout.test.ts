import { test } from "node:test";
import assert from "node:assert/strict";
import {
  barGeometry,
  BAR_INSET,
  DEFAULT_ROW_HEIGHT,
  clampRowHeight,
  lineAt,
  rowHeightFor,
  rowMetrics,
  ROW_HEIGHT_MAX,
  ROW_HEIGHT_MIN,
  HEADER_HEIGHT,
  MAX_HEADER_HEIGHT,
  screenHeaderHeight,
} from "./layout";

test("with no override a bar sits exactly where it always did", () => {
  // ⚠ The compatibility control. This function replaced two inline copies of
  // `y + BAR_INSET` / `DEFAULT_ROW_HEIGHT - BAR_INSET * 2`; if it disagrees with them,
  // every bar and every drag target on an unruled sheet moves.
  const g = barGeometry(100, DEFAULT_ROW_HEIGHT);
  assert.equal(g.top, 100 + BAR_INSET);
  assert.equal(g.height, DEFAULT_ROW_HEIGHT - BAR_INSET * 2);
});

test("a shorter bar is CENTRED in its row, not pinned to the top", () => {
  // ⚠ A FRACTION now, not pixels — a page row and a screen row are different
  // scales, so a pixel height that looked right on screen printed as a hairline.
  const g = barGeometry(100, DEFAULT_ROW_HEIGHT, 0.5);
  assert.equal(g.height, DEFAULT_ROW_HEIGHT * 0.5);
  // The row's own centre line is unmoved, which keeps a mixed-height sheet
  // reading as one baseline.
  assert.equal(g.top + g.height / 2, 100 + DEFAULT_ROW_HEIGHT / 2);
});

test("⚠ a bar taller than its row is ALLOWED, and the ROW grows to fit it", () => {
  // The user is not limited in height. What must not happen is a bar
  // overdrawing its neighbours while the grid beside it keeps drawing 26px
  // rows — so the row grows and the two panels stay aligned.
  assert.equal(rowHeightFor(26, 1.5), 39);
  assert.equal(rowHeightFor(26, 3), 78);

  // Inside its OWN grown row the bar fills it rather than escaping.
  const grown = rowHeightFor(26, 1.5);
  const g = barGeometry(0, grown, 1.5);
  assert.ok(g.top >= -0.001, "the bar escaped upward");
  assert.ok(g.top + g.height <= grown + 0.001, "the bar escaped downward");
});

test("a fraction at or below 1 leaves the row alone", () => {
  // The control for the rule above: only a bar that cannot fit may resize a row.
  assert.equal(rowHeightFor(26, 0.5), 26);
  assert.equal(rowHeightFor(26, 1), 26);
  assert.equal(rowHeightFor(26, undefined), 26);
});

test("junk never collapses a row or a bar", () => {
  // §3.5's rules are data (invariant 5) — a fraction can arrive from an import
  // or a hand-edited file.
  for (const f of [0, -2, Number.NaN]) {
    assert.equal(rowHeightFor(26, f), 26, `row collapsed at ${f}`);
    assert.ok(barGeometry(0, 26, f).height >= 1, `bar collapsed at ${f}`);
  }
});

test("a bar scales with the ROW when the row height changes (§6.2)", () => {
  // ⚠ The control for row height being adjustable at all: with no explicit bar
  // height, the bar must follow its row rather than staying at the default.
  const tall = barGeometry(0, 60);
  const short = barGeometry(0, 18);
  assert.ok(tall.height > short.height, "the bar ignored its row's height");
  assert.equal(tall.top + tall.height / 2, 30, "and stays centred in the taller row");
  assert.equal(short.top + short.height / 2, 9);
});

test("a bar never escapes a SHORT row either", () => {
  // A full-height bar in a row shrunk to the minimum still fits it exactly.
  const g = barGeometry(0, ROW_HEIGHT_MIN, 1);
  assert.equal(g.height, ROW_HEIGHT_MIN);
  assert.equal(g.top, 0);
});

test("⚠ rowMetrics/lineAt replace `i * h` and `y / h` once rows differ", () => {
  // Uniform rows made both a division. With a grown row in the middle, a
  // division puts a click on the wrong task — the failure this module exists to
  // prevent, one level down from the grid/Gantt split.
  const m = rowMetrics([26, 39, 26]);
  assert.deepEqual(m.offsets, [0, 26, 65, 91]);
  assert.equal(m.total, 91);

  assert.equal(lineAt(m, 0), 0);
  assert.equal(lineAt(m, 25), 0);
  assert.equal(lineAt(m, 26), 1, "the boundary belongs to the row it starts");
  assert.equal(lineAt(m, 64), 1);
  assert.equal(lineAt(m, 65), 2);
  // Clamped rather than out of range — a pointer past the last row is common.
  assert.equal(lineAt(m, 9999), 2);
  assert.equal(lineAt(m, -5), 0);
  assert.equal(lineAt(rowMetrics([]), 10), 0, "an empty sheet must not throw");
});

test("row height is clamped, and junk falls back rather than collapsing the sheet", () => {
  assert.equal(clampRowHeight(30), 30);
  assert.equal(clampRowHeight(2), ROW_HEIGHT_MIN);
  assert.equal(clampRowHeight(500), ROW_HEIGHT_MAX);
  assert.equal(clampRowHeight(26.4), 26, "whole pixels — a fractional row blurs every border");
  // ⚠ NaN reaching this would make every row NaN tall and the sheet vanish.
  assert.equal(clampRowHeight(Number.NaN), DEFAULT_ROW_HEIGHT);
});


// ---------------------------------------------------------------------------
// §12.7's header band, on screen
// ---------------------------------------------------------------------------

const col = (name: string, width = 90, headerAngle?: number) => ({ name, width, headerAngle });

test("§12.7 — a level sheet's band is EXACTLY what it always was", () => {
  // The compatibility control. Every sheet in existence has no angles on it, and
  // this function now decides the height of both panels' headers: if it returns
  // anything but 40 for them, the whole product's header strip moves.
  assert.equal(screenHeaderHeight([col("Task name", 240), col("Duration")]), HEADER_HEIGHT);
  assert.equal(screenHeaderHeight([]), HEADER_HEIGHT);
  // ⚠ An explicit 0 is a CHOICE, not an absent value, and must not grow it either.
  assert.equal(screenHeaderHeight([col("Task name", 240, 0)]), HEADER_HEIGHT);
});

test("§12.7 — the band GROWS with the angle, or the rotation buys nothing on screen", () => {
  const long = [col("% Complete (Duration)", 60)];
  const level = screenHeaderHeight(long.map((c) => ({ ...c, headerAngle: 0 })));
  const diagonal = screenHeaderHeight(long.map((c) => ({ ...c, headerAngle: 45 })));
  const vertical = screenHeaderHeight(long.map((c) => ({ ...c, headerAngle: 90 })));
  assert.equal(level, HEADER_HEIGHT);
  assert.ok(diagonal > level, `45° gave ${diagonal}, no taller than a level band`);
  assert.ok(vertical > diagonal, `90° gave ${vertical} against 45°'s ${diagonal}`);
});

test("⚠ the band is capped, and the cap is stated", () => {
  // §12.7: "to a stated maximum". Without it one pathological column name turns
  // the working view into a header with a sheet underneath.
  const absurd = screenHeaderHeight([col("x".repeat(400), 60, 90)]);
  assert.equal(absurd, MAX_HEADER_HEIGHT);
});

test("⚠⚠ ONE angled column grows the band for the whole sheet", () => {
  // The grid and the Gantt share one band, so it is the sheet's maximum angle
  // that decides it — not each column's own. A band sized per column is not a
  // band, and the panel that guessed differently would misalign every row.
  const mixed = [col("Task name", 240), col("% Complete (Duration)", 60, 90), col("Owner")];
  assert.ok(
    screenHeaderHeight(mixed) > HEADER_HEIGHT,
    "a sheet with one vertical column kept a level band",
  );
});

test("⚠ nothing JUMPS as an angle is dragged off 0", () => {
  // §12.7 allows any angle in the range, so 0 must be a limit rather than a
  // special case — here as much as in the geometry it calls.
  const near = screenHeaderHeight([col("% Complete (Duration)", 60, 0.05)]);
  assert.equal(near, HEADER_HEIGHT, `0.05° gave ${near}, against a level band's ${HEADER_HEIGHT}`);
});


test("⚠⚠ the band is sized by the INJECTED measurer, not the estimator", () => {
  // The estimator is wrong in both directions for the screen's bold 11px stack —
  // 21% narrow for "Owner", 17% wide for "Total float" — so the app passes the
  // browser's own metrics. A parameter that is accepted and ignored would leave
  // the shipped band sized by the wrong numbers, silently, with this file green.
  const cols = [col("% Complete (Duration)", 60, 90)];
  const byEstimate = screenHeaderHeight(cols);
  const byDouble = screenHeaderHeight(cols, (t, size) => t.length * size * 1.08);
  assert.ok(
    byDouble > byEstimate,
    `a measurer reporting twice the width gave the same band (${byDouble} vs ${byEstimate})`,
  );
});

test("⚠ the header is measured BOLD, because it is drawn bold", () => {
  // Bold advances are not the regular ones. A header measured with the regular
  // face fits by a hair and then overflows when drawn — the failure `summaryRow`
  // already produced once in the plotter.
  let sawBold: boolean | undefined;
  screenHeaderHeight([col("Predecessors", 60, 90)], (t, size, bold) => {
    sawBold = bold;
    return t.length * size * 0.54;
  });
  assert.equal(sawBold, true, "the band was measured with the regular face");
});

test("⚠⚠ `lineAt` CLAMPS past the end — a hit test below the content is the LAST row", () => {
  // Pinned because a caller was written that assumed the opposite, and the
  // assumption was invisible: §7.3's drag-a-resource-onto-a-bar drop (2026-08-21)
  // used the Gantt's `probe` alone, so releasing a resource anywhere in the empty
  // space BELOW an eight-row programme silently resourced "Substructure complete"
  // — the last row — instead of refusing. Found by driving, with 2338 tests green.
  //
  // ⚠ The clamp is CORRECT and is not the defect: a bar drag that runs off the
  // bottom must keep targeting the row it grabbed. The defect is that "which row
  // is at this y" and "which row did the user drop on" are different questions,
  // and only the second one can answer "none". A caller that needs the second
  // must bounds-check against `metrics.total` ITSELF — see `rowAtDrop` in
  // `render/gantt/Gantt.tsx`, which exists for exactly that reason.
  const m = rowMetrics([26, 26, 26]);
  assert.equal(m.total, 78);
  assert.equal(lineAt(m, 0), 0);
  assert.equal(lineAt(m, 77), 2);
  assert.equal(lineAt(m, 78), 2, "at the boundary it clamps");
  assert.equal(lineAt(m, 100_000), 2, "and it clamps however far past the end you go");
  assert.equal(lineAt(m, -50), 0, "clamped at the top too");
});

// ---------------------------------------------------------------------------
// SWEEP TWENTY-ONE — the header height when nothing is angled.
// ---------------------------------------------------------------------------

test("⛔⛔ a sheet with no angled headers gets the PLAIN header height", () => {
  // `maxAngle <= 0` is the early return for the ordinary case, and `maxAngle` is
  // `reduce(Math.max, 0)` so it can never be negative — which means weakening the
  // test to `< 0` makes the early return DEAD and sends every ordinary sheet
  // through the angled-band calculation instead.
  // ⚠⚠ That is the common path, not an edge: no column on a fresh sheet carries
  // a `headerAngle`, so this is the height of the header on essentially every
  // grid in the product.
  const plain = [{ name: "Task name", width: 240 }, { name: "Duration", width: 90 }];
  assert.equal(screenHeaderHeight(plain), HEADER_HEIGHT, "an unangled header is not the plain height");

  // ⚠ The control: an ANGLED header really does grow, so the early return is a
  // branch rather than the only behaviour.
  const angled = [{ name: "A very long column name indeed", width: 60, headerAngle: 60 }];
  assert.ok(
    screenHeaderHeight(angled) > HEADER_HEIGHT,
    "an angled header did not grow the band — the comparison proves nothing",
  );
});
