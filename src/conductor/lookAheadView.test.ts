/**
 * §5.5's look-ahead at the ACTION boundary (2026-10-03): remembered settings, the main view's
 * look-ahead mode and its exact restore, and the wall print.
 *
 * ⚠ The dock is a FAKE bridge that records what it was asked to do. The real one is dockview inside
 * `App`, which this suite cannot mount; what matters here is that entering captures the dock and
 * leaving hands back exactly what was captured — the probe drives the real thing.
 *
 * The demo programme: no data date (so the window rolls from the project start, 2026-01-05), a
 * chain Excavate → Blinding → Rebar and formwork → …, nothing progressed.
 */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { demoSheet } from "../model/factory";
import { setDockBridge, setOpenPanel, setShowCalendar } from "../model/viewSurfaces";
import { DockLayoutSchema, type DockLayout } from "../model/workspace";

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String(r.ok ? "" : r.error)}`);
  return r.result as T;
};
const run = async <T = Record<string, unknown>,>(name: string, params: Record<string, unknown> = {}) =>
  ok<T>(await conductor.dispatch(name, params));

const store = () => useSheetStore.getState();

/** What the fake dock was asked to do. */
let applied: DockLayout[] = [];
let captures = 0;
let opened: string[] = [];
let calendarShown = 0;
const BEFORE = DockLayoutSchema.parse({ panels: ["schedule", "detail", "board"], active: "board", detailHeight: 0.3 });
/** What the dock looks like on any LATER capture — the look-ahead's own dock, which Exit must never restore. */
const DURING = DockLayoutSchema.parse({ panels: ["schedule", "detail", "calendar"], active: "calendar", detailHeight: 0.3 });

beforeEach(() => {
  useResourcePoolStore.setState({ pool: [] });
  store().setSheet(demoSheet());
  // ⚠ `setSheet` keeps the view; a DIFFERENT schedule leaves the mode (`replacingDocument`), but the
  // divider is reset by hand and the rest belt-and-braces, so no test inherits another's state.
  store().exitLookAhead();
  store().stepLookAhead(0, true);
  store().setSplitRatio(null);
  applied = [];
  captures = 0;
  opened = [];
  calendarShown = 0;
  setDockBridge({
    capture: () => {
      captures++;
      return captures === 1 ? BEFORE : DURING;
    },
    apply: (d) => void applied.push(d),
  });
  setOpenPanel((id) => void opened.push(id));
  setShowCalendar(() => {
    calendarShown++;
    return "opened";
  });
});

// ── remembered settings ──────────────────────────────────────────────────────

test("settings are REMEMBERED on the schedule, mark it unsaved, and are not an undo step", async () => {
  const pastBefore = store().past.length;
  useSheetStore.setState({ dirty: false });
  const out = await run<{ length: string; window: string }>("schedule.setLookAhead", { weeks: 6, start: "nextMonday", includePredecessors: false });
  assert.equal(out.length, "6 weeks");
  assert.deepEqual(
    { length: store().sheet.lookAhead.length, unit: store().sheet.lookAhead.unit, start: store().sheet.lookAhead.start, inc: store().sheet.lookAhead.includePredecessors },
    { length: 6, unit: "weeks", start: "nextMonday", inc: false },
  );
  assert.equal(store().dirty, true, "a changed setting must be saved, so the file is unsaved");
  assert.equal(store().past.length, pastBefore, "choosing a window put a step on the undo stack");
});

test("undoing a later EDIT does not roll the look-ahead back", async () => {
  await run("schedule.setLookAhead", { days: 10 });
  const s = store().sheet;
  store().setCell(s.rows[0].id, s.columns[0].id, "Renamed");
  await run("schedule.setLookAhead", { weeks: 8 });
  store().undo();
  assert.equal(store().sheet.rows[0].cells[s.columns[0].id], s.rows[0].cells[s.columns[0].id], "the control: the edit WAS undone");
  assert.deepEqual([store().sheet.lookAhead.length, store().sheet.lookAhead.unit], [8, "weeks"], "undo rolled the look-ahead back with the edit");
  store().redo();
  assert.deepEqual([store().sheet.lookAhead.length, store().sheet.lookAhead.unit], [8, "weeks"], "and redo must not either");
});

test("a set call refuses what it cannot honour, and writes nothing", async () => {
  const before = JSON.stringify(store().sheet.lookAhead);
  const both = await run<{ error?: string }>("schedule.setLookAhead", { weeks: 2, days: 3 });
  assert.match(both.error ?? "", /weeks or in days/);
  const gone = await run<{ error?: string }>("schedule.setLookAhead", { groupBy: "col_nope" });
  assert.match(gone.error ?? "", /No column/);
  assert.equal(JSON.stringify(store().sheet.lookAhead), before);
  // ⚠ Out-of-range lengths never reach the handler: the schema refuses them.
  const r = await conductor.dispatch("schedule.setLookAhead", { weeks: 0 });
  assert.equal(r.ok, false);
});

test("the READ action takes a call's own days, start and predecessors — without saving them", async () => {
  // Mutation sweep 2026-10-06: `settingsWith`'s overrides were never driven one at a time.
  const before = JSON.stringify(store().sheet.lookAhead);
  const days = await run<{ length: string; error?: string }>("schedule.lookAhead", { days: 10 });
  assert.equal(days.error, undefined, "days alone is a window, not 'weeks and days'");
  assert.equal(days.length, "10 days");
  const today = await run<{ anchoredTo: string }>("schedule.lookAhead", { start: "today" });
  assert.match(today.anchoredTo, /^today \(/);
  const plain = await run<{ anchoredTo: string }>("schedule.lookAhead", {});
  assert.doesNotMatch(plain.anchoredTo, /^today/, "control: the remembered start is not today");
  type La = { groups: { rows: { reason: string }[] }[] };
  const reasons = (la: La) => la.groups.flatMap((g) => g.rows.map((r) => r.reason));
  const withPreds = await run<La>("schedule.lookAhead", { weeks: 1, offsetWeeks: 3, includePredecessors: true });
  const without = await run<La>("schedule.lookAhead", { weeks: 1, offsetWeeks: 3, includePredecessors: false });
  assert.ok(reasons(withPreds).includes("predecessor"), `control: this window has predecessors to bring (${reasons(withPreds).join(",")})`);
  assert.ok(!reasons(without).includes("predecessor"), "off: none are brought");
  assert.ok(reasons(await run<La>("schedule.lookAhead", { weeks: 1, offsetWeeks: 3 })).includes("predecessor"), "omitted: the remembered setting (on)");
  assert.equal(JSON.stringify(store().sheet.lookAhead), before, "a read writes nothing");
});

test("groupBy is written when given — a column, then null for one list — and left alone when not", async () => {
  // Mutation sweep 2026-10-06: no test had set the grouping through the action.
  const col = store().sheet.columns.find((c) => c.system === "duration")!.id;
  await run("schedule.setLookAhead", { groupBy: col });
  assert.equal(store().sheet.lookAhead.groupBy, col);
  await run("schedule.setLookAhead", { weeks: 3 });
  assert.equal(store().sheet.lookAhead.groupBy, col, "a call that does not name groupBy keeps it");
  await run("schedule.setLookAhead", { groupBy: null });
  assert.equal(store().sheet.lookAhead.groupBy, null, "null is one list");
});

test("the step is NOT saved: it moves the window and the answer names it", async () => {
  const a = await run<{ window: string; anchoredTo: string; offsetWeeks: number }>("schedule.setLookAhead", { step: 1 });
  assert.equal(a.offsetWeeks, 1);
  assert.equal(a.window, "2026-01-12 → 2026-02-01");
  assert.match(a.anchoredTo, /stepped 1 week later/);
  await run("schedule.setLookAhead", { step: 1 });
  assert.equal(store().view.lookAhead.offsetWeeks, 2);
  const back = await run<{ window: string }>("schedule.setLookAhead", { offsetWeeks: 0 });
  assert.equal(back.window, "2026-01-05 → 2026-01-25");
  assert.ok(!("offsetWeeks" in store().sheet.lookAhead), "the step leaked into the saved settings");
});

test("a read with no parameters answers from the REMEMBERED window; a read's overrides are not saved", async () => {
  await run("schedule.setLookAhead", { weeks: 1 });
  const remembered = await run<{ window: string; length: string }>("schedule.lookAhead");
  assert.equal(remembered.window, "2026-01-05 → 2026-01-11");
  const asked = await run<{ window: string }>("schedule.lookAhead", { weeks: 3 });
  assert.equal(asked.window, "2026-01-05 → 2026-01-25");
  assert.equal(store().sheet.lookAhead.length, 1, "a READ wrote the setting");
});

// ── the main view's look-ahead mode ─────────────────────────────────────────

test("Show in Gantt: captures the dock, brings the schedule forward, and shows the mode", async () => {
  const out = await run<{ on: boolean; in: string; rows: number }>("view.lookAhead", { in: "gantt" });
  assert.equal(out.on, true);
  assert.equal(out.in, "gantt");
  assert.ok(out.rows > 0);
  assert.equal(captures, 1);
  assert.deepEqual(opened, ["schedule"]);
  assert.equal(store().view.lookAhead.showing?.target, "gantt");
});

test("Exit restores the view EXACTLY — the dock as captured, and nothing in the view moved", async () => {
  // A view with a filter, a sort and a grouping somebody had set up.
  const s = store().sheet;
  store().setSearch("Pour");
  store().setSort([{ columnId: s.columns[0].id, dir: "desc" }]);
  const viewBefore = store().view;
  await run("view.lookAhead", { in: "gantt", weeks: 2 });
  const out = await run<{ on: boolean; restored: boolean }>("view.lookAhead", { on: false });
  assert.deepEqual(out, { on: false, restored: true });
  assert.deepEqual(applied, [BEFORE], "the dock was not handed back as it was captured");
  const v = store().view;
  assert.equal(v.search, viewBefore.search);
  assert.deepEqual(v.sort, viewBefore.sort);
  assert.equal(v.lookAhead.showing, null);
  // Leaving twice is not an error, and restores nothing a second time.
  const again = await run<{ on: boolean; note?: string }>("view.lookAhead", { on: false });
  assert.match(again.note ?? "", /not showing/);
  assert.equal(applied.length, 1);
});

test("a divider at the grid-only extreme is opened for the Gantt, and put back on Exit", async () => {
  store().setSplitRatio(1);
  await run("view.lookAhead", {});
  assert.equal(store().view.splitRatio, null, "the Gantt the button promised is hidden behind the grid");
  await run("view.lookAhead", { on: false });
  assert.equal(store().view.splitRatio, 1);
  // The control: a divider that already shows the timeline is left alone.
  store().setSplitRatio(0.3);
  await run("view.lookAhead", {});
  assert.equal(store().view.splitRatio, 0.3);
  await run("view.lookAhead", { on: false });
  // ON the threshold: 0.95 is the grid-only extreme too (mutation sweep 2026-10-06).
  store().setSplitRatio(0.95);
  await run("view.lookAhead", {});
  assert.equal(store().view.splitRatio, null, "0.95 hides the Gantt as surely as 1 does");
  await run("view.lookAhead", { on: false });
  assert.equal(store().view.splitRatio, 0.95);
});

test("Show in Calendar shows the calendar without toggling it; switching keeps the FIRST restore point", async () => {
  await run("view.lookAhead", { in: "gantt" });
  await run("view.lookAhead", { in: "calendar" });
  assert.equal(calendarShown, 1);
  assert.equal(store().view.lookAhead.showing?.target, "calendar");
  assert.deepEqual(store().view.lookAhead.showing?.restoreDock, BEFORE);
  await run("view.lookAhead", { on: false });
  assert.deepEqual(applied, [BEFORE], "Exit after switching surfaces went back to the Gantt look-ahead, not to before it");
});

test("applying a saved view underneath does not drop the mode — it is a mode OVER the view", async () => {
  const id = store().saveView("Plain");
  await run("view.lookAhead", {});
  store().applyView(id);
  assert.equal(store().view.lookAhead.showing?.target, "gantt");
});

test("window parameters on view.lookAhead are applied and remembered first", async () => {
  const out = await run<{ window: string }>("view.lookAhead", { weeks: 1, offsetWeeks: 1 });
  assert.equal(out.window, "2026-01-12 → 2026-01-18");
  assert.equal(store().sheet.lookAhead.length, 1);
});

test("no schedule, no look-ahead mode", async () => {
  store().setSheet({ ...demoSheet(), scheduleEnabled: false });
  const out = await run<{ error?: string }>("view.lookAhead", {});
  assert.match(out.error ?? "", /no schedule/);
  assert.equal(store().view.lookAhead.showing, null);
});

// ── replacing the schedule leaves the mode (2026-10-03) ───────────────
//
// ⚠ Every door, through the action an agent or a menu would use where one exists: the fix lives in
// the STORE (`replacingDocument`), and a test that called the store directly for all of them would
// not notice an action that installed a sheet some other way.

/**
 * Into look-ahead mode, a week stepped. ⚠ From a grid-only divider: in the GANTT the mode has to
 * open it (`restoreSplit`), which is what makes the divider's restore observable.
 */
async function inTheMode(into: "gantt" | "calendar" = "calendar") {
  store().setSplitRatio(1);
  await run("view.lookAhead", { in: into, offsetWeeks: 1 });
  assert.equal(store().view.lookAhead.showing?.target, into, "control: the mode is on");
  if (into === "gantt") assert.equal(store().view.splitRatio, null, "control: the mode opened the divider");
  applied = [];
  return store().documentEpoch;
}

/** Off, the dock and divider put back as Exit would, the step gone, and the epoch moved on. */
function assertLeft(door: string, epochBefore: number) {
  assert.equal(store().view.lookAhead.showing, null, `${door} left look-ahead mode on over a different schedule`);
  assert.equal(store().view.lookAhead.offsetWeeks, 0, `${door} carried the old schedule's step across`);
  assert.deepEqual(applied, [BEFORE], `${door} did not put the dock back as the look-ahead found it`);
  assert.ok(store().documentEpoch > epochBefore, `${door} did not move documentEpoch, so the panel's export message stays`);
}

