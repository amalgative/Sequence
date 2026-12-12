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

import { toDayIndex, type DateStr, type DayIndex } from "../model/dates";
import type { ScheduleResult, TaskResult } from "../engine/schedule/types";
import type { WorkingCalendar } from "../engine/calendar/calendar";
import { placeLineLabel } from "./lineLabel";
// ⚠ The SHARED decision, not a second derivation — see `progressLineOps`.
import { progressLine } from "../engine/progressLine";
import type { Baseline, Column, Sheet } from "../model";
import { BASELINE_COLUMNS } from "../model/baseline";
import { derivedCellText } from "../model/derived";
import { formatCell } from "../model/coerce";
import { formatPredecessorCell, readLinks } from "../model/predecessorCell";
import { makeValueReader, resolveFormat, type RowFormat, type ValueReader } from "../model/formatting";
import { barGeometry, rowHeightFor, rowMetrics } from "../model/rowGeometry";
import { numericExtent, scaledFraction } from "../model/barScale";
import { arrange, type ArrangedRow } from "../model/arrange";
import { contrastBand, flattenFill, type BarFill } from "../model/barFill";
import {
  defaultHeaderAlign,
  headerAnchor,
  headerBandHeight,
  headerTextRoom,
} from "../model/headerAngle";
/**
 * ⚠ Pure arithmetic — near-black or near-white for a given background — NOT a
 * theme token. `src/output/` deliberately reads none of those: the plot is
 * paper, and an exported PDF must not change with the reader's screen theme
 * (checked 2026-08-13: `var(--`, `--text` and `getPropertyValue` all return
 * nothing across this directory). Importing a function does not break that
 * rule; importing a VALUE from the theme would.
 */
import { contrastColor } from "../theme/themes";
import { bandRect, barPolygon, milestonePoints as milestoneShape, splitBands } from "../model/barShape";
import { linkState, linkStyle } from "../model/linkStyle";
import {
  applyVariant,
  customSizeId,
  pagePx,
  pageSize,
  resolvePalette,
  variantFill,
  type OutputTemplate,
  type Palette,
} from "./template";
import { layoutPages, pageCaption, type PageLayout } from "./layout";
import { indexSheet } from "./indexSheet";
import { hasNeck, neckSegments, type NeckSegment } from "../model/necking";
import { descendantsOf } from "../model/row";
import { workingDayReaderFor } from "../engine/allocation";
import { barSpan, buildOutputScale, type OutputScale } from "./scale";
import { annotationLayer, type AnchorContext } from "./annotation";
import { sheetBackedReader, type SheetBackedReader } from "../model/sheetBacked";
import type { Resource } from "../model/resource";
import { collapsedForLevel } from "../model/row";
import {
  circleFillOps,
  clipOpsToRect,
  fillOps,
  fitText,
  estimateTextWidth,
  hatchLines,
  type MeasureText,
  polygonFillOps,
  type DrawOp,
  type PlottedPage,
  type Rect,
  type TextOp,
} from "./draw";
import { mediaBadges, type BarPlace } from "./mediaBadges";
import { ganttUnderlayRect } from "./underlay";
import type { Underlay } from "../model/underlay";

const PT_PER_INCH = 72;

/** Points → page pixels at this template's DPI. */
export function ptToPx(pt: number, dpi: number): number {
  return (pt / PT_PER_INCH) * dpi;
}

export interface PlotInput {
  template: OutputTemplate;
  sheet: Sheet;
  /** The engine's output for this sheet. Dates are read from here, never from cells (A5). */
  result: ScheduleResult;
  /** The primary baseline, if one is selected. Absent means "we never said" (§5.1). */
  baseline?: Baseline | null;
  /** Drives non-working shading. Absent falls back to Sat/Sun. */
  calendar?: WorkingCalendar | null;
  dataDate?: DateStr;
  /** Injected, never `Date.now()` — see the module note. */
  today?: DateStr;
  /**
   * §8.2's computed cost for a row. ⚠ Injected rather than computed here,
   * because the pool is workspace-level and `output/` is pure — and because the
   * grid, §3.7's panel and this page must read ONE definition or the printed
   * cost disagrees with the screen, which is the drift `model/derived.ts` exists
   * to prevent.
   */
  costOf?: (rowId: string) => number | null;
  /**
   * §7.1's pool, for §7.3's Resources column — `plan.md` D21. Injected for
   * `costOf`'s reason: the pool is workspace-level and `output/` is pure.
   *
   * ⚠ Without it the column prints BLANK on the deliverable while reading who is
   * on the row on screen — the shape D21 stage 1 exists to have removed.
   */
  pool?: Resource[];
  /**
   * §12.11 — how wide text really is. Injected for `costOf`'s reason: `output/`
   * is pure and loads nothing, and the app supplies the loaded faces' measurer
   * (`output/faceStore.ts`).
   *
   * ⚠⚠ **Absent falls back to the ESTIMATOR, and that is a WORSE but not broken
   * page** — every label was fitted that way until 2026-08-19. What it must never
   * be is half-applied: fitting with one measure and drawing with another puts
   * text where it does not fit, so the SAME measurer decides truncation here and
   * anchoring in `pdf.ts`.
   */
  measure?: MeasureText;
  /** §12.11 — provenance, printed in the title block rather than a file property. */
  producedBy?: string;
  snapshotName?: string;
  templateVersion?: string;
  /**
   * §6.6's underlays behind the bars — the Gantt VIEW's (`View.underlays`), handed in by whoever
   * plots, because a template owns no data and the underlay is the view's. Absent draws none.
   */
  underlays?: Underlay[];
  /**
   * Make the page exactly as TALL as its rows, keeping the template's width — the Gantt image's
   * page (`output/ganttImage.ts`), where every row is on one picture and a paper height would leave
   * either a blank half-sheet or a second page.
   *
   * ⚠ Decided HERE, after the row heights and the header band are known, because that is the only
   * place they are: a caller guessing the height would paginate against one figure and draw
   * against another, which is how rows came to land on no page (`LayoutInput.legendHeightPx`).
   */
  fitHeight?: boolean;
  /**
   * The row order a predecessor cell is NUMBERED against — the whole sheet's, when `sheet` is a
   * narrowed copy (the Gantt image), so `3SS` names the row the screen calls 3 rather than the
   * third row that happens to be plotted, or `?` for a predecessor left out. Absent: `sheet`'s own.
   */
  numberedRows?: string[];
}

/**
 * Which rows a template prints.
 *
 * Exported because the caller needs the count before it commits to plotting 40
 * pages, and because it is the one place §12.6's collapse-to-level is applied.
 */
export function rowsFor(template: OutputTemplate, sheet: Sheet): ArrangedRow[] {
  // ⚠ The definition lives in `model/row.ts` now, shared with §6.8's
  // *View ▸ Collapse to level* — the view and the page must not disagree about
  // what "level 2" means, and this was the only implementation of it.
  const level = template.page.collapseToLevel;
  const collapsed = level !== null ? collapsedForLevel(sheet.rows, level) : new Set<string>();
  return arrange(sheet, { search: template.search, collapsed });
}

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

interface Metrics {
  dpi: number;
  rowHeight: number;
  /** The timescale header, one band per tier. */
  tierHeight: number;
  headerHeight: number;
  titleHeight: number;
  footerHeight: number;
  legendHeight: number;
  cell: number;
  columnHeader: number;
  barLabel: number;
  milestoneLabel: number;
  timescale: number;
  title: number;
  subtitle: number;
  legend: number;
  footnote: number;
}

function metricsFor(t: OutputTemplate): Metrics {
  const dpi = t.page.dpi;
  const px = (pt: number) => ptToPx(pt, dpi);
  const cell = px(t.type.cell);
  const tierHeight = Math.round(px(t.type.timescale) * 1.9);
  const tiers = Math.max(1, t.timescale.tiers.length);
  /**
   * §12.11 — an authored band height wins over the derived one.
   *
   * ⚠⚠ `null` must reproduce the derived value EXACTLY, or every stored
   * template re-plots the day the field is added. That is what
   * `npm run output:sweep` against a HEAD worktree proves, and asserting it
   * here would be asserting it about the code that does it.
   *
   * ⚠ A band that is switched OFF has height 0 whatever is authored — the
   * height says how big it is, `showLegend` says whether it is there, and
   * letting an authored height resurrect a hidden band would make the toggle
   * lie.
   */
  const mm = (v: number) => Math.round((v * dpi) / 25.4);
  const legendHeight = t.showLegend
    ? t.legendHeightMm !== null
      ? mm(t.legendHeightMm)
      : Math.round(px(t.type.legend) * 3.2)
    : 0;
  const footerHeight = Math.round(px(t.type.footnote) * 2.4);
  const titleHeight = t.showTitleBlock
    ? t.titleBlockHeightMm !== null
      ? mm(t.titleBlockHeightMm)
      : Math.round(px(t.type.title) * 1.6 + px(t.type.subtitle) * 1.6)
    : 0;
  return {
    dpi,
    rowHeight: Math.max(Math.round(cell * 2.0), 4),
    tierHeight,
    headerHeight: tierHeight * tiers,
    titleHeight,
    footerHeight,
    legendHeight,
    cell,
    columnHeader: px(t.type.columnHeader),
    barLabel: px(t.type.barLabel),
    milestoneLabel: px(t.type.milestoneLabel),
    timescale: px(t.type.timescale),
    title: px(t.type.title),
    subtitle: px(t.type.subtitle),
    legend: px(t.type.legend),
    footnote: px(t.type.footnote),
  };
}

/**
 * `PlotInput.fitHeight` — the template on a page exactly as tall as its rows, at its own width.
 *
 * ⚠ The inset is `layoutPages`' own arithmetic (bleed, then the larger of margin and safe area, each
 * rounded at the page's DPI), so the body this leaves is the body pagination will find. One pixel of
 * slack absorbs the millimetre round trip — without it a fractional row height can push the last
 * row onto a second page by a hair.
 */
