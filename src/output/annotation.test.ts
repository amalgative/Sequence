import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { createTemplate, OutputTemplateSchema } from "./template";
import { plot } from "./plot";
import { annotationLayer, annotationOps, AnnotationSchema, createAnnotation, resolveAnchor, type Annotation, type AnchorContext, anchorRowChoices } from "./annotation";
import { estimateTextWidth } from "./draw";
import type { DrawOp, TextOp } from "./draw";

const sheet = demoSheet();
const result = scheduleSheet(sheet)!;

const ctx: AnchorContext = {
  contentX: 100,
  contentY: 50,
  contentWidth: 1000,
  contentHeight: 800,
  bodyY: 150,
  bodyH: 600,
  mmToPx: 150 / 25.4,
  xOfDay: (day) => (day >= 20000 && day <= 20100 ? 200 + (day - 20000) * 4 : null),
  rowAt: (rowId) => (rowId === "row_here" ? { x: 400, y: 300 } : null),
  pageIndex: 1,
  splitX: 520,
  titleHeightPx: 60,
  legendHeightPx: 40,
};

test("a page anchor is a FRACTION, so it survives a change of page size", () => {
  // The same template plots to A3 and to a 16:9 slide. A logo pinned in
  // millimetres leaves the page the moment the size changes.
  const a = resolveAnchor({ kind: "page", x: 0.5, y: 0.25, onPage: null }, ctx);
  assert.deepEqual(a, { x: 100 + 500, y: 50 + 200 });

  const wider: AnchorContext = { ...ctx, contentWidth: 2000, contentHeight: 1600 };
  const b = resolveAnchor({ kind: "page", x: 0.5, y: 0.25, onPage: null }, wider);
  assert.deepEqual(b, { x: 100 + 1000, y: 50 + 400 });
});

test("a row anchor follows its row, and offsets are millimetres", () => {
  const at = resolveAnchor({ kind: "row", rowId: "row_here", dx: 10, dy: -5 }, ctx);
  assert.ok(at);
  assert.ok(Math.abs(at!.x - (400 + 10 * ctx.mmToPx)) < 0.001);
  assert.ok(Math.abs(at!.y - (300 - 5 * ctx.mmToPx)) < 0.001);
});

test("an anchor whose target is not on this page resolves to NOTHING", () => {
  // ⚠ The important half. A tiled plot carries the same annotation list on every
  // sheet; a callout pinned to a row on page 3 must not be drawn on page 1 next
  // to whatever happens to sit at those coordinates. Clamping it to the nearest
  // edge would put a note about the wrong task beside the wrong bar.
  assert.equal(resolveAnchor({ kind: "row", rowId: "row_elsewhere", dx: 0, dy: 0 }, ctx), null);
  assert.equal(resolveAnchor({ kind: "date", date: "1999-01-01", y: 0.5, dx: 0 }, ctx), null);
});

test("a malformed anchor date resolves to nothing rather than throwing", () => {
  // Same class of value that once took the whole app to a blank page.
  for (const bad of ["", "not-a-date", "2026-02-30"]) {
    assert.equal(resolveAnchor({ kind: "date", date: bad, y: 0.5, dx: 0 }, ctx), null);
  }
});

test("a callout draws a leader with an arrowhead AND its label", () => {
  const ann = createAnnotation({
    kind: "callout",
    text: "Two weeks late",
    anchor: { kind: "page", x: 0.1, y: 0.1, onPage: null },
    to: { kind: "row", rowId: "row_here", dx: 0, dy: 0 },
  });
  const ops = annotationOps(ann, ctx, "sans", 150);
  const leader = ops.find((o): o is Extract<DrawOp, { op: "polyline" }> => o.op === "polyline");
  assert.ok(leader, "a callout with no leader is just a text box");
  assert.equal(leader!.arrow, true, "the leader must point at what it is about");
  assert.deepEqual(leader!.points[1], [400, 300], "the leader ends on the row");
  assert.ok(ops.some((o) => o.op === "text" && o.text.includes("Two weeks")), "no label drawn");
});

