/**
 * Building §16.2's schedule-status document from a sheet — `plan.md` D19.
 *
 * ## ⚠⚠ What a "phase" is in Sequence, and why it is not a new object
 *
 * §16.2 requires that *"a phase in Build and a phase in Sequence are the same phase, not two
 * lists that happen to share names"*. Sequence has **no phase object** and this file does not
 * invent one: the phase names Sequence knows are exactly the ones that **arrived on imported
 * links** (`ExportedLink.phase`). Build authors the phase, Sequence learns it, and a phase entry
 * here aggregates the rows bound to links carrying that name.
 *
 * ⚠ That satisfies the clause **by construction rather than by discipline** — the string cannot
 * drift from Build's, because it came from Build. An authored phase list here would be the
 * "two lists that happen to share names" the clause refuses, and would need reconciling forever.
 *
 * ⚠ **`ExportedLink.phase` is null when Build's own elements disagreed.** Those rows join no
 * phase entry — Build declined to say which phase they are, and Sequence must not decide for it —
 * but they still get their own `link` entry, so the work is not silently uncoloured.
 *
 * ## ⚠⚠ A phase's percent is DURATION-WEIGHTED, and an average would be a bug
 *
 * §4.8 names the failure in as many words: an unweighted average of children is *"the most
 * common way a schedule reports 60% on a job that is 20% built"*. A phase is not a summary row
 * — the engine never sees it — so nothing weights it unless this file does.
 *
 * ⚠ The weight is the row's **authored duration, FLOORED at 1** — `weightOf`'s
 * `parsed.days > 0 ? parsed.days : 1`, which also answers 1 for a duration cell that is absent
 * or will not parse.
 *
 * ⚠⚠ **THAT IS NOT THE RULE `sheetToScheduleInput` USES, AND THE DIFFERENCE IS THE MILESTONE.**
 * This sentence used to claim the weight *"is what `sheetToScheduleInput` feeds the engine
 * (`durationDays: duration?.days ?? 1`)"*, and **`?? 1` does not default a ZERO**: `bridge.ts`
 * passes a milestone's 0 straight through, so the ENGINE schedules it as 0 days while THIS FILE
 * weighs it 1. The claim was false for exactly the case a reader would consult it about.
 *
 * ▶▶ **The divergence is deliberate and load-bearing.** A weight of 0 does not merely count for
 * nothing — it drops the row out of the average entirely, and a phase of nothing but milestones
 * would divide by a total weight of 0 and report **0% forever**, colouring signed-off work as
 * not started. That is §4.8's failure with the sign reversed. ⚠ Pinned since 2026-09-09 by
 * `⚠⚠ a MILESTONE weighs a day` in `scheduleStatus.test.ts`.
 *
 * ⚠ Deriving a weight some other way here would make a phase's percent disagree with the
 * summary percent over the same rows.
 *
 * ## ⚠ A phase begins with its FIRST work and ends with its LAST
 *
 * `actualStart` is the earliest actual among its rows — one row starting means the phase has
 * started. `actualFinish` is set **only when every row has one**: a phase with unfinished work
 * in it has not finished, and reporting the latest actual finish so far would colour a live
 * phase as complete the moment its first task ended.
 */

import { findSystemColumn } from "./column";
import { parseDuration } from "./duration";
import type { Sheet } from "./sheet";
import type { ScheduleResult } from "../engine/schedule/types";
import { hoursPerDayOf } from "./scheduleSettings";
import {
  SCHEDULE_STATUS_SCHEMA_VERSION,
  statusAt,
  type ScheduleStatusDocument,
  type ScheduleStatusEntry,
} from "./scheduleStatus";

/** What an entry is built from before it is aggregated or emitted. */
interface RowFacts {
  readonly linkId: string;
  readonly phase: string | null;
  readonly start: string;
  readonly finish: string;
  readonly actualStart: string | null;
  readonly actualFinish: string | null;
  readonly percentComplete: number;
  /** §4.8's weight. */
  readonly durationDays: number;
}

