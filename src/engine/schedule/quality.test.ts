import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { checkQuality, qualityScore, type CheckResult } from "./quality";
import { DEFAULT_CALENDAR } from "../calendar/calendar";
import type { ScheduleInput, TaskInput } from "./types";

const base = (tasks: TaskInput[], extra: Partial<ScheduleInput> = {}): ScheduleInput => ({
  tasks,
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
  projectStart: "2026-03-02",
  ...extra,
});

const run = (input: ScheduleInput) => checkQuality(input, schedule(input));
const by = (checks: CheckResult[], ref: string) => checks.find((c) => c.ref === ref)!;

/** A clean two-task chain with a closing milestone — nothing to complain about. */
const healthy = () =>
  base([
    { id: "A", durationDays: 5 },
    { id: "B", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    { id: "M", durationDays: 0, predecessors: [{ from: "B", type: "FS", lagDays: 0 }] },
  ]);

test("a healthy schedule passes every check that can run", () => {
  const checks = run(healthy());
  const failed = checks.filter((c) => c.status === "fail");
  assert.deepEqual(failed.map((c) => `${c.ref} ${c.name}`), [], "unexpected failures");
  const score = qualityScore(checks);
  assert.ok(score.ran > 0);
  assert.equal(score.failed, 0);
});

test("checks that cannot run report notApplicable, never a silent pass", () => {
  // plan.md invariant 8. A 14-point report where four points quietly scored
  // themselves is worse than one that admits to ten.
  const checks = run(healthy());
  for (const ref of ["10", "11", "14"]) {
    const c = by(checks, ref);
    assert.equal(c.status, "notApplicable", `check ${ref}`);
    assert.ok(c.note && c.note.length > 10, `check ${ref} must say why`);
  }
  assert.equal(qualityScore(checks).notApplicable >= 3, true);
});

test("leads are caught and named", () => {
  const checks = run(
    base([
      { id: "A", durationDays: 10 },
      { id: "B", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: -3 }] },
    ]),
  );
  const c = by(checks, "2");
  assert.equal(c.status, "fail");
  assert.deepEqual(c.rows, ["B"]);
});

test("hard constraints are counted, soft ones are not", () => {
  const hard = run(
    base([
      { id: "A", durationDays: 5, constraint: "mustFinishOn", constraintDate: "2026-03-20" },
    ]),
  );
  assert.equal(by(hard, "5").status, "fail");
  const soft = run(
    base([
      {
        id: "A",
        durationDays: 5,
        constraint: "startNoEarlierThan",
        constraintDate: "2026-03-16",
      },
    ]),
  );
  assert.equal(by(soft, "5").status, "pass", "SNET is soft — it never creates negative float");
});

test("negative float is counted, which is only possible because it is not clamped", () => {
  const checks = run(
    base([
      { id: "A", durationDays: 10 },
      {
        id: "B",
        durationDays: 10,
        predecessors: [{ from: "A", type: "FS", lagDays: 0 }],
        constraint: "finishNoLaterThan",
        constraintDate: "2026-03-20",
      },
    ]),
  );
  const c = by(checks, "7");
  assert.equal(c.status, "fail");
  assert.deepEqual(c.rows.sort(), ["A", "B"]);
});

test("the critical path test perturbs the schedule and confirms the finish moves", () => {
  // DCMA 12 — the only check that is an experiment rather than a count, and the
  // only one that can catch a critical path which does not actually propagate.
  const checks = run(healthy());
  const c = by(checks, "12");
  assert.equal(c.status, "pass");
  assert.match(String(c.note), /project finish moved to/);
});

test("the critical path test FAILS when a hard constraint pins the finish", () => {
  // Every row is pinned by Must Finish On, so delaying one cannot move the
  // project finish. That is a broken path, and counting alone would never see it.
  const checks = run(
    base([
      {
        id: "A",
        durationDays: 5,
        constraint: "mustFinishOn",
        constraintDate: "2026-03-06",
      },
    ]),
  );
  const c = by(checks, "12");
  assert.equal(c.status, "fail");
  assert.match(String(c.note), /did not move/);
});

