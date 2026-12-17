/**
 * `row.markComplete` / `row.markNotStarted` — the ACTION, through the conductor and the real
 * store, and the surfaces that reach it. The date rules are `engine/progressMark.test.ts`.
 *
 * ⚠ Found by the 0.6.4 drive sweep: % Complete is engine-owned (the grid will not take a typed
 * value) and the Gantt's progress handle cannot be grabbed at 0%, so finishing a task meant
 * finding the hidden Actual finish column.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { findSystemColumn, type Sheet } from "../model";
import { MENUS, type Item } from "../ui/MenuBar";
import { describe } from "../ui/resultSentence";

const result = (r: unknown) => (r as { result: Record<string, unknown> }).result;

/** The worked example, opened fresh with an empty undo stack. Data date Mon 5 Jan unless told otherwise. */
function open(dataDate: string | null = "2026-01-05"): { sheet: Sheet; id: (name: string) => string } {
  const demo = demoSheet();
  const sheet = { ...demo, schedule: { ...demo.schedule, dataDate } };
  useSheetStore.getState().replaceSheet(sheet as Sheet);
  useSheetStore.setState({ past: [], future: [] });
  const name = sheet.columns[0].id;
  const id = (n: string) => useSheetStore.getState().sheet.rows.find((r) => r.cells[name] === n)!.id as string;
  return { sheet, id };
}
const cellOf = (rowId: string, system: string) => {
  const s = useSheetStore.getState();
  const col = findSystemColumn(s.sheet.columns, system as never)!;
  return s.sheet.rows.find((r) => r.id === rowId)!.cells[col.id] ?? null;
};
const task = (rowId: string) => useSheetStore.getState().derived!.tasks.get(rowId)!;
const select = (rowId: string, anchor?: string) => {
  const s = useSheetStore.getState();
  s.select(rowId as never, s.sheet.columns[0].id as never);
  if (anchor) s.extendSelection(anchor as never, s.sheet.columns[0].id as never);
};

test("the fixture: every row on the worked example is unstarted, Excavate is critical, past is empty", () => {
  const { id } = open();
  assert.equal(task(id("Excavate")).status, "notStarted");
  assert.equal(task(id("Excavate")).totalFloat, 0);
  assert.equal(task(id("Excavate")).critical, true);
  assert.equal(useSheetStore.getState().past.length, 0);
});

test("⛔ Mark complete on the selected row: actuals as of the data date, float blank, no longer critical", async () => {
  const { id } = open();
  const ex = id("Excavate");
  select(ex);
  const r = result(await conductor.dispatch("row.markComplete", {}));
  assert.equal(r.changed, 1);
  assert.equal(r.asOfSource, "dataDate");
  assert.equal((describe("row.markComplete", r) as { text: string }).text, "Marked 1 task complete. Progress is stated as of the data date, 2026-01-05.");
  assert.equal(cellOf(ex, "actualStart"), "2026-01-05");
  assert.equal(cellOf(ex, "actualFinish"), "2026-01-05");
  assert.equal(cellOf(ex, "percentCompletePhysical"), 1);
  assert.equal(task(ex).status, "complete");
  assert.equal(task(ex).totalFloat, null, "finished → float blank (null), not 0");
  assert.equal(task(ex).critical, false);
  // Blinding came forward and is still on the path.
  assert.equal(task(id("Blinding")).start, "2026-01-06");
  assert.equal(typeof task(id("Blinding")).totalFloat, "number", "control: an unfinished row keeps a number");
});

test("⛔⛔ ONE undo step for a whole selection — and it restores every row", async () => {
  const { id } = open();
  const ex = id("Excavate");
  const pour = id("Pour slab");
  select(ex, pour); // Excavate .. Pour slab: four tasks
  const before = useSheetStore.getState().sheet;
  const r = result(await conductor.dispatch("row.markComplete", {}));
  assert.equal(r.changed, 4, "the range, not just the active row");
  for (const n of ["Excavate", "Blinding", "Rebar and formwork", "Pour slab"]) assert.equal(task(id(n)).status, "complete", n);
  assert.equal(task(id("Cure")).status, "notStarted", "control: a row outside the range is untouched");
  assert.equal(useSheetStore.getState().past.length, 1, "one entry on the undo stack");

  useSheetStore.getState().undo();
  assert.equal(useSheetStore.getState().sheet, before, "one Undo puts back the sheet exactly as it was");
  for (const n of ["Excavate", "Blinding", "Rebar and formwork", "Pour slab"]) {
    assert.equal(cellOf(id(n), "actualFinish"), null, n);
    assert.equal(task(id(n)).status, "notStarted", n);
  }
});

