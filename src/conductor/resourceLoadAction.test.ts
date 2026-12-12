/**
 * The resource-load surfaces an agent and a printed page reach: `resource.load`, `view.resourceLoad`
 * and the dashboard's `resourceLoad` widget — and that all three quote the ONE reading.
 *
 * ⚠ The fixture is the probe's: the worked example with Blinding's predecessor cleared so it runs
 * beside Excavate (Mon 5 – Tue 6 Jan 2026), both assigned to A. Mason at 100% through
 * `resource.assign` — so Mason is at 200% on the 5th and the 6th and nowhere else over.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useResourceLoadStore } from "../state/resourceLoadStore";
import { demoSheet } from "../model/factory";
import { ResourceSchema } from "../model/resource";
import { DashboardSchema } from "../model/dashboard";
import { LOAD_BLOCKERS } from "../engine/resourceLoad";
import { LOAD_SCOPE_NOTE, RESOURCE_LOAD_MAX_PERIODS, loadSeverity, type DashboardData, type WidgetData } from "../engine/dashboard";
import { dashboardPages } from "../output/dashboardPage";
import { compareDashboards } from "../engine/snapshot";
import { deserialize, serialize } from "../io/amsq";
import type { ColumnId, RowId } from "../model/ids";

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r as { error?: unknown }).error)}`);
  return r.result as T;
};
const s = () => useSheetStore.getState();
const rowNamed = (name: string) => String(s().sheet.rows.find((r) => r.cells[s().sheet.columns[0].id] === name)!.id);

const mason = ResourceSchema.parse({ id: "res_mason_load", kind: "person", name: "A. Mason" });

async function clash({ assign = true, resourcing = true } = {}) {
  s().setSheet(demoSheet());
  useResourcePoolStore.setState({ pool: [mason] });
  const pred = s().sheet.columns.find((c) => c.system === "predecessors")!.id as ColumnId;
  s().setCell(rowNamed("Blinding") as RowId, pred, null);
  if (resourcing) s().setResourcingEnabled(true);
  if (assign) {
    for (const n of ["Excavate", "Blinding"]) ok(await conductor.dispatch("resource.assign", { rowId: rowNamed(n), resourceId: mason.id }));
  }
}

type LoadResult = {
  blocked?: string;
  unit: string;
  scope: string;
  resources: { resourceId: string; name: string; peak: number; overAllocatedDays: number; buckets: { start: string; overAllocated: boolean; overDays: string[]; peak: number; rows: { name: string | null }[] }[] }[];
};

test("⛔ resource.load with nothing to show says WHY and how — resourcing off, then nothing assigned", async () => {
  await clash({ assign: false, resourcing: false });
  const off = ok<LoadResult>(await conductor.dispatch("resource.load", {}));
  assert.equal(off.blocked, LOAD_BLOCKERS.resourcingOff);
  assert.deepEqual(off.resources, []);
  s().setResourcingEnabled(true);
  assert.equal(ok<LoadResult>(await conductor.dispatch("resource.load", {})).blocked, LOAD_BLOCKERS.noAssignments);
});

test("⛔ resource.load: Mason's red days are the 5th and 6th — by day, by week — with both tasks named", async () => {
  await clash();
  const day = ok<LoadResult>(await conductor.dispatch("resource.load", { unit: "day" }));
  assert.equal(day.blocked, undefined);
  assert.equal(day.scope, "This schedule only.");
  const m = day.resources.find((r) => r.resourceId === mason.id)!;
  assert.equal(m.peak, 200);
  assert.equal(m.overAllocatedDays, 2);
  assert.deepEqual(m.buckets.filter((b) => b.overAllocated).map((b) => b.start), ["2026-01-05", "2026-01-06"]);
  assert.deepEqual(m.buckets[0].rows.map((r) => r.name).sort(), ["Blinding", "Excavate"]);

  const week = ok<LoadResult>(await conductor.dispatch("resource.load", { unit: "week", resource: "A. Mason" }));
  const w = week.resources[0];
  assert.equal(w.buckets[0].overAllocated, true);
  assert.deepEqual(w.buckets[0].overDays, ["2026-01-05", "2026-01-06"]);

  // ⛔ Levelling resolves the clash the chart shows: the same first day, the same figure.
  // (Excavate has float once Blinding no longer follows it, so one move clears both days.)
  const level = ok<{ unresolved: unknown[]; moves: { resolves: { resourceId: string; date: string; allocated: number; available: number } }[] }>(
    await conductor.dispatch("schedule.level", {}, { consent: "proposal" }),
  );
  assert.equal(level.moves.length, 1);
  assert.deepEqual(level.moves[0].resolves, { resourceId: mason.id, resourceName: "A. Mason", date: "2026-01-05", allocated: m.buckets[0].peak, available: 100 });
  assert.deepEqual(level.unresolved, []);

  const missing = await conductor.dispatch("resource.load", { resource: "Nobody" });
  assert.match(String((missing as { result?: { error?: string } }).result?.error), /No resource Nobody/);
});

test("⚠ view.resourceLoad shows, hides and chooses — and refuses a resource nobody has", async () => {
  await clash();
  useResourceLoadStore.setState({ shown: false, resourceId: null, unit: "auto", mode: "stacked" });
  const shown = ok<{ shown: boolean; resourceId: string | null; unit: string }>(
    await conductor.dispatch("view.resourceLoad", { resource: "A. Mason", unit: "week" }),
  );
  assert.deepEqual([shown.shown, shown.resourceId, shown.unit], [true, mason.id, "week"], "omitting `shown` toggles it on");
  assert.equal(useResourceLoadStore.getState().shown, true);
  ok(await conductor.dispatch("view.resourceLoad", {}));
  assert.equal(useResourceLoadStore.getState().shown, false, "and toggles it off");
  const refused = ok<{ error?: string }>(await conductor.dispatch("view.resourceLoad", { resource: "Nobody" }));
  assert.match(String(refused.error), /No resource Nobody/);
  assert.equal(useResourceLoadStore.getState().shown, false, "a refusal changes nothing");
});

test("⚠ view.resourceLoad sets the bar mode when asked, and keeps it when not", async () => {
  // Mutation sweep 2026-10-06: no test had passed `mode`.
  await clash();
  useResourceLoadStore.setState({ shown: false, resourceId: null, unit: "auto", mode: "stacked" });
  const single = ok<{ mode: string }>(await conductor.dispatch("view.resourceLoad", { shown: true, mode: "single" }));
  assert.equal(single.mode, "single");
  assert.equal(useResourceLoadStore.getState().mode, "single");
  ok(await conductor.dispatch("view.resourceLoad", { shown: true }));
  assert.equal(useResourceLoadStore.getState().mode, "single", "a call without `mode` leaves it");
});

async function dashboard(widget: Record<string, unknown>): Promise<DashboardData> {
  const saved = ok<{ saved: string }>(await conductor.dispatch("dashboard.save", { name: "Resourcing", widgets: [{ id: "wdg_load", kind: "resourceLoad", ...widget }] }));
  return ok<DashboardData>(await conductor.dispatch("dashboard.data", { dashboardId: saved.saved }));
}
const loadWidget = (d: DashboardData) => d.widgets[0].data as Extract<WidgetData, { kind: "resourceLoad" }>;

test("⛔ the dashboard widget: a red 200% cell in the week of the clash, across the whole programme", async () => {
  await clash();
  const w = loadWidget(await dashboard({ unit: "week" }));
  assert.equal(w.off, null);
  assert.deepEqual(w.periods.map((p) => p.label), ["w/c 5 Jan", "w/c 12 Jan", "w/c 19 Jan", "w/c 26 Jan"], "the programme runs to 27 Jan");
  const m = w.resources.find((r) => r.id === mason.id)!;
  assert.deepEqual(m.cells.map((c) => c.over), [true, false, false, false]);
  assert.equal(m.cells[0].peak, 200);
  assert.equal(m.overDays, 2);
  assert.ok(w.notes.includes(LOAD_SCOPE_NOTE), "it says it covers this schedule only");

  // ⛔ One reading: the widget's red is resource.load's red.
  const action = ok<LoadResult>(await conductor.dispatch("resource.load", { unit: "week" }));
  assert.equal(action.resources[0].buckets[0].overAllocated, m.cells[0].over);
});

test("⛔ the widget with resourcing off says so and how — never an empty heatmap — on screen data and on paper", async () => {
  await clash({ assign: false, resourcing: false });
  const d = await dashboard({ unit: "week" });
  const w = loadWidget(d);
  assert.equal(w.off, LOAD_BLOCKERS.resourcingOff);
  assert.deepEqual(w.resources, []);
  const texts = dashboardPages({ data: d, family: "sans-serif" }).flatMap((p) => p.ops.flatMap((o) => (o.op === "text" ? [o.text] : [])));
  assert.ok(texts.some((t) => /Resourcing is off/.test(t)), `the page carries the explanation: ${JSON.stringify(texts)}`);
});

test("⛔ printed: the page draws the red cell with its figure", async () => {
  await clash();
  const d = await dashboard({ unit: "week" });
  const page = dashboardPages({ data: d, family: "sans-serif" })[0];
  const texts = page.ops.flatMap((o) => (o.op === "text" ? [o.text] : []));
  assert.ok(texts.includes("200%"), `the figure is printed, not only the colour: ${JSON.stringify(texts)}`);
  assert.ok(texts.some((t) => t.startsWith("A. Mason")), "the resource is named");
  const reds = page.ops.filter((o) => o.op === "rect" && o.fill === "#c53030");
  assert.equal(reds.length, 1, "exactly one red cell — the week of the clash");
});

test("⚠ a day widget over a long programme stops at the cap and SAYS so", async () => {
  await clash();
  // Push Cure out a year so the programme is long enough to overflow the cap by day.
  const dur = s().sheet.columns.find((c) => c.system === "duration")!.id as ColumnId;
  s().setCell(rowNamed("Cure") as RowId, dur, "400d");
  const w = loadWidget(await dashboard({ unit: "day" }));
  assert.equal(w.periods.length, RESOURCE_LOAD_MAX_PERIODS);
  assert.ok(w.notes.some((n) => n.startsWith(`Showing the first ${RESOURCE_LOAD_MAX_PERIODS} of`)), JSON.stringify(w.notes));
  for (const r of w.resources) assert.equal(r.cells.length, w.periods.length, "every row of cells matches the columns");
});

test("⚠ compare names the change in over-allocated days, and resourcing switched off", async () => {
  await clash();
  const before = await dashboard({ unit: "week" });
  ok(await conductor.dispatch("resource.unassign", { rowId: rowNamed("Blinding"), assignmentId: s().sheet.assignments[rowNamed("Blinding")][0].id }));
  const after = ok<DashboardData>(await conductor.dispatch("dashboard.data", { dashboardId: (s().sheet.dashboards ?? [])[0].id }));
  const c = compareDashboards(before, after);
  assert.deepEqual(c.widgets[0]?.changes, ["A. Mason over-allocated days 2 → 0"]);
  assert.deepEqual(compareDashboards(before, before).widgets[0]?.changes ?? [], [], "no change, nothing said");
  // A widget pinned to a resource that HAS load does not say it has none.
  const pinned = loadWidget(await dashboard({ unit: "week", resourceId: mason.id }));
  assert.ok(pinned.resources.length > 0, "control: Mason has load");
  assert.ok(!pinned.notes.some((n) => /has no load on this schedule/.test(n)), pinned.notes.join(" | "));
  assert.ok(!pinned.notes.some((n) => /cannot be measured/.test(n)), "every day is measurable here, so nothing says otherwise");
  s().setResourcingEnabled(false);
  const off = ok<DashboardData>(await conductor.dispatch("dashboard.data", { dashboardId: (s().sheet.dashboards ?? [])[0].id }));
  assert.match(compareDashboards(after, off).widgets[0]?.changes[0] ?? "", /had a result, now none/);
});

test("⛔ schema 8 carries the widget: it validates, round-trips through the file, and defaults sensibly", () => {
  const dash = DashboardSchema.parse({ id: "dsh_load", name: "R", widgets: [{ id: "wdg_l", kind: "resourceLoad" }] });
  const w = dash.widgets[0] as Extract<(typeof dash.widgets)[number], { kind: "resourceLoad" }>;
  assert.deepEqual([w.unit, w.resourceId], ["week", null]);
  assert.throws(() => DashboardSchema.parse({ id: "dsh_x", name: "R", widgets: [{ id: "wdg_x", kind: "resourceLoad", unit: "quarter" }] }), "a quarter is not one of the load periods");
  const sheet = { ...demoSheet(), dashboards: [dash] };
  const back = deserialize(serialize(sheet));
  assert.deepEqual(back.dashboards, [dash]);
});

// ── Mutation sweep 2026-10-06: the printed heatmap's geometry and words, and the shade ─────────────

/** The load widget's own data, re-shaped, printed alone on a page. */
function printed(d: DashboardData, reshape: (w: Extract<WidgetData, { kind: "resourceLoad" }>) => Extract<WidgetData, { kind: "resourceLoad" }> = (w) => w) {
  const data = { ...d, widgets: [{ ...d.widgets[0], data: reshape(loadWidget(d)) }] } as DashboardData;
  const page = dashboardPages({ data, family: "sans-serif" })[0];
  const texts = page.ops.flatMap((o) => (o.op === "text" ? [o] : [])) as { text: string; x: number; y: number; size: number }[];
  const cells = page.ops.filter((o) => o.op === "rect" && o.strokeWidth === 0.5) as { x: number; y: number; w: number; h: number }[];
  return { texts, cells };
}

