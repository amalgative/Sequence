/**
 * Recurring tasks and scenarios (0.6.5) — a fork carries the PATTERN, not only the occurrences.
 *
 * Before this a scenario held a recurring task's occurrence rows and none of `Sheet.recurrences`, so
 * "Change how it repeats…" found nothing to change inside a scenario, and adopting one left the live
 * pattern describing rows the scenario had moved. The claims:
 *   - forking copies the pattern, as its own object;
 *   - inside a scenario the pattern is the scenario's: changing how it repeats moves the scenario's
 *     occurrences and leaves the live pattern and rows alone;
 *   - adopting the scenario brings its pattern back with its rows;
 *   - a partial merge decides per SUMMARY row: an accepted summary takes the scenario's pattern (or
 *     loses the live one), and a summary nobody accepted keeps its live pattern.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { liveSheet, useSheetStore } from "./sheetStore";
import { createScheduleSheet } from "../model/factory";
import { adoptionRowIds, forkScenario, mergeScenario } from "../model/scenario";
import { RecurrencePatternSchema, RecurrenceSchema } from "../model/recurrence";
import type { Sheet } from "../model";

const store = () => useSheetStore.getState();
const SCN = "scn_meetings00000000000001";
const WEEKLY = RecurrencePatternSchema.parse({ every: "week", weekdays: [1], start: "2026-11-02", count: 3 });

function withMeeting() {
  const base = createScheduleSheet("Programme");
  store().setSheet({ ...base, schedule: { ...base.schedule, projectStart: "2026-11-02" } });
  const made = store().createRecurring({ name: "Site meeting", pattern: WEEKLY });
  assert.ok(!("error" in made));
  return made;
}

const fork = () => {
  const created = forkScenario(store().sheet, { id: SCN, name: "Thursdays", createdAt: "2026-10-19T00:00:00Z" });
  store().setSheet({ ...store().sheet, scenarios: [...store().sheet.scenarios, created] });
  return created;
};

test("⛔ forking copies the recurring pattern — as its own object", () => {
  const made = withMeeting();
  const created = fork();
  const live = store().sheet.recurrences[made.summaryId]!;
  assert.deepEqual(created.recurrences[made.summaryId], live);
  assert.notEqual(created.recurrences[made.summaryId], live, "a shared object would let a what-if edit the live pattern");
  assert.deepEqual(store().sheet.scenarios[0]!.recurrences, store().sheet.recurrences);
});

test("⛔ the store's fork carries it too", () => {
  const made = withMeeting();
  const created = store().forkScenario("Thursdays", "2026-10-19T00:00:00Z");
  assert.equal(created.recurrences[made.summaryId]!.weekdays.join(), "1");
});

test("⛔ inside a scenario, changing how it repeats moves the SCENARIO's occurrences — live is untouched", () => {
  const made = withMeeting();
  fork();
  const livePattern = store().sheet.recurrences[made.summaryId];
  const liveRows = store().sheet.rows;
  store().editScenario(SCN);
  assert.equal(store().sheet.recurrences[made.summaryId]!.weekdays.join(), "1", "the scenario's pattern is the one on screen");

  const edited = store().editRecurrence(made.summaryId, { ...WEEKLY, weekdays: [4] });
  assert.ok(!("error" in edited), JSON.stringify(edited));
  assert.equal(store().derived!.tasks.get(made.occurrences[0]!.rowId)!.start, "2026-11-05", "the first meeting is now a Thursday");
  assert.equal(store().sheet.scenarios[0]!.recurrences[made.summaryId]!.weekdays.join(), "4", "the stored scenario has the new pattern");

  const live = liveSheet(store());
  assert.equal(live.recurrences[made.summaryId], livePattern, "the live pattern was never written");
  assert.equal(live.rows, liveRows);

  store().stopEditingScenario();
  assert.equal(store().sheet.recurrences[made.summaryId]!.weekdays.join(), "1", "back on live, Mondays");
  assert.equal(store().derived!.tasks.get(made.occurrences[0]!.rowId)!.start, "2026-11-02");
});

test("⛔ adopting the scenario brings its pattern back with its rows", () => {
  const made = withMeeting();
  fork();
  store().editScenario(SCN);
  store().editRecurrence(made.summaryId, { ...WEEKLY, weekdays: [4] });
  store().stopEditingScenario();
  const sc = store().sheet.scenarios[0]!;
  store().mergeScenario(SCN, adoptionRowIds(store().sheet, sc));
  assert.equal(store().sheet.recurrences[made.summaryId]!.weekdays.join(), "4");
  assert.equal(store().derived!.tasks.get(made.occurrences[0]!.rowId)!.start, "2026-11-05");
});

test("⛔ a partial merge decides per SUMMARY row — accepted takes the scenario's, the rest keep live", () => {
  const base = createScheduleSheet("P");
  const pat = (weekday: number, occ: string[]) => RecurrenceSchema.parse({ ...WEEKLY, weekdays: [weekday], occurrences: occ });
  const live: Sheet = {
    ...base,
    recurrences: { row_a: pat(1, ["row_a1"]), row_b: pat(2, ["row_b1"]), row_c: pat(3, ["row_c1"]) },
  };
  const scenario = forkScenario(live, { id: SCN, name: "S", createdAt: "2026-10-19T00:00:00Z" });
  // The scenario changes A, stops B repeating, and leaves C as it was.
  scenario.recurrences = { row_a: pat(5, ["row_a1"]), row_c: live.recurrences.row_c! };
  scenario.rows = [];

  const merged = mergeScenario(live, scenario, ["row_a", "row_b"]).recurrences!;
  assert.equal(merged.row_a!.weekdays.join(), "5", "an accepted summary takes the scenario's pattern");
  assert.ok(!("row_b" in merged), "an accepted summary the scenario stopped repeating stops repeating");
  assert.equal(merged.row_c, live.recurrences.row_c, "a summary nobody accepted keeps its live pattern, the same object");

  const none = mergeScenario(live, scenario, ["row_c"]).recurrences!;
  assert.equal(none.row_a, live.recurrences.row_a, "A was not accepted, so it keeps Mondays");
  assert.ok("row_b" in none, "B was not accepted, so it keeps repeating");
});
