/**
 * §8.3's cost breakdown structure.
 *
 * ⚠ The load-bearing assertions are the ones about money that has nowhere to go:
 * uncoded rows, half-coded rows and codes this workspace cannot see. §8.3's tree
 * is a chart of accounts, and inventing a home for unclassified money is how a
 * cost report comes to balance while being wrong.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CostCodeSchema,
  allocationProblem,
  childrenOf,
  descendantsOf,
  parseCostCodes,
  rollUpByCostCode,
  type AllocationsByRow,
  type CostCode,
} from "./costCode";

const code = (id: string, c: string, parentId: string | null = null): CostCode =>
  CostCodeSchema.parse({ id: `cc_${id}`, code: c, name: c, parentId: parentId && `cc_${parentId}` });

/** 01 Substructure ▸ { 01.100 Excavation, 01.200 Concrete ▸ 01.210 Rebar } */
const CODES = [
  code("1", "01"),
  code("11", "01.100", "1"),
  code("12", "01.200", "1"),
  code("121", "01.210", "12"),
  code("2", "02"),
];

const priced = (rowId: string, total: number) => ({ rowId, total, priced: true });

// ── the tree ─────────────────────────────────────────────────────────────────

test("children and descendants walk the CODE tree, not the WBS", () => {
  assert.deepEqual(childrenOf(CODES, null).map((c) => c.code), ["01", "02"]);
  assert.deepEqual(childrenOf(CODES, "cc_1").map((c) => c.code), ["01.100", "01.200"]);
  assert.deepEqual(descendantsOf(CODES, "cc_1").map((c) => c.code), ["01.100", "01.200", "01.210"]);
  assert.deepEqual(descendantsOf(CODES, "cc_2"), []);
});

test("⚠ the hierarchy is parentId, NOT the code string", () => {
  // Splitting "01.210" on dots is the obvious shortcut. It breaks on any scheme
  // that does not encode depth, and silently reparents a subtree when somebody
  // fixes a typo in a code.
  const renamed = CODES.map((c) => (c.id === "cc_121" ? { ...c, code: "ZZZ" } : c));
  assert.deepEqual(descendantsOf(renamed, "cc_12").map((c) => c.id), ["cc_121"]);
});

test("⚠ a cycle in an authored tree is survived, not hung on", () => {
  // A code list is typed by a person, and a person can type a loop.
  const looped: CostCode[] = [code("a", "A"), code("b", "B", "a")].map((c) =>
    c.id === "cc_a" ? { ...c, parentId: "cc_b" } : c,
  );
  const out = descendantsOf(looped, "cc_a");
  assert.ok(out.length <= looped.length, "walked forever");
});

// ── splits ───────────────────────────────────────────────────────────────────

test("a full split is fine; an empty one is not a problem either", () => {
  assert.equal(allocationProblem([{ codeId: "cc_1", share: 100 }]), null);
  assert.equal(allocationProblem([{ codeId: "cc_1", share: 60 }, { codeId: "cc_2", share: 40 }]), null);
  // ⚠ No split at all is "uncoded", which `rollUpByCostCode` reports separately —
  // it is not a malformed split.
  assert.equal(allocationProblem([]), null);
});

test("⚠⚠ under- and over-allocation are REPORTED, never corrected", () => {
  // Scaling a 90% split to 100% produces a chart of accounts that always
  // balances and is sometimes wrong — the worst combination available.
  assert.match(String(allocationProblem([{ codeId: "cc_1", share: 90 }])), /10% is unallocated/);
  assert.match(
    String(allocationProblem([{ codeId: "cc_1", share: 80 }, { codeId: "cc_2", share: 40 }])),
    /over-allocated: the split totals 120/,
  );
});

test("⚠ a cent of floating-point drift is not a problem; a percent is", () => {
  assert.equal(allocationProblem([{ codeId: "cc_1", share: 33.33 }, { codeId: "cc_2", share: 66.67 }]), null);
  assert.notEqual(allocationProblem([{ codeId: "cc_1", share: 99 }]), null);
});

// ── the rollup ───────────────────────────────────────────────────────────────