test("⚠ printed heatmap: a 120px name column, cells capped at 64 wide and 18 tall, every period, no false 'do not fit'", async () => {
  await clash();
  const d = await dashboard({ unit: "week" });
  const w = loadWidget(d);
  const { texts, cells } = printed(d);
  const name = texts.find((t) => t.text.startsWith("A. Mason"))!;
  const firstPeriod = texts.find((t) => t.text === w.periods[0]!.label && t.size === 7)!;
  assert.ok(name && firstPeriod, "control: the name and the first period are printed");
  assert.equal(firstPeriod.x - name.x, 121, "the period labels start after a 120px name column");
  assert.equal(cells.length, w.resources.length * w.periods.length, "a cell for every resource × period");
  assert.ok(cells.every((c) => c.w === 64), `a few periods across a wide cell are capped at 64px: ${cells.map((c) => c.w).join(",")}`);
  assert.ok(cells.every((c) => c.h === 18), `one resource is capped at 18px tall: ${cells.map((c) => c.h).join(",")}`);
  assert.ok(!texts.some((t) => /do not fit/.test(t.text)), "everything fits, so nothing is said to be left off");
  assert.ok(!texts.some((t) => t.text === "0%"), "an idle cell prints no figure");
  assert.ok(!w.notes.some((n) => n.startsWith("Showing the first")), "and the widget does not say it stopped early");
});

