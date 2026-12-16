/**
 * The display list — `spec.md` §12.11, `plan.md` A9.
 *
 * A plotted page is **plain data**: an ordered array of primitive draw ops in
 * page pixels, with no canvas, no DOM and no React anywhere near it. `plot.ts`
 * produces it, `svg.ts` serialises it, and a rasteriser can consume the same
 * array without either of them changing.
 *
 * This is what makes A9 enforceable rather than aspirational. The screen
 * renderer draws straight into a `CanvasRenderingContext2D` inside a React
 * component; there is no shared surface here to drift back onto. And because the
 * list is data, "what does this template actually plot" is an assertion in a
 * unit test rather than a screenshot someone has to look at.
 *
 * Two rules hold for every op:
 *
 * 1. **Coordinates are absolute page pixels.** No transforms, no nesting, no
 *    current-point state. An op means the same thing wherever it appears in the
 *    array, so a test can assert on one op without replaying the ones before it.
 * 2. **Paint order is array order.** Later ops cover earlier ones. There are no
 *    z-indices to reconcile between two backends.
 */

import {
  clipSegmentToCircle,
  clipSegmentToPolygon,
  clipToRect,
  fillSegments,
  flattenFill,
  gradientEndpoints,
  isSolidFill,
  polygonBounds,
  type BarFill,
  type HatchFill,
  type PatternFill,
} from "../model/barFill";

/** Re-exported so existing importers of `draw` keep working; the geometry is
 *  shared with the canvas via `model/barFill.ts`. */
export { clipToRect };


/**
 * §12.7's stroke cap. Named on the op rather than assumed by each backend: SVG
 * defaults to `butt` and a PDF content stream defaults to 0 (also butt), so a
 * missing cap agrees today — but "they happen to agree" is how two backends
 * drift, and the whole point of the display list is that they cannot.
 */
export type LineCap = "butt" | "round" | "square";

export interface Dash {
  /** Dash/gap lengths in page pixels. Empty is solid. */
  pattern: number[];
}

/**
 * §12.7's gradient, resolved to ABSOLUTE endpoints (`model/barFill.ts`).
 *
 * ⚠ **One type for every op that can carry a ramp**, not one per op. Two
 * structurally identical declarations are two things to keep in step, and the
 * backends key their `<defs>` and `/Shading` resources off these six fields.
 */
export interface Gradient {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  from: string;
  to: string;
}

/**
 * The ramp an op carries, if any.
 *
 * ⚠⚠ **Backends must ask THIS, never `op.op === "rect"`.** Both gradient
 * collectors were written as `if (op.op !== "rect" || !op.gradient) continue`,
 * so the day a second op type gained a ramp it would have been skipped — and an
 * SVG `fill="url(#id)"` with no matching `<defs>` entry paints NOTHING, so the
 * bar would have disappeared rather than looked plain. A predicate over the
 * FIELD cannot go stale when an op type is added.
 */
export function gradientOf(op: DrawOp): Gradient | undefined {
  return "gradient" in op ? op.gradient : undefined;
}

/**
 * What this op came from, if anything — see {@link OpSource}.
 *
 * ⚠ A predicate over the FIELD, on `gradientOf`'s reasoning: every op type
 * carries it, so a check written against one op's shape would go stale the day
 * another gained a source.
 */
export function sourceOf(op: DrawOp): string | undefined {
  return op.from;
}

/**
 * What a drawn op CAME FROM — §12.11's layout designer, and nothing else.
 *
 * ⚠⚠ **A display list op has always been anonymous, and that is why nothing on
 * a plotted page can be selected.** The preview injects the SVG inline, so the
 * elements are in the DOM and a click lands on one — but the click has no way to
 * learn which annotation drew it. This is the smallest thing that makes
 * selection possible at all.
 *
 * ⚠ **INERT.** It is carried, emitted by `svg.ts` as `data-from`, and read by
 * nothing that draws. It must not change a single pixel of any backend's output,
 * which `npm run output:sweep` is how to prove rather than to assert.
 *
 * ⚠ NOT a z-order, a name, or a handle. It is the id of the thing in the MODEL
 * that produced this op, so an edit can be applied to the model rather than to
 * the page — a page is a rendering and editing one edits nothing.
 */
