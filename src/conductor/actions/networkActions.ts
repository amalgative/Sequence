import { z } from "zod";
import { register, store } from "./context";
import {
  ARROW_HEADS,
  computeArrangePositions,
  createFlowEdge,
  defaultNetworkCanvas,
  EDGE_LINE_STYLES,
  FLOW_EDGE_STYLES,
  NETWORK_ARRANGE_PRESETS,
  NETWORK_MODES,
  NETWORK_ROUTINGS,
  NODE_SHAPES,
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
    arrowHead: z.enum(ARROW_HEADS).optional(),
    lineStyle: z.enum(EDGE_LINE_STYLES).optional(),
    strokeWidth: z.number().min(1).max(5).optional(),
    routing: z.enum(NETWORK_ROUTINGS).optional(),
  }),
  handler: ({ fromRowId, toRowId, style, label, color, arrowHead, lineStyle, strokeWidth, routing }) => {
    if (fromRowId === toRowId) return { error: "Cannot connect a card to itself." };
    const s = store();
    const valid = new Set(s.sheet.rows.map((r) => String(r.id)));
    if (!valid.has(fromRowId) || !valid.has(toRowId)) return { error: "One or both target cards no longer exist." };
    const edge = createFlowEdge(fromRowId, toRowId, { style, label, color, arrowHead, lineStyle, strokeWidth, routing });
    s.setNetworkLayout((prev) => ({ ...prev, flowEdges: [...prev.flowEdges, edge] }));
    return { added: edge.id, edge };
  },
});

