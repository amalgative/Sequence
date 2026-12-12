#!/usr/bin/env node
/**
 * THE CONTROL FOR A KILL — re-apply a recorded mutant and watch the test that
 * claims to catch it FAIL.
 *
 * ⚠⚠ **A PASSING ASSERTION ABOUT THE RIGHT PROPERTY IS NOT COVERAGE OF IT.** This
 * repository has twice written a test that passed while measuring the opposite of
 * what it claimed, and both times only re-applying the mutant said so. `MUTATION_SURVIVORS.md`
 * makes it a rule: a row may be closed by *"a test that kills it AND PROVE THE
 * CONTROL FAILS"*. **This is that proof, and nothing else is.**
 *
 * ⛔⛔ **IT AIMS BY LINE, NOT BY TEXT, AND THAT IS THE WHOLE POINT.**
 * `conductor/actions.ts` carries `sheet.rows.find((x) => x.id === rowId)` at FOUR
 * sites, one per `permission.*` action. A control keyed on the text would prove
 * whichever copy it happened to hit and silently credit the other three — which
 * is exactly what happened to the RECORD twice on 2026-09-03, first through
 * `--verify`'s text-keyed write-back and then through a note script. ✅ So this
 * splices at the given line and **prints `[⚠ N copies of this text]` whenever the
 * anchor is not unique**. ▶▶ **Heed that warning in the RECORD as well as here:**
 * on the day it was added, it fired correctly and the record edit beside it still
 * keyed on text and merged four rows into one.
 *
 * ⚠⚠ **IT RUNS ONE TEST FILE, NOT THE SUITE**, which is faster and also more
 * honest: it proves THIS file catches the mutant. ⛔ It therefore does not see a
 * DRIFT PIN. `common/chooserDrift.test.ts` byte-compares three `fileDialog*.ts`
 * files against Redline's, so under the full runner every mutation to them dies
 * regardless of behaviour — a 100% score over nine real gaps, measured 2026-09-03.
 * **Running one file is what lets a control mean something there.**
 *
 * ⚠ It restores the file in a `finally`, and again after every case. ⛔ **Check
 * `git status` after any run that was killed** — a SIGKILL has no `finally`.
 * ⚠⚠ **Never run it while a sweep is live**: both mutate the tree and would
 * overwrite each other's restores.
 *
 * A case is `{ line, from, to, what? }` — `from` and `to` are the record's own
 * fields, so the cases file can be generated straight out of
 * `MUTATION_SURVIVORS.json` rather than transcribed. **Transcribing them by hand
 * is how a control ends up aimed at a line that has moved.**
 *
 * ⛔⛔ **A NON-ZERO CHILD EXIT IS NOT A KILL. A NAMED `not ok` IS.** Until
 * 2026-09-07 the verdict was `failed`, set by ANY non-zero exit, and the `not ok`
 * list was computed and then only used to decide what got PRINTED UNDERNEATH. So a
 * child that died for a reason with nothing to do with the mutant — the mutation is
 * `line.replace(from, to)`, so a `to` that does not parse takes the file down AT
 * IMPORT, and there is also OOM, `maxBuffer` (1e8), a tsx or import failure —
 * printed `✅ RED` **with nothing named beneath it** and exited 0. The mutant never
 * met a single assertion and was filed as a proven kill.
 * ▶▶ So: **RED requires `failed && red.length > 0`.** That test is AGNOSTIC TO WHY
 * the child died — it catches the syntax case, the OOM case and any future cause
 * without anyone having to enumerate them in advance. Do not narrow it back to a
 * list of known causes.
 * ⛔ And the leftover is **INDETERMINATE, NOT GREEN.** A build break is not a
 * surviving mutant; filing it as one is the same lie pointing the other way. It
 * counts toward a non-zero exit, because an unproven control has proven nothing.
 *
 * ⛔⛔ **AND THE MIRROR OF IT: A ZERO EXIT IS NOT A SURVIVAL.** Until later on
 * 2026-09-07 GREEN was `!failed` alone, and `node --test` exits 0 having run NOTHING
 * and printed NO TAP WHATSOEVER — with `NODE_TEST_CONTEXT` inherited it writes
 * *"run() is being called recursively within a test file. skipping running files"* to
 * stderr, leaves stdout EMPTY, and exits 0. A prover drove the SAME fixture and the
 * SAME mutant one env var apart: `✅ RED :2` naming the test without it,
 * `⛔ GREEN :2 THE MUTANT SURVIVED` with it.
 * ▶▶ So: **GREEN requires `!failed && testsRan > 0`**, `testsRan` read from the TAP
 * `# tests N` summary. Symmetric with the RED rule and agnostic in the same way — it
 * catches the recursion refusal, a run that matched no tests, and any future skip mode.
 * ⛔ `delete env.NODE_TEST_CONTEXT` is NOT the fix; it is the narrowing the RED rule
 * above explicitly forbids, and it would additionally destroy the only deterministic
 * way to CONSTRUCT an empty run, which is what `src/mutationControl.test.ts` uses to
 * hold this shut.
 * ⚠ **It matters because the archive is durable.** A false GREEN was written as
 * `verdict:"GREEN", exit:0, notOk:[]` — byte-indistinguishable from a genuine
 * survivor — so the log could no longer answer the one question it exists for.
 * `testsRan` is archived on every row for that reason.
 *
 * ⚠⚠ **THE TWO ROUTES A BUILDER IS TOLD TO USE FAIL IN OPPOSITE DIRECTIONS.** This
 * tool and `mutation-sweep.mjs` run the BARE RUNNER under `tsx`, which STRIPS types
 * rather than checking them, so what the typecheck would catch is invisible here and
 * reads GREEN (the safe direction — an over-reported survivor costs classification
 * time, not correctness). A full-suite route runs `tsc` and is instead fooled by what
 * the runner ignores. **A builder told "prove it with the tool" and one told "prove
 * it with the suite" get different answers to the same question.**
 *
 * ⛔⛔ **IT RUNS THE CHILD WITHOUT A SHELL, AND THAT IS A FIX, NOT A STYLE CHOICE.**
 * The test path used to be interpolated UNQUOTED into a shell command line. This
 * repository's own checkout directory has a space in its name, so an ABSOLUTE path
 * split in two,
 * the child died before loading anything, and every case read INDETERMINATE whatever
 * the mutant did — while the argv gate below, which checks the RESOLVED path, passed
 * it. ✅ `spawnSync` with an argv array, handed the same `testFilePath` the gate
 * checked. ⚠ It captures **stdout AND stderr**: dropping the shell dropped the `2>&1`,
 * and an INDETERMINATE with a blank archived output explains nothing to the next reader.
 *
 * ⚠ **IT LEAVES EVIDENCE.** Every run appends one JSON line per case — verdict, the
 * `not ok` names, and the CHILD'S EXIT STATUS — to `mutation-control.log` at the repo
 * root (`*.log` is already gitignored), or to `$MUTATION_CONTROL_LOG`. Before this
 * existed the tool only `console.log`ged and exited, which is why "was any closed row
 * ever closed by a build break?" was UNANSWERABLE for every row ever closed by this
 * path. Fixing the verdict without fixing the amnesia leaves the same question
 * unanswerable next time.
 *
 * Usage:
 *   node tools/mutation-control.mjs <source.ts> <target.test.ts> <cases.json>
 * Exit:
 *   0  every case went RED — each mutant is genuinely caught by that test file
 *   1  at least one case stayed GREEN, was INDETERMINATE, or an anchor had moved
 *   2  the ARGUMENTS were refused — nothing ran, nothing was proven. ⚠ `<target.test.ts>`
 *      is SINGULAR and enforced: a glob or a list of files is refused, because the
 *      wrapper filter below is keyed on that argument and cannot survive either form.
 */
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, statSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = process.cwd();
const [, , target, testFile, casesJson] = process.argv;
if (!target || !testFile || !casesJson) {
  console.error("usage: mutation-control.mjs <source.ts> <target.test.ts> <cases.json>");
  process.exit(2);
}

