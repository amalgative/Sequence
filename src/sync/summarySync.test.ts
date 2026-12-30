/**
 * Live multi-user Sheet Summary & VE Scenario sync tests (`SUMMARY_SYNC_RESOURCE_ID` over wire 1.4.0).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createPlainSheet } from "../model/factory";
import {
  newId,
  SheetSummaryFieldSchema,
  SheetSummaryScenarioSchema,
  SUMMARY_SYNC_RESOURCE_ID,
  type Sheet,
} from "../model";
import { useSheetStore } from "../store/sheetStore";
import { createSheetBridge } from "./bridge";
import { SheetTransport, type SocketLike } from "./transport";
import type { SheetOp } from "../model/wire";

const SHEET = "sht_summary_sync";

class FakeSocket implements SocketLike {
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {
    this.onclose?.();
  }
  ops(): SheetOp[] {
    return this.sent.filter((m) => m.t === "sheetOp").flatMap((m) => m.ops as SheetOp[]);
  }
}

test("live bridge replicates local summaryFields & summaryScenarios changes over SUMMARY_SYNC_RESOURCE_ID without echoing", () => {
  const sheet: Sheet = { ...createPlainSheet("5D Estimate"), id: SHEET as unknown as Sheet["id"] };
  useSheetStore.getState().openProject([sheet], sheet.id);

  const socket = new FakeSocket();
  const deferred: (() => void)[] = [];
  const bridge = createSheetBridge(useSheetStore, SHEET, { defer: (fn) => deferred.push(fn) });
  const transport = new SheetTransport({
    url: "ws://x",
    room: "project:est1",
    clientId: "ME",
    token: "",
    author: "Estimator A",
    name: "Estimator A",
    color: "#2563eb",
    connect: () => socket,
    apply: bridge.apply,
    schedule: () => {},
  });
  transport.open();
  socket.onopen?.();
  const detach = bridge.attach(transport);

  try {
    // 1. Local summary variable & VE scenario edits coalesce into one resourceCalendar op on SUMMARY_SYNC_RESOURCE_ID.
    useSheetStore.getState().upsertSummaryField({ name: "OH&P %", type: "percent", value: 0.15 });
    useSheetStore.getState().upsertSummaryField({ name: "Include Alt 1", type: "checkbox", value: true });
    useSheetStore.getState().saveSummaryScenario({ name: "Base Bid", note: "Standard markup" });

    assert.equal(socket.ops().filter((o) => o.kind === "resourceCalendar" && o.resourceId === SUMMARY_SYNC_RESOURCE_ID).length, 0);
    while (deferred.length > 0) deferred.shift()!();

    const sumOps = socket.ops().filter((o) => o.kind === "resourceCalendar" && o.resourceId === SUMMARY_SYNC_RESOURCE_ID);
    assert.equal(sumOps.length, 1, "multiple summary edits coalesce into one op");
    const payload = sumOps[0]!.kind === "resourceCalendar" ? (sumOps[0]!.value as Record<string, unknown>) : null;
    assert.ok(payload && Array.isArray(payload.summaryFields) && payload.summaryFields.length === 2);
    assert.ok(payload && Array.isArray(payload.summaryScenarios) && payload.summaryScenarios.length === 1);

    // 2. Remote peer update applies without echoing back or pushing onto undo stack.
    const sentBeforeRemote = socket.ops().length;
    const undoBefore = useSheetStore.getState().past.length;
    const remoteField = SheetSummaryFieldSchema.parse({
      id: newId("summaryField"),
      name: "OH&P %",
      type: "percent",
      value: 0.12,
    });
    const remoteScenario = SheetSummaryScenarioSchema.parse({
      id: newId("summaryScenario"),
      name: "VE Target",
      createdAt: 1_767_139_500_000,
      values: { "OH&P %": 0.12 },
    });

    bridge.apply({
      kind: "resourceCalendar",
      sheetId: SHEET,
      resourceId: SUMMARY_SYNC_RESOURCE_ID,
      value: {
        summaryFields: [remoteField],
        summaryScenarios: [remoteScenario],
      },
      ts: 99,
      author: "Estimator B",
    });
    while (deferred.length > 0) deferred.shift()!();

    assert.equal(useSheetStore.getState().sheet.summaryFields?.[0]?.value, 0.12);
    assert.equal(useSheetStore.getState().sheet.summaryScenarios?.[0]?.name, "VE Target");
    assert.equal(useSheetStore.getState().past.length, undoBefore, "remote summary sync must not pollute undo stack");
    assert.equal(socket.ops().length, sentBeforeRemote, "remote summary sync must not echo back");

    // 3. Invalid remote payload is refused cleanly without erasing existing summary fields.
    bridge.apply({
      kind: "resourceCalendar",
      sheetId: SHEET,
      resourceId: SUMMARY_SYNC_RESOURCE_ID,
      value: { invalidField: 123 },
      ts: 100,
      author: "Older Peer",
    });
    assert.equal(useSheetStore.getState().sheet.summaryFields?.[0]?.value, 0.12);
  } finally {
    detach();
    transport.close();
  }
});