function fittedTemplate(t: OutputTemplate, m: Metrics, rowHeights: number[]): OutputTemplate {
  const dpi = t.page.dpi;
  const mm = (v: number) => Math.round((v / 25.4) * dpi);
  const inset = mm(t.page.bleed) + Math.max(mm(t.page.margin), mm(t.page.safeArea));
  const rows = Math.max(m.rowHeight, rowHeights.reduce((a, b) => a + b, 0));
  const heightPx = m.titleHeight + m.headerHeight + rows + m.legendHeight + m.footerHeight + inset * 2 + 1;
  const width = pagePx(pageSize(t.page.sizeId) ?? pageSize("a3")!, t.page.orientation, dpi).width;
  const toMm = (px: number) => (px / dpi) * 25.4;
  // ⚠ The page box excludes the bleed, which `layoutPages` adds back on both sides.
  const bleedPx = mm(t.page.bleed) * 2;
  return {
    ...t,
    page: { ...t.page, sizeId: customSizeId(toMm(width), toMm(heightPx - bleedPx)), orientation: "portrait" },
  };
}

// ---------------------------------------------------------------------------
// Column and cell text
// ---------------------------------------------------------------------------

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A date that will not fit its column SHORTENS rather than truncating — §12.7's
 * overflow rule applied to the one kind of cell an ellipsis destroys.
 *
 * ⚠⚠ **Truncation makes a date unreadable, not merely shorter.** `2026-01-05`
 * clipped to `2026-01…` has lost the only part a reader needed: everything left
 * of the ellipsis is the part they could already guess. A 400-row programme
 * printed at an ordinary split ratio had every date in that state, and it
 * shipped that way for months — found 2026-08-21 by reading the OUTPUT.
 *
 * ⚠ A LADDER, losing the least information first: full ISO, then a two-digit
 * year, then no year at all. `5 Jan 2026` is not shorter than `2026-01-05`, so
 * the second rung is where the saving starts.
 *
 * ⚠⚠ **`5 Jan` breaks the ISO house style everywhere else in this product, and
 * that is deliberate.** `05/01` is the compact form a reader expects, and it is
 * 5 January to a British reader and 1 May to an American one — on a document
 * that goes to clients and contractors. When a date is misread the failure is
 * silent and expensive; consistency is worth less than not being misread.
 *
 * ⚠ PLOT ONLY. The grid, the exports and the detail panel all read dates through
 * `model/derived.ts`, and shortening there would change three surfaces nobody
 * asked about — including the CSV, where a date is data rather than a label.
 *
 * Returns the input unchanged when it is not an ISO date, or when it already
 * fits: a plot with room keeps the house style, which also keeps every wide
 * output byte-identical.
 */
export function fitDate(
  raw: string,
  size: number,
  room: number,
  measure: MeasureText,
  bold: boolean,
): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) return raw;
  const w = (t: string) => measure(t, size, bold);
  if (w(raw) <= room) return raw;
  const day = Number(m[3]);
  const mon = SHORT_MONTHS[Number(m[2]) - 1];
  if (!mon) return raw;
  for (const candidate of [`${day} ${mon} ${m[1].slice(2)}`, `${day} ${mon}`]) {
    if (w(candidate) <= room) return candidate;
  }
  // ⚠ Nothing fits: hand back the SHORTEST form and let `fitText` ellipsise it.
  // Returning the ISO string here would truncate to `2026-…`, which is the exact
  // failure this function exists to remove.
  return `${day} ${mon}`;
}

function columnsFor(template: OutputTemplate, sheet: Sheet): Column[] {
  const visible = sheet.columns.filter((c) => !c.hidden);
  if (template.columnIds.length === 0) return visible;
  // Template order wins — a printed column set is a deliberate arrangement, not
  // whatever order the sheet happens to be in. `__name` is the same sentinel the
  // bar-label slots use: "the sheet's first column, whatever it was renamed to",
  // which is what lets a SHIPPED template name a column at all. Real column ids
  // are generated per sheet, so a shipped template cannot reference one.
  return template.columnIds
    .map((id) => (id === "__name" ? sheet.columns[0] : sheet.columns.find((c) => c.id === id)))
    .filter((c): c is Column => Boolean(c));
}

/** Engine-owned columns read from the result (A5), everything else from cells. */
function cellTextFor(
  row: ArrangedRow,
  col: Column,
  r: TaskResult | undefined,
  rowIds: string[],
  baseline: Baseline | null | undefined,
  costOf?: (rowId: string) => number | null,
  /** §16.2's quantities and anything else sheet-backed — `plan.md` D21. */
  backed?: SheetBackedReader,
): string {
  // ⚠ FIRST, for `rowDetail.ts`'s reason: a sheet-backed value is neither
  // derivable nor in `row.cells`, so every fallback below is wrong for it. A
  // quantity printed BLANK on a deliverable while reading `42.50 m3` on screen
  // is the shape §12.11's fidelity clause exists to prevent.
  const backedText = backed?.(String(row.row.id), String(col.id)) ?? null;
  if (backedText !== null) return backedText;
  // ⚠ The engine-owned columns come from `model/derived.ts`, which the GRID
  // reads too. This function used to carry its own copy of that switch, and a
  // printed Critical column disagreeing with the one on screen is precisely the
  // drift A9 permits duplicated *drawing* code to avoid — not duplicated
  // meaning. Blank is UNBASELINED, not zero: on a deliverable that distinction
  // is "on plan" against "we never said", which is what a client will ask about.
  const engine = derivedCellText(col, r, row.row.id, baseline ?? undefined, costOf?.(row.row.id));
  if (engine !== null) return engine;
  if (col.system && (BASELINE_COLUMNS as readonly string[]).includes(col.system)) return "";
  // ⚠ A FINISHED row's float is blank (`null` from the engine; decided 2026-10-02:
  // blank, as the established schedulers show it), and blank must stay blank here rather than fall through
  // to whatever the cell happens to hold: the grid and the detail panel show
  // nothing, so the page shows nothing.
  if (r && (col.system === "totalFloat" || col.system === "freeFloat")) return "";
  // Invariant 7 — "predecessor cells display row NUMBERS and store ids". The
  // stored form is `row_abf1644…:FS:0`, and printing that on a deliverable is
  // both unreadable and a leak of an internal identifier onto a client's desk.
  if (col.system === "predecessors") {
    return formatPredecessorCell(readLinks(row.row.cells[col.id]), rowIds);
  }
  return formatCell(row.row.cells[col.id] ?? null, col);
}

/** `__name` means "the sheet's first column, whatever it was renamed to". */
function labelText(
  columnId: string | null,
  sheet: Sheet,
  row: ArrangedRow,
  r: TaskResult | undefined,
  baseline: Baseline | null | undefined,
  costOf?: (rowId: string) => number | null,
  /** `PlotInput.numberedRows` — absent numbers against the plotted sheet. */
  numberedRows?: string[],
): string {
  if (!columnId) return "";
  const col =
    columnId === "__name" ? sheet.columns[0] : sheet.columns.find((c) => c.id === columnId);
  return col ? cellTextFor(row, col, r, numberedRows ?? sheet.rows.map((x) => x.id), baseline, costOf) : "";
}

// ---------------------------------------------------------------------------
// Bar geometry and style
// ---------------------------------------------------------------------------

/**
 * §12.7 — which style a bar gets. The fill comes from the palette's `byValue`
 * mapping when `fillBy` names a column, so changing the palette re-skins every
 * output and nothing is ever painted per bar.
 */
/**
 * §3.5's ordered rule list, resolved for one row.
 *
 * ⚠ This is the SAME resolver the screen uses, not a second one. §12.7 says
 * "which style a bar gets is decided by the same ordered rule list as §3.5" —
 * the same list, so a template that inherits the sheet's formatting cannot
 * disagree with the Gantt about which rows are amber.
 */
export interface RuleResolver {
  /** A row's BAR properties. */
  bar(rowId: string): RowFormat;
  /** One cell's properties — background, text colour, bold, italic. */
  cell(rowId: string, columnId: string): RowFormat;
  /**
   * The shared value reader, exposed so §12.7's height-from-column can read a
   * column WITHOUT building a second reader — `makeValueReader` maps every row
   * and column, and this module already learned what building one per row costs.
   */
  read: ValueReader;
}

/**
 * §12.7's inherit / override / layer, applied at the ONE place the sheet's
 * formatting enters the pipeline.
 *
 * ⚠ **`override` withholds everything, and that has to stay true as properties
 * are added.** The clause exists because "inheriting silently is how a client
 * deliverable ends up carrying the scheduler's private amber highlighting", and
 * a property wired in past this gate would be exactly that. Returning `{}` here
 * — rather than filtering property by property at each drawing site — is what
 * makes the guarantee hold for whatever is wired next.
 *
 * ⚠ The switch is stored as `template.bar.sheetFormatting` but it governs the
 * sheet's CELL formatting too: §12.7 says "the sheet's screen formatting", and
 * §3.5's formats are one list. A template that ignored the rules on the bars and
 * reproduced them on the cells would be honouring half a switch.
 */
