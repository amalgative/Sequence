import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { createScheduleSheet } from "../model/factory";
import { useOutputStore } from "./outputStore";
import { useSettingsStore } from "./settingsStore";
import { clearDiagnostics, getDiagnostics } from "./diagnosticsStore";
import { parseCalendarLibrary, useCalendarLibraryStore } from "./calendarLibraryStore";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "../conductor/actions";
import { describe } from "../ui/resultSentence";
import { shippedTemplates } from "../output/template";

test("output.defaultPageSize seeds output.newTemplate while duplicateTemplate keeps source size", async () => {
  const origSettings = useSettingsStore.getState().settings;
  const origTemplates = useOutputStore.getState().templates;
  const origActive = useOutputStore.getState().activeId;
  try {
    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, output: { ...DEFAULT_SETTINGS.output, defaultPageSize: "ansi-a" } },
    });
    const res = await conductor.dispatch("output.newTemplate", { name: "Blank Letter" });
    assert.equal(res.ok, true);
    const createdId = (res.result as { id: string }).id;
    const created = useOutputStore.getState().templates.find((t) => t.id === createdId)!;
    assert.equal(created.page.sizeId, "ansi-a");
    assert.equal(describe("output.newTemplate", res.result)?.kind, "message");

    // Explicit pageSize overrides the default setting
    const over = await conductor.dispatch("output.newTemplate", { name: "Board Slide", pageSize: "slide-16-9" });
    assert.equal(over.ok, true);
    const slideId = (over.result as { id: string }).id;
    assert.equal(useOutputStore.getState().templates.find((t) => t.id === slideId)!.page.sizeId, "slide-16-9");

    // Duplicating keeps the source template's own size (A3 on shipped report family), not defaultPageSize
    const shippedReport = shippedTemplates()[0]!;
    const dup = await conductor.dispatch("output.duplicateTemplate", {
      templateId: shippedReport.id,
      name: "Copied Report",
    });
    assert.equal(dup.ok, true);
    const dupId = (dup.result as { id: string }).id;
    assert.equal(useOutputStore.getState().templates.find((t) => t.id === dupId)!.page.sizeId, shippedReport.page.sizeId);
  } finally {
    useSettingsStore.setState({ settings: origSettings });
    useOutputStore.setState({ templates: origTemplates, activeId: origActive });
  }
});

test("developer.verboseLogging gates action diagnostic capture and developer.diagnostics", async () => {
  const origSettings = useSettingsStore.getState().settings;
  clearDiagnostics();
  try {
    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, developer: { verboseLogging: false } },
    });
    await conductor.dispatch("calendar.listLibrary", {});
    assert.equal(getDiagnostics().length, 0, "off records nothing");

    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, developer: { verboseLogging: true } },
    });
    await conductor.dispatch("calendar.listLibrary", {});
    assert.ok(getDiagnostics().some((e) => e.name === "calendar.listLibrary" && e.ok));

    const diag = await conductor.dispatch("developer.diagnostics", { clear: true });
    assert.equal(diag.ok, true);
    assert.ok((diag.result as { count: number }).count >= 1);
    assert.equal(describe("developer.diagnostics", diag.result)?.kind, "message");
    assert.equal(getDiagnostics().length, 0, "clear empties the buffer");
  } finally {
    clearDiagnostics();
    useSettingsStore.setState({ settings: origSettings });
  }
});

test("calendarLibraryStore and calendar.* actions save, apply (project & row), and remove safely", async () => {
  const origLib = useCalendarLibraryStore.getState().calendars;
  const origSheet = useSheetStore.getState().sheet;
  try {
    assert.deepEqual(parseCalendarLibrary("{bad json"), []);
    const parsed = parseCalendarLibrary(
      JSON.stringify([
        { id: "cal_6d", name: "Six-day site", workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"], hoursPerDay: 10 },
        { invalid: true },
      ]),
    );
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0]!.id, "cal_6d");

    useCalendarLibraryStore.setState({ calendars: [] });
    useSheetStore.getState().setSheet(createScheduleSheet("Library test"));
    useSheetStore.getState().setProjectCalendar({
      id: "cal_project",
      name: "Night Shift Site",
      workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
      hoursPerDay: 9,
    });

    const save = await conductor.dispatch("calendar.saveToLibrary", { name: "Company Six-Day" });
    assert.equal(save.ok, true);
    const savedId = (save.result as { id: string }).id;
    assert.equal(describe("calendar.saveToLibrary", save.result)?.kind, "message");

    const list = await conductor.dispatch("calendar.listLibrary", {});
    assert.equal(list.ok, true);
    assert.equal((list.result as { count: number }).count, 1);
    assert.equal(describe("calendar.listLibrary", list.result)?.kind, "message");

    // Apply onto another fresh sheet as a per-row calendar and as project calendar
    useSheetStore.getState().setSheet(createScheduleSheet("Fresh target"));
    const applyRow = await conductor.dispatch("calendar.applyFromLibrary", { id: savedId, target: "row" });
    assert.equal(applyRow.ok, true);
    assert.equal(useSheetStore.getState().sheet.schedule.calendars?.some((c) => c.name === "Company Six-Day"), true);
    assert.equal(describe("calendar.applyFromLibrary", applyRow.result)?.kind, "message");

    const applyProj = await conductor.dispatch("calendar.applyFromLibrary", { id: savedId, target: "project" });
    assert.equal(applyProj.ok, true);
    assert.equal(useSheetStore.getState().sheet.schedule.projectCalendar?.name, "Company Six-Day");

    const rem = await conductor.dispatch("calendar.removeFromLibrary", { id: savedId });
    assert.equal(rem.ok, true);
    assert.equal(useCalendarLibraryStore.getState().calendars.length, 0);
    assert.equal(describe("calendar.removeFromLibrary", rem.result)?.kind, "message");
  } finally {
    useCalendarLibraryStore.setState({ calendars: origLib });
    useSheetStore.getState().setSheet(origSheet);
  }
});
