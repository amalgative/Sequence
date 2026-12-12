import { test } from "node:test";
import assert from "node:assert/strict";
import {
  QUANTITY_LINK_SCHEMA_VERSION,
  readQuantityLinkDocument,
  type ExportedLink,
  type QuantityLinkDocument,
} from "./quantityLink";
import {
  acceptQuantity,
  applyQuantityDocument,
  hasMoved,
  isOutOfDate,
  outOfDateText,
  quantityCellText,
  type QuantityBinding,
} from "./quantityBinding";
import { readFileSync, readdirSync, statSync } from "node:fs";
// ⚠ fileURLToPath, NEVER .pathname — this repo's path contains a SPACE.
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/**
 * §16.2's Build link — the half that is Sequence's.
 *
 * ⚠⚠ **The claim these hold down is the NON-DESTRUCTIVE one**, which is the only part of this
 * feature that can go wrong silently: *"the row is flagged out of date and shows old versus new.
 * It is never silently rewritten — a programme that changes because someone moved a wall, without
 * telling anyone, is worse than a stale one."*
 *
 * ⚠ Fixtures are deliberately far apart (12.5 → 31.75, three walls → one) so a mutation that
 * confused `accepted` with `incoming`, or a count with a value, cannot pass on rounding.
 */

const link = (over: Partial<ExportedLink> = {}): ExportedLink => ({
  id: "bld:link1",
  name: "Blockwork to sub-contract",
  measure: "volume",
  value: 12.5,
  unit: "m³",
  basisText: "measured on the wall's CENTRE LINE, gross — no deduction for openings",
  elementCount: 3,
  phase: "Existing",
  ...over,
});

const doc = (links: ExportedLink[]): QuantityLinkDocument => ({
  schemaVersion: QUANTITY_LINK_SCHEMA_VERSION,
  project: { name: "Riverside House", number: "2401" },
  links,
});

const bound = (over: Partial<QuantityBinding> = {}): QuantityBinding => ({
  rowId: "row_1",
  columnId: "col_qty",
  linkId: "bld:link1",
  accepted: link(),
  ...over,
});

test("⚠⚠ an import FLAGS a changed quantity and does not rewrite it", () => {
  // The clause, mechanically. A row priced at 12.5 m³ must still say 12.5 m³ after an import
  // that disagrees — the new number is shown BESIDE it, never in place of it.
  const { bindings, report } = applyQuantityDocument([bound()], doc([link({ value: 31.75 })]));
  assert.equal(bindings[0].accepted.value, 12.5);
  assert.equal(bindings[0].incoming?.value, 31.75);
  assert.equal(isOutOfDate(bindings[0]), true);
  // ⚠ Two decimals, not a trimmed "12.5" — a priced figure reads at a fixed precision.
  assert.equal(quantityCellText(bindings[0]), "12.50 m³");
  assert.deepEqual(report.flagged, [{ rowId: "row_1", was: "12.50 m³", now: "31.75 m³" }]);
});

test("⚠ accepting is the ONLY thing that changes what a row is worth", () => {
  const { bindings } = applyQuantityDocument([bound()], doc([link({ value: 31.75 })]));
  const accepted = acceptQuantity(bindings[0]);
  assert.equal(accepted.accepted.value, 31.75);
  assert.equal(accepted.incoming, undefined);
  assert.equal(isOutOfDate(accepted), false);
});

test("⚠⚠ a changed BASIS flags the row even when the number is identical", () => {
  // §14.3: centre-line and finish-face are different numbers meaning different things, and they
  // can coincide. A row silently re-based is the "changed without telling anyone" §16.2 refuses,
  // and a comparison on `value` alone would let it through.
  const { bindings, report } = applyQuantityDocument(
    [bound()],
    doc([link({ basisText: "measured on the FINISH FACE, gross — no deduction for openings" })]),
  );
  assert.equal(isOutOfDate(bindings[0]), true);
  assert.equal(report.flagged.length, 1);
  assert.match(outOfDateText(bindings[0]) ?? "", /FINISH FACE/);
});

