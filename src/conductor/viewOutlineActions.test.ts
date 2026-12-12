/**
 * §3.4's `view.groupBy` and §6.8's `view.collapseToLevel` — the column lookup
 * twin, and the outline level that means "expand".
 *
 * ⚠⚠ **`find(c => c.id === wanted) ?? find(c => c.name === needle)` AGAIN.** This
 * is the same id-or-name twin as the rule and rule-set lookups, in a third place,
 * and slice 2 of the `conductor/actions.ts` sweep left BOTH halves alive.
 * ⚠ The halves are NOT symmetric, and that decides what has to be dispatched:
 * looking up by ID short-circuits on the first `find`, so **it can never reach
 * the name lookup and can never see that half inverted.** Only a lookup BY NAME
 * exercises both. Both are dispatched below regardless — by-id is the only thing
 * that pins the id half to the id.
 *
 * ⚠ `demoSheet()` makes a wrong lookup LOUD: an inverted `find` lands on column 0,
 * `Task name`, which is `text` and **not groupable at all** — so the action does
 * not merely group by the wrong column, it refuses.
 *
 * ⛔⛔ **AND LEVEL 0 IS A BOUNDARY WITH ONE INPUT.** `level <= 0 ? new Set() :
 * collapsedForLevel(rows, level)` is the documented way back out — §6.8's "pass
 * level 0 or omit to expand everything", the escape hatch the menu's five items
 * cannot reach. The param is `min(0)`, so `<=` and `<` differ on **level 0 and
 * nothing else**. Measured on this fixture: level 0 collapses **0** rows as
 * written and **8** with the boundary weakened — the escape hatch collapses the
 * whole sheet instead of expanding it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { isGroupable } from "../model/column";

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r as { error?: unknown }).error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

const reset = () => useSheetStore.getState().setSheet(demoSheet());
const collapsedCount = () => useSheetStore.getState().view.collapsed?.size ?? 0;

test("⚠ the fixture's first column is NOT groupable — which is what makes a wrong lookup loud", () => {
  reset();
  const cols = useSheetStore.getState().sheet.columns;
  assert.equal(cols[0].name, "Task name");
  assert.equal(cols[0].type, "text", "column 0 must be ungroupable, or an inverted find lands somewhere legal");
  assert.equal(cols.find((c) => c.name === "Owner")?.type, "contact", "Owner must be groupable");
});

test("⚠⚠ a column resolves BY NAME to that column — the half that reaches both `find`s", async () => {
  reset();
  const owner = useSheetStore.getState().sheet.columns.find((c) => c.name === "Owner")!;
  const r = ok<{ columnId: string; name: string }>(
    await conductor.dispatch("view.groupBy", { column: "Owner" }),
  );
  assert.equal(r.name, "Owner", "grouping by name landed on the wrong column");
  assert.equal(r.columnId, String(owner.id));
  assert.deepEqual(
    useSheetStore.getState().view.groupBy.map(String),
    [String(owner.id)],
    "the store grouped by something else",
  );
});

test("⚠⚠ and BY ID to the same column — the half that pins the id lookup to the id", async () => {
  reset();
  const owner = useSheetStore.getState().sheet.columns.find((c) => c.name === "Owner")!;
  const r = ok<{ columnId: string; name: string }>(
    await conductor.dispatch("view.groupBy", { column: String(owner.id) }),
  );
  assert.equal(r.name, "Owner", "grouping by id landed on the wrong column");
  assert.equal(r.columnId, String(owner.id));
});

test("⚠ the name lookup is case-insensitive, and still lands on the right column", async () => {
  reset();
  const r = ok<{ name: string }>(await conductor.dispatch("view.groupBy", { column: "  oWnEr " }));
  assert.equal(r.name, "Owner");
});

test("⚠ an unknown column is refused, and names what WOULD work", async () => {
  reset();
  const r = await conductor.dispatch("view.groupBy", { column: "Nonesuch" });
  assert.match(errOf(r), /No column/i);
  assert.match(errOf(r), /Owner/, "the refusal does not name the groupable columns");
});

// ---------------------------------------------------------------------------
// §6.8's outline level.
// ---------------------------------------------------------------------------

test("⚠ a real level DOES collapse — the known positive, or level 0 proves nothing", async () => {
  reset();
  const r = ok<{ level: number; collapsed: number }>(
    await conductor.dispatch("view.collapseToLevel", { level: 2 }),
  );
  assert.equal(r.level, 2);
  assert.ok(r.collapsed > 0, "the fixture has no hierarchy to collapse, so the level-0 guard below is blind");
  assert.equal(collapsedCount(), r.collapsed, "the reported count is not what landed in the view");
});

test("⛔⛔ level 0 EXPANDS EVERYTHING — the escape hatch, and the only input that sees the boundary", async () => {
  // ⚠⚠ `level` is `min(0)`, so `<=` and `<` can differ at level 0 and nowhere
  // else. Measured on this fixture: 0 collapsed as written, 8 with `<`. Weakening
  // it turns §6.8's documented way back out into a command that collapses the
  // whole sheet — and the menu's five items cannot express level 0, so nothing
  // else in the product would ever reach this line.
  reset();
  await conductor.dispatch("view.collapseToLevel", { level: 2 });
  assert.ok(collapsedCount() > 0, "control: something must be collapsed before expanding proves anything");

  const r = ok<{ level: number; collapsed: number }>(
    await conductor.dispatch("view.collapseToLevel", { level: 0 }),
  );
  assert.equal(r.collapsed, 0, "level 0 collapsed rows instead of expanding everything");
  assert.equal(collapsedCount(), 0, "level 0 left rows collapsed in the view");
});


// ---------------------------------------------------------------------------
// §3.4's levels, through the action an agent actually calls
// ---------------------------------------------------------------------------

test("⛔⛔ `view.groupBy` TAKES SEVERAL COLUMNS — one param, one meaning, order preserved", async () => {
  /*
   * ⚠ A `column` AND a `columns` beside it would be two params meaning the same
   * thing, so a caller passing both would be answered by whichever branch was
   * written first. One param that accepts a string or a list has exactly one
   * order of precedence: the one the caller wrote.
   */
  reset();
  const cols = useSheetStore.getState().sheet.columns;
  const owner = cols.find((c) => c.name === "Owner")!;
  const groupable = cols.find((c) => c.name !== "Owner" && isGroupable(c))!;

  const r = ok<{ columnIds: string[]; names: string[]; name: string }>(
    await conductor.dispatch("view.groupBy", { column: ["Owner", groupable.name] }),
  );
  assert.deepEqual(r.names, ["Owner", groupable.name], "both levels came back, outermost first");
  assert.deepEqual(
    useSheetStore.getState().view.groupBy.map(String),
    [String(owner.id), String(groupable.id)],
    "and the store holds the same order",
  );
  assert.equal(r.name, "Owner", "⚠ the singular fields still answer for the outermost level");

  // ⚠ The control on ORDER: reversing the request must reverse the store, or the
  // param is being sorted or set-ified somewhere and the nesting is a coin toss.
  await conductor.dispatch("view.groupBy", { column: [groupable.name, "Owner"] });
  assert.deepEqual(
    useSheetStore.getState().view.groupBy.map(String),
    [String(groupable.id), String(owner.id)],
    "the order follows the caller",
  );
});

