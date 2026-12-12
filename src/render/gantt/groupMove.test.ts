/**
 * Moving several bars at once — `./groupMove.ts`, `moveRows` in `./nudge.ts`, the `rows.move` action
 * and `row.nudge` on a multi-selection (2026-10-06).
 *
 * ⚠ Each row must move by ITS OWN rule — the single drag's — so the central assertion compares the
 * group's writes, row by row, with what dragging that row alone writes. The limits, the skips and
 * the one undo step are asserted by what the engine and the store do, not by the plan's own words.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { planGroupMove, groupNoticeText } from "./groupMove";
import { planBarDrag, previewDrag, withWrites } from "./dragPreview";
import { moveRows, nudgeRow } from "./nudge";
import { logicEarliest, logicEarliestOfGroup, rowNameOf, SUMMARY_REFUSAL } from "../scheduleMove";
import { scheduleSheet } from "../../engine/bridge";
import { createRow, createScheduleSheet } from "../../model/factory";
import { findSystemColumn, type Sheet } from "../../model";
import { useSheetStore } from "../../store/sheetStore";
import { useNoticeStore } from "../../state/noticeStore";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_SETTINGS } from "../../engine/settings/schema";
import { canUndoNotice, undoNotice } from "../../ui/noticeUndo";
import { conductor } from "../../conductor/actions";
import { describe } from "../../ui/resultSentence";

const col = (sheet: Sheet, k: string) => findSystemColumn(sheet.columns, k as never)!.id;
const FAR_TODAY = "2030-06-01";

type Spec = { name: string; dur: string; parent?: string; pred?: string; cells?: Record<string, string> };

/**
 * A programme from a list — project start Mon 5 Jan 2026. `pred` names an earlier row (FS);
 * `cells` keys are system column kinds.
 */
function build(specs: Spec[], opts: { dataDate?: string | null; locked?: string[] } = {}) {
  const base = createScheduleSheet();
  const nameCol = base.columns[0].id;
  const ids: Record<string, string> = {};
  const rows = specs.map((s) => {
    const cells: Record<string, unknown> = { [nameCol]: s.name };
    if (s.dur) cells[col(base, "duration")] = s.dur;
    if (s.pred) cells[col(base, "predecessors")] = [`${ids[s.pred]}:FS:0`];
    for (const [k, v] of Object.entries(s.cells ?? {})) cells[col(base, k)] = v;
    const row = { ...createRow(cells as never), ...(s.parent ? { parentId: ids[s.parent] } : {}) };
    ids[s.name] = row.id as string;
    return row;
  });
  const sheet: Sheet = {
    ...base,
    schedule: { ...base.schedule, projectStart: "2026-01-05", dataDate: opts.dataDate ?? null },
    rows: rows as Sheet["rows"],
    ...(opts.locked ? { lockedRows: opts.locked.map((n) => ids[n]) } : {}),
  } as Sheet;
  return { sheet, ids };
}

function plan(sheet: Sheet, rowIds: string[], days: number, extra: Partial<Parameters<typeof planGroupMove>[0]> = {}) {
  const result = scheduleSheet(sheet)!;
  return { result, plan: planGroupMove({ sheet, result, rowIds, days, nameOf: rowNameOf(sheet), today: FAR_TODAY, ...extra }) };
}

/** The writes for one row, by column kind. */
function writesOf(sheet: Sheet, writes: { rowId: string; columnId: string; value: string }[], rowId: string) {
  const kinds = ["actualStart", "actualFinish", "constraint", "constraintDate", "duration", "start"];
  return Object.fromEntries(
    writes.filter((w) => w.rowId === rowId).map((w) => [kinds.find((k) => col(sheet, k) === w.columnId) ?? w.columnId, String(w.value)]),
  );
}

