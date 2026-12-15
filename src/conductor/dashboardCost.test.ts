/**
 * §8.1's "§12's cost widgets" — the dashboard's COST SUMMARY and CPI / SPI tiles.
 *
 * ⛔ What these pin is that the tiles READ the figures the rest of the product already reports
 * — `cost.earnedValue`'s rollup, the S-curve's earned point, the grid's Total cost — and that
 * costing OFF is SAID, with how to turn it on, rather than drawn as a column of zeros.
 *
 * ⚠ The fixture is the worked example costed the way a person would cost it: costing switched on,
 * a fixed cost typed on Excavate, a baseline taken, the data date set, a % Physical and an actual
 * cost typed. By hand: Excavate runs Mon 5 – Fri 9 January and is baselined at 1,500; at data date
 * Wed 7 January three of its five baseline days are due, so PV = 1,500 × 3/5 = 900. 30% physical
 * earns EV = 450; 300 spent. CPI = 450 / 300 = 1.50 (green), SPI = 450 / 900 = 0.50 (red) — one
 * of each, so a tile that coloured both alike is caught. EAC = BAC ÷ CPI = 1,000; VAC = +500.
 * Blinding is priced at 500 AFTER the baseline, so the plan's total (2,000) and the budget at
 * completion (1,500) are different numbers — a tile that printed one in the other's place is caught.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { costAndChangesStarterDraft } from "../model/dashboard";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet, createRow, createScheduleSheet } from "../model/factory";
import type { CostFigure, DashboardData, WidgetData } from "../engine/dashboard";
import { COSTING_OFF_NOTE, widgetData } from "../engine/dashboard";
import type { Widget } from "../model/dashboard";
import { dashboardInputsFor } from "./dashboardInputs";
import { scheduleSheet } from "../engine/bridge";
import { EAC_FORMULA_LABELS } from "../engine/earnedValue";
import { compareDashboards, earnedHistory } from "../engine/snapshot";
import { dashboardPages } from "../output/dashboardPage";
import type { RowId, ColumnId } from "../model/ids";
import type { Snapshot } from "../model/snapshot";

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r as { error?: unknown }).error)}`);
  return r.result as T;
};

const s = () => useSheetStore.getState();
const colOf = (system: string) => s().sheet.columns.find((c) => c.system === system)!.id as ColumnId;
const rowNamed = (name: string) => {
  const nameCol = s().sheet.columns[0].id;
  return s().sheet.rows.find((r) => r.cells[nameCol] === name)!.id as RowId;
};

/** The worked example, costed as a person would. `costing: false` leaves the switch off. */
function costedWorkedExample({ costing = true, physical = true } = {}) {
  s().setSheet(demoSheet());
  if (costing) s().setCostingEnabled(true);
  s().setCell(rowNamed("Excavate"), colOf("fixedCost"), 1500);
  s().takeBaseline("Rev A", "2026-01-02T09:00:00.000Z", "test");
  // Schedule ▸ Set the data date… writes exactly this when its proposal is accepted.
  s().setSheet({ ...s().sheet, schedule: { ...s().sheet.schedule, dataDate: "2026-01-07" } });
  if (physical) s().setCell(rowNamed("Excavate"), colOf("percentCompletePhysical"), 0.3);
  s().setCell(rowNamed("Excavate"), colOf("actualCost"), 300);
  // Priced AFTER the baseline: in the plan's total, not in the budget at completion.
  s().setCell(rowNamed("Blinding"), colOf("fixedCost"), 500);
}

async function dashboard(): Promise<DashboardData> {
  const saved = ok<{ saved: string }>(
    await conductor.dispatch("dashboard.save", {
      name: "Commercial",
      widgets: [
        { id: "wdg_cost", kind: "costSummary" },
        { id: "wdg_ev", kind: "earnedValue" },
        { id: "wdg_curve", kind: "sCurve", unit: "week" },
      ],
    }),
  );
  return ok<DashboardData>(await conductor.dispatch("dashboard.data", { dashboardId: saved.saved }));
}

const widget = <K extends WidgetData["kind"]>(d: DashboardData, kind: K) =>
  d.widgets.find((w) => w.data.kind === kind)!.data as Extract<WidgetData, { kind: K }>;
const figure = (d: Extract<WidgetData, { kind: "costSummary" }>, key: string) => d.figures!.find((f) => f.key === key)!;

