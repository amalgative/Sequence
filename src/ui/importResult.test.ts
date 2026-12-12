import { test } from "node:test";
import assert from "node:assert/strict";
import { isImportResult } from "./importResult";
import { ReportBuilder, summarize } from "../io/fidelity";

/**
 * ⛔⛔ ROUTING AN IMPORT'S REPORT TO A PERSON.
 *
 * Until 2026-09-23 all four importers' `{ summary, report }` matched none of
 * `ActionResult`'s renderers and fell to a raw JSON dump. This predicate is the
 * whole route, so it is pinned from both sides.
 */

const importReport = () => {
  const rb = new ReportBuilder("XER");
  rb.carried("relationship", 6);
  return rb.build(8);
};

test("⛔ an importer's return value is recognised — built by the real ReportBuilder", () => {
  const report = importReport();
  assert.equal(report.direction, "import", "the control: ReportBuilder defaults to an import");
  assert.ok(isImportResult({ summary: summarize(report), report }));
});

test("⛔⛔ an EXPORT is not — it has its own renderer, with the Save button", () => {
  /*
   * ⚠ The load-bearing term. An export's report showing here would describe what a
   * file lost with no way to save the file.
   */
  const rb = new ReportBuilder("XER", "export");
  rb.carried("relationship", 6);
  const report = rb.build(8);
  assert.equal(report.direction, "export", "the control: this really is an export report");
  assert.ok(!isImportResult({ summary: summarize(report), report }), "an export was routed as an import");
});

test("⚠ nothing else is mistaken for one", () => {
  const report = importReport();
  assert.ok(!isImportResult(null));
  assert.ok(!isImportResult("8 rows from XER"), "the summary alone is not a report");
  assert.ok(!isImportResult({ summary: "x" }), "a summary with no report");
  assert.ok(!isImportResult({ report }), "a report with no summary");
  assert.ok(!isImportResult({ summary: "x", report: { ...report, entries: undefined } }), "a report with no entries");
  assert.ok(!isImportResult({ summary: "x", report: { ...report, failures: undefined } }), "a report with no failures");
});
