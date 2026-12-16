import { test } from "node:test";
import assert from "node:assert/strict";
import { RowAttachmentSchema, type RowAttachment } from "../model/attachment";
import type { AttachmentOp } from "../model/attachmentSync";
import { WIRE_SCHEMA_VERSION } from "../model/wire";
import {
  AttachmentOutbox,
  createAttachmentSyncBridge,
  serverSupportsAttachmentSync,
} from "./attachmentBridge";

function sampleAttachment(id: string, rowId: string, name: string, addedBy = "alex@example.com"): RowAttachment {
  return RowAttachmentSchema.parse({
    id,
    rowId,
    name,
    mime: "text/plain",
    bytes: 12,
    dataUrl: "data:text/plain;base64,SGVsbG8gd29ybGQh",
    caption: "",
    addedAt: "2026-12-16T00:00:00Z",
    addedBy,
  });
}

test("serverSupportsAttachmentSync gates on 1.5.0+ or explicit cloud capability while keeping wire 1.4.0", () => {
  assert.equal(WIRE_SCHEMA_VERSION, "1.4.0");
  assert.equal(serverSupportsAttachmentSync(null), false);
  assert.equal(serverSupportsAttachmentSync({ productSchemaVersion: "1.4.0" }), false);
  assert.equal(serverSupportsAttachmentSync({ productSchemaVersion: "1.5.0" }), true);
  assert.equal(serverSupportsAttachmentSync({ productSchemaVersion: "2.0.0" }), true);
  assert.equal(
    serverSupportsAttachmentSync({
      productSchemaVersion: "1.4.0",
      capabilities: { cloud: { attachmentSync: true } },
    }),
    true,
  );
});

test("AttachmentOutbox coalesces offline sequences per attachment cleanly", () => {
  const outbox = new AttachmentOutbox();
  const att = sampleAttachment("att_1", "row_1", "plan-v1.txt");

  outbox.enqueue([
    { kind: "attachment.add", rowId: "row_1", attachment: att as never, ts: 100, actor: "alex@example.com" },
    { kind: "attachment.rename", rowId: "row_1", attachmentId: "att_1", name: "plan-v2.txt", caption: "Rev 2", ts: 200, actor: "alex@example.com" },
  ]);
  assert.equal(outbox.size, 1);
  const [merged] = outbox.peek();
  assert.equal(merged?.kind, "attachment.add");
  if (merged?.kind === "attachment.add") {
    assert.equal(merged.attachment.name, "plan-v2.txt");
    assert.equal(merged.attachment.caption, "Rev 2");
  }

  // Removing an unsynced local add cancels both operations out
  outbox.enqueue([{ kind: "attachment.remove", rowId: "row_1", attachmentId: "att_1", ts: 300 }]);
  assert.equal(outbox.size, 0);

  // Rename followed by remove coalesces into remove
  outbox.enqueue([
    { kind: "attachment.rename", rowId: "row_1", attachmentId: "att_2", name: "renamed.txt", ts: 400 },
    { kind: "attachment.remove", rowId: "row_1", attachmentId: "att_2", ts: 500 },
  ]);
  assert.deepEqual(
    outbox.drain().map((o) => o.kind),
    ["attachment.remove"],
  );
});

test("createAttachmentSyncBridge buffers offline changes, flushes on reconnect, and converges peers", async () => {
  let online = false;
  const wireLog: Array<{ from: string; ops: AttachmentOp[] }> = [];

  let peerAState: RowAttachment[] = [];
  let peerBState: RowAttachment[] = [];

  const bridgeA = createAttachmentSyncBridge({
    clientId: "client_a",
    actor: "alex@example.com",
    now: () => 1000,
    isOnline: () => online,
    serverInfo: { productSchemaVersion: "1.4.0" },
    sendOps: (ops) => {
      wireLog.push({ from: "client_a", ops: [...ops] });
    },
  });

  const bridgeB = createAttachmentSyncBridge({
    clientId: "client_b",
    actor: "sam@example.com",
    now: () => 1100,
    isOnline: () => true,
    serverInfo: { productSchemaVersion: "1.5.0" },
    sendOps: () => {},
  });

  // Offline / 1.4.0: edits buffer in outbox
  const att1 = sampleAttachment("att_a1", "row_1", "spec.txt", "alex@example.com");
  const first = await bridgeA.syncRowChange("row_1", [], [att1]);
  assert.equal(first.sent, 0);
  assert.equal(first.queued, 1);

  // Server upgrades / comes online -> flush
  online = true;
  bridgeA.setServerInfo({ productSchemaVersion: "1.5.0" });
  const flushed = await bridgeA.flush();
  assert.equal(flushed, 1);
  assert.equal(bridgeA.outbox.size, 0);
  assert.equal(wireLog.length, 1);

  // Echo to A is ignored; delivery to B converges state
  const broadcast = wireLog[0]!;
  peerAState = [att1];
  assert.equal(bridgeA.applyRemoteOps(peerAState, broadcast.ops, broadcast.from).length, 1);
  peerBState = bridgeB.applyRemoteOps(peerBState, broadcast.ops, broadcast.from);
  assert.deepEqual(
    peerBState.map((a) => ({ id: a.id, name: a.name })),
    peerAState.map((a) => ({ id: a.id, name: a.name })),
  );
});
