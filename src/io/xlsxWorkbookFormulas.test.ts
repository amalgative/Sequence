import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { siblingPath } from "../model/siblingRepo";
import { DOMParser } from "@xmldom/xmldom";
import { createColumn, createPlainSheet, createRow } from "../model/factory";
import { newId, SheetSummaryFieldSchema, type Sheet } from "../model";
import { evaluateSheet, formulaValue } from "../engine/formula/evaluate";
import { exportProjectXlsx } from "./export/xlsx";
import { importProjectXlsx } from "./import/xlsx";
import { readZip, partText } from "./import/zipRead";

const parser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;

test("multi-tab plain workbook .xlsx export -> import round-trips live <f> formulas and non-schedule tabs", async () => {
  const cCode = createColumn("Code", "text");
  const cRate = createColumn("Rate", "currency");
  const rates: Sheet = {
    ...createPlainSheet("Rates", [cCode, cRate]),
    rows: [
      createRow({ [cCode.id]: "A1", [cRate.id]: 25 }),
      createRow({ [cCode.id]: "B2", [cRate.id]: 40 }),
    ],
  };

  const tCode = createColumn("Code", "text");
  const tQty = createColumn("Qty", "number");
  const tAmt = createColumn("Amount", "currency", {
    formula: "=[Qty]@row * XLOOKUP([Code]@row, Rates![Code], Rates![Rate], 0) * (1 + [Markup %]#)",
  });
  const markup = SheetSummaryFieldSchema.parse({
    id: newId("summaryField"),
    name: "Markup %",
    type: "percent",
    value: 0.1,
  });
  const main: Sheet = {
    ...createPlainSheet("Takeoff", [tCode, tQty, tAmt]),
    rows: [
      createRow({ [tCode.id]: "A1", [tQty.id]: 10 }),
      createRow({ [tCode.id]: "B2", [tQty.id]: 5 }),
    ],
    summaryFields: [markup],
  };

  const fMain = evaluateSheet(main, [main, rates]);
  const fRates = evaluateSheet(rates, [main, rates]);
  assert.ok(Math.abs(Number(formulaValue(fMain, main.rows[0]!.id, tAmt.id)) - 275) < 1e-9);
  assert.ok(Math.abs(Number(formulaValue(fMain, main.rows[1]!.id, tAmt.id)) - 220) < 1e-9);

  const bytes = exportProjectXlsx(
    [
      { sheet: main, result: null, formulas: fMain, projectSheets: [main, rates], now: 1_700_000_000_000 },
      { sheet: rates, result: null, formulas: fRates, projectSheets: [main, rates], now: 1_700_000_000_000 },
    ],
    1_700_000_000_000,
  );

  // Confirm raw OOXML carries real `<f>` tags, not flattened strings.
  const archive = await readZip(bytes);
  const sheet1Xml = partText(archive, "xl/worksheets/sheet1.xml") ?? "";
  assert.match(sheet1Xml, /<f>.*XLOOKUP.*<\/f>/, "exported sheet1.xml must contain <f> formula elements");

  const imported = await importProjectXlsx(bytes, { parser });
  assert.deepEqual(imported.sheetNames, ["Takeoff", "Rates"]);
  assert.equal(imported.sheets[0]!.scheduleEnabled, false, "plain estimating tab stays non-schedule");
  assert.equal(imported.sheets[1]!.scheduleEnabled, false);

  const impMain = imported.sheets[0]!;
  const impRates = imported.sheets[1]!;
  const impAmtCol = impMain.columns.find((c) => c.name === "Amount")!;
  const impQtyCol = impMain.columns.find((c) => c.name === "Qty")!;
  assert.ok(String(impMain.rows[0]!.cells[impAmtCol.id]).startsWith("="), "imported cell retains live formula");

  const eval1 = evaluateSheet(impMain, imported.sheets);
  assert.equal(formulaValue(eval1, impMain.rows[0]!.id, impAmtCol.id), 275);

  // Mutate Qty from 10 -> 20 and prove the imported formula recalculates live!
  const editedMain: Sheet = {
    ...impMain,
    rows: impMain.rows.map((r, i) => (i === 0 ? { ...r, cells: { ...r.cells, [impQtyCol.id]: 20 } } : r)),
  };
  const eval2 = evaluateSheet(editedMain, [editedMain, impRates]);
  assert.equal(formulaValue(eval2, editedMain.rows[0]!.id, impAmtCol.id), 550);
});

