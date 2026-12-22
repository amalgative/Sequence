import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ContextMenu, type ContextMenuItem } from "../../common/ContextMenu";
import { Dialog, DialogField } from "../../common/Dialog";
import { Select } from "../../common/Select";
import { conductor } from "../../conductor/actions";
import {
  alignNodePositions,
  ARROW_HEADS,
  defaultNetworkCanvas,
  distributeNodePositions,
  EDGE_LINE_STYLES,
  FLOW_EDGE_STYLES,
  NETWORK_MODES,
  NETWORK_ROUTINGS,
  NODE_SHAPES,
  snapPoint,
  type AlignEdge,
  type ArrowHead,
  type EdgeLineStyle,
  type FlowEdgeStyle,
  type NetworkMode,
  type NetworkRouting,
  type NodePosition,
  type NodeShape,
} from "../../model/networkCanvas";
import { findSystemColumn, RELATIONSHIP_TYPES, type RelationshipType } from "../../model";
import { commentCount } from "../../model/comment";
import { openPanel } from "../../model/viewSurfaces";
import { useCommentsStore } from "../../state/commentsStore";
import { useRowCommentsDialogStore } from "../../state/rowCommentsDialogStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useStudioModeStore } from "../../state/studioModeStore";
import { extractExecutiveMilestoneGates } from "../../engine/milestoneGates";
import { useSheetStore } from "../../store/sheetStore";
import { deleteSelectedRowsWithNotice } from "../deleteSelectedItem";
import { useT } from "../../i18n";
import { ganttEmphasis, MUTED_ALPHA } from "../gantt/emphasis";
import { edgeKey as ganttEdgeKey } from "../gantt/linkVisibility";
import {
  buildNetworkLayout,
  buildNetworkSvg,
  buildProjectNetworkLayout,
  edgeSvgPath,
  networkLayoutToPlottedPage,
  nextNetworkNodeId,
  NETWORK_SPACING_PRESETS,
  NODE_HEIGHT,
  NODE_WIDTH,
  type NetworkEdge,
  type NetworkLayoutStyle,
  type NetworkNode,
  type NetworkSpacing,
  type ProjectNetworkLayout,
} from "./networkLayout";
import { pagesToPdf } from "../../output/pdf";
import { pagesToPptx } from "../../output/pptx";
import {
  computeMinimapBounds,
  minimapClientToWorld,
  minimapDragDeltaToScroll,
  worldCenterToScroll,
  type MinimapBounds,
  type MinimapRect,
} from "../../model/minimapGeometry";
import { nextZoomFromWheel, shouldCanvasWheelZoom, wheelZoomDeltaPx } from "../zoomWheel";
import {
  RibbonIcon,
  onRibbonTabListKeyDown,
  readRibbonCollapsed,
  readRibbonTab,
  writeRibbonState,
  type RibbonIconName,
} from "../RibbonIcon";

type NetworkRibbonTab = "layout" | "filter" | "style" | "export";
const NETWORK_RIBBON_TABS: readonly NetworkRibbonTab[] = ["layout", "filter", "style", "export"];
const NETWORK_RIBBON_TAB_KEY = "amalgative.sequence.networkRibbonTab";
const NETWORK_RIBBON_COLLAPSED_KEY = "amalgative.sequence.networkRibbonCollapsed";

export type NetworkSaveFn = (
  kind: "svg" | "png" | "pdf" | "pptx",
  defaultName: string,
  data: Uint8Array | string | Blob,
  mime: string,
) => Promise<unknown> | void;

const ROUTING_LABELS: Record<NetworkRouting, string> = {
  curved: "Curved",
  orthogonal: "Elbow (90°)",
  straight: "Straight",
};

const ARROW_HEAD_LABELS: Record<ArrowHead, string> = {
  filled: "Filled arrow →",
  open: "Open arrow ➔",
  diamond: "Diamond ◆",
  circle: "Circle ●",
  both: "Bidirectional ↔",
  none: "Line only —",
};

const LINE_STYLE_LABELS: Record<EdgeLineStyle, string> = {
  solid: "Solid",
  dashed: "Dashed",
  dotted: "Dotted",
};

function CardShapeBackdrop({
  shape,
  w,
  h,
  stroke,
  strokeWidth,
  nodeColor,
}: {
  shape: NodeShape;
  w: number;
  h: number;
  stroke: string;
  strokeWidth: number;
  nodeColor?: string;
}) {
  if (shape === "rect" || shape === "rounded" || shape === "pill") return null;
  const halfH = h / 2;
  const halfW = w / 2;
  let pathD = "";
  if (shape === "diamond") {
    pathD = `M ${halfW} 1.5 L ${w - 1.5} ${halfH} L ${halfW} ${h - 1.5} L 1.5 ${halfH} Z`;
  } else if (shape === "hexagon") {
    pathD = `M 18 1.5 L ${w - 18} 1.5 L ${w - 1.5} ${halfH} L ${w - 18} ${h - 1.5} L 18 ${h - 1.5} L 1.5 ${halfH} Z`;
  } else if (shape === "parallelogram") {
    pathD = `M 18 1.5 L ${w - 1.5} 1.5 L ${w - 18} ${h - 1.5} L 1.5 ${h - 1.5} Z`;
  } else {
    const waveY = h - 8;
    pathD = `M 1.5 1.5 L ${w - 1.5} 1.5 L ${w - 1.5} ${waveY} Q ${w * 0.75} ${h - 17} ${halfW} ${waveY} Q ${w * 0.25} ${h + 1} 1.5 ${waveY} Z`;
  }
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden="true"
      style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
    >
      <path d={pathD} fill="var(--bg-panel)" stroke={stroke} strokeWidth={strokeWidth} strokeLinejoin="round" />
      {nodeColor && <path d={pathD} fill={nodeColor} fillOpacity={0.08} stroke="none" />}
    </svg>
  );
}

const FLOW_COLOR_SWATCHES = [
  { label: "Default", value: "" },
  { label: "Accent Green", value: "#16a34a" },
  { label: "Blue", value: "#2563eb" },
  { label: "Amber", value: "#d97706" },
  { label: "Red", value: "#dc2626" },
  { label: "Purple", value: "#7c3aed" },
] as const;

type DragMoveState = {
  anchorRowId: string;
  startClientX: number;
  startClientY: number;
  initial: Record<string, NodePosition>;
  preview: Record<string, NodePosition>;
  moved: boolean;
};

type MarqueeState = {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
};

