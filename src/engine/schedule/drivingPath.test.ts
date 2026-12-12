import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { DEFAULT_CALENDAR } from "../calendar/calendar";
import { drivingPathForward, drivingPathSummary } from "./drivingPath";
import type { ScheduleInput } from "./types";

const base = {
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
  projectStart: "2026-01-05",
} satisfies Omit<ScheduleInput, "tasks">;

/** a → b → c, with d hanging off a on a slacker route. */
function chain() {
  return schedule({
    ...base,
    tasks: [
      { id: "a", durationDays: 5 },
      { id: "b", durationDays: 5, predecessors: [{ from: "a", type: "FS", lagDays: 0 }] },
      { id: "c", durationDays: 10, predecessors: [{ from: "b", type: "FS", lagDays: 2 }] },
      // Driven by a too, but short — so it has float and is not the tight route.
      { id: "slack", durationDays: 1, predecessors: [{ from: "a", type: "FS", lagDays: 0 }] },
    ],
  });
}

test("the path starts with the row itself, so it reads as a path", () => {
  const p = drivingPathForward(chain(), "a");
  assert.equal(p[0].id, "a");
  assert.equal(p[0].type, undefined, "the first hop is not reached VIA anything");
});

test("the chain walks forward to the end of the programme", () => {
  const p = drivingPathForward(chain(), "a");
  assert.deepEqual(p.map((h) => h.id), ["a", "b", "c"]);
  const s = drivingPathSummary(p);
  assert.equal(s.hops, 2);
  assert.equal(s.endsAt, "c");
  assert.equal(s.endDate, chain().tasks.get("c")!.finish);
});

test("each hop carries HOW it is driven — the relationship and the lag", () => {
  const p = drivingPathForward(chain(), "a");
  const toC = p.find((h) => h.id === "c")!;
  assert.equal(toC.type, "FS");
  assert.equal(toC.lagDays, 2, "the lag is part of why the date is what it is");
});

test("where a row drives several, the chain follows the TIGHTEST", () => {
  // `a` drives both `b` (on the critical route) and `slack` (which has float).
  // Offering an arbitrary branch would answer "what does this cost" with a coin
  // toss; the delay travels down the tight one.
  const r = chain();
  const p = drivingPathForward(r, "a");
  assert.equal(p[1].id, "b");
  assert.ok(
    r.tasks.get("slack")!.totalFloat! > r.tasks.get("b")!.totalFloat!,
    "the fixture must actually offer a slacker branch",
  );
});

test("a path that is critical end to end says so; one with float does not", () => {
  const r = chain();
  const critical = drivingPathSummary(drivingPathForward(r, "a"));
  assert.equal(critical.criticalThroughout, true, "a→b→c is the longest path");

  const off = drivingPathSummary(drivingPathForward(r, "slack"));
  assert.equal(off.criticalThroughout, false, "a route with float must not read as critical");
});

test("the last row on the chain has nowhere further to go", () => {
  const p = drivingPathForward(chain(), "c");
  assert.deepEqual(p.map((h) => h.id), ["c"]);
  assert.equal(drivingPathSummary(p).hops, 0);
});

test("an unknown row gives an empty path, not a crash", () => {
  assert.deepEqual(drivingPathForward(chain(), "nope"), []);
  assert.deepEqual(drivingPathSummary([]), {
    hops: 0,
    endsAt: null,
    endDate: null,
    criticalThroughout: false,
  });
});

test("the walk terminates even if the drivers ever formed a loop", () => {
  // `schedule()` refuses to schedule a cycle, so this cannot arise from real
  // input — but a panel that hangs is worse than one that stops early, and the
  // guard is what makes that guarantee independent of the engine.
  const r = chain();
  const a = r.tasks.get("a")!;
  // Forge a driver loop directly in the explanations.
  a.explanation.drivingPredecessor = { id: "c", type: "FS", lagDays: 0 };
  const p = drivingPathForward(r, "a");
  assert.ok(p.length <= r.tasks.size + 1, "the walk did not terminate");
  assert.equal(new Set(p.map((h) => h.id)).size, p.length, "a row appears twice on the path");
});

test("the path agrees with the engine rather than re-deriving it", () => {
  // Every hop after the first must be the engine's OWN driving predecessor for
  // that row. If this ever disagreed with the explanation the panel prints two
  // lines above it, the panel would be arguing with itself.
  const r = chain();
  const p = drivingPathForward(r, "a");
  for (let i = 1; i < p.length; i++) {
    const d = r.tasks.get(p[i].id)!.explanation.drivingPredecessor;
    assert.equal(d?.id, p[i - 1].id, `hop ${i} is not driven by the hop before it`);
  }
});
