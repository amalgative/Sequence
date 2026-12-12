/**
 * **Two percent scales live behind one column type, and one surface reads the
 * wrong one.** Found 2026-08-24 while typing XLSX cells.
 *
 * ✅ **BOTH DEFECTS ARE FIXED — 2026-08-24, later the same day.** This file
 * pinned them first, asserting the WRONG behaviour on purpose so it could not go
 * stale; when the fix landed the pinned tests failed and said what to replace
 * them with, which is exactly what they were for. They now assert the fixes.
 *
 * ⚠⚠ **Both halves had to land TOGETHER, and that is the transferable part.**
 * They were opposite ways round, so either alone made something worse — see the
 * table below.
 *
 * ## The two scales
 *
 * | Where | Stored | Renders |
 * |---|---|---|
 * | an AUTHORED `percent` cell | `0.6` (0–1) | `60%` — `formatCell` multiplies by 100 |
 * | the engine's `percentCompleteDuration` | `40` (0–100) | `40%` — `derivedCellText` appends `%` |
 *
 * Both columns are `type: "percent"`. They render identically and differ by
 * **100×** underneath. Nothing compares them, because until now nothing read a
 * percent as a NUMBER — every consumer went through a formatter.
 *
 * ## Why it is a defect and not a user error
 *
 * Everywhere else in the product, typing into a percent field uses DISPLAY
 * units: `coerce("60", percentCol)` stores `0.6`, and `editText(0.6)` shows
 * `60`. **The rule and filter editors are the only place a typed percent is not
 * coerced** — `RulesPanel.tsx` stores `e.target.value` verbatim — so `50` there
 * means 5000%.
 *
 * ⚠⚠ **`FilterSchema` is shared by FOUR surfaces**: §3.5 conditional formatting
 * (`model/formatting.ts`), §3.4 filters (`model/view.ts`), §13.5 notification
 * subscriptions (`model/notification.ts`) and §14 row permissions
 * (`model/permissions.ts`). A threshold typed against an authored percent column
 * is wrong in all four.
 *
 * ⚠ For RULE THRESHOLDS the derived `% Complete` column is unaffected: its
 * 0–100 storage happens to match what a user types, so the same rule text is
 * correct there and wrong one column over. **That is what makes it invisible.**
 *
 * ## ⚠⚠ …but it is NOT unaffected elsewhere — there are TWO defects here
 *
 * **Corrected 2026-08-24, an hour after this file was written**, by checking
 * whether `ValueReader` had consumers outside comparison. **It does**, and they
 * FORMAT what it returns: `render/grid/group.ts` and
 * `render/gantt/barLabels.ts` both pass it to `formatCell`, which multiplies a
 * `percent` column by 100. So the derived 0–100 value renders as **"4000%"** in
 * a group header while the cell beside it reads *40%*.
 *
 * | | Rule thresholds | Grouping / bar labels |
 * |---|---|---|
 * | AUTHORED percent | ⚠ broken (typed units vs 0–1) | ✅ correct |
 * | DERIVED `% Complete` | ✅ correct by coincidence | ⚠⚠ **"4000%"** |
 *
 * ⚠⚠ **They are opposite ways round, which is why fixing either ALONE makes
 * something worse.** Normalising the reader to 0–1 fixes the grouping column
 * and breaks the rule column; coercing thresholds fixes the rule column and
 * leaves the grouping one. **Both halves have to land together.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { coerce, editText, formatCell } from "./coerce";
import { derivedCellText } from "./derived";
import { makeValueReader, ruleMatches, type FormatRule } from "./formatting";
import { groupRows } from "./group";
import { barLabelPlacements } from "../render/gantt/barLabels";
import { scheduleSheet } from "../engine/bridge";
import { demoSheet } from "./factory";
import type { Column } from "./column";

const percentCol = {
  id: "col_pct",
  name: "Retention",
  type: "percent",
  width: 90,
  options: {},
} as unknown as Column;

test("an AUTHORED percent stores 0–1 and a DERIVED one stores 0–100", () => {
  // The two halves of the collision, pinned so neither can move silently.
  assert.equal(formatCell(0.6, percentCol), "60%", "authored percent is no longer 0–1");
  assert.equal(
    derivedCellText(
      { system: "percentCompleteDuration" },
      { percentCompleteDuration: 40 } as never,
      "row_1",
      undefined,
    ),
    "40%",
    "derived percent is no longer 0–100",
  );
});

test("everywhere a user TYPES a percent, the unit is 0–100 — that is the product's convention", () => {
  // This is why the rule editor is the odd one out rather than the rest being
  // wrong: the cell editor, which is the surface a user learns first, is 0–100.
  assert.deepEqual(coerce("60", percentCol), { ok: true, value: 0.6 });
  assert.equal(editText(0.6, percentCol), "60");
});

test("✅ a §3.5 rule reads its threshold in the column's own scale", () => {
  /**
   * ⚠⚠ **Was a PINNED DEFECT.** A rule editor stores what the user typed
   * verbatim, and everywhere else in the product a typed percent is in DISPLAY
   * units — so *"Retention > 50"* on a cell showing **60%** compared 50 against
   * 0.6 and never fired, while *"< 50"* fired on every row. `compare` now reads
   * the threshold through `parsePercent`, the same function the cell editor
   * uses.
   *
   * ⚠ The control below is the point. An earlier probe of this used `op: "gt"`,
   * which is not an operator `compare()` knows, so it fell to `default: false`
   * and reported BOTH thresholds as non-matching — which looked exactly like a
   * finding and was an instrument failure. **Get a baseline that CAN match.**
   */
  const sheet = demoSheet();
  sheet.columns.push(percentCol);
  const row = sheet.rows[1]!;
  row.cells[percentCol.id] = 0.6; // the grid shows "60%"
  const read = makeValueReader(sheet.columns, sheet.rows, null, null);

  const matches = (op: string, value: string) =>
    ruleMatches(
      {
        id: "rule_1",
        name: "n",
        enabled: true,
        columnIds: [percentCol.id],
        condition: { combinator: "and", conditions: [{ columnId: percentCol.id, op, value }] },
        format: { background: "#ff0000" },
      } as unknown as FormatRule,
      row.id,
      read,
    );

  // A user reads "60%" off the grid and types 50. It now means 50%.
  assert.equal(matches("greaterThan", "50"), true, "a typed 50 is not being read as 50%");
  assert.equal(matches("lessThan", "50"), false, "a typed 50 is not being read as 50%");

  // ⚠⚠ **A rule SAVED BEFORE the fix still works.** `parsePercent` reads both
  // conventions — "50" and "0.5" both give 0.5 — so nobody's existing rule
  // silently inverted when this landed. That property is why the coercion goes
  // through `parsePercent` rather than a local division by 100.
  assert.equal(matches("greaterThan", "0.5"), true, "a rule saved before the fix stopped working");
  // ⚠ And a percent SIGN is read too, since a rule box invites one.
  assert.equal(matches("greaterThan", "50%"), true, "an explicit percent sign is not read");
});

