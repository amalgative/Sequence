/**
 * `schedule.setDataDate` under §3.1's proposal guard — the first guarded action
 * in the product.
 *
 * ⚠ These dispatch the REAL action through the real conductor rather than
 * calling `proposeDataDate` directly. The pure diff is covered in
 * `engine/proposal.test.ts`; what is covered here is the wiring nobody sees —
 * that the guard actually refuses, and that consent alone does not apply
 * anything. A proposal mechanism whose action quietly applied would pass every
 * test in the other file.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
  return useSheetStore.getState().sheet.schedule.dataDate;
}

const dataDate = () => useSheetStore.getState().sheet.schedule.dataDate;

test("⚠ dispatching without consent is REFUSED, not silently downgraded", () => {
  // plan.md §3.1 — "an agent may propose; only a person accepts". An agent
  // calling this with no consent used to re-forecast the whole programme.
  reset();
  return conductor.dispatch("schedule.setDataDate", { date: "2026-01-20" }).then((r) => {
    assert.equal(r.ok, false);
    assert.match(String(r.ok === false && r.error), /proposal/i);
    assert.notEqual(dataDate(), "2026-01-20", "a refused call still moved the data date");
  });
});

test("⚠ consent alone returns the diff and applies NOTHING", () => {
  // The heart of invariant 4. Consent means "show me", not "do it".
  const before = reset();
  return conductor
    .dispatch("schedule.setDataDate", { date: "2026-01-20" }, { consent: "proposal" })
    .then((r) => {
      assert.equal(r.ok, true);
      const result = r.ok === true && (r.result as { applied: boolean; changes: unknown[] });
      assert.equal(result && result.applied, false);
      assert.ok(result && result.changes.length > 0, "nothing proposed");
      assert.equal(dataDate(), before, "proposing moved the data date");
    });
});

test("apply: true accepts the diff and carries it out", () => {
  reset();
  return conductor
    .dispatch("schedule.setDataDate", { date: "2026-01-20", apply: true }, { consent: "proposal" })
    .then((r) => {
      assert.equal(r.ok, true);
      assert.equal(r.ok === true && (r.result as { applied: boolean }).applied, true);
      assert.equal(dataDate(), "2026-01-20", "an accepted proposal did not apply");
    });
});

test("⚠ apply: true is still refused without consent", () => {
  // Otherwise the guard is a formality any caller can route around by passing
  // one more parameter.
  const before = reset();
  return conductor
    .dispatch("schedule.setDataDate", { date: "2026-01-20", apply: true })
    .then((r) => {
      assert.equal(r.ok, false);
      assert.equal(dataDate(), before, "apply bypassed the guard");
    });
});

test("the action is advertised as guarded, so every surface can see it coming", () => {
  // The palette and the menu both read the guard off the registry to know
  // whether to ask. An action guarded in its handler but not in its manifest
  // would be asked about by nothing.
  const info = conductor.list().find((a) => a.name === "schedule.setDataDate");
  assert.equal(info?.guard, "proposal");
  const tool = conductor.manifest().find((a) => a.name === "schedule.setDataDate");
  assert.equal(tool?.guard, "proposal");
});
