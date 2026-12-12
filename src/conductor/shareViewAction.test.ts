/**
 * §14.4's `permission.shareView` — the view lookup and the row resolver inside
 * the exposure count. Sweep twenty-three left both alive.
 *
 * ⚠⚠ **THE LOOKUP IS THE id-or-name TWIN AGAIN, AND ITS HALVES ARE NOT
 * SYMMETRIC.** `find(v => v.id === view) ?? find(v => v.name === view)`
 * short-circuits: a lookup BY ID never reaches the name half and can never see it
 * inverted. **Only a lookup BY NAME exercises both.** Both are dispatched below
 * anyway — by-id is the only thing pinning the id half to the id.
 * ⚠ And the fixture needs TWO views: with one, `find(v => v.name !== wanted)`
 * returns undefined, falls through to nothing, and the action refuses — which
 * looks like a bug rather than the wrong view, but with two views it silently
 * shares **the other one**. That is the answer worth pinning.
 *
 * ⛔⛔ **THE ROW RESOLVER IS THE SAME SHAPE THAT WAS MIS-FILED FOR A DAY.**
 * `sheet.rows.find((x) => x.id === rowId)` appears at FOUR sites in `actions.ts`,
 * one per `permission.*` action, and the record collapsed all four onto this one
 * before the merge was fixed. This file tests the `shareView` copy; the other
 * three are separate rows and need their own.
 *
 * ▶▶ **INVERTED, IT DOES NOT MERELY MISCOUNT — IT COUNTS THE OPPOSITE SET.** For
 * each `rowId` the callback is asked about, `find(x => x.id !== rowId)` returns
 * the first row that is NOT that one — so on a filter matching only row 0 the
 * answer flips from "1 row exposed" to "7 rows exposed". **The recipient is
 * reported as seeing almost the whole sheet, or almost none of it, and §14.4's
 * promise is precisely that this number is right at the moment it matters.**
 *
 * ⚠ The filter must match a PROPER SUBSET. If it matched every row or no row, the
 * inverted resolver would land on rows that answer the same way and the count
 * would not move.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { usePermissionsStore } from "../state/permissionsStore";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

type Shared = { view: string; sharedWith: string[]; exposure: { rows: number; columns: number }; error?: string };

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

const views = () => usePermissionsStore.getState().dynamicViews;
const byName = (n: string) => views().find((v) => v.name === n)!;

/**
 * Two shareable views with distinct names.
 *
 * - **Alpha** filters to the FIRST row only — a proper subset, which is what makes
 *   the inverted row resolver visible.
 * - **Bravo** has no conditions, so it exposes every row.
 *
 * ⚠ `text` is one of `SHAREABLE_FILTER_COLUMN_TYPES` and `equals` one of
 * `SHAREABLE_FILTER_OPS`, so both views pass the shareability gate — otherwise
 * every dispatch below would be refused for a reason that has nothing to do with
 * the rows being measured.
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
  return { nameCol, firstRowName, rowCount: sheet.rows.length };
}

test("⚠ the fixture: two views, and Alpha matches a PROPER SUBSET of the rows", async () => {
  const { rowCount } = reset();
  assert.equal(views().length, 2, "one view cannot show a lookup landing on the wrong one");
  assert.ok(rowCount > 2, "the subset must be proper at both ends");
  const r = ok<Shared>(await conductor.dispatch("permission.shareView", { view: "Alpha", with: ["a@b.c"] }));
  assert.equal(r.exposure.rows, 1, "Alpha must match exactly one row");
  assert.notEqual(r.exposure.rows, rowCount, "a filter matching everything cannot see the resolver inverted");
});

// ── the lookup twin ──────────────────────────────────────────────────────────

test("⚠⚠ a view resolves BY NAME to THAT view — the half that reaches both `find`s", async () => {
  reset();
  const r = ok<Shared>(await conductor.dispatch("permission.shareView", { view: "Bravo", with: ["u1"] }));
  assert.equal(r.view, "Bravo", "sharing by name landed on the wrong view");
  assert.deepEqual(byName("Bravo").principals.map((p) => p.id), ["u1"]);
  assert.deepEqual(byName("Alpha").principals, [], "the OTHER view was shared instead");
});

test("⚠ and BY ID to the same view — the half that pins the id lookup to the id", async () => {
  reset();
  const r = ok<Shared>(
    await conductor.dispatch("permission.shareView", { view: "dynamicView_bravo", with: ["u2"] }),
  );
  assert.equal(r.view, "Bravo");
  assert.deepEqual(byName("Bravo").principals.map((p) => p.id), ["u2"]);
  assert.deepEqual(byName("Alpha").principals, []);
});

test("⛔ KNOWN NEGATIVE: a name that matches nothing is refused, not resolved to a neighbour", async () => {
  reset();
  const r = await conductor.dispatch("permission.shareView", { view: "Charlie", with: ["u3"] });
  assert.match(errOf(r), /No dynamic view: Charlie/);
  assert.deepEqual(byName("Alpha").principals, []);
  assert.deepEqual(byName("Bravo").principals, []);
});

// ── the exposure row resolver ────────────────────────────────────────────────

test("⚠⚠ the exposure counts the rows the FILTER matches — inverted it counts the rest", async () => {
  const { rowCount } = reset();
  const r = ok<Shared>(await conductor.dispatch("permission.shareView", { view: "Alpha", with: ["u4"] }));
  assert.equal(r.exposure.rows, 1, "the exposure is not the number of rows the filter matches");
  assert.notEqual(
    r.exposure.rows,
    rowCount - 1,
    "the exposure counted every row BUT the matching one — the row resolver is inverted",
  );
});

test("⚠ an unfiltered view exposes every row, which the resolver cannot get wrong", async () => {
  const { rowCount } = reset();
  const r = ok<Shared>(await conductor.dispatch("permission.shareView", { view: "Bravo", with: ["u5"] }));
  assert.equal(r.exposure.rows, rowCount, "a view with no conditions must expose every row");
});

test("⚠ sharing is additive and de-duplicated on (kind, id)", async () => {
  reset();
  await conductor.dispatch("permission.shareView", { view: "Alpha", with: ["u6"] });
  const r = ok<Shared>(await conductor.dispatch("permission.shareView", { view: "Alpha", with: ["u6", "u7"] }));
  assert.deepEqual(r.sharedWith.sort(), ["user:u6", "user:u7"], "sharing twice grew the roster");
});
