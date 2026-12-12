/**
 * The dropdown value list, as text and back — `spec.md` §2.2's "restrict to list
 * values".
 *
 * ## ⛔⛔ ONE SURVIVING MUTANT, AND IT INVERTS THE WHOLE FUNCTION
 *
 * The sweep of `model/columnRules.ts` — 2026-09-17 — returned **1 of 22**:
 *
 * ```
 * :58  .filter((v) => v !== "")   →   v === ""
 * ```
 *
 * That does not shift a boundary; it keeps **only the blank lines** and throws
 * every real option away. A dropdown authored as "Groundworks / Concrete /
 * Fit-out" would save as a list of empty strings.
 *
 * ⚠⚠ **Nothing tested this pair at all.** `parseValues` and `valuesText` are the
 * whole round trip between what an author types into the rules form and what the
 * column stores, and the only mentions of `columnRules` anywhere in the suite are
 * in a filename-casing test quoting its comments.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseValues, valuesText } from "./columnRules";

test("⛔⛔ THE REAL LINES SURVIVE AND THE BLANK ONES DO NOT", () => {
  /*
   * ⛔ Asserted as the exact list, not as a length or a membership. `filter(v =>
   * v === "")` returns three entries for the input below — a count would pass.
   */
  assert.deepEqual(
    parseValues("Groundworks\nConcrete\nFit-out"),
    ["Groundworks", "Concrete", "Fit-out"],
    "every authored option is kept, in order",
  );

  assert.deepEqual(
    parseValues("Groundworks\n\n  \nConcrete\n"),
    ["Groundworks", "Concrete"],
    "⚠ blank and whitespace-only lines are dropped — a trailing newline is not an option",
  );
});

test("⚠ EACH LINE IS TRIMMED, because a trailing space is invisible in a dropdown", () => {
  /*
   * Two options differing only by a space look identical on screen and compare
   * unequal everywhere else — a filter that matches one and not the other, with
   * nothing to see.
   */
  assert.deepEqual(parseValues("  Groundworks \n\tConcrete\t"), ["Groundworks", "Concrete"]);
});

test("⚠ AN EMPTY BOX IS AN EMPTY LIST, not a list holding nothing", () => {
  // ⛔ The direction the inverted filter gets wrong in the other sense: with
  // `=== ""` an empty box yields `[""]` — one option, named nothing, which would
  // render as a blank row in every dropdown built from it.
  assert.deepEqual(parseValues(""), []);
  assert.deepEqual(parseValues("\n\n"), []);
  assert.deepEqual(parseValues("   "), []);
});

test("⛔ THE ROUND TRIP IS STABLE — text to list to text", () => {
  /*
   * `valuesText` is documented as the inverse of `parseValues`. If either side
   * drifts, an author opens the rules form, changes nothing, saves, and their
   * option list is quietly different.
   */
  const typed = "Groundworks\nConcrete\nFit-out";
  const list = parseValues(typed);
  assert.equal(valuesText(list), typed, "what was typed comes back unchanged");
  assert.deepEqual(parseValues(valuesText(list)), list, "and survives another lap");

  // ⚠ A messy box normalises on the first lap and is then STABLE — not normalised
  // again and again into something different each time it is opened.
  const messy = parseValues("  Groundworks \n\n Concrete\n");
  assert.equal(valuesText(messy), "Groundworks\nConcrete");
  assert.deepEqual(parseValues(valuesText(messy)), messy);
});

test("⚠ `valuesText` SURVIVES WHAT THE COLUMN ACTUALLY STORES", () => {
  /*
   * ⚠ It takes `unknown` on purpose: `options.values` comes off a stored sheet,
   * and a file written by something else — or by an older build — can hold
   * anything. A rules form that throws on open is worse than one showing a blank
   * box, because the author cannot even fix it.
   */
  assert.equal(valuesText(undefined), "");
  assert.equal(valuesText(null), "");
  assert.equal(valuesText("not a list"), "");
  assert.equal(valuesText(["A", "B"]), "A\nB");
});
