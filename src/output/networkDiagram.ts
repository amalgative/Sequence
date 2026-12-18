/**
 * Pure PDM / PERT Network Diagram layout builder (`network-diagram`).
 *
 * Reads engine dates and float from `derived` (`plan.md` A5: display computes
 * no dates of its own) and arranges task cards into cycle-safe topological
 * layers left-to-right.
 */

import { findSystemColumn, type Sheet } from "../model";
import { checklistProgress } from "../model/checklist";
import { dropdownColorFor, isMultiSelectDropdown, parseMultiDropdown } from "../model/dropdownValues";
import { readLinks } from "../model/predecessorCell";
import { arrange } from "../model/arrange";
import { rowLabel } from "../model/rowLabel";
import type {
  ArrowHead,
  EdgeLineStyle,
  EdgeVisualStyle,
  FlowEdge,
  FlowEdgeStyle,
  NetworkMode,
  NetworkRouting,
  NodePosition,
  NodeShape,
} from "../model/networkCanvas";
import type { ScheduleResult } from "../engine/schedule/types";
import type { DrawOp, PlottedPage } from "./draw";
import { packPageGeometry, type PackPageSize } from "./packPages";

export type NetworkLayoutStyle = "standard" | "compact" | "phase";
export type NetworkSpacing = "compact" | "balanced" | "wide";

export const NETWORK_SPACING_PRESETS: Readonly<
  Record<NetworkSpacing, { readonly layerGapX: number; readonly nodeGapY: number; readonly label: string }>
> = {
  compact: { layerGapX: 44, nodeGapY: 14, label: "Spacing: Compact" },
  balanced: { layerGapX: 72, nodeGapY: 24, label: "Spacing: Balanced" },
  wide: { layerGapX: 112, nodeGapY: 36, label: "Spacing: Wide" },
};

export interface NetworkPhaseBand {
  readonly label: string;
  readonly y: number;
  readonly height: number;
  readonly collapsed?: boolean;
  readonly hiddenCount?: number;
}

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
  readonly shape: NodeShape;
  readonly statusGroup?: string;
  readonly commentCount?: number;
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
  readonly arrowHead?: ArrowHead;
  readonly lineStyle?: EdgeLineStyle;
  readonly strokeWidth?: number;
  readonly routing?: NetworkRouting;
  readonly curveOffset?: number;
  readonly labelX?: number;
  readonly labelY?: number;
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
  readonly phaseBands?: readonly NetworkPhaseBand[];
}

export interface NetworkLayoutOptions {
  readonly criticalOnly?: boolean;
  readonly includeSummaries?: boolean;
  readonly search?: string;
  readonly mode?: NetworkMode;
  readonly layoutStyle?: NetworkLayoutStyle;
  readonly spacing?: NetworkSpacing;
  readonly routing?: NetworkRouting;
  readonly positions?: Readonly<Record<string, NodePosition>>;
  readonly flowEdges?: readonly FlowEdge[];
  readonly nodeColors?: Readonly<Record<string, string>>;
  readonly nodeShapes?: Readonly<Record<string, NodeShape>>;
  readonly defaultNodeShape?: NodeShape;
  readonly defaultArrowHead?: ArrowHead;
  readonly defaultLineStyle?: EdgeLineStyle;
  readonly defaultStrokeWidth?: number;
  readonly scheduleEdgeStyles?: Readonly<Record<string, EdgeVisualStyle>>;
  readonly commentCountOf?: (rowId: string) => number;
  readonly collapsedPhases?: ReadonlySet<string>;
}

