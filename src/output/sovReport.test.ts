import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sovApplicationTable, sovToPdfPages } from "./sovReport";
import { createSovSheet, evaluateSovSheet, findSovColumns } from "../engine/scheduleOfValues";
import { ensureFamilyLoaded, faceLibrary, SHIPPED_FAMILY } from "./faceStore";
import { pagesToPdf } from "./pdf";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { conductor } from "../conductor/actions";
import { newId } from "../model/ids";

describe("sovReport PDF & table output", () => {
  it("builds sovApplicationTable and renders valid vector PDF bytes", async () => {
    const sov = createSovSheet({
      name: "Tower Structural SOV",
      direction: "outgoing",
      counterparty: "Metro Owner",
      contractRef: "CTR-101",
      defaultRetentionPercent: 10,
    });
    const cols = findSovColumns(sov);
    sov.rows.push({
      id: newId("row"),
      parentId: null,
      order: "a0",
      cells: {
        [cols.item!.id]: "03.30",
        [cols.description!.id]: "Elevated slab concrete",
        [cols.costCode!.id]: "03.300",
        [cols.scheduledValue!.id]: 120000,
        [cols.previousApplications!.id]: 40000,
        [cols.thisPeriod!.id]: 30000,
        [cols.materialsStored!.id]: 5000,
      },
    });

    const ev = evaluateSovSheet(sov, [sov], [], "USD", [], "2026-05-10");
    assert.equal(ev.lines.length, 1);

    const table = sovApplicationTable(ev, { layout: "us-continuation" });
    assert.ok(table.title.includes("Tower Structural SOV"));
    assert.equal(table.rows.length, 2); // 1 line + TOTAL row

    const { pages } = sovToPdfPages(ev, { layout: "uk-valuation", family: SHIPPED_FAMILY });
    assert.ok(pages.length >= 1);

    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const pdfBytes = pagesToPdf(pages, { library: faceLibrary() });
    const header = Buffer.from(pdfBytes.slice(0, 5)).toString("ascii");
    assert.equal(header, "%PDF-");
  });

  it("conductor sov.export supports format=pdf", async () => {
    const prev = useSheetStore.getState().sheet;
    const prevSheets = [...useSheetStore.getState().sheets];
    try {
      const base = demoSheet();
      useSheetStore.getState().openProject([base], base.id, {}, null);

      const added = await conductor.dispatch("project.addSovSheet", {
        name: "Owner Claim Test",
        direction: "outgoing",
        counterparty: "Owner LLC",
        defaultRetentionPercent: 10,
      });
      assert.equal(added.ok, true);
      const sovId = (added.result as { id: string }).id;

      const store = useSheetStore.getState();
      const cols = findSovColumns(store.sheet);
      const rId = store.addRow();
      store.setCell(rId, cols.item!.id, "1.1");
      store.setCell(rId, cols.description!.id, "Earthwork");
      store.setCell(rId, cols.scheduledValue!.id, 85000);
      store.setCell(rId, cols.thisPeriod!.id, 25000);

      const pdfRes = await conductor.dispatch("sov.export", {
        sheetId: sovId,
        layout: "us-continuation",
        format: "pdf",
      });
      assert.equal(pdfRes.ok, true);
      const res = pdfRes.result as { artifact: string; base64: string; filename: string };
      assert.equal(res.artifact, "pdf");
      assert.ok(res.filename.endsWith(".pdf"));
      const raw = Buffer.from(res.base64, "base64");
      assert.equal(raw.subarray(0, 5).toString("ascii"), "%PDF-");
    } finally {
      useSheetStore.getState().openProject(prevSheets.length ? prevSheets : [prev], prev.id, {}, null);
    }
  });
});
