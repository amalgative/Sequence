/**
 * Editing a scenario's tasks directly (0.6.5) — at the STORE, where the swap lives (`ScenarioEdit`).
 *
 * The claims, each on a value the fixture makes different between the live schedule and the
 * scenario — never "something changed":
 *   - opening a scenario puts ITS rows on screen and parks the live schedule's untouched;
 *   - every kind of edit — a duration, a constraint date, a link added and removed, a row added and
 *     deleted — lands in the scenario's stored copy and never in the live schedule;
 *   - Undo inside works on the scenario's own history, which starts empty;
 *   - returning puts the live rows back and records the visit as ONE live undo step that takes
 *     back only the scenario's content — a live edit made before it survives that Undo;
 *   - a visit that changed nothing gives the live history back exactly, Redo included;
 *   - Merge and Adopt return to the live schedule first and land there; a file open returns first;
 *   - a colleague's edit meanwhile lands on the parked live rows; no automation hears a scenario edit;
 *   - a baseline is refused while one is open; a fragnet inserted into the open one reaches the screen.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { liveSheet, onCommitted, useSheetStore } from "./sheetStore";
import { appendRow, createScheduleSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import { FragnetSchema } from "../model/fragnet";
import type { Row, RowId, Sheet } from "../model";

const store = () => useSheetStore.getState();
const SCN = "scn_recovery000000000000001";
const OTHER = "scn_otherplan000000000000001";

interface Fixture {
  ids: { dig: RowId; pour: RowId; cure: RowId };
  col: { name: string; dur: string; pred: string; constraintDate: string; constraint: string };
  live: Sheet;
}

/**
 * Dig 5d → Pour 3d → Cure 2d on the live schedule; a scenario "Recovery" forked from it, plus a
 * second scenario "Other" so a lookup that confused the two would show.
 */
function fixture(): Fixture {
  const base = createScheduleSheet("Programme");
  const c = (system: string) => base.columns.find((x) => x.system === system)!.id as string;
  const col = { name: base.columns[0]!.id as string, dur: c("duration"), pred: c("predecessors"), constraintDate: c("constraintDate"), constraint: c("constraint") };
  const rows: Row[] = [];
  const add = (cells: Record<string, unknown>) => {
    const r = appendRow(rows, cells);
    rows.push(r);
    return r.id;
  };
  const dig = add({ [col.name]: "Dig", [col.dur]: "5d" });
  const pour = add({ [col.name]: "Pour", [col.dur]: "3d", [col.pred]: [`${dig}:FS:0`] });
  const cure = add({ [col.name]: "Cure", [col.dur]: "2d", [col.pred]: [`${pour}:FS:0`] });
  const sheet: Sheet = { ...base, rows, schedule: { ...base.schedule, projectStart: "2026-11-02" } };
  const scenarios = [
    forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-19T00:00:00Z" }),
    forkScenario(sheet, { id: OTHER, name: "Other", createdAt: "2026-10-19T00:00:00Z" }),
  ];
  store().setSheet({ ...sheet, scenarios });
  return { ids: { dig, pour, cure }, col, live: store().sheet };
}

const cell = (s: Sheet, rowId: RowId, colId: string) => s.rows.find((r) => r.id === rowId)?.cells[colId];
const scenario = (id = SCN) => store().sheet.scenarios.find((x) => x.id === id)!;

test("⛔ opening a scenario puts ITS rows on screen and parks the live schedule's untouched", () => {
  const f = fixture();
  // Make the scenario differ first, through the model, so "its rows" is checkable.
  const live = store().sheet;
  const forked = live.scenarios.map((s) =>
    s.id === SCN ? { ...s, rows: s.rows.map((r) => (r.id === f.ids.dig ? { ...r, cells: { ...r.cells, [f.col.dur]: "2d" } } : r)) } : s,
  );
  store().setSheet({ ...live, scenarios: forked });
  const liveRows = store().sheet.rows;

  assert.equal(store().editScenario(SCN), null);
  assert.equal(store().scenarioEdit?.scenarioId, SCN);
  assert.equal(cell(store().sheet, f.ids.dig, f.col.dur), "2d", "the grid shows the scenario's Dig");
  assert.equal(store().derived!.tasks.get(f.ids.dig)!.finish, "2026-11-03", "the schedule on screen is the scenario's");
  assert.equal(liveSheet(store()).rows, liveRows, "the live rows are parked, the same object");
  assert.equal(cell(liveSheet(store()), f.ids.dig, f.col.dur), "5d");
  assert.equal(store().sheet.id, f.live.id, "the sheet keeps its id — no door sees another document");
});

