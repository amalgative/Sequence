/**
 * The Board in 0.6.6 — swimlanes by PERSON (`layout.ts`'s `peopleSwimlanes`), a card's lane by
 * keyboard or by name (`model/boardLanes.ts`'s `planCardMove`, the `board.moveCard` action), the
 * board's axes as actions (`board.setLanes`, `board.setSwimlanes`), and the Calendar's person filter
 * (`calendar.showPerson`).
 *
 * ⚠ §6.3's rule is asserted end to end for the keyboard move as `layout.test.ts` asserts it for a
 * drop: the engine re-run after `board.moveCard` moves not one date. Each claim here was broken in
 * the source and watched go red (`tools/mutation-control.mjs`).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBoard, NOBODY, NOBODY_LABEL, UNCATEGORIZED } from "./layout";
import { planCardMove } from "../../model/boardLanes";
import { createColumn, createRow, createScheduleSheet } from "../../model/factory";
import { AssignmentSchema } from "../../model/assignment";
import { newId } from "../../model/ids";
import { scheduleSheet } from "../../engine/bridge";
import type { Row, Sheet } from "../../model";
import { useSheetStore } from "../../store/sheetStore";
import { useNoticeStore } from "../../state/noticeStore";
import { PEOPLE_SWIMLANES, useBoardViewStore } from "../../state/boardViewStore";
import { NOBODY_ASSIGNED, useCalendarViewStore } from "../../state/calendarViewStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { ResourceSchema } from "../../model/resource";
import { conductor } from "../../conductor/actions";

const ANA = "res_ana";
const BEN = "res_ben";
const GHOST = "res_ghost"; // assigned, but not in this workspace's pool

/** Status (Not started / In progress / Done) × who: Excavate — Ben; Pour — Ana and Ben; Fix — the unknown; Snag — nobody. */
function fixture(): { sheet: Sheet; status: string; trade: string; ids: Record<"excavate" | "pour" | "fix" | "snag", string> } {
  const base = createScheduleSheet("Board people");
  const status = createColumn("Status", "dropdown", { options: { values: ["Not started", "In progress", "Done"] } });
  const trade = createColumn("Trade", "dropdown", { options: { values: ["Ground", "Frame"] } });
  const columns = [...base.columns, status, trade];
  const name = columns[0]!.id;
  const dur = columns.find((c) => c.system === "duration")!.id;
  const pred = columns.find((c) => c.system === "predecessors")!.id;
  const excavate = createRow({ [name]: "Excavate", [dur]: "5d", [status.id]: "In progress", [trade.id]: "Ground" });
  const pour = createRow({ [name]: "Pour", [dur]: "2d", [status.id]: "Not started", [trade.id]: "Ground", [pred]: [`${excavate.id}:FS:0`] });
  const fix = createRow({ [name]: "Fix", [dur]: "3d", [status.id]: "Not started", [trade.id]: "Frame" });
  const snag = createRow({ [name]: "Snag", [dur]: "1d", [trade.id]: "Frame" });
  const a = (resourceId: string) => AssignmentSchema.parse({ id: newId("assignment"), resourceId });
  const sheet: Sheet = {
    ...base,
    columns,
    rows: [excavate, pour, fix, snag] as Row[],
    resourcingEnabled: true,
    assignments: { [excavate.id]: [a(BEN)], [pour.id]: [a(ANA), a(BEN)], [fix.id]: [a(GHOST)] },
  };
  return { sheet, status: status.id, trade: trade.id, ids: { excavate: excavate.id, pour: pour.id, fix: fix.id, snag: snag.id } };
}

const NAMES: Record<string, string> = { [ANA]: "Ana", [BEN]: "Ben" };
const nameOf = (id: string) => NAMES[id] ?? "Unknown resource";

