/**
 * Undo carries the CURRENT sheet's run log and look-ahead settings into the sheet it restores — on
 * purpose, within one schedule: undo reverses a run's edits, not the record that it ran, and
 * choosing a look-ahead window is not an edit (`carryRuns`).
 *
 * ⚠⚠ ACROSS a replacement it is a leak. Opening the Worked example goes through `setSheet`, which
 * is an undoable commit; undoing back to schedule A handed A the DEMO's run log and look-ahead
 * settings, and saving A would have written them into A's file. The restored schedule keeps its own.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createScheduleSheet, demoSheet } from "../model/factory";
import { AutomationRunSchema, type AutomationRun } from "../model/automation";
import { LookaheadSettingsSchema } from "../model/lookAheadSettings";

const store = () => useSheetStore.getState();

const run = (id: string, at: number): AutomationRun =>
  AutomationRunSchema.parse({ id, ruleId: "rule_1", ruleName: "Notify", at, outcome: "ran", cause: "probe" });

/** Schedule A, open, with its own look-ahead settings and run log. */
function openA() {
  store().setSheet(createScheduleSheet("Schedule A"));
  store().addRow();
  store().setLookAheadSettings({ length: 8, unit: "weeks", start: "nextMonday", printSize: "a0" });
  store().recordAutomationRuns([run("arn_a1", 1000)]);
  const a = store().sheet;
  assert.equal(a.automationRuns?.length, 1, "control: A has a run log");
  return a;
}

test("undoing back across an opened Worked example restores A with A's OWN runs and look-ahead settings", () => {
  const a = openA();
  const aSettings = JSON.stringify(a.lookAhead);
  store().setSheet(demoSheet());
  // The demo's own window and log — distinct from A's, so a leak is visible.
  store().setLookAheadSettings({ length: 2, unit: "weeks", start: "dataDate", printSize: "a3" });
  store().recordAutomationRuns([run("arn_demo", 2000)]);
  assert.notEqual(store().sheet.id, a.id, "control: the Worked example is a different schedule");

  store().undo();
  const back = store().sheet;
  assert.equal(back.id, a.id, "control: undo went back to A");
  assert.equal(JSON.stringify(back.lookAhead), aSettings, "A came back with the Worked example's look-ahead settings");
  assert.deepEqual(back.automationRuns?.map((r) => r.id), ["arn_a1"], "A came back with the Worked example's run log");

  // And redo forward again: the demo keeps ITS own, not A's.
  store().redo();
  assert.equal(LookaheadSettingsSchema.parse(store().sheet.lookAhead).length, 2, "redo handed the demo A's settings");
  assert.deepEqual(store().sheet.automationRuns?.map((r) => r.id), ["arn_demo"], "redo handed the demo A's run log");
});

test("the control: an undo WITHIN one schedule still carries its latest runs and settings, as designed", () => {
  openA();
  const s = store().sheet;
  store().setCell(s.rows[0].id, s.columns[0].id, "Renamed");
  store().recordAutomationRuns([run("arn_a2", 3000)]);
  store().setLookAheadSettings({ length: 12 });
  store().undo();
  assert.equal(store().sheet.rows[0].cells[s.columns[0].id] ?? null, null, "control: the edit was undone");
  assert.deepEqual(store().sheet.automationRuns?.map((r) => r.id), ["arn_a1", "arn_a2"], "undo rewound the run log");
  assert.equal(LookaheadSettingsSchema.parse(store().sheet.lookAhead).length, 12, "undo rewound the look-ahead window");
});
