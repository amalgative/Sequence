/**
 * Find and replace's TEXT half — the three options, the replacement, and the two sentences.
 *
 * ⚠ Every option is tested in BOTH states against the same text, so a mutant that ignores the option
 * fails one half: "Formwork" must match with Match case off AND must not with it on. A test that only
 * ever turned an option on would pass against code that hard-wired it on.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compileFind,
  countSentence,
  expandReplacement,
  isWholeWord,
  matchesIn,
  replaceIn,
  replaceSentence,
  type FindSpec,
} from "./findReplace";

const ok = (spec: FindSpec) => {
  const c = compileFind(spec);
  if (!c.ok) throw new Error(`did not compile: ${c.error}`);
  return c;
};
const count = (text: string, spec: FindSpec) => matchesIn(text, ok(spec)).length;
const rep = (text: string, spec: FindSpec, replacement: string) => replaceIn(text, ok(spec), replacement);

test("Match case off folds case; on, it does not", () => {
  assert.equal(count("Strip Formwork", { find: "formwork" }), 1, "off: Formwork matches formwork");
  assert.equal(count("Strip Formwork", { find: "formwork", matchCase: true }), 0, "on: Formwork does not match formwork");
  assert.equal(count("Strip formwork", { find: "formwork", matchCase: true }), 1, "on: the exact case still matches");
});

test("Whole word keeps only a match with no word character touching either side", () => {
  assert.equal(count("formwork", { find: "form" }), 1, "off: form matches inside formwork");
  assert.equal(count("formwork", { find: "form", wholeWord: true }), 0, "on: not inside a word");
  assert.equal(count("reform", { find: "form", wholeWord: true }), 0, "on: not at the end of a word either");
  assert.equal(count("form work", { find: "form", wholeWord: true }), 1, "on: a word on its own matches");
  assert.equal(count("(form)", { find: "form", wholeWord: true }), 1, "punctuation is not a word character");
  // A failed candidate must not swallow the real match that overlaps it.
  assert.equal(count("aaa aa", { find: "aa", wholeWord: true }), 1);
  // "a-a" at 1 fails (a "b" before it); the whole-word "a-a" at 3 starts INSIDE that candidate.
  assert.equal(count("ba-a-a", { find: "a-a", wholeWord: true }), 1);
  // …and one that starts EXACTLY one character on: "-ab" at 1 fails (a "z" before it), "ab" at 2
  // is a whole word. Stepping two characters past the failed candidate would skip it.
  assert.deepEqual(matchesIn("z-ab", ok({ find: "-?ab", regex: true, wholeWord: true })).map((m) => [m.index, m[0]]), [[2, "ab"]]);
  assert.equal(isWholeWord("x_form", 2, 6), false, "underscore is a word character");
  assert.equal(isWholeWord("2form", 1, 5), false, "a digit is a word character");
  assert.equal(isWholeWord("form2", 0, 4), false, "after, too");
  assert.equal(isWholeWord("form", 0, 4), true, "the whole string");
});

test("Regular expression off reads the find text literally; on, as a pattern", () => {
  assert.equal(count("Pour 1.5m", { find: "1.5" }), 1);
  assert.equal(count("Pour 1x5m", { find: "1.5" }), 0, "off: the dot is a dot");
  assert.equal(count("Pour 1x5m", { find: "1.5", regex: true }), 1, "on: the dot is any character");
  assert.equal(count("a+b", { find: "a+b" }), 1, "off: + is a plus sign");
  assert.equal(count("a+b", { find: "a+b", regex: true }), 0, "on: + is a quantifier");
});

test("a bad pattern is an error in plain words, not a throw", () => {
  const c = compileFind({ find: "(unclosed", regex: true });
  assert.equal(c.ok, false);
  assert.match((c as { error: string }).error, /^That regular expression is not valid: .*group/i);
  assert.doesNotMatch((c as { error: string }).error, /Invalid regular expression: \//, "the engine's preamble is removed");
  // The same text, NOT as a pattern, is fine.
  assert.equal(compileFind({ find: "(unclosed" }).ok, true);
  assert.deepEqual(compileFind({ find: "" }), { ok: false, error: "Type something to find." });
});

test("the replacement is literal without regex, and expands $1, $<name>, $& and $$ with it", () => {
  assert.deepEqual(rep("cost 5", { find: "5" }, "$1 $&"), { text: "cost $1 $&", count: 1 }, "off: dollars are dollars");
  assert.equal(rep("Strip formwork", { find: "(strip) (\\w+)", regex: true }, "$2 $1").text, "formwork Strip");
  assert.equal(rep("Strip formwork", { find: "(?<what>formwork)", regex: true }, "[$<what>]").text, "Strip [formwork]");
  assert.equal(rep("Strip formwork", { find: "formwork", regex: true }, "$& and $$").text, "Strip formwork and $");
});

test("expandReplacement reads two digits only when that group exists", () => {
  const m = /(a)(b)/.exec("ab")!;
  assert.equal(expandReplacement("$1", m), "a");
  assert.equal(expandReplacement("$12", m), "a2", "no group 12, so group 1 and a literal 2");
  assert.equal(expandReplacement("$3", m), "$3", "no such group: left as written");
  // Two digits naming the group ONE PAST the last ("$03" with two groups) are not a group either —
  // and "$0" is no group, so the token stays as written, as String.prototype.replace leaves it.
  assert.equal(expandReplacement("$03", m), "$03");
  assert.equal("ab".replace(/(a)(b)/, "$03"), "$03", "control: the engine's own replace agrees");
  // "$0" and "$00" are not the whole match (that is "$&") — left as written, as the engine leaves them.
  assert.equal(expandReplacement("$0", m), "$0");
  assert.equal(expandReplacement("$00", m), "$00");
  assert.equal("ab".replace(/(a)(b)/, "[$0|$00]"), "[$0|$00]", "control: the engine's own replace agrees");
  const many = /(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)(k)(l)/.exec("abcdefghijkl")!;
  assert.equal(expandReplacement("$12", many), "l", "group 12 exists here");
  assert.equal(expandReplacement("$<nope>", m), "", "an unknown name is empty, as String.replace makes it");
});

test("every match in a cell is replaced and counted, left to right", () => {
  assert.deepEqual(rep("form, Form and FORM", { find: "form" }, "shutter"), { text: "shutter, shutter and shutter", count: 3 });
  assert.deepEqual(rep("nothing here", { find: "form" }, "x"), { text: "nothing here", count: 0 });
});

test("⚠ a match of no characters is never a match", () => {
  // `a*` matches the empty string at every position; replacing those would rewrite every cell.
  assert.equal(count("xyz", { find: "a*", regex: true }), 0);
  assert.deepEqual(rep("xaz", { find: "a*", regex: true }, "-"), { text: "x-z", count: 1 });
  assert.equal(count("", { find: "^", regex: true }), 0);
});

test("the live line — 12 matches in 9 rows, singular when it is one, and the locked rows said", () => {
  assert.equal(countSentence({ matches: 12, rows: 9 }), "12 matches in 9 rows");
  assert.equal(countSentence({ matches: 1, rows: 1 }), "1 match in 1 row");
  assert.equal(countSentence({ matches: 0, rows: 0 }), "No matches");
  assert.equal(countSentence({ matches: 3, rows: 2, lockedRows: 1 }), "3 matches in 2 rows (1 locked row, which will be skipped)");
});

test("the result line says every count it carries, and leaves out the zeros", () => {
  assert.equal(
    replaceSentence({ matches: 15, replaced: 12, replacedRows: 9, lockedRows: 2, refused: [{ column: "Duration", count: 1 }], formulas: 0, unchanged: 0 }),
    "Replaced 12 in 9 rows; 2 locked rows skipped; 1 value refused by the Duration column.",
  );
  assert.equal(
    replaceSentence({ matches: 2, replaced: 2, replacedRows: 2, lockedRows: 0, refused: [], formulas: 0, unchanged: 0 }),
    "Replaced 2 in 2 rows.",
  );
  assert.equal(
    replaceSentence({ matches: 3, replaced: 0, replacedRows: 0, lockedRows: 1, refused: [], formulas: 2, unchanged: 1 }),
    "Replaced nothing; 1 locked row skipped; 2 formulas left alone; 1 value already read that way.",
  );
  assert.equal(
    replaceSentence({ matches: 0, replaced: 0, replacedRows: 0, lockedRows: 0, refused: [], formulas: 0, unchanged: 0 }),
    "Nothing matched, so nothing was replaced.",
  );
});