test("⛔ swimlanes by person: one per person, by name; a shared task is in each with the others named; nobody's last", () => {
  const { sheet, status, ids } = fixture();
  const b = buildBoard({ sheet, groupByColumnId: status, swimlanePeople: { assignments: sheet.assignments, nameOf } })!;
  assert.equal(b.swimlaneByPeople, true);
  assert.deepEqual(b.swimlanes.map((s) => s.label), ["Ana", "Ben", "Unknown resource", NOBODY_LABEL]);
  const cardsOf = (label: string) => b.swimlanes.find((s) => s.label === label)!.lanes.flatMap((l) => l.cards);
  assert.deepEqual(cardsOf("Ana").map((c) => c.rowId), [ids.pour]);
  assert.deepEqual(cardsOf("Ben").map((c) => c.rowId).sort(), [ids.excavate, ids.pour].sort());
  assert.deepEqual(cardsOf("Unknown resource").map((c) => c.rowId), [ids.fix], "a person this pool cannot name still has their tasks shown");
  assert.deepEqual(cardsOf(NOBODY_LABEL).map((c) => c.rowId), [ids.snag]);
  // Pour is in both swimlanes, and each copy names the OTHER person.
  assert.deepEqual(cardsOf("Ana").find((c) => c.rowId === ids.pour)!.alsoWith, ["Ben"]);
  assert.deepEqual(cardsOf("Ben").find((c) => c.rowId === ids.pour)!.alsoWith, ["Ana"]);
  assert.equal(cardsOf("Ben").find((c) => c.rowId === ids.excavate)!.alsoWith, undefined, "a task with one person says nothing more");
  // Each swimlane carries every lane, so the columns line up.
  for (const s of b.swimlanes) assert.deepEqual(s.lanes.map((l) => l.key), b.laneKeys);
  // And each card sits in its own status lane within the swimlane.
  assert.ok(b.swimlanes.find((s) => s.label === "Ben")!.lanes.find((l) => l.key === "In progress")!.cards.some((c) => c.rowId === ids.excavate));
});

test("⛔ \"Nobody assigned\" appears only when somebody's task is in it", () => {
  const { sheet, status, ids } = fixture();
  const b = buildBoard({ sheet, groupByColumnId: status, rowIds: [ids.excavate, ids.pour], swimlanePeople: { assignments: sheet.assignments, nameOf } })!;
  assert.ok(!b.swimlanes.some((s) => s.key === NOBODY), "an empty Nobody swimlane is clutter");
  assert.deepEqual(b.swimlanes.map((s) => s.label), ["Ana", "Ben"]);
});

// ── A card's lane, by keyboard or by name ────────────────────────────────────────────────────────

test("⛔ planCardMove steps through the lanes in the board's order, and refuses past either end", () => {
  const { sheet, status, ids } = fixture();
  const col = sheet.columns.find((c) => c.id === status)!;
  const right = planCardMove(col, sheet.rows, ids.excavate, { step: 1 });
  assert.deepEqual(right, { rowId: ids.excavate, columnId: status, value: "Done", from: "In progress", to: "Done" });
  const left = planCardMove(col, sheet.rows, ids.excavate, { step: -1 });
  assert.equal("value" in left && left.value, "Not started");
  // Snag has no status: it is in Uncategorized, the board's LAST lane.
  const end = planCardMove(col, sheet.rows, ids.snag, { step: 1 });
  assert.match("error" in end ? end.error : "", /already in the last lane \(Uncategorized\)/);
  const start = planCardMove(col, sheet.rows, ids.pour, { step: -1 });
  assert.match("error" in start ? start.error : "", /already in the first lane \(Not started\)/);
});

