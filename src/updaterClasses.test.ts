/**
 * Every class the VENDORED updater module renders is defined in our CSS.
 *
 * ⚠⚠ **This guard exists because Sequence did not have one and a sibling did.**
 * Redline's `classNames.test.ts` went red on `btn-primary`; ours was green, and
 * green for the wrong reason — nothing here was looking. A vendored component
 * renders class names chosen in another repository, so the coupling is real and
 * invisible: **the module can start rendering a new class in a sync and no
 * TypeScript error, no build failure and no other test would say so.**
 *
 * ⚠ It reads the CSS as text and the components as text. That is a weak
 * instrument and the right one — the alternative is mounting the module against
 * a real stylesheet, which tests the mount rather than the contract.
 *
 * ⛔ **A class being DEFINED is not the same as the UI being right**, and this
 * test cannot see the difference. `btn-primary` is defined now and is identical
 * to `.btn`, because Sequence's `.btn` is already the affirming button — so the
 * module's `Later` and its `Install and restart` still render alike. See
 * `tokens.css`. **The contract in `REQUIRED_HOST_CLASSES` lists which classes
 * must exist, not what relationship they must have, and this asserts the same
 * limited thing.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const src = resolve(dirname(fileURLToPath(import.meta.url)));
const updaterUi = join(src, "updater/ui");

/** Every `className="…"` literal the module renders, flattened to class names. */
function rendered(): Set<string> {
  const out = new Set<string>();
  if (!existsSync(updaterUi)) return out;
  for (const f of readdirSync(updaterUi).filter((f) => f.endsWith(".tsx"))) {
    const text = readFileSync(join(updaterUi, f), "utf8");
    for (const m of text.matchAll(/className="([^"{}]+)"/g)) {
      for (const cls of m[1].split(/\s+/).filter(Boolean)) out.add(cls);
    }
  }
  return out;
}

test("⚠ every class the vendored updater renders is styled here", () => {
  /**
   * ⚠ Skips cleanly when the module is absent rather than asserting against an
   * empty set — a test that passes because it found nothing is the shape this
   * repo keeps writing warnings about. The module arrives by
   * `updater/tools/sync.mjs`, so its absence is a normal state, not a failure.
   */
  if (!existsSync(updaterUi)) return;

  const classes = rendered();
  assert.ok(classes.size > 0, "found no className literals — this test has gone blind");

  /**
   * ⚠⚠ **COMMENTS STRIPPED, and the guard was broken without it.** `tokens.css`
   * carries a long note ABOUT `.btn-primary` directly above the rule. Deleting
   * the rule and running this test left it green: the note still contained the
   * string, so the guard was reading prose as a definition and would have
   * reported the exact defect it was written for as fixed.
   *
   * ⚠ Caught by mutation — removing the rule had to turn this red and did not.
   * **Second time today an instrument here could not tell code from a comment**;
   * the first was the spec-reference scanner. A guard that reads a file as text
   * has to be shown what it must not count.
   */
  const css = ["theme/tokens.css", "common/fileChooser.css"]
    .map((f) => readFileSync(join(src, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""))
    .join("\n");

  // ⚠ Anchored at the END too. Without `(?![\w-])`, `.btn` matches inside
  // `.btn-primary`, so a host that defined ONLY the compound rule would look
  // like it had defined the base one.
  const missing = [...classes].filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(css));
  assert.deepEqual(
    missing,
    [],
    "the updater module renders these and nothing styles them — add them to tokens.css, or fix the module upstream and re-sync",
  );
});

test("⚠⚠ the module's own stated contract and what it actually renders AGREE", () => {
  /**
   * ⚠⚠ **Two lists that must match, in two repositories.** `facts.ts` declares
   * `REQUIRED_HOST_CLASSES`; the components render class names. A class added to
   * the markup and not to the list makes the contract quietly incomplete — which
   * is how `btn-primary` reached two apps unstyled in the first place, before
   * the list existed at all.
   *
   * ⚠ Asserted in BOTH directions. A stale entry — a class the contract still
   * demands and nothing renders — costs a host real CSS for nothing, and is the
   * same failure as a planned settings row that outlived its blocker.
   */
  if (!existsSync(updaterUi)) return;
  const factsPath = join(updaterUi, "facts.ts");
  if (!existsSync(factsPath)) return;

  const facts = readFileSync(factsPath, "utf8");
  const m = facts.match(/REQUIRED_HOST_CLASSES\s*=\s*\[([^\]]*)\]/);
  assert.ok(m, "REQUIRED_HOST_CLASSES not found — this test has gone blind");

  const declared = [...m![1].matchAll(/"([^"]+)"/g)].map((x) => x[1]).sort();
  const actual = [...rendered()].sort();
  assert.deepEqual(declared, actual, "the updater's stated class contract and its markup disagree");
});
