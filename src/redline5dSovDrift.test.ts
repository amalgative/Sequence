import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { conductor } from "./conductor/actions";
import { demoSheet } from "./model/factory";
import { siblingPath } from "./model/siblingRepo";
import { parseRedline5dSovInput } from "./model/suiteInterop";
import { evaluateSovSheet, findSovColumns, isSovSheet } from "./engine/scheduleOfValues";
import { useCostCodeStore } from "./state/costCodeStore";
import { useSheetStore } from "./store/sheetStore";

const store = () => useSheetStore.getState();

const call = async (name: string, params: Record<string, unknown> = {}) => {
  const r = await conductor.dispatch(name, params);
  assert.ok(r.ok, `${name} failed: ${!r.ok && r.error}`);
  return r.result as Record<string, unknown> & { error?: string };
};

const REDLINE_BID_WORKBOOK_PATH = siblingPath("Redline/src/engine/measure/bidWorkbook5d.ts");
const REDLINE_ADDENDUM_BROADCAST_PATH = siblingPath("Redline/src/engine/ai/addendumSuiteBroadcast.ts");

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

describe("Redline 5D AIA G702/G703 SOV & Addendum MCP sheet.* interop", () => {
  beforeEach(() => {
    store().setSheet(demoSheet());
  });

  it("rejects empty or malformed Redline 5D SOV inputs cleanly", () => {
    assert.equal(parseRedline5dSovInput("").ok, false);
    assert.equal(parseRedline5dSovInput("{bad-json").ok, false);
    assert.equal(parseRedline5dSovInput(JSON.stringify({ rows: [] })).ok, false);
    assert.equal(parseRedline5dSovInput("ColA,ColB\n1,2").ok, false);
  });

  it("imports Redline 5D SOV JSON idempotently into a new SOV sheet with CSI cost splits", async () => {
    const payload = JSON.stringify({
      projectTitle: "Canal Commons 5D Bid",
      generatedAt: "2026-12-30",
      regionalFactor: 1.05,
      retainagePct: 10,
      rows: [
        {
          itemNo: "01",
          csiCode: "03 00 00",
          description: "03 — Concrete (450 CY)",
          scheduledValue: 100000,
          laborCost: 35000,
          materialCost: 48000,
          equipmentCost: 12000,
          subCost: 5000,
          workCompleted: 0,
          balanceToFinish: 100000,
          retainage: 10000,
        },
        {
          itemNo: "02",
          csiCode: "05 00 00",
          description: "05 — Metals (32 TN)",
          scheduledValue: 80000,
          laborCost: 22400,
          materialCost: 44000,
          equipmentCost: 9600,
          subCost: 4000,
          workCompleted: 12000,
          balanceToFinish: 68000,
          retainage: 8000,
        },
      ],
      totalScheduledValue: 180000,
      totalLabor: 57400,
      totalMaterial: 92000,
      totalEquipment: 21600,
      totalSub: 9000,
      totalRetainage: 18000,
    });

    const first = await call("interop.importRedline5dSov", { payload });
    assert.equal(first.imported, 2);
    assert.equal(first.updated, 0);
    assert.equal(first.totalScheduledValue, 180000);
    assert.equal(isSovSheet(store().sheet), true);

    const ev = evaluateSovSheet(
      store().sheet,
      store().sheets,
      useCostCodeStore.getState().codes,
      "USD",
      [],
      "2026-12-30",
    );
    assert.equal(ev.totals.originalContractSum, 180000);
    assert.equal(ev.costCodeDisagreements.length, 0);

    // Re-importing updates in place without duplicating rows.
    const rowCount = store().sheet.rows.length;
    const second = await call("interop.importRedline5dSov", { payload });
    assert.equal(second.imported, 0);
    assert.equal(second.updated, 2);
    assert.equal(store().sheet.rows.length, rowCount);
  });

  it("round-trips live buildAiaG703Schedule, exportAiaG703Csv, and buildAiaG702G703Xlsx from sibling Redline", async (t) => {
    if (!existsSync(REDLINE_BID_WORKBOOK_PATH)) {
      t.skip(`Sibling Redline checkout not present at ${REDLINE_BID_WORKBOOK_PATH}`);
      return;
    }
    const mod = (await import(pathToFileURL(REDLINE_BID_WORKBOOK_PATH).href)) as {
      buildAiaG703Schedule: (
        summary: {
          directSubtotal: number;
          overheadPct: number;
          profitPct: number;
          taxPct: number;
          grandTotal: number;
          lines: { key: string; label: string; quantity: number; unit: string; directCost: number }[];
        },
        opts?: { projectTitle?: string; regionalFactor?: number; retainagePct?: number },
      ) => {
        projectTitle: string;
        retainagePct: number;
        totalScheduledValue: number;
        rows: { itemNo: string; csiCode: string; scheduledValue: number }[];
      };
      exportAiaG703Csv: (schedule: unknown) => string;
      buildAiaG702G703Xlsx: (schedule: unknown) => Uint8Array;
    };

    const schedule = mod.buildAiaG703Schedule(
      {
        directSubtotal: 100000,
        overheadPct: 10,
        profitPct: 5,
        taxPct: 0,
        grandTotal: 115500,
        lines: [
          { key: "csi:03", label: "03 — Concrete", quantity: 250, unit: "CY", directCost: 60000 },
          { key: "csi:09", label: "09 — Finishes", quantity: 4000, unit: "SF", directCost: 40000 },
        ],
      },
      { projectTitle: "Canal Library 5D", regionalFactor: 1.0, retainagePct: 5 },
    );

    // 1. CSV round-trip
    const csv = mod.exportAiaG703Csv(schedule);
    const csvRes = await call("interop.importRedline5dSov", { payload: csv, fileName: "canal-g703.csv" });
    assert.equal(csvRes.format, "csv");
    assert.equal(csvRes.imported, 2);
    assert.equal(csvRes.retainagePct, 5);
    assert.equal(csvRes.totalScheduledValue, schedule.totalScheduledValue);

    // 2. 3-tab XLSX round-trip on a fresh sheet
    store().setSheet(demoSheet());
    const xlsxBytes = mod.buildAiaG702G703Xlsx(schedule);
    const xlsxRes = await call("interop.importRedline5dSov", {
      base64: toBase64(xlsxBytes),
      fileName: "canal-g702-g703.xlsx",
    });
    assert.equal(xlsxRes.format, "xlsx");
    assert.equal(xlsxRes.imported, 2);
    assert.equal(xlsxRes.retainagePct, 5);
    assert.equal(xlsxRes.totalScheduledValue, schedule.totalScheduledValue);
    assert.equal(store().sheet.name, "Canal Library 5D");
  });

  it("handles sheet.readSnapshot, sheet.writeCell, and live Redline broadcastAddendumToSequence via sheet.addRow", async (t) => {
    const sovId = store().addSovSheet({ name: "Owner SOV", direction: "outgoing", switchTo: true });

    const snap = await call("sheet.readSnapshot", { roomId: "room-1", sheetId: String(sovId) });
    assert.equal(snap.sheetId, String(sovId));
    assert.equal(snap.title, "Owner SOV");
    assert.ok(Array.isArray(snap.columns) && snap.columns.length >= 10);

    if (!existsSync(REDLINE_ADDENDUM_BROADCAST_PATH)) {
      t.skip(`Sibling Redline checkout not present at ${REDLINE_ADDENDUM_BROADCAST_PATH}`);
      return;
    }

    const mod = (await import(pathToFileURL(REDLINE_ADDENDUM_BROADCAST_PATH).href)) as {
      broadcastAddendumToSequence: (opts: {
        serverUrl: string;
        token: string;
        roomId: string;
        sheetId: string;
        addendumName: string;
        impact: {
          quantityDeltas: { subject: string; unit: string; delta: number }[];
          costDelta: number | null;
        };
        fetchImpl: typeof fetch;
      }) => Promise<{ ok: boolean; count?: number; message: string }>;
    };

    const mockFetch: typeof fetch = async (_input, init) => {
      const rpc = JSON.parse(String(init?.body ?? "{}")) as {
        id: string;
        params?: { name?: string; arguments?: Record<string, unknown> };
      };
      const toolName = String(rpc.params?.name ?? "").replace(/_/g, ".");
      const dispatched = await conductor.dispatch(toolName, rpc.params?.arguments ?? {});
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: rpc.id,
          result: {
            content: [{ type: "text", text: JSON.stringify(dispatched.ok ? dispatched.result : { error: dispatched.error }) }],
            isError: !dispatched.ok,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const outcome = await mod.broadcastAddendumToSequence({
      serverUrl: "http://127.0.0.1:8787",
      token: "test-token",
      roomId: "room-1",
      sheetId: String(sovId),
      addendumName: "Addendum 03",
      impact: {
        quantityDeltas: [{ subject: "Perforated Metal Screen", unit: "SF", delta: 420 }],
        costDelta: 18500,
      },
      fetchImpl: mockFetch,
    });

    assert.equal(outcome.ok, true, outcome.message);
    assert.equal(outcome.count, 2);
    assert.equal(store().sheet.rows.length, 2);

    const cols = findSovColumns(store().sheet);
    const secondRow = store().sheet.rows[1]!;
    assert.equal(secondRow.cells[cols.description!.id], "Addendum 03: Direct Cost Delta");
    assert.equal(secondRow.cells[cols.approvedChanges!.id], 18500);

    // Verify sheet.writeCell updates that row cleanly.
    const writeRes = await call("sheet.writeCell", {
      sheetId: String(sovId),
      rowId: String(secondRow.id),
      columnId: String(cols.item!.id),
      value: "CO-03",
    });
    assert.equal(writeRes.written, true);
    assert.equal(store().sheet.rows[1]!.cells[cols.item!.id], "CO-03");
  });
});
