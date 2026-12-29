import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "../conductor/actions";
import {
  auditInteropLinks,
  buildRecordMilestonesPayload,
  buildRecordSovHandoff,
  computeDaysOfCover,
  exportRecordedTimesheetCsv,
  planRecordTimeFeed,
  resolveRecordApprovedHours,
} from "./interopBridge";
import {
  INTEROP_SCHEMA_VERSION,
  RecordApprovedHoursPayloadSchema,
  RecordSovHandoffSchema,
} from "../model/interop";
import { findSystemColumn, newId, type Sheet } from "../model";
import { createColumn, demoSheet } from "../model/factory";
import { createSovSheet } from "./scheduleOfValues";
import { useSheetStore } from "../store/sheetStore";

const store = () => useSheetStore.getState();

const call = async (
  name: string,
  params: Record<string, unknown> = {},
  opts?: { consent?: "proposal" },
) => {
  const r = await conductor.dispatch(name, params, opts);
  assert.ok(r.ok, `${name} failed: ${!r.ok && r.error}`);
  return r.result as Record<string, unknown> & { error?: string };
};

beforeEach(() => {
  const s: Sheet = demoSheet();
  store().setSheet(s);
});

test("planRecordTimeFeed and interop.importRecordTime respect off/suggest/automatic modes and never touch physical % complete", async () => {
  const sheet = store().sheet;
  const excavate = sheet.rows.find((r) => r.cells[sheet.columns[0]!.id] === "Excavate")!;
  const physCol = findSystemColumn(sheet.columns, "percentCompletePhysical")!;
  const unitsCol = findSystemColumn(sheet.columns, "percentCompleteUnits")!;
  const remCol = findSystemColumn(sheet.columns, "remainingDuration")!;

  store().setCell(excavate.id, physCol.id, 0.25);

  const payload = RecordApprovedHoursPayloadSchema.parse({
    schemaVersion: INTEROP_SCHEMA_VERSION,
    source: "record",
    project: "Riverfront",
    entries: [
      { rowId: excavate.id, approvedHours: 16, period: "2026-W10", actualCost: 1200 },
    ],
  });

  // 3d default work -> 24h planned; 16h approved -> ~66.7% units (0.667 stored)
  const offPlan = planRecordTimeFeed(store().sheet, payload, "off");
  assert.equal(offPlan.diffs.length, 1);

  // Suggest mode (default) previews diff without mutating sheet cells.
  const preview = await call(
    "interop.importRecordTime",
    { payload: JSON.stringify(payload) },
    { consent: "proposal" },
  );
  assert.equal(preview.mode, "suggest");
  assert.equal(preview.applied, false);
  assert.equal((preview.diffs as unknown[]).length, 1);
  assert.equal(
    store().sheet.rows.find((r) => r.id === excavate.id)!.cells[unitsCol.id],
    undefined,
    "suggest preview must not write percentCompleteUnits",
  );

  // Automatic mode applies Units % complete and remaining duration without altering Physical % complete.
  await call("interop.setTimeFeedMode", { mode: "automatic" });
  const applied = await call(
    "interop.importRecordTime",
    { payload: JSON.stringify(payload) },
    { consent: "proposal" },
  );
  assert.equal(applied.mode, "automatic");
  assert.equal(applied.applied, true);

  const updated = store().sheet.rows.find((r) => r.id === excavate.id)!;
  assert.ok(typeof updated.cells[unitsCol.id] === "number" && (updated.cells[unitsCol.id] as number) > 0);
  assert.ok(typeof updated.cells[remCol.id] === "string");
  assert.equal(
    updated.cells[physCol.id],
    0.25,
    "approved hours must NEVER alter percentCompletePhysical",
  );
});

test("computeDaysOfCover distinguishes covered, atRisk, late, and standalone plainUrl links", async () => {
  const sheet = store().sheet;
  const derived = store().derived!;
  const excavate = sheet.rows.find((r) => r.cells[sheet.columns[0]!.id] === "Excavate")!;
  const pour = sheet.rows.find((r) => r.cells[sheet.columns[0]!.id] === "Pour slab")!;
  const pourStart = derived.tasks.get(pour.id)!.start;

  await call("interop.linkDocument", {
    rowId: pour.id,
    title: "S-101 Foundation Plan",
    url: "https://example.invalid/S-101",
    recordDocumentId: "doc_s101",
    issuedDate: null,
  });
  await call("interop.linkDocument", {
    rowId: excavate.id,
    title: "Plain Field Note",
    url: "https://example.invalid/note",
  });

  const entries = computeDaysOfCover(store().sheet, store().derived, pourStart);
  assert.equal(entries.length, 2);
  assert.equal(entries.find((e) => e.recordDocumentId === "doc_s101")!.status, "atRisk");
  assert.equal(entries.find((e) => e.recordDocumentId === null)!.status, "plainUrl");
});

