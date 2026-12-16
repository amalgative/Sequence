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
 *
 * ## ⚠⚠ What levelling never moves (0.6.6, "Levelling you approve")
 *
 * - **A row that has started** — §4.7 gives it an actual start; moving it rewrites history.
 * - **An occurrence of a recurring task** (0.6.5). Each occurrence is held on the date its
 *   pattern gave it by a Start No Earlier Than constraint, and that date IS the occurrence's date
 *   (`model/recurrence.ts`'s `occurrencesOf` reads it back). Levelling expresses a delay as a
 *   Start No Earlier Than, so moving one would re-date it off its pattern — and the next edit of
 *   the pattern re-dates every not-started occurrence, silently undoing the levelling. So an
 *   occurrence keeps its date, still COUNTS as load (it is real work), and the other tasks on the
 *   day move around it; where nothing else can, the day is reported with that reason.
 * - **A row with a constraint somebody set** other than Start No Earlier Than (must start on,
 *   finish no later than, as late as possible…). Levelling writes its delay into the constraint
 *   column, so moving such a row would overwrite a commitment with a different one. A Start No
 *   Earlier Than is only ever moved LATER, which keeps what it said.
 *
 * ## ⚠ One conflict it cannot fix does not stop the rest
 *
 * Until 0.6.6 the first unresolvable day ended the run, so one task that had started on the
 * first Monday left every later clash in the programme untouched and reported "unresolved"
 * with no reason. Each unresolvable day is now set aside WITH ITS REASON and levelling carries
 * on to the next — `unresolved` says, day by day, why.
 */

import type { Sheet } from "../model";
import type { Resource } from "../model/resource";
import type { AssignmentsByRow } from "../model/assignment";
import { calendarsFor, peopleCalendarsOf, reusingScheduler, rowCalendarResolver, scheduleSheet, sheetToScheduleInput, type RowCalendarResolver } from "./bridge";
import { schedule, type ScheduleReuseCache } from "./schedule/schedule";
import type { ScheduleInput, TaskInput } from "./schedule/types";
import { describeCycle } from "./schedule/graph";
import type { ScheduleResult } from "./schedule/types";
import { nonWorkingDaysOf, overAllocations, scheduleLoad, type DayLoad } from "./allocation";
import { toDayIndex, fromDayIndex } from "../model/dates";
import { findSystemColumn } from "../model/column";
import { CONSTRAINT_LABELS, type ConstraintType } from "../model/sheet";
import { occurrenceRowIds } from "../model/recurrence";
import { compileCalendars, type WorkingCalendar } from "./calendar/calendar";

/** One suggested move — §7.6's "row, current dates, proposed dates". */
export interface LevellingMove {
  rowId: string;
  /** The row's name, so a proposal reads without a second lookup. */
  name: string;
  before: { start: string; finish: string };
  after: { start: string; finish: string };
  /**
   * Days from the row's start to the day after the conflict it was moved clear of — the figure
   * the move was decided on, summed over every pass that moved the row. ⚠ Counted in CALENDAR
   * days to that day, which is not the working-day delay a person reads: `delayWorkingDays` is.
   */
  delayDays: number;
  /**
   * Working days the row starts later, on the row's OWN calendar (§4.1's row → people → project),
   * from where it starts now to where the proposal settles it. ⚠ What the review shows.
   */
  delayWorkingDays: number;
  /** The row's total float before levelling, in working days — `null` only where the engine gives none. */
  floatBefore: number | null;
  /**
   * Working days (project calendar) the PROJECT finish moves if this move alone were applied.
   * 0 for a move that fits inside float.
   */
  finishImpactDays: number;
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

/**
 * Why an over-allocated day was left as it is.
 *
 * - `alone` — one task, needing more than the person has on its own: moving it fixes nothing.
 * - `started`, `occurrence`, `constrained`, `notSelected` — every task on the day that could
 *   give is one levelling does not move (see the header), or is outside the tasks chosen.
 * - `pinned` — a mix of the four above.
 * - `float` — a move exists, but it costs the finish and the finish is being kept.
 * - `limit` — levelling stopped at its move limit before reaching the day.
 * - `rejected` — (a selection only) the person left out the move that resolves it.
 */
export type UnresolvedReason =
  | "alone"
  | "started"
  | "occurrence"
  | "constrained"
  | "notSelected"
  | "pinned"
  | "float"
  | "limit"
  | "rejected";

/** An over-allocated day the proposal leaves in place, and why — in words, naming who and what. */
export interface UnresolvedDay extends DayLoad {
  reason: UnresolvedReason;
  why: string;
}

export interface LevellingProposal {
  moves: LevellingMove[];
  /**
   * §7.6's "knock-on effect on the project finish". `deltaDays` is calendar days (the finish
   * dates' difference); `deltaWorkingDays` is working days on the project calendar.
   */
  projectFinish: { before: string; after: string; deltaDays: number; deltaWorkingDays: number };
  /**
   * Over-allocated days the proposal could not resolve, named rather than
   * dropped — invariant 8. A levelling run that silently left conflicts behind
   * reads as "your schedule is now level", which is the one thing it must not say
   * when it is false. Each carries its reason.
   */
  unresolved: UnresolvedDay[];
  /** Set when no proposal could be computed at all. */
  blocked?: string;
  /**
   * A short fingerprint of the moves — which rows, from where, to where. `schedule.levelApply`
   * takes it back and refuses when a fresh proposal no longer matches, so a person never applies
   * moves different from the ones they reviewed.
   */
  basis: string;
}

export interface LevellingOptions {
  /**
   * §7.6's default: "level within float only". `false` lets the project finish
   * move, which §7.6 offers and which must be chosen rather than assumed.
   */
  withinFloatOnly?: boolean;
  /** §7.6's "resources to consider". Empty or absent means all of them. */
  resourceIds?: string[];
  /**
   * The only rows that may move — "Level selected tasks". Empty or absent means any row.
   * ⚠ A day is considered only when at least one of these rows is booked on it; the other rows
   * on it still count as load, and keep their dates.
   */
  rowIds?: string[];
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
   * How many moves to make. ⚠ Bounded rather than looping to convergence:
   * levelling can chase its own tail (moving A into B's day, then B into A's),
   * and a proposal that never returns is worse than one that says what it could
   * not fix.
   */
  maxPasses?: number;
}

const DEFAULTS = { withinFloatOnly: true, maxPasses: 20 };

/**
 * The defaulted options. ⚠⚠ **An option given as `undefined` is ABSENT, not a value.** A plain
 * `{ ...DEFAULTS, ...options }` lets `{ withinFloatOnly: undefined }` overwrite the default, and
 * `schedule.levelPropose` builds exactly that object when its caller omits the param — so an
 * omitted "within float only" (documented default: true) read as falsy, and the proposal let the
 * project finish move. Found 2026-10-21.
 */
function defaulted(options: LevellingOptions): { withinFloatOnly: boolean; maxPasses: number } {
  return {
    withinFloatOnly: options.withinFloatOnly ?? DEFAULTS.withinFloatOnly,
    maxPasses: options.maxPasses ?? DEFAULTS.maxPasses,
  };
}

/**
 * The schedule levelling starts from — the sheet as it stands — remembered for the last two sheets
 * (0.6.6 performance pass). A proposal, the review's every tick and the Apply after it all start from
 * the same sheet, and each ran the full engine for it again (~65 ms on a 6,700-row programme).
 * ⚠ `reusingScheduler`'s own rule: an answer is reused only for a sheet whose every field the engine
 * reads is the very same object.
 */
const scheduleBefore = reusingScheduler(2);

/**
 * The last proposal, and exactly what it was made from (0.6.6 performance pass). `proposeLevelling`
 * is a pure function of the sheet, the assignments, the pool and the options, so the same four give
 * the same proposal — and the review's Apply asks for exactly the proposal it was shown
 * (`schedule.levelApply` makes it again to check the moves did not change), which ran the whole
 * levelling a second time (~3.5 s on a 6,700-row programme) to find the answer it already had.
 * ⚠ By IDENTITY: an edit makes a new sheet, and a new sheet is levelled afresh.
 * ⚠ The proposal is handed back as it was, the same object: nothing writes into a proposal.
 * ⚠ One per sheet, held by the sheet (`WeakMap`): a schedule closed is a proposal let go.
 */
const lastProposal = new WeakMap<Sheet, { assignments: AssignmentsByRow; pool: Resource[]; key: string; proposal: LevellingProposal }>();

/** The options as `proposeLevelling` reads them, as text — `undefined` kept apart from absent-and-defaulted. */
function optionsKey(options: LevellingOptions): string {
  const { withinFloatOnly, maxPasses } = defaulted(options);
  return JSON.stringify(
    [withinFloatOnly, maxPasses, options.resourceIds, options.rowIds, options.window, options.priorityColumnId],
    (_k, v: unknown) => (v === undefined ? "\u0000undefined" : v),
  );
}

/** The row's name — column 0, matching every other surface. */
function nameOf(sheet: Sheet, rowId: string, rowById?: ReadonlyMap<string, Sheet["rows"][number]>): string {
  const nameCol = sheet.columns[0]?.id;
  const row = rowById ? rowById.get(rowId) : sheet.rows.find((r) => String(r.id) === rowId);
  return String((nameCol && row?.cells[nameCol]) || "(unnamed)");
}

/** Why a row on a conflicting day is not one levelling will move. */
export type HeldReason = "started" | "occurrence" | "constrained" | "notSelected";

/** Constraints a delay can be written over without changing what they said. */
const MOVABLE_CONSTRAINTS = new Set<string>(["", "asap", "startNoEarlierThan"]);

/**
 * The rows levelling keeps where they are whatever the day looks like — occurrences of a recurring
 * task and rows with a constraint somebody set. See the header. `started` is not here: it is a
 * property of the SCHEDULE, read per pass from the result.
 */
export function heldRows(sheet: Sheet): Map<string, { reason: "occurrence" | "constrained"; detail?: string }> {
  const out = new Map<string, { reason: "occurrence" | "constrained"; detail?: string }>();
  for (const id of occurrenceRowIds(sheet)) out.set(id, { reason: "occurrence" });
  const constraintCol = findSystemColumn(sheet.columns, "constraint");
  if (!constraintCol) return out;
  for (const r of sheet.rows) {
    const id = String(r.id);
    if (out.has(id)) continue;
    const raw = r.cells[constraintCol.id];
    const type = typeof raw === "string" ? raw : raw == null ? "" : String(raw);
    if (MOVABLE_CONSTRAINTS.has(type)) continue;
    out.set(id, { reason: "constrained", detail: (CONSTRAINT_LABELS as Record<string, string>)[type as ConstraintType] ?? type });
  }
  return out;
}

/**
 * The rows sharing an over-allocated day that may give, best first — and the ones that may not,
 * each with its reason.
 */
export function rankRowsToMove(
  sheet: Sheet,
  result: ScheduleResult,
  rowIds: string[],
  priorityColumnId?: string,
  held: ReadonlyMap<string, { reason: "occurrence" | "constrained"; detail?: string }> = new Map(),
  movable: ReadonlySet<string> | null = null,
): { ranked: string[]; excluded: { rowId: string; reason: HeldReason; detail?: string }[] } {
  const excluded: { rowId: string; reason: HeldReason; detail?: string }[] = [];
  const candidates = rowIds.filter((id) => {
    // §4.7 gives a started row an actual start, and levelling it proposes rewriting history.
    // §4.11 hammocks derive their span from endpoints and never move directly.
    const t = result.tasks.get(id);
    if (t?.status !== "notStarted" || t?.role === "hammock") {
      excluded.push({ rowId: id, reason: "started" });
      return false;
    }
    const h = held.get(id);
    if (h) {
      excluded.push({ rowId: id, reason: h.reason, ...(h.detail ? { detail: h.detail } : {}) });
      return false;
    }
    if (movable && !movable.has(id)) {
      excluded.push({ rowId: id, reason: "notSelected" });
      return false;
    }
    return true;
  });

  const priorityOf = (id: string): number => {
    if (!priorityColumnId) return 0;
    const row = sheet.rows.find((r) => String(r.id) === id);
    const raw = row?.cells[priorityColumnId];
    const n = typeof raw === "number" ? raw : Number(raw);
    // ⚠ Blank is LOWEST priority — moved first. See `priorityColumnId`.
    return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
  };

  const ranked = [...candidates].sort((a, b) => {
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
  return { ranked, excluded };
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
  /**
   * The day is one the person is OFF by their own calendar (§4.1, 0.6.5). Then even a LONE row is
   * worth moving: the day has no capacity at all, and the same row a day later fits. The "fewer than
   * two" rule below is about a row too big for anyone's day, which this is not.
   */
  dayOff = false,
  held?: ReadonlyMap<string, { reason: "occurrence" | "constrained"; detail?: string }>,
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
  if (rowIds.length < 2 && !dayOff) return null;
  return rankRowsToMove(sheet, result, rowIds, priorityColumnId, held).ranked[0] ?? null;
}

/**
 * Working days between two days on a row's own calendar, or the project's — `null` when it cannot
 * be said (a calendar the engine itself would refuse). Compiled once and widened only on demand.
 */
function workingDayCounter(sheet: Sheet) {
  let resolver: RowCalendarResolver | null = null;
  try {
    resolver = rowCalendarResolver(sheet);
  } catch {
    resolver = null;
  }
  let compiled: Map<string, WorkingCalendar> | null = null;
  let lo = 0;
  let hi = -1;
  const calendar = (id: string, a: number, b: number): WorkingCalendar | null => {
    if (!resolver) return null;
    if (!compiled || a < lo || b > hi) {
      lo = Math.min(a, compiled ? lo : a) - 7;
      hi = Math.max(b, compiled ? hi : b) + 366;
      compiled = compileCalendars(resolver.defs, lo, hi);
    }
    return compiled.get(id) ?? null;
  };
  /** Working days in `[a, b]` inclusive. */
  const count = (id: string | null, a: number, b: number): number | null => {
    if (b < a) return 0;
    if (!id) return null;
    try {
      return calendar(id, a, b)?.countWorkingDays(a, b) ?? null;
    } catch {
      return null;
    }
  };
  const rowCalendarId = (rowId: string): string | null => {
    const row = sheet.rows.find((r) => String(r.id) === rowId);
    return resolver && row ? resolver.idOf(row) : null;
  };
  const projectId = resolver?.defs[0]?.id ?? null;
  return {
    /** Working days in `[a, b]` on the row's own calendar. */
    row: (rowId: string, a: number, b: number) => count(rowCalendarId(rowId), a, b),
    /** Signed working days the project finish moves from `before` to `after` (project calendar). */
    finishShift: (before: number, after: number): number | null => {
      if (after === before) return 0;
      const n = after > before ? count(projectId, before + 1, after) : count(projectId, after + 1, before);
      return n === null ? null : after > before ? n : -n;
    },
  };
}

/** `fnv1a` over the moves, as eight hex digits — see `LevellingProposal.basis`. */
export function levellingBasis(moves: readonly Pick<LevellingMove, "rowId" | "before" | "after">[]): string {
  const text = [...moves]
    .map((m) => `${m.rowId}:${m.before.start}>${m.after.start}`)
    .sort()
    .join("|");
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Whether an over-allocated day is one this request is about — §7.6's resources, window and rows. */
function scopeOf(options: LevellingOptions) {
  const inWindow = (date: string) =>
    !options.window || (date >= options.window.from && date <= options.window.to);
  const considered = (resourceId: string) =>
    !options.resourceIds?.length || options.resourceIds.includes(resourceId);
  const movable = options.rowIds?.length ? new Set(options.rowIds) : null;
  const touchesMovable = (c: DayLoad) => !movable || c.rowIds.some((id) => movable.has(id));
  return {
    movable,
    inScope: (c: DayLoad) => considered(c.resourceId) && inWindow(c.date) && touchesMovable(c),
  };
}

const days = (n: number) => `${n} working day${n === 1 ? "" : "s"}`;
const quote = (s: string) => `“${s}”`;
/** "3 days of float", "no float" — a negative float is none to spend. */
const floatWords = (f: number | null) => (f === null || f <= 0 ? "no float" : `${f} day${f === 1 ? "" : "s"} of float`);

/** The words for a day where nothing could give. */
function heldSentence(
  sheet: Sheet,
  resource: string,
  excluded: { rowId: string; reason: HeldReason; detail?: string }[],
  rowById?: ReadonlyMap<string, Sheet["rows"][number]>,
): { reason: UnresolvedReason; why: string } {
  const clause = (e: { rowId: string; reason: HeldReason; detail?: string }) => {
    const n = quote(nameOf(sheet, e.rowId, rowById));
    switch (e.reason) {
      case "started":
        return `${n} has started`;
      case "occurrence":
        return `${n} is an occurrence of a recurring task, which keeps its date`;
      case "constrained":
        return `${n} has a constraint somebody set (${e.detail ?? "a constraint"}), which levelling does not overwrite`;
      case "notSelected":
        return `${n} is not one of the tasks you chose to level`;
    }
  };
  const kinds = new Set(excluded.map((e) => e.reason));
  return {
    reason: kinds.size === 1 ? [...kinds][0]! : "pinned",
    why: `None of the tasks booked on ${resource} that day can move: ${excluded.map(clause).join("; ")}.`,
  };
}

/** A proposal that could not be computed — the same shape, with the reason. */
function refused(blocked: string, finish = ""): LevellingProposal {
  return {
    moves: [],
    projectFinish: { before: finish, after: finish, deltaDays: 0, deltaWorkingDays: 0 },
    unresolved: [],
    blocked,
    basis: levellingBasis([]),
  };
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
  const key = optionsKey(options);
  const last = lastProposal.get(sheet);
  if (last && last.assignments === assignments && last.pool === pool && last.key === key) return last.proposal;
  const proposal = levelFresh(sheet, assignments, pool, options);
  lastProposal.set(sheet, { assignments, pool, key, proposal });
  return proposal;
}

function levelFresh(sheet: Sheet, assignments: AssignmentsByRow, pool: Resource[], options: LevellingOptions): LevellingProposal {
  const { withinFloatOnly, maxPasses } = defaulted(options);
  const before = scheduleBefore(sheet);
  // §4.1 / §7.1 — each person's own calendar is their capacity: a day off has none. Levelling only
  // moves constraints, never calendars, so one reading serves every pass.
  const people = peopleCalendarsOf(sheet);

  if (!before) {
    return refused("This sheet does not schedule as it stands — fix that before levelling.");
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
    return refused(
      "The schedule could not be computed, so there are no dates to level" +
        (before.warnings.length ? ` — ${before.warnings.join("; ")}.` : "."),
    );
  }
  if (before.cycles.length) {
    /**
     * ⚠⚠ **THIS SAID *"The cycle report names them"* AND THERE WAS NO CYCLE REPORT.**
     * No surface, no action, nothing — the same shape as `CostPanel` naming a costing
     * control that did not exist. **The cycles are right here**, so they are named in
     * place rather than the reader being sent somewhere. §4.4 asks for the loop with
     * its relationship types, never a count.
     */
    return refused(
      `The logic contains a cycle, so no dates can be proposed — ${before.cycles.length} found: ` +
        before.cycles.map(describeCycle).join("; "),
      before.projectFinish,
    );
  }
  if (!sheet.resourcingEnabled) {
    return refused("Resourcing is not enabled on this project, so there is nothing to level.", before.projectFinish);
  }

  const constraintCol = findSystemColumn(sheet.columns, "constraint");
  const constraintDateCol = findSystemColumn(sheet.columns, "constraintDate");
  if (!constraintCol || !constraintDateCol) {
    return refused(
      "This sheet has no constraint columns, so a delay cannot be expressed. Reopen it to have them added.",
      before.projectFinish,
    );
  }

  const rowById = new Map(sheet.rows.map((r) => [String(r.id), r]));
  const { inScope, movable } = scopeOf(options);
  const held = heldRows(sheet);
  const counter = workingDayCounter(sheet);
  const resourceById = new Map(pool.map((p) => [String(p.id), p.name]));
  const resourceName = (id: string) => resourceById.get(id) ?? null;
  const resourceWords = (id: string) => resourceName(id) ?? "an unknown resource";

  let baseInput: ScheduleInput | null = null;
  try {
    if (sheet.scheduleEnabled && sheet.rows.length > 0) {
      baseInput = sheetToScheduleInput(sheet, calendarsFor(sheet));
    }
  } catch {
    baseInput = null;
  }
  const reuseCache: ScheduleReuseCache = {};
  const taskIdxById = baseInput ? new Map(baseInput.tasks.map((t, idx) => [t.id, idx])) : null;
  const workingTasks: TaskInput[] | null = baseInput ? baseInput.tasks.map((t) => ({ ...t })) : null;

  // Connected-component index for fast incremental single-component rescheduling on large programmes.
  const compPlan = (() => {
    if (!baseInput || !workingTasks || !taskIdxById || baseInput.hourPrecision || baseInput.imposedFinish || baseInput.tasks.length < 2) {
      return null;
    }
    const n = baseInput.tasks.length;
    const parent = new Int32Array(n);
    for (let i = 0; i < n; i++) parent[i] = i;
    const find = (x: number): number => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]!]!;
        x = parent[x]!;
      }
      return x;
    };
    const unite = (a: number, b: number | undefined) => {
      if (b === undefined) return;
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };
    for (let i = 0; i < n; i++) {
      const t = baseInput.tasks[i]!;
      if (t.parentId) unite(i, taskIdxById.get(t.parentId));
      for (const p of t.predecessors ?? []) {
        if (!p.fromSheetId) unite(i, taskIdxById.get(p.from));
      }
      if (t.hammock) {
        unite(i, taskIdxById.get(t.hammock.start.rowId));
        unite(i, taskIdxById.get(t.hammock.finish.rowId));
      }
    }
    const groups = new Map<number, number[]>();
    const cidOfTask = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const r = find(i);
      let g = groups.get(r);
      if (!g) {
        g = [];
        groups.set(r, g);
      }
      g.push(i);
    }
    if (groups.size < 2) return null;
    const compIndices: number[][] = [];
    const compLiveTasks: TaskInput[][] = [];
    const compBaseTasks: TaskInput[][] = [];
    const compCaches: ScheduleReuseCache[] = [];
    const compInitialFinish: string[] = [];
    const compLiveFinish: string[] = [];
    const rootToCid = new Map<number, number>();
    for (const [root, idxs] of groups) {
      const cid = compIndices.length;
      rootToCid.set(root, cid);
      compIndices.push(idxs);
      compLiveTasks.push(idxs.map((idx) => workingTasks[idx]!));
      compBaseTasks.push(idxs.map((idx) => baseInput.tasks[idx]!));
      compCaches.push({});
      let maxF = "";
      for (const idx of idxs) {
        cidOfTask[idx] = cid;
        const f = before.tasks.get(baseInput.tasks[idx]!.id)?.finish ?? "";
        if (f > maxF) maxF = f;
      }
      compInitialFinish.push(maxF);
      compLiveFinish.push(maxF);
    }
    const top2Of = (finishes: readonly string[]) => {
      let t1Cid = -1;
      let t1Date = "";
      let t2Cid = -1;
      let t2Date = "";
      for (let cid = 0; cid < finishes.length; cid++) {
        const d = finishes[cid]!;
        if (!d) continue;
        if (d > t1Date) {
          t2Cid = t1Cid;
          t2Date = t1Date;
          t1Cid = cid;
          t1Date = d;
        } else if (d > t2Date) {
          t2Cid = cid;
          t2Date = d;
        }
      }
      return { t1Cid, t1Date, t2Cid, t2Date };
    };
    const initialTop = top2Of(compInitialFinish);
    let liveTop = { ...initialTop };
    const syncCal = (cache: ScheduleReuseCache) => {
      if (reuseCache.calendars) {
        cache.calendars = reuseCache.calendars;
        cache.calFrom = reuseCache.calFrom;
        cache.calTo = reuseCache.calTo;
      }
    };
    const captureCal = (cache: ScheduleReuseCache) => {
      if (cache.calendars && (!reuseCache.calendars || (cache.calTo ?? -1) > (reuseCache.calTo ?? -1))) {
        reuseCache.calendars = cache.calendars;
        reuseCache.calFrom = cache.calFrom;
        reuseCache.calTo = cache.calTo;
      }
    };
    return {
      cidOfTask,
      compIndices,
      compLiveTasks,
      compBaseTasks,
      compCaches,
      compLiveFinish,
      initialOtherFinish: (cid: number) => (cid === initialTop.t1Cid ? initialTop.t2Date : initialTop.t1Date),
      liveOtherFinish: (cid: number) => (cid === liveTop.t1Cid ? liveTop.t2Date : liveTop.t1Date),
      recordLiveFinish: (cid: number, finish: string) => {
        if (!finish || finish <= compLiveFinish[cid]!) return;
        compLiveFinish[cid] = finish;
        if (cid === liveTop.t1Cid) {
          liveTop.t1Date = finish;
        } else if (finish > liveTop.t1Date) {
          liveTop = { t1Cid: cid, t1Date: finish, t2Cid: liveTop.t1Cid, t2Date: liveTop.t1Date };
        } else if (cid === liveTop.t2Cid || finish > liveTop.t2Date) {
          liveTop.t2Cid = cid;
          liveTop.t2Date = finish;
        }
      },
      syncCal,
      captureCal,
    };
  })();

  /** Current schedule result, advanced in-memory via `ScheduleReuseCache` without re-parsing rows or rebuilding the DAG. */
  let candidate = sheet;
  let result: ScheduleResult | null = before;
  /** rowId → the delay applied so far, as a Start-No-Earlier-Than date. */
  const moves = new Map<string, LevellingMove>();
  /**
   * Days set aside with their reason. ⚠ Keyed by the day AND the rows on it: a later move that
   * changes who is booked there makes it a different conflict, looked at again.
   */
  const setAside = new Map<string, { reason: UnresolvedReason; why: string }>();
  const keyOf = (c: DayLoad) => `${c.resourceId}|${c.date}|${[...c.rowIds].sort().join(",")}`;
  let movesMade = 0;
  let stoppedAtLimit = false;

  /**
   * ⚠⚠ **What one schedule says, read ONCE for that schedule** (0.6.6 performance pass). The loop
   * below goes round once per move AND once per day it sets aside, and only a move changes the
   * schedule — but every turn read the whole load again (`scheduleLoad`), its non-working days and
   * each conflict's key: a turn that only set a day aside re-read, in full, a schedule that had not
   * changed (~40 ms a time on a 6,700-row programme), as many times as there were days to set aside.
   * Each reading is a pure function of the schedule (and the assignments, pool and people, which
   * levelling never changes), so a reading kept for the same schedule object is the same reading.
   */
  let readFor: ScheduleResult | null = null;
  let conflicts: DayLoad[] = [];
  /** `conflicts` in date order — a STABLE sort, so ties keep `conflicts`' order, as sorting each turn's open days did. */
  let byDate: DayLoad[] = [];
  let keys = new Map<DayLoad, string>();
  let nonWorking: ReadonlySet<number> = new Set();
  const overDaysOf = new Map<string, Set<number>>();
  const read = (r: ScheduleResult) => {
    if (r === readFor) return;
    readFor = r;
    // ⛔ `scheduleLoad`, the reader the panel and the load chart share — see there.
    // ⚠ It was `dailyLoad(…, {})`, which loaded weekends: a Saturday "conflict"
    // levelling could see and nothing on screen could.
    conflicts = overAllocations(scheduleLoad(r, assignments, pool, people)).filter(inScope);
    keys = new Map(conflicts.map((c) => [c, keyOf(c)]));
    byDate = [...conflicts].sort((a, b) => a.date.localeCompare(b.date));
    nonWorking = nonWorkingDaysOf(r);
    overDaysOf.clear();
  };

  for (;;) {
    if (!result) break;
    // ⚠ Read BEFORE the cycle check, so the loop never ends on a schedule it has not read: the
    // unresolved days below are `conflicts` as they stand. (A schedule with a cycle has no tasks, so
    // no load — exactly what reading it afterwards gave.)
    read(result);
    if (result.cycles.length) break;

    // ⚠ Earliest conflict first. Resolving the last one first would move a row
    // into a day that is about to be freed anyway, so the proposal would carry
    // moves that its own later passes make unnecessary.
    const conflict = byDate.find((c) => !setAside.has(keys.get(c)!));
    if (!conflict) break;
    if (movesMade >= maxPasses) {
      stoppedAtLimit = true;
      break;
    }
    const dayOff = people?.works(conflict.resourceId, toDayIndex(conflict.date)) === false;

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
    let overDays = overDaysOf.get(conflict.resourceId);
    if (!overDays) {
      overDays = new Set(conflicts.filter((c) => c.resourceId === conflict.resourceId).map((c) => toDayIndex(c.date)));
      overDaysOf.set(conflict.resourceId, overDays);
    }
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
    const shut = nonWorking;
    for (;;) {
      let next = runEnd + 1;
      while (shut.has(next) && next - runEnd <= shut.size) next++;
      if (!overDays.has(next)) break;
      runEnd = next;
    }
    const nextDay = fromDayIndex(runEnd + 1);

    const conflictRowsKey = [...conflict.rowIds].sort().join(",");
    const setAsideRun = (why: { reason: UnresolvedReason; why: string }) => {
      // Every day of the run with the same rows on it has the same answer.
      for (const c of conflicts) {
        if (c.resourceId !== conflict.resourceId) continue;
        if (c.rowIds.length !== conflict.rowIds.length) continue;
        const d = toDayIndex(c.date);
        if (d < toDayIndex(conflict.date) || d > runEnd) continue;
        if ([...c.rowIds].sort().join(",") !== conflictRowsKey) continue;
        setAside.set(keys.get(c)!, why);
      }
      setAside.set(keys.get(conflict)!, why);
    };

    if (conflict.rowIds.length < 2 && !dayOff) {
      setAsideRun({
        reason: "alone",
        why:
          `Only ${quote(nameOf(sheet, conflict.rowIds[0] ?? "", rowById))} needs ${resourceWords(conflict.resourceId)} that day, ` +
          `and it asks for ${Math.round(conflict.allocated)}% of ${Math.round(conflict.available)}% on its own — ` +
          `moving it would not help. Lower its units or add capacity.`,
      });
      continue;
    }

    const { ranked, excluded } = rankRowsToMove(candidate, result, conflict.rowIds, options.priorityColumnId, held, movable);
    if (ranked.length === 0) {
      setAsideRun(heldSentence(sheet, resourceWords(conflict.resourceId), excluded, rowById));
      continue;
    }

    /**
     * ⚠ The rows that may give are tried in order, and the first whose move fits is the one that
     * moves. With "within float only", a row whose move would cost the finish is passed over for
     * the next rather than ending the attempt — until none fits, and then the day is set aside
     * with the cost named.
     */
    let chosen: { rowId: string; delayDays: number; withinFloat: boolean } | null = null;
    let firstTooFar: { rowId: string; working: number; float: number | null } | null = null;
    for (const rowId of ranked) {
      const task = result.tasks.get(rowId)!;
      // ⚠⚠ Was `toDayIndex(nextDay) - toDayIndex(task.start)` — `nextDay` was an
      // index one line earlier, stringified and immediately re-parsed, and
      // `task.start` is the engine's own output. The FOURTH no-op round trip.
      const delayDays = runEnd + 1 - task.startDay;
      if (delayDays <= 0) continue;
      // ⚠ In WORKING days on the row's own calendar — float is counted in working days, and a
      // clash run across a weekend is six calendar days and four working ones.
      const working = counter.row(rowId, task.startDay, runEnd) ?? delayDays;
      // ⚠ A row with NO float (finished — never a candidate) is never within it.
      const withinFloat = task.totalFloat !== null && working <= task.totalFloat;
      if (withinFloatOnly && !withinFloat) {
        // ⚠ Cannot move this row without costing the project finish, and the caller
        // asked not to. §7.6 makes "allow the finish to move" a CHOICE.
        firstTooFar ??= { rowId, working, float: task.totalFloat };
        continue;
      }
      chosen = { rowId, delayDays, withinFloat };
      break;
    }

    if (!chosen) {
      const f = firstTooFar;
      setAsideRun({
        reason: "float",
        why: f
          ? `Moving ${quote(nameOf(sheet, f.rowId, rowById))} clear of this would take ${days(f.working)}, and it has ` +
            `${floatWords(f.float)} — so the finish would move. Choose “Let the finish date move” to resolve it.`
          : "No task on this day can move clear of it.",
      });
      continue;
    }

    const { rowId, delayDays, withinFloat } = chosen;
    const task = result.tasks.get(rowId)!;
    if (workingTasks && taskIdxById && baseInput) {
      const idx = taskIdxById.get(rowId);
      if (idx !== undefined) {
        const updatedTask: TaskInput = {
          ...workingTasks[idx]!,
          constraint: "startNoEarlierThan",
          constraintDate: nextDay,
        };
        workingTasks[idx] = updatedTask;
        const cid = compPlan?.cidOfTask[idx];
        const compList = cid !== undefined ? compPlan!.compLiveTasks[cid]! : null;
        if (compPlan && cid !== undefined && compList && compList.length < baseInput.tasks.length && result) {
          const localPos = compPlan.compIndices[cid]!.indexOf(idx);
          compList[localPos] = updatedTask;
          const compCache = compPlan.compCaches[cid]!;
          compPlan.syncCal(compCache);
          const otherFinish = compPlan.liveOtherFinish(cid);
          const compRes = schedule(
            {
              ...baseInput,
              tasks: compList,
              ...(otherFinish ? { minProjectFinish: otherFinish } : {}),
            },
            compCache,
          );
          compPlan.captureCal(compCache);
          if (compRes.cycles.length === 0 && compRes.projectFinish <= result.projectFinish) {
            let compOwnFinish = "";
            const prevTasks: ScheduleResult["tasks"] = result.tasks;
            const nextTasks = new Map(prevTasks);
            for (const [k, v] of compRes.tasks) {
              nextTasks.set(k, v);
              if (v.finish > compOwnFinish) compOwnFinish = v.finish;
            }
            compPlan.recordLiveFinish(cid, compOwnFinish);
            result = { ...result, tasks: nextTasks };
          } else {
            result = schedule({ ...baseInput, tasks: workingTasks }, reuseCache);
            if (compRes.cycles.length === 0) {
              let compOwnFinish = "";
              for (const v of compRes.tasks.values()) {
                if (v.finish > compOwnFinish) compOwnFinish = v.finish;
              }
              compPlan.recordLiveFinish(cid, compOwnFinish);
            }
          }
        } else {
          result = schedule({ ...baseInput, tasks: workingTasks }, reuseCache);
        }
      } else {
        result = schedule({ ...baseInput, tasks: workingTasks }, reuseCache);
      }
    } else {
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
      result = scheduleSheet(candidate);
    }

    // ⚠ A row moved twice keeps ONE move, updated — a proposal listing the same
    // row three times is three checkboxes for one decision.
    const existing = moves.get(rowId);
    const original = before.tasks.get(rowId);
    moves.set(rowId, {
      rowId,
      name: nameOf(sheet, rowId, rowById),
      before: existing?.before ?? (original ? { start: original.start, finish: original.finish } : { start: task.start, finish: task.finish }),
      after: { start: nextDay, finish: nextDay },
      delayDays: (existing?.delayDays ?? 0) + delayDays,
      delayWorkingDays: 0,
      floatBefore: original?.totalFloat ?? null,
      finishImpactDays: 0,
      resolves: existing?.resolves ?? {
        resourceId: conflict.resourceId,
        resourceName: resourceName(conflict.resourceId),
        date: conflict.date,
        allocated: conflict.allocated,
        available: conflict.available,
      },
      withinFloat,
    });
    movesMade++;
  }

  const after = result;
  // Fill in each move's real proposed dates from the settled candidate, rather
  // than from the constraint date — the engine may push a row further than the
  // constraint asked, and the proposal must state what would actually happen.
  const placed = [...moves.values()].map((m) => {
    const t = after?.tasks.get(m.rowId);
    const at = t ? { start: t.start, finish: t.finish } : m.after;
    // ⚠ The engine's own indices — where the row starts now, and where the proposal settles it.
    const from = before.tasks.get(m.rowId)?.startDay;
    const delayWorkingDays = (t && from !== undefined ? counter.row(m.rowId, from, t.startDay - 1) : null) ?? m.delayDays;
    return {
      ...m,
      after: at,
      delayWorkingDays,
      withinFloat: m.floatBefore !== null ? delayWorkingDays <= m.floatBefore : m.withinFloat,
    };
  });
  // §7.6's "knock-on effect on the project finish", per move: this move alone, applied.
  const settled = placed.map((m) => {
    let aloneFinishDay: number | null = null;
    if (baseInput && taskIdxById) {
      const idx = taskIdxById.get(m.rowId);
      if (idx !== undefined) {
        const cid = compPlan?.cidOfTask[idx];
        const compBase = cid !== undefined ? compPlan!.compBaseTasks[cid]! : null;
        if (compPlan && cid !== undefined && compBase && compBase.length < baseInput.tasks.length) {
          const localPos = compPlan.compIndices[cid]!.indexOf(idx);
          const compSingle = compBase.slice();
          compSingle[localPos] = {
            ...compSingle[localPos]!,
            constraint: "startNoEarlierThan",
            constraintDate: m.after.start,
          };
          const compCache = compPlan.compCaches[cid]!;
          compPlan.syncCal(compCache);
          const compAlone = schedule({ ...baseInput, tasks: compSingle }, compCache);
          compPlan.captureCal(compCache);
          if (compAlone.tasks.size > 0) {
            const otherFinish = compPlan.initialOtherFinish(cid);
            aloneFinishDay = otherFinish
              ? Math.max(toDayIndex(otherFinish), compAlone.projectFinishDay)
              : compAlone.projectFinishDay;
          }
        } else {
          const single = baseInput.tasks.slice();
          single[idx] = {
            ...single[idx]!,
            constraint: "startNoEarlierThan",
            constraintDate: m.after.start,
          };
          const alone = schedule({ ...baseInput, tasks: single }, reuseCache);
          if (alone.tasks.size > 0) aloneFinishDay = alone.projectFinishDay;
        }
      } else {
        const alone = scheduleSheet(applyLevelling(sheet, placed, [m.rowId]));
        if (alone && alone.tasks.size > 0) aloneFinishDay = alone.projectFinishDay;
      }
    } else {
      const alone = scheduleSheet(applyLevelling(sheet, placed, [m.rowId]));
      if (alone && alone.tasks.size > 0) aloneFinishDay = alone.projectFinishDay;
    }
    const shift = aloneFinishDay !== null ? counter.finishShift(before.projectFinishDay, aloneFinishDay) : null;
    return { ...m, finishImpactDays: shift ?? (aloneFinishDay !== null ? aloneFinishDay - before.projectFinishDay : 0) };
  });

  const limitWhy = {
    reason: "limit" as const,
    why: stoppedAtLimit
      ? `Levelling stopped after ${maxPasses} moves. Apply these and level again to carry on.`
      : "Levelling could not reach this day.",
  };
  // ⚠ The settled schedule's own over-allocated days: the loop reads every schedule it reaches before
  // it can end, so what it last read IS `after` (see the loop's top).
  const unresolved: UnresolvedDay[] = after ? conflicts.map((c) => ({ ...c, ...(setAside.get(keys.get(c)!) ?? limitWhy) })) : [];

  const finishShift = after ? counter.finishShift(before.projectFinishDay, after.projectFinishDay) : 0;
  return {
    moves: settled.sort((a, b) => b.delayDays - a.delayDays),
    projectFinish: {
      before: before.projectFinish,
      after: after?.projectFinish ?? before.projectFinish,
      // ⚠ The engine's own indices, not a re-parse of its own output.
      deltaDays: after ? after.projectFinishDay - before.projectFinishDay : 0,
      deltaWorkingDays: finishShift ?? (after ? after.projectFinishDay - before.projectFinishDay : 0),
    },
    unresolved,
    basis: levellingBasis(settled),
  };
}