/**
 * ⛔⛔ **`testFile` MUST NAME EXACTLY ONE EXISTING FILE, AND A PROVER SHOWED WHY.**
 * `isRunnerWrapper` below discards the runner's synthesised file-level `not ok` by
 * comparing the echoed name against THIS ARGUMENT. `resolve()` neutralises every
 * SPELLING of one path — bare, `./`-prefixed, absolute — but it cannot neutralise an
 * argument that is not one path at all:
 *   - a GLOB (`x/a*.test.ts`) is never expanded in JS, and `node --test` expands it
 *     ITSELF, so the child may run several files while `resolve(ROOT, "<the glob>")`
 *     matches nothing node ever prints. ⚠ It USED to be the shell that expanded it —
 *     the run below is `spawnSync` with an argv array now and there is no shell at
 *     all — and the hole is identical either way, which is the point: the filter
 *     cannot survive an argument that is not one path, whoever does the expanding;
 *   - TWO paths in one argument are ONE argv entry: a single nonexistent path with a
 *     space in it, which node reports as a file-level failure naming that whole string.
 * Either way **every file-level wrapper survives the filter and is counted as a named
 * kill**, so an unparseable mutant prints `✅ RED` and exits 0 — the entire pre-fix
 * defect, restored silently, in the dangerous direction. Measured 2026-09-07 on a
 * fixture where only this argument's FORM varied.
 *
 * ▶▶ So the contract the usage line already documents — `<target.test.ts>`, SINGULAR —
 * is enforced here, at argv-parse, BEFORE A SINGLE BYTE IS SPLICED. A refusal, not a
 * repair, and chosen over the alternative for two reasons:
 *   1. **It fails where the mistake was made.** The alternative — redefine the wrapper as
 *      "a `not ok` name that RESOLVES TO AN EXISTING FILE" — also closes the hole, but it
 *      closes it as a per-case `INDETERMINATE` that a reader must then interpret. The
 *      argument was wrong; say so about the ARGUMENT.
 *   2. **It cannot mistake a test for a file.** The alternative discards any `not ok`
 *      whose name resolves to a file, so a genuine kill of a test NAMED like a path is
 *      reclassified. ⚠ Measured 2026-09-07 across all 3494 `test(`/`it(` names in `src`:
 *      FOURTEEN embed a filename token (`panels.ts`, `keymap.md`, `Grid.tsx`, `a.ts`),
 *      and ZERO currently resolve to a file — so that misfire is latent, not live, and it
 *      would fail toward INDETERMINATE, which is the safe direction. It is a real cost
 *      against a real benefit (the multi-file case would work), not a knock-down; if
 *      anyone ever genuinely needs more than one file, take the alternative INSTEAD of
 *      loosening this gate, and pin a test for a path-shaped test name at the same time.
 *
 * ⚠ Exit 2 (usage), never 1 — 1 means "a control did not prove", and a run that never
 * started has proven nothing at all, not even that.
 */
