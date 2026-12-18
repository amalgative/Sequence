import { NO_ARGS, register, store } from "./context";
import { z } from "zod";
import { type CellValue, type ColumnId, type RowId } from "../../model";
import { newId } from "../../model/ids";
import { DEFAULT_CALENDAR } from "../../engine/calendar/calendar";
import { useSheetStore } from "../../store/sheetStore";
import { useCollabStore } from "../../state/collabStore";
import { useSettingsStore } from "../../state/settingsStore";
import { HISTORY_LIMIT, useHistoryStore } from "../../state/historyStore";
import { cellsAt, deletedRow, recoverableRows, restorePoints, retentionCutoff } from "../../model/history";
import { HISTORY_EXPORT_FORMATS, filterHistory, toAuditJson, toCsv } from "../../model/historyExport";
import { clearDiagnostics, getDiagnostics } from "../../state/diagnosticsStore";
import { CALENDAR_APPLY_TARGETS, type ProjectCalendar } from "../../model/scheduleSettings";
import { useCalendarLibraryStore } from "../../state/calendarLibraryStore";
import { fromDayIndex } from "../../model/dates";
import type { CalendarExportRow } from "../../output/calendarPage";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

// ---------------------------------------------------------------------------
// §13.4 — restoring a row to a prior state
// ---------------------------------------------------------------------------

register({
  name: "history.restoreRow",
  title: "Restore this row to an earlier state",
  summary: "Put a row's cells back as they stood at a moment in its history",
  description:
    "Put a row's cells back as they stood at a moment in its history. ⚠ It REFUSES when the log does not reach back that far — restoring to a state that was never real would write a fiction into the schedule and record it as an edit somebody made. ⚠ Only cells are restored: a deleted row is not resurrected and a move is not undone. ⚠ The restore is itself an edit — it is recorded, it syncs, and one undo takes it back.",
  kind: "mutate",
  params: z
    .object({
      rowId: z.string().min(1),
      at: z.number().int().positive().describe("Epoch ms — a moment from `history.points`"),
    })
    .strict(),
  handler: ({ rowId, at }) => {
    const sheet = useSheetStore.getState().sheet;
    const row = sheet.rows.find((r) => r.id === rowId);
    if (!row) return { error: `No row ${rowId} on this sheet.` };

    const entries = useHistoryStore.getState().entries;
    const out = cellsAt(entries, rowId, at, row.cells);
    /**
     * ⚠ **The refusal is the feature.** A plausible-but-unverifiable row is the one
     * outcome §13.4 must not produce, and the message says what would fix it.
     *
     * ⚠ **The PANEL cannot reach this branch, and that is a property worth knowing
     * rather than a dead path.** Its buttons come from `restorePoints`, which
     * returns the timestamps of entries the log actually holds — so every point a
     * person can click has an entry at that moment and is reachable by
     * construction. This branch is for the AGENT surface, where an arbitrary `at`
     * can be supplied, and for a caller that keeps a timestamp while the log moves
     * on beneath it. Verified by driving the panel: every offered point restored.
     */
    if (!out.complete) {
      return {
        error:
          "This row's history does not reach back that far, so it cannot be restored to that moment. " +
          "The log is bounded and older entries may have been dropped or left in the file.",
        restored: false,
      };
    }
    if (out.undone === 0) return { restored: false, note: "That is already how this row stands." };

    // ⚠ Through `setCells`, so it is ONE undo step (§2.2), one diff to the room,
    // and one set of history entries — a restore is an ordinary edit, not a
    // privileged rewrite of the past.
    const writes = [...new Set([...Object.keys(row.cells), ...Object.keys(out.cells)])].map((columnId) => ({
      rowId: rowId as RowId,
      columnId: columnId as ColumnId,
      value: (out.cells[columnId] ?? null) as CellValue,
    }));
    useSheetStore.getState().setCells(writes);
    return { restored: true, changes: out.undone, at: new Date(at).toISOString() };
  },
});

register({
  name: "history.points",
  title: "When could this row be restored to?",
  summary: "The moments a row could be restored to, newest first",
  description:
    "The moments a row could be restored to, newest first. ⚠ One per distinct TIMESTAMP rather than per entry: a single commit stamps every entry alike, so a point per entry would offer identical choices and let somebody restore to the middle of one edit.",
  kind: "read",
  params: z.object({ rowId: z.string().min(1) }).strict(),
  handler: ({ rowId }) => ({
    points: restorePoints(useHistoryStore.getState().entries, rowId).map((at) => ({
      at,
      when: new Date(at).toISOString(),
    })),
  }),
});

