/**
 * The AFFIRMING weight, for buttons styled inline rather than by class.
 *
 * ⚠⚠ **This exists because the relationship existed only in CSS, and half the
 * product does not use it.** `theme/tokens.css` carries the pair — `.tool` is
 * the neutral control and `.btn` is accent-filled — and `common/Dialog` and
 * `common/FileChooser` use them correctly. But seven panels declare a PRIVATE
 * `btn` style object at the dense 11px scale, and **not one of those
 * vocabularies has an affirming member.** So every affirming action in a panel
 * was drawn with the same object as the Cancel beside it.
 *
 * ⚠ Measured, not assumed — a TypeScript parse of all 56 `.tsx` files, 192
 * `<button>` elements: three sites rendered a dismissing action and the
 * affirming action beside it with IDENTICAL styling. `ShortcutsSettings`'
 * Save/Cancel, `ViewsPanel`'s Convert/Cancel and `RowDetailPanel`'s
 * Post/Cancel. `buttonWeight.test.ts` is what keeps that from coming back.
 *
 * ⚠⚠ **It is a DELTA, spread over whatever the caller already has, and that is
 * the point.** Each panel keeps its own geometry — these buttons are 11px
 * toolbar controls and `.btn` is a 28px dialog control, so converging them
 * would move every panel. Only the WEIGHT is shared, because weight is the
 * thing that carries meaning.
 *
 * ⛔ **This does NOT converge the seven private `btn` objects and must not be
 * read as a step towards it.** Whether the panels should share one button
 * vocabulary is a design question with a real cost, and it is for a ruling; a pattern
 * repeated seven times is a decision until somebody rules otherwise. What is
 * being fixed here is narrower and is not a matter of taste: a dismissal and
 * the thing it dismisses must not be the same button.
 *
 * ⚠ There is deliberately no `neutral` export. The neutral weight is whatever
 * the surface already draws — `tokens.css`'s base rule for a bare `<button>`,
 * or the panel's own `btn` — and exporting a second name for "unchanged" would
 * invite call sites to apply it and drift from the surface around them.
 */

export const affirming: React.CSSProperties = {
  background: "var(--accent)",
  color: "var(--accent-fg)",
  borderColor: "var(--accent)",
  fontWeight: 600,
};