export type DrawLayer = "chrome" | "grid" | "timescale" | "links" | "bars" | "annotations";

export interface OpSource {
  from?: string;
  /** Semantic layer hint used when emitting layered vector exports. */
  layer?: DrawLayer;
}

/** Tag a newly appended range of ops with a semantic layer without overwriting already-tagged ops. */
export function tagLayer(ops: DrawOp[], startIdx: number, layer: DrawLayer): void {
  for (let i = startIdx; i < ops.length; i++) {
    if (!ops[i]!.layer) ops[i]!.layer = layer;
  }
}

export interface RectOp extends OpSource {
  op: "rect";
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  /** Corner radius in page pixels — §12.7's "rounded" bar shape. */
  radius?: number;
  opacity?: number;
  dash?: number[];
  /**
   * §12.7's gradient fill, resolved to ABSOLUTE endpoints (`model/barFill.ts`).
   *
   * ⚠ `fill` still carries the FLATTENED colour whenever this is set. A backend
   * that cannot draw a ramp therefore needs no special case — it paints a
   * sensible solid and the page is merely plainer, never blank. Every backend
   * here does draw it, but the invariant is what makes adding a fourth safe.
   */
  gradient?: Gradient;
  /** §12.7's stroke cap. Applies to the stroke only. */
  cap?: LineCap;
}

export interface LineOp extends OpSource {
  op: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  strokeWidth?: number;
  opacity?: number;
  dash?: number[];
  /** §12.7's stroke cap. Applies to the stroke only. */
  cap?: LineCap;
}

export interface PolygonOp extends OpSource {
  op: "polygon";
  /** Closed automatically. Milestone diamonds, chevrons, summary end caps. */
  points: [number, number][];
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  /**
   * §3.5's dash array, for the shapes that are not rectangles.
   *
   * ⚠ A rect already carried one and a polygon did not, so "Status = Delayed →
   * dashed" drew dashed on a rectangular bar and solid on a chevron — the same
   * rule, two answers, decided by a shape the author picked for other reasons.
   */
  dash?: number[];
  /**
   * §12.7's gradient fill, resolved to ABSOLUTE endpoints (`model/barFill.ts`).
   *
   * ⚠ Carries the SAME invariant as `RectOp.gradient`: `fill` still holds the
   * flattened colour whenever this is set, so a backend that cannot ramp paints
   * a sensible solid rather than nothing. That matters more here than on a rect
   * — an SVG `fill="url(#missing)"` paints NOTHING at all, so a backend that
   * forgot this op would silently lose the bar rather than draw it plainly.
   */
  gradient?: Gradient;
  /** §12.7's stroke cap. Applies to the stroke only. */
  cap?: LineCap;
}

export interface PolylineOp extends OpSource {
  op: "polyline";
  points: [number, number][];
  stroke: string;
  strokeWidth?: number;
  opacity?: number;
  dash?: number[];
  /** Draw a filled arrowhead at the last point — relationship lines. */
  arrow?: boolean;
  /** §12.7's stroke cap. Applies to the stroke only. */
  cap?: LineCap;
}

export interface CircleOp extends OpSource {
  op: "circle";
  cx: number;
  cy: number;
  r: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  /**
   * §12.7's gradient — a circular milestone is the one bar shape that is neither
   * a rect nor a polygon, and it must not be the one that quietly loses its fill.
   * Same invariant: `fill` still carries the flattened colour.
   */
  gradient?: Gradient;
}

export type TextAnchor = "start" | "middle" | "end";
export type TextBaseline = "top" | "middle" | "alphabetic";

