import { store } from "./handlerHelpers";
import { plotTemplate, readyPlotContext } from "../actions/plotContext";
import { ReportSchema } from "../../model/report";
import { type ReportResult } from "../../model/reportRun";
import { runProjectReport } from "../../engine/projectReport";
import { useCostCodeStore } from "../../state/costCodeStore";
import { useReportViewStore } from "../../state/reportViewStore";
import { useDashboardViewStore } from "../../state/dashboardViewStore";
import { DashboardSchema } from "../../model/dashboard";
import { dashboardData, type DashboardData } from "../../engine/dashboard";
import { dashboardInputsFor } from "../dashboardInputs";
import { SnapshotSchema, type Snapshot } from "../../model/snapshot";
import { PackScheduleSchema, PackSchema, type Pack } from "../../model/pack";
import { buildPackDeliveryPayload, computeNextPackDue, deliverPackWebhook, dueScheduledPacks, validateWebhookUrl } from "../../engine/packSchedule";
import type { PackDeps, PackRowState } from "../pack";
import { compareDashboards, compareReports, defaultName, nextNumber, reportCsv, snapshotsOf } from "../../engine/snapshot";
import { useSnapshotViewStore } from "../../state/snapshotViewStore";
import type { PlottedPage } from "../../output/draw";
import { newId } from "../../model/ids";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { bytesToBase64 } from "../../sync/publish";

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
const packPlot: PackDeps["plotPages"] = async (templateId, { sheet, snapshotName }) => {
  const ctx = await readyPlotContext(templateId ?? undefined);
  if ("error" in ctx) return { error: ctx.error ?? "The output template could not be readied." };
  const { plot } = await import("../../output/plot");
  return plot({ ...ctx.input, ...(sheet ? { sheet } : {}), snapshotName }).pages;
};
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

import type * as _AT from "../actions/reportPackSnapshotActions";

export const h_report_save: (args: _AT.P_report_save) => unknown = (p) => {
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
  };
export const h_report_list = () => ({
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
  });
export const h_report_run: (args: _AT.P_report_run) => unknown = ({ reportId }) => {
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
  };
export const h_report_open: (args: _AT.P_report_open) => unknown = ({ reportId }) => {
    const report = (store().sheet.reports ?? []).find((r) => r.id === reportId);
    if (!report) return { error: `No report ${reportId} on this schedule.` };
    useReportViewStore.getState().open(reportId);
    return { opened: "report", name: report.name };
  };
export const h_report_delete: (args: _AT.P_report_delete) => unknown = ({ reportId }) => {
    const report = (store().sheet.reports ?? []).find((r) => r.id === reportId);
    if (!report) return { error: `No report ${reportId} on this schedule.` };
    store().deleteReport(reportId);
    return { deleted: reportId, name: report.name };
  };
export const h_report_exportCsv: (args: _AT.P_report_exportCsv) => unknown = ({ reportId }) => {
    const ran = runReportForExport(reportId);
    if ("error" in ran) return { error: ran.error };
    const csv = reportCsv(ran.result);
    return { name: ran.report.name, csv };
  };
export const h_report_exportXlsx: (args: _AT.P_report_exportXlsx) => unknown = async ({ reportId }) => {
    const ran = runReportForExport(reportId);
    if ("error" in ran) return { error: ran.error };
    const { toReportXlsx } = await import("../../io/export/reportExport");
    const bytes = toReportXlsx(ran.report.name, ran.result, Date.now());
    return { name: ran.report.name, bytes: bytes.length, base64: bytesToBase64(bytes) };
  };
export const h_report_exportPdf: (args: _AT.P_report_exportPdf) => unknown = async ({ reportId }) => {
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
  };
export const h_report_exportJson: (args: _AT.P_report_exportJson) => unknown = ({ reportId }) => {
    const { sheet } = store();
    const list = reportId ? (sheet.reports ?? []).filter((r) => r.id === reportId) : (sheet.reports ?? []);
    if (reportId && list.length === 0) return { error: `No report ${reportId} on this schedule.` };
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    return {
      filename: `${stem}-reports.json`,
      json: JSON.stringify({ version: 1, reports: list }, null, 2),
      count: list.length,
    };
  };
export const h_report_importJson: (args: _AT.P_report_importJson) => unknown = ({ json }) => {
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
  };
export const h_dashboard_save: (args: _AT.P_dashboard_save) => unknown = (p) => {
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
  };
export const h_dashboard_list = () => ({
    dashboards: (store().sheet.dashboards ?? []).map((d) => ({ id: d.id, name: d.name, columns: d.columns, widgets: d.widgets.map((w) => w.kind) })),
  });
