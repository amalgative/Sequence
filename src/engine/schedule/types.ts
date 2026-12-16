/**
 * The engine's boundary — `plan.md` A3.
 *
 * `schedule()` is a pure function of everything below. No I/O, no DOM, no React,
 * no clock: the data date is an input. Two calls with the same input produce
 * byte-identical output, which is what lets the client and the server both run
 * it and agree by construction (A4).
 */

import type { DayIndex, DateStr, Instant } from "../../model/dates";
import type { CalendarDef } from "../calendar/calendar";
import type { ConstraintType, RelationshipType, SchedulingMode } from "../../model";

export interface Link {
  /** The row this one depends on. */
  from: string;
  /** Optional sibling sheet id when linking across sheets within a project (§4.4). */
  fromSheetId?: string;
  type: RelationshipType;
  /** Lag in days. Negative is a lead — §5.4 counts those, they usually hide a task. */
  lagDays: number;
  /** Lag consumes elapsed days rather than the successor's working days. */
  lagElapsed?: boolean;
}

export interface TaskInput {
  id: string;
  /** Hierarchy parent. Summaries derive their dates from children (§4.8). */
  parentId?: string | null;
  /** Working days, or elapsed when `elapsed`. 0 is a milestone. */
  durationDays: number;
  elapsed?: boolean;
  predecessors?: Link[];
  /** Row calendar. Falls back to the project calendar (§4.1). */
  calendarId?: string;
  /**
   * `"resource"` when `calendarId` was chosen by §4.1's MIDDLE term — the people driving the row —
   * rather than typed in its Calendar cell. Only what §4.9's explanation says changes; the passes
   * schedule on `calendarId` either way. Absent on every row whose people have no calendar.
   */
  calendarFrom?: "resource";
  constraint?: ConstraintType;
  constraintDate?: DateStr;
  /** A date that never moves the schedule but flags when passed (§4.5). */
  deadline?: DateStr;
  /** §4.6 — `manual` means the user owns the dates and logic does not move them. */
  scheduling?: SchedulingMode;
  /** Required when `scheduling === "manual"`. */
  manualStart?: DateStr;
  manualFinish?: DateStr;

  // ---- Progress (§4.7). All of it is stated as of the data date. ----
  /** Setting this moves the row's start to the day it actually began. */
  actualStart?: DateStr;
  /** Setting this closes the row. */
  actualFinish?: DateStr;
  /** The forward-looking number, and the one that drives the forecast. */
  remainingDurationDays?: number;
  /**
   * 0–100. Used only to derive `remainingDurationDays` when that is absent.
   * The other two progress columns (§4.7) never touch dates: Physical drives
   * earned value and Units drives cost actuals, and conflating any of them with
   * elapsed duration is the ambiguity §0.1 removed from the established CPM schedulers.
   */
  percentCompleteDuration?: number;
  /**
   * §4.8's **rollup weight** — what a summary weights this child's % Complete by,
   * when it is not weighting by duration.
   *
   * ⚠⚠ **The engine does not know what this MEANS, and that is the point.** §4.8
   * asks for "% Complete weighted by duration, **or by budget cost where costing
   * is enabled**". Putting the number here rather than teaching the scheduler
   * about money keeps ONE rollup implementation: a second one computed elsewhere
   * is how a programme ends up quoting two different completions and both being
   * defensible — §8.5's "a number three people compute three ways", one layer
   * down. `bridge.ts` decides what to put here.
   *
   * ⚠ **It has to be an INPUT, not read from the cost engine, because cost runs
   * DOWNSTREAM of the schedule**: `engine/cost.ts`'s `rowCosts` takes a
   * `ScheduleResult` and reads each task's start and finish. Weighting the
   * schedule's own rollup by that would be circular. §4.8 says *budget* cost, and
   * a budget is the BASELINED figure — stored on the sheet, available before a
   * pass runs — which is what makes this possible at all.
   *
   * ⚠ **`undefined` means "no basis to weight this row on", not "zero"**, and such
   * a row is EXCLUDED from the weighting rather than counted at nothing. That is
   * `costWeightedPercent`'s rule and the reason `Baseline.cost` is nullable: an
   * uncosted row and a free one are different answers. A weight of 0 is excluded
   * for the same reason.
   */
  rollupWeight?: number;
  /**
   * §4.2's split task — the PAUSES in this row's work, each `{ after, days }`: stop once `after`
   * days of work are done, for `days` days. Whole days in the row's own unit — working days of
   * its calendar, or calendar days when `elapsed`. Sorted by `after`, one per point
   * (`model/splitCell.ts`'s `normalizeSplits`).
   *
   * ⚠⚠ **`durationDays` stays the WORK.** A pause pushes the finish out by its days; it is not
   * work, so nothing that weighs a row by its duration (§4.8's rollup, a percentage) sees it.
   * ⚠ A pause applies only strictly INSIDE the work still to lay: `0 < after < durationDays` on
   * an unstarted row, and on a started one only past the work already done (§4.7 — what is
   * worked is history, and a pause in history moves nothing). Anything else is ignored, and a
   * pause past the end of the work is reported.
   */
  splits?: { after: number; days: number }[];
  /** The Splits cell's text when it could not be read — the row is laid without a pause, and says so. */
  splitsUnreadable?: string;
  /**
   * §4.11's hammock / level-of-effort binding — a start endpoint and a finish endpoint.
   * When present on a leaf, its dates, duration (`spanDays`) and float derive from those endpoints
   * rather than from `durationDays` or predecessor logic.
   */
  hammock?: {
    start: { rowId: string; end: "start" | "finish" };
    finish: { rowId: string; end: "start" | "finish" };
    fallback?: { from: DateStr; to: DateStr };
  };
  /** Set when the Hammock cell could not be read — warned and scheduled as an ordinary row. */
  hammockUnreadable?: string;
}

