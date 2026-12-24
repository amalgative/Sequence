import { NO_ARGS, register, store } from "./context";
import { plotTemplate, readyPlotContext } from "./plotContext";
import { REPORT_MODES, REPORT_SUMMARY_FNS, ReportSchema, ReportSourceSchema } from "../../model/report";
import { type ReportResult } from "../../model/reportRun";
import { runProjectReport } from "../../engine/projectReport";
import { useCostCodeStore } from "../../state/costCodeStore";
import { useReportViewStore } from "../../state/reportViewStore";
import { useDashboardViewStore } from "../../state/dashboardViewStore";
import { DashboardSchema } from "../../model/dashboard";
import { dashboardData, type DashboardData } from "../../engine/dashboard";
import { dashboardInputsFor } from "../dashboardInputs";
import { SNAPSHOT_KINDS, SnapshotSchema, type Snapshot } from "../../model/snapshot";
import { PACK_CADENCES, PACK_DELIVERY_MODES, PACK_PAGE_SIZES, PackScheduleSchema, PackSchema, type Pack } from "../../model/pack";
import { buildPackDeliveryPayload, computeNextPackDue, deliverPackWebhook, dueScheduledPacks, validateWebhookUrl } from "../../engine/packSchedule";
import type { PackDeps, PackRowState } from "../pack";
import { compareDashboards, compareReports, defaultName, nextNumber, reportCsv, snapshotsOf } from "../../engine/snapshot";
import { useSnapshotViewStore } from "../../state/snapshotViewStore";
import type { PlottedPage } from "../../output/draw";
import { z } from "zod";
import { newId } from "../../model/ids";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { bytesToBase64 } from "../../sync/publish";

// ---------------------------------------------------------------------------
// §12.1 — reports
// ---------------------------------------------------------------------------

/**
 * ⛔ Scope, by the owner's ruling (2026-09-23): a report covers THIS schedule. `model/report.ts`
 * says why and how the sources list grows later; every result carries a `scope` sentence so no
 * reader mistakes one schedule's report for a portfolio's.
 */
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

register({
  name: "report.save",
  title: "Save a report…",
  summary: "Create or replace a saved report across one or more project sheets",
  description:
    "Create or replace a report — a saved query as rows across one or more project sheets, or a sheet summary (one row per sheet): chosen columns (by NAME), a filter, grouping with subtotals, sort, and summary rows. Saved with the schedule, one undo step. A filter naming a column missing from every source sheet refuses to run rather than widen.",
  kind: "mutate",
  params: reportParams,
  handler: (p) => {
    const existing = p.id ? (store().sheet.reports ?? []).find((r) => r.id === p.id) : undefined;
    if (p.id && !existing) return { error: `No report ${p.id} on this schedule.` };
    const parsed = ReportSchema.safeParse({
      id: existing?.id ?? newId("report"),
      name: p.name,
      ...(p.description !== undefined ? { description: p.description } : {}),
      ...(p.sources !== undefined ? { sources: p.sources } : {}),
      ...(p.mode !== undefined ? { mode: p.mode } : {}),
      columns: p.columns ?? [],
      filter: { combinator: p.filter?.combinator ?? "and", conditions: p.filter?.conditions ?? [] },
      groupBy: p.groupBy ?? [],
      sort: p.sort ?? [],
      summaries: p.summaries ?? [],
      includeSummaryRows: p.includeSummaryRows ?? false,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    });
    if (!parsed.success) {
      return { error: `That report is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "report"} — ${i.message}`).join("; ")}.` };
    }
    store().saveReport(parsed.data);
    return { saved: parsed.data.id, name: parsed.data.name, created: !existing };
  },
});

register({
  name: "report.list",
  title: "Reports…",
  summary: "The reports saved on this schedule",
  description: "The reports saved on this schedule, with what each one asks.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    reports: (store().sheet.reports ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description ?? null,
      mode: r.mode ?? "rows",
      sources: r.sources,
      columns: r.columns,
      filters: r.filter.conditions.length,
      groupBy: r.groupBy,
      summaries: r.summaries.map((x) => `${x.fn} of ${x.column}`),
    })),
  }),
});

register({
  name: "report.run",
  title: "Run a report",
  summary: "Run a saved report against the project sheets as they stand",
  description:
    "Run a saved report across its configured project sheet sources (rows or sheet summary) — calculated dates and floats included — and return its lines, group subtotals, summary rows, scope, and every column name that did not resolve.",
  kind: "read",
  params: z.object({ reportId: z.string() }),
  handler: ({ reportId }) => {
    const { sheet, sheets, derived } = store();
    const report = (sheet.reports ?? []).find((r) => r.id === reportId);
    if (!report) return { error: `No report ${reportId} on this schedule.` };
    const result = runProjectReport({
      activeSheet: sheet,
      sheets,
      report,
      activeDerived: derived,
      costCodes: useCostCodeStore.getState().codes,
    });
    return result.ok ? result : { error: result.error };
  },
});

register({
  name: "report.open",
  title: "Open a report",
  summary: "Open a saved report on screen, editable in place",
  description:
    "Open a saved report on screen — its rows, subtotals and summary rows over the schedule as it is now, with cells editable where the grid's are. For the data itself, use report.run.",
  kind: "read",
  params: z.object({ reportId: z.string() }),
  handler: ({ reportId }) => {
    const report = (store().sheet.reports ?? []).find((r) => r.id === reportId);
    if (!report) return { error: `No report ${reportId} on this schedule.` };
    useReportViewStore.getState().open(reportId);
    return { opened: "report", name: report.name };
  },
});

register({
  name: "report.delete",
  title: "Delete a report",
  summary: "Remove a saved report",
  description: "Remove a saved report. The schedule's rows and columns are untouched; one undo step brings it back.",
  kind: "mutate",
  params: z.object({ reportId: z.string() }),
  handler: ({ reportId }) => {
    const report = (store().sheet.reports ?? []).find((r) => r.id === reportId);
    if (!report) return { error: `No report ${reportId} on this schedule.` };
    store().deleteReport(reportId);
    return { deleted: reportId, name: report.name };
  },
});

function runReportForExport(reportId: string) {
  const { sheet, sheets, derived } = store();
  const report = (sheet.reports ?? []).find((r) => r.id === reportId);
  if (!report) return { error: `No report ${reportId} on this schedule.` as const };
  const result = runProjectReport({
    activeSheet: sheet,
    sheets,
    report,
    activeDerived: derived,
    costCodes: useCostCodeStore.getState().codes,
  });
  if (!result.ok) return { error: result.error };
  return { report, result };
}

register({
  name: "report.exportCsv",
  title: "Export report as CSV…",
  summary: "Export a live saved report as RFC 4180 CSV",
  description: "Run a saved report against the current schedule and export its formatted rows and summary lines as CSV.",
  kind: "read",
  params: z.object({ reportId: z.string() }),
  handler: ({ reportId }) => {
    const ran = runReportForExport(reportId);
    if ("error" in ran) return { error: ran.error };
    const csv = reportCsv(ran.result);
    return { name: ran.report.name, csv };
  },
});

register({
  name: "report.exportXlsx",
  title: "Export report as XLSX…",
  summary: "Export a live saved report as a spreadsheet workbook (.xlsx)",
  description: "Run a saved report against the current schedule and export its rows, group subtotals, and summary rows as a spreadsheet workbook (.xlsx, base64-encoded).",
  kind: "read",
  params: z.object({ reportId: z.string() }),
  handler: async ({ reportId }) => {
    const ran = runReportForExport(reportId);
    if ("error" in ran) return { error: ran.error };
    const { toReportXlsx } = await import("../../io/export/reportExport");
    const bytes = toReportXlsx(ran.report.name, ran.result, Date.now());
    return { name: ran.report.name, bytes: bytes.length, base64: bytesToBase64(bytes) };
  },
});

register({
  name: "report.exportPdf",
  title: "Export report as PDF…",
  summary: "Print a live saved report to a paginated vector PDF",
  description: "Run a saved report against the current schedule and plot it to a multi-page vector PDF (base64-encoded).",
  kind: "read",
  params: z.object({ reportId: z.string() }),
  handler: async ({ reportId }) => {
    const ran = runReportForExport(reportId);
    if ("error" in ran) return { error: ran.error };
    const [{ ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { reportToPdfPages }, { pagesToPdf }] =
      await Promise.all([
        import("../../output/faceStore"),
        import("../../output/reportTable"),
        import("../../output/pdf"),
      ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const pages = reportToPdfPages(ran.report.name, ran.result, {
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
    });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    return { name: ran.report.name, pages: pages.length, bytes: bytes.length, base64: bytesToBase64(bytes) };
  },
});

register({
  name: "report.exportJson",
  title: "Export saved reports JSON",
  summary: "Serialize one or all saved reports on this schedule as portable JSON",
  description: "Export saved report definitions (or one report by reportId) as portable JSON.",
  kind: "read",
  params: z.object({ reportId: z.string().optional() }),
  handler: ({ reportId }) => {
    const { sheet } = store();
    const list = reportId ? (sheet.reports ?? []).filter((r) => r.id === reportId) : (sheet.reports ?? []);
    if (reportId && list.length === 0) return { error: `No report ${reportId} on this schedule.` };
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    return {
      filename: `${stem}-reports.json`,
      json: JSON.stringify({ version: 1, reports: list }, null, 2),
      count: list.length,
    };
  },
});

register({
  name: "report.importJson",
  title: "Import saved reports JSON",
  summary: "Validate and import saved report definitions from JSON onto this schedule",
  description: "Parse a JSON report export ({ reports: [...] }, an array, or a single report object) and save valid reports with fresh ids.",
  kind: "mutate",
  params: z.object({ json: z.string().min(1) }),
  handler: ({ json }) => {
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(json);
    } catch (e) {
      return { error: `Invalid report JSON: ${e instanceof Error ? e.message : String(e)}` };
    }
    const items = Array.isArray(parsedRaw)
      ? parsedRaw
      : typeof parsedRaw === "object" && parsedRaw !== null && Array.isArray((parsedRaw as { reports?: unknown }).reports)
        ? (parsedRaw as { reports: unknown[] }).reports
        : [parsedRaw];
    let imported = 0;
    let skipped = 0;
    for (const item of items) {
      if (typeof item !== "object" || item === null) {
        skipped++;
        continue;
      }
      const res = ReportSchema.safeParse({
        ...(item as Record<string, unknown>),
        id: newId("report"),
      });
      if (res.success) {
        store().saveReport(res.data);
        imported++;
      } else {
        skipped++;
      }
    }
    return { imported, skipped };
  },
});

// ---------------------------------------------------------------------------
// §12.2 — dashboards
// ---------------------------------------------------------------------------

/**
 * ⛔ One schedule's dashboard (owner's scope ruling, 2026-09-23), all eight of §12.2's widgets. The
 * data comes from `engine/dashboard.ts` through `dashboardInputsFor` — the same inputs the screen
 * and the printed page use.
 */
register({
  name: "dashboard.save",
  title: "Save a dashboard…",
  summary: "Create or replace a dashboard of widgets on this schedule",
  description:
    "Create or replace a dashboard: a grid of widgets — metric, chart (bar, column, stacked, line, area, pie, donut, scatter), sCurve, costSummary (budget at completion, the plan's total cost, planned value, earned value and actual cost at the data date — the figures cost.earnedValue reports), earnedValue (CPI and SPI, with the EAC and the programme's EAC formula named), resourceLoad (a heatmap of each resource's load by day, week or month against capacity, over-allocation in red with the figure — `unit`, and `resourceId` for one resource or null for all; the same reading as resource.load and levelling), report (an embedded saved report), gantt (a live Gantt through an output template), quality, shortcuts, text. Widgets read the schedule's work rows or a saved report's rows (`source.reportId`), columns by NAME. Saved with the schedule; one undo step. ⚠ This schedule only.",
  kind: "mutate",
  params: z.object({
    id: z.string().optional().describe("Omit to create. Pass an existing dashboard's id to replace it whole."),
    name: z.string().min(1),
    description: z.string().optional(),
    columns: z.number().int().min(1).max(4).optional(),
    widgets: z.array(z.record(z.string(), z.unknown())).describe("Each needs `kind`; see the description for the kinds. `id` is assigned when omitted."),
  }),
  handler: (p) => {
    const existing = p.id ? (store().sheet.dashboards ?? []).find((d) => d.id === p.id) : undefined;
    if (p.id && !existing) return { error: `No dashboard ${p.id} on this schedule.` };
    const parsed = DashboardSchema.safeParse({
      id: existing?.id ?? newId("dashboard"),
      name: p.name,
      ...(p.description !== undefined ? { description: p.description } : {}),
      columns: p.columns ?? existing?.columns ?? 3,
      widgets: p.widgets.map((w: Record<string, unknown>) => ({ ...w, id: typeof w.id === "string" ? w.id : newId("widget") })),
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    });
    if (!parsed.success) {
      return { error: `That dashboard is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "dashboard"} — ${i.message}`).join("; ")}.` };
    }
    store().saveDashboard(parsed.data);
    return { saved: parsed.data.id, name: parsed.data.name, widgets: parsed.data.widgets.length, created: !existing };
  },
});

