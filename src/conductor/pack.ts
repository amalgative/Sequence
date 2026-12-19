import type { Sheet } from "../model";
import { runProjectReport } from "../engine/projectReport";
import type { CostCode } from "../model/costCode";
import { DashboardSchema, type Dashboard } from "../model/dashboard";
import { numberParts, partTitle, type Pack, type PackPart } from "../model/pack";
import type { ScheduleResult } from "../engine/schedule/types";
import { dashboardData } from "../engine/dashboard";
import { lookahead, type Lookahead } from "../engine/lookahead";
import { qualityChecksFor } from "../engine/schedule/qualityFor";
import { qualityScore, type CheckResult } from "../engine/schedule/quality";
import { snapshotsOf } from "../engine/snapshot";
import { toDayIndex } from "../model/dates";
import type { MeasureText, PlottedPage } from "../output/draw";
import { reportTable } from "../output/reportTable";
export { reportTable };
import { dashboardPages } from "../output/dashboardPage";
import { assemblePack, coverPage, tablePages, textPages, type AssembledPack, type PackSectionPages, type PackStyle, type PackTable } from "../output/packPages";
import { useSettingsStore } from "../state/settingsStore";
import { dashboardInputsFor } from "./dashboardInputs";
import { IMAGE_NOTE, withPrintableImages, type WidgetImageDeps } from "./widgetImages";
import { layoutMap, resolveMap } from "./milestoneMap";
import { moodboardPage } from "../output/moodboard";
import { buildNetworkLayout, networkLayoutToPlottedPage } from "../output/networkDiagram";
import { lookaheadReaders } from "../model/lookaheadReaders";
import { LOOKAHEAD_WHY } from "../io/export/lookaheadXlsx";
import type { Resource } from "../model/resource";

/**
 * §12.10 — producing a pack: every part rendered to pages, assembled with cover, contents and
 * running numbering, ready to be frozen as a §12.3 snapshot.
 *
 * ⚠ The plotter is INJECTED (`plotPages`), because readying a template (loading its typeface) lives
 * beside the other output actions in `actions.ts`, and the pack must plot a programme exactly as
 * `output.exportPdf` does or the pack's programme and the standalone one disagree.
 *
 * ⚠ Everything is read from the schedule AS IT IS NOW, once. What the pack printed is then frozen
 * (owner's ruling: freeze the pages), so nothing here is ever re-run to reprint an old pack.
 */

export interface PackDeps {
  sheet: Sheet;
  sheets?: readonly Sheet[];
  costCodes?: readonly CostCode[];
  derived: ScheduleResult | null;
  /** The plotter, as `output.exportPdf` drives it. `sheet` overrides the rows plotted (the milestone map). */
  plotPages: (templateId: string | null, opts: { sheet?: Sheet; snapshotName: string }) => Promise<PlottedPage[] | { error: string }>;
  family: string;
  measure?: MeasureText;
  /** How a dashboard part's web-address images are fetched — injected by tests; the platform's own otherwise. */
  images?: WidgetImageDeps;
  /**
   * The workspace's resource pool, for the look-ahead part's lead-time and nobody-assigned flags.
   * ⚠ Absent reads as an empty pool — never as resourcing off: that switch is the sheet's.
   */
  pool?: Resource[];
}

/** One row's schedule, as the change register compares it. Small on purpose: it is stored with every pack. */
export interface PackRowState {
  id: string;
  name: string;
  start: string;
  finish: string;
  critical: boolean;
  /** ⚠ `null` on a finished row — no float, printed blank (ruled 2026-10-02: blank, as the established schedulers show it). */
  totalFloat: number | null;
}

export interface ProducedPack {
  assembled: AssembledPack;
  rows: PackRowState[];
  /** Parts that could not print as asked, said plainly — the part still prints, explaining itself. */
  problems: string[];
}

