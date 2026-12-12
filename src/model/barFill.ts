/**
 * Bar fills — `spec.md` §12.7's "Fill — solid, gradient, hatch, pattern, or
 * none", shared by the screen (§3.5) and output (§12.7).
 *
 * §12.7 says which style a bar gets "is decided by the same ordered rule list as
 * §3.5, resolved per property", so a fill is one vocabulary used by the Gantt,
 * the SVG/PDF/PNG plotter and the rules panel alike — not three.
 *
 * ⚠ Named `barFill`, not `fill`: `model/fill.ts` is §3.2's fill HANDLE, an
 * unrelated feature about dragging a series down a column.
 *
 * ⚠ **A bare string is still a solid fill.** Every existing rule, palette entry
 * and shipped template writes a colour string, and they all keep working
 * untouched. The richer fills are additions to the union, never a migration.
 *
 * ⚠ **Everything here resolves to explicit geometry**, inherited from
 * `output/draw.ts`'s note on hatching: an SVG `<pattern>`, a canvas
 * `createPattern` and a PDF tiling pattern anchor their phase differently, so
 * the same template would hatch at three subtly different offsets and "same
 * list, same picture" would quietly stop being true. Hatch and pattern expand to
 * segments; a gradient resolves to two ABSOLUTE endpoints, so the three backends
 * interpolate the identical ramp rather than each deciding what "45°" means
 * against its own box.
 */

import { z } from "zod";
import type { Point } from "./barShape";

export const HatchFillSchema = z
  .object({
    kind: z.literal("hatch"),
    /** The line colour. */
    color: z.string().default("#333333"),
    /** Drawn behind the lines. Omitted leaves whatever is underneath showing. */
    background: z.string().optional(),
    angleDeg: z.number().default(45),
    spacing: z.number().positive().default(4),
    weight: z.number().positive().default(1),
  })
  .strict();

export const PatternFillSchema = z
  .object({
    kind: z.literal("pattern"),
    /** §12.7 says "pattern" without enumerating; these two read at bar size. */
    style: z.enum(["crosshatch", "dots"]).default("crosshatch"),
    color: z.string().default("#333333"),
    background: z.string().optional(),
    spacing: z.number().positive().default(5),
    weight: z.number().positive().default(1),
  })
  .strict();

export const GradientFillSchema = z
  .object({
    kind: z.literal("gradient"),
    from: z.string().default("#00a2ff"),
    to: z.string().default("#004a7a"),
    /** 0° runs left→right; 90° top→bottom. */
    angleDeg: z.number().default(0),
  })
  .strict();

/** A colour string is a solid fill — the form everything already writes. */
export const BarFillSchema = z.union([
  z.string(),
  HatchFillSchema,
  PatternFillSchema,
  GradientFillSchema,
]);

export type HatchFill = z.infer<typeof HatchFillSchema>;
export type PatternFill = z.infer<typeof PatternFillSchema>;
export type GradientFill = z.infer<typeof GradientFillSchema>;
export type BarFill = z.infer<typeof BarFillSchema>;

export function isSolidFill(fill: BarFill): fill is string {
  return typeof fill === "string";
}

// ---------------------------------------------------------------------------
// Flattening
// ---------------------------------------------------------------------------