test("Redline 3-tab AIA G702/G703 + 5D Cost Split and 2-tab Bid Leveling .xlsx workbooks import with live formulas", async () => {
  const redlineG702Path = siblingPath("Redline/src/engine/measure/bidWorkbook5d.ts");
  const redlineBidPath = siblingPath("Redline/src/engine/measure/bidLeveling.ts");

  if (!existsSync(redlineG702Path) || !existsSync(redlineBidPath)) {
    // Sibling repo not present in this checkout; skip gracefully.
    return;
  }

  const g702Mod = (await import(pathToFileURL(redlineG702Path).href)) as {
    buildAiaG702G703Xlsx: (schedule: Record<string, unknown>, opts?: Record<string, unknown>) => Uint8Array;
  };
  const bidMod = (await import(pathToFileURL(redlineBidPath).href)) as {
    buildBidLevelingXlsx: (matrix: Record<string, unknown>) => Uint8Array;
  };

  // 1. Redline 3-tab AIA G702/G703 + 5D Cost Split
  const g702Bytes = g702Mod.buildAiaG702G703Xlsx({
    projectTitle: "Civic Center Annex",
    generatedAt: "2026-12-30",
    regionalFactor: 1.0,
    retainagePct: 10,
    rows: [
      {
        itemNo: "01",
        csiCode: "03 30 00",
        description: "Concrete",
        scheduledValue: 100000,
        laborCost: 40000,
        materialCost: 45000,
        equipmentCost: 5000,
        subCost: 10000,
        workCompleted: 60000,
        storedMaterials: 10000,
        percentComplete: 60,
        balanceToFinish: 40000,
        retainage: 6000,
      },
      {
        itemNo: "02",
        csiCode: "05 12 00",
        description: "Steel",
        scheduledValue: 200000,
        laborCost: 60000,
        materialCost: 110000,
        equipmentCost: 10000,
        subCost: 20000,
        workCompleted: 100000,
        storedMaterials: 0,
        percentComplete: 50,
        balanceToFinish: 100000,
        retainage: 10000,
      },
    ],
    totalScheduledValue: 300000,
    totalLabor: 100000,
    totalMaterial: 155000,
    totalEquipment: 15000,
    totalSub: 30000,
    totalWorkCompleted: 160000,
    totalStoredMaterials: 10000,
    totalBalanceToFinish: 140000,
    totalRetainage: 16000,
  });

  const g702Imported = await importProjectXlsx(g702Bytes, { parser });
  assert.deepEqual(g702Imported.sheetNames, ["G702 Summary", "G703 Continuation", "5D Cost Split"]);
  assert.ok(g702Imported.sheets.every((s) => s.scheduleEnabled === false));

  const g702Sheet = g702Imported.sheets[0]!;
  const g703Sheet = g702Imported.sheets[1]!;
  const splitSheet = g702Imported.sheets[2]!;

  // Evaluate G703 Continuation + cross-sheet G702 Summary & 5D Cost Split live
  const g703Eval = evaluateSheet(g703Sheet, g702Imported.sheets);
  assert.equal(g703Eval.cycles.length, 0, "G703 TOTAL row must not self-cycle");
  const schedValCol = g703Sheet.columns.find((c) => c.name === "Scheduled Value")!;
  const totalRow = g703Sheet.rows[g703Sheet.rows.length - 1]!;
  assert.equal(formulaValue(g703Eval, totalRow.id, schedValCol.id), 300000);

  // Edit Concrete Scheduled Value from 100,000 -> 150,000 and verify cross-sheet G702 Summary updates to 350,000!
  const g703Edited: Sheet = {
    ...g703Sheet,
    rows: g703Sheet.rows.map((r, i) => (i === 0 ? { ...r, cells: { ...r.cells, [schedValCol.id]: 150000 } } : r)),
  };
  const g702Eval = evaluateSheet(g702Sheet, [g702Sheet, g703Edited, splitSheet]);
  const g702ValCol = g702Sheet.columns[1]!;
  const contractSumRow = g702Sheet.rows.find((r) => String(r.cells[g702Sheet.columns[0]!.id] ?? "").includes("Original Contract Sum"))!;
  assert.equal(formulaValue(g702Eval, contractSumRow.id, g702ValCol.id), 350000);

  // 2. Redline 2-tab Bid Leveling workbook
  const bidBytes = bidMod.buildBidLevelingXlsx({
    projectTitle: "Civic Center Bid",
    baselineTotal: 300000,
    bidders: [
      {
        bidderName: "Alpha",
        rawTotal: 290000,
        scopePlugTotal: 0,
        leveledTotal: 290000,
        spreadVsBaseline: -10000,
        spreadPct: -3.33,
        scopeGapCount: 0,
        outlierCount: 0,
        isApparentLow: true,
      },
      {
        bidderName: "Bravo",
        rawTotal: 220000,
        scopePlugTotal: 100000,
        leveledTotal: 320000,
        spreadVsBaseline: 20000,
        spreadPct: 6.67,
        scopeGapCount: 1,
        outlierCount: 0,
        isApparentLow: false,
      },
    ],
    rows: [
      {
        csiCode: "03 30 00",
        description: "Concrete",
        baselineAmount: 100000,
        cells: [
          { pluggedAmount: 95000, variancePct: -5, status: "ok" },
          { pluggedAmount: 100000, variancePct: 0, status: "plugged" },
        ],
      },
      {
        csiCode: "05 12 00",
        description: "Steel",
        baselineAmount: 200000,
        cells: [
          { pluggedAmount: 195000, variancePct: -2.5, status: "ok" },
          { pluggedAmount: 220000, variancePct: 10, status: "ok" },
        ],
      },
    ],
  });

  const bidImported = await importProjectXlsx(bidBytes, { parser });
  assert.deepEqual(bidImported.sheetNames, ["Bid Leveling Matrix", "Bidder Summary"]);
  const summaryTab = bidImported.sheets[1]!;
  // Row 1 preamble ["Estimator Baseline", 300000] was promoted to a Sheet Summary variable!
  assert.ok(
    (summaryTab.summaryFields ?? []).some((f) => f.name === "Estimator Baseline" && f.value === 300000),
    "Bidder Summary preamble scalar promoted to Sheet Summary",
  );
  const sumEval = evaluateSheet(summaryTab, bidImported.sheets);
  const leveledCol = summaryTab.columns.find((c) => c.name === "Leveled Total")!;
  const spreadCol = summaryTab.columns.find((c) => c.name === "Spread vs Baseline")!;
  assert.equal(formulaValue(sumEval, summaryTab.rows[0]!.id, leveledCol.id), 290000);
  assert.equal(formulaValue(sumEval, summaryTab.rows[0]!.id, spreadCol.id), -10000);
  assert.equal(formulaValue(sumEval, summaryTab.rows[1]!.id, leveledCol.id), 320000);
  assert.equal(formulaValue(sumEval, summaryTab.rows[1]!.id, spreadCol.id), 20000);

  // 3. Redline 3-tab AIA G702/G703 with Alternates schedule (t="inlineStr" without sharedStrings.xml)
  const g702AltBytes = g702Mod.buildAiaG702G703Xlsx(
    {
      projectTitle: "Civic Center + Alts",
      generatedAt: "2026-12-30",
      regionalFactor: 1.0,
      retainagePct: 10,
      rows: [
        {
          itemNo: "01",
          csiCode: "03 30 00",
          description: "Concrete",
          scheduledValue: 100000,
          laborCost: 40000,
          materialCost: 45000,
          equipmentCost: 5000,
          subCost: 10000,
          workCompleted: 60000,
          storedMaterials: 10000,
          percentComplete: 60,
          balanceToFinish: 40000,
          retainage: 6000,
        },
      ],
      totalScheduledValue: 100000,
      totalLabor: 40000,
      totalMaterial: 45000,
      totalEquipment: 5000,
      totalSub: 10000,
      totalWorkCompleted: 60000,
      totalStoredMaterials: 10000,
      totalBalanceToFinish: 40000,
      totalRetainage: 6000,
    },
    {
      alternates: [
        { name: "Alt 1 Generator", kind: "add", total: 45000 },
        { name: "Alt 2 VE Carpet", kind: "deduct", total: 18000 },
      ],
    },
  );
  const g702AltArchive = await readZip(g702AltBytes);
  assert.equal(partText(g702AltArchive, "xl/sharedStrings.xml"), undefined, "Redline .xlsx uses inlineStr without sharedStrings.xml");
  const g702AltImported = await importProjectXlsx(g702AltBytes, { parser });
  assert.equal(g702AltImported.sheets.length, 3);
  const g702AltSummary = g702AltImported.sheets[0]!;
  const g702AltEval = evaluateSheet(g702AltSummary, g702AltImported.sheets);
  assert.equal(g702AltEval.cycles.length, 0);
  assert.ok(
    g702AltSummary.rows.some((r) => String(r.cells[g702AltSummary.columns[0]!.id] ?? "").includes("Alt 1 Generator")),
    "Alternates Schedule rows preserved on G702 Summary",
  );
});

