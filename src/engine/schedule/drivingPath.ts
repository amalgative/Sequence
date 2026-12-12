/**
 * The driving path — `spec.md` §4.9 item 5, ROADMAP 3.4.
 *
 * "**The chain to the project finish** — the driving path from this row forward,
 * walkable one hop at a time."
 *
 * §4.9 says the panel "is the answer to *why did this move?*, which is the
 * question every schedule review actually consists of". Items 1–4 answer why
 * this row sits where it does. **This one answers what it costs**: pull the
 * chain forward and you see the thing at the end of it, which is the sentence
 * that ends the argument — "that fortnight lands on the handover date".
 *
 * Pure, and derived entirely from the explanations the engine already emits
 * (invariant 3). No second traversal of the logic and no second opinion about
 * what is driving what: if this disagreed with the engine it would be worse than
 * absent.
 */

import type { RelationshipType } from "../../model";
import type { ScheduleResult } from "./types";

export interface DrivingHop {
  id: string;
  /** How the PREVIOUS row drives this one. Absent on the first hop. */
  type?: RelationshipType;
  lagDays?: number;
  /** The lag counts calendar days (`+3ed`). Present only when it does. */
  lagElapsed?: true;
  /** ⚠ `null` on a finished row — it has no float (`TaskResult.totalFloat`). */
  totalFloat: number | null;
  critical: boolean;
  start: string;
  finish: string;
}

/**
 * The chain of rows driven forward from `fromId`, ending where nothing is driven
 * any further — normally the project finish.
 *
 * Where a row drives several successors the chain follows the **tightest** one:
 * least total float, then the one finishing latest. That is the hop a delay
 * actually travels down, and offering an arbitrary branch would answer the
 * question with a coin toss.
 *
 * The first element is `fromId` itself, so the result reads as a path rather
 * than as a list of consequences with the subject missing.
 */
export function drivingPathForward(result: ScheduleResult, fromId: string): DrivingHop[] {
  // successor id → the row that drives it, from the engine's own explanations.
  const drivenBy = new Map<string, { by: string; type: RelationshipType; lagDays: number; lagElapsed?: true }>();
  for (const [id, t] of result.tasks) {
    const d = t.explanation.drivingPredecessor;
    if (d) drivenBy.set(id, { by: d.id, type: d.type, lagDays: d.lagDays, ...(d.lagElapsed ? { lagElapsed: true as const } : {}) });
  }
  // Invert it once: driver → everything it drives.
  const drives = new Map<string, string[]>();
  for (const [id, d] of drivenBy) {
    if (!drives.has(d.by)) drives.set(d.by, []);
    drives.get(d.by)!.push(id);
  }

  const hop = (id: string, via?: { type: RelationshipType; lagDays: number; lagElapsed?: true }): DrivingHop | null => {
    const t = result.tasks.get(id);
    if (!t) return null;
    return {
      id,
      type: via?.type,
      lagDays: via?.lagDays,
      ...(via?.lagElapsed ? { lagElapsed: true as const } : {}),
      totalFloat: t.totalFloat,
      critical: t.critical,
      start: t.start,
      finish: t.finish,
    };
  };

  const start = hop(fromId);
  if (!start) return [];
  const path: DrivingHop[] = [start];

  // A cycle cannot reach here — `schedule()` refuses to schedule one — but a
  // guard costs nothing and an infinite walk in a UI panel costs everything.
  const seen = new Set<string>([fromId]);
  let current = fromId;

  for (;;) {
    const next = drives.get(current) ?? [];
    if (next.length === 0) break;
    const best = next
      .filter((id) => !seen.has(id))
      .sort((a, b) => {
        const ta = result.tasks.get(a)!;
        const tb = result.tasks.get(b)!;
        // ⚠ A finished row (float `null`) sorts LAST: a delay cannot travel into
        // history. `Infinity - Infinity` is NaN, which `||` passes to the tiebreak.
        const fa = ta.totalFloat ?? Infinity;
        const fb = tb.totalFloat ?? Infinity;
        return fa - fb || tb.finish.localeCompare(ta.finish);
      })[0];
    if (!best) break;
    const via = drivenBy.get(best)!;
    const h = hop(best, via);
    if (!h) break;
    path.push(h);
    seen.add(best);
    current = best;
  }
  return path;
}

