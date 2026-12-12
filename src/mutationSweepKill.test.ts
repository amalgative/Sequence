import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { delimiter, dirname, join, resolve } from "node:path";

/**
 * ⚠⚠ **HOW `tools/mutation-sweep.mjs` DECIDES A KILL.**
 *
 * ## The defect this file exists to hold shut (2026-09-07)
 *
 * `run()` was `try { execFileSync(...); return true } catch { return false }` with
 * `stdio: "pipe"` and **nothing reading the pipe**. The runner's output — the only
 * thing that says WHICH test broke — was captured into a buffer and thrown away
 * unread, so **any** non-zero exit was a kill: an OOM, a `maxBuffer` overflow, the
 * 300s timeout, a runner that fell over before loading anything.
 * ⛔ **A kill is the OPTIMISTIC direction.** It turns a gap in the fixtures into
 * recorded coverage, and the row is then filed `closed` and nobody looks again. The
 * sweep measured its own rate for this: **one false kill in 517 rows**.
 *
 * ## ⛔⛔ SCOPE — three causes, three answers, and they are NOT one figure
 *
 * - **TYPECHECK: already closed.** `tsc` is not in the kill path; a mutant that fails
 *   it reads as a SURVIVOR, is gate-rechecked, and is filed `refused`. The record's
 *   `refused` rows are that mechanism working. **Nothing here changes it.**
 * - **SYNTAX: structurally impossible in the sweep.** Its `OPS` are eleven token-swap
 *   regexes, every one validity-preserving; there is no arbitrary-string-splice
 *   channel. (`mutation-control.mjs` HAS one, which is why its hole was a different
 *   shape and has its own file of tests.)
 * - **OOM / TIMEOUT / a runner that dies: the class these tests cover.**
 *
 * ## Why these assertions name a VERDICT and a REASON
 *
 * *"a bad run does not read as a kill"* passes with the entire classifier replaced by
 * `survived: true`, which would report EVERY mutant as surviving and look like a
 * catastrophic-but-tidy result. So each case names **which verdict for which cause**,
 * and the two INDETERMINATE causes are asserted to be DISTINGUISHABLE from one another
 * — a timeout is not an OOM, and a reader six months later has only this string.
 *
 * ⚠ `runVerdict` and `runRunner` are IMPORTED, never re-implemented. That is the
 * `tools/merge-key-control.mjs` lesson: a reference copy of the logic is a comment.
 */
// ⚠ `tools/*.mjs` ships no type declarations, and adding a `.d.mts` beside it would be
// a second file to keep in step with the first. The import is deliberately untyped.
// @ts-expect-error — untyped tool module, imported so the REAL decision is tested
import { runVerdict, runRunner } from "../tools/mutation-sweep.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");

type Verdict = {
  verdict: string;
  reason: string;
  survived: boolean;
  notOk: string[];
  runnerWrapperNotOk: string[];
  status: number | null;
  signal: string | null;
  out?: string;
};

const verdictOf = (a: {
  status: number | null;
  signal?: string | null;
  error?: { code?: string } | null;
  out: string;
}): Verdict => runVerdict(a) as Verdict;

/** A TAP fragment naming a real TEST. Nothing on disk is called this. */
const NAMED_KILL = "not ok 4 - the grade boundary is inclusive";

/* ── 1 — a complete, green run ──────────────────────────────────────────────── */
test("exit 0 is the only thing that means SURVIVED", () => {
  const v = verdictOf({ status: 0, out: "TAP version 13\n# pass 3568\n# fail 0\n" });
  assert.equal(v.verdict, "SURVIVED");
  assert.equal(v.reason, "green");
  assert.equal(v.survived, true);
});

/* ── 2 — the only thing that means KILLED ───────────────────────────────────── */
test("a non-zero exit that NAMES A TEST is a KILL, and the name is carried out", () => {
  const v = verdictOf({ status: 1, out: `TAP version 13\n${NAMED_KILL}\n# fail 1\n` });
  assert.equal(v.verdict, "KILLED");
  assert.equal(v.reason, "test");
  assert.equal(v.survived, false, "a named failing test IS the mutant being caught");
  assert.deepEqual(v.notOk, ["the grade boundary is inclusive"], "the killed test's name is what makes it a kill");
});

/* ── 3 — THE DEFECT ITSELF ──────────────────────────────────────────────────── */
test("a non-zero exit NAMING NO TEST is INDETERMINATE and NOT a kill — an OOM proves nothing about the mutant", () => {
  const v = verdictOf({
    status: 134,
    signal: null,
    out: "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n",
  });
  assert.notEqual(v.verdict, "KILLED", "⛔ this is the whole 2026-09-07 defect: an OOM filed as recorded coverage");
  assert.equal(v.verdict, "INDETERMINATE");
  assert.equal(v.reason, "no-named-test");
  assert.equal(v.survived, true, "and INDETERMINATE takes the conservative side — a survivor is re-checked, a kill is not");
  assert.deepEqual(v.notOk, []);
});

