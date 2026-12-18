import { localToday, NO_ARGS, register, store } from "./context";
import { fontNoteOf, readyPlotContext } from "./plotContext";
import { z } from "zod";
import { lookaheadReaders } from "../../model/lookaheadReaders";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { arrayBufferToBase64 } from "../../ipc/commands";
import { lookaheadFor } from "../../engine/lookahead";
import { anchorLabel, lengthLabel, LOOKAHEAD_MAX_DAYS, LOOKAHEAD_PRESETS, LOOKAHEAD_PRINT_SIZES, LOOKAHEAD_STARTS, LOOKAHEAD_TARGETS, LookaheadSettingsSchema, type LookaheadSettings, type LookaheadWindow } from "../../model/lookAheadSettings";
import { ReportBuilder, summarize } from "../../io/fidelity";
import { exportTemplateJson, useOutputStore } from "../../state/outputStore";
import { applyDock, captureDock, openPanel, showCalendar } from "../../model/viewSurfaces";
import { useSettingsStore } from "../../state/settingsStore";
import { bytesToBase64 } from "../../sync/publish";
import type { GanttImagePlan, GanttImageRequest } from "../ganttImage";
import { timelineVisible } from "../../model/timelineSurface";
import { PAGE_SIZE_IDS } from "../../model/pageSize";

/** The presets in words — "1, 2, 3, 4, 6, 8 and 12". */
const PRESET_WORDS = `${LOOKAHEAD_PRESETS.slice(0, -1).join(", ")} and ${LOOKAHEAD_PRESETS[LOOKAHEAD_PRESETS.length - 1]}`;

/**
 * The look-ahead's parameters — ONE schema, so the export cannot be asked for a different window
 * than the list. ⚠ Every field is optional and an omitted one is the schedule's REMEMBERED setting
 * (`Sheet.lookAhead`, 2026-10-03) — so an agent asking for "the look-ahead" gets the one the
 * site agreed to read, and the defaults of a schedule nobody has touched are the old ones exactly
 * (3 weeks from the data date, predecessors on).
 */
const LOOKAHEAD_PARAMS = z.object({
  weeks: z.number().positive().optional().describe(`Window length in weeks. The presets are ${PRESET_WORDS}. Omitted: the schedule's remembered length`),
  days: z.number().int().min(1).max(LOOKAHEAD_MAX_DAYS).optional().describe("Window length in days, instead of weeks"),
  start: z.enum(LOOKAHEAD_STARTS).optional().describe("Where the window opens: dataDate (the default), today, or nextMonday"),
  offsetWeeks: z.number().int().optional().describe("Whole weeks the window is stepped from where it opens (negative is earlier). Omitted: the step the view is using now"),
  dataDate: z.string().optional().describe("Defaults to the sheet's data date, then the project start"),
  groupBy: z.string().nullable().optional().describe("Column id — area, contractor, trade, anything; null for one list"),
  includePredecessors: z.boolean().optional(),
});
type LookaheadParams = z.infer<typeof LOOKAHEAD_PARAMS>;

/** The remembered settings with a call's overrides on top. ⚠ Not written anywhere — reads stay reads. */
function settingsWith(p: LookaheadParams): LookaheadSettings | { error: string } {
  if (p.weeks !== undefined && p.days !== undefined) return { error: "Give the window in weeks or in days, not both." };
  const saved = LookaheadSettingsSchema.parse(store().sheet.lookAhead ?? {});
  return {
    ...saved,
    ...(p.weeks !== undefined ? { length: p.weeks, unit: "weeks" as const } : {}),
    ...(p.days !== undefined ? { length: p.days, unit: "days" as const } : {}),
    ...(p.start !== undefined ? { start: p.start } : {}),
    ...(p.groupBy !== undefined ? { groupBy: p.groupBy } : {}),
    ...(p.includePredecessors !== undefined ? { includePredecessors: p.includePredecessors } : {}),
  };
}

/**
 * The look-ahead every action answers from, built once.
 *
 * ⚠ The readers come from `lookaheadReaders` — the same set the panel and the
 * pack take — so a flag the panel shows is a flag the workbook carries.
 * ⚠ Through `lookaheadFor`, the one entry point the panel and the main view's look-ahead mode use,
 * so "the look-ahead" is the same window whichever door asked for it.
 */
function buildLookahead(p: LookaheadParams) {
  const { sheet, derived } = store();
  if (!derived) return { error: "This sheet has no schedule enabled." };
  const settings = settingsWith(p);
  if ("error" in settings) return settings;
  const built = lookaheadFor(sheet, derived, settings, {
    today: localToday(),
    offsetWeeks: p.offsetWeeks ?? store().view.lookAhead?.offsetWeeks ?? 0,
    ...(p.dataDate ? { dataDate: p.dataDate } : {}),
    ...lookaheadReaders(sheet, useResourcePoolStore.getState().pool),
  });
  return { sheet, derived, settings, ...built, fallback: built.dataDateIsFallback };
}

/** What every look-ahead action says about the window it used — so an answer always names its anchor. */
function windowSummary(settings: LookaheadSettings, w: LookaheadWindow, fallback: boolean) {
  return {
    window: `${w.from} → ${w.to}`,
    length: lengthLabel(settings),
    anchoredTo: anchorLabel(w, { dataDateIsFallback: fallback }),
    offsetWeeks: w.offsetWeeks,
  };
}

