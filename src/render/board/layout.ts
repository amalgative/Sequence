/**
 * Board layout — `spec.md` §6.3, ROADMAP 3.6.
 *
 * "Kanban. Group by any dropdown, contact, symbol or checkbox column; lanes are
 * that column's values plus an *uncategorized* lane."
 *
 * Pure: a sheet and a grouping column in, lanes of cards out. No React, so lane
 * derivation — the part where a value that exists in the data but not in the
 * column's option list quietly disappears — is testable directly.
 *
 * ⚠⚠ **A lane is keyed by the cell's VALUE, never by its display form**, and
 * every path through this module goes via `cellKey`. Keying on `formatCell`
 * looks right for three of §6.3's four types and is wrong for the fourth; the
 * note on `cellKey` records what that cost on a checkbox board.
 *
 * ⚠ **§6.3's stated rule, and the reason it is stated:** "Dragging a card
 * between lanes writes the grouping column's value. **It never changes dates.**"
 * The spec spells that out because drag-to-reschedule is a plausible-sounding
 * feature that would let anyone move a critical path from a phone. This module
 * cannot move a date — it has no access to one — and `BoardView` writes exactly
 * one cell. Keep it that way.
 */

import type { CellValue, Column, Row, Sheet } from "../../model";
import { formatCell } from "../../model/coerce";
import { valuesFor } from "../../model/dropdownValues";

/** §6.3 — the column types a board can group by. */
export const BOARD_GROUPABLE: readonly string[] = ["dropdown", "contact", "symbol", "checkbox"];

/**
 * The two lanes a checkbox column has. Canonical VALUE strings, not labels —
 * see `cellKey` for why the distinction is load-bearing.
 */
export const TRUE_LANE = "true";
export const FALSE_LANE = "false";

/**
 * ⚠ **No system column can be a lane, and both halves of that matter.**
 *
 * Found by opening the board on the demo sheet twice:
 *
 * 1. `Critical` is a checkbox, so it passed the type test and became the
 *    default lane column — and every card landed in "uncategorized", because
 *    A5 keeps derived values out of `row.cells`. A lane column must be
 *    WRITABLE, and you cannot drag a task into being critical.
 * 2. With that excluded it fell to `Constraint`, which IS writable — and
 *    dragging a card into "Must finish on" re-plans the job. §6.3's rule is
 *    "dragging a card between lanes writes the grouping column's value; **it
 *    never changes dates**", and it is stated because a board drag is a casual
 *    gesture someone makes from a phone. A constraint is engine input, so the
 *    guarantee cannot hold for it.
 *
 * A lane is a user's own categorisation — status, trade, contractor, which are
 * §6.3's own examples. Nothing the engine reads or writes belongs on that axis.
 */
export function canGroupBy(column: Column): boolean {
  if (!BOARD_GROUPABLE.includes(column.type)) return false;
  return !column.system;
}

/** The lane a row with no value falls into. §6.3 calls it "uncategorized". */
export const UNCATEGORIZED = "__uncategorized__";

export interface BoardCard {
  rowId: string;
  title: string;
  /** The configurable field set (§6.3), already formatted for display. */
  fields: { label: string; value: string }[];
}

export interface BoardLane {
  /** The column value this lane represents, or `UNCATEGORIZED`. */
  key: string;
  label: string;
  cards: BoardCard[];
  /** Configured soft WIP limit for this lane, or null when unlimited. */
  wipLimit: number | null;
  /** True when cards.length strictly exceeds wipLimit (soft warning only). */
  wipExceeded: boolean;
}

export interface BoardSwimlane {
  key: string;
  label: string;
  lanes: BoardLane[];
}

export interface BoardInput {
  sheet: Sheet;
  /** The column whose values become lanes. */
  groupByColumnId: string;
  /** §6.3's second axis. Optional — one axis is the normal board. */
  swimlaneColumnId?: string | null;
  /** Column ids shown on each card, in order. */
  fieldColumnIds?: string[];
  /** Rows to place. Defaults to every row. Summaries are usually excluded. */
  rowIds?: string[];
  /** Soft per-lane WIP limits keyed by lane key (`UNCATEGORIZED` supported). */
  wipLimits?: Readonly<Record<string, number>>;
  /** Optional per-cell display reader (handles derived, formula, sheet-backed, predecessor, and hammock columns). */
  cellText?: (row: Row, column: Column) => string;
}

