/**
 * Editing a scenario through the doors a person and an agent use (0.6.5) — `schedule.scenario.edit`
 * and `.stopEditing`, the menu item that greys while the live schedule is on screen, and Compare and
 * Adopt reading the scenario's edits as they are made while still calling the LIVE schedule "current".
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { liveSheet, useSheetStore } from "../store/sheetStore";
import { appendRow, createScheduleSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import { greyedWhy, UNAVAILABLE } from "../ui/actionAvailability";
import { describe } from "../ui/resultSentence";
import type { Row, RowId, Sheet } from "../model";

const store = () => useSheetStore.getState();
const SCN = "scn_recovery000000000000001";

/** Dig 5d → Pour 3d. Live finish Tue 10 Nov 2026; the scenario starts identical. */
function fixture() {
  const base = createScheduleSheet("Programme");
  const name = base.columns[0]!.id as string;
  const dur = base.columns.find((c) => c.system === "duration")!.id as string;
  const pred = base.columns.find((c) => c.system === "predecessors")!.id as string;
  const rows: Row[] = [];
  const dig = appendRow(rows, { [name]: "Dig", [dur]: "5d" });
  rows.push(dig);
  const pour = appendRow(rows, { [name]: "Pour", [dur]: "3d", [pred]: [`${dig.id}:FS:0`] });
  rows.push(pour);
  const sheet: Sheet = { ...base, rows, schedule: { ...base.schedule, projectStart: "2026-11-02" } };
  store().setSheet({ ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-19T00:00:00Z" })] });
  return { dig: dig.id as RowId, pour: pour.id as RowId, dur };
}

const result = async (name: string, params: Record<string, unknown>, consent?: "proposal") => {
  const r = await conductor.dispatch(name, params, consent ? { consent } : undefined);
  assert.equal(r.ok, true, `${name} failed: ${String((r as { error?: unknown }).error)}`);
  return r.result as Record<string, unknown>;
};

test("⛔ both actions are registered with plain-English summaries", () => {
  for (const name of ["schedule.scenario.edit", "schedule.scenario.stopEditing"]) {
    const a = conductor.list().find((x) => x.name === name);
    assert.ok(a, `${name} is not registered`);
    assert.ok(a.summary.length > 20 && !/§|spec\.md/.test(a.summary), `${name}'s summary is not for people: ${a.summary}`);
  }
});

test("⛔ schedule.scenario.edit opens a scenario BY NAME, and stopEditing returns", async () => {
  const f = fixture();
  const opened = await result("schedule.scenario.edit", { scenarioId: "Recovery" });
  assert.deepEqual(opened.editing, { id: SCN, name: "Recovery" });
  assert.equal(store().scenarioEdit?.scenarioId, SCN);
  store().setCell(f.pour, f.dur as never, "9d");
  const left = await result("schedule.scenario.stopEditing", {});
  assert.deepEqual(left, { returned: true, scenario: "Recovery", changed: true });
  assert.equal(store().scenarioEdit, null);
  assert.match(describe("schedule.scenario.stopEditing", left)?.kind === "notice" ? (describe("schedule.scenario.stopEditing", left) as { text: string }).text : "", /Recovery" keeps your edits/);
});

test("⛔ an unknown scenario, and returning with none open, are refused in words", async () => {
  fixture();
  assert.match(String((await result("schedule.scenario.edit", { scenarioId: "Nope" })).error), /No scenario called "Nope"/);
  assert.match(String((await result("schedule.scenario.stopEditing", {})).error), /No scenario is open/);
});

test("⛔ Return to the live schedule greys, saying why, while the live schedule is on screen", () => {
  const idle = { view: {}, rows: [], baselines: 0 } as never;
  assert.equal(greyedWhy("schedule.scenario.stopEditing", undefined, { state: { canUndo: false, canRedo: false, scenarioOpen: false }, idle }), UNAVAILABLE.stopEditing);
  assert.equal(greyedWhy("schedule.scenario.stopEditing", undefined, { state: { canUndo: false, canRedo: false, scenarioOpen: true }, idle }), null);
  // ⚠ A caller that does not know (the field absent) greys nothing by it — `AvailabilityState`'s rule.
  assert.equal(greyedWhy("schedule.scenario.stopEditing", undefined, { state: { canUndo: false, canRedo: false }, idle }), null);
});

test("⛔ Compare while editing: 'current' is the LIVE schedule, and the scenario is compared with its edits", async () => {
  const f = fixture();
  await result("schedule.scenario.edit", { scenarioId: SCN });
  store().setCell(f.dig, f.dur as never, "2d"); // three working days earlier
  const cmp = await result("schedule.scenario.compare", { versions: ["current", SCN] });
  const sides = cmp.sides as { name: string; finish: string; finishDeltaDays: number }[];
  assert.equal(sides[0]!.finish, "2026-11-11", "the current schedule is the live one, unedited");
  assert.equal(sides[1]!.finish, "2026-11-06", "the scenario includes the edit made a moment ago");
  assert.ok(sides[1]!.finishDeltaDays < 0);
});

test("⛔ Adopt while editing returns to the live schedule and makes it match the scenario — one Undo puts it back", async () => {
  const f = fixture();
  await result("schedule.scenario.edit", { scenarioId: SCN });
  store().setCell(f.dig, f.dur as never, "2d");
  // ⚠ And a task the scenario DELETED: adopting must delete it from the live schedule. Which rows
  // that means is read off the LIVE schedule — off the scenario on screen there is nothing to delete.
  const extra = store().addRow(f.pour, "below");
  store().stopEditingScenario();
  store().addRow(f.pour, "below"); // a live-only task the scenario does not have
  const liveOnly = store().sheet.rows[store().sheet.rows.length - 1]!.id;
  await result("schedule.scenario.edit", { scenarioId: SCN });
  const adopted = await result("schedule.scenario.adopt", { scenarioId: SCN, apply: true }, "proposal");
  assert.equal(adopted.applied, true, JSON.stringify(adopted));
  assert.equal(store().scenarioEdit, null);
  assert.equal(store().derived!.projectFinish, "2026-11-06", "the live schedule now finishes when the scenario does");
  assert.ok(store().sheet.rows.some((r) => r.id === extra), "the task the scenario added came across");
  assert.ok(!store().sheet.rows.some((r) => r.id === liveOnly), "the task the scenario does not have was removed");
  store().undo();
  assert.equal(store().derived!.projectFinish, "2026-11-11", "one Undo puts the live schedule back");
  assert.equal(liveSheet(store()).scenarios[0]!.rows.find((r) => r.id === f.dig)!.cells[f.dur], "2d", "the scenario keeps its edit");
});

test("⛔ a baseline is refused through the action while a scenario is open, in words", async () => {
  fixture();
  await result("schedule.scenario.edit", { scenarioId: SCN });
  const r = await result("schedule.takeBaseline", { name: "Contract" });
  assert.match(String(r.error), /scenario is open/);
  assert.equal(store().sheet.baselines.length, 0);
});

test("⛔ the diff and the merge read the live schedule while a scenario is open", async () => {
  const f = fixture();
  await result("schedule.scenario.edit", { scenarioId: SCN });
  store().setCell(f.pour, f.dur as never, "6d");
  const diff = await result("schedule.scenario.diff", { scenarioId: SCN });
  const changed = diff.changed as { rowId: string }[];
  assert.deepEqual(changed.map((c) => c.rowId), [String(f.pour)], "diffed against itself, nothing would differ");
  // The merge's own diff (no `accept`: it reports and merges nothing), the same reading.
  const merge = await result("schedule.scenario.merge", { scenarioId: SCN }, "proposal");
  assert.equal(merge.applied, false);
  assert.deepEqual((merge.changed as { rowId: string }[]).map((c) => c.rowId), [String(f.pour)], "the merge diffed the scenario against itself");
  assert.equal(store().scenarioEdit?.scenarioId, SCN, "a merge that accepted nothing leaves the scenario open");
});
