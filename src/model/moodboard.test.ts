import { test } from "node:test";
import assert from "node:assert/strict";
import { serialize, deserialize } from "../io/amsq";
import { createKanbanSheet } from "./factory";
import {
  alignMoodboardCards,
  applyMoodboardDragStep,
  computeMoodboardArrange,
  computeMoodboardSnapGuides,
  defaultMoodboardLayout,
  distributeMoodboardCards,
  fileExtensionBadge,
  filterVisibleMoodboardCards,
  findCardsInMarquee,
  isDrawingFileName,
  isPdfFileName,
  isPreviewableImageName,
  matchMoodboardCardSizes,
  MoodboardLayoutSchema,
  MoodboardShapeSchema,
  MoodboardStrokeSchema,
  nudgeMoodboardShape,
  parseMoodboardTemplate,
  serializeMoodboardTemplate,
  snapMoodboardCoord,
} from "./moodboard";
import { BoardViewSettingsSchema } from "./view";
import { useSheetStore } from "../store/sheetStore";

test("MoodboardLayoutSchema defaults, file helpers, snapping, and masonry auto-arrange", () => {
  const def = defaultMoodboardLayout();
  assert.deepStrictEqual(MoodboardLayoutSchema.parse({}), def);
  assert.equal(snapMoodboardCoord(23, true), 16);
  assert.equal(snapMoodboardCoord(25, true), 32);
  assert.equal(snapMoodboardCoord(25.4, false), 25);

  assert.equal(isPreviewableImageName("Elevation.PNG"), true);
  assert.equal(isPreviewableImageName("Spec.pdf", "application/pdf"), false);
  assert.equal(isPdfFileName("Spec.pdf"), true);
  assert.equal(isPdfFileName("upload", "application/pdf"), true);
  assert.equal(isPdfFileName("photo.png", "image/png"), false);
  assert.equal(isDrawingFileName("Floor_01.DWG"), true);
  assert.equal(fileExtensionBadge("Plan-A101.dwg"), "DWG");

  const arranged = computeMoodboardArrange(["r1", "r2", "r3", "r4", "r5"], { style: "masonry", columns: 3 });
  assert.equal(Object.keys(arranged).length, 5);
  assert.ok(arranged.r4!.y > arranged.r1!.y, "second masonry row flows below first");
  assert.equal(arranged.r1!.h, 270);
  assert.equal(arranged.r2!.h, 200);
  assert.equal(arranged.r3!.h, 230);

  const gridArr = computeMoodboardArrange(["g1", "g2", "g3", "g4", "g5"], { style: "grid", columns: 4 });
  assert.equal(gridArr.g5!.y - gridArr.g1!.y, 274);
  const compactArr = computeMoodboardArrange(["c1", "c2"], { style: "compact", columns: 4 });
  assert.equal(compactArr.c2!.x - compactArr.c1!.x, compactArr.c1!.w + 16);

  const boardView = BoardViewSettingsSchema.parse({ mode: "moodboard" });
  assert.equal(boardView.mode, "moodboard");
});

test("moodboard layout round-trips through .amsq serialization and prunes deleted rows", () => {
  const base = createKanbanSheet("Mood Board Test");
  const rowA = String(base.rows[0]!.id);
  const rowB = String(base.rows[1]!.id);

  const populated = {
    ...base,
    moodboard: MoodboardLayoutSchema.parse({
      background: "cork",
      snapToGrid: false,
      cards: {
        [rowA]: { x: 40, y: 60, w: 260, h: 240, z: 2, frame: "polaroid" },
        [rowB]: { x: 320, y: 80, w: 240, h: 200, z: 1, frame: "blueprint" },
      },
      frames: [{ id: "mbf_test001", title: "Materials", x: 20, y: 20, w: 500, h: 360, color: "#2e7d32" }],
      swatches: [{ id: "mbs_test001", label: "Oak", hex: "#C79B6B", x: 560, y: 40 }],
    }),
  };

  const json = serialize(populated);
  const parsed = deserialize(json);
  assert.equal(parsed.moodboard?.background, "cork");
  assert.equal(parsed.moodboard?.frames.length, 1);
  assert.equal(parsed.moodboard?.swatches[0]?.hex, "#C79B6B");
  assert.equal(parsed.moodboard?.cards[rowA]?.frame, "polaroid");

  const st = useSheetStore.getState();
  st.setSheet(populated);
  st.deleteRows([base.rows[0]!.id]);
  const afterDelete = useSheetStore.getState().sheet;
  assert.equal(afterDelete.moodboard?.cards[rowA], undefined, "deleted row card position pruned");
  assert.ok(afterDelete.moodboard?.cards[rowB], "surviving row card remains");
});

