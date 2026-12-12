/**
 * The rubber band scrolls the timeline when it is dragged past an edge (2026-10-07) —
 * `autoScrollStep` and `clampToContent` in `./multiSelect.ts`. The gesture itself (scrolling while
 * held, stopping on release and on Esc) is driven in `tools/probes/gantt-band-autoscroll.steps.mjs`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTO_SCROLL_MAX, AUTO_SCROLL_RATE, AUTO_SCROLL_ZONE, autoScrollStep, clampToContent } from "./multiSelect";

// A pane from x = 100 to x = 900.
const LO = 100;
const HI = 900;

test("well inside the pane: no scroll at all", () => {
  for (const p of [LO + AUTO_SCROLL_ZONE, 500, HI - AUTO_SCROLL_ZONE]) assert.equal(autoScrollStep(p, LO, HI), 0, `at ${p}`);
});

test("past the FAR edge: forward, faster the further past", () => {
  const near = autoScrollStep(HI + 4, LO, HI);
  const far = autoScrollStep(HI + 40, LO, HI);
  assert.ok(near > 0, `just past the edge scrolls forward (${near})`);
  assert.ok(far > near, `further past scrolls faster (${near} → ${far})`);
  // Proportional: the depth past the inner edge, times the rate.
  assert.equal(far, Math.ceil((40 + AUTO_SCROLL_ZONE) * AUTO_SCROLL_RATE));
});

test("past the NEAR edge: backward, by the same rule", () => {
  assert.equal(autoScrollStep(LO - 40, LO, HI), -autoScrollStep(HI + 40, LO, HI));
  assert.ok(autoScrollStep(LO - 4, LO, HI) < 0);
});

test("⚠ within the zone just INSIDE the edge it already scrolls — a pane flush with the screen's edge leaves nowhere past it", () => {
  assert.ok(autoScrollStep(HI - 1, LO, HI) > 0);
  assert.ok(autoScrollStep(LO + 1, LO, HI) < 0);
});

test("never faster than the cap, however far the pointer goes", () => {
  assert.equal(autoScrollStep(HI + 10_000, LO, HI), AUTO_SCROLL_MAX);
  assert.equal(autoScrollStep(LO - 10_000, LO, HI), -AUTO_SCROLL_MAX);
});

test("⚠ the band's corner is kept inside the content — a band past it would grow the box it scrolls", () => {
  assert.deepEqual(clampToContent({ x: 1200, y: -30 }, 1000, 600), { x: 1000, y: 0 });
  assert.deepEqual(clampToContent({ x: -5, y: 900 }, 1000, 600), { x: 0, y: 600 });
  assert.deepEqual(clampToContent({ x: 400, y: 300 }, 1000, 600), { x: 400, y: 300 });
});