test("⛔ the cost summary shows the worked example's hand-checked figures", async () => {
  costedWorkedExample();
  const c = widget(await dashboard(), "costSummary");
  assert.equal(c.off, null, "costing is on, yet the tile says it is off");
  assert.equal(c.dataDate, "2026-01-07");
  assert.equal(figure(c, "bac").value, "1,500.00", "budget at completion is the BASELINE cost");
  assert.equal(figure(c, "scheduled").value, "2,000.00", "the plan's total includes the row priced after the baseline");
  assert.equal(figure(c, "pv").value, "900.00", "planned is the baseline cost due by the data date");
  assert.equal(figure(c, "ev").value, "450.00", "earned is BAC × % Physical");
  assert.equal(figure(c, "ac").value, "300.00");
});

test("⛔ the tiles READ cost.earnedValue's rollup and the S-curve's point — one reader, not two", async () => {
  costedWorkedExample();
  const d = await dashboard();
  const c = widget(d, "costSummary");
  const report = ok<{ project: { bac: number; pv: number; ev: number; ac: number; cpi: number; spi: number; eac: number } }>(
    await conductor.dispatch("cost.earnedValue", {}),
  );
  assert.equal(figure(c, "bac").raw, report.project.bac);
  assert.equal(figure(c, "pv").raw, report.project.pv);
  assert.equal(figure(c, "ev").raw, report.project.ev);
  assert.equal(figure(c, "ac").raw, report.project.ac);
  const curve = widget(d, "sCurve");
  assert.equal(curve.data?.earned?.value, figure(c, "ev").raw, "the S-curve's earned point and the tile disagree");
  assert.equal(curve.data?.actual?.value, figure(c, "ac").raw, "the S-curve's actual point and the tile disagree");
  const p = widget(d, "earnedValue");
  assert.equal(p.cpi?.raw, report.project.cpi);
  assert.equal(p.spi?.raw, report.project.spi);
  assert.equal(p.eac?.raw, report.project.eac);
});

test("⛔ CPI and SPI: 1.50 is green, 0.50 is red, and the EAC names its formula", async () => {
  costedWorkedExample();
  const p = widget(await dashboard(), "earnedValue");
  assert.equal(p.cpi?.value, "1.50");
  assert.equal(p.cpi?.status, "good", "a CPI over 1 — under cost — is not green");
  assert.equal(p.spi?.value, "0.50");
  assert.equal(p.spi?.status, "bad", "an SPI under 1 — behind — is not red");
  assert.equal(p.eac?.value, "1,000.00", "EAC = BAC ÷ CPI = 1,500 ÷ 1.5");
  assert.equal(p.vac?.value, "500.00");
  assert.equal(p.formula, "cpi");
  assert.equal(p.formulaLabel, EAC_FORMULA_LABELS.cpi);
});

test("⛔ the EAC follows the PROGRAMME's formula — the one the row panel sets — not a widget's own", async () => {
  costedWorkedExample();
  s().setEacFormula("remainingAtBudget");
  const p = widget(await dashboard(), "earnedValue");
  // AC + (BAC − EV) = 300 + (1,500 − 450).
  assert.equal(p.eac?.value, "1,350.00");
  assert.equal(p.formula, "remainingAtBudget");
  assert.equal(p.formulaLabel, EAC_FORMULA_LABELS.remainingAtBudget);
});

test("⛔ cost.earnedValue with NO formula uses the programme's, so it quotes what the widget quotes", async () => {
  // Fixed 2026-10-02: it defaulted to a bare "cpi", and disagreed with the widget and the row panel
  // as soon as the programme's formula changed.
  costedWorkedExample();
  s().setEacFormula("remainingAtBudget");
  const r = (await conductor.dispatch("cost.earnedValue", {})) as { ok: boolean; result?: { formula: string } };
  assert.ok(r.ok);
  assert.equal(r.result?.formula, "remainingAtBudget");
  assert.equal(widget(await dashboard(), "earnedValue").formula, r.result?.formula, "the widget and the action agree");
  // CONTROL: an explicit formula still wins.
  const explicit = (await conductor.dispatch("cost.earnedValue", { formula: "cpi" })) as { result?: { formula: string } };
  assert.equal(explicit.result?.formula, "cpi");
});

