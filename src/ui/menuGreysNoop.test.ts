/**
 * ⛔ Menu items that would change nothing are GREYED, with the reason on hover — ruled 2026-10-03
 * from the drive-the-app sweep. Data ▸ Clear all filters / Clear sort / Clear grouping, View ▸
 * Collapse to level ▸ Level N / Expand all, and Schedule ▸ Baselines ▸ Compare against… / Set the
 * primary baseline… were live on a sheet where they had nothing to act on, while Undo already greyed.
 *
 * The rule is `model/nothingToDo.ts` (tested there). This file holds the MENU to it: the real items,
 * with their real fixed params, against the real store — greyed on a fresh sheet, live once there is
 * something to act on — and, by source, that the bar actually consults the rule and shows its reason.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MENUS, type Item } from "./MenuBar";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { NOTHING, nothingToDo } from "../model/nothingToDo";

const leaves = (items: Item[], trail: string[] = []): { item: Item; name: string }[] =>
  items.flatMap((i) =>
    i.items?.length ? leaves(i.items, [...trail, i.label ?? ""]) : i.action ? [{ item: i, name: [...trail, i.label ?? i.action].join(" ▸ ") }] : [],
  );
const all = MENUS.flatMap((m) => leaves(m.items, [m.label]));
const find = (name: string) => {
  const hit = all.find((x) => x.name === name);
  assert.ok(hit, `no menu item "${name}"`);
  return hit!.item;
};

/** What MenuBar's `idleWhy` asks — the store's view, rows and baseline count. */
const why = (item: Item) => {
  const s = useSheetStore.getState();
  return nothingToDo(item.action!, item.params, { view: s.view, rows: s.sheet.rows, baselines: s.sheet.baselines.length });
};
const reset = () => useSheetStore.getState().setSheet(demoSheet());

test("the Data menu's Clear items: greyed on a fresh sheet, live once there is something to clear", () => {
  reset();
  const s = () => useSheetStore.getState();
  const filters = find("Data ▸ Clear all filters");
  const sort = find("Data ▸ Clear sort");
  const group = find("Data ▸ Clear grouping");
  assert.equal(why(filters), NOTHING.filter);
  assert.equal(why(sort), NOTHING.sort);
  assert.equal(why(group), NOTHING.group);

  const owner = s().sheet.columns.find((c) => c.name === "Owner")!;
  s().setSearch("Excavate");
  s().setSort([{ columnId: owner.id, dir: "asc" }]);
  s().setGroupBy([owner.id]);
  assert.equal(why(filters), null);
  assert.equal(why(sort), null);
  assert.equal(why(group), null);
});

test("View ▸ Collapse to level: Expand all greyed until something is collapsed; the level reached greys itself", () => {
  reset();
  const s = () => useSheetStore.getState();
  const expand = find("View ▸ Collapse to level ▸ Expand all");
  const level1 = find("View ▸ Collapse to level ▸ Level 1");
  const level9 = find("View ▸ Collapse to level ▸ Level 9");
  assert.equal(why(expand), NOTHING.expanded);
  assert.equal(why(level1), null, "control: level 1 folds the demo sheet");
  assert.equal(why(level9), NOTHING.tooShallow(9), "the demo sheet is not nine levels deep");

  s().setCollapsed(new Set(s().sheet.rows.filter((r) => s().sheet.rows.some((c) => c.parentId === r.id)).map((r) => r.id)));
  assert.equal(why(expand), null, "something is collapsed now");
  assert.equal(why(level1), NOTHING.alreadyAt(1), "every parent collapsed IS level 1");
  assert.equal(why(level9), null, "level 9 would unfold everything");
});

test("Schedule ▸ Baselines: both pickers greyed with 'Take a baseline first' until one is taken", () => {
  reset();
  const compare = find("Schedule ▸ Baselines ▸ Compare against…");
  const primary = find("Schedule ▸ Baselines ▸ Set the primary baseline…");
  assert.equal(why(compare), "Take a baseline first.");
  assert.equal(why(primary), "Take a baseline first.");
  useSheetStore.getState().takeBaseline("Contract", "2026-01-05T00:00:00.000Z");
  assert.equal(why(compare), null);
  assert.equal(why(primary), null);
});

const bar = readFileSync(fileURLToPath(new URL("./MenuBar.tsx", import.meta.url)), "utf8");
const menuItem = readFileSync(fileURLToPath(new URL("./MenuItem.tsx", import.meta.url)), "utf8");

test("the bar CONSULTS the rule: `enabled` greys an idle item, and the reason is the greyed item's hover", () => {
  const enabled = bar.slice(bar.indexOf("const enabled = (item: Item): boolean => {"), bar.indexOf("Keyboard navigation"));
  assert.match(enabled, /if \(idleWhy\(item\)\) return false;/, "enabled() never asks whether the item would do nothing");
  // ⚠ Through `greyedWhy` (`actionAvailability.ts`), which asks `nothingToDo` — the one reason the
  // toolbar gives too (2026-10-06). `greyedReason.test.ts` holds that function to nothingToDo's answers.
  assert.match(
    bar,
    /const idleWhy = \(item: Item\): string \| null => greyedWhy\(item\.action, item\.params, availability\);/,
    "idleWhy does not ask the shared reason with the item's own params (the collapse level)",
  );
  assert.match(menuItem, /const description =\s*\(!live && !hasChildren \? why\(item\) : null\) \?\?/, "a greyed item's hover is not its reason");
  assert.equal((bar.match(/why=\{idleWhy\}/g) ?? []).length, 1, "the top-level rows are not given the reason");
  assert.equal((menuItem.match(/why=\{why\}/g) ?? []).length, 1, "submenu rows are not given the reason");
});
