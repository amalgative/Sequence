/**
 * Find and replace — the CELL half: which cells a search reads, what a replaced value must survive
 * before it is written, and the one write that makes Replace all a single undo step.
 *
 * The text half (matching, the three options, the replacement itself, the sentences) is
 * `model/findReplace.ts`. Both doors — the Find and replace dialog and `edit.replace` — plan with
 * `planReplace` below, so the count a person sees and the count an agent is told cannot differ.
 *
 * ## What is searched
 *
 * The text a cell's EDITOR opens with (`editText`), in every column a person can type into:
 * text, number, currency, percent, date, duration, dropdown, contact and symbol. That is the text a
 * replacement is typed back as, so "6d" → "8d" in Duration round-trips through the same coercion
 * the grid's own commit uses.
 *
 * ## ⛔ What is never replaced, and why each is skipped rather than written
 *
 * - **Engine-owned and system-derived columns** (Start, Finish, floats, Critical, created/modified,
 *   comment counts…) and a summary row's Duration — their value is recomputed, so a write would
 *   appear to work and be silently discarded by the next calculation. They are not searched.
 * - **Formula columns, and any cell holding its own formula.** Replacing inside "=[Cost]@row * 2"
 *   rewrites logic, not text. A matching formula cell is COUNTED (`formulas`) and left alone.
 * - **Locked rows.** A locked row refuses every edit; its matches are counted and named
 *   (`lockedRows`), never written.
 * - **A result the column will not take** — "6d" → "six days" in Duration, a date replaced into
 *   something that is not a date, a dropdown value off a restricted list (a system dropdown's list —
 *   constraint types, auto/manual — always counts as restricted), a value the column's own
 *   validation rules refuse. Refused per column, with the column's reason, never forced.
 * - **Predecessors, assignments, calendars and links** are not plain text: each has its own editor
 *   and its own rules about what a value means, so they are not searched at all.
 */

import { compileFind, matchesIn, replaceIn, type FindSpec } from "../model/findReplace";
import { coerce, editText, validate } from "../model/coerce";
import { isDerived, isDerivedColumn, type Column, type ColumnType } from "../model/column";
import { summaryDurationText } from "../model/derived";
import { valuesFor } from "../model/dropdownValues";
import { arrange } from "../model/arrange";
import { makeValueReader } from "../model/formatting";
import { activeBaseline } from "../model/baseline";
import type { CellValue, Row, RowId, ColumnId, Sheet } from "../model";
import type { ScheduleResult } from "../engine/schedule/types";
import { isFormula } from "../engine/formula/parse";
import { criticalFilterMatch } from "../engine/schedule/critical";
import { useSheetStore } from "../store/sheetStore";

/** Column types whose cells are plain typed text. See the header for the ones left out and why. */
export const REPLACEABLE_TYPES: ReadonlySet<ColumnType> = new Set<ColumnType>([
  "text",
  "number",
  "currency",
  "percent",
  "date",
  "duration",
  "dropdown",
  "contact",
  "symbol",
]);

/** Can find and replace write this column at all? */
export function replaceableColumn(col: Column): boolean {
  return REPLACEABLE_TYPES.has(col.type) && !isDerivedColumn(col) && !isDerived(col.type) && !col.formula;
}

export interface ReplaceInput {
  sheet: Sheet;
  derived: ScheduleResult | null;
  spec: FindSpec;
  /** What each match becomes. Empty deletes the matched text. */
  replace: string;
  /** Only these columns. Absent means every column find and replace can write. */
  columnIds?: readonly string[];
  /** Only these rows. Absent means every row. */
  rowIds?: readonly string[];
  /** The order matches are listed in — the grid's row order. Rows it omits follow, in sheet order. */
  rowOrder?: readonly string[];
}

export type HitStatus = "replace" | "locked" | "refused" | "unchanged";

/** One cell that matched. */
export interface ReplaceHit {
  rowId: RowId;
  columnId: ColumnId;
  /** Matches inside this cell. */
  count: number;
  before: string;
  after: string;
  status: HitStatus;
  /** Why a refused cell was refused — the column's own words. */
  reason?: string;
}