/** `#rgb` / `#rrggbb` → 0–255 triple. Unparseable reads as mid grey. */
export function rgbOf(color: string): [number, number, number] {
  const s = color.trim().replace(/^#/, "");
  const hex =
    s.length === 3
      ? s
          .split("")
          .map((c) => c + c)
          .join("")
      : s;
  if (!/^[0-9a-f]{6}$/i.test(hex)) return [128, 128, 128];
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
}

function toHex([r, g, b]: [number, number, number]): string {
  const h = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

/**
 * A visible band colour derived from a bar's own fill — §12.7's `banded` shape
 * when nothing supplies a second colour.
 *
 * ⚠ **Lives HERE, not in `output/template.ts`**, even though the template is what
 * usually names the colour. Both renderers need it — a band that was a different
 * colour on screen and on the page would be the exact drift `barFill.ts` and
 * `barShape.ts` were created to prevent — and `render/` may not import from
 * `output/` (§5's model → engine → render rule, `plan.md` A9). `model/` is the one
 * place below both of them.
 *
 * ⚠ **Lightens a dark bar and darkens a light one**, rather than always
 * darkening. A fixed "×0.7" is invisible on an already-dark bar, and on a
 * monochrome plot — where §12.7's `mono` variant has pulled everything toward
 * grey — the band would silently stop existing in precisely the output the
 * variant is for: "the A3 that goes in the monthly report is very often
 * photocopied".
 */
export function contrastBand(color: string): string {
  const rgb = rgbOf(color);
  // Rec. 709 luma, the same weights `applyVariant` uses: an equal-weight average
  // makes saturated red and saturated green the same brightness, and the band
  // would flip direction between two colours that look nothing alike.
  const y = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const shift = y < 128 ? 0.42 : -0.34;
  const move = (c: number) => (shift > 0 ? c + (255 - c) * shift : c * (1 + shift));
  return toHex([move(rgb[0]), move(rgb[1]), move(rgb[2])]);
}

/**
 * The single colour that best stands in for a fill.
 *
 * ⚠ **Every rich fill still carries one**, deliberately: it is what a consumer
 * draws when it cannot express the real thing — a legend swatch, a board card,
 * the monochrome print variant — so nothing anywhere has to special-case "this
 * fill has no colour". A gradient flattens to its MIDPOINT rather than to either
 * end, because either end misrepresents half the bar.
 */
export function flattenFill(fill: BarFill): string {
  if (isSolidFill(fill)) return fill;
  if (fill.kind === "gradient") {
    const a = rgbOf(fill.from);
    const b = rgbOf(fill.to);
    return toHex([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);
  }
  // Hatch and pattern: the background if there is one, else the ink.
  return fill.background ?? fill.color;
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

export interface FillRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A clipped line, `[x1, y1, x2, y2]`. */
export type Segment = [number, number, number, number];

/**
 * Liang–Barsky clip of a segment to a rect, or null when it misses entirely.
 *
 * ⚠ Lives here rather than only in `output/draw.ts` because the canvas needs the
 * same answer. Two implementations would hatch the screen and the page
 * differently, which is the exact failure the hatching note warns about.
 */
export function clipToRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r: FillRect,
): Segment | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - r.x, r.x + r.w - x1, y1 - r.y, r.y + r.h - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      // Parallel to this edge: inside or wholly out, no clipping to do.
      if (q[i] < 0) return null;
      continue;
    }
    const t = q[i] / p[i];
    if (p[i] < 0) {
      if (t > t1) return null;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return null;
      if (t < t1) t1 = t;
    }
  }
  return [x1 + t0 * dx, y1 + t0 * dy, x1 + t1 * dx, y1 + t1 * dy];
}

/**
 * Is the point inside the polygon? Ray casting, even-odd.
 *
 * ⚠ Even-odd rather than non-zero winding, matching SVG's `fill-rule` default
 * and a PDF `f` — every bar outline here is a SIMPLE polygon, where the two
 * rules agree, but the clip and the shape it clips to must not be one rule apart
 * if a self-crossing outline is ever authored.
 */
function pointInPolygon(px: number, py: number, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * The parts of a segment that lie inside a polygon.
 *
 * ⚠⚠ **A polygon, not a rect, because a chevron is CONCAVE.** Its notch cuts
 * into the left edge, so the Liang–Barsky clip above — which assumes a convex
 * half-plane per edge — would keep the hatch lines crossing the notch. Every
 * crossing is collected instead, and each resulting interval is kept or dropped
 * by testing its MIDPOINT, which is the one test that does not care how many
 * times the outline folds.
 *
 * ⚠ This is what lets the page hatch a chevron the way the screen already does.
 * The canvas gets the same answer for free from `ctx.clip()`; without this the
 * plotter had no way to ask the question and fell back to a flattened colour.
 */
export function clipSegmentToPolygon(seg: Segment, polygon: Point[]): Segment[] {
  if (polygon.length < 3) return [];
  const [sx, sy, ex, ey] = seg;
  const dx = ex - sx;
  const dy = ey - sy;

  // The two endpoints, plus every parameter at which the segment crosses an edge.
  const ts = [0, 1];
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i];
    const [bx, by] = polygon[(i + 1) % polygon.length];
    const gx = bx - ax;
    const gy = by - ay;
    const denom = dx * gy - dy * gx;
    // Parallel. An overlap along a collinear edge is bounded by the crossings of
    // the edges either side of it, so nothing is lost by skipping it here.
    if (denom === 0) continue;
    const t = ((ax - sx) * gy - (ay - sy) * gx) / denom;
    const u = ((ax - sx) * dy - (ay - sy) * dx) / denom;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
  }
  ts.sort((a, b) => a - b);

  const out: Segment[] = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i];
    const t1 = ts[i + 1];
    // A zero-width interval is a vertex the segment merely touched.
    if (t1 - t0 <= 1e-9) continue;
    const mid = (t0 + t1) / 2;
    if (!pointInPolygon(sx + dx * mid, sy + dy * mid, polygon)) continue;
    const last = out[out.length - 1];
    const x0 = sx + dx * t0;
    const y0 = sy + dy * t0;
    // Two kept intervals that meet — a crossing at a vertex the line passes
    // straight through — are one segment. Emitting both paints the same pixels
    // and doubles the op count on exactly the shape this exists for.
    if (last && Math.abs(last[2] - x0) < 1e-9 && Math.abs(last[3] - y0) < 1e-9) {
      last[2] = sx + dx * t1;
      last[3] = sy + dy * t1;
      continue;
    }
    out.push([x0, y0, sx + dx * t1, sy + dy * t1]);
  }
  return out;
}

