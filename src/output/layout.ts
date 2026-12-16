/**
 * Output pagination — `spec.md` §12.6, `plan.md` A9.
 *
 * Pure. Given a template, a row count and a date span, it works out how many
 * pages there are and what slice of the programme each one covers. No canvas, so
 * the arithmetic that decides whether a client gets one page or eleven is
 * testable without rendering anything.
 *
 * **This is a separate pipeline from the screen renderer**, which is A9's whole
 * point: if they shared one, the published artifact would drift back into being
 * the screen with a page border, and §12 would evaporate.
 */

import { pagePx, pageSize, type OutputTemplate } from "./template";

export interface PageLayout {
  /** 1-based, for "page 3 of 11". */
  index: number;
  total: number;
  widthPx: number;
  heightPx: number;
  marginPx: number;
  /** The drawable box inside the margins. */
  contentX: number;
  contentY: number;
  contentWidth: number;
  contentHeight: number;
  /** Where the grid ends and the timeline begins, in page pixels. */
  splitX: number;
  /** The day range this page covers, as offsets from the programme's first day. */
  fromDay: number;
  toDay: number;
  /** Rows drawn on this page, as indices into the arranged row list. */
  fromRow: number;
  toRow: number;
  /** Effective pixels per day for this page. */
  pxPerDay: number;
  /** Set when the programme is wider than one page (§12.6's match lines). */
  tiled: boolean;
  /**
   * §12.6's bleed, in page pixels — how far the SHEET extends past the finished
   * page on every side.
   *
   * ⚠ The trim box starts at (`bleedPx`, `bleedPx`). Anything positioned from
   * the sheet edge rather than from here lands in the part that gets cut off.
   */
  bleedPx: number;
}

export interface LayoutInput {
  template: OutputTemplate;
  /** Total days the programme spans, inclusive. */
  totalDays: number;
  rowCount: number;
  /** Height of one row in output pixels. Derived from the type size. */
  rowHeightPx: number;
  /**
   * Per-row heights, when they differ — §3.5's `barHeight` is a fraction and is
   * uncapped, so a bar above 1 grows its own row (`model/rowGeometry.ts`).
   *
   * ⚠ **Rows are no longer uniform, so how many fit on a sheet is not a
   * division.** Omit this and every row is `rowHeightPx`, which is what it was;
   * supply it and the pages are packed. A short array falls back per row rather
   * than throwing — a template is data (invariant 5) and the plotter never
   * throws on one.
   */
  rowHeights?: number[];
  headerHeightPx: number;
  /**
   * What sits BELOW the rows and is not available to them — §12.9's legend and
   * §12.6's footer.
   *
   * ⚠⚠ **REQUIRED, and that is the whole point of the field.** These were absent
   * until 2026-09-02, so this function packed rows into
   * `contentHeight - headerHeightPx` while `plotPage` clipped them at
   * `contentHeight - headerHeight - legendHeight - footerHeight`. The paginator
   * therefore assigned each page MORE ROWS THAN THE RENDERER WOULD DRAW, the
   * renderer rightly refused to draw into the legend band, and because the next
   * band began after them **those rows appeared on no page at all**.
   * ⛔ Measured on a4 landscape: 33 rows produced one page with ONE row missing,
   * 35 rows lost three, and 37 rows across THREE pages still lost three. No gap,
   * no error, nothing on the page to say so — exactly what `rowBands` below
   * already calls out as breaking invariant 8.
   * ⚠ Optional fields would have let a caller reintroduce the bug by forgetting
   * one, which is how it arrived. Pass 0 when a surface genuinely has neither.
   */
  legendHeightPx: number;
  footerHeightPx: number;
  titleHeightPx: number;
}

/**
 * Which rows land on each page band, packing by HEIGHT rather than by count.
 *
 * ⚠ At least one row per page even when that row is taller than the page. A
 * band of zero rows would loop forever, and a programme that silently lost its
 * tallest row would break invariant 8 without anything on the page to say so.
 */
function rowBands(
  rowCount: number,
  bodyHeight: number,
  uniform: number,
  heights?: number[],
): { from: number; to: number }[] {
  // Preserves the old empty-sheet behaviour: one page whose row slice is empty.
  if (rowCount <= 0) return [{ from: 0, to: -1 }];
  const heightOf = (i: number) => Math.max(1, heights?.[i] ?? uniform);
  const bands: { from: number; to: number }[] = [];
  let from = 0;
  while (from < rowCount) {
    let used = 0;
    let to = from;
    while (to < rowCount && (used === 0 || used + heightOf(to) <= bodyHeight)) {
      used += heightOf(to);
      to += 1;
    }
    bands.push({ from, to: to - 1 });
    from = to;
  }
  return bands;
}

const MM_PER_INCH = 25.4;