export interface ReplacePlan {
  error?: string;
  /** Every match in scope, locked rows included. */
  matches: number;
  /** Rows with at least one match. */
  rows: number;
  hits: ReplaceHit[];
  writes: { rowId: RowId; columnId: ColumnId; value: CellValue }[];
  /** Matches inside cells that will be written. */
  replaced: number;
  replacedRows: number;
  lockedRows: number;
  refused: { columnId: ColumnId; column: string; count: number; reason: string }[];
  /** Cells holding a formula that matched — never written. */
  formulas: number;
  /** Cells whose replaced text reads as the value they already hold. */
  unchanged: number;
}

const empty = (error?: string): ReplacePlan => ({
  ...(error ? { error } : {}),
  matches: 0,
  rows: 0,
  hits: [],
  writes: [],
  replaced: 0,
  replacedRows: 0,
  lockedRows: 0,
  refused: [],
  formulas: 0,
  unchanged: 0,
});

/** Rows in `order` first, then the rest in sheet order. */
function ordered(rows: readonly Row[], order?: readonly string[]): Row[] {
  if (!order) return [...rows];
  const byId = new Map(rows.map((r) => [r.id as string, r]));
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const id of order) {
    const r = byId.get(id);
    if (r && !seen.has(id)) {
      out.push(r);
      seen.add(id);
    }
  }
  for (const r of rows) if (!seen.has(r.id)) out.push(r);
  return out;
}

/**
 * The replaced text, coerced as the column reads typing.
 *
 * ⚠ A percent cell's editor shows "50" for 50%, and the grid reads a bare number of 1 or less as a
 * FRACTION — so "50" replaced to "1" would land as 100%. The replaced text is a percentage because
 * the text it came from was one, so it is read with its "%".
 */
function coerceReplaced(after: string, col: Column) {
  if (col.type === "percent" && after.trim() !== "" && !after.trim().endsWith("%")) return coerce(`${after}%`, col);
  // A SYSTEM dropdown's values are words the engine reads (constraint types, auto/manual, the
  // duration types), so a replace may only land on one of them — whatever the column's own flag says.
  if (col.type === "dropdown" && col.system && valuesFor(col).length > 0) {
    return coerce(after, { ...col, validation: { ...col.validation, restrictToListValues: true } });
  }
  return coerce(after, col);
}

/**
 * Everything a replace would do, without doing it — the dialog's live count, `edit.replace`'s dry
 * run, and the plan `applyReplace` writes.
 */
export function planReplace(input: ReplaceInput): ReplacePlan {
  const find = compileFind(input.spec);
  if (!find.ok) return empty(find.error);
  const { sheet } = input;

  const wantCols = input.columnIds ? new Set(input.columnIds) : null;
  const columns = sheet.columns.filter((c) => (!wantCols || wantCols.has(c.id)) && replaceableColumn(c));
  const wantRows = input.rowIds ? new Set(input.rowIds) : null;
  const rows = ordered(sheet.rows, input.rowOrder).filter((r) => !wantRows || wantRows.has(r.id));
  const locked = new Set<string>(sheet.lockedRows ?? []);

  const plan = empty();
  const matchedRows = new Set<string>();
  const lockedRows = new Set<string>();
  const writtenRows = new Set<string>();
  const refused = new Map<string, ReplacePlan["refused"][number]>();
  /**
   * A UNIQUE column's values as they will stand — so two rows replaced to the same value are caught
   * against each other, not only against what the sheet held before.
   */
  const working = new Map<string, Map<string, CellValue>>();
  const othersIn = (col: Column, rowId: string): CellValue[] => {
    let m = working.get(col.id);
    if (!m) {
      m = new Map(sheet.rows.map((r) => [r.id as string, r.cells[col.id] ?? null]));
      working.set(col.id, m);
    }
    return [...m].filter(([id]) => id !== rowId).map(([, v]) => v);
  };

  for (const row of rows) {
    for (const col of columns) {
      const value = row.cells[col.id];
      if (value === null || value === undefined || value === "") continue;
      // A summary's Duration is its span, derived — the cell under it is not what the grid shows.
      if (summaryDurationText(col, input.derived?.tasks.get(row.id)) !== null) continue;
      const text = editText(value, col);
      if (isFormula(value)) {
        if (matchesIn(text, find).length > 0) plan.formulas++;
        continue;
      }
      const { text: after, count } = replaceIn(text, find, input.replace);
      if (count === 0) continue;

      plan.matches += count;
      matchedRows.add(row.id);
      const hit: ReplaceHit = { rowId: row.id, columnId: col.id, count, before: text, after, status: "replace" };
      plan.hits.push(hit);

      if (locked.has(row.id)) {
        hit.status = "locked";
        lockedRows.add(row.id);
        continue;
      }
      const result = coerceReplaced(after, col);
      const invalid = result.ok
        ? validate(result.value, col, col.validation?.unique ? { others: othersIn(col, row.id) } : {})
        : result.reason;
      if (!result.ok || invalid) {
        hit.status = "refused";
        hit.reason = invalid ?? undefined;
        const r = refused.get(col.id) ?? { columnId: col.id, column: col.name, count: 0, reason: invalid! };
        r.count++;
        refused.set(col.id, r);
        continue;
      }
      if (result.value === value) {
        hit.status = "unchanged";
        plan.unchanged++;
        continue;
      }
      plan.writes.push({ rowId: row.id, columnId: col.id, value: result.value });
      plan.replaced += count;
      writtenRows.add(row.id);
      working.get(col.id)?.set(row.id, result.value);
    }
  }

  plan.rows = matchedRows.size;
  plan.lockedRows = lockedRows.size;
  plan.replacedRows = writtenRows.size;
  plan.refused = [...refused.values()];
  return plan;
}