export const h_dashboard_data: (args: _AT.P_dashboard_data) => unknown = ({ dashboardId }) => {
    const { sheet, derived, sheets } = store();
    const dashboard = (sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    return dashboardData(dashboard, dashboardInputsFor(sheet, derived, dashboard.id, sheets));
  };
export const h_dashboard_open: (args: _AT.P_dashboard_open) => unknown = ({ dashboardId }) => {
    const dashboard = (store().sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    useDashboardViewStore.getState().open(dashboardId);
    return { opened: "dashboard", name: dashboard.name };
  };
export const h_dashboard_exportPdf: (args: _AT.P_dashboard_exportPdf) => unknown = async ({ dashboardId }) => {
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
  };
export const h_dashboard_exportPptx: (args: _AT.P_dashboard_exportPptx) => unknown = async ({ dashboardId }) => {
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
  };
export const h_view_dashboard = () => {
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
  };
export const h_dashboard_delete: (args: _AT.P_dashboard_delete) => unknown = ({ dashboardId }) => {
    const dashboard = (store().sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    store().deleteDashboard(dashboardId);
    return { deleted: dashboardId, name: dashboard.name };
  };
export const h_dashboard_exportJson: (args: _AT.P_dashboard_exportJson) => unknown = ({ dashboardId }) => {
    const { sheet } = store();
    const list = dashboardId ? (sheet.dashboards ?? []).filter((d) => d.id === dashboardId) : (sheet.dashboards ?? []);
    if (dashboardId && list.length === 0) return { error: `No dashboard ${dashboardId} on this schedule.` };
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    return {
      filename: `${stem}-dashboards.json`,
      json: JSON.stringify({ version: 1, dashboards: list }, null, 2),
      count: list.length,
    };
  };
export const h_dashboard_importJson: (args: _AT.P_dashboard_importJson) => unknown = ({ json }) => {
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
  };
export const h_pack_save: (args: _AT.P_pack_save) => unknown = (p) => {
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
  };
export const h_pack_list = () => {
    const { sheet } = store();
    return {
      packs: (sheet.packs ?? []).map((x) => ({
        id: x.id,
        name: x.name,
        parts: x.parts.map((part) => part.kind),
        produced: snapshotsOf(sheet.snapshots ?? [], x.id).length,
      })),
    };
  };
export const h_pack_produce: (args: _AT.P_pack_produce) => unknown = ({ packId, name }) => takePackSnapshot(packId, name);
export const h_pack_exportZip: (args: _AT.P_pack_exportZip) => unknown = async ({ snapshotId }) => {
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
  };
export const h_pack_exportPptx: (args: _AT.P_pack_exportPptx) => unknown = async ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    if (s.kind !== "pack") return { error: `"${s.name}" is a ${s.kind} snapshot; only a produced pack exports to PPTX.` };
    const c = s.content as PackContent;
    const { pagesToPptx } = await import("../../output/pptx");
    const bytes = pagesToPptx(c.pages, { title: s.name, date: new Date(s.takenAt) });
    return { name: s.name, slides: c.pages.length, bytes: bytes.length, base64: bytesToBase64(bytes) };
  };
export const h_pack_delete: (args: _AT.P_pack_delete) => unknown = ({ packId }) => {
    const pack = (store().sheet.packs ?? []).find((x) => x.id === packId);
    if (!pack) return { error: `No pack ${packId} on this schedule.` };
    store().deletePack(packId);
    return { deleted: packId, name: pack.name };
  };
export const h_pack_setSchedule: (args: _AT.P_pack_setSchedule) => unknown = (p) => {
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
  };
export const h_pack_runDue: (args: _AT.P_pack_runDue) => unknown = async ({ nowIso, packId }) => {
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
  };
export const h_pack_exportJson: (args: _AT.P_pack_exportJson) => unknown = ({ packId }) => {
    const { sheet } = store();
    const list = packId ? (sheet.packs ?? []).filter((p) => p.id === packId) : (sheet.packs ?? []);
    if (packId && list.length === 0) return { error: `No pack ${packId} on this schedule.` };
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    return {
      filename: `${stem}-packs.json`,
      json: JSON.stringify({ version: 1, packs: list }, null, 2),
      count: list.length,
    };
  };
export const h_pack_importJson: (args: _AT.P_pack_importJson) => unknown = ({ json }) => {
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
  };
export const h_snapshot_take: (args: _AT.P_snapshot_take) => unknown = async ({ source, id, name }) => {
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
  };
export const h_snapshot_list: (args: _AT.P_snapshot_list) => unknown = ({ sourceId }) => {
    const all = store().sheet.snapshots ?? [];
    const list = sourceId ? snapshotsOf(all, sourceId) : [...all].sort((a, b) => b.takenAt.localeCompare(a.takenAt));
    return { snapshots: list.map((s) => ({ id: s.id, kind: s.kind, source: s.sourceName, number: s.number, name: s.name, dataDate: s.dataDate, takenAt: s.takenAt })) };
  };
export const h_snapshot_read: (args: _AT.P_snapshot_read) => unknown = ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    // ⚠ A pack's content is its PAGES — drawing ops by the thousand. What it froze is said by its
    // sections and problems; the pages come out through snapshot.export / pack.exportZip.
    if (s.kind === "pack") {
      const c = s.content as PackContent;
      return { name: s.name, kind: s.kind, dataDate: s.dataDate, takenAt: s.takenAt, pages: c.pages.length, sections: c.sections, problems: c.problems };
    }
    return { name: s.name, kind: s.kind, dataDate: s.dataDate, takenAt: s.takenAt, content: s.content };
  };
export const h_snapshot_compare: (args: _AT.P_snapshot_compare) => unknown = async ({ earlierId, laterId }) => {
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
  };
export const h_snapshot_open: (args: _AT.P_snapshot_open) => unknown = ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    useSnapshotViewStore.getState().open(snapshotId);
    return { opened: "snapshot", name: s.name };
  };
export const h_snapshot_export: (args: _AT.P_snapshot_export) => unknown = async ({ snapshotId }) => {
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
  };
export const h_snapshot_delete: (args: _AT.P_snapshot_delete) => unknown = ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    store().deleteSnapshot(snapshotId);
    return { deleted: snapshotId, name: s.name };
  };
export const h_view_setDefault: (args: _AT.P_view_setDefault) => unknown = ({ viewId }) => {
    store().setDefaultView(viewId);
    return { defaultViewId: store().sheet.defaultViewId };
  };
export const h_view_exportPresentationDeck: (args: _AT.P_view_exportPresentationDeck) => unknown = async ({ format, slides, title }) => {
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
  };
export const h_view_exportClientHandout: (args: _AT.P_view_exportClientHandout) => unknown = async ({ title, includeMoodboard, includeSchedule, includeDashboard }) => {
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
  };
