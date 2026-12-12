/**
 * Where each alert threshold actually falls — `spec.md` §14.1.
 *
 * ## ⛔⛔ SIX SURVIVING MUTANTS, EVERY ONE A BOUNDARY
 *
 * The sweep of `model/alert.ts` — 2026-09-17 — returned **6 of 21**, and they are
 * the same shape six times over:
 *
 * ```
 * :206  until >= 0 && until <= startsWithinDays   → `< startsWithinDays`, and `> 0`
 * :211  until === 1 ? "" : "s"                    → `!== 1`
 * :217  task.finishDay < dataDay                  → `<=`
 * :228  task.totalFloat < floatBelowDays          → `<=`
 * :261  days >= staleAfterDays                    → `>`
 * ```
 *
 * ⚠⚠ **An alert that fires a day early, a day late, or one row short is not a
 * broken feature — it is a WRONG WARNING**, and a wrong warning is worse than
 * none. The person stops trusting the panel, which is the one thing it has.
 *
 * ⚠ Nothing tested a threshold's edge. `alertRecorder.test.ts` exercises the
 * recorder around `evaluateAlerts` and never asks where a rule turns on, so every
 * one of these boundaries was free to sit one day either side of where §14.1 puts
 * it. ▶ Each rule below is asserted at **N−1, N and N+1**, which is the only
 * shape that pins a threshold rather than sampling near it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateAlerts, DEFAULT_THRESHOLDS } from "./alert";
import type { AlertInput } from "./alert";
import type { ScheduleResult, TaskResult } from "../engine/schedule/types";
import { toDayIndex } from "./dates";

const DAY_MS = 86_400_000;
/** Day index of the data date used throughout, so offsets read as "days from now". */
const DATA_DATE = "2026-02-10";

const task = (): TaskResult =>
  ({
    startDay: 0,
    finishDay: 0,
    start: DATA_DATE,
    finish: DATA_DATE,
    totalFloat: 99,
    freeFloat: 99,
    critical: false,
    role: "task",
    status: "notStarted",
    explanation: { drivers: [] },
  }) as unknown as TaskResult;

/** One row, at a day index measured from the data date. */
function alertsOf(over: Partial<TaskResult>, input: Partial<AlertInput> = {}): string[] {
  const base = evaluateAlerts({
    result: { tasks: new Map([["r1", { ...task(), ...over }]]) } as unknown as ScheduleResult,
    dataDate: DATA_DATE,
    ...input,
  });
  return base.map((a) => a.rule);
}

/**
 * ⚠⚠ Day INDICES, from the module's own converter — never a literal.
 *
 * `startDay` and `finishDay` are days since the epoch, not offsets. Writing
 * `startDay: 0` reads as 1970 and puts every row tens of thousands of days in the
 * past: the first draft of this file did exactly that, and its "starts today" case
 * fired nothing. `day(n)` is n days after the data date.
 */
const dataDay = toDayIndex(DATA_DATE);
const day = (offset: number) => dataDay + offset;

test("⛔⛔ `dueNoStart` FIRES FROM TODAY TO EXACTLY N DAYS OUT — both ends", () => {
  /*
   * `until >= 0 && until <= startsWithinDays`. One mutation makes the far end
   * exclusive (a row starting on the ninth day stops being warned about), the
   * other makes the near end exclusive (a row starting TODAY and not started is
   * silently dropped — the most urgent row in the rule).
   */
  const N = DEFAULT_THRESHOLDS.startsWithinDays;
  const at = (offset: number) => alertsOf({ startDay: day(offset), status: "notStarted" });

  assert.ok(at(0).includes("dueNoStart"), "⛔ starting TODAY and not started must warn");
  assert.ok(at(N).includes("dueNoStart"), `⛔ starting in exactly ${N} days must warn — the far edge is inclusive`);
  assert.ok(at(N - 1).includes("dueNoStart"), "and inside it");
  assert.ok(!at(N + 1).includes("dueNoStart"), `starting in ${N + 1} days must NOT warn`);
  assert.ok(!at(-1).includes("dueNoStart"), "⚠ a start date already PAST is the overdue rule's business, not this one");
});