register({
  name: "network.updateFlowEdge",
  title: "Update network flow connector",
  summary: "Edit the style, arrowhead, line dash, thickness, routing, label, or colour of a flow connector",
  description: "Change the label, visual style, arrowhead, line dash, stroke width, routing, or colour of a Network flow edge.",
  kind: "mutate",
  params: z.object({
    edgeId: z.string().min(1),
    style: z.enum(FLOW_EDGE_STYLES).optional(),
    label: z.string().optional(),
    color: z.string().nullable().optional(),
    arrowHead: z.enum(ARROW_HEADS).nullable().optional(),
    lineStyle: z.enum(EDGE_LINE_STYLES).nullable().optional(),
    strokeWidth: z.number().min(1).max(5).nullable().optional(),
    routing: z.enum(NETWORK_ROUTINGS).nullable().optional(),
  }),
  handler: ({ edgeId, style, label, color, arrowHead, lineStyle, strokeWidth, routing }) => {
    const cur = currentLayout();
    const idx = cur.flowEdges.findIndex((e) => e.id === edgeId);
    if (idx < 0) return { error: `No flow connector ${edgeId}.` };
    const prev = cur.flowEdges[idx]!;
    const updated = {
      ...prev,
      ...(style !== undefined ? { style } : {}),
      ...(label !== undefined ? { label: label.trim() } : {}),
      ...(color === null ? { color: undefined } : color !== undefined ? { color } : {}),
      ...(arrowHead === null ? { arrowHead: undefined } : arrowHead !== undefined ? { arrowHead } : {}),
      ...(lineStyle === null ? { lineStyle: undefined } : lineStyle !== undefined ? { lineStyle } : {}),
      ...(strokeWidth === null ? { strokeWidth: undefined } : strokeWidth !== undefined ? { strokeWidth } : {}),
      ...(routing === null ? { routing: undefined } : routing !== undefined ? { routing } : {}),
    };
    const nextEdges = cur.flowEdges.map((e, i) => (i === idx ? updated : e));
    store().setNetworkLayout((prevLayout) => ({ ...prevLayout, flowEdges: nextEdges }));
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

register({
  name: "network.setNodeShape",
  title: "Set network card shape",
  summary: "Choose a geometric shape (rectangle, rounded, pill, diamond, hexagon, parallelogram, or document) for cards",
  description: "Assign or reset the card shape for one or more Network rows, or update the canvas default shape.",
  kind: "mutate",
  params: z.object({
    rowIds: z.array(z.string().min(1)).default([]),
    shape: z.enum(NODE_SHAPES).nullable(),
    setDefault: z.boolean().optional(),
  }),
  handler: ({ rowIds, shape, setDefault }) => {
    store().setNetworkLayout((prev) => {
      const nextShapes = { ...(prev.nodeShapes ?? {}) };
      for (const id of rowIds) {
        if (!shape) delete nextShapes[id];
        else nextShapes[id] = shape;
      }
      return {
        ...prev,
        nodeShapes: nextShapes,
        ...(setDefault && shape ? { defaultNodeShape: shape } : {}),
      };
    });
    return { shaped: rowIds.length, shape, defaultNodeShape: store().sheet.networkLayout?.defaultNodeShape ?? "rect" };
  },
});

register({
  name: "network.setEdgeDefaults",
  title: "Set network connector defaults",
  summary: "Configure default arrowhead, line dash, thickness, and routing for Network links",
  description: "Update the canvas-wide default arrowhead style, line dash style, stroke width, or path routing (`curved`, `orthogonal`, `straight`).",
  kind: "mutate",
  params: z.object({
    arrowHead: z.enum(ARROW_HEADS).optional(),
    lineStyle: z.enum(EDGE_LINE_STYLES).optional(),
    strokeWidth: z.number().min(1).max(5).optional(),
    routing: z.enum(NETWORK_ROUTINGS).optional(),
  }),
  handler: ({ arrowHead, lineStyle, strokeWidth, routing }) => {
    store().setNetworkLayout((prev) => ({
      ...prev,
      ...(arrowHead !== undefined ? { defaultArrowHead: arrowHead } : {}),
      ...(lineStyle !== undefined ? { defaultLineStyle: lineStyle } : {}),
      ...(strokeWidth !== undefined ? { defaultStrokeWidth: strokeWidth } : {}),
      ...(routing !== undefined ? { routing } : {}),
    }));
    const cur = currentLayout();
    return {
      defaultArrowHead: cur.defaultArrowHead,
      defaultLineStyle: cur.defaultLineStyle,
      defaultStrokeWidth: cur.defaultStrokeWidth,
      routing: cur.routing,
    };
  },
});

register({
  name: "network.styleScheduleEdge",
  title: "Style schedule dependency connector",
  summary: "Customize arrowhead, dash, colour, routing, width, or label of a CPM predecessor link",
  description: "Override the visual appearance of a schedule predecessor link (`fromRowId` -> `toRowId`) on the Network canvas.",
  kind: "mutate",
  params: z.object({
    fromRowId: z.string().min(1),
    toRowId: z.string().min(1),
    arrowHead: z.enum(ARROW_HEADS).nullable().optional(),
    lineStyle: z.enum(EDGE_LINE_STYLES).nullable().optional(),
    strokeWidth: z.number().min(1).max(5).nullable().optional(),
    color: z.string().nullable().optional(),
    label: z.string().nullable().optional(),
    routing: z.enum(NETWORK_ROUTINGS).nullable().optional(),
    clear: z.boolean().optional(),
  }),
  handler: ({ fromRowId, toRowId, arrowHead, lineStyle, strokeWidth, color, label, routing, clear }) => {
    const key = `${fromRowId}->${toRowId}`;
    store().setNetworkLayout((prev) => {
      const next = { ...(prev.scheduleEdgeStyles ?? {}) };
      if (clear) {
        delete next[key];
      } else {
        const merged = { ...(next[key] ?? {}) };
        if (arrowHead === null) delete merged.arrowHead;
        else if (arrowHead !== undefined) merged.arrowHead = arrowHead;
        if (lineStyle === null) delete merged.lineStyle;
        else if (lineStyle !== undefined) merged.lineStyle = lineStyle;
        if (strokeWidth === null) delete merged.strokeWidth;
        else if (strokeWidth !== undefined) merged.strokeWidth = strokeWidth;
        if (color === null || color === "") delete merged.color;
        else if (color !== undefined) merged.color = color;
        if (label === null || label === "") delete merged.label;
        else if (label !== undefined) merged.label = label.trim();
        if (routing === null) delete merged.routing;
        else if (routing !== undefined) merged.routing = routing;
        if (Object.keys(merged).length === 0) delete next[key];
        else next[key] = merged;
      }
      return { ...prev, scheduleEdgeStyles: next };
    });
    return { key, style: currentLayout().scheduleEdgeStyles?.[key] ?? null };
  },
});
