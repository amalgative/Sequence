import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { conductor } from "./conductor/actions";
import { demoSheet } from "./model/factory";
import { parseQuantityDriftReport, parseRedlineBidDayBoard } from "./model/redlineV6Interop";
import { bimReconciliationToCsv, type BimReconciliationAnalysis } from "./engine/bimReconciliation";
import { siblingPath } from "./model/siblingRepo";
import { useCostCodeStore } from "./state/costCodeStore";
import { useSheetStore } from "./store/sheetStore";

const store = () => useSheetStore.getState();

const call = async (name: string, params: Record<string, unknown> = {}) => {
  const r = await conductor.dispatch(name, params);
  assert.ok(r.ok, `${name} failed: ${!r.ok && r.error}`);
  return r.result as Record<string, unknown> & { error?: string };
};

const REDLINE_BID_DAY_PATH = siblingPath("Redline/src/engine/measure/bidDayBoard.ts");
const RECORD_V6_BRIDGE_PATH = siblingPath("Record/src/ipc/redline-v6-bridge.ts");

describe("Redline v6 <-> Record <-> Sequence Bid-Day Board & 2D/3D Quantity Drift interop", () => {
  beforeEach(() => {
    store().setSheet(demoSheet());
  });

  it("rejects empty or malformed Bid-Day Board and Quantity Drift inputs", () => {
    assert.equal(parseRedlineBidDayBoard("").ok, false);
    assert.equal(parseRedlineBidDayBoard("{bad").ok, false);
    assert.equal(parseRedlineBidDayBoard(JSON.stringify({ divisions: [] })).ok, false);

    assert.equal(parseQuantityDriftReport("").ok, false);
    assert.equal(parseQuantityDriftReport("[]").ok, false);
    assert.equal(parseQuantityDriftReport(JSON.stringify({ rows: [] })).ok, false);
  });

  it("imports CSI Bid-Day Board JSON idempotently, maps collision alerts, and seeds CSI cost codes", async () => {
    const payload = JSON.stringify({
      divisions: [
        {
          csiDivision: "03",
          csiLabel: "03 — Concrete",
          ownerName: "Alex",
          status: "in-progress",
          authorsActive: ["Alex", "Morgan"],
          markupCount: 14,
          directCost: 240000,
          percentComplete: 65,
        },
        {
          csiDivision: "05",
          csiLabel: "05 — Metals & Steel",
          ownerName: "Sam",
          status: "ready",
          authorsActive: ["Sam"],
          markupCount: 9,
          directCost: 310000,
          percentComplete: 100,
        },
      ],
      collisions: [
        {
          page: 0,
          csiDivision: "03",
          subject: "Slab on Grade",
          authors: ["Alex", "Morgan"],
          markupIds: ["mk_1", "mk_2"],
          reason: "Overlapping Div 03 takeoffs by Alex & Morgan on p.1",
        },
      ],
      totalDirectCost: 550000,
      totalMarkups: 23,
    });

    const first = await call("interop.importRedlineBidDayBoard", { payload });
    assert.equal(first.error, undefined);
    assert.equal(first.divisionCount, 2);
    assert.equal(first.collisionCount, 1);
    assert.equal(first.totalDirectCost, 550000);

    const boardSheet = store().sheets.find((s) => s.name === "CSI Bid-Day Board")!;
    assert.ok(boardSheet);
    assert.equal(boardSheet.rows.length, 2);
    const collCol = boardSheet.columns.find((c) => c.name === "Collisions")!;
    const alertCol = boardSheet.columns.find((c) => c.name === "Collision Alerts")!;
    assert.equal(boardSheet.rows[0]?.cells[collCol.id], 1);
    assert.match(String(boardSheet.rows[0]?.cells[alertCol.id] ?? ""), /Overlapping Div 03/);
    assert.ok(useCostCodeStore.getState().codes.some((c) => c.code === "03"));

    // Idempotent second import updates in place without duplicating rows.
    const second = await call("interop.importRedlineBidDayBoard", { payload });
    assert.equal(second.updated, 2);
    assert.equal(store().sheets.find((s) => s.name === "CSI Bid-Day Board")?.rows.length, 2);
  });

  it("imports .amqty 2D/3D Quantity Drift Report compatible with bim.analyzeReconciliation & 2D↗ jump pills", async () => {
    const payload = JSON.stringify({
      projectName: "Canal Library",
      tolerancePct: 2,
      rows: [
        {
          linkId: "ql-wall-01",
          name: "Exterior Curtain Wall",
          measure: "area",
          bimValue: 1200,
          bimUnit: "sf",
          redlineValue: 1320,
          driftPct: 10,
          status: "drifted",
          matchedMarkupIds: ["mk_cw_101"],
          firstPage: 3,
        },
        {
          linkId: "ql-door-02",
          name: "Interior Doors",
          measure: "count",
          bimValue: 24,
          bimUnit: "ea",
          redlineValue: 24,
          driftPct: 0,
          status: "synced",
          matchedMarkupIds: ["mk_dr_202"],
          firstPage: 2,
        },
      ],
    });

    const res = await call("interop.importQuantityDriftReport", { payload, docName: "Permit.pdf" });
    assert.equal(res.error, undefined);
    assert.equal(res.rowCount, 2);
    assert.equal(res.driftedCount, 1);
    assert.equal(res.syncedCount, 1);

    const driftSheet = store().sheets.find((s) => s.name === "Canal Library — 2D vs 3D Drift")!;
    assert.ok(driftSheet);
    store().switchSheet(driftSheet.id);

    // Works directly with Sequence's 2D vs 3D BIM Reconciliation engine & preserves 1-based Redline 2D↗ deep link.
    const rec = await call("bim.analyzeReconciliation", { tolerancePct: 2 });
    assert.equal(rec.error, undefined);
    assert.equal(rec.flaggedCount, 1);
    assert.equal(rec.totalReconciled, 1344);
    const recRows = rec.rows as { redlineUrl?: string }[];
    assert.match(recRows[0]?.redlineUrl ?? "", /^amalgative-redline:\/\/punch\?markupId=mk_cw_101&page=3/);

    const row0 = store().sheet.rows[0]!;
    const mkCol = store().sheet.columns.find((c) => c.name === "markupId")!;
    assert.equal(mkCol.locked, true);
    assert.equal(row0.cells[mkCol.id], "mk_cw_101");
    const links = store().sheet.documentLinks?.[row0.id] ?? [];
    assert.ok(links.some((l) => l.url.startsWith("amalgative-redline://punch?markupId=mk_cw_101&page=3")));

    // 2D/3D Reconciliation CSV & vector PDF exports work directly on the imported drift sheet.
    const csv = bimReconciliationToCsv(rec as unknown as BimReconciliationAnalysis);
    assert.match(csv, /Exterior Curtain Wall/);
    assert.match(csv, /TOTAL/);
    const pdf = await call("spreadsheet.exportPdf", { kind: "reconciliation", tolerancePct: 2 });
    assert.equal(pdf.error, undefined);
    assert.equal(pdf.kind, "reconciliation");
    assert.ok(Number(pdf.pages) >= 1);
    assert.ok(typeof pdf.base64 === "string" && pdf.base64.length > 100);
  });

  it("matches live sibling Redline bidDayBoard and Record redline-v6-bridge schemas with zero drift", async (t) => {
    if (!existsSync(REDLINE_BID_DAY_PATH) || !existsSync(RECORD_V6_BRIDGE_PATH)) {
      t.skip(`Sibling Redline/Record checkouts not present (${REDLINE_BID_DAY_PATH})`);
      return;
    }
    const [redlineMod, recordMod] = await Promise.all([
      import(pathToFileURL(REDLINE_BID_DAY_PATH).href),
      import(pathToFileURL(RECORD_V6_BRIDGE_PATH).href),
    ]);

    const summary = redlineMod.analyzeBidDayDivisionBoard({
      markups: [
        {
          id: "mk_a",
          type: "area",
          page: 0,
          author: "Alex",
          subject: "03 30 00 Slab",
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 100 },
          ],
          custom: { csiDivision: "03" },
        },
        {
          id: "mk_b",
          type: "area",
          page: 0,
          author: "Morgan",
          subject: "03 30 00 Slab",
          points: [
            { x: 5, y: 5 },
            { x: 95, y: 5 },
            { x: 95, y: 95 },
          ],
          custom: { csiDivision: "03" },
        },
      ],
      assemblies: [],
      calibration: null,
      claims: [
        {
          csiDivision: "03",
          csiLabel: "03 — Concrete",
          ownerName: "Alex",
          status: "in-progress",
          updatedAt: 1798675200000,
        },
      ],
    });

    const json = JSON.stringify(summary);
    const recBoard = recordMod.parseBidDayBoardSummary(json);
    const seqBoard = parseRedlineBidDayBoard(json);
    assert.equal(recBoard.error, null);
    assert.equal(seqBoard.ok, true);
    if (seqBoard.ok && recBoard.board) {
      assert.equal(seqBoard.board.divisions.length, recBoard.board.divisions.length);
      assert.equal(seqBoard.board.collisions.length, recBoard.board.collisions.length);
      assert.equal(seqBoard.board.divisions[0]?.csiDivision, recBoard.board.divisions[0]?.csiDivision);
      assert.equal(seqBoard.board.divisions[0]?.status, recBoard.board.divisions[0]?.status);
    }

    const driftJson = JSON.stringify({
      projectName: "Civic Center",
      tolerancePct: 3,
      rows: [
        {
          linkId: "ql-1",
          name: "Curtain Wall",
          measure: "area",
          bimValue: 500,
          bimUnit: "sf",
          redlineValue: 540,
          driftPct: 8,
          status: "drifted",
          matchedMarkupIds: ["mk_cw"],
          firstPage: 2,
        },
      ],
    });
    const recDrift = recordMod.parseRedlineDraftDriftReport(driftJson);
    const seqDrift = parseQuantityDriftReport(driftJson);
    assert.equal(recDrift.error, null);
    assert.equal(seqDrift.ok, true);
    if (seqDrift.ok && recDrift.report) {
      assert.equal(seqDrift.report.projectName, recDrift.report.projectName);
      assert.equal(seqDrift.report.driftedCount, recDrift.report.driftedCount);
      assert.equal(seqDrift.report.rows[0]?.linkId, recDrift.report.rows[0]?.linkId);
      assert.equal(seqDrift.report.rows[0]?.status, recDrift.report.rows[0]?.status);
    }
  });
});
