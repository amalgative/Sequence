/**
 * **The instrument for §4.2 item 4 — a differential net over the whole engine.**
 *
 * ## ⚠⚠ Why this exists, and why now
 *
 * Every slice of `plan.md` §7.9 item 4 so far has been **provably inert**: the
 * thing added had no consumer, so the suite staying green WAS the proof that
 * nothing moved. Wiring `hourPrecision` into the passes ends that. From here a
 * change touches arithmetic every existing programme already runs through, and
 * a green suite only says *the cases somebody thought to write down* still hold.
 *
 * ⚠ This repo's rule is *"get a baseline that CAN change, and prove it can."*
 * So: schedule a broad set of programmes, record **every field of every result**,
 * and compare. A change that moves any date, float, status, warning or
 * explanation on any of them fails here and names the row.
 *
 * ## ⚠⚠ Regenerating this snapshot is how the guard DIES
 *
 * `UPDATE_ENGINE_BASELINE=1` rewrites it. That is deliberately awkward and
 * deliberately loud: a snapshot regenerated to make a red test go green records
 * the bug as the expectation. **Regenerate only when a diff has been read line
 * by line and the movement is intended** — and say so in the commit.
 *
 * ⚠ The programmes below are not a sample of real projects; they are chosen to
 * touch every branch the passes have — elapsed durations, every constraint,
 * progress and out-of-sequence, summaries, milestones, calendar exceptions,
 * every relationship type, leads, deadlines and an imposed finish.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { schedule } from "./schedule";
import { DEFAULT_CALENDAR } from "../calendar/calendar";
import { allFixtures } from "../../../test/fixtures/loader";
import type { ScheduleInput, TaskInput } from "./types";

/**
 * ⚠ `fileURLToPath`, never `.pathname`: this repo's own path contains a SPACE.
 *
 * ⚠⚠ **NOT under `test/fixtures/`, and that is not a preference.**
 * `allFixtures()` globs EVERY `.json` in that directory and calls each one a
 * hand-computed programme. Writing the baseline there made it a fixture with no
 * `.input`, which broke this test AND `fixtures.test.ts` — caught within the
 * minute because the very next run failed. **Any JSON dropped into
 * `test/fixtures/` becomes a fixture.**
 */
const SNAPSHOT = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../test/baselines/engine-schedule.json",
);

const base = (tasks: TaskInput[], extra: Partial<ScheduleInput> = {}): ScheduleInput => ({
  tasks,
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
  projectStart: "2026-03-02",
  ...extra,
});
const t = (id: string, durationDays: number, rest: Partial<TaskInput> = {}): TaskInput => ({
  id,
  durationDays,
  ...rest,
});
const fs = (from: string, lagDays = 0) => [{ from, type: "FS" as const, lagDays }];

/** A six-day calendar with an exception in BOTH directions (§4.1). */
const SIX_DAY = {
  id: "cal_six",
  name: "Six day",
  workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const,
  hoursPerDay: 8,
  exceptions: [
    { date: "2026-03-11", working: false, note: "site shutdown" },
    { date: "2026-03-15", working: true, note: "Sunday pour" },
  ],
};

const PROGRAMMES: Record<string, ScheduleInput> = {
  "fs-chain": base([t("A", 5), t("B", 3, { predecessors: fs("A") }), t("C", 2, { predecessors: fs("B", 2) })]),

  "every-relationship": base([
    t("A", 5),
    t("B", 3, { predecessors: [{ from: "A", type: "SS", lagDays: 1 }] }),
    t("C", 4, { predecessors: [{ from: "A", type: "FF", lagDays: 0 }] }),
    t("D", 2, { predecessors: [{ from: "B", type: "SF", lagDays: 0 }] }),
    // ⚠ A LEAD — §5.4 counts these because they usually hide a task.
    t("E", 3, { predecessors: fs("A", -2) }),
  ]),

  "elapsed-and-fractions": base([
    t("A", 2, { elapsed: true }),
    // ⚠ The `0.5ed` that blanked every date on the programme before a150e4d.
    t("B", 0.5, { elapsed: true, predecessors: fs("A") }),
    t("C", 0.5, { predecessors: fs("B") }),
    t("D", 1.5, { predecessors: fs("C") }),
  ]),

  "constraints": base(
    ["startNoEarlierThan", "startNoLaterThan", "finishNoEarlierThan", "finishNoLaterThan", "mustStartOn", "mustFinishOn"].map(
      (c, i) => t(`C${i}`, 3, { constraint: c as TaskInput["constraint"], constraintDate: "2026-03-16" }),
    ).concat([t("ALAP", 3, { constraint: "alap" }), t("ASAP", 3, { constraint: "asap" })]),
  ),

  "progress-and-out-of-sequence": base(
    [
      t("done", 5, { actualStart: "2026-03-02", actualFinish: "2026-03-06" }),
      t("running", 5, { actualStart: "2026-03-04", remainingDurationDays: 2, predecessors: fs("done") }),
      t("by-percent", 4, { actualStart: "2026-03-03", percentCompleteDuration: 75 }),
      /**
       * ⚠⚠ **A percentage whose remainder lands where ROUNDING MATTERS.**
       * `by-percent` above is 4d at 75% — exactly 1.0 remaining — so `round`,
       * `ceil` and `floor` all agree on it and the net could not tell them
       * apart. Break-testing found that gap: swapping `remainingOf`'s `Math.round`
       * for `Math.ceil` moved nothing in the whole suite OR in this net.
       * 3d at 90% is 0.3 remaining, where they disagree.
       */
      t("by-percent-rounding", 3, { actualStart: "2026-03-03", percentCompleteDuration: 90 }),
      t("waiting", 3, { predecessors: fs("running") }),
    ],
    { dataDate: "2026-03-09", outOfSequence: "progressOverride" },
  ),

  "summaries-and-milestones": base([
    t("parent", 0),
    t("kid-1", 4, { parentId: "parent" }),
    t("kid-2", 6, { parentId: "parent", predecessors: [{ from: "kid-1", type: "SS", lagDays: 1 }] }),
    t("gate", 0, { predecessors: fs("kid-2") }),
    t("after", 2, { predecessors: fs("gate") }),
  ]),

  "calendar-exceptions": {
    ...base([t("A", 8), t("B", 4, { predecessors: fs("A") }), t("C", 3, { calendarId: DEFAULT_CALENDAR.id, predecessors: fs("A") })]),
    calendars: [DEFAULT_CALENDAR, SIX_DAY as never],
    projectCalendarId: "cal_six",
  },

  "deadline-and-imposed-finish": base(
    [t("A", 5, { deadline: "2026-03-04" }), t("B", 5, { predecessors: fs("A"), deadline: "2026-04-30" })],
    { imposedFinish: "2026-03-20", criticalThresholdDays: 2 },
  ),

  "manual-rows": base([
    t("auto", 3),
    t("manual", 3, { scheduling: "manual", manualStart: "2026-03-02", manualFinish: "2026-03-04", predecessors: fs("auto") }),
  ]),
};

