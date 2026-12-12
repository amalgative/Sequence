/**
 * §12.6's index sheet — "Tiled output carries match lines, page coordinates and
 * an index sheet." The first two shipped with the paginator; this is the third.
 *
 * ⚠⚠ **It exists for a physical act: somebody laying printed sheets on a
 * table.** A tiled A3 programme arrives as a stack of paper with "Page 7 of 11 ·
 * rows 41–80 · 2 Mar – 14 Apr" in the corner of each, which tells you what a
 * sheet IS and not where it GOES. The index draws the grid those sheets form, so
 * the stack can be assembled without reading every caption and reasoning about
 * the order.
 *
 * ⚠ **Only for tiled output.** A one-page plot has nothing to index, and an
 * index sheet in front of a single page is a second sheet that says "this is
 * page 1 of 1" — noise, and a printing cost.
 *
 * Pure, like the rest of `output/`.
 */

import type { DrawOp, PlottedPage } from "./draw";
import { fitText, estimateTextWidth, type MeasureText } from "./draw";
import type { PageLayout } from "./layout";
import type { OutputTemplate, Palette } from "./template";
import { fromDayIndex, type DayIndex } from "../model/dates";

export interface IndexSheetInput {
  /** The programme's pages, in the order `layoutPages` produced them. */
  layouts: PageLayout[];
  template: OutputTemplate;
  palette: Palette;
  /** Already resolved from the template's point sizes. */
  sizes: { title: number; cell: number; footnote: number };
  family: string;
  /** Day 0 of the programme, so a tile's dates can be named. */
  firstDay: DayIndex;
  /** What the sheet is of. */
  title: string;
  /**
   * ⚠ How wide text really is. Absent means the estimator, which is what every
   * index sheet was fitted with before 2026-08-19.
   */
  measure?: MeasureText;
}

/**
 * How the tiles are arranged.
 *
 * ⚠ Derived from the layouts rather than recomputed. `layoutPages` decides the
 * tiling and it is row-major — "all the columns of dates for one band of rows,
 * then the next band" — and a second derivation here could disagree with it,
 * which would make the index a map of a plot nobody printed.
 */
export function tileGrid(layouts: PageLayout[]): { across: number; down: number } {
  const fromDays = new Set(layouts.map((p) => p.fromDay));
  const fromRows = new Set(layouts.map((p) => p.fromRow));
  return { across: fromDays.size, down: fromRows.size };
}

const iso = (day: DayIndex) => fromDayIndex(day);

/** "2 Mar" — short enough for a tile, unambiguous within one programme. */
function shortDate(day: DayIndex): string {
  const [, m, d] = iso(day).split("-");
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][
    Number(m) - 1
  ];
  return `${Number(d)} ${month}`;
}