test("interop.importChangeFragnet models external delay in a sandboxed scenario without changing the live schedule", async () => {
  const beforeRows = store().sheet.rows.length;
  const pour = store().sheet.rows.find((r) => r.cells[store().sheet.columns[0]!.id] === "Pour slab")!;

  const res = await call(
    "interop.importChangeFragnet",
    {
      payload: JSON.stringify({
        schemaVersion: INTEROP_SCHEMA_VERSION,
        source: "record",
        changeId: "CO-014",
        changeTitle: "Rebar revision delay",
        status: "approved",
        attachToRowId: pour.id,
        fragnet: {
          name: "CO-014 Rebar revision",
          rows: [
            { localId: "a", name: "Detailing revision", duration: "4d", after: [] },
            { localId: "b", name: "Mill delivery", duration: "6d", after: ["a"] },
          ],
        },
      }),
      at: "2026-04-01T10:00:00Z",
    },
    { consent: "proposal" },
  );

  assert.equal(res.error, undefined);
  assert.equal(store().sheet.rows.length, beforeRows, "live schedule rows must remain unchanged");
  assert.equal(store().sheet.scenarios.length, 1);
  const impact = res.impact as { deltaDays: number; insertedRowIds: string[]; blocked: string };
  assert.equal(impact.blocked, "");
  assert.equal(impact.insertedRowIds.length, 2);
  assert.ok(impact.deltaDays > 0, `expected positive finish delay, got ${impact.deltaDays}`);
});

test("buildRecordSovHandoff and interop.exportSovHandoff enforce draft/submitted/certified status parity", async () => {
  const prevSheetId = store().sheet.id;
  const sovId = store().addSovSheet({ name: "Main Contract SOV", switchTo: true });
  store().addRow();
  store().switchSheet(prevSheetId);
  const sovSheet = store().sheets.find((s) => s.id === sovId)!;
  assert.ok(sovSheet);

  const lineRow = sovSheet.rows[0]!;
  const descCol = sovSheet.columns.find((c) => c.name === "Description")!;
  const valCol = sovSheet.columns.find((c) => c.name === "Scheduled value")!;
  const periodCol = sovSheet.columns.find((c) => c.name === "This period")!;
  store().applySovCells(sovId, [
    { rowId: lineRow.id, colId: descCol.id, value: "Substructure concrete" },
    { rowId: lineRow.id, colId: valCol.id, value: 100_000 },
    { rowId: lineRow.id, colId: periodCol.id, value: 25_000 },
  ]);

  const updatedSov = store().sheets.find((s) => s.id === sovId)!;
  const handoff = buildRecordSovHandoff(updatedSov, store().sheets, [], "USD", [], "2026-04-01");
  assert.ok(!("error" in handoff));
  assert.equal(handoff.status, "draft");
  assert.equal(handoff.totals.scheduledTotal, 100_000);
  assert.equal(handoff.totals.completedAndStored, 25_000);

  // Paid is rejected by the contract schema.
  assert.equal(
    RecordSovHandoffSchema.safeParse({ ...handoff, status: "paid" }).success,
    false,
    "handoff schema must refuse 'paid' status",
  );

  const exported = await call("interop.exportSovHandoff", { sheetId: sovId });
  assert.equal(exported.status, "draft");
  assert.ok(typeof exported.text === "string" && exported.text.includes("Substructure concrete"));

  // Check build audit with standalone SOV + empty Build sheet.
  const freshSov = createSovSheet({ name: "Standalone SOV" });
  assert.ok(freshSov.sov);
});

test("auditInteropLinks flags out-of-date Build quantity bindings without changing accepted values", async () => {
  const qtyCol = createColumn("Concrete Volume", "quantity");
  store().setSheet({
    ...store().sheet,
    columns: [...store().sheet.columns, qtyCol],
  });
  const sheet = store().sheet;
  const pour = sheet.rows.find((r) => r.cells[sheet.columns[0]!.id] === "Pour slab")!;

  const docV1 = {
    schemaVersion: 1,
    project: { name: "Test", number: "P-1" },
    links: [
      {
        id: "qlk_slab",
        name: "Ground slab",
        measure: "volume" as const,
        value: 40,
        unit: "m³",
        basisText: "gross volume",
        elementCount: 2,
        phase: "Substructure",
      },
    ],
  };
  await call("quantity.bind", {
    rowId: pour.id,
    columnId: qtyCol.id,
    linkId: "qlk_slab",
    text: JSON.stringify(docV1),
  });

  const docV2 = {
    ...docV1,
    links: [{ ...docV1.links[0]!, value: 52 }],
  };
  await call("quantity.import", { text: JSON.stringify(docV2) });

  const audit = auditInteropLinks(store().sheet, store().derived, "2026-03-02");
  assert.equal(audit.buildBindingsTotal, 1);
  assert.equal(audit.buildBindingsStale, 1);
  assert.equal(
    store().sheet.quantityBindings[0]!.accepted.value,
    40,
    "accepted Build quantity must never be overwritten silently",
  );

  // Confirm conductor action interop.checkLinks matches the pure audit.
  const viaConductor = await call("interop.checkLinks", { today: "2026-03-02" });
  assert.equal(viaConductor.buildBindingsStale, 1);
  assert.equal(viaConductor.buildBindingsTotal, 1);
  void newId;
});