/** Every field of every result, ordered so the JSON cannot wobble. */
function snapshotOf(input: ScheduleInput): unknown {
  const r = schedule(input);
  return {
    projectStart: r.projectStart,
    projectFinish: r.projectFinish,
    projectStartDay: r.projectStartDay,
    projectFinishDay: r.projectFinishDay,
    cycles: r.cycles,
    openEnds: {
      noPredecessor: [...r.openEnds.noPredecessor].sort(),
      noSuccessor: [...r.openEnds.noSuccessor].sort(),
    },
    warnings: [...r.warnings].sort(),
    // ⚠ Sorted by id — `Map` order is insertion order, which is an input detail.
    tasks: Object.fromEntries([...r.tasks.entries()].sort(([a], [b]) => a.localeCompare(b))),
  };
}

/**
 * ⚠⚠ **Compared THROUGH JSON, both sides, and this is not a shortcut.**
 * The recorded baseline has been through `JSON.stringify`, which DROPS a key
 * whose value is `undefined` and turns `-0` into `0`. A live result keeps
 * `drivingPredecessor: undefined` and really does compute `freeFloat: -0` (from
 * negating a zero), and `deepEqual` distinguishes both — so a straight
 * comparison fails on every run while the engine has not moved at all.
 *
 * ⚠ The snapshot's representation IS JSON. Normalising the live side to the
 * same representation is what makes the two comparable; doing it by hand-listing
 * the fields that wobble is how a real difference gets normalised away too.
 */
const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

function currentSnapshot(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of Object.keys(PROGRAMMES).sort()) out[name] = snapshotOf(PROGRAMMES[name]!);
  // ⚠ The hand-computed fixtures go through the same net, so a change that
  // moves them shows the WHOLE result and not just the few fields they assert.
  for (const f of allFixtures()) out[`fixture:${f.name}`] = snapshotOf(f.input as ScheduleInput);
  return out;
}

test("⚠⚠ the engine's whole output is unchanged — the differential net", () => {
  const current = currentSnapshot();

  if (process.env.UPDATE_ENGINE_BASELINE === "1") {
    writeFileSync(SNAPSHOT, `${JSON.stringify(current, null, 2)}\n`);
    assert.fail(
      "engine baseline REWRITTEN. This is not a passing run: re-run without " +
        "UPDATE_ENGINE_BASELINE, and read the diff line by line before committing it.",
    );
  }

  assert.ok(existsSync(SNAPSHOT), `no baseline at ${SNAPSHOT} — generate it with UPDATE_ENGINE_BASELINE=1`);
  const recorded = JSON.parse(readFileSync(SNAPSHOT, "utf8")) as Record<string, unknown>;

  /**
   * ⚠⚠ **The instrument first, and this is not a formality.** A snapshot test
   * whose subject silently produced nothing would compare `{}` to `{}` and pass
   * forever — this repo has shipped exactly that failure. So: the net must hold
   * real programmes, and those programmes must have scheduled.
   */
  const names = Object.keys(recorded);
  assert.ok(names.length >= 12, `only ${names.length} programmes in the net — it is not covering the engine`);
  for (const name of names) {
    const snap = recorded[name] as { tasks: Record<string, unknown>; projectFinish: string };
    assert.ok(Object.keys(snap.tasks).length > 0, `${name} recorded no tasks — it never scheduled`);
    assert.ok(snap.projectFinish, `${name} recorded no project finish`);
  }

  // ⚠ Compared per programme, so a failure names the one that moved rather than
  // printing every result in the net.
  for (const name of Object.keys(current)) {
    assert.deepEqual(
      asJson(current[name]),
      recorded[name],
      `${name} scheduled differently. If this movement is INTENDED, read the whole ` +
        `diff, then regenerate with UPDATE_ENGINE_BASELINE=1 and say so in the commit.`,
    );
  }
  assert.deepEqual(Object.keys(current).sort(), names.sort(), "a programme was added to or removed from the net");
});
