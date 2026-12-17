/**
 * The app toolbar — ROADMAP 3.5.3.
 *
 * What the brief promised, one test each:
 * - every button dispatches a REGISTERED action, with arguments that action accepts;
 * - it greys exactly when the menu would — by the ONE rule both call;
 * - its tooltip names the chord the registry fires, and a timeline chord only where
 *   `ScheduleView.tsx` really handles it;
 * - it is shown or hidden per workspace, and a profile carries that;
 * - it collapses whole groups, lowest priority first, when narrow.
 *
 * ⚠ Proved red by breaking the source, not by first-write green — see the report.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { conductor } from "../conductor/actions";
import { parseChord, shortcutLabel } from "../keys";
import { HANDLED_ELSEWHERE } from "../keys/defaults";
import { TOOLBAR_GROUPS, fitToolbar, widthOf, type ToolbarItem } from "./toolbarItems";
import { actionAvailable } from "./actionAvailability";
import { toolbarChord } from "./AppToolbar";
import { MENUS } from "./MenuBar";
import { useWorkspaceStore } from "../state/workspaceStore";
import { useProfilesStore } from "../state/profilesStore";
import { setTimelineControl, NO_TIMELINE } from "../model/timelineSurface";

const HERE = dirname(fileURLToPath(import.meta.url));
const ITEMS: ToolbarItem[] = TOOLBAR_GROUPS.flatMap((g) => g.items);
const has = (a: string) => conductor.has(a);

// ── every button is a registered action ─────────────────────────────────────

test("⚠⚠ every button names a REGISTERED action — none is a phantom", () => {
  assert.ok(ITEMS.length >= 15, `the control: the toolbar is being read (${ITEMS.length} items)`);
  const phantom = ITEMS.filter((i) => !conductor.has(i.action)).map((i) => i.action);
  assert.deepEqual(phantom, [], "these toolbar buttons name actions nothing registers");
});

test("⚠ every button's arguments are ones its action accepts — names AND enum values", () => {
  const schemas = new Map(conductor.manifest().map((t) => [t.name, t.inputSchema as { properties?: Record<string, { enum?: unknown[] }> }]));
  for (const item of ITEMS) {
    const props = schemas.get(item.action)?.properties ?? {};
    for (const [k, v] of Object.entries(item.params ?? {})) {
      assert.ok(k in props, `${item.label}: ${item.action} takes no "${k}"`);
      const allowed = props[k]?.enum;
      if (allowed) assert.ok(allowed.includes(v), `${item.label}: ${item.action}.${k} does not accept ${JSON.stringify(v)}`);
    }
  }
});

test("⚠ the brief's set is present: save, undo/redo, indent/outdent, add row, zoom, today, the views, reports/dashboards/packs", () => {
  const actions = new Set(ITEMS.map((i) => `${i.action}${i.params ? JSON.stringify(i.params) : ""}`));
  for (const want of [
    "file.save", "edit.undo", "edit.redo", "row.indent", "row.outdent", "row.insert",
    'view.zoom{"direction":"in"}', 'view.zoom{"direction":"out"}', "view.today",
    'view.splitRatio{"ratio":1}', 'view.splitRatio{"ratio":0}', "view.board", "view.calendar",
    "panel.reports", "panel.dashboards", "panel.packs",
  ]) assert.ok(actions.has(want), `the toolbar lost ${want}`);
});

// ── it greys by the menu's rule ─────────────────────────────────────────────

test("⚠⚠ Undo and Redo grey with their stacks, and nothing else on the toolbar does", () => {
  const live = (state: { canUndo: boolean; canRedo: boolean }) =>
    ITEMS.filter((i) => actionAvailable(i.action, has, state)).map((i) => i.label);
  const all = live({ canUndo: true, canRedo: true });
  assert.deepEqual(all, ITEMS.map((i) => i.label), "a registered button was greyed with both stacks full");

  const noUndo = live({ canUndo: false, canRedo: true });
  assert.deepEqual(all.filter((l) => !noUndo.includes(l)), ["Undo"], "an empty undo stack greyed the wrong buttons");
  const noRedo = live({ canUndo: true, canRedo: false });
  assert.deepEqual(all.filter((l) => !noRedo.includes(l)), ["Redo"], "an empty redo stack greyed the wrong buttons");
});

test("⚠ an UNREGISTERED action is unavailable — the rule a greyed menu item follows", () => {
  const full = { canUndo: true, canRedo: true };
  assert.equal(actionAvailable("no.such.action", has, full), false);
  assert.equal(actionAvailable(null, has, full), false);
  assert.equal(actionAvailable("file.save", has, full), true, "the control: a registered action is available");
});

test("⛔ the menu and the toolbar call the ONE rule — neither carries its own copy", () => {
  const menu = readFileSync(join(HERE, "MenuBar.tsx"), "utf8");
  const bar = readFileSync(join(HERE, "AppToolbar.tsx"), "utf8");
  assert.match(menu, /actionAvailable\(item\.action/, "MenuBar's `enabled` no longer asks actionAvailability");
  assert.match(bar, /actionAvailable\(item\.action/, "the toolbar no longer asks actionAvailability");
  // A second copy of the undo/redo special case is how the two would drift.
  for (const [name, src] of [["MenuBar.tsx", menu], ["AppToolbar.tsx", bar]] as const) {
    assert.doesNotMatch(src, /=== "edit\.undo"\) return/, `${name} carries its own copy of the Undo rule`);
  }
});

// ── the tooltip's chord ─────────────────────────────────────────────────────

test("⚠ the tooltip names the chord the REGISTRY fires — and nothing where none is bound", () => {
  const save = ITEMS.find((i) => i.action === "file.save")!;
  assert.ok(shortcutLabel("file.save"), "the control: Save is bound");
  assert.equal(toolbarChord(save, true), shortcutLabel("file.save"));
  const grid = ITEMS.find((i) => i.label === "Grid")!;
  assert.equal(toolbarChord(grid, true), shortcutLabel("view.splitRatio", { ratio: 1 }), "Grid must be labelled with the ratio-1 chord");
  // ⚠ Split is `view.splitRatio` with no ratio; the Grid and Gantt chords carry one and must not be claimed.
  const split = ITEMS.find((i) => i.label === "Split")!;
  assert.equal(toolbarChord(split, true), null, "Split advertised a chord that switches to Grid or Gantt");
});

test("⚠⚠ a timeline chord is shown only where ScheduleView handles it — and Mod+T never on the web", () => {
  const view = readFileSync(join(HERE, "..", "render", "ScheduleView.tsx"), "utf8");
  const withChord = ITEMS.filter((i) => i.timelineChord);
  assert.ok(withChord.length >= 3, "the control: the timeline chords are being read");
  for (const item of withChord) {
    const chord = parseChord(item.timelineChord!)!;
    assert.ok(view.includes(`"${chord}"`), `${item.label} advertises ${chord}, which ScheduleView.tsx does not handle`);
    assert.match(toolbarChord(item, true) ?? "", /in the timeline$/, `${item.label} must say where its chord works`);
  }
  const today = ITEMS.find((i) => i.action === "view.today")!;
  assert.equal(toolbarChord(today, false), null, "§Reserved gives Mod+T to the browser — the web tooltip must not offer it");
  // And the register agrees that Mod+T is desktop-only, so the two cannot drift apart.
  const reg = HANDLED_ELSEWHERE.find((h) => parseChord(h.key) === "mod+t");
  assert.match(reg?.where ?? "", /DESKTOP only/);
});

// ── shown or hidden per workspace ───────────────────────────────────────────

test("⚠ the toolbar is SHOWN by default, and View ▸ Toolbar is the door to toggle it", () => {
  useWorkspaceStore.getState().reset();
  assert.equal(useWorkspaceStore.getState().workspace.toolbar.hidden, false);
  const view = MENUS.find((m) => m.label === "View")!;
  assert.ok(view.items.some((i) => i.action === "toolbar.toggle"), "View ▸ Toolbar is gone");
});

test("⚠⚠ toolbar.toggle flips, and `shown` SETS rather than flips", async () => {
  useWorkspaceStore.getState().reset();
  const hidden = () => useWorkspaceStore.getState().workspace.toolbar.hidden;
  let r = await conductor.dispatch("toolbar.toggle", {});
  assert.deepEqual(r, { ok: true, result: { toolbar: "hidden" } });
  assert.equal(hidden(), true);
  r = await conductor.dispatch("toolbar.toggle", {});
  assert.equal(hidden(), false, "a second toggle did not bring it back");
  await conductor.dispatch("toolbar.toggle", { shown: true });
  assert.equal(hidden(), false, "shown:true on a shown toolbar hid it — it flipped instead of setting");
  await conductor.dispatch("toolbar.toggle", { shown: false });
  await conductor.dispatch("toolbar.toggle", { shown: false });
  assert.equal(hidden(), true, "shown:false twice showed it again");
});

test("⚠⚠ a workspace PROFILE carries the toolbar — hidden in one, shown in another", async () => {
  useProfilesStore.setState({ profiles: [], activeProfileId: null });
  useWorkspaceStore.getState().reset();
  await conductor.dispatch("toolbar.toggle", { shown: false });
  const bare = useProfilesStore.getState().saveCurrent("Bare");
  await conductor.dispatch("toolbar.toggle", { shown: true });
  const full = useProfilesStore.getState().saveCurrent("Full");

  useProfilesStore.getState().apply(bare.id);
  assert.equal(useWorkspaceStore.getState().workspace.toolbar.hidden, true, "applying the profile did not hide the toolbar");
  useProfilesStore.getState().apply(full.id);
  assert.equal(useWorkspaceStore.getState().workspace.toolbar.hidden, false, "applying the other profile did not show it");
});

test("⚠ a profile saved BEFORE the toolbar existed shows it — no opinion is the default, not 'hidden'", () => {
  useProfilesStore.setState({
    profiles: [{ id: "old", name: "Old", settings: {} as never, workspace: { rail: { hidden: ["cost"] } } as never }],
    activeProfileId: null,
  });
  useWorkspaceStore.getState().setWorkspace({ ...useWorkspaceStore.getState().workspace, toolbar: { hidden: true } });
  useProfilesStore.getState().apply("old");
  assert.equal(useWorkspaceStore.getState().workspace.rail.hidden.includes("cost"), true, "the control: the old profile applied");
  assert.equal(useWorkspaceStore.getState().workspace.toolbar.hidden, false);
});

// ── zoom and today reach the timeline by name ───────────────────────────────

test("⚠ view.zoom and view.today REFUSE with a sentence when no timeline is showing", async () => {
  setTimelineControl(null);
  assert.deepEqual(await conductor.dispatch("view.zoom", { direction: "in" }), { ok: true, result: { error: NO_TIMELINE } });
  assert.deepEqual(await conductor.dispatch("view.today", {}), { ok: true, result: { error: NO_TIMELINE } });
});

test("⚠ view.zoom passes its DIRECTION through — out is not in", async () => {
  const seen: string[] = [];
  setTimelineControl({
    zoom: (d) => (seen.push(d), { ok: true, pxPerDay: d === "in" ? 20 : 10 }),
    today: () => ({ ok: true, pxPerDay: 14, day: "2026-09-23" }),
  });
  try {
    await conductor.dispatch("view.zoom", { direction: "out" });
    await conductor.dispatch("view.zoom", { direction: "fit" });
    assert.deepEqual(seen, ["out", "fit"]);
    assert.deepEqual(await conductor.dispatch("view.today", {}), { ok: true, result: { scrolledTo: "2026-09-23" } });
    assert.equal((await conductor.dispatch("view.zoom", { direction: "sideways" })).ok, false, "an unknown direction was accepted");
  } finally {
    setTimelineControl(null);
  }
});

// ── collapsing when narrow ──────────────────────────────────────────────────

test("⚠ wide enough, everything is on the row and nothing is in More", () => {
  const r = fitToolbar(TOOLBAR_GROUPS, widthOf(TOOLBAR_GROUPS));
  assert.equal(r.visible.length, TOOLBAR_GROUPS.length);
  assert.deepEqual(r.overflow, []);
});

test("⚠⚠ one pixel short, the LOWEST-priority group leaves — and only it", () => {
  const r = fitToolbar(TOOLBAR_GROUPS, widthOf(TOOLBAR_GROUPS) - 1);
  const lowest = [...TOOLBAR_GROUPS].sort((a, b) => b.priority - a.priority)[0];
  assert.deepEqual(r.overflow, lowest.items, `expected ${lowest.id} to move to More`);
  assert.deepEqual(r.visible.map((g) => g.id), TOOLBAR_GROUPS.filter((g) => g !== lowest).map((g) => g.id));
});

test("⚠⚠ at EVERY width each button appears exactly once, groups stay whole, and Save stays", () => {
  let lastVisible = new Set(TOOLBAR_GROUPS.map((g) => g.id));
  for (let w = widthOf(TOOLBAR_GROUPS) + 20; w >= 0; w -= 3) {
    const { visible, overflow } = fitToolbar(TOOLBAR_GROUPS, w);
    const shown = visible.flatMap((g) => g.items);
    assert.equal(shown.length + overflow.length, ITEMS.length, `at ${w}px a button went missing or doubled`);
    assert.deepEqual([...shown, ...overflow].sort((a, b) => ITEMS.indexOf(a) - ITEMS.indexOf(b)), ITEMS, `at ${w}px`);
    assert.ok(visible.some((g) => g.id === "file"), `at ${w}px Save left the toolbar`);
    // Display order is kept on both halves.
    assert.deepEqual(overflow, [...overflow].sort((a, b) => ITEMS.indexOf(a) - ITEMS.indexOf(b)), `at ${w}px More is out of order`);
    // Narrowing never brings a group BACK — the SET, not the count: a group leaving
    // while a smaller, lower-priority one returns in its place keeps the count level.
    const back = visible.filter((g) => !lastVisible.has(g.id)).map((g) => g.id);
    assert.deepEqual(back, [], `at ${w}px a narrower row brought back ${back.join(", ")}`);
    lastVisible = new Set(visible.map((g) => g.id));
    // The kept groups plus More fit, unless only Save is left (it always stays).
    if (overflow.length && visible.length > 1) assert.ok(widthOf(visible) + 37 <= w, `at ${w}px the kept groups overflow the row`);
  }
});

test("⚠ collapse order is by PRIORITY: the outputs go first, then the critical path tools, then the timeline, the views, the rows", () => {
  const order: string[] = [];
  for (let w = widthOf(TOOLBAR_GROUPS); w >= 0; w -= 1) {
    for (const g of TOOLBAR_GROUPS) {
      if (!order.includes(g.id) && !fitToolbar(TOOLBAR_GROUPS, w).visible.includes(g)) order.push(g.id);
    }
  }
  assert.deepEqual(order, ["output", "critical", "timeline", "views", "rows", "edit"]);
});

// ── the critical path switches ──────────────────────────────────────────────

test("⚠ the critical path switches show pressed exactly while their mode is on — and no verb claims a state", () => {
  const off = { highlightCritical: false, criticalOnly: false, trace: null, copyingFormat: false, detailOpen: false };
  const byLabel = (l: string) => ITEMS.find((i) => i.label === l)!;
  const highlight = byLabel("Highlight critical path");
  const only = byLabel("Show only critical");
  const trace = byLabel("Trace drivers");
  assert.equal(highlight.pressed?.(off), false);
  assert.equal(highlight.pressed?.({ ...off, highlightCritical: true }), true);
  assert.equal(highlight.pressed?.({ ...off, criticalOnly: true }), false, "the highlight button followed the filter");
  assert.equal(only.pressed?.({ ...off, criticalOnly: true }), true);
  assert.equal(only.pressed?.({ ...off, highlightCritical: true }), false, "the filter button followed the highlight");
  assert.equal(trace.pressed?.({ ...off, trace: { direction: "drivers" } }), true);
  assert.equal(trace.pressed?.({ ...off, trace: { direction: "successors" } }), false, "Trace drivers showed pressed for a successors trace");
  assert.deepEqual(trace.params, { direction: "drivers" });
  // Verbs carry no pressed state at all — an aria-pressed on Save would announce a mode that does not exist.
  const switches = ITEMS.filter((i) => i.pressed).map((i) => i.label);
  // Copy formatting is a mode too (armed until spent or stopped) — pressed while it holds formatting.
  assert.deepEqual(switches, ["Copy formatting", "Row Detail", "Highlight critical path", "Show only critical", "Trace drivers"]);
  const brush = byLabel("Copy formatting");
  assert.equal(brush.pressed?.(off), false);
  assert.equal(brush.pressed?.({ ...off, copyingFormat: true }), true);
  assert.equal(brush.pressed?.({ ...off, highlightCritical: true, criticalOnly: true }), false, "the brush followed another switch");
  const bar = readFileSync(join(HERE, "AppToolbar.tsx"), "utf8");
  assert.match(bar, /aria-pressed=\{pressed\}/, "the toolbar no longer tells assistive tech which way a switch is");
});

test("the three tools are in the menus too: View, Data and Schedule", () => {
  const items = (label: string) => MENUS.find((m) => m.label === label)!.items.map((i) => `${i.action}${i.params ? JSON.stringify(i.params) : ""}`);
  assert.ok(items("View").includes("view.highlightCritical"), "View ▸ Highlight critical path is missing");
  assert.ok(items("Data").includes("view.criticalOnly"), "Data ▸ Show only critical is missing");
  for (const d of ["drivers", "successors", "off"]) {
    assert.ok(items("Schedule").includes(`view.trace{"direction":"${d}"}`), `Schedule ▸ trace ${d} is missing`);
  }
});
