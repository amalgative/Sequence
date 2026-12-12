/**
 * What a `--verify` pass decides about each recorded row.
 *
 * ## ⛔⛔ 67 OF 102 MUTANTS SURVIVED IN `mutation-sweep.mjs` ITSELF
 *
 * The first honest sweep of the instrument — 2026-09-17, once the baseline was
 * green — came back 35 killed, 67 survived: **66%**, against a measured band of
 * 13–45% everywhere else in this repo. The survivors cluster here, in the code
 * that decides what a re-verified row BECOMES and what the headline count says.
 *
 * ⚠⚠ That path was unreachable from a test: it lived inside `verify()`, which
 * runs the whole suite per row. So the decisions are extracted as pure functions
 * — `needsFlakyRecheck`, `classifyVerified`, `splitOpen` — and `verify()` now
 * calls them. The extraction is the fix; these are what make it hold.
 *
 * ⚠ This matters more than ordinary coverage because these functions REWRITE THE
 * RECORD. A wrong answer here does not produce a wrong number on a screen; it
 * retires a real survivor, or silently discards an argument somebody reasoned
 * out, in the one file that holds them.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
/*
 * ⚠ ONE LINE ON PURPOSE. `@ts-expect-error` applies to the line BELOW it, and a
 * multi-line import puts the error on the `from` clause instead — so splitting
 * this for readability turns the suppression into an "unused directive" error and
 * an untyped import in the same breath.
 */
// @ts-expect-error — untyped tool module, imported so the REAL functions are tested
import { needsFlakyRecheck, classifyVerified, splitOpen, sweepBanner, resolveSite, verifyLabel, indeterminateReport, gatesFromScript, carriedNotice, sliceRange, allocate, takeEvenly, sweptCleanFiles, parseArgv } from "../tools/mutation-sweep.mjs";

type Row = { status: string; rel?: string };

/** ⚠ Shapes for the untyped `.mjs` sampling helpers — see the import note above. */
type Part = { rel: string; all: number[]; exact: number; q: number };
const allot = (entries: [string, number[]][], cap: number, pool: number): Part[] =>
  allocate(entries, cap, pool) as Part[];
const spread = (p: { rel: string; all: number[]; q: number }): number[] => takeEvenly(p) as number[];
const cleanOf = (
  rels: string[],
  parts: { rel: string; q: number; all: number[] }[],
  survivors: { rel: string }[],
  refused: { rel: string }[],
): string[] => sweptCleanFiles(rels, parts, survivors, refused) as string[];
type Plan = { command?: string; path?: string; stamp?: string | null; targets?: string[]; error?: string };
const plan = (argv: string[]): Plan => parseArgv(argv) as Plan;
/** ⚠ `error` is optional on a Plan, and `assert.match` will not take `undefined` —
 *  so an absent error fails here by name rather than as a type complaint. */
const errorOf = (argv: string[]): string => {
  const e = plan(argv).error;
  assert.ok(e, `expected ${JSON.stringify(argv)} to be refused, and it was accepted`);
  return e;
};

test("⛔⛔ A KILL IS RE-TRIED, A SURVIVAL IS NOT — and a closed row is left alone", () => {
  /*
   * A flaky test that fails once reads as a kill, and a kill RETIRES a row: one
   * bad run silently removes a real survivor from the record. That is what the
   * re-trial is for.
   *
   * ⚠ Survival is never re-tried. It is the conservative answer — confirming it
   * costs a full suite run and cannot remove a row, only keep one.
   * ⚠ A row already `closed` is not re-tried either: there the kill IS the status
   * quo, and re-running every closed row doubles the cost of a verify to confirm
   * what the record already says.
   */
  assert.equal(needsFlakyRecheck({ status: "open" }, false), true, "a kill on an open row is re-tried");
  assert.equal(needsFlakyRecheck({ status: "equivalent" }, false), true, "and on an equivalent row");
  assert.equal(needsFlakyRecheck({ status: "closed" }, false), false, "⚠ but not on one already closed");

  // ⛔ THE DIRECTION THAT COSTS NOTHING TO GET WRONG AND EVERYTHING TO SKIP.
  for (const status of ["open", "equivalent", "closed", "refused"]) {
    assert.equal(needsFlakyRecheck({ status }, true), false, `a SURVIVED ${status} row is never re-tried`);
  }
});

