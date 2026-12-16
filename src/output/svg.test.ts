import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { createTemplate } from "./template";
import { plot } from "./plot";
import { escapeXml, opToSvg, pagesToSvg, pageToSvg } from "./svg";
import { circleFillOps, fillOps, arrowHead, polygonFillOps, type DrawOp, type PlottedPage } from "./draw";
import { readZip } from "../io/import/zipRead";
import { conductor } from "../conductor/actions";
import { useSheetStore } from "../store/sheetStore";

const sheet = demoSheet();
const result = scheduleSheet(sheet)!;

function samplePages(): PlottedPage[] {
  const t = createTemplate("SVG");
  t.showTitleBlock = true;
  t.title = "M&E first fix <phase 2>";
  return plot({ template: t, sheet, result, dataDate: "2026-01-12" }).pages;
}

test("the page is sized in MILLIMETRES with a pixel viewBox", () => {
  // This is what makes an A3 print as an A3. Pixel-only dimensions leave the
  // physical size to whatever the consumer assumes.
  const [page] = samplePages();
  const svg = pageToSvg(page);
  assert.match(svg, /width="[\d.]+mm"/);
  assert.match(svg, /height="[\d.]+mm"/);
  assert.match(svg, new RegExp(`viewBox="0 0 [\\d.]+ [\\d.]+"`));
  assert.ok(svg.startsWith("<svg xmlns="));
  assert.ok(svg.trimEnd().endsWith("</svg>"));
});