test("✅ a group's % Complete SUMMARY reads 40%, agreeing with the cells under it", () => {
  /**
   * ⚠⚠ **THIS TEST POINTED AT AN UNREACHABLE SURFACE AND WAS RE-AIMED.** It
   * called `groupKeyOf` directly with the `% Complete` column — and **a percent
   * column can never be a group KEY**: `GROUPABLE_COLUMN_TYPES` is
   * `["dropdown", "contact", "symbol", "date"]`, and `setGroupBy` refuses
   * anything else. Verified in the running app: the dispatch was a silent no-op.
   * **The bug was real; the test proved it on the one path of three the product
   * cannot reach.**
   *
   * The reachable paths are both FORMATTERS of a value the reader hands over:
   *
   *   · `render/grid/group.ts`'s **aggregate** — group by something groupable
   *     (Owner) and the `% Complete` column shows a duration-weighted mean
   *     through `formatCell`. That is this test.
   *   · `render/gantt/barLabels.ts` — any column may fill a bar-label slot.
   *     ⚠ Confirmed live: `setBarLabelSlot("right", pctColumnId)` was ACCEPTED.
   *
   * Before the reader was normalised, both rendered **"4000%"** beside cells
   * reading *40%*.
   *
   * ⚠ Through `groupRows`, the exported entry the grid actually calls — not the
   * private `aggregate`, and not a stub. **The last version of this test stubbed
   * the reader and passed with the fix reverted.**
   */
  const sheet = demoSheet();
  const pct = sheet.columns.find((c) => c.system === "percentCompleteDuration")!;
  const owner = sheet.columns.find((c) => c.type === "contact")!;

  // Two rows in one group, both 40% — so the weighted mean is unambiguously 40.
  for (const row of [sheet.rows[1]!, sheet.rows[2]!]) {
    row.cells[pct.id] = 0.4;
    row.cells[owner.id] = "ann@x";
  }
  const result = scheduleSheet(sheet)!;

  // ⚠ CONTROL: the engine really did receive 40, so a failure below is the
  // reader's scale and not a fixture that never progressed.
  assert.equal(
    result.tasks.get(String(sheet.rows[1]!.id))?.percentCompleteDuration,
    40,
    "the fixture did not progress — this test would prove nothing",
  );

  const read = makeValueReader(sheet.columns, sheet.rows, result, null);
  const grouped = groupRows({
    sheet,
    rows: sheet.rows.map((row, i) => ({ row, depth: 0, index: i }) as never),
    groupBy: [owner],
    read,
  });
  const group = grouped.headers.find((h) => h.label.includes("ann@x"));
  assert.ok(group, `no group for the owner — labels were ${grouped.headers.map((h) => h.label).join(", ")}`);
  assert.equal(group!.summary[pct.id], "40%", "the group summary disagrees with the cells under it");
});