/**
 * The chain of rows that DRIVE `toId`, back to where nothing drives any further — normally the
 * first activity of the programme. The question "Trace drivers" answers: what put this row here?
 *
 * ⚠ **Read from the same explanations as `drivingPathForward` and the "Why is this date?" panel**
 * (each row's `drivingPredecessor`), so the trace on the timeline and the panel cannot name
 * different drivers. Backwards there is no fork to choose between: a row has at most one driver.
 *
 * Ordered as the chain reads — the earliest row FIRST and `toId` LAST — so "Excavate → … → Cure"
 * comes out in the order a person says it. Each hop's `type`/`lagDays` is how the PREVIOUS hop
 * drives it, as in `drivingPathForward`; the first hop has none.
 *
 * ⚠ A cycle is guarded: §4.4 reports a cycle rather than refusing, and the last valid result can
 * still reach here — an unguarded walk would hang the render loop that draws the trace.
 */
export function drivingPathBack(result: ScheduleResult, toId: string): DrivingHop[] {
  const at = (id: string) => result.tasks.get(id);
  if (!at(toId)) return [];
  const ids: string[] = [toId];
  const seen = new Set<string>([toId]);
  for (let cursor = toId; ; ) {
    const d = at(cursor)?.explanation.drivingPredecessor;
    if (!d || seen.has(d.id) || !at(d.id)) break;
    seen.add(d.id);
    ids.push(d.id);
    cursor = d.id;
  }
  ids.reverse();
  return ids.map((id, i) => {
    const t = at(id)!;
    // How the previous hop drives this one — this row's own driving predecessor, which IS that hop.
    const via = i > 0 ? t.explanation.drivingPredecessor : null;
    return {
      id,
      ...(via ? { type: via.type, lagDays: via.lagDays, ...(via.lagElapsed ? { lagElapsed: true as const } : {}) } : {}),
      totalFloat: t.totalFloat,
      critical: t.critical,
      start: t.start,
      finish: t.finish,
    };
  });
}

/**
 * Everything `fromId` drives, transitively — every row a slip here would push, and the driving
 * links between them. The question "Trace successors" answers.
 *
 * ⚠ **Not `drivingPathForward`**, which follows the single tightest branch to answer "where does a
 * delay END UP". A trace has to show every row the selection actually drives, or a fork silently
 * loses half the consequence. Same explanations, same direction, every branch.
 *
 * `rows` starts with `fromId`; `edges` are `[driver, driven]` pairs, breadth-first.
 */
export function drivenForward(result: ScheduleResult, fromId: string): { rows: string[]; edges: [string, string][] } {
  if (!result.tasks.has(fromId)) return { rows: [], edges: [] };
  const drives = new Map<string, string[]>();
  for (const [id, t] of result.tasks) {
    const d = t.explanation.drivingPredecessor;
    if (!d) continue;
    if (!drives.has(d.id)) drives.set(d.id, []);
    drives.get(d.id)!.push(id);
  }
  const rows = [fromId];
  const edges: [string, string][] = [];
  const seen = new Set<string>([fromId]);
  for (let i = 0; i < rows.length; i++) {
    const id = rows[i];
    for (const next of drives.get(id) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      edges.push([id, next]);
      rows.push(next);
    }
  }
  return { rows, edges };
}

/**
 * How far the chain reaches, in the only terms that matter in a review: the last
 * row on it and whether the whole path is critical.
 *
 * A path that is critical end to end means a day lost here is a day lost at the
 * end. One with float somewhere in it does not, and saying so is the difference
 * between a warning and a scare.
 */
export function drivingPathSummary(path: DrivingHop[]): {
  hops: number;
  endsAt: string | null;
  endDate: string | null;
  criticalThroughout: boolean;
} {
  const last = path[path.length - 1];
  return {
    hops: Math.max(0, path.length - 1),
    endsAt: last?.id ?? null,
    endDate: last?.finish ?? null,
    criticalThroughout: path.length > 0 && path.every((h) => h.critical),
  };
}
