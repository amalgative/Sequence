/**
 * Interactive Network Canvas state and pure geometry helpers (`network-diagram`).
 *
 * Stores user-positioned node coordinates, connection mode ("schedule" | "flow" |
 * "hierarchy" | "hybrid"), edge routing ("curved" | "orthogonal"), grid snap, and
 * custom non-schedule flow edges (which may form loops or live on unscheduled sheets).
 */

import { z } from "zod";

export const NETWORK_MODES = ["schedule", "flow", "hierarchy", "hybrid"] as const;
export type NetworkMode = (typeof NETWORK_MODES)[number];

export const NETWORK_ROUTINGS = ["curved", "orthogonal", "straight"] as const;
export type NetworkRouting = (typeof NETWORK_ROUTINGS)[number];

export const FLOW_EDGE_STYLES = ["solid", "dashed", "bidirectional", "decision"] as const;
export type FlowEdgeStyle = (typeof FLOW_EDGE_STYLES)[number];

export const NODE_SHAPES = ["rect", "rounded", "pill", "diamond", "hexagon", "parallelogram", "document"] as const;
export type NodeShape = (typeof NODE_SHAPES)[number];

export const ARROW_HEADS = ["filled", "open", "diamond", "circle", "both", "none"] as const;
export type ArrowHead = (typeof ARROW_HEADS)[number];

export const EDGE_LINE_STYLES = ["solid", "dashed", "dotted"] as const;
export type EdgeLineStyle = (typeof EDGE_LINE_STYLES)[number];

export const NETWORK_GRID_STEP = 20;

export const NodePositionSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
  })
  .strict();
export type NodePosition = z.infer<typeof NodePositionSchema>;

export const EdgeVisualStyleSchema = z
  .object({
    arrowHead: z.enum(ARROW_HEADS).optional(),
    lineStyle: z.enum(EDGE_LINE_STYLES).optional(),
    strokeWidth: z.number().min(1).max(5).optional(),
    color: z.string().optional(),
    label: z.string().optional(),
    routing: z.enum(NETWORK_ROUTINGS).optional(),
  })
  .strict();
export type EdgeVisualStyle = z.infer<typeof EdgeVisualStyleSchema>;

export const FlowEdgeSchema = z
  .object({
    id: z.string().min(1),
    fromRowId: z.string().min(1),
    toRowId: z.string().min(1),
    style: z.enum(FLOW_EDGE_STYLES).default("solid"),
    label: z.string().default(""),
    color: z.string().optional(),
    arrowHead: z.enum(ARROW_HEADS).optional(),
    lineStyle: z.enum(EDGE_LINE_STYLES).optional(),
    strokeWidth: z.number().min(1).max(5).optional(),
    routing: z.enum(NETWORK_ROUTINGS).optional(),
  })
  .strict();
export type FlowEdge = z.infer<typeof FlowEdgeSchema>;

export const NetworkCanvasSchema = z
  .object({
    mode: z.enum(NETWORK_MODES).default("schedule"),
    routing: z.enum(NETWORK_ROUTINGS).default("curved"),
    snapToGrid: z.boolean().default(true),
    positions: z.record(NodePositionSchema).default({}),
    flowEdges: z.array(FlowEdgeSchema).default([]),
    nodeColors: z.record(z.string()).default({}),
    nodeShapes: z.record(z.enum(NODE_SHAPES)).default({}),
    defaultNodeShape: z.enum(NODE_SHAPES).default("rect"),
    defaultArrowHead: z.enum(ARROW_HEADS).default("filled"),
    defaultLineStyle: z.enum(EDGE_LINE_STYLES).default("solid"),
    defaultStrokeWidth: z.number().min(1).max(5).default(2),
    scheduleEdgeStyles: z.record(EdgeVisualStyleSchema).default({}),
  })
  .strict();
export type NetworkCanvas = z.infer<typeof NetworkCanvasSchema>;

