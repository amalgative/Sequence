/**
 * A bar drag's plan, its live preview and its commit — `dragPreview.ts`, ruled 2026-10-03.
 *
 * ⚠ Each claim here was proved by breaking the line it is about and watching it go red
 * (`tools/mutation-control.mjs`, cases recorded in the commit that added this file).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { changedTasks, commitDragPlan, planBarDrag, previewDrag, withWrites, writesKey, type DragPlan } from "./dragPreview";
import { logicEarliest, rowNameOf } from "../scheduleMove";
import { scheduleSheet } from "../../engine/bridge";
import { createRow, createScheduleSheet } from "../../model/factory";
import { findSystemColumn, type Sheet } from "../../model";
import { fromDayIndex } from "../../model/dates";
import { useSheetStore } from "../../store/sheetStore";
import { useNoticeStore } from "../../state/noticeStore";
import { canUndoNotice, undoNotice } from "../../ui/noticeUndo";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_SETTINGS } from "../../engine/settings/schema";

/** Excavate (5d) → Blinding (2d) → Rebar (6d), and Fence (3d) linked to nothing. */
function site(): { sheet: Sheet; ids: Record<"excavate" | "blinding" | "rebar" | "fence", string> } {
  const base = createScheduleSheet();
  const name = base.columns[0].id;
  const dur = findSystemColumn(base.columns, "duration")!.id;
  const pred = findSystemColumn(base.columns, "predecessors")!.id;
  const excavate = createRow({ [name]: "Excavate", [dur]: "5d" });
  const blinding = createRow({ [name]: "Blinding", [dur]: "2d", [pred]: [`${excavate.id}:FS:0`] });
  const rebar = createRow({ [name]: "Rebar", [dur]: "6d", [pred]: [`${blinding.id}:FS:0`] });
  const fence = createRow({ [name]: "Fence", [dur]: "3d" });
  return {
    sheet: { ...base, rows: [excavate, blinding, rebar, fence] },
    ids: { excavate: excavate.id, blinding: blinding.id, rebar: rebar.id, fence: fence.id },
  };
}

const col = (sheet: Sheet, k: string) => findSystemColumn(sheet.columns, k as never)!.id;

function plan(sheet: Sheet, rowId: string, zone: "move" | "resize-start" | "resize-finish", dxDays: number, withLimit = false) {
  const result = scheduleSheet(sheet)!;
  return {
    result,
    plan: planBarDrag({
      sheet,
      result,
      drag: { rowId, zone, dxDays },
      earliest: withLimit ? logicEarliest(sheet, rowId) : null,
      nameOf: rowNameOf(sheet),
    }),
  };
}

test("a move under half a day plans nothing — a click is not a drag", () => {
  const { sheet, ids } = site();
  assert.equal(plan(sheet, ids.excavate, "move", 0.4).plan, null);
  assert.notEqual(plan(sheet, ids.excavate, "move", 0.6).plan, null, "control: just over half a day does plan");
});

test("⚠⚠ the preview's ghosts are the dragged row and EVERYTHING that follows it — and nothing else", () => {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  const { sheet, ids } = site();
  const { result, plan: p } = plan(sheet, ids.excavate, "move", 3);
  assert.ok(p);
  assert.equal(p.writes.length, 2, "Start No Earlier Than and its date");
  assert.equal(p.writes.find((w) => w.columnId === col(sheet, "constraint"))?.value, "startNoEarlierThan");
  const { ghosts } = previewDrag(sheet, result, p);
  assert.deepEqual(
    [...ghosts.keys()].sort(),
    [ids.excavate, ids.blinding, ids.rebar].sort(),
    "the chain moves; the unlinked Fence does not",
  );
  // And they moved LATER, by logic.
  for (const id of [ids.excavate, ids.blinding, ids.rebar]) {
    assert.ok(ghosts.get(id)!.startDay > result.tasks.get(id)!.startDay, `${id} moved later`);
  }
});

test("⚠⚠ the preview is the COMMIT: the ghosts are the schedule of the sheet the writes leave", () => {
  const { sheet, ids } = site();
  const { result, plan: p } = plan(sheet, ids.excavate, "move", 3);
  const committed = scheduleSheet(withWrites(sheet, p!.writes))!;
  const { ghosts } = previewDrag(sheet, result, p!);
  for (const [id, g] of ghosts) assert.equal(g.startDay, committed.tasks.get(id)!.startDay);
  assert.equal(committed.tasks.get(ids.excavate)!.start, fromDayIndex(result.tasks.get(ids.excavate)!.startDay + 3));
});

