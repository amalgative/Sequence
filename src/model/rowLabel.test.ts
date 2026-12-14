/**
 * What to call a row in a sentence — §5.3.
 *
 * ⚠⚠ **The rule had FOUR copies and one test.** `state/notificationsStore.ts`'s
 * `nameOf` was guarded by sweep fourteen — *after* the defect had already shipped —
 * while `conductor/actions.ts` carried it twice and `ui/panels/RecoveryPanel.tsx`
 * once, all unguarded. The 2026-09-02 sweep of `conductor/actions.ts` found every
 * mutant in both of its copies surviving, which is what sent somebody looking for
 * the others.
 *
 * ⛔ **The `isMilestone` treatment**: one function, every caller wired to it, and a
 * SOURCE GUARD below that fails when a fifth copy appears. That guard found two extra
 * sites on its first run last time, so it is not theatre.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { rowLabel } from "./rowLabel";
import type { Column } from "./column";
import type { Row } from "./row";

const columns = (id = "col_name") => [{ id, name: "Task name" } as unknown as Column];
const rows = (cells: Record<string, unknown>, id = "row_1") =>
  [{ id, cells } as unknown as Row];

test("⚠ a named row is called by its name", () => {
  assert.equal(rowLabel(rows({ col_name: "Excavate" }), columns(), "row_1"), "Excavate");
});

test("⚠⚠ EVERY empty form falls back to the id — null, undefined and the empty string", () => {
  /**
   * ⚠⚠ **All three, separately.** The shipped defect was the whole condition
   * inverted, which makes it ALWAYS TRUE — no value is at once not-null,
   * not-undefined and not-`""` — so every sentence named the row by its id:
   * *"row_5045801a90a5425e943866 is 11 days past its finish"*. Asserting one empty
   * form would leave two of the three comparisons unexercised, and this record's
   * repeated lesson is that a rule appearing three times must be asserted three
   * times.
   */
  assert.equal(rowLabel(rows({ col_name: null }), columns(), "row_1"), "row_1", "a null name did not fall back");
  assert.equal(rowLabel(rows({}), columns(), "row_1"), "row_1", "an absent name did not fall back");
  assert.equal(rowLabel(rows({ col_name: "" }), columns(), "row_1"), "row_1", "an empty name did not fall back");
});

test("⚠⚠ a NON-empty name never falls back — the control the inversion breaks", () => {
  // The other half. With the condition inverted this fails, because the fallback
  // fires for everything; with the fallback removed the test above fails. Both
  // directions are needed to pin the rule.
  for (const name of ["Excavate", "0", "false", " "]) {
    assert.equal(rowLabel(rows({ col_name: name }), columns(), "row_1"), name, `"${name}" was treated as empty`);
  }
});

test("⚠ a non-string name is rendered, not dropped", () => {
  // Cells hold numbers and booleans too, and a sentence still has to say something.
  assert.equal(rowLabel(rows({ col_name: 42 }), columns(), "row_1"), "42");
  assert.equal(rowLabel(rows({ col_name: false }), columns(), "row_1"), "false");
});

test("⚠⚠ an unknown row id returns THAT id, not another row's name", () => {
  // The sibling mutant `find(r => String(r.id) !== rowId)` names a DIFFERENT row —
  // an alert about the wrong task, which reads as authoritative and is worse than no
  // alert at all. Two rows, so the wrong one is distinguishable.
  const two = [
    { id: "row_1", cells: { col_name: "First" } },
    { id: "row_2", cells: { col_name: "Second" } },
  ] as unknown as Row[];
  assert.equal(rowLabel(two, columns(), "row_2"), "Second");
  assert.equal(rowLabel(two, columns(), "row_missing"), "row_missing", "an unknown id borrowed another row's name");
});

test("⚠ a sheet with no columns falls back rather than throwing", () => {
  // `columns[0]` is undefined on a sheet that has none. A throw here would take down
  // whatever sentence was being built.
  assert.equal(rowLabel(rows({ col_name: "Excavate" }), [], "row_1"), "row_1");
});

test("⚠ the NAME column is columns[0] by position — a later column is not the name", () => {
  // Stated once here rather than assumed in four places. If the product ever marks
  // the name column explicitly, this is the test that has to change.
  const cols = [
    { id: "col_name", name: "Task name" },
    { id: "col_dur", name: "Duration" },
  ] as unknown as Column[];
  assert.equal(rowLabel(rows({ col_name: "Excavate", col_dur: "5d" }), cols, "row_1"), "Excavate");
});

test("⛔⛔ NOBODY writes this rule out again — the source guard", () => {
  /**
   * ⚠⚠ **The `model/duration.isMilestone` treatment.** That rule had SIX copies
   * while the function named after it was called by none, and the guard added with it
   * found two further sites on its first run. This one is the same shape: four
   * copies, one of them tested, and the defect already shipped once.
   *
   * ⚠ Matches the FALLBACK EXPRESSION rather than the whole helper, because the four
   * copies differed in wrapper, parameter name and comments while the expression
   * itself was byte-identical. ⚠ Files that legitimately test three-way emptiness on
   * something that is NOT a row name are listed by path, with the reason.
   */
  const ALLOWED = new Set([
    "src/model/rowLabel.ts", // the one true copy
    "src/model/rowLabel.test.ts", // this file quotes it
    "src/model/coerce.ts", // cell coercion — emptiness of a VALUE, not a row's name
    "src/model/barScale.ts", // a numeric cell being blank, not a label
    "src/conductor/findReplace.ts", // find and replace skipping an EMPTY CELL VALUE, not a row's label
    "src/ui/ConflictBanner.tsx", // renders "(empty)", a different fallback entirely
    "src/state/alertRecorder.test.ts", // quotes the rule in a docblock
  ]);
  const hits = execSync(
    `grep -rl 'value === null || value === undefined || value === ""' --include=*.ts --include=*.tsx src/ || true`,
    { encoding: "utf8" },
  ).trim().split("\n").filter(Boolean);

  assert.ok(hits.length > 0, "the grep found nothing at all — this guard has stopped looking");
  assert.ok(hits.includes("src/model/rowLabel.ts"), "the canonical copy was not found — the guard is not reading the tree");

  const strays = hits.filter((f) => !ALLOWED.has(f));
  assert.deepEqual(
    strays,
    [],
    `the row-label rule has been written out again in: ${strays.join(", ")}. ` +
      "Call `rowLabel(rows, columns, rowId)` instead — this rule shipped a defect once already, " +
      "and the copy that caught it was the only one of four with a test.",
  );

  // ⚠ And every caller reaches the shared function rather than merely importing it.
  for (const caller of [
    "src/conductor/actions/editScheduleActions.ts",
    "src/conductor/actions/viewFormatActions.ts",
    "src/conductor/actions/mapReportPackActions.ts",
    "src/state/notificationsStore.ts",
    "src/ui/panels/RecoveryPanel.tsx",
  ]) {
    assert.match(readFileSync(caller, "utf8"), /rowLabel\(/, `${caller} imports rowLabel but never calls it`);
  }
});
