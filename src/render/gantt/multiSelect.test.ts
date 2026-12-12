/**
 * Which bars a rubber band touches, and what a press on a bar does to the selection —
 * `./multiSelect.ts` (2026-10-06).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BAND_START, bandBetween, barPressIntent, barsInBand, isBand } from "./multiSelect";
import type { BarBox } from "./hitTest";

const PX = 20;
/** Three bars on three rows, 24px apart, and a milestone on the fourth (its box has no width). */
const boxes = new Map<string, BarBox>([
  ["a", { x: 100, width: 100, y: 4, height: 16, role: "task" }],
  ["b", { x: 300, width: 60, y: 28, height: 16, role: "task" }],
  ["c", { x: 120, width: 40, y: 52, height: 16, role: "task" }],
  ["m", { x: 400, width: 0, y: 76, height: 16, role: "milestone" }],
]);
const ORDER = ["a", "b", "c", "m"];

test("a band selects every bar it TOUCHES — clipping the end of a long bar counts", () => {
  assert.deepEqual(barsInBand(boxes, bandBetween({ x: 190, y: 0 }, { x: 250, y: 60 }), ORDER, PX), ["a"], "only a's last 10px are inside");
  assert.deepEqual(barsInBand(boxes, bandBetween({ x: 90, y: 0 }, { x: 330, y: 70 }), ORDER, PX), ["a", "b", "c"]);
  assert.deepEqual(barsInBand(boxes, bandBetween({ x: 210, y: 0 }, { x: 290, y: 70 }), ORDER, PX), [], "the gap between bars touches none");
  assert.deepEqual(barsInBand(boxes, bandBetween({ x: 90, y: 21 }, { x: 330, y: 27 }), ORDER, PX), [], "nor the gap between rows");
  // Exactly on an edge is touching.
  assert.deepEqual(barsInBand(boxes, bandBetween({ x: 200, y: 20 }, { x: 205, y: 22 }), ORDER, PX), ["a"]);
  // …and so is a band whose RIGHT edge stops exactly on a bar's left edge (a starts at x 100).
  assert.deepEqual(barsInBand(boxes, bandBetween({ x: 40, y: 0 }, { x: 100, y: 10 }), ORDER, PX), ["a"]);
  assert.deepEqual(barsInBand(boxes, bandBetween({ x: 40, y: 0 }, { x: 99, y: 10 }), ORDER, PX), [], "control: a pixel short is not");
  // …and a band whose BOTTOM edge stops exactly on a bar's top edge (a's top is y 4).
  assert.deepEqual(barsInBand(boxes, bandBetween({ x: 150, y: 0 }, { x: 160, y: 4 }), ORDER, PX), ["a"]);
  assert.deepEqual(barsInBand(boxes, bandBetween({ x: 150, y: 0 }, { x: 160, y: 3 }), ORDER, PX), [], "control: a pixel short is not");
});

test("a milestone is its DIAMOND, centred on its day — not its zero-width box", () => {
  // The diamond spans 400 + 10 ± 6 = 404…416.
  assert.deepEqual(barsInBand(boxes, bandBetween({ x: 412, y: 70 }, { x: 430, y: 90 }), ORDER, PX), ["m"]);
  assert.deepEqual(barsInBand(boxes, bandBetween({ x: 380, y: 70 }, { x: 402, y: 90 }), ORDER, PX), [], "left of the diamond, over the box's x");
});

test("only DISPLAYED rows, in display order", () => {
  const band = bandBetween({ x: 0, y: 0 }, { x: 999, y: 999 });
  assert.deepEqual(barsInBand(boxes, band, ["c", "a"], PX), ["c", "a"]);
  assert.deepEqual(barsInBand(boxes, band, ["gone"], PX), []);
});

test("a press on empty space becomes a band only once it has travelled", () => {
  assert.equal(BAND_START, 4);
  assert.equal(isBand(3, 3), false);
  assert.equal(isBand(4, 0), true);
  assert.equal(isBand(0, -4), true);
  assert.equal(isBand(-3.9, 0), false);
  assert.deepEqual(bandBetween({ x: 50, y: 40 }, { x: 10, y: 60 }), { x0: 10, y0: 40, x1: 50, y1: 60 });
});

test("⛔ a press on a bar: Ctrl/Cmd toggles, Shift extends, a plain press on one of SEVERAL selected keeps them for the drag", () => {
  const p = (o: Partial<Parameters<typeof barPressIntent>[0]>) =>
    barPressIntent({ mod: false, shift: false, zone: "move", inSelection: false, selected: 1, ...o });
  assert.equal(p({ mod: true }), "toggle");
  assert.equal(p({ mod: true, inSelection: true, selected: 3 }), "toggle");
  assert.equal(p({ shift: true }), "extend");
  assert.equal(p({ shift: true, mod: true }), "extend", "Shift wins: the range is what Shift means everywhere");
  assert.equal(p({ inSelection: true, selected: 3 }), "keep");
  assert.equal(p({ inSelection: true, selected: 1 }), "select", "one selected is not a group");
  assert.equal(p({ inSelection: false, selected: 3 }), "select", "a bar outside the selection replaces it");
  for (const zone of ["resize-start", "resize-finish", "progress", "link"] as const) {
    assert.equal(p({ zone, inSelection: true, selected: 3 }), "select", `${zone} is a single-bar gesture`);
  }
});

test("Gantt.tsx: empty space starts the band; the band and the drag both answer Esc, and the shell knows a band is held", () => {
  const src = readFileSync(fileURLToPath(new URL("./Gantt.tsx", import.meta.url)), "utf8");
  // Empty space is `barMenu.ts`'s `onEmptySpace` — the same answer the timeline's right-click menu reads.
  assert.match(src, /if \(!hit \|\| onEmptySpace\(hit, onSummary\(e\)\)\) \{\s*if \(e\.button === 0\) startBand\(e, hit\?\.rowId \?\? null\);\s*return;/);
  assert.match(src, /data-dragging=\{drag \|\| link \|\| band \? "true" : undefined\}/);
  const bandFn = src.slice(src.indexOf("const startBand = useCallback("), src.indexOf("const onMouseDown = useCallback("));
  assert.match(bandFn, /if \(k\.key !== "Escape"\) return;\s*stop\(\);\s*if \(active\) useSheetStore\.getState\(\)\.setSelection\(before\);/, "Esc puts back the selection the band started from");
  assert.match(bandFn, /if \(!active && rowAtPress\) select\(/, "a press that never travelled is the old click");
  // The auto-scroll (2026-10-07): `stop` — release AND Esc — cancels the frame loop.
  assert.match(bandFn, /const stop = \(\) => \{[^}]*cancelAnimationFrame\(raf\);/, "release and Esc stop the auto-scroll");
  assert.match(bandFn, /autoScrollStep\(pointer\.clientX, r\.left, r\.left \+ el\.clientWidth\)/, "scrolls across");
  assert.match(bandFn, /autoScrollStep\(pointer\.clientY, r\.top, r\.top \+ el\.clientHeight\)/, "scrolls down");
  // A right-click on empty space opens the timeline's menu, by the same `onEmptySpace` the band reads.
  const menu = src.slice(src.indexOf("onContextMenu={(e) => {"), src.indexOf("setMenu({ x: e.clientX"));
  assert.match(menu, /if \(!hit \|\| onEmptySpace\(hit, onSummary\(e\)\)\) \{[^}]*setTimelineMenu\(\{ x: e\.clientX, y: e\.clientY \}\);\s*return;/);
});
