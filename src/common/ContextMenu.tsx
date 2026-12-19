// FORKED from Redline (src/ui/common/ContextMenu.tsx) on 2026-07-27.
// Sequence owns this copy and may diverge freely — that is the decision,
// not a lapse. The path is kept identical to the editor's so a shared
// package stays extractable if it is ever worth doing, which is a maybe,
// not a plan. Record divergence in ../../../SHARED_UI.md so the seam
// stays honest.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export interface ContextMenuItem {
  label: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /**
   * Hover text — for a DISABLED item, the reason it is greyed. A greyed row with no
   * reason leaves the person guessing which rule the product applied.
   */
  title?: string;
  /** Draw a thin divider above this item. */
  separatorBefore?: boolean;
  /**
   * Plain text, not an item: a row that STATES something ("No rule styles this bar") rather than
   * offering an action. Never a menu item, never greyed, never clicked — a greyed row reads as an
   * action switched off, which is the wrong thing to say about a statement (2026-10-06).
   */
  caption?: boolean;
}

interface ContextMenuProps {
  /** Anchor point in viewport (client) pixels — usually the right-click position. */
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

/**
 * A body-portaled right-click menu, positioned at the cursor and flipped away
 * from the nearest window edge. Reuses the square `.uisel-popup` styling shared
 * with Select. Closes on item choice, click-away, scroll, or Escape.
 */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // Place at the cursor, nudged back inside the viewport if it would overflow.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const pad = 6;
    let left = x;
    let top = y;
    if (left + r.width > window.innerWidth - pad) left = Math.max(pad, window.innerWidth - pad - r.width);
    if (top + r.height > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - pad - r.height);
    setPos({ left, top });
  }, [x, y]);

  // Dismiss on Escape or any external scroll; click-away is handled by the backdrop.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && ref.current?.contains(e.target)) return;
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    // Defer attaching the capture scroll listener past any scroll event triggered by the opening click.
    const timer = window.setTimeout(() => window.addEventListener("scroll", onScroll, true), 50);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.clearTimeout(timer);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [onClose]);

  return createPortal(
    <>
      {/*
        Full-window backdrop catches the click-away (and any right-click).

        ⚠⚠ **THESE TWO WERE 320 AND 321 AND THAT PUT THE CONTEXT MENU UNDER THE
        TOOLTIP.** This component portals to `document.body` and is
        `position: fixed`, so it competes in the ROOT stacking context with
        `.tooltip` (9000) and the vendored, opaque `.lic-overlay` (9999).

        ⚠⚠ **AND IT SETS z-index INLINE, WHERE A CLASS CANNOT REACH IT** — so when
        `.uisel-popup` was lifted 300 → 10000, this element kept the class and
        **did not move**. A stylesheet fix could not have touched it. **It is the
        SECOND DOOR.**

        ⚠⚠ **THE DEFECT IS FAMILY-WIDE, AND THIS COMMENT SAID THE OPPOSITE FOR ONE
        COMMIT.** It claimed `ContextMenu.tsx` existed in no other app. **False:
        it is in all five** — Redline, Draft, Record and Build carry it at
        `src/ui/common/ContextMenu.tsx`, and only Sequence's sits at
        `src/common/` because `ui/common/` moved out from under `ui/` here on
        2026-08-24. **The probe checked one path and read "absent" four times.**
        ⚠⚠ **All four siblings are at `320`/`321` with their `.tooltip` at 9000
        — every one has this door open**, and two of them believe a
        `.uisel-popup` change closed it. **A negative from one probe is not a
        measurement**, and this is the second time in one session.

        ⚠ Editing this copy is sanctioned by the fork header above — *"Sequence
        owns this copy and may diverge freely"* — not by it being unshared.

        ⚠ Above `.uisel-popup` (10000) rather than level with it, deliberately: a
        tie resolves by DOM order, which is not a decision anybody wrote down.
        Guarded by `theme/popupStacking.test.ts`, which reads these numbers out of
        this file and compares them against the stylesheet.
      */}
      <div
        style={{ position: "fixed", inset: 0, zIndex: 10001 }}
        onPointerDown={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={ref}
        role="menu"
        className="uisel-popup context-menu"
        style={{
          position: "fixed",
          left: pos?.left ?? -9999,
          top: pos?.top ?? -9999,
          maxHeight: "calc(100vh - 12px)",
          overflowY: "auto",
          zIndex: 10002,
          visibility: pos ? "visible" : "hidden",
        }}
      >
        {/* ⚠⚠ See `Select.tsx` — the positioned box is never zoomed, its
            contents are, because `zoom` rescales the inline left/top. */}
        <div role="presentation" className="uisel-scale">
        {items.map((it, i) => <ContextMenuRow key={i} item={it} onClose={onClose} />)}
        </div>
      </div>
    </>,
    document.body,
  );
}

const SEPARATOR = { borderTop: "1px solid var(--border)", marginTop: 2, paddingTop: 4 } as const;

/**
 * One row of the menu — an item, or a caption (`ContextMenuItem.caption`). Its own component so a
 * test can render it: the menu portals to `document.body`, which a static render cannot follow.
 */
export function ContextMenuRow({ item: it, onClose }: { item: ContextMenuItem; onClose: () => void }) {
  if (it.caption) {
    return (
      <div
        role="presentation"
        data-menu-caption
        title={it.title}
        className="context-menu-caption"
        style={it.separatorBefore ? SEPARATOR : undefined}
        // ⚠ No handler runs and the menu stays open — it is text, and pressing text does nothing.
        // `preventDefault` only keeps focus where it was, as the items' own press does.
        onPointerDown={(e) => e.preventDefault()}
      >
        {it.label}
      </div>
    );
  }
  return (
    <div
      role="menuitem"
      aria-disabled={it.disabled || undefined}
      title={it.title}
      className={"uisel-option" + (it.disabled ? " disabled" : "")}
      style={it.separatorBefore ? SEPARATOR : undefined}
      onPointerDown={(e) => {
        e.preventDefault();
        if (it.disabled) return;
        it.onClick();
        onClose();
      }}
    >
      {it.label}
    </div>
  );
}
