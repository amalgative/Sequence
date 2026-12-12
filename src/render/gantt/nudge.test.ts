/**
 * Moving a bar a day from the keyboard — `./nudge.ts`, the `row.nudge` action, and the timeline's
 * `Alt`+`Shift`+`←`/`→` (2026-10-03).
 *
 * ⚠ A nudge must be a one-day DRAG and nothing else, so each rule is asserted by what the ENGINE
 * does with the written sheet, and against the drag's own planner where they could drift.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { planNudge, nudgeRow } from "./nudge";
import { planBarDrag, withWrites } from "./dragPreview";
import { logicEarliest, rowNameOf, SUMMARY_REFUSAL } from "../scheduleMove";
import { scheduleSheet } from "../../engine/bridge";
import { createRow, createScheduleSheet } from "../../model/factory";
import { findSystemColumn, type Sheet } from "../../model";
import { useSheetStore } from "../../store/sheetStore";
import { useNoticeStore } from "../../state/noticeStore";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_SETTINGS } from "../../engine/settings/schema";
import { canUndoNotice, undoNotice } from "../../ui/noticeUndo";
import { conductor } from "../../conductor/actions";
import { KeyRegistry } from "../../keys/registry";
import { DEFAULT_BINDINGS } from "../../keys/defaults";
import { parseChord } from "../../keys/chord";
import { describe } from "../../ui/resultSentence";
import { NO_NUDGER, setBarNudger } from "../../model/barNudgeSurface";

const col = (sheet: Sheet, k: string) => findSystemColumn(sheet.columns, k as never)!.id;
const FAR_TODAY = "2030-06-01";

/** Excavate (5d) → Blinding (2d), Fence (3d) unlinked; under a Site summary. Project start Mon 5 Jan 2026. */
function site(opts: { dataDate?: string | null; excavate?: Record<string, string>; manual?: boolean } = {}) {
  const base = createScheduleSheet();
  const name = base.columns[0].id;
  const dur = col(base, "duration");
  const pred = col(base, "predecessors");
  const extra: Record<string, string> = {};
  for (const [k, v] of Object.entries(opts.excavate ?? {})) extra[col(base, k)] = v;
  const summary = createRow({ [name]: "Site" });
  const excavate = { ...createRow({ [name]: "Excavate", [dur]: "5d", ...extra }), parentId: summary.id };
  const blinding = {
    ...createRow({ [name]: "Blinding", [dur]: "2d", [pred]: [`${excavate.id}:FS:0`], ...(opts.manual ? { [col(base, "scheduling")]: "manual" } : {}) }),
    parentId: summary.id,
  };
  const fence = createRow({ [name]: "Fence", [dur]: "3d" });
  const sheet: Sheet = {
    ...base,
    schedule: { ...base.schedule, projectStart: "2026-01-05", dataDate: opts.dataDate ?? null },
    rows: [summary, excavate, blinding, fence] as Sheet["rows"],
  };
  return { sheet, summary: summary.id as string, excavate: excavate.id as string, blinding: blinding.id as string, fence: fence.id as string };
}

function nudge(sheet: Sheet, rowId: string, days: number, earliestOf?: Parameters<typeof planNudge>[0]["earliestOf"]) {
  const result = scheduleSheet(sheet)!;
  return { result, plan: planNudge({ sheet, result, rowId, days, nameOf: rowNameOf(sheet), today: FAR_TODAY, ...(earliestOf ? { earliestOf } : {}) }) };
}
const writes = (sheet: Sheet, p: { writes: { columnId: string; value: string }[] }) => {
  const kinds = ["actualStart", "actualFinish", "constraint", "constraintDate", "duration", "start"];
  return Object.fromEntries(p.writes.map((w) => [kinds.find((k) => col(sheet, k) === w.columnId) ?? w.columnId, String(w.value)]));
};

test("an UNSTARTED auto row: one day later is a Start No Earlier Than the next day — and its successor follows", () => {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  const { sheet, excavate, blinding } = site();
  const { result, plan } = nudge(sheet, excavate, 1);
  assert.equal(result.tasks.get(excavate)!.start, "2026-01-05", "control: Excavate starts Mon 5 Jan");
  assert.deepEqual(writes(sheet, plan), { constraint: "startNoEarlierThan", constraintDate: "2026-01-06" });
  assert.equal(plan.tone, "info");
  const after = scheduleSheet(withWrites(sheet, plan.writes))!;
  assert.equal(after.tasks.get(excavate)!.start, "2026-01-06");
  assert.notEqual(after.tasks.get(blinding)!.start, result.tasks.get(blinding)!.start, "what follows moves with it");
});

