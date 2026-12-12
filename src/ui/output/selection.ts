/**
 * §12.11's layout designer — what a click selected, and where to draw the
 * outline for it.
 *
 * ⚠⚠ **The outline is NEVER a display-list op.** It is drawn as a DOM overlay
 * over the preview, because a display list that can carry a selection handle is
 * one that can print it — and `output/`'s whole property is that the preview and
 * the PDF consume the same list. A handle that reached a client's PDF would be
 * the worst possible version of this feature.
 *
 * ⚠ Pure, and separate from the component, on this repo's usual reasoning:
 * `fileDialogModel.ts` beside `FileChooser.tsx`, `columnRules.ts` beside its
 * dialog. There is no React test harness here, so geometry left inside a
 * component is geometry no test can reach.
 */

/** The minimum of a `DOMRect` this needs — so a test can supply plain objects. */
export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The box that covers every rect, expressed relative to `origin`.
 *
 * ⚠⚠ **The UNION, because one annotation draws several elements.** A callout is
 * a text box, a leader and a label; outlining only the element that was clicked
 * would put a box round the leader and leave the text outside it, which reads as
 * having selected something else. §12.9's own vocabulary is that these are ONE
 * annotation.
 *
 * ⚠ Relative to an origin rather than in viewport coordinates: the overlay is
 * positioned inside the page container, and the page SCALES with the window —
 * `getBoundingClientRect` already reports the scaled geometry, so subtracting
 * the container's own origin is all that is needed and no zoom factor appears
 * anywhere. A zoom factor here would be a second opinion about the scale.
 *
 * Returns null for an empty set: "nothing is selected" and "something is
 * selected and has no extent" are different, and only one of them draws.
 */
export function unionBox(rects: Iterable<RectLike>, origin: { left: number; top: number }): Box | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  let any = false;
  for (const r of rects) {
    any = true;
    left = Math.min(left, r.left);
    top = Math.min(top, r.top);
    right = Math.max(right, r.right);
    bottom = Math.max(bottom, r.bottom);
  }
  if (!any) return null;
  return {
    x: left - origin.left,
    y: top - origin.top,
    // ⚠ Never negative. A zero-extent element — an empty text run, a
    // degenerate line — would otherwise produce a box with negative width,
    // which CSS silently ignores, so the selection would simply not appear and
    // nothing would say why.
    w: Math.max(0, right - left),
    h: Math.max(0, bottom - top),
  };
}

/**
 * How far to inflate the outline so it sits AROUND the element, not on it.
 *
 * ⚠ In screen pixels, deliberately not page pixels: it is chrome, and chrome
 * should be the same thickness whatever the page is zoomed to. Page-relative
 * padding would vanish on an A0 and swamp a milestone label on a slide.
 */
export const SELECTION_PAD = 3;

export function inflate(box: Box, by = SELECTION_PAD): Box {
  return { x: box.x - by, y: box.y - by, w: box.w + by * 2, h: box.h + by * 2 };
}
