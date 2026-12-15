/**
 * Which ROWS a selection covers — the one answer the grid, the timeline and the actions share
 * (decided 2026-10-06: several bars can be moved at once).
 *
 * A selection is the grid's anchor-to-active range (`anchorRowId` … `rowId`), plus — new — rows
 * picked one at a time (`rows`): Ctrl/Cmd-click on a bar or a grid cell, or a rubber band drawn on
 * empty timeline space. The union, in display order, is "the selected rows"; a plain click anywhere
 * collapses back to one row, because every plain `select` writes a selection with no `rows`.
 *
 * ⚠ ONE model, not a timeline-only set beside the grid's range. A second selection would let the
 * grid show one thing selected while a drag moved another — the defect "the grid selection follows
 * (and vice versa)" rules out.
 *
 * ⚠ `order` is the caller's: the DISPLAYED rows where there is a display (a filtered or collapsed
 * view's hidden rows are not selected by a range that spans them), the sheet's own order otherwise.
 *
 * Pure — no store, no DOM.
 */

import type { Selection } from "./sheetStore";

/** The rows `sel` covers, in `order`. Ids `order` does not hold (deleted, hidden) are left out. */
export function selectedRowIds(sel: Selection, order: readonly string[]): string[] {
  const picked = new Set<string>();
  const active = sel.rowId as string | null;
  if (active) {
    const b = order.indexOf(active);
    const a = order.indexOf((sel.anchorRowId ?? active) as string);
    if (b >= 0 && a >= 0) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) picked.add(order[i]!);
    else if (b >= 0) picked.add(active);
  }
  for (const id of sel.rows ?? []) picked.add(id as string);
  if (picked.size === 0) return [];
  return order.filter((id) => picked.has(id));
}

/**
 * Ctrl/Cmd-click: `rowId` joins the selection, or leaves it if it was in it.
 *
 * The clicked row becomes the active row and the ANCHOR, so a Shift-click after it extends from
 * where you last clicked — the desktop convention. Leaving: the active row moves to the last row
 * still selected. ⚠ The LAST selected row cannot be toggled off: a schedule with nothing selected
 * leaves every "the selected row" door (the detail panel, the nudge key, Mark complete) with nothing
 * to act on, for a click that meant "not this one" rather than "none".
 */
export function toggleRow(sel: Selection, rowId: string, columnId: string | null, order: readonly string[]): Selection {
  const current = selectedRowIds(sel, order);
  const had = current.includes(rowId);
  const next = had ? current.filter((id) => id !== rowId) : order.filter((id) => id === rowId || current.includes(id));
  if (next.length === 0) return sel;
  const active = had ? next[next.length - 1]! : rowId;
  return withRows(next, active, columnId);
}

/**
 * The selection a rubber band (or any explicit list) makes: exactly `rowIds`, the first in `order`
 * active. `add` keeps what was already selected (Ctrl/Cmd held while drawing). Unchanged when the
 * result would be empty and nothing is being added to.
 */
export function selectRowSet(
  sel: Selection,
  rowIds: readonly string[],
  columnId: string | null,
  order: readonly string[],
  add = false,
): Selection {
  const want = new Set<string>([...rowIds, ...(add ? selectedRowIds(sel, order) : [])]);
  const next = order.filter((id) => want.has(id));
  if (next.length === 0) return sel;
  const active = order.find((id) => rowIds.includes(id)) ?? next[0]!;
  return withRows(next, active, columnId);
}

/** A selection of exactly `rows` with `active` as both ends of the range. One row needs no set. */
function withRows(rows: string[], active: string, columnId: string | null): Selection {
  return {
    rowId: active as Selection["rowId"],
    columnId: columnId as Selection["columnId"],
    anchorRowId: active as Selection["rowId"],
    anchorColumnId: columnId as Selection["columnId"],
    ...(rows.length > 1 ? { rows: rows as NonNullable<Selection["rows"]> } : {}),
  };
}