test("⛔ every kind of edit lands in the scenario and never in the live schedule", () => {
  const f = fixture();
  const liveRows = store().sheet.rows;
  store().editScenario(SCN);

  // A duration.
  store().setCell(f.ids.pour, f.col.dur as never, "6d");
  // A constraint and its date.
  store().setCell(f.ids.cure, f.col.constraint as never, "SNET");
  store().setCell(f.ids.cure, f.col.constraintDate as never, "2026-12-01");
  // A link removed (Cure no longer after Pour) and one added (Cure after Dig).
  store().setCell(f.ids.cure, f.col.pred as never, [`${f.ids.dig}:FS:0`]);
  // A row added, and one deleted.
  const added = store().addRow(f.ids.cure, "below");
  store().setCell(added, f.col.name as never, "Snag");
  store().deleteRows([f.ids.dig]);

  const sc = scenario();
  assert.equal(cell(sc as never, f.ids.pour, f.col.dur), "6d", "the duration is in the stored scenario");
  assert.equal(cell(sc as never, f.ids.cure, f.col.constraintDate), "2026-12-01");
  assert.deepEqual(cell(sc as never, f.ids.cure, f.col.pred), [`${f.ids.dig}:FS:0`]);
  assert.ok(sc.rows.some((r) => r.id === added), "the added row is in the scenario");
  assert.ok(!sc.rows.some((r) => r.id === f.ids.dig), "the deleted row is gone from the scenario");
  assert.equal(sc.rows, store().sheet.rows, "the stored copy IS what is on screen");

  const live = liveSheet(store());
  assert.equal(live.rows, liveRows, "the live rows were never written");
  assert.equal(cell(live, f.ids.pour, f.col.dur), "3d");
  assert.ok(live.rows.some((r) => r.id === f.ids.dig), "Dig is still in the live schedule");
  assert.equal(scenario(OTHER).rows, f.live.scenarios.find((x) => x.id === OTHER)!.rows, "the other scenario is untouched");
});

test("⛔ Undo inside works on the scenario's own history, which starts empty", () => {
  const f = fixture();
  store().setCell(f.ids.dig, f.col.dur as never, "4d"); // a live edit, so the live history is not empty
  assert.equal(store().past.length > 0, true);
  store().editScenario(SCN);
  assert.equal(store().canUndo(), false, "the live schedule's history is not reachable from inside");

  store().setCell(f.ids.pour, f.col.dur as never, "9d");
  store().setCell(f.ids.pour, f.col.dur as never, "8d");
  store().undo();
  assert.equal(cell(store().sheet, f.ids.pour, f.col.dur), "9d");
  assert.equal(cell(scenario() as never, f.ids.pour, f.col.dur), "9d", "the stored copy follows an undo");
  store().undo();
  assert.equal(cell(store().sheet, f.ids.pour, f.col.dur), "3d");
  store().undo(); // nothing left — must not reach the live edit
  assert.equal(cell(liveSheet(store()), f.ids.dig, f.col.dur), "4d", "an Undo inside never reverts a live edit");
  store().redo();
  assert.equal(cell(store().sheet, f.ids.pour, f.col.dur), "9d");
});

