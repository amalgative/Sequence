/**
 * ROADMAP 3.5.4 — the rail's order and visibility, and that a workspace PROFILE
 * carries both (3.5.8, `plan.md` D11).
 *
 * ⚠ The arithmetic is asserted through what the rail DRAWS (`resolveVisible`), not
 * through the stored array alone — an `order` can look right and draw wrong.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { dragReorder, drawnRail, fullOrder, insertionIndex, railAreas, railSeparators, reorderedRail } from "./railOrder";
import { parseWorkspace, resolveVisible } from "./workspace";
import { conductor } from "../conductor/actions";
import { PANELS, VISIBLE_PANELS } from "../panels/panels";
import { useWorkspaceStore } from "../state/workspaceStore";
import { useProfilesStore } from "../state/profilesStore";

const ALL = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
const drawn = (rail: { hidden: string[]; order: string[] }) => resolveVisible(ALL, rail).map((p) => p.id);

// ── the arithmetic ──────────────────────────────────────────────────────────

test("⚠ reorderedRail puts the named ids first and keeps the rest in their current order", () => {
  assert.deepEqual(reorderedRail(ALL, { order: [] }, ["d", "b"]), ["d", "b", "a", "c", "e"]);
  // From an already-customised order, the untouched ones keep THAT order, not the shipped one.
  assert.deepEqual(reorderedRail(ALL, { order: ["e", "a"] }, ["c"]), ["c", "e", "a", "b", "d"]);
});

test("⚠⚠ an id this build does not know is KEPT, after the known ones — invariant 8", () => {
  const next = reorderedRail(ALL, { order: ["future", "b"] }, ["c"]);
  assert.ok(next.includes("future"), "a newer build's panel was dropped on re-save");
  assert.deepEqual(next.filter((x) => x !== "future"), ["c", "b", "a", "d", "e"]);
});

test("⚠ an unknown id in the REQUEST is not written", () => {
  assert.deepEqual(reorderedRail(ALL, { order: [] }, ["nope", "b"]), ["b", "a", "c", "d", "e"]);
});

test("⚠ fullOrder is every known id in the CURRENT order, hidden ones included", () => {
  assert.deepEqual(fullOrder(ALL, { order: ["d", "b"] }), ["d", "b", "a", "c", "e"]);
});

test("⚠ insertionIndex counts the icons whose middle is above the pointer", () => {
  const mids = [10, 30, 50];
  assert.deepEqual([0, 20, 40, 60].map((y) => insertionIndex(mids, y)), [0, 1, 2, 3]);
});

test("⚠⚠ a drag lands where the pointer says — up, down, to the ends, and just below itself", () => {
  const full = ["a", "b", "c", "d", "e"];
  assert.deepEqual(dragReorder(full, full, "d", 1), ["a", "d", "b", "c", "e"], "dragged up");
  assert.deepEqual(dragReorder(full, full, "b", 4), ["a", "c", "d", "b", "e"], "dragged down");
  assert.deepEqual(dragReorder(full, full, "c", 0), ["c", "a", "b", "d", "e"], "to the top");
  assert.deepEqual(dragReorder(full, full, "a", 5), ["b", "c", "d", "e", "a"], "to the bottom");
  // ⚠ The index is measured with the icon still in place: just below itself is `from + 1`.
  assert.deepEqual(dragReorder(full, full, "b", 2), full, "a drop just below itself moved it");
  assert.deepEqual(dragReorder(full, full, "b", 1), full, "a drop just above itself moved it");
});

test("⚠⚠ a drag past a HIDDEN panel keeps the hidden one's place — showing it again puts it back", () => {
  const full = ["a", "b", "c", "d", "e"];
  const visible = ["a", "b", "d", "e"]; // c is hidden
  const next = dragReorder(full, visible, "e", 0);
  assert.deepEqual(next, ["e", "a", "b", "c", "d"]);
  assert.deepEqual(drawn({ hidden: ["c"], order: next }), ["e", "a", "b", "d"], "the rail draws the drag");
  assert.deepEqual(drawn({ hidden: [], order: next }), ["e", "a", "b", "c", "d"], "c came back somewhere else");
});

test("⚠ dropped BELOW the last visible icon, a panel goes straight after it — not past a hidden one at the end", () => {
  const full = ["a", "b", "c", "d", "e"];
  const visible = ["a", "b", "c", "d"]; // e is hidden, and last
  const next = dragReorder(full, visible, "a", 4);
  assert.deepEqual(next, ["b", "c", "d", "a", "e"], "the drop jumped the hidden panel");
});

// ── through the actions and a profile ───────────────────────────────────────

const railDrawn = () => drawnRail(VISIBLE_PANELS, useWorkspaceStore.getState().workspace.rail).map((p) => p.id);

test("⚠ rail.hide / rail.show take an icon off and put it back IN ITS PLACE", async () => {
  useWorkspaceStore.getState().reset();
  const before = railDrawn();
  const id = before[2];
  await conductor.dispatch("rail.hide", { panel: id });
  assert.ok(!railDrawn().includes(id), "rail.hide left the icon");
  await conductor.dispatch("rail.show", { panel: id });
  assert.deepEqual(railDrawn(), before, "rail.show put it back somewhere else");
});

test("⚠ rail.reorder refuses a panel named twice, and an unknown panel", async () => {
  useWorkspaceStore.getState().reset();
  const twice = await conductor.dispatch("rail.reorder", { order: ["quality", "quality"] });
  assert.match(String((twice.ok && (twice.result as { error?: string }).error) || ""), /more than once/);
  const unknown = await conductor.dispatch("rail.reorder", { order: ["nope"] });
  assert.equal(unknown.ok, false, "an unknown panel id was accepted");
});

test("⚠⚠ a PROFILE carries the rail's order AND visibility, and rail.reset leaves the rest of the layout alone", async () => {
  useProfilesStore.setState({ profiles: [], activeProfileId: null });
  useWorkspaceStore.getState().reset();
  const shipped = railDrawn();
  const [first, second, third] = shipped;

  await conductor.dispatch("rail.reorder", { order: [third, first] });
  await conductor.dispatch("rail.hide", { panel: second });
  const custom = railDrawn();
  assert.deepEqual(custom.slice(0, 2), [third, first], "the control: the reorder drew");
  assert.ok(!custom.includes(second), "the control: the hide drew");
  const saved = useProfilesStore.getState().saveCurrent("Mine");

  await conductor.dispatch("toolbar.toggle", { shown: false });
  await conductor.dispatch("rail.reset", {});
  assert.deepEqual(railDrawn(), shipped, "rail.reset did not restore the shipped rail");
  assert.equal(useWorkspaceStore.getState().workspace.toolbar.hidden, true, "rail.reset reset more than the rail");

  useProfilesStore.getState().apply(saved.id);
  assert.deepEqual(railDrawn(), custom, "applying the profile did not bring back its rail");
  // And the hidden panel comes back to the place it was dragged to, not the shipped one.
  await conductor.dispatch("rail.show", { panel: second });
  assert.deepEqual(railDrawn().slice(0, 3), [third, first, second]);
  assert.ok(PANELS.length >= VISIBLE_PANELS.length);
});

test("⚠ a pointer exactly ON an icon's middle drops ABOVE that icon — only middles strictly above it count", () => {
  assert.equal(insertionIndex([10, 30, 50], 30), 1);
  assert.equal(insertionIndex([10, 30, 50], 30.5), 2);
});

// ── rule 4: the grouped rail, the pinned pair, and the migration (2026-10-03) ──

/** The 2026-10-03 ruling, spelled out by hand — so a reshuffle of `PANELS` cannot quietly redefine it. */
const GROUPED = [
  "schedule", "detail", "views", "files", "rules", "automation",
  "baselines", "lookahead", "quality", "recovery", "scenarios",
  "resources", "cost",
  "reports", "dashboards", "packs",
  "comments", "notifications", "history", "permissions", "assistant", "documents",
  "backups", "settings",
];

