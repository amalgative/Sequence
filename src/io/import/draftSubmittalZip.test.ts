import { test } from "node:test";
import assert from "node:assert/strict";
import { zip } from "../export/zip";
import {
  parseDraftSubmittalZip,
  SUBMITTAL_PACKAGE_FORMAT,
  SUBMITTAL_PACKAGE_VERSION,
} from "./draftSubmittalZip";

const enc = (s: string) => new TextEncoder().encode(s);

test("parseDraftSubmittalZip reads valid Draft submittal ZIP archives cleanly", async () => {
  const manifest = {
    format: SUBMITTAL_PACKAGE_FORMAT,
    version: SUBMITTAL_PACKAGE_VERSION,
    projectName: "Canal Branch Library",
    projectNumber: "2026-104",
    generatedAt: "2026-12-24T12:00:00Z",
    counts: { levels: 2, elements: 180, views: 12, sheets: 2, specItems: 14, takeoffGrandTotal: 425000 },
  };
  const archive = zip(
    [
      { name: "manifest.json", data: enc(JSON.stringify(manifest)) },
      { name: "sheets-index.csv", data: enc('Number,Name,Viewports\nA-101,"Ground Floor Plan",2\nA-201,Elevations,4\n') },
      { name: "elements-summary.csv", data: enc("Category,Count\nWalls,64\nDoors,18\n") },
      {
        name: "submittal-log.csv",
        data: enc("Sheet,Title,Revision,Date,Status\nA-101,Permit Floor Plan,Rev 2,2026-12-20,Issued\n"),
      },
      { name: "quantity-takeoff.csv", data: enc("Item,Qty\nDrywall,1200\n") },
    ],
    1766577600000,
  );

  const parsed = await parseDraftSubmittalZip(archive);
  assert.equal(parsed.manifest.projectName, "Canal Branch Library");
  assert.equal(parsed.manifest.projectNumber, "2026-104");
  assert.equal(parsed.manifest.counts.sheets, 2);
  assert.equal(parsed.sheets.length, 2);
  assert.deepEqual(parsed.sheets[0], { number: "A-101", name: "Ground Floor Plan", viewports: 2 });
  assert.deepEqual(parsed.elementSummary, [
    { category: "Walls", count: 64 },
    { category: "Doors", count: 18 },
  ]);
  assert.deepEqual(parsed.submittalLog, [
    { id: "A-101", title: "Permit Floor Plan", revision: "Rev 2", date: "2026-12-20", status: "Issued" },
  ]);
  assert.match(parsed.quantityTakeoffCsv ?? "", /Drywall/);
  assert.deepEqual(parsed.entryNames, [
    "elements-summary.csv",
    "manifest.json",
    "quantity-takeoff.csv",
    "sheets-index.csv",
    "submittal-log.csv",
  ]);
});

test("parseDraftSubmittalZip rejects missing manifest or unsupported format/version", async () => {
  const noManifest = zip([{ name: "notes.txt", data: enc("hello") }], 1766577600000);
  await assert.rejects(() => parseDraftSubmittalZip(noManifest), /missing manifest\.json/i);

  const badFormat = zip([{ name: "manifest.json", data: enc(JSON.stringify({ format: "other", version: 1 })) }], 1766577600000);
  await assert.rejects(() => parseDraftSubmittalZip(badFormat), /unsupported submittal package format/i);

  const badVersion = zip(
    [{ name: "manifest.json", data: enc(JSON.stringify({ format: SUBMITTAL_PACKAGE_FORMAT, version: 99 })) }],
    1766577600000,
  );
  await assert.rejects(() => parseDraftSubmittalZip(badVersion), /unsupported submittal package version/i);
});
