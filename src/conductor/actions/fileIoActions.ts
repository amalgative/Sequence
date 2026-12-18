import { alias, NO_ARGS, register, store } from "./context";
import { z } from "zod";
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

/** What an import did with the file's people, for the answer — nothing when it had none. */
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

/**
 * Run a store file operation and hand back its error, if it had one — CLEARED, because the
 * command's result reports it and `FileErrorBanner` would otherwise say it a second time.
 *
 * ⛔⛔ Found 2026-09-23: these handlers read `path` after the store call and never `ioError`, and
 * nothing else in the interface showed it. A failed Save therefore answered "Saved <file>." — the
 * path a failure leaves in place — and a failed Open answered nothing at all. The stale error from
 * an earlier failure is cleared first, so a success is never reported as the last failure.
 */
async function withFileError(run: () => Promise<void>): Promise<string | null> {
  store().clearIoError();
  await run();
  const err = store().ioError;
  if (err) store().clearIoError();
  return err;
}

register({
  name: "file.open",
  title: "Open…",
  summary: "Open a schedule",
  description: "Open a schedule. Opens .amsq, and .ammg written before the 2026-08-26 rename. Prompts for a file; does nothing if cancelled.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => {
    const err = await withFileError(() => store().openFile());
    return err ? { error: err } : { path: store().path };
  },
});

register({
  name: "file.listRecent",
  title: "Open recent",
  summary: "Recently opened or saved schedules, most recent first",
  description:
    "Recently opened or saved schedules, most recent first. ⚠ In-memory only — the list does not survive a restart yet.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    recent: useRecentFilesStore.getState().recent.map((r) => ({
      path: r.path,
      name: r.name,
      openedAt: new Date(r.openedAt).toISOString(),
    })),
  }),
});

register({
  name: "file.openDemo",
  title: "Open the worked example",
  summary: "Open the demo programme — the one that used to load on every launch",
  description:
    "Open the worked example schedule. ⚠⚠ Until 2026-09-14 this WAS the startup state: every launch opened it and closing a document dropped you back into it. It is now a door you choose, reached from the start screen, so the worked example is available without being what you land on. ⚠ It replaces the current sheet like `file.new` does.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    // ⚠ Through `setSheet`, which is the door that raises `documentOpen` — never by
    // assigning the sheet directly, or the start screen would stay up over it.
    store().setSheet(demoSheet());
    return { opened: "the worked example" };
  },
});

register({
  name: "file.openRecent",
  title: "Open a recent schedule",
  summary: "Open a remembered path with no dialog, from the recent list",
  description:
    "Open a remembered path with no dialog. On the web the \"path\" is a kept File System Access handle's key (Chrome and Edge), and the browser may ask permission first; a plain path is refused there rather than quietly showing a file picker. A path that has moved is forgotten instead of failing forever.",
  kind: "mutate",
  params: z.object({ path: z.string() }),
  handler: async ({ path }) => {
    const err = await withFileError(() => store().openRecent(path));
    return err ? { error: err } : { opened: store().path };
  },
});

register({
  name: "file.forgetRecent",
  title: "Clear recent files",
  summary: "Empty the recent-files list",
  description: "Empty the recent-files list. Touches no file on disk.",
  kind: "mutate",
  params: z.object({ path: z.string().optional().describe("Omit to clear the whole list") }),
  handler: ({ path }) => {
    const store2 = useRecentFilesStore.getState();
    if (path) store2.remove(path);
    else store2.clear();
    return { remaining: useRecentFilesStore.getState().recent.length };
  },
});

register({
  name: "file.save",
  title: "Save",
  summary: "Save to the current path, or prompt for one if this has never been saved",
  description: "Save to the current path, or prompt for one if this has never been saved.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => {
    const err = await withFileError(() => store().save());
    return err ? { error: err } : { path: store().path, dirty: store().dirty };
  },
});

register({
  name: "file.saveAs",
  title: "Save as…",
  summary: "Save to a new path, which becomes the current one",
  description: "Save to a new path, which becomes the current one.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => {
    const wasDirty = store().dirty;
    const err = await withFileError(() => store().saveAs());
    // ⚠ `dirty` too, so a cancelled Save As on a changed schedule is not reported as saved.
    return err ? { error: err } : { path: store().path, dirty: wasDirty && store().dirty };
  },
});

