import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "../../store/sheetStore";
import { PACK_PRESETS } from "../../model/packPresets";
import { PackSchema } from "../../model/pack";
import { producePack } from "../pack";
import { conductor } from "../actions";
import "./moodboardActions";
import "./historyCalendarActions";
import "./projectActions";

describe("Studio V6 & Calendar PNG actions", () => {
  it("moodboard.exportFinishSchedule exports CSV and XLSX on the studio interior preset", async () => {
    const newRes = await conductor.dispatch("project.newFromPreset", {
      preset: "preset-studio-interior",
      start: "2026-06-01",
      replaceUnsaved: true,
    });
    assert.equal(newRes.ok, true);
    const sheets = useSheetStore.getState().sheets;
    const boardSheet = sheets.find((s) => Object.keys(s.moodboard?.cards ?? {}).length > 0) ?? sheets[0]!;
    await conductor.dispatch("project.switchSheet", { sheetId: boardSheet.id });

    const csvRes = await conductor.dispatch("moodboard.exportFinishSchedule", { format: "csv" });
    assert.equal(csvRes.ok, true);
    const csvPayload = csvRes.result as { format: string; count: number; filename: string; csv?: string };
    assert.equal(csvPayload.format, "csv");
    assert.ok(csvPayload.count > 0);
    assert.ok(csvPayload.filename.endsWith("-finish-schedule.csv"));
    assert.ok(typeof csvPayload.csv === "string" && csvPayload.csv.includes("Finish / FF&E Schedule"));

    const xlsxRes = await conductor.dispatch("moodboard.exportFinishSchedule", { format: "xlsx" });
    assert.equal(xlsxRes.ok, true);
    const xlsxPayload = xlsxRes.result as { format: string; count: number; filename: string; xlsxBase64?: string };
    assert.equal(xlsxPayload.format, "xlsx");
    assert.equal(xlsxPayload.count, csvPayload.count);
    assert.ok(xlsxPayload.filename.endsWith("-finish-schedule.xlsx"));
    assert.ok(typeof xlsxPayload.xlsxBase64 === "string" && xlsxPayload.xlsxBase64.startsWith("UEsDB"));
  });

  it("calendar.exportPng returns headless guidance while calendar.exportPdf succeeds", async () => {
    const newRes = await conductor.dispatch("project.newFromPreset", {
      preset: "preset-studio-interior",
      start: "2026-06-01",
      replaceUnsaved: true,
    });
    assert.equal(newRes.ok, true);
    const sheets = useSheetStore.getState().sheets;
    const schedSheet = sheets.find((s) => s.scheduleEnabled) ?? sheets[0]!;
    await conductor.dispatch("project.switchSheet", { sheetId: schedSheet.id });

    const pngRes = await conductor.dispatch("calendar.exportPng", { mode: "month", anchor: "2026-06-01" });
    assert.equal(pngRes.ok, true);
    const pngPayload = pngRes.result as { error?: string };
    assert.ok(pngPayload.error?.includes("calendar.exportPdf"));

    const pdfRes = await conductor.dispatch("calendar.exportPdf", { mode: "month", anchor: "2026-06-01" });
    assert.equal(pdfRes.ok, true);
    const pdfPayload = pdfRes.result as { pages: number; bytes: number; base64?: string };
    assert.ok(pdfPayload.pages >= 1);
    assert.ok(pdfPayload.bytes > 200);
    assert.ok(typeof pdfPayload.base64 === "string" && pdfPayload.base64.length > 100);
  });

  it("client-design-review preset builds and producePack renders finishSchedule pages", async () => {
    const newRes = await conductor.dispatch("project.newFromPreset", {
      preset: "preset-studio-interior",
      start: "2026-06-01",
      replaceUnsaved: true,
    });
    assert.equal(newRes.ok, true);
    const sheets = useSheetStore.getState().sheets;
    const schedSheet = sheets.find((s) => s.scheduleEnabled) ?? sheets[0]!;
    const preset = PACK_PRESETS.find((p) => p.id === "client-design-review");
    assert.ok(preset);
    const draft = preset.build(schedSheet, []);
    const pack = PackSchema.parse({
      ...draft,
      id: "pck_cdr1",
      parts: draft.parts.map((p, idx) => ({ ...p, id: `ppt_${idx}` })),
    });
    assert.ok(pack.parts.some((p) => p.kind === "finishSchedule"));
    const produced = await producePack(pack, "CDR-2026-12", {
      sheet: schedSheet,
      sheets,
      derived: null,
      family: "sans-serif",
      plotPages: async () => [],
    });
    assert.ok(produced.assembled.pages.length >= 3);
    assert.ok(produced.assembled.sections.some((entry) => entry.title.includes("Finish / FF&E")));
  });
});