register({
  name: "schedule.lookAhead",
  title: "Look-ahead…",
  summary: "A rolling window from the data date: what is active or starting, and the unstarted work holding it up",
  description:
    "The construction working artifact: a rolling window — from the data date, today or next Monday, stepped by whole weeks — showing what is active or starting, PLUS the unstarted predecessors holding it up, which is the part a plain date filter hides. Grouped by any column. Each row carries its constraint flags — what would stop it starting, from this schedule's own data: an unfinished predecessor, a start constraint after the data date, the date a resource with a lead time has to be ordered by, or nobody assigned while resourcing is on. Open RFIs, submittals, permits and document approvals are kept in Record and are not flagged here. Omitted parameters are the schedule's remembered look-ahead settings (schedule.setLookAhead).",
  kind: "read",
  params: LOOKAHEAD_PARAMS,
  handler: (params) => {
    const built = buildLookahead(params);
    if ("error" in built) return built;
    const { la } = built;
    return {
      ...windowSummary(built.settings, built.window, built.fallback),
      counts: la.counts,
      groups: la.groups.map((g) => ({
        group: g.key,
        rows: g.rows.map((r) => ({
          name: r.name,
          reason: r.reason,
          start: r.start,
          finish: r.finish,
          totalFloat: r.totalFloat,
          critical: r.critical,
          // §5.5's foreman fields. Omitted rather than sent as null, so an agent
          // reading the result is not told a row has no crew when nobody asked.
          ...(r.crew ? { crew: r.crew } : {}),
          ...(r.owner ? { owner: r.owner } : {}),
          // The sentence a foreman needs: what this is holding up.
          blocking: r.blocking.map(
            (id) => la.rows.find((x) => x.rowId === id)?.name ?? id,
          ),
          // §5.5's constraint flags. ⚠ ALWAYS present, unlike crew: they are
          // computed for every row, so an empty list is an answer, not silence.
          constraints: r.flags.map((f) => ({ kind: f.kind, text: f.text })),
        })),
      })),
    };
  },
});

register({
  name: "schedule.exportLookAheadXlsx",
  title: "Export the look-ahead as a spreadsheet…",
  summary: "The look-ahead as a spreadsheet, with each row's constraints in its own column",
  description:
    "The look-ahead as an .xlsx workbook: the same window, rows and grouping as the look-ahead, one row per task — why it is there, its dates, float, crew, owner, what it is holding up, and a Constraints column listing what would stop it starting. The first row states the window and the data date it rolled from. Values only, no formulas. Returns the workbook base64-encoded, because it is bytes and JSON is not.",
  kind: "read",
  params: LOOKAHEAD_PARAMS,
  handler: async (params) => {
    const built = buildLookahead(params);
    if ("error" in built) return built;
    const { sheet, la, dataDate, fallback, settings } = built;
    const report = new ReportBuilder("XLSX", "export");
    const groupBy = settings.groupBy;
    const { toLookaheadXlsx } = await import("../../io/export/lookaheadXlsx");
    const bytes = toLookaheadXlsx({
      la,
      sheetName: sheet.name,
      dataDate,
      dataDateIsFallback: fallback,
      groupName: groupBy ? (sheet.columns.find((c) => c.id === groupBy)?.name ?? null) : null,
      now: Date.now(),
      report,
    });
    const fidelity = report.build(la.rows.length);
    return {
      filename: `${sheet.name || "schedule"} look-ahead ${la.from}.xlsx`,
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      artifact: "xlsx" as const,
      rows: la.rows.length,
      bytes: bytes.length,
      summary: summarize(fidelity),
      fidelity,
      // ⚠ Named so nobody mistakes it for text, as `file.exportXlsx` does.
      base64: bytesToBase64(bytes),
    };
  },
});

/**
 * The settings `schedule.setLookAhead` and `view.lookAhead` both write — ONE parser for both.
 * ⚠ Whole numbers here, unlike the read's `weeks`: a remembered length is what a person picked from
 * a preset or typed into a labelled field, and neither produces 2.5 weeks.
 */
const LOOKAHEAD_SET_PARAMS = z.object({
  weeks: z.number().int().min(1).max(Math.floor(LOOKAHEAD_MAX_DAYS / 7)).optional().describe(`Window length in weeks — the presets are ${PRESET_WORDS}, any whole number up to 52 is allowed`),
  days: z.number().int().min(1).max(LOOKAHEAD_MAX_DAYS).optional().describe("Window length in days, instead of weeks"),
  start: z.enum(LOOKAHEAD_STARTS).optional().describe("Where the window opens: dataDate, today, or nextMonday"),
  groupBy: z.string().nullable().optional().describe("Column id to group by, or null for one list"),
  includePredecessors: z.boolean().optional(),
  printSize: z.enum(LOOKAHEAD_PRINT_SIZES).optional().describe("The wall print's page size"),
  step: z.number().int().optional().describe("Step the window by this many whole weeks (negative is earlier). Not saved"),
  offsetWeeks: z.number().int().optional().describe("Set the step outright; 0 puts the window back on its anchor. Not saved"),
});
type LookaheadSetParams = z.infer<typeof LOOKAHEAD_SET_PARAMS>;

/** Write what a set call asked for. Returns a refusal, or nothing. */
function applyLookaheadSettings(p: LookaheadSetParams): { error: string } | null {
  if (p.weeks !== undefined && p.days !== undefined) return { error: "Give the window in weeks or in days, not both." };
  if (p.step !== undefined && p.offsetWeeks !== undefined) return { error: "Give step or offsetWeeks, not both." };
  if (typeof p.groupBy === "string" && !store().sheet.columns.some((c) => c.id === p.groupBy)) {
    return { error: `No column "${p.groupBy}" on this sheet to group by.` };
  }
  const patch: Partial<LookaheadSettings> = {
    ...(p.weeks !== undefined ? { length: p.weeks, unit: "weeks" as const } : {}),
    ...(p.days !== undefined ? { length: p.days, unit: "days" as const } : {}),
    ...(p.start !== undefined ? { start: p.start } : {}),
    ...(p.groupBy !== undefined ? { groupBy: p.groupBy } : {}),
    ...(p.includePredecessors !== undefined ? { includePredecessors: p.includePredecessors } : {}),
    ...(p.printSize !== undefined ? { printSize: p.printSize } : {}),
  };
  if (Object.keys(patch).length) store().setLookAheadSettings(patch);
  if (p.step !== undefined) store().stepLookAhead(p.step);
  if (p.offsetWeeks !== undefined) store().stepLookAhead(p.offsetWeeks, true);
  return null;
}