register({
  name: "dashboard.list",
  title: "Dashboards…",
  summary: "The dashboards saved on this schedule",
  description: "The dashboards saved on this schedule, with their widgets' kinds.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    dashboards: (store().sheet.dashboards ?? []).map((d) => ({ id: d.id, name: d.name, columns: d.columns, widgets: d.widgets.map((w) => w.kind) })),
  }),
});

register({
  name: "dashboard.data",
  title: "Read a dashboard",
  summary: "Every widget's data, as the dashboard shows it now",
  description:
    "Every widget of a dashboard, computed against the schedule as it stands — the same numbers the screen and the printed page draw — each with the notes that say what it could not show. ⚠ Carries `scope`: this schedule only.",
  kind: "read",
  params: z.object({ dashboardId: z.string() }),
  handler: ({ dashboardId }) => {
    const { sheet, derived, sheets } = store();
    const dashboard = (sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    return dashboardData(dashboard, dashboardInputsFor(sheet, derived, dashboard.id, sheets));
  },
});

register({
  name: "dashboard.open",
  title: "Open a dashboard",
  summary: "Show a saved dashboard on screen",
  description: "Show a saved dashboard on screen. For its numbers, use dashboard.data.",
  kind: "read",
  params: z.object({ dashboardId: z.string() }),
  handler: ({ dashboardId }) => {
    const dashboard = (store().sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    useDashboardViewStore.getState().open(dashboardId);
    return { opened: "dashboard", name: dashboard.name };
  },
});

async function buildDashboardPages(dashboardId: string) {
  const { sheet, derived, sheets } = store();
  const dashboard = (sheet.dashboards ?? []).find((d) => d.id === dashboardId);
  if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` as const };
  // ⚠ A text widget's web-address picture is FETCHED here and drawn as bytes: the PDF/PPTX writer
  // embeds only a data URL and silently dropped the address. When it cannot be fetched, the
  // widget's printed note says why (`widgetImages.ts`). The screen's data is not touched.
  const [{ withPrintableImages }, { plot }, { dashboardPages }, { faceMeasurer, SHIPPED_FAMILY }] = await Promise.all([
    import("../widgetImages"),
    import("../../output/plot"),
    import("../../output/dashboardPage"),
    import("../../output/faceStore"),
  ]);
  const data = await withPrintableImages(dashboardData(dashboard, dashboardInputsFor(sheet, derived, dashboard.id, sheets)));
  const gantt = new Map<string, PlottedPage>();
  for (const w of dashboard.widgets) {
    if (w.kind !== "gantt") continue;
    const ctx = await readyPlotContext(w.templateId ?? undefined);
    if ("error" in ctx) continue; // the page says "No Gantt could be plotted"
    const first = plot(ctx.input).pages[0];
    if (first) gantt.set(w.id, first);
  }
  const pages = dashboardPages({ data, family: SHIPPED_FAMILY, gantt, measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined });
  return { dashboard, pages };
}

function encodeBytesBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

register({
  name: "dashboard.exportPdf",
  title: "Export dashboard as PDF…",
  summary: "Print a dashboard to a vector PDF, on as many pages as it needs",
  description:
    "Print a dashboard to an A3-landscape vector PDF (rows that do not fit carry on to the next page), drawn by the plotter from the SAME widget data the screen shows (dashboard.data). Charts are redrawn as vectors; a Gantt widget is plotted through its output template; a text widget's web-address image is fetched and embedded (PNG or JPEG, up to 5 MB), and when it cannot be, the widget's printed note says why. Returns the PDF base64-encoded.",
  kind: "read",
  params: z.object({ dashboardId: z.string() }),
  handler: async ({ dashboardId }) => {
    const built = await buildDashboardPages(dashboardId);
    if ("error" in built) return { error: built.error };
    const [{ pagesToPdf }, { faceLibrary }] = await Promise.all([
      import("../../output/pdf"),
      import("../../output/faceStore"),
    ]);
    const bytes = pagesToPdf(built.pages, { library: faceLibrary() });
    return {
      template: built.dashboard.name,
      pages: built.pages.length,
      bytes: bytes.length,
      base64: encodeBytesBase64(bytes),
    };
  },
});

register({
  name: "dashboard.exportPptx",
  title: "Export dashboard as PPTX…",
  summary: "Export a dashboard to an editable PPTX slide deck, on as many slides as it needs",
  description:
    "Export a dashboard to an A3-landscape PPTX slide deck (overflow rows continue onto additional slides), drawn from the SAME widget data the screen shows (dashboard.data). Returns the PPTX base64-encoded.",
  kind: "read",
  params: z.object({ dashboardId: z.string() }),
  handler: async ({ dashboardId }) => {
    const built = await buildDashboardPages(dashboardId);
    if ("error" in built) return { error: built.error };
    const { pagesToPptx } = await import("../../output/pptx");
    const bytes = pagesToPptx(built.pages, { title: built.dashboard.name });
    return {
      template: built.dashboard.name,
      pages: built.pages.length,
      bytes: bytes.length,
      base64: encodeBytesBase64(bytes),
    };
  },
});

register({
  name: "view.dashboard",
  title: "Dashboard",
  summary: "Show or hide a dashboard — the first one on this schedule, or the Dashboards panel if there is none",
  description:
    "Toggle the dashboard view (`Mod+5`): closes the open dashboard, otherwise opens the first one saved on this schedule — or, when there is none yet, the Dashboards panel to write one.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const view = useDashboardViewStore.getState();
    if (view.openId) {
      view.close();
      return { closed: "dashboard" };
    }
    const first = (store().sheet.dashboards ?? [])[0];
    if (first) {
      view.open(first.id);
      return { opened: "dashboard", name: first.name };
    }
    view.open("__starter__");
    return { opened: "starter" };
  },
});

register({
  name: "dashboard.delete",
  title: "Delete a dashboard",
  summary: "Remove a saved dashboard",
  description: "Remove a saved dashboard. The schedule is untouched; one undo step brings it back.",
  kind: "mutate",
  params: z.object({ dashboardId: z.string() }),
  handler: ({ dashboardId }) => {
    const dashboard = (store().sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    store().deleteDashboard(dashboardId);
    return { deleted: dashboardId, name: dashboard.name };
  },
});

register({
  name: "dashboard.exportJson",
  title: "Export saved dashboards JSON",
  summary: "Serialize one or all saved dashboards on this schedule as portable JSON",
  description: "Export saved dashboard definitions (or one dashboard by dashboardId) as portable JSON.",
  kind: "read",
  params: z.object({ dashboardId: z.string().optional() }),
  handler: ({ dashboardId }) => {
    const { sheet } = store();
    const list = dashboardId ? (sheet.dashboards ?? []).filter((d) => d.id === dashboardId) : (sheet.dashboards ?? []);
    if (dashboardId && list.length === 0) return { error: `No dashboard ${dashboardId} on this schedule.` };
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    return {
      filename: `${stem}-dashboards.json`,
      json: JSON.stringify({ version: 1, dashboards: list }, null, 2),
      count: list.length,
    };
  },
});

register({
  name: "dashboard.importJson",
  title: "Import saved dashboards JSON",
  summary: "Validate and import saved dashboard definitions from JSON onto this schedule",
  description: "Parse a JSON dashboard export ({ dashboards: [...] }, an array, or a single dashboard object) and save valid dashboards with fresh ids.",
  kind: "mutate",
  params: z.object({ json: z.string().min(1) }),
  handler: ({ json }) => {
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(json);
    } catch (e) {
      return { error: `Invalid dashboard JSON: ${e instanceof Error ? e.message : String(e)}` };
    }
    const items = Array.isArray(parsedRaw)
      ? parsedRaw
      : typeof parsedRaw === "object" && parsedRaw !== null && Array.isArray((parsedRaw as { dashboards?: unknown }).dashboards)
        ? (parsedRaw as { dashboards: unknown[] }).dashboards
        : [parsedRaw];
    let imported = 0;
    let skipped = 0;
    for (const item of items) {
      if (typeof item !== "object" || item === null) {
        skipped++;
        continue;
      }
      const raw = item as Record<string, unknown>;
      const widgets = Array.isArray(raw.widgets)
        ? raw.widgets.map((w) =>
            typeof w === "object" && w !== null ? { ...(w as Record<string, unknown>), id: newId("widget") } : w,
          )
        : raw.widgets;
      const res = DashboardSchema.safeParse({
        ...raw,
        id: newId("dashboard"),
        ...(widgets !== undefined ? { widgets } : {}),
      });
      if (res.success) {
        store().saveDashboard(res.data);
        imported++;
      } else {
        skipped++;
      }
    }
    return { imported, skipped };
  },
});

// ---------------------------------------------------------------------------
// §12.10 — packs
// ---------------------------------------------------------------------------

/** What a pack snapshot holds: the finished pages, where each section starts, and the schedule it printed. */
interface PackContent {
  pages: PlottedPage[];
  sections: { number: string; title: string; kind: string; firstPage: number; pageCount: number }[];
  rows: PackRowState[];
  problems: string[];
}

async function pdfOf(pages: PlottedPage[]): Promise<{ pages: number; bytes: number; base64: string }> {
  const [{ pagesToPdf }, { faceLibrary }] = await Promise.all([
    import("../../output/pdf"),
    import("../../output/faceStore"),
  ]);
  const bytes = pagesToPdf(pages, { library: faceLibrary() });
  return { pages: pages.length, bytes: bytes.length, base64: bytesToBase64(bytes) };
}

/** The plotter as a pack drives it — `output.exportPdf`'s own path, with the rows and provenance a pack sets. */
const packPlot: PackDeps["plotPages"] = async (templateId, { sheet, snapshotName }) => {
  const ctx = await readyPlotContext(templateId ?? undefined);
  if ("error" in ctx) return { error: ctx.error ?? "The output template could not be readied." };
  const { plot } = await import("../../output/plot");
  return plot({ ...ctx.input, ...(sheet ? { sheet } : {}), snapshotName }).pages;
};

/**
 * §12.10 — produce a pack and FREEZE it (owner's ruling: the pages, not the data), as a §12.3
 * snapshot numbered with the pack's others. One click, and the snapshot is what reprints.
 */
async function takePackSnapshot(packId: string, name?: string): Promise<Record<string, unknown>> {
  const { sheet, sheets, derived } = store();
  const pack = (sheet.packs ?? []).find((p) => p.id === packId);
  if (!pack) return { error: `No pack ${packId} on this schedule.` };
  if (pack.parts.length === 0 && !pack.cover) return { error: `"${pack.name}" has nothing in it yet — add a part first.` };
  const dataDate = sheet.schedule.dataDate ?? null;
  const number = nextNumber(sheet.snapshots ?? [], pack.id);
  const snapshotName = name?.trim() || defaultName(pack.name, number, dataDate);
  const [{ ensureFamilyLoaded, faceMeasurer, SHIPPED_FAMILY }, { producePack }, { useStudioBrandStore }] = await Promise.all([
    import("../../output/faceStore"),
    import("../pack"),
    import("../../state/studioBrandStore"),
  ]);
  await ensureFamilyLoaded(SHIPPED_FAMILY);
  const brand = useStudioBrandStore.getState().brand;
  const effectivePack = {
    ...pack,
    organisation: pack.organisation.trim() || brand.firmName.trim(),
    logo: pack.logo || (brand.logoDataUrl.trim() || null),
    accent: pack.accent || brand.primaryAccent,
  };
  const produced = await producePack(effectivePack, snapshotName, { sheet, sheets, costCodes: useCostCodeStore.getState().codes, derived, plotPages: packPlot, family: SHIPPED_FAMILY, measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined, pool: useResourcePoolStore.getState().pool });
  const content: PackContent = { pages: produced.assembled.pages, sections: produced.assembled.sections, rows: produced.rows, problems: produced.problems };
  const snapshot: Snapshot = SnapshotSchema.parse({
    id: newId("snapshot"),
    kind: "pack",
    sourceId: pack.id,
    sourceName: pack.name,
    number,
    name: snapshotName,
    dataDate,
    takenAt: new Date().toISOString(),
    content,
  });
  store().addSnapshot(snapshot);
  return { taken: snapshot.id, name: snapshot.name, number, dataDate, pages: content.pages.length, sections: content.sections, problems: content.problems };
}

register({
  name: "pack.save",
  title: "Save a report pack…",
  summary: "Create or replace a report pack: cover, contents and an ordered list of parts",
  description:
    "Create or replace a pack — an ordered set of outputs produced as ONE document. Branding: title, subtitle, organisation, logo (data URL), accent colour, and the page size of the pack's own pages (" +
    PACK_PAGE_SIZES.join(", ") +
    "); `cover` and `contents` switch those pages on. Parts, in order, each with optional `title` and `appendix` (appendices print last, lettered): narrative {text}, programme {templateId}, milestones {templateId}, milestoneMap {mapId — a milestone map printed as it looks; omit for the first}, network {layoutStyle, criticalOnly, showSummaries}, moodboard {}, lookahead {weeks}, report {reportId}, dashboard {dashboardId}, sCurve {unit}, quality, changes (the change register — what moved since this pack was last produced). A programme or milestone part plots at ITS template's page size. Saved with the schedule; one undo step.",
  kind: "mutate",
  params: z.object({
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
  }),
  handler: (p) => {
    const existing = p.id ? (store().sheet.packs ?? []).find((x) => x.id === p.id) : undefined;
    if (p.id && !existing) return { error: `No pack ${p.id} on this schedule.` };
    const { id: _id, parts, ...fields } = p;
    const defined = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    const parsed = PackSchema.safeParse({
      ...(existing ?? {}),
      ...defined,
      id: existing?.id ?? newId("pack"),
      parts: parts.map((x: Record<string, unknown>) => ({ ...x, id: typeof x.id === "string" ? x.id : newId("packPart") })),
    });
    if (!parsed.success) {
      return { error: `That pack is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "pack"} — ${i.message}`).join("; ")}.` };
    }
    const unknown = packReferenceProblems(parsed.data);
    if (unknown.length) return { error: `That pack names things this schedule does not have: ${unknown.join("; ")}.` };
    store().savePack(parsed.data);
    return { saved: parsed.data.id, name: parsed.data.name, parts: parsed.data.parts.length, created: !existing };
  },
});

