/**
 * Six AEC non-schedule starter workbook presets (`scheduleEnabled: false`):
 *   1. BIM Element Parameter Schedule (`DATALINK` / `SEQBIM`)
 *   2. BIM Model QA Punchlist (`MODELQA`)
 *   3. UNIFORMAT II Cost & Carbon Workbook (`ENERGYAUDIT`)
 *   4. Subcontractor Bid Leveling Matrix
 *   5. 5D AIA G702/G703 Pay Application
 *   6. 5D Takeoff & CSI Unit-Rate Book
 *
 * Pure `model/` module (imports ONLY sibling `model/*` files).
 */

import { appendRow, createColumn, createPlainSheet } from "./factory";
import { newId } from "./ids";
import { DocumentLinkSchema } from "./interop";
import { DashboardSchema, workbook5dStarterDraft } from "./dashboard";
import type { ProjectPreset } from "./projectPresets";
import type { Row } from "./row";
import { SheetSchema, type Sheet } from "./sheet";
import {
  SheetSummaryFieldSchema,
  SheetSummaryScenarioSchema,
  type SheetSummaryField,
} from "./sheetSummary";

function sf(
  name: string,
  type: SheetSummaryField["type"],
  value: SheetSummaryField["value"],
  description?: string,
): SheetSummaryField {
  return SheetSummaryFieldSchema.parse({
    id: newId("summaryField"),
    name,
    type,
    value,
    ...(description ? { description } : {}),
  });
}

function buildRows(specs: readonly Record<string, unknown>[]): Row[] {
  const rows: Row[] = [];
  for (const cells of specs) {
    rows.push(appendRow(rows, cells, null));
  }
  return rows;
}

const FIRE_RATING_REGEX =
  "^(0|20|30|45|60|90|120|180|240)\\s*(M|MIN)?$|^[1-4](\\.5)?\\s*H(R|OUR)?$";

function buildDraftDataLinkWorkbook(customName?: string): { sheets: Sheet[]; activeIndex: number } {
  const cEl = createColumn("elementId", "text", { width: 120, locked: true, options: { ownerApp: "draft" } });
  const cCat = createColumn("category", "text", { width: 95, locked: true, options: { ownerApp: "draft" } });
  const cType = createColumn("typeName", "text", { width: 180, locked: true, options: { ownerApp: "draft" } });
  const cLvl = createColumn("level", "text", { width: 100, locked: true, options: { ownerApp: "draft" } });
  const cNum = createColumn("number", "text", { width: 90 });
  const cName = createColumn("name", "text", { width: 180 });
  const cMark = createColumn("mark", "text", { width: 85 });
  const cFire = createColumn("fireRating", "text", {
    width: 100,
    validation: { pattern: FIRE_RATING_REGEX },
  });
  const cFinish = createColumn("finish", "text", { width: 110 });
  const cHw = createColumn("hardwareSet", "text", { width: 110 });
  const cComments = createColumn("comments", "text", { width: 180 });

  const base = createPlainSheet(customName?.trim() || "BIM Element Parameter Schedule", [
    cEl, cCat, cType, cLvl, cNum, cName, cMark, cFire, cFinish, cHw, cComments,
  ]);
  const rows = buildRows([
    { [cEl.id]: "el_door_101", [cCat.id]: "door", [cType.id]: "Flush HM 915x2135", [cLvl.id]: "Level 1", [cNum.id]: "101", [cName.id]: "Main Entry", [cMark.id]: "D-101", [cFire.id]: "60M", [cFinish.id]: "PT-1", [cHw.id]: "HW-01", [cComments.id]: "Panic hardware + closer" },
    { [cEl.id]: "el_door_102", [cCat.id]: "door", [cType.id]: "Wood Solid Core 915x2135", [cLvl.id]: "Level 1", [cNum.id]: "102", [cName.id]: "Conference A", [cMark.id]: "D-102", [cFire.id]: "20M", [cFinish.id]: "WD-2", [cHw.id]: "HW-04", [cComments.id]: "Acoustic drop seal" },
    { [cEl.id]: "el_room_101", [cCat.id]: "room", [cType.id]: "Occupied Space", [cLvl.id]: "Level 1", [cNum.id]: "101", [cName.id]: "Lobby", [cMark.id]: "", [cFire.id]: "", [cFinish.id]: "TZ-1", [cHw.id]: "", [cComments.id]: "Terrazzo floor finish" },
    { [cEl.id]: "el_wall_201", [cCat.id]: "wall", [cType.id]: "GWB Rated Partition 1HR", [cLvl.id]: "Level 2", [cNum.id]: "", [cName.id]: "Corridor North", [cMark.id]: "W-201", [cFire.id]: "1HR", [cFinish.id]: "PT-2", [cHw.id]: "", [cComments.id]: "Full height to deck" },
  ]);

  const documentLinks: Sheet["documentLinks"] = {};
  for (const r of rows) {
    const elId = String(r.cells[cEl.id] ?? "");
    if (!elId) continue;
    documentLinks[r.id] = [
      DocumentLinkSchema.parse({
        id: `doc_${newId("media")}`,
        title: `BIM Element ${elId}`,
        url: `amalgative-draft://open?elementId=${encodeURIComponent(elId)}`,
        recordDocumentId: `draft-el:${elId}`,
        issuedDate: null,
        revision: "DATALINK",
      }),
    ];
  }

  return {
    sheets: [
      SheetSchema.parse({
        ...base,
        rows,
        documentLinks,
        summaryFields: [
          sf("Total Elements", "number", "=COUNT(ALL([elementId]))"),
          sf("Fire-Rated Doors", "number", '=COUNTIFS(ALL([category]), "door", ALL([fireRating]), "<>")'),
        ],
      }),
    ],
    activeIndex: 0,
  };
}

