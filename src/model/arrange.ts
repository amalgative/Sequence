/**
 * What the grid actually shows — `spec.md` §3.4, ROADMAP 2.5.
 *
 * Pure: sheet + view settings in, ordered rows out. No React, no store, so the
 * three rules that are easy to get wrong can be tested directly:
 *
 * 1. **Filtering shows matching rows WITH their ancestors**, greyed, so context
 *    is never lost. A parent that does not match is still drawn — otherwise a
 *    filtered subtask floats free of the phase it belongs to and the WBS code
 *    beside it becomes a lie.
 * 2. **Sorting applies within each parent and never flattens the hierarchy.**
 *    Sorting a WBS into a flat list destroys the only structure the schedule has.
 * 3. **Sorting is a view property, not a reorder.** The sheet's own row order is
 *    untouched and clearing the sort restores it exactly — which is why §3.4 has
 *    a separate, explicit "apply this order to the sheet" command for when
 *    someone really means it.
 */

import { childrenIndex, type Row, type RowId, type Sheet } from ".";
import { formatCell } from "./coerce";
import type { Filter, View } from ".";
import { isFiltering } from "./view";
import { compareCondition, type ValueReader } from "./formatting";

export interface ArrangedRow {
  row: Row;
  depth: number;
  /** Drawn only to give a match its context (rule 1). Greyed, never counted. */
  contextOnly: boolean;
  hasChildren: boolean;
  /**
   * §5.5 — set only while the main view shows the look-ahead (`render/rowModel.ts`): `"window"` for
   * a row active or starting in it, `"predecessor"` for an unstarted predecessor pulled in from
   * outside because it holds one of them up. Drawn distinguishably, as the panel draws it.
   */
  lookAhead?: "window" | "predecessor";
}

export interface ArrangeOptions {
  /**
   * ⛔⛔ How a condition or a sort READS a value — the schedule's dates, floats and criticality
   * included. Without it this module read `row.cells` alone, and derived values never live in a
   * cell (A5): found 2026-09-23 while building §12.1's reports, sorting the demo schedule by
   * Finish, descending, returned it in sheet order, and "Finish before <date>" matched nothing.
   * The grid had the reader all along (`buildRowModel` takes one) and never passed it here.
   * ⚠ Optional so a caller with no schedule result keeps the cell-only behaviour it had.
   */
  read?: ValueReader;
  filter?: Filter;
  /** Free-text search across every visible cell. Cheap, and what people reach for. */
  search?: string;
  sort?: View["sort"];
  collapsed?: Set<string>;
  /** §3.4's toggle — drop the ancestor context and show a flat list of matches. */
  flatten?: boolean;
  /**
   * "Show only critical" (§4.3 + §3.4) — a row matches only when `isCritical` says so, AND'd with
   * the search and the conditions like every other hider. Its summaries come back as greyed
   * context by rule 1, never counted.
   */
  criticalOnly?: boolean;
  /** Which rows the filter keeps — the schedule's answer. */
  isCritical?: (rowId: string) => boolean;
  /** Optional interactive quick-filter predicate, AND'd with `filter`/`search`. */
  quickMatch?: (rowId: string) => boolean;
}

function cellString(sheet: Sheet, row: Row, columnId: string, read?: ValueReader): string {
  const col = sheet.columns.find((c) => c.id === columnId);
  return col ? formatCell(valueOf(row, columnId, read) as never, col) : "";
}

/** A row's value in a column — through the reader when there is one, so derived values count. */
function valueOf(row: Row, columnId: string, read?: ValueReader): unknown {
  const v = read ? read(row.id, columnId) : row.cells[columnId];
  return v ?? null;
}

/** An ISO calendar date (what the schedule's derived dates are) — compared as text, in order. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

/**
 * `greaterThan` / `lessThan` between two values: numerically, or — for dates, which `Number()`
 * turns into NaN and so into "never" — in ISO order.
 */
function ordered(a: unknown, b: unknown): number {
  /*
   * ⚠⚠ A BLANK is not 0, so it is neither greater nor less than anything. `Number(null)`
   * is 0, and `valueOf` turns every absent value into `null` — so "Total float less than 5"
   * matched every FINISHED row, whose float is blank (`null`; owner's ruling 2026-10-02:
   * blank, as the established schedulers show it). NaN fails every comparison; `isEmpty` is the way to ask for blanks.
   * This is also what `formatting.ts`'s `compare` already did with an absent value, and the
   * filter and the conditional format are meant to be one condition language.
   */
  if (a === null || a === undefined) return NaN;
  if (typeof a === "string" && typeof b === "string" && ISO_DATE.test(a) && ISO_DATE.test(b)) return a < b ? -1 : a > b ? 1 : 0;
  return Number(a) - Number(b);
}

function matchesCondition(sheet: Sheet, row: Row, c: Filter["conditions"][number], read?: ValueReader): boolean {
  const raw = valueOf(row, c.columnId, read);
  const text = cellString(sheet, row, c.columnId, read).toLowerCase();
  const want = String(c.value ?? "").toLowerCase();
  switch (c.op) {
    case "isEmpty":
      return raw === null || raw === undefined || raw === "";
    case "isNotEmpty":
      return !(raw === null || raw === undefined || raw === "");
    case "equals":
      return text === want;
    case "notEquals":
      return text !== want;
    case "contains":
      return text.includes(want);
    case "notContains":
      return !text.includes(want);
    case "greaterThan":
      return ordered(raw, c.value) > 0;
    case "lessThan":
      return ordered(raw, c.value) < 0;
    case "between": {
      const [lo, hi] = Array.isArray(c.value) ? (c.value as unknown[]) : [NaN, NaN];
      return ordered(raw, lo) >= 0 && ordered(raw, hi) <= 0;
    }
    case "greaterOrEqual":
    case "lessOrEqual":
    case "isBefore":
    case "isAfter":
    case "isToday":
    case "isInPast":
    case "isInFuture":
    case "isInNextDays":
    case "isInLastDays":
    case "isThisWeek":
      return compareCondition(raw, c.op, c.value, read?.typeOf?.(c.columnId), read?.todayIso);
    default:
      return true;
  }
}

