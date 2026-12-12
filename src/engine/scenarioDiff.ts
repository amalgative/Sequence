/**
 * §4.10's "diff against the live sheet" — rows added, removed, and every date
 * **and cost** movement.
 *
 * ⚠⚠ **The cost half is why this could not be built until 2026-08-12.**
 * `spec.md` §20 puts §4.10 a release phase behind §8, and the reason is this
 * clause: a scenario diff that reported only dates would be missing half of what
 * §4.10 says it shows. §8.2's cost landed the same day.
 *
 * ⚠ Pure, and only possible because the engine is (A3). "What would this fork
 * look like" means scheduling a candidate and diffing — no mutation, no clock.
 * `engine/proposal.ts` states the same thing about the same technique, and this
 * deliberately mirrors its result shape so one renderer can serve both.
 */

import type { Scenario, ScenarioDiff, RowDelta, Forkable } from "../model/scenario";
import type { Resource } from "../model/resource";
import type { AssignmentsByRow } from "../model/assignment";
import { scheduleSheet } from "./bridge";
import { describeCycle } from "./schedule/graph";
import { costMapFor, costReadersFor } from "./cost";
import { toDayIndex } from "../model/dates";
import type { ScheduleResult } from "./schedule/types";
import type { Sheet } from "../model";

/** The row's name — column 0, matching every other surface. */
function nameOf(columns: { id: string }[], rows: { id: string; cells: Record<string, unknown> }[], rowId: string): string {
  const nameCol = columns[0]?.id;
  const row = rows.find((r) => String(r.id) === rowId);
  return String((nameCol && row?.cells[nameCol]) || "(unnamed)");
}

interface Side {
  result: ScheduleResult | null;
  costs: Map<string, { total: number; priced: boolean }>;
}

/**
 * Schedule and cost one side of the comparison.
 *
 * ⚠ Costing follows the LIVE sheet's flag for both sides. A scenario cannot turn
 * costing on by itself — §8.1 makes it a project decision, and a diff whose two
 * halves disagreed about whether money exists would report the entire budget as
 * a movement.
 */
function evaluate(base: Sheet, content: Forkable, pool: Resource[], assignments: AssignmentsByRow): Side {
  const candidate: Sheet = { ...base, ...content };
  const result = scheduleSheet(candidate);
  const costs = new Map<string, { total: number; priced: boolean }>();
  if (result && base.costingEnabled) {
    for (const [rowId, c] of costMapFor(result, assignments, pool, costReadersFor(candidate))) {
      costs.set(rowId, { total: c.total, priced: c.priced });
    }
  }
  return { result, costs };
}

const costOf = (side: Side, rowId: string): number | null => {
  const c = side.costs.get(rowId);
  // ⚠ An unpriced row is `null`, not 0 — otherwise every uncosted row in a
  // scenario reads as a saving of nothing, which clutters a diff with noise.
  return c && c.priced ? c.total : null;
};

const datesOf = (side: Side, rowId: string) => {
  const t = side.result?.tasks.get(rowId);
  return t ? { start: t.start, finish: t.finish } : null;
};

/**
 * §4.10's diff.
 *
 * ⚠ Returns an empty diff rather than an error when nothing differs. "The
 * scenario matches the live programme" is a real and useful answer — a recovery
 * plan that has been merged, say — and a caller given nothing back could not tell
 * it from a failure.
 */
