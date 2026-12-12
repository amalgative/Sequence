import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * ⛔⛔ **`lineAt` MUST TERMINATE, AND NO ORDINARY TEST CAN ASSERT THAT.**
 *
 * `rowGeometry.ts:122` (`while (lo < hi)` → `<=`) and `:125` (`hi = mid - 1` → `- 0`) break the
 * binary search's PROGRESS guarantee: `mid` stops moving and the loop spins forever. Both were
 * filed `open` on 2026-09-08 and declared unclosable, because a non-terminating defect **HANGS**
 * the gate rather than failing it.
 *
 * ## ⚠⚠ WHY THIS TEST SPAWNS A CHILD, WHICH IS NOT THE OBVIOUS SHAPE
 *
 * The obvious shape — call `lineAt` and race it against a timer — **cannot work, and the reason
 * is the defect itself**. A spinning `while` loop never yields, so the event loop never turns and
 * no `setTimeout` ever fires. The test would hang alongside the code it is testing. **Termination
 * is only observable from OUTSIDE the thread**, so the call runs in a child and this test asserts
 * on how the child EXITED.
 *
 * ## ⚠⚠ AND `--test-timeout` ALONE DOES NOT CLOSE THESE ROWS — MEASURED 2026-09-09
 *
 * `npm test` gained `--test-timeout=60000` on 2026-09-09, so the gate now FAILS in ~83s instead
 * of hanging. **That is not the same as a kill.** A timed-out test is reported `# cancelled 1`
 * with `# fail 0` and NO TEST NAME — only the runner's own file-level `not ok` — so
 * `mutation-control.mjs` reads it as ⚠ INDETERMINATE, correctly, by this record's rule that
 * **a kill must NAME a test**. The timeout stops the bleeding; this file is what actually names
 * the defect.
 *
 * ⚠ The child's budget is deliberately enormous next to the work. Pristine `lineAt` is a binary
 * search over four elements and returns in microseconds; anything approaching the budget is a
 * hang, not a slow machine. A tight budget here would trade a real guard for a flaky one.
 */

/** Generous next to a microsecond binary search, decisive against an infinite loop. */
const CHILD_BUDGET_MS = 20_000;

/**
 * Run `lineAt` in a child and report how it ended.
 *
 * ⚠ Arguments are passed as an ARRAY, never interpolated into a shell string: this repository's
 * own checkout directory has a SPACE in its name, and `mutation-control.mjs` records a session
 * lost to exactly that — an absolute path split into two fragments by the shell.
 */
function lineAtInChild(heights: number[], y: number): { timedOut: boolean; status: number | null; out: string } {
  const src = pathToFileURL(resolve(process.cwd(), "src/model/rowGeometry.ts")).href;
  // ⛔ Under `node_modules/`, never `tmpdir()` and never the repo root — `fixtureIsolation.test.ts`
  // enforces it, and its reason is measured: `node --test` runs files in PARALLEL, and this repo's
  // walkers `readFileSync` every path they list, so a walker can list a fixture and read it after
  // the `finally` removed it. That is an ENOENT on a clean tree in an unrelated test. Every walker
  // here skips `node_modules/`.
  const dir = mkdtempSync(join(resolve(process.cwd(), "node_modules"), ".rowgeom-termination-"));
  try {
    const driver = join(dir, "driver.ts");
    writeFileSync(
      driver,
      `import { lineAt, rowMetrics } from ${JSON.stringify(src)};\n` +
        `const m = rowMetrics(${JSON.stringify(heights)});\n` +
        `process.stdout.write(String(lineAt(m, ${JSON.stringify(y)})));\n`,
    );
    const r = spawnSync("node", ["--import", "tsx", driver], {
      encoding: "utf8",
      timeout: CHILD_BUDGET_MS,
      maxBuffer: 1e8,
      stdio: ["ignore", "pipe", "pipe"],
    });
    // ⚠ `spawnSync`'s `timeout` SIGTERMs the child, so the CAUSE is in `error.code` and not in
    // the exit status — a killed child carries `status === null`, which is not "did not fail".
    const timedOut = (r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT" || r.signal !== null;
    return { timedOut, status: r.status, out: (r.stdout ?? "").trim() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("⛔⛔ lineAt TERMINATES — the binary search's pivot must always move", () => {
  // ⚠ `y` sits strictly inside the list, so neither of `lineAt`'s two early returns can answer
  // and the loop is genuinely entered. A `y <= 0` or `y >= total` fixture would pass under both
  // mutants without ever reaching the line either row is about.
  const heights = [10, 30, 5, 20];
  const { timedOut, status, out } = lineAtInChild(heights, 25);

  assert.equal(
    timedOut,
    false,
    `lineAt did not return within ${CHILD_BUDGET_MS}ms — the loop's progress guarantee is broken, ` +
      "so a click on the Gantt would hang the app rather than land on the wrong row",
  );
  assert.equal(status, 0, `the child running lineAt exited ${status}`);
  // ⚠ Terminating is necessary and not sufficient: a loop that exits with the wrong answer puts
  // a click on the wrong task, which is what this module exists to prevent. Offsets are
  // [0,10,40,45,65]; y=25 falls in row 1.
  assert.equal(out, "1", `lineAt returned ${out} for y=25 over ${JSON.stringify(heights)}`);
});

test("⚠ the termination guard is asserted on the SHAPES the binary search actually walks", () => {
  // ⚠⚠ ONE `y` PROVES ONE PATH. `:125`'s mutant only spins when the search takes the `else`
  // branch — `hi = mid - 1` is the arm that shrinks the window from above — so a fixture that
  // only ever moves `lo` upward would terminate under it and prove nothing. These `y` values
  // are spread across the list so both arms are taken.
  const heights = [10, 30, 5, 20];
  const expected: [number, number][] = [
    [5, 0],
    [25, 1],
    [42, 2],
    [50, 3],
  ];
  for (const [y, want] of expected) {
    const { timedOut, out } = lineAtInChild(heights, y);
    assert.equal(timedOut, false, `lineAt hung at y=${y}`);
    assert.equal(out, String(want), `lineAt(y=${y}) returned ${out}, expected ${want}`);
  }
});
