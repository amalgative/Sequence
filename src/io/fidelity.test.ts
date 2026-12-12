/**
 * The fidelity report's SUMMARY LINE — `spec.md` §17.3.
 *
 * ⚠⚠ **`fidelity.ts` had no test file of its own until 2026-09-09.** It was reached by 78 test
 * files and asserted by several — `csv.test.ts`, `exporters.test.ts`, `exportFidelity.test.ts` —
 * but every one of them asserts over `report.entries` (the structured levels) or matches the
 * summary loosely for a UNIT WORD. **Nothing anywhere asserted the NUMBERS `summarize` prints.**
 *
 * ⛔⛔ Measured 2026-09-09, and this is why the file exists: inverting `summarize`'s own level
 * filter — `e.level === level` to `!==`, one character — makes a CLEAN import report
 * `5 rows from CSV · 8 approximated · 8 dropped · 8 preserved as-is`. **The full suite is green
 * under it.** `fidelity.ts`'s own header calls a false report of data loss *"the exact opposite"*
 * of what §17.3 is for and *"worse than saying nothing"*, and nothing could tell.
 *
 * ▶▶ The gap is the shape this record keeps finding: the entries are asserted, the ARTEFACT
 * rendered from them is not.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { ReportBuilder, needsAttention, summarize } from "./fidelity";

test("⛔⛔ a CLEAN report names NO losses — the counts in the summary are the level's own", () => {
  // Everything came across. §17.3's report must say so and nothing more.
  const rb = new ReportBuilder("CSV");
  rb.carried("rows", 5);
  rb.carried("durations", 3);
  const line = summarize(rb.build(5));

  assert.equal(line, "5 rows from CSV", `a clean import did not summarise cleanly: ${line}`);
  // ⚠ Asserted by NAME as well as by equality. The equality above is what actually fails under
  // the inverted filter, but a reader changing this line deliberately should still be told
  // which words are load-bearing: a clean import claiming a loss is the failure §17.3 exists
  // to prevent, and it is worse than no report at all.
  for (const word of ["approximated", "dropped", "preserved"]) {
    assert.ok(!line.includes(word), `a clean import reported "${word}"`);
  }
  assert.equal(needsAttention(rb.build(5)), false, "a clean import demanded attention");
});

test("⛔ each count in the summary is ITS OWN level, not the others", () => {
  // ⚠⚠ One entry per level, with DISTINCT counts, so a filter that selects the wrong level
  // cannot coincide with the right answer. Equal counts here would let the inversion pass.
  const rb = new ReportBuilder("CSV");
  rb.carried("rows", 9);
  rb.approximated("hierarchy", "flattened to a list", 1);
  rb.dropped("baselines", "no equivalent", 2);
  rb.preserved("odd cells", "kept as text", 4);
  const line = summarize(rb.build(9));

  assert.match(line, /\b1 approximated\b/, `the approximated count was not its own: ${line}`);
  assert.match(line, /\b2 dropped\b/, `the dropped count was not its own: ${line}`);
  assert.match(line, /\b4 preserved as-is\b/, `the preserved count was not its own: ${line}`);
  assert.equal(needsAttention(rb.build(9)), true, "a report that dropped work wanted no attention");
});

test("⚠ a count is the SUM of that level's entries, not the number of entries", () => {
  // `bump` aggregates by `${level}:${what}`, so two different `what`s at one level stay two
  // entries — and the summary must add their counts rather than count the rows.
  const rb = new ReportBuilder("Schedule XML");
  rb.dropped("baselines", "no equivalent", 2);
  rb.dropped("cost rates", "no equivalent", 3);
  const line = summarize(rb.build(7));
  assert.match(line, /\b5 dropped\b/, `two dropped entries did not sum: ${line}`);
});
