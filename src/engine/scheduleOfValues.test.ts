import { test } from "node:test";
import assert from "node:assert/strict";
import "../conductor/actions";
import { conductor } from "../conductor/conductor";
import { useSheetStore } from "../store/sheetStore";
import { useCostCodeStore } from "../state/costCodeStore";
import { createChangeControlSheet } from "./changeControl";
import { deserialize, serialize } from "../io/amsq";
import { exportSovCsv, exportSovJson, exportSovXlsx } from "../io/export/sovExport";
import {
  createSovSheet,
  evaluateProjectSov,
  evaluateSovSheet,
  findSovColumns,
  isSovSheet,
} from "./scheduleOfValues";
import { createRow, createScheduleSheet } from "../model/factory";
import type { ExchangeRate } from "../model/costSettings";

function resetAll() {
  useCostCodeStore.setState({ codes: [] });
  const sched = createScheduleSheet("Main Programme");
  sched.schedule.dataDate = "2026-04-30";
  useSheetStore.getState().openProject([sched], sched.id, {}, null);
  return sched;
}

test("createSovSheet & isSovSheet distinguish outgoing/incoming SOVs from schedule & CC sheets", () => {
  const ownerSov = createSovSheet({
    name: "Owner Contract SOV",
    direction: "outgoing",
    counterparty: "Acme Civic Authority",
    contractRef: "CON-2026-01",
    defaultRetentionPercent: 10,
  });
  const subSov = createSovSheet({
    direction: "incoming",
    counterparty: "Concrete Works Ltd",
    defaultRetentionPercent: 5,
  });
  const cc = createChangeControlSheet("Change Control");
  const sched = createScheduleSheet("Programme");

  assert.equal(isSovSheet(ownerSov), true);
  assert.equal(isSovSheet(subSov), true);
  assert.equal(subSov.sov?.direction, "incoming");
  assert.equal(subSov.name, "SOV — Concrete Works Ltd");
  assert.equal(isSovSheet(cc), false);
  assert.equal(isSovSheet(sched), false);
});