export function diffScenario(
  live: Sheet,
  scenario: Scenario,
  pool: Resource[] = [],
): ScenarioDiff {
  const empty = (blocked?: string): ScenarioDiff => ({
    scenarioId: scenario.id,
    name: scenario.name,
    added: [],
    removed: [],
    changed: [],
    unchangedCount: 0,
    projectFinish: { before: "", after: "", deltaDays: 0 },
    cost: { before: null, after: null, delta: null },
    blocked,
  });

  const before = evaluate(live, live, pool, live.assignments);
  if (!before.result) return empty("The live sheet does not schedule as it stands — fix that before comparing.");
  if (before.result.cycles.length) {
    return empty(
      `The live sheet's logic contains a cycle, so no comparison can be made — ${before.result.cycles.length} found: ` +
        before.result.cycles.map(describeCycle).join("; "),
    );
  }

  /**
   * ⚠ The scenario is costed with the LIVE sheet's assignments, because §7.3's
   * assignments are not forked (see `model/scenario.ts`). A scenario that added
   * a row therefore shows that row's date movement and no cost — stated here so
   * the omission is a known limit rather than a puzzling zero.
   */
  const after = evaluate(live, scenario, pool, live.assignments);
  if (!after.result) return empty(`"${scenario.name}" does not schedule as it stands.`);
  if (after.result.cycles.length) {
    return empty(
      `"${scenario.name}" contains a cycle, so it cannot be compared: ` +
        after.result.cycles.map(describeCycle).join("; "),
    );
  }

  const liveIds = new Set(live.rows.map((r) => String(r.id)));
  const scenarioIds = new Set(scenario.rows.map((r) => String(r.id)));

  const delta = (rowId: string, from: Side | null, to: Side | null): RowDelta => {
    const b = from ? datesOf(from, rowId) : null;
    const a = to ? datesOf(to, rowId) : null;
    const cb = from ? costOf(from, rowId) : null;
    const ca = to ? costOf(to, rowId) : null;
    return {
      rowId,
      // ⚠ The name comes from whichever side HAS the row — a removed row's name
      // lives only on the live sheet, and an added row's only in the scenario.
      name: liveIds.has(rowId)
        ? nameOf(live.columns, live.rows, rowId)
        : nameOf(scenario.columns, scenario.rows, rowId),
      before: b,
      after: a,
      finishDeltaDays: b && a ? toDayIndex(a.finish) - toDayIndex(b.finish) : null,
      costBefore: cb,
      costAfter: ca,
      costDelta: cb !== null && ca !== null ? ca - cb : null,
    };
  };

  const added = [...scenarioIds].filter((id) => !liveIds.has(id)).map((id) => delta(id, null, after));
  const removed = [...liveIds].filter((id) => !scenarioIds.has(id)).map((id) => delta(id, before, null));

  const changed: RowDelta[] = [];
  let unchangedCount = 0;
  for (const id of liveIds) {
    if (!scenarioIds.has(id)) continue;
    const d = delta(id, before, after);
    const datesSame =
      d.before?.start === d.after?.start && d.before?.finish === d.after?.finish;
    const costSame = d.costBefore === d.costAfter;
    if (datesSame && costSame) unchangedCount++;
    else changed.push(d);
  }
  // Largest movement first: a forty-row diff is read from the top.
  changed.sort((x, y) => Math.abs(y.finishDeltaDays ?? 0) - Math.abs(x.finishDeltaDays ?? 0));

  const totalCost = (side: Side, ids: Set<string>): number | null => {
    let sum = 0;
    let any = false;
    for (const id of ids) {
      const c = costOf(side, id);
      if (c !== null) {
        sum += c;
        any = true;
      }
    }
    // ⚠ `null` when NOTHING is costed, so an uncosted programme reports "no
    // figure" rather than a confident zero movement.
    return any ? sum : null;
  };
  const costBefore = totalCost(before, liveIds);
  const costAfter = totalCost(after, scenarioIds);

  return {
    scenarioId: scenario.id,
    name: scenario.name,
    added,
    removed,
    changed,
    unchangedCount,
    projectFinish: {
      before: before.result.projectFinish,
      after: after.result.projectFinish,
      // ⚠ The engine's own indices, not a re-parse of its own output.
      deltaDays: after.result.projectFinishDay - before.result.projectFinishDay,
    },
    cost: {
      before: costBefore,
      after: costAfter,
      delta: costBefore !== null && costAfter !== null ? costAfter - costBefore : null,
    },
  };
}
