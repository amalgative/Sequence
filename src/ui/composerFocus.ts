/**
 * The row comment composer's accessible name, and the code that puts the caret
 * in it. `keymap.md`'s Ctrl/Cmd+Alt+M — *Add a comment on the row*.
 *
 * ⚠ A module of its own rather than a corner of `App.tsx` or `RowDetailPanel.tsx`,
 * for two reasons: the label is shared by the panel that renders the field and
 * the chord that finds it, so it must not be a string typed twice; and the retry
 * below has a contract worth testing, which a test cannot reach through a file
 * that imports React.
 */

/**
 * The composer's accessible name, and the handle the chord focuses it by.
 *
 * ⚠⚠ **A CONSTANT rather than the same string in two files.** `App.tsx` finds
 * the input with `document.querySelector` after opening the panel, so the two
 * must agree; a literal in each place is a coupling nothing checks, and renaming
 * the label would leave the chord silently focusing nothing.
 *
 * ⚠ It is also the accessible name a screen reader announces. Change it for that
 * reason if you must — the chord follows automatically.
 */
export const COMMENT_INPUT_LABEL = "New comment";

/** How many attempts, and how far apart. Exported so the test states the same numbers once. */
export const COMPOSER_FOCUS_TRIES = 12;
export const COMPOSER_FOCUS_INTERVAL_MS = 16;

/**
 * Put the caret in the composer once React has actually rendered it.
 *
 * ⚠⚠ **A single `requestAnimationFrame` was NOT enough, and the suite could
 * never have told me.** Opening the panel is a state change; the input does not
 * exist until React commits the re-render, which is often a frame or more later.
 * Driven on the web shell 2026-08-26: the panel opened, the composer rendered,
 * and `document.activeElement` was still `BODY`. **The chord looked like it
 * worked and the caret was nowhere** — the same class as `Mod+P` being bound to
 * nothing, and equally invisible to a unit test.
 *
 * ⚠⚠ **`setTimeout`, deliberately, NOT `requestAnimationFrame`.** The first fix
 * retried across animation frames and STILL failed, because **rAF does not fire
 * at all in a page that is not compositing.** Measured rather than reasoned:
 * `document.hidden` true, `rafFired: 0`, `timeoutFired: 1`. So an rAF-based
 * focus is dead in a background tab, and an rAF-based TEST of it could never go
 * green either — the instrument and the feature would have failed together, in
 * the one arrangement where that looks like agreement.
 *
 * ⚠ It RETRIES rather than guessing a single delay, and gives up quietly.
 * Giving up is a real outcome, not a failure: with no identity configured
 * `RowComments` renders no composer at all, and the panel correctly says
 * *"Set an identity in Settings ▸ Collaboration to post."*
 * ⚠ Bounded, because an unbounded retry for something that will never appear is
 * a spin nothing would ever report.
 */
export function focusComposer(triesLeft: number = COMPOSER_FOCUS_TRIES): void {
  const el = document.querySelector<HTMLInputElement>(`[aria-label="${COMMENT_INPUT_LABEL}"]`);
  if (el) {
    el.focus();
    return;
  }
  if (triesLeft > 0) setTimeout(() => focusComposer(triesLeft - 1), COMPOSER_FOCUS_INTERVAL_MS);
}
