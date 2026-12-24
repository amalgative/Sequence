import { useEffect, useRef, useState } from "react";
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
import { useCollabStore } from "../state/collabStore";
import { useSheetStore } from "../store/sheetStore";
import { openPanel, showBoard, showGrid } from "../model/viewSurfaces";
import { useT } from "../i18n";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";

function isMoodboardSheet(s: ReturnType<typeof useSheetStore.getState>["sheet"]): boolean {
  return Boolean(
    s.moodboard &&
      (s.moodboard.swatches.length > 0 ||
        s.moodboard.frames.length > 0 ||
        Object.keys(s.moodboard.cards).length > 0 ||
        !s.scheduleEnabled),
  );
}

async function activateSlideSurface(id: PresentationSlideId): Promise<void> {
  if (id !== "milestoneMap") {
    useMilestoneMapViewStore.getState().setPresenting(false);
  }
  if (id !== "dashboard") {
    useDashboardViewStore.getState().close();
  }

  const st = useSheetStore.getState();
  const sheets = st.sheets;
  const cur = st.sheet;

  switch (id) {
    case "moodboard": {
      const target =
        (isMoodboardSheet(cur) ? cur : undefined) ??
        sheets.find((s) => isMoodboardSheet(s) && s.moodboard && (s.moodboard.swatches.length > 0 || s.moodboard.frames.length > 0)) ??
        sheets.find((s) => isMoodboardSheet(s));
      if (target && target.id !== cur.id) {
        await conductor.dispatch("project.switchSheet", { sheetId: target.id }).catch(() => {});
      }
      await conductor.dispatch("view.board", { mode: "moodboard" }).catch(() => {});
      await conductor.dispatch("board.setMode", { mode: "moodboard" }).catch(() => {});
      showBoard();
      break;
    }
    case "board": {
      const target =
        isMoodboardSheet(cur)
          ? sheets.find((s) => !isMoodboardSheet(s) && (s.scheduleEnabled || s.rows.length > 0)) ??
            sheets.find((s) => s.id !== cur.id)
          : cur;
      if (target && target.id !== cur.id) {
        await conductor.dispatch("project.switchSheet", { sheetId: target.id }).catch(() => {});
      }
      await conductor.dispatch("view.board", { mode: "kanban" }).catch(() => {});
      await conductor.dispatch("board.setMode", { mode: "kanban" }).catch(() => {});
      showBoard();
      break;
    }
    case "schedule": {
      const target = cur.scheduleEnabled ? cur : sheets.find((s) => s.scheduleEnabled);
      if (target && target.id !== cur.id) {
        await conductor.dispatch("project.switchSheet", { sheetId: target.id }).catch(() => {});
      }
      showGrid();
      const curView = useSheetStore.getState().view;
      if (curView.splitRatio === 1) {
        useSheetStore.getState().setSplitRatio(0.45);
      }
      await conductor.dispatch("view.splitRatio", { ratio: 0.45 }).catch(() => {});
      break;
    }
    case "milestoneMap": {
      const target =
        (cur.media?.length ?? 0) > 0 || cur.scheduleEnabled
          ? cur
          : sheets.find((s) => s.scheduleEnabled || (s.media?.length ?? 0) > 0);
      if (target && target.id !== cur.id) {
        await conductor.dispatch("project.switchSheet", { sheetId: target.id }).catch(() => {});
      }
      await conductor.dispatch("view.milestoneMap", {}).catch(() => {});
      useMilestoneMapViewStore.getState().setPresenting(true);
      break;
    }
    case "dashboard": {
      const target =
        (cur.dashboards?.length ?? 0) > 0
          ? cur
          : sheets.find((s) => (s.dashboards?.length ?? 0) > 0) ?? sheets.find((s) => s.scheduleEnabled);
      if (target && target.id !== cur.id) {
        await conductor.dispatch("project.switchSheet", { sheetId: target.id }).catch(() => {});
      }
      const latestSheet = useSheetStore.getState().sheet;
      const firstId = latestSheet.dashboards?.[0]?.id;
      if (firstId) {
        useDashboardViewStore.getState().open(firstId);
      } else {
        await conductor.dispatch("panel.dashboards", {}).catch(() => {});
      }
      break;
    }
  }
}

