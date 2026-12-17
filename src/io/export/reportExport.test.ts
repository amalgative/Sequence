import { test } from "node:test";
import assert from "node:assert/strict";
import { toReportXlsx } from "./reportExport";
import { reportToPdfPages } from "../../output/reportTable";
import { pagesToPdf } from "../../output/pdf";
import { demoSheet } from "../../model/factory";
import { ReportSchema } from "../../model/report";
import type { ReportResult } from "../../model/reportRun";

test("toReportXlsx and reportToPdfPages export report rows, group subtotals, and summary rows", () => {
  const result: Extract<ReportResult, { ok: true }> = {
    ok: true,
    name: "Progress Report",
    scope: "This schedule only (Demo).",
    columns: [
      { id: "c0", name: "Task", type: "text", editable: true },
      { id: "c1", name: "Budget", type: "currency", editable: true },
    ],
    lines: [
      { kind: "group", depth: 0, label: "Phase A", count: 1, subtotals: { c1: "2500.00" } },
      { kind: "row", rowId: "r1", depth: 1, values: { c0: "Pour", c1: 2500 }, text: { c0: "Pour", c1: "2500.00" } },
    ],
    rowCount: 1,
    summaries: [{ fn: "sum", column: "Budget", value: "2500.00" }],
    problems: [],
  };

  const xlsxBytes = toReportXlsx("Progress Report", result, 0);
  assert.equal(xlsxBytes[0], 0x50); // 'P'
  assert.equal(xlsxBytes[1], 0x4b); // 'K'
  const text = Buffer.from(xlsxBytes).toString("latin1");
  assert.ok(text.includes("xl/worksheets/sheet1.xml"));

  const pages = reportToPdfPages("Progress Report", result, { family: "Liberation Sans" });
  assert.equal(pages.length, 1);
  const pdf = pagesToPdf(pages);
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString("ascii"), "%PDF-");
});

test("conductor actions report.exportCsv, report.exportXlsx, and report.exportPdf run end-to-end", async () => {
  const [{ useSheetStore }, { conductor }] = await Promise.all([
    import("../../store/sheetStore"),
    import("../../conductor/actions"),
  ]);
  const sheet = demoSheet();
  const colName = sheet.columns[0]!.name;
  const report = ReportSchema.parse({ id: "rpt_direct_exp", name: "Direct Export", columns: [colName] });
  sheet.reports = [report];
  useSheetStore.getState().setSheet(sheet);

  const csvRes = await conductor.dispatch("report.exportCsv", { reportId: report.id });
  assert.equal(csvRes.ok, true);
  assert.ok(String((csvRes.result as { csv?: string }).csv ?? "").includes(colName));

  const xlsxRes = await conductor.dispatch("report.exportXlsx", { reportId: report.id });
  assert.equal(xlsxRes.ok, true);
  const xlsxBuf = Buffer.from(String((xlsxRes.result as { base64?: string }).base64), "base64");
  assert.equal(xlsxBuf[0], 0x50);
  assert.equal(xlsxBuf[1], 0x4b);

  const pdfRes = await conductor.dispatch("report.exportPdf", { reportId: report.id });
  assert.equal(pdfRes.ok, true);
  const pdfBuf = Buffer.from(String((pdfRes.result as { base64?: string }).base64), "base64");
  assert.equal(pdfBuf.subarray(0, 5).toString("ascii"), "%PDF-");
});
