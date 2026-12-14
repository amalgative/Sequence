/**
 * §4.7 and §4.1's per-programme schedule settings.
 *
 * ⚠⚠ **Extracted from `sheet.ts` on 2026-08-12 to break a CYCLE.** §4.10's
 * scenarios need this shape — a scenario carries schedule settings so it can
 * reschedule independently — and `sheet.ts` needs `ScenarioSchema`. Importing
 * both ways left one `undefined` at module-init time and every conductor test
 * died with "Cannot access 'ScheduleSettingsSchema' before initialization".
 *
 * ⚠ `z.lazy()` would have hidden the cycle rather than removed it. This is the
 * shared thing both modules actually depend on, so it lives on its own and
 * `sheet.ts` re-exports it — no caller had to change.
 */

import { z } from "zod";
import { WEEKDAY_NAMES } from "./dates";
import { parseDuration } from "./duration";
import { shiftHours } from "./shifts";
import type { CalendarDef } from "../engine/calendar/calendar";

/**
 * §4.1's working calendar, as stored on a programme.
 *
 * ⚠⚠ **The engine's `CalendarDef` was a bare TypeScript interface with no
 * schema, and that is why nothing could store one.** `engine/` is pure (A3) and
 * carries no zod, so the shape had no persisted form — `scheduleSheet(sheet,
 * calendars?)` took the argument and none of its seven callers had anything to
 * pass. Every programme therefore ran Monday-to-Friday with no exceptions while
 * the engine implemented both-direction exceptions the whole time.
 *
 * ⚠ The two definitions must not drift, and a comment will not stop them: the
 * assertion below makes a mismatch a COMPILE error, which is the only thing
 * that has ever worked in this repo for two shapes describing one object.
 */
export const CalendarExceptionSchema = z
  .object({
    /** `YYYY-MM-DD`. */
    date: z.string(),
    /**
     * ⚠ BOTH directions (§4.1): `false` is a site shutdown removing a working
     * day, `true` is a Saturday pour adding one. A one-directional exception
     * list cannot express the second, which is half of what site calendars are
     * for.
     */
    working: z.boolean(),
    note: z.string().optional(),
  })
  .strict();

/**
 * §4.1's shift window, as stored. `HH:MM`, validated by `toMinuteOfDay` at the
 * boundary rather than by a second regex here.
 *
 * ⚠ The clock format is NOT re-stated as a zod regex on purpose. A pattern here
 * and a parser in `dates.ts` would be one rule in two places — they would agree
 * today and disagree about `24:00` eventually. `shiftMinutes` is the validator.
 */
export const ShiftSchema = z
  .object({
    /** `HH:MM`, 24-hour. */
    start: z.string(),
    /** `HH:MM`. At or before `start` means the shift runs past midnight. */
    end: z.string(),
  })
  .strict();

export const ProjectCalendarSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    workdays: z.array(z.enum(WEEKDAY_NAMES)),
    /**
     * How many working hours a day of this calendar holds — §4.2's *"`d`/`h`/
     * `w`/`mo` consume WORKING TIME on the applicable calendar"*.
     *
     * ⚠⚠ **This said *"§4.2's hour precision is not built, so this is carried,
     * not consumed"* and CONFLATED TWO CLAUSES.** Converting `40h` to 4 days on
     * a ten-hour calendar is UNIT CONVERSION, which §4.2 specifies flatly and
     * unconditionally. **Hour precision is the separate, gated clause** — "a
     * per-sheet setting, off by default" — and is about sub-day SCHEDULING, not
     * about what `40h` means. Carrying this field on the first reading kept it
     * unconsumed for as long as the other was unbuilt.
     *
     * ⚠ It is consumed now: `hoursPerDayOf` below, and every caller of
     * `parseDuration`.
     */
    hoursPerDay: z.number().positive().optional(),
    /**
     * §4.1's working day (§4.2's hour precision). Absent means day-grained,
     * which is every stored programme today.
     *
     * ⚠⚠ **When present, `hoursPerDay` is DERIVED from it** and stating both to
     * different values throws in `WorkingCalendar` — see `shiftMinutes`.
     */
    shifts: z.array(ShiftSchema).optional(),
    exceptions: z.array(CalendarExceptionSchema).optional(),
  })
  .strict();

export type ProjectCalendar = z.infer<typeof ProjectCalendarSchema>;

