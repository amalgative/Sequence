/**
 * The plotter — `spec.md` §12.7–§12.11, `plan.md` A9.
 *
 * Template + data snapshot in, **paginated display lists out**. Pure: no canvas,
 * no DOM, no React, no clock. `today` is an input for the same reason the
 * engine's data date is (invariant 1) — a plot must be reproducible, and a
 * renderer that reads the wall clock produces a different artifact every time
 * it runs against the same snapshot.
 *
 * **A9 in practice.** This module imports nothing from `render/`, and there is no
 * `CanvasRenderingContext2D` in it. What it *does* share with the screen is the
 * decision about **which rows are shown** (`arrange`) — because two different
 * answers to "does this filter include row 12" would mean the printed programme
 * and the one on screen disagree about their contents, which is worse than any
 * amount of duplicated drawing code. A9 separates the *pipeline*, not the model.
 *
 * ⚠ **Type sizes are POINTS, not pixels** — the same reasoning as
 * `PageSetup.mmPerDay`. A 9pt column is 9pt on A3 and 9pt on A0, and raising the
 * DPI makes it sharper rather than smaller. Pixels are a resolution artefact and
 * have no meaning on a sheet of paper.
 */

import { type PlotInput, rowsFor, metricsFor, fittedTemplate, columnsFor, makeRuleResolver, type PlotResult, type RowBox, type PageContext, dayOrNull, isWeekend, safeIsWorking, textExtents } from "./plotTypes";
import { titleBlock, timescaleHeader, gridColumns, legend, footer } from "./plotChrome";
import { barOps, linkOps, emphasis, progressLineOps, dateLine } from "./plotGantt";
import type { DayIndex } from "../model/dates";
import { rowHeightFor, rowMetrics } from "../model/rowGeometry";
import { numericExtent, scaledFraction } from "../model/barScale";
import { headerBandHeight } from "../model/headerAngle";
import { applyVariant, pagePx, pageSize, resolvePalette } from "./template";
import { layoutPages } from "./layout";
import { indexSheet } from "./indexSheet";
import { buildOutputScale } from "./scale";
import { annotationLayer, type AnchorContext } from "./annotation";
import { sheetBackedReader } from "../model/sheetBacked";
import { clipOpsToRect, fitText, estimateTextWidth, tagLayer, type MeasureText, type DrawOp, type PlottedPage, type Rect } from "./draw";
import { mediaBadges, type BarPlace } from "./mediaBadges";
import { ganttUnderlayRect } from "./underlay";

export { ptToPx, rowsFor, fitDate, plotFirstDate, type PlotInput, type PlotResult, type RuleResolver } from "./plotTypes";


