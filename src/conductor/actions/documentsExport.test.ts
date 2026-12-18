import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "../../store/sheetStore";
import { demoSheet } from "../../model/factory";
import { conductor } from "../actions";
import type { RowAttachment } from "../../model/attachment";

describe("documents.exportIndexCsv", () => {
  it("exports document links and attachments with search and category filtering", async () => {
    const prev = useSheetStore.getState().sheet;
    try {
      const base = prev.rows.length > 0 ? prev : demoSheet();
      const rowId = String(base.rows[0]!.id);
      const attachments: RowAttachment[] = [
        {
          id: "att_1" as RowAttachment["id"],
          rowId,
          name: "A-101_Plan.pdf",
          mime: "application/pdf",
          bytes: 2048,
          caption: "Permit set",
          addedAt: "2026-02-01T10:00:00.000Z",
          addedBy: "PM",
        },
        {
          id: "att_2" as RowAttachment["id"],
          rowId,
          name: "Site_Photo.jpg",
          mime: "image/jpeg",
          bytes: 4096,
          caption: "North elevation",
          addedAt: "2026-02-02T10:00:00.000Z",
          addedBy: "PM",
        },
      ];
      useSheetStore.setState((st) => ({
        ...st,
        sheet: {
          ...base,
          attachments,
          documentLinks: {
            [rowId]: [
              {
                id: "doc_1",
                title: "S-201 Structural Details",
                url: "https://example.com/s201",
                revision: "Rev B",
                issuedDate: null,
              },
            ],
          },
        },
      }));

      const all = await conductor.dispatch("documents.exportIndexCsv", {});
      assert.equal(all.ok, true);
      const allData = all.result as { count: number; csv: string };
      assert.equal(allData.count, 3);
      assert.ok(allData.csv.includes("A-101_Plan.pdf"));
      assert.ok(allData.csv.includes("S-201 Structural Details"));

      const pdfs = await conductor.dispatch("documents.exportIndexCsv", { category: "pdf", search: "A-101" });
      assert.equal(pdfs.ok, true);
      const pdfData = pdfs.result as { count: number; csv: string };
      assert.equal(pdfData.count, 1);
      assert.ok(pdfData.csv.includes("A-101_Plan.pdf"));
      assert.ok(!pdfData.csv.includes("Site_Photo.jpg"));
    } finally {
      useSheetStore.setState((st) => ({ ...st, sheet: prev }));
    }
  });
});