test("filterVisibleMoodboardCards skips culling for small boards and culls off-screen cards on large boards", () => {
  const items = Array.from({ length: 120 }, (_, i) => ({
    rowId: `r_${i}`,
    box: { x: (i % 10) * 300, y: Math.floor(i / 10) * 280, w: 240, h: 220, z: i + 1, frame: "card" as const },
  }));

  // Small count stays unculled
  assert.equal(
    filterVisibleMoodboardCards(items.slice(0, 20), { left: 0, top: 0, right: 400, bottom: 400 }).length,
    20,
  );

  // Viewport culling keeps intersection + overscan + pinned/selected ids
  const visible = filterVisibleMoodboardCards(
    items,
    { left: 0, top: 0, right: 500, bottom: 400 },
    { overscan: 50, alwaysIncludeIds: new Set(["r_119"]) },
  );
  assert.ok(visible.length < 20, `expected <20 visible items, got ${visible.length}`);
  assert.ok(visible.some((x) => x.rowId === "r_0"));
  assert.ok(visible.some((x) => x.rowId === "r_119"), "alwaysIncludeIds stays mounted off-screen");
  const edgeItems = Array.from({ length: 80 }, (_, i) => ({
    rowId: `e_${i}`,
    box: { x: i === 0 ? 100 : 9000, y: i === 0 ? 200 : 9000, w: 50, h: 40, z: i + 1, frame: "card" as const },
  }));
  const touchingLeft = filterVisibleMoodboardCards(edgeItems, { left: 150, top: 240, right: 300, bottom: 300 }, { overscan: 0 });
  assert.equal(touchingLeft.length, 1, "touching viewport edge must stay included");
  const touchingRight = filterVisibleMoodboardCards(edgeItems, { left: 0, top: 0, right: 100, bottom: 200 }, { overscan: 0 });
  assert.equal(touchingRight.length, 1, "touching right/bottom viewport edge must stay included");
});

