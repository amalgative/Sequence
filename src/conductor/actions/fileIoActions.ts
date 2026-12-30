import { alias, NO_ARGS, register } from "./context";
import { z } from "zod";

let _implPromise: Promise<typeof import("../impl/fileIoHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/fileIoHandlers"));

register({
  name: "file.open",
  title: "Open…",
  summary: "Open a schedule",
  description: "Open a schedule. Opens .amsq, and .ammg written before the 2026-08-26 rename. Prompts for a file; does nothing if cancelled.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_file_open(),
});

register({
  name: "file.listRecent",
  title: "Open recent",
  summary: "Recently opened or saved schedules, most recent first",
  description:
    "Recently opened or saved schedules, most recent first. ⚠ In-memory only — the list does not survive a restart yet.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_file_listRecent(),
});

register({
  name: "file.openDemo",
  title: "Open the worked example",
  summary: "Open the demo programme — the one that used to load on every launch",
  description:
    "Open the worked example schedule. ⚠⚠ Until 2026-09-14 this WAS the startup state: every launch opened it and closing a document dropped you back into it. It is now a door you choose, reached from the start screen, so the worked example is available without being what you land on. ⚠ It replaces the current sheet like `file.new` does.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_file_openDemo(),
});

const _p_file_openRecent = z.object({ path: z.string() });
export type P_file_openRecent = z.infer<typeof _p_file_openRecent>;
register({
  name: "file.openRecent",
  title: "Open a recent schedule",
  summary: "Open a remembered path with no dialog, from the recent list",
  description:
    "Open a remembered path with no dialog. On the web the \"path\" is a kept File System Access handle's key (Chrome and Edge), and the browser may ask permission first; a plain path is refused there rather than quietly showing a file picker. A path that has moved is forgotten instead of failing forever.",
  kind: "mutate",
  params: _p_file_openRecent,
  handler: async (args) => (await _impl()).h_file_openRecent(args),
});

const _p_file_forgetRecent = z.object({ path: z.string().optional().describe("Omit to clear the whole list") });
export type P_file_forgetRecent = z.infer<typeof _p_file_forgetRecent>;
register({
  name: "file.forgetRecent",
  title: "Clear recent files",
  summary: "Empty the recent-files list",
  description: "Empty the recent-files list. Touches no file on disk.",
  kind: "mutate",
  params: _p_file_forgetRecent,
  handler: async (args) => (await _impl()).h_file_forgetRecent(args),
});

register({
  name: "file.save",
  title: "Save",
  summary: "Save to the current path, or prompt for one if this has never been saved",
  description: "Save to the current path, or prompt for one if this has never been saved.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_file_save(),
});

register({
  name: "file.saveAs",
  title: "Save as…",
  summary: "Save to a new path, which becomes the current one",
  description: "Save to a new path, which becomes the current one.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_file_saveAs(),
});

const _p_file_exportCsv = z
    .object({
      columnIds: z.array(z.string()).optional().describe("Omit for every column not hidden, plus Splits whenever a task is paused"),
      wbs: z.boolean().optional().describe("The WBS code column. Default true."),
    })
    .strict();
export type P_file_exportCsv = z.infer<typeof _p_file_exportCsv>;
register({
  name: "file.exportCsv",
  title: "Export as CSV…",
  summary: "The grid as delimited text, flat, with a WBS code column carrying the hierarchy",
  description:
    "The grid as delimited text — flat, with a WBS code column carrying the hierarchy that CSV has nowhere else to put. Derived columns export their COMPUTED value, so the file agrees with the screen. ⚠ Values that would execute in a spreadsheet are made inert. Returns the text; it is the caller's to write.",
  kind: "read",
  params: _p_file_exportCsv,
  handler: async (args) => (await _impl()).h_file_exportCsv(args),
});

const _p_file_exportXlsx = z
    .object({
      columnIds: z.array(z.string()).optional().describe("Omit for every column not hidden, plus Splits whenever a task is paused"),
      allSheets: z.boolean().optional().describe("Export every sheet in the current project as tabs in one workbook"),
    })
    .strict();
export type P_file_exportXlsx = z.infer<typeof _p_file_exportXlsx>;
register({
  name: "file.exportXlsx",
  title: "Export as a spreadsheet…",
  summary: "The grid as a spreadsheet, with the hierarchy as real outline levels that group and collapse",
  description:
    "The grid as an .xlsx workbook — hierarchy as real OUTLINE LEVELS so the rows group and collapse as they do on screen, plus a WBS column for wherever grouping is lost. Pass `allSheets: true` to export every tab in a multi-sheet project into one workbook. The header row is frozen and bold. ⚠ NO FORMULAS: durations, dates and rollups are computed by the scheduling engine from logic and calendars, and there is no spreadsheet expression for them — a formula here would recalculate into disagreeing with the schedule. Values only. Returns the workbook base64-encoded, because it is bytes and JSON is not.",
  kind: "read",
  params: _p_file_exportXlsx,
  handler: async (args) => (await _impl()).h_file_exportXlsx(args),
});

