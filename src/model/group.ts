/**
 * Group-by — `spec.md` §3.4, ROADMAP 2.5.
 *
 * "**Group by** any dropdown, contact, symbol or date column, with counts and
 * per-group summary rows. Grouping is a view property and coexists with the
 * hierarchy by **replacing it in the display**."
 *
 * That last clause is the whole design and it is not the gentle reading. A
 * grouped sheet is NOT a tree with headings inserted — the hierarchy is gone
 * from the display entirely, every row sits at depth 0 under its group, and the
 * indent guides go with it. Anything softer produces a row that is visually
 * inside both a phase and a group, which is a lie in one of the two.
 *
 * Pure: rows in, lines out. No React, no store, so the ordering, the counts and
 * the aggregates are testable without rendering anything.
 *
 * ⚠ **The hierarchy is not destroyed, only unshown.** Grouping is a view
 * property (§3.4), so `parentId` is untouched and clearing the group restores
 * the tree exactly — the same contract sort already has.
 */

import type { CellValue, Column, Row, Sheet } from ".";
import { formatCell } from "./coerce";
import { valuesFor } from "./dropdownValues";
import type { ValueReader } from "./formatting";
import type { ArrangedRow } from "./arrange";

/**
 * The key used for rows whose grouping cell is empty.
 *
 * ⚠ Written as an explicit escape, and NUL-prefixed on purpose: the key space is
 * shared with formatted cell values, and a dropdown really can contain the text
 * "ungrouped". A NUL cannot appear in one — nothing can type it and `coerce`
 * would not keep it — so the sentinel can never collide with real data.
 */
export const UNGROUPED = "\u0000ungrouped";

/**
 * What joins one level's key to the next in a multi-level group's composite key.
 *
 * ## ⛔⛔ NOT THE SAME CHARACTER AS `UNGROUPED`'S PREFIX, AND THAT IS THE WHOLE
 * REASON A PATH CAN BE READ BACK
 *
 * Collapse works on ANCESTORS: folding Trade must fold every Status inside it,
 * which means splitting a composite key back into its levels. `UNGROUPED` is
 * `\u0000ungrouped` — it CONTAINS a NUL — so a NUL separator would make
 * `"\u0000ungrouped\u0000Electrical"` split three ways instead of two, and the
 * empty bucket's children would answer to the wrong ancestor.
 *
 * ⚠ `\u0001` cannot appear in a real value for the same reason NUL cannot:
 * nothing can type it and `coerce` would not keep it. So a path splits
 * unambiguously and a value can never forge a boundary.
 */
export const GROUP_KEY_SEP = "\u0001";

/** A composite key's levels, outermost first. */
export function groupKeyPath(key: string): string[] {
  return key.split(GROUP_KEY_SEP);
}

/**
 * Every key that must be folded for `key` to be out of sight — `key` itself and
 * each of its ancestors.
 *
 * ⚠ **Ancestors INCLUDED, and that is the behaviour rather than an
 * optimisation.** A collapsed Trade whose Status subgroups kept drawing would
 * show group headers for rows that are not on screen; the header would be
 * pointing into nothing.
 */
export function groupKeyAndAncestors(key: string): string[] {
  const parts = groupKeyPath(key);
  return parts.map((_, i) => parts.slice(0, i + 1).join(GROUP_KEY_SEP));
}

/** Is `key` hidden because it, or something above it, is folded shut? */
export function hiddenByCollapse(key: string, collapsed: ReadonlySet<string>): boolean {
  return groupKeyAndAncestors(key).some((k) => collapsed.has(k));
}

/** Is `key` hidden because something ABOVE it is folded? (A folded group's own header stays.) */
export function hiddenByAncestorCollapse(key: string, collapsed: ReadonlySet<string>): boolean {
  const all = groupKeyAndAncestors(key);
  return all.slice(0, -1).some((k) => collapsed.has(k));
}

// §3.4's four groupable column types live in `model/column.ts` — the store needs
// them too, and `plan.md` §5's dependency rule points that way, not this way.
export { GROUPABLE_COLUMN_TYPES, isGroupable } from "./column";

