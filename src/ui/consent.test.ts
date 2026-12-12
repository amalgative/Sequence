/**
 * §3.1's consent prompt — `ui/consent.ts`, which **had no test at all**.
 *
 * ⚠⚠ **BOTH ITS MUTANTS SURVIVED THE WHOLE SUITE (sweep thirteen), AND ONE OF
 * THEM REMOVES THE GUARD.** `guard === "none"` flipped to `!== "none"` makes
 * `askConsent` return `undefined` for every GUARDED action — and `undefined`
 * means *"nothing to ask, dispatch as-is"*. **A guarded action would dispatch
 * with no prompt and no consent**, which is §3.1 deleted, silently, with
 * `npm test` green.
 *
 * ⚠⚠ **The second is subtler and worse to read about afterwards.** Flipping
 * `guard === "confirm"` swaps the two messages, so somebody being asked to
 * approve *"sends something outside this project"* is instead shown *"will come
 * back as a proposal — nothing is applied until you accept"*. **That is consent
 * obtained for a materially different act**, and the module's own docblock
 * already records this exact class: the prompt once said *"moves many dates"*
 * for an action that moves none.
 *
 * ⚠ It was found by counting, before the sweep confirmed it: `consent.ts` is
 * React-free, is imported by three surfaces, and no test file imported it. **A
 * module nothing tests, on the path between a person and an irreversible
 * action.**
 *
 * ⚠ `window.confirm` is stubbed rather than injected. Injecting it would change
 * the module's signature to suit its test, and the three callers pass no such
 * argument today — `state/surface.ts` and `platform/file.ts` set the precedent
 * for standing a global up instead.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { askConsent } from "./consent";
import type { ActionGuard } from "../conductor/conductor";

/** Stand `window.confirm` up, run, and always put the global back. */
function withConfirm<T>(answer: boolean | ((message: string) => boolean), fn: () => T): T {
  const had = "window" in globalThis;
  const previous = (globalThis as { window?: unknown }).window;
  const asked: string[] = [];
  (globalThis as { window?: unknown }).window = {
    confirm: (message: string) => {
      asked.push(message);
      return typeof answer === "function" ? answer(message) : answer;
    },
  };
  try {
    return fn();
  } finally {
    // ⚠ `delete` when there was none, not `= undefined`: a `window` key holding
    // `undefined` is a different environment to no `window` at all, and this
    // repo's own IPC seam turns on exactly that distinction.
    if (had) (globalThis as { window?: unknown }).window = previous;
    else delete (globalThis as { window?: unknown }).window;
  }
}

/** What the callers do with each answer, stated once so the tests read as intent. */
const DISPATCH_AS_IS = undefined;
const DO_NOT_DISPATCH = null;

test("⛔⛔ an UNGUARDED action asks nothing and dispatches as-is", () => {
  let asked = 0;
  const r = withConfirm(() => { asked++; return true; }, () => askConsent("none", "Insert row"));
  assert.equal(r, DISPATCH_AS_IS);
  assert.equal(asked, 0, "an unguarded action put a prompt in front of somebody");
});

test("⛔⛔ a GUARDED action ALWAYS asks — this is §3.1, and nothing tested it", () => {
  /**
   * ⚠⚠ **The assertion that a surviving mutant showed was missing.** With
   * `guard === "none"` inverted, both of these return `undefined` — "dispatch
   * as-is" — and the person is never asked. The count is the load-bearing half:
   * asserting only the RETURN would pass against a version that dispatched the
   * guard without ever calling `confirm`.
   */
  for (const guard of ["confirm", "proposal"] as ActionGuard[]) {
    let asked = 0;
    const r = withConfirm(() => { asked++; return true; }, () => askConsent(guard, "Set data date"));
    assert.equal(asked, 1, `a ${guard} action dispatched without asking`);
    assert.equal(r, guard, `a ${guard} action lost its consent on the way through`);
  }
});

test("⛔ DECLINING stops the dispatch — null, never the guard", () => {
  for (const guard of ["confirm", "proposal"] as ActionGuard[]) {
    const r = withConfirm(false, () => askConsent(guard, "Publish link"));
    assert.equal(r, DO_NOT_DISPATCH, `declining a ${guard} action dispatched it anyway`);
  }
});

test("⛔⛔ each guard is asked its OWN question — the two must not swap", () => {
  /**
   * ⚠⚠ **The second surviving mutant.** `confirm` means the action sends
   * something outside the project; `proposal` means it comes back to accept or
   * reject and applies nothing until you do. **They are different promises**,
   * and a prompt that makes the wrong one is consent for a different act.
   *
   * ⚠ Asserted on the DISTINGUISHING clause of each, not on the whole string: a
   * test that pinned the sentence would fail on every wording improvement and
   * teach the next person to update it without reading it.
   */
  const asked: string[] = [];
  withConfirm((m) => { asked.push(m); return true; }, () => askConsent("confirm", "Publish link"));
  withConfirm((m) => { asked.push(m); return true; }, () => askConsent("proposal", "Convert column"));

  const [forConfirm, forProposal] = asked;
  assert.match(forConfirm, /outside this project/, "the confirm prompt stopped saying what confirm means");
  assert.match(forProposal, /proposal to accept or reject/, "the proposal prompt stopped saying what proposal means");
  assert.notEqual(forConfirm, forProposal, "both guards ask the identical question");
});

test("⚠ the prompt names the ACTION and says nothing about what it does", () => {
  /**
   * ⚠⚠ **This module already shipped that defect once and wrote it down.** The
   * proposal text read *"moves many dates"*, which was true of the only guarded
   * action that existed when it was written; driving `column.convertType`
   * produced *"'Text' moves many dates."* — and converting a column moves none.
   * **A shared prompt must not describe one caller.**
   */
  const asked: string[] = [];
  withConfirm((m) => { asked.push(m); return true; }, () => askConsent("proposal", "Convert column type"));
  assert.match(asked[0], /Convert column type/, "the prompt no longer names the action it is asking about");
  assert.ok(
    !/moves many dates|moves \d+ dates/.test(asked[0]),
    "the shared prompt is describing what one caller does again",
  );
});