test("⛔ returning records the visit as ONE live step that takes back only the scenario", () => {
  const f = fixture();
  store().setCell(f.ids.dig, f.col.dur as never, "4d"); // live edit BEFORE the visit
  const pastBefore = store().past.length;
  store().editScenario(SCN);
  store().setCell(f.ids.pour, f.col.dur as never, "9d");
  store().setCell(f.ids.cure, f.col.dur as never, "7d");

  const left = store().stopEditingScenario();
  assert.deepEqual(left, { name: "Recovery", changed: true });
  assert.equal(store().scenarioEdit, null);
  assert.equal(cell(store().sheet, f.ids.pour, f.col.dur), "3d", "the live rows are back on screen");
  assert.equal(cell(store().sheet, f.ids.dig, f.col.dur), "4d");
  assert.equal(cell(scenario() as never, f.ids.pour, f.col.dur), "9d", "the scenario keeps its edits");
  assert.equal(store().past.length, pastBefore + 1, "the whole visit is ONE step");

  store().undo();
  assert.equal(cell(scenario() as never, f.ids.pour, f.col.dur), "3d", "Undo takes the scenario's edits back");
  assert.equal(cell(scenario() as never, f.ids.cure, f.col.dur), "2d");
  assert.equal(cell(store().sheet, f.ids.dig, f.col.dur), "4d", "…and leaves the live edit made before the visit");
  store().redo();
  assert.equal(cell(scenario() as never, f.ids.pour, f.col.dur), "9d", "Redo puts the visit back");
  store().undo();
  store().undo();
  assert.equal(cell(store().sheet, f.ids.dig, f.col.dur), "5d", "the next Undo is the live edit");
});

test("⛔ a visit that changed nothing gives the live history back exactly, Redo included", () => {
  const f = fixture();
  store().setCell(f.ids.dig, f.col.dur as never, "4d");
  store().undo(); // something to Redo
  const past = store().past;
  const future = store().future;
  assert.equal(future.length, 1);
  store().editScenario(SCN);
  store().setCell(f.ids.pour, f.col.dur as never, "9d");
  store().undo(); // back to how it was opened
  assert.deepEqual(store().stopEditingScenario(), { name: "Recovery", changed: false });
  assert.equal(store().past, past);
  assert.equal(store().future, future);
  store().redo();
  assert.equal(cell(store().sheet, f.ids.dig, f.col.dur), "4d");
});

test("⛔ stopping with nothing open says so and changes nothing", () => {
  fixture();
  const before = store().sheet;
  assert.equal(store().stopEditingScenario(), null);
  assert.equal(store().sheet, before);
});

test("⛔ opening an unknown scenario is refused in words, and the live schedule stays on screen", () => {
  fixture();
  const before = store().sheet;
  assert.match(store().editScenario("scn_nope") ?? "", /No scenario/);
  assert.equal(store().scenarioEdit, null);
  assert.equal(store().sheet, before);
});

test("⛔ opening the scenario that is already open changes nothing — its Undo history survives", () => {
  const f = fixture();
  store().editScenario(SCN);
  store().setCell(f.ids.pour, f.col.dur as never, "9d");
  const past = store().past;
  assert.equal(store().editScenario(SCN), null);
  assert.equal(store().past, past, "re-opening threw away the scenario's own Undo history");
  assert.equal(store().scenarioEdit?.scenarioId, SCN);
  store().undo();
  assert.equal(cell(store().sheet, f.ids.pour, f.col.dur), "3d");
});

test("⛔ moving from one scenario to another goes through the live schedule — each keeps its own edits", () => {
  const f = fixture();
  store().editScenario(SCN);
  store().setCell(f.ids.pour, f.col.dur as never, "9d");
  store().editScenario(OTHER);
  assert.equal(store().scenarioEdit?.scenarioId, OTHER);
  assert.equal(cell(store().sheet, f.ids.pour, f.col.dur), "3d", "Other's rows are on screen, not Recovery's");
  store().setCell(f.ids.pour, f.col.dur as never, "1d");
  store().stopEditingScenario();
  assert.equal(cell(scenario(SCN) as never, f.ids.pour, f.col.dur), "9d");
  assert.equal(cell(scenario(OTHER) as never, f.ids.pour, f.col.dur), "1d");
  assert.equal(cell(store().sheet, f.ids.pour, f.col.dur), "3d");
});

test("⛔ Adopt while editing returns to the live schedule first and lands there — one Undo each", () => {
  const f = fixture();
  store().editScenario(SCN);
  store().setCell(f.ids.pour, f.col.dur as never, "9d");
  const ids = [...scenario().rows.map((r) => String(r.id))];
  store().mergeScenario(SCN, ids);
  assert.equal(store().scenarioEdit, null, "merging returned to the live schedule");
  assert.equal(cell(store().sheet, f.ids.pour, f.col.dur), "9d", "the live schedule now has the scenario's edit");
  store().undo();
  assert.equal(cell(store().sheet, f.ids.pour, f.col.dur), "3d", "one Undo takes the adoption back");
  assert.equal(cell(scenario() as never, f.ids.pour, f.col.dur), "9d", "…and the scenario still holds its edit");
});

