import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSubmittalPackageIndex } from "../model/suiteInterop";
import { submittalPackageIndexToPdfPages } from "./submittalIndex";
import { pagesToPdf } from "./pdf";

test("submittalPackageIndexToPdfPages plots 11x17 architectural Submittal Index PDF with title block", () => {
  const entries = buildSubmittalPackageIndex([
    {
      name: "Drawings & Submittals",
      columns: [
        { id: "c1", name: "Task", type: "text" },
        { id: "c2", name: "Status", type: "dropdown" },
      ],
      rows: [
        { id: "r1", cells: { c1: "West Elevation Screen", c2: "In Review" } },
      ],
      attachments: [
        { rowId: "r1", name: "A-201_WestElevation_Rev2.amdr" },
      ],
      documentLinks: {
        r1: [{ url: "https://redline.amalgative.com/?doc=ID-104.pdf", title: "ID-104 Material Finish Set", revision: "Rev A", requiredByDate: "2026-08-15" }],
      },
      moodboard: {
        cards: { r1: { approval: "approved" } },
      },
    },
  ]);

  const pages = submittalPackageIndexToPdfPages(entries, {
    projectName: "Canal Branch Library",
    clientName: "Phoenix Civic Architecture",
    generatedDate: "2026-12-18",
    family: "sans-serif",
  });
  assert.equal(pages.length, 1);
  assert.equal(pages[0]!.widthMm, 431.8);
  assert.ok(pages[0]!.ops.some((op) => op.from === "titleblock" && op.op === "text" && op.text.includes("G-001")));
  const pdf = pagesToPdf(pages);
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
});
