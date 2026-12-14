/**
 * §7.6's levelling — **a proposal, never a rewrite**.
 *
 * > §7.6: *"Levelling never rewrites the schedule. It **produces a proposal**"* —
 * > a list of suggested moves, each individually acceptable or rejectable, and
 * > "the whole accepted set is a single undo step".
 *
 * ⚠⚠ **This is the second real user of `plan.md` invariant 4**, and the one it was
 * written for. `engine/proposal.ts`'s header has said since 2026-07-29 that
 * "levelling and scenario merge are meant to reuse it rather than grow their own";
 * `schedule.setDataDate` got there first only because it moves dates today. The
 * shape below is deliberately `DateProposal`'s, field for field, so a UI that can
 * render one can render the other.
 *
 * ⚠ Pure, and only possible because the engine is (A3). "What would happen if this
 * row moved" means re-running the schedule against a candidate sheet and diffing —
 * no mutation, no clock, no undo entry.
 *
 * ## ⚠⚠ What this deliberately does NOT do
 *
 * **It does not split, stretch or re-rate anything.** §7.6's moves are moves: a row
 * shifts later until its resource is free. Splitting a task across a gap is a
 * different operation with a different undo story, and §7.6 does not ask for it.
 *
 * **It does not touch §7.4's triangle.** Adding people to shorten a task is
 * effort-driven scheduling, which is unbuilt and is not levelling.
 *
 * ## ⚠ Why delay, and why the LAST row rather than the first
 *
 * Given two rows fighting over one person on one day, one of them has to give.
 * The one that gives is chosen by, in order: an explicit priority column if the
 * caller names one, then **most total float first** — the row with slack is the one
 * that can move without costing the project. Ties break on row id, so a proposal is
 * reproducible; a levelling run that suggested different moves each time it was
 * asked would be impossible to review.
 */

import type { Sheet } from "../model";
import type { Resource } from "../model/resource";
import type { AssignmentsByRow } from "../model/assignment";
import { scheduleSheet } from "./bridge";
import { describeCycle } from "./schedule/graph";
import type { ScheduleResult } from "./schedule/types";
import { nonWorkingDaysOf, overAllocations, scheduleLoad, type DayLoad } from "./allocation";
import { toDayIndex, fromDayIndex } from "../model/dates";
import { findSystemColumn } from "../model/column";

/** One suggested move — §7.6's "row, current dates, proposed dates". */
export interface LevellingMove {
  rowId: string;
  /** The row's name, so a proposal reads without a second lookup. */
  name: string;
  before: { start: string; finish: string };
  after: { start: string; finish: string };
  /** Working days the row is delayed. Always positive — levelling only delays. */
  delayDays: number;
  /**
   * §7.6's "the over-allocation being resolved" — named, not implied.
   */
  resolves: {
    resourceId: string;
    /** The resource's name, or `null` where this workspace cannot see it. */
    resourceName: string | null;
    date: string;
    allocated: number;
    available: number;
  };
  /**
   * ⚠ Whether the move stays inside the row's total float. A caller levelling
   * "within float only" keeps just these; one that allowed the finish to move
   * needs to see which moves cost it.
   */
  withinFloat: boolean;
}

export interface LevellingProposal {
  moves: LevellingMove[];
  /** §7.6's "knock-on effect on the project finish". */
  projectFinish: { before: string; after: string; deltaDays: number };
  /**
   * Over-allocated days the proposal could not resolve, named rather than
   * dropped — invariant 8. A levelling run that silently left conflicts behind
   * reads as "your schedule is now level", which is the one thing it must not say
   * when it is false.
   */
  unresolved: DayLoad[];
  /** Set when no proposal could be computed at all. */
  blocked?: string;
}

export interface LevellingOptions {
  /**
   * §7.6's default: "level within float only". `false` lets the project finish
   * move, which §7.6 offers and which must be chosen rather than assumed.
   */
  withinFloatOnly?: boolean;
  /** §7.6's "resources to consider". Empty or absent means all of them. */
  resourceIds?: string[];
  /** §7.6's "date window to level". Inclusive; absent means the whole programme. */
  window?: { from: string; to: string };
  /**
   * §7.6's "priority column to respect". A column id whose value orders rows —
   * LOWER sorts first and is protected; higher-numbered rows move.
   *
   * ⚠ A row with no value in that column is treated as LOWEST priority (moved
   * first), not highest. A blank priority on a levelled programme almost always
   * means nobody has triaged the row, and protecting untriaged work over work
   * somebody explicitly ranked is the wrong default.
   */
  priorityColumnId?: string;
  /**
   * How many passes to attempt. ⚠ Bounded rather than looping to convergence:
   * levelling can chase its own tail (moving A into B's day, then B into A's),
   * and a proposal that never returns is worse than one that says what it could
   * not fix.
   */
  maxPasses?: number;
}

