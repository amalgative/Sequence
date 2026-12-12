/**
 * §4.10's scenario fork, diff and merge.
 *
 * ⚠ The load-bearing assertions are the sandbox (a fork must not reach back into
 * the live sheet) and the COST half of the diff — §4.10 promises "every date and
 * cost movement", and the cost half is the reason `spec.md` §20 put §4.10 a
 * release phase behind §8.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { forkScenario, mergeScenario, type Scenario } from "../model/scenario";
import { diffScenario } from "./scenarioDiff";
import { appendRow, createScheduleSheet } from "../model/factory";
import { ResourceSchema, type Resource } from "../model/resource";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import type { Row, Sheet } from "../model";

const mason: Resource = ResourceSchema.parse({
  id: "res_mason",
  kind: "person",
  name: "A. Mason",
  rates: [{ id: newId("rate"), name: "standard", amount: 100, unit: "day", effectiveFrom: null }],
});

/** Two five-day rows in a chain, the first costed. */
function liveSheet(): { sheet: Sheet; ids: string[] } {
  const base = createScheduleSheet("Programme");
  const nameCol = base.columns[0].id;
  const durCol = base.columns.find((c) => c.system === "duration")!.id;
  const predCol = base.columns.find((c) => c.system === "predecessors")!.id;

  const rows: Row[] = [];
  const a = appendRow(rows, { [nameCol]: "Excavate", [durCol]: "5d" });
  rows.push(a);
  const b = appendRow(rows, {
    [nameCol]: "Blinding",
    [durCol]: "5d",
    [predCol]: [`${a.id}:FS:0`],
  });
  rows.push(b);

  const sheet: Sheet = {
    ...base,
    rows,
    costingEnabled: true,
    resourcingEnabled: true,
    assignments: {
      [String(a.id)]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: mason.id })],
    },
  };
  return { sheet, ids: [String(a.id), String(b.id)] };
}

const fork = (sheet: Sheet, name = "Recovery"): Scenario =>
  forkScenario(sheet, { id: newId("scenario"), name, createdAt: "2026-08-12T00:00:00Z" });

// ── the fork ─────────────────────────────────────────────────────────────────

test("a fork carries rows, columns and schedule — and NOT baselines or comments", () => {
  const { sheet } = liveSheet();
  const s = fork(sheet);
  assert.equal(s.rows.length, sheet.rows.length);
  assert.equal(s.columns.length, sheet.columns.length);
  assert.equal(s.name, "Recovery");
  // ⚠ A baseline is a contractual position (§5.1); forking one would create a
  // second thing claiming to be what was promised.
  assert.equal("baselines" in s, false);
  assert.equal("comments" in s, false);
});

test("⚠⚠ a fork is SANDBOXED — editing it cannot reach the live sheet", () => {
  // §4.10's word is "sandboxed", and a shared row object would make that false
  // in the quietest possible way: the live programme changing because somebody
  // typed in a what-if.
  //
  // ⚠ This pins the PROPERTY, not a mechanism. Removing `forkScenario`'s
  // `structuredClone` calls does not fail it — zod rebuilds every object it
  // parses, so the copy is already deep. That is worth knowing rather than
  // "fixing": the assertion is about what must stay true, not about how.
  const { sheet, ids } = liveSheet();
  const s = fork(sheet);
  const nameCol = sheet.columns[0].id;

  s.rows.find((r) => String(r.id) === ids[0])!.cells[nameCol] = "MUTATED";
  assert.equal(
    sheet.rows.find((r) => String(r.id) === ids[0])!.cells[nameCol],
    "Excavate",
    "the live sheet was mutated through the scenario",
  );
});

// ── the diff ─────────────────────────────────────────────────────────────────

test("an untouched fork differs in nothing, and that is not an error", () => {
  const { sheet } = liveSheet();
  const d = diffScenario(sheet, fork(sheet), [mason]);
  assert.equal(d.blocked, undefined, "an identical fork reported a failure");
  assert.deepEqual(d.changed, []);
  assert.deepEqual(d.added, []);
  assert.deepEqual(d.removed, []);
  assert.equal(d.unchangedCount, 2);
  assert.equal(d.projectFinish.deltaDays, 0);
});

