/**
 * The live session — `spec.md` §13.3, ROADMAP 4.3.
 *
 * ⚠ **These tests exist because everything below this store was already tested and
 * none of it was CALLED.** `sync/`'s client, transport, bridge and diff have been
 * green since 2026-07-29 with no production caller at all — the failure mode this
 * repo has hit four times, where a unit test of a correct component says nothing
 * about whether anything reaches for it. So every test here drives the real store,
 * the real bridge and the real sheet store through a fake socket, and asserts what
 * arrives at the far end.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useCollabStore } from "./collabStore";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import type { Sheet } from "../model";
import type { SocketLike } from "../sync/transport";
import type { ColumnId, RowId } from "../model";

class FakeSocket implements SocketLike {
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  closed = false;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    this.closed = true;
    this.onclose?.();
  }
  open(): void {
    this.onopen?.();
  }
  deliver(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  ops(): Record<string, unknown>[] {
    return this.sent.filter((m) => m.t === "sheetOp").flatMap((m) => m.ops as Record<string, unknown>[]);
  }
}

const SHEET = "sht_test";

/** Connect the real store to a fake socket and hand back both. */
function connected(): { socket: FakeSocket } {
  // ⚠ The store's sheet id must EQUAL the `sheetId` we connect with, because that is
  // what production does — `actions.ts` passes `sheet.id`. This harness used to set a
  // `demoSheet()` with its own random id and connect with the constant `SHEET`, so
  // the bridge's "am I still looking at that programme?" guard had nothing to hold.
  useSheetStore.getState().setSheet({ ...demoSheet(), id: SHEET as unknown as Sheet["id"] });
  const socket = new FakeSocket();
  useCollabStore.getState().connect({
    // ⚠ Handed over, as production does from `conductor/actions.ts`. `collabStore`
    // no longer imports the sheet store — that back-import was §5's last cycle.
    store: useSheetStore,
    url: "ws://x",
    room: "project:p1",
    sheetId: SHEET,
    token: "",
    author: "me",
    clientId: "ME",
    name: "Me",
    color: "#f00",
    connect: () => socket,
  });
  socket.open();
  return { socket };
}

const collab = () => useCollabStore.getState();
const sheet = () => useSheetStore.getState();

test("connecting reaches the socket, and the state says so", () => {
  const { socket } = connected();
  assert.equal(socket.sent.length > 0, true, "no hello was sent");
  assert.equal(socket.sent[0]!.t, "hello");
  assert.equal(collab().status, "live");
  assert.equal(collab().room, "project:p1");
  collab().disconnect();
});

test("⚠ a local edit reaches the room — the whole point, and it had no caller before", () => {
  const { socket } = connected();
  const rowId = sheet().sheet.rows[1]!.id;
  const columnId = sheet().sheet.columns[0]!.id;
  sheet().setCell(rowId, columnId, "Excavate footings");

  const ops = socket.ops();
  assert.equal(ops.length, 1, "the edit did not reach the socket");
  assert.equal(ops[0]!.kind, "cell");
  assert.equal(ops[0]!.value, "Excavate footings");
  collab().disconnect();
});

test("a remote cell reaches the sheet", () => {
  const { socket } = connected();
  const rowId = sheet().sheet.rows[1]!.id;
  const columnId = sheet().sheet.columns[0]!.id;
  socket.deliver({
    t: "sheetOp",
    ops: [{ kind: "cell", sheetId: SHEET, rowId, columnId, value: "theirs", ts: 99, author: "sam" }],
    from: "SAM",
    clock: 99,
  });
  assert.equal(sheet().sheet.rows[1]!.cells[columnId], "theirs");
  collab().disconnect();
});

test("⚠ DISCONNECTING stops the emission — a detached bridge must not keep sending", () => {
  const { socket } = connected();
  collab().disconnect();
  const before = socket.ops().length;
  sheet().setCell(sheet().sheet.rows[1]!.id, sheet().sheet.columns[0]!.id, "after");
  assert.equal(socket.ops().length, before, "a closed session was still emitting");
  assert.equal(collab().status, "idle");
});

