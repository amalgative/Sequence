import { NO_ARGS, register } from "./context";
import { REPORT_MODES, REPORT_SUMMARY_FNS, ReportSourceSchema } from "../../model/report";
import { SNAPSHOT_KINDS } from "../../model/snapshot";
import { PACK_CADENCES, PACK_DELIVERY_MODES, PACK_PAGE_SIZES, PackScheduleSchema } from "../../model/pack";
import { z } from "zod";

const reportParams = z.object({
  id: z.string().optional().describe("Omit to create. Pass an existing report's id to replace it whole."),
  name: z.string().min(1),
  description: z.string().optional(),
  sources: z.array(ReportSourceSchema).min(1).optional().describe("Source sheets: thisSchedule, allProjectSheets, specific sheetIds, or sheet name pattern."),
  mode: z.enum(REPORT_MODES).optional().describe("'rows' queries task/row records across sources; 'sheetSummary' summarizes one row per source sheet."),
  columns: z.array(z.string()).optional().describe("Column NAMES, in order. Omit for every visible column."),
  filter: z
    .object({
      combinator: z.enum(["and", "or"]).optional(),
      conditions: z.array(z.object({ column: z.string(), op: z.string(), value: z.unknown().optional() })),
    })
    .optional(),
  groupBy: z.array(z.string()).optional().describe("Column names to group by, outermost first; each group carries subtotals."),
  sort: z.array(z.object({ column: z.string(), dir: z.enum(["asc", "desc"]) })).optional(),
  summaries: z
    .array(z.object({ column: z.string(), fn: z.enum(REPORT_SUMMARY_FNS) }))
    .optional()
    .describe("Summary rows: count, sum, average, min, max, earliest, latest, worst (a variance's or a float's bad end)."),
  includeSummaryRows: z.boolean().optional().describe("Also list rows that roll up children. Off by default — they would count the work twice."),
});

let _implPromise: Promise<typeof import("../impl/reportPackSnapshotHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/reportPackSnapshotHandlers"));

const _p_report_save = reportParams;
export type P_report_save = z.infer<typeof _p_report_save>;
register({
  name: "report.save",
  title: "Save a report…",
  summary: "Create or replace a saved report across one or more project sheets",
  description:
    "Create or replace a report — a saved query as rows across one or more project sheets, or a sheet summary (one row per sheet): chosen columns (by NAME), a filter, grouping with subtotals, sort, and summary rows. Saved with the schedule, one undo step. A filter naming a column missing from every source sheet refuses to run rather than widen.",
  kind: "mutate",
  params: _p_report_save,
  handler: async (args) => (await _impl()).h_report_save(args),
});

register({
  name: "report.list",
  title: "Reports…",
  summary: "The reports saved on this schedule",
  description: "The reports saved on this schedule, with what each one asks.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_report_list(),
});

const _p_report_run = z.object({ reportId: z.string() });
export type P_report_run = z.infer<typeof _p_report_run>;
register({
  name: "report.run",
  title: "Run a report",
  summary: "Run a saved report against the project sheets as they stand",
  description:
    "Run a saved report across its configured project sheet sources (rows or sheet summary) — calculated dates and floats included — and return its lines, group subtotals, summary rows, scope, and every column name that did not resolve.",
  kind: "read",
  params: _p_report_run,
  handler: async (args) => (await _impl()).h_report_run(args),
});

const _p_report_open = z.object({ reportId: z.string() });
export type P_report_open = z.infer<typeof _p_report_open>;
register({
  name: "report.open",
  title: "Open a report",
  summary: "Open a saved report on screen, editable in place",
  description:
    "Open a saved report on screen — its rows, subtotals and summary rows over the schedule as it is now, with cells editable where the grid's are. For the data itself, use report.run.",
  kind: "read",
  params: _p_report_open,
  handler: async (args) => (await _impl()).h_report_open(args),
});

