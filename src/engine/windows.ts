/**
 * §5.6's **windows analysis** — what moved between two baselines, over a window.
 *
 * > §5.6: *"**Windows analysis** — compare two baselines or two points in history
 * > over a chosen window and attribute the movement to rows. Depth beyond this is
 * > **[OPEN]**; full forensic delay analysis is a specialism and out of scope for
 * > v1."*
 *
 * ## ⚠⚠ This reports MOVEMENT, not causation — and §5.6 licenses that
 *
 * "Attribute the movement to rows" invites a stronger reading than this delivers.
 * Saying *which* row caused the project finish to move needs critical-path
 * reasoning across both states, and a row that slipped three weeks inside its
 * float caused nothing at all. That is forensic delay analysis, which §5.6's own
 * next sentence puts out of scope for v1.
 *
 * So: every row's movement is reported and ranked, with `critical` carried from
 * the later baseline so a reader can tell slippage that mattered from slippage
 * that did not — and the module says plainly that ranking is not blame.
 * `summary.caveat` travels with the result rather than living only here.
 *
 * ## ⚠ Two baselines, not two points in history — and why the second is absent
 *
 * §5.6 offers both. §5.1's baselines are snapshots and compare directly. §13.4's
 * history is a log of **cell-level deltas**, so a point in history is not a
 * schedule: reconstructing one means replaying entries onto the sheet and
 * re-running the engine, and `historyStore` records that a trimmed log is an
 * ordinary state. A reconstruction from a partial log would produce a confident
 * comparison against a programme that never existed, which is worse than not
 * offering it.
 */

import { toDayIndex } from "../model/dates";
import type { Baseline } from "../model/baseline";

/** One row's movement between the two baselines. */
export interface RowMovement {
  rowId: string;
  name: string;
  startBefore: string;
  startAfter: string;
  finishBefore: string;
  finishAfter: string;
  /** Calendar days the finish moved. Positive is later. */
  finishDeltaDays: number;
  startDeltaDays: number;
  /**
   * Whether the row is on the critical path NOW, from the caller's schedule.
   *
   * ⚠⚠ **This is what separates slippage that mattered from slippage that did
   * not** — a row that slipped three weeks inside its float caused nothing. It is
   * `null` when the caller supplied no reader, because a windows analysis over
   * two baselines is answerable without a live schedule and demanding one would
   * make the comparison impossible on a sheet whose logic no longer schedules.
   */
  critical: boolean | null;
  /** §5.1 captures cost with the baseline; `null` where either side is uncosted. */
  costBefore: number | null;
  costAfter: number | null;
  costDelta: number | null;
}

export interface WindowsAnalysis {
  /** Rows in both baselines whose dates or cost moved, worst slip first. */
  moved: RowMovement[];
  /** Rows in both baselines that did not move — a count, not a list. */
  unchangedCount: number;
  /** ⚠ Named rather than dropped: a row added or removed between baselines is a
   *  scope change, which is exactly what a windows analysis is looking for. */
  addedRows: string[];
  removedRows: string[];
  /** The window applied, echoed so a result is self-describing. */
  window: { from: string; to: string } | null;
  /** ⚠ Rows excluded because they fell outside the window. */
  outsideWindow: number;
  summary: {
    slipped: number;
    pulledEarlier: number;
    worstSlipDays: number;
    caveat: string;
  };
  blocked?: string;
}

const CAVEAT =
  "This reports movement, not causation. A row that slipped inside its float caused nothing; saying which row moved the project finish is forensic delay analysis, which is out of scope for this version. `critical` is carried from the later baseline so slippage that mattered can be told from slippage that did not.";

/**
 * Compare two baselines.
 *
 * ⚠ `before` and `after` are the caller's ordering, not a date comparison. §5.1
 * lets a baseline be named and dated freely, and "compare Rev A with Rev C" is
 * the question — inferring direction from `takenAt` would silently reverse every
 * sign the first time somebody compared a re-issued baseline.
 *
 * ⚠ A row is IN the window when either of its spans overlaps it. Filtering on one
 * side only would drop exactly the rows that moved into or out of the period,
 * which are the interesting ones.
 */
