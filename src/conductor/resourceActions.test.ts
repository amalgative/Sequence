/**
 * §7.3's assignments as CONDUCTOR ACTIONS — `plan.md` invariant 9.
 *
 * > invariant 9: *"Nothing is reachable only by clicking. Every user-facing
 * > capability registers as a conductor action (A13) **before** it gets a
 * > button. A feature that ships as a click handler is a feature the agent
 * > surface, the command palette, the keymap and automation all silently lack."*
 *
 * ⚠⚠ Assignments shipped the wrong way round: a button and no action. The only
 * route was the Resources panel, which acts on the grid selection — so there was
 * no route at all for an agent, the palette or the MCP bridge, and the panel's
 * own header records that §7.3's other two routes (the grid cell and the drag)
 * are not built either.
 *
 * ⚠ These dispatch through the REAL conductor rather than calling the store.
 * What is covered here is the wiring and the refusals; the triangle's arithmetic
 * is `engine/triangle.test.ts` and the store rule is `sheetStore.test.ts`.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { createScheduleSheet } from "../model/factory";
import { ResourceSchema } from "../model/resource";
import { newId } from "../model/ids";

/** A sheet with one row, resourcing on, and one resource in the pool. */
function reset(opts: { resourcing?: boolean } = {}) {
  useSheetStore.getState().setSheet(createScheduleSheet());
  useSheetStore.getState().addRow();
  useSheetStore.getState().setResourcingEnabled(opts.resourcing ?? true);

  const resource = ResourceSchema.parse({
    id: newId("resource"),
    kind: "person",
    name: "A. Mason",
  });
  useResourcePoolStore.setState({ pool: [resource] });

  return { rowId: String(useSheetStore.getState().sheet.rows[0].id), resourceId: resource.id };
}

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String(r.error)}`);
  return r.result as T;
};

test("⚠⚠ the actions EXIST — invariant 9's whole point", () => {
  // A capability with a button and no action is the gap this file closes.
  for (const name of ["resource.pool", "resource.assignments", "resource.assign", "resource.unassign"]) {
    assert.ok(conductor.has(name), `${name} is not registered`);
  }
});

test("resource.assign puts a resource on a row, and assignments reads it back", async () => {
  const { rowId, resourceId } = reset();
  const assigned = ok<{ assigned: boolean; assignmentId: string }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId, units: 50 }),
  );
  assert.equal(assigned.assigned, true);

  const read = ok<{ rows: { assignments: { id: string; units: number; resourceName: string }[] }[] }>(
    await conductor.dispatch("resource.assignments", { rowId }),
  );
  assert.equal(read.rows[0].assignments.length, 1);
  assert.equal(read.rows[0].assignments[0].units, 50);
  assert.equal(read.rows[0].assignments[0].resourceName, "A. Mason");
  assert.equal(read.rows[0].assignments[0].id, assigned.assignmentId);
});

test("⚠ defaults come from the SCHEMA, not from the action", async () => {
  // §7.3 makes 100% driving the default; restating it here would be a second
  // place for it to drift from `AssignmentSchema`.
  const { rowId, resourceId } = reset();
  await conductor.dispatch("resource.assign", { rowId, resourceId });
  const read = ok<{ rows: { assignments: { units: number; unitKind: string; driving: boolean }[] }[] }>(
    await conductor.dispatch("resource.assignments", { rowId }),
  );
  const { units, unitKind, driving } = read.rows[0].assignments[0];
  assert.deepEqual({ units, unitKind, driving }, { units: 100, unitKind: "percent", driving: true });
});

test("⚠⚠ REFUSED when §7.2's resourcing is off — not silently stored", async () => {
  // Storing it would give DCMA 10 resourcing it then declines to check, which
  // reads as the check being broken rather than as the project having opted out.
  const { rowId, resourceId } = reset({ resourcing: false });
  const r = ok<{ assigned: boolean; reason: string }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId }),
  );
  assert.equal(r.assigned, false);
  assert.match(r.reason, /resourcing is off/i);
  assert.equal(useSheetStore.getState().sheet.assignments[rowId], undefined);
});

test("⚠⚠ REFUSED for a resource that is not in the pool", async () => {
  // The MODEL allows an unresolvable resourceId so a sheet from another
  // workspace keeps its resourcing on OPEN. That is about loading, not
  // authoring: minting one here is a typo.
  const { rowId } = reset();
  const r = ok<{ assigned: boolean; reason: string }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId: "res_nobody" }),
  );
  assert.equal(r.assigned, false);
  assert.match(r.reason, /not in the pool|no resource/i);
  assert.equal(useSheetStore.getState().sheet.assignments[rowId], undefined);
});

test("⚠ refused for a row that is not on the sheet", async () => {
  const { resourceId } = reset();
  const r = ok<{ assigned: boolean; reason: string }>(
    await conductor.dispatch("resource.assign", { rowId: "row_nope", resourceId }),
  );
  assert.equal(r.assigned, false);
});

test("resource.unassign removes it, and refuses an id that is not there", async () => {
  const { rowId, resourceId } = reset();
  const a = ok<{ assignmentId: string }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId }),
  );

  const bad = ok<{ removed: boolean }>(
    await conductor.dispatch("resource.unassign", { rowId, assignmentId: "assignment_nope" }),
  );
  assert.equal(bad.removed, false);

  const good = ok<{ removed: boolean }>(
    await conductor.dispatch("resource.unassign", { rowId, assignmentId: a.assignmentId }),
  );
  assert.equal(good.removed, true);
  assert.equal(useSheetStore.getState().sheet.assignments[rowId], undefined);
});

test("resource.pool lists the workspace pool with its rate names", async () => {
  reset();
  const r = ok<{ resources: { name: string; kind: string; capacitySteps: number }[] }>(
    await conductor.dispatch("resource.pool", {}),
  );
  assert.equal(r.resources.length, 1);
  assert.equal(r.resources[0].name, "A. Mason");
  assert.equal(r.resources[0].capacitySteps, 0);
});

test("⚠⚠ on a Fixed Work row the action REPORTS the duration it moved (§7.4)", async () => {
  // An agent that assigned a second gang should be told the programme moved,
  // not discover it in a later read.
  const { rowId, resourceId } = reset();
  const cols = useSheetStore.getState().sheet.columns;
  const durationCol = cols.find((c) => c.system === "duration")!.id;
  const typeCol = cols.find((c) => c.system === "durationType")!.id;
  useSheetStore.getState().setCell(rowId as never, durationCol, "10d");
  useSheetStore.getState().setCell(rowId as never, typeCol, "fixedWork");

  const first = ok<{ durationChanged: unknown }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId }),
  );
  assert.equal(first.durationChanged, null, "the first assignment establishes work, it does not move");

  const second = ok<{ durationChanged: { from: string; to: string } | null }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId }),
  );
  assert.deepEqual(second.durationChanged, { from: "10d", to: "5d" });
});

test("⚠ on the DEFAULT Fixed Duration row it reports no movement", async () => {
  const { rowId, resourceId } = reset();
  const durationCol = useSheetStore.getState().sheet.columns.find((c) => c.system === "duration")!.id;
  useSheetStore.getState().setCell(rowId as never, durationCol, "10d");

  await conductor.dispatch("resource.assign", { rowId, resourceId });
  const r = ok<{ durationChanged: unknown }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId }),
  );
  assert.equal(r.durationChanged, null);
});

test("⚠ the actions are UNGUARDED — assigning is authoring, not bulk movement", async () => {
  // §3.1's proposal guard is for an action that moves many dates in one call.
  // This moves one row's, as a consequence the description states. Pinned so a
  // guard is not added without someone deciding to.
  const listed = conductor.list().filter((a) => a.name.startsWith("resource."));
  /**
   * ⚠ The count is pinned so a new action cannot arrive unguarded by accident.
   * It caught `resource.update` doing exactly that, and on 2026-08-20 it caught
   * `resource.setDetails` — which is the point, and the review it forced
   * concluded UNGUARDED is right: it edits one resource's own §7.1 attributes
   * (lead time, unit of measure, supplier, tags) and moves no dates at all, so
   * §3.1's proposal guard has nothing to propose.
   * ⚠ 2026-10-03: `resource.load` made it 7, and the same review says UNGUARDED: it is a
   * READ — load over time against capacity — and changes nothing at all.
   * ⚠ 2026-10-18: a person's own calendar made it 11 — `resource.calendar` (a read),
   * `resource.setCalendar`, `resource.addLeave` and `resource.removeLeave`. UNGUARDED on
   * `schedule.setCalendar`'s precedent: a calendar is authored, and it moves the rows that person
   * drives because that is what the calendar MEANS — the answer states the finish before and after.
   * ⚠ 2026-12-17: `resource.exportLoadCsv` and `resource.exportLoadXlsx` (both `kind: "read"`) made
   * it 13 — UNGUARDED because exports change nothing.
   * ⚠ 2026-12-17: `resource.duplicate`, `resource.exportPoolJson`, and `resource.importPoolJson`
   * made it 16 — UNGUARDED because workspace pool authoring and JSON portability move no dates.
   */
  assert.equal(listed.length, 16);
  for (const a of listed) assert.equal(a.guard, "none", `${a.name} grew a guard`);
});

// ── §7.3's units, kind, rate and driving flag ────────────────────────────────

/**
 * ⚠⚠ Until 2026-08-12 the panel created assignments with DEFAULTS ONLY —
 * `AssignmentSchema.parse({id, resourceId})` — so 100%, driving, at the
 * "standard" rate was the only assignment a person could author. Two of §7.3's
 * three unit kinds, every rate but one, and the non-driving flag were
 * unauthorable, while the same list rendered a "· non-driving" badge for a
 * state nothing could produce.
 */

test("⚠⚠ a headcount assignment can be authored — §7.3's second unit kind", async () => {
  const { rowId, resourceId } = reset();
  const a = ok<{ assignmentId: string }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId }),
  );
  const r = ok<{ updated: boolean; changed: string[] }>(
    await conductor.dispatch("resource.update", {
      rowId,
      assignmentId: a.assignmentId,
      units: 3,
      unitKind: "headcount",
    }),
  );
  assert.equal(r.updated, true);
  assert.deepEqual(r.changed.sort(), ["unitKind", "units"]);

  const stored = useSheetStore.getState().sheet.assignments[rowId][0];
  assert.equal(stored.unitKind, "headcount");
  assert.equal(stored.units, 3);
});

test("⚠⚠ the driving flag can be turned OFF — the inspector case", async () => {
  const { rowId, resourceId } = reset();
  const a = ok<{ assignmentId: string }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId }),
  );
  ok(
    await conductor.dispatch("resource.update", {
      rowId,
      assignmentId: a.assignmentId,
      driving: false,
    }),
  );
  assert.equal(useSheetStore.getState().sheet.assignments[rowId][0].driving, false);
});

test("⚠⚠ changing units on a FIXED WORK row moves the duration, and says so", async () => {
  const { rowId, resourceId } = reset();
  const cols = useSheetStore.getState().sheet.columns;
  useSheetStore.getState().setCell(rowId as never, cols.find((c) => c.system === "duration")!.id, "10d");
  useSheetStore
    .getState()
    .setCell(rowId as never, cols.find((c) => c.system === "durationType")!.id, "fixedWork");

  const a = ok<{ assignmentId: string }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId }),
  );
  // Establishes work at 10 person-days on one unit.
  const r = ok<{ durationChanged: { from: string; to: string } | null }>(
    await conductor.dispatch("resource.update", {
      rowId,
      assignmentId: a.assignmentId,
      units: 200,
    }),
  );
  assert.deepEqual(r.durationChanged, { from: "10d", to: "5d" });
});

test("⚠⚠ turning DRIVING off on a Fixed Work row lengthens nothing — it stops driving", async () => {
  // The last driving resource going means there is no computable duration, so
  // the row keeps what it has rather than stretching to infinity.
  const { rowId, resourceId } = reset();
  const cols = useSheetStore.getState().sheet.columns;
  useSheetStore.getState().setCell(rowId as never, cols.find((c) => c.system === "duration")!.id, "10d");
  useSheetStore
    .getState()
    .setCell(rowId as never, cols.find((c) => c.system === "durationType")!.id, "fixedWork");

  const a = ok<{ assignmentId: string }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId }),
  );
  const r = ok<{ durationChanged: unknown }>(
    await conductor.dispatch("resource.update", {
      rowId,
      assignmentId: a.assignmentId,
      driving: false,
    }),
  );
  assert.equal(r.durationChanged, null);
});

test("⚠ an update naming no field is refused rather than committing nothing", async () => {
  const { rowId, resourceId } = reset();
  const a = ok<{ assignmentId: string }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId }),
  );
  const r = ok<{ updated: boolean; reason: string }>(
    await conductor.dispatch("resource.update", { rowId, assignmentId: a.assignmentId }),
  );
  assert.equal(r.updated, false);
  assert.match(r.reason, /at least one field/);
});

test("⚠ an unknown assignment id is named", async () => {
  const { rowId } = reset();
  const r = ok<{ updated: boolean }>(
    await conductor.dispatch("resource.update", { rowId, assignmentId: "asg_nope", units: 50 }),
  );
  assert.equal(r.updated, false);
});

// ---------------------------------------------------------------------------
// §7.3's OPTIONAL FIELDS — the six conditional spreads that build the assignment.
//
// ⚠⚠ **Five of the six were unmeasured, and the sixth is why that was invisible.**
// `resource.assign` composes its assignment out of
// `...(field === undefined ? {} : { field })`, once per optional field. Inverting
// any one of them SWAPS THE TWO CASES: naming the field omits it, and omitting it
// spreads `undefined`, which `AssignmentSchema` then fills with the default. So an
// inverted spread is only ever visible on a call that NAMES the field — and only
// when the value named DIFFERS FROM THE DEFAULT, because a field that falls back
// to exactly what you asked for is indistinguishable from one that was set.
//
// ⚠⚠ **The tests above cover `units` and nothing else.** "resource.assign puts a
// resource on a row" passes `units: 50` against a default of 100 and reads it
// back, which kills that one spread outright; "defaults come from the SCHEMA"
// names NO field at all, so it exercises the `{}` side, where the mutant and the
// original agree. The mutation sweep of `conductor/actions.ts` duly left the
// other five alive. **This is the twin with one half covered**, five times over.
//
// ⚠ So: one dispatch PER FIELD, each naming only that field, each with a value
// the schema would never have supplied — and each asserting the OTHER fields are
// still at their defaults, so a spread that leaked into its neighbours is visible
// too.
// ---------------------------------------------------------------------------

/** The schema's defaults, restated here ONLY as the thing every value below must differ from. */
const SCHEMA_DEFAULTS = { units: 100, unitKind: "percent", rateName: "standard", driving: true, from: null, to: null };

/** A value for each optional field that the default can never be mistaken for. */
const NON_DEFAULT: Record<string, unknown> = {
  units: 25,
  unitKind: "hours",
  rateName: "overtime",
  driving: false,
  from: "2026-03-02",
  to: "2026-03-06",
};

type ReadAssignment = Record<string, unknown>;
const assignmentOn = async (rowId: string): Promise<ReadAssignment> => {
  const read = ok<{ rows: { assignments: ReadAssignment[] }[] }>(
    await conductor.dispatch("resource.assignments", { rowId }),
  );
  assert.equal(read.rows[0].assignments.length, 1, "expected exactly one assignment on the row");
  return read.rows[0].assignments[0];
};

test("⚠ every value this file uses to prove a field landed DIFFERS from the schema default", () => {
  // The control on the instrument. A "non-default" that quietly equalled the
  // default would make every assertion below pass against a field that was
  // dropped — which is precisely the failure mode being tested for.
  for (const [field, expected] of Object.entries(SCHEMA_DEFAULTS)) {
    assert.notDeepEqual(NON_DEFAULT[field], expected, `${field}'s test value IS the default — it proves nothing`);
  }
});

