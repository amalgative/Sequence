/**
 * §2.1's symbol column — "Icon sets — RYG traffic light, RYGB, stars, effort bars,
 * flags, priority arrows" — and how typed text becomes one.
 *
 * ⚠⚠ Until 2026-10-02 a symbol cell was a text box: no set existed anywhere, so
 * "banana" was a status. These pin the vocabulary, the reading of typed text, and
 * the refusal of anything else.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SYMBOL_SET,
  SYMBOL_SETS,
  SYMBOL_SET_IDS,
  matchSymbol,
  matchSymbolIn,
  symbolFor,
  symbolSetOf,
} from "./symbols";
import { coerce } from "./coerce";
import { valuesFor } from "./dropdownValues";
import { createColumn } from "./factory";

const symbolColumn = (symbolSet?: string) =>
  createColumn("Status", "symbol", symbolSet === undefined ? {} : { options: { symbolSet } });

test("§2.1's six sets, in its order", () => {
  assert.deepEqual(SYMBOL_SET_IDS, ["ryg", "rygb", "stars", "effort", "flags", "priority"]);
  assert.deepEqual(SYMBOL_SETS.ryg.symbols.map((s) => s.name), ["Red", "Yellow", "Green"]);
  assert.deepEqual(SYMBOL_SETS.rygb.symbols.map((s) => s.name), ["Red", "Yellow", "Green", "Blue"]);
  assert.deepEqual(SYMBOL_SETS.priority.symbols.map((s) => s.name), ["High", "Medium", "Low"]);
  assert.equal(SYMBOL_SETS.stars.symbols.length, 5);
  assert.equal(SYMBOL_SETS.effort.symbols.length, 5);
});

test("⚠ every name in a set is distinct, any case — a name is what is stored", () => {
  for (const id of SYMBOL_SET_IDS) {
    const names = SYMBOL_SETS[id].symbols.map((s) => s.name.toLowerCase());
    assert.equal(new Set(names).size, names.length, `${id} repeats a name`);
  }
});

test("stars and effort bars DRAW their level — the mark grows with the name", () => {
  const stars = SYMBOL_SETS.stars.symbols;
  assert.equal(stars[0].glyph, "★☆☆☆☆");
  assert.equal(stars[4].glyph, "★★★★★");
  assert.equal(stars[2].name, "3 stars");
  assert.equal(stars[0].name, "1 star", "one star is singular");
  const effort = SYMBOL_SETS.effort.symbols;
  assert.equal(effort[0].glyph, "▱▱▱▱");
  assert.equal(effort[4].glyph, "▰▰▰▰");
});

test("⚠ a column with no set — or a set this version does not know — is the traffic light", () => {
  assert.equal(DEFAULT_SYMBOL_SET, "ryg");
  assert.equal(symbolSetOf(symbolColumn()), SYMBOL_SETS.ryg);
  assert.equal(symbolSetOf(symbolColumn("hearts")), SYMBOL_SETS.ryg, "an unknown id offered nothing");
  assert.equal(symbolSetOf(symbolColumn("priority")), SYMBOL_SETS.priority);
});

test("symbolFor finds the stored name in the column's OWN set, any case", () => {
  const col = symbolColumn("priority");
  assert.equal(symbolFor(col, "High")?.glyph, "↑");
  assert.equal(symbolFor(col, "low")?.glyph, "↓");
  assert.equal(symbolFor(col, "Red"), null, "a name from ANOTHER set drew a mark");
  assert.equal(symbolFor(col, 3), null);
});

test("typed text: the NAME in any case is stored as the set spells it", () => {
  const col = symbolColumn();
  assert.deepEqual(matchSymbol("Green", col), { ok: true, value: "Green", note: undefined });
  const lower = matchSymbol("green", col);
  assert.equal(lower.ok && lower.value, "Green");
  assert.equal(lower.ok && lower.note, 'matched "Green"');
});

test("⚠ a PREFIX only one name starts with is that name — 'g' is Green, '3' is 3 stars", () => {
  const g = matchSymbol("g", symbolColumn());
  assert.equal(g.ok && g.value, "Green");
  const three = matchSymbol("3", symbolColumn("stars"));
  assert.equal(three.ok && three.value, "3 stars");
});

test("⚠⚠ a prefix TWO names share is refused, not guessed", () => {
  // No shipped set has two names sharing a start today, which is exactly why
  // this is pinned on a set built for it: the next set added might.
  const set = [
    { name: "Start", glyph: "▶", color: "#000" },
    { name: "Stop", glyph: "■", color: "#000" },
  ];
  const shared = matchSymbolIn("st", set);
  assert.equal(shared.ok, false, "an ambiguous prefix was resolved to one of its matches");
  const unique = matchSymbolIn("sto", set);
  assert.equal(unique.ok && unique.value, "Stop");
});

test("⚠ a whole NAME, any case, wins over a longer name it is the start of", () => {
  // "high" is the start of "Highest" as well as all of "High" — read as a prefix
  // it would be ambiguous and refused, which would make "High" untypeable in
  // lower case.
  const set = [
    { name: "High", glyph: "↑", color: "#000" },
    { name: "Highest", glyph: "⇈", color: "#000" },
  ];
  const r = matchSymbolIn("high", set);
  assert.equal(r.ok && r.value, "High");
});

test("an emptied editor CLEARS the cell — blank is not refused", () => {
  assert.deepEqual(matchSymbol("   ", symbolColumn()), { ok: true, value: null });
});

test("⚠⚠ a GLYPH is read only when one symbol draws it — the traffic light's dot is three colours", () => {
  const flag = matchSymbol("⚑", symbolColumn("flags"));
  assert.equal(flag.ok && flag.value, "Flagged");
  const dot = matchSymbol("●", symbolColumn());
  assert.equal(dot.ok, false, "a dot was read as one particular colour");
});

test("⚠⚠ anything else is REFUSED with the set named — even with no validation on the column", () => {
  const col = symbolColumn();
  assert.equal(col.validation, undefined, "the fixture must carry NO restriction");
  const r = matchSymbol("banana", col);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.reason, '"banana" is not one of: Red, Yellow, Green');
});

test("⚠ coerce sends a symbol column through the set — the commit path refuses too", () => {
  const col = symbolColumn("priority");
  const bad = coerce("Urgent", col);
  assert.equal(bad.ok, false, "coerce accepted a value outside the set");
  const good = coerce("hi", col);
  assert.equal(good.ok && good.value, "High");
  // ⚠ CONTROL: a TEXT column still takes anything — the refusal is the symbol type's.
  assert.equal(coerce("Urgent", createColumn("Notes", "text")).ok, true);
});

test("⚠ valuesFor offers a symbol column's set in order — the board's lanes, the group order", () => {
  assert.deepEqual(valuesFor(symbolColumn()), ["Red", "Yellow", "Green"]);
  assert.deepEqual(valuesFor(symbolColumn("flags")), ["Flagged", "Not flagged"]);
  // CONTROL: a text column offers nothing.
  assert.deepEqual(valuesFor(createColumn("Notes", "text")), []);
});
