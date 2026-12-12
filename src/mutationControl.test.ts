import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, delimiter, dirname, join, relative, resolve } from "node:path";

/**
 * ⚠⚠ **THE INSTRUMENT THE REST OF THE RECORD IS MEASURED WITH.**
 * `tools/mutation-control.mjs` is the only thing in this repository that closes a
 * `MUTATION_SURVIVORS.md` row — *"a test that kills it AND PROVE THE CONTROL
 * FAILS"*. **A hollow test HERE is worse than a hollow test anywhere else**,
 * because it launders every coverage claim downstream of it.
 *
 * ## The defect this file exists to hold shut (2026-09-07)
 *
 * The verdict used to be the CHILD'S EXIT CODE and nothing else. `red` — the
 * `not ok` names — was computed and then used only to decide what got PRINTED
 * UNDERNEATH. So the tool printed `✅ RED` and exited 0 whenever the child died for
 * a reason with nothing to do with the mutant. The mutation is
 * `line.replace(from, to)`, an arbitrary string splice, so **a `to` that does not
 * parse takes the file down AT IMPORT**: the mutant never met a single assertion
 * and was filed as a proven kill. Same for an OOM, a `maxBuffer` overflow (1e8),
 * or a tsx failure.
 *
 * ⛔⛔ **AND A BUILD BREAK IS NOT A SURVIVOR EITHER.** Collapsing it into GREEN is
 * the same lie pointing the other way. There are THREE outcomes, and this file
 * asserts WHICH ONE for WHICH CASE — never merely that the exit code was non-zero.
 * *"the tool exits non-zero on a bad case"* passes with the entire verdict block
 * deleted; it is exactly the shape of test this repo shipped five of in one session.
 *
 * ⚠⚠ **THE MEASURED SURPRISE, and why case 2 asserts what it asserts.** The brief
 * for the fix said a build break prints `✅ RED` *"with nothing named beneath it"*.
 * **That is not what node 22 does.** When the file fails to LOAD, the runner
 * synthesises a file-level subtest and prints `not ok 1 - <the test file path>`
 * with `error: 'test failed'`. So the fix as first specified — RED requires
 * `red.length > 0` — would still have called the unparseable mutant RED. The
 * shipped rule therefore DISCARDS the runner's own file-level wrapper first, and
 * `runnerWrapperNotOk` below pins that it was seen and discarded rather than never
 * emitted. **Take the wrapper filter out and case 2 goes green-as-RED again.**
 *
 * ## Why the fixture is a real file in a real temp directory
 *
 * The tool splices a source file on disk, shells out to `node --import tsx --test`
 * with `cwd` at the repo root, and restores in a `finally`. Every one of those is
 * part of what is being tested, so this runs the actual binary end to end rather
 * than re-implementing its decision block — the `tools/merge-key-control.mjs`
 * lesson, which exists precisely so sweep code is tested and not a copy of it.
 *
 * ⚠ NOT under `src/`: its probe file would be swept up by `npm test`'s own
 * `src/**\/*.test.ts` glob and typechecked by `tsconfig.test.json`, and a fixture
 * that deliberately contains a syntax error would take the gate down with it.
 *
 * ⛔⛔ **AND NOT AT THE REPO ROOT EITHER — that spelling reddened a CLEAN TREE at
 * random, and `SCRATCH_BASE` below is the whole fix.** `node --test` runs test
 * files **in parallel**, and this repository has TWO walkers rooted at the repo
 * root that `readFileSync` everything they list: `theme/popupStacking.test.ts`'s
 * `walkRepo`, and `tools/shared-ui-index.mjs`'s `walk(REPO)` — which
 * `sharedUiIndex.test.ts` spawns from inside that same parallel run. Within ONE
 * `npm test` a walker could `readdirSync` a fixture directory here and then
 * `readFileSync` a path inside it that this file's `finally` had already removed:
 * `ENOENT … /.mutation-control-fixture-XXXXXX/source.ts`, thrown at the walker, in
 * a test that has nothing to do with mutation control. **A gate that goes red for a
 * reason unrelated to the change teaches people to re-run until green**, and that
 * habit is how a real failure gets waved through.
 * ⚠ It was NOT cross-session contention — one writer, one `npm test`, is enough.
 * Serialising the suite and gitignoring the directory both leave the race exactly
 * where it was; the fixture has to leave the walked tree.
 * ▶▶ `node_modules/` is where it goes, and that is the precedent this repo already
 * set: `commandRegisterBlockers.test.ts` moved its probe there after the identical
 * failure took `shared-ui-index --check` down once already. Every walker in the tree
 * skips `node_modules` — it has to, or it would read ten thousand vendored files —
 * so one quarantine covers the walkers we know about AND the next one written.
 * ⚠ `os.tmpdir()` was measured to work end to end too (all three argument
 * spellings, with and without a space in the path). It is rejected only to keep ONE
 * rule rather than two, and because `relative(REPO, …)` stays a FORWARD path here:
 * the spelling tests below go on measuring `node_modules/…`, which is the shape a
 * builder actually types, rather than a `../../../tmp/…` escape chain nobody passes.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const TOOL = join(REPO, "tools", "mutation-control.mjs");
/**
 * ⛔ Every scratch directory this file makes goes HERE and nowhere else. Read the
 * paragraph above before moving it: the repo root is the one place it must not be.
 * ⚠ Exported so `fixtureIsolation.test.ts` can assert the invariant across every
 * fixture-making test file at once rather than one file at a time.
 */
