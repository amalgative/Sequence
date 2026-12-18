import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MOODBOARD_APPROVALS, MoodboardCardLayoutSchema, MoodboardSwatchSchema } from "../../model/moodboard";
import { resolveProjectPreset } from "../../model/projectPresets";
import { moodboardPage } from "../../output/moodboard";
import { usePresentationDeckStore } from "../../state/presentationDeckStore";
import { useStudioModeStore } from "../../state/studioModeStore";
import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../actions";
import "./moodboardActions";
import "./projectActions";
import "./reportPackSnapshotActions";

describe("Studio V5 features (Stamps, Tall Swatches, Multi-Sheet Deck & Cover, Client View, HTML Handout)", () => {
  it("moodboard.placeCard stores client approval stamps and syncs Status dropdown when present", async () => {
    const preset = resolveProjectPreset("preset-studio-interior");
    assert.ok("build" in preset);
    const { sheets } = preset.build({ start: "2026-06-01" });
    const mbSheet = sheets[0]!;
    useSheetStore.getState().setSheet(mbSheet);
    const rowId = String(mbSheet.rows[0]!.id);

    for (const stamp of MOODBOARD_APPROVALS) {
      const res = await conductor.dispatch("moodboard.placeCard", { rowId, approval: stamp });
      assert.equal(res.ok, true);
      const updated = useSheetStore.getState().sheet;
      assert.equal(updated.moodboard?.cards[rowId]?.approval, stamp);
    }

    const cleared = await conductor.dispatch("moodboard.placeCard", { rowId, approval: null });
    assert.equal(cleared.ok, true);
    assert.equal(useSheetStore.getState().sheet.moodboard?.cards[rowId]?.approval, undefined);

    MoodboardCardLayoutSchema.parse({ x: 10, y: 20, approval: "approved" });
  });

  it("moodboard.updateSwatch supports tall sample chip layout and renders clean PDF vector ops", async () => {
    const preset = resolveProjectPreset("preset-studio-interior");
    assert.ok("build" in preset);
    const { sheets } = preset.build({ start: "2026-06-01" });
    const mbSheet = sheets[0]!;
    useSheetStore.getState().setSheet(mbSheet);
    const swatchId = mbSheet.moodboard!.swatches[0]!.id;

    const r = await conductor.dispatch("moodboard.updateSwatch", { swatchId, layout: "tall" });
    assert.equal(r.ok, true);
    const updated = useSheetStore.getState().sheet;
    assert.equal(updated.moodboard?.swatches[0]?.layout, "tall");

    const parsed = MoodboardSwatchSchema.parse(updated.moodboard?.swatches[0]);
    assert.equal(parsed.layout, "tall");

    const page = moodboardPage({ sheet: updated, style: { size: "A3 landscape", family: "sans-serif" }, embedSvg: false });
    assert.ok(page.ops.some((op) => op.op === "rect" && op.from === `swatch:${swatchId}`));
  });

  it("usePresentationDeckStore coverActive and useStudioModeStore clientTimeline toggle cleanly", () => {
    const deck = usePresentationDeckStore.getState();
    deck.resetSlides();
    assert.equal(usePresentationDeckStore.getState().slides[0]?.id, "moodboard");

    deck.start(undefined, 0);
    deck.setCoverActive(true);
    assert.equal(usePresentationDeckStore.getState().coverActive, true);
    deck.next();
    assert.equal(usePresentationDeckStore.getState().coverActive, false);
    assert.equal(usePresentationDeckStore.getState().slideIndex, 0);
    deck.stop();

    const studio = useStudioModeStore.getState();
    studio.setClientTimeline(false);
    assert.equal(useStudioModeStore.getState().clientTimeline, false);
    studio.toggleClientTimeline();
    assert.equal(useStudioModeStore.getState().clientTimeline, true);
    studio.setClientTimeline(false);
  });

  it("view.exportClientHandout compiles a self-contained HTML review package across multi-sheet project", async () => {
    const newRes = await conductor.dispatch("project.newFromPreset", {
      preset: "preset-studio-interior",
      start: "2026-06-01",
      replaceUnsaved: true,
    });
    assert.equal(newRes.ok, true);

    const mbSheet = useSheetStore.getState().sheets[0]!;
    const schedSheet = useSheetStore.getState().sheets[1]!;
    const rowId = String(mbSheet.rows[0]!.id);
    const stampRes = await conductor.dispatch("moodboard.placeCard", { rowId, approval: "approved" });
    assert.equal(stampRes.ok, true);

    await conductor.dispatch("project.switchSheet", { sheetId: schedSheet.id });

    const res = await conductor.dispatch("view.exportClientHandout", {});
    assert.equal(res.ok, true);
    const out = res.result as { filename: string; mime: string; base64: string; sections: string[] };
    assert.ok(out.filename.endsWith("-handout.html"));
    assert.match(out.mime, /text\/html/);
    assert.deepEqual(out.sections, ["moodboard", "dashboard", "schedule"]);

    const html = Buffer.from(out.base64, "base64").toString("utf8");
    assert.ok(html.startsWith("<!doctype html>"));
    assert.ok(html.includes("Canal Branch Library"));
    assert.ok(html.includes("Perforated Aluminum Screen"));
    assert.ok(html.includes("Approved"));
    assert.ok(html.includes("<svg "));
  });
});