export function layoutPages(input: LayoutInput): PageLayout[] {
  const {
    template, totalDays, rowCount, rowHeightPx, rowHeights,
    headerHeightPx, legendHeightPx, footerHeightPx, titleHeightPx,
  } = input;
  const size = pageSize(template.page.sizeId) ?? pageSize("a3")!;
  const trim = pagePx(size, template.page.orientation, template.page.dpi);
  // ⚠ Declared before `bleedPx` is in scope, so the arithmetic is repeated
  // rather than shared — see the `mm` helper below, which is the same formula.
  const bleedOuter = Math.round((template.page.bleed / MM_PER_INCH) * template.page.dpi);
  const widthPx = trim.width + bleedOuter * 2;
  const heightPx = trim.height + bleedOuter * 2;
  const mm = (v: number) => Math.round((v / MM_PER_INCH) * template.page.dpi);
  const bleedPx = mm(template.page.bleed);
  /**
   * ⚠ The EFFECTIVE inset from the trim, which is the larger of the two: the
   * margin is what the layout wants, the safe area is what the printer requires,
   * and content has to satisfy both. A safe area inside the margin changes
   * nothing, which is the common case and why the default is 0.
   */
  const marginPx = Math.max(mm(template.page.margin), mm(template.page.safeArea));

  // Everything is measured from the TRIM box, whose origin is the bleed offset.
  const titlePos = template.titleBlockPosition ?? "top";
  const legendPos = template.legendPosition ?? "bottom";
  const topTitlePx = titlePos === "top" ? titleHeightPx : 0;
  const bottomTitlePx = titlePos === "bottom" ? titleHeightPx : 0;
  const topLegendPx = legendPos === "top" ? legendHeightPx : 0;
  const bottomLegendPx = legendPos === "bottom" ? legendHeightPx : 0;
  const contentX = bleedPx + marginPx;
  const contentY = bleedPx + marginPx + topTitlePx + topLegendPx;
  const contentWidth = widthPx - (bleedPx + marginPx) * 2;
  const contentHeight = heightPx - (bleedPx + marginPx) * 2 - topTitlePx - topLegendPx - bottomTitlePx;

  const splitX = contentX + Math.round(contentWidth * template.page.splitRatio);
  const timelineWidth = contentX + contentWidth - splitX;

  // The page height is fixed by the page, not by the data — a programme does not
  // get taller pages because it has more rows. How MANY rows fit is data now.
  // ⚠⚠ Bottom-docked bands and the footer come OFF the body so the paginator and
  // `plotPage` agree on `bodyH`; top-docked bands are already subtracted above.
  const bodyHeight = Math.max(
    rowHeightPx,
    contentHeight - headerHeightPx - bottomLegendPx - footerHeightPx,
  );
  const bands = rowBands(rowCount, bodyHeight, rowHeightPx, rowHeights);
  const rowPages = bands.length;

  // §12.6 — fit the programme to N pages wide, or fix the timescale and tile.
  let pxPerDay: number;
  let dayPages: number;
  if (template.page.fitToPages !== null) {
    dayPages = Math.max(1, template.page.fitToPages);
    pxPerDay = timelineWidth / Math.max(1, totalDays / dayPages);
  } else {
    // mm → px at the page's own DPI, so a sharper plot is sharper rather than
    // wider (see PageSetupSchema.mmPerDay).
    pxPerDay = (template.page.mmPerDay / MM_PER_INCH) * template.page.dpi;
    dayPages = Math.max(1, Math.ceil((totalDays * pxPerDay) / Math.max(1, timelineWidth)));
  }
  const daysPerPage = Math.max(1, Math.ceil(totalDays / dayPages));

  const pages: PageLayout[] = [];
  const total = rowPages * dayPages;
  // Row-major: all the columns of dates for one band of rows, then the next
  // band. That is the order someone reads a tiled plot laid out on a table.
  for (let r = 0; r < rowPages; r++) {
    for (let d = 0; d < dayPages; d++) {
      pages.push({
        index: pages.length + 1,
        total,
        widthPx,
        heightPx,
        marginPx,
        contentX,
        contentY,
        contentWidth,
        contentHeight,
        splitX,
        fromDay: d * daysPerPage,
        toDay: Math.min(totalDays, (d + 1) * daysPerPage) - 1,
        fromRow: bands[r].from,
        toRow: bands[r].to,
        pxPerDay,
        tiled: total > 1,
        bleedPx,
      });
    }
  }
  return pages;
}

/** "Page 3 of 11 · rows 41–80 · 2 Mar – 14 Apr" — the match-line caption. */
export function pageCaption(page: PageLayout, firstDate: string): string {
  const parts = [`Page ${page.index} of ${page.total}`];
  if (page.total > 1) {
    parts.push(`rows ${page.fromRow + 1}–${page.toRow + 1}`);
    const d = (offset: number) => {
      const ms = Date.parse(`${firstDate}T00:00:00Z`) + offset * 86_400_000;
      return new Date(ms).toISOString().slice(0, 10);
    };
    parts.push(`${d(page.fromDay)} – ${d(page.toDay)}`);
  }
  return parts.join(" · ");
}
