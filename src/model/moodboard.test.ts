import { test } from "node:test";
import assert from "node:assert/strict";
import { serialize, deserialize } from "../io/amsq";
import { createKanbanSheet } from "./factory";
import {
  alignMoodboardCards,
  alignMoodboardSwatches,
  applyMoodboardDragStep,
  autoKeyMoodboardSpecs,
  batchUpdateMoodboardCards,
  collectMoodboardMaterialLegend,
  collectMoodboardSnapPeers,
  computeMoodboardArrange,
  computeMoodboardCardHeightForRatio,
  computeMoodboardSnapGuides,
  defaultMoodboardLayout,
  distributeMoodboardCards,
  duplicateMoodboardNonCardItems,
  fileExtensionBadge,
  filterVisibleMoodboardCards,
  findCardsInMarquee,
  fitMoodboardFrameToContents,
  groupMoodboardItems,
  isDrawingFileName,
  isPdfFileName,
  isPreviewableImageName,
  listMoodboardCompareTargets,
  matchesMoodboardCardFilter,
  matchesMoodboardMetaFilter,
  matchMoodboardCardSizes,
  MoodboardLayoutSchema,
  MoodboardShapeSchema,
  MoodboardStrokeSchema,
  nudgeMoodboardSelection,
  nudgeMoodboardShape,
  parseMoodboardTemplate,
  serializeMoodboardTemplate,
  snapMoodboardCoord,
  ungroupMoodboardItems,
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

  // Aspect ratio helpers & swatch alignment
  assert.equal(computeMoodboardCardHeightForRatio(240, "16:9", 220), 191);
  assert.equal(computeMoodboardCardHeightForRatio(240, "4:3", 220), 236);
  assert.equal(computeMoodboardCardHeightForRatio(240, "1:1", 220), 296);
  assert.equal(computeMoodboardCardHeightForRatio(240, "free", 220), 220);

  const twoSwatches = MoodboardLayoutSchema.parse({
    swatches: [
      { id: "mbs_a", label: "A", hex: "#111111", x: 100, y: 80 },
      { id: "mbs_b", label: "B", hex: "#222222", x: 260, y: 200 },
    ],
  });
  const colSw = alignMoodboardSwatches(twoSwatches.swatches, "column", true);
  assert.equal(colSw[0]?.x, colSw[1]?.x);
  assert.ok(colSw[1]!.y > colSw[0]!.y);

  const movedSwatch = applyMoodboardDragStep(base, { kind: "swatchMove", swatchId: "mbs_1", origX: 64, origY: 80 }, 32, 16);
  assert.equal(movedSwatch.changed, true);
  assert.equal(movedSwatch.layout.swatches[0]?.x, 96);

  const resizedShape = applyMoodboardDragStep(base, { kind: "shapeResize", shapeId: "mbp_1", origW: 180, origH: 96 }, 25, -100);
  assert.equal(resizedShape.changed, true);
  assert.equal(resizedShape.layout.shapes[0]?.w, 205);
  assert.equal(resizedShape.layout.shapes[0]?.h, 32);

  // Swatch drag snap-guides
  const snappedSwatch = applyMoodboardDragStep(twoSwatches, { kind: "swatchMove", swatchId: "mbs_b", origX: 260, origY: 200 }, -157, 0);
  assert.ok(snappedSwatch.guides.some((g) => g.axis === "x" && g.pos === 100));

  // Auto-keying spec bubbles and legend collection
  const keyed = autoKeyMoodboardSpecs(mixed, ["row_1", "row_pinned", "row_outside"]);
  assert.equal(keyed.keyedCards, 3);
  assert.equal(keyed.layout.cards.row_1?.specKey, "01");
  assert.equal(keyed.layout.cards.row_pinned?.specKey, "02");
  assert.equal(keyed.layout.cards.row_outside?.specKey, "03");

  const legendSheet = {
    moodboard: MoodboardLayoutSchema.parse({
      ...keyed.layout,
      swatches: [{ id: "mbs_1", label: "Perforated Aluminum", hex: "#9aa5b1", spec: "RAL 9006 Anodized", specKey: "M-01", x: 40, y: 40 }],
    }),
    columns: [{ id: "c1", type: "text" }],
    rows: [
      { id: "row_1", cells: { c1: "Sun Screen Panel" } },
      { id: "row_pinned", cells: { c1: "Acoustical Baffle" } },
    ],
  };
  const legend = collectMoodboardMaterialLegend(legendSheet);
  assert.equal(legend.length, 3);
  assert.equal(legend[0]?.code, "01");
  assert.equal(legend.some((l) => l.code === "M-01" && l.spec.includes("RAL 9006")), true);

  // Leader-line callout pins drag & legend integration
  const withPin = MoodboardLayoutSchema.parse({
    pins: [{ id: "pin_1", x: 120, y: 80, targetX: 220, targetY: 160, code: "D-01", label: "Perforated louver edge" }],
  });
  const movedPin = applyMoodboardDragStep(withPin, { kind: "pinMove", pinId: "pin_1", origX: 120, origY: 80 }, 32, 16);
  assert.equal(movedPin.changed, true);
  assert.equal(movedPin.layout.pins?.[0]?.x, 160);
  const movedTarget = applyMoodboardDragStep(withPin, { kind: "pinTargetMove", pinId: "pin_1", origX: 220, origY: 160 }, 32, 32);
  assert.equal(movedTarget.changed, true);
  assert.equal(movedTarget.layout.pins?.[0]?.targetX, 256);
  const pinLegend = collectMoodboardMaterialLegend({
    moodboard: withPin,
    columns: [{ id: "c1", type: "text" }],
    rows: [],
  });
  assert.ok(pinLegend.some((l) => l.code === "D-01" && l.kind === "pin" && l.name.includes("louver")));

  // Grouping, grouped drag, nudging (1px / 16px), and ungrouping
  const assemblyBase = MoodboardLayoutSchema.parse({
    snapToGrid: true,
    cards: {
      row_a: { x: 48, y: 64, w: 220, h: 180, z: 1, frame: "card" },
      row_b: { x: 300, y: 64, w: 220, h: 180, z: 2, frame: "card", pinned: true },
    },
    shapes: [{ id: "mbp_1", kind: "callout", x: 64, y: 272, w: 160, h: 64, text: "Note", locked: false }],
    swatches: [{ id: "mbs_1", label: "Bronze", hex: "#8B5E3C", x: 300, y: 272 }],
    pins: [{ id: "pin_g1", x: 100, y: 100, targetX: 180, targetY: 160, code: "01", label: "Mullion" }],
  });
  const grouped = groupMoodboardItems(
    assemblyBase,
    { rowIds: ["row_a", "row_b"], shapeIds: ["mbp_1"], swatchIds: ["mbs_1"], pinIds: ["pin_g1"] },
    "mbg_test1",
  );
  assert.equal(grouped.count, 5);
  assert.equal(grouped.layout.cards.row_a?.groupId, "mbg_test1");
  assert.equal(grouped.layout.shapes[0]?.groupId, "mbg_test1");
  assert.equal(grouped.layout.swatches[0]?.groupId, "mbg_test1");
  assert.equal(grouped.layout.pins?.[0]?.groupId, "mbg_test1");

  // Dragging row_a moves shape, swatch, and pin (x + targetX) together while respecting pinned row_b
  const draggedGroup = applyMoodboardDragStep(
    grouped.layout,
    { kind: "cardMove", origins: { row_a: { x: 48, y: 64, box: grouped.layout.cards.row_a! } } },
    32,
    16,
  );
  assert.equal(draggedGroup.changed, true);
  const appliedDx = draggedGroup.layout.cards.row_a!.x - 48;
  const appliedDy = draggedGroup.layout.cards.row_a!.y - 64;
  assert.ok(appliedDx !== 0 || appliedDy !== 0);
  assert.equal(draggedGroup.layout.cards.row_b?.x, 300, "pinned member stays anchored");
  assert.equal(draggedGroup.layout.shapes[0]?.x, 64 + appliedDx);
  assert.equal(draggedGroup.layout.swatches[0]?.x, 300 + appliedDx);
  assert.equal(draggedGroup.layout.pins?.[0]?.x, 100 + appliedDx);
  assert.equal(draggedGroup.layout.pins?.[0]?.targetX, 180 + appliedDx);

  // Fine 1px keyboard nudge on pin moves entire group even when snapToGrid is true
  const nudged1 = nudgeMoodboardSelection(grouped.layout, { pinIds: ["pin_g1"] }, 1, -1, { snap: false });
  assert.equal(nudged1.changed, true);
  assert.equal(nudged1.layout.pins?.[0]?.x, 101);
  assert.equal(nudged1.layout.pins?.[0]?.targetX, 181);
  assert.equal(nudged1.layout.cards.row_a?.x, 49);
  assert.equal(nudged1.layout.swatches[0]?.x, 301);
  assert.equal(nudged1.layout.shapes[0]?.y, 271);

  const ungrouped = ungroupMoodboardItems(nudged1.layout, { pinIds: ["pin_g1"] });
  assert.equal(ungrouped.ungrouped, 5);
  assert.equal(ungrouped.layout.cards.row_a?.groupId, undefined);
  assert.equal(ungrouped.layout.swatches[0]?.groupId, undefined);

  // Fit section frame around contained items, batch-style cards, and duplicate non-card items
  const fitBase = MoodboardLayoutSchema.parse({
    snapToGrid: true,
    frames: [{ id: "mbf_fit", title: "Room A", x: 16, y: 16, w: 960, h: 800, color: "#3b82f6" }],
    cards: {
      row_a: { x: 80, y: 120, w: 200, h: 160, z: 1, frame: "card", groupId: "mbg_orig" },
      row_b: { x: 320, y: 120, w: 200, h: 160, z: 2, frame: "card" },
    },
    swatches: [{ id: "mbs_fit", label: "Oak", hex: "#B5895A", x: 120, y: 320, groupId: "mbg_orig" }],
    shapes: [{ id: "mbp_fit", kind: "rect", x: 340, y: 320, w: 120, h: 64, text: "Spec", groupId: "mbg_orig" }],
    pins: [{ id: "pin_fit", x: 160, y: 180, targetX: 210, targetY: 220, code: "01", label: "Mullion", groupId: "mbg_orig" }],
  });
  const fitted = fitMoodboardFrameToContents(fitBase, "mbf_fit");
  assert.equal(fitted.fitted, true);
  assert.equal(fitted.count, 5);
  assert.ok(fitted.layout.frames[0]!.w < 960 && fitted.layout.frames[0]!.h < 800);

  const styled = batchUpdateMoodboardCards(fitted.layout, ["row_a", "row_b"], {
    frame: "polaroid",
    bgColor: "#f7f3eb",
    approval: "approved",
  });
  assert.equal(styled.updated, 2);
  assert.equal(styled.layout.cards.row_a?.frame, "polaroid");
  assert.equal(styled.layout.cards.row_b?.bgColor, "#f7f3eb");
  assert.equal(styled.layout.cards.row_b?.approval, "approved");

  const duped = duplicateMoodboardNonCardItems(
    styled.layout,
    { shapeIds: ["mbp_fit"], swatchIds: ["mbs_fit"], pinIds: ["pin_fit"] },
    { shape: () => "mbp_copy1", swatch: () => "mbs_copy1", pin: () => "pin_copy1" },
    32,
  );
  assert.equal(duped.duplicated, 3);
  assert.equal(duped.layout.shapes.length, 2);
  assert.equal(duped.layout.shapes[1]?.groupId, undefined, "copies detach from source groupId");
  assert.equal(duped.layout.swatches[1]?.x, 160);
  assert.equal(duped.layout.pins?.[1]?.x, 192);
});