const testFilePath = resolve(ROOT, testFile);
const testFileStat = (() => {
  try {
    return statSync(testFilePath);
  } catch {
    return null;
  }
})();
if (!testFileStat?.isFile()) {
  console.error(`⛔ REFUSED: <target.test.ts> must be exactly ONE EXISTING FILE.`);
  console.error(`   got: ${JSON.stringify(testFile)}`);
  console.error(`   ↳ resolved to ${testFilePath}, which is ${testFileStat ? "not a file" : "not on disk"}.`);
  console.error(`   ⚠ A GLOB or a LIST OF FILES is refused ON PURPOSE, not merely unsupported.`);
  console.error(`     Neither is ONE PATH, so the runner's own file-level \`not ok <path>\``);
  console.error(`     could no longer be told from a real kill, and`);
  console.error(`     a mutant that never even PARSED would print RED and exit 0. Pass one file.`);
  console.error(`   usage: mutation-control.mjs <source.ts> <target.test.ts> <cases.json>`);
  process.exit(2);
}

/**
 * The runner's per-test timeout, READ OUT OF `package.json` rather than hardcoded.
 *
 * ⛔⛔ **WITHOUT THIS THE TOOL HANGS FOREVER ON A NON-TERMINATING MUTANT.** `spawnSync` here
 * carries no `timeout` option, so a mutant that breaks a loop's progress guarantee — the
 * measured pair is `model/rowGeometry.ts`'s `while (lo < hi)` and `hi = mid - 1` — spins the
 * child until somebody kills it. `npm test` grew `--test-timeout` on 2026-09-09 so the GATE
 * fails instead of hanging; a control tool that still hung would put the two routes back into
 * disagreement about the same mutant, which is the defect this repository has already recorded
 * twice ("the exact point where the two routes meet and both lie").
 *
 * ⚠⚠ **PARSED, NEVER COPIED.** The number lives in exactly one place — the `test` script — so
 * raising it there cannot leave this file behind. That is the same rule `mutation-sweep.mjs`'s
 * `npmTestGates` arrived at after the gate list drifted twice.
 * ⚠ Returns `[]` when the script names no timeout, so the tool behaves exactly as before on a
 * checkout that has not adopted one.
 */
