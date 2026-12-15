/**
 * The Gantt image, planned — the rows, dates, page and raster size that *Copy Gantt as image* and
 * *Gantt as PNG…* hand the plotter, resolved from the request and what the view shows.
 *
 * ⚠ Pure: the sheet, the result, the template and the view's snapshot arrive as arguments, so a
 * test reads the plotted page without a store, a canvas or a clipboard. The actions in
 * `actions.ts` gather those and do the two impure steps — rasterising and the clipboard.
 */

import type { Baseline, Sheet } from "../model";
import type { ScheduleResult } from "../engine/schedule/types";
import { toDayIndex } from "../model/dates";
import type { Underlay } from "../model/underlay";
import type { ViewportSnapshot } from "../model/timelineSurface";
import type { ThemeSettingsLike } from "../theme/themes";
import type { MeasureText, PlottedPage } from "../output/draw";
import { plot, type PlotInput } from "../output/plot";
import { plotCalendarsFor } from "../output/plotCalendars";
import type { OutputTemplate } from "../output/template";
import {
  canvasSize,
  imageSheet,
  imageLayout,
  imageTemplate,
  rangeLabel,
  rangedResult,
  resolveImageRange,
  resolveImageRows,
  themedPalette,
  withoutPageCaption,
  type ImageRangeChoice,
  type ImageRowsChoice,
} from "../output/ganttImage";

export interface GanttImageRequest {
  range: ImageRangeChoice;
  rows: ImageRowsChoice;
  /** The grid's visible columns beside the bars; false is the task names alone. */
  grid: boolean;
  /** "light" is the output template's own (paper) colours; "app" re-colours from the app's theme. */
  theme: "light" | "app";
  titleBlock: boolean;
  /** Output width in px — wins over `scale`. */
  width?: number;
  /** Raster px per layout px. */
  scale?: number;
}

export interface GanttImageContext {
  sheet: Sheet;
  result: ScheduleResult;
  /** The active output template — its bars, palette, typeface and labels. */
  template: OutputTemplate;
  baseline?: Baseline | null;
  dataDate?: string;
  measure?: MeasureText;
  underlays?: Underlay[];
  /** What the schedule view shows, or null when none is mounted. */
  viewport: ViewportSnapshot | null;
  appTheme: ThemeSettingsLike;
}

export interface GanttImagePlan {
  page: PlottedPage;
  /** The raster: px per page px, and the PNG's size. */
  canvas: { scale: number; width: number; height: number; reduced: boolean };
  rows: number;
  from: string;
  to: string;
  /** Things the person should be told — a fallback taken, something left out. */
  notes: string[];
  /** What the plotter was handed, for a test to read. */
  input: PlotInput;
}

export function planGanttImage(req: GanttImageRequest, ctx: GanttImageContext): GanttImagePlan | { error: string } {
  const notes: string[] = [];
  const range = resolveImageRange(req.range, {
    viewport: ctx.viewport,
    programme: { from: ctx.result.projectStart, to: ctx.result.projectFinish },
  });
  if ("error" in range) return range;
  if (range.note) notes.push(range.note);

  const rows = resolveImageRows(req.rows, ctx.viewport);
  if (rows.note) notes.push(rows.note);
  if (rows.rowIds && rows.rowIds.length === 0) return { error: "The view shows no rows, so there is nothing to draw. Clear the filter, or choose all rows." };

  // The grid's visible columns at their own widths — what the plotter draws with `columnIds: []`.
  const gridPx = req.grid ? ctx.sheet.columns.filter((c) => !c.hidden).reduce((n, c) => n + (c.width || 120), 0) : null;
  const { widthPx, splitRatio } = imageLayout(ctx.viewport, gridPx);
  const days = toDayIndex(range.to) - toDayIndex(range.from) + 1;
  const template = imageTemplate(ctx.template, {
    widthPx,
    days,
    includeGrid: req.grid,
    splitRatio,
    palette: req.theme === "app" ? themedPalette(ctx.template.palette, ctx.appTheme) : undefined,
    titleBlock: req.titleBlock,
    title: ctx.sheet.name || "Schedule",
    subtitle: rangeLabel(range.from, range.to),
  });

  /**
   * ⚠ An underlay is anchored to the PROGRAMME's span (`output/underlay.ts`), which the ranged result
   * replaces — so on a partial range it would land under the wrong dates. Left out, and said.
   */
  const whole = range.from === ctx.result.projectStart && range.to === ctx.result.projectFinish;
  const underlays = whole ? (ctx.underlays ?? []) : [];
  if (!whole && (ctx.underlays?.length ?? 0) > 0) notes.push("The underlay is left out: it is placed against the whole programme, not part of it.");

  const input: PlotInput = {
    template,
    sheet: imageSheet(ctx.sheet, rows.rowIds),
    result: rangedResult(ctx.result, range.from, range.to),
    baseline: ctx.baseline ?? null,
    dataDate: ctx.dataDate,
    /**
     * The project calendar for the shading and each row's for the progress line — the screen's
     * (`output/plotCalendars.ts`). ⚠ Neither was set until 0.6.5. From the WHOLE sheet and result (a
     * person's calendar is built from every row they drive), compiled over the programme AND the
     * picture's range, since a visible range can run past the programme either side.
     */
    ...plotCalendarsFor(ctx.sheet, ctx.result, {
      from: range.from < ctx.result.projectStart ? range.from : ctx.result.projectStart,
      to: range.to > ctx.result.projectFinish ? range.to : ctx.result.projectFinish,
    }),
    measure: ctx.measure,
    underlays,
    fitHeight: true,
    // A narrowed sheet still numbers predecessors as the screen does.
    numberedRows: rows.rowIds ? ctx.sheet.rows.map((r) => String(r.id)) : undefined,
  };
  const out = plot(input);
  const first = out.pages[0];
  if (!first) return { error: "The plotter produced no page." };
  const page = withoutPageCaption(first);
  const canvas = canvasSize({ width: page.widthPx, height: page.heightPx }, { width: req.width, scale: req.scale });
  if (canvas.reduced) notes.push(`Drawn at ${canvas.width}×${canvas.height}, the largest image a browser will hold for this many rows.`);
  return { page, canvas, rows: out.rowCount, from: range.from, to: range.to, notes, input };
}

/** "Ground_floor-gantt.png" — the sheet's name, made safe for a file system. */
export function ganttImageFilename(sheetName: string): string {
  const stem = (sheetName || "schedule").replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "") || "schedule";
  return `${stem}-gantt.png`;
}