test("evaluateSovSheet computes contract sums, stored materials, stepped retention, progress variance, and Change Control diagnostics", () => {
  const sched = resetAll();
  const codes = useCostCodeStore.getState();
  const c01 = codes.add("01.100", "Substructure", null);
  const c02 = codes.add("02.200", "Superstructure", null);
  const ccCodes = useCostCodeStore.getState().codes;

  // Add two schedule tasks with Physical % complete vs Duration % complete to verify ONLY physical is used.
  const store = useSheetStore.getState();
  const nameCol = sched.columns[0]!;
  const r1 = store.addRow();
  const r2 = store.addRow();
  store.setCell(r1, nameCol.id, "Excavation & piling");
  store.setCell(r2, nameCol.id, "Concrete frame");
  const physCol = sched.columns.find((c) => c.system === "percentCompletePhysical")!;
  const durCol = sched.columns.find((c) => c.system === "percentCompleteDuration")!;
  store.setCell(r1, physCol.id, 0.5); // 50% stored in 0..1 scale
  store.setCell(r1, durCol.id, 0.9); // 90% duration — must NEVER be used for SOV physical comparison
  store.setCell(r2, durCol.id, 0.8); // duration only — no physical %
  store.setCostAllocation(r1, [{ codeId: c01.id, share: 100 }]);
  store.setCostAllocation(r2, [{ codeId: c02.id, share: 100 }]);

  // Change Control sheet: approved delta on 01.100 = 10000, pending delta on 01.100 = 25000
  const cc = createChangeControlSheet("Change Log");
  const ccCols = Object.fromEntries(cc.columns.map((c) => [c.name, c.id]));
  cc.rows.push(
    createRow({
      [ccCols["Title"]!]: "Rock excavation VO",
      [ccCols["Status"]!]: "Approved",
      [ccCols["Budget delta"]!]: 10000,
      [ccCols["Committed"]!]: 0,
      [ccCols["Actual"]!]: 0,
      [ccCols["Cost code"]!]: "01.100",
    }),
    createRow({
      [ccCols["Title"]!]: "Potential podium extension",
      [ccCols["Status"]!]: "Pending",
      [ccCols["Budget delta"]!]: 25000,
      [ccCols["Committed"]!]: 0,
      [ccCols["Actual"]!]: 0,
      [ccCols["Cost code"]!]: "01.100",
    }),
  );

  // SOV sheet
  const sov = createSovSheet({
    name: "Owner SOV",
    direction: "outgoing",
    counterparty: "Civic Trust",
    defaultRetentionPercent: 10,
    materialsRetentionPercent: 5,
  });
  const sCols = findSovColumns(sov);
  sov.rows.push(
    createRow({
      [sCols.item!.id]: "1",
      [sCols.description!.id]: "Foundations package",
      [sCols.costCode!.id]: "01.100",
      [sCols.scheduledValue!.id]: 90000,
      [sCols.approvedChanges!.id]: 10000, // revised = 100,000
      [sCols.previousApplications!.id]: 20000,
      [sCols.thisPeriod!.id]: 40000, // work to date = 60,000 => 60% vs 50% physical => +10% variance
      [sCols.materialsStored!.id]: 10000, // excluded from physical % variance!
    }),
    createRow({
      [sCols.item!.id]: "2",
      [sCols.description!.id]: "Frame package",
      [sCols.costCode!.id]: "99.999", // unknown code -> reported in costCodeDisagreements
      [sCols.scheduleRows!.id]: "1", // links explicitly to row 1 -> 50% physical!
      [sCols.scheduledValue!.id]: 50000,
      [sCols.approvedChanges!.id]: 0,
      [sCols.previousApplications!.id]: 10000,
      [sCols.thisPeriod!.id]: 15000, // 25,000 / 50,000 = 50% -> matches 50% physical
      [sCols.materialsStored!.id]: 0,
      [sCols.retentionPercent!.id]: 5, // line override!
    }),
  );

  const liveSched = useSheetStore.getState().sheet;
  const allSheets = [liveSched, cc, sov];
  const ev = evaluateSovSheet(sov, allSheets, ccCodes, "USD", [], "2026-04-30");

  assert.equal(ev.lines.length, 2);
  const line1 = ev.lines[0]!;
  assert.equal(line1.revisedValue, 100000);
  assert.equal(line1.totalCompletedAndStored, 70000);
  assert.equal(line1.claimedWorkPercent, 60);
  assert.equal(line1.claimedTotalPercent, 70);
  assert.equal(line1.physicalPercent, 50); // NOT 90% duration
  assert.equal(line1.progressVariancePercent, 10); // 60% work vs 50% physical (materials excluded)
  assert.equal(line1.retentionHeld, 6500); // 60,000 * 10% + 10,000 * 5% = 6,500
  assert.equal(line1.netRetention, 6500);
  assert.equal(line1.balanceToFinish, 30000);

  const line2 = ev.lines[1]!;
  assert.equal(line2.physicalPercent, 50);
  assert.equal(line2.progressSource, "rowLinks");
  assert.equal(line2.progressVariancePercent, 0);
  assert.equal(line2.retentionHeld, 1250); // 25,000 * 5%

  // Contract totals & pending exposure kept strictly separate
  assert.equal(ev.totals.originalContractSum, 140000);
  assert.equal(ev.totals.approvedChanges, 10000);
  assert.equal(ev.totals.revisedContractSum, 150000);
  assert.equal(ev.totals.pendingChangesExposure, 25000);
  assert.equal(ev.totals.totalCompletedAndStored, 95000);
  assert.equal(ev.totals.retentionHeld, 7750);

  // Unknown cost code 99.999 reported explicitly; approved changes on 01.100 match (no mismatch)
  assert.equal(ev.costCodeDisagreements.length, 1);
  assert.equal(ev.costCodeDisagreements[0]!.costCode, "99.999");
  assert.equal(ev.costCodeDisagreements[0]!.kind, "unknownCode");
  assert.equal(ev.progressGaps.length, 1);
  assert.equal(ev.progressGaps[0]!.itemNo, "1");
});

