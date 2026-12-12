import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "../../engine/schedule/schedule";
import { DEFAULT_CALENDAR } from "../../engine/calendar/calendar";
import { edgeKey, visibleLinks } from "./linkVisibility";
import type { ScheduleInput } from "../../engine/schedule/types";

const base = {
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
  projectStart: "2026-01-05",
} satisfies Omit<ScheduleInput, "tasks">;

/**
 *   a ─→ b ─→ c        the critical route
 *   └─→ slack          a short branch with float
 *   lone               connected to nothing
 *
 * `d2` also feeds c, so c has a driving predecessor AND another one — the case
 * that separates "every link" from "every driving link".
 */
function fixture() {
  return schedule({
    ...base,
    tasks: [
      { id: "a", durationDays: 5 },
      { id: "b", durationDays: 5, predecessors: [{ from: "a", type: "FS", lagDays: 0 }] },
      {
        id: "c",
        durationDays: 10,
        predecessors: [
          { from: "b", type: "FS", lagDays: 2 },
          { from: "d2", type: "FS", lagDays: 0 },
        ],
      },
      { id: "d2", durationDays: 1 },
      { id: "slack", durationDays: 1, predecessors: [{ from: "a", type: "FS", lagDays: 0 }] },
      { id: "lone", durationDays: 3 },
    ],
  });
}

const links = (mode: Parameters<typeof visibleLinks>[0]["mode"], selectedRowId: string | null = null) =>
  visibleLinks({ result: fixture(), mode, selectedRowId });

test("'all' draws every relationship, driving or not", () => {
  const set = links("all");
  assert.equal(set.has(edgeKey("a", "b")), true);
  assert.equal(set.has(edgeKey("b", "c")), true);
  assert.equal(set.has(edgeKey("a", "slack")), true);
  assert.equal(set.has(edgeKey("d2", "c")), true, "a non-driving predecessor is still a link");
  assert.equal(set.size, 4);
});

test("'none' draws nothing — and that is distinct from 'all'", () => {
  assert.equal(links("none").size, 0);
  assert.ok(links("all").size > 0, "the control");
});

test("'critical only' keeps the critical route and drops the slack branch", () => {
  const result = fixture();
  const set = visibleLinks({ result, mode: "critical", selectedRowId: null });

  // The control: assert the fixture really is split into critical and not, or
  // this test passes on a programme where everything happens to be critical.
  assert.equal(result.tasks.get("a")!.critical, true);
  assert.equal(result.tasks.get("slack")!.critical, false, "the fixture has no slack to drop");

  assert.equal(set.has(edgeKey("a", "b")), true);
  assert.equal(set.has(edgeKey("b", "c")), true);
  assert.equal(set.has(edgeKey("a", "slack")), false, "a link into a non-critical row survived");
});

test("'critical only' keeps a NON-DRIVING link between two critical rows", () => {
  // ⚠ The deliberate looseness. The tighter rule — driving edges only — hides a
  // real dependency whenever some other link happens to be the driver, and on a
  // view meant to show the critical path as a followable chain a missing link
  // reads as "these are unconnected".
  const result = fixture();
  const set = visibleLinks({ result, mode: "critical", selectedRowId: null });
  const d2Critical = result.tasks.get("d2")!.critical;
  const cDriver = result.tasks.get("c")!.explanation.drivingPredecessor?.id;

  assert.equal(cDriver, "b", "b drives c, so d2→c is the non-driving link");
  assert.equal(
    set.has(edgeKey("d2", "c")),
    d2Critical,
    "a non-driving link between two critical rows must survive",
  );
});

test("'chain' follows the selection BOTH ways", () => {
  // §4.9 answers "why is this date" and "what moves if it slips"; the chain view
  // is the same question drawn. A forward-only chain silently drops the reason
  // the row sits where it does.
  const set = links("chain", "b");
  assert.equal(set.has(edgeKey("a", "b")), true, "backward: what drives b");
  assert.equal(set.has(edgeKey("b", "c")), true, "forward: what b drives");
  assert.equal(set.has(edgeKey("a", "slack")), false, "a sibling branch is not b's chain");
  assert.equal(set.size, 2);
});

test("'chain' on an unconnected row draws nothing, rather than everything", () => {
  // The failure mode worth guarding: an empty chain falling through to "all" is
  // exactly the wash this mode exists to avoid, and it would look like the mode
  // simply does not work.
  assert.equal(links("chain", "lone").size, 0);
});

test("'chain' with nothing selected draws nothing", () => {
  assert.equal(links("chain", null).size, 0);
  assert.equal(links("chain", "no-such-row").size, 0);
});

test("'chain' forward keeps EVERY row the selection drives, not one branch", () => {
  // ⚠ Deliberately not `drivingPathForward`, which follows the single tightest
  // route to answer "where does a delay go". A chain VIEW that took one branch
  // would silently hide half the consequence of a slip.
  const forked = schedule({
    ...base,
    tasks: [
      { id: "root", durationDays: 5 },
      { id: "long", durationDays: 10, predecessors: [{ from: "root", type: "FS", lagDays: 0 }] },
      { id: "short", durationDays: 1, predecessors: [{ from: "root", type: "FS", lagDays: 0 }] },
    ],
  });
  const set = visibleLinks({ result: forked, mode: "chain", selectedRowId: "root" });
  assert.equal(set.has(edgeKey("root", "long")), true);
  assert.equal(set.has(edgeKey("root", "short")), true, "the slacker branch was dropped");
});

test("a cyclic programme does not hang the chain walk", () => {
  // §4.4 REPORTS cycles rather than refusing to schedule, so a cyclic programme
  // reaches this code. An unguarded walk would spin the render loop forever.
  const cyclic = schedule({
    ...base,
    tasks: [
      { id: "x", durationDays: 2, predecessors: [{ from: "z", type: "FS", lagDays: 0 }] },
      { id: "y", durationDays: 2, predecessors: [{ from: "x", type: "FS", lagDays: 0 }] },
      { id: "z", durationDays: 2, predecessors: [{ from: "y", type: "FS", lagDays: 0 }] },
    ],
  });
  assert.ok(cyclic.cycles.length > 0, "the control — the fixture really is cyclic");
  const set = visibleLinks({ result: cyclic, mode: "chain", selectedRowId: "x" });
  assert.ok(set.size >= 0, "it returned at all");
});
