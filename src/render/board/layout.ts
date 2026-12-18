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
import { resolveRowStudioLinks, type RowStudioLinks } from "../../model/studioLinks";
import { assignmentsFor, type AssignmentsByRow } from "../../model/assignment";
import { attachmentCountForRow, isImageAttachment } from "../../model/attachment";
import { checklistProgress } from "../../model/checklist";
import { dropdownColorFor, isMultiSelectDropdown, parseMultiDropdown } from "../../model/dropdownValues";
import type { ScheduleResult } from "../../engine/schedule/types";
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

export type BoardSortBy = "sheet" | "start" | "finish" | "percent" | "title";
export type BoardDensity = "compact" | "comfortable" | "detailed";

export interface BoardCard {
  rowId: string;
  title: string;
  /** The configurable field set (§6.3), already formatted for display. */
  fields: { label: string; value: string }[];
  /** On a board whose swimlanes are PEOPLE: the others on this task, by name. */
  alsoWith?: string[];
  percentComplete?: number | null;
  startDate?: string | null;
  finishDate?: string | null;
  isCritical?: boolean;
  isOverdue?: boolean;
  isMilestone?: boolean;
  assignees?: string[];
  coverSrc?: string | null;
  attachmentCount?: number;
  commentCount?: number;
  tags?: { label: string; color?: string }[];
  checklist?: { done: number; total: number } | null;
  studioLinks?: RowStudioLinks;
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
  /** Optional schedule engine result for progress, dates, and critical flags on cards. */
  derived?: ScheduleResult | null;
  /** Optional YYYY-MM-DD today date for highlighting overdue unfinished cards. */
  todayIso?: string;
  /** Optional assignments map for assignee chips even when swimlanes are off. */
  assignments?: AssignmentsByRow;
  /** Resolve assignee display name from resource id. */
  assigneeNameOf?: (resourceId: string) => string;
  /** Optional per-row comment counter for card badges. */
  commentCountOf?: (rowId: string) => number;
  /** Hide dates, overdue/critical badges, and milestone flags ("Simple Kanban"). */
  hideDates?: boolean;
  /** Optional workbook sheets list for resolving cross-sheet Design Board links. */
  allSheets?: readonly Sheet[];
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

interface CardEnricher {
  derived?: ScheduleResult | null;
  todayIso?: string;
  assignments?: AssignmentsByRow;
  assigneeNameOf?: (resourceId: string) => string;
  commentCountOf?: (rowId: string) => number;
  coverByRow: ReadonlyMap<string, string>;
  mediaCountByRow: ReadonlyMap<string, number>;
  attCountByRow: ReadonlyMap<string, number>;
  pctCol?: Column;
  tagCol?: Column;
  hideDates?: boolean;
  checklists?: Sheet["checklists"];
  sheet: Sheet;
  allSheets: readonly Sheet[];
}

function buildCoverIndex(sheet: Sheet): {
  coverByRow: Map<string, string>;
  mediaCountByRow: Map<string, number>;
  attCountByRow: Map<string, number>;
} {
  const coverByRow = new Map<string, string>();
  const mediaCountByRow = new Map<string, number>();
  const attCountByRow = new Map<string, number>();
  for (const m of sheet.media ?? []) {
    mediaCountByRow.set(m.rowId, (mediaCountByRow.get(m.rowId) ?? 0) + 1);
    if (!coverByRow.has(m.rowId)) {
      const src = m.thumb || m.src;
      if (src) coverByRow.set(m.rowId, src);
    }
  }
  for (const a of sheet.attachments ?? []) {
    attCountByRow.set(a.rowId, (attCountByRow.get(a.rowId) ?? 0) + 1);
    if (!coverByRow.has(a.rowId) && isImageAttachment(a)) {
      const src = a.dataUrl || a.blobRef?.url;
      if (src) coverByRow.set(a.rowId, src);
    }
  }
  return { coverByRow, mediaCountByRow, attCountByRow };
}

function cardFor(
  row: Row,
  nameCol: Column | undefined,
  fieldColumns: readonly Column[],
  cellText?: (row: Row, column: Column) => string,
  enrich?: CardEnricher,
): BoardCard {
  const rid = String(row.id);
  const task = enrich?.derived?.tasks.get(rid);
  let pct: number | null = null;
  if (task) {
    pct = Math.max(0, Math.min(100, Math.round(task.percentCompleteDuration)));
  } else if (enrich?.pctCol) {
    const raw = row.cells[enrich.pctCol.id];
    if (typeof raw === "number" && Number.isFinite(raw)) {
      pct = Math.max(0, Math.min(100, Math.round(raw <= 1 && raw > 0 ? raw * 100 : raw)));
    }
  }
  const startDate = enrich?.hideDates ? null : (task?.start ?? null);
  const finishDate = enrich?.hideDates ? null : (task?.finish ?? null);
  const isOverdue = !enrich?.hideDates && Boolean(
    enrich?.todayIso && finishDate && finishDate < enrich.todayIso && (pct ?? 0) < 100,
  );
  const assignees = enrich?.assignments && enrich?.assigneeNameOf
    ? [...new Set(assignmentsFor(enrich.assignments, rid).map((a) => enrich.assigneeNameOf!(a.resourceId)))]
    : undefined;
  const attCount =
    (enrich?.attCountByRow.get(rid) ?? 0) + (enrich?.mediaCountByRow.get(rid) ?? 0) ||
    attachmentCountForRow(undefined, undefined, rid);
  const cmtCount = enrich?.commentCountOf ? enrich.commentCountOf(rid) : 0;
  const tagRaw = enrich?.tagCol ? row.cells[enrich.tagCol.id] : undefined;
  const tags = enrich?.tagCol && typeof tagRaw === "string" && tagRaw.trim()
    ? parseMultiDropdown(tagRaw).map((label) => ({
        label,
        color: dropdownColorFor(enrich.tagCol!, label) ?? undefined,
      }))
    : undefined;
  const chk = checklistProgress(enrich?.checklists?.[rid]);
  const studioLinks = enrich
    ? resolveRowStudioLinks(row, enrich.sheet, enrich.allSheets)
    : null;
  return {
    rowId: row.id,
    title: nameCol ? (cellText ? cellText(row, nameCol) : formatCell(row.cells[nameCol.id] ?? null, nameCol)) : row.id,
    fields: fieldColumns
      .map((c) => ({ label: c.name, value: cellText ? cellText(row, c) : formatCell(row.cells[c.id] ?? null, c) }))
      .filter((f) => f.value !== ""),
    ...(pct !== null ? { percentComplete: pct } : {}),
    ...(startDate ? { startDate } : {}),
    ...(finishDate ? { finishDate } : {}),
    ...(!enrich?.hideDates && task?.critical ? { isCritical: true } : {}),
    ...(isOverdue ? { isOverdue: true } : {}),
    ...(!enrich?.hideDates && task?.role === "milestone" ? { isMilestone: true } : {}),
    ...(assignees && assignees.length > 0 ? { assignees } : {}),
    ...(enrich?.coverByRow.has(rid) ? { coverSrc: enrich.coverByRow.get(rid) } : {}),
    ...(attCount > 0 ? { attachmentCount: attCount } : {}),
    ...(cmtCount > 0 ? { commentCount: cmtCount } : {}),
    ...(tags && tags.length > 0 ? { tags } : {}),
    ...(chk ? { checklist: { done: chk.done, total: chk.total } } : {}),
    ...(studioLinks && (studioLinks.board || studioLinks.submittal) ? { studioLinks } : {}),
  };
}

export function filterBoardCards(cards: readonly BoardCard[], query: string): BoardCard[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...cards];
  return cards.filter(
    (c) =>
      c.title.toLowerCase().includes(q) ||
      c.fields.some((f) => f.value.toLowerCase().includes(q) || f.label.toLowerCase().includes(q)) ||
      (c.assignees ?? []).some((a) => a.toLowerCase().includes(q)),
  );
}

