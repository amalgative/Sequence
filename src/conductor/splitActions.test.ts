/**
 * `row.split` / `row.unsplit` / `row.setSplit` — §4.2's split task through the conductor, the real
 * store, the file and the room (2026-10-07). The rules themselves are
 * `engine/splitEdit.test.ts` and the engine's `splitTask.test.ts`; here, that each action WRITES
 * one cell (one undo step) the engine then schedules, that the pause survives save and open, that
 * a file written before splits existed opens unchanged, and that a pause crosses the sync wire as
 * an ordinary authored cell.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { findSystemColumn, type Sheet } from "../model";
import { deserialize, serialize } from "../io/amsq";
import { scheduleSheet } from "../engine/bridge";
import { createSheetBridge } from "../sync/bridge";
import { diffCells } from "../sync/diff";
import { validateCellOp } from "../model/wire";

const store = () => useSheetStore.getState();
function open(mutate?: (s: Sheet) => Sheet) {
  let sheet = demoSheet() as Sheet;
  if (mutate) sheet = mutate(sheet);
  store().replaceSheet(sheet);
  useSheetStore.setState({ past: [], future: [] });
  const name = sheet.columns[0].id;
  const id = (n: string) => store().sheet.rows.find((r) => r.cells[name] === n)!.id as string;
  return { id };
}
const task = (rowId: string) => store().derived!.tasks.get(rowId)!;
const splitsCell = (rowId: string) => store().sheet.rows.find((r) => r.id === rowId)!.cells[findSystemColumn(store().sheet.columns, "splits")!.id] ?? "";

test("row.split pauses Cure for a day: one cell, one undo step, and Strip formwork and the milestone follow", async () => {
  const { id } = open();
  const before = { cure: task(id("Cure")).finish, strip: task(id("Strip formwork")).start, done: task(id("Substructure complete")).start };
  assert.deepEqual(before, { cure: "2026-01-29", strip: "2026-01-30", done: "2026-02-03" }, "control: the worked example as it ships");
  const r = await conductor.dispatch("row.split", { row: id("Cure"), at: "2026-01-26" });
  assert.ok(r.ok);
  assert.deepEqual(r.result, {
    row: id("Cure"),
    splits: "1ed after 3ed",
    said: "Cure: split — a 1-calendar-day pause after 3 days of work.",
    start: "2026-01-23",
    finish: "2026-01-30",
  });
  assert.equal(store().past.length, 1, "one undo step");
  assert.equal(task(id("Strip formwork")).start, "2026-02-02", "Strip follows the pushed finish (Fri 30 → next working day Mon 2)");
  assert.equal(task(id("Substructure complete")).start, "2026-02-04");
  assert.deepEqual(task(id("Cure")).segments!.map((s) => [s.start, s.finish]), [["2026-01-23", "2026-01-25"], ["2026-01-27", "2026-01-30"]]);
  store().undo();
  assert.equal(splitsCell(id("Cure")), "", "Undo took the pause back");
  assert.equal(task(id("Strip formwork")).start, before.strip);
});

test("row.split takes the SELECTED row when none is named, and refuses in words — writing nothing", async () => {
  const { id } = open();
  store().select(id("Excavate") as never, store().sheet.columns[0].id as never);
  const ok = await conductor.dispatch("row.split", { at: "2026-01-07", days: 2 });
  assert.ok(ok.ok);
  assert.equal(splitsCell(id("Excavate")), "2d after 2d");
  assert.equal(task(id("Excavate")).finish, "2026-01-13");
  const refused = await conductor.dispatch("row.split", { row: id("Substructure complete"), at: "2026-02-03" });
  assert.ok(refused.ok);
  assert.match(String((refused.result as { error?: string }).error), /is a milestone/);
  assert.equal(store().past.length, 1, "the refusal wrote nothing");
});

test("row.split on a LOCKED row says so rather than reporting a pause that was never written", async () => {
  const { id } = open((s) => {
    const name = s.columns[0].id;
    return { ...s, lockedRows: [s.rows.find((r) => r.cells[name] === "Excavate")!.id] } as Sheet;
  });
  const r = await conductor.dispatch("row.split", { row: id("Excavate"), at: "2026-01-07" });
  assert.ok(r.ok);
  assert.match(String((r.result as { error?: string }).error), /locked/);
  assert.equal(splitsCell(id("Excavate")), "");
});

test("row.setSplit and row.unsplit change and remove a pause — the finish follows each", async () => {
  const { id } = open();
  await conductor.dispatch("row.split", { row: id("Excavate"), at: "2026-01-07" });
  assert.equal(task(id("Excavate")).finish, "2026-01-12");
  const longer = await conductor.dispatch("row.setSplit", { row: id("Excavate"), index: 0, days: 3 });
  assert.ok(longer.ok);
  assert.equal((longer.result as { said: string }).said, "Excavate: the pause after 2 days of work is now 3 days.");
  assert.equal(task(id("Excavate")).finish, "2026-01-14");
  const gone = await conductor.dispatch("row.unsplit", { row: id("Excavate"), index: 0 });
  assert.ok(gone.ok);
  assert.match(String((gone.result as { said: string }).said), /no longer split/);
  assert.equal(task(id("Excavate")).finish, "2026-01-09");
  assert.equal(store().past.length, 3, "three edits, three undo steps");
});

test("⚠ the pause SURVIVES save and open — and the dates come back from it, not from storage", () => {
  open();
  const sheet = store().sheet;
  const name = sheet.columns[0].id;
  const cure = sheet.rows.find((r) => r.cells[name] === "Cure")!.id;
  const col = findSystemColumn(sheet.columns, "splits")!.id;
  const split: Sheet = { ...sheet, rows: sheet.rows.map((r) => (r.id === cure ? { ...r, cells: { ...r.cells, [col]: "2ed after 3ed" } } : r)) as Sheet["rows"] };
  const back = deserialize(serialize(split));
  assert.equal(back.rows.find((r) => r.id === cure)!.cells[col], "2ed after 3ed");
  assert.equal(scheduleSheet(back)!.tasks.get(cure)!.finish, "2026-01-31", "7 calendar days of cure + 2 of pause");
  assert.equal(scheduleSheet(sheet)!.tasks.get(cure)!.finish, "2026-01-29", "control: without the pause");
});

test("a Splits cell typed as nonsense is laid without a pause and the schedule SAYS so", () => {
  const sheet = demoSheet() as Sheet;
  const name = sheet.columns[0].id;
  const cure = sheet.rows.find((r) => r.cells[name] === "Cure")!.id;
  const col = findSystemColumn(sheet.columns, "splits")!.id;
  const bad: Sheet = { ...sheet, rows: sheet.rows.map((r) => (r.id === cure ? { ...r, cells: { ...r.cells, [col]: "2d after soon" } } : r)) as Sheet["rows"] };
  const r = scheduleSheet(bad)!;
  assert.equal(r.tasks.get(cure)!.finish, "2026-01-29");
  assert.ok(r.warnings.some((w) => w.includes("pauses could not be read") && w.includes('"2d after soon" is not a pause')), r.warnings.join(" | "));
  assert.deepEqual(scheduleSheet(sheet)!.warnings, [], "control: the worked example warns about nothing");
});

test("⚠ a file written BEFORE splits existed opens with its dates unchanged, and gains a hidden Splits column", () => {
  const old = demoSheet() as Sheet;
  const without: Sheet = { ...old, columns: old.columns.filter((c) => c.system !== "splits") };
  const opened = deserialize(serialize(without));
  const col = findSystemColumn(opened.columns, "splits");
  assert.ok(col, "reconciled on open, like every system column");
  assert.equal(col!.hidden, true, "and hidden — a column of blanks on every old programme is noise");
  const a = scheduleSheet(without)!;
  const b = scheduleSheet(opened)!;
  for (const [rowId, t] of a.tasks) assert.deepEqual([b.tasks.get(rowId)!.start, b.tasks.get(rowId)!.finish], [t.start, t.finish]);
});

test("⚠ COLLAB: a pause is an AUTHORED cell — it goes on the wire, is accepted, and a colleague's arrives and reschedules", () => {
  const SHEET = "sht_split";
  open((s) => ({ ...s, id: SHEET as unknown as Sheet["id"] }));
  const sheet = store().sheet;
  const col = findSystemColumn(sheet.columns, "splits")!;
  const name = sheet.columns[0].id;
  const cure = sheet.rows.find((r) => r.cells[name] === "Cure")!.id as string;

  // Outbound: the edit diffs to one cell change on the Splits column, and the wire accepts it.
  const next: Sheet = { ...sheet, rows: sheet.rows.map((r) => (r.id === cure ? { ...r, cells: { ...r.cells, [col.id]: "1ed after 3ed" } } : r)) as Sheet["rows"] };
  const changes = diffCells(sheet, next);
  assert.deepEqual(changes.map((c) => [c.rowId, c.columnId, c.value]), [[cure, col.id, "1ed after 3ed"]]);
  const op = { kind: "cell" as const, sheetId: SHEET, rowId: cure, columnId: col.id, value: "1ed after 3ed", ts: 5, author: "them" };
  assert.deepEqual(validateCellOp(op, sheet.columns), { ok: true }, "a derived column would be refused; this one is authored");

  // Inbound: a colleague's pause lands in the cell and the engine lays it.
  const bridge = createSheetBridge(useSheetStore, SHEET);
  assert.equal(task(cure).finish, "2026-01-29", "control");
  bridge.apply(op);
  assert.equal(splitsCell(cure), "1ed after 3ed");
  assert.equal(task(cure).finish, "2026-01-30");
});
