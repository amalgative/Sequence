import { test } from "node:test";
import assert from "node:assert/strict";
import { confirmApply, webApplyQuestion } from "./webApply";

/**
 * ⛔ The owner allowed levelling apply and scenario merge on the web BEHIND CONFIRMATION
 * (2026-09-23). The confirmation is the whole of the ruling, so these pin that the
 * question is asked on the web, that a "no" stops it, and that the desktop is not asked.
 */

test("⛔ on the web the person is asked, and a no stops the apply", () => {
  const asked: string[] = [];
  const no = confirmApply("levelling", 3, { web: true, confirm: (m) => (asked.push(m), false) });
  assert.equal(no, false, "a declined confirmation still applied");
  assert.equal(asked.length, 1, "the web applied without asking");
  assert.equal(confirmApply("merge", 1, { web: true, confirm: () => true }), true, "a yes did not apply");
});

test("⚠ the desktop is not asked — its review list is the confirmation it always had", () => {
  let asked = false;
  assert.equal(confirmApply("merge", 2, { web: false, confirm: () => ((asked = true), false) }), true);
  assert.equal(asked, false);
});

test("⚠ the question says what is web-only true: nothing is kept until it is saved", () => {
  assert.equal(
    webApplyQuestion("levelling", 1),
    "Apply 1 move from the levelling proposal? It changes the schedule in this browser as one step you can undo. Save afterwards to keep it.",
  );
  assert.match(webApplyQuestion("merge", 4), /^Merge 4 rows back into the live schedule\?/);
});