const DEFAULTS = { withinFloatOnly: true, maxPasses: 20 };

/** The row's name — column 0, matching every other surface. */
function nameOf(sheet: Sheet, rowId: string): string {
  const nameCol = sheet.columns[0]?.id;
  const row = sheet.rows.find((r) => String(r.id) === rowId);
  return String((nameCol && row?.cells[nameCol]) || "(unnamed)");
}

/**
 * Which of the rows sharing an over-allocated day should move.
 *
 * ⚠ Returns the row that GIVES, not the row that keeps its dates. See the header
 * for the ordering and why it is deterministic.
 */
export function rowToMove(
  sheet: Sheet,
  result: ScheduleResult,
  rowIds: string[],
  priorityColumnId?: string,
): string | null {
  /**
   * ⚠⚠ **Two separate conditions, and conflating them was a bug.** The first
   * version required two MOVABLE rows, which meant a day with three rows on it
   * where one had started could not be levelled at all — even though the other
   * two were free to separate.
   *
   * - Fewer than two rows on the day → moving anything is pointless. One row
   *   demanding 150% of one person is over-allocated wherever it goes, and
   *   proposing to shift it would be proposing a change that fixes nothing.
   * - No MOVABLE row → nothing to propose. §4.7 gives a started row an actual
   *   start, and levelling a row that is underway proposes rewriting history.
   */
  if (rowIds.length < 2) return null;
  const candidates = rowIds.filter((id) => {
    const t = result.tasks.get(id);
    return t?.status === "notStarted" && t.role !== "hammock";
  });
  if (candidates.length === 0) return null;

  const priorityOf = (id: string): number => {
    if (!priorityColumnId) return 0;
    const row = sheet.rows.find((r) => String(r.id) === id);
    const raw = row?.cells[priorityColumnId];
    const n = typeof raw === "number" ? raw : Number(raw);
    // ⚠ Blank is LOWEST priority — moved first. See `priorityColumnId`.
    return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
  };

  const sorted = [...candidates].sort((a, b) => {
    const pa = priorityOf(a);
    const pb = priorityOf(b);
    if (pa !== pb) return pb - pa; // higher number (or blank) moves first
    // ⚠ Never null: a candidate is unstarted, and only a FINISHED row has no
    // float (2026-10-02). The `?? 0` is for the type, not a reading of blank as 0.
    const fa = result.tasks.get(a)!.totalFloat ?? 0;
    const fb = result.tasks.get(b)!.totalFloat ?? 0;
    if (fa !== fb) return fb - fa; // most float moves first
    return a.localeCompare(b); // reproducible
  });
  return sorted[0];
}

/**
 * What levelling would do — computed, not applied.
 *
 * ⚠ Returns an empty `moves` list rather than an error when nothing is
 * over-allocated. "Nothing to level" is a real and useful answer, and a caller
 * that got nothing back could not tell it from a failure — the rule
 * `proposeDataDate` records.
 */