test("✅ the SECOND reachable door — a % Complete BAR LABEL reads 40%, not 4000%", () => {
  /**
   * ⚠⚠ **Two reachable doors, and until now only one had an assertion** — the
   * exact shape this repo keeps finding, applied to my own fix. The group
   * aggregate above and this bar label are BOTH formatters of the value
   * `makeValueReader` hands over, and both rendered **"4000%"** before it was
   * normalised.
   *
   * ⚠ Reachability confirmed by DRIVING, not assumed:
   * `setBarLabelSlot("right", pctColumnId)` was accepted in the running app and
   * `view.barLabels.right` held the percent column's id. That is what
   * distinguishes this door from `groupKeyOf`, which the product silently
   * refuses and which the first version of these tests wrongly asserted.
   */
  const sheet = demoSheet();
  const pct = sheet.columns.find((c) => c.system === "percentCompleteDuration")!;
  sheet.rows[1]!.cells[pct.id] = 0.4;
  const result = scheduleSheet(sheet)!;
  const read = makeValueReader(sheet.columns, sheet.rows, result, null);

  // ⚠ CONTROL: the engine holds 40, so a failure below is the reader's scale.
  assert.equal(result.tasks.get(String(sheet.rows[1]!.id))?.percentCompleteDuration, 40);

  const placements = barLabelPlacements({
    sheet,
    rowId: String(sheet.rows[1]!.id),
    slots: { left: null, right: pct.id, inside: null, above: null },
    box: { x: 100, top: 10, width: 200, height: 12 },
    read,
  });
  const right = placements.find((p) => p.slot === "right");
  assert.ok(right, "the right slot drew nothing");
  assert.equal(right!.text, "40%", "the bar label disagrees with the cell");
});
