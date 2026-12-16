/**
 * The one row model — what the grid and the Gantt both draw.
 *
 * ⚠ **This module exists because they disagreed.** `ScheduleView`'s own header
 * says the two panels were separate before, "their rows did not line up [...] so
 * on a four-hundred-row programme the bar beside a task belonged to a different
 * task", and that geometry now comes from one module. Only half of that was
 * true: the row *height* came from one module, but each panel called `arrange()`
 * itself with a DIFFERENT set of options —
 *
 * | caller        | filter | collapsed |
 * |---------------|--------|-----------|
 * | `Grid`        | yes    | yes (its own `useState`)  |
 * | `ScheduleView`| yes    | no        |
 * | `Gantt`       | **no** | **no**    |
 *
 * — so applying a condition filter or collapsing a phase reproduced exactly the
 * bug that comment describes as fixed. Three call sites with three option sets
 * is not a shared row model; it is a shared row *height*.
 *
 * Group-by (§3.4) is what forced the issue: it is a fourth thing that changes
 * the row list, and it changes it harder than the others — the display gains
 * lines that have no `Row` behind them at all. A fourth divergent call site
 * would have guaranteed the panels disagree again.
 *
 * **The model is built once, in `ScheduleView`, and passed down.** Grid and
 * Gantt take it as a prop and neither calls `arrange()`. That is the property
 * worth protecting, and `rowModel.test.ts` asserts it against the source.
 */

import type { Column, RowId, Sheet } from "../model";
import { rowPropertyResolver, type ValueReader } from "../model/formatting";
import type { ViewState } from "../store/sheetStore";
import { arrange, matchCount, type ArrangedRow } from "../model/arrange";
import { groupRows, hiddenByAncestorCollapse, hiddenByCollapse, type GroupHeader } from "../model/group";
import { isGroupable } from "../model/column";
import { rowHeightFor, rowMetrics, type RowMetrics } from "./layout";

/**
 * One line of the display.
 *
 * ⚠ A group header is a line with **no row behind it**. That is the whole reason
 * line indices and row indices had to come apart: everything in the grid that
 * does arithmetic — range selection, the fill handle, copy — is indexed over
 * DATA rows, and a header is not one.
 */
export type DisplayLine =
  | { kind: "group"; header: GroupHeader }
  | { kind: "row"; rowIndex: number; arranged: ArrangedRow };

export interface DisplayModel {
  /** What is drawn, in order. Includes group headers. Indexes the virtualizer. */
  lines: DisplayLine[];
  /**
   * The data rows, in display order — what selection, fill, copy and paste
   * operate on. **Never contains a group header.**
   */
  rows: ArrangedRow[];
  /**
   * `lines` index for a given `rows` index. Geometry only: the grid needs it to
   * place the selection rectangle and the fill preview, and the Gantt needs it
   * to put a bar at the same height as its row.
   *
   * ⚠ Ungrouped this is the identity, so every existing index calculation keeps
   * working untouched — which is precisely why grouping did not have to rewrite
   * the fill handle.
   */
  lineOfRow: number[];
  /**
   * The inverse: `rows` index for a given `lines` index — what a **pointer**
   * resolves to, since a pointer lands on a pixel and pixels map to lines.
   *
   * ⚠ **The direction that is easy to forget, and it bites silently.** Three
   * places turn `Math.floor(y / ROW_HEIGHT)` into a row: the grid's fill drag,
   * the Gantt's bar hit-test and the Gantt's link drag. Ungrouped, line index
   * and row index are equal, so using one for the other is correct by accident
   * and stays correct until the first group header appears — at which point a
   * fill writes the wrong extent and a link drag attaches a dependency to the
   * wrong task. Both were live bugs found by driving the grouped grid.
   *
   * A **group header resolves to the last data row above it**, so dragging over
   * a header does not reach into the next group before the pointer does.
   */
  rowOfLine: number[];
  /**
   * Per-LINE heights and their cumulative offsets — §6.2's adjustable row height
   * plus §3.5's bar height, which may exceed 1 and grow its own row.
   *
   * ⚠ Rows stopped being uniform the moment a bar could outgrow one, so
   * `i * rowHeight` is not a position and `y / rowHeight` is not a line. Both
   * panels and both hit-tests go through this, for the same reason they share
   * the row model at all.
   */
  metrics: RowMetrics;
  /** §3.4's honest count, excluding rows kept only as context. */
  matched: number;
  /** §3.4's grouping levels in effect, outermost first. Empty when not grouped. */
  groupBy: Column[];
}

/**
 * §3.5's bar height for each row, as `RowModelInput.barFractionOf` wants it — what the schedule
 * view hands the model.
 *
 * ⚠ Only the rules that SET a bar height are ever evaluated (`rowPropertyResolver`): the model
 * asks every row, and on a 10,000-row programme whose rules colour text and set no height, resolving
 * every rule per row was ~15 ms each time the view changed, for an answer that was always
 * `undefined`. Build it from the sheet and reader it reads — it compiles the rule list as passed.
 */