export interface TextOp extends OpSource {
  op: "text";
  x: number;
  y: number;
  text: string;
  /** Page pixels, already converted from the template's point sizes. */
  size: number;
  family: string;
  fill: string;
  anchor?: TextAnchor;
  baseline?: TextBaseline;
  weight?: number;
  italic?: boolean;
  opacity?: number;
  /**
   * The box this text was fitted to, kept for the backend to clip against.
   *
   * `plot.ts` has *already* truncated `text` to fit (see `fitText`), so a correct
   * backend never actually clips. It is carried anyway because the estimator is
   * an estimator: a backend with real font metrics can clip the last glyph
   * instead of letting one character of a bar label bleed over the page margin.
   */
  maxWidth?: number;
  /**
   * §12.7's column header angle, in degrees from horizontal, 0–90.
   *
   * ⚠ **Rotation is about the op's OWN anchor point**, not about the page or a
   * bounding box, so `x`/`y` still mean what they mean for unrotated text and a
   * backend that ignored this would draw the header in the right PLACE, merely
   * flat. That is the failure to prefer: a legible header in the wrong
   * orientation beats one rotated about the page origin and off the sheet.
   *
   * ⚠ Positive angles read BOTTOM-TO-TOP, ascending left to right — §12.7 fixes
   * the direction because it is otherwise decided by whichever transform someone
   * writes first, and top-to-bottom is legible and wrong in Latin script.
   */
  angle?: number;
}

/**
 * §12.9's logo — an image placed on the page.
 *
 * ⚠ The `src` is a `data:` URI carried on the TEMPLATE (`output/image.ts`), not
 * a path and not a handle into a store. That is the ruling A8 forced: document
 * bytes live behind a `DocStore` in another product, and a logo is excluded from
 * that boundary precisely because it is small enough to be template data.
 */
export interface ImageOp extends OpSource {
  op: "image";
  x: number;
  y: number;
  w: number;
  h: number;
  src: string;
  opacity?: number;
}

export type DrawOp = RectOp | LineOp | PolygonOp | PolylineOp | CircleOp | TextOp | ImageOp;

/** One plotted page: its geometry, and everything drawn on it, in paint order. */
export interface PlottedPage {
  /** 1-based. Matches `PageLayout.index`. */
  index: number;
  total: number;
  widthPx: number;
  heightPx: number;
  /**
   * The page's PHYSICAL size. Carried alongside the pixel size because they mean
   * different things: pixels are the coordinate space the ops live in, and
   * millimetres are what the page actually is. A backend that emits only pixels
   * produces an A3 that prints at whatever size the printer guesses.
   */
  widthMm: number;
  heightMm: number;
  /**
   * §12.6's bleed in page pixels — how far this SHEET extends past the finished
   * page on every side, so the trim box is `(bleedPx, bleedPx)` to
   * `(widthPx - bleedPx, heightPx - bleedPx)`.
   *
   * ⚠ On the page and not only on `PageLayout`, because a backend that knows
   * where the trim is can emit it (PDF's `/TrimBox`) — and because a caller
   * asking "where does this get cut" should not have to re-derive it from the
   * template.
   */
  bleedPx: number;
  ops: DrawOp[];
}

/**
 * The arrowhead for a polyline drawn with `arrow: true`.
 *
 * Shared rather than left to each backend, so SVG and canvas put the same
 * triangle in the same place. Returns null for a degenerate final segment,
 * which happens whenever two linked bars land on the same pixel column.
 */
export function arrowHead(
  points: [number, number][],
  size: number,
): [number, number][] | null {
  if (points.length < 2 || size <= 0) return null;
  const [x2, y2] = points[points.length - 1];
  const [x1, y1] = points[points.length - 2];
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return null;
  const ux = dx / len;
  const uy = dy / len;
  // Perpendicular, for the two back corners.
  const px = -uy;
  const py = ux;
  const half = size * 0.45;
  return [
    [x2, y2],
    [x2 - ux * size + px * half, y2 - uy * size + py * half],
    [x2 - ux * size - px * half, y2 - uy * size - py * half],
  ];
}

// ---------------------------------------------------------------------------
// Text fitting
// ---------------------------------------------------------------------------