export const SCRATCH_BASE = join(REPO, "node_modules");

/**
 * ⚠ Line numbers are load-bearing — the tool aims BY LINE, which is its whole
 * point. `LINE_BOUNDARY` and `LINE_LIMIT` are derived from the text below rather
 * than written down, so this fixture can be edited without silently re-aiming the
 * cases at whatever moved into the old slot.
 */
const SOURCE_LINES = [
  "export function grade(n: number): string {",
  '  if (n >= 50) return "pass";',
  '  return "fail";',
  "}",
  "export const LIMIT = 3;",
  "",
];
const BOUNDARY = 'if (n >= 50) return "pass";';
const LIMIT_DECL = "export const LIMIT = 3;";
const LINE_BOUNDARY = SOURCE_LINES.findIndex((l) => l.trim() === BOUNDARY) + 1;
const LINE_LIMIT = SOURCE_LINES.findIndex((l) => l.trim() === LIMIT_DECL) + 1;

/** The name the probe's only test carries. Case 1 asserts THIS STRING comes back. */
const PROBE_TEST_NAME = "grade treats the boundary as a pass";
const PROBE = [
  'import test from "node:test";',
  'import assert from "node:assert/strict";',
  'import { grade } from "./source.ts";',
  "",
  `test(${JSON.stringify(PROBE_TEST_NAME)}, () => {`,
  '  assert.equal(grade(50), "pass");',
  "});",
  "",
].join("\n");

/** A second, unrelated probe. Exists ONLY to make the two-file argument form real. */
const OTHER_PROBE = [
  'import test from "node:test";',
  'import assert from "node:assert/strict";',
  "",
  'test("an unrelated probe that always passes", () => {',
  "  assert.equal(1, 1);",
  "});",
  "",
].join("\n");

type Case = { line: number; from: string; to: string; what?: string };
type Entry = {
  run: string;
  verdict: string;
  line?: number;
  what?: string | null;
  exit?: number | null;
  signal?: string | null;
  testsRan?: number;
  notOk?: string[];
  runnerWrapperNotOk?: string[];
  output?: string;
  cases?: number;
  bad?: number;
};

type Run = { code: number | null; stdout: string; log: Entry[]; logPath: string; arg: string };
type FixtureOpts = {
  /** A subdirectory to build the whole fixture inside — used to force a SPACE into the path. */
  nest?: string;
  /** Env applied to the TOOL (and inherited by the runner it spawns) after the defaults. */
  env?: NodeJS.ProcessEnv;
  /**
   * ⚠ Env for ONE run of a multi-run fixture, applied after `env`. This is what lets the
   * empty-run guard below vary the environment and NOTHING ELSE across two invocations
   * that share a fixture, a source file, a mutant and an archive — so the two archived
   * rows are comparable field by field.
   */
  envFor?: (n: number) => NodeJS.ProcessEnv | undefined;
};

/**
 * Runs the real tool against a throwaway fixture. `runs` is a list of case-lists;
 * each one is a separate invocation writing to the SAME log, so the append
 * behaviour can be read off a single fixture.
 */
