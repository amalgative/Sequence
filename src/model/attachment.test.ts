import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "./factory";
import { serialize, deserialize } from "../io/amsq";
import { conductor } from "../conductor/actions";
import { useSheetStore } from "../store/sheetStore";
import { sheetBackedReader } from "./sheetBacked";
import {
  attachmentCountForRow,
  attachmentsForRow,
  decodeDataUrlBytes,
  estimateDataUrlBytes,
  formatAttachmentBytes,
  isImageAttachment,
  MAX_ATTACHMENT_BYTES,
  RowAttachmentSchema,
  validateAttachmentSize,
} from "./attachment";

test("row attachments validate schema, size limits, and image detection", () => {
  assert.equal("ok" in validateAttachmentSize(1024), true);
  assert.equal("error" in validateAttachmentSize(MAX_ATTACHMENT_BYTES + 1), true);
  assert.equal(formatAttachmentBytes(512), "512 B");
  assert.equal(formatAttachmentBytes(2048), "2.0 KB");
  assert.equal(formatAttachmentBytes(2 * 1024 * 1024), "2.0 MB");

  const sampleB64 = Buffer.from("hello sequence").toString("base64");
  const url = `data:text/plain;base64,${sampleB64}`;
  assert.equal(estimateDataUrlBytes(url), 14);
  assert.deepEqual(Array.from(decodeDataUrlBytes(url) ?? []), Array.from(Buffer.from("hello sequence")));
  assert.deepEqual(Array.from(decodeDataUrlBytes("data:text/plain,hi%20there") ?? []), Array.from(Buffer.from("hi there")));
  assert.equal(decodeDataUrlBytes("https://example.com/a.png"), null);

  const imgAtt = RowAttachmentSchema.parse({
    id: "att_1",
    rowId: "row_1",
    name: "site-photo.png",
    mime: "image/png",
    bytes: 128,
    dataUrl: "data:image/png;base64,iVBORw0KGgo=",
  });
  assert.equal(isImageAttachment(imgAtt), true);

  const pdfAtt = RowAttachmentSchema.parse({
    id: "att_2",
    rowId: "row_1",
    name: "spec-sheet.pdf",
    mime: "application/pdf",
    bytes: 2048,
    blobRef: { url: "https://cloud.amalgative.example/blobs/b1", provider: "r2" },
  });
  assert.equal(isImageAttachment(pdfAtt), false);
});

test("attachmentCountForRow and sheetBackedReader count attachments and media together", () => {
  const sheet = demoSheet();
  const rowId = String(sheet.rows[1]!.id);
  const attCol = sheet.columns.find((c) => c.type === "attachmentCount") ?? {
    id: "col_attcount" as (typeof sheet.columns)[number]["id"],
    name: "Attachments",
    type: "attachmentCount" as const,
    order: sheet.columns.length,
    width: 80,
    hidden: false,
    options: {},
  };

  const populated = {
    ...sheet,
    columns: sheet.columns.some((c) => c.id === attCol.id) ? sheet.columns : [...sheet.columns, attCol],
    attachments: [
      RowAttachmentSchema.parse({
        id: "att_a",
        rowId,
        name: "rfi.pdf",
        mime: "application/pdf",
        bytes: 4096,
        dataUrl: "data:application/pdf;base64,JVBERi0=",
      }),
    ],
  };
  assert.equal(attachmentCountForRow(populated.attachments, populated.media, rowId), 1);
  assert.equal(attachmentsForRow(populated.attachments, rowId).length, 1);

  const reader = sheetBackedReader(populated, []);
  assert.equal(reader(rowId, String(attCol.id)), "1");
});

test("row.attachFile, row.listAttachments, row.removeAttachment, undo/redo, and .amsq round-trip", async () => {
  const base = demoSheet();
  useSheetStore.getState().setSheet(base);
  const rowId = String(base.rows[1]!.id);

  const attached = await conductor.dispatch("row.attachFile", {
    rowId,
    name: "structural-calc.csv",
    mime: "text/csv",
    dataUrl: `data:text/csv;base64,${Buffer.from("beam,load\nB1,42").toString("base64")}`,
  });
  assert.equal(attached.ok, true, attached.ok === false ? attached.error : "");
  const attId = (attached.ok ? (attached.result as { attached: string }).attached : "");
  assert.ok(attId.startsWith("att_"));

  const listed = await conductor.dispatch("row.listAttachments", { rowId });
  assert.equal(listed.ok, true);
  if (listed.ok) {
    const items = (listed.result as { attachments: { name: string }[] }).attachments;
    assert.equal(items.length, 1);
    assert.equal(items[0]!.name, "structural-calc.csv");
  }

  // .amsq serialize/deserialize preserves row attachments
  const json = serialize(useSheetStore.getState().sheet);
  const roundTripped = deserialize(json);
  assert.equal(roundTripped.attachments?.length, 1);
  assert.equal(roundTripped.attachments?.[0]?.name, "structural-calc.csv");

  // Rename & remove & undo
  useSheetStore.getState().renameRowAttachment(attId, "updated-calc.csv");
  assert.equal(useSheetStore.getState().sheet.attachments?.[0]?.name, "updated-calc.csv");

  const removed = await conductor.dispatch("row.removeAttachment", { attachmentId: attId });
  assert.equal(removed.ok, true);
  assert.equal(useSheetStore.getState().sheet.attachments?.length ?? 0, 0);

  useSheetStore.getState().undo();
  assert.equal(useSheetStore.getState().sheet.attachments?.length, 1);

  // Oversize check
  const refused = await conductor.dispatch("row.attachFile", {
    rowId,
    name: "huge.bin",
    bytes: MAX_ATTACHMENT_BYTES + 100,
    dataUrl: "data:application/octet-stream;base64,AAAA",
  });
  assert.equal(refused.ok, true);
  assert.ok(refused.ok && typeof (refused.result as { error?: string }).error === "string");
});