/**
 * ⚠ **Indexed once, not scanned per binding.** `rows.find` inside the loop over bindings is
 * quadratic, and a programme where every row carries a quantity is exactly the sheet this runs
 * on — 400 rows is 160,000 comparisons per column read, three times over. A previous self-review
 * in this repo found the same shape and it is cheaper to not write it again.
 */
type RowIndex = ReadonlyMap<string, Sheet["rows"][number]>;

function cellText(
  sheet: Sheet,
  rows: RowIndex,
  rowId: string,
  system: "actualStart" | "actualFinish" | "duration",
): string | null {
  const column = findSystemColumn(sheet.columns, system);
  if (!column) return null;
  const value = rows.get(rowId)?.cells[column.id];
  if (value === undefined || value === null || value === "") return null;
  return String(value);
}

/**
 * ⚠ **A duration that does not parse weighs 1, it does not throw.** `parseDuration` throws on
 * a cell a person is halfway through typing, and an export that refuses the whole document
 * because one cell reads `5x` would be the "refuses rather than degrading" failure mode this
 * family reserves for schemas, not for a weight.
 */
function weightOf(sheet: Sheet, rows: RowIndex, rowId: string): number {
  const raw = cellText(sheet, rows, rowId, "duration");
  if (raw === null) return 1;
  try {
    const parsed = parseDuration(raw, hoursPerDayOf(sheet.schedule));
    return parsed.days > 0 ? parsed.days : 1;
  } catch {
    return 1;
  }
}

function factsFor(sheet: Sheet, result: ScheduleResult): RowFacts[] {
  const rows: RowIndex = new Map(sheet.rows.map((r) => [String(r.id), r]));
  const facts: RowFacts[] = [];
  for (const binding of sheet.quantityBindings) {
    const task = result.tasks.get(binding.rowId);
    // ⚠ A binding whose row has gone is skipped rather than exported with invented dates. The
    // sheet can hold one briefly — `applyQuantityDocument` reports unbound links rather than
    // deleting them — and a document is not the place to resolve that.
    if (!task) continue;
    facts.push({
      linkId: binding.linkId,
      // ⚠ `accepted`, never `incoming`: `incoming` is what Build now says and has NOT been
      // taken on by anyone. Colouring from it would let a model change move the schedule's
      // story about itself, which is exactly what §16.2's non-destructive rule refuses.
      phase: binding.accepted.phase,
      start: task.start,
      finish: task.finish,
      actualStart: cellText(sheet, rows, binding.rowId, "actualStart"),
      actualFinish: cellText(sheet, rows, binding.rowId, "actualFinish"),
      percentComplete: task.percentCompleteDuration,
      durationDays: weightOf(sheet, rows, binding.rowId),
    });
  }
  return facts;
}

/**
 * The status when the sheet records **no data date** — so there is no "now" to ask about.
 *
 * ⚠⚠ **`statusAt(entry, start)` was the first answer here and it was WRONG.** At the planned
 * start `statusAt` returns `inProgress` — it is neither before the start nor past the finish —
 * so **every entry on a sheet with no data date reported itself as under way**, including work
 * planned for 2028. Found by driving the export rather than by any test: the by-construction
 * check passed throughout, because the document agreed with itself about a claim that was false.
 *
 * ⚠ **The only evidence that anything HAPPENED is an actual**, and §4.7 lets a sheet carry
 * actuals without a data date — so this cannot simply answer `notStarted` either, or an entry
 * would report not-started while carrying the actual finish that contradicts it.
 *
 * ⚠ **It is deliberately NOT part of the vendored coupling.** Build refuses to colour at all
 * when there is no date (`resolveScheduleColouring`), so it never needs this rule; only "a reader
 * that never slides" does, and that reader takes `status` as given. Adding it to `statusAt` would
 * put a branch across the seam that one side could never exercise.
 */
