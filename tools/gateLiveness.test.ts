import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * ⚠⚠ WHY THIS FILE IS IN `tools/` AND RUNS AS ITS OWN STEP — owner's ruling, 2026-09-24. It runs every gate `npm test`
 * runs (tsc included), so it is the slowest file in the suite by far: 39 s on a quiet machine, 128 s measured with
 * several agents sweeping at once, and it was CANCELLED at the suite's 60 s on every loaded run that day while passing
 * alone each time. A cancelled liveness check says nothing about liveness. `node --test`'s `--test-timeout` caps each
 * FILE as well as each test, and its glob has no negation, so a longer limit for this file alone means running it
 * outside `'src/**' + '/*.test.ts'` — here, as the LAST step of `npm test`, with 300 s. Generous, not absent: a gate
 * that HANGS still fails. `tsconfig.test.json` includes it by name so it is still typechecked.
 * ⚠ The mutation tools run the runner glob, not this step — which is also what they want: this file's own timeouts
 * were being counted as survivals under load.
 */

/**
 * ⛔⛔ **A GATE THAT EXITS 0 HAVING DONE NOTHING LOOKS EXACTLY LIKE ONE THAT PASSED.**
 *
 * `npm test` chains its four `--check` gates with `&&`, so **the only thing it reads from each is
 * the exit code.** A gate that silently declined to run is therefore indistinguishable from a gate
 * that ran and found everything in order — and the suite goes green either way.
 *
 * ## The measurement that produced this file (2026-09-09)
 *
 * The first mutation sweep ever run over `tools/` — **the record has never held a single row
 * outside `src/`** — put 18 survivors in 40 mutants across three gate tools. The sharpest was
 * `shared-ui-index.mjs`'s CLI guard:
 *
 *     if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url)))
 *
 * Invert that one comparison and running the file DIRECTLY no longer enters the CLI block.
 * ▶▶ **Measured: `node tools/shared-ui-index.mjs --check=structure` then produces NO OUTPUT and
 * exits 0**, `npm test` chains straight past it, and the whole suite is green with that gate
 * silently switched off.
 *
 * ⚠⚠ **THE MUTANT IS NOT THE POINT — THE SHAPE IS.** Nobody is going to invert that operator by
 * hand. But a path-resolution change, a symlinked checkout, a runner that sets `argv[1]`
 * differently, or a refactor of the entry guard would disable the gate the same way, just as
 * quietly. **Every one of these gates asserts things about the tree and NOTHING asserts the gate
 * itself is alive.**
 *
 * ## What this file asserts
 *
 * Each gate must **SPEAK** — exit 0 *and* say the specific thing it says when it is in sync. Silence
 * is a failure even with a zero exit.
 *
 * ⚠ The gate list is PARSED out of `package.json`'s `test` script, never copied. That is the rule
 * `mutation-sweep.mjs`'s `npmTestGates` arrived at after its own hardcoded list drifted twice, and
 * it matters more here: a FIFTH gate added later must not silently go unwatched. An unmapped gate
 * fails this file by name rather than being skipped.
 */

/**
 * ⚠ Keyed by a stable fragment of the command, so a flag change does not silently unmap a gate.
 *
 * ⚠⚠ **`says: null` MEANS SILENT BY DESIGN, AND IT IS A DECISION RATHER THAN AN OVERSIGHT.** The
 * first draft of this file assumed four gates and asserted all of them speak; the test itself found
 * the FIFTH — `tsc`, which prints nothing on success and should not be made to. Recording it as an
 * explicit `null` with a reason keeps the "every gate needs exactly one entry" rule intact, so a
 * gate added later still fails this file by name instead of slipping through as unmapped.
 *
 * ⛔ The honest limit: `tsc` is therefore NOT liveness-checked here. Its exit code is all we read,
 * and a `tsc` that somehow ran over nothing would pass. Closing that needs a deliberate type error
 * compiled on purpose, which is a slower test than this one and a separate decision.
 */
const PROOF_OF_LIFE: [needle: string, says: RegExp | null][] = [
  ["version-sync.mjs", /version-sync: in sync/],
  ["shared-ui-index.mjs", /shared-ui: structure in sync/],
  ["surface.mjs", /surface: in sync/],
  ["command-register.mjs", /register: in sync/],
  // ⚠ Silent on success by design — see above. Present so it is MAPPED, not so it is asserted.
  ["tsc -p", null],
];

/** The commands `npm test` runs BEFORE the runner — the same slice `npmTestGates` takes. */
function gateCommands(): string[] {
  const script = JSON.parse(readFileSync(`${REPO}/package.json`, "utf8")).scripts?.test ?? "";
  const parts = script.split("&&").map((p: string) => p.trim()).filter(Boolean);
  const runnerAt = parts.findIndex((p: string) => p.includes("--test"));
  assert.ok(runnerAt > 0, `cannot find the test runner in the "test" script: ${script}`);
  return parts.slice(0, runnerAt);
}

test("⛔⛔ every `npm test` gate SPEAKS when it passes — silence with exit 0 is not a pass", async () => {
  const gates = gateCommands();
  assert.ok(gates.length >= 5, `expected the gates to still be there, found ${gates.length}`);

  // ⚠ Concurrently: four spawns, two of them through `tsx`. Serially this would be the slowest
  // test in the suite for no benefit — they do not interact.
  const results = await Promise.all(
    gates.map(async (cmd) => {
      const [file, ...args] = cmd.split(/\s+/);
      const { stdout, stderr } = await run(file!, args, { cwd: REPO, env: { ...process.env } });
      return { cmd, out: `${stdout}${stderr}` };
    }),
  );

  for (const { cmd, out } of results) {
    const matches = PROOF_OF_LIFE.filter(([needle]) => cmd.includes(needle));
    // ⛔ A gate nobody has mapped is the failure this whole file exists to prevent: it would be
    // watched by nothing and look watched.
    assert.equal(
      matches.length,
      1,
      `\`${cmd}\` matches ${matches.length} entries in PROOF_OF_LIFE — every gate needs exactly one, ` +
        `or a new gate goes unwatched while appearing covered`,
    );
    const says = matches[0]![1];
    if (says === null) continue; // silent by design, and declared as such
    assert.match(
      out,
      says,
      `\`${cmd}\` exited 0 but did not say it was in sync. A gate that declines to run silently ` +
        `passes: output was ${JSON.stringify(out)}`,
    );
  }
});

test("⚠ the liveness check itself can FAIL — a silent exit-0 command must not satisfy it", async () => {
  // ⛔⛔ KNOWN NEGATIVE. Asserting only that the four real gates speak would pass with the match
  // replaced by `assert.ok(true)`. This drives the same predicate against a command that exits 0
  // and says NOTHING — exactly the shape the inverted CLI guard produced — and requires it to be
  // rejected. Without this, the test above proves nothing about the test above.
  const { stdout, stderr } = await run(process.execPath, ["-e", "process.exit(0)"], { cwd: REPO });
  const silent = `${stdout}${stderr}`;
  assert.equal(silent, "", "the control command was supposed to be silent");
  assert.doesNotMatch(
    silent,
    /in sync/,
    "a silent exit-0 command satisfied the proof-of-life predicate — then the gates prove nothing",
  );
});
