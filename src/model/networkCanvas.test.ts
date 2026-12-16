import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NetworkCanvasSchema,
  alignNodePositions,
  createFlowEdge,
  defaultNetworkCanvas,
  distributeNodePositions,
  snapPoint,
} from "./networkCanvas";

test("NetworkCanvasSchema defaults and flow edge helpers", () => {
  const def = defaultNetworkCanvas();
  assert.deepStrictEqual(NetworkCanvasSchema.parse({}), def);
  const edge = createFlowEdge("row_a", "row_b", { style: "decision", label: " Approved ", color: "#22a06b" });
  assert.equal(edge.label, "Approved");
  assert.equal(edge.style, "decision");
  assert.deepStrictEqual(snapPoint(31, 49, true, 20), { x: 40, y: 40 });
  assert.deepStrictEqual(snapPoint(31.4, 49.2, false), { x: 31, y: 49 });
});

test("alignNodePositions and distributeNodePositions position boxes predictably", () => {
  const boxes = [
    { id: "a", x: 20, y: 10, w: 100, h: 40 },
    { id: "b", x: 200, y: 50, w: 100, h: 40 },
    { id: "c", x: 400, y: 30, w: 100, h: 40 },
  ];

  const leftAligned = alignNodePositions(boxes, "left");
  assert.equal(leftAligned.a!.x, 20);
  assert.equal(leftAligned.b!.x, 20);
  assert.equal(leftAligned.c!.x, 20);

  const topAligned = alignNodePositions(boxes, "top");
  assert.equal(topAligned.b!.y, 10);
  assert.equal(topAligned.c!.y, 10);

  // Horizontal span: 20..500 = 480; total box width = 300; gap = 90 -> x = 20, 210, 400
  const distH = distributeNodePositions(boxes, "horizontal");
  assert.equal(distH.a!.x, 20);
  assert.equal(distH.b!.x, 210);
  assert.equal(distH.c!.x, 400);
});
