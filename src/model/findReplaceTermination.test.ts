import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * `matchesIn` TERMINATES on a pattern that matches the empty string — run in a child, because a
 * synchronous loop that never ends cannot be stopped by `--test-timeout` from inside the same
 * process.
 *
 * ⚠ Found by the mutation sweep of 2026-10-06: `if (m[0].length === 0)` as `!==` stops stepping
 * past an empty match, and a global `RegExp` that matches nothing leaves `lastIndex` where it was —
 * so `exec` returns the same empty match forever. `findReplace.test.ts` already feeds it `a*`, and
 * under that mutant the file simply never finished: an indeterminate run, not a named failure.
 * This file is the named failure. The child pattern is `orderTermination.test.ts`'s.
 */

/** Generous next to a handful of short strings, decisive against an infinite loop. */
const CHILD_BUDGET_MS = 20_000;

type Case = { text: string; find: string; wholeWord?: boolean };

function matchesInChild(cases: Case[]): { timedOut: boolean; status: number | null; out: string; err: string } {
  const src = pathToFileURL(resolve(process.cwd(), "src/model/findReplace.ts")).href;
  // ⛔ Under `node_modules/`, never `tmpdir()` and never the repo root — `fixtureIsolation.test.ts`.
  const dir = mkdtempSync(join(resolve(process.cwd(), "node_modules"), ".find-termination-"));
  try {
    const driver = join(dir, "driver.ts");
    writeFileSync(
      driver,
      `import { compileFind, matchesIn } from ${JSON.stringify(src)};\n` +
        `const cases = ${JSON.stringify(cases)};\n` +
        `process.stdout.write(JSON.stringify(cases.map((c) => {\n` +
        `  const f = compileFind({ find: c.find, regex: true, wholeWord: c.wholeWord });\n` +
        `  if (!f.ok) throw new Error(f.error);\n` +
        `  return matchesIn(c.text, f).map((m) => [m.index, m[0]]);\n` +
        `})));\n`,
    );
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

test("⛔⛔ matchesIn TERMINATES on patterns that match nothing, and skips the empty matches", () => {
  const cases: Case[] = [
    { text: "xyz", find: "a*" },
    { text: "xaz", find: "a*" },
    { text: "abc", find: "^" },
    { text: "", find: "(?:)" },
    { text: "aa b aa", find: "a*", wholeWord: true },
  ];
  const { timedOut, status, out, err } = matchesInChild(cases);
  assert.equal(timedOut, false, `matchesIn did not return within ${CHILD_BUDGET_MS}ms — an empty match is not being stepped past`);
  assert.equal(status, 0, `the child exited ${status}: ${err}`);
  assert.deepEqual(JSON.parse(out), [
    [],
    [[1, "a"]],
    [],
    [],
    [[0, "aa"], [5, "aa"]],
  ]);
});