export type TaskStatus = "notStarted" | "inProgress" | "complete";

export interface ScheduleInput {
  tasks: TaskInput[];
  calendars: CalendarDef[];
  /** Which calendar a task uses when it names none. */
  projectCalendarId: string;
  /**
   * Things the INPUT had to work around before the passes ran — a person's calendar based on one
   * that no longer exists, people with no working weekday in common. Reported first among the
   * result's `warnings`, so nothing the bridge decided is silent.
   */
  notes?: string[];
  /** The project's earliest permitted start. */
  projectStart: DateStr;
  /** §4.7. All progress and variance is stated as of this. Never `Date.now()`. */
  dataDate?: DateStr;
  /** §4.3 — `Total Float ≤ this` is critical. Default 0. */
  criticalThresholdDays?: number;
  /**
   * §4.7 — what happens to an activity progressed before its predecessor
   * finished. **Retained Logic** (default): the remainder still waits.
   * **Progress Override**: the remainder proceeds. This changes the forward pass,
   * it changes the answer, and it is printed on every schedule rather than
   * buried in a settings dialog.
   */
  outOfSequence?: "retainedLogic" | "progressOverride";
  /**
   * §4.7 — which of the two stated numbers wins when a row carries BOTH a
   * Remaining Duration and a % Complete (Duration).
   *
   * **`remainingDuration`** (default, and what shipped): the remaining duration
   * is taken as given and the percentage is derived from it.
   * **`percentComplete`**: the percentage is taken as given and the remainder is
   * derived from it.
   *
   * ⚠⚠ **`remainingOf` and `leafPercent` BOTH read this and must keep agreeing.**
   * A forecast built from one and a percentage reported from the other is the
   * cell that answers back with a different number than was typed into it.
   */
  progressBasis?: "remainingDuration" | "percentComplete";
  /** Impose a project finish for the backward pass. Defaults to the longest path. */
  imposedFinish?: DateStr;
  /** Minimum project finish horizon (for component-level incremental rescheduling). */
  minProjectFinish?: DateStr;
  /**
   * §4.2 — *"Hour precision is a per-sheet setting, off by default."*
   *
   * ⚠⚠ **It requires the applicable calendar to carry `shifts`.** Sub-day
   * scheduling has to know WHEN a day is worked and not merely how much, and a
   * calendar stating only `hoursPerDay` cannot say. Asking for hour precision
   * without them is reported as a WARNING and the programme stays day-grained
   * — see `schedule()`.
   *
   * ⚠ The arithmetic behind this is `plan.md` §7.9 item 4's remaining slice:
   * `WorkingCalendar` can already count in minutes, and the passes cannot yet.
   */
  hourPrecision?: boolean;
}

