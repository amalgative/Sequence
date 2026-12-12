/**
 * `row.link` / `row.unlink` — the bar menu's *Link to…* and *Unlink*, as actions, through the
 * conductor and the real store (2026-10-03). The refusal rule itself is
 * `model/linkEdit.test.ts`; here, that the action WRITES (and the engine sees it), refuses in words,
 * is one undo step, and does not report a write a locked row refused.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { findSystemColumn, type Sheet } from "../model";

function open(mutate?: (s: Sheet) => Sheet) {
  let sheet = demoSheet() as Sheet;
  if (mutate) sheet = mutate(sheet);
  useSheetStore.getState().replaceSheet(sheet);
  useSheetStore.setState({ past: [], future: [] });
  const name = sheet.columns[0].id;
  const id = (n: string) => useSheetStore.getState().sheet.rows.find((r) => r.cells[name] === n)!.id as string;
  return { id };
}
const preds = (rowId: string) => {
  const s = useSheetStore.getState();
  return (s.sheet.rows.find((r) => r.id === rowId)!.cells[findSystemColumn(s.sheet.columns, "predecessors")!.id] ?? []) as string[];
};
const explanation = (rowId: string) => useSheetStore.getState().derived!.tasks.get(rowId)!.explanation;

test("row.link writes the successor's predecessor — one undo step — and the ENGINE sees the new logic", async () => {
  const { id } = open();
  const cure = id("Cure");
  const before = explanation(cure).otherPredecessors.length;
  const r = await conductor.dispatch("row.link", { from: id("Excavate"), to: cure });
  assert.ok(r.ok);
  assert.deepEqual(r.result, { linked: true, from: id("Excavate"), to: cure, type: "FS", lagDays: 0 });
  assert.deepEqual(preds(cure), [`${id("Pour slab")}:FS:0`, `${id("Excavate")}:FS:0`]);
  assert.equal(useSheetStore.getState().past.length, 1);
  assert.equal(explanation(cure).otherPredecessors.length + (explanation(cure).drivingPredecessor ? 1 : 0), before + 2, "Cure now has two predecessors in the schedule");
});

test("row.link refuses a loop in words and writes nothing", async () => {
  const { id } = open();
  const r = await conductor.dispatch("row.link", { from: id("Cure"), to: id("Excavate") });
  assert.ok(r.ok);
  assert.deepEqual(r.result, { error: "That would make a circular reference." });
  assert.deepEqual(preds(id("Excavate")), []);
  assert.equal(useSheetStore.getState().past.length, 0);
});

test("row.link on a LOCKED successor says so rather than reporting a link that was never written", async () => {
  const { id } = open((s) => {
    const name = s.columns[0].id;
    const cure = s.rows.find((r) => r.cells[name] === "Cure")!.id;
    return { ...s, lockedRows: [cure] } as Sheet;
  });
  const r = await conductor.dispatch("row.link", { from: id("Excavate"), to: id("Cure") });
  assert.ok(r.ok);
  assert.match(String((r.result as { error?: string }).error), /locked/);
  assert.deepEqual(preds(id("Cure")), [`${id("Pour slab")}:FS:0`]);
});

test("row.unlink removes the link — the engine drops it — and refuses two rows that are not linked", async () => {
  const { id } = open();
  const b = id("Blinding");
  assert.equal(explanation(b).drivingPredecessor?.id, id("Excavate"), "control: Excavate drives Blinding");
  const r = await conductor.dispatch("row.unlink", { from: id("Excavate"), to: b });
  assert.ok(r.ok);
  assert.deepEqual(r.result, { unlinked: true, from: id("Excavate"), to: b });
  assert.deepEqual(preds(b), []);
  assert.equal(explanation(b).drivingPredecessor ?? null, null, "the engine no longer sees the link");
  const again = await conductor.dispatch("row.unlink", { from: id("Excavate"), to: b });
  assert.deepEqual((again as { result: unknown }).result, { error: "Those two rows are not linked." });
});
