import { test } from "node:test";
import assert from "node:assert/strict";
import { inflate, SELECTION_PAD, unionBox, type RectLike } from "./selection";

const r = (left: number, top: number, right: number, bottom: number): RectLike => ({ left, top, right, bottom });
const ORIGIN = { left: 100, top: 50 };

test("⚠⚠ the outline covers EVERY element the annotation drew, not the one clicked", () => {
  // A callout is a text box, a leader and a label. Outlining only what the
  // pointer landed on puts a box round the leader with the text outside it,
  // which reads as having selected something else entirely.
  const box = unionBox([r(200, 100, 260, 130), r(260, 130, 400, 300), r(180, 90, 210, 110)], ORIGIN);
  assert.deepEqual(box, { x: 80, y: 40, w: 220, h: 210 });
});

test("the box is relative to the container, so the overlay can be positioned in it", () => {
  const box = unionBox([r(150, 80, 250, 180)], ORIGIN);
  assert.deepEqual(box, { x: 50, y: 30, w: 100, h: 100 });
  // ⚠ The control: with the container at the viewport origin the numbers are
  // unchanged, so the subtraction is doing what it claims and not just working
  // for one fixture.
  assert.deepEqual(unionBox([r(150, 80, 250, 180)], { left: 0, top: 0 }), { x: 150, y: 80, w: 100, h: 100 });
});

test("⚠ nothing selected is NULL, not an empty box", () => {
  // "Nothing is selected" and "something is selected with no extent" are
  // different states, and only one of them should draw anything.
  assert.equal(unionBox([], ORIGIN), null);
});

test("⚠ a zero-extent element still produces a drawable box", () => {
  // An empty text run or a degenerate line has right === left. A negative width
  // is silently ignored by CSS, so the selection would simply not appear and
  // nothing would say why.
  const box = unionBox([r(200, 100, 200, 100)], ORIGIN);
  assert.ok(box && box.w >= 0 && box.h >= 0, `got ${JSON.stringify(box)}`);
  assert.deepEqual(box, { x: 100, y: 50, w: 0, h: 0 });
});

test("⚠ the page SCALES, and no zoom factor appears anywhere", () => {
  // `getBoundingClientRect` already reports scaled geometry. Halving every
  // coordinate is what a 50% zoom looks like to this function, and the box must
  // simply follow — a zoom factor here would be a second opinion about the scale.
  const full = unionBox([r(200, 100, 400, 300)], { left: 0, top: 0 })!;
  const half = unionBox([r(100, 50, 200, 150)], { left: 0, top: 0 })!;
  assert.deepEqual(half, { x: full.x / 2, y: full.y / 2, w: full.w / 2, h: full.h / 2 });
});

test("the outline sits AROUND the element rather than on it", () => {
  const box = { x: 10, y: 20, w: 100, h: 40 };
  assert.deepEqual(inflate(box), {
    x: 10 - SELECTION_PAD,
    y: 20 - SELECTION_PAD,
    w: 100 + SELECTION_PAD * 2,
    h: 40 + SELECTION_PAD * 2,
  });
});