register({
  name: "history.export",
  title: "Export the activity log…",
  summary: "Export the activity log as CSV, filtered by row, column, person or date",
  description:
    "Export the activity log as CSV, filterable by row, column, person and date range. ⚠ The file carries its own PROVENANCE — which record it came from, the window it covers, how many entries exist beyond it, the RETENTION WINDOW it was cut with (re-applied at the moment of export, and how many entries that window and the log's 5000-entry limit dropped), and that the 'who' is a name declared by a client rather than an identity this system verified. An export for a claim is read by somebody who was not there, and a spreadsheet of names with no provenance reads as more than it is. ⚠ Values that would execute in a spreadsheet are made inert.",
  kind: "read",
  params: z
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
    .strict(),
  handler: ({ format, includeAutomation, ...filter }) => {
    const sheet = useSheetStore.getState().sheet;
    /**
     * ⚠⚠ §13.4's retention window is re-applied AT THE EXPORT'S OWN MOMENT, before
     * anything is read. The log prunes on append, so a session left idle past the
     * window still holds entries the window has passed — and an export is exactly
     * the document that must not contain them while its header says it does not.
     */
    const exportedAt = Date.now();
    useHistoryStore.getState().retain(exportedAt);
    const h = useHistoryStore.getState();
    const collab = useCollabStore.getState();
    /**
     * ⚠ **The ROOM's record when connected, and it is labelled as such.** The two
     * logs are never merged (see `historyStore`), so an export has to pick one and
     * say which — an export that silently blended them would be the fuzzy merge
     * this product declined to build, delivered as a file somebody argues from.
     */
    const useRoom = collab.status === "live" && h.remote !== null;
    const source = useRoom ? h.remote!.entries : h.entries;
    const total = useRoom ? h.remote!.total : Math.max(h.fileTotal, h.entries.length);

    const rows = sheet.rows;
    const retention = {
      days: h.retentionDays,
      cutoff: retentionCutoff(exportedAt, h.retentionDays),
      droppedByAge: h.droppedByAge,
      droppedByCap: h.droppedByCap,
      ceiling: HISTORY_LIMIT,
    };
    const filtered = filterHistory(source, filter);
    const ctx = {
      source: (useRoom ? "room" : "local") as "room" | "local",
      total,
      sheetName: sheet.name,
      exportedAt,
      retention,
      rowNumber: (rowId: string) => {
        const i = rows.findIndex((r) => r.id === rowId);
        return i === -1 ? null : i + 1;
      },
      columnName: (columnId: string) => sheet.columns.find((c) => c.id === columnId)?.name ?? columnId,
      filter,
    };
    const retentionOut = useRoom
      ? null
      : {
          days: retention.days,
          since: retention.cutoff === null ? null : new Date(retention.cutoff).toISOString(),
          droppedByAge: retention.droppedByAge,
          droppedByCap: retention.droppedByCap,
        };
    if (format === "json") {
      const include = includeAutomation !== false;
      const automationRuns = include ? (sheet.automationRuns ?? []) : [];
      const workflowRequests = include ? (sheet.workflowRequests ?? []) : [];
      const json = toAuditJson(filtered, ctx, { automationRuns, workflowRequests });
      return {
        format: "json",
        source: ctx.source,
        entries: filtered.length,
        of: total,
        automationRuns: automationRuns.length,
        workflowRequests: workflowRequests.length,
        retention: retentionOut,
        json,
      };
    }
    const csv = toCsv(filtered, ctx);
    return {
      source: ctx.source,
      entries: filtered.length,
      of: total,
      // ⚠ The window as data, for an agent — the CSV states it in prose. `null`
      // for the room's record, which this machine's window never touched.
      retention: retentionOut,
      csv,
    };
  },
});

register({
  name: "history.recoverable",
  title: "What deleted rows can be recovered?",
  summary: "Deleted rows that could still be put back, newest first",
  description:
    "Rows the activity log says were deleted and could be put back, newest first. ⚠ The RETENTION WINDOW is the log's own reach — a row is recoverable for exactly as long as its deletion entry survives, and no longer. ⚠ A row already back on the sheet is not listed: recovering it again would duplicate it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const rows = useSheetStore.getState().sheet.rows;
    const onSheet = new Set(rows.map((r) => String(r.id)));
    return {
      rows: recoverableRows(useHistoryStore.getState().entries, (id) => onSheet.has(id)).map((r) => ({
        rowId: r.rowId,
        deletedAt: new Date(r.at).toISOString(),
        deletedBy: r.author,
      })),
    };
  },
});

