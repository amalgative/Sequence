import { test } from "node:test";
import assert from "node:assert/strict";
import { RowAttachmentSchema } from "../model/attachment";
import { createFlowEdge, defaultNetworkCanvas } from "../model/networkCanvas";
import { WIRE_SCHEMA_VERSION } from "../model/wire";
import { createExtendedSyncBridge, type ExtendedSheetSlice, type ExtendedWireOp } from "./extendedSyncBridge";

test("createExtendedSyncBridge coalesces checklists, network patches, and attachments offline and flushes on 1.5.0 server", async () => {
  assert.equal(WIRE_SCHEMA_VERSION, "1.4.0");
  let online = false;
  const sentBatches: ExtendedWireOp[][] = [];

  const bridgeA = createExtendedSyncBridge({
    clientId: "cli_a",
    actor: "alex@example.com",
    now: () => 2000,
    isOnline: () => online,
    serverInfo: { productSchemaVersion: "1.4.0" },
    sendOps: (ops) => {
      sentBatches.push([...ops]);
    },
  });

  const bridgeB = createExtendedSyncBridge({
    clientId: "cli_b",
    actor: "sam@example.com",
    sendOps: () => {},
  });

  const att = RowAttachmentSchema.parse({
    id: "att_1",
    rowId: "row_1",
    name: "field-note.txt",
    mime: "text/plain",
    bytes: 5,
    dataUrl: "data:text/plain;base64,SGVsbG8=",
    caption: "",
    addedAt: "2026-12-16T00:00:00Z",
    addedBy: "alex@example.com",
  });

  const slice0: ExtendedSheetSlice = { networkLayout: defaultNetworkCanvas() };
  const slice1: ExtendedSheetSlice = {
    attachments: [att],
    checklists: { row_1: [{ id: "c1", text: "Verify footing", done: false }] },
    networkLayout: {
      ...defaultNetworkCanvas(),
      mode: "flow",
      positions: { row_1: { x: 80, y: 120 } },
    },
  };
  const slice2: ExtendedSheetSlice = {
    attachments: [att],
    checklists: { row_1: [{ id: "c1", text: "Verify footing", done: true }] },
    networkLayout: {
      ...slice1.networkLayout!,
      routing: "orthogonal",
      flowEdges: [createFlowEdge("row_1", "row_2", { id: "fe_1", label: "Next" })],
      nodeColors: { row_1: "#16a34a" },
    },
  };

  // Offline / 1.4.0 queues and coalesces
  await bridgeA.syncSliceDelta(slice0, slice1);
  const res = await bridgeA.syncSliceDelta(slice1, slice2);
  assert.equal(res.sent, 0);
  // 1 attachment.add + 1 checklist.set + 1 coalesced network.patch = 3 ops
  assert.equal(res.queued, 3);

  // Come online on 1.5.0
  online = true;
  bridgeA.setServerInfo({ productSchemaVersion: "1.5.0" });
  const flushed = await bridgeA.flush();
  assert.equal(flushed, 3);
  assert.equal(bridgeA.pendingCount(), 0);
  assert.equal(sentBatches.length, 1);

  // Echo to A is ignored
  assert.equal(bridgeA.applyRemoteOps(slice2, sentBatches[0]!, "cli_a"), slice2);

  // Peer B converges
  const peerB = bridgeB.applyRemoteOps(slice0, sentBatches[0]!, "cli_a");
  assert.equal(peerB.attachments?.[0]?.name, "field-note.txt");
  assert.equal(peerB.checklists?.row_1?.[0]?.done, true);
  assert.equal(peerB.networkLayout?.mode, "flow");
  assert.equal(peerB.networkLayout?.routing, "orthogonal");
  assert.equal(peerB.networkLayout?.flowEdges?.[0]?.label, "Next");
  assert.equal(peerB.networkLayout?.nodeColors?.row_1, "#16a34a");
});
