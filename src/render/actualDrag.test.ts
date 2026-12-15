/**
 * Dragging a STARTED or FINISHED row moves its ACTUAL dates — ruled 2026-10-03:
 * edit the actual start. `scheduleMove.ts` (`proposeActualMove`) and `gantt/dragPreview.ts`.
 *
 * Before this, a drag on a started row wrote a Start No Earlier Than the engine then ignored
 * (actuals win), so the cell changed and the bar did not. Every test below that claims a bar moved
 * re-runs the ENGINE on the written sheet, because "the right cells were written" is exactly what
 * the old behaviour could also have passed with the wrong cells.
 *
 * ⚠ Each claim was proved by breaking the line it is about (`tools/mutation-control.mjs`, the cases
 * are listed in the commit that added this file).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { moveNoticeText, proposeMove, rowNameOf } from "./scheduleMove";
import { commitDragPlan, planBarDrag, previewDrag, withWrites, type DragPlan } from "./gantt/dragPreview";
import { scheduleSheet } from "../engine/bridge";
import { createRow, createScheduleSheet } from "../model/factory";
import { findSystemColumn, type Sheet } from "../model";
import { useSheetStore } from "../store/sheetStore";
import { useNoticeStore } from "../state/noticeStore";
import { canUndoNotice, undoNotice } from "../ui/noticeUndo";
import { useSettingsStore } from "../state/settingsStore";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";

const here = dirname(fileURLToPath(import.meta.url));
const col = (sheet: Sheet, k: string) => findSystemColumn(sheet.columns, k as never)!.id;

/** A "today" far from any date below, so a test that forgets the data date cannot pass by luck. */
const FAR_TODAY = "2030-06-01";

/**
 * Excavate (5d) → Blinding (2d), Fence (3d) unlinked. The project starts Mon 2026-01-05, so
 * Excavate plans 5–9 Jan and Blinding 12–13 Jan.
 */
function site(opts: { dataDate?: string | null; excavate?: Record<string, string>; manual?: boolean } = {}) {
  const base = createScheduleSheet();
  const name = base.columns[0].id;
  const dur = col(base, "duration");
  const pred = col(base, "predecessors");
  const extra: Record<string, string> = {};
  for (const [k, v] of Object.entries(opts.excavate ?? {})) extra[col(base, k)] = v;
  if (opts.manual) extra[col(base, "scheduling")] = "manual";
  const excavate = createRow({ [name]: "Excavate", [dur]: "5d", ...extra });
  const blinding = createRow({ [name]: "Blinding", [dur]: "2d", [pred]: [`${excavate.id}:FS:0`] });
  const fence = createRow({ [name]: "Fence", [dur]: "3d" });
  const sheet: Sheet = {
    ...base,
    schedule: { ...base.schedule, projectStart: "2026-01-05", dataDate: opts.dataDate ?? null },
    rows: [excavate, blinding, fence],
  };
  return { sheet, excavate: excavate.id, blinding: blinding.id, fence: fence.id };
}

const STARTED = { actualStart: "2026-01-05" };
const FINISHED = { actualStart: "2026-01-05", actualFinish: "2026-01-09" };

function plan(sheet: Sheet, rowId: string, zone: "move" | "resize-start" | "resize-finish", dxDays: number, today = FAR_TODAY) {
  const result = scheduleSheet(sheet)!;
  return { result, plan: planBarDrag({ sheet, result, drag: { rowId, zone, dxDays }, nameOf: rowNameOf(sheet), today }) };
}

/** The written cells as a `{ column-kind: value }` record, so a stray write shows up by name. */
function written(sheet: Sheet, p: DragPlan | null): Record<string, string> {
  const kinds = ["actualStart", "actualFinish", "constraint", "constraintDate", "duration", "start"];
  const out: Record<string, string> = {};
  for (const w of p?.writes ?? []) out[kinds.find((k) => col(sheet, k) === w.columnId) ?? w.columnId] = String(w.value);
  return out;
}

test("control: an UNSTARTED row still writes Start No Earlier Than — the ruling changes started rows only", () => {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  const { sheet, excavate } = site({ dataDate: "2026-01-05" });
  const { plan: p } = plan(sheet, excavate, "move", 2);
  assert.deepEqual(written(sheet, p), { constraint: "startNoEarlierThan", constraintDate: "2026-01-07" });
});

