import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildSequenceSubmittalZip } from "./submittalPackageZip";
import { parseDraftSubmittalZip } from "../import/draftSubmittalZip";
import type { FinishScheduleEntry } from "./finishSchedule";

const SAMPLE_FINISH: FinishScheduleEntry = {
  specKey: "09 64 00",
  itemType: "Swatch",
  title: "White Oak Flooring",
  section: "Interior Finishes",
  specification: "Engineered quarter-sawn oak",
  colorHex: "#c8a97e",
  approval: "Approved",
  scheduleDate: "2026-12-24",
  supplier: "Desert Millwork",
  unitCost: 14.5,
  unit: "sf",
  leadTimeWeeks: 10,
  longLead: true,
  notes: "FSC certified",
};

describe("buildSequenceSubmittalZip", () => {
  it("builds an amalgative-submittal-package v1 archive that round-trips through parseDraftSubmittalZip", async () => {
    const fixedNow = Date.UTC(2026, 11, 24, 12, 0, 0);
    const transmittalPdf = new TextEncoder().encode("%PDF-1.4 transmittal");
    const sheetsPdf = new TextEncoder().encode("%PDF-1.4 sheets");

    const built = buildSequenceSubmittalZip({
      projectName: "Canal Branch Library",
      projectNumber: "26-041",
      generatedAt: "2026-12-24T12:00:00.000Z",
      now: fixedNow,
      entries: [
        {
          sheetNo: "A-101",
          revision: "B",
          documentName: "Ground Floor Plan",
          companionApp: "draft",
          sheetName: "CD Set",
          rowId: "r_1",
          rowTitle: "Ground Floor Plan",
          approval: "Approved",
          status: "Issued",
          owner: "Studio Lead",
          scheduledDate: "2026-12-20",
        },
        {
          sheetNo: "A-201",
          revision: "A",
          documentName: "South Elevation, Perf Metal",
          companionApp: "redline",
          sheetName: "CD Set",
          rowId: "r_2",
          rowTitle: "South Elevation",
          approval: "Revise",
          status: "In Review",
          owner: "Envelope",
          scheduledDate: "2026-12-22",
        },
      ],
      composedSheets: [{ number: "ID-01", name: "Lobby Finish Board", viewports: 4 }],
      finishEntries: [SAMPLE_FINISH],
      finishBoardName: "Design Board",
      transmittalPdf,
      designBoardSheetsPdf: sheetsPdf,
    });

    assert.deepEqual(built.entryNames, [
      "manifest.json",
      "sheets-index.csv",
      "submittal-log.csv",
      "finish-schedule.csv",
      "transmittal-cover.pdf",
      "design-board-sheets.pdf",
    ]);
    assert.equal(built.sheetCount, 3);
    assert.equal(built.submittalCount, 2);
    assert.equal(built.finishCount, 1);

    const parsed = await parseDraftSubmittalZip(built.bytes);
    assert.equal(parsed.manifest.format, "amalgative-submittal-package");
    assert.equal(parsed.manifest.version, 1);
    assert.equal(parsed.manifest.projectName, "Canal Branch Library");
    assert.equal(parsed.manifest.projectNumber, "26-041");
    assert.equal(parsed.manifest.counts.sheets, 3);
    assert.equal(parsed.manifest.counts.elements, 1);
    assert.equal(parsed.manifest.counts.specItems, 1);
    assert.equal(parsed.manifest.counts.takeoffGrandTotal, 14.5);

    assert.equal(parsed.sheets.length, 3);
    assert.equal(parsed.sheets[0]!.number, "A-101");
    assert.equal(parsed.sheets[1]!.name, "South Elevation, Perf Metal");
    assert.equal(parsed.sheets[2]!.number, "ID-01");
    assert.equal(parsed.sheets[2]!.viewports, 4);

    assert.equal(parsed.submittalLog.length, 2);
    assert.equal(parsed.submittalLog[0]!.revision, "B");
    assert.equal(parsed.submittalLog[0]!.date, "2026-12-20");
    assert.equal(parsed.submittalLog[1]!.status, "Revise");

    assert.deepEqual(
      [...parsed.entryNames].sort(),
      [
        "design-board-sheets.pdf",
        "finish-schedule.csv",
        "manifest.json",
        "sheets-index.csv",
        "submittal-log.csv",
        "transmittal-cover.pdf",
      ],
    );
  });

  it("produces deterministic bytes for a fixed timestamp and omits empty optional files", () => {
    const fixedNow = Date.UTC(2026, 11, 24, 15, 0, 0);
    const args = {
      projectName: "Deterministic Test",
      generatedAt: "2026-12-24T15:00:00.000Z",
      now: fixedNow,
      entries: [],
    };
    const a = buildSequenceSubmittalZip(args);
    const b = buildSequenceSubmittalZip(args);
    assert.deepEqual(a.bytes, b.bytes);
    assert.deepEqual(a.entryNames, ["manifest.json", "sheets-index.csv", "submittal-log.csv"]);
  });
});