function buildDraftModelQaWorkbook(customName?: string): { sheets: Sheet[]; activeIndex: number } {
  const cRule = createColumn("ruleId", "text", { width: 170, locked: true, options: { ownerApp: "draft" } });
  const cSev = createColumn("severity", "text", { width: 90, locked: true, options: { ownerApp: "draft" } });
  const cEl = createColumn("elementId", "text", { width: 120, locked: true, options: { ownerApp: "draft" } });
  const cCat = createColumn("category", "text", { width: 95, locked: true, options: { ownerApp: "draft" } });
  const cLvl = createColumn("level", "text", { width: 95, locked: true, options: { ownerApp: "draft" } });
  const cDetail = createColumn("detail", "text", { width: 220, locked: true, options: { ownerApp: "draft" } });
  const cStatus = createColumn("Status", "dropdown", {
    width: 110,
    options: {
      values: ["Open", "In Review", "Resolved"],
      colors: { Open: "#dc2626", "In Review": "#d97706", Resolved: "#16a34a" },
    },
    validation: { restrictToListValues: true },
  });
  const cAssignee = createColumn("Assigned To", "text", { width: 130 });
  const cNotes = createColumn("Resolution Notes", "text", { width: 200 });

  const base = createPlainSheet(customName?.trim() || "BIM Model QA Punchlist", [
    cRule, cSev, cEl, cCat, cLvl, cDetail, cStatus, cAssignee, cNotes,
  ]);
  const rows = buildRows([
    { [cRule.id]: "QA_FIRE_DOOR_RATING", [cSev.id]: "error", [cEl.id]: "el_door_204", [cCat.id]: "door", [cLvl.id]: "Level 2", [cDetail.id]: "Door 20m < wall 60m", [cStatus.id]: "Open", [cAssignee.id]: "Project Architect", [cNotes.id]: "Upgrade door to 45M/60M" },
    { [cRule.id]: "QA_ADA_DOOR_CLEAR", [cSev.id]: "error", [cEl.id]: "el_door_118", [cCat.id]: "door", [cLvl.id]: "Level 1", [cDetail.id]: "760 mm < 815 mm", [cStatus.id]: "In Review", [cAssignee.id]: "BIM Manager", [cNotes.id]: "Widen leaf to 915 mm" },
    { [cRule.id]: "QA_ROOM_UNNUMBERED", [cSev.id]: "warning", [cEl.id]: "el_room_309", [cCat.id]: "room", [cLvl.id]: "Level 3", [cDetail.id]: "missing-name-or-number", [cStatus.id]: "Resolved", [cAssignee.id]: "BIM Coordinator", [cNotes.id]: "Assigned Room 309 IDF" },
  ]);

  return {
    sheets: [
      SheetSchema.parse({
        ...base,
        rows,
        summaryFields: [
          sf("Open Errors", "number", '=COUNTIFS(ALL([severity]), "error", ALL([Status]), "<>Resolved")'),
          sf("Total Findings", "number", "=COUNT(ALL([ruleId]))"),
        ],
      }),
    ],
    activeIndex: 0,
  };
}

