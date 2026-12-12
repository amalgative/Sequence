/**
 * §2.3's **Free float** column — the display half of a value the engine has
 * always computed.
 *
 * ⚠⚠ **Nothing was missing from the engine.** `schedule.ts` computes
 * `freeFloat`, `types.ts` carries it on every `TaskResult`,
 * `conductor/actions.ts` already returned it, `column.ts` already declared it a
 * system column AND already answered `isDerived` for it, and `formatting.ts` had
 * been reading `res.freeFloat` for conditional rules since before any column
 * existed — **so a rule could colour a row by free float while no cell could
 * show it.** What was missing was a column and a case in `derived.ts`.
 *
 * ⚠ `factory.test.ts`'s `KNOWN_UNBUILT` carried it with the reason "computed by
 * the engine, never surfaced". Removing that entry is what makes this file's
 * absence a failure rather than a documented gap, and the register's
 * `free-float-column` row closes on `sheetColumns.includes("freeFloat")`.
 *
 * ⛔⛔ **HIDDEN BY DEFAULT, AND THAT IS TESTED HERE RATHER THAN ASSUMED.**
 * `reconcileSystemColumns` appends missing system columns to every scheduled
 * sheet on OPEN, so a visible default would put a new column across the grid of
 * every programme anybody has saved. §2.3 says system columns may be hidden and
 * lists what the schedule ADDS, not what it shows.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createScheduleSheet, createColumn, createRow, reconcileSystemColumns } from "./factory";
import { isDerivedColumn, findSystemColumn } from "./column";
import { derivedCellText } from "./derived";
import type { Sheet } from "./index";

const scheduleSheet = () => createScheduleSheet("Programme");
const freeFloatCol = (sheet: Sheet) => findSystemColumn(sheet.columns, "freeFloat");

test("⚠⚠ enabling the schedule adds a Free float column (§2.3)", () => {
  const sheet = scheduleSheet();
  const col = freeFloatCol(sheet);
  assert.ok(col, "the schedule adds no Free float column");
  assert.equal(col.name, "Free float");
  assert.equal(col.type, "number", "float is a number of working days, not a duration string");
});

test("⚠⚠ it arrives HIDDEN — an upgrade must not rearrange anybody's grid", () => {
  /**
   * ⚠ Asserted against its SIBLING rather than alone: `totalFloat` is visible and
   * this is not, and stating the pair is what stops somebody 'fixing' the
   * inconsistency without reading why.
   */
  const sheet = scheduleSheet();
  assert.equal(freeFloatCol(sheet)!.hidden, true, "Free float is visible by default");
  assert.notEqual(
    findSystemColumn(sheet.columns, "totalFloat")!.hidden,
    true,
    "Total float has become hidden too — the pair is meant to differ",
  );
});

test("⚠⚠ an EXISTING programme gains it on open, appended, with the layout untouched", () => {
  /**
   * `reconcileSystemColumns` runs inside deserialize. This is the path by which
   * every saved `.ammg` acquires the column — additive, at the end, and leaving
   * the widths and order the user chose exactly as they were.
   */
  const fresh = scheduleSheet();
  const old: Sheet = {
    ...fresh,
    columns: fresh.columns.filter((c) => c.system !== "freeFloat"),
    rows: [createRow({})],
  };
  assert.equal(freeFloatCol(old), undefined, "the fixture already has the column — nothing is proven");
  const before = old.columns.map((c) => c.id);

  const repaired = reconcileSystemColumns(old);

  assert.ok(freeFloatCol(repaired), "an existing programme did not gain the column on open");
  assert.deepEqual(
    repaired.columns.slice(0, before.length).map((c) => c.id),
    before,
    "the repair reordered columns the file already had",
  );
  assert.equal(repaired.columns[repaired.columns.length - 1].system, "freeFloat", "it was not appended");
  assert.equal(freeFloatCol(repaired)!.hidden, true, "it arrived visible on an existing programme");
});

test("⚠ a plain table gains nothing — §1.2 keeps the schedule off out of it", () => {
  const fresh = scheduleSheet();
  const plain: Sheet = { ...fresh, scheduleEnabled: false, columns: fresh.columns.filter((c) => !c.system) };
  assert.equal(freeFloatCol(reconcileSystemColumns(plain)), undefined, "a spreadsheet was given a float column");
});

test("⚠⚠ the cell SHOWS the engine's value — the case that was missing", () => {
  /**
   * ⛔ Without the `derived.ts` case the column exists and every cell renders
   * blank, which reads as "the engine computes nothing" rather than as a missing
   * switch arm. **The value is asserted, not merely its presence.**
   */
  const sheet = scheduleSheet();
  const col = freeFloatCol(sheet)!;
  const result = { start: "2026-01-05", finish: "2026-01-09", totalFloat: 7, freeFloat: 3, critical: false, percentCompleteDuration: 0 };

  assert.equal(derivedCellText(col, result as never, "row_x", undefined), "3", "the Free float cell does not show the engine's free float");
  // The control: it is not simply echoing total float.
  assert.equal(
    derivedCellText(findSystemColumn(sheet.columns, "totalFloat")!, result as never, "row_x", undefined),
    "7",
    "the two float columns read the same value",
  );
});

test("⚠⚠ it is DERIVED — a fill or a paste may never author it (A5)", () => {
  const sheet = scheduleSheet();
  assert.equal(isDerivedColumn(freeFloatCol(sheet)!), true, "Free float is authorable");
  // ⚠ The control: an ordinary column is NOT derived, so the predicate is
  // actually looking rather than answering true for anything with a `system`.
  assert.equal(isDerivedColumn(createColumn("Trade", "text")), false, "isDerivedColumn answers true for everything");
  assert.equal(isDerivedColumn(findSystemColumn(sheet.columns, "duration")!), false, "an AUTHORED system column reads as derived");
});

test("⚠ zero is shown, not blanked — an on-plan row said nothing otherwise", () => {
  /**
   * ⚠ The boundary that matters for a float column: `0` is a fact ("this row
   * cannot slip at all"), and a falsy check would render it the same as an
   * unscheduled row.
   */
  const sheet = scheduleSheet();
  const col = freeFloatCol(sheet)!;
  const zero = { start: "2026-01-05", finish: "2026-01-09", totalFloat: 0, freeFloat: 0, critical: true, percentCompleteDuration: 0 };
  assert.equal(derivedCellText(col, zero as never, "row_x", undefined), "0", "a row with no free float renders blank");
});