export function matchesFilter(sheet: Sheet, row: Row, opts: ArrangeOptions): boolean {
  const { filter, search } = opts;
  if (opts.criticalOnly && !opts.isCritical?.(row.id)) return false;
  if (opts.quickMatch && !opts.quickMatch(row.id)) return false;
  if (search && search.trim()) {
    const needle = search.trim().toLowerCase();
    const hit = sheet.columns.some((c) =>
      cellString(sheet, row, c.id, opts.read).toLowerCase().includes(needle),
    );
    if (!hit) return false;
  }
  if (!filter || filter.conditions.length === 0) return true;
  const results = filter.conditions.map((c) => matchesCondition(sheet, row, c, opts.read));
  return filter.combinator === "or" ? results.some(Boolean) : results.every(Boolean);
}

function compare(a: Row, b: Row, sort: NonNullable<View["sort"]>, read?: ValueReader): number {
  for (const { columnId, dir } of sort) {
    const av = valueOf(a, columnId, read);
    const bv = valueOf(b, columnId, read);
    // Empties sort last regardless of direction — a blank is not "smallest",
    // it is absent, and burying real values under blanks is never what is wanted.
    const aEmpty = av === null || av === undefined || av === "";
    const bEmpty = bv === null || bv === undefined || bv === "";
    if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
    if (aEmpty && bEmpty) continue;
    let n: number;
    if (typeof av === "number" && typeof bv === "number") n = av - bv;
    else n = String(av).localeCompare(String(bv), undefined, { numeric: true });
    if (n !== 0) return dir === "desc" ? -n : n;
  }
  return 0;
}

export function arrange(sheet: Sheet, opts: ArrangeOptions = {}): ArrangedRow[] {
  const collapsed = opts.collapsed ?? new Set<string>();
  const filtering = isFiltering(opts) || Boolean(opts.quickMatch);

  const matched = new Set<string>();
  if (filtering) {
    for (const row of sheet.rows) if (matchesFilter(sheet, row, opts)) matched.add(row.id);
  }

  // Flatten: matches only, in sheet order, no ancestor context (§3.4's toggle).
  if (filtering && opts.flatten) {
    const rows = sheet.rows.filter((r) => matched.has(r.id));
    const sorted = opts.sort?.length ? [...rows].sort((a, b) => compare(a, b, opts.sort!, opts.read)) : rows;
    return sorted.map((row) => ({
      row,
      depth: 0,
      contextOnly: false,
      hasChildren: false,
    }));
  }

  // A row is kept when it matched, when something BELOW it matched (so a match
  // keeps its ancestors), or when something ABOVE it matched (so matching a phase
  // brings the phase). The second is §3.4's stated rule; the third is a decision
  // §3.4 did not cover — searching "Phase A" and getting back an empty Phase A is
  // useless, and in a hierarchy the subtree is part of what was matched. Both are
  // marked `contextOnly`, so the match count stays honest either way.
  const keeps = new Map<string, boolean>();
  // ⚠ ONE index of the tree for the whole call. `childrenOf` per row made this quadratic — 600 ms
  // of every grid rebuild on a 5,000-row programme (2026-10-02) — for exactly the same children.
  const kidsOf = childrenIndex(sheet.rows);
  const NONE: Row[] = [];
  const hasMatchBelow = (row: Row): boolean => {
    const cached = keeps.get(row.id);
    if (cached !== undefined) return cached;
    const kids = kidsOf.get(row.id) ?? NONE;
    const keep = (!filtering || matched.has(row.id)) || kids.some(hasMatchBelow);
    keeps.set(row.id, keep);
    return keep;
  };
  for (const row of sheet.rows) hasMatchBelow(row);

  if (filtering) {
    const byId = new Map(sheet.rows.map((r) => [r.id, r]));
    const matchAbove = (row: Row): boolean => {
      let p = row.parentId;
      while (p) {
        if (matched.has(p)) return true;
        p = byId.get(p)?.parentId ?? null;
      }
      return false;
    };
    for (const row of sheet.rows) if (matchAbove(row)) keeps.set(row.id, true);
  }

  const out: ArrangedRow[] = [];
  const walk = (parentId: RowId | null, depth: number): void => {
    let kids = (kidsOf.get(parentId) ?? NONE).filter((r) => keeps.get(r.id));
    // Rule 2: sort WITHIN this parent's children only. The tree survives.
    if (opts.sort?.length) kids = [...kids].sort((a, b) => compare(a, b, opts.sort!, opts.read));
    for (const row of kids) {
      const hasChildren = (kidsOf.get(row.id)?.length ?? 0) > 0;
      out.push({
        row,
        depth,
        // Rule 1: kept for context, not because it matched.
        contextOnly: filtering && !matched.has(row.id),
        hasChildren,
      });
      if (!collapsed.has(row.id)) walk(row.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** How many rows actually matched, for "12 of 400 rows" in the UI. */
export function matchCount(rows: ArrangedRow[]): number {
  return rows.filter((r) => !r.contextOnly).length;
}
