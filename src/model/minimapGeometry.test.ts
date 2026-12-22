import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeMinimapBounds,
  minimapClientToWorld,
  minimapDragDeltaToScroll,
  minimapViewportScale,
  worldCenterToScroll,
} from "./minimapGeometry";

test("computeMinimapBounds includes negative coords and full viewport with padding", () => {
  const bounds = computeMinimapBounds(
    [
      { x: -120, y: -40, w: 200, h: 120 },
      { x: 900, y: 600, w: 240, h: 200 },
    ],
    { x: 400, y: 100, w: 1200, h: 700 },
    50,
  );
  assert.equal(bounds.minX, -170);
  assert.equal(bounds.minY, -90);
  // maxX = max(80, 1140, 1600) = 1600 -> width = (1600 - (-120)) + 100 = 1820
  assert.equal(bounds.width, 1820);
  // maxY = max(80, 800, 800) = 800 -> height = (800 - (-40)) + 100 = 940
  assert.equal(bounds.height, 940);
});

test("computeMinimapBounds handles empty item list cleanly", () => {
  const bounds = computeMinimapBounds([], null, 48);
  assert.equal(bounds.minX, 0);
  assert.equal(bounds.minY, 0);
  assert.ok(bounds.width >= 200);
  assert.ok(bounds.height >= 140);
});

test("minimapClientToWorld accurately accounts for xMidYMid meet letterboxing", () => {
  const bounds = { minX: 0, minY: 0, width: 1000, height: 1000 };
  const svgRect = { left: 10, top: 20, width: 200, height: 100 };
  const { scale, offsetX, offsetY } = minimapViewportScale(200, 100, bounds);
  assert.equal(scale, 0.1);
  assert.equal(offsetX, 50);
  assert.equal(offsetY, 0);

  // Center of SVG -> center of world
  const center = minimapClientToWorld(110, 70, svgRect, bounds);
  assert.equal(Math.round(center.x), 500);
  assert.equal(Math.round(center.y), 500);

  // Left letterbox margin clamps cleanly to bounds.minX
  const farLeft = minimapClientToWorld(12, 70, svgRect, bounds);
  assert.equal(farLeft.x, 0);
});

test("worldCenterToScroll centers and clamps scroll offsets", () => {
  const mid = worldCenterToScroll(500, 400, 1, 400, 300, 1000, 800);
  assert.deepEqual(mid, { left: 300, top: 250 });

  const clampedLow = worldCenterToScroll(50, 40, 1, 400, 300, 1000, 800);
  assert.deepEqual(clampedLow, { left: 0, top: 0 });

  const clampedHigh = worldCenterToScroll(2000, 2000, 1, 400, 300, 1000, 800);
  assert.deepEqual(clampedHigh, { left: 1000, top: 800 });
});

test("minimapDragDeltaToScroll maps viewport drag 1:1 into scroll space", () => {
  const bounds = { minX: 0, minY: 0, width: 1000, height: 500 };
  const next = minimapDragDeltaToScroll(
    100,
    50,
    20,
    10,
    { width: 200, height: 100 },
    bounds,
    1,
    1000,
    800,
  );
  // scale = 0.2 -> 20px drag = 100 world px -> scrollLeft = 200, scrollTop = 100
  assert.deepEqual(next, { left: 200, top: 100 });
});