/** Why a row landed where it did — `plan.md` invariant 3, surfaced as §4.9. */
export interface Explanation {
  /** The predecessor that actually set this row's start, if any. */
  /** ⚠ `lagElapsed` is present (true) only when the driving link's lag counts calendar days. */
  drivingPredecessor?: { id: string; type: RelationshipType; lagDays: number; lagElapsed?: true };
  /** Non-driving predecessors and how much slack each has against this row. */
  otherPredecessors: { id: string; type: RelationshipType; slackDays: number }[];
  /** The constraint that moved the row, and what it did. */
  bindingConstraint?: { type: ConstraintType; date: DateStr; effect: string };
  /** `"resource"` — §4.1's middle term: the calendar of the person (or people) driving the row. */
  calendar: { id: string; source: "row" | "resource" | "project" };
  /** Non-working days consumed inside the row's own span. */
  nonWorkingDaysInSpan: DateStr[];
  /**
   * §4.9 item 4's second half — *"Total and free float, **and what would consume
   * them**"*. The successor `freeFloat` was measured against, taken from the
   * arithmetic that computed the number rather than derived a second time.
   *
   * ⚠ Absent when the row has no successors: free float then runs to the project
   * finish and there is no row to name. That is a different sentence from "0d
   * and something would eat it", and the panel says the right one.
   * ⚠ TOTAL float's consumer is NOT here. It is the far end of the chain the row
   * drives, which `drivingPathForward` already walks — putting a second, shorter
   * answer beside it would be the two-copies defect this engine keeps paying for.
   */
  freeFloatBoundBy?: { id: string; type: RelationshipType; andOthers: number };
  /** Set when a manual row's dates contradict its own logic (§4.6). */
  manualConflict?: string;
  /**
   * §4.2's split task: the pauses that lengthened this row's span, in the row's own days. Present
   * only on a row with one — the reason its finish is later than its work alone would put it.
   */
  pauses?: { after: number; days: number }[];
  /** Set when the row finishes after its deadline (§4.5). */
  deadlineMissed?: { deadline: DateStr; byDays: number };
  /** How progress shaped the dates (§4.7). */
  progress?: {
    status: TaskStatus;
    remainingDays: number;
    /** Set when out-of-sequence progress actually changed this row's remainder. */
    outOfSequence?: "retainedLogic" | "progressOverride";
    note?: string;
  };
  /** §4.11's hammock binding and broken state, when this row is a hammock. */
  hammock?: {
    start: { id: string; end: "start" | "finish"; missing?: boolean };
    finish: { id: string; end: "start" | "finish"; missing?: boolean };
    broken: boolean;
    inverted?: boolean;
    fallbackUsed?: boolean;
  };
}

export interface TaskResult {
  id: string;
  start: DateStr;
  finish: DateStr;
  earlyStart: DateStr;
  earlyFinish: DateStr;
  lateStart: DateStr;
  lateFinish: DateStr;
  /**
   * `start` and `finish` as DAY INDICES — the values the scheduler already had.
   *
   * ⚠⚠ **The engine was RE-PARSING ITS OWN OUTPUT.** `schedule.ts` computes
   * `w.es`/`w.ef` as indices, stringifies them into `start`/`finish`, and three
   * downstream modules — `cost.ts`, `lookahead.ts`, `progressLine.ts` — called
   * `toDayIndex` straight back on them to do arithmetic. A round trip through a
   * string, on every task, for a number the scheduler was holding.
   *
   * ⚠ The strings STAY. They are the display and interchange form, and every
   * surface that shows a date reads them. This is additive: it removes a
   * conversion, not a representation.
   *
   * ⚠⚠ **This is also the seam §4.2's hour precision needs.** When
   * `hourPrecision` lands, the precise value is what a consumer must do
   * arithmetic on and the string becomes purely presentational — `plan.md`
   * §7.9. Today they are the same moment expressed twice.
   */
  startDay: DayIndex;
  finishDay: DayIndex;
  /**
   * §4.2's sub-day moments — **present only when hour precision is actually in
   * effect**, and absent otherwise.
   *
   * ⚠⚠ **Absent rather than midnight**, deliberately. A day-grained schedule has
   * no time of day, and emitting `00:00` would be a number every consumer could
   * draw with while meaning nothing — a one-day task would span 00:00 to 00:00
   * and render as zero-width. **`undefined` makes a consumer decide**, which is
   * the difference between a documented dead branch and a silently dead one.
   *
   * ⚠ An `Instant` STRUCT, not a fractional day. `startDay`/`finishDay` are
   * whole days that consumers do integer arithmetic on — `finishDay - startDay
   * + 1` is a day COUNT in both the Gantt and the plotter — and a sometimes-
   * fractional number beside them would be indistinguishable at the call site.
   *
   * ⚠ `finishAt` is the last MINUTE WORKED, matching `finishDay` being the last
   * DAY worked (`spec.md`'s inclusive dates). Work stops one minute later.
   */
  startAt?: Instant;
  finishAt?: Instant;
  /**
   * §4.8's **summary Duration** and §4.11's **hammock Duration** — the working days between the
   * row's Start and Finish, inclusive, on the row's own calendar. **Present on summaries and
   * hammocks only.** A task's duration is authored and lives in its cell; a summary's or
   * hammock's is derived like its dates, and the cell it happens to carry (an import's `1d`,
   * a value typed before it became a summary/hammock) is not it.
   */
  spanDays?: number;
  /**
   * §4.2's split task, as DRAWN — the pieces of work, in order, with the pauses between them.
   * **Present only on a row whose work is actually interrupted** (absent otherwise, so a programme
   * with no pauses produces exactly the result it always did).
   *
   * ⚠ The first piece starts at `startDay` and the last ends at `finishDay`. Each piece after the
   * first names `splitIndex` — which of the row's pauses (in the Splits cell's order) comes before
   * it — so a surface can lengthen or remove THAT pause without re-deriving which one it is.
   * ⚠ On a started row the first piece runs from the actual start, through the work done, to the
   * first pause still ahead; pauses in the work already done are history and not drawn.
   */
  segments?: TaskSegment[];
  /**
   * Working days of slack before the project finish moves. May be negative.
   *
   * ⚠⚠ **`null` on a FINISHED row (`status === "complete"`) — no float, shown
   * blank, as the established CPM schedulers show it.** Owner's ruling, 2026-10-02
   * (blank, as they show it). A finished row's dates are actuals: nothing about it can slip, so a
   * number here — `0`, or the hindsight slack it read after 2026-09-28 — is a
   * figure about history that every reader would treat as live. **`null` is not
   * `0`**: a reader that counts, compares or sorts float must SKIP a null, not
   * read it as zero (a finished row is not "zero float", not "negative float",
   * not "high float" — it is not applicable). A summary is finished when all its
   * children are, and then its float is null too.
   */
  totalFloat: number | null;
  /**
   * Working days of slack before any successor's early start moves.
   * ⚠ `null` on a finished row, for the same reason and by the same ruling as
   * `totalFloat` — the established schedulers leave both blank on a completed activity.
   */
  freeFloat: number | null;
  critical: boolean;
  status: TaskStatus;
  /** Working days left as of the data date. 0 once complete. */
  remainingDays: number;
  /**
   * 0–100, duration-based (§4.7). On a summary this is **weighted**, never
   * averaged — an unweighted average of children is the most common way a
   * schedule reports 60% on a job that is 20% built (§4.8).
   *
   * ⚠ **By duration OR by budget cost** — read `rollupBasis` for which. This
   * comment said "weighted by duration" flatly until 2026-08-21, which stopped
   * being the whole truth the day cost weighting landed.
   */
  percentCompleteDuration: number;
  /**
   * §4.8 — which basis weighted this summary's `percentCompleteDuration`.
   * `undefined` on anything that is not a summary, because nothing was weighted.
   *
   * ⚠⚠ **Per SUMMARY, not per sheet, and that is the whole reason this field
   * exists.** Cost weighting is all-or-nothing per summary (every child must
   * carry a positive weight), so two sibling summaries on one sheet can be
   * weighted on different bases at the same moment. §4.8 asks for the weighting
   * to be *stated*, and until this field existed the choice was a local `const`
   * in `schedule.ts` that no surface could reach — the number was all the reader
   * got, with no way to tell a cost-weighted 60% from a duration-weighted one.
   */
  rollupBasis?: "duration" | "cost";
  role: "task" | "summary" | "milestone" | "hammock";
  explanation: Explanation;
}