test("⚠ a changed ELEMENT COUNT flags the row — the same total over fewer walls is not the same", () => {
  // It is also the signal that something was deleted in Build, which a value alone would hide:
  // two walls growing while a third vanished can land on the identical total.
  const { bindings } = applyQuantityDocument([bound()], doc([link({ elementCount: 1 })]));
  assert.equal(isOutOfDate(bindings[0]), true);
});

test("a quantity that has not moved leaves the row alone", () => {
  const { bindings, report } = applyQuantityDocument([bound()], doc([link()]));
  assert.equal(report.unchanged, 1);
  assert.equal(report.flagged.length, 0);
  assert.equal(isOutOfDate(bindings[0]), false);
});

test("⚠ a flagged row whose quantity comes BACK stops being flagged", () => {
  // Otherwise a wall moved and moved back leaves a permanent flag, and a flag that is never
  // right trains people to ignore the one that is.
  const flagged = { ...bound(), incoming: link({ value: 31.75 }) };
  const { bindings } = applyQuantityDocument([flagged], doc([link()]));
  assert.equal(isOutOfDate(bindings[0]), false);
  assert.equal(bindings[0].accepted.value, 12.5);
});

test("⚠ a link no row is bound to is REPORTED, never turned into a row", () => {
  // A quantity link is not a task. What work it represents, when it happens and what it costs
  // are Sequence's to author — inventing a row would be Build deciding the shape of a programme.
  const { bindings, report } = applyQuantityDocument(
    [bound()],
    doc([link(), link({ id: "bld:link2", name: "Plaster" })]),
  );
  assert.equal(bindings.length, 1);
  assert.deepEqual(report.unbound, [{ linkId: "bld:link2", name: "Plaster" }]);
});

test("⚠ a bound row whose link VANISHED keeps its quantity, and is reported", () => {
  // A link deleted in Build does not mean the work stopped existing. Zeroing a priced row
  // because a file no longer mentions it is the silent rewrite this section forbids.
  const { bindings, report } = applyQuantityDocument([bound()], doc([]));
  assert.equal(bindings[0].accepted.value, 12.5);
  assert.equal(isOutOfDate(bindings[0]), false);
  assert.deepEqual(report.missing, [{ rowId: "row_1", linkId: "bld:link1" }]);
});

test("⚠ a phase crosses as a NAME, and null when Build could not agree", () => {
  // FAMILY_LOG: what crosses is the NAME and nothing else. Build returns null rather than
  // picking one, and a change in that answer flags the row like any other.
  assert.equal(hasMoved(link(), link({ phase: null })), true);
  assert.equal(link().phase, "Existing");
});

test("⚠⚠ a document that does not parse is REFUSED, not half-read", () => {
  // This repo's own rule for the permission model — "a stored model that does not parse reads as
  // nothing is authored" — and it matters more here: half a quantity document would PRICE
  // whatever survived the misreading.
  const bad = readQuantityLinkDocument('{"schemaVersion":1,"project":{"name":"x"},"links":[]}');
  assert.ok("refused" in bad);
  assert.ok(!("refused" in readQuantityLinkDocument(JSON.stringify(doc([link()])))));
  assert.ok("refused" in readQuantityLinkDocument("not json at all"));
});

test("⚠ a version mismatch WARNS and still reads — the shape matched", () => {
  const read = readQuantityLinkDocument(
    JSON.stringify({ ...doc([link()]), schemaVersion: QUANTITY_LINK_SCHEMA_VERSION + 1 }),
  );
  assert.ok(!("refused" in read));
  assert.match(read.warning ?? "", /newer\s+Build/);
});

test("a count reads without a unit, and keeps its empty basis", () => {
  // §14.3: counting is not measuring, so the sentence is empty rather than borrowed — and the
  // cell must not invent a unit for it.
  const counted = link({ measure: "count", value: 12, unit: "", basisText: "" });
  assert.equal(quantityCellText({ ...bound(), accepted: counted }), "12");
});