/** Excavate → Blinding under a Site summary; Fence started, Gate finished, Path manual; all unlinked otherwise. */
function mixed(dataDate: string | null = null) {
  return build(
    [
      { name: "Site", dur: "" },
      { name: "Excavate", dur: "5d", parent: "Site" },
      { name: "Blinding", dur: "2d", parent: "Site", pred: "Excavate" },
      { name: "Fence", dur: "6d", cells: { actualStart: "2026-01-05" } },
      { name: "Gate", dur: "3d", cells: { actualStart: "2026-01-05", actualFinish: "2026-01-07" } },
      { name: "Path", dur: "2d", cells: { scheduling: "manual", start: "2026-01-06" } },
    ],
    { dataDate },
  );
}

test("⛔⛔ each row moves by ITS OWN rule — exactly what dragging that row alone writes — in ONE list of writes", () => {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  const { sheet, ids } = mixed();
  const rows = [ids.Excavate, ids.Fence, ids.Gate, ids.Path];
  const { result, plan: p } = plan(sheet, rows, 2);
  // Controls: the four kinds of row the rule distinguishes really are four kinds.
  assert.equal(result.tasks.get(ids.Excavate)!.status, "notStarted");
  assert.equal(result.tasks.get(ids.Fence)!.status, "inProgress");
  assert.equal(result.tasks.get(ids.Gate)!.status, "complete");
  for (const id of rows) {
    const alone = planBarDrag({ sheet, result, drag: { rowId: id, zone: "move", dxDays: 2 }, nameOf: rowNameOf(sheet), today: FAR_TODAY })!;
    assert.deepEqual(writesOf(sheet, p.writes, id), writesOf(sheet, alone.writes, id), `row ${rowNameOf(sheet)(id)} writes what its own drag writes`);
    assert.ok(alone.writes.length > 0, "control: the single drag writes something for it");
  }
  assert.deepEqual(writesOf(sheet, p.writes, ids.Excavate), { constraint: "startNoEarlierThan", constraintDate: "2026-01-07" }, "unstarted → a constraint");
  assert.deepEqual(writesOf(sheet, p.writes, ids.Fence), { actualStart: "2026-01-07" }, "started → its actual start");
  assert.deepEqual(writesOf(sheet, p.writes, ids.Gate), { actualStart: "2026-01-07", actualFinish: "2026-01-09" }, "finished → both actuals");
  assert.ok(writesOf(sheet, p.writes, ids.Path).start, "manual → its start");
  assert.equal(p.tone, "info");
  assert.equal(p.text, "Moved 4 tasks 2 days later.");
  assert.ok(p.rows.every((f) => f.fate === "moved"));
});

test("a summary and a locked row are SKIPPED, each said with its reason; the rest still move", () => {
  const { sheet, ids } = build(
    [
      { name: "Site", dur: "" },
      { name: "Excavate", dur: "5d", parent: "Site" },
      { name: "Fence", dur: "3d" },
      { name: "Gate", dur: "3d" },
    ],
    { locked: ["Gate"] },
  );
  const { plan: p } = plan(sheet, [ids.Site, ids.Excavate, ids.Fence, ids.Gate], 1);
  assert.deepEqual(p.writes.map((w) => w.rowId).filter((v, i, a) => a.indexOf(v) === i), [ids.Excavate, ids.Fence], "only the movable rows write");
  assert.deepEqual(
    p.rows.map((f) => [rowNameOf(sheet)(f.rowId), f.fate, f.fate === "skipped" ? f.why : ""]),
    [["Site", "skipped", "summary"], ["Excavate", "moved", ""], ["Fence", "moved", ""], ["Gate", "skipped", "locked"]],
  );
  assert.equal((p.rows[0] as { reason: string }).reason, SUMMARY_REFUSAL);
  assert.equal(p.tone, "refusal", "not everything asked for happened");
  assert.equal(
    p.text,
    "Moved 2 tasks 1 day later; 1 summary skipped — a summary's dates come from its children; 1 locked row left alone (Gate).",
  );
});

