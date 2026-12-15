/**
 * A saved view remembers the Board's axes and the Calendar's person — §6.3, §6.4, §6.8 (0.6.6).
 *
 * `saveView` records `boardViewStore` / `calendarViewStore` in the file's own shapes (`model/view.ts`,
 * schema 9, which 0.6.5 reads and keeps), and `applyView` restores them through
 * `state/savedViewSettings.ts`, falling back per setting where the sheet has moved.
 *
 * ⚠⚠ **Every restore below is checked against a store that was first moved somewhere ELSE.** A
 * restore asserted against the state the view was saved from passes with `applyView` doing nothing.
 *
 * ⚠ The "0.6.5-shaped reader" here is `ViewSchema` itself: `model/view.ts` came from next/0.6.5 and
 * this branch does not change it. Its settings are `.catch(undefined)`, so a shape the writer got
 * wrong is DROPPED rather than refused — which is why each test asserts the exact object that comes
 * back out of a file, never merely that the file opened.
 */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { useBoardViewStore, PEOPLE_SWIMLANES } from "../state/boardViewStore";
import { useCalendarViewStore, NOBODY_ASSIGNED } from "../state/calendarViewStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { boardAxes } from "../state/savedViewSettings";
import { ResourceSchema } from "../model/resource";
import { AssignmentSchema } from "../model/assignment";
import { ViewSchema } from "../model/view";
import { demoSheet } from "../model/factory";
import { newId, type ColumnId, type RowId } from "../model/ids";
import { deserialize, serialize } from "../io/amsq";

const s = () => useSheetStore.getState();
const board = () => useBoardViewStore.getState();
const calendar = () => useCalendarViewStore.getState();

const mason = ResourceSchema.parse({ id: "res_mason_views", kind: "person", name: "A. Mason" });
const chen = ResourceSchema.parse({ id: "res_chen_views", kind: "person", name: "B. Chen" });

let status: ColumnId;
let trade: ColumnId;

/** The demo sheet with two columns that can be lanes, Mason on a task, and both people in the pool. */
beforeEach(() => {
  s().setSheet(demoSheet());
  status = s().addColumn("Status", "dropdown")!;
  trade = s().addColumn("Trade", "dropdown")!;
  const leaf = s().sheet.rows.find((r) => !s().sheet.rows.some((c) => c.parentId === r.id))!;
  s().setResourcingEnabled(true);
  s().assign(leaf.id as RowId, AssignmentSchema.parse({ id: newId("assignment"), resourceId: mason.id }));
  useResourcePoolStore.setState({ pool: [mason, chen] });
  useBoardViewStore.setState({ lanesBy: null, swimlanesBy: "" });
  useCalendarViewStore.setState({ person: null });
});

/** Save a view, take it through a file, and put the reopened sheet in the store. */
function saveAndReopen(name = "Mason's board"): string {
  const id = s().saveView(name);
  s().setSheet(deserialize(serialize(s().sheet)));
  return id;
}
const viewNamed = (id: string) => s().sheet.views.find((v) => v.id === id)!;

test("⛔ save → reopen → apply restores the board's lanes, swimlanes by people, and the calendar's person", () => {
  board().setLanesBy(trade);
  board().setSwimlanesBy(PEOPLE_SWIMLANES);
  calendar().setPerson(mason.id);
  const id = saveAndReopen();

  // What the file holds, as the 0.6.5 reader gives it back — exact, so a dropped shape shows.
  assert.deepEqual(viewNamed(id).board, { lanes: trade, swimlanes: { by: "people" } });
  assert.deepEqual(viewNamed(id).calendar, { person: { show: "person", resourceId: mason.id } });

  // Somewhere else first, so a do-nothing apply cannot pass.
  useBoardViewStore.setState({ lanesBy: status, swimlanesBy: "" });
  useCalendarViewStore.setState({ person: NOBODY_ASSIGNED });
  s().applyView(id);
  assert.equal(board().lanesBy, trade);
  assert.equal(board().swimlanesBy, PEOPLE_SWIMLANES);
  assert.equal(calendar().person, mason.id);
});

