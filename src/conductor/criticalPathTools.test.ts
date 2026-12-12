/**
 * The critical path tools (2026-10-03) through the doors a person and an agent use:
 * "Show only critical" as a FILTER (its row set, its count, Clear all filters, the menu's greying),
 * "Highlight critical path" and "Trace drivers" as view state, and what a saved view keeps.
 *
 * The fixture is the Worked example plus the two rows it lacks — every row of it is critical, so
 * on its own it cannot tell a working filter from one that keeps everything:
 *   - "Inspect rebar": 5d after Blinding, into Pour slab — NEAR-critical, one day of float;
 *   - "Order steel": 3d after Excavate, driving nothing — slack.
 *
 * ⚠ Proved red by breaking the source — see the report that landed this file.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { appendRow, demoSheet } from "../model/factory";
import { arrange, matchCount } from "../model/arrange";
import { isFiltering } from "../model/view";
import { nothingToDo, NOTHING } from "../model/nothingToDo";
import { criticalFilterMatch } from "../engine/schedule/critical";
import { drivingPathBack } from "../engine/schedule/drivingPath";
import { makeValueReader } from "../model/formatting";
import type { Sheet } from "../model";

function workedPlus(): Sheet {
  const sheet = demoSheet();
  const name = sheet.columns[0].id;
  const pred = sheet.columns.find((c) => c.system === "predecessors")!.id;
  const dur = sheet.columns.find((c) => c.system === "duration")!.id;
  const by = (n: string) => sheet.rows.find((r) => r.cells[name] === n)!;
  const sub = by("Substructure");
  const rows = [...sheet.rows];
  const inspect = appendRow(rows, { [name]: "Inspect rebar", [dur]: "5d", [pred]: [`${by("Blinding").id}:FS:0`] }, sub.id);
  rows.push(inspect);
  const order = appendRow(rows, { [name]: "Order steel", [dur]: "3d", [pred]: [`${by("Excavate").id}:FS:0`] }, sub.id);
  rows.push(order);
  const pour = by("Pour slab");
  const pourNext = { ...pour, cells: { ...pour.cells, [pred]: [...(pour.cells[pred] as string[]), `${inspect.id}:FS:0`] } };
  return { ...sheet, rows: rows.map((r) => (r.id === pour.id ? pourNext : r)) };
}

const st = () => useSheetStore.getState();
function open() {
  st().setSheet(workedPlus());
  st().setCriticalOnly(false);
  st().setHighlightCritical(false);
  st().setTrace(null);
  st().setSearch("");
  st().setFilter(undefined);
}
const nameOf = (id: string) => String(st().sheet.rows.find((r) => r.id === id)?.cells[st().sheet.columns[0].id] ?? "");
const idOf = (n: string) => st().sheet.rows.find((r) => r.cells[st().sheet.columns[0].id] === n)!.id;
/** What the grid would draw, through the same options `rowModel` passes. */
const arranged = (extra: { search?: string } = {}) => {
  const { sheet, derived, view } = st();
  return arrange(sheet, {
    read: makeValueReader(sheet.columns, sheet.rows, derived),
    criticalOnly: view.criticalOnly,
    isCritical: criticalFilterMatch(derived),
    ...extra,
  });
};

test("the control: the fixture has a near-critical row and a slack row, and everything else is critical", () => {
  open();
  const t = (n: string) => st().derived!.tasks.get(idOf(n))!;
  assert.equal(t("Inspect rebar").totalFloat, 1, "Inspect rebar must be NEAR-critical (1 day of float)");
  assert.equal(t("Inspect rebar").critical, false);
  assert.equal(t("Order steel").critical, false);
  for (const n of ["Excavate", "Blinding", "Rebar and formwork", "Pour slab", "Cure", "Strip formwork", "Substructure complete"]) {
    assert.equal(t(n).critical, true, `${n} should be critical`);
  }
});

// ── Show only critical — the row set ────────────────────────────────────────

