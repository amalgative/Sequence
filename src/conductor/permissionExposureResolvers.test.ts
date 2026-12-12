/**
 * §14.2/§14.4's exposure row resolver, at the THREE sites
 * `shareViewAction.test.ts` does not reach.
 *
 * ```ts
 * viewExposure(sheet, v, (rowId) => {
 *   const r = sheet.rows.find((x) => x.id === rowId);
 *   return r ? matchesFilter(sheet, r, { filter: v.rows }) : false;
 * })
 * ```
 *
 * ⛔⛔ **THIS EXACT LINE APPEARS FOUR TIMES IN `actions.ts`, ONCE PER
 * `permission.*` ACTION, AND THE RECORD HAS NOW COLLAPSED THEM TWICE.** First
 * `--verify`'s write-back keyed rows on `rel|from|to` and stamped all four with
 * one line number; then, hours after that was fixed, the script writing the
 * `shareView` kill keyed on `to` alone and marked all four closed — **three of
 * them by a test that never dispatches those actions.** ✅ Caught because 12 rows
 * moved where 9 were expected, and restored from git.
 *
 * ▶▶ **SO THESE THREE ARE DELIBERATELY TESTED THROUGH THEIR OWN ACTIONS**, by
 * dispatch, one test each — `permission.list`, `permission.listViews`,
 * `permission.updateView`. A shared fixture is fine; **a shared assertion is
 * not**, because that is indistinguishable from the collapse it exists to undo.
 * ⚠ `control.mjs` prints `[⚠ N copies of this text]` when its anchor is not
 * unique. It fires on all four of these. **Aim each control by LINE.**
 *
 * ⚠⚠ **INVERTED, THE RESOLVER COUNTS THE OPPOSITE SET.** For each `rowId` the
 * callback is asked about, `find(x => x.id !== rowId)` returns the first row that
 * is NOT that one — so on a filter matching only row 0, `rows` flips from **1** to
 * **7** on an 8-row sheet. Every one of these three reports that number to an
 * author deciding what a recipient may see.
 *
 * ⚠ The filter must match a PROPER SUBSET. Matching every row or none would let
 * the inverted resolver land on rows that answer the same way, and the count would
 * not move — `Bravo` below is the unfiltered counter-example and is asserted to be
 * insensitive on purpose.
 *
 * ⚠ The three answers are shaped differently and each is read where it actually
 * lives: `permission.list` SPREADS the exposure into each view entry,
 * `permission.listViews` nests it under `exposure`, and `permission.updateView`
 * returns one view's exposure after a change.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { usePermissionsStore } from "../state/permissionsStore";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

type Exposure = { rows: number; totalRows: number; columns: number };

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};

/**
 * Two shareable views: **Alpha** filtered to the FIRST row only — the proper
 * subset — and **Bravo** unfiltered. Identical to `shareViewAction.test.ts`'s
 * fixture on purpose; it is the ASSERTIONS that must not be shared.
 */
function reset() {
  useSheetStore.getState().setSheet(demoSheet());
  const sheet = useSheetStore.getState().sheet;
  const nameCol = String(sheet.columns[0].id);
  const firstRowName = String(sheet.rows[0].cells[sheet.columns[0].id] ?? "");
  usePermissionsStore.setState({
    assignments: [],
    dynamicViews: [
      {
        id: "dynamicView_alpha",
        name: "Alpha",
        rows: { combinator: "and", conditions: [{ columnId: nameCol, op: "equals", value: firstRowName }] },
        columnIds: [nameCol],
        editableColumnIds: [],
        principals: [],
      },
      {
        id: "dynamicView_bravo",
        name: "Bravo",
        rows: { combinator: "and", conditions: [] },
        columnIds: [nameCol],
        editableColumnIds: [],
        principals: [],
      },
    ] as never,
  });
  return { nameCol, rowCount: sheet.rows.length };
}

/** ⚠ The two readings, named once so every assertion below says which it means. */
const RIGHT = 1;
const inverted = (rowCount: number) => rowCount - 1;

