/**
 * The mutation sweep's ENUMERATOR and its RECORD WRITE-BACK.
 *
 * ## ⛔⛔ THE INSTRUMENT THAT DECIDES WHETHER EVERYTHING ELSE IS TESTED WAS ITSELF
 * TESTED IN ONE PLACE
 *
 * `mutationSweepKill.test.ts` covers `runVerdict` and `runRunner` — how a mutant
 * is judged. Nothing covered **which sites a sweep looks at** (`OPS`, `isCode`,
 * `sitesOf`, `pickSite`) or **what a `--verify` writes back** (`mergeResolved`,
 * `restampChanged`), and those are the halves whose failures are silent:
 *
 * - A wrong enumeration makes every "swept clean" claim smaller than it reads,
 *   and `coverage-remainder.mjs` keeps a hand-measured control per file precisely
 *   because the two enumerators must agree.
 * - A wrong write-back corrupts a 1023-row record in place. Both of the bugs the
 *   source documents here did exactly that: four rows for one duplicated line
 *   collapsed into one, and a pass that confirmed every status silently deleted
 *   the ARGUMENT behind each of them.
 *
 * ⚠ Measured 2026-09-17: `tools/mutation-sweep.mjs` is the largest unswept file
 * in the tree at 101 sites. These tests are what make sweeping it mean something.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error — untyped tool module, imported so the REAL functions are tested
import { OPS, isCode, sitesOf, pickSite, mergeResolved, restampChanged, generateMutants } from "../tools/mutation-sweep.mjs";

type Row = Record<string, unknown>;

/** ⚠ The generator is imported from an untyped `.mjs`, so its rows are shaped here. */
type Mutant = { rel: string; line: number; i: number; from: string; to: string; mutatedLine: string };
const mutantsOf = (rel: string, lines: string[]): Mutant[] => generateMutants(rel, lines) as Mutant[];

/* -- the enumerator: which sites a sweep can see --------------------------- */

test("⛔⛔ `isCode` REFUSES PROSE — a comment line is not a site", () => {
  /*
   * The whole repository's recurring defect, in the one tool that exists to find
   * it: mutating a comment proves nothing, and a sweep that counted comment lines
   * would report a bigger enumeration than the product has.
   */
  assert.equal(isCode("  if (a === b) return;"), true);
  assert.equal(isCode("// if (a === b) return;"), false, "a line comment is not code");
  assert.equal(isCode("/* if (a === b) return; */"), false, "a block comment opener is not code");
  assert.equal(isCode(" * if (a === b) return;"), false, "a docblock continuation is not code");
  assert.equal(isCode("   "), false, "blank is not code");
  assert.equal(isCode(""), false);

  /*
   * ⚠⚠ THE KNOWN LIMIT, asserted so it is a decision rather than a surprise: a
   * TRAILING comment is code, and a line that merely CONTAINS `//` after real
   * code is mutated. That is correct — the code on it is real — but it means the
   * `//` inside a string or a URL is inside a line this will happily mutate.
   */
  assert.equal(isCode("const x = 1; // === matters here"), true, "code with a trailing comment is code");
});

test("⛔⛔ EVERY OPERATOR CHANGES THE LINE, and both boundary DIRECTIONS exist", () => {
  /*
   * An operator that rewrote a line to itself would generate a mutant identical
   * to the original: it can never be killed, it inflates the enumeration, and it
   * reads in a report as a survivor proving the suite is weak.
   */
  const sample =
    "if (a <= b && c >= d && e < f && g > h && x === y && p !== q) return Math.min(m, n) + 1 - 1 + Math.max(r, s);";
  for (const [re, to] of OPS as [RegExp, string][]) {
    const found = sample.match(new RegExp(re.source, "g"));
    assert.ok(found, `no sample text exercises ${re} — the control would be blind to it`);
    assert.notEqual(found[0], to, `${re} → ${JSON.stringify(to)} rewrites a line to itself`);
  }

  /*
   * ⚠⚠ BOTH DIRECTIONS on a comparison, which is the property that matters and is
   * not obvious from the list: `<=` is WEAKENED to `<`, and a bare ` < ` is
   * STRENGTHENED to ` <= `. A sweep with only one direction can find a guard that
   * is too tight and never one that is too loose — half the boundary space, and
   * the half that ships.
   */
  const shapes = (OPS as [RegExp, string][]).map(([re, to]) => `${re.source}|${to}`);
  assert.ok(shapes.includes("<=|<"), "a <= must be weakened");
  assert.ok(shapes.includes(" < | <= "), "and a bare < strengthened");
  assert.ok(shapes.includes(">=|>") && shapes.includes(" > | >= "), "both, for the other comparison too");

  // ⚠ `&&` → `||` is deliberately one-directional: `||` → `&&` is the same edit
  // read from the other side, and both would double every boolean line's mutants.
  assert.equal(shapes.filter((x) => x.startsWith(" && ")).length, 1);
  assert.equal(shapes.filter((x) => x.startsWith(" || ")).length, 0);
});

