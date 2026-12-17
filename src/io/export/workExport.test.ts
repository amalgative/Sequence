import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../../model/factory";
import { scheduleSheet } from "../../engine/bridge";
import { evaluateMyWork } from "../../engine/myWork";
import { computePortfolioSummary } from "../../engine/portfolioSummary";
import { myWorkToCsv, myWorkToXlsx, portfolioRollupToCsv, portfolioRollupToXlsx } from "./workExport";

test("myWorkToCsv, myWorkToXlsx, portfolioRollupToCsv, and portfolioRollupToXlsx format multi-sheet summaries", () => {
  const sheet = demoSheet();
  const derived = scheduleSheet(sheet);
  const myWork = evaluateMyWork({
    activeSheet: sheet,
    sheets: [sheet],
    pool: [],
    activeDerived: derived,
    person: null,
    role: "all",
    asOf: "2026-03-10",
    includeCompleted: true,
  });
  const wCsv = myWorkToCsv(myWork);
  assert.ok(wCsv.includes("Bucket,Task,Sheet,Owner,Assigned"));
  const wXlsx = myWorkToXlsx(myWork);
  assert.equal(wXlsx[0], 0x50);
  assert.equal(wXlsx[1], 0x4b);

  const rollup = computePortfolioSummary([sheet], String(sheet.id), derived, "2026-03-10");
  const pCsv = portfolioRollupToCsv(rollup);
  assert.ok(pCsv.includes(sheet.name));
  assert.ok(pCsv.includes("Total"));
  const pXlsx = portfolioRollupToXlsx(rollup);
  assert.equal(pXlsx[0], 0x50);
  assert.equal(pXlsx[1], 0x4b);
});

test("work.exportCsv, work.exportXlsx, portfolio.exportCsv, and portfolio.exportXlsx conductor actions return files", async () => {
  const [{ useSheetStore }, { conductor }] = await Promise.all([
    import("../../store/sheetStore"),
    import("../../conductor/actions"),
  ]);
  const sheet = demoSheet();
  useSheetStore.getState().setSheet(sheet);

  const wc = await conductor.dispatch("work.exportCsv", {});
  assert.equal(wc.ok, true);
  assert.ok(typeof (wc.result as { csv: string }).csv === "string");

  const wx = await conductor.dispatch("work.exportXlsx", {});
  assert.equal(wx.ok, true);
  assert.ok((wx.result as { bytes: number; base64: string }).bytes > 100);

  const pc = await conductor.dispatch("portfolio.exportCsv", {});
  assert.equal(pc.ok, true);
  assert.ok((pc.result as { csv: string }).csv.includes(sheet.name));

  const px = await conductor.dispatch("portfolio.exportXlsx", {});
  assert.equal(px.ok, true);
  assert.ok((px.result as { bytes: number; base64: string }).bytes > 100);
});
