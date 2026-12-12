/**
 * `statusAt` over its WHOLE input space — §16.2, `plan.md` D19.
 *
 * ## ⚠⚠ Why this file exists: the same function produced two defects, and both were sampled past
 *
 * `statusAt` decides what colour every element in a Build model is, and it has failed twice in one
 * day, both times in the same way — **treating the plan as evidence that work had begun**:
 *
 * 1. With no data date, every entry read `inProgress`, including work planned years out.
 * 2. With a data date, a phase planned to begin ON it, with 0% and no actual start, read
 *    `inProgress` — contradicting the engine that produced its dates.
 *
 * ⚠ **Both times every example-based test passed, on both sides of the seam.** The function takes
 * five dates plus the one being asked about; the hand-written tests sample a dozen points in that
 * space and both bugs lived in regions nobody sampled. A third would have too.
 *
 * ⚠ So this asserts **properties over the whole space** rather than answers at chosen points. It
 * is affordable because `statusAt` is pure and total: no I/O, no clock, one of three values out.
 *
 * ⚠⚠ **Build's vendored copy is NOT tested separately, deliberately.** `scheduleStatus.drift.test.ts`
 * asserts the two are byte-identical, so a property proved here is proved for both. A second copy
 * of this file over there would be two statements of one fact — and it could not run anyway, for
 * the tsconfig reasons that file records.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { SCHEDULE_STATUSES, statusAt, type ScheduleStatus } from "./scheduleStatus";

/**
 * ⚠ Six dates, not six hundred. What matters is every ORDERING of the five inputs against the
 * date being asked about, and six distinct values enumerate every ordering that exists. More
 * dates would multiply the run time and add no case.
 */
const DATES = ["2026-01-01", "2026-01-05", "2026-01-09", "2026-01-14", "2026-01-20", "2026-02-01"] as const;
/** ⚠ `null` included: both actuals are optional (§4.7) and a sheet may record no data date. */
const MAYBE = [null, ...DATES] as const;

const RANK: Readonly<Record<ScheduleStatus, number>> = { notStarted: 0, inProgress: 1, complete: 2 };

interface Case {
  readonly start: string;
  readonly finish: string;
  readonly actualStart: string | null;
  readonly actualFinish: string | null;
  readonly dataDate: string | null;
}

/**
 * Every combination worth asking about.
 *
 * ⚠ `finish` is never before `start` — the engine cannot produce that, and admitting it would
 * spend the whole space on schedules no sheet can express. ⚠ **Inconsistent ACTUALS are kept**,
 * because a person can type an actual finish with no actual start, or a finish before the start,
 * and §4.7 does not stop them. A function that decides what a drafter sees must be total over
 * what a person can actually type.
 */
function cases(): Case[] {
  const all: Case[] = [];
  for (const start of DATES) {
    for (const finish of DATES) {
      if (finish < start) continue;
      for (const actualStart of MAYBE) {
        for (const actualFinish of MAYBE) {
          for (const dataDate of MAYBE) {
            all.push({ start, finish, actualStart, actualFinish, dataDate });
          }
        }
      }
    }
  }
  return all;
}

const describe = (c: Case, date: string) =>
  `date=${date} start=${c.start} finish=${c.finish} actualStart=${c.actualStart} ` +
  `actualFinish=${c.actualFinish} dataDate=${c.dataDate}`;

test("⚠ the space is actually exercised — a property test over nothing passes", () => {
  // The control. A generator that quietly produced an empty list would make every test below
  // vacuous and green, which is the one failure mode this style has.
  const all = cases();
  assert.ok(all.length > 5000, `only ${all.length} cases generated — the space collapsed`);
  assert.equal(all.length * DATES.length > 30000, true, "too few evaluations to be exhaustive");
});