/**
 * Average glyph width as a fraction of the font size.
 *
 * ⚠ **This is an estimate, and it is deliberately one.** Real metrics need a
 * font to be loaded and measured, which would drag a DOM (or a font parser) into
 * a module whose entire value is being pure. The estimate is tuned to run
 * slightly *wide* for the sans-serif stack we ship, so a label that fits by this
 * measure fits in fact — erring the other way would clip real text.
 *
 * §12.11 asks for WYSIWYG fidelity between the designer and the plot. That holds
 * as long as *both* use this function, which they do, because both consume the
 * display list. What it does not yet give is fidelity to a *third* renderer with
 * real metrics; when the designer measures text for real, this becomes an
 * injected metric function rather than a constant.
 */
const AVG_GLYPH_RATIO = 0.54;

export function estimateTextWidth(text: string, size: number): number {
  return text.length * size * AVG_GLYPH_RATIO;
}

/**
 * How wide a run of text will actually be.
 *
 * ⚠⚠ **Injected, not global.** A module-level measurer would make `fitText`
 * return different answers for the same arguments depending on what some other
 * module did earlier — and `output/` is pure precisely so that "what does this
 * template plot" is a unit test rather than a screenshot. It is threaded through
 * instead, which is more code and keeps the property.
 *
 * ⚠ `bold` is a parameter because bold advances are not the regular ones. A
 * column header measured with the regular face fits by a hair and then overflows
 * when drawn — the failure `summaryRow` already produced once, where a 9pt bold
 * date ran past a column sized for 8pt.
 */
export type MeasureText = (text: string, size: number, bold?: boolean) => number;

/**
 * Truncate to fit, with an ellipsis — §12.7's label overflow rule.
 *
 * Returns the empty string when not even an ellipsis fits, because a lone "…"
 * in a column is noise that tells the reader nothing.
 */
