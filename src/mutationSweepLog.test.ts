import { test } from "node:test";
import assert from "node:assert/strict";
// ⛔⛔ Required, not decorative — the convention `mutationSweepKill.test.ts` set.
// @ts-expect-error — untyped tool module, imported so the REAL helpers are tested
import { ambiguityNote, capLine, excludeRefusal, joinStreams, progress, recordOrder, siteRef, sliceLine } from "../tools/mutation-sweep.mjs";

/**
 * ⛔ THE SWEEP'S OWN LOG TEXT, PINNED — owner's ruling. The 2026-09-18 self-sweep left seventeen
 * rows open in `tools/mutation-sweep.mjs`: `+ 1` → `+ 2` in the counters and line numbers a person
 * reads, two boundaries on the `EXCLUDE` refusal, one on joining the runner's output, one on the
 * `NOT RUN` warning, and two in the record's sort. Each assertion below is the one that row lacked.
 */

test("⛔ counters and line numbers count from 1 — exactly", () => {
  assert.equal(progress(0, 40, "killed"), "1/40 killed");
  assert.equal(progress(39, 40, "x"), "40/40 x");
  assert.equal(siteRef("src/a.ts", 0), "src/a.ts:1");
  assert.equal(siteRef("src/a.ts", 311), "src/a.ts:312");
});

test("⛔ an ambiguous site names the line it took, 1-based, and the evidence it used", () => {
  const row = { rel: "src/pdf.ts", occ: 1, line: 90 };
  assert.equal(ambiguityNote(2, row, 99, "occ"), "   ⚠ 2 identical lines in src/pdf.ts; taking :100 by occ=1");
  // ⚠ The other branch — the one an inverted `by === "occ"` would swap in.
  assert.match(ambiguityNote(2, row, 99, "nearest"), /taking :100 nearest the recorded :90 — ⛔ NO `occ`/);
});

test("⛔ a SLICE prints its absolute, 1-based, inclusive range", () => {
  assert.equal(sliceLine({ idx: 2, of: 4, start: 25, end: 50 }, 100, 25), "SLICE 2/4 — mutants 26..50 of 100 (25 in this slice)");
});

test("⛔ 'NOT RUN' appears only when something did not run", () => {
  assert.equal(capLine("tools/x.mjs", 45, 45), "  tools/x.mjs: 45 of 45");
  assert.equal(capLine("tools/x.mjs", 45, 107), "  tools/x.mjs: 45 of 107  ⚠ 62 NOT RUN — raise CAP to cover them");
});

test("⛔ EXCLUDE refuses a filter that matched nothing, or dropped MOST of the suite — and only those", () => {
  assert.match(excludeRefusal("pin", 10, 10, 0) ?? "", /matched NO test file of 10/);
  assert.match(excludeRefusal("wide", 10, 4, 6) ?? "", /dropped 6 of 10 test files — that is not a filter, it is a hole/);
  // ⚠ The boundary: exactly half kept is a filter, not a hole.
  assert.equal(excludeRefusal("half", 10, 5, 5), null);
  assert.equal(excludeRefusal("one", 10, 9, 1), null);
});

test("⚠ the runner's streams join with no blank line for an empty one", () => {
  assert.equal(joinStreams("out", ""), "out");
  assert.equal(joinStreams("", "err"), "err");
  assert.equal(joinStreams("out", "err"), "out\nerr");
  assert.equal(joinStreams(undefined, undefined), "");
});

test("⚠ the record sorts by status, then file, then LINE — ties on file fall to the line", () => {
  const rank = { open: 0, closed: 3 };
  const at = (status: string, rel: string, line: number) => ({ status, rel, line });
  assert.ok(recordOrder(at("open", "b.ts", 1), at("closed", "a.ts", 1), rank) < 0, "status comes first");
  assert.ok(recordOrder(at("open", "a.ts", 9), at("open", "b.ts", 1), rank) < 0, "then the file");
  // ⚠ Same file both ways round: an `a.rel <= b.rel` or `a.rel >= b.rel` would decide these by file.
  assert.ok(recordOrder(at("open", "a.ts", 9), at("open", "a.ts", 2), rank) > 0, "a later line sorts after");
  assert.ok(recordOrder(at("open", "a.ts", 2), at("open", "a.ts", 9), rank) < 0, "an earlier line sorts before");
});
