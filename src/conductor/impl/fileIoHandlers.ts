import { store } from "./handlerHelpers";
import { costOfFor } from "../../engine/cost";
import { enhanceIcsAsFeed } from "../../engine/calendarFeed";
import { demoSheet } from "../../model/factory";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useSecretsStore } from "../../state/secretsStore";
import { bytesToBase64, mintCalendarFeedLink, publishPreflight } from "../../sync/publish";
import { ReportBuilder, summarize } from "../../io/fidelity";
import { useRecentFilesStore } from "../../state/recentFilesStore";
import { adoptImportedPeople } from "../../io/import/importedPeople";
import { useImportWizardStore } from "../../state/importWizardStore";
import type * as _AT from "../actions/fileIoActions";

async function withFileError(run: () => Promise<void>): Promise<string | null> {
  store().clearIoError();
  await run();
  const err = store().ioError;
  if (err) store().clearIoError();
  return err;
}

function peopleNote(adopted: { matched: number; added: number }) {
  if (adopted.matched + adopted.added === 0) return {};
  return {
    people: {
      addedToPool: adopted.added,
      matchedInPool: adopted.matched,
      note: "People in the file joined the resource pool; anyone already there with the same name and kind was taken to be the same person.",
    },
  };
}

export const h_file_open = async () => {
    const err = await withFileError(() => store().openFile());
    return err ? { error: err } : { path: store().path };
  };
export const h_file_listRecent = () => ({
    recent: useRecentFilesStore.getState().recent.map((r) => ({
      path: r.path,
      name: r.name,
      openedAt: new Date(r.openedAt).toISOString(),
    })),
  });
export const h_file_openDemo = () => {
    // ⚠ Through `setSheet`, which is the door that raises `documentOpen` — never by
    // assigning the sheet directly, or the start screen would stay up over it.
    store().setSheet(demoSheet());
    return { opened: "the worked example" };
  };
export const h_file_openRecent: (args: _AT.P_file_openRecent) => unknown = async ({ path }) => {
    const err = await withFileError(() => store().openRecent(path));
    return err ? { error: err } : { opened: store().path };
  };
export const h_file_forgetRecent: (args: _AT.P_file_forgetRecent) => unknown = ({ path }) => {
    const store2 = useRecentFilesStore.getState();
    if (path) store2.remove(path);
    else store2.clear();
    return { remaining: useRecentFilesStore.getState().recent.length };
  };
export const h_file_save = async () => {
    const err = await withFileError(() => store().save());
    return err ? { error: err } : { path: store().path, dirty: store().dirty };
  };
export const h_file_saveAs = async () => {
    const wasDirty = store().dirty;
    const err = await withFileError(() => store().saveAs());
    // ⚠ `dirty` too, so a cancelled Save As on a changed schedule is not reported as saved.
    return err ? { error: err } : { path: store().path, dirty: wasDirty && store().dirty };
  };
export const h_file_exportCsv: (args: _AT.P_file_exportCsv) => unknown = async ({ columnIds, wbs }) => {
    const { toScheduleCsv } = await import("../../io/export/csv");
    const { sheet, derived } = store();
    const report = new ReportBuilder("CSV", "export");
    const text = toScheduleCsv({
      sheet,
      // §5.1's on-demand comparison reaches the EXPORTS (ruled 2026-08-22), so
      // the artefact carries the baseline the reader is actually looking at —
      // and the fidelity report names it, because an export read against a
      // non-primary baseline that does not say so misrepresents itself.
      compareBaselineId: store().view.compareBaselineId,
      result: derived ?? null,
      columnIds,
      wbs,
      costOf: (rowId) => costOfFor(sheet, derived, useResourcePoolStore.getState().pool)(rowId),
      // §7.3's Resources column reads through the pool — `plan.md` D21.
      pool: useResourcePoolStore.getState().pool,
      report,
    });
    const fidelity = report.build(sheet.rows.length);
    return {
      filename: `${sheet.name || "schedule"}.csv`,
      mime: "text/csv;charset=utf-8",
      artifact: "csv" as const,
      rows: sheet.rows.length,
      summary: summarize(fidelity),
      fidelity,
      text,
    };
  };
