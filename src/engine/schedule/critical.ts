/**
 * Which rows "Show only critical" keeps — `spec.md` §4.3 read through §3.4.
 *
 * §4.3: **Critical** is `Total Float ≤ threshold`, and a finished row is never critical. The engine
 * already decides that per row (`TaskResult.critical`, threshold included), so this adds no second
 * opinion about float — only the one decision a FILTER has to make that the flag does not:
 *
 * ⚠⚠ **A summary never matches by itself.** §3.4 says a match brings its descendants, so a summary
 * that matched because its rolled-up float is zero would drag every child in — the near-critical
 * and the slack ones too — and "critical only" would show the whole phase. Summaries still appear,
 * greyed and uncounted, as the CONTEXT of a critical row beneath them (`model/arrange.ts`, rule 1),
 * which is the context a person filtering wants: which phase this critical work belongs to.
 */

import type { ScheduleResult } from "./types";

/** `true` for a row "Show only critical" keeps. Rows the schedule does not know are not critical. */
export function criticalFilterMatch(result: ScheduleResult | null): (rowId: string) => boolean {
  return (rowId) => {
    const t = result?.tasks.get(rowId);
    return Boolean(t && t.critical && t.role !== "summary");
  };
}