test("⛔ each row stops at ITS OWN limit — logic for one, the data date for another — and only that row", () => {
  // Earlier by 1: Blinding is tight on Excavate (NOT selected) — stopped by logic; Fence carries a
  // constraint two days in, so it moves the full day.
  const a = build([
    { name: "Excavate", dur: "5d" },
    { name: "Blinding", dur: "2d", pred: "Excavate" },
    { name: "Fence", dur: "3d", cells: { constraint: "startNoEarlierThan", constraintDate: "2026-01-07" } },
  ]);
  const { plan: early } = plan(a.sheet, [a.ids.Blinding, a.ids.Fence], -1);
  const fate = (p: typeof early, id: string) => p.rows.find((f) => f.rowId === id)!;
  assert.equal(fate(early, a.ids.Blinding).fate, "stopped");
  assert.equal((fate(early, a.ids.Blinding) as { by: string }).by, "logic");
  assert.deepEqual(writesOf(a.sheet, early.writes, a.ids.Blinding), {}, "Blinding cannot go earlier at all");
  assert.equal(fate(early, a.ids.Fence).fate, "moved");
  assert.deepEqual(writesOf(a.sheet, early.writes, a.ids.Fence), { constraint: "startNoEarlierThan", constraintDate: "2026-01-06" });
  assert.equal(early.limitNotes.get(a.ids.Blinding), "Can't start before 2026-01-12 — waiting on Excavate.", "the limit drawn beside ITS bar");
  assert.equal(early.limitNotes.has(a.ids.Fence), false);
  assert.equal(early.text, "Moved 1 task 1 day earlier; 1 stopped at its logic limit (Blinding).");
  assert.equal(early.tone, "refusal");

  // Later by 3 with a data date of 14 Jan: Gate (finished 12 Jan) can only go 2 — its finish meets
  // the data date; Excavate goes the full 3.
  const b = build(
    [
      { name: "Excavate", dur: "5d" },
      { name: "Gate", dur: "6d", cells: { actualStart: "2026-01-05", actualFinish: "2026-01-12" } },
    ],
    { dataDate: "2026-01-14" },
  );
  const { plan: late } = plan(b.sheet, [b.ids.Excavate, b.ids.Gate], 3);
  assert.deepEqual(writesOf(b.sheet, late.writes, b.ids.Gate), { actualStart: "2026-01-07", actualFinish: "2026-01-14" }, "stopped AT the data date");
  assert.equal((late.rows.find((f) => f.rowId === b.ids.Gate) as { by: string }).by, "dataDate");
  assert.deepEqual(writesOf(b.sheet, late.writes, b.ids.Excavate), { constraint: "startNoEarlierThan", constraintDate: "2026-01-17" }, "the other row is not held back (it starts at the data date, 14 Jan, and goes the full 3)");
  assert.equal(late.text, "Moved 1 task 3 days later; 1 stopped at the data date — an actual date can't be after it (Gate).");
});

test("⛔⛔ a selected successor is NOT stopped by a selected predecessor that moves with it", () => {
  // Excavate carries a constraint putting it at 7 Jan, so Blinding sits at 14 Jan. Both, 2 earlier.
  const { sheet, ids } = build([
    { name: "Excavate", dur: "5d", cells: { constraint: "startNoEarlierThan", constraintDate: "2026-01-07" } },
    { name: "Blinding", dur: "2d", pred: "Excavate" },
  ]);
  const result = scheduleSheet(sheet)!;
  assert.equal(result.tasks.get(ids.Blinding)!.start, "2026-01-14", "control: Blinding follows the constrained Excavate");
  // Control: asked ALONE, Blinding's logic limit is where Excavate is NOW — it would be stopped dead.
  assert.equal(logicEarliest(sheet, ids.Blinding)!.date, "2026-01-14");
  const { plan: p } = plan(sheet, [ids.Excavate, ids.Blinding], -2);
  assert.deepEqual(writesOf(sheet, p.writes, ids.Excavate), { constraint: "startNoEarlierThan", constraintDate: "2026-01-05" });
  assert.deepEqual(writesOf(sheet, p.writes, ids.Blinding), { constraint: "startNoEarlierThan", constraintDate: "2026-01-12" });
  assert.ok(p.rows.every((f) => f.fate === "moved"), "neither was stopped");
  // And the engine agrees: on the written sheet both sit two days earlier.
  const after = scheduleSheet(withWrites(sheet, p.writes))!;
  assert.equal(after.tasks.get(ids.Excavate)!.start, "2026-01-05");
  assert.equal(after.tasks.get(ids.Blinding)!.start, "2026-01-12");
});