/** A part naming a report, dashboard or template that is not there — refused at save, not discovered at print. */
function packReferenceProblems(pack: Pack): string[] {
  const { sheet } = store();
  return pack.parts.flatMap((part, i) => {
    const at = `part ${i + 1} (${part.kind})`;
    // ⚠ An empty id is a part nobody finished filling in — said as that, not as "no report ".
    if (part.kind === "report" && !part.reportId) return [`${at}: choose which report it prints`];
    if (part.kind === "dashboard" && !part.dashboardId) return [`${at}: choose which dashboard it prints`];
    if (part.kind === "report" && !(sheet.reports ?? []).some((r) => r.id === part.reportId)) return [`${at}: no report ${part.reportId}`];
    if (part.kind === "dashboard" && !(sheet.dashboards ?? []).some((d) => d.id === part.dashboardId)) return [`${at}: no dashboard ${part.dashboardId}`];
    if ((part.kind === "programme" || part.kind === "milestones") && part.templateId && !plotTemplate(part.templateId)) return [`${at}: no output template ${part.templateId}`];
    if (part.kind === "milestoneMap" && part.mapId && !(sheet.milestoneMaps ?? []).some((m) => m.id === part.mapId)) return [`${at}: no milestone map ${part.mapId}`];
    return [];
  });
}