/* -- site identity: which COPY of a duplicated line a row is about --------- */

const FILE = [
  "// a comment holding rows.find((x) => x.id === id)",
  "const one = rows.find((x) => x.id === id);",
  "",
  "const two = rows.find((x) => x.id === id);",
  " * a docblock line with rows.find((x) => x.id === id)",
  "const three = rows.find((x) => x.id === id);",
];
const DUP = "const one = rows.find((x) => x.id === id);".trim();

test("⛔⛔ `sitesOf` FINDS EVERY COPY AND NO PROSE", () => {
  /*
   * The comment and the docblock line both CONTAIN the expression. If either were
   * counted, a row would be assigned to a line no mutation can change, and the
   * mutant would survive forever with nothing wrong with the product.
   */
  const sites = sitesOf(FILE, DUP);
  assert.deepEqual(sites, [1], "only the exact code line, and `const one` is the only exact match");

  const exact = sitesOf(
    ["const x = 1;", "// const x = 1;", "const x = 1;", "  const x = 1;"],
    "const x = 1;",
  );
  assert.deepEqual(exact, [0, 2, 3], "three code copies — including the indented one, which TRIMS equal");
});

test("⛔⛔ `pickSite` USES `occ`, NOT THE LINE NUMBER — the loss that hid for a whole pass", () => {
  /*
   * ⚠⚠ The recorded failure: the write-back keyed on `rel|from|to`, so four rows
   * for four copies of one line were written back all carrying the LAST one's
   * number. Nearest-wins then sent all four to that one site: it was re-tested
   * four times and the other three were never touched again.
   * ▶ **A narrowed verify looks exactly like a clean one**, which is why `occ` is
   * an ORDINAL among the copies and not a line.
   */
  const sites = [10, 20, 30, 40];
  assert.deepEqual(pickSite(sites, { occ: 0, line: 41 }), { index: 10, by: "occ" }, "occ wins over a nearer line");
  assert.deepEqual(pickSite(sites, { occ: 3, line: 11 }), { index: 40, by: "occ" });

  // ⚠ Rows written BEFORE `occ` existed have to keep working: nearest-wins.
  assert.deepEqual(pickSite(sites, { line: 22 }), { index: 20, by: "nearest" }, "no occ falls back to nearest");
  assert.deepEqual(pickSite([10], { line: 999 }), { index: 10, by: "only" }, "a single site says so");

  /*
   * ⚠ An `occ` the file no longer has — copies were deleted — must NOT index off
   * the end. It falls back rather than throwing, because a shrunken file is an
   * ordinary event and losing the row entirely would retire a real survivor.
   */
  assert.deepEqual(pickSite(sites, { occ: 9, line: 31 }), { index: 30, by: "nearest" }, "a stale occ falls back");
  assert.deepEqual(pickSite(sites, { occ: -1, line: 31 }), { index: 30, by: "nearest" });

  /*
   * ⛔⛔ **EXACTLY ONE PAST THE END — the boundary `occ: 9` cannot see.**
   *
   * `row.occ < sites.length` survived the 2026-09-18 sweep as `<=`, because every
   * fixture above is either well inside the range or wildly outside it. At
   * `occ === sites.length` the mutant takes the `occ` branch and returns
   * `sites[4]`, which is **`undefined`** — so the row maps to no line at all, and
   * `--verify` would re-apply it against whatever `undefined` indexes into.
   * ⚠ A row whose site is `undefined` is worse than a row that fell back: the
   * fallback re-tests the wrong copy, this one re-tests nothing while reporting a
   * verdict.
   */
  assert.deepEqual(
    pickSite(sites, { occ: 4, line: 31 }),
    { index: 30, by: "nearest" },
    "⛔ occ ONE past the end must fall back, not index off the array",
  );
  assert.equal(pickSite(sites, { occ: 4, line: 31 }).index !== undefined, true, "and never returns undefined");
});

