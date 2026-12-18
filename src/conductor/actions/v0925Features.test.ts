import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DOMParser as XmlDomParser } from "@xmldom/xmldom";
import { classifyCostVariance, formatBackupsSummaryMarkdown, formatCostSummaryMarkdown, formatReportMarkdown } from "../../model/panelSummaries";
import { detectImportFormat, inspectImportFile } from "../../io/import/importPreview";
import { conductor } from "../actions";
import { useImportWizardStore } from "../../state/importWizardStore";
import { useSheetStore } from "../../store/sheetStore";

describe("v0.9.25 Items 2–7 features", () => {
  it("classifyCostVariance & formatCostSummaryMarkdown categorize and summarize variances", () => {
    assert.equal(classifyCostVariance(0, 0), "unbudgeted");
    assert.equal(classifyCostVariance(0, 100), "over");
    assert.equal(classifyCostVariance(500, 650), "over");
    assert.equal(classifyCostVariance(500, 400), "under");
    assert.equal(classifyCostVariance(500, 500), "onBudget");

    const md = formatCostSummaryMarkdown({
      sheetName: "West Wing",
      baseCurrency: "USD",
      asOf: "2026-06-01",
      plannedTotal: 12000,
      revisedBac: 14500,
      ev: 6000,
      ac: 6500,
      cpi: 0.923,
      rows: [
        { rowLabel: "1.2 Curtain Wall | Tower", planned: 5000, actual: 6200, variance: 1200 },
      ],
    });
    assert.ok(md.includes("# Cost & Budget Summary — West Wing"));
    assert.ok(md.includes("CPI: 0.92"));
    assert.ok(md.includes("1.2 Curtain Wall \\| Tower"));
    assert.ok(md.includes("+$1,200") || md.includes("+USD 1,200"));
  });

  it("formatReportMarkdown & formatBackupsSummaryMarkdown produce valid Markdown tables", () => {
    const repMd = formatReportMarkdown(
      "Lookahead Report",
      [
        { id: "c1", name: "Task" },
        { id: "c2", name: "Status" },
      ],
      [
        { kind: "group", label: "Phase 1" },
        { kind: "row", text: { c1: "Install Switchgear", c2: "On Track" } },
      ],
    );
    assert.ok(repMd.includes("# Lookahead Report"));
    assert.ok(repMd.includes("| **Phase 1** |"));
    assert.ok(repMd.includes("| Install Switchgear | On Track |"));

    const bakMd = formatBackupsSummaryMarkdown({
      sheetName: "Hospital Core",
      where: "Local backups",
      backups: [{ when: "2026-12-17 20:00", name: "Hospital Core", rows: 142, size: 48120 }],
    });
    assert.ok(bakMd.includes("# Backup Inventory — Hospital Core"));
    assert.ok(bakMd.includes("| 2026-12-17 20:00 | Hospital Core | 142 | 48120 |"));
  });

  it("inspectImportFile previews CSV, TSV, and Schedule XML without mutating store state", async () => {
    const beforeSheetId = useSheetStore.getState().sheet.id;

    const csvBytes = new TextEncoder().encode("Task name,Start,Finish,Duration\nMobilize,2026-07-01,2026-07-03,3d\nExcavate,2026-07-06,2026-07-10,5d\n");
    assert.equal(detectImportFormat("site.csv", csvBytes), "csv");
    const csvPreview = await inspectImportFile({ filename: "site.csv", bytes: csvBytes });
    assert.equal(csvPreview.format, "csv");
    assert.equal(csvPreview.sheetCount, 1);
    assert.equal(csvPreview.rowCount, 2);
    assert.equal(csvPreview.canImport, true);
    assert.ok(csvPreview.sampleRows[0]?.includes("Mobilize"));

    const tsvBytes = new TextEncoder().encode("Task name\tDuration\nCommissioning\t4d\n");
    const tsvPreview = await inspectImportFile({ filename: "comm.tsv", bytes: tsvBytes });
    assert.equal(tsvPreview.format, "tsv");
    assert.equal(tsvPreview.rowCount, 1);

    if (typeof globalThis.DOMParser === "undefined") {
      (globalThis as unknown as { DOMParser: typeof XmlDomParser }).DOMParser = XmlDomParser;
    }
    const xmlBytes = new TextEncoder().encode(
      `<?xml version="1.0" encoding="UTF-8"?>\n<Project><Name>Bridge</Name><StartDate>2026-07-01T08:00:00</StartDate><HoursPerDay>8</HoursPerDay><Tasks><Task><UID>0</UID><Name></Name><OutlineLevel>0</OutlineLevel></Task><Task><UID>1</UID><Name>Abutments</Name><OutlineLevel>1</OutlineLevel><Duration>PT40H0M0S</Duration></Task></Tasks></Project>`,
    );
    const xmlPreview = await inspectImportFile({ filename: "bridge.xml", bytes: xmlBytes });
    assert.equal(xmlPreview.format, "xml");
    assert.equal(xmlPreview.canImport, true);
    assert.ok(xmlPreview.rowCount >= 1);

    const bad = await inspectImportFile({ filename: "notes.bin", bytes: new Uint8Array([0, 1, 2]) });
    assert.equal(bad.format, "unknown");
    assert.equal(bad.canImport, false);

    assert.equal(useSheetStore.getState().sheet.id, beforeSheetId);
  });

  it("file.openImportWizard toggles importWizardStore", async () => {
    useImportWizardStore.getState().close();
    assert.equal(useImportWizardStore.getState().isOpen, false);
    const r = await conductor.dispatch("file.openImportWizard", {});
    assert.equal(r.ok, true);
    assert.equal(useImportWizardStore.getState().isOpen, true);
    useImportWizardStore.getState().close();
    assert.equal(useImportWizardStore.getState().isOpen, false);
  });
});