register({
  name: "pack.list",
  title: "Report packs…",
  summary: "The report packs saved on this schedule",
  description: "The packs saved on this schedule, with their parts in print order, and how many times each has been produced.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet } = store();
    return {
      packs: (sheet.packs ?? []).map((x) => ({
        id: x.id,
        name: x.name,
        parts: x.parts.map((part) => part.kind),
        produced: snapshotsOf(sheet.snapshots ?? [], x.id).length,
      })),
    };
  },
});

register({
  name: "pack.produce",
  title: "Produce a report pack",
  summary: "Produce a pack as one document and freeze it, so it reprints identically",
  description:
    "Produce a pack from the schedule as it is now — cover, contents, every part, with section and page numbers running across the whole document — and FREEZE the finished pages as a snapshot (\"<name> #N, data date D\"). Reprinting it later (snapshot.export, pack.exportZip) gives the same pages, whatever changes in the schedule, its templates or the app. Returns the snapshot and each section's first page.",
  kind: "mutate",
  params: z.object({ packId: z.string(), name: z.string().optional().describe("Omit for \"<name> #N, data date D\".") }),
  handler: ({ packId, name }) => takePackSnapshot(packId, name),
});

register({
  name: "pack.exportZip",
  title: "Export a report pack as one file per part…",
  summary: "A produced pack as a ZIP, one PDF per section",
  description:
    "One file per component: a produced pack (a pack snapshot) as a ZIP holding one PDF per section, in print order (01 Cover.pdf, 02 Contents.pdf, 03 1 Programme.pdf …), from the FROZEN pages — page numbers are the whole pack's. Returns the ZIP base64-encoded.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: async ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    if (s.kind !== "pack") return { error: `"${s.name}" is a ${s.kind} snapshot; only a produced pack exports one file per part.` };
    const c = s.content as PackContent;
    const [{ pagesToPdf }, { zipFiles }, { faceLibrary }] = await Promise.all([
      import("../../output/pdf"),
      import("../../output/zip"),
      import("../../output/faceStore"),
    ]);
    const safe = (t: string) => t.replace(/[\\/:*?"<>|]+/g, "-").trim() || "Section";
    const files = c.sections.map((sec, i) => ({
      // The cover is filed as "Cover" — its title is the pack's, which says nothing about which file it is.
      name: `${String(i + 1).padStart(2, "0")} ${safe(sec.kind === "cover" ? "Cover" : sec.number ? `${sec.number} ${sec.title}` : sec.title)}.pdf`,
      data: pagesToPdf(c.pages.slice(sec.firstPage - 1, sec.firstPage - 1 + sec.pageCount), { library: faceLibrary() }),
    }));
    // ⚠ The zip's dates are the snapshot's, never now: the same pack zips to the same bytes.
    const zip = zipFiles(files, new Date(s.takenAt));
    return { name: s.name, files: files.map((f) => f.name), bytes: zip.length, base64: bytesToBase64(zip) };
  },
});

register({
  name: "pack.exportPptx",
  title: "Export a report pack as PPTX…",
  summary: "Export a produced pack as an editable multi-slide presentation (.pptx)",
  description:
    "Export a produced pack (a pack snapshot) as an editable OOXML slide deck (.pptx) with native vector shapes, connectors, text boxes, and images — one slide per frozen page.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: async ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    if (s.kind !== "pack") return { error: `"${s.name}" is a ${s.kind} snapshot; only a produced pack exports to PPTX.` };
    const c = s.content as PackContent;
    const { pagesToPptx } = await import("../../output/pptx");
    const bytes = pagesToPptx(c.pages, { title: s.name, date: new Date(s.takenAt) });
    return { name: s.name, slides: c.pages.length, bytes: bytes.length, base64: bytesToBase64(bytes) };
  },
});