/** The window and rows the CURRENT settings and step open — what a set call reports back. */
function currentLookahead() {
  const built = buildLookahead({});
  if ("error" in built) return built;
  return { ...windowSummary(built.settings, built.window, built.fallback), settings: built.settings, rows: built.la.rows.length, counts: built.la.counts };
}

register({
  name: "schedule.setLookAhead",
  title: "Set the look-ahead window",
  summary: "Choose the look-ahead's length, where it starts, its grouping and whether predecessors come too — remembered with the schedule",
  description:
    `Change the look-ahead's settings. Length (weeks — the presets are ${PRESET_WORDS} — or days), start (dataDate, today or nextMonday), groupBy, includePredecessors and the wall print's printSize are REMEMBERED WITH THE SCHEDULE and saved in the file. They are not an undo step and undo does not roll them back: choosing a window is not an edit to the programme. step / offsetWeeks move the window by whole weeks and are NOT saved — they are where you are looking now, and the answer always says what the window is anchored to and how far it has been stepped. If the main view is showing the look-ahead, it follows.`,
  kind: "mutate",
  params: LOOKAHEAD_SET_PARAMS,
  handler: (params) => {
    if (!store().derived) return { error: "This sheet has no schedule enabled." };
    const refused = applyLookaheadSettings(params);
    if (refused) return refused;
    return currentLookahead();
  },
});

register({
  name: "view.lookAhead",
  title: "Show the look-ahead in the Gantt or Calendar",
  summary: "Put the main Gantt (with the grid) or the Calendar into look-ahead mode, or leave it",
  description:
    "Look-ahead mode for the MAIN view. on (the default): the schedule — grid and Gantt together — and the calendar show only the look-ahead's rows (the unstarted predecessors too when that setting is on, ringed in the danger colour), the Gantt's timescale is fitted to the window with the data date marked, the calendar opens on the window's weeks, and a banner names the window and what it is anchored to. `in` says which surface to bring forward (gantt, the default, or calendar). Any window parameter is applied and remembered first, exactly as schedule.setLookAhead does. on: false leaves the mode and restores the view exactly as it was — filter, sort, grouping, zoom, divider and which panels were open — because the mode never changed any of them. Esc with the schedule or calendar in front does the same.",
  kind: "mutate",
  params: LOOKAHEAD_SET_PARAMS.extend({
    on: z.boolean().optional().describe("true (the default) to show the look-ahead, false to leave it"),
    in: z.enum(LOOKAHEAD_TARGETS).optional().describe("Which surface to bring forward. Default gantt"),
  }),
  handler: ({ on, in: target, ...settings }) => {
    if (on === false) {
      const was = store().exitLookAhead();
      if (!was) return { on: false, note: "The look-ahead was not showing." };
      // ⚠ The dock back as it was — a calendar the look-ahead opened is closed again, and the
      // panel that was in front is in front again.
      if (was.restoreDock) applyDock(was.restoreDock);
      return { on: false, restored: true };
    }
    if (!store().derived) return { error: "This sheet has no schedule enabled, so there is no look-ahead to show." };
    const refused = applyLookaheadSettings(settings);
    if (refused) return refused;
    const into = target ?? "gantt";
    // ⚠ Captured every time, and the STORE keeps the first (`showLookAhead`): switching Gantt →
    // Calendar must still exit to the view from before either. One place decides that, not two —
    // a mutation run found this call site's own copy of the rule could never be told apart.
    const restoreDock = captureDock();
    let restoreSplit: number | null = null;
    if (into === "gantt") {
      // ⚠ A divider taken to the grid-only extreme hides the Gantt the button promised; open it to
      // the default and put it back on Exit.
      const split = store().view.splitRatio;
      if (split !== null && split >= 0.95) {
        restoreSplit = split;
        store().setSplitRatio(null);
      }
      openPanel("schedule");
    } else {
      showCalendar();
    }
    store().showLookAhead({ target: into, restoreDock, restoreSplit });
    const now = currentLookahead();
    return { on: true, in: into, ...now };
  },
});