export async function producePack(pack: Pack, snapshotName: string, deps: PackDeps): Promise<ProducedPack> {
  const { sheet, derived } = deps;
  const style: PackStyle = { size: pack.size, family: deps.family, measure: deps.measure, accent: pack.accent };
  const problems: string[] = [];
  const names = {
    report: (id: string) => (sheet.reports ?? []).find((r) => r.id === id)?.name,
    dashboard: (id: string) => (sheet.dashboards ?? []).find((d) => d.id === id)?.name,
    map: (id: string | null) => resolveMap(sheet, id ?? undefined, null)?.name,
  };
  const rows = rowStateOf(sheet, derived);
  const previous = snapshotsOf(sheet.snapshots ?? [], pack.id)[0] ?? null;

  const sections: PackSectionPages[] = [];
  for (const { part, number } of numberParts(pack.parts)) {
    const title = partTitle(part, names);
    const pages = await partPages(part, title, {
      ...deps,
      style,
      rows,
      previous,
      snapshotName,
      problems,
      organisation: pack.organisation,
      logo: pack.logo,
    });
    sections.push({ number, title, kind: part.kind, pages });
  }
  const dataDate = sheet.schedule.dataDate ?? null;
  const cover = pack.cover
    ? coverPage({ title: pack.title.trim() || pack.name, subtitle: pack.subtitle, organisation: pack.organisation, logo: pack.logo, dataDate, snapshotName, style })
    : null;
  const assembled = assemblePack({ title: pack.title.trim() || pack.name, cover, includeContents: pack.contents, sections, style });
  return { assembled, rows, problems };
}

interface PartContext extends PackDeps {
  style: PackStyle;
  rows: PackRowState[];
  previous: { name: string; content?: unknown } | null;
  snapshotName: string;
  problems: string[];
  organisation?: string;
  logo?: string | null;
}

