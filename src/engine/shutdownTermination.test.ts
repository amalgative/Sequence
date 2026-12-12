import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * The engine's two walks over non-working days TERMINATE — across a shutdown of any length and on a
 * calendar with no working day at all. Run in a child, because a synchronous loop that never ends
 * cannot be stopped by `--test-timeout` from inside the same process.
 *
 * ⚠ Both walks were capped at 31 days, which made them give up inside any longer shutdown:
 * `levelling.ts` hopping a clash across a close, and `automation.ts` moving a working-days-only
 * rule to the next working day. Their bounds now come from the data — the schedule's own count of
 * non-working days, and the end of the catch-up window. This file is the named failure for the
 * bounds' OTHER job: if a change ever lets either walk run unbounded, the suite names it here
 * instead of simply never finishing.
 * The child pattern is `model/orderTermination.test.ts`'s. The levelling fixture is
 * `levelling.test.ts`'s `shutdownSheet`, rebuilt inside the child.
 */

/** Generous next to a few levelling passes, decisive against an infinite loop. */
const CHILD_BUDGET_MS = 30_000;

const at = (p: string) => JSON.stringify(pathToFileURL(resolve(process.cwd(), p)).href);

function inChild(lines: string[]): { timedOut: boolean; status: number | null; out: string; err: string } {
  // ⛔ Under `node_modules/`, never `tmpdir()` and never the repo root — `fixtureIsolation.test.ts`.
  const dir = mkdtempSync(join(resolve(process.cwd(), "node_modules"), ".shutdown-termination-"));
  try {
    const driver = join(dir, "driver.ts");
    writeFileSync(driver, lines.join("\n") + "\n");
    const r = spawnSync("node", ["--import", "tsx", driver], {
      encoding: "utf8",
      timeout: CHILD_BUDGET_MS,
      maxBuffer: 1e8,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const timedOut = (r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT" || r.signal !== null;
    return { timedOut, status: r.status, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** `proposeLevelling` over a clash either side of a `days`-day shutdown; `null` never works. */
function levelInChild(days: number | null) {
  return inChild([
    `import { proposeLevelling } from ${at("src/engine/levelling.ts")};`,
    `import { createScheduleSheet, appendRow } from ${at("src/model/factory.ts")};`,
    `import { ResourceSchema } from ${at("src/model/resource.ts")};`,
    `import { AssignmentSchema } from ${at("src/model/assignment.ts")};`,
    `import { fromDayIndex, toDayIndex } from ${at("src/model/dates.ts")};`,
    `const days = ${JSON.stringify(days)};`,
    `const mason = ResourceSchema.parse({ id: "res_mason", kind: "person", name: "A. Mason" });`,
    `const shutdown = [];`,
    `for (let i = 0; i < (days ?? 0); i++) shutdown.push({ date: fromDayIndex(toDayIndex("2026-01-06") + i), working: false, note: "shutdown" });`,
    `const base = createScheduleSheet("Programme");`,
    `const nameCol = base.columns[0].id;`,
    `const durCol = base.columns.find((c) => c.system === "duration").id;`,
    `const rows = [];`,
    `const a = appendRow(rows, { [nameCol]: "Groundworks", [durCol]: "2d" }); rows.push(a);`,
    `const b = appendRow(rows, { [nameCol]: "Drainage", [durCol]: "2d" }); rows.push(b);`,
    `const all = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];`,
    `const sheet = { ...base, rows, resourcingEnabled: true, schedule: { ...base.schedule, projectStart: "2026-01-05",`,
    `  projectCalendar: { id: "cal_shutdown", name: "c", workdays: days === null ? [] : all, exceptions: shutdown } } };`,
    `const one = () => [AssignmentSchema.parse({ id: "asg_" + Math.random().toString(36).slice(2), resourceId: mason.id })];`,
    `const p = proposeLevelling(sheet, { [String(a.id)]: one(), [String(b.id)]: one() }, [mason], { withinFloatOnly: false });`,
    `process.stdout.write(JSON.stringify({ blocked: p.blocked ?? null, moves: p.moves.map((m) => m.delayDays), unresolved: p.unresolved.length }));`,
  ]);
}

test("⛔⛔ levelling across a 120-day shutdown TERMINATES, with one move and nothing unresolved", () => {
  const { timedOut, status, out, err } = levelInChild(120);
  assert.equal(timedOut, false, `proposeLevelling did not return within ${CHILD_BUDGET_MS}ms`);
  assert.equal(status, 0, `the child exited ${status}: ${err}`);
  assert.deepEqual(JSON.parse(out), { blocked: null, moves: [122], unresolved: 0 });
});

test("⛔⛔ levelling on a calendar with NO working day TERMINATES, and refuses with the reason", () => {
  const { timedOut, status, out, err } = levelInChild(null);
  assert.equal(timedOut, false, `proposeLevelling did not return within ${CHILD_BUDGET_MS}ms`);
  assert.equal(status, 0, `the child exited ${status}: ${err}`);
  const r = JSON.parse(out) as { blocked: string | null; moves: number[]; unresolved: number };
  assert.match(r.blocked ?? "", /could not be computed.*No working day/);
  assert.deepEqual([r.moves, r.unresolved], [[], 0]);
});

test("⛔⛔ a working-days-only rule on a calendar with NO working day TERMINATES, and never comes due", () => {
  const { timedOut, status, out, err } = inChild([
    `import { recurringOccurrences, workingDayOf, UTC_CLOCK } from ${at("src/engine/automation.ts")};`,
    `import { toDayIndex } from ${at("src/model/dates.ts")};`,
    `const isWorking = workingDayOf({ workdays: [], exceptions: [] });`,
    `const now = UTC_CLOCK.fromLocal(toDayIndex("2026-05-01"), 0);`,
    `const out = ["week", "month"].map((every) => recurringOccurrences({ kind: "recurring", every, weekday: 1, dayOfMonth: 1, time: "08:00", workingDaysOnly: true }, 0, now, UTC_CLOCK, isWorking).length);`,
    `process.stdout.write(JSON.stringify(out));`,
  ]);
  assert.equal(timedOut, false, `recurringOccurrences did not return within ${CHILD_BUDGET_MS}ms`);
  assert.equal(status, 0, `the child exited ${status}: ${err}`);
  assert.deepEqual(JSON.parse(out), [0, 0], "weekly and monthly: nothing to move to, so nothing due");
});
