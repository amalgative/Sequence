/**
 * Real text widths for the SCREEN, measured in the font the browser will draw.
 *
 * ⚠⚠ **`estimateTextWidth` is wrong for this font in BOTH directions, and
 * measuring the running app is the only thing that showed it.** Its
 * `AVG_GLYPH_RATIO` of 0.54 is tuned for the plotter's stack, and against bold
 * 11px `system-ui` it gives:
 *
 * | header | real | estimated | |
 * |---|---|---|---|
 * | `Owner` | 36.0 | 29.7 | 21% NARROW |
 * | `Total float` | 54.1 | 65.3 | 17% WIDE |
 *
 * Narrow overhangs the column — a 62° header ran 4px past its own rule, which
 * is the same defect `81d5969` fixed in the plotter. Wide oversizes the band and
 * pulls a centred header off centre. An average that is right on average is no
 * use when the question is where one particular word ends.
 *
 * ⚠ **Injected, never imported by the module that needs it** — the shape
 * `output/draw.ts` already uses for `MeasureText`. `model/headerAngle.ts` and
 * `render/layout.ts` stay pure and default to the estimator, so a test gets a
 * deterministic answer with no DOM; the app passes this in. A module-level
 * measuring canvas reached from inside those would make them return different
 * answers for the same arguments depending on where they ran, and "what does
 * this sheet lay out to" would stop being a unit test.
 */

import type { MeasureText } from "../output/draw";

/**
 * ⚠ One canvas for the process, built on first use.
 *
 * Created lazily rather than at module load: this module is imported by
 * `ScheduleView`, and a `document` reference evaluated at import time would
 * throw the moment any test pulled that import in transitively.
 */
let ctx: CanvasRenderingContext2D | null = null;

/** Memoised — the grid re-renders per keystroke and the column names do not change. */
const cache = new Map<string, number>();

/**
 * The app's own UI stack, read from the document rather than copied.
 *
 * ⚠ `tokens.css` sets it in exactly one place. Duplicating the list here would
 * make a font change silently move every angled header, with the two lists
 * agreeing until somebody edited one of them.
 */
function fontFor(size: number, bold: boolean): string {
  const family =
    typeof document === "undefined"
      ? "sans-serif"
      : getComputedStyle(document.body).fontFamily || "sans-serif";
  return `${bold ? 600 : 400} ${size}px ${family}`;
}

/**
 * A `MeasureText` backed by the browser's own metrics.
 *
 * ⚠ Returns the estimator's answer where there is no canvas at all, so an
 * import of this in a non-DOM context degrades to the pure behaviour rather than
 * throwing. It is not a silent fallback in practice — the app always has one —
 * and the alternative is a crash in whatever imports `ScheduleView` next.
 */
export const measureScreenText: MeasureText = (text, size, bold = false) => {
  // ⚠ `\u0000` as an escape, not a literal NUL — `noNulBytes.test.ts` refuses
  // the literal because it makes `grep` treat the file as binary and report
  // nothing, and it caught this within a minute of my writing it.
  const key = `${bold ? "b" : "r"}${size}\u0000${text}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  if (!ctx) {
    if (typeof document === "undefined") return text.length * size * 0.54;
    ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return text.length * size * 0.54;
  }
  ctx.font = fontFor(size, bold);
  const w = ctx.measureText(text).width;
  cache.set(key, w);
  return w;
};
