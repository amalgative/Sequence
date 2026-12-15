/**
 * Lengthening and shortening a task by keyboard — `./nudge.ts`'s `planResize` / `resizeRow`, the
 * `row.resize` action, and the Calendar's `Alt`+`Shift`+`=` / `-` (0.6.6). Plus the snap sentence a
 * keyboard MOVE now carries (`row.nudge` through `previewDrag`).
 *
 * ⚠ A resize must be the finish-edge DRAG and nothing else, so each case is asserted against the
 * drag's own planner where they could drift, and by what the engine does with the written sheet.
 * Each was broken in the source and watched go red (`tools/mutation-control.mjs`).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { planResize, resizeRow, nudgeRow, MILESTONE_RESIZE_REFUSAL } from "./nudge";
import { planBarDrag } from "./dragPreview";
import { rowNameOf, SUMMARY_REFUSAL } from "../scheduleMove";
import { scheduleSheet } from "../../engine/bridge";
import { createRow, createScheduleSheet } from "../../model/factory";
import { findSystemColumn, type Sheet } from "../../model";
import { useSheetStore } from "../../store/sheetStore";
import { useNoticeStore } from "../../state/noticeStore";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_SETTINGS } from "../../engine/settings/schema";
import { conductor } from "../../conductor/actions";
import { resizeBar, setBarResizer, NO_NUDGER } from "../../model/barNudgeSurface";

useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
const col = (sheet: Sheet, k: string) => findSystemColumn(sheet.columns, k as never)!.id;

/** Dig 5d → Pour 2d; One 1d; Gate 0d; under a Site summary. Monday 5 January 2026. */
function site(extra: (c: (k: string) => string) => Record<string, Record<string, unknown>> = () => ({})) {
  const base = createScheduleSheet();
  const name = base.columns[0]!.id;
  const c = (k: string) => col(base, k);
  const more = extra(c);
  const summary = createRow({ [name]: "Site" });
  const dig = { ...createRow({ [name]: "Dig", [c("duration")]: "5d", ...(more.Dig ?? {}) }), parentId: summary.id };
  const pour = { ...createRow({ [name]: "Pour", [c("duration")]: "2d", [c("predecessors")]: [`${dig.id}:FS:0`] }), parentId: summary.id };
  const one = createRow({ [name]: "One", [c("duration")]: "1d" });
  const gate = createRow({ [name]: "Gate", [c("duration")]: "0d" });
  const sheet: Sheet = { ...base, schedule: { ...base.schedule, projectStart: "2026-01-05" }, rows: [summary, dig, pour, one, gate] as Sheet["rows"] };
  return { sheet, ids: { summary: summary.id as string, dig: dig.id as string, pour: pour.id as string, one: one.id as string, gate: gate.id as string } };
}

const plan = (sheet: Sheet, rowId: string, days: number) =>
  planResize({ sheet, result: scheduleSheet(sheet)!, rowId, days, nameOf: rowNameOf(sheet), today: "2030-01-01" });

test("⛔ a resize by N writes exactly what dragging the finish edge N columns on the Gantt writes", () => {
  const { sheet, ids } = site();
  const result = scheduleSheet(sheet)!;
  for (const days of [1, 2, -2]) {
    const key = plan(sheet, ids.dig, days);
    const drag = planBarDrag({ sheet, result, drag: { rowId: ids.dig, zone: "resize-finish", dxDays: days }, nameOf: rowNameOf(sheet), today: "2030-01-01" })!;
    assert.deepEqual(key.writes, drag.writes, `${days}`);
  }
  assert.deepEqual(plan(sheet, ids.dig, 2).writes.map((w) => [w.columnId, w.value]), [[col(sheet, "duration"), "7d"]]);
  assert.equal(plan(sheet, ids.dig, -2).writes[0]?.value, "3d");
});

test("⛔ a summary and a milestone are refused in words, and write nothing", () => {
  const { sheet, ids } = site();
  const s = plan(sheet, ids.summary, 1);
  assert.deepEqual(s.writes, []);
  assert.equal(s.text, SUMMARY_REFUSAL);
  const m = plan(sheet, ids.gate, 1);
  assert.deepEqual(m.writes, [], "a milestone is not turned into a one-day task");
  assert.equal(m.text, MILESTONE_RESIZE_REFUSAL);
});