/** One row whose dates the selection would move — accepted moves AND what they push. */
export interface LevellingChange {
  rowId: string;
  name: string;
  before: { start: string; finish: string };
  after: { start: string; finish: string };
}

/** What applying just the accepted moves would do — the review's live figures. */
export interface LevellingSelection {
  /** The accepted row ids that ARE moves of the proposal, in its order. */
  accepted: string[];
  projectFinish: { before: string; after: string; deltaDays: number; deltaWorkingDays: number };
  /** Every row whose dates would change — the ghost bars. */
  changed: LevellingChange[];
  /** The over-allocated days left, each with its reason — `rejected` for one a left-out move resolves. */
  remaining: UnresolvedDay[];
}

/**
 * §7.6's "accepting a subset recomputes the remainder" — the finish, the rows that would move and
 * the conflicts left, for exactly the moves ticked. Computed, never applied: one schedule run, so
 * the review can answer on every tick.
 *
 * ⚠ The moves keep the dates the WHOLE proposal gave them. Leaving one out can leave a later one
 * further out than it now needs to be; levelling again after applying finds that, and the review
 * says so rather than quietly re-planning the moves the person is looking at.
 */
export function evaluateLevellingSelection(
  sheet: Sheet,
  assignments: AssignmentsByRow,
  pool: Resource[],
  proposal: LevellingProposal,
  acceptedRowIds: readonly string[],
  options: LevellingOptions = {},
  beforeResult?: ScheduleResult | null,
): LevellingSelection {
  return selectionWithResult(sheet, assignments, pool, proposal, acceptedRowIds, options, beforeResult).selection;
}

