/**
 * `schedule.windows.finish` — §5.6's windows analysis, window by window, through
 * the conductor on the worked example.
 *
 * ⚠ The engine is proven in `engine/delayWindows.test.ts`. This proves the SEAM:
 * that the action reads the sheet's own baselines, links and calendar — a known
 * critical slip reports its size and names its row, a slip inside float reports
 * nothing — and that its description is written for the person reading it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { appendRow, demoSheet } from "../model/factory";
import { rowLabel } from "../model/rowLabel";

type Report = {
  windows: {
    movementWorkingDays: number;
    charges: { kind: string; rowIds: string[]; days: number }[];
    drivingPath: { rowId: string }[];
  }[];
  blocked?: string;
};

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String(r.error)}`);
  return r.result as T;
};

/** A leaf task of the worked example: the critical one with most duration, or one with float to spare. */
function pick(kind: "critical" | "floating"): { id: string; days: number; float: number } {
  const { sheet, derived } = useSheetStore.getState();
  assert.ok(derived, "the worked example schedules");
  const leaves = sheet.rows
    .map((r) => ({ id: String(r.id), t: derived.tasks.get(String(r.id))! }))
    .filter((x) => x.t && x.t.role === "task" && x.t.status !== "complete");
  const found =
    kind === "critical"
      ? leaves.find((x) => x.t.critical)
      : leaves.filter((x) => !x.t.critical && (x.t.totalFloat ?? 0) >= 5).sort((a, b) => (b.t.totalFloat ?? 0) - (a.t.totalFloat ?? 0))[0];
  assert.ok(found, `the worked example has a ${kind} task`);
  // `leaves` excludes complete rows, so totalFloat is a number here (only a FINISHED task's is null).
  return { id: found.id, days: found.t.remainingDays, float: found.t.totalFloat ?? 0 };
}

/** Baseline, lengthen one row by `by` working days, baseline again. */
async function slip(rowId: string, by: number, days: number) {
  const s = useSheetStore.getState().sheet;
  const durCol = s.columns.find((c) => c.system === "duration")!.id;
  ok(await conductor.dispatch("schedule.takeBaseline", { name: "Rev A", takenAt: "2026-03-01T09:00:00.000Z" }));
  useSheetStore.getState().setCell(rowId as never, durCol as never, `${days + by}d` as never);
  ok(await conductor.dispatch("schedule.takeBaseline", { name: "Rev B", takenAt: "2026-04-01T09:00:00.000Z" }));
}

test("⚠⚠ a critical row lengthened 3 days → one window, +3 working days, charged to that row", async () => {
  useSheetStore.getState().setSheet(demoSheet());
  const row = pick("critical");
  await slip(row.id, 3, row.days);
  const r = ok<Report>(await conductor.dispatch("schedule.windows.finish", {}));
  assert.equal(r.blocked, undefined);
  assert.equal(r.windows.length, 1);
  assert.equal(r.windows[0].movementWorkingDays, 3);
  assert.deepEqual(
    r.windows[0].charges.map((c) => [c.rowIds.join(","), c.days]),
    [[row.id, 3]],
    `charged to ${rowLabel(useSheetStore.getState().sheet.rows, useSheetStore.getState().sheet.columns, row.id)}`,
  );
});

test("⚠⚠ a row with float lengthened inside it → the window reports 0 and charges nothing", async () => {
  // ⚠ The worked example is ONE chain — every task is critical — so the control
  // needs a row with float added: three days of ordering, tied to nothing.
  const demo = demoSheet();
  const nameCol = demo.columns[0].id;
  const durCol = demo.columns.find((c) => c.system === "duration")!.id;
  useSheetStore.getState().setSheet({
    ...demo,
    rows: [...demo.rows, appendRow(demo.rows, { [nameCol]: "Order cladding", [durCol]: "3d" })],
  });
  const row = pick("floating");
  const by = Math.min(3, row.float - 1);
  await slip(row.id, by, row.days);
  const r = ok<Report>(await conductor.dispatch("schedule.windows.finish", {}));
  assert.equal(r.windows[0].movementWorkingDays, 0);
  assert.deepEqual(r.windows[0].charges, []);
  assert.ok(!r.windows[0].drivingPath.some((p) => p.rowId === row.id));
  // The control: the row really moved between the two baselines.
  const [a, b] = useSheetStore.getState().sheet.baselines;
  assert.notEqual(a.rows[row.id].finish, b.rows[row.id].finish);
});

test("an unknown milestone is refused by name, and one baseline is blocked rather than empty", async () => {
  useSheetStore.getState().setSheet(demoSheet());
  const bad = await conductor.dispatch("schedule.windows.finish", { milestoneRowId: "row_nope" });
  assert.match(String(bad.ok ? (bad.result as { error?: string }).error : bad.error), /No row with id row_nope/);
  ok(await conductor.dispatch("schedule.takeBaseline", { name: "Only", takenAt: "2026-03-01T09:00:00.000Z" }));
  const r = ok<Report>(await conductor.dispatch("schedule.windows.finish", {}));
  assert.match(r.blocked ?? "", /two whole-schedule baselines/);
});

test("⚠ the description is plain English — no document references for the person reading it", () => {
  const def = conductor.list().find((a) => a.name === "schedule.windows.finish");
  assert.ok(def, "schedule.windows.finish is registered");
  assert.equal(def.kind, "read");
  for (const text of [def.title, def.summary, def.description ?? ""]) {
    assert.doesNotMatch(text, /§|ROADMAP|spec\.md|plan\.md|invariant/i);
  }
});