/**
 * §17.2 — "export is not a retention hostage; a customer who wants to leave can
 * take a working schedule with them". These two are the data half of that; §17's
 * interchange formats are `sequence.scheduleInterchange`, and **the export half
 * of that is no longer deferred** — Schedule XML (`file.exportScheduleXml`) and XER
 * (`file.exportXer`) both ship. **Import is what remains.**
 *
 * ⚠⚠ **NAMING TRAP, still live in the REGISTRY though no longer in the menu.**
 * The registry key `sequence.exportSchedule` is THIS — CSV, XLSX and ICS —
 * while `sequence.scheduleInterchange` is the OTHER feature, §17's interchange.
 * Grepping `exportSchedule` for this work lands on the wrong one.
 * ⚠ There WAS a menu action `file.exportSchedule` making the collision worse;
 * **its row was removed 2026-08-31** once `file.exportXer` shipped the
 * capability it stood for. See `ui/MenuBar.tsx`, which records why the matching
 * IMPORT row stays.
 *
 * ⚠ Both return TEXT rather than writing a file, like `history.export`: an
 * action an agent dispatches must not open a file chooser. The menu path saves
 * what comes back — see `ActionResult`'s saveable renderer.
 */
register({
  name: "file.exportCsv",
  title: "Export as CSV…",
  summary: "The grid as delimited text, flat, with a WBS code column carrying the hierarchy",
  description:
    "The grid as delimited text — flat, with a WBS code column carrying the hierarchy that CSV has nowhere else to put. Derived columns export their COMPUTED value, so the file agrees with the screen. ⚠ Values that would execute in a spreadsheet are made inert. Returns the text; it is the caller's to write.",
  kind: "read",
  params: z
    .object({
      columnIds: z.array(z.string()).optional().describe("Omit for every column not hidden, plus Splits whenever a task is paused"),
      wbs: z.boolean().optional().describe("The WBS code column. Default true."),
    })
    .strict(),
  handler: async ({ columnIds, wbs }) => {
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
  },
});

register({
  name: "file.exportXlsx",
  title: "Export as a spreadsheet…",
  summary: "The grid as a spreadsheet, with the hierarchy as real outline levels that group and collapse",
  description:
    "The grid as an .xlsx workbook — hierarchy as real OUTLINE LEVELS so the rows group and collapse as they do on screen, plus a WBS column for wherever grouping is lost. Pass `allSheets: true` to export every tab in a multi-sheet project into one workbook. The header row is frozen and bold. ⚠ NO FORMULAS: durations, dates and rollups are computed by the scheduling engine from logic and calendars, and there is no spreadsheet expression for them — a formula here would recalculate into disagreeing with the schedule. Values only. Returns the workbook base64-encoded, because it is bytes and JSON is not.",
  kind: "read",
  params: z
    .object({
      columnIds: z.array(z.string()).optional().describe("Omit for every column not hidden, plus Splits whenever a task is paused"),
      allSheets: z.boolean().optional().describe("Export every sheet in the current project as tabs in one workbook"),
    })
    .strict(),
  handler: async ({ columnIds, allSheets }) => {
    const { exportProjectXlsx, toScheduleXlsx } = await import("../../io/export/xlsx");
    const { sheet, sheets, derived, view } = store();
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
        return {
          sheet: s,
          compareBaselineId: s.id === sheet.id ? view.compareBaselineId : null,
          result: res,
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
        // §5.1's on-demand comparison reaches the EXPORTS (ruled 2026-08-22), so
        // the artefact carries the baseline the reader is actually looking at —
        // and the fidelity report names it, because an export read against a
        // non-primary baseline that does not say so misrepresents itself.
        compareBaselineId: view.compareBaselineId,
        result: derived ?? null,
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
  },
});

register({
  name: "file.exportScheduleXml",
  title: "Export schedule XML…",
  summary: "The programme as schedule-interchange XML: hierarchy, logic with lag, constraints and progress",
  description:
    "The programme as a schedule-interchange XML export \u2014 hierarchy as OutlineLevel, logic with lag, constraints, actuals and percent complete. \u26a0 This is the first export that carries LOGIC rather than a table, so a competitor reads it as a schedule. Durations are written in HOURS and lag in TENTHS OF A MINUTE, which is what the format means regardless of how it is displayed. Calendars are not written, so every task carries the stated hours-per-day. Returns the text; it is the caller's to write. Returns the fidelity report.",
  kind: "read",
  params: z
    .object({
      hoursPerDay: z
        .number()
        .positive()
        .optional()
        .describe("Working hours in a day. Default 8. Written into the file and used for durations and lag."),
    })
    .strict(),
  handler: async ({ hoursPerDay }) => {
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
  },
});

register({
  name: "file.exportXer",
  title: "Export XER…",
  summary: "The programme as an XER file: WBS, activities, logic with lag and progress",
  description:
    "The programme as an XER export, the last unbuilt direction of the interchange promise. WBS from the row hierarchy, leaf rows as activities, all four relationship types with lag, and progress. \u26a0\u26a0 Durations and lag are written in HOURS, which is what the format means. \u26a0 A summary row becomes a WBS NODE, not an activity, because that is how the format models containment. \u26a0\u26a0 NOT YET OPENED IN A SCHEDULER THAT READS XER: this is written from the format's published description and validated against no real file, and the report says so. No project working-time calendar and no constraints \u2014 each is named in the report. The people the schedule assigns are written as resources with their assignments, and anyone with a calendar of their own gets it as a resource calendar, leave included. Returns the text; it is the caller's to write.",
  kind: "read",
  params: z
    .object({
      hoursPerDay: z
        .number()
        .positive()
        .optional()
        .describe("Working hours in a day. Default 8. Every duration and lag in the file divides by it."),
    })
    .strict(),
  handler: async ({ hoursPerDay }) => {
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
  },
});

register({
  name: "file.exportIcs",
  title: "Export a calendar file (ICS)…",
  summary: "Milestones and dated rows as a calendar file. It is a file, not a feed, so re-export after changes",
  description:
    "Milestones and dated rows as an iCalendar FILE. ⚠ A file, not a subscribable FEED — a feed is a URL the calendar re-fetches, and it needs published links. This is saved once and never updates itself, and saying so is the difference between a stale calendar and a lie. Milestones only by default; summaries are never exported, since they would duplicate their children's dates.",
  kind: "read",
  params: z
    .object({
      scope: z.enum(["milestones", "all"]).optional().describe("Default `milestones`"),
    })
    .strict(),
  handler: async ({ scope }) => {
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
  },
});

register({
  name: "schedule.publishCalendarFeed",
  title: "Publish calendar feed (webcal / ICS)…",
  summary: "Create a subscribable webcal:// feed via the server, or an enhanced ICS feed locally",
  description:
    "Generates an iCalendar feed with METHOD:PUBLISH, X-WR-CALNAME, REFRESH-INTERVAL and X-PUBLISHED-TTL headers. When the collaboration server and admin token are configured, uploads the feed to /admin/links and returns both the HTTPS and webcal:// subscription URLs.",
  kind: "mutate",
  params: z
    .object({
      scope: z.enum(["milestones", "all"]).optional().describe("Default `milestones`"),
      expiresInDays: z.number().int().positive().max(3650).optional(),
      refreshHours: z.number().int().positive().max(168).optional(),
    })
    .strict(),
  handler: async ({ scope, expiresInDays, refreshHours }) => {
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
  },
});

register({
  name: "file.openImportWizard",
  title: "Import with preview…",
  summary: "Preview CSV, TSV, XLSX, Schedule XML, or XER structure before importing",
  description: "Opens the pre-import wizard to inspect rows, dependencies, resources, and warnings before committing an import.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    useImportWizardStore.getState().open();
    return { opened: true };
  },
});

