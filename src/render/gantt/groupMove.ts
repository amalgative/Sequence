/**
 * Moving SEVERAL bars at once — dragging one of a selection of bars, or Alt+Shift+←/→ with several
 * rows selected (2026-10-06).
 *
 * ⚠⚠ **Each row through ITS OWN move rule — the single drag's (`../scheduleMove.ts`).** An
 * unstarted auto row gains a Start No Earlier Than; a manual row's start moves; a started row moves
 * its actual start and a finished row both actuals; a move earlier stops at the earliest date a
 * row's logic allows, an actual stops at the as-of date. Nothing here decides what a move MEANS:
 * it only runs `proposeMove` once per row and gathers the answers. A group is not a new rule.
 *
 * ⚠⚠ **ONE batch, one undo step, one notice.** The writes of every row go to `setCells` together,
 * through the drag's own `commitDragPlan`, so Undo puts back the whole gesture in one press — and
 * the notice says what happened to all of them in one sentence ("Moved 3 tasks 2 days later; 1
 * stopped at its logic limit (Frame walls)") rather than one notice per row racing to be read.
 *
 * ⚠ The logic limits are asked for the GROUP, in one engine run (`logicEarliestOfGroup` says why a
 * per-row answer would stop a successor on a predecessor that is moving with it).
 *
 * Skipped, with the reason in the notice: a summary (its dates are its children's), a locked row
 * (`setCells` leaves it alone anyway — saying so beats a count that does not add up), a row the
 * engine did not schedule.
 *
 * Pure — the plan is a list of writes, a sentence and what became of each row.
 */

import type { Sheet } from "../../model";
import type { DateStr } from "../../model/dates";
import type { ScheduleResult } from "../../engine/schedule/types";
import {
  actualLimitText,
  dragConstraint,
  limitText,
  logicEarliestOfGroup,
  moveWrites,
  proposeMove,
  HAMMOCK_MOVE_REFUSAL,
  SUMMARY_REFUSAL,
  type MoveLimit,
  type MoveProposal,
  type MoveWrite,
} from "../scheduleMove";
import type { DragPlan } from "./dragPreview";

/** What became of one row in a group move. */
export type RowFate =
  /** Moved the full distance asked. */
  | { rowId: string; fate: "moved"; proposal: MoveProposal }
  /** Stopped short (or not moved at all) by a limit — its logic, or the as-of date for an actual. */
  | { rowId: string; fate: "stopped"; by: "logic" | "dataDate" | "today" | "actual"; proposal: MoveProposal; note: string }
  /** Not moved, and why — a summary, a locked row, a row with no schedule. */
  | { rowId: string; fate: "skipped"; why: "summary" | "locked" | "other"; reason: string };

export interface GroupPlan extends DragPlan {
  /** Every row asked about, in the order asked, with what became of it. */
  rows: RowFate[];
  /** The limit in words for each stopped row — drawn beside ITS bar while the drag is held. */
  limitNotes: Map<string, string>;
}

export interface GroupMoveInput {
  sheet: Sheet;
  result: ScheduleResult;
  /** The rows to move — the selection. Duplicates are ignored. */
  rowIds: readonly string[];
  /** Whole days; negative is earlier. A fraction rounds, as a drag's does. */
  days: number;
  nameOf: (rowId: string) => string;
  fmt?: (d: DateStr) => string;
  /** The as-of date for actuals on a sheet with no data date. Defaults to the clock. */
  today?: DateStr;
  /** `logicEarliestOfGroup`, injectable — the Gantt memoises it across a drag's frames. */
  earliestOf?: (sheet: Sheet, rowIds: readonly string[], alsoWritten: readonly MoveWrite[]) => Map<string, MoveLimit>;
}

