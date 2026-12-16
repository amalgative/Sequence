/**
 * Shared row geometry — `spec.md` §6.2.
 *
 * The grid and the Gantt are **one view**, not two panels that happen to sit
 * beside each other. That means row 40 must be at the same y in both, which
 * means exactly one module may decide what a row is worth. A second constant
 * anywhere else is the bug: the two halves drift by a pixel per row and by row
 * four hundred the bar beside a task belongs to a different task.
 */

/**
 * Row height is now ADJUSTABLE (§6.2), so there is no constant to import: the
 * live value is `view.rowHeight`, and the grid and the Gantt both read that one
 * store field. The default and the bounds are model vocabulary — `ViewSchema`
 * needs them — and are re-exported here so a renderer still reads its geometry
 * from one place.
 *
 * ⚠ The old `ROW_HEIGHT` constant was RENAMED rather than quietly reassigned.
 * The two panels had ~30 references between them, and one missed site would have
 * left a panel pinned at 26px while the other resized — the drift this module
 * exists to prevent, and invisible until about row four hundred. Renaming turned
 * every missed site into a compile error.
 */
export {
  DEFAULT_ROW_HEIGHT,
  ROW_HEIGHT_MIN,
  ROW_HEIGHT_MAX,
  clampRowHeight,
} from "../model/view";

/**
 * ⚠ **The bar and row arithmetic moved DOWN to `model/rowGeometry.ts`** and is
 * re-exported here unchanged.
 *
 * §12's plotter needs the same answers — a rule that makes a bar 1.5× tall grows
 * the row on a page exactly as it does on screen — and `output/` may not import
 * from `render/` (`plan.md` A9, §5's model → engine → render rule). Same move
 * `barFill.ts` and `barShape.ts` already made. This file stays the renderer's
 * one place to read geometry from, so no call site here changed.
 */
import { headerBandHeight } from "../model/headerAngle";
/**
 * ⚠ `render/` importing from `output/`, which is the wrong way round for
 * everything else in this tree — `output/plot.ts` imports `arrange` from here.
 * It is deliberate and it is not a cycle: `output/draw.ts` imports from `model/`
 * and nothing else, so it is a leaf as far as `render/` is concerned. The
 * alternative was a second copy of `AVG_GLYPH_RATIO`, and a second constant
 * deciding geometry is the exact thing this module's header forbids.
 */
import { estimateTextWidth, type MeasureText } from "../output/draw";

export {
  BAR_INSET,
  DEFAULT_BAR_FRACTION,
  barGeometry,
  rowHeightFor,
  rowMetrics,
  lineAt,
  type BarGeometry,
  type RowMetrics,
} from "../model/rowGeometry";

/**
 * The header band. Tall enough for the Gantt's two tiers (§6.2), and the grid's
 * column headers are stretched to match rather than the other way round —
 * the timescale has a hard minimum, a column name does not.
 */
export const HEADER_HEIGHT = 40;

/**
 * Height of the grid's bottom "+" add-row strip (matching `ADD_COLUMN_WIDTH` = 28).
 * Shared with the Gantt scroller's `paddingBottom` so both panels keep the same
 * vertical scroll extent at the foot of tall schedules without growing canvas bounds.
 */
export const ADD_ROW_HEIGHT = 28;

/**
 * §12.7's *"stated maximum"* for the on-screen band.
 *
 * ⚠ A CONSTANT, where the plotter uses a third of the page. The band has to be
 * decided before either panel renders — it is what both of them are laid out
 * against — and the panel's own height is not known at that point. Four level
 * bands holds a vertical header of roughly a dozen characters, and past that the
 * headings start eating the rows they label.
 */
export const MAX_HEADER_HEIGHT = HEADER_HEIGHT * 4;

/** The grid header's type size and its inner padding, shared with the band sum below. */
export const HEADER_FONT = 11;
/**
 * The clearance a ROTATED header keeps from its column's rules — the plotter's
 * own `m.columnHeader * 0.4`, so screen and page turn a header at the same
 * distance from the line it must not be struck through by.
 */
export const HEADER_PAD = HEADER_FONT * 0.4;
/**
 * The LEVEL header cell's horizontal padding, in CSS.
 *
 * ⚠ A different number from `HEADER_PAD` and deliberately so: a level header is
 * laid out by the box model and has always sat 8px in. It is exported because
 * the text's bound has to be the same 8px — a `max-width` computed from any
 * other padding is a bound the cell's own `overflow: hidden` reaches first, and
 * the ellipsis it was supposed to produce never appears.
 */
export const HEADER_CELL_PAD_X = 8;

/**
 * How tall the header band must be for these columns — §12.7, on screen.
 *
 * ⚠⚠ **Computed HERE, once, and handed to both panels.** The grid and the Gantt
 * each draw their own header, and a band one of them sized for itself is the
 * defect this module exists to prevent: the two would start their first row at
 * different heights and every bar would sit beside the wrong task. It is the
 * same argument as `rowHeightFor`, one band up.
 *
 * ⚠⚠ **The measurer is INJECTED and defaults to the estimator**, the shape
 * `output/draw.ts` uses for the same reason. This function stays pure so a test
 * gets a deterministic band with no DOM; the app passes `measureScreenText`,
 * which reads the browser's own metrics.
 *
 * ⚠ The default is not good enough to ship with. `estimateTextWidth`'s ratio is
 * tuned for the plotter's stack and against bold 11px `system-ui` it is 21% too
 * NARROW for "Owner" and 17% too WIDE for "Total float" — so it oversizes some
 * bands and undersizes others, and there is no direction to err in safely. It is
 * the default because a pure function must have one, not because it is right.
 */
export function screenHeaderHeight(
  columns: { name: string; width?: number; headerAngle?: number }[],
  measure: MeasureText = estimateTextWidth,
): number {
  /**
   * ⚠ The column's OWN angle, with no template default behind it. §12.7 layers a
   * template ONTO the sheet's screen formatting, so the screen is the base and
   * the output template's `columnHeaderAngle` is not the screen's to read —
   * reading it here would make the working view change when you edited a report.
   */
  const angles = columns.map((c) => c.headerAngle ?? 0);
  const maxAngle = angles.reduce((a, b) => Math.max(a, b), 0);
  if (maxAngle <= 0) return HEADER_HEIGHT;
  return Math.round(
    headerBandHeight(
      maxAngle,
      columns.map((c) => measure(c.name, HEADER_FONT, true)),
      columns.map((c) => c.width ?? 120),
      // ⚠ `HEADER_HEIGHT`, not the font's line height: `headerBandHeight` never
      // returns less than this, which is what keeps a level sheet — and a sheet
      // at 3° — exactly as tall as it is today. The Gantt's two tiers have a hard
      // minimum and a column name does not.
      HEADER_HEIGHT,
      MAX_HEADER_HEIGHT,
    ),
  );
}
