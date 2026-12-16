import { z } from "zod";
import { register, store } from "./context";
import {
  computeArrangePositions,
  createFlowEdge,
  defaultNetworkCanvas,
  FLOW_EDGE_STYLES,
  NETWORK_ARRANGE_PRESETS,
  NETWORK_MODES,
  NETWORK_ROUTINGS,
  type NetworkCanvas,
} from "../../model/networkCanvas";

function currentLayout(): NetworkCanvas {
  return store().sheet.networkLayout ?? defaultNetworkCanvas();
}

register({
  name: "network.setMode",
  title: "Set network mode",
  summary: "Switch how the Network view connects items: schedule, flow, hierarchy, or hybrid",
  description: "Choose whether the Network canvas displays CPM schedule logic, free-form flow edges, WBS hierarchy links, or both schedule and flow links.",
  kind: "mutate",
  params: z.object({
    mode: z.enum(NETWORK_MODES),
  }),
  handler: ({ mode }) => {
    store().setNetworkLayout((prev) => ({ ...prev, mode }));
    return { mode };
  },
});

register({
  name: "network.setRouting",
  title: "Set network routing & grid snap",
  summary: "Toggle curved or orthogonal elbow connectors and 20px grid snapping in Network view",
  description: "Update the Network canvas connector routing style (`curved` or `orthogonal`) and optional `snapToGrid` toggle.",
  kind: "mutate",
  params: z.object({
    routing: z.enum(NETWORK_ROUTINGS).optional(),
    snapToGrid: z.boolean().optional(),
  }),
  handler: ({ routing, snapToGrid }) => {
    let savedRouting = currentLayout().routing;
    let savedSnap = currentLayout().snapToGrid;
    store().setNetworkLayout((prev) => {
      savedRouting = routing ?? prev.routing;
      savedSnap = snapToGrid ?? prev.snapToGrid;
      return { ...prev, routing: savedRouting, snapToGrid: savedSnap };
    });
    return { routing: savedRouting, snapToGrid: savedSnap };
  },
});

register({
  name: "network.moveNodes",
  title: "Move network cards",
  summary: "Save custom positions for one or more cards on the Network canvas",
  description: "Update saved `(x, y)` coordinates for one or more rows on the Network diagram in a single undo step.",
  kind: "mutate",
  params: z.object({
    positions: z.record(z.string(), z.object({ x: z.number().finite(), y: z.number().finite() })),
  }),
  handler: ({ positions }) => {
    let moved = 0;
    store().setNetworkLayout((prev) => {
      const merged = { ...prev.positions };
      for (const [rowId, pos] of Object.entries(positions as Record<string, { x: number; y: number }>)) {
        merged[rowId] = { x: Math.max(16, Math.round(pos.x)), y: Math.max(16, Math.round(pos.y)) };
        moved += 1;
      }
      return { ...prev, positions: merged };
    });
    return { moved };
  },
});

register({
  name: "network.autoArrange",
  title: "Auto-arrange network canvas",
  summary: "Arrange cards automatically using PDM layers, WBS tree, or Status columns",
  description: "Re-lay out all Network cards with a clean preset (`pdm` resets to dependency layers, `tree` groups by outline depth, `status` groups by dropdown column).",
  kind: "mutate",
  params: z.object({
    preset: z.enum(NETWORK_ARRANGE_PRESETS).default("pdm"),
  }),
  handler: ({ preset }) => {
    const s = store();
    if (preset === "pdm") {
      s.setNetworkLayout((prev) => ({ ...prev, positions: {} }));
      return { preset, arranged: s.sheet.rows.length };
    }
    const statusCol = s.sheet.columns.find((c) => c.type === "dropdown" || c.type === "contact" || c.type === "symbol");
    const inputs = s.sheet.rows.map((r) => ({
      rowId: String(r.id),
      parentId: r.parentId ? String(r.parentId) : null,
      statusKey: statusCol ? String(r.cells[statusCol.id] ?? "").trim() : "",
    }));
    const positions = computeArrangePositions(inputs, preset);
    s.setNetworkLayout((prev) => ({ ...prev, positions }));
    return { preset, arranged: Object.keys(positions).length };
  },
});

