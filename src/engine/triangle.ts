/**
 * §7.4's **duration triangle** — `Work = Duration × Units`.
 *
 * > §7.4: *"Fixing two determines the third. Per row, one of: **Fixed Duration**
 * > (default) — duration holds, changing units changes work. **Fixed Units** —
 * > units hold, changing duration changes work. **Fixed Work** — work holds,
 * > adding resources shortens duration."*
 *
 * ⚠⚠ **This is the first thing in §7 that changes a DATE.** `model/assignment.ts`
 * and `model/resource.ts` both carry a header saying nothing in §7 reaches the
 * CPM passes and `sheetToScheduleInput` is untouched, because §7.4's default is
 * Fixed Duration, non-effort-driven. Those headers were right, and Fixed Work is
 * the mode that ends it: a units change rewrites the row's duration cell, the
 * bridge reads it, and both passes re-run. Amended there rather than left to be
 * discovered here.
 *
 * ## ⚠ Why the default stays Fixed Duration, and why that is not timidity
 *
 * §7.4 is explicit: *"a 10-day wall is 10 days whether two or three people are
 * on it, and the alternative default produces schedules that leap around when
 * someone edits a resource. The established desktop scheduler's opposite default
 * is a well-known source of confusion."* So `fixedDuration` is the default here and every existing row
 * keeps its dates when this lands — a migration that silently re-planned every
 * resourced programme would be the defect the spec names, shipped.
 *
 * ## ⚠⚠ Only a UNITS change moves a duration, and only in Fixed Work
 *
 * Read the table by what is HELD when something else changes. On a units change:
 * Fixed Duration holds duration (work recomputes), Fixed Units has just had the
 * held quantity edited so duration still holds (work recomputes), and only Fixed
 * Work holds work — which is what makes the duration move. Two of the three
 * modes therefore return `null` here, and that is the table, not a stub.
 *
 * ## ⚠ Units are read through `allocation.ts`, never re-derived
 *
 * §7.3's units are "a percentage of capacity, a headcount, or a fixed hours
 * figure", and turning those into one comparable number is exactly what
 * `demandOf` already does — including returning `null` for an hours
 * assignment against a resource with no `hoursPerDay`, which is genuinely
 * indeterminate. Restating that here would be two readings of one rule, which is
 * `model/derived.ts`'s baseline failure.
 */

import { demandOf } from "./allocation";
import { DURATION_TYPES, type DurationType } from "../model/duration";
import type { Assignment } from "../model/assignment";
import type { Resource } from "../model/resource";


export const DEFAULT_DURATION_TYPE: DurationType = "fixedDuration";

/** The labels the dropdown offers, in §7.4's own order and wording. */
export const DURATION_TYPE_LABELS: Record<DurationType, string> = {
  fixedDuration: "Fixed Duration",
  fixedUnits: "Fixed Units",
  fixedWork: "Fixed Work",
};

/**
 * Read a duration-type cell. Anything unrecognised — including empty, which is
 * every row written before this landed — is the default.
 */
export function toDurationType(v: unknown): DurationType {
  return (DURATION_TYPES as readonly string[]).includes(String(v))
    ? (String(v) as DurationType)
    : DEFAULT_DURATION_TYPE;
}

/**
 * Total DRIVING units on a row, as a multiple of one full-time unit.
 *
 * ⚠⚠ **Non-driving assignments are excluded here and nowhere else.** §7.3: a
 * non-driving assignment "contributes cost and workload but never influences
 * duration" — inspectors, supervision, overheads. `allocation.ts` counts them
 * because they genuinely load a person's day; the triangle must not, or adding
 * an inspector to a Fixed Work row would shorten it.
 *
 * ⚠ `null` when any driving assignment is indeterminate — an hours assignment
 * against a resource stating no `hoursPerDay`. A floor is the right answer for
 * over-allocation (`overAllocations` excludes indeterminate days for it) and the
 * WRONG one here: a duration computed from a partial unit count is a confident
 * wrong date, and §7.4 would rather not move the row.
 */
export function drivingUnits(
  assignments: Assignment[],
  resolve: (id: string) => Resource | null,
  date: string,
): number | null {
  let total = 0;
  for (const a of assignments) {
    if (!a.driving) continue;
    const percent = demandOf(a, resolve(a.resourceId), date);
    if (percent === null) return null;
    total += percent / 100;
  }
  return total;
}

/** §7.4's identity, in person-days. */
export function workDays(durationDays: number, units: number): number {
  return durationDays * units;
}

/**
 * The row's three quantities after a CELL edit — §7.4's other two edges.
 *
 * ⚠⚠ **`durationAfterUnitsChange` alone left the triangle open, and an open
 * triangle is a column that lies.** §7.4's table has three rows and only one of
 * them is about units: "Fixed Duration — changing units changes **work**";
 * "Fixed Units — changing duration changes **work**". Neither was implemented,
 * so the Work column was written on a Fixed Work row and stale everywhere else,
 * and a Work cell the user typed into did nothing at all. That is the repo's own
 * named failure — a control wired to nothing — in a column shipped hours before.
 *
 * ## ⚠ Editing DURATION re-derives work in every mode, including Fixed Work
 *
 * On Fixed Duration and Fixed Units that is the table verbatim. On Fixed Work it
 * is a decision: holding the work would mean rescaling the assignments, and
 * §7.4 does not say which one to rescale — a row with a gang and an inspector
 * has no obvious answer, and inventing one would answer a question the spec left
 * open. So the hand edit wins and the work follows it, which is the same rule
 * `stillDescribes` already applies when it declines a stale stored figure.
 *
 * ## ⚠ Editing WORK only means something on a Fixed Work row
 *
 * There it is the held quantity, so the duration follows — the natural authoring
 * gesture, and the one that makes the column worth having. In the other two
 * modes work is DETERMINED by the other two, so an edit to it is not an
 * instruction; the triangle restores it rather than leaving a figure on screen
 * that contradicts the row it describes.
 */
