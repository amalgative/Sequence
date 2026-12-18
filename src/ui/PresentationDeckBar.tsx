import { useEffect, useState } from "react";
import { conductor } from "../conductor/actions";
import { useMilestoneMapViewStore } from "../state/milestoneMapViewStore";
import { useDashboardViewStore } from "../state/dashboardViewStore";
import { useNoticeStore } from "../state/noticeStore";
import { saveAttachedFile } from "../state/fileExplorerStore";
import {
  enabledSlidesOf,
  usePresentationDeckStore,
  type PresentationSlideId,
} from "../state/presentationDeckStore";
import { useStudioModeStore } from "../state/studioModeStore";
import { useSheetStore } from "../store/sheetStore";
import { useT } from "../i18n";

async function activateSlideSurface(id: PresentationSlideId): Promise<void> {
  if (id !== "milestoneMap") {
    useMilestoneMapViewStore.getState().setPresenting(false);
  }
  if (id !== "dashboard") {
    useDashboardViewStore.getState().close();
  }

  switch (id) {
    case "moodboard": {
      await conductor.dispatch("view.board", { mode: "moodboard" }).catch(() => {});
      await conductor.dispatch("board.setMode", { mode: "moodboard" }).catch(() => {});
      break;
    }
    case "board": {
      await conductor.dispatch("view.board", { mode: "kanban" }).catch(() => {});
      await conductor.dispatch("board.setMode", { mode: "kanban" }).catch(() => {});
      break;
    }
    case "schedule": {
      const curView = useSheetStore.getState().view;
      if (curView.splitRatio === 1) {
        useSheetStore.getState().setSplitRatio(0.45);
      }
      await conductor.dispatch("view.splitRatio", { ratio: 0.45 }).catch(() => {});
      break;
    }
    case "milestoneMap": {
      await conductor.dispatch("view.milestoneMap", {}).catch(() => {});
      useMilestoneMapViewStore.getState().setPresenting(true);
      break;
    }
    case "dashboard": {
      const sheet = useSheetStore.getState().sheet;
      const firstId = sheet.dashboards?.[0]?.id;
      if (firstId) {
        useDashboardViewStore.getState().open(firstId);
      } else {
        await conductor.dispatch("panel.dashboards", {}).catch(() => {});
      }
      break;
    }
  }
}

