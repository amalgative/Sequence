/**
 * `demoSheet` is a SHARED FIXTURE, and these pin the properties other things
 * rely on it having.
 *
 * ⚠ **A fixture that cannot exercise a feature does not fail — it produces a
 * confident, wrong diagnosis.** Every numeric column this sheet had was derived
 * and constant (total float 0 on every row because the programme is critical
 * throughout, % Complete 0 because nothing is progressed, §5.2's variances
 * blank because there is no baseline). §12.7's bar-height scaling offers
 * exactly `number | currency | percent`, so every option it listed was flat,
 * the preview was correctly identical with the binding on and off, and that
 * null result was read as a broken feature — twice, in both directions.
 *
 * The Budget column exists to stop that recurring. These tests exist to stop
 * the Budget column being quietly flattened by someone tidying the fixture.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRow, createScheduleSheet, demoSheet } from "./factory";
import { isDerived, findSystemColumn, SCHEDULE_SYSTEM_COLUMNS } from "./column";
import { scheduleSheet } from "../engine/bridge";
import type { Sheet } from "./index";

/** The types §12.7's height-from-column picker offers — `OutputSettings.tsx`. */
const NUMERIC = new Set(["number", "currency", "percent"]);

test("⚠ demoSheet has an AUTHORED numeric column — the thing it lacked", () => {
  const sheet = demoSheet();
  const authoredNumeric = sheet.columns.filter((c) => NUMERIC.has(c.type) && !isDerived(c.type));
  assert.ok(
    authoredNumeric.length > 0,
    "no authored numeric column: §12.7's scaling cannot be demonstrated on this fixture",
  );
});

test("⚠ and its values VARY — a constant column is as useless as none", () => {
  // The documented rule is "all values equal → fixed height". A Budget column
  // where every row held 5000 would satisfy the test above and still make the
  // feature impossible to see, which is the exact failure being guarded.
  const sheet = demoSheet();
  const budget = sheet.columns.find((c) => c.name === "Budget");
  assert.ok(budget, "the Budget column is gone");
  const values = sheet.rows.map((r) => r.cells[budget.id]).filter((v) => v !== undefined);
  assert.ok(values.length >= 4, "too few rows carry a budget to plot a spread");
  assert.ok(new Set(values).size > 1, "every budget is the same — nothing to scale");
});

test("⚠ the summary and the milestone are BLANK, not zero", () => {
  // Two different conditions: §3.5 offers `isEmpty` and `equals 0` separately,
  // and a fixture that cannot tell them apart cannot test either. A parent with
  // its own cost also double-counts the moment §4.8's rollup sums its children.
  const sheet = demoSheet();
  const budget = sheet.columns.find((c) => c.name === "Budget")!;
  const nameCol = sheet.columns[0].id;
  const cellOf = (name: string) =>
    sheet.rows.find((r) => r.cells[nameCol] === name)?.cells[budget.id];

  assert.equal(cellOf("Substructure"), undefined, "the summary must not carry its own cost");
  assert.equal(cellOf("Substructure complete"), undefined, "a milestone has nothing to spend");
  assert.equal(cellOf("Excavate"), 12_000, "and a real task does");
});

test("the demo still schedules — the column did not disturb the worked example", () => {
  // The fixture's original job. Adding a column to a sheet whose rows are
  // linked by id should be inert, and this says so rather than assuming it.
  const sheet = demoSheet();
  assert.equal(sheet.rows.length, 8);
  assert.equal(sheet.scheduleEnabled, true);
  const predecessors = sheet.columns.find((c) => c.system === "predecessors")!.id;
  const linked = sheet.rows.filter((r) => Array.isArray(r.cells[predecessors]));
  assert.equal(linked.length, 6, "six FS links, unchanged");
});