const _p_report_delete = z.object({ reportId: z.string() });
export type P_report_delete = z.infer<typeof _p_report_delete>;
register({
  name: "report.delete",
  title: "Delete a report",
  summary: "Remove a saved report",
  description: "Remove a saved report. The schedule's rows and columns are untouched; one undo step brings it back.",
  kind: "mutate",
  params: _p_report_delete,
  handler: async (args) => (await _impl()).h_report_delete(args),
});

const _p_report_exportCsv = z.object({ reportId: z.string() });
export type P_report_exportCsv = z.infer<typeof _p_report_exportCsv>;
register({
  name: "report.exportCsv",
  title: "Export report as CSV…",
  summary: "Export a live saved report as RFC 4180 CSV",
  description: "Run a saved report against the current schedule and export its formatted rows and summary lines as CSV.",
  kind: "read",
  params: _p_report_exportCsv,
  handler: async (args) => (await _impl()).h_report_exportCsv(args),
});

const _p_report_exportXlsx = z.object({ reportId: z.string() });
export type P_report_exportXlsx = z.infer<typeof _p_report_exportXlsx>;
register({
  name: "report.exportXlsx",
  title: "Export report as XLSX…",
  summary: "Export a live saved report as a spreadsheet workbook (.xlsx)",
  description: "Run a saved report against the current schedule and export its rows, group subtotals, and summary rows as a spreadsheet workbook (.xlsx, base64-encoded).",
  kind: "read",
  params: _p_report_exportXlsx,
  handler: async (args) => (await _impl()).h_report_exportXlsx(args),
});

const _p_report_exportPdf = z.object({ reportId: z.string() });
export type P_report_exportPdf = z.infer<typeof _p_report_exportPdf>;
register({
  name: "report.exportPdf",
  title: "Export report as PDF…",
  summary: "Print a live saved report to a paginated vector PDF",
  description: "Run a saved report against the current schedule and plot it to a multi-page vector PDF (base64-encoded).",
  kind: "read",
  params: _p_report_exportPdf,
  handler: async (args) => (await _impl()).h_report_exportPdf(args),
});

const _p_report_exportJson = z.object({ reportId: z.string().optional() });
export type P_report_exportJson = z.infer<typeof _p_report_exportJson>;
register({
  name: "report.exportJson",
  title: "Export saved reports JSON",
  summary: "Serialize one or all saved reports on this schedule as portable JSON",
  description: "Export saved report definitions (or one report by reportId) as portable JSON.",
  kind: "read",
  params: _p_report_exportJson,
  handler: async (args) => (await _impl()).h_report_exportJson(args),
});

const _p_report_importJson = z.object({ json: z.string().min(1) });
export type P_report_importJson = z.infer<typeof _p_report_importJson>;
register({
  name: "report.importJson",
  title: "Import saved reports JSON",
  summary: "Validate and import saved report definitions from JSON onto this schedule",
  description: "Parse a JSON report export ({ reports: [...] }, an array, or a single report object) and save valid reports with fresh ids.",
  kind: "mutate",
  params: _p_report_importJson,
  handler: async (args) => (await _impl()).h_report_importJson(args),
});

const _p_dashboard_save = z.object({
    id: z.string().optional().describe("Omit to create. Pass an existing dashboard's id to replace it whole."),
    name: z.string().min(1),
    description: z.string().optional(),
    columns: z.number().int().min(1).max(4).optional(),
    widgets: z.array(z.record(z.string(), z.unknown())).describe("Each needs `kind`; see the description for the kinds. `id` is assigned when omitted."),
  });
export type P_dashboard_save = z.infer<typeof _p_dashboard_save>;
register({
  name: "dashboard.save",
  title: "Save a dashboard…",
  summary: "Create or replace a dashboard of widgets on this schedule",
  description:
    "Create or replace a dashboard: a grid of widgets — metric, chart (bar, column, stacked, line, area, pie, donut, scatter), sCurve, costSummary (budget at completion, the plan's total cost, planned value, earned value and actual cost at the data date — the figures cost.earnedValue reports), earnedValue (CPI and SPI, with the EAC and the programme's EAC formula named), resourceLoad (a heatmap of each resource's load by day, week or month against capacity, over-allocation in red with the figure — `unit`, and `resourceId` for one resource or null for all; the same reading as resource.load and levelling), report (an embedded saved report), gantt (a live Gantt through an output template), quality, shortcuts, text. Widgets read the schedule's work rows or a saved report's rows (`source.reportId`), columns by NAME. Saved with the schedule; one undo step. ⚠ This schedule only.",
  kind: "mutate",
  params: _p_dashboard_save,
  handler: async (args) => (await _impl()).h_dashboard_save(args),
});