function buildUniformatEnergyWorkbook(customName?: string): { sheets: Sheet[]; activeIndex: number } {
  const rCode = createColumn("Code", "text", { width: 95 });
  const rDesc = createColumn("Assembly", "text", { width: 220 });
  const rRate = createColumn("Unit Cost USD", "currency", { width: 125 });
  const rCarb = createColumn("Carbon Factor kg/m2", "number", { width: 145 });
  const rLowC = createColumn("Low-Carbon Factor", "number", { width: 130 });
  const rateBase = createPlainSheet("Assembly Rate Book", [rCode, rDesc, rRate, rCarb, rLowC]);
  const rateRows = buildRows([
    { [rCode.id]: "B20", [rDesc.id]: "Exterior Enclosure & Glazing", [rRate.id]: 420, [rCarb.id]: 108, [rLowC.id]: 0.72 },
    { [rCode.id]: "B30", [rDesc.id]: "Roofing & Insulation", [rRate.id]: 195, [rCarb.id]: 64, [rLowC.id]: 0.78 },
    { [rCode.id]: "C10", [rDesc.id]: "Interior Partitions", [rRate.id]: 145, [rCarb.id]: 34, [rLowC.id]: 0.70 },
    { [rCode.id]: "C30", [rDesc.id]: "Interior Finishes", [rRate.id]: 165, [rCarb.id]: 42, [rLowC.id]: 0.80 },
  ]);
  const rateSheet = SheetSchema.parse({ ...rateBase, rows: rateRows });

  const cCode = createColumn("code", "text", { width: 90, locked: true, options: { ownerApp: "draft" } });
  const cDiv = createColumn("division", "text", { width: 190, locked: true, options: { ownerApp: "draft" } });
  const cQty = createColumn("quantity", "number", { width: 100, locked: true, options: { ownerApp: "draft" } });
  const cUnit = createColumn("unit", "text", { width: 70, locked: true, options: { ownerApp: "draft" } });
  const cUnitCost = createColumn("unitCostUsd", "currency", {
    width: 125,
    formula: "=XLOOKUP([code]@row, 'Assembly Rate Book'![Code], 'Assembly Rate Book'![Unit Cost USD], 0)",
  });
  const cTotalCost = createColumn("totalCostUsd", "currency", {
    width: 135,
    formula: "=ROUND([quantity]@row * [unitCostUsd]@row * [Cost Scale]#, 2)",
  });
  const cCarbon = createColumn("embodiedCarbonKg", "number", {
    width: 145,
    formula: "=ROUND([quantity]@row * XLOOKUP([code]@row, 'Assembly Rate Book'![Code], 'Assembly Rate Book'![Carbon Factor kg/m2], 0), 1)",
  });
  const cTCo2e = createColumn("tCo2e", "number", {
    width: 105,
    formula: "=ROUND([embodiedCarbonKg]@row / 1000, 2)",
  });
  const cLowTCo2e = createColumn("lowCarbonTCo2e", "number", {
    width: 130,
    formula: "=ROUND([tCo2e]@row * XLOOKUP([code]@row, 'Assembly Rate Book'![Code], 'Assembly Rate Book'![Low-Carbon Factor], 0.75), 2)",
  });
  const cActiveTCo2e = createColumn("activeCarbonTCo2e", "number", {
    width: 135,
    formula: "=IF([Low-Carbon Alternate]#, [lowCarbonTCo2e]@row, [tCo2e]@row)",
  });

  const mainBase = createPlainSheet(customName?.trim() || "UNIFORMAT II Breakdown", [
    cCode, cDiv, cQty, cUnit, cUnitCost, cTotalCost, cCarbon, cTCo2e, cLowTCo2e, cActiveTCo2e,
  ]);
  const mainRows = buildRows([
    { [cCode.id]: "B20", [cDiv.id]: "B20-Exterior-Enclosure", [cQty.id]: 840, [cUnit.id]: "m2" },
    { [cCode.id]: "B30", [cDiv.id]: "B30-Roofing", [cQty.id]: 620, [cUnit.id]: "m2" },
    { [cCode.id]: "C10", [cDiv.id]: "C10-Interiors", [cQty.id]: 1150, [cUnit.id]: "m2" },
    { [cCode.id]: "C30", [cDiv.id]: "C30-Interior-Finishes", [cQty.id]: 1800, [cUnit.id]: "m2" },
  ]);

  const carbonDashDraft = workbook5dStarterDraft(mainBase, []);
  const carbonDash = DashboardSchema.parse({
    id: newId("dashboard"),
    name: "6D Cost & Embodied Carbon",
    columns: carbonDashDraft.columns,
    widgets: carbonDashDraft.widgets.map((w) => ({ ...w, id: newId("widget") })),
  });

  const mainSheet = SheetSchema.parse({
    ...mainBase,
    rows: mainRows,
    dashboards: [carbonDash],
    summaryFields: [
      sf("Cost Scale", "number", 1.0, "Regional / value-engineering multiplier (Goal-Seek input)"),
      sf("Contingency %", "percent", 0.05),
      sf("Low-Carbon Alternate", "checkbox", false, "Switch enclosure, steel & finishes to low-GWP alternate specs"),
      sf("Total Cost USD", "currency", "=ROUND(SUM(ALL([totalCostUsd])) * (1 + [Contingency %]#), 2)"),
      sf("Total Carbon kgCO2e", "number", "=SUM(ALL([embodiedCarbonKg]))"),
      sf("Total Carbon tCO2e", "number", "=ROUND(SUM(ALL([activeCarbonTCo2e])), 2)"),
      sf("Baseline Carbon tCO2e", "number", "=ROUND(SUM(ALL([tCo2e])), 2)"),
      sf("Low-Carbon Alt tCO2e", "number", "=ROUND(SUM(ALL([lowCarbonTCo2e])), 2)"),
      sf("Carbon Intensity kg/$1k", "number", "=IF([Total Cost USD]# > 0, ROUND(([Total Carbon tCO2e]# * 1000) / ([Total Cost USD]# / 1000), 1), 0)"),
    ],
    summaryScenarios: [
      SheetSummaryScenarioSchema.parse({
        id: newId("summaryScenario"),
        name: "Baseline A1-A3",
        note: "Standard specification baseline",
        values: { "Cost Scale": 1.0, "Contingency %": 0.05, "Low-Carbon Alternate": false },
        createdAt: 1798675200000,
      }),
      SheetSummaryScenarioSchema.parse({
        id: newId("summaryScenario"),
        name: "Low-Carbon Alternate Specs",
        note: "Low-GWP alternate materials (+2% cost allowance)",
        values: { "Cost Scale": 1.02, "Contingency %": 0.05, "Low-Carbon Alternate": true },
        createdAt: 1798675200000,
      }),
    ],
  });

  return { sheets: [mainSheet, rateSheet], activeIndex: 0 };
}

