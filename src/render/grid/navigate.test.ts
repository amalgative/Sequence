/**
 * §3.1's *"Jump to edge of data"* and the page step.
 *
 * ⚠ These exist as pure functions precisely so they can be tested: `Grid.tsx`
 * cannot be unit-tested and the harness cannot drive the grid's keys, so a rule
 * left in the switch is a rule nothing checks.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { edgeIndex, pageRows, tabStep } from "./navigate";

/** `#` is filled, `.` is empty — the column read downwards. */
const of = (map: string) => (i: number) => map[i] === "#";
const max = (map: string) => map.length - 1;

test("⚠⚠ inside a filled run, it stops at the LAST filled cell of the block", () => {
  //        0123456789
  const m = "###...###.";
  assert.equal(edgeIndex(0, 1, max(m), of(m)), 2, "did not stop at the end of the first block");
  assert.equal(edgeIndex(1, 1, max(m), of(m)), 2);
});

test("⚠ from the edge of a run, it SKIPS the gap to the next filled cell", () => {
  //        0123456789
  const m = "###...###.";
  // At 2 the next cell is empty, so the gap is skipped rather than crossed one
  // cell at a time — the behaviour that makes the key worth pressing.
  assert.equal(edgeIndex(2, 1, max(m), of(m)), 6);
});

test("⚠ from an empty cell it lands on the next filled one", () => {
  const m = "###...###.";
  assert.equal(edgeIndex(3, 1, max(m), of(m)), 6);
  assert.equal(edgeIndex(4, 1, max(m), of(m)), 6);
});

test("⚠ with nothing filled beyond the gap, it goes to the sheet's edge", () => {
  const m = "###.......";
  assert.equal(edgeIndex(2, 1, max(m), of(m)), 9, "did not reach the last row");
  const n = ".......###";
  assert.equal(edgeIndex(9, -1, max(n), of(n)), 7, "upward run stopped in the wrong place");
});

test("⚠⚠ already at the border, it does NOT wrap", () => {
  // A navigation key that wraps loses the reader's place, and no spreadsheet
  // does it. ⚠ Both ends, because a one-sided guard passes on the other.
  const m = "###...###.";
  assert.equal(edgeIndex(0, -1, max(m), of(m)), 0);
  assert.equal(edgeIndex(9, 1, max(m), of(m)), 9);
});

test("⚠ it runs upward exactly as it runs downward", () => {
  //        0123456789
  const m = "###...###.";
  assert.equal(edgeIndex(8, -1, max(m), of(m)), 6, "did not stop at the top of its own block");
  assert.equal(edgeIndex(6, -1, max(m), of(m)), 2, "did not skip the gap upward");
});

test("⚠ an entirely empty column goes to the far edge, not nowhere", () => {
  const m = "..........";
  assert.equal(edgeIndex(0, 1, max(m), of(m)), 9);
  assert.equal(edgeIndex(9, -1, max(m), of(m)), 0);
});

test("⚠⚠ a page keeps ONE row of overlap, and is never zero", () => {
  // The line you were reading stays on screen — what every spreadsheet does.
  assert.equal(pageRows(400, 26), Math.floor(400 / 26) - 1);
  // ⚠ A pane dragged almost shut is legal (§6.2's divider goes to either
  // extreme), and a key that does nothing reads as broken rather than bounded.
  assert.equal(pageRows(10, 26), 1);
  assert.equal(pageRows(0, 26), 1);
  assert.equal(pageRows(400, 0), 1, "a zero row height must not divide");
  assert.equal(pageRows(Number.NaN, 26), 1);
});

test("⚠⚠ the grid actually READS the mod key on the arrows — the regression that hid for months", async () => {
  /**
   * ⚠⚠ **A SOURCE assertion, because nothing else can catch this.** The rules
   * above are pure and tested; the WIRING is in `Grid.tsx`, which cannot be
   * unit-tested and whose keys the harness cannot drive. And the register's own
   * guard does not help: it greps for `case "ArrowDown"`, which survives the
   * modifier being dropped.
   *
   * ⚠ Found by breaking it: removing `mod ?` from the arrow cases failed NO
   * test, so `Ctrl`/`Cmd`+arrow could silently go back to moving one cell —
   * **reporting success while doing the wrong thing**, which is the state it was
   * in until 2026-08-22 and worse than a dead key.
   *
   * ⚠ All four arrows, because a modifier dropped on one axis is exactly the
   * half-fix a single assertion would pass.
   */
  const { readFileSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const grid = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "Grid.tsx"), "utf8");

  /**
   * ⚠⚠ `PageUp`/`PageDown` guard on `!mod` for the MIRROR reason, and the commit
   * that added them got it wrong: `keymap.md` gives Ctrl/Cmd+PgDn/PgUp as
   * "next / previous saved view", which is UNWIRED and must therefore do
   * NOTHING. Unguarded it paged the grid — a silently ignored modifier
   * introduced by the change that removed four of them.
   */
  for (const key of ["PageUp", "PageDown"] as const) {
    assert.match(
      grid,
      new RegExp(`case "${key}":\\s*\\n\\s*if \\(mod\\) break;`),
      `${key} no longer refuses the mod key — Ctrl/Cmd+${key} pages the grid instead of doing nothing`,
    );
  }

  for (const [key, call] of [
    ["ArrowDown", "edge(1, 0)"],
    ["ArrowUp", "edge(-1, 0)"],
    ["ArrowRight", "edge(1, 1)"],
    ["ArrowLeft", "edge(1, -1)"],
  ] as const) {
    const branch = new RegExp(`case "${key}":\\s*\\n\\s*return mod \\? ${call.replace(/[()]/g, "\\$&")}`);
    assert.match(
      grid,
      branch,
      `${key} no longer reads the mod key — Ctrl/Cmd+arrow moves one cell again instead of jumping to the edge`,
    );
  }
});