const _p_file_exportScheduleXml = z
    .object({
      hoursPerDay: z
        .number()
        .positive()
        .optional()
        .describe("Working hours in a day. Default 8. Written into the file and used for durations and lag."),
    })
    .strict();
export type P_file_exportScheduleXml = z.infer<typeof _p_file_exportScheduleXml>;
register({
  name: "file.exportScheduleXml",
  title: "Export schedule XML…",
  summary: "The programme as schedule-interchange XML: hierarchy, logic with lag, constraints and progress",
  description:
    "The programme as a schedule-interchange XML export \u2014 hierarchy as OutlineLevel, logic with lag, constraints, actuals and percent complete. \u26a0 This is the first export that carries LOGIC rather than a table, so a competitor reads it as a schedule. Durations are written in HOURS and lag in TENTHS OF A MINUTE, which is what the format means regardless of how it is displayed. Calendars are not written, so every task carries the stated hours-per-day. Returns the text; it is the caller's to write. Returns the fidelity report.",
  kind: "read",
  params: _p_file_exportScheduleXml,
  handler: async (args) => (await _impl()).h_file_exportScheduleXml(args),
});

const _p_file_exportXer = z
    .object({
      hoursPerDay: z
        .number()
        .positive()
        .optional()
        .describe("Working hours in a day. Default 8. Every duration and lag in the file divides by it."),
    })
    .strict();
export type P_file_exportXer = z.infer<typeof _p_file_exportXer>;
register({
  name: "file.exportXer",
  title: "Export XER…",
  summary: "The programme as an XER file: WBS, activities, logic with lag and progress",
  description:
    "The programme as an XER export, the last unbuilt direction of the interchange promise. WBS from the row hierarchy, leaf rows as activities, all four relationship types with lag, and progress. \u26a0\u26a0 Durations and lag are written in HOURS, which is what the format means. \u26a0 A summary row becomes a WBS NODE, not an activity, because that is how the format models containment. \u26a0\u26a0 NOT YET OPENED IN A SCHEDULER THAT READS XER: this is written from the format's published description and validated against no real file, and the report says so. No project working-time calendar and no constraints \u2014 each is named in the report. The people the schedule assigns are written as resources with their assignments, and anyone with a calendar of their own gets it as a resource calendar, leave included. Returns the text; it is the caller's to write.",
  kind: "read",
  params: _p_file_exportXer,
  handler: async (args) => (await _impl()).h_file_exportXer(args),
});

const _p_file_exportIcs = z
    .object({
      scope: z.enum(["milestones", "all"]).optional().describe("Default `milestones`"),
    })
    .strict();
export type P_file_exportIcs = z.infer<typeof _p_file_exportIcs>;
register({
  name: "file.exportIcs",
  title: "Export a calendar file (ICS)…",
  summary: "Milestones and dated rows as a calendar file. It is a file, not a feed, so re-export after changes",
  description:
    "Milestones and dated rows as an iCalendar FILE. ⚠ A file, not a subscribable FEED — a feed is a URL the calendar re-fetches, and it needs published links. This is saved once and never updates itself, and saying so is the difference between a stale calendar and a lie. Milestones only by default; summaries are never exported, since they would duplicate their children's dates.",
  kind: "read",
  params: _p_file_exportIcs,
  handler: async (args) => (await _impl()).h_file_exportIcs(args),
});

const _p_schedule_publishCalendarFeed = z
    .object({
      scope: z.enum(["milestones", "all"]).optional().describe("Default `milestones`"),
      expiresInDays: z.number().int().positive().max(3650).optional(),
      refreshHours: z.number().int().positive().max(168).optional(),
    })
    .strict();
export type P_schedule_publishCalendarFeed = z.infer<typeof _p_schedule_publishCalendarFeed>;
register({
  name: "schedule.publishCalendarFeed",
  title: "Publish calendar feed (webcal / ICS)…",
  summary: "Create a subscribable webcal:// feed via the server, or an enhanced ICS feed locally",
  description:
    "Generates an iCalendar feed with METHOD:PUBLISH, X-WR-CALNAME, REFRESH-INTERVAL and X-PUBLISHED-TTL headers. When the collaboration server and admin token are configured, uploads the feed to /admin/links and returns both the HTTPS and webcal:// subscription URLs.",
  kind: "mutate",
  params: _p_schedule_publishCalendarFeed,
  handler: async (args) => (await _impl()).h_schedule_publishCalendarFeed(args),
});