/** Build an SVG path `d` string for an edge using `curved`, `orthogonal`, or `straight` routing. */
export function edgeSvgPath(
  edge: Pick<NetworkEdge, "x1" | "y1" | "x2" | "y2" | "curveOffset">,
  routing: NetworkRouting = "curved",
): string {
  const { x1, y1, x2, y2 } = edge;
  const off = edge.curveOffset ?? 0;
  const dxLine = x2 - x1;
  const dyLine = y2 - y1;
  const len = Math.hypot(dxLine, dyLine) || 1;
  const nx = -dyLine / len;
  const ny = dxLine / len;

  if (routing === "straight") {
    if (off !== 0) {
      const cx = Math.round((x1 + x2) / 2 + nx * off * 2);
      const cy = Math.round((y1 + y2) / 2 + ny * off * 2);
      return `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
    }
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  if (routing === "orthogonal") {
    if (x2 >= x1 + 16) {
      const midX = Math.round((x1 + x2) / 2 + off * 0.65);
      return `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
    }
    const offset = Math.round(24 + Math.abs(off) * 0.45);
    const midY = Math.round((y1 + y2) / 2 + off);
    return `M ${x1} ${y1} L ${x1 + offset} ${y1} L ${x1 + offset} ${midY} L ${x2 - offset} ${midY} L ${x2 - offset} ${y2} L ${x2} ${y2}`;
  }
  if (off !== 0) {
    const cx = Math.round((x1 + x2) / 2 + nx * off * 2);
    const cy = Math.round((y1 + y2) / 2 + ny * off * 2);
    return `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
  }
  const dx = Math.max(28, Math.abs(x2 - x1) * 0.45);
  const c1x = x2 >= x1 ? x1 + dx : x1 - dx;
  const c2x = x2 >= x1 ? x2 - dx : x2 + dx;
  return `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
}

/**
 * Separate parallel or bidirectional edges between the same pair of nodes and compute
 * collision-free foreground label coordinates `(labelX, labelY)` along each path midpoint.
 */
export function assignEdgeRoutingAndLabels(
  edges: readonly NetworkEdge[],
  defaultRouting: NetworkRouting = "curved",
): NetworkEdge[] {
  const groups = new Map<string, number[]>();
  edges.forEach((e, idx) => {
    const a = e.fromRowId <= e.toRowId ? e.fromRowId : e.toRowId;
    const b = e.fromRowId <= e.toRowId ? e.toRowId : e.fromRowId;
    const key = `${a}::${b}`;
    const list = groups.get(key);
    if (list) list.push(idx);
    else groups.set(key, [idx]);
  });

  const offsets = new Array<number>(edges.length).fill(0);
  for (const indices of groups.values()) {
    const k = indices.length;
    if (k <= 1) continue;
    for (let i = 0; i < k; i++) {
      const idx = indices[i]!;
      const e = edges[idx]!;
      const canonOffset = (i - (k - 1) / 2) * 44;
      const isCanon = e.fromRowId <= e.toRowId;
      offsets[idx] = isCanon ? canonOffset : -canonOffset;
    }
  }

  return edges.map((e, idx) => {
    const curveOffset = Math.round(offsets[idx] ?? 0);
    const route = e.routing ?? defaultRouting;
    const midX = (e.x1 + e.x2) / 2;
    const midY = (e.y1 + e.y2) / 2;
    const dx = e.x2 - e.x1;
    const dy = e.y2 - e.y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    let labelX = Math.round(midX + nx * curveOffset);
    let labelY = Math.round(midY + ny * curveOffset);
    if (route === "orthogonal") {
      if (e.x2 >= e.x1 + 16) {
        labelX = Math.round(midX + curveOffset * 0.65);
        labelY = Math.round(midY + curveOffset * 0.4);
      } else {
        labelX = Math.round(midX);
        labelY = Math.round(midY + curveOffset);
      }
    }
    return {
      ...e,
      ...(curveOffset !== 0 ? { curveOffset } : {}),
      labelX,
      labelY,
    };
  });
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

  const layoutStyle: NetworkLayoutStyle = opts.layoutStyle ?? "standard";
  const spacingPreset = opts.spacing ? NETWORK_SPACING_PRESETS[opts.spacing] : null;
  const layerGapX = layoutStyle === "compact" ? 42 : (spacingPreset?.layerGapX ?? LAYER_GAP_X);
  const nodeGapY = layoutStyle === "compact" ? 12 : (spacingPreset?.nodeGapY ?? NODE_GAP_Y);

  const rowById = new Map(sheet.rows.map((r) => [String(r.id), r]));
  const rootPhaseLabel = (rowId: string): string => {
    let cur = rowById.get(rowId);
    let topSummaryName: string | null = null;
    const seen = new Set<string>();
    while (cur && !seen.has(String(cur.id))) {
      seen.add(String(cur.id));
      if (!cur.parentId) break;
      const parent = rowById.get(String(cur.parentId));
      if (!parent) break;
      topSummaryName = rowLabel([parent], sheet.columns, String(parent.id));
      cur = parent;
    }
    return topSummaryName?.trim() || "General";
  };

  type PlacementEntry = { a: (typeof candidates)[number]; layer: number; autoX: number; autoY: number };
  const placements: PlacementEntry[] = [];
  const phaseBands: NetworkPhaseBand[] = [];

  if (layoutStyle === "phase" && candidates.length > 0) {
    const phases = new Map<string, (typeof candidates)[number][]>();
    for (const a of candidates) {
      const label = rootPhaseLabel(String(a.row.id));
      const list = phases.get(label);
      if (list) list.push(a);
      else phases.set(label, [a]);
    }
    const PHASE_HDR_H = 26;
    const COLLAPSED_BAND_H = 30;
    let bandTop = PAD_Y;
    for (const [label, members] of phases) {
      if (opts.collapsedPhases?.has(label)) {
        phaseBands.push({
          label,
          y: bandTop,
          height: COLLAPSED_BAND_H,
          collapsed: true,
          hiddenCount: members.length,
        });
        bandTop += COLLAPSED_BAND_H + 10;
        continue;
      }
      const bandByLayer = new Map<number, (typeof candidates)[number][]>();
      for (const a of members) {
        const l = layerOf.get(String(a.row.id)) ?? 0;
        const list = bandByLayer.get(l);
        if (list) list.push(a);
        else bandByLayer.set(l, [a]);
      }
      let maxInBand = 1;
      for (const [layer, group] of [...bandByLayer.entries()].sort((a, b) => a[0] - b[0])) {
        if (group.length > maxInBand) maxInBand = group.length;
        for (let idx = 0; idx < group.length; idx++) {
          placements.push({
            a: group[idx]!,
            layer,
            autoX: PAD_X + layer * (NODE_WIDTH + layerGapX),
            autoY: bandTop + PHASE_HDR_H + idx * (NODE_HEIGHT + nodeGapY),
          });
        }
      }
      const bandH = PHASE_HDR_H + maxInBand * NODE_HEIGHT + Math.max(0, maxInBand - 1) * nodeGapY + 14;
      phaseBands.push({ label, y: bandTop, height: bandH, collapsed: false, hiddenCount: 0 });
      bandTop += bandH + 14;
    }
  } else {
    // Group nodes per layer preserving arranged row order for clean reading top-to-bottom.
    const byLayer = new Map<number, typeof candidates>();
    for (const a of candidates) {
      const l = layerOf.get(String(a.row.id)) ?? 0;
      const list = byLayer.get(l);
      if (list) list.push(a);
      else byLayer.set(l, [a]);
    }
    const sortedLayers = [...byLayer.keys()].sort((a, b) => a - b);
    for (const layer of sortedLayers) {
      const group = byLayer.get(layer) ?? [];
      for (let idx = 0; idx < group.length; idx++) {
        placements.push({
          a: group[idx]!,
          layer,
          autoX: PAD_X + layer * (NODE_WIDTH + layerGapX),
          autoY: PAD_Y + idx * (NODE_HEIGHT + nodeGapY),
        });
      }
    }
  }

  const nodes: NetworkNode[] = [];
  const nodeById = new Map<string, NetworkNode>();
  let maxBottom = phaseBands.length > 0 ? Math.max(...phaseBands.map((b) => b.y + b.height)) + PAD_Y : PAD_Y * 2;
  let maxRight = PAD_X * 2;
  let criticalCount = 0;

  for (const { a, layer, autoX, autoY } of placements) {
    {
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
      const shape: NodeShape =
        opts.nodeShapes?.[String(a.row.id)] ??
        opts.defaultNodeShape ??
        (role === "milestone" ? "pill" : "rect");
      const commentCount = opts.commentCountOf ? opts.commentCountOf(String(a.row.id)) : 0;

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
        shape,
        statusGroup,
        ...(commentCount > 0 ? { commentCount } : {}),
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
        const edgeKey = `${fromNode.rowId}->${toNode.rowId}`;
        const custom = mode === "hierarchy" ? undefined : opts.scheduleEdgeStyles?.[edgeKey];
        edges.push({
          id: `${mode === "hierarchy" ? "wbs:" : ""}${edgeKey}`,
          kind: mode === "hierarchy" ? "hierarchy" : "schedule",
          fromRowId: fromNode.rowId,
          toRowId: toNode.rowId,
          type: l.type,
          lagDays: l.lagDays,
          driving,
          critical: driving && fromNode.critical && toNode.critical,
          ...(custom?.arrowHead ?? opts.defaultArrowHead ? { arrowHead: custom?.arrowHead ?? opts.defaultArrowHead } : {}),
          ...(custom?.lineStyle ?? opts.defaultLineStyle ? { lineStyle: custom?.lineStyle ?? opts.defaultLineStyle } : {}),
          ...(custom?.strokeWidth ?? opts.defaultStrokeWidth ? { strokeWidth: custom?.strokeWidth ?? opts.defaultStrokeWidth } : {}),
          ...(custom?.color ? { color: custom.color } : {}),
          ...(custom?.label ? { label: custom.label } : {}),
          ...(custom?.routing ? { routing: custom.routing } : {}),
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
      const effectiveArrowHead: ArrowHead =
        fe.arrowHead ?? (fe.style === "bidirectional" ? "both" : opts.defaultArrowHead ?? "filled");
      const effectiveLineStyle: EdgeLineStyle =
        fe.lineStyle ?? (fe.style === "dashed" ? "dashed" : fe.style === "decision" ? "dotted" : opts.defaultLineStyle ?? "solid");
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
        arrowHead: effectiveArrowHead,
        lineStyle: effectiveLineStyle,
        strokeWidth: fe.strokeWidth ?? opts.defaultStrokeWidth ?? 2,
        ...(fe.routing ? { routing: fe.routing } : {}),
        ...pts,
      });
    }
  }

  return {
    nodes,
    edges: assignEdgeRoutingAndLabels(edges, opts.routing ?? "curved"),
    width: Math.max(480, maxRight),
    height: Math.max(320, maxBottom),
    criticalCount,
    cycleCount: derived?.cycles.length ?? 0,
    ...(phaseBands.length > 0 ? { phaseBands } : {}),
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
      nodeShapes: sh.networkLayout?.nodeShapes ?? (isActive ? opts.nodeShapes : undefined),
      defaultNodeShape: sh.networkLayout?.defaultNodeShape ?? opts.defaultNodeShape,
      defaultArrowHead: sh.networkLayout?.defaultArrowHead ?? opts.defaultArrowHead,
      defaultLineStyle: sh.networkLayout?.defaultLineStyle ?? opts.defaultLineStyle,
      defaultStrokeWidth: sh.networkLayout?.defaultStrokeWidth ?? opts.defaultStrokeWidth,
      scheduleEdgeStyles: sh.networkLayout?.scheduleEdgeStyles ?? (isActive ? opts.scheduleEdgeStyles : undefined),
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
    edges: assignEdgeRoutingAndLabels(allEdges, opts.routing ?? "curved"),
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

function svgNodeShapeElement(n: NetworkNode, fill: string, stroke: string, sw: number): string {
  const { x, y, w, h, shape } = n;
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (shape) {
    case "rounded":
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
    case "pill":
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.round(h / 2)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
    case "diamond":
      return `<polygon points="${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
    case "hexagon":
      return `<polygon points="${x + 18},${y} ${x + w - 18},${y} ${x + w},${cy} ${x + w - 18},${y + h} ${x + 18},${y + h} ${x},${cy}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
    case "parallelogram":
      return `<polygon points="${x + 18},${y} ${x + w},${y} ${x + w - 18},${y + h} ${x},${y + h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
    case "document": {
      const waveY = y + h - 8;
      return `<path d="M ${x} ${y} L ${x + w} ${y} L ${x + w} ${waveY} Q ${x + w * 0.75} ${y + h - 18} ${cx} ${waveY} Q ${x + w * 0.25} ${y + h + 2} ${x} ${waveY} Z" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
    }
    case "rect":
    default:
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  }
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
  const markerGroup = (suffix: string, color: string) => [
    `<marker id="net-arrow${suffix}" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><path d="M0,0 L8,3 L0,6 Z" fill="${color}"/></marker>`,
    `<marker id="net-open${suffix}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M1,1 L7,4 L1,7" fill="none" stroke="${color}" stroke-width="1.6"/></marker>`,
    `<marker id="net-diamond${suffix}" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto"><path d="M0,4 L5,1 L10,4 L5,7 Z" fill="${color}"/></marker>`,
    `<marker id="net-circle${suffix}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><circle cx="4" cy="4" r="3" fill="${color}"/></marker>`,
  ];
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    opts?.title ? `<title>${escapeXml(opts.title)}</title>` : "",
    `<defs>`,
    ...markerGroup("", palette.dim),
    ...markerGroup("-crit", palette.danger),
    ...markerGroup("-sel", palette.accent),
    `</defs>`,
    `<rect x="0" y="0" width="${w}" height="${h}" fill="${palette.bg}"/>`,
    opts?.title
      ? `<text x="${PAD_X}" y="15" font-family="sans-serif" font-size="11" font-weight="600" fill="${palette.text}">${escapeXml(opts.title)}</text>`
      : "",
    `<text x="${Math.max(PAD_X, w - PAD_X)}" y="15" font-family="sans-serif" font-size="10" text-anchor="end" fill="${palette.dim}">${layout.nodes.length} nodes · ${layout.edges.length} links${layout.criticalCount > 0 ? ` · ${layout.criticalCount} critical` : ""}</text>`,
  ];

  for (const band of layout.phaseBands ?? []) {
    parts.push(
      `<rect x="12" y="${band.y}" width="${Math.max(100, w - 24)}" height="${band.height}" rx="6" fill="none" stroke="${palette.border}" stroke-dasharray="4 3"/>`,
      `<text x="20" y="${band.y + 16}" font-family="sans-serif" font-size="11" font-weight="600" fill="${palette.dim}">${escapeXml(band.label)}</text>`,
    );
  }

  const resolveMarker = (head: ArrowHead, suffix: string): { start: string; end: string } => {
    switch (head) {
      case "none":
        return { start: "", end: "" };
      case "open":
        return { start: "", end: `url(#net-open${suffix})` };
      case "diamond":
        return { start: "", end: `url(#net-diamond${suffix})` };
      case "circle":
        return { start: "", end: `url(#net-circle${suffix})` };
      case "both":
        return { start: `url(#net-arrow${suffix})`, end: `url(#net-arrow${suffix})` };
      case "filled":
      default:
        return { start: "", end: `url(#net-arrow${suffix})` };
    }
  };

  for (const e of layout.edges) {
    const touchesSelection = selectedId !== null && (e.fromRowId === selectedId || e.toRowId === selectedId);
    const stroke = e.color ?? (touchesSelection ? palette.accent : e.critical ? palette.danger : palette.border);
    const suffix = touchesSelection ? "-sel" : e.critical ? "-crit" : "";
    const head: ArrowHead = e.arrowHead ?? (e.style === "bidirectional" ? "both" : "filled");
    const { start, end } = resolveMarker(head, suffix);
    const markerStart = start ? ` marker-start="${start}"` : "";
    const markerEnd = end ? ` marker-end="${end}"` : "";
    const lineStyle: EdgeLineStyle =
      e.lineStyle ?? (e.style === "dashed" ? "dashed" : e.style === "decision" ? "dotted" : "solid");
    const dash =
      e.crossSheet
        ? ` stroke-dasharray="6 3"`
        : lineStyle === "dashed"
          ? ` stroke-dasharray="6 4"`
          : lineStyle === "dotted"
            ? ` stroke-dasharray="2 3"`
            : "";
    const sw = e.strokeWidth ?? (touchesSelection || e.driving || e.critical || e.kind === "flow" ? 2 : 1.25);
    const d = edgeSvgPath(e, e.routing ?? opts?.routing ?? "curved");
    parts.push(`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dash}${markerStart}${markerEnd}/>`);
  }

  for (const n of layout.nodes) {
    const isSel = selectedId === n.rowId;
    const stroke = isSel ? palette.accent : n.nodeColor ?? (n.critical ? palette.danger : palette.border);
    const sw = isSel || n.nodeColor ? 2 : 1;
    const title = n.name.length > 28 ? `${n.name.slice(0, 27)}…` : n.name;
    const durText = n.role === "milestone" ? "Milestone" : `${n.durationDays}d`;
    const dates = n.start && n.finish ? `${n.start} → ${n.finish}` : "Unscheduled";
    const tfColor = n.critical ? palette.danger : palette.dim;
    const padX = n.shape === "diamond" ? 26 : n.shape === "hexagon" || n.shape === "parallelogram" ? 20 : n.shape === "pill" ? 18 : 9;
    parts.push(
      `<g>`,
      svgNodeShapeElement(n, palette.panel, stroke, sw),
      `<text x="${n.x + padX}" y="${n.y + 18}" font-family="sans-serif" font-size="10" fill="${palette.dim}">${escapeXml(n.code || n.role)}</text>`,
      `<text x="${n.x + n.w - padX}" y="${n.y + 18}" font-family="sans-serif" font-size="10" text-anchor="end" fill="${palette.dim}">${escapeXml(`${durText} · ${n.percentComplete}%`)}</text>`,
      `<text x="${n.x + n.w / 2}" y="${n.y + 48}" font-family="sans-serif" font-size="12" font-weight="600" text-anchor="middle" fill="${palette.text}">${escapeXml(title)}</text>`,
      `<text x="${n.x + padX}" y="${n.y + n.h - 12}" font-family="sans-serif" font-size="10" fill="${palette.dim}">${escapeXml(dates)}</text>`,
      `<text x="${n.x + n.w - padX}" y="${n.y + n.h - 12}" font-family="sans-serif" font-size="10" text-anchor="end" fill="${tfColor}">TF ${n.totalFloat ?? "—"}d</text>`,
      `</g>`,
    );
  }

  for (const e of layout.edges) {
    const edgeText =
      e.label ||
      (e.kind === "schedule" && (e.type !== "FS" || e.lagDays !== 0)
        ? `${e.type}${e.lagDays ? (e.lagDays > 0 ? `+${e.lagDays}d` : `${e.lagDays}d`) : ""}`
        : "");
    if (!edgeText) continue;
    const lx = e.labelX ?? Math.round((e.x1 + e.x2) / 2);
    const ly = e.labelY ?? Math.round((e.y1 + e.y2) / 2);
    const pillW = Math.max(44, Math.min(180, Math.round(edgeText.length * 6.2 + 16)));
    const pillH = 18;
    parts.push(
      `<g>`,
      `<rect x="${lx - pillW / 2}" y="${ly - pillH / 2}" width="${pillW}" height="${pillH}" rx="9" fill="${palette.panel}" stroke="${palette.border}"/>`,
      `<text x="${lx}" y="${ly + 3.5}" font-family="sans-serif" font-size="10" font-weight="600" text-anchor="middle" fill="${palette.text}">${escapeXml(edgeText)}</text>`,
      `</g>`,
    );
  }

  parts.push(`</svg>`);
  return parts.filter(Boolean).join("");
}

/**
 * Convert the Network Diagram layout into a vector `PlottedPage` (A3 landscape)
 * so both PDF and editable native-shape PPTX exports reuse the exact layout.
 */
export function networkLayoutToPlottedPage(
  layout: NetworkLayout,
  opts?: {
    theme?: "dark" | "light";
    title?: string;
    routing?: NetworkRouting;
    size?: PackPageSize;
    titleBlock?: boolean;
    clientName?: string;
    subtitle?: string;
  },
): PlottedPage {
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
  const headerH = 44;
  const geom = opts?.size ? packPageGeometry(opts.size) : null;
  const pageW = geom ? geom.widthPx : Math.max(960, Math.round(layout.width + 32));
  const pageH = geom ? geom.heightPx : Math.max(640, Math.round(layout.height + headerH + 24));
  const widthMm = geom ? geom.widthMm : 420;
  const heightMm = geom ? geom.heightMm : 297;
  const margin = opts?.titleBlock ? 36 : 16;
  const tbH = opts?.titleBlock ? 78 : 0;
  const availW = Math.max(240, pageW - margin * 2);
  const availH = Math.max(180, pageH - (headerH + margin) - margin - (opts?.titleBlock ? tbH + 10 : 0));
  const scale =
    opts?.size || opts?.titleBlock
      ? Math.min(availW / Math.max(1, layout.width), availH / Math.max(1, layout.height), 1.35)
      : 1;
  const drawnW = layout.width * scale;
  const drawnH = layout.height * scale;
  const ox = opts?.size || opts?.titleBlock ? margin + (availW - drawnW) / 2 : 16;
  const oy = opts?.size || opts?.titleBlock ? headerH + margin * 0.5 + (availH - drawnH) / 2 : headerH + 8;
  const tx = (x: number) => ox + x * scale;
  const ty = (y: number) => oy + y * scale;
  const ts = (v: number) => v * scale;

  const ops: DrawOp[] = [
    { op: "rect", x: 0, y: 0, w: pageW, h: pageH, fill: palette.bg, layer: "chrome" },
    {
      op: "text",
      x: opts?.titleBlock ? margin : 18,
      y: opts?.titleBlock ? margin - 8 : 26,
      text: opts?.title || "Network Diagram",
      size: 16,
      family: "sans-serif",
      weight: 700,
      fill: palette.text,
      layer: "chrome",
    },
    {
      op: "text",
      x: pageW - (opts?.titleBlock ? margin : 18),
      y: opts?.titleBlock ? margin - 8 : 26,
      text: `${layout.nodes.length} nodes · ${layout.edges.length} links`,
      size: 10,
      family: "sans-serif",
      anchor: "end",
      fill: palette.dim,
      layer: "chrome",
    },
  ];

  if (opts?.titleBlock) {
    const innerW = pageW - margin * 2;
    const innerH = pageH - margin * 2;
    const tbY = pageH - margin - tbH;
    const tbW = Math.min(460, Math.max(280, Math.round(innerW * 0.36)));
    const tbX = pageW - margin - tbW;
    const today = new Date().toISOString().slice(0, 10);
    ops.push(
      {
        op: "rect",
        x: margin,
        y: margin,
        w: innerW,
        h: innerH,
        stroke: palette.text,
        strokeWidth: 1.4,
        radius: 0,
        layer: "chrome",
        from: "titleblock",
      },
      {
        op: "rect",
        x: tbX,
        y: tbY,
        w: tbW,
        h: tbH,
        fill: palette.panel,
        stroke: palette.text,
        strokeWidth: 1.2,
        radius: 0,
        layer: "chrome",
        from: "titleblock",
      },
      {
        op: "line",
        x1: tbX,
        y1: tbY + 4,
        x2: tbX + tbW,
        y2: tbY + 4,
        stroke: palette.accent,
        strokeWidth: 3,
        layer: "chrome",
      },
      {
        op: "text",
        x: tbX + 12,
        y: tbY + 23,
        text: (opts.clientName?.trim() || "AMALGATIVE SEQUENCE").toUpperCase(),
        size: 8.5,
        family: "sans-serif",
        weight: 700,
        fill: palette.accent,
        layer: "chrome",
        from: "titleblock",
      },
      {
        op: "text",
        x: tbX + 12,
        y: tbY + 42,
        text: (opts.title || "Network Diagram").slice(0, 44),
        size: 12,
        family: "sans-serif",
        weight: 700,
        fill: palette.text,
        layer: "chrome",
        from: "titleblock",
      },
      {
        op: "text",
        x: tbX + 12,
        y: tbY + 58,
        text: (opts.subtitle?.trim() || "Logic & Phase-Gate Diagram").slice(0, 56),
        size: 8.5,
        family: "sans-serif",
        fill: palette.dim,
        layer: "chrome",
        from: "titleblock",
      },
      {
        op: "text",
        x: tbX + 12,
        y: tbY + 72,
        text: `${(opts.size ?? "A3 landscape").toUpperCase()}  ·  DATE ${today}`,
        size: 8,
        family: "sans-serif",
        fill: palette.dim,
        layer: "chrome",
        from: "titleblock",
      },
    );
  }

  (layout.phaseBands ?? []).forEach((band, bandIdx) => {
    const bx = ox + 8 * scale;
    const by = ty(band.y);
    const bw = Math.max(120, drawnW - 16 * scale);
    const bh = ts(band.height);
    const headerSize = Math.max(8, 10.5 * Math.min(scale, 1));
    ops.push(
      {
        op: "rect",
        x: bx,
        y: by,
        w: bw,
        h: bh,
        radius: 6,
        fill: palette.accent,
        opacity: bandIdx % 2 === 0 ? 0.06 : 0.03,
        stroke: palette.border,
        strokeWidth: 1,
        dash: [4, 3],
        layer: "grid",
        from: "phase-band",
      },
      {
        op: "rect",
        x: bx + 8,
        y: by + 6,
        w: Math.min(bw - 16, Math.max(64, band.label.length * headerSize * 0.62 + 16)),
        h: headerSize + 7,
        radius: 999,
        fill: palette.panel,
        stroke: palette.border,
        strokeWidth: 0.75,
        layer: "grid",
        from: "phase-band",
      },
      {
        op: "text",
        x: bx + 16,
        y: by + 6 + headerSize + 1,
        text: band.label,
        size: headerSize,
        family: "sans-serif",
        weight: 600,
        fill: palette.accent,
        layer: "grid",
        from: "phase-band",
      },
    );
  });

  for (const e of layout.edges) {
    const stroke = e.color ?? (e.critical ? palette.danger : palette.border);
    const sw = e.strokeWidth ?? (e.driving || e.critical || e.kind === "flow" ? 1.8 : 1.2);
    const route = e.routing ?? opts?.routing ?? "curved";
    const x1 = tx(e.x1);
    const y1 = ty(e.y1);
    const x2 = tx(e.x2);
    const y2 = ty(e.y2);
    const pts: [number, number][] =
      route === "orthogonal" && x2 >= x1 + 16 * scale
        ? [
            [x1, y1],
            [Math.round((x1 + x2) / 2 + ts(e.curveOffset ?? 0) * 0.65), y1],
            [Math.round((x1 + x2) / 2 + ts(e.curveOffset ?? 0) * 0.65), y2],
            [x2, y2],
          ]
        : (e.curveOffset ?? 0) !== 0
          ? [
              [x1, y1],
              [tx(e.labelX ?? Math.round((e.x1 + e.x2) / 2)), ty(e.labelY ?? Math.round((e.y1 + e.y2) / 2))],
              [x2, y2],
            ]
          : [
              [x1, y1],
              [x2, y2],
            ];
    ops.push({
      op: "polyline",
      points: pts,
      stroke,
      strokeWidth: sw,
      arrow: (e.arrowHead ?? "filled") !== "none",
      layer: "links",
    });
  }

  for (const n of layout.nodes) {
    const stroke = n.nodeColor ?? (n.critical ? palette.danger : palette.border);
    const nx = tx(n.x);
    const ny = ty(n.y);
    const nw = ts(n.w);
    const nh = ts(n.h);
    const title = n.name.length > 28 ? `${n.name.slice(0, 27)}…` : n.name;
    const durText = n.role === "milestone" ? "Milestone" : `${n.durationDays}d`;
    const dates = n.start && n.finish ? `${n.start} → ${n.finish}` : "Unscheduled";
    const fScale = Math.min(1.05, Math.max(0.7, scale));
    ops.push(
      {
        op: "rect",
        x: nx,
        y: ny,
        w: nw,
        h: nh,
        radius: n.shape === "pill" ? Math.round(nh / 2) : 6 * fScale,
        fill: palette.panel,
        stroke,
        strokeWidth: n.nodeColor || n.critical ? 1.8 : 1,
        layer: "bars",
      },
      {
        op: "text",
        x: nx + 10 * scale,
        y: ny + 18 * scale,
        text: n.code || n.role,
        size: 9 * fScale,
        family: "sans-serif",
        fill: palette.dim,
        layer: "bars",
      },
      {
        op: "text",
        x: nx + nw - 10 * scale,
        y: ny + 18 * scale,
        text: `${durText} · ${n.percentComplete}%`,
        size: 9 * fScale,
        family: "sans-serif",
        anchor: "end",
        fill: palette.dim,
        layer: "bars",
      },
      {
        op: "text",
        x: nx + nw / 2,
        y: ny + 48 * scale,
        text: title,
        size: 11 * fScale,
        family: "sans-serif",
        weight: 600,
        anchor: "middle",
        fill: palette.text,
        layer: "bars",
      },
      {
        op: "text",
        x: nx + 10 * scale,
        y: ny + nh - 12 * scale,
        text: dates,
        size: 9 * fScale,
        family: "sans-serif",
        fill: palette.dim,
        layer: "bars",
      },
      {
        op: "text",
        x: nx + nw - 10 * scale,
        y: ny + nh - 12 * scale,
        text: `TF ${n.totalFloat ?? "—"}d`,
        size: 9 * fScale,
        family: "sans-serif",
        anchor: "end",
        fill: n.critical ? palette.danger : palette.dim,
        layer: "bars",
      },
    );
  }

  for (const e of layout.edges) {
    const edgeText =
      e.label ||
      (e.kind === "schedule" && (e.type !== "FS" || e.lagDays !== 0)
        ? `${e.type}${e.lagDays ? (e.lagDays > 0 ? `+${e.lagDays}d` : `${e.lagDays}d`) : ""}`
        : "");
    if (!edgeText) continue;
    const lx = tx(e.labelX ?? Math.round((e.x1 + e.x2) / 2));
    const ly = ty(e.labelY ?? Math.round((e.y1 + e.y2) / 2));
    const fScale = Math.min(1.05, Math.max(0.75, scale));
    const pillW = Math.max(40 * fScale, Math.min(168, Math.round((edgeText.length * 5.8 + 14) * fScale)));
    const pillH = 16 * fScale;
    ops.push(
      {
        op: "rect",
        x: lx - pillW / 2,
        y: ly - pillH / 2,
        w: pillW,
        h: pillH,
        radius: 8 * fScale,
        fill: palette.panel,
        stroke: e.color ?? (e.critical ? palette.danger : palette.border),
        strokeWidth: 0.9,
        layer: "bars",
      },
      {
        op: "text",
        x: lx,
        y: ly + 3 * fScale,
        text: edgeText,
        size: 9 * fScale,
        family: "sans-serif",
        weight: 600,
        anchor: "middle",
        fill: palette.text,
        layer: "bars",
      },
    );
  }

  return {
    index: 1,
    total: 1,
    widthPx: pageW,
    heightPx: pageH,
    widthMm,
    heightMm,
    bleedPx: 0,
    ops,
  };
}