function makeRuleResolver(input: PlotInput): RuleResolver {
  const off = input.template.bar.sheetFormatting === "override";
  const { sheet } = input;
  // ⚠ Built ONCE, not per row. `makeValueReader` builds a map of every column
  // and every row, and this used to run inside the per-row resolve — a full
  // rebuild per bar, which is the shape of quadratic that stays invisible at
  // demo size (see HANDOFF, "suspect your own change before the plan").
  //
  // ⚠ It takes the BASELINE, which the plotter was not passing: §5.2's variance
  // columns are derived, so `Finish var. > 5 → amber` resolved to nothing on the
  // page while colouring the row on screen. The Gantt had the identical gap.
  const read = makeValueReader(sheet.columns, sheet.rows, input.result, input.baseline);
  const cache = new Map<string, RowFormat>();

  const resolve = (rowId: string, columnId?: string): RowFormat => {
    if (off) return {};
    // ⚠ Also when there are NO rules — a row can carry a §6.2 override and no
    // rule at all, and the old short-circuit skipped it. The identical bug
    // existed in the Gantt and was fixed there; this is the second renderer,
    // found by a test whose CONTROL failed rather than by its assertion.
    if (!sheet.formatRules.length && !sheet.barOverrides[rowId]) return {};
    const key = columnId === undefined ? rowId : `${rowId}\u0000${columnId}`;
    const hit = cache.get(key);
    if (hit) return hit;
    // ⚠ The override applies in OUTPUT as well — it is real styling, and a
    // deliverable that ignored it would not be the thing the author approved.
    // Only the override FLAG is screen-only: a marker warning the author that a
    // bar is hand-styled has no business on a client's A3.
    const format = resolveFormat(
      sheet.formatRules,
      rowId,
      read,
      columnId,
      sheet.barOverrides[rowId],
    ).format;
    cache.set(key, format);
    return format;
  };

  return {
    bar: (rowId) => resolve(rowId),
    cell: (rowId, columnId) => resolve(rowId, columnId),
    read,
  };
}

function barFill(
  template: OutputTemplate,
  palette: Palette,
  sheet: Sheet,
  row: ArrangedRow,
  r: TaskResult,
  ruleFill?: BarFill,
): BarFill {
  // A rule beats criticality, which beats the palette default — the order the
  // author expects when they write "Status = Delayed → red".
  if (ruleFill) {
    /**
     * ⚠ The palette's print-safe / mono VARIANT applies to EVERY fill, rich ones
     * included — every stop of a gradient, a hatch's ink and its background.
     *
     * ⚠⚠ It used to apply to solid fills only, which is the gap `sequence.palettes`
     * carried: a rule saying "Zone B → amber gradient" landed in full amber on a
     * monochrome A3, beside bars the same variant had just pulled to grey. Half a
     * variant is worse than either whole one — the bars it misses become the
     * loudest thing on a sheet whose entire point is that nothing shouts.
     *
     * `variantFill` also holds a mono hatch's ink apart from its background, for
     * the reason `MONO_ROLES` exists: two colours of similar luma resolve to the
     * same grey and the mark vanishes.
     */
    return variantFill(ruleFill, palette.variant);
  }
  if (r.critical) return palette.critical;
  const by = template.bar.fillBy;
  if (by) {
    const col = sheet.columns.find((c) => c.id === by);
    const key = col ? formatCell(row.row.cells[col.id] ?? null, col) : "";
    const mapped = palette.byValue[key];
    if (mapped) return mapped;
  }
  /**
   * The template's own colour — §12.5's "a page is not obliged to look like the
   * screen", finally reachable.
   *
   * ⚠ **Below criticality and below the mapping, above the palette's role
   * default.** A template stating its bar colour must not erase the critical
   * path (nobody wants a deliverable that hides it) nor a `fillBy` mapping the
   * author set up deliberately. Where it DOES win is the case that had no answer
   * before: an ordinary non-critical, unmapped, unruled bar.
   *
   * ⚠ **Summary rows keep the palette's summary colour.** A summary bar is a
   * different object from a task bar, and one `fill` cannot speak for both — a
   * template that flattened them would lose the hierarchy §4.8 draws.
   */
  if (r.role !== "summary" && template.bar.fill) return applyVariant(template.bar.fill, palette.variant);
  return r.role === "summary" ? palette.summary : palette.bar;
}

// ---------------------------------------------------------------------------
// The plot
// ---------------------------------------------------------------------------

export interface PlotResult {
  pages: PlottedPage[];
  /**
   * §12.11's designer — the anchor frame for each page, indexed as `pages` is,
   * and `null` for a page that has none (§12.6's index sheet).
   *
   * ⚠ Here rather than on `PlottedPage` because it carries closures and a page
   * is plain data the emitters consume. See `plotPage`.
   */
  anchors: (AnchorContext | null)[];
  /** What the caller should show before trusting the output. */
  rowCount: number;
  pageCount: number;
  /** Rows the template's filter removed — invariant 8, no silent truncation. */
  rowsFiltered: number;
}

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

/** One row's band on the page: where it starts and how tall it is. */
interface RowBox {
  y: number;
  h: number;
}

interface PageContext {
  input: PlotInput;
  page: PageLayout;
  rows: ArrangedRow[];
  /** Per-row heights for the WHOLE programme, indexed as `rows` is. */
  rowHeights: number[];
  columns: Column[];
  palette: Palette;
  m: Metrics;
  /** Resolved once: the input's measurer, or the estimator. */
  measure: MeasureText;
  /** §3.5's rules, already gated by §12.7's inherit / override / layer switch. */
  rules: RuleResolver;
  /**
   * §16.2's quantities and anything else stored per (row, column) on the SHEET
   * — `plan.md` D21. ⚠ On the CONTEXT rather than rebuilt in `gridColumns`,
   * beside `rules` and for its reason: built once per plot, not per cell.
   */
  backed: SheetBackedReader;
  /** A row's final bar-height fraction — rule, then §12.7's column, then fixed. */
  barFractionOf: (rowId: string) => number;
  firstDay: DayIndex;
  totalDays: number;
}

/**
 * One page's display list, and the frame §12.11's designer needs to invert a
 * drag back into an anchor.
 *
 * ⚠ Two values rather than one, because they have different lifetimes: the page
 * is handed to a backend and may be serialised, and the frame is read only by
 * the live preview. See the note on `anchors` inside.
 */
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
  const bodyH = Math.max(0, page.contentHeight - m.headerHeight - m.legendHeight - m.footerHeight);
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
    ops.push(...titleBlock(ctx));
  }

  // ---- 3. period bands, behind everything (§12.8) -------------------------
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

  // ---- 6. grid columns ----------------------------------------------------
  if (timelineX > page.contentX) {
    ops.push(...gridColumns(ctx, pageRows, columns, bodyY, bodyH, boxOf));
  }

  // ---- 7. vertical period lines through the body -------------------------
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
  if ((input.sheet.media ?? []).length > 0) {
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
    for (const b of mediaBadges(input.sheet.media, places, scale.pxPerDay, timelineX)) {
      body.push({ op: "rect", x: b.x - 1, y: b.y - 1, w: b.w + 2, h: b.h + 2, fill: "#ffffff", stroke: palette.grid, strokeWidth: 0.75, from: `media:${b.id}` });
      body.push({ op: "image", x: b.x, y: b.y, w: b.w, h: b.h, src: b.src, from: `media:${b.id}` });
    }
  }

  // ---- 9. relationship lines, above the bars ------------------------------
  if (template.showLinks) {
    body.push(...linkOps(ctx, pageRows, barBoxes));
  }
  ops.push(...clipOpsToRect(body, timelineRect));

  // ---- 10. emphasis: curtain / highlight (§12.8) --------------------------
  if (template.curtain) {
    ops.push(...emphasis(ctx, scale, X, bodyY, bodyH, timelineX, timelineW));
  }

  // ---- 11. date lines -----------------------------------------------------
  // ⚠ Their labels share the timescale band with its own labels, and with each other: each is
  // placed clear of what is already there (`lineLabel.ts`), and then becomes an obstacle itself,
  // so a Today beside the data date cannot land on it either.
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

  // ---- 12. legend (§12.9 — generated, never drawn) ------------------------
  if (template.showLegend && m.legendHeight > 0) {
    ops.push(...legend(ctx, pageRows, bodyY + bodyH));
  }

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
    ops.push(...annotationLayer(template.annotations, anchors, family, m.dpi));
  }

  // ---- 14. footer: match line and provenance (§12.6, §12.11) --------------
  ops.push(...footer(ctx));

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

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/**
 * A date field from a template, or null if it is not a usable date.
 *
 * ⚠ **A template is data (invariant 5), so the plotter must never throw on one.**
 * `toDayIndex` throws on anything that is not `YYYY-MM-DD`, and a template can
 * carry a half-entered date, a field from a newer version, or a value someone
 * typed into a file by hand. Letting that propagate took the entire application
 * to a blank page the first time an emphasis window was switched on before its
 * dates were chosen. An output that cannot draw one feature must draw the rest.
 */
function dayOrNull(date: string | undefined | null): DayIndex | null {
  if (!date) return null;
  try {
    return toDayIndex(date);
  } catch {
    return null;
  }
}

function isWeekend(day: DayIndex): boolean {
  const dow = (((day + 4) % 7) + 7) % 7;
  return dow === 0 || dow === 6;
}

/**
 * A compiled calendar throws outside its window, and the window is sized from
 * the project's dates — a plot that runs a few days past the last task would
 * otherwise take the whole page down over shading.
 */
function safeIsWorking(cal: WorkingCalendar, day: DayIndex): boolean {
  try {
    return cal.isWorking(day);
  } catch {
    return !isWeekend(day);
  }
}

function titleBlock(ctx: PageContext): DrawOp[] {
  const { input, page, palette, m } = ctx;
  const { template } = input;
  const family = template.type.family;
  const ops: DrawOp[] = [];
  // ⚠ From the CONTENT box, not from `marginPx` against the sheet edge. With a
  // bleed the sheet is bigger than the finished page, and a title measured from
  // the sheet lands nearer the cut than intended — or past it.
  const x = page.contentX;
  const width = page.contentWidth;

  const title = template.title || input.sheet.name || "Schedule";
  ops.push({
    op: "text",
    x,
    y: page.bleedPx + page.marginPx + m.title,
    text: fitText(title, m.title, width, ctx.measure, true),
    size: m.title,
    family,
    fill: palette.text,
    weight: 600,
    baseline: "alphabetic",
    maxWidth: width,
  });

  // §12.11 — "every plotted output records its data date, snapshot, template
  // name and version, and who produced it — in the title block, not in a file
  // property". A deliverable whose provenance lives in metadata is a deliverable
  // nobody can check once it has been printed.
  const provenance = [
    template.subtitle,
    input.dataDate ? `Data date ${input.dataDate}` : "",
    input.snapshotName ? `Snapshot ${input.snapshotName}` : "Live data",
    `${template.name}${input.templateVersion ? ` v${input.templateVersion}` : ""}`,
    input.producedBy ? `Produced by ${input.producedBy}` : "",
  ]
    .filter(Boolean)
    .join("  ·  ");

  ops.push({
    op: "text",
    x,
    y: page.bleedPx + page.marginPx + m.title + m.subtitle * 1.4,
    text: fitText(provenance, m.subtitle, width, ctx.measure),
    size: m.subtitle,
    family,
    fill: palette.dim,
    baseline: "alphabetic",
    maxWidth: width,
  });
  return ops;
}