test("statusAt is TOTAL — every input gives one of the three statuses", () => {
  for (const c of cases()) {
    for (const date of DATES) {
      const got = statusAt(c, date, c.dataDate);
      assert.ok(SCHEDULE_STATUSES.includes(got), `${describe(c, date)} gave ${got}`);
    }
  }
});

test("⚠⚠ THE RULE: at or before the data date, no actuals means notStarted", () => {
  // The property both defects violated, stated in domain terms rather than as a branch order:
  // up to the data date the schedule REPORTS, and the plan is intent, not evidence. A rewrite of
  // the function that still honours this stays green; one that lets the plan speak does not.
  let checked = 0;
  for (const c of cases()) {
    if (c.actualStart !== null || c.actualFinish !== null) continue;
    for (const date of DATES) {
      if (c.dataDate !== null && date > c.dataDate) continue;
      assert.equal(
        statusAt(c, date, c.dataDate),
        "notStarted",
        `the plan manufactured progress — ${describe(c, date)}`,
      );
      checked += 1;
    }
  }
  assert.ok(checked > 500, `only ${checked} reported-past cases — the filter ate the space`);
});

test("⚠⚠ MONOTONIC — status never runs backwards as the date advances", () => {
  // Work does not un-start. This is the class of defect nobody thinks to write an example for:
  // a scrub dragged forward must never show a wall going from complete back to in progress.
  let checked = 0;
  for (const c of cases()) {
    let previous = -1;
    for (const date of DATES) {
      const rank = RANK[statusAt(c, date, c.dataDate)];
      assert.ok(rank >= previous, `status ran backwards at ${describe(c, date)}`);
      previous = rank;
      checked += 1;
    }
  }
  assert.ok(checked > 30000, `only ${checked} evaluations`);
});

test("⚠ an ACTUAL FINISH on or before the date always wins — complete, whatever the plan says", () => {
  let checked = 0;
  for (const c of cases()) {
    if (c.actualFinish === null) continue;
    for (const date of DATES) {
      if (date < c.actualFinish) continue;
      assert.equal(statusAt(c, date, c.dataDate), "complete", `a finished thing was not complete — ${describe(c, date)}`);
      checked += 1;
    }
  }
  assert.ok(checked > 500, `only ${checked} finished cases`);
});

test("⚠ before its actual start, nothing is under way — whatever the plan and the data date say", () => {
  // The narrower half of the rule above: a recorded start in the future of `date` means the work
  // had not begun at `date`, and the PLANNED start must not answer for it.
  let checked = 0;
  for (const c of cases()) {
    if (c.actualStart === null) continue;
    for (const date of DATES) {
      if (date >= c.actualStart) continue;
      // ⚠ Unless an actual FINISH says otherwise — inconsistent actuals a person can type, and
      // the finish is the stronger claim. Excluded rather than asserted about.
      if (c.actualFinish !== null && date >= c.actualFinish) continue;
      assert.equal(
        statusAt(c, date, c.dataDate),
        "notStarted",
        `work was under way before it started — ${describe(c, date)}`,
      );
      checked += 1;
    }
  }
  assert.ok(checked > 500, `only ${checked} pre-start cases`);
});

test("⚠ past the data date with no actuals, the PLAN projects — the other half of the rule", () => {
  // Stated as its own property so that "reports behind, projects ahead" is asserted in both
  // directions. A function that answered notStarted everywhere would satisfy the rule above and
  // make the 4D scrub useless; this is what stops that being green.
  let checked = 0;
  for (const c of cases()) {
    if (c.actualStart !== null || c.actualFinish !== null || c.dataDate === null) continue;
    for (const date of DATES) {
      if (date <= c.dataDate) continue;
      const expected = date < c.start ? "notStarted" : date >= c.finish ? "complete" : "inProgress";
      assert.equal(statusAt(c, date, c.dataDate), expected, `the projection is wrong — ${describe(c, date)}`);
      checked += 1;
    }
  }
  assert.ok(checked > 200, `only ${checked} projected cases`);
});
