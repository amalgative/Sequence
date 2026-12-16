import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useSettingsStore } from "../../state/settingsStore";
import { buildNetworkLayout, buildNetworkSvg, nextNetworkNodeId } from "./networkLayout";

export type NetworkSaveFn = (
  kind: "svg" | "png",
  defaultName: string,
  data: string | Blob,
  mime: string,
) => Promise<unknown> | void;

/**
 * Interactive PDM / PERT Network Diagram (`network-diagram`).
 *
 * Draws tasks, milestones, and optional summaries stacked by topological logic
 * depth alongside Bezier predecessor links, critical-path highlighting, and
 * synced row selection. Uses only theme custom properties and no inline z-index.
 */
export function NetworkView({ save }: { save?: NetworkSaveFn } = {}) {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selectedRowId = useSheetStore((s) => s.selection.rowId);
  const select = useSheetStore((s) => s.select);

  const [zoom, setZoom] = useState(1);
  const [criticalOnly, setCriticalOnly] = useState(false);
  const [includeSummaries, setIncludeSummaries] = useState(false);
  const [search, setSearch] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const layout = useMemo(
    () => buildNetworkLayout(sheet, derived, { criticalOnly, includeSummaries, search }),
    [sheet, derived, criticalOnly, includeSummaries, search],
  );

  const selectedId = selectedRowId ? String(selectedRowId) : null;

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
    });
    void save?.("svg", "network-diagram.svg", svg, "image/svg+xml;charset=utf-8");
  };

  const exportPng = () => {
    const svg = buildNetworkSvg(layout, {
      theme: themeKind(),
      selectedRowId: selectedId,
      title: `${sheet.name || "Schedule"} — Network Diagram`,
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

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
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

  return (
    <div
      data-testid="network-view"
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        background: "var(--bg-app)",
        color: "var(--text)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "6px 10px",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
          flexWrap: "wrap",
          fontSize: 12,
        }}
      >
        <strong style={{ marginRight: 4 }}>Network Diagram (PDM)</strong>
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
            width: 160,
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
        <span style={{ flex: "1 1 auto" }} />
        <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
          {layout.nodes.length} nodes · {layout.edges.length} links
          {layout.cycleCount > 0 ? ` · ⚠ ${layout.cycleCount} cycle(s)` : ""}
        </span>
        <button
          type="button"
          className="tool"
          aria-label="Zoom out network"
          onClick={() => setZoom((z) => Math.max(0.35, Math.round((z - 0.15) * 100) / 100))}
        >
          −
        </button>
        <button
          type="button"
          className="tool"
          aria-label="Reset network zoom"
          onClick={() => setZoom(1)}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          className="tool"
          aria-label="Zoom in network"
          onClick={() => setZoom((z) => Math.min(1.8, Math.round((z + 0.15) * 100) / 100))}
        >
          +
        </button>
        <button
          type="button"
          className="tool"
          aria-label="Fit network to screen"
          onClick={fitToScreen}
        >
          Fit
        </button>
        <button
          type="button"
          className="tool"
          aria-label="Export network as SVG"
          disabled={layout.nodes.length === 0}
          onClick={exportSvg}
        >
          SVG
        </button>
        <button
          type="button"
          className="tool"
          aria-label="Export network as PNG"
          disabled={layout.nodes.length === 0}
          onClick={exportPng}
        >
          PNG
        </button>
      </div>

      <div
        ref={scrollRef}
        tabIndex={0}
        onKeyDown={handleKeyDown}
        aria-label="Network diagram canvas"
        style={{ flex: "1 1 auto", minHeight: 0, overflow: "auto", position: "relative", outline: "none" }}
      >
        {!sheet.scheduleEnabled ? (
          <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 12 }}>
            Turn scheduling on for this sheet to compute logic links and dates for the network diagram.
          </div>
        ) : layout.nodes.length === 0 ? (
          <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 12 }}>
            No tasks match the active filter.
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
                  const touchesSelection =
                    selectedId !== null && (e.fromRowId === selectedId || e.toRowId === selectedId);
                  const stroke = touchesSelection
                    ? "var(--accent)"
                    : e.critical
                      ? "var(--danger)"
                      : "var(--border)";
                  const markerEnd = touchesSelection
                    ? "url(#net-arrow-sel)"
                    : e.critical
                      ? "url(#net-arrow-crit)"
                      : "url(#net-arrow)";
                  const dx = Math.max(24, (e.x2 - e.x1) * 0.45);
                  const pathD = `M ${e.x1} ${e.y1} C ${e.x1 + dx} ${e.y1}, ${e.x2 - dx} ${e.y2}, ${e.x2} ${e.y2}`;
                  const lagText =
                    e.type !== "FS" || e.lagDays !== 0
                      ? `${e.type}${e.lagDays ? (e.lagDays > 0 ? `+${e.lagDays}d` : `${e.lagDays}d`) : ""}`
                      : "";
                  return (
                    <g key={e.id}>
                      <path
                        d={pathD}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={touchesSelection || e.driving || e.critical ? 2 : 1.25}
                        markerEnd={markerEnd}
                      />
                      {lagText && (
                        <text
                          x={(e.x1 + e.x2) / 2}
                          y={(e.y1 + e.y2) / 2 - 4}
                          fontSize={10}
                          textAnchor="middle"
                          fill="var(--text-dim)"
                        >
                          {lagText}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>

              {layout.nodes.map((node) => {
                const isSelected = selectedId === node.rowId;
                const borderColor = isSelected
                  ? "var(--accent)"
                  : node.critical
                    ? "var(--danger)"
                    : "var(--border)";
                return (
                  <button
                    key={node.rowId}
                    type="button"
                    data-network-node={node.rowId}
                    aria-pressed={isSelected}
                    onClick={() => select(node.rowId as never, null)}
                    style={{
                      position: "absolute",
                      left: node.x,
                      top: node.y,
                      width: node.w,
                      height: node.h,
                      textAlign: "left",
                      padding: "7px 9px",
                      borderRadius: node.role === "milestone" ? 12 : 5,
                      border: `${isSelected ? 2 : 1}px solid ${borderColor}`,
                      background: "var(--bg-panel)",
                      color: "var(--text)",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      cursor: "pointer",
                      boxShadow: isSelected ? "0 0 0 2px color-mix(in srgb, var(--accent) 28%, transparent)" : undefined,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 10, color: "var(--text-dim)" }}>
                      <span>{node.code || node.role}</span>
                      <span>
                        {node.role === "milestone" ? "Milestone" : `${node.durationDays}d`} · {node.percentComplete}%
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={node.name}
                    >
                      {node.name}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 10, color: "var(--text-dim)" }}>
                      <span>{node.start && node.finish ? `${node.start} → ${node.finish}` : "Unscheduled"}</span>
                      <span style={{ color: node.critical ? "var(--danger)" : "var(--text-dim)" }}>
                        TF {node.totalFloat ?? "—"}d
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