function timescaleHeader(
  ctx: PageContext,
  scale: OutputScale,
  timelineX: number,
  timelineW: number,
): DrawOp[] {
  const { page, palette, m, input } = ctx;
  const family = input.template.type.family;
  const ops: DrawOp[] = [];
  const top = page.contentY;

  ops.push({
    op: "rect",
    x: timelineX,
    y: top,
    w: timelineW,
    h: m.headerHeight,
    fill: palette.background,
    stroke: palette.grid,
    strokeWidth: input.template.type.gridLineWidth,
  });

  /**
   * ⚠⚠ **The tiers sit at the FOOT of the band, not its top.** The band grows
   * for §12.7's angled column headers, and a timescale anchored to the top would
   * leave the gap BELOW itself — a strip of empty paper between the dates and the
   * bars they date. The extra room belongs above, where the headers lean.
   */
  const tiersTop = top + m.headerHeight - scale.tiers.length * m.tierHeight;
  scale.tiers.forEach((tier, i) => {
    const y = tiersTop + i * m.tierHeight;
    for (const cell of tier.cells) {
      const x = timelineX + cell.x;
      ops.push({
        op: "line",
        x1: x,
        y1: y,
        x2: x,
        y2: y + m.tierHeight,
        stroke: palette.grid,
        strokeWidth: input.template.type.gridLineWidth,
      });
      const pad = m.timescale * 0.4;
      const room = cell.width - pad * 2;
      const text = fitText(cell.label, m.timescale, room, ctx.measure);
      if (!text) continue;
      const align = tier.spec.align ?? "start";
      const anchor = align === "middle" ? "middle" : align === "end" ? "end" : "start";
      const tx = align === "middle" ? x + cell.width / 2 : align === "end" ? x + cell.width - pad : x + pad;
      ops.push({
        op: "text",
        x: tx,
        y: y + m.tierHeight / 2,
        text,
        size: m.timescale,
        family,
        fill: i === 0 ? palette.text : palette.dim,
        anchor,
        baseline: "middle",
        weight: i === 0 ? 600 : 400,
        maxWidth: room,
      });
    }
    if (i > 0) {
      ops.push({
        op: "line",
        x1: timelineX,
        y1: y,
        x2: timelineX + timelineW,
        y2: y,
        stroke: palette.grid,
        strokeWidth: input.template.type.gridLineWidth,
      });
    }
  });
  return ops;
}

function gridColumns(
  ctx: PageContext,
  pageRows: ArrangedRow[],
  columns: Column[],
  bodyY: number,
  bodyH: number,
  boxOf: (i: number) => RowBox,
): DrawOp[] {
  const { page, palette, m, input } = ctx;
  const { template, result } = input;
  const family = template.type.family;
  const ops: DrawOp[] = [];
  const gridX = page.contentX;
  const gridW = page.splitX - gridX;
  if (gridW <= 0 || columns.length === 0) return ops;
  const rowIds = input.numberedRows ?? input.sheet.rows.map((r) => r.id);

  // Widths in proportion to the sheet's own, so a template inherits the column
  // sizing someone already tuned rather than dividing the strip equally.
  const totalWidth = columns.reduce((s, c) => s + (c.width || 120), 0);
  const xs: number[] = [];
  let acc = gridX;
  for (const c of columns) {
    xs.push(acc);
    acc += ((c.width || 120) / totalWidth) * gridW;
  }
  const widthOf = (i: number) => (i + 1 < xs.length ? xs[i + 1] : gridX + gridW) - xs[i];

  // Header
  ops.push({
    op: "rect",
    x: gridX,
    y: page.contentY,
    w: gridW,
    h: m.headerHeight,
    fill: palette.background,
    stroke: palette.grid,
    strokeWidth: template.type.gridLineWidth,
  });
  columns.forEach((col, i) => {
    const pad = m.columnHeader * 0.4;
    /**
     * §12.7's header angle: the column's own, or the template's default.
     *
     * ⚠ `?? `, not `||`. A column that deliberately wants a LEVEL header on an
     * otherwise diagonal sheet stores 0 — and `||` would read that 0 as "unset"
     * and hand it the template's angle, which is the one value it asked not to
     * have.
     */
    const angle = col.headerAngle ?? template.type.columnHeaderAngle;
    // ⚠⚠ The bound moves with the angle — §12.7's whole clause. `bandMax` is
    // what the band was allowed to grow to, so a rotated header may use it.
    const room = headerTextRoom(angle, widthOf(i) - pad * 2, m.headerHeight - pad * 2);
    const text = fitText(col.name, m.columnHeader, room, ctx.measure, true);
    if (text) {
      const align =
        col.headerAlign ?? template.type.columnHeaderAlign ?? defaultHeaderAlign(angle);
      /**
       * ⚠ `text`, not `col.name` — the FITTED run. §12.7's alignment places the
       * header's extent across its column, and a run that was truncated to fit
       * occupies the truncated width. Measuring the untruncated name would push
       * every long header left of where it is actually drawn.
       */
      const at = headerAnchor({
        angleDeg: angle,
        columnX: xs[i],
        columnWidth: widthOf(i),
        bandTop: page.contentY,
        bandHeight: m.headerHeight,
        pad,
        align,
        textLength: ctx.measure(text, m.columnHeader, true),
      });
      ops.push({
        op: "text",
        x: at.x,
        y: angle ? at.y : page.contentY + m.headerHeight - m.columnHeader * 0.8,
        text,
        size: m.columnHeader,
        family,
        fill: palette.text,
        weight: 600,
        baseline: "alphabetic",
        maxWidth: room,
        ...(at.anchor !== "start" ? { anchor: at.anchor } : {}),
        ...(angle ? { angle } : {}),
      });
    }
  });

  // Rows
  pageRows.forEach((row, i) => {
    // ⚠ The row's OWN height, from the same list the timeline uses. The printed
    // grid and the printed bars are one view, exactly as the two panels on
    // screen are, and a row that grew for a tall bar has to grow in both.
    const { y, h: rowH } = boxOf(i);
    if (y + rowH > bodyY + bodyH) return;
    const r = result.tasks.get(row.row.id);
    const isSummary = r?.role === "summary";

    if (template.type.rowBanding && i % 2 === 1) {
      ops.push({ op: "rect", x: gridX, y, w: gridW, h: rowH, fill: palette.grid, opacity: 0.25 });
    }

    /**
     * §3.5's cell BACKGROUND — "`Total Float < 5d AND Critical = false` → amber
     * row", the spec's own worked example, which the plotted grid drew in
     * `palette.text` like every other cell.
     *
     * ⚠ Drawn per CELL rather than per row, because §3.5 rules are "scoped to
     * the whole row or named columns" and a column-scoped rule that painted the
     * whole row would be a different rule from the one the author wrote.
     *
     * ⚠ Before the row separator below, not after: a background pushed later
     * paints over the grid line and the row loses its bottom edge — paint order
     * is array order, and there are no z-indices to fall back on.
     */
    columns.forEach((col, ci) => {
      const bg = ctx.rules.cell(row.row.id, col.id).background;
      if (!bg) return;
      ops.push({
        op: "rect",
        x: xs[ci],
        y,
        w: widthOf(ci),
        h: rowH,
        // The print-safe / mono variant applies, as it does to a rule's bar
        // fill: a tint off the screen landing on a page that gets photocopied.
        fill: applyVariant(bg, palette.variant),
      });
    });

    ops.push({
      op: "line",
      x1: gridX,
      y1: y + rowH,
      x2: gridX + gridW,
      y2: y + rowH,
      stroke: palette.grid,
      strokeWidth: template.type.gridLineWidth,
    });

    // ⚠ Fit at the size the text is actually DRAWN at. A summary row uses
    // `summaryRow`, which is larger than `cell` in both shipped families, and
    // fitting against the smaller budget let a bold 9pt date overflow a column
    // sized for 8pt — on screen the summary's Start and Finish ran together as
    // "2026-01-052026-02-03". The two sizes must be one variable.
    const size = isSummary ? ptToPx(template.type.summaryRow, m.dpi) : m.cell;
    columns.forEach((col, ci) => {
      const pad = size * 0.4;
      // §12.7's indentation guide: the first column carries the hierarchy, and a
      // WBS printed flat loses the only structure the programme has.
      const indent = ci === 0 ? row.depth * size * 1.1 : 0;
      const room = widthOf(ci) - pad * 2 - indent;
      const raw = cellTextFor(row, col, r, rowIds, input.baseline, input.costOf, ctx.backed);
      // §3.5's remaining three cell properties. A rule's weight and colour win
      // over the template's summary styling, as they do in the grid on screen.
      // ⚠ Read BEFORE fitting, because the weight decides how wide the text
      // actually is — measuring a bold cell with the regular face is how one
      // fits by a hair and then overflows the column it was fitted to.
      const fmt = ctx.rules.cell(row.row.id, col.id);
      const drawnBold = !!fmt.bold || (isSummary && template.type.summaryBold);
      // ⚠ A date SHORTENS before it truncates — see `fitDate`. Applied here and
      // not inside `fitText`, because `fitText` fits arbitrary labels and has no
      // business knowing what a date is; only this call site knows the column.
      const text = fitText(
        col.type === "date" ? fitDate(raw, size, room, ctx.measure, drawnBold) : raw,
        size,
        room,
        ctx.measure,
        drawnBold,
      );
      if (!text) return;
      ops.push({
        op: "text",
        x: xs[ci] + pad + indent,
        y: y + rowH / 2,
        text,
        size,
        family,
        /**
         * ⚠ A rule's text colour is used AS AUTHORED, or dropped entirely on a
         * print-safe or mono palette — never mapped through `applyVariant` the
         * way its background is.
         *
         * The variant transforms are built for FILLS: print-safe pulls a colour
         * toward white, which is right behind text and illegible as text, and
         * mono flattens hue to luma, which turns a light amber into #b4b4b4 on
         * white paper. A photocopy that loses a colour still reads; one that
         * loses the words does not, and the cell's own background still carries
         * the distinction on both variants.
         */
        fill:
          fmt.textColor && palette.variant === "colour"
            ? fmt.textColor
            : row.contextOnly
              ? palette.dim
              : palette.text,
        weight: fmt.bold ? 700 : isSummary && template.type.summaryBold ? 600 : 400,
        ...(fmt.italic ? { italic: true } : {}),
        baseline: "middle",
        maxWidth: room,
      });
    });
  });

  // Column separators, drawn last so they sit over the banding.
  xs.forEach((x, i) => {
    if (i === 0) return;
    ops.push({
      op: "line",
      x1: x,
      y1: page.contentY,
      x2: x,
      y2: bodyY + bodyH,
      stroke: palette.grid,
      strokeWidth: template.type.gridLineWidth,
    });
  });
  return ops;
}