register({
  name: "dashboard.list",
  title: "Dashboards…",
  summary: "The dashboards saved on this schedule",
  description: "The dashboards saved on this schedule, with their widgets' kinds.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_dashboard_list(),
});

const _p_dashboard_data = z.object({ dashboardId: z.string() });
export type P_dashboard_data = z.infer<typeof _p_dashboard_data>;
register({
  name: "dashboard.data",
  title: "Read a dashboard",
  summary: "Every widget's data, as the dashboard shows it now",
  description:
    "Every widget of a dashboard, computed against the schedule as it stands — the same numbers the screen and the printed page draw — each with the notes that say what it could not show. ⚠ Carries `scope`: this schedule only.",
  kind: "read",
  params: _p_dashboard_data,
  handler: async (args) => (await _impl()).h_dashboard_data(args),
});

const _p_dashboard_open = z.object({ dashboardId: z.string() });
export type P_dashboard_open = z.infer<typeof _p_dashboard_open>;
register({
  name: "dashboard.open",
  title: "Open a dashboard",
  summary: "Show a saved dashboard on screen",
  description: "Show a saved dashboard on screen. For its numbers, use dashboard.data.",
  kind: "read",
  params: _p_dashboard_open,
  handler: async (args) => (await _impl()).h_dashboard_open(args),
});

const _p_dashboard_exportPdf = z.object({ dashboardId: z.string() });
export type P_dashboard_exportPdf = z.infer<typeof _p_dashboard_exportPdf>;
register({
  name: "dashboard.exportPdf",
  title: "Export dashboard as PDF…",
  summary: "Print a dashboard to a vector PDF, on as many pages as it needs",
  description:
    "Print a dashboard to an A3-landscape vector PDF (rows that do not fit carry on to the next page), drawn by the plotter from the SAME widget data the screen shows (dashboard.data). Charts are redrawn as vectors; a Gantt widget is plotted through its output template; a text widget's web-address image is fetched and embedded (PNG or JPEG, up to 5 MB), and when it cannot be, the widget's printed note says why. Returns the PDF base64-encoded.",
  kind: "read",
  params: _p_dashboard_exportPdf,
  handler: async (args) => (await _impl()).h_dashboard_exportPdf(args),
});

const _p_dashboard_exportPptx = z.object({ dashboardId: z.string() });
export type P_dashboard_exportPptx = z.infer<typeof _p_dashboard_exportPptx>;
register({
  name: "dashboard.exportPptx",
  title: "Export dashboard as PPTX…",
  summary: "Export a dashboard to an editable PPTX slide deck, on as many slides as it needs",
  description:
    "Export a dashboard to an A3-landscape PPTX slide deck (overflow rows continue onto additional slides), drawn from the SAME widget data the screen shows (dashboard.data). Returns the PPTX base64-encoded.",
  kind: "read",
  params: _p_dashboard_exportPptx,
  handler: async (args) => (await _impl()).h_dashboard_exportPptx(args),
});

register({
  name: "view.dashboard",
  title: "Dashboard",
  summary: "Show or hide a dashboard — the first one on this schedule, or the Dashboards panel if there is none",
  description:
    "Toggle the dashboard view (`Mod+5`): closes the open dashboard, otherwise opens the first one saved on this schedule — or, when there is none yet, the Dashboards panel to write one.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_view_dashboard(),
});