export function defaultNetworkCanvas(): NetworkCanvas {
  return {
    mode: "schedule",
    routing: "curved",
    snapToGrid: true,
    positions: {},
    flowEdges: [],
    nodeColors: {},
    nodeShapes: {},
    defaultNodeShape: "rect",
    defaultArrowHead: "filled",
    defaultLineStyle: "solid",
    defaultStrokeWidth: 2,
    scheduleEdgeStyles: {},
  };
}

export function snapPoint(x: number, y: number, enabled: boolean, gridSize = NETWORK_GRID_STEP): NodePosition {
  if (!enabled || gridSize <= 1) return { x: Math.round(x), y: Math.round(y) };
  return {
    x: Math.round(x / gridSize) * gridSize,
    y: Math.round(y / gridSize) * gridSize,
  };
}

export function createFlowEdge(
  fromRowId: string,
  toRowId: string,
  opts: {
    id?: string;
    style?: FlowEdgeStyle;
    label?: string;
    color?: string;
    arrowHead?: ArrowHead;
    lineStyle?: EdgeLineStyle;
    strokeWidth?: number;
    routing?: NetworkRouting;
  } = {},
): FlowEdge {
  const id =
    opts.id ??
    `fedge_${globalThis.crypto?.randomUUID?.().replace(/-/g, "").slice(0, 12) ?? Math.random().toString(36).slice(2, 12)}`;
  return {
    id,
    fromRowId,
    toRowId,
    style: opts.style ?? "solid",
    label: opts.label?.trim() ?? "",
    ...(opts.color ? { color: opts.color } : {}),
    ...(opts.arrowHead ? { arrowHead: opts.arrowHead } : {}),
    ...(opts.lineStyle ? { lineStyle: opts.lineStyle } : {}),
    ...(opts.strokeWidth !== undefined ? { strokeWidth: opts.strokeWidth } : {}),
    ...(opts.routing ? { routing: opts.routing } : {}),
  };
}

export interface RectNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type AlignEdge = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type DistributeAxis = "horizontal" | "vertical";

/** Align a set of boxes along a common horizontal or vertical reference. */
export function alignNodePositions(
  nodes: readonly RectNode[],
  edge: AlignEdge,
): Record<string, NodePosition> {
  if (nodes.length < 2) return {};
  const minX = Math.min(...nodes.map((n) => n.x));
  const maxR = Math.max(...nodes.map((n) => n.x + n.w));
  const avgCenterX = (minX + maxR) / 2;
  const minY = Math.min(...nodes.map((n) => n.y));
  const maxB = Math.max(...nodes.map((n) => n.y + n.h));
  const avgMiddleY = (minY + maxB) / 2;

  const out: Record<string, NodePosition> = {};
  for (const n of nodes) {
    let x = n.x;
    let y = n.y;
    switch (edge) {
      case "left":
        x = minX;
        break;
      case "center":
        x = Math.round(avgCenterX - n.w / 2);
        break;
      case "right":
        x = maxR - n.w;
        break;
      case "top":
        y = minY;
        break;
      case "middle":
        y = Math.round(avgMiddleY - n.h / 2);
        break;
      case "bottom":
        y = maxB - n.h;
        break;
    }
    out[n.id] = { x, y };
  }
  return out;
}

export const NETWORK_ARRANGE_PRESETS = ["pdm", "tree", "status"] as const;
export type NetworkArrangePreset = (typeof NETWORK_ARRANGE_PRESETS)[number];

export interface ArrangeInputRow {
  rowId: string;
  parentId?: string | null;
  statusKey?: string;
  layer?: number;
}

/**
 * Compute deterministic auto-arrange node positions for Network Canvas presets:
 * - `pdm`: left-to-right columns by logic/dependency layer
 * - `tree`: top-down hierarchy rows by outline depth
 * - `status`: swimlane columns grouped by status/lane key
 */