async function partPages(part: PackPart, title: string, ctx: PartContext): Promise<PlottedPage[]> {
  const { sheet, derived, style } = ctx;
  const table = (t: PackTable) => tablePages({ table: t, style });
  const said = (text: string) => table({ title, notes: [], columns: [{ name: "", width: 1 }], rows: [], empty: text });
  switch (part.kind) {
    case "narrative":
      return textPages({ title, text: part.text, style });

    case "programme":
    case "milestones": {
      const plotted = await ctx.plotPages(part.templateId, { sheet: part.kind === "milestones" ? milestonesOnly(sheet, derived) : undefined, snapshotName: ctx.snapshotName });
      if ("error" in plotted) {
        ctx.problems.push(`${title}: ${plotted.error}`);
        return said(`${title} could not be plotted: ${plotted.error}`);
      }
      return plotted.map(asSheets);
    }

    case "milestoneMap": {
      // §6.5 — the map as it LOOKS: the same page the panel shows and map.exportPdf prints, at the
      // map's own page size (as a programme part plots at its template's). Frozen with the pack.
      const map = resolveMap(sheet, part.mapId ?? undefined, null);
      if (!map) {
        ctx.problems.push(`${title}: ${part.mapId ? "that milestone map is no longer on this schedule" : "this schedule has no milestone map yet"}.`);
        return said(part.mapId ? "The milestone map this part printed is no longer on this schedule." : "This schedule has no milestone map yet — open View ▸ Milestone map to make one.");
      }
      return [layoutMap(sheet, derived, map, ctx.family, ctx.measure, ctx.snapshotName).page];
    }

    case "moodboard": {
      const hasBoard = (s: Sheet) =>
        Boolean(s.moodboard && (Object.keys(s.moodboard.cards).length > 0 || s.moodboard.swatches.length > 0 || (s.moodboard.pins?.length ?? 0) > 0));
      const boardSheet = hasBoard(sheet) ? sheet : (ctx.sheets?.find(hasBoard) ?? sheet);
      return [moodboardPage({ sheet: boardSheet, style, title, snapshotName: ctx.snapshotName })];
    }

    case "finishSchedule": {
      const hasBoard = (s: Sheet) =>
        Boolean(s.moodboard && (Object.keys(s.moodboard.cards).length > 0 || s.moodboard.swatches.length > 0 || (s.moodboard.pins?.length ?? 0) > 0));
      const boardSheet = hasBoard(sheet) ? sheet : (ctx.sheets?.find(hasBoard) ?? sheet);
      const { collectFinishSchedule } = await import("../io/export/finishSchedule");
      const entries = collectFinishSchedule(boardSheet, boardSheet.id === sheet.id ? derived : null);
      if (entries.length === 0) {
        return said("No Design Board cards, swatches, or callout pins on this project to list.");
      }
      return tablePages({
        table: {
          title,
          notes: [`${entries.length} item${entries.length === 1 ? "" : "s"} from ${boardSheet.name || "Design Board"}`],
          columns: [
            { name: "Spec", align: "left", width: 0.65 },
            { name: "Type", align: "left", width: 0.55 },
            { name: "Item", align: "left", width: 1.5 },
            { name: "Section", align: "left", width: 1.1 },
            { name: "Specification", align: "left", width: 1.6 },
            { name: "Color", align: "left", width: 0.7 },
            { name: "Approval", align: "left", width: 0.75 },
            { name: "Date", align: "left", width: 0.75 },
          ],
          rows: entries.map((e) => ({
            cells: [
              e.specKey || "—",
              e.itemType,
              e.title,
              e.section || "—",
              e.specification || "—",
              e.colorHex || "—",
              e.approval || "—",
              e.scheduleDate || "—",
            ],
          })),
          empty: "No Design Board cards, swatches, or callout pins on this project to list.",
        },
        style,
      });
    }

    case "sheetComposer": {
      const hasBoard = (s: Sheet) =>
        Boolean(
          s.moodboard &&
            (Object.keys(s.moodboard.cards).length > 0 ||
              s.moodboard.swatches.length > 0 ||
              (s.moodboard.composedSheets?.length ?? 0) > 0),
        );
      const boardSheet = hasBoard(sheet) ? sheet : (ctx.sheets?.find(hasBoard) ?? sheet);
      const { composeArchitecturalSheets, defaultComposedSheets } = await import("../output/sheetComposer");
      const specs = boardSheet.moodboard?.composedSheets ?? defaultComposedSheets();
      return composeArchitecturalSheets(ctx.sheets ?? [sheet], boardSheet, specs, {
        firmName: ctx.organisation || undefined,
        logoDataUrl: ctx.logo || boardSheet.moodboard?.exportHeader?.logoDataUrl || undefined,
        accent: style.accent || "#2e7d32",
        family: ctx.family,
        measure: ctx.measure,
      });
    }

    case "network": {
      const nl = sheet.networkLayout;
      const layout = buildNetworkLayout(sheet, derived, {
        criticalOnly: part.criticalOnly,
        includeSummaries: part.showSummaries,
        layoutStyle: part.layoutStyle,
        mode: nl?.mode ?? "schedule",
        routing: nl?.routing ?? "curved",
        positions: nl?.positions ?? {},
        flowEdges: nl?.flowEdges ?? [],
        nodeColors: nl?.nodeColors ?? {},
        nodeShapes: nl?.nodeShapes ?? {},
        defaultNodeShape: nl?.defaultNodeShape,
        defaultArrowHead: nl?.defaultArrowHead,
        defaultLineStyle: nl?.defaultLineStyle,
        defaultStrokeWidth: nl?.defaultStrokeWidth,
        scheduleEdgeStyles: nl?.scheduleEdgeStyles,
      });
      if (layout.nodes.length === 0) {
        return said("No network diagram tasks match the current filters.");
      }
      return [
        networkLayoutToPlottedPage(layout, {
          theme: "light",
          title,
          routing: nl?.routing ?? "curved",
        }),
      ];
    }

    case "lookahead": {
      const dataDate = sheet.schedule.dataDate;
      if (!derived) return said("This sheet has no schedule, so there is no look-ahead.");
      if (!dataDate) return said("No data date is set, so there is no window to look ahead from.");
      // ⚠ The same readers the panel takes, so the printed constraints match the screen's.
      return table(lookaheadTable(title, lookahead(sheet, derived, { dataDate, weeks: part.weeks, ...lookaheadReaders(sheet, ctx.pool ?? []) })));
    }

    case "report": {
      const report = (sheet.reports ?? []).find((r) => r.id === part.reportId);
      if (!report) {
        ctx.problems.push(`${title}: the report is no longer on this schedule.`);
        return said("The report this part printed is no longer on this schedule.");
      }
      return table(
        reportTable(
          title,
          runProjectReport({
            activeSheet: sheet,
            sheets: ctx.sheets ?? [sheet],
            report,
            activeDerived: derived,
            costCodes: ctx.costCodes ?? [],
          }),
        ),
      );
    }

    case "dashboard": {
      const dashboard = (sheet.dashboards ?? []).find((d) => d.id === part.dashboardId);
      if (!dashboard) {
        ctx.problems.push(`${title}: the dashboard is no longer on this schedule.`);
        return said("The dashboard this part printed is no longer on this schedule.");
      }
      return dashboardPagesFor(dashboard, title, ctx);
    }

    case "sCurve": {
      const synthetic = DashboardSchema.parse({ id: "dsh_packscurve", name: title, columns: 1, widgets: [{ id: "wdg_packscurve", kind: "sCurve", unit: part.unit, title: "" }] });
      return dashboardPagesFor(synthetic, title, ctx);
    }

    case "quality": {
      const checks = qualityChecksFor(sheet, derived, useSettingsStore.getState().settings.quality);
      if (!checks) return said("This sheet has no schedule, so there is nothing to check.");
      return table(qualityTable(title, checks));
    }

    case "changes": {
      const before = (ctx.previous?.content as { rows?: PackRowState[] } | undefined)?.rows;
      if (!ctx.previous || !before) {
        return table({ title, notes: [], columns: [{ name: "", width: 1 }], rows: [], empty: "This is the first time this pack has been produced, so there is nothing earlier to compare with." });
      }
      return table(changesTable(title, ctx.previous.name, changeRegister(before, ctx.rows)));
    }
  }
}