test("⛔ a selected successor of a STARTED row moving earlier is measured against that row's NEW actual start", () => {
  // Frame started on 7 Jan (6d); Roof waits on it. Both, 2 days earlier: Frame's actual start goes to
  // 5 Jan, and Roof may follow it — not be stopped where Frame used to finish. (No data date: with
  // one, Frame's remaining work is planned from it and Roof really is held — the engine's rule.)
  const { sheet, ids } = build(
    [
      { name: "Frame", dur: "6d", cells: { actualStart: "2026-01-07" } },
      { name: "Roof", dur: "2d", pred: "Frame" },
    ],
    { dataDate: null },
  );
  const result = scheduleSheet(sheet)!;
  const roofWas = result.tasks.get(ids.Roof)!.start;
  // Control: asked against the sheet as it is, Roof cannot move earlier at all.
  assert.equal(logicEarliestOfGroup(sheet, [ids.Roof]).get(ids.Roof)!.date, roofWas);
  const { plan: p } = plan(sheet, [ids.Frame, ids.Roof], -2);
  assert.deepEqual(writesOf(sheet, p.writes, ids.Frame), { actualStart: "2026-01-05" });
  assert.equal(p.rows.find((f) => f.rowId === ids.Roof)!.fate, "moved", `Roof moved with Frame (${p.text})`);
  const after = scheduleSheet(withWrites(sheet, p.writes))!;
  assert.ok(after.tasks.get(ids.Roof)!.startDay < result.tasks.get(ids.Roof)!.startDay, "and the engine puts it earlier");
});

test("the group's limits are asked in ONE call, against the group's other writes", () => {
  const { sheet, ids } = mixed();
  const calls: { rowIds: string[]; also: number }[] = [];
  const spy = (s: Sheet, rowIds: readonly string[], also: readonly { rowId: string }[]) => {
    calls.push({ rowIds: [...rowIds], also: also.length });
    return logicEarliestOfGroup(s, rowIds, also as never);
  };
  plan(sheet, [ids.Excavate, ids.Blinding, ids.Fence, ids.Gate], -1, { earliestOf: spy as never });
  assert.deepEqual(calls, [{ rowIds: [ids.Excavate, ids.Blinding], also: 3 }], "unstarted rows only, once, with Fence's and Gate's actual writes");
  calls.length = 0;
  plan(sheet, [ids.Excavate, ids.Blinding], 1, { earliestOf: spy as never });
  assert.deepEqual(calls, [], "a move later never asks");
});

test("the live preview is the engine on the COMBINED writes: every moved row and what follows them", () => {
  const { sheet, ids } = mixed();
  const { result, plan: p } = plan(sheet, [ids.Excavate, ids.Gate], 2);
  const ghosts = previewDrag(sheet, result, p).ghosts;
  for (const n of ["Excavate", "Blinding", "Gate", "Site"]) assert.ok(ghosts.has(ids[n]), `${n} is ghosted`);
  assert.equal(ghosts.has(ids.Fence), false, "an unselected, unlinked row does not move");
  assert.equal(ghosts.get(ids.Gate)!.start, "2026-01-07");
});

test("zero days, or nothing to move, says so and writes nothing", () => {
  const { sheet, ids } = mixed();
  assert.deepEqual(plan(sheet, [ids.Excavate, ids.Fence], 0).plan.writes, []);
  assert.equal(plan(sheet, [ids.Excavate, ids.Fence], 0.4).plan.text, "It did not move.", "a fraction rounds, as a drag's does");
  assert.equal(groupNoticeText([], 1, () => ""), "It did not move.");
});

/** The real store, the sheet installed, the notice cleared, the undo stack empty. */
function install(sheet: Sheet) {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useSheetStore.getState().replaceSheet(sheet);
  useSheetStore.setState({ past: [], future: [] });
  useNoticeStore.setState({ notice: null });
}

