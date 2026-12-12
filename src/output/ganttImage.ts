/**
 * The Gantt as a picture — *Copy Gantt as image* and *Gantt as PNG…* (2026-10-06), `spec.md`
 * §12.11's "PNG … at a chosen resolution — the drop-into-a-deck path".
 *
 * ⚠⚠ **Through the PLOTTER, not a screenshot of the canvas.** The screen Gantt draws only what is
 * scrolled into view, at the window's pixel density, in the app's theme, with the selection and the
 * hover on it. The plotter (`plot.ts`) is the renderer every printed and exported Gantt already goes
 * through, so a pasted image and a plotted PDF of the same rows cannot disagree about a bar. This
 * module only decides WHAT the plotter is handed: which rows, which dates, how wide, which colours.
 *
 * The recipe is the look-ahead wall print's (`conductor/lookAheadPrint.ts`): a throwaway copy of the
 * sheet NARROWED to the chosen rows, the engine's result with its span set to the chosen dates (so a
 * fit-to-one-page plot fits those dates), and a template derived from the active one — its bars,
 * palette and typeface kept, its page replaced by one exactly as wide as asked and as tall as the
 * rows (`PlotInput.fitHeight`). ⚠ Nothing here edits the schedule.
 *
 * Pure: no DOM, no store. Rasterising and the clipboard are `png.ts`'s; gathering the inputs is
 * `conductor/ganttImage.ts`'s.
 */

import type { Sheet } from "../model";
import type { ScheduleResult } from "../engine/schedule/types";
import { fromDayIndex, toDayIndex, type DateStr } from "../model/dates";
import type { ViewportSnapshot } from "../model/timelineSurface";
import { resolveTheme, type ThemeSettingsLike } from "../theme/themes";
import type { PlottedPage } from "./draw";
import { customSizeId, type OutputTemplate, type Palette } from "./template";

/**
 * The image's layout density: CSS pixels. A 9pt cell is 12px, as text is on a screen, so the
 * picture reads at the size the app does; the RASTER scale (`canvasSize`) is what makes it crisp.
 */
export const IMAGE_DPI = 96;
/** The widths the export dialog offers — a laptop slide, a full-HD slide, a 4K screen. */
export const IMAGE_WIDTH_PRESETS = [1280, 1920, 3840] as const;
/** Copy rasterises at 2× — a retina-density picture, crisp on a slide and in a mail. */
export const COPY_SCALE = 2;
/** The timeline's layout width when no Gantt is on screen to take it from. */
export const DEFAULT_TIMELINE_WIDTH = 960;
const MIN_LAYOUT_WIDTH = 480;
const MAX_LAYOUT_WIDTH = 4000;
export const MIN_IMAGE_WIDTH = 320;
export const MAX_IMAGE_WIDTH = 8000;
export const MIN_IMAGE_SCALE = 0.25;
export const MAX_IMAGE_SCALE = 8;
/**
 * What a canvas will hold. ⚠ Browsers refuse a bigger one by producing a BLANK image, not an error
 * — Chromium caps a side at 32,767px; a total area well under its limit keeps WebKit happy too. A
 * picture that would pass either is drawn smaller and the result says so (`reduced`).
 */
export const MAX_CANVAS_SIDE = 32_000;
export const MAX_CANVAS_AREA = 120_000_000;

/** The margin round the picture, in millimetres — 4mm is 15px at the image's density. */
const IMAGE_MARGIN_MM = 4;
/** The same margin in layout px — what `layoutPages` will round it to. */
const IMAGE_MARGIN_PX = Math.round((IMAGE_MARGIN_MM / 25.4) * IMAGE_DPI);
/** The task-name strip when grid columns are left out, in layout px — bounded either side. */
const NAME_STRIP_PX = { min: 160, max: 320, share: 0.24 };
const MM_PER_INCH = 25.4;

export type ImageRangeChoice = "visible" | "programme" | { from: DateStr; to: DateStr };
export type ImageRowsChoice = "view" | "all";