/** The plan for moving `rowIds` together by `days`. Never null: a group always has something to say. */
export function planGroupMove(input: GroupMoveInput): GroupPlan {
  const { sheet, result, nameOf } = input;
  const fmt = input.fmt ?? ((d: DateStr) => d);
  const days = Math.round(input.days);
  const ids = [...new Set(input.rowIds)];
  // A drag under half a day column, or nothing asked for — not a zero-day row.
  if (!days || ids.length === 0) return { writes: [], text: "It did not move.", tone: "refusal", rows: [], limitNotes: new Map() };

  const locked = new Set<string>((sheet.lockedRows ?? []) as string[]);
  const scheduling = sheet.columns.find((c) => c.system === "scheduling")?.id;
  const rowById = new Map(sheet.rows.map((r) => [r.id as string, r]));
  const fates = new Map<string, RowFate>();
  const movers: string[] = [];
  for (const id of ids) {
    const task = result.tasks.get(id);
    if (locked.has(id)) fates.set(id, { rowId: id, fate: "skipped", why: "locked", reason: "That row is locked." });
    else if (!task) fates.set(id, { rowId: id, fate: "skipped", why: "other", reason: "That row is not scheduled." });
    else if (task.role === "summary") fates.set(id, { rowId: id, fate: "skipped", why: "summary", reason: SUMMARY_REFUSAL });
    else if (task.role === "hammock") fates.set(id, { rowId: id, fate: "skipped", why: "other", reason: HAMMOCK_MOVE_REFUSAL });
    else movers.push(id);
  }

  // The rows whose move can meet a LOGIC limit: unstarted, auto-scheduled, moving earlier. Everything
  // else is proposed first — its writes do not depend on any limit — and those writes are what the
  // group's limits are measured against.
  const limited = (id: string) =>
    days < 0 &&
    result.tasks.get(id)?.status === "notStarted" &&
    String(rowById.get(id)?.cells[scheduling ?? ""] ?? "") !== "manual";
  const proposals = new Map<string, MoveProposal>();
  for (const id of movers) if (!limited(id)) proposals.set(id, proposeMove(sheet, result, id, days, null, input.today));
  const candidates = movers.filter(limited);
  if (candidates.length) {
    const already = [...proposals.values()].flatMap((p) => moveWrites(p));
    const earliest = (input.earliestOf ?? logicEarliestOfGroup)(sheet, candidates, already);
    for (const id of candidates) proposals.set(id, proposeMove(sheet, result, id, days, earliest.get(id) ?? null, input.today));
  }

  const limitNotes = new Map<string, string>();
  for (const id of movers) {
    const p = proposals.get(id)!;
    const limit = p.kind === "noop" || p.kind === "constraint" ? p.limit : undefined;
    const actualLimit = p.kind === "noop" || p.kind === "actual" ? p.actualLimit : undefined;
    if (limit) {
      const note = limitText(limit, nameOf, fmt);
      limitNotes.set(id, note);
      fates.set(id, { rowId: id, fate: "stopped", by: "logic", proposal: p, note });
    } else if (actualLimit) {
      const note = actualLimitText(actualLimit, fmt);
      limitNotes.set(id, note);
      const by = actualLimit.cause === "dataDate" || actualLimit.cause === "today" ? actualLimit.cause : "actual";
      fates.set(id, { rowId: id, fate: "stopped", by, proposal: p, note });
    } else if (p.kind === "noop") {
      fates.set(id, { rowId: id, fate: "skipped", why: "other", reason: p.reason });
    } else {
      fates.set(id, { rowId: id, fate: "moved", proposal: p });
    }
  }

  const rows = ids.map((id) => fates.get(id)!);
  // ⚠ ONE constraint read for every row's writes, as `moveWrites` reads it once for one row.
  const constraint = dragConstraint();
  const writes = rows.flatMap((f) => (f.fate === "skipped" ? [] : moveWrites(f.proposal, constraint)));
  const clean = rows.every((f) => f.fate === "moved");
  return {
    writes,
    text: groupNoticeText(rows, days, nameOf),
    tone: writes.length > 0 && clean ? "info" : "refusal",
    rows,
    limitNotes,
  };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * The one sentence a group move ends with — "Moved 3 tasks 2 days later; 1 stopped at its logic
 * limit (Frame walls); 1 summary skipped — a summary's dates come from its children."
 *
 * ⚠ "Moved N" counts the rows that went the FULL distance. A row stopped short is counted once, as
 * stopped — never as moved as well, or the counts add up to more rows than were selected. A lone
 * row in a clause is named, so the one that did something different can be found.
 */
export function groupNoticeText(rows: readonly RowFate[], days: number, nameOf: (rowId: string) => string): string {
  const named = (list: readonly RowFate[]) => (list.length === 1 && nameOf(list[0]!.rowId) ? ` (${nameOf(list[0]!.rowId)})` : "");
  const moved = rows.filter((f) => f.fate === "moved");
  const stopped = (by: string) => rows.filter((f) => f.fate === "stopped" && f.by === by);
  const skipped = (why: string) => rows.filter((f) => f.fate === "skipped" && f.why === why);
  const n = Math.abs(days);
  const clauses: string[] = [];
  if (moved.length) {
    clauses.push(`Moved ${moved.length} ${plural(moved.length, "task", "tasks")} ${n} ${plural(n, "day", "days")} ${days < 0 ? "earlier" : "later"}`);
  }
  const logic = stopped("logic");
  if (logic.length) clauses.push(`${logic.length} stopped at ${plural(logic.length, "its logic limit", "their logic limits")}${named(logic)}`);
  const dataDate = stopped("dataDate");
  if (dataDate.length) clauses.push(`${dataDate.length} stopped at the data date — an actual date can't be after it${named(dataDate)}`);
  const today = stopped("today");
  if (today.length) clauses.push(`${today.length} stopped at today — an actual date can't be in the future${named(today)}`);
  const actual = stopped("actual");
  if (actual.length) clauses.push(`${actual.length} stopped at ${plural(actual.length, "its own actual dates", "their own actual dates")}${named(actual)}`);
  const summaries = skipped("summary");
  if (summaries.length) clauses.push(`${summaries.length} ${plural(summaries.length, "summary", "summaries")} skipped — a summary's dates come from its children`);
  const locked = skipped("locked");
  if (locked.length) clauses.push(`${locked.length} locked ${plural(locked.length, "row", "rows")} left alone${named(locked)}`);
  const other = skipped("other");
  if (other.length === 1) clauses.push(`${nameOf(other[0]!.rowId) || "1 row"} did not move: ${lowerFirst((other[0] as { reason: string }).reason)}`);
  else if (other.length) clauses.push(`${other.length} rows could not be moved`);
  if (clauses.length === 0) return "It did not move.";
  const said = clauses.join("; ");
  return `${said.charAt(0).toUpperCase()}${said.slice(1)}${/[.!?]$/.test(said) ? "" : "."}`;
}

const lowerFirst = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
