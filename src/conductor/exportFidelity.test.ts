/**
 * §17.3 at the ACTION boundary — "Import and export both produce a fidelity
 * report".
 *
 * ⚠⚠ **This file exists because the exporter-level tests could not see the
 * wiring.** `exporters.test.ts` constructs its own `ReportBuilder` and passes
 * its own unit, so it proves `summarize` and proves nothing about whether the
 * registered action builds a report at all — a test that supplies the thing it
 * is checking. The gap between "the exporter can report" and "an export does
 * report" is exactly the gap §17.3 sat in for as long as it did.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import type { FidelityReport } from "../io/fidelity";

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
}

async function exportWith(action: string, params: Record<string, unknown> = {}) {
  const r = await conductor.dispatch(action, params);
  assert.equal(r.ok, true, `${action} refused`);
  return (r.ok === true ? r.result : {}) as { summary?: string; fidelity?: FidelityReport };
}

for (const [action, source] of [
  ["file.exportCsv", "CSV"],
  ["file.exportXlsx", "XLSX"],
  ["file.exportIcs", "iCalendar"],
  ["file.exportScheduleXml", "Schedule XML"],
  ["schedule.exportLookAheadXlsx", "XLSX"],
] as const) {
  test(`§17.3 — ${action} returns a fidelity report, not just an artifact`, async () => {
    reset();
    const out = await exportWith(action);
    assert.ok(out.fidelity, `${action} produced no fidelity report`);
    assert.equal(out.fidelity.direction, "export");
    assert.equal(out.fidelity.source, source);
    assert.ok(out.summary && out.summary.length > 0, "no one-line summary");
    assert.ok(out.fidelity.entries.length > 0, "a report with no entries says nothing");
  });
}

test("⚠⚠ the ICS export counts EVENTS, and says so — not rows", async () => {
  // The demo programme is eight rows and only some are events, so "rows" here
  // would be a number nobody can reconcile with either the sheet or the file.
  // ⚠ This is the assertion `exporters.test.ts` could not make honestly: there
  // the unit is passed IN by the test, so it can only ever agree with itself.
  reset();
  const out = await exportWith("file.exportIcs");
  assert.equal(out.fidelity?.unit, "events", "the ICS export reported its events as rows");
  assert.match(out.summary ?? "", /\d+ events? to iCalendar/);
  // ⚠ "1 events to iCalendar" shipped for the length of one driving session and
  // reads as a bug in the export, not in a sentence. The demo programme has one
  // milestone, so this fixture happens to be exactly the singular case.
  assert.ok(!/\b1 events\b/.test(out.summary ?? ""), "the summary said '1 events'");
  assert.ok(
    out.fidelity!.rows !== useSheetStore.getState().sheet.rows.length,
    "events happened to equal the row count, so this fixture cannot tell the two apart",
  );
});

test("⚠ every non-carried entry explains itself", async () => {
  // §17.3's value is "what was approximated", not "something was". An entry with
  // no detail is a worry with no action attached to it.
  reset();
  for (const action of ["file.exportCsv", "file.exportXlsx", "file.exportIcs", "file.exportScheduleXml", "schedule.exportLookAheadXlsx"]) {
    const out = await exportWith(action);
    for (const e of out.fidelity!.entries) {
      if (e.level === "carried") continue;
      assert.ok(e.detail && e.detail.length > 20, `${action}: "${e.what}" is ${e.level} with no detail`);
    }
  }
});