test("⚠ the fixture: Alpha matches a PROPER SUBSET, so the two readings differ", () => {
  const { rowCount } = reset();
  assert.ok(rowCount > 2, "the subset must be proper at both ends");
  assert.notEqual(RIGHT, inverted(rowCount), "the readings coincide and nothing below discriminates");
});

// ── permission.list — the exposure is SPREAD into each view entry ────────────

test("⚠⚠ permission.list reports the rows the filter matches", async () => {
  const { rowCount } = reset();
  const r = ok<{ dynamicViews: ({ name: string } & Exposure)[] }>(
    await conductor.dispatch("permission.list", {}),
  );
  const alpha = r.dynamicViews.find((v) => v.name === "Alpha")!;
  assert.equal(alpha.totalRows, rowCount, "the exposure is not measured against this sheet");
  assert.notEqual(alpha.rows, inverted(rowCount), "it counted every row BUT the matching one");
  assert.equal(alpha.rows, RIGHT, "permission.list is reporting the wrong exposure");
});

test("⚠ and permission.list is insensitive for an UNFILTERED view — the counter-example", async () => {
  const { rowCount } = reset();
  const r = ok<{ dynamicViews: ({ name: string } & Exposure)[] }>(
    await conductor.dispatch("permission.list", {}),
  );
  assert.equal(r.dynamicViews.find((v) => v.name === "Bravo")!.rows, rowCount);
});

// ── permission.listViews — the exposure is NESTED under `exposure` ───────────

test("⚠⚠ permission.listViews reports the rows the filter matches", async () => {
  const { rowCount } = reset();
  const r = ok<{ views: { name: string; exposure: Exposure }[] }>(
    await conductor.dispatch("permission.listViews", {}),
  );
  const alpha = r.views.find((v) => v.name === "Alpha")!;
  assert.equal(alpha.exposure.totalRows, rowCount);
  assert.notEqual(alpha.exposure.rows, inverted(rowCount), "it counted every row BUT the matching one");
  assert.equal(alpha.exposure.rows, RIGHT, "permission.listViews is reporting the wrong exposure");
});

test("⚠ and listViews agrees with list on the same view — two readers, one answer", async () => {
  reset();
  const a = ok<{ dynamicViews: ({ name: string } & Exposure)[] }>(
    await conductor.dispatch("permission.list", {}),
  );
  const b = ok<{ views: { name: string; exposure: Exposure }[] }>(
    await conductor.dispatch("permission.listViews", {}),
  );
  assert.equal(
    a.dynamicViews.find((v) => v.name === "Alpha")!.rows,
    b.views.find((v) => v.name === "Alpha")!.exposure.rows,
    "the two surfaces disagree about what the same view exposes",
  );
});

// ── permission.updateView — the exposure AFTER a change ─────────────────────

test("⚠⚠ permission.updateView reports the rows the filter matches, after the change", async () => {
  const { nameCol, rowCount } = reset();
  const r = ok<{ view: string; exposure: Exposure }>(
    await conductor.dispatch("permission.updateView", { view: "Alpha", columns: [nameCol] }),
  );
  assert.equal(r.view, "Alpha", "the update landed on the wrong view");
  assert.equal(r.exposure.totalRows, rowCount);
  assert.notEqual(r.exposure.rows, inverted(rowCount), "it counted every row BUT the matching one");
  assert.equal(r.exposure.rows, RIGHT, "permission.updateView is reporting the wrong exposure");
});

test("⚠ a rename does not move the exposure — the filter is what decides it", async () => {
  const { rowCount } = reset();
  const r = ok<{ view: string; exposure: Exposure }>(
    await conductor.dispatch("permission.updateView", { view: "Alpha", name: "Alpha renamed" }),
  );
  assert.equal(r.view, "Alpha renamed");
  assert.equal(r.exposure.rows, RIGHT);
  assert.notEqual(r.exposure.rows, inverted(rowCount));
});
