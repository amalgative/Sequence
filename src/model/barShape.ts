/**
 * Bar shapes and endpoints — `spec.md` §12.7.
 *
 * "Shape — rectangle, rounded, chevron, hairline, split, banded." and
 * "Endpoints and milestone shapes — diamond, triangle, flag, circle, square, or
 * a supplied icon."
 *
 * ⚠ **Shared geometry, for the same reason fills are** (`model/barFill.ts`): the
 * Gantt and the plotter must agree on where a chevron's notch sits, or a phase
 * ribbon that reads correctly on screen prints with a different profile. One
 * function, two callers.
 *
 * ⚠ **`split` and `banded` were undefined until 2026-07-29** — the two words
 * appeared once each in the whole spec with nothing saying what they looked like,
 * so the enum deliberately carried only the four that drew. §12.7 now defines
 * both, and both are here.
 *
 * ⚠ **Both are GEOMETRY, which is what made them definable at all.** A shape is
 * picked in a named style library, so it may not depend on data the engine has to
 * produce. §12.7 states the consequence explicitly: `split` is NOT the interrupted
 * bar of the established desktop schedulers. A task whose work stops and restarts needs suspend and
 * resume periods that do not exist here, and calling that `split` would have made
 * a bar style silently require engine output.
 */

export const BAR_SHAPES = ["rectangle", "rounded", "chevron", "hairline", "split", "banded"] as const;
export type BarShape = (typeof BAR_SHAPES)[number];

export interface ShapeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * §12.7 `split` — "two stacked bands, each half the bar's height, sharing its
 * span". The upper band carries the bar's own fill; the lower carries the
 * template's second colour, or the same fill at reduced emphasis when there is
 * none.
 *
 * ⚠ **Each band is half the bar, so the pair occupies exactly the bar's box.** A
 * split bar and a rectangle of the same style cover the same pixels and sit on the
 * same centre line — otherwise switching shape would appear to change the bar's
 * height, and §3.5's data-driven height would be measuring something else.
 */
export function splitBands(x: number, y: number, w: number, h: number): { upper: ShapeRect; lower: ShapeRect } {
  // Rounded up so the two halves always cover the parent box: at an odd height,
  // flooring both would leave a one-pixel seam of page showing through the bar.
  const half = Math.max(1, h / 2);
  return {
    upper: { x, y, w, h: half },
    lower: { x, y: y + half, w, h: Math.max(1, h - half) },
  };
}

/**
 * §12.7 `banded` — "a full-height bar with a contrasting horizontal band through
 * its middle third".
 *
 * ⚠ **An annotation ON the bar, not a division OF it.** The caller draws the whole
 * bar first and this on top, so the bar's span, progress shading and endpoints are
 * untouched and still read at a glance. A band that replaced the middle third
 * would make the bar look like two bars with a gap.
 */
export function bandRect(x: number, y: number, w: number, h: number): ShapeRect {
  const third = h / 3;
  return { x, y: y + third, w, h: Math.max(1, third) };
}

export const MILESTONE_SHAPES = ["diamond", "triangle", "circle", "square", "flag"] as const;
export type MilestoneShape = (typeof MILESTONE_SHAPES)[number];

export type Point = [number, number];

/**
 * The outline of a bar shape, or `null` when the shape is drawn as a rectangle
 * (with or without a corner radius) rather than as a polygon.
 *
 * ⚠ Returning null rather than a four-point rectangle is deliberate: a rect op
 * can carry a corner radius and a dash pattern that a polygon cannot, so the
 * common case keeps its richer primitive instead of being flattened into points.
 */
export function barPolygon(shape: BarShape, x: number, y: number, w: number, h: number): Point[] | null {
  if (shape !== "chevron") return null;
  // The notch is clamped to half the bar so a very short chevron degenerates to
  // a triangle rather than folding back on itself.
  const notch = Math.min(h / 2, w / 2);
  return [
    [x, y],
    [x + w - notch, y],
    [x + w, y + h / 2],
    [x + w - notch, y + h],
    [x, y + h],
    [x + notch, y + h / 2],
  ];
}

/** Where a `hairline` bar sits inside its row: a thin band on the centre line. */
export function hairlineRect(
  x: number,
  rowY: number,
  w: number,
  rowHeight: number,
  barHeight: number,
): { x: number; y: number; w: number; h: number } {
  const h = Math.max(1, barHeight * 0.16);
  return { x, y: rowY + rowHeight / 2 - Math.max(0.5, barHeight * 0.08), w, h };
}

/**
 * A milestone's outline. `circle` is the one shape that is not a polygon, so it
 * is reported rather than approximated — a many-sided polygon standing in for a
 * circle prints visibly faceted at plot scale.
 */
export function milestonePoints(
  kind: MilestoneShape,
  cx: number,
  cy: number,
  s: number,
): { points?: Point[]; circle?: boolean } {
  switch (kind) {
    case "circle":
      return { circle: true };
    case "square":
      return {
        points: [
          [cx - s * 0.8, cy - s * 0.8],
          [cx + s * 0.8, cy - s * 0.8],
          [cx + s * 0.8, cy + s * 0.8],
          [cx - s * 0.8, cy + s * 0.8],
        ],
      };
    case "triangle":
      return {
        points: [
          [cx, cy - s],
          [cx + s, cy + s],
          [cx - s, cy + s],
        ],
      };
    case "flag":
      return {
        points: [
          [cx, cy - s],
          [cx + s * 1.6, cy - s * 0.55],
          [cx, cy - s * 0.1],
          [cx, cy + s],
        ],
      };
    case "diamond":
    default:
      return {
        points: [
          [cx, cy - s],
          [cx + s, cy],
          [cx, cy + s],
          [cx - s, cy],
        ],
      };
  }
}