export function proposeLevelling(
  sheet: Sheet,
  assignments: AssignmentsByRow,
  pool: Resource[],
  options: LevellingOptions = {},
): LevellingProposal {
  const { withinFloatOnly, maxPasses } = { ...DEFAULTS, ...options };
  const before = scheduleSheet(sheet);

  if (!before) {
    return {
      moves: [],
      projectFinish: { before: "", after: "", deltaDays: 0 },
      unresolved: [],
      blocked: "This sheet does not schedule as it stands — fix that before levelling.",
    };
  }
  /**
   * ⚠⚠ **A schedule the engine could not compute is a refusal, not "nothing to level".**
   * `scheduleSheet` turns an engine throw into a result with NO tasks and the reason in
   * `warnings` — a calendar with no working day at all is the one a person can make. Read
   * as a schedule it has no load and no conflicts, so levelling came back with no moves,
   * no unresolved days and a blank finish: "your programme is level" about a programme
   * with no dates. Named here, with the engine's own reason.
   */
  if (before.tasks.size === 0) {
    return {
      moves: [],
      projectFinish: { before: "", after: "", deltaDays: 0 },
      unresolved: [],
      blocked:
        "The schedule could not be computed, so there are no dates to level" +
        (before.warnings.length ? ` — ${before.warnings.join("; ")}.` : "."),
    };
  }
  if (before.cycles.length) {
    return {
      moves: [],
      projectFinish: { before: before.projectFinish, after: before.projectFinish, deltaDays: 0 },
      unresolved: [],
      /**
       * ⚠⚠ **THIS SAID *"The cycle report names them"* AND THERE WAS NO CYCLE REPORT.**
       * No surface, no action, nothing — the same shape as `CostPanel` naming a costing
       * control that did not exist. **The cycles are right here**, so they are named in
       * place rather than the reader being sent somewhere. §4.4 asks for the loop with
       * its relationship types, never a count.
       */
      blocked:
        `The logic contains a cycle, so no dates can be proposed — ${before.cycles.length} found: ` +
        before.cycles.map(describeCycle).join("; "),
    };
  }
  if (!sheet.resourcingEnabled) {
    return {
      moves: [],
      projectFinish: { before: before.projectFinish, after: before.projectFinish, deltaDays: 0 },
      unresolved: [],
      blocked: "Resourcing is not enabled on this project, so there is nothing to level.",
    };
  }

  const constraintCol = findSystemColumn(sheet.columns, "constraint");
  const constraintDateCol = findSystemColumn(sheet.columns, "constraintDate");
  if (!constraintCol || !constraintDateCol) {
    return {
      moves: [],
      projectFinish: { before: before.projectFinish, after: before.projectFinish, deltaDays: 0 },
      unresolved: [],
      blocked:
        "This sheet has no constraint columns, so a delay cannot be expressed. Reopen it to have them added.",
    };
  }

  const inWindow = (date: string) =>
    !options.window || (date >= options.window.from && date <= options.window.to);
  const considered = (resourceId: string) =>
    !options.resourceIds?.length || options.resourceIds.includes(resourceId);

  /** The candidate sheet, mutated across passes. Never returned. */
  let candidate = sheet;
  /** rowId → the delay applied so far, as a Start-No-Earlier-Than date. */
  const moves = new Map<string, LevellingMove>();

  for (let pass = 0; pass < maxPasses; pass++) {
    const result = scheduleSheet(candidate);
    if (!result || result.cycles.length) break;

    // ⛔ `scheduleLoad`, the reader the panel and the load chart share — see there.
    // ⚠ It was `dailyLoad(…, {})`, which loaded weekends: a Saturday "conflict"
    // levelling could see and nothing on screen could.
    const conflicts = overAllocations(scheduleLoad(result, assignments, pool)).filter(
      (c) => considered(c.resourceId) && inWindow(c.date),
    );
    if (conflicts.length === 0) break;

    // ⚠ Earliest conflict first. Resolving the last one first would move a row
    // into a day that is about to be freed anyway, so the proposal would carry
    // moves that its own later passes make unnecessary.
    const conflict = conflicts.sort((a, b) => a.date.localeCompare(b.date))[0];
    const rowId = rowToMove(candidate, result, conflict.rowIds, options.priorityColumnId);
    if (!rowId) break;

    const task = result.tasks.get(rowId)!;
    /**
     * ⚠⚠ **Past the whole conflict RUN, not one day past the conflicting day.**
     * The first version advanced by a single day, which on two five-day rows
     * sharing a person cleared one day of a five-day overlap — so the next pass
     * found the clash again, moved the OTHER row, and the proposal came back
     * carrying two moves for one conflict and a project finish pushed twice as
     * far as it needed. Caught by a test asserting one row gives.
     *
     * The run is the consecutive over-allocated days for this resource starting
     * at the conflict; the row goes to the day after it, which is the earliest
     * day the resource is free.
     */
    let runEnd = toDayIndex(conflict.date);
    const overDays = new Set(
      conflicts.filter((c) => c.resourceId === conflict.resourceId).map((c) => toDayIndex(c.date)),
    );
    /**
     * ⚠ The run HOPS non-working days. Since the load stopped counting weekends,
     * a clash running Thursday to Tuesday is two over-allocated stretches with a
     * weekend between them, and stopping at the Friday would move the row onto a
     * Monday that is still over — one conflict, two passes, two moves' worth of
     * delay. A gap of working days still ends the run; a gap of only non-working
     * days does not.
     *
     * ⚠⚠ **Bounded by the schedule's own count of non-working days, not by a fixed
     * number.** It was `next - runEnd <= 31`, and a shutdown of 32 days or more stopped
     * the walk INSIDE the shutdown: the row was constrained to a shut day, the engine
     * snapped it past the far side where it still clashed, and the proposal came back as
     * two moves, one conflict unresolved and the finish four weeks later than it needed
     * to be. The non-working days the schedule reports are a finite set, so a walk over
     * consecutive ones can never take more steps than the set holds — the bound always
     * terminates and can never fall inside a real shutdown, however long.
     * A calendar with NO working day never gets here: the engine cannot schedule it,
     * and the refusal above names that.
     */
    const nonWorking = nonWorkingDaysOf(result);
    for (;;) {
      let next = runEnd + 1;
      while (nonWorking.has(next) && next - runEnd <= nonWorking.size) next++;
      if (!overDays.has(next)) break;
      runEnd = next;
    }

    const nextDay = fromDayIndex(runEnd + 1);
    // ⚠⚠ Was `toDayIndex(nextDay) - toDayIndex(task.start)` — `nextDay` was an
    // index one line earlier, stringified and immediately re-parsed, and
    // `task.start` is the engine's own output. The FOURTH no-op round trip.
    const delayDays = runEnd + 1 - task.startDay;
    if (delayDays <= 0) break;

    // ⚠ A row with NO float (finished — never a candidate) is never within it.
    const withinFloat = task.totalFloat !== null && delayDays <= task.totalFloat;
    if (withinFloatOnly && !withinFloat) {
      // ⚠ Cannot move this row without costing the project finish, and the caller
      // asked not to. Leave the conflict unresolved and stop rather than silently
      // widening the remit — §7.6 makes "allow the finish to move" a CHOICE.
      break;
    }

    candidate = {
      ...candidate,
      rows: candidate.rows.map((r) =>
        String(r.id) === rowId
          ? {
              ...r,
              cells: {
                ...r.cells,
                [constraintCol.id]: "startNoEarlierThan",
                [constraintDateCol.id]: nextDay,
              },
            }
          : r,
      ),
    };

    const resource = pool.find((p) => p.id === conflict.resourceId) ?? null;
    // ⚠ A row moved twice keeps ONE move, updated — a proposal listing the same
    // row three times is three checkboxes for one decision.
    const existing = moves.get(rowId);
    moves.set(rowId, {
      rowId,
      name: nameOf(sheet, rowId),
      before: existing?.before ?? { start: task.start, finish: task.finish },
      after: { start: nextDay, finish: nextDay },
      delayDays: (existing?.delayDays ?? 0) + delayDays,
      resolves: {
        resourceId: conflict.resourceId,
        resourceName: resource?.name ?? null,
        date: conflict.date,
        allocated: conflict.allocated,
        available: conflict.available,
      },
      withinFloat,
    });
  }

  const after = scheduleSheet(candidate);
  // Fill in each move's real proposed dates from the settled candidate, rather
  // than from the constraint date — the engine may push a row further than the
  // constraint asked, and the proposal must state what would actually happen.
  const settled = [...moves.values()].map((m) => {
    const t = after?.tasks.get(m.rowId);
    return t ? { ...m, after: { start: t.start, finish: t.finish } } : m;
  });

  const unresolved = after
    ? overAllocations(scheduleLoad(after, assignments, pool)).filter(
        (c) => considered(c.resourceId) && inWindow(c.date),
      )
    : [];

  return {
    moves: settled.sort((a, b) => b.delayDays - a.delayDays),
    projectFinish: {
      before: before.projectFinish,
      after: after?.projectFinish ?? before.projectFinish,
      // ⚠ The engine's own indices, not a re-parse of its own output.
      deltaDays: after ? after.projectFinishDay - before.projectFinishDay : 0,
    },
    unresolved,
  };
}

