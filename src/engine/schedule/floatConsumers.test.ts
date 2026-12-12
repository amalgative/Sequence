import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { DEFAULT_CALENDAR } from "../calendar/calendar";
import { freeFloatConsumer, totalFloatConsumer } from "./floatConsumers";
import type { ScheduleInput } from "./types";

const base = {
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
  projectStart: "2026-01-05",
} satisfies Omit<ScheduleInput, "tasks">;

/**
 * §4.9 item 4 — *"Total and free float, AND WHAT WOULD CONSUME THEM"*.
 *
 * ## ⛔⛔ THE TWO FLOATS DO NOT HAVE THE SAME ANSWER, AND THAT IS THE WHOLE POINT
 *
 * Free float is measured against this row's own successors; total float against
 * the far end of the chain it drives. In the fixture below `short` answers
 * **`long`** for one and **`end`** for the other — a row it has no link to at
 * all. A test that used a two-row programme would have both answers coincide and
 * would pass against an implementation that had only ever computed one of them.
 */

/**
 *            ┌── long (10d) ──┐
 *   start ──►┤                ├──► end
 *            └── short (2d) ──┘
 *
 * `short` has slack against `end`; `long` does not. Nothing links `short` to
 * anything but `end`, and `end` is not where its TOTAL float is spent.
 */
function fork() {
  return schedule({
    ...base,
    tasks: [
      { id: "start", durationDays: 2 },
      { id: "long", durationDays: 10, predecessors: [{ from: "start", type: "FS", lagDays: 0 }] },
      { id: "short", durationDays: 2, predecessors: [{ from: "start", type: "FS", lagDays: 0 }] },
      {
        id: "end",
        durationDays: 3,
        predecessors: [
          { from: "long", type: "FS", lagDays: 0 },
          { from: "short", type: "FS", lagDays: 0 },
        ],
      },
    ],
  });
}

test("⛔⛔ FREE FLOAT NAMES THE SUCCESSOR IT IS MEASURED AGAINST", () => {
  const r = fork();
  const c = freeFloatConsumer(r, "short")!;
  assert.equal(c.against.kind, "successor");
  assert.equal(c.against.kind === "successor" && c.against.id, "end", "⛔ the row that would start late");
  assert.equal(c.against.kind === "successor" && c.against.type, "FS", "and how it is linked");

  // ⚠⚠ THE NUMBER TRAVELS WITH THE SUBJECT. A caller must not be able to show
  // this subject beside a float it did not come from.
  assert.equal(c.days, r.tasks.get("short")!.freeFloat, "the days are the row's own free float");
  assert.ok(c.days > 0, `the control: this fixture gives short real float (${c.days}d)`);
});

test("⛔⛔ TOTAL FLOAT NAMES THE END OF THE CHAIN — a different row entirely", () => {
  /*
   * ⛔ `long` drives `end`, so a day lost on `long` is a day lost at the finish.
   * Its total float answer must be the terminus, NOT its immediate successor by
   * coincidence — which is why the assertion below also checks the hop count.
   */
  const r = fork();
  const c = totalFloatConsumer(r, "start")!;
  assert.equal(c.against.kind, "row");
  assert.equal(c.against.kind === "row" && c.against.id, "end", "the far end of the driving chain");
  assert.equal(c.against.kind === "row" && c.against.hops, 2, "⚠ TWO hops — start → long → end, not one");
  assert.equal(c.days, r.tasks.get("start")!.totalFloat);
});

test("⛔⛔ THE TWO ANSWERS DIFFER FOR THE SAME ROW — or only one of them is computed", () => {
  /*
   * ⚠⚠ THE DISCRIMINATOR FOR THE WHOLE FILE. `start` drives `long`, so its free
   * float is spent on `long`; its total float is spent at `end`. An implementation
   * that answered one question twice would pass every other test here.
   */
  const r = fork();
  const free = freeFloatConsumer(r, "start")!;
  const total = totalFloatConsumer(r, "start")!;
  assert.equal(free.against.kind === "successor" && free.against.id, "long");
  assert.equal(total.against.kind === "row" && total.against.id, "end");
  assert.notDeepEqual(free.against, total.against, "⛔ both floats gave the same subject");
});

test("⛔ A ROW WITH NO SUCCESSORS NAMES THE PROJECT FINISH, NOT 'nothing'", () => {
  /*
   * ⚠ `schedule.ts` measures free float to the project finish in exactly this
   * case, so that is the honest subject. "Nothing" reads as *this number means
   * nothing* rather than *nothing is waiting on it*, and they are opposite
   * readings of the same row.
   */
  const r = fork();
  const c = freeFloatConsumer(r, "end")!;
  assert.equal(c.against.kind, "projectFinish");
  assert.equal(totalFloatConsumer(r, "end")!.against.kind, "projectFinish", "and so does its total float");
});

test("⚠⚠ A TIE IS COUNTED RATHER THAN RESOLVED — two successors, both driven", () => {
  /*
   * ⛔ Both successors sit at the same slack, so picking one and showing it alone
   * would present a coin toss as an explanation. The count is what lets the panel
   * say "and 1 other" instead.
   */
  const r = schedule({
    ...base,
    tasks: [
      { id: "a", durationDays: 3 },
      { id: "b", durationDays: 4, predecessors: [{ from: "a", type: "FS", lagDays: 0 }] },
      { id: "c", durationDays: 4, predecessors: [{ from: "a", type: "FS", lagDays: 0 }] },
    ],
  });
  const c = freeFloatConsumer(r, "a")!;
  assert.equal(c.days, 0, "driving anything at all leaves no free float");
  assert.equal(c.against.kind === "successor" && c.against.andOthers, 1, "⛔ the second successor went unmentioned");
});

test("⚠ an unknown row answers null rather than inventing a subject", () => {
  const r = fork();
  assert.equal(freeFloatConsumer(r, "nope"), null);
  assert.equal(totalFloatConsumer(r, "nope"), null);
});
