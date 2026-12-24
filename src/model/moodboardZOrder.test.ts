import { test } from "node:test";
import assert from "node:assert/strict";
import {
  alignMoodboardSelection,
  arrangeMoodboardSelectionGrid,
  computeMoodboardCardHeightForRatio,
  defaultMoodboardLayout,
  distributeMoodboardSelection,
  matchMoodboardCardSizes,
  nextMoodboardTopZ,
  reorderMoodboardItemZ,
  reorderMoodboardSelectionZ,
  type MoodboardLayout,
} from "./moodboard";

function fixtureLayout(): MoodboardLayout {
  return {
    ...defaultMoodboardLayout(),
    cards: {
      c1: { x: 0, y: 0, w: 200, h: 180, z: 1, frame: "card" },
      c2: { x: 40, y: 40, w: 200, h: 180, z: 3, frame: "card" },
    },
    swatches: [{ id: "mbSwatch_1" as never, label: "Oak", hex: "#8c6d46", x: 60, y: 60 }], // default z=5
    shapes: [{ id: "mbShape_1" as never, kind: "rect", x: 10, y: 10, w: 120, h: 80, text: "", color: "#111", fill: null, fontSize: 13 }], // default z=2
    pins: [{ id: "mbPin_1" as never, x: 50, y: 50, targetX: 80, targetY: 80, code: "01", label: "Note", color: "#2e7d32" }], // default z=6
    frames: [{ id: "mbFrame_1" as never, title: "Section", x: 0, y: 0, w: 400, h: 300, color: "#3b82f6" }], // default z=0
  };
}

test("nextMoodboardTopZ exceeds cards, swatches, shapes, pins, and unplaced rows", () => {
  const layout = fixtureLayout();
  assert.equal(nextMoodboardTopZ(layout, ["c1", "c2", "c3"]), 7);
});

test("reorderMoodboardItemZ bring-to-front places card above swatches, shapes, and pins", () => {
  const layout = fixtureLayout();
  const next = reorderMoodboardItemZ(layout, ["c1", "c2", "c3"], { kind: "card", id: "c1" }, "front");
  const c1z = next.cards.c1!.z;
  assert.ok(c1z > next.cards.c2!.z, "c1 above c2");
  assert.ok(c1z > next.cards.c3!.z, "c1 above unplaced fallback c3");
  assert.ok(c1z > (next.swatches[0]!.z ?? 0), "c1 above swatch");
  assert.ok(c1z > (next.shapes?.[0]?.z ?? 0), "c1 above shape");
  assert.ok(c1z > (next.pins?.[0]?.z ?? 0), "c1 above pin");
  // Compacted to 1..N (5 foreground items: c1, c2, c3, swatch, shape, pin = 6)
  assert.equal(c1z, 6);
});

test("reorderMoodboardItemZ send-to-back places item behind all foreground items but above frames", () => {
  const layout = fixtureLayout();
  const next = reorderMoodboardItemZ(layout, ["c1", "c2"], { kind: "pin", id: "mbPin_1" }, "back");
  const pinZ = next.pins?.[0]?.z ?? 0;
  assert.equal(pinZ, 1);
  assert.ok((next.cards.c1!.z) > pinZ);
  assert.ok((next.swatches[0]!.z ?? 0) > pinZ);
  assert.ok((next.shapes?.[0]?.z ?? 0) > pinZ);
  assert.equal(next.frames[0]!.z ?? 0, 0);
});

test("reorderMoodboardItemZ forward and backward swap one step cleanly", () => {
  const layout = fixtureLayout();
  const step1 = reorderMoodboardItemZ(layout, ["c1", "c2"], { kind: "card", id: "c1" }, "forward");
  assert.equal(step1.cards.c1!.z, 2);
  assert.equal(step1.shapes?.[0]?.z, 1);

  const step2 = reorderMoodboardItemZ(step1, ["c1", "c2"], { kind: "card", id: "c1" }, "backward");
  assert.equal(step2.cards.c1!.z, 1);
  assert.equal(step2.shapes?.[0]?.z, 2);
});