test("⛔⛔ NEAREST-WINS IS A TIE-BREAK, AND THE THREE MUTANTS IN IT ALL CHANGE WHICH ROW IS RE-TESTED", () => {
  /**
   * `pickSite`'s fallback is one line carrying three separate decisions, and the
   * 2026-09-18 sweep left all three alive:
   *
   * ```
   * sites.reduce((a, b) => (Math.abs(b + 1 - row.line) < Math.abs(a + 1 - row.line) ? b : a))
   *                                      ↑                          ↑          ↑
   *                                    b + 2                      a + 2       <=
   * ```
   *
   * ⚠⚠ **`+ 1` IS THE 0-BASED-INDEX-TO-LINE-NUMBER CONVERSION**, on both sides, and
   * it has to be the same on both or the comparison is between a line number and
   * something that is not one. ⛔ The existing fixtures all sit far from a
   * boundary, where being off by one changes nothing — the shape this repository
   * has now measured seven times.
   */

  // ⛔ THE TIE. Line 16 is equidistant from sites 10 and 20 (both 5 away). `<`
  // keeps the FIRST; `<=` would take the last, silently moving which copy a row
  // re-tests whenever a row sits midway between two.
  assert.equal(pickSite([10, 20], { line: 16 }).index, 10, "⛔ a tie must keep the earlier site");

  // ⚠ And it is a genuine tie rather than a near miss — asserted, so the fixture
  // cannot rot into an ordinary comparison without failing.
  assert.equal(Math.abs(10 + 1 - 16), Math.abs(20 + 1 - 16), "the fixture really is equidistant");

  /*
   * ⛔ THE CONVERSION, both sides. Site 3 IS line 4, so a row recorded at line 3
   * is nearest to site... 3 by one, and site 0 by three. Shifting either side by
   * one flips it to site 0 — a row re-tested against a line three away.
   */
  assert.equal(pickSite([0, 3, 7], { line: 3 }).index, 3, "⛔ +1 on the candidate is the index→line conversion");
  assert.equal(pickSite([0, 3, 7], { line: 4 }).index, 3, "⚠ and site 3 is exactly line 4");
});

/* -- the write-back: a 1023-row record, rewritten in place ----------------- */

test("⛔⛔ `mergeResolved` MATCHES BY IDENTITY — four copies of one line stay four rows", () => {
  /*
   * The key used to be `rel|from|to`, which carries no site. Four rows describing
   * four DIFFERENT copies hashed to one entry, `new Map` kept the last, and all
   * four were written back carrying that one's line.
   */
  const rows: Row[] = [
    { rel: "a.ts", from: "x === y", to: "x !== y", line: 10, status: "open" },
    { rel: "a.ts", from: "x === y", to: "x !== y", line: 20, status: "open" },
    { rel: "a.ts", from: "x === y", to: "x !== y", line: 30, status: "open" },
  ];
  const merged = rows.map((r, i) => ({ ...r, of: r, status: ["closed", "open", "gone"][i] }));
  const out = mergeResolved(rows, merged) as Row[];

  assert.deepEqual(out.map((r) => r.line), [10, 20, 30], "⛔ every row keeps its OWN line");
  assert.deepEqual(out.map((r) => r.status), ["closed", "open", "gone"], "and its own new status");
  assert.equal(out.length, 3, "nothing was collapsed");
  assert.ok(!("of" in out[0]), "the back-pointer does not survive into the record");
});

test("⛔⛔ `note` IS CARRIED FORWARD — the status is the cheap half", () => {
  /*
   * A run that confirmed every status also silently deleted the ARGUMENT behind
   * each of them: twenty-four equivalence proofs and every "left open because",
   * gone from the one file that exists to hold them. Anyone can re-derive `open`
   * by re-running the mutant; nobody can re-derive WHY it cannot be killed.
   */
  const row: Row = { rel: "a.ts", from: "p", to: "q", line: 1, status: "open", note: "equivalent because …" };
  const out = mergeResolved([row], [{ ...row, of: row, status: "open" }]) as Row[];
  assert.equal(out[0].note, "equivalent because …", "the reasoning survives a confirming pass");
});