test("moodboard align, distribute, marquee selection, sticky frame, and connector pruning", () => {
  const base = createKanbanSheet("Moodboard V3");
  const r0 = String(base.rows[0]!.id);
  const r1 = String(base.rows[1]!.id);
  const r2 = String(base.rows[2]!.id);
  const populated = {
    ...base,
    moodboard: MoodboardLayoutSchema.parse({
      cards: {
        [r0]: { x: 40, y: 80, w: 200, h: 160, z: 1, frame: "sticky", bgColor: "#fef08a" },
        [r1]: { x: 320, y: 140, w: 220, h: 180, z: 2, frame: "card" },
        [r2]: { x: 760, y: 200, w: 180, h: 150, z: 3, frame: "blueprint" },
      },
      connectors: [
        { id: "mbc_001", fromRowId: r0, toRowId: r1, label: "Precedent", color: "#2e7d32", style: "dashed", arrow: "end" },
        { id: "mbc_002", fromRowId: r1, toRowId: r2, label: "", color: "#64748b", style: "solid", arrow: "both" },
      ],
    }),
  };

  const alignedTwo = alignMoodboardCards(populated.moodboard.cards, [r0, r1], "bottom");
  assert.equal(alignedTwo[r0]!.y + alignedTwo[r0]!.h, 320);
  assert.equal(alignedTwo[r1]!.y + alignedTwo[r1]!.h, 320);

  const alignedCenter = alignMoodboardCards(populated.moodboard.cards, [r0, r1], "center");
  assert.equal(alignedCenter[r0]!.x + alignedCenter[r0]!.w / 2, alignedCenter[r1]!.x + alignedCenter[r1]!.w / 2);

  const aligned = alignMoodboardCards(populated.moodboard.cards, [r0, r1, r2], "top");
  assert.equal(aligned[r0]!.y, 80);
  assert.equal(aligned[r1]!.y, 80);
  assert.equal(aligned[r2]!.y, 80);

  // Distributing fewer than 3 cards is a no-op; 3+ preserves endpoints
  assert.deepEqual(distributeMoodboardCards(populated.moodboard.cards, [r0, r1], "horizontal"), populated.moodboard.cards);
  const distributed = distributeMoodboardCards(populated.moodboard.cards, [r0, r1, r2], "horizontal");
  assert.equal(distributed[r0]!.x, 40);
  assert.equal(distributed[r2]!.x, 760);
  // Total span: 40..940 (900), occupied: 200+220+180=600, gap=150 -> r1.x = 40 + 200 + 150 = 390
  assert.equal(distributed[r1]!.x, 390);
  const distV = distributeMoodboardCards(populated.moodboard.cards, [r0, r1, r2], "vertical");
  assert.equal(distV[r0]!.y, 80);
  assert.equal(distV[r2]!.y, 200);

  const picked = findCardsInMarquee(
    Object.entries(populated.moodboard.cards).map(([rowId, box]) => ({ rowId, box })),
    { x1: 20, y1: 60, x2: 400, y2: 260 },
  );
  assert.deepEqual(picked.sort(), [r0, r1].sort());

  // Touching exact bottom boundary includes r0 (y=80, h=160 -> bottom=240)
  const touchPick = findCardsInMarquee(
    Object.entries(populated.moodboard.cards).map(([rowId, box]) => ({ rowId, box })),
    { x1: 40, y1: 240, x2: 240, y2: 240 },
  );
  assert.deepEqual(touchPick, [r0]);

  const round = deserialize(serialize(populated));
  assert.equal(round.moodboard?.connectors.length, 2);

  // Deleting leaf r2 prunes mbc_002 while preserving mbc_001
  useSheetStore.getState().setSheet(populated);
  useSheetStore.getState().deleteRows([base.rows[2]!.id]);
  const updatedSheet = useSheetStore.getState().sheet;
  assert.equal(updatedSheet.moodboard?.connectors.length, 1);
  assert.equal(updatedSheet.moodboard?.connectors[0]?.id, "mbc_001");
});

test("MoodboardCardLayoutSchema imageFit and computeMoodboardSnapGuides", () => {
  const layout = MoodboardLayoutSchema.parse({
    cards: {
      row_a: { x: 40, y: 80, w: 200, h: 160, z: 1, frame: "card", pinned: true, imageFit: "contain" },
    },
  });
  assert.equal(layout.cards.row_a!.pinned, true);
  assert.equal(layout.cards.row_a!.imageFit, "contain");

  // Moving box within 8px of peer left edge (x=200) and peer top edge (y=120)
  const snap = computeMoodboardSnapGuides(
    { x: 196, y: 124, w: 180, h: 140 },
    [{ x: 200, y: 120, w: 220, h: 160 }],
    8,
  );
  assert.equal(snap.x, 200);
  assert.equal(snap.y, 120);
  assert.equal(snap.guides.length, 2);
  assert.equal(snap.guides[0]!.axis, "x");
  assert.equal(snap.guides[1]!.axis, "y");
});

