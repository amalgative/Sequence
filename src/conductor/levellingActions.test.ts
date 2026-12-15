/**
 * Levelling you approve (0.6.6) — the conductor half: propose, apply, review, and the old verb.
 *
 * The claims: `schedule.levelPropose` is a read that changes nothing (not even the undo stack) and
 * previews a subset; `schedule.levelApply` is guarded, applies exactly the accepted moves as ONE undo
 * step, and refuses moves that are not the ones reviewed (`basis`); inside a scenario edit both act
 * on the scenario and the live schedule is untouched; `schedule.levelReview` opens the review with
 * "this person" or "the selected tasks"; and `schedule.level` still works as it did.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { liveSheet, useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useLevellingReviewStore } from "../state/levellingReviewStore";
import { createScheduleSheet, appendRow } from "../model/factory";
import { ResourceSchema } from "../model/resource";
import { AssignmentSchema } from "../model/assignment";
import { forkScenario } from "../model/scenario";
import { newId } from "../model/ids";
import type { Row, Sheet } from "../model";

const store = () => useSheetStore.getState();
const CONSENT = { consent: "proposal" } as const;
const SCN = "scn_levelling0000000000000001";

type Move = { rowId: string; after: { start: string } };
type Proposal = { applied: boolean; moves: Move[]; basis: string; scope: string; error?: string; selection?: { accepted: string[]; projectFinish: { deltaWorkingDays: number } }; projectFinish: { deltaWorkingDays: number } };

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String(r.error)}`);
  return r.result as T;
};

/** Three five-day tasks on one person — two must give. */
function clashing(withScenario = false) {
  const base = createScheduleSheet("Programme");
  const col = (s: string) => base.columns.find((c) => c.system === s)!.id as string;
  const rows: Row[] = [];
  const ids: string[] = [];
  for (const name of ["Pour slab", "Strip formwork", "Backfill"]) {
    const r = appendRow(rows, { [base.columns[0].id]: name, [col("duration")]: "5d" });
    rows.push(r);
    ids.push(String(r.id));
  }
  const mason = ResourceSchema.parse({ id: "res_mason_lv", kind: "person", name: "A. Mason" });
  useResourcePoolStore.setState({ pool: [mason] });
  const sheet: Sheet = {
    ...base,
    rows,
    resourcingEnabled: true,
    assignments: Object.fromEntries(ids.map((id) => [id, [AssignmentSchema.parse({ id: newId("assignment"), resourceId: mason.id })]])),
  };
  store().setSheet(withScenario ? { ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-20T00:00:00Z" })] } : sheet);
  return { ids, col: { constraint: col("constraint"), constraintDate: col("constraintDate") }, mason };
}

test("⛔ levelPropose is a READ: no guard, nothing written, not even an undo entry — and it previews a subset", async () => {
  clashing();
  const def = conductor.list().find((a) => a.name === "schedule.levelPropose")!;
  assert.equal(def.kind, "read");
  assert.equal(def.guard, "none", "a proposal moves nothing, so it asks no consent");
  const before = store().sheet;
  const pastBefore = store().past.length;

  const p = ok<Proposal>(await conductor.dispatch("schedule.levelPropose", { withinFloatOnly: false }));
  assert.equal(p.applied, false);
  assert.equal(p.moves.length, 2, "fixture: two moves to choose between");
  assert.equal(p.scope, "the live schedule");
  assert.equal(store().sheet, before, "the sheet object did not change");
  assert.equal(store().past.length, pastBefore, "and nothing went on the undo stack");

  const one = ok<Proposal>(await conductor.dispatch("schedule.levelPropose", { withinFloatOnly: false, accept: [p.moves[1].rowId] }));
  assert.deepEqual(one.selection?.accepted, [p.moves[1].rowId], "the preview is of exactly the moves given");
  assert.ok(one.selection!.projectFinish.deltaWorkingDays < p.projectFinish.deltaWorkingDays, "and its finish is that subset's");
  assert.equal(store().sheet, before, "a preview writes nothing either");
});

test("⛔ levelApply: guarded, exactly the accepted moves, ONE undo step that puts every one back", async () => {
  const f = clashing();
  const p = ok<Proposal>(await conductor.dispatch("schedule.levelPropose", { withinFloatOnly: false }));
  const take = p.moves[0];
  const leave = p.moves[1];

  const refused = await conductor.dispatch("schedule.levelApply", { withinFloatOnly: false, accept: [take.rowId], basis: p.basis });
  assert.equal(refused.ok, false, "applying without consent reached the handler");

  const before = store().sheet;
  const pastBefore = store().past.length;
  const r = ok<{ applied: boolean; moves: Move[] }>(
    await conductor.dispatch("schedule.levelApply", { withinFloatOnly: false, accept: [take.rowId], basis: p.basis }, CONSENT),
  );
  assert.equal(r.applied, true);
  assert.deepEqual(r.moves.map((m) => m.rowId), [take.rowId], "reports what was accepted, not what was proposed");
  const row = (id: string) => store().sheet.rows.find((x) => String(x.id) === id)!;
  assert.equal(row(take.rowId).cells[f.col.constraint], "startNoEarlierThan");
  assert.equal(row(take.rowId).cells[f.col.constraintDate], take.after.start, "on the date that was reviewed");
  assert.equal(row(leave.rowId).cells[f.col.constraint] ?? null, before.rows.find((x) => String(x.id) === leave.rowId)!.cells[f.col.constraint] ?? null, "the rejected move left its row alone");
  assert.equal(store().past.length, pastBefore + 1, "ONE undo step");

  store().undo();
  assert.equal(JSON.stringify(store().sheet.rows), JSON.stringify(before.rows), "one Undo puts the schedule back exactly");
});

test("⛔ levelApply: SEVERAL accepted moves are still ONE undo step — one Undo takes every one of them back", async () => {
  const f = clashing();
  const p = ok<Proposal>(await conductor.dispatch("schedule.levelPropose", { withinFloatOnly: false }));
  assert.equal(p.moves.length, 2, "fixture: two moves, so one step for both is a real claim");
  const before = store().sheet;
  const pastBefore = store().past.length;
  const r = ok<{ applied: boolean }>(
    await conductor.dispatch("schedule.levelApply", { withinFloatOnly: false, accept: p.moves.map((m) => m.rowId), basis: p.basis }, CONSENT),
  );
  assert.equal(r.applied, true);
  for (const m of p.moves) {
    assert.equal(store().sheet.rows.find((x) => String(x.id) === m.rowId)!.cells[f.col.constraintDate], m.after.start, "every accepted move landed");
  }
  assert.equal(store().past.length, pastBefore + 1, "two moves, ONE undo step");
  store().undo();
  assert.equal(JSON.stringify(store().sheet.rows), JSON.stringify(before.rows), "and one Undo takes both back");
});

test("⛔ levelApply refuses moves that are not the ones reviewed — a changed schedule, or a row the proposal never offered", async () => {
  const f = clashing();
  const p = ok<Proposal>(await conductor.dispatch("schedule.levelPropose", { withinFloatOnly: false }));
  // The schedule changes under the review: a task gets longer, so the moves are different.
  const durCol = store().sheet.columns.find((c) => c.system === "duration")!.id;
  store().setCell(f.ids[0] as never, durCol, "8d");
  const changed = store().sheet;

  const stale = ok<{ applied: boolean; error?: string }>(
    await conductor.dispatch("schedule.levelApply", { withinFloatOnly: false, accept: [p.moves[0].rowId], basis: p.basis }, CONSENT),
  );
  assert.equal(stale.applied, false);
  assert.match(String(stale.error), /changed since that proposal was made/);
  assert.equal(store().sheet, changed, "nothing was applied");

  const fresh = ok<Proposal>(await conductor.dispatch("schedule.levelPropose", { withinFloatOnly: false }));
  const notAMove = "row_never_offered";
  assert.ok(!fresh.moves.some((m) => m.rowId === notAMove));
  const stranger = ok<{ applied: boolean; error?: string }>(
    await conductor.dispatch("schedule.levelApply", { withinFloatOnly: false, accept: [fresh.moves[0].rowId, notAMove], basis: fresh.basis }, CONSENT),
  );
  assert.equal(stranger.applied, false);
  assert.match(String(stranger.error), /Not moves of this proposal/);
  assert.equal(store().sheet, changed);
});

test("⛔ inside a scenario edit, levelling proposes against the SCENARIO and applying never touches the live schedule", async () => {
  const f = clashing(true);
  const liveRows = JSON.stringify(store().sheet.rows);
  assert.equal(store().editScenario(SCN), null);

  const p = ok<Proposal>(await conductor.dispatch("schedule.levelPropose", { withinFloatOnly: false }));
  assert.match(p.scope, /scenario “Recovery” — the live schedule is not touched/);
  const accept = p.moves.map((m) => m.rowId);
  const r = ok<{ applied: boolean; scope: string }>(
    await conductor.dispatch("schedule.levelApply", { withinFloatOnly: false, accept, basis: p.basis }, CONSENT),
  );
  assert.equal(r.applied, true);

  // The scenario holds the moves…
  const inScenario = store().sheet.rows.find((x) => String(x.id) === accept[0])!;
  assert.equal(inScenario.cells[f.col.constraint], "startNoEarlierThan", "the scenario's row carries the move");
  const stored = store().sheet.scenarios.find((s) => s.id === SCN)!;
  assert.equal(stored.rows.find((x) => String(x.id) === accept[0])!.cells[f.col.constraint], "startNoEarlierThan", "and its stored copy");
  // …the live schedule does not.
  assert.equal(JSON.stringify(liveSheet(store()).rows), liveRows, "the live rows changed while a scenario was open");
  store().stopEditingScenario();
  assert.equal(JSON.stringify(store().sheet.rows), liveRows, "nor after returning to it");
});

test("⛔ levelReview opens the review — for one person, or for the selected tasks — and refuses what it cannot do", async () => {
  const f = clashing();
  useLevellingReviewStore.getState().close();

  const person = ok<{ opened: string; resourceIds: string[] }>(await conductor.dispatch("schedule.levelReview", { resource: "A. Mason" }));
  assert.equal(person.opened, "levelling review");
  assert.deepEqual(useLevellingReviewStore.getState().options.resourceIds, [f.mason.id], "Level this person");
  assert.equal(useLevellingReviewStore.getState().open, true);

  store().select(null as never, null as never);
  const none = ok<{ error?: string }>(await conductor.dispatch("schedule.levelReview", { selected: true }));
  assert.match(String(none.error), /Select the tasks to level first/);

  store().select(f.ids[1] as never, store().sheet.columns[0].id);
  ok(await conductor.dispatch("schedule.levelReview", { selected: true }));
  assert.deepEqual(useLevellingReviewStore.getState().options.rowIds, [f.ids[1]], "Level selected tasks");
  assert.deepEqual(useLevellingReviewStore.getState().options.resourceIds, [], "a fresh review, not the last one's people");

  const nobody = ok<{ error?: string }>(await conductor.dispatch("schedule.levelReview", { resource: "Nobody" }));
  assert.match(String(nobody.error), /No resource Nobody/);
  useLevellingReviewStore.getState().close();
});

test("⚠ schedule.level still works as it did — a proposal without accept, an apply with it", async () => {
  clashing();
  const p = ok<Proposal>(await conductor.dispatch("schedule.level", { withinFloatOnly: false }, CONSENT));
  assert.equal(p.applied, false);
  assert.equal(p.moves.length, 2);
  const r = ok<{ applied: boolean; moves: Move[] }>(
    await conductor.dispatch("schedule.level", { withinFloatOnly: false, accept: [p.moves[0].rowId] }, CONSENT),
  );
  assert.equal(r.applied, true);
  assert.deepEqual(r.moves.map((m) => m.rowId), [p.moves[0].rowId]);
});

test("⛔⛔ withinFloatOnly OMITTED is the documented default — true, the finish kept — on every levelling verb", async () => {
  // The three tasks have no float, so within float nothing moves and with the finish free two do.
  // An omitted param reached the engine as `{ withinFloatOnly: undefined }`, and `{ ...DEFAULTS,
  // ...options }` let that undefined overwrite the default: the proposal moved the finish.
  clashing();
  const free = ok<Proposal>(await conductor.dispatch("schedule.levelPropose", { withinFloatOnly: false }));
  assert.equal(free.moves.length, 2, "control: with the finish free, two tasks move");
  const kept = ok<Proposal>(await conductor.dispatch("schedule.levelPropose", { withinFloatOnly: true }));
  assert.equal(kept.moves.length, 0, "control: within float, nothing can move");
  for (const verb of ["schedule.levelPropose", "schedule.level"]) {
    const omitted = ok<Proposal>(await conductor.dispatch(verb, {}, CONSENT));
    assert.equal(omitted.moves.length, 0, `${verb} with withinFloatOnly omitted let the finish move`);
    assert.equal(omitted.basis, kept.basis, `${verb}: omitted is not the same proposal as true`);
  }
});
