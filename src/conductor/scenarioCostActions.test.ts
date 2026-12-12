/**
 * Two capabilities that had a button and no action — `plan.md` invariant 9.
 *
 * ⚠ Found by a mechanical sweep rather than a list: every store mutator called
 * from a `.tsx` was checked against the conductor, and two came back with no
 * caller there. `ScenariosPanel` could discard a scenario and `CostPanel` could
 * split a row across §8.3's codes, and neither was reachable by an agent, the
 * command palette, the keymap or automation.
 *
 * ⚠⚠ The `cost.allocate` tests below pin a DECISION rather than a validation:
 * a split that does not total 100 is accepted and reported. The first draft of
 * that action refused it, which would have contradicted `CostPanel`'s own
 * stated rule and made the action less capable than the panel it mirrors.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useCostCodeStore } from "../state/costCodeStore";
import { createScheduleSheet } from "../model/factory";

function reset() {
  useSheetStore.getState().setSheet(createScheduleSheet());
  useSheetStore.getState().addRow();
  useCostCodeStore.setState({
    codes: [
      { id: "cc_labour", code: "1", name: "Labour", parentId: null },
      { id: "cc_plant", code: "2", name: "Plant", parentId: null },
    ] as never,
  });
  return String(useSheetStore.getState().sheet.rows[0].id);
}

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String(r.error)}`);
  return r.result as T;
};

const splitOf = (rowId: string) => useSheetStore.getState().sheet.costAllocations[rowId];

test("⚠⚠ both actions EXIST — the gap this file closes", () => {
  assert.ok(conductor.has("schedule.scenario.remove"), "scenarios could be discarded by clicking only");
  assert.ok(conductor.has("cost.allocate"), "§8.3's split was authored in a panel only");
});

// ── §4.10's "or discarded" ───────────────────────────────────────────────────

test("a scenario can be discarded, and the live programme is untouched", async () => {
  reset();
  const rowsBefore = useSheetStore.getState().sheet.rows.length;
  // ⚠ `at` is required and supplied — §4.10's model is clock-free, so the
  // action takes the instant rather than reading one.
  const created = ok<{ id: string }>(
    await conductor.dispatch("schedule.scenario.new", {
      name: "What if",
      at: "2026-08-12T09:00:00.000Z",
    }),
  );
  assert.equal(useSheetStore.getState().sheet.scenarios.length, 1);

  const removed = ok<{ removed: boolean; name: string }>(
    await conductor.dispatch("schedule.scenario.remove", { scenarioId: created.id }),
  );
  assert.equal(removed.removed, true);
  assert.equal(removed.name, "What if");
  assert.equal(useSheetStore.getState().sheet.scenarios.length, 0);
  assert.equal(
    useSheetStore.getState().sheet.rows.length,
    rowsBefore,
    "discarding a fork changed the live programme",
  );
});

test("⚠⚠ an unknown scenario id is NAMED, not silently a no-op", () => {
  // An agent that mistyped an id and got `{removed:true}` would believe a
  // scenario was gone that still exists.
  reset();
  return conductor.dispatch("schedule.scenario.remove", { scenarioId: "scn_nope" }).then((r) => {
    const res = ok<{ removed: boolean; error: string }>(r);
    assert.equal(res.removed, false);
    assert.match(res.error, /No scenario/);
  });
});

test("⚠ discarding is NOT guarded — it moves no date in the live programme", () => {
  // `schedule.scenario.merge` carries the proposal guard because it writes back.
  const a = conductor.list().find((x) => x.name === "schedule.scenario.remove")!;
  assert.equal(a.guard, "none");
  const merge = conductor.list().find((x) => x.name === "schedule.scenario.merge")!;
  assert.equal(merge.guard, "proposal", "the contrast this test exists for");
});

// ── §8.3's split ─────────────────────────────────────────────────────────────

test("a row can be split across cost codes", async () => {
  const rowId = reset();
  const r = ok<{ allocated: boolean; total: number; balanced: boolean }>(
    await conductor.dispatch("cost.allocate", {
      rowId,
      allocations: [
        { codeId: "cc_labour", share: 60 },
        { codeId: "cc_plant", share: 40 },
      ],
    }),
  );
  assert.equal(r.allocated, true);
  assert.equal(r.total, 100);
  assert.equal(r.balanced, true);
  assert.equal(splitOf(rowId).length, 2);
});

test("⚠⚠ a split that does NOT total 100 is ACCEPTED and reported", () => {
  /**
   * The decision, not a bug. `CostPanel`: "§8.3's splits are reported when they
   * do not total 100, never scaled — a chart of accounts that always balances
   * and is sometimes wrong is the worst combination available." Refusing here
   * would also make this action less capable than the panel, whose `setShare`
   * passes through 60/60 on the way to 60/40.
   */
  const rowId = reset();
  return conductor
    .dispatch("cost.allocate", {
      rowId,
      allocations: [
        { codeId: "cc_labour", share: 60 },
        { codeId: "cc_plant", share: 60 },
      ],
    })
    .then((r) => {
      const res = ok<{ allocated: boolean; total: number; balanced: boolean }>(r);
      assert.equal(res.allocated, true, "an unbalanced split was refused");
      assert.equal(res.total, 120);
      assert.equal(res.balanced, false);
      assert.equal(splitOf(rowId).length, 2, "it must actually be stored");
    });
});

test("⚠ shares are never NORMALISED — 60/60 stays 60/60", () => {
  const rowId = reset();
  return conductor
    .dispatch("cost.allocate", {
      rowId,
      allocations: [
        { codeId: "cc_labour", share: 60 },
        { codeId: "cc_plant", share: 60 },
      ],
    })
    .then(() => {
      assert.deepEqual(
        splitOf(rowId).map((a) => a.share),
        [60, 60],
        "silently rescaling answers a question the user should be asked",
      );
    });
});

test("an empty list uncodes the row, and the key is removed", async () => {
  const rowId = reset();
  await conductor.dispatch("cost.allocate", {
    rowId,
    allocations: [{ codeId: "cc_labour", share: 100 }],
  });
  const r = ok<{ balanced: boolean }>(
    await conductor.dispatch("cost.allocate", { rowId, allocations: [] }),
  );
  // ⚠ An uncoded row is balanced by definition — nothing is mis-split.
  assert.equal(r.balanced, true);
  assert.equal(splitOf(rowId), undefined, "an empty split left a dead key on the sheet");
});

test("⚠⚠ an unknown cost code is REFUSED — that one is a typo, not a decision", () => {
  // The contrast with the total: an unbalanced split is a real state somebody
  // may mean, and a code that does not exist is not.
  const rowId = reset();
  return conductor
    .dispatch("cost.allocate", { rowId, allocations: [{ codeId: "cc_nope", share: 100 }] })
    .then((r) => {
      const res = ok<{ allocated: boolean; reason: string }>(r);
      assert.equal(res.allocated, false);
      assert.match(res.reason, /No cost code/);
      assert.equal(splitOf(rowId), undefined);
    });
});

test("⚠ refused for a row that is not on the sheet", () => {
  reset();
  return conductor
    .dispatch("cost.allocate", { rowId: "row_nope", allocations: [] })
    .then((r) => assert.equal(ok<{ allocated: boolean }>(r).allocated, false));
});
