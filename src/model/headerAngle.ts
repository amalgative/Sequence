/**
 * Angled column headers — `spec.md` §12.7.
 *
 * ⚠⚠ **The rotation is the easy half. THIS is the clause.** §12.7: *"What bounds
 * the text changes with the angle… A header rotated without its bound moving
 * with it is a header truncated to nothing — worse than the horizontal one it
 * replaced."* At 0° a header is bounded by its column's WIDTH; at 90° by the
 * header band's HEIGHT; between them by neither alone.
 *
 * ⚠ **Shared, for the same reason `barShape.ts` and `barFill.ts` are.** §12.7
 * applies this on screen as well as on the page, and a band computed one way by
 * the Gantt and another by the plotter is a header row that changes height when
 * you print it. `model/` is the one place below both.
 *
 * ⚠ Angles are DEGREES from horizontal, 0–90, and §12.7 deliberately allows any
 * value in the range rather than a fixed set — so this is trigonometry, not three
 * cases with a lookup table.
 */

/** Degrees → radians, clamped to the range §12.7 allows. */
function rad(angleDeg: number): number {
  return (Math.min(90, Math.max(0, angleDeg)) * Math.PI) / 180;
}

/**
 * The greatest text length a header may occupy at this angle, along its own
 * baseline — which is the number `fitText` wants.
 *
 * ⚠⚠ **BOTH bounds apply at once, and taking either alone is the bug.** A
 * diagonal header is limited horizontally by its column and vertically by the
 * band; using only the column lets a 60° header run off the top of the page, and
 * using only the band truncates a 15° header that had room to spare.
 *
 * ⚠ At exactly 0° the vertical bound is meaningless (a level header consumes no
 * height beyond its own line) and at exactly 90° the horizontal one is —
 * expressed as the limits rather than as special cases, so nothing jumps as the
 * angle is dragged through them.
 */
export function headerTextRoom(angleDeg: number, columnWidth: number, bandMax: number): number {
  const a = rad(angleDeg);
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  // A near-zero divisor is the limit going to infinity, not a division by zero:
  // that bound simply stops constraining.
  const byWidth = cos < 1e-6 ? Infinity : columnWidth / cos;
  const byBand = sin < 1e-6 ? Infinity : bandMax / sin;
  const room = Math.min(byWidth, byBand);
  return Number.isFinite(room) ? Math.max(0, room) : Math.max(0, columnWidth);
}

/**
 * How tall the header band must be to hold these headers at this angle.
 *
 * §12.7: *"The header band sizes itself to the angle, to a stated maximum.
 * Rotation buys room only if the band may grow into it."*
 *
 * ⚠ `textWidths` are the headers' NATURAL widths — what each would occupy
 * unrotated and untruncated. A header longer than `headerTextRoom` allows will
 * be cut to fit, so its contribution to the band is capped at the same bound;
 * sizing the band to the untruncated text would leave a strip of empty paper
 * above every header on a crowded sheet.
 */
export function headerBandHeight(
  angleDeg: number,
  textWidths: number[],
  columnWidths: number[],
  lineHeight: number,
  bandMax: number,
): number {
  const a = rad(angleDeg);
  const sin = Math.sin(a);
  // A level header is one line tall, whatever it says.
  if (sin < 1e-6) return lineHeight;

  let tallest = 0;
  for (let i = 0; i < textWidths.length; i++) {
    const room = headerTextRoom(angleDeg, columnWidths[i] ?? 0, bandMax);
    tallest = Math.max(tallest, Math.min(textWidths[i], room) * sin);
  }
  // ⚠ Never SHORTER than a level header: the band still has to hold a line of
  // text at any angle, and a 3° header collapsing the row to two pixels is the
  // kind of arithmetic that is correct and absurd.
  return Math.min(bandMax, Math.max(lineHeight, tallest + lineHeight * 0.35));
}

/**
 * §12.7 — where a header sits across its own column's width.
 *
 * ⚠ The angle and the alignment are separate settings because they answer
 * different questions: the angle is how much horizontal room the header needs,
 * and the alignment is where the room it does NOT need goes.
 */
export type HeaderAlign = "start" | "middle" | "end";

/**
 * §12.7's default alignment, which depends on the angle.
 *
 * ⚠ A level header starts at the column's leading edge, where it sits over the
 * cells it names. A rotated one is CENTRED: it is the conventional look and it
 * clears both column rules by the widest margin. One default for both makes one
 * of them wrong, so the field is optional and this decides when it is unset.
 */
export function defaultHeaderAlign(angleDeg: number): HeaderAlign {
  return Math.sin(rad(angleDeg)) < 1e-6 ? "start" : "middle";
}