test("Invariant 4 sov.proposeFromProgress refuses unconsented apply, previews diff, applies in one undoable batch, and supports lifecycle + exports", async () => {
  const sched = resetAll();
  const c01 = useCostCodeStore.getState().add("01.100", "Concrete", null);
  const store = useSheetStore.getState();
  const taskId = store.addRow();
  store.setCell(taskId, sched.columns[0]!.id, "Slab pour");
  const physCol = sched.columns.find((c) => c.system === "percentCompletePhysical")!;
  store.setCell(taskId, physCol.id, 0.75); // 75% physical complete
  store.setCostAllocation(taskId, [{ codeId: c01.id, share: 100 }]);

  // Add outgoing SOV sheet
  const addOut = await conductor.dispatch("project.addSovSheet", {
    name: "Owner Claim Out",
    direction: "outgoing",
    counterparty: "City Owner",
    contractRef: "OWN-01",
    defaultRetentionPercent: 10,
  });
  assert.equal(addOut.ok, true);
  const outSovId = (addOut.result as { id: string }).id;

  const s = useSheetStore.getState();
  const cols = findSovColumns(s.sheet);
  const row1 = s.addRow();
  s.setCell(row1, cols.item!.id, "1.1");
  s.setCell(row1, cols.description!.id, "Concrete slab");
  s.setCell(row1, cols.costCode!.id, "01.100");
  s.setCell(row1, cols.scheduledValue!.id, 100000);
  s.setCell(row1, cols.previousApplications!.id, 25000);
  s.setCell(row1, cols.thisPeriod!.id, 10000); // currently 10k; 75% of 100k - 25k previous = 50k proposed!
  s.setCell(row1, cols.materialsStored!.id, 5000);

  // Refused without proposal consent
  const noConsent = await conductor.dispatch("sov.proposeFromProgress", { sheetId: outSovId, apply: true });
  assert.equal(noConsent.ok, false);

  // Preview without mutating
  const preview = await conductor.dispatch(
    "sov.proposeFromProgress",
    { sheetId: outSovId, apply: false },
    { consent: "proposal" },
  );
  assert.equal(preview.ok, true);
  const prop = preview.result as {
    kind: string;
    applied: boolean;
    changes: { beforeThisPeriod: number; afterThisPeriod: number; delta: number }[];
  };
  assert.equal(prop.kind, "sovProgressProposal");
  assert.equal(prop.applied, false);
  assert.equal(prop.changes.length, 1);
  assert.equal(prop.changes[0]!.beforeThisPeriod, 10000);
  assert.equal(prop.changes[0]!.afterThisPeriod, 50000);
  assert.equal(prop.changes[0]!.delta, 40000);
  assert.equal(useSheetStore.getState().sheet.rows[0]!.cells[cols.thisPeriod!.id], 10000);

  // Accept & apply
  const applied = await conductor.dispatch(
    "sov.proposeFromProgress",
    { sheetId: outSovId, apply: true },
    { consent: "proposal" },
  );
  assert.equal(applied.ok, true);
  assert.equal(useSheetStore.getState().sheet.rows[0]!.cells[cols.thisPeriod!.id], 50000);

  // Undo restores previous value
  useSheetStore.getState().undo();
  assert.equal(useSheetStore.getState().sheet.rows[0]!.cells[cols.thisPeriod!.id], 10000);
  useSheetStore.getState().redo();
  assert.equal(useSheetStore.getState().sheet.rows[0]!.cells[cols.thisPeriod!.id], 50000);

  // Submit application #1
  const subApp = await conductor.dispatch("sov.submitApplication", {
    sheetId: outSovId,
    periodLabel: "Month 02",
    periodEnd: "2026-04-30",
    status: "submitted",
    at: "2026-04-30T17:00:00Z",
  });
  assert.equal(subApp.ok, true);
  const appId = (subApp.result as { application: { id: string } }).application.id;

  // Certify with partial disallowance + UK notices + advance period
  const cert = await conductor.dispatch("sov.certifyApplication", {
    sheetId: outSovId,
    applicationId: appId,
    status: "certified",
    certifiedBy: "Jane QS",
    at: "2026-05-05T10:00:00Z",
    paymentNoticeDate: "2026-05-05",
    payLessNoticeDate: "2026-05-07",
    payLessReason: "Rebar mill certs pending for 5,000 stored",
    lineOverrides: [
      {
        rowId: String(row1),
        certifiedAmount: 75000,
        disallowanceReason: "Mill cert missing for materials",
      },
    ],
    advancePeriod: true,
  });
  assert.equal(cert.ok, true);
  const certApp = (cert.result as { application: { status: string; totals: { certifiedTotal: number; disallowedTotal: number } } }).application;
  assert.equal(certApp.status, "certified");
  assert.equal(certApp.totals.certifiedTotal, 75000);
  assert.equal(certApp.totals.disallowedTotal, 5000); // 80,000 claimed - 75,000 certified

  // Advanced period rolled 70,000 certified work into Previous and reset This period to 0
  const postAdvanceRow = useSheetStore.getState().sheet.rows[0]!;
  assert.equal(postAdvanceRow.cells[cols.previousApplications!.id], 70000);
  assert.equal(postAdvanceRow.cells[cols.thisPeriod!.id], 0);

  // Release Practical Completion (50%) retention step
  const pcStepId = String(useSheetStore.getState().sheet.sov!.retentionSteps[0]!.id);
  const rel = await conductor.dispatch("sov.releaseRetention", {
    sheetId: outSovId,
    stepId: pcStepId,
    at: "2026-06-01",
    note: "PC certificate issued",
  });
  assert.equal(rel.ok, true);
  assert.equal((rel.result as { releasedFraction: number }).releasedFraction, 0.5);

  // Add an incoming subcontract SOV in EUR with FX rate & certify it
  const rate: ExchangeRate = { currency: "EUR", rateToBase: 1.1, effectiveFrom: null };
  useSheetStore.getState().setExchangeRate("EUR", 1.1, null);
  const addIn = await conductor.dispatch("project.addSovSheet", {
    direction: "incoming",
    counterparty: "Euro Formwork GmbH",
    contractRef: "SUB-09",
    currency: "EUR",
    defaultRetentionPercent: 10,
  });
  assert.equal(addIn.ok, true);
  const inSovId = (addIn.result as { id: string }).id;
  const subCols = findSovColumns(useSheetStore.getState().sheet);
  const sRow = useSheetStore.getState().addRow();
  useSheetStore.getState().setCell(sRow, subCols.description!.id, "Formwork");
  useSheetStore.getState().setCell(sRow, subCols.costCode!.id, "01.100");
  useSheetStore.getState().setCell(sRow, subCols.scheduledValue!.id, 40000);
  useSheetStore.getState().setCell(sRow, subCols.thisPeriod!.id, 20000);

  await conductor.dispatch("sov.submitApplication", {
    sheetId: inSovId,
    periodLabel: "Sub App #1",
    periodEnd: "2026-04-30",
    at: "2026-04-30",
  });
  await conductor.dispatch("sov.certifyApplication", {
    sheetId: inSovId,
    certifiedBy: "Commercial Lead",
    at: "2026-05-03",
    paymentNoticeDate: "2026-05-03",
  });

  // Two-direction rollup converts EUR -> USD using 1.1
  const portRes = await conductor.dispatch("sov.summary", {});
  assert.equal(portRes.ok, true);
  const portfolio = portRes.result as ReturnType<typeof evaluateProjectSov> & { focused: unknown };
  assert.equal(portfolio.outgoing.sheetCount, 1);
  assert.equal(portfolio.incoming.sheetCount, 1);
  assert.equal(portfolio.subcontractActualsRecognized, 22000); // 20,000 EUR * 1.1
  assert.equal(portfolio.netSpread, 53000); // 75,000 USD - 22,000 USD
  assert.ok(portfolio.disclosureNotice && portfolio.disclosureNotice.includes("dynamic views"));

  // Exports: US continuation CSV, UK valuation XLSX, Finance-boundary JSON
  const usCsv = await conductor.dispatch("sov.export", {
    sheetId: outSovId,
    applicationId: appId,
    layout: "us-continuation",
    format: "csv",
  });
  assert.equal(usCsv.ok, true);
  assert.match((usCsv.result as { text: string }).text, /G702\/G703-STYLE CONTINUATION/);
  assert.match((usCsv.result as { text: string }).text, /Mill cert missing for materials/);

  const ukXlsx = await conductor.dispatch("sov.export", {
    sheetId: outSovId,
    applicationId: appId,
    layout: "uk-valuation",
    format: "xlsx",
    now: Date.UTC(2026, 4, 5),
  });
  assert.equal(ukXlsx.ok, true);
  const rawXlsx = Buffer.from((ukXlsx.result as { base64: string }).base64, "base64");
  assert.equal(rawXlsx[0], 0x50); // 'P'
  assert.equal(rawXlsx[1], 0x4b); // 'K'

  const jsonExp = await conductor.dispatch("sov.export", {
    sheetId: outSovId,
    applicationId: appId,
    layout: "neutral",
    format: "json",
  });
  assert.equal(jsonExp.ok, true);
  const parsedJson = JSON.parse((jsonExp.result as { text: string }).text) as { boundary: string; totals: { certifiedTotal: number } };
  assert.equal(parsedJson.boundary, "certified-claim-only");
  assert.equal(parsedJson.totals.certifiedTotal, 75000);

  // Also test direct io helpers & .amsq round-trip on an SOV sheet
  const evSheet = portfolio.sheets.find((x) => x.sheetId === outSovId)!;
  assert.match(exportSovCsv(evSheet, "uk-valuation"), /INTERIM VALUATION/);
  assert.equal(exportSovXlsx(evSheet, 0, "neutral")[0], 0x50);
  assert.match(exportSovJson(evSheet), /certified-claim-only/);

  const outSheet = useSheetStore.getState().sheets.find((x) => String(x.id) === outSovId)!;
  const roundTripped = deserialize(serialize(outSheet));
  assert.deepEqual(roundTripped.sov, outSheet.sov);

  // Non-SOV schedule sheet omits `sov` key completely on serialize
  const schedJson = JSON.parse(serialize(sched)) as { sheet: Record<string, unknown> };
  assert.equal("sov" in schedJson.sheet, false);
  assert.equal(rate.currency, "EUR");
});