/**
 * The part of a segment that lies inside a circle, or null when none does.
 *
 * ⚠ A circle is the one milestone shape that is not a polygon — `milestonePoints`
 * reports it rather than approximating it, because a many-sided stand-in prints
 * visibly faceted at plot scale. So the clip cannot be the polygon one either,
 * and this solves the quadratic instead of walking edges.
 */
export function clipSegmentToCircle(
  seg: Segment,
  cx: number,
  cy: number,
  r: number,
): Segment | null {
  const [sx, sy, ex, ey] = seg;
  const dx = ex - sx;
  const dy = ey - sy;
  const fx = sx - cx;
  const fy = sy - cy;
  const a = dx * dx + dy * dy;
  if (a === 0) {
    // A zero-length segment is a dot from a pattern fill: in or out, no interval.
    return fx * fx + fy * fy <= r * r ? seg : null;
  }
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  const t0 = Math.max(0, (-b - root) / (2 * a));
  const t1 = Math.min(1, (-b + root) / (2 * a));
  if (t1 <= t0) return null;
  return [sx + dx * t0, sy + dy * t0, sx + dx * t1, sy + dy * t1];
}

/** The axis-aligned box a polygon sits in — the frame a fill is generated over. */
export function polygonBounds(points: Point[]): FillRect {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/**
 * The hatch lines covering `rect`, clipped to it.
 *
 * ⚠ Anchored to ABSOLUTE page coordinates, not to the rect's own origin, so
 * adjacent hatched bars line up instead of each starting its own phase.
 */
export function hatchSegments(
  rect: FillRect,
  opts: { angleDeg?: number; spacing: number },
): Segment[] {
  const { spacing } = opts;
  const out: Segment[] = [];
  if (spacing <= 0 || rect.w <= 0 || rect.h <= 0) return out;

  const angle = ((opts.angleDeg ?? 45) * Math.PI) / 180;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  // Normal to the hatch direction; lines are laid out along it at `spacing`.
  const nx = -dy;
  const ny = dx;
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
  // on the line closest to the ORIGIN, which for a rect far down the page can be
  // hundreds of pixels away — extending ±span from there misses the rect
  // entirely and hatches nothing.
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const along = cx * dx + cy * dy;

  const first = Math.ceil(min / spacing) * spacing;
  for (let d = first; d <= max; d += spacing) {
    const px = nx * d + dx * along;
    const py = ny * d + dy * along;
    const seg = clipToRect(px - dx * span, py - dy * span, px + dx * span, py + dy * span, rect);
    if (seg) out.push(seg);
  }
  return out;
}

/** Every segment a hatch or pattern fill draws inside `rect`. */
export function fillSegments(fill: HatchFill | PatternFill, rect: FillRect): Segment[] {
  if (fill.kind === "hatch") {
    return hatchSegments(rect, { angleDeg: fill.angleDeg, spacing: fill.spacing });
  }
  if (fill.style === "crosshatch") {
    return [
      ...hatchSegments(rect, { angleDeg: 45, spacing: fill.spacing }),
      ...hatchSegments(rect, { angleDeg: -45, spacing: fill.spacing }),
    ];
  }
  // Dots: a very short segment at each lattice point. With a round cap a
  // near-zero-length stroke IS a dot, so every backend draws it with the line
  // machinery it already has rather than gaining a circle primitive.
  const out: Segment[] = [];
  const s = fill.spacing;
  const x0 = Math.ceil(rect.x / s) * s;
  const y0 = Math.ceil(rect.y / s) * s;
  for (let y = y0; y <= rect.y + rect.h; y += s) {
    for (let x = x0; x <= rect.x + rect.w; x += s) {
      out.push([x, y, x + 0.01, y]);
    }
  }
  return out;
}

/**
 * A gradient resolved to two ABSOLUTE endpoints across `rect`.
 *
 * ⚠ Resolved here, once, rather than by each backend. SVG, canvas and PDF all
 * take two points and interpolate identically between them — but each has its
 * own idea of how an *angle* maps onto a box, so passing the angle down would
 * let the same template ramp three different ways. Same reasoning as hatching.
 *
 * The line runs through the rect's centre and is long enough that the ramp spans
 * the whole box at any angle.
 */
export function gradientEndpoints(
  fill: GradientFill,
  rect: FillRect,
): { x0: number; y0: number; x1: number; y1: number } {
  const angle = (fill.angleDeg * Math.PI) / 180;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  // Half-extent of the box along the gradient direction: the projection of the
  // half-diagonal onto it. Anything shorter leaves a flat band at each end.
  const half = (Math.abs(dx) * rect.w + Math.abs(dy) * rect.h) / 2;
  return {
    x0: cx - dx * half,
    y0: cy - dy * half,
    x1: cx + dx * half,
    y1: cy + dy * half,
  };
}