/**
 * ⚠⚠ **Every declared system column must have a column behind it — the general
 * guard, added 2026-08-14 after `deadline` was half-added for two months.**
 *
 * `varianceColumns.test.ts` already asserts this and says it exists "so the next
 * one cannot be half-added the same way" — but it is scoped to the four BASELINE
 * columns, so the next one was half-added exactly that way. §4.5's `deadline`
 * was not even in `SCHEDULE_SYSTEM_COLUMNS`, while `schedule.ts` honoured
 * `TaskInput.deadline`, `deadlineMissed` was produced and `App.tsx` drew the
 * badge. **A guard that names the general rule and checks four cases is worth
 * less than it reads.**
 *
 * ⚠ This is the same defect `factory.ts` records for §4.7's three actuals
 * (2026-07-28) and `varianceColumns.test.ts` for §5.2's four — the THIRD
 * occurrence, which is what makes a general check worth the exceptions below.
 */
test("⚠⚠ every declared system column is created, or is listed here with its reason", () => {
  /**
   * The three names that are deliberately declared without a column. Each is a
   * REAL gap rather than a tidy exception, and writing them down is the point:
   * a silent gap is what this test exists to stop.
   */
  const KNOWN_UNBUILT: Record<string, string> = {
    // ⚠⚠ `calendar` WAS HERE FROM 2026-08-24 UNTIL 2026-09-10, and the "other
    // direction" assertion below is what took it off: the column now exists, so
    // listing it as unbuilt fails. ⚠ Its stated reason — "a sheet cannot hold a
    // calendar DEFINITION yet, and `Schedule ▸ Calendars…` is greyed for the same
    // reason" — was STALE when it was acted on: `schedule.setCalendar` and
    // `CalendarDialog` both ship and that menu item is live. What was really
    // missing was a sheet holding MORE THAN ONE calendar, so a row could name a
    // different one. **An exception's reason rots faster than the exception.**
    // Declared and read by nothing at all. Successors are derivable from
    // `predecessors`; no engine input or output uses this name.
    successors: "a name with nothing behind it — derivable from predecessors",
  };

  const sheet = createScheduleSheet("Programme");
  const made = new Set(sheet.columns.map((c) => c.system).filter(Boolean) as string[]);

  const missing = (SCHEDULE_SYSTEM_COLUMNS as readonly string[]).filter(
    (c) => !made.has(c) && !(c in KNOWN_UNBUILT),
  );
  assert.deepEqual(
    missing,
    [],
    `declared in SCHEDULE_SYSTEM_COLUMNS with no column created: ${missing.join(", ")}. ` +
      "Either create it in SCHEDULE_COLUMNS or add it to KNOWN_UNBUILT with the reason.",
  );

  // ⚠ And the other direction, so an exception cannot outlive its reason: a name
  // listed as unbuilt that HAS gained a column must be taken off the list.
  const stale = Object.keys(KNOWN_UNBUILT).filter((c) => made.has(c));
  assert.deepEqual(stale, [], `listed as unbuilt but now created: ${stale.join(", ")}`);
});

/**
 * §4.5's deadline, end to end through a SHEET — the journey that was impossible
 * until 2026-08-14. The engine's own behaviour is covered by
 * `schedule.test.ts`; what this pins is that a sheet can now express one at all.
 */
test("⚠ a deadline typed into a sheet reaches the engine and flags", () => {
  const base = createScheduleSheet("Programme");
  const dur = findSystemColumn(base.columns, "duration")!;
  const dl = findSystemColumn(base.columns, "deadline");
  assert.ok(dl, "a scheduled sheet has no deadline column");
  assert.equal(dl!.hidden, true, "it should ship hidden, like the constraint block beside it");

  const row = createRow({ [base.columns[0].id]: "Fit out", [dur.id]: "10d", [dl!.id]: "2026-01-09" });
  const sheet: Sheet = { ...base, rows: [row] };

  const result = scheduleSheet(sheet)!;
  const task = result.tasks.get(row.id)!;
  assert.ok(task.explanation.deadlineMissed, "the deadline never reached the engine");
  assert.equal(task.explanation.deadlineMissed!.deadline, "2026-01-09");
  assert.ok(task.explanation.deadlineMissed!.byDays > 0);

  // ⚠ §4.5's whole point: it flags and does NOT move the date. Without this the
  // column could be quietly wired to a constraint and still look like it worked.
  const noDeadline = scheduleSheet({ ...base, rows: [createRow({ [base.columns[0].id]: "Fit out", [dur.id]: "10d" })] })!;
  assert.equal(task.finish, [...noDeadline.tasks.values()][0].finish, "the deadline moved the finish");
});
