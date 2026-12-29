/**
 * The output preview — `spec.md` §12.11, `plan.md` A9.
 *
 * Shows exactly what plots: the same display list, through the same SVG
 * emitter, at the same page size. §12.11's WYSIWYG requirement is met by
 * *construction* rather than by tuning — there is no second renderer here that
 * could disagree with the exported file, because this component renders the
 * export.
 *
 * ⚠ This is the preview, **not §12.11's WYSIWYG layout designer** (ROADMAP
 * 5.6). You can choose a template and see the artifact; you cannot yet drag a
 * title block around. The distinction matters: a preview that grew editing
 * handles by accident would be a designer nobody specified.
 */

import { activeBaseline } from "../model/baseline";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { useOutputStore, exportTemplateJson } from "../state/outputStore";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useCollabStore } from "../state/collabStore";
import { buildResourceOpenUrl } from "../state/authCallback";
import { costOfFor } from "../engine/cost";
import { plot } from "../output/plot";
import { projectCalendarForPlot } from "../output/plotTypes";
import { revisedBudgetTitleNote } from "../engine/changeControl";
import { plotCalendarsFor } from "../output/plotCalendars";
import { pagesToSvg, pageToSvg } from "../output/svg";
import { applyArchitecturalTitleBlock } from "../output/titleBlock";
import { zipFiles } from "../output/zip";
import { inflate, unionBox, type Box } from "./output/selection";
import { moveAnchor, pageScale, DRAG_THRESHOLD } from "./output/drag";
import { regionHandles, moveRegion, type RegionId } from "./output/regions";
import { isTemplateLocked, PAGE_SIZES, type OutputTemplate } from "../output/template";
import {
  alignPageAnnotations,
  createAnnotation,
  resolveAnchor,
  snapAnnotationPosition,
  type Anchor,
  type Annotation,
  type AnnotationAlignOp,
  type AnnotationSnapGuide,
} from "../output/annotation";
import { pagesToPdf } from "../output/pdf";
import { pagesToPptx } from "../output/pptx";
import {
  RibbonIcon,
  onRibbonTabListKeyDown,
  readRibbonCollapsed,
  readRibbonTab,
  writeRibbonState,
  type RibbonIconName,
} from "../render/RibbonIcon";

type OutputRibbonTab = "page" | "annotate" | "layout" | "export";
const OUTPUT_RIBBON_TABS: readonly OutputRibbonTab[] = ["page", "annotate", "layout", "export"];
const OUTPUT_RIBBON_TAB_KEY = "amalgative.sequence.outputRibbonTab";
const OUTPUT_RIBBON_COLLAPSED_KEY = "amalgative.sequence.outputRibbonCollapsed";
import { faceLibrary, faceMeasurer, fallbackNote } from "../output/faceStore";
import { hasTauri } from "../ipc/commands";
import { pageToPng } from "../output/png";
import { Select } from "../common/Select";
import { Tooltip } from "../common/Tooltip";
import { OutputSettings, normaliseImage } from "./OutputSettings";
import { imageByteLength, MAX_IMAGE_BYTES } from "../output/image";

/**
 * ⚠⚠ **A `download()` helper stood here and produced NO FILE on the desktop.**
 * It made a blob URL, clicked a detached `<a download>` and revoked the URL on
 * the next line — the browser idiom, and WebKitGTK discards it in silence.
 * §12.11's exports were reachable only from the web build, which is the surface
 * with no filesystem.
 *
 * ⚠ Measured in the running webview rather than reasoned about: the blob was a
 * real `application/pdf` of 12,683 bytes and the anchor carried
 * `download: "Report_monthly_pack.pdf"`. Everything worked except the part that
 * writes a file. `platform/exportFile.ts` carries the full finding and the two
 * independent reasons the old code was fragile even in a browser.
 */
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { fileStem } from "./resultSentence";
import { specRef } from "./specRef";
import { previewEscape } from "./escLadder";
import { useSettingsStore } from "../state/settingsStore";
import { useT } from "../i18n";

/** `Report — monthly pack` → `Report_monthly_pack`, as the old code did. */
// ⚠ The rule lives in `resultSentence.ts` now, so a PDF saved from the menu and one
// saved from this overlay are named the same way.
const stem = fileStem;