function buildBidLevelingWorkbook(customName?: string): { sheets: Sheet[]; activeIndex: number } {
  const cCsi = createColumn("CSI Code", "text", { width: 105 });
  const cDesc = createColumn("Scope Description", "text", { width: 220 });
  const cBase = createColumn("Estimator Baseline", "currency", { width: 145 });
  const cAlpha = createColumn("Alpha Builders", "currency", { width: 135 });
  const cBravo = createColumn("Bravo Contracting", "currency", { width: 145 });
  const cSummit = createColumn("Summit Trades", "currency", { width: 135 });

  const matBase = createPlainSheet(customName?.trim() || "Bid Leveling Matrix", [
    cCsi, cDesc, cBase, cAlpha, cBravo, cSummit,
  ]);
  const matRows = buildRows([
    { [cCsi.id]: "03 30 00", [cDesc.id]: "Cast-in-Place Concrete", [cBase.id]: 240000, [cAlpha.id]: 232000, [cBravo.id]: 285000, [cSummit.id]: 246000 },
    { [cCsi.id]: "05 12 00", [cDesc.id]: "Structural Steel Framing", [cBase.id]: 310000, [cAlpha.id]: 298000, [cBravo.id]: 305000, [cSummit.id]: 0 },
    { [cCsi.id]: "08 41 13", [cDesc.id]: "Aluminum Storefront & Glazing", [cBase.id]: 165000, [cAlpha.id]: 198000, [cBravo.id]: 158000, [cSummit.id]: 162000 },
    { [cCsi.id]: "09 29 00", [cDesc.id]: "Gypsum Board & Acoustical Ceilings", [cBase.id]: 145000, [cAlpha.id]: 141000, [cBravo.id]: 139000, [cSummit.id]: 118000 },
    { [cCsi.id]: "23 05 00", [cDesc.id]: "HVAC Systems & Controls", [cBase.id]: 280000, [cAlpha.id]: 275000, [cBravo.id]: 269000, [cSummit.id]: 288000 },
  ]);

  const matSheet = SheetSchema.parse({
    ...matBase,
    rows: matRows,
    summaryFields: [
      sf("Outlier Threshold %", "percent", 0.15),
      sf("Include Alt 1", "checkbox", true, "Add/Deduct alternate: Rooftop solar pre-wire (+$32,000)"),
      sf("Baseline Total", "currency", "=SUM(ALL([Estimator Baseline])) + IF([Include Alt 1]#, 32000, 0)"),
    ],
  });

  const sBid = createColumn("Subcontractor", "text", { width: 170 });
  const sRaw = createColumn("Raw Quote", "currency", { width: 135 });
  const sRank = createColumn("Rank", "number", { width: 80, formula: "=RANK([Raw Quote]@row, ALL([Raw Quote]), 1)" });
  const sumBase = createPlainSheet("Bidder Summary", [sBid, sRaw, sRank]);
  const sumRows = buildRows([
    { [sBid.id]: "Alpha Builders", [sRaw.id]: "=SUM('Bid Leveling Matrix'![Alpha Builders])" },
    { [sBid.id]: "Bravo Contracting", [sRaw.id]: "=SUM('Bid Leveling Matrix'![Bravo Contracting])" },
    { [sBid.id]: "Summit Trades", [sRaw.id]: "=SUM('Bid Leveling Matrix'![Summit Trades])" },
  ]);

  return {
    sheets: [matSheet, SheetSchema.parse({ ...sumBase, rows: sumRows })],
    activeIndex: 0,
  };
}