test("⛔ discarding the open scenario returns to the live schedule first", () => {
  const f = fixture();
  const liveRows = store().sheet.rows;
  store().editScenario(SCN);
  store().deleteRows([f.ids.cure]);
  store().removeScenario(SCN);
  assert.equal(store().scenarioEdit, null);
  assert.equal(store().sheet.rows, liveRows, "the live rows are on screen again");
  assert.ok(!store().sheet.scenarios.some((s) => s.id === SCN));
});

test("⛔ opening another document while editing returns first — Undo there is the live schedule, never the scenario", () => {
  const f = fixture();
  store().editScenario(SCN);
  store().deleteRows([f.ids.dig, f.ids.pour, f.ids.cure]);
  store().setSheet(createScheduleSheet("Elsewhere"));
  assert.equal(store().scenarioEdit, null);
  store().undo();
  assert.equal(store().sheet.id, f.live.id);
  assert.equal(store().sheet.rows.length, 3, "Undo brought back the live schedule, all three rows");
  assert.equal(scenario().rows.length, 0, "the scenario kept its deletions");
});

test("⛔ a colleague's edit meanwhile lands on the PARKED live rows, never on the scenario", () => {
  const f = fixture();
  store().editScenario(SCN);
  store().setCell(f.ids.pour, f.col.dur as never, "9d");
  store().applyRemoteCells([{ rowId: f.ids.dig, columnId: f.col.dur as never, value: "8d" }]);
  assert.equal(cell(store().sheet, f.ids.dig, f.col.dur), "5d", "the scenario on screen did not take it");
  assert.equal(cell(liveSheet(store()), f.ids.dig, f.col.dur), "8d", "the live schedule did");
  store().applyRemoteRowDelete(f.ids.cure);
  assert.ok(store().sheet.rows.some((r) => r.id === f.ids.cure), "a remote delete does not touch the scenario");
  assert.ok(!liveSheet(store()).rows.some((r) => r.id === f.ids.cure));
  store().stopEditingScenario();
  assert.equal(cell(store().sheet, f.ids.dig, f.col.dur), "8d", "back on live, the colleague's edit is there");
  assert.ok(!store().sheet.rows.some((r) => r.id === f.ids.cure));
  assert.equal(cell(scenario() as never, f.ids.pour, f.col.dur), "9d", "and the scenario's own edit survived");
});

/** ⚠ Pinned by the 0.6.5 mutation sweep. */
test("⛔ a colleague's change to the live ROWS leaves the scenario on screen untouched — not rebuilt, not rescheduled", () => {
  const f = fixture();
  store().editScenario(SCN);
  const screen = store().sheet;
  const dates = store().derived;
  store().applyRemoteCells([{ rowId: f.ids.dig, columnId: f.col.dur as never, value: "8d" }]);
  assert.equal(cell(liveSheet(store()), f.ids.dig, f.col.dur), "8d", "control: the live schedule took it");
  assert.equal(store().sheet, screen, "the sheet on screen was rebuilt for a change it does not show");
  assert.equal(store().derived, dates, "and its dates were worked out again");
});

test("⛔ merging NO rows while a scenario is open stays in the scenario — there is nothing to bring across", () => {
  fixture();
  store().editScenario(SCN);
  store().mergeScenario(SCN, []);
  assert.notEqual(store().scenarioEdit, null);
});

test("⛔ a colleague's change to a person's calendar is the programme's — it reaches the scenario on screen too", () => {
  fixture();
  store().editScenario(SCN);
  const cal = { workdays: ["monday"] };
  assert.equal(store().applyRemoteResourceCalendar("res_a", cal), true);
  assert.ok("res_a" in store().sheet.resourceCalendars, "shared: on screen");
  assert.ok("res_a" in liveSheet(store()).resourceCalendars, "and live");
  assert.equal(store().scenarioEdit !== null, true);
});