test("⚠⚠ a STARTED row's move shifts its Actual start — and the bar really moves", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-14", excavate: STARTED });
  const { result, plan: p } = plan(sheet, excavate, "move", 2);
  assert.equal(result.tasks.get(excavate)!.status, "inProgress", "control: the fixture is started");
  assert.deepEqual(written(sheet, p), { actualStart: "2026-01-07" }, "the actual start alone — no constraint, no actual finish");
  assert.equal(p!.tone, "info");
  assert.equal(p!.text, "Excavate: Actual start moved to 2026-01-07.");
  const after = scheduleSheet(withWrites(sheet, p!.writes))!;
  assert.equal(after.tasks.get(excavate)!.start, "2026-01-07", "the engine draws it from the new actual start");
});

test("⚠ earlier is allowed too — logic does not hold an actual", () => {
  // Blinding started BEFORE Excavate finished (out of sequence) is a fact the engine records, so a
  // drag earlier past its predecessor is not stopped the way an unstarted row's is.
  const { sheet, blinding } = site({ dataDate: "2026-01-14" });
  const started = withWrites(sheet, [{ rowId: blinding, columnId: col(sheet, "actualStart"), value: "2026-01-12" }]);
  const { plan: p } = plan(started, blinding, "move", -5);
  assert.deepEqual(written(started, p), { actualStart: "2026-01-07" });
  assert.equal(p!.limitNote, undefined);
});

test("⚠⚠ a started row can't be dragged past the DATA DATE — it stops there and says why", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-14", excavate: STARTED });
  const { plan: p } = plan(sheet, excavate, "move", 20);
  assert.deepEqual(written(sheet, p), { actualStart: "2026-01-14" }, "stopped AT the data date");
  assert.equal(p!.tone, "refusal");
  assert.equal(p!.actualLimit?.cause, "dataDate");
  const why = "The actual start can't be later than 2026-01-14 — that is the data date, and an actual date can't be after it.";
  assert.equal(p!.limitNote, why, "drawn beside the bar mid-drag");
  assert.equal(p!.text, `${why} Excavate: Actual start moved to 2026-01-14.`);
  // Exactly TO the data date is reachable — not "stopped", so it must not say so.
  const exact = plan(sheet, excavate, "move", 9).plan!;
  assert.deepEqual(written(sheet, exact), { actualStart: "2026-01-14" });
  assert.equal(exact.actualLimit, undefined);
  assert.equal(exact.tone, "info");
});

test("⚠ with NO data date, the limit is TODAY — an actual can't be in the future", () => {
  const { sheet, excavate } = site({ excavate: STARTED });
  const { plan: p } = plan(sheet, excavate, "move", 30, "2026-01-08");
  assert.deepEqual(written(sheet, p), { actualStart: "2026-01-08" });
  assert.equal(p!.actualLimit?.cause, "today");
  assert.match(p!.text, /that is today, and an actual date can't be in the future/);
});

test("already AT the as-of date, a drag later writes nothing — and still says why", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-05", excavate: STARTED });
  const { result, plan: p } = plan(sheet, excavate, "move", 3);
  assert.deepEqual(p!.writes, []);
  assert.equal(p!.tone, "refusal");
  assert.match(p!.text, /^The actual start can't be later than 2026-01-05 — that is the data date/);
  assert.equal(previewDrag(sheet, result, p!).ghosts.size, 0, "nothing ghosts — nothing would move");
});

test("⚠⚠ a FINISHED row's move shifts BOTH actuals by the same days", () => {
  const { sheet, excavate, blinding } = site({ dataDate: "2026-01-14", excavate: FINISHED });
  const { result, plan: p } = plan(sheet, excavate, "move", -3);
  assert.equal(result.tasks.get(excavate)!.status, "complete", "control: the fixture is finished");
  assert.deepEqual(written(sheet, p), { actualStart: "2026-01-02", actualFinish: "2026-01-06" });
  assert.equal(p!.text, "Excavate: Actual start moved to 2026-01-02, actual finish to 2026-01-06.");
  const { ghosts } = previewDrag(sheet, result, p!);
  assert.equal(ghosts.get(excavate)!.start, "2026-01-02", "the bar moves");
  assert.equal(ghosts.get(excavate)!.finish, "2026-01-06");
  assert.ok(!ghosts.has(blinding), "Blinding is held by the data date, not by Excavate, so it stays");
});

test("⚠⚠ a finished row stops when its actual FINISH reaches the data date — the span is kept", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-14", excavate: FINISHED });
  const { plan: p } = plan(sheet, excavate, "move", 10);
  assert.deepEqual(written(sheet, p), { actualStart: "2026-01-10", actualFinish: "2026-01-14" }, "moved 5 of the 10 days");
  assert.equal(p!.actualLimit?.field, "finish");
  assert.match(p!.text, /^The actual finish can't be later than 2026-01-14 — that is the data date/);
});

test("⚠ a finished row's START edge moves the actual start alone, never past its actual finish", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-14", excavate: FINISHED });
  const within = plan(sheet, excavate, "resize-start", 2).plan!;
  assert.deepEqual(written(sheet, within), { actualStart: "2026-01-07" });
  const { plan: p } = plan(sheet, excavate, "resize-start", 10);
  assert.deepEqual(written(sheet, p), { actualStart: "2026-01-09" }, "stopped at the actual finish, before the data date");
  assert.equal(p!.actualLimit?.cause, "actualFinish");
  assert.equal(p!.limitNote, "The actual start can't be later than 2026-01-09 — that is its actual finish.");
});