/**
 * A rail dragged under 0.6.3, whose shipped order was the ungrouped one. `fullOrder` wrote
 * every id, so this is what such a workspace or profile actually holds: Cost dragged to the
 * top and Settings to third place, Backups still where 0.6.3 shipped it.
 */
const DRAGGED_UNDER_063 = [
  "cost", "schedule", "settings", "detail", "quality", "baselines", "views", "reports",
  "dashboards", "packs", "backups", "rules", "resources", "scenarios", "lookahead", "recovery",
  "documents", "comments", "notifications", "history", "permissions", "automation",
];

const visibleIds = new Set<string>(VISIBLE_PANELS.map((p) => p.id));
const inThisBuild = (ids: string[]) => ids.filter((id) => visibleIds.has(id));

test("⚠⚠ the shipped rail is the ruled grouped order, Backups and Settings last", () => {
  assert.deepEqual(drawnRail(PANELS, { hidden: [], order: [] }).map((p) => p.id), GROUPED);
  const { bottom } = railAreas(PANELS, { hidden: [], order: [] });
  assert.deepEqual(bottom.map((p) => p.id), ["backups", "settings"]);
});

test("⚠⚠ rule 4 — a rail dragged under the old build keeps its order; only Backups and Settings move to the bottom", () => {
  // The control: read the old way, Settings is third — the fixture really does exercise the move.
  assert.equal(resolveVisible(PANELS, { hidden: [], order: DRAGGED_UNDER_063 })[2].id, "settings");
  const drawnNow = drawnRail(PANELS, { hidden: [], order: DRAGGED_UNDER_063 }).map((p) => p.id);
  const unpinned = DRAGGED_UNDER_063.filter((id) => id !== "settings" && id !== "backups");
  const unlistedNew = PANELS.filter((p) => !DRAGGED_UNDER_063.includes(p.id) && p.group !== "pinned").map((p) => p.id);
  // In THEIR stored relative order: Settings was dragged above Backups, so it stays above it; panels added later append before the pinned pair.
  assert.deepEqual(drawnNow, [...unpinned, ...unlistedNew, "settings", "backups"]);
});

