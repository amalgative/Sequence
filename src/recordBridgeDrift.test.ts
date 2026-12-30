import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { conductor } from "./conductor/actions";
import {
  DocumentLinkSchema,
  INTEROP_SCHEMA_VERSION,
  RECORD_SOV_HANDOFF_STATUSES,
  RecordApprovedHoursEntrySchema,
  RecordApprovedHoursPayloadSchema,
  RecordSovHandoffLineSchema,
  RecordSovHandoffSchema,
  SequenceExportBundleSchema,
} from "./model/interop";
import { findSystemColumn, type Sheet } from "./model";
import { demoSheet } from "./model/factory";
import { siblingPath } from "./model/siblingRepo";
import { useSheetStore } from "./store/sheetStore";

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

const RECORD_BRIDGE_PATH = siblingPath("Record/src/ipc/sequence-bridge.ts");

function sortedKeys(schema: { shape: Record<string, unknown> }): string[] {
  return Object.keys(schema.shape).sort();
}

describe("Record live interop bridge (Sequence side)", () => {
  beforeEach(() => {
    const s: Sheet = demoSheet();
    store().setSheet(s);
  });

  it("imports a SequenceExportBundle: Units % only, links docs, queues delays, locks read-only cost columns", async () => {
    const sheet = store().sheet;
    const costColId = store().addColumn("Cost code", "text")!;
    const excavate = sheet.rows.find((r) => r.cells[sheet.columns[0]!.id] === "Excavate")!;
    const physCol = findSystemColumn(store().sheet.columns, "percentCompletePhysical")!;
    const unitsCol = findSystemColumn(store().sheet.columns, "percentCompleteUnits")!;
    const durCol = findSystemColumn(store().sheet.columns, "duration")!;
    const origDur = excavate.cells[durCol.id];

    store().setCell(excavate.id, costColId, "02-300");
    store().setCell(excavate.id, physCol.id, 0.3);

    const bundle = SequenceExportBundleSchema.parse({
      schemaVersion: INTEROP_SCHEMA_VERSION,
      source: "record",
      job: "job_canal",
      projectName: "Canal Branch Library",
      approvedHours: {
        schemaVersion: INTEROP_SCHEMA_VERSION,
        source: "record",
        project: "Canal Branch Library",
        entries: [{ rowId: "02-300", approvedHours: 12, period: "2026-12", actualCost: 1440 }],
      },
      delays: [
        {
          recordId: "rec_log_1",
          date: "2026-12-10",
          delays: "Concrete pump breakdown delayed slab pour 4h",
          weather: "Clear, 68F",
        },
      ],
      costSummary: [
        { code: "02-300", name: "Earthwork", budget: 25000, committed: 18000, actual: 1440 },
      ],
      documentLinks: [
        {
          id: "rec-sheet-s1",
          title: "S-101 — Foundation Plan",
          url: "",
          recordDocumentId: "doc_s101",
          issuedDate: "2026-12-01",
          revision: "B",
        },
      ],
    });

    // Preview mode must not write Units % Complete
    const preview = await call(
      "interop.importRecordBundle",
      { payload: JSON.stringify(bundle), applyHours: false },
      { consent: "proposal" },
    );
    assert.equal(preview.hoursApplied, false);
    assert.equal(preview.documentsLinked, 1);
    assert.equal(preview.delaysQueued, 1);
    assert.equal(preview.costCodesMatched, 1);
    assert.equal(
      store().sheet.rows.find((r) => r.id === excavate.id)!.cells[unitsCol.id],
      undefined,
    );

    // Applying approved hours writes Units % Complete and NEVER Physical % Complete or duration
    const applied = await call(
      "interop.importRecordBundle",
      { payload: JSON.stringify(bundle), applyHours: true },
      { consent: "proposal" },
    );
    assert.equal(applied.hoursApplied, true);
    assert.equal(applied.hoursUpdatedRows, 1);
    assert.equal(applied.documentsUpdated, 1);
    assert.equal(applied.delaysQueued, 1);

    const updated = store().sheet.rows.find((r) => r.id === excavate.id)!;
    assert.ok(typeof updated.cells[unitsCol.id] === "number" && (updated.cells[unitsCol.id] as number) > 0);
    assert.equal(updated.cells[physCol.id], 0.3, "Physical % Complete must stay untouched");
    assert.equal(updated.cells[durCol.id], origDur, "Queued delays must NEVER alter durations");

    // Read-only cost columns are locked and tagged as Record references
    const budgetCol = store().sheet.columns.find((c) => c.name === "Record Budget")!;
    const committedCol = store().sheet.columns.find((c) => c.name === "Record Committed")!;
    const actualCol = store().sheet.columns.find((c) => c.name === "Record Actual")!;
    assert.equal(budgetCol.locked, true);
    assert.equal(budgetCol.options.readOnlyReference, true);
    assert.equal(updated.cells[budgetCol.id], 25000);
    assert.equal(updated.cells[committedCol.id], 18000);
    assert.equal(updated.cells[actualCol.id], 1440);

    // Review queue status transitions work without altering schedule tasks
    assert.equal(store().sheet.recordDelays?.length, 1);
    assert.equal(store().sheet.recordDelays?.[0]!.status, "pending");
    await call("interop.updateRecordDelayStatus", {
      recordId: "rec_log_1",
      status: "reviewed",
      note: "Logged for TIA review",
    });
    assert.equal(store().sheet.recordDelays?.[0]!.status, "reviewed");
    assert.equal(store().sheet.recordDelays?.[0]!.note, "Logged for TIA review");
  });

  it("exports Record milestones matching the { milestones: [...] } proposal contract", async () => {
    const sheet = store().sheet;
    const titleCol = sheet.columns[0]!;
    const durCol = findSystemColumn(sheet.columns, "duration")!;
    const msRow = store().addRow();
    store().setCell(msRow, titleCol.id, "Substantial Completion");
    store().setCell(msRow, durCol.id, "0d");

    const res = await call("interop.exportRecordMilestones", {});
    const payload = res.payload as {
      schemaVersion: number;
      source: string;
      milestones: { id: string; name: string; date: string; jobDateKey?: string }[];
    };
    assert.equal(payload.schemaVersion, INTEROP_SCHEMA_VERSION);
    assert.equal(payload.source, "sequence");
    const sc = payload.milestones.find((m) => m.id === msRow);
    assert.ok(sc, "expected Substantial Completion milestone in export");
    assert.equal(sc.jobDateKey, "substantial_completion");
    assert.match(sc.date, /^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("Cross-repo schema drift & live round-trip vs Amalgative Record", () => {
  beforeEach(() => {
    const s: Sheet = demoSheet();
    store().setSheet(s);
  });

  it("matches Record sequence-bridge.ts schemas, constants, and round-trips live payloads", async (t) => {
    if (!existsSync(RECORD_BRIDGE_PATH)) {
      t.skip(`Amalgative Record bridge not present at ${RECORD_BRIDGE_PATH}`);
      return;
    }

    const rec = await import(pathToFileURL(RECORD_BRIDGE_PATH).href);

    // 1. Constant & Zod key-set parity
    assert.equal(INTEROP_SCHEMA_VERSION, rec.INTEROP_SCHEMA_VERSION);
    assert.deepEqual([...RECORD_SOV_HANDOFF_STATUSES], [...rec.RECORD_SOV_HANDOFF_STATUSES]);
    assert.deepEqual(
      sortedKeys(RecordApprovedHoursEntrySchema),
      sortedKeys(rec.RecordApprovedHoursEntrySchema),
    );
    assert.deepEqual(
      sortedKeys(RecordApprovedHoursPayloadSchema),
      sortedKeys(rec.RecordApprovedHoursPayloadSchema),
    );
    assert.deepEqual(sortedKeys(DocumentLinkSchema), sortedKeys(rec.DocumentLinkSchema));
    assert.deepEqual(
      sortedKeys(RecordSovHandoffLineSchema),
      sortedKeys(rec.RecordSovHandoffLineSchema),
    );
    assert.deepEqual(sortedKeys(RecordSovHandoffSchema), sortedKeys(rec.RecordSovHandoffSchema));

    // Both sides strictly reject unknown keys
    const badDoc = { id: "d1", title: "Plan", extraForbidden: true };
    assert.equal(DocumentLinkSchema.safeParse(badDoc).success, false);
    assert.equal(rec.DocumentLinkSchema.safeParse(badDoc).success, false);

    // 2. Record -> Sequence live export round-trip (only approved === true entries exported)
    const exportedBundle = rec.buildSequenceExport(
      { id: "job_1", name: "Canal Branch Library", dates: { substantial_completion: "2027-01-15" } },
      "job_1",
      {
        codes: { "03-300": { code: "03-300", name: "Concrete" } },
        budgets: { "job_1:03-300": 50000 },
        entries: [
          { id: "ce_1", job: "job_1", code: "03-300", kind: "committed", amount: 42000 },
        ],
        time: {
          t_ok: { id: "t_ok", job: "job_1", code: "03-300", date: "2026-12-12", hours: 16, rate: 100, approved: true },
          t_no: { id: "t_no", job: "job_1", code: "03-300", date: "2026-12-13", hours: 8, rate: 100, approved: false },
        },
      },
      {
        records: {
          r_delay: {
            id: "r_delay",
            job: "job_1",
            type: "daily_log",
            values: { date: "2026-12-12", delays: "Rain hold afternoon", weather: "Rain, 55F" },
          },
        },
      },
      {
        sheets: {
          sh_1: { id: "sh_1", number: "A-101", title: "Floor Plan", document: "doc_base" },
        },
        revisions: {
          rev_1: { id: "rev_1", sheet: "sh_1", code: "C", issued: "2026-12-01", withdrawn: false, document: "doc_rev_c" },
        },
      },
    );

    const validated = SequenceExportBundleSchema.parse(exportedBundle);
    assert.equal(validated.approvedHours.entries.length, 1);
    assert.equal(validated.approvedHours.entries[0]!.approvedHours, 16, "unapproved time must be excluded");

    const costColId = store().addColumn("Cost code", "text")!;
    const pour = store().sheet.rows.find((r) => r.cells[store().sheet.columns[0]!.id] === "Pour slab")!;
    const physCol = findSystemColumn(store().sheet.columns, "percentCompletePhysical")!;
    const unitsCol = findSystemColumn(store().sheet.columns, "percentCompleteUnits")!;
    store().setCell(pour.id, costColId, "03-300");
    store().setCell(pour.id, physCol.id, 0.4);

    const impRes = await call(
      "interop.importRecordBundle",
      { payload: JSON.stringify(validated), applyHours: true },
      { consent: "proposal" },
    );
    assert.equal(impRes.hoursApplied, true);
    assert.equal(impRes.delaysQueued, 1);
    assert.equal(impRes.documentsLinked, 1);
    assert.equal(impRes.costCodesMatched, 1);
    assert.equal(store().sheet.rows.find((r) => r.id === pour.id)!.cells[physCol.id], 0.4);
    assert.ok((store().sheet.rows.find((r) => r.id === pour.id)!.cells[unitsCol.id] as number) > 0);

    // 3. Sequence -> Record SOV Handoff live round-trip (proposal only)
    const prevSheetId = store().sheet.id;
    store().addSovSheet({ name: "Canal Contract SOV", switchTo: true });
    const sovRes = await call("interop.exportSovHandoff", {});
    const handoffJson = String(sovRes.text ?? "");
    const parsedHandoff = rec.parseSequenceSovHandoff(handoffJson);
    assert.equal(parsedHandoff.error, null);
    assert.ok(parsedHandoff.handoff);
    const firstLine = parsedHandoff.handoff.lines[0];
    const proposalReport = rec.proposeSovClaimsFromSequence(
      parsedHandoff.handoff,
      {
        lines: firstLine
          ? {
              [firstLine.id]: {
                id: firstLine.id,
                job: "job_1",
                description: firstLine.description,
                costCode: firstLine.costCode,
                activity: firstLine.activity,
                scheduledValue: firstLine.scheduledValue,
              },
            }
          : {},
      },
      "job_1",
    );
    assert.equal(proposalReport.applicationNumber, parsedHandoff.handoff.applicationNumber);
    store().switchSheet(prevSheetId);

    // 4. Sequence -> Record Milestones live round-trip (proposal only)
    const msRow = store().addRow();
    store().setCell(msRow, store().sheet.columns[0]!.id, "Substantial Completion");
    store().setCell(msRow, findSystemColumn(store().sheet.columns, "duration")!.id, "0d");
    const msRes = await call("interop.exportRecordMilestones", {});
    const msParsed = rec.parseSequenceMilestones(String(msRes.text ?? ""), {
      id: "job_1",
      name: "Canal Branch Library",
      dates: { substantial_completion: "2027-01-15" },
    });
    assert.equal(msParsed.error, null);
    const scProp = msParsed.proposals.find((p: { jobDateKey: string }) => p.jobDateKey === "substantial_completion");
    assert.ok(scProp, "Record must recognize Substantial Completion proposal");
    assert.equal(scProp.currentDate, "2027-01-15");
    assert.equal(typeof scProp.changed, "boolean");
  });

  it("models a queued Record delay into a sandboxed scenario fragnet without touching live rows", async () => {
    const base = demoSheet();
    store().setSheet(base);
    const liveRowCountBefore = store().sheet.rows.length;
    const firstRowId = String(store().sheet.rows[0]!.id);
    store().queueRecordDelays([
      {
        recordId: "log_delay_3d",
        date: "2026-11-12",
        delays: "Storm halted exterior framing for 3 days",
        weather: "Heavy rain, 42 mph gusts",
        status: "pending",
        importedAt: "2026-11-12T17:00:00.000Z",
        note: "",
      },
    ]);

    const res = await call(
      "interop.modelRecordDelay",
      {
        recordId: "log_delay_3d",
        attachToRowId: firstRowId,
        at: "2026-11-12T18:00:00.000Z",
      },
      { consent: "proposal" },
    );

    assert.equal(res.error, undefined);
    assert.equal(res.addedDays, 3);
    assert.equal(res.attachToRowId, firstRowId);
    assert.equal(store().sheet.rows.length, liveRowCountBefore, "live rows must stay untouched");
    assert.ok(store().sheet.scenarios.some((sc) => sc.id === res.scenarioId));
    assert.ok(store().sheet.fragnets.some((f) => f.id === res.fragnetId));
    const updated = (store().sheet.recordDelays ?? []).find((d) => d.recordId === "log_delay_3d");
    assert.equal(updated?.status, "reviewed");
  });

  it("exports a 5D AIA G702/G703 Pay Application workbook to Record SOV handoff with zero schema drift", async (t) => {
    if (!existsSync(RECORD_BRIDGE_PATH)) {
      t.skip(`Amalgative Record bridge not present at ${RECORD_BRIDGE_PATH}`);
      return;
    }
    const rec = await import(pathToFileURL(RECORD_BRIDGE_PATH).href);
    const { AEC_WORKBOOK_PRESETS } = await import("./model/aecWorkbookPresets");
    const payAppPreset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-redline-g702-5d")!;
    assert.ok(payAppPreset);
    const built = payAppPreset.build({ start: "2026-12-30" });
    store().openProject(built.sheets, built.sheets[built.activeIndex]!.id);

    const out = await call("interop.exportSovHandoff", { status: "submitted" });
    assert.equal(out.error, undefined);
    assert.equal(out.sourceKind, "payApp5d");
    assert.equal(out.applicationNumber, 1);
    assert.equal(out.status, "submitted");

    const parsed = rec.parseSequenceSovHandoff(String(out.text ?? ""));
    assert.equal(parsed.error, null);
    assert.ok(parsed.handoff);
    assert.ok(parsed.handoff.lines.length >= 3);
    assert.equal(parsed.handoff.lines[0].retainagePercent, 10);

    const firstLine = parsed.handoff.lines[0];
    const proposalReport = rec.proposeSovClaimsFromSequence(
      parsed.handoff,
      {
        lines: {
          sov_line_1: {
            id: "sov_line_1",
            job: "job_5d",
            description: firstLine.description,
            costCode: firstLine.costCode,
            activity: null,
            scheduledValue: firstLine.scheduledValue,
          },
        },
      },
      "job_5d",
    );
    assert.equal(proposalReport.proposals.length, 1);
    assert.equal(proposalReport.proposals[0].proposedThisPeriod, firstLine.completedThisPeriod);
  });
});