test("⛔⛔ moveRows: ONE setCells batch, ONE undo step, ONE notice — and its Undo puts every row back", () => {
  const { sheet, ids } = mixed();
  install(sheet);
  const before = useSheetStore.getState().sheet;
  const batches: number[] = [];
  const out = moveRows([ids.Excavate, ids.Fence, ids.Gate], 1, {
    setCells: (w) => {
      batches.push(w.length);
      useSheetStore.getState().setCells(w as never);
    },
  });
  assert.equal(out.moved, true);
  assert.deepEqual(batches, [5], "one batch: Excavate's constraint and its date, Fence's actual start, Gate's two actuals — in one call");
  assert.equal(useSheetStore.getState().past.length, 1, "one undo step");
  const notice = useNoticeStore.getState().notice!;
  assert.equal(notice.text, "Moved 3 tasks 1 day later.");
  const d = useSheetStore.getState().derived!;
  assert.equal(d.tasks.get(ids.Excavate)!.start, "2026-01-06");
  assert.equal(d.tasks.get(ids.Gate)!.start, "2026-01-06");
  assert.equal(canUndoNotice(notice, useSheetStore), true);
  assert.equal(undoNotice(notice, useSheetStore), true);
  assert.equal(useSheetStore.getState().sheet, before, "one Undo restores all three");
});

test("moveRows with ONE row is the single nudge, word for word", () => {
  const { sheet, ids } = mixed();
  install(sheet);
  const one = moveRows([ids.Excavate, ids.Excavate], 1);
  install(sheet);
  const nudge = nudgeRow(ids.Excavate, 1);
  assert.equal(one.text, nudge.text);
  assert.match(one.text, /^Excavate: Start No Earlier Than/);
});

test("rows.move and row.nudge through the conductor: the selected rows by default, one undo step", async () => {
  const { sheet, ids } = mixed();
  install(sheet);
  const s = useSheetStore.getState();
  const first = s.sheet.columns[0].id;
  s.setSelection({ rowId: ids.Gate as never, columnId: first as never, anchorRowId: ids.Gate as never, anchorColumnId: first as never, rows: [ids.Excavate, ids.Gate] as never });
  const r = await conductor.dispatch("rows.move", { days: 2 });
  assert.ok(r.ok);
  assert.deepEqual(r.result, { moved: true, rows: [ids.Excavate, ids.Gate], said: "Moved 2 tasks 2 days later." });
  assert.deepEqual(describe("rows.move", r.result), { kind: "quiet" }, "the notice already said it");
  assert.equal(useSheetStore.getState().past.length, 1);
  assert.equal(useSheetStore.getState().derived!.tasks.get(ids.Excavate)!.start, "2026-01-07");

  // `row.nudge` with no row named and several selected moves them all — the menu's door.
  const n = await conductor.dispatch("row.nudge", { days: -1 });
  assert.ok(n.ok);
  assert.equal((n.result as { said: string }).said, "Moved 2 tasks 1 day earlier.");
  assert.equal(useSheetStore.getState().past.length, 2, "one more step, not one per row");
  // Named explicitly, it is still the one row.
  const named = await conductor.dispatch("row.nudge", { days: 1, rowId: ids.Excavate });
  assert.ok(named.ok);
  assert.match((named.result as { said: string }).said, /^Excavate: /);

  const none = await conductor.dispatch("rows.move", { days: 1, rows: [] });
  assert.ok(none.ok);
  assert.deepEqual(none.result, { error: "Select the rows to move first." });
});