register({
  name: "history.recoverRow",
  title: "Recover a deleted row",
  summary: "Put a deleted row back with the values it held when it went",
  description:
    "Put a deleted row back with the values it held when it was deleted. ⚠ It REFUSES when the log no longer carries them — a row recovered without its values is not the row that was deleted, and returning an empty one under its old id would look like a successful recovery. ⚠ The row comes back at the END of the sheet, not at its old position: the rows around it have moved on, and guessing where it belonged would be a placement nobody chose.",
  kind: "mutate",
  params: z.object({ rowId: z.string().min(1) }).strict(),
  handler: ({ rowId }) => {
    const store = useSheetStore.getState();
    if (store.sheet.rows.some((r) => String(r.id) === rowId)) {
      return { error: "That row is already on this sheet.", recovered: false };
    }
    const found = deletedRow(useHistoryStore.getState().entries, rowId);
    if (!found) {
      return {
        error:
          "This row cannot be recovered: the activity log no longer carries the values it held. " +
          "A deleted row is recoverable for as long as the activity log keeps its deletion, and this one has passed out of it. Settings ▸ Advanced ▸ Data sets how long the log keeps changes.",
        recovered: false,
      };
    }

    /**
     * ⚠ **A NEW id, not the old one.** Re-using it would collide with the tombstone
     * the room holds for that id under LWW — the delete would win the race and the
     * recovered row would vanish again, in front of whoever recovered it. A recovery
     * is a new row carrying the old values, and the history says where they came
     * from.
     */
    const newRowId = store.addRow();
    store.setCells(
      Object.entries(found.cells).map(([columnId, value]) => ({
        rowId: newRowId,
        columnId: columnId as ColumnId,
        value: value as CellValue,
      })),
    );
    return {
      recovered: true,
      rowId: newRowId,
      from: rowId,
      deletedAt: new Date(found.at).toISOString(),
      note: "Recovered as a new row at the end of the sheet, with the values it held when deleted.",
    };
  },
});

register({
  name: "developer.diagnostics",
  title: "Diagnostics log",
  summary: "Read or clear recent verbose action diagnostics",
  description:
    "Return recent entries recorded while Settings ▸ Advanced ▸ Developer ▸ Verbose logging is enabled. Pass `clear: true` to empty the buffer.",
  kind: "read",
  params: z.object({ clear: z.boolean().optional().describe("When true, clear buffered diagnostics after reading") }),
  handler: ({ clear }) => {
    const verboseLogging = useSettingsStore.getState().settings.developer.verboseLogging;
    const entries = getDiagnostics();
    if (clear) clearDiagnostics();
    return { verboseLogging, count: entries.length, cleared: Boolean(clear), entries };
  },
});

register({
  name: "calendar.listLibrary",
  title: "List workspace calendar library",
  summary: "List working calendars saved in the shared workspace library",
  description:
    "Return all reusable working calendars saved in the workspace calendar library (`Settings ▸ Scheduling ▸ Calendars`).",
  kind: "read",
  params: z.object({}),
  handler: () => {
    const calendars = useCalendarLibraryStore.getState().calendars;
    return {
      count: calendars.length,
      calendars: calendars.map((c) => ({
        id: c.id,
        name: c.name,
        workdays: c.workdays,
        hoursPerDay: c.hoursPerDay ?? null,
        exceptions: c.exceptions?.length ?? 0,
      })),
    };
  },
});

