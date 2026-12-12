/**
 * §12.11's layout designer — turning a drag on the page into an edit to the
 * TEMPLATE.
 *
 * ⚠⚠ **A page is a RENDERING, and editing one edits nothing.** What a drag
 * produces is a new `Anchor`, which is template data; the page it was performed
 * on then re-plots from that. This is why `moveAnchor` takes and returns an
 * anchor rather than moving anything: there is nothing on the page to move.
 *
 * ⚠⚠ **The whole operation is the INVERSE of `resolveAnchor`, taken in the
 * context of the page under the pointer.** That single sentence answers the
 * question that blocked this piece — *what does a drag mean on a tiled or
 * multi-page output?* — because the inverse is page-independent for the two
 * kinds that could have differed: a row anchor is millimetres from its own bar
 * and a date anchor is millimetres from its own day, so dragging a note 10mm
 * right means the same edit whichever tile it was dragged on. Only a page
 * anchor is expressed against the sheet, and there the sheet is the subject.
 *
 * ⚠⚠ **A DRAG NEVER CHANGES AN ANCHOR'S KIND.** Every branch below spreads the
 * anchor it was given, so `kind` — and `rowId`, `date` and `onPage` with it —
 * survives by construction rather than by being copied correctly. A callout
 * pinned to a milestone that quietly became page-pinned would stop following it
 * next month, which is the entire value of §12.9, and it would look exactly
 * like a successful drag on the day it happened.
 *
 * ⚠ Pure and outside the component, like `./selection`: there is no React test
 * harness here, so arithmetic left inside a component is arithmetic no test can
 * reach — and this module is nothing but arithmetic between coordinate spaces,
 * which is the class of bug this repo keeps shipping past a green suite.
 */

import { resolveAnchor, type Anchor, type AnchorContext } from "../../output/annotation";

/** Where the anchor point ended up, and the anchor that puts it there. */
export interface AnchorMove {
  /** The anchor to write to the template. Same `kind` as the input, always. */
  anchor: Anchor;
  /**
   * How far the anchor POINT actually moved, in page pixels — the requested
   * delta after clamping.
   *
   * ⚠ Returned rather than recomputed by the caller so the outline drawn during
   * the gesture and the anchor written at the end of it cannot disagree. They
   * are the same number, produced once.
   */
  moved: { dx: number; dy: number };
}

/**
 * Clamp a point to the drawable content box.
 *
 * ⚠⚠ **The ANCHOR POINT, not the element's box.** Clamping the drawn extent
 * would need that extent in page pixels, which only the DOM knows and only in
 * screen pixels — a second conversion between coordinate spaces, in the module
 * whose entire risk is conversions between coordinate spaces. Clamping the
 * point guarantees the anchor is on the page, so an element can always be
 * dragged back; it does NOT guarantee every part of a wide text box is inside
 * the margins. That is the accepted limit and it is written down rather than
 * discovered.
 */
function clampToContent(x: number, y: number, ctx: AnchorContext): { x: number; y: number } {
  return {
    x: Math.min(Math.max(x, ctx.contentX), ctx.contentX + ctx.contentWidth),
    y: Math.min(Math.max(y, ctx.contentY), ctx.contentY + ctx.contentHeight),
  };
}

/**
 * The anchor that moves `anchor` by `delta` page pixels on this page.
 *
 * Returns `null` when the anchor does not resolve on this page at all — an
 * off-page row, a date outside the tile, a page anchor scoped to another sheet.
 *
 * ⚠⚠ **That case cannot arise from a real drag, and the null is not defensive
 * padding.** An anchor that does not resolve produces no op, so it carries no
 * `data-from` and no click can land on it: you can only drag what is drawn.
 * The null exists so a caller that reaches here by some other route — a
 * keyboard nudge on a stale selection, a conductor action — gets nothing back
 * instead of an anchor computed from a point that was never on this page.
 */
export function moveAnchor(
  anchor: Anchor,
  delta: { dx: number; dy: number },
  ctx: AnchorContext,
): AnchorMove | null {
  const at = resolveAnchor(anchor, ctx);
  if (!at) return null;
  const to = clampToContent(at.x + delta.dx, at.y + delta.dy, ctx);
  const moved = { dx: to.x - at.x, dy: to.y - at.y };

  switch (anchor.kind) {
    case "page":
      /**
       * ⚠ Recomputed from `to` rather than nudged by `moved`, because a page
       * anchor is a FRACTION and the fraction is what is stored. Adding
       * `moved.dx / contentWidth` to `anchor.x` gives the same answer here and
       * drifts the moment the content box is not the box the fraction was taken
       * against — which is the whole reason §12.9 stores a fraction.
       */
      return {
        anchor: {
          ...anchor,
          x: (to.x - ctx.contentX) / ctx.contentWidth,
          y: (to.y - ctx.contentY) / ctx.contentHeight,
        },
        moved,
      };
    case "row":
      /**
       * ⚠ Millimetres from the row's own bar, so the OFFSET moves and the row
       * does not. Dragging never re-targets a row anchor: that is a different
       * edit, it is what the settings panel's row picker is for, and doing it
       * by proximity would silently re-point a callout at whatever bar happened
       * to be under the pointer.
       */
      return {
        anchor: { ...anchor, dx: anchor.dx + moved.dx / ctx.mmToPx, dy: anchor.dy + moved.dy / ctx.mmToPx },
        moved,
      };
    case "date":
      /**
       * ⚠ `dx` is millimetres from the day and `y` is a fraction of the plot
       * BODY, not of the content box — two different spaces in one anchor, and
       * mixing them is how a note ends up in the header. `bodyH` for the
       * vertical, `mmToPx` for the horizontal.
       *
       * ⚠ `y` can legitimately fall outside 0–1: the clamp above keeps the
       * point inside the CONTENT box, which extends above and below the body.
       * A date-anchored note parked in the header strip is a real thing to want
       * and refusing it would be a second, contradictory limit.
       */
      return {
        anchor: { ...anchor, dx: anchor.dx + moved.dx / ctx.mmToPx, y: (to.y - ctx.bodyY) / ctx.bodyH },
        moved,
      };
  }
}

/**
 * Page pixels per screen pixel for a page drawn at `screenWidth`.
 *
 * ⚠⚠ **A zoom factor, deliberately, and deliberately only HERE.** `./selection`
 * measures the outline from `getBoundingClientRect` precisely so that no zoom
 * factor appears in it — a second opinion about the scale is the thing that
 * goes wrong. A drag cannot avoid one: the pointer moves in screen pixels and
 * an anchor is stored in page units, so the conversion has to happen somewhere.
 * It happens in one function, with one caller, rather than inline at each use.
 *
 * ⚠ Guards a zero width. A page not yet laid out reports 0, and dividing by it
 * yields `Infinity`, which reaches the template as `NaN` and plots nothing —
 * silently, because a missing annotation looks like one that was never added.
 */
export function pageScale(pageWidthPx: number, screenWidth: number): number {
  return screenWidth > 0 ? pageWidthPx / screenWidth : 0;
}

/**
 * How far the pointer must travel before a press becomes a drag, in screen
 * pixels.
 *
 * ⚠ Without it every CLICK is a zero-distance drag that writes the anchor back
 * with a rounding error, and selecting an annotation would quietly rewrite the
 * template. The threshold is what makes select and move different gestures.
 */
export const DRAG_THRESHOLD = 3;