test("⚠⚠ a MEASURE reads at two decimals even when it lands on a whole number", () => {
  // Found by driving the seam: a volume of exactly 3 rendered as "3 m³" beside an updated
  // "4.80 m³" — two precisions inside one §16.2 old-versus-new sentence, in the column whose
  // entire job is to compare those two numbers. A volume is not a different KIND of quantity for
  // happening to be whole; a count is, and stays an integer above.
  const whole = link({ value: 3 });
  assert.equal(quantityCellText({ ...bound(), accepted: whole }), "3.00 m³");
  const { bindings } = applyQuantityDocument(
    [{ ...bound(), accepted: whole }],
    doc([link({ value: 4.8 })]),
  );
  assert.equal(outOfDateText(bindings[0]), 
    "Out of date — was 3.00 m³, Build now says 4.80 m³ (measured on the wall's CENTRE LINE, gross — no deduction for openings).");
});

test("⚠⚠ exactly TWO things write a binding's `accepted`, and both are a person's act", () => {
  /**
   * ⚠⚠ **The guard for a claim that was FALSE FOR THREE WEEKS.**
   * `applyQuantityDocument`'s comment said `acceptQuantity` was "the only thing"
   * that changes what a row is worth. That was TRUE when written and went false
   * eighty minutes later, when `bindQuantity` landed writing `accepted: link`
   * directly — and re-binding REPLACES an existing binding, so it changes a
   * bound row's worth without `acceptQuantity`.
   *
   * ⚠⚠ **Nothing had ever re-read the comment.** That is the whole problem with
   * an exclusivity claim: unlike a test it is never run, and unlike `UNWIRED` it
   * is never swept — while being exactly the kind of statement the next session
   * ACTS on. Found by the exclusivity-claim sweep; this test is what stops it
   * going stale a second time.
   *
   * ⚠ A SOURCE assertion, deliberately. The claim is about which code exists,
   * not about what a call returns, and a behavioural test cannot see a third
   * writer added tomorrow. `keys.test.ts` greps source for the same reason.
   *
   * ⚠ The clause itself is intact: BOTH writers are a person's explicit act —
   * accepting a flagged change, or choosing a different Build quantity. §16.2
   * forbids a SILENT rewrite, not a deliberate one.
   */
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const files: string[] = [];
  const walk = (d: string) =>
    readdirSync(d).forEach((f) => {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f) && !f.includes(".test.")) files.push(p);
    });
  walk(root);

  const writers: string[] = [];
  for (const f of files) {
    readFileSync(f, "utf8")
      .split("\n")
      .forEach((line) => {
        // ⚠⚠ COMMENTS EXCLUDED FIRST. Without this the guard matched the very
        // comment explaining the defect — `NEXT_SESSION.md`'s `necking` trap,
        // where the natural probe for a gap matches the prose describing it.
        if (/^\s*(\*|\/\/)/.test(line)) return;
        // ⚠ `accepted:` as a WRITE — skip type declarations and unrelated locals
        // (`wire.ts` has an `accepted: SheetOp[]` accumulator that is not this).
        if (!/\baccepted:\s*(link|incoming|[a-z]\w*\.accepted)\b/.test(line)) return;
        writers.push(f.slice(root.length + 1));
      });
  }

  // ⚠ Instrument first: a regex matching nothing would make this pass for ever.
  assert.ok(writers.length > 0, "found no writers at all — the scan is broken");
  /**
   * ⚠ FILES and COUNT, never line numbers. A pinned line breaks on any edit
   * above it, which trains the next reader to update the number rather than ask
   * why it moved. The count catches a second writer added to a file already
   * listed; the file set catches one added anywhere else.
   */
  assert.deepEqual([...new Set(writers)].sort(), ["model/quantityBinding.ts", "store/sheetStore.ts"]);
  assert.equal(writers.length, 2, `expected exactly two writers, found:\n  ${writers.join("\n  ")}`);
});