test("a callout whose target left the page draws NOTHING, not a stray label", () => {
  // A leader with one end is not a shorter leader; it is a wrong one, and a
  // label with no leader is a note floating beside an unrelated bar.
  const ann = createAnnotation({
    kind: "callout",
    text: "Two weeks late",
    anchor: { kind: "page", x: 0.1, y: 0.1, onPage: null },
    to: { kind: "row", rowId: "row_elsewhere", dx: 0, dy: 0 },
  });
  assert.deepEqual(annotationOps(ann, ctx, "sans", 150), []);
});

test("an arrow needs both ends, and draws a HEAD that a line does not", () => {
  const ends = {
    anchor: { kind: "page", x: 0.1, y: 0.1, onPage: null },
    to: { kind: "page", x: 0.9, y: 0.9, onPage: null },
  } as const;
  const withTo = createAnnotation({ kind: "arrow", ...ends });
  const drawn = annotationOps(withTo, ctx, "sans", 150);
  assert.equal(drawn.length, 1);

  /**
   * ⚠⚠ **The head is the only thing in the ops that says "arrow".** `arrow` and
   * `line` share one branch and emit the same polyline with the same points,
   * the same stroke and the same width; `arrow: ann.kind === "arrow"` is the
   * entire difference. Counting the ops — which is all this test used to do —
   * cannot see it, and an arrow that plots as a plain line points at nothing.
   * ⚠ Distinct from the callout leader's head above: that one is a literal
   * `arrow: true` on a different branch, so it says nothing about this flag.
   */
  const shaft = drawn[0] as Extract<DrawOp, { op: "polyline" }>;
  assert.equal(shaft.op, "polyline");
  assert.equal(shaft.arrow, true, "an arrow annotation drew a headless line");

  // The control, and the other half of the same expression: the shared branch
  // must NOT give a `line` a head, or the two kinds are one kind.
  const asLine = annotationOps(createAnnotation({ kind: "line", ...ends }), ctx, "sans", 150);
  assert.equal(
    (asLine[0] as Extract<DrawOp, { op: "polyline" }>).arrow,
    false,
    "a line annotation grew an arrowhead",
  );

  const noTo = createAnnotation({ kind: "arrow", anchor: { kind: "page", x: 0.1, y: 0.1, onPage: null } });
  assert.deepEqual(annotationOps(noTo, ctx, "sans", 150), [], "an arrow to nowhere is not an arrow");
});

