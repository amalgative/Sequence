/**
 * Which bars and links the Gantt draws at full strength while a critical-path lens is on — and,
 * by omission, which it mutes. Decided 2026-10-03: *Highlight critical path* and *Trace drivers*.
 *
 * §6.2 already styles a critical bar in the danger colour and a critical driving link heaviest.
 * On a real programme that is not enough to SEE the path: the critical chain is one strand among
 * hundreds. The lens leaves that styling exactly as it is and mutes everything that is NOT on the
 * strand, so the path pops while every other bar keeps its place (muted, never hidden — hiding is
 * "Show only critical", a filter).
 *
 * Pure: a schedule result and the view's two settings in, two sets out. The canvas multiplies a
 * muted bar's and link's alpha and reads nothing else from here, so which rows and links stay
 * bright is testable without drawing anything.
 */

import type { ScheduleResult } from "../../engine/schedule/types";
import { linkState } from "../../model/linkStyle";
import { drivenForward, drivingPathBack } from "../../engine/schedule/drivingPath";
import { edgeKey, traceDriverEdges, traceSuccessorEdges, type EdgeKey } from "./linkVisibility";

/** How much of its ordinary opacity a muted bar or link keeps — present, clearly subordinate. */
export const MUTED_ALPHA = 0.22;

export interface Emphasis {
  /** Rows drawn at full strength. Every other row is muted. */
  rows: ReadonlySet<string>;
  /** Links drawn at full strength — and drawn whatever the link mode, so the strand reads whole. */
  links: ReadonlySet<EdgeKey>;
}

export interface EmphasisInput {
  result: ScheduleResult;
  highlightCritical: boolean;
  trace: { rowId: string; direction: "drivers" | "successors" | "both" } | null;
}

/**
 * The bright set, or `null` when no lens is on (nothing muted — the ordinary Gantt).
 *
 * ⚠ **A trace WINS over the critical highlight** while both are on. The trace is the narrower,
 * later question ("what drives THIS?"), and drawing the whole critical path bright beside it
 * would bury the answer. Clearing the trace (Esc) returns to the highlight underneath.
 * ⚠ A trace of a row the schedule no longer holds (deleted since) is ignored, not drawn as
 * "everything muted" — a screen of grey bars with nothing bright reads as a fault.
 */
export function ganttEmphasis({ result, highlightCritical, trace }: EmphasisInput): Emphasis | null {
  if (trace && result.tasks.has(trace.rowId)) {
    if (trace.direction === "drivers") {
      // One reader with "Why is this date?" — the chain of driving predecessors, hop by hop.
      return {
        rows: new Set(drivingPathBack(result, trace.rowId).map((h) => h.id)),
        links: new Set(traceDriverEdges(result, trace.rowId)),
      };
    }
    if (trace.direction === "both") {
      return {
        rows: new Set([
          ...drivingPathBack(result, trace.rowId).map((h) => h.id),
          ...drivenForward(result, trace.rowId).rows,
        ]),
        links: new Set([
          ...traceDriverEdges(result, trace.rowId),
          ...traceSuccessorEdges(result, trace.rowId),
        ]),
      };
    }
    return {
      rows: new Set(drivenForward(result, trace.rowId).rows),
      links: new Set(traceSuccessorEdges(result, trace.rowId)),
    };
  }
  if (!highlightCritical) return null;
  const rows = new Set<string>();
  const links = new Set<EdgeKey>();
  for (const [id, t] of result.tasks) {
    if (t.critical) rows.add(id);
    const d = t.explanation.drivingPredecessor;
    if (!d) continue;
    // ⚠ §6.2's own rule for "critical" on a line — DRIVING, both ends critical (`linkState`). A
    // non-driving link between two critical rows is not on the path, and brightening it would
    // draw a chain the engine never computed.
    const state = linkState({
      driving: true,
      predecessorCritical: result.tasks.get(d.id)?.critical ?? false,
      successorCritical: t.critical,
    });
    if (state === "critical") links.add(edgeKey(d.id, id));
  }
  return { rows, links };
}

/** The alpha multiplier for a row: 1 when nothing is muted or the row is bright. */
export function rowEmphasisAlpha(emphasis: Emphasis | null, rowId: string): number {
  return !emphasis || emphasis.rows.has(rowId) ? 1 : MUTED_ALPHA;
}

/** The alpha multiplier for a link, by the same rule. */
export function linkEmphasisAlpha(emphasis: Emphasis | null, key: EdgeKey): number {
  return !emphasis || emphasis.links.has(key) ? 1 : MUTED_ALPHA;
}
