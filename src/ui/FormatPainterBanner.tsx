import { useEffect } from "react";
import { conductor } from "../conductor/actions";
import { PAINTER_NOTICE, useFormatPainterStore } from "../state/formatPainterStore";
import { ActionIcon } from "./icons";

/**
 * Copy formatting's ARMED state, made visible — the notice and the cursor (2026-10-07).
 *
 * ⚠ Its own floating line rather than the transient notice: that one leaves on a timer, and the
 * painter stays armed until it is spent or stopped. Drawn ABOVE the transient notice's spot, so a
 * paste's own notice (a locked row refused, say) never covers it.
 *
 * ⚠ The cursor is an attribute on the ROOT element (`data-format-painter`), styled in `tokens.css`
 * for the grid's cells and the timeline only — the places a click applies the formatting. Everywhere
 * else keeps its own cursor, so the menus and panels do not look armed.
 */
export function FormatPainterBanner() {
  const held = useFormatPainterStore((s) => s.held);
  const sticky = useFormatPainterStore((s) => s.sticky);

  useEffect(() => {
    const root = document.documentElement;
    if (held) root.dataset.formatPainter = held.scope;
    else delete root.dataset.formatPainter;
    return () => {
      delete root.dataset.formatPainter;
    };
  }, [held]);

  if (!held) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-format-painter-notice={sticky ? "sticky" : "once"}
      style={{
        position: "fixed",
        left: "50%",
        bottom: 72,
        transform: "translateX(-50%)",
        // ⚠ The transient notice's layer (`theme/popupStacking.test.ts`): over the views, under every dialog.
        zIndex: 80,
        display: "flex",
        alignItems: "center",
        gap: 12,
        maxWidth: "min(720px, 90vw)",
        padding: "8px 12px",
        background: "var(--bg-elev)",
        border: "1px solid var(--border)",
        borderLeft: "3px solid var(--accent)",
        borderRadius: 4,
        boxShadow: "0 4px 18px rgba(0, 0, 0, 0.35)",
        color: "var(--text)",
        fontSize: 12,
      }}
    >
      <span aria-hidden style={{ color: "var(--accent)", display: "grid", placeItems: "center" }}>
        <ActionIcon id="copyFormat" />
      </span>
      <span>
        {PAINTER_NOTICE}
        <span style={{ color: "var(--text-dim)" }}>
          {sticky ? " · keeps applying until stopped" : " · applies once"}
          {held.scope === "row" ? " · the row's formatting, bar included" : " · a cell's formatting"}
        </span>
      </span>
      <button className="tool" onClick={() => void conductor.dispatch("format.stop", {})}>
        Stop
      </button>
    </div>
  );
}
