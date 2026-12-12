/**
 * The add-a-column dialog's doors — Insert ▸ Column…, the toolbar's Insert column
 * button, the column header menu and the "+" after the last header — all open ONE
 * dialog, mounted once, and the toolbar never dispatches `column.insert` bare.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { conductor } from "../conductor/actions";
import { TOOLBAR_GROUPS } from "./toolbarItems";
import { MENU_SURFACE } from "./MenuBar";
import { placementSentence } from "./ColumnDialog";

const HERE = dirname(fileURLToPath(import.meta.url));
const ITEMS = TOOLBAR_GROUPS.flatMap((g) => g.items);
const requiredOf = (action: string): string[] =>
  ((conductor.manifest().find((t) => t.name === action)?.inputSchema as { required?: string[] } | undefined)?.required ?? []).slice();

test("⚠ the toolbar has an Insert column button, beside Add row, with its own icon", () => {
  const rows = TOOLBAR_GROUPS.find((g) => g.id === "rows")!;
  const at = rows.items.findIndex((i) => i.action === "column.insert");
  assert.ok(at >= 0, "the toolbar has no Insert column button");
  assert.equal(rows.items[at].label, "Insert column");
  assert.equal(rows.items[at].icon, "addColumn");
  assert.equal(rows.items[at - 1]?.action, "row.insert", "Insert column is not beside Add row");
});

test("⛔ every toolbar button supplies what its action REQUIRES — or opens a surface the toolbar can open", () => {
  // The menu's rule (`menuRequiredParams.test.ts`) for the toolbar: `column.insert` needs a heading,
  // and a click dispatching `{}` would put a raw validation dump in front of the person.
  const broken: string[] = [];
  for (const item of ITEMS) {
    if (!conductor.has(item.action)) continue;
    const missing = requiredOf(item.action).filter((k) => !(k in (item.params ?? {})));
    if (missing.length === 0) continue;
    const surface = MENU_SURFACE[item.action];
    const opens = surface && ("panel" in surface || surface.dialog === "column");
    if (!opens) broken.push(`${item.label} (${item.action}) is missing ${missing.join(", ")}`);
  }
  assert.deepEqual(broken, []);
  assert.ok(requiredOf("column.insert").includes("name"), "the control: column.insert really requires a heading");
});

test("⛔ the toolbar opens the surface BEFORE it would dispatch the item's own action", () => {
  const src = readFileSync(join(HERE, "AppToolbar.tsx"), "utf8");
  const body = src.slice(src.indexOf("const run = async"), src.indexOf("const { visible, overflow }"));
  const surface = body.indexOf("MENU_SURFACE[item.action]");
  const dialog = body.indexOf('useColumnDialogStore.getState().open({ at: "selected" })');
  const own = body.indexOf("conductor.dispatch(item.action");
  assert.ok(surface > 0 && dialog > surface, "the toolbar does not consult MENU_SURFACE and open the column dialog");
  assert.ok(own > dialog, "…before dispatching the item's own action");
  // …and the branch is the column dialog's, and it RETURNS — falling through would dispatch `{}` as well.
  assert.match(
    body,
    /if \(surface\?\.dialog === "column"\) \{\s*useColumnDialogStore\.getState\(\)\.open\(\{ at: "selected" \}\);\s*return done\(\);/,
  );
});

test("⛔ ONE mount of the dialog, in App — the menu bar opens it through the store rather than its own copy", () => {
  const app = readFileSync(join(HERE, "App.tsx"), "utf8");
  const menu = readFileSync(join(HERE, "MenuBar.tsx"), "utf8");
  assert.equal((app.match(/<ColumnDialogHost \/>/g) ?? []).length, 1);
  assert.doesNotMatch(menu, /<ColumnDialog\b/, "MenuBar mounts a second add-a-column dialog");
  assert.match(menu, /useColumnDialogStore\.getState\(\)\.open\(\{ at: "selected" \}\)/);
});

test("⚠ the Views panel greys its column toggle on the SAME hide rule the header menu and the action use", () => {
  const src = readFileSync(join(HERE, "panels", "ViewsPanel.tsx"), "utf8");
  assert.match(src, /disabled=\{hideRefusal\(sheet\.columns, c\.id\) !== null\}/, "the Views panel can hide what the action refuses");
});

test("the dialog SAYS where the column will go", () => {
  const cols = [{ id: "a", name: "Duration" }];
  assert.equal(placementSentence(cols, { before: "a" }), "Goes to the left of “Duration”.");
  assert.equal(placementSentence(cols, { after: "a" }), "Goes to the right of “Duration”.");
  assert.equal(placementSentence(cols, {}), "Goes after the last column.");
});
