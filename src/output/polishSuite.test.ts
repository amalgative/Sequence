import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { conductor } from "../conductor/actions";
import "../conductor/actions/interopActions";
import "../conductor/actions/moodboardActions";
import "../conductor/actions/projectActions";
import { summarizePortfolioProjects } from "../engine/portfolio";
import { useStudioBrandStore } from "../state/studioBrandStore";
import { useSheetStore } from "../store/sheetStore";
import { encodePng } from "./image";
import { collectMeetingRecap, meetingRecapToPdfPages } from "./meetingRecap";
import { pagesToPdf } from "./pdf";
import { portfolioSummaryToPdfPages } from "./portfolioPage";
import { applyArchitecturalTitleBlock } from "./titleBlock";
import { transmittalCoverToPdfPages } from "./transmittalPage";

function makeTinyRgbPngDataUrl(): string {
  const rgb = new Uint8Array(4 * 4 * 3);
  for (let i = 0; i < 4 * 4; i++) {
    rgb[i * 3] = 46;
    rgb[i * 3 + 1] = 125;
    rgb[i * 3 + 2] = 50;
  }
  const raw = encodePng(rgb, 4, 4);
  return `data:image/png;base64,${Buffer.from(raw, "latin1").toString("base64")}`;
}

async function seedCanal() {
  const res = await conductor.dispatch("project.newFromPreset", {
    preset: "preset-studio-interior",
    start: "2026-06-01",
    replaceUnsaved: true,
  });
  assert.equal(res.ok, true);
  return useSheetStore.getState();
}

describe("Studio Polish & Suite Companion Flows (#3 & #5)", () => {
  it("embeds Studio Brand Kit PNG logo into title blocks, transmittals, and meeting recaps", () => {
    const logoDataUrl = makeTinyRgbPngDataUrl();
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
    const tbPages = applyArchitecturalTitleBlock([basePage], {
      clientName: "Sonoran Studio",
      title: "Sheet A101",
      sheetLabel: "A101",
      date: "2026-12-18",
      logoDataUrl,
    });
    assert.ok(tbPages[0]!.ops.some((op) => op.op === "image" && op.from === "titleblock"));
    const tbPdf = new TextDecoder("latin1").decode(pagesToPdf(tbPages));
    assert.match(tbPdf, /\/Subtype \/Image\b/);

    const txPages = transmittalCoverToPdfPages([], {
      projectName: "Canal Library",
      transmittalNo: "T-010",
      issueDate: "2026-12-18",
      to: "City Facilities",
      purpose: "review",
      logoDataUrl,
    });
    assert.ok(txPages[0]!.ops.some((op) => op.op === "image" && op.from === "transmittal-logo"));
    const txPdf = new TextDecoder("latin1").decode(pagesToPdf(txPages));
    assert.match(txPdf, /\/Subtype \/Image\b/);

    const mrPdf = new TextDecoder("latin1").decode(
      pagesToPdf(
        meetingRecapToPdfPages(
          {
            projectName: "Canal Library",
            clientName: "Sonoran Studio",
            subtitle: "Review",
            reviewer: "Principal",
            date: "2026-12-18",
            counts: { approved: 1, revise: 0, hold: 0, pending: 0, total: 1 },
            items: [],
            pins: [],
            slideNotes: [],
            actionItems: [],
          },
          { logoDataUrl },
        ),
      ),
    );
    assert.match(mrPdf, /\/Subtype \/Image\b/);
  });

  it("renders Studio Portfolio executive PDF via model and portfolio.exportPdf action", async () => {
    const st = await seedCanal();
    const logoDataUrl = makeTinyRgbPngDataUrl();
    useStudioBrandStore.getState().update({ firmName: "Sonoran Studio", logoDataUrl });

    const summary = summarizePortfolioProjects([{ fileName: "Canal.amsq", sheets: st.sheets }]);
    const pages = portfolioSummaryToPdfPages(summary, { firmName: "Sonoran Studio", logoDataUrl });
    const text = new TextDecoder("latin1").decode(pagesToPdf(pages));
    assert.match(text, /^%PDF-/);
    assert.match(text, /\/Subtype \/Image\b/);

    const res = await conductor.dispatch("portfolio.exportPdf", { summaryJson: JSON.stringify(summary) });
    assert.equal(res.ok, true);
    const out = res.result as { base64: string; filename: string };
    assert.equal(out.filename, "studio-portfolio.pdf");
    assert.equal(Buffer.from(out.base64, "base64").subarray(0, 5).toString("ascii"), "%PDF-");
  });

  it("refreshes row thumbnail media on Revision Watch and logs transmittals to a dedicated sheet", async () => {
    const st = await seedCanal();
    const originalSheetId = st.sheet.id;
    const r1 = st.sheet.rows[0]!.id;
    const linkRes = await conductor.dispatch("interop.linkDocument", {
      rowId: String(r1),
      title: "A201_RevA.pdf",
      url: "https://example.com/A201_RevA.pdf",
      revision: "Rev A",
    });
    assert.equal(linkRes.ok, true);
    const linkId = String(useSheetStore.getState().sheet.documentLinks?.[r1]?.[0]?.id ?? "");
    assert.ok(linkId);

    const thumbUrl = makeTinyRgbPngDataUrl();
    const refRes = await conductor.dispatch("interop.refreshDocumentRevision", {
      rowId: String(r1),
      linkId,
      newName: "A201_RevB.pdf",
      newRevision: "Rev B",
      mediaDataUrl: thumbUrl,
      mediaMime: "image/png",
    });
    assert.equal(refRes.ok, true);
    assert.equal((refRes.result as { thumbnailUpdated: boolean }).thumbnailUpdated, true);
    assert.ok((useSheetStore.getState().sheet.media ?? []).some((m) => String(m.rowId) === String(r1) && m.src === thumbUrl));

    const txRes = await conductor.dispatch("interop.exportTransmittalPdf", {
      transmittalNo: "T-099",
      to: "City Library",
      purpose: "approval",
      remarks: "Logged round-trip test",
      logToSheet: true,
    });
    assert.equal(txRes.ok, true);
    const txOut = txRes.result as { loggedSheetId?: string; loggedRowId?: string };
    assert.ok(txOut.loggedSheetId);
    assert.ok(txOut.loggedRowId);
    // Active sheet stays unchanged!
    assert.equal(useSheetStore.getState().sheet.id, originalSheetId);
    const logSheet = useSheetStore.getState().sheets.find((sh) => sh.name === "Transmittal Log");
    assert.ok(logSheet);
    assert.ok(logSheet.rows.length >= 1);
    const firstVal = Object.values(logSheet.rows[logSheet.rows.length - 1]!.cells).map(String);
    assert.ok(firstVal.includes("T-099"));
    assert.ok(firstVal.includes("City Library"));

    // Sanity check meeting recap helper with no warnings
    const recap = collectMeetingRecap(useSheetStore.getState().sheets, useSheetStore.getState().sheet);
    assert.ok(recap.counts.total >= 0);
  });
});