test("⛔⛔ `refusedBy` IS DROPPED WHEN THE ROW STOPS BEING REFUSED", () => {
  /*
   * The same spread that preserves `note` also preserved fields that had stopped
   * being true: seven rows carried a `refusedBy` they had outgrown, one of them a
   * `gone` row. ⚠ Both directions are asserted — a row still refused must KEEP it,
   * or this "fix" would delete the field that explains the refusal.
   */
  const was: Row = { rel: "a.ts", from: "p", to: "q", line: 1, status: "refused", refusedBy: "tsc" };
  const killed = mergeResolved([was], [{ ...was, of: was, status: "closed" }]) as Row[];
  assert.ok(!("refusedBy" in killed[0]), "a row that is no longer refused must not name a gate");

  const still = mergeResolved([was], [{ ...was, of: was, status: "refused" }]) as Row[];
  assert.equal(still[0].refusedBy, "tsc", "⚠ a still-refused row keeps the gate that refuses it");
});

test("⛔⛔ `restampChanged` BANNERS A ROW WHOSE STATUS MOVED — prose must not outlive it", () => {
  /*
   * Measured 2026-09-04: a pass reclassified two rows `refused` → `closed` and
   * both came out describing themselves wrongly — one sat `closed` under a note
   * reading "⛔ REFUSED by tsc — NOT a survivor", the other `closed` with no note
   * at all. A row that explains the opposite of its own status is worse than one
   * that explains nothing.
   */
  const before: Row[] = [
    { rel: "a.ts", status: "refused", note: "REFUSED by tsc" },
    { rel: "b.ts", status: "open" },
    { rel: "c.ts", status: "open", note: "left open because …" },
  ];
  const after: Row[] = [
    { rel: "a.ts", status: "closed", note: "REFUSED by tsc" },
    { rel: "b.ts", status: "closed" },
    { rel: "c.ts", status: "open", note: "left open because …" },
  ];
  const out = restampChanged(before, after, "2026-09-17") as Row[];

  assert.match(String(out[0].note), /RECLASSIFIED `refused` → `closed`/, "the move is stated");
  assert.match(String(out[0].note), /read it as history/, "and the stale argument is marked as history");
  assert.match(String(out[0].note), /REFUSED by tsc/, "⚠ without destroying it — it is evidence");
  assert.match(String(out[1].note), /still needs one/, "a row with no argument is told it needs one");

  // ⛔ THE DISCRIMINATOR: an UNCHANGED row is untouched. Bannering every row would
  // make the banner meaningless and rewrite 1023 notes on every verify.
  assert.equal(out[2].note, "left open because …", "an unmoved status gets no banner");
  assert.equal(out[2].status, "open");
});

/* -- 2026-09-18: the generator, where ten survivors lived ------------------- */

/**
 * ⛔⛔ `generateMutants` DECIDES WHAT A MUTANT IS AND WHAT LINE IT CLAIMS.
 *
 * It sat inside `sweep()` — an async function that runs the whole suite once per
 * mutant — so nothing could call it, and `coverage-remainder.mjs` had to RESTATE
 * the type-declaration skip rather than import it, which its own comment calls
 * "the one place this file can drift from the sweep". The 2026-09-18 self-sweep
 * found ten living mutants in the loop.
 */

/** ⚠ Code, a one-line type alias, a braced interface, then code again — so the
 *  skip has a start, an end, a nesting level and both sides to get wrong. */
const FIXTURE = [
  "const before = a === b;",           // 1  a real site
  "export type Op = '<=' | '>=';",     // 2  a type: skipped, and it CONTAINS operators
  "const between = c > d;",            // 3  a real site, after the alias closed
  "interface Shape {",                 // 4  a type: skipped
  "  gap: number;",                    // 5  inside it
  // ⛔⛔ 6 CARRIES A REAL OPERATOR, and that is the whole reason the fixture works.
  // With `nested: { deep: boolean };` here, TWO of the skip's mutants were
  // invisible: both end the declaration early at line 5's semicolon, and line 6 had
  // nothing mutable in it, so the generator produced the same output either way.
  '  nested: { deep: boolean } | { flat: "a <= b" };',  // 6  braces that must not end it
  "}",                                 // 7  the close
  "const after = e < f;",              // 8  a real site, after the interface closed
];

