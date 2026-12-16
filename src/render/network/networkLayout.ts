/**
 * Pure PDM / PERT Network Diagram layout builder (`network-diagram`).
 *
 * Reads engine dates and float from `derived` (`plan.md` A5: display computes
 * no dates of its own) and arranges task cards into cycle-safe topological
 * layers left-to-right.
 */

import { findSystemColumn, type Sheet } from "../../model";
import { checklistProgress } from "../../model/checklist";
import { dropdownColorFor, isMultiSelectDropdown, parseMultiDropdown } from "../../model/dropdownValues";
import { readLinks } from "../../model/predecessorCell";
import { arrange } from "../../model/arrange";
import { rowLabel } from "../../model/rowLabel";
import type { FlowEdge, FlowEdgeStyle, NetworkMode, NetworkRouting, NodePosition } from "../../model/networkCanvas";
import type { ScheduleResult } from "../../engine/schedule/types";

export const NODE_WIDTH = 220;
export const NODE_HEIGHT = 96;
export const LAYER_GAP_X = 72;
export const NODE_GAP_Y = 24;
export const PAD_X = 32;
export const PAD_Y = 32;

export interface NetworkNode {
  readonly rowId: string;
  readonly code: string;
  readonly name: string;
  readonly role: "task" | "summary" | "milestone" | "hammock";
  readonly start: string;
  readonly finish: string;
  readonly durationDays: number;
  readonly totalFloat: number | null;
  readonly freeFloat: number | null;
  readonly percentComplete: number;
  readonly critical: boolean;
  readonly layer: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly tags?: readonly { label: string; color?: string }[];
  readonly checklist?: { done: number; total: number } | null;
  readonly sheetId?: string;
  readonly sheetName?: string;
  readonly nodeColor?: string;
  readonly statusGroup?: string;
}