/* ── 4 — the runner's own file-level wrapper is not a test ──────────────────── */
test("a `not ok` naming a FILE ON DISK is the runner's own wrapper, not a kill", () => {
  // ⚠ An ABSOLUTE path to a file that really exists — a build break makes node
  // synthesise exactly this. Absolute so the case does not depend on the cwd, and
  // note it carries a SPACE in this checkout, which a path-shaped rule must survive.
  const real = join(REPO, "package.json");
  const v = verdictOf({ status: 1, out: `TAP version 13\nnot ok 1 - ${real}\n# fail 1\n` });
  assert.equal(v.verdict, "INDETERMINATE", "the file failed to LOAD; no assertion ever ran");
  assert.equal(v.reason, "no-named-test");
  assert.deepEqual(v.notOk, []);
  assert.deepEqual(v.runnerWrapperNotOk, [real], "the wrapper must be SEEN and set aside, not merely unmatched");
});

/* ── 5 — a timeout is its own cause, and must stay distinguishable ──────────── */
test("a TIMEOUT is INDETERMINATE with its OWN reason — never a kill, even when the cut-off output names a test", () => {
  // ⚠⚠ **THE MEASURED SHAPE, not the obvious one.** `spawnSync`'s `timeout` SIGTERMs
  // the runner, and node 22's test runner HANDLES that signal: it exits **1** with
  // **`signal: null`** — byte for byte what an ordinary failing suite reports. So the
  // exit code cannot tell a timeout from anything else, and `error.code` is the only
  // thing that can. Measured 2026-09-07 against the real runner.
  const v = verdictOf({
    status: 1,
    signal: null,
    error: { code: "ETIMEDOUT" },
    // ⚠⚠ The named `not ok` is here ON PURPOSE. A rule that looked only for a name
    // would call this a kill; a run that was cut off did not finish deciding anything,
    // and "the mutant hung the suite" is a finding for a human, not a proven catch.
    out: `TAP version 13\n${NAMED_KILL}\n`,
  });
  assert.equal(v.verdict, "INDETERMINATE");
  assert.equal(v.reason, "timeout", "the CAUSE is recorded, or a timeout and an OOM are one indistinguishable blob");
  assert.notEqual(v.reason, "no-named-test", "and it is not merged with the other indeterminate cause");
  assert.notEqual(v.verdict, "KILLED", "a named `not ok` inside a run that was CUT OFF is not a proven catch");
  assert.equal(v.survived, true);
  assert.equal(v.status, 1, "the exit status is carried out — and note it is the SAME 1 an ordinary failure gives");
});

/* ── 6 — a child that never started ─────────────────────────────────────────── */
test("a child that never spawned is INDETERMINATE with its own reason too", () => {
  const v = verdictOf({ status: null, signal: null, error: { code: "ENOENT" }, out: "" });
  assert.equal(v.verdict, "INDETERMINATE");
  assert.equal(v.reason, "spawn-error");
  assert.equal(v.survived, true);
});

/* ── 7 — END TO END, against the real runner ────────────────────────────────
 * ⛔⛔ **THE PURE CASES ABOVE ALL PASS IF `runRunner` NEVER READS THE OUTPUT.** That
 * was the defect — a pipe nobody read — so it has to be spawned for real at least
 * once. Three files, three outcomes, one of which is the build break that used to
 * read as a kill.
 * ⚠ Cheap: three tiny files, not the suite.
 *
 * ⛔⛔ **THE FIXTURE GOES UNDER `node_modules/`, NEVER THE REPO ROOT.** `node --test`
 * runs test files in PARALLEL, and two walkers rooted at the repo root
 * (`theme/popupStacking.test.ts`'s `walkRepo`, and `tools/shared-ui-index.mjs`'s
 * `walk(REPO)` which `sharedUiIndex.test.ts` spawns) `readFileSync` everything they
 * list. A scratch directory at the root can therefore be LISTED by one of them and
 * DELETED by the `finally` below before it is read — `ENOENT` in a test with nothing
 * to do with mutation sweeping, on a clean tree, at random. Every walker skips
 * `node_modules`, so the fixture is invisible there. See `mutationControl.test.ts`
 * for the full note, and `fixtureIsolation.test.ts` for the gate that holds it shut.
 */