test("⛔⛔ AN `equivalent` ROW THAT DIES IS SHOUTED ABOUT, NOT QUIETLY CLOSED", () => {
  /*
   * `equivalent` means somebody ARGUED this mutant cannot be killed. If the suite
   * now kills it, the argument is wrong or the code moved under it — and the
   * record's whole value is those arguments. One of them silently becoming false
   * is exactly what a re-verify exists to find.
   */
  const killed = classifyVerified({ status: "equivalent" }, false);
  assert.equal(killed.status, "closed", "it does close");
  assert.equal(killed.bucket, "closed");
  assert.match(String(killed.warn), /EQUIVALENT mutant was KILLED/, "⛔ and it says so");
  assert.match(String(killed.warn), /re-read the argument/, "naming what to go and check");

  /*
   * ⚠ And the other half: an `equivalent` row that still survives keeps its
   * status. It was never `open` — somebody established it cannot be killed — and
   * demoting it would put it back in the queue of work to do.
   */
  const alive = classifyVerified({ status: "equivalent" }, true);
  assert.equal(alive.status, "equivalent", "it stays equivalent, not open");
  assert.equal(alive.bucket, "open", "while still being counted among the surviving rows");
  assert.equal(alive.warn, undefined, "⚠ and says nothing — this is the ordinary case");
});

test("⛔⛔ AN ORDINARY ROW KEEPS ITS OWN STATUS WHEN IT SURVIVES", () => {
  /*
   * ⚠ `status: row.status`, not `"open"`. The record carries statuses this file
   * does not enumerate — `unmounted`, `unreachable`, `refused` — each with its own
   * argument, and flattening them all to `open` on a pass that CONFIRMED them is
   * the same loss as dropping a note: it takes work somebody did and replaces it
   * with the default.
   */
  for (const status of ["open", "unmounted", "unreachable", "refused"]) {
    const r = classifyVerified({ status }, true);
    assert.equal(r.status, status, `a surviving ${status} row keeps ${status}`);
    assert.equal(r.bucket, "open");
    assert.equal(r.warn, undefined);
  }

  // A kill closes it, whatever it was — that direction is unambiguous.
  for (const status of ["open", "unmounted", "unreachable", "refused"]) {
    const r = classifyVerified({ status }, false);
    assert.equal(r.status, "closed", `a killed ${status} row closes`);
    assert.equal(r.bucket, "closed");
    assert.equal(r.warn, undefined, "⚠ silently — only a broken EQUIVALENT argument is worth shouting about");
  }
});

test("⛔⛔ THE HEADLINE COUNT IS `unclaimed`, NOT EVERY SURVIVING ROW", () => {
  /*
   * An `equivalent` row survives BY DESIGN and is already argued. Counting it as
   * still-open inflates every report with rows nobody should look at, and the
   * number people act on is the one that has to be true.
   */
  const open: Row[] = [
    { status: "open", rel: "a.ts" },
    { status: "equivalent", rel: "b.ts" },
    { status: "open", rel: "c.ts" },
    { status: "equivalent", rel: "d.ts" },
    { status: "unmounted", rel: "e.ts" },
  ];
  const { equiv, unclaimed } = splitOpen(open);

  assert.deepEqual(equiv.map((r: Row) => r.rel), ["b.ts", "d.ts"], "the argued ones");
  assert.deepEqual(unclaimed.map((r: Row) => r.rel), ["a.ts", "c.ts", "e.ts"], "and the work");
  assert.equal(equiv.length + unclaimed.length, open.length, "⚠ a partition — no row is in both or neither");

  // ⛔ THE CONTROL: an empty split must not report work that is not there.
  assert.deepEqual(splitOpen([]), { equiv: [], unclaimed: [] });
});

/* -- 2026-09-18: the banner that read as a score ---------------------------- */

/**
 * ⛔⛔ THE CLOSING LINE MUST REFUSE TO BE READ AS THE FILE'S RESULT WHEN IT IS NOT.
 *
 * It was `=== N SURVIVORS of M ===` and nothing more. `CAP` defaults to 45, so a
 * 103-mutant file printed *"24 SURVIVORS of 45"* — a sentence indistinguishable
 * from a 45-mutant file swept end to end.
 *
 * ⚠ The truncation was already announced, on the per-file line, about fifty lines
 * and several minutes of output earlier. **Measured 2026-09-18: I read the banner,
 * missed the warning, and was one step from filing 24 survivors as this file's
 * result** — which would have put a number in the record that describes 44% of a
 * file while appearing to describe the file.
 */