register({
  name: "pack.delete",
  title: "Delete a report pack",
  summary: "Remove a saved report pack — the packs it produced stay",
  description: "Remove a saved pack. Its produced packs (snapshots) are kept — they are the record of what was issued. One undo step brings it back.",
  kind: "mutate",
  params: z.object({ packId: z.string() }),
  handler: ({ packId }) => {
    const pack = (store().sheet.packs ?? []).find((x) => x.id === packId);
    if (!pack) return { error: `No pack ${packId} on this schedule.` };
    store().deletePack(packId);
    return { deleted: packId, name: pack.name };
  },
});

register({
  name: "pack.setSchedule",
  title: "Configure scheduled report pack delivery",
  summary: "Enable, update, or pause recurring production and recipient schedule for a report pack",
  description:
    "Configures recurring delivery cadence (daily, weekly, fortnightly, monthly), weekday/monthday, UTC time, and recipient list on a saved report pack, computing the next due timestamp.",
  kind: "mutate",
  params: z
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
    .strict(),
  handler: (p) => {
    const pack = (store().sheet.packs ?? []).find((x) => x.id === p.packId);
    if (!pack) return { error: `No pack ${p.packId} on this schedule.` };
    const deliveryMode = p.deliveryMode ?? pack.schedule?.deliveryMode ?? "local";
    const nextWebhookRaw = p.webhookUrl !== undefined ? p.webhookUrl.trim() : pack.schedule?.webhookUrl;
    if (deliveryMode === "webhook" || (nextWebhookRaw && nextWebhookRaw.length > 0)) {
      const checked = validateWebhookUrl(nextWebhookRaw ?? "");
      if (!checked.ok) return { error: checked.reason };
    }
    const nowIso = new Date().toISOString();
    const base = {
      enabled: p.enabled,
      cadence: p.cadence ?? pack.schedule?.cadence ?? "weekly",
      dayOfWeek: p.dayOfWeek ?? pack.schedule?.dayOfWeek ?? 1,
      dayOfMonth: p.dayOfMonth ?? pack.schedule?.dayOfMonth ?? 1,
      timeUtc: p.timeUtc ?? pack.schedule?.timeUtc ?? "08:00",
      recipients: p.recipients ?? pack.schedule?.recipients ?? [],
      deliveryMode,
      ...(nextWebhookRaw ? { webhookUrl: nextWebhookRaw } : {}),
      ...(pack.schedule?.lastDeliveredAt ? { lastDeliveredAt: pack.schedule.lastDeliveredAt } : {}),
    };
    const nextDueAt = base.enabled ? computeNextPackDue(base, nowIso) ?? undefined : undefined;
    const schedule = PackScheduleSchema.parse({
      ...base,
      ...(nextDueAt ? { nextDueAt } : {}),
    });
    const updated: Pack = { ...pack, schedule };
    store().savePack(updated);
    return {
      packId: pack.id,
      name: pack.name,
      enabled: schedule.enabled,
      cadence: schedule.cadence,
      deliveryMode: schedule.deliveryMode,
      webhookUrl: schedule.webhookUrl ?? null,
      nextDueAt: schedule.nextDueAt ?? null,
    };
  },
});

register({
  name: "pack.runDue",
  title: "Run due scheduled report packs",
  summary: "Produce frozen snapshots for all enabled report packs that are due now",
  description:
    "Checks all report packs whose schedule is enabled and due at the current UTC time (or forces a named packId), produces each frozen pack snapshot, optionally POSTs webhook metadata, and advances lastDeliveredAt and nextDueAt.",
  kind: "mutate",
  params: z
    .object({
      nowIso: z.string().optional(),
      packId: z.string().optional().describe("Optional single pack id to run immediately regardless of nextDueAt."),
    })
    .strict(),
  handler: async ({ nowIso, packId }) => {
    const now = nowIso ?? new Date().toISOString();
    const { sheet } = store();
    const packs = sheet.packs ?? [];
    const targets = packId ? packs.filter((x) => x.id === packId) : dueScheduledPacks(packs, now);
    if (packId && targets.length === 0) return { error: `No pack ${packId} on this schedule.` };
    const ran: {
      packId: string;
      name: string;
      taken?: unknown;
      nextDueAt: string | null;
      webhookStatus?: number;
      webhookError?: string;
      error?: string;
    }[] = [];
    for (const pack of targets) {
      const produced = await takePackSnapshot(pack.id);
      if (typeof produced.error === "string") {
        ran.push({ packId: pack.id, name: pack.name, nextDueAt: pack.schedule?.nextDueAt ?? null, error: produced.error });
        continue;
      }
      const nextDueAt = pack.schedule
        ? computeNextPackDue(pack.schedule, now)
        : null;
      let webhookStatus: number | undefined;
      let webhookError: string | undefined;
      if (pack.schedule?.deliveryMode === "webhook" && pack.schedule.webhookUrl && typeof produced.taken === "string") {
        const payload = buildPackDeliveryPayload({
          sheetId: String(sheet.id),
          sheetTitle: sheet.name,
          pack,
          producedAt: now,
          snapshotId: produced.taken,
          snapshotName: String(produced.name ?? pack.name),
          pages: typeof produced.pages === "number" ? produced.pages : 0,
          dataDate: typeof produced.dataDate === "string" ? produced.dataDate : null,
          problems: Array.isArray(produced.problems) ? (produced.problems as string[]) : [],
        });
        const delivery = await deliverPackWebhook(pack.schedule.webhookUrl, payload);
        if (delivery.ok) webhookStatus = delivery.status;
        else webhookError = delivery.error;
      }
      if (pack.schedule) {
        store().savePack({
          ...pack,
          schedule: {
            ...pack.schedule,
            lastDeliveredAt: now,
            ...(nextDueAt ? { nextDueAt } : {}),
          },
        });
      }
      ran.push({
        packId: pack.id,
        name: pack.name,
        taken: produced.taken,
        nextDueAt,
        ...(webhookStatus !== undefined ? { webhookStatus } : {}),
        ...(webhookError !== undefined ? { webhookError } : {}),
      });
    }
    return { checked: packs.length, count: ran.length, ran };
  },
});

register({
  name: "pack.exportJson",
  title: "Export report packs JSON",
  summary: "Serialize one or all report pack definitions on this schedule as portable JSON",
  description: "Export report pack configurations (or one pack by packId) as portable JSON for reuse across projects.",
  kind: "read",
  params: z.object({ packId: z.string().optional() }),
  handler: ({ packId }) => {
    const { sheet } = store();
    const list = packId ? (sheet.packs ?? []).filter((p) => p.id === packId) : (sheet.packs ?? []);
    if (packId && list.length === 0) return { error: `No pack ${packId} on this schedule.` };
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    return {
      filename: `${stem}-packs.json`,
      json: JSON.stringify({ version: 1, packs: list }, null, 2),
      count: list.length,
    };
  },
});