test("§4.10's DATE movement, with the knock-on to the project finish", () => {
  const { sheet, ids } = liveSheet();
  const s = fork(sheet);
  const durCol = sheet.columns.find((c) => c.system === "duration")!.id;
  // Stretch the first row: it and its successor both move.
  s.rows.find((r) => String(r.id) === ids[0])!.cells[durCol] = "10d";

  const d = diffScenario(sheet, s, [mason]);
  assert.equal(d.blocked, undefined);
  assert.ok(d.changed.length >= 1, "a five-day stretch moved nothing");
  assert.ok(d.projectFinish.deltaDays > 0, "the finish did not move");

  const first = d.changed.find((c) => c.rowId === ids[0])!;
  assert.ok(first.after!.finish > first.before!.finish);
});

test("⚠⚠ §4.10's COST movement — the half that made this wait for §8", () => {
  // "Scenarios show a diff against the live sheet: rows added, removed, and
  // every date AND COST movement." Built before §8.2 this would have shipped
  // reporting one of the two.
  const { sheet, ids } = liveSheet();
  const s = fork(sheet);
  const durCol = sheet.columns.find((c) => c.system === "duration")!.id;
  // Doubling the costed row's duration doubles its resource cost.
  s.rows.find((r) => String(r.id) === ids[0])!.cells[durCol] = "10d";

  const d = diffScenario(sheet, s, [mason]);
  const first = d.changed.find((c) => c.rowId === ids[0])!;
  assert.ok(first.costBefore !== null && first.costAfter !== null, "no cost on either side");
  assert.ok(first.costAfter! > first.costBefore!, "a longer costed row did not cost more");
  assert.equal(first.costDelta, first.costAfter! - first.costBefore!);
  assert.ok((d.cost.delta ?? 0) > 0, "the programme total did not move");
});

test("⚠ an UNCOSTED row reports null cost, not zero", () => {
  // Otherwise every uncosted row in a scenario reads as a saving of nothing and
  // clutters the diff.
  const { sheet, ids } = liveSheet();
  const s = fork(sheet);
  const durCol = sheet.columns.find((c) => c.system === "duration")!.id;
  s.rows.find((r) => String(r.id) === ids[1])!.cells[durCol] = "9d";

  const d = diffScenario(sheet, s, [mason]);
  const second = d.changed.find((c) => c.rowId === ids[1])!;
  assert.equal(second.costBefore, null);
  assert.equal(second.costAfter, null);
  assert.equal(second.costDelta, null);
});

test("rows ADDED and REMOVED are reported separately from changes", () => {
  const { sheet, ids } = liveSheet();
  const s = fork(sheet);
  const nameCol = sheet.columns[0].id;
  const durCol = sheet.columns.find((c) => c.system === "duration")!.id;

  // Add one, remove the other.
  const extra = appendRow(s.rows, { [nameCol]: "Extra dewatering", [durCol]: "3d" });
  s.rows.push(extra);
  s.rows = s.rows.filter((r) => String(r.id) !== ids[1]);

  const d = diffScenario(sheet, s, [mason]);
  assert.deepEqual(d.added.map((r) => r.name), ["Extra dewatering"]);
  assert.deepEqual(d.removed.map((r) => r.name), ["Blinding"]);
  // ⚠ A removed row's name comes from the LIVE sheet — it exists nowhere else.
  assert.equal(d.removed[0].before !== null, true);
  assert.equal(d.removed[0].after, null);
});

test("⚠ a cycle in EITHER side blocks the diff with a reason", () => {
  const { sheet, ids } = liveSheet();
  const s = fork(sheet);
  const predCol = sheet.columns.find((c) => c.system === "predecessors")!.id;
  // Make the first row depend on the second, closing the loop.
  s.rows.find((r) => String(r.id) === ids[0])!.cells[predCol] = [`${ids[1]}:FS:0`];

  const d = diffScenario(sheet, s, [mason]);
  assert.match(d.blocked ?? "", /cycle/i);
  assert.deepEqual(d.changed, [], "a blocked diff still reported changes");
});