for (const field of Object.keys(NON_DEFAULT)) {
  test(`⚠⚠ \`${field}\` given ALONE is carried onto the assignment — one fixture per spread`, async () => {
    const { rowId, resourceId } = reset();
    const r = ok<{ assigned: boolean }>(
      await conductor.dispatch("resource.assign", { rowId, resourceId, [field]: NON_DEFAULT[field] }),
    );
    assert.equal(r.assigned, true);

    const a = await assignmentOn(rowId);
    assert.deepEqual(
      a[field],
      NON_DEFAULT[field],
      `${field} was named as ${JSON.stringify(NON_DEFAULT[field])} and came back as ${JSON.stringify(a[field])} — the spread dropped it`,
    );

    // ⚠ And it did not carry anything else with it. A spread that fired on the
    // wrong field would set a neighbour the caller never mentioned.
    for (const [other, dflt] of Object.entries(SCHEMA_DEFAULTS)) {
      if (other === field) continue;
      assert.deepEqual(a[other], dflt, `naming ${field} also changed ${other}`);
    }
  });
}

test("⚠ and all six named at once still land together", async () => {
  // ⚠ Not a substitute for the per-field cases above — a single call naming
  // everything cannot tell which spread is wired to which field. It is here
  // because the per-field runs each leave five spreads on their `{}` side, and
  // this is the one call where all six take the other branch at the same time.
  const { rowId, resourceId } = reset();
  await conductor.dispatch("resource.assign", { rowId, resourceId, ...NON_DEFAULT });
  const a = await assignmentOn(rowId);
  for (const [field, value] of Object.entries(NON_DEFAULT)) {
    assert.deepEqual(a[field], value, `${field} did not land when all six were named`);
  }
});

