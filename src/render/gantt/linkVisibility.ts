/**
 * Which relationship lines to draw — `spec.md` §6.2.
 *
 * "**Relationship lines** with a visibility toggle, a 'critical only' mode, and
 * a 'selected row's chain only' mode — **the one that makes a 4,000-row
 * programme legible**."
 *
 * That parenthetical is the whole reason this module exists. A real programme
 * has more links than bars, and drawing all of them turns the timeline into a
 * grey wash in which no individual dependency can be followed. The modes are not
 * a convenience: on anything above a few hundred rows, "all" is the useless one.
 *
 * Pure: a schedule result and a mode in, a set of edges out. No canvas, so the
 * rule for each mode is testable without rendering anything.
 */

import type { ScheduleResult } from "../../engine/schedule/types";
import { drivenForward, drivingPathBack } from "../../engine/schedule/drivingPath";
import type { LinkMode } from "../../model/view";

// The modes themselves are model vocabulary — the store and `ViewSchema` both
// need them, and `plan.md` §5's dependency rule points that way, not this way.
export { LINK_MODES, type LinkMode } from "../../model/view";

export const LINK_MODE_LABELS: Record<LinkMode, string> = {
  all: "All links",
  critical: "Critical only",
  chain: "Selected chain",
  none: "No links",
};

/** `predecessor>successor`. Opaque — only ever compared, never parsed. */
export type EdgeKey = string;

export function edgeKey(predId: string, succId: string): EdgeKey {
  return `${predId}>${succId}`;
}

/** Every relationship the engine knows about, driving or not. */
function allEdges(result: ScheduleResult): EdgeKey[] {
  const out: EdgeKey[] = [];
  for (const [id, t] of result.tasks) {
    const e = t.explanation;
    if (e.drivingPredecessor) out.push(edgeKey(e.drivingPredecessor.id, id));
    for (const p of e.otherPredecessors) out.push(edgeKey(p.id, id));
  }
  return out;
}

/**
 * The driving chain through a row: everything that drives it, and everything it
 * drives, hop by hop.
 *
 * ⚠ **Both directions.** "The selected row's chain" is what a person means when
 * they ask why a date is what it is AND what moves if it slips — §4.9's panel
 * already answers both halves. A forward-only chain would silently drop the
 * reason the row sits where it does.
 *
 * Follows DRIVING edges only. A row's non-driving predecessors are, by
 * definition, not what put it there; including them would reintroduce the
 * thicket this mode exists to cut through.
 */
function chainEdges(result: ScheduleResult, selectedId: string | null): EdgeKey[] {
  if (!selectedId || !result.tasks.has(selectedId)) return [];

  // ⚠ ONE reader of the driving logic: the same two walks "Trace drivers" / "Trace successors"
  // draw and "Why is this date?" reads (`engine/schedule/drivingPath.ts`). This file walked both
  // directions by hand until the trace was built, and two walks are two answers waiting to differ.
  return [...traceDriverEdges(result, selectedId), ...traceSuccessorEdges(result, selectedId)];
}

/**
 * Backward: the driving predecessors, hop by hop, to the start of the chain — the edges of
 * `drivingPathBack`. ⚠ That walk guards a cycle; §4.4 reports cycles rather than refusing.
 */
export function traceDriverEdges(result: ScheduleResult, id: string): EdgeKey[] {
  const path = drivingPathBack(result, id);
  const out: EdgeKey[] = [];
  for (let i = 1; i < path.length; i++) out.push(edgeKey(path[i - 1].id, path[i].id));
  return out;
}

/**
 * Forward: everything driven by the row, transitively. Not `drivingPathForward` — that follows
 * the single tightest branch to answer "where does a delay go", whereas a chain VIEW should show
 * every row the selection actually drives, or a fork silently loses half the consequence.
 */
export function traceSuccessorEdges(result: ScheduleResult, id: string): EdgeKey[] {
  return drivenForward(result, id).edges.map(([from, to]) => edgeKey(from, to));
}

/**
 * ⚠ "Critical only" keeps an edge when BOTH ends are critical, driving or not.
 *
 * The tighter reading — driving edges between critical rows — would hide a real
 * dependency between two critical tasks whenever some other link happened to be
 * the driver. On a view whose whole purpose is showing the critical path as a
 * followable chain, a missing link reads as "these are unconnected", which is a
 * worse error than one extra line.
 */
function criticalEdges(result: ScheduleResult): EdgeKey[] {
  return allEdges(result).filter((key) => {
    const [predId, succId] = key.split(">");
    return Boolean(result.tasks.get(predId)?.critical && result.tasks.get(succId)?.critical);
  });
}

export interface LinkVisibilityInput {
  result: ScheduleResult;
  mode: LinkMode;
  /** The row the chain mode centres on. Null means nothing is selected. */
  selectedRowId: string | null;
}

/**
 * The edges to draw. Membership is checked per link while rendering, so a `Set`
 * rather than a list.
 */
export function visibleLinks({ result, mode, selectedRowId }: LinkVisibilityInput): Set<EdgeKey> {
  switch (mode) {
    case "none":
      return new Set();
    case "critical":
      return new Set(criticalEdges(result));
    case "chain":
      return new Set(chainEdges(result, selectedRowId));
    case "all":
    default:
      return new Set(allEdges(result));
  }
}