test("⚠⚠ Show only critical keeps exactly the critical tasks — the near-critical and slack rows go", async () => {
  open();
  const all = arranged();
  assert.equal(all.length, 10, "the control: unfiltered, every row shows");
  await conductor.dispatch("view.criticalOnly", { on: true });
  const rows = arranged();
  const matched = rows.filter((a) => !a.contextOnly).map((a) => nameOf(a.row.id));
  assert.deepEqual(matched, ["Excavate", "Blinding", "Rebar and formwork", "Pour slab", "Cure", "Strip formwork", "Substructure complete"]);
  assert.ok(!rows.some((a) => nameOf(a.row.id) === "Inspect rebar"), "the NEAR-critical row (1d float) survived the filter");
  assert.ok(!rows.some((a) => nameOf(a.row.id) === "Order steel"), "the slack row survived the filter");
});

test("⚠⚠ the summary stays as CONTEXT — greyed, never counted, never a match that drags its children in", async () => {
  open();
  await conductor.dispatch("view.criticalOnly", { on: true });
  const rows = arranged();
  const sub = rows.find((a) => nameOf(a.row.id) === "Substructure");
  assert.ok(sub, "the summary above the critical work vanished — the critical rows float free of their phase");
  assert.equal(sub!.contextOnly, true, "the summary was counted as a match");
  assert.equal(matchCount(rows), 7, "the count must be the seven critical tasks, not the summary too");
  // ⚠ The engine DOES call the summary critical (its rolled-up float is 0) — the filter must not take it.
  assert.equal(st().derived!.tasks.get(idOf("Substructure"))!.critical, true, "the control: the summary is critical by float");
  assert.equal(criticalFilterMatch(st().derived)(idOf("Substructure")), false);
});

test("⚠ it composes with the search like every other hider — AND, never OR", async () => {
  open();
  const matchedBy = (search: string) => arranged({ search }).filter((a) => !a.contextOnly).map((a) => nameOf(a.row.id));
  // The control: "rebar" alone matches the critical Rebar and formwork AND the near-critical Inspect rebar.
  assert.deepEqual(matchedBy("rebar"), ["Rebar and formwork", "Inspect rebar"]);
  await conductor.dispatch("view.criticalOnly", { on: true });
  assert.deepEqual(matchedBy("rebar"), ["Rebar and formwork"], "critical-only and the search did not AND");
});

test("⚠ with no schedule to ask, nothing is critical — the filter never falls open", () => {
  open();
  const rows = arrange(st().sheet, { criticalOnly: true });
  assert.equal(matchCount(rows), 0);
  assert.equal(criticalFilterMatch(null)("anything"), false);
});

// ── it is a filter in every respect ─────────────────────────────────────────

test("⚠⚠ isFiltering counts it, so the count, the context rows and Clear all filters follow", () => {
  assert.equal(isFiltering({ criticalOnly: true }), true, "critical-only alone is not counted as filtering");
  assert.equal(isFiltering({ criticalOnly: false }), false);
  assert.equal(isFiltering({}), false);
});

test("⚠⚠ Clear all filters clears it and says so; with only it on, Clear all filters is NOT greyed", async () => {
  open();
  await conductor.dispatch("view.criticalOnly", { on: true });
  const state = { view: { ...st().view }, rows: st().sheet.rows, baselines: 0 };
  assert.equal(nothingToDo("view.clearFilter", undefined, state), null, "Clear all filters greyed while critical-only hid rows");
  const res = (await conductor.dispatch("view.clearFilter", {})) as { result?: { clearedCriticalOnly?: boolean; changed?: boolean } };
  assert.equal(st().view.criticalOnly, false, "Clear all filters left critical-only on — the partial verb again");
  assert.equal(res.result?.clearedCriticalOnly, true);
  assert.equal(res.result?.changed, undefined, "it reported nothing to do while clearing something");
  // And now there really is nothing: the menu greys, and says why.
  assert.equal(nothingToDo("view.clearFilter", undefined, { view: { ...st().view }, rows: st().sheet.rows, baselines: 0 }), NOTHING.filter);
});

