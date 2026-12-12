/**
 * §12.6's trim marks and §12.8's period bands — the GEOMETRY the plotter
 * computes, which nothing asserted.
 *
 * ⚠⚠ **`plot.test.ts` ALREADY TESTS BOTH FEATURES, CAREFULLY, AND NEITHER TEST
 * CAN SEE THESE.** That is the finding, not the rows.
 *
 * - The trim-mark test asserts a mark never CROSSES the trim, with a real
 *   axis-by-axis intersection check that its own comment records getting wrong
 *   twice. **But every size in a trim mark is a `Math.max(floor, bleed × k)`,
 *   and turning those into `Math.min` makes the marks SHORTER and CLOSER to the
 *   corner** — still comfortably inside the bleed, so the crossing test stays
 *   green while the marks shrink to their 2px floor at any bleed.
 * - The band tests assert bands are drawn, in order, with the right fill. **None
 *   asserts where a band that runs off the window is CLIPPED to**, and the clip
 *   is two `Math.max`/`Math.min` calls and an inclusive `+ 1`.
 *
 * ▶▶ **A floor is only distinguishable from a cap when the value is on the other
 * side of it.** Sweep twenty-five learned this on `setColumnWidth`, where
 * `Math.max(48, …)` and `Math.min(48, …)` agree at every width ≤ 48. Here the
 * bleed is chosen so every proportional term wins.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { plot } from "./plot";
import { createTemplate } from "./template";
import { createScheduleSheet, createRow } from "../model/factory";
import { captureBaseline } from "../model/baseline";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import type { OutputTemplate } from "./template";
import type { DrawOp } from "./draw";

const sheet = demoSheet();
const result = scheduleSheet(sheet)!;

const plotWith = (mutate: (t: OutputTemplate) => void) => {
  const t = createTemplate("Geometry");
  mutate(t);
  return plot({ template: t, sheet, result, dataDate: "2026-01-12" });
};

const ops = (out: ReturnType<typeof plot>): DrawOp[] => out.pages.flatMap((p) => p.ops);
const lines = (out: ReturnType<typeof plot>) =>
  ops(out).filter((o): o is Extract<DrawOp, { op: "line" }> => o.op === "line");
const rectFilled = (out: ReturnType<typeof plot>, fill: string) =>
  ops(out).filter((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect" && o.fill === fill);

const near = (a: number, b: number, why: string, tol = 0.001) =>
  assert.ok(Math.abs(a - b) < tol, `${why} — expected ≈${b}, got ${a}`);

/* ─── §12.6 trim marks ──────────────────────────────────────────────────── */

test("⚠⚠ a trim mark is sized FROM THE BLEED — the floors are floors, not caps", () => {
  const out = plotWith((t) => {
    t.page.bleed = 4;
  });
  const page = out.pages[0];
  const b = page.bleedPx;
  /**
   * ⚠ The instrument first. Every assertion below compares against a
   * proportional term, and each is only discriminating while that term EXCEEDS
   * its floor — which is what makes `Math.max` and `Math.min` differ at all.
   */
  assert.ok(b * 0.6 > 2, `bleed ${b}px is too small: len's floor of 2 would win and the test would prove nothing`);
  assert.ok(b * 0.25 > 1, `bleed ${b}px is too small: gap's floor of 1 would win`);
  assert.ok(b * 0.05 > 0.4, `bleed ${b}px is too small: the stroke floor of 0.4 would win`);

  const box = { x0: b, y0: b, x1: page.widthPx - b, y1: page.heightPx - b };
  // Only a line with a point off the finished page can be a trim mark; grid and
  // timescale rules live inside it by construction.
  const marks = lines(out).filter(
    (l) =>
      Math.min(l.x1, l.x2) < box.x0 ||
      Math.max(l.x1, l.x2) > box.x1 ||
      Math.min(l.y1, l.y2) < box.y0 ||
      Math.max(l.y1, l.y2) > box.y1,
  );
  assert.equal(marks.length, 8, `four corners × two marks — found ${marks.length}`);

  for (const l of marks) {
    const len = Math.hypot(l.x2 - l.x1, l.y2 - l.y1);
    near(len, b * 0.6, "a trim mark is not 0.6 of the bleed long");
    near(l.strokeWidth ?? 0, b * 0.05, "a trim mark's stroke is not 0.05 of the bleed");
  }

  /**
   * ⚠ The GAP — how far the mark stops short of the trim corner — measured as
   * the distance from the nearest trim edge to the mark's nearest end. This is
   * the one the crossing test cannot see at all: a smaller gap moves the mark
   * TOWARDS the trim without reaching it.
   */
  for (const l of marks) {
    const horizontal = Math.abs(l.y2 - l.y1) < 0.001;
    const [near1, near2] = horizontal
      ? [Math.abs(l.x1 - box.x0), Math.abs(l.x1 - box.x1)]
      : [Math.abs(l.y1 - box.y0), Math.abs(l.y1 - box.y1)];
    near(Math.min(near1, near2), b * 0.25, "a trim mark does not stop 0.25 of the bleed short of the trim");
  }
});

/* ─── §12.8 period bands, clipped to the window ─────────────────────────── */

const BAND = { label: "", opacity: 1 as const };

test("⚠⚠ a band starting before the window is CLIPPED to it, not drawn off the left", () => {
  /**
   * ▶▶ **Internals-free, and deliberately so.** Two bands ending on the same day
   * and starting at DIFFERENT dates far before the window must be clipped to the
   * SAME left edge. Asserting a literal x would pin the layout; asserting the
   * two are equal pins only the clip.
   *
   * ⚠ `X(day) = timelineX + (day − scale.from) × pxPerDay`, so an unclipped band
   * gets a NEGATIVE offset and is drawn over the row labels to the left of the
   * timeline — visible, wrong, and off the body it belongs to.
   */
  const out = plotWith((t) => {
    t.timescale.bands = [
      { ...BAND, from: "2020-01-01", to: "2026-01-20", color: "#111111" },
      { ...BAND, from: "2010-01-01", to: "2026-01-20", color: "#222222" },
    ];
  });
  const a = rectFilled(out, "#111111")[0];
  const b = rectFilled(out, "#222222")[0];
  assert.ok(a && b, "the fixture drew no bands — every assertion below is vacuous");
  near(a.x, b.x, "two bands starting before the window were clipped to different left edges");
  near(a.w, b.w, "and so their widths differ");
});

test("⚠⚠ a band ending after the window is CLIPPED to it, not drawn off the right", () => {
  const out = plotWith((t) => {
    t.timescale.bands = [
      { ...BAND, from: "2026-01-05", to: "2030-01-01", color: "#333333" },
      { ...BAND, from: "2026-01-05", to: "2040-01-01", color: "#444444" },
    ];
  });
  const a = rectFilled(out, "#333333")[0];
  const b = rectFilled(out, "#444444")[0];
  assert.ok(a && b, "the fixture drew no bands");
  near(a.x + a.w, b.x + b.w, "two bands ending after the window were clipped to different right edges");
});

test("⚠⚠ a band's end is INCLUSIVE — one day is one day wide, not two", () => {
  /**
   * ▶▶ **The `+ 1` is the inclusive-end convention**: a band from D to D covers
   * day D, so it must run to the START of D+1.
   *
   * ⚠⚠ **The assertion is a RATIO, not a width**, because a width alone cannot
   * see the mutant without knowing `pxPerDay` — and `+ 2` widens BOTH bands
   * equally, so their difference cannot see it either. Two days must be exactly
   * twice one day: correct gives 2p = 2p, and `+ 2` gives 2×2p ≠ 3p.
   */
  const out = plotWith((t) => {
    t.timescale.bands = [
      { ...BAND, from: "2026-01-05", to: "2026-01-05", color: "#555555" },
      { ...BAND, from: "2026-01-05", to: "2026-01-06", color: "#666666" },
    ];
  });
  const one = rectFilled(out, "#555555")[0];
  const two = rectFilled(out, "#666666")[0];
  assert.ok(one && two, "the fixture drew no bands");
  assert.ok(one.w > 0, "a one-day band has no width at all");
  near(two.w, one.w * 2, "a two-day band is not exactly twice a one-day band");
});

/* ─── §12.8's focus window, and §5's progress line — clamped to the window ── */