test("⚠⚠ Esc COLLAPSES the rectangle rather than selecting nothing", async () => {
  /**
   * §3.1's "Clear selection", ruled 2026-08-22: a selection IS a rectangle
   * ("Shift extends the rectangle; without it the anchor resets"), so dropping
   * the extension is what clearing means. Something stays selected.
   *
   * ⚠⚠ The literal reading was rejected on cost: `select(null, null)` is typed
   * for it and NOTHING in the product calls it, so `edge()` and the other 60
   * users of `rowIndex` would index `rows[-1]` on the next keypress.
   *
   * ⚠ A SOURCE assertion for the wiring — `Grid.tsx` cannot be unit-tested —
   * plus the store behaviour below, which is the half that can be run. ⚠ The
   * case previously read `case "Escape": return;`, so matching the case label
   * alone would have passed on the no-op.
   */
  const { readFileSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const grid = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "Grid.tsx"), "utf8");
  assert.match(
    grid,
    /case "Escape":[\s\S]{0,320}?store\.select\(row\.id, col\.id\)/,
    "Esc no longer collapses the selection — it is a silent no-op again",
  );

  // The behaviour the wiring depends on: `select` resets the anchor, which is
  // what makes "collapse" a one-liner and not a new store method.
  const { useSheetStore } = await import("../../store/sheetStore");
  useSheetStore.getState().newSheet();
  for (let i = 0; i < 3; i++) useSheetStore.getState().addRow();
  const s = useSheetStore.getState();
  const rows = s.sheet.rows;
  const cols = s.sheet.columns;
  s.select(rows[0].id, cols[0].id);
  s.extendSelection(rows[2].id, cols[1].id);
  const spread = useSheetStore.getState().selection;
  assert.notEqual(spread.anchorRowId, spread.rowId, "the fixture never extended — the assertion below is vacuous");

  useSheetStore.getState().select(rows[2].id, cols[1].id);
  const after = useSheetStore.getState().selection;
  assert.equal(after.anchorRowId, after.rowId, "select did not collapse the rectangle");
  assert.equal(after.anchorColumnId, after.columnId);
  assert.ok(after.rowId, "the selection was emptied — the rejected reading");
});

// ---------------------------------------------------------------------------
// `edgeIndex`'s RANGE — sweep twenty.
//
// ⛔⛔ `inRange` is `i >= 0 && i <= max`, and weakening the `<=` to `<` survived:
// **the last row of the sheet becomes unreachable by keyboard.** Every test above
// navigates within the sheet or checks that it does not wrap; none of them lands
// ON `max`, so the index that decides whether the final row exists was untested.
// ⚠ `max` is INCLUSIVE — it is the last valid index, not a count.
// ---------------------------------------------------------------------------

test("⛔⛔ the LAST row is reachable — `max` is a valid index, not a fence", () => {
  // ⚠ One step from the second-to-last row onto the last. Weakened to `<`, the
  // first guard refuses the move and the caret simply stops one row short, on
  // every sheet, for ever.
  assert.equal(edgeIndex(4, 1, 5, () => false), 5, "stepping onto the last row was refused");
});

test("⛔⛔ a filled run that reaches the last row STOPS ON IT, not before it", () => {
  // ⚠ The other route through `inRange`, inside the run-walking loop. With every
  // cell filled, Ctrl+Down runs to the end of the block — which is the last row.
  assert.equal(edgeIndex(0, 1, 5, () => true), 5, "the run stopped one row short of the sheet's end");
});

test("⚠ and the same at the TOP — index 0 is reachable, so the bound is not one-sided", () => {
  assert.equal(edgeIndex(1, -1, 5, () => false), 0, "stepping onto the first row was refused");
  assert.equal(edgeIndex(5, -1, 5, () => true), 0, "the upward run stopped one row short of the top");
});

test("⛔ Tab on the LAST column lets focus LEAVE the grid — it was a keyboard trap", () => {
  assert.equal(tabStep(4, 5, false), null, "Tab on the last of five columns must go through");
  assert.equal(tabStep(0, 1, false), null, "a one-column grid: Tab leaves at once");
});

test("⛔ Shift+Tab on the FIRST column goes back out of the grid", () => {
  assert.equal(tabStep(0, 5, true), null);
  assert.equal(tabStep(0, 1, true), null);
});

test("⛔ the grid ASKS tabStep, and lets the key through BEFORE it would swallow it", () => {
  const src = readFileSync(fileURLToPath(new URL("./Grid.tsx", import.meta.url)), "utf8");
  const at = src.indexOf('case "Tab": {');
  assert.ok(at >= 0, "Grid.tsx no longer has the Tab case this pins");
  const body = src.slice(at, src.indexOf("}", src.indexOf("return store.select", at)));
  const ask = body.indexOf("tabStep(colIndex, columns.length, e.shiftKey)");
  const through = body.indexOf("if (step === null");
  const swallow = body.indexOf("e.preventDefault()");
  assert.ok(ask >= 0 && through > ask && swallow > through, `the Tab case must ask, then return, then preventDefault:\n${body}`);
  assert.ok(!/move\(0,/.test(body), "Tab must not go through the arrows' shared step — Shift would extend the selection");
});

test("⚠ inside the row, Tab moves one cell right and Shift+Tab one cell left — never more, never the other way", () => {
  assert.equal(tabStep(0, 5, false), 1);
  assert.equal(tabStep(3, 5, false), 1, "the column before the last still moves, it does not leave early");
  assert.equal(tabStep(4, 5, true), -1);
  assert.equal(tabStep(1, 5, true), -1, "the second column still moves back, it does not leave early");
});
