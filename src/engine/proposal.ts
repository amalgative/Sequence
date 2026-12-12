/**
 * Bulk date movement, as a proposal — `plan.md` invariant 4 and §3.1.
 *
 * "**Bulk date movement always proposes a diff.** Levelling, scenario merge and
 * progress-from-actuals share one accept/reject mechanism (`spec.md` §7.6).
 * Product-wide rule, implemented once."
 *
 * ⚠ **This is the "implemented once".** §3.1's `proposal` guard has existed and
 * been tested since Phase 0 and NOTHING used it — 71 registered actions, not one
 * carrying a guard — because levelling and scenario merge were Phase 6+. But
 * `schedule.setDataDate` moves dates in bulk TODAY: its own description says it
 * "re-forecasts every in-progress row's remainder". It shipped as a plain
 * mutate, so an agent could re-forecast a whole programme in one call with
 * nothing shown to anyone. This module is what it proposes with, and levelling
 * and scenario merge are meant to reuse it rather than grow their own.
 *
 * ⚠ **Levelling did, on 2026-08-12** — `engine/levelling.ts` returns this shape
 * field for field and `schedule.level` carries the same `proposal` guard, so a UI
 * that can render one can render the other. Scenario merge (6.11) is still the
 * outstanding half of that sentence.
 *
 * ⚠ **Pure, and only possible because the engine is** (A3). Computing "what
 * would happen" means running the schedule against a candidate sheet and
 * diffing — no mutation, no clock, no undo entry. A3's purity is load-bearing
 * here rather than tidy, exactly as it claims to be.
 */

import type { Sheet } from "../model";
import { scheduleSheet } from "./bridge";
import type { ScheduleResult } from "./schedule/types";
import { toDayIndex } from "../model/dates";

/** Calendar days from `a` to `b`. Negative pulls earlier. */
const daysBetween = (a: string, b: string) => toDayIndex(b) - toDayIndex(a);

/** One row whose dates would move. */
export interface DateChange {
  rowId: string;
  /** The row's name, so a diff is readable without a second lookup. */
  name: string;
  before: { start: string; finish: string };
  after: { start: string; finish: string };
  /** Calendar days the FINISH moves. Negative pulls earlier. */
  finishDeltaDays: number;
}

export interface DateProposal {
  /** What the caller asked for, echoed so an accepted diff is self-describing. */
  change: { dataDate: string };
  changes: DateChange[];
  /** Rows the engine scheduled whose dates do not move. */
  unchangedCount: number;
  /** Project finish before and after — the number a programme is judged on. */
  projectFinish: { before: string; after: string; deltaDays: number };
  /**
   * ⚠ Surfaced rather than swallowed (invariant 8). A proposal computed from a
   * sheet the engine could not schedule — a cycle, say — is not a proposal, and
   * saying so beats returning an empty change list that reads as "nothing moves".
   */
  blocked?: string;
}

/** The row's name — column 0, matching every other surface. */
function nameOf(sheet: Sheet, rowId: string): string {
  const nameCol = sheet.columns[0]?.id;
  const row = sheet.rows.find((r) => r.id === rowId);
  return String((nameCol && row?.cells[nameCol]) || "(unnamed)");
}

function diff(sheet: Sheet, before: ScheduleResult, after: ScheduleResult): DateChange[] {
  const out: DateChange[] = [];
  for (const [rowId, a] of after.tasks) {
    const b = before.tasks.get(rowId);
    // A row the previous run did not schedule has nothing to move FROM. It is
    // not a change, and pretending otherwise would put every newly-scheduled
    // row in a diff about the data date.
    if (!b) continue;
    if (b.start === a.start && b.finish === a.finish) continue;
    out.push({
      rowId,
      name: nameOf(sheet, rowId),
      before: { start: b.start, finish: b.finish },
      after: { start: a.start, finish: a.finish },
      finishDeltaDays: daysBetween(b.finish, a.finish),
    });
  }
  // Largest movement first: a forty-row diff is read from the top, and the row
  // that moved three weeks matters more than the one that moved a day.
  return out.sort((x, y) => Math.abs(y.finishDeltaDays) - Math.abs(x.finishDeltaDays));
}

/**
 * What moving the data date to `dataDate` would do — computed, not applied.
 *
 * ⚠ Returns the diff even when it is EMPTY. "Nothing moves" is a real and
 * useful answer, and a caller that got nothing back could not tell it apart
 * from a failure.
 */
export function proposeDataDate(sheet: Sheet, dataDate: string): DateProposal {
  const before = scheduleSheet(sheet);
  const after = scheduleSheet({ ...sheet, schedule: { ...sheet.schedule, dataDate } });

  if (!before || !after) {
    return {
      change: { dataDate },
      changes: [],
      unchangedCount: 0,
      projectFinish: { before: "", after: "", deltaDays: 0 },
      blocked: !before
        ? "This sheet does not schedule as it stands — fix that before moving the data date."
        : "Moving the data date leaves the sheet unschedulable.",
    };
  }

  if (before.cycles.length || after.cycles.length) {
    return {
      change: { dataDate },
      changes: [],
      unchangedCount: 0,
      projectFinish: { before: before.projectFinish, after: after.projectFinish, deltaDays: 0 },
      blocked: `The logic contains a cycle, so no dates can be proposed — ${
        (after.cycles.length ? after : before).cycles.length
      } found, and each is named.`,
    };
  }

  const changes = diff(sheet, before, after);
  return {
    change: { dataDate },
    changes,
    unchangedCount: after.tasks.size - changes.length,
    projectFinish: {
      before: before.projectFinish,
      after: after.projectFinish,
      deltaDays: daysBetween(before.projectFinish, after.projectFinish),
    },
  };
}