register({
  name: "schedule.exportLookAheadPdf",
  title: "Export the look-ahead as a wall print (PDF)…",
  summary: "The look-ahead as a large-format PDF with bars over the window, plus each row's constraints in full",
  description:
    "The look-ahead as a PDF for the site wall: page 1 is the look-ahead plotted ONE PAGE WIDE on a large sheet (A1 unless printSize or the remembered setting says otherwise) — bars over the window, the data date marked, and the foreman's columns beside them: why each row is there, start, finish, crew, owner and constraints, with the type scaled up with the sheet so it reads from across a room. The pages after it list every row's constraints one per line, on A3 pages, because a plotted cell is a single line. The same window, rows and grouping as the look-ahead. Returns the document base64-encoded, because a PDF is bytes and JSON is not.",
  kind: "read",
  params: LOOKAHEAD_PARAMS.extend({
    printSize: z.enum(LOOKAHEAD_PRINT_SIZES).optional().describe("Page size for the wall sheet. Omitted: the remembered setting (A1 by default)"),
    templateId: z.string().optional().describe("The output template to take the house style from. Omitted: the active one"),
  }),
  handler: async ({ printSize, templateId, ...params }) => {
    const built = buildLookahead(params);
    if ("error" in built) return built;
    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const settings = printSize ? { ...built.settings, printSize } : built.settings;
    const printInput = {
      sheet: built.sheet,
      result: built.derived,
      la: built.la,
      settings,
      window: built.window,
      dataDate: built.dataDate,
      dataDateIsFallback: built.fallback,
      template: ctx.template,
    };
    const [
      { plot },
      { tablePages },
      { pagesToPdf },
      { lookAheadPrintSheet, lookAheadPrintTemplate, wallPrintPages, windowedResult },
      { lookaheadTable },
      { ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY },
    ] = await Promise.all([
      import("../../output/plot"),
      import("../../output/packPages"),
      import("../../output/pdf"),
      import("../lookAheadPrint"),
      import("../pack"),
      import("../../output/faceStore"),
    ]);
    const out = plot({
      ...ctx.input,
      template: lookAheadPrintTemplate(printInput),
      sheet: lookAheadPrintSheet(printInput),
      result: windowedResult(built.derived, built.window),
      // ⚠ The data date as the look-ahead judged it, so the line on the sheet is the one the
      // constraints were measured against — and no underlays: a site plan is the programme's.
      dataDate: built.dataDate,
      underlays: [],
    });
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const title = `${lengthLabel(settings)} look-ahead — constraints`;
    const table = tablePages({
      table: lookaheadTable(title, built.la),
      style: { size: "A3 landscape", family: SHIPPED_FAMILY, measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined },
    });
    // ⚠ Through `wallPrintPages`: the wall sheet's caption counts sheets, not this PDF's pages.
    const pages = wallPrintPages(out.pages, table);
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    return {
      filename: `${built.sheet.name || "schedule"} look-ahead ${built.window.from}.pdf`,
      mime: "application/pdf",
      artifact: "pdf" as const,
      ...windowSummary(settings, built.window, built.fallback),
      printSize: settings.printSize,
      rows: built.la.rows.length,
      pages: pages.length,
      wallSheets: out.pages.length,
      bytes: bytes.length,
      // ⚠ Named so nobody mistakes it for text. It is a PDF, base64-encoded.
      base64: bytesToBase64(bytes),
      ...fontNoteOf(ctx.template),
    };
  },
});

// ---------------------------------------------------------------------------
// Output — spec.md §12
// ---------------------------------------------------------------------------


register({
  name: "output.listTemplates",
  title: "Output templates…",
  summary: "The output templates available, each owning its page setup, columns, timescale and styles",
  description:
    "The output templates available. A template owns page setup, columns, timescale, styles and its own filter, and owns NO data — which is why one sheet yields a 40-page A3 working schedule and a one-page board slide that cannot disagree.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { templates, activeId } = useOutputStore.getState();
    return {
      active: activeId,
      templates: templates.map((t) => ({
        id: t.id,
        name: t.name,
        family: t.family,
        page: `${t.page.sizeId} ${t.page.orientation}`,
        filter: t.search || null,
      })),
    };
  },
});

register({
  name: "output.selectTemplate",
  title: "Use output template",
  summary: "Make a template the active one for preview and export",
  description: "Make a template the active one for preview and export.",
  kind: "mutate",
  params: z.object({ templateId: z.string() }),
  handler: ({ templateId }) => {
    const found = useOutputStore.getState().templates.some((t) => t.id === templateId);
    if (!found) return { error: `No output template "${templateId}"` };
    useOutputStore.getState().setActive(templateId);
    return { active: templateId };
  },
});

/**
 * ⚠ **§12's whole template was panel-only** — page size, orientation, fit,
 * scale, the three timescale tiers, palette, bar height and shape, progress
 * style, milestone, baseline bar, row banding, the annotation defaults. Fifteen
 * hand-written setters in `OutputSettings` and not one action (invariant 9).
 *
 * ⚠ **Path-addressed, and NOT backed by a declaration tree.** §18's settings got
 * one action because `SETTINGS_TREE` already existed and the panel renders from
 * it. `OutputSettings` renders hand-written controls, so a tree here would be a
 * SECOND source of truth that drifts the first time someone adds a control.
 * `OutputTemplateSchema` is the declaration instead: `.strict()`, no `.catch()`
 * anywhere, so it genuinely rejects both bad values and bogus paths — which is
 * exactly what `UserSettings` could not do.
 */
register({
  name: "output.setTemplate",
  title: "Change an output template",
  summary: "Change one property of an output template",
  description:
    "Set any property of an output template by dotted path — `page.size`, `bar.height`, `timescale.tier1.unit`, and so on. Call `output.listTemplates` for the templates. ⚠ A SHIPPED family cannot be edited (it is the reference your own is compared against) — duplicate it first with `output.duplicateTemplate`. ⚠ An unknown path or a value the schema refuses is rejected with the reason, and nothing changes.",
  kind: "mutate",
  params: z.object({
    template: z.string().optional().describe("Name or id; omit for the active one"),
    path: z.string().describe("Dotted path, e.g. page.orientation"),
    value: z.unknown(),
  }),
  handler: async ({ template, path, value }) => {
    const out = useOutputStore.getState();
    const t = template
      ? (out.templates.find((x) => x.id === template) ??
        out.templates.find((x) => x.name === template))
      : out.templates.find((x) => x.id === out.activeId);
    if (!t) return { error: `No template: ${template}` };
    const { OutputTemplateSchema, isTemplateLocked, readTemplatePath, writeTemplatePath } =
      await import("../../output/template");
    // The panel greys its controls on exactly this test; the action must refuse
    // on the same one or the two disagree about what is editable.
    if (isTemplateLocked(t)) {
      return {
        error: `“${t.name}” is a shipped ${t.family} template and stays as it shipped. Duplicate it first.`,
      };
    }

    const next = writeTemplatePath(t, path, value);
    if (!next) return { error: `No such path: ${path}` };
    const parsed = OutputTemplateSchema.safeParse(next);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { error: `${path} rejected that value: ${issue?.message ?? "invalid"}` };
    }

    const was = readTemplatePath(t, path);
    out.update(t.id, parsed.data);
    return { template: t.name, path, value: readTemplatePath(parsed.data, path), was };
  },
});

