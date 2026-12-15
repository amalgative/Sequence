/**
 * The model half of editing a scenario (0.6.5) — the four owned fields, the live schedule rebuilt
 * from the sheet on screen and the parked copy, and the stored scenario kept in step.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { contentOf, forkScenario, liveSheetOf, sameContent, withScenarioContent, SCENARIO_CONTENT_KEYS } from "./scenario";
import { appendRow, createScheduleSheet } from "./factory";
import { keepEditedScenario } from "../store/sheetStore";
import type { Row, Sheet } from ".";

const SCN = "scn_recovery000000000000001";
const OTHER = "scn_otherplan000000000000001";

function two(): { live: Sheet; onScreen: Sheet } {
  const base = createScheduleSheet("P");
  const rows: Row[] = [];
  rows.push(appendRow(rows, { [base.columns[0]!.id]: "Dig" }));
  const live: Sheet = { ...base, rows };
  const a = forkScenario(live, { id: SCN, name: "A", createdAt: "2026-10-19" });
  const b = forkScenario(live, { id: OTHER, name: "B", createdAt: "2026-10-19" });
  const withList = { ...live, scenarios: [a, b] };
  return { live: withList, onScreen: { ...withList, ...contentOf(a) } };
}

test("the four owned fields are exactly rows, columns, schedule settings and recurring patterns", () => {
  assert.deepEqual([...SCENARIO_CONTENT_KEYS].sort(), ["columns", "recurrences", "rows", "schedule"]);
});

test("⛔ liveSheetOf puts the PARKED four back over the sheet on screen — and nothing else", () => {
  const { live, onScreen } = two();
  const parked = contentOf(live);
  const rebuilt = liveSheetOf({ ...onScreen, name: "Renamed" }, parked);
  assert.equal(rebuilt.rows, live.rows);
  assert.equal(rebuilt.columns, live.columns);
  assert.equal(rebuilt.schedule, live.schedule);
  assert.equal(rebuilt.recurrences, live.recurrences);
  assert.equal(rebuilt.name, "Renamed", "a shared field comes from the sheet on screen");
  assert.equal(liveSheetOf(onScreen, null), onScreen, "no parked copy: the sheet on screen IS live");
});

test("⛔ liveSheetOf answers the SAME object while nothing changed — a React selector would loop otherwise", () => {
  const { live, onScreen } = two();
  const parked = contentOf(live);
  assert.equal(liveSheetOf(onScreen, parked), liveSheetOf(onScreen, parked));
  assert.notEqual(liveSheetOf(onScreen, parked), liveSheetOf(onScreen, contentOf(live)), "a different parked copy is a different answer");
});

test("⛔ withScenarioContent brings the named scenario up to the sheet on screen, and only that one", () => {
  const { onScreen } = two();
  const edited: Sheet = { ...onScreen, rows: [] };
  const synced = withScenarioContent(edited, SCN);
  assert.equal(synced.scenarios.find((s) => s.id === SCN)!.rows, edited.rows);
  assert.equal(synced.scenarios.find((s) => s.id === OTHER), onScreen.scenarios.find((s) => s.id === OTHER), "the other scenario is untouched");
  assert.equal(synced.scenarios.find((s) => s.id === SCN)!.name, "A", "its name and id are kept");
});

test("⛔ withScenarioContent returns the same sheet when already in step, and leaves an unknown id alone", () => {
  const { onScreen } = two();
  assert.equal(withScenarioContent(onScreen, SCN), onScreen);
  const edited: Sheet = { ...onScreen, rows: [] };
  assert.equal(withScenarioContent(edited, "scn_gone"), edited);
});

test("⛔ sameContent compares all four by reference", () => {
  const { live } = two();
  const c = contentOf(live);
  assert.equal(sameContent(c, { ...c }), true);
  for (const k of SCENARIO_CONTENT_KEYS) {
    assert.equal(sameContent(c, { ...c, [k]: Array.isArray(c[k]) ? [...(c[k] as unknown[])] : { ...(c[k] as object) } }), false, `${k} was not compared`);
  }
});

test("⛔ keepEditedScenario syncs a write only while a scenario is open — and to the one that is open", () => {
  const { live, onScreen } = two();
  const edited: Sheet = { ...onScreen, rows: [] };
  const edit = { scenarioId: SCN, live: contentOf(live), entry: contentOf(onScreen), livePast: [], liveFuture: [] };
  const synced = keepEditedScenario({ scenarioEdit: edit }, { sheet: edited }).sheet!;
  assert.equal(synced.scenarios.find((s) => s.id === SCN)!.rows, edited.rows);
  assert.equal(keepEditedScenario({ scenarioEdit: null }, { sheet: edited }).sheet, edited, "no scenario open: untouched");
  // A write that CLOSES the scenario in the same patch is not synced back into it.
  assert.equal(keepEditedScenario({ scenarioEdit: edit }, { sheet: edited, scenarioEdit: null }).sheet, edited);
  // One that OPENS it is.
  assert.notEqual(keepEditedScenario({ scenarioEdit: null }, { sheet: edited, scenarioEdit: edit }).sheet, edited);
});
