import test from "node:test";
import assert from "node:assert/strict";
import { computeDropdownStyle, computeSubmenuStyle } from "./menuPosition";

test("computeDropdownStyle clamps maxHeight to viewport below trigger and flips right on narrow viewports", () => {
  const normal = computeDropdownStyle({
    triggerRect: { left: 100, bottom: 28 },
    menuWidth: 250,
    viewport: { width: 1200, height: 420 },
  });
  assert.equal(normal.left, 0);
  assert.equal(normal.right, undefined);
  assert.equal(normal.maxHeight, 420 - 28 - 8);

  const clampedFloor = computeDropdownStyle({
    triggerRect: { left: 100, bottom: 180 },
    menuWidth: 250,
    viewport: { width: 1200, height: 220 },
  });
  assert.equal(clampedFloor.maxHeight, 120);

  const flipped = computeDropdownStyle({
    triggerRect: { left: 820, bottom: 28 },
    menuWidth: 250,
    viewport: { width: 900, height: 600 },
  });
  assert.equal(flipped.left, "auto");
  assert.equal(flipped.right, 0);
});

test("computeSubmenuStyle opens right when room, flips left near right edge, and clamps vertically", () => {
  const right = computeSubmenuStyle({
    anchorRect: { left: 50, right: 300, top: 80 },
    menuSize: { width: 220, height: 180 },
    viewport: { width: 1200, height: 800 },
  });
  assert.deepEqual(right, { position: "fixed", left: 298, top: 75, maxHeight: 717 });

  const flippedLeft = computeSubmenuStyle({
    anchorRect: { left: 700, right: 950, top: 80 },
    menuSize: { width: 220, height: 180 },
    viewport: { width: 1024, height: 800 },
  });
  assert.deepEqual(flippedLeft, { position: "fixed", left: 482, top: 75, maxHeight: 717 });

  const shortViewport = computeSubmenuStyle({
    anchorRect: { left: 50, right: 300, top: 260 },
    menuSize: { width: 220, height: 420 },
    viewport: { width: 1200, height: 340 },
  });
  assert.equal(shortViewport.top, 8);
  assert.equal(shortViewport.maxHeight, 324);
});

test("computeDropdownStyle and computeSubmenuStyle divide coordinates by chrome zoom", () => {
  const drop = computeDropdownStyle({
    triggerRect: { left: 100, bottom: 42 },
    menuWidth: 250,
    viewport: { width: 1200, height: 462 },
    zoom: 1.5,
  });
  assert.equal(drop.maxHeight, Math.floor((462 - 42 - 8) / 1.5));

  const sub = computeSubmenuStyle({
    anchorRect: { left: 75, right: 300, top: 155 },
    menuSize: { width: 210, height: 150 },
    viewport: { width: 1200, height: 900 },
    zoom: 1.25,
  });
  assert.equal(sub.left, 298 / 1.25);
  assert.equal(sub.top, 150 / 1.25);
  assert.equal(sub.maxHeight, (900 - 150 - 8) / 1.25);
});
