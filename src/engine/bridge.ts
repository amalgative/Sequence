/**
 * Sheet → engine → view.
 *
 * The seam where `plan.md` **A5** is enforced in practice: the sheet stores only
 * what a person typed, and everything the engine computes lives in a separate
 * result that is recalculated, never written back and never replicated. If a
 * derived date ever lands in `row.cells`, two clients that merely recalculated
 * at different moments will fight over it under last-writer-wins.
 *
 * So: `sheetToScheduleInput` reads authored cells out, `schedule()` runs, and the
 * grid reads dates from the *result*. The round trip is one-way by construction.
 */

import { activeBaseline } from "../model/baseline";
import { schedule } from "./schedule/schedule";
import { parseDuration } from "../model/duration";
import { readLinks } from "../model/predecessorCell";
import { readSplits } from "../model/splitCell";
import { readHammock } from "../model/hammockCell";

/** Used only when a sheet states neither a project start nor a data date. */
export const DEFAULT_PROJECT_START = "2026-01-05";
import type { ScheduleInput, ScheduleResult, TaskInput } from "./schedule/types";
import { DEFAULT_CALENDAR, type CalendarDef } from "./calendar/calendar";
import { hoursPerDayOf } from "../model/scheduleSettings";
import {
  findSystemColumn,
  type Column,
  type ConstraintType,
  type Row,
  type Sheet,
  type SheetId,
} from "../model";

// ---------------------------------------------------------------------------
// Predecessors: MOVED 2026-08-23 to `model/predecessorCell.ts` (spec.md §1.4)
//
// ⚠⚠ It sat here behind its own banner and nothing in it schedules — it is
// string and array work over a cell. `model/rowDetail.ts` imported two of its
// functions, which was the ONE genuine `model → engine` inversion of the seven
// `plan.md` §5 recorded. See that file's header for why the other six were not.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Sheet → ScheduleInput
// ---------------------------------------------------------------------------

function cellOf(row: Row, col: Column | undefined): unknown {
  return col ? row.cells[col.id] : undefined;
}

/**
 * A duration cell, read by the ENGINE'S OWN PARSER.
 *
 * ⚠ **This used to be `parseFloat`, and `parseFloat("40h")` is 40.** A task meant
 * to take a week was scheduled for two months; `2w` became two days and `1mo`
 * became one. `model/duration.ts` has parsed these correctly since
 * ROADMAP 1.2 and had **no production caller at all** — the engine's duration
 * parser was not being used by the engine.
 *
 * ⚠ **It was unreachable through the product, which is exactly why it survived.**
 * Every write path normalises first: the grid and CSV import go through `coerce`,
 * Schedule XML import writes `${days}d`. HANDOFF records the sibling of this bug — the
 * remaining-duration cell — being fixed on the same reasoning, and it "survived
 * because the bug was unreachable" too. What made this one worth fixing rather
 * than noting is that ROADMAP 4.3's sync **created a new way in**: a remote cell op
 * is applied to the store without coercion, and the wire's value schema is
 * deliberately loose (A15 — the server does not police cell content), so one peer
 * on a different build putting `2w` on the wire is enough.
 *
 * ⚠ **Non-throwing, deliberately.** `parseDuration` throws on nonsense; a throw
 * here is caught by `scheduleSheet` and blanks *every* date on the programme,
 * which is a far worse answer than falling back on one row. ⚠ It also now rejects
 * a NEGATIVE duration, which `parseFloat("-3d")` used to pass straight through —
 * `plan.md` §4.4 lists "no negative durations" as a property the engine must hold.
 */
function readDuration(v: unknown, hoursPerDay: number): { days: number; elapsed: boolean } | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  try {
    // ⚠ The calendar's hours, not the parser's default 8 — see `hoursPerDayOf`.
    return parseDuration(typeof v === "number" ? v : String(v), hoursPerDay);
  } catch {
    return undefined;
  }
}

