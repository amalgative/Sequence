/**
 * Bar height scaled from a numeric column — `spec.md` §12.7 and §3.5.
 *
 * §12.7: "Height, as a fixed value **or scaled from a numeric column** (§3.5)."
 * §3.5's worked example says what that means: "Bar height scales with the
 * **Budget** column, **normalized across the sheet**."
 *
 * ⚠ **Normalized across the SHEET, not the page.** The smallest bar means "the
 * smallest budget on this programme", and if the extent were computed per page
 * the same task would be drawn at two heights on a tiled plot — the reader
 * would be comparing bars against a scale that silently changed at the match
 * line. The extent is taken once, over every plotted row.
 *
 * ⚠ **In `model/` because the screen will want it too.** §6.2 already carries
 * "the data-driven bar height of §3.5"; this is the other half of that clause,
 * and the fifth thing to live here rather than in one renderer.
 */

/** The value range a column spans, or `null` when it spans nothing usable. */
export interface Extent {
  min: number;
  max: number;
}

/**
 * The extent of a numeric column over the rows that will be drawn.
 *
 * ⚠ Non-numeric and empty cells are SKIPPED, not treated as zero. A blank
 * budget is "nobody has costed this", and folding it in as 0 would drag the
 * bottom of the scale down and squash every real value against the top.
 */
export function numericExtent(values: readonly unknown[]): Extent | null {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    const n = typeof v === "number" ? v : Number(v);
    if (v === null || v === undefined || v === "" || !Number.isFinite(n)) continue;
    if (n < min) min = n;
    if (n > max) max = n;
  }
  return min === Infinity ? null : { min, max };
}

/**
 * A row's bar-height fraction, scaled from its value.
 *
 * `minFraction` is the height of the smallest value and `maxFraction` the
 * height of the largest; everything between is linear.
 *
 * ⚠ **Every uncertain case falls back to the FIXED height, never to zero.** A
 * zero-height bar is not a small bar, it is an invisible task — a row that
 * silently vanishes from a programme because its Budget cell was empty is far
 * worse than one drawn at the default size. So: no extent, a non-numeric value,
 * a blank cell, or a column where every row holds the same number all give back
 * `maxFraction`, which is the template's own `bar.height`.
 *
 * ⚠ The all-equal case is the one worth stating: `(v - min) / (max - min)` is
 * `0/0` there. Every bar being equally tall is right, and the height they share
 * is the fixed one rather than the floor — a programme where every task costs
 * the same should not plot as a page of hairlines.
 */
export function scaledFraction(
  value: unknown,
  extent: Extent | null,
  minFraction: number,
  maxFraction: number,
): number {
  if (!extent) return maxFraction;
  const n = typeof value === "number" ? value : Number(value);
  if (value === null || value === undefined || value === "" || !Number.isFinite(n)) {
    return maxFraction;
  }
  const span = extent.max - extent.min;
  if (span <= 0) return maxFraction;
  const t = Math.min(1, Math.max(0, (n - extent.min) / span));
  return minFraction + t * (maxFraction - minFraction);
}