test("⚠ RE-connecting does not leave the old session emitting too", () => {
  // Two live transports on one store both diff every commit, so every edit is sent
  // twice — and under LWW the second beats the first, which is this client fighting
  // itself. The old socket must go quiet.
  const first = connected();
  const second = connected();
  const beforeFirst = first.socket.ops().length;
  sheet().setCell(sheet().sheet.rows[1]!.id, sheet().sheet.columns[0]!.id, "once");
  assert.equal(first.socket.ops().length, beforeFirst, "the previous session was still emitting");
  assert.equal(second.socket.ops().length, 1);
  collab().disconnect();
});

test("§13.3 — an overwrite of this person's value becomes a conflict with a restore", () => {
  const { socket } = connected();
  const rowId = sheet().sheet.rows[1]!.id as RowId;
  const columnId = sheet().sheet.columns[0]!.id as ColumnId;
  sheet().setCell(rowId, columnId, "mine");

  // Somebody else's op wins the race — a later Lamport stamp.
  socket.deliver({
    t: "sheetOp",
    ops: [{ kind: "cell", sheetId: SHEET, rowId, columnId, value: "theirs", ts: 500, author: "sam" }],
    from: "SAM",
    clock: 500,
  });

  const conflicts = collab().conflicts;
  assert.equal(conflicts.length, 1, "the loss was not surfaced");
  assert.equal(conflicts[0]!.mine, "mine");
  assert.equal(conflicts[0]!.theirs, "theirs");
  assert.equal(conflicts[0]!.by, "sam");

  // ⚠ Restore re-races rather than winning by fiat: it writes this person's value
  // back as a NEW op, which the room decides on like any other.
  collab().restore(conflicts[0]!);
  assert.equal(sheet().sheet.rows[1]!.cells[columnId], "mine", "restore did not write the value back");
  assert.equal(collab().conflicts.length, 0, "the conflict outlived its restore");
  collab().disconnect();
});

test("dismissing a conflict clears it without writing anything", () => {
  const { socket } = connected();
  const rowId = sheet().sheet.rows[1]!.id as RowId;
  const columnId = sheet().sheet.columns[0]!.id as ColumnId;
  sheet().setCell(rowId, columnId, "mine");
  socket.deliver({
    t: "sheetOp",
    ops: [{ kind: "cell", sheetId: SHEET, rowId, columnId, value: "theirs", ts: 500, author: "sam" }],
    from: "SAM",
    clock: 500,
  });
  assert.equal(collab().conflicts.length, 1);
  collab().dismiss(collab().conflicts[0]!);
  assert.equal(collab().conflicts.length, 0);
  assert.equal(sheet().sheet.rows[1]!.cells[columnId], "theirs", "dismiss wrote a value");
  collab().disconnect();
});

test("⚠ disconnecting does NOT clear conflicts — they are losses, not session state", () => {
  // Otherwise closing the session is the fastest way to lose an edit for good.
  const { socket } = connected();
  const rowId = sheet().sheet.rows[1]!.id as RowId;
  const columnId = sheet().sheet.columns[0]!.id as ColumnId;
  sheet().setCell(rowId, columnId, "mine");
  socket.deliver({
    t: "sheetOp",
    ops: [{ kind: "cell", sheetId: SHEET, rowId, columnId, value: "theirs", ts: 500, author: "sam" }],
    from: "SAM",
    clock: 500,
  });
  assert.equal(collab().conflicts.length, 1);
  collab().disconnect();
  assert.equal(collab().conflicts.length, 1, "closing the session swallowed a lost edit");
});

test("presence: peers arrive, and this client is not in its own list", () => {
  const { socket } = connected();
  socket.deliver({
    t: "presence",
    // ⚠ `members`, not `peers` — the ENVELOPE is the servers repo's shape and
    // Sequence mirrors it (`sync/protocol.ts`). A frame that misses the schema is
    // dropped whole and silently, which is what the first draft of this test hit.
    // ⚠ Name, colour and position live INSIDE `presence` — a member is
    // `{clientId, presence}`, not a flattened peer.
    members: [
      { clientId: "ME", presence: { name: "Me", color: "#f00" } },
      {
        clientId: "SAM",
        presence: {
          name: "Sam",
          color: "#0f0",
          sheet: { sheetId: SHEET, rowId: "row_1", columnId: "col_1", editing: false },
        },
      },
    ],
  });
  const peers = collab().peers;
  assert.deepEqual(peers.map((p) => p.clientId), ["SAM"], "this client is in its own peer list");
  assert.equal(peers[0]!.sheet?.rowId, "row_1");
  collab().disconnect();
});