test("⛔⛔ ONE DAY IS SINGULAR — `1 day`, not `1 days`", () => {
  /*
   * `until === 1 ? "" : "s"` → `!== 1` inverts the whole rule: every count reads
   * "3 day" and exactly one reads "1 days". It survived because nothing asserted
   * the sentence a person reads.
   */
  const causeAt = (offset: number) =>
    evaluateAlerts({
      result: { tasks: new Map([["r1", { ...task(), startDay: day(offset), status: "notStarted" }]]) } as unknown as ScheduleResult,
      dataDate: DATA_DATE,
      nameOf: () => "Excavate",
    }).find((a) => a.rule === "dueNoStart")!.cause;

  assert.match(causeAt(1), /starts in 1 day and/, "one day is singular");
  assert.match(causeAt(2), /starts in 2 days and/, "two is plural");
  assert.match(causeAt(0), /starts in 0 days and/, "⚠ and zero is plural, as English has it");
});

test("⛔⛔ `overdue` STARTS THE DAY AFTER THE FINISH, never on it", () => {
  /*
   * `finishDay < dataDay` → `<=` makes a row finishing TODAY overdue. On the data
   * date the row still has the whole day to be marked complete; warning then puts
   * an alert against every task due today, every day.
   */
  const at = (offset: number) => alertsOf({ finishDay: day(offset), status: "inProgress" });
  assert.ok(!at(0).includes("overdue"), "⛔ finishing TODAY is not yet overdue");
  assert.ok(at(-1).includes("overdue"), "finishing yesterday is");
  assert.ok(!at(1).includes("overdue"), "and finishing tomorrow is not");

  // ⚠ The other half of the condition: complete rows never warn, however late.
  assert.ok(!alertsOf({ finishDay: day(-30), status: "complete" }).includes("overdue"));
});

test("⛔⛔ `floatBelow` IS STRICTLY BELOW — a row AT the threshold is not warned", () => {
  /*
   * `totalFloat < floatBelowDays` → `<=` warns about every row sitting exactly on
   * the threshold. With a default of 5 days that is a large, permanently-amber
   * population, and the rule stops meaning "dropped below".
   */
  const N = DEFAULT_THRESHOLDS.floatBelowDays;
  const at = (f: number) => alertsOf({ totalFloat: f });
  assert.ok(!at(N).includes("floatBelow"), `⛔ exactly ${N} days of float is not BELOW ${N}`);
  assert.ok(at(N - 1).includes("floatBelow"), "one day less is");
  assert.ok(at(0).includes("floatBelow"), "and none at all certainly is");
  assert.ok(!at(N + 1).includes("floatBelow"));
});

test("⛔⛔ `staleInProgress` FIRES ON THE Nth DAY, not the day after", () => {
  /*
   * `days >= staleAfterDays` → `>` delays every stale warning by a day. Small,
   * invisible, and it makes the panel disagree with the threshold the user set.
   */
  const N = DEFAULT_THRESHOLDS.staleAfterDays;
  const now = 1_800_000_000_000;
  const at = (daysAgo: number) =>
    alertsOf({ status: "inProgress" }, { now, lastChangedAt: () => now - daysAgo * DAY_MS });

  assert.ok(at(N).includes("staleInProgress"), `⛔ exactly ${N} days without a change is stale`);
  assert.ok(at(N + 1).includes("staleInProgress"), "and longer still is");
  assert.ok(!at(N - 1).includes("staleInProgress"), "a day short is not");

  // ⚠ `null` disables the rule for that row — the documented escape hatch.
  assert.ok(!alertsOf({ status: "inProgress" }, { now, lastChangedAt: () => null }).includes("staleInProgress"));
  // ⚠ And the rule needs a status of inProgress: a not-started row is never stale.
  assert.ok(
    !alertsOf({ status: "notStarted" }, { now, lastChangedAt: () => now - 999 * DAY_MS }).includes("staleInProgress"),
  );
});

test("⚠ the fixture's day index really is the data date, or every offset above is a lie", () => {
  /*
   * ⛔ THE CONTROL FOR THE WHOLE FILE. Every test here expresses a row's position
   * as `day(n)` — n days from the data date. If `toDayIndex` and the module
   * disagreed about what the data date IS, all six boundaries above would be
   * asserted in the wrong place and still pass. ⚠ The first draft wrote literal
   * `0`, which reads as 1970, and its "starts today" case fired nothing.
   */
  assert.ok(dataDay > 20_000, `the data date must be a real day index, got ${dataDay}`);
  assert.ok(alertsOf({ startDay: day(0), status: "notStarted" }).includes("dueNoStart"));
  assert.ok(alertsOf({ finishDay: day(-1), status: "inProgress" }).includes("overdue"));
});
