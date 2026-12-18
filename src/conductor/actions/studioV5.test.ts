import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MOODBOARD_APPROVALS, MoodboardCardLayoutSchema, MoodboardSwatchSchema, type MoodboardPin } from "../../model/moodboard";
import { resolveProjectPreset } from "../../model/projectPresets";
import { moodboardPage, moodboardSectionPages } from "../../output/moodboard";
import { pagesToPptx } from "../../output/pptx";
import { buildClientHandoutHtml } from "../../output/clientHandoutHtml";
import { usePresentationDeckStore } from "../../state/presentationDeckStore";
import { useCommentsStore } from "../../state/commentsStore";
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

    deck.setNotesExpanded(true);
    assert.equal(usePresentationDeckStore.getState().notesExpanded, true);
    deck.setNotesExpanded(false);
    assert.equal(usePresentationDeckStore.getState().notesExpanded, false);

    deck.setAutoAdvanceSec(15);
    assert.equal(usePresentationDeckStore.getState().autoAdvanceSec, 15);
    deck.setAutoAdvanceSec(30);
    assert.equal(usePresentationDeckStore.getState().autoAdvanceSec, 30);

    deck.stop();
    assert.equal(usePresentationDeckStore.getState().autoAdvanceSec, 0);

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
    const keyRes = await conductor.dispatch("moodboard.autoKeySpecs", { overwrite: false });
    assert.equal(keyRes.ok, true);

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
    assert.ok(html.includes("Download Review Feedback (.json)"));
    assert.ok(html.includes("Material & Finish Schedule Legend"));
    assert.ok(html.includes('data-section-filter="legend"'));
    assert.ok(html.includes('id="rv-summary"'));
    assert.ok(html.includes("01"));
    assert.ok(html.includes("<svg "));

    // Round-trip: import client review feedback JSON + persist presentation slides
    const fbRes = await conductor.dispatch("moodboard.importClientFeedback", {
      payload: JSON.stringify({
        format: "amalgative-client-feedback",
        version: 1,
        reviewer: "Library Director",
        items: [{ rowId, approval: "revise", note: "Increase louver depth on west bay" }],
      }),
    });
    assert.equal(fbRes.ok, true);
    const fbOut = fbRes.result as { updated: number; commented: number; unmatched: number };
    assert.equal(fbOut.updated, 1);
    assert.equal(fbOut.commented, 1);
    const boardAfter = useSheetStore.getState().sheet;
    assert.equal(boardAfter.moodboard?.cards[rowId]?.approval, "revise");
    assert.ok(
      useCommentsStore.getState().comments.some((c) => c.rowId === rowId && c.body.includes("Increase louver depth")),
    );

    const slidesRes = await conductor.dispatch("moodboard.setPresentationSlides", {
      slides: [
        { id: "moodboard", label: "Exterior Study", enabled: true, note: "Walk west elevation first" },
        { id: "schedule", label: "60% DD Track", enabled: true, note: "" },
      ],
    });
    assert.equal(slidesRes.ok, true);
    assert.equal(useSheetStore.getState().sheet.moodboard?.presentationSlides?.[0]?.label, "Exterior Study");

    // Pin & Schedule auto-link round-trip
    const pinRes = await conductor.dispatch("moodboard.addPin", {
      x: 100,
      y: 90,
      code: "D-01",
      label: "Anodized coping detail",
    });
    assert.equal(pinRes.ok, true);
    const syncRes = await conductor.dispatch("moodboard.createScheduleMilestones", { rowIds: [rowId] });
    assert.equal(syncRes.ok, true);
    const syncOut = syncRes.result as { created: number; skipped: number };
    assert.equal(syncOut.created, 1);
    assert.equal(syncOut.skipped, 0);
    // Idempotent second sync skips already-linked deliverable
    const syncAgain = await conductor.dispatch("moodboard.createScheduleMilestones", { rowIds: [rowId] });
    assert.equal(syncAgain.ok, true);
    assert.equal((syncAgain.result as { created: number }).created, 0);
    assert.equal((syncAgain.result as { skipped: number }).skipped, 1);

    // Group & Ungroup Design Board items in single undoable steps
    await conductor.dispatch("project.switchSheet", { sheetId: mbSheet.id });
    const rowId2 = String(mbSheet.rows[1]!.id);
    const swatchId = mbSheet.moodboard!.swatches[0]!.id;
    const grpRes = await conductor.dispatch("moodboard.groupItems", {
      rowIds: [rowId, rowId2],
      swatchIds: [swatchId],
    });
    assert.equal(grpRes.ok, true);
    const grpOut = grpRes.result as { groupId: string | null; count: number };
    assert.ok(grpOut.groupId?.startsWith("mbg_"));
    assert.equal(grpOut.count, 3);
    assert.equal(useSheetStore.getState().sheet.moodboard?.cards[rowId]?.groupId, grpOut.groupId);
    assert.equal(useSheetStore.getState().sheet.moodboard?.swatches[0]?.groupId, grpOut.groupId);

    // Single undo cleanly ungroups all grouped items
    useSheetStore.getState().undo();
    assert.equal(useSheetStore.getState().sheet.moodboard?.cards[rowId]?.groupId, undefined);
    assert.equal(useSheetStore.getState().sheet.moodboard?.swatches[0]?.groupId, undefined);
    useSheetStore.getState().redo();
    assert.equal(useSheetStore.getState().sheet.moodboard?.cards[rowId]?.groupId, grpOut.groupId);

    const ungrpRes = await conductor.dispatch("moodboard.ungroupItems", { groupIds: [grpOut.groupId!] });
    assert.equal(ungrpRes.ok, true);
    assert.equal((ungrpRes.result as { ungrouped: number }).ungrouped, 3);
    assert.equal(useSheetStore.getState().sheet.moodboard?.cards[rowId]?.groupId, undefined);

    // Batch styling & quick duplicate (Mod+D) in single undo steps
    const batchRes = await conductor.dispatch("moodboard.batchStyleCards", {
      rowIds: [rowId, rowId2],
      frame: "blueprint",
      bgColor: "#eef3f8",
      approval: "approved",
    });
    assert.equal(batchRes.ok, true);
    assert.equal((batchRes.result as { updated: number }).updated, 2);
    assert.equal(useSheetStore.getState().sheet.moodboard?.cards[rowId2]?.frame, "blueprint");
    assert.equal(useSheetStore.getState().sheet.moodboard?.cards[rowId2]?.approval, "approved");

    const rowCountBeforeDup = useSheetStore.getState().sheet.rows.length;
    const dupRes = await conductor.dispatch("moodboard.duplicateItems", {
      rowIds: [rowId],
      swatchIds: [swatchId],
      offset: 32,
    });
    assert.equal(dupRes.ok, true);
    const dupOut = dupRes.result as { duplicated: number; rowIds: string[]; swatchIds: string[] };
    assert.equal(dupOut.duplicated, 2);
    assert.equal(dupOut.rowIds.length, 1);
    assert.equal(dupOut.swatchIds.length, 1);
    assert.equal(useSheetStore.getState().sheet.rows.length, rowCountBeforeDup + 1);
    assert.ok(useSheetStore.getState().sheet.moodboard?.cards[dupOut.rowIds[0]!]);

    useSheetStore.getState().undo();
    assert.equal(useSheetStore.getState().sheet.rows.length, rowCountBeforeDup);

    const frameId = useSheetStore.getState().sheet.moodboard?.frames[0]?.id;
    assert.ok(frameId);
    const fitRes = await conductor.dispatch("moodboard.fitFrame", { frameId });
    assert.equal(fitRes.ok, true);
  });

  it("exports callout pins consistently across PDF/SVG ops, scoped multi-sheet ID-01/02 pages, PPTX, and HTML handout", () => {
    const preset = resolveProjectPreset("preset-studio-interior");
    assert.ok("build" in preset);
    const { sheets } = preset.build({ start: "2026-06-01" });
    const baseSheet = sheets[0]!;
    const f1 = baseSheet.moodboard?.frames[0];
    assert.ok(f1);
    const scopedSheet: typeof baseSheet = {
      ...baseSheet,
      moodboard: {
        ...baseSheet.moodboard!,
        frames: [
          f1,
          { id: "mbf_sec2" as typeof f1.id, title: "Secondary Gallery", x: 2400, y: 20, w: 460, h: 360, color: "#2563eb" },
        ],
        pins: [
          {
            id: "pin_sec1" as MoodboardPin["id"],
            x: f1.x + 60,
            y: f1.y + 60,
            targetX: f1.x + 120,
            targetY: f1.y + 110,
            code: "D-01",
            label: "Perf louver mullion",
            color: "#2e7d32",
          },
          {
            id: "pin_sec2" as MoodboardPin["id"],
            x: 2460,
            y: 90,
            targetX: 2520,
            targetY: 140,
            code: "D-02",
            label: "Skylight baffle",
            color: "#2563eb",
          },
        ],
      },
    };

    const fullPage = moodboardPage({ sheet: scopedSheet, style: { size: "A3 landscape", family: "sans-serif" }, embedSvg: false });
    assert.ok(fullPage.ops.some((op) => op.from === "pin:pin_sec1" && op.op === "line"));
    assert.ok(fullPage.ops.some((op) => op.from === "pin:pin_sec1" && op.op === "circle"));
    assert.ok(fullPage.ops.some((op) => op.from === "pin:pin_sec1" && op.op === "text" && op.text.includes("D-01")));

    const sectionPages = moodboardSectionPages({ sheet: scopedSheet, style: { size: "A3 landscape", family: "sans-serif" }, embedSvg: false });
    assert.equal(sectionPages.length, 2);
    assert.ok(sectionPages[0]!.ops.some((op) => op.from === "pin:pin_sec1"));
    assert.ok(!sectionPages[0]!.ops.some((op) => op.from === "pin:pin_sec2"));
    assert.ok(sectionPages[1]!.ops.some((op) => op.from === "pin:pin_sec2"));
    assert.ok(!sectionPages[1]!.ops.some((op) => op.from === "pin:pin_sec1"));

    const pptxBytes = pagesToPptx([fullPage], { title: "Pin Export" });
    assert.ok(pptxBytes.length > 200);

    const html = buildClientHandoutHtml({
      title: "Canal Pin Review",
      generatedDate: "2026-12-18",
      moodboardSheet: scopedSheet,
    });
    assert.ok(html.includes("data-handout-pins"));
    assert.ok(html.includes("D-01"));
    assert.ok(html.includes("Perf louver mullion"));
    assert.ok(html.includes('id="rv-copy-md"'));
    assert.ok(html.includes('id="lb-prev"'));
    assert.ok(html.includes('id="lb-next"'));
    assert.ok(html.includes('id="lb-zoom"'));
    assert.ok(html.includes("Copy Review Summary"));
  });
});