export function plot(input: PlotInput): PlotResult {
  const { template, sheet, result } = input;
  const palette = resolvePalette(template.palette);
  // ⚠ Resolved ONCE for the whole plot. Two pages measuring differently would
  // truncate the same label two ways across a tiled sheet's match line.
  const measure: MeasureText = input.measure ?? estimateTextWidth;
  const m = metricsFor(template);
  const rows = rowsFor(template, sheet);
  const columns = columnsFor(template, sheet);
  // ⚠ Built once per plot, not per cell — see `sheetBackedReader`'s note on the
  // 160,000-comparison shape this replaces.
  const backed = sheetBackedReader(sheet, input.pool);
  const rules = makeRuleResolver(input);

  // The programme's own span, from the engine — not from the authored cells.
  // ⚠ The engine's own indices — see `ScheduleResult.projectStartDay`.
  const firstDay = result.projectStartDay;
  const lastDay = result.projectFinishDay;
  const totalDays = Math.max(1, lastDay - firstDay + 1);

  /**
   * §12.7's height-from-column, resolved ONCE over every plotted row.
   *
   * ⚠ The extent is the sheet's, not the page's — see `model/barScale.ts`. A
   * per-page extent would draw the same task at two heights across a tiled
   * plot, with the scale changing at the match line.
   */
  const heightColumn = template.bar.heightBy
    ? (sheet.columns.find((c) => c.id === template.bar.heightBy) ?? null)
    : null;
  const heightExtent = heightColumn
    ? numericExtent(rows.map((r) => rules.read(r.row.id, heightColumn.id)))
    : null;
  /**
   * A row's bar-height fraction — rule, then the column binding, then the
   * template's fixed value.
   *
   * ⚠ Same precedence as every other §3.5 property: a rule beats the template.
   * Someone who writes "delayed rows are 1.5x" means it for those rows whether
   * or not the template is also scaling by budget.
   */
  const barFractionOf = (rowId: string): number => {
    const ruled = rules.bar(rowId).barHeight;
    if (ruled !== undefined) return ruled;
    if (!heightColumn) return template.bar.height;
    return scaledFraction(
      rules.read(rowId, heightColumn.id),
      heightExtent,
      template.bar.heightMin,
      template.bar.height,
    );
  };

  /**
   * §3.5's bar height, as the fraction that decides how tall each ROW must be.
   *
   * ⚠ **Resolved once, before pagination.** The fraction is uncapped and a bar
   * above 1 grows its row (`model/rowGeometry.ts`) — the same arithmetic the
   * grid and the Gantt use, so a rule that makes phase bars 1.5× tall does the
   * same thing on a page as on screen. That changes how many rows fit on a
   * sheet, which is why it cannot be decided per page.
   *
   * ⚠ The fallback is the TEMPLATE's `bar.height`, not the screen's default. A
   * page is not obliged to look like the screen (§12.5), and a template that
   * sets 0.4 must keep plotting 0.4 for every unruled row.
   */
  const rowHeights = rows.map((row) =>
    rowHeightFor(m.rowHeight, barFractionOf(row.row.id), template.bar.height),
  );

  /**
   * §12.7: *"The header band sizes itself to the angle, to a stated maximum."*
   *
   * ⚠⚠ Computed BEFORE `layoutPages`, because the band's height decides how many
   * rows fit on a sheet. Sizing it afterwards would paginate against one height
   * and draw against another, and the last row of every page would fall off.
   *
   * ⚠ The grid width is derived from the template's own page geometry rather
   * than from a laid-out page — the two agree, and reading it from a page would
   * need the pages that this decides the shape of.
   */
  const headerAngles = columns.map((c) => c.headerAngle ?? template.type.columnHeaderAngle);
  const maxAngle = headerAngles.reduce((a, b) => Math.max(a, b), 0);
  if (maxAngle > 0) {
    const size = pagePx(pageSize(template.page.sizeId)!, template.page.orientation, m.dpi);
    const gridWidth = Math.max(0, size.width * template.page.splitRatio);
    const total = columns.reduce((n, c) => n + (c.width || 120), 0) || 1;
    const colPx = columns.map((c) => ((c.width || 120) / total) * gridWidth);
    const natural = columns.map((c) => measure(c.name, m.columnHeader, true));
    // ⚠ A stated maximum: a third of the page, or one long header turns the
    // sheet into a header.
    const bandMax = Math.max(m.headerHeight, size.height / 3);
    m.headerHeight = Math.max(
      m.headerHeight,
      Math.round(headerBandHeight(maxAngle, natural, colPx, m.columnHeader * 1.6, bandMax)),
    );
  }

  /**
   * `fitHeight` — the page re-cut to exactly the height these rows need, at the template's width.
   * ⚠ After the header band, before pagination: both decide it, and pagination must see the page
   * the drawing will. Every later reader of the page takes `pageInput`, never `input`.
   */
  const pageInput: PlotInput = input.fitHeight
    ? { ...input, template: fittedTemplate(template, m, rowHeights) }
    : input;

  const pageLayouts = layoutPages({
    template: pageInput.template,
    totalDays,
    rowCount: Math.max(1, rows.length),
    rowHeightPx: m.rowHeight,
    rowHeights,
    headerHeightPx: m.headerHeight,
    // ⚠ The same three the clip below subtracts. Paginating against a taller
    // body than the renderer draws into is how rows came to land on no page.
    legendHeightPx: m.legendHeight,
    footerHeightPx: m.footerHeight,
    titleHeightPx: m.titleHeight,
  });

  const plotted = pageLayouts.map((page) =>
    plotPage({ input: pageInput, page, rows, rowHeights, columns, palette, m, measure, rules, backed, barFractionOf, firstDay, totalDays }),
  );
  const programmePages = plotted.map((p) => p.page);

  /**
   * §12.6's index sheet, FIRST — a drawing set's key sheet sits on top of the
   * pile, which is where somebody assembling one looks.
   *
   * ⚠ It carries `index: 0`, so pages 1…N keep the numbers already printed in
   * their own match-line captions. The index refers to those captions; renumbering
   * them to make room for it would make it a map of a plot nobody has.
   */
  const index = template.showIndexSheet
    ? indexSheet({
        layouts: pageLayouts,
        template: pageInput.template,
        palette,
        sizes: { title: m.title, cell: m.cell, footnote: m.footnote },
        family: template.type.family,
        firstDay,
        title: template.title || sheet.name || "Schedule",
        measure,
      })
    : null;
  const pages = index ? [index, ...programmePages] : programmePages;
  /**
   * §12.11 — one frame per entry of `pages`, `null` where there is no frame.
   *
   * ⚠⚠ **The index sheet's entry is null, and that is the point.** It is a page
   * and it is not a sheet: nothing on it is an annotation, so nothing on it is
   * draggable, and a designer that read `anchors[i]` off a mis-aligned array
   * would silently apply sheet 1's geometry to a click on the index. Aligning
   * it with `pages` and admitting the hole is what makes that a `null` check
   * rather than a wrong answer.
   */
  const anchors: (AnchorContext | null)[] = index
    ? [null, ...plotted.map((p) => p.anchors)]
    : plotted.map((p) => p.anchors);

  return {
    pages,
    anchors,
    rowCount: rows.length,
    pageCount: pages.length,
    rowsFiltered: sheet.rows.length - rows.length,
  };
}