/**
 * §12.6's necking — the stretches of a COLLAPSED summary where no child runs.
 * `null` when there is nothing to neck, and the caller then draws the plain spine.
 *
 * ⚠⚠ **Only when the children are actually collapsed.** If they are drawn
 * beneath the summary, the bar is not the only evidence and §12.6's clause is
 * about the case where it is. Tested against the rows ON THIS PLOT rather than a
 * flag, because that is the question — what can this reader see?
 *
 * ⚠⚠ **Descendant SUMMARIES are excluded from the spans.** A sub-summary spans
 * its own children *including their gaps*, so counting it would fill in exactly
 * the idle stretches this is drawing. Only leaves carry real occupancy.
 */
function summaryNeck(ctx: PageContext, row: ArrangedRow, r: TaskResult): NeckSegment[] | null {
  const { template, sheet, result } = ctx.input;
  if (!template.bar.neck || !row.hasChildren) return null;
  const drawn = new Set(ctx.rows.map((a) => String(a.row.id)));
  const kids = descendantsOf(sheet.rows, row.row.id);
  if (kids.length === 0 || kids.some((k) => drawn.has(String(k.id)))) return null;

  const spans = kids
    .map((k) => result.tasks.get(String(k.id)))
    .filter((t): t is TaskResult => t !== undefined && t.role !== "summary")
    .map((t) => ({ from: t.startDay, to: t.finishDay }));
  if (spans.length === 0) return null;

  return neckSegments(
    { from: r.startDay, to: r.finishDay },
    spans,
    workingDayReaderFor(result),
  );
}