export interface NetworkEdge {
  readonly id: string;
  readonly kind: "schedule" | "flow" | "hierarchy";
  readonly fromRowId: string;
  readonly toRowId: string;
  readonly type: string;
  readonly lagDays: number;
  readonly driving: boolean;
  readonly critical: boolean;
  readonly crossSheet?: boolean;
  readonly flowEdgeId?: string;
  readonly style?: FlowEdgeStyle;
  readonly label?: string;
  readonly color?: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface NetworkLayout {
  readonly nodes: readonly NetworkNode[];
  readonly edges: readonly NetworkEdge[];
  readonly width: number;
  readonly height: number;
  readonly criticalCount: number;
  readonly cycleCount: number;
}

export interface NetworkLayoutOptions {
  readonly criticalOnly?: boolean;
  readonly includeSummaries?: boolean;
  readonly search?: string;
  readonly mode?: NetworkMode;
  readonly routing?: NetworkRouting;
  readonly positions?: Readonly<Record<string, NodePosition>>;
  readonly flowEdges?: readonly FlowEdge[];
  readonly nodeColors?: Readonly<Record<string, string>>;
}

/** Build an SVG path `d` string for an edge using either `curved` Bezier or `orthogonal` 90° elbow routing. */
export function edgeSvgPath(
  edge: Pick<NetworkEdge, "x1" | "y1" | "x2" | "y2">,
  routing: NetworkRouting = "curved",
): string {
  const { x1, y1, x2, y2 } = edge;
  if (routing === "orthogonal") {
    if (x2 >= x1 + 16) {
      const midX = Math.round((x1 + x2) / 2);
      return `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
    }
    const offset = 24;
    const midY = Math.round((y1 + y2) / 2);
    return `M ${x1} ${y1} L ${x1 + offset} ${y1} L ${x1 + offset} ${midY} L ${x2 - offset} ${midY} L ${x2 - offset} ${y2} L ${x2} ${y2}`;
  }
  const dx = Math.max(28, Math.abs(x2 - x1) * 0.45);
  const c1x = x2 >= x1 ? x1 + dx : x1 - dx;
  const c2x = x2 >= x1 ? x2 - dx : x2 + dx;
  return `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
}

function edgeEndpoints(fromNode: NetworkNode, toNode: NetworkNode): { x1: number; y1: number; x2: number; y2: number } {
  const fromCenterX = fromNode.x + fromNode.w / 2;
  const toCenterX = toNode.x + toNode.w / 2;
  const fromCenterY = fromNode.y + fromNode.h / 2;
  const toCenterY = toNode.y + toNode.h / 2;
  if (toNode.x >= fromNode.x + fromNode.w - 16) {
    return { x1: fromNode.x + fromNode.w, y1: fromCenterY, x2: toNode.x, y2: toCenterY };
  }
  if (fromNode.x >= toNode.x + toNode.w - 16) {
    return { x1: fromNode.x, y1: fromCenterY, x2: toNode.x + toNode.w, y2: toCenterY };
  }
  if (toCenterY >= fromCenterY) {
    return { x1: fromCenterX, y1: fromNode.y + fromNode.h, x2: toCenterX, y2: toNode.y };
  }
  return { x1: fromCenterX, y1: fromNode.y, x2: toCenterX, y2: toNode.y + toNode.h };
}

export function buildNetworkLayout(
  sheet: Sheet,
  derived: ScheduleResult | null,
  opts: NetworkLayoutOptions = {},
): NetworkLayout {
  const mode: NetworkMode = opts.mode ?? "schedule";
  const includeSummaries = opts.includeSummaries ?? mode === "hierarchy";
  const arranged = arrange(sheet);
  const predCol = findSystemColumn(sheet.columns, "predecessors");
  const durCol = findSystemColumn(sheet.columns, "duration");
  const pctCol = findSystemColumn(sheet.columns, "percentCompleteDuration");
  const tagsCol =
    sheet.columns.find((c) => c.type === "dropdown" && isMultiSelectDropdown(c)) ??
    sheet.columns.find((c) => c.type === "dropdown" && c.name.toLowerCase().includes("tag"));
  const rowNumById = new Map(sheet.rows.map((r, i) => [String(r.id), i + 1]));
  const codeOf = (a: (typeof arranged)[number]): string => `#${rowNumById.get(String(a.row.id)) ?? ""}`;
  const q = opts.search?.trim().toLowerCase() ?? "";

  const candidates = arranged.filter((a) => {
    const t = derived?.tasks.get(a.row.id);
    const role = t?.role ?? (a.hasChildren ? "summary" : "task");
    if (!includeSummaries && role === "summary") return false;
    if (opts.criticalOnly && !t?.critical) return false;
    if (q) {
      const label = rowLabel([a.row], sheet.columns, String(a.row.id)).toLowerCase();
      const code = codeOf(a).toLowerCase();
      if (!label.includes(q) && !code.includes(q)) return false;
    }
    return true;
  });

  const keepIds = new Set(candidates.map((a) => String(a.row.id)));
  const predsByRow = new Map<string, { from: string; type: string; lagDays: number }[]>();
  const succsByRow = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const a of candidates) {
    const id = String(a.row.id);
    predsByRow.set(id, []);
    succsByRow.set(id, []);
    inDegree.set(id, 0);
  }

  if (mode === "schedule" || mode === "hybrid") {
    for (const a of candidates) {
      const toId = String(a.row.id);
      const links = predCol ? readLinks(a.row.cells[predCol.id]) : [];
      const seenFrom = new Set<string>();
      for (const l of links) {
        if (l.from === toId || !keepIds.has(l.from) || seenFrom.has(l.from)) continue;
        seenFrom.add(l.from);
        predsByRow.get(toId)!.push({ from: l.from, type: l.type, lagDays: l.lagDays });
        succsByRow.get(l.from)!.push(toId);
        inDegree.set(toId, (inDegree.get(toId) ?? 0) + 1);
      }
    }
  } else if (mode === "hierarchy") {
    for (const a of candidates) {
      const toId = String(a.row.id);
      const pid = a.row.parentId ? String(a.row.parentId) : null;
      if (pid && keepIds.has(pid) && pid !== toId) {
        predsByRow.get(toId)!.push({ from: pid, type: "WBS", lagDays: 0 });
        succsByRow.get(pid)!.push(toId);
        inDegree.set(toId, (inDegree.get(toId) ?? 0) + 1);
      }
    }
  } else if (mode === "flow") {
    const seenEdge = new Set<string>();
    for (const fe of opts.flowEdges ?? []) {
      if (fe.fromRowId === fe.toRowId || !keepIds.has(fe.fromRowId) || !keepIds.has(fe.toRowId)) continue;
      const key = `${fe.fromRowId}->${fe.toRowId}`;
      if (seenEdge.has(key)) continue;
      seenEdge.add(key);
      predsByRow.get(fe.toRowId)!.push({ from: fe.fromRowId, type: "FLOW", lagDays: 0 });
      succsByRow.get(fe.fromRowId)!.push(fe.toRowId);
      inDegree.set(fe.toRowId, (inDegree.get(fe.toRowId) ?? 0) + 1);
    }
  }

  // Kahn longest-path layering; any cycle nodes fall safely into maxLayer + 1 without looping.
  const layerOf = new Map<string, number>();
  const queue: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) {
      queue.push(id);
      layerOf.set(id, 0);
    }
  }

