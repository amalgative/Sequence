/**
 * Compare scenarios — the difference computation (`engine/scenarioCompare.ts`), the export table
 * built from it, and Adopt being the whole merge-back: ONE undo step, and exact.
 *
 * ⚠ Every assertion is on a VALUE the fixture makes different per side — a finish date, a count,
 * a delta with its sign — never "something changed". Each was broken in the source and watched go
 * red (mutation-control cases recorded in the commit).
 *
 * The fixture: Excavate 5d → Blinding 5d → Pour 5d, and Fence 2d off Excavate (float). A. Mason at
 * 100/day on Excavate, coded 100% to "1 Labour".
 *   - "Shorter dig": Excavate 3d. Everything after it two working days earlier; cost −200.
 *   - "Resequence": Blinding 3d, Pour hangs off Excavate instead of Blinding, Fence removed,
 *     Snagging 1d added after Pour. Blinding leaves the critical path; Snagging joins it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { forkScenario, adoptionRowIds, type Scenario } from "../model/scenario";
import { adoptionSentence, compareScenarios, comparisonBars, describeTaskDiff, diffTask, scenarioGhost, CURRENT_SCHEDULE, type ScenarioComparison } from "./scenarioCompare";
import { comparisonCsv, comparisonTable, comparisonXlsx } from "../io/export/scenarioCompareExport";
import { readZip, partText } from "../io/import/zipRead";
import { cellRef } from "../io/export/xlsx";
import { appendRow, createScheduleSheet } from "../model/factory";
import { ResourceSchema, type Resource } from "../model/resource";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import type { Row, Sheet } from "../model";
import type { CostCode } from "../model/costCode";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "../conductor/actions";

const mason: Resource = ResourceSchema.parse({
  id: "res_mason",
  kind: "person",
  name: "A. Mason",
  rates: [{ id: newId("rate"), name: "standard", amount: 100, unit: "day", effectiveFrom: null }],
});
const codes = [{ id: "cc_labour", code: "1", name: "Labour", parentId: null }] as CostCode[];

interface Fixture {
  sheet: Sheet;
  ids: { excavate: string; blinding: string; pour: string; fence: string; snagging: string };
  shorter: Scenario;
  reseq: Scenario;
}

function fixture(): Fixture {
  const base = createScheduleSheet("Programme");
  const nameCol = base.columns[0].id;
  const durCol = base.columns.find((c) => c.system === "duration")!.id;
  const predCol = base.columns.find((c) => c.system === "predecessors")!.id;
  const rows: Row[] = [];
  const add = (cells: Record<string, unknown>) => {
    const r = appendRow(rows, cells);
    rows.push(r);
    return r;
  };
  const excavate = add({ [nameCol]: "Excavate", [durCol]: "5d" });
  const blinding = add({ [nameCol]: "Blinding", [durCol]: "5d", [predCol]: [`${excavate.id}:FS:0`] });
  const pour = add({ [nameCol]: "Pour", [durCol]: "5d", [predCol]: [`${blinding.id}:FS:0`] });
  const fence = add({ [nameCol]: "Fence", [durCol]: "2d", [predCol]: [`${excavate.id}:FS:0`] });
  const sheet: Sheet = {
    ...base,
    rows,
    costingEnabled: true,
    resourcingEnabled: true,
    assignments: { [String(excavate.id)]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: mason.id })] },
    costAllocations: { [String(excavate.id)]: [{ codeId: "cc_labour", share: 100 }] },
  };
  const edit = (s: Scenario, id: string, cells: Row["cells"]) => {
    s.rows = s.rows.map((r) => (String(r.id) === id ? { ...r, cells: { ...r.cells, ...cells } } : r));
  };

  const shorter = forkScenario(sheet, { id: "scn_shorter", name: "Shorter dig", createdAt: "2026-10-19T00:00:00Z" });
  edit(shorter, String(excavate.id), { [durCol]: "3d" });

  const reseq = forkScenario(sheet, { id: "scn_reseq", name: "Resequence", createdAt: "2026-10-19T00:00:00Z" });
  edit(reseq, String(blinding.id), { [durCol]: "3d" });
  edit(reseq, String(pour.id), { [predCol]: [`${excavate.id}:FS:0`] });
  reseq.rows = reseq.rows.filter((r) => String(r.id) !== String(fence.id));
  const snagging = appendRow(reseq.rows, { [nameCol]: "Snagging", [durCol]: "1d", [predCol]: [`${pour.id}:FS:0`] });
  reseq.rows.push(snagging);

  return {
    sheet: { ...sheet, scenarios: [shorter, reseq] },
    ids: {
      excavate: String(excavate.id),
      blinding: String(blinding.id),
      pour: String(pour.id),
      fence: String(fence.id),
      snagging: String(snagging.id),
    },
    shorter,
    reseq,
  };
}

const compare = (f: Fixture, versions = [CURRENT_SCHEDULE, "scn_shorter", "scn_reseq"]): ScenarioComparison => {
  const cmp = compareScenarios(f.sheet, versions, { pool: [mason], codes });
  assert.ok(!("error" in cmp), `the comparison was refused: ${"error" in cmp ? cmp.error : ""}`);
  assert.equal(cmp.blocked, undefined);
  return cmp;
};
const task = (cmp: ScenarioComparison, rowId: string) => {
  const t = cmp.tasks.find((x) => x.rowId === rowId);
  assert.ok(t, `no task ${rowId} in the comparison`);
  return t;
};

// ── the summary ──────────────────────────────────────────────────────────────

test("summary: each version's finish, and how far it moves against the first", () => {
  const f = fixture();
  const cmp = compare(f);
  assert.deepEqual(cmp.sides.map((s) => s.name), ["Current schedule", "Shorter dig", "Resequence"]);
  const [cur, shorter, reseq] = cmp.sides;
  assert.equal(cur.finish, "2026-01-23", "current: 15 working days from Mon 5 Jan");
  assert.equal(shorter.finish, "2026-01-21", "two working days shorter");
  assert.equal(reseq.finish, "2026-01-19", "Excavate 5 + Pour 5 + Snagging 1");
  assert.equal(cur.finishDeltaDays, 0);
  assert.equal(shorter.finishDeltaDays, -2, "calendar days, earlier is negative");
  assert.equal(reseq.finishDeltaDays, -4);
});

test("summary: the critical path — float, how many tasks, and which joined or left it", () => {
  const f = fixture();
  const cmp = compare(f);
  const [cur, shorter, reseq] = cmp.sides;
  assert.equal(cur.criticalCount, 3, "Excavate, Blinding, Pour");
  assert.equal(cur.criticalFloat, 0);
  assert.equal(shorter.criticalCount, 3);
  assert.equal(shorter.becameCritical, 0);
  assert.equal(shorter.leftCritical, 0);
  assert.equal(reseq.criticalCount, 3, "Excavate, Pour, Snagging");
  assert.equal(reseq.becameCritical, 1, "Snagging joined the critical path");
  assert.equal(reseq.leftCritical, 1, "Blinding left it");
});

test("summary: the critical path's float is its LEAST float, and goes negative past a constraint", () => {
  const f = fixture();
  const kind = f.sheet.columns.find((c) => c.system === "constraint")!.id;
  const date = f.sheet.columns.find((c) => c.system === "constraintDate")!.id;
  // Pour must finish no later than Wed 21 Jan, Blinding no later than Tue 13 Jan. The current
  // schedule misses them by two and three working days, so its critical tasks carry -2 and -3.
  const fnlt = (rows: Row[]) =>
    rows.map((r) =>
      String(r.id) === f.ids.pour
        ? { ...r, cells: { ...r.cells, [kind]: "finishNoLaterThan", [date]: "2026-01-21" } }
        : String(r.id) === f.ids.blinding
          ? { ...r, cells: { ...r.cells, [kind]: "finishNoLaterThan", [date]: "2026-01-13" } }
          : r,
    );
  f.sheet.rows = fnlt(f.sheet.rows);
  f.shorter.rows = fnlt(f.shorter.rows);
  const cmp = compare(f, [CURRENT_SCHEDULE, "scn_shorter"]);
  assert.deepEqual(cmp.tasks.map((t) => t.states[0]?.totalFloat), [-3, -3, -2, 8], "the fixture's floats differ along the path (Fence floats to the finish)");
  assert.equal(cmp.sides[0].criticalFloat, -3, "the LEAST float on the path, not the first or the last");
  assert.equal(cmp.sides[1].criticalFloat, -1, "the shorter dig still misses Blinding's date by one day");
  // A float movement is a DIFFERENCE: Pour goes from -2 to 0, which is +2 — not "0".
  assert.equal(task(cmp, f.ids.pour).diffs[1].floatDays, 2);
});

test("summary: cost total, its delta, and by cost code", () => {
  const f = fixture();
  const cmp = compare(f);
  const [cur, shorter, reseq] = cmp.sides;
  assert.equal(cur.cost, 500, "A. Mason, 5 days at 100");
  assert.equal(shorter.cost, 300);
  assert.equal(shorter.costDelta, -200);
  assert.equal(reseq.costDelta, 0, "Excavate is unchanged in Resequence");
  assert.deepEqual(cur.costByCode, [
    { codeId: "cc_labour", label: "1 Labour", total: 500 },
    { codeId: "", label: "Uncoded", total: 0 },
  ]);
  assert.equal(shorter.costByCode![0].total, 300);
});

test("summary: changed-task counts include added and removed, and exclude the unchanged", () => {
  const f = fixture();
  const cmp = compare(f);
  assert.equal(cmp.sides[0].changedCount, 0, "the reference is not compared with itself");
  // Shorter dig: Excavate (duration, finish, cost), Blinding and Pour (moved). Fence moved too — it hangs off Excavate.
  assert.equal(cmp.sides[1].changedCount, 4);
  // Resequence: Blinding (duration, float, off the path), Pour (link, start), Fence removed, Snagging added. Excavate is the same.
  assert.equal(cmp.sides[2].changedCount, 4);
});

// ── the per-task differences ─────────────────────────────────────────────────

test("tasks: added and removed are named as such, on the version that did it", () => {
  const f = fixture();
  const cmp = compare(f);
  const fence = task(cmp, f.ids.fence);
  assert.equal(fence.diffs[1].status, "changed", "Shorter dig keeps Fence, moved earlier");
  assert.equal(fence.diffs[2].status, "removed");
  assert.equal(fence.states[2], null);
  const snag = task(cmp, f.ids.snagging);
  assert.equal(snag.name, "Snagging", "an added task's name comes from the version that has it");
  assert.equal(snag.diffs[1].status, "absent", "Shorter dig never had it — not 'removed'");
  assert.equal(snag.diffs[2].status, "added");
  assert.equal(snag.states[0], null);
  assert.equal(snag.changed, true);
});

test("tasks: start, finish, duration and float movements carry their sign", () => {
  const f = fixture();
  const cmp = compare(f);
  const excavate = task(cmp, f.ids.excavate);
  assert.deepEqual(excavate.diffs[1], { status: "changed", finishDays: -2, durationDays: -2, costDelta: -200 });
  assert.equal(excavate.diffs[2].status, "same");
  const blinding = task(cmp, f.ids.blinding);
  // ⚠ Calendar days: Blinding starts Thu 8 Jan instead of Mon 12 Jan (a weekend between), and finishes Wed 14 instead of Fri 16.
  assert.deepEqual(blinding.diffs[1], { status: "changed", startDays: -4, finishDays: -2 });
  assert.deepEqual(blinding.diffs[2], {
    status: "changed",
    finishDays: -2,
    durationDays: -2,
    // Nothing follows Blinding in Resequence, so it floats to the finish: Thu 15, Fri 16, Mon 19.
    floatDays: 3,
    critical: "no longer critical",
  });
});

test("tasks: a changed link is reported as the link added and the link removed, by name", () => {
  const f = fixture();
  const cmp = compare(f);
  const pour = task(cmp, f.ids.pour);
  assert.deepEqual(pour.states[0]!.links, ["Blinding FS"]);
  assert.deepEqual(pour.diffs[2].linksAdded, ["Excavate FS"]);
  assert.deepEqual(pour.diffs[2].linksRemoved, ["Blinding FS"]);
  assert.equal(pour.diffs[2].startDays, -7, "Mon 19 Jan → Mon 12 Jan, in calendar days");
  assert.equal(describeTaskDiff(pour.diffs[2]), "start 7 days earlier; finish 7 days earlier; new link Excavate FS; link removed Blinding FS");
});

test("tasks: 'only changed' is the changed flag — an unchanged task is false on every version", () => {
  const f = fixture();
  const cmp = compare(f, [CURRENT_SCHEDULE, "scn_reseq"]);
  assert.equal(task(cmp, f.ids.excavate).changed, false, "Excavate is the same in Resequence");
  assert.equal(task(cmp, f.ids.blinding).changed, true);
  const table = comparisonTable(cmp, { onlyChanged: true, describe: describeTaskDiff });
  const names = table.slice(table.findIndex((r) => r[0] === "Task") + 1).map((r) => r[0]);
  assert.deepEqual(names, ["Blinding", "Pour", "Fence", "Snagging"], "the export drops exactly the unchanged task");
});

test("diffTask: identical states are 'same', and either side missing is added/removed", () => {
  const s = { start: "2026-01-05", finish: "2026-01-09", startDay: 1, finishDay: 5, durationDays: 5, totalFloat: 0, critical: true, links: [], cost: null };
  assert.deepEqual(diffTask(s, { ...s }), { status: "same" });
  assert.deepEqual(diffTask(null, s), { status: "added" });
  assert.deepEqual(diffTask(s, null), { status: "removed" });
  assert.deepEqual(diffTask(s, { ...s, critical: false }), { status: "changed", critical: "no longer critical" });
});

test("a version that does not schedule says so, and the first one blocks the whole comparison", () => {
  const f = fixture();
  const predCol = f.sheet.columns.find((c) => c.system === "predecessors")!.id;
  // A cycle in "Shorter dig": Excavate after Pour.
  f.shorter.rows = f.shorter.rows.map((r) => (String(r.id) === f.ids.excavate ? { ...r, cells: { ...r.cells, [predCol]: [`${f.ids.pour}:FS:0`] } } : r));
  const cmp = compareScenarios(f.sheet, [CURRENT_SCHEDULE, "scn_shorter"], { pool: [mason] });
  assert.ok(!("error" in cmp));
  assert.match(cmp.sides[1].blocked ?? "", /cycle/);
  assert.equal(cmp.blocked, undefined, "the reference schedules, so the comparison stands");
  assert.equal(task(cmp, f.ids.excavate).diffs[1].status, "unknown", "not 'same' — it could not be compared");
  const flipped = compareScenarios(f.sheet, ["scn_shorter", CURRENT_SCHEDULE], { pool: [mason] });
  assert.ok(!("error" in flipped));
  assert.match(flipped.blocked ?? "", /does not schedule|cycle/);
});

test("versions: two to four, no repeats, scenarios by id or name", () => {
  const f = fixture();
  const one = compareScenarios(f.sheet, [CURRENT_SCHEDULE]);
  assert.ok("error" in one);
  const twice = compareScenarios(f.sheet, [CURRENT_SCHEDULE, "scn_shorter", "Shorter dig"]);
  assert.ok("error" in twice && /twice/.test(twice.error));
  const byName = compareScenarios(f.sheet, ["Resequence", CURRENT_SCHEDULE]);
  assert.ok(!("error" in byName));
  assert.equal(byName.sides[0].name, "Resequence");
});

test("export: the CSV carries the same figures as the summary", () => {
  const f = fixture();
  const csv = comparisonCsv(compare(f), { describe: describeTaskDiff });
  assert.match(csv, /"Finish","2026-01-23","2026-01-21","2026-01-19"/);
  assert.match(csv, /"Finish change \(days\)","",-2,-4/);
  assert.match(csv, /"Cost — 1 Labour",500,300,500/);
  assert.match(csv, /"Became critical","",0,1/);
});

test("the Gantt ghost is the scenario's own dates, in a baseline's shape", () => {
  const f = fixture();
  const ghost = scenarioGhost(f.sheet, f.shorter)!;
  assert.equal(ghost.rows[f.ids.excavate].finish, "2026-01-07", "Excavate 3d in Shorter dig");
  assert.equal(ghost.rows[f.ids.pour].finish, "2026-01-21");
  assert.equal(f.sheet.baselines.length, 0, "nothing is stored as a baseline");
});

test("⛔ comparisonBars: a scenario on the Gantt is the bars AND the words — the baseline otherwise (0.6.5 accessibility re-walk)", () => {
  const f = fixture();
  // A baseline whose Excavate finish no scenario has, so which one came back is unmistakable.
  const bl = { id: "bl_1", name: "Contract", takenAt: "2026-01-01", takenBy: "", partial: false, rows: { [f.ids.excavate]: { start: "2026-01-05", finish: "2026-01-30", durationDays: 20, cost: null } } };
  const sheet = { ...f.sheet, baselines: [bl], schedule: { ...f.sheet.schedule, primaryBaselineId: "bl_1" } } as Sheet;

  const shown = comparisonBars(sheet, null, f.shorter.id);
  assert.equal(shown.baseline?.rows[f.ids.excavate].finish, "2026-01-07", "the scenario's dates are the bars");
  assert.equal(shown.comparedTo, "scenario “Shorter dig”", "and the timeline says it is against that scenario, by name");

  const plain = comparisonBars(sheet, null, null);
  assert.equal(plain.baseline?.id, "bl_1", "no scenario shown: the primary baseline");
  assert.equal(plain.comparedTo, undefined, "and the words stay the baseline's");

  const gone = comparisonBars(sheet, null, "scn_discarded");
  assert.equal(gone.baseline?.id, "bl_1", "a scenario no longer on the schedule falls back to the baseline");
  assert.equal(gone.comparedTo, undefined);
});

// ── adopt ───────────────────────────────────────────────────────────────────

test("adopt: the merge-back of EVERY scenario row plus every live row it dropped", () => {
  const f = fixture();
  const ids = adoptionRowIds(f.sheet, f.reseq);
  assert.deepEqual(
    [...ids].sort(),
    [f.ids.excavate, f.ids.blinding, f.ids.pour, f.ids.snagging, f.ids.fence].sort(),
  );
});

test("⚠⚠ adopt is ONE undo step, and leaves the schedule exactly the scenario's", async () => {
  const f = fixture();
  const st = useSheetStore.getState();
  st.setSheet(f.sheet);
  const before = useSheetStore.getState().sheet;
  const past = useSheetStore.getState().past.length;

  const preview = await conductor.dispatch("schedule.scenario.adopt", { scenarioId: "Resequence" }, { consent: "proposal" });
  assert.equal(preview.ok, true);
  const p = preview.result as { applied: boolean; changed: number; added: number; removed: number; sentence: string };
  assert.equal(p.applied, false);
  assert.equal(useSheetStore.getState().sheet, before, "a preview changed the schedule");
  assert.deepEqual([p.changed, p.added, p.removed], [2, 1, 1]);
  assert.match(p.sentence, /2 tasks change, 1 added, 1 removed\. The finish moves 2026-01-23 → 2026-01-19 \(4 days earlier\)/);

  const refused = await conductor.dispatch("schedule.scenario.adopt", { scenarioId: "scn_reseq", apply: true });
  assert.equal(refused.ok, false, "adopting without consent must be refused — it is guarded like a merge");

  const done = await conductor.dispatch("schedule.scenario.adopt", { scenarioId: "scn_reseq", apply: true }, { consent: "proposal" });
  assert.equal(done.ok, true);
  assert.equal((done.result as { applied: boolean }).applied, true);
  const after = useSheetStore.getState().sheet;
  assert.equal(useSheetStore.getState().past.length, past + 1, "adopting is exactly one undo step");

  const byId = (rows: Row[]) => [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  assert.deepEqual(byId(after.rows), byId(f.reseq.rows), "the rows are exactly the scenario's");
  assert.deepEqual(after.schedule, f.reseq.schedule, "and so are the schedule settings");
  assert.equal(after.scenarios.length, 2, "the scenario is kept, as after any merge");
  assert.equal(useSheetStore.getState().derived?.projectFinish, "2026-01-19");

  useSheetStore.getState().undo();
  const undone = useSheetStore.getState().sheet;
  assert.deepEqual(undone.rows, before.rows, "one Undo puts every row back");
  assert.deepEqual(undone.schedule, before.schedule);
});

test("adopt: a scenario that does not schedule is refused, and nothing changes", async () => {
  const f = fixture();
  const predCol = f.sheet.columns.find((c) => c.system === "predecessors")!.id;
  f.shorter.rows = f.shorter.rows.map((r) => (String(r.id) === f.ids.excavate ? { ...r, cells: { ...r.cells, [predCol]: [`${f.ids.pour}:FS:0`] } } : r));
  useSheetStore.getState().setSheet(f.sheet);
  const before = useSheetStore.getState().sheet;
  const r = await conductor.dispatch("schedule.scenario.adopt", { scenarioId: "scn_shorter", apply: true }, { consent: "proposal" });
  assert.equal(r.ok, true);
  assert.equal((r.result as { applied: boolean }).applied, false);
  assert.equal(useSheetStore.getState().sheet, before);
});

// ── pinned by the 0.6.5 mutation sweep ──────────────────────────────────────────────────────────

test("versions: FOUR is allowed — the upper bound is inclusive, five is refused", () => {
  const f = fixture();
  const third = forkScenario(f.sheet, { id: "scn_third", name: "Third", createdAt: "2026-10-19T00:00:00Z" });
  const fourth = forkScenario(f.sheet, { id: "scn_fourth", name: "Fourth", createdAt: "2026-10-19T00:00:00Z" });
  f.sheet = { ...f.sheet, scenarios: [f.shorter, f.reseq, third, fourth] };
  const four = compareScenarios(f.sheet, [CURRENT_SCHEDULE, "scn_shorter", "scn_reseq", "scn_third"], { pool: [mason] });
  assert.ok(!("error" in four), "error" in four ? four.error : "");
  assert.equal(four.sides.length, 4);
  const five = compareScenarios(f.sheet, [CURRENT_SCHEDULE, "scn_shorter", "scn_reseq", "scn_third", "scn_fourth"]);
  assert.ok("error" in five);
});

test("diffTask: priced at NOTHING against unpriced is a cost change of 0 — written '0', with no sign", () => {
  const s = { start: "2026-01-05", finish: "2026-01-09", startDay: 1, finishDay: 5, durationDays: 5, totalFloat: 0, critical: true, links: [], cost: null };
  const d = diffTask(s, { ...s, cost: 0 });
  assert.equal(d.costDelta, 0);
  assert.equal(describeTaskDiff(d), "cost 0");
  assert.equal(describeTaskDiff(diffTask(s, { ...s, cost: 250 })), "cost +250", "control: a priced side against unpriced");
});

test("summary: cost by code is reported only with costing ON and a chart of accounts", () => {
  const f = fixture();
  const noCodes = compareScenarios(f.sheet, [CURRENT_SCHEDULE, "scn_shorter"], { pool: [mason] });
  assert.ok(!("error" in noCodes));
  assert.deepEqual(noCodes.sides.map((s) => s.costByCode), [null, null], "no codes: nothing to split by");
  const off = compareScenarios({ ...f.sheet, costingEnabled: false }, [CURRENT_SCHEDULE, "scn_shorter"], { pool: [mason], codes });
  assert.ok(!("error" in off));
  assert.deepEqual(off.sides.map((s) => s.costByCode), [null, null], "costing off: no cost at all");
  // Control: both present, and it is reported.
  assert.notEqual(compare(f).sides[0].costByCode, null);
});

test("a reference with a cycle: the other versions carry NO delta against it — cost included", () => {
  const f = fixture();
  const predCol = f.sheet.columns.find((c) => c.system === "predecessors")!.id;
  f.shorter.rows = f.shorter.rows.map((r) => (String(r.id) === f.ids.excavate ? { ...r, cells: { ...r.cells, [predCol]: [`${f.ids.pour}:FS:0`] } } : r));
  const cmp = compareScenarios(f.sheet, ["scn_shorter", CURRENT_SCHEDULE], { pool: [mason], codes });
  assert.ok(!("error" in cmp));
  assert.match(cmp.blocked ?? "", /cycle/);
  const cur = cmp.sides[1];
  assert.equal(cur.finish, "2026-01-23", "control: the current schedule still schedules");
  assert.equal(cur.cost, 500, "control: and is priced");
  assert.equal(cur.finishDeltaDays, null);
  assert.equal(cur.costDelta, null);
  assert.equal(cur.becameCritical, 0);
  assert.equal(cur.leftCritical, 0);
});

test("adoptionSentence: the finish clause needs BOTH finishes, and the cost clause a non-zero delta", () => {
  const f = fixture();
  const cmp = compare(f, [CURRENT_SCHEDULE, "scn_shorter"]);
  const say = (side: Partial<ScenarioComparison["sides"][number]>) =>
    adoptionSentence({ ...cmp, sides: [cmp.sides[0], { ...cmp.sides[1], ...side }] }, f.shorter, f.sheet);
  const full = say({});
  assert.match(full, / The finish moves 2026-01-23 → 2026-01-21 \(2 days earlier\)\./);
  assert.match(full, / Cost −200\./);
  assert.doesNotMatch(say({ costDelta: 0 }), /Cost/, "no change in cost, nothing said");
  assert.doesNotMatch(say({ costDelta: null }), /Cost/, "an unknown delta is not 'Cost 0'");
  assert.doesNotMatch(say({ finish: null, finishDeltaDays: null }), /finish/, "a version that does not schedule has no finish to move to");
});

/** An action's answer — and the dispatch must have succeeded for it to mean anything. */
const answer = async (name: string, params: Record<string, unknown>) => {
  const r = await conductor.dispatch(name, params);
  assert.ok(r.ok, `${name} failed to dispatch`);
  return r.result as Record<string, unknown>;
};

