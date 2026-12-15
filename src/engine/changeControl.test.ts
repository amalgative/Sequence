import { test } from "node:test";
import assert from "node:assert/strict";
import { createChangeControlSheet, evaluateBudgetRevision, evaluateChangeControl, exportChangeControlCsv, isChangeControlSheet } from "./changeControl";
import { createRow, createScheduleSheet } from "../model/factory";
import { FormatRuleSchema } from "../model/formatting";
import { createTemplate } from "../output/template";
import { plot } from "../output/plot";
import { scheduleSheet } from "./bridge";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "../conductor/actions";

test("createChangeControlSheet & evaluateChangeControl roll up Approved, Pending, Committed, Actual with FX conversion", async () => {
  const mainSheet = createScheduleSheet("Programme");
  useSheetStore.getState().setSheet(mainSheet);

  const addRes = await conductor.dispatch("project.addChangeSheet", { name: "Variations" });
  assert.equal(addRes.ok, true);
  const ledger = useSheetStore.getState().sheet;
  assert.equal(ledger.scheduleEnabled, false);
  assert.equal(isChangeControlSheet(ledger), true);

  const col = (n: string) => ledger.columns.find((c) => c.name === n)!.id;
  const rows = [
    createRow({
      [col("Title")]: "VO-01 Steelwork",
      [col("Status")]: "Approved",
      [col("Budget delta")]: 10000,
      [col("Committed")]: 8000,
      [col("Actual")]: 2500,
      [col("Cost code")]: "03.100",
    }),
    createRow({
      [col("Title")]: "VO-02 Facade EUR",
      [col("Status")]: "Pending",
      [col("Budget delta")]: 5000,
      [col("Committed")]: 1000,
      [col("Actual")]: 0,
      [col("Cost code")]: "04.200",
      [col("Currency")]: "EUR",
    }),
    createRow({
      [col("Title")]: "VO-03 Dropped",
      [col("Status")]: "Rejected",
      [col("Budget delta")]: 99999,
      [col("Committed")]: 99999,
      [col("Actual")]: 99999,
    }),
    createRow({
      [col("Title")]: "VO-04 Unrated GBP",
      [col("Status")]: "Approved",
      [col("Budget delta")]: 2000,
      [col("Currency")]: "GBP",
    }),
  ];
  const updatedLedger = { ...ledger, rows };
  const sheets = [mainSheet, updatedLedger];

  const summary = evaluateChangeControl(
    sheets,
    "USD",
    [{ currency: "EUR", rateToBase: 1.1, effectiveFrom: null }],
    "2026-03-01",
  );
  assert.equal(summary.sheetCount, 1);
  assert.equal(summary.approvedBudgetDelta, 10000);
  assert.equal(Math.round(summary.pendingBudgetDelta), 5500);
  assert.equal(Math.round(summary.committedTotal), 9100);
  assert.equal(summary.actualTotal, 2500);
  assert.deepEqual(summary.missingRates, ["GBP"]);
  assert.deepEqual(
    summary.byCostCode.map((c) => c.costCode),
    ["03.100", "04.200"],
  );

  // Via conductor action cost.changeSummary
  useSheetStore.getState().setSheet(updatedLedger);
  await conductor.dispatch("cost.setExchangeRate", { currency: "EUR", rateToBase: 1.1 });
  const cRes = await conductor.dispatch("cost.changeSummary", {});
  assert.equal(cRes.ok, true);
  assert.equal((cRes.result as { approvedBudgetDelta: number }).approvedBudgetDelta, 10000);
});

test("view.setBoardFields persists across saveView/applyView", async () => {
  const sheet = createScheduleSheet("Board Fields");
  useSheetStore.getState().setSheet(sheet);

  const bad = await conductor.dispatch("view.setBoardFields", { columns: ["NoSuchColumn"] });
  assert.ok(bad.ok ? (bad.result as { error?: string }).error : bad.error);

  const res = await conductor.dispatch("view.setBoardFields", { columns: ["Duration", "Owner"] });
  assert.equal(res.ok, true);
  assert.equal(useSheetStore.getState().view.boardFieldColumnIds.length, 2);

  const viewId = useSheetStore.getState().saveView("Custom Cards");
  useSheetStore.getState().setBoardFieldColumnIds([]);
  assert.equal(useSheetStore.getState().view.boardFieldColumnIds.length, 0);

  useSheetStore.getState().applyView(viewId);
  assert.equal(useSheetStore.getState().view.boardFieldColumnIds.length, 2);
});

