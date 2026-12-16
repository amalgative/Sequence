import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Select } from "../../common/Select";
import { conductor } from "../../conductor/actions";
import {
  alignNodePositions,
  defaultNetworkCanvas,
  distributeNodePositions,
  FLOW_EDGE_STYLES,
  NETWORK_MODES,
  snapPoint,
  type AlignEdge,
  type FlowEdgeStyle,
  type NetworkMode,
  type NodePosition,
} from "../../model/networkCanvas";
import { RELATIONSHIP_TYPES, type RelationshipType } from "../../model";
import { useSettingsStore } from "../../state/settingsStore";
import { useSheetStore } from "../../store/sheetStore";
import { deleteSelectedRowsWithNotice } from "../deleteSelectedItem";
import {
  buildNetworkLayout,
  buildNetworkSvg,
  buildProjectNetworkLayout,
  edgeSvgPath,
  nextNetworkNodeId,
  NODE_WIDTH,
  type NetworkEdge,
  type ProjectNetworkLayout,
} from "./networkLayout";

export type NetworkSaveFn = (
  kind: "svg" | "png",
  defaultName: string,
  data: string | Blob,
  mime: string,
) => Promise<unknown> | void;

const MODE_LABELS: Record<NetworkMode, string> = {
  schedule: "Schedule (CPM)",
  flow: "Flowchart",
  hierarchy: "Hierarchy (WBS)",
  hybrid: "Hybrid (CPM + Flow)",
};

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

  const canvasCfg = sheet.networkLayout ?? DEFAULT_CANVAS;
  const mode = canvasCfg.mode;
  const routing = canvasCfg.routing;
  const snapToGrid = canvasCfg.snapToGrid;

  const [zoom, setZoom] = useState(1);
  const [criticalOnly, setCriticalOnly] = useState(false);
  const [includeSummaries, setIncludeSummaries] = useState(false);
  const [allSheets, setAllSheets] = useState(false);
  const [showStatusLanes, setShowStatusLanes] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [dragMove, setDragMove] = useState<DragMoveState | null>(null);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);
  const [linkDrag, setLinkDrag] = useState<LinkDragState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [scrollViewport, setScrollViewport] = useState({ left: 0, top: 0, width: 640, height: 420 });
  const [schedDraft, setSchedDraft] = useState<{ type: RelationshipType; lagDays: number }>({ type: "FS", lagDays: 0 });
  const [flowDraft, setFlowDraft] = useState<{ style: FlowEdgeStyle; label: string; color: string }>({
    style: "solid",
    label: "",
    color: "",
  });

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const mergedPositions = useMemo(
    () => (dragMove?.moved ? { ...canvasCfg.positions, ...dragMove.preview } : canvasCfg.positions),
    [canvasCfg.positions, dragMove],
  );

  const layout = useMemo(() => {
    const opts = {
      criticalOnly,
      includeSummaries: mode === "hierarchy" ? true : includeSummaries,
      search,
      mode,
      routing,
      positions: mergedPositions,
      flowEdges: canvasCfg.flowEdges,
      nodeColors: canvasCfg.nodeColors,
    };
    if (allSheets && sheets.length > 1) {
      return buildProjectNetworkLayout(sheets, String(sheet.id), derived, opts);
    }
    return buildNetworkLayout(sheet, derived, opts);
  }, [sheet, sheets, allSheets, derived, criticalOnly, includeSummaries, search, mode, routing, mergedPositions, canvasCfg.flowEdges, canvasCfg.nodeColors]);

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
      setSchedDraft({ type: rel, lagDays: selectedEdge.lagDays });
    } else if (selectedEdge.kind === "flow") {
      setFlowDraft({
        style: selectedEdge.style ?? "solid",
        label: selectedEdge.label ?? "",
        color: selectedEdge.color ?? "",
      });
    }
  }, [selectedEdge?.id]);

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

  const fitToScreen = () => {
    const el = scrollRef.current;
    if (!el || layout.width <= 0 || layout.height <= 0) return;
    const w = Math.max(240, el.clientWidth);
    const h = Math.max(180, el.clientHeight);
    const ratio = Math.min((w - 24) / layout.width, (h - 24) / layout.height);
    setZoom(Math.max(0.35, Math.min(1.5, Math.round(ratio * 100) / 100)));
  };

  const themeKind = (): "dark" | "light" =>
    useSettingsStore.getState().settings.theme.preset === "light" ? "light" : "dark";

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
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 10px",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
          flexWrap: "wrap",
          fontSize: 12,
        }}
      >
        <strong style={{ marginRight: 2 }}>Network</strong>
        <Select
          ariaLabel="Network connection mode"
          value={mode}
          options={NETWORK_MODES.map((m) => ({ value: m, label: MODE_LABELS[m] }))}
          onChange={(nextMode: NetworkMode) => void conductor.dispatch("network.setMode", { mode: nextMode })}
        />
        <button
          type="button"
          className="tool"
          aria-pressed={routing === "orthogonal"}
          onClick={() =>
            void conductor.dispatch("network.setRouting", {
              routing: routing === "curved" ? "orthogonal" : "curved",
            })
          }
          title="Switch between curved Bezier and 90-degree elbow connectors"
        >
          {routing === "orthogonal" ? "Routing: Elbow" : "Routing: Curved"}
        </button>
        <button
          type="button"
          className="tool"
          aria-pressed={snapToGrid}
          onClick={() => void conductor.dispatch("network.setRouting", { snapToGrid: !snapToGrid })}
          style={{
            borderColor: snapToGrid ? "var(--accent)" : undefined,
            color: snapToGrid ? "var(--accent)" : undefined,
          }}
        >
          Snap 20px
        </button>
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
        <input
          type="search"
          aria-label="Filter network nodes"
          placeholder="Filter tasks…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            background: "var(--bg-input, var(--bg-app))",
            border: "1px solid var(--border)",
            borderRadius: 4,
            color: "var(--text)",
            padding: "3px 8px",
            fontSize: 11,
            width: 135,
          }}
        />
        <button
          type="button"
          className="tool"
          aria-pressed={criticalOnly}
          onClick={() => setCriticalOnly((v) => !v)}
          style={{
            borderColor: criticalOnly ? "var(--danger)" : undefined,
            color: criticalOnly ? "var(--danger)" : undefined,
          }}
        >
          Critical only
        </button>
        <button
          type="button"
          className="tool"
          aria-pressed={includeSummaries}
          onClick={() => setIncludeSummaries((v) => !v)}
          style={{
            borderColor: includeSummaries ? "var(--accent)" : undefined,
            color: includeSummaries ? "var(--accent)" : undefined,
          }}
        >
          Summaries
        </button>
        {sheets.length > 1 && (
          <button
            type="button"
            className="tool"
            aria-pressed={allSheets}
            onClick={() => setAllSheets((v) => !v)}
            style={{
              borderColor: allSheets ? "var(--accent)" : undefined,
              color: allSheets ? "var(--accent)" : undefined,
            }}
          >
            All sheets
          </button>
        )}
        <button
          type="button"
          className="tool"
          aria-pressed={showStatusLanes}
          onClick={() => setShowStatusLanes((v) => !v)}
          style={{
            borderColor: showStatusLanes ? "var(--accent)" : undefined,
            color: showStatusLanes ? "var(--accent)" : undefined,
          }}
        >
          Status lanes
        </button>

        {!allSheets && activeSelection.size >= 1 && (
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
                }}
              />
            ))}
          </div>
        )}

        {activeSelection.size >= 2 && (
          <div data-network-align-bar style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
            <span style={{ color: "var(--text-dim)", fontSize: 10 }}>Align:</span>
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
              <button key={edge} type="button" className="tool" title={tip} aria-label={tip} onClick={() => applyAlign(edge)}>
                {short}
              </button>
            ))}
            {activeSelection.size >= 3 && (
              <>
                <button type="button" className="tool" title="Distribute horizontally" aria-label="Distribute horizontally" onClick={() => applyDistribute("horizontal")}>
                  Dist H
                </button>
                <button type="button" className="tool" title="Distribute vertically" aria-label="Distribute vertically" onClick={() => applyDistribute("vertical")}>
                  Dist V
                </button>
              </>
            )}
          </div>
        )}

        <span style={{ flex: "1 1 auto" }} />
        <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
          {layout.nodes.length} nodes · {layout.edges.length} links
          {layout.cycleCount > 0 ? ` · ⚠ ${layout.cycleCount} cycle(s)` : ""}
        </span>
        <button type="button" className="tool" aria-label="Zoom out network" onClick={() => setZoom((z) => Math.max(0.35, Math.round((z - 0.15) * 100) / 100))}>
          −
        </button>
        <button
          type="button"
          className="tool"
          title="Reset network zoom"
          aria-label={`${Math.round(zoom * 100)}% — Reset network zoom`}
          onClick={() => setZoom(1)}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" className="tool" aria-label="Zoom in network" onClick={() => setZoom((z) => Math.min(1.8, Math.round((z + 0.15) * 100) / 100))}>
          +
        </button>
        <button type="button" className="tool" aria-label="Fit network to screen" onClick={fitToScreen}>
          Fit
        </button>
        <button type="button" className="tool" aria-label="Export network as SVG" disabled={layout.nodes.length === 0} onClick={exportSvg}>
          SVG
        </button>
        <button type="button" className="tool" aria-label="Export network as PNG" disabled={layout.nodes.length === 0} onClick={exportPng}>
          PNG
        </button>
      </div>

      {notice && (
        <div role="status" style={{ padding: "4px 10px", fontSize: 11, borderBottom: "1px solid var(--border)", color: "var(--danger)", background: "var(--bg-panel)", display: "flex", alignItems: "center", gap: 8 }}>
          <span>{notice}</span>
          <button type="button" className="tool" onClick={() => setNotice(null)}>
            Dismiss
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
          setSelectedEdgeId(null);
          const pt = toCanvasCoords(e.clientX, e.clientY);
          setMarquee({ startX: pt.x, startY: pt.y, currentX: pt.x, currentY: pt.y });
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
              <svg
                width={layout.width}
                height={layout.height}
                style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
              >
                <defs>
                  <marker id="net-arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
                    <path d="M0,0 L8,3 L0,6 Z" fill="var(--text-dim)" />
                  </marker>
                  <marker id="net-arrow-crit" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
                    <path d="M0,0 L8,3 L0,6 Z" fill="var(--danger)" />
                  </marker>
                  <marker id="net-arrow-sel" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
                    <path d="M0,0 L8,3 L0,6 Z" fill="var(--accent)" />
                  </marker>
                </defs>
                {layout.edges.map((e) => {
                  const isEdgeSel = selectedEdgeId === e.id;
                  const touchesSelection =
                    isEdgeSel ||
                    (selectedId !== null && (e.fromRowId === selectedId || e.toRowId === selectedId));
                  const stroke =
                    e.color ??
                    (touchesSelection ? "var(--accent)" : e.critical ? "var(--danger)" : "var(--border)");
                  const markerEnd = touchesSelection
                    ? "url(#net-arrow-sel)"
                    : e.critical
                      ? "url(#net-arrow-crit)"
                      : "url(#net-arrow)";
                  const markerStart = e.style === "bidirectional" ? markerEnd : undefined;
                  const dash =
                    e.crossSheet
                      ? "6 3"
                      : e.style === "dashed"
                        ? "6 4"
                        : e.style === "decision"
                          ? "3 3"
                          : undefined;
                  const pathD = edgeSvgPath(e, routing);
                  const edgeLabel =
                    e.label ||
                    (e.kind === "schedule" && (e.type !== "FS" || e.lagDays !== 0)
                      ? `${e.type}${e.lagDays ? (e.lagDays > 0 ? `+${e.lagDays}d` : `${e.lagDays}d`) : ""}`
                      : "");
                  return (
                    <g key={e.id}>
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
                        strokeWidth={isEdgeSel ? 3 : touchesSelection || e.driving || e.critical || e.kind === "flow" ? 2 : 1.35}
                        strokeDasharray={dash}
                        markerStart={markerStart}
                        markerEnd={markerEnd}
                      />
                      {edgeLabel && (
                        <text
                          x={(e.x1 + e.x2) / 2}
                          y={(e.y1 + e.y2) / 2 - 6}
                          fontSize={10}
                          textAnchor="middle"
                          fill="var(--text-dim)"
                        >
                          {edgeLabel}
                        </text>
                      )}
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
                const borderColor = isSelected
                  ? "var(--accent)"
                  : node.nodeColor
                    ? node.nodeColor
                    : node.critical
                      ? "var(--danger)"
                      : "var(--border)";
                const nodeKey = node.sheetId ? `${node.sheetId}::${node.rowId}` : node.rowId;
                return (
                  <div
                    key={nodeKey}
                    data-network-node={node.rowId}
                    role="group"
                    aria-label={`${node.code} ${node.name}`}
                    style={{
                      position: "absolute",
                      left: node.x,
                      top: node.y,
                      width: node.w,
                      height: node.h,
                    }}
                  >
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onPointerDown={(e) => {
                        if (isOtherSheet || e.button !== 0) return;
                        e.stopPropagation();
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
                        width: "100%",
                        height: "100%",
                        textAlign: "left",
                        padding: "7px 10px",
                        boxSizing: "border-box",
                        borderRadius: node.role === "milestone" ? 12 : 5,
                        borderTop: node.nodeColor ? `4px solid ${node.nodeColor}` : `${isSelected ? 2 : 1}px solid ${borderColor}`,
                        borderRight: `${isSelected ? 2 : 1}px solid ${borderColor}`,
                        borderBottom: `${isSelected ? 2 : 1}px solid ${borderColor}`,
                        borderLeft: `${isSelected ? 2 : 1}px solid ${borderColor}`,
                        background: "var(--bg-panel)",
                        color: "var(--text)",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        cursor: isOtherSheet ? "pointer" : dragMove?.anchorRowId === node.rowId && dragMove.moved ? "grabbing" : "grab",
                        userSelect: "none",
                        boxShadow: isSelected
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
                      {(node.tags?.length || node.checklist) ? (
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

      {layout.nodes.length >= 4 && (
        <div
          data-network-minimap
          style={{
            position: "absolute",
            right: 14,
            bottom: 14,
            width: 168,
            height: 108,
            border: "1px solid var(--border)",
            borderRadius: 6,
            background: "color-mix(in srgb, var(--bg-panel) 92%, transparent)",
            padding: 4,
            boxShadow: "0 4px 12px rgba(0,0,0,0.22)",
          }}
        >
          <svg
            width="160"
            height="100"
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            style={{ width: "100%", height: "100%", cursor: "pointer" }}
            aria-label="Network mini-map"
            onClick={(e) => {
              const el = scrollRef.current;
              if (!el) return;
              const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
              const rx = (e.clientX - rect.left) / rect.width;
              const ry = (e.clientY - rect.top) / rect.height;
              el.scrollTo({
                left: Math.max(0, rx * layout.width * zoom - el.clientWidth / 2),
                top: Math.max(0, ry * layout.height * zoom - el.clientHeight / 2),
                behavior: "smooth",
              });
            }}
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
                opacity={activeSelection.has(n.rowId) ? 0.95 : 0.45}
              />
            ))}
            <rect
              x={scrollViewport.left / zoom}
              y={scrollViewport.top / zoom}
              width={scrollViewport.width / zoom}
              height={scrollViewport.height / zoom}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={18}
            />
          </svg>
        </div>
      )}
    </div>
  );
}
