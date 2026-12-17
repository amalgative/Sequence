/**
 * Pure wire op schemas and idempotent diff/apply reducers for per-row checklists
 * and Network Canvas state (prepared for Server protocol `1.5.0`).
 *
 * Pure module (`model/`): imports only `zod`, `./checklist`, and `./networkCanvas`.
 */

import { z } from "zod";
import { ChecklistItemSchema, type ChecklistItem } from "./checklist";
import {
  ARROW_HEADS,
  defaultNetworkCanvas,
  EDGE_LINE_STYLES,
  EdgeVisualStyleSchema,
  FLOW_EDGE_STYLES,
  FlowEdgeSchema,
  NETWORK_MODES,
  NETWORK_ROUTINGS,
  NODE_SHAPES,
  NodePositionSchema,
  type EdgeVisualStyle,
  type NetworkCanvas,
  type NodeShape,
} from "./networkCanvas";

export const ChecklistOpSchema = z
  .object({
    kind: z.literal("checklist.set"),
    rowId: z.string().min(1),
    items: z.array(ChecklistItemSchema),
    ts: z.number().int().nonnegative(),
    actor: z.string().optional(),
  })
  .strict();
export type ChecklistOp = z.infer<typeof ChecklistOpSchema>;

export const NetworkOpSchema = z
  .object({
    kind: z.literal("network.patch"),
    mode: z.enum(NETWORK_MODES).optional(),
    routing: z.enum(NETWORK_ROUTINGS).optional(),
    snapToGrid: z.boolean().optional(),
    positions: z.record(NodePositionSchema).optional(),
    removedPositions: z.array(z.string().min(1)).optional(),
    flowEdges: z.array(FlowEdgeSchema).optional(),
    nodeColors: z.record(z.string().nullable()).optional(),
    nodeShapes: z.record(z.enum(NODE_SHAPES).nullable()).optional(),
    defaultNodeShape: z.enum(NODE_SHAPES).optional(),
    defaultArrowHead: z.enum(ARROW_HEADS).optional(),
    defaultLineStyle: z.enum(EDGE_LINE_STYLES).optional(),
    defaultStrokeWidth: z.number().min(1).max(5).optional(),
    scheduleEdgeStyles: z.record(EdgeVisualStyleSchema.nullable()).optional(),
    ts: z.number().int().nonnegative(),
    actor: z.string().optional(),
  })
  .strict();
export type NetworkOp = z.infer<typeof NetworkOpSchema>;

export type CanvasExtendedOp = ChecklistOp | NetworkOp;

export const CanvasExtendedOpSchema = z.discriminatedUnion("kind", [
  ChecklistOpSchema,
  NetworkOpSchema,
]);

/** Diff two `sheet.checklists` maps into normalized `checklist.set` ops. */
export function diffChecklists(
  prev: Readonly<Record<string, readonly ChecklistItem[]>> | undefined,
  next: Readonly<Record<string, readonly ChecklistItem[]>> | undefined,
  meta: { ts: number; actor?: string },
): ChecklistOp[] {
  const prevMap = prev ?? {};
  const nextMap = next ?? {};
  const keys = new Set([...Object.keys(prevMap), ...Object.keys(nextMap)]);
  const ops: ChecklistOp[] = [];
  for (const rowId of keys) {
    const a = prevMap[rowId] ?? [];
    const b = nextMap[rowId] ?? [];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    ops.push({
      kind: "checklist.set",
      rowId,
      items: b.map((item) => ({ ...item })),
      ts: meta.ts,
      ...(meta.actor !== undefined ? { actor: meta.actor } : {}),
    });
  }
  return ops;
}

/** Apply a `checklist.set` op idempotently onto `sheet.checklists`. */
export function applyChecklistOp(
  current: Readonly<Record<string, readonly ChecklistItem[]>> | undefined,
  op: ChecklistOp,
): Record<string, ChecklistItem[]> | undefined {
  const out: Record<string, ChecklistItem[]> = {};
  for (const [k, v] of Object.entries(current ?? {})) {
    out[k] = v.map((i) => ({ ...i }));
  }
  if (op.items.length === 0) {
    delete out[op.rowId];
  } else {
    out[op.rowId] = op.items.map((i) => ({ ...i }));
  }
  return Object.keys(out).length ? out : undefined;
}