test("⛔ shortening a one-day task is refused — not a write of the value it already holds", () => {
  const { sheet, ids } = site();
  const p = plan(sheet, ids.one, -1);
  assert.deepEqual(p.writes, [], "an Undo for a press that changed nothing would be a lie");
  assert.equal(p.tone, "refusal");
  assert.match(p.text, /as short as it can be/);
  // Control: lengthening it does write.
  assert.equal(plan(sheet, ids.one, 1).writes[0]?.value, "2d");
});

test("⛔ a FINISHED task's resize moves its Actual finish, as its finish edge does", () => {
  const { sheet, ids } = site((c) => ({ Dig: { [c("actualStart")]: "2026-01-05", [c("actualFinish")]: "2026-01-09" } }));
  const p = plan(sheet, ids.dig, 1);
  assert.deepEqual(p.writes.map((w) => [w.columnId, w.value]), [[col(sheet, "actualFinish"), "2026-01-10"]]);
});

test("⛔ row.resize: one undo step, the notice says what changed with Undo, and what follows moves by logic", async () => {
  const { sheet, ids } = site();
  useSheetStore.getState().setSheet(sheet);
  const before = useSheetStore.getState().past.length;
  const r = await conductor.dispatch("row.resize", { days: 2, rowId: ids.dig });
  assert.ok(r.ok);
  assert.equal((r.result as { changed: boolean }).changed, true);
  const st = useSheetStore.getState();
  assert.equal(st.past.length, before + 1, "one history entry");
  assert.equal(st.sheet.rows.find((x) => x.id === ids.dig)!.cells[col(sheet, "duration")], "7d");
  assert.equal(st.derived!.tasks.get(ids.pour)!.start, "2026-01-14", "Pour follows Dig's new finish");
  const notice = useNoticeStore.getState();
  assert.match(JSON.stringify(notice), /Dig: duration 7d\./);
  st.undo();
  assert.equal(useSheetStore.getState().sheet.rows.find((x) => x.id === ids.dig)!.cells[col(sheet, "duration")], "5d");
});

test("row.resize with no row selected says so; with the selection it uses the selected row", async () => {
  const { sheet, ids } = site();
  useSheetStore.getState().setSheet(sheet);
  useSheetStore.getState().select(null as never, null as never);
  const none = await conductor.dispatch("row.resize", { days: 1 });
  assert.match(String((none as { result?: { error?: string } }).result?.error), /Select a task first/);
  useSheetStore.getState().select(ids.one as never, null as never);
  await conductor.dispatch("row.resize", { days: 1 });
  assert.equal(useSheetStore.getState().sheet.rows.find((x) => x.id === ids.one)!.cells[col(sheet, "duration")], "2d");
});

test("⛔ a LOCKED task is refused by row.resize in the drag's words — nothing written, no Undo", async () => {
  const { sheet, ids } = site();
  useSheetStore.getState().setSheet({ ...sheet, lockedRows: [ids.dig] } as Sheet);
  const out = resizeRow(ids.dig, 1);
  assert.equal(out.moved, false);
  assert.match(out.text, /locked/);
  assert.equal(useSheetStore.getState().sheet.rows.find((x) => x.id === ids.dig)!.cells[col(sheet, "duration")], "5d");
});

test("without the schedule's drawing code loaded, row.resize refuses rather than doing nothing", () => {
  setBarResizer(null);
  try {
    assert.equal(resizeBar("r", 1).text, NO_NUDGER);
  } finally {
    setBarResizer(resizeRow);
  }
});

test("⛔ a keyboard MOVE onto a Saturday says the Saturday is not worked — the drag's snap sentence", () => {
  const { sheet, ids } = site();
  useSheetStore.getState().setSheet(sheet);
  // Monday 5 January + 5 = Saturday the 10th; the engine starts Dig on Monday the 12th.
  const out = nudgeRow(ids.dig, 5);
  assert.equal(out.moved, true);
  assert.match(out.text, /is not a working day on the project calendar — Dig starts/);
  assert.equal(useSheetStore.getState().derived!.tasks.get(ids.dig)!.start, "2026-01-12");
  // Control: a weekday press says nothing of the kind.
  useSheetStore.getState().setSheet(sheet);
  assert.doesNotMatch(nudgeRow(ids.dig, 1).text, /not a working day/);
});
