import { test } from "node:test";
import assert from "node:assert/strict";
import { describeSelection, speakSelection, type SpokenSelection } from "./selectionSpeech";

const base: SpokenSelection = {
  name: "Acme design",
  dates: { start: "2026-01-05", finish: "2026-01-09" },
  predecessors: 0,
  successors: 0,
  progressDeviationDays: null,
  baselineFinishDays: null,
};

/* -- what was already true, and must stay true ---------------------------- */

test("⚠ the sentence a healthy row already spoke is UNCHANGED", () => {
  // The whole ruling rests on this: adding three subjects must cost nothing on
  // an on-plan programme, or every row gets longer to report that all is well.
  assert.equal(speakSelection(base), "Acme design, 2026-01-05 to 2026-01-09");
});

test("a row the engine could not schedule says so rather than reading an empty range", () => {
  assert.equal(speakSelection({ ...base, dates: null }), "Acme design, not scheduled");
});

/* -- links: always stated, because a count is two words ------------------- */

test("links are counted and pluralised", () => {
  assert.equal(
    speakSelection({ ...base, predecessors: 2, successors: 1 }),
    "Acme design, 2026-01-05 to 2026-01-09, 2 predecessors, 1 successor",
  );
});

test("⚠ zero links say NOTHING — the control for the rule above", () => {
  assert.ok(!speakSelection({ ...base, predecessors: 0 }).includes("predecessor"));
  assert.ok(!speakSelection({ ...base, successors: 0 }).includes("successor"));
});

test("⚠⚠ an UNSCHEDULED row still announces its links — often the reason it is unscheduled", () => {
  assert.equal(
    speakSelection({ ...base, dates: null, predecessors: 2 }),
    "Acme design, not scheduled, 2 predecessors",
  );
});

/* -- progress: notable-only ----------------------------------------------- */

test("behind and ahead are named, not signed — a reader cannot hear a minus", () => {
  assert.ok(speakSelection({ ...base, progressDeviationDays: -3 }).endsWith("3 days behind the data date"));
  assert.ok(speakSelection({ ...base, progressDeviationDays: 2 }).endsWith("2 days ahead of the data date"));
});

test("⚠⚠ a deviation of ZERO is silence, not \"on plan\"", () => {
  assert.equal(speakSelection({ ...base, progressDeviationDays: 0 }), speakSelection(base));
});

test("no data date and a summary both give null, and null is silence", () => {
  assert.equal(speakSelection({ ...base, progressDeviationDays: null }), speakSelection(base));
});

/* -- baseline: notable-only ----------------------------------------------- */

test("late is positive and early is negative, and both are named", () => {
  assert.ok(speakSelection({ ...base, baselineFinishDays: 4 }).endsWith("4 days late against baseline"));
  assert.ok(speakSelection({ ...base, baselineFinishDays: -1 }).endsWith("1 day early against baseline"));
});

test("⚠⚠ on plan and NOT BASELINED both say nothing — the ruling's accepted cost, pinned", () => {
  // This is not an oversight and a future reader must not "fix" it by adding
  // words here. The gap closes with a detail chord, which needs a keymap ruling.
  assert.equal(speakSelection({ ...base, baselineFinishDays: 0 }), speakSelection(base));
  assert.equal(speakSelection({ ...base, baselineFinishDays: null }), speakSelection(base));
});

/* -- everything at once ---------------------------------------------------- */

test("⚠ the order is fixed: identity, dates, links, progress, baseline", () => {
  assert.equal(
    speakSelection({
      name: "Acme design",
      dates: { start: "2026-01-05", finish: "2026-01-09" },
      predecessors: 2,
      successors: 1,
      progressDeviationDays: -3,
      baselineFinishDays: 4,
    }),
    "Acme design, 2026-01-05 to 2026-01-09, 2 predecessors, 1 successor, " +
      "3 days behind the data date, 4 days late against baseline",
  );
});

test("⚠ singulars throughout — one predecessor, one successor, one day, one day", () => {
  assert.equal(
    speakSelection({
      name: "A",
      dates: { start: "2026-01-05", finish: "2026-01-05" },
      predecessors: 1,
      successors: 1,
      progressDeviationDays: -1,
      baselineFinishDays: 1,
    }),
    "A, 2026-01-05 to 2026-01-05, 1 predecessor, 1 successor, " +
      "1 day behind the data date, 1 day late against baseline",
  );
});

/* -- the full description, Alt+Shift+D ------------------------------------ */

/**
 * ⚠⚠ **THE PROPERTY THAT DEFINES THE CHORD, ASSERTED RATHER THAN DESCRIBED.**
 * The short form earns its brevity by staying silent; the chord earns its
 * existence by never being silent. **Every case where `speakSelection` omits a
 * subject, `describeSelection` must state it** — otherwise the ruling's accepted
 * cost is not actually paid off and the chord is decoration.
 */
