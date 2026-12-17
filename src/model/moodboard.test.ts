import { test } from "node:test";
import assert from "node:assert/strict";
import { serialize, deserialize } from "../io/amsq";
import { createKanbanSheet } from "./factory";
import {
  computeMoodboardArrange,
  defaultMoodboardLayout,
  fileExtensionBadge,
  isDrawingFileName,
  isPdfFileName,
  isPreviewableImageName,
  MoodboardLayoutSchema,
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
  assert.equal(isPdfFileName("Spec.pdf"), true);
  assert.equal(isDrawingFileName("Floor_01.DWG"), true);
  assert.equal(fileExtensionBadge("Plan-A101.dwg"), "DWG");

  const arranged = computeMoodboardArrange(["r1", "r2", "r3", "r4", "r5"], { style: "masonry", columns: 3 });
  assert.equal(Object.keys(arranged).length, 5);
  assert.ok(arranged.r4!.y > arranged.r1!.y, "second masonry row flows below first");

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
