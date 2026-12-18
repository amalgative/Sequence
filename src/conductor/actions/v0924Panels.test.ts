import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../../model/factory";
import {
  applyMoodboardDragStep,
  defaultMoodboardLayout,
  type MoodboardCardLayout,
  type MoodboardShape,
} from "../../model/moodboard";
import { boardChoiceFromView, boardSettingsToSave } from "../../state/savedViewSettings";
import { loadBoardCardLayout, saveBoardCardLayout, useBoardViewStore } from "../../state/boardViewStore";
import { resourceLoadToCsv, type ResourceLoadSeries } from "../../engine/resourceLoad";
import { formatDocumentsSummaryMarkdown, formatPermissionsAuditMarkdown } from "../../model/panelSummaries";
import type { Id } from "../../model/ids";

describe("v0.9.24 Items 2–7 helpers & polish", () => {
  it("applyMoodboardDragStep locks aspect ratio for cardResize and shapeResize when preserveAspect is true", () => {
    const base = defaultMoodboardLayout();
    base.snapToGrid = false;
    const origCard: MoodboardCardLayout = {
      x: 40,
      y: 40,
      w: 300,
      h: 200,
      z: 1,
      frame: "card",
    };
    base.cards["r1"] = origCard;

    const cardLocked = applyMoodboardDragStep(
      base,
      { kind: "cardResize", rowId: "r1", origBox: origCard },
      60,
      10,
      { preserveAspect: true },
    );
    assert.equal(cardLocked.changed, true);
    assert.equal(cardLocked.layout.cards["r1"]?.w, 360);
    // Original 3:2 aspect -> width 360 scales height to 240 even though dy=10.
    assert.equal(cardLocked.layout.cards["r1"]?.h, 240);

    const cardFree = applyMoodboardDragStep(
      base,
      { kind: "cardResize", rowId: "r1", origBox: origCard },
      60,
      10,
      { preserveAspect: false },
    );
    assert.equal(cardFree.layout.cards["r1"]?.w, 360);
    assert.equal(cardFree.layout.cards["r1"]?.h, 210);

    const origShape: MoodboardShape = {
      id: "mbShape_1" as Id<"mbShape">,
      kind: "rect",
      x: 20,
      y: 20,
      w: 200,
      h: 100,
      color: "#3b82f6",
      fill: null,
      text: "",
      fontSize: 13,
    };
    base.shapes = [origShape];

    const shapeLocked = applyMoodboardDragStep(
      base,
      { kind: "shapeResize", shapeId: origShape.id, origW: 200, origH: 100 },
      100,
      5,
      { preserveAspect: true },
    );
    assert.equal(shapeLocked.changed, true);
    assert.equal(shapeLocked.layout.shapes[0]?.w, 300);
    assert.equal(shapeLocked.layout.shapes[0]?.h, 150);
  });

  it("boardSettingsToSave and boardChoiceFromView persist cardWidth & cardHeights and prune deleted rows", () => {
    const sheet = demoSheet();
    const rowId = String(sheet.rows[0]!.id);
    const saved = boardSettingsToSave(sheet, {
      lanesBy: null,
      swimlanesBy: "",
      cardWidth: 360,
      cardHeights: { [rowId]: 188, deletedRow_999: 210 },
      showCovers: false,
    });
    assert.equal(saved.cardWidth, 360);
    assert.deepEqual(saved.cardHeights, { [rowId]: 188 });
    assert.equal(saved.showCovers, false);

    const restored = boardChoiceFromView(
      sheet,
      {
        ...saved,
        cardHeights: { [rowId]: 188, vanishedRow: 190 },
      },
      {
        lanesBy: null,
        swimlanesBy: "",
        showCovers: true,
      },
    );
    assert.equal(restored.cardWidth, 360);
    assert.deepEqual(restored.cardHeights, { [rowId]: 188 });
    assert.equal(restored.showCovers, false);

    useBoardViewStore.getState().setAllCardHeights([rowId], 140);
    assert.equal(useBoardViewStore.getState().cardHeights[rowId], 140);
    useBoardViewStore.getState().resetCardSizes();
    assert.equal(useBoardViewStore.getState().cardHeights[rowId], undefined);
    // load/save guards safely even when localStorage is absent (Node test runtime)
    saveBoardCardLayout(String(sheet.id), { cardWidth: 300, cardHeights: {}, showCovers: true });
    assert.equal(loadBoardCardLayout(String(sheet.id)), null);
  });

  it("resourceLoadToCsv serializes load buckets cleanly and neutralizes spreadsheet formula prefixes", () => {
    const series: ResourceLoadSeries = {
      resourceId: "res_1",
      name: "=SUM(A1)",
      peak: 150,
      overDays: 2,
      indeterminateDays: 0,
      personDays: 7.5,
      capacity: [],
      leave: [],
      buckets: [
        {
          start: "2026-05-04",
          end: "2026-05-08",
          startDay: 0,
          endDay: 4,
          peak: 150,
          peakDate: "2026-05-05",
          capacity: 100,
          personDays: 6.25,
          overDays: ["2026-05-05", "2026-05-06"],
          over: true,
          indeterminateDays: 0,
          leaveDays: [],
          rows: [{ rowId: "r1", personDays: 4, atPeak: 100 }],
        },
      ],
    };
    const csv = resourceLoadToCsv(series, "+1@danger");
    const lines = csv.split("\n");
    assert.equal(
      lines[0],
      "Resource,BucketStart,BucketEnd,PeakPercent,CapacityPercent,PersonDays,OverAllocated,OverDays,LeaveDays,TaskCount",
    );
    assert.ok(lines[1]!.startsWith("'+1@danger,2026-05-04,2026-05-08,150,100,6.3,yes,2,0,1"));
  });

  it("formatDocumentsSummaryMarkdown and formatPermissionsAuditMarkdown render clean Markdown tables", () => {
    const docMd = formatDocumentsSummaryMarkdown({
      sheetName: "North Tower",
      asOf: "2026-05-01",
      attachmentsCount: 3,
      linkMetaById: new Map([
        [
          "doc_1",
          {
            id: "doc_1" as Id<"documentLink">,
            title: "Submittal | Steel",
            url: "https://example.invalid/steel.pdf",
            revision: "Rev B",
            issuedDate: "2026-04-20",
            requiredByDate: "2026-05-10",
            recordDocumentId: "REC-42",
          },
        ],
      ]),
      entries: [
        {
          linkId: "doc_1",
          rowLabel: "1.1 Steel Framing",
          title: "Submittal | Steel",
          recordDocumentId: "REC-42",
          url: "https://example.invalid/steel.pdf",
          daysOfCover: -2,
          status: "late",
        },
      ],
    });
    assert.ok(docMd.includes("# Documents & Submittals — North Tower"));
    assert.ok(docMd.includes("Submittal \\| Steel"));
    assert.ok(docMd.includes("| late |"));

    const permMd = formatPermissionsAuditMarkdown({
      sheetName: "North Tower",
      assignments: [
        {
          id: "perm_1" as Id<"permission">,
          principal: { kind: "user", id: "lead-coordinator" },
          role: "editorNoShare",
          scope: "sheet",
          objectId: "sh_1",
        },
      ],
      dynamicViews: [
        {
          name: "Field View",
          rows: 12,
          totalRows: 30,
          columns: 5,
          totalColumns: 10,
          editableColumns: 2,
        },
      ],
    });
    assert.ok(permMd.includes("# Permissions Audit — North Tower"));
    assert.ok(permMd.includes("| user | lead-coordinator | editorNoShare | sheet | sh_1 |"));
    assert.ok(permMd.includes("| Field View | 12/30 | 5/10 | 2 |"));
  });
});