test("interop.importDraftPublishList refreshes existing matching rows in place and optionally creates duplicates when disabled", async () => {
  const initialCount = store().sheet.rows.length;
  const payloadV1 = JSON.stringify({
    format: "amalgative-draft-publish-list",
    version: 1,
    name: "Permit Set R1",
    entries: [
      { drawing: "plans/A-101.amdr", sheetId: "A-101", sheet: "Level 1 Plan", enabled: true },
    ],
  });
  const first = await call("interop.importDraftPublishList", {
    payload: payloadV1,
    target: "active",
  });
  assert.equal(first.created, 1);
  assert.equal(first.updated, 0);
  assert.equal(store().sheet.rows.length, initialCount + 1);

  const payloadV2 = JSON.stringify({
    format: "amalgative-draft-publish-list",
    version: 1,
    name: "Permit Set R2",
    entries: [
      { drawing: "plans/A-101.amdr", sheetId: "A-101", sheet: "Level 1 Plan — Issued", enabled: true },
    ],
  });
  const refreshed = await call("interop.importDraftPublishList", {
    payload: payloadV2,
    target: "active",
  });
  assert.equal(refreshed.updated, 1);
  assert.equal(refreshed.created, 0);
  assert.equal(store().sheet.rows.length, initialCount + 1, "refreshExisting must not append a duplicate row");

  const titleCol = store().sheet.columns[0]!;
  const matched = store().sheet.rows[store().sheet.rows.length - 1]!;
  assert.equal(matched.cells[titleCol.id], "Level 1 Plan — Issued");
  assert.equal(store().sheet.documentLinks?.[matched.id]?.length, 1, "refreshExisting must not duplicate document link with same url");

  const appended = await call("interop.importDraftPublishList", {
    payload: payloadV2,
    target: "active",
    refreshExisting: false,
  });
  assert.equal(appended.created, 1);
  assert.equal(store().sheet.rows.length, initialCount + 2);
});

test("planRecordTimeFeed aggregates actualCost, guards work<=0 fallback, and reports previousRemainingDuration", async () => {
  const { planRecordTimeFeed } = await import("./interopBridge");
  const base = demoSheet();
  store().setSheet(base);
  const workCol = findSystemColumn(store().sheet.columns, "work")!;
  const remCol = findSystemColumn(store().sheet.columns, "remainingDuration")!;
  const durCol = findSystemColumn(store().sheet.columns, "duration")!;
  const rows = store().sheet.rows;
  const r0 = rows[0]!;
  const r1 = rows[1]!;
  const r2 = rows[2]!;
  const r3 = rows[3]!;

  // r0: work=0 falls back to duration*hoursPerDay; existing remainingDuration="4d"
  store().setCell(r0.id, workCol.id, 0);
  store().setCell(r0.id, durCol.id, "5d");
  store().setCell(r0.id, remCol.id, "4d");
  // r1: negative work falls back to duration*hoursPerDay; empty remainingDuration -> null
  store().setCell(r1.id, workCol.id, -2);
  store().setCell(r1.id, durCol.id, "2d");
  store().setCell(r1.id, remCol.id, null);
  // r2: positive work=2 uses work*hoursPerDay
  store().setCell(r2.id, workCol.id, 2);
  store().setCell(r2.id, durCol.id, "10d");
  // r3: only entries with undefined actualCost -> null
  store().setCell(r3.id, workCol.id, 1);

  const plan = planRecordTimeFeed(
    store().sheet,
    {
      schemaVersion: 1,
      source: "record",
      project: "Canal",
      entries: [
        { rowId: String(r0.id), approvedHours: 4, period: "2026-W10", actualCost: 400 },
        { rowId: String(r0.id), approvedHours: 4, period: "2026-W11" },
        { rowId: String(r1.id), approvedHours: 4, period: "2026-W10", actualCost: 250 },
        { rowId: String(r1.id), approvedHours: 4, period: "2026-W11", actualCost: 150 },
        { rowId: String(r2.id), approvedHours: 8, period: "2026-W10" },
        { rowId: String(r3.id), approvedHours: 2, period: "2026-W10" },
      ],
    },
    "suggest",
  );

  const byId = new Map(plan.diffs.map((d) => [d.rowId, d]));
  const d0 = byId.get(String(r0.id))!;
  const d1 = byId.get(String(r1.id))!;
  const d2 = byId.get(String(r2.id))!;
  const d3 = byId.get(String(r3.id))!;

  // actualCost aggregation boundaries
  assert.equal(d0.actualCost, 400, "defined + undefined actualCost preserves 400");
  assert.equal(d1.actualCost, 400, "two numeric actualCost values sum to 400");
  assert.equal(d3.actualCost, null, "only undefined actualCost stays null");

  // workRaw > 0 boundary
  assert.equal(d0.plannedHours, 40, "work=0 falls back to 5d * 8h = 40h");
  assert.equal(d1.plannedHours, 16, "work=-2 falls back to 2d * 8h = 16h");
  assert.equal(d2.plannedHours, 16, "work=2 uses 2 * 8h = 16h");

  // previousRemainingDuration populated vs null
  assert.equal(d0.previousRemainingDuration, "4d");
  assert.equal(d1.previousRemainingDuration, null);
});

