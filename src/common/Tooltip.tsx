// FORKED from Redline (src/ui/common/Tooltip.tsx) on 2026-07-27.
// Sequence owns this copy and may diverge freely — that is the decision,
// not a lapse. The path is kept identical to the editor's so a shared
// package stays extractable if it is ever worth doing, which is a maybe,
// not a plan. Record divergence in ../../../SHARED_UI.md so the seam
// stays honest.

import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";

type Placement = "left" | "right" | "top" | "bottom";

/**
 * ⚠⚠ DIVERGENCE from the Redline original (Sequence, 2026-10-07): **ONE tooltip at a time.**
 *
 * Each tooltip used to keep its own state and nothing else. A toolbar button that kept keyboard
 * focus kept its tooltip up (focus shows it, only blur hides it), so hovering the NEXT button put a
 * second tooltip beside the first, which went on describing a button the pointer had left (reported 2026-10-07).
 * Now a tooltip that SHOWS hides whichever one was showing — `claimTooltip` — and the latest thing
 * the person did (a hover, a focus) is the one described. The focused button keeps its focus; only
 * its tooltip goes, and Tab or a hover brings it back.
 *
 * ⚠ Module state, not context: tooltips are portaled and mounted all over the tree, and there is
 * exactly one pointer and one focus to describe. `releaseTooltip` on hide and on unmount, so a
 * tooltip that already went is never "hidden" again.
 */
let shownHide: (() => void) | null = null;

/** `hide` is about to show its tooltip: whichever other one is up is hidden first. */
export function claimTooltip(hide: () => void): void {
  if (shownHide && shownHide !== hide) shownHide();
  shownHide = hide;
}

/** `hide`'s tooltip went (hidden or unmounted) — it is no longer the one showing. */
export function releaseTooltip(hide: () => void): void {
  if (shownHide === hide) shownHide = null;
}

/**
 * A hover/focus tooltip, portaled to <body> so rail `overflow` can't clip it and
 * so it works in the desktop webview (native HTML `title` tooltips are unreliable
 * in Tauri/WKWebView). Wraps a single element child via cloneElement — no extra
 * wrapper DOM, so fl/grid layouts are preserved. Auto-places away from the
 * nearest window edge (so it points inward off a docked rail).
 */