/**
 * ⚠ Inside a pack, the plotter's match-line caption says "SHEET 3 of 11", not "Page 3 of 11". The
 * pack's running footer owns "Page"; two different "Page n of N" on one sheet of paper is a
 * contradiction somebody has to resolve by reading both. The tile numbering stays — it is what
 * lays a tiled programme out on a table (`output/indexSheet.ts`) — it is only named for what it is.
 */
export function asSheets(page: PlottedPage): PlottedPage {
  const caption = `Page ${page.index} of ${page.total}`;
  return { ...page, ops: page.ops.map((o) => (o.op === "text" && (o.text === caption || o.text.startsWith(`${caption} · `)) ? { ...o, text: `Sheet ${o.text.slice(5)}` } : o)) };
}

async function dashboardPagesFor(dashboard: Dashboard, title: string, ctx: PartContext): Promise<PlottedPage[]> {
  // ⚠ A text widget's web-address image is fetched and printed as bytes, as `dashboard.exportPdf`
  // does (`widgetImages.ts`) — and since a pack freezes its PAGES, the frozen pack then holds those
  // bytes too, deliberately. When one cannot be fetched the page says why, and so does the pack's
  // problem list, so nobody has to read every page to find out.
  const data = await withPrintableImages(dashboardData(dashboard, dashboardInputsFor(ctx.sheet, ctx.derived, dashboard.id, ctx.sheets)), ctx.images);
  for (const w of data.widgets) for (const n of w.data.notes) if (n.startsWith(IMAGE_NOTE)) ctx.problems.push(`${title}: ${n}`);
  const gantt = new Map<string, PlottedPage>();
  for (const w of dashboard.widgets) {
    if (w.kind !== "gantt") continue;
    const plotted = await ctx.plotPages(w.templateId ?? null, { snapshotName: ctx.snapshotName });
    if (!("error" in plotted) && plotted[0]) gantt.set(w.id, plotted[0]);
  }
  return dashboardPages({ data: { ...data, name: title }, family: ctx.family, gantt, measure: ctx.measure });
}

/** The look-ahead as a pack table: why each row is in the window, and a critical row in the bad tone.
 * ⚠ Extracted 2026-09-23 so the 0.6.2 mutation sweep could hold it — inside `partPages` nothing ran it.
 */