export const h_file_exportXlsx: (args: _AT.P_file_exportXlsx) => unknown = async ({ columnIds, allSheets }) => {
    const { exportProjectXlsx, toScheduleXlsx } = await import("../../io/export/xlsx");
    const { evaluateSheet } = await import("../../engine/formula/evaluate");
    const { sheet, sheets, derived, formulas, view } = store();
    const pool = useResourcePoolStore.getState().pool;
    const report = new ReportBuilder("XLSX", "export");
    const now = Date.now();
    let bytes: Uint8Array;
    let totalRows: number;

    if (allSheets) {
      const { scheduleSheet } = await import("../../engine/bridge");
      const rawList = sheets.length > 0 ? sheets : [sheet];
      const projectSheets = rawList.map((s) => (s.id === sheet.id ? sheet : s));
      const inputs = projectSheets.map((s) => {
        const res = s.id === sheet.id ? (derived ?? null) : (scheduleSheet(s) ?? null);
        const fRes = s.id === sheet.id ? (formulas ?? evaluateSheet(s, projectSheets)) : evaluateSheet(s, projectSheets);
        return {
          sheet: s,
          compareBaselineId: s.id === sheet.id ? view.compareBaselineId : null,
          result: res,
          formulas: fRes,
          projectSheets,
          columnIds,
          costOf: (rowId: string) => costOfFor(s, res, pool)(rowId),
          now,
          report,
        };
      });
      if (projectSheets.length > 1) report.carried("Worksheets", projectSheets.length);
      bytes = exportProjectXlsx(inputs, now);
      totalRows = projectSheets.reduce((sum, s) => sum + s.rows.length, 0);
    } else {
      bytes = toScheduleXlsx({
        sheet,
        compareBaselineId: view.compareBaselineId,
        result: derived ?? null,
        formulas: formulas ?? null,
        projectSheets: sheets,
        columnIds,
        costOf: (rowId) => costOfFor(sheet, derived, pool)(rowId),
        now,
        pool,
        report,
      });
      totalRows = sheet.rows.length;
    }

    const fidelity = report.build(totalRows);
    return {
      filename: `${sheet.name || "schedule"}.xlsx`,
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      artifact: "xlsx" as const,
      rows: totalRows,
      bytes: bytes.length,
      summary: summarize(fidelity),
      fidelity,
      // ⚠ Named so nobody mistakes it for text, as `output.exportPdf` does.
      base64: bytesToBase64(bytes),
    };
  };
export const h_file_exportScheduleXml: (args: _AT.P_file_exportScheduleXml) => unknown = async ({ hoursPerDay }) => {
    const { toScheduleXml } = await import("../../io/export/scheduleXml");
    const { sheet, derived } = store();
    const report = new ReportBuilder("Schedule XML", "export");
    const text = toScheduleXml({
      sheet,
      result: derived ?? null,
      hoursPerDay,
      now: Date.now(),
      // \u00a75.1's comparison reaches the exports, as it does for CSV and XLSX \u2014
      // the report names the baseline the reader is actually looking at.
      compareBaselineId: store().view.compareBaselineId,
      report,
      // Names the people the schedule assigns; their calendars come from the schedule itself.
      pool: useResourcePoolStore.getState().pool,
    });
    const fidelity = report.build(sheet.rows.length);
    return {
      filename: `${sheet.name || "schedule"}.xml`,
      mime: "application/xml;charset=utf-8",
      artifact: "schedulexml" as const,
      rows: sheet.rows.length,
      summary: summarize(fidelity),
      fidelity,
      text,
    };
  };