export interface Board {
  groupBy: Column;
  swimlaneBy: Column | null;
  /** One entry when there is no swimlane column — the whole board. */
  swimlanes: BoardSwimlane[];
  /** Lane keys in display order, shared by every swimlane so columns line up. */
  laneKeys: string[];
}

/**
 * The lane key for ONE cell — the single derivation both `laneKeysFor` and
 * `keyOf` call, so the two cannot disagree about where a row belongs.
 *
 * ⚠⚠ **A lane key is the cell's VALUE, never its display form.** The two used to
 * be derived separately and both went through `formatCell`, which is lossy for a
 * checkbox — `true → "✓"`, `false → ""`. Dropdown, contact and symbol all format
 * as `String(value)`, so key equalled value for three of §6.3's four types and
 * hid it. On a checkbox column it produced, all at once: `true`/`false` lanes
 * that no card could occupy, the ticked cards in a lane labelled `"✓"`, unticked
 * rows filed under *uncategorized* where §6.3 means "no value", and a drop that
 * wrote the STRING `"✓"` into a boolean cell — type-invalid, silently accepted
 * (`CellValueSchema` takes any string) and persisted to `.ammg`.
 *
 * ⚠ **A checkbox has no uncategorized state.** `null` and `false` both render as
 * an empty cell, so the reader cannot tell them apart; giving them separate
 * lanes would split rows that look identical on screen. Two lanes, always.
 */
function cellKey(raw: CellValue, column: Column): string {
  if (column.type === "checkbox") return raw === true ? TRUE_LANE : FALSE_LANE;
  if (raw === null || raw === undefined || raw === "") return UNCATEGORIZED;
  return formatCell(raw, column) || UNCATEGORIZED;
}

/**
 * What a lane is called on screen, as opposed to what it MEANS.
 *
 * ⚠ Split from the key deliberately — collapsing the two is the defect `cellKey`
 * above describes. "Yes"/"No" rather than `true`/`false`: it matches the
 * vocabulary `editText` and `parseCheckbox` already use for a checkbox, and a
 * lane heading reading `true` is a value that leaked into the interface.
 */
export function laneLabelFor(column: Column, key: string): string {
  if (key === UNCATEGORIZED) return "Uncategorized";
  if (column.type === "checkbox") return key === TRUE_LANE ? "Yes" : "No";
  return key;
}

/**
 * The lane keys for a column, in display order.
 *
 * ⚠ **Declared options come first and ALL of them appear, even when empty** —
 * an empty "Blocked" lane is information, and a board that hides it looks like
 * nothing is blocked. Values found in the data but absent from the option list
 * are appended rather than dropped: they are usually an import or a typo, and
 * silently vanishing rows is the worst outcome available here (invariant 8).
 */