test("plot honours activeViewId for view-scoped formatting rules and includes currency & EAC on costed title blocks", () => {
  const base = createScheduleSheet("Output View Fidelity");
  const nameId = base.columns[0]!.id;
  const durId = base.columns.find((c) => c.system === "duration")!.id;
  const row = createRow({ [nameId]: "Foundation", [durId]: "5d" });
  const sheet = {
    ...base,
    costingEnabled: true,
    cost: { ...base.cost, baseCurrency: "GBP", eacFormula: "spiCpi" as const },
    rows: [row],
    formatRules: [
      FormatRuleSchema.parse({
        id: "rul_exec",
        name: "Exec only bar colour",
        enabled: true,
        viewIds: ["view_exec"],
        format: { barFill: "#123456" },
      }),
    ],
  };
  const result = scheduleSheet(sheet)!;
  const template = createTemplate("Output View");

  const withView = plot({ template, sheet, result, activeViewId: "view_exec" });
  const withoutView = plot({ template, sheet, result, activeViewId: "view_other" });
  const textInPage = (out: ReturnType<typeof plot>) =>
    out.pages[0]!.ops
      .filter((o) => o.op === "text")
      .map((o) => (o as { text: string }).text)
      .join(" | ");
  const hasBarColor = (out: ReturnType<typeof plot>, fill: string) =>
    out.pages[0]!.ops.some((o) => o.op === "rect" && (o as { fill?: string }).fill === fill);

  assert.equal(hasBarColor(withView, "#123456"), true, "view-scoped bar fill applies when activeViewId matches");
  assert.equal(hasBarColor(withoutView, "#123456"), false, "view-scoped bar fill skipped in other views");
  const provenance = textInPage(withView);
  assert.match(provenance, /Currency GBP/);
  assert.match(provenance, /EAC:/);
});

test("evaluateBudgetRevision, exportChangeControlCsv & cost.exportChangeSummaryCsv compute revised BAC and CSV output", async () => {
  const mainSheet = createScheduleSheet("Main Costed");
  const nameCol = mainSheet.columns[0]!.id;
  const durCol = mainSheet.columns.find((c) => c.system === "duration")!.id;
  const costCol = mainSheet.columns.find((c) => c.system === "fixedCost");
  const row = createRow({
    [nameCol]: "Base Scope",
    [durCol]: "4d",
    ...(costCol ? { [costCol.id]: 20000 } : {}),
  });
  const costed = { ...mainSheet, costingEnabled: true, rows: [row] };
  useSheetStore.getState().setSheet(costed);

  const addRes = await conductor.dispatch("project.addChangeSheet", { name: "VO Log" });
  assert.equal(addRes.ok, true);
  const ledger = useSheetStore.getState().sheet;
  const col = (n: string) => ledger.columns.find((c) => c.name === n)!.id;
  useSheetStore.getState().setSheet({
    ...ledger,
    rows: [
      createRow({
        [col("Title")]: "VO-10 Extra pilings",
        [col("Status")]: "Approved",
        [col("Budget delta")]: 4500,
        [col("Committed")]: 3000,
        [col("Actual")]: 1200,
        [col("Cost code")]: "02.300",
      }),
      createRow({
        [col("Title")]: "VO-11 Gate variation",
        [col("Status")]: "Pending",
        [col("Budget delta")]: 1500,
        [col("Committed")]: 0,
        [col("Actual")]: 0,
        [col("Cost code")]: "02.400",
      }),
    ],
  });

  // Switch back to main costed sheet to inspect revised BAC alongside sibling Change Control sheet
  const allSheets = useSheetStore.getState().sheets;
  const targetMain = allSheets.find((s) => s.id === costed.id)!;
  useSheetStore.getState().switchSheet(targetMain.id);

  const cRes = await conductor.dispatch("cost.changeSummary", {});
  assert.equal(cRes.ok, true);
  const res = cRes.result as {
    originalBac: number;
    approvedBudgetDelta: number;
    revisedBac: number;
    forecastedBac: number;
  };
  assert.equal(res.approvedBudgetDelta, 4500);
  assert.equal(res.revisedBac, res.originalBac + 4500);
  assert.equal(res.forecastedBac, res.revisedBac + 1500);

  const summary = evaluateChangeControl(useSheetStore.getState().sheets, "USD", [], "2026-03-01");
  const rev = evaluateBudgetRevision(20000, summary);
  assert.equal(rev.revisedBac, 24500);
  assert.equal(rev.forecastedBac, 26000);
  assert.equal(rev.remainingAgainstRevised, 23300);

  const csv = exportChangeControlCsv(summary, 20000);
  assert.match(csv, /Original budget \(BAC\),20000,USD/);
  assert.match(csv, /Revised budget \(BAC\),24500,USD/);
  assert.match(csv, /02\.300,4500,0,3000,1200,USD/);

  const expRes = await conductor.dispatch("cost.exportChangeSummaryCsv", {});
  assert.equal(expRes.ok, true);
  const exp = expRes.result as { filename: string; csv: string };
  assert.equal(exp.filename, "change-control-summary.csv");
  assert.match(exp.csv, /Revised budget \(BAC\)/);
});