test("publishSelection is safe with no session, and reaches the socket with one", () => {
  // ⚠ The no-session case is the one that matters: the grid publishes on every
  // selection change, and a store that threw when offline would break the app for
  // everyone not collaborating.
  useCollabStore.getState().publishSelection({ rowId: "row_1", columnId: "col_1" });

  const { socket } = connected();
  const before = socket.sent.length;
  collab().publishSelection({ rowId: "row_2", columnId: "col_2" });
  const frames = socket.sent.slice(before).filter((m) => m.t === "presence");
  assert.equal(frames.length, 1, "the selection did not reach the room");
  collab().disconnect();
});

test("⚠ A5's derived columns are declared on connect, before any op", () => {
  // The room refuses EVERY cell op until it has this list (`columns-undeclared`),
  // and a real two-client session proved it: row ops went through while cells
  // silently did not. The declaration must precede the ops it admits.
  const { socket } = connected();
  const declaration = socket.sent.find((m) => m.t === "sheetColumns");
  assert.ok(declaration, "no declaration was sent");
  const ids = declaration!.derivedColumnIds as string[];
  assert.ok(ids.length > 0, "the fixture has no derived columns — it proves nothing");
  assert.equal(declaration!.sheetId, SHEET);

  const firstOpAt = socket.sent.findIndex((m) => m.t === "sheetOp");
  const declaredAt = socket.sent.findIndex((m) => m.t === "sheetColumns");
  assert.ok(firstOpAt < 0 || declaredAt < firstOpAt, "an op was sent before the declaration");
  collab().disconnect();
});

test("⚠ the declaration is RE-SENT on a reconnect — a restarted room has forgotten it", () => {
  // ⚠ And it rides with the HANDSHAKE rather than waiting for the welcome: this
  // transport is "live" from socket-open, so a declaration that waited would arrive
  // after the queued ops it exists to admit.
  const { socket } = connected();
  assert.equal(socket.sent.filter((m) => m.t === "sheetColumns").length, 1);
  socket.open(); // what a reconnect does
  assert.equal(
    socket.sent.filter((m) => m.t === "sheetColumns").length,
    2,
    "a reconnect left the room refusing every cell op",
  );
  collab().disconnect();
});

test("⚠ a JOINER receives the room's existing state, not just what happens next", () => {
  // Without hydration a joiner sees a live room's OPS and nothing that was there
  // before — they open a four-hundred-row programme and find it empty until
  // somebody types. `welcome` carries their slice; this replays it.
  const { socket } = connected();
  const before = sheet().sheet.rows.length;
  socket.deliver({
    t: "welcome",
    clientId: "ME",
    clock: 12,
    members: [],
    // ⚠ `room` and `clock` are REQUIRED on the snapshot — a frame that misses the
    // schema is dropped whole and silently, which is what the first draft of this
    // test hit. Suspect the probe.
    snapshot: {
      room: "project:p1",
      clock: 12,
      sheet: {
        [SHEET]: {
          rows: [
            { kind: "row", sheetId: SHEET, rowId: "row_theirs1", parentId: null, order: "zt", ts: 1, author: "sam" },
            { kind: "row", sheetId: SHEET, rowId: "row_theirs2", parentId: "row_theirs1", order: "n", ts: 2, author: "sam" },
          ],
          cells: [
            { kind: "cell", sheetId: SHEET, rowId: "row_theirs1", columnId: "col_x", value: "Phase 3", ts: 3, author: "sam" },
          ],
          derivedColumnIds: [],
        },
      },
    },
  });

  const rows = sheet().sheet.rows;
  assert.equal(rows.length, before + 2, "the joiner's slice did not arrive");
  const parent = rows.find((r) => r.id === "row_theirs1")!;
  assert.equal(parent.order, "zt");
  assert.equal(parent.cells["col_x"], "Phase 3", "the row arrived without its cells");
  assert.equal(rows.find((r) => r.id === "row_theirs2")!.parentId, "row_theirs1");
  collab().disconnect();
});

