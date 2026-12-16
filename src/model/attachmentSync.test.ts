import { test } from "node:test";
import assert from "node:assert/strict";
import { idSchema } from "./ids";
import { type RowAttachment } from "./attachment";
import {
  ATTACHMENT_WIRE_SCHEMA_VERSION,
  AttachmentOpSchema,
  MAX_WIRE_INLINE_ATTACHMENT_BYTES,
  applyAttachmentChange,
  diffAttachments,
  fromWireAttachment,
  toWireAttachment,
} from "./attachmentSync";

const ATT_1 = idSchema("attachment").parse("att_0000000000000001");
const ATT_2 = idSchema("attachment").parse("att_0000000000000002");

test("toWireAttachment round-trips small inline attachments and strips dataUrl when blobRef exists", () => {
  assert.equal(ATTACHMENT_WIRE_SCHEMA_VERSION, "1.0.0");

  const small: RowAttachment = {
    id: ATT_1,
    rowId: "row_1",
    name: "spec.txt",
    mime: "text/plain",
    bytes: 12,
    dataUrl: "data:text/plain;base64,aGVsbG8gd29ybGQh",
    caption: "Notes",
    addedAt: "2026-12-16T00:00:00.000Z",
    addedBy: "alice@example.com",
  };
  const wiredSmall = toWireAttachment(small);
  assert.equal(wiredSmall.ok, true);
  if (wiredSmall.ok) {
    assert.deepStrictEqual(fromWireAttachment(wiredSmall.wire), small);
  }

  const blobBacked: RowAttachment = {
    id: ATT_2,
    rowId: "row_1",
    name: "plans.pdf",
    mime: "application/pdf",
    bytes: 1_500_000,
    dataUrl: "data:application/pdf;base64,AAAA",
    blobRef: { url: "https://cloud.example.com/blobs/abc123", sha256: "abc123", provider: "cloud" },
    caption: "Permit set",
    addedAt: "2026-12-16T00:00:00.000Z",
    addedBy: "bob@example.com",
  };
  const wiredBlob = toWireAttachment(blobBacked);
  assert.equal(wiredBlob.ok, true);
  if (wiredBlob.ok) {
    assert.equal(wiredBlob.wire.dataUrl, undefined);
    assert.deepStrictEqual(wiredBlob.wire.blobRef, blobBacked.blobRef);
  }
});

test("toWireAttachment refuses oversized inline-only payloads cleanly", () => {
  const oversizedBytes = MAX_WIRE_INLINE_ATTACHMENT_BYTES + 1024;
  const bigB64 = Buffer.alloc(oversizedBytes, 65).toString("base64");
  const att: RowAttachment = {
    id: ATT_1,
    rowId: "row_1",
    name: "huge.bin",
    mime: "application/octet-stream",
    bytes: oversizedBytes,
    dataUrl: `data:application/octet-stream;base64,${bigB64}`,
    caption: "",
    addedAt: "2026-12-16T00:00:00.000Z",
    addedBy: "carol@example.com",
  };
  const res = toWireAttachment(att);
  assert.equal(res.ok, false);
  if (!res.ok) assert.match(res.reason, /blobRef/);
});

test("diffAttachments and applyAttachmentChange converge across add, rename, and remove", () => {
  const a1: RowAttachment = {
    id: ATT_1,
    rowId: "row_1",
    name: "schedule-notes.txt",
    mime: "text/plain",
    bytes: 5,
    dataUrl: "data:text/plain;base64,aGVsbG8=",
    caption: "Initial",
    addedAt: "2026-12-16T00:00:00.000Z",
    addedBy: "alice@example.com",
  };
  const a2: RowAttachment = {
    id: ATT_2,
    rowId: "row_1",
    name: "drawing.pdf",
    mime: "application/pdf",
    bytes: 500_000,
    blobRef: { url: "/blobs/b2", sha256: "b2" },
    caption: "",
    addedAt: "2026-12-16T00:01:00.000Z",
    addedBy: "bob@example.com",
  };
  const a1Renamed: RowAttachment = { ...a1, name: "revised-notes.txt", caption: "Rev B" };

  // Add a1 + a2
  const diff1 = diffAttachments("row_1", [], [a1, a2], { ts: 10, actor: "alice@example.com" });
  assert.equal(diff1.skipped.length, 0);
  assert.equal(diff1.ops.length, 2);
  let state: RowAttachment[] = [];
  for (const op of diff1.ops) {
    AttachmentOpSchema.parse(op);
    state = applyAttachmentChange(state, op);
  }
  assert.equal(state.length, 2);
  // Idempotent replay
  state = applyAttachmentChange(state, diff1.ops[0]!);
  assert.equal(state.length, 2);

  // Rename a1 and remove a2
  const diff2 = diffAttachments("row_1", state, [a1Renamed], { ts: 11, actor: "bob@example.com" });
  assert.deepStrictEqual(
    diff2.ops.map((o) => o.kind).sort(),
    ["attachment.remove", "attachment.rename"],
  );
  for (const op of diff2.ops) {
    state = applyAttachmentChange(state, op);
  }
  assert.equal(state.length, 1);
  assert.equal(state[0]!.name, "revised-notes.txt");
  assert.equal(state[0]!.caption, "Rev B");
});
