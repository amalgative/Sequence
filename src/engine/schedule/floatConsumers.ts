import type { ScheduleResult } from "./types";
import type { RelationshipType } from "../../model";
import { drivingPathForward } from "./drivingPath";

/**
 * WHAT WOULD CONSUME THIS ROW'S FLOAT — `spec.md` §4.9 item 4, ROADMAP 3.4.
 *
 * The clause is *"**Total and free float**, and what would consume them"*, and
 * until now the panel showed the two numbers and stopped. ⛔ **A float figure on
 * its own is the least actionable number in the panel**: `7d` tells a reviewer
 * how much room there is and nothing about what is holding the other end of it,
 * which is the half they came to find out. §4.9's own framing — *"the answer to
 * why did this move?"* — is not served by a quantity with no subject.
 *
 * ## ⚠⚠ THE TWO FLOATS HAVE DIFFERENT ANSWERS, AND CONFLATING THEM IS THE TRAP
 *
 * **Free float** is measured against the row's own successors: spend it and the
 * next row starts late. The subject is a row, usually one hop away.
 * **Total float** is measured against the end of the chain: spend it and the
 * project finish moves. The subject is whatever sits at the end of the driving
 * path, which may be twenty hops away and is frequently not a successor of this
 * row at all.
 *
 * ▶ So they are computed by two different routes on purpose, and **neither is
 * recomputed here**. Free float's subject comes from the engine's own minimum —
 * `Explanation.freeFloatBoundBy`, the argmin of the loop that produced the
 * number. Total float's comes from `drivingPathForward`, which already walks the
 * chain for item 5. ⚠ A second traversal that disagreed with the engine would be
 * worse than absent — `drivingPath.ts` states that rule and this obeys it.
 */

export interface FloatConsumer {
  /** How much room there is, in days — the float itself, repeated so a caller
   *  cannot show a subject beside the wrong number. */
  days: number;
  /** What sits at the other end. */
  against:
    | { kind: "successor"; id: string; type: RelationshipType; andOthers: number }
    | { kind: "row"; id: string; hops: number }
    | { kind: "projectFinish" };
}

/**
 * What free float is measured against, or `null` when the row has none to spend.
 *
 * ⚠ `null` and *"0 days against row 12"* are DIFFERENT ANSWERS and the panel
 * must not print the same sentence for both. A row with no successors has free
 * float running to the project finish and nothing to name; a row driving a
 * successor has zero free float and a very specific thing to name.
 */
export function freeFloatConsumer(result: ScheduleResult, id: string): FloatConsumer | null {
  const t = result.tasks.get(id);
  // ⚠ A FINISHED row has no float (`null`, 2026-10-02), so nothing can consume it.
  if (!t || t.freeFloat === null) return null;
  const bound = t.explanation?.freeFloatBoundBy;
  if (!bound) {
    /*
     * ⚠ No successor. `schedule.ts` measures free float to the project finish in
     * exactly this case, so that is what is named — not "nothing", which would
     * read as "this number means nothing" rather than "nothing is waiting on it".
     */
    return { days: t.freeFloat, against: { kind: "projectFinish" } };
  }
  return {
    days: t.freeFloat,
    against: { kind: "successor", id: bound.id, type: bound.type, andOthers: bound.andOthers },
  };
}

/**
 * What total float is measured against: the far end of the chain this row drives.
 *
 * ⚠⚠ **The last hop is not always the project finish**, and saying "the project
 * finish" unconditionally would be a guess dressed as an explanation. A chain can
 * end at a row whose own late dates are held by a constraint or a deadline, and
 * that row is what a reviewer has to go and look at. The path's terminus is
 * reported by id; the panel already knows how to name and link a row.
 */
export function totalFloatConsumer(result: ScheduleResult, id: string): FloatConsumer | null {
  const t = result.tasks.get(id);
  // ⚠ A FINISHED row has no float (`null`, 2026-10-02), so nothing can consume it.
  if (!t || t.totalFloat === null) return null;
  const path = drivingPathForward(result, id);
  const last = path[path.length - 1];
  /*
   * ⚠ A path of one is this row alone — it drives nothing, so its total float
   * runs to the project finish. ⚠ `last.id === id` covers the same case
   * defensively, because a one-element path and a path that loops back to its own
   * start would otherwise produce "delaying this row delays this row".
   */
  if (!last || last.id === id) return { days: t.totalFloat, against: { kind: "projectFinish" } };
  return { days: t.totalFloat, against: { kind: "row", id: last.id, hops: Math.max(0, path.length - 1) } };
}
