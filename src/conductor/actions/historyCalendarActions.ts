import { NO_ARGS, register } from "./context";
import { z } from "zod";
import { HISTORY_EXPORT_FORMATS } from "../../model/historyExport";
import { CALENDAR_APPLY_TARGETS } from "../../model/scheduleSettings";

let _implPromise: Promise<typeof import("../impl/historyCalendarHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/historyCalendarHandlers"));

const _p_history_restoreRow = z
    .object({
      rowId: z.string().min(1),
      at: z.number().int().positive().describe("Epoch ms — a moment from `history.points`"),
    })
    .strict();
export type P_history_restoreRow = z.infer<typeof _p_history_restoreRow>;
register({
  name: "history.restoreRow",
  title: "Restore this row to an earlier state",
  summary: "Put a row's cells back as they stood at a moment in its history",
  description:
    "Put a row's cells back as they stood at a moment in its history. ⚠ It REFUSES when the log does not reach back that far — restoring to a state that was never real would write a fiction into the schedule and record it as an edit somebody made. ⚠ Only cells are restored: a deleted row is not resurrected and a move is not undone. ⚠ The restore is itself an edit — it is recorded, it syncs, and one undo takes it back.",
  kind: "mutate",
  params: _p_history_restoreRow,
  handler: async (args) => (await _impl()).h_history_restoreRow(args),
});

const _p_history_points = z.object({ rowId: z.string().min(1) }).strict();
export type P_history_points = z.infer<typeof _p_history_points>;
register({
  name: "history.points",
  title: "When could this row be restored to?",
  summary: "The moments a row could be restored to, newest first",
  description:
    "The moments a row could be restored to, newest first. ⚠ One per distinct TIMESTAMP rather than per entry: a single commit stamps every entry alike, so a point per entry would offer identical choices and let somebody restore to the middle of one edit.",
  kind: "read",
  params: _p_history_points,
  handler: async (args) => (await _impl()).h_history_points(args),
});

const _p_history_export = z
    .object({
      rowId: z.string().optional(),
      columnId: z.string().optional(),
      author: z.string().optional().describe("A person, not a session — 'ann@x', not 'ann@x#a1b2'"),
      kind: z
        .enum(["cell", "row", "rowDelete", "structure"])
        .optional()
        .describe("Which kinds of change. `structure` is sheet and permission changes."),
      from: z.number().int().positive().optional().describe("Epoch ms, inclusive"),
      to: z.number().int().positive().optional(),
      format: z.enum(HISTORY_EXPORT_FORMATS).optional().describe("Export format: csv (default) or json"),
      includeAutomation: z.boolean().optional().describe("Include automation runs and workflow requests in JSON export (default true)"),
    })
    .strict();
export type P_history_export = z.infer<typeof _p_history_export>;
register({
  name: "history.export",
  title: "Export the activity log…",
  summary: "Export the activity log as CSV, filtered by row, column, person or date",
  description:
    "Export the activity log as CSV, filterable by row, column, person and date range. ⚠ The file carries its own PROVENANCE — which record it came from, the window it covers, how many entries exist beyond it, the RETENTION WINDOW it was cut with (re-applied at the moment of export, and how many entries that window and the log's 5000-entry limit dropped), and that the 'who' is a name declared by a client rather than an identity this system verified. An export for a claim is read by somebody who was not there, and a spreadsheet of names with no provenance reads as more than it is. ⚠ Values that would execute in a spreadsheet are made inert.",
  kind: "read",
  params: _p_history_export,
  handler: async (args) => (await _impl()).h_history_export(args),
});

register({
  name: "history.recoverable",
  title: "What deleted rows can be recovered?",
  summary: "Deleted rows that could still be put back, newest first",
  description:
    "Rows the activity log says were deleted and could be put back, newest first. ⚠ The RETENTION WINDOW is the log's own reach — a row is recoverable for exactly as long as its deletion entry survives, and no longer. ⚠ A row already back on the sheet is not listed: recovering it again would duplicate it.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_history_recoverable(),
});

const _p_history_recoverRow = z.object({ rowId: z.string().min(1) }).strict();
export type P_history_recoverRow = z.infer<typeof _p_history_recoverRow>;
register({
  name: "history.recoverRow",
  title: "Recover a deleted row",
  summary: "Put a deleted row back with the values it held when it went",
  description:
    "Put a deleted row back with the values it held when it was deleted. ⚠ It REFUSES when the log no longer carries them — a row recovered without its values is not the row that was deleted, and returning an empty one under its old id would look like a successful recovery. ⚠ The row comes back at the END of the sheet, not at its old position: the rows around it have moved on, and guessing where it belonged would be a placement nobody chose.",
  kind: "mutate",
  params: _p_history_recoverRow,
  handler: async (args) => (await _impl()).h_history_recoverRow(args),
});

const _p_developer_diagnostics = z.object({ clear: z.boolean().optional().describe("When true, clear buffered diagnostics after reading") });
export type P_developer_diagnostics = z.infer<typeof _p_developer_diagnostics>;
register({
  name: "developer.diagnostics",
  title: "Diagnostics log",
  summary: "Read or clear recent verbose action diagnostics",
  description:
    "Return recent entries recorded while Settings ▸ Advanced ▸ Developer ▸ Verbose logging is enabled. Pass `clear: true` to empty the buffer.",
  kind: "read",
  params: _p_developer_diagnostics,
  handler: async (args) => (await _impl()).h_developer_diagnostics(args),
});

