import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { useStudioBrandStore } from "../../state/studioBrandStore";
import { useMaterialLibraryStore } from "../../state/materialLibraryStore";
import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../actions";
import "./moodboardActions";
import "./reportPackSnapshotActions";
import "./projectActions";

describe("Wave 1 conductor actions", () => {
  it("inherits Studio Brand Kit in Design Board PDF/SVG and HTML Handout exports", async () => {
    const newRes = await conductor.dispatch("project.newFromPreset", {
      preset: "preset-studio-interior",
      start: "2026-06-01",
      replaceUnsaved: true,
    });
    assert.equal(newRes.ok, true);

    useStudioBrandStore.getState().reset();
    const setBrand = await conductor.dispatch("studio.setBrandKit", {
      firmName: "Sonoran Architecture",
      subtitle: "DD Issue Set",
      primaryAccent: "#9a4a2e",
    });
    assert.equal(setBrand.ok, true);

    const getBrand = await conductor.dispatch("studio.getBrandKit", {});
    assert.equal(getBrand.ok, true);
    assert.equal((getBrand.result as { brand: { firmName: string } }).brand.firmName, "Sonoran Architecture");

    // Clear per-board clientName so workspace Studio Brand Kit inheritance applies.
    useSheetStore.getState().setMoodboardLayout((prev) => ({
      ...prev,
      exportHeader: undefined,
    }));

    const svgRes = await conductor.dispatch("moodboard.exportSvg", { size: "11x17 landscape" });
    assert.equal(svgRes.ok, true);

    const handoutRes = await conductor.dispatch("view.exportClientHandout", {});
    assert.equal(handoutRes.ok, true);
    const b64 = (handoutRes.result as { base64: string }).base64;
    const html = Buffer.from(b64, "base64").toString("utf8");
    assert.ok(html.includes("Sonoran Architecture"));
    useStudioBrandStore.getState().reset();
  });

  it("saves, lists, drops to board, and deletes workspace materials", async () => {
    const saved = await conductor.dispatch("materialLibrary.save", {
      name: "Basalt Paver",
      hex: "#4a4e54",
      specKey: "P-01",
      spec: "Flamed finish",
      manufacturer: "Desert Stone",
      category: "Exterior",
    });
    assert.equal(saved.ok, true);
    const entryId = (saved.result as { saved: { id: string } }).saved.id;

    const list = await conductor.dispatch("materialLibrary.list", {});
    assert.equal(list.ok, true);
    assert.ok((list.result as { count: number }).count >= 1);

    const beforeSwatches = useSheetStore.getState().sheet.moodboard?.swatches.length ?? 0;
    const dropped = await conductor.dispatch("materialLibrary.dropToBoard", { id: entryId, x: 120, y: 140 });
    assert.equal(dropped.ok, true);
    assert.equal(useSheetStore.getState().sheet.moodboard?.swatches.length, beforeSwatches + 1);

    const del = await conductor.dispatch("materialLibrary.delete", { id: entryId });
    assert.equal(del.ok, true);
    assert.equal((del.result as { deleted: boolean }).deleted, true);
    assert.equal(useMaterialLibraryStore.getState().entries.some((e) => e.id === entryId), false);
  });

  it("saves, restores (with undo), deletes Design Board revisions, and updates card framing", async () => {
    const newRes = await conductor.dispatch("project.newFromPreset", {
      preset: "preset-studio-interior",
      start: "2026-06-01",
      replaceUnsaved: true,
    });
    assert.equal(newRes.ok, true);
    const sheet = useSheetStore.getState().sheet;
    const firstRowId = String(sheet.rows[0]!.id);
    await conductor.dispatch("moodboard.placeCard", { rowId: firstRowId, x: 64, y: 64 });

    const revRes = await conductor.dispatch("moodboard.saveRevision", {
      name: "Rev A — Massing",
      note: "Baseline",
    });
    assert.equal(revRes.ok, true);
    const revId = (revRes.result as { revisionId: string }).revisionId;

    const rotRes = await conductor.dispatch("moodboard.updateCardTransform", {
      rowId: firstRowId,
      rotation: -4,
      cropZoom: 1.6,
      cropX: 30,
      cropY: 70,
      richNote: true,
    });
    assert.equal(rotRes.ok, true);
    assert.equal(useSheetStore.getState().sheet.moodboard?.cards[firstRowId]?.rotation, -4);
    assert.equal(useSheetStore.getState().sheet.moodboard?.cards[firstRowId]?.cropZoom, 1.6);

    const restoreRes = await conductor.dispatch("moodboard.restoreRevision", { revisionId: revId });
    assert.equal(restoreRes.ok, true);
    assert.equal(useSheetStore.getState().sheet.moodboard?.cards[firstRowId]?.rotation, undefined);

    const delRes = await conductor.dispatch("moodboard.deleteRevision", { revisionId: revId });
    assert.equal(delRes.ok, true);
    assert.equal((delRes.result as { deleted: boolean }).deleted, true);
  });
});