export function computeArrangePositions(
  rows: readonly ArrangeInputRow[],
  preset: NetworkArrangePreset,
  dims: { nodeW?: number; nodeH?: number; gapX?: number; gapY?: number; padX?: number; padY?: number } = {},
): Record<string, NodePosition> {
  const nodeW = dims.nodeW ?? 220;
  const nodeH = dims.nodeH ?? 96;
  const gapX = dims.gapX ?? 72;
  const gapY = dims.gapY ?? 24;
  const padX = dims.padX ?? 32;
  const padY = dims.padY ?? 32;
  const out: Record<string, NodePosition> = {};
  if (rows.length === 0) return out;

  if (preset === "status") {
    const groups = new Map<string, ArrangeInputRow[]>();
    for (const r of rows) {
      const k = (r.statusKey ?? "").trim() || "Uncategorized";
      const list = groups.get(k);
      if (list) list.push(r);
      else groups.set(k, [r]);
    }
    let col = 0;
    for (const group of groups.values()) {
      for (let i = 0; i < group.length; i++) {
        out[group[i]!.rowId] = {
          x: padX + col * (nodeW + gapX),
          y: padY + i * (nodeH + gapY),
        };
      }
      col += 1;
    }
    return out;
  }

  if (preset === "tree") {
    const byId = new Map(rows.map((r) => [r.rowId, r]));
    const depthCache = new Map<string, number>();
    const depthOf = (id: string, seen = new Set<string>()): number => {
      const cached = depthCache.get(id);
      if (cached !== undefined) return cached;
      if (seen.has(id)) return 0;
      seen.add(id);
      const pid = byId.get(id)?.parentId;
      const d = pid && byId.has(pid) ? depthOf(pid, seen) + 1 : 0;
      depthCache.set(id, d);
      return d;
    };
    const tiers = new Map<number, ArrangeInputRow[]>();
    for (const r of rows) {
      const d = depthOf(r.rowId);
      const list = tiers.get(d);
      if (list) list.push(r);
      else tiers.set(d, [r]);
    }
    const sortedDepths = [...tiers.keys()].sort((a, b) => a - b);
    for (const d of sortedDepths) {
      const tier = tiers.get(d) ?? [];
      for (let i = 0; i < tier.length; i++) {
        out[tier[i]!.rowId] = {
          x: padX + i * (nodeW + Math.round(gapX * 0.5)),
          y: padY + d * (nodeH + gapY * 2),
        };
      }
    }
    return out;
  }

  // "pdm": left-to-right columns by `layer`
  const layers = new Map<number, ArrangeInputRow[]>();
  for (const r of rows) {
    const l = Math.max(0, r.layer ?? 0);
    const list = layers.get(l);
    if (list) list.push(r);
    else layers.set(l, [r]);
  }
  const sortedLayers = [...layers.keys()].sort((a, b) => a - b);
  for (let colIdx = 0; colIdx < sortedLayers.length; colIdx++) {
    const group = layers.get(sortedLayers[colIdx]!) ?? [];
    for (let i = 0; i < group.length; i++) {
      out[group[i]!.rowId] = {
        x: padX + colIdx * (nodeW + gapX),
        y: padY + i * (nodeH + gapY),
      };
    }
  }
  return out;
}

/** Evenly distribute 3+ boxes between the outermost edges along an axis. */
export function distributeNodePositions(
  nodes: readonly RectNode[],
  axis: DistributeAxis,
): Record<string, NodePosition> {
  if (nodes.length < 3) return {};
  const sorted = [...nodes].sort((a, b) => (axis === "horizontal" ? a.x - b.x : a.y - b.y));
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const out: Record<string, NodePosition> = {};

  if (axis === "horizontal") {
    const totalBoxW = sorted.reduce((sum, n) => sum + n.w, 0);
    const totalSpan = last.x + last.w - first.x;
    const gap = (totalSpan - totalBoxW) / (sorted.length - 1);
    let cursor = first.x;
    for (const n of sorted) {
      out[n.id] = { x: Math.round(cursor), y: n.y };
      cursor += n.w + gap;
    }
  } else {
    const totalBoxH = sorted.reduce((sum, n) => sum + n.h, 0);
    const totalSpan = last.y + last.h - first.y;
    const gap = (totalSpan - totalBoxH) / (sorted.length - 1);
    let cursor = first.y;
    for (const n of sorted) {
      out[n.id] = { x: n.x, y: Math.round(cursor) };
      cursor += n.h + gap;
    }
  }
  return out;
}
