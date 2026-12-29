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

test("parseTimeCaptureInput unwraps SequenceExportBundle JSON and resolves cost-code rowIds", () => {
  const sheet = demoSheet();
  const costColId = "col_costcode_test" as typeof sheet.columns[number]["id"];
  const parentIds = new Set(sheet.rows.map((r) => r.parentId).filter(Boolean));
  const leaves = sheet.rows.filter((r) => !parentIds.has(r.id)).slice(0, 2);
  const augmented = {
    ...sheet,
    columns: [
      ...sheet.columns,
      { id: costColId, name: "Cost code", type: "text" as const, options: {} },
    ],
    rows: sheet.rows.map((r) =>
      r.id === leaves[0]!.id || r.id === leaves[1]!.id
        ? { ...r, cells: { ...r.cells, [costColId]: "03-300" } }
        : r,
    ),
  };

  const bundle = {
    schemaVersion: 1,
    source: "record",
    job: "job_1",
    projectName: "Canal Library",
    approvedHours: {
      schemaVersion: 1,
      source: "record",
      project: "Canal Library",
      entries: [
        { rowId: "03-300", approvedHours: 16, period: "2026-12", actualCost: 1600 },
        { rowId: "99-999", approvedHours: 4, period: "2026-12" },
      ],
    },
    delays: [],
    costSummary: [],
    documentLinks: [],
  };

  const res = parseTimeCaptureInput(JSON.stringify(bundle), augmented);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.payload.entries.length, 2);
  assert.equal(res.payload.entries[0]!.approvedHours, 8);
  assert.equal(res.payload.entries[1]!.approvedHours, 8);
  assert.equal(res.payload.entries[0]!.actualCost, 800);
  assert.deepEqual(res.unmatched, ["99-999"]);
});

test("parseTimeCaptureInput rejects invalid approvedHours, actualCost, short CSV, and missing required CSV headers", () => {
  const sheet = demoSheet();
  const target = sheet.rows[0]!;
  assert.equal(
    parseTimeCaptureInput(JSON.stringify([{ rowId: target.id, approvedHours: -5, period: "2026-W01" }]), sheet).ok,
    false,
  );
  assert.equal(
    parseTimeCaptureInput(JSON.stringify([{ rowId: target.id, approvedHours: 4, actualCost: -10, period: "2026-W01" }]), sheet).ok,
    false,
  );
  assert.equal(
    parseTimeCaptureInput(JSON.stringify({ wrong: true }), sheet).ok,
    false,
  );
  assert.equal(parseTimeCaptureInput("rowId,hours", sheet).ok, false);
  assert.equal(parseTimeCaptureInput("notes,other\nfoo,bar", sheet).ok, false);

  // Quoted CSV with escaped double quote inside task name
  const nameCol = sheet.columns[0]!;
  const quoted = {
    ...sheet,
    rows: sheet.rows.map((r, i) => (i === 0 ? { ...r, cells: { ...r.cells, [nameCol.id]: 'Pour "West" Slab' } } : r)),
  };
  const csvRes = parseTimeCaptureInput('task,hours,period\n"Pour ""West"" Slab",6,2026-W05', quoted);
  assert.equal(csvRes.ok, true);
  if (csvRes.ok) {
    assert.equal(csvRes.payload.entries[0]!.approvedHours, 6);
    assert.equal(csvRes.payload.entries[0]!.period, "2026-W05");
  }
});
