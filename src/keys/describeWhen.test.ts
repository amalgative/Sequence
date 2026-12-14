import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as when from "./when";
import { DEFAULT_BINDINGS } from "./defaults";

/**
 * ⛔ Help ▸ Keyboard shortcuts says WHERE a key works in words, not in the keymap's clause language.
 *
 * Found driving every Help item before 0.6.4 (`tools/probes/sweep-menus.steps.mjs`): the table's third
 * column printed each binding's raw `when` clause — "app && !editing", "grid && !editing",
 * "app && desktop" — to a tester. That notation is for a keybindings file and for an agent reading
 * `help.shortcuts`; the person reading the Help table gets a sentence.
 */

// ⚠ Read off the module object, so the function being ABSENT fails the assertions rather than the import.
const describeWhen = (when as unknown as { describeWhen?: (src: string) => string }).describeWhen;

test("⛔ the shipped clauses read as plain words", () => {
  assert.equal(typeof describeWhen, "function", "when.ts has no plain-words reading of a clause");
  assert.equal(describeWhen!("app"), "Anywhere");
  assert.equal(describeWhen!("always"), "Anywhere");
  assert.equal(describeWhen!("app && !editing"), "Anywhere, except while typing in a cell");
  assert.equal(describeWhen!("grid && !editing"), "In the grid, except while typing in a cell");
  assert.equal(describeWhen!("grid"), "In the grid");
  assert.equal(describeWhen!("editing"), "While typing in a cell");
  assert.equal(describeWhen!("app && desktop"), "Anywhere, in the desktop app");
  assert.equal(describeWhen!("timeline && !editing"), "In the Gantt chart, except while typing in a cell");
});

test("⛔ no clause in the shipped keymap reaches a person with its operators showing", () => {
  for (const b of DEFAULT_BINDINGS) {
    const said = describeWhen!(b.when ?? "always");
    assert.doesNotMatch(said, /&&|\|\||!/, `${b.key} (${b.command}): "${b.when}" reads as "${said}"`);
  }
});

test("a clause from a person's own keybindings file still reads as words, whatever its shape", () => {
  assert.doesNotMatch(describeWhen!("grid || timeline"), /&&|\|\||!/);
  assert.doesNotMatch(describeWhen!("(grid && !editing) || timeline"), /&&|\|\||!/);
  // An unknown context is named as it is written rather than dropped — dropping it would claim more.
  assert.match(describeWhen!("app && someFutureThing"), /someFutureThing/);
});

test("the Help table prints the plain words, not the clause", () => {
  const src = readFileSync(new URL("../ui/ShortcutsTable.tsx", import.meta.url), "utf8");
  const table = src.slice(src.indexOf("function ShortcutsTable("), src.indexOf("function ShortcutsTable(") + 1500);
  assert.match(table, /describeWhen\(b\.when\)/, "ShortcutsTable prints b.when raw");
  assert.doesNotMatch(table, /\{b\.when\}/, "ShortcutsTable still prints b.when raw somewhere");
});

test("⚠ word for word, exactly: a 'not' on a condition, on a bracket, and on an unknown context", () => {
  // Mutation sweep 2026-10-06: the word-for-word reading was only ever checked for operators NOT
  // showing — any words at all passed. These pin the words.
  assert.equal(describeWhen!("grid || !editing"), "In the grid or not while typing in a cell");
  assert.equal(describeWhen!("!(grid && editing)"), "Not (in the grid and while typing in a cell)");
  assert.equal(describeWhen!("!editing || timeline"), "Not while typing in a cell or in the Gantt chart");
  assert.equal(describeWhen!("foo || !bar"), "Foo or not bar");
  // A dangling "!" (a half-typed clause) still reads as a word, never as "not undefined".
  assert.equal(describeWhen!("grid || !"), "In the grid or not");
});