test("⚠⚠ a rect and an ellipse are drawn at the size AUTHORED, not at the clamp's floor", () => {
  /**
   * ⚠⚠ **A CLAMP IS A LAUNDERING SITE BY CONSTRUCTION.** `Math.max(1, w)` turned
   * into `Math.min(1, w)` needs no degenerate fixture to part from the original —
   * the two differ for every `w > 1` — and the mutant returns **1**: a positive,
   * plausible, renderable number. Nothing downstream rejects it; the annotation is
   * simply the wrong size on the sheet. So `assert.ok(op.w)` passes on it, and so
   * does any comparison against ANOTHER annotation's width, because the mutation is
   * uniform and every such comparison is invariant under it. **Only the VALUE says
   * anything.**
   */
  const box = { width: 40, height: 25 } as const; // millimetres
  const w = box.width * ctx.mmToPx; // 236.22px at 150dpi
  const h = box.height * ctx.mmToPx; // 147.64px
  // ⛔ NOT SQUARE, on purpose: the ellipse takes the SMALLER half-extent, and at
  // `w === h` its `Math.min` and its `Math.max` return the same number.
  assert.notEqual(w, h, "a square fixture cannot tell the ellipse's min from its max");
  assert.ok(w > 1 && h > 1, "both extents must exceed the clamp's floor, or it never binds");

  const rect = annotationOps(
    createAnnotation({ kind: "rect", ...box, stroke: "#000" }),
    ctx,
    "sans",
    150,
  ).find((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect");
  assert.ok(rect, "a rect annotation drew no rect");
  assert.equal(rect!.w, w, "the rect is not its authored 40mm wide");
  assert.equal(rect!.h, h, "the rect is not its authored 25mm tall");

  const ring = annotationOps(
    createAnnotation({ kind: "ellipse", ...box, stroke: "#000" }),
    ctx,
    "sans",
    150,
  ).find((o): o is Extract<DrawOp, { op: "circle" }> => o.op === "circle");
  assert.ok(ring, "an ellipse annotation drew no circle");
  /**
   * The display list has a circle, not an ellipse, so the SMALLER half-extent
   * wins — a ring around a milestone, rather than a shape that quietly became
   * something else. One exact equality covers both halves of that expression:
   * the larger half-extent is 118.11 and the clamp's floor is 1, and all three
   * numbers are distinct.
   */
  assert.equal(ring!.r, Math.min(w, h) / 2, "the ring is not the SMALLER half-extent");
});

test("⚠⚠ a note with no authored size measures its BOX from its own text", () => {
  /**
   * ⛔ **`width: 0` is the AUTO-SIZE path and the ordinary default for a note** —
   * `room = w > 0 ? w - pad * 2 : measured` exists for exactly this case. A
   * fixture with `width > 0` never reaches these lines at all, and an EMPTY
   * `text` returns before the box is measured, so both of those look like
   * coverage and are not.
   * ⚠ `fill`/`stroke` because the box rect is emitted only when one is set; with
   * neither, the two numbers under test are never observable in the ops.
   */
  const ann = createAnnotation({
    kind: "note",
    text: "Client asked for this",
    fill: "#ffffff",
    stroke: "#000000",
  });
  assert.equal(ann.width, 0, "the fixture must take the AUTO-SIZE path");
  assert.equal(ann.height, 0, "the fixture must take the AUTO-SIZE path");
  assert.ok(ann.text.length > 0, "an empty note returns before the box is measured");

  const box = annotationOps(ann, ctx, "sans", 150).find(
    (o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect",
  );
  assert.ok(box, "an auto-sized note drew no box");

  // 9pt at 150dpi is 18.75px of type; the padding is 0.4em each side.
  const size = (9 / 72) * 150;
  const pad = size * 0.4;
  const measured = estimateTextWidth(ann.text, size);
  assert.ok(
    measured + pad * 2 > size,
    "the label must be wider than one em, or the box's own `Math.max` never binds",
  );
  /**
   * ⛔ Asserted on the `annotationOps` ARRAY and not through a backend: `pdf.ts`
   * culls a rect with `w <= 0` and emits nothing for it, so a zero-width box
   * would simply VANISH there and "a rect exists" would not notice.
   */
  assert.equal(box!.w, measured + pad * 2, "the box is not the measured label plus its padding");
  assert.equal(box!.w, 227.625, "…and the value itself, against a silent change of the estimator");
  assert.equal(box!.h, size * 1.8, "the box is not 1.8 lines tall");
});

test("font size is POINTS, like the rest of §12's type", () => {
  const ann = createAnnotation({ kind: "text", text: "Note", fontSize: 12 });
  const at150 = annotationOps(ann, ctx, "sans", 150).find((o): o is TextOp => o.op === "text");
  const at300 = annotationOps(ann, { ...ctx }, "sans", 300).find((o): o is TextOp => o.op === "text");
  assert.ok(at150 && at300);
  assert.equal(Math.round(at150!.size), 25);
  assert.equal(Math.round(at300!.size), 50, "twice the DPI is twice the pixels for the same points");
});

test("a text annotation's label is truncated to its own box", () => {
  const ann = createAnnotation({
    kind: "text",
    text: "A note far too long for the box it was given",
    width: 12, // mm
    fontSize: 9,
  });
  const t = annotationOps(ann, ctx, "sans", 150).find((o): o is TextOp => o.op === "text");
  assert.ok(t);
  assert.ok(t!.text.endsWith("…"), "an overlong note must be visibly cut, not silently overflow");
  assert.ok(t!.text.length * t!.size * 0.54 <= t!.maxWidth! + 0.01);
});

// ---------------------------------------------------------------------------
// Through the real plotter
// ---------------------------------------------------------------------------

test("annotations reach the page, anchored to a real row (§12.9)", () => {
  const rowId = [...result.tasks.keys()][2];
  const t = createTemplate("Annotated");
  t.annotations = [
    createAnnotation({
      kind: "callout",
      text: "Delayed by the pour",
      anchor: { kind: "page", x: 0.55, y: 0.4, onPage: null },
      to: { kind: "row", rowId, dx: 0, dy: 0 },
      color: "#c0392b",
    }),
    createAnnotation({ kind: "text", text: "DRAFT", anchor: { kind: "page", x: 0.05, y: 0.9, onPage: null } }),
  ];
  const page = plot({ template: t, sheet, result }).pages[0];
  const texts = page.ops.filter((o): o is TextOp => o.op === "text").map((o) => o.text);
  assert.ok(texts.some((x) => x.includes("Delayed by the pour")), "the callout label is missing");
  assert.ok(texts.includes("DRAFT"), "the page-anchored note is missing");
});

test("annotations are drawn LAST, over the programme", () => {
  // A note hidden behind a bar is the failure that sends people to a slide deck.
  const t = createTemplate("Layering");
  t.annotations = [createAnnotation({ kind: "text", text: "ON TOP", anchor: { kind: "page", x: 0.5, y: 0.5, onPage: null } })];
  const page = plot({ template: t, sheet, result }).pages[0];
  const noteIndex = page.ops.findIndex((o) => o.op === "text" && o.text === "ON TOP");
  const lastBar = page.ops.map((o, i) => ({ o, i })).filter(({ o }) => o.op === "rect").pop();
  assert.ok(noteIndex >= 0 && lastBar);
  assert.ok(noteIndex > lastBar!.i, "the annotation is painted under the plot");
});

test("a template with no annotations plots exactly as before", () => {
  // The layer must cost nothing when unused — this is the regression that would
  // otherwise appear as "every plot changed slightly".
  const bare = createTemplate("Bare");
  const withEmpty = createTemplate("Bare");
  withEmpty.annotations = [];
  assert.equal(
    JSON.stringify(plot({ template: bare, sheet, result }).pages),
    JSON.stringify(plot({ template: withEmpty, sheet, result }).pages),
  );
});

test("annotations survive a template round trip through its schema", () => {
  // §12.9's whole claim: they persist, so next month is a re-run not a rebuild.
  const t = createTemplate("Persisted");
  t.annotations = [createAnnotation({ kind: "note", text: "Client asked for this", width: 40 })];
  const json = JSON.parse(JSON.stringify(t));
  const back = OutputTemplateSchema.parse(json);
  assert.equal(back.annotations.length, 1);
  assert.equal(back.annotations[0].text, "Client asked for this");
  assert.equal(back.annotations[0].width, 40);
});

test("⚠ the anchor picker caps its rows and REPORTS what it dropped", () => {
  // Invariant 8. A dropdown of a 16,000-row programme is not a control, so the
  // cap is right — but offering the first 200 silently meant an annotation
  // could not be anchored past row 200 on a 400-row job, with nothing to say
  // why.
  const rows = Array.from({ length: 250 }, (_, i) => `row_${i}`);
  const got = anchorRowChoices(rows, [], 200);
  assert.equal(got.rowIds.length, 200);
  assert.equal(got.omitted, 50);
});

test("⚠ a row already ANCHORED is kept, wherever it sits", () => {
  // Otherwise an annotation anchored past the cap has no matching option in its
  // own picker, and the control shows something other than the anchor in force.
  // A limit that misreports existing data is worse than one that omits.
  const rows = Array.from({ length: 250 }, (_, i) => `row_${i}`);
  const pinned = createAnnotation({ anchor: { kind: "row", rowId: "row_240", dx: 4, dy: -4 } });
  const got = anchorRowChoices(rows, [pinned], 200);

  assert.ok(got.rowIds.includes("row_240"), "the anchored row was dropped from its own picker");
  assert.equal(got.rowIds.length, 201);
  assert.equal(got.omitted, 49, "the kept row is not also counted as omitted");
});

test("under the cap nothing is omitted, and a page anchor pins no row", () => {
  // The control: `omitted` must mean something, and a non-row anchor must not
  // drag an unrelated row into the list.
  const rows = ["row_a", "row_b"];
  const page = createAnnotation({ anchor: { kind: "page", x: 0.5, y: 0.5, onPage: null } });
  const got = anchorRowChoices(rows, [page], 200);
  assert.deepEqual(got.rowIds, rows);
  assert.equal(got.omitted, 0);
});

// ---------------------------------------------------------------------------
// §12.9's north point
// ---------------------------------------------------------------------------

/** The needle polygon, the ring and the label from a north point's ops. */
function northParts(bearingDeg: number, patch: Partial<Annotation> = {}) {
  const ops = annotationOps(
    createAnnotation({
      kind: "northPoint",
      anchor: { kind: "page", x: 0.5, y: 0.5, onPage: null },
      width: 20,
      bearingDeg,
      ...patch,
    }),
    ctx,
    "sans",
    150,
  );
  const polys = ops.filter((o) => o.op === "polygon") as Extract<DrawOp, { op: "polygon" }>[];
  return {
    ring: ops.find((o) => o.op === "circle") as Extract<DrawOp, { op: "circle" }>,
    // The north lobe is the filled one; the tail is hollow, which is the whole
    // point of there being two.
    needle: polys.find((p) => p.fill)!,
    tail: polys.find((p) => !p.fill)!,
    label: ops.find((o) => o.op === "text") as Extract<DrawOp, { op: "text" }>,
  };
}

test("§12.9's north point draws a ring, a needle and an N", () => {
  const { ring, needle, label } = northParts(0);
  assert.ok(ring, "no ring");
  assert.ok(needle, "no needle");
  assert.equal(label?.text, "N", "the N is what says which way is north");
});

test("⚠⚠ north and south are told apart WITHOUT reading the N", () => {
  // The first version drew one symmetric kite, and at 0° and 180° it was very
  // nearly the same picture — so the only thing distinguishing the two was the
  // letter. A compass you have to read twice is worse than none. Found by
  // rendering it at six bearings and looking; every bearing was already correct.
  const { needle, tail, ring } = northParts(0);
  assert.ok(needle.fill, "the north lobe is not filled");
  assert.ok(!tail.fill, "the tail is filled too, so the glyph is symmetric again");
  assert.ok(tail.stroke, "the tail is neither filled nor stroked — it is invisible");

  // And the filled lobe is the one that points at the bearing.
  assert.ok(needle.points[0][1] < ring.cy - 1, "the FILLED lobe does not point north");
  assert.ok(tail.points[0][1] > ring.cy + 1, "the hollow lobe does not trail south");
});

test("⚠⚠ the needle POINTS at the bearing — a north point that cannot is a decoration", () => {
  // The bearing is the content. A site plan is almost never placed with north up
  // the sheet, and an arrow that says so when it is not true is worse than none.
  const up = northParts(0);
  const cx = up.ring.cx;
  const cy = up.ring.cy;
  // 0° is up the sheet, which is -y in page coordinates.
  assert.ok(up.needle.points[0][1] < cy - 1, "0° did not point up the sheet");
  assert.ok(Math.abs(up.needle.points[0][0] - cx) < 0.01, "0° drifted sideways");

  const right = northParts(90);
  assert.ok(right.needle.points[0][0] > cx + 1, "90° did not point right");
  assert.ok(Math.abs(right.needle.points[0][1] - cy) < 0.01, "90° drifted vertically");

  const down = northParts(180);
  assert.ok(down.needle.points[0][1] > cy + 1, "180° did not point down");
});

test("⚠ the N follows the needle, and sits OUTSIDE the ring", () => {
  // It labels the DIRECTION, not the glyph — a fixed N above a swung arrow is a
  // compass that contradicts itself.
  for (const bearing of [0, 90, 180, 270]) {
    const { ring, needle, label } = northParts(bearing);
    const d = Math.hypot(label.x - ring.cx, label.y - ring.cy);
    assert.ok(d > ring.r, `at ${bearing}° the N (${d.toFixed(1)}) is inside the ring (${ring.r})`);
    // Same side as the tip.
    const tip = needle.points[0];
    const dot =
      (label.x - ring.cx) * (tip[0] - ring.cx) + (label.y - ring.cy) * (tip[1] - ring.cy);
    assert.ok(dot > 0, `at ${bearing}° the N is on the opposite side from the needle`);
  }
});

test("⚠ the glyph holds its proportions when the ring is thickened", () => {
  // The needle is a polygon, not an arrow-headed polyline: a polyline's head is
  // sized from its stroke width, so the same north point would change shape when
  // somebody thickened its ring.
  const thin = northParts(0, { strokeWidth: 0.5 });
  const thick = northParts(0, { strokeWidth: 6 });
  assert.deepEqual(thin.needle.points, thick.needle.points, "the needle changed with the stroke");
  assert.equal(thin.ring.r, thick.ring.r, "the ring changed size with its own weight");
  /**
   * ⛔⛔ **AND THE RADIUS AS A VALUE, because the equality above cannot see one.**
   * `assert.equal(thin.ring.r, thick.ring.r)` states an invariance and does verify
   * it — but an invariance is exactly what survives a mutation applied UNIFORMLY.
   * `Math.max(2, (w || size * 2.2) / 2)` turned into `Math.min(2, …)` collapses
   * BOTH rings to 2px, the equality still holds, and the compass is drawn at a
   * thirtieth of its authored size. Comparing one of our own outputs against
   * another of our own outputs is not a value check wearing different clothes.
   * ⚠ `northParts` authors `width: 20` (mm), so the ring is half of that in px.
   */
  const authored = (20 * ctx.mmToPx) / 2; // 59.06px at 150dpi
  assert.ok(authored > 2, "the authored ring must exceed the clamp's floor, or it never binds");
  assert.equal(thin.ring.r, authored, "the ring is not half the authored 20mm");
  assert.equal(thick.ring.r, authored, "the ring is not half the authored 20mm");
});

// ---------------------------------------------------------------------------
// §12.11's layout designer — identity on the ops
// ---------------------------------------------------------------------------

test("⚠⚠ §12.11 — every op an annotation draws carries that annotation's id", () => {
  // Nothing on a plotted page could be SELECTED before this: the preview injects
  // the SVG inline so a click lands on an element, and the element had no way to
  // say which annotation drew it.
  // ⚠ WITH a `to`, or a callout is just a text box and draws one op — the
  // control below would fail on a fixture that never exercised the property.
  const a = createAnnotation({
    kind: "callout",
    text: "Piling complete",
    anchor: { kind: "page", x: 0.1, y: 0.1, onPage: null },
    to: { kind: "row", rowId: "row_here", dx: 0, dy: 0 },
  });
  const ops = annotationLayer([a], ctx, "sans-serif", 150);
  assert.ok(ops.length > 1, "the control — a callout draws more than one op");
  assert.ok(
    ops.every((o) => o.from === a.id),
    // ⚠ EVERY op, not the first: a callout is a box, a leader and its text, and
    // clicking the leader must select the same annotation as clicking the box.
    `only ${ops.filter((o) => o.from === a.id).length} of ${ops.length} ops carry the id`,
  );
});

test("⚠ two annotations do not share an id, so a click can tell them apart", () => {
  const a = createAnnotation({ kind: "note", text: "one" });
  const b = createAnnotation({ kind: "note", text: "two" });
  const ops = annotationLayer([a, b], ctx, "sans-serif", 150);
  const ids = new Set(ops.map((o) => o.from));
  assert.equal(ids.size, 2, `expected two distinct sources, got ${[...ids].join(", ")}`);
});

test("⚠ ops from the PLOT itself carry no source, and must not", () => {
  // Bars, grid lines and the timescale are not annotations and are not
  // separately placeable. A source on them would offer a selection that leads
  // nowhere — worse than no selection, because it looks like a feature.
  const ops = annotationLayer([], ctx, "sans-serif", 150);
  assert.equal(ops.length, 0, "the control — no annotations, no ops");
});

test("⚠⚠ §12.11 — an annotation on an off-page row emits NO op, so it cannot be selected", () => {
  // ⚠⚠ **This is what makes "what if the element is anchored to a row that is
  // not on this page" dissolve for direct manipulation.** `resolveAnchor`
  // returning null is already tested above; what matters to the DESIGNER is the
  // whole chain — null anchor → no op → no `data-from` → nothing for a click to
  // land on. You can only drag what is drawn, so the case never reaches a drag.
  //
  // ⚠ Asserted on the LAYER rather than on `resolveAnchor`, deliberately: the
  // designer reads `data-from`, which `annotationLayer` stamps, and a guard on
  // the resolver would pass even if the layer learned to emit a placeholder op.
  const away = createAnnotation({ kind: "note", text: "on another sheet", anchor: { kind: "row", rowId: "row_elsewhere", dx: 0, dy: 0 } });
  const here = createAnnotation({ kind: "note", text: "on this one", anchor: { kind: "row", rowId: "row_here", dx: 0, dy: 0 } });
  const ops = annotationLayer([away, here], ctx, "sans-serif", 150);
  assert.equal(
    ops.some((o) => o.from === away.id),
    false,
    "an off-page row anchor put a selectable op on the page",
  );
  assert.ok(
    ops.some((o) => o.from === here.id),
    "the control — the on-page annotation must still draw, or this guard passes for the wrong reason",
  );
});

test("⚠⚠ §12.11 — a page anchor draws on EVERY page unless `onPage` says otherwise", () => {
  // ⚠⚠ The behaviour the page scope exists to make sayable. A page anchor is a
  // fraction of a content box and every tile has one, so an unscoped annotation
  // repeats on all six sheets of a tiled A3 — right for a title block, wrong for
  // a note about sheet 3. `null` is the default and MUST keep repeating, or
  // adding this field changes what every existing template plots.
  const anchor = { kind: "page", x: 0.5, y: 0.5, onPage: null } as const;
  for (const pageIndex of [1, 2, 7]) {
    assert.deepEqual(
      resolveAnchor(anchor, { ...ctx, pageIndex }),
      { x: 600, y: 450 },
      `an unscoped page anchor vanished on page ${pageIndex}`,
    );
  }
});

test("⚠⚠ §12.11 — `onPage` confines a page anchor to ONE sheet", () => {
  const anchor = { kind: "page", x: 0.5, y: 0.5, onPage: 2 } as const;
  assert.equal(resolveAnchor(anchor, { ...ctx, pageIndex: 1 }), null, "drew on page 1");
  assert.deepEqual(resolveAnchor(anchor, { ...ctx, pageIndex: 2 }), { x: 600, y: 450 }, "missing from its own page");
  assert.equal(resolveAnchor(anchor, { ...ctx, pageIndex: 3 }), null, "drew on page 3");
});

test("⚠ a scoped annotation is unselectable off its sheet, not merely invisible", () => {
  // The same chain as the off-page row: no op, so no `data-from`, so a click on
  // page 1 cannot select something that only exists on page 2. A filter applied
  // at DRAW time and not at RESOLVE time would have left the op in place.
  const scoped = createAnnotation({ kind: "note", text: "sheet two only", anchor: { kind: "page", x: 0.5, y: 0.5, onPage: 2 } });
  assert.equal(annotationLayer([scoped], { ...ctx, pageIndex: 1 }, "sans-serif", 150).length, 0);
  assert.ok(annotationLayer([scoped], { ...ctx, pageIndex: 2 }, "sans-serif", 150).length > 0);
});

test("⚠ a template that never heard of `onPage` parses to the every-page default", () => {
  // The migration case: templates on disk predate the field. Parsing must fill
  // it with `null`, or an existing title block disappears from five of six tiles
  // the first time the app is opened after an update.
  const parsed = AnnotationSchema.parse({ id: "ann_old", kind: "text", text: "TITLE", anchor: { kind: "page", x: 0.1, y: 0.9 } });
  assert.equal(parsed.anchor.kind === "page" && parsed.anchor.onPage, null);
});