/**
 * Write a plan as ONE undo step.
 *
 * ⚠ Duration and Work go through `setCell`, one by one, because that is the write that closes the
 * duration triangle for an assigned row; everything else goes in one `setCells`. `runAsOneStep`
 * folds them into a single entry, so one Undo puts every replaced cell back.
 */
export function applyReplace(plan: ReplacePlan): void {
  if (plan.writes.length === 0) return;
  const s = useSheetStore.getState();
  const triangle = new Set(s.sheet.columns.filter((c) => c.system === "duration" || c.system === "work").map((c) => c.id as string));
  const plain = plan.writes.filter((w) => !triangle.has(w.columnId));
  const oneByOne = plan.writes.filter((w) => triangle.has(w.columnId));
  s.runAsOneStep(() => {
    if (plain.length) useSheetStore.getState().setCells(plain);
    for (const w of oneByOne) useSheetStore.getState().setCell(w.rowId, w.columnId, w.value);
  });
}

/**
 * The rows as the grid lists them — filter, search, sort, collapse and "show only critical" applied.
 *
 * ⚠ The arrangement the grid draws when it is NOT grouped. Grouped, the grid reorders rows under
 * their group headers; matches are still all found, only stepped through in outline order.
 */
export function visibleRowOrder(): string[] {
  const s = useSheetStore.getState();
  const { sheet, view, derived } = s;
  const read = makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet));
  return arrange(sheet, {
    read,
    filter: view.filter,
    search: view.search,
    sort: view.sort,
    flatten: view.flatten,
    criticalOnly: view.criticalOnly,
    isCritical: criticalFilterMatch(derived),
    collapsed: view.groupBy.length ? new Set() : view.collapsed,
  }).map((a) => a.row.id as string);
}

/**
 * The selected block — the rectangle between the anchor and the active cell, in the grid's row
 * order and its shown columns. `null` with nothing selected.
 */
export function selectionBlock(): { rowIds: string[]; columnIds: string[] } | null {
  const { selection, sheet } = useSheetStore.getState();
  if (!selection.rowId || !selection.columnId) return null;
  const order = visibleRowOrder();
  const shown = sheet.columns.filter((c) => !c.hidden).map((c) => c.id as string);
  const span = (list: string[], a: string, b: string): string[] => {
    const i = list.indexOf(a);
    const j = list.indexOf(b);
    if (i < 0 || j < 0) return list.includes(b) ? [b] : [];
    return list.slice(Math.min(i, j), Math.max(i, j) + 1);
  };
  const rowIds = span(order, selection.anchorRowId ?? selection.rowId, selection.rowId);
  const columnIds = span(shown, selection.anchorColumnId ?? selection.columnId, selection.columnId);
  // A selected row the grid is not listing (filtered away since) still counts as selected.
  return { rowIds: rowIds.length ? rowIds : [selection.rowId], columnIds: columnIds.length ? columnIds : [selection.columnId] };
}