export function closeTriangle(args: {
  type: DurationType;
  /** Which cell the person edited. */
  edited: "duration" | "work";
  durationDays: number;
  /** The value typed, when `edited` is "work". */
  editedWork?: number | null;
  units: number | null;
}): { durationDays: number | null; workDays: number } | null {
  const { type, edited, durationDays, editedWork, units } = args;

  // Indeterminate units — see `drivingUnits`. Nothing can be closed.
  if (units === null) return null;

  /**
   * ⚠ No driving resource means no work, and no way back from one. `0 × d` is 0
   * and `w / 0` is Infinity, so an unresourced row keeps whatever it has rather
   * than being given a figure neither quantity supports.
   */
  if (units <= 0) return null;

  // A milestone has no work.
  if (durationDays <= 0) return null;

  if (edited === "duration") {
    return { durationDays: null, workDays: workDays(durationDays, units) };
  }

  // edited === "work"
  if (type !== "fixedWork") {
    // Restored, not accepted — work is the dependent quantity in these modes.
    return { durationDays: null, workDays: workDays(durationDays, units) };
  }

  if (editedWork == null || !Number.isFinite(editedWork) || editedWork <= 0) return null;

  const next = Math.max(1, Math.round(editedWork / units));
  return { durationDays: next === durationDays ? null : next, workDays: editedWork };
}

export interface Retarget {
  /**
   * The new duration in working days, already rounded and floored — or `null`
   * when the work should be recorded but the duration must not move.
   */
  durationDays: number | null;
  /** The work being held, in person-days. The caller stores this. */
  workDays: number;
}

/**
 * ⚠ Does a stored work figure still describe this row?
 *
 * A duration edited by hand (or by levelling, or by a fragnet) leaves the stored
 * work describing a row that no longer exists. Recomputing the duration from a
 * stale work figure would silently undo that edit the next time anybody was
 * assigned, so the stored value is trusted only while it still reproduces the
 * duration the row actually has.
 */
function stillDescribes(workDays: number, units: number, durationDays: number): boolean {
  return Math.max(1, Math.round(workDays / units)) === durationDays;
}

/**
 * What a units change does to a duration — `null` when nothing should be written.
 *
 * ⚠ **Rounded to whole days and floored at 1.** Durations are authored in days
 * and a fractional one would render as a duration nobody typed. The floor is the
 * more important half: `Math.round` takes 0.4 days to **0**, and a zero-duration
 * row is a MILESTONE (`isMilestone`). Adding people to a task must never turn it
 * into a milestone — that would delete the work from the programme while looking
 * like a scheduling improvement.
 *
 * ## ⚠⚠ Work is STORED, because rounding compounds — found by driving
 *
 * The first version re-derived work as `duration × unitsBefore` every time. On a
 * 5d row that is lossy in one step: 5 × 1 held at 2 units rounds to **3d**, and
 * removing that resource then re-derives work as 3 × 2 = **6**, giving 6d. The
 * live programme's finish went 2026-02-03 → 2026-01-30 → **2026-02-05** — longer
 * than it started, purely from assigning and unassigning.
 *
 * ⚠ **A green suite hid it**, because the unit test used 10d at 1 → 2 units,
 * which divides exactly and round-trips. Only an odd duration shows it. Holding
 * the work figure itself makes the round trip exact: 5 stays 5, so 5/2 shows 3d
 * and 5/1 returns 5d.
 */
export function durationAfterUnitsChange(args: {
  type: DurationType;
  durationDays: number;
  unitsBefore: number | null;
  unitsAfter: number | null;
  /** Work already recorded on the row, if any. */
  storedWork?: number | null;
}): Retarget | null {
  const { type, durationDays, unitsBefore, unitsAfter, storedWork } = args;

  // Indeterminate on either side — see `drivingUnits`.
  if (unitsBefore === null || unitsAfter === null) return null;

  // A milestone has no work and stays one.
  if (durationDays <= 0) return null;

  /**
   * ⚠⚠ **Fixed Duration and Fixed Units still record WORK** — §7.4's table says
   * so in as many words: "Fixed Duration — Duration holds. Changing units
   * changes **work**." This used to `return null` for both, which left the Work
   * column written only on Fixed Work rows and silently stale on every other,
   * while looking authoritative. The duration is what holds; the work is not.
   */
  if (type !== "fixedWork") {
    if (unitsAfter <= 0) return null;
    return { durationDays: null, workDays: workDays(durationDays, unitsAfter) };
  }

  /**
   * ⚠ Removing the last driving resource does NOT stretch the row to infinity,
   * and must not overwrite the work either. The honest answer is that an
   * unresourced Fixed Work row has no computable duration, so the last one
   * stands — with its work intact — until somebody resources it again.
   */
  if (unitsAfter <= 0) return null;

  /**
   * ⚠ Nothing was on the row, so there is no prior work to hold. The first
   * assignment ESTABLISHES the work at the duration already authored, and moves
   * nothing: a 10-day wall that somebody has just put one gang on is still a
   * ten-day wall. Deriving work from `unitsBefore` here would be `× 0`.
   */
  if (unitsBefore <= 0) {
    return { durationDays: null, workDays: workDays(durationDays, unitsAfter) };
  }

  const work =
    storedWork != null && storedWork > 0 && stillDescribes(storedWork, unitsBefore, durationDays)
      ? storedWork
      : workDays(durationDays, unitsBefore);

  const next = Math.max(1, Math.round(work / unitsAfter));
  return { durationDays: next === durationDays ? null : next, workDays: work };
}
