/**
 * Selecting several bars on the timeline — Ctrl/Cmd-click, Shift-click and the rubber band
 * (2026-10-06). Pure: which gesture a press is, and which bars a band touches. The selection they
 * write is the grid's own (`store/rowSelection.ts`).
 *
 * ⚠⚠ **The rubber band starts ONLY on empty timeline space** — a press that is not on a bar (a
 * row's empty band beside its bar, or below the last row — where there is no canvas, so since
 * 2026-10-18 the surface's own press starts it: `onBareSurface`). Measured before choosing, 2026-10-06: a
 * drag on empty space did NOTHING here (it selected the row under the press and stopped), and the
 * timeline pans with Shift+scroll, the scroll bars and Alt+←/→ — never with a drag — so the band
 * takes no gesture away. A press ON a bar is still the bar's (move, resize, progress, link).
 * ⚠ A press on empty space that does not travel `BAND_START` pixels is still the old click: it
 * selects the row under it, as it always has.
 */

import type { BarBox, Zone } from "./hitTest";

/** How far (px, either axis) a press on empty space must travel before it is a band, not a click. */
export const BAND_START = 4;

/** A rectangle in CONTENT coordinates — the space `BarBox` is measured in. */
export interface Band {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The band between the press and the pointer, whichever way it was drawn. */
export function bandBetween(a: { x: number; y: number }, b: { x: number; y: number }): Band {
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

/** Whether a press has travelled far enough to be a band. */
export function isBand(dx: number, dy: number): boolean {
  return Math.abs(dx) >= BAND_START || Math.abs(dy) >= BAND_START;
}

/**
 * A held band SCROLLS the timeline when the pointer is taken past its edge (2026-10-07), so a
 * band can reach bars off screen — faster the further past: `AUTO_SCROLL_RATE` pixels a frame for
 * each pixel past, never more than `AUTO_SCROLL_MAX` (about 2,400 px a second at 60 frames).
 *
 * ⚠ The edge is `AUTO_SCROLL_ZONE` pixels INSIDE the pane, not the pane's edge itself: a timeline
 * flush against the screen's edge (a maximised window) leaves no room past it for the pointer to go.
 */
export const AUTO_SCROLL_ZONE = 8;
export const AUTO_SCROLL_RATE = 0.5;
export const AUTO_SCROLL_MAX = 40;

/**
 * How far to scroll this frame along one axis, for a pointer at `p` over a pane from `lo` to `hi`
 * (the visible content, scroll bars excluded) — negative toward `lo`, 0 well inside.
 */
export function autoScrollStep(p: number, lo: number, hi: number): number {
  const before = lo + AUTO_SCROLL_ZONE - p;
  if (before > 0) return -Math.min(AUTO_SCROLL_MAX, Math.ceil(before * AUTO_SCROLL_RATE));
  const after = p - (hi - AUTO_SCROLL_ZONE);
  if (after > 0) return Math.min(AUTO_SCROLL_MAX, Math.ceil(after * AUTO_SCROLL_RATE));
  return 0;
}

/**
 * The band's moving corner, kept inside the content box (`w` × `h`). ⚠ A band drawn past the content
 * would GROW it — the box is sized by what is in it — and a scrolling band would then chase an edge
 * that keeps moving away.
 */
export function clampToContent(p: { x: number; y: number }, w: number, h: number): { x: number; y: number } {
  return { x: Math.max(0, Math.min(w, p.x)), y: Math.max(0, Math.min(h, p.y)) };
}

/**
 * The area a band may cover, in content coordinates: the content box, or the VISIBLE PANE where that
 * is larger (2026-10-18). A programme shorter than the pane leaves empty surface below its last row,
 * and a band can start there now — clamped to the content alone, its moving corner would be pinned to
 * the last row's foot while the press sat below it. ⚠ The pane, never more: a band inside what is
 * already visible gives the scroller nothing new to scroll to, so it cannot grow the content (see
 * `clampToContent`). `view` is the pane's far edges in content coordinates — scroll offset plus
 * client size, scroll bars excluded.
 */
export function bandArea(content: { w: number; h: number }, view: { right: number; bottom: number }): { w: number; h: number } {
  return { w: Math.max(content.w, view.right), h: Math.max(content.h, view.bottom) };
}

/**
 * Whether a press on the timeline's SURFACE — the scroller the canvas sits in — is on its bare
 * empty space (2026-10-18): below the last row there is no canvas, so a press there lands on the
 * surface itself. A left press there starts a band and a right press opens the timeline's menu, and
 * both ask this one question:
 *
 * - `onSurface` — the press's target is the surface itself or the content box. ⚠ Not the canvas,
 *   which has its own handlers, and not a menu, whose events bubble through React's portal.
 * - and it is INSIDE the client area — ⚠ a press on a SCROLL BAR is the surface's too, and it is the
 *   scroll bar's: a band started there would swallow the drag of the thumb.
 */
export function onBareSurface(p: { onSurface: boolean; x: number; y: number; left: number; top: number; clientWidth: number; clientHeight: number }): boolean {
  return p.onSurface && p.x < p.left + p.clientWidth && p.y < p.top + p.clientHeight;
}

/** A milestone's drawn half-width — the diamond `Gantt.tsx` paints, centred on its day. */
const DIAMOND = 6;

/**
 * Every row whose bar the band TOUCHES — any overlap, not containment: a band that clips the end of
 * a long bar means that bar (the user cannot see, let alone enclose, both ends of a long task at a
 * working zoom). In `order`, which is the displayed rows; a box for a row not shown is ignored.
 *
 * ⚠ A milestone is its DIAMOND, centred on its day, not its zero-width box.
 */
export function barsInBand(boxes: ReadonlyMap<string, BarBox>, band: Band, order: readonly string[], pxPerDay: number): string[] {
  return order.filter((id) => {
    const b = boxes.get(id);
    if (!b) return false;
    const [left, right] =
      b.role === "milestone" ? [b.x + pxPerDay / 2 - DIAMOND, b.x + pxPerDay / 2 + DIAMOND] : [b.x, b.x + Math.max(1, b.width)];
    return left <= band.x1 && right >= band.x0 && b.y <= band.y1 && b.y + b.height >= band.y0;
  });
}

/**
 * What a press on a BAR does to the selection:
 *
 * - `toggle` — Ctrl/Cmd held: the bar joins the selection or leaves it. No drag follows.
 * - `extend` — Shift held: the selection runs from the anchor to this bar, in row order. No drag.
 * - `keep` — a plain press on the body of a bar that is ALREADY one of several selected: the
 *   selection stays, so the drag that follows moves them all. (Released without moving, it becomes
 *   `select` — a plain click on one of a group picks that one.)
 * - `select` — anything else: this bar alone, and the drag that follows is this bar's.
 *
 * ⚠ Only the MOVE zone keeps a group. A resize edge, the progress handle and the link handle are
 * single-bar gestures — what would "resize these four together" mean for four different durations?
 */
export function barPressIntent(p: { mod: boolean; shift: boolean; zone: Zone; inSelection: boolean; selected: number }): "toggle" | "extend" | "keep" | "select" {
  if (p.mod && !p.shift) return "toggle";
  if (p.shift) return "extend";
  if (p.zone === "move" && p.inSelection && p.selected > 1) return "keep";
  return "select";
}