/**
 * The dates the visible part of the timeline covers.
 *
 * ⚠ `origin` is the day at x = 0 of the timeline's content — `timelineWindow(derived).from`, the
 * same origin every scroll in `ScheduleView` measures from. A partly visible day at either edge
 * counts as shown: a person who can see a bar's end expects it in the picture.
 */
export function visibleSpan(origin: DateStr, scrollLeft: number, clientWidth: number, pxPerDay: number): { from: DateStr; to: DateStr } {
  const o = toDayIndex(origin);
  const px = Math.max(pxPerDay, 1e-6);
  const left = Math.max(0, scrollLeft);
  const first = o + Math.floor(left / px);
  const last = Math.max(first, o + Math.ceil((left + Math.max(0, clientWidth)) / px) - 1);
  return { from: fromDayIndex(first), to: fromDayIndex(last) };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The dates the image covers, and where they came from — or why it cannot be drawn. */
export function resolveImageRange(
  choice: ImageRangeChoice,
  ctx: { viewport: ViewportSnapshot | null; programme: { from: DateStr; to: DateStr } },
): { from: DateStr; to: DateStr; source: "visible" | "programme" | "custom"; note?: string } | { error: string } {
  if (typeof choice === "object") {
    if (!ISO.test(choice.from) || !ISO.test(choice.to)) return { error: "Give the dates as YYYY-MM-DD." };
    if (choice.from > choice.to) return { error: `The range ends (${choice.to}) before it starts (${choice.from}).` };
    return { from: choice.from, to: choice.to, source: "custom" };
  }
  if (choice === "visible") {
    const t = ctx.viewport?.timeline;
    if (t) return { from: t.from, to: t.to, source: "visible" };
    // ⚠ Said, never silent: a person who asked for "what I see" and got the whole programme is told why.
    return { ...ctx.programme, source: "programme", note: "The Gantt is not showing, so the image covers the whole programme." };
  }
  return { ...ctx.programme, source: "programme" };
}

/** Which rows the image draws: the view's, in its order, or `null` for every row of the sheet. */
export function resolveImageRows(
  choice: ImageRowsChoice,
  viewport: ViewportSnapshot | null,
): { rowIds: string[] | null; note?: string } {
  if (choice === "all") return { rowIds: null };
  if (!viewport) return { rowIds: null, note: "No schedule view is open, so every row is included." };
  return { rowIds: viewport.rowIds };
}

/**
 * The sheet as the image plots it: only `rowIds`, in that order.
 *
 * ⚠ A row whose parent is NOT in the set loses its parent link. `arrange` walks the tree from the
 * top, so a row hanging off a parent that is not there would be reached by no walk and silently
 * missing from the picture — the filtered view shows it, so the image must.
 */
export function imageSheet(sheet: Sheet, rowIds: readonly string[] | null): Sheet {
  if (!rowIds) return sheet;
  const byId = new Map(sheet.rows.map((r) => [String(r.id), r]));
  const keep = new Set(rowIds);
  const rows = rowIds.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    return [r.parentId && keep.has(String(r.parentId)) ? r : { ...r, parentId: null }];
  });
  return { ...sheet, rows };
}

/**
 * The engine's result with its span set to the image's dates, so the plotter — which fits the
 * programme's span to the page — fits those dates instead. ⚠ The tasks are untouched: a bar that
 * runs past either edge is drawn where it really is and clipped at the timeline's edge.
 */
export function rangedResult(result: ScheduleResult, from: DateStr, to: DateStr): ScheduleResult {
  return { ...result, projectStart: from, projectFinish: to, projectStartDay: toDayIndex(from), projectFinishDay: toDayIndex(to) };
}

type Tier = OutputTemplate["timescale"]["tiers"][number];

/**
 * The timescale's two tiers for a given density — the finest lower tier whose labels still fit.
 *
 * ⚠ Not the template's tiers: a template's are chosen for its paper and its programme, and a
 * picture of a fortnight drawn in months and weeks is two labels wide.
 */