const _p_dashboard_delete = z.object({ dashboardId: z.string() });
export type P_dashboard_delete = z.infer<typeof _p_dashboard_delete>;
register({
  name: "dashboard.delete",
  title: "Delete a dashboard",
  summary: "Remove a saved dashboard",
  description: "Remove a saved dashboard. The schedule is untouched; one undo step brings it back.",
  kind: "mutate",
  params: _p_dashboard_delete,
  handler: async (args) => (await _impl()).h_dashboard_delete(args),
});

const _p_dashboard_exportJson = z.object({ dashboardId: z.string().optional() });
export type P_dashboard_exportJson = z.infer<typeof _p_dashboard_exportJson>;
register({
  name: "dashboard.exportJson",
  title: "Export saved dashboards JSON",
  summary: "Serialize one or all saved dashboards on this schedule as portable JSON",
  description: "Export saved dashboard definitions (or one dashboard by dashboardId) as portable JSON.",
  kind: "read",
  params: _p_dashboard_exportJson,
  handler: async (args) => (await _impl()).h_dashboard_exportJson(args),
});

const _p_dashboard_importJson = z.object({ json: z.string().min(1) });
export type P_dashboard_importJson = z.infer<typeof _p_dashboard_importJson>;
register({
  name: "dashboard.importJson",
  title: "Import saved dashboards JSON",
  summary: "Validate and import saved dashboard definitions from JSON onto this schedule",
  description: "Parse a JSON dashboard export ({ dashboards: [...] }, an array, or a single dashboard object) and save valid dashboards with fresh ids.",
  kind: "mutate",
  params: _p_dashboard_importJson,
  handler: async (args) => (await _impl()).h_dashboard_importJson(args),
});

const _p_pack_save = z.object({
    id: z.string().optional().describe("Omit to create. Pass an existing pack's id to replace it whole."),
    name: z.string().min(1),
    title: z.string().optional(),
    subtitle: z.string().optional(),
    organisation: z.string().optional(),
    logo: z.string().nullable().optional(),
    accent: z.string().optional(),
    size: z.enum(PACK_PAGE_SIZES).optional(),
    cover: z.boolean().optional(),
    contents: z.boolean().optional(),
    schedule: PackScheduleSchema.optional(),
    parts: z.array(z.record(z.string(), z.unknown())).describe("Each needs `kind`; see the description. `id` is assigned when omitted."),
  });
export type P_pack_save = z.infer<typeof _p_pack_save>;
register({
  name: "pack.save",
  title: "Save a report pack…",
  summary: "Create or replace a report pack: cover, contents and an ordered list of parts",
  description:
    "Create or replace a pack — an ordered set of outputs produced as ONE document. Branding: title, subtitle, organisation, logo (data URL), accent colour, and the page size of the pack's own pages (" +
    PACK_PAGE_SIZES.join(", ") +
    "); `cover` and `contents` switch those pages on. Parts, in order, each with optional `title` and `appendix` (appendices print last, lettered): narrative {text}, programme {templateId}, milestones {templateId}, milestoneMap {mapId — a milestone map printed as it looks; omit for the first}, network {layoutStyle, criticalOnly, showSummaries}, moodboard {}, lookahead {weeks}, report {reportId}, dashboard {dashboardId}, sCurve {unit}, quality, changes (the change register — what moved since this pack was last produced). A programme or milestone part plots at ITS template's page size. Saved with the schedule; one undo step.",
  kind: "mutate",
  params: _p_pack_save,
  handler: async (args) => (await _impl()).h_pack_save(args),
});

register({
  name: "pack.list",
  title: "Report packs…",
  summary: "The report packs saved on this schedule",
  description: "The packs saved on this schedule, with their parts in print order, and how many times each has been produced.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_pack_list(),
});

