import { test } from "node:test";
import assert from "node:assert/strict";
import { checkColumnRules, formFromValidation, rulesParams, type ColumnRulesForm } from "./columnRules";

const blank: ColumnRulesForm = {
  required: false,
  unique: false,
  restrictToListValues: false,
  min: "",
  max: "",
  pattern: "",
  values: "",
};

test("§2.2 — the three typed rules make the round trip", () => {
  // The control. These are the three that could not be authored by clicking
  // anything before this module existed, so a round trip that loses them is the
  // whole defect back again.
  const form = formFromValidation({ min: 5, max: 20, pattern: "^[A-Z]{2}-\\d+$" });
  assert.deepEqual(
    { min: form.min, max: form.max, pattern: form.pattern },
    { min: "5", max: "20", pattern: "^[A-Z]{2}-\\d+$" },
  );
  const out = rulesParams(form);
  assert.ok(out.ok);
  assert.equal(out.params.min, 5);
  assert.equal(out.params.max, 20);
  assert.equal(out.params.pattern, "^[A-Z]{2}-\\d+$");
});

test("⚠⚠ a MINIMUM OF ZERO survives being opened and saved", () => {
  // `|| ""` would render a stored 0 as an empty box, so opening the dialog and
  // pressing OK would delete a rule the author never touched. "Empty" and "zero"
  // are different intentions and the form holds strings so it can tell them
  // apart.
  const form = formFromValidation({ min: 0 });
  assert.equal(form.min, "0", "a stored minimum of 0 opened as an empty box");
  const out = rulesParams(form);
  assert.ok(out.ok);
  assert.equal(out.params.min, 0, "a minimum of 0 was saved as something other than 0");
});

test("⚠⚠ a blank box CLEARS one rule — `undefined` would leave it standing", () => {
  // The action merges onto what is there, so `undefined` means "leave alone".
  // That is right for an agent changing one rule and wrong for a dialog, where
  // clearing a box is how a rule is removed. `clear: true` drops all six.
  const out = rulesParams({ ...blank, min: "5" });
  assert.ok(out.ok);
  assert.equal(out.params.min, 5);
  assert.equal(out.params.max, null, "an empty maximum came back as undefined, which merges to no change");
  assert.equal(out.params.pattern, null, "an empty pattern came back as undefined");
});

test("⚠⚠ a minimum above the maximum is REFUSED", () => {
  // Such a column rejects every value that will ever be typed into it, and
  // `validate()` says only "out of range" — the author sees a column that
  // accepts nothing and no reason why.
  const out = rulesParams({ ...blank, min: "10", max: "5" });
  assert.equal(out.ok, false);
  assert.match(out.ok === false ? out.error : "", /reject every value/);

  // ⚠ The control: equal bounds are a legitimate rule — exactly one value.
  assert.ok(rulesParams({ ...blank, min: "5", max: "5" }).ok, "min === max was refused");
});

test("a broken regular expression is refused at AUTHORING time", () => {
  // `validate()` catches it at CHECKING time and returns null, which is correct
  // there and would mean storing a rule that is never once enforced.
  const out = rulesParams({ ...blank, pattern: "^[unclosed" });
  assert.equal(out.ok, false);
  assert.match(out.ok === false ? out.error : "", /valid regular expression/);
});

test("⚠ a non-numeric bound is refused, and says which box", () => {
  const out = rulesParams({ ...blank, min: "abc" });
  assert.equal(out.ok, false);
  assert.match(out.ok === false ? out.error : "", /Minimum/);
  // ⚠ Infinity parses as a finite-looking number to `Number()` but bounds
  // nothing; NaN rejects everything. Both are refused rather than stored.
  assert.equal(rulesParams({ ...blank, max: "Infinity" }).ok, false);
  assert.equal(rulesParams({ ...blank, max: "NaN" }).ok, false);
});

test("⚠ whitespace is not a rule", () => {
  // A box holding only spaces reads as empty to the person looking at it, and
  // `Number(" ")` is 0 — so trimming last would store a minimum of zero that
  // nobody typed.
  const out = rulesParams({ ...blank, min: "   ", pattern: "  " });
  assert.ok(out.ok);
  assert.equal(out.params.min, null);
  assert.equal(out.params.pattern, null);
});

test("the booleans are always sent, so unticking one removes it", () => {
  // They are not text, so there is no blank state for them: absent and false
  // mean the same thing to `validate()`. Sending them unconditionally is what
  // makes unticking a box in the dialog actually turn the rule off.
  const out = rulesParams(blank);
  assert.ok(out.ok);
  assert.equal(out.params.required, false);
  assert.equal(out.params.unique, false);
  assert.equal(out.params.restrictToListValues, false);
});

test("checkColumnRules passes a rule set with nothing wrong with it", () => {
  // ⚠ The control for the two guards above. A checker that refuses everything
  // would pass both of them and be useless.
  assert.equal(checkColumnRules({ min: 1, max: 10, pattern: "^a+$" }), null);
  assert.equal(checkColumnRules({}), null);
  // ⚠ One bound alone can never be a bad range, and must not be read as one.
  assert.equal(checkColumnRules({ min: 100 }), null);
  assert.equal(checkColumnRules({ max: -100 }), null);
});