test("⚠⚠ `durationChanged` is null when the duration did NOT move — on BOTH sides of the twin", async () => {
  // §7.4: assigning and unassigning move the duration only on a Fixed Work row.
  // On the default Fixed Duration row neither does, and both actions say so with
  // `null`.
  //
  // ⚠⚠ **The same comparison is written out TWICE — once in `resource.assign`,
  // once in `resource.unassign` — and only the assign copy was covered.** The
  // sweep left the unassign one alive. Inverted it reports **a change from a
  // value to the same value** on every ordinary edit — `{ from: "5d", to: "5d" }`
  // — while going silent on the one case §7.4 exists to surface. An agent told
  // the programme moved when it did not will re-plan around a move that never
  // happened.
  const { rowId, resourceId } = reset();
  const durCol = useSheetStore.getState().sheet.columns.find((c) => c.system === "duration")!.id;
  const before = useSheetStore.getState().sheet.rows[0].cells[durCol];

  const assigned = ok<{ assignmentId: string; durationChanged: unknown }>(
    await conductor.dispatch("resource.assign", { rowId, resourceId, units: 50 }),
  );
  assert.equal(assigned.durationChanged, null, "an assignment that moved nothing reported a duration change");

  const removed = ok<{ removed: boolean; durationChanged: unknown }>(
    await conductor.dispatch("resource.unassign", { rowId, assignmentId: assigned.assignmentId }),
  );
  assert.equal(removed.removed, true);
  assert.equal(removed.durationChanged, null, "an unassignment that moved nothing reported a duration change");

  // ⚠ Control: the duration really did not move, so `null` is the truth rather
  // than a second bug cancelling the first out.
  assert.deepEqual(
    useSheetStore.getState().sheet.rows[0].cells[durCol],
    before,
    "the fixture's duration moved — the guards above prove nothing",
  );
});