test("⚠ printed heatmap: an over-allocated resource reads 'over on 1 day' / 'over on 2 days'", async () => {
  await clash();
  const d = await dashboard({ unit: "week" });
  const label = (n: number) => printed(d, (w) => ({ ...w, resources: w.resources.map((r) => ({ ...r, overDays: n })) })).texts.find((t) => t.text.startsWith("A. Mason"))!.text;
  assert.equal(label(1), "A. Mason · over on 1 day");
  assert.equal(label(2), "A. Mason · over on 2 days");
});

test("⚠ printed heatmap: narrow day cells label every OTHER period, and the cut-off is said", async () => {
  await clash();
  const dur = s().sheet.columns.find((c) => c.system === "duration")!.id as ColumnId;
  s().setCell(rowNamed("Cure") as RowId, dur, "400d");
  const d = await dashboard({ unit: "day" });
  const w = loadWidget(d);
  const { texts, cells } = printed(d);
  const shown = cells.length / w.resources.length;
  assert.ok(shown < w.periods.length, "control: not every day fits the cell");
  const width = cells[0]!.w;
  assert.ok(width >= 26 && width < 36, `control: a day cell is ${width}px — narrower than a label`);
  const headers = texts.filter((t) => t.size === 7 && w.periods.some((p) => p.label.startsWith(t.text.replace(/…$/, ""))));
  assert.equal(headers.length, Math.ceil(shown / 2), "every other period is labelled");
  assert.ok(texts.some((t) => t.text.startsWith(`${w.periods.length - shown} later periods do not fit`)), "and the rest are said to be left off");
});