test("view.compareScenarios opens with the versions it found, and refuses a schedule with no scenario", async () => {
  const f = fixture();
  useSheetStore.getState().setSheet(f.sheet);
  assert.deepEqual(await answer("view.compareScenarios", {}), { opened: "compare scenarios", versions: ["Current schedule", "Shorter dig", "Resequence"] });
  useSheetStore.getState().setSheet({ ...f.sheet, scenarios: [] });
  assert.match(String((await answer("view.compareScenarios", {})).error), /no scenarios yet/);
});

test("view.compareScenario shows the one named — by id or by name — and null stops", async () => {
  const f = fixture();
  useSheetStore.getState().setSheet(f.sheet);
  assert.deepEqual(await answer("view.compareScenario", { scenario: "scn_reseq" }), { showing: { id: "scn_reseq", name: "Resequence" } });
  assert.deepEqual(await answer("view.compareScenario", { scenario: "Resequence" }), { showing: { id: "scn_reseq", name: "Resequence" } });
  assert.deepEqual(await answer("view.compareScenario", { scenario: null }), { showing: null });
});

test("schedule.scenario.exportComparison: CSV when asked for CSV, and the summary counts its tasks in words", async () => {
  const f = fixture();
  useSheetStore.getState().setSheet(f.sheet);
  const csv = await answer("schedule.scenario.exportComparison", { versions: [CURRENT_SCHEDULE, "scn_shorter"], format: "csv" });
  assert.equal(csv.artifact, "csv");
  assert.equal(csv.summary, "2 versions, 4 tasks");
  const xlsx = await answer("schedule.scenario.exportComparison", { versions: [CURRENT_SCHEDULE, "scn_shorter"] });
  assert.equal(xlsx.artifact, "xlsx", "control: the default is XLSX");
});

