import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { conductor } from "../conductor/actions";
import "../conductor/actions/interopActions";
import "../conductor/actions/moodboardActions";
import "../conductor/actions/projectActions";
import { newId } from "../model/ids";
import { parseClientHandoutFeedback } from "../model/moodboard";
import { compareRevisionCodes, detectFolderRevisionUpdates } from "../model/suiteInterop";
import { useCommentsStore } from "../state/commentsStore";
import { useSheetStore } from "../store/sheetStore";
import { buildClientHandoutHtml } from "./clientHandoutHtml";
import { collectMeetingRecap, formatMeetingRecapMarkdown, meetingRecapToPdfPages } from "./meetingRecap";
import { transmittalCoverToPdfPages } from "./transmittalPage";

async function resetSampleSheet() {
  useCommentsStore.setState({ comments: [] });
  const res = await conductor.dispatch("project.newFromPreset", {
    preset: "preset-studio-interior",
    start: "2026-06-01",
    replaceUnsaved: true,
  });
  assert.equal(res.ok, true);
  const st = useSheetStore.getState();
  const r1 = st.sheet.rows[0]!.id;
  const r2 = st.sheet.rows[1]?.id ?? r1;
  const f1 = newId("mbFrame");
  const f2 = newId("mbFrame");
  st.setMoodboardLayout((prev) => ({
    ...prev,
    frames: [
      { id: f1, title: "Bronze Screen", x: 0, y: 0, w: 400, h: 300, color: "#8c6d46" },
      { id: f2, title: "Anodized Steel", x: 440, y: 0, w: 400, h: 300, color: "#64748b" },
    ],
    cards: {
      ...prev.cards,
      [r1]: { x: 40, y: 60, w: 240, h: 200, z: 1, frame: "card", approval: "revise", specKey: "01", caption: "Check perforation ratio" },
      ...(r2 !== r1
        ? { [r2]: { x: 320, y: 60, w: 240, h: 200, z: 2, frame: "card", approval: "approved", specKey: "02" } }
        : {}),
    },
    pins: [],
  }));
  const linkRes = await conductor.dispatch("interop.linkDocument", {
    rowId: String(r1),
    title: "A201_Exterior_RevA.pdf",
    url: "https://example.com/A201_Exterior_RevA.pdf",
    revision: "Rev A",
  });
  assert.equal(linkRes.ok, true);
  const linkId = String((linkRes.result as { linkId?: string; id?: string }).linkId ?? (linkRes.result as { id?: string }).id ?? "");
  return { r1, r2, linkId };
}

