/**
 * The data-date proposal's screen mapping.
 *
 * ⚠ The assertion that matters most is `isDateProposal` REFUSING a levelling
 * result. Both actions return `engine/proposal.ts`'s family, both are guarded,
 * and `ActionResult` picks the renderer by narrowing an `unknown` — so a guard
 * loose enough to catch both would put an "accept the data date" button under a
 * levelling diff. That is a wrong-button bug no type can catch, because the
 * value crosses `dispatch` as `unknown`.
 *
 * ⚠ Built on a REAL proposal from the demo programme rather than a hand-written
 * fixture, so a change to `DateProposal`'s shape fails here instead of leaving
 * the fixture agreeing with nothing.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../../model/factory";
import { proposeDataDate } from "../../engine/proposal";
import {
  dataDateAppliedNote,
  dataDateCaveat,
  dataDateItems,
  dataDateSummary,
  isDateProposal,
  signedDays,
  type DataDateResult,
} from "./dataDateProposalModel";

/** What the action hands back: the proposal, plus the flag it merges in. */
const result = (date: string, applied = false): DataDateResult => ({
  applied,
  ...proposeDataDate(demoSheet(), date),
});

/** The demo programme starts 2026-01-05 and finishes 2026-02-03. */
const moved = () => result("2026-03-01");

test("⚠ the demo programme really does move — the fixture is not vacuous", () => {
  const p = moved();
  assert.equal(p.blocked, undefined);
  assert.ok(p.changes.length > 0, "no row moved, so every mapping test below would pass trivially");
  assert.notEqual(p.projectFinish.before, p.projectFinish.after);
});

test("⚠⚠ isDateProposal REFUSES a levelling proposal — the wrong-button case", () => {
  // `schedule.level`'s shape: the same family, without §4.7's `change.dataDate`.
  const levelling = {
    applied: false,
    moves: [{ rowId: "row_1", from: "2026-01-05", to: "2026-01-12" }],
    changes: [],
    projectFinish: { before: "2026-02-03", after: "2026-02-10", deltaDays: 7 },
  };
  assert.equal(isDateProposal(levelling), false);
});

test("a real setDataDate result narrows", () => {
  assert.equal(isDateProposal(moved()), true);
});

test("⚠ a BLOCKED proposal still narrows — the reason has to reach the screen", () => {
  // Falling through to raw JSON would be the dead-control failure again, in the
  // one case where the user most needs a sentence rather than a diff.
  const blocked: DataDateResult = {
    change: { dataDate: "2026-03-01" },
    changes: [],
    unchangedCount: 0,
    projectFinish: { before: "", after: "", deltaDays: 0 },
    blocked: "The logic contains a cycle.",
  };
  assert.equal(isDateProposal(blocked), true);
});

test("non-objects and near-misses do not narrow", () => {
  assert.equal(isDateProposal(null), false);
  assert.equal(isDateProposal("2026-03-01"), false);
  assert.equal(isDateProposal({ change: { dataDate: 7 }, changes: [], projectFinish: {} }), false);
  assert.equal(isDateProposal({ change: { dataDate: "x" }, projectFinish: {} }), false);
});

test("signedDays keeps the sign — later and earlier read differently", () => {
  assert.equal(signedDays(7), "+7d");
  assert.equal(signedDays(-3), "-3d");
  assert.equal(signedDays(0), "0d");
});

test("⚠ items preserve the engine's largest-movement-first order", () => {
  const p = moved();
  const items = dataDateItems(p);
  assert.equal(items.length, p.changes.length);
  assert.deepEqual(
    items.map((i) => i.id),
    p.changes.map((c) => c.rowId),
  );
  // Every row is named and dated — a diff readable without a second lookup.
  for (const item of items) {
    assert.ok(item.label.length > 0);
    assert.equal(item.detail.length, 2);
    assert.match(String(item.detail[0]), /^start \d{4}-\d{2}-\d{2} → \d{4}-\d{2}-\d{2}$/);
    assert.match(String(item.detail[1]), /^finish \d{4}-\d{2}-\d{2} → \d{4}-\d{2}-\d{2}$/);
    assert.match(item.trailing ?? "", /^[+-]?\d+d$/);
  }
});

test("⚠ nothing is selectable — items carry no pre-accepted state", () => {
  // All-or-nothing: the movements are a consequence of the date. If this ever
  // grows an `accepted` notion, the caveat below stops being true.
  for (const item of dataDateItems(moved())) {
    assert.equal(item.emphasis, undefined);
  }
});

test("the summary leads with the project finish when it moves", () => {
  const p = moved();
  const s = dataDateSummary(p);
  assert.match(s, /rows move, \d+ unchanged\./);
  assert.ok(s.includes(p.projectFinish.before) && s.includes(p.projectFinish.after));
  assert.ok(s.includes(signedDays(p.projectFinish.deltaDays)));
});