test("reorderMoodboardSelectionZ moves multiple selected items together preserving relative order", () => {
  const layout = fixtureLayout();
  // Initial order: c1(1), shape(2), c2(3), swatch(5), pin(6)
  const front = reorderMoodboardSelectionZ(
    layout,
    ["c1", "c2"],
    [{ kind: "card", id: "c1" }, { kind: "card", id: "c2" }],
    "front",
  );
  assert.equal(front.shapes?.[0]?.z, 1);
  assert.equal(front.swatches[0]?.z, 2);
  assert.equal(front.pins?.[0]?.z, 3);
  assert.equal(front.cards.c1?.z, 4);
  assert.equal(front.cards.c2?.z, 5);

  const back = reorderMoodboardSelectionZ(
    front,
    ["c1", "c2"],
    [{ kind: "swatch", id: "mbSwatch_1" }, { kind: "card", id: "c2" }],
    "back",
  );
  assert.equal(back.swatches[0]?.z, 1);
  assert.equal(back.cards.c2?.z, 2);
  assert.ok((back.shapes?.[0]?.z ?? 0) > 2);

  const fwd = reorderMoodboardSelectionZ(
    layout,
    ["c1", "c2"],
    [{ kind: "card", id: "c1" }, { kind: "card", id: "c2" }],
    "forward",
  );
  assert.equal(fwd.cards.c1?.z, 2);
  assert.equal(fwd.cards.c2?.z, 4);

  const bwd = reorderMoodboardSelectionZ(
    fwd,
    ["c1", "c2"],
    [{ kind: "card", id: "c1" }, { kind: "card", id: "c2" }],
    "backward",
  );
  assert.equal(bwd.cards.c1?.z, 1);
  assert.equal(bwd.cards.c2?.z, 3);
});

test("matchMoodboardCardSizes both matches width and height while reorderMoodboardSelectionZ keeps order", () => {
  const layout: MoodboardLayout = {
    ...fixtureLayout(),
    cards: {
      c1: { x: 0, y: 0, w: 320, h: 240, z: 1, frame: "card" },
      c2: { x: 40, y: 40, w: 180, h: 120, z: 3, frame: "card" },
    },
  };
  const matched = matchMoodboardCardSizes(layout.cards, ["c1", "c2"], "both");
  assert.equal(matched.c1?.w, 320);
  assert.equal(matched.c1?.h, 240);
  assert.equal(matched.c2?.w, 320);
  assert.equal(matched.c2?.h, 240);

  const reordered = reorderMoodboardSelectionZ(
    { ...layout, cards: matched },
    ["c1", "c2"],
    [{ kind: "card", id: "c1" }, { kind: "card", id: "c2" }],
    "front",
  );
  assert.ok((reordered.cards.c2?.z ?? 0) > (reordered.cards.c1?.z ?? 0));
  assert.ok((reordered.cards.c1?.z ?? 0) > (reordered.pins?.[0]?.z ?? 0));
});