register({
  name: "calendar.saveToLibrary",
  title: "Save calendar to workspace library",
  summary: "Save the sheet's project calendar or a named calendar to the workspace library",
  description:
    "Save a working calendar from the active sheet into the shared workspace calendar library so other programmes can reuse it. Defaults to the sheet's project calendar; pass `calendarId` to save a per-row calendar instead.",
  kind: "mutate",
  params: z.object({
    calendarId: z.string().optional().describe("Per-row calendar id on the active sheet; omit to save the project calendar"),
    name: z.string().min(1).optional().describe("Optional display name in the workspace library"),
  }),
  handler: ({ calendarId, name }) => {
    const s = store();
    let source: ProjectCalendar;
    if (calendarId) {
      const found = (s.sheet.schedule.calendars ?? []).find((c) => c.id === calendarId);
      if (!found) return { error: `No calendar on this sheet with id "${calendarId}".` };
      source = found;
    } else {
      const project = s.sheet.schedule.projectCalendar;
      source = project ?? {
        id: DEFAULT_CALENDAR.id,
        name: DEFAULT_CALENDAR.name,
        workdays: [...DEFAULT_CALENDAR.workdays],
        hoursPerDay: DEFAULT_CALENDAR.hoursPerDay,
      };
    }
    const lib = useCalendarLibraryStore.getState();
    const id = source.id === DEFAULT_CALENDAR.id && name ? newId("row").replace("row_", "cal_") : source.id;
    const saved: ProjectCalendar = {
      ...source,
      id,
      name: name ?? source.name,
    };
    lib.upsert(saved);
    return { saved: saved.name, id: saved.id, count: useCalendarLibraryStore.getState().calendars.length };
  },
});

register({
  name: "calendar.applyFromLibrary",
  title: "Apply calendar from workspace library",
  summary: "Apply a saved workspace calendar as the project calendar or a per-row calendar",
  description:
    "Copy a calendar from the workspace calendar library onto the active sheet — either as its project calendar (`target: \"project\"`, default) or into its named per-row calendars (`target: \"row\"`).",
  kind: "mutate",
  params: z.object({
    id: z.string().min(1).describe("Workspace calendar id to apply"),
    target: z.enum(CALENDAR_APPLY_TARGETS).default("project").describe("Apply as the sheet's project calendar or as a named per-row calendar"),
  }),
  handler: ({ id, target }) => {
    const cal = useCalendarLibraryStore.getState().calendars.find((c) => c.id === id);
    if (!cal) return { error: `No workspace calendar with id "${id}".` };
    const s = store();
    if (target === "project") {
      s.setProjectCalendar({ ...cal, id: s.sheet.schedule.projectCalendar?.id ?? DEFAULT_CALENDAR.id });
      const after = store();
      return {
        applied: cal.name,
        id: cal.id,
        target,
        projectFinish: after.derived?.projectFinish ?? null,
      };
    }
    const projectId = s.sheet.schedule.projectCalendar?.id ?? DEFAULT_CALENDAR.id;
    const rowId = cal.id === projectId ? `cal_${newId("row").slice(4)}` : cal.id;
    const existing = s.sheet.schedule.calendars ?? [];
    const entry: ProjectCalendar = { ...cal, id: rowId };
    const idx = existing.findIndex((c) => c.id === rowId);
    const next = idx >= 0 ? existing.map((c, i) => (i === idx ? entry : c)) : [...existing, entry];
    s.setCalendars(next);
    const after = store();
    return {
      applied: cal.name,
      id: rowId,
      target,
      projectFinish: after.derived?.projectFinish ?? null,
    };
  },
});

register({
  name: "calendar.removeFromLibrary",
  title: "Remove calendar from workspace library",
  summary: "Delete a saved working calendar from the shared workspace library",
  description:
    "Remove a saved working calendar from the workspace calendar library by `id`. Programmes that already applied a copy keep theirs.",
  kind: "mutate",
  params: z.object({ id: z.string().min(1).describe("Workspace calendar id to remove") }),
  handler: ({ id }) => {
    const lib = useCalendarLibraryStore.getState();
    const found = lib.calendars.find((c) => c.id === id);
    if (!found) return { error: `No workspace calendar with id "${id}".` };
    lib.remove(id);
    return { removed: found.name, id, count: useCalendarLibraryStore.getState().calendars.length };
  },
});

register({
  name: "calendar.exportLibraryJson",
  title: "Export workspace calendars (JSON)…",
  summary: "Serialize the workspace calendar library as JSON",
  description: "Exports every saved calendar in the workspace library as a portable JSON bundle.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const calendars = useCalendarLibraryStore.getState().calendars;
    return {
      filename: "amalgative-calendars.json",
      count: calendars.length,
      json: JSON.stringify({ calendars }, null, 2),
    };
  },
});