test("⚠ hydration MERGES — a filtered reader's slice must not delete what it omits", () => {
  // Invariant 6: twelve rows of four hundred. A hydration that replaced the sheet
  // would delete the other 388 — the exact loss A16 exists to make impossible.
  const { socket } = connected();
  const mine = sheet().sheet.rows.map((r) => r.id);
  socket.deliver({
    t: "welcome",
    clientId: "ME",
    clock: 4,
    members: [],
    snapshot: { room: "project:p1", clock: 4, sheet: { [SHEET]: { rows: [{ kind: "row", sheetId: SHEET, rowId: "row_one", parentId: null, order: "zz", ts: 1, author: "sam" }], cells: [], derivedColumnIds: [] } } },
  });
  for (const id of mine) {
    assert.ok(sheet().sheet.rows.some((r) => r.id === id), `hydration deleted ${id}`);
  }
  collab().disconnect();
});

test("⚠ hydration is NOT echoed back to the room", () => {
  // It arrived from there. Without the guard the joiner would send the room its own
  // state back, one op per row, on every join.
  const { socket } = connected();
  const before = socket.ops().length;
  socket.deliver({
    t: "welcome",
    clientId: "ME",
    clock: 4,
    members: [],
    snapshot: { room: "project:p1", clock: 4, sheet: { [SHEET]: { rows: [{ kind: "row", sheetId: SHEET, rowId: "row_echo", parentId: null, order: "zz", ts: 1, author: "sam" }], cells: [], derivedColumnIds: [] } } },
  });
  assert.equal(socket.ops().length, before, "the joiner echoed its own hydration");
  collab().disconnect();
});

test("hydration for ANOTHER sheet is ignored", () => {
  const { socket } = connected();
  const before = sheet().sheet.rows.length;
  socket.deliver({
    t: "welcome",
    clientId: "ME",
    clock: 4,
    members: [],
    snapshot: { room: "project:p1", clock: 4, sheet: { sht_elsewhere: { rows: [{ kind: "row", sheetId: "sht_elsewhere", rowId: "row_x", parentId: null, order: "n", ts: 1, author: "s" }], cells: [], derivedColumnIds: [] } } },
  });
  assert.equal(sheet().sheet.rows.length, before);
  collab().disconnect();
});

test("⚠⚠ OPENING A FILE while connected sends nothing to the room — end to end", () => {
  // The user action behind the bug found on 2026-08-01: connect to a shared
  // programme, then File ▸ Open. `sheetStore.open()` replaces the sheet wholesale and
  // knows nothing about collaboration, so the bridge saw one enormous commit and
  // `diffRows` tombstoned every row of the SHARED programme, for everybody.
  const { socket } = connected();
  const sharedRows = useSheetStore.getState().sheet.rows.length;
  assert.ok(sharedRows > 0, "the control — the connected programme has rows to lose");
  socket.sent.length = 0;

  // Exactly what opening a file does: a different programme, with its own id.
  useSheetStore.setState({ sheet: demoSheet() });

  const ops = socket.sent.filter((m) => m.t === "sheetOp").flatMap((m) => m.ops as { kind: string }[]);
  assert.deepEqual(ops, [], "opening a file pushed its contents — and deletes — into the shared room");
  useCollabStore.getState().disconnect();
});

test("⚠⚠ OPENING A FILE while connected LEAVES the room — the session, not just the data", () => {
  // The other half of 2026-08-01's bug. Keeping the data safe left the SESSION
  // incoherent: the socket stayed open, presence still said this person was here,
  // and every edit they made went nowhere.
  const { socket } = connected();
  assert.equal(collab().status, "live", "the control — the session is live before the open");

  useSheetStore.setState({ sheet: demoSheet() });

  assert.equal(collab().status, "idle", "the session survived a programme change");
  assert.equal(collab().room, null, "the room outlived the programme it was for");
  assert.equal(collab().sheetId, null);
  assert.equal(socket.closed, true, "the transport was left open with nothing behind it");
});

