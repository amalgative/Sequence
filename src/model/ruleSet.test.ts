import { test } from "node:test";
import assert from "node:assert/strict";
import { FormatRuleSchema, type FormatRule } from "./formatting";
import { applyRuleSet, createRuleSet, parseRuleSets, RuleSetSchema } from "./ruleSet";
import { newId } from "./ids";

const mkRule = (name: string, format: Record<string, unknown> = { background: "#f00" }): FormatRule =>
  FormatRuleSchema.parse({ id: newId("rule"), name, format });

test("§3.8 — applying a standard ADDS to the existing list, never replaces it", () => {
  // The sentence this whole feature exists to honour: "a sheet that silently
  // lost its own formatting on import would be the worst possible outcome of a
  // helpful act."
  const mine = [mkRule("my amber"), mkRule("my red")];
  const standard = createRuleSet("House style", [mkRule("house blue")]);

  const after = applyRuleSet(mine, standard);
  assert.equal(after.length, 3);
  assert.deepEqual(after.slice(0, 2).map((r) => r.name), ["my amber", "my red"], "mine survived, in order");
  assert.equal(after[2].name, "house blue");
});

test("⚠ the standard lands at the END — the LOWEST precedence", () => {
  // §3.5 resolves first-match-per-property and §3.8 says order is the semantics,
  // so appending is what makes "adds" mean the sheet's own rules still win. An
  // imported standard that repainted a formatted programme would be the same
  // failure as losing the rules, arriving by a different route.
  const mine = [mkRule("mine")];
  const after = applyRuleSet(mine, createRuleSet("theirs", [mkRule("theirs")]));
  assert.equal(after[0].name, "mine", "the sheet's own rule keeps the winning position");
});

test("⚠ every applied rule gets a FRESH id, so a set can be applied twice", () => {
  // Rule ids key `sourceByProperty`, `updateRule`, `deleteRule` and `moveRule`.
  // Two rules sharing an id would make every one of those hit both.
  const standard = createRuleSet("House style", [mkRule("a"), mkRule("b")]);
  const once = applyRuleSet([], standard);
  const twice = applyRuleSet(once, standard);

  assert.equal(twice.length, 4);
  assert.equal(new Set(twice.map((r) => r.id)).size, 4, "four rules, four distinct ids");
  for (const r of twice) assert.ok(!standard.rules.some((s) => s.id === r.id), "no stored id leaked through");
});

test("⚠ a standard is a COPY — editing the sheet afterwards does not change it", () => {
  // Invariant 5: a standard is a document. If it aliased the sheet's array it
  // would silently drift with the sheet it happened to be captured from.
  const rules = [mkRule("original")];
  const standard = createRuleSet("Snapshot", rules);
  rules[0].name = "renamed after the fact";
  rules.push(mkRule("added after the fact"));

  assert.equal(standard.rules.length, 1);
  assert.equal(standard.rules[0].name, "original");
});

test("⚠ and applying does not alias either — editing the sheet leaves the standard alone", () => {
  const standard = createRuleSet("Snapshot", [mkRule("house")]);
  const applied = applyRuleSet([], standard);
  applied[0].name = "edited on the sheet";
  assert.equal(standard.rules[0].name, "house", "the standard is not a view onto the sheet");
});

test("applying an empty standard is a no-op rather than an error", () => {
  const mine = [mkRule("mine")];
  assert.deepEqual(applyRuleSet(mine, createRuleSet("empty", [])), mine);
});

test("a nameless standard gets a name rather than being saved blank", () => {
  assert.equal(createRuleSet("   ", []).name, "Untitled");
});

test("a standard round-trips through JSON unchanged", () => {
  const standard = createRuleSet("House style", [mkRule("a"), mkRule("b")]);
  const back = RuleSetSchema.parse(JSON.parse(JSON.stringify(standard)));
  assert.deepEqual(back, standard);
});

test("⚠ a saved blob survives one bad entry rather than losing every standard", () => {
  // Same reasoning as `parseTemplates`: a standard is DATA, so it can be
  // hand-edited or written by an older build.
  const good = createRuleSet("good", [mkRule("a")]);
  const json = JSON.stringify([good, { id: "not-an-id", name: 5 }, { nonsense: true }]);
  const parsed = parseRuleSets(json);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, "good");
});

test("⚠ a standard whose RULES are partly broken is dropped whole, not half-applied", () => {
  // A standard missing three of its eight rules is not the standard, and
  // applying it would look like it worked.
  const half = { id: newId("ruleset"), name: "half", rules: [mkRule("ok"), { id: "bad", name: "x" }] };
  assert.equal(parseRuleSets(JSON.stringify([half])).length, 0);
});

test("a missing or unparseable blob is an empty list, not a throw", () => {
  // This runs at startup. Throwing here would be a shell that will not open.
  assert.deepEqual(parseRuleSets(null), []);
  assert.deepEqual(parseRuleSets("{not json"), []);
  assert.deepEqual(parseRuleSets('{"not":"an array"}'), []);
});