export function sortBoardCards(cards: readonly BoardCard[], sortBy: BoardSortBy): BoardCard[] {
  if (sortBy === "sheet") return [...cards];
  const copy = [...cards];
  copy.sort((a, b) => {
    if (sortBy === "title") return a.title.localeCompare(b.title);
    if (sortBy === "percent") return (b.percentComplete ?? -1) - (a.percentComplete ?? -1);
    if (sortBy === "start") {
      const sa = a.startDate ?? "9999-99-99";
      const sb = b.startDate ?? "9999-99-99";
      return sa.localeCompare(sb) || a.title.localeCompare(b.title);
    }
    const fa = a.finishDate ?? "9999-99-99";
    const fb = b.finishDate ?? "9999-99-99";
    return fa.localeCompare(fb) || a.title.localeCompare(b.title);
  });
  return copy;
}

function keyOf(row: Row, column: Column): string {
  return cellKey(row.cells[column.id], column);
}

function groupByKey(rows: readonly Row[], column: Column): Map<string, Row[]> {
  const buckets = new Map<string, Row[]>();
  for (const r of rows) {
    const k = keyOf(r, column);
    let list = buckets.get(k);
    if (!list) {
      list = [];
      buckets.set(k, list);
    }
    list.push(r);
  }
  return buckets;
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

  const nameCol = sheet.columns[0];
  const colById = new Map(sheet.columns.map((c) => [String(c.id), c]));
  const fieldColumns = (input.fieldColumnIds ?? [])
    .map((id) => colById.get(String(id)))
    .filter((c): c is Column => Boolean(c));
  const laneKeys = laneKeysFor(groupBy, rows);
  const wipLimits = input.wipLimits ?? {};
  const { coverByRow, mediaCountByRow, attCountByRow } = buildCoverIndex(sheet);
  const hideDates = Boolean(input.hideDates || !sheet.scheduleEnabled);
  const enrich: CardEnricher = {
    derived: input.derived,
    todayIso: input.todayIso,
    assignments: input.assignments ?? sheet.assignments,
    assigneeNameOf: input.assigneeNameOf,
    commentCountOf: input.commentCountOf,
    coverByRow,
    mediaCountByRow,
    attCountByRow,
    pctCol: sheet.columns.find((c) => c.system === "percentCompleteDuration"),
    tagCol: sheet.columns.find((c) => c.type === "dropdown" && isMultiSelectDropdown(c)),
    hideDates,
    checklists: sheet.checklists,
    sheet,
    allSheets: input.allSheets ?? [sheet],
  };

  const makeLanes = (subset: Row[], alsoWith?: (row: Row) => string[]): BoardLane[] => {
    const byLane = groupByKey(subset, groupBy);
    return laneKeys.map((key) => {
      const cards = (byLane.get(key) ?? []).map((r) => {
        const card = cardFor(r, nameCol, fieldColumns, input.cellText, enrich);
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
  };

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
  const bySwim = groupByKey(rows, swimlaneBy);
  return {
    groupBy,
    swimlaneBy,
    swimlaneByPeople: false,
    laneKeys,
    swimlanes: swimKeys.map((key) => ({
      key,
      label: laneLabelFor(swimlaneBy, key),
      lanes: makeLanes(bySwim.get(key) ?? []),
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
  const rowPeople = new Map<string, string[]>();
  const unassigned: Row[] = [];
  for (const row of rows) {
    const ids = [...new Set(assignmentsFor(people.assignments, row.id).map((a) => a.resourceId))];
    rowPeople.set(row.id, ids);
    if (ids.length === 0) unassigned.push(row);
    for (const id of ids) {
      let bucket = byPerson.get(id);
      if (!bucket) {
        bucket = [];
        byPerson.set(id, bucket);
      }
      bucket.push(row);
    }
  }
  const names = new Map([...byPerson.keys()].map((id) => [id, people.nameOf(id)]));
  const order = [...byPerson.keys()].sort((a, b) => names.get(a)!.localeCompare(names.get(b)!) || a.localeCompare(b));
  const out: BoardSwimlane[] = order.map((id) => ({
    key: id,
    label: names.get(id)!,
    lanes: makeLanes(
      byPerson.get(id)!,
      (row) => (rowPeople.get(row.id) ?? []).filter((other) => other !== id).map((other) => people.nameOf(other)),
    ),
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