test("MoodboardStrokeSchema and matchMoodboardCardSizes", () => {
  const stroke = MoodboardStrokeSchema.parse({
    id: "mbk_test01",
    mode: "highlighter",
    color: "#facc15",
    width: 16,
    points: [
      [10, 20],
      [120, 45],
      [200, 60],
    ],
  });
  assert.equal(stroke.mode, "highlighter");
  assert.equal(stroke.points.length, 3);
  assert.throws(() => MoodboardStrokeSchema.parse({ id: "mbk_bad", points: [[0, 0]] }), /min|too_small/i);

  const cards = {
    a: { x: 0, y: 0, w: 320, h: 210, z: 1, frame: "card" as const },
    b: { x: 400, y: 0, w: 180, h: 300, z: 2, frame: "card" as const },
  };
  const matchedW = matchMoodboardCardSizes(cards, ["a", "b"], "width");
  assert.equal(matchedW.b!.w, 320);
  assert.equal(matchedW.b!.h, 300);
  const matchedH = matchMoodboardCardSizes(cards, ["a", "b"], "height");
  assert.equal(matchedH.b!.w, 180);
  assert.equal(matchedH.b!.h, 210);
});

test("MoodboardShapeSchema and .ammb template serialization round-trip cleanly", () => {
  const sh = MoodboardShapeSchema.parse({
    id: "mbp_shape1",
    kind: "callout",
    x: 120,
    y: 80,
    w: 210,
    h: 90,
    text: "Key facade detail",
    color: "#1f2937",
    fill: "#fef9c3",
    fontSize: 13,
  });
  assert.equal(sh.kind, "callout");

  const layout = MoodboardLayoutSchema.parse({
    background: "grid",
    snapToGrid: true,
    shapes: [sh],
    swatches: [{ id: "mbs_sw1", label: "Timber", hex: "#8b5a2b", x: 40, y: 40 }],
  });
  const json = serializeMoodboardTemplate({ name: "Facade Review", layout });
  const parsed = parseMoodboardTemplate(json);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.name, "Facade Review");
  assert.equal(parsed.layout.background, "grid");
  assert.equal(parsed.layout.shapes.length, 1);
  assert.equal(parsed.layout.swatches.length, 1);
  assert.equal(parseMoodboardTemplate("not json").ok, false);
});

test("nudgeMoodboardShape respects locked shapes and grid snapping", () => {
  const unlocked = MoodboardShapeSchema.parse({ id: "mbp_1", kind: "rect", x: 16, y: 32, text: "A" });
  const moved = nudgeMoodboardShape(unlocked, 10, -50, true);
  assert.equal(moved.x, 32);
  assert.equal(moved.y, 0);

  const locked = MoodboardShapeSchema.parse({ id: "mbp_2", kind: "rect", x: 16, y: 32, text: "B", locked: true });
  assert.deepEqual(nudgeMoodboardShape(locked, 24, 24, false), locked);
});

test("MoodboardSwatchSchema and MoodboardLayoutSchema preserve material/finish spec metadata", () => {
  const layout = MoodboardLayoutSchema.parse({
    swatches: [{ id: "mbs_spec1", label: "Brass Trim", hex: "#C8A951", spec: "Brushed 304", x: 40, y: 60 }],
  });
  assert.equal(layout.swatches[0]?.spec, "Brushed 304");
});

