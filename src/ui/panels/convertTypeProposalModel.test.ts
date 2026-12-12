/**
 * §2.2's conversion proposal — the pure half.
 *
 * ⚠ Tested here and not through the component because the runner globs
 * `src/**\/*.test.ts` and `.tsx` is not collected, which is why the mapping
 * lives outside the component at all.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conversionAppliedNote, conversionCaveat, conversionItems, conversionSummary, isConversionProposal, type ConvertTypeResult } from "./convertTypeProposalModel";

const lossy: ConvertTypeResult = {
  column: "Ref",
  from: "text",
  to: "number",
  clean: 1,
  coerced: 0,
  emptied: 2,
  blank: 3,
  needsConfirmation: true,
  samples: [
    { rowId: "row_a", from: "Phase 1", to: null, note: '"Phase 1" is not a number' },
    { rowId: "row_b", from: "1,200", to: 1200, note: "" },
  ],
};

const clean: ConvertTypeResult = {
  ...lossy,
  clean: 4,
  emptied: 0,
  needsConfirmation: false,
  samples: [],
};

test("the guard narrows a conversion and nothing else", () => {
  assert.equal(isConversionProposal(lossy), true);
  assert.equal(isConversionProposal(null), false);
  assert.equal(isConversionProposal({ to: "number" }), false, "too loose — `to` alone is common");
  // ⚠ A data-date proposal must NOT match, or it would render with a button
  // that converts a column. The mirror of `isDateProposal`'s own note.
  assert.equal(
    isConversionProposal({ change: { dataDate: "2026-01-01" }, changes: [], projectFinish: {} }),
    false,
  );
});

test("⚠ an emptied sample is marked as loss, a coerced one is not", () => {
  const items = conversionItems(lossy);
  assert.equal(items[0].emphasis, true, "the emptied cell must read as loss");
  assert.equal(items[0].trailing, "emptied");
  assert.match(String(items[0].detail[0]), /emptied/);

  // ⚠ `false`, not `undefined` — `emphasis` is optional on ProposalItem and a
  // coerced value is deliberately marked "not loss" rather than left unsaid.
  assert.equal(items[1].emphasis, false);
  assert.equal(items[1].trailing, "coerced");
  assert.match(String(items[1].detail[0]), /stored as 1200/);
});

test("⚠⚠ the summary LEADS with the loss when there is one", () => {
  const s = conversionSummary(lossy);
  // convert.ts: "a preview that leads with successes buries the only line that
  // matters". The emptied count must appear before the clean count.
  assert.ok(s.indexOf("EMPTIED") < s.indexOf("convert cleanly"), s);
  assert.match(s, /2 cells would be EMPTIED/);
  // ⚠ Already-empty cells are reported and never counted as loss.
  assert.match(s, /3 already empty/);
});

test("a lossless conversion says so plainly rather than warning anyway", () => {
  const s = conversionSummary(clean);
  assert.match(s, /No cell would be emptied/);
  assert.doesNotMatch(conversionCaveat(clean), /CLEARED/);
  assert.match(conversionCaveat(clean), /Nothing is lost/);
});

test("⚠ the caveat names the number that will be cleared — §2.2's second confirmation", () => {
  assert.match(conversionCaveat(lossy), /2 cells cannot be read as number and will be CLEARED/);
  // Singular reads correctly too — "1 cells" in a destructive warning undermines it.
  assert.match(conversionCaveat({ ...lossy, emptied: 1 }), /1 cell cannot be read/);
});

test("⛔⛔ the APPLIED note — the twin of the caveat above, and it had no test", () => {
  /**
   * ⚠⚠ **Both mutants at `conversionAppliedNote`'s one line survived sweep
   * thirteen, and the caveat two functions up carries the IDENTICAL
   * pluralisation and is tested.** `conversionCaveat` has *"the caveat names the
   * number that will be cleared"*; the note a person reads AFTERWARDS had
   * nothing. **A test written for one twin is never re-run against the other**,
   * which is the shape `pdf.ts` produced deciding bold at `>= 600` in two
   * places, and the shape `regions.ts` produced for the title block against the
   * legend — three instances in one sweep.
   */
  // `> 0` → `>= 0`: a clean conversion would announce " 0 cells cleared."
  const cleanNote = conversionAppliedNote(clean);
  assert.ok(!/cleared/.test(cleanNote), `a lossless conversion reported clearing: ${cleanNote}`);
  assert.match(cleanNote, /is now number/);

  // `=== 1` → `!== 1`: the pluralisation inverts, giving "1 cells" and "2 cell".
  assert.match(conversionAppliedNote({ ...lossy, emptied: 1 }), /\b1 cell cleared\./);
  assert.match(conversionAppliedNote({ ...lossy, emptied: 2 }), /\b2 cells cleared\./);

  // ⚠ And it still says how to get back, which is what makes §2.2's
  // "accepting converts the whole column" survivable.
  assert.match(conversionAppliedNote(lossy), /Undo restores/);
});

/* ── the whole sentence, not a fragment of it ──────────────────────────────── */

/**
 * ⛔⛔ **THE ASSERTIONS ABOVE MATCH FRAGMENTS, WHICH LEAVES THE JOINS UNGUARDED.**
 * `tools/formatter-audit.mjs` flagged both of these as asserted only LOOSELY. Every existing check
 * is a `match` on the part that carries the meaning — `/CLEARED/`, `/Nothing is lost/`,
 * `/\b2 cells cleared\./` — so the wording BETWEEN them, and the order, and any sentence added or
 * lost between two checked ones, are all unpinned.
 *
 * ⚠⚠ **THIS IS A DATA-LOSS WARNING.** `conversionCaveat`'s lossy branch is the only thing telling
 * a person that accepting will CLEAR cells that cannot be read as the new type. Both branches are
 * pinned whole, and the singular is pinned separately — the plural rule is a real defect class
 * here, not a hypothetical: `io/fidelity.ts` shipped "1 events" for the length of a session.
 *
 * ⚠ Pure functions of their input, so there is no clock to inject and nothing to make deterministic.
 */

test("⛔⛔ the conversion caveat is pinned WHOLE — both branches and the singular", () => {
  assert.equal(
    conversionCaveat(lossy),
    "⚠ 2 cells cannot be read as number and will be CLEARED. " +
      "Accepting converts the whole column. Undo restores it.",
  );
  assert.equal(
    conversionCaveat(clean),
    "Nothing is lost — every value can be read as number. " +
      "Accepting converts the whole column. Undo restores it.",
  );
  assert.equal(
    conversionCaveat({ ...lossy, emptied: 1 }),
    "⚠ 1 cell cannot be read as number and will be CLEARED. " +
      "Accepting converts the whole column. Undo restores it.",
  );
});

test("⛔⛔ the applied note is pinned WHOLE — both branches and the singular", () => {
  assert.equal(
    conversionAppliedNote(lossy),
    "Ref is now number. 2 cells cleared. Undo restores the previous type and its values.",
  );
  assert.equal(
    conversionAppliedNote(clean),
    "Ref is now number. Undo restores the previous type and its values.",
  );
  assert.equal(
    conversionAppliedNote({ ...lossy, emptied: 1 }),
    "Ref is now number. 1 cell cleared. Undo restores the previous type and its values.",
  );
});
