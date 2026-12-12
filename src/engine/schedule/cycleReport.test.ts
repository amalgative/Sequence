/**
 * WHICH links a circular dependency names — `spec.md` §4.4's *reporting*, not
 * detecting.
 *
 * ## ⛔⛔ FOUR SURVIVING MUTANTS, ALL IN THE MESSAGE RATHER THAN THE DETECTION
 *
 * The first honest sweep of `engine/schedule/graph.ts` — 2026-09-17, once the
 * instrument could tell a mutant from a clean tree — returned **4 survivors of
 * 20**, and every one of them changed what a cycle report SAYS while leaving
 * detection intact:
 *
 * ```
 * :135  component.length === 1   → !== 1     the self-loop test, inverted
 * :141  path[(i + 1) % len]      → (i + 2)   the type read from the wrong pair
 * :142  find(l => l.from === id) → !== id    any link but the one that joins them
 * :160  component[len - 1]       → len - 0   the walk starts at undefined
 * ```
 *
 * ⚠⚠ **`findCycles` was reachable from no test at all.** The engine's suites
 * assert that a loop is FOUND — `cycles.length` — and `compression.test.ts` feeds
 * `describeCycle` a hand-made stub. So the arrow between two activity names was
 * free to be wrong in four different ways.
 *
 * ▶ A scheduler that says *"A —FS→ B —SS→ C"* when the A→B link is start-to-start
 * sends somebody to break the wrong link. §4.4 asks for reporting precisely
 * because a detected loop nobody can locate is barely better than none.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { findCycles, describeCycle } from "./graph";
import type { Cycle, Link, TaskInput } from "./types";

const task = (id: string): TaskInput => ({ id, durationDays: 1 });
const link = (from: string, type: Link["type"] = "FS"): Link => ({ from, type, lagDays: 0 });

/** `predecessors` maps a row to the links arriving AT it. */
const graph = (edges: Record<string, Link[]>) => ({
  tasks: Object.keys(edges).map(task),
  predecessors: new Map(Object.entries(edges)),
});

test("⛔⛔ EACH HOP CARRIES THE TYPE OF THE LINK THAT ACTUALLY JOINS ITS PAIR", () => {
  /*
   * A → B is FS, B → C is SS, C → A is FF. Every type is distinct, so a hop that
   * reads its type from the wrong pair — `(i + 2)`, or a `find` that matches any
   * link but the joining one — produces a different string.
   *
   * ⛔ THE FIXTURE IS THE TEST. With all three links the same type, every one of
   * those mutations reads back identical and this passes against all of them.
   */
  const { tasks, predecessors } = graph({
    A: [link("C", "FF")],
    B: [link("A", "FS")],
    C: [link("B", "SS")],
  });
  const cycles = findCycles(tasks, predecessors);
  assert.equal(cycles.length, 1, "one component, one representative loop");

  const byId = new Map(cycles[0].path.map((p) => [p.id, p.type]));
  assert.equal(byId.get("A"), "FS", "the edge LEAVING A is A→B, which is FS");
  assert.equal(byId.get("B"), "SS", "leaving B is B→C, SS");
  assert.equal(byId.get("C"), "FF", "leaving C is C→A, FF");

  // ⚠ And as a person reads it, since that string is the whole point of §4.4.
  const said = describeCycle(cycles[0]);
  for (const hop of ["A —FS→", "B —SS→", "C —FF→"]) {
    assert.ok(said.includes(hop), `the report must contain "${hop}" — it said: ${said}`);
  }
  assert.match(said, /^(A|B|C) —/, "it starts at a member of the loop");
  assert.ok(said.endsWith(said.slice(0, 1)), "and closes back on whichever it started from");
});

test("⛔⛔ A ROW LINKED TO ITSELF IS A LOOP OF ONE — and is reported as one", () => {
  /*
   * The degenerate case, and the one the `component.length === 1` test exists
   * for: Tarjan gives every isolated row its own component, so a size-1 component
   * is only a cycle when the row links to ITSELF. Invert that test and either
   * every row in the programme becomes a cycle, or genuine self-loops vanish.
   */
  const { tasks, predecessors } = graph({ A: [link("A", "SS")], B: [link("A")] });
  const cycles = findCycles(tasks, predecessors);

  assert.equal(cycles.length, 1, "exactly one — B is not in a loop");
  assert.deepEqual(cycles[0].path, [{ id: "A", type: "SS" }], "its own link, with its own type");
  assert.equal(describeCycle(cycles[0]), "A —SS→ A");
});

test("⛔⛔ A ROW THAT IS IN NO LOOP IS IN NO REPORT", () => {
  /*
   * ⚠ The control that the test above cannot provide on its own: a clean chain
   * must produce NOTHING. Without it, a mutation that reports every component as
   * a cycle still satisfies "the loop was found".
   */
  const { tasks, predecessors } = graph({ A: [], B: [link("A")], C: [link("B", "FF")] });
  assert.deepEqual(findCycles(tasks, predecessors), [], "a straight chain has no cycles");
});

test("⛔⛔ THE WALK STARTS AT A REAL MEMBER OF THE COMPONENT", () => {
  /*
   * `component[component.length - 1]` is the last member; `- 0` is one past the
   * end, which is `undefined`. The walk then starts nowhere: it cannot close back
   * on its start, falls through to returning the raw component, and the reported
   * ORDER stops being a path around the loop.
   *
   * ⚠ Asserted as consecutive-pairs-are-real-links rather than as a fixed
   * ordering — which member the report starts from is Tarjan's business, and
   * pinning it would make this test fail on an implementation detail it has no
   * opinion about.
   */
  const { tasks, predecessors } = graph({
    A: [link("D", "FF")],
    B: [link("A", "SS")],
    C: [link("B", "FS")],
    D: [link("C", "SF")],
  });
  const [cycle]: Cycle[] = findCycles(tasks, predecessors);
  assert.equal(cycle.path.length, 4, "all four rows are in the loop");
  assert.ok(
    cycle.path.every((p) => p.id !== undefined),
    "⛔ no hop may be undefined — that is the off-by-one arriving as a path entry",
  );

  for (const [i, hop] of cycle.path.entries()) {
    const next: { id: string; type: Link["type"] } = cycle.path[(i + 1) % cycle.path.length];
    const joining: Link | undefined = (predecessors.get(next.id) ?? []).find((l) => l.from === hop.id);
    assert.ok(joining, `${hop.id} → ${next.id} must be a real link, or the path is not a loop`);
    assert.equal(hop.type, joining!.type, `and its reported type must be that link's`);
  }
});

test("⚠ TWO SEPARATE LOOPS ARE TWO REPORTS, not one merged path", () => {
  // ⚠ One representative cycle PER COMPONENT — a component can hold
  // exponentially many loops and a scheduler needs *a* link to break, not all.
  // But two unconnected loops are two problems and must not collapse into one.
  const { tasks, predecessors } = graph({
    A: [link("B")],
    B: [link("A")],
    X: [link("Y", "SS")],
    Y: [link("X", "SS")],
  });
  const cycles = findCycles(tasks, predecessors);
  assert.equal(cycles.length, 2);
  const ids = cycles.map((c) => c.path.map((p) => p.id).sort().join(""));
  assert.deepEqual(ids.sort(), ["AB", "XY"], "each loop names only its own rows");
});
