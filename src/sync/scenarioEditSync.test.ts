/**
 * Editing a scenario in a shared room (0.6.5) — scenarios are LOCAL, so nothing done inside one may
 * reach the room, and nothing the room sends may land in one.
 *
 * The claims: opening a scenario, editing its tasks (a cell, a new row, a deletion, a recurring
 * pattern) and returning send NOTHING; a colleague's edit arriving meanwhile is applied to the live
 * schedule and not echoed; a live edit after returning is sent as usual; and §13.4's history records
 * none of the scenario's edits while recording a live one.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { liveSheet, useSheetStore } from "../store/sheetStore";
import { appendRow, createScheduleSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import { createSheetBridge } from "./bridge";
import { SheetTransport, type SocketLike } from "./transport";
import type { SheetOp } from "../model/wire";
import { RecurrencePatternSchema } from "../model/recurrence";
import { startHistoryRecorder, useHistoryStore } from "../state/historyStore";
import type { Row, Sheet } from "../model";

const SHEET = "sht_scenarioedit";
const SCN = "scn_recovery000000000000001";
const store = () => useSheetStore.getState();

class FakeSocket implements SocketLike {
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {
    this.onclose?.();
  }
  ops(): SheetOp[] {
    return this.sent.filter((m) => m.t === "sheetOp").flatMap((m) => m.ops as SheetOp[]);
  }
}

function wired() {
  const base = createScheduleSheet();
  const name = base.columns[0]!.id as string;
  const dur = base.columns.find((c) => c.system === "duration")!.id as string;
  const rows: Row[] = [];
  const dig = appendRow(rows, { [name]: "Dig", [dur]: "5d" });
  rows.push(dig);
  const pour = appendRow(rows, { [name]: "Pour", [dur]: "3d" });
  rows.push(pour);
  const sheet: Sheet = { ...base, id: SHEET as unknown as Sheet["id"], rows, schedule: { ...base.schedule, projectStart: "2026-11-02" } };
  store().setSheet({ ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-19T00:00:00Z" })] });
  const socket = new FakeSocket();
  const bridge = createSheetBridge(useSheetStore, SHEET);
  const transport = new SheetTransport({
    url: "ws://x",
    room: "project:p1",
    clientId: "ME",
    token: "",
    author: "me",
    name: "Me",
    color: "#f00",
    apply: bridge.apply,
    connect: () => socket,
    schedule: () => {},
  });
  const detach = bridge.attach(transport);
  transport.open();
  socket.onopen?.();
  return { socket, detach, bridge, ids: { dig: dig.id, pour: pour.id }, col: { name, dur } };
}

test("⛔ opening a scenario, editing its tasks and returning send NOTHING to the room", () => {
  const w = wired();
  try {
    const before = w.socket.ops().length;
    store().editScenario(SCN);
    store().setCell(w.ids.pour, w.col.dur as never, "9d");
    const added = store().addRow(w.ids.pour, "below");
    store().setCell(added, w.col.name as never, "Snag");
    store().deleteRows([w.ids.dig]);
    const made = store().createRecurring({
      name: "Site meeting",
      pattern: RecurrencePatternSchema.parse({ every: "week", weekdays: [1], start: "2026-11-02", count: 2 }),
    });
    assert.ok(!("error" in made) && store().sheet.recurrences[made.summaryId], "the recurring task is in the scenario");
    store().stopEditingScenario();
    assert.deepEqual(w.socket.ops().slice(before), [], "a what-if reached the room");
    // ⚠ The control: the same edit on the live schedule IS sent, so the silence above is the
    // scenario's, not a dead socket's.
    store().setCell(w.ids.pour, w.col.dur as never, "4d");
    const sent = w.socket.ops().slice(before);
    assert.ok(
      sent.some((op) => op.kind === "cell" && op.rowId === w.ids.pour && op.value === "4d"),
      `a live edit after returning was not sent (${JSON.stringify(sent)})`,
    );
  } finally {
    w.detach();
  }
});

test("⛔ undoing the visit on the live schedule sends nothing either — only the scenario changed", () => {
  const w = wired();
  try {
    store().editScenario(SCN);
    store().setCell(w.ids.pour, w.col.dur as never, "9d");
    store().stopEditingScenario();
    const before = w.socket.ops().length;
    store().undo();
    assert.deepEqual(w.socket.ops().slice(before), []);
  } finally {
    w.detach();
  }
});

test("⛔ a colleague's edit while a scenario is open lands on the live schedule and is not echoed", () => {
  const w = wired();
  try {
    store().editScenario(SCN);
    const before = w.socket.ops().length;
    const op: SheetOp = { kind: "cell", sheetId: SHEET, rowId: w.ids.dig, columnId: w.col.dur, value: "8d", ts: 99, author: "them" } as SheetOp;
    w.socket.onmessage?.({ data: JSON.stringify({ t: "sheetOp", ops: [op], from: "them", clock: 99 }) });
    assert.equal(liveSheet(store()).rows.find((r) => r.id === w.ids.dig)!.cells[w.col.dur], "8d", "the live schedule took it");
    assert.equal(store().sheet.rows.find((r) => r.id === w.ids.dig)!.cells[w.col.dur], "5d", "the scenario on screen did not");
    assert.deepEqual(w.socket.ops().slice(before), [], "it was echoed back");
    store().stopEditingScenario();
    assert.deepEqual(w.socket.ops().slice(before), [], "returning echoed it");
  } finally {
    w.detach();
  }
});

test("⛔ §13.4's history records none of a scenario's edits — and does record a live one", () => {
  const w = wired();
  w.detach();
  useHistoryStore.getState().load([], 0);
  let n = 0;
  const stop = startHistoryRecorder(useSheetStore, { now: () => 1_700_000_000_000, author: () => "me", newId: () => `h${++n}` });
  try {
    store().editScenario(SCN);
    store().setCell(w.ids.pour, w.col.dur as never, "9d");
    store().deleteRows([w.ids.dig]);
    store().stopEditingScenario();
    assert.equal(useHistoryStore.getState().entries.length, 0, `a what-if was logged as a change to the programme: ${JSON.stringify(useHistoryStore.getState().entries)}`);
    store().setCell(w.ids.pour, w.col.dur as never, "4d");
    assert.ok(useHistoryStore.getState().entries.length > 0, "a live edit is still logged");
  } finally {
    stop();
  }
});

test("⛔ Adopt is a LIVE edit: a column made in the scenario reaches the room with its values, as a column added by hand does", () => {
  const w = wired();
  try {
    store().editScenario(SCN);
    const crew = store().addColumn("Pour crew", "text", w.col.dur as never)!;
    store().setCell(w.ids.dig, crew, "Crew A");
    store().setCell(w.ids.pour, crew, "Crew B");
    store().stopEditingScenario();
    const before = w.socket.ops().length;
    assert.deepEqual(store().adoptScenario(SCN), [crew]);
    const sent = w.socket.ops().slice(before);
    const crewCells = sent.flatMap((op) => (op.kind === "cell" && op.columnId === crew ? [`${op.rowId}=${String(op.value)}`] : []));
    assert.deepEqual(
      crewCells.sort(),
      [`${w.ids.dig}=Crew A`, `${w.ids.pour}=Crew B`].sort(),
      `the adopted column's values did not reach the room (${JSON.stringify(sent)})`,
    );
    // ⚠ The control: a column added by hand on the live schedule travels the same way — as its cells.
    const byHand = store().addColumn("Pump", "text", w.col.dur as never)!;
    const mark = w.socket.ops().length;
    store().setCell(w.ids.dig, byHand, "Boom");
    assert.ok(w.socket.ops().slice(mark).some((op) => op.kind === "cell" && op.columnId === byHand && op.value === "Boom"));
  } finally {
    w.detach();
  }
});