test("multi-tab 5D Takeoff and AIA G702/G703 workbooks round-trip summaryFields, <definedNames>, and cross-sheet formulas via .xlsx", async () => {
  const { AEC_WORKBOOK_PRESETS } = await import("../model/aecWorkbookPresets");
  const { summaryFormulaValue } = await import("../engine/formula/evaluate");

  // 1. 5D Takeoff & CSI Unit-Rate Book (2 tabs + summary inputs + checkbox toggles + summary formulas)
  const takeoffPreset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-csi-rate-book")!;
  const builtTakeoff = takeoffPreset.build({ start: "2026-12-30" });
  const origTk = builtTakeoff.sheets[0]!;
  const origTkEval = evaluateSheet(origTk, builtTakeoff.sheets);
  const origGrandField = origTk.summaryFields!.find((f) => f.name === "Grand Total Bid")!;
  const origGrand = Number(summaryFormulaValue(origTkEval, origGrandField.id));
  assert.ok(origGrand > 0);

  const tkBytes = exportProjectXlsx(
    builtTakeoff.sheets.map((s) => ({
      sheet: s,
      result: null,
      formulas: evaluateSheet(s, builtTakeoff.sheets),
      projectSheets: builtTakeoff.sheets,
      now: 1_700_000_000_000,
    })),
    1_700_000_000_000,
  );
  const tkArchive = await readZip(tkBytes);
  const wbXml = partText(tkArchive, "xl/workbook.xml") ?? "";
  assert.match(wbXml, /<definedNames>.*<definedName /s, "workbook.xml must emit <definedNames> for summaryFields");

  const reimpTk = await importProjectXlsx(tkBytes, { parser });
  assert.equal(reimpTk.sheets.length, 2);
  const impTk = reimpTk.sheets[0]!;
  const impOhp = (impTk.summaryFields ?? []).find((f) => f.name === "OH&P %");
  const impAlt1 = (impTk.summaryFields ?? []).find((f) => f.name === "Include Alt 1");
  const impGrand = (impTk.summaryFields ?? []).find((f) => f.name === "Grand Total Bid");
  assert.equal(impOhp?.value, 0.15);
  assert.equal(impAlt1?.value, true);
  assert.ok(typeof impGrand?.value === "string" && impGrand.value.startsWith("="), "Grand Total Bid formula preserved");

  const reimpEval = evaluateSheet(impTk, reimpTk.sheets);
  const reimpGrand = Number(summaryFormulaValue(reimpEval, impGrand!.id));
  assert.ok(Math.abs(reimpGrand - origGrand) < 0.05, `expected ${reimpGrand} ≈ ${origGrand}`);

  // 2. 5D AIA G702/G703 Pay Application (3 tabs including 2-column G702 Summary + cross-sheet Retainage % summary ref)
  const payAppPreset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-redline-g702-5d")!;
  const builtPay = payAppPreset.build({ start: "2026-12-30" });
  const origG702 = builtPay.sheets[0]!;
  const origG702Eval = evaluateSheet(origG702, builtPay.sheets);
  const origDue = Number(formulaValue(origG702Eval, origG702.rows[7]!.id, origG702.columns[1]!.id));
  assert.ok(origDue > 0);

  const payBytes = exportProjectXlsx(
    builtPay.sheets.map((s) => ({
      sheet: s,
      result: null,
      formulas: evaluateSheet(s, builtPay.sheets),
      projectSheets: builtPay.sheets,
      now: 1_700_000_000_000,
    })),
    1_700_000_000_000,
  );
  const reimpPay = await importProjectXlsx(payBytes, { parser });
  assert.equal(reimpPay.sheets.length, 3);
  const impG702 = reimpPay.sheets[0]!;
  assert.ok((impG702.summaryFields ?? []).some((f) => f.name === "Include Alt 1" && f.value === true));
  const reimpG702Eval = evaluateSheet(impG702, reimpPay.sheets);
  const reimpDue = Number(formulaValue(reimpG702Eval, impG702.rows[7]!.id, impG702.columns[1]!.id));
  assert.ok(Math.abs(reimpDue - origDue) < 0.05, `expected G702 Current Payment Due ${reimpDue} ≈ ${origDue}`);
});

