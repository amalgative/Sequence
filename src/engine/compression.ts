/**
 * §5.6's **compression assistant** — candidate rows for shortening a programme.
 *
 * > §5.6: *"lists candidate rows on the critical path with their duration, float,
 * > assigned resources and, where costing is on, the cost to crash. **It ranks
 * > and proposes; it does not act.**"*
 *
 * ⚠⚠ **Unblocked by today's own work.** Three of its four inputs did not exist
 * this morning: §7.3's assignments and §8.2's cost both landed 2026-08-12, and
 * the critical path and float have been there since Phase 1. Row 6.12 read ⬜
 * because of the first two.
 *
 * ⚠ "It ranks and proposes; it does not act" is `plan.md` invariant 4 again,
 * stated for a third feature. This returns a ranked list and mutates nothing —
 * and unlike levelling and scenario merge it is a READ, because compressing a
 * row means editing its duration, which is an ordinary edit a person makes.
 *
 * ## ⚠⚠ What "cost to crash" is NOT, and why
 *
 * §5.6 names it and **defines no crash model**. Crashing means shortening a row
 * by adding resource, and what that costs depends on §7.4's duration triangle —
 * `Work = Duration × Units`, and which of the three is held. §7.4 is unbuilt, so
 * there is no answer to "what would two more people do to this duration".
 *
 * So this reports the row's **daily cost rate** — cost ÷ working days, a fact
 * derived from figures that exist — and does not invent a crash cost. Inventing
 * one would put a number in front of somebody deciding what to compress, which
 * is the one place a made-up figure does real damage. The gap is named in
 * `costToCrash: null` with a reason rather than left as a plausible zero.
 */

import type { ScheduleResult } from "./schedule/types";
import { describeCycle } from "./schedule/graph";
import type { Resource } from "../model/resource";
import type { AssignmentsByRow } from "../model/assignment";
import { assignmentsFor } from "../model/assignment";
import { resolveResource } from "../model/resource";
import type { RowCost } from "./cost";

export interface CompressionCandidate {
  rowId: string;
  name: string;
  /** Working days, as the engine scheduled it. */
  durationDays: number;
  totalFloat: number;
  /** §5.6's "assigned resources" — named, so the list is actionable. */
  resources: string[];
  /** The row's total cost, or `null` where it is unpriced (§8.2). */
  cost: number | null;
  /**
   * Cost per working day — cost ÷ duration. A FACT about the row as it stands.
   *
   * ⚠ Not the cost to crash. See the header: §5.6 names that and defines no
   * model for it, and §7.4's duration triangle — which would say what adding
   * resource does to duration — is unbuilt.
   */
  dailyCost: number | null;
  /**
   * ⚠ Always `null` today, with the reason attached. Kept as a field rather than
   * omitted so the shape does not change when §7.4 lands, and so a caller
   * rendering the list has somewhere to show why the column is empty.
   */
  costToCrash: null;
}

export interface CompressionReport {
  candidates: CompressionCandidate[];
  /** Why `costToCrash` is empty on every row. */
  costToCrashNote: string;
  blocked?: string;
}

const CRASH_NOTE =
  "Cost to crash is not computed: there is no crash model yet, so nothing here can price SHORTENING a row. The daily cost shown is the row's current rate, not the cost of compressing it.";

/**
 * §5.6's ranked candidates.
 *
 * ⚠⚠ **Only the CRITICAL path.** Shortening a row with float moves nothing —
 * §4.3's float is precisely the slack before the project finish reacts — so a
 * compression list that included them would send somebody to spend money on a
 * row whose duration is not the constraint. That is the mistake the whole
 * feature exists to prevent.
 *
 * ⚠ Summaries and completed rows are excluded, as they are from `rowCosts`,
 * §5.3's alerts and the CPM passes: a summary's duration is its children's, and
 * finished work cannot be shortened.
 *
 * ⚠ Ranked by DURATION descending — the longest critical row is where the most
 * time is available. Ties break on row id so a report is reproducible; a ranking
 * that shuffled between runs could not be reviewed.
 */
export function compressionCandidates(
  result: ScheduleResult,
  nameOf: (rowId: string) => string,
  assignments: AssignmentsByRow = {},
  pool: Resource[] = [],
  costs: Map<string, RowCost> = new Map(),
): CompressionReport {
  if (result.cycles.length) {
    return {
      candidates: [],
      costToCrashNote: CRASH_NOTE,
      /**
       * ⚠⚠ **THIS SAID *"The cycle report names them"* AND THERE WAS NO CYCLE REPORT.**
       * No surface, no action, nothing — the same shape as `CostPanel` naming a costing
       * control that did not exist. **The cycles are right here**, so they are named in
       * place rather than the reader being sent somewhere. §4.4 asks for the loop with
       * its relationship types, never a count.
       */
      blocked:
        `The logic contains a cycle, so there is no critical path to compress — ${result.cycles.length} found: ` +
        result.cycles.map(describeCycle).join("; "),
    };
  }

  const candidates: CompressionCandidate[] = [];
  for (const [rowId, task] of result.tasks) {
    if (!task.critical) continue;
    // ⚠ `totalFloat === null` IS `complete` (a finished row has no float,
    // 2026-10-02); tested separately only so the type narrows to a number.
    if (task.role === "summary" || task.status === "complete" || task.totalFloat === null) continue;
    // ⚠ A milestone or hammock has no authored duration to shorten.
    if (task.role === "milestone" || task.role === "hammock") continue;

    const cost = costs.get(rowId);
    const priced = cost?.priced ? cost.total : null;
    const durationDays = task.remainingDays > 0 ? task.remainingDays : 0;

    candidates.push({
      rowId,
      name: nameOf(rowId),
      durationDays,
      totalFloat: task.totalFloat,
      resources: assignmentsFor(assignments, rowId).map(
        (a) => resolveResource(pool, a.resourceId)?.name ?? "Unknown resource",
      ),
      cost: priced,
      // ⚠ Guarded: a zero-day row would divide by zero and report Infinity per
      // day, which reads as "infinitely expensive to touch".
      dailyCost: priced !== null && durationDays > 0 ? priced / durationDays : null,
      costToCrash: null,
    });
  }

  candidates.sort((a, b) => b.durationDays - a.durationDays || a.rowId.localeCompare(b.rowId));
  return { candidates, costToCrashNote: CRASH_NOTE };
}

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** Serialize critical-path compression candidates to RFC 4180 CSV. */
export function compressionReportToCsv(report: CompressionReport): string {
  const header = ["RowId", "Task", "DurationDays", "Resources", "Cost", "DailyCost"].join(",");
  const rows = report.candidates.map((c) =>
    [
      c.rowId,
      c.name,
      String(c.durationDays),
      c.resources.join("; "),
      c.cost === null ? "" : c.cost.toFixed(2),
      c.dailyCost === null ? "" : c.dailyCost.toFixed(2),
    ]
      .map(csvCell)
      .join(","),
  );
  return [header, ...rows].join("\r\n");
}
