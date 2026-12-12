/**
 * The drag handle between the rail drawer and the dock.
 *
 * ⚠ **Pointer events with capture, not mouse events.** A drag that leaves the
 * handle — which every drag does, immediately — stops receiving `mousemove` on
 * the element. `setPointerCapture` keeps the events coming to this node until
 * release, so the pointer can travel over the dock, the canvas, or off the
 * window and the drag still tracks. It also gives touch and pen the same
 * behaviour for nothing.
 *
 * ⚠ **Live width is the PARENT's state; the store is written on release.** A
 * drag is hundreds of events, and writing each one into `workspaceStore` would
 * re-render every subscriber of that store — the rail, the menu bar and the
 * profile select — a few hundred times to move a divider. `onDrag` updates one
 * local value in the shell; `onCommit` fires once, on pointer up.
 */

import { useRef } from "react";
import { RAIL_DEFAULT_WIDTH, RAIL_MAX_WIDTH, RAIL_MIN_WIDTH } from "../../model/workspace";

export function RailResizer({
  width,
  onDrag,
  onCommit,
}: {
  width: number;
  onDrag: (width: number) => void;
  onCommit: (width: number) => void;
}) {
  /** Where the pointer went down, and the width at that moment. */
  const from = useRef<{ x: number; width: number } | null>(null);
  /**
   * The last width we reported — what `onCommit` sends on release, and the base
   * every keyboard step works from.
   *
   * ⚠ **The keyboard cannot step from the `width` PROP.** Two arrow presses that
   * arrive before React re-renders both read the same stale prop and both
   * produce the same result, so the second does nothing — held-down key repeat
   * would crawl. Stepping from a ref that is mutated immediately makes each
   * press land regardless of when the render happens.
   */
  const latest = useRef(width);
  // Kept fresh while idle, so a width changed elsewhere (a profile applied, a
  // double-click reset) is what the next arrow press steps from.
  if (from.current === null) latest.current = width;

  /**
   * ⚠ Clamped against the VIEWPORT as well as the schema's bounds. The stored
   * width is in px on purpose (see `model/workspace.ts`), so a drawer saved wide
   * on a large display must not be draggable past the edge of a small window and
   * leave the dock with nothing. `160` keeps the dock usable rather than merely
   * present.
   */
  const clamp = (px: number) =>
    Math.min(
      Math.min(RAIL_MAX_WIDTH, Math.max(RAIL_MIN_WIDTH, window.innerWidth - 160)),
      Math.max(RAIL_MIN_WIDTH, px),
    );

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      aria-valuenow={Math.round(width)}
      aria-valuemin={RAIL_MIN_WIDTH}
      aria-valuemax={RAIL_MAX_WIDTH}
      tabIndex={0}
      onPointerDown={(e) => {
        from.current = { x: e.clientX, width };
        latest.current = width;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const start = from.current;
        if (!start) return;
        latest.current = clamp(start.width + (e.clientX - start.x));
        onDrag(latest.current);
      }}
      onPointerUp={(e) => {
        if (!from.current) return;
        from.current = null;
        e.currentTarget.releasePointerCapture(e.pointerId);
        onCommit(latest.current);
      }}
      /**
       * ⚠ Cancel is not the same as up and both have to be handled. A pointer
       * cancelled by the browser (a system gesture, a context menu) never fires
       * `pointerup`, and without this the divider would stay stuck to the cursor
       * with `from` still set.
       */
      onPointerCancel={() => {
        if (!from.current) return;
        from.current = null;
        onCommit(latest.current);
      }}
      // Keyboard, because a divider reachable only by drag is invariant 9's
      // problem in miniature — and it is what makes the width adjustable at all
      // for anyone not using a mouse.
      onKeyDown={(e) => {
        const step = e.shiftKey ? 32 : 8;
        const delta = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        if (delta === 0) return;
        latest.current = clamp(latest.current + delta);
        onCommit(latest.current);
        e.preventDefault();
      }}
      onDoubleClick={() => {
        latest.current = RAIL_DEFAULT_WIDTH;
        onCommit(RAIL_DEFAULT_WIDTH);
      }}
      title="Drag to resize · double-click to reset"
      style={{
        flex: "0 0 auto",
        width: 5,
        // The handle IS the seam — it replaces the drawer's right border rather
        // than sitting beside it, so there is no double line.
        borderRight: "1px solid var(--border)",
        cursor: "col-resize",
        // `touch-action` stops a touch drag scrolling the shell instead of
        // moving the divider.
        touchAction: "none",
        background: "transparent",
      }}
    />
  );
}