test("⛔ a row already finished is left exactly as it is, and the result says so", async () => {
  const { id } = open();
  const ex = id("Excavate");
  await conductor.dispatch("row.markComplete", { rowIds: [ex] });
  const sheetAfterFirst = useSheetStore.getState().sheet;
  // Move the data date on; a second Mark complete must not re-stamp the finish.
  useSheetStore.getState().replaceSheet({ ...sheetAfterFirst, schedule: { ...sheetAfterFirst.schedule, dataDate: "2026-01-20" } });
  const r = result(await conductor.dispatch("row.markComplete", { rowIds: [ex, id("Blinding")] }));
  assert.equal(r.unchanged, 1);
  assert.equal(r.changed, 1, "control: the unfinished row in the same call is marked");
  assert.equal(cellOf(ex, "actualFinish"), "2026-01-05");
  assert.equal(cellOf(id("Blinding"), "actualFinish"), "2026-01-20");
  assert.match((describe("row.markComplete", r) as { text: string }).text, /1 task was already finished/);
});

test("with no data date the sentence says the actuals are as of today", async () => {
  const { id } = open(null);
  const r = result(await conductor.dispatch("row.markComplete", { rowIds: [id("Excavate")], today: "2026-01-07" }));
  assert.equal(cellOf(id("Excavate"), "actualFinish"), "2026-01-07");
  const text = (describe("row.markComplete", r) as { text: string }).text;
  assert.match(text, /^Marked 1 task complete\. Progress is stated as of today, 2026-01-07, because the sheet has no data date\.$/);
  assert.doesNotMatch(text, /§|spec\.md|ROADMAP/);
});

test("a summary marks its tasks; Mark not started reopens them — each one undo step", async () => {
  const { id } = open();
  const sub = id("Substructure");
  const r = result(await conductor.dispatch("row.markComplete", { rowIds: [sub] }));
  assert.equal(r.changed, 7, "six tasks and the milestone");
  assert.equal(r.summaries, 1);
  assert.equal(cellOf(sub, "actualFinish"), null, "the summary itself is never written");
  assert.equal(task(sub).status, "complete", "…it is complete because its children are");
  assert.equal(task(sub).totalFloat, null);

  const back = result(await conductor.dispatch("row.markNotStarted", { rowIds: [sub] }));
  assert.equal(back.changed, 7);
  assert.equal(task(id("Excavate")).status, "notStarted");
  assert.equal(cellOf(id("Excavate"), "percentCompletePhysical"), null);
  assert.equal(useSheetStore.getState().past.length, 2, "two gestures, two steps");
});

test("a locked row is skipped and the refusal is a sentence, not silence", async () => {
  const { id } = open();
  const ex = id("Excavate");
  useSheetStore.getState().setRowsLocked([ex as never], true);
  const r = result(await conductor.dispatch("row.markComplete", { rowIds: [ex] }));
  assert.equal(r.locked, 1);
  assert.equal(cellOf(ex, "actualFinish"), null);
  assert.match((describe("row.markComplete", r) as { text: string }).text, /1 locked row was skipped/);
});

test("⛔ the surfaces: Schedule menu, the grid's row menu, the command palette", () => {
  const leaves = (items: Item[]): Item[] => items.flatMap((i) => (i.items?.length ? leaves(i.items) : [i]));
  const schedule = leaves(MENUS.find((m) => m.label === "Schedule")!.items);
  const mc = schedule.find((i) => i.action === "row.markComplete");
  const mn = schedule.find((i) => i.action === "row.markNotStarted");
  assert.equal(mc?.label, "Mark complete");
  assert.equal(mn?.label, "Mark not started");
  assert.equal(mc?.prompt, undefined, "needs nothing typed — it acts on the selection");
  // The palette lists every registered action; these must be registered and read-for-people.
  for (const name of ["row.markComplete", "row.markNotStarted"]) {
    const tool = conductor.manifest().find((t) => t.name === name)!;
    assert.ok(tool, `${name} is registered`);
    assert.deepEqual((tool.inputSchema as { required?: string[] }).required ?? [], [], "no required argument");
  }
  // The row menu (a component, so pinned on its source): each item dispatches for THE ROW
  // the menu was opened on.
  const grid = readFileSync(fileURLToPath(new URL("../render/grid/Grid.tsx", import.meta.url)), "utf8");
  assert.match(grid, /label: (?:tr\()?"Mark complete"\)?,[\s\S]{0,120}markProgress\("row\.markComplete", rowMenu\.rowId/);
  assert.match(grid, /label: (?:tr\()?"Mark not started"\)?,[\s\S]{0,120}markProgress\("row\.markNotStarted", rowMenu\.rowId/);
  assert.match(grid, /conductor\.dispatch\(action, \{ rowIds: \[rowId\] \}\)/);
});