register({
  name: "file.previewImport",
  title: "Inspect import file…",
  summary: "Inspect a CSV, TSV, XLSX, Schedule XML, or XER payload without modifying the open schedule",
  description: "Parses a base64-encoded schedule file cleanly to return sheet count, row count, dependency/resource counts, warnings, and sample rows.",
  kind: "read",
  params: z.object({
    filename: z.string().min(1),
    base64: z.string().min(1),
  }),
  handler: async ({ filename, base64 }) => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const { inspectImportFile } = await import("../../io/import/importPreview");
    return await inspectImportFile({ filename, bytes });
  },
});

register({
  name: "file.importDelimited",
  title: "Import CSV or TSV…",
  summary: "Import delimited text as a new schedule",
  description:
    "Import delimited text as a new schedule. Returns the fidelity report — what came across, what was approximated and what was dropped — which the caller should show before trusting the result.",
  kind: "mutate",
  params: z.object({
    text: z.string().min(1).describe("The file contents"),
    sheetName: z.string().optional(),
  }),
  handler: async ({ text, sheetName }) => {
    const { importDelimited } = await import("../../io/import/csv");
    const { sheet, report } = importDelimited(text, { sheetName });
    // ⚠ `replaceSheet`, not `setSheet`: an import is a new DOCUMENT, and
    // `setSheet` would carry the outgoing project's dates into it.
    store().replaceSheet(sheet);
    return { summary: summarize(report), report };
  },
});

