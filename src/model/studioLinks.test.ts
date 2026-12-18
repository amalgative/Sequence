import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SheetSchema, type Sheet } from "./sheet";
import { resolveRowStudioLinks } from "./studioLinks";
import type { AttachmentId, ColumnId, RowId, SheetId } from "./ids";

function makeSheet(over: Record<string, unknown> & { id: SheetId; name: string }): Sheet {
  return SheetSchema.parse({
    columns: [
      { id: "col_title" as ColumnId, name: "Name", type: "text", width: 220 },
      { id: "col_notes" as ColumnId, name: "Notes", type: "text", width: 240 },
    ],
    rows: [],
    ...over,
  });
}

describe("resolveRowStudioLinks", () => {
  it("resolves direct Design Board card on the active sheet with specKey and approval", () => {
    const row = {
      id: "row_001" as RowId,
      parentId: null,
      order: "a0",
      cells: { col_title: "Perforated Metal Screen", col_notes: "" },
    };
    const sheet = makeSheet({
      id: "sht_board" as SheetId,
      name: "Material Board",
      rows: [row],
      moodboard: {
        cards: {
          row_001: { x: 100, y: 120, w: 240, h: 220, z: 1, frame: "card", specKey: "M-04", approval: "approved" },
        },
      },
    });

    const links = resolveRowStudioLinks(row, sheet, [sheet]);
    assert.ok(links.board);
    assert.equal(links.board.sheetId, "sht_board");
    assert.equal(links.board.rowId, "row_001");
    assert.equal(links.board.specKey, "M-04");
    assert.equal(links.board.approval, "approved");
    assert.equal(links.board.label, "✓ M-04");
    assert.equal(links.submittal, null);
  });

  it("ignores hidden Design Board cards", () => {
    const row = { id: "row_001" as RowId, parentId: null, order: "a0", cells: { col_title: "Hidden Option" } };
    const sheet = makeSheet({
      id: "sht_board" as SheetId,
      name: "Material Board",
      rows: [row],
      moodboard: {
        cards: {
          row_001: { x: 0, y: 0, w: 240, h: 220, z: 1, frame: "card", hidden: true },
        },
      },
    });

    const links = resolveRowStudioLinks(row, sheet, [sheet]);
    assert.equal(links.board, null);
  });

  it("resolves promoted schedule rows back to their source Design Board sheet & card", () => {
    const boardRow = { id: "row_card" as RowId, parentId: null, order: "a0", cells: { col_title: "Bronze Louver Finish" } };
    const boardSheet = makeSheet({
      id: "sht_board" as SheetId,
      name: "Canal Finishes",
      rows: [boardRow],
      moodboard: {
        cards: {
          row_card: { x: 40, y: 60, w: 240, h: 220, z: 1, frame: "card", specKey: "F-02", approval: "revise" },
        },
      },
    });

    const schedRow = {
      id: "row_sched" as RowId,
      parentId: null,
      order: "a0",
      cells: {
        col_title: "[F-02] Bronze Louver Finish — Submittal",
        col_notes: "From Design Board (Canal Finishes) · Needs patina sample",
      },
    };
    const schedSheet = makeSheet({
      id: "sht_sched" as SheetId,
      name: "Master Schedule",
      scheduleEnabled: true,
      rows: [schedRow],
    });

    const links = resolveRowStudioLinks(schedRow, schedSheet, [schedSheet, boardSheet]);
    assert.ok(links.board);
    assert.equal(links.board.sheetId, "sht_board");
    assert.equal(links.board.sheetName, "Canal Finishes");
    assert.equal(links.board.rowId, "row_card");
    assert.equal(links.board.specKey, "F-02");
    assert.equal(links.board.label, "↻ F-02");
  });

  it("prioritizes Draft/Redline/PDF submittal badges with drawing sheet numbers and counts", () => {
    const row = { id: "row_sub" as RowId, parentId: null, order: "a0", cells: { col_title: "Issue CD Set" } };
    const sheet = makeSheet({
      id: "sht_main" as SheetId,
      name: "Schedule",
      rows: [row],
      documentLinks: {
        row_sub: [
          {
            id: "d_1",
            title: "A201 Exterior Elevations Rev B.amdr",
            url: "amalgative-draft://open?doc=A201.amdr",
          },
          {
            id: "d_2",
            title: "Curtainwall Comment Set.pdf",
            url: "https://redline.amalgative.com/?doc=cw.pdf",
          },
        ],
      },
      attachments: [
        {
          id: "att_0001" as AttachmentId,
          rowId: "row_sub",
          name: "Spec_084413.pdf",
          mime: "application/pdf",
          bytes: 4096,
          caption: "",
          addedAt: "",
          addedBy: "",
        },
      ],
    });

    const links = resolveRowStudioLinks(row, sheet, [sheet]);
    assert.ok(links.submittal);
    assert.equal(links.submittal.primaryApp, "draft");
    assert.equal(links.submittal.count, 3);
    assert.equal(links.submittal.label, "Draft A201 +2");
    assert.equal(links.submittal.firstUrl, "amalgative-draft://open?doc=A201.amdr");
  });

  it("classifies standalone PDF attachments as PDF submittals", () => {
    const row = { id: "row_pdf" as RowId, parentId: null, order: "a0", cells: { col_title: "Door Schedule Submittal" } };
    const sheet = makeSheet({
      id: "sht_main" as SheetId,
      name: "Schedule",
      rows: [row],
      attachments: [
        {
          id: "att_0002" as AttachmentId,
          rowId: "row_pdf",
          name: "Door-Schedule.pdf",
          mime: "application/pdf",
          bytes: 2048,
          caption: "",
          addedAt: "",
          addedBy: "",
        },
      ],
    });

    const links = resolveRowStudioLinks(row, sheet, [sheet]);
    assert.ok(links.submittal);
    assert.equal(links.submittal.primaryApp, "pdf");
    assert.equal(links.submittal.count, 1);
    assert.equal(links.submittal.label, "PDF (1)");
  });
});