/**
 * A duration cell as a number of days, or `undefined` when it says nothing.
 *
 * ⚠ `undefined` and `0` are different answers here. Empty means "no override —
 * use the task's own duration"; zero means "nothing left, this row is done".
 * Collapsing the two would close out every unprogressed row on the programme.
 */
function durationCell(v: unknown, hoursPerDay: number): number | undefined {
  return readDuration(v, hoursPerDay)?.days;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

/**
 * ⚠⚠ **`percentToEngine` MOVED TO `model/percentScale.ts` ON 2026-09-01 AND IS
 * RE-EXPORTED HERE**, so every existing importer is unchanged.
 *
 * It had to move: `model/headlinePercent.ts` needs the same conversion and
 * `model` may depend on NOTHING — `architecture.test.ts` keeps `ALLOWED.model`
 * and `MODEL_REACHES_UP` both empty. ⚠ **The guard caught this, not a review**:
 * the function was first written in `engine/` and the dependency test failed on
 * `io → engine`, which is a permission removed on 2026-08-23. **A conversion
 * that three layers need belongs in the layer underneath all three**, and
 * `model/percentScale.test.ts` had already named the concept without a module.
 */
import { percentToEngine } from "../model/percentScale";
export { percentToEngine };

/**
 * The calendars this sheet schedules against.
 *
 * ⚠⚠ **This function is the link that did not exist.** `sheetToScheduleInput`
 * has always taken a `calendars` argument and defaulted it to
 * `[DEFAULT_CALENDAR]`, and NONE of `scheduleSheet`'s seven callers ever passed
 * one — so every programme in the product ran Monday-to-Friday with no
 * exceptions while the engine implemented both-direction exceptions,
 * hours-per-day and per-row precedence throughout. The argument stays, because
 * a caller with its own calendars (a scenario, a test) should still be able to
 * say so; what changes is that the SHEET is now asked when nobody does.
 *
 * ⚠ `null` means the built-in, and must keep meaning exactly that — a stored
 * programme must not re-plan because this field was added underneath it.
 */
export function calendarsFor(sheet: Sheet): CalendarDef[] {
  const project = sheet.schedule.projectCalendar ?? DEFAULT_CALENDAR;
  /**
   * ⚠⚠ **THE PROJECT'S CALENDAR IS FIRST AND THAT IS LOAD-BEARING, NOT TIDINESS.**
   * `sheetToScheduleInput` sends `projectCalendarId: calendars[0]?.id`, so the head
   * of this list IS the project calendar as far as the engine is concerned. Sorting
   * these, or appending the project's after the others, silently re-plans every row
   * that names no calendar of its own.
   *
   * ⚠ De-duplicated by id, keeping the project's. `compileCalendars` builds a `Map`
   * keyed by id, so a duplicate would silently win or lose depending on order — and
   * "which definition is calendar X?" must not have two answers.
   */
  const out: CalendarDef[] = [project];
  for (const c of sheet.schedule.calendars ?? []) {
    if (!out.some((x) => x.id === c.id)) out.push(c);
  }
  return out;
}

export function sheetToScheduleInput(
  sheet: Sheet,
  calendars: CalendarDef[] = [DEFAULT_CALENDAR],
): ScheduleInput {
  const c = (k: Parameters<typeof findSystemColumn>[1]) => findSystemColumn(sheet.columns, k);
  const cols = {
    duration: c("duration"),
    predecessors: c("predecessors"),
    constraint: c("constraint"),
    constraintDate: c("constraintDate"),
    deadline: c("deadline"),
    calendar: c("calendar"),
    scheduling: c("scheduling"),
    start: c("start"),
    finish: c("finish"),
    actualStart: c("actualStart"),
    actualFinish: c("actualFinish"),
    remaining: c("remainingDuration"),
    pct: c("percentCompleteDuration"),
    splits: c("splits"),
    hammock: c("hammock"),
  };

  /**
   * §4.8's cost weighting — "% Complete weighted by duration, **or by budget cost
   * where costing is enabled**".
   *
   * ⚠⚠ **The BASELINE's cost, not `engine/cost.ts`'s computed total**, and the
   * reason is not a preference: `rowCosts` takes a `ScheduleResult` and reads each
   * task's start and finish, so cost runs downstream of the schedule and feeding
   * it back into the schedule's own rollup would be circular. §4.8 says *budget*
   * cost, and a budget is the baselined figure — the same snapshot §8.5's BAC is
   * taken from, via the same `primaryBaselineId`. So this is the semantically
   * right number as well as the only available one.
   *
   * ⚠ **Gated on `costingEnabled`** (§8.1), so a programme nobody has priced keeps
   * duration weighting rather than silently changing basis. ⚠ A `null` baseline
   * cost stays `undefined` here — an uncosted row is excluded from the weighting,
   * not weighted at nothing. `Baseline.cost` is nullable for exactly this.
   */
  const budgetBaseline = sheet.costingEnabled
    ? activeBaseline(sheet)
    : undefined;

  const hoursPerDay = hoursPerDayOf(sheet.schedule);
  const tasks: TaskInput[] = sheet.rows.map((row) => {
    // ⚠ ONE parse, not two. `elapsed` used to come from a separate `/ed$/` regex
    // over the raw cell while the number came from `parseFloat` — so the two could
    // disagree about the same string, and on `40h` they both got it wrong in
    // different ways. `parseDuration` answers both from one reading.
    const duration = readDuration(cellOf(row, cols.duration), hoursPerDay);
    const scheduling = str(cellOf(row, cols.scheduling));
    // §4.2's split task. ⚠ Keys only when the cell says something, so a row with no pauses is
    // handed to the engine exactly as it always was.
    const split = cols.splits ? readSplits(cellOf(row, cols.splits)) : { splits: [] };
    const splitKeys =
      "error" in split
        ? { splitsUnreadable: split.error }
        : split.splits.length > 0
          ? { splits: split.splits }
          : {};
    const hammockRead = cols.hammock ? readHammock(cellOf(row, cols.hammock)) : { hammock: null };
    const hammockKeys =
      "error" in hammockRead
        ? { hammockUnreadable: hammockRead.error }
        : hammockRead.hammock
          ? { hammock: hammockRead.hammock }
          : {};
    return {
      ...splitKeys,
      ...hammockKeys,
      id: row.id,
      parentId: row.parentId,
      durationDays: duration?.days ?? 1,
      elapsed: duration?.elapsed ?? false,
      predecessors: readLinks(cellOf(row, cols.predecessors)),
      calendarId: str(cellOf(row, cols.calendar)),
      constraint: str(cellOf(row, cols.constraint)) as ConstraintType | undefined,
      constraintDate: str(cellOf(row, cols.constraintDate)),
      // ⚠ §4.5. This line is the whole of what was missing: the engine has read
      // `deadline` since Phase 1 and no sheet could ever populate it.
      deadline: str(cellOf(row, cols.deadline)),
      scheduling: scheduling === "manual" ? "manual" : "auto",
      manualStart: str(cellOf(row, cols.start)),
      manualFinish: str(cellOf(row, cols.finish)),
      actualStart: str(cellOf(row, cols.actualStart)),
      actualFinish: str(cellOf(row, cols.actualFinish)),
      /**
       * ⚠ **PARSED, not cast.** A duration cell stores the canonical STRING
       * `"2d"` / `"7ed"` (`coerce.ts`), so the old `as number` handed the engine
       * a string and `remainingDays` came out `NaN`. `durationDays` on line 166
       * has always parsed; this one never did.
       *
       * It survived because the bug was unreachable: no `remainingDuration`
       * column was ever created, so nothing could put a value here. It surfaced
       * within minutes of the column existing — and it surfaced as a NaN that
       * still moved successors in the right DIRECTION, which is the dangerous
       * kind. A test asserting only "the successor came forward" passes either
       * way.
       */
      remainingDurationDays: cols.remaining
        ? durationCell(cellOf(row, cols.remaining), hoursPerDay)
        : undefined,
      /**
       * ⚠ **0–1 in the cell, 0–100 to the engine.** `spec.md` §2.1 stores
       * percent as a fraction — `parsePercent` divides by 100, Schedule XML import
       * divides by 100, and the Gantt's progress handle writes a fraction — but
       * `TaskInput.percentCompleteDuration` is documented 0–100. This seam is
       * the one place the two conventions meet, and it was passing the fraction
       * straight through: typing "50%" reached the engine as 0.5%, so a
       * half-built task reported **0% complete and 5 of 5 days remaining**.
       *
       * Silent, and invisible to 249 passing tests, because every number
       * involved is plausible. The same shape as the "2w stored as 2d" bug the
       * duration parser already carries a warning about.
       */
      percentCompleteDuration: cols.pct ? percentToEngine(cellOf(row, cols.pct)) : undefined,
      // ⚠ `?? undefined` and not `?? 0` — see the note on `budgetBaseline`.
      rollupWeight: budgetBaseline?.rows[row.id]?.cost ?? undefined,
    };
  });

  return {
    tasks,
    calendars,
    projectCalendarId: calendars[0]?.id ?? DEFAULT_CALENDAR.id,
    // Explicit, in this order: the project's own start, then the data date (work
    // cannot be planned before it), then a fallback for a sheet that has neither.
    projectStart: sheet.schedule.projectStart ?? sheet.schedule.dataDate ?? DEFAULT_PROJECT_START,
    dataDate: sheet.schedule.dataDate ?? undefined,
    criticalThresholdDays: sheet.schedule.criticalThresholdDays,
    outOfSequence: sheet.schedule.outOfSequence,
    // §4.7's other per-project convention, alongside the one above.
    progressBasis: sheet.schedule.progressBasis,
    /**
     * §4.2's per-sheet setting, reaching the engine for the first time.
     *
     * ⚠ It has no WRITER in the UI yet, deliberately — `scheduleSettings.ts`
     * says why — so this is `false` on every stored programme and the engine's
     * behaviour is unchanged. What it buys today is that the setting is no
     * longer inert at the seam: turning it on reports what is missing instead
     * of doing nothing at all.
     */
    hourPrecision: sheet.schedule.hourPrecision,
  };
}

/** Run the engine over a sheet. Cheap enough to call on every edit (plan.md §4.3). */
export function scheduleSheet(sheet: Sheet, calendars?: CalendarDef[]): ScheduleResult | null {
  if (!sheet.scheduleEnabled || sheet.rows.length === 0) return null;
  try {
    // ⚠ The sheet's own calendar when the caller does not override — see
    // `calendarsFor`. Seven callers passed nothing and got Mon–Fri regardless.
    return schedule(sheetToScheduleInput(sheet, calendars ?? calendarsFor(sheet)));
  } catch (e) {
    // A throw here is an engine bug, not user error. Surfacing it as a warning
    // beats blanking every date in the grid while someone is mid-edit.
    return {
      tasks: new Map(),
      projectStart: sheet.schedule.dataDate ?? "",
      projectFinish: "",
      /**
       * ⚠⚠ **A DOCUMENTED DEAD VALUE, not a silent one.** This result is
       * DEGENERATE — the engine threw, `tasks` is empty and `warnings` says so
       * — and `projectFinish` here is `""`, which is not a date and has no day
       * index. `0` would read as 1970-01-01, a real date, so it is written down
       * as meaningless rather than left to look meaningful.
       *
       * ⚠ Nothing may do arithmetic on a result with no tasks. The invariant
       * test in `bridge.test.ts` asserts the index/string agreement only where
       * tasks exist, for exactly this reason.
       */
      projectStartDay: 0,
      projectFinishDay: 0,
      cycles: [],
      openEnds: { noPredecessor: [], noSuccessor: [] },
      warnings: [e instanceof Error ? e.message : String(e)],
    };
  }
}

/**
 * Schedule the active sheet in the context of every scheduled sheet in its project
 * (`spec.md` §4.4, `plan.md` D20), resolving `Sheetname:12` cross-sheet predecessors
 * across the unified project task graph while returning the active sheet's slice.
 */
export function scheduleProject(
  sheets: readonly Sheet[],
  activeSheetId: SheetId,
  calendars?: CalendarDef[],
): ScheduleResult | null {
  const active = sheets.find((s) => s.id === activeSheetId) ?? sheets[0];
  if (!active || !active.scheduleEnabled || active.rows.length === 0) return null;
  if (sheets.length <= 1) return scheduleSheet(active, calendars);

  try {
    const scheduledSheets = sheets.filter((s) => s.id === active.id || (s.scheduleEnabled && s.rows.length > 0));
    const scheduledIds = new Set<string>(scheduledSheets.map((s) => String(s.id)));
    const sheetNameById = new Map<string, string>(sheets.map((s) => [String(s.id), s.name]));

    const combinedCals: CalendarDef[] = [...(calendars ?? calendarsFor(active))];
    for (const s of scheduledSheets) {
      for (const c of s.schedule.calendars ?? []) {
        if (!combinedCals.some((x) => x.id === c.id)) combinedCals.push(c);
      }
    }

    const crossWarnings: string[] = [];
    const combinedTasks: TaskInput[] = [];
    for (const s of scheduledSheets) {
      // §1.1: siblings share project schedule conventions (calendar, data date, start).
      const aligned: Sheet =
        s.id === active.id
          ? s
          : {
              ...s,
              schedule: {
                ...s.schedule,
                projectStart: active.schedule.projectStart,
                dataDate: active.schedule.dataDate,
                projectCalendar: active.schedule.projectCalendar,
                hourPrecision: active.schedule.hourPrecision,
                criticalThresholdDays: active.schedule.criticalThresholdDays,
                outOfSequence: active.schedule.outOfSequence,
                progressBasis: active.schedule.progressBasis,
              },
            };
      const sheetInput = sheetToScheduleInput(aligned, combinedCals);
      for (const t of sheetInput.tasks) {
        if (!t.predecessors || t.predecessors.length === 0) {
          combinedTasks.push(t);
          continue;
        }
        const filtered = [];
        for (const l of t.predecessors) {
          if (l.fromSheetId && !scheduledIds.has(l.fromSheetId)) {
            const targetName = sheetNameById.get(l.fromSheetId) ?? l.fromSheetId;
            crossWarnings.push(
              `Row ${t.id} on "${s.name}" references sheet "${targetName}", which is unscheduled or missing.`,
            );
            continue;
          }
          filtered.push(l.fromSheetId ? { from: l.from, type: l.type, lagDays: l.lagDays, ...(l.lagElapsed ? { lagElapsed: true } : {}) } : l);
        }
        combinedTasks.push({ ...t, predecessors: filtered });
      }
    }

    const activeInput = sheetToScheduleInput(active, combinedCals);
    const full = schedule({ ...activeInput, tasks: combinedTasks, calendars: combinedCals });
    const activeRowIds = new Set<string>(active.rows.map((r) => String(r.id)));

    if (full.cycles.length > 0) {
      return {
        ...full,
        warnings: [...crossWarnings, ...full.warnings],
      };
    }

    const tasks = new Map<string, ReturnType<typeof full.tasks.get> & {}>();
    for (const [id, tr] of full.tasks) {
      if (activeRowIds.has(id)) tasks.set(id, tr);
    }

    return {
      ...full,
      tasks,
      openEnds: {
        noPredecessor: full.openEnds.noPredecessor.filter((id) => activeRowIds.has(id)),
        noSuccessor: full.openEnds.noSuccessor.filter((id) => activeRowIds.has(id)),
      },
      warnings: [...crossWarnings, ...full.warnings],
    };
  } catch (e) {
    return {
      tasks: new Map(),
      projectStart: active.schedule.dataDate ?? "",
      projectFinish: "",
      projectStartDay: 0,
      projectFinishDay: 0,
      cycles: [],
      openEnds: { noPredecessor: [], noSuccessor: [] },
      warnings: [e instanceof Error ? e.message : String(e)],
    };
  }
}
