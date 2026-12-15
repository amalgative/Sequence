/**
 * An identity that holds a `#` — the sharer of a shared scenario, as Sequence writes it and as the
 * room reads it (0.6.6).
 *
 * The room takes a `scenario` op's writer to be the text before its author's LAST `#` (the Server's
 * `identityOf`, copied below as `roomIdentityOf`) and refuses a header whose `sharedBy` is anybody
 * else (`not-sharer`). This session's author is `<identity>#<8 hex>` (`collab.connect`), so the two
 * agree only if `sharedBy` is the identity AS SET. The bridge used to put the identity itself through
 * `identityOf` — the AUTHOR rule — so "ann#site2" shared as "ann", and the room refused the person's
 * own share. And the same cut made a colleague "ann#other" this person's own on the way back in.
 *
 * ⚠ Through `collabStore.connect`, the production wiring, with the author built as `collab.connect`
 * builds it: the bridge's identity comes from there, not from a test's hand.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useCollabStore } from "../state/collabStore";
import { useSheetStore } from "../store/sheetStore";
import { appendRow, createScheduleSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import { encodeSharedScenario } from "../model/scenarioShare";
import { identityOf } from "./client";
import type { SocketLike } from "./transport";
import type { Row, RowId, Sheet } from "../model";
import type { ScenarioOp, SheetOp } from "../model/wire";

/** The room's rule, byte for byte (`packages/sync-core/src/room.ts`, `identityOf`). */
function roomIdentityOf(author: string): string {
  const at = author.lastIndexOf("#");
  return at > 0 ? author.slice(0, at) : author;
}

class FakeSocket implements SocketLike {
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    this.onclose?.();
  }
  ops(): SheetOp[] {
    return this.sent.filter((m) => m.t === "sheetOp").flatMap((m) => m.ops as SheetOp[]);
  }
}

const SHEET = "sht_identityhash";
const SCN = "scn_identityhash00000000000001";
const OTHER = "scn_identityhashother00000001";
const store = () => useSheetStore.getState();

/** Identities a person may type: a `#` inside, at either end, twice, doubled — and one with none. */
const IDENTITIES = ["ann#site2", "#ann", "ann#", "a##b", "ann@example.test#team#2", "ann@example.test"];

function schedule(): Sheet {
  const base = createScheduleSheet();
  const name = base.columns[0]!.id as string;
  const dur = base.columns.find((c) => c.system === "duration")!.id as string;
  const rows: Row[] = [];
  rows.push(appendRow(rows, { [name]: "Dig", [dur]: "5d" }));
  rows.push(appendRow(rows, { [name]: "Pour", [dur]: "3d" }));
  const sheet: Sheet = { ...base, id: SHEET as unknown as Sheet["id"], rows: rows.map((r, i) => ({ ...r, id: `row_idhash${String(i).padStart(16, "0")}` as RowId })) };
  return { ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-21T00:00:00Z" })] };
}

/** Connect as `identity`, with the author `collab.connect` makes for it. */
function connectAs(identity: string): FakeSocket {
  store().stopEditingScenario();
  store().clearRoomScenarios();
  store().setSheet(schedule());
  store().clearRoomScenarios();
  const socket = new FakeSocket();
  useCollabStore.getState().connect({
    store: useSheetStore,
    url: "ws://x",
    room: "project:p1",
    sheetId: SHEET,
    token: "",
    // ⚠ As `collab.connect` builds it: the identity, one `#`, and eight hex digits.
    author: `${identity}#${crypto.randomUUID().slice(0, 8)}`,
    clientId: "ME",
    identity,
    name: "Ann",
    color: "#f00",
    connect: () => socket,
  });
  socket.onopen?.();
  return socket;
}

/** The bridge sends a share a quarter-second after the change (`DEFAULT_DEFER`). */
const settle = () => new Promise((r) => setTimeout(r, 400));

const headerOf = (socket: FakeSocket, id = SCN) =>
  socket.ops().filter((op): op is ScenarioOp => op.kind === "scenario" && op.scenarioId === id && op.part === 0 && op.value !== null).at(-1);

test("the author `collab.connect` makes reads back, by the room's rule, as the identity WHOLE — whatever it holds", () => {
  for (const identity of [...IDENTITIES, "#", "##", "a#b#c#d"]) {
    for (let i = 0; i < 20; i++) {
      const author = `${identity}#${crypto.randomUUID().slice(0, 8)}`;
      assert.equal(roomIdentityOf(author), identity, author);
      assert.equal(identityOf(author), roomIdentityOf(author), `Sequence's identityOf and the room's disagree on ${author}`);
    }
  }
});

test("⛔⛔ a share's `sharedBy` is the writer the room reads off the op's author — for an identity holding a `#` too", async () => {
  for (const identity of IDENTITIES) {
    const socket = connectAs(identity);
    try {
      assert.equal(store().shareScenario(SCN, 1_760_000_000_000), null);
      await settle();
      const header = headerOf(socket);
      assert.ok(header, `${identity}: no header was sent`);
      // The room's own check (`maySheetWrite`): anything else is refused `not-sharer`.
      assert.equal(header.value!.sharedBy, roomIdentityOf(header.author), `${identity}: the room would refuse this share as not-sharer`);
      assert.equal(header.value!.sharedBy, identity);
    } finally {
      useCollabStore.getState().disconnect();
    }
  }
});

test("⛔ coming back from the room: this person's own (another session) is theirs, and a colleague who shares the text before a `#` is NOT", async () => {
  const me = "ann#site2";
  const socket = connectAs(me);
  try {
    const live = store().sheet;
    const deliver = (scenarioId: string, sharedBy: string, session: string) => {
      const scenario = forkScenario(live, { id: scenarioId, name: `By ${sharedBy}`, createdAt: "2026-10-20T00:00:00Z" });
      const enc = encodeSharedScenario(scenario, { sharedBy, sharedByName: sharedBy, sharedAt: 1 });
      assert.ok(enc.ok);
      const author = `${sharedBy}#${session}`;
      const ops: ScenarioOp[] = enc.parts.map((p, i) => ({ kind: "scenario", sheetId: SHEET, scenarioId, part: i + 1, value: { ...p }, ts: 100 + i, author }));
      ops.push({ kind: "scenario", sheetId: SHEET, scenarioId, part: 0, value: { ...enc.header }, ts: 100 + enc.parts.length, author });
      socket.onmessage?.({ data: JSON.stringify({ t: "sheetOp", ops, from: "THEM", clock: 200 }) });
    };
    // "ann#other" — a colleague. The author rule cuts both to "ann"; they are not the same person.
    deliver(OTHER, "ann#other", "0f0f0f0f");
    const theirs = store().sharedScenarios.find((r) => r.scenario.id === OTHER);
    assert.ok(theirs, "the colleague's scenario arrived");
    assert.equal(theirs.mine, false, "a colleague whose identity starts the same as mine was taken for me");
    // This person, from another session — theirs.
    deliver("scn_identityhashmine000000001", me, "a0a0a0a0");
    const mine = store().sharedScenarios.find((r) => r.scenario.id === "scn_identityhashmine000000001");
    assert.ok(mine, "my scenario from another session arrived");
    assert.equal(mine.mine, true, "my own share, from another session, was not taken for mine");
  } finally {
    useCollabStore.getState().disconnect();
  }
});