const _p_pack_produce = z.object({ packId: z.string(), name: z.string().optional().describe("Omit for \"<name> #N, data date D\".") });
export type P_pack_produce = z.infer<typeof _p_pack_produce>;
register({
  name: "pack.produce",
  title: "Produce a report pack",
  summary: "Produce a pack as one document and freeze it, so it reprints identically",
  description:
    "Produce a pack from the schedule as it is now — cover, contents, every part, with section and page numbers running across the whole document — and FREEZE the finished pages as a snapshot (\"<name> #N, data date D\"). Reprinting it later (snapshot.export, pack.exportZip) gives the same pages, whatever changes in the schedule, its templates or the app. Returns the snapshot and each section's first page.",
  kind: "mutate",
  params: _p_pack_produce,
  handler: async (args) => (await _impl()).h_pack_produce(args),
});

const _p_pack_exportZip = z.object({ snapshotId: z.string() });
export type P_pack_exportZip = z.infer<typeof _p_pack_exportZip>;
register({
  name: "pack.exportZip",
  title: "Export a report pack as one file per part…",
  summary: "A produced pack as a ZIP, one PDF per section",
  description:
    "One file per component: a produced pack (a pack snapshot) as a ZIP holding one PDF per section, in print order (01 Cover.pdf, 02 Contents.pdf, 03 1 Programme.pdf …), from the FROZEN pages — page numbers are the whole pack's. Returns the ZIP base64-encoded.",
  kind: "read",
  params: _p_pack_exportZip,
  handler: async (args) => (await _impl()).h_pack_exportZip(args),
});

const _p_pack_exportPptx = z.object({ snapshotId: z.string() });
export type P_pack_exportPptx = z.infer<typeof _p_pack_exportPptx>;
register({
  name: "pack.exportPptx",
  title: "Export a report pack as PPTX…",
  summary: "Export a produced pack as an editable multi-slide presentation (.pptx)",
  description:
    "Export a produced pack (a pack snapshot) as an editable OOXML slide deck (.pptx) with native vector shapes, connectors, text boxes, and images — one slide per frozen page.",
  kind: "read",
  params: _p_pack_exportPptx,
  handler: async (args) => (await _impl()).h_pack_exportPptx(args),
});

const _p_pack_delete = z.object({ packId: z.string() });
export type P_pack_delete = z.infer<typeof _p_pack_delete>;
register({
  name: "pack.delete",
  title: "Delete a report pack",
  summary: "Remove a saved report pack — the packs it produced stay",
  description: "Remove a saved pack. Its produced packs (snapshots) are kept — they are the record of what was issued. One undo step brings it back.",
  kind: "mutate",
  params: _p_pack_delete,
  handler: async (args) => (await _impl()).h_pack_delete(args),
});

const _p_pack_setSchedule = z
    .object({
      packId: z.string(),
      enabled: z.boolean(),
      cadence: z.enum(PACK_CADENCES).optional(),
      dayOfWeek: z.number().int().min(0).max(6).optional(),
      dayOfMonth: z.number().int().min(1).max(28).optional(),
      timeUtc: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      recipients: z.array(z.string().min(1)).optional(),
      deliveryMode: z.enum(PACK_DELIVERY_MODES).optional(),
      webhookUrl: z.string().optional(),
    })
    .strict();
export type P_pack_setSchedule = z.infer<typeof _p_pack_setSchedule>;
register({
  name: "pack.setSchedule",
  title: "Configure scheduled report pack delivery",
  summary: "Enable, update, or pause recurring production and recipient schedule for a report pack",
  description:
    "Configures recurring delivery cadence (daily, weekly, fortnightly, monthly), weekday/monthday, UTC time, and recipient list on a saved report pack, computing the next due timestamp.",
  kind: "mutate",
  params: _p_pack_setSchedule,
  handler: async (args) => (await _impl()).h_pack_setSchedule(args),
});

const _p_pack_runDue = z
    .object({
      nowIso: z.string().optional(),
      packId: z.string().optional().describe("Optional single pack id to run immediately regardless of nextDueAt."),
    })
    .strict();