test("open ends are measured as a percentage of eligible rows", () => {
  const checks = run(
    base([
      { id: "A", durationDays: 5 },
      { id: "B", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
      { id: "Orphan", durationDays: 2 },
    ]),
  );
  const c = by(checks, "1");
  assert.equal(c.status, "fail");
  assert.ok(c.rows.includes("Orphan"));
});

test("completed rows and summaries are excluded from the counts", () => {
  // A completed row has no successor and no float worth grading; a summary
  // derives everything. Counting either would make every real schedule fail.
  const checks = run(
    base(
      [
        { id: "P", durationDays: 0 },
        {
          id: "A",
          parentId: "P",
          durationDays: 5,
          actualStart: "2026-03-02",
          actualFinish: "2026-03-06",
        },
        {
          id: "B",
          parentId: "P",
          durationDays: 5,
          predecessors: [{ from: "A", type: "FS", lagDays: 0 }],
        },
      ],
      { dataDate: "2026-03-09" },
    ),
  );
  const openEnds = by(checks, "1");
  assert.ok(!openEnds.rows.includes("P"), "summary excluded");
  assert.ok(!openEnds.rows.includes("A"), "completed row excluded");
});

test("invalid dates catch an actual in the future", () => {
  const checks = run(
    base([{ id: "A", durationDays: 5, actualStart: "2026-03-20" }], { dataDate: "2026-03-09" }),
  );
  const c = by(checks, "9");
  assert.equal(c.status, "fail");
  assert.deepEqual(c.rows, ["A"]);
});

test("CPLI is notApplicable without an imposed finish, and scored with one", () => {
  assert.equal(by(run(healthy()), "13").status, "notApplicable");
  const tight = run({ ...healthy(), imposedFinish: "2026-03-13" });
  const c = by(tight, "13");
  assert.notEqual(c.status, "notApplicable");
  assert.equal(typeof c.value, "number");
});

test("Sequence's own checks catch a manual row contradicting its logic", () => {
  const checks = run(
    base([
      { id: "A", durationDays: 10 },
      {
        id: "B",
        durationDays: 2,
        predecessors: [{ from: "A", type: "FS", lagDays: 0 }],
        scheduling: "manual",
        manualStart: "2026-03-04",
        manualFinish: "2026-03-05",
      },
    ]),
  );
  assert.equal(by(checks, "M1").status, "fail", "manual rows counted");
  assert.equal(by(checks, "M2").status, "fail", "and the contradiction is its own check");
  assert.deepEqual(by(checks, "M2").rows, ["B"]);
});

test("every check states a threshold and a name", () => {
  for (const c of run(healthy())) {
    assert.ok(c.ref.length > 0);
    assert.ok(c.name.length > 3, c.ref);
    assert.ok(c.threshold.length > 0, c.ref);
  }
});

// ---------------------------------------------------------------------------
// DCMA 11 and 14, which could not run until baselines existed (§5.1)
// ---------------------------------------------------------------------------

import { captureBaseline } from "../../model/baseline";

const baselineOf = (
  rows: Record<string, [string, string]>,
  partial = false,
) =>
  captureBaseline({
    id: "bsl_t",
    name: "Contract baseline",
    takenAt: "2026-03-01T00:00:00.000Z",
    partial,
    rows: Object.fromEntries(
      Object.entries(rows).map(([k, [start, finish]]) => [k, { start, finish, durationDays: 5 }]),
    ),
  });

test("check 11 counts only rows that are LATE against the baseline", () => {
  const input = base([
    { id: "A", durationDays: 5 },
    { id: "B", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
  ]);
  const result = schedule(input);
  // A is on plan; B was promised a week earlier than it now finishes.
  const baseline = baselineOf({ A: ["2026-03-02", "2026-03-06"], B: ["2026-03-09", "2026-03-11"] });
  const c = checkQuality(input, result, { baseline }).find((x) => x.ref === "11")!;
  assert.equal(c.status, "fail");
  assert.deepEqual(c.rows, ["B"]);
});

test("an unbaselined row is never counted as a missed task", () => {
  // §5.1's distinction, enforced where it matters: no baseline means "we never
  // said", not "on plan" and not "missed".
  const input = base([
    { id: "A", durationDays: 5 },
    { id: "B", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
  ]);
  const result = schedule(input);
  const partial = baselineOf({ A: ["2026-03-02", "2026-03-06"] }, true);
  const c = checkQuality(input, result, { baseline: partial }).find((x) => x.ref === "11")!;
  assert.equal(c.status, "pass");
  assert.deepEqual(c.rows, [], "B is unbaselined, so it cannot have missed anything");
  assert.match(String(c.note), /partial/);
});

test("check 14 measures completion against what the baseline promised", () => {
  const input = base(
    [
      { id: "A", durationDays: 5, actualStart: "2026-03-02", actualFinish: "2026-03-06" },
      { id: "B", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    ],
    { dataDate: "2026-03-16" },
  );
  const result = schedule(input);
  // The baseline had BOTH finished by the data date; only A actually is.
  const baseline = baselineOf({ A: ["2026-03-02", "2026-03-06"], B: ["2026-03-09", "2026-03-13"] });
  const c = checkQuality(input, result, { baseline }).find((x) => x.ref === "14")!;
  assert.equal(c.value, 0.5, "one of two");
  assert.equal(c.status, "fail");
  assert.match(String(c.note), /1 of 2/);
});

test("11 and 14 still say notApplicable — with a reason — when there is no baseline", () => {
  const input = base([{ id: "A", durationDays: 5 }]);
  const checks = checkQuality(input, schedule(input));
  for (const ref of ["11", "14"]) {
    const c = checks.find((x) => x.ref === ref)!;
    assert.equal(c.status, "notApplicable", ref);
    assert.match(String(c.note), /baseline/i, ref);
  }
});

// ── M3: rows with no owner (spec.md §5.4, §7.7) ──────────────────────────────

test("⚠⚠ M3 is notApplicable with no reader — a sheet with no Owner column", () => {
  // plan.md invariant 8 again. Absent reader and a reader that returns null for
  // every row are OPPOSITE findings, and scoring the first as "100% unowned"
  // would fail every programme written before the column existed.
  const c = by(run(healthy()), "M3");
  assert.equal(c.status, "notApplicable");
  assert.equal(c.value, null);
  assert.ok(c.note && c.note.length > 10, "M3 must say why it could not run");
});

test("M3 counts the rows nobody is accountable for", () => {
  const input = healthy();
  const checks = checkQuality(input, schedule(input), {
    ownerOf: (id) => (id === "A" ? "ann" : null),
  });
  const c = by(checks, "M3");
  assert.equal(c.status, "fail");
  // ⚠ B and M only: `eligible` drops summaries and completed work, and M3 must
  // grade the same population as every other check rather than its own.
  assert.deepEqual(c.rows.sort(), ["B", "M"]);
});

test("⚠ M3 passes when every row is owned — the control", () => {
  // Without this the test above passes against a check hardcoded to fail.
  const input = healthy();
  const checks = checkQuality(input, schedule(input), { ownerOf: () => "ann" });
  const c = by(checks, "M3");
  assert.equal(c.status, "pass");
  assert.equal(c.value, 0);
  assert.deepEqual(c.rows, []);
});

test("⚠⚠ M3 is NOT DCMA 10 — an owned programme is still unresourced", () => {
  // The misreading worth preventing: owner is accountability, assignment is
  // capacity. §7.1's pool is unbuilt, so 10 must still refuse to score even when
  // every row has an owner. Reading a green M3 as "resources landed" is how
  // ROADMAP 6.1 would get marked done for the wrong reason.
  const input = healthy();
  const checks = checkQuality(input, schedule(input), { ownerOf: () => "ann" });
  assert.equal(by(checks, "M3").status, "pass");
  assert.equal(by(checks, "10").status, "notApplicable");
});

// ── DCMA 10: resources assigned (spec.md §7.3, ROADMAP 6.1) ──────────────────

test("⚠⚠ 10 is notApplicable when resourcing is not enabled — not a failure", () => {
  // §7.2: "A project can run scheduling without resourcing indefinitely; most
  // first programmes do." Scoring an opted-out programme as 100% unresourced
  // would fail every schedule in existence the day resourcing shipped.
  const c = by(run(healthy()), "10");
  assert.equal(c.status, "notApplicable");
  assert.equal(c.value, null);
  assert.ok(c.note && c.note.length > 10, "10 must say why it could not run");
});

test("⚠⚠ 10 RUNS once resourcing is enabled — the check unblocked since Phase 1", () => {
  const input = healthy();
  const checks = checkQuality(input, schedule(input), {
    isResourced: (id) => id === "A",
  });
  const c = by(checks, "10");
  assert.equal(c.status, "fail");
  assert.deepEqual(c.rows.sort(), ["B", "M"]);
});

test("⚠ a fully resourced programme passes 10 — the control", () => {
  // Without this the test above passes against a check hardcoded to fail.
  const input = healthy();
  const checks = checkQuality(input, schedule(input), { isResourced: () => true });
  const c = by(checks, "10");
  assert.equal(c.status, "pass");
  assert.equal(c.value, 0);
  assert.deepEqual(c.rows, []);
});

test("⚠ enabling resourcing does not disturb the other thirteen", () => {
  // The regression worth guarding: `options` gained a field, and every check
  // reads the same `rows` population. A fully resourced healthy schedule should
  // still have nothing to complain about anywhere.
  const input = healthy();
  const checks = checkQuality(input, schedule(input), { isResourced: () => true });
  assert.deepEqual(
    checks.filter((c) => c.status === "fail").map((c) => `${c.ref} ${c.name}`),
    [],
  );
});

test("⚠⚠ owner and resource are DIFFERENT questions, asserted together", () => {
  // The two readers arrived a commit apart and have the same shape. A programme
  // can be fully owned and entirely unresourced, and this is the assertion that
  // stops them being collapsed into one reader later.
  const input = healthy();
  const checks = checkQuality(input, schedule(input), { ownerOf: () => "ann" });
  assert.equal(by(checks, "M3").status, "pass", "every row is owned");
  assert.equal(by(checks, "10").status, "notApplicable", "and none is resourced");
});

/**
 * ⚠⚠ **CHECK 4 HAD NO EFFECTIVE COVERAGE AT ALL — six consecutive mutants
 * survived, one for every line of it**, found by the eighth mutation sweep.
 *
 * The cause is one fixture: `healthy()` is all-FS, so `fsPct` was **100** in
 * every fixture that had links at all, and 100 satisfies BOTH readings of every
 * comparison in the check — `>= 90` and `> 90`, `links.length === 0` and
 * `!== 0`, and a rows list that filters `!== "FS"` or `=== "FS"` is empty either
 * way when everything is FS. ⚠ **A check tested only from far above its
 * threshold is a check not tested**, which is `pdf.ts:661`'s lesson arriving in
 * the module that DEFINES the thresholds rather than the one that renders them.
 */

test("⚠⚠ check 4 measures the REAL FS share and names the rows that are not FS", () => {
  // Kills the `links.length === 0` → `!== 0` mutant at the `fsPct` line, which
  // pinned the share to 100 on every programme that HAS relationships, and the
  // `x.l.type !== "FS"` → `=== "FS"` mutant, which reports the compliant rows
  // as the offenders — a fidelity report naming exactly the wrong half.
  const checks = run(
    base([
      { id: "A", durationDays: 5 },
      { id: "B", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
      { id: "C", durationDays: 5, predecessors: [{ from: "A", type: "SS", lagDays: 0 }] },
    ]),
  );
  const c = by(checks, "4");
  assert.equal(c.value, 50, "one FS of two links is 50%, not 100");
  assert.equal(c.status, "fail");
  assert.deepEqual(c.rows, ["C"], "the SS row is named, not the FS one");
});

test("⚠⚠ check 4 at EXACTLY 90% passes — the criterion is ≥ 90, not > 90", () => {
  // ⚠⚠ The published threshold is "≥ 90%" and this module is where it is
  // DECIDED. `pdf.ts:103` was the same substitution one layer out, rendering ≥
  // as >; there it changed what a reader saw, here it changes who passes.
  const tasks: TaskInput[] = [{ id: "A", durationDays: 5 }];
  for (let i = 0; i < 9; i++) {
    tasks.push({
      id: `F${i}`,
      durationDays: 5,
      predecessors: [{ from: "A", type: "FS", lagDays: 0 }],
    });
  }
  tasks.push({ id: "S", durationDays: 5, predecessors: [{ from: "A", type: "SS", lagDays: 0 }] });
  const c = by(run(base(tasks)), "4");
  assert.equal(c.value, 90, "nine FS of ten links");
  assert.equal(c.status, "pass", "at exactly 90 the schedule PASSES");
});

test("⚠ a programme WITH relationships is graded, not excused — check 4's control", () => {
  // Kills the three remaining `links.length === 0` → `!== 0` mutants, on the
  // status, the value and the note. Each one turns a graded check into
  // "notApplicable — No relationships to assess." on a programme whose logic is
  // entirely present, which is invariant 8's silent truncation wearing the
  // costume of the thing invariant 8 asks for.
  const c = by(run(healthy()), "4");
  assert.equal(c.status, "pass", "links exist, so the check RUNS");
  assert.equal(c.value, 100);
  assert.equal(c.note, undefined, "the no-relationships note belongs to the empty case only");
});

/**
 * ⚠⚠ **`within` IS THE SHARED TOLERANCE GATE FOR EIGHT CHECKS** — 1, 3, 5, 6,
 * 8, 10, M1 and M3 — and until this test every fixture in this file had at most
 * three eligible rows, so `pct` could only ever be 0, 0.33, 0.5 or 1.
 * **Nothing could sit ON 5%, and that is the only place `<=` and `<` disagree.**
 * THE FIXTURE WAS THE GAP, not the assertion.
 */
test("⚠⚠ a schedule sitting EXACTLY on the tolerance PASSES — ≤ 5%, not < 5%", () => {
  // Twenty eligible rows in one chain, exactly one carrying a hard constraint.
  const tasks: TaskInput[] = [{ id: "R0", durationDays: 2 }];
  for (let i = 1; i < 20; i++) {
    tasks.push({
      id: `R${i}`,
      durationDays: 2,
      predecessors: [{ from: `R${i - 1}`, type: "FS", lagDays: 0 }],
      ...(i === 5
        ? { constraint: "mustStartOn" as const, constraintDate: "2026-03-16" }
        : {}),
    });
  }
  const c = by(run(base(tasks)), "5");
  assert.equal(c.value, 5, "one hard constraint in twenty rows is exactly 5%");
  assert.equal(c.status, "pass", "the tolerance is INCLUSIVE — at 5% the schedule passes");
});

/**
 * ⚠⚠ **CHECK 9 HAD ONE TEST AND SIX SURVIVORS.** *"invalid dates catch an actual
 * in the future"* asserts the FAILING direction only — one row, one actual, one
 * `fail` — so every mutant that widens the check into flagging LEGITIMATE rows
 * went unnoticed. Two of them (`&&` → `||`, twice) report **every row that has
 * an actual at all** as an invalid date, on a programme where nothing is wrong.
 *
 * ⚠ **A check tested only in the direction that fails is half tested**, and this
 * is the half that reaches a user: a fidelity report that cries wolf on every
 * progressed row is one nobody reads again.
 */

/** An honest in-progress programme: nothing about it is invalid. */
const progressed = () =>
  base(
    [
      // Complete: started and finished before the data date.
      {
        id: "done",
        durationDays: 5,
        actualStart: "2026-03-02",
        actualFinish: "2026-03-06",
      },
      // In progress: started before the data date, not yet finished.
      { id: "started", durationDays: 10, actualStart: "2026-03-09" },
      // Not started, and forecast to start AFTER the data date.
      {
        id: "future",
        durationDays: 5,
        constraint: "startNoEarlierThan",
        constraintDate: "2026-03-23",
      },
    ],
    { dataDate: "2026-03-16" },
  );

test("⚠⚠ check 9 passes on an honest in-progress programme — the direction never tested", () => {
  // Kills both `&&` → `||` mutants (every row carrying an actual reported as an
  // invalid date), the `r && …` → `r || …` mutant (every row, full stop), and
  // the `status === "notStarted"` → `!==` mutant, which flags exactly the rows
  // that HAVE legitimately started before the data date.
  const c = by(run(progressed()), "9");
  assert.equal(c.status, "pass");
  assert.deepEqual(c.rows, [], "nothing here is invalid");
});

test("⚠ an actual START on the data date itself is valid — > , not >=", () => {
  const checks = run(
    base([{ id: "A", durationDays: 5, actualStart: "2026-03-16" }], { dataDate: "2026-03-16" }),
  );
  const c = by(checks, "9");
  assert.equal(c.status, "pass", "work that started TODAY is not work that started in the future");
});

test("⚠ an actual FINISH on the data date itself is valid — > , not >=", () => {
  const checks = run(
    base([{ id: "A", durationDays: 5, actualStart: "2026-03-09", actualFinish: "2026-03-16" }], {
      dataDate: "2026-03-16",
    }),
  );
  const c = by(checks, "9");
  assert.equal(c.status, "pass", "work that finished TODAY is not work that finished in the future");
});

test("⚠ a forecast starting ON the data date is valid — only strictly BEFORE is stale", () => {
  const checks = run(
    base(
      [
        {
          id: "A",
          durationDays: 5,
          constraint: "startNoEarlierThan",
          constraintDate: "2026-03-16",
        },
      ],
      { dataDate: "2026-03-16" },
    ),
  );
  const c = by(checks, "9");
  assert.equal(c.status, "pass", "a row forecast to start today is not a row forecast in the past");
});

/**
 * ⚠⚠ **`qualityScore`'s THREE COUNTS WERE ASSERTED ONLY AS INEQUALITIES** —
 * `ran > 0`, `failed === 0`, `notApplicable >= 3` — so inverting either
 * `=== "pass"` or `=== "notApplicable"` into `!==` left the suite green while
 * the panel's headline numbers became the count of everything ELSE.
 *
 * ⚠ The assertions below RE-DERIVE the truth from the check list rather than
 * hard-coding 11 and 6, so adding a fifteenth DCMA point does not turn a guard
 * into a chore — but the sum is exact and a mutant cannot satisfy it.
 */
test("⚠⚠ the score counts what it says it counts, and the three add up", () => {
  const checks = run(healthy());
  const score = qualityScore(checks);
  assert.equal(score.passed, checks.filter((c) => c.status === "pass").length, "passed");
  assert.equal(score.failed, checks.filter((c) => c.status === "fail").length, "failed");
  assert.equal(
    score.notApplicable,
    checks.filter((c) => c.status === "notApplicable").length,
    "notApplicable",
  );
  assert.equal(
    score.passed + score.failed + score.notApplicable,
    checks.length,
    "every check is counted exactly once",
  );
  assert.equal(score.ran, score.passed + score.failed, "notApplicable never counts against a schedule");
});

/**
 * ⚠⚠ **`argMin`/`argMax` PROMISE "Ties go to input order, so it is stable" AND
 * NOTHING TESTED A TIE.** Check 1 excuses exactly one row at each end of the
 * programme — the project's own start and finish — and picks them with these
 * two helpers. Loosen either comparison to `<=`/`>=` and a DIFFERENT row is
 * excused whenever two rows share a date, so the open-ends list a person is
 * handed names the wrong row. ⚠ Two rows starting on the same day is not an
 * edge case in a real programme; it is the first week of one.
 */
test("⚠⚠ two rows starting on the same day — the FIRST is the project start, by input order", () => {
  const checks = run(
    base([
      { id: "A", durationDays: 5 },
      { id: "B", durationDays: 5 },
      { id: "C", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    ]),
  );
  // A and B both start 2026-03-02. A is excused as the project start; B is a
  // genuine open end. Break the tie the other way and the report swaps them.
  assert.deepEqual(by(checks, "1").rows, ["B"]);
});

test("⚠⚠ two rows finishing on the same day — the FIRST is the project finish, by input order", () => {
  const checks = run(
    base([
      { id: "A", durationDays: 5 },
      { id: "C", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
      { id: "D", durationDays: 10 },
    ]),
  );
  // C and D both finish 2026-03-13. C is excused as the project finish; D is a
  // genuine open end at both ends and is named once.
  assert.deepEqual(by(checks, "1").rows, ["D"]);
});

/**
 * ⚠⚠ **BOTH "HIGH" CHECKS ARE STRICTLY ABOVE THEIR THRESHOLD, AND NEITHER WAS
 * EVER MEASURED AT IT.** Check 6 is named `High float (> 44d)` and check 8
 * `High duration (> 44d)` — the `>` is in the name a person reads. Relaxing
 * either to `>=` flags every row sitting exactly ON the threshold, which for
 * check 8 is every row a planner rounded to the standard.
 */
test("⚠ float exactly AT the threshold is not high float — the name says > 44d", () => {
  const input = base([
    { id: "A", durationDays: 5 },
    { id: "B", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    { id: "P", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    { id: "M", durationDays: 0, predecessors: [{ from: "B", type: "FS", lagDays: 0 }] },
  ]);
  // P carries exactly one day of total float; the threshold is set to one day.
  const checks = checkQuality(input, schedule(input), { highDays: 1 });
  const c = by(checks, "6");
  assert.deepEqual(c.rows, [], "one day of float is not MORE than one day");
  assert.equal(c.status, "pass");
});

test("⚠ a duration exactly AT the threshold is not a high duration — the name says > 44d", () => {
  const input = base([
    { id: "A", durationDays: 5 },
    { id: "B", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    { id: "P", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    { id: "M", durationDays: 0, predecessors: [{ from: "B", type: "FS", lagDays: 0 }] },
  ]);
  const checks = checkQuality(input, schedule(input), { highDays: 5 });
  const c = by(checks, "8");
  assert.deepEqual(c.rows, [], "a five-day row is not LONGER than five days");
  assert.equal(c.status, "pass");
});

/**
 * ⚠⚠ **DCMA 12 IS THE ONLY CHECK THAT IS AN EXPERIMENT, AND ITS TWO CHOICES —
 * WHICH ROW TO PERTURB, AND WHICH ROWS TO LEAVE ALONE — WERE BOTH UNTESTED.**
 * The existing test uses a three-row chain in which EVERY row is critical, so
 * "bump the critical row" and "bump all the others" move the finish alike, and
 * "find the first critical incomplete row" and "find the first row at all" pick
 * the same row. A fixture where every candidate is equivalent cannot tell an
 * experiment from a coin toss.
 */
test("⚠⚠ check 12 perturbs THE critical row — a one-row programme still moves", () => {
  // Kills `t.id === criticalRow.id` -> `!==`, which bumps every row EXCEPT the
  // one chosen. With a single row there is no "except", so the perturbed
  // schedule is the original and the check reports a broken critical path on a
  // programme whose path is a single row and cannot be broken.
  const c = by(run(base([{ id: "A", durationDays: 5 }])), "12");
  assert.equal(c.status, "pass");
  assert.match(String(c.note), /moved to/);
});

test("⚠⚠ check 12 skips COMPLETE rows when choosing what to perturb", () => {
  // Kills `critical && role !== "summary" && status !== "complete"` -> `||`,
  // which picks the first row satisfying ANY of the three — here the completed
  // one, whose dates are pinned by its actuals. Bumping it moves nothing, so a
  // healthy programme is told its critical path does not propagate.
  const input = base(
    [
      { id: "done", durationDays: 5, actualStart: "2026-03-02", actualFinish: "2026-03-06" },
      { id: "A", durationDays: 5, predecessors: [{ from: "done", type: "FS", lagDays: 0 }] },
      { id: "B", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    ],
    { dataDate: "2026-03-09" },
  );
  const c = by(checkQuality(input, schedule(input)), "12");
  assert.equal(c.status, "pass", "the completed row is not a candidate");
  assert.match(String(c.note), /Added 660d to A/, "and A is the row that was perturbed");

  const labelled = by(
    checkQuality(input, schedule(input), { labelOf: (id) => (id === "A" ? "Row 2 (Pour Slab)" : id) }),
    "12",
  );
  assert.match(String(labelled.note), /Added 660d to Row 2 \(Pour Slab\)/);
});

/**
 * ⚠⚠ **CPLI HAD ONE TEST AND IT ASSERTED `typeof c.value === "number"`.** Every
 * arithmetic mutant in the index therefore survived — the float it reads, the
 * span it divides by, and the threshold it is judged against. **A test that
 * asserts a TYPE is a test that the code ran, not a test of what it computed.**
 */
test("⚠⚠ CPLI is computed from the WORST float over the WHOLE span", () => {
  // Kills Math.min -> Math.max (P carries 8 days of float against the critical
  // rows' 5, so the index would read 1.444) and Math.max -> Math.min (the span
  // collapses to 1 day and the index reads 6).
  const input = base(
    [
      { id: "A", durationDays: 5 },
      { id: "B", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
      { id: "P", durationDays: 2, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    ],
    { imposedFinish: "2026-03-20" },
  );
  const c = by(checkQuality(input, schedule(input)), "13");
  assert.equal(c.value, 1.278, "(18 days + 5 days of worst float) / 18 days");
  assert.equal(c.status, "pass");
});

test("⚠⚠ CPLI at EXACTLY 0.95 passes — the criterion is ≥ 0.95, not > 0.95", () => {
  // Twenty days of span carrying one day of negative float is 0.95 exactly, and
  // 0.95 is the published acceptance threshold — the same ≥/> substitution that
  // `pdf.ts:103` made when RENDERING it.
  const input = base(
    [
      { id: "A", durationDays: 5 },
      {
        id: "B",
        durationDays: 5,
        predecessors: [{ from: "A", type: "FS", lagDays: 0 }],
        constraint: "finishNoLaterThan",
        constraintDate: "2026-03-12",
      },
    ],
    { imposedFinish: "2026-03-22" },
  );
  const c = by(checkQuality(input, schedule(input)), "13");
  assert.equal(c.value, 0.95);
  assert.equal(c.status, "pass", "at exactly 0.95 the schedule PASSES");
});

/**
 * ⚠⚠ **BEI's THREE ARITHMETIC MUTANTS ALL SURVIVED ON A TWO-ROW FIXTURE.**
 * `check 14 measures completion against what the baseline promised` uses one
 * complete row of two, and **one of two is one of two whichever half you
 * count** — inverting `status === "complete"` gives the same 0.5. The fixture
 * below is deliberately asymmetric: three due, two done.
 */
test("⚠⚠ BEI counts what the baseline had DUE and what is actually DONE", () => {
  // `onBoundary`'s baseline finish is the data date itself, so it is due —
  // kills `b.finish <= dataDate` -> `<`. `future` is baselined AFTER the data
  // date, so it is not — kills `b && …` -> `b || …`. Two of the three due rows
  // are complete, so inverting the completion test reads 0.333 — kills
  // `status === "complete"` -> `!==`.
  const input = base(
    [
      { id: "onTime", durationDays: 5, actualStart: "2026-03-02", actualFinish: "2026-03-06" },
      { id: "onBoundary", durationDays: 5, actualStart: "2026-03-09", actualFinish: "2026-03-16" },
      { id: "late", durationDays: 5 },
      { id: "future", durationDays: 5 },
    ],
    { dataDate: "2026-03-16" },
  );
  const baseline = baselineOf({
    onTime: ["2026-03-02", "2026-03-06"],
    onBoundary: ["2026-03-09", "2026-03-16"],
    late: ["2026-03-09", "2026-03-13"],
    future: ["2026-03-23", "2026-03-30"],
  });
  const c = by(checkQuality(input, schedule(input), { baseline }), "14");
  assert.equal(c.value, 0.667, "two of the three rows due by the data date are done");
  assert.match(String(c.note), /2 of 3/);
  assert.deepEqual(c.rows, ["late"], "and the one that is not is named");
});

test("⚠⚠ BEI at EXACTLY 0.95 passes — the criterion is ≥ 0.95, not > 0.95", () => {
  const tasks: TaskInput[] = [];
  const rows: Record<string, [string, string]> = {};
  for (let i = 0; i < 20; i++) {
    tasks.push(
      i < 19
        ? { id: `T${i}`, durationDays: 5, actualStart: "2026-03-02", actualFinish: "2026-03-06" }
        : { id: `T${i}`, durationDays: 5 },
    );
    rows[`T${i}`] = ["2026-03-02", "2026-03-06"];
  }
  const input = base(tasks, { dataDate: "2026-03-16" });
  const c = by(checkQuality(input, schedule(input), { baseline: baselineOf(rows) }), "14");
  assert.equal(c.value, 0.95, "nineteen of twenty");
  assert.equal(c.status, "pass", "at exactly 0.95 the schedule PASSES");
});

test("⚠⚠ check 11 at EXACTLY the tolerance passes — ≤ 5%, not < 5%", () => {
  // Check 11 does NOT route through `within` — it divides by allTasks and
  // compares in place, so it needed its own boundary. Twenty baselined rows,
  // exactly one of them late.
  const tasks: TaskInput[] = [];
  const rows: Record<string, [string, string]> = {};
  for (let i = 0; i < 20; i++) {
    tasks.push({ id: `R${i}`, durationDays: 5 });
    rows[`R${i}`] = ["2026-03-02", i === 3 ? "2026-03-04" : "2026-03-06"];
  }
  const input = base(tasks);
  const c = by(checkQuality(input, schedule(input), { baseline: baselineOf(rows) }), "11");
  assert.equal(c.value, 5, "one late row in twenty is exactly 5%");
  assert.deepEqual(c.rows, ["R3"]);
  assert.equal(c.status, "pass", "the tolerance is INCLUSIVE");
});

// ---------------------------------------------------------------------------
// §18.2.1's "which DCMA checks run" — the selection.
//
// ⚠⚠ **Two rulings are being held to here and neither is re-openable in a test.**
//   1. ALL SEVENTEEN are selectable — the fourteen DCMA points and Sequence's own
//      M1, M2 and M3. An M check is still a check.
//   2. A deselected check STILL APPEARS, with a status of its own. Omitting it
//      would be `plan.md` invariant 8's silent truncation reached through the
//      front door, and reusing `notApplicable` would conflate "you switched this
//      off" with "this engine has no baseline to run it against" — the exact
//      conflation `ownerOf`'s docblock exists to prevent one field away.
// ---------------------------------------------------------------------------

import { QUALITY_CHECKS } from "../../model/qualityChecks";
import { CHECK_STATUS_TEXT, type QualityOptions } from "./quality";

const runWith = (input: ScheduleInput, options: QualityOptions) =>
  checkQuality(input, schedule(input), options);

/**
 * A programme with something to say about most checks: a lead, a lag, a hard
 * constraint and a manual row, so a deselected check has a real measurement to
 * lose rather than an empty one.
 */
const messy = () =>
  base(
    [
      { id: "A", durationDays: 5 },
      { id: "B", durationDays: 5, predecessors: [{ from: "A", type: "FS", lagDays: -2 }] },
      { id: "C", durationDays: 5, predecessors: [{ from: "B", type: "FS", lagDays: 3 }] },
      {
        id: "D",
        durationDays: 5,
        constraint: "mustFinishOn",
        constraintDate: "2026-04-20",
        scheduling: "manual",
      },
    ],
    { dataDate: "2026-03-09" },
  );

test("⛔⛔ the SEVENTEEN the engine returns are the seventeen the settings page offers", () => {
  // The control for every selection test below: if these two lists disagree,
  // some check is either ungradeable or unswitchable and nothing else here
  // would say so. ⚠ Order too — the settings page lists them in report order.
  const checks = run(messy());
  assert.deepEqual(
    checks.map((c) => c.ref),
    QUALITY_CHECKS.map((c) => c.ref),
    "the engine's refs and `model/qualityChecks.ts` have drifted",
  );
  assert.equal(checks.length, 17, "fourteen DCMA points and Sequence's own three");
  for (const c of checks) {
    const known = QUALITY_CHECKS.find((q) => q.ref === c.ref)!;
    assert.ok(
      c.name.startsWith(known.name),
      `check ${c.ref} is named "${c.name}" and the settings page calls it "${known.name}"`,
    );
  }
});

test("⛔⛔ NOTHING deselected is byte-for-byte the report that shipped before — the regression guard", () => {
  const input = messy();
  const before = checkQuality(input, schedule(input));
  assert.equal(before.length, 17);
  assert.deepEqual(before.map((c) => c.status).filter((s) => s === "deselected"), []);
  // ⚠ Three spellings of "nothing is switched off", because the option is
  // optional AND takes a list, and an implementation could honour one and not
  // the others — `undefined`, absent, and empty.
  assert.deepEqual(runWith(input, {}), before, "an empty options object graded something differently");
  assert.deepEqual(runWith(input, { skipChecks: [] }), before, "an empty list is not the same as no list");
  assert.deepEqual(
    runWith(input, { skipChecks: undefined }),
    before,
    "an explicit undefined is not the same as no list",
  );
});

test("⛔⛔ deselecting ONE check changes THAT ref and leaves the other sixteen untouched", () => {
  const input = messy();
  const before = checkQuality(input, schedule(input));
  const after = runWith(input, { skipChecks: ["3"] });

  assert.equal(after.length, 17, "the deselected row was DROPPED — that is invariant 8's truncation");
  assert.equal(by(after, "3").status, "deselected");
  // ⚠⚠ WHICH ref changed, named. "Something changed" would pass with the wrong
  // check switched off, which is the whole failure mode a person would report.
  assert.deepEqual(
    after.filter((c, i) => JSON.stringify(c) !== JSON.stringify(before[i])).map((c) => c.ref),
    ["3"],
    "deselecting check 3 disturbed some other check",
  );
});

test("⛔⛔ the deselected row keeps its ref, name and threshold and drops its measurement", () => {
  const input = messy();
  const before = by(checkQuality(input, schedule(input)), "3");
  const after = by(runWith(input, { skipChecks: ["3"] }), "3");

  // ⚠ The control: check 3 really did measure something on this programme, so
  // "the value is null" below is a value being dropped rather than a check that
  // never had one.
  assert.equal(before.status, "fail");
  assert.deepEqual(before.rows, ["C"]);

  assert.equal(after.name, before.name, "a switched-off point of the report must still say WHICH point");
  assert.equal(after.threshold, before.threshold);
  assert.equal(after.value, null, "a check that was not graded must not print a number");
  assert.deepEqual(after.rows, [], "and must not name rows it did not judge");
  assert.ok(after.note && after.note.length > 10, "it must say why it is not graded");
  assert.notEqual(after.note, before.note);
});

test("⛔⛔ `deselected` is NOT `notApplicable` — the two statuses stay apart where they collide", () => {
  /**
   * ⚠⚠ **The case that would hide a reused status.** Check 11 has no baseline
   * here, so it reads `notApplicable` already; deselect it and a lazy
   * implementation returns the same string it would have returned anyway.
   * "You switched this off" and "there is no baseline to measure against" are
   * different findings and a person acts differently on each.
   */
  const input = messy();
  assert.equal(by(checkQuality(input, schedule(input)), "11").status, "notApplicable");
  const after = by(runWith(input, { skipChecks: ["11"] }), "11");
  assert.equal(after.status, "deselected");
  assert.notEqual(after.status, "notApplicable");
  assert.notEqual(
    after.note,
    "No primary baseline set — nothing to measure against.",
    "it is still telling them about the baseline rather than about their own setting",
  );
});

test("⛔⛔ EVERY one of the seventeen can be switched off, one at a time — M1–M3 included", () => {
  // ⚠ Ruled: the scope is all seventeen, not the fourteen DCMA points.
  // A loop over the vocabulary means a check added later is covered the day it
  // is added rather than the day somebody remembers to extend this list.
  const input = messy();
  for (const { ref } of QUALITY_CHECKS) {
    const after = runWith(input, { skipChecks: [ref] });
    assert.equal(after.length, 17, `${ref}: the report lost a row`);
    assert.equal(by(after, ref).status, "deselected", `${ref} cannot be switched off`);
    assert.deepEqual(
      after.filter((c) => c.status === "deselected").map((c) => c.ref),
      [ref],
      `switching off ${ref} switched off something else too`,
    );
  }
});

test("⚠ several at once, and an unknown ref switches nothing off", () => {
  const input = messy();
  const after = runWith(input, { skipChecks: ["2", "M1", "not-a-check"] });
  assert.deepEqual(
    after.filter((c) => c.status === "deselected").map((c) => c.ref),
    ["2", "M1"],
    "a settings file from a later build must not cost a check that does exist",
  );
});

test("⛔⛔ the score counts switched-off checks SEPARATELY, and the four still add up", () => {
  const checks = runWith(messy(), { skipChecks: ["1", "M3"] });
  const score = qualityScore(checks);
  assert.equal(score.deselected, 2);
  assert.equal(score.deselected, checks.filter((c) => c.status === "deselected").length);
  // ⚠⚠ Not folded into `notApplicable`: a headline reading "six could not run"
  // when two of the six were the person's own choice is the conflation the
  // status was split to avoid, arriving in the one place they would see it.
  assert.equal(
    score.notApplicable,
    checks.filter((c) => c.status === "notApplicable").length,
    "switched-off checks are being counted as checks that could not run",
  );
  assert.equal(
    score.passed + score.failed + score.notApplicable + score.deselected,
    checks.length,
    "every check is counted exactly once",
  );
  assert.equal(score.ran, score.passed + score.failed, "a switched-off check never counts as run");
});

test("⛔ the four statuses read as four different words", () => {
  // ⚠ `notApplicable` and `deselected` are the pair that matters: the panel
  // prints these, and printing one word for both would put the conflation the
  // engine avoids back on the screen.
  const words = Object.values(CHECK_STATUS_TEXT);
  assert.equal(new Set(words).size, words.length, `two statuses read the same: ${words.join(", ")}`);
  assert.notEqual(CHECK_STATUS_TEXT.deselected, CHECK_STATUS_TEXT.notApplicable);
});

/** ⚠ Pinned by the 0.6.5 mutation sweep: a share EXACTLY at the tolerance passes — "≤", as the threshold says. */
test("open ends and high float: a share exactly AT the tolerance passes", () => {
  // Two chains, A→B and C→D (D the longer). The excused start is A, the excused finish D; C has no
  // predecessor and B no successor — 2 open ends of 4 rows, exactly 50%.
  const input = base([
    { id: "A", durationDays: 2 },
    { id: "B", durationDays: 2, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    { id: "C", durationDays: 2 },
    { id: "D", durationDays: 6, predecessors: [{ from: "C", type: "FS", lagDays: 0 }] },
  ]);
  const checks = checkQuality(input, schedule(input), { tolerance: 0.5, highDays: 0 });
  const logic = by(checks, "1");
  assert.equal(logic.value, 50, "control: exactly half are open ends");
  assert.equal(logic.status, "pass");
  // High float over 0 days: A and B float (their chain is shorter), C and D do not — exactly half.
  const float = by(checks, "6");
  assert.equal(float.value, 50, "control: exactly half have float");
  assert.equal(float.status, "pass");
});