/**
 * Apply an accepted subset — §7.6's "each move is individually acceptable".
 *
 * ⚠⚠ **Returns a new sheet; applies nothing.** The caller commits it, so the
 * whole accepted set lands as ONE undo step, which §7.6 requires outright. A
 * helper that committed per move would put N entries on the undo stack and N
 * diffs on the wire for one decision.
 *
 * ⚠ Accepting a SUBSET does not re-run levelling. §7.6 says accepting a subset
 * "recomputes the remainder and re-proposes" — that is the caller asking for a
 * fresh `proposeLevelling` against the returned sheet, not something this can do
 * on its own, because the remainder depends on what the person accepted.
 */
export function applyLevelling(
  sheet: Sheet,
  moves: LevellingMove[],
  acceptedRowIds: string[],
): Sheet {
  const accepted = new Set(acceptedRowIds);
  const byRow = new Map(moves.filter((m) => accepted.has(m.rowId)).map((m) => [m.rowId, m]));
  if (byRow.size === 0) return sheet;

  const constraintCol = findSystemColumn(sheet.columns, "constraint");
  const constraintDateCol = findSystemColumn(sheet.columns, "constraintDate");
  if (!constraintCol || !constraintDateCol) return sheet;

  return {
    ...sheet,
    rows: sheet.rows.map((r) => {
      const move = byRow.get(String(r.id));
      if (!move) return r;
      return {
        ...r,
        cells: {
          ...r.cells,
          [constraintCol.id]: "startNoEarlierThan",
          [constraintDateCol.id]: move.after.start,
        },
      };
    }),
  };
}
