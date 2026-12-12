/**
 * §7.7's Owner column and its reader.
 *
 * ⚠ The load-bearing assertions here are the two that catch a column being
 * half-added — the failure `varianceColumns.test.ts` was written for after four
 * variance columns sat in `SCHEDULE_SYSTEM_COLUMNS` with nothing creating them,
 * and the one §4.7's actuals hit from the other side: named, created on NEW
 * sheets, and never repaired onto the sheets people already had.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createRow, createScheduleSheet, reconcileSystemColumns } from "./factory";
import { SCHEDULE_SYSTEM_COLUMNS, isDerivedColumn } from "./column";
import { hasOwnerColumn, ownerOf, ownerReaderFor } from "./owner";
import { SheetSchema } from "./sheet";
import { newId } from "./ids";
import { readFileSync, readdirSync, statSync } from "node:fs";
// ⚠ fileURLToPath, NEVER .pathname — this repo's path contains a SPACE.
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/** A scheduled sheet with one row, and a handle on the Owner column. */
function sheetWithRow(owner?: unknown) {
  const base = createScheduleSheet("Programme");
  const column = base.columns.find((c) => c.system === "owner")!;
  const row = createRow(owner === undefined ? {} : { [column.id]: owner });
  return { sheet: { ...base, rows: [row] }, column, rowId: String(row.id) };
}

test("Owner is a declared system column AND a created one", () => {
  // ⚠ Both halves, because either alone is the bug. A name in the list with no
  // column behind it is what the variance columns did; a column created only by
  // `createScheduleSheet` never reaches a file written last week.
  assert.ok((SCHEDULE_SYSTEM_COLUMNS as readonly string[]).includes("owner"));
  const column = createScheduleSheet("Programme").columns.find((c) => c.system === "owner");
  assert.ok(column, "a scheduled sheet has no Owner column");
  assert.equal(column.type, "contact");
});

test("⚠ Owner is VISIBLE — M3 flags this column being empty", () => {
  // The rule the other columns added since 2026-07-28 deliberately break. A
  // quality check that fails a programme over a column nobody can see is a trap,
  // and this is the assertion that stops someone tidying it into the hidden block.
  const column = createScheduleSheet("Programme").columns.find((c) => c.system === "owner")!;
  assert.notEqual(column.hidden, true);
});

test("⚠ Owner is NOT derived — the whole point is that a person types in it", () => {
  // `isDerivedColumn` is what the grid, the fill handle and the plotter all read
  // to decide whether a cell is writable. Owner being listed there would render
  // read-only and silently discard every edit — the disagreement its own comment
  // records between the grid and the fill handle over Total float.
  const column = createScheduleSheet("Programme").columns.find((c) => c.system === "owner")!;
  assert.equal(isDerivedColumn(column), false);
});

test("⚠⚠ a sheet saved before Owner existed gains it on OPEN", () => {
  // §2.3's repair, and the case §4.7's actuals failed: without this, no programme
  // written by a previous build can ever record an owner, and the only symptom is
  // a column quietly absent from the Views panel's list.
  const full = createScheduleSheet("Programme");
  const old = SheetSchema.parse({
    ...full,
    columns: full.columns.filter((c) => c.system !== "owner"),
  });
  assert.equal(hasOwnerColumn(old), false, "fixture still has the column, so this cannot fail");

  const repaired = reconcileSystemColumns(old);
  assert.equal(hasOwnerColumn(repaired), true);
});

test("⚠ repairing a PLAIN sheet does not give it an Owner column", () => {
  // §1.2 — schedule off means a plain table. A punch list is not a programme, and
  // repairing schedule columns onto one would turn every spreadsheet into one.
  const plain = SheetSchema.parse({
    id: newId("sheet"),
    name: "Punch list",
    columns: [createColumn("Item", "text")],
    rows: [],
    scheduleEnabled: false,
  });
  assert.equal(hasOwnerColumn(reconcileSystemColumns(plain)), false);
});

// ── the reader ───────────────────────────────────────────────────────────────

test("ownerOf reads the cell", () => {
  const { sheet, rowId } = sheetWithRow("ann@example.com");
  assert.equal(ownerOf(sheet, rowId), "ann@example.com");
});

test("⚠ blank and whitespace are null, not an empty recipient", () => {
  // An alert addressed to "" or " " matches nobody, so it is filed and never
  // read — which looks exactly like the feature working.
  for (const value of ["", "   ", "\t"]) {
    const { sheet, rowId } = sheetWithRow(value);
    assert.equal(ownerOf(sheet, rowId), null, `${JSON.stringify(value)} produced an owner`);
  }
  const { sheet, rowId } = sheetWithRow("  ann  ");
  assert.equal(ownerOf(sheet, rowId), "ann", "a padded name should trim, not vanish");
});

test("an unowned row, an unknown row and a non-string cell are all null", () => {
  const { sheet } = sheetWithRow();
  assert.equal(ownerOf(sheet, String(sheet.rows[0].id)), null);
  assert.equal(ownerOf(sheet, "row_nope"), null);
  const numeric = sheetWithRow(42);
  assert.equal(ownerOf(numeric.sheet, numeric.rowId), null);
});