export function OutputPreview() {
  const { tr } = useT();
  const open = useOutputStore((s) => s.previewOpen);
  const close = useOutputStore((s) => s.closePreview);
  const templates = useOutputStore((s) => s.templates);
  const activeId = useOutputStore((s) => s.activeId);
  const setActive = useOutputStore((s) => s.setActive);
  const page = useOutputStore((s) => s.page);
  const setPage = useOutputStore((s) => s.setPage);
  const duplicateTemplate = useOutputStore((s) => s.duplicate);
  const updateTemplate = useOutputStore((s) => s.update);
  const undoTemplate = useOutputStore((s) => s.undo);
  const redoTemplate = useOutputStore((s) => s.redo);
  const canUndo = useOutputStore((s) => s.canUndo);
  const canRedo = useOutputStore((s) => s.canRedo);
  const importTemplateJson = useOutputStore((s) => s.importTemplateJson);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const selectionRowId = useSheetStore((s) => s.selection.rowId);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [archTitleBlock, setArchTitleBlock] = useState(false);
  /**
   * ⚠ Renamed from `pngError`: all three exports report here now, because all
   * three can fail at the same place — the write. A label saying "PNG:" in
   * front of a failed PDF save is how a fixed defect gets re-reported as a
   * different one.
   */
  const [exportError, setExportError] = useState<string | null>(null);

  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const pool = useResourcePoolStore((s) => s.pool);
  const underlays = useSheetStore((s) => s.view.underlays);
  const activeViewId = useSheetStore((s) => s.view.activeViewId);
  const serverUrl = useCollabStore((s) => s.serverUrl);
  const serverInfo = useCollabStore((s) => s.serverInfo);

  const template = templates.find((t) => t.id === activeId) ?? templates[0];
  // ⚠ Recomputed each render: the family can finish loading after the first paint (`ensureFamilyLoaded`).
  const fontNote = template ? fallbackNote(template.type.family, hasTauri()) : null;

  const qrReviewUrl = useMemo(() => {
    if (!sheet.roomId || !serverUrl) return null;
    return buildResourceOpenUrl(
      serverUrl,
      { kind: "sequence_room", id: sheet.roomId, label: sheet.name },
      serverInfo?.deepLinks,
    ).webOpenUrl;
  }, [sheet.roomId, sheet.name, serverUrl, serverInfo?.deepLinks]);

  const result = useMemo(() => {
    if (!open || !derived) return null;
    const baseline = activeBaseline(sheet) ?? null;
    const plotCal = plotCalendarsFor(sheet, derived);
    return plot({
      template,
      sheet,
      result: derived,
      baseline,
      // The project calendar for the shading and each row's for the progress line — the SAME call
      // the export makes (`actions.plotContext`), with `projectCalendarForPlot` as fallback.
      calendar: plotCal.calendar ?? projectCalendarForPlot(sheet, derived),
      calendarFor: plotCal.calendarFor,
      revisedBudgetNote: revisedBudgetTitleNote(sheet, sheets),
      dataDate: sheet.schedule.dataDate ?? undefined,
      // §8.2. ⚠ The SAME reader the grid and §3.7's panel use — a printed cost
      // disagreeing with the one on screen is the drift `model/derived.ts` exists
      // to prevent, and money is the worst field to have two answers for.
      costOf: costOfFor(sheet, derived, pool),
      // §6.6 — the Gantt view's underlays, as `readyPlotContext` hands them to an export.
      underlays,
      activeViewId,
      // §7.3's Resources column — `plan.md` D21. ⚠ The SAME pool `costOf` above
      // already closes over: without it that column prints blank on the page
      // while the grid shows who is on the row, which is the disagreement this
      // whole seam exists to remove.
      pool,
      // §12.11 — measure with the embedded faces when they loaded, so the
      // preview truncates exactly as the PDF does. ⚠ `faceStore` is the ONE
      // place that decides; if it has nothing, this is the estimator and the
      // page is what it always was.
      // ⚠ The TEMPLATE'S family: text must be fitted in the face it will be
      // drawn in, or a brand typeface truncates at the shipped face's metrics.
      measure: faceMeasurer(template.type.family) ?? undefined,
      qrReviewUrl,
    });
  }, [open, derived, sheet, sheets, template, pool, underlays, activeViewId, qrReviewUrl]);

  /**
   * The page on screen, and its anchor frame.
   *
   * ⚠⚠ **ABOVE the `if (!open) return null` and not below it.** These are pure
   * derivations, but hooks below read them — and a hook placed after an early
   * return is the defect that shipped a white screen past 2214 passing tests.
   * Keeping every value a hook needs above the return is what makes that
   * impossible rather than merely avoided.
   *
   * ⚠ `frame` is `null` on §12.6's index sheet, which is a page and is not a
   * sheet: nothing on it can be selected, dragged or resized.
   */
  const rawPages = result?.pages ?? [];
  const pages = useMemo(
    () =>
      archTitleBlock
        ? applyArchitecturalTitleBlock(rawPages, {
            clientName: sheet.moodboard?.exportHeader?.clientName,
            title: sheet.name || template.name,
            sheetLabel: template.page.sizeId.toUpperCase(),
          })
        : rawPages,
    [archTitleBlock, rawPages, sheet.moodboard?.exportHeader?.clientName, sheet.name, template.name, template.page.sizeId],
  );
  const clampedPage = Math.min(page, Math.max(0, pages.length - 1));
  const current = pages[clampedPage];
  const frame = result?.anchors[clampedPage] ?? null;

  const [thumbsOpen, setThumbsOpen] = useState(true);
  const [pageJumpDraft, setPageJumpDraft] = useState<string | null>(null);
  const [outputTab, setOutputTabState] = useState<OutputRibbonTab>(() =>
    readRibbonTab(OUTPUT_RIBBON_TAB_KEY, OUTPUT_RIBBON_TABS, "page"),
  );
  const [ribbonCollapsed, setRibbonCollapsedState] = useState<boolean>(() =>
    readRibbonCollapsed(OUTPUT_RIBBON_COLLAPSED_KEY),
  );
  const setOutputTab = (next: OutputRibbonTab) => {
    setOutputTabState(next);
    writeRibbonState(OUTPUT_RIBBON_TAB_KEY, next);
  };
  const setRibbonCollapsed = (next: boolean | ((prev: boolean) => boolean)) => {
    setRibbonCollapsedState((prev) => {
      const val = typeof next === "function" ? next(prev) : next;
      writeRibbonState(OUTPUT_RIBBON_COLLAPSED_KEY, val ? "1" : "0");
      return val;
    });
  };
  const thumbSvgs = useMemo(() => {
    const map = new Map<number, string>();
    if (!open || !thumbsOpen || pages.length === 0) return map;
    const maxRender = 24;
    const half = Math.floor(maxRender / 2);
    const start = Math.max(0, Math.min(pages.length - maxRender, clampedPage - half));
    const end = Math.min(pages.length, start + maxRender);
    for (let i = start; i < end; i++) {
      const p = pages[i];
      if (!p) continue;
      map.set(
        i,
        pageToSvg(p, { title: template.name }).replace(
          "<svg ",
          '<svg style="width:100%;height:100%;display:block" ',
        ),
      );
    }
    return map;
  }, [open, thumbsOpen, pages, clampedPage, template.name]);

  /** §12.11 — the annotation the pointer selected, by `OpSource.from`. */
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [snapGuidesEnabled, setSnapGuidesEnabled] = useState(true);
  const [snapGuides, setSnapGuides] = useState<AnnotationSnapGuide[]>([]);
  /** Read by the Escape handler, which is registered once per opening. */
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selected;
  const pendingSelectIdRef = useRef<string | null>(null);
  const annTextInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const replaceLogoRef = useRef(false);
  const [selectionBox, setSelectionBox] = useState<Box | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);

  const selectedAnn = useMemo(
    () => (selected ? template.annotations.find((a) => a.id === selected) ?? null : null),
    [selected, template.annotations],
  );

  const ensureEditableTemplate = useCallback(() => {
    if (!isTemplateLocked(template)) return template.id;
    const savedPage = page;
    const copyId = duplicateTemplate(template.id, `${template.name} (Custom)`);
    if (savedPage > 0) setPage(savedPage);
    return copyId;
  }, [template, page, duplicateTemplate, setPage]);

  const addAnnotation = useCallback(
    (kind: "text" | "callout" | "rect" | "arrow" | "qr" | "rowCallout") => {
      const pageNo = current?.index && current.index > 0 ? current.index : null;
      const targetRow = selectionRowId ?? sheet.rows[0]?.id ?? null;
      let ann: Annotation;
      if (kind === "text") {
        ann = createAnnotation({
          kind: "text",
          text: "Note",
          anchor: { kind: "page", x: 0.2, y: 0.25, onPage: pageNo },
          fontSize: 10,
          color: "#1a1c20",
        });
      } else if (kind === "callout") {
        ann = createAnnotation({
          kind: "callout",
          text: "Callout",
          anchor: { kind: "page", x: 0.22, y: 0.22, onPage: pageNo },
          to: { kind: "page", x: 0.34, y: 0.32, onPage: pageNo },
          fontSize: 9,
          color: "#1a1c20",
          fill: "#fef9c3",
          stroke: "#ca8a04",
          strokeWidth: 1,
        });
      } else if (kind === "rowCallout") {
        ann = createAnnotation({
          kind: "callout",
          text: "Schedule note",
          anchor: { kind: "page", x: 0.62, y: 0.2, onPage: pageNo },
          to: targetRow
            ? { kind: "row", rowId: String(targetRow), dx: 0, dy: 0 }
            : { kind: "page", x: 0.38, y: 0.32, onPage: pageNo },
          fontSize: 9,
          color: "#1a1c20",
          fill: "#dcfce7",
          stroke: "#2e7d32",
          strokeWidth: 1,
        });
      } else if (kind === "rect") {
        ann = createAnnotation({
          kind: "rect",
          anchor: { kind: "page", x: 0.25, y: 0.25, onPage: pageNo },
          width: 40,
          height: 22,
          fill: "#fef3c7",
          stroke: "#d97706",
          strokeWidth: 1.2,
        });
      } else if (kind === "arrow") {
        ann = createAnnotation({
          kind: "arrow",
          anchor: { kind: "page", x: 0.25, y: 0.35, onPage: pageNo },
          to: { kind: "page", x: 0.42, y: 0.35, onPage: pageNo },
          stroke: "#dc2626",
          strokeWidth: 1.8,
        });
      } else {
        ann = createAnnotation({
          kind: "qr",
          qrUrl: typeof window !== "undefined" ? window.location.href : "https://sequence.amalgative.com",
          qrLabel: "Live view",
          anchor: { kind: "page", x: 0.88, y: 0.12, onPage: pageNo },
          width: 18,
          height: 18,
        });
      }
      pendingSelectIdRef.current = ann.id;
      const targetId = ensureEditableTemplate();
      updateTemplate(targetId, { annotations: [...template.annotations, ann] });
      setSelected(ann.id);
      setSelectedIds([ann.id]);
    },
    [current, selectionRowId, sheet.rows, ensureEditableTemplate, template.annotations, updateTemplate],
  );

  const handleLogoPicked = useCallback(
    async (file: File, replaceSelected: boolean) => {
      setExportError(null);
      try {
        const norm = await normaliseImage(file, "#ffffff");
        if (imageByteLength(norm.src) > MAX_IMAGE_BYTES) {
          setExportError("Prepared logo image exceeds 512 KB limit; use a smaller image.");
          return;
        }
        const ratio = norm.height > 0 ? norm.width / norm.height : 1.75;
        const wMm = Math.max(12, Math.min(60, Math.round(20 * ratio)));
        const hMm = Math.max(10, Math.min(40, Math.round(wMm / ratio)));
        if (replaceSelected && selectedAnn?.kind === "image") {
          const targetId = ensureEditableTemplate();
          const cur = useOutputStore.getState().templates.find((x) => x.id === targetId);
          if (!cur) return;
          updateTemplate(targetId, {
            annotations: cur.annotations.map((a) => (a.id === selectedAnn.id ? { ...a, src: norm.src } : a)),
          });
          return;
        }
        const pageNo = current?.index && current.index > 0 ? current.index : null;
        const ann = createAnnotation({
          kind: "image",
          src: norm.src,
          width: wMm,
          height: hMm,
          opacity: 1,
          anchor: { kind: "page", x: 0.08, y: 0.06, onPage: pageNo },
        });
        pendingSelectIdRef.current = ann.id;
        const targetId = ensureEditableTemplate();
        updateTemplate(targetId, { annotations: [...template.annotations, ann] });
        setSelected(ann.id);
        setSelectedIds([ann.id]);
      } catch (e) {
        setExportError(e instanceof Error ? e.message : String(e));
      }
    },
    [current, selectedAnn, ensureEditableTemplate, template.annotations, updateTemplate],
  );

  const patchSelectedAnn = useCallback(
    (patch: Partial<Annotation>) => {
      if (!selectedAnn) return;
      pendingSelectIdRef.current = selectedAnn.id;
      const targetId = ensureEditableTemplate();
      const cur = useOutputStore.getState().templates.find((x) => x.id === targetId) ?? template;
      updateTemplate(targetId, {
        annotations: cur.annotations.map((a) => (a.id === selectedAnn.id ? { ...a, ...patch } : a)),
      });
    },
    [selectedAnn, ensureEditableTemplate, template, updateTemplate],
  );

  const duplicateSelectedAnn = useCallback(() => {
    if (!selectedAnn) return;
    const nudgeAnchor = (a: Anchor): Anchor => {
      if (a.kind === "page") {
        return { ...a, x: Math.min(0.95, +(a.x + 0.025).toFixed(4)), y: Math.min(0.95, +(a.y + 0.025).toFixed(4)) };
      }
      if (a.kind === "row") {
        return { ...a, dx: a.dx + 6, dy: a.dy + 6 };
      }
      return { ...a, dx: a.dx + 6, y: Math.min(0.95, +(a.y + 0.025).toFixed(4)) };
    };
    const { id: _oldId, ...restSelected } = selectedAnn;
    const copy = createAnnotation({
      ...restSelected,
      anchor: nudgeAnchor(selectedAnn.anchor),
      to: selectedAnn.to ? nudgeAnchor(selectedAnn.to) : null,
    });
    pendingSelectIdRef.current = copy.id;
    const targetId = ensureEditableTemplate();
    const cur = useOutputStore.getState().templates.find((x) => x.id === targetId) ?? template;
    updateTemplate(targetId, { annotations: [...cur.annotations, copy] });
    setSelected(copy.id);
    setSelectedIds([copy.id]);
  }, [selectedAnn, ensureEditableTemplate, template, updateTemplate]);

  const removeSelectedAnn = useCallback(() => {
    const removeSet = new Set(selectedIds.length > 0 ? selectedIds : selectedAnn ? [selectedAnn.id] : []);
    if (removeSet.size === 0) return;
    pendingSelectIdRef.current = null;
    const targetId = ensureEditableTemplate();
    const cur = useOutputStore.getState().templates.find((x) => x.id === targetId) ?? template;
    updateTemplate(targetId, {
      annotations: cur.annotations.filter((a) => !removeSet.has(a.id)),
    });
    setSelected(null);
    setSelectedIds([]);
  }, [selectedAnn, selectedIds, ensureEditableTemplate, template, updateTemplate]);

  const alignSelectedAnns = useCallback(
    (op: AnnotationAlignOp) => {
      if (selectedIds.length < 2) return;
      const targetId = ensureEditableTemplate();
      const cur = useOutputStore.getState().templates.find((x) => x.id === targetId) ?? template;
      updateTemplate(targetId, {
        annotations: alignPageAnnotations(cur.annotations, selectedIds, op),
      });
    },
    [selectedIds, ensureEditableTemplate, template, updateTemplate],
  );

  /**
   * Where to draw the outline, measured from the DOM rather than recomputed
   * from the display list.
   *
   * ⚠⚠ **Measured, because the page SCALES.** The SVG is laid out at
   * `width:100%`, so page pixels are not screen pixels and the ratio changes
   * with the window. `getBoundingClientRect` already reports what is on screen;
   * deriving it from the op's own coordinates would need a zoom factor, which is
   * a second opinion about the scale and the one that goes wrong.
   */
  const measureSelection = useCallback(() => {
    const host = pageRef.current;
    if (!host || !selected) {
      setSelectionBox(null);
      return;
    }
    // ⚠ EVERY element with this id — one annotation draws several.
    const els = host.querySelectorAll(`[data-from="${CSS.escape(selected)}"]`);
    const box = unionBox([...els].map((el) => el.getBoundingClientRect()), host.getBoundingClientRect());
    setSelectionBox(box ? inflate(box) : null);
  }, [selected]);

  // ⚠ Layout effect: the outline must be placed in the same frame the selection
  // changes, or it appears at the previous element's position for one frame.
  useLayoutEffect(measureSelection, [measureSelection, page, template]);

  /**
   * ⚠ The page scales with the window, so a selection drawn once is wrong the
   * moment anything resizes — including the settings panel opening beside it,
   * which is not a window resize at all. `ResizeObserver` sees both.
   */
  useEffect(() => {
    const host = pageRef.current;
    if (!host || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      measureSelection();
      setHostWidth(host.getBoundingClientRect().width);
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, [measureSelection]);

  /**
   * ⚠ The FIRST measurement, in a layout effect — the `ResizeObserver` above is
   * only attached after the same render, and on a browser that does not fire an
   * initial observation there would be nothing to set the width at all.
   */
  useLayoutEffect(() => {
    const host = pageRef.current;
    if (host) setHostWidth(host.getBoundingClientRect().width);
  }, [open, page, template, current]);

  /**
   * ⚠ A selection must survive nothing. Escape clears it, and so does the
   * template or page changing underneath it — the same id on a different
   * template is a different annotation, and an outline left over from the last
   * one points at whatever now occupies those pixels.
   *
   * ⚠⚠ **`template.id`, not `template`.** This depended on object IDENTITY, and
   * every drag ends by writing a new template object — so the annotation you
   * had just moved deselected itself the instant you let go of it, and a second
   * nudge meant selecting it again. The comment above already says what this
   * guards: a *different template*. That is what `id` means, and the outline
   * still re-measures on every template change because `measureSelection` runs
   * on `[template]` regardless.
   */
  useEffect(() => {
    if (pendingSelectIdRef.current) {
      setSelected(pendingSelectIdRef.current);
      pendingSelectIdRef.current = null;
    } else {
      setSelected(null);
    }
  }, [template.id, page]);

  /**
   * §12.11's drag — a gesture in progress.
   *
   * ⚠⚠ **A ref, not state.** `pointermove` fires many times a frame and none of
   * those need a render; what needs a render is the OUTLINE, which is the one
   * value below that is state. Driving the whole gesture through state would
   * re-plot the programme on every pixel of pointer travel.
   *
   * ⚠ `anchor` is captured at pointer-down and never re-read. The template is
   * not written until the gesture ends, so re-reading it mid-drag would find
   * the same value — but the day something else writes it, a drag that re-read
   * would apply its whole accumulated delta to a value that had moved.
   */
  const dragRef = useRef<{
    id: string;
    anchor: Anchor;
    startX: number;
    startY: number;
    /** Past `DRAG_THRESHOLD` — a press that has become a drag. */
    live: boolean;
    /** The last anchor `moveAnchor` produced, and the one that gets committed. */
    next: Anchor | null;
  } | null>(null);

  /**
   * How far the outline is offset from where it was measured, in SCREEN pixels.
   *
   * ⚠⚠ **The outline moves and the page does not, until the gesture ends.**
   * Re-plotting per pointer move would re-run `plot()` over the whole programme
   * for every pixel. The offset comes from `moveAnchor`'s own clamped answer, so
   * what the outline shows is what gets written — it cannot follow the pointer
   * past the page edge and then snap back on release.
   */
  const [dragOffset, setDragOffset] = useState<{ dx: number; dy: number } | null>(null);

  /** The anchor frame for the page on screen — `null` on §12.6's index sheet. */

  /**
   * §12.11's region boundaries — the same gesture as an annotation drag, kept
   * SEPARATE from it.
   *
   * ⚠⚠ **Because they are different objects with different rules.** An
   * annotation drag writes an `Anchor` and must never change its kind; a
   * boundary drag writes a band height or a ratio and has one axis. Sharing one
   * piece of state would mean every handler asking which kind it was holding,
   * and the answer would be wrong exactly once.
   */
  const regionRef = useRef<{
    id: RegionId;
    startX: number;
    startY: number;
    live: boolean;
    next: Partial<OutputTemplate> | null;
  } | null>(null);
  const [regionOffset, setRegionOffset] = useState<{ id: RegionId; dx: number; dy: number } | null>(null);

  const calloutTipRef = useRef<{
    id: string;
    to: Anchor;
    startX: number;
    startY: number;
    live: boolean;
    next: Anchor | null;
  } | null>(null);
  const [calloutTipOffset, setCalloutTipOffset] = useState<{ dx: number; dy: number } | null>(null);

  /**
   * The page's width ON SCREEN, held as state.
   *
   * ⚠⚠ **State and not a `getBoundingClientRect()` at render time, because the
   * ref is NULL during the render that needs it.** The region handles are drawn
   * from the scale, the scale came from `pageRef.current`, and on the first
   * render of the preview that ref has not been attached yet — so the scale was
   * 0, the handles rendered as nothing, and nothing ever re-rendered to fix it.
   * The feature was completely absent and every test passed. Found by driving.
   *
   * ⚠ The selection outline never hit this because it measures in a LAYOUT
   * EFFECT and stores the answer; this is the same fix, for the same reason,
   * moved one step earlier.
   */
  const [hostWidth, setHostWidth] = useState(0);

  /**
   * Page pixels per screen pixel, or 0 while there is nothing laid out.
   *
   * ⚠ ONE source, used by both the render and the pointer handlers. Reading the
   * ref live during a gesture and the state during a render would be two
   * opinions about the scale, and `./output/drag` says why that is the thing
   * that goes wrong.
   */
  const scaleNow = useCallback(
    () => (current && hostWidth ? pageScale(current.widthPx, hostWidth) : 0),
    [current, hostWidth],
  );

  const endRegionDrag = useCallback(
    (commit: boolean) => {
      const d = regionRef.current;
      regionRef.current = null;
      setRegionOffset(null);
      if (!d || !commit || !d.live || !d.next) return;
      const targetId = ensureEditableTemplate();
      updateTemplate(targetId, d.next);
    },
    [ensureEditableTemplate, updateTemplate],
  );

  const endCalloutTipDrag = useCallback(
    (commit: boolean) => {
      const d = calloutTipRef.current;
      calloutTipRef.current = null;
      setCalloutTipOffset(null);
      if (!d || !commit || !d.live || !d.next) return;
      const next = d.next;
      const targetId = ensureEditableTemplate();
      const cur = useOutputStore.getState().templates.find((x) => x.id === targetId) ?? template;
      updateTemplate(targetId, {
        annotations: cur.annotations.map((a) =>
          a.id === d.id && (a.kind === "callout" || a.kind === "arrow" || a.kind === "line")
            ? { ...a, to: next }
            : a,
        ),
      });
    },
    [ensureEditableTemplate, template, updateTemplate],
  );

  const endDrag = useCallback(
    (commit: boolean) => {
      const d = dragRef.current;
      dragRef.current = null;
      setDragOffset(null);
      setSnapGuides([]);
      if (!d || !commit || !d.live || !d.next) return;
      // ⚠ The edit is to the TEMPLATE, not to the page. A page is a rendering.
      const next = d.next;
      const targetId = ensureEditableTemplate();
      const cur = useOutputStore.getState().templates.find((x) => x.id === targetId) ?? template;
      updateTemplate(targetId, {
        annotations: cur.annotations.map((a) => (a.id === d.id ? { ...a, anchor: next } : a)),
      });
    },
    [ensureEditableTemplate, template, updateTemplate],
  );

  /**
   * ⚠⚠ **Escape, which the comment above claimed and nothing implemented.** The
   * selection commit wrote "Escape clears it" and there was no key handler in
   * this component or anywhere above it — a documented behaviour that did not
   * exist, which is worse than an undocumented gap because nobody goes looking
   * for it. Found while wiring the drag, which needs the same key for a
   * different job.
   *
   * ⚠ A live drag takes priority: Escape ABANDONS the gesture and leaves the
   * annotation where it started, rather than clearing the selection out from
   * under a move that is still being committed. Cancelling a drag and losing
   * your selection in one keystroke would mean two undos for one mistake.
   *
   * ⚠⚠ **And with nothing to cancel, Escape CLOSES the preview** — the Esc ladder's rung 1, "a modal
   * dialog closes itself". Until 2026-10-02 the last line here was `setSelected(null)` and nothing
   * else, so a person who opened Print / plot and pressed Escape got nothing: found driving every menu
   * item before 0.6.4. The order is `escLadder.ts`'s `previewEscape`, one level per keystroke.
   */
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const step = previewEscape({
        // The save chooser and any other dialog opened OVER this one answer for themselves —
        // `isTopModalNow`, the one rule every modal's key listener asks.
        otherModal: !isTopModalNow(rootRef.current),
        regionDrag: !!regionRef.current,
        drag: !!dragRef.current,
        selected: selectedRef.current !== null,
      });
      if (step === "defer") return;
      e.stopPropagation();
      if (step === "cancel-region") endRegionDrag(false);
      else if (step === "cancel-drag") endDrag(false);
      else if (step === "deselect") {
        setSelected(null);
        setSelectedIds([]);
      }
      else if (step === "close") close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, endDrag, endRegionDrag, close]);

  useEffect(() => {
    if (!open) return;
    const onEditKey = (e: KeyboardEvent) => {
      if (!isTopModalNow(rootRef.current)) return;
      const target = e.target as HTMLElement | null;
      const editingInput =
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (!editingInput && (e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.key.toLowerCase() === "z" && e.shiftKey) {
          e.preventDefault();
          redoTemplate();
          return;
        }
        if (e.key.toLowerCase() === "z") {
          e.preventDefault();
          undoTemplate();
          return;
        }
        if (e.key.toLowerCase() === "y") {
          e.preventDefault();
          redoTemplate();
          return;
        }
      }
      if (!selectedRef.current || e.ctrlKey || e.metaKey || e.altKey || editingInput) return;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeSelectedAnn();
        return;
      }

      if (
        frame &&
        selectedAnn &&
        (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight")
      ) {
        e.preventDefault();
        const stepPx = (e.shiftKey ? 10 : 2) * frame.mmToPx;
        const dx = e.key === "ArrowLeft" ? -stepPx : e.key === "ArrowRight" ? stepPx : 0;
        const dy = e.key === "ArrowUp" ? -stepPx : e.key === "ArrowDown" ? stepPx : 0;
        if (selectedIds.length > 1) {
          const targetId = ensureEditableTemplate();
          const cur = useOutputStore.getState().templates.find((x) => x.id === targetId) ?? template;
          const idSet = new Set(selectedIds);
          updateTemplate(targetId, {
            annotations: cur.annotations.map((a) => {
              if (!idSet.has(a.id)) return a;
              const moved = moveAnchor(a.anchor, { dx, dy }, frame);
              return moved ? { ...a, anchor: moved.anchor } : a;
            }),
          });
        } else {
          const moved = moveAnchor(selectedAnn.anchor, { dx, dy }, frame);
          if (moved) patchSelectedAnn({ anchor: moved.anchor });
        }
      }
    };
    window.addEventListener("keydown", onEditKey, true);
    return () => window.removeEventListener("keydown", onEditKey, true);
  }, [open, frame, selectedAnn, selectedIds, ensureEditableTemplate, template, updateTemplate, patchSelectedAnn, removeSelectedAnn, undoTemplate, redoTemplate]);

  /**
   * ⚠ Focus in on open, kept in by Tab, back on close — `modalFocus.ts`. Until 2026-10-06 the
   * preview opened with focus left on the grid behind it. A chooser opened OVER it takes Tab
   * (`isTopModal`).
   */
  useModalFocus(rootRef, { open });

  if (!open) return null;

  return (
    <div
      ref={rootRef}
      role="dialog"
      // ⚠ A modal: the shell's Esc ladder and the menu bar's Alt / F10 both defer to `aria-modal`.
      aria-modal="true"
      aria-label="Output preview"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        flexDirection: "column",
      }}
      onClick={close}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          margin: "24px auto",
          width: "min(1180px, 94vw)",
          height: "calc(100vh - 48px)",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 6,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* ---- folder-tab ribbon ---- */}
        {(() => {
          const tabsMeta: readonly [OutputRibbonTab, string, RibbonIconName][] = [
            ["page", tr("Page"), "sheet"],
            ["annotate", tr("Annotate"), "pen"],
            ["layout", tr("Layout"), "organize"],
            ["export", tr("Export"), "export"],
          ];
          return (
            <div data-board-ribbon="true" data-ribbon-open={!ribbonCollapsed ? "true" : "false"}>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  const replaceSel = replaceLogoRef.current;
                  replaceLogoRef.current = false;
                  e.target.value = "";
                  if (f) void handleLogoPicked(f, replaceSel);
                }}
              />
              <input
                ref={importInputRef}
                type="file"
                accept=".amout,.json"
                style={{ display: "none" }}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  const text = await file.text();
                  const res = importTemplateJson(text);
                  if (!res.ok) setExportError(res.error);
                  else setExportError(null);
                }}
              />
              <div data-ribbon-tabs="true">
                <div data-ribbon-strip-item="true">
                  <RibbonIcon name="pdf" />
                  <strong style={{ fontSize: 13, color: "var(--text)" }}>{tr("Output")}</strong>
                  <Select
                    ariaLabel="Output template"
                    value={activeId}
                    onChange={(v) => setActive(v)}
                    options={templates.map((t) => ({ value: t.id, label: t.name }))}
                  />
                </div>
                <div
                  role="tablist"
                  aria-label={tr("Output ribbon")}
                  data-ribbon-tablist="true"
                  onKeyDown={(e) =>
                    onRibbonTabListKeyDown(e, OUTPUT_RIBBON_TABS, outputTab, (next) => {
                      setOutputTab(next);
                      setRibbonCollapsed(false);
                    })
                  }
                >
                  {tabsMeta.map(([id, label, icon]) => {
                    const isOpen = !ribbonCollapsed && outputTab === id;
                    const isRemembered = ribbonCollapsed && outputTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        data-ribbon-tab={id}
                        data-ribbon-remembered={isRemembered ? "true" : undefined}
                        aria-selected={isOpen}
                        onClick={() => {
                          if (isOpen) {
                            setRibbonCollapsed(true);
                          } else {
                            setOutputTab(id);
                            setRibbonCollapsed(false);
                          }
                        }}
                      >
                        <RibbonIcon name={icon} />
                        <span>{label}</span>
                        {isOpen && <span data-ribbon-tab-flag="true" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
                <span style={{ flex: 1 }} />
                <div data-ribbon-strip-item="true">
                  <button
                    type="button"
                    data-ribbon-btn="icon"
                    data-testid="output-undo"
                    disabled={!canUndo}
                    onClick={undoTemplate}
                    aria-label="Undo template edit"
                    title="Undo template edit (Ctrl/Cmd+Z)"
                  >
                    <RibbonIcon name="undo" />
                  </button>
                  <button
                    type="button"
                    data-ribbon-btn="icon"
                    data-testid="output-redo"
                    disabled={!canRedo}
                    onClick={redoTemplate}
                    aria-label="Redo template edit"
                    title="Redo template edit (Ctrl/Cmd+Shift+Z)"
                  >
                    <RibbonIcon name="redo" />
                  </button>
                  {pages.length >= 1 && (
                    <>
                      <span data-ribbon-sep="true" aria-hidden="true" />
                      {pages.length > 1 && (
                        <button
                          type="button"
                          data-ribbon-btn="icon"
                          aria-label="Previous page"
                          disabled={page <= 0}
                          onClick={() => setPage(page - 1)}
                        >
                          <RibbonIcon name="chevronLeft" />
                        </button>
                      )}
                      <span style={{ fontSize: 11, color: "var(--text-dim)", minWidth: 68, textAlign: "center", whiteSpace: "nowrap" }}>
                        {current?.index === 0 ? tr("Index") : `Page ${current?.index ?? 1} of ${current?.total ?? 1}`}
                      </span>
                      {pages.length > 1 && (
                        <>
                          <input
                            type="number"
                            data-output-page-jump
                            aria-label={tr("Jump to page")}
                            min={1}
                            max={pages.length}
                            value={pageJumpDraft ?? String(clampedPage + 1)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setPageJumpDraft(raw);
                              const n = Number(raw);
                              if (Number.isInteger(n) && n >= 1 && n <= pages.length) {
                                setPage(n - 1);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                const n = Number(pageJumpDraft ?? clampedPage + 1);
                                if (Number.isFinite(n)) {
                                  setPage(Math.max(0, Math.min(pages.length - 1, Math.round(n) - 1)));
                                }
                                setPageJumpDraft(null);
                              } else if (e.key === "Escape") {
                                setPageJumpDraft(null);
                              }
                            }}
                            onBlur={() => setPageJumpDraft(null)}
                            style={{
                              width: 44,
                              height: 26,
                              boxSizing: "border-box",
                              padding: "0 4px",
                              fontSize: 11,
                              background: "var(--bg-app)",
                              color: "var(--text)",
                              border: "1px solid var(--border)",
                              borderRadius: 4,
                              textAlign: "center",
                            }}
                          />
                          <button
                            type="button"
                            data-ribbon-btn="icon"
                            aria-label="Next page"
                            disabled={page >= pages.length - 1}
                            onClick={() => setPage(page + 1)}
                          >
                            <RibbonIcon name="chevronRight" />
                          </button>
                        </>
                      )}
                    </>
                  )}
                  <span data-ribbon-sep="true" aria-hidden="true" />
                  <button
                    type="button"
                    data-ribbon-btn=""
                    aria-label={settingsOpen ? "Hide template settings" : "Show template settings"}
                    aria-pressed={settingsOpen}
                    onClick={() => setSettingsOpen((s) => !s)}
                  >
                    <RibbonIcon name="tools" />
                    <span>{tr("Settings")}</span>
                  </button>
                  <button type="button" data-ribbon-btn="icon" aria-label="Close preview" onClick={close}>
                    <RibbonIcon name="clear" size={11} />
                  </button>
                  <button
                    type="button"
                    data-ribbon-collapse
                    aria-expanded={!ribbonCollapsed}
                    title={ribbonCollapsed ? tr("Expand ribbon") : tr("Collapse ribbon")}
                    aria-label={ribbonCollapsed ? tr("Expand ribbon") : tr("Collapse ribbon")}
                    onClick={() => setRibbonCollapsed((v) => !v)}
                  >
                    <RibbonIcon name={ribbonCollapsed ? "chevronDown" : "chevronUp"} size={12} />
                  </button>
                </div>
              </div>

              {!ribbonCollapsed && (
                <div
                  key={outputTab}
                  data-ribbon-tray="true"
                  role="tabpanel"
                  aria-label={tr(
                    outputTab === "page" ? "Page" : outputTab === "annotate" ? "Annotate" : outputTab === "layout" ? "Layout" : "Export",
                  )}
                >
                  {outputTab === "page" && (
                    <>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <span data-output-quick-size>
                            <Select
                              ariaLabel="Quick page size"
                              value={template.page.sizeId}
                              onChange={(sizeId) => {
                                const targetId = ensureEditableTemplate();
                                const cur = useOutputStore.getState().templates.find((x) => x.id === targetId) ?? template;
                                updateTemplate(targetId, {
                                  page: { ...cur.page, sizeId },
                                });
                              }}
                              options={[
                                ...PAGE_SIZES.map((p) => ({ value: p.id, label: p.label })),
                                ...(PAGE_SIZES.some((p) => p.id === template.page.sizeId)
                                  ? []
                                  : [{ value: template.page.sizeId, label: template.page.sizeId.toUpperCase() }]),
                              ]}
                            />
                          </span>
                          <span style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                            {current ? `${Number(current.widthMm.toFixed(1))}×${Number(current.heightMm.toFixed(1))} mm` : ""}
                          </span>
                          <Tooltip content="Toggle page orientation between Landscape and Portrait">
                            <button
                              type="button"
                              data-ribbon-btn=""
                              data-testid="output-toggle-orientation"
                              onClick={() => {
                                const targetId = ensureEditableTemplate();
                                const cur = useOutputStore.getState().templates.find((x) => x.id === targetId) ?? template;
                                updateTemplate(targetId, {
                                  page: {
                                    ...cur.page,
                                    orientation: cur.page.orientation === "landscape" ? "portrait" : "landscape",
                                  },
                                });
                              }}
                            >
                              {template.page.orientation === "landscape" ? tr("Landscape") : tr("Portrait")}
                            </button>
                          </Tooltip>
                          <Tooltip content="Show or hide collapsible page thumbnail sidebar">
                            <button
                              type="button"
                              data-ribbon-btn=""
                              data-output-pages-toggle
                              aria-pressed={thumbsOpen}
                              onClick={() => setThumbsOpen((v) => !v)}
                            >
                              <RibbonIcon name="layers" />
                              <span>{tr("Pages")}</span>
                            </button>
                          </Tooltip>
                        </div>
                        <div data-ribbon-group-label="true">{tr("Size & Orientation")}</div>
                      </div>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <Tooltip content="Switch page to 11×17 ANSI B landscape architectural sheet with submittal title block">
                            <button
                              type="button"
                              data-ribbon-btn=""
                              data-testid="output-preset-11x17"
                              aria-pressed={archTitleBlock && template.page.sizeId === "ansi-b"}
                              onClick={() => {
                                const targetId = ensureEditableTemplate();
                                updateTemplate(targetId, {
                                  page: { ...template.page, sizeId: "ansi-b", orientation: "landscape" },
                                });
                                setArchTitleBlock(true);
                              }}
                            >
                              11×17
                            </button>
                          </Tooltip>
                          <Tooltip content="Switch page to ARCH D landscape architectural sheet with submittal title block">
                            <button
                              type="button"
                              data-ribbon-btn=""
                              data-testid="output-preset-arch-d"
                              aria-pressed={archTitleBlock && template.page.sizeId === "arch-d"}
                              onClick={() => {
                                const targetId = ensureEditableTemplate();
                                updateTemplate(targetId, {
                                  page: { ...template.page, sizeId: "arch-d", orientation: "landscape" },
                                });
                                setArchTitleBlock(true);
                              }}
                            >
                              ARCH D
                            </button>
                          </Tooltip>
                          <Tooltip content="Toggle architectural sheet border & bottom-right submittal title block">
                            <button
                              type="button"
                              data-ribbon-btn=""
                              data-testid="output-arch-titleblock"
                              aria-pressed={archTitleBlock}
                              onClick={() => setArchTitleBlock((v) => !v)}
                            >
                              <RibbonIcon name="sheet" />
                              <span>{tr("Title Block")}</span>
                            </button>
                          </Tooltip>
                        </div>
                        <div data-ribbon-group-label="true">{tr("Architectural Sheets")}</div>
                      </div>
                    </>
                  )}

                  {outputTab === "annotate" && (
                    <>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <Tooltip content="Place a text note onto this sheet (auto-duplicates shipped templates)">
                            <button type="button" data-ribbon-btn="" data-testid="output-add-text" onClick={() => addAnnotation("text")}>
                              <RibbonIcon name="label" />
                              <span>{tr("+ Text")}</span>
                            </button>
                          </Tooltip>
                          <Tooltip content="Place a callout annotation with leader arrow onto this sheet">
                            <button type="button" data-ribbon-btn="" data-testid="output-add-callout" onClick={() => addAnnotation("callout")}>
                              <RibbonIcon name="note" />
                              <span>{tr("+ Callout")}</span>
                            </button>
                          </Tooltip>
                          <button type="button" data-ribbon-btn="" data-testid="output-pin-row-callout" onClick={() => addAnnotation("rowCallout")} title={tr("Pin callout to selected Gantt row")}>
                            <RibbonIcon name="milestone" />
                            <span>{tr("Pin row")}</span>
                          </button>
                        </div>
                        <div data-ribbon-group-label="true">{tr("Text & Callouts")}</div>
                      </div>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <button type="button" data-ribbon-btn="" data-testid="output-add-rect" onClick={() => addAnnotation("rect")} title={tr("Add highlight rectangle")}>
                            <RibbonIcon name="shape" />
                            <span>{tr("+ Rect")}</span>
                          </button>
                          <button type="button" data-ribbon-btn="" data-testid="output-add-arrow" onClick={() => addAnnotation("arrow")} title={tr("Add arrow pointer")}>
                            <RibbonIcon name="connect" />
                            <span>{tr("+ Arrow")}</span>
                          </button>
                          <button type="button" data-ribbon-btn="" data-testid="output-add-qr" onClick={() => addAnnotation("qr")} title={tr("Add live QR code stamp")}>
                            <RibbonIcon name="key" />
                            <span>{tr("+ QR")}</span>
                          </button>
                          <button
                            type="button"
                            data-ribbon-btn=""
                            data-testid="output-add-logo"
                            onClick={() => {
                              replaceLogoRef.current = false;
                              logoInputRef.current?.click();
                            }}
                            title={tr("Add page logo or image stamp")}
                          >
                            <RibbonIcon name="image" />
                            <span>{tr("+ Logo")}</span>
                          </button>
                        </div>
                        <div data-ribbon-group-label="true">{tr("Shapes & Media")}</div>
                      </div>
                    </>
                  )}

                  {outputTab === "layout" && (
                    <>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <Tooltip content="Flip title block between top and bottom of the printed sheet">
                            <button
                              type="button"
                              data-ribbon-btn=""
                              data-testid="output-dock-title"
                              aria-pressed={template.titleBlockPosition === "bottom"}
                              onClick={() => {
                                const targetId = ensureEditableTemplate();
                                updateTemplate(targetId, {
                                  titleBlockPosition: template.titleBlockPosition === "top" ? "bottom" : "top",
                                });
                              }}
                            >
                              {template.titleBlockPosition === "top" ? tr("Title: Top") : tr("Title: Bottom")}
                            </button>
                          </Tooltip>
                          <Tooltip content="Flip legend strip between bottom and top of the printed sheet">
                            <button
                              type="button"
                              data-ribbon-btn=""
                              data-testid="output-dock-legend"
                              aria-pressed={template.legendPosition === "top"}
                              onClick={() => {
                                const targetId = ensureEditableTemplate();
                                updateTemplate(targetId, {
                                  legendPosition: template.legendPosition === "bottom" ? "top" : "bottom",
                                });
                              }}
                            >
                              {template.legendPosition === "bottom" ? tr("Legend: Bottom") : tr("Legend: Top")}
                            </button>
                          </Tooltip>
                          <Tooltip content="Snap annotations to margins, page center, and sibling guides while dragging">
                            <button
                              type="button"
                              data-ribbon-btn=""
                              data-testid="output-snap-toggle"
                              aria-pressed={snapGuidesEnabled}
                              onClick={() => setSnapGuidesEnabled((v) => !v)}
                            >
                              <RibbonIcon name="snap" />
                              <span>{tr("Snap guides")}</span>
                            </button>
                          </Tooltip>
                        </div>
                        <div data-ribbon-group-label="true">{tr("Dock & Guides")}</div>
                      </div>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <button
                            type="button"
                            data-ribbon-btn=""
                            data-testid="output-export-amout"
                            onClick={async () => {
                              setExportError(null);
                              try {
                                const json = exportTemplateJson(template);
                                await saveArtifact({
                                  defaultName: `${stem(template.name)}.amout`,
                                  data: new Blob([json], { type: "application/json" }),
                                  mime: "application/json",
                                  format: { label: "Sequence Output Template", extensions: ["amout", "json"] },
                                  title: "Export output template",
                                });
                              } catch (e) {
                                setExportError(e instanceof Error ? e.message : String(e));
                              }
                            }}
                            title={tr("Export output template (.amout)")}
                          >
                            <RibbonIcon name="upload" size={11} />
                            <span>.amout</span>
                          </button>
                          <button
                            type="button"
                            data-ribbon-btn=""
                            data-testid="output-import-amout"
                            onClick={() => importInputRef.current?.click()}
                            title={tr("Import output template (.amout)")}
                          >
                            <RibbonIcon name="download" size={11} />
                            <span>.amout</span>
                          </button>
                        </div>
                        <div data-ribbon-group-label="true">{tr("Template File")}</div>
                      </div>
                    </>
                  )}

                  {outputTab === "export" && (
                    <>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <Tooltip content={`Every page in one vector PDF — the deliverable${specRef("§12.11")}`}>
                            <button
                              type="button"
                              data-ribbon-btn="primary"
                              onClick={async () => {
                                if (!pages.length) return;
                                setExportError(null);
                                try {
                                  await saveArtifact({
                                    defaultName: `${stem(template.name)}.pdf`,
                                    data: pagesToPdf(pages, { library: faceLibrary() }),
                                    mime: "application/pdf",
                                    format: ARTIFACT_FORMATS.pdf,
                                    title: "Export as PDF",
                                  });
                                } catch (e) {
                                  setExportError(e instanceof Error ? e.message : String(e));
                                }
                              }}
                              disabled={!pages.length}
                            >
                              <RibbonIcon name="pdf" />
                              <span>{tr("Export PDF")}</span>
                            </button>
                          </Tooltip>
                          <Tooltip content="Every page as an editable slide deck">
                            <button
                              type="button"
                              data-ribbon-btn=""
                              onClick={async () => {
                                if (!pages.length) return;
                                setExportError(null);
                                try {
                                  await saveArtifact({
                                    defaultName: `${stem(template.name)}.pptx`,
                                    data: pagesToPptx(pages, { title: template.name }),
                                    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                                    format: ARTIFACT_FORMATS.pptx,
                                    title: "Export as PPTX",
                                  });
                                } catch (e) {
                                  setExportError(e instanceof Error ? e.message : String(e));
                                }
                              }}
                              disabled={!pages.length}
                            >
                              <RibbonIcon name="present" />
                              <span>{tr("Export PPTX")}</span>
                            </button>
                          </Tooltip>
                          <Tooltip content={`This page as a bitmap — the drop-into-a-deck path${specRef("§12.11")}`}>
                            <button
                              type="button"
                              data-ribbon-btn=""
                              onClick={async () => {
                                if (!current) return;
                                setExportError(null);
                                try {
                                  const scale = useSettingsStore.getState().settings.output.rasterScale;
                                  const blob = await pageToPng(current, { scale });
                                  await saveArtifact({
                                    defaultName: `${stem(template.name)}_p${current.index}.png`,
                                    data: blob,
                                    mime: "image/png",
                                    format: ARTIFACT_FORMATS.png,
                                    title: "Export page as PNG",
                                  });
                                } catch (e) {
                                  setExportError(e instanceof Error ? e.message : String(e));
                                }
                              }}
                              disabled={!current}
                            >
                              <RibbonIcon name="image" />
                              <span>{tr("Export PNG")}</span>
                            </button>
                          </Tooltip>
                        </div>
                        <div data-ribbon-group-label="true">{tr("Documents")}</div>
                      </div>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <Tooltip content={`Vector, one file per page${specRef("§12.11")}`}>
                            <button
                              type="button"
                              data-ribbon-btn=""
                              onClick={async () => {
                                if (!current) return;
                                setExportError(null);
                                try {
                                  await saveArtifact({
                                    defaultName: `${stem(template.name)}_p${current.index}.svg`,
                                    data: pageToSvg(current),
                                    mime: "image/svg+xml",
                                    format: ARTIFACT_FORMATS.svg,
                                    title: "Export page as SVG",
                                  });
                                } catch (e) {
                                  setExportError(e instanceof Error ? e.message : String(e));
                                }
                              }}
                              disabled={!current}
                            >
                              <RibbonIcon name="file" />
                              <span>{tr("Export SVG")}</span>
                            </button>
                          </Tooltip>
                          <Tooltip content="Editable SVG with named vector layers for design and layout tools">
                            <button
                              type="button"
                              data-ribbon-btn=""
                              onClick={async () => {
                                if (!current) return;
                                setExportError(null);
                                try {
                                  await saveArtifact({
                                    defaultName: `${stem(template.name)}_p${current.index}_layered.svg`,
                                    data: pageToSvg(current, { layered: true, title: template.name }),
                                    mime: "image/svg+xml",
                                    format: ARTIFACT_FORMATS.svg,
                                    title: "Export layered SVG",
                                  });
                                } catch (e) {
                                  setExportError(e instanceof Error ? e.message : String(e));
                                }
                              }}
                              disabled={!current}
                            >
                              <RibbonIcon name="layers" />
                              <span>{tr("Layered SVG")}</span>
                            </button>
                          </Tooltip>
                          <Tooltip content="Bundle every page as editable layered SVGs in one ZIP archive">
                            <button
                              type="button"
                              data-ribbon-btn=""
                              onClick={async () => {
                                if (!pages.length) return;
                                setExportError(null);
                                try {
                                  const docs = pagesToSvg(pages, { layered: true, title: template.name });
                                  const enc = new TextEncoder();
                                  const fileStem = stem(template.name);
                                  const archive = zipFiles(
                                    docs.map((svg, i) => ({
                                      name: docs.length === 1 ? `${fileStem}.svg` : `${fileStem}-page${i + 1}.svg`,
                                      data: enc.encode(svg),
                                    })),
                                    new Date(),
                                  );
                                  await saveArtifact({
                                    defaultName: `${fileStem}-svg.zip`,
                                    data: archive,
                                    mime: "application/zip",
                                    format: ARTIFACT_FORMATS.zip,
                                    title: "Export layered SVG ZIP",
                                  });
                                } catch (e) {
                                  setExportError(e instanceof Error ? e.message : String(e));
                                }
                              }}
                              disabled={!pages.length}
                            >
                              <RibbonIcon name="archive" />
                              <span>{tr("Layered SVG ZIP")}</span>
                            </button>
                          </Tooltip>
                        </div>
                        <div data-ribbon-group-label="true">{tr("Vector")}</div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {selectedAnn && (
          <div
            data-testid="output-ann-editor"
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 8,
              padding: "6px 10px",
              borderBottom: "1px solid var(--border)",
              background: "var(--bg-app)",
              fontSize: 11,
              flex: "0 0 auto",
            }}
          >
            <span style={{ fontWeight: 600, color: "var(--text)" }}>
              {selectedAnn.kind === "callout"
                ? tr("Callout")
                : selectedAnn.kind === "qr"
                  ? "QR"
                  : selectedAnn.kind === "image"
                    ? tr("Logo")
                    : selectedAnn.kind === "rect" || selectedAnn.kind === "ellipse"
                      ? tr("Shape")
                      : tr("Annotation")}
            </span>
            {selectedAnn.kind === "image" ? (
              <>
                <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  W(mm)
                  <input
                    type="number"
                    min={4}
                    max={250}
                    value={Math.round(selectedAnn.width || 28)}
                    onChange={(e) => patchSelectedAnn({ width: Math.max(4, Number(e.target.value) || 28) })}
                    style={{ width: 52, padding: "2px 4px", fontSize: 11, background: "var(--bg-panel)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4 }}
                  />
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  H(mm)
                  <input
                    type="number"
                    min={4}
                    max={250}
                    value={Math.round(selectedAnn.height || 16)}
                    onChange={(e) => patchSelectedAnn({ height: Math.max(4, Number(e.target.value) || 16) })}
                    style={{ width: 52, padding: "2px 4px", fontSize: 11, background: "var(--bg-panel)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4 }}
                  />
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  {tr("Opacity")}
                  <input
                    type="number"
                    min={0.1}
                    max={1}
                    step={0.1}
                    value={selectedAnn.opacity ?? 1}
                    onChange={(e) => patchSelectedAnn({ opacity: Math.max(0.1, Math.min(1, Number(e.target.value) || 1)) })}
                    style={{ width: 48, padding: "2px 4px", fontSize: 11, background: "var(--bg-panel)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4 }}
                  />
                </label>
                <button
                  type="button"
                  data-testid="output-ann-replace-logo"
                  onClick={() => {
                    replaceLogoRef.current = true;
                    logoInputRef.current?.click();
                  }}
                  style={navStyle}
                >
                  {tr("Replace image")}
                </button>
              </>
            ) : selectedAnn.kind === "qr" ? (
              <>
                <input
                  type="text"
                  aria-label="QR URL"
                  placeholder="https://..."
                  value={selectedAnn.qrUrl ?? ""}
                  onChange={(e) => patchSelectedAnn({ qrUrl: e.target.value })}
                  style={{
                    width: 220,
                    padding: "3px 6px",
                    fontSize: 11,
                    background: "var(--bg-panel)",
                    color: "var(--text)",
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                  }}
                />
                <input
                  ref={annTextInputRef}
                  type="text"
                  aria-label={tr("Annotation text")}
                  placeholder={tr("Caption")}
                  value={selectedAnn.qrLabel ?? ""}
                  onChange={(e) => patchSelectedAnn({ qrLabel: e.target.value })}
                  style={{
                    width: 140,
                    padding: "3px 6px",
                    fontSize: 11,
                    background: "var(--bg-panel)",
                    color: "var(--text)",
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                  }}
                />
              </>
            ) : selectedAnn.kind === "rect" || selectedAnn.kind === "ellipse" ? (
              <>
                <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  W(mm)
                  <input
                    type="number"
                    min={4}
                    max={250}
                    value={Math.round(selectedAnn.width || 40)}
                    onChange={(e) => patchSelectedAnn({ width: Math.max(4, Number(e.target.value) || 40) })}
                    style={{ width: 52, padding: "2px 4px", fontSize: 11, background: "var(--bg-panel)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4 }}
                  />
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  H(mm)
                  <input
                    type="number"
                    min={4}
                    max={250}
                    value={Math.round(selectedAnn.height || 22)}
                    onChange={(e) => patchSelectedAnn({ height: Math.max(4, Number(e.target.value) || 22) })}
                    style={{ width: 52, padding: "2px 4px", fontSize: 11, background: "var(--bg-panel)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4 }}
                  />
                </label>
              </>
            ) : (
              <>
                <input
                  ref={annTextInputRef}
                  type="text"
                  aria-label={tr("Annotation text")}
                  value={selectedAnn.text}
                  onChange={(e) => patchSelectedAnn({ text: e.target.value })}
                  style={{
                    width: 220,
                    padding: "3px 6px",
                    fontSize: 11,
                    background: "var(--bg-panel)",
                    color: "var(--text)",
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                  }}
                />
                <Select
                  ariaLabel={tr("Font size")}
                  value={String(selectedAnn.fontSize)}
                  onChange={(v) => patchSelectedAnn({ fontSize: Number(v) || 9 })}
                  style={{ padding: "3px 6px", fontSize: 11 }}
                  options={[7, 8, 9, 10, 12, 14, 18, 24].map((pt) => ({
                    value: String(pt),
                    label: `${pt}pt`,
                  }))}
                />
                <button
                  type="button"
                  data-testid="output-ann-bold"
                  aria-pressed={Boolean(selectedAnn.bold)}
                  onClick={() => patchSelectedAnn({ bold: !selectedAnn.bold })}
                  style={{
                    ...navStyle,
                    fontWeight: 700,
                    background: selectedAnn.bold ? "var(--accent)" : undefined,
                    color: selectedAnn.bold ? "var(--accent-fg)" : undefined,
                    borderColor: selectedAnn.bold ? "var(--accent)" : undefined,
                  }}
                  title={tr("Bold text")}
                >
                  B
                </button>
              </>
            )}
            {(selectedAnn.kind === "callout" ||
              selectedAnn.kind === "rect" ||
              selectedAnn.kind === "ellipse" ||
              selectedAnn.kind === "arrow" ||
              selectedAnn.kind === "line" ||
              selectedAnn.kind === "note") && (
              <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                {tr("Stroke")}
                <Select
                  ariaLabel={tr("Stroke width")}
                  triggerProps={{ "data-testid": "output-ann-stroke-width" }}
                  value={String(selectedAnn.strokeWidth ?? 1)}
                  onChange={(v) => patchSelectedAnn({ strokeWidth: Number(v) || 1 })}
                  style={{ padding: "2px 4px", fontSize: 11 }}
                  options={[0.5, 1, 1.5, 2, 3].map((sw) => ({
                    value: String(sw),
                    label: `${sw}pt`,
                  }))}
                />
              </label>
            )}
            {(selectedAnn.kind === "callout" ||
              selectedAnn.kind === "rect" ||
              selectedAnn.kind === "ellipse" ||
              selectedAnn.kind === "note") && (
              <div data-testid="output-ann-fill" style={{ display: "flex", alignItems: "center", gap: 3 }}>
                <span>{tr("Fill")}</span>
                <button
                  type="button"
                  onClick={() => patchSelectedAnn({ fill: null })}
                  style={{
                    fontSize: 10,
                    padding: "1px 5px",
                    background: !selectedAnn.fill ? "var(--bg-panel)" : "transparent",
                    color: "var(--text-dim)",
                    border: !selectedAnn.fill ? "1px solid var(--accent)" : "1px solid var(--border)",
                    borderRadius: 3,
                    cursor: "pointer",
                  }}
                >
                  {tr("None")}
                </button>
                {["#fef9c3", "#dcfce7", "#dbeafe", "#fee2e2", "#f3f4f6"].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`${tr("Fill")} ${hex}`}
                    onClick={() => patchSelectedAnn({ fill: hex })}
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: "50%",
                      background: hex,
                      border: (selectedAnn.fill || "").toLowerCase() === hex ? "2px solid var(--text)" : "1px solid var(--border)",
                      cursor: "pointer",
                      padding: 0,
                    }}
                  />
                ))}
              </div>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              {["#1a1c20", "#2e7d32", "#1d4ed8", "#b45309", "#b91c1c"].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`${tr("Color")} ${hex}`}
                  onClick={() =>
                    patchSelectedAnn(
                      selectedAnn.kind === "rect" || selectedAnn.kind === "ellipse" || selectedAnn.kind === "arrow"
                        ? { stroke: hex }
                        : { color: hex },
                    )
                  }
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: "50%",
                    background: hex,
                    border:
                      ((selectedAnn.stroke ?? selectedAnn.color) || "").toLowerCase() === hex
                        ? "2px solid var(--text)"
                        : "1px solid var(--border)",
                    cursor: "pointer",
                    padding: 0,
                  }}
                />
              ))}
              <input
                type="color"
                data-testid="output-ann-color-custom"
                aria-label={tr("Custom color")}
                value={selectedAnn.stroke ?? selectedAnn.color ?? "#1a1c20"}
                onChange={(e) =>
                  patchSelectedAnn(
                    selectedAnn.kind === "rect" || selectedAnn.kind === "ellipse" || selectedAnn.kind === "arrow"
                      ? { stroke: e.target.value }
                      : { color: e.target.value },
                  )
                }
                style={{ width: 20, height: 18, padding: 0, border: "1px solid var(--border)", borderRadius: 3, background: "transparent", cursor: "pointer" }}
              />
            </div>
            <button type="button" data-testid="output-ann-duplicate" onClick={duplicateSelectedAnn} style={navStyle}>
              {tr("Duplicate")}
            </button>
            <button type="button" onClick={removeSelectedAnn} style={navStyle}>
              {tr("Remove")}
            </button>
            {selectedIds.length >= 2 && (
              <div data-testid="output-align-bar" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                <span style={{ color: "var(--text-dim)" }}>| {selectedIds.length}:</span>
                {(
                  [
                    ["left", "L"],
                    ["centerX", "C"],
                    ["right", "R"],
                    ["top", "T"],
                    ["middleY", "M"],
                    ["bottom", "B"],
                  ] as const
                ).map(([op, label]) => (
                  <button
                    key={op}
                    type="button"
                    data-testid={`output-align-${op}`}
                    onClick={() => alignSelectedAnns(op)}
                    style={{ ...navStyle, padding: "1px 6px" }}
                    title={`${tr("Align")} ${op}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
              {tr("Arrow keys nudge 2mm (Shift: 10mm) · Del removes")}
            </span>
          </div>
        )}

        {/* ---- the sheet, beside the thumbnail rail and settings ---- */}
        <div style={{ flex: "1 1 auto", minHeight: 0, display: "flex" }}>
        {thumbsOpen && pages.length > 0 && (
          <aside
            data-output-thumb-rail
            aria-label={tr("Page thumbnails")}
            style={{
              width: 152,
              flex: "0 0 auto",
              borderRight: "1px solid var(--border)",
              background: "var(--bg-panel)",
              overflowY: "auto",
              padding: 8,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div style={{ fontSize: 10, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              {tr("Pages")} ({pages.length})
            </div>
            {pages.map((p, i) => {
              const active = i === clampedPage;
              const svgThumb = thumbSvgs.get(i);
              return (
                <button
                  key={`${p.index}-${i}`}
                  type="button"
                  data-output-thumb-page={i}
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    setPageJumpDraft(null);
                    setPage(i);
                  }}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    padding: 4,
                    borderRadius: 4,
                    background: active ? "color-mix(in srgb, var(--accent) 14%, var(--bg-app))" : "var(--bg-app)",
                    border: active ? "2px solid var(--accent)" : "1px solid var(--border)",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <div
                    style={{
                      width: "100%",
                      aspectRatio: `${p.widthMm} / ${p.heightMm}`,
                      background: "#ffffff",
                      borderRadius: 2,
                      overflow: "hidden",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      pointerEvents: "none",
                    }}
                  >
                    {svgThumb ? (
                      <div
                        style={{ width: "100%", height: "100%" }}
                        dangerouslySetInnerHTML={{ __html: svgThumb }}
                      />
                    ) : (
                      <span style={{ fontSize: 10, color: "#64748b" }}>
                        {p.index === 0 ? tr("Index") : `P${p.index}`}
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: 10,
                      fontWeight: active ? 600 : 500,
                      color: active ? "var(--accent)" : "var(--text)",
                    }}
                  >
                    <span>{p.index === 0 ? tr("Index") : `${tr("Page")} ${p.index}`}</span>
                    <span style={{ color: "var(--text-dim)" }}>#{i + 1}</span>
                  </div>
                </button>
              );
            })}
          </aside>
        )}
        <div
          style={{
            flex: "1 1 auto",
            minWidth: 0,
            minHeight: 0,
            overflow: "auto",
            background: "var(--bg-app)",
            display: "flex",
            justifyContent: "center",
            padding: 20,
          }}
        >
          {!derived && (
            <p style={{ color: "var(--text-dim)", fontSize: 12 }}>
              This sheet has no schedule enabled, so there is nothing to plot.
            </p>
          )}
          {derived && current && (
            /**
             * ⚠⚠ **The overlay and the page share ONE positioned box.** The
             * outline was first rendered as a SIBLING of the page div, with the
             * page div positioned — so its containing block was the outer
             * column and the coordinates were measured against something else.
             * It drew 40px right and 109px low, the exact offset between the
             * two, with the SIZE correct throughout. A green suite and a
             * correct-looking box in the wrong place.
             *
             * ⚠ `pageRef` is on the WRAPPER, so the `[data-from]` query and the
             * origin `getBoundingClientRect` are the same element by
             * construction. Two elements is how they came apart.
             */
            <div ref={pageRef} style={{ position: "relative", width: "100%", maxWidth: 1040, alignSelf: "flex-start" }}>
            <div
              data-testid="output-page"
              /**
               * §12.11's layout designer — selection.
               *
               * ⚠ `closest('[data-from]')` rather than reading the target: a
               * click lands on the `<text>` or the `<rect>` an annotation drew,
               * and the id is on that element — but a future grouped element
               * would put it on a parent, and `closest` reads both.
               *
               * ⚠ Clicking anywhere with no source DESELECTS. A selection you
               * cannot get out of by clicking the page is one people click the
               * close button to escape.
               */
              onPointerDown={(e) => {
                const el = (e.target as Element).closest?.("[data-from]");
                const id = el?.getAttribute("data-from") ?? null;
                setSelected(id);
                if (id && e.shiftKey) {
                  setSelectedIds((prev) =>
                    prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                  );
                } else {
                  setSelectedIds(id ? [id] : []);
                }
                setDragOffset(null);
                setSnapGuides([]);
                /**
                 * §12.11's drag begins on the same press that selects.
                 *
                 * ⚠ Armed, not started — `live` stays false until the pointer
                 * has travelled `DRAG_THRESHOLD`. Without that every click is a
                 * zero-distance drag that writes the anchor back, so merely
                 * selecting an annotation would rewrite the template.
                 */
                const ann = id ? template.annotations.find((a) => a.id === id) : undefined;
                dragRef.current = ann
                  ? { id: ann.id, anchor: ann.anchor, startX: e.clientX, startY: e.clientY, live: false, next: null }
                  : null;
                // ⚠ Capture, or the gesture dies the moment the pointer leaves
                // the page — which is exactly what dragging to the edge does.
                if (ann) e.currentTarget.setPointerCapture?.(e.pointerId);
              }}
              onDoubleClick={(e) => {
                const el = (e.target as Element).closest?.("[data-from]");
                const id = el?.getAttribute("data-from") ?? null;
                if (id) {
                  setSelected(id);
                  setTimeout(() => annTextInputRef.current?.focus(), 0);
                }
              }}
              onPointerMove={(e) => {
                const d = dragRef.current;
                const host = pageRef.current;
                if (!d || !host || !frame || !current) return;
                const sdx = e.clientX - d.startX;
                const sdy = e.clientY - d.startY;
                if (!d.live && Math.hypot(sdx, sdy) < DRAG_THRESHOLD) return;
                d.live = true;
                /**
                 * ⚠⚠ Screen pixels → page pixels. The page is laid out at
                 * `width:100%` and scales with the window, so the pointer's
                 * travel and the anchor's units are different spaces. This is
                 * the only place a zoom factor is allowed to exist — see
                 * `./output/drag`.
                 */
                const scale = scaleNow();
                if (!scale) return;
                const move = moveAnchor(d.anchor, { dx: sdx * scale, dy: sdy * scale }, frame);
                if (!move) return;
                let finalAnchor = move.anchor;
                let extraDx = 0;
                let extraDy = 0;
                if (snapGuidesEnabled && finalAnchor.kind === "page") {
                  const siblings = template.annotations
                    .filter((a) => a.id !== d.id && a.anchor.kind === "page")
                    .map((a) => a.anchor as Extract<Anchor, { kind: "page" }>);
                  const snapped = snapAnnotationPosition(finalAnchor.x, finalAnchor.y, siblings);
                  extraDx = (snapped.x - finalAnchor.x) * frame.contentWidth;
                  extraDy = (snapped.y - finalAnchor.y) * frame.contentHeight;
                  finalAnchor = { ...finalAnchor, x: snapped.x, y: snapped.y };
                  setSnapGuides(snapped.guides);
                } else {
                  setSnapGuides([]);
                }
                d.next = finalAnchor;
                // Back to screen pixels for the overlay, from the CLAMPED (+ snapped) move.
                setDragOffset({ dx: (move.moved.dx + extraDx) / scale, dy: (move.moved.dy + extraDy) / scale });
              }}
              onPointerUp={() => endDrag(true)}
              /**
               * ⚠ A cancelled pointer is not a drop. The OS takes the pointer
               * away for reasons the user did not choose — a touch becoming a
               * scroll, a window losing focus — and committing there would move
               * an annotation nobody asked to move.
               */
              onPointerCancel={() => endDrag(false)}
              style={{
                // The page draws at its true aspect ratio; the browser scales it.
                // Nothing about the plot changes with the zoom — that is the
                // point of a physical page size.
                width: "100%",
                boxShadow: "0 2px 18px rgba(0,0,0,0.45)",
                background: "#fff",
              }}
              dangerouslySetInnerHTML={{
                // The SVG is produced by our own emitter from our own display
                // list — there is no third-party markup in it, and every string
                // that reaches it went through `escapeXml`.
                __html: pageToSvg(current).replace(
                  /^<svg /,
                  `<svg style="width:100%;height:auto;display:block" `,
                ),
              }}
            />
            {selectionBox && (
            <div
              data-testid="output-selection"
              data-drag-dx={dragOffset ? String(Math.round(dragOffset.dx)) : undefined}
              data-drag-dy={dragOffset ? String(Math.round(dragOffset.dy)) : undefined}
              style={{
                position: "absolute",
                left: selectionBox.x + (dragOffset?.dx ?? 0),
                top: selectionBox.y + (dragOffset?.dy ?? 0),
                width: selectionBox.w,
                height: selectionBox.h,
                border: `1px ${dragOffset ? "dashed" : "solid"} var(--accent)`,
                boxShadow: "0 0 0 1px rgba(0,0,0,0.35)",
                pointerEvents: "none",
              }}
            />
          )}
          {snapGuides.length > 0 && (
            <svg
              data-testid="output-snap-guides"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
            >
              {snapGuides.map((g, idx) =>
                g.axis === "x" ? (
                  <line
                    key={`gx-${idx}`}
                    x1={g.value * 100}
                    y1={0}
                    x2={g.value * 100}
                    y2={100}
                    stroke="var(--accent)"
                    strokeWidth={0.35}
                    strokeDasharray="1.5 1.5"
                  />
                ) : (
                  <line
                    key={`gy-${idx}`}
                    x1={0}
                    y1={g.value * 100}
                    x2={100}
                    y2={g.value * 100}
                    stroke="var(--accent)"
                    strokeWidth={0.35}
                    strokeDasharray="1.5 1.5"
                  />
                ),
              )}
            </svg>
          )}
          {(() => {
            const scale = scaleNow();
            const ann = selected ? template.annotations.find((a) => a.id === selected) : undefined;
            if (!scale || !frame || !ann || (ann.kind !== "callout" && ann.kind !== "arrow" && ann.kind !== "line") || !ann.to) return null;
            const tip = resolveAnchor(ann.to, frame);
            if (!tip) return null;
            const tx = tip.x / scale + (calloutTipOffset?.dx ?? 0);
            const ty = tip.y / scale + (calloutTipOffset?.dy ?? 0);
            return (
              <div
                data-testid="output-callout-tip"
                role="slider"
                aria-label="Drag callout arrow tip"
                aria-valuenow={Math.round(tip.x)}
                title="Drag callout arrow tip"
                data-drag-dx={calloutTipOffset ? String(Math.round(calloutTipOffset.dx)) : undefined}
                data-drag-dy={calloutTipOffset ? String(Math.round(calloutTipOffset.dy)) : undefined}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  calloutTipRef.current = {
                    id: ann.id,
                    to: ann.to!,
                    startX: e.clientX,
                    startY: e.clientY,
                    live: false,
                    next: null,
                  };
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                }}
                onPointerMove={(e) => {
                  const d = calloutTipRef.current;
                  if (!d || !frame) return;
                  const sdx = e.clientX - d.startX;
                  const sdy = e.clientY - d.startY;
                  if (!d.live && Math.hypot(sdx, sdy) < DRAG_THRESHOLD) return;
                  d.live = true;
                  const sc = scaleNow();
                  if (!sc) return;
                  const move = moveAnchor(d.to, { dx: sdx * sc, dy: sdy * sc }, frame);
                  if (!move) return;
                  d.next = move.anchor;
                  setCalloutTipOffset({ dx: move.moved.dx / sc, dy: move.moved.dy / sc });
                }}
                onPointerUp={() => endCalloutTipDrag(true)}
                onPointerCancel={() => endCalloutTipDrag(false)}
                style={{
                  position: "absolute",
                  left: tx - 6,
                  top: ty - 6,
                  width: 12,
                  height: 12,
                  borderRadius: "50%",
                  background: "var(--accent)",
                  border: "1.5px solid #fff",
                  boxShadow: "0 1px 4px rgba(0,0,0,0.45)",
                  cursor: "grab",
                  touchAction: "none",
                }}
              />
            );
          })()}
          {/*
            §12.11's REGION BOUNDARIES — the split, and each band's edge.

            ⚠⚠ **DOM overlays, never display-list ops**, on `./selection`'s
            reasoning: `output/`'s whole property is that the preview and the
            PDF consume the same list, so a grab handle that could reach the
            list is one that could reach a client's PDF.

            ⚠ Positioned by dividing PAGE pixels by the scale — the handles are
            computed in page space by `./output/regions`, which has no zoom
            factor in it, and the single conversion happens here.

            ⚠ They sit ON TOP of the sheet and DO take pointer events, which is
            what makes them grabbable — so each strip is only ~1.4mm wide and
            stops its own events, or a press on a boundary would also deselect
            whatever was selected.
          */}
          {(() => {
            const scale = scaleNow();
            if (!scale) return null;
            return regionHandles(frame, template).map((h) => {
              const dragging = regionOffset?.id === h.id;
              const off = dragging ? regionOffset : null;
              return (
                <div
                  key={h.id}
                  data-testid={`output-region-${h.id}`}
                  // ⚠ A name on a role-less div is not exposed (axe: serious, 2026-10-06). A
                  // pointer handle; the template's own settings set the same split by keyboard.
                  role="separator"
                  aria-orientation={h.axis === "v" ? "vertical" : "horizontal"}
                  aria-label={h.label}
                  title={h.label}
                  data-drag-dx={off ? String(Math.round(off.dx / scale)) : undefined}
                  data-drag-dy={off ? String(Math.round(off.dy / scale)) : undefined}
                  onPointerDown={(e) => {
                    // ⚠ Or the press also lands on the page and clears the
                    // selection underneath a gesture that is not about it.
                    e.stopPropagation();
                    regionRef.current = { id: h.id, startX: e.clientX, startY: e.clientY, live: false, next: null };
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    const d = regionRef.current;
                    if (!d) return;
                    const sdx = e.clientX - d.startX;
                    const sdy = e.clientY - d.startY;
                    if (!d.live && Math.hypot(sdx, sdy) < DRAG_THRESHOLD) return;
                    d.live = true;
                    const sc = scaleNow();
                    if (!sc) return;
                    const move = moveRegion(h.id, { dx: sdx * sc, dy: sdy * sc }, frame, template);
                    if (!move) return;
                    d.next = move.patch;
                    // ⚠ The CLAMPED move, so the line under the pointer is the
                    // value about to be written and cannot snap back.
                    setRegionOffset({ id: h.id, dx: move.moved.dx, dy: move.moved.dy });
                  }}
                  onPointerUp={() => endRegionDrag(true)}
                  onPointerCancel={() => endRegionDrag(false)}
                  style={{
                    position: "absolute",
                    left: (h.x + (off?.dx ?? 0)) / scale,
                    top: (h.y + (off?.dy ?? 0)) / scale,
                    width: h.w / scale,
                    height: h.h / scale,
                    cursor: h.axis === "v" ? "col-resize" : "row-resize",
                    // ⚠ Invisible until it matters. A preview crossed by three
                    // permanent rules is a preview that no longer shows what
                    // plots, which is the ONE thing §12.11 asks of it.
                    background: dragging ? "var(--accent)" : "transparent",
                    opacity: dragging ? 0.5 : 1,
                    touchAction: "none",
                  }}
                />
              );
            });
          })()}
          </div>
          )}
        </div>
        {/*
          §12.11's page scope needs the PROGRAMME's sheet count, which is not
          `pages.length`.

          ⚠⚠ **§12.6's index sheet is a page in this array and is not a sheet.**
          It is prepended with `index: 0` while the programme's own sheets stay
          1..n, so on a two-tile plot with an index `pages.length` is 3 and the
          highest number an annotation can name is 2. Passing the array length
          would have told an author that page 3 exists — a correct number in the
          wrong space, which is invisible to a test that only checks a count.
          Found by driving, not by the suite.

          ⚠ `pages[0].total` is right with or without an index sheet: the index
          carries the programme's count deliberately (`indexSheet.ts`), and a
          programme page carries its own `PageLayout.total`.
        */}
        {settingsOpen && <OutputSettings pageTotal={pages[0]?.total ?? 0} />}
        </div>

        {/* ---- the honest footer: what this template dropped ---- */}
        <div
          style={{
            flex: "0 0 auto",
            padding: "5px 10px",
            borderTop: "1px solid var(--border)",
            fontSize: 11,
            color: "var(--text-dim)",
            display: "flex",
            gap: 14,
          }}
        >
          <span>
            {result?.rowCount ?? 0} {result?.rowCount === 1 ? "row" : "rows"} plotted
          </span>
          {exportError && <span style={{ color: "var(--danger, #c0392b)" }}>Export failed: {exportError}</span>}
          {/* Invariant 8 — no silent truncation. A filtered plot that looked
              like the whole programme is how a client sees a tidy schedule. */}
          {(result?.rowsFiltered ?? 0) > 0 && (
            <span style={{ color: "var(--warning, #8f5b00)" }}>
              {result!.rowsFiltered} row(s) removed by this template's filter
              {template.search ? ` "${template.search}"` : ""}
            </span>
          )}
          {/* ⛔ WEB_PARITY.md #13 — a substituted typeface is said, as a filtered row is. */}
          {fontNote && <span style={{ color: "var(--warning, #8f5b00)" }}>{fontNote}</span>}
          {template.page.collapseToLevel !== null && (
            <span>collapsed to level {template.page.collapseToLevel}</span>
          )}
        </div>
      </div>
    </div>
  );
}

const navStyle: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 11,
  padding: "3px 8px",
};