export type P_pack_runDue = z.infer<typeof _p_pack_runDue>;
register({
  name: "pack.runDue",
  title: "Run due scheduled report packs",
  summary: "Produce frozen snapshots for all enabled report packs that are due now",
  description:
    "Checks all report packs whose schedule is enabled and due at the current UTC time (or forces a named packId), produces each frozen pack snapshot, optionally POSTs webhook metadata, and advances lastDeliveredAt and nextDueAt.",
  kind: "mutate",
  params: _p_pack_runDue,
  handler: async (args) => (await _impl()).h_pack_runDue(args),
});

const _p_pack_exportJson = z.object({ packId: z.string().optional() });
export type P_pack_exportJson = z.infer<typeof _p_pack_exportJson>;
register({
  name: "pack.exportJson",
  title: "Export report packs JSON",
  summary: "Serialize one or all report pack definitions on this schedule as portable JSON",
  description: "Export report pack configurations (or one pack by packId) as portable JSON for reuse across projects.",
  kind: "read",
  params: _p_pack_exportJson,
  handler: async (args) => (await _impl()).h_pack_exportJson(args),
});

const _p_pack_importJson = z.object({ json: z.string().min(1) });
export type P_pack_importJson = z.infer<typeof _p_pack_importJson>;
register({
  name: "pack.importJson",
  title: "Import report packs JSON",
  summary: "Validate and import report pack definitions from JSON onto this schedule",
  description: "Parse a JSON report pack export ({ packs: [...] }, an array, or a single pack object) and save valid packs with fresh ids.",
  kind: "mutate",
  params: _p_pack_importJson,
  handler: async (args) => (await _impl()).h_pack_importJson(args),
});

const _p_snapshot_take = z.object({
    source: z.enum(SNAPSHOT_KINDS),
    id: z.string(),
    name: z.string().optional().describe("Omit for the default: \"<name> #N, data date D\"."),
  });
export type P_snapshot_take = z.infer<typeof _p_snapshot_take>;
register({
  name: "snapshot.take",
  title: "Take a snapshot",
  summary: "Freeze a report, dashboard or report pack as a dated, named, unchangeable record",
  description:
    "Freeze a report or dashboard as a snapshot — dated (the schedule's data date), numbered per source (#1, #2 …), named (default: \"<name> #N, data date D\") and immutable. It keeps what the report or dashboard SHOWED; opening it later never recalculates. Snapshots feed dashboards' trend arrows and the S-curve's earned/actual history. A `pack` source PRODUCES the pack and freezes its finished pages (the same as pack.produce).",
  kind: "mutate",
  params: _p_snapshot_take,
  handler: async (args) => (await _impl()).h_snapshot_take(args),
});

const _p_snapshot_list = z.object({ sourceId: z.string().optional() });
export type P_snapshot_list = z.infer<typeof _p_snapshot_list>;
register({
  name: "snapshot.list",
  title: "Snapshots…",
  summary: "The snapshots on this schedule, newest first",
  description: "The snapshots on this schedule, optionally of one report or dashboard, newest first.",
  kind: "read",
  params: _p_snapshot_list,
  handler: async (args) => (await _impl()).h_snapshot_list(args),
});

const _p_snapshot_read = z.object({ snapshotId: z.string() });
export type P_snapshot_read = z.infer<typeof _p_snapshot_read>;
register({
  name: "snapshot.read",
  title: "Read a snapshot",
  summary: "What a snapshot froze — its rows or widgets, exactly as they were",
  description: "What a snapshot froze, exactly as it was: a report's result or a dashboard's widget data. Never recalculated.",
  kind: "read",
  params: _p_snapshot_read,
  handler: async (args) => (await _impl()).h_snapshot_read(args),
});

const _p_snapshot_compare = z.object({ earlierId: z.string(), laterId: z.string() });
export type P_snapshot_compare = z.infer<typeof _p_snapshot_compare>;
register({
  name: "snapshot.compare",
  title: "Compare snapshots",
  summary: "What changed between two snapshots of the same report or dashboard",
  description:
    "Compare two snapshots of the SAME report or dashboard, earlier then later: rows added, removed and changed (by column NAME) and summary changes for a report; each widget's changed numbers for a dashboard. Compares what was frozen, never today's schedule.",
  kind: "read",
  params: _p_snapshot_compare,
  handler: async (args) => (await _impl()).h_snapshot_compare(args),
});