export function indexSheetOps(input: IndexSheetInput): DrawOp[] {
  const measure = input.measure ?? estimateTextWidth;
  const { layouts, palette, sizes, family, firstDay, title } = input;
  const first = layouts[0];
  const { across, down } = tileGrid(layouts);
  const ops: DrawOp[] = [];

  // ⚠ From the trim, like every other page — the sheet edge is not the page.
  const margin = first.bleedPx + first.marginPx;
  const W = first.widthPx;
  const H = first.heightPx;

  ops.push({ op: "rect", x: 0, y: 0, w: W, h: H, fill: palette.background });

  let y = margin + sizes.title;
  ops.push({
    op: "text",
    x: margin,
    y,
    text: fitText(title, sizes.title, W - margin * 2, measure, true),
    size: sizes.title,
    family,
    fill: palette.text,
    weight: 700,
  });
  y += sizes.cell * 2;
  ops.push({
    op: "text",
    x: margin,
    y,
    text: `Index — ${layouts.length} sheets, ${across} across by ${down} down`,
    size: sizes.cell,
    family,
    fill: palette.dim,
  });
  y += sizes.cell * 2.4;

  // ---- the tile grid ------------------------------------------------------
  const gridTop = y;
  const availH = H - margin - sizes.footnote * 3 - gridTop;
  const availW = W - margin * 2;
  /**
   * ⚠ **Each tile keeps the PAGE's aspect ratio**, rather than stretching to
   * fill the sheet. This drawing's whole job is spatial — it says where a sheet
   * goes — and a map that shows landscape A3 tiles as squares is answering the
   * question wrongly in the one dimension it exists to answer. So the grid is
   * fitted inside the available box and centred, and it is smaller than the box
   * in whichever direction the ratio does not allow.
   */
  const pageAspect = first.widthPx / first.heightPx;
  const cellW = Math.min(availW / across, (availH / down) * pageAspect);
  const cellH = cellW / pageAspect;
  const gridLeft = margin + (availW - cellW * across) / 2;

  for (const page of layouts) {
    /**
     * ⚠ Position from the page's OWN slice, not from its index. Row-major
     * ordering is `layoutPages`'s current choice, and reading the index back
     * out of it would silently transpose the whole map if that ever changed.
     */
    const col = [...new Set(layouts.map((p) => p.fromDay))].sort((a, b) => a - b).indexOf(page.fromDay);
    const rowBand = [...new Set(layouts.map((p) => p.fromRow))].sort((a, b) => a - b).indexOf(page.fromRow);
    const x = gridLeft + col * cellW;
    const ty = gridTop + rowBand * cellH;

    ops.push({
      op: "rect",
      x,
      y: ty,
      w: cellW,
      h: cellH,
      fill: palette.background,
      stroke: palette.grid,
      strokeWidth: 1,
    });

    // The page number, large enough to read from across a table.
    ops.push({
      op: "text",
      x: x + cellW / 2,
      y: ty + cellH / 2,
      text: String(page.index),
      size: Math.min(cellH * 0.34, cellW * 0.34),
      family,
      fill: palette.text,
      weight: 700,
      anchor: "middle",
      baseline: "middle",
    });

    // What the sheet holds, in the two axes the caption already names.
    const rowsLabel = `rows ${page.fromRow + 1}–${page.toRow + 1}`;
    const datesLabel = `${shortDate(firstDay + page.fromDay)} – ${shortDate(firstDay + page.toDay)}`;
    ops.push({
      op: "text",
      x: x + cellW / 2,
      y: ty + cellH - sizes.footnote * 2.4,
      text: fitText(rowsLabel, sizes.footnote, cellW - 8, measure),
      size: sizes.footnote,
      family,
      fill: palette.dim,
      anchor: "middle",
    });
    ops.push({
      op: "text",
      x: x + cellW / 2,
      y: ty + cellH - sizes.footnote * 0.9,
      text: fitText(datesLabel, sizes.footnote, cellW - 8, measure),
      size: sizes.footnote,
      family,
      fill: palette.dim,
      anchor: "middle",
    });
  }

  // ⚠ The assembly order, stated. A grid of numbers is ambiguous about whether
  // it runs across or down, and getting it wrong is a wall of paper in the
  // wrong order — the exact thing this sheet exists to prevent.
  ops.push({
    op: "text",
    x: margin,
    y: H - margin,
    text: "Sheets run left to right, then down. Match lines and page coordinates are printed on each.",
    size: sizes.footnote,
    family,
    fill: palette.dim,
  });

  return ops;
}

/**
 * The index sheet as a page, or `null` when the plot is not tiled.
 *
 * ⚠ **`index: 0`, and `total` stays the PROGRAMME's page count.** The index is
 * not page 1 of 12 — it is the sheet in front of pages 1 to 11, exactly as a
 * drawing set's cover is not a drawing. Numbering it would renumber every
 * match-line caption already printed on the programme pages, and those captions
 * are what the index refers to.
 */
export function indexSheet(input: IndexSheetInput): PlottedPage | null {
  const { layouts } = input;
  if (layouts.length <= 1) return null;
  const first = layouts[0];
  return {
    index: 0,
    total: layouts.length,
    widthPx: first.widthPx,
    heightPx: first.heightPx,
    // The index is a sheet in the same set, cut on the same guillotine.
    bleedPx: first.bleedPx,
    widthMm: (first.widthPx / input.template.page.dpi) * 25.4,
    heightMm: (first.heightPx / input.template.page.dpi) * 25.4,
    ops: indexSheetOps(input),
  };
}