export function PresentationDeckBar() {
  const { tr } = useT();
  const active = usePresentationDeckStore((s) => s.active);
  const slideIndex = usePresentationDeckStore((s) => s.slideIndex);
  const allSlides = usePresentationDeckStore((s) => s.slides);
  const notesVisible = usePresentationDeckStore((s) => s.notesVisible);
  const customizerOpen = usePresentationDeckStore((s) => s.customizerOpen);
  const stop = usePresentationDeckStore((s) => s.stop);
  const next = usePresentationDeckStore((s) => s.next);
  const prev = usePresentationDeckStore((s) => s.prev);
  const goTo = usePresentationDeckStore((s) => s.goTo);
  const toggleSlide = usePresentationDeckStore((s) => s.toggleSlide);
  const moveSlide = usePresentationDeckStore((s) => s.moveSlide);
  const setSlideLabel = usePresentationDeckStore((s) => s.setSlideLabel);
  const setSlideNote = usePresentationDeckStore((s) => s.setSlideNote);
  const setNotesVisible = usePresentationDeckStore((s) => s.setNotesVisible);
  const setCustomizerOpen = usePresentationDeckStore((s) => s.setCustomizerOpen);
  const resetSlides = usePresentationDeckStore((s) => s.resetSlides);
  const sheetName = useSheetStore((s) => s.sheet.name);
  const [exporting, setExporting] = useState<"pdf" | "pptx" | null>(null);

  const visibleSlides = enabledSlidesOf(allSlides);
  const safeIndex = Math.min(slideIndex, Math.max(0, visibleSlides.length - 1));
  const curSlide = visibleSlides[safeIndex];

  useEffect(() => {
    if (!active) return;
    useStudioModeStore.getState().setFocusMode(true);
    return () => {
      useStudioModeStore.getState().setFocusMode(false);
      useMilestoneMapViewStore.getState().setPresenting(false);
      useDashboardViewStore.getState().close();
    };
  }, [active]);

  useEffect(() => {
    if (!active || !curSlide) return;
    void activateSlideSurface(curSlide.id);
  }, [active, curSlide]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.isContentEditable)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (customizerOpen) setCustomizerOpen(false);
        else stop();
      } else if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        prev();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, customizerOpen, setCustomizerOpen, stop, next, prev]);

  const exportDeck = async (format: "pdf" | "pptx") => {
    setExporting(format);
    try {
      const res = await conductor.dispatch("view.exportPresentationDeck", {
        format,
        slides: visibleSlides.map((s) => s.id),
      });
      const payload = res.ok
        ? (res.result as { filename?: string; mime?: string; base64?: string; pageCount?: number; error?: string })
        : { error: res.error };
      if (payload.error || !payload.base64 || !payload.filename || !payload.mime) {
        useNoticeStore.getState().show(payload.error ?? "Presentation export failed.", { tone: "refusal", undoAfter: null });
        return;
      }
      await saveAttachedFile(payload.filename, `data:${payload.mime};base64,${payload.base64}`, payload.mime);
      useNoticeStore.getState().show(`Exported presentation deck (${payload.pageCount ?? 1} pages · ${payload.filename}).`);
    } finally {
      setExporting(null);
    }
  };

  if (!active || visibleSlides.length === 0) return null;

  return (
    <>
      {notesVisible && curSlide && (
        <div className="presentation-deck-notes" data-deck-note-banner role="region" aria-label={tr("Presenter talking points")}>
          <span style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: 0.6, color: "var(--accent)", fontWeight: 700, whiteSpace: "nowrap" }}>
            {tr("Presenter note")}
          </span>
          <input
            type="text"
            data-deck-note-input
            value={curSlide.note ?? ""}
            onChange={(e) => setSlideNote(curSlide.id, e.target.value)}
            placeholder={tr("Add client talking point for this slide…")}
            style={{
              flex: "1 1 auto",
              fontSize: 12,
              background: "transparent",
              border: "none",
              borderBottom: "1px solid var(--border)",
              color: "var(--text)",
              padding: "2px 4px",
            }}
          />
          <button type="button" className="tool" onClick={() => setNotesVisible(false)}>
            ×
          </button>
        </div>
      )}

      {customizerOpen && (
        <div className="presentation-deck-popover" data-deck-customizer role="dialog" aria-label={tr("Customize presentation deck")}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <strong style={{ fontSize: 12 }}>{tr("Customize slides")}</strong>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" className="tool" onClick={resetSlides}>
                {tr("Reset")}
              </button>
              <button type="button" className="tool" onClick={() => setCustomizerOpen(false)}>
                ×
              </button>
            </div>
          </div>
          <div style={{ display: "grid", gap: 6 }}>
            {allSlides.map((s, idx) => (
              <div
                key={s.id}
                data-deck-customizer-row={s.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 6px",
                  border: "1px solid var(--border)",
                  borderRadius: 6,
                  background: "var(--bg-app)",
                }}
              >
                <input
                  type="checkbox"
                  aria-label={`${tr("Include slide")} ${s.label}`}
                  checked={s.enabled !== false}
                  onChange={() => toggleSlide(s.id)}
                />
                <input
                  type="text"
                  aria-label={`${tr("Slide title")} ${s.id}`}
                  value={s.label}
                  onChange={(e) => setSlideLabel(s.id, e.target.value)}
                  style={{
                    flex: "1 1 auto",
                    fontSize: 11,
                    padding: "2px 6px",
                    background: "var(--bg-panel)",
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                    color: "var(--text)",
                  }}
                />
                <button
                  type="button"
                  className="tool"
                  disabled={idx === 0}
                  onClick={() => moveSlide(idx, -1)}
                  aria-label={tr("Move slide up")}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="tool"
                  disabled={idx === allSlides.length - 1}
                  onClick={() => moveSlide(idx, 1)}
                  aria-label={tr("Move slide down")}
                >
                  ↓
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div
        className="presentation-deck-hud"
        data-presentation-deck
        role="region"
        aria-label={tr("Client presentation deck")}
      >
        <span style={{ fontWeight: 600, fontSize: 12, paddingRight: 4, whiteSpace: "nowrap" }}>
          {sheetName || "Sequence"}
        </span>
        <span style={{ borderLeft: "1px solid var(--border)", height: 16 }} />
        <button
          type="button"
          className="tool"
          data-deck-prev
          onClick={prev}
          aria-label={tr("Previous slide")}
        >
          ←
        </button>
        <div style={{ display: "inline-flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
          {visibleSlides.map((s, idx) => {
            const on = idx === safeIndex;
            return (
              <button
                key={s.id}
                type="button"
                className={on ? "btn" : "tool"}
                data-deck-slide={s.id}
                aria-pressed={on}
                onClick={() => goTo(idx)}
                style={{ fontSize: 11, padding: "2px 8px" }}
              >
                {tr(s.label)}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="tool"
          data-deck-next
          onClick={next}
          aria-label={tr("Next slide")}
        >
          →
        </button>
        <span style={{ borderLeft: "1px solid var(--border)", height: 16 }} />
        <button
          type="button"
          className="tool"
          data-deck-notes-toggle
          aria-pressed={notesVisible}
          onClick={() => setNotesVisible(!notesVisible)}
          style={notesVisible ? { borderColor: "var(--accent)", color: "var(--accent)" } : undefined}
        >
          {tr("Notes")}
        </button>
        <button
          type="button"
          className="tool"
          data-deck-customize-toggle
          aria-expanded={customizerOpen}
          onClick={() => setCustomizerOpen(!customizerOpen)}
          style={customizerOpen ? { borderColor: "var(--accent)", color: "var(--accent)" } : undefined}
        >
          {tr("Customize")}
        </button>
        <button
          type="button"
          className="tool"
          data-deck-export-pdf
          disabled={exporting !== null}
          onClick={() => void exportDeck("pdf")}
          title={tr("Export client presentation deck as multi-page vector PDF")}
        >
          {tr("PDF")}
        </button>
        <button
          type="button"
          className="tool"
          data-deck-export-pptx
          disabled={exporting !== null}
          onClick={() => void exportDeck("pptx")}
          title={tr("Export client presentation deck as presentation slides (.pptx)")}
        >
          {tr("PPTX")}
        </button>
        <button
          type="button"
          className="tool"
          data-deck-exit
          onClick={stop}
          title={tr("Exit client presentation mode (Esc)")}
        >
          {tr("Exit presentation")}
        </button>
      </div>
    </>
  );
}
