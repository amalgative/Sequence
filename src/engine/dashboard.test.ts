import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, demoSheet } from "../model/factory";
import type { Column } from "../model";
import { makeValueReader } from "../model/formatting";
import { newId } from "../model/ids";
import { DashboardSchema, WidgetSchema } from "../model/dashboard";
import { ReportSchema } from "../model/report";
import { aggregate, dashboardData, deltaText, statusOf, widgetData, type DashboardInputs } from "./dashboard";

/**
 * §12.2's widget DATA — what both the screen and the printed page draw. One schedule, per the
 * owner's scope ruling; every number here is the one a person will read in two places.
 */

function inputs(): DashboardInputs {
  const sheet = demoSheet();
  const trade = createColumn("Trade", "dropdown", { options: { choices: ["Civils", "Concrete"] } } as never);
  sheet.columns.push(trade);
  sheet.rows.forEach((r, i) => (r.cells[trade.id] = i % 2 ? "Civils" : "Concrete"));
  const tasks = new Map(
    sheet.rows.map((r, i) => [
      r.id,
      { start: `2026-01-${String(1 + i).padStart(2, "0")}`, finish: `2026-02-${String(20 - i).padStart(2, "0")}`, totalFloat: i - 2, freeFloat: 0, critical: i < 3, percentCompleteDuration: 0 },
    ]),
  );
  return {
    sheet,
    read: makeValueReader(sheet.columns, sheet.rows, { tasks }),
    quality: { passed: 10, failed: 2, notApplicable: 5, checks: [] },
    sCurve: () => null,
    viewIds: [],
  };
}
const widget = (w: Record<string, unknown>) => WidgetSchema.parse({ id: newId("widget"), ...w });

test("⛔ a metric summarises the WORK rows — the summary row would count its children twice", () => {
  const inp = inputs();
  const d = widgetData(widget({ kind: "metric", column: "Budget", fn: "sum" }), inp);
  assert.equal(d.kind, "metric");
  // The demo's Budget cells: 12,000 + 3,500 + 28,000 + 18,500 + 1,200 + 4,800 = 68,000 on the work rows.
  assert.equal(d.kind === "metric" ? d.raw : null, 68000);
  assert.equal(d.kind === "metric" ? d.value : "", "68,000.00");
});

test("⛔ a metric's trend arrow compares with the latest SNAPSHOT — and says so when there is none", () => {
  const inp = inputs();
  const w = widget({ kind: "metric", column: "Budget", fn: "sum" });
  const dash = DashboardSchema.parse({ id: newId("dashboard"), name: "Site", widgets: [w] });
  const none = dashboardData(dash, inp).widgets[0].data;
  assert.equal(none.kind === "metric" ? none.trend : "x", null);
  assert.match(none.notes.join(" "), /No trend yet — take a snapshot of this dashboard/);
  // A snapshot where the total was 60,000: today's 68,000 is 8,000 up since it.
  const earlier = dashboardData(dash, inp);
  const frozen = { ...earlier, widgets: earlier.widgets.map((x) => ({ ...x, data: { ...x.data, raw: 60000 } as typeof x.data })) };
  const now = dashboardData(dash, { ...inp, previous: { data: frozen, name: "Site #1, data date 2026-01-31" } }).widgets[0].data;
  assert.deepEqual(now.kind === "metric" ? now.trend : null, { direction: "up", delta: 8000, since: "Site #1, data date 2026-01-31", text: "+8,000.00" });
  assert.ok(!now.notes.some((n) => /No trend/.test(n)), "a trend was drawn AND called missing");
});

test("⛔ conditional colour reads which side is bad from the ORDER of the two thresholds", () => {
  // Higher is worse (cost): bad 100 above good 50.
  assert.equal(statusOf(120, 50, 100), "bad");
  assert.equal(statusOf(40, 50, 100), "good");
  assert.equal(statusOf(70, 50, 100), "neutral");
  // Lower is worse (float): bad 0 below good 5.
  assert.equal(statusOf(-2, 5, 0), "bad");
  assert.equal(statusOf(8, 5, 0), "good");
  assert.equal(statusOf(3, 5, 0), "neutral");
  // No number, no colour.
  assert.equal(statusOf(null, 5, 0), "neutral");
});