function buildG702G703Workbook(customName?: string): { sheets: Sheet[]; activeIndex: number } {
  const cKey = createColumn("itemKey", "text", { width: 105, locked: true, options: { ownerApp: "redline" } });
  const cItem = createColumn("Item No.", "text", { width: 75, locked: true, options: { ownerApp: "redline" } });
  const cCsi = createColumn("CSI Code", "text", { width: 95, locked: true, options: { ownerApp: "redline" } });
  const cDesc = createColumn("Description of Work", "text", { width: 220 });
  const cVal = createColumn("Scheduled Value", "currency", { width: 135 });
  const cLab = createColumn("Labor", "currency", { width: 105 });
  const cMat = createColumn("Material", "currency", { width: 105 });
  const cEqp = createColumn("Equipment", "currency", { width: 105 });
  const cSub = createColumn("Subcontractor", "currency", { width: 115 });
  const cPrev = createColumn("Previous Application", "currency", { width: 145 });
  const cThis = createColumn("This Period", "currency", { width: 120 });
  const cWork = createColumn("Work Completed", "currency", {
    width: 135,
    formula: "=ROUND([Previous Application]@row + [This Period]@row, 2)",
  });
  const cStored = createColumn("Stored Materials", "currency", { width: 130 });
  const cPct = createColumn("% Complete", "number", {
    width: 95,
    formula: "=IF([Scheduled Value]@row > 0, ROUND(([Work Completed]@row + [Stored Materials]@row) / [Scheduled Value]@row * 100, 1), 0)",
  });
  const cBal = createColumn("Balance to Finish", "currency", {
    width: 135,
    formula: "=MAX(0, [Scheduled Value]@row - [Work Completed]@row - [Stored Materials]@row)",
  });
  const cRet = createColumn("Retainage", "currency", {
    width: 115,
    formula: "=ROUND(([Work Completed]@row + [Stored Materials]@row) * [Retainage %]#, 2)",
  });
  const cMk = createColumn("markupId", "text", { width: 115, locked: true, options: { ownerApp: "redline" } });

  const g703Base = createPlainSheet("G703 Continuation", [
    cKey, cItem, cCsi, cDesc, cVal, cLab, cMat, cEqp, cSub, cPrev, cThis, cWork, cStored, cPct, cBal, cRet, cMk,
  ]);
  const g703Rows = buildRows([
    { [cKey.id]: "033000:01", [cItem.id]: "01", [cCsi.id]: "03 30 00", [cDesc.id]: "Concrete Foundations", [cVal.id]: 185000, [cLab.id]: 65000, [cMat.id]: 82000, [cEqp.id]: 18000, [cSub.id]: 20000, [cPrev.id]: 98000, [cThis.id]: 50000, [cStored.id]: 12000, [cMk.id]: "mk_found_01" },
    { [cKey.id]: "051200:02", [cItem.id]: "02", [cCsi.id]: "05 12 00", [cDesc.id]: "Structural Steel", [cVal.id]: 240000, [cLab.id]: 72000, [cMat.id]: 118000, [cEqp.id]: 22000, [cSub.id]: 28000, [cPrev.id]: 60000, [cThis.id]: 60000, [cStored.id]: 35000, [cMk.id]: "mk_steel_02" },
    { [cKey.id]: "092900:03", [cItem.id]: "03", [cCsi.id]: "09 29 00", [cDesc.id]: "Interior Partitions & Finishes", [cVal.id]: 135000, [cLab.id]: 58000, [cMat.id]: 52000, [cEqp.id]: 5000, [cSub.id]: 20000, [cPrev.id]: 0, [cThis.id]: 27000, [cStored.id]: 0, [cMk.id]: "mk_fin_03" },
  ]);
  const g703Links: Sheet["documentLinks"] = {};
  g703Rows.forEach((r, idx) => {
    const mk = String(r.cells[cMk.id] ?? "");
    if (!mk) return;
    g703Links[r.id] = [
      DocumentLinkSchema.parse({
        id: `doc_${newId("media")}`,
        title: `Redline ${mk}`,
        url: `amalgative-redline://punch?markupId=${encodeURIComponent(mk)}&page=${idx + 1}&doc=Permit-Set.pdf`,
        recordDocumentId: `redline-mk:${mk}`,
        issuedDate: null,
        revision: "Field Walk",
      }),
    ];
  });
  const g703Sheet = SheetSchema.parse({
    ...g703Base,
    rows: g703Rows,
    documentLinks: g703Links,
    summaryFields: [
      sf("Application No", "number", 1, "Current AIA G702/G703 payment application number"),
      sf("Period To", "date", "2026-12-31", "Billing period cutoff date"),
      sf("Retainage %", "percent", 0.1, "Contract retainage percentage"),
    ],
  });

  const sLine = createColumn("Application Summary", "text", { width: 310 });
  const sAmt = createColumn("Amount", "currency", { width: 155 });
  const g702Base = createPlainSheet(customName?.trim() || "G702 Summary", [sLine, sAmt]);
  const g702Rows = buildRows([
    { [sLine.id]: "1. Original Contract Sum", [sAmt.id]: "=SUM('G703 Continuation'![Scheduled Value])" },
    { [sLine.id]: "2. Net Change by Alternates / Change Orders", [sAmt.id]: "=IF([Include Alt 1]#, 45000, 0) + IF([Include Deduct Alt 2]#, -18000, 0)" },
    { [sLine.id]: "3. Contract Sum to Date", [sAmt.id]: "=INDEX(ALL([Amount]), 1) + INDEX(ALL([Amount]), 2)" },
    { [sLine.id]: "4. Total Completed & Stored to Date", [sAmt.id]: "=SUM('G703 Continuation'![Work Completed]) + SUM('G703 Continuation'![Stored Materials])" },
    { [sLine.id]: "5. Total Retainage", [sAmt.id]: "=SUM('G703 Continuation'![Retainage])" },
    { [sLine.id]: "6. Total Earned Less Retainage", [sAmt.id]: "=INDEX(ALL([Amount]), 4) - INDEX(ALL([Amount]), 5)" },
    { [sLine.id]: "7. Less Previous Certificates for Payment", [sAmt.id]: "=ROUND(SUM('G703 Continuation'![Previous Application]) * (1 - 'G703 Continuation'![Retainage %]#), 2)" },
    { [sLine.id]: "8. Current Payment Due", [sAmt.id]: "=MAX(0, INDEX(ALL([Amount]), 6) - INDEX(ALL([Amount]), 7))" },
    { [sLine.id]: "9. Balance to Finish, Including Retainage", [sAmt.id]: "=MAX(0, INDEX(ALL([Amount]), 3) - INDEX(ALL([Amount]), 6))" },
  ]);
  const g702Sheet = SheetSchema.parse({
    ...g702Base,
    rows: g702Rows,
    summaryFields: [
      sf("Application No", "number", 1, "Current AIA G702 application number"),
      sf("Period To", "date", "2026-12-31", "Billing period cutoff date"),
      sf("Retainage %", "percent", 0.1, "Contract retainage percentage"),
      sf("Include Alt 1", "checkbox", true, "Add Alternate 1: Emergency Generator (+$45,000)"),
      sf("Include Deduct Alt 2", "checkbox", false, "Deduct Alternate 2: VE Carpet Tile (-$18,000)"),
    ],
    dashboards: [
      (() => {
        const d = workbook5dStarterDraft(g702Base, []);
        return DashboardSchema.parse({
          id: newId("dashboard"),
          name: d.name,
          columns: d.columns,
          widgets: d.widgets.map((w) => ({ ...w, id: newId("widget") })),
        });
      })(),
    ],
  });

  const pComp = createColumn("Cost Component", "text", { width: 180 });
  const pAmt = createColumn("Amount", "currency", { width: 145 });
  const pShare = createColumn("Share", "percent", {
    width: 100,
    formula: "=IF(SUM(ALL([Amount])) > 0, [Amount]@row / SUM(ALL([Amount])), 0)",
  });
  const splitBase = createPlainSheet("5D Cost Split", [pComp, pAmt, pShare]);
  const splitRows = buildRows([
    { [pComp.id]: "Labor", [pAmt.id]: "=SUM('G703 Continuation'![Labor])" },
    { [pComp.id]: "Material", [pAmt.id]: "=SUM('G703 Continuation'![Material])" },
    { [pComp.id]: "Equipment", [pAmt.id]: "=SUM('G703 Continuation'![Equipment])" },
    { [pComp.id]: "Subcontractor", [pAmt.id]: "=SUM('G703 Continuation'![Subcontractor])" },
  ]);

  return {
    sheets: [g702Sheet, g703Sheet, SheetSchema.parse({ ...splitBase, rows: splitRows })],
    activeIndex: 0,
  };
}

