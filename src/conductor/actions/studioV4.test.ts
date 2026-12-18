import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../../model/factory";
import { MoodboardLayoutSchema, MoodboardShapeSchema, MoodboardSwatchSchema } from "../../model/moodboard";
import { resolveProjectPreset } from "../../model/projectPresets";
import { parseDrawingRevisionBadge } from "../../model/suiteInterop";
import { moodboardPage } from "../../output/moodboard";
import { GanttSchema } from "../../engine/settings/schema";
import { THEME_PRESETS } from "../../theme/themes";
import { usePresentationDeckStore } from "../../state/presentationDeckStore";
import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../actions";
import "./moodboardActions";
import "./reportPackSnapshotActions";

describe("Studio V4 polish, Presentation Deck V2, Warm Studio & Handoff V2", () => {
  it("Mood Board V4 actions update swatch texture/width, shape typography, and export cover header", async () => {
    const base = demoSheet();
    useSheetStore.getState().setSheet({
      ...base,
      moodboard: MoodboardLayoutSchema.parse({
        background: "paper",
        swatches: [{ id: "mbs_1", label: "Travertine", hex: "#D6CFC2", x: 40, y: 60 }],
        shapes: [],
      }),
    });

    const swRes = await conductor.dispatch("moodboard.updateSwatch", {
      swatchId: "mbs_1",
      textureUrl: "data:image/png;base64,iVBORw0KGgo=",
      width: 248,
    });
    assert.equal(swRes.ok, true);

    const shpRes = await conductor.dispatch("moodboard.addShape", {
      kind: "text",
      text: "FINISH PALETTE",
      fontFamily: "serif",
      letterSpacing: 2,
    });
    assert.equal(shpRes.ok, true);
    const shapeId = (shpRes.result as { shapeId: string }).shapeId;

    const hdrRes = await conductor.dispatch("moodboard.setExportHeader", {
      clientName: "Canal Branch Library",
      subtitle: "60% DD Material Board",
    });
    assert.equal(hdrRes.ok, true);

    const updated = useSheetStore.getState().sheet;
    assert.equal(updated.moodboard?.swatches[0]?.width, 248);
    assert.equal(updated.moodboard?.swatches[0]?.textureUrl, "data:image/png;base64,iVBORw0KGgo=");
    const shape = updated.moodboard?.shapes.find((s) => s.id === shapeId);
    assert.equal(shape?.fontFamily, "serif");
    assert.equal(shape?.letterSpacing, 2);
    assert.equal(updated.moodboard?.exportHeader?.clientName, "Canal Branch Library");

    const plotted = moodboardPage({ sheet: updated, style: { size: "A3 landscape", family: "sans-serif" }, embedSvg: false });
    const allText = plotted.ops.filter((o) => o.op === "text").map((o) => o.text).join(" ");
    assert.match(allText, /Canal Branch Library/);
    assert.match(allText, /60% DD Material Board/);

    MoodboardShapeSchema.parse(shape);
    MoodboardSwatchSchema.parse(updated.moodboard?.swatches[0]);
  });

  it("usePresentationDeckStore customizes slides and view.exportPresentationDeck builds PDF & PPTX", async () => {
    const preset = resolveProjectPreset("preset-studio-interior");
    assert.ok("build" in preset);
    const { sheets } = preset.build({ start: "2026-06-01" });
    useSheetStore.getState().setSheet(sheets[0]!);

    const deck = usePresentationDeckStore.getState();
    deck.resetSlides();
    deck.setSlideLabel("moodboard", "Materials Showcase");
    deck.setSlideNote("moodboard", "Review stone vein cut options");
    deck.toggleSlide("board");
    deck.moveSlide(1, 1);

    const state = usePresentationDeckStore.getState();
    assert.equal(state.slides[0]?.label, "Materials Showcase");
    assert.equal(state.slides[0]?.note, "Review stone vein cut options");
    assert.equal(state.slides.find((s) => s.id === "board")?.enabled, false);

    const pdfRes = await conductor.dispatch("view.exportPresentationDeck", {
      format: "pdf",
      slides: ["moodboard"],
      title: "Canal Branch Client Review",
    });
    assert.equal(pdfRes.ok, true);
    const pdfOut = pdfRes.result as { pageCount: number; base64: string; mime: string };
    assert.ok(pdfOut.pageCount >= 2);
    assert.equal(pdfOut.mime, "application/pdf");
    assert.ok(pdfOut.base64.length > 100);

    const pptxRes = await conductor.dispatch("view.exportPresentationDeck", {
      format: "pptx",
      slides: ["moodboard"],
      title: "Canal Branch Client Review",
    });
    assert.equal(pptxRes.ok, true);
    const pptxOut = pptxRes.result as { pageCount: number; base64: string; mime: string };
    assert.ok(pptxOut.pageCount >= 2);
    assert.ok(pptxOut.base64.length > 100);

    deck.resetSlides();
  });

  it("Built-in theme presets match suite (dark/light/oled), studioBarFinish schema default, and showcase presets validate", () => {
    assert.deepEqual(Object.keys(THEME_PRESETS), ["dark", "light", "oled"]);
    assert.equal(GanttSchema.parse({}).studioBarFinish, false);
    assert.equal(GanttSchema.parse({ studioBarFinish: true }).studioBarFinish, true);

    for (const id of ["preset-studio-interior", "preset-residential-renovation", "preset-creative-campaign"]) {
      const p = resolveProjectPreset(id);
      assert.ok("build" in p, `Missing preset ${id}`);
      const built = p.build({ start: "2026-07-01" });
      assert.ok(built.sheets.length >= 2);
    }
  });

  it("parseDrawingRevisionBadge extracts sheet numbers and revisions for Draft/Redline cards", () => {
    assert.deepEqual(parseDrawingRevisionBadge("A101_MainLobby_RevC.amdr"), { sheetNo: "A101", rev: "Rev C" });
    assert.deepEqual(parseDrawingRevisionBadge("ID-204 Lighting Plan R2.pdf"), { sheetNo: "ID-204", rev: "Rev 2" });
    assert.deepEqual(parseDrawingRevisionBadge("meeting-notes.txt"), { sheetNo: null, rev: null });
  });
});