/** Compute a minimal `network.patch` op between two `NetworkCanvas` snapshots, or `null` if equal. */
export function diffNetworkLayout(
  prevRaw: NetworkCanvas | undefined,
  nextRaw: NetworkCanvas | undefined,
  meta: { ts: number; actor?: string },
): NetworkOp | null {
  const prev = prevRaw ?? defaultNetworkCanvas();
  const next = nextRaw ?? defaultNetworkCanvas();
  const patch: NetworkOp = {
    kind: "network.patch",
    ts: meta.ts,
    ...(meta.actor !== undefined ? { actor: meta.actor } : {}),
  };
  let changed = false;

  if (prev.mode !== next.mode) {
    patch.mode = next.mode;
    changed = true;
  }
  if (prev.routing !== next.routing) {
    patch.routing = next.routing;
    changed = true;
  }
  if (prev.snapToGrid !== next.snapToGrid) {
    patch.snapToGrid = next.snapToGrid;
    changed = true;
  }

  const posUpdates: Record<string, { x: number; y: number }> = {};
  const removedPositions: string[] = [];
  for (const [id, p] of Object.entries(next.positions)) {
    const oldP = prev.positions[id];
    if (!oldP || oldP.x !== p.x || oldP.y !== p.y) {
      posUpdates[id] = { x: p.x, y: p.y };
    }
  }
  for (const id of Object.keys(prev.positions)) {
    if (!(id in next.positions)) removedPositions.push(id);
  }
  if (Object.keys(posUpdates).length > 0) {
    patch.positions = posUpdates;
    changed = true;
  }
  if (removedPositions.length > 0) {
    patch.removedPositions = removedPositions;
    changed = true;
  }

  if (JSON.stringify(prev.flowEdges) !== JSON.stringify(next.flowEdges)) {
    patch.flowEdges = next.flowEdges.map((e) => ({ ...e }));
    changed = true;
  }

  const prevColors = prev.nodeColors ?? {};
  const nextColors = next.nodeColors ?? {};
  const colorPatch: Record<string, string | null> = {};
  for (const [id, c] of Object.entries(nextColors)) {
    if (prevColors[id] !== c) colorPatch[id] = c;
  }
  for (const id of Object.keys(prevColors)) {
    if (!(id in nextColors)) colorPatch[id] = null;
  }
  if (Object.keys(colorPatch).length > 0) {
    patch.nodeColors = colorPatch;
    changed = true;
  }

  const prevShapes = prev.nodeShapes ?? {};
  const nextShapes = next.nodeShapes ?? {};
  const shapePatch: Record<string, NodeShape | null> = {};
  for (const [id, s] of Object.entries(nextShapes)) {
    if (prevShapes[id] !== s) shapePatch[id] = s;
  }
  for (const id of Object.keys(prevShapes)) {
    if (!(id in nextShapes)) shapePatch[id] = null;
  }
  if (Object.keys(shapePatch).length > 0) {
    patch.nodeShapes = shapePatch;
    changed = true;
  }

  if (prev.defaultNodeShape !== next.defaultNodeShape) {
    patch.defaultNodeShape = next.defaultNodeShape;
    changed = true;
  }
  if (prev.defaultArrowHead !== next.defaultArrowHead) {
    patch.defaultArrowHead = next.defaultArrowHead;
    changed = true;
  }
  if (prev.defaultLineStyle !== next.defaultLineStyle) {
    patch.defaultLineStyle = next.defaultLineStyle;
    changed = true;
  }
  if (prev.defaultStrokeWidth !== next.defaultStrokeWidth) {
    patch.defaultStrokeWidth = next.defaultStrokeWidth;
    changed = true;
  }

  const prevEdgeStyles = prev.scheduleEdgeStyles ?? {};
  const nextEdgeStyles = next.scheduleEdgeStyles ?? {};
  const edgeStylePatch: Record<string, EdgeVisualStyle | null> = {};
  for (const [id, st] of Object.entries(nextEdgeStyles)) {
    if (JSON.stringify(prevEdgeStyles[id]) !== JSON.stringify(st)) edgeStylePatch[id] = { ...st };
  }
  for (const id of Object.keys(prevEdgeStyles)) {
    if (!(id in nextEdgeStyles)) edgeStylePatch[id] = null;
  }
  if (Object.keys(edgeStylePatch).length > 0) {
    patch.scheduleEdgeStyles = edgeStylePatch;
    changed = true;
  }

  return changed ? patch : null;
}

/** Apply a `network.patch` op idempotently onto `sheet.networkLayout`. */
export function applyNetworkOp(
  currentRaw: NetworkCanvas | undefined,
  op: NetworkOp,
): NetworkCanvas {
  const cur = currentRaw ?? defaultNetworkCanvas();
  const nextPositions = { ...cur.positions };
  for (const gone of op.removedPositions ?? []) {
    delete nextPositions[gone];
  }
  for (const [id, pos] of Object.entries(op.positions ?? {})) {
    nextPositions[id] = { x: pos.x, y: pos.y };
  }

  const nextColors = { ...(cur.nodeColors ?? {}) };
  for (const [id, color] of Object.entries(op.nodeColors ?? {})) {
    if (color === null || color === "") delete nextColors[id];
    else nextColors[id] = color;
  }

  const nextShapes = { ...(cur.nodeShapes ?? {}) };
  for (const [id, shape] of Object.entries(op.nodeShapes ?? {})) {
    if (shape === null) delete nextShapes[id];
    else nextShapes[id] = shape;
  }

  const nextEdgeStyles = { ...(cur.scheduleEdgeStyles ?? {}) };
  for (const [id, st] of Object.entries(op.scheduleEdgeStyles ?? {})) {
    if (st === null) delete nextEdgeStyles[id];
    else nextEdgeStyles[id] = { ...st };
  }

  return {
    mode: op.mode ?? cur.mode,
    routing: op.routing ?? cur.routing,
    snapToGrid: op.snapToGrid ?? cur.snapToGrid,
    positions: nextPositions,
    flowEdges: op.flowEdges ? op.flowEdges.map((e) => ({ ...e })) : [...cur.flowEdges],
    nodeColors: nextColors,
    nodeShapes: nextShapes,
    defaultNodeShape: op.defaultNodeShape ?? cur.defaultNodeShape,
    defaultArrowHead: op.defaultArrowHead ?? cur.defaultArrowHead,
    defaultLineStyle: op.defaultLineStyle ?? cur.defaultLineStyle,
    defaultStrokeWidth: op.defaultStrokeWidth ?? cur.defaultStrokeWidth,
    scheduleEdgeStyles: nextEdgeStyles,
  };
}

export { FLOW_EDGE_STYLES };
