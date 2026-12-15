/**
 * `schedule.explain` — "Why is this date?" for an agent — names a split task's pauses in the same
 * sentences the panel shows (`engine/schedule/explainPauses.ts`), through the real store.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import type { Sheet } from "../model";

const store = () => useSheetStore.getState();

test("schedule.explain: a split task's answer carries each pause that moved its finish; an unsplit one an empty list", async () => {
  store().replaceSheet(demoSheet() as Sheet);
  const cure = store().sheet.rows.find((r) => r.cells[store().sheet.columns[0].id] === "Cure")!.id as string;
  const before = await conductor.dispatch("schedule.explain", { rowId: cure });
  assert.ok(before.ok);
  assert.deepEqual((before.result as { pauses: string[] }).pauses, [], "control: nothing to say before the split");
  assert.ok((await conductor.dispatch("row.split", { row: cure, at: "2026-01-26" })).ok);
  const after = await conductor.dispatch("schedule.explain", { rowId: cure });
  assert.ok(after.ok);
  const r = after.result as { finish: string; pauses: string[] };
  assert.equal(r.finish, "2026-01-30");
  assert.deepEqual(r.pauses, [
    "After 3 days of work (to 2026-01-25) it stops for 1 calendar day and resumes on 2026-01-27 — that moves the finish 1 calendar day later.",
  ]);
});
