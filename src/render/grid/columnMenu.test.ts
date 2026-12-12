/**
 * The column header menu's structure group — Insert column left…, Insert column
 * right…, Hide column, Show hidden columns… — which items grey, and why.
 *
 * ⚠ The menu cannot be rendered under `node --test`, so the ITEMS are data
 * (`columnMenu.ts`) and the grid's use of them is pinned by source below. The
 * running behaviour is driven by `tools/probes/column-header-menu.steps.mjs`.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { demoSheet } from "../../model/factory";
import { columnStructureItems } from "./columnMenu";
import { placementParams } from "../../state/columnDialogStore";

const sheet = demoSheet();
const idOf = (name: string) => sheet.columns.find((c) => c.name === name)!.id;
const byKey = (columnId: string) => Object.fromEntries(columnStructureItems(sheet.columns, columnId).map((e) => [e.key, e]));

test("the four items, in order, on an ordinary column — all live", () => {
  const items = columnStructureItems(sheet.columns, idOf("Duration"));
  assert.deepEqual(items.map((e) => e.key), ["insertLeft", "insertRight", "hide", "showHidden"]);
  const greyed = items.filter((e) => e.disabledReason !== undefined && e.key !== "showHidden");
  assert.deepEqual(greyed, [], "an insert or hide item was greyed on Duration");
  assert.equal(items[0].label, "Insert column left…");
  assert.equal(items[1].label, "Insert column right…");
});

test("⚠⚠ on the NAME column, Insert left and Hide grey WITH their reasons; Insert right stays live", () => {
  const m = byKey(idOf("Task name"));
  assert.match(m.insertLeft.disabledReason ?? "", /holds each row's name, so a new column cannot go to its left/);
  assert.match(m.hide.disabledReason ?? "", /holds each row's name, so it cannot be hidden/);
  assert.equal(m.insertRight.disabledReason, undefined);
});

test("⚠⚠ Show hidden columns… counts what is hidden, and greys only when nothing is", () => {
  const hidden = sheet.columns.filter((c) => c.hidden).length;
  assert.ok(hidden > 10, `the control: the demo sheet ships hidden schedule fields (${hidden})`);
  const m = byKey(idOf("Duration"));
  assert.equal(m.showHidden.label, `Show hidden columns… (${hidden})`);
  assert.equal(m.showHidden.disabledReason, undefined);

  const none = sheet.columns.map((c) => ({ ...c, hidden: false }));
  const n = Object.fromEntries(columnStructureItems(none, idOf("Duration")).map((e) => [e.key, e]));
  assert.match(n.showHidden.disabledReason ?? "", /No column on this sheet is hidden/);
  assert.equal(n.showHidden.label, "Show hidden columns…", "nothing hidden: no '(0)'");
});

test("⚠ the dialog request turns into the action's placement: left → before, right → after, end → neither", () => {
  assert.deepEqual(placementParams({ at: "left", of: "c1" }, "sel"), { before: "c1" });
  assert.deepEqual(placementParams({ at: "right", of: "c1" }, "sel"), { after: "c1" });
  assert.deepEqual(placementParams({ at: "end" }, "sel"), {}, "the + went somewhere other than the end");
  assert.deepEqual(placementParams({ at: "selected" }, "sel"), { after: "sel" });
  assert.deepEqual(placementParams({ at: "selected" }, null), {});
});

test("⛔ the grid wires each item to its door — left/right to the dialog, hide to the action, + to the END", () => {
  const src = readFileSync(fileURLToPath(new URL("./Grid.tsx", import.meta.url)), "utf8");
  assert.match(src, /columnStructureItems\(sheet\.columns, columnId\)/, "the header menu no longer reads columnMenu.ts");
  assert.match(src, /insertLeft: \(\) => useColumnDialogStore\.getState\(\)\.open\(\{ at: "left", of: columnId \}\)/);
  assert.match(src, /insertRight: \(\) => useColumnDialogStore\.getState\(\)\.open\(\{ at: "right", of: columnId \}\)/);
  assert.match(src, /hide: \(\) => void conductor\.dispatch\("view\.columnVisible", \{ column: columnId, visible: false \}\)/);
  assert.match(src, /data-add-column-end\s+onClick=\{\(\) => useColumnDialogStore\.getState\(\)\.open\(\{ at: "end" \}\)\}/);
  // A greyed item must carry its reason to the menu, or it greys in silence.
  assert.match(src, /disabled: e\.disabledReason !== undefined,\s+title: e\.disabledReason,/);
});

test("⚠⚠ the header strip drives the body too — focusing the + must not leave every heading over the wrong column", () => {
  // Driven 2026-10-03: with only body → header synced, focusing the "+" from the far left scrolled
  // the header strip alone and put every heading 989px off its data. The probe measures it live
  // (`column-header-menu.steps.mjs`); this pins the line that fixes it.
  const src = readFileSync(fileURLToPath(new URL("./Grid.tsx", import.meta.url)), "utf8");
  const header = src.slice(src.indexOf("ref={headerRef}"), src.indexOf("ref={headerRef}") + 1500);
  assert.match(header, /onScroll=\{\(e\) => \{\s*const body = parentRef\.current;\s*const x = e\.currentTarget\.scrollLeft;\s*if \(body && body\.scrollLeft !== x\) body\.scrollLeft = x;/);
  assert.match(src, /const totalWidth = .* \+ ADD_COLUMN_WIDTH;/, "the body is not wide enough to bring the + into view");
});