function withFixture(runs: Case[][], testFileArg?: (dir: string) => string, opts?: FixtureOpts): Run[] {
  const dir = mkdtempSync(join(SCRATCH_BASE, ".mutation-control-fixture-"));
  try {
    // ⚠⚠ `nest` puts the whole fixture — source, probe and cases — inside a
    // SUBDIRECTORY, which is how the space test below gets a space into EVERY spelling
    // of the path without depending on the checkout being called what this one is called.
    const home = opts?.nest ? join(dir, opts.nest) : dir;
    mkdirSync(home, { recursive: true });
    const rel = (f: string) => relative(REPO, join(home, f));
    writeFileSync(join(home, "source.ts"), SOURCE_LINES.join("\n"));
    writeFileSync(join(home, "probe.test.ts"), PROBE);
    // ⚠ A SECOND real test file exists only so the two-file argument form below is
    // genuinely TWO EXISTING FILES. "two paths that do not exist" would be refused by
    // accident, and the guard would be aimed at the wrong reason.
    writeFileSync(join(home, "other.test.ts"), OTHER_PROBE);
    const logPath = join(dir, "run.log");
    const out: Run[] = [];
    for (const [n, cases] of runs.entries()) {
      const casesFile = join(home, `cases-${n}.json`);
      writeFileSync(casesFile, JSON.stringify(cases));
      // ⚠⚠ `NODE_TEST_CONTEXT` is set by the runner WE are running under, and the
      // tool's grandchild inherits it: node then prints *"run() is being called
      // recursively within a test file. skipping running files"*, runs NOTHING, and
      // exits 0 — so every case would read GREEN and this whole file would be
      // measuring an empty run. Deleting it restores the environment the tool
      // actually ships into, which is a shell.
      const env: NodeJS.ProcessEnv = { ...process.env, MUTATION_CONTROL_LOG: logPath };
      delete env.NODE_TEST_CONTEXT;
      // ⚠ Applied AFTER the delete, so a test that needs `NODE_TEST_CONTEXT` back can
      // have it — see the stderr-capture test, which is the only caller that does.
      Object.assign(env, opts?.env ?? {});
      Object.assign(env, opts?.envFor?.(n) ?? {});
      const arg = testFileArg ? testFileArg(home) : rel("probe.test.ts");
      const r = spawnSync("node", [TOOL, rel("source.ts"), arg, rel(`cases-${n}.json`)], {
        cwd: REPO,
        encoding: "utf8",
        env,
      });
      // ⚠ A REFUSED invocation writes NO log at all, and that absence is itself
      // evidence — see the argument-form guard. Reading it as `[]` rather than
      // throwing is what lets the guard assert "the archive gained nothing".
      const log = existsSync(logPath)
        ? readFileSync(logPath, "utf8")
            .split("\n")
            .filter(Boolean)
            .map((l) => JSON.parse(l) as Entry)
        : [];
      out.push({ code: r.status, stdout: `${r.stdout}${r.stderr}`, log, logPath, arg });
    }
    // ⚠ The tool restores in a `finally`; if it ever stopped, the fixture would
    // say so here rather than the next case inheriting a mutated file.
    assert.equal(
      readFileSync(join(home, "source.ts"), "utf8"),
      SOURCE_LINES.join("\n"),
      "the tool left the source MUTATED — every later case in the record was run against the wrong file",
    );
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const caseFor = (log: Entry[], line: number) => log.filter((e) => e.line === line).at(-1);
const summaryOf = (log: Entry[]) => log.filter((e) => e.verdict === "SUMMARY").at(-1);

/* ── 1 — a mutant the test file really catches ──────────────────────────────
 * ⚠ Asserts the NAME that came back, not that something came back. A verdict of
 * RED whose `notOk` list is empty is the whole defect, and `assert.ok(notOk)`
 * would be satisfied by it.
 */
test("a mutant the test file catches is RED, exits 0, and names the test it broke", () => {
  const [run] = withFixture([
    [{ line: LINE_BOUNDARY, from: BOUNDARY, to: 'if (n > 50) return "pass";', what: "boundary off by one" }],
  ]);
  const c = caseFor(run.log, LINE_BOUNDARY);
  assert.equal(c?.verdict, "RED", `expected RED for the caught mutant, got ${c?.verdict}\n${run.stdout}`);
  assert.deepEqual(
    c?.notOk,
    [PROBE_TEST_NAME],
    "RED must name the TEST that broke — an unnamed RED is the 2026-09-07 defect exactly",
  );
  assert.equal(c?.exit, 1, "the child's exit status is recorded, not just the verdict");
  assert.match(run.stdout, /✅ RED/);
  assert.ok(run.stdout.includes(PROBE_TEST_NAME), `stdout must print the killed test's name:\n${run.stdout}`);
  assert.equal(run.code, 0, "a run in which every control went RED exits 0");
  assert.equal(summaryOf(run.log)?.bad, 0);
});

/* ── 2 — THE REGRESSION GUARD ───────────────────────────────────────────────
 * ⛔⛔ **THIS IS THE WHOLE TASK.** `to` produces `if (n >= 50 return "pass";` —
 * unbalanced, so esbuild refuses the file and the mutant is never loaded. Before
 * the fix this printed `✅ RED` and the run exited 0, and the row it was aimed at
 * was closed on the strength of it.
 */
test("a `to` that DOES NOT PARSE is INDETERMINATE — never RED — and forces a non-zero exit", () => {
  const [run] = withFixture([
    [{ line: LINE_BOUNDARY, from: BOUNDARY, to: 'if (n >= 50 return "pass";', what: "a `to` that does not parse" }],
  ]);
  const c = caseFor(run.log, LINE_BOUNDARY);

  // ⚠ The case must really be a PARSE failure. Without this, an anchor that had
  // rotted, or any other early exit, would satisfy every assertion below and the
  // guard would be aimed at nothing.
  assert.match(
    c?.output ?? "",
    /Transform failed|SyntaxError|Expected "\)"/,
    `the fixture must actually fail to parse, or this guard proves nothing:\n${c?.output}`,
  );

  assert.notEqual(c?.verdict, "RED", "a mutant that never loaded was NOT killed — this is the defect being held shut");
  assert.notEqual(c?.verdict, "GREEN", "and it did NOT survive either — collapsing it into GREEN is the same lie reversed");
  assert.equal(c?.verdict, "INDETERMINATE", `expected the third verdict, got ${c?.verdict}\n${run.stdout}`);
  assert.deepEqual(c?.notOk, [], "no TEST was named, because none ran");

  // ⚠⚠ The measured surprise: node DID emit a `not ok`, naming the FILE. Pinning
  // it here is what proves the wrapper filter ran, rather than there being nothing
  // for it to discard.
  assert.deepEqual(
    (c?.runnerWrapperNotOk ?? []).map((n) => basename(n)),
    ["probe.test.ts"],
    "the runner's own file-level `not ok` must be SEEN and DISCARDED — counting it would read as a kill",
  );

  assert.equal(c?.exit, 1, "the child's exit status is recorded");
  assert.ok(!/✅ RED/.test(run.stdout), `a build break must never print RED:\n${run.stdout}`);
  assert.match(run.stdout, /DID NOT RUN|INDETERMINATE/);
  assert.equal(run.code, 1, "an unproven control has proven nothing, so it counts toward a non-zero exit");
  assert.equal(summaryOf(run.log)?.bad, 1);
});

/* ── 3 — the path that already worked ───────────────────────────────────────
 * Pinned so the fix cannot break it. Nothing in the probe reads `LIMIT`, so the
 * mutant survives, the child exits 0, and the tool must say so.
 */
test("a mutant that survives is GREEN, and GREEN still exits non-zero", () => {
  const [run] = withFixture([
    [{ line: LINE_LIMIT, from: LIMIT_DECL, to: "export const LIMIT = 4;", what: "nothing asserts LIMIT" }],
  ]);
  const c = caseFor(run.log, LINE_LIMIT);
  assert.equal(c?.verdict, "GREEN", `expected GREEN for the surviving mutant, got ${c?.verdict}\n${run.stdout}`);
  assert.equal(c?.exit, 0, "the child PASSED — that is what makes it a survivor");
  assert.deepEqual(c?.notOk, []);
  assert.match(run.stdout, /THE MUTANT SURVIVED THIS TEST FILE/);
  assert.equal(run.code, 1, "a surviving mutant is a control that did not prove");
  assert.equal(summaryOf(run.log)?.bad, 1);
});

/* ── 4 — the archive ────────────────────────────────────────────────────────
 * ⚠⚠ **THE AMNESIA WAS HALF THE DEFECT.** The tool only ever `console.log`ged, so
 * *"was any closed row ever closed by a build break?"* is unanswerable for every
 * row ever closed by this path. Fixing the verdict without fixing this leaves the
 * same question unanswerable next time. It must APPEND — a log that truncates is
 * an archive that only remembers the last run.
 */
test("the run is written to a file: every verdict, the not-ok names, the child's exit — and it APPENDS", () => {
  const [first, second] = withFixture([
    [{ line: LINE_BOUNDARY, from: BOUNDARY, to: 'if (n > 50) return "pass";', what: "caught" }],
    [{ line: LINE_LIMIT, from: LIMIT_DECL, to: "export const LIMIT = 4;", what: "survives" }],
  ]);

  assert.deepEqual(
    first.log.map((e) => e.verdict),
    ["RED", "SUMMARY"],
    "the first run's own verdict and summary must both be on disk",
  );
  assert.deepEqual(
    second.log.map((e) => e.verdict),
    ["RED", "SUMMARY", "GREEN", "SUMMARY"],
    "the second run must be APPENDED beneath the first, not written over it",
  );

  // Every field the archive exists to answer with, named individually.
  const red = second.log.find((e) => e.verdict === "RED");
  assert.equal(red?.what, "caught", "the case's own description is archived");
  assert.deepEqual(red?.notOk, [PROBE_TEST_NAME], "the archive carries WHICH test was broken");
  assert.equal(red?.exit, 1, "the archive carries the child's exit status");
  assert.equal(second.log.at(-1)?.cases, 1);

  // The run must SAY where it was written, or nobody will ever look.
  assert.ok(
    second.stdout.includes(second.logPath),
    `the tool must print the archive path it wrote:\n${second.stdout}`,
  );

  // ⚠ Two invocations, two distinct `run` stamps — otherwise rows from different
  // days are indistinguishable in the file that exists to distinguish them.
  const stamps = new Set(second.log.map((e) => e.run));
  assert.equal(stamps.size, 2, "each invocation stamps its own rows");
});

/* ── 5 & 6 — THE ARGUMENT FORM ──────────────────────────────────────────────
 * ⛔⛔ **THE WRAPPER FILTER IS KEYED ON AN ARGUMENT, SO THE ARGUMENT IS PART OF THE
 * FIX.** Case 2 above is held shut by `isRunnerWrapper`, which discards the runner's
 * synthesised file-level `not ok` by comparing the echoed name against `testFile`.
 * A prover took the SAME fixture and the SAME unparseable mutant, varied NOTHING but
 * the FORM of that one argument, and put the whole pre-fix defect back:
 *
 *   `dir/probe.test.ts`        → INDETERMINATE, exit 1   ✅
 *   `/abs/dir/probe.test.ts`   → INDETERMINATE, exit 1   ✅
 *   `./dir/probe.test.ts`      → INDETERMINATE, exit 1   ✅
 *   `dir/probe*.test.ts`       → **`✅ RED`, exit 0**    ⛔ measured 2026-09-07
 *   `dir/probe.test.ts dir/other.test.ts` → **`✅ RED`, exit 0** ⛔
 *
 * ▶▶ `resolve()` neutralises every SPELLING of ONE path; it cannot neutralise an
 * argument that is not one path. A glob is expanded by the SHELL for the child, never
 * in JS, so `resolve(ROOT, "<the glob>")` matches nothing node ever prints, every
 * file-level wrapper survives the filter, and a mutant that never PARSED is filed as a
 * proven kill with a ZERO exit. ⚠ The tell was already in the output and nothing read
 * it: the `↳` line printed a PATH where a genuine kill prints a TEST NAME.
 *
 * ⚠⚠ **THESE TESTS NAME THE FORM AND NAME THE VERDICT, on purpose.** *"it exits
 * non-zero for a bad argument"* passes with the gate deleted (the glob run exits 0) —
 * no: it passes with the gate replaced by one that refuses EVERYTHING, which is why
 * test 5 exists at all. Accepted forms and refused forms are asserted separately.
 */
const UNPARSEABLE: Case = {
  line: LINE_BOUNDARY,
  from: BOUNDARY,
  to: 'if (n >= 50 return "pass";',
  what: "a `to` that does not parse",
};

test("every SPELLING of one existing file is ACCEPTED — bare, absolute and ./-prefixed all reach INDETERMINATE", () => {
  const forms: [string, (dir: string) => string][] = [
    ["bare relative", (dir) => relative(REPO, join(dir, "probe.test.ts"))],
    ["absolute", (dir) => join(dir, "probe.test.ts")],
    ["./-prefixed", (dir) => `./${relative(REPO, join(dir, "probe.test.ts"))}`],
  ];
  for (const [label, form] of forms) {
    const [run] = withFixture([[UNPARSEABLE]], form);

    // ⚠ The gate must not over-reject. Deleting the defect by refusing everything
    // would satisfy "non-zero exit" for the glob while breaking the documented form —
    // this is the assertion that says so.
    assert.ok(
      !/REFUSED/.test(run.stdout),
      `${label}: ONE EXISTING FILE spelled this way must be ACCEPTED, not refused:\n${run.stdout}`,
    );
    const c = caseFor(run.log, LINE_BOUNDARY);
    assert.ok(c, `${label}: the run must have STARTED and archived its case — the archive is empty`);
    assert.equal(c?.verdict, "INDETERMINATE", `${label}: expected INDETERMINATE, got ${c?.verdict}\n${run.stdout}`);
    assert.deepEqual(c?.notOk, [], `${label}: no TEST was named, because none ran`);
    assert.equal(run.code, 1, `${label}: an unproven control exits 1`);
  }
});

test("a GLOB and a TWO-FILE argument are REFUSED with exit 2 — never a silent RED at exit 0", () => {
  const forms: [string, (dir: string) => string][] = [
    // ⚠ A glob matching EXACTLY ONE FILE — the prover's form. It is not refused for
    // matching too much; it is refused because JS never expands it at all.
    ["a glob matching one file", (dir) => relative(REPO, join(dir, "probe*.test.ts"))],
    [
      "two existing files in one argument",
      (dir) => `${relative(REPO, join(dir, "probe.test.ts"))} ${relative(REPO, join(dir, "other.test.ts"))}`,
    ],
  ];
  for (const [label, form] of forms) {
    const [run] = withFixture([[UNPARSEABLE]], form);

    // ⛔ The defect itself, restated as one assertion.
    assert.ok(
      !(run.code === 0 && /✅ RED/.test(run.stdout)),
      `${label}: printed RED and exited 0 for a mutant that never PARSED — the prover's defect exactly:\n${run.stdout}`,
    );
    assert.equal(run.code, 2, `${label}: must be refused at argv-parse (2 = arguments), got ${run.code}\n${run.stdout}`);
    assert.match(run.stdout, /REFUSED: <target\.test\.ts> must be exactly ONE EXISTING FILE/, `${label}`);
    // ⚠ The refusal must echo the OFFENDING ARGUMENT back. A refusal that does not
    // say which argument was wrong sends the reader to the wrong file.
    assert.ok(
      run.stdout.includes(run.arg),
      `${label}: the refusal must echo the argument ${JSON.stringify(run.arg)}:\n${run.stdout}`,
    );

    // ⚠⚠ NOTHING RAN, so nothing may be archived. Before the gate, the glob form wrote
    // a full `RED` row into the permanent record on the strength of a build break.
    assert.deepEqual(
      run.log,
      [],
      `${label}: a refused invocation must archive NOTHING — a row here is a row that could close a survivor:\n${JSON.stringify(run.log)}`,
    );
  }
});

/* ── 7 — THE SPACE IN THE PATH ──────────────────────────────────────────────
 * ⛔⛔ **THE TOOL USED TO BUILD A SHELL COMMAND LINE AND INTERPOLATE THIS ARGUMENT
 * INTO IT UNQUOTED.** A path with a space in it split into fragments, node found
 * neither, and the child died before loading a single byte of the mutant — so EVERY
 * case read INDETERMINATE no matter what the mutant did. **This repository's own
 * checkout directory has a SPACE in its name, so every ABSOLUTE path a builder passes
 * carries one**, and the tool that closes every row in the record answered
 * "unproven" to all of them. ⚠ The name is not written down here on purpose —
 * `selfRepoName.test.ts` forbids it, and the fixture below forces its own space anyway.
 *
 * ⛔⛔ **AND THE ARGV GATE PASSED IT WHILE LOOKING LIKE IT COVERED IT.** The gate asks
 * *"exactly one existing file"* — an absolute path IS one file and IS on disk. The
 * gate checked `testFilePath`; the exec interpolated `testFile`. Two values.
 * ▶▶ **Case 5 above is therefore correct for the WRONG REASON and cannot replace this
 * one**: it asserts INDETERMINATE, which is what a child that never started prints.
 * This case asserts a verdict that is only reachable IF THE CHILD RAN — RED, naming
 * the test — so it cannot be satisfied by the failure it exists to catch.
 *
 * ⚠ The space is forced into the FIXTURE, not borrowed from the checkout directory's
 * name. A clone into a space-free path must not quietly turn this guard off.
 */
test("a test path CONTAINING A SPACE reaches the child: bare, absolute and ./-prefixed all agree the mutant is RED", () => {
  const CAUGHT: Case = {
    line: LINE_BOUNDARY,
    from: BOUNDARY,
    to: 'if (n > 50) return "pass";',
    what: "boundary off by one, through a path with a space in it",
  };
  const forms: [string, (dir: string) => string][] = [
    ["bare relative", (dir) => relative(REPO, join(dir, "probe.test.ts"))],
    ["absolute", (dir) => join(dir, "probe.test.ts")],
    ["./-prefixed", (dir) => `./${relative(REPO, join(dir, "probe.test.ts"))}`],
  ];
  const verdicts: string[] = [];
  for (const [label, form] of forms) {
    const [run] = withFixture([[CAUGHT]], form, { nest: "a dir with a space" });

    // ⚠ The fixture must actually carry the space, or this whole case is theatre.
    assert.ok(run.arg.includes(" "), `${label}: the argument under test must contain a SPACE, got ${JSON.stringify(run.arg)}`);

    const c = caseFor(run.log, LINE_BOUNDARY);
    assert.ok(c, `${label}: nothing was archived — the run never started:\n${run.stdout}`);
    assert.equal(
      c?.verdict,
      "RED",
      `${label}: a spaced path must REACH THE CHILD. INDETERMINATE here is the shell-splitting defect exactly:\n${run.stdout}`,
    );
    assert.deepEqual(
      c?.notOk,
      [PROBE_TEST_NAME],
      `${label}: RED must name the TEST that broke — the child has to have RUN for that to be possible`,
    );
    assert.equal(c?.exit, 1, `${label}: the child's own exit status, which only exists if it ran`);
    assert.equal(run.code, 0, `${label}: every control went RED, so the run exits 0\n${run.stdout}`);
    verdicts.push(`${label}=${c?.verdict}`);
  }
  // ⚠⚠ The three spellings name ONE file. A tool that answers differently depending on
  // how that file was spelled is not measuring the mutant.
  assert.deepEqual(
    verdicts,
    ["bare relative=RED", "absolute=RED", "./-prefixed=RED"],
    "every spelling of one path must agree about one mutant",
  );
});

/* ── 8 — THE CHILD'S STDERR ─────────────────────────────────────────────────
 * ⚠⚠ **DROPPING THE SHELL DROPPED THE `2>&1`.** The verdict itself reads `not ok`
 * lines, and node's runner prints those on STDOUT — it even relays a test file's own
 * stderr into stdout as TAP comments, measured 2026-09-07. **But the RUNNER's own
 * failures go to STDERR with stdout left completely empty**, and those are exactly the
 * runs that end INDETERMINATE — the ones where the archived output is the only record
 * of WHY. A tool that captured stdout alone would file "the child exited 1 naming no
 * test" with nothing underneath it, forever.
 *
 * ▶▶ The reproducible instance: with `NODE_TEST_CONTEXT` set, `node --test` refuses to
 * run files at all and says so on stderr — stdout is EMPTY. `withFixture` normally
 * DELETES that variable for exactly this reason (see the note there); this case puts it
 * back on purpose, as the one runner failure that can be driven deterministically.
 *
 * ⚠ It asserts the CAPTURE, and deliberately not the verdict — case 9 below owns the
 * verdict for an empty run. (When this case was written that verdict was GREEN and was
 * recorded here as an open finding; it is now INDETERMINATE, and case 9 is what holds
 * that shut.)
 */
test("the runner's STDERR is captured, not dropped — a failure that never reaches stdout still lands in the archive", () => {
  const [run] = withFixture([[{ line: LINE_LIMIT, from: LIMIT_DECL, to: "export const LIMIT = 4;", what: "stderr only" }]], undefined, {
    env: { NODE_TEST_CONTEXT: "child-v8" },
  });
  const c = caseFor(run.log, LINE_LIMIT);
  assert.ok(c, `the run must have archived its case:\n${run.stdout}`);
  assert.match(
    c?.output ?? "",
    /skipping running files/,
    `the runner explained itself on STDERR and stdout was empty; capturing stdout alone loses it entirely:\n${JSON.stringify(c?.output)}`,
  );
});

/* ── 9 — A ZERO EXIT OVER AN EMPTY RUN IS NOT A SURVIVAL ────────────────────
 * ⛔⛔ **GREEN USED TO BE `!failed` AND NOTHING ELSE**, so a child that exited 0 having
 * executed NOTHING was filed as a surviving mutant. `node --test` does exactly that:
 * with `NODE_TEST_CONTEXT` inherited it prints *"run() is being called recursively
 * within a test file. skipping running files"* on STDERR, emits **NO TAP AT ALL** — no
 * `# tests`, no `not ok`, nothing — and exits 0. A prover drove the SAME fixture and the
 * SAME mutant one environment variable apart and got `✅ RED` one way and
 * `⛔ GREEN — THE MUTANT SURVIVED` the other.
 *
 * ▶▶ The rule is the MIRROR of the RED rule: **GREEN requires `!failed && testsRan > 0`**,
 * read from the TAP `# tests N` summary. Cause-agnostic, exactly as `red.length > 0` is
 * — it catches the recursion refusal, a run that matched no tests, and any future skip
 * mode, without enumerating them. ⛔ `delete env.NODE_TEST_CONTEXT` is NOT the fix: it is
 * the narrowing-to-known-causes the tool's own header forbids of the RED rule.
 *
 * ⚠⚠ **WHY IT MATTERS NOW RATHER THAN AS A SAFE-DIRECTION BUG.** It fails safe for a
 * READER — an over-reported survivor costs classification time, never false coverage.
 * But the tool now WRITES AN ARCHIVE, and the false GREEN was archived as
 * `verdict:"GREEN", exit:0, notOk:[]` — **byte-indistinguishable from a genuine
 * survivor**. The archive exists so a later session can ask *"was any row closed by a
 * build break?"*; it could not also answer *"was any row left OPEN by a run in which
 * nothing executed?"*. That answer was durable and wrong.
 *
 * ⛔ **THIS TEST NAMES WHICH VERDICT FOR WHICH CHILD.** *"the tool exits non-zero on a
 * weird child"* passes with the whole condition deleted, because the surviving-mutant
 * run exits non-zero too. All THREE children are asserted, and the two archived rows are
 * compared field by field with the timestamp and the raw output — the two things that
 * differ between ANY two invocations — taken out first.
 */
test("a child that exits 0 having RUN NOTHING is INDETERMINATE, not GREEN — and archives distinguishably", () => {
  const SURVIVOR: Case = {
    line: LINE_LIMIT,
    from: LIMIT_DECL,
    to: "export const LIMIT = 4;",
    what: "nothing asserts LIMIT",
  };
  const CAUGHT: Case = {
    line: LINE_BOUNDARY,
    from: BOUNDARY,
    to: 'if (n > 50) return "pass";',
    what: "boundary off by one",
  };
  // ⚠⚠ ONE fixture, ONE source file, ONE archive, THREE invocations. The empty run and
  // the genuine survivor differ in the ENVIRONMENT and in nothing else whatsoever —
  // same mutant, same line, same probe — which is what makes the row comparison mean
  // something. Two fixtures would differ in their paths and prove nothing.
  const [ranAndPassed, ranNothing, ranAndFailed] = withFixture(
    [[SURVIVOR], [SURVIVOR], [CAUGHT]],
    undefined,
    { envFor: (n) => (n === 1 ? { NODE_TEST_CONTEXT: "child-v8" } : undefined) },
  );

  /* — child 1: ran tests, passed. The path that already worked; the regression guard. — */
  const green = caseFor(ranAndPassed.log, LINE_LIMIT);
  assert.equal(green?.verdict, "GREEN", `a mutant that survived a REAL run is still GREEN\n${ranAndPassed.stdout}`);
  assert.equal(green?.exit, 0);
  assert.equal(green?.testsRan, 1, "the archive records HOW MANY tests actually executed");
  assert.match(ranAndPassed.stdout, /THE MUTANT SURVIVED THIS TEST FILE/);
  assert.equal(ranAndPassed.code, 1, "a survivor is still a control that did not prove");

  /* — child 2: exited 0, ran NOTHING. The whole point. — */
  const empty = caseFor(ranNothing.log, LINE_LIMIT);
  // ⚠ The fixture must really be the empty run, or every assertion below is aimed at
  // nothing: no TAP summary, and the runner saying on stderr why.
  assert.ok(empty, `the empty run must still have been archived:\n${ranNothing.stdout}`);
  assert.match(
    empty?.output ?? "",
    /skipping running files/,
    `the fixture must actually be the recursion refusal:\n${JSON.stringify(empty?.output)}`,
  );
  assert.ok(
    !/^# tests \d+$/m.test(empty?.output ?? ""),
    `the child must have printed NO TAP SUMMARY — that is the condition under test:\n${JSON.stringify(empty?.output)}`,
  );
  assert.equal(empty?.exit, 0, "⛔ the child exited ZERO — reading that alone as survival is the defect");
  assert.equal(empty?.testsRan, 0, "not one test executed");
  assert.notEqual(empty?.verdict, "GREEN", "an empty run did NOT survive the mutant — it never met it");
  assert.notEqual(empty?.verdict, "RED", "and it killed nothing either");
  assert.equal(empty?.verdict, "INDETERMINATE", `expected the third verdict, got ${empty?.verdict}\n${ranNothing.stdout}`);
  assert.ok(
    !/THE MUTANT SURVIVED THIS TEST FILE/.test(ranNothing.stdout),
    `an empty run must never be printed as a survivor:\n${ranNothing.stdout}`,
  );
  assert.match(
    ranNothing.stdout,
    /RAN NO TESTS/,
    `the reader must be told WHY it is indeterminate — "exited 0 naming no test" reads as a survivor:\n${ranNothing.stdout}`,
  );
  assert.equal(ranNothing.code, 1, "an unproven control has proven nothing, so it counts toward a non-zero exit");

  /* — child 3: ran tests, failed. Unchanged by the new condition. — */
  const red = caseFor(ranAndFailed.log, LINE_BOUNDARY);
  assert.equal(red?.verdict, "RED", `a real kill is untouched by the GREEN rule\n${ranAndFailed.stdout}`);
  assert.deepEqual(red?.notOk, [PROBE_TEST_NAME], "RED still names the test it broke");
  assert.equal(red?.testsRan, 1, "a RED row carries the count too");

  /* — 4: THE ARCHIVED ROWS MUST NOT BE INTERCHANGEABLE. — */
  // ⚠⚠ `run` is a timestamp and `output` is the captured text: BOTH differ between any
  // two invocations, so leaving them in would make this assertion pass with the entire
  // fix deleted. They come out first, and what is left is the row a future session
  // actually greps.
  const comparable = (e: Entry | undefined) => {
    const { run: _run, output: _output, ...rest } = e as Entry;
    return JSON.stringify(rest);
  };
  assert.notEqual(
    comparable(empty),
    comparable(green),
    "⛔ the empty run archived a row identical to a genuine survivor's — the durable wrong answer",
  );
  // ⛔ And name WHICH fields carry the difference, so the guard cannot be satisfied by
  // some incidental field drifting apart later.
  assert.deepEqual(
    { verdict: empty?.verdict, testsRan: empty?.testsRan },
    { verdict: "INDETERMINATE", testsRan: 0 },
  );
  assert.deepEqual(
    { verdict: green?.verdict, testsRan: green?.testsRan },
    { verdict: "GREEN", testsRan: 1 },
  );
  // ⚠⚠ And the field the OLD rule read is IDENTICAL across the two. This is the
  // assertion that says the exit code could not have told them apart, so something
  // else had to.
  assert.equal(empty?.exit, green?.exit, "both children exited 0 — the exit code cannot distinguish them, and never could");
});

/* ── THE REPORTER IS NAMED, NOT INHERITED FROM WHICHEVER NODE IS ON PATH ─────
 * ⛔⛔ Every verdict this tool gives is read out of TAP — `not ok N - <name>` and `# tests N`.
 * Node 22 prints TAP when its stdout is a pipe, so a tool that never NAMED a reporter worked
 * here for months. A newer node prints its `spec` reporter to a pipe as well (`✖ name`,
 * `ℹ tests N`), and on 2026-10-10 a clean snapshot run on a Mac with a current node failed six
 * tests in this file (reproduced on Linux with node 24 and 26): every caught mutant read
 * INDETERMINATE, because not one `not ok` line came back.
 *
 * ▶▶ The fix is `--test-reporter=tap` in the tool's argv. This test holds it on ANY node, the
 * pinned 22 included, by putting a `node` on PATH that behaves as the newer ones do — `spec`
 * unless a reporter is named — and requiring the caught mutant to still read RED, by name.
 * ⚠ POSIX only: the stand-in is a shell script, which `spawnSync("node")` on Windows cannot run.
 */
function withSpecDefaultNode<T>(fn: (pathEnv: string) => T): T {
  const dir = mkdtempSync(join(SCRATCH_BASE, ".spec-default-node-"));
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
    const pathEnv = `${dir}${delimiter}${process.env.PATH ?? ""}`;
    // CONTROL: the stand-in really does print spec when nothing names a reporter. Without this,
    // a stand-in that silently passed TAP through would let the caller's assertions hold with
    // the fix deleted.
    writeFileSync(join(dir, "p.test.mjs"), 'import test from "node:test";\ntest("p", () => {});\n');
    const env: NodeJS.ProcessEnv = { ...process.env, PATH: pathEnv };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync("node", ["--test", join(dir, "p.test.mjs")], { encoding: "utf8", env });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.doesNotMatch(r.stdout, /^# tests \d+$/m, `the stand-in printed TAP — it is not emulating the newer default:\n${r.stdout}`);
    assert.match(r.stdout, /ℹ tests 1/, `the stand-in did not print spec:\n${r.stdout}`);
    return fn(pathEnv);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test(
  "⛔⛔ the tool NAMES the TAP reporter — under a node whose default is `spec`, a caught mutant is still RED, by name",
  { skip: process.platform === "win32" ? "the stand-in node is a POSIX shell script" : false },
  () => {
    withSpecDefaultNode((PATH) => {
      const [run] = withFixture(
        [[{ line: LINE_BOUNDARY, from: BOUNDARY, to: 'if (n > 50) return "pass";', what: "boundary off by one" }]],
        undefined,
        { env: { PATH } },
      );
      const c = caseFor(run.log, LINE_BOUNDARY);
      assert.equal(c?.verdict, "RED", `a caught mutant must read RED whatever node's default reporter is, got ${c?.verdict}\n${run.stdout}`);
      assert.deepEqual(c?.notOk, [PROBE_TEST_NAME], "and it names the test it broke");
      assert.equal(c?.testsRan, 1, "the TAP summary was read, so the run is known to have executed");
      assert.equal(run.code, 0);
    });
  },
);
