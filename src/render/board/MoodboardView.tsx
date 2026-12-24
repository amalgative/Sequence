/**
 * Visual Mood Board / Design Board canvas mode for `BoardView`.
 *
 * Supports freeform placement and resizing of visual cards (images, PDFs rendered
 * to thumbnails + attached, CAD/BIM drawings, spreadsheets, docs, and notes),
 * titled section frames, color palette swatches, grid snapping, zoom/pan, and
 * native OS or in-app File Explorer drag-and-drop.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from "react";
import type { BoardMode } from "../../model/view";
import {
  applyMoodboardDragStep,
  defaultMoodboardLayout,
  fileExtensionBadge,
  filterVisibleMoodboardCards,
  findCardsInMarquee,
  isDrawingFileName,
  isPdfFileName,
  isPreviewableImageName,
  listMoodboardCompareTargets,
  matchesMoodboardCardFilter,
  matchesMoodboardMetaFilter,
  MOODBOARD_QUICK_FILTERS,
  parseClientHandoutFeedback,
  MOODBOARD_APPROVALS,
  MOODBOARD_BACKGROUNDS,
  MOODBOARD_CONNECTOR_ARROWS,
  MOODBOARD_CONNECTOR_STYLES,
  MOODBOARD_FONT_FAMILIES,
  MOODBOARD_FRAMES,
  MOODBOARD_SHAPE_KINDS,
  MOODBOARD_STROKE_MODES,
  nextMoodboardTopZ,
  nudgeMoodboardSelection,
  snapMoodboardCoord,
  type MoodboardAlignEdge,
  type MoodboardApproval,
  type MoodboardBackground,
  type MoodboardCardLayout,
  type MoodboardConnectorArrow,
  type MoodboardConnectorStyle,
  type MoodboardDragOp,
  type MoodboardFrameStyle,
  type MoodboardLayout,
  type MoodboardQuickFilter,
  type MoodboardShapeKind,
  type MoodboardSnapGuide,
  type MoodboardStrokeMode,
} from "../../model/moodboard";
import {
  formatPaletteSpecMarkdown,
  parseMoodboardPalette,
  serializeMoodboardPalette,
} from "../../model/moodboardPalette";
import { buildCompanionDeepLinkFromFrame, companionAppFor, parseDrawingRevisionBadge } from "../../model/suiteInterop";
import { formatAttachmentBytes } from "../../model/attachment";
import { useSheetStore } from "../../store/sheetStore";
import { useCommentsStore } from "../../state/commentsStore";
import { useCollabStore } from "../../state/collabStore";
import { useNoticeStore } from "../../state/noticeStore";
import { useRowCommentsDialogStore } from "../../state/rowCommentsDialogStore";
import { consumeDraggedExplorerFile, EXPLORER_DRAG_MIME, saveAttachedFile } from "../../state/fileExplorerStore";
import { conductor } from "../../conductor/actions";
import { pdfPages } from "../../conductor/milestoneMap";
import { ContextMenu, type ContextMenuItem } from "../../common/ContextMenu";
import { Dialog, DialogField } from "../../common/Dialog";
import { ImageLightbox } from "../../common/ImageLightbox";
import { Select } from "../../common/Select";
import { openPanel, showGrid } from "../../model/viewSurfaces";
import { isDeleteItemKey, isEditableKeyTarget } from "../deleteSelectedItem";
import { isDesktopSurface } from "../../state/surface";
import { tallyCompareVotes, usePresentationDeckStore } from "../../state/presentationDeckStore";
import { useStudioModeStore } from "../../state/studioModeStore";
import { useT } from "../../i18n";
import { useMaterialLibraryStore } from "../../state/materialLibraryStore";
import { parseMaterialLibraryImport, serializeMaterialLibrary } from "../../model/materialLibrary";
import { newId } from "../../model/ids";
import { extractPaletteFromImageUrl } from "./paletteExtract";
import { looksLikeRichNote, parseRichNoteBlocks, toggleRichNoteChecklistLine } from "./richNote";
import {
  computeMinimapBounds,
  minimapClientToWorld,
  minimapDragDeltaToScroll,
  worldCenterToScroll,
  type MinimapBounds,
  type MinimapRect,
} from "../../model/minimapGeometry";
import { nextZoomFromWheel, shouldCanvasWheelZoom, wheelZoomDeltaPx } from "../zoomWheel";
import { RibbonIcon, onRibbonTabListKeyDown, type RibbonIconName } from "../RibbonIcon";

const MOODBOARD_MINIMAP_STORAGE_KEY = "sequence.moodboard.minimap";

function readMoodboardMinimapPref(): boolean {
  try {
    const raw = localStorage.getItem(MOODBOARD_MINIMAP_STORAGE_KEY);
    return raw !== "0";
  } catch {
    return true;
  }
}

type DesignBoardRibbonTab = "canvas" | "create" | "review" | "export";
const DESIGN_BOARD_RIBBON_TABS: readonly DesignBoardRibbonTab[] = ["canvas", "create", "review", "export"];

const SWATCH_PRESETS = ["#2E7D32", "#0EA5E9", "#C79B6B", "#64748B", "#D97706", "#DC2626", "#7C3AED", "#1E293B"];

const CARD_TINTS: { label: string; value: string | null }[] = [
  { label: "Default", value: null },
  { label: "Warm Cream", value: "#f7f3eb" },
  { label: "Cool Mist", value: "#eef3f8" },
  { label: "Sage Tint", value: "#edf5ef" },
  { label: "Soft Amber", value: "#fdf6e7" },
  { label: "Blueprint Navy", value: "#0f2942" },
];

function sampleColorFromImageClick(
  img: HTMLImageElement,
  clientX: number,
  clientY: number,
): string {
  const toHex = (n: number) => n.toString(16).padStart(2, "0");
  try {
    const rect = img.getBoundingClientRect();
    const w = img.naturalWidth || Math.max(1, Math.round(rect.width));
    const h = img.naturalHeight || Math.max(1, Math.round(rect.height));
    const relX = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
    const relY = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
    const sx = Math.max(0, Math.min(w - 1, Math.round(relX * (w - 1))));
    const sy = Math.max(0, Math.min(h - 1, Math.round(relY * (h - 1))));
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "#2e7d32";
    ctx.drawImage(img, sx, sy, 1, 1, 0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    return `#${toHex(data[0] ?? 46)}${toHex(data[1] ?? 125)}${toHex(data[2] ?? 50)}`;
  } catch {
    return "#2e7d32";
  }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result ?? ""));
    fr.onerror = () => reject(fr.error ?? new Error("The file could not be read."));
    fr.readAsDataURL(file);
  });
}

function canvasBackgroundStyle(bg: MoodboardBackground, zoom: number): React.CSSProperties {
  const step = 20 * zoom;
  if (bg === "dots") {
    return {
      backgroundColor: "var(--bg-app)",
      backgroundImage: "radial-gradient(color-mix(in srgb, var(--text-dim) 28%, transparent) 1.2px, transparent 1.2px)",
      backgroundSize: `${step}px ${step}px`,
    };
  }
  if (bg === "grid") {
    return {
      backgroundColor: "var(--bg-app)",
      backgroundImage:
        "linear-gradient(to right, color-mix(in srgb, var(--border) 55%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in srgb, var(--border) 55%, transparent) 1px, transparent 1px)",
      backgroundSize: `${step * 2}px ${step * 2}px`,
    };
  }
  if (bg === "cork") {
    return {
      backgroundColor: "color-mix(in srgb, #b88b58 20%, var(--bg-app))",
      backgroundImage: "radial-gradient(color-mix(in srgb, #8f6336 18%, transparent) 1px, transparent 1px)",
      backgroundSize: `${Math.max(10, Math.round(14 * zoom))}px ${Math.max(10, Math.round(14 * zoom))}px`,
    };
  }
  if (bg === "paper") {
    return {
      backgroundColor: "#f7f4ee",
      backgroundImage: "radial-gradient(color-mix(in srgb, #7c6750 12%, transparent) 1px, transparent 1px)",
      backgroundSize: `${Math.max(12, Math.round(20 * zoom))}px ${Math.max(12, Math.round(20 * zoom))}px`,
    };
  }
  if (bg === "linen") {
    return {
      backgroundColor: "#f3efe7",
      backgroundImage:
        "repeating-linear-gradient(90deg, color-mix(in srgb, #7c6750 7%, transparent) 0 1px, transparent 1px 14px), repeating-linear-gradient(0deg, color-mix(in srgb, #7c6750 6%, transparent) 0 1px, transparent 1px 14px)",
    };
  }
  return { backgroundColor: "var(--bg-app)" };
}

export function MoodboardView({
  mode,
  onChangeMode,
}: {
  mode: BoardMode;
  onChangeMode: (next: BoardMode) => void;
}) {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const selection = useSheetStore((s) => s.selection);
  const select = useSheetStore((s) => s.select);
  const setCell = useSheetStore((s) => s.setCell);
  const canUndo = useSheetStore((s) => s.past.length > 0);
  const canRedo = useSheetStore((s) => s.future.length > 0);
  const comments = useCommentsStore((s) => s.comments);

  const [dragPreview, setDragPreview] = useState<MoodboardLayout | null>(null);
  const dragPreviewRef = useRef<{ layout: MoodboardLayout; changed: boolean } | null>(null);
  const nudgeBurstRef = useRef<{ layout: MoodboardLayout; timer: ReturnType<typeof setTimeout> | null } | null>(null);
  const flushNudgeBurst = useCallback(() => {
    const burst = nudgeBurstRef.current;
    if (!burst) return;
    if (burst.timer) clearTimeout(burst.timer);
    nudgeBurstRef.current = null;
    dragPreviewRef.current = null;
    setDragPreview(null);
    useSheetStore.getState().setMoodboardLayout(() => burst.layout);
  }, []);
  const discardNudgeBurst = useCallback(() => {
    const burst = nudgeBurstRef.current;
    if (!burst) return false;
    if (burst.timer) clearTimeout(burst.timer);
    nudgeBurstRef.current = null;
    dragPreviewRef.current = null;
    setDragPreview(null);
    return true;
  }, []);
  useEffect(() => {
    const onBlur = () => flushNudgeBurst();
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("blur", onBlur);
      flushNudgeBurst();
    };
  }, [flushNudgeBurst]);
  const [swatchHexDrafts, setSwatchHexDrafts] = useState<Record<string, string>>({});
  const cancellingEditRef = useRef(false);

  const layout = dragPreview ?? (sheet.moodboard ?? defaultMoodboardLayout());
  const isLightBackdrop = layout.background === "paper" || layout.background === "linen" || layout.background === "cork";
  const titleCol = sheet.columns[0];
  const notesCol = sheet.columns.find((c) => c !== titleCol && c.type === "text");
  const categoryCol = sheet.columns.find((c) => c !== titleCol && c.type === "dropdown");

  const [zoom, setZoom] = useState(1);
  const [panToolActive, setPanToolActive] = useState(false);
  const [spacePanHeld, setSpacePanHeld] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [showMinimap, setShowMinimapState] = useState<boolean>(readMoodboardMinimapPref);
  const setShowMinimap = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setShowMinimapState((prev) => {
      const val = typeof next === "function" ? next(prev) : next;
      try {
        localStorage.setItem(MOODBOARD_MINIMAP_STORAGE_KEY, val ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return val;
    });
  }, []);
  const pan = { x: 0, y: 0 };
  const [isDragOver, setIsDragOver] = useState(false);
  const [dropTargetRowId, setDropTargetRowId] = useState<string | null>(null);
  const [previewMedia, setPreviewMedia] = useState<{ title: string; src: string; rowId?: string } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [connectMode, setConnectMode] = useState(false);
  const [connectFromRowId, setConnectFromRowId] = useState<string | null>(null);
  const [editingConnectorId, setEditingConnectorId] = useState<string | null>(null);
  const [drawMode, setDrawMode] = useState<"off" | MoodboardStrokeMode>("off");
  const [drawColor, setDrawColor] = useState("#1f2937");
  const [strokeDraft, setStrokeDraft] = useState<{ mode: MoodboardStrokeMode; color: string; points: [number, number][] } | null>(null);
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const peers = useCollabStore((s) => s.peers);
  const [snapGuides, setSnapGuides] = useState<MoodboardSnapGuide[]>([]);
  const [editingTitleRowId, setEditingTitleRowId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [editingCaptionRowId, setEditingCaptionRowId] = useState<string | null>(null);
  const [captionDraft, setCaptionDraft] = useState("");
  const [editingFrameId, setEditingFrameId] = useState<string | null>(null);
  const [frameTitleDraft, setFrameTitleDraft] = useState("");
  const [editingSwatchId, setEditingSwatchId] = useState<string | null>(null);
  const [swatchLabelDraft, setSwatchLabelDraft] = useState("");
  const [editingSwatchSpecId, setEditingSwatchSpecId] = useState<string | null>(null);
  const [swatchSpecDraft, setSwatchSpecDraft] = useState("");
  const [editingCardKeyRowId, setEditingCardKeyRowId] = useState<string | null>(null);
  const [cardKeyDraft, setCardKeyDraft] = useState("");
  const [editingSwatchKeyId, setEditingSwatchKeyId] = useState<string | null>(null);
  const [swatchKeyDraft, setSwatchKeyDraft] = useState("");
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [editingPinId, setEditingPinId] = useState<string | null>(null);
  const [pinCodeDraft, setPinCodeDraft] = useState("");
  const [pinLabelDraft, setPinLabelDraft] = useState("");
  const [editingShapeId, setEditingShapeId] = useState<string | null>(null);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [selectedSwatchId, setSelectedSwatchId] = useState<string | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [materialSearch, setMaterialSearch] = useState("");
  const [newMatName, setNewMatName] = useState("");
  const [newMatHex, setNewMatHex] = useState("#8c6d46");
  const [newMatSpecKey, setNewMatSpecKey] = useState("");
  const [newMatSpec, setNewMatSpec] = useState("");
  const [newMatSupplier, setNewMatSupplier] = useState("");
  const [newMatCost, setNewMatCost] = useState("");
  const [newMatLead, setNewMatLead] = useState("");
  const [feedbackSummary, setFeedbackSummary] = useState<{
    updated: number;
    commented: number;
    pinsAdded: number;
    votesRecorded: number;
    reviewer: string;
  } | null>(null);
  const [editingSwatchMetaId, setEditingSwatchMetaId] = useState<string | null>(null);
  const [swMetaSupplier, setSwMetaSupplier] = useState("");
  const [swMetaCost, setSwMetaCost] = useState("");
  const [swMetaUnit, setSwMetaUnit] = useState("");
  const [swMetaLead, setSwMetaLead] = useState("");
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [boardTab, setBoardTab] = useState<DesignBoardRibbonTab>("canvas");
  const [ribbonCollapsed, setRibbonCollapsed] = useState(false);
  const [revNameDraft, setRevNameDraft] = useState("");
  const [revNoteDraft, setRevNoteDraft] = useState("");
  const materialImportRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const [reframingRowId, setReframingRowId] = useState<string | null>(null);
  const [reframeDraft, setReframeDraft] = useState<{ cropZoom: number; cropX: number; cropY: number; rotation: number } | null>(null);
  const reframeDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const touchMode = useStudioModeStore((s) => s.touchMode);
  const toggleTouchMode = useStudioModeStore((s) => s.toggleTouchMode);
  const libraryEntries = useMaterialLibraryStore((s) => s.entries);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareLeftKey, setCompareLeftKey] = useState("");
  const [compareRightKey, setCompareRightKey] = useState("");
  const [boardSearch, setBoardSearch] = useState("");
  const [boardFilter, setBoardFilter] = useState<MoodboardQuickFilter>("all");
  const [presenting, setPresenting] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const compactToolbar = useStudioModeStore((s) => s.compactToolbar);
  const toggleCompactToolbar = useStudioModeStore((s) => s.toggleCompactToolbar);
  const deckActive = usePresentationDeckStore((s) => s.active);
  const compareVotes = usePresentationDeckStore((s) => s.compareVotes);
  const castCompareVote = usePresentationDeckStore((s) => s.castCompareVote);
  const clearCompareVotes = usePresentationDeckStore((s) => s.clearCompareVotes);
  const collabStatus = useCollabStore((s) => s.status);
  const presentationRoleRefused = useCollabStore((s) => s.presentationRoleRefused);
  const clearPresentationRoleRefused = useCollabStore((s) => s.clearPresentationRoleRefused);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [dockMoreOpen, setDockMoreOpen] = useState(false);
  const [headerDialogOpen, setHeaderDialogOpen] = useState(false);
  const [headerClientDraft, setHeaderClientDraft] = useState("");
  const [headerSubtitleDraft, setHeaderSubtitleDraft] = useState("");
  const [headerLogoDraft, setHeaderLogoDraft] = useState<string>("");
  const [shapeTextDraft, setShapeTextDraft] = useState("");
  const [exportingFormat, setExportingFormat] = useState<"pdf" | "svg" | "png" | "pptx" | null>(null);
  const [viewportMetrics, setViewportMetrics] = useState({ scrollLeft: 0, scrollTop: 0, width: 1400, height: 900 });
  const [pdfPicker, setPdfPicker] = useState<{
    name: string;
    mime: string;
    bytes: number;
    dataUrl: string;
    pages: number;
    selectedPage: number;
    dropX: number;
    dropY: number;
    targetRowId?: string;
  } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    kind: "card" | "canvas" | "frame" | "swatch" | "shape" | "pin";
    rowId?: string;
    frameId?: string;
    swatchId?: string;
    shapeId?: string;
    pinId?: string;
    canvasX?: number;
    canvasY?: number;
  } | null>(null);

  const viewportRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;
  const minimapSvgRef = useRef<SVGSVGElement>(null);
  const minimapDragRef = useRef<{
    pointerId: number;
    mode: "viewport" | "jump";
    startClientX: number;
    startClientY: number;
    startScrollLeft: number;
    startScrollTop: number;
    bounds: MinimapBounds;
  } | null>(null);
  const pendingWheelScrollRef = useRef<{ scrollLeft: number; scrollTop: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const ammbInputRef = useRef<HTMLInputElement>(null);
  const feedbackInputRef = useRef<HTMLInputElement>(null);
  const paletteInputRef = useRef<HTMLInputElement>(null);
  const swatchTextureInputRef = useRef<HTMLInputElement>(null);
  const swatchTextureTargetRef = useRef<string | null>(null);
  const headerLogoInputRef = useRef<HTMLInputElement>(null);
  const replaceFileRowRef = useRef<string | null>(null);
  const dragOpRef = useRef<
    | { kind: "pan"; startX: number; startY: number; origScrollLeft: number; origScrollTop: number }
    | {
        kind: "marquee";
        startX: number;
        startY: number;
        startCanvasX: number;
        startCanvasY: number;
        additive: boolean;
        baseSelection: string[];
      }
    | { kind: "layoutDrag"; startX: number; startY: number; baseLayout: MoodboardLayout; stepOp: MoodboardDragOp }
    | { kind: "drawStroke"; mode: MoodboardStrokeMode; color: string; points: [number, number][] }
    | null
  >(null);

  // Prune selection and inline editor targets if an Undo/Redo step removes those rows or shapes.
  useEffect(() => {
    const rowSet = new Set(sheet.rows.map((r) => String(r.id)));
    setSelectedIds((prev) => {
      if (prev.length === 0) return prev;
      const filtered = prev.filter((id) => rowSet.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
    if (editingTitleRowId && !rowSet.has(editingTitleRowId)) setEditingTitleRowId(null);
    if (selectedShapeId && !(layout.shapes ?? []).some((s) => s.id === selectedShapeId)) setSelectedShapeId(null);
    if (selectedSwatchId && !layout.swatches.some((s) => s.id === selectedSwatchId)) setSelectedSwatchId(null);
    if (selectedPinId && !(layout.pins ?? []).some((p) => p.id === selectedPinId)) setSelectedPinId(null);
    if (editingShapeId && !(layout.shapes ?? []).some((s) => s.id === editingShapeId)) setEditingShapeId(null);
    if (editingFrameId && !layout.frames.some((f) => f.id === editingFrameId)) setEditingFrameId(null);
    if (editingSwatchId && !layout.swatches.some((s) => s.id === editingSwatchId)) setEditingSwatchId(null);
    if (editingSwatchSpecId && !layout.swatches.some((s) => s.id === editingSwatchSpecId)) setEditingSwatchSpecId(null);
  }, [
    sheet.rows,
    layout.shapes,
    layout.frames,
    layout.swatches,
    layout.pins,
    editingTitleRowId,
    selectedShapeId,
    selectedSwatchId,
    selectedPinId,
    editingShapeId,
    editingFrameId,
    editingSwatchId,
    editingSwatchSpecId,
  ]);

  const peersByRow = useMemo(() => {
    const map = new Map<string, typeof peers>();
    for (const p of peers) {
      if (p.sheet?.sheetId === sheet.id && p.sheet.rowId) {
        const list = map.get(p.sheet.rowId) ?? [];
        list.push(p);
        map.set(p.sheet.rowId, list);
      }
    }
    return map;
  }, [peers, sheet.id]);

  const mediaByRow = useMemo(() => {
    const map = new Map<string, NonNullable<typeof sheet.media>>();
    for (const m of sheet.media ?? []) {
      const list = map.get(m.rowId) ?? [];
      list.push(m);
      map.set(m.rowId, list);
    }
    return map;
  }, [sheet.media]);

  const attachmentsByRow = useMemo(() => {
    const map = new Map<string, NonNullable<typeof sheet.attachments>>();
    for (const a of sheet.attachments ?? []) {
      const list = map.get(a.rowId) ?? [];
      list.push(a);
      map.set(a.rowId, list);
    }
    return map;
  }, [sheet.attachments]);

  const commentsCountByRow = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of comments) {
      if (!c.rowId || c.deletedAt != null || c.resolvedAt != null) continue;
      map.set(c.rowId, (map.get(c.rowId) ?? 0) + 1);
    }
    return map;
  }, [comments]);

  const cardPlacements = useMemo(() => {
    const out: { row: (typeof sheet.rows)[number]; box: MoodboardCardLayout }[] = [];
    let fallbackIdx = 0;
    for (const row of sheet.rows) {
      const id = String(row.id);
      const saved = layout.cards[id];
      if (saved) {
        out.push({ row, box: saved });
      } else {
        const col = fallbackIdx % 4;
        const r = Math.floor(fallbackIdx / 4);
        fallbackIdx++;
        out.push({
          row,
          box: {
            x: 40 + col * 268,
            y: 48 + r * 244,
            w: 244,
            h: 220,
            z: fallbackIdx,
            frame: "card",
          },
        });
      }
    }
    return out;
  }, [sheet.rows, layout.cards]);

  // Keep viewport metrics synced for spatial culling on large Mood Boards
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const sync = () => {
      setViewportMetrics({
        scrollLeft: el.scrollLeft,
        scrollTop: el.scrollTop,
        width: el.clientWidth || 1400,
        height: el.clientHeight || 900,
      });
    };
    sync();
    if (typeof ResizeObserver !== "function") return;
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Track Spacebar hold for quick canvas panning (left-drag anywhere on the board)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat && !isEditableKeyTarget(e.target) && !presenting && !deckActive) {
        setSpacePanHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpacePanHeld(false);
    };
    const onBlur = () => setSpacePanHeld(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [presenting, deckActive]);

  // Cursor-centered Ctrl/Cmd/Shift + wheel zoom on the Design Board canvas
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!shouldCanvasWheelZoom(e)) return;
      e.preventDefault();
      const prevZoom = zoomRef.current;
      const deltaPx = wheelZoomDeltaPx(e);
      if (deltaPx === 0) return;
      const nextZoom = nextZoomFromWheel(prevZoom, deltaPx, 0.25, 2.5, 0.0025);
      if (nextZoom === prevZoom) return;
      const rect = el.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const relY = e.clientY - rect.top;
      const canvasX = (el.scrollLeft + relX - panRef.current.x) / prevZoom;
      const canvasY = (el.scrollTop + relY - panRef.current.y) / prevZoom;
      pendingWheelScrollRef.current = {
        scrollLeft: Math.max(0, Math.round(canvasX * nextZoom + panRef.current.x - relX)),
        scrollTop: Math.max(0, Math.round(canvasY * nextZoom + panRef.current.y - relY)),
      };
      setZoom(nextZoom);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useLayoutEffect(() => {
    const pending = pendingWheelScrollRef.current;
    const el = viewportRef.current;
    if (!pending || !el) return;
    pendingWheelScrollRef.current = null;
    el.scrollLeft = pending.scrollLeft;
    el.scrollTop = pending.scrollTop;
  }, [zoom]);

  const cardItemsForCull = useMemo(
    () => cardPlacements.map((c) => ({ ...c, rowId: String(c.row.id) })),
    [cardPlacements],
  );
  const cardItemsRef = useRef(cardItemsForCull);
  cardItemsRef.current = cardItemsForCull;

  const galleryItems = useMemo(
    () =>
      cardPlacements.flatMap(({ row }) => {
        const rowId = String(row.id);
        const m = mediaByRow.get(rowId)?.[0];
        if (!m) return [];
        const title = (titleCol ? String(row.cells[titleCol.id] ?? "").trim() : "") || m.name || tr("Untitled Card");
        return [{ rowId, title, src: m.src }];
      }),
    [cardPlacements, mediaByRow, titleCol, tr],
  );

  const compareTargets = useMemo(
    () => listMoodboardCompareTargets(sheet.rows, sheet.columns, layout),
    [sheet.rows, sheet.columns, layout],
  );

  const isFilteringBoard = boardSearch.trim() !== "" || boardFilter !== "all";
  const matchedCardIds = useMemo(() => {
    const set = new Set<string>();
    if (!isFilteringBoard) {
      for (const c of cardPlacements) if (!c.box.hidden) set.add(String(c.row.id));
      return set;
    }
    for (const c of cardPlacements) {
      if (c.box.hidden) continue;
      const title = (titleCol ? String(c.row.cells[titleCol.id] ?? "").trim() : "") || tr("Untitled Card");
      if (matchesMoodboardCardFilter({ title, box: c.box, query: boardSearch, filter: boardFilter })) {
        set.add(String(c.row.id));
      }
    }
    return set;
  }, [isFilteringBoard, cardPlacements, titleCol, tr, boardSearch, boardFilter]);

  const focusMatches = useCallback(() => {
    const el = viewportRef.current;
    if (!el || matchedCardIds.size === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const c of cardPlacements) {
      if (!matchedCardIds.has(String(c.row.id))) continue;
      minX = Math.min(minX, c.box.x);
      minY = Math.min(minY, c.box.y);
      maxX = Math.max(maxX, c.box.x + c.box.w);
      maxY = Math.max(maxY, c.box.y + c.box.h);
    }
    if (!Number.isFinite(minX)) return;
    const pad = 64;
    const bw = Math.max(120, maxX - minX + pad * 2);
    const bh = Math.max(120, maxY - minY + pad * 2);
    const vw = Math.max(240, el.clientWidth);
    const vh = Math.max(180, el.clientHeight);
    const nextZoom = Math.max(0.35, Math.min(1.35, Math.round(Math.min(vw / bw, vh / bh) * 100) / 100));
    setZoom(nextZoom);
    el.scrollTo({
      left: Math.max(0, (minX - pad) * nextZoom),
      top: Math.max(0, (minY - pad) * nextZoom),
      behavior: "smooth",
    });
  }, [matchedCardIds, cardPlacements]);

  const openCompareMode = useCallback(() => {
    if (compareTargets.length < 2) return;
    if (selectedIds.length === 2) {
      const a = `card:${selectedIds[0]}`;
      const b = `card:${selectedIds[1]}`;
      if (compareTargets.some((t) => t.key === a) && compareTargets.some((t) => t.key === b)) {
        setCompareLeftKey(a);
        setCompareRightKey(b);
        setCompareOpen(true);
        return;
      }
    }
    const frames = compareTargets.filter((t) => t.kind === "frame");
    if (frames.length >= 2) {
      setCompareLeftKey(frames[0]!.key);
      setCompareRightKey(frames[1]!.key);
    } else {
      setCompareLeftKey(compareTargets[0]!.key);
      setCompareRightKey(compareTargets[1]!.key);
    }
    setCompareOpen(true);
  }, [compareTargets, selectedIds]);

  const visibleCards = useMemo(() => {
    const shownCards = cardItemsForCull.filter((c) => !c.box.hidden);
    const left = (viewportMetrics.scrollLeft - pan.x) / zoom;
    const top = (viewportMetrics.scrollTop - pan.y) / zoom;
    const right = left + viewportMetrics.width / zoom;
    const bottom = top + viewportMetrics.height / zoom;
    const always = new Set<string>();
    if (selection.rowId) always.add(String(selection.rowId));
    for (const sid of selectedIds) always.add(sid);
    if (editingTitleRowId) always.add(editingTitleRowId);
    if (dropTargetRowId) always.add(dropTargetRowId);
    return filterVisibleMoodboardCards(shownCards, { left, top, right, bottom }, { overscan: 320, alwaysIncludeIds: always });
  }, [cardItemsForCull, viewportMetrics, pan.x, pan.y, zoom, selection.rowId, selectedIds, editingTitleRowId, dropTargetRowId]);

  const presentationSlides = useMemo(() => {
    if (layout.frames.length > 0) {
      return layout.frames.map((f) => ({ id: f.id, title: f.title, x: f.x, y: f.y }));
    }
    return cardPlacements
      .filter((c) => !c.box.hidden)
      .map((c) => {
        const title = (titleCol ? String(c.row.cells[titleCol.id] ?? "").trim() : "") || tr("Untitled Card");
        return { id: String(c.row.id), title, x: c.box.x, y: c.box.y };
      });
  }, [layout.frames, cardPlacements, titleCol, tr]);

  const goSlide = useCallback(
    (idx: number) => {
      if (presentationSlides.length === 0) return;
      const clamped = ((idx % presentationSlides.length) + presentationSlides.length) % presentationSlides.length;
      setSlideIndex(clamped);
      const slide = presentationSlides[clamped]!;
      setZoom(1);
      viewportRef.current?.scrollTo({
        left: Math.max(0, slide.x - 32),
        top: Math.max(0, slide.y - 32),
        behavior: "smooth",
      });
    },
    [presentationSlides],
  );

  const clientToCanvas = useCallback(
    (clientX: number, clientY: number) => {
      const rect = viewportRef.current?.getBoundingClientRect();
      if (!rect) return { x: 80, y: 80 };
      const sx = viewportRef.current?.scrollLeft ?? 0;
      const sy = viewportRef.current?.scrollTop ?? 0;
      return {
        x: Math.round((clientX - rect.left + sx - pan.x) / zoom),
        y: Math.round((clientY - rect.top + sy - pan.y) / zoom),
      };
    },
    [pan.x, pan.y, zoom],
  );

  // Global mouse drag listener for smooth panning, moving, and resizing cards/frames/swatches.
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const op = dragOpRef.current;
      if (!op) return;
      if (op.kind === "drawStroke") {
        const pt = clientToCanvas(e.clientX, e.clientY);
        const last = op.points[op.points.length - 1];
        if (!last || Math.hypot(pt.x - last[0], pt.y - last[1]) >= 2) {
          op.points.push([pt.x, pt.y]);
          setStrokeDraft({ mode: op.mode, color: op.color, points: [...op.points] });
        }
        return;
      }
      const dx = (e.clientX - op.startX) / zoom;
      const dy = (e.clientY - op.startY) / zoom;

      if (op.kind === "pan") {
        const vp = viewportRef.current;
        if (vp) {
          vp.scrollLeft = Math.max(0, op.origScrollLeft - (e.clientX - op.startX));
          vp.scrollTop = Math.max(0, op.origScrollTop - (e.clientY - op.startY));
        }
        return;
      }

      if (op.kind === "marquee") {
        const curX = op.startCanvasX + dx;
        const curY = op.startCanvasY + dy;
        const rect = { x1: op.startCanvasX, y1: op.startCanvasY, x2: curX, y2: curY };
        setMarquee(rect);
        const hits = findCardsInMarquee(cardItemsRef.current, rect);
        if (op.additive) {
          const merged = new Set(op.baseSelection);
          for (const h of hits) merged.add(h);
          setSelectedIds([...merged]);
        } else {
          setSelectedIds(hits);
        }
        return;
      }

      const step = applyMoodboardDragStep(op.baseLayout, op.stepOp, dx, dy, {
        preserveAspect: e.shiftKey,
        moveChildren: !e.altKey,
        bypassSnap: op.stepOp.kind !== "frameMove" && e.altKey,
      });
      dragPreviewRef.current = { layout: step.layout, changed: step.changed };
      setDragPreview(step.layout);
      setSnapGuides(step.guides);
    };
    const onUp = () => {
      const op = dragOpRef.current;
      const pending = dragPreviewRef.current;
      dragPreviewRef.current = null;
      setDragPreview(null);
      if (op?.kind === "marquee") {
        setMarquee(null);
      } else if (op?.kind === "drawStroke") {
        setStrokeDraft(null);
        if (op.points.length >= 2) {
          void conductor.dispatch("moodboard.addStroke", {
            mode: op.mode,
            color: op.color,
            points: op.points,
          });
        }
      } else if (op?.kind === "layoutDrag" && pending?.changed) {
        useSheetStore.getState().setMoodboardLayout(() => pending.layout);
      }
      setSnapGuides([]);
      if (op?.kind === "pan") setIsPanning(false);
      dragOpRef.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [zoom, clientToCanvas]);

  const pinSingleEntry = useCallback(
    async (
      item: { name: string; mime?: string; bytes: number; dataUrl: string },
      dropX: number,
      dropY: number,
      existingRowId?: string,
      pdfPage = 1,
    ) => {
      const res = await conductor.dispatch("moodboard.addFileCard", {
        ...(existingRowId ? { rowId: existingRowId } : {}),
        name: item.name,
        mime: item.mime || undefined,
        bytes: item.bytes,
        dataUrl: item.dataUrl,
        x: dropX,
        y: dropY,
        pdfPage,
      });
      const err = !res.ok ? res.error : (res.result as { error?: string } | null)?.error;
      if (err) {
        useNoticeStore.getState().show(err, { tone: "refusal", undoAfter: null });
      }
    },
    [],
  );

  const pinResolvedFile = useCallback(
    async (
      item: { name: string; mime?: string; bytes: number; dataUrl: string },
      dropX: number,
      dropY: number,
      existingRowId?: string,
    ): Promise<boolean> => {
      if (isPdfFileName(item.name, item.mime || "")) {
        const info = await pdfPages(item.dataUrl).catch(() => null);
        if (info && "pages" in info && info.pages > 1) {
          setPdfPicker({
            name: item.name,
            mime: item.mime || "application/pdf",
            bytes: item.bytes,
            dataUrl: item.dataUrl,
            pages: info.pages,
            selectedPage: 1,
            dropX,
            dropY,
            targetRowId: existingRowId,
          });
          return false;
        }
      }
      await pinSingleEntry(item, dropX, dropY, existingRowId, 1);
      return true;
    },
    [pinSingleEntry],
  );

  const pinFilesAt = useCallback(
    async (files: File[], dropX: number, dropY: number, existingRowId?: string) => {
      if (files.length === 0) return;
      const regularFiles: File[] = [];
      for (const file of files) {
        if (file.name.toLowerCase().endsWith(".json") || file.type === "application/json") {
          try {
            const raw = await file.text();
            const parsed = parseClientHandoutFeedback(raw);
            if (parsed.ok) {
              const fbRes = await conductor.dispatch("moodboard.importClientFeedback", { payload: raw });
              if (fbRes.ok) {
                const r = fbRes.result as {
                  updated?: number;
                  commented?: number;
                  pinsAdded?: number;
                  votesRecorded?: number;
                  reviewer?: string;
                };
                setFeedbackSummary({
                  updated: r.updated ?? 0,
                  commented: r.commented ?? 0,
                  pinsAdded: r.pinsAdded ?? 0,
                  votesRecorded: r.votesRecorded ?? 0,
                  reviewer: r.reviewer ?? "Client",
                });
                useNoticeStore
                  .getState()
                  .show(`Imported client feedback: ${r.updated ?? 0} stamp(s), ${r.commented ?? 0} note(s).`);
              } else {
                useNoticeStore.getState().show(fbRes.error ?? "Failed to import feedback.", { tone: "refusal", undoAfter: null });
              }
              continue;
            }
          } catch {
            // Fall through and attach normally if file cannot be read as feedback JSON
          }
        }
        regularFiles.push(file);
      }
      if (regularFiles.length === 0) return;
      useNoticeStore.getState().show(`Pinning ${regularFiles.length} file${regularFiles.length === 1 ? "" : "s"} to Design Board…`);
      for (let i = 0; i < regularFiles.length; i++) {
        const file = regularFiles[i]!;
        const dataUrl = await fileToDataUrl(file);
        await pinResolvedFile(
          { name: file.name, mime: file.type || undefined, bytes: file.size, dataUrl },
          dropX + i * 36,
          dropY + i * 28,
          i === 0 ? existingRowId : undefined,
        );
      }
    },
    [pinResolvedFile],
  );

  const handleDrop = useCallback(
    async (e: DragEvent, targetRowId?: string) => {
      const hasFiles = (e.dataTransfer?.files?.length ?? 0) > 0;
      const hasExplorer = Array.from(e.dataTransfer?.types ?? []).includes(EXPLORER_DRAG_MIME);
      if (!hasFiles && !hasExplorer) return;
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);
      setDropTargetRowId(null);

      const pos = clientToCanvas(e.clientX, e.clientY);
      if (hasExplorer) {
        const item = consumeDraggedExplorerFile();
        if (item) {
          try {
            const dataUrl = await item.readDataUrl();
            await pinResolvedFile(
              { name: item.name, mime: item.mime, bytes: item.size, dataUrl },
              pos.x,
              pos.y,
              targetRowId,
            );
          } catch (err) {
            useNoticeStore.getState().show(String(err), { tone: "refusal", undoAfter: null });
          }
          return;
        }
      }

      if (hasFiles) {
        await pinFilesAt(Array.from(e.dataTransfer.files), pos.x, pos.y, targetRowId);
      }
    },
    [clientToCanvas, pinFilesAt, pinResolvedFile],
  );

  const exportMoodboard = useCallback(async (
    format: "pdf" | "svg" | "png" | "pptx",
    opts?: { size?: "A3 landscape" | "11x17 landscape" | "ARCH D landscape"; titleBlock?: boolean; perSection?: boolean },
  ) => {
    setExportingFormat(format);
    const pageSize = opts?.size ?? "A3 landscape";
    try {
      const stem = (sheet.name || "mood-board").replace(/[\\/:*?"<>|]+/g, "-").trim() || "mood-board";
      if (format === "pdf") {
        const res = await conductor.dispatch("moodboard.exportPdf", {
          size: pageSize,
          ...(opts?.titleBlock ? { titleBlock: true } : {}),
          ...(opts?.perSection ? { perSection: true } : {}),
        });
        const payload = res.ok ? (res.result as { base64?: string; pages?: number; error?: string }) : { error: res.error };
        if (payload.error || !payload.base64) {
          useNoticeStore.getState().show(payload.error ?? "PDF export failed.", { tone: "refusal", undoAfter: null });
          return;
        }
        const suffix = opts?.perSection
          ? "-sheet-set"
          : pageSize === "ARCH D landscape"
            ? "-arch-d"
            : pageSize === "11x17 landscape"
              ? "-11x17"
              : "";
        await saveAttachedFile(`${stem}${suffix}.pdf`, `data:application/pdf;base64,${payload.base64}`, "application/pdf");
        const countNote = payload.pages && payload.pages > 1 ? ` (${payload.pages} sheets)` : "";
        useNoticeStore.getState().show(`Exported Design Board PDF (${stem}${suffix}.pdf)${countNote}.`);
      } else if (format === "pptx") {
        const res = await conductor.dispatch("moodboard.exportPptx", { size: "A3 landscape" });
        const payload = res.ok ? (res.result as { base64?: string; error?: string }) : { error: res.error };
        if (payload.error || !payload.base64) {
          useNoticeStore.getState().show(payload.error ?? "PPTX export failed.", { tone: "refusal", undoAfter: null });
          return;
        }
        const pptxMime = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
        await saveAttachedFile(`${stem}.pptx`, `data:${pptxMime};base64,${payload.base64}`, pptxMime);
        useNoticeStore.getState().show(`Exported Design Board PPTX (${stem}.pptx).`);
      } else if (format === "svg") {
        const res = await conductor.dispatch("moodboard.exportSvg", { size: "A3 landscape", layered: true });
        const payload = res.ok ? (res.result as { document?: string; error?: string }) : { error: res.error };
        if (payload.error || !payload.document) {
          useNoticeStore.getState().show(payload.error ?? "SVG export failed.", { tone: "refusal", undoAfter: null });
          return;
        }
        const bytes = new TextEncoder().encode(payload.document);
        let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
        await saveAttachedFile(`${stem}.svg`, `data:image/svg+xml;base64,${btoa(bin)}`, "image/svg+xml");
        useNoticeStore.getState().show(`Exported Design Board SVG (${stem}.svg).`);
      } else {
        const res = await conductor.dispatch("moodboard.exportPng", { size: "A3 landscape", scale: 2 });
        const payload = res.ok ? (res.result as { dataUrl?: string; error?: string }) : { error: res.error };
        if (payload.error || !payload.dataUrl) {
          useNoticeStore.getState().show(payload.error ?? "PNG export failed.", { tone: "refusal", undoAfter: null });
          return;
        }
        await saveAttachedFile(`${stem}.png`, payload.dataUrl, "image/png");
        useNoticeStore.getState().show(`Exported Design Board PNG (${stem}.png).`);
      }
    } finally {
      setExportingFormat(null);
    }
  }, [sheet.name]);

  const addNoteCard = (cx = 64, cy = 64) => {
    const st = useSheetStore.getState();
    st.runAsOneStep(() => {
      const createdId = st.addRow(undefined, "below");
      if (titleCol) st.setCell(createdId, titleCol.id, "Design Note");
      if (notesCol) st.setCell(createdId, notesCol.id, "Double-click title or drop an image / PDF / drawing here.");
      st.setMoodboardLayout((prev) => ({
        ...prev,
        cards: {
          ...prev.cards,
          [String(createdId)]: {
            x: snapMoodboardCoord(cx, prev.snapToGrid),
            y: snapMoodboardCoord(cy, prev.snapToGrid),
            w: 244,
            h: 196,
            z: nextMoodboardTopZ(prev, st.sheet.rows.map((r) => String(r.id))),
            frame: "card",
          },
        },
      }));
    });
  };

  const addStickyCard = (cx = 88, cy = 88) => {
    const st = useSheetStore.getState();
    st.runAsOneStep(() => {
      const createdId = st.addRow(undefined, "below");
      if (titleCol) st.setCell(createdId, titleCol.id, "Sticky Note");
      if (notesCol) st.setCell(createdId, notesCol.id, "Jot down a review note or design callout.");
      st.setMoodboardLayout((prev) => ({
        ...prev,
        cards: {
          ...prev.cards,
          [String(createdId)]: {
            x: snapMoodboardCoord(cx, prev.snapToGrid),
            y: snapMoodboardCoord(cy, prev.snapToGrid),
            w: 210,
            h: 190,
            z: nextMoodboardTopZ(prev, st.sheet.rows.map((r) => String(r.id))),
            frame: "sticky",
          },
        },
      }));
    });
  };

  const handleCardConnectClick = (rowId: string) => {
    if (!connectFromRowId) {
      setConnectFromRowId(rowId);
      useNoticeStore.getState().show(tr("Select destination card to connect…"));
      return;
    }
    if (connectFromRowId === rowId) {
      setConnectFromRowId(null);
      return;
    }
    void conductor.dispatch("moodboard.addConnector", {
      fromRowId: connectFromRowId,
      toRowId: rowId,
      style: "solid",
      arrow: "end",
    });
    setConnectFromRowId(null);
    setConnectMode(false);
  };

  const addSwatch = (cx = 96, cy = 96) => {
    const hex = SWATCH_PRESETS[layout.swatches.length % SWATCH_PRESETS.length]!;
    void conductor.dispatch("moodboard.addSwatch", {
      label: `Swatch ${layout.swatches.length + 1}`,
      hex,
      x: cx,
      y: cy,
    });
  };

  const addFrame = (cx = 40, cy = 40) => {
    void conductor.dispatch("moodboard.addFrame", {
      title: `Section ${layout.frames.length + 1}`,
      x: cx,
      y: cy,
      w: 440,
      h: 340,
      color: SWATCH_PRESETS[layout.frames.length % SWATCH_PRESETS.length]!,
    });
  };

  const fitAll = () => {
    setZoom(1);
    if (viewportRef.current) {
      viewportRef.current.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    }
  };

  const canvasExtent = useMemo(() => {
    let maxX = 1600;
    let maxY = 1000;
    for (const c of cardPlacements) {
      maxX = Math.max(maxX, c.box.x + c.box.w + 360);
      maxY = Math.max(maxY, c.box.y + c.box.h + 260);
    }
    for (const f of layout.frames) {
      maxX = Math.max(maxX, f.x + f.w + 360);
      maxY = Math.max(maxY, f.y + f.h + 260);
    }
    for (const sw of layout.swatches) {
      maxX = Math.max(maxX, sw.x + (sw.width ?? 224) + 360);
      maxY = Math.max(maxY, sw.y + 260);
    }
    for (const sh of layout.shapes ?? []) {
      maxX = Math.max(maxX, sh.x + sh.w + 360);
      maxY = Math.max(maxY, sh.y + sh.h + 260);
    }
    for (const pin of layout.pins ?? []) {
      maxX = Math.max(maxX, Math.max(pin.x, pin.targetX) + 360);
      maxY = Math.max(maxY, Math.max(pin.y, pin.targetY) + 260);
    }
    return { w: maxX, h: maxY };
  }, [cardPlacements, layout.frames, layout.swatches, layout.shapes, layout.pins]);

  const minimapItems = useMemo<MinimapRect[]>(() => {
    const rects: MinimapRect[] = [];
    for (const f of layout.frames) {
      rects.push({ x: f.x, y: f.y, w: f.w, h: f.h });
    }
    for (const c of cardPlacements) {
      if (!c.box.hidden) rects.push({ x: c.box.x, y: c.box.y, w: c.box.w, h: c.box.h });
    }
    for (const sw of layout.swatches) {
      rects.push({ x: sw.x, y: sw.y, w: sw.width ?? (sw.layout === "tall" ? 184 : 224), h: sw.layout === "tall" ? 160 : 64 });
    }
    for (const sh of layout.shapes ?? []) {
      if (!sh.hidden) rects.push({ x: sh.x, y: sh.y, w: sh.w, h: sh.h });
    }
    for (const pin of layout.pins ?? []) {
      const minX = Math.min(pin.x, pin.targetX) - 16;
      const minY = Math.min(pin.y, pin.targetY) - 16;
      rects.push({
        x: minX,
        y: minY,
        w: Math.max(32, Math.abs(pin.x - pin.targetX) + 48),
        h: Math.max(32, Math.abs(pin.y - pin.targetY) + 32),
      });
    }
    return rects;
  }, [layout.frames, cardPlacements, layout.swatches, layout.shapes, layout.pins]);

  const minimapViewportWorld = useMemo<MinimapRect>(() => {
    const safeZoom = Math.max(0.05, zoom);
    return {
      x: viewportMetrics.scrollLeft / safeZoom,
      y: viewportMetrics.scrollTop / safeZoom,
      w: viewportMetrics.width / safeZoom,
      h: viewportMetrics.height / safeZoom,
    };
  }, [viewportMetrics, zoom]);

  const minimapBounds = useMemo(
    () => computeMinimapBounds(minimapItems, minimapViewportWorld, 64),
    [minimapItems, minimapViewportWorld],
  );

  const cardBoxById = useMemo(() => {
    const map = new Map<string, MoodboardCardLayout>();
    for (const c of cardPlacements) map.set(String(c.row.id), c.box);
    return map;
  }, [cardPlacements]);

  const menuItems: ContextMenuItem[] = useMemo(() => {
    if (!ctxMenu) return [];
    if (ctxMenu.kind === "card" && ctxMenu.rowId) {
      const rowId = ctxMenu.rowId;
      const curBox = layout.cards[rowId] ?? { x: 40, y: 48, w: 244, h: 220, z: 1, frame: "card" as MoodboardFrameStyle };
      const rowMedia = mediaByRow.get(rowId)?.[0];
      const rowFile = attachmentsByRow.get(rowId)?.[0];
      const companion = companionAppFor({
        name: rowFile?.name ?? rowMedia?.name,
        url: rowFile?.blobRef?.url,
        mime: rowFile?.mime ?? rowMedia?.original?.type,
      });
      return [
        ...(rowMedia
          ? [
              {
                label: tr("Open in lightbox"),
                onClick: () => setPreviewMedia({ rowId, title: rowMedia.name || "Preview", src: rowMedia.src }),
              },
            ]
          : []),
        {
          label: tr("Connect from this card"),
          onClick: () => {
            setConnectMode(true);
            setConnectFromRowId(rowId);
            useNoticeStore.getState().show(tr("Select destination card to connect…"));
          },
        },
        ...(selectedIds.length >= 2
          ? [
              {
                label: tr("Group selected items"),
                onClick: () => void conductor.dispatch("moodboard.groupItems", { rowIds: selectedIds }),
              },
            ]
          : []),
        ...(curBox.groupId
          ? [
              {
                label: tr("Ungroup"),
                onClick: () => void conductor.dispatch("moodboard.ungroupItems", { groupIds: [curBox.groupId!] }),
              },
            ]
          : []),
        ...(companion
          ? [
              {
                label: tr(companion.label),
                onClick: () => {
                  const targetUrl =
                    isDesktopSurface() && companion.desktopUrl ? companion.desktopUrl : companion.url;
                  window.open(targetUrl, "_blank", "noopener,noreferrer");
                },
              },
            ]
          : []),
        {
          label: tr("Attach / replace file…"),
          onClick: () => {
            replaceFileRowRef.current = rowId;
            fileInputRef.current?.click();
          },
        },
        {
          label: tr("Comments…"),
          onClick: () => useRowCommentsDialogStore.getState().openForRow(rowId),
        },
        ...MOODBOARD_FRAMES.map((frameStyle, idx) => ({
          ...(idx === 0 ? { separatorBefore: true } : {}),
          label: `${curBox.frame === frameStyle ? "✓ " : ""}${tr(`Frame: ${frameStyle}`)}`,
          onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, frame: frameStyle }),
        })),
        ...CARD_TINTS.map((tint, idx) => ({
          ...(idx === 0 ? { separatorBefore: true } : {}),
          label: `${(curBox.bgColor ?? null) === tint.value ? "✓ " : ""}${tr(`Tint: ${tint.label}`)}`,
          onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, bgColor: tint.value }),
        })),
        ...MOODBOARD_APPROVALS.map((stamp, idx) => ({
          ...(idx === 0 ? { separatorBefore: true } : {}),
          label: `${curBox.approval === stamp ? "✓ " : ""}${
            stamp === "approved"
              ? tr("Stamp: Approved")
              : stamp === "revise"
                ? tr("Stamp: Revise")
                : tr("Stamp: Hold")
          }`,
          onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, approval: stamp }),
        })),
        ...(curBox.approval
          ? [
              {
                label: tr("Clear approval stamp"),
                onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, approval: null }),
              },
            ]
          : []),
        ...(rowMedia
          ? (
              [
                ["16:9", "Ratio: 16:9"],
                ["4:3", "Ratio: 4:3"],
                ["1:1", "Ratio: 1:1"],
                ["free", "Ratio: Free"],
              ] as const
            ).map(([ratio, label], idx) => ({
              ...(idx === 0 ? { separatorBefore: true } : {}),
              label: `${(curBox.aspectRatio ?? "free") === ratio ? "✓ " : ""}${tr(label)}`,
              onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, aspectRatio: ratio }),
            }))
          : []),
        {
          label: tr("Jump to Row"),
          onClick: () => {
            useSheetStore.getState().select(rowId as never, titleCol?.id ?? null);
            showGrid();
          },
        },
        {
          label: tr("Edit caption…"),
          onClick: () => {
            setEditingCaptionRowId(rowId);
            setCaptionDraft(curBox.caption ?? "");
          },
        },
        {
          separatorBefore: true,
          label: curBox.pinned ? tr("Unlock card") : tr("Lock card"),
          onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, pinned: !curBox.pinned }),
        },
        ...(rowMedia
          ? [
              {
                label: `${(curBox.imageFit ?? "cover") === "cover" ? "✓ " : ""}${tr("Image: Fill (cover)")}`,
                onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, imageFit: "cover" }),
              },
              {
                label: `${curBox.imageFit === "contain" ? "✓ " : ""}${tr("Image: Fit (contain)")}`,
                onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, imageFit: "contain" }),
              },
              ...(
                [
                  ["center", "Focus: Center"],
                  ["top", "Focus: Top"],
                  ["bottom", "Focus: Bottom"],
                  ["left", "Focus: Left"],
                  ["right", "Focus: Right"],
                ] as const
              ).map(([pos, label]) => ({
                label: `${(curBox.imagePosition ?? "center") === pos ? "✓ " : ""}${tr(label)}`,
                onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, imagePosition: pos }),
              })),
              {
                separatorBefore: true,
                label: tr("Extract palette from image"),
                onClick: () => {
                  const src = rowMedia.thumb || rowMedia.src;
                  if (!src) return;
                  void extractPaletteFromImageUrl(src, 5)
                    .then((swatches) => {
                      if (swatches.length === 0) {
                        useNoticeStore.getState().show(tr("No dominant colors found in image."), { tone: "refusal", undoAfter: null });
                        return;
                      }
                      useSheetStore.getState().setMoodboardLayout((prev) => {
                        const baseX = curBox.x;
                        const baseY = curBox.y + curBox.h + 18;
                        return {
                          ...prev,
                          swatches: [
                            ...prev.swatches,
                            ...swatches.map((sw, idx) => ({
                              id: newId("mbSwatch"),
                              label: sw.label,
                              hex: sw.hex,
                              x: snapMoodboardCoord(baseX + idx * 196, prev.snapToGrid),
                              y: snapMoodboardCoord(baseY, prev.snapToGrid),
                            })),
                          ],
                        };
                      });
                      useNoticeStore.getState().show(`Extracted ${swatches.length} palette swatches from image.`);
                    })
                    .catch(() => {
                      useNoticeStore.getState().show(tr("Could not sample image pixels (check image origin)."), { tone: "refusal", undoAfter: null });
                    });
                },
              },
              {
                label: tr("Reframe & Rotate…"),
                onClick: () => {
                  setReframingRowId(rowId);
                  setReframeDraft({
                    cropZoom: curBox.cropZoom ?? 1,
                    cropX: curBox.cropX ?? 50,
                    cropY: curBox.cropY ?? 50,
                    rotation: curBox.rotation ?? 0,
                  });
                },
              },
              ...(
                [
                  [1, "Crop Zoom: 1×"],
                  [1.4, "Crop Zoom: 1.4×"],
                  [1.8, "Crop Zoom: 1.8×"],
                ] as const
              ).map(([z, label]) => ({
                label: `${(curBox.cropZoom ?? 1) === z ? "✓ " : ""}${tr(label)}`,
                onClick: () => void conductor.dispatch("moodboard.updateCardTransform", { rowId, cropZoom: z === 1 ? null : z }),
              })),
              ...(
                [
                  ["16:9", "Aspect ratio: 16:9"],
                  ["3:2", "Aspect ratio: 3:2"],
                  ["4:3", "Aspect ratio: 4:3"],
                  ["1:1", "Aspect ratio: 1:1"],
                  ["free", "Aspect ratio: Free"],
                ] as const
              ).map(([ar, label], idx) => ({
                ...(idx === 0 ? { separatorBefore: true } : {}),
                label: `${(curBox.aspectRatio ?? "free") === ar ? "✓ " : ""}${tr(label)}`,
                onClick: () => void conductor.dispatch("moodboard.updateCardTransform", { rowId, aspectRatio: ar }),
              })),
            ]
          : []),
        {
          separatorBefore: true,
          label: `${(curBox.rotation ?? 0) === -3 ? "✓ " : ""}${tr("Tilt left (−3°)")}`,
          onClick: () => void conductor.dispatch("moodboard.updateCardTransform", { rowId, rotation: -3 }),
        },
        {
          label: `${(curBox.rotation ?? 0) === 0 ? "✓ " : ""}${tr("Straighten (0°)")}`,
          onClick: () => void conductor.dispatch("moodboard.updateCardTransform", { rowId, rotation: 0 }),
        },
        {
          label: `${(curBox.rotation ?? 0) === 3 ? "✓ " : ""}${tr("Tilt right (+3°)")}`,
          onClick: () => void conductor.dispatch("moodboard.updateCardTransform", { rowId, rotation: 3 }),
        },
        {
          label: `${curBox.richNote ? "✓ " : ""}${tr("Rich markdown note")}`,
          onClick: () => void conductor.dispatch("moodboard.updateCardTransform", { rowId, richNote: !curBox.richNote }),
        },
        {
          separatorBefore: true,
          label: tr("Bring to front"),
          onClick: () =>
            selectedIds.length >= 2 && selectedIds.includes(rowId)
              ? void conductor.dispatch("moodboard.reorderZ", { rowIds: selectedIds, direction: "front" })
              : void conductor.dispatch("moodboard.placeCard", { rowId, bringToFront: true }),
        },
        {
          label: tr("Bring forward"),
          onClick: () =>
            selectedIds.length >= 2 && selectedIds.includes(rowId)
              ? void conductor.dispatch("moodboard.reorderZ", { rowIds: selectedIds, direction: "forward" })
              : void conductor.dispatch("moodboard.placeCard", { rowId, bringForward: true }),
        },
        {
          label: tr("Send backward"),
          onClick: () =>
            selectedIds.length >= 2 && selectedIds.includes(rowId)
              ? void conductor.dispatch("moodboard.reorderZ", { rowIds: selectedIds, direction: "backward" })
              : void conductor.dispatch("moodboard.placeCard", { rowId, sendBackward: true }),
        },
        {
          label: tr("Send to back"),
          onClick: () =>
            selectedIds.length >= 2 && selectedIds.includes(rowId)
              ? void conductor.dispatch("moodboard.reorderZ", { rowIds: selectedIds, direction: "back" })
              : void conductor.dispatch("moodboard.placeCard", { rowId, sendToBack: true }),
        },
        {
          label: tr("Delete card"),
          onClick: () => {
            useSheetStore.getState().deleteRows([rowId as never]);
          },
        },
      ];
    }
    if (ctxMenu.kind === "frame" && ctxMenu.frameId) {
      const fid = ctxMenu.frameId;
      return [
        {
          label: tr("Rename section"),
          onClick: () => {
            const f = layout.frames.find((x) => x.id === fid);
            if (f) {
              setEditingFrameId(fid);
              setFrameTitleDraft(f.title);
            }
          },
        },
        {
          label: tr("Fit frame to contents"),
          onClick: () => void conductor.dispatch("moodboard.fitFrame", { frameId: fid }),
        },
        {
          separatorBefore: true,
          label: tr("Bring to front"),
          onClick: () => void conductor.dispatch("moodboard.updateFrame", { frameId: fid, bringToFront: true }),
        },
        {
          label: tr("Send to back"),
          onClick: () => void conductor.dispatch("moodboard.updateFrame", { frameId: fid, sendToBack: true }),
        },
        {
          separatorBefore: true,
          label: tr("Remove frame"),
          onClick: () => void conductor.dispatch("moodboard.removeFrame", { frameId: fid }),
        },
      ];
    }
    if (ctxMenu.kind === "swatch" && ctxMenu.swatchId) {
      const sid = ctxMenu.swatchId;
      return [
        {
          label: tr("Bring to front"),
          onClick: () => void conductor.dispatch("moodboard.updateSwatch", { swatchId: sid, bringToFront: true }),
        },
        {
          label: tr("Bring forward"),
          onClick: () => void conductor.dispatch("moodboard.updateSwatch", { swatchId: sid, bringForward: true }),
        },
        {
          label: tr("Send backward"),
          onClick: () => void conductor.dispatch("moodboard.updateSwatch", { swatchId: sid, sendBackward: true }),
        },
        {
          label: tr("Send to back"),
          onClick: () => void conductor.dispatch("moodboard.updateSwatch", { swatchId: sid, sendToBack: true }),
        },
        {
          separatorBefore: true,
          label: tr("Remove swatch"),
          onClick: () => void conductor.dispatch("moodboard.removeSwatch", { swatchId: sid }),
        },
      ];
    }
    if (ctxMenu.kind === "shape" && ctxMenu.shapeId) {
      const shId = ctxMenu.shapeId;
      return [
        {
          label: tr("Bring to front"),
          onClick: () => void conductor.dispatch("moodboard.updateShape", { shapeId: shId, bringToFront: true }),
        },
        {
          label: tr("Bring forward"),
          onClick: () => void conductor.dispatch("moodboard.updateShape", { shapeId: shId, bringForward: true }),
        },
        {
          label: tr("Send backward"),
          onClick: () => void conductor.dispatch("moodboard.updateShape", { shapeId: shId, sendBackward: true }),
        },
        {
          label: tr("Send to back"),
          onClick: () => void conductor.dispatch("moodboard.updateShape", { shapeId: shId, sendToBack: true }),
        },
        {
          separatorBefore: true,
          label: tr("Remove shape"),
          onClick: () => void conductor.dispatch("moodboard.removeShape", { shapeId: shId }),
        },
      ];
    }
    if (ctxMenu.kind === "pin" && ctxMenu.pinId) {
      const pid = ctxMenu.pinId;
      return [
        {
          label: tr("Bring to front"),
          onClick: () => void conductor.dispatch("moodboard.updatePin", { pinId: pid, bringToFront: true }),
        },
        {
          label: tr("Bring forward"),
          onClick: () => void conductor.dispatch("moodboard.updatePin", { pinId: pid, bringForward: true }),
        },
        {
          label: tr("Send backward"),
          onClick: () => void conductor.dispatch("moodboard.updatePin", { pinId: pid, sendBackward: true }),
        },
        {
          label: tr("Send to back"),
          onClick: () => void conductor.dispatch("moodboard.updatePin", { pinId: pid, sendToBack: true }),
        },
        {
          separatorBefore: true,
          label: tr("Remove pin"),
          onClick: () => void conductor.dispatch("moodboard.removePin", { pinId: pid }),
        },
      ];
    }
    const cx = ctxMenu.canvasX ?? 80;
    const cy = ctxMenu.canvasY ?? 80;
    return [
      { label: tr("+ Note Card"), onClick: () => addNoteCard(cx, cy) },
      { label: tr("+ Sticky Note"), onClick: () => addStickyCard(cx, cy) },
      { label: tr("+ Color Swatch"), onClick: () => addSwatch(cx, cy) },
      { label: tr("+ Section Frame"), onClick: () => addFrame(cx, cy) },
      {
        label: tr("+ Callout Pin"),
        onClick: () => void conductor.dispatch("moodboard.addPin", { x: cx, y: cy, targetX: cx + 64, targetY: cy + 48 }),
      },
      { label: tr("+ Add Files…"), onClick: () => ((replaceFileRowRef.current = null), fileInputRef.current?.click()) },
      {
        separatorBefore: true,
        label: tr("Auto-Arrange (Masonry)"),
        onClick: () => void conductor.dispatch("moodboard.autoArrange", { style: "masonry" }),
      },
      {
        label: tr("Align Swatches"),
        onClick: () => void conductor.dispatch("moodboard.alignSwatches", { mode: "column" }),
      },
      {
        label: tr("Auto-Key Spec Bubbles (01, 02…)"),
        onClick: () => void conductor.dispatch("moodboard.autoKeySpecs", { overwrite: false }),
      },
      { label: tr("Reset zoom"), onClick: fitAll },
    ];
  }, [attachmentsByRow, ctxMenu, layout.cards, layout.frames, mediaByRow, tr]);

  return (
    <div
      data-surface="moodboard"
      data-moodboard-presenting={presenting ? "true" : undefined}
      tabIndex={0}
      onKeyDown={(e) => {
        if (isEditableKeyTarget(e.target)) return;
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
          if (discardNudgeBurst()) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
        }
        if (e.key === "Escape" && dragOpRef.current) {
          e.preventDefault();
          e.stopPropagation();
          dragOpRef.current = null;
          dragPreviewRef.current = null;
          setDragPreview(null);
          setSnapGuides([]);
          setMarquee(null);
          setStrokeDraft(null);
          return;
        }
        if (compareOpen) {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setCompareOpen(false);
          }
          return;
        }
        if (previewMedia) {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setPreviewMedia(null);
          }
          return;
        }
        if (presenting) {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setPresenting(false);
            return;
          }
          if (e.key === "ArrowRight" || e.key === " ") {
            e.preventDefault();
            goSlide(slideIndex + 1);
            return;
          }
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            goSlide(slideIndex - 1);
            return;
          }
        }
        if (isDeleteItemKey(e)) {
          if (selectedShapeId) {
            const sh = (layout.shapes ?? []).find((s) => s.id === selectedShapeId);
            if (sh && !sh.locked) {
              e.preventDefault();
              void conductor.dispatch("moodboard.removeShape", { shapeId: sh.id });
              setSelectedShapeId(null);
            }
            return;
          }
          if (selectedIds.length > 0) {
            e.preventDefault();
            useSheetStore.getState().deleteRows(selectedIds as never[]);
            setSelectedIds([]);
          } else if (selection.rowId) {
            e.preventDefault();
            useSheetStore.getState().deleteRows([selection.rowId]);
          }
          return;
        }
        if (
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey &&
          (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight")
        ) {
          const rowIdsToNudge =
            selectedIds.length > 0
              ? selectedIds
              : selection.rowId && layout.cards[String(selection.rowId)]
                ? [String(selection.rowId)]
                : [];
          const hasTarget =
            selectedShapeId || selectedSwatchId || selectedPinId || rowIdsToNudge.length > 0;
          if (hasTarget) {
            const step = e.shiftKey ? 16 : 1;
            const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
            const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
            const baseLayout = nudgeBurstRef.current?.layout ?? layout;
            const res = nudgeMoodboardSelection(
              baseLayout,
              {
                ...(rowIdsToNudge.length > 0 ? { rowIds: rowIdsToNudge } : {}),
                ...(selectedShapeId ? { shapeIds: [selectedShapeId] } : {}),
                ...(selectedSwatchId ? { swatchIds: [selectedSwatchId] } : {}),
                ...(selectedPinId ? { pinIds: [selectedPinId] } : {}),
              },
              dx,
              dy,
              { snap: false },
            );
            if (res.changed) {
              e.preventDefault();
              if (nudgeBurstRef.current?.timer) clearTimeout(nudgeBurstRef.current.timer);
              const timer = setTimeout(() => {
                flushNudgeBurst();
              }, 400);
              nudgeBurstRef.current = { layout: res.layout, timer };
              dragPreviewRef.current = { layout: res.layout, changed: true };
              setDragPreview(res.layout);
            }
            return;
          }
          const vp = viewportRef.current;
          if (vp) {
            e.preventDefault();
            const panStep = e.shiftKey ? 180 : 80;
            if (e.key === "ArrowLeft") vp.scrollLeft = Math.max(0, vp.scrollLeft - panStep);
            else if (e.key === "ArrowRight") vp.scrollLeft = vp.scrollLeft + panStep;
            else if (e.key === "ArrowUp") vp.scrollTop = Math.max(0, vp.scrollTop - panStep);
            else if (e.key === "ArrowDown") vp.scrollTop = vp.scrollTop + panStep;
            return;
          }
        }
        if (e.code === "BracketRight" || e.code === "BracketLeft") {
          const rowIdsZ =
            selectedIds.length > 0
              ? selectedIds
              : selection.rowId && layout.cards[String(selection.rowId)]
                ? [String(selection.rowId)]
                : [];
          if (rowIdsZ.length > 0 || selectedShapeId || selectedSwatchId || selectedPinId) {
            e.preventDefault();
            flushNudgeBurst();
            const extreme = e.shiftKey || e.ctrlKey || e.metaKey;
            const direction =
              e.code === "BracketRight"
                ? extreme
                  ? "front"
                  : "forward"
                : extreme
                  ? "back"
                  : "backward";
            void conductor.dispatch("moodboard.reorderZ", {
              ...(rowIdsZ.length > 0 ? { rowIds: rowIdsZ } : {}),
              ...(selectedShapeId ? { shapeIds: [selectedShapeId] } : {}),
              ...(selectedSwatchId ? { swatchIds: [selectedSwatchId] } : {}),
              ...(selectedPinId ? { pinIds: [selectedPinId] } : {}),
              direction,
            });
            return;
          }
        }
        if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "d") {
          const rowIdsToDup =
            selectedIds.length > 0
              ? selectedIds
              : selection.rowId && layout.cards[String(selection.rowId)]
                ? [String(selection.rowId)]
                : [];
          if (rowIdsToDup.length > 0 || selectedShapeId || selectedSwatchId || selectedPinId) {
            e.preventDefault();
            void conductor
              .dispatch("moodboard.duplicateItems", {
                ...(rowIdsToDup.length > 0 ? { rowIds: rowIdsToDup } : {}),
                ...(selectedShapeId ? { shapeIds: [selectedShapeId] } : {}),
                ...(selectedSwatchId ? { swatchIds: [selectedSwatchId] } : {}),
                ...(selectedPinId ? { pinIds: [selectedPinId] } : {}),
              })
              .then((res) => {
                if (!res.ok) return;
                const out = res.result as {
                  rowIds?: string[];
                  shapeIds?: string[];
                  swatchIds?: string[];
                  pinIds?: string[];
                };
                if (out.rowIds?.length) setSelectedIds(out.rowIds);
                if (out.shapeIds?.[0]) setSelectedShapeId(out.shapeIds[0]);
                if (out.swatchIds?.[0]) setSelectedSwatchId(out.swatchIds[0]);
                if (out.pinIds?.[0]) setSelectedPinId(out.pinIds[0]);
              });
          }
          return;
        }
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const k = e.key.toLowerCase();
        if (k === "v") {
          setDrawMode("off");
          setEyedropperActive(false);
          setConnectMode(false);
        } else if (k === "p") {
          setDrawMode((c) => (c === "pen" ? "off" : "pen"));
          if (drawColor === "#facc15") setDrawColor("#1f2937");
          setEyedropperActive(false);
          setConnectMode(false);
        } else if (k === "h") {
          setDrawMode((c) => (c === "highlighter" ? "off" : "highlighter"));
          if (drawColor === "#1f2937") setDrawColor("#facc15");
          setEyedropperActive(false);
          setConnectMode(false);
        } else if (k === "i") {
          setEyedropperActive((c) => !c);
          setDrawMode("off");
          setConnectMode(false);
        }
      }}
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        outline: "none",
      }}
    >
      {/* Tabbed Design Board Ribbon (hidden in Presentation Mode) */}
      {!presenting && !deckActive && (() => {
        const activeBoardFilterCount = (boardSearch.trim() ? 1 : 0) + (boardFilter !== "all" ? 1 : 0);
        const exportMenuItems = (
          <>
            <button
              type="button"
              className="tool"
              data-moodboard-export="pdf"
              disabled={exportingFormat !== null}
              onClick={() => { setExportMenuOpen(false); void exportMoodboard("pdf"); }}
              title={tr("Export Design Board as vector PDF")}
            >
              {tr("Export PDF")}
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-sheet-composer
              onClick={() => { setExportMenuOpen(false); void conductor.dispatch("view.openSheetComposer", {}); }}
              title={tr("Compose numbered multi-page architectural sheets (ID-01, ID-02…) with live preview")}
            >
              {tr("Sheet Composer…")}
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-export="pdf-11x17"
              disabled={exportingFormat !== null}
              onClick={() => { setExportMenuOpen(false); void exportMoodboard("pdf", { size: "11x17 landscape", titleBlock: true }); }}
              title={tr("Export 11×17 architectural sheet PDF with title block")}
            >
              {tr("PDF 11×17 (Title Block)")}
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-export="pdf-arch-d"
              disabled={exportingFormat !== null}
              onClick={() => { setExportMenuOpen(false); void exportMoodboard("pdf", { size: "ARCH D landscape", titleBlock: true }); }}
              title={tr("Export ARCH D architectural sheet PDF with title block")}
            >
              {tr("PDF ARCH D (Title Block)")}
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-export="pdf-sheet-set"
              disabled={exportingFormat !== null || layout.frames.length === 0}
              onClick={() => { setExportMenuOpen(false); void exportMoodboard("pdf", { size: "11x17 landscape", titleBlock: true, perSection: true }); }}
              title={tr("Export one numbered architectural PDF sheet (ID-01, ID-02…) per section frame")}
            >
              {tr("PDF Sheet Set (ID-01…)")}
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-export="png"
              disabled={exportingFormat !== null}
              onClick={() => { setExportMenuOpen(false); void exportMoodboard("png"); }}
              title={tr("Export Design Board as PNG image")}
            >
              PNG
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-export="svg"
              disabled={exportingFormat !== null}
              onClick={() => { setExportMenuOpen(false); void exportMoodboard("svg"); }}
              title={tr("Export Design Board as vector SVG")}
            >
              SVG
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-export="pptx"
              disabled={exportingFormat !== null}
              onClick={() => { setExportMenuOpen(false); void exportMoodboard("pptx"); }}
              title={tr("Export Design Board as PPTX")}
            >
              PPTX
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-export-ffe="csv"
              onClick={() => {
                setExportMenuOpen(false);
                void (async () => {
                  const res = await conductor.dispatch("moodboard.exportFinishSchedule", { format: "csv" });
                  if (!res.ok) {
                    useNoticeStore.getState().show(res.error ?? "Finish schedule export failed.", { tone: "refusal", undoAfter: null });
                    return;
                  }
                  const payload = res.result as { filename: string; csv?: string; count: number };
                  if (typeof payload.csv !== "string") return;
                  const bytes = new TextEncoder().encode(payload.csv);
                  let bin = "";
                  for (const b of bytes) bin += String.fromCharCode(b);
                  await saveAttachedFile(payload.filename, `data:text/csv;charset=utf-8;base64,${btoa(bin)}`, "text/csv");
                  useNoticeStore.getState().show(`Saved ${payload.filename} (${payload.count} item(s)).`);
                })();
              }}
              title={tr("Export Finish / FF&E Schedule as CSV")}
            >
              {tr("Finish CSV")}
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-export-ffe="xlsx"
              onClick={() => {
                setExportMenuOpen(false);
                void (async () => {
                  const res = await conductor.dispatch("moodboard.exportFinishSchedule", { format: "xlsx" });
                  if (!res.ok) {
                    useNoticeStore.getState().show(res.error ?? "Finish schedule export failed.", { tone: "refusal", undoAfter: null });
                    return;
                  }
                  const payload = res.result as { filename: string; xlsxBase64?: string; count: number };
                  if (!payload.xlsxBase64) return;
                  await saveAttachedFile(
                    payload.filename,
                    `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${payload.xlsxBase64}`,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                  );
                  useNoticeStore.getState().show(`Saved ${payload.filename} (${payload.count} item(s)).`);
                })();
              }}
              title={tr("Export Finish / FF&E Schedule as XLSX")}
            >
              {tr("Finish XLSX")}
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-export-ammb
              onClick={() => {
                setExportMenuOpen(false);
                void (async () => {
                  const res = await conductor.dispatch("moodboard.exportTemplate", {});
                  if (!res.ok) return;
                  const payload = res.result as { filename: string; json: string };
                  const bytes = new TextEncoder().encode(payload.json);
                  let bin = "";
                  bytes.forEach((b) => { bin += String.fromCharCode(b); });
                  await saveAttachedFile(payload.filename, `data:application/json;base64,${btoa(bin)}`, "application/json");
                  useNoticeStore.getState().show(`Exported Design Board template (${payload.filename}).`);
                })();
              }}
              title={tr("Export frames, swatches, and shapes as .ammb template")}
            >
              .ammb ↗
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-import-ammb
              onClick={() => { setExportMenuOpen(false); ammbInputRef.current?.click(); }}
              title={tr("Import a .ammb Design Board template")}
            >
              .ammb ↙
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-export-html
              onClick={() => {
                setExportMenuOpen(false);
                void (async () => {
                  const res = await conductor.dispatch("view.exportClientHandout", {});
                  const payload = res.ok
                    ? (res.result as { filename?: string; mime?: string; base64?: string; error?: string })
                    : { error: res.error };
                  if (payload.error || !payload.base64 || !payload.filename || !payload.mime) {
                    useNoticeStore.getState().show(payload.error ?? "HTML handout export failed.", { tone: "refusal", undoAfter: null });
                    return;
                  }
                  await saveAttachedFile(payload.filename, `data:${payload.mime};base64,${payload.base64}`, payload.mime);
                  useNoticeStore.getState().show(`Exported ${payload.filename}`);
                })();
              }}
              title={tr("Export self-contained interactive HTML client handout")}
            >
              {tr("Handout (.html)")}
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-export-recap-md
              onClick={() => {
                setExportMenuOpen(false);
                void (async () => {
                  const res = await conductor.dispatch("moodboard.exportMeetingRecap", { format: "md", includeDeckNotes: true });
                  const payload = res.ok
                    ? (res.result as { filename?: string; mime?: string; markdown?: string; error?: string })
                    : { error: res.error };
                  if (payload.error || !payload.filename || !payload.mime || payload.markdown === undefined) {
                    useNoticeStore.getState().show(payload.error ?? "Meeting recap export failed.", { tone: "refusal", undoAfter: null });
                    return;
                  }
                  const b64 = btoa(unescape(encodeURIComponent(payload.markdown)));
                  await saveAttachedFile(payload.filename, `data:${payload.mime};base64,${b64}`, payload.mime);
                  useNoticeStore.getState().show(`Exported ${payload.filename}`);
                })();
              }}
              title={tr("Export meeting recap summary as Markdown")}
            >
              {tr("Meeting Recap (.md)")}
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-export-recap-pdf
              onClick={() => {
                setExportMenuOpen(false);
                void (async () => {
                  const res = await conductor.dispatch("moodboard.exportMeetingRecap", { format: "pdf", includeDeckNotes: true });
                  const payload = res.ok
                    ? (res.result as { filename?: string; mime?: string; base64?: string; error?: string })
                    : { error: res.error };
                  if (payload.error || !payload.filename || !payload.mime || !payload.base64) {
                    useNoticeStore.getState().show(payload.error ?? "Meeting recap PDF export failed.", { tone: "refusal", undoAfter: null });
                    return;
                  }
                  await saveAttachedFile(payload.filename, `data:${payload.mime};base64,${payload.base64}`, payload.mime);
                  useNoticeStore.getState().show(`Exported ${payload.filename}`);
                })();
              }}
              title={tr("Export meeting recap summary as 11×17 PDF")}
            >
              {tr("Meeting Recap (PDF)")}
            </button>
          </>
        );
        return (
          <div data-moodboard-toolbar data-board-ribbon="true" data-ribbon-open={!ribbonCollapsed ? "true" : "false"}>
            {/* Hidden file inputs remain mounted regardless of active ribbon tab */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.pdf,.dwg,.dxf,.rvt,.rfa,.skp,.3dm,.ifc,.amed,.csv,.xlsx,.docx,.txt,*"
              style={{ display: "none" }}
              onChange={(e) => {
                const list = Array.from(e.target.files ?? []);
                const rowOverride = replaceFileRowRef.current ?? undefined;
                replaceFileRowRef.current = null;
                e.target.value = "";
                if (list.length > 0) void pinFilesAt(list, 64, 64, rowOverride);
              }}
            />
            <input
              ref={ammbInputRef}
              type="file"
              accept=".ammb,.json,application/json"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                void f.text().then(async (txt) => {
                  const r = await conductor.dispatch("moodboard.importTemplate", { json: txt });
                  const err = !r.ok ? r.error : (r.result as { error?: string } | null)?.error;
                  if (err) useNoticeStore.getState().show(err, { tone: "refusal", undoAfter: null });
                });
              }}
            />
            <input
              ref={feedbackInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                void f.text().then(async (txt) => {
                  const r = await conductor.dispatch("moodboard.importClientFeedback", { payload: txt });
                  const payload = r.ok
                    ? (r.result as {
                        updated?: number;
                        commented?: number;
                        pinsAdded?: number;
                        votesRecorded?: number;
                        reviewer?: string;
                        error?: string;
                      })
                    : { error: r.error };
                  if (payload.error) {
                    useNoticeStore.getState().show(payload.error, { tone: "refusal", undoAfter: null });
                  } else {
                    setFeedbackSummary({
                      updated: payload.updated ?? 0,
                      commented: payload.commented ?? 0,
                      pinsAdded: payload.pinsAdded ?? 0,
                      votesRecorded: payload.votesRecorded ?? 0,
                      reviewer: payload.reviewer ?? "Client",
                    });
                    useNoticeStore.getState().show(
                      `Applied client review (${payload.updated ?? 0} stamps, ${payload.commented ?? 0} notes).`,
                    );
                  }
                });
              }}
            />
            <input
              ref={paletteInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                void f.text().then(async (txt) => {
                  const parsed = parseMoodboardPalette(txt);
                  if (!parsed.ok) {
                    useNoticeStore.getState().show(parsed.error, { tone: "refusal", undoAfter: null });
                    return;
                  }
                  const r = await conductor.dispatch("moodboard.importPalette", { swatches: parsed.swatches });
                  if (!r.ok) {
                    useNoticeStore.getState().show(r.error, { tone: "refusal", undoAfter: null });
                  } else {
                    const payload = r.result as { added?: number; total?: number };
                    useNoticeStore.getState().show(`Imported ${payload.added ?? 0} swatches (${payload.total ?? 0} total).`);
                  }
                });
              }}
            />
            <input
              ref={swatchTextureInputRef}
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                const targetId = swatchTextureTargetRef.current;
                e.target.value = "";
                swatchTextureTargetRef.current = null;
                if (!f || !targetId) return;
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === "string") {
                    void conductor.dispatch("moodboard.updateSwatch", { swatchId: targetId, textureUrl: reader.result });
                  }
                };
                reader.readAsDataURL(f);
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                void fileToDataUrl(file).then((dataUrl) =>
                  conductor.dispatch("moodboard.addFileCard", {
                    name: file.name || `photo-${Date.now()}.jpg`,
                    mime: file.type || "image/jpeg",
                    dataUrl,
                    x: Math.round(120 - pan.x / Math.max(0.25, zoom)),
                    y: Math.round(120 - pan.y / Math.max(0.25, zoom)),
                  }),
                );
              }}
            />

            {/* Tier 1: Mode switcher + folder tabs + always-reachable pinned actions */}
            <div data-ribbon-tabs="true">
              <div data-ribbon-strip-item="true">
                <div
                  role="group"
                  aria-label={tr("Board mode")}
                  data-board-mode-toggle
                  style={{
                    display: "inline-flex",
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                    overflow: "hidden",
                  }}
                >
                  <button
                    type="button"
                    data-board-mode="kanban"
                    data-ribbon-mode-btn=""
                    aria-pressed={mode === "kanban"}
                    onClick={() => onChangeMode("kanban")}
                  >
                    <RibbonIcon name="kanban" size={12} />
                    <span>{tr("Kanban")}</span>
                  </button>
                  <button
                    type="button"
                    data-board-mode="moodboard"
                    data-ribbon-mode-btn=""
                    aria-pressed={mode === "moodboard"}
                    onClick={() => onChangeMode("moodboard")}
                  >
                    <RibbonIcon name="designBoard" size={12} />
                    <span>{tr("Design Board")}</span>
                  </button>
                </div>
              </div>
              <div
                role="tablist"
                aria-label={tr("Design Board ribbon")}
                data-ribbon-tablist="true"
                onKeyDown={(e) =>
                  onRibbonTabListKeyDown(e, DESIGN_BOARD_RIBBON_TABS, boardTab, (next) => {
                    setBoardTab(next);
                    setRibbonCollapsed(false);
                  })
                }
              >
                {(
                  [
                    ["canvas", tr("Canvas"), "canvas", 0],
                    ["create", tr("Create"), "create", 0],
                    ["review", tr("Review"), "review", activeBoardFilterCount],
                    ["export", tr("Export"), "export", 0],
                  ] as readonly [DesignBoardRibbonTab, string, RibbonIconName, number][]
                ).map(([id, label, icon, badge]) => {
                  const isOpen = !ribbonCollapsed && boardTab === id;
                  const isRemembered = ribbonCollapsed && boardTab === id;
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
                          setBoardTab(id);
                          setRibbonCollapsed(false);
                        }
                      }}
                    >
                      <RibbonIcon name={icon} />
                      <span>{label}</span>
                      {badge > 0 && <span data-ribbon-badge="true">{badge}</span>}
                      {isOpen && <span data-ribbon-tab-flag="true" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
              {peers.length > 0 && (
                <div
                  data-ribbon-strip-item="true"
                  data-moodboard-peers
                  title={peers.map((p) => p.name).join(", ")}
                >
                  {peers.slice(0, 4).map((peer) => (
                    <span
                      key={peer.clientId}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "1px 6px",
                        borderRadius: 999,
                        fontSize: 10,
                        border: `1px solid ${peer.color}`,
                        color: "var(--text)",
                        background: "var(--bg-app)",
                      }}
                    >
                      <span style={{ width: 6, height: 6, borderRadius: "50%", background: peer.color }} />
                      {peer.name}
                    </span>
                  ))}
                </div>
              )}
              {visibleCards.length < cardPlacements.length && (
                <span data-ribbon-strip-item="true" style={{ fontSize: 10, color: "var(--text-dim)" }} data-moodboard-culled-count>
                  {tr("Showing")} {visibleCards.length} / {cardPlacements.length}
                </span>
              )}
              <span style={{ flex: 1 }} />
              <div data-ribbon-strip-item="true">
                {activeBoardFilterCount > 0 && (ribbonCollapsed || boardTab !== "review") && (
                  <button
                    type="button"
                    data-ribbon-btn="pill"
                    data-active="true"
                    onClick={() => { setBoardSearch(""); setBoardFilter("all"); }}
                    title={tr("Clear board filter")}
                  >
                    <RibbonIcon name="clear" size={10} />
                    <span>{tr("Clear")} ({activeBoardFilterCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  data-ribbon-btn="icon"
                  data-moodboard-undo
                  disabled={!canUndo}
                  onClick={() => useSheetStore.getState().undo()}
                  aria-label={tr("Undo")}
                  title={tr("Undo last Design Board change")}
                >
                  <RibbonIcon name="undo" />
                </button>
                <button
                  type="button"
                  data-ribbon-btn="icon"
                  data-moodboard-redo
                  disabled={!canRedo}
                  onClick={() => useSheetStore.getState().redo()}
                  aria-label={tr("Redo")}
                  title={tr("Redo last undone Design Board change")}
                >
                  <RibbonIcon name="redo" />
                </button>
                <span data-ribbon-sep="true" aria-hidden="true" />
                <button
                  type="button"
                  data-ribbon-btn=""
                  data-moodboard-compare-toggle
                  disabled={compareTargets.length < 2}
                  aria-pressed={compareOpen}
                  onClick={openCompareMode}
                  title={tr("Compare two options side-by-side")}
                >
                  <RibbonIcon name="compare" />
                  <span>{tr("Compare")}</span>
                </button>
                <button
                  type="button"
                  data-ribbon-btn=""
                  data-moodboard-materials-toggle
                  aria-pressed={materialsOpen}
                  onClick={() => setMaterialsOpen((o) => !o)}
                  title={tr("Open workspace Material & Finish Library")}
                >
                  <RibbonIcon name="materials" />
                  <span>{tr("Materials")}</span>
                </button>
                <button
                  type="button"
                  data-ribbon-btn=""
                  data-moodboard-revisions-toggle
                  aria-pressed={revisionsOpen}
                  onClick={() => setRevisionsOpen((o) => !o)}
                  title={tr("Save, restore, or compare Design Board revisions")}
                >
                  <RibbonIcon name="revisions" />
                  <span>{tr("Revisions")}{(layout.revisions?.length ?? 0) > 0 ? ` (${layout.revisions!.length})` : ""}</span>
                </button>
                <button
                  type="button"
                  data-ribbon-btn=""
                  data-moodboard-layers-toggle
                  aria-pressed={layersOpen}
                  onClick={() => setLayersOpen((o) => !o)}
                  title={tr("Show or hide Design Board layers drawer")}
                >
                  <RibbonIcon name="layers" />
                  <span>{tr("Layers")}</span>
                </button>
                <span data-ribbon-sep="true" aria-hidden="true" />
                <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
                  <button
                    type="button"
                    data-ribbon-btn=""
                    data-moodboard-export-menu-toggle
                    data-active={exportMenuOpen ? "true" : undefined}
                    aria-expanded={exportMenuOpen}
                    onClick={() => setExportMenuOpen((v) => !v)}
                    title={tr("Export image/vector/templates and import/copy palettes")}
                  >
                    <RibbonIcon name="export" />
                    <span>{tr("Export & I/O ▾")}</span>
                  </button>
                  {exportMenuOpen && (
                    <div
                      className="toolbar-more-menu"
                      data-moodboard-export-menu
                      role="region"
                      aria-label={tr("Design Board export and templates")}
                    >
                      {exportMenuItems}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  data-ribbon-btn="primary"
                  data-moodboard-present-toggle
                  onClick={() => {
                    setLayersOpen(false);
                    setPresenting(true);
                    goSlide(0);
                  }}
                  title={tr("Quick Design Board walkthrough (use View → Present client deck for full deck, timer & markup)")}
                >
                  <RibbonIcon name="present" />
                  <span>{tr("Present")}</span>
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

            {/* Tier 2: Open folder drawer */}
            {!ribbonCollapsed && (
              <div
                key={boardTab}
                data-ribbon-tray="true"
                role="tabpanel"
                aria-label={tr(boardTab === "canvas" ? "Canvas" : boardTab === "create" ? "Create" : boardTab === "review" ? "Review" : "Export")}
              >
                {boardTab === "canvas" && (
                  <>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <Select
                          ariaLabel={tr("Auto-Arrange")}
                          value="masonry"
                          onChange={(v) => void conductor.dispatch("moodboard.autoArrange", { style: v as "masonry" | "grid" | "compact" })}
                          options={[
                            { value: "masonry", label: tr("Arrange: Masonry") },
                            { value: "grid", label: tr("Arrange: Grid") },
                            { value: "compact", label: tr("Arrange: Compact") },
                          ]}
                        />
                        <button
                          type="button"
                          data-ribbon-btn=""
                          onClick={() => void conductor.dispatch("moodboard.autoArrange", { style: "masonry" })}
                          title={tr("Auto-Arrange cards in masonry order")}
                        >
                          <RibbonIcon name="tidy" />
                          <span>{tr("Tidy")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-snap-toggle
                          aria-pressed={layout.snapToGrid}
                          onClick={() => void conductor.dispatch("moodboard.setBackground", { snapToGrid: !layout.snapToGrid })}
                        >
                          <RibbonIcon name="snap" />
                          <span>{layout.snapToGrid ? tr("Snap: On") : tr("Snap: Off")}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Layout")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <Select
                          ariaLabel={tr("Canvas background")}
                          value={layout.background}
                          onChange={(v) => void conductor.dispatch("moodboard.setBackground", { background: v as MoodboardBackground })}
                          options={MOODBOARD_BACKGROUNDS.map((bg) => ({
                            value: bg,
                            label: `${tr("Backdrop")}: ${tr(bg.charAt(0).toUpperCase() + bg.slice(1))}`,
                          }))}
                        />
                        <button
                          type="button"
                          data-ribbon-btn="icon"
                          aria-label={tr("Zoom out")}
                          onClick={() => setZoom((z) => Math.max(0.4, Math.round((z - 0.15) * 100) / 100))}
                        >
                          <RibbonIcon name="zoomOut" />
                        </button>
                        <button type="button" data-ribbon-btn="" onClick={fitAll} title={tr("Reset zoom and view all")}>
                          {Math.round(zoom * 100)}%
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn="icon"
                          aria-label={tr("Zoom in")}
                          onClick={() => setZoom((z) => Math.min(2.2, Math.round((z + 0.15) * 100) / 100))}
                        >
                          <RibbonIcon name="zoomIn" />
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-pan-toggle
                          aria-pressed={panToolActive}
                          onClick={() => setPanToolActive((v) => !v)}
                          title={tr("Pan canvas (or hold Space + drag)")}
                        >
                          <span>{tr("Pan")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-minimap-toggle
                          aria-pressed={showMinimap}
                          onClick={() => setShowMinimap((v) => !v)}
                          title={showMinimap ? tr("Hide mini-map") : tr("Show mini-map")}
                        >
                          <span>{tr("Mini-map")}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Surface")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-compact-toggle
                          aria-pressed={compactToolbar}
                          onClick={() => {
                            setExportMenuOpen(false);
                            toggleCompactToolbar();
                          }}
                          title={tr("Collapse export and palette tools into compact Studio menu")}
                        >
                          <RibbonIcon name="studio" />
                          <span>{tr("Studio")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-touch-toggle
                          aria-pressed={touchMode}
                          onClick={toggleTouchMode}
                          title={tr("Toggle Touch / iPad Studio Mode")}
                        >
                          <RibbonIcon name="touch" />
                          <span>{tr("Touch")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-camera-capture
                          onClick={() => cameraInputRef.current?.click()}
                          title={tr("Capture photo or choose site image for Design Board")}
                        >
                          <RibbonIcon name="camera" />
                          <span>{tr("Photo")}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Workspace")}</div>
                    </div>
                  </>
                )}
                {boardTab === "create" && (
                  <>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-add-files
                          onClick={() => {
                            replaceFileRowRef.current = null;
                            fileInputRef.current?.click();
                          }}
                          title={tr("Attach images, PDFs, or drawings onto the board")}
                        >
                          <RibbonIcon name="file" />
                          <span>{tr("+ Add Files")}</span>
                        </button>
                        <button type="button" data-ribbon-btn="" data-moodboard-add-note onClick={() => addNoteCard(72, 72)}>
                          <RibbonIcon name="note" />
                          <span>{tr("+ Note Card")}</span>
                        </button>
                        <button type="button" data-ribbon-btn="" data-moodboard-add-sticky onClick={() => addStickyCard(96, 96)}>
                          <RibbonIcon name="sticky" />
                          <span>{tr("+ Sticky")}</span>
                        </button>
                        <button type="button" data-ribbon-btn="" data-moodboard-add-swatch onClick={() => addSwatch(96, 96)}>
                          <RibbonIcon name="swatch" />
                          <span>{tr("+ Swatch")}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Cards & Notes")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button type="button" data-ribbon-btn="" data-moodboard-add-frame onClick={() => addFrame(40, 40)}>
                          <RibbonIcon name="frame" />
                          <span>{tr("+ Frame")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-add-shape
                          onClick={() =>
                            void conductor.dispatch("moodboard.addShape", {
                              kind: "rect",
                              x: 112 + ((layout.shapes?.length ?? 0) * 24) % 160,
                              y: 96 + ((layout.shapes?.length ?? 0) * 24) % 120,
                              w: 180,
                              h: 96,
                            })
                          }
                          title={tr("Add freeform vector shape (rect / circle / callout)")}
                        >
                          <RibbonIcon name="shape" />
                          <span>{tr("+ Shape")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-add-label
                          onClick={() =>
                            void conductor.dispatch("moodboard.addShape", {
                              kind: "text",
                              x: 128 + ((layout.shapes?.length ?? 0) * 20) % 160,
                              y: 72 + ((layout.shapes?.length ?? 0) * 20) % 120,
                              w: 200,
                              h: 44,
                              text: tr("Canvas note"),
                            })
                          }
                          title={tr("Add standalone canvas text label without creating a row")}
                        >
                          <RibbonIcon name="label" />
                          <span>{tr("+ Label")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-add-heading
                          onClick={() =>
                            void conductor.dispatch("moodboard.addShape", {
                              kind: "text",
                              x: 96 + ((layout.shapes?.length ?? 0) * 24) % 140,
                              y: 44 + ((layout.shapes?.length ?? 0) * 16) % 96,
                              w: 360,
                              h: 52,
                              fontSize: 22,
                              text: tr("Section Heading"),
                            })
                          }
                          title={tr("Add large editorial section heading to canvas")}
                        >
                          <RibbonIcon name="heading" />
                          <span>{tr("+ Heading")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-connect-mode
                          aria-pressed={connectMode}
                          onClick={() => {
                            setConnectMode((prev) => !prev);
                            setDrawMode("off");
                            setEyedropperActive(false);
                            setConnectFromRowId(null);
                          }}
                          title={tr("Click source card then destination card to link with an arrow")}
                        >
                          <RibbonIcon name="connect" />
                          <span>{connectMode ? (connectFromRowId ? tr("Pick Target…") : tr("Pick Source…")) : tr("Connect")}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Structure")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        {MOODBOARD_STROKE_MODES.map((modeKey) => {
                          const active = drawMode === modeKey;
                          return (
                            <button
                              key={modeKey}
                              type="button"
                              data-ribbon-btn=""
                              data-moodboard-draw={modeKey}
                              aria-pressed={active}
                              onClick={() => {
                                setDrawMode((cur) => {
                                  const next = cur === modeKey ? "off" : modeKey;
                                  if (next === "highlighter" && drawColor === "#1f2937") setDrawColor("#facc15");
                                  if (next === "pen" && drawColor === "#facc15") setDrawColor("#1f2937");
                                  return next;
                                });
                                setConnectMode(false);
                                setEyedropperActive(false);
                              }}
                              title={modeKey === "pen" ? tr("Draw freehand pen annotations on the board") : tr("Highlight areas on the board")}
                            >
                              <RibbonIcon name={modeKey === "pen" ? "pen" : "highlighter"} />
                              <span>{modeKey === "pen" ? tr("Pen") : tr("Highlighter")}</span>
                            </button>
                          );
                        })}
                        {drawMode !== "off" && (
                          <input
                            type="color"
                            aria-label={tr("Ink color")}
                            data-moodboard-draw-color
                            value={drawColor}
                            onChange={(e) => setDrawColor(e.target.value)}
                            style={{ width: 24, height: 24, padding: 1, border: "1px solid var(--border)", borderRadius: 4, background: "transparent", cursor: "pointer" }}
                          />
                        )}
                        {(layout.strokes?.length ?? 0) > 0 && (
                          <button
                            type="button"
                            data-ribbon-btn=""
                            data-moodboard-clear-ink
                            onClick={() => void conductor.dispatch("moodboard.clearStrokes", {})}
                            title={tr("Clear all freehand pen and highlighter ink strokes")}
                          >
                            <RibbonIcon name="clear" size={11} />
                            <span>{tr("Clear ink")}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-eyedropper
                          aria-pressed={eyedropperActive}
                          onClick={() => {
                            setEyedropperActive((prev) => !prev);
                            setDrawMode("off");
                            setConnectMode(false);
                          }}
                          title={tr("Click any pinned image card to sample a color swatch")}
                        >
                          <RibbonIcon name="eyedropper" />
                          <span>{eyedropperActive ? tr("Sample image…") : tr("Eyedropper")}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Markup")}</div>
                    </div>
                  </>
                )}
                {boardTab === "review" && (
                  <>
                    <div data-ribbon-group="true" data-moodboard-filter-bar>
                      <div data-ribbon-group-controls="true">
                        <div data-ribbon-search="true">
                          <RibbonIcon name="search" size={12} />
                          <input
                            type="search"
                            data-moodboard-search
                            aria-label={tr("Search Design Board")}
                            placeholder={tr("Search board…")}
                            value={boardSearch}
                            onChange={(e) => setBoardSearch(e.target.value)}
                            style={{ width: 132 }}
                          />
                        </div>
                        {MOODBOARD_QUICK_FILTERS.map((f) => {
                          const active = boardFilter === f;
                          const label =
                            f === "all"
                              ? tr("All")
                              : f === "approved"
                                ? tr("Approved")
                                : f === "revise"
                                  ? tr("Revise")
                                  : f === "hold"
                                    ? tr("Hold")
                                    : f === "unstamped"
                                      ? tr("Unstamped")
                                      : tr("Spec Keyed");
                          return (
                            <button
                              key={f}
                              type="button"
                              data-ribbon-btn="pill"
                              data-moodboard-filter={f}
                              aria-pressed={active}
                              onClick={() => setBoardFilter(f)}
                            >
                              {label}
                            </button>
                          );
                        })}
                        {isFilteringBoard && (
                          <>
                            <span data-moodboard-filter-count style={{ color: "var(--text-dim)", fontSize: 10.5 }}>
                              {matchedCardIds.size} {tr("matched")}
                            </span>
                            <button
                              type="button"
                              data-ribbon-btn=""
                              data-moodboard-focus-matches
                              disabled={matchedCardIds.size === 0}
                              onClick={focusMatches}
                              title={tr("Pan and zoom to matching cards")}
                            >
                              {tr("Focus")}
                            </button>
                            <button
                              type="button"
                              data-ribbon-btn="icon"
                              onClick={() => {
                                setBoardSearch("");
                                setBoardFilter("all");
                              }}
                              aria-label={tr("Clear board filter")}
                              title={tr("Clear board filter")}
                            >
                              <RibbonIcon name="clear" size={11} />
                            </button>
                          </>
                        )}
                      </div>
                      <div data-ribbon-group-label="true">{tr("Filter")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-auto-key
                          onClick={() => void conductor.dispatch("moodboard.autoKeySpecs", { overwrite: false })}
                          title={tr("Number Design Board cards (01, 02…) and swatches for legends")}
                        >
                          <RibbonIcon name="key" />
                          <span>{tr("Spec Keys (01…)")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-palette-copy
                          disabled={layout.swatches.length === 0}
                          onClick={() => {
                            const md = formatPaletteSpecMarkdown(sheet.name, layout.swatches);
                            void (async () => {
                              try {
                                await navigator.clipboard?.writeText(md);
                                useNoticeStore.getState().show("Copied palette specs (Markdown + CSS variables).");
                              } catch {
                                useNoticeStore.getState().show("Could not access clipboard — use Palette ↗ to export.", { tone: "refusal", undoAfter: null });
                              }
                            })();
                          }}
                          title={tr("Copy palette table and CSS custom properties to clipboard")}
                        >
                          <RibbonIcon name="copy" />
                          <span>{tr("Copy specs")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-palette-export
                          disabled={layout.swatches.length === 0}
                          onClick={() => {
                            void (async () => {
                              const json = serializeMoodboardPalette(sheet.name, layout.swatches, new Date().toISOString());
                              const bytes = new TextEncoder().encode(json);
                              let bin = "";
                              bytes.forEach((b) => { bin += String.fromCharCode(b); });
                              const stem = (sheet.name || "moodboard").replace(/[^\w-]+/g, "_") || "moodboard";
                              await saveAttachedFile(`${stem}-palette.json`, `data:application/json;base64,${btoa(bin)}`, "application/json");
                              useNoticeStore.getState().show(`Exported ${layout.swatches.length} palette swatches (${stem}-palette.json).`);
                            })();
                          }}
                          title={tr("Export swatches and material finish specs as reusable JSON palette")}
                        >
                          <RibbonIcon name="upload" />
                          <span>{tr("Palette")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-palette-import
                          onClick={() => paletteInputRef.current?.click()}
                          title={tr("Import a material color palette (.json)")}
                        >
                          <RibbonIcon name="download" />
                          <span>{tr("Palette")}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Specs & Palette")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-sync-schedule
                          onClick={() => {
                            void conductor
                              .dispatch("moodboard.createScheduleMilestones", selectedIds.length > 0 ? { rowIds: selectedIds } : {})
                              .then((res) => {
                                const out = res.ok ? (res.result as { created?: number; skipped?: number; targetSheet?: string; error?: string }) : { error: res.error };
                                if (out.error) {
                                  useNoticeStore.getState().show(out.error, { tone: "refusal", undoAfter: null });
                                } else {
                                  useNoticeStore.getState().show(
                                    `Synced to ${out.targetSheet ?? "Schedule"}: ${out.created ?? 0} added, ${out.skipped ?? 0} already linked.`,
                                  );
                                }
                              });
                          }}
                          title={tr("Create linked submittal tasks on the project Schedule")}
                        >
                          <RibbonIcon name="sync" />
                          <span>{tr("Sync to Schedule")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-import-feedback
                          onClick={() => feedbackInputRef.current?.click()}
                          title={tr("Import client approval stamps & notes from a handout feedback .json file")}
                        >
                          <RibbonIcon name="download" />
                          <span>{tr("Import Feedback…")}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Sync & Client")}</div>
                    </div>
                  </>
                )}
                {boardTab === "export" && (
                  <>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-export="pdf"
                          disabled={exportingFormat !== null}
                          onClick={() => void exportMoodboard("pdf")}
                          title={tr("Export Design Board as vector PDF")}
                        >
                          <RibbonIcon name="pdf" />
                          <span>{tr("PDF")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-sheet-composer
                          onClick={() => void conductor.dispatch("view.openSheetComposer", {})}
                          title={tr("Compose numbered multi-page architectural sheets (ID-01, ID-02…) with live preview")}
                        >
                          <RibbonIcon name="sheet" />
                          <span>{tr("Sheet Composer…")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-export="pdf-11x17"
                          disabled={exportingFormat !== null}
                          onClick={() => void exportMoodboard("pdf", { size: "11x17 landscape", titleBlock: true })}
                          title={tr("Export 11×17 architectural sheet PDF with title block")}
                        >
                          <span>11×17</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-export="pdf-arch-d"
                          disabled={exportingFormat !== null}
                          onClick={() => void exportMoodboard("pdf", { size: "ARCH D landscape", titleBlock: true })}
                          title={tr("Export ARCH D architectural sheet PDF with title block")}
                        >
                          <span>ARCH D</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-header-btn
                          data-active={layout.exportHeader ? "true" : undefined}
                          onClick={() => {
                            setHeaderClientDraft(layout.exportHeader?.clientName ?? "");
                            setHeaderSubtitleDraft(layout.exportHeader?.subtitle ?? "");
                            setHeaderLogoDraft(layout.exportHeader?.logoDataUrl ?? "");
                            setHeaderDialogOpen(true);
                          }}
                          title={tr("Set client name, subtitle, and studio logo for exported PDF/PPTX cover headers")}
                        >
                          <RibbonIcon name="style" />
                          <span>{tr("Cover…")}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Sheets & PDF")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-export-html
                          onClick={() => {
                            void (async () => {
                              const res = await conductor.dispatch("view.exportClientHandout", {});
                              const payload = res.ok
                                ? (res.result as { filename?: string; mime?: string; base64?: string; error?: string })
                                : { error: res.error };
                              if (payload.error || !payload.base64 || !payload.filename || !payload.mime) {
                                useNoticeStore.getState().show(payload.error ?? "HTML handout export failed.", { tone: "refusal", undoAfter: null });
                                return;
                              }
                              await saveAttachedFile(payload.filename, `data:${payload.mime};base64,${payload.base64}`, payload.mime);
                              useNoticeStore.getState().show(`Exported ${payload.filename}`);
                            })();
                          }}
                          title={tr("Export self-contained interactive HTML client handout")}
                        >
                          <RibbonIcon name="handout" />
                          <span>{tr("Handout")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-export-recap-md
                          onClick={() => {
                            void (async () => {
                              const res = await conductor.dispatch("moodboard.exportMeetingRecap", { format: "md", includeDeckNotes: true });
                              const payload = res.ok
                                ? (res.result as { filename?: string; mime?: string; markdown?: string; error?: string })
                                : { error: res.error };
                              if (payload.error || !payload.filename || !payload.mime || payload.markdown === undefined) {
                                useNoticeStore.getState().show(payload.error ?? "Meeting recap export failed.", { tone: "refusal", undoAfter: null });
                                return;
                              }
                              const b64 = btoa(unescape(encodeURIComponent(payload.markdown)));
                              await saveAttachedFile(payload.filename, `data:${payload.mime};base64,${b64}`, payload.mime);
                              useNoticeStore.getState().show(`Exported ${payload.filename}`);
                            })();
                          }}
                          title={tr("Export meeting recap summary as Markdown")}
                        >
                          <RibbonIcon name="recap" />
                          <span>{tr("Recap MD")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-export-recap-pdf
                          onClick={() => {
                            void (async () => {
                              const res = await conductor.dispatch("moodboard.exportMeetingRecap", { format: "pdf", includeDeckNotes: true });
                              const payload = res.ok
                                ? (res.result as { filename?: string; mime?: string; base64?: string; error?: string })
                                : { error: res.error };
                              if (payload.error || !payload.filename || !payload.mime || !payload.base64) {
                                useNoticeStore.getState().show(payload.error ?? "Meeting recap PDF export failed.", { tone: "refusal", undoAfter: null });
                                return;
                              }
                              await saveAttachedFile(payload.filename, `data:${payload.mime};base64,${payload.base64}`, payload.mime);
                              useNoticeStore.getState().show(`Exported ${payload.filename}`);
                            })();
                          }}
                          title={tr("Export meeting recap summary as 11×17 PDF")}
                        >
                          <RibbonIcon name="recap" />
                          <span>{tr("Recap PDF")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-export-ffe="csv"
                          onClick={() => {
                            void (async () => {
                              const res = await conductor.dispatch("moodboard.exportFinishSchedule", { format: "csv" });
                              if (!res.ok) {
                                useNoticeStore.getState().show(res.error ?? "Finish schedule export failed.", { tone: "refusal", undoAfter: null });
                                return;
                              }
                              const payload = res.result as { filename: string; csv?: string; count: number };
                              if (typeof payload.csv !== "string") return;
                              const bytes = new TextEncoder().encode(payload.csv);
                              let bin = "";
                              for (const b of bytes) bin += String.fromCharCode(b);
                              await saveAttachedFile(payload.filename, `data:text/csv;charset=utf-8;base64,${btoa(bin)}`, "text/csv");
                              useNoticeStore.getState().show(`Saved ${payload.filename} (${payload.count} item(s)).`);
                            })();
                          }}
                          title={tr("Export Finish / FF&E Schedule as CSV")}
                        >
                          <RibbonIcon name="csv" />
                          <span>{tr("FF&E CSV")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-export-ffe="xlsx"
                          onClick={() => {
                            void (async () => {
                              const res = await conductor.dispatch("moodboard.exportFinishSchedule", { format: "xlsx" });
                              if (!res.ok) {
                                useNoticeStore.getState().show(res.error ?? "Finish schedule export failed.", { tone: "refusal", undoAfter: null });
                                return;
                              }
                              const payload = res.result as { filename: string; xlsxBase64?: string; count: number };
                              if (!payload.xlsxBase64) return;
                              await saveAttachedFile(
                                payload.filename,
                                `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${payload.xlsxBase64}`,
                                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                              );
                              useNoticeStore.getState().show(`Saved ${payload.filename} (${payload.count} item(s)).`);
                            })();
                          }}
                          title={tr("Export Finish / FF&E Schedule as XLSX")}
                        >
                          <RibbonIcon name="csv" />
                          <span>{tr("FF&E XLSX")}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Client & Finishes")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button type="button" data-ribbon-btn="" data-moodboard-export="png" disabled={exportingFormat !== null} onClick={() => void exportMoodboard("png")} title={tr("Export Design Board as PNG image")}>
                          PNG
                        </button>
                        <button type="button" data-ribbon-btn="" data-moodboard-export="svg" disabled={exportingFormat !== null} onClick={() => void exportMoodboard("svg")} title={tr("Export Design Board as vector SVG")}>
                          SVG
                        </button>
                        <button type="button" data-ribbon-btn="" data-moodboard-export="pptx" disabled={exportingFormat !== null} onClick={() => void exportMoodboard("pptx")} title={tr("Export Design Board as PPTX")}>
                          PPTX
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-export-ammb
                          onClick={() => {
                            void (async () => {
                              const res = await conductor.dispatch("moodboard.exportTemplate", {});
                              if (!res.ok) return;
                              const payload = res.result as { filename: string; json: string };
                              const bytes = new TextEncoder().encode(payload.json);
                              let bin = "";
                              bytes.forEach((b) => { bin += String.fromCharCode(b); });
                              await saveAttachedFile(payload.filename, `data:application/json;base64,${btoa(bin)}`, "application/json");
                              useNoticeStore.getState().show(`Exported Design Board template (${payload.filename}).`);
                            })();
                          }}
                          title={tr("Export frames, swatches, and shapes as .ammb template")}
                        >
                          <RibbonIcon name="upload" size={11} />
                          <span>.ammb</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-moodboard-import-ammb
                          onClick={() => ammbInputRef.current?.click()}
                          title={tr("Import a .ammb Design Board template")}
                        >
                          <RibbonIcon name="download" size={11} />
                          <span>.ammb</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Files")}</div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Multi-selection alignment & batch styling bar (appears contextually when 2+ items selected) */}
            {(() => {
              const totalSelCount =
                selectedIds.length +
                (selectedShapeId ? 1 : 0) +
                (selectedSwatchId ? 1 : 0) +
                (selectedPinId ? 1 : 0);
              if (totalSelCount < 2) return null;
              const mixedPayload = {
                rowIds: selectedIds,
                ...(selectedShapeId ? { shapeIds: [selectedShapeId] } : {}),
                ...(selectedSwatchId ? { swatchIds: [selectedSwatchId] } : {}),
                ...(selectedPinId ? { pinIds: [selectedPinId] } : {}),
              };
              return (
              <div
                data-moodboard-align-bar
                style={{
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 4,
                  padding: "4px 10px",
                  borderTop: "1px solid var(--border)",
                  background: "color-mix(in srgb, var(--accent) 8%, var(--bg-panel))",
                  fontSize: 11,
                }}
              >
                <span style={{ fontSize: 10, fontWeight: 600, color: "var(--text)" }} data-moodboard-selection-count>
                  {totalSelCount} {tr("selected")}
                </span>
                {(["left", "center", "right", "top", "middle", "bottom"] as MoodboardAlignEdge[]).map((edge) => (
                  <button
                    key={edge}
                    type="button"
                    className="tool"
                    data-moodboard-align={edge}
                    onClick={() => void conductor.dispatch("moodboard.alignCards", { ...mixedPayload, edge })}
                    title={`${tr("Align")}: ${tr(edge)}`}
                  >
                    {edge[0]!.toUpperCase()}
                  </button>
                ))}
                {selectedIds.length >= 2 && (
                  <>
                <button
                  type="button"
                  className="tool"
                  data-moodboard-match="width"
                  onClick={() => void conductor.dispatch("moodboard.matchCardSize", { rowIds: selectedIds, axis: "width" })}
                  title={tr("Match width of selected cards")}
                >
                  {tr("Match W")}
                </button>
                <button
                  type="button"
                  className="tool"
                  data-moodboard-match="height"
                  onClick={() => void conductor.dispatch("moodboard.matchCardSize", { rowIds: selectedIds, axis: "height" })}
                  title={tr("Match height of selected cards")}
                >
                  {tr("Match H")}
                </button>
                <button
                  type="button"
                  className="tool"
                  data-moodboard-match="both"
                  onClick={() => void conductor.dispatch("moodboard.matchCardSize", { rowIds: selectedIds, axis: "both" })}
                  title={tr("Match width and height of selected cards")}
                >
                  {tr("Match Both")}
                </button>
                  </>
                )}
                <button
                  type="button"
                  className="tool"
                  data-mb-batch-z="front"
                  onClick={() => {
                    flushNudgeBurst();
                    void conductor.dispatch("moodboard.reorderZ", {
                      rowIds: selectedIds,
                      ...(selectedShapeId ? { shapeIds: [selectedShapeId] } : {}),
                      ...(selectedSwatchId ? { swatchIds: [selectedSwatchId] } : {}),
                      ...(selectedPinId ? { pinIds: [selectedPinId] } : {}),
                      direction: "front",
                    });
                  }}
                  title={tr("Bring selected to front")}
                >
                  {tr("Front")}
                </button>
                <button
                  type="button"
                  className="tool"
                  data-mb-batch-z="back"
                  onClick={() => {
                    flushNudgeBurst();
                    void conductor.dispatch("moodboard.reorderZ", {
                      rowIds: selectedIds,
                      ...(selectedShapeId ? { shapeIds: [selectedShapeId] } : {}),
                      ...(selectedSwatchId ? { swatchIds: [selectedSwatchId] } : {}),
                      ...(selectedPinId ? { pinIds: [selectedPinId] } : {}),
                      direction: "back",
                    });
                  }}
                  title={tr("Send selected to back")}
                >
                  {tr("Back")}
                </button>
                {totalSelCount >= 3 && (
                  <>
                    <button
                      type="button"
                      className="tool"
                      data-moodboard-distribute="horizontal"
                      onClick={() => void conductor.dispatch("moodboard.distributeCards", { ...mixedPayload, axis: "horizontal" })}
                      title={tr("Distribute horizontally")}
                    >
                      {tr("Distribute H")}
                    </button>
                    <button
                      type="button"
                      className="tool"
                      data-moodboard-distribute="vertical"
                      onClick={() => void conductor.dispatch("moodboard.distributeCards", { ...mixedPayload, axis: "vertical" })}
                      title={tr("Distribute vertically")}
                    >
                      {tr("Distribute V")}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="tool"
                  data-mb-grid="2"
                  onClick={() => void conductor.dispatch("moodboard.arrangeSelection", { ...mixedPayload, columns: 2, gap: 24 })}
                  title={tr("Arrange selection in a 2-column Pin-Up grid")}
                >
                  {tr("Grid 2×")}
                </button>
                <button
                  type="button"
                  className="tool"
                  data-mb-grid="3"
                  onClick={() => void conductor.dispatch("moodboard.arrangeSelection", { ...mixedPayload, columns: 3, gap: 24 })}
                  title={tr("Arrange selection in a 3-column Pin-Up grid")}
                >
                  {tr("Grid 3×")}
                </button>
                <button
                  type="button"
                  className="tool"
                  data-mb-grid="strip"
                  onClick={() =>
                    void conductor.dispatch("moodboard.arrangeSelection", {
                      ...mixedPayload,
                      columns: Math.max(2, totalSelCount),
                      gap: 24,
                    })
                  }
                  title={tr("Arrange selection in a single horizontal strip")}
                >
                  {tr("Strip")}
                </button>
                <button
                  type="button"
                  className="tool"
                  data-mb-group
                  onClick={() =>
                    void conductor.dispatch("moodboard.groupItems", {
                      rowIds: selectedIds,
                      ...(selectedShapeId ? { shapeIds: [selectedShapeId] } : {}),
                      ...(selectedSwatchId ? { swatchIds: [selectedSwatchId] } : {}),
                      ...(selectedPinId ? { pinIds: [selectedPinId] } : {}),
                    })
                  }
                  title={tr("Group selected items so they move together")}
                >
                  {tr("Group")}
                </button>
                {(selectedIds.some((id) => Boolean(layout.cards[id]?.groupId)) ||
                  Boolean(selectedShapeId && layout.shapes?.find((s) => s.id === selectedShapeId)?.groupId) ||
                  Boolean(selectedSwatchId && layout.swatches.find((s) => s.id === selectedSwatchId)?.groupId) ||
                  Boolean(selectedPinId && layout.pins?.find((p) => p.id === selectedPinId)?.groupId)) && (
                  <button
                    type="button"
                    className="tool"
                    data-mb-ungroup
                    onClick={() => void conductor.dispatch("moodboard.ungroupItems", mixedPayload)}
                    title={tr("Ungroup selected items")}
                  >
                    {tr("Ungroup")}
                  </button>
                )}
                <span data-mb-batch-approval style={{ display: "inline-flex", gap: 2 }}>
                  {(
                    [
                      ["approved", "✓", "Approved"],
                      ["revise", "↻", "Revise"],
                      ["hold", "⏸", "Hold"],
                    ] as const
                  ).map(([stamp, icon, label]) => (
                    <button
                      key={stamp}
                      type="button"
                      className="tool"
                      data-mb-batch-stamp={stamp}
                      title={`${tr("Batch stamp")}: ${tr(label)}`}
                      onClick={() => void conductor.dispatch("moodboard.batchStyleCards", { rowIds: selectedIds, approval: stamp })}
                    >
                      {icon}
                    </button>
                  ))}
                </span>
                <select
                  aria-label={tr("Batch frame style")}
                  data-mb-batch-frame
                  value=""
                  onChange={(e) => {
                    const val = e.target.value as MoodboardFrameStyle;
                    if (!val) return;
                    void conductor.dispatch("moodboard.batchStyleCards", { rowIds: selectedIds, frame: val });
                  }}
                  style={{ fontSize: 10, padding: "1px 4px", borderRadius: 4, border: "1px solid var(--border)", background: "var(--bg-app)", color: "var(--text)" }}
                >
                  <option value="">{tr("Frame…")}</option>
                  {MOODBOARD_FRAMES.map((fs) => (
                    <option key={fs} value={fs}>
                      {tr(`Frame: ${fs}`)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={tr("Batch card tint")}
                  data-mb-batch-tint
                  value=""
                  onChange={(e) => {
                    const idx = Number(e.target.value);
                    if (!Number.isFinite(idx) || !CARD_TINTS[idx]) return;
                    void conductor.dispatch("moodboard.batchStyleCards", { rowIds: selectedIds, bgColor: CARD_TINTS[idx]!.value });
                  }}
                  style={{ fontSize: 10, padding: "1px 4px", borderRadius: 4, border: "1px solid var(--border)", background: "var(--bg-app)", color: "var(--text)" }}
                >
                  <option value="">{tr("Tint…")}</option>
                  {CARD_TINTS.map((t, idx) => (
                    <option key={t.label} value={String(idx)}>
                      {tr(`Tint: ${t.label}`)}
                    </option>
                  ))}
                </select>
                {selectedIds.some((id) => Boolean(layout.cards[id]?.groupId)) && (
                  <button
                    type="button"
                    className="tool"
                    data-mb-ungroup
                    onClick={() => void conductor.dispatch("moodboard.ungroupItems", { rowIds: selectedIds })}
                    title={tr("Ungroup selected items")}
                  >
                    {tr("Ungroup")}
                  </button>
                )}
                <button
                  type="button"
                  className="tool"
                  onClick={() => {
                    void conductor
                      .dispatch("moodboard.createScheduleMilestones", { rowIds: selectedIds })
                      .then((res) => {
                        const out = res.ok ? (res.result as { created?: number; skipped?: number; targetSheet?: string; error?: string }) : { error: res.error };
                        if (out.error) useNoticeStore.getState().show(out.error, { tone: "refusal", undoAfter: null });
                        else useNoticeStore.getState().show(`Synced to ${out.targetSheet ?? "Schedule"}: ${out.created ?? 0} added.`);
                      });
                  }}
                  title={tr("Create linked submittal tasks for selected cards")}
                >
                  {tr("Sync Selected")}
                </button>
                <button type="button" className="tool" onClick={() => setSelectedIds([])}>
                  {tr("Clear")}
                </button>
              </div>
              );
            })()}
          </div>
        );
      })()}

      {presenting && (
        <div
          data-moodboard-present-bar
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            padding: "8px 14px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-panel)",
            color: "var(--text)",
            fontSize: 12,
            flex: "0 0 auto",
          }}
        >
          <strong>{sheet.name} — {tr("Presentation")}</strong>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              type="button"
              className="tool"
              data-moodboard-present-prev
              disabled={presentationSlides.length <= 1}
              onClick={() => goSlide(slideIndex - 1)}
            >
              ‹ {tr("Previous")}
            </button>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
              {presentationSlides.length > 0
                ? `${Math.min(slideIndex, presentationSlides.length - 1) + 1} / ${presentationSlides.length} · ${presentationSlides[Math.min(slideIndex, presentationSlides.length - 1)]?.title ?? ""}`
                : tr("Overview")}
            </span>
            <button
              type="button"
              className="tool"
              data-moodboard-present-next
              disabled={presentationSlides.length <= 1}
              onClick={() => goSlide(slideIndex + 1)}
            >
              {tr("Next")} ›
            </button>
            <button type="button" className="tool" onClick={fitAll}>
              {tr("Fit")}
            </button>
            <button
              type="button"
              className="tool"
              data-moodboard-present-exit
              onClick={() => setPresenting(false)}
            >
              {tr("Exit presentation")}
            </button>
          </div>
        </div>
      )}

      {/* Inline connector property editor bar (opens on connector click; no portal stacking needed) */}
      {(() => {
        const activeConnector = editingConnectorId
          ? (layout.connectors ?? []).find((c) => c.id === editingConnectorId) ?? null
          : null;
        if (!activeConnector) return null;
        return (
          <div
            data-moodboard-connector-editor={activeConnector.id}
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 8,
              padding: "6px 10px",
              borderBottom: "1px solid var(--border)",
              background: "var(--bg-panel)",
              fontSize: 11,
            }}
          >
            <span style={{ fontWeight: 600, color: "var(--text)" }}>{tr("Connector")}</span>
            <input
              type="text"
              aria-label={tr("Connector label")}
              placeholder={tr("Label…")}
              value={activeConnector.label}
              onChange={(e) =>
                void conductor.dispatch("moodboard.updateConnector", {
                  connectorId: activeConnector.id,
                  label: e.target.value,
                })
              }
              style={{
                width: 140,
                padding: "2px 6px",
                fontSize: 11,
                background: "var(--bg-app)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: 4,
              }}
            />
            <Select
              ariaLabel={tr("Connector style")}
              value={activeConnector.style}
              onChange={(v) =>
                void conductor.dispatch("moodboard.updateConnector", {
                  connectorId: activeConnector.id,
                  style: v as MoodboardConnectorStyle,
                })
              }
              options={MOODBOARD_CONNECTOR_STYLES.map((st) => ({ value: st, label: tr(st) }))}
            />
            <Select
              ariaLabel={tr("Connector arrows")}
              value={activeConnector.arrow}
              onChange={(v) =>
                void conductor.dispatch("moodboard.updateConnector", {
                  connectorId: activeConnector.id,
                  arrow: v as MoodboardConnectorArrow,
                })
              }
              options={MOODBOARD_CONNECTOR_ARROWS.map((ar) => ({ value: ar, label: tr(`Arrow: ${ar}`) }))}
            />
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              {["#64748b", "#2e7d32", "#3b82f6", "#f59e0b", "#ef4444"].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`${tr("Color")} ${hex}`}
                  onClick={() =>
                    void conductor.dispatch("moodboard.updateConnector", {
                      connectorId: activeConnector.id,
                      color: hex,
                    })
                  }
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: "50%",
                    background: hex,
                    border:
                      activeConnector.color.toLowerCase() === hex
                        ? "2px solid var(--text)"
                        : "1px solid var(--border)",
                    cursor: "pointer",
                    padding: 0,
                  }}
                />
              ))}
            </div>
            <button
              type="button"
              className="tool"
              data-moodboard-connector-delete
              onClick={() => {
                const delId = activeConnector.id;
                setEditingConnectorId(null);
                void conductor.dispatch("moodboard.removeConnector", { connectorId: delId });
              }}
            >
              {tr("Remove")}
            </button>
            <button type="button" className="tool" onClick={() => setEditingConnectorId(null)}>
              {tr("Done")}
            </button>
          </div>
        );
      })()}



      {/* Freeform drop-capable canvas (+ optional Layers drawer) */}
      <div style={{ position: "relative", flex: "1 1 auto", minHeight: 0, display: "flex" }}>
      <div
        ref={viewportRef}
        data-moodboard-canvas
        onScroll={(e) => {
          const el = e.currentTarget;
          setViewportMetrics({
            scrollLeft: el.scrollLeft,
            scrollTop: el.scrollTop,
            width: el.clientWidth || 1400,
            height: el.clientHeight || 900,
          });
        }}
        onDragOver={(e) => {
          const types = Array.from(e.dataTransfer?.types ?? []);
          if (types.includes("Files") || types.includes(EXPLORER_DRAG_MIME)) {
            e.preventDefault();
            setIsDragOver(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDragOver(false);
        }}
        onDrop={(e) => void handleDrop(e)}
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
            const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
            pinchRef.current = { dist: Math.hypot(dx, dy) || 1, zoom };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchRef.current) {
            const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
            const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
            const dist = Math.hypot(dx, dy) || 1;
            const ratio = dist / pinchRef.current.dist;
            setZoom(Math.max(0.25, Math.min(2.5, Number((pinchRef.current.zoom * ratio).toFixed(2)))));
          }
        }}
        onTouchEnd={(e) => {
          if (e.touches.length < 2) pinchRef.current = null;
        }}
        onMouseDownCapture={(e) => {
          flushNudgeBurst();
          if (e.button === 1 || (e.button === 0 && (e.altKey || spacePanHeld || panToolActive))) {
            if ((e.target as HTMLElement).closest("input, textarea, select")) return;
            const vp = viewportRef.current;
            if (!vp) return;
            e.preventDefault();
            e.stopPropagation();
            setIsPanning(true);
            dragOpRef.current = {
              kind: "pan",
              startX: e.clientX,
              startY: e.clientY,
              origScrollLeft: vp.scrollLeft,
              origScrollTop: vp.scrollTop,
            };
          }
        }}
        onMouseDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.button === 1 || (e.button === 0 && (e.altKey || spacePanHeld || panToolActive))) {
            const vp = viewportRef.current;
            if (!vp) return;
            e.preventDefault();
            setIsPanning(true);
            dragOpRef.current = {
              kind: "pan",
              startX: e.clientX,
              startY: e.clientY,
              origScrollLeft: vp.scrollLeft,
              origScrollTop: vp.scrollTop,
            };
          } else if (e.button === 0) {
            const pt = clientToCanvas(e.clientX, e.clientY);
            if (!e.shiftKey) setSelectedIds([]);
            setSelectedShapeId(null);
            setSelectedSwatchId(null);
            setSelectedPinId(null);
            setConnectFromRowId(null);
            dragOpRef.current = {
              kind: "marquee",
              startX: e.clientX,
              startY: e.clientY,
              startCanvasX: pt.x,
              startCanvasY: pt.y,
              additive: e.shiftKey,
              baseSelection: e.shiftKey ? selectedIds : [],
            };
          }
        }}
        onContextMenu={(e) => {
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          const pt = clientToCanvas(e.clientX, e.clientY);
          setCtxMenu({ x: e.clientX, y: e.clientY, kind: "canvas", canvasX: pt.x, canvasY: pt.y });
        }}
        style={{
          position: "relative",
          flex: "1 1 auto",
          overflow: "auto",
          minHeight: 0,
          cursor: isPanning ? "grabbing" : (spacePanHeld || panToolActive) ? "grab" : undefined,
          ...canvasBackgroundStyle(layout.background, zoom),
          outline: isDragOver ? "2px dashed var(--accent)" : undefined,
          outlineOffset: -6,
        }}
      >
        {isDragOver && (
          <div
            style={{
              position: "sticky",
              top: 12,
              left: 12,
              right: 12,
              margin: "12px auto",
              maxWidth: 420,
              zIndex: 20,
              padding: "10px 14px",
              borderRadius: 6,
              background: "var(--bg-panel)",
              border: "1.5px dashed var(--accent)",
              color: "var(--text)",
              fontSize: 12,
              fontWeight: 600,
              textAlign: "center",
              pointerEvents: "none",
              boxShadow: "0 6px 20px rgba(0,0,0,0.28)",
            }}
          >
            {tr("Drop images, PDFs, or drawings anywhere to pin them to the Design Board")}
          </div>
        )}

        {cardPlacements.length === 0 && layout.frames.length === 0 && layout.swatches.length === 0 && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
              textAlign: "center",
              padding: 24,
              color: "var(--text-dim)",
              gap: 8,
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text)" }}>
              {tr("Design Board Canvas")}
            </div>
            <div style={{ fontSize: 12, maxWidth: 420, lineHeight: 1.5 }}>
              {tr("Drag and drop images, PDFs, drawings, or files from your OS or File Explorer panel, or use the toolbar above to add swatches, notes, and section frames.")}
            </div>
          </div>
        )}

        <div
          data-moodboard-scroll-sizer
          style={{
            position: "relative",
            width: Math.max(Math.ceil(canvasExtent.w * zoom), viewportMetrics.width),
            height: Math.max(Math.ceil(canvasExtent.h * zoom), viewportMetrics.height),
          }}
        >
        <div
          data-moodboard-stage
          onMouseDownCapture={(e) => {
            if (drawMode === "off" || e.button !== 0 || spacePanHeld || panToolActive) return;
            if ((e.target as HTMLElement).closest("button, input, a")) return;
            e.preventDefault();
            e.stopPropagation();
            const pt = clientToCanvas(e.clientX, e.clientY);
            const draft = { mode: drawMode, color: drawColor, points: [[pt.x, pt.y] as [number, number]] };
            dragOpRef.current = { kind: "drawStroke", ...draft };
            setStrokeDraft(draft);
          }}
          onMouseDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.button === 1 || (e.button === 0 && (e.altKey || spacePanHeld || panToolActive))) {
              const vp = viewportRef.current;
              if (!vp) return;
              e.preventDefault();
              setIsPanning(true);
              dragOpRef.current = {
                kind: "pan",
                startX: e.clientX,
                startY: e.clientY,
                origScrollLeft: vp.scrollLeft,
                origScrollTop: vp.scrollTop,
              };
            } else if (e.button === 0) {
              const pt = clientToCanvas(e.clientX, e.clientY);
              if (!e.shiftKey) setSelectedIds([]);
              setConnectFromRowId(null);
              dragOpRef.current = {
                kind: "marquee",
                startX: e.clientX,
                startY: e.clientY,
                startCanvasX: pt.x,
                startCanvasY: pt.y,
                additive: e.shiftKey,
                baseSelection: e.shiftKey ? selectedIds : [],
              };
            }
          }}
          style={{
            position: "relative",
            width: canvasExtent.w,
            height: canvasExtent.h,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: "0 0",
          }}
        >
          {/* Section Frames (behind cards) */}
          {layout.frames.map((frame) => (
            <div
              key={frame.id}
              data-moodboard-frame={frame.id}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setCtxMenu({ x: e.clientX, y: e.clientY, kind: "frame", frameId: frame.id });
              }}
              style={{
                position: "absolute",
                left: frame.x,
                top: frame.y,
                width: frame.w,
                height: frame.h,
                borderRadius: 10,
                border: isLightBackdrop
                  ? `1px dashed color-mix(in srgb, ${frame.color} 55%, #cfc7ba)`
                  : `1.5px dashed ${frame.color}`,
                background: isLightBackdrop
                  ? `color-mix(in srgb, ${frame.color} 4%, transparent)`
                  : `color-mix(in srgb, ${frame.color} 7%, transparent)`,
                zIndex: frame.z ?? 0,
              }}
            >
              <div
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  dragOpRef.current = {
                    kind: "layoutDrag",
                    startX: e.clientX,
                    startY: e.clientY,
                    baseLayout: useSheetStore.getState().sheet.moodboard ?? defaultMoodboardLayout(),
                    stepOp: { kind: "frameMove", frameId: frame.id, origX: frame.x, origY: frame.y },
                  };
                }}
                onDoubleClick={() => {
                  setEditingFrameId(frame.id);
                  setFrameTitleDraft(frame.title);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "6px 10px",
                  cursor: "grab",
                  color: isLightBackdrop ? "#1f1d1a" : "var(--text)",
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {editingFrameId === frame.id ? (
                  <input
                    type="text"
                    autoFocus
                    aria-label={tr("Section title")}
                    value={frameTitleDraft}
                    onChange={(e) => setFrameTitleDraft(e.target.value)}
                    onBlur={() => {
                      if (cancellingEditRef.current) {
                        cancellingEditRef.current = false;
                        return;
                      }
                      const next = frameTitleDraft.trim();
                      if (next && next !== frame.title) {
                        void conductor.dispatch("moodboard.updateFrame", { frameId: frame.id, title: next });
                      }
                      setEditingFrameId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        e.currentTarget.blur();
                      } else if (e.key === "Escape") {
                        cancellingEditRef.current = true;
                        setEditingFrameId(null);
                      }
                    }}
                    style={{
                      fontSize: 12,
                      padding: "1px 4px",
                      background: "var(--bg-app)",
                      color: "var(--text)",
                      border: "1px solid var(--accent)",
                      borderRadius: 3,
                    }}
                  />
                ) : (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <span style={{ width: 8, height: 8, borderRadius: "50%", background: frame.color, display: "inline-block" }} />
                    {frame.title}
                  </span>
                )}
                <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <a
                    data-moodboard-frame-draft={frame.id}
                    href={buildCompanionDeepLinkFromFrame({ frameTitle: frame.title, projectName: sheet.name, app: "draft" }).url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={tr("Open in Draft")}
                    onMouseDown={(e) => e.stopPropagation()}
                    style={{
                      fontSize: 9,
                      padding: "1px 4px",
                      borderRadius: 4,
                      border: "1px solid var(--border)",
                      color: layout.background === "paper" || layout.background === "linen" ? "#5d584f" : "var(--text-dim)",
                      textDecoration: "none",
                      lineHeight: 1.2,
                    }}
                  >
                    Draft
                  </a>
                  <a
                    data-moodboard-frame-redline={frame.id}
                    href={buildCompanionDeepLinkFromFrame({ frameTitle: frame.title, projectName: sheet.name, app: "redline" }).url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={tr("Open in Redline")}
                    onMouseDown={(e) => e.stopPropagation()}
                    style={{
                      fontSize: 9,
                      padding: "1px 4px",
                      borderRadius: 4,
                      border: "1px solid var(--border)",
                      color: layout.background === "paper" || layout.background === "linen" ? "#5d584f" : "var(--text-dim)",
                      textDecoration: "none",
                      lineHeight: 1.2,
                    }}
                  >
                    Redline
                  </a>
                  <button
                    type="button"
                    aria-label={`${tr("Remove frame")} ${frame.title}`}
                    onClick={() => void conductor.dispatch("moodboard.removeFrame", { frameId: frame.id })}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: layout.background === "paper" || layout.background === "linen" ? "#5d584f" : "var(--text-dim)",
                      cursor: "pointer",
                      fontSize: 12,
                      padding: "0 2px",
                    }}
                  >
                    ×
                  </button>
                </div>
              </div>
              <div
                title={tr("Resize frame")}
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  dragOpRef.current = {
                    kind: "layoutDrag",
                    startX: e.clientX,
                    startY: e.clientY,
                    baseLayout: useSheetStore.getState().sheet.moodboard ?? defaultMoodboardLayout(),
                    stepOp: { kind: "frameResize", frameId: frame.id, origW: frame.w, origH: frame.h },
                  };
                }}
                style={{
                  position: "absolute",
                  right: 2,
                  bottom: 2,
                  width: 14,
                  height: 14,
                  cursor: "nwse-resize",
                  opacity: 0.55,
                  borderRight: `2px solid ${frame.color}`,
                  borderBottom: `2px solid ${frame.color}`,
                  borderBottomRightRadius: 4,
                }}
              />
            </div>
          ))}

          {/* Card-to-Card Connectors overlay (below cards' interactive layer or cleanly behind labels) */}
          {(layout.connectors?.length ?? 0) > 0 && (
            <svg
              data-moodboard-connectors
              width={canvasExtent.w}
              height={canvasExtent.h}
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: canvasExtent.w,
                height: canvasExtent.h,
                pointerEvents: "none",
                overflow: "visible",
              }}
            >
              <defs>
                <marker
                  id="mb-conn-arrow"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="var(--accent)" />
                </marker>
              </defs>
              {(layout.connectors ?? []).map((conn) => {
                const fromBox = cardBoxById.get(conn.fromRowId);
                const toBox = cardBoxById.get(conn.toRowId);
                if (!fromBox || !toBox) return null;
                const x1 = fromBox.x + fromBox.w / 2;
                const y1 = fromBox.y + fromBox.h / 2;
                const x2 = toBox.x + toBox.w / 2;
                const y2 = toBox.y + toBox.h / 2;
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2;
                const dash = conn.style === "dashed" ? "7 5" : conn.style === "dotted" ? "2 5" : undefined;
                const stroke = conn.color || "var(--accent)";
                return (
                  <g
                    key={conn.id}
                    data-moodboard-connector={conn.id}
                    style={{ pointerEvents: "auto", cursor: "pointer" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingConnectorId(conn.id);
                    }}
                  >
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={12} />
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={stroke}
                      strokeWidth={conn.id === editingConnectorId ? 3 : 2}
                      strokeDasharray={dash}
                      markerEnd={conn.arrow === "end" || conn.arrow === "both" ? "url(#mb-conn-arrow)" : undefined}
                      markerStart={conn.arrow === "both" ? "url(#mb-conn-arrow)" : undefined}
                    />
                    {conn.label && (
                      <g transform={`translate(${mx}, ${my})`}>
                        <rect
                          x={-Math.max(24, conn.label.length * 3.5 + 8)}
                          y={-10}
                          width={Math.max(48, conn.label.length * 7 + 16)}
                          height={20}
                          rx={10}
                          fill="var(--bg-panel)"
                          stroke="var(--border)"
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={10}
                          fill="var(--text)"
                        >
                          {conn.label}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          )}

          {/* Freehand Pen & Highlighter Ink Layer */}
          {((layout.strokes?.length ?? 0) > 0 || strokeDraft) && (
            <svg
              data-moodboard-strokes
              width={canvasExtent.w}
              height={canvasExtent.h}
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                pointerEvents: "none",
                overflow: "visible",
              }}
            >
              {(layout.strokes ?? []).map((sk) => (
                <polyline
                  key={sk.id}
                  data-moodboard-stroke-id={sk.id}
                  points={sk.points.map(([x, y]) => `${x},${y}`).join(" ")}
                  fill="none"
                  stroke={sk.color}
                  strokeWidth={sk.width}
                  strokeOpacity={sk.mode === "highlighter" ? 0.38 : 0.95}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ pointerEvents: drawMode === "off" ? "stroke" : "none", cursor: drawMode === "off" ? "pointer" : undefined }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    void conductor.dispatch("moodboard.removeStroke", { strokeId: sk.id });
                  }}
                />
              ))}
              {strokeDraft && strokeDraft.points.length >= 2 && (
                <polyline
                  data-moodboard-stroke-draft
                  points={strokeDraft.points.map(([x, y]) => `${x},${y}`).join(" ")}
                  fill="none"
                  stroke={strokeDraft.color}
                  strokeWidth={strokeDraft.mode === "highlighter" ? 16 : 3}
                  strokeOpacity={strokeDraft.mode === "highlighter" ? 0.38 : 0.95}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </svg>
          )}

          {/* Freeform Canvas Shapes & Standalone Text Labels */}
          {(layout.shapes ?? []).filter((sh) => !sh.hidden).map((sh) => {
            const nextKind = (): MoodboardShapeKind => {
              const idx = MOODBOARD_SHAPE_KINDS.indexOf(sh.kind);
              return MOODBOARD_SHAPE_KINDS[(idx + 1) % MOODBOARD_SHAPE_KINDS.length]!;
            };
            const isCircle = sh.kind === "circle";
            const isTextOnly = sh.kind === "text";
            const isCallout = sh.kind === "callout";
            const isShapeSelected = selectedShapeId === sh.id;
            return (
              <div
                key={sh.id}
                data-moodboard-shape={sh.id}
                data-moodboard-shape-kind={sh.kind}
                data-moodboard-shape-selected={isShapeSelected ? "true" : undefined}
                  onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  if ((e.target as HTMLElement).closest("button, input")) return;
                  e.stopPropagation();
                  setSelectedShapeId(sh.id);
                  setSelectedSwatchId(null);
                  setSelectedPinId(null);
                  if (sh.locked) return;
                  dragOpRef.current = {
                    kind: "layoutDrag",
                    startX: e.clientX,
                    startY: e.clientY,
                    baseLayout: useSheetStore.getState().sheet.moodboard ?? defaultMoodboardLayout(),
                    stepOp: { kind: "shapeMove", shapeId: sh.id, origX: sh.x, origY: sh.y },
                  };
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setEditingShapeId(sh.id);
                  setShapeTextDraft(sh.text);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedShapeId(sh.id);
                  setCtxMenu({ x: e.clientX, y: e.clientY, kind: "shape", shapeId: sh.id });
                }}
                style={{
                  position: "absolute",
                  left: sh.x,
                  top: sh.y,
                  width: sh.w,
                  height: sh.h,
                  zIndex: sh.z ?? 2,
                  borderRadius: isCircle ? "50%" : isCallout ? 10 : 4,
                  border: isTextOnly ? "1px dashed transparent" : `1.5px solid ${sh.color}`,
                  background: isTextOnly ? "transparent" : (sh.fill ?? (isCallout ? "#fef9c3" : "color-mix(in srgb, var(--bg-panel) 78%, transparent)")),
                  color: sh.color || "var(--text)",
                  padding: "6px 8px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: isTextOnly ? "flex-start" : "center",
                  textAlign: isTextOnly ? "left" : "center",
                  fontSize: sh.fontSize,
                  fontFamily:
                    sh.fontFamily === "serif"
                      ? 'Georgia, "Times New Roman", serif'
                      : sh.fontFamily === "mono"
                        ? "ui-monospace, monospace"
                        : "inherit",
                  letterSpacing: sh.letterSpacing ? `${sh.letterSpacing}px` : undefined,
                  fontWeight: 500,
                  cursor: sh.locked ? "default" : "grab",
                  outline: isShapeSelected ? "2px solid var(--accent)" : undefined,
                  boxSizing: "border-box",
                  userSelect: "none",
                }}
              >
                {editingShapeId === sh.id ? (
                  <input
                    type="text"
                    autoFocus
                    aria-label={tr("Shape text")}
                    value={shapeTextDraft}
                    onChange={(e) => setShapeTextDraft(e.target.value)}
                    onBlur={() => {
                      if (cancellingEditRef.current) {
                        cancellingEditRef.current = false;
                        return;
                      }
                      if (shapeTextDraft !== sh.text) {
                        void conductor.dispatch("moodboard.updateShape", { shapeId: sh.id, text: shapeTextDraft });
                      }
                      setEditingShapeId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        e.currentTarget.blur();
                      } else if (e.key === "Escape") {
                        cancellingEditRef.current = true;
                        setEditingShapeId(null);
                      }
                    }}
                    style={{ width: "100%", fontSize: sh.fontSize, border: "1px solid var(--accent)", borderRadius: 3, padding: "2px 4px", background: "var(--bg-app)", color: "var(--text)" }}
                  />
                ) : (
                  <span style={{ pointerEvents: "none", wordBreak: "break-word" }}>
                    {sh.text || (isTextOnly ? tr("Canvas note") : "")}
                  </span>
                )}
                {isShapeSelected && (
                <div style={{ position: "absolute", top: -22, right: 0, display: "flex", gap: 3, background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 4, padding: "1px 4px", boxShadow: "0 2px 6px rgba(0,0,0,0.18)" }}>
                  <button
                    type="button"
                    data-moodboard-shape-font
                    aria-label={tr("Cycle font family")}
                    title={tr("Switch font style (Sans / Serif / Mono)")}
                    onClick={(e) => {
                      e.stopPropagation();
                      const cur = sh.fontFamily ?? "sans";
                      const nextFam =
                        MOODBOARD_FONT_FAMILIES[(MOODBOARD_FONT_FAMILIES.indexOf(cur) + 1) % MOODBOARD_FONT_FAMILIES.length]!;
                      void conductor.dispatch("moodboard.updateShape", { shapeId: sh.id, fontFamily: nextFam });
                    }}
                    style={{ fontSize: 9, border: "none", background: "transparent", color: "var(--text-dim)", cursor: "pointer", padding: "0 3px" }}
                  >
                    Aa
                  </button>
                  <button
                    type="button"
                    data-moodboard-shape-tracking
                    aria-label={tr("Toggle wide tracking")}
                    title={tr("Toggle editorial letter spacing")}
                    onClick={(e) => {
                      e.stopPropagation();
                      void conductor.dispatch("moodboard.updateShape", {
                        shapeId: sh.id,
                        letterSpacing: (sh.letterSpacing ?? 0) > 0 ? 0 : 2,
                      });
                    }}
                    style={{ fontSize: 9, border: "none", background: "transparent", color: (sh.letterSpacing ?? 0) > 0 ? "var(--accent)" : "var(--text-dim)", cursor: "pointer", padding: "0 3px" }}
                  >
                    AV
                  </button>
                  <button
                    type="button"
                    aria-label={tr("Cycle shape kind")}
                    title={tr("Switch shape kind")}
                    onClick={(e) => {
                      e.stopPropagation();
                      void conductor.dispatch("moodboard.updateShape", { shapeId: sh.id, kind: nextKind() });
                    }}
                    style={{ fontSize: 9, border: "none", background: "transparent", color: "var(--text-dim)", cursor: "pointer", padding: "0 3px" }}
                  >
                    ◇
                  </button>
                  <button
                    type="button"
                    aria-label={tr("Remove shape")}
                    title={tr("Remove shape")}
                    onClick={(e) => {
                      e.stopPropagation();
                      void conductor.dispatch("moodboard.removeShape", { shapeId: sh.id });
                    }}
                    style={{ fontSize: 9, border: "none", background: "transparent", color: "var(--text-dim)", cursor: "pointer", padding: "0 3px" }}
                  >
                    ✕
                  </button>
                </div>
                )}
                <div
                  title={tr("Resize shape")}
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    dragOpRef.current = {
                      kind: "layoutDrag",
                      startX: e.clientX,
                      startY: e.clientY,
                      baseLayout: useSheetStore.getState().sheet.moodboard ?? defaultMoodboardLayout(),
                      stepOp: { kind: "shapeResize", shapeId: sh.id, origW: sh.w, origH: sh.h },
                    };
                  }}
                  style={{
                    position: "absolute",
                    right: 0,
                    bottom: 0,
                    width: 10,
                    height: 10,
                    cursor: "nwse-resize",
                  }}
                />
              </div>
            );
          })}

          {/* Callout Leader-Line Pins */}
          {(layout.pins?.length ?? 0) > 0 && (
            <>
              <svg
                data-moodboard-pins-lines
                width={canvasExtent.w}
                height={canvasExtent.h}
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width: canvasExtent.w,
                  height: canvasExtent.h,
                  pointerEvents: "none",
                  overflow: "visible",
                }}
              >
                {(layout.pins ?? []).map((pin) => (
                  <line
                    key={pin.id}
                    x1={pin.x}
                    y1={pin.y}
                    x2={pin.targetX}
                    y2={pin.targetY}
                    stroke={pin.color || "var(--accent)"}
                    strokeWidth={selectedPinId === pin.id ? 2.5 : 1.75}
                  />
                ))}
              </svg>
              {(layout.pins ?? []).map((pin) => {
                const isSelectedPin = selectedPinId === pin.id;
                const isEditingPin = editingPinId === pin.id;
                const pinCol = pin.color || "var(--accent)";
                const pinDimmed =
                  isFilteringBoard &&
                  !matchesMoodboardMetaFilter({
                    title: pin.label,
                    code: pin.code,
                    query: boardSearch,
                    filter: boardFilter,
                  });
                return (
                  <div
                    key={pin.id}
                    data-moodboard-pin={pin.id}
                    style={{ opacity: pinDimmed ? 0.22 : 1, transition: "opacity 140ms ease" }}
                  >
                    <div
                      data-moodboard-pin-target={pin.id}
                      title={tr("Drag callout target point")}
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        setSelectedPinId(pin.id);
                        dragOpRef.current = {
                          kind: "layoutDrag",
                          startX: e.clientX,
                          startY: e.clientY,
                          baseLayout: useSheetStore.getState().sheet.moodboard ?? defaultMoodboardLayout(),
                          stepOp: { kind: "pinTargetMove", pinId: pin.id, origX: pin.targetX, origY: pin.targetY },
                        };
                      }}
                      style={{
                        position: "absolute",
                        left: pin.targetX - 6,
                        top: pin.targetY - 6,
                        width: 12,
                        height: 12,
                        borderRadius: "50%",
                        background: pinCol,
                        border: "2px solid #ffffff",
                        boxShadow: "0 1px 4px rgba(0,0,0,0.3)",
                        cursor: "crosshair",
                        zIndex: pin.z ?? 6,
                      }}
                    />
                    <div
                      data-moodboard-pin-bubble={pin.id}
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        if ((e.target as HTMLElement).closest("input, button")) return;
                        e.stopPropagation();
                        setSelectedPinId(pin.id);
                        setSelectedShapeId(null);
                        setSelectedSwatchId(null);
                        dragOpRef.current = {
                          kind: "layoutDrag",
                          startX: e.clientX,
                          startY: e.clientY,
                          baseLayout: useSheetStore.getState().sheet.moodboard ?? defaultMoodboardLayout(),
                          stepOp: { kind: "pinMove", pinId: pin.id, origX: pin.x, origY: pin.y },
                        };
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setSelectedPinId(pin.id);
                        setEditingPinId(pin.id);
                        setPinCodeDraft(pin.code);
                        setPinLabelDraft(pin.label);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedPinId(pin.id);
                        setCtxMenu({ x: e.clientX, y: e.clientY, kind: "pin", pinId: pin.id });
                      }}
                      style={{
                        position: "absolute",
                        left: pin.x - 14,
                        top: pin.y - 12,
                        zIndex: pin.z ?? 6,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "2px 8px",
                        borderRadius: 999,
                        background: pinCol,
                        color: "#ffffff",
                        border: isSelectedPin ? "2px solid var(--text)" : "1.5px solid #ffffff",
                        fontSize: 10,
                        fontWeight: 700,
                        boxShadow: "0 2px 6px rgba(0,0,0,0.24)",
                        cursor: "grab",
                        whiteSpace: "nowrap",
                      }}
                      title={tr("Drag callout bubble or double-click to edit")}
                    >
                      {isEditingPin ? (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <input
                            type="text"
                            autoFocus
                            aria-label={tr("Spec key")}
                            value={pinCodeDraft}
                            onChange={(e) => setPinCodeDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                void conductor.dispatch("moodboard.updatePin", {
                                  pinId: pin.id,
                                  code: pinCodeDraft.trim() || pin.code,
                                  label: pinLabelDraft.trim(),
                                });
                                setEditingPinId(null);
                              } else if (e.key === "Escape") {
                                setEditingPinId(null);
                              }
                            }}
                            style={{ width: 42, fontSize: 10, borderRadius: 3, border: "none", padding: "0 3px" }}
                          />
                          <input
                            type="text"
                            aria-label={tr("Card caption")}
                            placeholder={tr("Pin note…")}
                            value={pinLabelDraft}
                            onChange={(e) => setPinLabelDraft(e.target.value)}
                            onBlur={() => {
                              void conductor.dispatch("moodboard.updatePin", {
                                pinId: pin.id,
                                code: pinCodeDraft.trim() || pin.code,
                                label: pinLabelDraft.trim(),
                              });
                              setEditingPinId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.currentTarget.blur();
                              } else if (e.key === "Escape") {
                                setEditingPinId(null);
                              }
                            }}
                            style={{ width: 110, fontSize: 10, borderRadius: 3, border: "none", padding: "0 4px" }}
                          />
                        </span>
                      ) : (
                        <>
                          <span>{pin.code}</span>
                          {pin.label && <span style={{ fontWeight: 500, opacity: 0.94 }}>· {pin.label}</span>}
                          {pin.groupId && (
                            <span data-mb-group-badge="pin" title={tr("Grouped item")} style={{ fontSize: 9, opacity: 0.9 }}>
                              ⛓
                            </span>
                          )}
                          {isSelectedPin && (
                            <button
                              type="button"
                              aria-label={tr("Remove pin")}
                              onClick={(e) => {
                                e.stopPropagation();
                                void conductor.dispatch("moodboard.removePin", { pinId: pin.id });
                              }}
                              style={{ border: "none", background: "transparent", color: "#ffffff", cursor: "pointer", padding: "0 2px", fontSize: 10 }}
                            >
                              ×
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {/* Magnetic Snap Alignment & Equal-Spacing Guides */}
          {snapGuides.map((g, idx) =>
            g.kind === "spacing" ? (
              <div
                key={`sp-${g.axis}-${g.pos}-${g.from}-${idx}`}
                data-moodboard-spacing-guide={g.axis}
                style={{
                  position: "absolute",
                  left: g.axis === "x" ? g.pos : g.from,
                  top: g.axis === "y" ? g.pos : g.from,
                  width: g.axis === "x" ? 1 : Math.max(1, g.to - g.from),
                  height: g.axis === "y" ? 1 : Math.max(1, g.to - g.from),
                  borderLeft: g.axis === "x" ? "1.5px dashed #e11d48" : undefined,
                  borderTop: g.axis === "y" ? "1.5px dashed #e11d48" : undefined,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  pointerEvents: "none",
                  zIndex: 900,
                }}
              >
                {g.label && (
                  <span
                    style={{
                      background: "#e11d48",
                      color: "#fff",
                      fontSize: 9,
                      fontWeight: 700,
                      lineHeight: "13px",
                      padding: "0 4px",
                      borderRadius: 999,
                      whiteSpace: "nowrap",
                      boxShadow: "0 1px 4px rgba(0,0,0,0.22)",
                    }}
                  >
                    {g.label}
                  </span>
                )}
              </div>
            ) : (
              <div
                key={`${g.axis}-${g.pos}-${idx}`}
                data-moodboard-snap-guide={g.axis}
                style={{
                  position: "absolute",
                  left: g.axis === "x" ? g.pos : g.from,
                  top: g.axis === "y" ? g.pos : g.from,
                  width: g.axis === "x" ? 1 : Math.max(1, g.to - g.from),
                  height: g.axis === "y" ? 1 : Math.max(1, g.to - g.from),
                  borderLeft: g.axis === "x" ? "1.5px dashed var(--accent)" : undefined,
                  borderTop: g.axis === "y" ? "1.5px dashed var(--accent)" : undefined,
                  pointerEvents: "none",
                  zIndex: 899,
                }}
              />
            ),
          )}

          {/* Marquee rubberband box */}
          {marquee && (
            <div
              data-moodboard-marquee
              style={{
                position: "absolute",
                left: Math.min(marquee.x1, marquee.x2),
                top: Math.min(marquee.y1, marquee.y2),
                width: Math.abs(marquee.x2 - marquee.x1),
                height: Math.abs(marquee.y2 - marquee.y1),
                border: "1.5px dashed var(--accent)",
                background: "color-mix(in srgb, var(--accent) 12%, transparent)",
                borderRadius: 4,
                pointerEvents: "none",
              }}
            />
          )}

          {/* Cards (viewport-culled when board exceeds threshold) */}
          {visibleCards.map(({ row, box }) => {
            const rowId = String(row.id);
            const title = titleCol ? String(row.cells[titleCol.id] ?? "").trim() : "";
            const displayTitle = title || tr("Untitled Card");
            const notes = notesCol ? String(row.cells[notesCol.id] ?? "").trim() : "";
            const category = categoryCol ? String(row.cells[categoryCol.id] ?? "").trim() : "";
            const rowMedia = mediaByRow.get(rowId) ?? [];
            const rowFiles = attachmentsByRow.get(rowId) ?? [];
            const primaryMedia = rowMedia[0];
            const primaryFile = rowFiles[0];
            const commentCount = commentsCountByRow.get(rowId) ?? 0;
            const cardPeers = peersByRow.get(rowId) ?? [];
            const isSelected = String(selection.rowId) === rowId || selectedIds.includes(rowId);
            const isConnectSource = connectFromRowId === rowId;
            const isBlueprint = box.frame === "blueprint" || box.bgColor === "#0f2942";
            const isPolaroid = box.frame === "polaroid";
            const isSticky = box.frame === "sticky";
            const isFrameless = box.frame === "frameless";
            const cardBg = isBlueprint
              ? "#0f2942"
              : isSticky
                ? box.bgColor || "#fef08a"
                : isPolaroid
                  ? "#ffffff"
                  : box.bgColor || (isLightBackdrop ? "#ffffff" : "var(--bg-panel)");
            const cardText = isBlueprint
              ? "#e0f2fe"
              : isSticky || isPolaroid
                ? "#1f2937"
                : isLightBackdrop && !box.bgColor
                  ? "#1f1d1a"
                  : "var(--text)";
            const cardDim = isBlueprint
              ? "#93c5fd"
              : isSticky
                ? "#713f12"
                : isPolaroid
                  ? "#4b5563"
                  : isLightBackdrop && !box.bgColor
                    ? "#5d574e"
                    : "var(--text-dim)";
            const cardHairline = isLightBackdrop && !isBlueprint ? "#e2dcd2" : "var(--border)";

            return (
              <div
                key={rowId}
                className="moodboard-card-surface"
                data-moodboard-card={rowId}
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  if (presenting || deckActive) return;
                  if ((e.target as HTMLElement).closest("button, input, a")) return;
                  e.stopPropagation();
                  if (connectMode) {
                    handleCardConnectClick(rowId);
                    return;
                  }
                  let activeIds: string[];
                  if (e.shiftKey) {
                    const base = new Set(selectedIds);
                    if (base.size === 0 && selection.rowId) base.add(String(selection.rowId));
                    if (base.has(rowId)) base.delete(rowId);
                    else base.add(rowId);
                    activeIds = [...base];
                    setSelectedIds(activeIds);
                  } else if (selectedIds.includes(rowId)) {
                    activeIds = selectedIds;
                  } else {
                    activeIds = [rowId];
                    setSelectedIds([rowId]);
                  }
                  select(row.id, titleCol?.id ?? null);
                  const origins: Record<string, { x: number; y: number; box: MoodboardCardLayout }> = {};
                  for (const id of activeIds) {
                    const b = cardBoxById.get(id);
                    if (b && !b.pinned) origins[id] = { x: b.x, y: b.y, box: b };
                  }
                  if (!box.pinned && !origins[rowId]) origins[rowId] = { x: box.x, y: box.y, box };
                  if (Object.keys(origins).length > 0) {
                    dragOpRef.current = {
                      kind: "layoutDrag",
                      startX: e.clientX,
                      startY: e.clientY,
                      baseLayout: useSheetStore.getState().sheet.moodboard ?? defaultMoodboardLayout(),
                      stepOp: { kind: "cardMove", origins },
                    };
                  }
                }}
                onDragOver={(e) => {
                  const types = Array.from(e.dataTransfer?.types ?? []);
                  if (types.includes("Files") || types.includes(EXPLORER_DRAG_MIME)) {
                    e.preventDefault();
                    e.stopPropagation();
                    setDropTargetRowId(rowId);
                  }
                }}
                onDragLeave={() => setDropTargetRowId((cur) => (cur === rowId ? null : cur))}
                onDrop={(e) => void handleDrop(e, rowId)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  select(row.id, titleCol?.id ?? null);
                  setCtxMenu({ x: e.clientX, y: e.clientY, kind: "card", rowId });
                }}
                style={{
                  position: "absolute",
                  left: box.x,
                  top: box.y,
                  width: box.w,
                  height: box.h,
                  zIndex: Math.max(1, box.z),
                  opacity: isFilteringBoard && !matchedCardIds.has(rowId) ? 0.22 : 1,
                  transform: box.rotation ? `rotate(${box.rotation}deg)` : undefined,
                  transition: "opacity 140ms ease, transform 140ms ease",
                  display: "flex",
                  flexDirection: "column",
                  background: isFrameless ? "transparent" : cardBg,
                  color: cardText,
                  border:
                    dropTargetRowId === rowId
                      ? "2px dashed var(--accent)"
                      : isConnectSource
                        ? "2px solid #f59e0b"
                        : cardPeers.length > 0
                          ? `2px solid ${cardPeers[0]!.color}`
                          : isSelected
                            ? "2px solid var(--accent)"
                          : isFrameless
                            ? "1px solid transparent"
                            : isSticky
                              ? "1.5px solid #eab308"
                              : isBlueprint
                                ? "1.5px solid #38bdf8"
                                : `1px solid ${cardHairline}`,
                  borderRadius: isSticky ? 2 : isPolaroid ? 4 : 10,
                  padding: isFrameless ? 2 : isPolaroid ? "8px 8px 12px" : 10,
                  boxShadow: isFrameless
                    ? "none"
                    : isLightBackdrop
                      ? "0 8px 24px rgba(28, 24, 20, 0.08)"
                      : "0 4px 14px rgba(0,0,0,0.20)",
                  cursor: box.pinned ? "default" : "grab",
                  overflow: "hidden",
                  boxSizing: "border-box",
                }}
              >
                {box.groupId && (
                  <span
                    data-mb-group-badge="card"
                    title={tr("Grouped item")}
                    style={{
                      position: "absolute",
                      bottom: 5,
                      right: 8,
                      fontSize: 9,
                      fontWeight: 700,
                      color: "var(--accent)",
                      pointerEvents: "none",
                    }}
                  >
                    ⛓
                  </span>
                )}
                {cardPeers.length > 0 && (
                  <div
                    data-moodboard-peer-badge
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 4,
                      marginBottom: 4,
                    }}
                  >
                    {cardPeers.map((p) => (
                      <span
                        key={p.clientId}
                        style={{
                          fontSize: 9,
                          fontWeight: 600,
                          padding: "1px 5px",
                          borderRadius: 4,
                          background: p.color,
                          color: "#ffffff",
                        }}
                      >
                        {p.name}
                      </span>
                    ))}
                  </div>
                )}
                {editingCardKeyRowId === rowId ? (
                  <input
                    type="text"
                    autoFocus
                    aria-label={tr("Spec key")}
                    value={cardKeyDraft}
                    onChange={(e) => setCardKeyDraft(e.target.value)}
                    onBlur={() => {
                      setEditingCardKeyRowId(null);
                      void conductor.dispatch("moodboard.placeCard", {
                        rowId,
                        specKey: cardKeyDraft.trim() || null,
                      });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      else if (e.key === "Escape") setEditingCardKeyRowId(null);
                    }}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      position: "absolute",
                      top: 6,
                      left: 6,
                      width: 48,
                      padding: "1px 5px",
                      borderRadius: 999,
                      border: "1px solid var(--accent)",
                      background: "var(--bg-app)",
                      color: "var(--text)",
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  />
                ) : (
                  box.specKey && (
                    <span
                      data-moodboard-spec-key={rowId}
                      title={`${tr("Spec key")}: ${box.specKey} (${tr("double-click to edit")})`}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setEditingCardKeyRowId(rowId);
                        setCardKeyDraft(box.specKey ?? "");
                      }}
                      style={{
                        position: "absolute",
                        top: 6,
                        left: 6,
                        padding: "1px 6px",
                        borderRadius: 999,
                        background: "var(--accent)",
                        color: "var(--accent-fg)",
                        fontSize: 10,
                        fontWeight: 700,
                        boxShadow: "0 1px 4px rgba(0,0,0,0.22)",
                        cursor: "text",
                      }}
                    >
                      {box.specKey}
                    </span>
                  )
                )}
                {(() => {
                  const nextStamp = (cur?: MoodboardApproval): MoodboardApproval | null =>
                    !cur ? "approved" : cur === "approved" ? "revise" : cur === "revise" ? "hold" : null;
                  const stampText =
                    box.approval === "approved"
                      ? `✓ ${tr("Approved")}`
                      : box.approval === "revise"
                        ? `↻ ${tr("Revise")}`
                        : box.approval === "hold"
                          ? `⏸ ${tr("Hold")}`
                          : `+ ${tr("Stamp")}`;
                  return (
                    <button
                      type="button"
                      className={box.approval ? "moodboard-approval-badge" : "moodboard-approval-badge moodboard-stamp-idle"}
                      data-moodboard-approval-badge={rowId}
                      data-approval={box.approval ?? "none"}
                      title={tr("Click to cycle client approval stamp (Approved / Revise / Hold)")}
                      onClick={(e) => {
                        e.stopPropagation();
                        void conductor.dispatch("moodboard.placeCard", {
                          rowId,
                          approval: nextStamp(box.approval),
                        });
                      }}
                      style={{
                        background:
                          box.approval === "approved"
                            ? "#dcfce7"
                            : box.approval === "revise"
                              ? "#fef3c7"
                              : box.approval === "hold"
                                ? "#fee2e2"
                                : cardBg,
                        color:
                          box.approval === "approved"
                            ? "#15803d"
                            : box.approval === "revise"
                              ? "#b45309"
                              : box.approval === "hold"
                                ? "#b91c1c"
                                : cardDim,
                        borderColor:
                          box.approval === "approved"
                            ? "#86efac"
                            : box.approval === "revise"
                              ? "#fcd34d"
                              : box.approval === "hold"
                                ? "#fca5a5"
                                : cardHairline,
                      }}
                    >
                      {stampText}
                    </button>
                  );
                })()}
                {/* Visual preview body (rendered image / PDF page-1 / file-type icon card) */}
                {primaryMedia ? (
                  <div
                    onClick={(e) => {
                      if (eyedropperActive) {
                        e.stopPropagation();
                        const imgEl = e.currentTarget.querySelector("img");
                        const hex = imgEl ? sampleColorFromImageClick(imgEl, e.clientX, e.clientY) : "#2e7d32";
                        setEyedropperActive(false);
                        void conductor.dispatch("moodboard.addSwatch", {
                          hex,
                          label: displayTitle.slice(0, 18),
                          x: box.x + box.w + 16,
                          y: box.y,
                        });
                        return;
                      }
                      if (presenting || deckActive) {
                        e.stopPropagation();
                        setPreviewMedia({ rowId, title: displayTitle, src: primaryMedia.src });
                      }
                    }}
                    onDoubleClick={(e) => {
                      if (eyedropperActive) return;
                      e.stopPropagation();
                      setPreviewMedia({ rowId, title: displayTitle, src: primaryMedia.src });
                    }}
                    title={
                      eyedropperActive
                        ? tr("Click to sample color swatch")
                        : presenting || deckActive
                          ? tr("Click to enlarge in lightbox")
                          : tr("Double-click to open full size")
                    }
                    style={{
                      flex: "1 1 auto",
                      minHeight: 72,
                      borderRadius: isPolaroid ? 2 : 6,
                      overflow: "hidden",
                      background: isLightBackdrop && !isBlueprint ? "#f5f2eb" : "var(--bg-app)",
                      border: isLightBackdrop && !isBlueprint ? "1px solid #e7e1d6" : "1px solid color-mix(in srgb, var(--border) 50%, transparent)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: eyedropperActive ? "crosshair" : "zoom-in",
                    }}
                  >
                    <img
                      src={primaryMedia.thumb || primaryMedia.src}
                      alt={displayTitle}
                      draggable={false}
                      onMouseDown={(ev) => {
                        if (reframingRowId !== rowId || !reframeDraft) return;
                        ev.stopPropagation();
                        ev.preventDefault();
                        reframeDragRef.current = {
                          startX: ev.clientX,
                          startY: ev.clientY,
                          origX: reframeDraft.cropX,
                          origY: reframeDraft.cropY,
                        };
                        const onMove = (mv: MouseEvent) => {
                          if (!reframeDragRef.current) return;
                          const dx = mv.clientX - reframeDragRef.current.startX;
                          const dy = mv.clientY - reframeDragRef.current.startY;
                          const nextX = Math.max(0, Math.min(100, Math.round(reframeDragRef.current.origX - dx * 0.4)));
                          const nextY = Math.max(0, Math.min(100, Math.round(reframeDragRef.current.origY - dy * 0.4)));
                          setReframeDraft((d) => (d ? { ...d, cropX: nextX, cropY: nextY } : d));
                        };
                        const onUp = () => {
                          reframeDragRef.current = null;
                          window.removeEventListener("mousemove", onMove);
                          window.removeEventListener("mouseup", onUp);
                        };
                        window.addEventListener("mousemove", onMove);
                        window.addEventListener("mouseup", onUp);
                      }}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: box.imageFit ?? "cover",
                        objectPosition:
                          reframingRowId === rowId && reframeDraft
                            ? `${reframeDraft.cropX}% ${reframeDraft.cropY}%`
                            : box.cropX !== undefined && box.cropY !== undefined
                              ? `${box.cropX}% ${box.cropY}%`
                              : (box.imagePosition ?? "center"),
                        transform: (() => {
                          const z = reframingRowId === rowId && reframeDraft ? reframeDraft.cropZoom : (box.cropZoom ?? 1);
                          return z > 1 ? `scale(${z})` : undefined;
                        })(),
                        cursor: reframingRowId === rowId ? "grab" : undefined,
                        display: "block",
                      }}
                    />
                    {reframingRowId === rowId && reframeDraft && (
                      <div
                        data-moodboard-reframe-bar
                        onMouseDown={(ev) => ev.stopPropagation()}
                        onClick={(ev) => ev.stopPropagation()}
                        style={{
                          position: "absolute",
                          left: 6,
                          right: 6,
                          bottom: 6,
                          padding: "6px 8px",
                          borderRadius: 6,
                          background: "color-mix(in srgb, var(--bg-panel) 94%, transparent)",
                          border: "1px solid var(--border)",
                          display: "grid",
                          gap: 4,
                          fontSize: 10,
                          color: "var(--text)",
                        }}
                      >
                        <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ width: 42 }}>{tr("Zoom")}</span>
                          <input
                            type="range"
                            min={1}
                            max={2.5}
                            step={0.05}
                            value={reframeDraft.cropZoom}
                            onChange={(ev) => setReframeDraft((d) => (d ? { ...d, cropZoom: Number(ev.target.value) } : d))}
                            style={{ flex: 1 }}
                          />
                          <span>{reframeDraft.cropZoom.toFixed(2)}×</span>
                        </label>
                        <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ width: 42 }}>{tr("Rotate")}</span>
                          <input
                            type="range"
                            min={-15}
                            max={15}
                            step={1}
                            value={reframeDraft.rotation}
                            onChange={(ev) => setReframeDraft((d) => (d ? { ...d, rotation: Number(ev.target.value) } : d))}
                            style={{ flex: 1 }}
                          />
                          <span>{reframeDraft.rotation}°</span>
                        </label>
                        <div style={{ display: "flex", alignItems: "center", gap: 3, flexWrap: "wrap" }}>
                          <span style={{ width: 42, opacity: 0.78 }}>{tr("Ratio")}</span>
                          {(
                            [
                              ["16:9", "16:9"],
                              ["3:2", "3:2"],
                              ["4:3", "4:3"],
                              ["1:1", "1:1"],
                              ["free", tr("Free")],
                            ] as const
                          ).map(([ar, label]) => {
                            const active = (box.aspectRatio ?? "free") === ar;
                            return (
                              <button
                                key={ar}
                                type="button"
                                className={active ? "btn" : "tool"}
                                data-card-aspect={ar}
                                aria-pressed={active}
                                style={{ fontSize: 9.5, padding: "1px 5px" }}
                                onClick={() =>
                                  void conductor.dispatch("moodboard.updateCardTransform", { rowId, aspectRatio: ar })
                                }
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                        <div style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>
                          <button
                            type="button"
                            className="tool"
                            style={{ fontSize: 10, padding: "1px 6px" }}
                            onClick={() => setReframeDraft({ cropZoom: 1, cropX: 50, cropY: 50, rotation: 0 })}
                          >
                            {tr("Reset")}
                          </button>
                          <button
                            type="button"
                            className="btn"
                            style={{ fontSize: 10, padding: "1px 8px" }}
                            onClick={() => {
                              void conductor.dispatch("moodboard.updateCardTransform", {
                                rowId,
                                cropZoom: reframeDraft.cropZoom <= 1 ? null : reframeDraft.cropZoom,
                                cropX: reframeDraft.cropX,
                                cropY: reframeDraft.cropY,
                                rotation: reframeDraft.rotation === 0 ? null : reframeDraft.rotation,
                              });
                              setReframingRowId(null);
                              setReframeDraft(null);
                            }}
                          >
                            {tr("Done")}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : primaryFile ? (
                  <div
                    style={{
                      flex: "1 1 auto",
                      minHeight: 68,
                      borderRadius: 5,
                      background: isBlueprint
                        ? "rgba(56, 189, 248, 0.12)"
                        : "color-mix(in srgb, var(--accent) 8%, var(--bg-app))",
                      border: "1px dashed var(--border)",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 4,
                      padding: 6,
                      textAlign: "center",
                    }}
                  >
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: "3px 8px",
                        borderRadius: 4,
                        background: isPdfFileName(primaryFile.name, primaryFile.mime)
                          ? "#dc2626"
                          : isDrawingFileName(primaryFile.name)
                            ? "#2563eb"
                            : isPreviewableImageName(primaryFile.name, primaryFile.mime)
                              ? "#16a34a"
                              : "var(--accent)",
                        color: "#ffffff",
                        letterSpacing: 0.5,
                      }}
                    >
                      {fileExtensionBadge(primaryFile.name)}
                    </span>
                    <span style={{ fontSize: 10, color: cardDim, wordBreak: "break-word", maxWidth: "100%" }}>
                      {primaryFile.name} · {formatAttachmentBytes(primaryFile.bytes)}
                    </span>
                  </div>
                ) : (
                  notes && (
                    <div
                      style={{
                        flex: "1 1 auto",
                        minHeight: 50,
                        fontSize: 11,
                        lineHeight: 1.45,
                        color: cardDim,
                        overflow: "auto",
                        padding: "4px 2px",
                      }}
                    >
                      {box.richNote || looksLikeRichNote(notes) ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                          {parseRichNoteBlocks(notes).map((blk) => {
                            const renderSpans = (spans: typeof blk.spans) =>
                              spans.map((sp, i) =>
                                sp.kind === "bold" ? (
                                  <strong key={i}>{sp.text}</strong>
                                ) : sp.kind === "code" ? (
                                  <code
                                    key={i}
                                    style={{
                                      background: "rgba(128,128,128,0.16)",
                                      padding: "0 3px",
                                      borderRadius: 3,
                                      fontSize: 10,
                                    }}
                                  >
                                    {sp.text}
                                  </code>
                                ) : (
                                  <span key={i}>{sp.text}</span>
                                ),
                              );
                            if (blk.kind === "heading") {
                              return (
                                <div key={blk.lineIndex} style={{ fontWeight: 700, fontSize: 11.5, color: cardText }}>
                                  {renderSpans(blk.spans)}
                                </div>
                              );
                            }
                            if (blk.kind === "checklist") {
                              return (
                                <label
                                  key={blk.lineIndex}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  style={{ display: "flex", alignItems: "flex-start", gap: 5, cursor: "pointer" }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={blk.checked}
                                    onChange={() => {
                                      if (!notesCol) return;
                                      const updated = toggleRichNoteChecklistLine(notes, blk.lineIndex);
                                      setCell(row.id, notesCol.id, updated);
                                    }}
                                    style={{ marginTop: 2 }}
                                  />
                                  <span style={{ textDecoration: blk.checked ? "line-through" : undefined, opacity: blk.checked ? 0.65 : 1 }}>
                                    {renderSpans(blk.spans)}
                                  </span>
                                </label>
                              );
                            }
                            if (blk.kind === "bullet") {
                              return (
                                <div key={blk.lineIndex} style={{ display: "flex", gap: 5, paddingLeft: 2 }}>
                                  <span>•</span>
                                  <span>{renderSpans(blk.spans)}</span>
                                </div>
                              );
                            }
                            return <div key={blk.lineIndex}>{renderSpans(blk.spans)}</div>;
                          })}
                        </div>
                      ) : (
                        notes
                      )}
                    </div>
                  )
                )}

                {/* Card title & metadata footer */}
                <div style={{ flex: "0 0 auto", marginTop: 6, display: "flex", flexDirection: "column", gap: 3 }}>
                  {editingTitleRowId === rowId ? (
                    <input
                      type="text"
                      autoFocus
                      aria-label={tr("Card title")}
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      onBlur={() => {
                        if (cancellingEditRef.current) {
                          cancellingEditRef.current = false;
                          return;
                        }
                        const trimmed = titleDraft.trim();
                        const currentTitle = titleCol ? String(row.cells[titleCol.id] ?? "").trim() : "";
                        if (titleCol && trimmed && trimmed !== currentTitle) {
                          setCell(row.id, titleCol.id, trimmed);
                        }
                        setEditingTitleRowId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.currentTarget.blur();
                        } else if (e.key === "Escape") {
                          cancellingEditRef.current = true;
                          setEditingTitleRowId(null);
                        }
                      }}
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        padding: "2px 4px",
                        background: "var(--bg-app)",
                        color: "var(--text)",
                        border: "1px solid var(--accent)",
                        borderRadius: 3,
                      }}
                    />
                  ) : (
                    <div
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setEditingTitleRowId(rowId);
                        setTitleDraft(displayTitle);
                      }}
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        cursor: "text",
                      }}
                      title={displayTitle}
                    >
                      {displayTitle}
                    </div>
                  )}

                  {editingCaptionRowId === rowId ? (
                    <input
                      type="text"
                      autoFocus
                      aria-label={tr("Card caption")}
                      value={captionDraft}
                      placeholder={tr("Material or sheet caption…")}
                      onChange={(e) => setCaptionDraft(e.target.value)}
                      onBlur={() => {
                        setEditingCaptionRowId(null);
                        void conductor.dispatch("moodboard.placeCard", {
                          rowId,
                          caption: captionDraft.trim() || null,
                        });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.currentTarget.blur();
                        } else if (e.key === "Escape") {
                          setEditingCaptionRowId(null);
                        }
                      }}
                      style={{
                        fontSize: 10,
                        padding: "1px 4px",
                        background: "var(--bg-app)",
                        color: "var(--text)",
                        border: "1px solid var(--accent)",
                        borderRadius: 3,
                      }}
                    />
                  ) : (
                    box.caption && (
                      <div
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setEditingCaptionRowId(rowId);
                          setCaptionDraft(box.caption ?? "");
                        }}
                        style={{
                          fontSize: 10,
                          fontWeight: 600,
                          color: isBlueprint ? "#7dd3fc" : "var(--accent)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          cursor: "text",
                        }}
                        title={box.caption}
                      >
                        {box.caption}
                      </div>
                    )
                  )}

                  {(primaryMedia && notes) && (
                    <div
                      style={{
                        fontSize: 10,
                        color: cardDim,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={notes}
                    >
                      {notes}
                    </div>
                  )}

                  <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                    {category && (
                      <span
                        style={{
                          fontSize: 9,
                          padding: "1px 6px",
                          borderRadius: 999,
                          border: `1px solid ${cardHairline}`,
                          background: isLightBackdrop && !isBlueprint ? "#f7f4ee" : "transparent",
                          color: cardDim,
                        }}
                      >
                        {category}
                      </span>
                    )}
                    {primaryFile?.dataUrl && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void saveAttachedFile(primaryFile.name, primaryFile.dataUrl!, primaryFile.mime).then((handled) => {
                            if (!handled) {
                              select(row.id, titleCol?.id ?? null);
                              openPanel("detail");
                            }
                          });
                        }}
                        title={`${tr("Download")} ${primaryFile.name}`}
                        style={{
                          fontSize: 9,
                          padding: "1px 5px",
                          borderRadius: 3,
                          border: "1px solid var(--border)",
                          background: "transparent",
                          color: cardDim,
                          cursor: "pointer",
                        }}
                      >
                        ↓ {fileExtensionBadge(primaryFile.name)}
                      </button>
                    )}
                    {(() => {
                      const fname = primaryFile?.name ?? primaryMedia?.name ?? "";
                      const revInfo = fname ? parseDrawingRevisionBadge(fname) : null;
                      const cardCompanion = companionAppFor({
                        name: fname || undefined,
                        url: primaryFile?.blobRef?.url,
                        mime: primaryFile?.mime ?? primaryMedia?.original?.type,
                      });
                      const isPdfOrDwg = fname ? isPdfFileName(fname, primaryFile?.mime ?? "") || isDrawingFileName(fname) : false;
                      return (
                        <>
                          {revInfo && (revInfo.sheetNo || revInfo.rev) && (
                            <span
                              data-moodboard-rev-badge={rowId}
                              style={{
                                fontSize: 9,
                                padding: "1px 5px",
                                borderRadius: 999,
                                border: "1px solid var(--border)",
                                color: "var(--accent)",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {[revInfo.sheetNo, revInfo.rev].filter(Boolean).join(" · ")}
                            </span>
                          )}
                          {cardCompanion && (
                            <button
                              type="button"
                              data-moodboard-open-companion={rowId}
                              onClick={(e) => {
                                e.stopPropagation();
                                const targetUrl =
                                  isDesktopSurface() && cardCompanion.desktopUrl
                                    ? cardCompanion.desktopUrl
                                    : cardCompanion.url;
                                window.open(targetUrl, "_blank", "noopener,noreferrer");
                              }}
                              title={tr(cardCompanion.label)}
                              style={{
                                fontSize: 9,
                                padding: "1px 5px",
                                borderRadius: 3,
                                border: "1px solid var(--border)",
                                background: "transparent",
                                color: "var(--accent)",
                                cursor: "pointer",
                              }}
                            >
                              {cardCompanion.app === "draft" ? "Draft ↗" : "Redline ↗"}
                            </button>
                          )}
                          {isPdfOrDwg && (
                            <button
                              type="button"
                              data-moodboard-refresh-preview={rowId}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (primaryFile?.dataUrl && isPdfFileName(fname, primaryFile.mime)) {
                                  void pinSingleEntry(
                                    {
                                      name: primaryFile.name,
                                      mime: primaryFile.mime,
                                      bytes: primaryFile.bytes,
                                      dataUrl: primaryFile.dataUrl,
                                    },
                                    box.x,
                                    box.y,
                                    rowId,
                                    1,
                                  );
                                } else {
                                  replaceFileRowRef.current = rowId;
                                  fileInputRef.current?.click();
                                }
                              }}
                              title={tr("Refresh drawing snapshot or upload revised revision")}
                              style={{
                                fontSize: 9,
                                padding: "1px 4px",
                                borderRadius: 3,
                                border: "1px solid var(--border)",
                                background: "transparent",
                                color: cardDim,
                                cursor: "pointer",
                              }}
                            >
                              ↻
                            </button>
                          )}
                        </>
                      );
                    })()}
                    {rowFiles.length > 0 && (
                      <span style={{ fontSize: 9, color: cardDim }} title={`${rowFiles.length} file(s)`}>
                        📎{rowFiles.length}
                      </span>
                    )}
                    {box.pinned && (
                      <span
                        data-moodboard-card-locked="true"
                        title={tr("Card position is locked")}
                        style={{
                          fontSize: 9,
                          padding: "0 4px",
                          borderRadius: 3,
                          border: "1px solid var(--border)",
                          color: cardDim,
                        }}
                      >
                        🔒
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        useRowCommentsDialogStore.getState().openForRow(rowId);
                      }}
                      title={tr("Comments…")}
                      style={{
                        marginLeft: "auto",
                        fontSize: 9,
                        padding: "0 5px",
                        borderRadius: 4,
                        border: `1px solid ${cardHairline}`,
                        background: "transparent",
                        color: cardDim,
                        cursor: "pointer",
                      }}
                    >
                      {commentCount > 0 ? `💬${commentCount}` : "💬"}
                    </button>
                  </div>
                </div>

                {/* Resize corner handle */}
                {!box.pinned && (
                  <div
                    title={tr("Resize card")}
                    onMouseDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      dragOpRef.current = {
                        kind: "layoutDrag",
                        startX: e.clientX,
                        startY: e.clientY,
                        baseLayout: useSheetStore.getState().sheet.moodboard ?? defaultMoodboardLayout(),
                        stepOp: { kind: "cardResize", rowId, origBox: box },
                      };
                    }}
                    style={{
                      position: "absolute",
                      right: 2,
                      bottom: 2,
                      width: 12,
                      height: 12,
                      cursor: "nwse-resize",
                      opacity: 0.45,
                      borderRight: "2px solid var(--text-dim)",
                      borderBottom: "2px solid var(--text-dim)",
                    }}
                  />
                )}
              </div>
            );
          })}

          {/* Color Palette Swatches */}
          {layout.swatches.map((sw) => {
            const swatchBg = isLightBackdrop ? "#ffffff" : "var(--bg-panel)";
            const swatchText = isLightBackdrop ? "#1f1d1a" : "var(--text)";
            const swatchDim = isLightBackdrop ? "#686157" : "var(--text-dim)";
            const swatchBorder = isLightBackdrop ? "#e2dcd2" : "var(--border)";
            const isTall = sw.layout === "tall";
            return (
            <div
              key={sw.id}
              className="moodboard-swatch-card"
              data-moodboard-swatch={sw.id}
              data-swatch-layout={isTall ? "tall" : "compact"}
              data-moodboard-swatch-editing={
                editingSwatchMetaId === sw.id || editingSwatchKeyId === sw.id || editingSwatchId === sw.id
                  ? "true"
                  : undefined
              }
              onDragOver={(e) => {
                if ((e.dataTransfer?.files?.length ?? 0) > 0) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              }}
              onDrop={(e) => {
                const file = e.dataTransfer?.files?.[0];
                if (!file || !file.type.startsWith("image/")) return;
                e.preventDefault();
                e.stopPropagation();
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === "string") {
                    void conductor.dispatch("moodboard.updateSwatch", { swatchId: sw.id, textureUrl: reader.result });
                  }
                };
                reader.readAsDataURL(file);
              }}
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  if ((e.target as HTMLElement).closest("input, button")) return;
                  e.stopPropagation();
                  setSelectedSwatchId(sw.id);
                  setSelectedShapeId(null);
                  setSelectedPinId(null);
                  dragOpRef.current = {
                    kind: "layoutDrag",
                    startX: e.clientX,
                    startY: e.clientY,
                    baseLayout: useSheetStore.getState().sheet.moodboard ?? defaultMoodboardLayout(),
                    stepOp: { kind: "swatchMove", swatchId: sw.id, origX: sw.x, origY: sw.y },
                  };
                }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setSelectedSwatchId(sw.id);
                setCtxMenu({ x: e.clientX, y: e.clientY, kind: "swatch", swatchId: sw.id });
              }}
              style={{
                position: "absolute",
                left: sw.x,
                top: sw.y,
                width: sw.width ?? (isTall ? 184 : 224),
                zIndex: sw.z ?? 5,
                opacity:
                  isFilteringBoard &&
                  !matchesMoodboardMetaFilter({
                    title: sw.label,
                    detail: sw.spec,
                    code: sw.specKey,
                    query: boardSearch,
                    filter: boardFilter,
                  })
                    ? 0.22
                    : 1,
                transition: "opacity 140ms ease",
                display: "flex",
                flexDirection: isTall ? "column" : "row",
                alignItems: isTall ? "stretch" : "center",
                gap: isTall ? 8 : 10,
                padding: isTall ? 0 : 10,
                overflow: isTall ? "hidden" : "visible",
                borderRadius: 10,
                background: swatchBg,
                color: swatchText,
                border: selectedSwatchId === sw.id ? "2px solid var(--accent)" : `1px solid ${swatchBorder}`,
                boxShadow: isLightBackdrop
                  ? "0 8px 22px rgba(28, 24, 20, 0.08)"
                  : "0 4px 12px rgba(0, 0, 0, 0.22)",
                cursor: "grab",
              }}
            >
              {editingSwatchKeyId === sw.id ? (
                <input
                  type="text"
                  autoFocus
                  aria-label={tr("Spec key")}
                  value={swatchKeyDraft}
                  onChange={(e) => setSwatchKeyDraft(e.target.value)}
                  onBlur={() => {
                    setEditingSwatchKeyId(null);
                    void conductor.dispatch("moodboard.updateSwatch", {
                      swatchId: sw.id,
                      specKey: swatchKeyDraft.trim() || null,
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    else if (e.key === "Escape") setEditingSwatchKeyId(null);
                  }}
                  style={{
                    position: "absolute",
                    top: -7,
                    left: 8,
                    width: 48,
                    padding: "1px 5px",
                    borderRadius: 999,
                    border: "1px solid var(--accent)",
                    background: "var(--bg-app)",
                    color: "var(--text)",
                    fontSize: 9,
                    fontWeight: 700,
                  }}
                />
              ) : (
                sw.specKey && (
                  <span
                    data-moodboard-swatch-key={sw.id}
                    title={tr("Double-click to edit swatch spec key")}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingSwatchKeyId(sw.id);
                      setSwatchKeyDraft(sw.specKey ?? "");
                    }}
                    style={{
                      position: "absolute",
                      top: -7,
                      left: 8,
                      padding: "1px 6px",
                      borderRadius: 999,
                      background: "#111827",
                      color: "#ffffff",
                      fontSize: 9,
                      fontWeight: 700,
                      boxShadow: "0 1px 4px rgba(0,0,0,0.22)",
                      cursor: "text",
                    }}
                  >
                    {sw.specKey}
                  </span>
                )
              )}
              <label
                title={tr("Pick swatch color")}
                style={{
                  position: "relative",
                  width: isTall ? "100%" : 46,
                  height: isTall ? 108 : 46,
                  borderRadius: isTall ? 0 : 7,
                  background: swatchHexDrafts[sw.id] ?? sw.hex,
                  border: isTall ? "none" : `1px solid ${swatchBorder}`,
                  borderBottom: isTall ? `1px solid ${swatchBorder}` : undefined,
                  boxShadow: isTall ? undefined : "inset 0 0 0 1px rgba(0, 0, 0, 0.06)",
                  flex: "0 0 auto",
                  overflow: "hidden",
                  cursor: "pointer",
                }}
              >
                {sw.textureUrl && (
                  <img
                    src={sw.textureUrl}
                    alt={sw.label}
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      borderRadius: isTall ? 0 : 6,
                      pointerEvents: "none",
                      display: "block",
                    }}
                  />
                )}
                <input
                  type="color"
                  aria-label={`${tr("Color")} ${sw.label}`}
                  value={swatchHexDrafts[sw.id] ?? sw.hex}
                  onChange={(e) => {
                    const nextHex = e.target.value.toUpperCase();
                    setSwatchHexDrafts((prev) => ({ ...prev, [sw.id]: nextHex }));
                  }}
                  onBlur={() => {
                    const nextHex = swatchHexDrafts[sw.id];
                    setSwatchHexDrafts((prev) => {
                      if (!(sw.id in prev)) return prev;
                      const next = { ...prev };
                      delete next[sw.id];
                      return next;
                    });
                    if (nextHex && nextHex !== sw.hex.toUpperCase()) {
                      void conductor.dispatch("moodboard.updateSwatch", { swatchId: sw.id, hex: nextHex });
                    }
                  }}
                  style={{ opacity: 0, position: "absolute", inset: 0, width: "100%", height: "100%", cursor: "pointer" }}
                />
              </label>
              <div style={{ minWidth: 0, flex: "1 1 auto", padding: isTall ? "2px 10px 10px" : 0 }}>
                {editingSwatchId === sw.id ? (
                  <input
                    type="text"
                    autoFocus
                    aria-label={tr("Swatch name")}
                    value={swatchLabelDraft}
                    onChange={(e) => setSwatchLabelDraft(e.target.value)}
                    onBlur={() => {
                      if (cancellingEditRef.current) {
                        cancellingEditRef.current = false;
                        return;
                      }
                      const next = swatchLabelDraft.trim();
                      if (next && next !== sw.label) {
                        void conductor.dispatch("moodboard.updateSwatch", { swatchId: sw.id, label: next });
                      }
                      setEditingSwatchId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        e.currentTarget.blur();
                      } else if (e.key === "Escape") {
                        cancellingEditRef.current = true;
                        setEditingSwatchId(null);
                      }
                    }}
                    style={{
                      width: "100%",
                      fontSize: 11,
                      padding: "1px 3px",
                      background: isLightBackdrop ? "#f7f4ee" : "var(--bg-app)",
                      color: swatchText,
                      border: "1px solid var(--accent)",
                      borderRadius: 3,
                    }}
                  />
                ) : (
                  <div
                    onDoubleClick={() => {
                      setEditingSwatchId(sw.id);
                      setSwatchLabelDraft(sw.label);
                    }}
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: swatchText,
                      lineHeight: 1.25,
                      whiteSpace: "normal",
                      overflowWrap: "anywhere",
                      cursor: "text",
                    }}
                  >
                    {sw.label}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(sw.hex);
                    useNoticeStore.getState().show(`Copied ${sw.hex}`);
                  }}
                  title={tr("Copy hex color")}
                  style={{
                    border: "none",
                    padding: 0,
                    background: "transparent",
                    color: swatchDim,
                    fontSize: 10,
                    fontFamily: "monospace",
                    cursor: "pointer",
                  }}
                >
                  {sw.hex.toUpperCase()}
                </button>
                {editingSwatchSpecId === sw.id ? (
                  <input
                    type="text"
                    autoFocus
                    data-moodboard-swatch-spec-input
                    aria-label={tr("Material or finish spec")}
                    placeholder={tr("Finish / spec…")}
                    value={swatchSpecDraft}
                    onChange={(e) => setSwatchSpecDraft(e.target.value)}
                    onBlur={() => {
                      if (cancellingEditRef.current) {
                        cancellingEditRef.current = false;
                        return;
                      }
                      if (swatchSpecDraft.trim() !== (sw.spec ?? "")) {
                        void conductor.dispatch("moodboard.updateSwatch", { swatchId: sw.id, spec: swatchSpecDraft });
                      }
                      setEditingSwatchSpecId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        e.currentTarget.blur();
                      } else if (e.key === "Escape") {
                        cancellingEditRef.current = true;
                        setEditingSwatchSpecId(null);
                      }
                    }}
                    style={{
                      width: "100%",
                      fontSize: 9,
                      marginTop: 2,
                      padding: "1px 3px",
                      background: isLightBackdrop ? "#f7f4ee" : "var(--bg-app)",
                      color: swatchText,
                      border: "1px solid var(--accent)",
                      borderRadius: 3,
                    }}
                  />
                ) : (
                  <div
                    data-moodboard-swatch-spec={sw.id}
                    onClick={() => {
                      setEditingSwatchSpecId(sw.id);
                      setSwatchSpecDraft(sw.spec ?? "");
                    }}
                    title={tr("Click to set material / finish specification")}
                    style={{
                      fontSize: 10,
                      color: swatchDim,
                      lineHeight: 1.25,
                      whiteSpace: "normal",
                      overflowWrap: "anywhere",
                      cursor: "text",
                      marginTop: 2,
                    }}
                  >
                    {sw.spec || tr("Add spec…")}
                  </div>
                )}
                {(sw.supplier || sw.unitCost !== undefined || sw.leadTimeWeeks !== undefined) && (
                  <div
                    data-moodboard-swatch-meta={sw.id}
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 3,
                      marginTop: 3,
                      fontSize: 9,
                      color: swatchDim,
                    }}
                  >
                    {sw.unitCost !== undefined && (
                      <span
                        style={{
                          padding: "0 4px",
                          borderRadius: 4,
                          border: `1px solid ${swatchBorder}`,
                          fontWeight: 600,
                        }}
                      >
                        ${sw.unitCost.toFixed(0)}{sw.unit ? `/${sw.unit}` : ""}
                      </span>
                    )}
                    {sw.leadTimeWeeks !== undefined && (
                      <span
                        style={{
                          padding: "0 4px",
                          borderRadius: 4,
                          fontWeight: 600,
                          background: sw.leadTimeWeeks >= 8 ? "rgba(217, 119, 6, 0.16)" : "transparent",
                          color: sw.leadTimeWeeks >= 8 ? "#b45309" : swatchDim,
                          border: `1px solid ${sw.leadTimeWeeks >= 8 ? "rgba(217, 119, 6, 0.45)" : swatchBorder}`,
                        }}
                      >
                        {sw.leadTimeWeeks}w
                      </span>
                    )}
                    {sw.supplier && (
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 110 }}>
                        {sw.supplier}
                      </span>
                    )}
                  </div>
                )}
                {editingSwatchMetaId === sw.id && (
                  <div
                    data-moodboard-swatch-meta-editor={sw.id}
                    onMouseDown={(e) => e.stopPropagation()}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 3,
                      marginTop: 4,
                      padding: 4,
                      borderRadius: 4,
                      border: `1px solid ${swatchBorder}`,
                      background: isLightBackdrop ? "#f7f4ee" : "var(--bg-app)",
                    }}
                  >
                    <input
                      type="text"
                      placeholder={tr("Supplier")}
                      value={swMetaSupplier}
                      onChange={(e) => setSwMetaSupplier(e.target.value)}
                      style={{ fontSize: 9, padding: "2px 4px", border: "1px solid var(--border)", borderRadius: 3, background: "var(--bg-app)", color: "var(--text)" }}
                    />
                    <div style={{ display: "flex", gap: 3 }}>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder={tr("Cost")}
                        value={swMetaCost}
                        onChange={(e) => setSwMetaCost(e.target.value)}
                        style={{ flex: 1, minWidth: 0, fontSize: 9, padding: "2px 4px", border: "1px solid var(--border)", borderRadius: 3, background: "var(--bg-app)", color: "var(--text)" }}
                      />
                      <input
                        type="text"
                        placeholder={tr("Unit")}
                        value={swMetaUnit}
                        onChange={(e) => setSwMetaUnit(e.target.value)}
                        style={{ flex: "0 0 38px", minWidth: 0, fontSize: 9, padding: "2px 4px", border: "1px solid var(--border)", borderRadius: 3, background: "var(--bg-app)", color: "var(--text)" }}
                      />
                      <input
                        type="number"
                        min={0}
                        max={260}
                        placeholder={tr("Lead (wks)")}
                        value={swMetaLead}
                        onChange={(e) => setSwMetaLead(e.target.value)}
                        style={{ flex: "1.2", minWidth: 0, fontSize: 9, padding: "2px 4px", border: "1px solid var(--border)", borderRadius: 3, background: "var(--bg-app)", color: "var(--text)" }}
                      />
                    </div>
                    <div style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>
                      <button
                        type="button"
                        className="tool"
                        style={{ fontSize: 9, padding: "1px 5px" }}
                        onClick={() => setEditingSwatchMetaId(null)}
                      >
                        {tr("Cancel")}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        data-moodboard-swatch-meta-save={sw.id}
                        style={{ fontSize: 9, padding: "1px 6px" }}
                        onClick={() => {
                          const c = swMetaCost.trim() ? Number(swMetaCost) : null;
                          const l = swMetaLead.trim() ? Number(swMetaLead) : null;
                          void conductor.dispatch("moodboard.updateSwatch", {
                            swatchId: sw.id,
                            supplier: swMetaSupplier.trim() || null,
                            unitCost: c !== null && Number.isFinite(c) && c >= 0 ? c : null,
                            unit: swMetaUnit.trim() || null,
                            leadTimeWeeks: l !== null && Number.isFinite(l) && l >= 0 ? Math.min(260, l) : null,
                          });
                          setEditingSwatchMetaId(null);
                        }}
                      >
                        {tr("Save")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div
                className="moodboard-swatch-actions"
                style={{
                  position: isTall ? "absolute" : "static",
                  top: isTall ? 6 : undefined,
                  right: isTall ? 6 : undefined,
                  background: isTall ? swatchBg : "transparent",
                  borderRadius: isTall ? 6 : 0,
                  padding: isTall ? "2px 4px" : 0,
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                  alignItems: "flex-end",
                  flex: "0 0 auto",
                }}
              >
                <div style={{ display: "flex", gap: 2, alignItems: "center" }}>
                  <button
                    type="button"
                    data-moodboard-swatch-edit-meta={sw.id}
                    title={tr("Edit cost, lead time & supplier")}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (editingSwatchMetaId === sw.id) {
                        setEditingSwatchMetaId(null);
                      } else {
                        setEditingSwatchMetaId(sw.id);
                        setSwMetaSupplier(sw.supplier ?? "");
                        setSwMetaCost(sw.unitCost !== undefined ? String(sw.unitCost) : "");
                        setSwMetaUnit(sw.unit ?? "");
                        setSwMetaLead(sw.leadTimeWeeks !== undefined ? String(sw.leadTimeWeeks) : "");
                      }
                    }}
                    style={{
                      border: `1px solid ${swatchBorder}`,
                      borderRadius: 3,
                      background: "transparent",
                      color: swatchDim,
                      cursor: "pointer",
                      fontSize: 9,
                      padding: "0 4px",
                    }}
                  >
                    $/wk
                  </button>
                  <button
                    type="button"
                    data-moodboard-swatch-save-lib={sw.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      void conductor
                        .dispatch("materialLibrary.save", {
                          name: sw.label || sw.hex.toUpperCase(),
                          hex: sw.hex,
                          specKey: sw.specKey ?? "",
                          spec: sw.spec ?? "",
                          ...(sw.supplier ? { supplier: sw.supplier } : {}),
                          ...(sw.unitCost !== undefined ? { unitCost: sw.unitCost } : {}),
                          ...(sw.unit ? { unit: sw.unit } : {}),
                          ...(sw.leadTimeWeeks !== undefined ? { leadTimeWeeks: sw.leadTimeWeeks } : {}),
                          ...(sw.textureUrl ? { textureUrl: sw.textureUrl } : {}),
                        })
                        .then((r) => {
                          if (r.ok) {
                            useNoticeStore.getState().show(`Saved "${sw.label || sw.hex.toUpperCase()}" to Material Library.`);
                          }
                        });
                    }}
                    title={tr("Save swatch to workspace Material Library")}
                    style={{
                      border: `1px solid ${swatchBorder}`,
                      borderRadius: 3,
                      background: "transparent",
                      color: swatchDim,
                      cursor: "pointer",
                      fontSize: 9,
                      padding: "0 4px",
                    }}
                  >
                    +Lib
                  </button>
                  <button
                    type="button"
                    data-moodboard-swatch-layout={sw.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      void conductor.dispatch("moodboard.updateSwatch", {
                        swatchId: sw.id,
                        layout: isTall ? "compact" : "tall",
                      });
                    }}
                    title={tr("Toggle sample chip layout (Row / Tall card)")}
                    style={{
                      border: `1px solid ${swatchBorder}`,
                      borderRadius: 3,
                      background: "transparent",
                      color: isTall ? "var(--accent)" : swatchDim,
                      cursor: "pointer",
                      fontSize: 9,
                      padding: "0 4px",
                    }}
                  >
                    {isTall ? tr("Row") : tr("Tall")}
                  </button>
                  <button
                    type="button"
                    data-moodboard-swatch-texture={sw.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      swatchTextureTargetRef.current = sw.id;
                      swatchTextureInputRef.current?.click();
                    }}
                    title={tr("Attach material texture photo to swatch (or drop image onto swatch)")}
                    style={{
                      border: `1px solid ${swatchBorder}`,
                      borderRadius: 3,
                      background: "transparent",
                      color: sw.textureUrl ? "var(--accent)" : swatchDim,
                      cursor: "pointer",
                      fontSize: 9,
                      padding: "0 4px",
                    }}
                  >
                    {sw.textureUrl ? tr("Tex ✓") : tr("+ Tex")}
                  </button>
                  {sw.textureUrl && (
                    <button
                      type="button"
                      data-moodboard-swatch-texture-clear={sw.id}
                      aria-label={tr("Clear swatch texture")}
                      title={tr("Remove texture image")}
                      onClick={(e) => {
                        e.stopPropagation();
                        void conductor.dispatch("moodboard.updateSwatch", { swatchId: sw.id, textureUrl: null });
                      }}
                      style={{
                        border: "none",
                        background: "transparent",
                        color: swatchDim,
                        cursor: "pointer",
                        fontSize: 10,
                        padding: "0 2px",
                      }}
                    >
                      ⌫
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`${tr("Remove swatch")} ${sw.label}`}
                    onClick={() => void conductor.dispatch("moodboard.removeSwatch", { swatchId: sw.id })}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: swatchDim,
                      cursor: "pointer",
                      fontSize: 12,
                      padding: "0 2px",
                    }}
                  >
                    ×
                  </button>
                </div>
                <div
                  data-moodboard-swatch-resize={sw.id}
                  title={tr("Drag horizontally to resize swatch card")}
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    dragOpRef.current = {
                      kind: "layoutDrag",
                      startX: e.clientX,
                      startY: e.clientY,
                      baseLayout: useSheetStore.getState().sheet.moodboard ?? defaultMoodboardLayout(),
                      stepOp: { kind: "swatchResize", swatchId: sw.id, origW: sw.width ?? 224 },
                    };
                  }}
                  style={{
                    width: 10,
                    height: 14,
                    cursor: "ew-resize",
                    marginTop: 6,
                    borderRight: `2px solid ${swatchBorder}`,
                  }}
                />
              </div>
            </div>
            );
          })}
        </div>
        </div>
      </div>
      {showMinimap && !presenting && !deckActive && (() => {
        const strokeW = Math.max(4, Math.max(minimapBounds.width, minimapBounds.height) * 0.012);
        const onMinimapPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
          const vp = viewportRef.current;
          const svg = minimapSvgRef.current;
          if (!vp || !svg) return;
          e.preventDefault();
          e.stopPropagation();
          const isViewportRect = Boolean((e.target as Element).closest?.("[data-minimap-viewport]"));
          const rect = svg.getBoundingClientRect();
          if (!isViewportRect) {
            const worldPt = minimapClientToWorld(e.clientX, e.clientY, rect, minimapBounds);
            const next = worldCenterToScroll(
              worldPt.x,
              worldPt.y,
              zoom,
              vp.clientWidth,
              vp.clientHeight,
              vp.scrollWidth - vp.clientWidth,
              vp.scrollHeight - vp.clientHeight,
            );
            vp.scrollLeft = next.left;
            vp.scrollTop = next.top;
          }
          minimapDragRef.current = {
            pointerId: e.pointerId,
            mode: isViewportRect ? "viewport" : "jump",
            startClientX: e.clientX,
            startClientY: e.clientY,
            startScrollLeft: vp.scrollLeft,
            startScrollTop: vp.scrollTop,
            bounds: minimapBounds,
          };
          svg.setPointerCapture?.(e.pointerId);
        };
        const onMinimapPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
          const drag = minimapDragRef.current;
          const vp = viewportRef.current;
          const svg = minimapSvgRef.current;
          if (!drag || drag.pointerId !== e.pointerId || !vp || !svg) return;
          const rect = svg.getBoundingClientRect();
          if (drag.mode === "viewport") {
            const next = minimapDragDeltaToScroll(
              drag.startScrollLeft,
              drag.startScrollTop,
              e.clientX - drag.startClientX,
              e.clientY - drag.startClientY,
              rect,
              drag.bounds,
              zoom,
              vp.scrollWidth - vp.clientWidth,
              vp.scrollHeight - vp.clientHeight,
            );
            vp.scrollLeft = next.left;
            vp.scrollTop = next.top;
          } else {
            const worldPt = minimapClientToWorld(e.clientX, e.clientY, rect, drag.bounds);
            const next = worldCenterToScroll(
              worldPt.x,
              worldPt.y,
              zoom,
              vp.clientWidth,
              vp.clientHeight,
              vp.scrollWidth - vp.clientWidth,
              vp.scrollHeight - vp.clientHeight,
            );
            vp.scrollLeft = next.left;
            vp.scrollTop = next.top;
          }
        };
        const onMinimapPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
          const drag = minimapDragRef.current;
          if (!drag || drag.pointerId !== e.pointerId) return;
          minimapDragRef.current = null;
          minimapSvgRef.current?.releasePointerCapture?.(e.pointerId);
        };
        return (
          <div
            data-moodboard-minimap
            style={{
              position: "absolute",
              right: 14,
              bottom: 14,
              width: 196,
              border: "1px solid var(--border)",
              borderRadius: 8,
              background: "color-mix(in srgb, var(--bg-panel) 94%, transparent)",
              boxShadow: "0 4px 14px rgba(0,0,0,0.22)",
              overflow: "hidden",
              zIndex: 30,
              backdropFilter: "blur(6px)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "3px 6px",
                borderBottom: "1px solid var(--border)",
                fontSize: 10,
                color: "var(--text-dim)",
              }}
            >
              <span style={{ fontWeight: 600 }}>{tr("Mini-map")}</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                <button
                  type="button"
                  data-moodboard-minimap-fit
                  title={tr("Fit")}
                  onClick={fitAll}
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                    background: "transparent",
                    color: "var(--text-dim)",
                    cursor: "pointer",
                    fontSize: 9.5,
                    lineHeight: 1.2,
                    padding: "1px 4px",
                  }}
                >
                  {tr("Fit")}
                </button>
                <button
                  type="button"
                  data-moodboard-minimap-reset
                  title={tr("Reset zoom and view all")}
                  onClick={() => setZoom(1)}
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                    background: "transparent",
                    color: "var(--text-dim)",
                    cursor: "pointer",
                    fontSize: 9.5,
                    lineHeight: 1.2,
                    padding: "1px 4px",
                  }}
                >
                  100%
                </button>
                <button
                  type="button"
                  data-moodboard-minimap-close
                  aria-label={tr("Hide mini-map")}
                  title={tr("Hide mini-map")}
                  onClick={() => setShowMinimap(false)}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "var(--text-dim)",
                    cursor: "pointer",
                    fontSize: 12,
                    lineHeight: 1,
                    padding: "0 3px",
                  }}
                >
                  ×
                </button>
              </span>
            </div>
            <svg
              ref={minimapSvgRef}
              data-moodboard-minimap-svg
              width={188}
              height={118}
              viewBox={`${minimapBounds.minX} ${minimapBounds.minY} ${minimapBounds.width} ${minimapBounds.height}`}
              preserveAspectRatio="xMidYMid meet"
              aria-label={tr("Mini-map")}
              onPointerDown={onMinimapPointerDown}
              onPointerMove={onMinimapPointerMove}
              onPointerUp={onMinimapPointerUp}
              onPointerCancel={onMinimapPointerUp}
              style={{ display: "block", width: "100%", height: 118, padding: 4, boxSizing: "border-box", cursor: "pointer", touchAction: "none" }}
            >
              {layout.frames.map((fr) => (
                <rect
                  key={fr.id}
                  x={fr.x}
                  y={fr.y}
                  width={fr.w}
                  height={fr.h}
                  rx={8}
                  fill="none"
                  stroke={fr.color || "var(--text-dim)"}
                  strokeDasharray={`${strokeW * 2} ${strokeW * 1.5}`}
                  strokeWidth={Math.max(1, strokeW * 0.7)}
                  opacity={0.7}
                />
              ))}
              {(layout.shapes ?? [])
                .filter((sh) => !sh.hidden)
                .map((sh) => (
                  <rect
                    key={sh.id}
                    x={sh.x}
                    y={sh.y}
                    width={sh.w}
                    height={sh.h}
                    rx={sh.kind === "circle" ? Math.min(sh.w, sh.h) / 2 : 4}
                    fill={sh.fill || "var(--text-dim)"}
                    opacity={0.35}
                  />
                ))}
              {cardPlacements
                .filter((c) => !c.box.hidden)
                .map(({ row, box }) => {
                  const id = String(row.id);
                  const isSel = String(selection.rowId) === id || selectedIds.includes(id);
                  return (
                    <rect
                      key={id}
                      x={box.x}
                      y={box.y}
                      width={box.w}
                      height={box.h}
                      rx={8}
                      fill={isSel ? "var(--accent)" : box.bgColor || "var(--text-dim)"}
                      opacity={isSel ? 0.92 : 0.55}
                    />
                  );
                })}
              {layout.swatches.map((sw) => (
                <rect
                  key={sw.id}
                  x={sw.x}
                  y={sw.y}
                  width={sw.width ?? (sw.layout === "tall" ? 184 : 224)}
                  height={sw.layout === "tall" ? 160 : 64}
                  rx={6}
                  fill={sw.hex}
                  opacity={0.85}
                />
              ))}
              <rect
                data-minimap-viewport
                x={minimapViewportWorld.x}
                y={minimapViewportWorld.y}
                width={minimapViewportWorld.w}
                height={minimapViewportWorld.h}
                fill="color-mix(in srgb, var(--accent) 12%, transparent)"
                stroke="var(--accent)"
                strokeWidth={strokeW}
                style={{ cursor: "grab" }}
              />
            </svg>
          </div>
        );
      })()}
      {compactToolbar && !presenting && !deckActive && (
        <div className="moodboard-studio-dock" data-moodboard-studio-dock role="toolbar" aria-label={tr("Design Board creation tools")}>
          <button
            type="button"
            className="tool"
            data-moodboard-add-files
            onClick={() => {
              replaceFileRowRef.current = null;
              fileInputRef.current?.click();
            }}
            title={tr("Attach images, PDFs, or drawings onto the board")}
          >
            {tr("+ File")}
          </button>
          <button type="button" className="tool" data-moodboard-add-note onClick={() => addNoteCard(72, 72)}>
            {tr("+ Note")}
          </button>
          <button type="button" className="tool" data-moodboard-add-swatch onClick={() => addSwatch(96, 96)}>
            {tr("+ Swatch")}
          </button>
          <button type="button" className="tool" data-moodboard-add-frame onClick={() => addFrame(40, 40)}>
            {tr("+ Section")}
          </button>
          <button
            type="button"
            className="tool"
            data-moodboard-add-heading
            onClick={() =>
              void conductor.dispatch("moodboard.addShape", {
                kind: "text",
                x: 96 + ((layout.shapes?.length ?? 0) * 24) % 140,
                y: 44 + ((layout.shapes?.length ?? 0) * 16) % 96,
                w: 360,
                h: 52,
                fontSize: 22,
                text: tr("Section Heading"),
              })
            }
          >
            {tr("+ Heading")}
          </button>
          <button
            type="button"
            className="tool"
            data-moodboard-draw="pen"
            aria-pressed={drawMode === "pen"}
            onClick={() => {
              setDrawMode((cur) => {
                const next = cur === "pen" ? "off" : "pen";
                if (next === "pen" && drawColor === "#facc15") setDrawColor("#1f2937");
                return next;
              });
              setConnectMode(false);
              setEyedropperActive(false);
            }}
            style={drawMode === "pen" ? { borderColor: "var(--accent)", color: "var(--accent)" } : undefined}
          >
            {tr("Draw")}
          </button>
          <div style={{ position: "relative", display: "inline-flex" }}>
            <button
              type="button"
              className="tool"
              data-moodboard-dock-more
              aria-expanded={dockMoreOpen}
              onClick={() => setDockMoreOpen((v) => !v)}
            >
              {tr("More ⋯")}
            </button>
            {dockMoreOpen && (
              <div className="moodboard-dock-popover" role="region" aria-label={tr("More canvas tools")}>
                <button type="button" className="tool" data-moodboard-add-sticky onClick={() => { setDockMoreOpen(false); addStickyCard(96, 96); }}>
                  {tr("+ Sticky")}
                </button>
                <button
                  type="button"
                  className="tool"
                  data-moodboard-add-shape
                  onClick={() => {
                    setDockMoreOpen(false);
                    void conductor.dispatch("moodboard.addShape", {
                      kind: "rect",
                      x: 112 + ((layout.shapes?.length ?? 0) * 24) % 160,
                      y: 96 + ((layout.shapes?.length ?? 0) * 24) % 120,
                      w: 180,
                      h: 96,
                    });
                  }}
                >
                  {tr("+ Shape")}
                </button>
                <button
                  type="button"
                  className="tool"
                  data-moodboard-add-label
                  onClick={() => {
                    setDockMoreOpen(false);
                    void conductor.dispatch("moodboard.addShape", {
                      kind: "text",
                      x: 128 + ((layout.shapes?.length ?? 0) * 20) % 160,
                      y: 72 + ((layout.shapes?.length ?? 0) * 20) % 120,
                      w: 200,
                      h: 44,
                      text: tr("Canvas note"),
                    });
                  }}
                >
                  {tr("+ Label")}
                </button>
                <button
                  type="button"
                  className="tool"
                  data-moodboard-connect-mode
                  aria-pressed={connectMode}
                  onClick={() => {
                    setDockMoreOpen(false);
                    setConnectMode((prev) => !prev);
                    setDrawMode("off");
                    setEyedropperActive(false);
                    setConnectFromRowId(null);
                  }}
                >
                  {connectMode ? (connectFromRowId ? tr("Pick Target…") : tr("Pick Source…")) : tr("Connect")}
                </button>
                <button
                  type="button"
                  className="tool"
                  data-moodboard-eyedropper
                  aria-pressed={eyedropperActive}
                  onClick={() => {
                    setDockMoreOpen(false);
                    setEyedropperActive((prev) => !prev);
                    setDrawMode("off");
                    setConnectMode(false);
                  }}
                >
                  {eyedropperActive ? tr("Sample image…") : tr("Eyedropper")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {feedbackSummary && !presenting && !deckActive && (
        <div
          data-moodboard-feedback-banner
          role="status"
          aria-live="polite"
          style={{
            position: "absolute",
            top: 52,
            left: "50%",
            transform: "translateX(-50%)",
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "6px 12px",
            borderRadius: 8,
            background: "var(--bg-panel)",
            border: "1px solid var(--accent)",
            boxShadow: "0 4px 16px rgba(0,0,0,0.18)",
            fontSize: 11,
          }}
        >
          <strong>{tr("Client Feedback Imported")} ({feedbackSummary.reviewer})</strong>
          <span style={{ color: "var(--text-dim)" }}>
            {feedbackSummary.updated} {tr("stamps")} · {feedbackSummary.commented} {tr("notes")} · {feedbackSummary.pinsAdded} {tr("pins")} · {feedbackSummary.votesRecorded} {tr("votes")}
          </span>
          <button type="button" className="tool" onClick={() => setFeedbackSummary(null)} aria-label={tr("Dismiss feedback summary")} style={{ fontSize: 10, padding: "1px 5px" }}>
            ×
          </button>
        </div>
      )}
      {materialsOpen && !presenting && !deckActive && (
        <aside
          data-moodboard-materials-drawer
          aria-label={tr("Material Library")}
          style={{
            width: 260,
            flex: "0 0 auto",
            borderLeft: "1px solid var(--border)",
            background: "var(--bg-panel)",
            overflowY: "auto",
            padding: 10,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            fontSize: 11,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontWeight: 600 }}>
            <span>{tr("Material Library")} ({libraryEntries.length})</span>
            <button type="button" className="tool" onClick={() => setMaterialsOpen(false)}>
              ×
            </button>
          </div>
          <input
            type="search"
            placeholder={tr("Search materials…")}
            value={materialSearch}
            onChange={(e) => setMaterialSearch(e.target.value)}
            style={{ padding: "3px 6px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
          />
          <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: 8, borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg-elev)" }}>
            <input
              type="text"
              placeholder={tr("Material name")}
              value={newMatName}
              onChange={(e) => setNewMatName(e.target.value)}
              style={{ padding: "3px 6px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
            />
            <div style={{ display: "flex", gap: 4 }}>
              <input type="color" value={newMatHex} onChange={(e) => setNewMatHex(e.target.value)} style={{ width: 26, height: 24, border: "none", padding: 0, background: "transparent" }} />
              <input
                type="text"
                placeholder={tr("Spec key")}
                value={newMatSpecKey}
                onChange={(e) => setNewMatSpecKey(e.target.value)}
                style={{ width: 64, padding: "3px 5px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
              />
              <input
                type="text"
                placeholder={tr("Finish spec")}
                value={newMatSpec}
                onChange={(e) => setNewMatSpec(e.target.value)}
                style={{ flex: 1, minWidth: 0, padding: "3px 5px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
              />
            </div>
            <div style={{ display: "flex", gap: 4 }}>
              <input
                type="text"
                data-material-supplier
                placeholder={tr("Supplier")}
                value={newMatSupplier}
                onChange={(e) => setNewMatSupplier(e.target.value)}
                style={{ flex: 1, minWidth: 0, padding: "3px 5px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
              />
              <input
                type="number"
                data-material-cost
                min={0}
                step="0.01"
                placeholder={tr("Cost")}
                value={newMatCost}
                onChange={(e) => setNewMatCost(e.target.value)}
                style={{ width: 58, padding: "3px 5px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
              />
              <input
                type="number"
                data-material-lead
                min={0}
                max={260}
                step="1"
                placeholder={tr("Lead (wks)")}
                value={newMatLead}
                onChange={(e) => setNewMatLead(e.target.value)}
                style={{ flex: "0 0 82px", minWidth: 0, padding: "3px 5px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
              />
            </div>
            <button
              type="button"
              className="tool"
              disabled={!newMatName.trim()}
              onClick={() => {
                const parsedCost = newMatCost.trim() ? Number(newMatCost) : undefined;
                const parsedLead = newMatLead.trim() ? Number(newMatLead) : undefined;
                void conductor.dispatch("materialLibrary.save", {
                  name: newMatName.trim(),
                  hex: newMatHex,
                  specKey: newMatSpecKey.trim(),
                  spec: newMatSpec.trim(),
                  ...(newMatSupplier.trim() ? { supplier: newMatSupplier.trim() } : {}),
                  ...(parsedCost !== undefined && Number.isFinite(parsedCost) && parsedCost >= 0 ? { unitCost: parsedCost } : {}),
                  ...(parsedLead !== undefined && Number.isFinite(parsedLead) && parsedLead >= 0 ? { leadTimeWeeks: parsedLead } : {}),
                });
                setNewMatName("");
                setNewMatSpecKey("");
                setNewMatSpec("");
                setNewMatSupplier("");
                setNewMatCost("");
                setNewMatLead("");
              }}
            >
              {tr("+ Save Material")}
            </button>
          </div>
          <button
            type="button"
            className="tool"
            data-material-flag-long-lead
            onClick={() => {
              void (async () => {
                const res = await conductor.dispatch("moodboard.flagLongLeadOnSchedule", { thresholdWeeks: 6 });
                if (!res.ok) {
                  useNoticeStore.getState().show(res.error ?? "Failed to flag long-lead materials.", { tone: "refusal", undoAfter: null });
                  return;
                }
                const payload = res.result as {
                  error?: string;
                  created?: number;
                  updated?: number;
                  thresholdWeeks?: number;
                  targetSheet?: string;
                };
                if (payload.error) {
                  useNoticeStore.getState().show(payload.error, { tone: "refusal", undoAfter: null });
                  return;
                }
                const created = payload.created ?? 0;
                const updated = payload.updated ?? 0;
                const total = created + updated;
                if (total === 0) {
                  useNoticeStore.getState().show(`No swatches exceed ${payload.thresholdWeeks ?? 6} weeks lead time.`);
                } else {
                  useNoticeStore
                    .getState()
                    .show(`Flagged ${total} long-lead material(s) on ${payload.targetSheet ?? "Schedule"} (${created} added, ${updated} updated).`);
                }
              })();
            }}
            style={{ fontSize: 11 }}
          >
            {tr("Flag Long-Lead")}
          </button>
          {(() => {
            let priced = 0;
            let totalCost = 0;
            let maxLead = 0;
            let longLead = 0;
            const suppliers = new Set<string>();
            for (const sw of layout.swatches) {
              if (typeof sw.unitCost === "number" && Number.isFinite(sw.unitCost)) {
                priced += 1;
                totalCost += sw.unitCost;
              }
              if (typeof sw.leadTimeWeeks === "number" && Number.isFinite(sw.leadTimeWeeks)) {
                if (sw.leadTimeWeeks > maxLead) maxLead = sw.leadTimeWeeks;
                if (sw.leadTimeWeeks >= 8) longLead += 1;
              }
              if (sw.supplier?.trim()) suppliers.add(sw.supplier.trim().toLowerCase());
            }
            if (priced === 0 && maxLead === 0 && suppliers.size === 0) return null;
            return (
              <div
                data-material-budget-strip
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 4,
                  padding: 6,
                  borderRadius: 6,
                  border: "1px solid var(--border)",
                  background: "var(--bg-elev)",
                  fontSize: 10,
                }}
              >
                <div>
                  <span style={{ color: "var(--text-dim)" }}>{tr("Subtotal")}: </span>
                  <strong>${totalCost.toFixed(0)}</strong>
                </div>
                <div>
                  <span style={{ color: "var(--text-dim)" }}>{tr("Max Lead")}: </span>
                  <strong style={maxLead >= 8 ? { color: "#b45309" } : undefined}>{maxLead}w</strong>
                </div>
                <div>
                  <span style={{ color: "var(--text-dim)" }}>{tr("Suppliers")}: </span>
                  <strong>{suppliers.size}</strong>
                </div>
                <div>
                  <span style={{ color: "var(--text-dim)" }}>{tr("Long-Lead")}: </span>
                  <strong style={longLead > 0 ? { color: "#b45309" } : undefined}>{longLead}</strong>
                </div>
              </div>
            );
          })()}
          <div style={{ display: "flex", gap: 4 }}>
            <button
              type="button"
              className="tool"
              style={{ flex: 1 }}
              disabled={libraryEntries.length === 0}
              onClick={() => {
                const json = serializeMaterialLibrary(libraryEntries);
                const bytes = new TextEncoder().encode(json);
                let bin = "";
                for (const b of bytes) bin += String.fromCharCode(b);
                void saveAttachedFile("material-library.json", `data:application/json;base64,${btoa(bin)}`, "application/json");
              }}
            >
              {tr("Export JSON")}
            </button>
            <button type="button" className="tool" style={{ flex: 1 }} onClick={() => materialImportRef.current?.click()}>
              {tr("Import JSON")}
            </button>
            <input
              ref={materialImportRef}
              type="file"
              accept=".json,.amspec,application/json"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                void f.text().then(async (txt) => {
                  const parsed = parseMaterialLibraryImport(txt);
                  if (parsed.ok) {
                    const added = useMaterialLibraryStore.getState().importEntries(parsed.entries);
                    useNoticeStore.getState().show(`Imported ${added} material(s).`);
                    return;
                  }
                  const r = await conductor.dispatch("interop.importAmspec", {
                    json: txt,
                    seedMaterials: true,
                    seedDocuments: false,
                  });
                  const res = (r.ok ? r.result : { error: r.error }) as { error?: string; materialsAdded?: number };
                  if (!res.error) {
                    useNoticeStore.getState().show(`Imported ${res.materialsAdded ?? 0} material(s) from ${f.name}.`);
                    return;
                  }
                  useNoticeStore.getState().show(parsed.error, { tone: "refusal", undoAfter: null });
                });
              }}
            />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {libraryEntries
              .filter((m) => {
                const q = materialSearch.trim().toLowerCase();
                if (!q) return true;
                return `${m.name} ${m.specKey} ${m.spec} ${m.manufacturer}`.toLowerCase().includes(q);
              })
              .map((m) => (
                <div
                  key={m.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: 6,
                    border: "1px solid var(--border)",
                    borderRadius: 6,
                    background: "var(--bg-app)",
                  }}
                >
                  <span style={{ width: 24, height: 24, borderRadius: 5, background: m.hex, border: "1px solid rgba(0,0,0,0.16)", flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {m.specKey ? `[${m.specKey}] ` : ""}
                      {m.name}
                    </div>
                    <div style={{ fontSize: 10, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {m.spec || m.hex.toUpperCase()}
                    </div>
                    {(m.supplier || m.unitCost !== undefined || m.leadTimeWeeks !== undefined) && (
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", fontSize: 9, color: "var(--text-dim)", marginTop: 1 }}>
                        {m.unitCost !== undefined && <span>${m.unitCost.toFixed(0)}{m.unit ? `/${m.unit}` : ""}</span>}
                        {m.leadTimeWeeks !== undefined && (
                          <span style={{ color: m.leadTimeWeeks >= 8 ? "#b45309" : undefined, fontWeight: m.leadTimeWeeks >= 8 ? 600 : undefined }}>
                            {m.leadTimeWeeks}w
                          </span>
                        )}
                        {m.supplier && <span>{m.supplier}</span>}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="tool"
                    onClick={() => {
                      let dropX = 96;
                      let dropY = 96;
                      if (layout.swatches.length > 0) {
                        const lastSw = layout.swatches[layout.swatches.length - 1]!;
                        const maxBottom = Math.max(
                          ...layout.swatches.map((s) => s.y + (s.layout === "tall" ? 196 : 92)),
                        );
                        dropX = lastSw.x;
                        dropY = maxBottom + 18;
                      } else {
                        const boxes = Object.values(layout.cards);
                        if (boxes.length > 0) {
                          const maxRight = Math.max(...boxes.map((b) => b.x + b.w));
                          dropX = maxRight + 36;
                          dropY = 96;
                        }
                      }
                      void conductor.dispatch("materialLibrary.dropToBoard", {
                        id: m.id,
                        x: Math.round(dropX),
                        y: Math.round(dropY),
                      });
                    }}
                    style={{ fontSize: 10, padding: "1px 5px" }}
                  >
                    {tr("Drop")}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    onClick={() => void conductor.dispatch("materialLibrary.delete", { id: m.id })}
                    style={{ fontSize: 10, padding: "1px 4px" }}
                  >
                    ×
                  </button>
                </div>
              ))}
          </div>
        </aside>
      )}
      {revisionsOpen && !presenting && !deckActive && (
        <aside
          data-moodboard-revisions-panel
          aria-label={tr("Revisions")}
          style={{
            width: 260,
            flex: "0 0 auto",
            borderLeft: "1px solid var(--border)",
            background: "var(--bg-panel)",
            overflowY: "auto",
            padding: 10,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            fontSize: 11,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontWeight: 600 }}>
            <span>{tr("Board Revisions")} ({layout.revisions?.length ?? 0})</span>
            <button type="button" className="tool" onClick={() => setRevisionsOpen(false)}>
              ×
            </button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: 8, borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg-elev)" }}>
            <input
              type="text"
              placeholder={tr("Revision name (e.g. 30% SD)")}
              value={revNameDraft}
              onChange={(e) => setRevNameDraft(e.target.value)}
              style={{ padding: "3px 6px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
            />
            <input
              type="text"
              placeholder={tr("Optional note")}
              value={revNoteDraft}
              onChange={(e) => setRevNoteDraft(e.target.value)}
              style={{ padding: "3px 6px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
            />
            <button
              type="button"
              className="tool"
              disabled={!revNameDraft.trim()}
              onClick={() => {
                void conductor.dispatch("moodboard.saveRevision", {
                  name: revNameDraft.trim(),
                  note: revNoteDraft.trim() || undefined,
                });
                setRevNameDraft("");
                setRevNoteDraft("");
              }}
            >
              {tr("Save Revision")}
            </button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {(layout.revisions ?? []).map((rev) => (
              <div
                key={rev.id}
                style={{
                  padding: 7,
                  borderRadius: 6,
                  border: "1px solid var(--border)",
                  background: "var(--bg-app)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 4 }}>
                  <strong>{rev.name}</strong>
                  <span style={{ fontSize: 9.5, color: "var(--text-dim)" }}>{rev.createdAt.slice(0, 10)}</span>
                </div>
                {rev.note && <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{rev.note}</div>}
                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    type="button"
                    className="tool"
                    style={{ fontSize: 10, padding: "1px 6px" }}
                    onClick={() => {
                      const liveTarget = compareTargets.find((t) => t.kind === "frame") ?? compareTargets.find((t) => t.kind === "card");
                      setCompareLeftKey(`revision:${rev.id}`);
                      if (liveTarget) setCompareRightKey(liveTarget.key);
                      setCompareOpen(true);
                    }}
                  >
                    {tr("Compare")}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    style={{ fontSize: 10, padding: "1px 6px" }}
                    onClick={() => void conductor.dispatch("moodboard.restoreRevision", { revisionId: rev.id })}
                  >
                    {tr("Restore")}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    style={{ fontSize: 10, padding: "1px 5px", marginLeft: "auto" }}
                    onClick={() => void conductor.dispatch("moodboard.deleteRevision", { revisionId: rev.id })}
                  >
                    ×
                  </button>
                </div>
              </div>
            ))}
          </div>
        </aside>
      )}
      {layersOpen && !presenting && !deckActive && (
        <aside
          data-moodboard-layers-drawer
          aria-label={tr("Layers")}
          style={{
            width: 240,
            flex: "0 0 auto",
            borderLeft: "1px solid var(--border)",
            background: "var(--bg-panel)",
            overflowY: "auto",
            padding: 8,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            fontSize: 11,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontWeight: 600, color: "var(--text)" }}>
            <span>{tr("Layers")}</span>
            <button type="button" className="tool" onClick={() => setLayersOpen(false)}>
              ×
            </button>
          </div>
          {layout.frames.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 3 }}>
              <div style={{ fontSize: 10, color: "var(--text-dim)", textTransform: "uppercase" }}>{tr("Sections")}</div>
              {layout.frames.map((fr) => (
                <div key={fr.id} style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0, padding: "2px 4px", border: "1px solid var(--border)", borderRadius: 4 }}>
                  <button
                    type="button"
                    className="tool"
                    style={{ flex: 1, minWidth: 0, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    onClick={() => viewportRef.current?.scrollTo({ left: Math.max(0, fr.x - 24), top: Math.max(0, fr.y - 24), behavior: "smooth" })}
                  >
                    {fr.title}
                  </button>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 3 }}>
            <div style={{ fontSize: 10, color: "var(--text-dim)", textTransform: "uppercase" }}>{tr("Shapes & Labels")}</div>
            {(layout.shapes ?? []).length === 0 ? (
              <div style={{ color: "var(--text-dim)", fontSize: 10 }}>{tr("None")}</div>
            ) : (
              (layout.shapes ?? []).map((sh) => (
                <div
                  key={sh.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    minWidth: 0,
                    padding: "2px 4px",
                    border: selectedShapeId === sh.id ? "1px solid var(--accent)" : "1px solid var(--border)",
                    borderRadius: 4,
                  }}
                >
                  <button
                    type="button"
                    className="tool"
                    style={{ flex: 1, minWidth: 0, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    onClick={() => {
                      setSelectedShapeId(sh.id);
                      viewportRef.current?.scrollTo({ left: Math.max(0, sh.x - 24), top: Math.max(0, sh.y - 24), behavior: "smooth" });
                    }}
                  >
                    {sh.text || sh.kind}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    style={{ flexShrink: 0, padding: "1px 4px" }}
                    title={sh.locked ? tr("Unlock") : tr("Lock")}
                    onClick={() => void conductor.dispatch("moodboard.updateShape", { shapeId: sh.id, locked: !sh.locked })}
                  >
                    {sh.locked ? "🔒" : "🔓"}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    style={{ flexShrink: 0, padding: "1px 4px" }}
                    title={sh.hidden ? tr("Show") : tr("Hide")}
                    onClick={() => void conductor.dispatch("moodboard.updateShape", { shapeId: sh.id, hidden: !sh.hidden })}
                  >
                    {sh.hidden ? "🚫" : "👁"}
                  </button>
                </div>
              ))
            )}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 3 }}>
            <div style={{ fontSize: 10, color: "var(--text-dim)", textTransform: "uppercase" }}>{tr("Cards")}</div>
            {cardPlacements.map(({ row, box }) => {
              const id = String(row.id);
              const title = (titleCol ? String(row.cells[titleCol.id] ?? "").trim() : "") || tr("Untitled Card");
              return (
                <div key={id} style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0, padding: "2px 4px", border: "1px solid var(--border)", borderRadius: 4 }}>
                  <button
                    type="button"
                    className="tool"
                    style={{ flex: 1, minWidth: 0, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    onClick={() => {
                      select(row.id, titleCol?.id ?? null);
                      viewportRef.current?.scrollTo({ left: Math.max(0, box.x - 24), top: Math.max(0, box.y - 24), behavior: "smooth" });
                    }}
                  >
                    {title}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    style={{ flexShrink: 0, padding: "1px 4px" }}
                    title={box.pinned ? tr("Unlock") : tr("Lock")}
                    onClick={() => void conductor.dispatch("moodboard.placeCard", { rowId: id, pinned: !box.pinned })}
                  >
                    {box.pinned ? "🔒" : "🔓"}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    style={{ flexShrink: 0, padding: "1px 4px" }}
                    title={box.hidden ? tr("Show") : tr("Hide")}
                    onClick={() => void conductor.dispatch("moodboard.placeCard", { rowId: id, hidden: !box.hidden })}
                  >
                    {box.hidden ? "🚫" : "👁"}
                  </button>
                </div>
              );
            })}
          </div>
          {(layout.pins?.length ?? 0) > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 3 }}>
              <div style={{ fontSize: 10, color: "var(--text-dim)", textTransform: "uppercase" }}>{tr("Callout Pins")}</div>
              {(layout.pins ?? []).map((pin) => (
                <div
                  key={pin.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    minWidth: 0,
                    padding: "2px 4px",
                    border: selectedPinId === pin.id ? "1px solid var(--accent)" : "1px solid var(--border)",
                    borderRadius: 4,
                  }}
                >
                  <button
                    type="button"
                    className="tool"
                    style={{ flex: 1, minWidth: 0, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    onClick={() => {
                      setSelectedPinId(pin.id);
                      viewportRef.current?.scrollTo({ left: Math.max(0, pin.x - 40), top: Math.max(0, pin.y - 40), behavior: "smooth" });
                    }}
                  >
                    {pin.code}{pin.label ? ` · ${pin.label}` : ""}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    style={{ flexShrink: 0, padding: "1px 4px" }}
                    title={tr("Remove pin")}
                    onClick={() => void conductor.dispatch("moodboard.removePin", { pinId: pin.id })}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </aside>
      )}
      </div>

      {ctxMenu && <ContextMenu x={ctxMenu.x} y={ctxMenu.y} items={menuItems} onClose={() => setCtxMenu(null)} />}
      {previewMedia && (() => {
        const idx = previewMedia.rowId ? galleryItems.findIndex((g) => g.rowId === previewMedia.rowId) : -1;
        return (
          <ImageLightbox
            title={previewMedia.title}
            src={previewMedia.src}
            items={idx >= 0 ? galleryItems : undefined}
            index={idx >= 0 ? idx : undefined}
            onNavigate={(nextIdx) => {
              const next = galleryItems[nextIdx];
              if (next) setPreviewMedia({ rowId: next.rowId, title: next.title, src: next.src });
            }}
            labels={{ close: tr("Close"), previous: tr("Previous"), next: tr("Next") }}
            onClose={() => setPreviewMedia(null)}
          />
        );
      })()}
      {pdfPicker && (
        <Dialog
          title={tr("Choose PDF page to pin")}
          confirmLabel={tr("Pin selected page")}
          onConfirm={() => {
            const p = pdfPicker;
            setPdfPicker(null);
            void pinSingleEntry(
              { name: p.name, mime: p.mime, bytes: p.bytes, dataUrl: p.dataUrl },
              p.dropX,
              p.dropY,
              p.targetRowId,
              p.selectedPage,
            );
          }}
          onCancel={() => setPdfPicker(null)}
        >
          <p style={{ margin: "0 0 10px", fontSize: 12, color: "var(--text-dim)" }}>
            <strong>{pdfPicker.name}</strong> has {pdfPicker.pages} pages. Choose one page or pin multiple pages as cards.
          </p>
          <DialogField label={tr("Page number")} hint={`1–${pdfPicker.pages}`}>
            <input
              type="number"
              min={1}
              max={pdfPicker.pages}
              value={pdfPicker.selectedPage}
              onChange={(e) =>
                setPdfPicker((prev) =>
                  prev
                    ? {
                        ...prev,
                        selectedPage: Math.max(1, Math.min(prev.pages, Math.round(Number(e.target.value) || 1))),
                      }
                    : null,
                )
              }
            />
          </DialogField>
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="tool"
              onClick={() => {
                const p = pdfPicker;
                setPdfPicker(null);
                const count = Math.min(p.pages, 10);
                void (async () => {
                  for (let page = 1; page <= count; page++) {
                    await pinSingleEntry(
                      { name: `${p.name} (p.${page})`, mime: p.mime, bytes: p.bytes, dataUrl: p.dataUrl },
                      p.dropX + ((page - 1) % 4) * 268,
                      p.dropY + Math.floor((page - 1) / 4) * 244,
                      page === 1 ? p.targetRowId : undefined,
                      page,
                    );
                  }
                })();
              }}
            >
              {tr("Pin first")} {Math.min(pdfPicker.pages, 10)} {tr("pages as cards")}
            </button>
          </div>
        </Dialog>
      )}
      {headerDialogOpen && (
        <Dialog
          title={tr("Studio export cover header")}
          confirmLabel={tr("Save header")}
          onConfirm={() => {
            setHeaderDialogOpen(false);
            void conductor.dispatch("moodboard.setExportHeader", {
              clientName: headerClientDraft,
              subtitle: headerSubtitleDraft,
              logoDataUrl: headerLogoDraft || null,
            });
          }}
          onCancel={() => setHeaderDialogOpen(false)}
        >
          <p style={{ margin: "0 0 10px", fontSize: 12, color: "var(--text-dim)" }}>
            {tr("Optional project & client branding shown across exported Design Board PDF, SVG, and PPTX sheets.")}
          </p>
          <DialogField label={tr("Client or studio name")}>
            <input
              type="text"
              data-moodboard-header-client
              value={headerClientDraft}
              onChange={(e) => setHeaderClientDraft(e.target.value)}
              placeholder={tr("e.g. Canal Branch Library · 60% DD")}
            />
          </DialogField>
          <DialogField label={tr("Issue subtitle / revision note")}>
            <input
              type="text"
              data-moodboard-header-subtitle
              value={headerSubtitleDraft}
              onChange={(e) => setHeaderSubtitleDraft(e.target.value)}
              placeholder={tr("e.g. 60% Design Development Presentation")}
            />
          </DialogField>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }}>
            <input
              ref={headerLogoInputRef}
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === "string") setHeaderLogoDraft(reader.result);
                };
                reader.readAsDataURL(f);
              }}
            />
            <button type="button" className="tool" onClick={() => headerLogoInputRef.current?.click()}>
              {tr("Upload logo…")}
            </button>
            {headerLogoDraft && (
              <>
                <img src={headerLogoDraft} alt="Logo" style={{ height: 26, borderRadius: 4, border: "1px solid var(--border)" }} />
                <button type="button" className="tool" onClick={() => setHeaderLogoDraft("")}>
                  {tr("Clear")}
                </button>
              </>
            )}
          </div>
        </Dialog>
      )}

      {compareOpen && (() => {
        const leftTarget = compareTargets.find((t) => t.key === compareLeftKey) ?? compareTargets[0] ?? null;
        const rightTarget = compareTargets.find((t) => t.key === compareRightKey) ?? compareTargets[1] ?? compareTargets[0] ?? null;
        const renderPane = (side: "left" | "right", label: string, target: typeof leftTarget) => {
          if (!target) return null;
          return (
            <div
              data-compare-pane={side}
              style={{
                flex: 1,
                minWidth: 0,
                display: "flex",
                flexDirection: "column",
                background: "var(--bg-panel)",
                border: "1px solid var(--border)",
                borderRadius: 10,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  padding: "10px 14px",
                  borderBottom: "1px solid var(--border)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  background: "var(--bg-elev)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: "50%",
                      background: target.color || "var(--accent)",
                      flexShrink: 0,
                    }}
                  />
                  <strong style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {label}: {target.title}
                  </strong>
                  <span style={{ fontSize: 11, color: "var(--text-dim)", flexShrink: 0 }}>
                    ({target.rowIds.length})
                  </span>
                </div>
                {target.rowIds.length > 0 && (
                  <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                    {(["approved", "revise", "hold"] as const).map((stamp) => {
                      const stampColors =
                        stamp === "approved"
                          ? { bg: "#dcfce7", fg: "#14532d", border: "#86efac" }
                          : stamp === "revise"
                            ? { bg: "#fef3c7", fg: "#78350f", border: "#fcd34d" }
                            : { bg: "#e2e8f0", fg: "#1e293b", border: "#cbd5e1" };
                      const stampText =
                        stamp === "approved" ? tr("Approved") : stamp === "revise" ? tr("Revise") : tr("Hold");
                      return (
                        <button
                          key={stamp}
                          type="button"
                          className="tool"
                          data-compare-stamp={`${side}:${stamp}`}
                          onClick={() => {
                            void conductor.dispatch("moodboard.batchStyleCards", {
                              rowIds: [...target.rowIds],
                              approval: stamp,
                            });
                          }}
                          style={{
                            fontSize: 10,
                            padding: "2px 7px",
                            background: stampColors.bg,
                            borderColor: stampColors.border,
                            color: stampColors.fg,
                            fontWeight: 600,
                          }}
                        >
                          {stampText}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <div style={{ flex: 1, overflow: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 14 }}>
                {target.rowIds.length > 0 ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: target.rowIds.length === 1 ? "1fr" : "repeat(auto-fill, minmax(190px, 1fr))",
                      gap: 12,
                    }}
                  >
                    {target.rowIds.map((rid) => {
                      const row = sheet.rows.find((r) => String(r.id) === rid);
                      const box = target.cardsOverride?.[rid] ?? layout.cards[rid];
                      if (!row || !box) return null;
                      const m = mediaByRow.get(rid)?.[0];
                      const imgAtt = !m
                        ? (attachmentsByRow.get(rid) ?? []).find((a) => isPreviewableImageName(a.name, a.mime) && (a.dataUrl || a.blobRef?.url))
                        : undefined;
                      const coverSrc = m?.src ?? imgAtt?.dataUrl ?? imgAtt?.blobRef?.url ?? null;
                      const title = (titleCol ? String(row.cells[titleCol.id] ?? "").trim() : "") || tr("Untitled Card");
                      return (
                        <div
                          key={rid}
                          style={{
                            background: box.bgColor || "var(--bg-app)",
                            border: "1px solid var(--border)",
                            borderRadius: 8,
                            overflow: "hidden",
                            display: "flex",
                            flexDirection: "column",
                          }}
                        >
                          {coverSrc && (
                            <div style={{ background: "var(--bg-elev)", height: target.rowIds.length === 1 ? 300 : 140, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                              <img
                                src={coverSrc}
                                alt={title}
                                style={{ width: "100%", height: "100%", objectFit: "contain" }}
                              />
                            </div>
                          )}
                          <div style={{ padding: "8px 10px", display: "flex", flexDirection: "column", gap: 4 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              {box.specKey && (
                                <span style={{ fontSize: 10, fontWeight: 700, padding: "1px 5px", borderRadius: 4, background: "var(--accent)", color: "var(--accent-fg)" }}>
                                  {box.specKey}
                                </span>
                              )}
                              <span style={{ fontSize: 12, fontWeight: 600 }}>{title}</span>
                              {box.approval && (
                                <span style={{ marginLeft: "auto", fontSize: 10, fontWeight: 600, color: box.approval === "approved" ? "#15803d" : box.approval === "revise" ? "#b45309" : "#475569" }}>
                                  {box.approval === "approved" ? tr("Approved") : box.approval === "revise" ? tr("Revise") : tr("Hold")}
                                </span>
                              )}
                            </div>
                            {box.caption && (
                              <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{box.caption}</div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{tr("No cards in this option.")}</div>
                )}
                {target.swatches.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {target.swatches.map((sw) => (
                      <div
                        key={sw.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "5px 9px",
                          border: "1px solid var(--border)",
                          borderRadius: 6,
                          background: "var(--bg-elev)",
                        }}
                      >
                        <span style={{ width: 18, height: 18, borderRadius: 4, background: sw.hex, border: "1px solid rgba(0,0,0,0.15)", flexShrink: 0 }} />
                        <div style={{ fontSize: 11, lineHeight: 1.25 }}>
                          <div style={{ fontWeight: 600 }}>
                            {sw.specKey ? `[${sw.specKey}] ` : ""}
                            {sw.label}
                          </div>
                          {sw.spec && <div style={{ color: "var(--text-dim)", fontSize: 10 }}>{sw.spec}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {target.pins.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {target.pins.map((p) => (
                      <span
                        key={p.id}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          fontSize: 10,
                          padding: "2px 7px",
                          borderRadius: 999,
                          background: "var(--bg-elev)",
                          border: "1px solid var(--border)",
                        }}
                      >
                        <strong style={{ color: p.color }}>{p.code}</strong>
                        <span>{p.label}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        };
        return (
          <div
            data-moodboard-compare-modal
            role="dialog"
            aria-label={tr("Compare Options")}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 100,
              background: "rgba(15, 23, 42, 0.72)",
              backdropFilter: "blur(6px)",
              display: "flex",
              flexDirection: "column",
              padding: 20,
              gap: 12,
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setCompareOpen(false);
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                background: "var(--bg-panel)",
                border: "1px solid var(--border)",
                borderRadius: 10,
                padding: "8px 14px",
              }}
            >
              <strong style={{ fontSize: 13, marginRight: 6 }}>{tr("Pin-Up Compare")}</strong>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                <span style={{ color: "var(--text-dim)" }}>{tr("Option A")}</span>
                <select
                  data-compare-select="left"
                  value={leftTarget?.key ?? ""}
                  onChange={(e) => setCompareLeftKey(e.target.value)}
                  style={{ padding: "3px 8px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg-app)", color: "var(--text)", fontSize: 12 }}
                >
                  {compareTargets.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.kind === "frame" ? `▭ ${t.title}` : t.title}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="tool"
                data-compare-swap
                title={tr("Swap options")}
                onClick={() => {
                  const prevL = leftTarget?.key ?? "";
                  const prevR = rightTarget?.key ?? "";
                  setCompareLeftKey(prevR);
                  setCompareRightKey(prevL);
                }}
              >
                ⇄
              </button>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                <span style={{ color: "var(--text-dim)" }}>{tr("Option B")}</span>
                <select
                  data-compare-select="right"
                  value={rightTarget?.key ?? ""}
                  onChange={(e) => setCompareRightKey(e.target.value)}
                  style={{ padding: "3px 8px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg-app)", color: "var(--text)", fontSize: 12 }}
                >
                  {compareTargets.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.kind === "frame" ? `▭ ${t.title}` : t.title}
                    </option>
                  ))}
                </select>
              </label>
              {(() => {
                const tally = tallyCompareVotes(compareVotes);
                const votersA = Object.entries(compareVotes).filter(([, c]) => c === "A").map(([u]) => u).join(", ");
                const votersB = Object.entries(compareVotes).filter(([, c]) => c === "B").map(([u]) => u).join(", ");
                const castVote = (choice: "A" | "B") => {
                  const voterId = collabStatus === "live" ? `peer_${useCollabStore.getState().sheetId ?? "local"}` : "local";
                  castCompareVote(voterId, choice);
                  if (collabStatus === "live") {
                    const nextVotes = { ...usePresentationDeckStore.getState().compareVotes };
                    const deck = usePresentationDeckStore.getState();
                    useCollabStore.getState().broadcastPresentationState({
                      presenterId: voterId,
                      presenterName: "Presenter",
                      slideIndex: deck.slideIndex,
                      slideId: deck.slides[deck.slideIndex]?.id ?? "moodboard",
                      updatedAt: Date.now(),
                      active: deck.active,
                      votes: nextVotes,
                    });
                  }
                };
                const resetVotes = () => {
                  clearCompareVotes();
                  if (collabStatus === "live") {
                    const voterId = `peer_${useCollabStore.getState().sheetId ?? "local"}`;
                    const deck = usePresentationDeckStore.getState();
                    useCollabStore.getState().broadcastPresentationState({
                      presenterId: voterId,
                      presenterName: "Presenter",
                      slideIndex: deck.slideIndex,
                      slideId: deck.slides[deck.slideIndex]?.id ?? "moodboard",
                      updatedAt: Date.now(),
                      active: deck.active,
                      votes: {},
                    });
                  }
                };
                return (
                  <div data-compare-vote-bar style={{ display: "inline-flex", alignItems: "center", gap: 4, marginLeft: 8 }}>
                    <button
                      type="button"
                      className="tool"
                      data-compare-vote="A"
                      title={votersA ? `${tr("Option A")}: ${votersA}` : tr("Vote for Option A")}
                      onClick={() => castVote("A")}
                      style={{ fontSize: 11, padding: "2px 8px" }}
                    >
                      {tr("Vote A")} ({tally.optionA})
                    </button>
                    {presentationRoleRefused && (
                      <span
                        data-presentation-role-hint
                        title={tr("Live presentation sync refused (role) — author workspace permissions in Permissions panel.")}
                        style={{
                          fontSize: 10,
                          padding: "1px 6px",
                          borderRadius: 999,
                          background: "#fef3c7",
                          color: "#78350f",
                          border: "1px solid #f59e0b",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        {tr("Sync refused (role)")}
                        <button
                          type="button"
                          data-presentation-open-permissions
                          onClick={() => openPanel("permissions")}
                          style={{
                            border: "1px solid #d97706",
                            borderRadius: 4,
                            background: "transparent",
                            color: "#78350f",
                            cursor: "pointer",
                            padding: "0 4px",
                            fontSize: 10,
                            fontWeight: 600,
                          }}
                        >
                          {tr("Open Permissions")}
                        </button>
                        <button
                          type="button"
                          onClick={clearPresentationRoleRefused}
                          aria-label={tr("Dismiss")}
                          style={{ border: 0, background: "transparent", color: "#78350f", cursor: "pointer", padding: 0, fontSize: 11 }}
                        >
                          ×
                        </button>
                      </span>
                    )}
                    <button
                      type="button"
                      className="tool"
                      data-compare-vote="B"
                      title={votersB ? `${tr("Option B")}: ${votersB}` : tr("Vote for Option B")}
                      onClick={() => castVote("B")}
                      style={{ fontSize: 11, padding: "2px 8px" }}
                    >
                      {tr("Vote B")} ({tally.optionB})
                    </button>
                    {tally.total > 0 && (
                      <button
                        type="button"
                        className="tool"
                        data-compare-vote-reset
                        title={tr("Reset votes")}
                        onClick={resetVotes}
                        style={{ fontSize: 10, padding: "2px 6px" }}
                      >
                        {tr("Reset")}
                      </button>
                    )}
                  </div>
                );
              })()}
              <button
                type="button"
                className="tool"
                style={{ marginLeft: "auto" }}
                onClick={() => setCompareOpen(false)}
              >
                {tr("Close")}
              </button>
            </div>
            <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 14 }}>
              {renderPane("left", tr("Option A"), leftTarget)}
              {renderPane("right", tr("Option B"), rightTarget)}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