test("⚠ a finish-edge drag lengthens the bar and its successors follow; its start stays", () => {
  const { sheet, ids } = site();
  const { result, plan: p } = plan(sheet, ids.excavate, "resize-finish", 2);
  assert.ok(p);
  assert.deepEqual(p.writes, [{ rowId: ids.excavate, columnId: col(sheet, "duration"), value: "7d" }]);
  const { ghosts } = previewDrag(sheet, result, p);
  const ex = ghosts.get(ids.excavate)!;
  assert.equal(ex.startDay, result.tasks.get(ids.excavate)!.startDay, "the start did not move");
  assert.ok(ex.finishDay > result.tasks.get(ids.excavate)!.finishDay, "the finish did");
  assert.ok(ghosts.has(ids.blinding) && ghosts.has(ids.rebar), "the successors follow");
  assert.ok(!ghosts.has(ids.fence));
});

test("⚠⚠ a drag earlier than logic allows: stopped at the limit, writes nothing, and says why", () => {
  const { sheet, ids } = site();
  const { result, plan: p } = plan(sheet, ids.blinding, "move", -3, true);
  assert.ok(p);
  assert.deepEqual(p.writes, [], "already at its logic start — nothing to write");
  assert.equal(p.tone, "refusal");
  assert.equal(p.limitNote, `Can't start before ${result.tasks.get(ids.blinding)!.start} — waiting on Excavate.`);
  assert.equal(previewDrag(sheet, result, p).ghosts.size, 0, "so nothing ghosts — the bar stays where logic holds it");
});

test("changedTasks: identical schedules move nothing; a FINISH alone is a change", () => {
  const { sheet, ids } = site();
  const a = scheduleSheet(sheet)!;
  assert.equal(changedTasks(a, scheduleSheet(sheet)!).size, 0);
  const longer = withWrites(sheet, [{ rowId: ids.fence, columnId: col(sheet, "duration"), value: "4d" }]);
  const b = scheduleSheet(longer)!;
  assert.equal(b.tasks.get(ids.fence)!.startDay, a.tasks.get(ids.fence)!.startDay, "control: same start");
  assert.deepEqual([...changedTasks(a, b).keys()], [ids.fence]);
});

test("changedTasks: a START alone is a change, and so is an afternoon at hour precision", () => {
  // ⚠ Hand-built results, because no single drag moves a start without its finish — so a diff that
  // ignored starts entirely would pass every drag-driven test above.
  const { sheet, ids } = site();
  const a = scheduleSheet(sheet)!;
  const t = a.tasks.get(ids.fence)!;
  const startOnly = { ...a, tasks: new Map(a.tasks).set(ids.fence, { ...t, startDay: t.startDay - 1 }) };
  assert.deepEqual([...changedTasks(a, startOnly).keys()], [ids.fence]);
  const at = (minute: number) => ({ day: t.startDay, minute });
  const morning = { ...a, tasks: new Map(a.tasks).set(ids.fence, { ...t, startAt: at(480), finishAt: at(1000) }) };
  const afternoon = { ...a, tasks: new Map(a.tasks).set(ids.fence, { ...t, startAt: at(780), finishAt: at(1000) }) };
  assert.equal(changedTasks(morning, morning).size, 0, "control: the same moments are no change");
  // Equal moments in DIFFERENT objects — what two engine runs produce — are no change either.
  const again = { ...a, tasks: new Map(a.tasks).set(ids.fence, { ...t, startAt: at(480), finishAt: at(1000) }) };
  assert.equal(changedTasks(morning, again).size, 0, "the same day and minute, freshly built");
  assert.deepEqual([...changedTasks(morning, afternoon).keys()], [ids.fence], "same day, later in it");
});

