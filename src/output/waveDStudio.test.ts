import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { conductor } from "../conductor/actions";
import "../conductor/actions/moodboardActions";
import "../conductor/actions/projectActions";
import { isRectInViewport, MOODBOARD_CULL_THRESHOLD } from "../model/moodboard";
import { usePresentationDeckStore } from "../state/presentationDeckStore";
import { useSheetStore } from "../store/sheetStore";
import { buildClientHandoutHtml } from "./clientHandoutHtml";
import { splitFontFacePath } from "./faceStore";
import { ttcFaceCount } from "./font";
import { composeArchitecturalSheets } from "./sheetComposer";
import { pagesToSvg } from "./svg";

describe("Wave D Studio suite", () => {
  beforeEach(async () => {
    await conductor.dispatch("project.newFromPreset", {
      preset: "preset-studio-interior",
      start: "2026-06-01",
      replaceUnsaved: true,
    });
    usePresentationDeckStore.getState().clearCompareVotes();
  });

  it("supports Sheet Composer V3 layouts and automatic Finish Table overflow pagination", () => {
    const st = useSheetStore.getState();
    // Seed 26 swatches so finishTable overflows one 11x17 page.
    st.setMoodboardLayout((prev) => ({
      ...prev,
      swatches: Array.from({ length: 26 }, (_, i) => ({
        id: `mbs_ov_${i}` as never,
        label: `Finish Sample ${i + 1}`,
        hex: "#8b7355",
        specKey: `F-${String(i + 1).padStart(2, "0")}`,
        supplier: "Sonoran Supply",
        unitCost: 25 + i,
        unit: "sf",
        leadTimeWeeks: i % 3 === 0 ? 10 : 4,
        x: 40 + (i % 4) * 200,
        y: 40 + Math.floor(i / 4) * 100,
      })),
    }));

    const latest = useSheetStore.getState();
    for (const layout of ["stacked", "twoColumn", "pinupGrid"] as const) {
      const pages = composeArchitecturalSheets(
        latest.sheets,
        latest.sheet,
        [
          {
            id: `s_${layout}`,
            number: "ID-10",
            title: `Layout ${layout}`,
            pageSize: "11x17 landscape",
            layout,
            sections: ["board", "finishTable", "notes"],
            notes: "Test notes",
          },
        ],
        { firmName: "Studio", date: "2026-12-19" },
      );
      assert.ok(pages.length >= 2, `expected overflow continuation pages for ${layout}, got ${pages.length}`);
      assert.equal(pages[0]!.total, pages.length);
      const contText = pages[1]!.ops.some((op) => op.op === "text" && op.text.includes("CONTINUED"));
      assert.ok(contText, `expected continuation header on page 2 for ${layout}`);
    }
  });

  it("renders Handout V5 finish cost/lead schedule, composed sheet SVGs, and hydrates Option A/B votes on feedback import", async () => {
    const st = useSheetStore.getState();
    st.setMoodboardLayout((prev) => ({
      ...prev,
      swatches: [
        {
          id: "mbs_h1" as never,
          label: "Perf Metal Screen",
          hex: "#a0826d",
          specKey: "M-01",
          supplier: "Desert Metals",
          unitCost: 92,
          unit: "sf",
          leadTimeWeeks: 11,
          x: 60,
          y: 60,
        },
      ],
    }));

    const latest = useSheetStore.getState();
    const pages = composeArchitecturalSheets(latest.sheets, latest.sheet, [
      {
        id: "hs1",
        number: "ID-01",
        title: "Concept",
        pageSize: "11x17 landscape",
        layout: "twoColumn",
        sections: ["board", "notes"],
        notes: "Client copy",
      },
    ]);
    const html = buildClientHandoutHtml({
      title: "Canal Review",
      generatedDate: "2026-12-19",
      moodboardSheet: latest.sheet,
      composedSheetSvgs: pagesToSvg(pages),
    });
    assert.ok(html.includes('data-section-kind="finish-cost"'));
    assert.ok(html.includes("Desert Metals"));
    assert.ok(html.includes("Long-Lead"));
    assert.ok(html.includes('data-section-kind="composed-sheets"'));
    assert.ok(html.includes("<svg"));

    const res = await conductor.dispatch("moodboard.importClientFeedback", {
      payload: JSON.stringify({
        format: "amalgative-client-feedback",
        version: 2,
        reviewer: "Client Lead",
        items: [],
        optionVote: { choice: "B", labelA: "Timber", labelB: "Perforated Metal" },
      }),
    });
    assert.equal(res.ok, true);
    assert.equal(usePresentationDeckStore.getState().compareVotes["Client Lead"], "B");
  });

  it("splits multi-face .ttc paths, counts faces, and evaluates large-board culling bounds", () => {
    assert.deepEqual(splitFontFacePath("/usr/share/fonts/Noto.ttc#2"), {
      path: "/usr/share/fonts/Noto.ttc",
      faceIndex: 2,
    });
    assert.deepEqual(splitFontFacePath("/usr/share/fonts/Arial.ttf"), {
      path: "/usr/share/fonts/Arial.ttf",
      faceIndex: 0,
    });

    const ttc = new Uint8Array(16);
    ttc[0] = 0x74; ttc[1] = 0x74; ttc[2] = 0x63; ttc[3] = 0x66; // "ttcf"
    ttc[8] = 0; ttc[9] = 0; ttc[10] = 0; ttc[11] = 4; // numFonts = 4
    assert.equal(ttcFaceCount(ttc), 4);
    assert.equal(ttcFaceCount(new Uint8Array(4)), 0);

    assert.equal(MOODBOARD_CULL_THRESHOLD, 40);
    const vp = { left: 0, top: 0, width: 1000, height: 800 };
    assert.equal(isRectInViewport({ x: 100, y: 100, w: 200, h: 200 }, vp, 0), true);
    assert.equal(isRectInViewport({ x: 1300, y: 100, w: 200, h: 200 }, vp, 400), true);
    assert.equal(isRectInViewport({ x: 2000, y: 100, w: 200, h: 200 }, vp, 400), false);
  });
});