test("⛔ costing OFF: every cost widget says so and how to turn it on — never a zero", async () => {
  costedWorkedExample({ costing: false });
  const d = await dashboard();
  const c = widget(d, "costSummary");
  const p = widget(d, "earnedValue");
  assert.equal(c.off, COSTING_OFF_NOTE);
  assert.match(c.off!, /Resources panel/);
  assert.match(c.off!, /Costing on this project/);
  assert.equal(c.figures, null, "costing is off, yet the tile has figures");
  assert.equal(p.off, COSTING_OFF_NOTE);
  assert.equal(p.cpi, null);
  assert.equal(p.eac, null);
  assert.ok(widget(d, "sCurve").notes.includes(COSTING_OFF_NOTE), "the S-curve does not say how to turn costing on");
  // CONTROL: the same programme, costing switched on, has figures.
  s().setCostingEnabled(true);
  const on = widget(await dashboard(), "costSummary");
  assert.equal(on.off, null);
  assert.ok(on.figures && on.figures.length === 5);
});

test("⚠ nothing earned yet is a DASH with a reason, not 0.00", async () => {
  costedWorkedExample({ physical: false });
  const d = await dashboard();
  const c = widget(d, "costSummary");
  assert.equal(figure(c, "ev").value, "", "an unmeasured EV printed a number");
  assert.equal(figure(c, "ev").raw, null);
  assert.match(c.notes.join(" "), /No row has a % Physical yet/);
  // CONTROL: the figures that DO exist still show.
  assert.equal(figure(c, "ac").value, "300.00");
  assert.match(widget(d, "earnedValue").notes.join(" "), /Nothing is earned yet/);
});

test("⚠ costing on but nothing priced: the plan's total is a dash with a reason, not 0.00", async () => {
  s().setSheet(demoSheet());
  s().setCostingEnabled(true);
  const c = widget(await dashboard(), "costSummary");
  assert.equal(c.off, null);
  assert.equal(figure(c, "scheduled").value, "", "an unpriced programme printed a total");
  assert.match(c.notes.join(" "), /No row is priced yet/);
  // CONTROL: one priced row and the total is that row's.
  s().setCell(rowNamed("Pour slab"), colOf("fixedCost"), 750);
  assert.equal(figure(widget(await dashboard(), "costSummary"), "scheduled").value, "750.00");
});

test("⚠ no data date: says where to set one", async () => {
  costedWorkedExample();
  s().setSheet({ ...s().sheet, schedule: { ...s().sheet.schedule, dataDate: null } });
  const c = widget(await dashboard(), "costSummary");
  assert.match(c.notes.join(" "), /No data date is set/);
  assert.equal(figure(c, "pv").value, "");
  // The plan's total does not need a data date.
  assert.equal(figure(c, "scheduled").value, "2,000.00");
});

test("⛔ printed: the page carries the figures, the formula, and — costing off — the sentence", async () => {
  costedWorkedExample();
  const texts = (d: DashboardData) => dashboardPages({ data: d, family: "F" }).flatMap((p) => p.ops.flatMap((o) => (o.op === "text" ? [o.text] : [])));
  const on = texts(await dashboard());
  for (const v of ["1,500.00", "2,000.00", "900.00", "450.00", "300.00", "1.50", "0.50"]) assert.ok(on.includes(v), `the printed page lacks ${v}`);
  assert.ok(on.some((t) => t.startsWith("EAC formula: ")), "the printed EAC does not name its formula");
  // On paper as on screen: the SPI under 1 is red, the CPI over 1 green.
  const ops = dashboardPages({ data: await dashboard(), family: "F" }).flatMap((p) => p.ops);
  const fill = (t: string) => ops.flatMap((o) => (o.op === "text" && o.text === t && o.size === 30 ? [o.fill] : []))[0];
  assert.equal(fill("0.50"), "#c53030", "the printed SPI under 1 is not red");
  assert.equal(fill("1.50"), "#2f855a", "the printed CPI over 1 is not green");
  s().setCostingEnabled(false);
  const offData = await dashboard();
  const off = texts(offData);
  assert.ok(!off.some((t) => /^0(\.00)?$/.test(t)), "a costing-off page printed a zero");
  // ⚠ EACH cost widget on its own — the S-curve's note says it too, and a page-wide search would
  //   be satisfied by that alone with both tiles printing nothing.
  for (const kind of ["costSummary", "earnedValue"] as const) {
    const alone = texts({ ...offData, widgets: offData.widgets.filter((w) => w.data.kind === kind) }).join(" ");
    assert.match(alone, /Costing is not enabled/, `the printed ${kind} widget does not say costing is off`);
    assert.match(alone, /Resources panel/, `the printed ${kind} widget does not say how to turn costing on`);
  }
});