/** Where a library calendar can be applied on a sheet. */
export const CALENDAR_APPLY_TARGETS = ["project", "row"] as const;
export type CalendarApplyTarget = (typeof CALENDAR_APPLY_TARGETS)[number];

/**
 * The hours in a working day on this sheet's calendar — what `h` means.
 *
 * ⚠⚠ **`parseDuration` has taken an `hoursPerDay` since it was written and NO
 * CALLER EVER PASSED ONE**, so every sheet read `40h` as 5 days whatever its
 * calendar said. Its own header stated the intent — *"pass the row's calendar
 * value so a 10-hour-day calendar reads `40h` as 4 days, not 5"* — and describing
 * the wiring is not doing it. **A doc comment is not a consumer.**
 *
 * ⚠ 8 is the fallback because `projectCalendar: null` means `DEFAULT_CALENDAR`,
 * which is 8. Keeping them equal is what stops a stored programme re-reading its
 * own durations the day this was wired.
 *
 * ⚠ §4.1's per-ROW calendars would make this a per-row question. They are not
 * reachable — a row names its calendar through a `calendar` COLUMN and
 * `calendar` is not in `CREATABLE_COLUMN_TYPES` — so the project calendar IS
 * "the applicable calendar" for every row today.
 */
/**
 * Is this row's duration shorter than a day, on a sheet where hour precision is
 * OFF — i.e. is it about to be silently planned as a whole day?
 *
 * ⚠⚠ **§4.2's hour precision is off by default, and a sub-day duration is then
 * ACCEPTED, ECHOED and IGNORED.** `4h` gives `remainingDays: 0.5`, which §4.9's
 * "Why is this date?" panel renders verbatim — beside dates that run a whole
 * day, with no successor moved and the project finish identical to a `1d` task.
 * **Two surfaces disagreeing about one task.** This is what lets the panel say
 * which of them the schedule actually used.
 *
 * ⚠⚠ **Keyed off the AUTHORED DURATION, and the alternatives are both wrong:**
 *
 * · `remainingDays < 1` — a TWO-DAY task three-quarters done also has 0.5
 *   remaining, and there the half day is REAL. The note would be a lie.
 * · `start === finish` — a ONE-DAY task half done satisfies that too, and its
 *   day genuinely is whole. The note would be noise.
 *
 * ⚠ `elapsed` durations are INCLUDED. A `0.5ed` is half a day too and the
 * schedule ignores it the same way; excluding them was an exclusion with no
 * argument behind it.
 *
 * ⚠ Parsed through `hoursPerDayOf`, so `4h` means the CALENDAR's hours — on a
 * ten-hour day `4h` is 0.4 of a day and still sub-day, but `10h` is not.
 */
export function hasSubDayDuration(
  schedule: { hourPrecision?: boolean; projectCalendar?: ProjectCalendar | null },
  raw: unknown,
): boolean {
  if (schedule.hourPrecision) return false;
  if (raw === undefined || raw === null || raw === "") return false;
  try {
    const d = parseDuration(raw as string | number, hoursPerDayOf(schedule));
    return d.days > 0 && d.days < 1;
  } catch {
    // A half-typed cell is not a finding. `parseDuration` throws on nonsense and
    // the grid already says so; the panel stays quiet rather than guessing.
    return false;
  }
}

export function hoursPerDayOf(schedule: { projectCalendar?: ProjectCalendar | null }): number {
  const calendar = schedule.projectCalendar;
  if (!calendar) return 8;
  /**
   * ⚠⚠ **DERIVED from the shifts when there are any, through the SAME function
   * `WorkingCalendar` uses.** It read the stored `hoursPerDay` alone until
   * 2026-08-26, and shift windows had stopped writing one — so a ten-hour
   * pattern answered 8 here and 10 in the engine, and `40h` converted to five
   * days that were then worked at ten hours each. **One question, two answers,
   * and the 8-hour default hid it for the common case.**
   *
   * ⚠ Falling back rather than throwing on a malformed stored calendar: this is
   * on the path that parses a CELL, and today's other defect was an engine throw
   * blanking every date on a programme. Invalid shifts are refused loudly where
   * they are ENTERED and again when the calendar compiles; a duration parser is
   * not the place to take a sheet down.
   */
  if (calendar.shifts && calendar.shifts.length > 0) {
    try {
      return shiftHours(calendar.shifts);
    } catch {
      return calendar.hoursPerDay ?? 8;
    }
  }
  return calendar.hoursPerDay ?? 8;
}

