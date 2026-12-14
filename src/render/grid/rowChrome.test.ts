/**
 * §18.2.1's banding and indentation guides — the arithmetic, tested where it can
 * be.
 *
 * ⚠⚠ **THE DRAWING IS IN `Grid.tsx` AND THIS SUITE CANNOT MOUNT IT.** Sweep
 * thirteen measured that: 11 of 12 mutants across React files survived and 35 of
 * `ui/`'s 38 components are imported by no test. So the rules were extracted into
 * `rowChrome.ts` and only the spending of them is left in the component. **What
 * is NOT covered here is that the component calls these at all** — that is
 * proven by driving on `:96`, and by `guideAlignment` below, which reads the
 * component's own source.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { rowBackground, isBanded, indentGuideOffsets, INDENT_PX, NAME_PAD_PX, BAND } from "./rowChrome";

/* ── banding ────────────────────────────────────────────────────────────── */

test("⚠⚠ SELECTION outranks banding — the band never hides where you are", () => {
  /**
   * ⚠ The failure this prevents is not cosmetic: with the precedence the other
   * way round the selection disappears on every OTHER row, which reads as the
   * grid losing focus at random rather than as a colour bug.
   */
  assert.equal(rowBackground({ selected: true, banded: true }), "var(--bg-elev)");
  assert.equal(rowBackground({ selected: true, banded: false }), "var(--bg-elev)");
  // The control: an unselected banded row really does get the band, so the
  // assertions above are not passing because nothing is ever banded.
  assert.equal(rowBackground({ selected: false, banded: true }), BAND);
});

test("⚠ an unbanded, unselected row stays TRANSPARENT, not panel-coloured", () => {
  /**
   * ⚠ It sits over a container that already paints, and the frozen-column cells
   * deliberately paint their own opaque background over it. A solid default here
   * would fight both.
   */
  assert.equal(rowBackground({ selected: false, banded: false }), "transparent");
});

test("⚠⚠ banding follows the ROW index, and every other row is banded", () => {
  const banded = [0, 1, 2, 3, 4, 5].map((i) => isBanded(i, true));
  assert.deepEqual(banded, [false, true, false, true, false, true], "the stripes are not alternating");
});

test("⚠⚠ with the setting OFF no row is banded — the boundary that ships", () => {
  /**
   * ⚠ Both defaults are `false`, so this is what every existing installation
   * gets on upgrade. A test that only ever exercises the ON state would not
   * notice the setting being ignored.
   */
  assert.deepEqual([0, 1, 2, 3].map((i) => isBanded(i, false)), [false, false, false, false]);
});

/* ── indentation guides ─────────────────────────────────────────────────── */

test("⚠⚠ one guide per ANCESTOR — a top-level row gets none", () => {
  /**
   * ⚠ Depth 0 is the boundary. A guide at depth 0 would be drawn at the outside
   * edge of the name cell and imply a parent the row does not have.
   */
  assert.deepEqual(indentGuideOffsets(0, true), [], "a top-level row was given a guide");
  assert.equal(indentGuideOffsets(1, true).length, 1, "a first-level child has one ancestor");
  assert.equal(indentGuideOffsets(3, true).length, 3, "a third-level row has three ancestors");
});

test("⚠⚠ the guides are evenly pitched at the INDENT, and inside the cell padding", () => {
  const at = indentGuideOffsets(3, true);
  assert.deepEqual(
    at,
    [NAME_PAD_PX + 8, NAME_PAD_PX + INDENT_PX + 8, NAME_PAD_PX + 2 * INDENT_PX + 8],
    "the guides are not one indent apart, or ignore the cell's own padding",
  );
  // Evenly spaced, stated as the property rather than as three numbers.
  assert.equal(at[1] - at[0], INDENT_PX);
  assert.equal(at[2] - at[1], INDENT_PX);
});

test("⚠⚠ with the setting OFF there are no guides at any depth", () => {
  for (const d of [0, 1, 5]) {
    assert.deepEqual(indentGuideOffsets(d, false), [], `depth ${d} drew a guide with the setting off`);
  }
});

test("⚠⚠ guideAlignment — the pitch MATCHES the indent `Grid.tsx` actually applies", () => {
  /**
   * ⛔⛔ **THE FIRST DRAFT OF `rowChrome.ts` USED 14 AND THE GRID USES 16.** A
   * guide at a different pitch from the text it guides drifts one level further
   * out of true at every depth — invisible at depth 1, unmistakable at depth 5.
   * **Nothing else in this suite would have caught it**, because the two numbers
   * live in different files and neither is wrong on its own.
   *
   * ⚠ Reads the component's SOURCE rather than mounting it, which is what is
   * available here — and pins the two together so the pair cannot drift again.
   * ⚠ Asserts the pattern is FOUND first: a regex that matches nothing would make
   * this pass for ever, which is this repository's most-repeated instrument
   * failure.
   */
  const grid = readFileSync(join(import.meta.dirname, "GridRow.tsx"), "utf8");
  const uses = [...grid.matchAll(/paddingLeft:\s*isName\s*\?\s*([A-Za-z_]+)\s*\+\s*depth\s*\*\s*([A-Za-z_]+)/g)];
  assert.equal(uses.length, 1, "the name cell's indent is not written where this guard can see it");
  assert.equal(uses[0][1], "NAME_PAD_PX", "the cell padding is a literal again — it must come from rowChrome.ts");
  assert.equal(uses[0][2], "INDENT_PX", "the indent is a literal again — it must come from rowChrome.ts");
});