/** Whether two row lists are the same rows in the same order — a rubber band re-selects only on change. */
export function sameRows(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/**
 * Whether a right-click on `rowId` keeps the selection rather than selecting that row alone — true
 * when several rows are selected and it is one of them, the desktop convention (2026-10-07). The
 * menu then offers what acts on the whole selection (*Link selected tasks*); a right-click outside
 * it, or on the one selected row, selects the row under the pointer as before.
 */
export function menuKeepsSelection(sel: Selection, rowId: string, order: readonly string[]): boolean {
  const selected = selectedRowIds(sel, order);
  return selected.length > 1 && selected.includes(rowId);
}

/**
 * The selection once some rows have GONE — an Undo of an inserted or duplicated row, a delete, a
 * collaborator's delete (2026-10-07). Before this the selection went on naming a row that no
 * longer existed, and the detail pane said "Not scheduled — this row has no computed dates" about
 * it. ONE rule, applied by the store to every change of the rows (`sheetStore.ts`, its `set`):
 *
 * - Rows that survive keep their place in it. Picked rows that went are dropped; an anchor that went
 *   becomes the active row. When some picked rows survive, the active row moves to the nearest of
 *   those (same order of preference as below), so the selection never gains a row nobody picked.
 * - An active row that went moves to the NEAREST SURVIVING ROW ABOVE it in the order it was shown,
 *   else the nearest below, else nothing is selected. Above first because insert and duplicate put
 *   the new rows UNDER the row you were on, so undoing either puts you back on it; a deleted row
 *   leaves you on the row above the gap.
 *
 * ⚠ `shown` is the order the view showed BEFORE the change (the deleted row is in it); the sheet's
 * own order is the fallback for a row the view was not showing. Returns `sel` itself when nothing it
 * names went, so the store can tell "unchanged" by identity.
 */
export function survivingSelection(
  sel: Selection,
  alive: ReadonlySet<string>,
  shown: readonly string[],
  sheetOrder: readonly string[],
): Selection {
  const active = sel.rowId as string | null;
  const anchor = (sel.anchorRowId ?? null) as string | null;
  const activeGone = active !== null && !alive.has(active);
  const anchorGone = anchor !== null && !alive.has(anchor);
  const rowsGone = (sel.rows ?? []).some((id) => !alive.has(id as string));
  if (!activeGone && !anchorGone && !rowsGone) return sel;
  const kept = (sel.rows ?? []).filter((id) => alive.has(id as string)) as string[];
  const order = active !== null && shown.includes(active) ? shown : sheetOrder;
  // ⚠ When other picked rows survive, the active row moves to the nearest of THEM — the selection
  // shrinks by the rows that went and never grows by a row nobody picked.
  // ⚠ An active row neither order holds (a selection written after its row had already gone — the
  // store checks every write, not only those that change the rows) has no "nearest": the first
  // picked row left stands in, and only with none left is nothing selected.
  const next = activeGone ? (nearestSurvivor(active, kept.length ? new Set(kept) : alive, order) ?? kept[0] ?? null) : active;
  if (next === null) return { rowId: null, columnId: sel.columnId };
  const rest: Selection = { ...sel };
  delete rest.rows;
  return {
    ...rest,
    rowId: next as Selection["rowId"],
    anchorRowId: (anchor === null || anchorGone ? next : anchor) as Selection["rowId"],
    ...(kept.length > 1 || (kept.length === 1 && kept[0] !== next) ? { rows: kept as NonNullable<Selection["rows"]> } : {}),
  };
}

/**
 * The nearest entry of `order` to `id` that is `alive` — before first (the row above, the column to
 * the left), then after; null if none.
 */
function nearestSurvivor(id: string, alive: ReadonlySet<string>, order: readonly string[]): string | null {
  const i = order.indexOf(id);
  if (i < 0) return null;
  for (let k = i - 1; k >= 0; k--) if (alive.has(order[k]!)) return order[k]!;
  for (let k = i + 1; k < order.length; k++) if (alive.has(order[k]!)) return order[k]!;
  return null;
}

/**
 * The selection once some COLUMNS have gone — an Undo of an inserted column (2026-10-18). The rows
 * were repaired (`survivingSelection`, above) and the column was not: insert a column, select a cell
 * in it, Undo — and the selection went on naming a column that no longer existed. The same rule as
 * the rows, applied by the store in the same write (`sheetStore.ts`, `keepSelectionOnRows`):
 *
 * - A column that went moves to the NEAREST SURVIVING VISIBLE COLUMN in the order before the change —
 *   left first, then right, as a row goes to the one above first. Else the first visible column, else
 *   the first column, else none.
 * - An anchor column that went becomes the active column, so no range reaches back to it.
 *
 * ⚠ `before` is the column order BEFORE the change (the gone column is in it). A hidden column is
 * never chosen: the grid could not show the selection on it. Returns `sel` itself when neither
 * column it names went, so the store can tell "unchanged" by identity.
 */
export function survivingColumn(
  sel: Selection,
  columns: readonly { id: string; hidden?: boolean }[],
  before: readonly string[],
): Selection {
  const alive = new Set(columns.map((c) => c.id as string));
  const active = sel.columnId as string | null;
  const anchor = (sel.anchorColumnId ?? null) as string | null;
  const activeGone = active !== null && !alive.has(active);
  const anchorGone = anchor !== null && !alive.has(anchor);
  if (!activeGone && !anchorGone) return sel;
  const visible = new Set(columns.filter((c) => !c.hidden).map((c) => c.id as string));
  const next = activeGone
    ? (nearestSurvivor(active, visible, before) ?? columns.find((c) => !c.hidden)?.id ?? columns[0]?.id ?? null)
    : active;
  return {
    ...sel,
    columnId: next as Selection["columnId"],
    ...(sel.anchorColumnId !== undefined ? { anchorColumnId: (anchorGone ? next : anchor) as Selection["columnId"] } : {}),
  };
}
