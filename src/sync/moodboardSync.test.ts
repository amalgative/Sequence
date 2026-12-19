/**
 * Live multi-user Mood Board sync tests (`MOODBOARD_SYNC_RESOURCE_ID` over wire 1.4.0).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { defaultMoodboardLayout, MOODBOARD_SYNC_RESOURCE_ID } from "../model/moodboard";
import { createSheetBridge, PRESENTATION_SYNC_RESOURCE_ID } from "./bridge";
import { encodePresentationSync, type PresentationPresenceState } from "./presentationSync";
import { diffMoodboard, diffResourceCalendars } from "./diff";
import { SheetTransport, type SocketLike } from "./transport";
import type { SheetOp } from "../model/wire";
import type { Sheet } from "../model";

const SHEET = "sht_moodboard_sync";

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

function wireWithDefer(defer?: (fn: () => void) => void) {
  useSheetStore.getState().setSheet({ ...demoSheet(), id: SHEET as unknown as Sheet["id"] });
  const socket = new FakeSocket();
  const bridge = createSheetBridge(useSheetStore, SHEET, { defer });
  const transport = new SheetTransport({
    url: "ws://x",
    room: "project:mb1",
    clientId: "ME",
    token: "",
    author: "me",
    name: "Me",
    color: "#2E7D32",
    apply: bridge.apply,
    connect: () => socket,
    schedule: () => {},
  });
  transport.open();
  socket.onopen?.();
  const detach = bridge.attach(transport);
  const firstRow = useSheetStore.getState().sheet.rows[0]!.id;
  return { socket, bridge, detach, firstRow };
}

test("diffMoodboard detects layout changes and diffResourceCalendars ignores __moodboard__", () => {
  const base = demoSheet();
  const next: Sheet = {
    ...base,
    moodboard: { ...defaultMoodboardLayout(), background: "cork" },
  };
  assert.equal(diffMoodboard(base, next).changed, true);
  assert.equal(diffMoodboard(next, { ...next, moodboard: { ...next.moodboard! } }).changed, false);

  const calPrev: Sheet = { ...base, resourceCalendars: {} };
  const calNext: Sheet = {
    ...base,
    resourceCalendars: {
      [MOODBOARD_SYNC_RESOURCE_ID]: {
        baseCalendarId: null,
        workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
        exceptions: [],
      },
    },
  };
  assert.deepEqual(diffResourceCalendars(calPrev, calNext), []);
});

test("Mood Board updates debounce during drags, coalesce on teardown, and emit resourceCalendar ops", () => {
  const queued: (() => void)[] = [];
  const { socket, detach, firstRow } = wireWithDefer((fn) => queued.push(fn));

  useSheetStore.getState().setMoodboardLayout((cur) => ({
    ...cur,
    cards: { ...cur.cards, [firstRow]: { x: 100, y: 120, w: 240, h: 200, z: 1, frame: "card" } },
  }));
  useSheetStore.getState().setMoodboardLayout((cur) => ({
    ...cur,
    cards: { ...cur.cards, [firstRow]: { x: 320, y: 240, w: 240, h: 200, z: 2, frame: "polaroid" } },
  }));

  // Debounced — nothing emitted until defer fires or teardown runs
  assert.equal(queued.length, 1);
  assert.equal(socket.ops().filter((o) => o.kind === "resourceCalendar").length, 0);

  // Teardown flushes latest position immediately without emitting intermediate frames
  detach();
  const mbOps = socket.ops().filter(
    (o): o is Extract<SheetOp, { kind: "resourceCalendar" }> =>
      o.kind === "resourceCalendar" && o.resourceId === MOODBOARD_SYNC_RESOURCE_ID,
  );
  assert.equal(mbOps.length, 1);
  const sentCards = (mbOps[0]!.value as { cards: Record<string, { x: number; frame: string }> }).cards;
  assert.equal(sentCards[firstRow]!.x, 320);
  assert.equal(sentCards[firstRow]!.frame, "polaroid");
});

test("Remote Mood Board op applies to store under echo guard and rejects malformed payloads", () => {
  const { socket, bridge, detach, firstRow } = wireWithDefer((fn) => fn());
  const remoteLayout = {
    background: "cork",
    snapToGrid: true,
    cards: { [firstRow]: { x: 480, y: 160, w: 260, h: 220, z: 3, frame: "sticky", pinned: true } },
    frames: [],
    swatches: [],
    connectors: [],
  };

  bridge.apply({
    kind: "resourceCalendar",
    sheetId: SHEET,
    resourceId: MOODBOARD_SYNC_RESOURCE_ID,
    value: remoteLayout,
    author: "colleague#s1",
    ts: 42,
  });

  const stored = useSheetStore.getState().sheet.moodboard;
  assert.equal(stored?.background, "cork");
  assert.equal(stored?.cards[firstRow]?.x, 480);
  assert.equal(stored?.cards[firstRow]?.pinned, true);
  // Echo guard: remote op must NOT re-emit onto socket
  assert.equal(socket.ops().length, 0);

  // Malformed payload refuses cleanly without wiping existing layout
  const warnings: string[] = [];
  const origWarn = console.warn;
  console.warn = (msg?: unknown) => warnings.push(String(msg ?? ""));
  try {
    bridge.apply({
      kind: "resourceCalendar",
      sheetId: SHEET,
      resourceId: MOODBOARD_SYNC_RESOURCE_ID,
      value: { background: "invalid-bg-enum" },
      author: "colleague#s1",
      ts: 43,
    });
  } finally {
    console.warn = origWarn;
  }
  assert.equal(warnings.length, 1);
  assert.equal(useSheetStore.getState().sheet.moodboard?.background, "cork");
  detach();
});

test("Mood Board sync carries V5 strokes and V6 shapes over resourceCalendar ops", () => {
  const { socket, bridge, detach } = wireWithDefer((fn) => fn());
  const remoteLayout = {
    background: "grid",
    snapToGrid: true,
    cards: {},
    frames: [],
    swatches: [],
    connectors: [],
    strokes: [{ id: "mbk_sync1", mode: "pen", color: "#1f2937", width: 3, points: [[10, 20], [80, 90]] }],
    shapes: [{ id: "mbp_sync1", kind: "text", x: 100, y: 100, w: 160, h: 40, text: "Remote label" }],
  };

  bridge.apply({
    kind: "resourceCalendar",
    sheetId: SHEET,
    resourceId: MOODBOARD_SYNC_RESOURCE_ID,
    value: remoteLayout,
    author: "peer#2",
    ts: 99,
  });

  const stored = useSheetStore.getState().sheet.moodboard;
  assert.equal(stored?.strokes?.length, 1);
  assert.equal(stored?.shapes?.length, 1);
  assert.equal(stored?.shapes?.[0]?.text, "Remote label");
  assert.equal(socket.ops().length, 0);
  detach();
});

test("Presentation presence and Pin-Up votes round-trip over PRESENTATION_SYNC_RESOURCE_ID", () => {
  const received: (PresentationPresenceState | null)[] = [];
  useSheetStore.getState().setSheet({ ...demoSheet(), id: SHEET as unknown as Sheet["id"] });
  const socket = new FakeSocket();
  const bridge = createSheetBridge(useSheetStore, SHEET, {
    defer: (fn) => fn(),
    onPresentationPresence: (presence) => received.push(presence),
  });
  const transport = new SheetTransport({
    url: "ws://x",
    room: "project:mb-pres",
    clientId: "ME",
    token: "",
    author: "presenter#1",
    name: "Presenter",
    color: "#2E7D32",
    apply: bridge.apply,
    connect: () => socket,
    schedule: () => {},
  });
  transport.open();
  socket.onopen?.();
  const detach = bridge.attach(transport);

  bridge.sendPresentationPresence({
    presenterId: "u_alice",
    presenterName: "Alice",
    slideIndex: 3,
    slideId: "milestoneMap",
    updatedAt: 1700000001234,
    active: true,
    votes: { u_alice: "A", u_bob: "B" },
  });
  const presOp = socket.ops().find(
    (o) => o.kind === "resourceCalendar" && o.resourceId === PRESENTATION_SYNC_RESOURCE_ID,
  );
  assert.ok(presOp, "expected resourceCalendar op for presentation presence");

  bridge.apply({
    kind: "resourceCalendar",
    sheetId: SHEET,
    resourceId: PRESENTATION_SYNC_RESOURCE_ID,
    value: encodePresentationSync({
      presenterId: "u_bob",
      presenterName: "Bob",
      slideIndex: 1,
      slideId: "schedule",
      updatedAt: 1700000005678,
      active: true,
      votes: { u_bob: "A" },
    }),
    author: "bob#2",
    ts: 100,
  });
  assert.equal(received.length, 1);
  assert.equal(received[0]?.presenterName, "Bob");
  assert.equal(received[0]?.slideIndex, 1);
  assert.deepEqual(received[0]?.votes, { u_bob: "A" });
  detach();
});
