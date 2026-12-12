/**
 * §2.1's dropdown values — what a dropdown column offers.
 *
 * ⚠⚠ **No system dropdown in this product carried a vocabulary.** The
 * 2026-08-14 menu audit found it and wrote it down verbatim: `options.values` is
 * EMPTY on every system column, the grid has no dropdown picker at all, and
 * "setting a constraint meant typing `startNoEarlierThan` into a hidden column
 * with the vocabulary written down nowhere a user could reach". Four enums
 * existed — constraints, scheduling modes, duration types, accruals — and none
 * of them reached a cell.
 *
 * ⚠ The consequence nobody had noticed: `restrictToListValues` was authorable
 * from the column's own rules dialog, and `coerce` only enforces it when
 * `values.length > 0`. Ticking it on a constraint column therefore restricted
 * NOTHING, silently — a validation toggle that could not fire.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { SYSTEM_DROPDOWN_VALUES, valuesFor } from "./dropdownValues";
import { CONSTRAINT_TYPES } from "./sheet";
import { coerce } from "./coerce";
import { createColumn } from "./factory";
import type { Column } from "./column";

const constraintColumn = (extra: Partial<Column> = {}): Column => ({
  ...createColumn("Constraint", "dropdown"),
  system: "constraint",
  ...extra,
});

test("⚠⚠ a system dropdown offers its own enum, with no stored values at all", () => {
  // The whole point: resolved from `column.system` at READ time, so every sheet
  // already on disk gains it without a migration.
  const col = constraintColumn();
  assert.deepEqual(col.options.values, undefined, "the fixture must have NO stored values");
  assert.deepEqual(valuesFor(col), [...CONSTRAINT_TYPES]);
});

test("all four system dropdowns carry a vocabulary", () => {
  for (const system of ["constraint", "scheduling", "durationType", "fixedCostAccrual"]) {
    assert.ok(
      (SYSTEM_DROPDOWN_VALUES[system]?.length ?? 0) > 0,
      `${system} offers nothing, which is the state this module exists to end`,
    );
  }
});

test("⚠⚠ `restrictToListValues` now RESTRICTS on a system column — it could not before", () => {
  // `coerce` enforces the flag only when `values.length > 0`. With every system
  // column's values empty, ticking it fell straight through to "accept
  // anything" — and looked exactly like a validation that was working.
  const col = constraintColumn({ validation: { restrictToListValues: true } as Column["validation"] });
  const bad = coerce("startNoEarlierThanish", col);
  assert.equal(bad.ok, false, "a value outside the vocabulary was accepted");
  const good = coerce("startNoEarlierThan", col);
  assert.equal(good.ok, true);
  assert.equal(good.ok === true && good.value, "startNoEarlierThan");
});

test("⚠ it matches case-insensitively and stores the CANONICAL spelling", () => {
  // The engine reads `startNoEarlierThan`. Storing what the user typed would
  // leave a value nothing acts on, which is worse than refusing it.
  const col = constraintColumn({ validation: { restrictToListValues: true } as Column["validation"] });
  const r = coerce("STARTNOEARLIERTHAN", col);
  assert.equal(r.ok === true && r.value, "startNoEarlierThan");
});

test("⚠⚠ an AUTHORED list wins over the system vocabulary rather than merging", () => {
  // Somebody who restricts `scheduling` to `auto` means the row cannot be
  // manual. Merging the enum back in would offer `manual` alongside it and
  // answer a question nobody asked.
  const col = constraintColumn({ options: { values: ["asap", "alap"] } });
  assert.deepEqual(valuesFor(col), ["asap", "alap"]);
  assert.ok(!valuesFor(col).includes("mustStartOn"));
});

test("⚠ a plain user dropdown with no list offers nothing, and that is not an error", () => {
  // Most dropdowns are somebody's own vocabulary and have not been listed yet.
  // Offering them a system enum by accident would be worse than offering
  // nothing — a Trade column suggesting `finishNoLaterThan`.
  const col = createColumn("Trade", "dropdown");
  assert.deepEqual(valuesFor(col), []);
});

test("⚠ a non-dropdown system column offers nothing", () => {
  // `valuesFor` is keyed on `system`, so a date column named `constraintDate`
  // must not pick up a neighbouring vocabulary.
  const col = { ...createColumn("Constraint date", "date"), system: "constraintDate" } as Column;
  assert.deepEqual(valuesFor(col), []);
});

test("⚠⚠ the vocabularies are the REAL enums, not copies typed out beside them", () => {
  // Two hand-kept lists of one vocabulary is how they come apart — and a
  // constraint the picker offers but the engine rejects is the worst version of
  // that, because it looks like the user's mistake.
  assert.deepEqual(SYSTEM_DROPDOWN_VALUES.constraint, CONSTRAINT_TYPES);
  assert.equal(SYSTEM_DROPDOWN_VALUES.constraint!.length, 8, "§4.5 has eight constraints");
});