/** One aggregate cell on a group header, keyed by column id. */
export type GroupSummary = Record<string, string>;

export interface GroupHeader {
  /**
   * The composite key — this level's value joined to every level above it by
   * [`GROUP_KEY_SEP`]. ⚠ Not the label: two different trades can both hold a
   * group called "In progress", and a bare label would fold both at once.
   */
  key: string;
  /** What the header shows. Empty cells read "(none)" rather than nothing. */
  label: string;
  /** Rows in this group. Context-only rows are excluded, exactly as §3.4 counts. */
  count: number;
  /** Per-column aggregates — `spec.md` §3.4's "per-group summary rows". */
  summary: GroupSummary;
  /** Level, outermost 0. ⚠ The grid indents by this; the hierarchy's depth is gone (§3.4). */
  depth: number;
  /** The column that made this level, so a header can say which question it answers. */
  columnId: string;
  /** Has rows of its own — true only at the innermost level. */
  leaf: boolean;
}

export interface GroupedRows {
  /**
   * Every header, in display order, intermediate levels included.
   *
   * ⚠⚠ **Rows hang off LEAF headers only**, which is what lets this stay two
   * parallel lists instead of a tree: walk `headers` in order, and after each
   * one take the rows whose `keyOf` equals its key. An intermediate header
   * matches no row because every row lives at the innermost level.
   */
  headers: GroupHeader[];
  /** The LEAF group key each arranged row belongs to, parallel to `rows`. */
  keyOf: string[];
  /** Rows in group order, hierarchy flattened. */
  rows: ArrangedRow[];
}

/**
 * Group keys in display order.
 *
 * ⚠ **Only occupied groups appear — and this deliberately differs from the
 * board.** `render/board/layout.ts` shows every declared option even when empty,
 * because an empty "Blocked" lane is information and a board that hides it looks
 * like nothing is blocked. A board is a fixed row of columns where absence is
 * visible spatially; a grid is a vertical list, where an empty group is a line
 * that holds nothing and pushes real work below the fold. The two disagree on
 * purpose.
 *
 * Within that, declared options keep their authored order — the option list is
 * usually a workflow (Not started → In progress → Done) and alphabetising it
 * destroys the only ordering anyone cares about. Undeclared values found in the
 * data are appended rather than dropped (invariant 8: nothing vanishes), and the
 * ungrouped bucket sorts last because it is an absence, not a value.
 */
