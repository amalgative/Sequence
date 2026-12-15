/**
 * Duplicate rows (2026-10-07) — `model/duplicateRows.ts`'s rules, driven through the store
 * and the `rows.duplicate` action exactly as Edit ▸ Duplicate, the row menu and the bar menu reach
 * them.
 *
 * ⚠ Each claim is checked against a CONTROL in the same fixture — the original rows are asserted
 * unchanged beside the copies, the kept duration beside the cleared actuals, the original's lock
 * beside the copy's absence of one — so a rule that did nothing to the copy, or did it to the
 * original as well, reads red rather than green.
 *
 * The fixture, top to bottom:
 *
 *     X               2d
 *     A               summary
 *       a1            3d, started, 50% physical
 *       a2            after a1 (FS), after X (FS +2d)
 *     D               after a2
 *     E
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "../conductor/actions";
import { useSheetStore } from "./sheetStore";
import { selectedRowIds } from "./rowSelection";
import { demoSheet } from "../model/factory";
import { findSystemColumn } from "../model/column";
import { ordersWellFormed } from "../model/rowOrder";
import { ordersBetween } from "../model/order";
import { readLinks } from "../model/predecessorCell";
import { applyDuplicate, planDuplicate, duplicateSentence } from "../model/duplicateRows";
import { diffSheet } from "../sync/diff";
import { useNoticeStore } from "../state/noticeStore";
import type { Row, Sheet } from "../model";

const st = () => useSheetStore.getState();

function fixture() {
  const base = demoSheet();
  const col = (k: Parameters<typeof findSystemColumn>[1]) => findSystemColumn(base.columns, k)!.id;
  const name = base.columns[0]!.id;
  const [pred, dur, as, phys] = [col("predecessors"), col("duration"), col("actualStart"), col("percentCompletePhysical")];
  const row = (id: string, parentId: string | null, order: string, cells: Record<string, unknown>): Row =>
    ({ id, parentId, order, cells }) as Row;
  const rows: Row[] = [
    row("row_X", null, "c", { [name]: "X", [dur]: "2d" }),
    row("row_A", null, "e", { [name]: "A" }),
    row("row_a1", "row_A", "c", { [name]: "a1", [dur]: "3d", [as]: "2026-01-05", [phys]: 0.5 }),
    row("row_a2", "row_A", "e", { [name]: "a2", [dur]: "1d", [pred]: ["row_a1:FS:0", "row_X:FS:2"] }),
    row("row_D", null, "g", { [name]: "D", [pred]: ["row_a2:FS:0"] }),
    row("row_E", null, "i", { [name]: "E" }),
  ];
  const sheet: Sheet = { ...base, rows, lockedRows: [], baselines: [] };
  st().replaceSheet(sheet);
  return { name, pred, dur, as, phys };
}

const ids = () => st().sheet.rows.map((r) => r.id as string);
const rowOf = (id: string) => st().sheet.rows.find((r) => r.id === id)!;
const nameAt = (name: string) => st().sheet.rows.map((r) => r.cells[name] as string);

test("a selected summary brings its whole subtree, as one block directly below it — the originals untouched", () => {
  const f = fixture();
  const before = st().sheet.rows;
  const plan = st().duplicateRows(["row_A"] as never)!;
  assert.equal(plan.rows.length, 3);
  assert.deepEqual(nameAt(f.name), ["X", "A", "a1", "a2", "A", "a1", "a2", "D", "E"]);
  const [A2, a1c, a2c] = st().sheet.rows.slice(4, 7);
  assert.equal(A2!.parentId, null, "the copy of a top-level summary is top-level");
  assert.equal(a1c!.parentId, A2!.id, "a copied child hangs off the copied summary");
  assert.equal(a2c!.parentId, A2!.id);
  // Control: every original row is the very object it was.
  for (const r of before) assert.equal(rowOf(r.id as string), r, `${r.id} was changed`);
});

test("a summary's CHILD alone is copied alone, directly below it — the subtree runs down, never up", () => {
  const f = fixture();
  const plan = st().duplicateRows(["row_a1"] as never)!;
  assert.deepEqual(nameAt(f.name), ["X", "A", "a1", "a1", "a2", "D", "E"]);
  assert.equal(st().sheet.rows[3]!.parentId, "row_A", "the copy is a sibling of the row it copies");
  const key = plan.rows[0]!.order;
  assert.ok("c" < key && key < "e", `${key} is not between a1 and a2`);
});

test("order keys: the copies sit strictly between the last picked row and its next sibling, in order", () => {
  fixture();
  // Two non-adjacent top-level rows: the block goes after D and before E.
  const plan = st().duplicateRows(["row_X", "row_D"] as never)!;
  const [xc, dc] = plan.rows;
  assert.ok("g" < xc!.order && xc!.order < dc!.order && dc!.order < "i", `${xc!.order}, ${dc!.order} not inside (g, i)`);
  // The keys the plan minted are the keys that landed — nothing had to be repaired.
  assert.equal(rowOf(xc!.id as string).order, xc!.order);
  assert.equal(rowOf(dc!.id as string).order, dc!.order);
  assert.ok(ordersWellFormed(st().sheet.rows));
  assert.deepEqual(ids().slice(4, 8), ["row_D", xc!.id, dc!.id, "row_E"], "placed after D, before E");

  // A summary's copy goes between it and the next top-level row; its children keep their keys.
  fixture();
  const p2 = st().duplicateRows(["row_A"] as never)!;
  assert.ok("e" < p2.rows[0]!.order && p2.rows[0]!.order < "g");
  assert.deepEqual(p2.rows.slice(1).map((r) => r.order), ["c", "e"]);
  assert.ok(ordersWellFormed(st().sheet.rows));
});

test("links BETWEEN copied rows are recreated between the copies; links to rows outside are left off, both ways", () => {
  const f = fixture();
  const plan = st().duplicateRows(["row_A"] as never)!;
  const [, a1c, a2c] = plan.rows;
  assert.deepEqual(readLinks(rowOf(a2c!.id as string).cells[f.pred]), [{ from: a1c!.id, type: "FS", lagDays: 0 }]);
  assert.equal(plan.linksKept, 1);
  assert.equal(plan.linksDropped, 2, "X → a2 (in) and a2 → D (out)");
  // Controls: the original keeps both its links, and D still follows only the original a2.
  assert.deepEqual(rowOf("row_a2").cells[f.pred], ["row_a1:FS:0", "row_X:FS:2"]);
  assert.deepEqual(rowOf("row_D").cells[f.pred], ["row_a2:FS:0"]);
  // A copy with only outside links has no predecessors cell at all.
  // ⚠ The fixture's column ids are new on every call, so the second one's are read afresh.
  const f2 = fixture();
  const p2 = st().duplicateRows(["row_D"] as never)!;
  assert.equal(f2.pred in p2.rows[0]!.cells, false);
  assert.deepEqual(rowOf("row_D").cells[f2.pred], ["row_a2:FS:0"], "control: the original keeps it");
  assert.equal(p2.linksDropped, 1);
});

test("progress starts again on the copy; planned values and formatting are carried", () => {
  const f = fixture();
  const plan = st().duplicateRows(["row_a1"] as never)!;
  const copy = rowOf(plan.rows[0]!.id as string);
  assert.equal(copy.cells[f.as], undefined, "actual start cleared");
  assert.equal(copy.cells[f.phys], undefined, "physical % cleared");
  assert.equal(copy.cells[f.dur], "3d", "control: the duration is carried");
  assert.equal(copy.cells[f.name], "a1", "control: the name is carried, with no suffix");
  assert.equal(plan.progressReset, 1);
  // Control: the original's progress is untouched.
  assert.equal(rowOf("row_a1").cells[f.as], "2026-01-05");
  assert.equal(rowOf("row_a1").cells[f.phys], 0.5);
});

test("a locked row can be duplicated, and its copy is unlocked", () => {
  fixture();
  st().setRowsLocked(["row_a1"] as never, true);
  const plan = st().duplicateRows(["row_A"] as never)!;
  assert.equal(plan.rows.length, 3, "the lock does not stop the copy");
  assert.deepEqual(st().sheet.lockedRows, ["row_a1"], "the original stays locked; no copy is");
  assert.equal(plan.locked, 1);
  assert.match(duplicateSentence(plan), /The copy of the locked row is not locked\./);
});

test("assignments get fresh ids, cost codes and bar overrides are carried; quantity links stay behind", () => {
  fixture();
  st().replaceSheet({
    ...st().sheet,
    assignments: { row_a1: [{ id: "assignment_1", resourceId: "res_1", units: 50, unitKind: "percent", rateName: "standard", driving: true, from: null, to: null }] },
    costAllocations: { row_a1: [{ codeId: "cc_1", share: 100 }] },
    barOverrides: { row_a1: { fill: "#ff0000" } },
    quantityBindings: [{ rowId: "row_a1", columnId: "col_q", linkId: "l1", accepted: { quantity: 1 } } as never],
  } as unknown as Sheet);
  const plan = st().duplicateRows(["row_a1"] as never)!;
  const copy = plan.rows[0]!.id as string;
  const a = st().sheet.assignments[copy]!;
  assert.equal(a.length, 1);
  assert.equal(a[0]!.resourceId, "res_1");
  assert.notEqual(a[0]!.id, "assignment_1", "an assignment id is never shared between two rows");
  assert.deepEqual(st().sheet.costAllocations[copy], [{ codeId: "cc_1", share: 100 }]);
  assert.deepEqual(st().sheet.barOverrides[copy], { fill: "#ff0000" });
  assert.equal(st().sheet.quantityBindings.length, 1, "the binding stays with the original only");
  assert.equal(plan.quantityLinksLeft, 1);
  // Control: the original keeps all of it.
  assert.equal(st().sheet.assignments.row_a1![0]!.id, "assignment_1");
});

test("ONE undo step puts the sheet back exactly", () => {
  fixture();
  const before = st().sheet;
  const depth = st().past.length;
  st().duplicateRows(["row_A", "row_E"] as never);
  assert.equal(st().past.length, depth + 1);
  st().undo();
  assert.equal(st().sheet, before);
});

test("the room hears ONE commit: every new row, then their cells, and nothing about the originals", () => {
  const f = fixture();
  const before = st().sheet;
  let commits = 0;
  const stop = useSheetStore.subscribe((s, prev) => {
    if (s.sheet !== prev.sheet) commits++;
  });
  const plan = st().duplicateRows(["row_A"] as never)!;
  stop();
  assert.equal(commits, 1);
  const diff = diffSheet(before, st().sheet);
  const made = plan.rows.map((r) => r.id as string);
  assert.deepEqual(diff.rows.map((r) => r.rowId), made);
  assert.deepEqual(diff.deletes, []);
  assert.ok(diff.cells.every((c) => made.includes(c.rowId)), "no original row's cell was touched");
  const predOp = diff.cells.find((c) => c.rowId === made[2] && c.columnId === f.pred);
  assert.deepEqual(predOp?.value, [`${made[1]}:FS:0`]);
});

test("a selection spanning levels lands as ONE flat run, at the level of the last picked row", () => {
  const f = fixture();
  const plan = st().duplicateRows(["row_a1", "row_D"] as never)!;
  assert.deepEqual(nameAt(f.name), ["X", "A", "a1", "a2", "D", "a1", "D", "E"]);
  assert.deepEqual(plan.rows.map((r) => r.parentId), [null, null], "the child's copy joins D's level");
  assert.ok(ordersWellFormed(st().sheet.rows));
  // Control: the original child is still A's.
  assert.equal(rowOf("row_a1").parentId, "row_A");
});

test("the top key is the balanced midpoint between the last picked row and its NEXT SIBLING — a cousin's key is no bound", () => {
  fixture();
  // a2's key sits between X and A, the next sibling; it is a child of A, so it must not narrow X's gap.
  st().replaceSheet({ ...st().sheet, rows: st().sheet.rows.map((r) => (r.id === "row_a2" ? { ...r, order: "d" } : r)) });
  const plan = st().duplicateRows(["row_X"] as never)!;
  assert.deepEqual(plan.rows.map((r) => r.order), ordersBetween("c", "e", 1));
});

test("a sibling sharing the picked row's key (two replicas, not yet reconciled) is not a bound", () => {
  fixture();
  st().replaceSheet({ ...st().sheet, rows: st().sheet.rows.map((r) => (r.id === "row_E" ? { ...r, order: "g" } : r)) });
  const plan = st().duplicateRows(["row_D"] as never)!;
  assert.ok(plan.rows[0]!.order > "g");
  assert.equal(ids()[5], plan.rows[0]!.id, "placed directly below D");
});

test("the copies are selected afterwards — and only the copies", () => {
  fixture();
  const plan = st().duplicateRows(["row_A"] as never)!;
  assert.deepEqual(selectedRowIds(st().selection, ids()), plan.rows.map((r) => r.id));
});

test("ONE copy is selected as the active row alone — no list of one picked row (0.6.5 mutation sweep)", () => {
  fixture();
  const plan = st().duplicateRows(["row_E"] as never)!;
  assert.equal(plan.rows.length, 1, "control: one row was copied");
  assert.equal(st().selection.rowId, plan.rows[0]!.id);
  assert.equal("rows" in st().selection, false);
  // The same rule for a task template placed as one row — it is the same plan shape.
  const one = planDuplicate(st().sheet, ["row_X"], { row: () => "row_t", assignment: () => "assignment_t" })!;
  st().insertTaskTemplate(one as never);
  assert.equal(st().selection.rowId, "row_t");
  assert.equal("rows" in st().selection, false);
});

test("rows.duplicate: the selected rows by default, its notice with Undo, and its refusals", async () => {
  fixture();
  st().setSelection({ rowId: "row_E" as never, columnId: null, anchorRowId: "row_D" as never });
  const r = await conductor.dispatch("rows.duplicate", {});
  assert.equal(r.ok, true);
  const res = (r as { result: { duplicated: number; rows: string[]; said: string } }).result;
  assert.equal(res.duplicated, 2);
  assert.deepEqual(ids().slice(-2), res.rows, "D and E copied below E");
  assert.equal(res.said, "Duplicated 2 rows; 1 link to rows outside was left off.");
  const notice = useNoticeStore.getState().notice!;
  assert.equal(notice.text, res.said);
  assert.equal(notice.undoAfter, st().sheet, "Undo is offered for this commit");

  const none = await conductor.dispatch("rows.duplicate", { rows: [] });
  assert.match((none as { result: { error: string } }).result.error, /Select the rows/);
  const bad = await conductor.dispatch("rows.duplicate", { rows: ["row_nope"] });
  assert.match((bad as { result: { error: string } }).result.error, /No row row_nope/);
});

test("the notice sentence — a summary and its tasks, outside links, reset progress", () => {
  fixture();
  const plan = planDuplicate(st().sheet, ["row_A"], { row: (() => { let n = 0; return () => `row_c${n++}`; })(), assignment: () => "assignment_c" })!;
  assert.equal(
    duplicateSentence(plan),
    "Duplicated 3 rows (a summary and its 2 tasks); 2 links to rows outside were left off. Progress on the copy starts again at not started.",
  );
  const mixed = planDuplicate(st().sheet, ["row_A", "row_E"], { row: (() => { let n = 0; return () => `row_m${n++}`; })(), assignment: () => "assignment_m" })!;
  assert.match(duplicateSentence(mixed), /^Duplicated 4 rows \(a summary and its 2 tasks, plus 1 more\);/);
  assert.equal(planDuplicate(st().sheet, ["row_nope"], { row: () => "row_z", assignment: () => "assignment_z" }), null);
});

// ── pinned by the 0.6.5 mutation sweep ──────────────────────────────────────────────────────────

test("the notice for a copy with NO outside link says nothing about links", () => {
  fixture();
  const plan = planDuplicate(st().sheet, ["row_E"], { row: () => "row_e_copy", assignment: () => "assignment_e" })!;
  assert.equal(plan.linksDropped, 0, "control: E links to nothing and nothing links to it");
  assert.equal(duplicateSentence(plan), "Duplicated 1 row.");
});

test("applying a copy that carries no assignment, cost code, bar override or recurring task leaves those maps as they were", () => {
  fixture();
  const sheet = st().sheet;
  const plan = planDuplicate(sheet, ["row_E"], { row: () => "row_e_copy", assignment: () => "assignment_e" })!;
  const after = applyDuplicate(sheet, plan);
  assert.equal(after.rows.length, sheet.rows.length + 1, "control: the copy was applied");
  assert.equal(after.assignments, sheet.assignments);
  assert.equal(after.costAllocations, sheet.costAllocations);
  assert.equal(after.barOverrides, sheet.barOverrides);
  assert.equal(after.recurrences, sheet.recurrences);
});