test("opening the WORKED EXAMPLE leaves look-ahead mode and puts the dock back", async () => {
  const epoch = await inTheMode("gantt");
  await run("file.openDemo");
  assertLeft("file.openDemo", epoch);
  // ⚠ `setSheet` keeps the view, so the divider is put back by the store, not by a fresh view.
  assert.equal(store().view.splitRatio, 1, "the divider the look-ahead opened was not put back");
});

test("NEW schedule leaves look-ahead mode and puts the dock back", async () => {
  const epoch = await inTheMode();
  await run("file.new");
  assertLeft("file.new", epoch);
});

test("an IMPORT leaves look-ahead mode and puts the dock back", async () => {
  const epoch = await inTheMode("gantt");
  await run("file.importDelimited", { text: "Name,Duration\nDig,5d\n" });
  assertLeft("file.importDelimited", epoch);
  assert.equal(store().view.splitRatio, 1, "replaceSheet keeps the view, so the store must restore the divider");
});

test("restoring a BACKUP (open as new) leaves look-ahead mode — even though the schedule keeps its id", async () => {
  const epoch = await inTheMode();
  // ⚠ The SAME sheet id: a restored backup is the same schedule, so an id check alone would miss it.
  store().openAsNew({ sheet: store().sheet, path: "", json: false }, "Restored");
  assertLeft("openAsNew", epoch);
});