test("ampersands and angle brackets are escaped — an unescaped one breaks the whole file", () => {
  assert.equal(escapeXml(`M&E <first> "fix" 'now'`), "M&amp;E &lt;first&gt; &quot;fix&quot; &apos;now&apos;");
  const svg = pageToSvg(samplePages()[0]);
  assert.match(svg, /M&amp;E first fix &lt;phase 2&gt;/);
  // The naive failure: a raw & survives into the document.
  assert.doesNotMatch(svg, /&(?!amp;|lt;|gt;|quot;|apos;|#)/, "a bare ampersand escaped into the SVG");
});

test("every op kind serialises to a real element", () => {
  assert.match(opToSvg({ op: "rect", x: 1, y: 2, w: 3, h: 4, fill: "#fff" }), /^<rect .*\/>$/);
  assert.match(opToSvg({ op: "line", x1: 0, y1: 0, x2: 5, y2: 5, stroke: "#000" }), /^<line .*\/>$/);
  assert.match(opToSvg({ op: "circle", cx: 1, cy: 1, r: 2, fill: "#000" }), /^<circle .*\/>$/);
  assert.match(
    opToSvg({ op: "polygon", points: [[0, 0], [1, 1], [2, 0]], fill: "#000" }),
    /^<polygon points="0,0 1,1 2,0"/,
  );
  assert.match(
    opToSvg({ op: "text", x: 1, y: 2, text: "Hi", size: 10, family: "sans", fill: "#000" }),
    /<text .*>Hi<\/text>/,
  );
});

/* ── found by mutation, 2026-09-07 ─────────────────────────────────────────
 *
 * ⚠⚠ **A DIMENSION WAS NEVER READ, ONLY THE ELEMENT AROUND IT.** `svg.ts`
 * clamps every emitted dimension with `Math.max(0, …)` so a negative width
 * cannot reach the document — SVG treats a negative `width` as an error and
 * drops the element. Five recorded mutants turn that clamp into
 * `Math.min(0, …)`: `:178`/`:180` (rect), `:225` (circle) and `:237`/`:239`
 * (image). Under any of them EVERY shape of that kind is emitted with a zero
 * dimension — a page that parses perfectly and paints nothing.
 *
 * ⛔⛔ **AND `attr()` DOES NOT LAUNDER IT.** It drops only `undefined` and `""`,
 * so a `0` is written out plainly as `width="0"`. These rows survived because
 * nothing looked, not because the value was hidden.
 *
 * ⛔⛔ **THE COUNTERFACTUAL THAT MUST BE REJECTED:**
 * `assert.match(svg, /width="[\d.]+"/)` PASSES UNDER ALL FIVE, because
 * `[\d.]+` matches `"0"` as happily as `"40"`. **Assert the VALUE, never the
 * shape of the value.**
 */

test("⚠⚠ §12.7 — a dimension reaches the document AT ITS VALUE, not clamped to zero", () => {
  const rect = opToSvg({ op: "rect", x: 1, y: 2, w: 3, h: 4, fill: "#fff" });
  assert.match(rect, /width="3"/, `a rect's width was not its width: ${rect}`);
  assert.match(rect, /height="4"/, `a rect's height was not its height: ${rect}`);

  const circle = opToSvg({ op: "circle", cx: 1, cy: 1, r: 2, fill: "#000" });
  assert.match(circle, /r="2"/, `a circle's radius was not its radius: ${circle}`);

  const image = opToSvg({
    op: "image",
    x: 0,
    y: 0,
    w: 40,
    h: 20,
    src: "data:image/png;base64,AAAA",
  });
  assert.match(image, /width="40"/, `an image's width was not its width: ${image}`);
  assert.match(image, /height="20"/, `an image's height was not its height: ${image}`);
});

test("⚠ …and the clamp it is guarded by still clamps: a NEGATIVE dimension becomes zero", () => {
  // The other half of `Math.max(0, …)`, and the reason it is not simply
  // deleted. A negative `width` is invalid SVG: the renderer drops the element,
  // so a mis-computed bar disappears instead of drawing wrong. Zero is legal
  // and paints nothing, which is the same picture with a valid document.
  assert.match(opToSvg({ op: "rect", x: 1, y: 2, w: -3, h: -4, fill: "#fff" }), /width="0" height="0"/);
  assert.match(opToSvg({ op: "circle", cx: 1, cy: 1, r: -2, fill: "#000" }), /r="0"/);
  assert.match(
    opToSvg({ op: "image", x: 0, y: 0, w: -40, h: -20, src: "data:image/png;base64,AAAA" }),
    /width="0" height="0"/,
  );
});

test("a rounded bar carries a corner radius and a plain one does not", () => {
  assert.match(opToSvg({ op: "rect", x: 0, y: 0, w: 10, h: 4, fill: "#000", radius: 2 }), /rx="2"/);
  assert.doesNotMatch(opToSvg({ op: "rect", x: 0, y: 0, w: 10, h: 4, fill: "#000" }), /rx=/);
});

test("a dashed line emits a dash array", () => {
  const svg = opToSvg({ op: "line", x1: 0, y1: 0, x2: 9, y2: 0, stroke: "#c00", dash: [4, 2] });
  assert.match(svg, /stroke-dasharray="4 2"/);
});

test("an arrowed polyline gets a head, pointing the way the last segment runs", () => {
  const svg = opToSvg({
    op: "polyline",
    points: [
      [0, 0],
      [10, 0],
      [10, 20],
    ],
    stroke: "#000",
    strokeWidth: 2,
    arrow: true,
  });
  assert.match(svg, /<polyline/);
  assert.match(svg, /<polygon/, "arrow: true must actually draw a head");

  // The head sits at the final point and opens backwards along the last segment.
  const head = arrowHead(
    [
      [0, 0],
      [10, 0],
      [10, 20],
    ],
    10,
  )!;
  assert.deepEqual(head[0], [10, 20], "the tip is the polyline's end");
  assert.ok(head[1][1] < 20 && head[2][1] < 20, "the back corners trail behind the tip");
});

test("a degenerate final segment draws no arrowhead rather than a NaN polygon", () => {
  // Two linked bars landing on the same pixel column. A NaN in the points list
  // makes the element silently vanish in some renderers and throw in others.
  assert.equal(arrowHead([[5, 5], [5, 5]], 6), null);
  const svg = opToSvg({
    op: "polyline",
    points: [
      [5, 5],
      [5, 5],
    ],
    stroke: "#000",
    arrow: true,
  });
  assert.doesNotMatch(svg, /NaN/);
  assert.doesNotMatch(svg, /<polygon/);
});

test("no NaN or undefined reaches the document", () => {
  for (const svg of pagesToSvg(samplePages())) {
    assert.doesNotMatch(svg, /NaN/, "a NaN coordinate silently drops the element");
    assert.doesNotMatch(svg, /undefined/);
    assert.doesNotMatch(svg, /="null"/);
  }
});

test("float noise is trimmed rather than serialised in full", () => {
  const svg = opToSvg({ op: "rect", x: 1 / 3, y: 0, w: 1, h: 1, fill: "#000" });
  assert.match(svg, /x="0\.33"/);
});

test("one document per page — SVG has no second page", () => {
  const pages = samplePages();
  const docs = pagesToSvg(pages);
  assert.equal(docs.length, pages.length);
  for (const d of docs) assert.equal(d.match(/<svg /g)?.length, 1);
});

test("serialising is deterministic", () => {
  assert.equal(pageToSvg(samplePages()[0]), pageToSvg(samplePages()[0]));
});

test("§12.7 — a gradient becomes a <linearGradient> in userSpaceOnUse", () => {
  // ⚠ `userSpaceOnUse` matters: the endpoints are ABSOLUTE page coordinates
  // (model/barFill.ts). The SVG default would re-interpret them against each
  // rect's own bounding box and ramp differently from the canvas and the PDF,
  // which is exactly the divergence resolving them once was meant to prevent.
  const ops = fillOps({ x: 20, y: 20, w: 200, h: 60 }, {
    kind: "gradient", from: "#ff0000", to: "#0000ff", angleDeg: 0,
  });
  const svg = pageToSvg({ widthMm: 210, heightMm: 297, widthPx: 595, heightPx: 842, ops, index: 0, total: 1, bleedPx: 0 });

  assert.match(svg, /<defs><linearGradient /);
  assert.match(svg, /gradientUnits="userSpaceOnUse"/);
  assert.match(svg, /stop-color="#ff0000"/);
  assert.match(svg, /stop-color="#0000ff"/);
  assert.match(svg, /fill="url\(#/, "the rect does not reference the gradient");
});

test("the same page rendered twice is byte-identical", () => {
  // Gradient ids are derived from the ramp, not from a counter — so output does
  // not depend on draw order and two renders can be compared.
  const ops = fillOps({ x: 0, y: 0, w: 10, h: 10 }, { kind: "gradient", from: "#abcdef", to: "#123456", angleDeg: 30 });
  const page = { widthMm: 210, heightMm: 297, widthPx: 595, heightPx: 842, ops, index: 0, total: 1, bleedPx: 0 };
  assert.equal(pageToSvg(page), pageToSvg(page));
});

test("a page with no gradient carries no <defs>", () => {
  const ops = fillOps({ x: 0, y: 0, w: 10, h: 10 }, "#123456");
  const svg = pageToSvg({ widthMm: 210, heightMm: 297, widthPx: 595, heightPx: 842, ops, index: 0, total: 1, bleedPx: 0 });
  assert.equal(/<defs>/.test(svg), false);
});

/** A bare A4 page carrying just the ops under test. */
const page = (ops: DrawOp[]): PlottedPage => ({
  index: 1,
  total: 1,
  widthMm: 210,
  heightMm: 297,
  widthPx: 595,
  heightPx: 842,
  // ⚠ An untrimmed fixture. `bleedPx` is REQUIRED rather than optional so every
  // construction site says which it is — an absent one reads as 0 and silently
  // put the trim box at NaN in the first version of the trim-mark test.
  bleedPx: 0,
  ops,
});

test("§12.7 — the stroke cap reaches the SVG", () => {
  const base = { op: "rect" as const, x: 10, y: 10, w: 100, h: 20, stroke: "#000000", dash: [6, 3] };
  assert.match(pagesToSvg([page([{ ...base, cap: "round" as const }])])[0], /stroke-linecap="round"/);
  assert.match(pagesToSvg([page([{ ...base, cap: "square" as const }])])[0], /stroke-linecap="square"/);
  // ⚠ `butt` is the SVG default, so it is NOT emitted — an unstyled plot's
  // markup stays the size it was.
  assert.equal(/stroke-linecap/.test(pagesToSvg([page([{ ...base, cap: "butt" as const }])])[0]), false);
});

// ---------------------------------------------------------------------------
// §12.7's fills on shapes that are not rectangles — `sequence.barStyles`' gap
// ---------------------------------------------------------------------------

const RAMP = { kind: "gradient" as const, from: "#ff0000", to: "#0000ff", angleDeg: 0 };
const CHEVRON: [number, number][] = [
  [0, 0],
  [90, 0],
  [100, 10],
  [90, 20],
  [0, 20],
  [10, 10],
];

/**
 * ⚠⚠ **Every paint reference must resolve.** This is the guard that matters most
 * on this change, because the failure is SILENT and total: an SVG element whose
 * `fill` names a missing paint server is not painted at all, so a `<defs>`
 * collector that skipped polygons would make ramped chevrons VANISH rather than
 * render plainly. Written over the whole document rather than per op type, so it
 * keeps holding when a fourth op gains a ramp.
 */
function danglingRefs(svg: string): string[] {
  const defined = new Set([...svg.matchAll(/<linearGradient id="([^"]+)"/g)].map((m) => m[1]));
  return [...svg.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]).filter((id) => !defined.has(id));
}

test("⚠⚠ a ramped POLYGON references a gradient that is actually defined", () => {
  const svg = pageToSvg(page(polygonFillOps(CHEVRON, RAMP)));
  assert.match(svg, /<polygon /, "the control — no polygon was emitted at all");
  assert.match(svg, /<linearGradient /, "a ramped chevron produced no <defs> entry");
  assert.match(svg, /<polygon[^>]*fill="url\(#/, "the chevron did not reference the ramp");
  assert.deepEqual(danglingRefs(svg), [], "a paint reference resolves to nothing — the shape vanishes");
});

test("⚠ a ramped CIRCLE references a gradient that is actually defined", () => {
  const svg = pageToSvg(page(circleFillOps(40, 40, 12, RAMP)));
  assert.match(svg, /<circle[^>]*fill="url\(#/, "the milestone did not reference the ramp");
  assert.deepEqual(danglingRefs(svg), []);
});

test("no page this product plots leaves a dangling paint reference", () => {
  // The same guard over a real plot, not a hand-built op list.
  for (const p of samplePages()) assert.deepEqual(danglingRefs(pageToSvg(p)), []);
});

test("⚠⚠ TWO DIFFERENT ramps on one page get TWO DIFFERENT gradient ids", () => {
  /**
   * `svg.ts:93`'s hash walks `i < key.length`. The recorded mutant runs it one
   * step too far: `key.charCodeAt(key.length)` is NaN, `(Math.imul(31, h) + NaN) | 0`
   * is 0, and **every gradient on every page collapses to the single id `g0`.**
   * `gradientDefs` then dedupes the second ramp away and both bars paint with
   * the first one's colours.
   *
   * ⛔ **`danglingRefs` CANNOT SEE THIS.** The definition and the reference both
   * carry the collapsed id, so every `url(#…)` still resolves and it returns
   * `[]`. Every gradient fixture above this line uses the SINGLE shared `RAMP`,
   * so there was nothing for a collision to collide with.
   * ▶▶ The property is DISTINCTNESS, and it needs two ramps that differ.
   */
  const RED_TO_BLUE = { kind: "gradient" as const, from: "#ff0000", to: "#0000ff", angleDeg: 0 };
  const GREEN_TO_YELLOW = { kind: "gradient" as const, from: "#00ff00", to: "#ffff00", angleDeg: 0 };
  const svg = pageToSvg(
    page([
      ...fillOps({ x: 0, y: 0, w: 80, h: 20 }, RED_TO_BLUE),
      ...fillOps({ x: 0, y: 40, w: 80, h: 20 }, GREEN_TO_YELLOW),
    ]),
  );

  const ids = [...svg.matchAll(/<linearGradient id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(ids.length, 2, `two distinct ramps must define two <defs> entries, got ${ids.length}`);
  assert.equal(new Set(ids).size, 2, `both ramps were given the same id ${ids[0]} — one bar paints the other's colours`);

  const refs = [...svg.matchAll(/fill="url\(#([^)]+)\)"/g)].map((m) => m[1]);
  assert.equal(refs.length, 2, "the control — both rects must reference a ramp");
  assert.equal(new Set(refs).size, 2, "both rects referenced the SAME paint server");
  assert.deepEqual(danglingRefs(svg), []);
});

test("a hatched chevron emits LINES, and the shape around them", () => {
  const svg = pageToSvg(
    page(
      polygonFillOps(
        CHEVRON,
        { kind: "hatch", color: "#333333", background: "#eeeeee", angleDeg: 45, spacing: 4, weight: 1 },
        { stroke: "#000000" },
      ),
    ),
  );
  const lines = [...svg.matchAll(/<line /g)].length;
  assert.ok(lines > 3, `a hatched chevron drew ${lines} lines`);
  assert.match(svg, /<polygon[^>]*fill="#eeeeee"/, "the hatch lost its background");
});

/**
 * Every attribute name on every element, so a duplicate can be spotted.
 *
 * ⚠ A real XML parse would be better and there is no parser here — adding one is
 * a licence obligation in `notices.ts` for a single assertion. This checks the
 * one well-formedness rule this emitter has actually broken, which beats
 * checking nothing while waiting for the perfect instrument.
 */
function duplicateAttrs(svg: string): string[] {
  const bad: string[] = [];
  for (const el of svg.matchAll(/<([a-zA-Z]+)((?:\s+[a-zA-Z-]+="[^"]*")*)\s*\/?>/g)) {
    const names = [...el[2].matchAll(/([a-zA-Z-]+)="/g)].map((m) => m[1]);
    const seen = new Set<string>();
    for (const nm of names) {
      if (seen.has(nm)) bad.push(`<${el[1]}> repeats ${nm}`);
      seen.add(nm);
    }
  }
  return bad;
}

test("⚠⚠ a ramped element carries ONE fill attribute, not two", () => {
  // The defect this was written for, found 2026-08-19 by rasterising rather than
  // by reading: every gradient site emitted `paint({...op, fill: undefined})` —
  // which writes `fill="none"` — and then appended `fill="url(#…)"`.
  //
  // Two `fill` attributes is not well-formed XML, and the consequence was not
  // one odd bar: librsvg refused the whole DOCUMENT ("Attribute fill redefined"),
  // `png.ts` loads the SVG through an `<img>` so PNG export FAILED outright, and
  // the preview's HTML parser drops the duplicate and keeps `fill="none"`, so the
  // bar drew as an empty outline. Every grep for the ramp, the stops and the
  // reference passed the whole time.
  const RAMP2 = { kind: "gradient" as const, from: "#ff0000", to: "#0000ff", angleDeg: 0 };
  for (const ops of [
    fillOps({ x: 0, y: 0, w: 80, h: 20 }, RAMP2),
    polygonFillOps(CHEVRON, RAMP2),
    circleFillOps(40, 40, 12, RAMP2),
  ]) {
    assert.deepEqual(duplicateAttrs(pageToSvg(page(ops))), []);
  }
});

test("no page this product plots repeats an attribute on any element", () => {
  for (const p of samplePages()) assert.deepEqual(duplicateAttrs(pageToSvg(p)), []);
});

test("⚠ a LINE op's stroke cap reaches the SVG", () => {
  // It never did: `case "line"` wrote stroke, width, dash and opacity and
  // dropped the cap, while the PDF's line case has always written `capOp`.
  const svg = opToSvg({ op: "line", x1: 0, y1: 0, x2: 10, y2: 0, stroke: "#000000", cap: "round" });
  assert.match(svg, /stroke-linecap="round"/, "a round cap was dropped on the way to SVG");
  // Still omitted when it is the default, so unstyled markup stays small.
  assert.doesNotMatch(
    opToSvg({ op: "line", x1: 0, y1: 0, x2: 10, y2: 0, stroke: "#000000" }),
    /stroke-linecap/,
  );
});

test("⚠⚠ a `dots` pattern reaches SVG as something that will actually PAINT", () => {
  // A dot is a 0.01px segment, so it exists only because of the round cap. With
  // a butt cap it is an empty rectangle — which is what every plotted artifact
  // contained: SVG, PNG and PDF all drew a plain background where the dots were,
  // while the canvas drew them correctly because it sets `lineCap = "round"`.
  const dots = { kind: "pattern" as const, style: "dots" as const, color: "#003366", spacing: 6, weight: 2 };
  for (const ops of [
    fillOps({ x: 0, y: 0, w: 60, h: 30 }, dots),
    polygonFillOps(CHEVRON, dots),
    circleFillOps(40, 40, 12, dots),
  ]) {
    const svg = pageToSvg(page(ops));
    const lines = [...svg.matchAll(/<line [^>]*>/g)].map((m) => m[0]);
    assert.ok(lines.length > 3, `a dots fill produced ${lines.length} marks`);
    for (const l of lines) {
      assert.match(l, /stroke-linecap="round"/, `a dot with no round cap paints nothing: ${l}`);
    }
  }
});

test("⚠ a HATCH line takes NO cap at all — `inkOf` sets `round` for `dots` only", () => {
  // The mirror of the rule above, and the reason it is per-fill rather than
  // blanket. A hatch line is clipped to the shape; a round cap would extend half
  // a stroke-width past each clipped end, outside the outline. The canvas cannot
  // show that difference because `ctx.clip()` trims it. ⚠ Nothing sets a cap on
  // a hatch line: the attribute is OMITTED and SVG's own default is butt, which
  // is what makes the screen and the page agree.
  const hatch = { kind: "hatch" as const, color: "#003366", angleDeg: 45, spacing: 5, weight: 2 };
  const svg = pageToSvg(page(polygonFillOps(CHEVRON, hatch)));
  const lines = [...svg.matchAll(/<line [^>]*>/g)].map((m) => m[0]);
  assert.ok(lines.length > 3, "the control — the hatch drew no lines");
  for (const l of lines) assert.doesNotMatch(l, /stroke-linecap/, `a hatch line took a cap: ${l}`);
});

// ---------------------------------------------------------------------------
// §12.11 — AN ATTRIBUTE IS EMITTED WHEN IT DIFFERS FROM ITS DEFAULT AND ABSENT
// WHEN IT EQUALS IT. Six sites emit `opacity`, three emit a cap, one each the
// text anchor and weight, and every one of them is the same copy-pasted idiom:
// `field !== undefined && field !== DEFAULT ? attr(...) : ""`.
//
// ⚠⚠ **TWO DIRECTIONS PER SITE, AND THE DEFAULT MUST BE WRITTEN DOWN.** Each
// site carries three ways to get it wrong and NO SINGLE FIXTURE SEES MORE THAN
// TWO of them — measured, not assumed:
//
//   - a fixture that leaves the field UNSET separates NOTHING, because `attr()`
//     returns `""` for `undefined`, so original and mutant emit the same bytes.
//     (The hatch-cap test below is exactly that shape and closes nothing; it is
//     kept for the branch it really guards, and retitled to say so.)
//   - the EXPLICIT DEFAULT asserting ABSENCE is the only fixture where the
//     original's OMISSION differs from a mutant's EMISSION — it is what catches
//     `!== DEFAULT` flipped to `=== DEFAULT`, and the `&&` widened to `||`.
//   - the NON-DEFAULT asserting PRESENCE WITH THAT EXACT VALUE is the only one
//     where the original's EMISSION differs from a mutant's OMISSION — it is
//     what catches `!== undefined` flipped to `=== undefined`.
//
// Neither direction can see the other's mutant, so a table carrying only one of
// them looks complete and leaves a third of the sites unpinned.
// ⚠ Asserted over ONE op through `opToSvg`, never over a page: six sites emit
// `opacity`, so on a whole document a neighbouring element satisfies a presence
// assertion that the op under test failed.
// ---------------------------------------------------------------------------

/**
 * The arrowhead `<polygon>`, isolated from the `<polyline>` it trails.
 *
 * ⚠ The head is a SECOND element appended to the same string, with its own copy
 * of the opacity idiom. Asserting over the whole string would let the polyline's
 * own `opacity` satisfy an assertion the head failed — the neighbour problem
 * inside one op's markup.
 */
function arrowHeadOf(svg: string): string {
  const i = svg.indexOf("<polygon");
  assert.notEqual(i, -1, "the control — no arrowhead was emitted at all, so the site was never reached");
  return svg.slice(i);
}

test("§12.11 — a RECT's opacity: emitted at 0.5, ABSENT when it is explicitly 1", () => {
  const base = { op: "rect" as const, x: 0, y: 0, w: 40, h: 20, fill: "#003366" };
  assert.match(opToSvg({ ...base, opacity: 0.5 }), /<rect[^>]* opacity="0\.5"/, "a half-transparent bar lost its opacity");
  const atDefault = opToSvg({ ...base, opacity: 1 });
  assert.match(atDefault, /<rect/, "the control — no rect was emitted at all");
  assert.doesNotMatch(atDefault, /opacity/, 'opacity="1" is the SVG default and must not be written');
});

test("§12.11 — a POLYGON's opacity: emitted at 0.25, ABSENT when it is explicitly 1", () => {
  // The same `paint()` line as the rect above, reached by the other op that
  // shares it — a chevron.
  const base = { op: "polygon" as const, points: CHEVRON, fill: "#003366" };
  assert.match(opToSvg({ ...base, opacity: 0.25 }), /<polygon[^>]* opacity="0\.25"/, "a faded chevron lost its opacity");
  const atDefault = opToSvg({ ...base, opacity: 1 });
  assert.match(atDefault, /<polygon/, "the control — no polygon was emitted at all");
  assert.doesNotMatch(atDefault, /opacity/, 'opacity="1" is the SVG default and must not be written');
});

test("§12.11 — a LINE's opacity: emitted at 0.5, ABSENT when it is explicitly 1", () => {
  const base = { op: "line" as const, x1: 0, y1: 0, x2: 10, y2: 0, stroke: "#000000" };
  assert.match(opToSvg({ ...base, opacity: 0.5 }), /<line[^>]* opacity="0\.5"/, "a faded gridline lost its opacity");
  const atDefault = opToSvg({ ...base, opacity: 1 });
  assert.match(atDefault, /<line/, "the control — no line was emitted at all");
  assert.doesNotMatch(atDefault, /opacity/, 'opacity="1" is the SVG default and must not be written');
});

test("§12.11 — a LINE's cap: `round` is emitted, an explicit `butt` is ABSENT", () => {
  // ⚠ The absence half must write `cap: "butt"` DOWN. With the field unset the
  // op carries `undefined`, `attr()` swallows it, and a broken condition emits
  // exactly the same empty string as a correct one.
  const base = { op: "line" as const, x1: 0, y1: 0, x2: 10, y2: 0, stroke: "#000000" };
  assert.match(
    opToSvg({ ...base, cap: "round" as const }),
    /<line[^>]* stroke-linecap="round"/,
    "a round cap was dropped — a `dots` pattern paints nothing without it",
  );
  const atDefault = opToSvg({ ...base, cap: "butt" as const });
  assert.match(atDefault, /<line/, "the control — no line was emitted at all");
  assert.doesNotMatch(atDefault, /stroke-linecap/, "`butt` is the SVG default and must not be written");
});

test("§12.11 — a POLYLINE's opacity: emitted at 0.5, ABSENT when it is explicitly 1", () => {
  // ⚠ No `arrow` here: an arrowhead is a second element carrying its own copy of
  // this idiom, and it would satisfy the presence assertion for the polyline.
  const base = {
    op: "polyline" as const,
    points: [
      [0, 0],
      [10, 10],
    ] as [number, number][],
    stroke: "#000000",
  };
  assert.match(opToSvg({ ...base, opacity: 0.5 }), /<polyline[^>]* opacity="0\.5"/, "a faded link line lost its opacity");
  const atDefault = opToSvg({ ...base, opacity: 1 });
  assert.match(atDefault, /<polyline/, "the control — no polyline was emitted at all");
  assert.doesNotMatch(atDefault, /opacity/, 'opacity="1" is the SVG default and must not be written');
});

test("§12.11 — a POLYLINE's cap: `round` is emitted, an explicit `butt` is ABSENT", () => {
  const base = {
    op: "polyline" as const,
    points: [
      [0, 0],
      [10, 10],
    ] as [number, number][],
    stroke: "#000000",
  };
  assert.match(
    opToSvg({ ...base, cap: "round" as const }),
    /<polyline[^>]* stroke-linecap="round"/,
    "a round cap was dropped on the way to SVG",
  );
  const atDefault = opToSvg({ ...base, cap: "butt" as const });
  assert.match(atDefault, /<polyline/, "the control — no polyline was emitted at all");
  assert.doesNotMatch(atDefault, /stroke-linecap/, "`butt` is the SVG default and must not be written");
});

test("§12.11 — the ARROWHEAD's opacity: emitted at 0.5, ABSENT when it is explicitly 1", () => {
  /**
   * ⚠⚠ **The arrowhead polygon is reachable ONLY through `arrow: true` AND a
   * final segment with length** — `arrowHead()` returns null on a degenerate one
   * (the test above pins that), so a fixture whose last two points coincide
   * renders no head at all and every assertion here would pass vacuously. Hence
   * `[10, 0] → [10, 20]`, and `arrowHeadOf`'s own control.
   */
  const base = {
    op: "polyline" as const,
    points: [
      [0, 0],
      [10, 0],
      [10, 20],
    ] as [number, number][],
    stroke: "#000000",
    strokeWidth: 2,
    arrow: true as const,
  };
  assert.match(
    arrowHeadOf(opToSvg({ ...base, opacity: 0.5 })),
    /^<polygon[^>]* opacity="0\.5"/,
    "the head stayed opaque while the line it caps faded — the two disagree on the page",
  );
  assert.doesNotMatch(
    arrowHeadOf(opToSvg({ ...base, opacity: 1 })),
    /opacity/,
    'opacity="1" is the SVG default and must not be written on the head either',
  );
});

test("§12.11 — an IMAGE's opacity: emitted at 0.5, ABSENT when it is explicitly 1", () => {
  const base = { op: "image" as const, x: 0, y: 0, w: 40, h: 20, src: "data:image/png;base64,AAAA" };
  assert.match(opToSvg({ ...base, opacity: 0.5 }), /<image[^>]* opacity="0\.5"/, "a watermarked logo lost its opacity");
  const atDefault = opToSvg({ ...base, opacity: 1 });
  assert.match(atDefault, /<image/, "the control — no image was emitted at all");
  assert.doesNotMatch(atDefault, /opacity/, 'opacity="1" is the SVG default and must not be written');
});

test("§12.11 — a TEXT's opacity: emitted at 0.5, ABSENT when it is explicitly 1", () => {
  const base = { op: "text" as const, x: 5, y: 9, text: "Piling", size: 12, family: "Inter", fill: "#111111" };
  assert.match(opToSvg({ ...base, opacity: 0.5 }), /<text[^>]* opacity="0\.5"/, "a ghosted label lost its opacity");
  const atDefault = opToSvg({ ...base, opacity: 1 });
  assert.match(atDefault, /<text/, "the control — no text was emitted at all");
  assert.doesNotMatch(atDefault, /opacity/, 'opacity="1" is the SVG default and must not be written');
});

test("§12.11 — a TEXT's anchor: `middle` is emitted, an explicit `start` is ABSENT", () => {
  const base = { op: "text" as const, x: 5, y: 9, text: "Piling", size: 12, family: "Inter", fill: "#111111" };
  assert.match(
    opToSvg({ ...base, anchor: "middle" as const }),
    /<text[^>]* text-anchor="middle"/,
    "a centred label was left anchored at its start and drew off to the right",
  );
  const atDefault = opToSvg({ ...base, anchor: "start" as const });
  assert.match(atDefault, /<text/, "the control — no text was emitted at all");
  assert.doesNotMatch(atDefault, /text-anchor/, "`start` is the SVG default and must not be written");
});

test("§12.11 — a TEXT's weight: 700 is emitted, an explicit 400 is ABSENT", () => {
  const base = { op: "text" as const, x: 5, y: 9, text: "Piling", size: 12, family: "Inter", fill: "#111111" };
  assert.match(
    opToSvg({ ...base, weight: 700 }),
    /<text[^>]* font-weight="700"/,
    "a bold header rendered at the body weight",
  );
  const atDefault = opToSvg({ ...base, weight: 400 });
  assert.match(atDefault, /<text/, "the control — no text was emitted at all");
  assert.doesNotMatch(atDefault, /font-weight/, "400 is the SVG default and must not be written");
});

/**
 * The net under the table — SECOND-CLASS, and it does not replace it.
 *
 * ⚠ An ABSENCE assertion is the one shape that is structurally safe over a whole
 * document: a single offending element fails it, so no neighbour can satisfy it
 * on another's behalf. That is why this one is written over a real `plot()` page
 * while every assertion in the table above is written over a single op.
 * ⛔ **It is worth nothing without the reachability control below.** If the demo
 * page stopped carrying ops AT the defaults, the three `doesNotMatch`es would
 * pass by never being exercised — the counterfactual this repo has shipped
 * before. The counts are measured off this very `plot()` call.
 * ⚠ No `stroke-linecap="butt"` here on purpose: every butt-capped op on this
 * page is a RECT, whose cap site is already pinned, so it could never fire.
 */
test("§12.11 — no element on a real plotted page writes an attribute it could have omitted", () => {
  const pages = samplePages();
  const ops = pages.flatMap((p) => p.ops);
  // ⚠⚠ **A FLOOR, NOT AN EXACT COUNT, AND THE LOOSENING WAS DELIBERATE.** These five
  // began as exact equalities (13 / 3 / 6 / 66 / 13). What they have to prove is that
  // the assertions below are NOT VACUOUS — that some element really does carry each
  // default — and `> 0` proves exactly that. **The exact number contributed nothing to
  // this test's validity and all of its brittleness.**
  // ⛔⛔ AND THE BRITTLENESS WAS NOT HYPOTHETICAL: an exact count on a real plot is the
  // strongest assertion in this repository about what a plotted page CONTAINS, so any
  // mutant ANYWHERE that changed one of these properties reddened THIS file. Two
  // `plot.ts` rows were killed that way — a genuine kill, in the wrong file, with a
  // message about SVG attributes. **A wide net and a wide tripwire are one thing seen
  // from two sides.** The day someone legitimately changes what a page draws they
  // should not be sent here.
  // ▶▶ Those kills belong in `plot.ts`'s own tests as explicit assertions, which is
  // what the boundary and timescale work adds. Same reasoning that removed two
  // subset-checksum pins from `font.test.ts`: do not pin more than the core requires.
  assert.ok(ops.filter((o) => o.op === "rect" && o.opacity === 1).length > 0, "the control — no rect carries opacity 1");
  assert.ok(ops.filter((o) => o.op === "polygon" && o.opacity === 1).length > 0, "the control — no polygon carries opacity 1");
  assert.ok(ops.filter((o) => o.op === "text" && o.opacity === 1).length > 0, "the control — no text carries opacity 1");
  assert.ok(ops.filter((o) => o.op === "text" && o.weight === 400).length > 0, "the control — no text carries weight 400");
  assert.ok(ops.filter((o) => o.op === "text" && o.anchor === "start").length > 0, "the control — no text is anchored start");
  for (const svg of pagesToSvg(pages)) {
    assert.doesNotMatch(svg, /opacity="1"/, "an element wrote the opacity default");
    assert.doesNotMatch(svg, /font-weight="400"/, "an element wrote the font-weight default");
    assert.doesNotMatch(svg, /text-anchor="start"/, "an element wrote the text-anchor default");
  }
});

test("§12.11 layered SVG emits semantic named <g> groups while keeping default SVG byte-identical", () => {
  const pages = samplePages();
  const first = pages[0]!;
  const plain = pageToSvg(first);
  assert.equal(plain.includes("inkscape:groupmode"), false);

  const layered = pageToSvg(first, { layered: true, title: "Master Schedule" });
  assert.ok(layered.includes('xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"'));
  assert.ok(layered.includes("<title>Master Schedule</title>"));
  assert.ok(layered.includes('width="') && layered.includes('mm"'));
  assert.ok(layered.includes('<g id="Layer_Chrome" inkscape:groupmode="layer" inkscape:label="Chrome and Frame" data-layer="chrome">'));
  assert.ok(layered.includes('data-layer="timescale"'));
  assert.ok(layered.includes('data-layer="grid"'));
  assert.ok(layered.includes('data-layer="bars"'));

  // Layer IDs must remain strictly unique even when chrome appears at both back and front
  const ids = [...layered.matchAll(/<g id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, "layer <g> id values must be unique");
});

test("output.exportSvgZip returns a valid ZIP of layered SVG pages", async () => {
  useSheetStore.getState().setSheet(demoSheet());
  const r = await conductor.dispatch("output.exportSvgZip", {});
  assert.equal(r.ok, true, `exportSvgZip failed: ${r.ok === false ? r.error : ""}`);
  const out = r.ok ? (r.result as { pages: number; layered: boolean; bytes: number; base64: string }) : null;
  assert.ok(out && out.pages >= 1);
  assert.equal(out!.layered, true);
  assert.ok(out!.bytes > 500);

  const decoded = new Uint8Array(Buffer.from(out!.base64, "base64"));
  const archive = await readZip(decoded);
  const svgNames = [...archive.files.keys()].filter((name) => name.endsWith(".svg"));
  assert.equal(svgNames.length, out!.pages);

  const dec = new TextDecoder();
  const firstSvg = dec.decode(archive.files.get(svgNames[0]!)!);
  assert.ok(firstSvg.includes('<g id="Layer_Chrome"'));
  assert.ok(firstSvg.includes('data-layer="bars"'));
});