export function compareBaselines(
  before: Baseline,
  after: Baseline,
  nameOf: (rowId: string) => string,
  window?: { from: string; to: string } | null,
  criticalIn?: (rowId: string) => boolean,
): WindowsAnalysis {
  if (before.id === after.id) {
    return {
      moved: [],
      unchangedCount: 0,
      addedRows: [],
      removedRows: [],
      window: window ?? null,
      outsideWindow: 0,
      summary: { slipped: 0, pulledEarlier: 0, worstSlipDays: 0, caveat: CAVEAT },
      blocked: "Both sides are the same baseline, so there is nothing to compare.",
    };
  }

  const beforeIds = new Set(Object.keys(before.rows));
  const afterIds = new Set(Object.keys(after.rows));

  /**
   * ⚠ Named `beforeSpan` / `afterSpan` rather than `a` / `b`, which shadowed the
   * outer loop's `a` and `b` with the OPPOSITE meaning — `overlaps(b, a)` read as
   * though it swapped them. A mutation checking only one side survived, and the
   * naming is why it was hard to see.
   */
  const overlaps = (
    beforeSpan: { start: string; finish: string },
    afterSpan: { start: string; finish: string },
  ) => {
    if (!window) return true;
    const from = toDayIndex(window.from);
    const to = toDayIndex(window.to);
    const hit = (s: { start: string; finish: string }) =>
      toDayIndex(s.finish) >= from && toDayIndex(s.start) <= to;
    return hit(beforeSpan) || hit(afterSpan);
  };

  const moved: RowMovement[] = [];
  let unchangedCount = 0;
  let outsideWindow = 0;

  for (const rowId of beforeIds) {
    const b = before.rows[rowId];
    const a = after.rows[rowId];
    if (!a) continue;

    if (!overlaps(b, a)) {
      outsideWindow++;
      continue;
    }

    const finishDeltaDays = toDayIndex(a.finish) - toDayIndex(b.finish);
    const startDeltaDays = toDayIndex(a.start) - toDayIndex(b.start);
    // ⚠ `null` where either side is uncosted — §5.1's blank-is-not-zero rule.
    // A baseline taken before §8 existed has no cost, and reporting the other
    // side's figure as the movement would invent an overspend.
    const costDelta =
      b.cost !== null && a.cost !== null ? a.cost - b.cost : null;

    if (finishDeltaDays === 0 && startDeltaDays === 0 && (costDelta === null || costDelta === 0)) {
      unchangedCount++;
      continue;
    }

    moved.push({
      rowId,
      name: nameOf(rowId),
      startBefore: b.start,
      startAfter: a.start,
      finishBefore: b.finish,
      finishAfter: a.finish,
      finishDeltaDays,
      startDeltaDays,
      critical: criticalIn ? criticalIn(rowId) : null,
      costBefore: b.cost,
      costAfter: a.cost,
      costDelta,
    });
  }

  // Worst slip first — a windows analysis is read from the top.
  moved.sort((x, y) => y.finishDeltaDays - x.finishDeltaDays || x.rowId.localeCompare(y.rowId));

  const addedRows = [...afterIds].filter((id) => !beforeIds.has(id));
  const removedRows = [...beforeIds].filter((id) => !afterIds.has(id));

  return {
    moved,
    unchangedCount,
    addedRows,
    removedRows,
    window: window ?? null,
    outsideWindow,
    summary: {
      slipped: moved.filter((m) => m.finishDeltaDays > 0).length,
      pulledEarlier: moved.filter((m) => m.finishDeltaDays < 0).length,
      worstSlipDays: moved.length ? Math.max(0, moved[0].finishDeltaDays) : 0,
      caveat: CAVEAT,
    },
  };
}