register({
  name: "network.addFlowEdge",
  title: "Add network flow connector",
  summary: "Draw a custom flow connector between two cards on the Network canvas",
  description: "Add a custom flow edge between any two rows (`solid`, `dashed`, `bidirectional`, or `decision`), supporting non-scheduled sheets and loops.",
  kind: "mutate",
  params: z.object({
    fromRowId: z.string().min(1),
    toRowId: z.string().min(1),
    style: z.enum(FLOW_EDGE_STYLES).default("solid"),
    label: z.string().default(""),
    color: z.string().optional(),
  }),
  handler: ({ fromRowId, toRowId, style, label, color }) => {
    if (fromRowId === toRowId) return { error: "Cannot connect a card to itself." };
    const s = store();
    const valid = new Set(s.sheet.rows.map((r) => String(r.id)));
    if (!valid.has(fromRowId) || !valid.has(toRowId)) return { error: "One or both target cards no longer exist." };
    const edge = createFlowEdge(fromRowId, toRowId, { style, label, color });
    s.setNetworkLayout((prev) => ({ ...prev, flowEdges: [...prev.flowEdges, edge] }));
    return { added: edge.id, edge };
  },
});

register({
  name: "network.updateFlowEdge",
  title: "Update network flow connector",
  summary: "Edit the style, label, or colour of an existing custom flow connector",
  description: "Change the label, visual style (`solid`, `dashed`, `bidirectional`, `decision`), or colour of a Network flow edge.",
  kind: "mutate",
  params: z.object({
    edgeId: z.string().min(1),
    style: z.enum(FLOW_EDGE_STYLES).optional(),
    label: z.string().optional(),
    color: z.string().nullable().optional(),
  }),
  handler: ({ edgeId, style, label, color }) => {
    const cur = currentLayout();
    const idx = cur.flowEdges.findIndex((e) => e.id === edgeId);
    if (idx < 0) return { error: `No flow connector ${edgeId}.` };
    const prev = cur.flowEdges[idx]!;
    const updated = {
      ...prev,
      ...(style !== undefined ? { style } : {}),
      ...(label !== undefined ? { label: label.trim() } : {}),
      ...(color === null ? { color: undefined } : color !== undefined ? { color } : {}),
    };
    const nextEdges = cur.flowEdges.map((e, i) => (i === idx ? updated : e));
    store().setNetworkLayout((prev) => ({ ...prev, flowEdges: nextEdges }));
    return { updated: edgeId, edge: updated };
  },
});

register({
  name: "network.removeFlowEdge",
  title: "Remove network flow connector",
  summary: "Delete a custom flow connector from the Network canvas",
  description: "Remove a custom flow connector by id in a single undo step.",
  kind: "mutate",
  params: z.object({
    edgeId: z.string().min(1),
  }),
  handler: ({ edgeId }) => {
    const cur = currentLayout();
    const nextEdges = cur.flowEdges.filter((e) => e.id !== edgeId);
    if (nextEdges.length === cur.flowEdges.length) return { error: `No flow connector ${edgeId}.` };
    store().setNetworkLayout((prev) => ({ ...prev, flowEdges: nextEdges }));
    return { removed: edgeId };
  },
});

register({
  name: "network.setNodeColor",
  title: "Color network cards",
  summary: "Apply or clear a color accent on one or more Network cards",
  description: "Set or clear an accent colour for selected row cards on the Network canvas in one undo step.",
  kind: "mutate",
  params: z.object({
    rowIds: z.array(z.string().min(1)).min(1),
    color: z.string().nullable(),
  }),
  handler: ({ rowIds, color }) => {
    store().setNetworkLayout((prev) => {
      const nextColors = { ...(prev.nodeColors ?? {}) };
      for (const id of rowIds) {
        if (!color) delete nextColors[id];
        else nextColors[id] = color;
      }
      return { ...prev, nodeColors: nextColors };
    });
    return { colored: rowIds.length, color };
  },
});
