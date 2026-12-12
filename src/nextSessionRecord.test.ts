import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
// @ts-expect-error — untyped tool module; the public copy leaves NEXT_SESSION.md out
import { publicCopySkip } from "../tools/public-snapshot.mjs";

/**
 * ⚠⚠ **`NEXT_SESSION.md` HAS A LIVE/RECORD BOUNDARY AND THIS KEEPS IT HONEST.**
 *
 * Added 2026-08-28, after a sweep of the live documents found five false claims
 * and **four of the five were in that one file** — every one an undated,
 * present-tense sentence sitting in what was really a record: *"`verify.mjs`
 * **still** exits 0 on a missing target"* (fixed the day before), *"**FOUR
 * RULINGS ARE OPEN**"* (all four ruled the day before), *"the **83** rows"* (87),
 * *"**11 chords** remain"* (one).
 *
 * ⚠⚠ **That was not four mistakes. It was one missing structure, four times** —
 * which is why this is a gate over the STRUCTURE and not a fifth correction.
 * `HANDOFF.md` had the convention all along (*"everything below is dated
 * history"*) and its dated sections aged honestly; this file had 1,100 lines of
 * undated narrative that read as current at every point.
 *
 * ## ⚠ What it enforces, and what it deliberately does not
 *
 * **Every top-level `##` below the boundary carries a DATE.** Subsections
 * inherit their parent's date — requiring one on every `###` would fight the way
 * a day's findings are written up, and a noisy gate gets ignored.
 *
 * ⚠ It cannot tell a stale SENTENCE from a fresh one; nothing can. What it does
 * is make the reader's question answerable — *"am I in the live part or the
 * archive?"* — which is the question that had no answer when the four claims
 * were written. **It raises the floor; it does not close the class.**
 *
 * ⚠ `HANDOFF.md` follows the same convention and is NOT covered here, for a
 * measured reason: its deep archive contains a whole superseded prompt with
 * `## ▶` subsections that predate the convention, so the same rule would go red
 * on history nobody should rewrite. **Extending this there means dealing with
 * that first, and pretending otherwise would be a guard written to pass.**
 */

const HERE = dirname(fileURLToPath(import.meta.url));
/** ⚠ Anchored on `import.meta.url`, never on this repo's folder name — `selfRepoName.test.ts` lints exactly that. */
const DOC = resolve(HERE, "..", "NEXT_SESSION.md");
const MARKER = "# ▶ EVERYTHING BELOW THIS LINE IS A DATED RECORD";

const doc = () => readFileSync(DOC, "utf8").split("\n");
/**
 * ⚠ `NEXT_SESSION.md` is an internal document the public snapshot leaves out
 * (`tools/public-snapshot.mjs`). There, and only there, these tests skip with that
 * reason; in this tree the helper returns `false` and a missing file fails as before.
 */
const skip = publicCopySkip(resolve(HERE, ".."), "NEXT_SESSION.md");

test("⚠⚠ the live/record boundary exists, exactly once", { skip }, () => {
  const marks = doc().filter((l) => l.startsWith(MARKER));
  assert.equal(
    marks.length,
    1,
    `NEXT_SESSION.md must carry exactly one "${MARKER}" line — found ${marks.length}. ` +
      "Without it every assertion below passes over an empty set.",
  );
});

test("⚠⚠ every top-level section below the boundary carries a date", { skip }, () => {
  const lines = doc();
  const at = lines.findIndex((l) => l.startsWith(MARKER));
  assert.ok(at >= 0, "boundary missing — the test above says why that matters");

  const below = lines.slice(at + 1);
  const headings = below.filter((l) => /^## /.test(l));

  /**
   * ⚠⚠ **VACUITY CONTROL.** "Every heading below carries a date" is true for free
   * of zero headings, and the boundary drifting to the end of the file is exactly
   * how that happens — silently, with the gate still green.
   */
  assert.ok(
    headings.length >= 3,
    `only ${headings.length} dated sections below the boundary — either the archive ` +
      "was emptied or the marker has drifted down the file. Both need a human.",
  );

  const undated = headings.filter((h) => !/\b20\d\d-\d\d-\d\d\b/.test(h));
  assert.deepEqual(
    undated,
    [],
    "these sit BELOW the record boundary and carry no date:\n" +
      undated.map((h) => `    ${h}`).join("\n") +
      "\n  A dated entry ages honestly because the date does the work; an undated\n" +
      "  present-tense section claims the current moment forever. Either date it, or —\n" +
      "  if it is still true NOW — move it ABOVE the boundary, which is what it is for.",
  );
});

test("⚠ the LIVE half is not empty either — the other way this goes vacuous", { skip }, () => {
  const lines = doc();
  const at = lines.findIndex((l) => l.startsWith(MARKER));
  const above = lines.slice(0, at).filter((l) => /^## /.test(l));
  assert.ok(
    above.length >= 3,
    `only ${above.length} live sections above the boundary. If the split ever ends up ` +
      "with everything in the archive, this file has stopped being a starting point.",
  );
});
