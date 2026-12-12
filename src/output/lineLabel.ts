/**
 * Where a date line's label goes in the timescale band — §12.8's "Data date …" and "Today …".
 *
 * ## ⚠⚠ IT MUST NOT LAND ON A TIMESCALE LABEL
 *
 * The label sat at a fixed offset to the RIGHT of its line, in the top tier, on the reasoning that a
 * top-tier label is left-aligned at its cell's start and so "there is usually clear space to the
 * right". Usually is the trouble: when the window STARTS on the data date — the look-ahead's wall
 * print, every time it is anchored there — the line is at the window's left edge, and so is the
 * month's label, and the two were printed over each other (2026-10-03). The same happens
 * whenever a date line falls just before a cell boundary.
 *
 * So the label is placed against what is ALREADY drawn in its band: the preferred spot first (to
 * the right of the line, exactly where it always went, so an uncrowded plot prints the same), then
 * the left of the line, then just clear of each label in the way — nearest the line first. A spot
 * must lie inside the timeline and clear of every obstacle by `gap`. If none does, the label is
 * OMITTED rather than overprinted: the legend and the title block's provenance line both state the
 * data date, and two labels on top of each other state nothing.
 *
 * Pure geometry, so the placement is testable without plotting anything.
 */

/** A horizontal extent already taken in the band. */
export interface Span {
  x1: number;
  x2: number;
}

export interface LineLabelRequest {
  /** The date line's x. */
  lineX: number;
  /** The label's measured width. */
  width: number;
  /** Clearance from the line, and from every obstacle. */
  gap: number;
  /** What is already drawn in the label's band. */
  obstacles: readonly Span[];
  /** The timeline's extent — a label may not leave it. */
  minX: number;
  maxX: number;
}

/** The label's left edge, or null when there is nowhere it fits without overlapping. */
export function placeLineLabel(r: LineLabelRequest): number | null {
  const { lineX, width, gap, obstacles, minX, maxX } = r;
  const right = lineX + gap;
  const left = lineX - gap - width;
  // Just clear of each obstacle, on either side of it.
  const beside = obstacles.flatMap((o) => [o.x2 + gap, o.x1 - gap - width]);
  // ⚠ The preferred spot is FIRST and wins every tie: it is where the label always went, so a plot
  // with room to spare is unchanged.
  const centre = (x1: number) => Math.abs(x1 + width / 2 - lineX);
  const candidates = [right, left, ...beside.sort((a, b) => centre(a) - centre(b))];
  const fits = (x1: number) =>
    x1 >= minX - 1e-9 &&
    x1 + width <= maxX + 1e-9 &&
    // Never across its OWN line: a dashed line through the words reads as neither.
    (x1 >= lineX + gap - 1e-9 || x1 + width <= lineX - gap + 1e-9) &&
    // ⚠ Clear by the gap, not merely not touching: two runs of text a hair apart read as one.
    obstacles.every((o) => x1 + width + gap <= o.x1 + 1e-9 || x1 >= o.x2 + gap - 1e-9);
  return candidates.find(fits) ?? null;
}