register({
  name: "pack.importJson",
  title: "Import report packs JSON",
  summary: "Validate and import report pack definitions from JSON onto this schedule",
  description: "Parse a JSON report pack export ({ packs: [...] }, an array, or a single pack object) and save valid packs with fresh ids.",
  kind: "mutate",
  params: z.object({ json: z.string().min(1) }),
  handler: ({ json }) => {
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(json);
    } catch (e) {
      return { error: `Invalid pack JSON: ${e instanceof Error ? e.message : String(e)}` };
    }
    const items = Array.isArray(parsedRaw)
      ? parsedRaw
      : typeof parsedRaw === "object" && parsedRaw !== null && Array.isArray((parsedRaw as { packs?: unknown }).packs)
        ? (parsedRaw as { packs: unknown[] }).packs
        : [parsedRaw];
    let imported = 0;
    let skipped = 0;
    for (const item of items) {
      if (typeof item !== "object" || item === null) {
        skipped++;
        continue;
      }
      const raw = item as Record<string, unknown>;
      const parts = Array.isArray(raw.parts)
        ? raw.parts.map((p) =>
            typeof p === "object" && p !== null ? { ...(p as Record<string, unknown>), id: newId("packPart") } : p,
          )
        : raw.parts;
      const res = PackSchema.safeParse({
        ...raw,
        id: newId("pack"),
        ...(parts !== undefined ? { parts } : {}),
      });
      if (res.success) {
        store().savePack(res.data);
        imported++;
      } else {
        skipped++;
      }
    }
    return { imported, skipped };
  },
});

// ---------------------------------------------------------------------------
// §12.3 — snapshots
// ---------------------------------------------------------------------------

/**
 * ⛔ A snapshot stores the RESULT, never the query (see `model/snapshot.ts`): re-running a report
 * to show last month's snapshot would restate it against today's schedule. A dashboard snapshot
 * also keeps the Gantt pages it drew, so its PDF prints what was frozen, not today's plot.
 */
register({
  name: "snapshot.take",
  title: "Take a snapshot",
  summary: "Freeze a report, dashboard or report pack as a dated, named, unchangeable record",
  description:
    "Freeze a report or dashboard as a snapshot — dated (the schedule's data date), numbered per source (#1, #2 …), named (default: \"<name> #N, data date D\") and immutable. It keeps what the report or dashboard SHOWED; opening it later never recalculates. Snapshots feed dashboards' trend arrows and the S-curve's earned/actual history. A `pack` source PRODUCES the pack and freezes its finished pages (the same as pack.produce).",
  kind: "mutate",
  params: z.object({
    source: z.enum(SNAPSHOT_KINDS),
    id: z.string(),
    name: z.string().optional().describe("Omit for the default: \"<name> #N, data date D\"."),
  }),
  handler: async ({ source, id, name }) => {
    if (source === "pack") return takePackSnapshot(id, name);
    const { sheet, derived } = store();
    const dataDate = sheet.schedule.dataDate ?? null;
    let sourceName: string;
    let content: unknown;
    if (source === "report") {
      const report = (sheet.reports ?? []).find((r) => r.id === id);
      if (!report) return { error: `No report ${id} on this schedule.` };
      const result = runProjectReport({
        activeSheet: sheet,
        sheets: store().sheets,
        report,
        activeDerived: derived,
        costCodes: useCostCodeStore.getState().codes,
      });
      if (!result.ok) return { error: `"${report.name}" cannot run, so there is nothing to freeze: ${result.error}` };
      sourceName = report.name;
      content = { result };
    } else {
      const dashboard = (sheet.dashboards ?? []).find((d) => d.id === id);
      if (!dashboard) return { error: `No dashboard ${id} on this schedule.` };
      // ⚠⚠ DELIBERATE: a text widget's web-address picture is fetched NOW and frozen as a data URL,
      // so the snapshot holds the image BYTES (up to `MAX_WIDGET_IMAGE_BYTES`), not the address. A
      // frozen dashboard that printed whatever the address serves next month would not be frozen —
      // and its PDF, drawn from this data by `snapshot.export`, could not print an address at all.
      // When the fetch fails, the address and a note saying why are what is frozen instead.
      const [{ withPrintableImages }, { plot }] = await Promise.all([
        import("../widgetImages"),
        import("../../output/plot"),
      ]);
      const data = await withPrintableImages(dashboardData(dashboard, dashboardInputsFor(sheet, derived, dashboard.id)));
      // ⚠ The frozen Gantt's title block says WHICH snapshot it is (§12.11's provenance), not
      // "Live data" — the plotter prints whichever it is told.
      // ⚠ Numbered from the store AFTER the image fetch above, not from `sheet`: that await can take
      // seconds, and a second take in the meantime would otherwise be given the same "#N".
      const number = nextNumber(store().sheet.snapshots ?? [], id);
      const snapshotName = name?.trim() || defaultName(dashboard.name, number, dataDate);
      const gantt: Record<string, PlottedPage> = {};
      for (const w of dashboard.widgets) {
        if (w.kind !== "gantt") continue;
        const ctx = await readyPlotContext(w.templateId ?? undefined);
        if ("error" in ctx) continue;
        const first = plot({ ...ctx.input, snapshotName }).pages[0];
        if (first) gantt[w.id] = first;
      }
      sourceName = dashboard.name;
      content = { data, gantt };
    }
    const number = nextNumber(store().sheet.snapshots ?? [], id);
    const snapshot = SnapshotSchema.parse({
      id: newId("snapshot"),
      kind: source,
      sourceId: id,
      sourceName,
      number,
      name: name?.trim() || defaultName(sourceName, number, dataDate),
      dataDate,
      takenAt: new Date().toISOString(),
      content,
    });
    store().addSnapshot(snapshot);
    return { taken: snapshot.id, name: snapshot.name, number, dataDate };
  },
});

register({
  name: "snapshot.list",
  title: "Snapshots…",
  summary: "The snapshots on this schedule, newest first",
  description: "The snapshots on this schedule, optionally of one report or dashboard, newest first.",
  kind: "read",
  params: z.object({ sourceId: z.string().optional() }),
  handler: ({ sourceId }) => {
    const all = store().sheet.snapshots ?? [];
    const list = sourceId ? snapshotsOf(all, sourceId) : [...all].sort((a, b) => b.takenAt.localeCompare(a.takenAt));
    return { snapshots: list.map((s) => ({ id: s.id, kind: s.kind, source: s.sourceName, number: s.number, name: s.name, dataDate: s.dataDate, takenAt: s.takenAt })) };
  },
});

register({
  name: "snapshot.read",
  title: "Read a snapshot",
  summary: "What a snapshot froze — its rows or widgets, exactly as they were",
  description: "What a snapshot froze, exactly as it was: a report's result or a dashboard's widget data. Never recalculated.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    // ⚠ A pack's content is its PAGES — drawing ops by the thousand. What it froze is said by its
    // sections and problems; the pages come out through snapshot.export / pack.exportZip.
    if (s.kind === "pack") {
      const c = s.content as PackContent;
      return { name: s.name, kind: s.kind, dataDate: s.dataDate, takenAt: s.takenAt, pages: c.pages.length, sections: c.sections, problems: c.problems };
    }
    return { name: s.name, kind: s.kind, dataDate: s.dataDate, takenAt: s.takenAt, content: s.content };
  },
});