test("the action toggles, reports the matched rows, and says when nothing is critical", async () => {
  open();
  const on = (await conductor.dispatch("view.criticalOnly", {})) as { result?: { criticalOnly: boolean; matched: number; rows: string[] } };
  assert.equal(on.result?.criticalOnly, true);
  assert.equal(on.result?.matched, 7);
  assert.ok(!on.result?.rows.includes("Inspect rebar"));
  const off = (await conductor.dispatch("view.criticalOnly", {})) as { result?: { criticalOnly: boolean } };
  assert.equal(off.result?.criticalOnly, false);
  assert.equal(st().view.criticalOnly, false);
});

// ── Highlight critical path ─────────────────────────────────────────────────

test("Highlight critical path toggles view state and never touches the rows shown", async () => {
  open();
  const before = arranged().length;
  await conductor.dispatch("view.highlightCritical", {});
  assert.equal(st().view.highlightCritical, true);
  assert.equal(arranged().length, before, "the highlight HID rows — that is the filter's job");
  assert.equal(isFiltering(st().view), false, "the highlight counted as a filter");
  await conductor.dispatch("view.highlightCritical", { on: false });
  assert.equal(st().view.highlightCritical, false);
});

// ── Trace drivers ───────────────────────────────────────────────────────────

test("⚠⚠ Trace drivers on Cure names the chain Excavate → … → Cure — drivingPathBack's, in order", async () => {
  open();
  st().select(idOf("Cure"), null);
  const res = (await conductor.dispatch("view.trace", { direction: "drivers" })) as { result?: { tracing: string; chain: string[] } };
  assert.deepEqual(res.result?.chain, ["Excavate", "Blinding", "Rebar and formwork", "Pour slab", "Cure"]);
  assert.deepEqual(res.result?.chain, drivingPathBack(st().derived!, idOf("Cure")).map((h) => nameOf(h.id)));
  assert.deepEqual(st().view.trace, { rowId: idOf("Cure"), direction: "drivers" });
});

test("⚠ a trace that has nowhere to go says so — and one that does carries no such note", async () => {
  // Mutation sweep 2026-10-06: the two notes were never asserted, on or off.
  open();
  st().select(idOf("Excavate"), null);
  const first = (await conductor.dispatch("view.trace", { direction: "drivers" })) as { result?: { chain: string[]; note?: string } };
  assert.deepEqual(first.result?.chain, ["Excavate"], "control: nothing drives the first task");
  assert.match(first.result?.note ?? "", /Nothing drives this task/);
  await conductor.dispatch("view.trace", { direction: "off" });
  st().select(idOf("Cure"), null);
  const cure = (await conductor.dispatch("view.trace", { direction: "drivers" })) as { result?: { note?: string } };
  assert.equal(cure.result?.note, undefined, "Cure has drivers: no note");
  await conductor.dispatch("view.trace", { direction: "off" });
  const ids = st().sheet.rows.map((r) => String(r.id));
  const last = ids.find((id) => st().derived!.tasks.get(id)?.role !== "summary" && ![...ids].some((o) => String(st().sheet.rows.find((r) => String(r.id) === o)!.cells[st().sheet.columns.find((c) => c.system === "predecessors")!.id] ?? "").includes(id)))!;
  st().select(last as never, null);
  const end = (await conductor.dispatch("view.trace", { direction: "successors" })) as { result?: { drives: string[]; note?: string } };
  assert.deepEqual(end.result?.drives, [], "control: the last task drives nothing");
  assert.match(end.result?.note ?? "", /This task drives nothing/);
  await conductor.dispatch("view.trace", { direction: "off" });
  st().select(idOf("Excavate"), null);
  const drives = (await conductor.dispatch("view.trace", { direction: "successors" })) as { result?: { note?: string } };
  assert.equal(drives.result?.note, undefined, "Excavate drives the chain: no note");
  await conductor.dispatch("view.trace", { direction: "off" });
});

