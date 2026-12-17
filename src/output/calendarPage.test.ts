import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { calendarToPdfPages } from "./calendarPage";
import { pagesToPdf } from "./pdf";
import { faceLibrary, SHIPPED_FAMILY } from "./faceStore";

test("calendarToPdfPages renders chronological calendar PDF pages", () => {
  const pages = calendarToPdfPages({
    title: "Site Calendar",
    mode: "month",
    anchor: "2026-03-01",
    rows: [
      { date: "2026-03-02", endDate: "2026-03-06", name: "Foundation Pour", critical: true },
      { date: "2026-03-10", name: "Inspection Milestone", milestone: true },
    ],
    family: SHIPPED_FAMILY,
  });
  assert.ok(pages.length >= 1);
  const bytes = pagesToPdf(pages, { library: faceLibrary() });
  assert.ok(bytes.byteLength > 500);
});

test("calendar.exportPdf conductor action produces vector PDF bytes", async () => {
  const [{ useSheetStore }, { conductor }] = await Promise.all([
    import("../store/sheetStore"),
    import("../conductor/actions"),
  ]);
  const sheet = demoSheet();
  useSheetStore.getState().setSheet(sheet);

  const r = await conductor.dispatch("calendar.exportPdf", { mode: "month", anchor: "2026-03-01" });
  assert.equal(r.ok, true);
  const out = r.result as { name: string; pages: number; bytes: number; base64: string };
  assert.equal(out.name, sheet.name);
  assert.ok(out.pages >= 1);
  assert.ok(out.bytes > 500);
  assert.ok(out.base64.length > 100);
});