export function groupKeysFor(column: Column, rows: Row[], read: ValueReader): string[] {
  // ⚠ `valuesFor` — a system dropdown groups in its own enum's order now.
  const declared = valuesFor(column);

  const occupied = new Set<string>();
  let anyEmpty = false;
  for (const row of rows) {
    const key = groupKeyOf(row, column, read);
    if (key === UNGROUPED) anyEmpty = true;
    else occupied.add(key);
  }

  const keys = declared.filter((d) => occupied.has(d));
  const seen = new Set(keys);
  for (const row of rows) {
    const key = groupKeyOf(row, column, read);
    if (key !== UNGROUPED && !seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  if (anyEmpty) keys.push(UNGROUPED);
  return keys;
}

/** The group a row falls in — its formatted cell value, or `UNGROUPED`. */
export function groupKeyOf(row: Row, column: Column, read: ValueReader): string {
  const text = formatCell(asCell(read(row.id, column.id)), column);
  return text === "" ? UNGROUPED : text;
}

/**
 * ⚠ The reader is typed `unknown` on purpose — it resolves derived values that
 * never live in a cell (§3.5's note on `ValueReader`). Everything it can
 * actually return is a `CellValue`; anything else is a bug upstream and reads
 * as empty here rather than crashing the grid.
 */
function asCell(v: unknown): CellValue {
  if (v === null || v === undefined) return null;
  const t = typeof v;
  return t === "string" || t === "number" || t === "boolean" || Array.isArray(v)
    ? (v as CellValue)
    : null;
}

export function groupLabel(key: string): string {
  return key === UNGROUPED ? "(none)" : key;
}

// ---------------------------------------------------------------------------
// Aggregates
// ---------------------------------------------------------------------------

/**
 * The weight for §4.8's duration-weighted percent.
 *
 * ⚠ A duration cell is a canonical STRING — `"5d"`, `"7ed"` (`coerce.ts`). A
 * plain `Number("5d")` is `NaN`, every weight is dropped, and the weighted mean
 * silently degrades to an unweighted one that still looks like a reasonable
 * number. Parse the leading value instead.
 */
function durationWeight(raw: unknown): number {
  if (typeof raw === "number") return raw;
  if (typeof raw !== "string") return NaN;
  return parseFloat(raw);
}

/**
 * What a group header shows per column — §3.4's "per-group summary rows".
 *
 * ⚠ **A column with no unambiguous aggregate is left BLANK, not guessed at.**
 * The temptation is to put something in every cell so the header looks like a
 * row; the cost is a number that quietly disagrees with the summary row the same
 * user saw a moment ago in the ungrouped view.
 *
 * Specifically **duration is blank on purpose**. §4.8 rolls a summary's duration
 * up as a *span* — earliest start to latest finish across a working calendar —
 * not as a sum of its children. Summing durations here would put a bigger number
 * on the group header than the identical set of rows shows when grouped by
 * nothing, and the display layer has no business walking a calendar. Doing it
 * properly means teaching the engine about groups, which is a bigger change than
 * this feature is.
 *
 * Percent follows §4.8 exactly — duration-weighted where durations exist,
 * because a plain mean would disagree with the very rollup it sits next to.
 */
function aggregate(
  column: Column,
  rows: Row[],
  read: ValueReader,
  durationColumnId: string | null,
): string {
  const nums = (columnId: string): number[] =>
    rows
      .map((r) => Number(read(r.id, columnId)))
      .filter((n) => Number.isFinite(n));

  switch (column.type) {
    case "number":
    case "currency": {
      const vs = nums(column.id);
      if (vs.length === 0) return "";
      return formatCell(vs.reduce((a, b) => a + b, 0), column);
    }
    case "percent": {
      const pairs = rows
        .map((r) => ({
          v: Number(read(r.id, column.id)),
          w: durationColumnId ? durationWeight(read(r.id, durationColumnId)) : 1,
        }))
        .filter((p) => Number.isFinite(p.v));
      if (pairs.length === 0) return "";
      const totalW = pairs.reduce((a, p) => a + (Number.isFinite(p.w) ? p.w : 0), 0);
      // No durations to weight by — an unweighted mean is the honest fallback,
      // and it is what §4.8 reduces to when every row weighs the same.
      const mean =
        totalW > 0
          ? pairs.reduce((a, p) => a + p.v * (Number.isFinite(p.w) ? p.w : 0), 0) / totalW
          : pairs.reduce((a, p) => a + p.v, 0) / pairs.length;
      return formatCell(mean, column);
    }
    case "date": {
      // Earliest for a start, latest for a finish. Every other date column is
      // blank: "the group's Approval date" has no single defensible meaning, and
      // picking min because it is easy is how a header starts lying.
      const which =
        column.system === "start" || column.system === "actualStart" || column.system === "baselineStart"
          ? "min"
          : column.system === "finish" ||
              column.system === "actualFinish" ||
              column.system === "baselineFinish"
            ? "max"
            : null;
      if (!which) return "";
      const vs = rows
        .map((r) => read(r.id, column.id))
        .filter((v): v is string => typeof v === "string" && v !== "")
        .sort();
      if (vs.length === 0) return "";
      return formatCell(which === "min" ? vs[0] : vs[vs.length - 1], column);
    }
    default:
      return "";
  }
}

export interface GroupOptions {
  sheet: Sheet;
  /** The arranged rows to group — already filtered and sorted. */
  rows: ArrangedRow[];
  /**
   * The grouping levels, outermost first — §3.4's "group by one or more
   * columns". ⚠ An empty list is not grouping at all and the caller decides
   * that; this function is never asked to represent "no grouping".
   */
  groupBy: Column[];
  read: ValueReader;
  /**
   * The groups in the order their first row ARRIVES, rather than `groupKeysFor`'s declared-options-
   * first order with "(none)" last.
   *
   * ⚠ For §5.5's look-ahead only (`render/rowModel.ts`): its rows arrive already grouped, in the
   * engine's group order — the order the panel lists them in — and re-sorting them here would put
   * the main view's headings in a different order from the panel's beside it.
   */
  arrivalOrder?: boolean;
}

/**
 * Group arranged rows, replacing the hierarchy in the display (§3.4).
 *
 * The incoming order is preserved *within* each group, so a sort applied before
 * grouping still means something — sorting by finish and grouping by trade gives
 * each trade in finish order, which is the combination people actually reach for.
 *
 * ## ⚠⚠ LEVELS NEST, THE HIERARCHY STILL DOES NOT
 *
 * Grouping by Trade then Status draws a Status header inside each Trade, and the
 * sheet's own parent/child tree is still **gone** from the display — every row
 * sits at depth 0 under its innermost group. Nesting groups and re-showing the
 * hierarchy are different things, and §3.4 asks for the first while ruling out
 * the second in the same clause.
 *
 * ⚠ **A level whose value is the same for every row still draws.** The
 * temptation is to skip a group of one, or a level that divides nothing; the
 * cost is a screen that silently disagrees with the levels the author chose,
 * and no way to tell a dropped level from a level that found nothing.
 */
export function groupRows({ sheet, rows, groupBy, read, arrivalOrder = false }: GroupOptions): GroupedRows {
  const durationColumnId = sheet.columns.find((c) => c.system === "duration")?.id ?? null;

  const headers: GroupHeader[] = [];
  const outRows: ArrangedRow[] = [];
  const keyOf: string[] = [];

  const summaryFor = (bucket: ArrangedRow[]): GroupSummary => {
    const summary: GroupSummary = {};
    for (const column of sheet.columns) {
      const value = aggregate(
        column,
        bucket.map((a) => a.row),
        read,
        durationColumnId,
      );
      if (value !== "") summary[column.id] = value;
    }
    return summary;
  };

  /**
   * ⚠ Recursion over LEVELS, not over rows — the depth is bounded by how many
   * columns the author picked, so there is no runaway here even on a 4,000-row
   * programme.
   */
  const walk = (bucket: ArrangedRow[], level: number, prefix: string): void => {
    const column = groupBy[level];
    const leaf = level === groupBy.length - 1;

    const buckets = new Map<string, ArrangedRow[]>();
    for (const a of bucket) {
      const key = groupKeyOf(a.row, column, read);
      const existing = buckets.get(key);
      if (existing) existing.push(a);
      else buckets.set(key, [a]);
    }

    const keys = arrivalOrder
      ? [...buckets.keys()]
      : groupKeysFor(
          column,
          bucket.map((a) => a.row),
          read,
        );

    for (const key of keys) {
      const inner = buckets.get(key) ?? [];
      const composite = prefix === "" ? key : prefix + GROUP_KEY_SEP + key;
      headers.push({
        key: composite,
        label: groupLabel(key),
        // §3.4's honest count: a row kept only to give a match its context is not
        // a match, and it is not counted here either — the same rule `matchCount`
        // already applies to the sheet as a whole.
        // ⚠ An OUTER level counts everything beneath it, across its subgroups —
        // a Trade of eight is eight whether or not it is split four ways below.
        count: inner.filter((a) => !a.contextOnly).length,
        summary: summaryFor(inner),
        depth: level,
        columnId: column.id,
        leaf,
      });
      if (leaf) {
        for (const a of inner) {
          // The hierarchy is REPLACED, not nested inside the group: depth 0, and
          // no twisty. A row that kept its indent here would read as a child of
          // whatever happened to sort above it.
          outRows.push({ ...a, depth: 0, hasChildren: false });
          keyOf.push(composite);
        }
      } else {
        walk(inner, level + 1, composite);
      }
    }
  };

  walk(rows, 0, "");

  return { headers, keyOf, rows: outRows };
}