export function lookaheadTable(title: string, la: Lookahead): PackTable {
  // ⚠ The workbook's own words, so the printed pack and the spreadsheet say the same thing.
  const why = LOOKAHEAD_WHY;
  /**
   * ⛔ **This column was headed "Waiting on" and printed ROW IDS** until 2026-10-02. `blocking` is what
   * a row HOLDS UP, by id, so a predecessor's line read "Waiting on row_8f3…" — the opposite relation,
   * in a form nobody on site can read. It is "Holding up", by name; what a row is WAITING on is now a
   * constraint flag, in the column beside it.
   */
  const nameOf = (id: string) => la.rows.find((x) => x.rowId === id)?.name ?? id;
  return {
    title,
    notes: [`${la.from} to ${la.to} · ${la.counts.active} in progress, ${la.counts.starting} starting, ${la.counts.predecessor} predecessor${la.counts.predecessor === 1 ? "" : "s"} to clear`],
    columns: [
      { name: "Task", width: 4 },
      { name: "Why", width: 2 },
      { name: "Start", width: 1.4 },
      { name: "Finish", width: 1.4 },
      { name: "Float", width: 1, align: "right" },
      { name: "%", width: 0.8, align: "right" },
      { name: "Holding up", width: 3 },
      // §5.5's constraint flags — the same sentences the panel and the workbook carry.
      { name: "Constraints", width: 6 },
    ],
    /**
     * ⚠ ONE FLAG PER LINE. A pack table cell is a single line fitted with an ellipsis, so two flags joined in one
     * cell printed the second as "Rebar: 30-day lead…" — found by reading the printed page, not the table. Each
     * further flag gets a continuation line with only its Constraints cell filled.
     */
    rows: la.rows.flatMap((r) => {
      const [first, ...rest] = r.flags;
      return [
        {
          cells: [r.name, why[r.reason], r.start, r.finish, r.totalFloat === null ? "" : days(r.totalFloat), `${Math.round(r.percentComplete)}%`, r.blocking.map(nameOf).join(", "), first?.text ?? ""],
          tone: r.critical ? ("bad" as const) : null,
        },
        ...rest.map((f) => ({ cells: ["", "", "", "", "", "", "", f.text], tone: null })),
      ];
    }),
    empty: "Nothing is in progress or starting in this window.",
  };
}

/** §5.4's checks as a pack table: a measure that could not be taken is a dash, a fail is bad and a pass good. */
export function qualityTable(title: string, checks: CheckResult[]): PackTable {
  const score = qualityScore(checks);
  const verdict: Record<string, string> = { pass: "Pass", fail: "Fail", notApplicable: "Could not run", deselected: "Switched off" };
  return {
    title,
    notes: [`${score.passed} passed · ${score.failed} failed · ${score.notApplicable} could not run`],
    columns: [
      { name: "Check", width: 4 },
      { name: "Measured", width: 1.2, align: "right" },
      { name: "Threshold", width: 1.6 },
      { name: "Rows", width: 0.8, align: "right" },
      { name: "Note", width: 3 },
      { name: "Result", width: 1.2 },
    ],
    rows: checks.map((c) => ({
      cells: [`${c.ref} ${c.name}`, c.value === null ? "—" : String(Math.round(c.value * 100) / 100), c.threshold, String(c.rows.length), c.note ?? "", verdict[c.status] ?? c.status],
      tone: c.status === "fail" ? "bad" : c.status === "pass" ? "good" : null,
    })),
    empty: "No checks ran.",
  };
}

/** The change register as a pack table: a date that moved LATER is signed `+` and bad, earlier is good. */
export function changesTable(title: string, since: string, changes: RegisterEntry[]): PackTable {
  return {
    title,
    notes: [`Since “${since}”.`],
    columns: [
      { name: "Task", width: 4 },
      { name: "Change", width: 2 },
      { name: "Was", width: 1.6 },
      { name: "Now", width: 1.6 },
      { name: "Moved", width: 1, align: "right" },
    ],
    rows: changes.map((c) => ({ cells: [c.name, c.change, c.was, c.now, c.moved === null ? "" : days(c.moved, true)], tone: c.moved === null ? null : c.moved > 0 ? "bad" : c.moved < 0 ? "good" : null })),
    empty: "No task was added, removed or moved since then.",
  };
}

