import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { qualityChecksFor } from "../engine/schedule/qualityFor";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { qualityChecksToCsv, qualityChecksToPdfPages } from "./qualityReport";
import { pagesToPdf } from "./pdf";
import { faceLibrary, SHIPPED_FAMILY } from "./faceStore";

test("qualityChecksToCsv and qualityChecksToPdfPages render valid CSV and multi-primitive PDF pages", () => {
  const sheet = demoSheet();
  const derived = scheduleSheet(sheet);
  const checks = qualityChecksFor(sheet, derived, DEFAULT_SETTINGS.quality)!;
  assert.ok(checks.length >= 14);

  const rowNumberOf = (id: string) => sheet.rows.findIndex((r) => r.id === id) + 1;
  const csv = qualityChecksToCsv(sheet.name, checks, rowNumberOf);
  assert.ok(csv.includes("Schedule Health Scorecard"));
  assert.ok(csv.includes("Ref,Check,Status,Value,Threshold,Flagged Rows,Note"));
  assert.ok(csv.includes(checks[0]!.ref));
  assert.ok(csv.includes(checks[0]!.name));

  const pages = qualityChecksToPdfPages(sheet.name, checks, {
    family: SHIPPED_FAMILY,
    rowNumberOf,
  });
  assert.ok(pages.length >= 1);
  const pdf = pagesToPdf(pages, { library: faceLibrary() });
  assert.ok(pdf.byteLength > 500);
});

test("schedule.exportQualityCsv and schedule.exportQualityPdf conductor actions return artifacts", async () => {
  const [{ useSheetStore }, { conductor }] = await Promise.all([
    import("../store/sheetStore"),
    import("../conductor/actions"),
  ]);
  const sheet = demoSheet();
  const checks = qualityChecksFor(sheet, scheduleSheet(sheet), DEFAULT_SETTINGS.quality)!;
  useSheetStore.getState().setSheet(sheet);

  const csvRes = await conductor.dispatch("schedule.exportQualityCsv", {});
  assert.equal(csvRes.ok, true);
  assert.equal((csvRes.result as { name: string; csv: string }).name, sheet.name);
  assert.ok((csvRes.result as { csv: string }).csv.includes(checks[0]!.ref));
  assert.ok((csvRes.result as { csv: string }).csv.includes(checks[0]!.name));

  const pdfRes = await conductor.dispatch("schedule.exportQualityPdf", {});
  assert.equal(pdfRes.ok, true);
  const pdfOut = pdfRes.result as { pages: number; bytes: number; base64: string };
  assert.ok(pdfOut.pages >= 1);
  assert.ok(pdfOut.bytes > 500);
  assert.ok(pdfOut.base64.length > 100);
});