test("⛔ a nudge writes EXACTLY what a one-day drag writes, both ways, on every kind of row", () => {
  const cases = [
    site(),
    site({ dataDate: "2026-01-14", excavate: { actualStart: "2026-01-05" } }),
    site({ dataDate: "2026-01-14", excavate: { actualStart: "2026-01-05", actualFinish: "2026-01-09" } }),
  ];
  for (const { sheet, excavate, blinding } of cases) {
    for (const rowId of [excavate, blinding]) {
      for (const days of [1, -1]) {
        const result = scheduleSheet(sheet)!;
        const unstarted = result.tasks.get(rowId)!.status === "notStarted";
        const drag = planBarDrag({
          sheet,
          result,
          drag: { rowId, zone: "move", dxDays: days },
          earliest: days < 0 && unstarted ? logicEarliest(sheet, rowId) : null,
          nameOf: rowNameOf(sheet),
          today: FAR_TODAY,
        })!;
        const { plan } = nudge(sheet, rowId, days);
        assert.deepEqual(plan, drag, `${rowId} by ${days}`);
      }
    }
  }
});

test("a STARTED row moves its actual start; a FINISHED row moves both actuals", () => {
  const started = site({ dataDate: "2026-01-14", excavate: { actualStart: "2026-01-05" } });
  assert.deepEqual(writes(started.sheet, nudge(started.sheet, started.excavate, 1).plan), { actualStart: "2026-01-06" });
  const done = site({ dataDate: "2026-01-14", excavate: { actualStart: "2026-01-05", actualFinish: "2026-01-09" } });
  assert.deepEqual(writes(done.sheet, nudge(done.sheet, done.excavate, -1).plan), { actualStart: "2026-01-04", actualFinish: "2026-01-08" });
});

test("⚠ earlier is STOPPED at its logic, with the reason — and the logic limit is asked only for an earlier, unstarted move", () => {
  const { sheet, blinding, excavate } = site();
  const asked: string[] = [];
  const spy = (s: Sheet, id: string) => (asked.push(id), logicEarliest(s, id));
  const { plan } = nudge(sheet, blinding, -1, spy);
  assert.deepEqual(plan.writes, [], "Blinding already starts as early as Excavate allows");
  assert.equal(plan.tone, "refusal");
  assert.match(plan.text, /^Can't start before 2026-01-12 — waiting on Excavate\.$/);
  assert.deepEqual(asked, [blinding]);
  nudge(sheet, blinding, 1, spy);
  const started = site({ dataDate: "2026-01-14", excavate: { actualStart: "2026-01-05" } });
  nudge(started.sheet, started.excavate, -1, spy);
  assert.deepEqual(asked, [blinding], "not for a move later, nor for a started row (logic does not hold an actual)");
  void excavate;
});

test("an actual stops at the data date, saying so", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-09", excavate: { actualStart: "2026-01-05", actualFinish: "2026-01-09" } });
  const { plan } = nudge(sheet, excavate, 1);
  assert.deepEqual(plan.writes, []);
  assert.equal(plan.tone, "refusal");
  assert.match(plan.text, /data date/);
});

test("a summary is refused with the drag's own sentence; zero days moves nothing", () => {
  const { sheet, summary, excavate } = site();
  const { plan } = nudge(sheet, summary, 1);
  assert.deepEqual(plan.writes, []);
  assert.equal(plan.text, SUMMARY_REFUSAL);
  assert.deepEqual(nudge(sheet, excavate, 0).plan.writes, []);
});

/** The real store, the sheet installed, the notice cleared, the undo stack empty. */
function install(sheet: Sheet) {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useSheetStore.getState().replaceSheet(sheet);
  useSheetStore.setState({ past: [], future: [] });
  useNoticeStore.setState({ notice: null });
}

test("⛔⛔ each press is ONE undo step with an Undo notice that reverses exactly that press", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-05" });
  install(sheet);
  const first = useSheetStore.getState().sheet;
  const out1 = nudgeRow(excavate, 1);
  assert.equal(out1.moved, true);
  assert.equal(useSheetStore.getState().past.length, 1, "one press, one undo step — the constraint and its date together");
  const afterOne = useSheetStore.getState().sheet;
  assert.equal(nudgeRow(excavate, 1).moved, true);
  assert.equal(useSheetStore.getState().past.length, 2, "a second press is a second step");
  const notice = useNoticeStore.getState().notice!;
  assert.notEqual(notice.text, out1.text, "the notice is the SECOND press's, naming its own date");
  assert.match(notice.text, /^Excavate: Start No Earlier Than .+ — what follows it moves with it\.$/);
  assert.equal(canUndoNotice(notice, useSheetStore), true);
  assert.equal(undoNotice(notice, useSheetStore), true);
  assert.equal(useSheetStore.getState().sheet, afterOne, "Undo reverses the LAST press only");
  assert.notEqual(afterOne, first);
});