/**
 * ⚠⚠ The drift guard. If the stored shape stops being something the ENGINE can
 * consume, this stops compiling — which is the whole point of writing it down
 * rather than trusting the two files to be edited together.
 */
const _calendarShapesAgree: CalendarDef = {} as ProjectCalendar;
void _calendarShapesAgree;

/**
 * ⚠⚠ **The half that was missing, and this repo has paid for that half six
 * times.** The line above only asks whether the STORED shape satisfies the
 * ENGINE. A field the engine grows and the schema does not would pass it — and
 * so would the reverse, because `{} as T` is a cast and casts do not get excess
 * property checks.
 *
 * ⚠ Neither line can see an OPTIONAL field added to one side alone, which is
 * what `shifts` is. **That is what `calendarShapes.test.ts` compares the KEY
 * SETS for** — a type-level check cannot, so a test does.
 */
const _calendarShapesAgreeBothWays: ProjectCalendar = {} as CalendarDef;
void _calendarShapesAgreeBothWays;

/**
 * §4.6 — a visible per-row mode, never a hidden property.
 *
 * ⚠ Moved here with `ScheduleSettingsSchema`, which uses it for the project
 * default. Leaving it in `sheet.ts` would have re-created the cycle this
 * extraction exists to break. `sheet.ts` re-exports it, so no caller changed.
 */
export const SchedulingModeSchema = z.enum(["auto", "manual"]);
export type SchedulingMode = z.infer<typeof SchedulingModeSchema>;