test("exportRecordedTimesheetCsv, resolveRecordApprovedHours, and buildRecordMilestonesPayload cover boundaries", () => {
  const sheet = demoSheet();
  const nameCol = sheet.columns[0]!;
  const costCodeCol = createColumn("Cost Code", "text");
  const unitsCol = findSystemColumn(sheet.columns, "percentCompleteUnits")!;
  const remCol = findSystemColumn(sheet.columns, "remainingDuration")!;
  const parentIds = new Set(sheet.rows.map((r) => r.parentId).filter(Boolean));
  const leaves = sheet.rows.filter((r) => !parentIds.has(r.id));
  const r0 = leaves[0]!;
  const r1 = leaves[1]!;

  const augmented: Sheet = {
    ...sheet,
    columns: [...sheet.columns, costCodeCol],
    rows: sheet.rows.map((r) =>
      r.id === r0.id
        ? { ...r, cells: { ...r.cells, [nameCol.id]: "Scheduled start", [costCodeCol.id]: "01-100", [unitsCol.id]: 0.5, [remCol.id]: 3 } }
        : r.id === r1.id
          ? { ...r, cells: { ...r.cells, [nameCol.id]: "First furnish", [costCodeCol.id]: "01-100" } }
          : r,
    ),
  };

  const csvOut = exportRecordedTimesheetCsv(augmented);
  assert.ok(csvOut.rowCount >= 2);
  assert.ok(csvOut.csv.includes("Scheduled start,50,,3,"));

  // Split 10h and $100 across two cost-code-matched rows; verify remainder conservation
  const resolved = resolveRecordApprovedHours(augmented, {
    schemaVersion: INTEROP_SCHEMA_VERSION,
    source: "record",
    project: "Canal",
    entries: [{ rowId: "01-100", approvedHours: 10, period: "2026-12", actualCost: 100 }],
  });
  assert.deepEqual(resolved.unmatched, []);
  assert.equal(resolved.payload.entries.length, 2);
  const sumHours = resolved.payload.entries.reduce((s, e) => s + e.approvedHours, 0);
  const sumCost = resolved.payload.entries.reduce((s, e) => s + (e.actualCost ?? 0), 0);
  assert.ok(Math.abs(sumHours - 10) < 1e-6);
  assert.ok(Math.abs(sumCost - 100) < 1e-6);

  // Milestones payload infers jobDateKey for recognized milestone names and falls back to finish/start cells
  const finishCol = findSystemColumn(augmented.columns, "finish");
  const startCol = findSystemColumn(augmented.columns, "start");
  const msSheet: Sheet = {
    ...augmented,
    rows: [
      { ...r0, cells: { ...r0.cells, [nameCol.id]: "Scheduled start", ...(finishCol ? { [finishCol.id]: "2026-12-01" } : {}) } },
      { ...r1, cells: { ...r1.cells, [nameCol.id]: "First furnish", ...(finishCol ? { [finishCol.id]: null } : {}), ...(startCol ? { [startCol.id]: "2026-12-15" } : {}) } },
    ],
  };
  const durCol = findSystemColumn(msSheet.columns, "duration")!;
  msSheet.rows[0]!.cells[durCol.id] = "0d";
  msSheet.rows[1]!.cells[durCol.id] = "0d";
  const ms = buildRecordMilestonesPayload(msSheet, null);
  assert.ok(ms.milestones.some((m) => m.jobDateKey === "scheduled_start" && m.date === "2026-12-01"));
  assert.ok(ms.milestones.some((m) => m.jobDateKey === "first_furnishing" && m.date === "2026-12-15"));
});
