/**
 * §3.4's grouping levels, where the panel meets a sheet that changed under it.
 *
 * ⚠ Source assertions. There is no DOM in this suite, and the alternative — a
 * unit test of a correct component — says nothing about whether anything on
 * screen reaches for it, which is the note `collabStore.ts` carries four times.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";


test("⛔⛔ A GROUPING LEVEL WHOSE COLUMN IS GONE IS SHOWN IN THE PANEL, not swallowed", () => {
  /*
   * Deleting a column leaves its id in `groupBy`. `rowModel` drops the level so
   * the grid still draws — tested in `rowModel.test.ts` — and until this, NOTHING
   * said a level had gone: the screen simply grouped more coarsely than the panel
   * claimed. That is the silent half of invariant 8, where what disappears is not
   * a row but a rule about rows.
   *
   * ⚠ A source assertion, because this panel has no DOM here. It anchors on the
   * two things that must both exist: the per-level branch that detects a missing
   * column, and the sentence that explains it. Comments are stripped first — the
   * prose above says "a column that is no longer on this sheet" too.
   */
  const src = readFileSync(new URL("./panels/ViewsPanel.tsx", import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  assert.match(
    src,
    /const missing = groupBy\.filter\(\(id\) => !sheet\.columns\.some\(\(c\) => c\.id === id\)\)/,
    "the panel works out which levels name a column that is gone",
  );
  assert.match(src, /A removed column — this level groups nothing/, "the level itself says so");
  assert.match(src, /no longer on this sheet/, "and the section explains it once");

  /*
   * ⚠⚠ NOT auto-removed. Editing the author's view on their behalf while they are
   * looking at something else is a worse answer than telling them, and the id is
   * the only remaining record of which column the level meant.
   */
  assert.ok(
    !/useEffect\([^)]*setGroupBy/.test(src),
    "nothing quietly rewrites the levels behind the author's back",
  );
});
