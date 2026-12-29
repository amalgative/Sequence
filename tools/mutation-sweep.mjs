#!/usr/bin/env node
/**
 * The MUTATION SWEEP — one small, type-preserving change at a time, the test
 * runner per mutant, and a record of the mutants that SURVIVE.
 *
 * ⚠⚠ **A surviving mutant is a change to the product the entire suite does not
 * notice.** This instrument was run four times on 2026-08-31 across the engine,
 * the exporters, the money and the output pipeline: 178 mutations, 70 survivors.
 * Four guards that could not fail, five earned-value guards whose deletion
 * prints `NaN`, and a `polygonPath` inversion that emits no lines at all in a
 * drawing that still opens — all of them came from here.
 *
 * ⚠⚠ **MUTATION HAS ALMOST NO FALSE-POSITIVE CLASS**, which is why it is worth
 * the wall-clock. A survivor is a demonstrable gap or an equivalent mutant; it is
 * never a lead to chase. That is the opposite of the dangling-path sweep this
 * repository records as 90% false. ⛔ **But a survivor is not a defect either** —
 * it is a fact that still needs classifying, and many have been proven
 * EQUIVALENT and written up rather than retried.
 *
 * ⛔⛔ **THE FALSE-POSITIVE CLASS IS "A MUTANT `npm test` REFUSES", AND THIS FILE
 * HAS NOW BEEN WRONG ABOUT ITS SHAPE THREE TIMES.** It first said *"every
 * operator is type-preserving so that it cannot happen"* — false inside a `type`
 * or `interface`, where the identical text declares rather than computes.
 * ⚠⚠ **Then it said the class WAS type declarations, and sweep thirteen found
 * one in ordinary code**: `ui/uiScale.ts`'s
 * `typeof value === "number" ? value : Number(value)` over an `unknown`, where
 * flipping `===` swaps which branch yields a `number` and the next line stops
 * compiling. **`===` → `!==` across a ternary with differently-typed branches is
 * not type-preserving either**, and no line-based rule can see it. So the check
 * became empirical: re-apply each survivor and run `tsc`.
 * ⛔⛔ **AND THAT WAS STILL TOO NARROW — SWEEP EIGHTEEN, `conductor/actions.ts`.**
 * The mutated line was inside a `description:` STRING. It compiles, the runner is
 * green, and `npm test` is RED: descriptions render into `COMMAND_REGISTER.html`,
 * which `command-register.mjs --check` **byte-compares**. ✅ **Measured
 * 2026-09-02**: `Total Float < 5d` → `<= 5d` in that description leaves the bare
 * runner green and fails `npm test` at that gate. **The sweep called it a
 * survivor and it was not one.**
 * ✅ **So the re-check is no longer `tsc` — it is EVERY GATE `npm test` runs in
 * front of the runner, PARSED OUT OF `package.json`** rather than hardcoded, so a
 * fifth gate is picked up without anyone remembering this file exists. That is
 * exactly how the class escaped the first two times: the check named a fixed
 * thing while the script grew.
 * ⛔ Type declarations are still skipped up front, because that one IS cheap to
 * see: mutating `type BinaryOp = … | "<=" | ">=";` changes only a TYPE, and the
 * bare runner cannot see it.
 *
 * ⛔⛔ **THE GATES MUST RUN WITH `node_modules/.bin` ON `PATH`.** They come out of
 * an npm script, and npm puts the local `.bin` there first — so
 * `tsc -p tsconfig.test.json` resolves there and nowhere else. From a bare shell
 * it is `command not found`, which exits non-zero, which reads as **EVERY
 * SURVIVOR REFUSED** — a sweep that reports nothing and looks like a clean tree.
 * ⚠⚠ **That bug was written and caught within the same hour, by the KNOWN
 * NEGATIVE in the filter's control and by nothing else.** A filter is only
 * trustworthy when something is asserted to get THROUGH it.
 *
 * ⚠⚠ **NEVER run the suite while a sweep is live.** The tree is not yours during
 * it: a mutant is on disk, and `npm test` will read as red for reasons that are
 * entirely the sweep's. This cost a session a false "the tree is broken".
 *
 * ⚠ **NOT part of `npm test`, deliberately** — it runs the suite once per mutant
 * and takes minutes, and it writes to the tree. It is a pass you run, like
 * `npm run audit` and `tools/output-sweep.mjs`.
 *
 * ⚠ It restores every file in a `finally`, so an interrupted run leaves the tree
 * clean — but **check `git status` after any run that was killed**, because a
 * SIGKILL has no `finally`.
 *
 * Usage:
 *   node tools/mutation-sweep.mjs src/engine/cost.ts src/engine/earnedValue.ts
 *   CAP=60 node tools/mutation-sweep.mjs src/output/pdf.ts
 *   node tools/mutation-sweep.mjs --verify MUTATION_SURVIVORS.json --stamp 2026-09-01
 *
 * `--verify` re-runs every mutant the record carries — the closed ones too, so a
 * kill that REGRESSES is visible — and rewrites the record in place with fresh
 * statuses and line numbers. ⚠ Without `--stamp` it reports and writes nothing.
 *
 * ## ⛔⛔ HOW A SURVIVOR IS ACTUALLY CLOSED — read this before writing the test
 *
 * **A boundary mutation survives any fixture that never sits ON the boundary.**
 * That one sentence accounts for most of a day's work on 2026-09-17, three times
 * in three unrelated files, and each time the first attempt at a test failed to
 * kill the mutant it was written for:
 *
 * | file | the mutation | why the obvious test missed it |
 * |---|---|---|
 * | `engine/progressLine.ts` | `done <= 0` → `<` | every fixture started on a **weekday**, and the difference only exists where the weekend does — `addWorkingDays(Saturday, 0)` snaps to **Monday** |
 * | `engine/windows.ts` | `finishDeltaDays > 0` → `>=` | `moved` holds a row when the finish **or the start or the cost** changed, so a zero finish-delta belongs there — the shared fixture had none |
 * | `model/settingsTree.ts` | `value < min` → `<=` | the bounds were only ever tested from **outside**, with values comfortably past the limit |
 *
 * ▶ **Write the fixture at the value that separates the two versions, then prove
 * it:** re-apply the exact mutation and watch a NAMED test fail. Every closure in
 * this record was verified that way, and three of them only looked closed until
 * that step was run.
 *
 * ⚠⚠ **AND A TEST CAN PASS FOR THE WRONG REASON IN THE OTHER DIRECTION.** Four
 * caught in one day, all the same shape — the system already held the expected
 * answer, so nothing distinguished a working feature from a no-op:
 *
 * - `proposal.ts` — asserting the diff's names were *not all identical* passed
 *   against `find(r => r.id !== rowId)`, which returns a **different** wrong row
 *   each time. ▶ Pin each name to **its own** `rowId`.
 * - the driven save/open — comparing the sheet before and after an `Open` that
 *   did nothing compares the live sheet **with itself**. ▶ DAMAGE the sheet
 *   between the save and the open, and require the damage to be gone.
 * - the driven update check — matching `/update|version|available/` against the
 *   page, which contains those words anyway. ▶ Assert the **specific outcome**,
 *   not its vocabulary.
 * - a greyed-menu assertion that passed because the row had been **deleted**.
 *
 * ▶ The rule both halves share: **ask what would still be true if the code did
 * nothing at all**, and assert something that would not be.
 *
 * ⚠⚠ **Run it before trusting any count of open survivors.** The first run of it
 * found that 30 of the 71 recorded on 2026-08-31 had been killed since, by tests
 * written for their neighbours — while three documents went on saying 29 were
 * unclaimed and the true figure was 41. ⚠⚠ It matches each one by the TEXT of the
 * line, never by its number — a line number is the one thing in this repository
 * that is guaranteed to rot, and the survivors it re-checks were recorded before
 * commits that moved them.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();

/** Operators, applied to ONE occurrence at a time. */
export const OPS = [
  [/<=/g, "<"], [/>=/g, ">"],
  [/ < /g, " <= "], [/ > /g, " >= "],
  [/Math\.min\(/g, "Math.max("], [/Math\.max\(/g, "Math.min("],
  [/ \+ 1\b/g, " + 2"], [/ - 1\b/g, " - 0"],
  [/ === /g, " !== "], [/ !== /g, " === "],
  [/ && /g, " || "],
];

// ⚠ Skip comment and docblock lines — mutating prose proves nothing, and this
// repository has spent a whole day on guards that could not tell code from
// comments.
export const isCode = (line) => {
  const t = line.trim();
  return t.length > 0 && !t.startsWith("*") && !t.startsWith("//") && !t.startsWith("/*");
};

/* ────────────────────────────────────────────────────────────────────────────
 * SITE IDENTITY — which COPY of a duplicated line a row is about.
 *
 * ⚠⚠ **A record row is about a SITE, not about a text.** The generator emits one
 * mutant per occurrence (`line: i + 1`), so four identical lines produce four
 * rows — and the four are four different actions, four different fixtures, four
 * different tests. Anything that keys a row on its text alone silently merges
 * them into one.
 *
 * ⛔⛔ **That is not hypothetical — it happened to this record.** The merge at the
 * end of `--verify` keyed on `rel|from|to`, so the four rows for
 * `sheet.rows.find((x) => x.id === rowId)` — `permission.list` :3818,
 * `permission.listViews` :3948, `permission.updateView` :4029 and
 * `permission.shareView` :4817 — were all written back carrying :4817.
 * ▶▶ **The verify RAN all four sites correctly; the WRITE-BACK is what lost
 * them.** The damage is latent and bites on the NEXT pass: with every row now
 * reading :4817, `pickSite`'s nearest-wins tie-break sends all four to :4817, so
 * that site is re-tested four times and the other three are never touched again.
 * **A narrowed verify looks exactly like a clean one.**
 *
 * ✅ So a row carries `occ` — its ordinal among the identical code lines in the
 * file — and the key carries it too. ⚠ `occ` is deliberately an ORDINAL and not a
 * line number: it survives the file moving, which is the property the header's
 * *"never by its number"* rule exists to protect.
 * ──────────────────────────────────────────────────────────────────────────── */

/** Every code line whose trimmed text is exactly `from`, as 0-based indices. */
export function sitesOf(lines, from) {
  return lines.map((l, i) => [l, i]).filter(([l]) => l.trim() === from && isCode(l)).map(([, i]) => i);
}

/**
 * Which of those sites a row means.
 *
 * ⚠ `occ` wins when the row carries one and the file still holds that many
 * copies. Otherwise fall back to NEAREST-to-the-recorded-line, which is what
 * every row written before `occ` existed has to be read with — and which is
 * right for the overwhelmingly common case of a single site.
 */
export function pickSite(sites, row) {
  if (Number.isInteger(row.occ) && row.occ >= 0 && row.occ < sites.length) {
    return { index: sites[row.occ], by: "occ" };
  }
  const index = sites.reduce((a, b) => (Math.abs(b + 1 - row.line) < Math.abs(a + 1 - row.line) ? b : a));
  return { index, by: sites.length > 1 ? "nearest" : "only" };
}

/**
 * ⛔⛔ **THERE IS DELIBERATELY NO `rowKey` HERE, AND NO CONTENT KEY OF ANY KIND.**
 * One stood at this spot — `rel|from|to|occ` — and the smoke test on 2026-09-03
 * proved it would still be wrong: a record may hold TWO rows resolving to the
 * SAME site, whose `rel`, `from`, `to` and `occ` are all identical, and any
 * content key merges them into one. **`mergeResolved` matches by IDENTITY** —
 * see the `of` back-pointer there. ⚠ Left as a comment rather than deleted
 * silently, because a content key is the obvious thing to reach for and it is
 * the exact shape of the defect this whole mechanism exists to undo.
 */

/**
 * The commands `npm test` runs BEFORE the test runner, read out of `package.json`.
 *
 * ⚠⚠ **Parsed, never hardcoded.** The false-positive class this feeds has escaped
 * twice already, both times because the check named a fixed thing (*"type
 * declarations"*, then *"tsc"*) while `npm test` grew gates that read the mutated
 * lines. Splitting the real script on `&&` and taking everything before the
 * runner means **a fifth gate is picked up without anyone remembering this file
 * exists.**
 * ⚠ It throws rather than returning an empty list if it cannot find the runner:
 * a gate list that has quietly become empty looks exactly like a clean sweep, and
 * would silently restore the very class this closes.
 */
/**
 * The `--check` gates that run BEFORE the test runner, read out of the `test` script.
 *
 * ⛔⛔ `runnerAt < 1` REFUSES TWO DIFFERENT DISASTERS AND THE SWEEP FOUND IT WEAKENABLE.
 * `findIndex` answers **-1** when no part runs the runner at all — a `test` script
 * this tool no longer understands — and **0** when the runner is first, meaning
 * there are no gates in front of it. Both would yield an empty gate list, and the
 * comment above records why that is fatal: a gate list that has quietly become
 * empty looks exactly like a clean sweep.
 *
 * ⚠ As `<= 1` it throws on a perfectly good script with ONE gate — refusing to
 * sweep a repository that is fine. ⚠⚠ Over-refusal is the safer direction and is
 * still wrong: an instrument that cries wolf on a valid configuration gets its
 * guard deleted by the next person in a hurry.
 *
 * ⚠ Extracted 2026-09-18 — it read `package.json` off disk, so the decision could
 * only be exercised by the repository's own script, which has three gates and sits
 * nowhere near either boundary.
 */
export function gatesFromScript(script) {
  const parts = String(script ?? "").split("&&").map((p) => p.trim()).filter(Boolean);
  const runnerAt = parts.findIndex((p) => p.includes("--test"));
  if (runnerAt < 1) {
    throw new Error(
      `mutation-sweep: cannot find the test runner in the "test" script, so the gate list would be wrong: ${script}`,
    );
  }
  return parts.slice(0, runnerAt);
}

/**
 * What to say when `writeRecord` carries a field it does not own — `null` for none.
 *
 * ⚠⚠ The announcement exists because the SILENT version of this deleted
 * `sweptCleanNote` and nothing noticed for a week. Its guard survived the sweep as
 * `>= 0`, which prints "carried forward unowned field(s): " — with nothing after
 * the colon — on **every single write**. ⛔ That is the same defect the notice was
 * added to prevent, wearing the opposite costume: a line that always appears
 * carries no information, so a real carry would scroll past unread.
 */
export function carriedNotice(carried) {
  const keys = Object.keys(carried ?? {});
  if (keys.length === 0) return null;
  return `carried forward unowned field(s): ${keys.join(", ")}`;
}

const npmTestGates = () => {
  const script = JSON.parse(readFileSync(`${ROOT}/package.json`, "utf8")).scripts?.test ?? "";
  return gatesFromScript(script);
};

/**
 * Apply a mutant and run every `npm test` gate against it. Returns the gate that
 * REFUSED it, or `null` if all of them passed.
 *
 * ⚠⚠ **Shared by `sweep()` AND `--verify`, and it has to be.** The first version
 * of this check lived inline in `sweep()` only, so `--verify` — which re-runs
 * every row in the record — would have quietly re-admitted the very false
 * survivors the check exists to remove, one full pass after they were removed.
 *
 * ⛔⛔ **`node_modules/.bin` MUST BE ON `PATH`.** The gates come out of an npm
 * script, and npm puts the local `.bin` there first — so `tsc -p
 * tsconfig.test.json` resolves there and NOWHERE ELSE. From a bare shell it is
 * `command not found`, which exits non-zero, which reads as **every survivor
 * refused** — a sweep that reports nothing and looks like a clean tree.
 * ⚠⚠ That bug was written and caught inside an hour by the KNOWN NEGATIVE in
 * `tools/gate-filter-control.mjs`, and by nothing else. **Run that control if you
 * touch this function.**
 */
const gateRefusal = async (rel, index, mutatedLine) => {
  const { execSync } = await import("node:child_process");
  const gates = npmTestGates();
  const env = { ...process.env, PATH: `${ROOT}/node_modules/.bin:${process.env.PATH ?? ""}` };
  const path = `${ROOT}/${rel}`;
  const original = readFileSync(path, "utf8");
  const lines = original.split("\n");
  lines[index] = mutatedLine;
  try {
    writeFileSync(path, lines.join("\n"));
    for (const gate of gates) {
      try {
        execSync(gate, { cwd: ROOT, stdio: "pipe", timeout: 300_000, env });
      } catch {
        return gate;
      }
    }
    return null;
  } finally {
    writeFileSync(path, original);
  }
};

/**
 * Run the test runner once. TRUE means the suite stayed GREEN, which means the
 * mutant SURVIVED.
 *
 * ⚠ This is the test runner alone, not `npm test` — the four `--check` gates and
 * `tsc` in front of it do not read the lines being mutated, and paying for them
 * 178 times is the difference between a sweep you run and one you do not.
 * ⛔ The consequence is that a mutant which would fail `tsc` reads as a survivor.
 * Every operator here is type-preserving so that it cannot happen; a new one
 * must be too.
 */
/**
 * ⚠⚠ **`EXCLUDE=<regex>` DROPS MATCHING TEST FILES FROM THE RUNNER**, so a file
 * that kills every mutant for a reason unrelated to behaviour can be measured
 * around.
 *
 * ⛔⛔ **The case it exists for: `common/chooserDrift.test.ts` byte-compares three
 * `fileDialog*.ts` files against Redline's copies.** ANY mutation to those files
 * fails that compare, so every mutant dies and the kill rate reads ~100% while
 * saying nothing whatever about behavioural coverage. **A pin is not a test of
 * what the code DOES.** ⚠ It only bites when Redline is a sibling checkout — the
 * drift tests skip otherwise — so the same sweep is honest on one machine and
 * meaningless on another. **Measure both ways and report the difference.**
 *
 * ⛔⛔ **AND THIS FILTER HAS THE SHAPE THAT HAS BURNED THIS TOOL TWICE: it can
 * fail SILENTLY AND TOTALLY.** A pattern matching nothing leaves the pin in and
 * reports an inflated rate; a pattern matching everything leaves no tests at all
 * and reports EVERY mutant as a survivor. **Both look like an ordinary result.**
 * ✅ So it refuses to run unless it excluded at least one file and kept most of
 * them, and it PRINTS what it dropped. A filter you cannot see is not a filter.
 */
/**
 * Why an `EXCLUDE` filter must not be used — or null. Extracted 2026-09-23 so the two refusals are
 * testable: the sweep found both boundaries unguarded (`=== 0` and `< half`), and a filter that
 * silently lets through is exactly the failure the comment above describes.
 * ⚠ Exactly HALF kept is allowed: the refusal is for a filter that drops MOST of the suite.
 */
export function excludeRefusal(pattern, all, kept, dropped) {
  if (dropped === 0) return `EXCLUDE=${pattern} matched NO test file of ${all} — the pin would still be in, and the rate would be inflated.`;
  if (kept < all / 2) return `EXCLUDE=${pattern} dropped ${dropped} of ${all} test files — that is not a filter, it is a hole.`;
  return null;
}

export const testFiles = async () => {
  const { globSync } = await import("node:fs");
  const all = globSync("src/**/*.test.ts", { cwd: ROOT }).sort();
  if (!process.env.EXCLUDE) return { args: ["src/**/*.test.ts"], all, kept: all, dropped: [] };
  const re = new RegExp(process.env.EXCLUDE);
  const dropped = all.filter((f) => re.test(f));
  const kept = all.filter((f) => !re.test(f));
  const refusal = excludeRefusal(process.env.EXCLUDE, all.length, kept.length, dropped.length);
  if (refusal) throw new Error(refusal);
  return { args: kept, all, kept, dropped };
};

/**
 * ⛔⛔ **A NON-ZERO EXIT IS NOT A KILL. A `not ok` NAMING A TEST IS.**
 *
 * Until 2026-09-07 the whole of this decision was `try { execFileSync(...) ; return
 * true } catch { return false }` with `stdio: "pipe"` and **nothing reading the pipe**
 * — so the runner's own output, which says WHICH test broke, was captured into a buffer
 * and thrown away unread. Every non-zero exit became a kill, and a kill is the
 * OPTIMISTIC direction: it turns a gap in the fixtures into recorded coverage.
 * ⚠⚠ The file measured its own rate for this: **one false kill in 517 rows**
 * (`keys/defaults.ts:148`, 2026-09-03; the pass before it had one at `:125`).
 *
 * ▶▶ **SCOPE — three causes of a non-zero exit, three different answers, and they must
 * not be collapsed into one figure:**
 *   - **TYPECHECK — already closed, DO NOT "FIX".** The kill path is the BARE RUNNER
 *     under `tsx`, which strips types; a mutant that fails `tsc` reads as a SURVIVOR,
 *     is then gate-rechecked by `gateRefusal`, and is filed `refused`. The record's
 *     `refused` rows ARE that mechanism working.
 *   - **SYNTAX — structurally impossible here.** `OPS` is eleven token-swap regexes,
 *     every one validity-preserving. There is no arbitrary-string-splice channel, which
 *     is what `mutation-control.mjs` has and why ITS hole was a different shape.
 *   - **OOM / TIMEOUT / anything that kills the runner — the class this closes.**
 *
 * ⚠⚠ **`timeout` IS A CAUSE THE CONTROL DOES NOT HAVE**, so it gets its own `reason`
 * and is NEVER a kill — not even when the incomplete output happens to carry a named
 * `not ok`. A run that was cut off did not finish deciding anything, and "the mutant
 * hung the suite" is a finding for a human, not a proven catch.
 *
 * ⛔ **The runner's own file-level wrapper is not a named test.** When a file fails to
 * LOAD, node synthesises a subtest and prints `not ok N - <the file path>`; counting it
 * would read a build break as a kill. A name that RESOLVES TO A FILE ON DISK is
 * therefore discarded. ⚠ The cost is stated plainly in `mutation-control.mjs`: of 3494
 * `test(`/`it(` names in `src`, fourteen embed a filename token and ZERO resolve to a
 * file, so the misfire is latent rather than live — and it fails toward INDETERMINATE,
 * which is the safe direction. The sweep cannot use that tool's stricter "equals the
 * one argument we passed" rule, because it deliberately runs MANY files at once.
 *
 * ⚠ Exported so `src/mutationSweepKill.test.ts` tests THIS decision and not a copy of
 * it — the `tools/merge-key-control.mjs` lesson, which exists because a re-implemented
 * reference is a comment, not a test.
 */
export function runVerdict({ status, signal, error, out }) {
  const text = out ?? "";
  const all = [...text.matchAll(/^not ok \d+ - (.+)$/gm)].map((m) => m[1].trim());
  const namesAFile = (n) => {
    try {
      return existsSync(resolve(ROOT, n));
    } catch {
      return false;
    }
  };
  const notOk = all.filter((n) => !namesAFile(n));
  const runnerWrapperNotOk = all.filter(namesAFile);
  const at = (verdict, reason) => ({
    verdict,
    reason,
    // ⚠⚠ **INDETERMINATE COUNTS AS SURVIVED, AND THAT IS THE CONSERVATIVE READING.**
    // A survivor is re-checked against every `npm test` gate before it is written, so
    // the worst case is a row filed `refused` or left open for a human — classification
    // time. A false KILL is unrecoverable: it writes coverage nobody ever had.
    survived: verdict !== "KILLED",
    notOk,
    runnerWrapperNotOk,
    status: status ?? null,
    signal: signal ?? null,
  });
  if (error?.code === "ETIMEDOUT") return at("INDETERMINATE", "timeout");
  if (error) return at("INDETERMINATE", "spawn-error");
  if (status === 0) return at("SURVIVED", "green");
  if (notOk.length > 0) return at("KILLED", "test");
  return at("INDETERMINATE", "no-named-test");
}

/**
 * Spawn the bare runner over `args` and decide what happened.
 *
 * ⚠⚠ **THE OUTPUT IS THE EVIDENCE — read it, do not merely allocate a pipe for it.**
 * Both streams: `not ok` lines come back on stdout, but a runner that dies before
 * printing any TAP explains itself on stderr with stdout left EMPTY, and that text is
 * the only thing that tells a human an INDETERMINATE apart from another.
 * ⚠ `maxBuffer` is raised to 1e8 for the same reason it is in `mutation-control.mjs`:
 * the default is 1 MiB, the full suite prints more than that, and an overflow surfaces
 * as `error` — i.e. as a non-zero result — which under the old code was a KILL.
 * ⛔ `NODE_TEST_CONTEXT` is stripped: inherited from a parent `node --test`, the child
 * refuses to run any files, exits 0, and EVERY mutant reads as a survivor. A sweep that
 * silently measured nothing at all is the failure shape this whole file is built around.
 */
/**
 * The runner's per-test timeout, READ OUT OF `package.json` — same rule as `npmTestGates`
 * above, and for the same reason: a number copied into this file drifts from the one the gate
 * actually uses. `npm test` grew `--test-timeout` on 2026-09-09 so a non-terminating mutant
 * FAILS the gate instead of hanging it; passing it here keeps the sweep's verdict and the
 * gate's verdict about the same mutant in agreement.
 *
 * ⚠ The `timeoutMs` process-level kill below is NOT a substitute. It stops the child, but it
 * yields no named `not ok`, so the run reads INDETERMINATE — a mutant that is really caught
 * looks unmeasurable. `--test-timeout` produces a real named failure instead.
 */
const testTimeoutArg = () => {
  const script = JSON.parse(readFileSync(`${ROOT}/package.json`, "utf8")).scripts?.test ?? "";
  const m = /--test-timeout[= ](\d+)/.exec(script);
  return m ? [`--test-timeout=${m[1]}`] : [];
};

/**
 * The runner's two streams as one text, with no blank line where a stream was empty. Extracted
 * 2026-09-23 (the sweep found `> 0` → `>= 0` unnoticed).
 */
export function joinStreams(stdout, stderr) {
  return [stdout ?? "", stderr ?? ""].filter((t) => t.length > 0).join("\n");
}

export function runRunner(args, { timeoutMs = 300_000 } = {}) {
  /*
   * ## ⛔⛔ `node_modules/.bin` ON `PATH` HERE TOO — AND ITS ABSENCE MADE EVERY
   * VERDICT A FALSE KILL
   *
   * `gateRefusal` above carries this rule in capitals for the GATES. The runner
   * did not, and one test inside the runner spawns a gate binary:
   * `gateLiveness.test.ts` runs `tsc -p tsconfig.test.json` to prove each gate
   * SPEAKS when it passes. From a bare shell that is `spawn tsc ENOENT`, the test
   * fails, the runner exits non-zero **NAMING A TEST** — so `runVerdict` reads a
   * legitimate kill, and the INDETERMINATE escape hatch (which exists for exactly
   * this shape) never fires because a real test really did fail.
   *
   * ⚠⚠ **Measured 2026-09-17 on a PRISTINE tree, the sweep's exact arguments:
   * verdict `KILLED`.** With the baseline already red, every mutant came back
   * killed regardless of what it changed — 28 of 28 on `version-sync.mjs`, 101 of
   * 101 on this file — and both were recorded as "swept clean". **A sweep that
   * cannot distinguish anything reports a perfect score**, which is the exact
   * shape this instrument exists to find, in the instrument.
   */
  const env = { ...process.env, PATH: `${ROOT}/node_modules/.bin:${process.env.PATH ?? ""}` };
  delete env.NODE_TEST_CONTEXT;
  // ⛔⛔ `--test-reporter=tap` NAMED, never the default: `runVerdict` reads TAP's `not ok`, and a
  // node newer than 22 prints its `spec` reporter to a pipe — no `not ok` at all, so every kill
  // read INDETERMINATE (measured 2026-10-10 on node 24 and 26; see `mutation-control.mjs`).
  const r = spawnSync("node", ["--import", "tsx", "--test", "--test-reporter=tap", ...testTimeoutArg(), ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env,
    maxBuffer: 1e8,
    timeout: timeoutMs,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const out = joinStreams(r.stdout, r.stderr);
  return { ...runVerdict({ status: r.status, signal: r.signal, error: r.error, out }), out };
}

/**
 * Refuse to measure anything until the UNMUTATED tree passes.
 *
 * ## ⛔⛔ A RED BASELINE REPORTS A PERFECT SCORE
 *
 * Every verdict here is "did the suite go red" — so if the suite is ALREADY red,
 * every mutant is killed, the run ends `0 survivors`, and the file is recorded
 * **swept clean**. That is not a degraded measurement; it is the instrument
 * reading its own failure as the product's health.
 *
 * ⚠⚠ **It happened, twice in one day.** `gateLiveness.test.ts` spawns `tsc`, the
 * runner had no `node_modules/.bin` on `PATH`, and the baseline was red from
 * 2026-09-09. `version-sync.mjs` came back 28 of 28 killed and `mutation-sweep.mjs`
 * 101 of 101 — both recorded clean, both meaningless. ⚠ `runVerdict`'s
 * INDETERMINATE class could not save it: the runner named a real failing test, so
 * the failure looked exactly like a kill.
 *
 * ▶ The check is one run of the untouched tree before the first mutant. It costs
 * one suite run per sweep and it is the difference between a score and a number.
 * ⚠ It refuses rather than warning: a warning at the top of a 101-line report is
 * read by nobody, and the report below it is worthless either way.
 */
async function requireGreenBaseline(runOnce) {
  console.log("baseline: running the suite UNMUTATED — a red baseline makes every mutant a false kill\n");
  const r = await runOnce();
  if (r.verdict === "SURVIVED") {
    console.log("baseline: green — the runner can tell a mutant from a clean tree\n");
    return;
  }
  console.error(
    `⛔⛔ REFUSING TO SWEEP — the UNMUTATED tree does not pass (${r.verdict}${r.reason ? `, ${r.reason}` : ""}).\n\n` +
      (r.notOk?.length ? `   failing: ${r.notOk.slice(0, 5).join("\n            ")}\n\n` : "") +
      "   Every mutant would come back killed and the file would be recorded SWEPT CLEAN.\n" +
      "   Fix the tree (or the environment — `gateLiveness` spawns `tsc`, which needs\n" +
      "   `node_modules/.bin` on PATH) and run it again.",
  );
  process.exit(2);
}

let RUN_ARGS = null;
const run = async () => {
  if (!RUN_ARGS) {
    const { args, all, dropped } = await testFiles();
    RUN_ARGS = args;
    if (dropped.length) {
      console.log(`⚠⚠ EXCLUDE dropped ${dropped.length} of ${all.length} test files from the runner:`);
      for (const f of dropped) console.log(`     - ${f}`);
      console.log(`   running ${args.length} files. ⛔ The rate below is NOT comparable to a run without EXCLUDE.\n`);
    }
  }
  const r = runRunner(RUN_ARGS);
  /**
   * ⚠⚠ **SAY SO, LOUDLY, ONCE PER TRIAL.** The whole defect was that this outcome was
   * indistinguishable from a kill in the log and in the record. A row taken as
   * SURVIVED because the runner fell over is not the same fact as a row that survived
   * a complete run, and only this line says which one a reader is looking at.
   */
  for (const l of indeterminateReport(r)) console.log(l);
  return r;
};

/**
 * Apply `mutatedLine` at `index` of `rel`, run, and always put the file back.
 *
 * ⚠ Returns the whole verdict object, not a boolean — `survived` is the field callers
 * classify on, and `verdict`/`reason` are there so an INDETERMINATE can be told from a
 * clean survival by anything that wants to.
 */
const trial = async (rel, index, mutatedLine) => {
  const path = `${ROOT}/${rel}`;
  const original = readFileSync(path, "utf8");
  const lines = original.split("\n");
  lines[index] = mutatedLine;
  try {
    writeFileSync(path, lines.join("\n"));
    return await run();
  } finally {
    writeFileSync(path, original);
  }
};

/**
 * Fold the resolved rows back onto the record.
 *
 * ⚠⚠ **Exported so `tools/merge-key-control.mjs` tests THIS code and not a copy
 * of it.** The defect it now guards against was invisible for exactly as long as
 * nothing outside `verify()` could call the merge — and `verify()` costs one
 * runner pass per row, which is why nobody ever did.
 */
export function mergeResolved(rows, merged) {
  /**
   * ⚠⚠ **Matched by IDENTITY, and a content key is what broke this.** Every row
   * in `merged` was built as `{ ...s }` from a row of `rows` and carries `of` as
   * a back-pointer to the row it came from — so there is nothing to look up and
   * nothing that can collide.
   *
   * ⛔⛔ The key here used to be `rel|from|to`, which carries no site. Four rows
   * describing four DIFFERENT copies of one duplicated line hashed to a single
   * entry, `new Map` kept the LAST, and all four were written back carrying that
   * one's line number. See `sitesOf` above for the four sites this record lost
   * that way, and for why the loss is invisible until the pass after it.
   */
  const byRow = new Map();
  for (const r of merged) if (r.of) byRow.set(r.of, r);
  return rows.map((r) => {
    const found = byRow.get(r);
    if (!found) return r;
    const { why, of: _of, ...rest } = found;
    /**
     * ⚠⚠ **`note` IS CARRIED FORWARD, and the first version of this dropped it.**
     * A run that confirmed every status also silently deleted the ARGUMENT behind
     * each of them — twenty-four equivalence proofs and every "left open because"
     * — from the one file that exists to hold them.
     *
     * ⛔ **The status is the cheap half.** Anyone can re-derive `open` by running
     * the mutant again; nobody can re-derive why a mutant cannot be killed
     * without doing the reasoning from scratch. **Rebuilding a record field by
     * field loses whatever the author forgot to list**, which is why this spreads
     * the row and overrides rather than enumerating.
     */
    const merged = { ...r, ...rest, status: rest.status ?? r.status, line: rest.line ?? r.line, ...(why ? { why } : {}) };
    /**
     * ⚠⚠ **`refusedBy` IS DROPPED WHEN THE ROW IS NO LONGER REFUSED**, and it was
     * not until 2026-09-03. The spread above carries every field forward — which
     * is deliberate and is what keeps `note` — but a row that has since been
     * KILLED kept naming the gate that used to refuse it. **Seven rows carried a
     * `refusedBy` they had outgrown**, one of them a `gone` row.
     * ⚠ This is the same spread's cost, in the opposite direction to the bug it
     * was written to fix: carrying everything forward preserves the arguments AND
     * the fields that have stopped being true.
     */
    if (merged.status !== "refused") delete merged.refusedBy;
    return merged;
  });
}

/**
 * ⚠⚠ **A STATUS THAT MOVES MUST NOT LEAVE ITS PROSE BEHIND.**
 *
 * ⛔⛔ **Measured on 2026-09-04, and this is why the function exists.** That
 * pass reclassified two rows `refused` → `closed`, and both came out of it
 * describing themselves wrongly: `common/fileDialogAccept.ts:202` sat `closed`
 * under a note reading *"⛔ REFUSED by `tsc` — NOT a survivor"*, and
 * `store/sheetStore.ts:1444` sat `closed` with **no note at all**, because the
 * reclassification dropped `refusedBy` and wrote nothing in its place. Both had
 * to be repaired by hand.
 *
 * ▶▶ **A row that explains the OPPOSITE of its own status is worse than one that
 * explains nothing, because it reads as settled.** `mergeResolved` carries the
 * note forward deliberately — the argument is the expensive half and rebuilding
 * the record field by field is what once deleted twenty-four equivalence proofs
 * — so the note cannot simply be dropped. It has to be MARKED.
 *
 * ⚠⚠ **The banner goes FIRST, and that ordering is the whole point.** This
 * repository has measured the alternative: a correction appended as a new block
 * left the file stating the falsehood first and it was read as current for
 * hours. The existing `refused` branch appends — `${prior}⛔ REFUSED by …` — so
 * running this afterwards is also what puts that one the right way round.
 *
 * ⚠ Positional: `mergeResolved` returns `rows.map(...)`, so `after[i]` is the
 * same row as `before[i]`. ⛔ Do not key this on content; see `sitesOf`.
 * ⚠ Nothing is added when the status did not move, so banners cannot accumulate
 * across passes on a stable row — a row that really has flipped twice earns two,
 * which is history rather than noise.
 */
export function restampChanged(before, after, stamp) {
  return after.map((row, i) => {
    const was = before[i]?.status;
    if (was === undefined || was === row.status) return row;
    const banner =
      `⚠⚠ RECLASSIFIED \`${was}\` → \`${row.status}\` by the \`--verify\` of ${stamp}.` +
      (row.note
        ? ` ⛔ EVERYTHING BELOW THIS LINE WAS WRITTEN WHILE IT WAS \`${was}\` and argues THAT classification — read it as history, not as a live one.`
        : ` ⚠ It carried no argument under either status, and still needs one.`);
    return { ...row, note: row.note ? `${banner}\n\n${row.note}` : banner };
  });
}

/**
 * Does a KILL verdict need a second run before it is believed?
 *
 * ## ⚠⚠ ONLY FOR A ROW THAT WAS NOT ALREADY CLOSED
 *
 * A flaky test that fails once reads as a kill, and a kill RETIRES a row — so a
 * single bad run silently removes a real survivor from the record. The re-trial
 * exists for that. ⚠ It is skipped for a row already `closed`, because there the
 * kill is the status quo: re-running every closed row would double the cost of a
 * `--verify` to confirm what the record already says.
 *
 * ⚠ A SURVIVED verdict is never re-tried. Survival is the conservative answer —
 * confirming it costs a run and cannot remove a row, only keep one.
 */
export function needsFlakyRecheck(row, survived) {
  return !survived && row.status !== "closed";
}

/**
 * What a re-verified row becomes.
 *
 * ## ⛔⛔ AN `equivalent` ROW THAT DIES IS THE INTERESTING CASE
 *
 * `equivalent` means somebody ARGUED this mutant cannot be killed. If the suite
 * now kills it, the argument is wrong — or the code moved under it — and that is
 * worth shouting about rather than quietly filing as another closed row. The
 * record's whole value is those arguments; one of them silently becoming false
 * is the thing a re-verify exists to find.
 *
 * ⚠ An `equivalent` row that still survives keeps its status, NOT `open`. It was
 * never open: somebody established it cannot be killed, and demoting it to open
 * would put it back in the queue of work to do.
 */
export function classifyVerified(row, survived) {
  if (row.status === "equivalent") {
    return survived
      ? { status: "equivalent", bucket: "open" }
      : { status: "closed", bucket: "closed", warn: "an EQUIVALENT mutant was KILLED — re-read the argument" };
  }
  return survived ? { status: row.status, bucket: "open" } : { status: "closed", bucket: "closed" };
}

/**
 * Split the surviving rows into the ones that are WORK and the ones that are not.
 *
 * ⚠⚠ The headline count is `unclaimed`, never `open.length`. An `equivalent` row
 * survives by design and is already argued; counting it as still-open inflates
 * every report with rows nobody should look at, and the number people act on is
 * the one that has to be true.
 */
export function splitOpen(open) {
  return {
    equiv: open.filter((r) => r.status === "equivalent"),
    unclaimed: open.filter((r) => r.status !== "equivalent"),
  };
}

/*
 * ── What the sweep PRINTS, as functions ───────────────────────────────────────────────────────
 *
 * ⛔ Owner's ruling: this tool's log text is pinned. The self-sweep of 2026-09-18 left seventeen
 * rows open here, and all but a handful were a `+ 1` in a log line that could become `+ 2` with
 * nothing noticing — a progress counter that skips, a line number one off. **A person acts on
 * these lines**: "3/40", ":312", "⚠ 2 NOT RUN". Extracted 2026-09-23 so `mutationSweepLog.test.ts`
 * can hold them.
 */

/** `n` is 0-based; a person counts from 1. */
export function progress(n, total, body) {
  return `${n + 1}/${total} ${body}`;
}

/** A file and a 0-based line index, as an editor shows it. */
export function siteRef(rel, index) {
  return `${rel}:${index + 1}`;
}

/** Which of several identical lines a row was taken to mean, and on what evidence. */
export function ambiguityNote(copies, row, index, by) {
  return (
    `   ⚠ ${copies} identical lines in ${row.rel}; taking :${index + 1} ` +
    (by === "occ" ? `by occ=${row.occ}` : `nearest the recorded :${row.line} — ⛔ NO \`occ\`, so this row cannot say which copy it means`)
  );
}

/** A SLICE's absolute range, 1-based and inclusive, so "did we run all of it" is readable. */
export function sliceLine(cut, total, taken) {
  return `SLICE ${cut.idx}/${cut.of} — mutants ${cut.start + 1}..${cut.end} of ${total} (${taken} in this slice)`;
}

/** One file's share of the cap — and a warning ONLY when some of its mutants did not run. */
export function capLine(rel, ran, all) {
  const missed = all - ran;
  return `  ${rel}: ${ran} of ${all}${missed > 0 ? `  ⚠ ${missed} NOT RUN — raise CAP to cover them` : ""}`;
}

/** The record's order: by status rank, then file, then line. */
export function recordOrder(a, b, rank) {
  return (rank[a.status] ?? 0) - (rank[b.status] ?? 0) || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : a.line - b.line);
}

async function verify(jsonPath, stamp) {
  await requireGreenBaseline(run);
  const recorded = JSON.parse(readFileSync(jsonPath, "utf8"));
  const rows = Array.isArray(recorded) ? recorded : recorded.survivors;
  console.log(`re-checking ${rows.length} recorded survivors against the current suite\n`);

  const open = [], closed = [], gone = [], refused = [];
  for (const [n, s] of rows.entries()) {
    const path = `${ROOT}/${s.rel}`;
    if (!existsSync(path)) { gone.push({ ...s, of: s, why: "file no longer exists" }); continue; }
    const lines = readFileSync(path, "utf8").split("\n");

    // ⚠ Locate by the TEXT of the line; use the recorded NUMBER only to break a
    // tie. A line number is the one thing in this repository guaranteed to rot,
    // and commits since have moved several of these — but a file can hold the
    // same expression twice, and content alone cannot then say which was meant.
    //
    // ⚠⚠ **Six of the first seventy-one were duplicated lines**, and reporting
    // them as "no longer present" would have quietly retired them. `pdf.ts`
    // decides bold at `>= 600` in TWO places — the standard-14 path and the
    // embedded-face path — so the twin matters: a test that kills one reads
    // exactly like a test that killed both.
    const hits = sitesOf(lines, s.from);
    const at0 = resolveSite(hits, s);
    if (at0.kind === "gone") {
      gone.push({ ...s, of: s, why: at0.why });
      console.log(progress(n, rows.length, `GONE      ${s.rel}  ${s.from.slice(0, 60)}`));
      continue;
    }
    const { index, by } = at0;
    if (at0.ambiguous) {
      console.log(ambiguityNote(hits.length, s, index, by));
    }
    const line = lines[index];
    const mutated = line.replace(line.trim(), s.to);
    let survived = (await trial(s.rel, index, mutated)).survived;
    /**
     * ⛔⛔ **A FLAKY TEST READS AS A KILL, AND THE KILL IS THE OPTIMISTIC
     * DIRECTION.** `trial` cannot tell a mutant that was CAUGHT from an unrelated
     * test that happened to fail on that pass — both name a test. A false kill
     * silently turns a gap into recorded coverage.
     * ⚠ Since 2026-09-07 `trial` no longer reports "killed" for ANY non-zero exit:
     * a kill must name a test (see `runVerdict`), so an OOM or a timeout is
     * INDETERMINATE and already reads as SURVIVED. **This re-run is what remains
     * for the case a kill IS named and is nonetheless flaky**, which no output
     * inspection can see.
     *
     * ⚠⚠ **Measured on 2026-09-03**: the full pass recorded
     * `keys/defaults.ts:148` as `closed`; re-applying that mutant twice
     * afterwards showed the runner does NOT kill it, and the gate refuses it.
     * **One false kill in 517 rows** — and the previous full pass had one too, at
     * `:125`, which this pass corrected.
     *
     * ▶▶ **So a kill is re-run ONCE before it is believed — but only when it is an
     * IMPROVEMENT**, i.e. the row was not already `closed`. Confirming every kill
     * would double the cost of the 400+ rows that are legitimately closed and buy
     * nothing; confirming only the handful that CHANGE catches exactly this class
     * for two extra runs a pass. ⚠ A row that fails to confirm is treated as
     * surviving, which is the conservative reading.
     */
    if (needsFlakyRecheck(s, survived)) {
      const again = await trial(s.rel, index, mutated);
      if (again.survived) {
        console.log(`   ⚠⚠ ${siteRef(s.rel, index)} read as KILLED then SURVIVED on re-run — a flaky test, not a kill. Taking SURVIVED.`);
        survived = true;
      }
    }
    // ⚠⚠ Stamp the SITE, not just the line. A row that arrives without `occ`
    // leaves with one, so the next pass can say which copy it was about.
    // ⚠ `of` is the back-pointer the merge matches on; `writeRecord` never sees it.
    const at = { ...s, of: s, line: at0.line, occ: at0.occ };

    /**
     * ⚠⚠ **A ROW THAT SURVIVES THE RUNNER STILL HAS TO CLEAR THE GATES.** The
     * sweep runs the test runner alone; `npm test` puts four `--check` gates and
     * `tsc` in front of it, and a mutant any of them refuses is not a gap in the
     * fixtures — it is a change `npm test` already catches.
     * ⛔ Without this, `--verify` would re-admit exactly the false survivors the
     * sweep's own filter removes, one full pass after they were removed. That is
     * not hypothetical: `conductor/actions.ts:2730` — prose inside a
     * `description:` string, which renders into `COMMAND_REGISTER.html` — got
     * into the record that way.
     * ⚠ Only SURVIVORS are gated. A killed mutant is killed, and paying for the
     * gates on it would be paying for nothing.
     */
    if (survived) {
      const refusedBy = await gateRefusal(s.rel, index, mutated);
      if (refusedBy) {
        /**
         * ⚠⚠ **RECLASSIFIED, NEVER DROPPED — and the first version of this DID
         * drop it.** Every one of the first five rows a gate refused was an
         * `equivalent` carrying a written argument, one of them 883 characters
         * of reasoning. Deleting the row deletes the reasoning, which is the
         * failure this file's `note`-carrying block already records making once:
         * **the status is the cheap half.**
         * ⛔ And by this file's own rule — *"a closed row is KEPT, never deleted;
         * it is the only thing that stops the next sweep re-deriving a mutant
         * somebody already killed"* — a refused row is exactly what stops the
         * next session spending an afternoon classifying a mutant `npm test`
         * already refuses.
         */
        const prior = at.note ? `${at.note}\n\n` : "";
        refused.push({
          ...at,
          status: "refused",
          refusedBy,
          note:
            `${prior}⛔ REFUSED by \`${refusedBy}\` — this is NOT a survivor and never was. ` +
            `The bare test runner stays green, but \`npm test\` runs this gate in front of it and goes RED, ` +
            `so the mutant describes a change the suite DOES catch. ` +
            `⚠ Kept rather than deleted so the next sweep does not re-derive it and the next session does not re-classify it. ` +
            `⚠ Any argument above this line was written about a mutant that cannot reach the product — read it as history, not as a live classification.`,
        });
        console.log(progress(n, rows.length, `⛔ REFUSED   ${siteRef(s.rel, index)} by \`${refusedBy}\` — npm test catches it, so it is NOT a survivor`));
        continue;
      }
    }

    /**
     * ⚠⚠ **AN `equivalent` ROW STAYS `equivalent` WHEN IT SURVIVES.** It is not
     * an open survivor: somebody proved it cannot change what the code writes
     * and wrote the argument down. Re-listing it as open every run is how a
     * classified fact decays back into folklore.
     *
     * ⛔ But an equivalent that DIES is worth shouting about — either the
     * classification was wrong or the code moved under it — so it is reported
     * rather than quietly reclassified.
     */
    const verdictOf = classifyVerified(s, survived);
    at.status = verdictOf.status;
    /*
     * ⚠⚠ A LOOKUP, NOT A COMPARISON. This was `verdictOf.bucket === "open" ? open
     * : closed`, and the sweep found the `===` invertible — every open row filed
     * closed and every closed row filed open, with the summary still adding up.
     * ▶ The site is GONE rather than guarded: there is nothing here to mutate, and
     * a bucket `classifyVerified` has never heard of now throws instead of being
     * silently routed to whichever side the ternary fell.
     */
    const buckets = { open, closed };
    const bucket = buckets[verdictOf.bucket];
    if (!bucket) throw new Error(`classifyVerified returned an unknown bucket: ${JSON.stringify(verdictOf.bucket)}`);
    bucket.push(at);
    if (verdictOf.warn) console.log(`   ⛔⛔ ${verdictOf.warn} at ${siteRef(s.rel, index)}`);
    const label = verifyLabel(s.status, survived);
    console.log(progress(n, rows.length, `${label}  ${siteRef(s.rel, index)}  ${s.from.slice(0, 60)}`));
  }

  const { equiv, unclaimed } = splitOpen(open);
  console.log(`\n=== ${unclaimed.length} STILL OPEN, ${equiv.length} equivalent, ${closed.length} closed, ${gone.length} no longer locatable, ${refused.length} refused by a gate ===`);
  for (const s of unclaimed) console.log(`${s.rel}:${s.line}\n    was: ${s.from}\n    now: ${s.to}`);
  if (gone.length) {
    console.log(`\n--- no longer locatable ---`);
    for (const s of gone) console.log(`${s.rel} (was :${s.line}) — ${s.why}\n    ${s.from}`);
  }
  if (refused.length) {
    console.log(`\n--- ${refused.length} REFUSED by an \`npm test\` gate — RECLASSIFIED \`refused\`, they were never survivors ---`);
    for (const s of refused) console.log(`${s.rel}:${s.line}  [${s.refusedBy}]\n    ${s.from}`);
  }

  /**
   * ⚠⚠ **The record is rewritten IN PLACE**, statuses and line numbers refreshed,
   * rather than dropped beside it as a second file. A survivor list and a
   * verification of that list living in two places is how "29 unclaimed" came to
   * stand in three documents while the true figure was 41 — a tally beside a
   * list, which this repository has now got wrong four separate times.
   *
   * ⚠ A `closed` row is KEPT, never deleted. It is the only thing that stops the
   * next sweep re-deriving a mutant somebody already killed, and it is what would
   * show a kill REGRESSING — which is why `--verify` re-runs closed rows too.
   */
  if (!stamp) {
    console.log(`\n⚠ not written back — pass --stamp <YYYY-MM-DD> to update ${jsonPath}`);
    return;
  }
  const merged = [...open.map((r) => ({ ...r, status: r.status ?? "open" })), ...closed.map((r) => ({ ...r, status: "closed" })), ...gone, ...refused];
  /**
   * ⚠⚠ **Matched by IDENTITY, and a content key is what broke this.** Every row
   * in `merged` was built as `{ ...s }` from a row of `rows`, so the row it came
   * from is known exactly — there is nothing to look up and nothing to collide.
   *
   * ⛔⛔ The previous key was `rel|from|to`, which carries no site. Four rows for
   * the same duplicated line hashed to one entry, `new Map` kept the LAST, and
   * all four were written back with that one's line number. See `sitesOf` above
   * for the four that this record actually lost.
   */
  const next = mergeResolved(rows, merged);
  /**
   * ⚠⚠ **A ROW WHOSE LINE IS GONE GETS ITS OWN STATUS, AND IT DID NOT UNTIL
   * 2026-09-01.** It kept whatever it had — usually `closed` — and was left OUT
   * of the header's arithmetic, so the summary read `175 closed` over a file
   * holding `180`. **A tally beside a list, in the file that IS the list**, and
   * inside the instrument this repository built to stop exactly that. Found by
   * adding the numbers in the header it had just written.
   *
   * ⚠ `gone` is not a failure and not a kill. It means the code the mutant
   * described has CHANGED — five of these are lines this session rewrote — so
   * the old verdict is neither confirmed nor refuted, and saying so is the only
   * honest option. ⛔ The rows are KEPT: a deleted row is a mutant the next
   * sweep re-derives from scratch.
   */
  for (const r of next) if (r.why) r.status = "gone";
  /**
   * ⚠ AFTER the `gone` restatement above, so a row that became `gone` this pass
   * is marked too — that is a status change like any other, and the argument
   * beside it was written about a line that no longer exists.
   */
  const stamped = restampChanged(rows, next, stamp);
  /**
   * ⚠⚠ **`unmounted` IS A FOURTH THING AND IT IS NOT `equivalent`.** An
   * equivalent mutant cannot change what the code writes; an unmounted one
   * changes it freely and **no test ever loads the module**, so the suite has
   * nothing to notice. Filing sweep thirteen's React rows as `equivalent` would
   * have put eleven behaviour changes into the one figure this record exists to
   * keep honest.
   *
   * ⛔ **They are not `open` either**, and that distinction is the useful half:
   * an open row is a test somebody should write, and these are ONE decision —
   * whether this suite mounts React at all — wearing the costume of 1,065.
   */
  const rank = { open: 0, equivalent: 1, unmounted: 2, closed: 3, gone: 4 };
  stamped.sort((a, b) => recordOrder(a, b, rank));
  // ⚠ Carried through, or `--verify` would drop it. That silent loss was the original defect.
  writeRecord(jsonPath, stamp, stamped, recorded.sweptClean);
}

/**
 * Write the record, and **refuse to write a header that disagrees with the
 * rows**.
 *
 * ⚠⚠ **The header used to be built from the working arrays and the rows from a
 * different merge, so the two could differ — and did, by five.** Counting the
 * rows themselves is the only version that cannot drift, and the assertion below
 * is what makes that a guarantee rather than a habit.
 */
/**
 * ⛔⛔ **`sweptClean` — THE ONE FACT THIS RECORD COULD NOT HOLD, AND THE REASON IT COULD NOT.**
 *
 * A killed mutant leaves no row, so a file swept to ZERO survivors ends up carrying nothing — and
 * the coverage remainder is computed as *"files carrying no rows"*. **A fully covered file is
 * therefore indistinguishable from one nobody has ever touched**, and gets swept again. Measured
 * 2026-09-09: `src/sync/diff.ts` was chosen for a sweep BECAUSE it looked untouched, and came back
 * 12 mutants / 12 killed / 0 survivors. Every remainder figure this record has quoted —
 * `102/819 → 94/766 → 92/736 → 90/718` — is biased upwards for exactly this reason.
 *
 * ⚠⚠ **AND THE OLD `writeRecord` WAS WHY IT COULD NOT SIMPLY BE WRITTEN DOWN.** It rebuilt the file
 * as `{ verified, ...tally, survivors }` from scratch, so **any key added to the record by hand was
 * DESTROYED by the next `--recount` or `--verify`** — silently, and only on the next run, which is
 * the worst shape for a data loss. It is threaded through explicitly here so that cannot happen
 * again, and `src/mutationSweepKill.test.ts` asserts the round trip.
 *
 * ⚠ It is a MAP of `rel → the date that file was swept clean`, never a bare list: *when* is the
 * whole value. A file swept clean in August and edited since is not covered ground any more, and a
 * list could not say so.
 */
function writeRecord(jsonPath, stamp, next, sweptClean = undefined) {
  /**
   * ⚠ `unreachable` is NOT `equivalent`, and this file's own prose has always
   * distinguished them: an equivalent mutant cannot change what the code writes;
   * an unreachable one WOULD compute differently, on an input that cannot arrive
   * here. **The second kind is defensive code that should stay.**
   * ⚠ It is also not `unmounted`, which names ONE open decision — whether this
   * suite gets a DOM.
   * ⚠⚠ **THIS SENTENCE USED TO SAY "whose rows are all `ui/*.tsx`", AND SWEEP
   * TWENTY-FIVE MADE THAT FALSE.** `store/sheetStore.ts:2858` is `unmounted` and
   * is not a React component: `openFile`'s guard is reachable and WRONG under
   * its mutant — `platform/file.ts`'s web branch returns `json: true` together
   * with a `path` — but `files.open()` builds an `<input type="file">`, so no
   * unit test can reach it. **It is the same one decision from a different
   * direction, which is why it is filed here rather than as `open`.** ⛔ Edited
   * in place rather than corrected in an appended note: this repository has
   * measured that appending leaves the file stating the falsehood first.
   */
  /**
   * ⛔⛔ **THIS GUARD USED TO BE UNREACHABLE, AND ITS OWN ERROR MESSAGE NAMED THE CASE IT COULD NOT
   * CATCH.** It read:
   *
   *     for (const r of next) tally[r.status] = (tally[r.status] ?? 0) + 1;
   *     if (Object.values(tally).reduce((a, b) => a + b, 0) !== next.length)
   *       throw new Error(`… an unknown status is in the record`);
   *
   * The tally is built BY COUNTING THE ROWS, and `tally[r.status] = …` CREATES the key for a status
   * it has never heard of — so the sum was `next.length` on every possible input and **the throw
   * was dead code**. Measured 2026-09-09: a row with `status: "notAStatus"` recounted with exit 0
   * and wrote `"notAStatus": 1` into the header as a new top-level field.
   *
   * ▶▶ **A guard that cannot fail is the defect class this instrument exists to find**, and there
   * was one inside the instrument's own writer. It is now a real check against the known set, and
   * `src/mutationRecordShape.test.ts` drives an unknown status through the CLI to prove it fires.
   * ⚠ The old sum check is GONE rather than kept beside this one: it was a tautology, and leaving
   * it would suggest two independent checks where there is one.
   */
  const STATUSES = ["open", "equivalent", "unmounted", "unreachable", "closed", "gone", "refused"];
  const unknown = [...new Set(next.map((r) => r.status).filter((st) => !STATUSES.includes(st)))];
  if (unknown.length > 0) {
    throw new Error(
      `unknown status in the record: ${unknown.map((u) => JSON.stringify(u)).join(", ")} — ` +
        `the header counts only ${STATUSES.join(", ")}, so an unrecognised one would be written as a ` +
        `header field of its own and counted by nothing`,
    );
  }
  const tally = { open: 0, equivalent: 0, unmounted: 0, unreachable: 0, closed: 0, gone: 0, refused: 0 };
  for (const r of next) tally[r.status] += 1;
  const head = { verified: stamp, ...tally };
  // ⚠ Only when non-empty, so a record that has never recorded one is unchanged byte for byte.
  if (sweptClean && Object.keys(sweptClean).length > 0) head.sweptClean = sweptClean;
  /**
   * ⛔⛔ **CARRY FORWARD EVERY KEY THIS WRITER DOES NOT OWN.**
   *
   * The header used to be built from a FIXED key set and written over whatever
   * was there, so any top-level field the record had grown that this function
   * had never heard of was **deleted without a word** — by a command whose whole
   * promise is that it *"recomputes the header from the rows, running nothing"*.
   *
   * ⚠ Measured 2026-09-17: `--recount` silently dropped `sweptCleanNote`, the
   * paragraph recording WHY `sweptClean` was emptied nine days after a red
   * baseline had voided all four of its entries. The counts it printed were all
   * correct. Nothing in the output mentioned the loss, and `git diff` was the
   * only thing that would ever have shown it.
   *
   * ▶ The asymmetry is the point: a wrong COUNT is loud, because the next tool
   * that reads the record disagrees with it. A deleted EXPLANATION is silent —
   * the file stays valid, every consumer keeps working, and the only casualty is
   * the reason somebody wrote down for whoever came next.
   */
  const existing = existsSync(jsonPath) ? JSON.parse(readFileSync(jsonPath, "utf8")) : {};
  const owned = new Set(["verified", ...Object.keys(tally), "sweptClean", "survivors"]);
  const carried = Object.fromEntries(Object.entries(existing).filter(([k]) => !owned.has(k)));
  writeFileSync(jsonPath, JSON.stringify({ ...head, ...carried, survivors: next }, null, 2) + "\n");
  // ⚠ SAID OUT LOUD, not merely preserved. A field this writer does not understand
  // surviving silently is how the deletion went unnoticed in the first place; the
  // next person to add one should see it named.
  const notice = carriedNotice(carried);
  if (notice) console.log(notice);
  console.log(
    /**
     * ⚠⚠ **Every status the tally holds, printed from the tally itself.** This
     * line used to name six of the seven by hand and omit `unreachable`, so it
     * read `516` beside `517 rows` — a tally beside a list, in the function that
     * `throw`s to stop exactly that, three lines below the throw.
     */
    `\nrewrote ${jsonPath} — ` +
    Object.entries(tally).map(([k, v]) => `${v} ${k}`).join(", ") +
    `, verified ${stamp} (${next.length} rows)`,
  );
}

/**
 * Recompute the header from the rows, running nothing.
 *
 * ⚠ Exists because a CLASSIFICATION is a person's judgement — the tool measures
 * whether a mutant survives and cannot decide whether it is *equivalent* — so
 * editing a status by hand is a legitimate act, and re-running 211 mutants to
 * make the header agree afterwards is not. ⛔ It does NOT re-measure anything
 * and deliberately leaves `verified` alone: the stamp says when the mutants were
 * last RUN, and a recount does not run them.
 */
function recount(jsonPath) {
  const record = JSON.parse(readFileSync(jsonPath, "utf8"));
  writeRecord(jsonPath, record.verified, record.survivors, record.sweptClean);
}

/**
 * The closing banner — and whether it may be read as THE FILE'S SCORE.
 *
 * ## ⛔⛔ THE LINE READ AS A RESULT WHEN IT WAS A SAMPLE, AND IT COST A DAY
 *
 * It used to be `=== ${survivors} SURVIVORS of ${chosen.length} ===` with nothing
 * else on it. `CAP` defaults to **45**, so sweeping a 103-mutant file printed
 * *"24 SURVIVORS of 45"* — true, and indistinguishable in every way that matters
 * from a file with 45 mutants that was swept end to end.
 *
 * ⚠ The truncation WAS announced: `⚠ 58 NOT RUN — raise CAP to cover them` sits
 * on the per-file line, ~50 lines and several minutes of output earlier.
 * **Measured 2026-09-18: I read the banner, missed the warning, and was one step
 * from filing 24 survivors as this file's result.** A warning that only works if
 * the reader scrolls back past the part they were waiting for is a warning that
 * has been designed around.
 *
 * ▶ So the number that could be misread now carries its own refutation, on the
 * same line, in the place the eye stops. ⚠ `plan.md` invariant 8 calls silent
 * truncation out by name; this is the same rule applied to a line that was not
 * silent, only quiet.
 *
 * ⚠⚠ A `SLICE` is ALWAYS partial even when its own chunk ran whole: `generated`
 * has already been narrowed to the slice by then, so `run === generated` is true
 * and means nothing about the file. It is passed in separately for that reason.
 */
export function sweepBanner({ survivors, run, generated, slice = null }) {
  const partial = run < generated || slice !== null;
  if (!partial) return `\n=== ${survivors} SURVIVORS of ${run} — every mutant ran ===`;
  /*
   * ⚠ NO RATIO FOR A SLICE. `generated` is the slice, so `run/generated` is 100%
   * whenever the chunk finished — a percentage that is arithmetically true and
   * says the opposite of what it appears to. The slice is named instead, and the
   * whole-file total is deliberately NOT guessed at from here.
   */
  if (slice !== null) {
    return `\n=== ${survivors} SURVIVORS in SLICE ${slice} — ⛔ ONE CHUNK, NOT THIS FILE'S SCORE (${run} mutants ran) ===`;
  }
  const missed = generated - run;
  const pct = Math.round((run / Math.max(1, generated)) * 100);
  return (
    `\n=== ${survivors} SURVIVORS of ${run} RUN — ⛔ A SAMPLE, NOT THIS FILE'S SCORE: ` +
    `${run} of ${generated} mutants (${pct}%), ${missed} NOT RUN, raise CAP to ${generated} to cover them ===`
  );
}

/**
 * The lines to print when a trial could not be judged — empty for every other run.
 *
 * ## ⛔⛔ THIS IS THE LINE THE EIGHT-DAY BLINDNESS NEEDED AND DID NOT HAVE
 *
 * An INDETERMINATE run is one where the runner fell over **naming no test**, and
 * for eight days that was indistinguishable from a kill in the log and in the
 * record. The guard `r.verdict === "INDETERMINATE"` survived the 2026-09-18
 * self-sweep as `!==`: inverted, the warning fires on every ORDINARY trial and
 * stays silent on the one run that needed it.
 *
 * ⚠⚠ That is worse than deleting it. A warning on every line is noise a reader
 * learns to skip in about four trials, so the mutant does not merely lose the
 * signal — it trains the reader to ignore the place the signal appears.
 *
 * ⚠ Returned rather than printed so it can be tested at all: the caller runs the
 * whole suite, and nothing in the repository can reach a decision inside it.
 */
export function indeterminateReport(r) {
  if (r.verdict !== "INDETERMINATE") return [];
  const out = [
    `   ⚠⚠ INDETERMINATE RUN (${r.reason}) — runner exit ${r.signal ?? r.status} NAMING NO TEST. NOT a kill; taking SURVIVED.`,
  ];
  if (r.runnerWrapperNotOk?.length) {
    out.push(`      only the runner's own file-level \`not ok\`: ${r.runnerWrapperNotOk.slice(0, 3).join(", ")}`);
  }
  /* ⚠ The LAST eight lines — a runner that died says why at the end, not the top. */
  for (const l of (r.out ?? "").trimEnd().split("\n").slice(-8)) out.push(`      │ ${l}`);
  return out;
}

/**
 * Where a recorded row lands in the file as it stands now — gone, or a site.
 *
 * ## ⛔⛔ EXTRACTED 2026-09-18 BECAUSE THREE MUTANTS LIVED HERE AND NONE COULD BE REACHED
 *
 * `verify()` is an async function that runs the suite once per row, so nothing in
 * the repository can call it and every decision inside it was unreachable by any
 * test. The self-sweep found `hits.length === 0` invertible, `hits.length > 1`
 * weakenable to `>= 1`, and — the one that actually writes — `line: index + 1`
 * shiftable to `+ 2`.
 *
 * ⚠⚠ **`line: index + 1` IS WHAT GOES INTO THE RECORD.** Shift it and `--verify`
 * files every row it re-tested one line off; the next run's nearest-wins then
 * chases the wrong site, and the record looks complete throughout.
 *
 * ⚠ `gone` is not an error. A line that is no longer present usually means the
 * code was fixed, and retiring the row is the right outcome — but inverting the
 * test retires every row whose line SURVIVES and keeps the ones that are really
 * gone, which reads identically in the summary.
 */
export function resolveSite(sites, row) {
  if (sites.length === 0) return { kind: "gone", why: "line no longer present" };
  const { index, by } = pickSite(sites, row);
  return {
    kind: "site",
    index,
    by,
    /* ⚠ 0-based index → 1-based line, the same conversion `pickSite` compares on. */
    line: index + 1,
    occ: sites.indexOf(index),
    /* ⚠ AMBIGUOUS means "more than one copy of this line", not "more than none" —
     * `>= 1` warns on every row, and a warning that fires always is not one. */
    ambiguous: sites.length > 1,
  };
}

/**
 * The label a verified row prints — four outcomes from two booleans.
 *
 * ⚠⚠ An `equivalent` row that DIES is the interesting one: either the argument
 * was wrong or the code moved under it. It must not read the same as an ordinary
 * close, which is what `s.status === "equivalent"` inverted makes it do.
 */
export function verifyLabel(status, survived) {
  if (status === "equivalent") return survived ? "equivalent" : "KILLED    ";
  return survived ? "STILL OPEN" : "closed    ";
}

/**
 * Every mutant a file yields — the generator, lifted out of `sweep()`.
 *
 * ## ⛔⛔ EXTRACTED 2026-09-18: TEN SURVIVORS LIVED IN HERE AND NOTHING COULD CALL IT
 *
 * This loop decides **what a mutant IS and what line it claims to be at**, and it
 * sat inside an async function that runs the whole test suite once per mutant — so
 * no test could reach it, and `coverage-remainder.mjs` had to RESTATE the
 * type-declaration skip rather than import it, which its own comment calls "the one
 * place this file can drift from the sweep".
 *
 * ⚠⚠ `line: i + 1` IS THE LINE EVERY RECORDED ROW CARRIES. As `i + 2` the whole
 * record is one line off from birth — and unlike the write-back's copy of this
 * defect, there is no earlier correct value to disagree with it.
 *
 * ⚠ The type skip is four decisions, all of them invertible and none of them
 * observable in the mutant count alone: where a declaration STARTS, whether we are
 * inside one, how braces move the depth, and where it ENDS.
 */
export function generateMutants(rel, lines) {
  const mutants = [];
    let typeDepth = null;
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (typeDepth === null && /^(export\s+)?(type|interface)\b/.test(trimmed)) typeDepth = 0;
      if (typeDepth !== null) {
        for (const ch of lines[i]) {
          if (ch === "{") typeDepth++;
          else if (ch === "}") typeDepth--;
        }
        // A declaration ends at `;` outside braces, or at the `}` that closes it.
        if (typeDepth <= 0 && (/;\s*$/.test(trimmed) || /^\}/.test(trimmed))) typeDepth = null;
        continue;
      }
      if (!isCode(lines[i])) continue;
      for (const [re, to] of OPS) {
        /**
         * ⚠⚠ **ONE OCCURRENCE AT A TIME — and until 2026-09-02 this was not true.**
         * The line here was `lines[i].replace(re, to)` with a `/g` regex, and
         * `String.replace` with `/g` replaces EVERY occurrence. So a line carrying
         * an operator twice produced ONE mutant with BOTH changed, while the
         * comment above it said *"the FIRST occurrence only"* and this file's
         * header promised *"one small, type-preserving change at a time"*.
         *
         * ⛔ **It made a KILL weaker evidence than it read as**: a test that
         * caught only one of the two changed positions killed the compound mutant
         * and left the other position unguarded, indistinguishable from a mutant
         * that was genuinely covered. (A compound SURVIVOR was still sound — a
         * larger change went unnoticed — so nothing recorded is retracted.)
         * ⚠ It also UNDERCOUNTED: two occurrences yielded one mutant, so a line
         * like `a === x && b === y && c === z` was measured once and reported as
         * covered once. **27 of the 290 rows recorded before this date are
         * compound**; they keep their `from`/`to` and stay re-verifiable, because
         * `--verify` re-applies the recorded `to` verbatim and never regenerates.
         *
         * ⚠ Every OPS replacement is a LITERAL string — no capture groups — so
         * splicing at the match index is exact.
         */
        for (const m of [...lines[i].matchAll(re)]) {
          const mutatedLine = lines[i].slice(0, m.index) + to + lines[i].slice(m.index + m[0].length);
          if (mutatedLine === lines[i]) continue;
          mutants.push({ rel, line: i + 1, from: lines[i].trim(), to: mutatedLine.trim(), i, mutatedLine });
        }
      }
    }
  return mutants;
}

/**
 * `SLICE=i/n` → the half-open range of the mutant list that chunk covers.
 *
 * ⛔⛔ SLICE EXISTS SO A LONG SWEEP CAN BE TAKEN IN PIECES THAT TOGETHER COVER
 * EVERYTHING EXACTLY ONCE, and every one of its guards survived the 2026-09-18
 * self-sweep. `idx < 1 || of < 1 || idx > of` is three separate refusals on one
 * line, and `(idx - 1) * total / of` is the arithmetic that makes consecutive
 * slices ABUT rather than overlap or leave a hole.
 *
 * ⚠⚠ A hole is the dangerous failure and it is silent: four slices that skip a
 * band of mutants print four confident ranges and between them report a file as
 * swept. ⚠ `idx > of` as `>=` refuses the LAST slice — `4/4` — so a partition run
 * as four commands quietly covers three quarters.
 *
 * ⚠ Returns the error rather than exiting, so it can be tested at all.
 */
export function sliceRange(spec, total) {
  const m = /^(\d+)\/(\d+)$/.exec(String(spec ?? "").trim());
  if (!m) return { error: `SLICE must look like 2/4, got "${spec}"` };
  const idx = Number(m[1]), of = Number(m[2]);
  if (idx < 1 || of < 1 || idx > of) return { error: `SLICE ${spec} is out of range` };
  return { idx, of, start: Math.floor(((idx - 1) * total) / of), end: Math.floor((idx * total) / of) };
}

/**
 * How many mutants each named file gets out of `CAP` — largest remainder.
 *
 * ## ⛔⛔ THIS IS `plan.md` INVARIANT 8's GROUND, INSIDE THE INSTRUMENT
 *
 * `budget = Math.min(CAP, mutants.length)` survived as `Math.max`, which spends a
 * budget LARGER than the pool — every file gets its whole list, `CAP` stops
 * meaning anything, and a run the operator capped deliberately runs to completion
 * without saying so. ⚠ The opposite of truncation, equally silent, and it reads as
 * obedience.
 *
 * ⚠⚠ `q: Math.min(all.length, …)` as `Math.max` hands a file MORE trials than it
 * has mutants, and `takeEvenly` then pushes `undefined` into the run list.
 *
 * ▶ The refill loop matters for the reason its comment gives: a budget must not be
 * quietly UNDER-spent either. `p.q < p.all.length` as `<=` hands a file one more
 * than it has; `left === before` as `!==` turns the no-progress break into an
 * immediate one, so the refill never runs and the budget is silently short.
 */
export function allocate(entries, cap, poolSize) {
  const budget = Math.min(cap, poolSize);
  const parts = entries.map(([rel, all]) => {
    const exact = (all.length / poolSize) * budget;
    return { rel, all, exact, q: Math.min(all.length, Math.floor(exact)) };
  });
  let left = budget - parts.reduce((s, p) => s + p.q, 0);
  const byRemainder = [...parts].sort((a, b) => b.exact - b.q - (a.exact - a.q));
  while (left > 0) {
    const before = left;
    for (const p of byRemainder) {
      if (left <= 0) break;
      if (p.q < p.all.length) { p.q++; left--; }
    }
    // ⚠ Nobody could take another — every file is full. Without this the loop spins.
    if (left === before) break;
  }
  return parts;
}

/**
 * `q` mutants spread evenly across a file's list, rather than its first `q`.
 *
 * ⛔⛔ THE DEFECT THIS REPLACED TOOK A PREFIX AND CALLED IT A SAMPLE — sweeping two
 * files ran all of the first and nine of the second's twenty-six, and said only
 * "generated 77 mutants, running 60".
 *
 * ⚠ `Math.max(1, p.q)` guards a DIVISION: at `q === 0` the stride would be
 * Infinity. As `Math.min(1, p.q)` the stride becomes `all.length` for every file,
 * so `k * stride` runs off the end and the run list fills with `undefined`.
 */
export function takeEvenly(p) {
  const stride = p.all.length / Math.max(1, p.q);
  const out = [];
  for (let k = 0; k < p.q; k++) out.push(p.all[Math.floor(k * stride)]);
  return out;
}

/**
 * The files that came back with NOTHING — and may be recorded as swept clean.
 *
 * ## ⛔⛔ THIS FUNCTION CAN WRITE THE VERY BIAS `coverage-remainder.mjs` EXISTS TO REMOVE
 *
 * A killed mutant leaves NO ROW, so a file swept to zero survivors carries nothing
 * and is indistinguishable from untouched ground — which is why `sweptClean`
 * exists. This is what proposes entries for it, and the 2026-09-18 self-sweep
 * found all four of its decisions invertible.
 *
 * ⚠⚠ **`p.q === p.all.length` IS THE ONE THAT MATTERS.** Inverted, the tool
 * proposes as *swept clean* precisely the files that did **NOT** run all their
 * mutants — a file sampled at 44% offered as fully covered, in the record every
 * coverage claim in this repository rests on. ⛔ That is not a wrong number; it is
 * the wrong number in the one place designed to stop it.
 *
 * ⚠ The three `&&`/`===` around it are the qualifications: a file with a survivor
 * is not clean, a file with a gate-refused mutant is not clean, and `||` in place
 * of either makes one qualification enough on its own.
 *
 * ⚠ Extracted 2026-09-18 — it lived inside `sweep()`, which runs the whole suite
 * once per mutant, so nothing could call it.
 */
export function sweptCleanFiles(rels, parts, survivors, refused) {
  const ranAll = new Set(parts.filter((p) => p.q === p.all.length).map((p) => p.rel));
  return rels.filter(
    (rel) => ranAll.has(rel) && !survivors.some((m) => m.rel === rel) && !refused.some((m) => m.rel === rel),
  );
}

/**
 * What the command line asked for — `{ command, … }` or `{ error }`.
 *
 * ## ⛔⛔ FIVE SURVIVORS LIVED IN THE DISPATCH, AND ONE OF THEM PICKS THE WRONG DATE
 *
 * `argv[0] === "--recount"` inverted runs `--recount` for EVERY OTHER invocation
 * and sweeps when you asked to recount — loud, and caught in a second. The quiet
 * one is `argv[i + 1]`: as `i + 2` `--stamp` reads the argument AFTER the date,
 * so `--verify rec.json --stamp 2026-09-18` stamps the record `undefined`, and
 * `--stamp 2026-09-18 extra` stamps it `extra`.
 *
 * ⚠⚠ The stamp says WHEN THE MUTANTS WERE LAST RUN. A record stamped from the
 * wrong argument is not a formatting slip — it is the field every later session
 * uses to decide whether a coverage claim is still worth anything.
 *
 * ⚠ `i === -1` as `!==` inverts the sentinel: present means absent. The date is
 * passed in and never taken from the clock, precisely so that a session which
 * forgets to pass one gets NO stamp rather than a wrong one — and the mutant
 * turns that into a wrong one.
 *
 * ⚠ Extracted 2026-09-18: the dispatch ran at import time, so no test could reach
 * it without running the tool.
 */
export function parseArgv(argv) {
  const usage = "usage: mutation-sweep.mjs [--test <spec.ts>...] <file.ts...>   |   --verify <survivors.json>   |   --recount <survivors.json>";
  if (argv.length === 0) return { error: usage };
  if (argv[0] === "--recount") {
    if (!argv[1]) return { error: "usage: mutation-sweep.mjs --recount <survivors.json>" };
    return { command: "recount", path: argv[1] };
  }
  if (argv[0] === "--verify") {
    if (!argv[1]) return { error: "usage: mutation-sweep.mjs --verify <survivors.json> [--stamp YYYY-MM-DD]" };
    const i = argv.indexOf("--stamp");
    return { command: "verify", path: argv[1], stamp: i === -1 ? null : argv[i + 1] ?? null };
  }
  const testSpecs = [];
  const targets = [];
  let skipGates = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--test") {
      const next = argv[i + 1];
      if (!next) return { error: "missing path after --test" };
      testSpecs.push(next);
      i++;
    } else if (argv[i] === "--skip-gates") {
      skipGates = true;
    } else {
      targets.push(argv[i]);
    }
  }
  if (targets.length === 0) return { error: usage };
  if (skipGates && !testSpecs.length) return { error: "--skip-gates is only valid alongside --test" };
  return { command: "sweep", targets, ...(testSpecs.length ? { testSpecs } : {}), ...(skipGates ? { skipGates } : {}) };
}