test("evaluateChangeControl, evaluateBudgetRevision & exportChangeControlCsv enforce draft/rejected/FX/RFC-4180 boundaries", () => {
  const ledger = createChangeControlSheet("Edge Cases");
  const col = (n: string) => ledger.columns.find((c) => c.name === n)!.id;
  ledger.rows = [
    createRow({
      [col("Title")]: "Draft with commitment",
      [col("Status")]: "Draft",
      [col("Budget delta")]: 9000,
      [col("Committed")]: 1200,
      [col("Actual")]: 300,
      [col("Cost code")]: 'Div "A", Zone 1',
    }),
    createRow({
      [col("Title")]: "Rejected variation",
      [col("Status")]: "Rejected",
      [col("Budget delta")]: 50000,
      [col("Committed")]: 50000,
      [col("Actual")]: 50000,
    }),
    createRow({
      [col("Title")]: "Approved EUR dated FX",
      [col("Status")]: "Approved",
      [col("Budget delta")]: 1000,
      [col("Committed")]: 500,
      [col("Actual")]: 200,
      [col("Currency")]: "EUR",
      [col("Cost code")]: "Line\nBreak",
    }),
    createRow({
      [col("Title")]: "Missing JPY",
      [col("Status")]: "Pending",
      [col("Budget delta")]: 100,
      [col("Currency")]: "JPY",
    }),
    createRow({
      [col("Title")]: "Missing CHF",
      [col("Status")]: "Pending",
      [col("Budget delta")]: 100,
      [col("Currency")]: "CHF",
    }),
  ];

  const rates = [
    { currency: "EUR", rateToBase: 1.05, effectiveFrom: "2026-01-01" },
    { currency: "EUR", rateToBase: 1.2, effectiveFrom: "2026-03-01" },
    { currency: "EUR", rateToBase: 1.5, effectiveFrom: "2026-06-01" },
  ];
  const summary = evaluateChangeControl([ledger], "USD", rates, "2026-04-15");
  assert.equal(summary.approvedBudgetDelta, 1200);
  assert.equal(summary.pendingBudgetDelta, 0);
  assert.equal(summary.committedTotal, 1800);
  assert.equal(summary.actualTotal, 540);
  assert.deepEqual(summary.missingRates, ["CHF", "JPY"]);

  const nanRev = evaluateBudgetRevision(Number.NaN, summary);
  assert.equal(nanRev.originalBac, 0);
  assert.equal(nanRev.revisedBac, 1200);

  const infRev = evaluateBudgetRevision(Number.POSITIVE_INFINITY, summary);
  assert.equal(infRev.originalBac, 0);
  assert.equal(infRev.revisedBac, 1200);

  const csv = exportChangeControlCsv(summary);
  assert.ok(csv.includes('"Div ""A"", Zone 1",0,0,1200,300,USD'));
  assert.ok(csv.includes('"Line\nBreak",1200,0,600,240,USD'));
});
