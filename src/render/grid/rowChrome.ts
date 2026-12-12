/**
 * §18.2.1's **banding** and **indentation guides** — the two decisions, taken
 * out of `Grid.tsx` so they can be tested at all.
 *
 * ⚠⚠ **EXTRACTED BECAUSE `Grid.tsx` IS A REACT COMPONENT AND THIS SUITE CANNOT
 * MOUNT ONE.** Sweep thirteen measured it: 11 of 12 mutants across React files
 * survived, and 35 of `ui/`'s 38 components are imported by no test at all —
 * the record's eleven `unmounted` rows are that one gap. **A rule left inline in
 * the component is a rule nothing can assert.** So the arithmetic lives here and
 * the component does nothing but spend it.
 *
 * ⚠ The same move `model/derived.ts` records making, for the same reason and
 * with a sharper edge: there the risk was two copies disagreeing, here it is
 * having no way to check the one copy.
 */

/**
 * How far one level of hierarchy indents the name cell, in pixels.
 *
 * ⚠⚠ **THIS MUST MATCH `Grid.tsx`'s `paddingLeft: isName ? 8 + depth * 16 : 8`,
 * and the first draft of this file said 14.** A guide drawn at a different pitch
 * from the text it guides drifts one level further out of true at every depth —
 * visible on a three-deep WBS and unmistakable on a five-deep one. `guideAlignment`
 * in `rowChrome.test.ts` pins the two together so the pair cannot drift again.
 */
export const INDENT_PX = 16;

/** The name cell's own left padding, before any indent. */
export const NAME_PAD_PX = 8;

/**
 * The background for one grid row.
 *
 * ⚠⚠ **SELECTION OUTRANKS BANDING, and that ordering is the whole function.**
 * A banded row that is also the selected row must read as SELECTED — the band is
 * a reading aid and the selection is where you are. Getting this the other way
 * round makes the selection vanish on every other row, which looks like the grid
 * losing focus at random.
 *
 * ⚠ `"transparent"` rather than the panel colour for an unbanded row: the row
 * sits over a container that already paints, and an opaque default would fight
 * the frozen-column overlay that deliberately paints its own.
 *
 * ⚠⚠ **MIXED FROM EXISTING TOKENS, NOT A NEW ONE.** `theme/cssTokens.test.ts`
 * exists because sixteen rules once read `var(--bg)` where the app defines
 * `--bg-app`, `--bg-panel` and `--bg-elev` and no `--bg` at all; a `--bg-band`
 * invented here would have to be added to every theme or fail that guard. The
 * `color-mix` idiom is already what `Grid.tsx` uses for its danger tint, and it
 * follows the theme in both directions for free. ⚠ Mixed against `--bg-panel`
 * because that is what the grid container actually paints behind the row.
 */
export const BAND = "color-mix(in srgb, var(--text) 5%, var(--bg-panel))";

export function rowBackground(opts: { selected: boolean; banded: boolean }): string {
  if (opts.selected) return "var(--bg-elev)";
  return opts.banded ? BAND : "transparent";
}

/**
 * Is this row in a shaded band?
 *
 * ⚠⚠ **BANDED BY ROW INDEX, NEVER BY LINE INDEX.** They are the same on an
 * ungrouped sheet and differ by one per group header above the row once §3.4's
 * grouping is on — so banding by line would make the stripes jump a row at every
 * group boundary and read as a rendering fault. `Grid.tsx` keeps both indices in
 * scope and calls the row one `ri`; this takes that one.
 *
 * ⚠ Off entirely when the setting is off, rather than the caller checking: one
 * place decides, so a second call site cannot forget.
 */
export function isBanded(rowIndex: number, enabled: boolean): boolean {
  return enabled && rowIndex % 2 === 1;
}

/**
 * Where the vertical guides sit for a row at `depth`, as x offsets in pixels.
 *
 * ⚠⚠ **ONE GUIDE PER ANCESTOR, NOT PER LEVEL INCLUDING THIS ONE.** A row at
 * depth 2 has two ancestors and therefore two rules to its left; drawing a third
 * at its own indent would put a line through the row's own disclosure triangle
 * and imply a child that does not exist.
 *
 * ⚠ Depth 0 gets NONE — a top-level row belongs to nothing, and a guide at x=0
 * would draw a rule down the outside edge of the grid.
 *
 * ⚠ Returns the offsets rather than drawing, so the count and the spacing are
 * both assertable without a DOM.
 *
 * ⚠⚠ **`depth <= 0` IS BELT-AND-BRACES AND CANNOT BE TESTED — measured, not
 * assumed.** Weakening it to `depth < 0` was applied as a control and the tests
 * stayed GREEN, because `Array.from({ length: 0 })` is already `[]`: at depth 0
 * the guard and the loop give the same answer by different routes. **The clause
 * is kept for the reader** — it states that a top-level row has no ancestors,
 * which is the rule — but nobody should spend a session trying to kill it. ⛔ The
 * `!enabled` half of the same line IS killable and is covered.
 */
export function indentGuideOffsets(depth: number, enabled: boolean): number[] {
  if (!enabled || depth <= 0) return [];
  return Array.from({ length: depth }, (_, i) => NAME_PAD_PX + i * INDENT_PX + Math.floor(INDENT_PX / 2));
}