register({
  name: "calendar.listLibrary",
  title: "List workspace calendar library",
  summary: "List working calendars saved in the shared workspace library",
  description:
    "Return all reusable working calendars saved in the workspace calendar library (`Settings ▸ Scheduling ▸ Calendars`).",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_calendar_listLibrary(),
});

const _p_calendar_saveToLibrary = z.object({
    calendarId: z.string().optional().describe("Per-row calendar id on the active sheet; omit to save the project calendar"),
    name: z.string().min(1).optional().describe("Optional display name in the workspace library"),
  });
export type P_calendar_saveToLibrary = z.infer<typeof _p_calendar_saveToLibrary>;
register({
  name: "calendar.saveToLibrary",
  title: "Save calendar to workspace library",
  summary: "Save the sheet's project calendar or a named calendar to the workspace library",
  description:
    "Save a working calendar from the active sheet into the shared workspace calendar library so other programmes can reuse it. Defaults to the sheet's project calendar; pass `calendarId` to save a per-row calendar instead.",
  kind: "mutate",
  params: _p_calendar_saveToLibrary,
  handler: async (args) => (await _impl()).h_calendar_saveToLibrary(args),
});

const _p_calendar_applyFromLibrary = z.object({
    id: z.string().min(1).describe("Workspace calendar id to apply"),
    target: z.enum(CALENDAR_APPLY_TARGETS).default("project").describe("Apply as the sheet's project calendar or as a named per-row calendar"),
  });
export type P_calendar_applyFromLibrary = z.infer<typeof _p_calendar_applyFromLibrary>;
register({
  name: "calendar.applyFromLibrary",
  title: "Apply calendar from workspace library",
  summary: "Apply a saved workspace calendar as the project calendar or a per-row calendar",
  description:
    "Copy a calendar from the workspace calendar library onto the active sheet — either as its project calendar (`target: \"project\"`, default) or into its named per-row calendars (`target: \"row\"`).",
  kind: "mutate",
  params: _p_calendar_applyFromLibrary,
  handler: async (args) => (await _impl()).h_calendar_applyFromLibrary(args),
});

const _p_calendar_removeFromLibrary = z.object({ id: z.string().min(1).describe("Workspace calendar id to remove") });
export type P_calendar_removeFromLibrary = z.infer<typeof _p_calendar_removeFromLibrary>;
register({
  name: "calendar.removeFromLibrary",
  title: "Remove calendar from workspace library",
  summary: "Delete a saved working calendar from the shared workspace library",
  description:
    "Remove a saved working calendar from the workspace calendar library by `id`. Programmes that already applied a copy keep theirs.",
  kind: "mutate",
  params: _p_calendar_removeFromLibrary,
  handler: async (args) => (await _impl()).h_calendar_removeFromLibrary(args),
});

register({
  name: "calendar.exportLibraryJson",
  title: "Export workspace calendars (JSON)…",
  summary: "Serialize the workspace calendar library as JSON",
  description: "Exports every saved calendar in the workspace library as a portable JSON bundle.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_calendar_exportLibraryJson(),
});

const _p_calendar_importLibraryJson = z.object({
    json: z.string().min(1).describe("Calendar library JSON payload"),
    replace: z.boolean().default(false).describe("Overwrite existing calendars matching id or name"),
  });
export type P_calendar_importLibraryJson = z.infer<typeof _p_calendar_importLibraryJson>;
register({
  name: "calendar.importLibraryJson",
  title: "Import workspace calendars (JSON)…",
  summary: "Import working calendars from JSON into the shared workspace library",
  description: "Parses a workspace calendar JSON bundle and merges valid calendars into the workspace library.",
  kind: "mutate",
  params: _p_calendar_importLibraryJson,
  handler: async (args) => (await _impl()).h_calendar_importLibraryJson(args),
});

const _p_calendar_exportPdf = z.object({
    mode: z.enum(["month", "week", "agenda"]).optional(),
    anchor: z.string().optional(),
  });
export type P_calendar_exportPdf = z.infer<typeof _p_calendar_exportPdf>;
register({
  name: "calendar.exportPdf",
  title: "Export calendar as PDF…",
  summary: "Print active schedule tasks and milestones from the Calendar view as a vector PDF",
  description:
    "Formats visible scheduled tasks and milestones ordered chronologically into a landscape PDF document (base64-encoded).",
  kind: "read",
  params: _p_calendar_exportPdf,
  handler: async (args) => (await _impl()).h_calendar_exportPdf(args),
});

const _p_calendar_exportPng = z.object({
    mode: z.enum(["month", "week", "agenda"]).optional(),
    anchor: z.string().optional(),
    scale: z.number().min(0.5).max(4).default(2),
  });
export type P_calendar_exportPng = z.infer<typeof _p_calendar_exportPng>;
register({
  name: "calendar.exportPng",
  title: "Export calendar as PNG…",
  summary: "Rasterise the active Calendar view page to a high-DPI PNG image for client decks",
  description:
    "Renders the first page of the active schedule's Calendar PDF layout to a PNG data URL. Needs the app running in a browser or webview; use calendar.exportPdf headless.",
  kind: "read",
  params: _p_calendar_exportPng,
  handler: async (args) => (await _impl()).h_calendar_exportPng(args),
});
