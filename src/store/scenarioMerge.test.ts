/**
 * §4.10's row-by-row merge, at the STORE — which scenario, and how many rows.
 *
 * ⚠⚠ **`mergeScenario` had no test of any kind.** `model/scenario.ts`'s merge
 * arithmetic is covered; the store's two-line preamble in front of it — *which*
 * scenario the id names, and whether an empty acceptance is a merge at all — was
 * asserted nowhere, and both lines survived a mutation sweep.
 *
 * ⚠⚠ **`find((s2) => s2.id === scenarioId)` inverted is INVISIBLE ON THE HAPPY
 * PATH, and it is invisible in two different ways depending on the fixture**, so
 * there are two fixtures:
 *   - with **two** scenarios on the sheet, `!==` returns the OTHER one, and the
 *     merge lands a plan nobody accepted. Every assertion passes if it only
 *     checks that *something* merged — so the assertion is on the VALUE that
 *     came across, which differs per scenario.
 *   - with **one**, `!==` returns `undefined`, and a perfectly valid merge is
 *     silently refused. The first fixture cannot see that, because two scenarios
 *     always give the mutant something to return.
 *
 * ⚠ The empty-acceptance guard is likewise two-sided. `model/scenario.ts` already
 * returns `live` for an empty set, so nothing is *merged* either way — but the
 * store spreads that result into a NEW sheet object, and `commit` compares by
 * identity, so without the guard an accepted-nothing lands an undo entry for a
 * decision the person did not make. **The observable is the undo stack, not the
 * rows.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createScheduleSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import type { ColumnId, RowId, Sheet } from "../model";

const R1 = "row_aaaaaaaaaaaaaaaaaaaaa1" as RowId;
const R2 = "row_aaaaaaaaaaaaaaaaaaaaa2" as RowId;
const ALPHA = "scn_aaaaaaaaaaaaaaaaaaaaa1";
const BETA = "scn_bbbbbbbbbbbbbbbbbbbbb1";

/**
 * A live sheet of two rows, plus scenarios that rename the FIRST row
 * differently. ⚠ The names differ per scenario deliberately: a fixture whose
 * scenarios agree cannot tell "the right one merged" from "the other one did".
 */
function seeded(names: string[]): { nameCol: ColumnId; base: Sheet } {
  const base = createScheduleSheet("Programme");
  const nameCol = base.columns[0].id;
  const rows = [
    { id: R1, parentId: null, order: "n", cells: { [nameCol]: "Excavate" } },
    { id: R2, parentId: null, order: "t", cells: { [nameCol]: "Pour" } },
  ];
  const live = { ...base, rows };
  const forkNamed = (id: string, name: string, renameTo: string) =>
    forkScenario(
      { ...live, rows: rows.map((r) => (r.id === R1 ? { ...r, cells: { [nameCol]: renameTo } } : r)) },
      { id, name, createdAt: "2026-01-01" },
    );
  const scenarios = names.map((n) =>
    n === "alpha" ? forkNamed(ALPHA, "Alpha", "Excavate — ALPHA") : forkNamed(BETA, "Beta", "Excavate — BETA"),
  );
  useSheetStore.getState().setSheet({ ...live, scenarios });
  return { nameCol, base };
}

const nameOfR1 = (nameCol: ColumnId) =>
  useSheetStore.getState().sheet.rows.find((r) => r.id === R1)!.cells[nameCol];

test("⚠⚠ the merge takes the scenario NAMED, not merely a scenario", () => {
  const { nameCol } = seeded(["alpha", "beta"]);
  assert.equal(useSheetStore.getState().sheet.scenarios.length, 2, "the fixture holds one scenario — the mutant would have nothing to confuse it with");

  useSheetStore.getState().mergeScenario(BETA, [R1]);

  assert.equal(nameOfR1(nameCol), "Excavate — BETA", "a scenario nobody accepted was merged");
  assert.equal(
    useSheetStore.getState().sheet.rows.find((r) => r.id === R2)!.cells[nameCol],
    "Pour",
    "a row that was not accepted came across as well",
  );
});

test("⚠⚠ with only ONE scenario on the sheet, a valid merge is still performed", () => {
  /**
   * ⚠ The other half of the same guard. With two scenarios the inverted `find`
   * returns the wrong one; with one it returns nothing at all and the merge is
   * refused — a failure the fixture above cannot produce.
   */
  const { nameCol } = seeded(["alpha"]);
  assert.equal(useSheetStore.getState().sheet.scenarios.length, 1);

  useSheetStore.getState().mergeScenario(ALPHA, [R1]);

  assert.equal(nameOfR1(nameCol), "Excavate — ALPHA", "the only scenario on the sheet was not found");
});

test("⚠ the scenario is KEPT after a merge — §4.10 re-diffs it as the live sheet moves", () => {
  const { nameCol } = seeded(["alpha"]);
  useSheetStore.getState().mergeScenario(ALPHA, [R1]);
  assert.equal(nameOfR1(nameCol), "Excavate — ALPHA");
  assert.equal(useSheetStore.getState().sheet.scenarios.length, 1, "the scenario was consumed by the merge");
});

test("⚠⚠ accepting NO rows is not a merge — and lands no undo entry", () => {
  const { nameCol } = seeded(["alpha"]);
  const before = useSheetStore.getState().past.length;
  const sheetBefore = useSheetStore.getState().sheet;

  useSheetStore.getState().mergeScenario(ALPHA, []);

  assert.equal(useSheetStore.getState().past.length, before, "accepting nothing put a step on the undo stack");
  assert.equal(useSheetStore.getState().sheet, sheetBefore, "accepting nothing replaced the sheet");
  assert.equal(nameOfR1(nameCol), "Excavate", "accepting nothing merged something");
});

test("⚠ the control — accepting a row DOES land exactly one undo entry", () => {
  const { nameCol } = seeded(["alpha"]);
  const before = useSheetStore.getState().past.length;
  useSheetStore.getState().mergeScenario(ALPHA, [R1]);
  assert.equal(useSheetStore.getState().past.length, before + 1, "a real merge is one undoable step");
  useSheetStore.getState().undo();
  assert.equal(nameOfR1(nameCol), "Excavate", "one undo did not put the merge back");
});

test("⚠ an unknown scenario id is refused rather than merged into", () => {
  const { nameCol } = seeded(["alpha"]);
  useSheetStore.getState().mergeScenario(BETA, [R1]);
  assert.equal(nameOfR1(nameCol), "Excavate", "an id naming no scenario merged something");
});