function barOps(
  ctx: PageContext,
  row: ArrangedRow,
  r: TaskResult,
  box: RowBox,
  X: (day: DayIndex) => number,
  scale: OutputScale,
  boxes: Map<string, { x: number; w: number; y: number; h: number }>,
  clip: Rect,
): DrawOp[] {
  const { input, palette, m } = ctx;
  const { template, sheet } = input;
  const family = template.type.family;
  const style = template.bar;
  const ops: DrawOp[] = [];

  // ⚠ The engine's own indices and moments — see `TaskResult.startDay`.
  const span = barSpan(scale, r.startDay, r.finishDay, r.startAt, r.finishAt);
  /**
   * ⚠ `X` carries the timeline's left margin and `barSpan.x` does not, so the
   * origin is recovered from `X` itself: `X(scale.from)` IS that margin. Adding
   * the span's own x is what lets a sub-day bar start part-way into a day —
   * `X(r.startDay)` could only ever land on a day boundary.
   */
  const x = X(scale.from) + span.x;
  const w = span.width;
  // §12.7's inherit / override / layer is applied by the resolver — `override`
  // drops the sheet's formatting before it can reach the page at all.
  const ruleFormat = ctx.rules.bar(row.row.id);
  const y = box.y;
  /**
   * §3.5's bar height, which had never reached the page.
   *
   * ⚠ It goes straight through because it is a FRACTION and always was one —
   * that is what the screen's `barHeight` was changed to, and the reason a page
   * row and a screen row being different scales no longer matters. The ROW has
   * already been grown to fit it (`plot()`), so `barGeometry` centring the bar
   * in its own row is all that is left.
   *
   * ⚠ The fallback is the template's `bar.height`, not the screen's default —
   * an unruled row on this page keeps looking exactly as this template says.
   */
  const rowH = box.h;
  const geom = barGeometry(y, rowH, ctx.barFractionOf(row.row.id), style.height);
  const h = geom.height;
  const top = geom.top;
  const fill = barFill(
    template,
    palette,
    sheet,
    row,
    r,
    // ⚠ `layer` withholds only the sheet's FILL, so the template's palette
    // mapping wins the colour while the sheet's dash, height, shape and labels
    // still come through. Withholding everything would just be `override`.
    template.bar.sheetFormatting === "layer" ? undefined : ruleFormat.barFill,
  );
  /**
   * The one colour that stands in for the fill, for the things that are NOT the
   * bar: a label's contrast reference, a split bar's reduced-emphasis lower
   * band, `banded`'s contrasting band and the progress overlay.
   *
   * ⚠⚠ **It is no longer the shape's fallback.** Every §12.7 shape now carries
   * the real fill — a chevron, a hairline, a split bar's upper band and all five
   * milestone shapes — clipped to its own outline by `draw.ts`, which is what
   * the canvas has always done with `ctx.clip()`. A rule saying "phase rows →
   * chevron" plus "phase rows → gradient" used to silently drop the second, on
   * the page only, and the screen drew it correctly the whole time.
   *
   * ⚠ The four uses left are deliberate and stay flattened: none of them is the
   * bar. A band drawn ON a ramped bar has to be one colour to read as a band,
   * and a progress overlay that ramped would compete with the fill underneath it.
   */
  const solidFill = flattenFill(fill);
  /**
   * §12.7's shape, with a RULE beating the template.
   *
   * ⚠ Same precedence as the fill above — "a rule beats criticality, which beats
   * the palette default" — because a person who writes "phase rows → chevron"
   * means it for those rows regardless of which template is applied.
   */
  const shape = ruleFormat.barShape ?? style.shape;
  const endpoint = ruleFormat.barMilestoneShape ?? style.milestoneShape;
  const opacity = (row.contextOnly ? 0.45 : 1) * style.opacity * (ruleFormat.barOpacity ?? 1);
  /**
   * §3.5's stroke and dash — "`Status = Delayed` → bar stroke 2px, dashed, red"
   * is the spec's own first worked example, and until now it plotted as a plain
   * bar.
   *
   * ⚠ Same precedence as fill and shape: a rule beats the template's own
   * `bar.stroke` / `bar.dash`, and where the rule is silent the template's value
   * stands. ⚠ An EMPTY dash array from a rule is "solid", not "unset" — that is
   * how a rule turns a dashed template style back off for its own rows.
   */
  const stroke =
    ruleFormat.barStroke !== undefined
      ? // The print-safe / mono variant applies here for the same reason it
        // applies to a solid rule fill: it is a colour off the sheet landing on
        // a page that may be photocopied.
        applyVariant(ruleFormat.barStroke, palette.variant)
      : (style.stroke ?? undefined);
  const strokeWidth = ruleFormat.barStrokeWidth ?? style.strokeWidth;
  // §12.7's cap belongs to the TEMPLATE — §3.5's rule list does not name it.
  const cap = style.cap;
  const dashArray = ruleFormat.barDash ?? style.dash;
  const dash = dashArray.length ? dashArray : undefined;
  boxes.set(row.row.id, { x, w, y: top, h });

  // ---- baseline, under the live bar (§12.7) ----
  const bl = template.showBaseline && style.baseline !== "none" ? input.baseline?.rows[row.row.id] : undefined;
  if (bl && r.role !== "summary") {
    const b = barSpan(scale, toDayIndex(bl.start), toDayIndex(bl.finish));
    const bx = X(toDayIndex(bl.start));
    if (style.baseline === "behind") {
      ops.push({ op: "rect", x: bx, y: top, w: b.width, h, fill: palette.baseline, opacity: 0.35 });
    } else if (style.baseline === "ghost") {
      ops.push({
        op: "rect",
        x: bx,
        y: top,
        w: b.width,
        h,
        stroke: palette.baseline,
        strokeWidth: style.strokeWidth,
        dash: [m.rowHeight * 0.15, m.rowHeight * 0.15],
      });
    } else {
      // "beneath" — a thin bar under the live one, so slippage reads as the live
      // bar having moved off it rather than as two bars of equal weight.
      ops.push({
        op: "rect",
        x: bx,
        y: y + m.rowHeight - Math.max(1, m.rowHeight * 0.12),
        w: b.width,
        h: Math.max(1, m.rowHeight * 0.09),
        fill: palette.baseline,
        opacity: 0.8,
      });
    }
  }

  if (r.role === "milestone") {
    const cx = x + scale.pxPerDay / 2;
    const cy = y + m.rowHeight / 2;
    const s = m.rowHeight * 0.3;
    // ⚠ `glyph`, not `shape` — the outer `shape` is the BAR shape now.
    const glyph = milestoneShape(endpoint, cx, cy, s);
    // §12.7's fills reach a milestone too. ⚠ A circle needs its own clip: it is
    // the one shape `milestonePoints` reports rather than approximating, because
    // a many-sided stand-in prints visibly faceted at plot scale.
    if (glyph.circle) {
      ops.push(...circleFillOps(cx, cy, s, fill, { opacity }));
    } else {
      ops.push(...polygonFillOps(glyph.points!, fill, { opacity }));
    }
    // §3.5's `barLabel` replaces the RIGHT caption here too — a milestone's one
    // label IS the right slot, so a rule saying "⚠ LONG LEAD" would otherwise be
    // the one place on the page it did not appear.
    const label =
      ruleFormat.barLabel ??
      labelText(style.labels.right.columnId, sheet, row, r, input.baseline, input.costOf, input.numberedRows);
    if (label) {
      const room = clip.x + clip.w - (cx + s + m.milestoneLabel * 0.5);
      const text = fitText(label, m.milestoneLabel, room, ctx.measure);
      if (text) {
        ops.push({
          op: "text",
          x: cx + s + m.milestoneLabel * 0.5,
          y: cy,
          text,
          size: m.milestoneLabel,
          family,
          fill: palette.text,
          baseline: "middle",
          opacity,
          maxWidth: room,
        });
      }
    }
    return ops;
  }

  if (r.role === "summary") {
    // A spine with end caps — a phase must never read as a very long activity.
    const spineH = Math.max(1, h * 0.35);
    const sy = y + (m.rowHeight - spineH) / 2 - spineH * 0.5;
    const neck = summaryNeck(ctx, row, r);
    if (neck && hasNeck(neck)) {
      // ⚠ Segment geometry goes through `barSpan`, the same function the bar
      // itself used, so a necked summary cannot land a pixel off the plain one.
      for (const seg of neck) {
        /**
         * ⚠⚠ `X()` for the position and `barSpan` for the WIDTH ONLY — exactly
         * as the bar above does it. `barSpan.x` comes from `xOfDay`, which does
         * NOT carry the timeline's left offset, so using it drew every segment
         * shifted left under the grid strip. The bar looked truncated and the
         * suite stayed green; the control render with necking off is what showed it.
         */
        const segH = seg.active ? spineH : Math.max(1, spineH * 0.34);
        ops.push({
          op: "rect",
          x: X(seg.from),
          y: sy + (spineH - segH) / 2,
          w: barSpan(scale, seg.from, seg.to).width,
          h: segH,
          fill: palette.summary,
          opacity,
        });
      }
    } else {
      ops.push({ op: "rect", x, y: sy, w, h: spineH, fill: palette.summary, opacity });
    }
    const cap = Math.min(h * 0.5, w / 2);
    ops.push({
      op: "polygon",
      points: [
        [x, sy],
        [x + cap, sy],
        [x, sy + spineH + cap],
      ],
      fill: palette.summary,
      opacity,
    });
    ops.push({
      op: "polygon",
      points: [
        [x + w, sy],
        [x + w - cap, sy],
        [x + w, sy + spineH + cap],
      ],
      fill: palette.summary,
      opacity,
    });
  } else if (shape === "hairline") {
    // ⚠ Through the ordinary fill path, exactly as the Gantt does it — a
    // hairline is a thin RECT, not a special case. A gradient ramps along its
    // length and a hatch gives it a few strokes; that is what the author asked
    // for, and "too thin to bother" was the plotter deciding for them while the
    // screen honoured it.
    ops.push(
      ...fillOps(
        { x, y: y + m.rowHeight / 2 - Math.max(0.5, h * 0.08), w, h: Math.max(1, h * 0.16) },
        fill,
        { opacity },
      ),
    );
  } else if (shape === "split") {
    // §12.7 — two stacked half-height bands sharing the span. Geometry from
    // `model/barShape.ts` so the Gantt and the page cannot disagree about where
    // the seam sits.
    const { upper, lower } = splitBands(x, top, w, h);
    const alt = template.bar.fillAlt;
    // ⚠ The UPPER band carries the real fill and the lower one does not — the
    // same division the Gantt makes, where `barRect` becomes the upper half and
    // the lower is painted from `flattenFill`. Ramping both would read as one
    // tall bar with a seam through it rather than as two bands.
    ops.push(...fillOps({ x: upper.x, y: upper.y, w: upper.w, h: upper.h }, fill, { opacity }));
    // ⚠ No second binding → the SAME fill at reduced emphasis, never empty. A
    // half-height bar with page showing under it reads as a rendering fault.
    ops.push({ op: "rect", ...lower, fill: alt ?? solidFill, opacity: alt ? opacity : opacity * 0.55 });
    // The stroke goes round the PAIR, once. Stroking each band would draw a line
    // through the middle of the bar and make a split read as two activities.
    ops.push({ op: "rect", x, y: top, w, h, stroke, strokeWidth, dash, cap, opacity });
  } else if (shape === "banded") {
    // §12.7 — a full-height bar with a contrasting band through its middle third.
    // The bar is drawn whole first: the band is an annotation ON it, so span,
    // progress and endpoints all still read normally.
    ops.push(...fillOps({ x, y: top, w, h }, fill, { opacity }));
    const band = bandRect(x, top, w, h);
    ops.push({
      op: "rect",
      ...band,
      // No second colour → a contrasting tint of the bar's own, so the shape is
      // never invisible. `contrastBand` decides light-or-dark from the fill's
      // luma rather than always darkening, which vanishes on an already-dark bar.
      fill: template.bar.fillAlt ?? contrastBand(solidFill),
      opacity,
    });
    ops.push({ op: "rect", x, y: top, w, h, stroke, strokeWidth, dash, cap, opacity });
  } else {
    const poly = barPolygon(shape, x, top, w, h);
    if (poly) {
      // §12.7's fills on a chevron. ⚠ `polygonFillOps` generates the fill over
      // the shape's bounding box and clips it to the OUTLINE — a chevron is
      // concave, so the rect clip the hatch machinery uses would leave lines
      // crossing the notch.
      ops.push(...polygonFillOps(poly, fill, { stroke, strokeWidth, dash, cap, opacity }));
    } else {
      // §12.7's fills. `fillOps` is the one place a fill becomes geometry, so
      // the bar hatches and ramps identically here, on the canvas and in the PDF.
      // ⚠ Fill only — the rect below draws the stroke and dash. Passing the
      // stroke to both would double it, which reads as a heavier bar rather
      // than as a bug.
      ops.push(
        ...fillOps({ x, y: top, w, h }, fill, {
          radius: shape === "rounded" ? h * 0.3 : undefined,
          opacity,
        }),
      );
      ops.push({
        op: "rect",
        x,
        y: top,
        w,
        h,
        stroke,
        strokeWidth,
        radius: shape === "rounded" ? h * 0.3 : undefined,
        dash,
        cap,
        opacity,
      });
    }

    // ---- progress (§12.7) ----
    const pct = Math.max(0, Math.min(100, r.percentCompleteDuration)) / 100;
    if (pct > 0 && style.progress !== "none") {
      const done: Rect = { x, y: top, w: w * pct, h };
      if (style.progress === "hatch") {
        ops.push(
          ...hatchLines(done, {
            spacing: Math.max(2, m.rowHeight * 0.22),
            stroke: palette.background,
            strokeWidth: Math.max(0.5, m.rowHeight * 0.05),
            opacity: 0.9,
          }),
        );
      } else if (style.progress === "darken") {
        ops.push({ op: "rect", ...rectOf(done), fill: "#000000", opacity: 0.28 });
      } else {
        // overlay — a thinner solid bar inside the outline
        ops.push({
          op: "rect",
          x: done.x,
          y: done.y + h * 0.25,
          w: done.w,
          h: h * 0.5,
          fill: solidFill,
          opacity: Math.min(1, opacity + 0.2),
        });
      }
    }
  }

  // ---- label slots (§12.7) ----
  ops.push(...barLabels(ctx, row, r, { x, y: top, w, h }, clip, ruleFormat.barLabel, solidFill));
  return ops;
}

function rectOf(r: Rect): { x: number; y: number; w: number; h: number } {
  return { x: r.x, y: r.y, w: r.w, h: r.h };
}

function barLabels(
  ctx: PageContext,
  row: ArrangedRow,
  r: TaskResult,
  box: Rect,
  clip: Rect,
  /**
   * §3.5's `barLabel`, when a rule set one.
   *
   * ⚠ It is LITERAL TEXT, not a column id — a rule says "⚠ LONG LEAD", it does
   * not bind a slot. And it replaces the RIGHT slot specifically, exactly as it
   * does on the Gantt (`render/gantt/barLabels.ts` carries the reasoning):
   * right is the primary caption, and stamping the same words in all four slots
   * would ring the bar with them.
   *
   * ⚠ The template's own slot MODEL stays forked from the screen's (§12.5) —
   * this is the rule's text landing in whichever slot each surface calls
   * primary, not the two slot lists converging.
   */
  ruleLabel?: string,
  /**
   * The bar's own flattened fill, for the `inside` slot only — see `emit`.
   *
   * Optional so the parameter cannot silently change what the other three slots
   * draw: absent, `inside` falls back to `palette.text` exactly as before.
   */
  barColor?: string,
): DrawOp[] {
  const { input, palette, m } = ctx;
  const { template, sheet } = input;
  const family = template.type.family;
  const slots = template.bar.labels;
  const ops: DrawOp[] = [];
  const cy = box.y + box.h / 2;

  const emit = (
    slot: { columnId: string | null; size: number | null; color: string | null },
    x: number,
    y: number,
    anchor: TextOp["anchor"],
    room: number,
    override?: string,
    /**
     * The colour to use when the slot does not name one. Only the `inside` slot
     * passes anything: it is the one drawn ON the bar, so `palette.text` is a
     * colour chosen against PAPER being used against a bar fill.
     *
     * ⚠⚠ Measured on the shipped palette: `palette.text` reads **3.29:1** on
     * the default bar, **3.14** on critical and **2.26** on summary — all under
     * AA. Derived, the same three are 4.83 / 5.07 / 7.04. This is the twin of
     * the Gantt's `inside` defect (`render/gantt/Gantt.tsx`), and it is milder
     * there only because `palette.text` is dark on a mid-dark bar rather than
     * dim on a saturated one.
     *
     * ⚠ **`slot.color` still wins, and that is what makes this migration-safe.**
     * `LabelSlotSchema.color` defaults to `null` — genuinely "unset", never a
     * value the schema supplied — so deriving on `null` cannot overwrite an
     * author's choice. It fills a gap rather than overriding a decision, which
     * is the distinction `LEGACY_UNUSED_BAR_FILL` in `template.ts` exists to
     * protect. No shipped template enables this slot, so the only outputs that
     * change are the ones that were unreadable.
     */
    unsetColor?: string,
  ) => {
    const raw = override ?? labelText(slot.columnId, sheet, row, r, input.baseline, input.costOf, input.numberedRows);
    if (!raw) return;
    const size = slot.size ? ptToPx(slot.size, m.dpi) : m.barLabel;
    const text = fitText(raw, size, room, ctx.measure);
    if (!text) return;
    ops.push({
      op: "text",
      x,
      y,
      text,
      size,
      family,
      fill: slot.color ?? unsetColor ?? palette.text,
      anchor,
      baseline: "middle",
      opacity: row.contextOnly ? 0.45 : 1,
      maxWidth: room,
    });
  };

  const gap = m.barLabel * 0.5;
  emit(slots.left, box.x - gap, cy, "end", Math.max(0, box.x - gap - clip.x));
  emit(
    slots.right,
    box.x + box.w + gap,
    cy,
    "start",
    Math.max(0, clip.x + clip.w - (box.x + box.w + gap)),
    ruleLabel,
  );
  emit(
    slots.inside,
    box.x + box.w / 2,
    cy,
    "middle",
    Math.max(0, box.w - gap * 2),
    undefined,
    barColor === undefined ? undefined : contrastColor(barColor),
  );
  emit(slots.above, box.x, box.y - gap, "start", Math.max(0, clip.x + clip.w - box.x));
  return ops;
}

