/**
 * Copy formatting's model — `formatPainter.ts`. Scope (cell vs row), replace-not-merge, locked rows,
 * no-op detection, and what "whole rows selected" means.
 *
 * ⚠ Each claim was proved by breaking the source and watching it go red — `tools/mutation-control.mjs`,
 * 15 cases on 2026-10-07 (cell slice, scope, deep copy, replace vs merge, the kept bar, empty → delete,
 * locked, no-op, unknown, duplicates, and each edge of the whole-row test), all RED.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { BAR_PROPERTIES, CELL_PROPERTIES, paintFormat, paintedOverride, pickUpFormat, wholeRowsSelected } from "./formatPainter";
import { FORMAT_PROPERTIES, type RowFormat } from "./formatting";

const SOURCE: RowFormat = { background: "#ffeeaa", textColor: "#cc0000", bold: true, barFill: "#2e7d32", barDash: [4, 2] };
const TARGET: RowFormat = { italic: true, textColor: "#0000ff", barFill: "#c0392b", barHeight: 10 };
const overrides = (): Record<string, RowFormat> => ({ src: structuredClone(SOURCE), tgt: structuredClone(TARGET) });

test("the two slices cover every property once — a cell's are the non-bar ones", () => {
  assert.deepEqual([...CELL_PROPERTIES].sort(), ["background", "bold", "italic", "textColor"]);
  assert.equal(CELL_PROPERTIES.length + BAR_PROPERTIES.length, FORMAT_PROPERTIES.length);
  assert.ok(BAR_PROPERTIES.includes("barFill") && !BAR_PROPERTIES.includes("bold"));
});

test("a CELL pick-up takes what a cell shows and nothing of the bar", () => {
  const held = pickUpFormat(overrides(), "src", "col-name");
  assert.equal(held.scope, "cell");
  assert.equal(held.fromColumnId, "col-name");
  assert.deepEqual(held.format, { background: "#ffeeaa", textColor: "#cc0000", bold: true });
});

test("a ROW pick-up takes the whole override, the bar included", () => {
  for (const col of [undefined, null]) {
    const held = pickUpFormat(overrides(), "src", col);
    assert.equal(held.scope, "row");
    assert.equal(held.fromColumnId, null);
    assert.deepEqual(held.format, SOURCE);
  }
});

test("⚠ the held format is a COPY — editing the source afterwards does not change what is pasted", () => {
  const o = overrides();
  const held = pickUpFormat(o, "src");
  o.src!.barDash!.push(9);
  o.src!.bold = false;
  assert.deepEqual(held.format.barDash, [4, 2]);
  assert.equal(held.format.bold, true);
});

test("⚠⚠ a ROW paste REPLACES the target's override — nothing of the old one survives", () => {
  const next = paintedOverride(TARGET, pickUpFormat(overrides(), "src"));
  assert.deepEqual(next, SOURCE, "a merge would have kept the target's italic and bar height");
});

test("⚠⚠ a CELL paste replaces the cell slice and KEEPS the target's bar", () => {
  const next = paintedOverride(TARGET, pickUpFormat(overrides(), "src", "c"));
  assert.deepEqual(next, {
    background: "#ffeeaa",
    textColor: "#cc0000",
    bold: true,
    // the target's own bar, untouched
    barFill: "#c0392b",
    barHeight: 10,
  });
  assert.equal((next as RowFormat).italic, undefined, "the target's italic is REPLACED, not merged");
});

test("pasting from a row with nothing of its own CLEARS the target (in scope)", () => {
  const plainRow = pickUpFormat(overrides(), "nobody");
  assert.deepEqual(plainRow.format, {});
  assert.equal(paintedOverride(TARGET, plainRow), null, "row scope: the whole override goes");
  const plainCell = pickUpFormat(overrides(), "nobody", "c");
  assert.deepEqual(paintedOverride(TARGET, plainCell), { barFill: "#c0392b", barHeight: 10 }, "cell scope: only the bar stays");
});

test("paintFormat writes every unlocked target, leaves locked rows alone and reports them", () => {
  const o = overrides();
  const held = pickUpFormat(o, "src");
  const r = paintFormat(o, held, ["tgt", "lk", "new"], { locked: ["lk"] });
  assert.deepEqual(r.painted, ["tgt", "new"]);
  assert.deepEqual(r.locked, ["lk"]);
  assert.equal(r.overrides.lk, undefined, "a locked row was painted");
  assert.deepEqual(r.overrides.tgt, SOURCE);
  assert.deepEqual(r.overrides.new, SOURCE);
  assert.deepEqual(r.overrides.src, SOURCE, "the source keeps its own");
  assert.notEqual(r.overrides, o, "a change is a new map");
  assert.deepEqual(o.tgt, TARGET, "the input map is not mutated");
});

test("a paste that changes nothing returns the SAME map — so it costs no undo step", () => {
  const o = overrides();
  const held = pickUpFormat(o, "src");
  const r = paintFormat(o, held, ["src"]);
  assert.equal(r.overrides, o);
  assert.deepEqual(r.unchanged, ["src"]);
  assert.deepEqual(r.painted, []);
  // An already-identical target reads as unchanged too, even with keys in another order.
  const reordered = { ...o, tgt: { barDash: [4, 2], barFill: "#2e7d32", bold: true, textColor: "#cc0000", background: "#ffeeaa" } };
  assert.deepEqual(paintFormat(reordered, held, ["tgt"]).unchanged, ["tgt"]);
});

test("clearing to nothing DELETES the entry rather than storing an empty override", () => {
  const o = overrides();
  const r = paintFormat(o, pickUpFormat(o, "nobody"), ["tgt"]);
  assert.ok(!("tgt" in r.overrides), "an empty override would still flag the bar as hand-styled");
  assert.deepEqual(r.painted, ["tgt"]);
});

test("rows not on the sheet are ignored, and a row named twice is painted once", () => {
  const o = overrides();
  const r = paintFormat(o, pickUpFormat(o, "src"), ["tgt", "gone", "tgt"], { known: new Set(["src", "tgt"]) });
  assert.deepEqual(r.painted, ["tgt"]);
  assert.ok(!("gone" in r.overrides));
});

test("whole rows: rows picked one at a time, or a range across every shown column", () => {
  const cols = ["a", "b", "c"];
  assert.equal(wholeRowsSelected({ columnId: "b" }, cols), false, "one cell is a cell");
  assert.equal(wholeRowsSelected({ columnId: "b", rows: ["r1", "r2"] }, cols), true, "picked rows are rows");
  assert.equal(wholeRowsSelected({ columnId: "c", anchorColumnId: "a" }, cols), true, "a to c spans the row");
  assert.equal(wholeRowsSelected({ columnId: "a", anchorColumnId: "c" }, cols), true, "either direction");
  assert.equal(wholeRowsSelected({ columnId: "b", anchorColumnId: "a" }, cols), false, "a to b stops short of c");
  assert.equal(wholeRowsSelected({ columnId: "c", anchorColumnId: "b" }, cols), false, "b to c starts after a");
  assert.equal(wholeRowsSelected({ columnId: "a" }, ["a"]), false, "one column: a cell is still a cell");
  // Pinned by the 0.6.5 mutation sweep: TWO shown columns is enough for a range to span the row, and
  // an EMPTY list of picked rows is no rows picked.
  assert.equal(wholeRowsSelected({ columnId: "b", anchorColumnId: "a" }, ["a", "b"]), true, "a to b spans a two-column row");
  assert.equal(wholeRowsSelected({ columnId: "b", rows: [] }, cols), false, "no rows picked: the cell");
  assert.equal(wholeRowsSelected({ columnId: null }, cols), false);
  assert.equal(wholeRowsSelected({ columnId: "zz", anchorColumnId: "a" }, cols), false, "an unknown column is not a span");
});
