/**
 * A recurring task in a shared room — the `recurrence` op (wire 1.2.0).
 *
 * The claims: inserting one sends its rows and cells as ordinary ops FIRST, then ONE pattern op in a
 * frame of its own (so a server that predates the kind loses the pattern and nothing else); a
 * colleague's pattern lands here, is not echoed, and a later write wins; an unreadable pattern is
 * refused rather than stored; `null` removes it; and a joiner gets it from the welcome.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "../store/sheetStore";
import { createScheduleSheet } from "../model/factory";
import { createSheetBridge } from "./bridge";
import { diffRecurrences } from "./diff";
import { SheetTransport, type SocketLike } from "./transport";
import { SheetOpSchema, type SheetOp } from "../model/wire";
import { RecurrencePatternSchema, RecurrenceSchema } from "../model/recurrence";
import type { Sheet } from "../model";

const SHEET = "sht_meetings";
const PATTERN = RecurrencePatternSchema.parse({ every: "week", weekdays: [1], start: "2026-11-02", count: 3 });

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
  frames(): SheetOp[][] {
    return this.sent.filter((m) => m.t === "sheetOp").map((m) => m.ops as SheetOp[]);
  }
}

function wired(open = true) {
  const base = createScheduleSheet();
  const sheet: Sheet = { ...base, id: SHEET as unknown as Sheet["id"], schedule: { ...base.schedule, projectStart: "2026-11-02" } };
  useSheetStore.getState().setSheet(sheet);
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
  if (open) {
    transport.open();
    socket.onopen?.();
  }
  return { socket, transport, detach };
}

const store = () => useSheetStore.getState();
const remote = (socket: FakeSocket, op: SheetOp) =>
  socket.onmessage?.({ data: JSON.stringify({ t: "sheetOp", ops: [op], from: "them", clock: op.ts }) });

/** A recurring task built here: its summary id and its three occurrences. */
function insert() {
  const made = store().createRecurring({ name: "Site meeting", pattern: PATTERN });
  assert.ok(!("error" in made));
  return made;
}

test("⛔ inserting a recurring task sends its rows and cells first, then ONE pattern op in a frame of its own", () => {
  const { socket, detach } = wired();
  const before = socket.frames().length;
  const made = insert();
  const frames = socket.frames().slice(before);
  const ops = frames.flat();
  // The rows: the summary and its three occurrences, every row op before any cell op.
  const rowIds = ops.filter((o) => o.kind === "row").map((o) => (o as { rowId: string }).rowId);
  assert.deepEqual(rowIds.sort(), [made.summaryId, ...made.occurrences.map((o) => o.rowId)].map(String).sort());
  const kinds = ops.map((o) => o.kind);
  assert.ok(kinds.lastIndexOf("row") < kinds.indexOf("cell"), "a cell op went before its row");
  // The pattern goes LAST, and in a frame holding nothing else.
  assert.equal(kinds.filter((k) => k === "recurrence").length, 1);
  assert.equal(kinds.at(-1), "recurrence", `order: ${kinds.join(",")}`);
  const own = frames.find((f) => f.some((o) => o.kind === "recurrence"))!;
  // The pattern: alone, whole, valid.
  assert.equal(own.length, 1);
  const op = own[0]!;
  assert.ok(op.kind === "recurrence" && op.rowId === String(made.summaryId));
  assert.ok(SheetOpSchema.safeParse(op).success);
  assert.deepEqual(RecurrenceSchema.parse(op.kind === "recurrence" && op.value), store().sheet.recurrences[made.summaryId]);
  detach();
});

test("⛔ an ordinary cell edit sends NO pattern op — the diff compares content, not identity", () => {
  const { socket, detach } = wired();
  const made = insert();
  const before = socket.frames().length;
  store().setCell(made.occurrences[0]!.rowId, store().sheet.columns[0]!.id, "Kick-off meeting");
  const after = socket.frames().slice(before).flat();
  assert.ok(after.length > 0, "the cell edit was sent");
  assert.ok(after.every((o) => o.kind !== "recurrence"), "a pattern op rode along with a cell edit");
  detach();
});

test("⛔ undoing the insert tells the room: the rows are deleted and the pattern is cleared", () => {
  const { socket, detach } = wired();
  const made = insert();
  const before = socket.frames().length;
  store().undo();
  const ops = socket.frames().slice(before).flat();
  assert.ok(ops.some((o) => o.kind === "rowDelete" && o.rowId === String(made.summaryId)));
  assert.ok(ops.some((o) => o.kind === "recurrence" && o.rowId === String(made.summaryId) && o.value === null));
  detach();
});

test("⛔ a colleague's pattern lands here, is not echoed back, and an older one does not overwrite it", () => {
  const { socket, detach } = wired();
  const made = insert();
  const id = String(made.summaryId);
  const current = store().sheet.recurrences[id]!;
  const theirs = { ...current, count: 2, occurrences: current.occurrences.slice(0, 2) };
  const sentBefore = socket.sent.length;
  remote(socket, { kind: "recurrence", sheetId: SHEET, rowId: id, value: theirs, ts: 900, author: "them" });
  assert.equal(store().sheet.recurrences[id]!.count, 2);
  assert.equal(socket.sent.slice(sentBefore).filter((m) => m.t === "sheetOp").length, 0, "echoed back");
  remote(socket, { kind: "recurrence", sheetId: SHEET, rowId: id, value: current, ts: 5, author: "them" });
  assert.equal(store().sheet.recurrences[id]!.count, 2, "an older op overwrote a newer pattern");
  detach();
});