export function fitText(
  text: string,
  size: number,
  maxWidth: number,
  /**
   * ⚠ Defaults to the ESTIMATOR, so every existing caller keeps its behaviour
   * exactly. A caller with real metrics passes them; one without is no worse off
   * than before this parameter existed.
   */
  measure: MeasureText = estimateTextWidth,
  bold = false,
): string {
  if (maxWidth <= 0) return "";
  const w = (t: string) => measure(t, size, bold);
  if (w(text) <= maxWidth) return text;
  const ellipsis = "…";
  if (w(ellipsis) > maxWidth) return "";
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (w(text.slice(0, mid) + ellipsis) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? "" : text.slice(0, lo).trimEnd() + ellipsis;
}

// ---------------------------------------------------------------------------
// Hatching
// ---------------------------------------------------------------------------

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Clip a page's body ops to a box — §12.6's tiling, and the reason it matters.
 *
 * A bar that starts before this tile and ends after it is *legitimately* on both
 * pages, and each page must draw only its own share. Without this, every tile
 * draws the whole programme and the parts belonging to other tiles simply run
 * off the sheet: on a 2480px A3 the demo programme reached x=3533.
 *
 * ⚠ It looks fine in SVG and is still wrong. An `<svg>` viewport hides the
 * overflow, so the bug is invisible in a browser preview while the display list
 * — the thing a PDF or plotter backend consumes — carries geometry a metre past
 * the page edge. Clip in the list, not in the backend, or every backend has to
 * remember to do it and one of them will not.
 *
 * Shapes are clipped by kind: rects intersect, lines are cut, polygons have
 * their points clamped, and a circle or a text anchor outside the box is dropped
 * whole — a milestone diamond whose day is on the next tile belongs on that
 * tile, not squashed against this one's edge.
 */
export function clipOpsToRect(ops: DrawOp[], box: Rect): DrawOp[] {
  const out: DrawOp[] = [];
  const x0 = box.x;
  const x1 = box.x + box.w;
  const y0 = box.y;
  const y1 = box.y + box.h;
  const clampX = (v: number) => Math.min(x1, Math.max(x0, v));
  const clampY = (v: number) => Math.min(y1, Math.max(y0, v));

  for (const op of ops) {
    switch (op.op) {
      case "rect": {
        const nx = clampX(op.x);
        const ny = clampY(op.y);
        const nw = clampX(op.x + op.w) - nx;
        const nh = clampY(op.y + op.h) - ny;
        if (nw <= 0 || nh <= 0) continue;
        out.push({ ...op, x: nx, y: ny, w: nw, h: nh });
        break;
      }
      case "line": {
        const seg = clipToRect(op.x1, op.y1, op.x2, op.y2, box);
        if (!seg) continue;
        out.push({ ...op, x1: seg[0], y1: seg[1], x2: seg[2], y2: seg[3] });
        break;
      }
      case "polygon":
      case "polyline": {
        const xs = op.points.map((p) => p[0]);
        const ys = op.points.map((p) => p[1]);
        // Entirely outside on any axis — drop rather than collapse it onto the
        // edge as a zero-width sliver.
        if (Math.max(...xs) < x0 || Math.min(...xs) > x1) continue;
        if (Math.max(...ys) < y0 || Math.min(...ys) > y1) continue;
        out.push({
          ...op,
          points: op.points.map(([px, py]) => [clampX(px), clampY(py)] as [number, number]),
        });
        break;
      }
      case "circle":
        if (op.cx < x0 || op.cx > x1 || op.cy < y0 || op.cy > y1) continue;
        out.push(op);
        break;
      case "text":
        if (op.x < x0 || op.x > x1 || op.y < y0 || op.y > y1) continue;
        out.push(op);
        break;
      case "image":
        // Kept whole or dropped, like a rect's own rule below it — a partially
        // clipped logo is a cropped logo, which is worse than an absent one.
        if (op.x < x0 || op.x > x1 || op.y < y0 || op.y > y1) continue;
        out.push(op);
        break;
      default:
        /**
         * ⚠⚠ **A new op type must NEVER fall out of this function silently.**
         * There was no default here, so an op type added to `DrawOp` was dropped
         * by every clipped page — and a clipped page is every tiled plot. The
         * failure would look like "the logo does not print on page 2", which
         * reads as a layout bug and is not one.
         *
         * TypeScript narrows `op` to `never` here, so a NEW member of the union
         * makes this line a compile error rather than a runtime silence.
         */
        out.push(op satisfies never);
        break;
    }
  }
  return out;
}

/**
 * The stroke a hatch's or a pattern's segments are drawn with.
 *
 * ⚠⚠ **A `dots` pattern needs a ROUND cap or it paints absolutely nothing.**
 * `fillSegments` expands dots into segments 0.01px long — deliberately, so every
 * backend draws them with the line machinery it already has rather than gaining
 * a circle primitive — and a butt cap on a 0.01px line is an empty rectangle.
 * The canvas has always set `lineCap = "round"` for exactly this reason
 * (`Gantt.tsx`), so dots drew on screen and were INVISIBLE in every plotted
 * artifact: SVG, PNG and PDF alike. Found by rasterising a sheet of shapes and
 * seeing a row of plain background where the dots should be.
 *
 * ⚠ Hatch keeps a BUTT cap. A round cap there pushes half a stroke-width of ink
 * past each clipped end, i.e. outside the outline the fill was clipped to — and
 * the canvas cannot show that difference because `ctx.clip()` trims it. Butt
 * here is what makes the screen and the page agree, not what makes them differ.
 *
 * ⚠ One helper for all three fill builders, so a rect, a chevron and a circle
 * cannot end up with three answers to "how is this ink drawn".
 */
function inkOf(
  fill: HatchFill | PatternFill,
  opacity?: number,
): { stroke: string; strokeWidth: number; cap?: LineCap; opacity?: number } {
  return {
    stroke: fill.color,
    strokeWidth: fill.weight,
    ...(fill.kind === "pattern" && fill.style === "dots" ? { cap: "round" as const } : {}),
    ...(opacity !== undefined ? { opacity } : {}),
  };
}

/**
 * Expand ANY §12.7 fill into ordinary ops for a bar.
 *
 * ⚠ **This is the one place a fill becomes geometry**, and every backend takes
 * the result rather than interpreting the fill itself. That is the same rule
 * hatching already followed and for the same reason: a fill that each backend
 * interpreted would ramp, phase and space subtly differently in SVG, on canvas
 * and in the PDF, and "same list, same picture" would stop being true without
 * anything looking wrong in isolation.
 *
 * A solid fill is one rect. A gradient is one rect carrying resolved endpoints
 * AND its flattened colour. A hatch or pattern is a background rect (when it has
 * one) plus clipped line segments.
 */
export function fillOps(
  rect: Rect,
  fill: BarFill,
  opts: { opacity?: number; radius?: number; stroke?: string; strokeWidth?: number } = {},
): DrawOp[] {
  const base = { op: "rect" as const, x: rect.x, y: rect.y, w: rect.w, h: rect.h, ...opts };

  if (isSolidFill(fill)) return [{ ...base, fill }];

  if (fill.kind === "gradient") {
    const { x0, y0, x1, y1 } = gradientEndpoints(fill, rect);
    return [
      {
        ...base,
        // ⚠ The flattened colour rides along with the ramp — see `RectOp.gradient`.
        fill: flattenFill(fill),
        gradient: { x0, y0, x1, y1, from: fill.from, to: fill.to },
      },
    ];
  }

  const ops: DrawOp[] = [];
  // A background is optional: without one the hatch lets the row shading or a
  // baseline bar beneath show through, which is what "hatch over" usually means.
  if (fill.background) ops.push({ ...base, fill: fill.background });
  else if (opts.stroke) ops.push({ ...base, fill: undefined });

  for (const [x1, y1, x2, y2] of fillSegments(fill, rect)) {
    ops.push({ op: "line", x1, y1, x2, y2, ...inkOf(fill, opts.opacity) });
  }
  return ops;
}

/**
 * Expand any §12.7 fill into ordinary ops for a bar that is NOT a rectangle —
 * a chevron, a milestone diamond, a flag.
 *
 * ⚠⚠ **The fill is generated over the shape's BOUNDING BOX and then clipped to
 * its outline**, which is precisely what the canvas does with `ctx.clip()` in
 * `render/gantt/Gantt.tsx`. That is not an implementation detail — it is the
 * reason a hatched chevron phases identically on screen and on the page. Fitting
 * the ramp or the hatch to the outline instead would make the same rule draw two
 * different bars, and neither would be wrong on its own.
 *
 * ⚠ Rich fills used to stop at the rectangular bar: a chevron, a hairline and a
 * milestone took `flattenFill`'s single colour, so "phase rows → chevron" plus
 * "phase rows → gradient" silently dropped the second rule. That was the
 * `sequence.barStyles` gap, and the screen had already closed it.
 */
export function polygonFillOps(
  points: [number, number][],
  fill: BarFill,
  opts: {
    opacity?: number;
    stroke?: string;
    strokeWidth?: number;
    dash?: number[];
    cap?: LineCap;
  } = {},
): DrawOp[] {
  const base = { op: "polygon" as const, points, ...opts };

  if (isSolidFill(fill)) return [{ ...base, fill }];

  const box = polygonBounds(points);

  if (fill.kind === "gradient") {
    const { x0, y0, x1, y1 } = gradientEndpoints(fill, box);
    return [
      {
        ...base,
        // ⚠ The flattened colour rides along with the ramp — see `PolygonOp.gradient`.
        fill: flattenFill(fill),
        gradient: { x0, y0, x1, y1, from: fill.from, to: fill.to },
      },
    ];
  }

  const ops: DrawOp[] = [];
  // The outline still has to be drawn: it carries the background when there is
  // one, and the stroke either way. Without it a hatched chevron with no
  // background would be lines in mid-air with no shape around them.
  if (fill.background) ops.push({ ...base, fill: fill.background });
  else if (opts.stroke) ops.push({ ...base, fill: undefined });

  for (const seg of fillSegments(fill, box)) {
    for (const [x1, y1, x2, y2] of clipSegmentToPolygon(seg, points)) {
      ops.push({ op: "line", x1, y1, x2, y2, ...inkOf(fill, opts.opacity) });
    }
  }
  return ops;
}

/**
 * Expand any §12.7 fill into ordinary ops for a CIRCULAR milestone.
 *
 * ⚠ The third and last clip shape. A circle is reported rather than approximated
 * by `milestonePoints` — a many-sided polygon standing in for one prints visibly
 * faceted at plot scale — so it needs its own clip rather than borrowing the
 * polygon's. Same rule as the other two: the fill is generated over the shape's
 * bounding BOX and clipped to the shape.
 */
export function circleFillOps(
  cx: number,
  cy: number,
  r: number,
  fill: BarFill,
  opts: { opacity?: number; stroke?: string; strokeWidth?: number } = {},
): DrawOp[] {
  const base = { op: "circle" as const, cx, cy, r, ...opts };
  if (isSolidFill(fill)) return [{ ...base, fill }];

  const box = { x: cx - r, y: cy - r, w: r * 2, h: r * 2 };

  if (fill.kind === "gradient") {
    const { x0, y0, x1, y1 } = gradientEndpoints(fill, box);
    return [{ ...base, fill: flattenFill(fill), gradient: { x0, y0, x1, y1, from: fill.from, to: fill.to } }];
  }

  const ops: DrawOp[] = [];
  if (fill.background) ops.push({ ...base, fill: fill.background });
  else if (opts.stroke) ops.push({ ...base, fill: undefined });

  for (const seg of fillSegments(fill, box)) {
    const clipped = clipSegmentToCircle(seg, cx, cy, r);
    if (!clipped) continue;
    ops.push({
      op: "line",
      x1: clipped[0],
      y1: clipped[1],
      x2: clipped[2],
      y2: clipped[3],
      ...inkOf(fill, opts.opacity),
    });
  }
  return ops;
}

/**
 * Expand a hatch fill into explicit clipped line segments.
 *
 * §12.7 offers hatch as a fill and as a progress rendering, and the report
 * family uses it because hatching survives a photocopier where a tint does not.
 *
 * It is expanded **here, into ordinary lines**, rather than being an op that
 * every backend has to implement. An SVG `<pattern>`, a canvas `createPattern`
 * and a PDF tiling pattern anchor their phase differently, so the same template
 * would hatch at three subtly different offsets and the "same list, same
 * picture" property would quietly stop being true. Segments are segments.
 */
export function hatchLines(
  rect: Rect,
  opts: { angleDeg?: number; spacing: number; stroke: string; strokeWidth?: number; opacity?: number },
): LineOp[] {
  const { spacing, stroke, strokeWidth = 1, opacity } = opts;
  const angle = ((opts.angleDeg ?? 45) * Math.PI) / 180;
  const out: LineOp[] = [];
  if (spacing <= 0 || rect.w <= 0 || rect.h <= 0) return out;

  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  // Normal to the hatch direction; lines are laid out along it at `spacing`.
  const nx = -dy;
  const ny = dx;
  // Project the four corners onto the normal to find the range to cover.
  const corners: [number, number][] = [
    [rect.x, rect.y],
    [rect.x + rect.w, rect.y],
    [rect.x, rect.y + rect.h],
    [rect.x + rect.w, rect.y + rect.h],
  ];
  const projections = corners.map(([cx, cy]) => cx * nx + cy * ny);
  const min = Math.min(...projections);
  const max = Math.max(...projections);
  const span = Math.hypot(rect.w, rect.h);

  // Centre each candidate line on the rect before clipping. `n * d` is the point
  // on the line closest to the *origin*, which for a rect anywhere down the page
  // can be hundreds of pixels away — extending ±span from there misses the rect
  // entirely and hatches nothing.
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const along = cx * dx + cy * dy;

  // Anchor to absolute page coordinates, not to the rect's own origin, so
  // adjacent hatched bars line up instead of each starting its own phase.
  const first = Math.ceil(min / spacing) * spacing;
  for (let d = first; d <= max; d += spacing) {
    const px = nx * d + dx * along;
    const py = ny * d + dy * along;
    const seg = clipToRect(px - dx * span, py - dy * span, px + dx * span, py + dy * span, rect);
    if (!seg) continue;
    out.push({ op: "line", x1: seg[0], y1: seg[1], x2: seg[2], y2: seg[3], stroke, strokeWidth, opacity });
  }
  return out;
}