test("⚠ a finish that does not move says so rather than printing (0d)", () => {
  const p: DataDateResult = {
    change: { dataDate: "2026-01-05" },
    changes: [],
    unchangedCount: 8,
    projectFinish: { before: "2026-02-03", after: "2026-02-03", deltaDays: 0 },
  };
  assert.match(dataDateSummary(p), /Project finish unchanged at 2026-02-03\./);
});

test("⚠⚠ with no row moving, the caveat still says the data date changes", () => {
  // Otherwise an empty list plus a live Accept button reads as a no-op, and the
  // user declines a change that moves earned value and every DCMA check.
  const p: DataDateResult = {
    change: { dataDate: "2026-01-05" },
    changes: [],
    unchangedCount: 8,
    projectFinish: { before: "2026-02-03", after: "2026-02-03", deltaDays: 0 },
  };
  const c = dataDateCaveat(p);
  assert.match(c, /No row moves/);
  assert.match(c, /earned value/);
  // And the all-or-nothing rule survives in both branches.
  assert.match(c, /all-or-nothing/);
  assert.match(dataDateCaveat(moved()), /all-or-nothing/);
});

test("the applied note names the date and the resulting finish", () => {
  const p = moved();
  const note = dataDateAppliedNote(p);
  assert.ok(note.includes("2026-03-01"));
  assert.ok(note.includes(p.projectFinish.after));
});

test("⚠ singular and plural — a one-row diff does not read '1 rows'", () => {
  const one: DataDateResult = {
    change: { dataDate: "2026-03-01" },
    changes: [
      {
        rowId: "r1",
        name: "Only row",
        before: { start: "2026-01-05", finish: "2026-01-06" },
        after: { start: "2026-03-01", finish: "2026-03-02" },
        finishDeltaDays: 55,
      },
    ],
    unchangedCount: 0,
    projectFinish: { before: "2026-01-06", after: "2026-03-02", deltaDays: 55 },
  };
  assert.match(dataDateSummary(one), /^1 row move,/);
  assert.match(dataDateAppliedNote(one), /1 row moved/);
});

/* ── the whole sentence, not a fragment of it ──────────────────────────────── */

/**
 * ⛔⛔ **THE TESTS ABOVE MATCH FRAGMENTS, AND FRAGMENTS LEAVE THE JOINS UNGUARDED.**
 * `tools/formatter-audit.mjs` flagged all three of these as asserted only LOOSELY. Each existing
 * assertion is a `match` on the part that carries meaning — `/all-or-nothing/`, `/^1 row move,/`,
 * `/Project finish unchanged at/` — so **the wording BETWEEN the checked fragments is unpinned**,
 * as is the order they appear in and any sentence quietly added or lost between two of them.
 *
 * ⚠⚠ **THIS IS CONSENT PROSE.** §4.7's data date is what progress, variance and earned value are
 * all stated as of, and this caveat is the sentence a person reads before agreeing to move it. The
 * repository already records a prompt that shipped wrong for the length of a session because only
 * a fragment was checked (`io/fidelity.ts`'s "1 events", a unit word). ▶▶ **Both branches are
 * pinned whole, because the branch with no rows moving is the one whose wording does the work** —
 * an empty list beside a live Accept button reads as a no-op unless the sentence says otherwise.
 *
 * ⚠ These are pure functions of their input, so there is nothing to inject and nothing to make
 * deterministic — unlike the exporters' goldens, which need a clock.
 */

const CAVEAT_BASE =
  "Accepting moves the data date for the whole schedule and re-forecasts every in-progress " +
  "row's remainder. It is all-or-nothing: the row movements are a consequence of the date, " +
  "not choices to accept individually.";

/** ⚠ The no-rows-move case, shared by the three assertions below so they describe ONE screen. */
const stillResult = (): DataDateResult => ({
  change: { dataDate: "2026-01-05" },
  changes: [],
  unchangedCount: 8,
  projectFinish: { before: "2026-02-03", after: "2026-02-03", deltaDays: 0 },
});

test("⛔⛔ the data-date proposal's three sentences are pinned WHOLE — rows moving", () => {
  const p = moved();
  assert.equal(
    dataDateSummary(p),
    "8 rows move, 0 unchanged. Project finish 2026-02-03 → 2026-03-31 (+56d).",
  );
  assert.equal(dataDateCaveat(p), CAVEAT_BASE);
  assert.equal(
    dataDateAppliedNote(p),
    "Data date set to 2026-03-01. 8 rows moved; project finish 2026-03-31.",
  );
});

test("⛔⛔ and pinned WHOLE in the branch where NO row moves — the wording that does the work", () => {
  const p = stillResult();
  assert.equal(dataDateSummary(p), "0 rows move, 8 unchanged. Project finish unchanged at 2026-02-03.");
  assert.equal(
    dataDateCaveat(p),
    CAVEAT_BASE +
      " No row moves, but the data date itself still changes — progress, variance and earned " +
      "value are all stated as of it.",
  );
  assert.equal(
    dataDateAppliedNote(p),
    "Data date set to 2026-01-05. 0 rows moved; project finish 2026-02-03.",
  );
});