register({
  name: "output.newTemplate",
  title: "New output template…",
  summary: "Create a new blank output template using the default page size",
  description:
    "Create a new blank custom output template. Uses `pageSize` when given, otherwise `output.defaultPageSize` from Settings ▸ Output ▸ Export.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).describe("Name for the new output template"),
    pageSize: z.enum(PAGE_SIZE_IDS).optional().describe("Optional page size id override; defaults to Settings"),
  }),
  handler: ({ name, pageSize }) => {
    const id = useOutputStore.getState().create(name, pageSize);
    const created = useOutputStore.getState().templates.find((t) => t.id === id);
    return { id, name: created?.name ?? name, pageSize: created?.page.sizeId ?? null };
  },
});

register({
  name: "output.duplicateTemplate",
  title: "Duplicate output template…",
  summary: "Copy an output template under a new name",
  description:
    "Copy a template under a new name. Two families ship precisely because most people will only ever adjust a shipped one — so adjusting means duplicating, never editing what shipped.",
  kind: "mutate",
  params: z.object({ templateId: z.string(), name: z.string().min(1) }),
  handler: ({ templateId, name }) => {
    const from = useOutputStore.getState().templates.find((t) => t.id === templateId);
    if (!from) return { error: `No output template "${templateId}"` };
    return { id: useOutputStore.getState().duplicate(templateId, name) };
  },
});

register({
  name: "output.preview",
  title: "Preview output…",
  summary: "Plot the current schedule through a template and open the preview",
  description:
    "Plot the current schedule through a template and open the preview. Returns the page count and what the template's own filter removed, so an agent can see the shape of the artifact without rendering it.",
  kind: "read",
  params: z.object({ templateId: z.string().optional() }),
  handler: async ({ templateId }) => {
    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const { plot } = await import("../../output/plot");
    const out = plot(ctx.input);
    useOutputStore.getState().openPreview(ctx.template.id);
    return {
      template: ctx.template.name,
      pages: out.pageCount,
      rows: out.rowCount,
      // Invariant 8 — no silent truncation. A template that quietly printed 12
      // of 400 rows would look like a tidy programme rather than a filtered one.
      rowsRemovedByFilter: out.rowsFiltered,
      pageSize: `${out.pages[0]?.widthMm}×${out.pages[0]?.heightMm}mm`,
      ...fontNoteOf(ctx.template),
    };
  },
});

register({
  name: "output.exportSvg",
  title: "Export as SVG…",
  summary: "Plot to vector SVG, one document per page",
  description:
    "Plot to vector SVG, one document per page (optionally with semantic named vector layers for illustration and page-layout editors). Returns the documents themselves, so an agent gets the artifact rather than a path it cannot read.",
  kind: "read",
  params: z.object({
    templateId: z.string().optional(),
    page: z.number().optional().describe("1-based. Omit for every page."),
    layered: z.boolean().optional().describe("Emit named semantic <g> layers (Chrome, Grid, Timescale, Links, Task Bars, Annotations) for vector and layout editors."),
    compactGrid: z.boolean().optional().describe("Limit plotted grid columns to Task, Duration, Start, and Finish for compact embedded dashboard previews."),
  }),
  handler: async ({ templateId, page, layered, compactGrid }) => {
    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const [{ plot }, { pagesToSvg }] = await Promise.all([
      import("../../output/plot"),
      import("../../output/svg"),
    ]);
    let plotInput = ctx.input;
    if (compactGrid) {
      const cols = ctx.input.sheet.columns;
      const picked = [
        cols[0],
        cols.find((c) => c.system === "duration"),
        cols.find((c) => c.system === "start"),
        cols.find((c) => c.system === "finish"),
      ].filter((c): c is NonNullable<typeof c> => Boolean(c));
      const uniqueIds = [...new Set(picked.map((c) => c.id))];
      const fallbackIds = cols.filter((c) => !c.hidden).slice(0, 4).map((c) => c.id);
      const compactIds = uniqueIds.length >= 2 ? uniqueIds : fallbackIds;
      if (compactIds.length > 0) {
        plotInput = {
          ...ctx.input,
          template: {
            ...ctx.template,
            columnIds: compactIds,
          },
        };
      }
    }
    const out = plot(plotInput);
    const pages = page ? out.pages.filter((p) => p.index === page) : out.pages;
    if (page && pages.length === 0) return { error: `No page ${page}; the plot has ${out.pageCount}.` };
    return {
      template: ctx.template.name,
      pageCount: out.pageCount,
      documents: pagesToSvg(pages, layered ? { layered: true, title: ctx.template.name } : undefined),
      ...fontNoteOf(ctx.template),
    };
  },
});

