import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { DOMParser } from "@xmldom/xmldom";
import { conductor } from "./conductor/actions";
import { demoSheet } from "./model/factory";
import { AEC_WORKBOOK_PRESETS } from "./model/aecWorkbookPresets";
import { siblingPath } from "./model/siblingRepo";
import { importProjectXlsx } from "./io/import/xlsx";
import { useSheetStore } from "./store/sheetStore";

const store = () => useSheetStore.getState();

const call = async (name: string, params: Record<string, unknown> = {}) => {
  const r = await conductor.dispatch(name, params);
  assert.ok(r.ok, `${name} failed: ${!r.ok && r.error}`);
  return r.result as Record<string, unknown> & { error?: string };
};

const REDLINE_SYNC_PATH = siblingPath("Redline/src/engine/measure/sequence5dSync.ts");
const REDLINE_CLIENT_PATH = siblingPath("Redline/src/ipc/sequenceClient.ts");
const REDLINE_CARBON_PATH = siblingPath("Redline/src/engine/measure/embodiedCarbon6d.ts");

const xmlParser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;

describe("Closed-loop Redline sequence5dSync & 6D embodied carbon drift", () => {
  beforeEach(() => {
    store().setSheet(demoSheet());
  });

  it("stamps Awarded Bidder and Awarded Amount onto a Bid-Leveling sheet in one undo step", async () => {
    const bidPreset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-redline-bid-leveling")!;
    const builtBid = bidPreset.build({ start: "2026-12-31" });
    store().openProject(builtBid.sheets, builtBid.sheets[0]!.id);
    const alphaCol = store().sheet.columns.find((c) => c.name === "Alpha Builders")!;
    assert.ok(alphaCol);

    const res = await call("bid.stampAwardsToSheet", {
      divisionAwards: { "Div 08": String(alphaCol.id) },
    });
    assert.equal(res.error, undefined);
    assert.equal(res.stampedRows, 5);
    assert.ok(Number(res.combinedAwardTotal) > 0);
    assert.ok(typeof res.apparentLowBidder === "string" && res.apparentLowBidder.length > 0);

    const bidderCol = store().sheet.columns.find((c) => c.name === "Awarded Bidder");
    const amtCol = store().sheet.columns.find((c) => c.name === "Awarded Amount");
    assert.ok(bidderCol && amtCol);

    const div08Row = store().sheet.rows.find((r) => String(r.cells[store().sheet.columns[0]!.id] ?? "").startsWith("08"));
    assert.ok(div08Row);
    assert.equal(div08Row.cells[bidderCol.id], "Alpha Builders");
    assert.equal(div08Row.cells[amtCol.id], 198000);

    const splitSummary = (store().sheet.summaryFields ?? []).find((f) => f.name === "Selected Split Award");
    assert.ok(splitSummary);
    assert.equal(splitSummary.value, res.combinedAwardTotal);
  });

  it("round-trips live Redline sequence5dSync SOV, Bid-Leveling, Rate Book & 6D Carbon contracts", async (t) => {
    if (!existsSync(REDLINE_SYNC_PATH) || !existsSync(REDLINE_CLIENT_PATH) || !existsSync(REDLINE_CARBON_PATH)) {
      t.skip(`Sibling Redline checkout not present at ${REDLINE_SYNC_PATH}`);
      return;
    }

    const [syncMod, clientMod, carbonMod] = await Promise.all([
      import(pathToFileURL(REDLINE_SYNC_PATH).href),
      import(pathToFileURL(REDLINE_CLIENT_PATH).href),
      import(pathToFileURL(REDLINE_CARBON_PATH).href),
    ]);

    const markups = [
      { id: "mk_conc_1", type: "area", page: 0, subject: "03 30 00 Concrete Slab", custom: { csiDivision: "03" } },
      { id: "mk_steel_2", type: "polylength", page: 1, subject: "05 12 00 Structural Steel", custom: { csiDivision: "05" } },
    ];

    // 1. SOV upsert -> Sequence edit -> readSnapshot -> extractPayAppRollForwardFromSequenceSnapshot
    const sovPayload = syncMod.buildSequenceSovUpsertPayload(
      {
        projectTitle: "Canal Commons 5D",
        generatedAt: "2026-12-31",
        regionalFactor: 1.0,
        retainagePct: 10,
        rows: [
          {
            itemNo: "01",
            csiCode: "03 30 00",
            description: "Concrete Foundations",
            scheduledValue: 200000,
            laborCost: 70000,
            materialCost: 90000,
            equipmentCost: 20000,
            subCost: 20000,
            percentComplete: 25,
            workCompleted: 50000,
            storedMaterials: 10000,
            balanceToFinish: 140000,
            retainage: 6000,
          },
          {
            itemNo: "02",
            csiCode: "05 12 00",
            description: "Structural Steel",
            scheduledValue: 150000,
            laborCost: 45000,
            materialCost: 75000,
            equipmentCost: 15000,
            subCost: 15000,
            percentComplete: 0,
            workCompleted: 0,
            storedMaterials: 0,
            balanceToFinish: 150000,
            retainage: 0,
          },
        ],
        totalScheduledValue: 350000,
        totalLabor: 115000,
        totalMaterial: 165000,
        totalEquipment: 35000,
        totalSub: 35000,
        totalWorkCompleted: 50000,
        totalStoredMaterials: 10000,
        totalBalanceToFinish: 290000,
        totalRetainage: 6000,
      },
      markups,
      {
        sheetId: "sov-5d",
        docName: "Permit-Set.pdf",
        alternates: [{ name: "Alt 1 Solar", kind: "add", grandTotal: 25000 }],
      },
    );

    const up1 = await call("sheet.upsertGrid", sovPayload);
    assert.equal(up1.error, undefined);
    assert.equal(up1.created, 2);

    // Idempotent second upsert updates without duplicating rows.
    const up2 = await call("sheet.upsertGrid", sovPayload);
    assert.equal(up2.created, 0);
    assert.equal(up2.updated, 2);

    // Switch to the upserted SOV tab, update row 1 progress, and pull back via Redline's extractor.
    const sovSheet = store().sheets.find((s) => s.name === "sov-5d")!;
    assert.ok(sovSheet);
    store().switchSheet(sovSheet.id);
    const netAlt = (store().sheet.summaryFields ?? []).find((f) => f.name === "netAdjustedBidTotal");
    assert.equal(netAlt?.value, 375000);

    const pctCol = store().sheet.columns.find((c) => c.name === "% Complete")!;
    const workCol = store().sheet.columns.find((c) => c.name === "Work Completed")!;
    const storedCol = store().sheet.columns.find((c) => c.name === "Stored Materials")!;
    const row0 = store().sheet.rows[0]!;
    store().setCells([
      { rowId: row0.id, columnId: pctCol.id, value: 60 },
      { rowId: row0.id, columnId: workCol.id, value: 120000 },
      { rowId: row0.id, columnId: storedCol.id, value: 15000 },
    ]);

    const sovSnapRaw = await call("sheet.readSnapshot", { sheetId: sovSheet.name });
    const sovSnap = clientMod.normalizeSequenceSnapshot(sovSnapRaw, "room-1", sovSheet.name);
    const roll = syncMod.extractPayAppRollForwardFromSequenceSnapshot(sovSnap, markups, {
      rollForwardPeriod: true,
    });
    assert.equal(roll.rolledForward, true);
    assert.equal(roll.progressByKey["csi:03"]?.percentComplete, 60);
    assert.equal(roll.progressByKey["csi:03"]?.previousCompleted, 120000);
    assert.equal(roll.progressByKey["csi:03"]?.storedMaterials, 15000);
    assert.equal(roll.markupUpdates.length, 2);

    // 2. Bid-Leveling upsert -> bid.stampAwardsToSheet -> readSnapshot -> extractAwardedSubQuotesFromSequenceSnapshot
    const bidPayload = syncMod.buildSequenceBidLevelingUpsertPayload(
      {
        projectTitle: "Canal Commons Bid Day",
        baselineTotal: 350000,
        apparentLowBidder: "Alpha Builders",
        outlierThresholdPct: 15,
        bidders: [
          { bidderId: "b1", bidderName: "Alpha Builders" },
          { bidderId: "b2", bidderName: "Bravo Steel" },
        ],
        rows: [
          {
            csiCode: "03 30 00",
            description: "Concrete Foundations",
            baselineAmount: 200000,
            cells: [
              { bidderId: "b1", pluggedAmount: 192000, status: "quoted" },
              { bidderId: "b2", pluggedAmount: 215000, status: "quoted" },
            ],
          },
          {
            csiCode: "05 12 00",
            description: "Structural Steel",
            baselineAmount: 150000,
            cells: [
              { bidderId: "b1", pluggedAmount: 158000, status: "quoted" },
              { bidderId: "b2", pluggedAmount: 142000, status: "quoted" },
            ],
          },
        ],
      },
      { sheetId: "bid-leveling", docName: "Permit-Set.pdf" },
    );
    const bidUp = await call("sheet.upsertGrid", bidPayload);
    assert.equal(bidUp.error, undefined);
    const bidSheet = store().sheets.find((s) => s.name === "bid-leveling")!;
    assert.ok(bidSheet);
    store().switchSheet(bidSheet.id);

    const stamped = await call("bid.stampAwardsToSheet", {});
    assert.equal(stamped.error, undefined);
    assert.equal(stamped.stampedRows, 2);

    const bidSnapRaw = await call("sheet.readSnapshot", { sheetId: bidSheet.name });
    const bidSnap = clientMod.normalizeSequenceSnapshot(bidSnapRaw, "room-1", bidSheet.name);
    const pulledAwards = syncMod.extractAwardedSubQuotesFromSequenceSnapshot(bidSnap, markups);
    assert.equal(pulledAwards.awards.length, 2);
    assert.equal(pulledAwards.awards[0]?.awardedBidder, "Alpha Builders");
    assert.equal(pulledAwards.awards[0]?.awardedAmount, 192000);
    assert.equal(pulledAwards.awards[1]?.awardedBidder, "Bravo Steel");
    assert.equal(pulledAwards.awards[1]?.awardedAmount, 142000);
    assert.equal(pulledAwards.totalAwarded, 334000);
    assert.equal(pulledAwards.markupUpdates.length, 2);
    assert.equal(pulledAwards.markupUpdates[0]?.after.custom?.awardedBidder, "Alpha Builders");

    // 3. Sequence CSI Unit-Rate Book -> readSnapshot -> extractUnitRatePackFromSequenceSnapshot
    const ratePreset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-csi-rate-book")!;
    const builtRates = ratePreset.build({ start: "2026-12-31" });
    store().openProject(builtRates.sheets, builtRates.sheets[0]!.id);
    const rateBookSheet = store().sheets.find((s) => /rate\s*book/i.test(s.name))!;
    assert.ok(rateBookSheet);
    const rbSnapRaw = await call("sheet.readSnapshot", { sheetId: rateBookSheet.name });
    const rbSnap = clientMod.normalizeSequenceSnapshot(rbSnapRaw, "room-1", rateBookSheet.name);
    const unitPack = syncMod.extractUnitRatePackFromSequenceSnapshot(rbSnap);
    assert.equal(unitPack.format, "amalgative-unit-rates");
    assert.ok(unitPack.rates.length >= 3);
    assert.ok(unitPack.rates.every((r: { unitCost: number }) => Number.isFinite(r.unitCost) && r.unitCost > 0));

    // 4. Redline 6D Embodied Carbon upsert + 2-tab XLSX import with Row-1 title banner
    const carbonReport = {
      projectTitle: "Canal Commons 6D",
      generatedAt: "2026-12-31",
      lowCarbonAlternate: false,
      elements: [
        {
          uniformatCode: "A10",
          elementName: "Foundations",
          csiDivisions: "03",
          totalCost: 200000,
          kgCo2e: 64000,
          tCo2e: 64,
          lowCarbonKgCo2e: 42880,
          lowCarbonTCo2e: 42.88,
          savingsPct: 33,
        },
        {
          uniformatCode: "B10",
          elementName: "Superstructure",
          csiDivisions: "05",
          totalCost: 150000,
          kgCo2e: 48000,
          tCo2e: 48,
          lowCarbonKgCo2e: 29760,
          lowCarbonTCo2e: 29.76,
          savingsPct: 38,
        },
      ],
      components: [
        {
          assemblyId: "A10-SLAB",
          assemblyName: "Concrete Slab",
          componentId: "CONC-4000",
          componentName: "4000 PSI Concrete",
          uniformatCode: "A10",
          unit: "CY",
          quantity: 200,
          totalCost: 200000,
          gwpPerUnit: 320,
          kgCo2e: 64000,
          lowCarbonKgCo2e: 42880,
        },
      ],
      totalCost: 350000,
      totalKgCo2e: 112000,
      totalTCo2e: 112,
      lowCarbonTotalTCo2e: 72.64,
      savedKgCo2e: 39360,
      savedPct: 35.1,
      intensityKgPer1k: 320,
    };

    const energyPayload = carbonMod.buildSequenceEnergyAuditUpsertPayload(carbonReport, "energy-audit-6d");
    const energyUp = await call("sheet.upsertGrid", energyPayload);
    assert.equal(energyUp.error, undefined);
    assert.equal(energyUp.created, 2);

    const carbonXlsx = carbonMod.buildEmbodiedCarbon6dXlsx(carbonReport);
    const imported = await importProjectXlsx(carbonXlsx, { parser: xmlParser, scheduleEnabled: "auto" });
    assert.equal(imported.sheets.length, 2);
    const tab1 = imported.sheets[0]!;
    assert.equal(tab1.columns.length, 7);
    assert.equal(tab1.columns[0]?.name, "UNIFORMAT II");
    assert.equal(tab1.columns[3]?.name, "5D Cost ($)");
    assert.ok((tab1.summaryFields ?? []).some((f) => f.name === "Report Title" && String(f.value).includes("Canal Commons 6D")));
    const totalRow = tab1.rows[tab1.rows.length - 1]!;
    const costCol = tab1.columns[3]!;
    assert.match(String(totalRow.cells[costCol.id] ?? ""), /^=SUM\(/i);

    const tab2 = imported.sheets[1]!;
    const kgCol = tab2.columns[6]!;
    assert.match(String(tab2.rows[0]?.cells[kgCol.id] ?? ""), /^=.*\[Qty\]@row\s*\*/i);
  });
});
