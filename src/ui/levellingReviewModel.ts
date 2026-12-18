/**
 * The levelling review's words — decided here, without a DOM, and read by `LevellingReview.tsx`.
 *
 * ⚠ Every fact a person needs is in WORDS, never in colour alone: a move past its float says
 * "past float" beside the danger colour, an unresolved day says why, and the summary — a live
 * region — says the counts and the finish as they change.
 */
import { toDayIndex } from "../model/dates";
import type { LevellingMove, LevellingProposal, LevellingSelection, UnresolvedDay } from "../engine/levelling";
import type { LevelReviewOptions } from "../state/levellingReviewStore";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pct = (n: number) => `${Math.round(n)}%`;

/** The review's options as `schedule.levelPropose` / `schedule.levelApply` params — only what is set. */
export function levelParamsOf(o: LevelReviewOptions): Record<string, unknown> {
  return {
    withinFloatOnly: o.withinFloatOnly,
    ...(o.resourceIds.length ? { resourceIds: o.resourceIds } : {}),
    ...(o.rowIds.length ? { rowIds: o.rowIds } : {}),
    ...(o.priorityColumnId ? { priorityColumnId: o.priorityColumnId } : {}),
    ...(o.windowFrom && o.windowTo ? { windowFrom: o.windowFrom, windowTo: o.windowTo } : {}),
  };
}

/** One move, as the list shows it. */
export interface MoveLine {
  label: string;
  /** Beside the name — the delay, and "past float" in words when it is. */
  trailing: string;
  /** Read differently (danger colour) — and `trailing` says why, so it is never colour alone. */
  emphasis: boolean;
  detail: string[];
}

export function moveLine(m: LevellingMove, resourceName: (id: string) => string): MoveLine {
  const later = `${plural(m.delayWorkingDays, "working day")} later`;
  const who = m.resolves.resourceName ?? resourceName(m.resolves.resourceId);
  const float = m.floatBefore;
  return {
    label: m.name,
    trailing: m.withinFloat ? later : `${later} · past float`,
    emphasis: !m.withinFloat,
    detail: [
      `Starts ${m.before.start} → ${m.after.start}; finishes ${m.before.finish} → ${m.after.finish}.`,
      `Frees ${who} on ${m.resolves.date}, booked ${pct(m.resolves.allocated)} of ${pct(m.resolves.available)}.`,
      m.withinFloat
        ? `Uses ${m.delayWorkingDays} of its ${plural(Math.max(0, float ?? 0), "day")} of float — the finish does not move.`
        : `Past its float (${float === null ? "none" : plural(Math.max(0, float), "day")}) — on its own this moves the project finish ${finishWords(m.finishImpactDays)}.`,
    ],
  };
}

/** "5 working days later", "2 working days earlier", "not at all". */
export function finishWords(workingDays: number): string {
  if (workingDays === 0) return "not at all";
  return `${plural(Math.abs(workingDays), "working day")} ${workingDays > 0 ? "later" : "earlier"}`;
}

/**
 * The live summary: how many moves are ticked, the project finish they give, and how many
 * over-allocated days are left. ⚠ The sentence the live region speaks on every tick.
 */
export function reviewSummary(proposal: LevellingProposal | null, selection: LevellingSelection | null): string {
  if (!proposal) return "Working out the moves…";
  if (proposal.blocked) return proposal.blocked;
  const total = proposal.moves.length;
  const left = selection?.remaining.length ?? proposal.unresolved.length;
  const leftText = left ? ` ${plural(left, "over-allocated day")} left.` : " Nobody left over-booked.";
  if (total === 0) {
    return left
      ? `No move to suggest.${leftText}`
      : "Nobody is booked beyond their capacity — there is nothing to level.";
  }
  const accepted = selection?.accepted.length ?? 0;
  const f = selection?.projectFinish ?? proposal.projectFinish;
  const finish =
    f.deltaWorkingDays === 0 && f.deltaDays === 0
      ? `Project finish stays at ${f.before}.`
      : `Project finish ${f.before} → ${f.after}, ${finishWords(f.deltaWorkingDays)}.`;
  return `${accepted} of ${plural(total, "move")} accepted. ${finish}${leftText}`;
}