test("⛔ planCardMove by name: a heading in any case, Uncategorized clears the cell, an unknown lane lists the real ones", () => {
  const { sheet, status, ids } = fixture();
  const col = sheet.columns.find((c) => c.id === status)!;
  const done = planCardMove(col, sheet.rows, ids.pour, { lane: "done" });
  assert.equal("value" in done && done.value, "Done");
  const clear = planCardMove(col, sheet.rows.filter((r) => r.id !== ids.snag), ids.pour, { lane: "Uncategorized" });
  assert.ok("value" in clear && clear.value === null, "the cell is cleared, never set to the word");
  const bad = planCardMove(col, sheet.rows, ids.pour, { lane: "Blocked" });
  assert.match("error" in bad ? bad.error : "", /no lane called "Blocked"\. Its lanes are Not started, In progress, Done, Uncategorized\./);
  const same = planCardMove(col, sheet.rows, ids.pour, { lane: "Not started" });
  assert.match("error" in same ? same.error : "", /already in Not started/);
});

test("⛔ a checkbox board moves a card to a BOOLEAN — and a column that cannot be lanes is refused", () => {
  const { sheet, ids } = fixture();
  const flag = createColumn("Flag", "checkbox");
  const s: Sheet = { ...sheet, columns: [...sheet.columns, flag] };
  const yes = planCardMove(flag, s.rows, ids.pour, { lane: "Yes" });
  assert.ok("value" in yes && yes.value === true);
  const constraint = s.columns.find((c) => c.system === "constraint")!;
  const refused = planCardMove(constraint, s.rows, ids.pour, { lane: "Must start on" });
  assert.match("error" in refused ? refused.error : "", /Constraint cannot be a board's lanes/, "a schedule-owned column is never a lane");
});

test("⛔ board.moveCard writes ONE cell — the lane column — and the engine re-run moves not a single date", async () => {
  const { sheet, status, ids } = fixture();
  useSheetStore.getState().setSheet(sheet);
  useBoardViewStore.getState().setLanesBy(status);
  const before = scheduleSheet(useSheetStore.getState().sheet)!;
  const datesOf = (r: NonNullable<ReturnType<typeof scheduleSheet>>) => [...r.tasks.entries()].map(([id, t]) => `${id}:${t.start}:${t.finish}`).join("|");
  const past = useSheetStore.getState().past.length;
  const r = await conductor.dispatch("board.moveCard", { rowId: ids.excavate, step: 1 });
  assert.ok(r.ok && (r.result as { moved?: boolean }).moved, JSON.stringify(r));
  const after = useSheetStore.getState().sheet;
  const changed = after.rows.flatMap((row) => {
    const old = sheet.rows.find((x) => x.id === row.id)!;
    return Object.keys({ ...old.cells, ...row.cells }).filter((k) => JSON.stringify(old.cells[k as never]) !== JSON.stringify(row.cells[k as never])).map((k) => `${row.id}:${k}`);
  });
  assert.deepEqual(changed, [`${ids.excavate}:${status}`], "exactly one cell");
  assert.equal(after.rows.find((x) => x.id === ids.excavate)!.cells[status], "Done");
  assert.equal(datesOf(scheduleSheet(after)!), datesOf(before), "a lane change moved a date");
  assert.equal(useSheetStore.getState().past.length, past + 1, "one undo step");
  assert.match(JSON.stringify(useNoticeStore.getState()), /Excavate: moved to Done \(from In progress\)\. Its dates did not change\./);
  useSheetStore.getState().undo();
  assert.equal(useSheetStore.getState().sheet.rows.find((x) => x.id === ids.excavate)!.cells[status], "In progress");
});

test("⛔ board.moveCard files the card by the board's CHOSEN lane column, not the first one", async () => {
  const { sheet, trade, ids } = fixture();
  useSheetStore.getState().setSheet(sheet);
  useBoardViewStore.getState().setLanesBy(trade);
  await conductor.dispatch("board.moveCard", { rowId: ids.excavate, lane: "Frame" });
  assert.equal(useSheetStore.getState().sheet.rows.find((x) => x.id === ids.excavate)!.cells[trade], "Frame");
});

test("board.moveCard refuses a locked row and an unknown lane, in words", async () => {
  const { sheet, status, ids } = fixture();
  useSheetStore.getState().setSheet({ ...sheet, lockedRows: [ids.excavate] } as Sheet);
  useBoardViewStore.getState().setLanesBy(status);
  const locked = await conductor.dispatch("board.moveCard", { rowId: ids.excavate, step: 1 });
  assert.match(String((locked as { result?: { error?: string } }).result?.error), /locked/);
  const both = await conductor.dispatch("board.moveCard", { rowId: ids.pour });
  assert.match(String((both as { result?: { error?: string } }).result?.error), /either a step or a lane/);
});

// ── The axes as actions ─────────────────────────────────────────────────────────────────────────

test("⛔ board.setSwimlanes takes people, none, or a column — and refuses the lane column itself", async () => {
  const { sheet, status, trade } = fixture();
  useSheetStore.getState().setSheet(sheet);
  useBoardViewStore.getState().setLanesBy(status);
  await conductor.dispatch("board.setSwimlanes", { by: "people" });
  assert.equal(useBoardViewStore.getState().swimlanesBy, PEOPLE_SWIMLANES);
  await conductor.dispatch("board.setSwimlanes", { by: "Trade" });
  assert.equal(useBoardViewStore.getState().swimlanesBy, trade);
  const same = await conductor.dispatch("board.setSwimlanes", { by: "Status" });
  assert.match(String((same as { result?: { error?: string } }).result?.error), /already the lanes/);
  await conductor.dispatch("board.setSwimlanes", { by: "none" });
  assert.equal(useBoardViewStore.getState().swimlanesBy, "");
});

test("board.setLanes refuses a column the schedule owns, and names the ones that can", async () => {
  const { sheet, status } = fixture();
  useSheetStore.getState().setSheet(sheet);
  const r = await conductor.dispatch("board.setLanes", { column: "Constraint" });
  assert.match(String((r as { result?: { error?: string } }).result?.error), /These can: Status, Trade\./);
  await conductor.dispatch("board.setLanes", { column: "status" });
  assert.equal(useBoardViewStore.getState().lanesBy, status);
});

test("⛔ calendar.showPerson filters by a pool name, by nobody, and back to everyone — and refuses a stranger", async () => {
  const { sheet } = fixture();
  useSheetStore.getState().setSheet(sheet);
  useResourcePoolStore.setState({ pool: [ResourceSchema.parse({ id: ANA, kind: "person", name: "Ana" }), ResourceSchema.parse({ id: "res_zed", kind: "person", name: "Zed" })] });
  await conductor.dispatch("calendar.showPerson", { person: "ana" });
  assert.equal(useCalendarViewStore.getState().person, ANA);
  await conductor.dispatch("calendar.showPerson", { person: "nobody" });
  assert.equal(useCalendarViewStore.getState().person, NOBODY_ASSIGNED);
  const zed = await conductor.dispatch("calendar.showPerson", { person: "Zed" });
  assert.match(String((zed as { result?: { error?: string } }).result?.error), /not assigned to any task/);
  const who = await conductor.dispatch("calendar.showPerson", { person: "Quinn" });
  assert.match(String((who as { result?: { error?: string } }).result?.error), /Nobody called "Quinn"/);
  await conductor.dispatch("calendar.showPerson", { person: "everyone" });
  assert.equal(useCalendarViewStore.getState().person, null);
  useResourcePoolStore.setState({ pool: [] });
});

test("the uncategorized lane key is the one the layout uses", () => {
  // `planCardMove` and `buildBoard` share it through `model/boardLanes.ts` — one key, two readers.
  const { sheet, status, ids } = fixture();
  const b = buildBoard({ sheet, groupByColumnId: status })!;
  assert.ok(b.swimlanes[0]!.lanes.find((l) => l.key === UNCATEGORIZED)!.cards.some((c) => c.rowId === ids.snag));
});