register({
  name: "output.exportSvgZip",
  title: "Export as SVG ZIP…",
  summary: "Bundle every plotted SVG page into one layered ZIP archive",
  description:
    "Plot every page of the selected output template to vector SVG (with semantic named vector layers by default) and bundle all pages into one ZIP archive, returned base64-encoded.",
  kind: "read",
  params: z.object({
    templateId: z.string().optional(),
    layered: z.boolean().optional().describe("Emit named semantic <g> layers per SVG page (defaults to true)."),
  }),
  handler: async ({ templateId, layered }) => {
    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const [{ plot }, { pagesToSvg }, { zipFiles }] = await Promise.all([
      import("../../output/plot"),
      import("../../output/svg"),
      import("../../output/zip"),
    ]);
    const out = plot(ctx.input);
    const isLayered = layered ?? true;
    const docs = pagesToSvg(out.pages, isLayered ? { layered: true, title: ctx.template.name } : undefined);
    const stem = (ctx.template.name || "plot").replace(/[^\w-]+/g, "_");
    const enc = new TextEncoder();
    const entries = docs.map((svg, i) => ({
      name: docs.length === 1 ? `${stem}.svg` : `${stem}-page${i + 1}.svg`,
      data: enc.encode(svg),
    }));
    const bytes = zipFiles(entries, new Date());
    return {
      template: ctx.template.name,
      pages: out.pageCount,
      layered: isLayered,
      bytes: bytes.length,
      base64: bytesToBase64(bytes),
      ...fontNoteOf(ctx.template),
    };
  },
});

register({
  name: "output.exportPng",
  title: "Export as PNG…",
  summary: "Rasterise one plotted page to a PNG image",
  description:
    "Rasterise one plotted page to PNG (the drop-into-a-deck path). Returns the image as a base64 data URL, so an agent gets the artifact rather than a path it cannot read. One page per call — a raster is large, and PNG is meant for any single output.",
  kind: "read",
  params: z.object({
    templateId: z.string().optional(),
    page: z.number().optional().describe("1-based. Defaults to the first page."),
    scale: z
      .number()
      .optional()
      .describe("Pixels per page pixel. 1 is as-designed; 2 is the UI's default, for a slide."),
  }),
  /**
   * ⚠⚠ **The only action in this file that cannot run headless.** `pageToPng`
   * rasterises through `Image` and `canvas` — `output/png.ts` says so and calls
   * itself "the boundary where `output/`'s purity stops". The conductor runs
   * inside the app, so those exist; a future headless agent runner would get the
   * refusal below rather than a confusing DOM error.
   *
   * ⚠ **Added because §12.11 pairs PNG WITH SVG** — "any single output at a
   * chosen resolution" — and an agent could reach `exportSvg` and `exportPdf`
   * but not this one, while the UI offered all three. The asymmetry was the
   * defect, not a missing feature.
   */
  handler: async ({ templateId, page, scale }) => {
    if (typeof document === "undefined") {
      return {
        error:
          "PNG needs a canvas to rasterise into, so this one only works with the app running. Use output.exportSvg for a headless artifact.",
      };
    }
    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const [{ plot }, { pageToPng }] = await Promise.all([
      import("../../output/plot"),
      import("../../output/png"),
    ]);
    const out = plot(ctx.input);
    const wanted = page ?? 1;
    const target = out.pages.find((p) => p.index === wanted);
    if (!target) return { error: `No page ${wanted}; the plot has ${out.pageCount}.` };
    const blob = await pageToPng(target, scale === undefined ? {} : { scale });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return {
      template: ctx.template.name,
      page: wanted,
      pageCount: out.pageCount,
      bytes: bytes.byteLength,
      // ⚠ A data URL rather than bare base64: it is what an agent can hand
      // straight to anything that renders an image, and it carries its own type.
      dataUrl: `data:image/png;base64,${arrayBufferToBase64(bytes.buffer as ArrayBuffer)}`,
      ...fontNoteOf(ctx.template),
    };
  },
});

// ---------------------------------------------------------------------------
// The Gantt as a picture — Copy Gantt as image, and a PNG at a chosen size (2026-10-06).
// ⚠ The planning is `conductor/ganttImage.ts` and the layout `output/ganttImage.ts`; these two
// registrations gather the inputs and do the impure steps — the raster and the clipboard.
// ---------------------------------------------------------------------------


const GANTT_IMAGE_PARAMS = z
  .object({
    range: z
      .enum(["visible", "programme", "custom"])
      .optional()
      .describe("visible (the default): the dates scrolled into view on the Gantt; programme: the whole programme; custom: from and to."),
    from: z.string().optional().describe("For range custom: the first date, YYYY-MM-DD."),
    to: z.string().optional().describe("For range custom: the last date, YYYY-MM-DD."),
    rows: z.enum(["view", "all"]).optional().describe("view (the default): the rows the schedule view shows, filter and folding applied; all: every row."),
    grid: z.boolean().optional().describe("Draw the grid's visible columns beside the bars. Default false: task names, bars and the timescale."),
    theme: z.enum(["light", "app"]).optional().describe("light (the default): the output template's own colours, for slides and print; app: the app's current theme."),
    titleBlock: z.boolean().optional().describe("Draw the title block (schedule name, dates, data date). Default false."),
    width: z.number().optional().describe("Image width in pixels — wins over scale. The dialog offers 1280, 1920, 3840."),
    scale: z.number().optional().describe("Pixels per screen pixel: 2 is a crisp copy for a slide."),
  })
  .strict();

type GanttImageParams = z.infer<typeof GANTT_IMAGE_PARAMS>;

