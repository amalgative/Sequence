/**
 * Pure wire op schemas and idempotent diff/apply reducers for per-row checklists
 * and Network Canvas state (prepared for Server protocol `1.5.0`).
 *
 * Pure module (`model/`): imports only `zod`, `./checklist`, and `./networkCanvas`.
 */

import { z } from "zod";
import { ChecklistItemSchema, type ChecklistItem } from "./checklist";
import {
  defaultNetworkCanvas,
  FLOW_EDGE_STYLES,
  FlowEdgeSchema,
  NETWORK_MODES,
  NETWORK_ROUTINGS,
  NodePositionSchema,
  type NetworkCanvas,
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

  return {
    mode: op.mode ?? cur.mode,
    routing: op.routing ?? cur.routing,
    snapToGrid: op.snapToGrid ?? cur.snapToGrid,
    positions: nextPositions,
    flowEdges: op.flowEdges ? op.flowEdges.map((e) => ({ ...e })) : [...cur.flowEdges],
    nodeColors: nextColors,
  };
}

export { FLOW_EDGE_STYLES };
