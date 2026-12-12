/**
 * *Zoom to fit* and *Zoom to selection* — the doors (2026-10-06).
 *
 * - two registered actions, `view.zoomToFit` and `view.zoomToSelection`, on the toolbar and the
 *   View menu, each with the timeline's chord in its tooltip;
 * - Zoom to selection GREYS with a reason while nothing is selected — on the rendered toolbar, by
 *   the one rule both renderers read — and refuses with the same sentence when dispatched anyway;
 * - the selection it fits is the one reading of the selection (`store/rowSelection.ts`), a range
 *   of rows and Ctrl/Cmd-picked bars included, and `rows` fits named rows instead;
 * - the chords and a double-clicked summary bar go through the SAME seam, not a copy of the fit.
 *
 * The fit's numbers are `render/gantt/fitView.test.ts`'s. ⚠ Proved red by breaking the source.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { conductor } from "../conductor/actions";
import { demoSheet } from "../model/factory";
import { useSheetStore } from "../store/sheetStore";
import { useWorkspaceStore } from "../state/workspaceStore";
import { NOTHING_SELECTED, NO_TIMELINE, setTimelineControl, type TimelineControl } from "../model/timelineSurface";
import { actionAvailable, greyedWhy, type Availability } from "./actionAvailability";
import { useAvailability } from "./useAvailability";
import { TOOLBAR_GROUPS } from "./toolbarItems";
import { AppToolbar, toolbarChord } from "./AppToolbar";
import { MENUS } from "./MenuBar";
import { keys } from "../keys";

const has = (a: string) => conductor.has(a);
const ITEMS = TOOLBAR_GROUPS.flatMap((g) => g.items);
const idle: Availability["idle"] = { view: { search: "", sort: [], groupBy: [], collapsed: new Set() }, rows: [], baselines: 0 };
const state = (nothingSelected: boolean) => ({ canUndo: true, canRedo: true, todayOff: null, nothingSelected });

// ── the actions exist, and are on the toolbar and the View menu ─────────────

test("both fits are registered, on the toolbar beside the zoom, and in the View menu", () => {
  for (const a of ["view.zoomToFit", "view.zoomToSelection"]) {
    assert.ok(has(a), `${a} is not registered`);
    assert.ok(ITEMS.some((i) => i.action === a), `${a} is not on the toolbar`);
  }
  const timeline = TOOLBAR_GROUPS.find((g) => g.id === "timeline")!.items.map((i) => i.label);
  assert.deepEqual(timeline, ["Zoom out", "Zoom in", "Zoom to fit", "Zoom to selection", "Today"]);
  const view = MENUS.find((m) => m.label === "View")!.items;
  assert.ok(view.some((i) => i.action === "view.zoomToFit" && i.label === "Zoom to fit"), "View ▸ Zoom to fit is missing");
  assert.ok(view.some((i) => i.action === "view.zoomToSelection" && i.label === "Zoom to selection"), "View ▸ Zoom to selection is missing");
});

test("⚠ each fit's tooltip names the timeline chord that fires it", () => {
  const byAction = (a: string) => ITEMS.find((i) => i.action === a)!;
  assert.equal(byAction("view.zoomToFit").timelineChord, "Mod+0");
  assert.equal(byAction("view.zoomToSelection").timelineChord, "Mod+Shift+0");
  // ⚠ The tooltip spells the chord the way THIS platform does, and the test runs on all three:
  // node reports `navigator.platform` as "MacIntel" on a Mac, so this file runs AS a Mac there and
  // the label is `⇧⌘0`. A pattern written for one spelling (`/Shift.*0/`) failed a clean snapshot
  // on macOS (2026-10-10). Each platform's exact label is pinned instead — stricter, not looser.
  const want = keys.platformInfo.mac ? "⇧⌘0 in the timeline" : "Ctrl+Shift+0 in the timeline";
  assert.equal(toolbarChord(byAction("view.zoomToSelection"), false), want);
  assert.equal(toolbarChord(byAction("view.zoomToFit"), false), want.replace(keys.platformInfo.mac ? "⇧" : "Shift+", ""));
});

// ── the grey, and its reason ────────────────────────────────────────────────

test("⚠⚠ Zoom to selection greys with NOTHING_SELECTED while nothing is selected — and only it", () => {
  const none = { state: state(true), idle };
  assert.equal(greyedWhy("view.zoomToSelection", undefined, none), NOTHING_SELECTED);
  assert.equal(actionAvailable("view.zoomToSelection", has, none.state), false);
  assert.equal(greyedWhy("view.zoomToSelection", undefined, { state: state(false), idle }), null, "greyed with a row selected");
  assert.equal(actionAvailable("view.zoomToSelection", has, state(false)), true);
  // The control: nothing else on the toolbar greys by the selection — Zoom to fit included.
  const greyed = ITEMS.filter((i) => actionAvailable(i.action, has, state(false)) && !actionAvailable(i.action, has, state(true)));
  assert.deepEqual(greyed.map((i) => i.label), ["Zoom to selection"]);
  assert.match(NOTHING_SELECTED, /Select one or more tasks/);
});

/*
 * Static markup reads the store's INITIAL state object (`greyedReason.test.ts` explains), so the
 * state a render should see is put on that object, for this file's process only.
 */