register({
  name: "file.openImportWizard",
  title: "Import with preview…",
  summary: "Preview CSV, TSV, XLSX, Schedule XML, or XER structure before importing",
  description: "Opens the pre-import wizard to inspect rows, dependencies, resources, and warnings before committing an import.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_file_openImportWizard(),
});

const _p_file_previewImport = z.object({
    filename: z.string().min(1),
    base64: z.string().min(1),
  });
export type P_file_previewImport = z.infer<typeof _p_file_previewImport>;
register({
  name: "file.previewImport",
  title: "Inspect import file…",
  summary: "Inspect a CSV, TSV, XLSX, Schedule XML, or XER payload without modifying the open schedule",
  description: "Parses a base64-encoded schedule file cleanly to return sheet count, row count, dependency/resource counts, warnings, and sample rows.",
  kind: "read",
  params: _p_file_previewImport,
  handler: async (args) => (await _impl()).h_file_previewImport(args),
});

const _p_file_importDelimited = z.object({
    text: z.string().min(1).describe("The file contents"),
    sheetName: z.string().optional(),
  });
export type P_file_importDelimited = z.infer<typeof _p_file_importDelimited>;
register({
  name: "file.importDelimited",
  title: "Import CSV or TSV…",
  summary: "Import delimited text as a new schedule",
  description:
    "Import delimited text as a new schedule. Returns the fidelity report — what came across, what was approximated and what was dropped — which the caller should show before trusting the result.",
  kind: "mutate",
  params: _p_file_importDelimited,
  handler: async (args) => (await _impl()).h_file_importDelimited(args),
});

const _p_file_importXer = z.object({ base64: z.string().min(1).describe("The .xer file, base64-encoded") });
export type P_file_importXer = z.infer<typeof _p_file_importXer>;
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
  params: _p_file_importXer,
  handler: async (args) => (await _impl()).h_file_importXer(args),
});

const _p_file_importXlsx = z.object({
    base64: z.string().min(1).describe("The .xlsx file, base64-encoded"),
    sheetName: z.string().optional(),
    allSheets: z.boolean().optional().describe("Import all tabs when workbook has multiple sheets (default true)"),
  });
export type P_file_importXlsx = z.infer<typeof _p_file_importXlsx>;
register({
  name: "file.importXlsx",
  title: "Import a spreadsheet…",
  summary: "Import an .xlsx workbook as a new schedule, hierarchy included",
  description:
    "Import an .xlsx workbook as a new schedule. The first sheet is read; its outline levels become the row hierarchy, and column mapping and type inference are the same ones the delimited importer uses. \u26a0 The workbook arrives BASE64-ENCODED because it is bytes and JSON is not \u2014 the mirror of what `file.exportXlsx` returns. Formulas arrive as the value they last produced. Returns the fidelity report, which the caller should show before trusting the result.",
  kind: "mutate",
  params: _p_file_importXlsx,
  handler: async (args) => (await _impl()).h_file_importXlsx(args),
});

const _p_file_importProjectXlsx = z.object({
    base64: z.string().min(1).describe("The .xlsx file, base64-encoded"),
    sheetName: z.string().optional(),
  });
export type P_file_importProjectXlsx = z.infer<typeof _p_file_importProjectXlsx>;
register({
  name: "file.importProjectXlsx",
  title: "Import workbook (all sheets)…",
  summary: "Import every worksheet tab in an .xlsx file into project sheets",
  description:
    "Import every non-empty worksheet tab in a base64-encoded .xlsx workbook as project tabs, preserving hierarchy outline levels and reporting per-sheet fidelity.",
  kind: "mutate",
  params: _p_file_importProjectXlsx,
  handler: async (args) => (await _impl()).h_file_importProjectXlsx(args),
});

const _p_file_importScheduleXml = z.object({ xml: z.string().min(1) });
export type P_file_importScheduleXml = z.infer<typeof _p_file_importScheduleXml>;
register({
  name: "file.importScheduleXml",
  title: "Import schedule XML…",
  summary: "Import a schedule-interchange XML export: hierarchy, logic with lag, constraints and progress",
  description:
    "Import a schedule-interchange XML export: hierarchy, logic with lag, constraints and progress, and its resources with their assignments and their own calendars and leave. People join the resource pool — someone already in it with the same name and kind is taken to be the same person. Returns the fidelity report; the project's own calendar is reported as not carried.",
  kind: "mutate",
  params: _p_file_importScheduleXml,
  handler: async (args) => (await _impl()).h_file_importScheduleXml(args),
});

alias("file.importMsProject", "file.importScheduleXml");
alias("file.exportMsProject", "file.exportScheduleXml");