test("⚠ a pattern this build cannot read is REFUSED — the task keeps the pattern it has", () => {
  const { socket, detach } = wired();
  const made = insert();
  const id = String(made.summaryId);
  const before = store().sheet.recurrences[id];
  const warn = console.warn;
  const said: string[] = [];
  console.warn = (m: string) => void said.push(m);
  try {
    remote(socket, { kind: "recurrence", sheetId: SHEET, rowId: id, value: { every: "fortnight" }, ts: 900, author: "them" });
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(store().sheet.recurrences[id], before);
  assert.equal(said.length, 1, "the refusal was not said");
  detach();
});

test("⛔ `null` from the room means it stopped repeating — the pattern goes, the rows stay", () => {
  const { socket, detach } = wired();
  const made = insert();
  const id = String(made.summaryId);
  const rows = store().sheet.rows.length;
  remote(socket, { kind: "recurrence", sheetId: SHEET, rowId: id, value: null, ts: 900, author: "them" });
  assert.equal(id in store().sheet.recurrences, false);
  assert.equal(store().sheet.rows.length, rows);
  detach();
});

test("⛔ queued offline, the pattern still goes in its OWN frame on reconnect — after the rows", () => {
  const { socket, transport, detach } = wired(false);
  insert();
  transport.open();
  socket.onopen?.();
  // §15.4: the backlog waits for the handshake's pong — the room has accepted the hello.
  socket.onmessage?.({ data: JSON.stringify({ t: "pong" }) });
  const frames = socket.frames();
  const own = frames.findIndex((f) => f.some((o) => o.kind === "recurrence"));
  assert.ok(own > 0, "the pattern frame came first, or not at all");
  assert.equal(frames[own]!.length, 1);
  assert.ok(frames.slice(0, own).flat().some((o) => o.kind === "row"), "the rows did not go first");
  detach();
});

test("⛔ a joiner gets the pattern from the welcome — and a welcome without one leaves it alone", () => {
  const { socket, detach } = wired();
  const made = insert();
  const id = String(made.summaryId);
  const rec = store().sheet.recurrences[id]!;
  store().stopRecurrence(id);
  assert.equal(id in store().sheet.recurrences, false, "the control: it does not repeat here now");
  const welcome = (state: Record<string, unknown>) =>
    socket.onmessage?.({
      data: JSON.stringify({
        t: "welcome",
        clientId: "ME",
        snapshot: { room: "project:p1", clock: 100, sheet: { [SHEET]: { rows: [], cells: [], derivedColumnIds: [], ...state } } },
        members: [],
        clock: 100,
      }),
    });
  welcome({ recurrences: [{ kind: "recurrence", sheetId: SHEET, rowId: id, value: rec, ts: 5000, author: "them" }] });
  assert.deepEqual(store().sheet.recurrences[id], rec);
  welcome({});
  assert.deepEqual(store().sheet.recurrences[id], rec);
  detach();
});

test("⚠ a welcome's pattern that does not parse, or names another sheet, is dropped and SAID once; a clean welcome says nothing (0.6.5 mutation sweep)", () => {
  const { socket, detach } = wired();
  const made = insert();
  const id = String(made.summaryId);
  const rec = store().sheet.recurrences[id]!;
  store().stopRecurrence(id);
  const welcome = (state: Record<string, unknown>) =>
    socket.onmessage?.({
      data: JSON.stringify({
        t: "welcome",
        clientId: "ME",
        snapshot: { room: "project:p1", clock: 100, sheet: { [SHEET]: { rows: [], cells: [], derivedColumnIds: [], ...state } } },
        members: [],
        clock: 100,
      }),
    });
  const good = { kind: "recurrence", sheetId: SHEET, rowId: id, value: rec, ts: 5000, author: "them" };
  const warn = console.warn;
  const said: string[] = [];
  console.warn = (m: string) => void said.push(m);
  try {
    welcome({ recurrences: [{ kind: "recurrence", sheetId: SHEET, rowId: "row_x" }, { ...good, rowId: "row_y", sheetId: "sht_other" }, good] });
    assert.deepEqual(store().sheet.recurrences[id], rec, "the readable one still landed");
    assert.equal("row_y" in store().sheet.recurrences, false, "another sheet's pattern was taken");
    assert.equal(said.length, 1);
    assert.match(said[0]!, /^2 of the room's recurring-task patterns/);
    said.length = 0;
    welcome({ recurrences: [{ ...good, ts: 6000 }] });
    assert.deepEqual(said, [], "a welcome whose every pattern reads warned anyway");
  } finally {
    console.warn = warn;
  }
  detach();
});

test("diffRecurrences: added, changed and removed — sorted, and nothing for an equal copy", () => {
  const a = { ...PATTERN, occurrences: ["row_a"] };
  const b = { ...PATTERN, count: 4, occurrences: ["row_a"] };
  assert.deepEqual(diffRecurrences({ recurrences: {} }, { recurrences: { row_b: a, row_a: a } }).map((d) => d.rowId), ["row_a", "row_b"]);
  assert.deepEqual(diffRecurrences({ recurrences: { row_a: a } }, { recurrences: { row_a: b } }), [{ rowId: "row_a", value: b }]);
  assert.deepEqual(diffRecurrences({ recurrences: { row_a: a } }, { recurrences: {} }), [{ rowId: "row_a", value: null }]);
  assert.deepEqual(diffRecurrences({ recurrences: { row_a: a } }, { recurrences: { row_a: { ...a } } }), []);
});