function buildCsiRateBookWorkbook(customName?: string): { sheets: Sheet[]; activeIndex: number } {
  // Aligned with Redline's 5D rate-pack columns: code, name, unit, unitPrice, laborCost, materialCost, equipmentCost, subCost.
  const rbCode = createColumn("code", "text", { width: 100 });
  const rbName = createColumn("name", "text", { width: 230 });
  const rbUnit = createColumn("unit", "text", { width: 65 });
  const rbUnitPrice = createColumn("unitPrice", "currency", {
    width: 110,
    formula: "=ROUND([laborCost]@row + [materialCost]@row + [equipmentCost]@row + [subCost]@row, 2)",
  });
  const rbLabor = createColumn("laborCost", "currency", { width: 105 });
  const rbMaterial = createColumn("materialCost", "currency", { width: 115 });
  const rbEquip = createColumn("equipmentCost", "currency", { width: 120 });
  const rbSub = createColumn("subCost", "currency", { width: 100 });
  const rbWaste = createColumn("wastePct", "percent", { width: 85 });

  const rbBase = createPlainSheet("CSI Unit-Rate Book", [
    rbCode, rbName, rbUnit, rbUnitPrice, rbLabor, rbMaterial, rbEquip, rbSub, rbWaste,
  ]);
  const rbRows = buildRows([
    { [rbCode.id]: "03 30 00", [rbName.id]: "Slab-on-Grade 150mm Reinforced", [rbUnit.id]: "SF", [rbLabor.id]: 5.2, [rbMaterial.id]: 6.8, [rbEquip.id]: 1.5, [rbSub.id]: 1.0, [rbWaste.id]: 0.05 },
    { [rbCode.id]: "09 29 00", [rbName.id]: "Interior Partition Type A (3-5/8 Stud)", [rbUnit.id]: "LF", [rbLabor.id]: 22.0, [rbMaterial.id]: 18.5, [rbEquip.id]: 1.5, [rbSub.id]: 6.0, [rbWaste.id]: 0.08 },
    { [rbCode.id]: "09 51 00", [rbName.id]: "Acoustical Ceiling Tile 2x2", [rbUnit.id]: "SF", [rbLabor.id]: 3.75, [rbMaterial.id]: 4.5, [rbEquip.id]: 0.25, [rbSub.id]: 0.75, [rbWaste.id]: 0.1 },
    { [rbCode.id]: "09 68 00", [rbName.id]: "Modular Carpet Tile", [rbUnit.id]: "SF", [rbLabor.id]: 2.3, [rbMaterial.id]: 4.8, [rbEquip.id]: 0.2, [rbSub.id]: 0.5, [rbWaste.id]: 0.07 },
  ]);
  const rbSheet = SheetSchema.parse({ ...rbBase, rows: rbRows });

  const tMk = createColumn("markupId", "text", { width: 110, locked: true, options: { ownerApp: "redline" } });
  const tEl = createColumn("elementId", "text", { width: 110, locked: true, options: { ownerApp: "draft" } });
  const tSp = createColumn("spaceId", "text", { width: 95, locked: true, options: { ownerApp: "draft" } });
  const tCode = createColumn("CSI Code", "text", { width: 100 });
  const tDesc = createColumn("Takeoff Item", "text", { width: 205 });
  const tAlt = createColumn("bidAlternate", "dropdown", {
    width: 110,
    options: { values: ["Base", "Alt 1", "Deduct Alt 2"] },
  });
  const tQty = createColumn("measuredQty", "number", { width: 105, locked: true, options: { ownerApp: "redline" } });
  const tBimQty = createColumn("bimQty", "number", { width: 95, locked: true, options: { ownerApp: "draft" } });
  const tDelta = createColumn("2D vs 3D Delta", "number", {
    width: 110,
    formula: "=ROUND([measuredQty]@row - [bimQty]@row, 2)",
  });
  const tOrderQty = createColumn("Order Qty", "number", {
    width: 95,
    formula: "=ROUNDUP([measuredQty]@row * (1 + XLOOKUP([CSI Code]@row, 'CSI Unit-Rate Book'![code], 'CSI Unit-Rate Book'![wastePct], 0)), 0)",
  });
  const tRate = createColumn("Unit Rate", "currency", {
    width: 105,
    formula: "=XLOOKUP([CSI Code]@row, 'CSI Unit-Rate Book'![code], 'CSI Unit-Rate Book'![unitPrice], 0)",
  });
  const tDirect = createColumn("Direct Cost", "currency", {
    width: 120,
    formula: "=ROUND([Order Qty]@row * [Unit Rate]@row, 2)",
  });
  const tBid = createColumn("Bid Price", "currency", {
    width: 125,
    formula: "=ROUND([Direct Cost]@row * (1 + [OH&P %]# + [Contingency %]#), 2)",
  });
  const tIncluded = createColumn("Included Bid", "currency", {
    width: 125,
    formula: '=IF([bidAlternate]@row = "Alt 1", IF([Include Alt 1]#, [Bid Price]@row, 0), IF([bidAlternate]@row = "Deduct Alt 2", IF([Include Deduct Alt 2]#, -[Bid Price]@row, 0), [Bid Price]@row))',
  });

  const tkBase = createPlainSheet(customName?.trim() || "5D Quantity Takeoff", [
    tMk, tEl, tSp, tCode, tDesc, tAlt, tQty, tBimQty, tDelta, tOrderQty, tRate, tDirect, tBid, tIncluded,
  ]);
  const tkRows = buildRows([
    { [tMk.id]: "mk_slab_01", [tEl.id]: "el_slab_101", [tSp.id]: "sp_l1_core", [tCode.id]: "03 30 00", [tDesc.id]: "Level 1 Slab-on-Grade", [tAlt.id]: "Base", [tQty.id]: 4200, [tBimQty.id]: 4180 },
    { [tMk.id]: "mk_part_02", [tEl.id]: "el_wall_102", [tSp.id]: "sp_l1_office", [tCode.id]: "09 29 00", [tDesc.id]: "Core & Office Partitions", [tAlt.id]: "Base", [tQty.id]: 680, [tBimQty.id]: 680 },
    { [tMk.id]: "mk_act_03", [tEl.id]: "el_ceil_103", [tSp.id]: "sp_l1_office", [tCode.id]: "09 51 00", [tDesc.id]: "Open Office Acoustic Baffles", [tAlt.id]: "Alt 1", [tQty.id]: 3900, [tBimQty.id]: 3850 },
    { [tMk.id]: "mk_cpt_04", [tEl.id]: "el_flr_104", [tSp.id]: "sp_l1_office", [tCode.id]: "09 68 00", [tDesc.id]: "Modular Carpet Tile VE Credit", [tAlt.id]: "Deduct Alt 2", [tQty.id]: 1200, [tBimQty.id]: 1200 },
  ]);

  const tkLinks: Sheet["documentLinks"] = {};
  tkRows.forEach((r, idx) => {
    const mk = String(r.cells[tMk.id] ?? "");
    const el = String(r.cells[tEl.id] ?? "");
    const sp = String(r.cells[tSp.id] ?? "");
    tkLinks[r.id] = [
      DocumentLinkSchema.parse({
        id: `doc_${newId("media")}`,
        title: `Redline ${mk}`,
        url: `amalgative-redline://punch?markupId=${encodeURIComponent(mk)}&page=${idx + 1}&doc=Takeoff-Set.pdf`,
        recordDocumentId: `redline-mk:${mk}`,
        issuedDate: null,
        revision: "2D Takeoff",
      }),
      DocumentLinkSchema.parse({
        id: `doc_${newId("media")}`,
        title: `BIM Element ${el}`,
        url: `amalgative-draft://open?elementId=${encodeURIComponent(el)}&spaceId=${encodeURIComponent(sp)}`,
        recordDocumentId: `draft-el:${el}`,
        issuedDate: null,
        revision: "3D BIM",
      }),
    ];
  });

  const tkSheet = SheetSchema.parse({
    ...tkBase,
    rows: tkRows,
    documentLinks: tkLinks,
    summaryFields: [
      sf("OH&P %", "percent", 0.15, "Overhead & profit markup (Goal-Seek input)"),
      sf("Contingency %", "percent", 0.05, "Estimating contingency"),
      sf("Include Alt 1", "checkbox", true, "Include Add Alternate 1 in Grand Total Bid"),
      sf("Include Deduct Alt 2", "checkbox", false, "Apply Deduct Alternate 2 credit to Grand Total Bid"),
      sf("Base Bid Total", "currency", '=SUMIFS(ALL([Bid Price]), ALL([bidAlternate]), "Base")'),
      sf("Alt 1 Breakout", "currency", '=SUMIFS(ALL([Bid Price]), ALL([bidAlternate]), "Alt 1")'),
      sf("Grand Total Bid", "currency", "=SUM(ALL([Included Bid]))"),
    ],
    summaryScenarios: [
      SheetSummaryScenarioSchema.parse({
        id: newId("summaryScenario"),
        name: "Base Bid (No Alternates)",
        note: "Standard 15% OH&P + 5% contingency, alternates excluded",
        createdAt: 1_767_139_200_000,
        values: {
          "OH&P %": 0.15,
          "Contingency %": 0.05,
          "Include Alt 1": false,
          "Include Deduct Alt 2": false,
        },
      }),
      SheetSummaryScenarioSchema.parse({
        id: newId("summaryScenario"),
        name: "VE Target (12% OH&P + Deduct Alt 2)",
        note: "Value-engineered markup with carpet tile deduct credit applied",
        createdAt: 1_767_139_260_000,
        values: {
          "OH&P %": 0.12,
          "Contingency %": 0.03,
          "Include Alt 1": true,
          "Include Deduct Alt 2": true,
        },
      }),
    ],
    dashboards: [
      (() => {
        const d = workbook5dStarterDraft(tkBase, []);
        return DashboardSchema.parse({
          id: newId("dashboard"),
          name: d.name,
          columns: d.columns,
          widgets: d.widgets.map((w) => ({ ...w, id: newId("widget") })),
        });
      })(),
    ],
  });

  return { sheets: [tkSheet, rbSheet], activeIndex: 0 };
}