test("⛔⛔ A REPEATED COLUMN IS REFUSED WHOLE, not quietly shortened", async () => {
  /*
   * The store drops a repeat, because a view arriving from a FILE has to render
   * as something. An agent is different: "group by Owner then Owner" is a
   * mistake, and answering it with a silently shorter grouping than the one asked
   * for is how a caller learns the wrong lesson about what it just did.
   */
  reset();
  await conductor.dispatch("view.groupBy", { column: "Owner" });
  const before = useSheetStore.getState().view.groupBy.map(String);

  const r = await conductor.dispatch("view.groupBy", { column: ["Owner", "Owner"] });
  const err = r.ok ? (r.result as { error?: string }).error : undefined;
  assert.match(String(err), /twice/, "it says what is wrong with the request");
  assert.deepEqual(
    useSheetStore.getState().view.groupBy.map(String),
    before,
    "⚠ and NOTHING changed — a refusal that half-applies is worse than either answer",
  );
});

test("⛔⛔ AN UNGROUPABLE LEVEL IS NAMED IN THE REFUSAL, and the grouping is untouched", async () => {
  reset();
  await conductor.dispatch("view.groupBy", { column: "Owner" });
  const before = useSheetStore.getState().view.groupBy.map(String);

  // Task name is text — §3.4 refuses it, and the message has to say WHICH level.
  const r = await conductor.dispatch("view.groupBy", { column: ["Owner", "Task name"] });
  const err = r.ok ? (r.result as { error?: string }).error : undefined;
  assert.match(String(err), /Task name/, "the refusal names the offending column");
  assert.match(String(err), /text/, "and says why");
  assert.deepEqual(useSheetStore.getState().view.groupBy.map(String), before, "nothing was applied");
});
