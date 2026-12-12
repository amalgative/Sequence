/**
 * The dependency graph — `spec.md` §4.4, ROADMAP 1.3 and 1.4.
 *
 * Two jobs: order the rows for the forward pass, and — when that is impossible —
 * **say exactly which rows form the loop.**
 *
 * §4.4 is deliberate about this. "Circular reference found" is what every other
 * tool says, and it is useless on a four-hundred-row programme: the scheduler
 * then bisects the logic by hand for an afternoon. Reporting the full cycle,
 * row by row with the relationship types, turns that afternoon into a glance.
 * So cycle detection here is Tarjan's SCC algorithm rather than the cheaper
 * "topological sort failed" check, because only the former knows *who*.
 */

import type { Cycle, Link, TaskInput } from "./types";
import type { RelationshipType } from "../../model";

export interface Graph {
  /** Row id → the links pointing *into* it. */
  predecessors: Map<string, Link[]>;
  /**
   * Row id → ids that depend on it, with the WHOLE link.
   *
   * ⚠ `lagElapsed` included. It was dropped here until 2026-10-03, so the backward pass, which
   * reads links from this side, could not honour an elapsed lag however it tried (`linkMirror.test.ts`).
   */
  successors: Map<string, SuccessorEdge[]>;
  /** Forward-pass order. Empty when `cycles` is non-empty. */
  order: string[];
  cycles: Cycle[];
  /** Predecessor ids that do not exist. Reported, never silently dropped. */
  danglingLinks: { from: string; to: string }[];
}

/** A link seen from its predecessor: the successor's id, and every field of the link but `from`. */
export interface SuccessorEdge {
  id: string;
  type: RelationshipType;
  lagDays: number;
  lagElapsed?: boolean;
}

export function buildGraph(tasks: TaskInput[]): Graph {
  const ids = new Set(tasks.map((t) => t.id));
  const predecessors = new Map<string, Link[]>();
  const successors = new Map<string, SuccessorEdge[]>();
  const danglingLinks: { from: string; to: string }[] = [];

  for (const t of tasks) {
    predecessors.set(t.id, []);
    successors.set(t.id, []);
  }
  for (const t of tasks) {
    for (const link of t.predecessors ?? []) {
      if (!ids.has(link.from)) {
        danglingLinks.push({ from: link.from, to: t.id });
        continue;
      }
      predecessors.get(t.id)!.push(link);
      successors.get(link.from)!.push({
        id: t.id,
        type: link.type,
        lagDays: link.lagDays,
        ...(link.lagElapsed ? { lagElapsed: true } : {}),
      });
    }
  }

  const cycles = findCycles(tasks, predecessors);
  const order = cycles.length > 0 ? [] : topoSort(tasks, predecessors);
  return { predecessors, successors, order, cycles, danglingLinks };
}

/** Kahn's algorithm. Only called once the graph is known to be acyclic. */
function topoSort(tasks: TaskInput[], predecessors: Map<string, Link[]>): string[] {
  const indegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const t of tasks) {
    indegree.set(t.id, predecessors.get(t.id)!.length);
    dependents.set(t.id, []);
  }
  for (const t of tasks) {
    for (const link of predecessors.get(t.id)!) dependents.get(link.from)!.push(t.id);
  }
  // Seed in input order so the output is deterministic (plan.md A3).
  const queue = tasks.filter((t) => indegree.get(t.id) === 0).map((t) => t.id);
  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const dep of dependents.get(id)!) {
      const n = indegree.get(dep)! - 1;
      indegree.set(dep, n);
      if (n === 0) queue.push(dep);
    }
  }
  return order;
}

/**
 * Tarjan's strongly-connected components, then one concrete cycle per component.
 *
 * An SCC of size > 1 is a loop; a self-link is a loop of one. Reporting one
 * representative cycle per component is the right amount of detail — a component
 * can contain exponentially many cycles, and a scheduler needs *a* loop to break,
 * not all of them.
 */
export function findCycles(tasks: TaskInput[], predecessors: Map<string, Link[]>): Cycle[] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];

  // Edges run predecessor → successor, so walk the reverse of `predecessors`.
  const out = new Map<string, string[]>();
  for (const t of tasks) out.set(t.id, []);
  for (const t of tasks) {
    for (const link of predecessors.get(t.id) ?? []) out.get(link.from)?.push(t.id);
  }

  const strongConnect = (v: string): void => {
    index.set(v, counter);
    low.set(v, counter);
    counter++;
    stack.push(v);
    onStack.add(v);
    for (const w of out.get(v) ?? []) {
      if (!index.has(w)) {
        strongConnect(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
    }
    if (low.get(v) === index.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      components.push(component);
    }
  };

  for (const t of tasks) if (!index.has(t.id)) strongConnect(t.id);

  const cycles: Cycle[] = [];
  for (const component of components) {
    const selfLink = component.length === 1 ? hasSelfLink(component[0], predecessors) : undefined;
    if (component.length === 1 && !selfLink) continue;
    const members = new Set(component);
    const path = component.length === 1 ? [component[0]] : walkCycle(component, out, members);
    cycles.push({
      path: path.map((id, i) => {
        const next = path[(i + 1) % path.length];
        const link = (predecessors.get(next) ?? []).find((l) => l.from === id);
        return { id, type: link?.type ?? "FS" };
      }),
    });
  }
  return cycles;
}

function hasSelfLink(id: string, predecessors: Map<string, Link[]>): boolean {
  return (predecessors.get(id) ?? []).some((l) => l.from === id);
}

/** Depth-first walk inside one component until it closes back on the start. */
function walkCycle(
  component: string[],
  out: Map<string, string[]>,
  members: Set<string>,
): string[] {
  const start = component[component.length - 1];
  const path: string[] = [];
  const seen = new Set<string>();
  const dfs = (v: string): boolean => {
    path.push(v);
    seen.add(v);
    for (const w of out.get(v) ?? []) {
      if (!members.has(w)) continue;
      if (w === start) return true;
      if (!seen.has(w) && dfs(w)) return true;
    }
    path.pop();
    return false;
  };
  return dfs(start) ? path : component;
}

/**
 * Human-readable, for an error message or a log line.
 *
 * ⚠⚠ **THIS CRASHED ON AN EMPTY PATH UNTIL 2026-08-28** — `cycle.path[0].id` on
 * `[]` is `undefined.id` — and it went unnoticed for as long as **nothing
 * called it**. The moment the refusals in `levelling`, `compression` and
 * `scenarioDiff` started naming their loops, `compression.test.ts`'s stub
 * (`cycles: [{ path: [] }]`) turned a REFUSAL MESSAGE into a `TypeError`.
 *
 * ⚠⚠ **A renderer that throws while reporting an error replaces a diagnosis
 * with a crash**, which is strictly worse than the count it was fixed to
 * replace. **Guarded here rather than at the four call sites**, so a fifth
 * caller cannot reintroduce it.
 */
export function describeCycle(cycle: Cycle): string {
  // ⚠ An empty path is not a real cycle, but it IS reachable — a stub, or a
  // component the walk could not order. Say so instead of throwing.
  if (cycle.path.length === 0) return "(a cycle with no recorded path)";
  // `p.type` is the edge leaving `p`, which is what belongs after its own id.
  const hops = cycle.path.map((p) => `${p.id} —${p.type}→`);
  return `${hops.join(" ")} ${cycle.path[0].id}`;
}