const _p_snapshot_open = z.object({ snapshotId: z.string() });
export type P_snapshot_open = z.infer<typeof _p_snapshot_open>;
register({
  name: "snapshot.open",
  title: "Open a snapshot",
  summary: "Show a frozen snapshot on screen",
  description: "Show a snapshot on screen, frozen — marked as a snapshot, with its date, and never recalculated.",
  kind: "read",
  params: _p_snapshot_open,
  handler: async (args) => (await _impl()).h_snapshot_open(args),
});

const _p_snapshot_export = z.object({ snapshotId: z.string() });
export type P_snapshot_export = z.infer<typeof _p_snapshot_export>;
register({
  name: "snapshot.export",
  title: "Export a snapshot…",
  summary: "Export a snapshot: a report as CSV, a dashboard as PDF",
  description:
    "Export a snapshot from what was FROZEN: a report snapshot as CSV (its rows as shown, then its summaries), a dashboard snapshot as a vector PDF drawn from its frozen widgets and Gantt pages.",
  kind: "read",
  params: _p_snapshot_export,
  handler: async (args) => (await _impl()).h_snapshot_export(args),
});

const _p_snapshot_delete = z.object({ snapshotId: z.string() });
export type P_snapshot_delete = z.infer<typeof _p_snapshot_delete>;
register({
  name: "snapshot.delete",
  title: "Delete a snapshot",
  summary: "Remove a snapshot — its number is never reused",
  description: "Remove a snapshot. One undo step brings it back; its number is never reused, so #15 after a deleted #14 still says a month is missing.",
  kind: "mutate",
  params: _p_snapshot_delete,
  handler: async (args) => (await _impl()).h_snapshot_delete(args),
});

const _p_view_setDefault = z.object({ viewId: z.string().nullable() });
export type P_view_setDefault = z.infer<typeof _p_view_setDefault>;
register({
  name: "view.setDefault",
  title: "Set as the sheet default",
  summary: "Which view a sheet opens on, or none",
  description:
    "A sheet's default view. Pass null to clear it. Per-role defaults need roles, which are Phase 4.",
  kind: "mutate",
  params: _p_view_setDefault,
  handler: async (args) => (await _impl()).h_view_setDefault(args),
});

const _p_view_exportPresentationDeck = z.object({
    format: z.enum(["pdf", "pptx"]).default("pdf"),
    slides: z.array(z.string()).optional(),
    title: z.string().optional(),
  });
export type P_view_exportPresentationDeck = z.infer<typeof _p_view_exportPresentationDeck>;
register({
  name: "view.exportPresentationDeck",
  title: "Export Client Presentation Deck",
  summary: "Compile the active Client Presentation Deck slides into a unified PDF or PPTX handout",
  description:
    "Renders cover page and enabled presentation deck views (Design Board, Schedule, Milestone Map, Dashboard) to a multi-page PDF or PPTX deck.",
  kind: "read",
  params: _p_view_exportPresentationDeck,
  handler: async (args) => (await _impl()).h_view_exportPresentationDeck(args),
});

const _p_view_exportClientHandout = z.object({
    title: z.string().optional(),
    includeMoodboard: z.boolean().optional().default(true),
    includeSchedule: z.boolean().optional().default(true),
    includeDashboard: z.boolean().optional().default(true),
  });
export type P_view_exportClientHandout = z.infer<typeof _p_view_exportClientHandout>;
register({
  name: "view.exportClientHandout",
  title: "Export Interactive HTML Client Handout",
  summary: "Compile a single offline HTML package with design board lightbox, KPIs, and timeline",
  description:
    "Builds a self-contained HTML5 client review document containing the branded cover header, interactive Design Board swatches and cards, Executive Dashboard KPIs, and embedded vector schedule timeline.",
  kind: "read",
  params: _p_view_exportClientHandout,
  handler: async (args) => (await _impl()).h_view_exportClientHandout(args),
});