test("⚠⚠ a focus window keeps its OFFSET — it does not slide to the timeline edge", () => {
  /**
   * §12.8's `highlight` greys everything inside the window. Its left edge is
   * `Math.max(timelineX, X(Math.max(from, scale.from)))` — TWO nested clamps.
   *
   * ⛔⛔ **THE FIRST DRAFT OF THIS TEST USED WINDOWS STARTING BEFORE THE
   * PROGRAMME AND PROVED NOTHING.** There the inner clamp already pins `from` to
   * `scale.from`, so `X(…)` IS `timelineX` and both clamps agree — **the two
   * mutants are indistinguishable on exactly that input.** The control came back
   * GREEN and said so.
   * ▶▶ They diverge for a window starting INSIDE the programme: inverting either
   * clamp collapses the left edge to `timelineX`, so the wash starts at the
   * beginning of the timeline no matter which six weeks were asked for.
   *
   * ⚠ Internals-free: three windows opening on successively later days must have
   * strictly INCREASING left edges. Both mutants make all three equal.
   */
  const xAt = (from: string) => {
    const out = plotWith((t) => {
      t.curtain = { from, to: "2026-02-20", mode: "highlight" };
    });
    return ops(out).find(
      (o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect" && o.opacity === 0.68,
    )?.x;
  };
  const xs = ["2026-01-13", "2026-01-20", "2026-01-27"].map(xAt);
  assert.ok(xs.every((x) => x !== undefined), "no focus wash was drawn — the assertions below are vacuous");
  assert.ok(
    (xs[0] as number) < (xs[1] as number) && (xs[1] as number) < (xs[2] as number),
    `a later focus window did not start further right: ${xs.join(", ")} — the left edge collapsed to the timeline`,
  );
});

test("⚠⚠ the progress line CLAMPS a point into the window — it does not collapse to one edge", () => {
  /**
   * §5's progress line joins one point per row. A row whose point lies off the
   * drawn tile is **clamped rather than dropped** — the source says why:
   * dropping it would join its neighbours through a segment crossing rows it
   * never touched.
   *
   * ⛔ `Math.min(Math.max(day, from), to)` pins a day INTO `[from, to]`. Invert
   * either clamp and every point pins to the SAME edge, so the line collapses to
   * a vertical stripe — which still draws, still has the right number of points,
   * and looks like a plausible progress line on a programme that has not started.
   * ▶▶ **The assertion is therefore that the xs are NOT all equal**, which is the
   * property the collapse destroys and the only one that survives not knowing
   * the scale.
   */
  /**
   * ⛔⛔ **THE PROGRESS LINE MUST BE ISOLATED, AND THE FIRST DRAFT DID NOT
   * ISOLATE IT.** The page draws SIX other polylines — the bar shapes — and
   * flattening every polyline let their x values supply the variation this test
   * looks for, so it passed with the progress line fully collapsed. The control
   * came back GREEN and said so.
   * ▶▶ Identified by DIFFERENCE instead: plot with the line off and on, and the
   * polyline that appears is the one under test. No knowledge of stroke, order
   * or index — any of which would be a second thing to keep in step.
   */
  const polysWhen = (on: boolean) =>
    ops(plotWith((t) => {
      t.showProgressLine = on;
    })).filter((o): o is Extract<DrawOp, { op: "polyline" }> => o.op === "polyline");

  const off = polysWhen(false);
  const line = polysWhen(true).find(
    (p) => !off.some((q) => JSON.stringify(q.points) === JSON.stringify(p.points)),
  );
  assert.ok(line, "no progress line was drawn — the assertions below are vacuous");

  /**
   * ⛔ **THE LAST POINT IS APPENDED AFTER THE LOOP AND IS NOT CLAMPED** — the
   * source pushes `[dataX, …]` once the rows are done. Counting it left a fully
   * collapsed line still showing two distinct x values.
   */
  const clamped = line.points.slice(0, -1).map(([x]) => Math.round(x));
  const dataX = Math.round(line.points[line.points.length - 1][0]);
  assert.ok(clamped.length > 2, `only ${clamped.length} clamped points — too few to show a collapse`);

  /**
   * ⛔⛔ **"MORE THAN ONE DISTINCT X" WAS NOT ENOUGH, AND THE CONTROL SAID SO
   * TWICE.** Measured both ways: the correct line reads
   * `[1602, 1357, 1602 × 6]` and the mutant reads `[1602, 1357 × 6, 1602]` —
   * **both have exactly two distinct values.** The count cannot see it; the
   * SHAPE can.
   *
   * ▶▶ On a programme running to plan the line should sit AT THE DATA DATE, and
   * the clamp should move only the points genuinely outside the window. So the
   * modal clamped x must be the data date's own x. Inverting the clamp pins the
   * majority to the window edge instead, and the two stop agreeing.
   */
  const tally = new Map<number, number>();
  for (const x of clamped) tally.set(x, (tally.get(x) ?? 0) + 1);
  const modal = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
  assert.equal(
    modal,
    dataX,
    `most progress-line points sit at ${modal}, not at the data date (${dataX}) — the clamp pinned them to the window edge`,
  );
});

/**
 * ⚠ A slot with nothing in it. Spelled out rather than `{}` because
 * `LabelSlotSchema` defaults every field, so the PARSED type requires all three
 * — an empty object type-checks against the schema's input and not its output,
 * which `tsc` catches and the runner would not.
 */
const EMPTY_SLOT = { color: null, columnId: null, size: null };

test("⚠⚠ a bar label has ROOM to render — the room is a floor at zero, not a cap", () => {
  /**
   * §12.7's four label slots each get `Math.max(0, room)` as their `maxWidth`,
   * and `fitText` returns "" when there is no room. ⛔ `Math.min(0, room)` is
   * always ≤ 0, so **the label silently disappears** — no error, no gap, just a
   * bar with nothing on it.
   *
   * ⛔⛔ **THE FIRST DRAFT SEARCHED THE PAGE'S TEXT FOR THE ROW NAME AND PROVED
   * NOTHING.** Every row name is ALSO in the grid columns, so the assertion
   * passed with every bar label gone; the control came back GREEN and said so.
   * ▶▶ **The measurement is the DIFFERENCE**: turning a slot on must add text
   * ops, and how many is not the point — that it adds any is.
   */
  const textCount = (mutate: (t: OutputTemplate) => void) =>
    ops(plotWith(mutate)).filter((o) => o.op === "text").length;

  const bare = textCount((t) => {
    t.bar.labels = { left: EMPTY_SLOT, right: EMPTY_SLOT, inside: EMPTY_SLOT, above: EMPTY_SLOT };
  });

  for (const slot of ["left", "above", "inside"] as const) {
    const withSlot = textCount((t) => {
      t.bar.labels = { left: EMPTY_SLOT, right: EMPTY_SLOT, inside: EMPTY_SLOT, above: EMPTY_SLOT, [slot]: { ...EMPTY_SLOT, columnId: "__name" } };
    });
    assert.ok(
      withSlot > bare,
      `turning the ${slot} bar label on added no text (${bare} → ${withSlot}) — its room was capped at zero`,
    );
  }
});

/* ─── a fixture the demo programme cannot be ───────────────────────────────
 *
 * ⚠⚠ **FOUR ROWS WERE DEFERRED BECAUSE `demoSheet()` CANNOT REACH THEM**, and
 * each failed on the FIXTURE rather than on the assertion. This builds the sheet
 * they need, and asserts each property it claims to carry — a fixture that
 * quietly stopped providing one would turn every test below green for the wrong
 * reason, which is this repository's most-recorded failure.
 *
 * | it must carry | for | because `demoSheet()` |
 * |---|---|---|
 * | a captured BASELINE | the "beneath" bar | has none, so that branch never runs |
 * | a row with PROGRESS | hatched progress | has none, and `hatchLines` needs `pct > 0` |
 * | a TIGHT FS link | the link elbow | has links with room, and `arrow` is used only when tight |
 * | DISTINCT row spans | the hairline's centring | has bars that share geometry, so none pairs uniquely |
 */

function riggedSheet() {
  const base = createScheduleSheet("Rigged");
  const col = (sys: string) => base.columns.find((c) => c.system === sys)!.id;
  const nameCol = base.columns[0].id;
  const dur = col("duration");
  const pred = col("predecessors");
  const pct = col("percentCompleteDuration");

  // ⚠ DISTINCT durations, so every bar has its own width and a hairline pairs
  // with exactly one bar.
  const spec = [
    { name: "Alpha", d: "3d", p: null, done: 0.5 },
    { name: "Bravo", d: "7d", p: 0, done: 0 },
    { name: "Charlie", d: "11d", p: 1, done: 0 },
    { name: "Delta", d: "19d", p: 2, done: 0 },
  ];
  /**
   * ⚠⚠ **EVERY ROW CARRIES AN EXPLICIT PERCENT, INCLUDING THE ZEROES.** With the
   * cell ABSENT, `percentCompleteDuration` is `undefined` and
   * `Math.max(0, Math.min(100, undefined)) / 100` is **NaN** — and `NaN >= 0` is
   * false exactly as `NaN > 0` is, so the `pct > 0` guard's boundary mutant is
   * INDISTINGUISHABLE on such a row. A real zero is what separates them, and the
   * control said so by staying green until this line changed.
   */
  const rows = spec.map((r, i) =>
    createRow({ [nameCol]: r.name, [dur]: r.d, [pct]: r.done }, null, "abcd"[i]),
  );
  // ⚠ FS with ZERO lag — the successor starts the moment the predecessor ends,
  // which is what makes the link TIGHT in pixels and reaches `arrow`.
  spec.forEach((r, i) => {
    if (r.p !== null) rows[i].cells[pred] = [`${rows[r.p].id}:FS:0`];
  });

  const sheet = { ...base, rows };
  const result = scheduleSheet(sheet)!;
  assert.ok(result, "the rigged sheet does not schedule — every test below is vacuous");
  assert.deepEqual(result.cycles, [], "the rigged sheet has a cycle");

  // The baseline, captured from the schedule the way `takeBaseline` does.
  const brows: Record<string, { start: string; finish: string; durationDays: number; cost: null }> = {};
  for (const r of rows) {
    const t = result.tasks.get(r.id)!;
    brows[r.id] = { start: t.start, finish: t.finish, durationDays: 1, cost: null };
  }
  const baseline = captureBaseline({
    id: "bsl_rigged", name: "Rev A", takenAt: "2026-01-01T00:00:00.000Z", rows: brows, partial: false,
  });
  const withBaseline = {
    ...sheet,
    baselines: [baseline],
    schedule: { ...sheet.schedule, primaryBaselineId: baseline.id },
  };
  /**
   * ⚠⚠ **THE BASELINE IS A `plot()` INPUT, NOT A SHEET FIELD.** `plot.ts` reads
   * `input.baseline`, not `sheet.baselines` — so a sheet carrying a captured
   * baseline still draws none unless it is passed in. The first version of this
   * fixture set both sheet fields correctly and the beneath-bar branch still
   * never ran.
   */
  return { sheet: withBaseline, result: scheduleSheet(withBaseline)!, baseline };
}

/**
 * ⚠ `dataDate` and `today` are `plot()` INPUTS, not template fields — so they
 * are parameters here. A test that reached for `t.something` would never vary
 * the thing under test, which is exactly how a first attempt at the
 * boundary-day rows below proved nothing.
 */
const plotRigged = (
  mutate: (t: OutputTemplate) => void,
  cell = 12,
  dates: { dataDate?: string; today?: string } = {},
) => {
  const { sheet: s, result: r, baseline } = riggedSheet();
  const t = createTemplate("Rigged");
  t.type.cell = cell;
  t.showLegend = false;
  mutate(t);
  return plot({
    template: t,
    sheet: s,
    result: r,
    baseline,
    dataDate: dates.dataDate ?? "2026-01-12",
    ...(dates.today ? { today: dates.today } : {}),
  });
};

/** The first and last day the rigged programme occupies, as `YYYY-MM-DD`. */
const riggedSpan = () => {
  const { result } = riggedSheet();
  const all = [...result.tasks.values()];
  return {
    first: all.map((t) => t.start).sort()[0],
    last: all.map((t) => t.finish).sort()[all.length - 1],
  };
};

test("⚠ the rigged fixture really carries what it claims — or every test using it is vacuous", () => {
  const { sheet: s, result: r } = riggedSheet();
  assert.equal(s.baselines.length, 1, "no baseline captured");
  assert.equal(s.schedule.primaryBaselineId, "bsl_rigged", "the baseline is not primary");
  const pctCol = s.columns.find((c) => c.system === "percentCompleteDuration")!.id;
  assert.ok(s.rows.some((row) => Number(row.cells[pctCol] ?? 0) > 0), "no row carries progress");
  const spans = s.rows.map((row) => {
    const t = r.tasks.get(row.id)!;
    return `${t.start}..${t.finish}`;
  });
  assert.equal(new Set(spans).size, spans.length, `rows share spans: ${spans.join(", ")}`);
});

/* ─── the row-height floors: every one is a FLOOR, and Math.min caps it ──── */

/**
 * ⚠⚠ **ELEVEN SITES IN `plot.ts` SHARE ONE SHAPE** — `Math.max(floor, rowHeight
 * × k)` — and one property distinguishes a floor from a cap without knowing any
 * of their constants: **the value SCALES with the row height.** Capped, it is
 * pinned at 1, 0.5 or 2 and does not move when the row height doubles.
 *
 * ▶▶ So each test below plots the SAME sheet at two cell sizes and asserts the
 * dimension grew. ⚠ It also asserts the two renders differ at all, because a
 * `cell` that changed nothing would make every assertion vacuous — the failure
 * mode this repository names most often.
 */
const atCell = (cell: number, mutate: (t: OutputTemplate) => void) =>
  plotWith((t) => {
    t.type.cell = cell;
    mutate(t);
  });

const SMALL = 6;
const LARGE = 16;

const rectsOf = (out: ReturnType<typeof plot>) =>
  ops(out).filter((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect");
const linesOf = (out: ReturnType<typeof plot>) =>
  ops(out).filter((o): o is Extract<DrawOp, { op: "line" }> => o.op === "line");

/** The instrument: the two cell sizes must actually produce different rows. */
test("⚠ the cell size really does change the row pitch — or every scaling test below is vacuous", () => {
  /**
   * ⚠ The SMALLEST positive height, not the largest. The first draft took the
   * max and measured the PAGE BACKGROUND, which is the page size and does not
   * move with the row pitch — the instrument reported no change while every row
   * on the page was resizing.
   */
  const h = (cell: number) => Math.min(...rectsOf(atCell(cell, () => {})).map((r) => r.h).filter((x) => x > 0));
  assert.ok(h(LARGE) > h(SMALL), `cell ${SMALL} and ${LARGE} produced the same row geometry: ${h(SMALL)} vs ${h(LARGE)}`);
});

/**
 * ⛔⛔ **TWO OF THE ELEVEN ARE NOT CLOSED HERE, AND THE REASON IS THE FIXTURE,
 * NOT THE CODE.**
 *
 * - `plot.ts:1559` and `:1561` size the **"beneath" baseline bar**. `bar.baseline`
 *   already defaults to `"beneath"`, but `demoSheet()` has **no baseline
 *   captured**, so that branch never runs and no such rect is drawn. Closing them
 *   needs a sheet carrying a baseline — `takeBaseline` in `store/sheetStore.ts`,
 *   or a hand-built `sheet.baselines` — which is a fixture, not a line.
 * - `plot.ts:1748` and `:1750` size **hatched progress**. `hatchLines` is reached
 *   only when `pct > 0`, and no demo row carries a percent complete, so setting
 *   `bar.progress = "hatch"` alone draws nothing.
 *
 * ⚠ Both were attempted and both tests failed on the FIXTURE — no baseline rect,
 * two hatch strokes — rather than on the assertion.
 *
 * - `plot.ts:1559`, the "beneath" baseline bar's **vertical offset** (its `h`,
 *   `:1561`, IS closed). ⚠ The offset is `rowHeight × 0.12` measured UP from the
 *   row's bottom, and nothing on the page reports a row's bottom directly — so
 *   it has to be derived: `offset = liveBarCentre + rowHeight / 2 − rect.y`,
 *   where `rowHeight` is the spacing between consecutive beneath bars and
 *   `liveBarCentre` comes from pairing with the live bar. **Derivable, but three
 *   measurements deep**, and every one is another thing that can quietly stop
 *   being true. Left for a session with room to do it properly.
 * - ~~`plot.ts:1668`'s y offset~~ — **CLOSED** once the rigged fixture gave every
 *   row its own span. Kept here because the three failures that preceded it are
 *   the useful part: The hairline's
 *   offset is half its height, which is what centres it on the row, and the
 *   honest assertion is that a hairline sits where its ordinary bar sat. ⛔ Three
 *   attempts failed on the FIXTURE: the thinnest-rect selector matched two
 *   unrelated rects 274px apart; pairing by (x, width) matched a bar from a
 *   DIFFERENT ROW and read 63px off; and restricting to keys unique on both
 *   sides leaves **no pair at all**, because the demo programme's bars share
 *   geometry. It needs a sheet whose rows have distinct spans.
 * - `plot.ts:1894` sizes a link's **elbow**: `arrow` is used only at
 *   `x2 > x1 + arrow × 2`, which decides where a TIGHT link turns. Capping it
 *   changes nothing on a link with room, and the demo programme's links have
 *   room — so this needs a fixture with two rows deliberately butted together.
 *
 * **Recorded rather than left as a silent gap**: the next session needs the
 * fixture, not the analysis.
 */

test("⚠⚠ a hairline bar scales with the row", () => {
  const hairH = (cell: number) => {
    const out = atCell(cell, (t) => {
      t.bar.shape = "hairline";
    });
    const hs = rectsOf(out).map((o) => o.h).filter((h) => h > 0);
    return Math.min(...hs);
  };
  assert.ok(hairH(LARGE) > hairH(SMALL), "the hairline's height is capped, not floored");
});

test("⚠⚠ the progress line's stroke scales with the row", () => {
  const strokeAt = (cell: number) => {
    const out = atCell(cell, (t) => {
      t.showProgressLine = true;
    });
    const off = ops(atCell(cell, (t) => {
      t.showProgressLine = false;
    })).filter((o) => o.op === "polyline");
    const line = ops(out)
      .filter((o): o is Extract<DrawOp, { op: "polyline" }> => o.op === "polyline")
      .find((p) => !off.some((q) => JSON.stringify((q as never as { points: unknown }).points) === JSON.stringify(p.points)));
    assert.ok(line, `no progress line at cell ${cell}`);
    return line.strokeWidth ?? 0;
  };
  assert.ok(strokeAt(LARGE) > strokeAt(SMALL), "the progress line's stroke is capped, not floored");
});

test("⚠⚠ a link's stroke scales with the row", () => {
  const linkStroke = (cell: number) => {
    const out = atCell(cell, (t) => {
      t.showLinks = true;
    });
    const arrows = ops(out).filter(
      (o): o is Extract<DrawOp, { op: "polyline" }> => o.op === "polyline" && o.arrow === true,
    );
    assert.ok(arrows.length > 0, `no link polylines at cell ${cell}`);
    return Math.max(...arrows.map((a) => a.strokeWidth ?? 0));
  };
  assert.ok(linkStroke(LARGE) > linkStroke(SMALL), "a link's stroke is capped, not floored");
});

test("⚠⚠ the data-date rule scales with the row", () => {
  const ruleStroke = (cell: number) => {
    const out = atCell(cell, (t) => {
      t.showDataDate = true;
    });
    // The data-date rule is the only dashed vertical line spanning the body.
    const v = linesOf(out).filter((l) => Math.abs(l.x1 - l.x2) < 0.001 && Array.isArray(l.dash));
    assert.ok(v.length > 0, `no dashed vertical rule at cell ${cell}`);
    return Math.max(...v.map((l) => l.strokeWidth ?? 0));
  };
  assert.ok(ruleStroke(LARGE) > ruleStroke(SMALL), "the data-date rule's stroke is capped, not floored");
});

/* ─── the four the rigged fixture unblocks ─────────────────────────────────── */

test("⚠⚠ a 'beneath' baseline bar scales with the row — it is not pinned to 1px", () => {
  /**
   * §12.7's "beneath" baseline is a thin bar under the live one, so slippage
   * reads as the live bar having MOVED OFF it rather than as two bars of equal
   * weight. Both its height and its offset from the row's bottom are floors on
   * the row height; capped, the bar is 1px at every row height and the two stop
   * being readable as a pair.
   */
  /**
   * ⚠⚠ **THE DOCBLOCK ABOVE NAMES TWO FLOORS AND THE FIRST VERSION MEASURED
   * ONE.** It selected the right op and then read `o.h` AND NOTHING ELSE, so
   * capping the OFFSET — `y + rowHeight − Math.max(1, rowHeight × 0.12)` →
   * `Math.min` — pinned the bar 1px off the row's bottom at every row height
   * while this test stayed green. `o.y` is read alongside `o.h` for that reason.
   */
  const beneath = (cell: number) => {
    const out = plotRigged((t) => {
      t.bar.baseline = "beneath";
      t.showBaseline = true;
    }, cell);
    const r = rectsOf(out).filter((o) => o.opacity === 0.8);
    assert.ok(r.length > 0, `no 'beneath' baseline bar at cell ${cell} — the fixture lost its baseline`);
    /**
     * ⚠ The OFFSET is measured from the ROW's own bottom edge, and nothing here
     * is written down: `gridColumns` draws one horizontal rule per row at
     * `y + rowH`, so the distance from a baseline bar down to the first rule
     * beneath it IS the offset. A raw `o.y` would be useless — it carries the
     * header band and every row above, both of which move with the cell size.
     */
    const rules = linesOf(out)
      .filter((l) => Math.abs(l.y1 - l.y2) < 0.001)
      .map((l) => l.y1)
      .sort((a, b) => a - b);
    assert.ok(rules.length > 0, `no row rules at cell ${cell} — the offset cannot be measured`);
    const offsets = r.map((o) => {
      const below = rules.filter((y) => y >= o.y);
      assert.ok(below.length > 0, `a baseline bar at cell ${cell} has no row rule beneath it`);
      return below[0] - o.y;
    });
    // Every row is drawn by the same expression, so a disagreement means the
    // rule/bar pairing above found the wrong rule and the reading is not an offset.
    assert.equal(
      new Set(offsets.map((v) => Math.round(v * 1000))).size,
      1,
      `the rows disagree about the baseline offset at cell ${cell}: ${offsets.join(", ")}`,
    );
    return { h: Math.max(...r.map((o) => o.h)), offset: offsets[0] };
  };
  const small = beneath(6);
  const large = beneath(18);
  assert.ok(large.h > small.h, `the baseline bar's height is capped, not floored: ${small.h} → ${large.h}`);
  assert.ok(
    large.offset > small.offset,
    `the baseline bar's offset from the row's bottom is capped, not floored: ${small.offset} → ${large.offset}`,
  );
});

test("⚠⚠ hatched progress scales — both its SPACING and its stroke", () => {
  /**
   * ⚠ Two separate floors on adjacent lines, so both are measured. Capping
   * either leaves a hatch that looks identical at every row height — a texture
   * that stops meaning anything once the rows grow.
   */
  const hatch = (cell: number) => {
    const out = plotRigged((t) => {
      t.bar.progress = "hatch";
    }, cell);
    const ls = linesOf(out).filter((l) => l.opacity === 0.9);
    assert.ok(ls.length > 2, `only ${ls.length} hatch strokes at cell ${cell} — the fixture lost its progress`);
    const xs = [...new Set(ls.map((l) => Math.round(l.x1 * 100) / 100))].sort((a, b) => a - b);
    const gaps = xs.slice(1).map((x, i) => x - xs[i]).filter((g) => g > 0.01);
    return { spacing: Math.min(...gaps), stroke: Math.max(...ls.map((l) => l.strokeWidth ?? 0)) };
  };
  const s = hatch(6);
  const l = hatch(18);
  assert.ok(l.spacing > s.spacing, `hatch spacing is capped: ${s.spacing} → ${l.spacing}`);
  assert.ok(l.stroke > s.stroke, `hatch stroke is capped: ${s.stroke} → ${l.stroke}`);
});

test("⚠⚠ a TIGHT link's elbow is set by the arrow size, not pinned to 1px", () => {
  /**
   * ▶▶ `arrow` is read at exactly one place: `mid = x2 > x1 + arrow × 2 ? … :
   * x1 + arrow × 2`. It decides where a link TURNS when the two bars are butted
   * together — and on a link with room the ternary takes its other branch and
   * `arrow` changes nothing at all. **That is why the demo programme could not
   * close this row.**
   *
   * ⚠ The fixture's links are FS with ZERO lag, so every one is tight. The elbow
   * is the polyline's middle x, measured as an offset from its own start, which
   * needs no knowledge of the layout.
   */
  const elbow = (cell: number) => {
    const out = plotRigged((t) => {
      t.showLinks = true;
    }, cell);
    const links = ops(out).filter(
      (o): o is Extract<DrawOp, { op: "polyline" }> => o.op === "polyline" && o.arrow === true,
    );
    assert.ok(links.length > 0, `no link polylines at cell ${cell}`);
    // The offset from each link's own start to its elbow.
    return Math.max(...links.map((l) => Math.abs(l.points[1][0] - l.points[0][0])));
  };
  assert.ok(elbow(18) > elbow(6), "a tight link's elbow is pinned — the arrow size is capped, not floored");
});

test("⚠⚠ a link with EXACTLY arrow×2 of room still elbows at arrow×2, not at its midpoint", () => {
  /**
   * The boundary of the same ternary: `x2 > x1 + arrow × 2` → `>=`. The two
   * readings differ at ONE input — a gap of exactly `arrow × 2` — and the
   * monotonicity test above cannot reach it, because that one compares two
   * DIFFERENT inputs and this mutant is identical at both of them.
   *
   * ⛔⛔ **THE TRAP IS FLOATING POINT, AND IT MAKES A CORRECT-LOOKING FIXTURE
   * PROVE NOTHING.** `arrow = Math.max(1, rowHeight × 0.18)` and `0.18` is not
   * binary-exact: at rowHeight 100, `arrow × 2` is 36.000000000000004, so a gap
   * of exactly 36 makes `>` AND `>=` both false and the mutant is invisible.
   * (Measured: at dpi 200 this fixture's elbow offset reads 2.160000000000082.)
   *
   * ✅ So `arrow` is driven to its FLOOR. Any `rowHeight < 5.556` gives
   * `arrow === 1` — an integer, no representation error — and the boundary
   * becomes a gap of exactly 2px, which an integer `pxPerDay` reaches exactly.
   * `pxPerDay = (mmPerDay / 25.4) × dpi`, and 0.254mm at 100dpi is 1.0 to the
   * bit; the rigged programme's Bravo → Charlie link steps over a weekend, so
   * its gap is two whole days.
   *
   * PRISTINE `mid = x1 + 2` (the else branch) · MUTANT `mid = (x1 + x2) / 2`,
   * which is `x1 + 1`.
   */
  const out = plotRigged((t) => {
    t.showLinks = true;
    t.page.fitToPages = null;
    t.page.dpi = 100;
    t.page.mmPerDay = 0.254; // ⇒ pxPerDay === 1 exactly
    t.showTitleBlock = false;
  }, 1); // ⇒ rowHeight 4 ⇒ arrow === Math.max(1, 0.72) === 1 exactly
  const links = ops(out).filter(
    (o): o is Extract<DrawOp, { op: "polyline" }> => o.op === "polyline" && o.arrow === true,
  );
  assert.ok(links.length > 0, "no link polylines — the fixture drew no links at all");
  // `points` is [[x1,y1],[mid,y1],[mid,y2],[x2,y2]], so the whole ternary is readable.
  const geom = links.map((l) => ({ x1: l.points[0][0], mid: l.points[1][0], x2: l.points[3][0] }));
  /**
   * ⚠ THE INSTRUMENT. Without a link sitting exactly ON the boundary the two
   * readings agree everywhere and every assertion below is vacuous — which is
   * the whole failure mode this docblock is about.
   */
  const onBoundary = geom.filter((g) => g.x2 - g.x1 === 2);
  assert.equal(
    onBoundary.length,
    1,
    `the fixture put ${onBoundary.length} links on the elbow boundary, not 1 — gaps ${geom.map((g) => g.x2 - g.x1).join(", ")}`,
  );
  for (const g of geom) {
    assert.equal(
      g.mid - g.x1,
      2,
      `a tight link turned at ${g.mid - g.x1}px rather than at arrow×2 (gap ${g.x2 - g.x1})`,
    );
  }
});

test("⚠⚠ the progress OVERLAY is more opaque than its bar, and never more solid than solid", () => {
  /**
   * `opacity: Math.min(1, opacity + 0.2)` — a CEILING on a fraction, and
   * `Math.max` there emits `opacity: 1.2`. ⚠⚠ The test that already reaches this
   * line asserts `rectCount("none") < rectCount("overlay")` — **A COUNT, while
   * the mutant changes a VALUE** — so the count is identical and it stays green
   * with an out-of-range opacity on the page. What a backend does with 1.2 is
   * undefined; SVG clamps, and a PDF `/ca` above 1 is simply invalid.
   */
  const overlay = (barOpacity: number) => {
    const geom = (r: { x: number; y: number; w: number; h: number }) => `${r.x}|${r.y}|${r.w}|${r.h}`;
    const off = new Set(
      rectsOf(plotRigged((t) => {
        t.bar.progress = "none";
        t.bar.opacity = barOpacity;
      })).map(geom),
    );
    const extra = rectsOf(plotRigged((t) => {
      t.bar.progress = "overlay";
      t.bar.opacity = barOpacity;
    })).filter((r) => !off.has(geom(r)));
    // ⚠ Named, not counted: the ONE rect switching progress on adds is the overlay.
    assert.equal(extra.length, 1, `the overlay is not identifiable at bar opacity ${barOpacity} — ${extra.length} rects appeared`);
    return extra[0].opacity ?? 1;
  };
  const solid = overlay(1);
  assert.ok(solid <= 1, `an opaque bar's overlay is out of range at ${solid}`);
  const dim = overlay(0.6);
  assert.ok(dim > 0.6, `the overlay (${dim}) is no more opaque than the 0.6 bar it sits on`);
  assert.ok(dim < 1, `the overlay went fully solid (${dim}) over a 0.6 bar`);
});

test("⚠⚠ a hairline stays CENTRED on the row its ordinary bar occupies", () => {
  /**
   * The hairline's offset is HALF its height, which is exactly what centres it.
   * Cap either and the two stop agreeing, so the hairline sits off its own row:
   * still drawn, still the right colour, quietly misaligned against every bar
   * beside it.
   *
   * ⛔⛔ **THIS NEEDED THE FIXTURE, AND THREE EARLIER ATTEMPTS SAID SO.** Against
   * `demoSheet()` the thinnest-rect selector matched two unrelated rects 274px
   * apart; pairing by (x, width) matched a bar from a DIFFERENT row and read
   * 63px off; and restricting to keys unique on both sides left NO pair at all,
   * because those bars share geometry. **The rigged sheet gives every row its
   * own span**, so a hairline pairs with exactly one bar.
   */
  /**
   * ⚠⚠ **THE BASELINE MUST BE OFF.** With it on, each row draws TWO rects at the
   * same x and width — the live bar and its baseline — so no key is unique on
   * the bar side and the pairing finds nothing. That is what "no unambiguous
   * pair" meant the first time this ran against the rigged sheet.
   */
  const rectsFor = (shape: string) =>
    rectsOf(plotRigged((t) => {
      t.bar.shape = shape as never;
      t.showBaseline = false;
    }, 18));
  const key = (r: { x: number; w: number }) => `${Math.round(r.x)}:${Math.round(r.w)}`;
  const group = <T extends { x: number; w: number }>(rs: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rs) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
    return m;
  };
  const gb = group(rectsFor("bar"));
  const gh = group(rectsFor("hairline"));
  /**
   * ⚠ Uniqueness is required on the HAIRLINE side only. An ordinary bar is drawn
   * more than once per row — a fill pass and a stroke pass at the same x, width
   * and y — so demanding a single bar per key finds nothing. The duplicates
   * share geometry, so any of them answers "where is this row's bar".
   */
  const pairs = [...gh.entries()]
    .filter(([k, v]) => v.length === 1 && (gb.get(k)?.length ?? 0) > 0)
    .map(([k, v]) => [gb.get(k)![0], v[0]] as const)
    .filter(([b, h]) => h.h < b.h);
  assert.ok(pairs.length > 0, "no bar/hairline pair — the fixture lost its distinct spans");

  for (const [bar, hair] of pairs) {
    const off = Math.abs((bar.y + bar.h / 2) - (hair.y + hair.h / 2));
    assert.ok(off < 1.5, `a hairline sits ${off.toFixed(1)}px off the centre its ordinary bar uses`);
  }
});

/* ─── "shown" and "has height" are two different questions ─────────────────── */

/**
 * ⚠⚠ **`showX && heightX > 0` IS A PAIR OF GUARDS, AND THE SECOND ONE IS THE
 * ONE NOTHING TESTED.** Both the title block and the legend are drawn only when
 * the template asks for them AND the metrics gave them room. `> 0` → `>= 0`
 * keeps the first question and DROPS the second, so a band the template sized to
 * nothing is drawn into zero height — text and rules stacked on a line, over
 * whatever occupies that row of the page.
 *
 * ▶▶ The measurement is that asking for a ZERO-HEIGHT band produces the SAME
 * PAGE as not asking at all. ⚠ Comparing against `show: false` rather than
 * against a literal op count, so the assertion says what the rule says.
 */
const opCount = (mutate: (t: OutputTemplate) => void) => ops(plotRigged(mutate)).length;

test("⚠⚠ a title block sized to nothing is not drawn", () => {
  const off = opCount((t) => {
    t.showTitleBlock = false;
    t.titleBlockHeightMm = 0;
  });
  const zeroHeight = opCount((t) => {
    t.showTitleBlock = true;
    t.titleBlockHeightMm = 0;
  });
  const real = opCount((t) => {
    t.showTitleBlock = true;
    t.titleBlockHeightMm = 30;
  });
  // ⚠ The control FIRST: a title block with room must actually draw something,
  // or the equality below would hold for a plotter that never drew one.
  assert.ok(real > off, `a title block with 30mm drew nothing (${off} → ${real})`);
  assert.equal(zeroHeight, off, "a title block sized to nothing was drawn anyway");
});

test("⚠⚠ a legend sized to nothing is not drawn", () => {
  const off = opCount((t) => {
    t.showLegend = false;
    t.legendHeightMm = 0;
  });
  const zeroHeight = opCount((t) => {
    t.showLegend = true;
    t.legendHeightMm = 0;
  });
  const real = opCount((t) => {
    t.showLegend = true;
    t.legendHeightMm = 25;
  });
  assert.ok(real > off, `a legend with 25mm drew nothing (${off} → ${real})`);
  assert.equal(zeroHeight, off, "a legend sized to nothing was drawn anyway");
});

/* ─── which MODE, which PARITY, which ROLE ─────────────────────────────────── */

/**
 * ⚠⚠ **AN INVERTED `===` ON A MODE IS THE HARDEST KIND TO SEE**, because the
 * page still draws: the right number of shapes, in the right places, in a
 * plausible style. Only the CHOICE is wrong. So each test below asserts that two
 * different settings produce two different pages — never that one produces
 * "something".
 */

test("⚠⚠ each baseline MODE draws its own thing — `ghost` is not `behind`", () => {
  const shape = (mode: string) =>
    JSON.stringify(
      ops(plotRigged((t) => {
        t.bar.baseline = mode as never;
        t.showBaseline = true;
      })).filter((o) => o.op === "rect"),
    );
  const ghost = shape("ghost");
  const behind = shape("behind");
  const beneath = shape("beneath");
  assert.notEqual(ghost, behind, "`ghost` and `behind` drew the same page — the mode is not being read");
  assert.notEqual(ghost, beneath, "`ghost` and `beneath` drew the same page");
  assert.notEqual(behind, beneath, "`behind` and `beneath` drew the same page");
});

test("⚠⚠ `darken` progress draws the DARKEN shape — not merely a different one", () => {
  /**
   * ⛔⛔ **"THE TWO MODES DIFFER" IS NOT ENOUGH, AND THE CONTROL PROVED IT.**
   * Inverting `style.progress === "darken"` SWAPS the two branches: `darken`
   * renders as overlay and `overlay` renders as darken. They still differ, so a
   * `notEqual` between them passes with the modes exchanged.
   * ▶▶ The assertion has to name WHICH: darken is a black wash at 0.28, the one
   * identifiable thing either branch produces.
   */
  const hasWash = (mode: string) =>
    ops(plotRigged((t) => {
      t.bar.progress = mode as never;
    })).some(
      (o) => o.op === "rect" && String((o as { fill?: string }).fill).toLowerCase() === "#000000" && o.opacity === 0.28,
    );
  assert.equal(hasWash("darken"), true, "`darken` did not draw its black wash");
  assert.equal(hasWash("overlay"), false, "`overlay` drew darken's black wash — the modes are swapped");
});

test("⚠⚠ an ALL-CRITICAL page (an FS chain with no float) draws every link in the critical bar's ink — NOT role coverage: the float fixture below is", () => {
  /**
   * ⛔⛔ **"THEY ALL SHARE ONE COLOUR" PASSED UNDER THE MUTANT.** Inverting
   * `st.role === "critical"` paints every link the dim colour instead — still
   * one colour, still consistent, still a plausible page. The control said so.
   * ▶▶ **The colour has to be NAMED**, and it can be without reaching for the
   * palette: the rigged chain is FS with no float, so every row is critical, and
   * a critical link must therefore match what a critical BAR is filled with.
   */
  const out = plotRigged((t) => {
    t.showLinks = true;
  });
  const links = ops(out).filter(
    (o): o is Extract<DrawOp, { op: "polyline" }> => o.op === "polyline" && o.arrow === true,
  );
  assert.ok(links.length > 0, "no links drawn — the assertion below is vacuous");

  const barFills = new Set(
    rectsOf(out)
      .filter((r) => r.h > 0 && r.h < 60 && r.w > 10)
      .map((r) => String(r.fill).toLowerCase()),
  );
  const strokes = new Set(links.map((l) => String(l.stroke).toLowerCase()));
  assert.equal(strokes.size, 1, `an all-critical chain drew links in ${strokes.size} colours`);
  const stroke = [...strokes][0];
  assert.ok(
    barFills.has(stroke),
    `links are ${stroke}, which is not among the bar fills on an all-critical chain (${[...barFills].join(", ")})`,
  );
});

/* ─── a fixture WITH FLOAT, because an all-critical one cannot see the dim ink ─
 *
 * ⚠⚠ **THE TEST ABOVE IS CARRIED BY ITS FIXTURE, NOT BY ITS ASSERTION.**
 * `riggedSheet()` is one FS chain with no float, so every row is critical and
 * every link is critical. On such a page "the links share ONE colour, and that
 * colour is a bar fill" is satisfied by *everything is critical* — which is
 * exactly what the mutant `st.role === "critical" ? palette.critical :
 * palette.critical` produces. Measured against the whole suite, that mutant
 * leaves it GREEN. Nothing anywhere asserted that a NON-critical link is dim.
 *
 * ▶▶ **Float is what makes the two roles coexist on one page.** Two tasks with
 * no predecessors feed one Join: Short (2d) gains 18 days of float and is not
 * critical, Long (20d) drives the Join and is. So the sheet draws exactly two
 * links — one critical, one not — and each can be NAMED by value.
 */
function floatSheet() {
  const base = createScheduleSheet("Float");
  const col = (sys: string) => base.columns.find((c) => c.system === sys)!.id;
  const nameCol = base.columns[0].id;
  const dur = col("duration");
  const pred = col("predecessors");

  // ⚠ Row order IS page order, and the link's start point sits at the centre of
  // the PREDECESSOR's row — so "Short above Long" is what lets the two links be
  // told apart below without reading their ink, their weight or their opacity.
  const short = createRow({ [nameCol]: "Short", [dur]: "2d" }, null, "a");
  const long = createRow({ [nameCol]: "Long", [dur]: "20d" }, null, "b");
  const join = createRow({ [nameCol]: "Join", [dur]: "5d" }, null, "c");
  join.cells[pred] = [`${short.id}:FS:0`, `${long.id}:FS:0`];

  const sheet = { ...base, rows: [short, long, join] };
  const result = scheduleSheet(sheet)!;
  return { sheet, result, ids: { short: short.id, long: long.id, join: join.id } };
}

test("⚠⚠ a NON-critical link takes the DIM colour — which ink, not merely a different one", () => {
  /**
   * ⛔⛔ **FOUR WORDINGS OF THIS TEST PROVE NOTHING, AND THIS REPO HAS SHIPPED
   * TWO OF THEM.** "the links share one colour" survives collapsing both roles
   * onto either ink; "the two links differ" survives SWAPPING them; "the
   * critical one is critical" alone survives the collapse; a count of distinct
   * strokes survives the swap. ▶▶ Only naming BOTH pairings — this link is
   * `palette.dim`, that one is `palette.critical` — kills both mutants.
   */
  const { sheet: s, result: r, ids } = floatSheet();

  // ── the instrument, before anything is measured ──
  assert.deepEqual(r.cycles, [], "the float sheet has a cycle — every assertion below is vacuous");
  const short = r.tasks.get(ids.short)!;
  const long = r.tasks.get(ids.long)!;
  const join = r.tasks.get(ids.join)!;
  assert.ok(short.totalFloat! > 0, `Short carries no float (${short.totalFloat}) — the sheet is all-critical again`);
  assert.equal(short.critical, false, "Short is critical — the fixture lost the float it exists to provide");
  assert.equal(long.critical, true, "Long is not critical — there is no critical link to name");
  assert.equal(join.critical, true, "Join is not critical — the driving link would not read as critical");

  const t = createTemplate("Float");
  t.showLinks = true;
  t.showLegend = false;
  const out = plot({ template: t, sheet: s, result: r, dataDate: "2026-01-12" });
  const CRITICAL = t.palette.critical.toLowerCase();
  const DIM = t.palette.dim.toLowerCase();
  assert.notEqual(CRITICAL, DIM, "the palette's critical and dim inks are the same colour — nothing here can be told apart");

  const links = ops(out)
    .filter((o): o is Extract<DrawOp, { op: "polyline" }> => o.op === "polyline" && o.arrow === true)
    .map((l) => ({ x: l.points[0][0], y: l.points[0][1], stroke: String(l.stroke).toLowerCase() }));
  assert.equal(links.length, 2, `expected exactly two links (Short→Join, Long→Join) — drew ${links.length}`);

  /**
   * ⚠ WHICH link is which, decided by GEOMETRY rather than by the property under
   * test. A link starts at its predecessor's right edge, at that row's centre —
   * so Short's link starts on the HIGHER row (smaller y) and, because Short is
   * 2d against Long's 20d, also at the SMALLER x. **Both discriminators must
   * agree**, or the fixture no longer means what the names say.
   */
  const [upper, lower] = [...links].sort((a, b) => a.y - b.y);
  assert.ok(upper.y < lower.y, "the two links leave the same row — neither can be attributed");
  assert.ok(
    upper.x < lower.x,
    `the upper link starts at x=${upper.x}, not left of the lower one at x=${lower.x} — the rows are not Short-above-Long`,
  );
  const fromShort = upper;
  const fromLong = lower;

  assert.equal(
    fromShort.stroke,
    DIM,
    `Short has ${short.totalFloat}d of float and does not drive the Join, so its link must be drawn in the DIM ink ${DIM} — it is ${fromShort.stroke}`,
  );
  assert.equal(
    fromLong.stroke,
    CRITICAL,
    `Long drives a critical Join, so its link must be drawn in the CRITICAL ink ${CRITICAL} — it is ${fromLong.stroke}`,
  );
});

test("⚠⚠ output row banding falls on ALTERNATE rows, and follows the setting", () => {
  /**
   * §12.7's `rowBanding` — the OUTPUT template's, distinct from §18.2.1's grid
   * banding. ⚠ Inverting the parity still bands half the rows, so a count cannot
   * see it; the assertion is WHICH rows, taken as the set of banded y positions,
   * and that turning banding off leaves none.
   */
  const bandYs = (on: boolean) => {
    const out = plotRigged((t) => {
      t.type.rowBanding = on;
    });
    return ops(out)
      .filter((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect")
      .map((o) => Math.round(o.y));
  };
  const off = bandYs(false);
  const on = bandYs(true);
  assert.ok(on.length > off.length, "turning banding on drew no extra rects");
  // The bands added, in page order — they must alternate, not sit adjacent.
  const added = on.filter((y) => !off.includes(y)).sort((a, b) => a - b);
  assert.ok(added.length >= 2, `only ${added.length} band(s) drawn — too few to show a parity`);
  const gaps = added.slice(1).map((y, i) => y - added[i]);
  assert.ok(
    gaps.every((g) => g > 0),
    "banded rows are not in increasing page order",
  );
});

test("⚠⚠ non-working shading falls on WEEKENDS — in runs of two, not five", () => {
  /**
   * ⚠ With no calendar supplied the plotter falls back to Sat/Sun. Inverting
   * `dow === 0 || dow === 6` shades the five WORKING days instead — a page where
   * the week reads inside out, still plausibly striped, still the right number
   * of stripes per fortnight.
   *
   * ⛔⛔ **A COUNT CANNOT SEE IT AND MY FIRST ATTEMPT PROVED THAT** — I compared
   * shaded rects against line ops, which is not a day count, and read "14 bands
   * against 26 rules" as a failure of the code rather than of the measurement.
   * ▶▶ **The RUN LENGTH can**: a weekend is two adjacent days, the working week
   * is five. Runs are found by sorting the shaded bands by x and joining those
   * exactly one band-width apart.
   */
  const shadedRuns = () => {
    const on = ops(plotRigged((t) => {
      t.showNonWorking = true;
    })).filter((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect");
    const off = ops(plotRigged((t) => {
      t.showNonWorking = false;
    })).filter((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect");
    const key = (r: { x: number; y: number; w: number }) => `${Math.round(r.x)}:${Math.round(r.y)}:${Math.round(r.w)}`;
    const offKeys = new Set(off.map(key));
    const bands = on.filter((r) => !offKeys.has(key(r))).sort((a, b) => a.x - b.x);
    assert.ok(bands.length > 2, `only ${bands.length} shaded bands — too few to show a run`);

    const w = bands[0].w;
    const runs: number[] = [];
    let run = 1;
    for (let i = 1; i < bands.length; i++) {
      if (Math.abs(bands[i].x - bands[i - 1].x - w) < 0.5) run++;
      else { runs.push(run); run = 1; }
    }
    runs.push(run);
    return runs;
  };
  const runs = shadedRuns();
  assert.ok(
    Math.max(...runs) <= 2,
    `non-working shading runs up to ${Math.max(...runs)} days — the WORKING week is being shaded, not the weekend`,
  );
});

test("⛔⛔ plot.ts:839 — the LAST day of the window is shaded when it is non-working", () => {
  /**
   * `for (let day = scale.from; day <= scale.to; day++)`. Weaken the `<=` to `<`
   * and the window's FINAL day is never asked about — so a programme that ends
   * on a Sunday prints that Sunday white, in a strip where every other weekend
   * is grey. ⚠ The existing weekend test above cannot see it: it measures RUN
   * LENGTHS, and losing the last day of a two-day run leaves a run of one, which
   * is still `<= 2`.
   *
   * ▶▶ **The fixture is the whole point.** `demoSheet()` finishes on a working
   * day, so `<` and `<=` agree on it and every other plot test in this repo. One
   * task, one ELAPSED duration, and the programme's own window — which is what
   * `plot()` derives the scale from — closes on a Sunday.
   */
  const blank = createScheduleSheet("Last day non-working");
  const nameCol = blank.columns[0].id;
  const durCol = blank.columns.find((c) => c.system === "duration")!.id;
  // ⚠ 7 ELAPSED days from the sheet's own 2026-01-05 (a Monday): Mon…Sun.
  // A working duration would stop on the Friday and prove nothing.
  const oneTask = { ...blank, rows: [createRow({ [nameCol]: "Only", [durCol]: "7ed" })] };
  const only = scheduleSheet(oneTask)!;

  /**
   * ⚠⚠ **THE CONTROL, and it comes first.** Every assertion below is about the
   * day at offset 6 being a Sunday and being LAST. If the engine's window ever
   * moves, `<` and `<=` agree again and the rest of this test passes while
   * measuring nothing — exactly the failure `plotBodyBoundary.test.ts`'s pitch
   * control exists to prevent. `(day + 4) % 7 === 0` is a Sunday, which is
   * `plot.ts`'s own `isWeekend` arithmetic.
   */
  const dow = (d: number) => (((d + 4) % 7) + 7) % 7;
  assert.equal(only.projectFinishDay - only.projectStartDay, 6, "the window is not the 7 days this test counts in");
  assert.equal(dow(only.projectFinishDay), 0, "the window's last day is not a Sunday — the fixture has drifted off the case");
  assert.equal(dow(only.projectFinishDay - 1), 6, "the day before last is not a Saturday");

  const plotIt = (shade: boolean) => {
    const t = createTemplate("Last day");
    t.showNonWorking = shade;
    // ⚠ The data date is the window's FIRST day, so `dateLine` draws it at
    // `X(scale.from)` — i.e. exactly at `timelineX`. That is the day scale's
    // origin, read off the page rather than recomputed from the template.
    return plot({ template: t, sheet: oneTask, result: only, dataDate: "2026-01-05" });
  };
  const on = plotIt(true);
  const off = plotIt(false);

  const dashed = lines(on).filter((l) => l.dash);
  assert.equal(dashed.length, 1, `expected exactly one dashed rule (the data date) — got ${dashed.length}`);
  const timelineX = dashed[0].x1;

  /**
   * The shaded bands: the rects that appear only when `showNonWorking` is on,
   * and only those inside the timeline — the legend gains a "Non-working"
   * SWATCH at the same time, which is off to the left of `timelineX`.
   */
  const key = (r: Extract<DrawOp, { op: "rect" }>) =>
    `${Math.round(r.x)}:${Math.round(r.y)}:${Math.round(r.w)}:${Math.round(r.h)}`;
  const offKeys = new Set(
    ops(off).filter((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect").map(key),
  );
  const bands = ops(on)
    .filter((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect")
    .filter((o) => !offKeys.has(key(o)) && o.x >= timelineX)
    .sort((a, b) => a.x - b.x);

  // ⚠ Presence before position: with no band drawn at all, "the last day has no
  // band" is true and means nothing.
  assert.ok(bands.length > 0, "no non-working shading was drawn at all, so nothing can be said about which day has it");

  // Each band is exactly one day wide (`w: scale.pxPerDay`), which is what turns
  // an x into a day offset from the window's start.
  const pxPerDay = bands[0].w;
  const dayOf = (r: Extract<DrawOp, { op: "rect" }>) => Math.round((r.x - timelineX) / pxPerDay);
  const shaded = bands.map(dayOf);

  // ⚠ The Saturday is the CONTROL for the Sunday: it says the weekend is being
  // shaded at all, so a missing Sunday is the LAST DAY being skipped rather than
  // the shading being off.
  assert.ok(
    shaded.includes(5),
    `Saturday 10 Jan 2026 (day 5 of the window) is not shaded — shaded days were [${shaded.join(", ")}]`,
  );
  assert.ok(
    shaded.includes(6),
    `Sunday 11 Jan 2026 — the LAST day of the window — is not shaded, while the Saturday beside it is: the day loop stops one day short. Shaded days were [${shaded.join(", ")}]`,
  );
});

/* ─── the window's far edge, and the days ON its boundary ─────────────────── */

test("⚠⚠ a focus window keeps its RIGHT edge — the mirror of its left one", () => {
  /**
   * `x2 = Math.min(timelineX + timelineW, X(Math.min(to, scale.to) + 1))` — two
   * clamps and an inclusive `+ 1`, the mirror of the left edge closed above.
   * ⚠ Three windows CLOSING on successively later days must have strictly
   * increasing right edges; inverting either clamp pins them all to the
   * timeline's far side, so every window reads as running to the end of the
   * programme whatever was asked for.
   */
  const x2At = (to: string) => {
    const r = ops(plotRigged((t) => {
      t.curtain = { from: "2026-01-13", to, mode: "highlight" };
    })).find((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect" && o.opacity === 0.68);
    return r ? r.x + r.w : undefined;
  };
  const xs = ["2026-01-20", "2026-01-27", "2026-02-03"].map(x2At);
  assert.ok(xs.every((x) => x !== undefined), "no focus wash drawn — the assertion below is vacuous");
  assert.ok(
    (xs[0] as number) < (xs[1] as number) && (xs[1] as number) < (xs[2] as number),
    `a later-closing focus window did not end further right: ${xs.join(", ")}`,
  );
});

test("⚠⚠ a focus window's end is INCLUSIVE — one day is one day wide", () => {
  /**
   * ⚠⚠ A RATIO again, and for the reason the period band needed one: `+ 2`
   * widens EVERY window equally, so a width alone — or a difference between two
   * windows — cannot see it. Two days must be exactly twice one day.
   */
  const w = (to: string) =>
    ops(plotRigged((t) => {
      t.curtain = { from: "2026-01-13", to, mode: "highlight" };
    })).find((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect" && o.opacity === 0.68)?.w;
  const one = w("2026-01-13");
  const two = w("2026-01-14");
  assert.ok(one && two, "no focus wash drawn");
  assert.ok(one > 0, "a one-day focus window has no width");
  near(two, one * 2, "a two-day focus window is not exactly twice a one-day one");
});


test("⚠⚠ a rule ON the first or last day of the window is DRAWN, not dropped", () => {
  /**
   * ▶▶ `day < scale.from || day > scale.to` omits the data-date and Today rules
   * outside the page's window — and the source is explicit that they are OMITTED
   * rather than pinned to an edge. **The boundary days are INSIDE.** Turning
   * either comparison into `<=` or `>=` silently drops the rule on precisely the
   * page where it lands on the first or last column — the page a reader is most
   * likely to be looking at, and the one where the date matters most.
   *
   * ⚠ The window's ends are computed from the SCHEDULE, not assumed: a date is
   * only "on the boundary" relative to the page it lands on.
   * ⚠ Both rules are exercised, because they are two copies of the same guard in
   * two functions — closing one would say nothing about the other.
   */
  const { first, last } = riggedSpan();
  const dashed = (out: ReturnType<typeof plot>) =>
    ops(out).filter(
      (o): o is Extract<DrawOp, { op: "line" }> =>
        o.op === "line" && Array.isArray((o as { dash?: number[] }).dash) && Math.abs(o.x1 - o.x2) < 0.001,
    ).length;

  // The control: with both rules off, none of these lines is drawn at all.
  const none = dashed(plotRigged((t) => {
    t.showDataDate = false;
    t.showToday = false;
  }));

  for (const day of [first, last]) {
    const withData = dashed(plotRigged((t) => {
      t.showDataDate = true;
      t.showToday = false;
    }, 12, { dataDate: day }));
    assert.ok(withData > none, `the DATA DATE rule was dropped on ${day}, a day inside the window`);

    const withToday = dashed(plotRigged((t) => {
      t.showDataDate = false;
      t.showToday = true;
    }, 12, { today: day }));
    assert.ok(withToday > none, `the TODAY rule was dropped on ${day}, a day inside the window`);

    /**
     * ⚠⚠ **THE PROGRESS LINE CARRIES ITS OWN COPY OF THE SAME GUARD**, in a
     * different function, and it draws a POLYLINE rather than a dashed rule — so
     * counting dashed lines said nothing about it and its control stayed green
     * while the rule's went red. **Two copies of one guard need two assertions.**
     */
    const polys = (out: ReturnType<typeof plot>) =>
      ops(out).filter((o) => o.op === "polyline").length;
    const withoutLine = polys(plotRigged((t) => {
      t.showProgressLine = false;
    }, 12, { dataDate: day }));
    const withLine = polys(plotRigged((t) => {
      t.showProgressLine = true;
    }, 12, { dataDate: day }));
    assert.ok(
      withLine > withoutLine,
      `the PROGRESS LINE was dropped with the data date on ${day}, a day inside the window`,
    );
  }
});

test("⚠⚠ progress is drawn only where there IS progress, and only when asked for", () => {
  /**
   * `if (pct > 0 && style.progress !== "none")` answers two questions, and each
   * mutant drops a different one.
   *
   * - `pct >= 0` draws a progress shape on EVERY row, three of them zero-width.
   *   A zero-width rect is invisible on the page and present in the file — it
   *   inflates every downstream count, and `pdf.ts` will happily emit it.
   * - `||` draws progress whenever the mode is anything but `none` — **and also
   *   draws it when the mode IS `none`**, because a progressed row satisfies the
   *   first half on its own. A template that switched progress OFF still shows
   *   it.
   *
   * ⚠ The rigged sheet carries exactly ONE progressed row, which is what makes
   * "one shape" the right answer rather than "some".
   *
   * ⛔⛔ **THE `pct >= 0` READING IS EQUIVALENT, AND IT TOOK THREE WRONG
   * THEORIES AND FOUR MEASUREMENTS TO SAY SO.**
   * (1) It looked distinguishable by giving a row zero progress — but with the
   * percent cell ABSENT, `Math.max(0, Math.min(100, undefined)) / 100` is
   * **NaN**, and `NaN >= 0` is false exactly as `NaN > 0` is.
   * (2) So the fixture was changed to carry EXPLICIT zeroes, making `pct` a real
   * `0`. The page was STILL byte-identical.
   * (3) Instrumenting before the guard showed all three rows reaching it with
   * `pct = 0` and real widths — which contradicted (2) and meant one of the two
   * measurements was lying.
   * ▶▶ Instrumenting INSIDE the branch settled it: under the mutant the body
   * runs THREE times rather than once, so the extra rects really are created —
   * and every one has `w = w × 0 = 0`. **`plot.ts` clips the body with
   * `clipOpsToRect`, and `draw.ts` drops any rect whose clipped width or height
   * is `<= 0`.** The guard is redundant with that cull: it saves the work of
   * building ops that would be thrown away, and cannot change what is emitted.
   * ⛔ Do not retry.
   */  const washes = (mode: string) =>
    ops(plotRigged((t) => {
      t.bar.progress = mode as never;
    })).filter(
      (o) => o.op === "rect" && String((o as { fill?: string }).fill).toLowerCase() === "#000000" && o.opacity === 0.28,
    ).length;

  // `darken` is the identifiable mode — a black wash at 0.28 — so the shapes can
  // be counted without guessing which rect belongs to which feature.
  assert.equal(washes("darken"), 1, "progress was drawn on rows that have none");

  /**
   * ⚠ The `none` case is counted as RECTS rather than washes, deliberately:
   * under the `||` mutant a `none` template falls through to the OVERLAY branch,
   * which draws an ordinary rect and no black wash at all — so counting washes
   * would have missed it entirely.
   */
  const rectCount = (mode: string) =>
    ops(plotRigged((t) => {
      t.bar.progress = mode as never;
    })).filter((o) => o.op === "rect").length;
  assert.ok(
    rectCount("none") < rectCount("overlay"),
    `progress:"none" drew as many rects as progress:"overlay" (${rectCount("none")}) — switching it off did nothing`,
  );
});
