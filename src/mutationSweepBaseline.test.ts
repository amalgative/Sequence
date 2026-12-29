/**
 * The mutation sweep's BASELINE — the check that makes every other verdict mean
 * something.
 *
 * ## ⛔⛔ A RED BASELINE REPORTS A PERFECT SCORE
 *
 * Every verdict in a sweep is "did the suite go red". If the suite is ALREADY
 * red, every mutant is killed, the run ends `0 survivors`, and the file is
 * recorded **swept clean**. The instrument reads its own failure as the
 * product's health, and the output is indistinguishable from a real clean sweep
 * — better-looking, in fact, because real yields run 13–45%.
 *
 * ⚠⚠ **MEASURED, TWICE IN ONE DAY, 2026-09-17.** `gateLiveness.test.ts` spawns
 * `tsc -p tsconfig.test.json` to prove each gate speaks; `runRunner` did not put
 * `node_modules/.bin` on `PATH`; from a bare shell that is `spawn tsc ENOENT`.
 * On a PRISTINE tree with the sweep's exact arguments the verdict was `KILLED`.
 * `tools/version-sync.mjs` came back **28 of 28 killed** and
 * `tools/mutation-sweep.mjs` **101 of 101** — both recorded clean, both
 * meaningless.
 *
 * ⚠ `runVerdict`'s INDETERMINATE class exists for a runner that dies naming no
 * test, and could not save this: a real test really did fail, so the failure was
 * shaped exactly like a kill.
 *
 * ⚠⚠ The tool already carried this rule **in capitals** for the gates
 * (`gateRefusal`: *"`node_modules/.bin` MUST BE ON `PATH`"*). The runner one
 * function below did not. A rule written once and applied in one of two places
 * is the shape this repository has paid for repeatedly.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync(new URL("../tools/mutation-sweep.mjs", import.meta.url), "utf8");
/** Comments stripped — the notes above and in the tool both DESCRIBE these strings. */
const CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("⛔⛔ THE RUNNER PUTS `node_modules/.bin` ON `PATH` — the gates already did", () => {
  /*
   * ⚠ Both call sites are asserted together. Fixing one and not the other is
   * precisely how this happened: `gateRefusal` had it, `runRunner` did not, and
   * the difference was invisible because both "worked" — one measured, one lied.
   */
  const withPath = [...CODE.matchAll(/PATH: `\$\{ROOT\}\/node_modules\/\.bin:\$\{process\.env\.PATH \?\? ""\}`/g)];
  assert.ok(
    withPath.length >= 2,
    `expected the gate runner AND the test runner to set PATH, found ${withPath.length}`,
  );

  // ⛔ THE DISCRIMINATOR: the runner's own env construction, not just any two matches.
  const runner = CODE.slice(CODE.indexOf("export function runRunner"), CODE.indexOf("let RUN_ARGS"));
  assert.match(
    runner,
    /const env = \{ \.\.\.process\.env, PATH: `\$\{ROOT\}\/node_modules\/\.bin:/,
    "runRunner must build its env WITH the local .bin — `gateLiveness` spawns `tsc` inside it",
  );
});

test("⛔⛔ A SWEEP AND A `--verify` BOTH REFUSE A RED BASELINE, before the first mutant", () => {
  /*
   * ⚠⚠ Both entry points, for `gateRefusal`'s own recorded reason: its first
   * version lived inline in `sweep()` only, so `--verify` would have re-admitted
   * the very false survivors the check existed to remove, one pass later.
   */
  assert.match(CODE, /async function requireGreenBaseline\(/, "the check exists");

  const sweepAt = CODE.search(/async function sweep\(/);
  const sweepBody = sweepAt === -1 ? "" : CODE.slice(sweepAt);
  const verifyBody = CODE.slice(CODE.indexOf("async function verify(jsonPath, stamp) {"));
  for (const [name, body] of [["sweep", sweepBody], ["verify", verifyBody]] as const) {
    const head = body.slice(0, 320);
    assert.match(head, /await requireGreenBaseline\(run\)/, `${name}() must check the baseline FIRST`);
  }

  /*
   * ⚠ It REFUSES — `process.exit(2)` — rather than warning. A warning at the top
   * of a 101-line report is read by nobody, and every line below it is worthless
   * either way. ⚠ Exit 2, not 1: a red baseline is not "found survivors", it is
   * "this instrument cannot measure anything right now".
   */
  const guard = CODE.slice(CODE.indexOf("async function requireGreenBaseline"), CODE.indexOf("let RUN_ARGS"));
  assert.match(guard, /process\.exit\(2\)/, "a red baseline stops the run");
  assert.match(guard, /REFUSING TO SWEEP/, "and says so in the words somebody can search for");
  assert.match(guard, /SWEPT CLEAN/, "naming the false conclusion it prevents");

  // ⚠ Only `SURVIVED` — an unmutated tree that passes — is accepted. Accepting
  // INDETERMINATE here would let a flaky baseline through, which is the same hole.
  assert.match(guard, /r\.verdict === "SURVIVED"/, "green means the untouched suite PASSED, nothing looser");
});
