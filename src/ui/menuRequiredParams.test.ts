import { test } from "node:test";
import assert from "node:assert/strict";
import { MENUS, MENU_SURFACE, type Item } from "./MenuBar";
import { conductor } from "../conductor/actions";
import { PANELS } from "../panels/panels";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * ⛔ Every LIVE menu item can be clicked without the action refusing it for a missing argument.
 *
 * ## Found by driving, 2026-10-02 (the pre-0.6.4 sweep, `tools/probes/sweep-menus.steps.mjs`)
 *
 * Schedule ▸ Scenarios ▸ New scenario…, Compare with live and Merge back… were enabled — their actions
 * are registered — and every one of them dispatched `{}`. `schedule.scenario.new` requires a `name` and
 * an `at`; `.diff` and `.merge` require a `scenarioId`. So each click put a raw validation dump in front
 * of the person: "⚠ Invalid params for schedule.scenario.new: [ { "code": "invalid_type" …". The rule
 * an existing test pins — every menu action is REGISTERED — said nothing about whether a click could
 * ever satisfy it.
 *
 * Report ▸ Duplicate template… was the fourth, found by the same sweep: `templateId` and `name`.
 *
 * ▶ The general rule: for each leaf, the arguments a click can supply — the item's fixed `params`, what
 * it reads from the app's state, the one value its prompt or file picker gathers — must cover every
 * argument the action's schema REQUIRES. An item that cannot gather what its action needs must open
 * the surface that can
 * (`MENU_SURFACE` — a dialog, or the rail panel where the work is done), which is what the calendar
 * editor and the add-a-column dialog already did.
 */

const leaves = (items: Item[]): Item[] =>
  items.flatMap((i) => (i.items?.length ? leaves(i.items) : i.action ? [i] : []));

/** What a click on this item hands the action, by key. */
const supplied = (item: Item): Set<string> =>
  new Set([
    ...Object.keys(item.params ?? {}),
    ...Object.keys(item.fromState ?? {}),
    ...(item.prompt ? [item.prompt.param] : []),
    ...(item.file ? [item.file.param] : []),
  ]);

const requiredOf = (action: string): string[] => {
  const tool = conductor.manifest().find((t) => t.name === action);
  return ((tool?.inputSchema as { required?: string[] } | undefined)?.required ?? []).slice();
};

test("⛔ every live menu item supplies every argument its action requires — or opens a surface that gathers them", () => {
  const broken: string[] = [];
  for (const menu of MENUS) {
    for (const item of leaves(menu.items)) {
      const action = item.action!;
      if (!conductor.has(action)) continue; // greyed, or pruned outside a dev build — not clickable
      if (MENU_SURFACE[action]) continue; // opens a dialog or a panel instead of dispatching
      const have = supplied(item);
      const missing = requiredOf(action).filter((k) => !have.has(k));
      if (missing.length) broken.push(`${menu.label} ▸ ${item.label ?? action} (${action}) is missing ${missing.join(", ")}`);
    }
  }
  assert.deepEqual(broken, [], `menu items whose click the action refuses:\n  ${broken.join("\n  ")}`);
});

test("the Scenarios submenu opens the Scenarios panel — where a scenario is named, compared and merged", () => {
  const scenarios = MENUS.find((m) => m.label === "Schedule")!.items.find((i) => i.label === "Scenarios")!;
  // ⚠ Two items need nothing named, so their click supplies every argument (the test above holds
  // them to that): Compare scenarios… opens its own view on the current schedule and up to three
  // scenarios, and Return to the live schedule leaves whichever scenario is open (0.6.5). Shared
  // scenarios lists what is shared with the room, naming none (0.6.6).
  const NEEDS_NOTHING = ["view.compareScenarios", "schedule.scenario.stopEditing", "schedule.scenario.shared"];
  for (const item of scenarios.items!) {
    if (item.action === null) continue; // the separator
    if (NEEDS_NOTHING.includes(item.action!)) continue;
    assert.deepEqual(MENU_SURFACE[item.action!], { panel: "scenarios" }, `${item.label} opens the Scenarios panel`);
  }
  for (const a of NEEDS_NOTHING) {
    assert.ok(scenarios.items!.some((i) => i.action === a), `the exemption above names ${a}, which is no longer in the submenu`);
  }
  // Edit a scenario… is the one that DOES need a name — WHICH scenario — so it goes to the panel.
  assert.ok(scenarios.items!.some((i) => i.action === "schedule.scenario.edit"), "Edit a scenario… is in the submenu");
});

test("Duplicate template… copies the template IN USE, under the name the person types", () => {
  const item = leaves(MENUS.find((m) => m.label === "Report")!.items).find((i) => i.action === "output.duplicateTemplate")!;
  assert.equal(item.prompt?.param, "name");
  assert.deepEqual(Object.keys(item.fromState ?? {}), ["templateId"]);
});

test("every panel a menu item redirects to is a real, built panel with its own action", () => {
  for (const [action, surface] of Object.entries(MENU_SURFACE)) {
    if (!("panel" in surface)) continue;
    assert.ok(PANELS.some((p) => p.id === surface.panel), `${action} → unknown panel ${surface.panel}`);
    assert.ok(conductor.has(`panel.${surface.panel}`), `${action} → panel.${surface.panel} is not registered`);
  }
});

/**
 * ⚠ The tables above are only half of it: the menu bar has to CONSULT them. A component cannot be
 * rendered under `node --test`, so this pins the order inside `runItem` instead — the surface is
 * checked, and the state-read arguments merged, before the item's own action is dispatched.
 * Deleting either line puts the raw validation dump back on screen while every table test stays green.
 */
test("runItem opens the surface, and reads the state-backed arguments, BEFORE dispatching the item's action", () => {
  // ⚠ fileURLToPath, never `.pathname` — this repo's path contains a space.
  const src = readFileSync(fileURLToPath(new URL("./MenuBar.tsx", import.meta.url)), "utf8");
  const body = src.slice(src.indexOf("const runItem = useCallback("), src.indexOf("const run = useCallback("));
  // ⚠ The surface step moved into `openMenuSurface` (2026-10-03) so the macOS system bar's path can
  // be driven headlessly — `nativeMenu.test.ts` drives it; here, that runItem still calls it FIRST.
  const surface = body.indexOf("await openMenuSurface(item,");
  const bail = body.indexOf("if (opened) return;");
  const panel = body.indexOf("conductor.dispatch(`panel.${panel}`");
  const state = body.indexOf("Object.entries(item.fromState ?? {})");
  const own = body.indexOf("conductor.dispatch(item.action");
  assert.ok(surface > 0 && panel > surface && bail > panel, "runItem opens the surface (a panel through its own action) and stops");
  assert.ok(state > 0, "runItem merges fromState into the params");
  assert.ok(own > bail && own > state, "…and only then dispatches the item's own action");
  const helper = src.slice(src.indexOf("export async function openMenuSurface("), src.indexOf("export const MENUS"));
  assert.match(helper, /MENU_SURFACE\[item\.action\]/, "openMenuSurface reads the table");
});
