import { test } from "node:test";
import assert from "node:assert/strict";
import { createFlowEdge, defaultNetworkCanvas } from "./networkCanvas";
import { applyChecklistOp, applyNetworkOp, diffChecklists, diffNetworkLayout } from "./canvasSync";

test("diffChecklists and applyChecklistOp converge and clean up empty lists", () => {
  const prev = {
    row_1: [{ id: "chk_1", text: "Pour", done: false }],
    row_2: [{ id: "chk_2", text: "Strip", done: false }],
  };
  const next = {
    row_1: [{ id: "chk_1", text: "Pour", done: true }],
  };
  const ops = diffChecklists(prev, next, { ts: 500, actor: "alex@example.com" });
  assert.equal(ops.length, 2);

  let merged: Record<string, { id: string; text: string; done: boolean }[]> | undefined = {
    row_1: [...prev.row_1],
    row_2: [...prev.row_2],
  };
  for (const op of ops) {
    merged = applyChecklistOp(merged, op);
  }
  assert.deepEqual(merged, next);
});

test("diffNetworkLayout and applyNetworkOp patch positions, edges, routing, shapes, arrows, and nodeColors idempotently", () => {
  const prev = defaultNetworkCanvas();
  const edge = createFlowEdge("row_1", "row_2", {
    id: "fedge_1",
    style: "decision",
    arrowHead: "diamond",
    lineStyle: "dotted",
    label: "Gate",
  });
  const next = {
    ...prev,
    mode: "hybrid" as const,
    routing: "straight" as const,
    positions: { row_1: { x: 100, y: 120 } },
    flowEdges: [edge],
    nodeColors: { row_1: "#16a34a" },
    nodeShapes: { row_1: "diamond" as const, row_2: "pill" as const },
    defaultNodeShape: "rounded" as const,
    defaultArrowHead: "open" as const,
    defaultLineStyle: "dashed" as const,
    defaultStrokeWidth: 3,
    scheduleEdgeStyles: { "row_1->row_2": { arrowHead: "both" as const, color: "#2563eb" } },
  };

  const patch = diffNetworkLayout(prev, next, { ts: 1000, actor: "sam@example.com" });
  assert.ok(patch);
  assert.equal(patch.mode, "hybrid");
  assert.equal(patch.routing, "straight");
  assert.deepEqual(patch.positions, { row_1: { x: 100, y: 120 } });
  assert.deepEqual(patch.nodeColors, { row_1: "#16a34a" });
  assert.deepEqual(patch.nodeShapes, { row_1: "diamond", row_2: "pill" });
  assert.equal(patch.defaultNodeShape, "rounded");
  assert.equal(patch.defaultArrowHead, "open");
  assert.equal(patch.defaultLineStyle, "dashed");
  assert.equal(patch.defaultStrokeWidth, 3);
  assert.deepEqual(patch.scheduleEdgeStyles, { "row_1->row_2": { arrowHead: "both", color: "#2563eb" } });

  const applied = applyNetworkOp(prev, patch);
  assert.deepEqual(applied, next);
  // Idempotent re-application
  assert.deepEqual(applyNetworkOp(applied, patch), next);
  assert.equal(diffNetworkLayout(applied, next, { ts: 1001 }), null);
});