test("⚠ an ordinary edit does NOT leave the room — the guard that stops it over-firing", () => {
  // An edit, an undo and a recompute each mint a NEW `sheet` object for the same
  // programme. A watcher keyed on object identity would leave the room on the first
  // keystroke, which is a worse bug than the one it fixes.
  const { socket } = connected();
  const rowId = sheet().sheet.rows[1]!.id as RowId;
  const columnId = sheet().sheet.columns[0]!.id as ColumnId;

  sheet().setCell(rowId, columnId, "still here");
  assert.equal(collab().status, "live", "an ordinary edit closed the session");
  sheet().undo();
  assert.equal(collab().status, "live", "an undo closed the session");
  assert.equal(socket.closed, false);

  assert.equal(socket.ops().length > 0, true, "the session stopped emitting while still live");
  collab().disconnect();
});

test("⚠⚠ a conflict SURVIVES a programme change, and its restore REFUSES to write", () => {
  // A conflict offers a one-click restore that writes `mine` back through `setCell`.
  // Once the window shows a different programme those row and column ids name
  // somebody else's document — and a file opened from a COPY of the shared programme
  // shares its row ids, so the stale write would LAND rather than miss. The refusal
  // is what lets the list survive rather than being cleared to make it safe.
  const { socket } = connected();
  const rowId = sheet().sheet.rows[1]!.id as RowId;
  const columnId = sheet().sheet.columns[0]!.id as ColumnId;
  sheet().setCell(rowId, columnId, "mine");
  socket.deliver({
    t: "sheetOp",
    ops: [{ kind: "cell", sheetId: SHEET, rowId, columnId, value: "theirs", ts: 500, author: "sam" }],
    from: "SAM",
    clock: 500,
  });
  assert.equal(collab().conflicts.length, 1, "the control — there is a conflict to carry");
  const conflict = collab().conflicts[0]!;

  // ⚠ The opened file SHARES the shared programme's row and column ids — a copy of
  // it, which is the case where a stale restore lands instead of missing.
  const copy = demoSheet();
  copy.rows[1]!.id = rowId;
  copy.columns[0]!.id = columnId;
  copy.rows[1]!.cells = { [columnId]: "the copy's own value" };
  useSheetStore.setState({ sheet: copy });
  assert.equal(collab().status, "idle", "the control — the session left");

  assert.equal(collab().conflicts.length, 1, "a lost edit was swallowed by opening a file");
  collab().restore(conflict);
  assert.equal(
    sheet().sheet.rows[1]!.cells[columnId],
    "the copy's own value",
    "a restore wrote a stale value into an unrelated document",
  );
});

test("⚠ a conflict becomes restorable again when its own programme is REOPENED", () => {
  // The point of refusing rather than clearing: the offer is suspended, not lost.
  const { socket } = connected();
  const rowId = sheet().sheet.rows[1]!.id as RowId;
  const columnId = sheet().sheet.columns[0]!.id as ColumnId;
  const shared = sheet().sheet;
  sheet().setCell(rowId, columnId, "mine");
  socket.deliver({
    t: "sheetOp",
    ops: [{ kind: "cell", sheetId: SHEET, rowId, columnId, value: "theirs", ts: 500, author: "sam" }],
    from: "SAM",
    clock: 500,
  });
  const conflict = collab().conflicts[0]!;

  useSheetStore.setState({ sheet: demoSheet() }); // away…
  useSheetStore.setState({ sheet: shared }); // …and back

  collab().restore(conflict);
  assert.equal(sheet().sheet.rows[1]!.cells[columnId], "mine", "the restore never came back");
});