async function sweep(targets, testSpecs = [], skipGates = false) {
  if (testSpecs.length) {
    RUN_ARGS = testSpecs;
    console.log(`targeted mode: running ${testSpecs.length} spec(s) instead of full suite (${testSpecs.join(", ")})`);
  }
  await requireGreenBaseline(run);
  const mutants = [];
  for (const rel of targets) {
    const lines = readFileSync(`${ROOT}/${rel}`, "utf8").split("\n");
    mutants.push(...generateMutants(rel, lines));
  }

  /**
   * Sample evenly ACROSS the named files and evenly WITHIN each of them, and
   * print the coverage.
   *
   * ⚠⚠ **This used to take a PREFIX and call it an even sample.** It was
   * `step = Math.floor(total / CAP)` and `filter((_, i) => i % step === 0)`,
   * which is the IDENTITY whenever the pool is smaller than twice the cap — so
   * `slice(0, CAP)` returned the first CAP mutants in file order. Sweeping
   * `quality.ts` (51 mutants) and `levelling.ts` (26) under `CAP=60` ran all of
   * the first file and **9 of the second's 26**, and the output said only
   * "generated 77 mutants, running 60".
   *
   * ⛔ A sweep that silently skips two thirds of a file you named on the command
   * line is `plan.md` invariant 8's silent truncation, inside the instrument
   * that exists to find exactly that. **The per-file line below is not
   * decoration — it is the measurement that stops it happening again.**
   */
  /**
   * ⚠⚠ **`SLICE=i/n` runs the i-th DISJOINT chunk of the mutant list**, so a long
   * sweep can be taken in pieces that together cover everything exactly once.
   *
   * ⛔ **`CAP` cannot do this and must not be used for it.** CAP samples with a
   * stride, so running `CAP=60` four times picks the SAME sixty mutants four times
   * over and never touches the rest — a partition that silently covers a quarter of
   * what it claims. SLICE takes contiguous ranges of the generated order instead.
   *
   * ⚠ Added 2026-09-02 after three machine crashes during long sweeps: a 249-mutant
   * file is ~66 minutes, and losing that to a crash at minute 60 happened twice.
   * Four slices lose at most a quarter. **Every slice prints its absolute range**, so
   * "did we run all of it" is answerable from the logs rather than from memory.
   */
  const sliceSpec = process.env.SLICE;
  if (sliceSpec) {
    const cut = sliceRange(sliceSpec, mutants.length);
    if (cut.error) { console.error(cut.error); process.exit(2); }
    const taken = mutants.slice(cut.start, cut.end);
    console.log(sliceLine(cut, mutants.length, taken.length));
    mutants.length = 0;
    mutants.push(...taken);
  }

  const CAP = Number(process.env.CAP ?? 45);
  const byFile = new Map();
  for (const m of mutants) {
    if (!byFile.has(m.rel)) byFile.set(m.rel, []);
    byFile.get(m.rel).push(m);
  }
  const parts = allocate([...byFile.entries()], CAP, mutants.length);
  const chosen = parts.flatMap(takeEvenly);
  console.log(`generated ${mutants.length} mutants, running ${chosen.length}`);
  for (const p of parts) {
    console.log(capLine(p.rel, p.q, p.all.length));
  }

  const survivors = [];
  for (const [n, mut] of chosen.entries()) {
    const { survived } = await trial(mut.rel, mut.i, mut.mutatedLine);
    if (survived) survivors.push(mut);
    console.log(progress(n, chosen.length, `${survived ? "SURVIVED" : "killed  "}  ${mut.rel}:${mut.line}  ${mut.from.slice(0, 70)}`));
  }

  /**
   * ⚠⚠ **RE-RUN EVERY GATE `npm test` RUNS IN FRONT OF THE RUNNER, ON EVERY
   * SURVIVOR — THE FALSE-POSITIVE CLASS HAS NOW BEEN WIDER THAN THIS FILE SAID
   * THREE TIMES.**
   *
   * It first called the class *type declarations* and asserted *"every operator
   * here is type-preserving so that it cannot happen"*. **`ui/uiScale.ts:107` is
   * the counter-example**, found by sweep thirteen:
   *
   *     const n = typeof value === "number" ? value : Number(value);
   *
   * `value` is `unknown`, so flipping `===` swaps which branch returns a
   * `number` — `n` becomes `unknown` and `n <= 0` two lines down stops
   * compiling. **`===` → `!==` inside a ternary whose branches have different
   * types is not type-preserving**, and no line-based rule can see that. So the
   * check became empirical: re-apply each survivor and run `tsc`.
   *
   * ⛔⛔ **AND THAT WAS STILL TOO NARROW. `conductor/actions.ts:2730`, sweep
   * eighteen:** the mutated line is *inside a `description:` string*, and
   * descriptions are rendered into `COMMAND_REGISTER.html`, which
   * `command-register.mjs --check` **byte-compares** inside `npm test`. The
   * mutant compiles, the runner is green, and `npm test` is RED.
   * ✅ **Measured 2026-09-02**: changing `Total Float < 5d` to `<= 5d` in that
   * description leaves the bare runner green and fails `npm test` at the
   * `command-register --check` gate. **The sweep reported it as a survivor and
   * it was not one.**
   *
   * ▶▶ **SO THE CHECK IS NO LONGER "tsc" — IT IS EVERY GATE, READ OUT OF
   * `package.json`.** `npm test` is `gate && gate && gate && gate && tsc &&
   * runner`; this takes everything before the runner and runs all of it. Parsed
   * rather than hardcoded **so a fifth gate added later is picked up without
   * anyone remembering to edit this file** — which is exactly how the class got
   * out the first two times.
   * ⚠ It also fixes a quieter disagreement: this block ran `tsc -p
   * tsconfig.json`, while `npm test` runs `tsc -p tsconfig.test.json`. The
   * docblock above already said `tsconfig.test.json`. **Reading the script means
   * the two can no longer drift.**
   *
   * ⚠ Affordable because it runs **once per SURVIVOR**, not once per mutant, and
   * the four `--check` gates are fast next to the typecheck that was already
   * being paid for. A mutant `npm test` would refuse is not a fact about the
   * fixtures; reporting it as one sends the next session to write a test that
   * cannot exist.
   */
  const typeErrors = [];
  if (survivors.length && !skipGates) {
    console.log(
      `\nre-running the \`npm test\` gates on ${survivors.length} survivors — a mutant npm test catches is not a gap`,
    );
    for (const mut of [...survivors]) {
      const refusedBy = await gateRefusal(mut.rel, mut.i, mut.mutatedLine);
      if (refusedBy) {
        mut.refusedBy = refusedBy;
        typeErrors.push(mut);
        survivors.splice(survivors.indexOf(mut), 1);
        console.log(`  ⛔ ${mut.rel}:${mut.line} is REFUSED by \`${refusedBy}\` — npm test catches it, the runner alone cannot`);
      }
    }
  }

  if (typeErrors.length) {
    console.log(`\n=== ${typeErrors.length} refused by an \`npm test\` gate — NOT survivors ===`);
    for (const s of typeErrors) console.log(`${s.rel}:${s.line}  [${s.refusedBy}]\n    ${s.from}`);
  }

  console.log(sweepBanner({ survivors: survivors.length, run: chosen.length, generated: mutants.length, slice: sliceSpec ?? null }));
  for (const s of survivors) console.log(`${s.rel}:${s.line}\n    was: ${s.from}\n    now: ${s.to}`);
  /**
   * ⚠ **The refused mutants are written out too, under their own key.** They are
   * NOT survivors and must never be merged as `open` — but recording them as
   * `refused` is what stops the next sweep re-deriving them and the next session
   * re-classifying them, which is the same reason a `closed` row is kept.
   */
  /**
   * ⚠⚠ **A FILE THAT CAME BACK WITH NOTHING IS A RESULT, NOT A NON-EVENT.** It leaves no row, so
   * unless it is written down the next session re-sweeps it — see `writeRecord`'s `sweptClean`.
   * Named here per file rather than inferred, because a file only counts as clean if EVERY one of
   * its mutants ran: a `CAP` that skipped some proves nothing about the rest.
   */
  const cleanFiles = testSpecs.length ? [] : sweptCleanFiles([...byFile.keys()], parts, survivors, typeErrors);
  writeFileSync(
    `${ROOT}/mutation-survivors.json`,
    JSON.stringify({ survivors, refused: typeErrors, sweptClean: cleanFiles }, null, 2),
  );
  if (testSpecs.length) {
    console.log(`\n(targeted --test run: skipped recording sweptClean so partial sweeps never claim full-suite coverage)`);
  } else if (cleanFiles.length) {
    console.log(
      `\n✅ ${cleanFiles.length} file(s) came back with NO survivors and NO refusals:\n` +
        cleanFiles.map((r) => `   · ${r}`).join("\n") +
        `\n⚠ Record them in MUTATION_SURVIVORS.json's \`sweptClean\` as { "<rel>": "<date>" }, or the` +
        `\n  remainder counts them as unswept and the next session sweeps them again.`,
    );
  }
  console.log(
    `\nwrote mutation-survivors.json — merge \`survivors\` as new rows into MUTATION_SURVIVORS.json,` +
    `\nand \`refused\` (${typeErrors.length}) as status "refused" so nobody re-derives them`,
  );
}

/**
 * ⚠ Run the CLI only when this file IS the program. `tools/merge-key-control.mjs`
 * imports `sitesOf`/`pickSite` to test them directly, and without this guard the
 * import would fall straight through to the usage error and `process.exit(2)`.
 */
const argv = process.argv.slice(2);
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (!isMain) {
  // imported for its helpers — do nothing
} else {
  const plan = parseArgv(argv);
  if (plan.error) { console.error(plan.error); process.exit(2); }
  else if (plan.command === "recount") recount(plan.path);
  else if (plan.command === "verify") await verify(plan.path, plan.stamp);
  else await sweep(plan.targets, plan.testSpecs ?? [], Boolean(plan.skipGates));
}