test("smart snap guides V2: peer collection, equal-spacing hints, bypassSnap, and compare targets", () => {
  const layout = MoodboardLayoutSchema.parse({
    snapToGrid: true,
    frames: [{ id: "mbf_a", title: "Scheme A", x: 20, y: 20, w: 640, h: 420, color: "#2563eb" }],
    cards: {
      row_a: { x: 40, y: 80, w: 180, h: 140, z: 1, frame: "card", specKey: "A-01" },
      row_b: { x: 260, y: 80, w: 180, h: 140, z: 2, frame: "card" },
      row_c: { x: 486, y: 80, w: 180, h: 140, z: 3, frame: "card" },
      row_hid: { x: 100, y: 100, w: 140, h: 120, z: 4, frame: "card", hidden: true },
    },
    swatches: [{ id: "mbs_a", label: "Perf Metal", hex: "#94a3b8", x: 60, y: 280 }],
    shapes: [{ id: "mbp_a", kind: "rect", x: 400, y: 300, w: 160, h: 80, text: "Note" }],
    pins: [{ id: "pin_a", x: 100, y: 120, targetX: 140, targetY: 160, code: "D-01", label: "Screen" }],
  });

  // collectMoodboardSnapPeers includes visible cards, frames, shapes, swatches — excludes hidden + excluded id.
  const peers = collectMoodboardSnapPeers(layout, { rowIds: new Set(["row_c"]) });
  assert.equal(peers.length, 2 + 1 + 1 + 1); // row_a, row_b + frame + swatch + shape

  // Equal-gap spacing on X: row_a [40..220], row_b [260..440] -> gap = 40px -> target = 480px.
  const eqX = computeMoodboardSnapGuides(
    { x: 484, y: 88, w: 180, h: 140 },
    [
      { x: 40, y: 80, w: 180, h: 140 },
      { x: 260, y: 80, w: 180, h: 140 },
    ],
    8,
  );
  assert.equal(eqX.x, 480);
  const xSpacingGuides = eqX.guides.filter((g) => g.kind === "spacing");
  assert.equal(xSpacingGuides.length, 2);
  assert.equal(xSpacingGuides[0]?.label, "40px");

  // Equal-gap spacing on Y (center-between): [0..100] and [260..360] with moving h=100 -> center y=130 (gap 30px).
  const eqY = computeMoodboardSnapGuides(
    { x: 0, y: 136, w: 180, h: 100 },
    [
      { x: 0, y: 0, w: 180, h: 100 },
      { x: 0, y: 260, w: 180, h: 100 },
    ],
    8,
  );
  assert.equal(eqY.y, 130);
  const ySpacingGuides = eqY.guides.filter((g) => g.kind === "spacing");
  assert.equal(ySpacingGuides.length, 2);
  assert.equal(ySpacingGuides[0]?.label, "30px");

  // bypassSnap disables both alignment guide snapping and 16px grid snapping.
  const bypassed = applyMoodboardDragStep(
    layout,
    {
      kind: "cardMove",
      origins: { row_c: { x: 486, y: 80, box: layout.cards.row_c! } },
    },
    -3,
    3,
    { bypassSnap: true },
  );
  assert.equal(bypassed.guides.length, 0);
  assert.equal(bypassed.layout.cards.row_c?.x, 483);
  assert.equal(bypassed.layout.cards.row_c?.y, 83);

  // Compare targets capture enclosed frame items + visible individual cards.
  const targets = listMoodboardCompareTargets(
    [
      { id: "row_a", cells: { col_t: "Aluminum Screen" } },
      { id: "row_b", cells: { col_t: "Basalt Plinth" } },
      { id: "row_hid", cells: { col_t: "Hidden" } },
    ],
    [{ id: "col_t" }],
    layout,
  );
  assert.equal(targets.length, 3); // 1 frame + 2 visible cards
  assert.equal(targets[0]?.kind, "frame");
  assert.equal(targets[0]?.title, "Scheme A");
  assert.deepEqual([...(targets[0]?.rowIds ?? [])].sort(), ["row_a", "row_b"]);
  assert.equal(targets[0]?.swatches.length, 1);
  assert.equal(targets[0]?.pins.length, 1);
  assert.equal(targets[1]?.kind, "card");
  assert.equal(targets[1]?.title, "[A-01] Aluminum Screen");

  // Quick search & approval filter helpers
  const cardA = layout.cards.row_a!;
  const cardB = layout.cards.row_b!;
  assert.equal(matchesMoodboardCardFilter({ title: "Aluminum Screen", box: cardA, query: "", filter: "specKeyed" }), true);
  assert.equal(matchesMoodboardCardFilter({ title: "Basalt Plinth", box: cardB, query: "", filter: "specKeyed" }), false);
  assert.equal(matchesMoodboardCardFilter({ title: "Basalt Plinth", box: cardB, query: "", filter: "unstamped" }), true);
  assert.equal(matchesMoodboardCardFilter({ title: "Aluminum Screen", box: { ...cardA, approval: "approved" }, query: "a-01", filter: "approved" }), true);
  assert.equal(matchesMoodboardCardFilter({ title: "Aluminum Screen", box: { ...cardA, approval: "revise" }, query: "screen", filter: "approved" }), false);
  assert.equal(matchesMoodboardMetaFilter({ title: "Perf Metal", detail: "Anodized", code: "M-01", query: "anod", filter: "specKeyed" }), true);
  assert.equal(matchesMoodboardMetaFilter({ title: "Perf Metal", detail: "Anodized", code: "M-01", query: "", filter: "approved" }), false);
  assert.equal(matchesMoodboardMetaFilter({ title: "Perf Metal", detail: "Anodized", code: "", query: "metal", filter: "all" }), true);
});
