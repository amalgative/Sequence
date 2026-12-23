import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_STUDIO_BRAND_KIT,
  mergeExportHeaderWithBrand,
  parseStudioBrandBundle,
  parseStudioBrandKit,
  serializeStudioBrandBundle,
  StudioBrandKitSchema,
} from "./studioBrand";
import {
  parseMaterialLibrary,
  parseMaterialLibraryImport,
  serializeMaterialLibrary,
} from "./materialLibrary";
import {
  captureMoodboardRevision,
  deleteMoodboardRevision,
  listMoodboardCompareTargets,
  MoodboardLayoutSchema,
  restoreMoodboardRevision,
  type MoodboardRevision,
} from "./moodboard";
import { newId } from "./ids";

describe("Wave 1 models: Brand Kit, Material Library, Revisions, Card Transforms", () => {
  it("StudioBrandKit parses safely and merges with per-board export headers", () => {
    assert.deepEqual(parseStudioBrandKit(null), DEFAULT_STUDIO_BRAND_KIT);
    assert.deepEqual(parseStudioBrandKit("{bad"), DEFAULT_STUDIO_BRAND_KIT);

    const brand = StudioBrandKitSchema.parse({
      firmName: "Desert Studio Architects",
      subtitle: "60% DD Submittal",
      logoDataUrl: "data:image/png;base64,AAAA",
      primaryAccent: "#b86b4b",
    });
    const inherited = mergeExportHeaderWithBrand(undefined, brand);
    assert.equal(inherited.clientName, "Desert Studio Architects");
    assert.equal(inherited.subtitle, "60% DD Submittal");
    assert.equal(inherited.logoDataUrl, "data:image/png;base64,AAAA");
    assert.equal(inherited.accent, "#b86b4b");

    const overridden = mergeExportHeaderWithBrand({ clientName: "Canal Library", subtitle: "" }, brand);
    assert.equal(overridden.clientName, "Canal Library");
    assert.equal(overridden.subtitle, "60% DD Submittal");

    const serialized = serializeStudioBrandBundle(brand);
    const roundTripped = parseStudioBrandBundle(serialized);
    assert.ok("ok" in roundTripped && roundTripped.ok);
    if ("ok" in roundTripped) assert.deepEqual(roundTripped.brand, brand);
    assert.ok("error" in parseStudioBrandBundle("{bad"));
    assert.ok("error" in parseStudioBrandBundle(JSON.stringify({ format: "wrong-format", brand })));
  });

  it("Material Library round-trips JSON export/import and mints valid mat_ ids", () => {
    const id = newId("materialEntry");
    const serialized = serializeMaterialLibrary([
      {
        id,
        name: "Perforated Bronze Screen",
        hex: "#8c6d46",
        specKey: "M-04",
        spec: "35% open area",
        manufacturer: "Studio Metal",
        category: "Exterior",
      },
    ]);
    const parsed = parseMaterialLibraryImport(serialized);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.entries.length, 1);
    assert.equal(parsed.entries[0]?.id, id);

    // Import bare array without mat_ id
    const bare = parseMaterialLibraryImport(JSON.stringify([{ name: "White Oak", hex: "#c8a97e" }]));
    assert.equal(bare.ok, true);
    if (!bare.ok) return;
    assert.ok(bare.entries[0]?.id.startsWith("mat_"));
    assert.deepEqual(parseMaterialLibrary("invalid"), []);
  });

  it("Design Board revisions capture, restore, delete, and appear in compare targets", () => {
    const revId = newId("mbRevision") as MoodboardRevision["id"];
    const base = MoodboardLayoutSchema.parse({
      cards: {
        row_a: {
          x: 40,
          y: 40,
          w: 240,
          h: 220,
          z: 1,
          frame: "polaroid",
          rotation: -3,
          cropZoom: 1.5,
          cropX: 25,
          cropY: 75,
          richNote: true,
        },
      },
      swatches: [{ id: "mbs_1", label: "Terracotta", hex: "#b86b4b", x: 100, y: 300 }],
    });
    assert.equal(base.cards.row_a?.rotation, -3);
    assert.equal(base.cards.row_a?.cropZoom, 1.5);
    assert.equal(base.cards.row_a?.richNote, true);

    const snapped = captureMoodboardRevision(base, {
      id: revId,
      name: "30% SD Concept",
      createdAt: "2026-12-18T12:00:00Z",
      note: "Initial massing & terracotta study",
    });
    assert.equal(snapped.revisions?.length, 1);

    // Mutate live layout, verify revision stays isolated and shows in compare targets
    const mutated = {
      ...snapped,
      cards: { row_a: { ...snapped.cards.row_a!, x: 220, rotation: 4 } },
      swatches: [],
    };
    const targets = listMoodboardCompareTargets([{ id: "row_a", cells: { col_t: "Facade" } }], [{ id: "col_t" }], mutated);
    const revTarget = targets.find((t) => t.kind === "revision");
    assert.ok(revTarget);
    assert.equal(revTarget.title, "30% SD Concept");
    assert.equal(revTarget.cardsOverride?.row_a?.x, 40);
    assert.equal(revTarget.swatches.length, 1);

    const restored = restoreMoodboardRevision(mutated, revId);
    assert.equal(restored.restored, true);
    assert.equal(restored.layout.cards.row_a?.x, 40);
    assert.equal(restored.layout.swatches.length, 1);
    assert.equal(restored.layout.revisions?.length, 1);

    const deleted = deleteMoodboardRevision(restored.layout, revId);
    assert.equal(deleted.deleted, true);
    assert.equal(deleted.layout.revisions?.length, 0);
  });
});