test("⚠ a finished row's FINISH edge moves the actual finish alone — between its start and the data date", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-14", excavate: FINISHED });
  const later = plan(sheet, excavate, "resize-finish", 2).plan!;
  assert.deepEqual(written(sheet, later), { actualFinish: "2026-01-11" });
  assert.equal(later.text, "Excavate: Actual finish moved to 2026-01-11.");
  const back = plan(sheet, excavate, "resize-finish", -10).plan!;
  assert.deepEqual(written(sheet, back), { actualFinish: "2026-01-05" });
  assert.equal(back.actualLimit?.cause, "actualStart");
  assert.equal(back.limitNote, "The actual finish can't be earlier than 2026-01-05 — that is its actual start.");
  const far = plan(sheet, excavate, "resize-finish", 10).plan!;
  assert.deepEqual(written(sheet, far), { actualFinish: "2026-01-14" });
  assert.equal(far.actualLimit?.cause, "dataDate");
});

test("⚠⚠ a STARTED row's finish edge still changes the duration — it never writes an actual finish", () => {
  const { sheet, excavate } = site({ excavate: STARTED });
  const { result, plan: p } = plan(sheet, excavate, "resize-finish", 2);
  assert.deepEqual(written(sheet, p), { duration: "7d" });
  const after = previewDrag(sheet, result, p!).ghosts.get(excavate)!;
  assert.equal(after.start, "2026-01-05", "the actual start holds");
  assert.ok(after.finishDay > result.tasks.get(excavate)!.finishDay, "the finish moved");
});

test("a STARTED row's start edge is the same as a move: the actual start alone", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-14", excavate: STARTED });
  assert.deepEqual(written(sheet, plan(sheet, excavate, "resize-start", 2).plan), { actualStart: "2026-01-07" });
  assert.deepEqual(written(sheet, plan(sheet, excavate, "resize-start", 20).plan), { actualStart: "2026-01-14" });
});

test("⚠ a started MANUAL row moves its actual too — the engine ignores a typed start once work began", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-14", excavate: STARTED, manual: true });
  const { plan: p } = plan(sheet, excavate, "move", 2);
  assert.deepEqual(written(sheet, p), { actualStart: "2026-01-07" });
});

test("the calendar's move is the same proposal — proposeMove itself moves the actual", () => {
  // The calendar plans through `planBarDrag` (pinned below); `proposeMove` is where both arrive.
  const { sheet, excavate } = site({ dataDate: "2026-01-14", excavate: FINISHED });
  const p = proposeMove(sheet, scheduleSheet(sheet)!, excavate, -1, null, FAR_TODAY);
  assert.equal(p.kind, "actual");
  assert.equal(moveNoticeText(p, () => "Excavate"), "Excavate: Actual start moved to 2026-01-04, actual finish to 2026-01-08.");
});