export function imageTiers(pxPerDay: number): Tier[] {
  if (pxPerDay >= 16) return [{ unit: "month", format: "mmm-yyyy", align: "start" }, { unit: "day", format: "d", align: "start" }];
  if (pxPerDay >= 6.5) return [{ unit: "month", format: "mmm-yyyy", align: "start" }, { unit: "week", format: "d-mmm", align: "start" }];
  if (pxPerDay >= 1.1) return [{ unit: "year", format: "yyyy", align: "start" }, { unit: "month", format: "mmm", align: "start" }];
  return [{ unit: "year", format: "yyyy", align: "start" }, { unit: "quarter", format: "q", align: "start" }];
}

/**
 * How the image is LAID OUT, in CSS px — what you see: the timeline at its on-screen width, and to
 * its left either the grid's columns at their OWN widths or a strip for the task names. The raster
 * scale then multiplies the whole; it never changes the layout.
 *
 * ⚠ The grid at its columns' own widths, not the pane's: the pane scrolls sideways and the picture
 * cannot, so squeezing eleven columns into the pane's 400px printed every header as "Du…", "Sta…"
 * (found by looking at the first image this drew). The picture grows wider instead.
 */
export function imageLayout(viewport: ViewportSnapshot | null, gridColumnsPx: number | null): { widthPx: number; splitRatio: number } {
  const t = viewport?.timeline;
  const timeline = t && t.widthPx > 0 ? t.widthPx : DEFAULT_TIMELINE_WIDTH;
  const left = gridColumnsPx !== null ? Math.max(1, gridColumnsPx) : nameStrip(timeline);
  const margins = 2 * IMAGE_MARGIN_PX;
  const widthPx = Math.round(clamp(timeline + left + margins, MIN_LAYOUT_WIDTH, MAX_LAYOUT_WIDTH));
  return { widthPx, splitRatio: clamp(left / (widthPx - margins), 0.08, 0.8) };
}

function nameStrip(timelineWidth: number): number {
  return Math.min(NAME_STRIP_PX.max, Math.max(NAME_STRIP_PX.min, timelineWidth * NAME_STRIP_PX.share));
}

export interface ImageTemplateOptions {
  /** Layout width in CSS px. */
  widthPx: number;
  days: number;
  includeGrid: boolean;
  splitRatio: number;
  /** A replacement palette (the app's theme), or absent for the template's own. */
  palette?: Palette;
  titleBlock: boolean;
  title: string;
  subtitle: string;
}

/**
 * The image's template: the active one's bars, palette, typeface and labels, on a page exactly
 * `widthPx` wide (the height is the plotter's — `fitHeight`).
 *
 * ⚠ What a slide wants and a sheet of paper does not: no legend, no index sheet, no annotations
 * (they are placed for the template's paper), a thin margin, and the title block only on request.
 */
export function imageTemplate(base: OutputTemplate, o: ImageTemplateOptions): OutputTemplate {
  const widthMm = (o.widthPx / IMAGE_DPI) * MM_PER_INCH;
  const content = o.widthPx - IMAGE_MARGIN_PX * 2;
  const timeline = Math.max(1, content - Math.round(content * o.splitRatio));
  return {
    ...base,
    id: `${base.id}_image`,
    name: `${base.name} — image`,
    page: {
      ...base.page,
      // ⚠ A placeholder height: `fitHeight` replaces it once the rows are measured.
      sizeId: customSizeId(widthMm, widthMm),
      orientation: "portrait",
      margin: IMAGE_MARGIN_MM,
      bleed: 0,
      safeArea: 0,
      dpi: IMAGE_DPI,
      fitToPages: 1,
      splitRatio: o.splitRatio,
      collapseToLevel: null,
    },
    palette: o.palette ?? base.palette,
    // ⚠ The footer band carries only the page caption, which a one-page picture drops
    // (`withoutPageCaption`); small type keeps the empty band from reading as a bottom margin.
    type: { ...base.type, footnote: 4 },
    timescale: { ...base.timescale, tiers: imageTiers(timeline / Math.max(1, o.days)) },
    columnIds: o.includeGrid ? [] : ["__name"],
    search: "",
    title: o.title,
    subtitle: o.subtitle,
    curtain: null,
    annotations: [],
    showIndexSheet: false,
    showLegend: false,
    showTitleBlock: o.titleBlock,
    legendHeightMm: null,
    titleBlockHeightMm: null,
  };
}