register({
  name: "calendar.importLibraryJson",
  title: "Import workspace calendars (JSON)…",
  summary: "Import working calendars from JSON into the shared workspace library",
  description: "Parses a workspace calendar JSON bundle and merges valid calendars into the workspace library.",
  kind: "mutate",
  params: z.object({
    json: z.string().min(1).describe("Calendar library JSON payload"),
    replace: z.boolean().default(false).describe("Overwrite existing calendars matching id or name"),
  }),
  handler: ({ json, replace }) => {
    const res = useCalendarLibraryStore.getState().importCalendars(json, { replace });
    if (res.error) return { error: res.error };
    return {
      imported: res.imported,
      skipped: res.skipped,
      count: useCalendarLibraryStore.getState().calendars.length,
    };
  },
});

register({
  name: "calendar.exportPdf",
  title: "Export calendar as PDF…",
  summary: "Print active schedule tasks and milestones from the Calendar view as a vector PDF",
  description:
    "Formats visible scheduled tasks and milestones ordered chronologically into a landscape PDF document (base64-encoded).",
  kind: "read",
  params: z.object({
    mode: z.enum(["month", "week", "agenda"]).optional(),
    anchor: z.string().optional(),
  }),
  handler: async ({ mode = "month", anchor }) => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    const titleColId = sheet.columns[0]?.id;
    const rows: CalendarExportRow[] = [];
    for (const r of sheet.rows) {
      const t = derived.tasks.get(r.id);
      if (!t || t.role === "summary") continue;
      rows.push({
        date: fromDayIndex(t.startDay),
        endDate: fromDayIndex(t.finishDay),
        name: String((titleColId ? r.cells[titleColId] : "") ?? "").trim() || "(Untitled)",
        critical: t.critical,
        milestone: t.role === "milestone",
      });
    }
    const [{ ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { calendarToPdfPages }, { pagesToPdf }] =
      await Promise.all([
        import("../../output/faceStore"),
        import("../../output/calendarPage"),
        import("../../output/pdf"),
      ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const effectiveAnchor = anchor ?? sheet.schedule.dataDate ?? sheet.schedule.projectStart ?? "2026-01-05";
    const pages = calendarToPdfPages({
      title: sheet.name || "Schedule",
      mode,
      anchor: effectiveAnchor,
      rows,
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
    });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    return { name: sheet.name, pages: pages.length, bytes: bytes.length, base64: toBase64(bytes) };
  },
});

register({
  name: "calendar.exportPng",
  title: "Export calendar as PNG…",
  summary: "Rasterise the active Calendar view page to a high-DPI PNG image for client decks",
  description:
    "Renders the first page of the active schedule's Calendar PDF layout to a PNG data URL. Needs the app running in a browser or webview; use calendar.exportPdf headless.",
  kind: "read",
  params: z.object({
    mode: z.enum(["month", "week", "agenda"]).optional(),
    anchor: z.string().optional(),
    scale: z.number().min(0.5).max(4).default(2),
  }),
  handler: async ({ mode = "month", anchor, scale }) => {
    if (typeof document === "undefined") {
      return { error: "PNG needs a canvas to rasterise into, so this one only works with the app running. Use calendar.exportPdf headless." };
    }
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    const titleColId = sheet.columns[0]?.id;
    const rows: CalendarExportRow[] = [];
    for (const r of sheet.rows) {
      const t = derived.tasks.get(r.id);
      if (!t || t.role === "summary") continue;
      rows.push({
        date: fromDayIndex(t.startDay),
        endDate: fromDayIndex(t.finishDay),
        name: String((titleColId ? r.cells[titleColId] : "") ?? "").trim() || "(Untitled)",
        critical: t.critical,
        milestone: t.role === "milestone",
      });
    }
    const [{ ensureFamilyLoaded, faceMeasurer, SHIPPED_FAMILY }, { calendarToPdfPages }, { pageToPng }] =
      await Promise.all([
        import("../../output/faceStore"),
        import("../../output/calendarPage"),
        import("../../output/png"),
      ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const effectiveAnchor = anchor ?? sheet.schedule.dataDate ?? sheet.schedule.projectStart ?? "2026-01-05";
    const pages = calendarToPdfPages({
      title: sheet.name || "Schedule",
      mode,
      anchor: effectiveAnchor,
      rows,
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
    });
    const firstPage = pages[0];
    if (!firstPage) return { error: "Calendar produced no pages to export." };
    const blob = await pageToPng(firstPage, { scale });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return {
      name: sheet.name,
      pages: pages.length,
      bytes: bytes.byteLength,
      dataUrl: `data:image/png;base64,${toBase64(bytes)}`,
    };
  },
});