register({
  name: "snapshot.compare",
  title: "Compare snapshots",
  summary: "What changed between two snapshots of the same report or dashboard",
  description:
    "Compare two snapshots of the SAME report or dashboard, earlier then later: rows added, removed and changed (by column NAME) and summary changes for a report; each widget's changed numbers for a dashboard. Compares what was frozen, never today's schedule.",
  kind: "read",
  params: z.object({ earlierId: z.string(), laterId: z.string() }),
  handler: async ({ earlierId, laterId }) => {
    const all = store().sheet.snapshots ?? [];
    const a = all.find((x) => x.id === earlierId);
    const b = all.find((x) => x.id === laterId);
    if (!a || !b) return { error: "One of those snapshots is not on this schedule." };
    if (a.sourceId !== b.sourceId) return { error: `"${a.name}" and "${b.name}" are snapshots of different ${a.kind}s; only snapshots of the same one compare.` };
    const [earlier, later] = a.number <= b.number ? [a, b] : [b, a];
    if (a.kind === "pack") {
      // Two productions of one pack: what the schedule did between them — §12.10's change register.
      const { changeRegister } = await import("../pack");
      const changes = changeRegister((earlier.content as PackContent).rows, (later.content as PackContent).rows);
      return { kind: "pack", earlier: earlier.name, later: later.name, changes };
    }
    if (a.kind === "report") {
      const ea = (earlier.content as { result: Extract<ReportResult, { ok: true }> }).result;
      const lb = (later.content as { result: Extract<ReportResult, { ok: true }> }).result;
      return { kind: "report", earlier: earlier.name, later: later.name, ...compareReports(ea, lb) };
    }
    const ea = (earlier.content as { data: DashboardData }).data;
    const lb = (later.content as { data: DashboardData }).data;
    return { kind: "dashboard", earlier: earlier.name, later: later.name, ...compareDashboards(ea, lb) };
  },
});

register({
  name: "snapshot.open",
  title: "Open a snapshot",
  summary: "Show a frozen snapshot on screen",
  description: "Show a snapshot on screen, frozen — marked as a snapshot, with its date, and never recalculated.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    useSnapshotViewStore.getState().open(snapshotId);
    return { opened: "snapshot", name: s.name };
  },
});

register({
  name: "snapshot.export",
  title: "Export a snapshot…",
  summary: "Export a snapshot: a report as CSV, a dashboard as PDF",
  description:
    "Export a snapshot from what was FROZEN: a report snapshot as CSV (its rows as shown, then its summaries), a dashboard snapshot as a vector PDF drawn from its frozen widgets and Gantt pages.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: async ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    if (s.kind === "pack") {
      // ⛔ The FROZEN pages, exactly as produced — reprinting last month's pack is this, not a re-run.
      return { template: s.name, ...(await pdfOf((s.content as PackContent).pages)) };
    }
    if (s.kind === "report") {
      return { name: s.name, csv: reportCsv((s.content as { result: Extract<ReportResult, { ok: true }> }).result) };
    }
    const content = s.content as { data: DashboardData; gantt?: Record<string, PlottedPage> };
    const [{ dashboardPages }, { pagesToPdf }, { faceLibrary, faceMeasurer, SHIPPED_FAMILY }] = await Promise.all([
      import("../../output/dashboardPage"),
      import("../../output/pdf"),
      import("../../output/faceStore"),
    ]);
    const pages = dashboardPages({
      data: { ...content.data, scope: `${content.data.scope} Snapshot: ${s.name}, taken ${s.takenAt.slice(0, 10)}.` },
      family: SHIPPED_FAMILY,
      gantt: new Map(Object.entries(content.gantt ?? {})),
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
    });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return { template: s.name, pages: pages.length, bytes: bytes.length, base64: btoa(binary) };
  },
});

register({
  name: "snapshot.delete",
  title: "Delete a snapshot",
  summary: "Remove a snapshot — its number is never reused",
  description: "Remove a snapshot. One undo step brings it back; its number is never reused, so #15 after a deleted #14 still says a month is missing.",
  kind: "mutate",
  params: z.object({ snapshotId: z.string() }),
  handler: ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    store().deleteSnapshot(snapshotId);
    return { deleted: snapshotId, name: s.name };
  },
});

register({
  name: "view.setDefault",
  title: "Set as the sheet default",
  summary: "Which view a sheet opens on, or none",
  description:
    "A sheet's default view. Pass null to clear it. Per-role defaults need roles, which are Phase 4.",
  kind: "mutate",
  params: z.object({ viewId: z.string().nullable() }),
  handler: ({ viewId }) => {
    store().setDefaultView(viewId);
    return { defaultViewId: store().sheet.defaultViewId };
  },
});