register({
  name: "file.importXer",
  title: "Import an XER schedule…",
  summary: "Import an .xer file — WBS, activities, logic with lag, and progress",
  description:
    "Import an XER file, the last direction of the interchange promise. The WBS becomes the row hierarchy and activities hang off it; relationships carry all four types and their lag. \u26a0\u26a0 DURATIONS AND LAGS ARE HOURS IN THE FORMAT and are converted against the calendar each activity names through `clndr_id` \u2014 not against one number for the file. A calendar whose stated day length disagrees with its own shift pattern is REPORTED rather than resolved. \u26a0 The file's computed dates are NOT imported as authored values: the engine recalculates, and freezing them would hide the consequence of every later change. Actual dates and progress are carried. \u26a0\u26a0 Read the fidelity report before trusting the result \u2014 it names what was dropped, and it says which paths have never been read from a real export. Arrives BASE64-ENCODED because the format is commonly windows-1252, not UTF-8.",
  kind: "mutate",
  /**
   * ⚠⚠ **BASE64, not text — and that is about ENCODING, not size.** Real XER
   * exports are commonly **windows-1252**; every other importer here assumes
   * UTF-8. Measured: the bytes of `Béton "A"` decode correctly as windows-1252
   * and arrive as `B?ton ?A?` through UTF-8. Taking text would mean the shell had
   * already decoded it wrongly before this action ever saw it.
   */
  params: z.object({ base64: z.string().min(1).describe("The .xer file, base64-encoded") }),
  handler: async ({ base64 }) => {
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
  },
});

register({
  name: "file.importXlsx",
  title: "Import a spreadsheet…",
  summary: "Import an .xlsx workbook as a new schedule, hierarchy included",
  description:
    "Import an .xlsx workbook as a new schedule. The first sheet is read; its outline levels become the row hierarchy, and column mapping and type inference are the same ones the delimited importer uses. \u26a0 The workbook arrives BASE64-ENCODED because it is bytes and JSON is not \u2014 the mirror of what `file.exportXlsx` returns. Formulas arrive as the value they last produced. Returns the fidelity report, which the caller should show before trusting the result.",
  kind: "mutate",
  params: z.object({
    base64: z.string().min(1).describe("The .xlsx file, base64-encoded"),
    sheetName: z.string().optional(),
  }),
  handler: async ({ base64, sheetName }) => {
    // \u26a0 `atob` gives one character per byte; anything that treats the result
    // as text corrupts the archive before it is ever parsed.
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

    const { importXlsx } = await import("../../io/import/xlsx");
    const { sheet, report } = await importXlsx(bytes, { sheetName });
    // \u26a0 See `file.importDelimited` \u2014 an import is a new DOCUMENT, and
    // `setSheet` would carry the outgoing project's dates into it.
    store().replaceSheet(sheet);
    return { summary: summarize(report), report };
  },
});

register({
  name: "file.importProjectXlsx",
  title: "Import workbook (all sheets)…",
  summary: "Import every worksheet tab in an .xlsx file into project sheets",
  description:
    "Import every non-empty worksheet tab in a base64-encoded .xlsx workbook as project tabs, preserving hierarchy outline levels and reporting per-sheet fidelity.",
  kind: "mutate",
  params: z.object({
    base64: z.string().min(1).describe("The .xlsx file, base64-encoded"),
    sheetName: z.string().optional(),
  }),
  handler: async ({ base64, sheetName }) => {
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
  },
});

register({
  name: "file.importScheduleXml",
  title: "Import schedule XML…",
  summary: "Import a schedule-interchange XML export: hierarchy, logic with lag, constraints and progress",
  description:
    "Import a schedule-interchange XML export: hierarchy, logic with lag, constraints and progress, and its resources with their assignments and their own calendars and leave. People join the resource pool — someone already in it with the same name and kind is taken to be the same person. Returns the fidelity report; the project's own calendar is reported as not carried.",
  kind: "mutate",
  params: z.object({ xml: z.string().min(1) }),
  handler: async ({ xml }) => {
    const { importScheduleXml } = await import("../../io/import/scheduleXml");
    const { sheet, report, resources } = importScheduleXml(xml);
    const adopted = adoptImportedPeople(sheet, resources, useResourcePoolStore.getState().pool, (kind, name) =>
      useResourcePoolStore.getState().add(kind, name),
    );
    // ⚠ See `file.importDelimited` — a new document inherits no dates.
    store().replaceSheet(adopted.sheet);
    return { summary: summarize(report), report, ...peopleNote(adopted) };
  },
});

/**
 * ⚠ OLD NAMES, still working (decided 2026-10-10: renamed, with the old names kept as aliases). The Schedule XML pair were
 * named after the application that defined the format until 0.6.4; an action name is an API, so a
 * saved shortcut, a script or an agent's instructions using the old name still runs the action.
 * Neither appears in a menu, the palette or the MCP manifest — `conductor.alias`.
 */
alias("file.importMsProject", "file.importScheduleXml");
alias("file.exportMsProject", "file.exportScheduleXml");