export function Tooltip({
  content,
  children,
  delay = 350,
  placement,
}: {
  content: ReactNode;
  children: ReactElement;
  delay?: number;
  /** Force a side instead of auto-placing away from the nearest window edge. */
  placement?: Placement;
}) {
  const anchorRef = useRef<HTMLElement | null>(null);
  /**
   * ⚠ The control is DESCRIBED by its tooltip while the tooltip is up (2026-10-06, the
   * accessibility pass). A greyed toolbar button's reason, a chord, a column's help note were shown
   * on focus to a sighted keyboard user and never said to a screen reader.
   */
  const tipId = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [box, setBox] = useState<{
    x: number;
    y: number;
    placement: Placement;
    align: "start" | "center" | "end";
  } | null>(null);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setBox(null);
    releaseTooltip(hide);
  }, []);
  // ⚠ An unmounted tooltip must not stay registered as the one showing (see `claimTooltip`).
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    releaseTooltip(hide);
  }, [hide]);

  const place = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    // ONE tooltip at a time — the one being shown now replaces whichever was up.
    claimTooltip(hide);
    const r = el.getBoundingClientRect();
    const gap = 6;
    const midX = (r.left + r.right) / 2;
    const midY = (r.top + r.bottom) / 2;
    // For top/bottom tooltips, anchor to the button's near edge when centering
    // would push the tooltip off-screen (e.g. the far-left status-bar buttons).
    const horiz = () => {
      if (midX < 120) return { x: r.left, align: "start" as const };
      if (window.innerWidth - midX < 120) return { x: r.right, align: "end" as const };
      return { x: midX, align: "center" as const };
    };
    const vert = (p: "top" | "bottom") => {
      const h = horiz();
      setBox({ x: h.x, y: p === "top" ? r.top - gap : r.bottom + gap, placement: p, align: h.align });
    };
    if (placement === "top") vert("top");
    else if (placement === "bottom") vert("bottom");
    else if (placement === "left") {
      if (r.left < 240 && window.innerWidth - r.right > r.left) {
        setBox({ x: r.right + gap, y: midY, placement: "right", align: "center" });
      } else {
        setBox({ x: r.left - gap, y: midY, placement: "left", align: "center" });
      }
    } else if (placement === "right") {
      if (window.innerWidth - r.right < 240 && r.left > window.innerWidth - r.right) {
        setBox({ x: r.left - gap, y: midY, placement: "left", align: "center" });
      } else {
        setBox({ x: r.right + gap, y: midY, placement: "right", align: "center" });
      }
    } else if (window.innerWidth - r.right < 140) setBox({ x: r.left - gap, y: midY, placement: "left", align: "center" });
    else if (r.left < 140) setBox({ x: r.right + gap, y: midY, placement: "right", align: "center" });
    else if (r.top < 80) vert("bottom");
    else vert("top");
  }, [placement, hide]);

  // Set while the control is being pressed, so the focus that a click moves onto
  // the control (focusin bubbles) can't immediately re-show the tooltip on top of
  // whatever popup just opened. Cleared when the pointer leaves.
  const suppressed = useRef(false);
  const show = useCallback(
    (immediate = false) => {
      if (suppressed.current) return;
      if (timer.current) clearTimeout(timer.current);
      if (immediate) place();
      else timer.current = setTimeout(place, delay);
    },
    [delay, place],
  );
  const props = children.props as {
    onMouseEnter?: (e: MouseEvent) => void;
    onMouseLeave?: (e: MouseEvent) => void;
    onFocus?: (e: FocusEvent) => void;
    onBlur?: (e: FocusEvent) => void;
    ref?: Ref<HTMLElement>;
  };

  const child = cloneElement(children, {
    ref: (n: HTMLElement | null) => {
      anchorRef.current = n;
      const r = props.ref;
      if (typeof r === "function") r(n);
      else if (r && typeof r === "object") (r as { current: HTMLElement | null }).current = n;
    },
    onMouseEnter: (e: MouseEvent) => {
      props.onMouseEnter?.(e);
      show();
    },
    onMouseLeave: (e: MouseEvent) => {
      props.onMouseLeave?.(e);
      suppressed.current = false;
      hide();
    },
    // Dismiss as soon as the control is clicked (e.g. opening a colour/size
    // popup) and keep it dismissed until the pointer leaves, so it never lingers
    // on top of that popup (the click's focus would otherwise re-show it).
    onMouseDown: (e: MouseEvent) => {
      (props as { onMouseDown?: (e: MouseEvent) => void }).onMouseDown?.(e);
      suppressed.current = true;
      hide();
    },
    onFocus: (e: FocusEvent) => {
      props.onFocus?.(e);
      show(true);
    },
    onBlur: (e: FocusEvent) => {
      props.onBlur?.(e);
      hide();
    },
    "aria-describedby": box && content != null && content !== "" ? tipId : (props as { "aria-describedby"?: string })["aria-describedby"],
  } as Partial<typeof props>);

  return (
    <>
      {child}
      {box &&
        content != null &&
        content !== "" &&
        createPortal(
          <div
            id={tipId}
            className="tooltip"
            role="tooltip"
            data-placement={box.placement}
            data-align={box.align}
            style={{ left: box.x, top: box.y }}
          >
            {/* ⚠⚠ See `Select.tsx` — the positioned box is never zoomed, its
                contents are. `zoom` rescales the inline left/top a tooltip was
                placed with, which put it off-screen at 1.75.
                ⚠ The placement measurement reads THIS element's rect, so it
                measures the scaled size and flips against the real one. */}
            <div className="uisel-scale">{content}</div>
          </div>,
          document.body,
        )}
    </>
  );
}