/** The request, from the action's params — the defaults are the copy's: what you see, at 2×. */
export function ganttImageRequest(p: GanttImageParams, fallbackWidth?: number): GanttImageRequest | { error: string } {
  if (p.range === "custom" && (!p.from || !p.to)) return { error: "A custom range needs both dates — from and to, as YYYY-MM-DD." };
  return {
    range: p.range === "custom" ? { from: p.from!, to: p.to! } : (p.range ?? "visible"),
    rows: p.rows ?? "view",
    grid: p.grid ?? false,
    theme: p.theme ?? "light",
    titleBlock: p.titleBlock ?? false,
    width: p.width ?? (p.scale === undefined ? fallbackWidth : undefined),
    scale: p.scale,
  };
}

/** Everything a Gantt image needs from the app — the active template's face loaded first. */
async function ganttImagePlan(p: GanttImageParams, fallbackWidth?: number): Promise<GanttImagePlan | { error: string }> {
  const req = ganttImageRequest(p, fallbackWidth);
  if ("error" in req) return req;
  const [{ planGanttImage }, ctx] = await Promise.all([
    import("../ganttImage"),
    readyPlotContext(),
  ]);
  if ("error" in ctx) return { error: String(ctx.error) };
  return planGanttImage(req, {
    sheet: ctx.input.sheet,
    result: ctx.input.result,
    template: ctx.template,
    baseline: ctx.input.baseline,
    dataDate: ctx.input.dataDate,
    measure: ctx.input.measure,
    underlays: ctx.input.underlays,
    viewport: timelineVisible(),
    appTheme: useSettingsStore.getState().settings.theme,
  });
}

const NEEDS_CANVAS = "An image needs a canvas to draw into, so this only works with the app running. Use output.exportSvg for a headless artifact.";

/** The fields both image actions return — the picture, its size and what it shows. */
async function ganttImageResult(plan: GanttImagePlan, bytes: Uint8Array, verb: string) {
  const [{ ganttImageFilename }, { imageSummary }] = await Promise.all([
    import("../ganttImage"),
    import("../../output/ganttImage"),
  ]);
  return {
    rows: plan.rows,
    from: plan.from,
    to: plan.to,
    width: plan.canvas.width,
    height: plan.canvas.height,
    scale: Math.round(plan.canvas.scale * 1000) / 1000,
    bytes: bytes.byteLength,
    filename: ganttImageFilename(store().sheet.name),
    summary: imageSummary(verb, plan.rows, plan.from, plan.to, plan.canvas.width, plan.canvas.height),
    notes: plan.notes,
    dataUrl: `data:image/png;base64,${bytesToBase64(bytes)}`,
  };
}

register({
  name: "output.copyImage",
  title: "Copy Gantt as image",
  summary: "Copy the Gantt — the rows and dates on screen — to the clipboard as a picture",
  description:
    "Draw the Gantt as a PNG and put it on the clipboard, ready to paste into a slide or a mail. By default it is what you see: the rows the schedule view shows (filter and folding applied) across the dates scrolled into view, with task names, bars and the timescale, in the output template's light colours, at twice screen resolution. It is drawn by the same plotter as every printed Gantt, not a screenshot. When the clipboard refuses, the result carries the image to save instead (copied: false, and clipboardError says why) — it never fails silently. Also returns the image as a data URL.",
  kind: "read",
  params: GANTT_IMAGE_PARAMS,
  handler: async (p) => {
    if (typeof document === "undefined") return { error: NEEDS_CANVAS };
    const { pageToPng, writePngToClipboard } = await import("../../output/png");
    // ⚠ The clipboard write starts NOW, holding the promise of the image (`writePngToClipboard`),
    // because a browser allows it only close to the click — the drawing can take longer than that.
    const planned = ganttImagePlan(p);
    const png = planned.then((plan) => ("error" in plan ? Promise.reject(new Error(plan.error)) : pageToPng(plan.page, { scale: plan.canvas.scale })));
    const clip = writePngToClipboard(png);
    const plan = await planned;
    if ("error" in plan) return plan;
    let blob: Blob;
    try {
      blob = await png;
    } catch (e) {
      return { error: `The image could not be drawn: ${e instanceof Error ? e.message : String(e)}` };
    }
    const outcome = await clip;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const result = await ganttImageResult(plan, bytes, outcome.copied ? "Copied" : "Drew");
    return outcome.copied
      ? { copied: true, ...result }
      : { copied: false, clipboardError: outcome.reason, ...result };
  },
});

register({
  name: "output.exportImage",
  title: "Export Gantt as PNG…",
  summary: "Draw the Gantt as a PNG at a chosen width, for a slide or a screen",
  description:
    "Draw the Gantt as one PNG at a chosen size — width in pixels (1280, 1920 and 3840 are the usual) or a scale — over the dates scrolled into view, the whole programme or a custom range, for the view's rows or every row. The same picture as Copy Gantt as image, drawn by the plotter. Defaults to 1920 wide. Returns the image as a data URL.",
  kind: "read",
  params: GANTT_IMAGE_PARAMS,
  handler: async (p) => {
    if (typeof document === "undefined") return { error: NEEDS_CANVAS };
    const [{ pageToPng }, plan] = await Promise.all([
      import("../../output/png"),
      ganttImagePlan(p, 1920),
    ]);
    if ("error" in plan) return plan;
    const blob = await pageToPng(plan.page, { scale: plan.canvas.scale });
    return await ganttImageResult(plan, new Uint8Array(await blob.arrayBuffer()), "Drew");
  },
});