test("⚠ joining the room for the programme you just OPENED works — no stale watcher", () => {
  // The reason the watcher is dropped in `teardown` rather than in `disconnect`: one
  // holding the previous programme's id would leave the new session the moment
  // anything changed under it.
  const { socket } = connected();
  const opened = demoSheet();
  useSheetStore.setState({ sheet: opened });
  assert.equal(collab().status, "idle", "the control — the first session left");

  const second = new FakeSocket();
  collab().connect({
    store: useSheetStore,
    url: "ws://x",
    room: "project:p2",
    sheetId: String(opened.id),
    token: "",
    author: "me",
    clientId: "ME",
    name: "Me",
    color: "#f00",
    connect: () => second,
  });
  second.open();
  assert.equal(collab().status, "live");

  sheet().setCell(opened.rows[1]!.id as RowId, opened.columns[0]!.id as ColumnId, "in the new room");
  assert.equal(collab().status, "live", "a stale watcher closed the session it was not for");
  assert.equal(second.ops().length, 1, "the new session did not emit");
  collab().disconnect();
  assert.equal(socket.closed, true);
});

/**
 * ⚠⚠ **WHO SEES BOTH THE SHEET STORE AND `sync/` — A LIST, BECAUSE THIS CLAIM
 * HAS NOW GONE STALE TWICE.**
 *
 * `collabStore.ts` said it was "the only place that has seen both". An earlier
 * sweep found four files, followed the question to `plan.md` §5's "enforced by
 * lint" — which was false, and became 27 runtime violations and the layer guard —
 * and **never corrected the sentence that started it**. The next sweep found the
 * same sentence again. A finding that generates work still has to fix the thing
 * that generated it.
 *
 * ⚠ Two different claims live here and only ONE was ever wrong. That `sheet/` and
 * `sync/` do not know about each other is TRUE — asserted below — and it is the
 * architectural point. That one module alone sees both was the decoration, and it
 * is what rotted.
 */
test("⚠⚠ the files that see BOTH the sheet store and sync/ are listed, not counted", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join, dirname, relative } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const src = join(dirname(fileURLToPath(import.meta.url)), "..");

  /**
   * ⚠⚠ **`state/collabStore.ts` IS DELIBERATELY ABSENT, AND IT IS THE MODULE THAT
   * CLAIMED TO BE THE ONLY ONE HERE.** It does not import the sheet store — it
   * takes `sync/bridge`'s structural `StoreLike`. The 2026-08-24 `state↔store`
   * closure decoupled it, which made its own comment false a SECOND way, on top
   * of the three files below that it never accounted for.
   */
  const SEES_BOTH = [
    "conductor/actions/costScenarioActions.ts", // sync/publish
    "conductor/actions/searchShellActions.ts", // sync/publish
    "conductor/actions/workspaceCollabActions.ts", // sync/permissionsApi, sync/publish
    "render/grid/Grid.tsx", // sync/presence
    "ui/ConflictBanner.tsx", // sync/client
  ];

  const both: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === "common" || e.name === "licensing") continue;
        walk(p);
        continue;
      }
      if (!/\.tsx?$/.test(e.name) || /\.test\.tsx?$/.test(e.name)) continue;
      const t = readFileSync(p, "utf8");
      // ⚠ IMPORTS, not mentions. `sync/` names `sheetStore` in three comments and
      // imports it nowhere, and a grep for the word would call that a violation.
      if (/from\s+"[^"]*sheetStore"/.test(t) && /from\s+"[^"]*\/sync\/[^"]*"/.test(t))
        both.push(relative(src, p).replace(/\\/g, "/"));
    }
  };
  walk(src);
  assert.deepEqual(both.sort(), [...SEES_BOTH].sort(), "update this list AND the prose in collabStore.ts");
});

test("⚠⚠ the half that is actually load-bearing: sheet/ and sync/ do not import each other", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const src = join(dirname(fileURLToPath(import.meta.url)), "..");

  assert.ok(
    !/from\s+"[^"]*\/sync\//.test(readFileSync(join(src, "store/sheetStore.ts"), "utf8")),
    "the sheet store has started importing sync/ — the bridge exists so it never has to",
  );
  const offenders = readdirSync(join(src, "sync"))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
    .filter((f) => /from\s+"[^"]*sheetStore"/.test(readFileSync(join(src, "sync", f), "utf8")));
  assert.deepEqual(offenders, [], "sync/ has started importing the sheet store");
});