const testTimeoutArg = () => {
  const script = JSON.parse(readFileSync(`${ROOT}/package.json`, "utf8")).scripts?.test ?? "";
  const m = /--test-timeout[= ](\d+)/.exec(script);
  return m ? [`--test-timeout=${m[1]}`] : [];
};

const CASES = JSON.parse(readFileSync(casesJson, "utf8"));
const path = `${ROOT}/${target}`;
const original = readFileSync(path, "utf8");
let bad = 0;

/**
 * ⚠ The archive. Appended, never truncated — the point is that a row closed months
 * ago can still be looked up. One JSON object per line, so `grep` and `jq -s` both
 * work on it. `mutation-control.log` matches `.gitignore`'s `*.log`, so an archive
 * that accumulates never dirties the tree.
 */
const LOG = (() => {
  const p = process.env.MUTATION_CONTROL_LOG || "mutation-control.log";
  return isAbsolute(p) ? p : resolve(ROOT, p);
})();
const RUN = new Date().toISOString();
const record = (entry) => {
  try {
    mkdirSync(dirname(LOG), { recursive: true });
    appendFileSync(LOG, JSON.stringify({ run: RUN, target, testFile, ...entry }) + "\n");
  } catch (e) {
    console.error(`⚠ could not write ${LOG}: ${e.message}`);
  }
};