test("⚠⚠ rule 4 is applied when the rail is READ — an older profile's stored order and its unknown ids are not rewritten", async () => {
  const stored = [...DRAGGED_UNDER_063, "a-panel-from-a-newer-build"];
  const w = parseWorkspace({ rail: { order: stored, hidden: ["quality"] } });
  assert.deepEqual(w.rail.order, stored, "loading the profile rewrote its order");
  useWorkspaceStore.getState().setWorkspace(w);
  const drawnNow = railDrawn();
  assert.deepEqual(drawnNow.slice(-2), inThisBuild(["settings", "backups"]));
  assert.ok(!drawnNow.includes("quality"), "the profile's hidden panel came back");
  const described = await conductor.dispatch("workspace.describe", {});
  const rail = (described.ok && (described.result as { rail: { visible: string[]; unknown: string[] } }).rail) || null;
  assert.deepEqual(rail?.visible, drawnNow, "workspace.describe reports an order the rail does not draw");
  assert.deepEqual(rail?.unknown, ["a-panel-from-a-newer-build"]);

  // The next reorder writes the order back partitioned, and still keeps the unknown id.
  await conductor.dispatch("rail.reorder", { order: ["schedule"] });
  const after = useWorkspaceStore.getState().workspace.rail.order;
  assert.deepEqual(after.slice(-3), ["settings", "backups", "a-panel-from-a-newer-build"]);
  assert.equal(after[0], "schedule");
  useWorkspaceStore.getState().reset();
});

test("⚠⚠ Reset the rail gives the grouped order, from a rail dragged under the old build", async () => {
  useWorkspaceStore.getState().reset();
  useWorkspaceStore.getState().setRailOrder(DRAGGED_UNDER_063);
  await conductor.dispatch("rail.hide", { panel: "cost" });
  assert.notDeepEqual(railDrawn(), inThisBuild(GROUPED), "the control: the dragged rail is not already grouped");
  await conductor.dispatch("rail.reset", {});
  assert.deepEqual(railDrawn(), inThisBuild(GROUPED));
});

test("⚠ a separator goes above each icon whose group differs from the one above it — in the CURRENT order", () => {
  const g = (id: string, group: string) => ({ id, group });
  assert.deepEqual(railSeparators([g("a", "x"), g("b", "x"), g("c", "y"), g("d", "x")]), ["c", "d"]);
  // Never above the first icon, and none at all for one group.
  assert.deepEqual(railSeparators([g("a", "x"), g("b", "x")]), []);
  assert.deepEqual(railSeparators([]), []);
  // The shipped top area: one line above the first panel of each group after the first.
  const { top } = railAreas(PANELS, { hidden: [], order: [] });
  assert.deepEqual(railSeparators(top), ["baselines", "resources", "reports", "comments"]);
  // Dragged: Cost on top of the rail gets a line beneath it (Schedule is Plan), and the
  // Resources group it left keeps only the line that is still true.
  const dragged = railAreas(PANELS, { hidden: [], order: reorderedRail(PANELS, { order: [] }, ["cost"]) }).top;
  assert.deepEqual(railSeparators(dragged), ["schedule", "baselines", "resources", "reports", "comments"]);
});

test("⚠ separators are worked out over what is DRAWN — hiding a whole group leaves one line, not two", () => {
  const { top } = railAreas(PANELS, { hidden: ["resources", "cost"], order: [] });
  assert.deepEqual(railSeparators(top), ["baselines", "reports", "comments"]);
});

test("⚠⚠ naming a pinned panel in rail.reorder reorders the pinned pair and never lifts it to the top", async () => {
  assert.deepEqual(reorderedRail(PANELS, { order: [] }, ["settings", "cost"]), [
    "cost", ...GROUPED.filter((id) => id !== "cost" && id !== "settings" && id !== "backups"), "settings", "backups",
  ]);
  useWorkspaceStore.getState().reset();
  await conductor.dispatch("rail.reorder", { order: ["settings", "cost"] });
  const drawnNow = railDrawn();
  assert.equal(drawnNow[0], "cost");
  assert.deepEqual(drawnNow.slice(-2), ["settings", "backups"]);
  useWorkspaceStore.getState().reset();
});

test("⚠ fullOrder writes the pinned pair last, whatever the stored order put first", () => {
  const full = fullOrder(PANELS, { order: ["settings", "backups", "cost"] });
  assert.deepEqual(full.slice(-2), ["settings", "backups"]);
  assert.equal(full[0], "cost");
});

test("⚠ a drag stays in its area — the pinned pair swap, and a panel alone in its area does not move", () => {
  const full = fullOrder(PANELS, { order: [] });
  const swapped = dragReorder(full, ["backups", "settings"], "settings", 0);
  assert.deepEqual(swapped.slice(-2), ["settings", "backups"]);
  assert.deepEqual(swapped.slice(0, -2), full.slice(0, -2), "the swap moved a top-area panel");
  // Backups hidden: Settings is alone in the bottom area, and dropping it anywhere is no move.
  assert.deepEqual(dragReorder(full, ["settings"], "settings", 1), full);
  assert.deepEqual(dragReorder(full, ["settings"], "settings", 0), full);
});