/**
 * `evaluateLevellingSelection`, with the ticked set's schedule beside it — the review's load chart
 * draws that schedule's load. ⚠ The schedule stays out of the action's result: it is a working
 * object (maps, indices), not something an agent reads.
 */
export function selectionWithResult(
  sheet: Sheet,
  assignments: AssignmentsByRow,
  pool: Resource[],
  proposal: LevellingProposal,
  acceptedRowIds: readonly string[],
  options: LevellingOptions = {},
  beforeResult?: ScheduleResult | null,
): { selection: LevellingSelection; result: ScheduleResult | null } {
  const ticked = new Set(acceptedRowIds);
  const accepted = proposal.moves.filter((m) => ticked.has(m.rowId)).map((m) => m.rowId);
  // ⚠ The sheet the proposal was made from, scheduled once for the proposal and every tick after it.
  const before = beforeResult ?? scheduleBefore(sheet);
  const empty: LevellingSelection = {
    accepted,
    projectFinish: { ...proposal.projectFinish, after: proposal.projectFinish.before, deltaDays: 0, deltaWorkingDays: 0 },
    changed: [],
    remaining: proposal.unresolved,
  };
  if (proposal.blocked || !before || before.tasks.size === 0) return { selection: { ...empty, remaining: [] }, result: null };

  const applied = applyLevelling(sheet, proposal.moves, accepted);
  const after = applied === sheet ? before : scheduleSheet(applied);
  if (!after || after.tasks.size === 0) return { selection: empty, result: null };

  const changed: LevellingChange[] = [];
  for (const [rowId, a] of after.tasks) {
    const b = before.tasks.get(rowId);
    if (!b || (b.start === a.start && b.finish === a.finish)) continue;
    changed.push({ rowId, name: nameOf(sheet, rowId), before: { start: b.start, finish: b.finish }, after: { start: a.start, finish: a.finish } });
  }

  const { inScope } = scopeOf(options);
  const known = new Map(proposal.unresolved.map((u) => [`${u.resourceId}|${u.date}`, u]));
  const remaining: UnresolvedDay[] = overAllocations(scheduleLoad(after, assignments, pool, peopleCalendarsOf(sheet)))
    .filter(inScope)
    .map((c) => {
      const prior = known.get(`${c.resourceId}|${c.date}`);
      if (prior) return { ...c, reason: prior.reason, why: prior.why };
      // Over here and not under the whole proposal: a move that was left out resolves it — one of
      // the rows booked on this very day (so on this person) whose move is unticked.
      const left = proposal.moves.find((m) => !ticked.has(m.rowId) && c.rowIds.includes(m.rowId));
      return {
        ...c,
        reason: "rejected" as const,
        why: left
          ? `You left out the move of ${quote(left.name)} that resolves this.`
          : "You left out the move that resolves this.",
      };
    });

  const counter = workingDayCounter(sheet);
  return {
    selection: {
      accepted,
      projectFinish: {
        before: before.projectFinish,
        after: after.projectFinish,
        deltaDays: after.projectFinishDay - before.projectFinishDay,
        deltaWorkingDays:
          counter.finishShift(before.projectFinishDay, after.projectFinishDay) ?? after.projectFinishDay - before.projectFinishDay,
      },
      changed,
      remaining,
    },
    result: after,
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
  moves: Pick<LevellingMove, "rowId" | "after">[],
  acceptedRowIds: readonly string[],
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
