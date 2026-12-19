import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { conductor } from "../conductor/actions";
import "../conductor/actions/moodboardActions";
import "../conductor/actions/projectActions";
import { newId } from "../model/ids";
import { PackPartSchema, partTitle } from "../model/pack";
import { usePresentationDeckStore } from "../state/presentationDeckStore";
import { useSheetStore } from "../store/sheetStore";
import { tallyCompareVotes } from "../sync/presentationSync";
import { encodePng } from "./image";
import { composeArchitecturalSheets, defaultComposedSheets } from "./sheetComposer";

function makeTinyPngDataUrl(): string {
  const rgb = new Uint8Array(6 * 4 * 3);
  for (let i = 0; i < 6 * 4; i++) {
    rgb[i * 3] = 60;
    rgb[i * 3 + 1] = 110;
    rgb[i * 3 + 2] = 90;
  }
  const raw = encodePng(rgb, 6, 4);
  return `data:image/png;base64,${Buffer.from(raw, "latin1").toString("base64")}`;
}

describe("Wave C Studio suite", () => {
  beforeEach(async () => {
    await conductor.dispatch("project.newFromPreset", {
      preset: "preset-studio-interior",
      start: "2026-06-01",
      replaceUnsaved: true,
    });
    usePresentationDeckStore.getState().clearCompareVotes();
  });

  it("persists composedSheets on the project, embeds card PNG thumbnails, and reads saved set in exportPdf", async () => {
    const st = useSheetStore.getState();
    const firstRowId = st.sheet.rows[0]?.id;
    assert.ok(firstRowId);

    const pngUrl = makeTinyPngDataUrl();
    st.attachRowFile({
      id: newId("attachment"),
      rowId: firstRowId,
      name: "elevation.png",
      mime: "image/png",
      sizeBytes: 120,
      addedBy: "studio",
      addedAt: "2026-12-19T00:00:00Z",
      blobRef: { kind: "data", url: pngUrl },
    } as never);

    const customSpecs = [
      {
        id: "cs_1",
        number: "A-101",
        title: "Concept & Materials",
        pageSize: "11x17 landscape" as const,
        sections: ["board" as const, "notes" as const],
        notes: "Saved project set",
      },
      {
        id: "cs_2",
        number: "A-102",
        title: "Finish Matrix",
        pageSize: "ARCH D landscape" as const,
        sections: ["finishTable" as const],
      },
    ];

    const saved = await conductor.dispatch("moodboard.setComposedSheets", { specs: customSpecs });
    assert.equal(saved.ok, true);
    assert.equal(useSheetStore.getState().sheet.moodboard?.composedSheets?.length, 2);
    assert.equal(useSheetStore.getState().sheet.moodboard?.composedSheets?.[0]?.number, "A-101");

    const updated = useSheetStore.getState();
    const pages = composeArchitecturalSheets(updated.sheets, updated.sheet, customSpecs, {
      firmName: "Sonoran Studio",
      date: "2026-12-19",
    });
    assert.equal(pages.length, 2);
    assert.ok(pages[0]!.ops.some((op) => op.op === "image"), "expected card PNG thumbnail image op on composed sheet");

    // exportPdf with no specsJson reads the saved composedSheets on the project.
    const exported = await conductor.dispatch("sheetComposer.exportPdf", {});
    assert.equal(exported.ok, true);
    if (!exported.ok) return;
    const payload = exported.result as { pageCount: number; base64: string };
    assert.equal(payload.pageCount, 2);
    assert.equal(atob(payload.base64).slice(0, 5), "%PDF-");
  });

  it("validates sheetComposer as a Report Pack part kind", () => {
    const parsed = PackPartSchema.safeParse({
      id: newId("packPart"),
      kind: "sheetComposer",
      title: "",
      appendix: false,
    });
    assert.equal(parsed.success, true);
    if (!parsed.success) return;
    assert.equal(partTitle(parsed.data, { report: () => undefined, dashboard: () => undefined }), "Architectural sheet set");
    assert.equal(defaultComposedSheets().length, 2);
  });

  it("tracks and merges live Pin-Up Compare votes inside presentationDeckStore", () => {
    const deck = usePresentationDeckStore.getState();
    deck.castCompareVote("u1", "A");
    deck.castCompareVote("u2", "B");
    assert.deepEqual(tallyCompareVotes(usePresentationDeckStore.getState().compareVotes), {
      optionA: 1,
      optionB: 1,
      total: 2,
    });

    deck.applyRemotePresenter({
      presenterId: "u3",
      presenterName: "Elena",
      slideIndex: 0,
      slideId: "moodboard",
      updatedAt: 1700000009000,
      active: true,
      votes: { u3: "A", u2: "A" },
    });
    assert.deepEqual(tallyCompareVotes(usePresentationDeckStore.getState().compareVotes), {
      optionA: 3,
      optionB: 0,
      total: 3,
    });
  });
});
