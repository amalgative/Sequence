import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { conductor } from "./conductor/actions";
import { computeDaysOfCover } from "./engine/interopBridge";
import { scheduleSheet } from "./engine/bridge";
import { zip } from "./io/export/zip";
import { parseRecordJobPacketZip } from "./io/import/recordJobPacket";
import { demoSheet } from "./model/factory";
import { siblingPath } from "./model/siblingRepo";
import { useSheetStore } from "./store/sheetStore";

const store = () => useSheetStore.getState();

const call = async (name: string, params: Record<string, unknown> = {}) => {
  const r = await conductor.dispatch(name, params);
  assert.ok(r.ok, `${name} failed: ${!r.ok && r.error}`);
  return r.result as Record<string, unknown> & { error?: string };
};

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

const RECORD_TEMPLATE_LIB_PATH = siblingPath("Record/src/app/templateLibrary.ts");

function makeSampleRecordPacketZip(): Uint8Array {
  const enc = new TextEncoder();
  const manifest = [
    "Amalgative Record — Job Packet",
    "Job: Canal Library Remodel (job-canal-01)",
    "Generated: 2026-12-30T09:15:00.000Z",
    "Rendered: 2 of 3 cached templates",
    "",
    "== Rendered ==",
    "  + AMG-101 (12 slots/cells)",
    "  + AMG-707 (18 slots/cells)",
    "",
    "== Skipped (missing facts or subject) ==",
    "  - AMG-404: missing statutory notice date",
    "",
  ].join("\n");

  return zip(
    [
      { name: "AMG-101 — Owner Contractor Agreement — filled.docx", data: enc.encode("PK-DOCX-101") },
      { name: "AMG-707 — Payment Application — filled.docx", data: enc.encode("PK-DOCX-707") },
      { name: "MANIFEST.txt", data: enc.encode(manifest) },
    ],
    0,
  );
}

describe("Amalgative Record 1-click Job Packet (.zip) import & drift guard", () => {
  beforeEach(() => {
    store().setSheet(demoSheet());
  });

  it("rejects non-Record ZIP archives cleanly", async () => {
    const badZip = zip([{ name: "readme.txt", data: new TextEncoder().encode("not a packet") }], 0);
    const parsed = await parseRecordJobPacketZip(toBase64(badZip));
    assert.equal(parsed.ok, false);
  });

  it("imports Record Job Packet ZIP idempotently with deep links, attachments, and days-of-cover", async () => {
    const b64 = toBase64(makeSampleRecordPacketZip());
    const first = await call("interop.importRecordJobPacketZip", {
      base64: b64,
      fileName: "record-packet-canal-library-2026-12-30.zip",
    });

    assert.equal(first.jobId, "job-canal-01");
    assert.equal(first.jobLabel, "Canal Library Remodel");
    assert.equal(first.imported, 2);
    assert.equal(first.updated, 0);
    assert.equal(first.attachmentsAdded, 2);
    assert.equal((first.skipped as unknown[]).length, 1);

    const allLinks = Object.values(store().sheet.documentLinks ?? {}).flat();
    const link707 = allLinks.find((l) => l.recordDocumentId === "record-packet:job-canal-01:AMG-707");
    assert.ok(link707, "expected AMG-707 DocumentLink with recordDocumentId provenance");
    assert.equal(link707!.issuedDate, "2026-12-30");
    assert.equal(link707!.revision, "18 slots/cells");
    assert.equal(link707!.url, "amalgative-record://open?job=job-canal-01&form=AMG-707");

    const derived = scheduleSheet(store().sheet);
    const cover = computeDaysOfCover(store().sheet, derived, "2026-12-30");
    const cov707 = cover.find((c) => c.recordDocumentId === "record-packet:job-canal-01:AMG-707");
    assert.ok(cov707 && cov707.status !== "plainUrl", "packet links carry recordDocumentId and participate in days-of-cover");

    // Re-importing updates in place without duplicating links or attachments.
    const second = await call("interop.importRecordJobPacketZip", { base64: b64 });
    assert.equal(second.imported, 0);
    assert.equal(second.updated, 2);
    assert.equal(second.attachmentsAdded, 0);
    assert.equal(Object.values(store().sheet.documentLinks ?? {}).flat().length, allLinks.length);
  });

  it("matches sibling Amalgative Record renderJobPacket MANIFEST.txt format strings (zero drift)", (t) => {
    if (!existsSync(RECORD_TEMPLATE_LIB_PATH)) {
      t.skip(`Sibling Record checkout not present at ${RECORD_TEMPLATE_LIB_PATH}`);
      return;
    }
    const src = readFileSync(RECORD_TEMPLATE_LIB_PATH, "utf8");
    assert.ok(src.includes("Amalgative Record — Job Packet"), "Record renderJobPacket header drifted");
    assert.ok(src.includes("Job: ${jobLabel} (${job})"), "Record Job line format drifted");
    assert.ok(src.includes("Generated: ${new Date().toISOString()}"), "Record Generated line format drifted");
    assert.ok(src.includes("'== Rendered =='"), "Record Rendered section header drifted");
    assert.ok(src.includes("'== Skipped (missing facts or subject) =='"), "Record Skipped section header drifted");
    assert.ok(src.includes("'MANIFEST.txt'"), "Record MANIFEST.txt entry name drifted");
  });
});
