/**
 * A person's calendar in a shared room — the `resourceCalendar` op (wire 1.1.0).
 *
 * The claims: setting someone's leave sends ONE op naming them with their whole calendar; a
 * colleague's op lands in this store and moves the dates here; a later write wins; a value this
 * build cannot read is refused rather than stored; and the op always travels in a frame of its own,
 * so a server that predates the kind refuses that frame and nothing else.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { createSheetBridge } from "./bridge";
import { diffResourceCalendars } from "./diff";
import { SheetTransport, type SocketLike } from "./transport";
import { SheetOpSchema, type SheetOp } from "../model/wire";
import { ResourceCalendarSchema } from "../model/resourceCalendar";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import type { Sheet } from "../model";

const SHEET = "sht_people";
const ALICE = "res_alice";
const LEAVE = ResourceCalendarSchema.parse({ exceptions: [{ date: "2026-01-07", working: false }] });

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

/** The demo programme with Alice driving its first leaf row, resourcing on. */
function programme(): { sheet: Sheet; rowId: string } {
  const base = demoSheet();
  const leaf = base.rows.find((r) => !base.rows.some((c) => c.parentId === r.id))!;
  return {
    sheet: {
      ...base,
      id: SHEET as unknown as Sheet["id"],
      resourcingEnabled: true,
      assignments: { [String(leaf.id)]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: ALICE })] },
    },
    rowId: String(leaf.id),
  };
}

function wired(open = true) {
  const { sheet, rowId } = programme();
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
  return { socket, transport, bridge, detach, rowId };
}

const store = () => useSheetStore.getState();
const finishOf = (rowId: string) => store().derived!.tasks.get(rowId)!.finish;
const remote = (socket: FakeSocket, op: SheetOp) =>
  socket.onmessage?.({ data: JSON.stringify({ t: "sheetOp", ops: [op], from: "them", clock: op.ts }) });

test("⛔ setting a person's leave sends ONE op, with their whole calendar, in a frame of its own", () => {
  const { socket, detach } = wired();
  const before = socket.frames().length;
  store().setResourceCalendar(ALICE, LEAVE);
  const frames = socket.frames().slice(before);
  assert.equal(frames.length, 1);
  assert.equal(frames[0]!.length, 1, "alone in its frame");
  const op = frames[0]![0]!;
  assert.equal(op.kind, "resourceCalendar");
  assert.ok(op.kind === "resourceCalendar" && op.resourceId === ALICE);
  assert.deepEqual(op.kind === "resourceCalendar" && op.value, LEAVE);
  assert.ok(SheetOpSchema.safeParse(op).success, "the op is a valid wire op");
  // Clearing it sends `null`.
  store().setResourceCalendar(ALICE, null);
  const last = socket.frames().at(-1)![0]!;
  assert.ok(last.kind === "resourceCalendar" && last.value === null);
  detach();
});

test("⛔ an ordinary cell edit sends NO calendar op — the diff compares content, not identity", () => {
  const { socket, detach, rowId } = wired();
  store().setResourceCalendar(ALICE, LEAVE);
  const before = socket.frames().length;
  const nameCol = store().sheet.columns[0]!.id;
  store().setCell(rowId as never, nameCol, "Renamed");
  const after = socket.frames().slice(before).flat();
  assert.ok(after.length > 0, "the cell edit was sent");
  assert.ok(after.every((op) => op.kind !== "resourceCalendar"), "a calendar op rode along with a cell edit");
  detach();
});

test("⛔ a colleague's calendar op lands here and MOVES THE DATES — and is not echoed back", () => {
  const { socket, detach, rowId } = wired();
  const was = finishOf(rowId);
  const sentBefore = socket.sent.length;
  remote(socket, { kind: "resourceCalendar", sheetId: SHEET, resourceId: ALICE, value: LEAVE, ts: 50, author: "them" });
  assert.deepEqual(store().sheet.resourceCalendars[ALICE], LEAVE);
  assert.notEqual(finishOf(rowId), was, "her leave moved the task she drives");
  assert.equal(socket.sent.slice(sentBefore).filter((m) => m.t === "sheetOp").length, 0, "echoed back");
  detach();
});