export function barFractionReader(
  sheet: Sheet,
  read: ValueReader,
  activeViewId?: string | null,
): (rowId: string) => number | undefined {
  return rowPropertyResolver(sheet.formatRules, sheet.barOverrides, read, "barHeight", activeViewId);
}

export interface RowModelInput {
  sheet: Sheet;
  view: ViewState;
  /**
   * Resolves derived values (§3.5's `ValueReader`). Grouping needs it because
   * §3.4 allows grouping by a date column and the schedule's dates are derived —
   * they never live in a cell (A5).
   */
  read: ValueReader;
  /**
   * A row's §3.5 bar-height FRACTION, when a rule or override sets one.
   * Injected rather than resolved here, so this module keeps depending only on
   * the sheet and the view — the caller already has a value reader.
   */
  barFractionOf?: (rowId: string) => number | undefined;
  /**
   * "Show only critical" — which rows it keeps (`engine/schedule/critical.ts`). Injected for
   * `barFractionOf`'s reason: this module depends on the sheet and the view, not on a schedule.
   * ⚠ Only consulted while `view.criticalOnly` is on.
   */
  isCritical?: (rowId: string) => boolean;
  /** Optional quick-filter predicate keeping Grid and Gantt aligned. */
  quickMatch?: (rowId: string) => boolean;
  /**
   * §5.5's look-ahead, when the main view is showing it (`ViewState.lookAhead`) — the rows to draw,
   * in the look-ahead's own order, and which of them are pulled-in predecessors.
   *
   * ⚠⚠ **Drawn INSTEAD of arranging the sheet, not as a filter on top of it.** The look-ahead's
   * selection rule is the engine's (`engine/lookahead.ts`), and the view's own filter, search,
   * sort and collapse are left exactly where they were and simply not consulted while this is set
   * — so leaving the mode restores them by doing nothing. ⚠ Computed by the CALLER, because the
   * selection needs the schedule result and a clock (today, next Monday) that this pure module
   * must not reach for. One list for the grid and the Gantt, so they still cannot disagree.
   */
  lookAhead?: LookAheadRows | null;
}

/** The look-ahead's rows, as the row model draws them. */
export interface LookAheadRows {
  /** In display order — the look-ahead's (start, then name). */
  rowIds: readonly string[];
  predecessors: ReadonlySet<string>;
  /**
   * The look-ahead's grouping column, or null.
   *
   * ⚠ ANY column, not only §3.4's groupable four: §5.5 groups the look-ahead by "area, contractor,
   * trade or any column", and an Area is usually plain text. The panel drew headings for a text
   * column while the main view ordered its rows by it and drew none (2026-10-03). The
   * view's OWN grouping (`ViewState.groupBy`) still keeps §3.4's rule.
   */
  groupBy: string | null;
}

/**
 * The look-ahead's rows as arranged rows: flat, in its order, each marked for why it is there.
 *
 * ⚠ FLAT on purpose: the panel's list is flat, and a summary drawn for context would put a bar
 * across months of work outside the window on a view fitted to three weeks. A row id the sheet no
 * longer holds is dropped rather than drawn blank.
 */
export function lookAheadArranged(sheet: Sheet, lens: LookAheadRows): ArrangedRow[] {
  const byId = new Map(sheet.rows.map((r) => [r.id as string, r]));
  const out: ArrangedRow[] = [];
  for (const id of lens.rowIds) {
    const row = byId.get(id);
    if (!row) continue;
    out.push({ row, depth: 0, contextOnly: false, hasChildren: false, lookAhead: lens.predecessors.has(id) ? "predecessor" : "window" });
  }
  return out;
}

const EMPTY_COLLAPSED: ReadonlySet<RowId> = new Set<RowId>();