export function laneKeysFor(column: Column, rows: Row[]): string[] {
  // ⚠ A checkbox is two-state and its lanes are not authored: declared options
  // on one would be strings no boolean cell can ever key to, which is the
  // unreachable-lane bug `cellKey` records, arriving by a second route.
  if (column.type === "checkbox") return [TRUE_LANE, FALSE_LANE];

  // ⚠ `valuesFor` — a board on a system dropdown gets its lanes in the enum's
  // order, including lanes nothing is in yet, which is what a board is for.
  const declared = valuesFor(column);
  const keys = [...declared];

  const seen = new Set(keys);
  let anyEmpty = false;
  for (const row of rows) {
    const key = cellKey(row.cells[column.id], column);
    if (key === UNCATEGORIZED) {
      anyEmpty = true;
      continue;
    }
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  // The uncategorized lane exists only when something is actually in it — an
  // always-present empty lane is clutter on a tidy board.
  if (anyEmpty) keys.push(UNCATEGORIZED);
  return keys;
}

function cardFor(
  sheet: Sheet,
  row: Row,
  fieldColumnIds: string[],
  cellText?: (row: Row, column: Column) => string,
): BoardCard {
  const nameCol = sheet.columns[0];
  return {
    rowId: row.id,
    title: nameCol ? (cellText ? cellText(row, nameCol) : formatCell(row.cells[nameCol.id] ?? null, nameCol)) : row.id,
    fields: fieldColumnIds
      .map((id) => sheet.columns.find((c) => c.id === id))
      .filter((c): c is Column => Boolean(c))
      .map((c) => ({ label: c.name, value: cellText ? cellText(row, c) : formatCell(row.cells[c.id] ?? null, c) }))
      .filter((f) => f.value !== ""),
  };
}

function keyOf(row: Row, column: Column): string {
  return cellKey(row.cells[column.id], column);
}

export function buildBoard(input: BoardInput): Board | null {
  const { sheet } = input;
  const groupBy = sheet.columns.find((c) => c.id === input.groupByColumnId);
  if (!groupBy) return null;
  const swimlaneBy =
    (input.swimlaneColumnId && sheet.columns.find((c) => c.id === input.swimlaneColumnId)) || null;

  const rows = input.rowIds
    ? input.rowIds.map((id) => sheet.rows.find((r) => r.id === id)).filter((r): r is Row => Boolean(r))
    : sheet.rows;

  const laneKeys = laneKeysFor(groupBy, rows);
  const fieldColumnIds = input.fieldColumnIds ?? [];
  const wipLimits = input.wipLimits ?? {};

  const makeLanes = (subset: Row[]): BoardLane[] =>
    laneKeys.map((key) => {
      const cards = subset
        .filter((r) => keyOf(r, groupBy) === key)
        .map((r) => cardFor(sheet, r, fieldColumnIds, input.cellText));
      const rawLimit = wipLimits[key];
      const wipLimit = typeof rawLimit === "number" && Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : null;
      return {
        key,
        label: laneLabelFor(groupBy, key),
        cards,
        wipLimit,
        wipExceeded: wipLimit !== null && cards.length > wipLimit,
      };
    });

  if (!swimlaneBy) {
    return { groupBy, swimlaneBy: null, laneKeys, swimlanes: [{ key: "", label: "", lanes: makeLanes(rows) }] };
  }

  // Every swimlane carries every lane key, so the columns line up across rows.
  // A swimlane with its own lane set would be a second board, not a second axis.
  const swimKeys = laneKeysFor(swimlaneBy, rows);
  return {
    groupBy,
    swimlaneBy,
    laneKeys,
    swimlanes: swimKeys.map((key) => ({
      key,
      label: laneLabelFor(swimlaneBy, key),
      lanes: makeLanes(rows.filter((r) => keyOf(r, swimlaneBy) === key)),
    })),
  };
}

/**
 * The cell value a drop should write — and nothing else.
 *
 * Returns `null` for the uncategorized lane, which clears the cell rather than
 * writing the literal string "Uncategorized" into someone's data.
 *
 * ⚠⚠ **`column` is REQUIRED, and that is the point.** This used to return the
 * lane key verbatim, so a drop on a checkbox board wrote the display string
 * `"✓"` into a boolean cell: `setCell` takes a typed `CellValue` and stores it
 * without coercing (coercion belongs to the grid's commit path), `CellValue`
 * admits any string, and `formatCell("✓")` is `""` — so the card sprang back to
 * *uncategorized*, the lane read as a dead drop target, and the sheet carried a
 * type-invalid value all the way into `.ammg`. An optional parameter here would
 * leave that behaviour one missing argument away.
 */
export function valueForLane(laneKey: string, column: Column): CellValue {
  if (laneKey === UNCATEGORIZED) return null;
  if (column.type === "checkbox") return laneKey === TRUE_LANE;
  return laneKey;
}

/** Resolve effective lane & swimlane column ids so adding/deleting columns or switching sheets never leaves Board blank. */
export function resolveBoardColumnSelection(
  groupableIds: readonly string[],
  groupById: string,
  swimlaneId: string,
): { groupById: string; swimlaneId: string } {
  const effectiveGroupById = groupableIds.includes(groupById) ? groupById : (groupableIds[0] ?? "");
  const effectiveSwimlaneId =
    swimlaneId && swimlaneId !== effectiveGroupById && groupableIds.includes(swimlaneId)
      ? swimlaneId
      : "";
  return { groupById: effectiveGroupById, swimlaneId: effectiveSwimlaneId };
}