test("§8.3's second tree: money rolls up the CODE hierarchy", () => {
  const allocations: AllocationsByRow = {
    a: [{ codeId: "cc_11", share: 100 }],
    b: [{ codeId: "cc_121", share: 100 }],
  };
  const { totals } = rollUpByCostCode([priced("a", 1000), priced("b", 500)], allocations, CODES);
  const by = (c: string) => totals.find((t) => t.code === c)!;

  assert.equal(by("01.100").own, 1000);
  assert.equal(by("01.210").own, 500);
  // ⚠ 01.200 earns nothing itself and carries 500 from beneath it.
  assert.equal(by("01.200").own, 0);
  assert.equal(by("01.200").rolled, 500);
  // ⚠ The root carries everything below: 1000 + 500.
  assert.equal(by("01").rolled, 1500);
  assert.equal(by("02").rolled, 0);
});

test("a row SPLIT across several codes divides by its shares", () => {
  const allocations: AllocationsByRow = {
    a: [{ codeId: "cc_11", share: 25 }, { codeId: "cc_2", share: 75 }],
  };
  const { totals } = rollUpByCostCode([priced("a", 1000)], allocations, CODES);
  assert.equal(totals.find((t) => t.code === "01.100")!.own, 250);
  assert.equal(totals.find((t) => t.code === "02")!.own, 750);
});

test("⚠⚠ an UNCODED row is reported, never parked under a default code", () => {
  // Inventing a home for unclassified money is how a cost report comes to
  // balance while being wrong.
  const { totals, uncoded } = rollUpByCostCode([priced("a", 1000)], {}, CODES);
  assert.equal(uncoded, 1000);
  for (const t of totals) assert.equal(t.rolled, 0, `${t.code} absorbed uncoded money`);
});

test("⚠ money coded to a code this workspace cannot see is UNKNOWN, not lost", () => {
  // The codes are workspace-level and a sheet travels — the same reasoning
  // `resolveAssignments` uses. The money WAS coded; we cannot name where.
  const { unknownCode, uncoded } = rollUpByCostCode(
    [priced("a", 400)],
    { a: [{ codeId: "cc_from_another_firm", share: 100 }] },
    CODES,
  );
  assert.equal(unknownCode, 400);
  assert.equal(uncoded, 0, "an unknown code was counted as uncoded");
});

test("⚠ an UNPRICED row contributes nothing to any code", () => {
  /**
   * ⚠⚠ **The total here is deliberately NON-ZERO, and that is a constructed
   * state.** `RowCost` only reports `priced: false` when there is no basis at
   * all, so its total is zero and the guard looks untestable — which is exactly
   * why a mutation deleting it survived the first version of this test. The
   * guard is defensive against `priced` and `total` diverging later, so it is
   * pinned with an input that separates them.
   */
  const { totals, uncoded } = rollUpByCostCode(
    [{ rowId: "a", total: 999, priced: false }],
    { a: [{ codeId: "cc_11", share: 100 }] },
    CODES,
  );
  assert.equal(uncoded, 0);
  assert.equal(totals.find((t) => t.code === "01.100")!.own, 0, "an unpriced row was costed");
});

test("⚠⚠ the two trees see the SAME money — §8.3's actual claim", () => {
  // "Reporting rolls up either tree … from the same data." The WBS total and the
  // cost-code total must agree, or one sheet cannot serve both readers.
  const costs = [priced("a", 1000), priced("b", 500), priced("c", 250)];
  const allocations: AllocationsByRow = {
    a: [{ codeId: "cc_11", share: 100 }],
    b: [{ codeId: "cc_121", share: 50 }, { codeId: "cc_2", share: 50 }],
    c: [{ codeId: "cc_2", share: 100 }],
  };
  const wbsTotal = costs.reduce((s, c) => s + c.total, 0);
  const { totals, uncoded, unknownCode } = rollUpByCostCode(costs, allocations, CODES);
  const codeTotal =
    totals.filter((t) => t.codeId === "cc_1" || t.codeId === "cc_2").reduce((s, t) => s + t.rolled, 0) +
    uncoded +
    unknownCode;
  assert.equal(codeTotal, wbsTotal, "the two trees disagree about the total");
});

// ── storage ──────────────────────────────────────────────────────────────────

test("⚠ one unreadable code does not cost the whole chart of accounts", () => {
  const parsed = parseCostCodes(JSON.stringify([CODES[0], { code: 42 }, null]));
  assert.equal(parsed.length, 1);
  assert.deepEqual(parseCostCodes(null), []);
  assert.deepEqual(parseCostCodes("{not json"), []);
});