/**
 * Every scheduled row, as the change register will compare it next time.
 * ⚠ The task name is the sheet's FIRST column — the same reading `engine/lookahead.ts` makes.
 */
export function rowStateOf(sheet: Sheet, derived: ScheduleResult | null): PackRowState[] {
  if (!derived) return [];
  const nameCol = sheet.columns[0]?.id ?? "";
  return sheet.rows.flatMap((r) => {
    const t = derived.tasks.get(String(r.id));
    if (!t) return [];
    return [{ id: String(r.id), name: String(r.cells[nameCol] ?? ""), start: t.start, finish: t.finish, critical: t.critical, totalFloat: t.totalFloat }];
  });
}

/**
 * A count of days as the printed pack and the compare view write it: "−3d" with a TRUE minus, the sign §12.2's trend
 * arrows use (owner's ruling, 2026-09-24 — one document must not write the same idea two ways). `signed` adds "+" to a
 * positive count, for a MOVE; a float is not signed that way ("4d").
 */
export function days(n: number, signed = false): string {
  return `${n < 0 ? "−" : signed && n > 0 ? "+" : ""}${Math.abs(n)}d`;
}

/** "4d float", or BLANK for a finished row, which has no float (ruled 2026-10-02: blank, as the established schedulers show it). */
const floatText = (n: number | null): string => (n === null ? "" : `${days(n)} float`);

export interface RegisterEntry {
  name: string;
  change: string;
  was: string;
  now: string;
  /** Calendar days a date moved — later is positive. Null for a change that is not a move. */
  moved: number | null;
}

/**
 * §12.10's change register: what is different between the schedule the last pack printed and this
 * one — rows added and removed, starts and finishes moved, criticality gained or lost.
 * ⚠ Pure, and by row id, so a renamed task is a rename, not a removal and an addition.
 */
export function changeRegister(before: readonly PackRowState[], after: readonly PackRowState[]): RegisterEntry[] {
  const was = new Map(before.map((r) => [r.id, r]));
  const now = new Map(after.map((r) => [r.id, r]));
  const between = (a: string, b: string) => toDayIndex(b) - toDayIndex(a);
  const out: RegisterEntry[] = [];
  for (const r of after) {
    const p = was.get(r.id);
    if (!p) {
      out.push({ name: r.name, change: "Added", was: "", now: `${r.start} – ${r.finish}`, moved: null });
      continue;
    }
    if (p.name !== r.name) out.push({ name: r.name, change: "Renamed", was: p.name, now: r.name, moved: null });
    if (p.start !== r.start) out.push({ name: r.name, change: "Start moved", was: p.start, now: r.start, moved: between(p.start, r.start) });
    if (p.finish !== r.finish) out.push({ name: r.name, change: "Finish moved", was: p.finish, now: r.finish, moved: between(p.finish, r.finish) });
    if (p.critical !== r.critical) out.push({ name: r.name, change: r.critical ? "Became critical" : "No longer critical", was: floatText(p.totalFloat), now: floatText(r.totalFloat), moved: null });
  }
  for (const p of before) if (!now.has(p.id)) out.push({ name: p.name, change: "Removed", was: `${p.start} – ${p.finish}`, now: "", moved: null });
  return out;
}

/**
 * The milestone map's rows: every milestone, and the summaries above one so the map keeps its
 * phases. ⚠ Milestone as the ENGINE decides it (`role`), the reading both interchange exporters use.
 */
export function milestonesOnly(sheet: Sheet, derived: ScheduleResult | null): Sheet {
  if (!derived) return sheet;
  const byId = new Map(sheet.rows.map((r) => [String(r.id), r]));
  const keep = new Set<string>();
  for (const r of sheet.rows) {
    if (derived.tasks.get(String(r.id))?.role !== "milestone") continue;
    for (let at: (typeof sheet.rows)[number] | undefined = r; at && !keep.has(String(at.id)); at = at.parentId ? byId.get(String(at.parentId)) : undefined) keep.add(String(at.id));
  }
  return { ...sheet, rows: sheet.rows.filter((r) => keep.has(String(r.id))) };
}