test("⛔ a column swimlane and the 'nobody' filter round-trip too", () => {
  board().setLanesBy(status);
  board().setSwimlanesBy(trade);
  calendar().setPerson(NOBODY_ASSIGNED);
  const id = saveAndReopen();
  assert.deepEqual(viewNamed(id).board, { lanes: status, swimlanes: { by: "column", columnId: trade } });
  assert.deepEqual(viewNamed(id).calendar, { person: { show: "nobody" } });

  useBoardViewStore.setState({ lanesBy: trade, swimlanesBy: PEOPLE_SWIMLANES });
  useCalendarViewStore.setState({ person: mason.id });
  s().applyView(id);
  assert.deepEqual([board().lanesBy, board().swimlanesBy, calendar().person], [status, trade, NOBODY_ASSIGNED]);
});

test("⛔ no choice made saves as 'auto, none, everyone' — and applying it puts the screen back there", () => {
  const id = saveAndReopen();
  assert.deepEqual(viewNamed(id).board, { lanes: null, swimlanes: { by: "none" } });
  assert.deepEqual(viewNamed(id).calendar, { person: { show: "everyone" } });

  useBoardViewStore.setState({ lanesBy: trade, swimlanesBy: PEOPLE_SWIMLANES });
  useCalendarViewStore.setState({ person: mason.id });
  s().applyView(id);
  assert.deepEqual([board().lanesBy, board().swimlanesBy, calendar().person], [null, "", null]);
});

test("⛔ the store's sentinel strings never reach the file", () => {
  board().setSwimlanesBy(PEOPLE_SWIMLANES);
  calendar().setPerson(NOBODY_ASSIGNED);
  s().saveView("Sentinels");
  const text = serialize(s().sheet);
  assert.ok(!text.includes(PEOPLE_SWIMLANES) && !text.includes(NOBODY_ASSIGNED), "a sentinel string was written");
});

test("⛔ a view records what the board SHOWS: a swimlane equal to the lanes, or a gone column, saves as none", () => {
  // The store can hold a swimlane the board will not draw (the lanes column itself, or a deleted one).
  useBoardViewStore.setState({ lanesBy: trade, swimlanesBy: trade });
  const same = s().saveView("Same");
  useBoardViewStore.setState({ lanesBy: "col_gone", swimlanesBy: "col_also_gone" });
  const gone = s().saveView("Gone");
  assert.deepEqual(viewNamed(same).board, { lanes: trade, swimlanes: { by: "none" } });
  assert.deepEqual(viewNamed(gone).board, { lanes: null, swimlanes: { by: "none" } });
});

test("⚠ applying falls back per setting when the sheet has moved under the view", () => {
  board().setLanesBy(trade);
  board().setSwimlanesBy(status);
  const id = saveAndReopen();

  // The lane column is deleted: lanes fall back to auto, and the swimlane column survives as long
  // as it is not the column auto now picks.
  s().setSheet({ ...s().sheet, columns: s().sheet.columns.filter((c) => c.id !== trade) });
  useBoardViewStore.setState({ lanesBy: "col_elsewhere", swimlanesBy: PEOPLE_SWIMLANES });
  s().applyView(id);
  assert.equal(board().lanesBy, null, "a deleted lane column became auto");
  // Auto is now Status (the first groupable column left), so Status cannot also be the swimlanes.
  assert.equal(boardAxes(s().sheet, board()).laneColumnId, status);
  assert.equal(board().swimlanesBy, "", "a swimlane equal to the lanes became none");
});

test("⚠ a deleted swimlane column falls back to none, and the lanes it was saved with are kept", () => {
  board().setLanesBy(status);
  board().setSwimlanesBy(trade);
  const id = saveAndReopen();
  s().setSheet({ ...s().sheet, columns: s().sheet.columns.filter((c) => c.id !== trade) });
  useBoardViewStore.setState({ lanesBy: null, swimlanesBy: PEOPLE_SWIMLANES });
  s().applyView(id);
  assert.deepEqual([board().lanesBy, board().swimlanesBy], [status, ""]);
});

