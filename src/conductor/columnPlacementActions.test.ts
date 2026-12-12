/**
 * Inserting a column left / right / at the end, hiding it and showing it again —
 * through the ACTIONS every door calls: the column header menu, the "+" after the last
 * header, the toolbar's Insert column button (all three open the add-a-column dialog,
 * which dispatches `column.insert`), and `view.columnVisible`.
 *
 * ⚠ Proved red by breaking the source with `tools/mutation-control.mjs`: the store's freeze
 * growth and its undo/redo pairing (six mutants) and the two actions' use of the placement
 * and hide rules (four mutants) — every one RED against this file.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

const store = () => useSheetStore.getState();
const columns = () => store().sheet.columns;
const names = () => columns().map((c) => c.name);
const visibleNames = () => columns().filter((c) => !c.hidden).map((c) => c.name);
const idOf = (name: string) => columns().find((c) => c.name === name)!.id;
const result = (r: { ok: boolean; result?: unknown; error?: string }) => r.result as Record<string, unknown>;

function reset(frozen = 0) {
  store().setSheet(demoSheet());
  store().setFrozenColumnCount(frozen);
}

test("⚠⚠ `before` puts the new column immediately LEFT of the named one", async () => {
  reset();
  const r = await conductor.dispatch("column.insert", { name: "Trade", before: idOf("Start") });
  assert.equal(r.ok, true);
  const n = names();
  assert.equal(n.indexOf("Trade"), n.indexOf("Start") - 1, `Trade landed at ${n.indexOf("Trade")}: ${n.join(", ")}`);
});

test("`after` puts it immediately RIGHT, and neither puts it LAST", async () => {
  reset();
  await conductor.dispatch("column.insert", { name: "Trade", after: idOf("Duration") });
  assert.equal(names().indexOf("Trade"), names().indexOf("Duration") + 1);
  await conductor.dispatch("column.insert", { name: "Notes" });
  assert.equal(names().at(-1), "Notes");
});

test("⚠⚠ left of the FIRST column is refused with the menu's sentence, and adds nothing", async () => {
  reset();
  const before = columns().length;
  const r = await conductor.dispatch("column.insert", { name: "Trade", before: idOf("Task name") });
  assert.match(String(result(r).error), /first column and holds each row's name/);
  assert.equal(columns().length, before);
});

test("⚠⚠ inserted inside the FROZEN block, the freeze grows, the result says so, and ONE undo takes both back", async () => {
  reset(2); // Task name, Duration
  const r = await conductor.dispatch("column.insert", { name: "Trade", before: idOf("Duration") });
  assert.equal(store().view.frozenColumnCount, 3, "Duration was pushed out of the frozen block");
  assert.equal(result(r).frozenColumnCount, 3, "the freeze grew silently");
  assert.deepEqual(visibleNames().slice(0, 3), ["Task name", "Trade", "Duration"]);

  store().undo();
  assert.equal(names().includes("Trade"), false, "the insert did not undo");
  assert.equal(store().view.frozenColumnCount, 2, "undoing the insert left an extra column frozen");

  store().redo();
  assert.equal(names().includes("Trade"), true);
  assert.equal(store().view.frozenColumnCount, 3, "redo brought the column back without its freeze");
});

test("⚠ right of the LAST frozen column the freeze is left alone — and says nothing", async () => {
  reset(2);
  const r = await conductor.dispatch("column.insert", { name: "Trade", after: idOf("Duration") });
  assert.equal(store().view.frozenColumnCount, 2);
  assert.equal("frozenColumnCount" in result(r), false);
});

test("⚠ a freeze changed BY HAND after the insert is not overruled by undoing it", async () => {
  reset(2);
  await conductor.dispatch("column.insert", { name: "Trade", before: idOf("Duration") });
  store().setFrozenColumnCount(1);
  store().undo();
  assert.equal(store().view.frozenColumnCount, 1);
});

test("⚠⚠ the first column cannot be hidden — refused with a reason, and nothing changes", async () => {
  reset();
  const r = await conductor.dispatch("view.columnVisible", { column: idOf("Task name"), visible: false });
  assert.match(String(result(r).error), /holds each row's name, so it cannot be hidden/);
  assert.equal(columns()[0].hidden, undefined);
});

test("⚠ hide then show are ONE undo step each", async () => {
  reset();
  const depth = store().past.length;
  await conductor.dispatch("view.columnVisible", { column: idOf("Duration"), visible: false });
  assert.equal(visibleNames().includes("Duration"), false);
  assert.equal(store().past.length, depth + 1);
  await conductor.dispatch("view.columnVisible", { column: idOf("Duration"), visible: true });
  assert.equal(visibleNames().includes("Duration"), true);
  assert.equal(store().past.length, depth + 2);
  store().undo();
  assert.equal(visibleNames().includes("Duration"), false, "undo of show did not re-hide");
  store().undo();
  assert.equal(visibleNames().includes("Duration"), true, "undo of hide did not re-show");
});

test("each insert is ONE undo step", async () => {
  reset();
  const depth = store().past.length;
  await conductor.dispatch("column.insert", { name: "Trade", before: idOf("Start") });
  assert.equal(store().past.length, depth + 1);
});
