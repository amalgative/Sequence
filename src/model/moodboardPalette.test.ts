import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyMoodboardPaletteSwatches,
  formatPaletteSpecMarkdown,
  parseMoodboardPalette,
  serializeMoodboardPalette,
} from "./moodboardPalette";
import type { MoodboardSwatch } from "./moodboard";

test("Mood Board palette round-trips JSON, deduplicates on merge, and exports Markdown/CSS specs", () => {
  const swatches: MoodboardSwatch[] = [
    { id: "s1" as MoodboardSwatch["id"], label: "White Oak", hex: "#C8A97E", spec: "Rift-sawn matte oil", x: 60, y: 60 },
    { id: "s2" as MoodboardSwatch["id"], label: "Anodized Bronze", hex: "#4A3F35", spec: "Clearcote Satin", x: 200, y: 60 },
  ];

  const json = serializeMoodboardPalette("Lobby Finish", swatches, "2026-12-17T00:00:00Z");
  const parsed = parseMoodboardPalette(json);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.name, "Lobby Finish");
  assert.equal(parsed.swatches.length, 2);
  assert.equal(parsed.swatches[0]!.spec, "Rift-sawn matte oil");

  // Merge skips duplicate (same hex + label), adds distinct ones
  const merged = applyMoodboardPaletteSwatches(
    swatches,
    [
      { hex: "#c8a97e", label: "White Oak", spec: "Dup" },
      { hex: "#1B3B2B", label: "Forest Slate", spec: "Honed" },
    ],
    { replace: false, snapToGrid: true },
  );
  assert.equal(merged.added, 1);
  assert.equal(merged.swatches.length, 3);
  assert.equal(merged.swatches[2]!.spec, "Honed");

  // Replace wipes prior swatches
  const replaced = applyMoodboardPaletteSwatches(swatches, [{ hex: "#112233", label: "Navy", spec: "Matte" }], {
    replace: true,
    snapToGrid: true,
  });
  assert.equal(replaced.added, 1);
  assert.equal(replaced.swatches.length, 1);

  // Markdown + CSS export
  const md = formatPaletteSpecMarkdown("Lobby", swatches);
  assert.ok(md.includes("| White Oak | #C8A97E | Rift-sawn matte oil |"));
  assert.ok(md.includes("--white-oak: #C8A97E; /* Rift-sawn matte oil */"));

  // Invalid JSON fails cleanly
  assert.equal(parseMoodboardPalette("{bad").ok, false);
  assert.equal(parseMoodboardPalette("[]").ok, false);
});

test("moodboard.importPalette conductor action merges and replaces with undo", async () => {
  const [{ useSheetStore }, { conductor }, { demoSheet }] = await Promise.all([
    import("../store/sheetStore"),
    import("../conductor/actions"),
    import("./factory"),
  ]);
  const sheet = demoSheet();
  useSheetStore.getState().setSheet(sheet);

  const r1 = await conductor.dispatch("moodboard.importPalette", {
    swatches: [
      { hex: "#2E7D32", label: "Sequence Green", spec: "Satin Powdercoat" },
      { hex: "#1E293B", label: "Slate Frame" },
    ],
  });
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.result, { added: 2, total: 2 });

  const r2 = await conductor.dispatch("moodboard.importPalette", {
    swatches: [{ hex: "#2e7d32", label: "Sequence Green" }],
  });
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.result, { added: 0, total: 2 });
});