const initial = useSheetStore.getInitialState() as unknown as Record<string, unknown>;
const renderWith = (patch: Record<string, unknown>, el: ReactElement = createElement(AppToolbar)) => {
  Object.assign(initial, patch);
  return renderToStaticMarkup(el);
};
const button = (html: string, label: string) => {
  const m = html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`));
  assert.ok(m, `no ${label} button`);
  return m![0];
};

test("⚠⚠ the RENDERED toolbar greys Zoom to selection with no row selected, and lights it with one", () => {
  useWorkspaceStore.getState().reset();
  const sheet = demoSheet();
  let html = renderWith({ sheet, selection: { rowId: null, columnId: null } });
  assert.match(button(html, "Zoom to selection"), /aria-disabled="true"/, "live with nothing selected");
  assert.match(button(html, "Zoom to fit"), /aria-disabled="false"/, "control: Zoom to fit is live");
  html = renderWith({ selection: { rowId: sheet.rows[3].id, columnId: null } });
  assert.match(button(html, "Zoom to selection"), /aria-disabled="false"/, "greyed with a row selected");
});

test("useAvailability reads the selection: nothingSelected is true with no row, false with one", () => {
  const Probe = () => createElement("i", null, JSON.stringify(useAvailability().state));
  const read = (patch: Record<string, unknown>) =>
    JSON.parse(renderWith(patch, createElement(Probe)).replace(/^<i>|<\/i>$/g, "").replace(/&quot;/g, '"'));
  assert.equal(read({ selection: { rowId: null, columnId: null } }).nothingSelected, true);
  assert.equal(read({ selection: { rowId: "r1", columnId: null } }).nothingSelected, false);
  read({ selection: { rowId: null, columnId: null } });
});

// ── the actions, against a timeline double ──────────────────────────────────

const double = (seen: { zoom: string[]; rows: (readonly string[])[] }): TimelineControl => ({
  zoom: (d) => (seen.zoom.push(d), { ok: true, pxPerDay: 33.333, day: "2026-01-05", finish: "2026-03-20" }),
  today: () => ({ ok: true, pxPerDay: 14 }),
  fitRows: (ids) => (seen.rows.push(ids), { ok: true, pxPerDay: 80, day: "2026-02-02", finish: "2026-02-10" }),
});

test("view.zoomToFit is the programme fit — the seam's `fit`, and nothing else", async () => {
  const seen = { zoom: [] as string[], rows: [] as (readonly string[])[] };
  setTimelineControl(double(seen));
  try {
    assert.deepEqual(await conductor.dispatch("view.zoomToFit", {}), { ok: true, result: { zoomed: "fit", pxPerDay: 33.33 } });
    assert.deepEqual(seen.zoom, ["fit"]);
    assert.deepEqual(seen.rows, []);
  } finally {
    setTimelineControl(null);
  }
});

test("⚠⚠ view.zoomToSelection fits the selected RANGE of rows — every row between anchor and active", async () => {
  const sheet = demoSheet();
  const ids = sheet.rows.map((r) => r.id as string);
  useSheetStore.setState({ sheet, selection: { rowId: ids[4] as never, columnId: null, anchorRowId: ids[2] as never } });
  const seen = { zoom: [] as string[], rows: [] as (readonly string[])[] };
  setTimelineControl(double(seen));
  try {
    const r = await conductor.dispatch("view.zoomToSelection", {});
    assert.deepEqual(r, { ok: true, result: { zoomedTo: { start: "2026-02-02", finish: "2026-02-10" }, rows: 3, pxPerDay: 80 } });
    assert.deepEqual(seen.rows, [ids.slice(2, 5)]);
    // `rows` fits the named rows instead of the selection — what a double-clicked summary sends.
    await conductor.dispatch("view.zoomToSelection", { rows: [ids[0]] });
    assert.deepEqual(seen.rows[1], [ids[0]]);
    // ⚠⚠ Bars PICKED with Ctrl/Cmd-click (the selection's `rows`) count — not only the range.
    useSheetStore.setState({ selection: { rowId: ids[6] as never, columnId: null, anchorRowId: ids[6] as never, rows: [ids[1], ids[6]] as never } });
    const picked = await conductor.dispatch("view.zoomToSelection", {});
    assert.equal((picked as { result: { rows: number } }).result.rows, 2);
    assert.deepEqual(seen.rows[2], [ids[1], ids[6]], "a Ctrl-picked bar was left out of the fit");
  } finally {
    setTimelineControl(null);
  }
});

test("⚠ view.zoomToSelection REFUSES with the greyed item's sentence when nothing is selected — before the timeline", async () => {
  useSheetStore.setState({ selection: { rowId: null, columnId: null } });
  const seen = { zoom: [] as string[], rows: [] as (readonly string[])[] };
  setTimelineControl(double(seen));
  try {
    assert.deepEqual(await conductor.dispatch("view.zoomToSelection", {}), { ok: true, result: { error: NOTHING_SELECTED } });
    assert.deepEqual(seen.rows, [], "the timeline was asked to fit nothing");
  } finally {
    setTimelineControl(null);
  }
  // And with no timeline at all, the seam's own sentence.
  useSheetStore.setState({ selection: { rowId: useSheetStore.getState().sheet.rows[0].id, columnId: null } });
  assert.deepEqual(await conductor.dispatch("view.zoomToSelection", {}), { ok: true, result: { error: NO_TIMELINE } });
  assert.deepEqual(await conductor.dispatch("view.zoomToFit", {}), { ok: true, result: { error: NO_TIMELINE } });
});

// ── one fit behind every door ───────────────────────────────────────────────

const src = (f: string) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), "utf8");

test("⛔ the chords go through the SAME seam the buttons dispatch to — no second copy of the fit", () => {
  const view = src("../render/ScheduleView.tsx");
  const chordFit = view.slice(view.indexOf('if (chord === "mod+0")'), view.indexOf('if (chord === "mod+t"'));
  assert.ok(chordFit.length > 0, "control: the chord block was found");
  assert.match(chordFit, /timelineZoom\("fit"\)/, "Mod+0 fits by a route other than the toolbar's");
  assert.match(chordFit, /timelineFitRows\(ids\)/, "Mod+Shift+0 fits by a route other than the toolbar's");
  assert.doesNotMatch(chordFit, /fitPxPerDay|fitView/, "a chord computes its own fit again");
  // The seam's two fits use the one rule, with their margins.
  // ⚠ With the fitted rows' labels (2026-10-07): every row's for the programme, the selection's own.
  assert.match(view, /fitView\(span, WINDOW_PAD, r\.win\.from, r\.el\.clientWidth, now, labelReachRef\.current\?\.\(null\) \?\? \[\]\)/);
  assert.match(view, /const labels = labelReachRef\.current\?\.\(rowIds\) \?\? \[\];\s*const fit = fitView\(span, selectionPad\(span\), r\.win\.from, r\.el\.clientWidth, pxPerDayRef\.current, labels\)/);
  assert.match(view, /labelReachRef=\{labelReachRef\}/, "the Gantt is handed the ref it publishes the label ends through");
  assert.match(view, /applyFit\(el, fitView\(span, \{ before: 1, after: 1 \}/, "the look-ahead's fit left the one rule");
});

test("⛔ a double-clicked SUMMARY bar dispatches view.zoomToSelection with that row — and only on a summary", () => {
  const gantt = src("../render/gantt/Gantt.tsx");
  const at = gantt.indexOf("onDoubleClick={(e) => {");
  assert.ok(at > 0, "the timeline canvas has no double-click");
  const handler = gantt.slice(at, gantt.indexOf("onMouseMove={onMouseMove}", at));
  assert.match(handler, /const rowId = onSummary\(e\) \? probe\(e\)\?\.rowId : null;/, "the double-click is not limited to a summary bar");
  assert.match(handler, /announce\("view\.zoomToSelection", \{ rows: \[rowId\] \}/, "the double-click does not fit that summary");
});
