import { test } from "node:test";
import assert from "node:assert/strict";
import { describe } from "./resultSentence";
import { conductor } from "../conductor/actions";
import { useSheetStore } from "../store/sheetStore";
import { createScheduleSheet } from "../model/factory";
import { CONSTRAINT_TYPES } from "../model";

/**
 * ⛔ Setting a constraint answers in words — never with the engine's identifier.
 *
 * Found driving every Schedule ▸ Constraints item before 0.6.4 (`tools/probes/sweep-menus.steps.mjs`):
 * "Start no earlier than…" answered "Constraint set: startNoEarlierThan 2026-01-12." — and so did the
 * other five dated constraints. The sentence's label table was keyed by short codes (`snet`, `mfo`…)
 * that `schedule.constraint` never returns, so every lookup missed and the raw value fell through.
 * Only "As soon as possible" and "As late as possible" read properly, because `asap` and `alap` happen
 * to be both. `resultSentence.test.ts` had pinned the sentence with `constraint: "snet"` — a value the
 * action cannot produce — so it passed throughout.
 *
 * ▶ So these tests use what the ACTION returns, every one of the eight, and the refusal for a missing
 * date is held to the same rule: it said "startNoEarlierThan needs a date (YYYY-MM-DD)."
 */

const camel = /[a-z][A-Z]/;

test("⛔ every constraint the action can set is described in words", async () => {
  for (const type of CONSTRAINT_TYPES) {
    // What the action really returns — dispatched, not hand-written.
    useSheetStore.getState().setSheet(createScheduleSheet());
    useSheetStore.getState().addRow();
    const s = useSheetStore.getState();
    s.select(s.sheet.rows[0].id as never, s.selection.columnId);
    const dateless = type === "asap" || type === "alap";
    const r = await conductor.dispatch("schedule.constraint", dateless ? { type } : { type, date: "2026-03-02" });
    assert.ok(r.ok, `${type}: dispatched`);
    const said = describe("schedule.constraint", r.result);
    assert.ok(said && "text" in said, `${type}: a sentence is shown`);
    assert.doesNotMatch(said.text, camel, `${type} reads as "${said.text}"`);
    assert.ok(!said.text.includes(type), `${type} reads as "${said.text}" — the identifier, not words`);
    assert.match(said.text, /^Constraint set: [A-Z][a-z]+( [a-z]+)*( 2026-03-02)?\.$/, `${type} reads as "${said.text}"`);
  }
});

test("⛔ a dated constraint with no date is refused in words", async () => {
  useSheetStore.getState().setSheet(createScheduleSheet());
  useSheetStore.getState().addRow();
  const s = useSheetStore.getState();
  s.select(s.sheet.rows[0].id as never, s.selection.columnId);
  const r = await conductor.dispatch("schedule.constraint", { type: "startNoEarlierThan" });
  const error = String((r as { result?: { error?: string } }).result?.error ?? "");
  assert.match(error, /needs a date/, "the refusal still says what is missing");
  assert.doesNotMatch(error, camel, `the refusal names the identifier: "${error}"`);
  assert.match(error, /^Start no earlier than needs a date/);
});
