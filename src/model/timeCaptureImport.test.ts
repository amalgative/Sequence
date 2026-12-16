import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTimeCaptureInput } from "./timeCaptureImport";
import { demoSheet } from "./factory";

test("parseTimeCaptureInput parses canonical JSON payloads and splits matched vs unmatched rowIds", () => {
  const sheet = demoSheet();
  const target = sheet.rows[0]!;
  const res = parseTimeCaptureInput(
    JSON.stringify({
      schemaVersion: 1,
      source: "record",
      project: "Demo",
      entries: [
        { rowId: target.id, approvedHours: 16, period: "2026-W03" },
        { rowId: "missing-row", approvedHours: 8, period: "2026-W03" },
      ],
    }),
    sheet,
  );
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.payload.entries.length, 1);
  assert.equal(res.payload.entries[0]!.rowId, target.id);
  assert.equal(res.payload.entries[0]!.approvedHours, 16);
  assert.deepEqual(res.unmatched, ["missing-row"]);
});

test("parseTimeCaptureInput parses CSV by taskName (case-insensitive) and optional cost", () => {
  const sheet = demoSheet();
  const textCol = sheet.columns.find((c) => c.type === "text")!;
  const row = sheet.rows.find((r) => typeof r.cells[textCol.id] === "string" && String(r.cells[textCol.id]).trim())!;
  const taskName = String(row.cells[textCol.id]);

  const res = parseTimeCaptureInput(
    `taskName,approvedHours,period,actualCost\n"${taskName.toLowerCase()}",24,2026-W04,1200\n"Nonexistent Task",4,2026-W04,200\n`,
    sheet,
  );
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.payload.entries.length, 1);
  assert.equal(res.payload.entries[0]!.rowId, row.id);
  assert.equal(res.payload.entries[0]!.approvedHours, 24);
  assert.equal(res.payload.entries[0]!.actualCost, 1200);
  assert.deepEqual(res.unmatched, ["Nonexistent Task"]);
});

test("parseTimeCaptureInput refuses malformed CSV headers and negative hours", () => {
  const sheet = demoSheet();
  const badCsv = parseTimeCaptureInput("colA,colB\n1,2", sheet);
  assert.equal(badCsv.ok, false);

  const neg = parseTimeCaptureInput(
    JSON.stringify([{ rowId: sheet.rows[0]!.id, approvedHours: -5 }]),
    sheet,
  );
  assert.equal(neg.ok, false);

  const singleLine = parseTimeCaptureInput("taskName,approvedHours", sheet);
  assert.equal(singleLine.ok, false);

  const anonUnmatched = parseTimeCaptureInput(JSON.stringify([{ approvedHours: 4 }]), sheet);
  assert.equal(anonUnmatched.ok, true);
  if (anonUnmatched.ok) assert.deepEqual(anonUnmatched.unmatched, ["row 1"]);
});