export const h_file_exportXer: (args: _AT.P_file_exportXer) => unknown = async ({ hoursPerDay }) => {
    const { toScheduleXer } = await import("../../io/export/xer");
    const { sheet, derived } = store();
    const report = new ReportBuilder("XER", "export");
    const text = toScheduleXer({
      sheet,
      result: derived ?? null,
      hoursPerDay,
      now: Date.now(),
      compareBaselineId: store().view.compareBaselineId,
      report,
      // Names the people the schedule assigns; their calendars come from the schedule itself.
      pool: useResourcePoolStore.getState().pool,
    });
    const fidelity = report.build(sheet.rows.length);
    return {
      filename: `${sheet.name || "schedule"}.xer`,
      mime: "text/plain;charset=utf-8",
      artifact: "xer" as const,
      rows: sheet.rows.length,
      summary: summarize(fidelity),
      fidelity,
      text,
    };
  };
export const h_file_exportIcs: (args: _AT.P_file_exportIcs) => unknown = async ({ scope }) => {
    const { toIcs } = await import("../../io/export/ics");
    const { sheet, derived } = store();
    const report = new ReportBuilder("iCalendar", "export", "events");
    const text = toIcs({ sheet, result: derived ?? null, now: Date.now(), scope, report });
    const events = (text.match(/BEGIN:VEVENT/g) ?? []).length;
    // ⚠ EVENTS, not `sheet.rows.length`. An ICS export is the one place where
    // "how many rows are in the sheet" is the wrong number: most rows are not
    // events, and reporting 400 for a file holding 9 milestones would misdescribe
    // the artifact in the line meant to describe it honestly.
    const fidelity = report.build(events);
    return {
      filename: `${sheet.name || "schedule"}.ics`,
      mime: "text/calendar;charset=utf-8",
      artifact: "ics" as const,
      events,
      summary: summarize(fidelity),
      fidelity,
      text,
    };
  };
export const h_schedule_publishCalendarFeed: (args: _AT.P_schedule_publishCalendarFeed) => unknown = async ({ scope, expiresInDays, refreshHours }) => {
    const { toIcs } = await import("../../io/export/ics");
    const { sheet, derived, recordCalendarFeed } = store();
    const report = new ReportBuilder("iCalendar", "export", "events");
    const rawIcs = toIcs({ sheet, result: derived ?? null, now: Date.now(), scope, report });
    const text = enhanceIcsAsFeed(rawIcs, {
      calendarName: sheet.name || "Amalgative Sequence",
      refreshHours,
    });
    const events = (text.match(/BEGIN:VEVENT/g) ?? []).length;
    const filename = `${sheet.name || "schedule"}-feed.ics`;
    const settings = useSettingsStore.getState().settings;
    const adminToken = useSecretsStore.getState().apiKeys["collab.adminToken"] ?? "";
    const deps = { serverUrl: settings.collab.serverUrl, adminToken };
    const pre = publishPreflight(deps);
    if ("error" in pre) {
      return {
        mode: "local" as const,
        filename,
        mime: "text/calendar;charset=utf-8",
        artifact: "ics" as const,
        events,
        text,
        note: pre.error,
      };
    }
    const now = Date.now();
    const expiresAt = expiresInDays ? now + expiresInDays * 86_400_000 : undefined;
    const minted = await mintCalendarFeedLink(deps, {
      capability: "viewSheet",
      targetId: sheet.id,
      ...(expiresAt ? { expiresAt } : {}),
      createdBy: settings.collab.identity || "unknown",
      contentType: "text/calendar",
      filename,
      renderedAt: now,
      bytesBase64: bytesToBase64(new TextEncoder().encode(text)),
    });
    if ("error" in minted) {
      return {
        mode: "local" as const,
        filename,
        mime: "text/calendar;charset=utf-8",
        artifact: "ics" as const,
        events,
        text,
        serverError: minted.error,
      };
    }
    recordCalendarFeed({
      id: minted.id,
      name: sheet.name || "Schedule",
      url: minted.url,
      webcalUrl: minted.webcalUrl,
      publishedAt: minted.renderedAt,
      eventCount: events,
    });
    return {
      mode: "feed" as const,
      id: minted.id,
      url: minted.url,
      webcalUrl: minted.webcalUrl,
      events,
      ...(expiresAt ? { expiresAt } : {}),
    };
  };
