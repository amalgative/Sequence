import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { conductor } from "../conductor/actions";
import "../conductor/actions/moodboardActions";
import "../conductor/actions/projectActions";
import { useSheetStore } from "../store/sheetStore";
import { buildClientHandoutHtml } from "./clientHandoutHtml";
import { composeArchitecturalSheets } from "./sheetComposer";
import { pagesToSvg } from "./svg";
import { applyArchitecturalTitleBlock } from "./titleBlock";

describe("Wave E Studio suite", () => {
  beforeEach(async () => {
    await conductor.dispatch("project.newFromPreset", {
      preset: "preset-studio-interior",
      start: "2026-06-01",
      replaceUnsaved: true,
    });
  });

  it("stamps revision history rows above the architectural title block and forwards board revisions from Sheet Composer", () => {
    const st = useSheetStore.getState();
    const basePage = {
      index: 1,
      total: 1,
      widthPx: 1200,
      heightPx: 800,
      widthMm: 431.8,
      heightMm: 279.4,
      bleedPx: 0,
      ops: [],
    };
    const [stamped] = applyArchitecturalTitleBlock([basePage], {
      clientName: "Studio",
      title: "Concept Plan",
      sheetLabel: "ID-01",
      date: "2026-12-19",
      revisions: [
        { rev: "R1", date: "2026-12-01", note: "Initial schematic" },
        { rev: "R2", date: "2026-12-10", note: "Material updates" },
        { rev: "R3", date: "2026-12-19", note: "Client sign-off" },
      ],
    });
    assert.ok(stamped!.ops.some((op) => op.op === "text" && op.text === "REVISIONS"));
    assert.ok(stamped!.ops.some((op) => op.op === "text" && op.text === "R3"));
    assert.ok(stamped!.ops.some((op) => op.op === "text" && op.text.includes("Client sign-off")));

    st.setMoodboardLayout((prev) => ({
      ...prev,
      revisions: [
        {
          id: "mbr_e1" as never,
          name: "60% DD Checkpoint",
          createdAt: "2026-12-19T12:00:00Z",
          note: "",
          cards: {},
          frames: [],
          swatches: [],
          pins: [],
        },
      ],
    }));

    const latest = useSheetStore.getState();
    const pages = composeArchitecturalSheets(latest.sheets, latest.sheet, [
      {
        id: "cs_e1",
        number: "ID-01",
        title: "Concept",
        pageSize: "11x17 landscape",
        sections: ["board"],
      },
    ]);
    assert.ok(pages[0]!.ops.some((op) => op.op === "text" && op.text === "REVISIONS"));
    assert.ok(pages[0]!.ops.some((op) => op.op === "text" && op.text.includes("60% DD Checkpoint")));
  });

  it("emits Finish/FF&E approval checkboxes and zoomable composed-sheet frames in Handout V5", () => {
    const st = useSheetStore.getState();
    st.setMoodboardLayout((prev) => ({
      ...prev,
      swatches: [
        {
          id: "mbs_e1" as never,
          label: "Terrazzo Floor",
          hex: "#d6d3d1",
          specKey: "T-01",
          supplier: "Canyon Stone",
          unitCost: 34,
          unit: "sf",
          leadTimeWeeks: 9,
          x: 40,
          y: 40,
        },
      ],
    }));
    const latest = useSheetStore.getState();
    const pages = composeArchitecturalSheets(latest.sheets, latest.sheet, [
      {
        id: "cs_e2",
        number: "ID-01",
        title: "Concept",
        pageSize: "11x17 landscape",
        sections: ["board"],
      },
    ]);
    const html = buildClientHandoutHtml({
      title: "Canal Review",
      generatedDate: "2026-12-19",
      moodboardSheet: latest.sheet,
      composedSheetSvgs: pagesToSvg(pages),
    });
    assert.ok(html.includes('data-finish-approve="T-01"'));
    assert.ok(html.includes('data-composed-sheet="1"'));
    assert.ok(html.includes("Finish OK"));
    assert.ok(html.includes("Click sheet to zoom"));
  });
});