export const ScheduleSettingsSchema = z
  .object({
    /**
     * The project's earliest permitted start (§4.1). **Explicit, never inferred.**
     * It was briefly derived from "the earliest date anywhere in the sheet",
     * which meant writing a constraint date silently moved the project start to
     * it — and the constraint then read as non-binding because the project had
     * moved to meet it.
     */
    projectStart: z.string().nullable().default(null),
    /** `spec.md` §4.7. All progress is stated as of this date. Never `Date.now()`. */
    dataDate: z.string().nullable().default(null),
    /**
     * Which baseline the variance columns and the Gantt's baseline bars compare
     * against (§5.1). Any other baseline can still be compared on demand without
     * changing this — designating a primary is a reporting choice, not a lock.
     */
    primaryBaselineId: z.string().nullable().default(null),
    /** `spec.md` §4.3 — `Total Float ≤ threshold` is critical. Default 0 days. */
    criticalThresholdDays: z.number().default(0),
    /** `spec.md` §4.7 — stated plainly, and printed on every schedule. */
    outOfSequence: z.enum(["retainedLogic", "progressOverride"]).default("retainedLogic"),
    /**
     * `spec.md` §4.7 — which of the two stated numbers wins when a row carries
     * both a Remaining Duration and a % Complete (Duration).
     *
     * ⚠⚠ **REMAINING HAS ALWAYS WON AND NOTHING SAID SO.** `schedule.ts`'s
     * `remainingOf` tested `remainingDurationDays` first and `leafPercent`
     * mirrored it, so a firm that progresses by percentage and lets remaining
     * fall out of it had the opposite convention applied silently. §18.2.1's
     * Scheduling ▸ Progress row asks for the choice by name.
     *
     * ⚠ **The default is the behaviour that shipped**, so no stored programme
     * re-plans the day this field is added — the same rule `projectCalendar`'s
     * `null` is held to, and what the worktree-at-previous-HEAD output sweep
     * exists to prove.
     *
     * ⚠ Seeded from `progress.statedProgressWins` at sheet creation and owned
     * by the sheet thereafter (ruled 2026-09-01).
     */
    progressBasis: z.enum(["remainingDuration", "percentComplete"]).default("remainingDuration"),
    /**
     * `spec.md` §4.7 — *"A project chooses which one is the 'headline' for
     * reporting; the others remain visible."*
     *
     * ⚠⚠ **THREE REPORTS HAD ALREADY CHOSEN, EACH ON ITS OWN.** The look-ahead,
     * Schedule XML's `<PercentComplete>` and XER's percent field each carry exactly
     * ONE percent per row and each hard-coded % Complete (Duration). A field
     * with one slot makes this decision whether or not anybody authored it.
     *
     * ⚠ It does NOT hide the other two columns and must not be read as doing so
     * — §4.7 says the others remain visible, and the grid still shows all three.
     *
     * ⚠ Seeded from `progress.headlinePercent` at sheet creation.
     */
    headlinePercent: z.enum(["duration", "physical", "units"]).default("duration"),
    /**
     * §4.1's working calendar for this programme, or `null` for the built-in
     * Monday-to-Friday.
     *
     * ⚠⚠ **`null` is the default and MUST keep meaning exactly `DEFAULT_CALENDAR`**,
     * or every stored programme re-plans the day this field is added. That is
     * what the output sweep against a worktree at the previous HEAD proves.
     *
     * ⚠ Still ONE calendar, and it is now the PROJECT's own rather than the
     * sheet's only one — `calendars` below holds the rest. §4.1's precedence is
     * row → resource → project, so this is the last term and keeps its name.
     *
     * ⚠⚠ **This note used to say "ONE calendar, not a list", because *"a row names
     * its calendar through a `calendar` COLUMN, and one cannot be created. A list
     * where only the first entry was reachable would be a field nobody can write"*.
     * That was correct and it was the whole blocker.** The column exists as of
     * 2026-09-10 — `column.ts`'s `calendar` type, created by the factory as a
     * system column the way `deadline` was in 2026-08-14 — so the list is now a
     * field rows can write, and it is added.
     * ⚠ An earlier draft of this note blamed `column.insert` being greyed, which
     * was false by then; a later one blamed `CREATABLE_COLUMN_TYPES`, which was a
     * DESCRIPTION of what was missing rather than a specification of the fix. The
     * fix is a system singleton, for the reason `column.ts` gives.
     */
    projectCalendar: ProjectCalendarSchema.nullable().default(null),
    /**
     * §4.1's OTHER calendars — the ones a row may name in its `calendar` column,
     * beyond the project's own.
     *
     * ⚠⚠ **`[]` IS THE DEFAULT AND MUST KEEP MEANING "the project calendar is the
     * only one"**, for exactly the reason `projectCalendar`'s `null` must keep
     * meaning `DEFAULT_CALENDAR`: a stored programme must not re-plan the day this
     * field is added underneath it. `calendarsFor` returns the project calendar
     * first and these after, so with an empty list the engine input is byte-for-byte
     * what it was.
     *
     * ⚠ The project calendar is NOT repeated here. One calendar, one home — listing
     * it twice would let the two drift and make "which is the project's?" a question
     * with two answers.
     */
    calendars: z.array(ProjectCalendarSchema).default([]),
    /** `spec.md` §4.3 — manual mode exists for bulk editing. */
    autoCalculate: z.boolean().default(true),
    /** `spec.md` §4.6 — new rows are Auto unless a project says otherwise. */
    defaultSchedulingMode: SchedulingModeSchema.default("auto"),
    /**
     * `spec.md` §4.2 — *"Hour precision is a per-sheet setting, off by default.
     * Most construction programmes are day-grained and hour precision only adds
     * noise."*
     *
     * ⚠⚠ **IT HAS ONE READER NOW — `hasSubDayDuration` below** (2026-08-24).
     * This said *"DECLARED AND UNREAD — this line is its only appearance in the
     * whole tree"*, which was true when written and stopped being true the hour
     * §4.9's panel started saying whether a sub-day duration was planned as a
     * whole day. ⚠ Still **no WRITER and no UI**: nothing lets a user turn it
     * on, because turning it on would change nothing in the schedule yet.
     *
     * ⚠⚠ **DO NOT DELETE IT AS DEAD WEIGHT.** This schema is `.strict()` and the
     * field has a `.default(false)`, so **every sheet ever saved carries the
     * key** — removing it makes those documents fail to parse. Tidying it away
     * is a breaking change to stored data dressed as a cleanup.
     *
     * ⚠ **And do not give it a UI until it does something.** A setting a user
     * can turn on that changes nothing is worse than an absent one: it is the
     * product asserting a capability it does not have.
     *
     * ⚠ What it is waiting for is `plan.md` §7.9 item 4 — the integer `DayIndex`
     * axis across 27 files. This flag is the gate that work goes behind, and the
     * proof that the first step is correct is the whole suite staying green
     * while it reads `false`.
     */
    hourPrecision: z.boolean().default(false),
  })
  .strict();

export type ScheduleSettings = z.infer<typeof ScheduleSettingsSchema>;