test("a nudge on a locked row writes nothing and says why", () => {
  const { sheet, excavate } = site({ dataDate: "2026-01-05" });
  install({ ...sheet, lockedRows: [excavate] } as Sheet);
  const out = nudgeRow(excavate, 1);
  assert.equal(out.moved, false);
  assert.equal(out.tone, "refusal");
  assert.match(out.text, /locked/);
  assert.equal(useSheetStore.getState().past.length, 0);
});

test("row.nudge through the conductor: the selected row by default; a refusal carries its reason as data", async () => {
  const { sheet, excavate, summary } = site({ dataDate: "2026-01-05" });
  install(sheet);
  const s = useSheetStore.getState();
  s.select(excavate as never, s.sheet.columns[0].id as never);
  const r = await conductor.dispatch("row.nudge", { days: 2 });
  assert.ok(r.ok);
  assert.equal((r.result as { moved: boolean }).moved, true);
  assert.equal(useSheetStore.getState().derived!.tasks.get(excavate)!.start, "2026-01-07", "the engine moved it two days");
  const refused = await conductor.dispatch("row.nudge", { days: 1, rowId: summary });
  assert.ok(refused.ok);
  assert.deepEqual(refused.result, { moved: false, row: summary, said: SUMMARY_REFUSAL });
  const zero = await conductor.dispatch("row.nudge", { days: 0 });
  assert.equal(zero.ok, false, "zero days is refused by the schema");
});

/**
 * ⚠⚠ The refusal was said TWICE from the menu bar and the palette (2026-10-03): once by the move's
 * notice, and again because the action returned it as `error`, which those surfaces print. Now the
 * notice says it and the result panel stays quiet — unless no notice could be shown at all.
 */
test("⛔ a refused nudge from a menu is said ONCE — in the notice — and the result panel stays quiet", async () => {
  const { sheet, summary } = site({ dataDate: "2026-01-05" });
  install(sheet);
  const said: string[] = [];
  const unsub = useNoticeStore.subscribe((s) => s.notice && said.push(s.notice.text));
  const r = await conductor.dispatch("row.nudge", { days: 1, rowId: summary });
  unsub();
  assert.deepEqual(said, [SUMMARY_REFUSAL], "the notice says it, once");
  assert.ok(r.ok);
  assert.deepEqual(describe("row.nudge", r.result), { kind: "quiet" }, "and the menu's result panel says nothing more");
  // Control: a refusal no notice showed IS the result panel's to say — or it would be said nowhere.
  setBarNudger(null);
  try {
    const none = await conductor.dispatch("row.nudge", { days: 1, rowId: summary });
    assert.ok(none.ok);
    assert.deepEqual(describe("row.nudge", none.result), { kind: "error", text: NO_NUDGER });
  } finally {
    setBarNudger(nudgeRow);
  }
});

test("nudgeRow's early refusals go through the notice too — the promise the action relies on", () => {
  const { sheet } = site({ dataDate: "2026-01-05" });
  install(sheet);
  const out = nudgeRow("row_gone", 1);
  assert.deepEqual(out, { moved: false, text: "That row no longer exists.", tone: "refusal", shown: true });
  assert.equal(useNoticeStore.getState().notice?.text, "That row no longer exists.");
});

test("Alt+Shift+←/→ is row.nudge ∓1 on the timeline, and stays Outdent/Indent on the grid", () => {
  const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], { mac: false });
  const right = parseChord("Alt+Shift+→")!;
  const left = parseChord("Alt+Shift+←")!;
  const timeline = { app: true, timeline: true, grid: false, editing: false };
  const grid = { app: true, timeline: false, grid: true, editing: false };
  assert.equal(r.resolve(right, timeline)?.command, "row.nudge");
  assert.deepEqual(r.resolve(right, timeline)?.args, { days: 1 });
  assert.deepEqual(r.resolve(left, timeline)?.args, { days: -1 });
  assert.equal(r.resolve(right, grid)?.command, "row.indent");
  assert.equal(r.resolve(left, grid)?.command, "row.outdent");
  for (const chord of [left, right]) assert.equal(r.resolve(chord, { ...timeline, editing: true }), null, "never while a cell is being edited");
});

test("ScheduleView resolves the nudge BEFORE the Alt-arrow pan, and dispatches the action", () => {
  const src = readFileSync(fileURLToPath(new URL("../ScheduleView.tsx", import.meta.url)), "utf8");
  const nudgeAt = src.indexOf('if (binding?.command === "row.nudge")');
  const panAt = src.indexOf('if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight"))');
  assert.ok(nudgeAt > 0 && panAt > nudgeAt, "the pan's altKey test would swallow Alt+Shift if it came first");
  assert.match(src.slice(nudgeAt, panAt), /conductor\.dispatch\("row\.nudge", \{ days, rowId: current \}\)/);
  assert.match(src, /import "\.\/gantt\/nudge";/, "loading the nudge module is what publishes it to the action");
});