test("the comparison as XLSX: every cell where the table puts it, the header rows bold, the sheet's size and widths (0.6.5 mutation sweep)", async () => {
  const cmp = compare(fixture(), [CURRENT_SCHEDULE, "scn_shorter"]);
  const table = comparisonTable(cmp, { describe: describeTaskDiff });
  const xml = partText(await readZip(comparisonXlsx(cmp, 0, { describe: describeTaskDiff })), "xl/worksheets/sheet1.xml")!;
  const width = Math.max(...table.map((r) => r.length));
  assert.ok(table.some((r) => r.length < width), "control: the rows are not all one width");
  assert.ok(table.flat().some((c) => c === null || c === ""), "control: some cells are empty");
  assert.match(xml, new RegExp(`<dimension ref="A1:${cellRef(width - 1, table.length)}"/>`));
  const cols = [...xml.matchAll(/<col min="(\d+)" max="\d+" width="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(cols, [[1, 32], ...Array.from({ length: width - 1 }, (_, i) => [i + 2, 14])]);
  const taskHeader = table.findIndex((r) => r[0] === "Task");
  assert.ok(taskHeader > 2, "control: the task list's header comes after the summary");
  for (const [i, row] of table.entries()) {
    for (const [c, v] of row.entries()) {
      const ref = cellRef(c, i + 1);
      const cell = new RegExp(`<c r="${ref}"( t="inlineStr")?( s="1")?>`).exec(xml);
      if (v === null || v === "") {
        assert.equal(cell, null, `${ref} is empty in the table and written in the sheet`);
        continue;
      }
      assert.ok(cell, `${ref} (${String(v)}) is not in the sheet`);
      if (typeof v === "number") {
        assert.match(xml, new RegExp(`<c r="${ref}"><v>${v}</v></c>`), `${ref} is a number cell`);
      } else {
        assert.equal(cell[1], ' t="inlineStr"', `${ref} is a text cell`);
        const bold = i === 0 || i === 1 || i === taskHeader || (c === 0 && i < taskHeader);
        assert.equal(cell[2] !== undefined, bold, `${ref} bold`);
      }
    }
  }
});

test("the Gantt ghost: none for a scenario the ENGINE cannot schedule — it answers with no tasks, not a ghost of nothing", () => {
  const f = fixture();
  // A project calendar with no working weekday: the engine throws and the bridge answers a result
  // with NO tasks and no cycles — a ghost built from it would be an empty baseline drawn as if real.
  const unschedulable: Scenario = {
    ...f.shorter,
    schedule: { ...f.shorter.schedule, projectCalendar: { id: "cal_none", name: "None", workdays: [] } },
  };
  assert.equal(scenarioGhost(f.sheet, unschedulable), undefined);
});

test("the Gantt ghost: none for a scenario that does not schedule — a cycle, or no rows at all", () => {
  const f = fixture();
  const predCol = f.sheet.columns.find((c) => c.system === "predecessors")!.id;
  const cyclic: Scenario = {
    ...f.shorter,
    rows: f.shorter.rows.map((r) => (String(r.id) === f.ids.excavate ? { ...r, cells: { ...r.cells, [predCol]: [`${f.ids.pour}:FS:0`] } } : r)),
  };
  assert.equal(scenarioGhost(f.sheet, cyclic), undefined);
  assert.equal(scenarioGhost(f.sheet, { ...f.shorter, rows: [] }), undefined);
  assert.notEqual(scenarioGhost(f.sheet, f.reseq), undefined, "control: one that schedules has a ghost");
});