test("the real runner: a passing file SURVIVES, a failing test KILLS and is named, a file that will not LOAD is INDETERMINATE", () => {
  const dir = mkdtempSync(join(REPO, "node_modules", ".mutation-sweep-fixture-"));
  try {
    writeFileSync(
      join(dir, "green.test.ts"),
      'import test from "node:test";\nimport assert from "node:assert/strict";\ntest("a probe that passes", () => { assert.equal(1, 1); });\n',
    );
    writeFileSync(
      join(dir, "red.test.ts"),
      'import test from "node:test";\nimport assert from "node:assert/strict";\ntest("a probe that fails", () => { assert.equal(1, 2); });\n',
    );
    // ⚠ Unbalanced on purpose: esbuild refuses it, so NOTHING in it ever runs and node
    // synthesises a file-level `not ok` naming the FILE. Under the old code the sweep
    // read that as the mutant being caught.
    writeFileSync(join(dir, "broken.test.ts"), 'import test from "node:test";\ntest("never runs", () => { if (1 > 0 return; });\n');
    // ⚠ Hangs on a TIMER, not on a promise nobody resolves: node notices the latter and
    // cancels the test itself, which exits non-zero NAMING THE TEST and is a kill. A
    // live timer keeps the event loop alive, which is what makes `timeout` fire at all.
    // ⚠ `timeoutMs` is passed short so the case costs two seconds, not five minutes.
    writeFileSync(
      join(dir, "slow.test.ts"),
      'import test from "node:test";\ntest("a probe that hangs", async () => { await new Promise((r) => setTimeout(r, 60000)); });\n',
    );
    const rel = (f: string) => join(dir, f);

    const green = runRunner([rel("green.test.ts")]) as Verdict;
    assert.equal(green.verdict, "SURVIVED", `a passing run is a survivor:\n${green.out}`);

    const red = runRunner([rel("red.test.ts")]) as Verdict;
    assert.equal(red.verdict, "KILLED", `a failing TEST is the only kill:\n${red.out}`);
    assert.deepEqual(red.notOk, ["a probe that fails"], "and the killed test is named — which requires the output to be READ");

    const broken = runRunner([rel("broken.test.ts")]) as Verdict;
    assert.notEqual(broken.verdict, "KILLED", "⛔ a file that never parsed cannot have caught anything");
    assert.equal(broken.verdict, "INDETERMINATE", `expected INDETERMINATE, got ${broken.verdict}:\n${broken.out}`);
    assert.equal(broken.reason, "no-named-test");
    assert.deepEqual(broken.notOk, []);
    assert.deepEqual(broken.runnerWrapperNotOk, [rel("broken.test.ts")], "the file-level wrapper was seen and set aside");
    assert.match(broken.out ?? "", /Transform failed|SyntaxError|Expected/, "and the REASON is captured, or an INDETERMINATE explains nothing");

    const slow = runRunner([rel("slow.test.ts")], { timeoutMs: 2000 }) as Verdict;
    assert.equal(slow.verdict, "INDETERMINATE", `a hung runner is not a kill:\n${slow.out}`);
    assert.equal(slow.reason, "timeout", "and it is distinguishable from every other indeterminate cause");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/* ── 8 — THE REPORTER IS NAMED, not inherited from whichever node is on PATH ──
 * ⛔⛔ `runVerdict` reads TAP's `not ok`. Node 22 prints TAP to a pipe; a newer node prints its
 * `spec` reporter there too, with no `not ok` line at all — so on 2026-10-10 a clean snapshot on
 * a Mac with a current node read every kill above as INDETERMINATE (reproduced on Linux with node
 * 24 and 26). `runRunner` now passes `--test-reporter=tap`. This holds that on ANY node by putting
 * a `node` on PATH that defaults to `spec` the way the newer ones do, with a control proving the
 * stand-in really does. ⚠ POSIX only: the stand-in is a shell script.
 */
test(
  "⛔⛔ the runner NAMES the TAP reporter — under a node whose default is `spec`, a failing test is still a KILL, by name",
  { skip: process.platform === "win32" ? "the stand-in node is a POSIX shell script" : false },
  () => {
    const dir = mkdtempSync(join(REPO, "node_modules", ".spec-default-node-"));
    const was = process.env.PATH;
    try {
      const real = `'${process.execPath.replace(/'/g, `'\\''`)}'`;
      writeFileSync(
        join(dir, "node"),
        [
          "#!/bin/sh",
          "# A node whose `--test` defaults to the spec reporter on a pipe, as node 23+ does.",
          `for a in "$@"; do case "$a" in --test-reporter*) exec ${real} "$@";; esac; done`,
          `for a in "$@"; do case "$a" in --test) exec ${real} --test-reporter=spec "$@";; esac; done`,
          `exec ${real} "$@"`,
          "",
        ].join("\n"),
        { mode: 0o755 },
      );
      writeFileSync(
        join(dir, "red.test.ts"),
        'import test from "node:test";\nimport assert from "node:assert/strict";\ntest("a probe that fails", () => { assert.equal(1, 2); });\n',
      );
      process.env.PATH = `${dir}${delimiter}${was ?? ""}`;

      // CONTROL: without a reporter named, the stand-in prints spec — no `not ok` anywhere.
      const env: NodeJS.ProcessEnv = { ...process.env };
      delete env.NODE_TEST_CONTEXT;
      const bare = spawnSync("node", ["--import", "tsx", "--test", join(dir, "red.test.ts")], { encoding: "utf8", env });
      assert.doesNotMatch(bare.stdout, /^not ok /m, `the stand-in printed TAP — it is not emulating the newer default:\n${bare.stdout}`);
      assert.match(bare.stdout, /✖ a probe that fails/, `the stand-in did not print spec:\n${bare.stdout}${bare.stderr}`);

      const red = runRunner([join(dir, "red.test.ts")]) as Verdict;
      assert.equal(red.verdict, "KILLED", `a failing test is a kill whatever node's default reporter is:\n${red.out}`);
      assert.deepEqual(red.notOk, ["a probe that fails"]);
    } finally {
      process.env.PATH = was;
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