test("undoing back across an opened schedule leaves the mode too", async () => {
  await run("file.openDemo");
  const epoch = await inTheMode();
  store().undo();
  assertLeft("undo across schedules", epoch);
  captures = 0;
  const again = await inTheMode();
  store().redo();
  assertLeft("redo across schedules", again);
});

test("the control: an EDIT committed as a whole sheet — moving the data date — keeps the mode", async () => {
  // `setSheet` is also how `schedule.setDataDate` commits. Same schedule, so the mode stays.
  const epoch = await inTheMode();
  const out = ok<{ applied: boolean }>(await conductor.dispatch("schedule.setDataDate", { date: "2026-01-07", apply: true }, { consent: "proposal" }));
  assert.equal(out.applied, true, "control: the data date moved");
  assert.equal(store().view.lookAhead.showing?.target, "calendar", "moving the data date threw the look-ahead out");
  assert.equal(store().view.lookAhead.offsetWeeks, 1);
  assert.deepEqual(applied, [], "the dock was touched");
  assert.equal(store().documentEpoch, epoch, "an edit is not a replacement");
});

// ── the wall print ──────────────────────────────────────────────────────────

test("the wall print is a real PDF: the wall sheet, then the constraints list", async () => {
  const out = await run<{ base64: string; filename: string; artifact: string; pages: number; wallSheets: number; printSize: string; window: string }>(
    "schedule.exportLookAheadPdf",
  );
  const bytes = Uint8Array.from(atob(out.base64), (c) => c.charCodeAt(0));
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-");
  assert.equal(out.artifact, "pdf");
  assert.match(out.filename, /look-ahead 2026-01-05\.pdf$/);
  assert.equal(out.printSize, "a1", "large format by default");
  assert.equal(out.wallSheets, 1, "ONE page wide — a wall sheet, not a tiled set");
  assert.ok(out.pages > out.wallSheets, "the constraints list follows the wall sheet");
  assert.equal(out.window, "2026-01-05 → 2026-01-25");
  // The remembered print size, and an override that is not saved.
  await run("schedule.setLookAhead", { printSize: "a0" });
  assert.equal((await run<{ printSize: string }>("schedule.exportLookAheadPdf")).printSize, "a0");
  assert.equal((await run<{ printSize: string }>("schedule.exportLookAheadPdf", { printSize: "a3" })).printSize, "a3");
  assert.equal(store().sheet.lookAhead.printSize, "a0");
});