test("⚠ a person: kept while the pool or the sheet names them, everyone once nothing does", () => {
  const ghost = "res_ghost_views";
  calendar().setPerson(chen.id); // in the pool, on no task
  const inPool = s().saveView("Chen");
  calendar().setPerson(mason.id); // on a task — and, below, out of the pool
  const onTask = s().saveView("Mason");
  calendar().setPerson(ghost); // named by nothing
  const nobody = s().saveView("Ghost");
  s().setSheet(deserialize(serialize(s().sheet)));
  useResourcePoolStore.setState({ pool: [chen] });

  const applied = (id: string) => {
    useCalendarViewStore.setState({ person: NOBODY_ASSIGNED });
    s().applyView(id);
    return calendar().person;
  };
  assert.equal(applied(inPool), chen.id, "a person in the pool is restored");
  assert.equal(applied(onTask), mason.id, "a person still on a task is restored though the pool lost them");
  assert.equal(applied(nobody), null, "an id that names nobody falls back to everyone");
});

test("⛔ a view saved before 0.6.6 leaves the board and the calendar as they are", () => {
  const old = ViewSchema.parse({ id: newId("view"), name: "Old", type: "gantt", sheetId: s().sheet.id });
  s().setSheet({ ...s().sheet, views: [old] });
  useBoardViewStore.setState({ lanesBy: trade, swimlanesBy: PEOPLE_SWIMLANES });
  useCalendarViewStore.setState({ person: mason.id });
  s().applyView(old.id);
  assert.deepEqual([board().lanesBy, board().swimlanesBy, calendar().person], [trade, PEOPLE_SWIMLANES, mason.id]);
});

test("⚠ a view carrying lanes but no swimlanes keeps the screen's swimlanes — unless they are now the lanes", () => {
  const partial = (lanes: string) =>
    ViewSchema.parse({ id: newId("view"), name: "Lanes only", type: "board", sheetId: s().sheet.id, board: { lanes } });
  const a = partial(status);
  const b = partial(trade);
  s().setSheet({ ...s().sheet, views: [a, b] });
  useBoardViewStore.setState({ lanesBy: null, swimlanesBy: trade });
  s().applyView(a.id);
  assert.deepEqual([board().lanesBy, board().swimlanesBy], [status, trade], "swimlanes the view does not mention are kept");
  s().applyView(b.id);
  assert.deepEqual([board().lanesBy, board().swimlanesBy], [trade, ""], "…but not when they are now the lanes");
});

test("⚠ a view carrying swimlanes but no lanes keeps the screen's chosen lanes", () => {
  const v = ViewSchema.parse({ id: newId("view"), name: "People only", type: "board", sheetId: s().sheet.id, board: { swimlanes: { by: "people" } } });
  s().setSheet({ ...s().sheet, views: [v] });
  useBoardViewStore.setState({ lanesBy: trade, swimlanesBy: "" });
  s().applyView(v.id);
  assert.deepEqual([board().lanesBy, board().swimlanesBy], [trade, PEOPLE_SWIMLANES]);
});

test("boardAxes is the board's own rule: chosen lanes while valid, else the first groupable; swimlanes never the lanes", () => {
  const sheet = s().sheet;
  assert.deepEqual(boardAxes(sheet, { lanesBy: trade, swimlanesBy: status }), { laneColumnId: trade, swimlanes: status });
  assert.deepEqual(boardAxes(sheet, { lanesBy: null, swimlanesBy: status }), { laneColumnId: status, swimlanes: "" });
  assert.deepEqual(boardAxes(sheet, { lanesBy: "col_gone", swimlanesBy: PEOPLE_SWIMLANES }), { laneColumnId: status, swimlanes: PEOPLE_SWIMLANES });
  // A system column cannot be lanes even when chosen.
  const system = sheet.columns.find((c) => c.system)!.id;
  assert.deepEqual(boardAxes(sheet, { lanesBy: system, swimlanesBy: system }), { laneColumnId: status, swimlanes: "" });
});