test("⚠ the same trace again toggles it off; 'off' clears; 'off' with nothing traced says so and greys", async () => {
  open();
  st().select(idOf("Cure"), null);
  await conductor.dispatch("view.trace", { direction: "drivers" });
  await conductor.dispatch("view.trace", { direction: "drivers" });
  assert.equal(st().view.trace, null, "the toolbar's switch did not switch off");
  await conductor.dispatch("view.trace", { direction: "successors" });
  assert.equal(st().view.trace?.direction, "successors");
  await conductor.dispatch("view.trace", { direction: "off" });
  assert.equal(st().view.trace, null);
  const idle = (await conductor.dispatch("view.trace", { direction: "off" })) as { result?: { changed?: boolean; note?: string } };
  assert.equal(idle.result?.changed, false);
  assert.equal(idle.result?.note, NOTHING.noTrace);
  const s = { view: { ...st().view }, rows: st().sheet.rows, baselines: 0 };
  assert.equal(nothingToDo("view.trace", { direction: "off" }, s), NOTHING.noTrace, "Clear trace is live with nothing traced");
  st().setTrace({ rowId: idOf("Cure"), direction: "drivers" });
  assert.equal(nothingToDo("view.trace", { direction: "off" }, { ...s, view: { ...st().view } }), null, "Clear trace greyed while tracing");
  assert.equal(nothingToDo("view.trace", { direction: "drivers" }, s), null, "tracing is never 'nothing to do'");
});

test("Trace successors names everything the row drives; a named row works without a selection", async () => {
  open();
  st().select(null, null);
  const none = (await conductor.dispatch("view.trace", { direction: "drivers" })) as { result?: { error?: string } };
  assert.match(none.result?.error ?? "", /Select a task/);
  const res = (await conductor.dispatch("view.trace", { direction: "successors", row: "Blinding" })) as { result?: { drives: string[] } };
  assert.deepEqual(new Set(res.result?.drives), new Set(["Rebar and formwork", "Inspect rebar", "Pour slab", "Cure", "Strip formwork", "Substructure complete"]));
  assert.ok(!res.result?.drives.includes("Order steel"));
});

// ── saved views, and documents ──────────────────────────────────────────────

test("⚠⚠ a saved view keeps Show only critical and the highlight — and never the trace", async () => {
  open();
  st().setCriticalOnly(true);
  st().setHighlightCritical(true);
  st().setTrace({ rowId: idOf("Cure"), direction: "drivers" });
  const id = st().saveView("Critical");
  const saved = st().sheet.views.find((v) => v.id === id)!;
  assert.equal(saved.criticalOnly, true);
  assert.equal(saved.highlightCritical, true);
  assert.ok(!("trace" in saved), "the trace leaked into the saved view");
  st().setCriticalOnly(false);
  st().setHighlightCritical(false);
  st().setTrace(null);
  st().applyView(id);
  assert.equal(st().view.criticalOnly, true, "applying the view did not restore critical-only");
  assert.equal(st().view.highlightCritical, true, "applying the view did not restore the highlight");
  assert.equal(st().view.trace, null, "applying a view started a trace");
  // ⚠ And a trace in progress is CARRIED across applying a view, like the look-ahead mode: it is
  // about the row in front of you, not something the view says.
  st().setTrace({ rowId: idOf("Pour slab"), direction: "successors" });
  st().applyView(id);
  assert.deepEqual(st().view.trace, { rowId: idOf("Pour slab"), direction: "successors" }, "applying a view dropped the trace");
});

test("⚠ opening another schedule drops the trace — it named a row of the old one", () => {
  open();
  st().setTrace({ rowId: idOf("Cure"), direction: "drivers" });
  st().setSheet(workedPlus());
  assert.equal(st().view.trace, null);
});