/**
 * The raster: layout px × scale. `width` (px) wins over `scale` when both are given; neither means
 * `COPY_SCALE`. ⚠ A canvas past `MAX_CANVAS_SIDE` / `MAX_CANVAS_AREA` would come out blank, so the
 * scale is brought down to fit and `reduced` says so.
 */
export function canvasSize(
  layout: { width: number; height: number },
  want: { width?: number; scale?: number },
): { scale: number; width: number; height: number; reduced: boolean } {
  const lw = Math.max(1, layout.width);
  const lh = Math.max(1, layout.height);
  const asked =
    want.width !== undefined && Number.isFinite(want.width)
      ? clamp(want.width, MIN_IMAGE_WIDTH, MAX_IMAGE_WIDTH) / lw
      : clamp(want.scale !== undefined && Number.isFinite(want.scale) ? want.scale : COPY_SCALE, MIN_IMAGE_SCALE, MAX_IMAGE_SCALE);
  const limit = Math.min(MAX_CANVAS_SIDE / lw, MAX_CANVAS_SIDE / lh, Math.sqrt(MAX_CANVAS_AREA / (lw * lh)));
  const reduced = asked > limit;
  const scale = reduced ? limit : asked;
  return { scale, width: Math.round(lw * scale), height: Math.round(lh * scale), reduced };
}

/**
 * The template's palette re-coloured from the APP's theme — the "match the app" choice. The data
 * mapping (`byValue`) is kept, so a phase is the same colour either way; only the ground, the ink,
 * the grid and the default bars change.
 */
export function themedPalette(base: Palette, theme: ThemeSettingsLike): Palette {
  const c = resolveTheme(theme);
  return {
    ...base,
    background: c.bgApp,
    text: c.text,
    dim: c.textDim,
    grid: c.border,
    bar: c.accent,
    critical: c.danger,
    summary: c.textDim,
    baseline: mix(c.textDim, c.bgApp, 0.5),
    nonWorking: mix(c.text, c.bgApp, 0.06),
    variant: "colour",
  };
}

/** `a` over `b` at `t` — hex in, hex out. A colour that is not `#rrggbb` passes `b` through. */
function mix(a: string, b: string, t: number): string {
  const p = (h: string) => (/^#[0-9a-f]{6}$/i.test(h) ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) : null);
  const x = p(a);
  const y = p(b);
  if (!x || !y) return b;
  return `#${x.map((v, i) => Math.round(v * t + y[i] * (1 - t)).toString(16).padStart(2, "0")).join("")}`;
}

/** The plotter's "Page 1 of 1" caption — nothing to lay out on a single picture. */
const PAGE_CAPTION = /^Page \d+ of \d+/;

export function withoutPageCaption(page: PlottedPage): PlottedPage {
  return { ...page, ops: page.ops.filter((o) => !(o.op === "text" && PAGE_CAPTION.test(o.text))) };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "5 Jan – 6 Feb", with the years only when they differ: "28 Dec 2026 – 6 Feb 2027". */
export function rangeLabel(from: DateStr, to: DateStr): string {
  const f = (d: DateStr, year: boolean) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1] ?? "?"}${year ? ` ${d.slice(0, 4)}` : ""}`;
  const years = from.slice(0, 4) !== to.slice(0, 4);
  return `${f(from, years)} – ${f(to, years)}`;
}

/** "Copied 9 rows, 5 Jan – 6 Feb, 1800×620" — what the notice says. */
export function imageSummary(verb: string, rows: number, from: DateStr, to: DateStr, width: number, height: number): string {
  return `${verb} ${rows} ${rows === 1 ? "row" : "rows"}, ${rangeLabel(from, to)}, ${width}×${height}`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