export function PresentationDeckNotes() {
  const { tr } = useT();
  const active = usePresentationDeckStore((s) => s.active);
  const slideIndex = usePresentationDeckStore((s) => s.slideIndex);
  const allSlides = usePresentationDeckStore((s) => s.slides);
  const notesVisible = usePresentationDeckStore((s) => s.notesVisible);
  const notesExpanded = usePresentationDeckStore((s) => s.notesExpanded);
  const setSlideNote = usePresentationDeckStore((s) => s.setSlideNote);
  const setNotesVisible = usePresentationDeckStore((s) => s.setNotesVisible);
  const setNotesExpanded = usePresentationDeckStore((s) => s.setNotesExpanded);

  const visibleSlides = enabledSlidesOf(allSlides);
  const safeIndex = Math.min(slideIndex, Math.max(0, visibleSlides.length - 1));
  const curSlide = visibleSlides[safeIndex];
  if (!active || !notesVisible || !curSlide) return null;

  const numPrefix = String(safeIndex + 1).padStart(2, "0");
  const nextSlide = visibleSlides.length > 1 ? visibleSlides[(safeIndex + 1) % visibleSlides.length] : null;

  return (
    <div
      className={notesExpanded ? "presentation-deck-notes presentation-deck-notes--expanded" : "presentation-deck-notes"}
      data-deck-note-banner
      data-deck-notes-expanded={notesExpanded ? "true" : "false"}
      role="region"
      aria-label={tr("Presenter talking points")}
    >
      {notesExpanded ? (
        <>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: 0.6, color: "var(--accent)", fontWeight: 700 }}>
                {tr("Presenter note")}
              </span>
              <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text)" }}>
                {numPrefix} · {tr(curSlide.label)}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {nextSlide && (
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                  {tr("Next")}: {tr(nextSlide.label)}
                </span>
              )}
              <button
                type="button"
                className="tool"
                data-deck-notes-size
                onClick={() => setNotesExpanded(false)}
              >
                {tr("Compact")}
              </button>
              <button type="button" className="tool" onClick={() => setNotesVisible(false)} aria-label={tr("Hide presenter note")}>
                ×
              </button>
            </div>
          </div>
          <textarea
            rows={4}
            data-deck-note-input
            value={curSlide.note ?? ""}
            onChange={(e) => setSlideNote(curSlide.id, e.target.value)}
            placeholder={tr("Add client talking point for this slide…")}
            style={{
              width: "100%",
              resize: "vertical",
              fontSize: 14,
              lineHeight: 1.5,
              background: "var(--bg-app)",
              border: "1px solid var(--border)",
              borderRadius: 6,
              color: "var(--text)",
              padding: "8px 10px",
              boxSizing: "border-box",
            }}
          />
        </>
      ) : (
        <>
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
          <button
            type="button"
            className="tool"
            data-deck-notes-size
            onClick={() => setNotesExpanded(true)}
          >
            {tr("Expand")}
          </button>
          <button type="button" className="tool" onClick={() => setNotesVisible(false)} aria-label={tr("Hide presenter note")}>
            ×
          </button>
        </>
      )}
    </div>
  );
}