test("⛔⛔ a stated IDENTITY reaches the room — the mutant drops it silently", () => {
  /**
   * ⚠⚠ **A survivor from sweep fourteen, and it is a real defect rather than a
   * bookkeeping one.** `...(opts.identity === undefined ? {} : { identity })`
   * mutated to `!== undefined` inverts the conditional spread: **a stated
   * identity is dropped and an absent one is passed as `undefined`.** The
   * transport's own comment says what identity is for — *"what the host resolves
   * a grant against"* — so §14's permissions would be evaluated against nobody
   * while the session otherwise looks perfectly normal.
   *
   * ⚠ Asserted on the WIRE, not on the store: the store holds `room`, `sheetId`
   * and the socket, and identity's only job is to leave the machine.
   */
  useSheetStore.getState().setSheet({ ...demoSheet(), id: SHEET as unknown as Sheet["id"] });
  const socket = new FakeSocket();
  useCollabStore.getState().connect({
    store: useSheetStore,
    url: "ws://x",
    room: "project:p1",
    sheetId: SHEET,
    token: "",
    author: "me",
    clientId: "ME",
    name: "Me",
    color: "#f00",
    identity: "ana@example.com",
    connect: () => socket,
  });
  socket.open();
  const hello = socket.sent.find((m) => m.t === "hello") as { identity?: string } | undefined;
  assert.ok(hello, "no hello was sent");
  assert.equal(hello.identity, "ana@example.com", "the identity never reached the room");
  collab().disconnect();
});

test("⚠ and with NO identity the field is absent, not `undefined` — the control", () => {
  // The other half of the conditional spread. An explicit `identity: undefined`
  // on the wire is a different message from one without the key, and JSON keeps
  // the distinction by dropping it — so the receiver cannot tell "not stated"
  // from "stated as nothing" unless this stays absent.
  const { socket } = connected();
  const hello = socket.sent.find((m) => m.t === "hello") as Record<string, unknown> | undefined;
  assert.ok(hello, "no hello was sent");
  assert.equal("identity" in hello, false, "an unstated identity was sent as a key");
  collab().disconnect();
});

test("presentationRoleRefused flips true when __presentation__ op is refused with reason role and clears cleanly", () => {
  const { socket } = connected();
  assert.equal(collab().presentationRoleRefused, false);
  socket.onmessage?.({
    data: JSON.stringify({
      t: "sheetRefused",
      refused: [
        {
          reason: "role",
          op: { kind: "resourceCalendar", sheetId: SHEET, resourceId: "__presentation__", value: null, ts: 1, author: "me" },
        },
      ],
    }),
  });
  assert.equal(collab().presentationRoleRefused, true);
  collab().clearPresentationRoleRefused();
  assert.equal(collab().presentationRoleRefused, false);

  socket.onmessage?.({
    data: JSON.stringify({
      t: "sheetRefused",
      refused: [
        {
          reason: "role",
          op: { kind: "resourceCalendar", sheetId: SHEET, resourceId: "__presentation__", value: null, ts: 2, author: "me" },
        },
      ],
    }),
  });
  assert.equal(collab().presentationRoleRefused, true);
  collab().disconnect();
  assert.equal(collab().presentationRoleRefused, false);
});

test("recordCloudNotification keeps newest-first feed capped at 50 and clearCloudNotifications empties it", () => {
  collab().clearCloudNotifications();
  for (let i = 1; i <= 55; i++) {
    collab().recordCloudNotification({
      id: `ev-${i}`,
      event: i % 2 === 0 ? "draft.push" : "signrequest.completed",
      title: `Event ${i}`,
      raw: {},
    });
  }
  const list = collab().cloudNotifications;
  assert.equal(list.length, 50);
  assert.equal(list[0]?.id, "ev-55");
  assert.equal(list[49]?.id, "ev-6");
  assert.equal(collab().lastCloudNotification?.id, "ev-55");
  collab().clearCloudNotifications();
  assert.equal(collab().cloudNotifications.length, 0);
  assert.equal(collab().lastCloudNotification, null);
});