test("1-cell Row-1 title banner above multi-column Row-2 header imports cleanly with live SUM formulas", async () => {
  const { zip } = await import("./export/zip");
  const sheetXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
    `<row r="1"><c r="A1" t="inlineStr"><is><t>UNIFORMAT II 6D Cost &amp; Embodied Carbon — Clinic</t></is></c></row>` +
    `<row r="2"><c r="A2" t="inlineStr"><is><t>UNIFORMAT II</t></is></c><c r="B2" t="inlineStr"><is><t>Element</t></is></c><c r="C2" t="inlineStr"><is><t>CSI Divs</t></is></c><c r="D2" t="inlineStr"><is><t>5D Cost</t></is></c><c r="E2" t="inlineStr"><is><t>tCO2e</t></is></c></row>` +
    `<row r="3"><c r="A3" t="inlineStr"><is><t>A10</t></is></c><c r="B3" t="inlineStr"><is><t>Foundations</t></is></c><c r="C3" t="inlineStr"><is><t>03</t></is></c><c r="D3"><v>120000</v></c><c r="E3"><v>42.5</v></c></row>` +
    `<row r="4"><c r="A4" t="inlineStr"><is><t>B10</t></is></c><c r="B4" t="inlineStr"><is><t>Superstructure</t></is></c><c r="C4" t="inlineStr"><is><t>05</t></is></c><c r="D4"><v>180000</v></c><c r="E4"><v>57.5</v></c></row>` +
    `<row r="5"><c r="A5" t="inlineStr"><is><t>TOTAL</t></is></c><c r="B5" t="inlineStr"><is><t>All Elements</t></is></c><c r="C5" t="inlineStr"><is><t></t></is></c><c r="D5"><f>SUM(D3:D4)</f><v>300000</v></c><c r="E5"><f>SUM(E3:E4)</f><v>100</v></c></row>` +
    `</sheetData></worksheet>`;
  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets><sheet name="6D Summary" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const relsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `</Relationships>`;
  const enc = new TextEncoder();
  const bytes = zip(
    [
      { name: "xl/workbook.xml", data: enc.encode(workbookXml) },
      { name: "xl/_rels/workbook.xml.rels", data: enc.encode(relsXml) },
      { name: "xl/worksheets/sheet1.xml", data: enc.encode(sheetXml) },
    ],
    1_700_000_000_000,
  );

  const imported = await importProjectXlsx(bytes, { parser, scheduleEnabled: "auto" });
  const sh = imported.sheets[0]!;
  assert.equal(sh.columns.length, 5);
  assert.equal(sh.columns[0]?.name, "UNIFORMAT II");
  assert.ok((sh.summaryFields ?? []).some((f) => f.name === "Report Title" && String(f.value).includes("Clinic")));

  const ev = evaluateSheet(sh, imported.sheets);
  const costCol = sh.columns[3]!;
  const co2Col = sh.columns[4]!;
  const totalRow = sh.rows[2]!;
  assert.equal(formulaValue(ev, totalRow.id, costCol.id), 300000);
  assert.equal(formulaValue(ev, totalRow.id, co2Col.id), 100);
});
