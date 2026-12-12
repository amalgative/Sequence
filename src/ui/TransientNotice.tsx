import { useEffect, useState } from "react";
import { NOTICE_MS, useNoticeStore } from "../state/noticeStore";
import { useSheetStore } from "../store/sheetStore";
import { canUndoNotice, undoNotice } from "./noticeUndo";

/**
 * The transient notice — what a gesture just did, with Undo. See `state/noticeStore.ts`.
 *
 * ⚠ Floating at the foot of the window rather than a banner row: it must not push the grid and
 * the Gantt down by a line each time a bar is dragged, which would move the very rows the person
 * is looking at.
 *
 * ⚠ It goes on a timer (a transient notice was asked for) — but NOT while the pointer is over it,
 * so reaching for Undo can never lose the race. Undo stays on Ctrl/Cmd+Z after it has gone; the
 * notice is a convenience for the gesture's own way back, not the only one.
 */
export function TransientNotice() {
  const notice = useNoticeStore((s) => s.notice);
  const dismiss = useNoticeStore((s) => s.dismiss);
  // Subscribed so the Undo button disappears the moment anything else is committed.
  useSheetStore((s) => s.sheet);
  const [hover, setHover] = useState(false);

  useEffect(() => {
    if (!notice || hover) return;
    const t = setTimeout(() => dismiss(notice.id), NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice, hover, dismiss]);

  if (!notice) return null;
  const undoable = canUndoNotice(notice, useSheetStore);

  return (
    <div
      role="status"
      aria-live="polite"
      data-transient-notice={notice.tone}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        position: "fixed",
        left: "50%",
        bottom: 28,
        transform: "translateX(-50%)",
        // ⚠ Registered in `theme/popupStacking.test.ts`: over the views, under every dialog.
        zIndex: 80,
        display: "flex",
        alignItems: "center",
        gap: 12,
        maxWidth: "min(720px, 90vw)",
        padding: "8px 12px",
        background: "var(--bg-elev)",
        border: "1px solid var(--border)",
        borderLeft: `3px solid ${notice.tone === "refusal" ? "var(--danger)" : "var(--accent)"}`,
        borderRadius: 4,
        boxShadow: "0 4px 18px rgba(0, 0, 0, 0.35)",
        color: "var(--text)",
        fontSize: 12,
      }}
    >
      <span>{notice.text}</span>
      {undoable && (
        <button
          className="tool"
          onClick={() => {
            undoNotice(notice, useSheetStore);
            dismiss(notice.id);
          }}
        >
          Undo
        </button>
      )}
      <button
        aria-label="Dismiss"
        onClick={() => dismiss(notice.id)}
        style={{ background: "transparent", border: 0, color: "var(--text-dim)", cursor: "pointer", font: "inherit" }}
      >
        ✕
      </button>
    </div>
  );
}