test("⛔ last writer wins: an OLDER op does not overwrite a newer calendar", () => {
  const { socket, detach } = wired();
  remote(socket, { kind: "resourceCalendar", sheetId: SHEET, resourceId: ALICE, value: LEAVE, ts: 90, author: "them" });
  const older = ResourceCalendarSchema.parse({ workdays: ["monday"] });
  remote(socket, { kind: "resourceCalendar", sheetId: SHEET, resourceId: ALICE, value: older, ts: 40, author: "zed" });
  assert.deepEqual(store().sheet.resourceCalendars[ALICE], LEAVE);
  detach();
});

test("⚠ a value this build cannot read is REFUSED — the person's calendar is kept, not replaced", () => {
  const { socket, detach } = wired();
  remote(socket, { kind: "resourceCalendar", sheetId: SHEET, resourceId: ALICE, value: LEAVE, ts: 10, author: "them" });
  const warn = console.warn;
  const said: string[] = [];
  console.warn = (m: string) => void said.push(m);
  try {
    remote(socket, { kind: "resourceCalendar", sheetId: SHEET, resourceId: ALICE, value: { workdays: [] }, ts: 20, author: "them" });
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(store().sheet.resourceCalendars[ALICE], LEAVE);
  assert.equal(said.length, 1, "the refusal was said");
  detach();
});

test("⛔ queued offline, a calendar op still goes in its OWN frame on reconnect — after the cells", () => {
  const { socket, transport, detach, rowId } = wired(false);
  const nameCol = store().sheet.columns[0]!.id;
  store().setCell(rowId as never, nameCol, "Offline edit");
  store().setResourceCalendar(ALICE, LEAVE);
  transport.open();
  socket.onopen?.();
  // §15.4: the backlog waits for the handshake's pong — the room has accepted the hello.
  socket.onmessage?.({ data: JSON.stringify({ t: "pong" }) });
  const frames = socket.frames();
  const calendarFrames = frames.filter((f) => f.some((op) => op.kind === "resourceCalendar"));
  assert.equal(calendarFrames.length, 1);
  assert.equal(calendarFrames[0]!.length, 1, "the calendar op shares its frame with nothing");
  assert.ok(frames.indexOf(calendarFrames[0]!) > frames.findIndex((f) => f.some((op) => op.kind === "cell")), "cells first");
  detach();
});

test("diffResourceCalendars: added, changed and removed — sorted, and nothing for an equal copy", () => {
  const a = { resourceCalendars: { b: LEAVE, a: LEAVE } };
  // ⚠ A deep COPY, so equal content in different objects — what every commit and every remote apply produces.
  assert.deepEqual(diffResourceCalendars(a, { resourceCalendars: structuredClone(a.resourceCalendars) }), []);
  assert.deepEqual(
    diffResourceCalendars(a, { resourceCalendars: { a: ResourceCalendarSchema.parse({}), c: LEAVE } }).map((c) => [c.resourceId, c.value === null]),
    [["a", false], ["b", true], ["c", false]],
  );
});

// ── A joiner's calendars, from the welcome ──────────────────────────────────────────────────────
// The Server sends each sheet's winning `resourceCalendar` op per person in `welcome` as
// `snapshot.sheet[id].calendars`. Before this, the wire schema dropped the key and nothing replayed
// it, so someone joining a room saw nobody's calendar until a colleague next edited one.

const welcome = (socket: FakeSocket, sheetState: Record<string, unknown>) =>
  socket.onmessage?.({
    data: JSON.stringify({
      t: "welcome",
      clientId: "ME",
      snapshot: { room: "project:p1", clock: 100, sheet: { [SHEET]: { rows: [], cells: [], derivedColumnIds: [], ...sheetState } } },
      members: [],
      clock: 100,
    }),
  });

const calendarOp = (value: Record<string, unknown> | null, ts: number, author = "them", resourceId = ALICE) => ({
  kind: "resourceCalendar",
  sheetId: SHEET,
  resourceId,
  value,
  ts,
  author,
});

test("⛔ a welcome's calendars land on join — they MOVE THE DATES and are not echoed back", () => {
  const { socket, detach, rowId } = wired();
  assert.equal(store().sheet.resourceCalendars[ALICE], undefined, "the control: she starts with none");
  const was = finishOf(rowId);
  const sentBefore = socket.sent.length;
  welcome(socket, { calendars: [calendarOp(LEAVE, 30)] });
  assert.deepEqual(store().sheet.resourceCalendars[ALICE], LEAVE);
  assert.notEqual(finishOf(rowId), was, "her leave moved the task she drives");
  assert.equal(socket.sent.slice(sentBefore).filter((m) => m.t === "sheetOp").length, 0, "echoed back");
  detach();
});

test("⛔ a welcome WITHOUT `calendars` (an older server) leaves the calendars this client holds alone", () => {
  const { socket, detach } = wired();
  remote(socket, { kind: "resourceCalendar", sheetId: SHEET, resourceId: ALICE, value: LEAVE, ts: 10, author: "them" });
  const before = store().sheet;
  welcome(socket, {});
  assert.deepEqual(store().sheet.resourceCalendars, { [ALICE]: LEAVE });
  assert.equal(store().sheet, before, "a welcome with no calendars still committed to the sheet");
  detach();
});

test("⛔ an OLDER snapshot entry does not clobber a later LOCAL write — last writer wins, as live", () => {
  const { socket, detach } = wired();
  const older = ResourceCalendarSchema.parse({ workdays: ["monday"] });
  // This client has seen the room's write at ts 40, then writes its own (stamped above it)…
  remote(socket, { kind: "resourceCalendar", sheetId: SHEET, resourceId: ALICE, value: older, ts: 40, author: "them" });
  store().setResourceCalendar(ALICE, LEAVE);
  // …and a (re)join's snapshot still holds the room's ts-40 entry.
  welcome(socket, { calendars: [calendarOp(older, 40)] });
  assert.deepEqual(store().sheet.resourceCalendars[ALICE], LEAVE, "the older snapshot entry overwrote a newer local write");
  detach();
});

test("⛔ a NEWER snapshot entry does replace an older local one — the control for the case above", () => {
  const { socket, detach } = wired();
  store().setResourceCalendar(ALICE, ResourceCalendarSchema.parse({ workdays: ["monday"] }));
  welcome(socket, { calendars: [calendarOp(LEAVE, 500)] });
  assert.deepEqual(store().sheet.resourceCalendars[ALICE], LEAVE);
  detach();
});

test("⛔ a `null` snapshot entry REMOVES the calendar — the room keeps removals so a joiner learns them", () => {
  const { socket, detach } = wired();
  remote(socket, { kind: "resourceCalendar", sheetId: SHEET, resourceId: ALICE, value: LEAVE, ts: 10, author: "them" });
  assert.deepEqual(store().sheet.resourceCalendars[ALICE], LEAVE, "the control: she has one");
  welcome(socket, { calendars: [calendarOp(null, 60)] });
  assert.equal(ALICE in store().sheet.resourceCalendars, false, "a removal in the snapshot left her calendar in place");
  detach();
});

test("⚠ a snapshot entry that does not parse, or is filed under another sheet, is dropped and SAID — the rest still land", () => {
  const { socket, detach } = wired();
  const warn = console.warn;
  const said: string[] = [];
  console.warn = (m: string) => void said.push(m);
  try {
    welcome(socket, {
      calendars: [
        { kind: "resourceCalendar", sheetId: SHEET, resourceId: "res_bob" }, // no stamp, no value
        { ...calendarOp(LEAVE, 20, "them", "res_carol"), sheetId: "sht_other" },
        calendarOp(LEAVE, 30),
      ],
    });
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(Object.keys(store().sheet.resourceCalendars), [ALICE]);
  assert.equal(said.length, 1, "the dropped entries were not said");
  assert.match(said[0]!, /^2 of/);
  detach();
});

test("⚠ a welcome whose every calendar reads says NOTHING — a warning that always fires is not one (0.6.5 mutation sweep)", () => {
  const { socket, detach } = wired();
  const warn = console.warn;
  const said: string[] = [];
  console.warn = (m: string) => void said.push(m);
  try {
    welcome(socket, { calendars: [calendarOp(LEAVE, 30)] });
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(store().sheet.resourceCalendars[ALICE], LEAVE, "control: it landed");
  assert.deepEqual(said, []);
  detach();
});
