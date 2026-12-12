import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COMMENT_INPUT_LABEL,
  COMPOSER_FOCUS_INTERVAL_MS,
  COMPOSER_FOCUS_TRIES,
  focusComposer,
} from "./composerFocus";

/**
 * The retry contract behind `keymap.md`'s Ctrl/Cmd+Alt+M.
 *
 * ⚠⚠ **These tests exist because the DRIVEN run found what the suite could not,
 * twice in a row.** First the chord opened the panel and left the caret on
 * `BODY` — one `requestAnimationFrame` fires before React has committed the new
 * input. Then the rAF-based *fix* failed too, because **rAF does not fire at all
 * in a page that is not compositing**. Neither fault is visible to a test that
 * only checks the binding resolves, and the second would have been invisible to
 * an rAF-based test as well: the instrument and the feature would have failed
 * together, which reads exactly like agreement.
 *
 * ⚠ So what is pinned here is the part that CAN be pinned without a browser —
 * that it keeps looking, that it stops, and that it focuses what it finds. The
 * caret actually landing is proved by driving; see `HANDOFF.md`.
 */

/** The smallest `document` this needs. `querySelector` answers on the nth call. */
function fakeDocument(appearsOnCall: number) {
  const state = { calls: 0, focused: 0, selector: "" };
  const el = {
    focus() {
      state.focused++;
    },
  };
  (globalThis as { document?: unknown }).document = {
    querySelector(sel: string) {
      state.calls++;
      state.selector = sel;
      return state.calls >= appearsOnCall ? el : null;
    },
  };
  return state;
}

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * ⛔⛔ **WAIT FOR THE CONDITION, NEVER FOR A DURATION — AND THIS FILE LEARNED IT
 * THE EXPENSIVE WAY.** Two of the tests below used to sleep a fixed multiple of
 * `COMPOSER_FOCUS_INTERVAL_MS` and then assert. **That is a race, because the two
 * sides are not the same shape:** `focusComposer` chains TWELVE sequential
 * `setTimeout`s — each scheduled only once the previous has fired — while the
 * test waits with ONE. Every unit of scheduling delay is paid twelve times by the
 * chain and once by the sleep, so a margin of six intervals is really half an
 * interval per step.
 *
 * ⚠⚠ **It flaked at roughly 1 pass in 40 under CPU load, and green every time on
 * an idle machine** — which is why it survived so long. ⛔ **It corrupted the
 * mutation record twice**: `mutation-sweep.mjs`'s `trial` reads any non-zero
 * runner exit as "the mutant was killed", so a flake here recorded a surviving
 * mutant as `closed` — a gap written down as coverage. Two consecutive full
 * `--verify` passes each carried one such false kill.
 *
 * ▶▶ So these poll. The deadline is generous because it is a FAILURE deadline,
 * not a measurement: nothing here asserts how LONG the retry takes, only that it
 * happens, that it stops, and how many times it looked.
 */
async function waitFor(predicate: () => boolean, what: string, timeoutMs = 5_000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) assert.fail(`timed out after ${timeoutMs}ms waiting for ${what}`);
    await settle(4);
  }
}

test("⚠ it focuses the composer as soon as the element exists", async () => {
  const state = fakeDocument(1);
  focusComposer();
  assert.equal(state.focused, 1, "an element present on the first look should be focused synchronously");
  assert.equal(state.calls, 1, "and it must not keep looking after it has found it");
});

test("⚠⚠ it KEEPS LOOKING — the render lands after the state change, not with it", async () => {
  const state = fakeDocument(3);
  focusComposer();
  assert.equal(state.focused, 0, "not there yet on the first look");
  await waitFor(() => state.focused === 1, "the composer to be focused on a later attempt");
  assert.equal(state.calls, 3, "it should have stopped looking the moment it found the input");
});

test("⚠⚠ it GIVES UP, and giving up is the correct outcome with no identity set", async () => {
  // RowComments renders no composer at all when nobody is identified, so this
  // is the ordinary case rather than an error — it must stop, and stay quiet.
  const state = fakeDocument(Number.MAX_SAFE_INTEGER);
  focusComposer();
  await waitFor(() => state.calls >= COMPOSER_FOCUS_TRIES + 1, "the retry chain to run out of tries");

  // ⚠⚠ **And then it STOPS.** Reaching the last try proves it is bounded from
  // below; only a QUIET PERIOD afterwards proves it is bounded from above. The
  // old fixed sleep conflated the two, and asserted neither reliably.
  const atTheEnd = state.calls;
  await settle(COMPOSER_FOCUS_INTERVAL_MS * 8);
  assert.equal(state.calls, atTheEnd, "it kept looking after the last try — an unbounded spin nothing would report");
  assert.equal(state.focused, 0, "nothing was ever there to focus");
  assert.equal(
    state.calls,
    COMPOSER_FOCUS_TRIES + 1,
    "⚠ bounded: the first look plus one per remaining try, and then it stops.",
  );
});

test("⚠ it looks for the label the panel actually renders", async () => {
  const state = fakeDocument(1);
  focusComposer();
  assert.equal(state.selector, `[aria-label="${COMMENT_INPUT_LABEL}"]`);
  // ⚠ The panel imports this same constant, so the two cannot drift — that is
  // the whole reason it is not a string typed in both files.
  assert.equal(COMMENT_INPUT_LABEL, "New comment");
});