test("⛔ a column chart groups by the category and aggregates the value", () => {
  const d = widgetData(widget({ kind: "chart", chart: "column", category: "Trade", value: "Budget", fn: "sum" }), inputs());
  assert.equal(d.kind, "chart");
  if (d.kind !== "chart") return;
  const byLabel = Object.fromEntries(d.labels.map((l, i) => [l, d.series[0].values[i]]));
  // Work rows 1..7; odd indexes are Civils: rows 1,3,5,7 → 12,000 + 28,000 + 1,200 + 0 (the milestone).
  assert.equal(byLabel["Civils"], 41200);
  assert.equal(byLabel["Concrete"], 3500 + 18500 + 4800);
});

test("⚠ a stacked chart splits each bar by the series column", () => {
  const d = widgetData(widget({ kind: "chart", chart: "stacked", category: "Trade", value: "Budget", fn: "count", series: "Critical" }), inputs());
  assert.equal(d.kind, "chart");
  if (d.kind !== "chart") return;
  assert.ok(d.series.length >= 2, "one series per value of the series column");
  const total = d.series.reduce((n, s) => n + s.values.reduce((a, b) => a + b, 0), 0);
  assert.equal(total, 7, "the parts add up to every work row once");
});

test("⚠ a scatter plots rows with a number on BOTH axes, and says how many it left out", () => {
  const d = widgetData(widget({ kind: "chart", chart: "scatter", category: "Total float", value: "Budget" }), inputs());
  assert.equal(d.kind, "chart");
  if (d.kind !== "chart") return;
  assert.ok(d.points.length > 0);
  assert.ok(d.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  assert.ok(d.points.length + (/\d+ rows? left out/.test(d.notes.join(" ")) ? 1 : 0) >= 1);
});

test("⛔ a widget naming a column this schedule lacks SAYS so instead of drawing an empty chart", () => {
  const d = widgetData(widget({ kind: "chart", chart: "bar", category: "Zone", value: "Budget" }), inputs());
  assert.match(d.notes.join(" "), /"Zone" is not a column in this schedule/);
});

test("⚠ a widget can read a saved report's rows instead of the whole schedule", () => {
  const inp = inputs();
  const report = ReportSchema.parse({ id: newId("report"), name: "Concrete only", filter: { conditions: [{ column: "Trade", op: "equals", value: "Concrete" }] } });
  inp.sheet.reports = [report];
  const d = widgetData(widget({ kind: "metric", column: "Budget", fn: "sum", source: { reportId: report.id } }), inp);
  assert.equal(d.kind === "metric" ? d.raw : null, 3500 + 18500 + 4800);
  // A report that has gone is said, not silently replaced by the whole schedule.
  const gone = widgetData(widget({ kind: "metric", column: "Budget", fn: "sum", source: { reportId: "rpt_gone" } }), inp);
  assert.match(gone.notes.join(" "), /no longer on this schedule/);
  assert.equal(gone.kind === "metric" ? gone.raw : 0, null);
});

test("⚠ the S-curve and quality widgets say why they are empty", () => {
  const inp = inputs();
  assert.match(widgetData(widget({ kind: "sCurve" }), inp).notes.join(" "), /Costing is not enabled/);
  const q = widgetData(widget({ kind: "quality" }), inp);
  assert.equal(q.kind === "quality" ? q.summary?.failed : -1, 2);
  assert.match(widgetData(widget({ kind: "quality" }), { ...inp, quality: null }).notes.join(" "), /nothing to check/);
});

test("⚠ a shortcut to a report or view that has gone is marked broken", () => {
  const d = widgetData(
    widget({
      kind: "shortcuts",
      links: [
        { label: "Gone report", target: { kind: "report", id: "rpt_x" } },
        { label: "Site", target: { kind: "url", url: "https://example.com/" } },
      ],
    }),
    inputs(),
  );
  assert.equal(d.kind, "shortcuts");
  if (d.kind !== "shortcuts") return;
  assert.deepEqual(d.links.map((l) => l.broken !== null), [true, false]);
});

test("⚠ a dashboard carries its scope, and a span never exceeds its columns", () => {
  const dash = DashboardSchema.parse({ id: newId("dashboard"), name: "Site", columns: 2, widgets: [{ id: newId("widget"), kind: "text", text: "Hello", span: 4 }] });
  const d = dashboardData(dash, inputs());
  assert.match(d.scope, /^This schedule only \(/);
  assert.equal(d.widgets[0].span, 2);
});

test("⚠ aggregate: count counts values; the numeric functions skip what is not a number", () => {
  assert.equal(aggregate("count", [1, "", null, "x"]), 2);
  assert.equal(aggregate("sum", [1, "2", "x", null]), 3);
  assert.equal(aggregate("average", [2, 4]), 3);
  assert.equal(aggregate("max", []), 0);
});

test("⚠ the trend's change is written the way its value is — symbol, grouping, decimals", () => {
  assert.equal(deltaText(14300, "26,900.00"), "+14,300.00");
  assert.equal(deltaText(-2.5, "£1,204.50"), "−£2.50");
  assert.equal(deltaText(3, "12"), "+3");
  assert.equal(deltaText(1234, "5678"), "+1234", "grouping was added to a value that has none");
  assert.equal(deltaText(0.05, "40.0%"), "+5.0%", "a percent's change was not shown ×100 like its value");
  assert.equal(deltaText(0, "7"), "±0", "no change is not an up or a down");
});

// ── the 0.6.2 mutation sweep: each case below sits ON the value that separates the code from its mutant ─────────

/** `inputs()` with one more number column, its values given in order over the seven WORK rows (Excavate … the milestone). */
function withValues(name: string, system: string | null, values: unknown[]): DashboardInputs {
  const inp = inputs();
  const col = { ...createColumn(name, "number"), ...(system ? { system } : {}) } as Column;
  inp.sheet.columns.push(col);
  const byRow = new Map<string, unknown>(inp.sheet.rows.filter((r) => r.parentId != null).map((r, i) => [String(r.id), values[i]]));
  const base = inp.read;
  return { ...inp, read: Object.assign((rowId: string, colId: string) => (colId === col.id ? byRow.get(rowId) : base(rowId, colId)), base) };
}
const rawOf = (w: Record<string, unknown>, inp: DashboardInputs) => {
  const d = widgetData(widget(w), inp);
  return d.kind === "metric" ? d.raw : "not a metric";
};

test("⛔ a metric's COUNT counts what is there — a blank, a null and an absent cell are not values", () => {
  const inp = withValues("Tally", null, [5, null, "", undefined, "x", 0, 2]);
  assert.equal(rawOf({ kind: "metric", column: "Tally", fn: "count" }, inp), 4, "a null or an empty string was counted");
});

test("⛔ a metric's lowest, highest and WORST — worst is the lowest float and the highest variance", () => {
  const vals = [3, -2, 7, 1, 0, 4, 2];
  assert.equal(rawOf({ kind: "metric", column: "N", fn: "min" }, withValues("N", null, vals)), -2);
  assert.equal(rawOf({ kind: "metric", column: "N", fn: "max" }, withValues("N", null, vals)), 7);
  assert.equal(rawOf({ kind: "metric", column: "TF", fn: "worst" }, withValues("TF", "totalFloat", vals)), -2);
  assert.equal(rawOf({ kind: "metric", column: "FF", fn: "worst" }, withValues("FF", "freeFloat", vals)), -2);
  assert.equal(rawOf({ kind: "metric", column: "SV", fn: "worst" }, withValues("SV", "startVariance", vals)), 7);
  assert.equal(rawOf({ kind: "metric", column: "FV", fn: "worst" }, withValues("FV", "finishVariance", vals)), 7);
  // ⚠ Worst means nothing on a column that is neither: no number, so no colour.
  assert.equal(rawOf({ kind: "metric", column: "N", fn: "worst" }, withValues("N", null, vals)), null);
});

test("⛔ conditional colour ON each threshold: at bad is bad, at good is good, and equal thresholds read lower-is-worse", () => {
  // Higher is worse (bad 100 above good 50): exactly 100 is bad, exactly 50 good.
  assert.equal(statusOf(100, 50, 100), "bad");
  assert.equal(statusOf(50, 50, 100), "good");
  // Lower is worse (bad 0 below good 5): exactly 0 is bad, exactly 5 good.
  assert.equal(statusOf(0, 5, 0), "bad");
  assert.equal(statusOf(5, 5, 0), "good");
  // One threshold alone: at or above it.
  assert.equal(statusOf(5, 5, null), "good");
  assert.equal(statusOf(4, 5, null), "neutral");
  // ⚠ …and a lone threshold has no order to read, whatever its sign: a negative one is not "higher is worse" by comparison with a null.
  assert.equal(statusOf(0, -5, null), "good");
  assert.equal(statusOf(0, null, -5), "bad");
  // ⚠ good === bad is not "higher is worse" (bad > good is false), so it is the lower-is-worse reading: at or below is bad.
  assert.equal(statusOf(40, 50, 50), "bad");
  assert.equal(statusOf(60, 50, 50), "good");
});

test("⚠ a report widget shows ITS report; a shortcut to a report or view still there is not broken", () => {
  const inp = inputs();
  const report = ReportSchema.parse({ id: "rpt_live", name: "Live" });
  inp.sheet.reports = [report];
  const r = widgetData(widget({ kind: "report", reportId: "rpt_live" }), inp);
  assert.equal(r.kind === "report" && r.result?.ok ? r.result.name : null, "Live", "the report widget did not find its report");
  assert.deepEqual(r.notes, []);
  const s = widgetData(
    widget({
      kind: "shortcuts",
      links: [
        { label: "Live report", target: { kind: "report", id: "rpt_live" } },
        { label: "Gone report", target: { kind: "report", id: "rpt_gone" } },
        { label: "Live view", target: { kind: "view", id: "viw_live" } },
        { label: "Gone view", target: { kind: "view", id: "viw_gone" } },
      ],
    }),
    { ...inp, viewIds: ["viw_live"] },
  );
  assert.deepEqual(s.kind === "shortcuts" ? s.links.map((l) => l.broken !== null) : null, [false, true, false, true]);
});

test("⛔ a COUNT chart needs no value column — it counts rows, and says nothing about the value", () => {
  const d = widgetData(widget({ kind: "chart", chart: "column", category: "Trade", value: "No such column", fn: "count" }), inputs());
  assert.deepEqual(d.kind === "chart" ? [d.labels, d.series.map((s) => s.values)] : null, [["Civils", "Concrete"], [[4, 3]]]);
  assert.deepEqual(d.notes, [], "a count chart complained about a value column it does not read");
  // A SUM chart does read it, and says when it is missing.
  const sum = widgetData(widget({ kind: "chart", chart: "column", category: "Trade", value: "No such column", fn: "sum" }), inputs());
  assert.deepEqual(sum.notes, ['"No such column" is not a column in this schedule.']);
  // ⚠ The control: a chart with every column present says nothing at all.
  assert.deepEqual(widgetData(widget({ kind: "chart", chart: "column", category: "Trade", value: "Budget", fn: "sum" }), inputs()).notes, []);
});

test("⚠ a scatter says how many rows it left out — none is not said, one is singular", () => {
  const scatter = (inp: DashboardInputs, value = "Budget") => widgetData(widget({ kind: "chart", chart: "scatter", category: "Total float", value }), inp).notes;
  // The milestone has no budget: exactly one row left out.
  assert.deepEqual(scatter(inputs()), ["1 row left out: a scatter needs a number on both axes."]);
  assert.deepEqual(scatter(withValues("Y", null, [1, 2, 3, 4, 5, 6, 7]), "Y"), [], "a scatter that left nothing out said it did");
  assert.deepEqual(scatter(withValues("Y", null, [1, undefined, 3, 4, 5, 6, 7]), "Y"), ["1 row left out: a scatter needs a number on both axes."]);
  assert.deepEqual(scatter(withValues("Y", null, [1, undefined, "x", 4, 5, 6, 7]), "Y"), ["2 rows left out: a scatter needs a number on both axes."]);
});

test("⛔ a stacked chart puts each row in ITS OWN series — and only a stacked chart splits at all", () => {
  const d = widgetData(widget({ kind: "chart", chart: "stacked", category: "Trade", value: "Budget", fn: "count", series: "Critical" }), inputs());
  // Critical (✓): Excavate (Civils) and Blinding (Concrete). The rest are blank: three Civils, two Concrete.
  assert.deepEqual(d.kind === "chart" ? d.series : null, [
    { name: "✓", values: [1, 1] },
    { name: "(blank)", values: [3, 2] },
  ]);
  assert.deepEqual(d.notes, []);
  // A series left over from when the chart WAS stacked is ignored by a column chart: one series, the value.
  const col = widgetData(widget({ kind: "chart", chart: "column", category: "Trade", value: "Budget", fn: "count", series: "Critical" }), inputs());
  assert.deepEqual(col.kind === "chart" ? col.series : null, [{ name: "Budget", values: [4, 3] }]);
  assert.deepEqual(col.notes, []);
  // A stacked chart whose series column has gone SAYS so.
  const gone = widgetData(widget({ kind: "chart", chart: "stacked", category: "Trade", value: "Budget", fn: "count", series: "Zone" }), inputs());
  assert.deepEqual(gone.notes, ['"Zone" is not a column in this schedule.']);
});

test("⚠ every bar zero is SAID for a sum — not for a count, not when some bar has a value, not when there are no rows", () => {
  const notes = (fn: string, inp: DashboardInputs, value = "Z") => widgetData(widget({ kind: "chart", chart: "column", category: "Trade", value, fn }), inp).notes;
  const zeros = withValues("Z", null, [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(notes("sum", zeros), ['"Z" holds no numbers to sum — every bar is zero.']);
  assert.deepEqual(notes("count", zeros), []);
  assert.deepEqual(notes("sum", withValues("Z", null, [0, 0, 5, 0, 0, 0, 0])), [], "one non-zero bar is not every bar zero");
  assert.deepEqual(notes("sum", withValues("Z", null, [1, 2, 3, 4, 5, 6, 7])), []);
  // No rows at all: a report that matches nothing — nothing to be zero.
  const inp = withValues("Z", null, [0, 0, 0, 0, 0, 0, 0]);
  inp.sheet.reports = [ReportSchema.parse({ id: "rpt_none", name: "None", filter: { conditions: [{ column: "Trade", op: "equals", value: "Roofing" }] } })];
  assert.deepEqual(widgetData(widget({ kind: "chart", chart: "column", category: "Trade", value: "Z", fn: "sum", source: { reportId: "rpt_none" } }), inp).notes, []);
});

test("⚠ aggregate's lowest and highest", () => {
  assert.equal(aggregate("min", [3, -2, 7]), -2);
  assert.equal(aggregate("max", [3, -2, 7]), 7);
});

test("⛔ a trend of exactly zero is FLAT, and a fall is down", () => {
  const inp = inputs();
  const w = widget({ kind: "metric", column: "Budget", fn: "sum" });
  const dash = DashboardSchema.parse({ id: newId("dashboard"), name: "Site", widgets: [w] });
  const at = (raw: number) => {
    const earlier = dashboardData(dash, inp);
    const frozen = { ...earlier, widgets: earlier.widgets.map((x) => ({ ...x, data: { ...x.data, raw } as typeof x.data })) };
    const d = dashboardData(dash, { ...inp, previous: { data: frozen, name: "Site #1" } }).widgets[0].data;
    return d.kind === "metric" ? d.trend?.direction : null;
  };
  assert.equal(at(68000), "flat");
  assert.equal(at(70000), "down");
  assert.equal(at(60000), "up");
});

test("⛔ a CLEARED cell is not zero — a scatter leaves it out, and an average or a lowest ignores it", () => {
  // ⚠ The grid stores an emptied number cell as null (`coerce`'s parseNumber("") is null), and Number(null) is 0.
  //   A cell never typed in is undefined, which was already left out, so the same blank read two ways.
  assert.equal(aggregate("average", [2, null]), 2, "a cleared cell was averaged in as 0");
  assert.equal(aggregate("min", [5, null, ""]), 5, "a cleared cell was the lowest, at 0");
  assert.equal(aggregate("sum", [5, null, "", undefined]), 5);
  const scatter = widgetData(widget({ kind: "chart", chart: "scatter", category: "Total float", value: "Y" }), withValues("Y", null, [1, null, "", 4, 5, 6, 7]));
  assert.deepEqual(scatter.notes, ["2 rows left out: a scatter needs a number on both axes."]);
  assert.ok(scatter.kind === "chart" && scatter.points.every((p) => p.y !== 0), "a cleared cell was plotted at 0");
  // The X axis reads the same way: a cleared X beside the milestone's absent Budget is two rows left out, not one.
  const byX = widgetData(widget({ kind: "chart", chart: "scatter", category: "X", value: "Budget" }), withValues("X", null, [1, 2, null, 4, 5, 6, 7]));
  assert.deepEqual(byX.notes, ["2 rows left out: a scatter needs a number on both axes."], "a cleared X was plotted at 0");
  // ⚠ The control: a real 0 is a number, and is plotted.
  const zero = widgetData(widget({ kind: "chart", chart: "scatter", category: "Total float", value: "Y" }), withValues("Y", null, [0, 2, 3, 4, 5, 6, 7]));
  assert.deepEqual(zero.kind === "chart" ? [zero.points.length, zero.points[0].y, zero.notes] : null, [7, 0, []]);
});

test("costSummary honours sheet.cost.baseCurrency when cost column options omit currency", () => {
  const inp = inputs();
  inp.sheet.costingEnabled = true;
  inp.sheet.cost = { eacFormula: "cpi", baseCurrency: "EUR", exchangeRates: [] };
  const costCol = inp.sheet.columns.find((c) => c.system === "cost");
  if (costCol) costCol.options = {};
  const d = widgetData(widget({ kind: "costSummary" }), {
    ...inp,
    scheduledCost: { total: 4200, indeterminate: 0 },
  });
  assert.equal(d.kind, "costSummary");
  if (d.kind === "costSummary" && d.figures) {
    const sched = d.figures.find((f) => f.key === "scheduled");
    assert.ok(sched);
    assert.match(sched.value, /€/);
  }
});

test("metric and report widgets aggregate across all sheets when bound to an allProjectSheets report", () => {
  const inp = inputs();
  const sib = {
    ...demoSheet(),
    id: "sht_sib" as typeof inp.sheet.id,
    name: "Phase B",
  };
  const sibBudget = sib.columns.find((c) => c.name === "Budget");
  if (sibBudget) {
    for (const r of sib.rows) {
      if (r.parentId) r.cells[sibBudget.id] = 1000;
    }
  }
  const rep = ReportSchema.parse({
    id: newId("report"),
    name: "All Budgets",
    sources: [{ kind: "allProjectSheets" }],
    columns: ["Task Name", "Budget"],
  });
  inp.sheet.reports = [rep];

  const m = widgetData(widget({ kind: "metric", column: "Budget", fn: "sum", source: { reportId: rep.id } }), {
    ...inp,
    sheets: [inp.sheet, sib],
  });
  assert.equal(m.kind, "metric");
  if (m.kind === "metric") {
    // 68,000 on demo sheet + 7,000 across the 7 child tasks on Phase B
    assert.equal(m.raw, 75000);
  }

  const r = widgetData(widget({ kind: "report", reportId: rep.id }), {
    ...inp,
    sheets: [inp.sheet, sib],
  });
  assert.equal(r.kind, "report");
  if (r.kind === "report") {
    assert.equal(r.result?.ok, true);
    assert.ok((r.result?.lines.filter((l) => l.kind === "row").length ?? 0) >= 12);
  }
});

test("globalFilter narrows metric and chart widgets by text, owner, date range, and criticality", () => {
  const inp = inputs();
  const baseCount = widgetData(widget({ kind: "metric", column: "Task Name", fn: "count" }), inp);
  assert.equal(baseCount.kind, "metric");
  const totalWorkRows = baseCount.kind === "metric" ? Number(baseCount.raw ?? 0) : 0;
  assert.ok(totalWorkRows > 2);

  // Critical only
  const critCount = widgetData(widget({ kind: "metric", column: "Task Name", fn: "count" }), {
    ...inp,
    globalFilter: { criticalOnly: true },
  });
  assert.equal(critCount.kind, "metric");
  if (critCount.kind === "metric") {
    assert.ok(Number(critCount.raw ?? 0) > 0 && Number(critCount.raw ?? 0) <= totalWorkRows);
  }

  // Text search on first work row's exact task name
  const firstCol = inp.sheet.columns[0]!;
  const firstWork = inp.sheet.rows.find((r) => r.parentId && typeof r.cells[firstCol.id] === "string");
  assert.ok(firstWork);
  const query = String(firstWork.cells[firstCol.id]).slice(0, 5);
  const textCount = widgetData(widget({ kind: "metric", column: "Task Name", fn: "count" }), {
    ...inp,
    globalFilter: { text: query },
  });
  assert.equal(textCount.kind, "metric");
  if (textCount.kind === "metric") {
    assert.ok(Number(textCount.raw ?? 0) >= 1 && Number(textCount.raw ?? 0) < totalWorkRows);
  }

  // Out-of-window date filter returns 0
  const emptyWindow = widgetData(widget({ kind: "metric", column: "Task Name", fn: "count" }), {
    ...inp,
    globalFilter: { startFrom: "2099-01-01", finishTo: "2099-12-31" },
  });
  assert.equal(emptyWindow.kind, "metric");
  if (emptyWindow.kind === "metric") {
    assert.equal(emptyWindow.raw, 0);
  }
});

test("designApprovals and submittalReadiness summarize multi-sheet studio boards and linked submittals", () => {
  const inp = inputs();
  const emptyApprovals = widgetData(widget({ kind: "designApprovals" }), inp);
  assert.equal(emptyApprovals.kind, "designApprovals");
  if (emptyApprovals.kind === "designApprovals") {
    assert.equal(emptyApprovals.total, 0);
    assert.equal(emptyApprovals.approvalRate, null);
  }

  const baseDemo = demoSheet();
  const r1 = String(baseDemo.rows[1]!.id);
  const r2 = String(baseDemo.rows[2]!.id);
  const r3 = String(baseDemo.rows[3]!.id);
  const r4 = String(baseDemo.rows[4]!.id);
  let statusCol = baseDemo.columns.find((c) => /^status$/i.test(c.name.trim()));
  if (!statusCol) {
    statusCol = createColumn("Status", "dropdown", { options: { choices: ["Approved", "In Review", "Revise", "To Do"] } } as never);
    baseDemo.columns.push(statusCol);
  }
  baseDemo.rows[1]!.cells[statusCol.id] = "Approved";
  baseDemo.rows[2]!.cells[statusCol.id] = "In Review";
  baseDemo.rows[3]!.cells[statusCol.id] = "Revise";
  baseDemo.rows[4]!.cells[statusCol.id] = "To Do";

  const boardSheet = {
    ...baseDemo,
    id: newId("sheet"),
    moodboard: {
      background: "dots" as const,
      snapToGrid: true,
      frames: [],
      swatches: [],
      connectors: [],
      strokes: [],
      shapes: [],
      cards: {
        [r1]: { x: 20, y: 20, w: 200, h: 180, z: 1, frame: "card" as const, approval: "approved" as const },
        [r2]: { x: 240, y: 20, w: 200, h: 180, z: 2, frame: "card" as const },
        [r3]: { x: 460, y: 20, w: 200, h: 180, z: 3, frame: "card" as const, approval: "revise" as const },
        [r4]: { x: 20, y: 220, w: 200, h: 180, z: 4, frame: "card" as const, approval: "hold" as const },
        r_extra: { x: 240, y: 220, w: 200, h: 180, z: 5, frame: "card" as const, approval: "approved" as const },
      },
    },
    documentLinks: {
      [r1]: [{ id: "doc_1", url: "https://draft.amalgative.com/s/1", title: "A-101 Plan.amdr", issuedDate: null, revision: "01" }],
      [r2]: [{ id: "doc_2", url: "https://redline.amalgative.com/s/2", title: "A-201 Elev.amdpub", issuedDate: null, revision: "01" }],
      [r3]: [{ id: "doc_3", url: "https://redline.amalgative.com/s/3", title: "A-301 Spec.amdpub", issuedDate: null, revision: "01" }],
      r_unlinked_draft: [{ id: "doc_4", url: "https://example.com/Detail.pdf", title: "Detail Sheet.pdf", issuedDate: null, revision: "01" }],
    },
  };

  const dash = dashboardData(
    DashboardSchema.parse({
      id: newId("dashboard"),
      name: "Studio Exec",
      columns: 3,
      widgets: [
        { id: newId("widget"), kind: "designApprovals", title: "Design Approvals", span: 1 },
        { id: newId("widget"), kind: "submittalReadiness", title: "Submittal Readiness", span: 2 },
      ],
    }),
    { ...inp, sheets: [inp.sheet, boardSheet] },
  );

  assert.match(dash.scope, /All project sheets/);
  const approvals = dash.widgets[0]?.data;
  assert.equal(approvals?.kind, "designApprovals");
  if (approvals?.kind === "designApprovals") {
    assert.equal(approvals.total, 5);
    assert.equal(approvals.approved, 2);
    assert.equal(approvals.revise, 1);
    assert.equal(approvals.hold, 1);
    assert.equal(approvals.pending, 1);
    assert.equal(approvals.approvalRate, 0.4);
    assert.equal(approvals.boardCount, 1);
  }

  const submittals = dash.widgets[1]?.data;
  assert.equal(submittals?.kind, "submittalReadiness");
  if (submittals?.kind === "submittalReadiness") {
    assert.equal(submittals.total, 4);
    assert.equal(submittals.ready, 1);
    assert.equal(submittals.inReview, 1);
    assert.equal(submittals.needsAction, 1);
    assert.equal(submittals.draft, 1);
    assert.equal(submittals.readyRate, 0.25);
  }
});
