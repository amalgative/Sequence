/**
 * View ▸ Panels agrees with the rail — ROADMAP 3.5.8's claim, finally asserted.
 *
 * ⚠⚠ **That row said the rail and this menu are "resolved through one shared
 * resolver so they cannot disagree", and they were not.** `ActivityBar` applied
 * `resolveVisible(PANELS, rail)`; the menu used raw `PANELS`. A profile that hid a
 * panel hid its rail icon and left its menu item.
 *
 * ⚠ It was invisible until the `panel.*` actions were registered, because every
 * item rendered greyed and a hidden panel looked no different from a shown one.
 * The fix that made the menu work is what made the disagreement matter.
 *
 * The load-bearing test is `sameListAsTheRail`: it compares the two derivations
 * rather than checking either against a hardcoded expectation, so it keeps holding
 * when panels are added or the resolver changes.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { withVisiblePanels } from "./MenuBar";
import { PANELS } from "../panels/panels";
import { drawnRail } from "../model/railOrder";
import type { Workspace } from "../model/workspace";

const rail = (over: Partial<Workspace["rail"]> = {}): Workspace["rail"] => ({
  hidden: [],
  order: [],
  open: null,
  width: 320,
  ...over,
});

/** The Panels submenu as the menu bar would render it for this rail state. */
function panelItems(r: Workspace["rail"]): string[] {
  const menus = [
    { label: "View", items: [{ action: null, label: "Panels", items: [] as unknown[] }] },
  ] as never;
  const out = withVisiblePanels(menus, r);
  const view = out.find((m) => m.label === "View")!;
  const panels = view.items.find((i) => i.label === "Panels")!;
  return (panels.items ?? []).map((i) => String(i.label));
}

test("⚠⚠ the menu lists exactly what the RAIL lists — one resolver, asserted", () => {
  for (const r of [
    rail(),
    rail({ hidden: ["notifications"] }),
    rail({ hidden: ["quality", "baselines", "rules"] }),
    rail({ order: ["settings", "quality"] }),
    rail({ hidden: ["documents"], order: ["notifications"] }),
  ]) {
    assert.deepEqual(
      panelItems(r),
      // ⚠ `drawnRail` since 2026-10-03: the rail draws Backups and Settings in a pinned
      // bottom area whatever the stored order says, and the menu lists them where the rail draws them.
      drawnRail(PANELS, r).map((p) => p.label),
      `the menu and the rail disagreed for ${JSON.stringify(r)}`,
    );
  }
});

test("⚠ a stored order naming Settings first still lists it with the pinned pair, LAST — where the rail draws it", () => {
  const items = panelItems(rail({ order: ["settings", "quality"] }));
  assert.equal(items[0], "Quality check");
  assert.deepEqual(items.slice(-2), ["Settings", "Backups"]);
});

test("⚠ a panel hidden by a profile is NOT offered in the menu", () => {
  const shown = panelItems(rail());
  const hidden = panelItems(rail({ hidden: ["notifications"] }));
  assert.ok(shown.includes("Notifications"), "it should be there by default");
  assert.ok(!hidden.includes("Notifications"), "a hidden panel must not be clickable here");
  assert.equal(hidden.length, shown.length - 1, "exactly one went");
});

test("⚠ the item's ACTION is the panel id, which is what makes it dispatch", () => {
  const menus = [
    { label: "View", items: [{ action: null, label: "Panels", items: [] as unknown[] }] },
  ] as never;
  const view = withVisiblePanels(menus, rail()).find((m) => m.label === "View")!;
  const items = view.items.find((i) => i.label === "Panels")!.items ?? [];
  for (const i of items) {
    assert.match(String(i.action), /^panel\./, `${i.label} is not wired to a panel action`);
  }
});

test("⚠ a profile hiding EVERY panel says so rather than drawing an empty box", () => {
  const all = PANELS.map((p) => p.id);
  const items = panelItems(rail({ hidden: all }));
  assert.equal(items.length, 1);
  assert.match(items[0], /hidden by this profile/);
});

test("⚠ menus other than View are returned untouched", () => {
  const menus = [
    { label: "File", items: [{ action: "file.save", label: "Save" }] },
    { label: "View", items: [{ action: null, label: "Panels", items: [] as unknown[] }] },
  ] as never;
  const out = withVisiblePanels(menus, rail());
  assert.deepEqual(out[0], menus[0], "File was rewritten");
});

test("⚠ a View menu with no Panels submenu is left alone", () => {
  // The transform must not invent the submenu — if it is ever removed from the
  // static tree, this should do nothing rather than resurrect it.
  const menus = [
    { label: "View", items: [{ action: "view.grid", label: "Grid" }] },
  ] as never;
  const out = withVisiblePanels(menus, rail());
  assert.deepEqual(out, menus);
});