test("applyMoodboardDragStep previews moves & resizes without pushing undo steps and ignores zero-delta clicks", () => {
  const base = MoodboardLayoutSchema.parse({
    snapToGrid: true,
    cards: {
      row_1: { x: 48, y: 64, w: 244, h: 220, z: 1, frame: "card" },
    },
    frames: [{ id: "mbf_1", title: "Phase 1", x: 32, y: 32, w: 400, h: 300, color: "#2E7D32" }],
    swatches: [{ id: "mbs_1", label: "Pine", hex: "#8B5A2B", x: 64, y: 80 }],
    shapes: [{ id: "mbp_1", kind: "rect", x: 80, y: 96, w: 180, h: 96, text: "Box", color: "#1f2937" }],
  });

  // Zero-delta click returns changed: false.
  const noop = applyMoodboardDragStep(
    base,
    {
      kind: "cardMove",
      origins: { row_1: { x: 48, y: 64, box: base.cards.row_1! } },
    },
    0,
    0,
  );
  assert.equal(noop.changed, false);
  assert.equal(noop.layout, base);

  // Moving a fallback-positioned card (not yet in base.cards) preserves its size and updates cleanly.
  const fallbackBox = { x: 308, y: 48, w: 244, h: 220, z: 2, frame: "polaroid" as const };
  const resized = applyMoodboardDragStep(base, { kind: "cardResize", rowId: "row_fallback", origBox: fallbackBox }, 60, 40);
  assert.equal(resized.changed, true);
  assert.deepEqual(resized.layout.cards.row_fallback, { ...fallbackBox, w: 304, h: 260 });

  const movedFrame = applyMoodboardDragStep(base, { kind: "frameMove", frameId: "mbf_1", origX: 32, origY: 32 }, 48, 32);
  assert.equal(movedFrame.changed, true);
  assert.equal(movedFrame.layout.frames[0]?.x, 80);
  // Contained card, swatch, and shape move together by the same snapped delta (+48, +32).
  assert.equal(movedFrame.layout.cards.row_1?.x, 96);
  assert.equal(movedFrame.layout.cards.row_1?.y, 96);
  assert.equal(movedFrame.layout.swatches[0]?.x, 112);
  assert.equal(movedFrame.layout.swatches[0]?.y, 112);
  assert.equal(movedFrame.layout.shapes[0]?.x, 128);
  assert.equal(movedFrame.layout.shapes[0]?.y, 128);

  // Alt-drag (`moveChildren: false`), pinned cards, and outside cards stay fixed.
  const frameOnly = applyMoodboardDragStep(
    base,
    { kind: "frameMove", frameId: "mbf_1", origX: 32, origY: 32 },
    48,
    32,
    { moveChildren: false },
  );
  assert.equal(frameOnly.layout.frames[0]?.x, 80);
  assert.equal(frameOnly.layout.cards.row_1?.x, 48);

  const mixed = MoodboardLayoutSchema.parse({
    ...base,
    cards: {
      row_1: { x: 48, y: 64, w: 244, h: 220, z: 1, frame: "card", imagePosition: "top" },
      row_pinned: { x: 64, y: 80, w: 180, h: 140, z: 2, frame: "card", pinned: true },
      row_outside: { x: 600, y: 400, w: 200, h: 180, z: 3, frame: "card" },
    },
  });
  assert.equal(mixed.cards.row_1?.imagePosition, "top");
  const movedMixed = applyMoodboardDragStep(mixed, { kind: "frameMove", frameId: "mbf_1", origX: 32, origY: 32 }, 48, 32);
  assert.equal(movedMixed.layout.cards.row_1?.x, 96);
  assert.equal(movedMixed.layout.cards.row_pinned?.x, 64);
  assert.equal(movedMixed.layout.cards.row_outside?.x, 600);

  const movedSwatch = applyMoodboardDragStep(base, { kind: "swatchMove", swatchId: "mbs_1", origX: 64, origY: 80 }, 32, 16);
  assert.equal(movedSwatch.changed, true);
  assert.equal(movedSwatch.layout.swatches[0]?.x, 96);

  const resizedShape = applyMoodboardDragStep(base, { kind: "shapeResize", shapeId: "mbp_1", origW: 180, origH: 96 }, 25, -100);
  assert.equal(resizedShape.changed, true);
  assert.equal(resizedShape.layout.shapes[0]?.w, 205);
  assert.equal(resizedShape.layout.shapes[0]?.h, 32);
});