describe("Wave 2 — Client Presentation & Suite Integration", () => {
  it("Handout V4 renders pin-drop and Option A/B vote UI and imports v2 feedback", async () => {
    const { r1 } = await resetSampleSheet();
    const sheet = useSheetStore.getState().sheet;
    const html = buildClientHandoutHtml({
      title: "Canal Branch Library",
      generatedDate: "2026-12-18",
      moodboardSheet: sheet,
    });
    assert.match(html, /id="lb-pin-mode"/);
    assert.match(html, /id="lb-pin-layer"/);
    assert.match(html, /data-option-vote/);
    assert.match(html, /Bronze Screen/);
    assert.match(html, /Anodized Steel/);
    assert.match(html, /version: 2/);

    const payload = JSON.stringify({
      format: "amalgative-client-feedback",
      version: 2,
      project: "Canal Branch Library",
      reviewer: "Client A",
      optionVote: { choice: "A", labelA: "Bronze Screen", labelB: "Anodized Steel", note: "Warmer in afternoon sun" },
      items: [
        {
          rowId: String(r1),
          title: "Perforated Metal Screen",
          approval: "approved",
          vote: "A",
          note: "Looks great",
          pins: [{ xPct: 0.25, yPct: 0.5, label: "Align mullion seam" }],
        },
      ],
    });
    const parsed = parseClientHandoutFeedback(payload);
    assert.equal(parsed.ok, true);

    const res = await conductor.dispatch("moodboard.importClientFeedback", { payload });
    assert.equal(res.ok, true);
    const out = res.result as { updated: number; pinsAdded: number; votesRecorded: number; commented: number };
    assert.equal(out.updated, 1);
    assert.equal(out.pinsAdded, 1);
    assert.equal(out.votesRecorded, 2);
    assert.equal(useSheetStore.getState().sheet.moodboard?.pins?.length, 1);
    assert.equal(useSheetStore.getState().sheet.moodboard?.cards[String(r1)]?.approval, "approved");
  });

  it("Meeting Recap generates Markdown and valid PDF pages", async () => {
    await resetSampleSheet();
    const s = useSheetStore.getState();
    const recap = collectMeetingRecap(s.sheets, s.sheet, {
      reviewer: "Design Principal",
      date: "2026-12-18",
      deckSlides: [{ id: "moodboard", label: "Design Board", note: "Confirm exterior louver finish.", enabled: true }],
    });
    assert.ok(recap.counts.approved >= 1);
    assert.ok(recap.counts.revise >= 1);
    assert.ok(recap.actionItems.length >= 1);

    const md = formatMeetingRecapMarkdown(recap);
    assert.match(md, /## Action Items/);
    assert.match(md, /Confirm exterior louver finish\./);

    const pages = meetingRecapToPdfPages(recap);
    assert.ok(pages.length >= 1);

    const actMd = await conductor.dispatch("moodboard.exportMeetingRecap", { format: "md" });
    assert.equal(actMd.ok, true);
    assert.match(String((actMd.result as { markdown: string }).markdown), /Meeting Recap/);

    const actPdf = await conductor.dispatch("moodboard.exportMeetingRecap", { format: "pdf" });
    assert.equal(actPdf.ok, true);
    const pdfB64 = String((actPdf.result as { base64: string }).base64);
    assert.equal(Buffer.from(pdfB64, "base64").subarray(0, 5).toString("ascii"), "%PDF-");
  });

  it("Folder Revision Watch detects newer revisions and refreshes link with history comment", async () => {
    assert.ok(compareRevisionCodes("Rev A", "Rev C") < 0);
    assert.ok(compareRevisionCodes("Rev 2", "Rev 10") < 0);
    assert.ok(compareRevisionCodes("Rev 2A", "Rev 2B") < 0);
    assert.equal(compareRevisionCodes("Rev B", "rev b"), 0);

    const { r1, linkId } = await resetSampleSheet();
    const sheet = useSheetStore.getState().sheet;
    const actualLinkId = linkId || sheet.documentLinks?.[r1]?.[0]?.id || "";
    assert.ok(actualLinkId.length > 0);
    const updates = detectFolderRevisionUpdates(sheet, [
      { name: "A201_Exterior_RevC.pdf", path: "/proj/A201_Exterior_RevC.pdf" },
      { name: "A201_Exterior_RevB.pdf", path: "/proj/A201_Exterior_RevB.pdf" },
    ]);
    assert.equal(updates.length, 1);
    assert.equal(updates[0]?.latestRev, "Rev C");
    assert.equal(updates[0]?.kind, "link");

    const res = await conductor.dispatch("interop.refreshDocumentRevision", {
      rowId: String(r1),
      linkId: actualLinkId,
      newName: "A201_Exterior_RevC.pdf",
      newRevision: "Rev C",
    });
    assert.equal(res.ok, true);
    const updatedLink = useSheetStore.getState().sheet.documentLinks?.[r1]?.find((l) => l.id === actualLinkId);
    assert.equal(updatedLink?.revision, "Rev C");
    assert.equal(updatedLink?.title, "A201_Exterior_RevC.pdf");
    const comments = useCommentsStore.getState().comments;
    assert.ok(comments.some((c) => c.body.includes("Revision updated:") && c.body.includes("Rev C")));
  });

  it("Transmittal Cover Sheet renders vector QR code ops and valid PDF bytes", async () => {
    await resetSampleSheet();
    const pages = transmittalCoverToPdfPages(
      [
        {
          sheetNo: "A201",
          revision: "Rev C",
          documentName: "A201_Exterior_RevC.pdf",
          companionApp: "redline",
          sheetName: "Canal Design Board",
          rowId: "r1",
          rowTitle: "Perforated Metal Screen",
          approval: "Approved",
          status: "Approved",
          owner: "",
          scheduledDate: "2026-12-18",
        },
      ],
      {
        projectName: "Canal Branch Library",
        transmittalNo: "T-004",
        issueDate: "2026-12-18",
        to: "City Library Facilities",
        purpose: "approval",
        remarks: "For final sign-off.",
      },
    );
    assert.equal(pages.length, 1);
    const qrOps = pages[0]!.ops.filter((op) => op.from === "transmittal-qr" && op.op === "rect");
    assert.ok(qrOps.length > 50, "expected crisp vector QR module rects");

    const act = await conductor.dispatch("interop.exportTransmittalPdf", {
      transmittalNo: "T-004",
      to: "City Library Facilities",
      purpose: "approval",
    });
    assert.equal(act.ok, true);
    const pdfB64 = String((act.result as { base64: string }).base64);
    assert.equal(Buffer.from(pdfB64, "base64").subarray(0, 5).toString("ascii"), "%PDF-");
  });
});
