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

import type { Column, Row, Sheet } from "../../model";
import { formatCell } from "../../model/coerce";
import { assignmentsFor, type AssignmentsByRow } from "../../model/assignment";
import {
  BOARD_GROUPABLE,
  FALSE_LANE,
  TRUE_LANE,
  UNCATEGORIZED,
  canGroupBy,
  cellKey,
  laneKeysFor,
  laneLabelFor,
  valueForLane,
} from "../../model/boardLanes";

// ⚠ The lane rules live in `model/boardLanes.ts` (0.6.6) — re-exported so every reader still finds them here.
export { BOARD_GROUPABLE, FALSE_LANE, TRUE_LANE, UNCATEGORIZED, canGroupBy, laneKeysFor, laneLabelFor, valueForLane };

export const BOARD_VIRTUAL_THRESHOLD = 40;

/**
 * Only lanes at or above `BOARD_VIRTUAL_THRESHOLD` cards virtualize their card list,
 * keeping small/medium boards flat and flowing while scaling 1,000+ card lanes smoothly.
 */
export function shouldVirtualizeLane(cardCount: number): boolean {
  return cardCount >= BOARD_VIRTUAL_THRESHOLD;
}

export interface BoardCard {
  rowId: string;
  title: string;
  /** The configurable field set (§6.3), already formatted for display. */
  fields: { label: string; value: string }[];
  /** On a board whose swimlanes are PEOPLE: the others on this task, by name. */
  alsoWith?: string[];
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
  /** §6.3's second axis taken from the PEOPLE assigned to each task (0.6.6). Wins over swimlaneColumnId. */
  swimlanePeople?: { assignments: AssignmentsByRow; nameOf: (resourceId: string) => string } | null;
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
  /** The swimlanes are people (`BoardInput.swimlanePeople`), not a column's values. */
  swimlaneByPeople: boolean;
  /** One entry when there is no swimlane column — the whole board. */
  swimlanes: BoardSwimlane[];
  /** Lane keys in display order, shared by every swimlane so columns line up. */
  laneKeys: string[];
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

  let byId: Map<string, Row> | null = null;
  const rowOf = (id: string): Row | undefined => {
    if (!byId) {
      byId = new Map();
      for (const r of sheet.rows) if (!byId.has(r.id)) byId.set(r.id, r);
    }
    return byId.get(id);
  };
  const rows = input.rowIds ? input.rowIds.map(rowOf).filter((r): r is Row => Boolean(r)) : sheet.rows;

  const laneKeys = laneKeysFor(groupBy, rows);
  const fieldColumnIds = input.fieldColumnIds ?? [];
  const wipLimits = input.wipLimits ?? {};

  const makeLanes = (subset: Row[], alsoWith?: (row: Row) => string[]): BoardLane[] =>
    laneKeys.map((key) => {
      const cards = subset
        .filter((r) => keyOf(r, groupBy) === key)
        .map((r) => {
          const card = cardFor(sheet, r, fieldColumnIds, input.cellText);
          const others = alsoWith?.(r) ?? [];
          return others.length > 0 ? { ...card, alsoWith: others } : card;
        });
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

  if (input.swimlanePeople) {
    return {
      groupBy,
      swimlaneBy: null,
      swimlaneByPeople: true,
      laneKeys,
      swimlanes: peopleSwimlanes(rows, input.swimlanePeople, makeLanes),
    };
  }

  if (!swimlaneBy) {
    return {
      groupBy,
      swimlaneBy: null,
      swimlaneByPeople: false,
      laneKeys,
      swimlanes: [{ key: "", label: "", lanes: makeLanes(rows) }],
    };
  }

  // Every swimlane carries every lane key, so the columns line up across rows.
  // A swimlane with its own lane set would be a second board, not a second axis.
  const swimKeys = laneKeysFor(swimlaneBy, rows);
  return {
    groupBy,
    swimlaneBy,
    swimlaneByPeople: false,
    laneKeys,
    swimlanes: swimKeys.map((key) => ({
      key,
      label: laneLabelFor(swimlaneBy, key),
      lanes: makeLanes(rows.filter((r) => keyOf(r, swimlaneBy) === key)),
    })),
  };
}

/** The swimlane of the tasks nobody is assigned to, on a board swimlaned by people. */
export const NOBODY = "__nobody__";
export const NOBODY_LABEL = "Nobody assigned";

function peopleSwimlanes(
  rows: Row[],
  people: NonNullable<BoardInput["swimlanePeople"]>,
  makeLanes: (subset: Row[], alsoWith?: (row: Row) => string[]) => BoardLane[],
): BoardSwimlane[] {
  const byPerson = new Map<string, Row[]>();
  const unassigned: Row[] = [];
  const peopleOf = (row: Row): string[] => [...new Set(assignmentsFor(people.assignments, row.id).map((a) => a.resourceId))];
  for (const row of rows) {
    const ids = peopleOf(row);
    if (ids.length === 0) unassigned.push(row);
    for (const id of ids) byPerson.set(id, [...(byPerson.get(id) ?? []), row]);
  }
  const names = new Map([...byPerson.keys()].map((id) => [id, people.nameOf(id)]));
  const order = [...byPerson.keys()].sort((a, b) => names.get(a)!.localeCompare(names.get(b)!) || a.localeCompare(b));
  const out: BoardSwimlane[] = order.map((id) => ({
    key: id,
    label: names.get(id)!,
    lanes: makeLanes(byPerson.get(id)!, (row) => peopleOf(row).filter((other) => other !== id).map((other) => people.nameOf(other))),
  }));
  if (unassigned.length > 0) out.push({ key: NOBODY, label: NOBODY_LABEL, lanes: makeLanes(unassigned) });
  return out;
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