function linkOps(
  ctx: PageContext,
  pageRows: ArrangedRow[],
  boxes: Map<string, { x: number; w: number; y: number; h: number }>,
): DrawOp[] {
  const { input, palette, m } = ctx;
  const ops: DrawOp[] = [];
  const arrow = Math.max(1, m.rowHeight * 0.18);

  for (const row of pageRows) {
    const to = boxes.get(row.row.id);
    const exp = input.result.tasks.get(row.row.id)?.explanation;
    if (!to || !exp) continue;
    const preds = [
      ...(exp.drivingPredecessor ? [{ id: exp.drivingPredecessor.id, driving: true }] : []),
      ...exp.otherPredecessors.map((p) => ({ id: p.id, driving: false })),
    ];
    const succCritical = input.result.tasks.get(row.row.id)?.critical ?? false;
    for (const { id, driving } of preds) {
      const from = boxes.get(id);
      // A predecessor on another page draws nothing rather than a line to
      // nowhere — the match line is what carries the reader across (§12.6).
      //
      // ⚠ This is NOT §6.2's dashed hidden-end case, and the distinction matters:
      // on screen a hidden end means "filtered out, you cannot see this row at
      // all", which invariant 8 requires the product to admit. Across a page
      // break the row IS in the deliverable, on another sheet, and §12.6's match
      // line is how the reader follows it. Dashing it here would claim a
      // dependency had been hidden when nothing was.
      if (!from) continue;
      const x1 = from.x + from.w;
      const y1 = from.y + from.h / 2;
      const x2 = to.x;
      const y2 = to.y + to.h / 2;
      const mid = x2 > x1 + arrow * 2 ? (x1 + x2) / 2 : x1 + arrow * 2;
      // §6.2's state, from the SHARED module — so the page and the screen cannot
      // disagree about which dependency drives the programme. Only the ink and the
      // base weight are the page's own (a page's weight is a fraction of a row, not
      // a pixel count — `PageSetup.mmPerDay`'s reasoning).
      const st = linkStyle(
        linkState({
          driving,
          predecessorCritical: input.result.tasks.get(id)?.critical ?? false,
          successorCritical: succCritical,
        }),
      );
      ops.push({
        op: "polyline",
        points: [
          [x1, y1],
          [mid, y1],
          [mid, y2],
          [x2, y2],
        ],
        stroke: st.role === "critical" ? palette.critical : palette.dim,
        strokeWidth: Math.max(0.5, m.rowHeight * 0.04 * st.weight),
        opacity: st.opacity,
        arrow: true,
      });
    }
  }
  return ops;
}

/**
 * §12.8's emphasis. A **curtain** greys everything outside the window; a
 * **highlight** greys everything inside it. Both are drawn as a wash over the
 * finished plot rather than by re-styling bars, so the programme underneath is
 * unchanged and the two can never disagree about what it says.
 */
function emphasis(
  ctx: PageContext,
  scale: OutputScale,
  X: (day: DayIndex) => number,
  bodyY: number,
  bodyH: number,
  timelineX: number,
  timelineW: number,
): DrawOp[] {
  const { input, palette } = ctx;
  const c = input.template.curtain!;
  const from = dayOrNull(c.from);
  const to = dayOrNull(c.to);
  // A window with no dates yet is not an error — it is a window nobody has
  // finished setting. Draw the programme, skip the emphasis.
  if (from === null || to === null) return [];
  const wash = palette.background;
  const ops: DrawOp[] = [];
  const x1 = Math.max(timelineX, X(Math.max(from, scale.from)));
  const x2 = Math.min(timelineX + timelineW, X(Math.min(to, scale.to) + 1));

  if (c.mode === "highlight") {
    if (x2 > x1) ops.push({ op: "rect", x: x1, y: bodyY, w: x2 - x1, h: bodyH, fill: wash, opacity: 0.68 });
    return ops;
  }
  // curtain — everything OUTSIDE the window
  if (x1 > timelineX) {
    ops.push({ op: "rect", x: timelineX, y: bodyY, w: x1 - timelineX, h: bodyH, fill: wash, opacity: 0.68 });
  }
  if (x2 < timelineX + timelineW) {
    ops.push({
      op: "rect",
      x: x2,
      y: bodyY,
      w: timelineX + timelineW - x2,
      h: bodyH,
      fill: wash,
      opacity: 0.68,
    });
  }
  return ops;
}

/**
 * §12.8's progress line on the PAGE — the fifth §6.2 overlay, which drew on the
 * Gantt and nowhere else until 2026-08-11.
 *
 * ⚠⚠ **Reuses `render/gantt/progressLine.ts` rather than deriving the points
 * again.** That module's whole content is a DECISION — a row's point means its
 * *outstanding work*, not the literal progress front, because the literal
 * reading makes the line wander the full chart on an on-plan programme. Two
 * implementations would eventually disagree about who is late, on the screen and
 * on the page, which is §12.5's "a page may look different, not DISAGREE" — the
 * rule `model/linkStyle.ts` was extracted to satisfy.
 *
 * ⚠ **A subset of the rows, and not contiguous.** `progressLine` skips summaries,
 * so a point's y comes from a rowId → index map, exactly as the Gantt does it.
 *
 * ⚠ The line starts and ends AT THE DATA DATE on the page's own body edges, so a
 * paginated plot draws its own share and the segments meet across a tile — the
 * same reasoning §12.6's match lines already rest on.
 */
function progressLineOps(
  ctx: PageContext,
  pageRows: ArrangedRow[],
  X: (day: DayIndex) => number,
  scale: OutputScale,
  bodyY: number,
  bodyH: number,
  boxOf: (i: number) => RowBox,
): DrawOp[] {
  const { input, palette, m } = ctx;
  if (!input.dataDate) return [];
  const dataDay = dayOrNull(input.dataDate);
  // ⚠ Outside this page's window the line is omitted, never pinned to an edge —
  // `dateLine`'s rule, and for its reason.
  if (dataDay === null || dataDay < scale.from || dataDay > scale.to) return [];

  const points = progressLine({
    rows: pageRows.map((r) => ({ id: String(r.row.id), result: input.result.tasks.get(r.row.id) })),
    dataDate: input.dataDate,
    calendarFor: () => input.calendar ?? undefined,
  });
  if (points.length === 0) return [];

  const indexOf = new Map<string, number>(pageRows.map((r, i) => [String(r.row.id), i]));
  const dataX = X(dataDay);
  const xy: [number, number][] = [[dataX, bodyY]];
  for (const pt of points) {
    const i = indexOf.get(pt.rowId);
    if (i === undefined) continue;
    const box = boxOf(i);
    if (box.y + box.h > bodyY + bodyH) continue;
    // ⚠ Clamped to the drawn window rather than dropped: a row whose point lies
    // off this tile still belongs to the line, and dropping it would join its
    // neighbours through a segment that crosses rows it never touched.
    const day = Math.min(Math.max(pt.day, scale.from), scale.to);
    xy.push([X(day), box.y + box.h / 2]);
  }
  xy.push([dataX, bodyY + bodyH]);

  return [
    {
      op: "polyline",
      points: xy,
      // ⚠ `text`, not `critical`: the DATA-DATE line is already critical, and two
      // overlays read against each other must not share a colour. `text` is also
      // the one §12.7's print-safe and mono variants are built to keep legible —
      // the fallback a §3.5 rule's own text colour is given on those variants.
      stroke: palette.text,
      strokeWidth: Math.max(1, m.rowHeight * 0.05),
    },
  ];
}

