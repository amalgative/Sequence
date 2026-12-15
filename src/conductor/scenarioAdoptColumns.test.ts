/**
 * Adopt brings across the columns a scenario created (ruled 2026-10-19, §4.10).
 *
 * The claims: a column added while editing a scenario comes across on Adopt with the scenario's
 * values, placed after the column that precedes it in the scenario; the live columns are left exactly
 * as they are even where the scenario renamed, retyped, moved or deleted one; a merge — even of every
 * row — still keeps the live columns; Adopt is one undo step, the frozen block included; and the
 * preview names the columns it would add (and nothing when there are none) while changing nothing.
 * That the new column's values reach the room is in `sync/scenarioEditSync.test.ts`.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { appendRow, createColumn, createScheduleSheet } from "../model/factory";
import { adoptedColumns, adoptionColumns, forkScenario } from "../model/scenario";
import { adoptionColumnsSentence } from "../engine/scenarioCompare";
import { describe } from "../ui/resultSentence";
import type { Column, Row, RowId, Sheet } from "../model";

const store = () => useSheetStore.getState();
const SCN = "scn_recovery000000000000001";

/** Dig 5d → Pour 3d, with a live "Notes" column; the scenario starts identical. */
function fixture() {
  const base = createScheduleSheet("Programme");
  const name = base.columns[0]!.id as string;
  const dur = base.columns.find((c) => c.system === "duration")!.id as string;
  const notes = createColumn("Notes", "text");
  const rows: Row[] = [];
  const dig = appendRow(rows, { [name]: "Dig", [dur]: "5d", [notes.id]: "live note" });
  rows.push(dig);
  const pour = appendRow(rows, { [name]: "Pour", [dur]: "3d" });
  rows.push(pour);
  const sheet: Sheet = {
    ...base,
    columns: [...base.columns, notes],
    rows,
    schedule: { ...base.schedule, projectStart: "2026-11-02" },
  };
  store().setSheet({ ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-19T00:00:00Z" })] });
  return { dig: dig.id as RowId, pour: pour.id as RowId, name, dur, notes: notes.id as string };
}

const result = async (name: string, params: Record<string, unknown>, consent?: "proposal") => {
  const r = await conductor.dispatch(name, params, consent ? { consent } : undefined);
  assert.equal(r.ok, true, `${name} failed: ${String((r as { error?: unknown }).error)}`);
  return r.result as Record<string, unknown>;
};

/** Open the scenario, add "Pour crew" after Duration, fill it on both rows, and return. */
async function addCrewInScenario(f: ReturnType<typeof fixture>) {
  await result("schedule.scenario.edit", { scenarioId: SCN });
  const crew = store().addColumn("Pour crew", "text", f.dur as never)!;
  store().setCell(f.dig, crew, "Crew A");
  store().setCell(f.pour, crew, "Crew B");
  store().stopEditingScenario();
  return crew as string;
}

const shape = (cols: readonly Column[]) => cols.map((c) => ({ id: c.id, name: c.name, type: c.type, hidden: !!c.hidden }));

test("⛔ a column added inside a scenario comes across on Adopt, with the scenario's values, after the column it followed", async () => {
  const f = fixture();
  const crew = await addCrewInScenario(f);
  assert.ok(!store().sheet.columns.some((c) => c.id === crew), "the live schedule does not have it before Adopt");

  const adopted = await result("schedule.scenario.adopt", { scenarioId: SCN, apply: true }, "proposal");
  assert.equal(adopted.applied, true, JSON.stringify(adopted));
  const cols = store().sheet.columns;
  const at = cols.findIndex((c) => c.id === crew);
  assert.ok(at >= 0, "the column came across");
  assert.equal(cols[at]!.name, "Pour crew");
  assert.equal(at, cols.findIndex((c) => c.id === f.dur) + 1, "placed straight after Duration, as in the scenario — not at the end");
  const cell = (id: RowId) => store().sheet.rows.find((r) => r.id === id)!.cells[crew];
  assert.equal(cell(f.dig), "Crew A");
  assert.equal(cell(f.pour), "Crew B");
  assert.deepEqual(adopted.addsColumns, ["Pour crew"]);
  const said = describe("schedule.scenario.adopt", adopted) as { text: string };
  assert.match(said.text, /1 column added/);
});

test("⛔ the live columns are untouched when the scenario renamed, retyped, moved or deleted one", async () => {
  const f = fixture();
  const live = store().sheet;
  const before = shape(live.columns);
  const sc = live.scenarios[0]!;
  const owner = live.columns.find((c) => c.system === "owner")!.id;
  const crew = createColumn("Pour crew", "text");
  // The scenario: Owner renamed and retyped, Notes deleted, Duration moved to the end, Critical hidden,
  // and a new column.
  const durCol = sc.columns.find((c) => c.id === f.dur)!;
  const scColumns = [
    ...sc.columns
      .filter((c) => c.id !== f.notes && c.id !== f.dur)
      .map((c) => (c.id === owner ? { ...c, name: "Site owner", type: "text" as const } : c.system === "critical" ? { ...c, hidden: true } : c)),
    crew,
    durCol,
  ];
  store().setSheet({ ...live, scenarios: [{ ...sc, columns: scColumns }] });

  const adopted = await result("schedule.scenario.adopt", { scenarioId: SCN, apply: true }, "proposal");
  assert.equal(adopted.applied, true, JSON.stringify(adopted));
  const after = store().sheet.columns;
  assert.deepEqual(
    shape(after.filter((c) => c.id !== crew.id)),
    before,
    "every live column is as it was — same names, types, visibility and order, none removed",
  );
  assert.equal(after.length, before.length + 1, "only the new column was added");
  // It goes after the column that precedes it in the scenario.
  const prevInScenario = scColumns[scColumns.indexOf(crew) - 1]!.id;
  assert.equal(after.findIndex((c) => c.id === crew.id), after.findIndex((c) => c.id === prevInScenario) + 1);
});

test("⛔ a scenario that renamed and deleted columns but added none leaves every live column as it was", async () => {
  const f = fixture();
  const live = store().sheet;
  const before = shape(live.columns);
  const sc = live.scenarios[0]!;
  const scColumns = sc.columns.filter((c) => c.id !== f.notes).map((c) => (c.id === f.dur ? { ...c, name: "Days" } : c));
  store().setSheet({ ...live, scenarios: [{ ...sc, columns: scColumns }] });
  const preview = await result("schedule.scenario.adopt", { scenarioId: SCN }, "proposal");
  assert.ok(!("addsColumns" in preview));
  const adopted = await result("schedule.scenario.adopt", { scenarioId: SCN, apply: true }, "proposal");
  assert.equal(adopted.applied, true, JSON.stringify(adopted));
  assert.deepEqual(shape(store().sheet.columns), before, "Notes kept, Duration not renamed");
});

test("⛔ a merge — even one accepting every row — keeps the live columns", async () => {
  const f = fixture();
  const crew = await addCrewInScenario(f);
  const before = shape(store().sheet.columns);
  const all = store().sheet.scenarios[0]!.rows.map((r) => String(r.id));
  const merged = await result("schedule.scenario.merge", { scenarioId: SCN, accept: all }, "proposal");
  assert.notEqual(merged.applied, false, JSON.stringify(merged));
  assert.equal(store().sheet.rows.find((r) => r.id === f.pour)!.cells[crew], "Crew B", "the rows did come across");
  assert.deepEqual(shape(store().sheet.columns), before, "the merge added no column");
});

test("⛔ Adopt is ONE undo step: one Undo restores the columns, the rows and the frozen block; Redo brings them back", async () => {
  const f = fixture();
  const live = store().sheet;
  const sc = live.scenarios[0]!;
  const crew = createColumn("Pour crew", "text");
  const durAt = sc.columns.findIndex((c) => c.id === f.dur);
  const scColumns = [...sc.columns.slice(0, durAt + 1), crew, ...sc.columns.slice(durAt + 1)];
  const scRows = sc.rows.map((r) => ({ ...r, cells: { ...r.cells, [crew.id]: "Crew" } }));
  store().setSheet({ ...live, scenarios: [{ ...sc, columns: scColumns, rows: scRows }] });
  store().setFrozenColumnCount(3); // Task name, Duration, Start — the new column lands inside it
  const pastBefore = store().past.length;
  const sheetBefore = store().sheet;

  await result("schedule.scenario.adopt", { scenarioId: SCN, apply: true }, "proposal");
  assert.ok(store().sheet.columns.some((c) => c.id === crew.id));
  assert.equal(store().view.frozenColumnCount, 4, "inserted inside the frozen block, the block grew — as a column added by hand does");
  assert.equal(store().past.length, pastBefore + 1, "one step on the undo stack");

  store().undo();
  assert.equal(store().sheet, sheetBefore, "one Undo restores the live schedule exactly");
  assert.equal(store().view.frozenColumnCount, 3, "and the frozen block");
  store().redo();
  assert.ok(store().sheet.columns.some((c) => c.id === crew.id), "Redo brings the column back");
  assert.equal(store().view.frozenColumnCount, 4);
});

test("⛔ the preview names the columns Adopt would add and changes nothing; with none to add it says nothing about them", async () => {
  const f = fixture();
  const plain = await result("schedule.scenario.adopt", { scenarioId: SCN }, "proposal");
  assert.equal(plain.applied, false);
  assert.ok(!("addsColumns" in plain), "no columns to add, no list");
  assert.doesNotMatch(String(plain.sentence), /Adds/);
  assert.match(String(plain.sentence), /Columns stay as they are\./);

  await addCrewInScenario(f);
  const sheetBefore = store().sheet;
  const pastBefore = store().past.length;
  const preview = await result("schedule.scenario.adopt", { scenarioId: SCN }, "proposal");
  assert.equal(preview.applied, false);
  assert.deepEqual(preview.addsColumns, ["Pour crew"]);
  assert.match(String(preview.sentence), /Adds 1 column: "Pour crew"\. Existing columns stay as they are\./);
  assert.equal((describe("schedule.scenario.adopt", preview) as { text: string }).text, preview.sentence, "the palette says the sentence");
  assert.equal(store().sheet, sheetBefore, "the preview changed nothing");
  assert.equal(store().past.length, pastBefore);
});

test("⛔ adoptionColumns / adoptedColumns: new by id, in the scenario's order, a held system role not doubled", () => {
  const base = createScheduleSheet("P");
  const a = createColumn("A", "text");
  const b = createColumn("B", "text");
  const dup = { ...createColumn("Duration 2", "duration"), system: "duration" as const };
  const name = base.columns[0]!;
  const rest = base.columns.slice(1);
  // Scenario: Name, A, B, <rest>, plus a second Duration under another id.
  const scenario = { columns: [name, a, b, ...rest, dup] };
  assert.deepEqual(adoptionColumns(base, scenario).map((c) => c.name), ["A", "B"]);
  // Pinned by the 0.6.5 mutation sweep: a SYSTEM column the live sheet does not hold at all comes
  // across like any other — only a role already held is not doubled.
  const splits = base.columns.find((c) => c.system === "splits")!;
  const live = { columns: base.columns.filter((c) => c.system !== "splits") };
  assert.deepEqual(adoptionColumns(live, { columns: base.columns }).map((c) => c.id), [splits.id]);
  const out = adoptedColumns(base, scenario);
  assert.deepEqual(out.slice(0, 3).map((c) => c.name), [name.name, "A", "B"], "side by side after the name column, in the scenario's order");
  assert.equal(adoptedColumns(base, { columns: base.columns }), base.columns, "nothing to add returns the live list itself");
  assert.equal(adoptionColumnsSentence([]), "");
  assert.equal(adoptionColumnsSentence(["A", "B"]), 'Adds 2 columns: "A", "B".');
});