test("⚠ a frozen cost summary is S-curve history, and compare names the CPI change", () => {
  const cost = (ev: number, ac: number, date: string): WidgetData => ({
    kind: "costSummary",
    off: null,
    dataDate: date,
    figures: [
      { key: "ev", label: "Earned value", value: String(ev), raw: ev },
      { key: "ac", label: "Actual cost", value: String(ac), raw: ac },
    ],
    notes: [],
  });
  const dash = (data: WidgetData): DashboardData => ({ name: "D", columns: 1, scope: "", widgets: [{ id: "w", title: "Cost", span: 1, data }] });
  const snap = (data: WidgetData, takenAt: string) => ({ kind: "dashboard", takenAt, content: { data: dash(data) } }) as unknown as Snapshot;
  const h = earnedHistory([snap(cost(100, 120, "2026-01-07"), "2026-01-08T00:00:00Z"), snap(cost(300, 280, "2026-02-04"), "2026-02-05T00:00:00Z")]);
  assert.deepEqual(h.earned, [{ date: "2026-01-07", value: 100 }, { date: "2026-02-04", value: 300 }]);
  assert.deepEqual(h.actual, [{ date: "2026-01-07", value: 120 }, { date: "2026-02-04", value: 280 }]);

  const ev = (cpi: string): WidgetData => ({
    kind: "earnedValue", off: null, dataDate: "2026-01-07",
    cpi: { value: cpi, raw: Number(cpi), status: "neutral" }, spi: { value: "1.00", raw: 1, status: "good" },
    eac: null, vac: null, formula: "cpi", formulaLabel: "", notes: [],
  });
  const cmp = compareDashboards(dash(ev("0.90")), dash(ev("0.75")));
  assert.deepEqual(cmp.widgets[0]?.changes, ["CPI 0.90 → 0.75"]);
  const off = compareDashboards(dash(cost(1, 1, "2026-01-07")), dash({ kind: "costSummary", off: COSTING_OFF_NOTE, dataDate: null, figures: null, notes: [] }));
  assert.match(off.widgets[0]?.changes[0] ?? "", /^had a result, now none \(Costing is not enabled/);
});

/**
 * ⚠⚠ compare names EACH cost-summary figure that MOVED — and only those (sweep 2026-10-02).
 * Three figures, one of each kind, so a single comparison separates every way the rule can
 * go wrong: one that moved (Earned value), one that did not (Actual cost), and one the
 * earlier snapshot never had (Budget at completion — a figure added between the two). A
 * compare that listed every figure, or only the unchanged one, or invented a "before" for
 * the new one, prints a different list.
 */
test("⚠ compare lists the cost figures that changed — not the unchanged, not the newly added", () => {
  const fig = (key: CostFigure["key"], label: string, raw: number): CostFigure => ({ key, label, value: String(raw), raw });
  const cost = (figures: ReturnType<typeof fig>[]): WidgetData => ({ kind: "costSummary", off: null, dataDate: "2026-01-07", figures, notes: [] });
  const dash = (data: WidgetData): DashboardData => ({ name: "D", columns: 1, scope: "", widgets: [{ id: "w", title: "Cost", span: 1, data }] });
  const before = cost([fig("ev", "Earned value", 100), fig("ac", "Actual cost", 120)]);
  const after = cost([fig("ev", "Earned value", 300), fig("ac", "Actual cost", 120), fig("bac", "Budget at completion", 900)]);
  assert.deepEqual(compareDashboards(dash(before), dash(after)).widgets[0]?.changes, ["Earned value 100 → 300"]);
  // The control: nothing moved, nothing is said.
  assert.deepEqual(compareDashboards(dash(before), dash(before)).widgets, []);
});

// ── the tiles' notes, each on its own fixture (sweep 2026-10-02) ─────────────

const notesOf = async (kind: "costSummary" | "earnedValue") => widget(await dashboard(), kind).notes;
const actualCostOff = () => s().setCell(rowNamed("Excavate"), colOf("actualCost"), null);

/**
 * ⚠⚠ Each note is said WHEN ITS CAUSE HOLDS, and only then. The worked example has every figure,
 * so it must carry none of the "cannot be worked out" notes — a note printed regardless of its
 * condition reads exactly like one printed because of it, unless the clean case is pinned too.
 */
test("⚠ the worked example — every figure present — carries no 'cannot' note on either tile", async () => {
  costedWorkedExample();
  const all = [...(await notesOf("costSummary")), ...(await notesOf("earnedValue"))].join(" | ");
  assert.doesNotMatch(all, /cannot be (shown|worked out)|could not be fully worked out/, all);
});

test("⚠ no actual cost: each tile says so in its own words — and CPI's reason is the missing cost", async () => {
  costedWorkedExample();
  actualCostOff();
  assert.ok((await notesOf("costSummary")).includes("No actual cost has been entered, so actual cost cannot be shown."));
  const ev = await notesOf("earnedValue");
  assert.ok(ev.includes("No actual cost has been entered, so CPI cannot be worked out."), ev.join(" | "));
  assert.ok(!ev.some((n) => /SPI cannot/.test(n)), "SPI needs no actual cost, so it has nothing to say");
});

test("⚠ nothing earned: CPI and SPI each name the missing % Physical as THEIR reason", async () => {
  costedWorkedExample({ physical: false });
  const ev = await notesOf("earnedValue");
  assert.ok(ev.includes("Nothing is earned yet (no % Physical), so CPI cannot be worked out."), ev.join(" | "));
  assert.ok(ev.includes("Nothing is earned yet (no % Physical), so SPI cannot be worked out."), ev.join(" | "));
});

test("⚠ a CPI of exactly 1.00 is on budget, and on budget is GOOD, not red", async () => {
  // EV = 450 (30% of 1,500), so an actual cost of 450 makes CPI exactly 1 — ON the boundary.
  costedWorkedExample();
  s().setCell(rowNamed("Excavate"), colOf("actualCost"), 450);
  const p = widget(await dashboard(), "earnedValue");
  assert.equal(p.cpi?.value, "1.00", "the control: CPI sits on 1");
  assert.equal(p.cpi?.status, "good");
});

/**
 * ⚠ The plan's total is a MINIMUM when some rows' cost could not be worked out — and only then.
 * Driven through `widgetData` with the count set directly, because the count is the engine's
 * input here and the boundary (0, 1, 2) is what is under test, not how a row becomes one.
 */
test("⚠ an incomplete total says how many rows, singular and plural — and nothing when none", () => {
  costedWorkedExample();
  const base = dashboardInputsFor(s().sheet, scheduleSheet(s().sheet));
  const notes = (indeterminate: number) =>
    widgetData({ id: "w", kind: "costSummary" } as Widget, { ...base, scheduledCost: { total: 2000, indeterminate } }).notes.join(" | ");
  assert.doesNotMatch(notes(0), /could not be fully worked out/);
  assert.match(notes(1), /1 row's cost could not be fully worked out, so the total cost is a minimum\./);
  assert.match(notes(2), /2 rows' cost could not be fully worked out/);
});

// ── the printed tiles, measured (sweep 2026-10-02) ───────────────────────────

const onePage = (data: WidgetData) =>
  dashboardPages({ data: { name: "D", columns: 1, scope: "", widgets: [{ id: "w", title: "Cost", span: 1, data }] }, family: "F" })[0].ops;

/**
 * ⚠ The cost summary's rows SHARE the tile: the space under the title divided by the number of
 * figures, held between 11 and 16 px. The figure count is chosen from the tile itself so the
 * share lands strictly INSIDE the clamp — a fixture sitting at either end could not tell the
 * clamp from a constant, nor the share from the whole height.
 */
const KEYS: CostFigure["key"][] = ["bac", "scheduled", "pv", "ev", "ac"];

test("⚠ printed: the cost summary spreads its figures over the tile, between 11 and 16 px apart", () => {
  const summary = (n: number): WidgetData => ({
    kind: "costSummary", off: null, dataDate: null, notes: [],
    figures: Array.from({ length: n }, (_, i): CostFigure => ({ key: KEYS[i % KEYS.length], label: `Figure ${i}`, value: String(i), raw: i })),
  });
  const card = onePage(summary(1)).find((o) => o.op === "rect" && o.radius === 4) as { h: number };
  const bodyH = card.h - 8 * 2 - 22; // the tile, less its padding and its title (no notes)
  const n = Math.floor((bodyH - 12) / 13.5);
  const share = (bodyH - 12) / n;
  assert.ok(share > 11 && share < 16, `the control: the share ${share} is inside the clamp`);
  const ys = onePage(summary(n)).flatMap((o) => (o.op === "text" && /^Figure \d+$/.test(o.text) ? [o.y] : []));
  assert.equal(ys.length, n);
  for (let i = 1; i < n; i++) assert.ok(Math.abs(ys[i] - ys[i - 1] - share) < 1e-9, `row ${i}: ${ys[i] - ys[i - 1]} apart, want ${share}`);
});

/** ⚠ Each index is named under ITS OWN number: the CPI label under the CPI value, SPI under SPI. */
test("⚠ printed: the CPI label sits under the CPI value, the SPI label under the SPI value", () => {
  const ops = onePage({
    kind: "earnedValue", off: null, dataDate: null, notes: [], eac: null, vac: null, formula: "cpi", formulaLabel: "",
    cpi: { value: "1.50", raw: 1.5, status: "good" }, spi: { value: "0.50", raw: 0.5, status: "bad" },
  });
  const x = (t: string) => (ops.find((o) => o.op === "text" && o.text === t) as { x: number } | undefined)?.x;
  assert.notEqual(x("1.50"), x("0.50"), "the control: the two values sit apart");
  assert.equal(x("CPI — cost performance"), x("1.50"));
  assert.equal(x("SPI — schedule performance"), x("0.50"));
});

test("dashboard costSummary rolls in Change Control revised BAC & commitments when a Change Control sheet exists", async () => {
  costedWorkedExample();
  const mainId = s().sheet.id;
  await conductor.dispatch("project.addChangeSheet", { name: "Budget Changes" });
  const ledger = s().sheet;
  const col = (name: string) => ledger.columns.find((c) => c.name === name)!.id;
  s().setSheet({
    ...ledger,
    rows: [
      createRow({
        [col("Title")]: "VO-01 Ground anchors",
        [col("Status")]: "Approved",
        [col("Budget delta")]: 500,
        [col("Committed")]: 400,
        [col("Actual")]: 100,
      }),
      createRow({
        [col("Title")]: "VO-02 Temp power",
        [col("Status")]: "Pending",
        [col("Budget delta")]: 250,
        [col("Committed")]: 0,
        [col("Actual")]: 0,
      }),
    ],
  });
  s().switchSheet(mainId);

  const changeSum = ok<{ approvedBudgetDelta: number; revisedBac: number; committedTotal: number }>(
    await conductor.dispatch("cost.changeSummary", {}),
  );
  const c = widget(await dashboard(), "costSummary");
  assert.equal(figure(c, "approvedDelta").raw, changeSum.approvedBudgetDelta);
  assert.equal(figure(c, "revisedBac").raw, changeSum.revisedBac);
  assert.equal(figure(c, "revisedBac").raw, 2000);
  assert.equal(figure(c, "pendingDelta").raw, 250);
  assert.equal(figure(c, "committed").raw, changeSum.committedTotal);
  assert.ok(
    c.notes.some((n) => n.includes("1 Change Control sheet")),
    "costSummary notes should name Change Control rollup",
  );
  assert.ok(
    !c.notes.some((n) => n.includes("not connected to this schedule")),
    "Record-absent note should be replaced when Change Control sheets supply changes",
  );
});

test("costAndChangesStarterDraft deduplicates names and saves via conductor.dispatch('dashboard.save')", async () => {
  const sheet = createScheduleSheet("Starter");
  s().setSheet(sheet);

  const d1 = costAndChangesStarterDraft([]);
  assert.equal(d1.name, "Cost & Change Control");
  const r1 = ok<{ saved: string }>(await conductor.dispatch("dashboard.save", d1));
  assert.ok(r1.saved);

  const d2 = costAndChangesStarterDraft(["cost & change control", "Cost & Change Control 2"]);
  assert.equal(d2.name, "Cost & Change Control 3");
  const r2 = ok<{ saved: string }>(await conductor.dispatch("dashboard.save", d2));
  assert.ok(r2.saved);

  const saved = (s().sheet.dashboards ?? []).find((d) => d.id === r1.saved)!;
  assert.deepEqual(
    saved.widgets.map((w) => w.kind),
    ["costSummary", "earnedValue", "sCurve", "quality"],
  );
});