export function PresentationDeckBar() {
  const { tr } = useT();
  const active = usePresentationDeckStore((s) => s.active);
  const slideIndex = usePresentationDeckStore((s) => s.slideIndex);
  const allSlides = usePresentationDeckStore((s) => s.slides);
  const notesVisible = usePresentationDeckStore((s) => s.notesVisible);
  const customizerOpen = usePresentationDeckStore((s) => s.customizerOpen);
  const coverActive = usePresentationDeckStore((s) => s.coverActive);
  const stop = usePresentationDeckStore((s) => s.stop);
  const next = usePresentationDeckStore((s) => s.next);
  const prev = usePresentationDeckStore((s) => s.prev);
  const goTo = usePresentationDeckStore((s) => s.goTo);
  const toggleSlide = usePresentationDeckStore((s) => s.toggleSlide);
  const moveSlide = usePresentationDeckStore((s) => s.moveSlide);
  const setSlideLabel = usePresentationDeckStore((s) => s.setSlideLabel);
  const setNotesVisible = usePresentationDeckStore((s) => s.setNotesVisible);
  const autoAdvanceSec = usePresentationDeckStore((s) => s.autoAdvanceSec);
  const setAutoAdvanceSec = usePresentationDeckStore((s) => s.setAutoAdvanceSec);
  const setCustomizerOpen = usePresentationDeckStore((s) => s.setCustomizerOpen);
  const setCoverActive = usePresentationDeckStore((s) => s.setCoverActive);
  const resetSlides = usePresentationDeckStore((s) => s.resetSlides);
  const followPresenter = usePresentationDeckStore((s) => s.followPresenter);
  const remotePresenter = usePresentationDeckStore((s) => s.remotePresenter);
  const compareVotes = usePresentationDeckStore((s) => s.compareVotes);
  const setFollowPresenter = usePresentationDeckStore((s) => s.setFollowPresenter);
  const collabStatus = useCollabStore((s) => s.status);
  const presentationRoleRefused = useCollabStore((s) => s.presentationRoleRefused);
  const clearPresentationRoleRefused = useCollabStore((s) => s.clearPresentationRoleRefused);
  const touchMode = useStudioModeStore((s) => s.touchMode);
  const toggleTouchMode = useStudioModeStore((s) => s.toggleTouchMode);
  const sheetName = useSheetStore((s) => s.sheet.name);

  // Horizontal swipe gestures for iPad / touch presentations.
  useEffect(() => {
    if (!active) return;
    let startX = 0;
    let startY = 0;
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      startX = e.touches[0]!.clientX;
      startY = e.touches[0]!.clientY;
    };
    const onEnd = (e: TouchEvent) => {
      if (e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0]!.clientX - startX;
      const dy = e.changedTouches[0]!.clientY - startY;
      if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        if (dx < 0) next();
        else prev();
      }
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchend", onEnd);
    };
  }, [active, next, prev]);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const [exporting, setExporting] = useState<"pdf" | "pptx" | "html" | "png" | null>(null);
  const [laserOn, setLaserOn] = useState(false);
  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null);
  const [markupOn, setMarkupOn] = useState(false);
  const [markupColor, setMarkupColor] = useState<"#dc2626" | "#eab308" | "#2563eb">("#dc2626");
  const [markupStrokes, setMarkupStrokes] = useState<{ color: string; points: [number, number][] }[]>([]);
  const activeStrokeRef = useRef<[number, number][] | null>(null);
  const [pinPopoverOpen, setPinPopoverOpen] = useState(false);
  const [pinDraft, setPinDraft] = useState("");
  const [stripOpen, setStripOpen] = useState(false);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const overviewModalRef = useRef<HTMLDivElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  useModalFocus(overviewModalRef, { open: overviewOpen });
  const [elapsedSec, setElapsedSec] = useState(0);
  const [timerPaused, setTimerPaused] = useState(false);
  const [coverEditorOpen, setCoverEditorOpen] = useState(false);
  const [coverClientDraft, setCoverClientDraft] = useState("");
  const [coverSubDraft, setCoverSubDraft] = useState("");
  const [coverLogoDraft, setCoverLogoDraft] = useState("");
  const [countdownSec, setCountdownSec] = useState<number>(0);
  const coverLogoInputRef = useRef<HTMLInputElement>(null);
  const hydratedRootRef = useRef<string | null>(null);

  const visibleSlides = enabledSlidesOf(allSlides);
  const safeIndex = Math.min(slideIndex, Math.max(0, visibleSlides.length - 1));
  const curSlide = visibleSlides[safeIndex];

  useEffect(() => {
    const rootId = sheets[0]?.id ?? null;
    if (!active || !rootId || hydratedRootRef.current === rootId) return;
    hydratedRootRef.current = rootId;
    const saved = sheets.find((s) => s.moodboard?.presentationSlides)?.moodboard?.presentationSlides;
    if (saved && saved.length > 0) {
      usePresentationDeckStore.getState().hydrateFromSlides(saved);
    }
  }, [active, sheets]);

  const syncSlidesToProject = () => {
    const nextSlides = usePresentationDeckStore.getState().slides.map((s) => ({
      id: s.id,
      label: s.label,
      enabled: s.enabled !== false,
      note: s.note ?? "",
    }));
    void conductor.dispatch("moodboard.setPresentationSlides", { slides: nextSlides });
  };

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
    if (!active || coverActive || !curSlide) return;
    void activateSlideSurface(curSlide.id);
  }, [active, coverActive, curSlide]);

  // Broadcast presenter slide & Pin-Up votes to connected collaborators.
  useEffect(() => {
    if (collabStatus !== "live") return;
    const collab = useCollabStore.getState();
    const presenterId = collab.room ? `peer_${collab.sheetId ?? "local"}` : "local";
    if (!active || !curSlide) {
      collab.broadcastPresentationState({
        presenterId,
        presenterName: "Presenter",
        slideIndex: safeIndex,
        slideId: curSlide?.id ?? "moodboard",
        updatedAt: Date.now(),
        active: false,
        votes: compareVotes,
      });
      return;
    }
    collab.broadcastPresentationState({
      presenterId,
      presenterName: "Presenter",
      slideIndex: safeIndex,
      slideId: curSlide.id,
      updatedAt: Date.now(),
      active: true,
      votes: compareVotes,
    });
  }, [active, collabStatus, safeIndex, curSlide, compareVotes]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.isContentEditable)) return;
      if (e.key === "Escape") {
        if (overviewOpen) {
          if (!isTopModalNow(overviewModalRef.current)) return;
          e.preventDefault();
          setOverviewOpen(false);
          return;
        }
        e.preventDefault();
        if (pinPopoverOpen) setPinPopoverOpen(false);
        else if (markupOn) setMarkupOn(false);
        else if (coverEditorOpen) setCoverEditorOpen(false);
        else if (customizerOpen) setCustomizerOpen(false);
        else stop();
      } else if (e.key === "g" || e.key === "G") {
        e.preventDefault();
        setStripOpen(false);
        setPinPopoverOpen(false);
        setMoreOpen(false);
        setOverviewOpen((v) => !v);
      } else if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        prev();
      } else if (e.key === "l" || e.key === "L") {
        e.preventDefault();
        setLaserOn((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, overviewOpen, pinPopoverOpen, markupOn, coverEditorOpen, customizerOpen, setCustomizerOpen, stop, next, prev]);

  useEffect(() => {
    if (!active || autoAdvanceSec <= 0 || coverActive || customizerOpen || coverEditorOpen) {
      setCountdownSec(0);
      return;
    }
    setCountdownSec(autoAdvanceSec);
    const id = window.setInterval(() => {
      setCountdownSec((cur) => {
        if (cur <= 1) {
          usePresentationDeckStore.getState().next();
          return autoAdvanceSec;
        }
        return cur - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [active, autoAdvanceSec, slideIndex, coverActive, customizerOpen, coverEditorOpen]);

  useEffect(() => {
    if (!active) {
      setElapsedSec(0);
      setTimerPaused(false);
      setStripOpen(false);
      return;
    }
    if (timerPaused) return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [active, timerPaused]);

  useEffect(() => {
    if (!active || !laserOn) {
      setLaserPos(null);
      return;
    }
    const onMove = (e: MouseEvent) => setLaserPos({ x: e.clientX, y: e.clientY });
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, [active, laserOn]);

  const exportCurrentSlidePng = async () => {
    if (!curSlide) return;
    setExporting("png");
    try {
      const stem = `${(sheetName || "slide").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "slide"}-${curSlide.id}`;
      if (curSlide.id === "moodboard") {
        const res = await conductor.dispatch("moodboard.exportPng", { size: "A3 landscape", scale: 2 });
        const payload = res.ok ? (res.result as { dataUrl?: string; error?: string }) : { error: res.error };
        if (payload.error || !payload.dataUrl) {
          useNoticeStore.getState().show(payload.error ?? "Slide PNG export failed.", { tone: "refusal", undoAfter: null });
          return;
        }
        await saveAttachedFile(`${stem}.png`, payload.dataUrl, "image/png");
        useNoticeStore.getState().show(`Exported slide image (${stem}.png).`);
        return;
      }
      if (curSlide.id === "schedule") {
        const res = await conductor.dispatch("output.exportImage", { range: "programme", scale: 2, titleBlock: true });
        const payload = res.ok ? (res.result as { dataUrl?: string; filename?: string; error?: string }) : { error: res.error };
        if (payload.error || !payload.dataUrl) {
          useNoticeStore.getState().show(payload.error ?? "Slide PNG export failed.", { tone: "refusal", undoAfter: null });
          return;
        }
        await saveAttachedFile(payload.filename ?? `${stem}.png`, payload.dataUrl, "image/png");
        useNoticeStore.getState().show(`Exported slide image (${payload.filename ?? `${stem}.png`}).`);
        return;
      }
      if (curSlide.id === "milestoneMap") {
        const res = await conductor.dispatch("map.exportSvg", { layered: true });
        const payload = res.ok ? (res.result as { document?: string; error?: string }) : { error: res.error };
        if (payload.error || !payload.document) {
          useNoticeStore.getState().show(payload.error ?? "Slide SVG export failed.", { tone: "refusal", undoAfter: null });
          return;
        }
        const bytes = new TextEncoder().encode(payload.document);
        let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
        await saveAttachedFile(`${stem}.svg`, `data:image/svg+xml;base64,${btoa(bin)}`, "image/svg+xml");
        useNoticeStore.getState().show(`Exported slide SVG (${stem}.svg).`);
        return;
      }
      await exportDeck("pdf");
    } finally {
      setExporting(null);
    }
  };

  const exportDeck = async (format: "pdf" | "pptx" | "html") => {
    setExporting(format);
    try {
      const action = format === "html" ? "view.exportClientHandout" : "view.exportPresentationDeck";
      const res = await conductor.dispatch(
        action,
        format === "html"
          ? {}
          : { format, slides: visibleSlides.map((s) => s.id) },
      );
      const payload = res.ok
        ? (res.result as { filename?: string; mime?: string; base64?: string; pageCount?: number; error?: string })
        : { error: res.error };
      if (payload.error || !payload.base64 || !payload.filename || !payload.mime) {
        useNoticeStore.getState().show(payload.error ?? "Presentation export failed.", { tone: "refusal", undoAfter: null });
        return;
      }
      await saveAttachedFile(payload.filename, `data:${payload.mime};base64,${payload.base64}`, payload.mime);
      useNoticeStore.getState().show(
        format === "html"
          ? `Exported interactive HTML handout (${payload.filename}).`
          : `Exported presentation deck (${payload.pageCount ?? 1} pages · ${payload.filename}).`,
      );
    } finally {
      setExporting(null);
    }
  };

  if (!active || visibleSlides.length === 0) return null;

  const brandHeader =
    sheets.find((s) => s.moodboard?.exportHeader)?.moodboard?.exportHeader ??
    useSheetStore.getState().sheet.moodboard?.exportHeader;
  const exportMeetingRecap = async (format: "md" | "pdf") => {
    const r = await conductor.dispatch("moodboard.exportMeetingRecap", { format, includeDeckNotes: true });
    const payload = r.ok
      ? (r.result as {
          error?: string;
          filename?: string;
          mime?: string;
          markdown?: string;
          base64?: string;
          actionItemsCount?: number;
        })
      : { error: r.error };
    if (payload.error || !payload.filename || !payload.mime) {
      useNoticeStore.getState().show(payload.error ?? "Meeting recap export failed.", { tone: "refusal", undoAfter: null });
      return;
    }
    if (format === "md" && payload.markdown !== undefined) {
      const b64 = btoa(unescape(encodeURIComponent(payload.markdown)));
      await saveAttachedFile(payload.filename, `data:${payload.mime};base64,${b64}`, payload.mime);
    } else if (payload.base64) {
      await saveAttachedFile(payload.filename, `data:${payload.mime};base64,${payload.base64}`, payload.mime);
    }
    useNoticeStore.getState().show(
      `Exported meeting recap (${payload.filename} · ${payload.actionItemsCount ?? 0} action item${(payload.actionItemsCount ?? 0) === 1 ? "" : "s"}).`,
    );
  };

  const openCoverEditor = () => {
    setCoverClientDraft(brandHeader?.clientName ?? "");
    setCoverSubDraft(brandHeader?.subtitle ?? "");
    setCoverLogoDraft(brandHeader?.logoDataUrl ?? "");
    setCustomizerOpen(false);
    setCoverEditorOpen((v) => !v);
  };
  const saveCoverHeader = () => {
    setCoverEditorOpen(false);
    void conductor.dispatch("moodboard.setExportHeader", {
      clientName: coverClientDraft,
      subtitle: coverSubDraft,
      logoDataUrl: coverLogoDraft || null,
    });
  };
  const schedSummarySheet = sheets.find((s) => s.scheduleEnabled) ?? useSheetStore.getState().sheet;
  const coverTaskCount = schedSummarySheet.rows.length;
  const coverDateSpan = derived ? `${derived.projectStart} → ${derived.projectFinish}` : null;

  return (
    <>
      {coverActive && (
        <div
          className="presentation-deck-cover"
          data-deck-cover-slide
          role="region"
          aria-label={tr("Presentation cover slide")}
        >
          <div className="presentation-deck-cover-card">
            {brandHeader?.logoDataUrl && (
              <img
                src={brandHeader.logoDataUrl}
                alt=""
                style={{ maxHeight: 54, maxWidth: 220, objectFit: "contain", marginBottom: 16 }}
              />
            )}
            <div
              style={{
                fontSize: 11,
                textTransform: "uppercase",
                letterSpacing: "0.14em",
                fontWeight: 700,
                color: "var(--accent)",
                marginBottom: 10,
              }}
            >
              {brandHeader?.clientName || "Amalgative Sequence"}
            </div>
            <h1 style={{ margin: "0 0 10px", fontSize: 34, fontWeight: 700, letterSpacing: "-0.02em", color: "var(--text)" }}>
              {schedSummarySheet.name || sheetName || "Client Review"}
            </h1>
            <p style={{ margin: "0 0 24px", fontSize: 15, color: "var(--text-dim)", lineHeight: 1.5 }}>
              {brandHeader?.subtitle || `${visibleSlides.length} sections · Live project & design review`}
            </p>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 18,
                justifyContent: "center",
                padding: "14px 20px",
                borderTop: "1px solid var(--border)",
                borderBottom: "1px solid var(--border)",
                marginBottom: 26,
                fontSize: 12,
                color: "var(--text-dim)",
              }}
            >
              {coverDateSpan && (
                <span>
                  <strong style={{ color: "var(--text)" }}>{coverDateSpan}</strong>
                </span>
              )}
              <span>
                <strong style={{ color: "var(--text)" }}>{coverTaskCount}</strong> {tr("items")}
              </span>
              <span>{new Date().toISOString().slice(0, 10)}</span>
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn"
                data-deck-cover-begin
                onClick={() => {
                  setCoverActive(false);
                  goTo(0);
                }}
                style={{ padding: "8px 18px", fontSize: 13, fontWeight: 600 }}
              >
                {tr("Begin Walkthrough →")}
              </button>
              <button
                type="button"
                className="tool"
                data-deck-cover-edit-inline
                onClick={openCoverEditor}
                style={{ padding: "8px 14px", fontSize: 12 }}
              >
                {tr("Edit Cover")}
              </button>
            </div>
          </div>
        </div>
      )}
      {coverEditorOpen && (
        <div className="presentation-deck-popover" data-deck-cover-editor role="dialog" aria-label={tr("Edit Cover")}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <strong style={{ fontSize: 12 }}>{tr("Edit Cover")}</strong>
            <button type="button" className="tool" onClick={() => setCoverEditorOpen(false)}>
              ×
            </button>
          </div>
          <div style={{ display: "grid", gap: 8, fontSize: 12 }}>
            <label style={{ display: "grid", gap: 4 }}>
              <span style={{ color: "var(--text-dim)", fontSize: 11 }}>{tr("Client or studio name")}</span>
              <input
                type="text"
                data-deck-cover-client-input
                value={coverClientDraft}
                onChange={(e) => setCoverClientDraft(e.target.value)}
                placeholder={tr("e.g. Canal Branch Library · 60% DD")}
                style={{ padding: "5px 8px", borderRadius: 4, border: "1px solid var(--border)", background: "var(--bg-app)", color: "var(--text)" }}
              />
            </label>
            <label style={{ display: "grid", gap: 4 }}>
              <span style={{ color: "var(--text-dim)", fontSize: 11 }}>{tr("Issue subtitle / revision note")}</span>
              <input
                type="text"
                data-deck-cover-subtitle-input
                value={coverSubDraft}
                onChange={(e) => setCoverSubDraft(e.target.value)}
                placeholder={tr("e.g. 60% Design Development Presentation")}
                style={{ padding: "5px 8px", borderRadius: 4, border: "1px solid var(--border)", background: "var(--bg-app)", color: "var(--text)" }}
              />
            </label>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input
                  ref={coverLogoInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result === "string") setCoverLogoDraft(reader.result);
                    };
                    reader.readAsDataURL(f);
                  }}
                />
                <button type="button" className="tool" onClick={() => coverLogoInputRef.current?.click()}>
                  {tr("Upload logo…")}
                </button>
                {coverLogoDraft && (
                  <>
                    <img src={coverLogoDraft} alt="Logo" style={{ height: 22, borderRadius: 4, border: "1px solid var(--border)" }} />
                    <button type="button" className="tool" onClick={() => setCoverLogoDraft("")}>
                      {tr("Clear")}
                    </button>
                  </>
                )}
              </div>
              <button type="button" className="btn" data-deck-cover-save onClick={saveCoverHeader}>
                {tr("Save header")}
              </button>
            </div>
          </div>
        </div>
      )}
      {customizerOpen && (
        <div className="presentation-deck-popover" data-deck-customizer role="dialog" aria-label={tr("Customize presentation deck")}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <strong style={{ fontSize: 12 }}>{tr("Customize slides")}</strong>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" className="tool" onClick={() => { resetSlides(); syncSlidesToProject(); }}>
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
                  onChange={() => {
                    toggleSlide(s.id);
                    syncSlidesToProject();
                  }}
                />
                <input
                  type="text"
                  aria-label={`${tr("Slide title")} ${s.id}`}
                  value={s.label}
                  onChange={(e) => setSlideLabel(s.id, e.target.value)}
                  onBlur={syncSlidesToProject}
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
                  onClick={() => {
                    moveSlide(idx, -1);
                    syncSlidesToProject();
                  }}
                  aria-label={tr("Move slide up")}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="tool"
                  disabled={idx === allSlides.length - 1}
                  onClick={() => {
                    moveSlide(idx, 1);
                    syncSlidesToProject();
                  }}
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
          className={coverActive ? "btn" : "tool"}
          data-deck-cover-toggle
          aria-pressed={coverActive}
          onClick={() => setCoverActive(!coverActive)}
          style={{ fontSize: 11, padding: "2px 8px" }}
        >
          {tr("Cover")}
        </button>
        <button
          type="button"
          className="tool"
          data-deck-prev
          onClick={prev}
          aria-label={tr("Previous slide")}
        >
          ←
        </button>
        <button
          type="button"
          className="tool"
          data-deck-strip-toggle
          aria-expanded={stripOpen}
          onClick={() => {
            setPinPopoverOpen(false);
            setMoreOpen(false);
            setStripOpen((v) => !v);
          }}
          style={stripOpen ? { borderColor: "var(--accent)", color: "var(--accent)", fontSize: 11, padding: "2px 8px" } : { fontSize: 11, padding: "2px 8px" }}
          title={tr("Toggle quick slide jump strip")}
        >
          {String(safeIndex + 1).padStart(2, "0")} / {String(visibleSlides.length).padStart(2, "0")} · {curSlide ? tr(curSlide.label) : tr("Slides")} ▾
        </button>
        <button
          type="button"
          className="tool"
          data-deck-next
          onClick={next}
          aria-label={tr("Next slide")}
        >
          →
        </button>
        <button
          type="button"
          className="tool"
          data-deck-overview-toggle
          aria-pressed={overviewOpen}
          onClick={() => {
            setStripOpen(false);
            setPinPopoverOpen(false);
            setMoreOpen(false);
            setMarkupOn(false);
            setOverviewOpen((v) => !v);
          }}
          style={overviewOpen ? { borderColor: "var(--accent)", color: "var(--accent)", fontSize: 11, padding: "2px 8px" } : { fontSize: 11, padding: "2px 8px" }}
          title={tr("Slide overview (G)")}
        >
          {tr("Overview")}
        </button>
        <button
          type="button"
          className="tool"
          data-deck-timer
          onClick={(e) => {
            if (e.shiftKey) setElapsedSec(0);
            else setTimerPaused((v) => !v);
          }}
          title={tr("Speaker timer (click to pause/resume, Shift-click to reset)")}
          style={{ fontFamily: "monospace", fontSize: 11, opacity: timerPaused ? 0.65 : 1 }}
        >
          {String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:{String(elapsedSec % 60).padStart(2, "0")}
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
          data-deck-laser-toggle
          aria-pressed={laserOn}
          onClick={() => setLaserOn((v) => !v)}
          style={laserOn ? { borderColor: "#ef4444", color: "#ef4444" } : undefined}
          title={tr("Toggle presentation laser pointer (L)")}
        >
          {tr("Laser")}
        </button>
        <button
          type="button"
          className="tool"
          data-deck-markup-toggle
          aria-pressed={markupOn}
          onClick={() => {
            setPinPopoverOpen(false);
            setStripOpen(false);
            setMoreOpen(false);
            setMarkupOn((v) => !v);
          }}
          style={markupOn ? { borderColor: markupColor, color: markupColor } : undefined}
          title={tr("Draw live presentation markup annotations")}
        >
          {tr("Markup")}
        </button>
        <button
          type="button"
          className="tool"
          data-deck-quick-pin
          aria-expanded={pinPopoverOpen}
          onClick={() => {
            setMarkupOn(false);
            setStripOpen(false);
            setMoreOpen(false);
            setPinPopoverOpen((v) => !v);
          }}
          style={pinPopoverOpen ? { borderColor: "var(--accent)", color: "var(--accent)" } : undefined}
          title={tr("Drop a quick review pin onto the Design Board (feeds Meeting Recap)")}
        >
          {tr("Pin")}
        </button>
        {collabStatus === "live" && (
          <span
            data-deck-broadcasting
            title={tr("Broadcasting live slide and Pin-Up votes to connected collaborators")}
            style={{
              fontSize: 10,
              padding: "2px 6px",
              borderRadius: 999,
              background: "rgba(220, 38, 38, 0.14)",
              border: "1px solid rgba(220, 38, 38, 0.4)",
              color: "#dc2626",
              fontWeight: 700,
              whiteSpace: "nowrap",
            }}
          >
            ● {tr("Live")}
          </span>
        )}
        {remotePresenter && (
          <span
            data-deck-remote-presenter
            style={{
              fontSize: 10,
              padding: "2px 6px",
              borderRadius: 999,
              background: "var(--bg-elev)",
              border: "1px solid var(--border)",
              color: "var(--text-dim)",
              whiteSpace: "nowrap",
            }}
          >
            {remotePresenter.presenterName}
          </span>
        )}
        <button
          type="button"
          className="tool"
          data-deck-more-toggle
          aria-expanded={moreOpen}
          onClick={() => {
            setStripOpen(false);
            setPinPopoverOpen(false);
            setMarkupOn(false);
            setMoreOpen((v) => !v);
          }}
          style={moreOpen ? { borderColor: "var(--accent)", color: "var(--accent)" } : undefined}
        >
          {tr("More")} ▾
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
      {presentationRoleRefused && (
        <div
          data-presentation-role-hint
          role="status"
          style={{
            position: "fixed",
            bottom: 72,
            right: 18,
            maxWidth: 340,
            padding: "6px 10px",
            borderRadius: 8,
            background: "#fef3c7",
            color: "#78350f",
            border: "1px solid #f59e0b",
            fontSize: 11,
            display: "flex",
            alignItems: "center",
            gap: 8,
            boxShadow: "0 6px 18px rgba(0,0,0,0.2)",
          }}
        >
          <span>{tr("Live presentation sync refused (role) — author workspace permissions in Permissions panel.")}</span>
          <button
            type="button"
            className="tool"
            data-presentation-open-permissions
            onClick={() => {
              stop();
              openPanel("permissions");
            }}
            style={{ color: "#78350f", borderColor: "#d97706", padding: "0 6px", flexShrink: 0, fontWeight: 600 }}
          >
            {tr("Open Permissions")}
          </button>
          <button
            type="button"
            className="tool"
            aria-label={tr("Dismiss")}
            onClick={clearPresentationRoleRefused}
            style={{ color: "#78350f", borderColor: "#d97706", padding: "0 5px", flexShrink: 0 }}
          >
            ×
          </button>
        </div>
      )}
      {moreOpen && (
        <div
          data-deck-more-popover="true"
          role="toolbar"
          aria-label={tr("Presentation tools")}
          style={{ flexWrap: "wrap", maxWidth: "90vw", justifyContent: "center" }}
        >
          <button
            type="button"
            className="tool"
            data-deck-follow-toggle
            aria-pressed={followPresenter}
            onClick={() => setFollowPresenter(!followPresenter)}
            style={followPresenter && remotePresenter ? { borderColor: "var(--accent)", color: "var(--accent)" } : undefined}
            title={tr("Follow live presenter slide changes")}
          >
            {tr("Follow")}
          </button>
          <button
            type="button"
            className="tool"
            data-deck-auto-advance
            aria-pressed={autoAdvanceSec > 0}
            onClick={() => setAutoAdvanceSec(autoAdvanceSec === 0 ? 15 : autoAdvanceSec === 15 ? 30 : 0)}
            style={autoAdvanceSec > 0 ? { borderColor: "var(--accent)", color: "var(--accent)" } : undefined}
            title={tr("Cycle kiosk slide auto-advance timer (Off / 15s / 30s)")}
          >
            {autoAdvanceSec > 0
              ? `${tr("Auto")} ${countdownSec > 0 ? countdownSec : autoAdvanceSec}s`
              : `${tr("Auto")}: ${tr("Off")}`}
          </button>
          <button
            type="button"
            className="tool"
            data-deck-touch-toggle
            aria-pressed={touchMode}
            onClick={toggleTouchMode}
            style={touchMode ? { background: "var(--accent)", color: "var(--accent-fg)", borderColor: "var(--accent)" } : undefined}
            title={tr("Toggle Touch / iPad Studio Mode (enlarged buttons & swipe navigation)")}
          >
            {tr("Touch")}
          </button>
          <button
            type="button"
            className={coverEditorOpen ? "btn" : "tool"}
            data-deck-cover-editor-toggle
            aria-expanded={coverEditorOpen}
            onClick={() => {
              setMoreOpen(false);
              openCoverEditor();
            }}
            style={{ fontSize: 11, padding: "2px 8px" }}
          >
            {tr("Edit Cover")}
          </button>
          <button
            type="button"
            className="tool"
            data-deck-customize-toggle
            aria-expanded={customizerOpen}
            onClick={() => {
              setMoreOpen(false);
              setCoverEditorOpen(false);
              setCustomizerOpen(!customizerOpen);
            }}
            style={customizerOpen ? { borderColor: "var(--accent)", color: "var(--accent)" } : undefined}
          >
            {tr("Customize")}
          </button>
          <span style={{ borderLeft: "1px solid var(--border)", height: 14 }} />
          <button
            type="button"
            className="tool"
            data-deck-export-pdf
            disabled={exporting !== null}
            onClick={() => { setMoreOpen(false); void exportDeck("pdf"); }}
            title={tr("Export client presentation deck as multi-page vector PDF")}
          >
            {tr("PDF")}
          </button>
          <button
            type="button"
            className="tool"
            data-deck-export-pptx
            disabled={exporting !== null}
            onClick={() => { setMoreOpen(false); void exportDeck("pptx"); }}
            title={tr("Export client presentation deck as presentation slides (.pptx)")}
          >
            {tr("PPTX")}
          </button>
          <button
            type="button"
            className="tool"
            data-deck-export-html
            disabled={exporting !== null}
            onClick={() => { setMoreOpen(false); void exportDeck("html"); }}
            title={tr("Export self-contained interactive client review package (.html)")}
          >
            {tr("HTML")}
          </button>
          <button
            type="button"
            className="tool"
            data-deck-recap
            onClick={(e) => { setMoreOpen(false); void exportMeetingRecap(e.shiftKey ? "pdf" : "md"); }}
            title={tr("Export meeting recap Markdown (Shift-click for PDF)")}
          >
            {tr("Recap")}
          </button>
          <button
            type="button"
            className="tool"
            data-deck-export-slide-png
            disabled={exporting !== null}
            onClick={() => { setMoreOpen(false); void exportCurrentSlidePng(); }}
            title={tr("Export the active presentation slide as high-res image / vector")}
          >
            {tr("Slide PNG")}
          </button>
        </div>
      )}
      {markupOn && (
        <>
          <svg
            data-deck-markup-overlay="true"
            role="img"
            aria-label={tr("Live presentation markup canvas")}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const pts: [number, number][] = [[e.clientX, e.clientY]];
              activeStrokeRef.current = pts;
              setMarkupStrokes((prev) => [...prev, { color: markupColor, points: pts }]);
            }}
            onPointerMove={(e) => {
              const pts = activeStrokeRef.current;
              if (!pts) return;
              pts.push([e.clientX, e.clientY]);
              setMarkupStrokes((prev) => {
                const copy = prev.slice();
                if (copy.length > 0) copy[copy.length - 1] = { color: markupColor, points: [...pts] };
                return copy;
              });
            }}
            onPointerUp={() => {
              const pts = activeStrokeRef.current;
              activeStrokeRef.current = null;
              if (pts && pts.length >= 2) {
                void conductor.dispatch("moodboard.addStroke", {
                  mode: "highlighter",
                  color: markupColor,
                  width: 10,
                  points: pts,
                });
              }
            }}
          >
            {markupStrokes.map((s, idx) => (
              <polyline
                key={idx}
                points={s.points.map(([x, y]) => `${x},${y}`).join(" ")}
                fill="none"
                stroke={s.color}
                strokeWidth={5}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity={0.72}
              />
            ))}
          </svg>
          <div data-deck-markup-bar="true" role="toolbar" aria-label={tr("Markup tools")}>
            {(["#dc2626", "#eab308", "#2563eb"] as const).map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`${tr("Markup color")} ${c}`}
                onClick={() => setMarkupColor(c)}
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 999,
                  background: c,
                  border: markupColor === c ? "2px solid var(--text)" : "1px solid rgba(0,0,0,0.25)",
                  cursor: "pointer",
                  padding: 0,
                }}
              />
            ))}
            <button type="button" className="tool" onClick={() => setMarkupStrokes([])}>
              {tr("Clear")}
            </button>
            <button type="button" className="tool" onClick={() => setMarkupOn(false)}>
              {tr("Done")}
            </button>
          </div>
        </>
      )}
      {stripOpen && (
        <div
          data-deck-strip-popover="true"
          role="navigation"
          aria-label={tr("Slide jump strip")}
          style={{ maxWidth: "90vw", overflowX: "auto", gap: 6 }}
        >
          {visibleSlides.map((s, idx) => {
            const on = !coverActive && idx === safeIndex;
            const num = String(idx + 1).padStart(2, "0");
            return (
              <button
                key={s.id}
                type="button"
                data-deck-slide={s.id}
                data-deck-strip-item={s.id}
                className={on ? "btn" : "tool"}
                onClick={() => {
                  goTo(idx);
                  setStripOpen(false);
                }}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                  gap: 2,
                  minWidth: 116,
                  maxWidth: 168,
                  padding: "6px 8px",
                  textAlign: "left",
                }}
              >
                <span style={{ fontSize: 9, fontWeight: 700, opacity: 0.75 }}>{num}</span>
                <span style={{ fontSize: 11, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>
                  {tr(s.label)}
                </span>
                {s.note && (
                  <span style={{ fontSize: 9, opacity: 0.75, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>
                    {s.note}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {overviewOpen && (
        <div
          data-deck-overview-backdrop="true"
          onClick={() => setOverviewOpen(false)}
        >
          <div
            ref={overviewModalRef}
            data-deck-overview-modal="true"
            role="dialog"
            aria-modal="true"
            aria-label={tr("Slide overview")}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="deck-overview-header">
              <strong>{tr("Slide overview")}</strong>
              <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                {String(visibleSlides.length)} {tr("slides")} · G
              </span>
              <button
                type="button"
                className="tool"
                data-deck-overview-close
                aria-label={tr("Close")}
                onClick={() => setOverviewOpen(false)}
                style={{ marginLeft: "auto", padding: "2px 8px" }}
              >
                ×
              </button>
            </div>
            <div className="deck-overview-grid">
              {visibleSlides.map((s, idx) => {
                const isActive = !coverActive && idx === safeIndex;
                const num = String(idx + 1).padStart(2, "0");
                return (
                  <button
                    key={s.id}
                    type="button"
                    data-deck-overview-slide={s.id}
                    aria-current={isActive ? "true" : undefined}
                    className={isActive ? "deck-overview-card is-active" : "deck-overview-card"}
                    onClick={() => {
                      goTo(idx);
                      setOverviewOpen(false);
                    }}
                  >
                    <div className="deck-overview-card-top">
                      <span className="deck-overview-num">{num}</span>
                      <span className="deck-overview-badge">{s.id}</span>
                    </div>
                    <div className="deck-overview-title">{tr(s.label)}</div>
                    {s.note && <div className="deck-overview-note">{s.note}</div>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {pinPopoverOpen && (
        <div data-deck-pin-popover="true" role="dialog" aria-label={tr("Drop quick review pin")}>
          <input
            type="text"
            autoFocus
            data-deck-quick-pin-input
            value={pinDraft}
            onChange={(e) => setPinDraft(e.target.value)}
            placeholder={tr("Review note for meeting recap…")}
            onKeyDown={(e) => {
              if (e.key === "Enter" && pinDraft.trim()) {
                e.preventDefault();
                void conductor.dispatch("moodboard.addPin", {
                  x: 220,
                  y: 160,
                  label: pinDraft.trim(),
                  color: "#dc2626",
                });
                setPinDraft("");
                setPinPopoverOpen(false);
                useNoticeStore.getState().show("Added review pin to Design Board.");
              } else if (e.key === "Escape") {
                setPinPopoverOpen(false);
              }
            }}
            style={{
              width: 220,
              padding: "4px 6px",
              fontSize: 11,
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg-app)",
              color: "var(--text)",
            }}
          />
          <button
            type="button"
            className="btn"
            data-deck-quick-pin-save
            disabled={!pinDraft.trim()}
            onClick={() => {
              void conductor.dispatch("moodboard.addPin", {
                x: 220,
                y: 160,
                label: pinDraft.trim(),
                color: "#dc2626",
              });
              setPinDraft("");
              setPinPopoverOpen(false);
              useNoticeStore.getState().show("Added review pin to Design Board.");
            }}
          >
            {tr("Add Pin")}
          </button>
          <button type="button" className="tool" onClick={() => setPinPopoverOpen(false)}>
            ×
          </button>
        </div>
      )}
      {laserOn && laserPos && (
        <div
          className="presentation-laser-dot"
          data-deck-laser
          aria-hidden="true"
          style={{ left: laserPos.x, top: laserPos.y }}
        />
      )}
    </>
  );
}
