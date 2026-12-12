/**
 * `model/row.ts` — the row helpers that more than one surface depends on.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { collapsedForLevel } from "./row";
import { createRow, demoSheet } from "./factory";

test("⚠⚠ §12.6's collapse-to-level: level N shows depths 0 … N−1", () => {
  /**
   * Extracted from `output/plot.ts` so the VIEW and the PAGE cannot disagree.
   * It was the plot's private definition while §6.8's *Collapse to level* was
   * greyed with no action behind it — the only implementation lived where only
   * the plotter could reach it.
   */
  const rows = demoSheet().rows;
  const depth = (id: string) => {
    let d = 0;
    let cur = rows.find((r) => String(r.id) === id);
    while (cur?.parentId) {
      d++;
      cur = rows.find((r) => r.id === cur!.parentId);
    }
    return d;
  };

  // Level 1 — the top level alone: everything at depth 0 or below collapses.
  const l1 = collapsedForLevel(rows, 1);
  assert.ok(l1.size > 0, "the fixture is flat, so this proves nothing");
  for (const id of l1) assert.ok(depth(String(id)) >= 0);

  // Level 2 keeps depth 0 open and folds from depth 1 down.
  const l2 = collapsedForLevel(rows, 2);
  for (const id of l2) assert.ok(depth(String(id)) >= 1, `level 2 collapsed a depth-0 row`);
  assert.ok(l2.size < l1.size, "level 2 must collapse FEWER rows than level 1");

  // ⚠ Clamped, not thrown: `Math.max(1, level)` — level 0 and level 1 mean the
  // same thing here, and the ACTION maps 0 to "expand everything" before it ever
  // reaches this function.
  assert.deepEqual([...collapsedForLevel(rows, 0)].sort(), [...l1].sort());
});

/**
 * ⛔⛔ **THE TEST ABOVE STOPS AT LEVEL 2, AND `demoSheet` IS ONLY TWO DEEP — SO
 * THE DEPTH ACCUMULATOR'S STEP IS INVISIBLE TO IT.** `collapsedForLevel` walks
 * rows in order building `d = parentDepth + 1`, and a mutant stepping by 2
 * produces depths 0, 2, 4 instead of 0, 1, 2. At level 2 (`cut === 1`) both
 * readings collapse exactly the same set — a true depth-1 row is `1` under one
 * and `2` under the other, and both clear `>= 1`. **The readings only part at a
 * THIRD level**, where `cut === 2`: the original folds depth 2 and below, the
 * mutant folds depth 1 as well and hides a whole tier of the programme.
 *
 * ⚠ Which is why this needs its own fixture rather than another assertion on the
 * demo sheet: no assertion about a two-deep programme can reach it.
 */
test("⚠⚠ §12.6 — collapse-to-level 3 folds the THIRD tier only, not the second", () => {
  const parent = createRow({}, null, "n");
  const child = createRow({}, parent.id, "n");
  const grandchild = createRow({}, child.id, "n");
  const rows = [parent, child, grandchild];

  const l3 = collapsedForLevel(rows, 3);
  assert.deepEqual([...l3], [grandchild.id], "level 3 must fold the third tier and nothing above it");

  // The controls either side, so the assertion above cannot be satisfied by a
  // function that collapses too much or too little at every level.
  assert.deepEqual([...collapsedForLevel(rows, 2)].sort(), [child.id, grandchild.id].sort());
  assert.deepEqual([...collapsedForLevel(rows, 1)].sort(), [parent.id, child.id, grandchild.id].sort());
});