test("⛔⛔ EVERY MUTANT CARRIES THE LINE IT CAME FROM — `i + 1`, and nothing else in the record fixes it", () => {
  /*
   * ⚠⚠ Unlike `--verify`'s copy of this defect there is no earlier correct value
   * to disagree with: as `i + 2` the whole record is one line off FROM BIRTH, and
   * every consumer of it inherits the error silently.
   */
  const got = mutantsOf("x.ts", FIXTURE);
  assert.ok(got.length > 0, "the control: this fixture yields mutants at all");
  for (const m of got) {
    assert.equal(
      FIXTURE[m.line - 1].trim(),
      m.from,
      `⛔ mutant claims line ${m.line}, whose text is ${JSON.stringify(FIXTURE[m.line - 1])} and not ${JSON.stringify(m.from)}`,
    );
    assert.equal(m.i, m.line - 1, "`i` is the 0-based index and `line` its 1-based twin");
  }
  assert.deepEqual([...new Set(got.map((m) => m.line))].sort((a, b) => a - b), [1, 3, 8], "only the CODE lines");
});

test("⛔⛔ TYPE DECLARATIONS ARE SKIPPED — and the skip has four separate ways to be wrong", () => {
  /**
   * A mutation inside a `type` or `interface` changes a TYPE and nothing else, so
   * the bare runner cannot see it — it comes back SURVIVED and is filed as a gap
   * that no test could ever close. ⚠ `tsc` inside `npm test` already guards that
   * ground, which is why skipping costs nothing.
   *
   * ⛔ The four decisions, all invertible and none visible in a mutant COUNT alone:
   * where a declaration starts, whether we are inside one, how a brace moves the
   * depth, and where it ends.
   */
  const got = mutantsOf("x.ts", FIXTURE);
  const lines = got.map((m) => m.line);

  // ⛔ THE ALIAS CONTAINS `<=` AND `>=` — real operator text, skipped because of
  // WHERE it is. If the start test inverts, these become mutants.
  assert.ok(!lines.includes(2), "⛔ the type alias was mutated");
  assert.ok(!lines.includes(4) && !lines.includes(5) && !lines.includes(7), "⛔ the interface body was mutated");
  assert.ok(
    !lines.includes(6),
    "⛔⛔ line 6 is INSIDE the interface and carries a real operator — the declaration must not have " +
      "ended at line 5's semicolon, and its own nested braces must not have closed it",
  );

  /*
   * ⚠⚠ THE HALF THAT MAKES THE ABOVE MEAN SOMETHING: the skip must END. If
   * `typeDepth` never returns to null the rest of the file is skipped too, and a
   * test that only checked "types are not mutated" would pass against a generator
   * that mutated NOTHING.
   */
  assert.ok(lines.includes(1), "code BEFORE the first declaration still mutates");
  assert.ok(lines.includes(3), "⛔ the one-line alias must close at its `;` — code after it mutates");
  assert.ok(lines.includes(8), "⛔ the interface must close at its `}` — and its NESTED braces must not close it early");
});

test("⚠⚠ ONE OCCURRENCE AT A TIME, AND A NO-OP REPLACEMENT IS NOT A MUTANT", () => {
  /*
   * ⚠ A line carrying an operator twice yields TWO mutants, each changing one
   * position — the compound-mutant defect fixed 2026-09-02, pinned here because the
   * generator is now reachable.
   */
  // ⚠ NO `&&` IN THE FIXTURE. The first version used `a === b && c === d` and got
  // THREE mutants, because `&&` → `||` is an operator pair too — a fixture that
  // measured the operator table rather than the one-per-occurrence rule.
  const two = mutantsOf("x.ts", ["const both = f(a === b, c === d);"]);
  assert.equal(two.length, 2, `a line with two sites of ONE operator yields two mutants, got ${two.length}`);
  assert.notEqual(two[0].to, two[1].to, "and they differ — each changes a different position");
  for (const m of two) {
    assert.notEqual(m.to, m.from, "⛔ a mutant identical to its source is not a mutant");
  }

  // ⚠ The control on the whole file: no mutant may equal the line it came from.
  for (const m of mutantsOf("x.ts", FIXTURE)) assert.notEqual(m.to, m.from);
});

test("⚠ the loop stops at the end of the file", () => {
  // ⚠ `i <= lines.length` reads one past the end and calls `.trim()` on undefined.
  // An empty file and a file whose last line is a site are the two ways to see it.
  assert.doesNotThrow(() => mutantsOf("x.ts", []));
  assert.deepEqual(mutantsOf("x.ts", []), [], "no lines, no mutants");
  assert.doesNotThrow(() => mutantsOf("x.ts", ["const last = a === b;"]));
  assert.equal(mutantsOf("x.ts", ["const last = a === b;"]).length, 1, "the LAST line still yields its mutant");
});
