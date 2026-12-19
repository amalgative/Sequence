/**
 * Interchange hardening stress tests for XER and Schedule XML round-trips.
 *
 * Exercises a 3-tier WBS AEC schedule combining milestones (0d), fractional and
 * multi-day durations, partial % Complete, custom calendar with holiday exceptions,
 * all four dependency types (FS, SS, FF, SF) with positive/negative/fractional lags,
 * SNET/FNLT constraints, and resource assignments, then verifies that both the
 * exported wire representation and the re-imported schedule converge cleanly in
 * `scheduleSheet()`.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { toScheduleXer } from "./xer";
import { importXer } from "../import/xer";
import { toScheduleXml } from "./scheduleXml";
import { importScheduleXml } from "../import/scheduleXml";
import { ReportBuilder } from "../fidelity";
import { createRow, createScheduleSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import { encodeLink, readLinks } from "../../model/predecessorCell";
import { depthOf } from "../../model/row";
import { newId } from "../../model/ids";
import { AssignmentSchema } from "../../model/assignment";
import { ResourceSchema, type Resource } from "../../model/resource";
import { scheduleSheet } from "../../engine/bridge";
import type { Row, ScheduleSystemColumn, Sheet } from "../../model";

const xmlParser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;
const FIXED_NOW = 1_800_000_000_000;

function sysId(sheet: Sheet, s: ScheduleSystemColumn): string {
  const col = sheet.columns.find((c) => c.system === s);
  assert.ok(col, `missing system column ${s}`);
  return col.id;
}

function buildAecStressFixture(): { sheet: Sheet; resources: Resource[] } {
  const base = createScheduleSheet("Canal Library — Master AEC Schedule");
  const nameId = base.columns[0].id;
  const durId = sysId(base, "duration");
  const predId = sysId(base, "predecessors");
  const pctId = sysId(base, "percentCompleteDuration");
  const conId = sysId(base, "constraint");
  const conDateId = sysId(base, "constraintDate");

  let order: string | null = null;
  const add = (cells: Record<string, unknown>, parentId: string | null = null): Row => {
    order = orderBetween(order, null);
    const r = createRow(cells, null, order);
    r.parentId = parentId as Row["parentId"];
    return r;
  };

  // Tier 0: Project root summary
  const project = add({ [nameId]: "Canal Library Delivery" });

  // Tier 1: Phase summaries
  const preCon = add({ [nameId]: "01 Pre-Construction" }, String(project.id));
  const structure = add({ [nameId]: "02 Structure & Enclosure" }, String(project.id));

  // Tier 2: Work package summaries
  const designWp = add({ [nameId]: "01.1 Design Packages" }, String(preCon.id));
  const permitWp = add({ [nameId]: "01.2 Permitting" }, String(preCon.id));
  const steelWp = add({ [nameId]: "02.1 Perf Metal & Steel" }, String(structure.id));

  // Tier 3: Leaf tasks & milestones
  const sd = add({ [nameId]: "Schematic Design", [durId]: "5d", [pctId]: 1 }, String(designWp.id));
  const dd = add(
    {
      [nameId]: "Design Development",
      [durId]: "12d",
      [pctId]: 0.45,
      [predId]: [encodeLink({ from: String(sd.id), type: "FS", lagDays: 2 })],
    },
    String(designWp.id),
  );
  const specCheck = add(
    {
      [nameId]: "Envelope Mockup Review",
      [durId]: "0.5d",
      [pctId]: 0,
      [predId]: [encodeLink({ from: String(dd.id), type: "SS", lagDays: 0.5 })],
    },
    String(designWp.id),
  );
  const permitSub = add(
    {
      [nameId]: "Permit Submittal",
      [durId]: "0d",
      [conId]: "startNoEarlierThan",
      [conDateId]: "2026-06-15",
      [predId]: [encodeLink({ from: String(dd.id), type: "FF", lagDays: -1 })],
    },
    String(permitWp.id),
  );
  const fab = add(
    {
      [nameId]: "Fabricate Perf Screens",
      [durId]: "10d",
      [pctId]: 0,
      [conId]: "finishNoLaterThan",
      [conDateId]: "2026-07-31",
      [predId]: [encodeLink({ from: String(permitSub.id), type: "FS", lagDays: 0 })],
    },
    String(steelWp.id),
  );
  const handover = add(
    {
      [nameId]: "Substantial Completion",
      [durId]: "0d",
      [predId]: [
        encodeLink({ from: String(fab.id), type: "SF", lagDays: 0 }),
        encodeLink({ from: String(specCheck.id), type: "FS", lagDays: 1 }),
      ],
    },
    String(steelWp.id),
  );

  const archRes: Resource = ResourceSchema.parse({
    id: newId("resource"),
    kind: "person",
    name: "Lead Architect",
  });
  const steelRes: Resource = ResourceSchema.parse({
    id: newId("resource"),
    kind: "person",
    name: "Metal Fabricator",
  });

  const sheet: Sheet = {
    ...base,
    rows: [project, preCon, designWp, sd, dd, specCheck, permitWp, permitSub, structure, steelWp, fab, handover],
    assignments: {
      [String(sd.id)]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: archRes.id, units: 100, unitKind: "percent" })],
      [String(dd.id)]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: archRes.id, units: 80, unitKind: "percent" })],
      [String(fab.id)]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: steelRes.id, units: 150, unitKind: "percent" })],
    },
    schedule: {
      ...base.schedule,
      projectStart: "2026-05-04",
      projectCalendar: {
        id: "cal_aec_8h",
        name: "AEC 5×8 + Holidays",
        workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
        hoursPerDay: 8,
        exceptions: [
          { date: "2026-05-25", working: false, note: "Memorial Day" },
          { date: "2026-07-03", working: false, note: "Independence Day Observed" },
        ],
      },
    },
  };

  return { sheet, resources: [archRes, steelRes] };
}

function assertValidEngineConvergence(sheet: Sheet, label: string): void {
  const result = scheduleSheet(sheet);
  assert.ok(result, `${label}: scheduleSheet returned null`);
  assert.equal(result.cycles.length, 0, `${label}: unexpected cycles: ${JSON.stringify(result.cycles)}`);
  for (const [rowId, t] of result.tasks.entries()) {
    assert.ok(Number.isFinite(t.startDay), `${label}: non-finite startDay on ${rowId}`);
    assert.ok(Number.isFinite(t.finishDay), `${label}: non-finite finishDay on ${rowId}`);
    assert.ok(t.finishDay >= t.startDay, `${label}: finish before start on ${rowId}`);
  }
}

function findByName(sheet: Sheet, name: string): Row {
  const nameId = sheet.columns[0].id;
  const hit = sheet.rows.find((r) => String(r.cells[nameId] ?? "") === name);
  assert.ok(hit, `row "${name}" not found`);
  return hit;
}

function linksWithTypes(sheet: Sheet, row: Row): Array<{ fromName: string; type: string; lagDays: number }> {
  const nameId = sheet.columns[0].id;
  const predId = sysId(sheet, "predecessors");
  const byId = new Map(sheet.rows.map((r) => [String(r.id), String(r.cells[nameId] ?? "")]));
  return readLinks(row.cells[predId]).map((l) => ({
    fromName: byId.get(String(l.from)) ?? String(l.from),
    type: l.type,
    lagDays: l.lagDays,
  }));
}

test("interchange hardening: 3-tier WBS AEC schedule round-trips cleanly through XER", () => {
  const { sheet, resources } = buildAecStressFixture();
  assertValidEngineConvergence(sheet, "source");

  const result = scheduleSheet(sheet);
  const report = new ReportBuilder("XER");
  const xer = toScheduleXer({ sheet, result, pool: resources, now: FIXED_NOW, hoursPerDay: 8, report });
  assert.ok(xer.includes("%T\tPROJWBS"), "XER must contain PROJWBS");
  assert.ok(xer.includes("%T\tTASK"), "XER must contain TASK");
  assert.ok(xer.includes("%T\tTASKPRED"), "XER must contain TASKPRED");

  const imported = importXer(xer);
  const after = imported.sheet;

  // Same number of rows (3-tier WBS summaries + 6 leaf tasks/milestones)
  assert.equal(after.rows.length, sheet.rows.length, "row count preserved across XER round-trip");

  // 3-tier WBS depth preserved
  assert.equal(depthOf(after.rows, findByName(after, "Canal Library Delivery").id), 0);
  assert.equal(depthOf(after.rows, findByName(after, "01 Pre-Construction").id), 1);
  assert.equal(depthOf(after.rows, findByName(after, "01.1 Design Packages").id), 2);
  assert.equal(depthOf(after.rows, findByName(after, "Design Development").id), 3);

  // Milestones remain 0d and fractional/multi-day durations survive
  const durId = sysId(after, "duration");
  assert.equal(findByName(after, "Permit Submittal").cells[durId], "0d");
  assert.equal(findByName(after, "Substantial Completion").cells[durId], "0d");
  assert.equal(findByName(after, "Schematic Design").cells[durId], "5d");
  assert.equal(findByName(after, "Envelope Mockup Review").cells[durId], "0.5d");

  // All 4 dependency types + positive, negative, and fractional lags survive
  const ddLinks = linksWithTypes(after, findByName(after, "Design Development"));
  assert.deepEqual(ddLinks, [{ fromName: "Schematic Design", type: "FS", lagDays: 2 }]);

  const specLinks = linksWithTypes(after, findByName(after, "Envelope Mockup Review"));
  assert.deepEqual(specLinks, [{ fromName: "Design Development", type: "SS", lagDays: 0.5 }]);

  const permitLinks = linksWithTypes(after, findByName(after, "Permit Submittal"));
  assert.deepEqual(permitLinks, [{ fromName: "Design Development", type: "FF", lagDays: -1 }]);

  const handoverLinks = linksWithTypes(after, findByName(after, "Substantial Completion"));
  assert.ok(handoverLinks.some((l) => l.fromName === "Fabricate Perf Screens" && l.type === "SF" && l.lagDays === 0));
  assert.ok(handoverLinks.some((l) => l.fromName === "Envelope Mockup Review" && l.type === "FS" && l.lagDays === 1));

  // Resources exported & imported
  assert.equal(imported.resources.length, 2, "both resources survive XER round-trip");

  // Re-scheduled imported sheet converges cleanly
  assertValidEngineConvergence(after, "XER imported");
});

test("interchange hardening: 3-tier WBS AEC schedule round-trips cleanly through Schedule XML", () => {
  const { sheet, resources } = buildAecStressFixture();
  const result = scheduleSheet(sheet);
  const report = new ReportBuilder("Schedule XML");
  const xml = toScheduleXml({ sheet, result, pool: resources, now: FIXED_NOW, hoursPerDay: 8, report });
  assert.ok(xml.includes("<Project"), "Schedule XML must contain <Project>");
  assert.ok(xml.includes("<Tasks>"), "Schedule XML must contain <Tasks>");

  const imported = importScheduleXml(xml, { parser: xmlParser });
  const after = imported.sheet;

  assert.equal(after.rows.length, sheet.rows.length, "row count preserved across XML round-trip");

  // 3-tier WBS depth preserved
  assert.equal(depthOf(after.rows, findByName(after, "Canal Library Delivery").id), 0);
  assert.equal(depthOf(after.rows, findByName(after, "02 Structure & Enclosure").id), 1);
  assert.equal(depthOf(after.rows, findByName(after, "02.1 Perf Metal & Steel").id), 2);
  assert.equal(depthOf(after.rows, findByName(after, "Fabricate Perf Screens").id), 3);

  // Durations & milestones
  const durId = sysId(after, "duration");
  assert.equal(findByName(after, "Permit Submittal").cells[durId], "0d");
  assert.equal(findByName(after, "Substantial Completion").cells[durId], "0d");
  assert.equal(findByName(after, "Design Development").cells[durId], "12d");
  assert.equal(findByName(after, "Envelope Mockup Review").cells[durId], "0.5d");

  // % Complete preserved
  const pctId = sysId(after, "percentCompleteDuration");
  assert.equal(findByName(after, "Schematic Design").cells[pctId], 1);
  assert.equal(findByName(after, "Design Development").cells[pctId], 0.45);

  // Constraints preserved
  const conId = sysId(after, "constraint");
  const conDateId = sysId(after, "constraintDate");
  assert.equal(findByName(after, "Permit Submittal").cells[conId], "startNoEarlierThan");
  assert.equal(findByName(after, "Permit Submittal").cells[conDateId], "2026-06-15");
  assert.equal(findByName(after, "Fabricate Perf Screens").cells[conId], "finishNoLaterThan");
  assert.equal(findByName(after, "Fabricate Perf Screens").cells[conDateId], "2026-07-31");

  // All 4 dependency types + positive, negative, and fractional lags survive
  assert.deepEqual(linksWithTypes(after, findByName(after, "Design Development")), [
    { fromName: "Schematic Design", type: "FS", lagDays: 2 },
  ]);
  assert.deepEqual(linksWithTypes(after, findByName(after, "Envelope Mockup Review")), [
    { fromName: "Design Development", type: "SS", lagDays: 0.5 },
  ]);
  assert.deepEqual(linksWithTypes(after, findByName(after, "Permit Submittal")), [
    { fromName: "Design Development", type: "FF", lagDays: -1 },
  ]);
  const handoverLinks = linksWithTypes(after, findByName(after, "Substantial Completion"));
  assert.ok(handoverLinks.some((l) => l.fromName === "Fabricate Perf Screens" && l.type === "SF" && l.lagDays === 0));
  assert.ok(handoverLinks.some((l) => l.fromName === "Envelope Mockup Review" && l.type === "FS" && l.lagDays === 1));

  // Resources exported & imported
  assert.equal(imported.resources.length, 2, "both resources survive Schedule XML round-trip");

  // Re-scheduled imported sheet converges cleanly
  assertValidEngineConvergence(after, "Schedule XML imported");
});
