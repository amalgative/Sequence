import { test } from "node:test";
import assert from "node:assert/strict";
import {
  nextStepSizeFromWheel,
  nextZoomFromWheel,
  shouldCanvasWheelZoom,
  wheelZoomDeltaPx,
} from "./zoomWheel";

test("shouldCanvasWheelZoom triggers for ctrl, meta, and shift", () => {
  assert.equal(shouldCanvasWheelZoom({ ctrlKey: false, metaKey: false, shiftKey: false }), false);
  assert.equal(shouldCanvasWheelZoom({ ctrlKey: true, metaKey: false, shiftKey: false }), true);
  assert.equal(shouldCanvasWheelZoom({ ctrlKey: false, metaKey: true, shiftKey: false }), true);
  assert.equal(shouldCanvasWheelZoom({ ctrlKey: false, metaKey: false, shiftKey: true }), true);
});

test("wheelZoomDeltaPx picks dominant axis for Shift+wheel deltaX swap and normalizes units", () => {
  // Standard vertical wheel
  assert.equal(wheelZoomDeltaPx({ deltaX: 0, deltaY: -40, deltaMode: 0 }), -40);
  // Linux/macOS Shift+wheel remapped to deltaX
  assert.equal(wheelZoomDeltaPx({ deltaX: 40, deltaY: 0, deltaMode: 0 }), 40);
  // Firefox line units (3 lines = 48px)
  assert.equal(wheelZoomDeltaPx({ deltaX: 0, deltaY: 3, deltaMode: 1 }), 48);
  // Clamping prevents jumpy mouse wheel notches
  assert.equal(wheelZoomDeltaPx({ deltaX: 0, deltaY: -240, deltaMode: 0 }), -60);
  assert.equal(wheelZoomDeltaPx({ deltaX: 300, deltaY: 0, deltaMode: 0 }), 60);
});

test("nextZoomFromWheel zooms in on negative delta and clamps within bounds", () => {
  const zoomedIn = nextZoomFromWheel(1, -40, 0.25, 2.5, 0.0025);
  assert.ok(zoomedIn > 1);
  const zoomedOut = nextZoomFromWheel(1, 40, 0.25, 2.5, 0.0025);
  assert.ok(zoomedOut < 1);
  assert.equal(nextZoomFromWheel(2.45, -60, 0.25, 2.5, 0.01), 2.5);
  assert.equal(nextZoomFromWheel(0.28, 60, 0.25, 2.5, 0.01), 0.25);
});

test("nextStepSizeFromWheel grows/shrinks Calendar day height within bounds", () => {
  assert.ok(nextStepSizeFromWheel(112, -40, 68, 260, 0.35) > 112);
  assert.ok(nextStepSizeFromWheel(112, 40, 68, 260, 0.35) < 112);
  assert.equal(nextStepSizeFromWheel(255, -60, 68, 260, 0.5), 260);
  assert.equal(nextStepSizeFromWheel(72, 60, 68, 260, 0.5), 68);
});