/** One piece of a split task's work — see `TaskResult.segments`. */
export interface TaskSegment {
  start: DateStr;
  finish: DateStr;
  startDay: DayIndex;
  finishDay: DayIndex;
  /** As `TaskResult.startAt` — present only at hour precision. */
  startAt?: Instant;
  finishAt?: Instant;
  /** The pause BEFORE this piece, as an index into the row's pauses. Absent on the first piece. */
  splitIndex?: number;
}

/** A dependency cycle, named row by row — §4.4 requires reporting, not detecting. */
export interface Cycle {
  /** The rows in the loop, in order, closing back on the first. */
  path: { id: string; type: RelationshipType }[];
}

export interface ScheduleResult {
  tasks: Map<string, TaskResult>;
  projectStart: DateStr;
  projectFinish: DateStr;
  /**
   * `projectStart`/`projectFinish` as DAY INDICES — the values `schedule.ts`
   * already had, for the same reason `TaskResult.startDay` exists: **ten sites
   * across the engine, the plotter and the store were re-parsing the engine's
   * own output.**
   *
   * ⚠ `output/plot.ts`'s `plotFirstDate` was the plainest case —
   * `fromDayIndex(toDayIndex(result.projectStart))`, a string turned into an
   * index and straight back into the same string, on a value the engine had
   * produced canonically in the first place.
   *
   * ⚠ The strings STAY: display and interchange. This removes a conversion,
   * not a representation.
   */
  projectStartDay: DayIndex;
  projectFinishDay: DayIndex;
  /** Non-empty means nothing was scheduled — fix the logic first. */
  cycles: Cycle[];
  /** Rows with no predecessor or no successor. Not errors; §5.4 counts them. */
  openEnds: { noPredecessor: string[]; noSuccessor: string[] };
  warnings: string[];
}