/**
 * Where a header's text is anchored inside its column.
 *
 * ⚠⚠ **An OPTIONS object, not eight positional numbers.** `columnX`,
 * `columnWidth`, `bandTop`, `bandHeight`, `pad` and `textLength` are all plain
 * numbers in one call, and a transposed pair of them produces a header that is
 * merely in the wrong place — which is exactly the shape of defect this repo
 * keeps finding by rasterising rather than by failing a test.
 */
export interface HeaderAnchorInput {
  angleDeg: number;
  columnX: number;
  columnWidth: number;
  bandTop: number;
  bandHeight: number;
  pad: number;
  align: HeaderAlign;
  /**
   * The FITTED run's natural width — what it measures unrotated, after
   * truncation to `headerTextRoom`.
   *
   * ⚠⚠ **Alignment cannot be done without it, and that is why this parameter
   * exists.** §12.7: the alignment is *"where the room it does not need goes"* —
   * so placing a header requires knowing how much room it needs. Without the
   * length the only reachable answer is to put the run's START at the aligned
   * position, which sends every header's spare room to the same side whatever
   * the alignment says, and runs a long one into the next column.
   */
  textLength: number;
}

export function headerAnchor(
  input: HeaderAnchorInput,
): { x: number; y: number; anchor: "start" | "middle" | "end" } {
  const { angleDeg, columnX, columnWidth, bandTop, bandHeight, pad, align, textLength } = input;
  const a = rad(angleDeg);
  const sin = Math.sin(a);
  const level = sin < 1e-6;

  if (level) {
    /**
     * A level run leans on the text op's own anchor, which places its extent
     * for us — `middle` centres it, `end` ends it there.
     *
     * ⚠ `start` is measured from the column's INNER edge, never from the line.
     * The rule is drawn at `columnX`, so anchoring at `columnX` puts the divider
     * against the first glyph.
     */
    return {
      x:
        align === "middle"
          ? columnX + columnWidth / 2
          : align === "end"
            ? columnX + columnWidth - pad
            : columnX + pad,
      y: bandTop + bandHeight / 2,
      anchor: align === "middle" ? "middle" : align === "end" ? "end" : "start",
    };
  }

  /**
   * ⚠⚠ **A rotated run is placed by its EXTENT, exactly as the level one is.**
   * It ascends left-to-right, so it occupies `textLength · cos` of the column's
   * width; the alignment decides where that span sits and the spare width goes
   * where it was asked to go.
   *
   * ⚠ The bug this replaced put the run's START at the aligned position, which
   * has two consequences and both were visible in the raster: a long header ran
   * a third of a column into its neighbour, and a short one sat in the right
   * half of its column whatever alignment it was given. `middle` and `end` were
   * barely distinguishable, and the level branch three lines up did it the other
   * way — one function, two answers to one question.
   *
   * ⚠ `headerTextRoom` bounds `textLength · cos` to `columnWidth - 2·pad`, so
   * `middle` and `end` cannot push the run back past the leading rule. The
   * `Math.max` says so rather than trusting it: the bound is enforced by a
   * DIFFERENT function, and a caller that fits its text some other way would
   * otherwise get a header hanging off the left of its column.
   */
  const extent = Math.max(0, textLength) * Math.cos(a);
  const spare = Math.max(0, columnWidth - 2 * pad - extent);
  const across =
    columnX +
    pad +
    (align === "middle" ? spare / 2 : align === "end" ? spare : 0);

  /**
   * ⚠⚠ A ROTATED run's glyphs sit to ONE SIDE of its baseline, not astride it.
   * Reading bottom-to-top, the ascenders fall to the LEFT of the baseline — so
   * placing the BASELINE at `across` leaves the visible text off to the left by
   * half its own body. The baseline is shifted back by that half.
   *
   * ⚠ **Scaled by `sin`, because the offset is PERPENDICULAR to the baseline**
   * and only its horizontal component displaces the text across the column. At
   * 90° that is the whole of it; at 5° it is almost none. A constant here made
   * the run jump sideways by the full half-body the instant the angle left 0 —
   * the discontinuity this module's own header says it does not have.
   *
   * ⚠ The op's `anchor` stays `start`: for rotated text the anchor runs ALONG
   * the baseline, which is the vertical, and the vertical placement is `y` —
   * `middle` there would centre the text's LENGTH in the band and leave a long
   * header hanging off the top.
   */
  const halfBody = pad * 0.9 * sin;
  /**
   * ⚠⚠ **Anchored at the BOTTOM of the band, not the top.** A rotated header
   * reads bottom-to-top, so the text ascends AWAY from the cell it labels —
   * anchoring at the top would leave a diagonal header floating with its far end
   * nowhere near its own column.
   */
  return { x: across + halfBody, y: bandTop + bandHeight - pad, anchor: "start" };
}