test("writesKey: the same writes are the same key, any difference is not", () => {
  const w = { rowId: "r", columnId: "c", value: "5d" };
  assert.equal(writesKey([w]), writesKey([{ ...w }]));
  assert.notEqual(writesKey([w]), writesKey([{ ...w, value: "6d" }]));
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

test("⛔⛔ release: ONE undo step, no dialog, a notice whose Undo restores the sheet exactly", () => {
  const { sheet, ids } = site();
  const deps = installed(sheet);
  const before = useSheetStore.getState().sheet;
  const pastBefore = useSheetStore.getState().past.length;
  const { plan: p } = plan(before, ids.excavate, "move", 3);

  const asked: string[] = [];
  const g = globalThis as unknown as { window?: unknown };
  const hadWindow = "window" in g;
  const prevWindow = g.window;
  g.window = { confirm: (m: string) => (asked.push(m), true), alert: (m: string) => asked.push(m) };
  let wrote: boolean;
  try {
    wrote = commitDragPlan(p!, deps);
  } finally {
    if (hadWindow) g.window = prevWindow;
    else delete g.window;
  }
  assert.equal(wrote, true);
  assert.deepEqual(asked, [], "a dialog was raised");
  assert.equal(useSheetStore.getState().past.length, pastBefore + 1, "exactly one undo step");

  const notice = useNoticeStore.getState().notice!;
  assert.ok(notice, "a notice was shown");
  assert.match(notice.text, /^Excavate: Start No Earlier Than \d{4}-\d{2}-\d{2} — what follows it moves with it\.$/);
  assert.equal(notice.undoAfter, useSheetStore.getState().sheet, "Undo is armed for THIS commit");
  assert.equal(canUndoNotice(notice, useSheetStore), true);

  assert.equal(undoNotice(notice, useSheetStore), true);
  assert.equal(useSheetStore.getState().sheet, before, "one Undo restores the sheet as it was");
  assert.equal(useSheetStore.getState().past.length, pastBefore);
});

test("⚠⚠ the notice's Undo will not undo SOMETHING ELSE committed after the drag", () => {
  const { sheet, ids } = site();
  const deps = installed(sheet);
  const { plan: p } = plan(useSheetStore.getState().sheet, ids.excavate, "move", 3);
  commitDragPlan(p!, deps);
  const notice = useNoticeStore.getState().notice!;
  // An unrelated edit lands after the drag.
  useSheetStore.getState().setCells([{ rowId: ids.fence as never, columnId: col(sheet, "duration") as never, value: "9d" }]);
  const afterEdit = useSheetStore.getState().sheet;
  assert.equal(canUndoNotice(notice, useSheetStore), false, "the Undo button must go");
  assert.equal(undoNotice(notice, useSheetStore), false);
  assert.equal(useSheetStore.getState().sheet, afterEdit, "the later edit was NOT undone");
});

test("a drag that writes nothing offers no Undo — there is nothing of its own to undo", () => {
  const { sheet, ids } = site();
  const deps = installed(sheet);
  const pastBefore = useSheetStore.getState().past.length;
  const { plan: p } = plan(useSheetStore.getState().sheet, ids.blinding, "move", -3, true);
  assert.equal(commitDragPlan(p!, deps), false);
  assert.equal(useSheetStore.getState().past.length, pastBefore, "no undo step");
  const n = useNoticeStore.getState().notice!;
  assert.equal(n.undoAfter, null);
  assert.equal(n.tone, "refusal");
  assert.match(n.text, /waiting on Excavate/);
});

test("⚠ a LOCKED row: the notice says nothing was changed, and arms no Undo", () => {
  const { sheet, ids } = site();
  const deps = installed({ ...sheet, lockedRows: [ids.excavate] } as Sheet);
  const { plan: p } = plan(useSheetStore.getState().sheet, ids.excavate, "move", 3);
  assert.equal(commitDragPlan(p!, deps), false);
  const n = useNoticeStore.getState().notice!;
  assert.equal(n.undoAfter, null, "an Undo here would reverse somebody's PREVIOUS edit");
  assert.match(n.text, /locked/);
});

test("⛔ bidirectional resize: start-edge drag extends left and shrinks right while keeping finish anchored", () => {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  const { sheet: base, ids } = site();
  // Pin Fence with a constraint later in the month so it has room to extend leftwards cleanly.
  const cCol = col(base, "constraint");
  const dCol = col(base, "constraintDate");
  const pinned = withWrites(base, [
    { rowId: ids.fence, columnId: cCol, value: "startNoEarlierThan" },
    { rowId: ids.fence, columnId: dCol, value: "2026-01-12" },
  ]);
  const res0 = scheduleSheet(pinned)!;
  const f0 = res0.tasks.get(ids.fence)!;
  assert.equal(f0.start, "2026-01-12");
  assert.equal(f0.finish, "2026-01-14"); // 3d (Mon-Wed)

  // Dragging START edge LEFT (-3 calendar days across Sat/Sun -> Fri 2026-01-09) extends duration to 4d and anchors finish at 2026-01-14.
  const extendLeft = planBarDrag({
    sheet: pinned,
    result: res0,
    drag: { rowId: ids.fence, zone: "resize-start", dxDays: -3 },
    earliest: logicEarliest(pinned, ids.fence),
    nameOf: rowNameOf(pinned),
  })!;
  assert.ok(extendLeft);
  const pvLeft = previewDrag(pinned, res0, extendLeft);
  const gLeft = pvLeft.ghosts.get(ids.fence)!;
  assert.equal(gLeft.start, "2026-01-09");
  assert.equal(gLeft.finish, "2026-01-14", "finish stays anchored when left edge extends");
  assert.equal(extendLeft.writes.find((w) => w.columnId === col(pinned, "duration"))?.value, "4d");

  // Commit in ONE undo step, then drag START edge RIGHT (+4 days clamped against finish) to shrink while finish remains anchored.
  const deps = installed(pinned);
  const pastBefore = useSheetStore.getState().past.length;
  assert.equal(commitDragPlan(extendLeft, deps), true);
  assert.equal(useSheetStore.getState().past.length, pastBefore + 1);

  const curSheet = useSheetStore.getState().sheet;
  const curRes = scheduleSheet(curSheet)!;
  const shrinkRight = planBarDrag({
    sheet: curSheet,
    result: curRes,
    drag: { rowId: ids.fence, zone: "resize-start", dxDays: 10 },
    earliest: logicEarliest(curSheet, ids.fence),
    nameOf: rowNameOf(curSheet),
  })!;
  assert.ok(shrinkRight);
  const pvRight = previewDrag(curSheet, curRes, shrinkRight);
  const gRight = pvRight.ghosts.get(ids.fence)!;
  assert.equal(gRight.start, "2026-01-14", "clamps at 1d without crossing finish");
  assert.equal(gRight.finish, "2026-01-14");
  assert.equal(shrinkRight.writes.find((w) => w.columnId === col(curSheet, "duration"))?.value, "1d");
});

test("⛔ start-edge drag earlier than logic allows stops at predecessor/project limit and writes nothing", () => {
  const { sheet, ids } = site();
  const res = scheduleSheet(sheet)!;
  const blocked = planBarDrag({
    sheet,
    result: res,
    drag: { rowId: ids.blinding, zone: "resize-start", dxDays: -2 },
    earliest: logicEarliest(sheet, ids.blinding),
    nameOf: rowNameOf(sheet),
  })!;
  assert.ok(blocked);
  assert.deepEqual(blocked.writes, []);
  assert.equal(blocked.tone, "refusal");
  assert.match(blocked.limitNote ?? "", /waiting on Excavate/);
});

test("start-edge drag works on manual rows and elapsed durations", () => {
  const { sheet: base, ids } = site();
  const sCol = col(base, "scheduling");
  const stCol = col(base, "start");
  const dCol = col(base, "duration");
  const manualElapsed = withWrites(base, [
    { rowId: ids.fence, columnId: sCol, value: "manual" },
    { rowId: ids.fence, columnId: stCol, value: "2026-01-10" },
    { rowId: ids.fence, columnId: dCol, value: "3ed" },
  ]);
  const res = scheduleSheet(manualElapsed)!;
  const f0 = res.tasks.get(ids.fence)!;
  assert.equal(f0.start, "2026-01-10");
  assert.equal(f0.finish, "2026-01-12");

  const p = planBarDrag({
    sheet: manualElapsed,
    result: res,
    drag: { rowId: ids.fence, zone: "resize-start", dxDays: -2 },
    earliest: null,
    nameOf: rowNameOf(manualElapsed),
  })!;
  assert.deepEqual(p.writes, [
    { rowId: ids.fence, columnId: stCol, value: "2026-01-08" },
    { rowId: ids.fence, columnId: dCol, value: "5ed" },
  ]);
});