test("⛔⛔ A CAPPED SWEEP SAYS SO ON THE LINE THAT CARRIES THE NUMBER", () => {
  const capped = sweepBanner({ survivors: 24, run: 45, generated: 103 });
  assert.match(capped, /SAMPLE, NOT THIS FILE'S SCORE/i, "⛔ the banner can be read as a result");
  assert.match(capped, /45 of 103/, "and it must name both halves, not just the one it ran");
  assert.match(capped, /58 NOT RUN/, "and how many it did not");
  assert.match(capped, /CAP to 103/, "and what to do about it — a warning with no remedy gets read past");
});

test("⛔ A COMPLETE SWEEP SAYS THAT TOO — or the warning above means nothing", () => {
  /*
   * ⚠⚠ THE HALF THAT MAKES THE OTHER HALF WORTH HAVING. A banner that warns on
   * every sweep is a banner nobody reads by the third one, and "no warning" has to
   * be a positive claim rather than an absence.
   */
  const whole = sweepBanner({ survivors: 0, run: 18, generated: 18 });
  assert.match(whole, /every mutant ran/i, "a complete sweep must SAY it was complete");
  assert.doesNotMatch(whole, /SAMPLE|NOT RUN|CAP/i, "⛔ and must not cry sample when nothing was skipped");
});

test("⚠⚠ A SLICE IS PARTIAL EVEN WHEN ITS OWN CHUNK RAN WHOLE", () => {
  /*
   * ⛔ `generated` has already been narrowed to the slice by the time the banner is
   * built, so `run === generated` is TRUE for a finished chunk and means nothing
   * about the file. A naive ratio would print "26 of 26 (100%)" — arithmetically
   * true, and the opposite of what it appears to say.
   */
  const sliced = sweepBanner({ survivors: 3, run: 26, generated: 26, slice: "2/4" });
  assert.match(sliced, /ONE CHUNK, NOT THIS FILE'S SCORE/i, "a finished slice claimed to be the file");
  assert.match(sliced, /SLICE 2\/4/, "and it must name which chunk");
  assert.doesNotMatch(sliced, /100%|26 of 26/, "⛔ a ratio computed within the slice is worse than none");
});

test("⚠ THE PERCENTAGE IS `run / generated` — `Math.min(1, generated)` printed every sample as `run × 100`", () => {
  /*
   * ⚠ The 2026-09-23 self-sweep left `Math.max(1, generated)` → `Math.min` alive: the tests above
   * pin both halves of "45 of 103" and never the percentage beside them, so "(4500%)" passed.
   * ⚠ The `max(1, …)` guard is for the zero case below; every non-zero `generated` must divide
   * by itself.
   */
  assert.match(sweepBanner({ survivors: 24, run: 45, generated: 103 }), /\(44%\)/, "45 of 103 is 44%");
  assert.match(sweepBanner({ survivors: 0, run: 1, generated: 4 }), /\(25%\)/, "1 of 4 is 25%");
});

test("⚠ the zero case does not divide by zero", () => {
  // ⚠ Reachable: a file whose every line is a comment generates nothing, and five
  // ui/ files did exactly that on 2026-09-17.
  const none = sweepBanner({ survivors: 0, run: 0, generated: 0 });
  assert.doesNotMatch(none, /NaN|Infinity/, "the banner must not print NaN at somebody");
  assert.match(none, /every mutant ran/i, "nothing to run IS a complete run, and says so");
});

/* -- 2026-09-18: the decisions inside `verify()`, which nothing could reach ---- */

/**
 * ⛔⛔ `verify()` RUNS THE SUITE ONCE PER ROW, so nothing in this repository can
 * call it and every decision inside it was unreachable by every test. The
 * self-sweep found five living mutants in there, and these are the extractions.
 */

test("⛔⛔ THE LINE `--verify` WRITES BACK IS `index + 1`, AND `+ 2` FILES EVERY ROW ONE LINE OFF", () => {
  /*
   * ⚠⚠ This is the one that reaches the FILE. `--verify` stamps each row it
   * re-tested with the site it used; shift it and the record is complete, plausible
   * and one line wrong throughout — and the next run's nearest-wins then chases
   * the wrong site, so the error compounds instead of showing up.
   */
  const at = resolveSite([9], { line: 50 });
  assert.equal(at.kind, "site");
  assert.equal(at.index, 9, "the INDEX is 0-based, as sitesOf returns it");
  assert.equal(at.line, 10, "⛔ and the LINE is 1-based — the conversion that goes into the record");
  assert.equal(at.occ, 0, "a single copy is occurrence zero");
  assert.equal(at.ambiguous, false, "and nothing to disambiguate");
});

test("⛔⛔ GONE MEANS NO COPIES — inverted, it retires every row whose line still exists", () => {
  /*
   * ⚠ A line that is no longer present usually means the code was fixed, and
   * retiring the row is right. ⛔ Inverted, the rows that are really gone are kept
   * and the rows that are still there are retired — and the summary adds up either
   * way, which is why nothing noticed.
   */
  const gone = resolveSite([], { line: 5 });
  assert.equal(gone.kind, "gone");
  assert.match(gone.why, /no longer present/i, "and it says why, because the row is being retired");

  // ⚠ THE CONTROL, and the half that makes the above mean something: one hit is
  // NOT gone. Without this an implementation that answered "gone" always would pass.
  assert.equal(resolveSite([5], { line: 5 }).kind, "site");
});

test("⚠⚠ AMBIGUOUS MEANS MORE THAN ONE COPY — `>= 1` warns on every row, which is the same as none", () => {
  /*
   * ⛔ The warning names which copy a row was taken to mean. Firing it on every
   * single row is not a louder warning, it is a warning a reader stops seeing —
   * and this session has already measured that failure on the sweep's banner.
   */
  assert.equal(resolveSite([5], { line: 5 }).ambiguous, false, "⛔ one copy is not ambiguous");
  assert.equal(resolveSite([5, 25], { line: 5 }).ambiguous, true, "two copies are");

  // ⚠ `occ` is the ORDINAL among the copies, and it must follow the site actually
  // chosen rather than the row's own recorded occ.
  const second = resolveSite([9, 19, 29], { occ: 1, line: 1 });
  assert.equal(second.index, 19, "occ picked the second copy");
  assert.equal(second.occ, 1, "and the stamp agrees with it");
  assert.equal(second.line, 20);
});

test("⛔⛔ AN `equivalent` ROW THAT DIES MUST NOT READ LIKE AN ORDINARY CLOSE", () => {
  /*
   * ⚠⚠ Four outcomes from two booleans, and the interesting one is the killed
   * equivalent: either the argument was wrong or the code moved under it. `closed`
   * is the answer for a row that was OPEN and is now caught — a completely
   * different fact wearing a similar word.
   */
  assert.equal(verifyLabel("equivalent", false).trim(), "KILLED", "⛔ a dead equivalent is shouted about");
  assert.equal(verifyLabel("equivalent", true).trim(), "equivalent", "a live one is just confirmed");
  assert.equal(verifyLabel("open", false).trim(), "closed", "an open row that dies is closed");
  assert.equal(verifyLabel("open", true).trim(), "STILL OPEN");
  // ⚠ The control: the four are genuinely four, not two pairs.
  assert.equal(new Set(["equivalent", "open"].flatMap((st) => [verifyLabel(st, true), verifyLabel(st, false)])).size, 4);
});

test("⛔⛔ THE INDETERMINATE WARNING FIRES ON INDETERMINATE RUNS AND NO OTHERS", () => {
  /**
   * This is the line the eight-day blindness needed and did not have: a runner
   * that fell over NAMING NO TEST, indistinguishable from a kill.
   *
   * ⚠⚠ Inverted, the warning fires on every ORDINARY trial and stays silent on the
   * one that needed it — which is worse than deleting it, because a warning on
   * every line trains the reader to skip the place the signal appears.
   */
  assert.deepEqual(indeterminateReport({ verdict: "KILLED", out: "ok 1" }), [], "⛔ silent on an ordinary run");
  assert.deepEqual(indeterminateReport({ verdict: "SURVIVED", out: "ok 1" }), []);

  const said = indeterminateReport({
    verdict: "INDETERMINATE",
    reason: "exit 144",
    signal: "SIGKILL",
    runnerWrapperNotOk: ["src/gateLiveness.test.ts"],
    out: "line one\nline two",
  });
  assert.ok(said.length > 0, "⛔ the one run that needed the warning got none");
  assert.match(said[0], /NOT a kill/i, "and it says the thing that matters — this is not a kill");
  assert.match(said[0], /exit 144/, "with the reason");
  assert.match(said.join("\n"), /gateLiveness/, "and the runner's own file-level not-ok, which is not a test failure");
  assert.match(said.join("\n"), /line two/, "and the tail of the output, where a dying runner says why");
});

test("⛔⛔ THE GATE LIST REFUSES AN EMPTY ANSWER, AND MUST NOT REFUSE A VALID ONE", () => {
  /*
   * `findIndex` answers -1 when nothing in the script runs the runner, and 0 when
   * the runner is FIRST — both meaning there are no `--check` gates in front of it.
   * A gate list that has quietly become empty looks exactly like a clean sweep,
   * which is the whole reason this throws rather than returning [].
   */
  assert.deepEqual(
    gatesFromScript("node tools/a.mjs --check && node tools/b.mjs --check && node --test 'src/**'"),
    ["node tools/a.mjs --check", "node tools/b.mjs --check"],
    "every part before the runner is a gate",
  );
  assert.throws(() => gatesFromScript("node --test 'src/**'"), /cannot find the test runner/i, "runner first = no gates");
  assert.throws(() => gatesFromScript("node tools/a.mjs && node tools/b.mjs"), /cannot find the test runner/i, "no runner at all");
  assert.throws(() => gatesFromScript(""), /cannot find the test runner/i);

  /*
   * ⛔⛔ THE BOUNDARY THE SWEEP FOUND. As `<= 1` this throws on a script with
   * EXACTLY ONE gate — a valid configuration, refused. ⚠⚠ Over-refusal is the
   * safer direction and is still wrong: an instrument that cries wolf on a good
   * setup gets its guard deleted by the next person in a hurry.
   */
  assert.deepEqual(
    gatesFromScript("node tools/only.mjs --check && node --test 'src/**'"),
    ["node tools/only.mjs --check"],
    "⛔ ONE gate is a valid script and must not be refused",
  );
});

test("⚠⚠ THE CARRY NOTICE IS SILENT WHEN NOTHING WAS CARRIED", () => {
  /*
   * ⛔ The announcement exists because the silent version of `writeRecord` deleted
   * `sweptCleanNote` and nothing noticed for a week. Its guard survived as `>= 0`,
   * which prints the notice with nothing after the colon on EVERY write — the same
   * defect wearing the opposite costume, because a line that always appears
   * carries no information and a real carry would scroll past unread.
   */
  assert.equal(carriedNotice({}), null, "⛔ nothing carried, nothing said");
  assert.equal(carriedNotice(undefined), null, "and an absent map is not an announcement either");
  assert.match(carriedNotice({ sweptCleanNote: "x" }), /sweptCleanNote/, "a real carry names the field");
  assert.match(carriedNotice({ a: 1, b: 2 }), /a, b/, "and all of them, because the next one matters too");
});

/* -- 2026-09-18: sampling — which mutants run at all ----------------------- */

/**
 * ⛔⛔ `plan.md` INVARIANT 8's GROUND, INSIDE THE INSTRUMENT THAT EXISTS TO FIND IT.
 *
 * These three decide **which mutants run**, and a defect in any of them produces a
 * number that is true about a smaller thing than it appears to describe — which is
 * exactly what "24 SURVIVORS of 45" did to me on 2026-09-18.
 */

test("⛔⛔ CONSECUTIVE SLICES ABUT — no overlap, no hole, and the LAST one is not refused", () => {
  /*
   * ⚠⚠ A HOLE IS THE DANGEROUS FAILURE AND IT IS SILENT: four slices that skip a
   * band of mutants print four confident ranges and between them report a file as
   * swept. ⛔ `idx > of` as `>=` refuses `4/4`, so a partition run as four commands
   * quietly covers three quarters and the fourth command exits 2 in a log nobody
   * re-reads.
   */
  const total = 103;
  const cuts = [1, 2, 3, 4].map((i) => sliceRange(`${i}/4`, total));
  for (const c of cuts) assert.ok(!c.error, `⛔ slice refused: ${c.error}`);

  assert.equal(cuts[0].start, 0, "the first slice starts at the beginning");
  assert.equal(cuts[3].end, total, "⛔ and the LAST one reaches the end");
  for (let i = 1; i < cuts.length; i++) {
    assert.equal(cuts[i].start, cuts[i - 1].end, `⛔ slice ${i + 1} must begin where slice ${i} ended`);
  }
  // ⚠ Together they cover everything exactly once — the property the whole feature exists for.
  assert.equal(cuts.reduce((n, c) => n + (c.end - c.start), 0), total, "the four slices cover every mutant");
});

test("⚠ SLICE refuses what it cannot honour, and says which", () => {
  assert.match(sliceRange("0/4", 10).error, /out of range/i, "there is no zeroth slice");
  assert.match(sliceRange("5/4", 10).error, /out of range/i, "nor a fifth of four");
  assert.match(sliceRange("2/0", 10).error, /out of range/i, "nor a slice of nothing");
  assert.match(sliceRange("half", 10).error, /must look like/i, "and a malformed spec says the shape it wanted");
  // ⚠ The control: a valid spec must NOT produce an error, or the guards above
  // would pass against a function that refused everything.
  assert.equal(sliceRange("1/1", 10).error, undefined);
  assert.deepEqual([sliceRange("1/1", 10).start, sliceRange("1/1", 10).end], [0, 10]);
});

test("⛔⛔ `CAP` IS A CEILING — `Math.max` makes it a floor and the cap stops meaning anything", () => {
  /*
   * ⚠ `budget = Math.min(CAP, pool)` survived the sweep as `Math.max`: the budget
   * exceeds the pool, every file gets its whole list, and a run the operator capped
   * DELIBERATELY runs to completion without saying so. The opposite of truncation,
   * equally silent, and it reads as obedience.
   */
  const a = Array.from({ length: 80 }, (_, i) => i);
  const b = Array.from({ length: 26 }, (_, i) => 100 + i);
  const parts = allot([["a.ts", a], ["b.ts", b]], 60, 106);
  const spent = parts.reduce((n, p) => n + p.q, 0);
  assert.equal(spent, 60, `⛔ the budget must be spent exactly, got ${spent}`);
  for (const p of parts) assert.ok(p.q <= p.all.length, `⛔ ${p.rel} was given more trials than it has mutants`);
  assert.ok(parts.every((p) => p.q > 0), "and every named file gets some — a prefix is not a sample");

  // ⛔ A cap LARGER than the pool spends the pool, not the cap.
  const small = allot([["a.ts", a.slice(0, 5)]], 60, 5);
  assert.equal(small[0].q, 5, "a cap above the pool runs the pool");

  /*
   * ⚠⚠ THE REFILL. Largest-remainder leaves a remainder; without the loop the
   * budget is quietly UNDER-spent, which is the same defect pointing the other way.
   * This split is deliberately awkward — 7 into 3 files — so flooring loses two.
   */
  const three = allot([["x", [1, 2, 3, 4]], ["y", [5, 6, 7]], ["z", [8, 9, 10]]], 7, 10);
  assert.equal(three.reduce((n, p) => n + p.q, 0), 7, "⛔ the refill must spend what flooring left behind");
});

test("⚠⚠ THE REFILL RUNS UNTIL THE BUDGET IS SPENT OR EVERY FILE IS FULL — and never past full", () => {
  /*
   * ⚠ Two survivors of the 2026-09-23 self-sweep, both in the refill loop, both invisible to the
   * test above because a CONSISTENT pool (`poolSize` = the entries' total, which is what `sweep()`
   * passes) always finishes the refill in ONE round with room to spare: the remainders sum to
   * `left` and each is under 1, so more files have one than there are trials left.
   * ▶ `allocate` takes `poolSize` separately, and its two promises hold for ANY pool — these pin
   * them with a pool larger than the entries, the one input that exercises them.
   *
   * ⛔ `left === before` → `!==` stops after the first round that made PROGRESS. Two files of ten,
   * budget 20 over a pool of 40: flooring gives 5 each and leaves 10, one round adds 1 each — the
   * mutant stops at 6 + 6 and under-spends by eight, silently.
   */
  const ten = Array.from({ length: 10 }, (_, i) => i);
  const multi = allot([["a", ten], ["b", ten.map((n) => n + 10)]], 20, 40);
  assert.deepEqual(multi.map((p) => p.q), [10, 10], "⛔ the refill stopped before the budget was spent");

  /*
   * ⛔ `p.q < p.all.length` → `<=` hands a FULL file one more than it has — and `takeEvenly` then
   * pushes `undefined` into the run list. One file of two, budget 10: it is full at 2 and nobody
   * can take the remaining 8, so the loop must stop there.
   */
  const full = allot([["a", [1, 2]]], 10, 10);
  assert.equal(full[0].q, 2, "⛔ a file was given more trials than it has mutants");
});

/*
 * ⚠⚠ THE THIRD REFILL SURVIVOR IS EQUIVALENT, AND NO TEST IS WRITTEN FOR IT — 2026-09-23.
 *
 * `while (left > 0)` → `while (left >= 0)`. The two guards disagree ONLY at `left === 0` (and at
 * `-0`, which behaves identically below): a negative `left` — reachable with a pool smaller than the
 * entries, where the floors overshoot the budget — fails both, and so does `NaN` from a
 * non-numeric `CAP`. At zero the mutant enters the loop ONCE: `before = 0`, the inner `for` breaks
 * on its first test, `if (left <= 0) break;`, before touching any `p.q` (and with no entries it
 * has nothing to iterate at all), and `if (left === before) break;` then exits. **Nothing is
 * written, and the `sort` that built `byRemainder` ran before the loop under both readings**, so
 * `allocate` returns the same `parts`, holding the same `q`s, on every input. ⛔ The one difference
 * is a single empty iteration, which no caller can observe. Filed `equivalent` in the record.
 * ⚠ It rests on the inner `left <= 0` break AND the no-progress break together: without the first
 * the mutant's extra pass would hand out trials, without the second it would never leave the loop.
 * Both are pinned above — the 7-into-3 split spends 9 with no inner break, and the one-file-of-two
 * case can only leave its loop through the no-progress break (`[10, 10]` pins that break's polarity).
 * ▶ Measured as well as argued, 2026-09-23: the pristine and mutated `allocate`, lifted out of the
 * tool's own text, agreed on all of 20,004 inputs (random entries, caps and pools, consistent and
 * not), 6,021 of which reached the loop test AT `left === 0`. ⚠ The comparison is not blind: the
 * same harness sees `left > 1` differ on 1,668 of them.
 */

test("⚠⚠ A SAMPLE IS SPREAD, NOT A PREFIX — and never contains a hole", () => {
  /*
   * ⛔ The defect this replaced took `slice(0, CAP)` and called it even: sweeping
   * two files ran ALL of the first and nine of the second's twenty-six, and said
   * only "generated 77 mutants, running 60".
   */
  const all = Array.from({ length: 26 }, (_, i) => i);
  const got = spread({ rel: "b.ts", all, q: 5 });
  assert.equal(got.length, 5, "it takes exactly what it was allotted");
  assert.equal(new Set(got).size, 5, "⛔ and no mutant twice — a repeated trial is a wasted one");
  for (const g of got) assert.notEqual(g, undefined, "⛔ a stride that overruns fills the run list with undefined");
  assert.ok(got[got.length - 1] > all.length / 2, `⛔ the sample must reach the END of the file, got ${got}`);

  // ⚠ q === 0 divides by zero without the guard — Infinity stride, and NaN indices.
  assert.deepEqual(spread({ rel: "x", all, q: 0 }), [], "nothing allotted, nothing taken, no crash");
  // ⚠ The whole file when q equals its length, in order and complete.
  assert.deepEqual(spread({ rel: "x", all, q: all.length }), all, "a full allotment is the whole list");
});

/* -- 2026-09-18: the entries proposed for `sweptClean` ---------------------- */

/**
 * ⛔⛔ THIS FUNCTION CAN WRITE THE VERY BIAS `coverage-remainder.mjs` EXISTS TO REMOVE.
 *
 * A killed mutant leaves NO ROW, so a file swept to zero survivors carries nothing
 * and is indistinguishable from untouched ground. `sweptClean` is where that fact
 * lives, and this is what proposes entries for it — so a defect here does not
 * produce a wrong number, it produces the wrong number in the one place designed
 * to stop it.
 */

/** ⚠ `a` ran whole and is clean · `b` was SAMPLED · `c` ran whole but has a survivor. */
const PARTS = [
  { rel: "a.ts", q: 5, all: [1, 2, 3, 4, 5] },
  { rel: "b.ts", q: 2, all: [1, 2, 3, 4, 5] },
  { rel: "c.ts", q: 3, all: [1, 2, 3] },
];
const RELS = ["a.ts", "b.ts", "c.ts"];

test("⛔⛔ A FILE IS CLEAN ONLY IF EVERY ONE OF ITS MUTANTS RAN", () => {
  /*
   * ⚠⚠ Inverted, the tool proposes as swept clean precisely the files that did NOT
   * run all their mutants — a file sampled at 44% offered as fully covered. ⛔ And
   * `b.ts` here is the case that makes the assertion mean something: it has no
   * survivors and no refusals, so every other qualification says "clean" and only
   * the coverage test says otherwise.
   */
  assert.deepEqual(cleanOf(RELS, PARTS, [], []), ["a.ts", "c.ts"], "⛔ a SAMPLED file was offered as swept clean");
  assert.ok(!cleanOf(RELS, PARTS, [], []).includes("b.ts"), "b.ts ran 2 of 5 and proves nothing about the other 3");
});

test("⛔ A SURVIVOR OR A GATE REFUSAL DISQUALIFIES, AND EITHER ONE IS ENOUGH", () => {
  /*
   * ⚠ Three qualifications joined by `&&`. Swapping either for `||` makes one of
   * them sufficient on its own, so a file with a live survivor is offered as clean
   * because it merely ran whole.
   */
  assert.deepEqual(cleanOf(RELS, PARTS, [{ rel: "c.ts" }], []), ["a.ts"], "a survivor disqualifies");
  assert.deepEqual(cleanOf(RELS, PARTS, [], [{ rel: "c.ts" }]), ["a.ts"], "a gate-refused mutant disqualifies too");
  assert.deepEqual(cleanOf(RELS, PARTS, [{ rel: "a.ts" }], [{ rel: "c.ts" }]), [], "and they are not alternatives");

  /*
   * ⚠⚠ THE CONTROL. Without it every assertion above passes against a function
   * that returns [] — the quiet answer, and the one a broken filter gives.
   */
  assert.deepEqual(cleanOf(RELS, PARTS, [], []), ["a.ts", "c.ts"], "with nothing against them, clean files ARE named");
});

test("⚠ a survivor in a DIFFERENT file does not disqualify this one", () => {
  // ⚠ `m.rel === rel` as `!==` makes any survivor anywhere disqualify every file,
  // which empties the list — and an empty list reads exactly like a careful one.
  assert.deepEqual(cleanOf(RELS, PARTS, [{ rel: "b.ts" }], []), ["a.ts", "c.ts"], "b.ts's survivor is b.ts's problem");
});

/* -- 2026-09-18: the command line ------------------------------------------ */

test("⛔⛔ `--stamp` READS THE DATE, NOT THE ARGUMENT AFTER IT", () => {
  /**
   * ⚠⚠ The stamp says WHEN THE MUTANTS WERE LAST RUN — the field every later
   * session uses to decide whether a coverage claim is still worth anything. As
   * `argv[i + 2]` it reads one too far: `--stamp 2026-09-18` at the end of the
   * line stamps the record `undefined`, and with anything after it the record is
   * stamped with that instead.
   */
  assert.equal(plan(["--verify", "rec.json", "--stamp", "2026-09-18"]).stamp, "2026-09-18");
  assert.equal(
    plan(["--verify", "rec.json", "--stamp", "2026-09-18", "trailing"]).stamp,
    "2026-09-18",
    "⛔ it read past the date",
  );

  /*
   * ⛔ NO `--stamp` MEANS NO STAMP, and this is the half the sentinel mutant
   * breaks. `i === -1` as `!==` inverts it: present means absent. The date is
   * passed in and never read from the clock precisely so a session that forgets
   * gets NO stamp rather than a wrong one — and the mutant turns that into a
   * wrong one.
   */
  assert.equal(plan(["--verify", "rec.json"]).stamp, null, "⛔ a stamp appeared from nowhere");
  assert.equal(plan(["--verify", "rec.json", "--stamp"]).stamp, null, "a flag with no date is still no date");
});

test("⚠⚠ EACH COMMAND IS ITSELF AND NOTHING ELSE", () => {
  /*
   * ⚠ `argv[0] === "--recount"` inverted runs --recount for every OTHER
   * invocation — including a sweep, which would rewrite the record instead of
   * measuring anything. Loud, but only if something asserts it.
   */
  assert.equal(plan(["--recount", "rec.json"]).command, "recount");
  assert.equal(plan(["--verify", "rec.json"]).command, "verify");
  assert.equal(plan(["src/a.ts", "src/b.ts"]).command, "sweep", "⛔ a file list is a SWEEP");
  assert.deepEqual(plan(["src/a.ts", "src/b.ts"]).targets, ["src/a.ts", "src/b.ts"], "and every name is a target");
  assert.equal(plan(["--recount", "rec.json"]).path, "rec.json", "the path is the argument after the flag");

  // ⚠ The four are genuinely four — otherwise two of the assertions above are
  // checking the same branch under different names.
  assert.equal(
    new Set([plan(["--recount", "r"]).command, plan(["--verify", "r"]).command, plan(["a.ts"]).command]).size,
    3,
  );
});

test("⚠ it refuses an empty line and a flag with no path, and says which", () => {
  assert.match(errorOf([]), /usage/i, "no arguments is a usage error, not a sweep of nothing");
  assert.match(errorOf(["--recount"]), /--recount <survivors.json>/, "and it names the flag that is missing a path");
  assert.match(errorOf(["--verify"]), /--verify <survivors.json>/);
  // ⚠ The control: a valid line must carry no error, or "refuses" would be "refuses everything".
  assert.equal(plan(["--verify", "rec.json"]).error, undefined);
  assert.equal(plan(["a.ts"]).error, undefined);
});