/** A text op's drawn box — its measured width placed by its anchor, its height its size. */
interface TextExtent {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

/**
 * Where the text in `ops` actually lies. ⚠ Measured with the PLOT's measurer (`ctx.measure`), the
 * one that fitted it — a box from a different measure would clear a label that is not there.
 */
function textExtents(ctx: PageContext, ops: readonly DrawOp[]): TextExtent[] {
  const out: TextExtent[] = [];
  for (const o of ops) {
    if (o.op !== "text") continue;
    const w = ctx.measure(o.text, o.size, (o.weight ?? 400) >= 600);
    const x1 = o.anchor === "middle" ? o.x - w / 2 : o.anchor === "end" ? o.x - w : o.x;
    // ⚠ Every label in the band is `baseline: "middle"`; a top or alphabetic one is boxed from its y.
    const y1 = o.baseline === "middle" ? o.y - o.size / 2 : o.baseline === "top" ? o.y : o.y - o.size;
    out.push({ x1, x2: x1 + w, y1, y2: y1 + o.size });
  }
  return out;
}

function dateLine(
  ctx: PageContext,
  date: DateStr,
  X: (day: DayIndex) => number,
  scale: OutputScale,
  bodyY: number,
  bodyH: number,
  color: string,
  label: string,
  band: { minX: number; maxX: number; taken: TextExtent[] },
): DrawOp[] {
  const day = dayOrNull(date);
  if (day === null || day < scale.from || day > scale.to) return [];
  const { m, input, palette } = ctx;
  const x = X(day);
  const text = `${label} ${date}`;
  const y = bodyY - m.headerHeight + m.tierHeight * 0.5;
  const width = ctx.measure(text, m.footnote);
  // Only what shares the label's height can collide with it.
  const obstacles = band.taken.filter((t) => t.y1 < y + m.footnote / 2 && t.y2 > y - m.footnote / 2);
  const labelX = placeLineLabel({ lineX: x, width, gap: m.footnote * 0.4, obstacles, minX: band.minX, maxX: band.maxX });
  if (labelX !== null) band.taken.push({ x1: labelX, x2: labelX + width, y1: y - m.footnote / 2, y2: y + m.footnote / 2 });
  const line: DrawOp = {
    op: "line",
    x1: x,
    y1: bodyY,
    x2: x,
    y2: bodyY + bodyH,
    stroke: color,
    strokeWidth: Math.max(1, m.rowHeight * 0.06),
    dash: [m.rowHeight * 0.3, m.rowHeight * 0.2],
  };
  // ⚠ Nowhere clear: the line without its label, never the label over another (`lineLabel.ts`).
  if (labelX === null) return [line];
  return [
    line,
    {
      op: "text",
      // ⚠ Placed clear of the timescale's own labels — see `placeLineLabel`. With room, this is
      // `x + footnote × 0.4`, exactly where it always went.
      x: labelX,
      // ⚠ ABOVE the rows, in the foot of the timescale header — the placement
      // every scheduler already reads. It used to sit at `bodyY + footnote`,
      // which is *inside row 1*, so on every plot carrying a data date the label
      // lay across that row's bar and could not be read. Found by rendering a
      // PDF and looking at it.
      //
      // Not below the body either, which was the first fix and was also wrong:
      // that gutter belongs to the legend, which already prints the data date,
      // so the plot would have stated it twice a few centimetres apart.
      // The TOP tier, not the bottom one. The bottom tier is the dense one —
      // weeks, sometimes days — and the label landed across two of its cells.
      // The top tier's cells are months or quarters and its label is left-
      // aligned at the cell start, so there is usually clear space to the right.
      // ⚠ USUALLY — a window starting on the data date put the label on the month's; hence `x`.
      y,
      text,
      size: m.footnote,
      family: input.template.type.family,
      fill: color || palette.text,
      baseline: "middle",
    },
  ];
}

/**
 * §12.9 — **the legend is generated, not drawn.** It lists the bar styles that
 * actually appear on this page plus the settings that change what the dates
 * mean. A hand-maintained legend is a legend that is wrong, and a legend that
 * omits §4.7's out-of-sequence setting is hiding the one switch that changes
 * every forecast date on the sheet.
 *
 * ## §12.9 names SIX things. Five are here; the sixth cannot be.
 *
 * bar styles used ✅ · formatting rules in force ✅ (`palette.byValue`) ·
 * the calendar key ✅ · the data date ✅ · out-of-sequence ✅
 *
 * ⚠⚠ **"Relationship types" is NOT here, and §6.2 says it must not be.** Its
 * *Relationship-line styling* section rules the question closed: *"A line's
 * appearance states what the line is doing, not what type it is… Type is
 * available on selection and in the detail panel (§3.7); it does not get the
 * visual budget."* On endpoints it adds *"Direction is the only thing an
 * endpoint encodes."*
 *
 * So `linkOps` styling by driving/critical, and attaching finish→start
 * regardless of type, is **what the spec requires** — and a legend keying types
 * would give type exactly the visual budget §6.2 withholds. Type lives in the
 * `predecessors` cell, which renders `3SS+2d` (`formatPredecessorCell`), and in
 * §3.7's panel, which reads it. **Five of §12.9's six, and the sixth is
 * deliberately absent.**
 *
 * ⚠⚠ Recorded because I got this WRONG first: on 2026-08-22 I read the missing
 * legend entry as an upstream defect ("an SS link is drawn as an FS") and filed
 * it as needing a ruling. **§6.2 had already ruled it, in a section I had not
 * read.** The rule this repo keeps relearning — read the spec before recording
 * an open question, not only before recording a refusal.
 */
function legend(ctx: PageContext, pageRows: ArrangedRow[], y: number): DrawOp[] {
  const { input, palette, m, page } = ctx;
  const { template, result } = input;
  const family = template.type.family;
  const ops: DrawOp[] = [];

  const roles = new Set<string>();
  let anyCritical = false;
  for (const row of pageRows) {
    const r = result.tasks.get(row.row.id);
    if (!r) continue;
    roles.add(r.role);
    if (r.critical) anyCritical = true;
  }

  const entries: { color: string; label: string }[] = [];
  if (roles.has("task")) entries.push({ color: palette.bar, label: "Task" });
  if (roles.has("summary")) entries.push({ color: palette.summary, label: "Summary" });
  if (roles.has("milestone")) entries.push({ color: palette.bar, label: "Milestone" });
  if (anyCritical) entries.push({ color: palette.critical, label: "Critical" });
  if (template.showBaseline && input.baseline) {
    entries.push({ color: palette.baseline, label: `Baseline: ${input.baseline.name}` });
  }
  for (const [value, color] of Object.entries(palette.byValue)) entries.push({ color, label: value });
  /**
   * §12.9's **calendar key** — one of the six things the clause names and one of
   * three that were missing.
   *
   * ⚠ Conditional on `showNonWorking`, because this legend's own rule is that it
   * lists "the bar styles that ACTUALLY appear on this page". A key for shading
   * the reader cannot see is the hand-maintained legend §12.9 forbids, arrived
   * at from the other direction.
   *
   * ⚠ The label follows the SOURCE of the shading, not a fixed word: with a
   * calendar the non-working days are that calendar's, and without one they are
   * Sat/Sun by fallback — which the reader has no other way to tell apart.
   */
  if (template.showNonWorking) {
    entries.push({
      color: palette.nonWorking,
      label: input.calendar ? `Non-working (${input.calendar.name})` : "Non-working (Sat/Sun)",
    });
  }

  const swatch = m.legend * 1.1;
  let x = page.contentX;
  const ly = y + m.legendHeight / 2;
  for (const e of entries) {
    const text = fitText(e.label, m.legend, page.contentX + page.contentWidth - x - swatch * 2, ctx.measure);
    if (!text) break;
    ops.push({ op: "rect", x, y: ly - swatch / 2, w: swatch, h: swatch, fill: e.color });
    ops.push({
      op: "text",
      x: x + swatch * 1.4,
      y: ly,
      text,
      size: m.legend,
      family,
      fill: palette.text,
      baseline: "middle",
    });
    x += swatch * 1.4 + estimateTextWidth(text, m.legend) + m.legend * 1.6;
  }

  // The settings that change what the dates mean, not just what they look like.
  const notes = [
    input.dataDate ? `Data date ${input.dataDate}` : "",
    /**
     * §12.9 names §4.7's out-of-sequence setting explicitly, and the note at the
     * top of this function says why: omitting it "is hiding the one switch that
     * changes every forecast date on the sheet".
     *
     * ⚠⚠ **The comment demanded it and the code did not do it** — found by
     * reading §12.9's six named legend contents against what this function
     * emits, 2026-08-22.
     *
     * ⚠ Only when it is NOT the default. `retainedLogic` is what the engine
     * assumes and what most readers expect, so printing it on every page would
     * be noise — and noise is how a legend stops being read, which is the same
     * argument §13.1 makes for the comment badge appearing only above zero.
     */
    input.sheet.schedule.outOfSequence === "progressOverride" ? "Out of sequence: progress override" : "",
    result.cycles.length ? `⚠ ${result.cycles.length} logic cycle(s) — dates unreliable` : "",
  ]
    .filter(Boolean)
    /**
     * ⚠ A MIDDOT, not spaces. With one note the old three-space join was
     * invisible; with two it printed "Data date 2026-01-12 Out of sequence:
     * progress override" as a single run-on phrase. **Only the raster showed
     * it** — every op was correct and the text assertion passed either way.
     * `·` is what the toolbar, the footer and the resource cells already use.
     */
    .join("  ·  ");
  if (notes) {
    ops.push({
      op: "text",
      x: page.contentX + page.contentWidth,
      y: ly,
      text: notes,
      size: m.legend,
      family,
      fill: result.cycles.length ? palette.critical : palette.dim,
      anchor: "end",
      baseline: "middle",
    });
  }
  return ops;
}

function footer(ctx: PageContext): DrawOp[] {
  const { input, page, palette, m } = ctx;
  const caption = pageCaption(page, input.result.projectStart);
  return [
    {
      op: "text",
      x: page.contentX,
      y: page.heightPx - page.bleedPx - page.marginPx / 2,
      text: caption,
      size: m.footnote,
      family: input.template.type.family,
      fill: palette.dim,
      baseline: "middle",
    },
  ];
}

/**
 * The first date of the plotted window — used by callers building filenames.
 *
 * ⚠⚠ This was `fromDayIndex(toDayIndex(result.projectStart))` — **a string
 * turned into an index and straight back into the same string**, on a value the
 * engine had already produced canonically through `fromDayIndex`. The round trip
 * validated nothing the engine had not already guaranteed.
 */
export function plotFirstDate(result: ScheduleResult): DateStr {
  return result.projectStart;
}