test("the timeline drags a group through planGroupMove, and Alt+Shift+arrow sends the selection to rows.move", () => {
  const gantt = readFileSync(fileURLToPath(new URL("./Gantt.tsx", import.meta.url)), "utf8");
  assert.match(gantt, /const group = intent === "keep" \? selectedRowIds\(live0, order\) : null;/);
  assert.match(gantt, /if \(group\) \{\s*plan =[\s\S]{0,80}planGroupMove\(\{[^}]*rowIds: group/);
  const view = readFileSync(fileURLToPath(new URL("../ScheduleView.tsx", import.meta.url)), "utf8");
  const nudgeAt = view.indexOf('if (binding?.command === "row.nudge")');
  const panAt = view.indexOf('if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight"))');
  assert.match(view.slice(nudgeAt, panAt), /if \(selected\.length > 1\) \{\s*void conductor\.dispatch\("rows\.move", \{ days, rows: selected \}\);/);
});

// ── Mutation sweep 2026-10-06 ───────────────────────────────────────────────────────────────────

test("⛔ a MANUAL row in a group moving earlier is not limited — its new start is what its auto successor is measured against", () => {
  // Pour is manual, starting Mon 12 Jan (2d → Tue 13); Cure waits on it (from Wed 14). Both, 5 days
  // earlier: Pour's start goes to Wed 7 Jan, and Cure may follow to Fri 9 — logic allows it once
  // Pour has moved. Asked with Pour still at 12 Jan, Cure would be stopped where it already is.
  const { sheet, ids } = build([
    { name: "Pour", dur: "2d", cells: { scheduling: "manual", start: "2026-01-12" } },
    { name: "Cure", dur: "2d", pred: "Pour" },
  ]);
  const { result, plan: p } = plan(sheet, [ids.Pour, ids.Cure], -5);
  // Controls: Pour really is manual and unstarted, and Cure really starts after it.
  assert.equal(result.tasks.get(ids.Pour)!.status, "notStarted");
  assert.equal(result.tasks.get(ids.Cure)!.start, "2026-01-14");
  assert.equal(writesOf(sheet, p.writes, ids.Pour).start, "2026-01-07", "the manual row's start moves");
  assert.equal(p.rows.find((f) => f.rowId === ids.Cure)!.fate, "moved", `Cure moved with Pour (${p.text})`);
  assert.deepEqual(writesOf(sheet, p.writes, ids.Cure), { constraint: "startNoEarlierThan", constraintDate: "2026-01-09" });
  assert.equal(p.text, "Moved 2 tasks 5 days earlier.");
});

test("⛔ the group's limit clears only the GROUP's constraints — an unselected predecessor's own constraint still holds", () => {
  // Formwork is held to 19 Jan by its own constraint and is NOT in the group; Pour waits on it.
  const { sheet, ids } = build([
    { name: "Formwork", dur: "2d", cells: { constraint: "startNoEarlierThan", constraintDate: "2026-01-19" } },
    { name: "Pour", dur: "1d", pred: "Formwork" },
  ]);
  const result = scheduleSheet(sheet)!;
  assert.equal(result.tasks.get(ids.Formwork)!.start, "2026-01-19", "control: the constraint holds Formwork");
  const limit = logicEarliestOfGroup(sheet, [ids.Pour]).get(ids.Pour)!;
  assert.equal(limit.date, "2026-01-21", "Pour cannot start before Formwork, held where it is, finishes");
  assert.equal(limit.cause, "predecessor");
  assert.equal(limit.byRowId, ids.Formwork);
});

test("row.nudge with ONE row selected and none named is the single-row move — its result names `row`, not `rows`", async () => {
  const { sheet, ids } = mixed();
  install(sheet);
  const s = useSheetStore.getState();
  const first = s.sheet.columns[0].id;
  s.setSelection({ rowId: ids.Excavate as never, columnId: first as never, anchorRowId: ids.Excavate as never, anchorColumnId: first as never });
  const r = await conductor.dispatch("row.nudge", { days: 1 });
  assert.ok(r.ok);
  const out = r.result as { moved: boolean; row?: string; rows?: string[] };
  assert.equal(out.moved, true);
  assert.equal(out.row, ids.Excavate);
  assert.equal("rows" in out, false, "a group's result shape is for several rows");
});

test("a clause names its row only when it is about ONE row — two locked rows are counted, not named", () => {
  const { sheet, ids } = build(
    [
      { name: "Fence", dur: "3d" },
      { name: "Gate", dur: "3d" },
      { name: "Path", dur: "3d" },
    ],
    { locked: ["Gate", "Path"] },
  );
  const { plan: p } = plan(sheet, [ids.Fence, ids.Gate, ids.Path], 1);
  assert.equal(p.text, "Moved 1 task 1 day later; 2 locked rows left alone.");
});