const SILENT_CASES: { what: string; row: Partial<SpokenSelection>; mustSay: string }[] = [
  { what: "no predecessors", row: { predecessors: 0 }, mustSay: "no predecessors" },
  { what: "no successors", row: { successors: 0 }, mustSay: "no successors" },
  { what: "progress not measured", row: { progressDeviationDays: null }, mustSay: "progress not measured" },
  { what: "progress on plan", row: { progressDeviationDays: 0 }, mustSay: "on plan against the data date" },
  { what: "not baselined", row: { baselineFinishDays: null }, mustSay: "not baselined" },
  { what: "baseline on plan", row: { baselineFinishDays: 0 }, mustSay: "on plan against baseline" },
];

for (const { what, row, mustSay } of SILENT_CASES) {
  test(`⚠⚠ the short form is silent about "${what}" and the chord says it`, () => {
    const s = { ...base, ...row };
    const short = speakSelection(s);
    const full = describeSelection(s);
    // The pair IS the assertion. Either half alone proves nothing: a chord that
    // says everything is trivially "not silent", and a short form that says
    // nothing is trivially brief.
    assert.ok(!short.includes(mustSay), `the short form already says "${mustSay}" — the ruling changed`);
    assert.ok(full.includes(mustSay), `the chord does not say "${mustSay}" — a silence went unpaid`);
  });
}

test("⚠⚠ the two forms AGREE wherever the short one speaks at all", () => {
  // Drift between them is the failure this module's shape exists to prevent, so
  // every clause the short form emits must appear verbatim in the full one.
  const loud: SpokenSelection = {
    name: "Acme design",
    dates: { start: "2026-01-05", finish: "2026-01-09" },
    predecessors: 2,
    successors: 1,
    progressDeviationDays: -3,
    baselineFinishDays: 4,
  };
  assert.equal(speakSelection(loud), describeSelection(loud));
});

test("the full description states all four subjects on an unremarkable row", () => {
  assert.equal(
    describeSelection(base),
    "Acme design, 2026-01-05 to 2026-01-09, no predecessors, no successors, " +
      "progress not measured, not baselined",
  );
});

/* -- 0.6.5: a recurring task, and a scenario on the Gantt ------------------ */

test("⛔ a recurring task's row SAYS it repeats — the Gantt draws marks there, not a bar", () => {
  const rec = { ...base, name: "Site meeting", repeats: "Weekly on Monday, from 2026-01-05, 10 times, 1 day each" };
  assert.equal(
    speakSelection(rec),
    "Site meeting, 2026-01-05 to 2026-01-09, repeats weekly on Monday, from 2026-01-05, 10 times, 1 day each",
  );
  assert.ok(describeSelection(rec).includes("repeats weekly on Monday"), "the full description says it too");
});

test("⚠ a row that does not repeat says nothing about repeating — the sentence a healthy row spoke is unchanged", () => {
  assert.equal(speakSelection({ ...base, repeats: null }), speakSelection(base));
  assert.equal(describeSelection({ ...base, repeats: null }), describeSelection(base));
});

test("⛔ against a scenario on the Gantt, the variance names the SCENARIO, not the baseline", () => {
  const vsScenario = { ...base, baselineFinishDays: 3, comparedTo: "scenario “As planned”" };
  assert.ok(speakSelection(vsScenario).endsWith("3 days late against scenario “As planned”"), speakSelection(vsScenario));
  assert.ok(!speakSelection(vsScenario).includes("baseline"), "says nothing of a baseline that is not drawn");
  const onPlan = describeSelection({ ...vsScenario, baselineFinishDays: 0 });
  assert.ok(onPlan.endsWith("on plan against scenario “As planned”"), onPlan);
  const late = describeSelection(vsScenario);
  assert.ok(late.endsWith("3 days late against scenario “As planned”"), late);
});

test("⚠ a task the scenario does not have is \"not in\" it — not \"not baselined\"", () => {
  const s = describeSelection({ ...base, baselineFinishDays: null, comparedTo: "scenario “As planned”" });
  assert.ok(s.endsWith("not in scenario “As planned”"), s);
  assert.ok(describeSelection(base).endsWith("not baselined"), "control: with no scenario, the baseline wording stands");
});

test("⚠ an unscheduled row is described too — not scheduled is a description, not a refusal", () => {
  assert.equal(
    describeSelection({ ...base, dates: null, predecessors: 1 }),
    "Acme design, not scheduled, 1 predecessor, no successors, progress not measured, not baselined",
  );
});