test("⛔ no automation hears an edit made inside a scenario — and does hear one on the live schedule", () => {
  const f = fixture();
  let heard = 0;
  const off = onCommitted(() => heard++);
  try {
    store().editScenario(SCN);
    store().setCell(f.ids.pour, f.col.dur as never, "9d");
    assert.equal(heard, 0, "a what-if notified a rule");
    // A paste is an edit too, and has its own notify (`pasteAt`).
    store().pasteAt("7d", f.ids.cure, f.col.dur as never);
    assert.equal(cell(store().sheet, f.ids.cure, f.col.dur), "7d", "the paste landed in the scenario");
    assert.equal(heard, 0, "a paste into a what-if notified a rule");
    store().stopEditingScenario();
    store().setCell(f.ids.pour, f.col.dur as never, "4d");
    assert.equal(heard, 1, "a live edit still notifies");
  } finally {
    off();
  }
});

test("⛔ a baseline is refused while a scenario is open — it would record a what-if's dates", () => {
  fixture();
  store().editScenario(SCN);
  const before = store().sheet.baselines.length;
  store().takeBaseline("Contract", "2026-10-19T00:00:00Z");
  assert.equal(store().sheet.baselines.length, before);
  store().stopEditingScenario();
  store().takeBaseline("Contract", "2026-10-19T00:00:00Z");
  assert.equal(store().sheet.baselines.length, before + 1, "and taken once back on the live schedule");
});

test("⛔ a fragnet inserted into the OPEN scenario reaches the rows on screen — and stays after more edits", () => {
  const f = fixture();
  const fragnet = FragnetSchema.parse({ id: "frg_raindelay00000000000001", name: "Rain delay", rows: [{ localId: "a", name: "Rain", duration: "3d" }] });
  store().setSheet({ ...store().sheet, fragnets: [fragnet] });
  store().editScenario(SCN);
  const record = store().insertFragnet(fragnet.id, SCN, String(f.ids.dig), "Rain", "2026-10-19T00:00:00Z");
  assert.ok(record && record.insertedRowIds.length === 1);
  const inserted = record.insertedRowIds[0]!;
  assert.ok(store().sheet.rows.some((r) => String(r.id) === inserted), "the fragnet's row is on screen");
  store().setCell(f.ids.pour, f.col.dur as never, "9d");
  assert.ok(scenario().rows.some((r) => String(r.id) === inserted), "a later edit did not overwrite it");
  assert.ok(!liveSheet(store()).rows.some((r) => String(r.id) === inserted), "never in the live schedule");
});

test("⛔ in MANUAL calculation the dates on screen are still the scenario's going in, and live's coming out", () => {
  const f = fixture();
  const manual = (s: Sheet): Sheet => ({ ...s, schedule: { ...s.schedule, autoCalculate: false } });
  const live = store().sheet;
  store().setSheet({
    ...manual(live),
    scenarios: live.scenarios.map((s) =>
      s.id === SCN
        ? { ...manual(s as never), rows: s.rows.map((r) => (r.id === f.ids.dig ? { ...r, cells: { ...r.cells, [f.col.dur]: "2d" } } : r)) }
        : s,
    ) as Sheet["scenarios"],
  });
  assert.equal(store().derived!.tasks.get(f.ids.dig)!.finish, "2026-11-06");
  store().editScenario(SCN);
  // ⚠ A held result would be the LIVE schedule's dates over the scenario's rows, flagged stale.
  assert.equal(store().derived!.tasks.get(f.ids.dig)!.finish, "2026-11-03", "the scenario opened showing live's dates");
  assert.equal(store().scheduleStale, false);
  store().stopEditingScenario();
  assert.equal(store().derived!.tasks.get(f.ids.dig)!.finish, "2026-11-06", "the live schedule came back showing the scenario's dates");
  assert.equal(store().scheduleStale, false);
});

test("⛔ editing needs a scheduled sheet", () => {
  fixture();
  store().setSheet({ ...store().sheet, scheduleEnabled: false });
  assert.match(store().editScenario(SCN) ?? "", /no schedule/);
  assert.equal(store().scenarioEdit, null);
});