try {
  for (const c of CASES) {
    const lines = original.split("\n");
    const idx = c.line - 1;
    /**
     * ⚠⚠ **A MOVED ANCHOR IS A FAILURE, NOT A SKIP.** A control that quietly
     * matched nothing would report success over an untested line — and on
     * 2026-09-02 every one of the eighteen line numbers recorded for
     * `conductor/actions.ts` had rotted at once.
     */
    if (lines[idx]?.trim() !== c.from) {
      console.log(`⛔ :${c.line} anchor moved\n   want: ${c.from}\n   got : ${lines[idx]?.trim() ?? "(past end of file)"}`);
      record({ verdict: "ANCHOR_MOVED", line: c.line, from: c.from, to: c.to, what: c.what ?? null,
               got: lines[idx]?.trim() ?? null, exit: null, signal: null, notOk: [] });
      bad++;
      continue;
    }
    const copies = lines.filter((l) => l.trim() === c.from).length;
    lines[idx] = lines[idx].replace(c.from, c.to);
    writeFileSync(path, lines.join("\n"));

    /**
     * ⛔⛔ **NO SHELL. THE PATH IS AN ARGV ENTRY, NEVER A STRING TO BE SPLIT.**
     * Until 2026-09-07 this was `execSync(\`node --import tsx --test ${testFile} 2>&1\`)`
     * — the RAW argument interpolated into a shell command line, UNQUOTED. **This
     * repository's own checkout directory has a SPACE in its name**, so an ABSOLUTE path
     * split into two fragments, node found neither, the child died before loading
     * anything, and EVERY case read INDETERMINATE regardless of the mutant.
     *
     * ⛔⛔ **AND THE ARGV GATE ABOVE DID NOT CATCH IT WHILE LOOKING AS THOUGH IT DID.**
     * It asks *"is this exactly one existing file"*, and an absolute path PASSES that —
     * it is one file and it is on disk. **The gate checked `testFilePath`; the exec
     * interpolated `testFile`.** Two different values, and the mismatch was the whole
     * mechanism. ⚠ A measurement already in the record is correct for the WRONG REASON
     * because of it: the prover's *"absolute path → INDETERMINATE"* row passed because
     * the child NEVER STARTED, not because the wrapper filter worked.
     *
     * ▶▶ `spawnSync` with an ARGV ARRAY removes the shell entirely, which kills the
     * whole quoting class at once rather than one metacharacter at a time — and it is
     * handed **`testFilePath`, the exact value the gate validated**, so the gate and the
     * child can no longer disagree about which string is being talked about.
     * ⚠ `spawnSync` rather than `execFileSync` for one concrete reason: `execFileSync`
     * returns STDOUT ONLY and exposes stderr solely on the thrown error, so a run that
     * exits 0 would silently lose it. `spawnSync` hands back `stdout`, `stderr`, `status`,
     * `signal` and `error` on BOTH paths, with no try/catch to get them wrong.
     *
     * ⚠⚠ **BOTH STREAMS, ALWAYS.** Dropping the shell also drops the `2>&1` that used
     * to merge them. The verdict reads `not ok` lines, which node's runner prints on
     * STDOUT — measured 2026-09-07, including the text of a CHILD's stderr, which the
     * runner relays as TAP comments. **But the runner's OWN failures go to stderr with
     * stdout left EMPTY** (a `node:test` recursion refusal is the reproducible one), and
     * an INDETERMINATE whose archived output is blank tells the next reader nothing about
     * why. `src/mutationControl.test.ts` pins that text arriving.
     */
    /**
     * ⛔⛔ **`--test-reporter=tap` IS NAMED, NEVER LEFT TO THE DEFAULT.** Every verdict below
     * reads TAP (`not ok N - …`, `# tests N`). Node 22 happens to print TAP to a pipe, but a
     * newer node prints its `spec` reporter to a pipe too (`✖ name`, `ℹ tests N`) — measured
     * 2026-10-10 on node 24 and 26: no `not ok` line and no `# tests` line at all, so every
     * caught mutant read INDETERMINATE and `mutationControl.test.ts` went red on a clean tree
     * the first time it ran on a Mac with a current node.
     */
    const r = spawnSync("node", ["--import", "tsx", "--test", "--test-reporter=tap", ...testTimeoutArg(), testFilePath], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 1e8,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = [r.stdout ?? "", r.stderr ?? ""].filter((s) => s.length > 0).join("\n");
    // ⚠ A child that never spawned reports through `error`, not through an exit code.
    if (r.error) out += `\n⛔ spawnSync failed: ${r.error.code ?? ""} ${r.error.message}`;
    const status = r.status;
    const signal = r.signal;
    // ⚠ `!== 0` and not `> 0`: a child killed by a signal or one that never spawned
    // carries `status === null`, and reading that as "did not fail" is a false GREEN.
    const failed = r.status !== 0;
    const notOk = [...out.matchAll(/^not ok \d+ - (.+)$/gm)].map((m) => m[1].trim());
    /**
     * ⛔⛔ **AN EXIT CODE OF 0 IS NOT EVIDENCE THAT ANYTHING RAN.** `node --test` will
     * exit 0 having executed NOTHING and printed NO TAP AT ALL: with `NODE_TEST_CONTEXT`
     * inherited it writes *"run() is being called recursively within a test file. skipping
     * running files"* to STDERR, leaves stdout completely EMPTY, and exits 0 — measured
     * 2026-09-07 on a fixture where the ONLY difference between `✅ RED` and
     * `⛔ GREEN — THE MUTANT SURVIVED` was that one variable. A verdict read off `!failed`
     * filed the empty run as a survivor.
     * ▶▶ So `testsRan` is read from the TAP summary the runner prints when it really ran
     * a file, and **GREEN requires `!failed && testsRan > 0`** — the exact mirror of the
     * RED rule two blocks down, and cause-agnostic in the same way: it catches the
     * recursion refusal, a run that matched no tests, and whatever skip mode a future node
     * invents, without anyone enumerating them. ⛔ Do not narrow it to
     * `delete env.NODE_TEST_CONTEXT`; that fixes the one cause we happen to know and
     * leaves the class open. (It is also the only deterministic way to BUILD an empty
     * run, so stripping it would take this guard's own fixture with it.)
     * ⚠ The LAST match, not the first: the top-level summary is printed last, and a child
     * whose own stdout is relayed as TAP comments could otherwise be read as the summary.
     */
    const testsRanMatches = [...out.matchAll(/^# tests (\d+)$/gm)];
    const testsRan = testsRanMatches.length ? Number(testsRanMatches.at(-1)[1]) : 0;
    /**
     * ⛔⛔ **`red.length > 0` IS NOT ENOUGH ON ITS OWN, AND MEASURING IT SAID SO.**
     * Under node 22 `--test`, a file that fails to LOAD is not silent: the harness
     * synthesises a file-level subtest and prints `not ok 1 - <the test file path>`
     * with `error: 'test failed'`. So a `to` that does not parse produces exactly one
     * `not ok` — **naming the FILE, never a test** — and a rule that only counted
     * `not ok` lines would still call it RED. ▶▶ **The runner's own file-level wrapper
     * is discarded here.** A genuine kill names the TEST it broke; the wrapper names
     * the argument we passed in, which we already knew.
     * ⛔ **THIS COMPARISON IS ONLY SOUND BECAUSE `testFilePath` IS ONE EXISTING FILE.**
     * The argv gate at the top of this file is what makes it so; delete that gate and a
     * glob or a two-file argument puts this defect straight back. See it for the proof.
     */
    const isRunnerWrapper = (name) => resolve(ROOT, name) === testFilePath;
    const red = notOk.filter((n) => !isRunnerWrapper(n));
    const wrapperOnly = notOk.filter(isRunnerWrapper);
    /**
     * ⛔⛔ **`failed` ALONE IS NOT A KILL, AND `!failed` ALONE IS NOT A SURVIVAL.** A
     * genuine kill NAMES the test it broke; a genuine survival requires that TESTS
     * ACTUALLY RAN. Neither exit code proves its own side on its own, and the third
     * outcome exists so a build break and an empty run are filed as neither.
     */
    const survived = !failed && testsRan > 0;
    const verdict = survived ? "GREEN" : failed && red.length > 0 ? "RED" : "INDETERMINATE";
    const dup = copies > 1 ? ` [⚠ ${copies} copies of this text — aimed by LINE]` : "";
    const badge = { RED: "✅ RED  ", GREEN: "⛔ GREEN", INDETERMINATE: "⚠  DID NOT RUN" }[verdict];
    console.log(`${badge}  :${c.line}${dup} ${c.what ?? ""}`);
    if (verdict === "RED") {
      for (const t of red) console.log(`         ↳ ${t}`);
    } else if (verdict === "GREEN") {
      console.log(`         ⛔ THE MUTANT SURVIVED THIS TEST FILE — the test does not discriminate`);
      bad++;
    } else {
      if (!failed) {
        // ⚠⚠ The empty run. Exit 0 and NOT ONE TEST EXECUTED — the shape that used to
        // be archived as an indistinguishable `GREEN, exit:0, notOk:[]`.
        console.log(`         ⚠⚠ INDETERMINATE — the child exited 0 but RAN NO TESTS (# tests ${testsRan}).`);
        console.log(`         ⛔ NOT a survivor. A zero exit over an EMPTY run proves nothing about`);
        console.log(`            the mutant: node prints no TAP at all when it refuses to run files`);
        console.log(`            (a \`node:test\` recursion is the reproducible one), and a run that`);
        console.log(`            matched no tests looks identical. The mutant met no assertion.`);
      } else {
        const how = wrapperOnly.length ? ` — only the runner's own file-level \`not ok ${wrapperOnly[0]}\`` : "";
        console.log(`         ⚠⚠ INDETERMINATE — the child exited ${signal ?? status} NAMING NO TEST${how}.`);
        console.log(`         ⛔ This is NOT a kill and NOT a survivor. The mutant may never have`);
        console.log(`            been loaded — a \`to\` that does not parse, an OOM, a maxBuffer`);
        console.log(`            overflow, an import failure. Nothing has been proven about it.`);
      }
      for (const l of out.trimEnd().split("\n").slice(-12)) console.log(`         │ ${l}`);
      bad++;
    }
    // ⚠⚠ `testsRan` is ARCHIVED, not merely used. The archive exists so a future session
    // can ask *"was any row left OPEN by a run in which nothing executed?"* — and a row
    // carrying only `verdict:"GREEN", exit:0, notOk:[]` cannot answer it, because a
    // genuine survivor is byte-identical to an empty run under those three fields alone.
    record({ verdict, line: c.line, from: c.from, to: c.to, what: c.what ?? null,
             copies, exit: status, signal, testsRan, notOk: red, runnerWrapperNotOk: wrapperOnly, output: out });
    writeFileSync(path, original);
  }
} finally {
  writeFileSync(path, original);
}

record({ verdict: "SUMMARY", cases: CASES.length, bad, exit: bad === 0 ? 0 : 1 });
console.log(bad === 0 ? "\n✅ every control proven RED" : `\n⛔ ${bad} control(s) did not prove`);
console.log(`   ↳ run recorded in ${LOG}\n`);
process.exit(bad === 0 ? 0 : 1);