export const AEC_WORKBOOK_PRESETS: readonly ProjectPreset[] = [
  {
    id: "preset-draft-datalink",
    name: "BIM Element Parameter Schedule",
    category: "workbook",
    tagline: "Bidirectional Draft DATALINK / SEQBIM room, door, window & wall parameter table",
    description:
      "Non-schedule BIM parameter table with locked Draft geometry columns (elementId, category, typeName, level), fire-rating validation, and Draft deep links.",
    defaultView: "grid",
    scheduleEnabled: false,
    sheetCount: 1,
    badges: ["Draft DATALINK", "Locked Schema", "Non-Schedule"],
    build: ({ name }) => buildDraftDataLinkWorkbook(name),
  },
  {
    id: "preset-draft-modelqa",
    name: "BIM Model QA Punchlist",
    category: "workbook",
    tagline: "Draft MODELQA issue register with locked audit findings & live open-error rollup",
    description:
      "Non-schedule QA punchlist preserving Sequence Status, Assignee, and Resolution Notes across Draft MODELQA batch upserts.",
    defaultView: "grid",
    scheduleEnabled: false,
    sheetCount: 1,
    badges: ["Draft MODELQA", "COUNTIFS", "Punchlist"],
    build: ({ name }) => buildDraftModelQaWorkbook(name),
  },
  {
    id: "preset-draft-energyaudit",
    name: "UNIFORMAT II Cost & Carbon Workbook",
    category: "workbook",
    tagline: "2-tab ENERGYAUDIT elemental cost & embodied carbon estimator with XLOOKUP",
    description:
      "Pairs a UNIFORMAT II elemental breakdown with an Assembly Rate Book using live cross-sheet XLOOKUP, Sheet Summary multipliers, and Goal-Seek.",
    defaultView: "grid",
    scheduleEnabled: false,
    sheetCount: 2,
    badges: ["Draft ENERGYAUDIT", "XLOOKUP", "Goal Seek"],
    build: ({ name }) => buildUniformatEnergyWorkbook(name),
  },
  {
    id: "preset-redline-bid-leveling",
    name: "Subcontractor Bid Leveling Matrix",
    category: "workbook",
    tagline: "2-tab bidder comparison with scope-gap plugs, >15% outlier alerts, and award promotion",
    description:
      "Compare N subcontractor quotes against an Estimator Baseline with RANK, Add/Deduct Alternate toggles, and 1-click promotion to SOV or Schedule.",
    defaultView: "grid",
    scheduleEnabled: false,
    sheetCount: 2,
    badges: ["Redline 5D", "Bid Leveling", "RANK"],
    build: ({ name }) => buildBidLevelingWorkbook(name),
  },
  {
    id: "preset-redline-g702-5d",
    name: "5D AIA G702/G703 Pay Application",
    category: "workbook",
    tagline: "3-tab G702 Summary, G703 Continuation & 5D Cost Split with live formulas",
    description:
      "Live multi-tab AIA G702/G703 payment workbook with Retainage % summary variable, cross-sheet SUM/INDEX rollups, and Labor/Material/Equipment/Sub split.",
    defaultView: "grid",
    scheduleEnabled: false,
    sheetCount: 3,
    badges: ["Redline 5D", "G702/G703", "3-Tab Formula"],
    build: ({ name }) => buildG702G703Workbook(name),
  },
  {
    id: "preset-csi-rate-book",
    name: "5D Takeoff & CSI Unit-Rate Book",
    category: "workbook",
    tagline: "2-tab Redline quantity takeoff joined to a CSI Unit-Rate Book via XLOOKUP",
    description:
      "Locked Redline markupId & measuredQty columns with ROUNDUP waste factors, cross-sheet XLOOKUP unit rates, and OH&P / Contingency summary variables.",
    defaultView: "grid",
    scheduleEnabled: false,
    sheetCount: 2,
    badges: ["Redline Takeoff", "XLOOKUP", "ROUNDUP"],
    build: ({ name }) => buildCsiRateBookWorkbook(name),
  },
];