export function buildRowModel({ sheet, view, read, barFractionOf, isCritical, quickMatch, lookAhead }: RowModelInput): DisplayModel {
  /*
   * ⚠ A level naming a column that has since been DELETED is dropped, and the
   * levels around it still stand. The alternative — abandoning the grouping
   * whole — makes deleting one column silently undo a three-level view.
   * ⚠ `isGroupable` is checked here as well as in the store because a view can
   * arrive from a FILE, and a file can name a column whose type changed.
   */
  // ⚠ The look-ahead brings its OWN grouping (§5.5's "area, contractor, trade"), and the view's
  // levels wait underneath with everything else — see `RowModelInput.lookAhead`.
  const levels = lookAhead ? (lookAhead.groupBy ? [lookAhead.groupBy] : []) : view.groupBy;
  const groupBy = levels
    .map((id) => sheet.columns.find((c) => c.id === id))
    // ⚠ §3.4's type rule is the VIEW's; the look-ahead groups by any column (`LookAheadRows.groupBy`).
    .filter((c): c is Column => c !== undefined && (lookAhead ? true : isGroupable(c)));
  const grouping = groupBy.length > 0;

  const arranged = lookAhead ? lookAheadArranged(sheet, lookAhead) : arrange(sheet, {
    // ⛔ The reader, so sort, filter and search see the schedule's DERIVED dates and floats —
    //    see `ArrangeOptions.read`. Omitting it sorted "by Finish" in sheet order.
    read,
    filter: view.filter,
    search: view.search,
    sort: view.sort,
    flatten: view.flatten,
    criticalOnly: view.criticalOnly,
    isCritical,
    quickMatch,
    // ⚠ Collapse is meaningless while grouped — the hierarchy it folds is not on
    // screen (§3.4). Honouring it anyway would hide rows from a group whose own
    // header still counted them, which reads as a miscount rather than a
    // collapse.
    collapsed: grouping ? (EMPTY_COLLAPSED as Set<RowId>) : view.collapsed,
  });

  if (!grouping) {
    const lines = arranged.map<DisplayLine>((a, rowIndex) => ({ kind: "row", rowIndex, arranged: a }));
    return {
      lines,
      rows: arranged,
      lineOfRow: arranged.map((_, i) => i),
      rowOfLine: arranged.map((_, i) => i),
      metrics: metricsFor(lines, view.rowHeight, barFractionOf),
      matched: matchCount(arranged),
      groupBy: [],
    };
  }

  // ⚠ The look-ahead's rows arrive in ITS group order — keep it, so the headings match the panel's.
  const grouped = groupRows({ sheet, rows: arranged, groupBy, read, arrivalOrder: Boolean(lookAhead) });

  /**
   * §3.4's collapsible groups.
   *
   * ⚠⚠ **The rows are dropped HERE, before the lines are built, so `rows` and
   * `lines` cannot disagree.** `ViewState.collapsed`'s own comment records what
   * happens when they do: hierarchy collapse used to live in `Grid`'s local
   * state, the Gantt could not see it, and every bar below a folded phase
   * belonged to a different task. The Gantt reads `rows`; the grid draws `lines`;
   * filtering only one of them rebuilds that defect with a different cause.
   *
   * ⚠ **The HEADER stays, and keeps its full count.** A collapsed group of eight
   * still says eight — the count is what the group contains, not what is drawn,
   * and §3.4 already requires an honest count ("2 of 8 rows · 1 shown for
   * context").
   */
  /*
   * ⚠⚠ ANCESTORS, not the leaf key alone. With levels nested, folding Trade must
   * take the Status groups inside it and every row under those — a check against
   * the leaf key only would fold the Status headers' rows while the Status
   * headers themselves kept drawing under a Trade that is shut.
   */
  const visible = grouped.rows
    .map((row, i) => ({ row, key: grouped.keyOf[i] }))
    .filter((x) => !hiddenByCollapse(x.key, view.collapsedGroups));
  const visibleRows = visible.map((x) => x.row);
  const visibleKeyOf = visible.map((x) => x.key);

  const lines: DisplayLine[] = [];
  const lineOfRow: number[] = [];
  const rowOfLine: number[] = [];
  let rowIndex = 0;
  for (const header of grouped.headers) {
    // ⚠ A header inside a FOLDED ancestor is not drawn at all. Its own fold state
    // is irrelevant — what is shut above it decides, and an inner header on
    // screen under a closed outer group would point at rows nobody can see.
    if (hiddenByAncestorCollapse(header.key, view.collapsedGroups)) continue;
    // A header resolves to the last row above it — clamped to 0 for the first
    // one, which has nothing above it at all.
    rowOfLine.push(Math.max(0, rowIndex - 1));
    lines.push({ kind: "group", header });
    while (rowIndex < visibleRows.length && visibleKeyOf[rowIndex] === header.key) {
      lineOfRow.push(lines.length);
      rowOfLine.push(rowIndex);
      lines.push({ kind: "row", rowIndex, arranged: visibleRows[rowIndex] });
      rowIndex += 1;
    }
  }

  return {
    lines,
    rows: visibleRows,
    lineOfRow,
    rowOfLine,
    metrics: metricsFor(lines, view.rowHeight, barFractionOf),
    // ⚠ Counted over what is DRAWN. §3.4's count is about the filter, and a
    // collapsed group is not filtered out — but a status bar saying "8 rows" over
    // a screen showing none is the miscount that reads as a bug.
    matched: matchCount(visibleRows),
    groupBy,
  };
}

/**
 * Every line's height. A group header is always the base height — it carries no
 * bar, so nothing can make it grow.
 */
function metricsFor(
  lines: DisplayLine[],
  baseHeight: number,
  barFractionOf?: (rowId: string) => number | undefined,
): RowMetrics {
  return rowMetrics(
    lines.map((line) =>
      line.kind === "row"
        ? rowHeightFor(baseHeight, barFractionOf?.(line.arranged.row.id))
        : baseHeight,
    ),
  );
}