// ── the merge ────────────────────────────────────────────────────────────────

test("⚠⚠ merging returns a NEW sheet and mutates nothing", () => {
  const { sheet, ids } = liveSheet();
  const s = fork(sheet);
  const durCol = sheet.columns.find((c) => c.system === "duration")!.id;
  s.rows.find((r) => String(r.id) === ids[0])!.cells[durCol] = "10d";

  const before = JSON.stringify(sheet);
  const merged = mergeScenario(sheet, s, [ids[0]]);
  assert.equal(JSON.stringify(sheet), before, "the live sheet was mutated");
  assert.equal(merged.rows.find((r) => String(r.id) === ids[0])!.cells[durCol], "10d");
});

test("only the ACCEPTED rows come across — §4.10's row by row", () => {
  const { sheet, ids } = liveSheet();
  const s = fork(sheet);
  const durCol = sheet.columns.find((c) => c.system === "duration")!.id;
  s.rows.find((r) => String(r.id) === ids[0])!.cells[durCol] = "10d";
  s.rows.find((r) => String(r.id) === ids[1])!.cells[durCol] = "20d";

  const merged = mergeScenario(sheet, s, [ids[0]]);
  assert.equal(merged.rows.find((r) => String(r.id) === ids[0])!.cells[durCol], "10d");
  assert.equal(
    merged.rows.find((r) => String(r.id) === ids[1])!.cells[durCol],
    "5d",
    "an unaccepted row came across anyway",
  );
  // ⚠ An empty acceptance changes nothing.
  assert.equal(JSON.stringify(mergeScenario(sheet, s, [])), JSON.stringify(sheet));
});

test("⚠ accepting an ADDED row inserts it; accepting a REMOVED one deletes it", () => {
  // Merging is not "copy the changed cells" — §4.10's diff includes rows added
  // and removed, so accepting one has to mean what it says.
  const { sheet, ids } = liveSheet();
  const s = fork(sheet);
  const nameCol = sheet.columns[0].id;
  const extra = appendRow(s.rows, { [nameCol]: "Extra dewatering" });
  s.rows.push(extra);
  s.rows = s.rows.filter((r) => String(r.id) !== ids[1]);

  const merged = mergeScenario(sheet, s, [String(extra.id), ids[1]]);
  assert.ok(merged.rows.some((r) => String(r.id) === String(extra.id)), "the added row was not inserted");
  assert.ok(!merged.rows.some((r) => String(r.id) === ids[1]), "the removed row survived");
});

test("⚠⚠ the DATA DATE only crosses on a whole-scenario merge", () => {
  // §4.7 makes it a property of the programme, not of a row, so merging three
  // rows out of forty must not silently re-date the live schedule.
  const { sheet, ids } = liveSheet();
  const s = fork(sheet);
  s.schedule = { ...s.schedule, dataDate: "2026-06-01" };

  const partial = mergeScenario(sheet, s, [ids[0]]);
  assert.notEqual(partial.schedule.dataDate, "2026-06-01", "a partial merge re-dated the programme");

  const whole = mergeScenario(sheet, s, ids);
  assert.equal(whole.schedule.dataDate, "2026-06-01");
});

test("⚠ columns are never merged", () => {
  // A scenario that added a column changes the programme's SHAPE rather than its
  // plan, and folding that in silently would let a what-if restructure the sheet.
  const { sheet, ids } = liveSheet();
  const s = fork(sheet);
  const extraCol = { ...s.columns[0], id: newId("column"), name: "What-if only" };
  s.columns = [...s.columns, extraCol];

  const merged = mergeScenario(sheet, s, ids);
  assert.equal(merged.columns.length, sheet.columns.length);
  assert.ok(!merged.columns.some((c) => c.id === extraCol.id));
});