function plotPage(ctx: PageContext): { page: PlottedPage; anchors: AnchorContext } {
  const { input, page, rows, rowHeights, columns, palette, m, firstDay } = ctx;
  const { template, result } = input;
  const ops: DrawOp[] = [];
  const family = template.type.family;

  const pageRows = rows.slice(page.fromRow, page.toRow + 1);
  /**
   * Where each of this page's rows sits.
   *
   * ⚠ `i * m.rowHeight` is not a position any more — the same lesson the screen
   * learned when §3.5's bar height stopped being capped. Cumulative offsets,
   * from the same module, so the printed grid strip and the printed timeline
   * cannot drift apart the way the two on-screen panels once did.
   */
  const pageMetrics = rowMetrics(rowHeights.slice(page.fromRow, page.toRow + 1));
  const timelineX = page.splitX;
  const timelineW = page.contentX + page.contentWidth - timelineX;
  const bodyY = page.contentY + m.headerHeight;
  const titlePos = template.titleBlockPosition ?? "top";
  const legendPos = template.legendPosition ?? "bottom";
  const bottomLegendH = legendPos === "bottom" ? m.legendHeight : 0;
  const bodyH = Math.max(0, page.contentHeight - m.headerHeight - bottomLegendH - m.footerHeight);
  const boxOf = (i: number): RowBox => ({
    y: bodyY + pageMetrics.offsets[i],
    h: pageMetrics.heights[i] ?? m.rowHeight,
  });

  const scale = buildOutputScale({
    from: firstDay + page.fromDay,
    to: firstDay + page.toDay,
    pxPerDay: page.pxPerDay,
    tiers: template.timescale.tiers,
    projectStart: result.projectStartDay,
    fiscalYearStartMonth: template.timescale.fiscalYearStartMonth,
  });
  /** Absolute page x for a day. */
  const X = (day: DayIndex) => timelineX + (day - scale.from) * scale.pxPerDay;
  const timelineRect: Rect = { x: timelineX, y: bodyY, w: timelineW, h: bodyH };

  // ---- 1. the sheet itself ------------------------------------------------
  ops.push({ op: "rect", x: 0, y: 0, w: page.widthPx, h: page.heightPx, fill: palette.background });

  /**
   * §12.6's trim marks — where the finished page actually is.
   *
   * ⚠ Drawn IN THE BLEED and stopping short of the trim corner, so they are cut
   * away with it. A mark that crossed into the page would survive trimming as a
   * line on the artwork, which is the one thing it must not do.
   *
   * ⚠ Nothing is drawn without a bleed: a trim mark on an untrimmed plot is a
   * stray line at the corner of somebody's A3.
   */
  if (page.bleedPx > 0) {
    const b = page.bleedPx;
    const len = Math.max(2, b * 0.6);
    const gap = Math.max(1, b * 0.25);
    const w = Math.max(0.4, b * 0.05);
    const mark = (x1: number, y1: number, x2: number, y2: number) =>
      ops.push({ op: "line", x1, y1, x2, y2, stroke: palette.text, strokeWidth: w });
    for (const [cx, sx] of [
      [b, -1],
      [page.widthPx - b, 1],
    ] as const) {
      for (const [cy, sy] of [
        [b, -1],
        [page.heightPx - b, 1],
      ] as const) {
        mark(cx + sx * gap, cy, cx + sx * (gap + len), cy);
        mark(cx, cy + sy * gap, cx, cy + sy * (gap + len));
      }
    }
  }

  // ---- 2. title block (§12.11) -------------------------------------------
  if (template.showTitleBlock && m.titleHeight > 0) {
    const titleY = titlePos === "top" ? page.bleedPx + page.marginPx : bodyY + bodyH + bottomLegendH;
    ops.push(...titleBlock(ctx, titleY));
  }
  tagLayer(ops, 0, "chrome");

  // ---- 3. period bands, behind everything (§12.8) -------------------------
  const tsStart = ops.length;
  //
  // ⚠ The SHEET's bands first, then the template's. The sheet owns the shared
  // list (§6.2 draws the same bands on the Gantt); a template's own are
  // ADDITIONS for genuinely presentational bands, not a replacement. Drawing
  // them in this order means a template band deliberately laid over a phase
  // reads as the later, more specific statement.
  for (const band of [...input.sheet.periodBands, ...template.timescale.bands]) {
    const from = dayOrNull(band.from);
    const to = dayOrNull(band.to);
    if (from === null || to === null) continue;
    if (to < scale.from || from > scale.to) continue;
    const x1 = X(Math.max(from, scale.from));
    const x2 = X(Math.min(to, scale.to) + 1);
    ops.push({
      op: "rect",
      x: x1,
      y: bodyY,
      w: x2 - x1,
      h: bodyH,
      fill: applyVariant(band.color, palette.variant),
      opacity: band.opacity,
    });
    if (band.label) {
      const text = fitText(band.label, m.timescale, x2 - x1 - 6, ctx.measure);
      if (text) {
        ops.push({
          op: "text",
          x: (x1 + x2) / 2,
          y: bodyY + m.timescale,
          text,
          size: m.timescale,
          family,
          fill: palette.dim,
          anchor: "middle",
          baseline: "middle",
          maxWidth: x2 - x1 - 6,
        });
      }
    }
  }

  // ---- 3½. §6.6 underlays, behind the bars ---------------------------------
  //
  // ⚠ The SAME anchor the screen Gantt uses (`output/underlay.ts`): fractions of the project's
  // span in TIME, so the plan prints under the phase it was placed under. ⚠ NOT clipped to the
  // timeline: `clipOpsToRect` keeps an image whole or drops it, so a plan that starts on the
  // previous tile would vanish from this one. It is drawn before the grid and the bars and may run
  // under the grid columns of a later tile — faint (it carries its own opacity), never missing.
  for (const u of input.underlays ?? []) {
    const r = ganttUnderlayRect(u, {
      dayX: (day) => X(scale.from) + (day - scale.from) * scale.pxPerDay,
      pxPerDay: scale.pxPerDay,
      projectStartDay: result.projectStartDay,
      projectFinishDay: result.projectFinishDay,
      bodyY,
      bodyH,
    });
    if (r.x > timelineX + timelineW || r.x + r.w < timelineX) continue; // wholly on another tile
    ops.push({ op: "image", ...r, src: u.src, opacity: u.opacity, from: `underlay:${u.id}` });
  }

  // ---- 4. non-working shading (§12.8) ------------------------------------
  if (template.showNonWorking) {
    const cal = input.calendar;
    for (let day = scale.from; day <= scale.to; day++) {
      const working = cal ? safeIsWorking(cal, day) : !isWeekend(day);
      if (working) continue;
      ops.push({
        op: "rect",
        x: X(day),
        y: bodyY,
        w: scale.pxPerDay,
        h: bodyH,
        fill: palette.nonWorking,
      });
    }
  }

  // ---- 5. timescale header (§12.8) ---------------------------------------
  // ⚠ Kept by name: the date lines' labels (step 11) are placed clear of its labels.
  const header = timescaleHeader(ctx, scale, timelineX, timelineW);
  ops.push(...header);
  tagLayer(ops, tsStart, "timescale");

  // ---- 6. grid columns ----------------------------------------------------
  const gridStart = ops.length;
  if (timelineX > page.contentX) {
    ops.push(...gridColumns(ctx, pageRows, columns, bodyY, bodyH, boxOf));
  }
  tagLayer(ops, gridStart, "grid");

  // ---- 7. vertical period lines through the body -------------------------
  const vGridStart = ops.length;
  const coarsest = scale.tiers[0];
  if (coarsest) {
    for (const cell of coarsest.cells) {
      if (cell.clipped && cell.x === 0) continue;
      ops.push({
        op: "line",
        x1: timelineX + cell.x,
        y1: bodyY,
        x2: timelineX + cell.x,
        y2: bodyY + bodyH,
        stroke: palette.grid,
        strokeWidth: template.type.gridLineWidth,
        opacity: 0.7,
      });
    }
  }
  tagLayer(ops, vGridStart, "timescale");

  // ---- 8. bars ------------------------------------------------------------
  // Everything from here down is CLIPPED to the timeline box (§12.6). A bar
  // spanning more than this tile is legitimately on several pages, and each page
  // draws only its own share — see `clipOpsToRect` for why doing this in the
  // display list rather than in a backend is the whole point.
  const barBoxes = new Map<string, { x: number; w: number; y: number; h: number }>();
  const body: DrawOp[] = [];
  pageRows.forEach((row, i) => {
    const box = boxOf(i);
    if (box.y + box.h > bodyY + bodyH) return;
    const r = result.tasks.get(row.row.id);
    if (!r) return;
    body.push(...barOps(ctx, row, r, box, X, scale, barBoxes, timelineRect));
  });

  // ---- 8½. §6.6 media: each row's pictures beside its bar ------------------
  //
  // ⚠ The SAME placement the screen Gantt uses (`mediaBadges.ts`), fed this page's bars — so a
  // picture prints where it shows, and moves with its row's dates because the bar does. Inside the
  // timeline clip: a picture whose row's bar starts off this tile is that tile's to print.
  // ⚠ The THUMBNAIL is printed, as on the Milestone Map: ~400 dpi at this size, and a produced pack
  // freezes its pages, so printing the full copy would store every original again in every pack.
  if (template.showMedia !== false && (input.sheet.media ?? []).length > 0) {
    const places = new Map<string, BarPlace>();
    pageRows.forEach((row, i) => {
      const bar = barBoxes.get(row.row.id);
      const r = result.tasks.get(row.row.id);
      if (!bar || !r) return;
      const box = boxOf(i);
      // ⚠ `X(day)` for a milestone, not the recorded box: the diamond is centred on its day, and
      //   the shared placement expects the day's start (`BarPlace.x`) plus the diamond's half-size.
      places.set(row.row.id, { x: r.role === "milestone" ? X(r.startDay) : bar.x, y: box.y, h: m.rowHeight, role: r.role, half: m.rowHeight * 0.3 });
    });
    for (const b of mediaBadges(input.sheet.media, places, scale.pxPerDay, timelineX, template.mediaScale ?? 1, m.rowHeight / 28)) {
      body.push({ op: "rect", x: b.x - 1, y: b.y - 1, w: b.w + 2, h: b.h + 2, fill: "#ffffff", stroke: palette.grid, strokeWidth: 0.75, from: `media:${b.id}` });
      body.push({ op: "image", x: b.x, y: b.y, w: b.w, h: b.h, src: b.src, from: `media:${b.id}` });
    }
  }

  // ---- 9. relationship lines, above the bars ------------------------------
  tagLayer(body, 0, "bars");
  if (template.showLinks) {
    const linksStart = body.length;
    body.push(...linkOps(ctx, pageRows, barBoxes));
    tagLayer(body, linksStart, "links");
  }
  ops.push(...clipOpsToRect(body, timelineRect));

  // ---- 10. emphasis: curtain / highlight (§12.8) --------------------------
  const overlayStart = ops.length;
  if (template.curtain) {
    ops.push(...emphasis(ctx, scale, X, bodyY, bodyH, timelineX, timelineW));
  }

  // ---- 11. date lines -----------------------------------------------------
  const taken = textExtents(ctx, header);
  const band = { minX: timelineX, maxX: timelineX + timelineW, taken };
  if (template.showDataDate && input.dataDate) {
    ops.push(...dateLine(ctx, input.dataDate, X, scale, bodyY, bodyH, palette.critical, "Data date", band));
  }
  if (template.showToday && input.today) {
    ops.push(...dateLine(ctx, input.today, X, scale, bodyY, bodyH, palette.dim, "Today", band));
  }

  // §12.8's progress line, above the date lines because it is read AGAINST the
  // data date. ⚠ Clipped like the bars: it is a timeline overlay, and a segment
  // running into the grid strip would be drawn over the row names.
  if (template.showProgressLine) {
    ops.push(
      ...clipOpsToRect(
        progressLineOps(ctx, pageRows, X, scale, bodyY, bodyH, boxOf),
        timelineRect,
      ),
    );
  }
  tagLayer(ops, overlayStart, "timescale");

  // ---- 12. legend (§12.9 — generated, never drawn) ------------------------
  const legendStart = ops.length;
  if (template.showLegend && m.legendHeight > 0) {
    const legendY = legendPos === "top" ? page.contentY - m.legendHeight : bodyY + bodyH;
    ops.push(...legend(ctx, pageRows, legendY));
  }
  tagLayer(ops, legendStart, "chrome");

  /**
   * §12.9's anchor frame for THIS page.
   *
   * ⚠ Built unconditionally, where it used to be built only when the template
   * had annotations. §12.11's designer needs it to turn a drag into an anchor,
   * and a template with no annotations is exactly the one somebody is about to
   * place the first one on.
   *
   * ⚠⚠ It leaves on `PlotResult` and NOT on `PlottedPage`. A page is what the
   * SVG, PDF and PNG emitters consume, and it is plain data on purpose; this
   * carries two closures. Putting them on the page would make the display list
   * un-serialisable to buy the designer nothing it cannot get here.
   */
  const anchors: AnchorContext = {
    contentX: page.contentX,
    contentY: page.contentY,
    contentWidth: page.contentWidth,
    contentHeight: page.contentHeight,
    bodyY,
    bodyH,
    mmToPx: m.dpi / 25.4,
    measure: ctx.measure,
    xOfDay: (day) => (day < scale.from || day > scale.to ? null : X(day)),
    rowAt: (rowId) => {
      const box = barBoxes.get(rowId);
      return box ? { x: box.x, y: box.y + box.h / 2 } : null;
    },
    // §12.11's page scope — the sheet number a page anchor's `onPage` names.
    pageIndex: page.index,
    // §12.11's designer — where the grid ends and the timeline begins.
    splitX: page.splitX,
    // §12.11's designer — the two bands, 0 when switched off.
    titleHeightPx: m.titleHeight,
    legendHeightPx: m.legendHeight,
  };

  // ---- 13. the annotation layer (§12.9) -----------------------------------
  // LAST, over the programme: an annotation exists to be read against the bars,
  // and one hidden behind a bar is the failure that sends people to a slide deck.
  if (template.annotations.length) {
    const annStart = ops.length;
    ops.push(...annotationLayer(template.annotations, anchors, family, m.dpi));
    tagLayer(ops, annStart, "annotations");
  }

  // ---- 14. footer: match line and provenance (§12.6, §12.11) --------------
  const footerStart = ops.length;
  ops.push(...footer(ctx));
  tagLayer(ops, footerStart, "chrome");

  const size = pageSize(template.page.sizeId) ?? pageSize("a3")!;
  const landscape = template.page.orientation === "landscape";
  const plotted: PlottedPage = {
    index: page.index,
    total: page.total,
    widthPx: page.widthPx,
    heightPx: page.heightPx,
    bleedPx: page.bleedPx,
    /**
     * ⚠⚠ The SHEET, bleed included — the same rectangle `widthPx` measures.
     *
     * These were the trim size while `widthPx` had grown by the bleed, so
     * millimetres and pixels described different rectangles and a backend
     * scaling one to the other would have shrunk every bled plot by twice the
     * bleed. No test failed. Printing the trim size and finding A4 landscape had
     * become 287x200 is what caught it.
     */
    widthMm: (landscape ? size.height : size.width) + template.page.bleed * 2,
    heightMm: (landscape ? size.width : size.height) + template.page.bleed * 2,
    ops,
  };
  return { page: plotted, anchors };
}