test("⚠ the calendar plans its drag through the Gantt's planner — one wording, one tone, one limit", () => {
  // ⚠ 0.6.6: the calendar's planning moved out of the component into `calendar/calendarDrag.ts`
  // (pure, and tested by `calendarDrag.test.ts` against `planBarDrag` itself). The view plans
  // through that module only, and neither file builds a plan by hand.
  const planner = readFileSync(join(here, "calendar", "calendarDrag.ts"), "utf8");
  const view = readFileSync(join(here, "calendar", "CalendarView.tsx"), "utf8");
  assert.match(planner, /planBarDrag\(\{/, "the calendar must plan through planBarDrag");
  assert.match(view, /previewCalendarDrag\(/, "the view must plan through calendarDrag");
  for (const src of [planner, view]) {
    assert.doesNotMatch(src, /\bproposeMove\(|\bmoveNoticeText\(/, "a second, hand-built plan is how the two surfaces drift");
  }
});

/** The real store, with the sheet installed and the notice cleared. */
function installed(sheet: Sheet) {
  useSheetStore.getState().replaceSheet(sheet);
  useNoticeStore.setState({ notice: null });
  return {
    getSheet: () => useSheetStore.getState().sheet,
    setCells: (w: DragPlan["writes"]) => useSheetStore.getState().setCells(w as never),
    show: (text: string, opts: { tone: "info" | "refusal"; undoAfter: object | null }) => useNoticeStore.getState().show(text, opts),
  };
}

test("⛔⛔ a finished row's drag is ONE undo step, and the notice's Undo restores both actuals", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-14", excavate: FINISHED });
  const deps = installed(sheet);
  const before = useSheetStore.getState().sheet;
  const pastBefore = useSheetStore.getState().past.length;
  const { plan: p } = plan(before, excavate, "move", 3);
  assert.equal(p!.writes.length, 2, "control: two cells change");
  assert.equal(commitDragPlan(p!, deps), true);
  assert.equal(useSheetStore.getState().past.length, pastBefore + 1, "exactly one undo step for both actuals");
  const row = () => useSheetStore.getState().sheet.rows.find((r) => r.id === excavate)!;
  assert.equal(row().cells[col(sheet, "actualStart")], "2026-01-08");
  assert.equal(row().cells[col(sheet, "actualFinish")], "2026-01-12");
  const notice = useNoticeStore.getState().notice!;
  assert.equal(notice.text, "Excavate: Actual start moved to 2026-01-08, actual finish to 2026-01-12.");
  assert.equal(canUndoNotice(notice, useSheetStore), true);
  assert.equal(undoNotice(notice, useSheetStore), true);
  assert.equal(useSheetStore.getState().sheet, before, "one Undo restores the sheet as it was");
  assert.equal(row().cells[col(sheet, "actualFinish")], "2026-01-09");
});

// ── Mutation sweep 2026-10-06: the two boundaries the tests above stepped over ───────────────────

test("⚠ a finished row's FINISH edge dragged exactly ONTO the data date moves there — it is not 'stopped'", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-14", excavate: FINISHED });
  const exact = plan(sheet, excavate, "resize-finish", 5).plan!;
  assert.deepEqual(written(sheet, exact), { actualFinish: "2026-01-14" });
  assert.equal(exact.actualLimit, undefined, "reaching the data date is allowed, so nothing stopped it");
  assert.equal(exact.tone, "info");
  assert.equal(exact.text, "Excavate: Actual finish moved to 2026-01-14.");
});

test("⚠ a finished row MOVED so its actual finish lands exactly ON the data date moves there whole — not 'stopped'", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-14", excavate: FINISHED });
  const { plan: p } = plan(sheet, excavate, "move", 5);
  assert.deepEqual(written(sheet, p), { actualStart: "2026-01-10", actualFinish: "2026-01-14" });
  assert.equal(p!.actualLimit, undefined);
  assert.equal(p!.tone, "info");
});

test("⚠ a finished row's FINISH edge dragged EARLIER but not past its start moves exactly there — and ONTO its start is not 'stopped'", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-14", excavate: FINISHED });
  const inside = plan(sheet, excavate, "resize-finish", -2).plan!;
  assert.deepEqual(written(sheet, inside), { actualFinish: "2026-01-07" }, "two days earlier, still after the start");
  assert.equal(inside.actualLimit, undefined);
  const onto = plan(sheet, excavate, "resize-finish", -4).plan!;
  assert.deepEqual(written(sheet, onto), { actualFinish: "2026-01-05" }, "a one-day actual: finish on the start day");
  assert.equal(onto.actualLimit, undefined, "reaching the actual start is allowed, so nothing stopped it");
  assert.equal(onto.tone, "info");
});

test("⚠ a finished row whose actual finish IS the data date: its start edge is stopped by the DATA DATE, named as such", () => {
  // The actual finish bounds the start only where it comes FIRST; on the same day the data date is
  // the limit that is said.
  const { sheet, excavate } = site({ dataDate: "2026-01-09", excavate: FINISHED });
  const { plan: p } = plan(sheet, excavate, "resize-start", 10);
  assert.deepEqual(written(sheet, p), { actualStart: "2026-01-09" });
  assert.equal(p!.actualLimit?.cause, "dataDate");
  assert.equal(p!.limitNote, "The actual start can't be later than 2026-01-09 — that is the data date, and an actual date can't be after it.");
});
