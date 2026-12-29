import { toDayIndex, type DateStr, type DayIndex } from "../model/dates";
import type { ScheduleResult, TaskResult } from "../engine/schedule/types";
import { compileCalendars, type WorkingCalendar } from "../engine/calendar/calendar";
import type { Baseline, Column, Sheet } from "../model";
import { BASELINE_COLUMNS } from "../model/baseline";
import { derivedCellText } from "../model/derived";
import { formatCell } from "../model/coerce";
import { formatPredecessorCell, readLinks } from "../model/predecessorCell";
import { makeValueReader, resolveFormat, type RowFormat, type ValueReader } from "../model/formatting";
import { arrange, type ArrangedRow } from "../model/arrange";
import type { BarFill } from "../model/barFill";
import { applyVariant, customSizeId, pagePx, pageSize, variantFill, type OutputTemplate, type Palette } from "./template";
import type { PageLayout } from "./layout";
import type { AnchorContext } from "./annotation";
import type { SheetBackedReader } from "../model/sheetBacked";
import type { Resource } from "../model/resource";
import { collapsedForLevel } from "../model/row";
import type { MeasureText, DrawOp, PlottedPage, Rect } from "./draw";
import type { Underlay } from "../model/underlay";

export const PT_PER_INCH = 72;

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
  /** Optional Revised BAC summary from Change Control sheets, printed in the title block. */
  revisedBudgetNote?: string;
  /** Drives non-working shading. Absent falls back to Sat/Sun. */
  calendar?: WorkingCalendar | null;
  /** Each row's calendar for §4.7's progress line (0.6.5 resource calendars). */
  calendarFor?: (rowId: string) => WorkingCalendar | undefined;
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
  /** Optional http(s) URL stamped as a vector QR review badge in the title block when `template.showQrReviewLink` is true. */
  qrReviewUrl?: string | null;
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
  /** Active saved view id, if any; filters view-scoped conditional formatting rules on output. */
  activeViewId?: string | null;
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

export interface Metrics {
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

export function metricsFor(t: OutputTemplate): Metrics {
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
export function fittedTemplate(t: OutputTemplate, m: Metrics, rowHeights: number[]): OutputTemplate {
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

export const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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

export function columnsFor(template: OutputTemplate, sheet: Sheet): Column[] {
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
export function cellTextFor(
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
export function labelText(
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
export function makeRuleResolver(input: PlotInput): RuleResolver {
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
      input.activeViewId,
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

export function barFill(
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

/** One row's band on the page: where it starts and how tall it is. */
export interface RowBox {
  y: number;
  h: number;
}

export interface PageContext {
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
export function dayOrNull(date: string | undefined | null): DayIndex | null {
  if (!date) return null;
  try {
    return toDayIndex(date);
  } catch {
    return null;
  }
}

export function isWeekend(day: DayIndex): boolean {
  const dow = (((day + 4) % 7) + 7) % 7;
  return dow === 0 || dow === 6;
}

/**
 * A compiled calendar throws outside its window, and the window is sized from
 * the project's dates — a plot that runs a few days past the last task would
 * otherwise take the whole page down over shading.
 */
export function safeIsWorking(cal: WorkingCalendar, day: DayIndex): boolean {
  try {
    return cal.isWorking(day);
  } catch {
    return !isWeekend(day);
  }
}

/** Compile the active project calendar over the plotted window when configured on the sheet. */
export function projectCalendarForPlot(sheet: Sheet, result: ScheduleResult): WorkingCalendar | undefined {
  const def = sheet.schedule.projectCalendar;
  if (!def) return undefined;
  try {
    return compileCalendars([def], result.projectStartDay - 30, result.projectFinishDay + 30).get(def.id);
  } catch {
    return undefined;
  }
}

export function rectOf(r: Rect): { x: number; y: number; w: number; h: number } {
  return { x: r.x, y: r.y, w: r.w, h: r.h };
}

/** A text op's drawn box — its measured width placed by its anchor, its height its size. */
export interface TextExtent {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

/**
 * Where the text in `ops` actually lies. ⚠ Measured with the PLOT's measurer (`ctx.measure`), the
 * one that fitted it — a box from a different measure would clear a label that is not there.
 */
export function textExtents(ctx: PageContext, ops: readonly DrawOp[]): TextExtent[] {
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
