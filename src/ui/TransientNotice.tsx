import { useEffect, useState } from "react";
import { NOTICE_MS, useNoticeStore, type Notice } from "../state/noticeStore";
import { useSheetStore } from "../store/sheetStore";
import { canUndoNotice, undoNotice } from "./noticeUndo";
import { rescueFocusSoon } from "./focusRescue";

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
 *
 * ## ⚠⚠ The live region is ALWAYS there; each notice arrives INSIDE it (0.6.6 accessibility walk)
 *
 * This returned `null` with no notice and the whole `role="status"` box with one — a live region
 * that arrives already holding its words, which a screen reader does not reliably read (the 0.6.5
 * re-walk's rule, `spec.md` §3.1). Every 0.6.6 keyboard gesture that speaks through here — a task
 * moved on the Calendar by Alt+Shift+→, a card moved a lane, a colleague's unshare — went unsaid
 * the first time, which is the time that matters. The region now stays mounted, empty, and each
 * notice is a NEW child keyed by its id, so the same sentence twice is still heard twice.
 *
 * ⚠ It pauses for keyboard focus as it does for the pointer: someone who Tabs to Undo must not
 * have the notice — and their focus — taken away by the timer. ⚠ Undo and ✕ take the notice
 * away, so focus is handed on (`focusRescue.ts`) rather than dropped on `<body>`.
 */
export function TransientNotice() {
  const notice = useNoticeStore((s) => s.notice);
  const dismiss = useNoticeStore((s) => s.dismiss);
  // Subscribed so the Undo button disappears the moment anything else is committed.
  useSheetStore((s) => s.sheet);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!notice || hover || focused) return;
    const t = setTimeout(() => dismiss(notice.id), NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice, hover, focused, dismiss]);

  // The notice went with focus inside it (Undo, ✕, a newer notice): nothing in it holds focus now.
  useEffect(() => setFocused(false), [notice?.id]);

  return (
    <div role="status" aria-live="polite" data-transient-notice-live style={{ position: "absolute", width: 0, height: 0 }}>
      {notice && (
        <NoticeBox
          key={notice.id}
          notice={notice}
          undoable={canUndoNotice(notice, useSheetStore)}
          dismiss={dismiss}
          setHover={setHover}
          setFocused={setFocused}
        />
      )}
    </div>
  );
}

function NoticeBox({
  notice,
  undoable,
  dismiss,
  setHover,
  setFocused,
}: {
  notice: Notice;
  undoable: boolean;
  dismiss: (id?: number) => void;
  setHover: (on: boolean) => void;
  setFocused: (on: boolean) => void;
}) {
  return (
    <div
      data-transient-notice={notice.tone}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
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
            rescueFocusSoon();
          }}
        >
          Undo
        </button>
      )}
      <button
        aria-label="Dismiss"
        onClick={() => {
          dismiss(notice.id);
          rescueFocusSoon();
        }}
        style={{ background: "transparent", border: 0, color: "var(--text-dim)", cursor: "pointer", font: "inherit" }}
      >
        ✕
      </button>
    </div>
  );
}