test("alignMoodboardSelection and distributeMoodboardSelection handle mixed cards, shapes, and swatches", () => {
  const layout: MoodboardLayout = {
    ...fixtureLayout(),
    cards: {
      c1: { x: 20, y: 10, w: 100, h: 80, z: 1, frame: "card" },
    },
    shapes: [
      { id: "mbShape_1" as never, kind: "rect", x: 180, y: 50, w: 60, h: 40, text: "", color: "#111", fill: null, fontSize: 13 },
    ],
    swatches: [
      { id: "mbSwatch_1" as never, label: "Oak", hex: "#8c6d46", x: 360, y: 90, width: 80 },
    ],
  };

  const aligned = alignMoodboardSelection(
    layout,
    { rowIds: ["c1"], shapeIds: ["mbShape_1"], swatchIds: ["mbSwatch_1"] },
    "top",
    false,
  );
  assert.equal(aligned.cards.c1?.y, 10);
  assert.equal(aligned.shapes?.[0]?.y, 10);
  assert.equal(aligned.swatches[0]?.y, 10);

  const dist = distributeMoodboardSelection(
    aligned,
    { rowIds: ["c1"], shapeIds: ["mbShape_1"], swatchIds: ["mbSwatch_1"] },
    "horizontal",
    false,
  );
  // span: 20..(360+80=440) = 420; widths: 100+60+80 = 240; gap = (420-240)/2 = 90
  // c1: 20..120, shape: 210..270, swatch: 360..440
  assert.equal(dist.cards.c1?.x, 20);
  assert.equal(dist.shapes?.[0]?.x, 210);
  assert.equal(dist.swatches[0]?.x, 360);
});

test("arrangeMoodboardSelectionGrid lays out mixed items into 2-column grid and horizontal strip", () => {
  const layout: MoodboardLayout = {
    ...fixtureLayout(),
    cards: {
      c1: { x: 100, y: 120, w: 200, h: 100, z: 1, frame: "card" },
      c2: { x: 400, y: 130, w: 160, h: 120, z: 2, frame: "card" },
    },
    shapes: [
      { id: "mbShape_1" as never, kind: "rect", x: 110, y: 300, w: 100, h: 80, text: "", color: "#111", fill: null, fontSize: 13 },
    ],
    swatches: [
      { id: "mbSwatch_1" as never, label: "Oak", hex: "#8c6d46", x: 390, y: 310, width: 80 },
    ],
  };
  const targets = { rowIds: ["c1", "c2"], shapeIds: ["mbShape_1"], swatchIds: ["mbSwatch_1"] };
  const grid2 = arrangeMoodboardSelectionGrid(layout, targets, { columns: 2, gap: 20 });
  assert.equal(grid2.cards.c1?.x, 100);
  assert.equal(grid2.cards.c1?.y, 120);
  assert.equal(grid2.cards.c2?.x, 320);
  assert.equal(grid2.cards.c2?.y, 120);
  assert.equal(grid2.shapes?.[0]?.x, 100);
  assert.equal(grid2.shapes?.[0]?.y, 260);
  assert.equal(grid2.swatches[0]?.x, 320);
  assert.equal(grid2.swatches[0]?.y, 260);

  const strip = arrangeMoodboardSelectionGrid(layout, targets, { columns: 4, gap: 10 });
  assert.equal(strip.cards.c1?.y, 120);
  assert.equal(strip.cards.c2?.y, 120);
  assert.equal(strip.shapes?.[0]?.y, 120);
  assert.equal(strip.swatches[0]?.y, 120);
  assert.ok((strip.cards.c2?.x ?? 0) > (strip.cards.c1?.x ?? 0));
  assert.ok((strip.shapes?.[0]?.x ?? 0) > (strip.cards.c2?.x ?? 0));
  assert.ok((strip.swatches[0]?.x ?? 0) > (strip.shapes?.[0]?.x ?? 0));
});

test("computeMoodboardCardHeightForRatio handles 16:9, 3:2, 4:3, 1:1, and free", () => {
  assert.equal(computeMoodboardCardHeightForRatio(320, "16:9", 220), 236);
  assert.equal(computeMoodboardCardHeightForRatio(300, "3:2", 220), 256);
  assert.equal(computeMoodboardCardHeightForRatio(240, "4:3", 220), 236);
  assert.equal(computeMoodboardCardHeightForRatio(240, "1:1", 220), 296);
  assert.equal(computeMoodboardCardHeightForRatio(240, "free", 315), 315);
  assert.equal(computeMoodboardCardHeightForRatio(240, "free", 40), 120);
  assert.equal(computeMoodboardCardHeightForRatio(240, "free", 1200), 960);
});