function statusWithoutDataDate(
  dates: Pick<ScheduleStatusEntry, "actualStart" | "actualFinish">,
): ScheduleStatusEntry["status"] {
  if (dates.actualFinish !== null) return "complete";
  if (dates.actualStart !== null) return "inProgress";
  return "notStarted";
}

function entryFrom(
  kind: "phase" | "link",
  key: string,
  members: RowFacts[],
  dataDate: string | null,
): ScheduleStatusEntry {
  const start = members.reduce((min, m) => (m.start < min ? m.start : min), members[0]!.start);
  const finish = members.reduce((max, m) => (m.finish > max ? m.finish : max), members[0]!.finish);

  const starts = members.map((m) => m.actualStart).filter((d): d is string => d !== null);
  const actualStart = starts.length > 0 ? starts.reduce((min, d) => (d < min ? d : min)) : null;

  // ⚠ EVERY member, not any — see the header. One finished task does not finish a phase.
  const finishes = members.map((m) => m.actualFinish);
  const actualFinish = finishes.every((d): d is string => d !== null)
    ? finishes.reduce((max, d) => (d! > max! ? d : max))!
    : null;

  const weight = members.reduce((sum, m) => sum + m.durationDays, 0);
  const percentComplete =
    weight > 0 ? members.reduce((sum, m) => sum + m.percentComplete * m.durationDays, 0) / weight : 0;

  const dates = { start, finish, actualStart, actualFinish };
  return {
    kind,
    key,
    ...dates,
    // ⚠ Clamped rather than trusted: the schema's 0–100 bound would REFUSE a document over a
    // rounding overshoot, and a status document that will not serialize is worse than one
    // reporting 100.000001 as 100.
    percentComplete: Math.min(100, Math.max(0, percentComplete)),
    /**
     * ⚠⚠ **Derived by the same `statusAt` a reader will use**, so the carried status cannot be
     * a second opinion — `scheduleStatus.ts`'s header, and `plan.md` §10.4's condition for
     * carrying it at all.
     */
    status: dataDate === null ? statusWithoutDataDate(dates) : statusAt(dates, dataDate, dataDate),
  };
}

/**
 * Build the document for a sheet.
 *
 * ⚠ **Entries are SORTED — phases before links, then by key.** The document is deterministic
 * and untimestamped (`serializeScheduleStatus`) so that two exports of an unchanged schedule
 * are byte-identical; iteration order over the bindings is not stable enough to promise that,
 * and a `diff` that reorders is a diff nobody reads.
 */
export function buildScheduleStatusDocument(
  sheet: Sheet,
  result: ScheduleResult,
  project: { name: string; number: string },
): ScheduleStatusDocument {
  const facts = factsFor(sheet, result);
  const dataDate = sheet.schedule.dataDate;

  const byPhase = new Map<string, RowFacts[]>();
  for (const fact of facts) {
    if (fact.phase === null) continue;
    const list = byPhase.get(fact.phase) ?? [];
    list.push(fact);
    byPhase.set(fact.phase, list);
  }

  const entries: ScheduleStatusEntry[] = [
    ...[...byPhase.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([phase, members]) => entryFrom("phase", phase, members, dataDate)),
    // ⚠ One entry per LINK, not per row: a link is what Build can resolve. Two rows bound to
    // the same link are aggregated exactly as a phase is, on the same rules.
    ...[...groupByLink(facts).entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([linkId, members]) => entryFrom("link", linkId, members, dataDate)),
  ];

  return {
    schemaVersion: SCHEDULE_STATUS_SCHEMA_VERSION,
    project,
    dataDate,
    entries,
  };
}

function groupByLink(facts: RowFacts[]): Map<string, RowFacts[]> {
  const byLink = new Map<string, RowFacts[]>();
  for (const fact of facts) {
    const list = byLink.get(fact.linkId) ?? [];
    list.push(fact);
    byLink.set(fact.linkId, list);
  }
  return byLink;
}