  let head = 0;
  let maxLayer = 0;
  while (head < queue.length) {
    const cur = queue[head++]!;
    const curLayer = layerOf.get(cur) ?? 0;
    if (curLayer > maxLayer) maxLayer = curLayer;
    for (const next of succsByRow.get(cur) ?? []) {
      const candidateLayer = curLayer + 1;
      if ((layerOf.get(next) ?? 0) < candidateLayer) {
        layerOf.set(next, candidateLayer);
      }
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  for (const a of candidates) {
    const id = String(a.row.id);
    if (!layerOf.has(id)) {
      maxLayer += 1;
      layerOf.set(id, maxLayer);
    }
  }

  // Group nodes per layer preserving arranged row order for clean reading top-to-bottom.
  const byLayer = new Map<number, typeof candidates>();
  for (const a of candidates) {
    const l = layerOf.get(String(a.row.id)) ?? 0;
    const list = byLayer.get(l);
    if (list) list.push(a);
    else byLayer.set(l, [a]);
  }

  const nodes: NetworkNode[] = [];
  const nodeById = new Map<string, NetworkNode>();
  let maxBottom = PAD_Y * 2;
  let maxRight = PAD_X * 2;
  let criticalCount = 0;

  const sortedLayers = [...byLayer.keys()].sort((a, b) => a - b);
  for (const layer of sortedLayers) {
    const group = byLayer.get(layer) ?? [];
    for (let idx = 0; idx < group.length; idx++) {
      const a = group[idx]!;
      const t = derived?.tasks.get(a.row.id);
      const role = t?.role ?? (a.hasChildren ? "summary" : "task");
      const rawPct = pctCol ? Number(a.row.cells[pctCol.id]) : NaN;
      const pct = Number.isFinite(rawPct)
        ? Math.round((rawPct <= 1 ? rawPct * 100 : rawPct))
        : t?.status === "complete"
          ? 100
          : 0;
      const durVal = durCol ? a.row.cells[durCol.id] : undefined;
      const durationDays = t
        ? Math.max(0, t.finishDay - t.startDay + (t.role === "milestone" ? 0 : 1))
        : typeof durVal === "number"
          ? durVal
          : 0;
      const critical = Boolean(t?.critical);
      if (critical && role !== "summary") criticalCount += 1;

      const autoX = PAD_X + layer * (NODE_WIDTH + LAYER_GAP_X);
      const autoY = PAD_Y + idx * (NODE_HEIGHT + NODE_GAP_Y);
      const customPos = opts.positions?.[String(a.row.id)];
      const x = customPos ? Math.max(16, Math.round(customPos.x)) : autoX;
      const y = customPos ? Math.max(16, Math.round(customPos.y)) : autoY;

      let tags: { label: string; color?: string }[] | undefined;
      if (tagsCol) {
        const rawTags = String(a.row.cells[tagsCol.id] ?? "").trim();
        if (rawTags) {
          tags = parseMultiDropdown(rawTags).map((label) => {
            const color = dropdownColorFor(tagsCol, label);
            return color ? { label, color } : { label };
          });
        }
      }
      const checklist = checklistProgress(sheet.checklists?.[String(a.row.id)]);
      const statusCol = sheet.columns.find((c) => c.type === "dropdown" || c.type === "contact" || c.type === "symbol");
      const statusGroup = statusCol ? String(a.row.cells[statusCol.id] ?? "").trim() || "Uncategorized" : "Uncategorized";
      const nodeColor = opts.nodeColors?.[String(a.row.id)];

      const node: NetworkNode = {
        rowId: String(a.row.id),
        code: codeOf(a),
        name: rowLabel([a.row], sheet.columns, String(a.row.id)),
        role,
        start: t?.start ?? "",
        finish: t?.finish ?? "",
        durationDays,
        totalFloat: t ? t.totalFloat : null,
        freeFloat: t ? t.freeFloat : null,
        percentComplete: Math.max(0, Math.min(100, pct)),
        critical,
        layer,
        x,
        y,
        w: NODE_WIDTH,
        h: NODE_HEIGHT,
        ...(tags && tags.length > 0 ? { tags } : {}),
        ...(checklist ? { checklist } : {}),
        ...(nodeColor ? { nodeColor } : {}),
        statusGroup,
      };
      nodes.push(node);
      nodeById.set(node.rowId, node);
      if (x + NODE_WIDTH + PAD_X > maxRight) maxRight = x + NODE_WIDTH + PAD_X;
      if (y + NODE_HEIGHT + PAD_Y > maxBottom) maxBottom = y + NODE_HEIGHT + PAD_Y;
    }
  }

  const edges: NetworkEdge[] = [];
  if (mode === "schedule" || mode === "hybrid" || mode === "hierarchy") {
    for (const toNode of nodes) {
      const dt = derived?.tasks.get(toNode.rowId);
      const drivingPredId = dt?.explanation?.drivingPredecessor?.id ?? null;
      for (const l of predsByRow.get(toNode.rowId) ?? []) {
        const fromNode = nodeById.get(l.from);
        if (!fromNode) continue;
        const driving = mode !== "hierarchy" && drivingPredId === fromNode.rowId;
        const pts = edgeEndpoints(fromNode, toNode);
        edges.push({
          id: `${mode === "hierarchy" ? "wbs:" : ""}${fromNode.rowId}->${toNode.rowId}`,
          kind: mode === "hierarchy" ? "hierarchy" : "schedule",
          fromRowId: fromNode.rowId,
          toRowId: toNode.rowId,
          type: l.type,
          lagDays: l.lagDays,
          driving,
          critical: driving && fromNode.critical && toNode.critical,
          ...pts,
        });
      }
    }
  }

  if (mode === "flow" || mode === "hybrid") {
    for (const fe of opts.flowEdges ?? []) {
      const fromNode = nodeById.get(fe.fromRowId);
      const toNode = nodeById.get(fe.toRowId);
      if (!fromNode || !toNode || fromNode.rowId === toNode.rowId) continue;
      const pts = edgeEndpoints(fromNode, toNode);
      edges.push({
        id: `flow:${fe.id}`,
        kind: "flow",
        flowEdgeId: fe.id,
        fromRowId: fromNode.rowId,
        toRowId: toNode.rowId,
        type: fe.style,
        lagDays: 0,
        driving: false,
        critical: false,
        style: fe.style,
        label: fe.label,
        ...(fe.color ? { color: fe.color } : {}),
        ...pts,
      });
    }
  }

  return {
    nodes,
    edges,
    width: Math.max(480, maxRight),
    height: Math.max(320, maxBottom),
    criticalCount,
    cycleCount: derived?.cycles.length ?? 0,
  };
}

export interface SheetBand {
  readonly sheetId: string;
  readonly sheetName: string;
  readonly y: number;
  readonly height: number;
}

export interface ProjectNetworkLayout extends NetworkLayout {
  readonly sheetBands: readonly SheetBand[];
}

/** Combine multiple sheets into horizontal bands and render cross-sheet predecessor links. */
export function buildProjectNetworkLayout(
  sheets: readonly Sheet[],
  activeSheetId: string,
  activeDerived: ScheduleResult | null,
  opts: NetworkLayoutOptions = {},
): ProjectNetworkLayout {
  const bands: SheetBand[] = [];
  const allNodes: NetworkNode[] = [];
  const allEdges: NetworkEdge[] = [];
  const nodeBySheetRow = new Map<string, NetworkNode>();
  let bandY = 0;
  let maxWidth = 480;
  let criticalCount = 0;
  let cycleCount = 0;
  const HEADER_H = 26;

  for (const sh of sheets) {
    const isActive = String(sh.id) === String(activeSheetId);
    const sub = buildNetworkLayout(sh, isActive ? activeDerived : null, {
      ...opts,
      mode: sh.networkLayout?.mode ?? opts.mode,
      positions: sh.networkLayout?.positions,
      flowEdges: sh.networkLayout?.flowEdges,
      nodeColors: sh.networkLayout?.nodeColors ?? (isActive ? opts.nodeColors : undefined),
    });
    const bandHeight = Math.max(160, sub.height + HEADER_H);
    bands.push({
      sheetId: String(sh.id),
      sheetName: sh.name || "Untitled",
      y: bandY,
      height: bandHeight,
    });

    for (const n of sub.nodes) {
      const shifted: NetworkNode = {
        ...n,
        y: n.y + bandY + HEADER_H,
        sheetId: String(sh.id),
        sheetName: sh.name || "Untitled",
      };
      allNodes.push(shifted);
      nodeBySheetRow.set(`${sh.id}::${n.rowId}`, shifted);
    }

    for (const e of sub.edges) {
      allEdges.push({
        ...e,
        id: `${sh.id}::${e.id}`,
        y1: e.y1 + bandY + HEADER_H,
        y2: e.y2 + bandY + HEADER_H,
      });
    }

    if (sub.width > maxWidth) maxWidth = sub.width;
    criticalCount += sub.criticalCount;
    cycleCount += sub.cycleCount;
    bandY += bandHeight + 12;
  }

  for (const sh of sheets) {
    const predCol = findSystemColumn(sh.columns, "predecessors");
    if (!predCol) continue;
    for (const row of sh.rows) {
      const toNode = nodeBySheetRow.get(`${sh.id}::${row.id}`);
      if (!toNode) continue;
      for (const link of readLinks(row.cells[predCol.id])) {
        if (!link.fromSheetId || String(link.fromSheetId) === String(sh.id)) continue;
        const fromNode = nodeBySheetRow.get(`${link.fromSheetId}::${link.from}`);
        if (!fromNode) continue;
        const pts = edgeEndpoints(fromNode, toNode);
        allEdges.push({
          id: `xs:${link.fromSheetId}:${fromNode.rowId}->${sh.id}:${toNode.rowId}`,
          kind: "schedule",
          fromRowId: fromNode.rowId,
          toRowId: toNode.rowId,
          type: link.type,
          lagDays: link.lagDays,
          driving: false,
          critical: fromNode.critical && toNode.critical,
          crossSheet: true,
          ...pts,
        });
      }
    }
  }

  return {
    nodes: allNodes,
    edges: allEdges,
    sheetBands: bands,
    width: Math.max(480, maxWidth),
    height: Math.max(320, bandY),
    criticalCount,
    cycleCount,
  };
}

export type NetworkNavDirection = "left" | "right" | "up" | "down";

/** Pick the next network card for arrow-key navigation along logic links or same-layer siblings. */
export function nextNetworkNodeId(
  layout: NetworkLayout,
  currentRowId: string | null,
  direction: NetworkNavDirection,
): string | null {
  if (layout.nodes.length === 0) return null;
  if (!currentRowId) return layout.nodes[0]!.rowId;
  const cur = layout.nodes.find((n) => n.rowId === currentRowId);
  if (!cur) return layout.nodes[0]!.rowId;

  const nodeById = new Map(layout.nodes.map((n) => [n.rowId, n]));

  if (direction === "up" || direction === "down") {
    const col = layout.nodes.filter((n) => n.layer === cur.layer).sort((a, b) => a.y - b.y);
    const idx = col.findIndex((n) => n.rowId === cur.rowId);
    if (idx < 0) return cur.rowId;
    const nextIdx = direction === "up" ? Math.max(0, idx - 1) : Math.min(col.length - 1, idx + 1);
    return col[nextIdx]!.rowId;
  }

  if (direction === "right") {
    const linked = layout.edges
      .filter((e) => e.fromRowId === cur.rowId)
      .map((e) => nodeById.get(e.toRowId))
      .filter((n): n is NetworkNode => Boolean(n) && n!.layer > cur.layer)
      .sort((a, b) => Math.abs(a.y - cur.y) - Math.abs(b.y - cur.y) || a.y - b.y);
    if (linked.length > 0) return linked[0]!.rowId;

    const laterLayers = layout.nodes.filter((n) => n.layer > cur.layer);
    if (laterLayers.length === 0) return cur.rowId;
    const nextLayer = Math.min(...laterLayers.map((n) => n.layer));
    const candidates = laterLayers
      .filter((n) => n.layer === nextLayer)
      .sort((a, b) => Math.abs(a.y - cur.y) - Math.abs(b.y - cur.y) || a.y - b.y);
    return candidates[0]?.rowId ?? cur.rowId;
  }

  const linked = layout.edges
    .filter((e) => e.toRowId === cur.rowId)
    .map((e) => nodeById.get(e.fromRowId))
    .filter((n): n is NetworkNode => Boolean(n) && n!.layer < cur.layer)
    .sort((a, b) => Math.abs(a.y - cur.y) - Math.abs(b.y - cur.y) || a.y - b.y);
  if (linked.length > 0) return linked[0]!.rowId;

  const earlierLayers = layout.nodes.filter((n) => n.layer < cur.layer);
  if (earlierLayers.length === 0) return cur.rowId;
  const prevLayer = Math.max(...earlierLayers.map((n) => n.layer));
  const candidates = earlierLayers
    .filter((n) => n.layer === prevLayer)
    .sort((a, b) => Math.abs(a.y - cur.y) - Math.abs(b.y - cur.y) || a.y - b.y);
  return candidates[0]?.rowId ?? cur.rowId;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Render the active Network Diagram layout into a self-contained SVG document for SVG/PNG export. */
export function buildNetworkSvg(
  layout: NetworkLayout,
  opts?: { theme?: "dark" | "light"; selectedRowId?: string | null; title?: string; routing?: NetworkRouting },
): string {
  const palette =
    opts?.theme === "light"
      ? {
          bg: "#f8fafc",
          panel: "#ffffff",
          border: "#cbd5e1",
          text: "#0f172a",
          dim: "#475569",
          accent: "#157a3a",
          danger: "#dc2626",
        }
      : {
          bg: "#121518",
          panel: "#1b2026",
          border: "#343c47",
          text: "#e8edf2",
          dim: "#94a3b8",
          accent: "#22c55e",
          danger: "#ef4444",
        };
  const selectedId = opts?.selectedRowId ?? null;
  const w = Math.max(1, Math.round(layout.width));
  const h = Math.max(1, Math.round(layout.height));
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    opts?.title ? `<title>${escapeXml(opts.title)}</title>` : "",
    `<defs>`,
    `<marker id="net-arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><path d="M0,0 L8,3 L0,6 Z" fill="${palette.dim}"/></marker>`,
    `<marker id="net-arrow-crit" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><path d="M0,0 L8,3 L0,6 Z" fill="${palette.danger}"/></marker>`,
    `<marker id="net-arrow-sel" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><path d="M0,0 L8,3 L0,6 Z" fill="${palette.accent}"/></marker>`,
    `</defs>`,
    `<rect x="0" y="0" width="${w}" height="${h}" fill="${palette.bg}"/>`,
  ];

  for (const e of layout.edges) {
    const touchesSelection = selectedId !== null && (e.fromRowId === selectedId || e.toRowId === selectedId);
    const stroke = e.color ?? (touchesSelection ? palette.accent : e.critical ? palette.danger : palette.border);
    const marker = touchesSelection ? "url(#net-arrow-sel)" : e.critical ? "url(#net-arrow-crit)" : "url(#net-arrow)";
    const markerStart = e.style === "bidirectional" ? ` marker-start="${marker}"` : "";
    const dash = e.style === "dashed" ? ` stroke-dasharray="6 4"` : e.style === "decision" ? ` stroke-dasharray="3 3"` : "";
    const sw = touchesSelection || e.driving || e.critical || e.kind === "flow" ? 2 : 1.25;
    const d = edgeSvgPath(e, opts?.routing ?? "curved");
    parts.push(`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dash}${markerStart} marker-end="${marker}"/>`);
    const edgeText =
      e.label ||
      (e.kind === "schedule" && (e.type !== "FS" || e.lagDays !== 0)
        ? `${e.type}${e.lagDays ? (e.lagDays > 0 ? `+${e.lagDays}d` : `${e.lagDays}d`) : ""}`
        : "");
    if (edgeText) {
      parts.push(
        `<text x="${(e.x1 + e.x2) / 2}" y="${(e.y1 + e.y2) / 2 - 4}" font-family="sans-serif" font-size="10" text-anchor="middle" fill="${palette.dim}">${escapeXml(edgeText)}</text>`,
      );
    }
  }

  for (const n of layout.nodes) {
    const isSel = selectedId === n.rowId;
    const stroke = isSel ? palette.accent : n.critical ? palette.danger : palette.border;
    const sw = isSel ? 2 : 1;
    const rx = n.role === "milestone" ? 12 : 5;
    const title = n.name.length > 28 ? `${n.name.slice(0, 27)}…` : n.name;
    const durText = n.role === "milestone" ? "Milestone" : `${n.durationDays}d`;
    const dates = n.start && n.finish ? `${n.start} → ${n.finish}` : "Unscheduled";
    const tfColor = n.critical ? palette.danger : palette.dim;
    parts.push(
      `<g>`,
      `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${rx}" fill="${palette.panel}" stroke="${stroke}" stroke-width="${sw}"/>`,
      `<text x="${n.x + 9}" y="${n.y + 18}" font-family="sans-serif" font-size="10" fill="${palette.dim}">${escapeXml(n.code || n.role)}</text>`,
      `<text x="${n.x + n.w - 9}" y="${n.y + 18}" font-family="sans-serif" font-size="10" text-anchor="end" fill="${palette.dim}">${escapeXml(`${durText} · ${n.percentComplete}%`)}</text>`,
      `<text x="${n.x + 9}" y="${n.y + 48}" font-family="sans-serif" font-size="12" font-weight="600" fill="${palette.text}">${escapeXml(title)}</text>`,
      `<text x="${n.x + 9}" y="${n.y + n.h - 10}" font-family="sans-serif" font-size="10" fill="${palette.dim}">${escapeXml(dates)}</text>`,
      `<text x="${n.x + n.w - 9}" y="${n.y + n.h - 10}" font-family="sans-serif" font-size="10" text-anchor="end" fill="${tfColor}">TF ${n.totalFloat ?? "—"}d</text>`,
      `</g>`,
    );
  }

  parts.push(`</svg>`);
  return parts.filter(Boolean).join("");
}