/** Consecutive unresolved days for one person with the same reason — one line, not one per day. */
export interface UnresolvedRun {
  resourceId: string;
  from: string;
  to: string;
  days: number;
  /** The highest load in the run, against the capacity on that day. */
  peak: number;
  capacity: number;
  reason: UnresolvedDay["reason"];
  why: string;
}

/**
 * Group days into runs. ⚠ Consecutive by WORKING days: the days come from the load, which counts
 * working days only, so a Friday and the Monday after with the same reason are one run.
 * `gapOk(a, b)` answers whether every day strictly between a and b is a non-working day; absent,
 * only calendar-adjacent days join.
 */
export function unresolvedRuns(days: readonly UnresolvedDay[], gapOk?: (a: number, b: number) => boolean): UnresolvedRun[] {
  const sorted = [...days].sort((a, b) => a.resourceId.localeCompare(b.resourceId) || a.date.localeCompare(b.date));
  const out: UnresolvedRun[] = [];
  for (const d of sorted) {
    const last = out[out.length - 1];
    const day = toDayIndex(d.date);
    const prev = last ? toDayIndex(last.to) : NaN;
    const joins =
      last &&
      last.resourceId === d.resourceId &&
      last.why === d.why &&
      (day === prev + 1 || (day > prev + 1 && gapOk?.(prev, day) === true));
    if (joins) {
      last.to = d.date;
      last.days += 1;
      if (d.allocated > last.peak) {
        last.peak = d.allocated;
        last.capacity = d.available;
      }
    } else {
      out.push({ resourceId: d.resourceId, from: d.date, to: d.date, days: 1, peak: d.allocated, capacity: d.available, reason: d.reason, why: d.why });
    }
  }
  return out;
}

/** "A. Mason, 2026-01-05 to 2026-01-09 (5 days), up to 200% of 100%". */
export function runHeading(r: UnresolvedRun, name: string): string {
  const when = r.from === r.to ? r.from : `${r.from} to ${r.to} (${plural(r.days, "day")})`;
  return `${name}, ${when}, ${r.days > 1 ? "up to " : ""}${pct(r.peak)} of ${pct(r.capacity)}`;
}

/** Which schedule the review is levelling — said at the top, in the scenario's name when it is one. */
export function scopeSentence(scenarioName: string | null): string {
  return scenarioName
    ? `On scenario “${scenarioName}”. Applying changes the scenario only — the live schedule is not touched.`
    : "On the live schedule. Applying is an ordinary edit: everyone sharing this schedule sees it, and Undo puts it back.";
}

/** How levelling treats a recurring task — said whenever the schedule has one. */
export const OCCURRENCE_NOTE =
  "Occurrences of recurring tasks keep the dates their pattern gives them. They still count as work, so other tasks move around them.";

/** What levelling never does — the caveat under the list. */
export const LEVELLING_CAVEAT =
  "Levelling only ever delays. It never splits a task, stretches a duration or re-rates a resource, and never moves a task that has started or one with a constraint somebody set. Each person's own working days and leave are their capacity.";

function csvSafeCell(value: unknown): string {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Serialize a resource-levelling proposal as CSV with formula-injection neutralization. */
export function levellingProposalToCsv(
  proposal: LevellingProposal,
  acceptedIds: ReadonlySet<string>,
  resourceName: (id: string) => string,
): string {
  const headers = [
    "row_id",
    "task",
    "status",
    "resource",
    "resolves_date",
    "allocated_pct",
    "available_pct",
    "delay_working_days",
    "before_start",
    "before_finish",
    "after_start",
    "after_finish",
    "within_float",
    "finish_impact_days",
  ];
  const lines = [headers.join(",")];
  for (const m of proposal.moves) {
    lines.push(
      [
        csvSafeCell(m.rowId),
        csvSafeCell(m.name),
        csvSafeCell(acceptedIds.has(m.rowId) ? "accepted" : "rejected"),
        csvSafeCell(resourceName(m.resolves.resourceId)),
        csvSafeCell(m.resolves.date),
        String(Math.round(m.resolves.allocated * 100)),
        String(Math.round(m.resolves.available * 100)),
        String(m.delayWorkingDays),
        csvSafeCell(m.before.start),
        csvSafeCell(m.before.finish),
        csvSafeCell(m.after.start),
        csvSafeCell(m.after.finish),
        m.withinFloat ? "yes" : "no",
        String(m.finishImpactDays),
      ].join(","),
    );
  }
  return lines.join("\n");
}
