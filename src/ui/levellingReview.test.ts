/**
 * Levelling you approve (0.6.6) — the review's state, words and drawing decisions, without a DOM.
 *
 * The claims: ticking and unticking moves recomputes the finish and what is left (the live
 * figures); a re-proposal keeps the person's ticks; the ghost bars are exactly the rows the ticked
 * set moves, and only for the sheet the proposal was made on, ahead of a scenario or a baseline;
 * every fact is in words (a move past float SAYS so, an unresolved run says why); the timeline's
 * sentence speaks of the move, not of a variance; over-allocation is listed in words beside the
 * load chart; and Esc inside the review belongs to it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { proposeLevelling, type LevellingMove, type UnresolvedDay } from "../engine/levelling";
import { comparisonBars } from "../engine/scenarioCompare";
import { forkScenario } from "../model/scenario";
import { createScheduleSheet, appendRow } from "../model/factory";
import { ResourceSchema } from "../model/resource";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import type { Row, Sheet } from "../model";
import { DEFAULT_REVIEW_OPTIONS, ghostOf, reviewGhostFor, useLevellingReviewStore } from "../state/levellingReviewStore";
import { levelParamsOf, moveLine, reviewSummary, unresolvedRuns, runHeading, scopeSentence } from "./levellingReviewModel";
import { escapeBelongsToLevellingReview } from "./escLadder";
import { describeSelection, speakSelection, type SpokenSelection } from "../render/gantt/selectionSpeech";
import { overPeriods, overPeriodWords } from "../render/resourceLoadGeometry";
import { describe } from "./resultSentence";

const mason = ResourceSchema.parse({ id: "res_mason_ui", kind: "person", name: "A. Mason" });

function clashing(): { sheet: Sheet; ids: string[] } {
  const base = createScheduleSheet("Programme");
  const dur = base.columns.find((c) => c.system === "duration")!.id;
  const rows: Row[] = [];
  const ids: string[] = [];
  for (const name of ["Pour slab", "Strip formwork", "Backfill"]) {
    const r = appendRow(rows, { [base.columns[0].id]: name, [dur]: "5d" });
    rows.push(r);
    ids.push(String(r.id));
  }
  return {
    sheet: {
      ...base,
      rows,
      resourcingEnabled: true,
      assignments: Object.fromEntries(ids.map((id) => [id, [AssignmentSchema.parse({ id: newId("assignment"), resourceId: mason.id })]])),
    },
    ids,
  };
}

const review = () => useLevellingReviewStore.getState();

function opened() {
  const { sheet, ids } = clashing();
  review().show({ withinFloatOnly: false });
  const p = proposeLevelling(sheet, sheet.assignments, [mason], { withinFloatOnly: false });
  assert.equal(p.moves.length, 2, "fixture: two moves to tick");
  review().setProposal(p, { sheet, pool: [mason], scenarioId: null });
  return { sheet, ids, p };
}

// ── the live figures ─────────────────────────────────────────────────────────

test("⛔ ticking and unticking recompute the finish and what is left — the figures follow the choices", () => {
  const { p } = opened();
  assert.deepEqual(review().accepted, p.moves.map((m) => m.rowId), "a fresh proposal arrives all ticked");
  assert.equal(review().selection!.projectFinish.deltaWorkingDays, p.projectFinish.deltaWorkingDays);
  assert.deepEqual(review().selection!.remaining, []);

  review().toggle(p.moves[0].rowId);
  const one = review().selection!;
  assert.deepEqual(one.accepted, [p.moves[1].rowId]);
  assert.ok(one.projectFinish.deltaWorkingDays < p.projectFinish.deltaWorkingDays, "unticking a move pulls the finish back");
  assert.ok(one.remaining.length > 0 && one.remaining.every((d) => d.reason === "rejected"), "and leaves its clash, put down to the choice");
  assert.match(reviewSummary(review().proposal, one), /^1 of 2 moves accepted\. Project finish .+ working days later\. \d+ over-allocated days left\.$/);

  review().rejectAll();
  assert.deepEqual(review().accepted, []);
  assert.equal(review().selection!.projectFinish.deltaWorkingDays, 0, "nothing ticked, nothing moves");
  assert.equal(review().ghost, null, "and nothing is drawn");

  review().acceptAll();
  assert.equal(review().accepted.length, 2);
  review().toggle("row_not_a_move");
  assert.equal(review().accepted.length, 2, "a row that is not a move cannot be ticked");
  review().close();
});

test("⛔ a re-proposal keeps the person's ticks for moves still on offer", () => {
  const { sheet, p } = opened();
  review().toggle(p.moves[0].rowId);
  const again = proposeLevelling(sheet, sheet.assignments, [mason], { withinFloatOnly: false });
  review().setProposal(again, { sheet, pool: [mason], scenarioId: null }, true);
  assert.deepEqual(review().accepted, [p.moves[1].rowId], "the unticked move stayed unticked");
  review().setProposal(again, { sheet, pool: [mason], scenarioId: null }, false);
  assert.equal(review().accepted.length, 2, "without keepChoices a proposal arrives all ticked");
  review().close();
});

// ── the ghost bars ───────────────────────────────────────────────────────────

test("⛔ the ghost bars are exactly the rows the ticked set moves, at their proposed dates — and only on the proposal's own sheet", () => {
  const { sheet, p } = opened();
  review().toggle(p.moves[0].rowId);
  const ghost = review().ghost!;
  assert.deepEqual(Object.keys(ghost.rows), [p.moves[1].rowId], "an unticked move draws no ghost");
  assert.equal(ghost.rows[p.moves[1].rowId].start, p.moves[1].after.start);
  assert.equal(reviewGhostFor(review(), sheet), ghost, "drawn on the sheet it was made against");
  assert.equal(reviewGhostFor(review(), { ...sheet }), null, "not on any other — an edit makes it a proposal about a schedule that is gone");
  review().close();
  assert.equal(reviewGhostFor(review(), sheet), null, "and not once the review is closed");
  assert.equal(ghostOf(null), null);
});

test("⛔ comparisonBars: a levelling proposal is what is drawn and said, ahead of a scenario and a baseline", () => {
  const { sheet } = clashing();
  const scn = forkScenario(sheet, { id: "scn_x", name: "Fast", createdAt: "2026-10-20T00:00:00Z" });
  const withScenario = { ...sheet, scenarios: [scn] };
  const ghost = { id: "ghost:levelling", name: "Levelling proposal", takenAt: "", takenBy: "", partial: true, rows: {} };
  const shown = comparisonBars(withScenario, null, "scn_x", ghost);
  assert.equal(shown.baseline, ghost);
  assert.equal(shown.proposal, true);
  assert.equal(shown.comparedTo, "the levelling proposal");
  const without = comparisonBars(withScenario, null, "scn_x", null);
  assert.equal(without.proposal, undefined, "no review open: the scenario, as before");
  assert.equal(without.comparedTo, "scenario “Fast”");
});

// ── words, not colour ────────────────────────────────────────────────────────

const move = (over: Partial<LevellingMove> = {}): LevellingMove => ({
  rowId: "r1",
  name: "Pour slab",
  before: { start: "2026-01-05", finish: "2026-01-09" },
  after: { start: "2026-01-12", finish: "2026-01-16" },
  delayDays: 7,
  delayWorkingDays: 5,
  floatBefore: 2,
  finishImpactDays: 3,
  resolves: { resourceId: "res_mason_ui", resourceName: "A. Mason", date: "2026-01-05", allocated: 200, available: 100 },
  withinFloat: false,
  ...over,
});

test("⛔ a move past its float SAYS so beside the colour, with what it costs the finish; one inside float says it costs nothing", () => {
  const past = moveLine(move(), () => "?");
  assert.equal(past.emphasis, true);
  assert.equal(past.trailing, "5 working days later · past float", "the words carry it, not only the danger colour");
  assert.deepEqual(past.detail, [
    "Starts 2026-01-05 → 2026-01-12; finishes 2026-01-09 → 2026-01-16.",
    "Frees A. Mason on 2026-01-05, booked 200% of 100%.",
    "Past its float (2 days) — on its own this moves the project finish 3 working days later.",
  ]);
  const inside = moveLine(move({ withinFloat: true, floatBefore: 8, finishImpactDays: 0 }), () => "?");
  assert.equal(inside.emphasis, false);
  assert.equal(inside.trailing, "5 working days later");
  assert.equal(inside.detail[2], "Uses 5 of its 8 days of float — the finish does not move.");
});

const day = (date: string, why = "Only “Heavy” needs A. Mason that day…", allocated = 150): UnresolvedDay => ({
  resourceId: "res_mason_ui",
  date,
  allocated,
  available: 100,
  rowIds: ["r1"],
  byRow: { r1: allocated },
  indeterminate: false,
  reason: "alone",
  why,
});

test("⛔ unresolved days are listed as runs, each saying why — consecutive days with one reason are one line", () => {
  const runs = unresolvedRuns([day("2026-01-05"), day("2026-01-06", undefined, 180), day("2026-01-07"), day("2026-01-08", "Something else")]);
  assert.equal(runs.length, 2, "a different reason is a different line");
  assert.deepEqual([runs[0].from, runs[0].to, runs[0].days, runs[0].peak], ["2026-01-05", "2026-01-07", 3, 180]);
  assert.equal(runHeading(runs[0], "A. Mason"), "A. Mason, 2026-01-05 to 2026-01-07 (3 days), up to 180% of 100%");
  assert.equal(runs[1].why, "Something else");
  // A Friday and the Monday after join only when the days between are not working days.
  const split = unresolvedRuns([day("2026-01-09"), day("2026-01-12")]);
  assert.equal(split.length, 2, "without a working-day answer, a gap ends the run");
  const joined = unresolvedRuns([day("2026-01-09"), day("2026-01-12")], () => true);
  assert.equal(joined.length, 1);
});

test("⚠ the summary and the scope say where things stand in words", () => {
  assert.equal(reviewSummary(null, null), "Working out the moves…");
  assert.match(scopeSentence("Recovery"), /^On scenario “Recovery”\. Applying changes the scenario only — the live schedule is not touched\.$/);
  assert.match(scopeSentence(null), /^On the live schedule\. Applying is an ordinary edit/);
});

test("⚠ the review's params send a window only when BOTH ends are given", () => {
  assert.deepEqual(levelParamsOf({ ...DEFAULT_REVIEW_OPTIONS, windowFrom: "2026-01-05" }), { withinFloatOnly: true });
  assert.deepEqual(
    levelParamsOf({ ...DEFAULT_REVIEW_OPTIONS, withinFloatOnly: false, windowFrom: "2026-01-05", windowTo: "2026-01-09", rowIds: ["r1"] }),
    { withinFloatOnly: false, rowIds: ["r1"], windowFrom: "2026-01-05", windowTo: "2026-01-09" },
  );
});

// ── the timeline's sentence ──────────────────────────────────────────────────

const facts = (over: Partial<SpokenSelection>): SpokenSelection => ({
  name: "Pour slab",
  dates: { start: "2026-01-05", finish: "2026-01-09" },
  predecessors: 0,
  successors: 0,
  progressDeviationDays: null,
  baselineFinishDays: 4,
  ...over,
});

test("⛔ with a levelling proposal on the Gantt, the sentence speaks of the MOVE — not a backwards variance, not the baseline", () => {
  const moved = speakSelection(facts({ levellingFinishDays: 5, comparedTo: "the levelling proposal" }));
  assert.match(moved, /levelling would finish it 5 days later/);
  assert.doesNotMatch(moved, /against/, "no variance clause — neither the baseline's nor a backwards one against the proposal");
  assert.doesNotMatch(speakSelection(facts({ levellingFinishDays: null })), /levelling|against/, "a row it leaves alone is silent in the short form");
  assert.match(describeSelection(facts({ levellingFinishDays: null })), /levelling leaves it where it is$/, "and said in the full form");
  assert.match(describeSelection(facts({ levellingFinishDays: 2 })), /levelling would finish it 2 days later$/);
  assert.match(speakSelection(facts({})), /4 days late against baseline/, "the control: with no review, the baseline as before");
});

// ── the load chart, in words ─────────────────────────────────────────────────

const bucket = (start: string, peak: number, over: boolean) => ({
  start,
  end: start,
  peak,
  capacity: 100,
  over,
  overDays: over ? [start] : [],
});

test("⛔ over-allocated periods are listed in words — a weekend between joins them, a loaded day between does not", () => {
  const across = overPeriods([bucket("2026-01-08", 200, true), bucket("2026-01-09", 150, true), bucket("2026-01-10", 0, false), bucket("2026-01-11", 0, false), bucket("2026-01-12", 200, true)]);
  assert.equal(across.length, 1, "Thursday to Monday is one stretch over an empty weekend");
  assert.equal(overPeriodWords(across[0]), "2026-01-08 to 2026-01-12: up to 200% of 100%, 3 days over");
  const apart = overPeriods([bucket("2026-01-05", 200, true), bucket("2026-01-06", 80, false), bucket("2026-01-07", 200, true)]);
  assert.equal(apart.length, 2, "a day with load that is not over separates two clashes");
  assert.equal(overPeriodWords(apart[1]), "2026-01-07: 200% of 100%, 1 day over");
  assert.deepEqual(overPeriods([bucket("2026-01-05", 80, false)]), []);
  const longGap = overPeriods([bucket("2026-01-05", 200, true), bucket("2026-01-06", 0, false), bucket("2026-01-07", 0, false), bucket("2026-01-08", 0, false), bucket("2026-01-09", 200, true)]);
  assert.equal(longGap.length, 2, "three idle periods between are more than a weekend — two stretches");
});

// ── keys and copy ────────────────────────────────────────────────────────────

test("⛔ Esc inside the review belongs to it — the ladder defers, so a dock panel does not close under it", () => {
  const inside = { closest: (sel: string) => (sel === "[data-levelling-review]" ? {} : null) };
  const outside = { closest: () => null };
  assert.equal(escapeBelongsToLevellingReview(inside), true);
  assert.equal(escapeBelongsToLevellingReview(outside), false);
  assert.equal(escapeBelongsToLevellingReview(null), false);
});

test("⛔ a levelling proposal is SAID (never quiet), and an applied one says Undo puts it back", () => {
  const proposed = describe("schedule.levelPropose", { applied: false, moves: [{}, {}], unresolved: [{}], projectFinish: { before: "2026-01-16", after: "2026-01-23", deltaDays: 7, deltaWorkingDays: 5 } });
  assert.equal(proposed?.kind, "message");
  assert.equal(
    proposed && "text" in proposed ? proposed.text : "",
    "Levelling would move 2 tasks. The project finish moves 5 working days later (to 2026-01-23). 1 over-allocated day is left, each with its reason. Nothing has changed — review and apply the moves in Schedule ▸ Level resources….",
  );
  const applied = describe("schedule.levelApply", { applied: true, moves: [{}], unresolved: [], projectFinish: { before: "2026-01-16", after: "2026-01-16", deltaDays: 0, deltaWorkingDays: 0 } });
  assert.equal(applied && "text" in applied ? applied.text : "", "Levelling applied — 1 task moved. The project finish stays at 2026-01-16. Undo puts them all back in one step.");
  assert.deepEqual(describe("schedule.levelReview", { opened: "levelling review" }), { kind: "quiet" });
});

const here = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(here, "LevellingReview.tsx"), "utf8");

test("⚠ the review is a named, non-modal dialog with a polite live summary, and each checkbox is described by its facts", () => {
  assert.match(SOURCE, /role="dialog"\s+aria-modal="false"\s+aria-labelledby=\{titleId\}/);
  assert.match(SOURCE, /role="status"\s+aria-live="polite"\s+aria-atomic="true"/);
  assert.ok(/<ProposalReview [^\n]*idPrefix=\{idPrefix\}/.test(SOURCE), "the moves' details describe their checkboxes");
  assert.match(SOURCE, /rescueFocusSoon\(\(\) => \[opener\.current\]\)/, "closing gives focus back, never to <body>");
  assert.match(readFileSync(join(here, "panels", "ProposalReview.tsx"), "utf8"), /aria-describedby=\{idPrefix && item\.detail\.length > 0 \? `\$\{idPrefix\}-\$\{item\.id\}-detail` : undefined\}/);
});