register({
  name: "output.exportPdf",
  title: "Export as PDF…",
  summary: "Plot every page to a single PDF",
  description:
    "Plot to a single vector PDF — every page of the artifact in one file. Returns the document base64-encoded, because a PDF is bytes and JSON is not; decode it to get the file. Fonts are the standard 14 (Helvetica), not the template's.",
  kind: "read",
  params: z.object({
    templateId: z.string().optional(),
    titleBlock: z.boolean().optional(),
    sheetPreset: z.enum(["11x17", "arch-d"]).optional(),
  }),
  handler: async ({ templateId, titleBlock, sheetPreset }) => {
    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const [{ plot }, { pagesToPdf }, { applyArchitecturalTitleBlock }, { faceLibrary }] = await Promise.all([
      import("../../output/plot"),
      import("../../output/pdf"),
      import("../../output/titleBlock"),
      import("../../output/faceStore"),
    ]);
    const input =
      sheetPreset !== undefined
        ? {
            ...ctx.input,
            template: {
              ...ctx.input.template,
              page: {
                ...ctx.input.template.page,
                sizeId: sheetPreset === "11x17" ? "ansi-b" : "arch-d",
                orientation: "landscape" as const,
              },
            },
          }
        : ctx.input;
    const out = plot(input);
    const pages = titleBlock
      ? applyArchitecturalTitleBlock(out.pages, {
          clientName: ctx.input.sheet.moodboard?.exportHeader?.clientName,
          title: ctx.input.sheet.name || ctx.template.name,
          sheetLabel: input.template.page.sizeId.toUpperCase(),
        })
      : out.pages;
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return {
      template: ctx.template.name,
      pages: out.pageCount,
      bytes: bytes.length,
      // ⚠ Named so nobody mistakes it for text. It is a PDF, base64-encoded.
      base64: btoa(binary),
      ...fontNoteOf(ctx.template),
    };
  },
});

register({
  name: "output.exportPptx",
  title: "Export as PPTX…",
  summary: "Plot every page to an editable slide deck",
  description:
    "Plot every page of the selected output template into a multi-slide presentation archive with native editable shapes, lines, curves, and text boxes, returned base64-encoded.",
  kind: "read",
  params: z.object({ templateId: z.string().optional() }),
  handler: async ({ templateId }) => {
    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const [{ plot }, { pagesToPptx }] = await Promise.all([
      import("../../output/plot"),
      import("../../output/pptx"),
    ]);
    const out = plot(ctx.input);
    const bytes = pagesToPptx(out.pages, { title: ctx.template.name });
    return {
      template: ctx.template.name,
      pages: out.pageCount,
      bytes: bytes.length,
      base64: bytesToBase64(bytes),
      ...fontNoteOf(ctx.template),
    };
  },
});

register({
  name: "output.addQrAnnotation",
  title: "Add live view QR code annotation",
  summary: "Place a vector QR code linking plotted pages to a live view or URL",
  description:
    "Adds a vector QR code annotation onto the active output template (or a specified custom template). Defaults to the schedule's latest published feed/link URL if omitted.",
  kind: "mutate",
  params: z.object({
    url: z.string().min(1).describe("URL to encode in the QR code"),
    label: z.string().optional().describe("Optional short caption below the QR code"),
    templateId: z.string().optional(),
    x: z.number().min(0).max(1).optional().describe("Normalized page X (0..1)"),
    y: z.number().min(0).max(1).optional().describe("Normalized page Y (0..1)"),
    sizeMm: z.number().positive().max(80).optional().describe("Square size in millimetres (default 18)"),
  }),
  handler: async ({ url, label, templateId, x, y, sizeMm }) => {
    const out = useOutputStore.getState();
    const t = templateId
      ? (out.templates.find((item) => item.id === templateId) ?? out.templates.find((item) => item.name === templateId))
      : out.templates.find((item) => item.id === out.activeId);
    if (!t) return { error: `No template: ${templateId ?? "active"}` };
    const { isTemplateLocked } = await import("../../output/template");
    if (isTemplateLocked(t)) {
      return { error: `“${t.name}” is a shipped ${t.family} template and stays as it shipped. Duplicate it first.` };
    }
    const { createAnnotation } = await import("../../output/annotation");
    const mm = sizeMm ?? 18;
    const ann = createAnnotation({
      kind: "qr",
      qrUrl: url.trim(),
      qrLabel: label?.trim() ?? "Live schedule",
      anchor: { kind: "page", x: x ?? 0.9, y: y ?? 0.08, onPage: 1 },
      width: mm,
      height: mm,
    });
    out.update(t.id, { ...t, annotations: [...t.annotations, ann] });
    return { id: ann.id, template: t.name, qrUrl: ann.qrUrl, label: ann.qrLabel };
  },
});

register({
  name: "output.exportTemplate",
  title: "Export output template (.amout)…",
  summary: "Serialize an output template as shareable .amout JSON",
  description: "Export the active or named output template to portable .amout JSON.",
  kind: "read",
  params: z.object({ templateId: z.string().optional() }),
  handler: ({ templateId }) => {
    const out = useOutputStore.getState();
    const t = templateId
      ? (out.templates.find((item) => item.id === templateId) ?? out.templates.find((item) => item.name === templateId))
      : out.templates.find((item) => item.id === out.activeId) ?? out.templates[0];
    if (!t) return { error: `No output template ${templateId ?? "active"}.` };
    return { name: t.name, json: exportTemplateJson(t) };
  },
});

register({
  name: "output.importTemplate",
  title: "Import output template (.amout)…",
  summary: "Load an output template from .amout JSON into workspace templates",
  description: "Validate and import a .amout output template JSON document into the workspace.",
  kind: "mutate",
  params: z.object({ json: z.string().min(1) }),
  handler: ({ json }) => {
    const res = useOutputStore.getState().importTemplateJson(json);
    if (!res.ok) return { error: res.error };
    return { imported: res.id, name: res.name };
  },
});