test("⚠⚠ ownerReaderFor is undefined with no column — the signal M3 needs", () => {
  // A reader returning null for every row and no reader at all are OPPOSITE
  // findings: "nobody is accountable for anything" versus "this sheet was never
  // asked". Collapsing them makes M3 fail every row of a sheet that has no Owner
  // column, which is a confident wrong answer.
  const full = createScheduleSheet("Programme");
  const old = SheetSchema.parse({
    ...full,
    columns: full.columns.filter((c) => c.system !== "owner"),
  });
  assert.equal(ownerReaderFor(old), undefined);

  const { sheet, rowId } = sheetWithRow("bob");
  const read = ownerReaderFor(sheet);
  assert.ok(read, "a sheet WITH the column must produce a reader");
  assert.equal(read(rowId), "bob");
});

// ── §8.5's inputs, added 2026-08-12 ──────────────────────────────────────────

test("⚠⚠ §4.7's THREE progress columns are separate and all exist", () => {
  // §4.7 gives each its own consumer — Duration drives the forecast, Physical
  // drives §8.5's earned value, Units drives §8.4's cost actuals — and §0.1
  // names conflating them as the ambiguity removed from the established CPM schedulers. Computing
  // EV from the duration percentage, the one that already existed, would have
  // reintroduced exactly that.
  const sheet = createScheduleSheet("Programme");
  for (const system of [
    "percentCompleteDuration",
    "percentCompletePhysical",
    "percentCompleteUnits",
  ]) {
    const col = sheet.columns.find((c) => c.system === system);
    assert.ok(col, `no ${system} column`);
    assert.equal(col.type, "percent");
  }
  // ⚠ Three DISTINCT columns, not one aliased three ways.
  const ids = new Set(
    ["percentCompleteDuration", "percentCompletePhysical", "percentCompleteUnits"].map(
      (s) => sheet.columns.find((c) => c.system === s)!.id,
    ),
  );
  assert.equal(ids.size, 3);
});

test("⚠ §8.5's authored inputs are NOT derived — a person types them", () => {
  // §4.7 calls Physical "judgement, or a quantity-based rollup" and §8.4 calls
  // Actual "direct entry" until §9's timesheets exist. Listing them as derived
  // would render them read-only and silently discard every edit.
  const sheet = createScheduleSheet("Programme");
  for (const system of ["percentCompletePhysical", "percentCompleteUnits", "actualCost"]) {
    const col = sheet.columns.find((c) => c.system === system)!;
    assert.equal(isDerivedColumn(col), false, `${system} is read-only`);
  }
  // ⚠ The control: the baseline pair IS derived, so this is about which side of
  // the line each column sits on rather than the check being inert.
  for (const system of ["baselineCost", "costVariance"]) {
    assert.equal(isDerivedColumn(sheet.columns.find((c) => c.system === system)!), true);
  }
});

test("⚠⚠ exactly THREE pure modules take an injected `ownerOf`, and the comment names them", () => {
  /**
   * ⚠⚠ **The guard for a claim that was FALSE FOR ELEVEN DAYS.** `owner.ts` said
   * "BOTH consumers — §5.3's alerts and §5.4's M3". It was TRUE when written
   * (`99832a3`, 2026-08-11 21:40) and went false fourteen hours later when
   * §5.5's look-ahead took the same reader (`829bf42`, 11:56 the next morning).
   *
   * ⚠⚠ **Fourth exclusivity claim found false, and the fourth that was accurate
   * when written.** The class is not carelessness — it is a true statement that
   * nothing re-reads while the code moves. A COUNT in prose is the most
   * perishable kind, and the cost is a reader who goes looking for two call
   * sites and stops after finding them.
   *
   * ⚠ A SOURCE assertion: the claim is about which modules DECLARE the reader,
   * which no behavioural test can see. Files, not line numbers — a pinned line
   * breaks on any edit above it.
   */
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const files: string[] = [];
  const walk = (d: string) =>
    readdirSync(d).forEach((f) => {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f) && !f.includes(".test.")) files.push(p);
    });
  walk(root);

  const declarers = files.filter((f) =>
    readFileSync(f, "utf8")
      .split("\n")
      // ⚠ Comments excluded FIRST — the `necking` trap: without this the guard
      // matches the very comment in `owner.ts` explaining the shape.
      .some((l) => !/^\s*(\*|\/\/)/.test(l) && /^\s*ownerOf\?:\s*\(/.test(l)),
  ).map((f) => f.slice(root.length + 1));

  // ⚠ Instrument first: a regex matching nothing would pass for ever.
  assert.ok(declarers.length > 0, "found no declarers — the scan is broken");
  assert.deepEqual(declarers.sort(), [
    "engine/lookahead.ts",      // §5.5's look-ahead
    "engine/schedule/quality.ts", // §5.4's M3
    "model/alert.ts",           // §5.3's alerts
  ]);
});
