/**
 * The Views panel's last two invariant 9 gaps — column visibility and the
 * freeze count, both reachable by clicking and by nothing else.
 *
 * ⚠ Both actions refuse or clamp rather than doing the destructive thing, and
 * those are the tests that matter: an empty grid and a fully-frozen grid are
 * each indistinguishable from a grid that has stopped working, and neither has
 * a discoverable way back.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

const run = (name: string, params?: unknown) => conductor.dispatch(name, params);
const err = (r: unknown) => String((r as { result?: { error?: string } }).result?.error ?? "");
const sheet = () => useSheetStore.getState().sheet;
const visibleCount = () => sheet().columns.filter((c) => !c.hidden).length;

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
}

test("a column hides and shows by name", async () => {
  reset();
  const before = visibleCount();
  assert.equal(err(await run("view.columnVisible", { column: "Duration", visible: false })), "");
  assert.equal(visibleCount(), before - 1);
  assert.equal(sheet().columns.find((c) => c.name === "Duration")?.hidden, true);

  await run("view.columnVisible", { column: "Duration", visible: true });
  assert.equal(visibleCount(), before);
});

test("⚠ hiding is a COMMIT — it undoes", async () => {
  // Column visibility lives on the sheet and travels with the file, so it is an
  // edit rather than a display preference.
  reset();
  const before = visibleCount();
  await run("view.columnVisible", { column: "Duration", visible: false });
  useSheetStore.getState().undo();
  assert.equal(visibleCount(), before, "hiding a column did not undo");
});

test("⚠ the LAST visible column cannot be hidden", async () => {
  // An empty grid is indistinguishable from one that failed to render, and the
  // way back is through a panel whose point is no longer visible.
  reset();
  for (const c of [...sheet().columns]) {
    if (visibleCount() <= 1) break;
    await run("view.columnVisible", { column: c.id, visible: false });
  }
  assert.equal(visibleCount(), 1);

  const last = sheet().columns.find((c) => !c.hidden)!;
  const r = await run("view.columnVisible", { column: last.id, visible: false });
  assert.match(err(r), /last visible column/);
  assert.equal(visibleCount(), 1, "the last column was hidden anyway");
});

test("an unknown column is refused by name", async () => {
  reset();
  assert.match(err(await run("view.columnVisible", { column: "Nope", visible: false })), /No column/);
});

test("the freeze count applies", async () => {
  reset();
  const r = await run("view.freezeColumns", { count: 2 });
  assert.equal((r as { result: { frozenColumnCount: number } }).result.frozenColumnCount, 2);
  assert.equal(useSheetStore.getState().view.frozenColumnCount, 2);
});

test("⚠ freezing every column is CLAMPED, and the caller is told", async () => {
  // Invariant 8. Freezing everything looks exactly like a grid that has stopped
  // responding to horizontal scroll — so it is clamped, and quietly clamping
  // would leave the caller believing it got what it asked for.
  reset();
  const r = await run("view.freezeColumns", { count: 999 });
  const out = (r as { result: { frozenColumnCount: number; clampedFrom?: number } }).result;
  assert.ok(out.frozenColumnCount < 999);
  assert.equal(out.clampedFrom, 999, "clamped without saying so");
  assert.ok(out.frozenColumnCount <= visibleCount() - 1, "no column left scrollable");
});

test("a count that needs no clamping does not claim it was clamped", async () => {
  // The control for the test above — `clampedFrom` must mean something.
  reset();
  const r = await run("view.freezeColumns", { count: 1 });
  assert.equal((r as { result: { clampedFrom?: number } }).result.clampedFrom, undefined);
});