type LinkDragState = {
  fromRowId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

const DEFAULT_CANVAS = defaultNetworkCanvas();

/**
 * Interactive PDM / PERT & Flow Network Canvas (`network-diagram`).
 *
 * Supports 4 connection modes (`schedule`, `flow`, `hierarchy`, `hybrid`), free
 * card drag-and-drop with 20px snap, multi-select alignment/distribution,
 * port-to-port link drawing, clickable connector editing, Delete/Backspace, and
 * clickable mini-map overview.
 */
export function NetworkView({ save }: { save?: NetworkSaveFn } = {}) {
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const switchSheet = useSheetStore((s) => s.switchSheet);
  const derived = useSheetStore((s) => s.derived);
  const selectedRowId = useSheetStore((s) => s.selection.rowId);
  const select = useSheetStore((s) => s.select);
  const viewTrace = useSheetStore((s) => s.view.trace);
  const setTrace = useSheetStore((s) => s.setTrace);

  const comments = useCommentsStore((s) => s.comments);
  const canvasCfg = sheet.networkLayout ?? DEFAULT_CANVAS;
  const mode = canvasCfg.mode;
  const routing = canvasCfg.routing;
  const snapToGrid = canvasCfg.snapToGrid;
  const defaultArrowHead = canvasCfg.defaultArrowHead ?? "filled";
  const defaultLineStyle = canvasCfg.defaultLineStyle ?? "solid";
  const defaultStrokeWidth = canvasCfg.defaultStrokeWidth ?? 2;

  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pendingWheelScrollRef = useRef<{ scrollLeft: number; scrollTop: number } | null>(null);
  const [showMinimap, setShowMinimapState] = useState<boolean>(() => {
    try {
      return localStorage.getItem("sequence.network.minimap") !== "0";
    } catch {
      return true;
    }
  });
  const setShowMinimap = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setShowMinimapState((prev) => {
      const val = typeof next === "function" ? next(prev) : next;
      try {
        localStorage.setItem("sequence.network.minimap", val ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return val;
    });
  }, []);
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
  const { t, tr } = useT();
  const [criticalOnly, setCriticalOnly] = useState(false);
  const [includeSummaries, setIncludeSummaries] = useState(false);
  const [layoutStyle, setLayoutStyle] = useState<NetworkLayoutStyle>("standard");
  const [spacing, setSpacing] = useState<NetworkSpacing>("balanced");
  const [collapsedPhases, setCollapsedPhases] = useState<Set<string>>(() => new Set());
  const [allSheets, setAllSheets] = useState(false);
  const [showStatusLanes, setShowStatusLanes] = useState(false);
  const [search, setSearch] = useState("");
  const [quickDurDraft, setQuickDurDraft] = useState("");
  const [quickPctDraft, setQuickPctDraft] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [dragMove, setDragMove] = useState<DragMoveState | null>(null);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);
  const [linkDrag, setLinkDrag] = useState<LinkDragState | null>(null);
  const [pendingConnectFrom, setPendingConnectFrom] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<
    | { kind: "node"; x: number; y: number; node: NetworkNode }
    | { kind: "canvas"; x: number; y: number; canvasPt: NodePosition }
    | null
  >(null);
  const [editModal, setEditModal] = useState<{
    rowId: string;
    name: string;
    status: string;
    duration: string;
    shape: NodeShape;
    color: string;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [clientView, setClientView] = useState(false);
  const studioMode = useStudioModeStore((s) => s.clientTimeline);
  const presentationMode = clientView || studioMode;
  const [networkTab, setNetworkTabState] = useState<NetworkRibbonTab>(() =>
    readRibbonTab(NETWORK_RIBBON_TAB_KEY, NETWORK_RIBBON_TABS, "layout"),
  );
  const [ribbonCollapsed, setRibbonCollapsedState] = useState<boolean>(() =>
    readRibbonCollapsed(NETWORK_RIBBON_COLLAPSED_KEY),
  );
  const setNetworkTab = (next: NetworkRibbonTab) => {
    setNetworkTabState(next);
    writeRibbonState(NETWORK_RIBBON_TAB_KEY, next);
  };
  const setRibbonCollapsed = (next: boolean | ((prev: boolean) => boolean)) => {
    setRibbonCollapsedState((prev) => {
      const val = typeof next === "function" ? next(prev) : next;
      writeRibbonState(NETWORK_RIBBON_COLLAPSED_KEY, val ? "1" : "0");
      return val;
    });
  };
  const [scrollViewport, setScrollViewport] = useState({ left: 0, top: 0, width: 640, height: 420 });
  const [schedDraft, setSchedDraft] = useState<{
    type: RelationshipType;
    lagDays: number;
    arrowHead: ArrowHead;
    lineStyle: EdgeLineStyle;
    strokeWidth: number;
    color: string;
    label: string;
    routing: "" | NetworkRouting;
  }>({
    type: "FS",
    lagDays: 0,
    arrowHead: "filled",
    lineStyle: "solid",
    strokeWidth: 2,
    color: "",
    label: "",
    routing: "",
  });
  const [flowDraft, setFlowDraft] = useState<{
    style: FlowEdgeStyle;
    arrowHead: ArrowHead;
    lineStyle: EdgeLineStyle;
    strokeWidth: number;
    routing: "" | NetworkRouting;
    label: string;
    color: string;
  }>({
    style: "solid",
    arrowHead: "filled",
    lineStyle: "solid",
    strokeWidth: 2,
    routing: "",
    label: "",
    color: "",
  });

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const mergedPositions = useMemo(
    () => (dragMove?.moved ? { ...canvasCfg.positions, ...dragMove.preview } : canvasCfg.positions),
    [canvasCfg.positions, dragMove],
  );

  const commentCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of sheet.rows) {
      const n = commentCount(comments, r.id);
      if (n > 0) map.set(String(r.id), n);
    }
    return map;
  }, [comments, sheet.rows]);

  const layout = useMemo(() => {
    const opts = {
      criticalOnly,
      includeSummaries: mode === "hierarchy" ? true : includeSummaries,
      search,
      mode,
      layoutStyle,
      spacing,
      routing,
      positions: mergedPositions,
      flowEdges: canvasCfg.flowEdges,
      nodeColors: canvasCfg.nodeColors,
      nodeShapes: canvasCfg.nodeShapes,
      defaultNodeShape: canvasCfg.defaultNodeShape,
      defaultArrowHead,
      defaultLineStyle,
      defaultStrokeWidth,
      scheduleEdgeStyles: canvasCfg.scheduleEdgeStyles,
      commentCountOf: (rowId: string) => commentCounts.get(rowId) ?? 0,
      collapsedPhases,
    };
    if (allSheets && sheets.length > 1) {
      return buildProjectNetworkLayout(sheets, String(sheet.id), derived, opts);
    }
    return buildNetworkLayout(sheet, derived, opts);
  }, [
    sheet,
    sheets,
    allSheets,
    derived,
    criticalOnly,
    includeSummaries,
    search,
    mode,
    layoutStyle,
    spacing,
    collapsedPhases,
    routing,
    mergedPositions,
    canvasCfg.flowEdges,
    canvasCfg.nodeColors,
    canvasCfg.nodeShapes,
    canvasCfg.defaultNodeShape,
    defaultArrowHead,
    defaultLineStyle,
    defaultStrokeWidth,
    canvasCfg.scheduleEdgeStyles,
    commentCounts,
  ]);

  const sheetBands = (layout as Partial<ProjectNetworkLayout>).sheetBands ?? [];
  const statusLaneCols = useMemo(() => {
    if (!showStatusLanes) return [];
    const byStatus = new Map<string, { minX: number; maxX: number }>();
    for (const n of layout.nodes) {
      const k = n.statusGroup || "Uncategorized";
      const cur = byStatus.get(k);
      if (!cur) byStatus.set(k, { minX: n.x, maxX: n.x + n.w });
      else byStatus.set(k, { minX: Math.min(cur.minX, n.x), maxX: Math.max(cur.maxX, n.x + n.w) });
    }
    return [...byStatus.entries()].map(([label, b]) => ({
      label,
      x: Math.max(8, b.minX - 12),
      width: Math.max(NODE_WIDTH + 24, b.maxX - b.minX + 24),
    }));
  }, [showStatusLanes, layout.nodes]);

  const selectedId = selectedRowId ? String(selectedRowId) : null;
  const activeSelection = useMemo(() => {
    const set = new Set(selectedIds);
    if (selectedId) set.add(selectedId);
    return set;
  }, [selectedIds, selectedId]);

  const traceEmphasis = useMemo(
    () => (derived && viewTrace ? ganttEmphasis({ result: derived, highlightCritical: false, trace: viewTrace }) : null),
    [derived, viewTrace],
  );

  const singleSelectedNode = useMemo(() => {
    if (allSheets || !selectedId || activeSelection.size > 1) return null;
    return layout.nodes.find((n) => n.rowId === selectedId && (!n.sheetId || n.sheetId === String(sheet.id))) ?? null;
  }, [allSheets, selectedId, activeSelection.size, layout.nodes, sheet.id]);

  useEffect(() => {
    if (!singleSelectedNode) {
      setQuickDurDraft("");
      setQuickPctDraft("");
      return;
    }
    setQuickDurDraft(String(singleSelectedNode.durationDays));
    setQuickPctDraft(String(singleSelectedNode.percentComplete));
  }, [singleSelectedNode?.rowId, singleSelectedNode?.durationDays, singleSelectedNode?.percentComplete]);

  const selectedEdge: NetworkEdge | null = useMemo(
    () => (selectedEdgeId ? layout.edges.find((e) => e.id === selectedEdgeId) ?? null : null),
    [layout.edges, selectedEdgeId],
  );

  useEffect(() => {
    if (!selectedEdge) return;
    if (selectedEdge.kind === "schedule") {
      const rel = RELATIONSHIP_TYPES.includes(selectedEdge.type as RelationshipType)
        ? (selectedEdge.type as RelationshipType)
        : "FS";
      setSchedDraft({
        type: rel,
        lagDays: selectedEdge.lagDays,
        arrowHead: selectedEdge.arrowHead ?? defaultArrowHead,
        lineStyle: selectedEdge.lineStyle ?? defaultLineStyle,
        strokeWidth: selectedEdge.strokeWidth ?? defaultStrokeWidth,
        color: selectedEdge.color ?? "",
        label: selectedEdge.label ?? "",
        routing: selectedEdge.routing ?? "",
      });
    } else if (selectedEdge.kind === "flow") {
      setFlowDraft({
        style: selectedEdge.style ?? "solid",
        arrowHead: selectedEdge.arrowHead ?? defaultArrowHead,
        lineStyle: selectedEdge.lineStyle ?? defaultLineStyle,
        strokeWidth: selectedEdge.strokeWidth ?? defaultStrokeWidth,
        routing: selectedEdge.routing ?? "",
        label: selectedEdge.label ?? "",
        color: selectedEdge.color ?? "",
      });
    }
  }, [selectedEdge?.id, defaultArrowHead, defaultLineStyle, defaultStrokeWidth]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const sync = () => {
      const left = el.scrollLeft;
      const top = el.scrollTop;
      const width = el.clientWidth || 640;
      const height = el.clientHeight || 420;
      setScrollViewport((prev) =>
        prev.left === left && prev.top === top && prev.width === width && prev.height === height
          ? prev
          : { left, top, width, height },
      );
    };
    sync();
    el.addEventListener("scroll", sync, { passive: true });
    return () => el.removeEventListener("scroll", sync);
  }, [layout.width, layout.height, zoom]);

  // Cursor-centered Ctrl/Cmd/Shift + wheel zoom on the Network canvas
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!shouldCanvasWheelZoom(e)) return;
      e.preventDefault();
      const prevZoom = zoomRef.current;
      const deltaPx = wheelZoomDeltaPx(e);
      if (deltaPx === 0) return;
      const nextZoom = nextZoomFromWheel(prevZoom, deltaPx, 0.35, 1.8, 0.0025);
      if (nextZoom === prevZoom) return;
      const rect = el.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const relY = e.clientY - rect.top;
      const worldX = (el.scrollLeft + relX) / prevZoom;
      const worldY = (el.scrollTop + relY) / prevZoom;
      pendingWheelScrollRef.current = {
        scrollLeft: Math.max(0, Math.round(worldX * nextZoom - relX)),
        scrollTop: Math.max(0, Math.round(worldY * nextZoom - relY)),
      };
      setZoom(nextZoom);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useLayoutEffect(() => {
    const pending = pendingWheelScrollRef.current;
    const el = scrollRef.current;
    if (!pending || !el) return;
    pendingWheelScrollRef.current = null;
    el.scrollLeft = pending.scrollLeft;
    el.scrollTop = pending.scrollTop;
  }, [zoom]);

  const fitToScreen = () => {
    const el = scrollRef.current;
    if (!el || layout.width <= 0 || layout.height <= 0) return;
    const w = Math.max(240, el.clientWidth);
    const h = Math.max(180, el.clientHeight);
    const ratio = Math.min((w - 24) / layout.width, (h - 24) / layout.height);
    setZoom(Math.max(0.35, Math.min(1.5, Math.round(ratio * 100) / 100)));
  };

  const milestoneGates = useMemo(
    () => extractExecutiveMilestoneGates(sheet, derived, 6),
    [sheet, derived],
  );

  const focusNode = (rowId: string) => {
    const node = layout.nodes.find((n) => n.rowId === rowId);
    select(rowId as never, null);
    setSelectedIds([rowId]);
    const el = scrollRef.current;
    if (!el || !node) return;
    const cx = (node.x + NODE_WIDTH / 2) * zoom;
    const cy = (node.y + NODE_HEIGHT / 2) * zoom;
    el.scrollTo({
      left: Math.max(0, cx - el.clientWidth / 2),
      top: Math.max(0, cy - el.clientHeight / 2),
      behavior: "smooth",
    });
  };

  const didInitialFitRef = useRef(false);
  useEffect(() => {
    if (didInitialFitRef.current || layout.nodes.length === 0) return;
    const el = scrollRef.current;
    if (!el || el.clientWidth < 120 || el.clientHeight < 100) return;
    didInitialFitRef.current = true;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const ratio = Math.min((w - 32) / Math.max(1, layout.width), (h - 32) / Math.max(1, layout.height));
    setZoom(Math.max(0.45, Math.min(1.2, Math.round(ratio * 100) / 100)));
  }, [layout.nodes.length, layout.width, layout.height]);

  const themeKind = (): "dark" | "light" => {
    const p = useSettingsStore.getState().settings.theme.preset;
    return p === "light" ? "light" : "dark";
  };

  const exportSvg = () => {
    const svg = buildNetworkSvg(layout, {
      theme: themeKind(),
      selectedRowId: selectedId,
      title: `${sheet.name || "Schedule"} — Network Diagram`,
      routing,
    });
    void save?.("svg", "network-diagram.svg", svg, "image/svg+xml;charset=utf-8");
  };

  const exportPng = () => {
    const svg = buildNetworkSvg(layout, {
      theme: themeKind(),
      selectedRowId: selectedId,
      title: `${sheet.name || "Schedule"} — Network Diagram`,
      routing,
    });
    const svgUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(layout.width * scale);
      canvas.height = Math.round(layout.height * scale);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((pngBlob) => {
          if (!pngBlob) return;
          void save?.("png", "network-diagram.png", pngBlob, "image/png");
        }, "image/png");
      }
      URL.revokeObjectURL(svgUrl);
    };
    img.onerror = () => URL.revokeObjectURL(svgUrl);
    img.src = svgUrl;
  };

  const exportPdf = (opts?: { size?: "11x17 landscape" | "ARCH D landscape"; titleBlock?: boolean }) => {
    const hdr = sheet.moodboard?.exportHeader;
    const page = networkLayoutToPlottedPage(layout, {
      theme: themeKind(),
      title: `${sheet.name || "Schedule"} — Network Diagram`,
      routing,
      ...(opts?.size ? { size: opts.size } : {}),
      ...(opts?.titleBlock ? { titleBlock: true } : {}),
      ...(hdr?.clientName ? { clientName: hdr.clientName } : {}),
      ...(hdr?.subtitle ? { subtitle: hdr.subtitle } : {}),
    });
    const bytes = pagesToPdf([page]);
    const suffix =
      opts?.size === "ARCH D landscape" ? "-arch-d" : opts?.size === "11x17 landscape" ? "-11x17" : "";
    void save?.("pdf", `network-diagram${suffix}.pdf`, bytes, "application/pdf");
  };

  const exportPptx = () => {
    const title = `${sheet.name || "Schedule"} — Network Diagram`;
    const page = networkLayoutToPlottedPage(layout, {
      theme: themeKind(),
      title,
      routing,
    });
    const bytes = pagesToPptx([page], { title });
    void save?.(
      "pptx",
      "network-diagram.pptx",
      bytes,
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    );
  };

  const toCanvasCoords = (clientX: number, clientY: number): NodePosition => {
    const el = scrollRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: (clientX - rect.left + el.scrollLeft) / zoom,
      y: (clientY - rect.top + el.scrollTop) / zoom,
    };
  };

  const deleteEdge = async (edge: NetworkEdge) => {
    if (edge.kind === "schedule") {
      await conductor.dispatch("row.unlink", { from: edge.fromRowId, to: edge.toRowId });
      setSelectedEdgeId(null);
    } else if (edge.kind === "flow" && edge.flowEdgeId) {
      await conductor.dispatch("network.removeFlowEdge", { edgeId: edge.flowEdgeId });
      setSelectedEdgeId(null);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
    if (e.key === "Escape") {
      if (pendingConnectFrom) {
        setPendingConnectFrom(null);
        return;
      }
      if (selectedEdgeId) {
        setSelectedEdgeId(null);
        return;
      }
      if (selectedIds.length > 0) {
        setSelectedIds([]);
        return;
      }
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (selectedEdge) {
        void deleteEdge(selectedEdge);
        return;
      }
      const idsToDelete = activeSelection.size > 0 ? [...activeSelection] : [];
      if (idsToDelete.length > 0) {
        void deleteSelectedRowsWithNotice(idsToDelete).then(() => setSelectedIds([]));
      }
      return;
    }
    const dirMap = {
      ArrowLeft: "left",
      ArrowRight: "right",
      ArrowUp: "up",
      ArrowDown: "down",
    } as const;
    if (e.key in dirMap) {
      e.preventDefault();
      const next = nextNetworkNodeId(layout, selectedId, dirMap[e.key as keyof typeof dirMap]);
      if (next) {
        select(next as never, null);
        setSelectedIds([next]);
        const btn = scrollRef.current?.querySelector(`[data-network-node="${CSS.escape(next)}"]`);
        if (btn && typeof (btn as HTMLElement).scrollIntoView === "function") {
          (btn as HTMLElement).scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      }
      return;
    }
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      setZoom((z) => Math.min(1.8, Math.round((z + 0.15) * 100) / 100));
    } else if (e.key === "-") {
      e.preventDefault();
      setZoom((z) => Math.max(0.35, Math.round((z - 0.15) * 100) / 100));
    } else if (e.key === "0") {
      e.preventDefault();
      setZoom(1);
    } else if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      fitToScreen();
    }
  };

  const applyAlign = (edge: AlignEdge) => {
    const chosen = layout.nodes.filter((n) => activeSelection.has(n.rowId));
    const positions = alignNodePositions(
      chosen.map((n) => ({ id: n.rowId, x: n.x, y: n.y, w: n.w, h: n.h })),
      edge,
    );
    if (Object.keys(positions).length) {
      void conductor.dispatch("network.moveNodes", { positions });
    }
  };

  const applyDistribute = (axis: "horizontal" | "vertical") => {
    const chosen = layout.nodes.filter((n) => activeSelection.has(n.rowId));
    const positions = distributeNodePositions(
      chosen.map((n) => ({ id: n.rowId, x: n.x, y: n.y, w: n.w, h: n.h })),
      axis,
    );
    if (Object.keys(positions).length) {
      void conductor.dispatch("network.moveNodes", { positions });
    }
  };

  const onCanvasPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragMove) {
      const dx = (e.clientX - dragMove.startClientX) / zoom;
      const dy = (e.clientY - dragMove.startClientY) / zoom;
      const moved = dragMove.moved || Math.hypot(dx, dy) > 4;
      const preview: Record<string, NodePosition> = {};
      for (const [id, init] of Object.entries(dragMove.initial)) {
        const snapped = snapPoint(init.x + dx, init.y + dy, snapToGrid);
        preview[id] = { x: Math.max(16, snapped.x), y: Math.max(16, snapped.y) };
      }
      setDragMove({ ...dragMove, moved, preview });
      return;
    }
    if (linkDrag) {
      const pt = toCanvasCoords(e.clientX, e.clientY);
      setLinkDrag({ ...linkDrag, x2: pt.x, y2: pt.y });
      return;
    }
    if (marquee) {
      const pt = toCanvasCoords(e.clientX, e.clientY);
      setMarquee({ ...marquee, currentX: pt.x, currentY: pt.y });
    }
  };

  const onCanvasPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (dragMove) {
      if (dragMove.moved) {
        void conductor.dispatch("network.moveNodes", { positions: dragMove.preview });
      }
      setDragMove(null);
      return;
    }
    if (linkDrag) {
      const hit = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>(
        "[data-network-node]",
      );
      const targetRowId = hit?.dataset.networkNode;
      if (targetRowId && targetRowId !== linkDrag.fromRowId) {
        if (mode === "schedule") {
          void conductor
            .dispatch("row.link", { from: linkDrag.fromRowId, to: targetRowId, type: "FS", lagDays: 0 })
            .then((r) => {
              const res = r.ok ? (r.result as { error?: string }) : { error: r.error };
              if (res?.error) setNotice(res.error);
              else setNotice(null);
            });
        } else {
          void conductor
            .dispatch("network.addFlowEdge", {
              fromRowId: linkDrag.fromRowId,
              toRowId: targetRowId,
              style: "solid",
              label: "",
            })
            .then(() => {
              if (mode === "hierarchy") {
                void conductor.dispatch("network.setMode", { mode: "hybrid" });
              }
              setNotice(null);
            });
        }
      }
      setLinkDrag(null);
      return;
    }
    if (marquee) {
      const minX = Math.min(marquee.startX, marquee.currentX);
      const maxX = Math.max(marquee.startX, marquee.currentX);
      const minY = Math.min(marquee.startY, marquee.currentY);
      const maxY = Math.max(marquee.startY, marquee.currentY);
      if (maxX - minX > 8 || maxY - minY > 8) {
        const hitIds = layout.nodes
          .filter((n) => n.x + n.w >= minX && n.x <= maxX && n.y + n.h >= minY && n.y <= maxY)
          .map((n) => n.rowId);
        setSelectedIds(hitIds);
        if (hitIds[0]) select(hitIds[0] as never, null);
      } else {
        setSelectedIds([]);
      }
      setMarquee(null);
    }
  };

  const nodeLabelOf = (rowId: string) => layout.nodes.find((n) => n.rowId === rowId)?.name ?? rowId;

  const primaryCol = sheet.columns[0];
  const statusCol = useMemo(
    () => sheet.columns.find((c) => c.type === "dropdown" || c.type === "contact" || c.type === "symbol") ?? null,
    [sheet.columns],
  );
  const durCol = useMemo(() => findSystemColumn(sheet.columns, "duration"), [sheet.columns]);

  const openEditCardModal = (rowId: string) => {
    const live = useSheetStore.getState().sheet;
    const liveLayout = useSheetStore.getState().sheet.networkLayout ?? DEFAULT_CANVAS;
    const row = live.rows.find((r) => String(r.id) === rowId);
    if (!row) return;
    const node = layout.nodes.find((n) => n.rowId === rowId);
    const livePrimaryCol = live.columns[0];
    const titleVal = livePrimaryCol ? String(row.cells[livePrimaryCol.id] ?? "") : (node?.name ?? "");
    const statusVal = statusCol ? String(row.cells[statusCol.id] ?? "") : "";
    const durVal = durCol ? String(row.cells[durCol.id] ?? "") : "";
    setEditModal({
      rowId,
      name: titleVal,
      status: statusVal,
      duration: durVal,
      shape: liveLayout.nodeShapes?.[rowId] ?? liveLayout.defaultNodeShape ?? node?.shape ?? "rect",
      color: liveLayout.nodeColors?.[rowId] ?? "",
    });
  };

  const connectCards = async (fromRowId: string, toRowId: string) => {
    if (fromRowId === toRowId) return;
    if (mode === "schedule") {
      const r = await conductor.dispatch("row.link", { from: fromRowId, to: toRowId, type: "FS", lagDays: 0 });
      const res = r.ok ? (r.result as { error?: string }) : { error: r.error };
      if (res?.error) setNotice(res.error);
      else setNotice(null);
      return;
    }
    await conductor.dispatch("network.addFlowEdge", {
      fromRowId,
      toRowId,
      style: defaultLineStyle === "dashed" ? "dashed" : "solid",
      arrowHead: defaultArrowHead,
      lineStyle: defaultLineStyle,
      strokeWidth: defaultStrokeWidth,
      label: "",
    });
    if (mode === "hierarchy") {
      await conductor.dispatch("network.setMode", { mode: "hybrid" });
    }
    setNotice(null);
  };

  const createCardAt = async (pt: NodePosition, kind: "card" | "decision" | "milestone") => {
    const snapped = snapPoint(pt.x - NODE_WIDTH / 2, pt.y - NODE_HEIGHT / 2, snapToGrid);
    const pos = { x: Math.max(16, snapped.x), y: Math.max(16, snapped.y) };
    const r = await conductor.dispatch("row.insert", {});
    const createdId = (r.ok ? (r.result as { rowId?: string } | null)?.rowId : null) ?? null;
    if (!createdId) return;
    const writes: { rowId: string; columnId: string; value: unknown }[] = [];
    if (primaryCol) {
      writes.push({
        rowId: createdId,
        columnId: String(primaryCol.id),
        value: kind === "decision" ? "Decision gate" : kind === "milestone" ? "Milestone" : "New card",
      });
    }
    if (kind === "milestone" && sheet.scheduleEnabled && durCol) {
      writes.push({ rowId: createdId, columnId: String(durCol.id), value: 0 });
    }
    if (writes.length > 0) {
      useSheetStore.getState().setCells(writes as never);
    }
    await conductor.dispatch("network.moveNodes", { positions: { [createdId]: pos } });
    if (kind === "decision") {
      await conductor.dispatch("network.setNodeShape", { rowIds: [createdId], shape: "diamond" });
    } else if (kind === "milestone") {
      await conductor.dispatch("network.setNodeShape", { rowIds: [createdId], shape: "pill" });
    }
    select(createdId as never, null);
    setSelectedIds([createdId]);
    openEditCardModal(createdId);
  };

  const duplicateCard = async (node: NetworkNode) => {
    const srcRow = sheet.rows.find((r) => String(r.id) === node.rowId);
    if (!srcRow) return;
    const r = await conductor.dispatch("row.insert", { afterRowId: node.rowId });
    const createdId = (r.ok ? (r.result as { rowId?: string } | null)?.rowId : null) ?? null;
    if (!createdId) return;
    const writes: { rowId: string; columnId: string; value: unknown }[] = [];
    for (const [colId, val] of Object.entries(srcRow.cells)) {
      if (colId === String(primaryCol?.id)) {
        writes.push({ rowId: createdId, columnId: colId, value: `${String(val ?? node.name)} (copy)` });
      } else if (val !== undefined) {
        writes.push({ rowId: createdId, columnId: colId, value: val });
      }
    }
    if (writes.length > 0) useSheetStore.getState().setCells(writes as never);
    await conductor.dispatch("network.moveNodes", {
      positions: { [createdId]: { x: node.x + 30, y: node.y + 30 } },
    });
    if (canvasCfg.nodeShapes?.[node.rowId]) {
      await conductor.dispatch("network.setNodeShape", { rowIds: [createdId], shape: canvasCfg.nodeShapes[node.rowId]! });
    }
    if (canvasCfg.nodeColors?.[node.rowId]) {
      await conductor.dispatch("network.setNodeColor", { rowIds: [createdId], color: canvasCfg.nodeColors[node.rowId]! });
    }
    select(createdId as never, null);
    setSelectedIds([createdId]);
  };

  const selectedShapeValue: NodeShape = useMemo(() => {
    if (activeSelection.size === 0) return canvasCfg.defaultNodeShape ?? "rect";
    const firstId = [...activeSelection][0]!;
    return layout.nodes.find((n) => n.rowId === firstId)?.shape ?? canvasCfg.defaultNodeShape ?? "rect";
  }, [activeSelection, canvasCfg.defaultNodeShape, layout.nodes]);

  return (
    <div
      data-testid="network-view"
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        background: "var(--bg-app)",
        color: "var(--text)",
        position: "relative",
      }}
    >
      {(() => {
        const filterBadgeCount =
          (search.trim() ? 1 : 0) +
          (criticalOnly ? 1 : 0) +
          (allSheets ? 1 : 0) +
          (viewTrace ? 1 : 0);
        const networkTabsMeta: readonly [NetworkRibbonTab, string, RibbonIconName, number][] = [
          ["layout", tr("Layout"), "organize", 0],
          ["filter", tr("Filter"), "filter", filterBadgeCount],
          ["style", tr("Style"), "style", activeSelection.size],
          ["export", tr("Export"), "export", 0],
        ];
        const trayOpen = !presentationMode && !ribbonCollapsed;
        return (
          <div data-board-ribbon="true" data-ribbon-open={trayOpen ? "true" : "false"}>
            <div data-ribbon-tabs="true">
              {presentationMode ? (
                <div data-ribbon-strip-item="true">
                  <RibbonIcon name="network" />
                  <strong style={{ fontSize: 12 }}>{t("app.tab.network")}</strong>
                </div>
              ) : (
                <div
                  role="tablist"
                  aria-label={tr("Network ribbon")}
                  data-ribbon-tablist="true"
                  onKeyDown={(e) =>
                    onRibbonTabListKeyDown(e, NETWORK_RIBBON_TABS, networkTab, (next) => {
                      setNetworkTab(next);
                      setRibbonCollapsed(false);
                    })
                  }
                >
                  {networkTabsMeta.map(([id, label, icon, badge]) => {
                    const isOpen = trayOpen && networkTab === id;
                    const isRemembered = ribbonCollapsed && networkTab === id;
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
                            setNetworkTab(id);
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
              )}
              <span style={{ flex: 1 }} />
              <div data-ribbon-strip-item="true">
                <span style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                  {layout.nodes.length} nodes · {layout.edges.length} links
                  {layout.cycleCount > 0 ? ` · ⚠ ${layout.cycleCount} cycle(s)` : ""}
                </span>
                <span data-ribbon-sep="true" aria-hidden="true" />
                <button
                  type="button"
                  data-ribbon-btn="icon"
                  aria-label="Zoom out network"
                  onClick={() => setZoom((z) => Math.max(0.35, Math.round((z - 0.15) * 100) / 100))}
                >
                  <RibbonIcon name="zoomOut" />
                </button>
                <button
                  type="button"
                  data-ribbon-btn=""
                  title="Reset network zoom"
                  aria-label={`${Math.round(zoom * 100)}% — Reset network zoom`}
                  onClick={() => setZoom(1)}
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  data-ribbon-btn="icon"
                  aria-label="Zoom in network"
                  onClick={() => setZoom((z) => Math.min(1.8, Math.round((z + 0.15) * 100) / 100))}
                >
                  <RibbonIcon name="zoomIn" />
                </button>
                <button type="button" data-ribbon-btn="" aria-label="Fit network to screen" onClick={fitToScreen}>
                  <RibbonIcon name="fit" />
                  <span>{tr("Fit")}</span>
                </button>
                <span data-ribbon-sep="true" aria-hidden="true" />
                <button
                  type="button"
                  data-ribbon-btn=""
                  data-network-client-view
                  aria-pressed={clientView}
                  data-active={presentationMode ? "true" : undefined}
                  onClick={() => setClientView((v) => !v)}
                  title={tr("Switch to clean client presentation network")}
                >
                  <RibbonIcon name="clientView" />
                  <span>{tr("Client View")}</span>
                </button>
                {!presentationMode && (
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
                )}
              </div>
            </div>

            {trayOpen && (
              <div
                key={networkTab}
                data-ribbon-tray="true"
                role="tabpanel"
                aria-label={tr(networkTab === "layout" ? "Layout" : networkTab === "filter" ? "Filter" : networkTab === "style" ? "Style" : "Export")}
              >
                {networkTab === "layout" && (
                  <>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <Select
                          ariaLabel={t("network.mode")}
                          value={mode}
                          options={NETWORK_MODES.map((m) => ({ value: m, label: t(`network.mode.${m}` as const) }))}
                          onChange={(nextMode: NetworkMode) => void conductor.dispatch("network.setMode", { mode: nextMode })}
                        />
                        <Select
                          ariaLabel="Network layout density"
                          value={layoutStyle}
                          options={[
                            { value: "standard", label: "Layout: Standard" },
                            { value: "compact", label: "Layout: Compact" },
                            { value: "phase", label: "Layout: Phase swimlanes" },
                          ]}
                          onChange={(nextStyle: NetworkLayoutStyle) => setLayoutStyle(nextStyle)}
                        />
                        <span data-network-spacing>
                          <Select
                            ariaLabel="Network spacing"
                            value={spacing}
                            options={(Object.keys(NETWORK_SPACING_PRESETS) as NetworkSpacing[]).map((k) => ({
                              value: k,
                              label: NETWORK_SPACING_PRESETS[k].label,
                            }))}
                            onChange={(nextSpacing: NetworkSpacing) => setSpacing(nextSpacing)}
                          />
                        </span>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Diagram")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <Select
                          ariaLabel="Auto-arrange network canvas"
                          value=""
                          placeholder="Arrange…"
                          buttonLabel="Arrange…"
                          options={[
                            { value: "pdm", label: "Reset to PDM layers" },
                            { value: "tree", label: "Arrange as WBS Tree" },
                            { value: "status", label: "Arrange by Status/Lane" },
                          ]}
                          onChange={(preset) => {
                            if (preset === "pdm" || preset === "tree" || preset === "status") {
                              void conductor.dispatch("network.autoArrange", { preset });
                            }
                          }}
                        />
                        <button
                          type="button"
                          data-ribbon-btn=""
                          aria-pressed={snapToGrid}
                          onClick={() => void conductor.dispatch("network.setRouting", { snapToGrid: !snapToGrid })}
                        >
                          <RibbonIcon name="snap" />
                          <span>Snap 20px</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-network-phase-bands-toggle
                          aria-pressed={layoutStyle === "phase"}
                          onClick={() => setLayoutStyle((prev) => (prev === "phase" ? "standard" : "phase"))}
                        >
                          <RibbonIcon name="layers" />
                          <span>{tr("Phase Bands")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          aria-pressed={showStatusLanes}
                          onClick={() => setShowStatusLanes((v) => !v)}
                        >
                          <RibbonIcon name="kanban" />
                          <span>{t("network.statusLanes")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-network-minimap-toggle
                          aria-pressed={showMinimap}
                          onClick={() => setShowMinimap((v) => !v)}
                          title={showMinimap ? tr("Hide mini-map") : tr("Show mini-map")}
                        >
                          <span>{tr("Mini-map")}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Canvas")}</div>
                    </div>
                  </>
                )}

                {networkTab === "filter" && (
                  <>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <div data-ribbon-search="true">
                          <RibbonIcon name="search" size={12} />
                          <input
                            type="search"
                            aria-label="Filter network nodes"
                            placeholder="Filter tasks…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            style={{ width: 150 }}
                          />
                        </div>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Search")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button
                          type="button"
                          data-ribbon-btn="pill"
                          aria-pressed={criticalOnly}
                          onClick={() => setCriticalOnly((v) => !v)}
                          style={criticalOnly ? { borderColor: "var(--danger)", color: "var(--danger)" } : undefined}
                        >
                          Critical only
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn="pill"
                          aria-pressed={includeSummaries}
                          onClick={() => setIncludeSummaries((v) => !v)}
                        >
                          Summaries
                        </button>
                        {sheets.length > 1 && (
                          <button
                            type="button"
                            data-ribbon-btn="pill"
                            aria-pressed={allSheets}
                            onClick={() => setAllSheets((v) => !v)}
                          >
                            {t("network.allSheets")}
                          </button>
                        )}
                        {sheet.scheduleEnabled && (
                          <button
                            type="button"
                            data-ribbon-btn="pill"
                            data-network-trace-toggle
                            aria-pressed={Boolean(viewTrace)}
                            disabled={!viewTrace && !selectedId}
                            onClick={() => {
                              if (viewTrace) setTrace(null);
                              else if (selectedId) setTrace({ rowId: selectedId as never, direction: "both" });
                            }}
                          >
                            <RibbonIcon name="trace" size={12} />
                            <span>{tr("Chain spotlight")}</span>
                          </button>
                        )}
                      </div>
                      <div data-ribbon-group-label="true">{tr("Scope")}</div>
                    </div>
                  </>
                )}

                {networkTab === "style" && (
                  <>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <Select
                          ariaLabel={t("network.routing")}
                          value={routing}
                          options={NETWORK_ROUTINGS.map((r) => ({ value: r, label: `${t("network.routing")}: ${t(`network.routing.${r}` as const)}` }))}
                          onChange={(nextRouting: NetworkRouting) =>
                            void conductor.dispatch("network.setEdgeDefaults", { routing: nextRouting })
                          }
                        />
                        <Select
                          ariaLabel={t("network.arrow")}
                          value={defaultArrowHead}
                          options={ARROW_HEADS.map((h) => ({ value: h, label: `${t("network.arrow")}: ${t(`arrow.${h}` as const)}` }))}
                          onChange={(nextHead: ArrowHead) =>
                            void conductor.dispatch("network.setEdgeDefaults", { arrowHead: nextHead })
                          }
                        />
                        <Select
                          ariaLabel={t("network.line")}
                          value={defaultLineStyle}
                          options={EDGE_LINE_STYLES.map((l) => ({ value: l, label: `${t("network.line")}: ${t(`line.${l}` as const)}` }))}
                          onChange={(nextLine: EdgeLineStyle) =>
                            void conductor.dispatch("network.setEdgeDefaults", { lineStyle: nextLine })
                          }
                        />
                      </div>
                      <div data-ribbon-group-label="true">{tr("Edges")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        {!allSheets && activeSelection.size >= 1 ? (
                          <>
                            <Select
                              ariaLabel={t("network.shape")}
                              value={selectedShapeValue}
                              options={NODE_SHAPES.map((s) => ({ value: s, label: `${t("network.shape")}: ${t(`shape.${s}` as const)}` }))}
                              onChange={(shape: NodeShape) =>
                                void conductor.dispatch("network.setNodeShape", {
                                  rowIds: [...activeSelection],
                                  shape,
                                })
                              }
                            />
                            <div data-network-color-bar style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                              <span style={{ color: "var(--text-dim)", fontSize: 10 }}>Color:</span>
                              {FLOW_COLOR_SWATCHES.map((sw) => (
                                <button
                                  key={sw.label}
                                  type="button"
                                  aria-label={`Card color ${sw.label}`}
                                  title={`Color selected card(s): ${sw.label}`}
                                  onClick={() =>
                                    void conductor.dispatch("network.setNodeColor", {
                                      rowIds: [...activeSelection],
                                      color: sw.value || null,
                                    })
                                  }
                                  style={{
                                    width: 14,
                                    height: 14,
                                    borderRadius: "50%",
                                    padding: 0,
                                    background: sw.value || "var(--bg-app)",
                                    border: "1px solid var(--border)",
                                    cursor: "pointer",
                                  }}
                                />
                              ))}
                            </div>
                          </>
                        ) : (
                          <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                            {tr("Select a node to style shape or color")}
                          </span>
                        )}
                      </div>
                      <div data-ribbon-group-label="true">{tr("Selection")}</div>
                    </div>
                    {activeSelection.size >= 2 && (
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true" data-network-align-bar>
                          {(
                            [
                              ["left", "L", "Align left"],
                              ["center", "C", "Align horizontal center"],
                              ["right", "R", "Align right"],
                              ["top", "T", "Align top"],
                              ["middle", "M", "Align vertical middle"],
                              ["bottom", "B", "Align bottom"],
                            ] as const
                          ).map(([edge, short, tip]) => (
                            <button key={edge} type="button" data-ribbon-btn="icon" title={tip} aria-label={tip} onClick={() => applyAlign(edge)}>
                              {short}
                            </button>
                          ))}
                          {activeSelection.size >= 3 && (
                            <>
                              <button type="button" data-ribbon-btn="" title="Distribute horizontally" aria-label="Distribute horizontally" onClick={() => applyDistribute("horizontal")}>
                                Dist H
                              </button>
                              <button type="button" data-ribbon-btn="" title="Distribute vertically" aria-label="Distribute vertically" onClick={() => applyDistribute("vertical")}>
                                Dist V
                              </button>
                            </>
                          )}
                        </div>
                        <div data-ribbon-group-label="true">{tr("Align")}</div>
                      </div>
                    )}
                  </>
                )}

                {networkTab === "export" && (
                  <>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button type="button" data-ribbon-btn="" aria-label="Export network as SVG" disabled={layout.nodes.length === 0} onClick={exportSvg}>
                          <RibbonIcon name="file" />
                          <span>SVG</span>
                        </button>
                        <button type="button" data-ribbon-btn="" aria-label="Export network as PNG" disabled={layout.nodes.length === 0} onClick={exportPng}>
                          <RibbonIcon name="image" />
                          <span>PNG</span>
                        </button>
                        <button type="button" data-ribbon-btn="" data-network-export-pptx aria-label="Export network as PPTX" disabled={layout.nodes.length === 0} onClick={exportPptx}>
                          <RibbonIcon name="present" />
                          <span>PPTX</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Vector & Image")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button type="button" data-ribbon-btn="" data-network-export-pdf aria-label="Export network as PDF" disabled={layout.nodes.length === 0} onClick={() => exportPdf()}>
                          <RibbonIcon name="pdf" />
                          <span>PDF</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-network-export-pdf-11x17
                          aria-label="Export network 11×17 PDF with title block"
                          disabled={layout.nodes.length === 0}
                          onClick={() => exportPdf({ size: "11x17 landscape", titleBlock: true })}
                        >
                          <RibbonIcon name="sheet" />
                          <span>11×17</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-network-export-pdf-arch-d
                          aria-label="Export network ARCH D PDF with title block"
                          disabled={layout.nodes.length === 0}
                          onClick={() => exportPdf({ size: "ARCH D landscape", titleBlock: true })}
                        >
                          <RibbonIcon name="sheet" />
                          <span>ARCH D</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("PDF Sheets")}</div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {presentationMode && (
        <div
          data-network-studio-banner
          style={{
            padding: "8px 14px",
            borderBottom: "1px solid var(--border)",
            background: "color-mix(in srgb, var(--bg-elev) 82%, var(--accent) 6%)",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            fontSize: 11,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <strong style={{ fontSize: 12.5 }}>{sheet.name || tr("Schedule")}</strong>
            <span style={{ color: "var(--text-dim)" }}>
              {layout.nodes.length} {tr("nodes")} · {layout.edges.length} {tr("links")}
            </span>
            {((layout.phaseBands ?? []).length > 0
              ? (layout.phaseBands ?? []).map((b, i) => ({
                  label: b.label,
                  color: ["#2563eb", "#7c3aed", "#0d9488", "#d97706", "#16a34a", "#475569"][i % 6]!,
                }))
              : (sheet.periodBands ?? []).map((b) => ({
                  label: b.label || `${b.from} – ${b.to}`,
                  color: b.color,
                })))
              .slice(0, 6)
              .map((b, i) => (
                <span
                  key={`${b.label}-${i}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "1px 6px",
                    borderRadius: 999,
                    border: "1px solid var(--border)",
                    background: "var(--bg-panel)",
                    fontSize: 10,
                  }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: b.color || "var(--accent)" }} />
                  <span>{b.label}</span>
                </span>
              ))}
          </div>
          {milestoneGates.length > 0 && (
            <div
              data-network-milestone-strip
              style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
            >
              <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.06em", color: "var(--text-dim)", textTransform: "uppercase" }}>
                {tr("Key milestones")}
              </span>
              {milestoneGates.map((gate) => (
                <button
                  key={gate.rowId}
                  type="button"
                  onClick={() => focusNode(gate.rowId)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "2px 7px",
                    borderRadius: 999,
                    border: "1px solid color-mix(in srgb, var(--accent) 42%, var(--border))",
                    background: "var(--bg-panel)",
                    color: "var(--text)",
                    fontSize: 10,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                  title={`${gate.title} · ${gate.date}`}
                >
                  <span style={{ color: gate.critical ? "var(--danger, #c0392b)" : "var(--accent)" }}>◆</span>
                  <span>{gate.title}</span>
                  <span style={{ color: "var(--text-dim)", fontWeight: 400 }}>{gate.date.slice(5)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {notice && (
        <div role="status" style={{ padding: "4px 10px", fontSize: 11, borderBottom: "1px solid var(--border)", color: "var(--danger)", background: "var(--bg-panel)", display: "flex", alignItems: "center", gap: 8 }}>
          <span>{notice}</span>
          <button type="button" className="tool" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {pendingConnectFrom && (
        <div role="status" style={{ padding: "4px 10px", fontSize: 11, borderBottom: "1px solid var(--border)", color: "var(--accent)", background: "var(--bg-panel)", display: "flex", alignItems: "center", gap: 8 }}>
          <span>Click a target card to connect from “{nodeLabelOf(pendingConnectFrom)}” (or press Esc).</span>
          <button type="button" className="tool" onClick={() => setPendingConnectFrom(null)}>
            Cancel
          </button>
        </div>
      )}

      {!sheet.scheduleEnabled && mode === "schedule" && (
        <div style={{ padding: "8px 12px", fontSize: 12, borderBottom: "1px solid var(--border)", background: "var(--bg-panel)", display: "flex", alignItems: "center", gap: 10 }}>
          <span>Scheduling is turned off on this sheet — CPM dependencies are disabled.</span>
          <button type="button" className="btn" onClick={() => void conductor.dispatch("network.setMode", { mode: "flow" })}>
            Switch to Flowchart mode
          </button>
        </div>
      )}

      <div
        ref={scrollRef}
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onPointerMove={onCanvasPointerMove}
        onPointerUp={onCanvasPointerUp}
        onPointerDown={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest("[data-network-node]") || target.closest("[data-network-edge]") || target.closest("[data-network-edge-popover]")) {
            return;
          }
          if (e.button !== 0) return;
          setSelectedEdgeId(null);
          setPendingConnectFrom(null);
          const pt = toCanvasCoords(e.clientX, e.clientY);
          setMarquee({ startX: pt.x, startY: pt.y, currentX: pt.x, currentY: pt.y });
        }}
        onContextMenu={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest("[data-network-node]") || target.closest("[data-network-edge]") || target.closest("[data-network-edge-popover]")) {
            return;
          }
          e.preventDefault();
          setContextMenu({
            kind: "canvas",
            x: e.clientX,
            y: e.clientY,
            canvasPt: toCanvasCoords(e.clientX, e.clientY),
          });
        }}
        aria-label="Network diagram canvas"
        style={{
          flex: "1 1 auto",
          minHeight: 0,
          overflow: "auto",
          position: "relative",
          outline: "none",
          backgroundImage: snapToGrid
            ? "radial-gradient(circle, color-mix(in srgb, var(--border) 55%, transparent) 1px, transparent 1px)"
            : undefined,
          backgroundSize: snapToGrid ? `${20 * zoom}px ${20 * zoom}px` : undefined,
        }}
      >
        {layout.nodes.length === 0 ? (
          <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 12 }}>
            No items match the active filter.
          </div>
        ) : (
          <div
            style={{
              position: "relative",
              width: layout.width * zoom,
              height: layout.height * zoom,
            }}
          >
            <div
              style={{
                position: "relative",
                width: layout.width,
                height: layout.height,
                transform: `scale(${zoom})`,
                transformOrigin: "top left",
              }}
            >
              {sheetBands.map((b) => (
                <div
                  key={b.sheetId}
                  data-network-sheet-band={b.sheetId}
                  style={{
                    position: "absolute",
                    left: 0,
                    top: b.y,
                    width: layout.width,
                    height: b.height,
                    borderBottom: "1px dashed var(--border)",
                    pointerEvents: "none",
                  }}
                >
                  <div
                    style={{
                      padding: "4px 10px",
                      fontSize: 11,
                      fontWeight: 600,
                      color: String(sheet.id) === b.sheetId ? "var(--accent)" : "var(--text-dim)",
                    }}
                  >
                    {b.sheetName}
                  </div>
                </div>
              ))}
              {statusLaneCols.map((lane) => (
                <div
                  key={lane.label}
                  data-network-status-lane={lane.label}
                  style={{
                    position: "absolute",
                    left: lane.x,
                    top: 6,
                    width: lane.width,
                    height: Math.max(120, layout.height - 12),
                    border: "1px dashed var(--border)",
                    borderRadius: 6,
                    background: "color-mix(in srgb, var(--bg-panel) 32%, transparent)",
                    pointerEvents: "none",
                  }}
                >
                  <div style={{ padding: "4px 8px", fontSize: 10, fontWeight: 600, color: "var(--text-dim)" }}>
                    {lane.label}
                  </div>
                </div>
              ))}
              {(layout.phaseBands ?? []).map((band) => (
                <div
                  key={band.label}
                  data-network-phase-band={band.label}
                  style={{
                    position: "absolute",
                    left: 12,
                    top: band.y,
                    width: Math.max(120, layout.width - 24),
                    height: band.height,
                    border: "1px dashed var(--border)",
                    borderRadius: 6,
                    background: "color-mix(in srgb, var(--bg-panel) 24%, transparent)",
                    pointerEvents: "none",
                  }}
                >
                  <button
                    type="button"
                    data-network-phase-toggle={band.label}
                    onClick={(e) => {
                      e.stopPropagation();
                      setCollapsedPhases((prev) => {
                        const next = new Set(prev);
                        if (next.has(band.label)) next.delete(band.label);
                        else next.add(band.label);
                        return next;
                      });
                    }}
                    style={{
                      pointerEvents: "auto",
                      background: "transparent",
                      border: 0,
                      padding: "4px 10px",
                      font: "inherit",
                      fontSize: 10,
                      fontWeight: 600,
                      color: "var(--text-dim)",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <span>{band.collapsed ? "▸" : "▾"}</span>
                    <span>{band.label}</span>
                    {band.collapsed && (band.hiddenCount ?? 0) > 0 && (
                      <span style={{ fontWeight: 400 }}>({band.hiddenCount} hidden)</span>
                    )}
                  </button>
                </div>
              ))}
              <svg
                width={layout.width}
                height={layout.height}
                style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
              >
                <defs>
                  {[
                    { suffix: "", color: "var(--text-dim)" },
                    { suffix: "-crit", color: "var(--danger)" },
                    { suffix: "-sel", color: "var(--accent)" },
                    { suffix: "-c16a34a", color: "#16a34a" },
                    { suffix: "-c2563eb", color: "#2563eb" },
                    { suffix: "-cd97706", color: "#d97706" },
                    { suffix: "-cdc2626", color: "#dc2626" },
                    { suffix: "-c7c3aed", color: "#7c3aed" },
                  ].flatMap((t) => [
                    <marker key={`arrow${t.suffix}`} id={`net-arrow${t.suffix}`} markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
                      <path d="M0,0 L8,3 L0,6 Z" fill={t.color} />
                    </marker>,
                    <marker key={`open${t.suffix}`} id={`net-open${t.suffix}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                      <path d="M1,1 L7,4 L1,7" fill="none" stroke={t.color} strokeWidth="1.6" />
                    </marker>,
                    <marker key={`diamond${t.suffix}`} id={`net-diamond${t.suffix}`} markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
                      <path d="M0,4 L5,1 L10,4 L5,7 Z" fill={t.color} />
                    </marker>,
                    <marker key={`circle${t.suffix}`} id={`net-circle${t.suffix}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                      <circle cx="4" cy="4" r="3" fill={t.color} />
                    </marker>,
                  ])}
                </defs>
                {layout.edges.map((e) => {
                  const isEdgeSel = selectedEdgeId === e.id;
                  const touchesSelection =
                    isEdgeSel ||
                    (selectedId !== null && (e.fromRowId === selectedId || e.toRowId === selectedId));
                  const stroke =
                    e.color ??
                    (touchesSelection ? "var(--accent)" : e.critical ? "var(--danger)" : "var(--border)");
                  const colorSuffix = e.color
                    ? `-c${e.color.replace("#", "").toLowerCase()}`
                    : touchesSelection
                      ? "-sel"
                      : e.critical
                        ? "-crit"
                        : "";
                  const head: ArrowHead = e.arrowHead ?? (e.style === "bidirectional" ? "both" : defaultArrowHead);
                  const markerFor = (kind: "arrow" | "open" | "diamond" | "circle") => {
                    const known = ["-c16a34a", "-c2563eb", "-cd97706", "-cdc2626", "-c7c3aed", "-sel", "-crit", ""];
                    const suf = known.includes(colorSuffix) ? colorSuffix : "";
                    return `url(#net-${kind}${suf})`;
                  };
                  const markerStart = head === "both" ? markerFor("arrow") : undefined;
                  const markerEnd =
                    head === "none"
                      ? undefined
                      : head === "open"
                        ? markerFor("open")
                        : head === "diamond"
                          ? markerFor("diamond")
                          : head === "circle"
                            ? markerFor("circle")
                            : markerFor("arrow");
                  const lineStyle: EdgeLineStyle =
                    e.lineStyle ?? (e.style === "dashed" ? "dashed" : e.style === "decision" ? "dotted" : defaultLineStyle);
                  const dash =
                    e.crossSheet
                      ? "6 3"
                      : lineStyle === "dashed"
                        ? "6 4"
                        : lineStyle === "dotted"
                          ? "2 3"
                          : undefined;
                  const pathD = edgeSvgPath(e, e.routing ?? routing);
                  const edgeMuted =
                    traceEmphasis !== null &&
                    !traceEmphasis.links.has(ganttEdgeKey(e.fromRowId, e.toRowId));
                  return (
                    <g key={e.id} opacity={edgeMuted ? MUTED_ALPHA : 1}>
                      <path
                        d={pathD}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={14}
                        data-network-edge={e.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Connector from ${nodeLabelOf(e.fromRowId)} to ${nodeLabelOf(e.toRowId)}`}
                        style={{ pointerEvents: "stroke", cursor: "pointer", outline: "none" }}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setSelectedEdgeId(e.id);
                        }}
                        onKeyDown={(ev) => {
                          if (ev.key === "Enter" || ev.key === " ") {
                            ev.preventDefault();
                            ev.stopPropagation();
                            setSelectedEdgeId(e.id);
                          }
                        }}
                      />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={isEdgeSel ? 3 : e.strokeWidth ?? (touchesSelection || e.driving || e.critical || e.kind === "flow" ? defaultStrokeWidth : 1.35)}
                        strokeDasharray={dash}
                        markerStart={markerStart}
                        markerEnd={markerEnd}
                      />
                    </g>
                  );
                })}
                {linkDrag && (
                  <path
                    d={edgeSvgPath(linkDrag, routing)}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    markerEnd="url(#net-arrow-sel)"
                  />
                )}
                {marquee && (
                  <rect
                    x={Math.min(marquee.startX, marquee.currentX)}
                    y={Math.min(marquee.startY, marquee.currentY)}
                    width={Math.abs(marquee.currentX - marquee.startX)}
                    height={Math.abs(marquee.currentY - marquee.startY)}
                    fill="color-mix(in srgb, var(--accent) 14%, transparent)"
                    stroke="var(--accent)"
                    strokeWidth={1}
                    strokeDasharray="4 2"
                  />
                )}
              </svg>

              {layout.nodes.map((node) => {
                const isOtherSheet = Boolean(allSheets && node.sheetId && node.sheetId !== String(sheet.id));
                const isSelected = !isOtherSheet && activeSelection.has(node.rowId);
                const nodeMuted = !isOtherSheet && traceEmphasis !== null && !traceEmphasis.rows.has(node.rowId);
                const borderColor = isSelected
                  ? "var(--accent)"
                  : node.nodeColor
                    ? node.nodeColor
                    : node.critical
                      ? "var(--danger)"
                      : "var(--border)";
                const nodeKey = node.sheetId ? `${node.sheetId}::${node.rowId}` : node.rowId;
                const isPolygonShape =
                  node.shape === "diamond" ||
                  node.shape === "hexagon" ||
                  node.shape === "parallelogram" ||
                  node.shape === "document";
                const borderRadius =
                  node.shape === "pill" ? 999 : node.shape === "rounded" ? 14 : 4;
                const contentPad =
                  node.shape === "diamond"
                    ? "12px 24px"
                    : node.shape === "hexagon" || node.shape === "parallelogram"
                      ? "7px 18px"
                      : node.shape === "pill"
                        ? "7px 16px"
                        : "7px 10px";
                return (
                  <div
                    key={nodeKey}
                    data-network-node={node.rowId}
                    data-network-shape={node.shape}
                    role="group"
                    aria-label={`${node.code} ${node.name}`}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!isOtherSheet) {
                        select(node.rowId as never, null);
                        if (!activeSelection.has(node.rowId)) setSelectedIds([node.rowId]);
                        setContextMenu({ kind: "node", x: e.clientX, y: e.clientY, node });
                      }
                    }}
                    style={{
                      position: "absolute",
                      left: node.x,
                      top: node.y,
                      width: node.w,
                      height: node.h,
                      opacity: nodeMuted ? MUTED_ALPHA : 1,
                    }}
                  >
                    <CardShapeBackdrop
                      shape={node.shape}
                      w={node.w}
                      h={node.h}
                      stroke={borderColor}
                      strokeWidth={isSelected || node.nodeColor ? 2 : 1.25}
                      nodeColor={node.nodeColor}
                    />
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        if (!isOtherSheet) openEditCardModal(node.rowId);
                      }}
                      onPointerDown={(e) => {
                        if (isOtherSheet || e.button !== 0) return;
                        e.stopPropagation();
                        if (pendingConnectFrom && pendingConnectFrom !== node.rowId) {
                          void connectCards(pendingConnectFrom, node.rowId);
                          setPendingConnectFrom(null);
                          return;
                        }
                        const already = activeSelection.has(node.rowId);
                        let nextIds: string[];
                        if (e.shiftKey) {
                          nextIds = already
                            ? [...activeSelection].filter((id) => id !== node.rowId)
                            : [...activeSelection, node.rowId];
                        } else {
                          nextIds = already && activeSelection.size > 1 ? [...activeSelection] : [node.rowId];
                        }
                        setSelectedIds(nextIds);
                        select(node.rowId as never, null);
                        setSelectedEdgeId(null);

                        const initial: Record<string, NodePosition> = {};
                        for (const id of nextIds) {
                          const n = layout.nodes.find((item) => item.rowId === id && (!item.sheetId || item.sheetId === String(sheet.id)));
                          if (n) initial[id] = { x: n.x, y: n.y };
                        }
                        setDragMove({
                          anchorRowId: node.rowId,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          initial,
                          preview: initial,
                          moved: false,
                        });
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isOtherSheet && node.sheetId) {
                          switchSheet(node.sheetId as never);
                          select(node.rowId as never, null);
                          setSelectedIds([node.rowId]);
                          return;
                        }
                        select(node.rowId as never, null);
                        if (!e.shiftKey && !dragMove?.moved) setSelectedIds([node.rowId]);
                      }}
                      style={{
                        position: "relative",
                        width: "100%",
                        height: "100%",
                        textAlign: node.shape === "diamond" ? "center" : "left",
                        padding: contentPad,
                        boxSizing: "border-box",
                        borderRadius: isPolygonShape ? 0 : borderRadius,
                        borderTop: isPolygonShape
                          ? "none"
                          : node.nodeColor
                            ? `4px solid ${node.nodeColor}`
                            : `${isSelected ? 2 : 1}px solid ${borderColor}`,
                        borderRight: isPolygonShape ? "none" : `${isSelected ? 2 : 1}px solid ${borderColor}`,
                        borderBottom: isPolygonShape ? "none" : `${isSelected ? 2 : 1}px solid ${borderColor}`,
                        borderLeft: isPolygonShape ? "none" : `${isSelected ? 2 : 1}px solid ${borderColor}`,
                        background: isPolygonShape ? "transparent" : "var(--bg-panel)",
                        color: "var(--text)",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        cursor: pendingConnectFrom
                          ? "crosshair"
                          : isOtherSheet
                            ? "pointer"
                            : dragMove?.anchorRowId === node.rowId && dragMove.moved
                              ? "grabbing"
                              : "grab",
                        userSelect: "none",
                        boxShadow:
                          !isPolygonShape && isSelected
                            ? "0 0 0 2px color-mix(in srgb, var(--accent) 28%, transparent)"
                            : undefined,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 10, color: "var(--text-dim)", width: "100%" }}>
                        <span>{allSheets && node.sheetName ? `${node.sheetName} · ${node.code}` : node.code || node.role}</span>
                        <span>
                          {node.role === "milestone" ? "Milestone" : sheet.scheduleEnabled ? `${node.durationDays}d · ${node.percentComplete}%` : node.role}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          width: "100%",
                        }}
                        title={node.name}
                      >
                        {node.name}
                      </div>
                      {(node.tags?.length || node.checklist || (node.commentCount ?? 0) > 0) ? (
                        <div style={{ display: "flex", alignItems: "center", gap: 4, overflow: "hidden", fontSize: 9, width: "100%" }}>
                          {node.tags?.slice(0, 2).map((t) => (
                            <span
                              key={t.label}
                              style={{
                                padding: "0 5px",
                                borderRadius: 9,
                                background: t.color ? `${t.color}22` : "var(--bg-app)",
                                border: `1px solid ${t.color ?? "var(--border)"}`,
                                color: "var(--text)",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {t.label}
                            </span>
                          ))}
                          {node.checklist && (
                            <span style={{ color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                              ✓ {node.checklist.done}/{node.checklist.total}
                            </span>
                          )}
                          {(node.commentCount ?? 0) > 0 && (
                            <span style={{ color: "var(--text-dim)", whiteSpace: "nowrap", marginLeft: "auto" }}>
                              💬{node.commentCount}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 10, color: "var(--text-dim)", width: "100%" }}>
                          <span>{node.start && node.finish ? `${node.start} → ${node.finish}` : "Unscheduled"}</span>
                          <span style={{ color: node.critical ? "var(--danger)" : "var(--text-dim)" }}>
                            TF {node.totalFloat ?? "—"}d
                          </span>
                        </div>
                      )}
                    </button>

                    <button
                      type="button"
                      data-network-port={node.rowId}
                      aria-label={`Connect from ${node.name}`}
                      title="Drag to another card to connect"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const x1 = node.x + node.w;
                        const y1 = node.y + node.h / 2;
                        setLinkDrag({ fromRowId: node.rowId, x1, y1, x2: x1, y2: y1 });
                      }}
                      style={{
                        position: "absolute",
                        right: -7,
                        top: "50%",
                        transform: "translateY(-50%)",
                        width: 14,
                        height: 14,
                        borderRadius: "50%",
                        border: "2px solid var(--accent)",
                        background: "var(--bg-panel)",
                        cursor: "crosshair",
                        padding: 0,
                      }}
                    />
                  </div>
                );
              })}

              <div className="seq-network-edge-labels">
                {layout.edges.map((e) => {
                  const edgeLabel =
                    e.label ||
                    (e.kind === "schedule" && (e.type !== "FS" || e.lagDays !== 0)
                      ? `${e.type}${e.lagDays ? (e.lagDays > 0 ? `+${e.lagDays}d` : `${e.lagDays}d`) : ""}`
                      : "");
                  if (!edgeLabel) return null;
                  const touchesSelection = activeSelection.has(e.fromRowId) || activeSelection.has(e.toRowId);
                  const isEdgeSel = selectedEdgeId === e.id;
                  const edgeMuted =
                    traceEmphasis !== null &&
                    !traceEmphasis.links.has(ganttEdgeKey(e.fromRowId, e.toRowId));
                  return (
                    <button
                      key={`lbl:${e.id}`}
                      type="button"
                      className={[
                        "seq-network-edge-pill",
                        isEdgeSel ? "is-selected" : touchesSelection ? "is-active" : e.critical ? "is-critical" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      data-network-edge-label={e.id}
                      style={{
                        left: e.labelX ?? (e.x1 + e.x2) / 2,
                        top: e.labelY ?? (e.y1 + e.y2) / 2,
                        opacity: edgeMuted ? MUTED_ALPHA : 1,
                      }}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSelectedEdgeId(e.id);
                      }}
                    >
                      {edgeLabel}
                    </button>
                  );
                })}
              </div>

              {selectedEdge && (
                <div
                  data-network-edge-popover
                  style={{
                    position: "absolute",
                    left: Math.max(12, Math.min(layout.width - 260, (selectedEdge.x1 + selectedEdge.x2) / 2 - 120)),
                    top: Math.max(12, Math.min(layout.height - 210, (selectedEdge.y1 + selectedEdge.y2) / 2 + 10)),
                    width: 244,
                    background: "var(--bg-panel)",
                    border: "1px solid var(--border)",
                    borderRadius: 6,
                    padding: 10,
                    boxShadow: "0 8px 24px rgba(0,0,0,0.32)",
                    display: "grid",
                    gap: 6,
                    fontSize: 11,
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <strong style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {nodeLabelOf(selectedEdge.fromRowId)} → {nodeLabelOf(selectedEdge.toRowId)}
                    </strong>
                    <button type="button" className="tool" aria-label="Close connector popover" onClick={() => setSelectedEdgeId(null)}>
                      ✕
                    </button>
                  </div>

                  {selectedEdge.kind === "schedule" && (
                    <>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                        <Select
                          ariaLabel="Dependency type"
                          value={schedDraft.type}
                          options={RELATIONSHIP_TYPES.map((t) => ({ value: t, label: t }))}
                          onChange={(t) => setSchedDraft((d) => ({ ...d, type: t }))}
                        />
                        <input
                          type="number"
                          aria-label="Lag days"
                          value={schedDraft.lagDays}
                          onChange={(e) => setSchedDraft((d) => ({ ...d, lagDays: Number(e.target.value) || 0 }))}
                          style={{ background: "var(--bg-app)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)", padding: "3px 6px" }}
                        />
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                        <Select
                          ariaLabel="Schedule edge arrowhead"
                          value={schedDraft.arrowHead}
                          options={ARROW_HEADS.map((h) => ({ value: h, label: ARROW_HEAD_LABELS[h] }))}
                          onChange={(v) => setSchedDraft((d) => ({ ...d, arrowHead: v }))}
                        />
                        <Select
                          ariaLabel="Schedule edge line style"
                          value={schedDraft.lineStyle}
                          options={EDGE_LINE_STYLES.map((l) => ({ value: l, label: LINE_STYLE_LABELS[l] }))}
                          onChange={(v) => setSchedDraft((d) => ({ ...d, lineStyle: v }))}
                        />
                      </div>
                      <Select
                        ariaLabel="Schedule edge routing"
                        value={schedDraft.routing}
                        options={[
                          { value: "", label: "Routing: Canvas default" },
                          ...NETWORK_ROUTINGS.map((r) => ({ value: r, label: `Routing: ${ROUTING_LABELS[r]}` })),
                        ]}
                        onChange={(v) => setSchedDraft((d) => ({ ...d, routing: v as "" | NetworkRouting }))}
                      />
                      <input
                        aria-label="Schedule edge label"
                        placeholder="Label override (optional)"
                        value={schedDraft.label}
                        onChange={(e) => setSchedDraft((d) => ({ ...d, label: e.target.value }))}
                        style={{ background: "var(--bg-app)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)", padding: "3px 6px" }}
                      />
                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        {FLOW_COLOR_SWATCHES.map((sw) => (
                          <button
                            key={sw.label}
                            type="button"
                            aria-label={`Color ${sw.label}`}
                            aria-pressed={schedDraft.color === sw.value}
                            onClick={() => setSchedDraft((d) => ({ ...d, color: sw.value }))}
                            style={{
                              width: 18,
                              height: 18,
                              borderRadius: "50%",
                              padding: 0,
                              background: sw.value || "var(--border)",
                              border: schedDraft.color === sw.value ? "2px solid var(--text)" : "1px solid var(--border)",
                            }}
                          />
                        ))}
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="btn"
                          onClick={async () => {
                            await conductor.dispatch("row.unlink", { from: selectedEdge.fromRowId, to: selectedEdge.toRowId });
                            await conductor.dispatch("row.link", {
                              from: selectedEdge.fromRowId,
                              to: selectedEdge.toRowId,
                              type: schedDraft.type,
                              lagDays: schedDraft.lagDays,
                            });
                            await conductor.dispatch("network.styleScheduleEdge", {
                              fromRowId: selectedEdge.fromRowId,
                              toRowId: selectedEdge.toRowId,
                              arrowHead: schedDraft.arrowHead,
                              lineStyle: schedDraft.lineStyle,
                              strokeWidth: schedDraft.strokeWidth,
                              color: schedDraft.color || null,
                              label: schedDraft.label || null,
                              routing: schedDraft.routing || null,
                            });
                            setSelectedEdgeId(null);
                          }}
                        >
                          Apply
                        </button>
                        <button type="button" className="tool" onClick={() => void deleteEdge(selectedEdge)}>
                          Delete link
                        </button>
                      </div>
                    </>
                  )}

                  {selectedEdge.kind === "flow" && selectedEdge.flowEdgeId && (
                    <>
                      <Select
                        ariaLabel="Connector style"
                        value={flowDraft.style}
                        options={FLOW_EDGE_STYLES.map((s) => ({ value: s, label: s }))}
                        onChange={(s) => setFlowDraft((d) => ({ ...d, style: s }))}
                      />
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                        <Select
                          ariaLabel="Flow edge arrowhead"
                          value={flowDraft.arrowHead}
                          options={ARROW_HEADS.map((h) => ({ value: h, label: ARROW_HEAD_LABELS[h] }))}
                          onChange={(v) => setFlowDraft((d) => ({ ...d, arrowHead: v }))}
                        />
                        <Select
                          ariaLabel="Flow edge line style"
                          value={flowDraft.lineStyle}
                          options={EDGE_LINE_STYLES.map((l) => ({ value: l, label: LINE_STYLE_LABELS[l] }))}
                          onChange={(v) => setFlowDraft((d) => ({ ...d, lineStyle: v }))}
                        />
                      </div>
                      <Select
                        ariaLabel="Flow edge routing"
                        value={flowDraft.routing}
                        options={[
                          { value: "", label: "Routing: Canvas default" },
                          ...NETWORK_ROUTINGS.map((r) => ({ value: r, label: `Routing: ${ROUTING_LABELS[r]}` })),
                        ]}
                        onChange={(v) => setFlowDraft((d) => ({ ...d, routing: v as "" | NetworkRouting }))}
                      />
                      <input
                        aria-label="Connector label"
                        placeholder="Label (optional)"
                        value={flowDraft.label}
                        onChange={(e) => setFlowDraft((d) => ({ ...d, label: e.target.value }))}
                        style={{ background: "var(--bg-app)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)", padding: "3px 6px" }}
                      />
                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        {FLOW_COLOR_SWATCHES.map((sw) => (
                          <button
                            key={sw.label}
                            type="button"
                            aria-label={`Color ${sw.label}`}
                            aria-pressed={flowDraft.color === sw.value}
                            onClick={() => setFlowDraft((d) => ({ ...d, color: sw.value }))}
                            style={{
                              width: 18,
                              height: 18,
                              borderRadius: "50%",
                              padding: 0,
                              background: sw.value || "var(--border)",
                              border: flowDraft.color === sw.value ? "2px solid var(--text)" : "1px solid var(--border)",
                            }}
                          />
                        ))}
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => {
                            void conductor.dispatch("network.updateFlowEdge", {
                              edgeId: selectedEdge.flowEdgeId,
                              style: flowDraft.style,
                              arrowHead: flowDraft.arrowHead,
                              lineStyle: flowDraft.lineStyle,
                              strokeWidth: flowDraft.strokeWidth,
                              routing: flowDraft.routing || null,
                              label: flowDraft.label,
                              color: flowDraft.color || null,
                            });
                            setSelectedEdgeId(null);
                          }}
                        >
                          Save
                        </button>
                        <button type="button" className="tool" onClick={() => void deleteEdge(selectedEdge)}>
                          Delete
                        </button>
                      </div>
                    </>
                  )}

                  {selectedEdge.kind === "hierarchy" && (
                    <span style={{ color: "var(--text-dim)" }}>WBS outline relationship (parent → child).</span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {singleSelectedNode && (
        <div
          data-network-quick-edit
          style={{
            flex: "0 0 auto",
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            padding: "5px 12px",
            borderTop: "1px solid var(--border)",
            background: "var(--bg-panel)",
            fontSize: 11,
          }}
        >
          <strong style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {singleSelectedNode.code} {singleSelectedNode.name}
          </strong>
          {sheet.scheduleEnabled && findSystemColumn(sheet.columns, "duration") && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--text-dim)" }}>
              <span>{tr("Duration (d)")}</span>
              <input
                type="number"
                min={0}
                aria-label="Quick edit duration"
                data-network-quick-duration
                value={quickDurDraft}
                onChange={(e) => setQuickDurDraft(e.target.value)}
                onBlur={() => {
                  const dCol = findSystemColumn(sheet.columns, "duration");
                  const n = Number(quickDurDraft);
                  if (dCol && Number.isFinite(n) && n >= 0 && n !== singleSelectedNode.durationDays) {
                    useSheetStore.getState().setCell(singleSelectedNode.rowId as never, dCol.id, n);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
                style={{
                  width: 58,
                  padding: "2px 6px",
                  fontSize: 11,
                  background: "var(--bg-app)",
                  border: "1px solid var(--border)",
                  borderRadius: 3,
                  color: "var(--text)",
                }}
              />
            </label>
          )}
          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--text-dim)" }}>
            <span>%</span>
            <input
              type="number"
              min={0}
              max={100}
              aria-label="Quick edit percent complete"
              data-network-quick-pct
              value={quickPctDraft}
              onChange={(e) => setQuickPctDraft(e.target.value)}
              onBlur={() => {
                const n = Number(quickPctDraft);
                if (Number.isFinite(n) && n >= 0 && n <= 100 && n !== singleSelectedNode.percentComplete) {
                  void conductor.dispatch("work.updateItem", {
                    sheetId: String(sheet.id),
                    rowId: singleSelectedNode.rowId,
                    percentPhysical: n,
                  });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
              style={{
                width: 58,
                padding: "2px 6px",
                fontSize: 11,
                background: "var(--bg-app)",
                border: "1px solid var(--border)",
                borderRadius: 3,
                color: "var(--text)",
              }}
            />
          </label>
          <button
            type="button"
            className="tool"
            onClick={() =>
              void conductor.dispatch("row.markComplete", { rowIds: [singleSelectedNode.rowId] })
            }
          >
            100%
          </button>
        </div>
      )}

      {showMinimap && layout.nodes.length >= 2 && (() => {
        const safeZoom = Math.max(0.05, zoom);
        const viewportWorld: MinimapRect = {
          x: scrollViewport.left / safeZoom,
          y: scrollViewport.top / safeZoom,
          w: scrollViewport.width / safeZoom,
          h: scrollViewport.height / safeZoom,
        };
        const nodeRects: MinimapRect[] = layout.nodes.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h }));
        const bounds = computeMinimapBounds(nodeRects, viewportWorld, 64);
        const strokeW = Math.max(4, Math.max(bounds.width, bounds.height) * 0.012);
        const onMinimapPointerDown = (e: PointerEvent<SVGSVGElement>) => {
          const el = scrollRef.current;
          const svg = minimapSvgRef.current;
          if (!el || !svg) return;
          e.preventDefault();
          e.stopPropagation();
          const isViewportRect = Boolean((e.target as Element).closest?.("[data-minimap-viewport]"));
          const rect = svg.getBoundingClientRect();
          if (!isViewportRect) {
            const worldPt = minimapClientToWorld(e.clientX, e.clientY, rect, bounds);
            const next = worldCenterToScroll(
              worldPt.x,
              worldPt.y,
              zoom,
              el.clientWidth,
              el.clientHeight,
              el.scrollWidth - el.clientWidth,
              el.scrollHeight - el.clientHeight,
            );
            el.scrollLeft = next.left;
            el.scrollTop = next.top;
          }
          minimapDragRef.current = {
            pointerId: e.pointerId,
            mode: isViewportRect ? "viewport" : "jump",
            startClientX: e.clientX,
            startClientY: e.clientY,
            startScrollLeft: el.scrollLeft,
            startScrollTop: el.scrollTop,
            bounds,
          };
          svg.setPointerCapture?.(e.pointerId);
        };
        const onMinimapPointerMove = (e: PointerEvent<SVGSVGElement>) => {
          const drag = minimapDragRef.current;
          const el = scrollRef.current;
          const svg = minimapSvgRef.current;
          if (!drag || drag.pointerId !== e.pointerId || !el || !svg) return;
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
              el.scrollWidth - el.clientWidth,
              el.scrollHeight - el.clientHeight,
            );
            el.scrollLeft = next.left;
            el.scrollTop = next.top;
          } else {
            const worldPt = minimapClientToWorld(e.clientX, e.clientY, rect, drag.bounds);
            const next = worldCenterToScroll(
              worldPt.x,
              worldPt.y,
              zoom,
              el.clientWidth,
              el.clientHeight,
              el.scrollWidth - el.clientWidth,
              el.scrollHeight - el.clientHeight,
            );
            el.scrollLeft = next.left;
            el.scrollTop = next.top;
          }
        };
        const onMinimapPointerUp = (e: PointerEvent<SVGSVGElement>) => {
          const drag = minimapDragRef.current;
          if (!drag || drag.pointerId !== e.pointerId) return;
          minimapDragRef.current = null;
          minimapSvgRef.current?.releasePointerCapture?.(e.pointerId);
        };
        return (
          <div
            data-network-minimap
            style={{
              position: "absolute",
              right: 14,
              bottom: singleSelectedNode ? 52 : 14,
              width: 188,
              border: "1px solid var(--border)",
              borderRadius: 8,
              background: "color-mix(in srgb, var(--bg-panel) 94%, transparent)",
              boxShadow: "0 4px 14px rgba(0,0,0,0.22)",
              overflow: "hidden",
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
                  data-network-minimap-fit
                  title={tr("Fit")}
                  onClick={fitToScreen}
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
                  data-network-minimap-reset
                  title="Reset network zoom"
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
                  data-network-minimap-close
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
              width="180"
              height="108"
              viewBox={`${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}`}
              preserveAspectRatio="xMidYMid meet"
              style={{ display: "block", width: "100%", height: 108, padding: 4, boxSizing: "border-box", cursor: "pointer", touchAction: "none" }}
              aria-label="Network mini-map"
              onPointerDown={onMinimapPointerDown}
              onPointerMove={onMinimapPointerMove}
              onPointerUp={onMinimapPointerUp}
              onPointerCancel={onMinimapPointerUp}
            >
              {layout.nodes.map((n) => (
                <rect
                  key={n.rowId}
                  x={n.x}
                  y={n.y}
                  width={n.w}
                  height={n.h}
                  rx={12}
                  fill={activeSelection.has(n.rowId) ? "var(--accent)" : n.critical ? "var(--danger)" : "var(--text-dim)"}
                  opacity={activeSelection.has(n.rowId) ? 0.95 : 0.5}
                />
              ))}
              <rect
                data-minimap-viewport
                x={viewportWorld.x}
                y={viewportWorld.y}
                width={viewportWorld.w}
                height={viewportWorld.h}
                fill="color-mix(in srgb, var(--accent) 12%, transparent)"
                stroke="var(--accent)"
                strokeWidth={strokeW}
                style={{ cursor: "grab" }}
              />
            </svg>
          </div>
        );
      })()}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          items={
            contextMenu.kind === "node"
              ? ([
                  { label: t("network.editCardMenu"), onClick: () => openEditCardModal(contextMenu.node.rowId) },
                  {
                    label:
                      (contextMenu.node.commentCount ?? 0) > 0
                        ? `${t("comments.title")} (${contextMenu.node.commentCount})`
                        : t("network.cardComments"),
                    onClick: () => {
                      select(contextMenu.node.rowId as never, null);
                      useRowCommentsDialogStore.getState().openForRow(contextMenu.node.rowId);
                    },
                  },
                  {
                    label: t("detail.title"),
                    onClick: () => {
                      select(contextMenu.node.rowId as never, null);
                      openPanel("detail");
                    },
                  },
                  {
                    label: t("network.connectFromHere"),
                    onClick: () => setPendingConnectFrom(contextMenu.node.rowId),
                  },
                  ...(sheet.scheduleEnabled
                    ? [
                        {
                          label:
                            viewTrace?.rowId === contextMenu.node.rowId
                              ? tr("Clear driving path trace")
                              : tr("Trace driving path"),
                          onClick: () => {
                            if (viewTrace?.rowId === contextMenu.node.rowId) {
                              setTrace(null);
                            } else {
                              select(contextMenu.node.rowId as never, null);
                              setTrace({ rowId: contextMenu.node.rowId as never, direction: "both" });
                            }
                          },
                        },
                      ]
                    : []),
                  { label: t("common.shape"), caption: true, separatorBefore: true, onClick: () => {} },
                  ...NODE_SHAPES.map((s) => ({
                    label: `${t("common.shape")}: ${t(`shape.${s}` as const)}${contextMenu.node.shape === s ? " ✓" : ""}`,
                    onClick: () =>
                      void conductor.dispatch("network.setNodeShape", {
                        rowIds: activeSelection.has(contextMenu.node.rowId)
                          ? [...activeSelection]
                          : [contextMenu.node.rowId],
                        shape: s,
                      }),
                  })),
                  { label: t("common.color"), caption: true, separatorBefore: true, onClick: () => {} },
                  ...FLOW_COLOR_SWATCHES.map((sw) => ({
                    label: `${t("common.color")}: ${sw.label}`,
                    onClick: () =>
                      void conductor.dispatch("network.setNodeColor", {
                        rowIds: activeSelection.has(contextMenu.node.rowId)
                          ? [...activeSelection]
                          : [contextMenu.node.rowId],
                        color: sw.value || null,
                      }),
                  })),
                  {
                    label: t("network.duplicateCard"),
                    separatorBefore: true,
                    onClick: () => void duplicateCard(contextMenu.node),
                  },
                  {
                    label: t("network.deleteCard"),
                    onClick: () =>
                      void deleteSelectedRowsWithNotice(
                        activeSelection.has(contextMenu.node.rowId)
                          ? [...activeSelection]
                          : [contextMenu.node.rowId],
                      ).then(() => setSelectedIds([])),
                  },
                ] satisfies ContextMenuItem[])
              : ([
                  {
                    label: t("network.newCardHere"),
                    onClick: () => void createCardAt(contextMenu.canvasPt, "card"),
                  },
                  {
                    label: `+ ${t("shape.diamond")}`,
                    onClick: () => void createCardAt(contextMenu.canvasPt, "decision"),
                  },
                  {
                    label: `+ ${t("shape.pill")}`,
                    onClick: () => void createCardAt(contextMenu.canvasPt, "milestone"),
                  },
                  {
                    label: "Auto-arrange: PDM layers",
                    separatorBefore: true,
                    onClick: () => void conductor.dispatch("network.autoArrange", { preset: "pdm" }),
                  },
                  {
                    label: "Auto-arrange: WBS Tree",
                    onClick: () => void conductor.dispatch("network.autoArrange", { preset: "tree" }),
                  },
                  {
                    label: "Auto-arrange: Status lanes",
                    onClick: () => void conductor.dispatch("network.autoArrange", { preset: "status" }),
                  },
                  {
                    label: "Fit to screen",
                    separatorBefore: true,
                    onClick: fitToScreen,
                  },
                  {
                    label: "Reset zoom (100%)",
                    onClick: () => setZoom(1),
                  },
                  {
                    label: snapToGrid ? "Turn Grid Snap Off" : "Turn Grid Snap On",
                    onClick: () => void conductor.dispatch("network.setRouting", { snapToGrid: !snapToGrid }),
                  },
                ] satisfies ContextMenuItem[])
          }
        />
      )}

      {editModal && (
        <Dialog
          title={t("network.editCardTitle")}
          confirmLabel={t("common.save")}
          onCancel={() => setEditModal(null)}
          onConfirm={() => {
            const writes: { rowId: string; columnId: string; value: unknown }[] = [];
            if (primaryCol && editModal.name.trim()) {
              writes.push({ rowId: editModal.rowId, columnId: String(primaryCol.id), value: editModal.name.trim() });
            }
            if (statusCol) {
              writes.push({ rowId: editModal.rowId, columnId: String(statusCol.id), value: editModal.status });
            }
            if (sheet.scheduleEnabled && durCol && editModal.duration.trim() !== "") {
              const num = Number(editModal.duration);
              writes.push({
                rowId: editModal.rowId,
                columnId: String(durCol.id),
                value: Number.isFinite(num) ? num : editModal.duration.trim(),
              });
            }
            if (writes.length > 0) useSheetStore.getState().setCells(writes as never);
            void conductor.dispatch("network.setNodeShape", { rowIds: [editModal.rowId], shape: editModal.shape });
            void conductor.dispatch("network.setNodeColor", {
              rowIds: [editModal.rowId],
              color: editModal.color || null,
            });
            setEditModal(null);
          }}
        >
          <div style={{ display: "grid", gap: 8 }}>
            <DialogField label={t("common.title")}>
              <input
                type="text"
                aria-label={t("common.title")}
                value={editModal.name}
                onChange={(e) => setEditModal((m) => (m ? { ...m, name: e.target.value } : null))}
                style={{ width: "100%" }}
              />
            </DialogField>
            {statusCol && (
              <DialogField label={statusCol.name}>
                {statusCol.type === "dropdown" && Array.isArray((statusCol.options as { values?: string[] } | undefined)?.values) ? (
                  <Select
                    ariaLabel={statusCol.name}
                    value={editModal.status}
                    options={[
                      { value: "", label: "—" },
                      ...((statusCol.options as { values: string[] }).values).map((v) => ({ value: v, label: v })),
                    ]}
                    onChange={(v) => setEditModal((m) => (m ? { ...m, status: v } : null))}
                  />
                ) : (
                  <input
                    type="text"
                    aria-label={statusCol.name}
                    value={editModal.status}
                    onChange={(e) => setEditModal((m) => (m ? { ...m, status: e.target.value } : null))}
                  />
                )}
              </DialogField>
            )}
            {sheet.scheduleEnabled && durCol && (
              <DialogField label="Duration (days)">
                <input
                  type="text"
                  aria-label="Duration"
                  value={editModal.duration}
                  onChange={(e) => setEditModal((m) => (m ? { ...m, duration: e.target.value } : null))}
                />
              </DialogField>
            )}
            <DialogField label={t("common.shape")}>
              <Select
                ariaLabel={t("common.shape")}
                value={editModal.shape}
                options={NODE_SHAPES.map((s) => ({ value: s, label: t(`shape.${s}` as const) }))}
                onChange={(s) => setEditModal((m) => (m ? { ...m, shape: s } : null))}
              />
            </DialogField>
            <DialogField label={t("common.color")}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {FLOW_COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw.label}
                    type="button"
                    aria-label={`Color ${sw.label}`}
                    aria-pressed={editModal.color === sw.value}
                    onClick={() => setEditModal((m) => (m ? { ...m, color: sw.value } : null))}
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: "50%",
                      padding: 0,
                      background: sw.value || "var(--bg-app)",
                      border: editModal.color === sw.value ? "2px solid var(--text)" : "1px solid var(--border)",
                    }}
                  />
                ))}
              </div>
            </DialogField>
            <div style={{ display: "flex", gap: 8, paddingTop: 4 }}>
              <button
                type="button"
                className="tool"
                onClick={() => {
                  const id = editModal.rowId;
                  setEditModal(null);
                  useRowCommentsDialogStore.getState().openForRow(id);
                }}
              >
                {t("comments.title")} ({commentCounts.get(editModal.rowId) ?? 0})…
              </button>
              <button
                type="button"
                className="tool"
                onClick={() => {
                  select(editModal.rowId as never, null);
                  setEditModal(null);
                  openPanel("detail");
                }}
              >
                {t("detail.title")}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