register({
  name: "view.exportPresentationDeck",
  title: "Export Client Presentation Deck",
  summary: "Compile the active Client Presentation Deck slides into a unified PDF or PPTX handout",
  description:
    "Renders cover page and enabled presentation deck views (Design Board, Schedule, Milestone Map, Dashboard) to a multi-page PDF or PPTX deck.",
  kind: "read",
  params: z.object({
    format: z.enum(["pdf", "pptx"]).default("pdf"),
    slides: z.array(z.string()).optional(),
    title: z.string().optional(),
  }),
  handler: async ({ format, slides, title }) => {
    const s = store();
    const sheet = s.sheet;
    const sheets = s.sheets;
    const moodboardSheet =
      sheets.find(
        (sh) =>
          sh.moodboard &&
          (sh.moodboard.swatches.length > 0 || sh.moodboard.frames.length > 0 || Object.keys(sh.moodboard.cards).length > 0),
      ) ??
      sheets.find((sh) => !sh.scheduleEnabled) ??
      sheet;
    const schedSheet = sheet.scheduleEnabled ? sheet : sheets.find((sh) => sh.scheduleEnabled) ?? sheet;
    const dashSheet =
      (schedSheet.dashboards?.length ?? 0) > 0
        ? schedSheet
        : sheets.find((sh) => (sh.dashboards?.length ?? 0) > 0) ?? sheet;

    const [
      { ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY },
      { moodboardPage },
      { coverPage },
      { dashboardPages },
      { layoutMap, resolveMap },
      { plot },
      { boardToPdfPages },
    ] = await Promise.all([
      import("../../output/faceStore"),
      import("../../output/moodboard"),
      import("../../output/packPages"),
      import("../../output/dashboardPage"),
      import("../milestoneMap"),
      import("../../output/plot"),
      import("../../output/boardExport"),
    ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const measurer = faceMeasurer(SHIPPED_FAMILY) ?? undefined;
    const style = { size: "A3 landscape" as const, family: SHIPPED_FAMILY, measure: measurer };
    const chosenSlides = slides && slides.length > 0 ? slides : ["moodboard", "schedule", "milestoneMap", "dashboard"];
    const deckTitle = title?.trim() || schedSheet.name || sheet.name || "Client Presentation";

    const exportHeader = moodboardSheet.moodboard?.exportHeader ?? sheet.moodboard?.exportHeader;
    const pages: PlottedPage[] = [];
    pages.push(
      coverPage({
        title: deckTitle,
        subtitle: exportHeader?.subtitle ?? `${chosenSlides.length} sections`,
        organisation: exportHeader?.clientName ?? "Amalgative Sequence",
        logo: exportHeader?.logoDataUrl ?? null,
        dataDate: schedSheet.schedule.dataDate ?? null,
        snapshotName: new Date().toISOString().slice(0, 10),
        style,
      }),
    );

    const { scheduleSheet } = await import("../../engine/bridge");
    const schedDerived = schedSheet.id === s.sheet.id ? s.derived : scheduleSheet(schedSheet);

    for (const slideId of chosenSlides) {
      if (slideId === "moodboard") {
        pages.push(moodboardPage({ sheet: moodboardSheet, style, title: `${deckTitle} — Design Board`, embedSvg: false }));
      } else if (slideId === "schedule" && schedSheet.scheduleEnabled) {
        const ctx = await readyPlotContext(undefined, schedSheet);
        if (!("error" in ctx)) {
          pages.push(...plot(ctx.input).pages);
        }
      } else if (slideId === "board") {
        const out = boardToPdfPages(
          { sheet: schedSheet, derived: schedDerived },
          { family: SHIPPED_FAMILY, measure: measurer, size: "A3 landscape" },
        );
        pages.push(...out.pages);
      } else if (slideId === "milestoneMap" && (schedSheet.media?.length ?? 0) > 0) {
        const mapCfg = resolveMap(schedSheet, undefined, null);
        if (mapCfg) {
          pages.push(layoutMap(schedSheet, schedDerived, mapCfg, SHIPPED_FAMILY, measurer, deckTitle).page);
        }
      } else if (slideId === "dashboard" && (dashSheet.dashboards?.length ?? 0) > 0) {
        const dash = dashSheet.dashboards![0]!;
        const dashDerived = dashSheet.id === schedSheet.id ? schedDerived : scheduleSheet(dashSheet);
        const inputs = dashboardInputsFor(dashSheet, dashDerived, dash.id, sheets);
        const data = dashboardData(dash, inputs);
        pages.push(
          ...dashboardPages({
            data,
            family: SHIPPED_FAMILY,
            gantt: new Map(),
            measure: measurer,
          }),
        );
      }
    }

    const stem = deckTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "presentation-deck";
    if (format === "pptx") {
      const { pagesToPptx } = await import("../../output/pptx");
      const bytes = pagesToPptx(pages, { title: deckTitle });
      return {
        filename: `${stem}-deck.pptx`,
        mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        pageCount: pages.length,
        bytes: bytes.length,
        base64: bytesToBase64(bytes),
      };
    }

    const { pagesToPdf } = await import("../../output/pdf");
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    return {
      filename: `${stem}-deck.pdf`,
      mime: "application/pdf",
      pageCount: pages.length,
      bytes: bytes.length,
      base64: bytesToBase64(bytes),
    };
  },
});

register({
  name: "view.exportClientHandout",
  title: "Export Interactive HTML Client Handout",
  summary: "Compile a single offline HTML package with design board lightbox, KPIs, and timeline",
  description:
    "Builds a self-contained HTML5 client review document containing the branded cover header, interactive Design Board swatches and cards, Executive Dashboard KPIs, and embedded vector schedule timeline.",
  kind: "read",
  params: z.object({
    title: z.string().optional(),
    includeMoodboard: z.boolean().optional().default(true),
    includeSchedule: z.boolean().optional().default(true),
    includeDashboard: z.boolean().optional().default(true),
  }),
  handler: async ({ title, includeMoodboard, includeSchedule, includeDashboard }) => {
    const s = store();
    const sheets = s.sheets;
    const moodboardSheet = includeMoodboard
      ? sheets.find(
          (sh) =>
            sh.moodboard &&
            (sh.moodboard.swatches.length > 0 || sh.moodboard.frames.length > 0 || Object.keys(sh.moodboard.cards).length > 0),
        ) ??
        sheets.find((sh) => !sh.scheduleEnabled) ??
        s.sheet
      : null;
    const schedSheet = includeSchedule ? (s.sheet.scheduleEnabled ? s.sheet : sheets.find((sh) => sh.scheduleEnabled) ?? null) : null;
    const dashSheet = includeDashboard
      ? (schedSheet && (schedSheet.dashboards?.length ?? 0) > 0
          ? schedSheet
          : sheets.find((sh) => (sh.dashboards?.length ?? 0) > 0) ?? null)
      : null;

    let scheduleSvg: string | null = null;
    if (schedSheet?.scheduleEnabled) {
      const ctx = await readyPlotContext(undefined, schedSheet);
      if (!("error" in ctx)) {
        const [{ plot }, { pagesToSvg }] = await Promise.all([
          import("../../output/plot"),
          import("../../output/svg"),
        ]);
        const cols = ctx.input.sheet.columns;
        const picked = [
          cols[0],
          cols.find((c) => c.system === "duration"),
          cols.find((c) => c.system === "start"),
          cols.find((c) => c.system === "finish"),
        ].filter((c): c is NonNullable<typeof c> => Boolean(c));
        const compactIds = [...new Set(picked.map((c) => c.id))];
        const out = plot(
          compactIds.length >= 2
            ? { ...ctx.input, template: { ...ctx.template, columnIds: compactIds } }
            : ctx.input,
        );
        scheduleSvg = pagesToSvg(out.pages.slice(0, 1), undefined)[0] ?? null;
      }
    }

    let dashboard: DashboardData | null = null;
    if (dashSheet?.dashboards?.length) {
      const { scheduleSheet } = await import("../../engine/bridge");
      const dashDerived = dashSheet.id === s.sheet.id ? s.derived : scheduleSheet(dashSheet);
      const dash = dashSheet.dashboards[0]!;
      dashboard = dashboardData(dash, dashboardInputsFor(dashSheet, dashDerived, dash.id, sheets));
    }

    const [{ buildClientHandoutHtml }, { useStudioBrandStore }, { mergeExportHeaderWithBrand }, { useCollabStore }, { buildResourceOpenUrl }] = await Promise.all([
      import("../../output/clientHandoutHtml"),
      import("../../state/studioBrandStore"),
      import("../../model/studioBrand"),
      import("../../state/collabStore"),
      import("../../state/authCallback"),
    ]);
    const rawHeader = moodboardSheet?.moodboard?.exportHeader ?? s.sheet.moodboard?.exportHeader;
    const header = mergeExportHeaderWithBrand(rawHeader, useStudioBrandStore.getState().brand);
    const collabState = useCollabStore.getState();
    const targetRoomId = moodboardSheet?.roomId || s.sheet.roomId || "";
    const handoutQrUrl =
      targetRoomId && collabState.serverUrl
        ? (() => {
            const links = buildResourceOpenUrl(
              collabState.serverUrl,
              { kind: "sequence_room", id: targetRoomId, label: moodboardSheet?.name || s.sheet.name },
              collabState.serverInfo?.deepLinks,
            );
            return links.webOpenUrl ?? links.openUrl;
          })()
        : null;
    let composedSheetSvgs: string[] | undefined;
    const savedComposed = moodboardSheet?.moodboard?.composedSheets;
    if (moodboardSheet && savedComposed && savedComposed.length > 0) {
      const [{ composeArchitecturalSheets }, { pagesToSvg }] = await Promise.all([
        import("../../output/sheetComposer"),
        import("../../output/svg"),
      ]);
      const pages = composeArchitecturalSheets(sheets, moodboardSheet, savedComposed, {
        firmName: header.clientName || undefined,
        logoDataUrl: header.logoDataUrl ?? null,
        date: new Date().toISOString().slice(0, 10),
        qrUrl: handoutQrUrl,
      });
      composedSheetSvgs = pagesToSvg(pages);
    }
    const handoutTitle = title?.trim() || schedSheet?.name || s.sheet.name || "Client Review";
    const html = buildClientHandoutHtml({
      title: handoutTitle,
      clientName: header.clientName,
      subtitle: header.subtitle,
      logoDataUrl: header.logoDataUrl ?? null,
      generatedDate: new Date().toISOString().slice(0, 10),
      moodboardSheet,
      scheduleSheet: schedSheet,
      scheduleSvg,
      dashboard,
      composedSheetSvgs,
      qrUrl: handoutQrUrl,
    });

    const bytes = new TextEncoder().encode(html);
    const stem = handoutTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "client-handout";
    return {
      filename: `${stem}-handout.html`,
      mime: "text/html;charset=utf-8",
      bytes: bytes.length,
      base64: bytesToBase64(bytes),
      sections: [
        ...(moodboardSheet ? ["moodboard"] : []),
        ...(dashboard ? ["dashboard"] : []),
        ...(scheduleSvg ? ["schedule"] : []),
      ],
    };
  },
});