test("⚠ the shade of an over cell deepens with how far over it is — and stops at full", () => {
  assert.equal(loadSeverity({ peak: 150, capacity: 100, over: true })!.strength, 0.45 + 0.5 * 0.55);
  assert.equal(loadSeverity({ peak: 400, capacity: 100, over: true })!.strength, 1);
  // Under capacity: deeper the fuller, never past 0.6.
  assert.equal(loadSeverity({ peak: 50, capacity: 100, over: false })!.strength, 0.12 + 0.5 * 0.45);
  assert.equal(loadSeverity({ peak: 100, capacity: 100, over: false })!.strength, 0.12 + 0.45);
  assert.equal(loadSeverity({ peak: 0, capacity: 100, over: false }), null);
});

test("⚠ printed heatmap: 'resources do not fit' only when some are really left off — a full cell of rows says nothing", async () => {
  await clash();
  const d = await dashboard({ unit: "week" });
  for (const n of [12, 20, 40, 80]) {
    const { texts } = printed(d, (w) => ({ ...w, resources: Array.from({ length: n }, (_, k) => ({ ...w.resources[0]!, id: `r${k}`, name: `Crew ${k}` })) }));
    const drawn = texts.filter((t) => /^Crew \d+/.test(t.text)).length;
    const said = texts.find((t) => /resources do not fit/.test(t.text));
    if (drawn === n) assert.equal(said, undefined, `${n} resources, all ${drawn} drawn — nothing to say`);
    else assert.match(said?.text ?? "", new RegExp(`^${n - drawn} resources do not fit`), `${n} resources, ${drawn} drawn`);
  }
});