export const h_file_openImportWizard = () => {
    useImportWizardStore.getState().open();
    return { opened: true };
  };
export const h_file_previewImport: (args: _AT.P_file_previewImport) => unknown = async ({ filename, base64 }) => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const { inspectImportFile } = await import("../../io/import/importPreview");
    return await inspectImportFile({ filename, bytes });
  };
export const h_file_importDelimited: (args: _AT.P_file_importDelimited) => unknown = async ({ text, sheetName }) => {
    const { importDelimited } = await import("../../io/import/csv");
    const { sheet, report } = importDelimited(text, { sheetName });
    // ⚠ `replaceSheet`, not `setSheet`: an import is a new DOCUMENT, and
    // `setSheet` would carry the outgoing project's dates into it.
    store().replaceSheet(sheet);
    return { summary: summarize(report), report };
  };
export const h_file_importXer: (args: _AT.P_file_importXer) => unknown = async ({ base64 }) => {
    // ⚠ `atob` gives one character per byte — anything treating that as text
    // corrupts the file before it is parsed. Same shape as `file.importXlsx`.
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const text = new TextDecoder("windows-1252").decode(bytes);

    const { importXer } = await import("../../io/import/xer");
    const { sheet, report, resources } = importXer(text);
    const adopted = adoptImportedPeople(sheet, resources, useResourcePoolStore.getState().pool, (kind, name) =>
      useResourcePoolStore.getState().add(kind, name),
    );
    // ⚠ An import is a new DOCUMENT — `setSheet` would carry the outgoing
    // project's dates into it. See `file.importDelimited`.
    store().replaceSheet(adopted.sheet);
    return { summary: summarize(report), report, ...peopleNote(adopted) };
  };
export const h_file_importXlsx: (args: _AT.P_file_importXlsx) => unknown = async ({ base64, sheetName, allSheets }) => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

    const { importProjectXlsx, importXlsx, xlsxSheetCount } = await import("../../io/import/xlsx");
    if (allSheets !== false && (await xlsxSheetCount(bytes)) > 1) {
      const imported = await importProjectXlsx(bytes, { sheetName });
      store().openProject(imported.sheets, imported.sheets[0]?.id ?? null, {}, null);
      return {
        summary: summarize(imported.report),
        report: imported.report,
        importedSheets: imported.sheets.length,
        sheetNames: imported.sheetNames,
      };
    }
    const { sheet, report } = await importXlsx(bytes, { sheetName });
    store().replaceSheet(sheet);
    return { summary: summarize(report), report };
  };
export const h_file_importProjectXlsx: (args: _AT.P_file_importProjectXlsx) => unknown = async ({ base64, sheetName }) => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

    const { importProjectXlsx } = await import("../../io/import/xlsx");
    const imported = await importProjectXlsx(bytes, { sheetName });
    store().openProject(imported.sheets, imported.sheets[0]?.id ?? null, {}, null);
    return {
      summary: summarize(imported.report),
      report: imported.report,
      importedSheets: imported.sheets.length,
      sheetNames: imported.sheetNames,
    };
  };
export const h_file_importScheduleXml: (args: _AT.P_file_importScheduleXml) => unknown = async ({ xml }) => {
    const { importScheduleXml } = await import("../../io/import/scheduleXml");
    const { sheet, report, resources } = importScheduleXml(xml);
    const adopted = adoptImportedPeople(sheet, resources, useResourcePoolStore.getState().pool, (kind, name) =>
      useResourcePoolStore.getState().add(kind, name),
    );
    // ⚠ See `file.importDelimited` — a new document inherits no dates.
    store().replaceSheet(adopted.sheet);
    return { summary: summarize(report), report, ...peopleNote(adopted) };
  };
