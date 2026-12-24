import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { conductor } from "../conductor/actions";
import "../conductor/actions/moodboardActions";
import "../conductor/actions/projectActions";
import { MoodboardComposedSheetSchema } from "../model/moodboard";
import { useSheetStore } from "../store/sheetStore";
import type { PlottedPage } from "./draw";
import { pagesToPdf } from "./pdf";
import { composeArchitecturalSheets, type ComposedSheetSpec } from "./sheetComposer";
import { pagesToSvg } from "./svg";
import { applyArchitecturalTitleBlock } from "./titleBlock";

describe("Sheet Composer V4 (North Arrow, Graphic Scale, Submittal Stamp)", () => {
  beforeEach(async () => {
    await conductor.dispatch("project.newFromPreset", {
      preset: "preset-studio-interior",
      start: "2026-06-01",
      replaceUnsaved: true,
    });
  });

  it("emits pure-vector North Arrow, Graphic Scale, and Submittal Stamp ops in titleBlock", () => {
    const basePage: PlottedPage = {
      index: 1,
      total: 1,
      widthPx: 1200,
      heightPx: 800,
      widthMm: 431.8,
      heightMm: 279.4,
      bleedPx: 0,
      ops: [],
    };
    const [plain] = applyArchitecturalTitleBlock([basePage], {
      clientName: "Canal Studio",
      title: "Base Sheet",
      sheetLabel: "ID-01",
      date: "2026-12-19",
    });
    assert.equal(plain!.ops.filter((o) => o.from === "titleblock").length, 5);

    const [rich] = applyArchitecturalTitleBlock([basePage], {
      clientName: "Canal Studio",
      title: "Stamped Sheet",
      sheetLabel: "ID-01",
      date: "2026-12-19",
      showNorthArrow: true,
      showScaleBar: true,
      stampText: "FOR CLIENT REVIEW",
    });
    const tbOps = rich!.ops.filter((o) => o.from === "titleblock");
    assert.ok(tbOps.some((o) => o.op === "circle"));
    assert.ok(tbOps.some((o) => o.op === "polygon"));
    assert.ok(tbOps.some((o) => o.op === "text" && o.text === "N"));
    assert.ok(tbOps.some((o) => o.op === "text" && o.text === "SCALE: NTS"));
    assert.ok(tbOps.some((o) => o.op === "text" && o.text === "16'"));
    assert.ok(tbOps.some((o) => o.op === "text" && o.text === "FOR CLIENT REVIEW" && o.fill === "#b91c1c"));

    const [ifc] = applyArchitecturalTitleBlock([basePage], {
      clientName: "Canal Studio",
      title: "IFC Sheet",
      sheetLabel: "ID-02",
      date: "2026-12-19",
      stampText: "ISSUED FOR CONSTRUCTION",
    });
    assert.ok(ifc!.ops.some((o) => o.op === "text" && o.text === "ISSUED FOR CONSTRUCTION" && o.fill === "#157a3a"));
  });

  it("persists V4 fields through MoodboardComposedSheetSchema and renders SVG + PDF bytes", () => {
    const spec: ComposedSheetSpec = {
      id: "sheet_v4",
      number: "ID-01",
      title: "Permit Set Cover",
      pageSize: "11x17 landscape",
      sections: ["board", "notes"],
      notes: "Sheet Composer V4 verification",
      showNorthArrow: true,
      showScaleBar: true,
      stampText: "FOR CLIENT REVIEW",
    };
    const parsed = MoodboardComposedSheetSchema.parse(spec);
    assert.equal(parsed.showNorthArrow, true);
    assert.equal(parsed.showScaleBar, true);
    assert.equal(parsed.stampText, "FOR CLIENT REVIEW");

    const st = useSheetStore.getState();
    const pages = composeArchitecturalSheets(st.sheets, st.sheet, [parsed], {
      firmName: "WBA Architects",
      date: "2026-12-19",
    });
    assert.ok(pages.length >= 1);

    const svg = pagesToSvg(pages)[0] ?? "";
    assert.ok(svg.includes("SCALE: NTS"));
    assert.ok(svg.includes("FOR CLIENT REVIEW"));
    assert.ok(svg.includes("<circle"));
    assert.ok(svg.includes("<polygon"));

    const pdfBytes = pagesToPdf(pages);
    assert.ok(pdfBytes.byteLength > 200);
    const header = new TextDecoder().decode(pdfBytes.slice(0, 5));
    assert.equal(header, "%PDF-");
  });

  it("renders vector QR badge on title block for safe room URLs and refuses credentials", () => {
    const basePage: PlottedPage = {
      index: 1,
      total: 1,
      widthPx: 1200,
      heightPx: 800,
      widthMm: 431.8,
      heightMm: 279.4,
      bleedPx: 0,
      ops: [],
    };
    const [withQr] = applyArchitecturalTitleBlock([basePage], {
      clientName: "Canal Studio",
      title: "Live Review",
      sheetLabel: "ID-01",
      date: "2026-12-24",
      stampText: "FOR CLIENT REVIEW",
      qrUrl: "https://example.com/open/resource?kind=sequence_room&id=rm_42",
    });
    assert.ok(withQr!.ops.some((o) => o.op === "text" && o.text === "SCAN" && o.from === "titleblock"));

    const [unsafeQr] = applyArchitecturalTitleBlock([basePage], {
      clientName: "Canal Studio",
      title: "Unsafe Link",
      sheetLabel: "ID-02",
      qrUrl: "https://example.com/room?token=ams_secret",
    });
    assert.ok(!unsafeQr!.ops.some((o) => o.op === "text" && o.text === "SCAN"));
  });
});