test("⚠ printed heatmap: an over cell's figure is white on red; a loaded cell under capacity prints in the text colour", async () => {
  await clash();
  const d = await dashboard({ unit: "week" });
  const fillOf = (data: DashboardData) => {
    const page = dashboardPages({ data, family: "sans-serif" })[0];
    return (page.ops.find((o) => o.op === "text" && o.text === "200%") as { fill: string } | undefined)?.fill;
  };
  assert.equal(fillOf(d), "#ffffff", "over capacity: white on the red cell");
  const under = { ...d, widgets: [{ ...d.widgets[0], data: { ...loadWidget(d), resources: loadWidget(d).resources.map((r) => ({ ...r, cells: r.cells.map((c) => (c ? { ...c, over: false, capacity: 400 } : c)) })) } }] } as DashboardData;
  assert.equal(fillOf(under), "#1b1f24", "under capacity: the text colour on the pale cell");
});

test("⚠ printed heatmap: with every period fitting, no footer is reserved — the rows get the whole height", async () => {
  await clash();
  const d = await dashboard({ unit: "week" });
  const n = 400;
  const { texts, cells } = printed(d, (w) => ({ ...w, resources: Array.from({ length: n }, (_, k) => ({ ...w.resources[0]!, id: `r${k}`, name: `Crew ${k}` })) }));
  assert.ok(cells.every((c) => c.h === 10), "control: squeezed to the 10px floor");
  const said = texts.find((t) => /resources do not fit/.test(t.text))!;
  assert.ok(said && !texts.some((t) => /later periods do not fit/.test(t.text)), "control: rows are cut, periods are not");
  const top = Math.min(...cells.map((c) => c.y)) - 14; // the box's top: the header band is 14px
  const bottom = said.y + 2; // the left-off line sits 2px above the box's foot
  const drawn = texts.filter((t) => /^Crew \d+/.test(t.text)).length;
  assert.equal(drawn, Math.floor((bottom - top - 14) / 10), "every 10px row the height allows is drawn");
});

test("⚠ Auto's period follows the zoom, and each threshold belongs to the finer period", async () => {
  // Mutation sweep 2026-10-06: the thresholds were not tested ON their values.
  const { autoUnit } = await import("../state/resourceLoadStore");
  assert.equal(autoUnit(8), "day");
  assert.equal(autoUnit(7.99), "week");
  assert.equal(autoUnit(1.5), "week");
  assert.equal(autoUnit(1.49), "month");
});
