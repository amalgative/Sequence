/**
 * §18.2's `theme.scale` — *"Interface size. Scales the chrome — menus, panels,
 * the rail. Not the schedule."*
 *
 * ⚠⚠ **"NOT THE SCHEDULE" IS THE LOAD-BEARING HALF OF THAT SENTENCE**, and it
 * is what rules out the obvious implementation. A root `font-size`, or a `zoom`
 * on the shell root, scales everything including the Gantt — which hit-tests
 * from `getBoundingClientRect` — and the setting would then be lying in its own
 * hint. The scoping in `reconciliation/theme-scale-scoping.md` measured the
 * alternative at 449 edit sites; this is the mechanism that does it in five.
 *
 * ⚠ **The architecture already draws the line the setting needs.** `ui/` is the
 * chrome (291 inline `fontSize:` sites) and `render/` is the schedule (30, which
 * must not move). So the rule is not a list of surfaces somebody maintains — it
 * is a boundary that already exists, and `uiScale.test.ts` gates it as one.
 *
 * ## ⚠⚠ Why `zoom` and not `transform: scale()`
 *
 * `transform` does not reflow: a scaled menubar would overlap what sits below
 * it rather than making room, and every popup positioned from a trigger's rect
 * would land in the wrong place. `zoom` reflows, and — measured in **both**
 * engines — `getBoundingClientRect` returns **post-zoom viewport coordinates**,
 * so the four portalled surfaces need no positioning change at all.
 *
 * ## ⚠⚠ Verified in WebKitGTK, not assumed from Chromium
 *
 * `CSS.supports('zoom')` is true in the Browser pane, **but that is Chromium**.
 * Checked on 2026-08-31 against `libwebkit2gtk-4.1.so.0` (**2.52.5**), the
 * runtime the desktop app actually links: menubar ×1.25 exactly, the grid
 * untouched, a pinned panel's own box unchanged while its `clientHeight` reads
 * 232 → 186, and revert exact. **Both engines agree on everything this
 * mechanism depends on.**
 *
 * ⛔ **They disagree on ONE thing, and it decides how this is tested.**
 * `getComputedStyle().fontSize` does **not** report the zoom in WebKit — it
 * stays at the authored value where Chromium reports the scaled one. The text
 * renders scaled regardless (glyph box 117.61 → 148.51 against an unzoomed twin
 * that stayed 117.61). **So a test that asserts scaling by reading computed
 * `fontSize` passes in the Browser pane and means nothing on the desktop.
 * Measure the glyph box.**
 */

/**
 * The custom property the stylesheet reads. Written once, on the root.
 *
 * ⛔⛔ **IT IS NOT `--ui-scale`, AND THAT IS THE WHOLE POINT OF THIS CONSTANT.**
 * `--ui-scale` ALREADY EXISTED in `tokens.css`, declared `1` and commented
 * *"interface size multiplier (chrome only; set by theme engine)"* — a PARTIAL,
 * abandoned `calc()` implementation of this very setting, about eleven rules
 * deep. **Nothing ever set it**, so every one of those rules was inert and
 * nobody noticed what they say.
 *
 * ⚠⚠ **Writing that variable turned all seventeen on at once, and two of them
 * were not chrome.** `body`'s `font-size` multiplied by it, so it cascaded into
 * `render/` — driven at 1.75, **the GRID CELL font went 13px → 22.75px**, which
 * is exactly what the setting's own hint promises will not happen — and
 * `.dockroot` contains the schedule. Its own declaration said *chrome only* and
 * two of the rules reading it were not.
 *
 * ⚠ **The old name is now DELETED from `tokens.css`** and its rules collapsed to
 * the literals they always computed to, so the trap cannot be re-armed by
 * wiring that name up again.
 *
 * ⚠⚠ This paragraph deliberately never writes a custom-property reference in
 * full. `theme/cssTokens.test.ts` scans source for them and cannot tell prose
 * from a style, so a docblock quoting the dead token fails the suite — and the
 * first two rewrites of this comment failed it twice, the second time on an
 * example used to explain the first. **The guard is gating on prose there**,
 * which is worth fixing in its own right; loosening a guard at the moment it
 * inconveniences me is the wrong instinct, so the comment gave way instead.
 *
 * ⚠ **The chrome ones COMPOUND**, which is the other half: `.uisel` and
 * `.ui-toggle` sit inside a zoomed subtree AND multiply by the variable, so a
 * 26px control rendered at 26 × 1.75 × 1.75.
 *
 * ✅ **So the two mechanisms get two variables.** `--ui-scale` is left exactly
 * as it was — declared, inert, read by rules nothing activates — and this is the
 * one the zoom reads. `uiScale.test.ts` fails if they are ever merged.
 */
export const UI_SCALE_VAR = "--chrome-zoom";

/**
 * The class that opts a surface in.
 *
 * ⚠⚠ **The guard keys on THIS TOKEN and never on the word "zoom".** `render/`
 * contains 67 legitimate uses of "zoom" — the timescale zoom in and out, which
 * is the schedule's own feature and has nothing to do with this setting. A
 * sweep for "zoom" under `render/` would report 67 findings and 0 of them real,
 * which is this repo's most repeated instrument failure.
 */
export const UI_SCALE_CLASS = "ui-scaled";

/** §18.2's declared bounds. Kept here so the clamp and the control agree. */
export const UI_SCALE_MIN = 0.75;
export const UI_SCALE_MAX = 1.75;

/**
 * What actually gets written to the DOM.
 *
 * ⚠ **A bad value must become 1, never `NaN` or `0`.** `zoom: NaN` is ignored
 * by both engines and leaves the chrome at its authored size, which is
 * survivable; `zoom: 0` collapses the entire chrome to nothing and there is no
 * way back because the settings button has gone with it. Settings are persisted
 * user data and a hand-edited file is a real input.
 */
export function normaliseScale(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, n));
}

/**
 * Write the scale onto the document root.
 *
 * ⚠ Set as a property on `:root` rather than passed down through props: the
 * four portalled surfaces (`Select`, `ContextMenu`, `Dialog`, `Tooltip`) render
 * outside the shell tree entirely, so a prop could never reach them. A custom
 * property is the one channel that does.
 */
export function applyUiScale(root: { style: { setProperty(k: string, v: string): void } }, value: unknown): void {
  root.style.setProperty(UI_SCALE_VAR, String(normaliseScale(value)));
}
