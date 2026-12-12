/**
 * The clear and collapse actions SAY when they had nothing to act on — `{ changed: false, note }`,
 * carrying the sentence the greyed menu item hovers (`model/nothingToDo.ts`) — rather than returning
 * the same answer a real clear returns. And a real clear does not carry the note.
 *
 * ⚠ Ruled 2026-10-03: the command palette and an agent invoke these even when the menu greys them,
 * so "nothing to clear" has to be reported by the action, not only drawn by the menu.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { NOTHING } from "../model/nothingToDo";
import { describe } from "../ui/resultSentence";

const reset = () => useSheetStore.getState().setSheet(demoSheet());
const st = () => useSheetStore.getState();

async function run(action: string, params: Record<string, unknown> = {}) {
  const r = await conductor.dispatch(action, params);
  assert.equal(r.ok, true, `${action} failed to dispatch`);
  return (r as { result: unknown }).result as Record<string, unknown> | null;
}

test("Clear sort: a real clear returns null; a second one says there was nothing", async () => {
  reset();
  await run("view.sort", { column: "Owner" });
  assert.equal(st().view.sort.length, 1, "control: the fixture is sorted");
  assert.equal(await run("view.clearSort"), null, "a real clear is quiet");
  assert.deepEqual(await run("view.clearSort"), { changed: false, note: NOTHING.sort });
});

test("Clear grouping: a real clear returns null; a second one says there was nothing", async () => {
  reset();
  await run("view.groupBy", { column: "Owner" });
  assert.equal(st().view.groupBy.length, 1, "control: the fixture is grouped");
  assert.equal(await run("view.clearGroupBy"), null);
  assert.deepEqual(await run("view.clearGroupBy"), { changed: false, note: NOTHING.group });
});

test("Clear all filters: the note only when nothing was filtering", async () => {
  reset();
  st().setSearch("Excavate");
  const hit = await run("view.clearFilter");
  assert.equal(hit?.clearedSearch, true);
  assert.equal("note" in (hit ?? {}), false, "a real clear carries no 'nothing to clear' note");
  const miss = await run("view.clearFilter");
  assert.equal(miss?.changed, false);
  assert.equal(miss?.note, NOTHING.filter);
});

test("Collapse to level: the note when it would fold nothing; none when it folds", async () => {
  reset();
  const fold = await run("view.collapseToLevel", { level: 1 });
  assert.ok((fold?.collapsed as number) > 0, "control: the fixture has something to fold");
  assert.equal("note" in (fold ?? {}), false);
  const again = await run("view.collapseToLevel", { level: 1 });
  assert.equal(again?.changed, false);
  assert.equal(again?.note, NOTHING.alreadyAt(1));

  await run("view.collapseToLevel", { level: 0 });
  const expandAgain = await run("view.collapseToLevel", { level: 0 });
  assert.equal(expandAgain?.note, NOTHING.expanded);
});

test("a person reads the note as a sentence — and a real clear stays quiet", () => {
  for (const action of ["view.clearFilter", "view.clearSort", "view.clearGroupBy", "view.collapseToLevel"]) {
    assert.deepEqual(describe(action, { changed: false, note: NOTHING.sort }), { kind: "message", text: NOTHING.sort }, action);
  }
  assert.deepEqual(describe("view.clearSort", null), { kind: "quiet" });
  assert.deepEqual(describe("view.clearFilter", { clearedSearch: true, clearedConditions: 0 }), { kind: "quiet" });
  // ⚠ Not an error: nothing failed.
  assert.notEqual(describe("view.clearGroupBy", { changed: false, note: NOTHING.group })?.kind, "error");
});

test("the baseline actions, by name, on a sheet with none: refused with the reason, not just 'No baseline'", async () => {
  reset();
  assert.equal(st().sheet.baselines.length, 0, "control: the fixture has no baselines");
  for (const action of ["view.compareBaseline", "schedule.setPrimaryBaseline"]) {
    const r = await run(action, { baseline: "Rev C" });
    assert.match(String(r?.error), /No baseline: Rev C/, action);
    assert.match(String(r?.error), /Take a baseline first/, `${action} does not say why`);
  }
  // …while a real baseline that is merely misnamed gets the plain refusal.
  st().takeBaseline("Contract", "2026-01-05T00:00:00.000Z");
  const r = await run("view.compareBaseline", { baseline: "Rev C" });
  assert.equal(r?.error, "No baseline: Rev C");
});
