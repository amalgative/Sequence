/**
 * Multi-client live collaboration end-to-end test: two active peer sessions (Alice & Bob) connected
 * simultaneously through a bidirectional WebSocket relay hub implementing LWW, reconnect deltas,
 * column sync, resource calendars, recurring tasks, shared scenario threads, and offline outbox recovery.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { create } from "zustand";
import { createSheetBridge, type SyncedState } from "./bridge";
import { createCommentBridge } from "./commentBridge";
import { SheetTransport, type SocketLike, type TimerLike } from "./transport";
import { beats } from "./lww";
import { useCollabStore, type OutboxPersistence } from "../state/collabStore";
import { useCommentsStore } from "../state/commentsStore";
import { useSheetStore, scenariosSheet } from "../store/sheetStore";
import { scheduleSheet } from "../engine/bridge";
import { appendRow, createColumn, createScheduleSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import { scenarioThreadId, type SharedScenario } from "../model/scenarioShare";
import { RecurrencePatternSchema, RecurrenceSchema, type RecurrencePattern } from "../model/recurrence";
import { ResourceCalendarSchema, type ResourceCalendar } from "../model/resourceCalendar";
import type { Comment } from "../model/comment";
import type { CommentOp } from "../model/commentWire";
import { entityKey, type SheetOp, type WireValue } from "../model/wire";
import { ColumnSchema, type CellValue, type ColumnId, type Row, type RowId, type Sheet } from "../model";

const SHEET = "sht_livecollab";
const ROOM = "project:livecollab";
const SCN = "scn_sharedplan00000000001";
const ALICE = "alice@example.com";
const BOB = "bob@example.com";

class FakeTimer implements TimerLike {
  private next = 1;
  private pending = new Map<number, { fn: () => void; ms: number }>();
  set = (fn: () => void, ms: number) => {
    const id = this.next++;
    this.pending.set(id, { fn, ms });
    return id;
  };
  clear = (h: unknown) => void this.pending.delete(h as number);
  fire(ms: number): number {
    const due = [...this.pending.entries()].filter(([, t]) => t.ms <= ms);
    for (const [id, t] of due) {
      this.pending.delete(id);
      t.fn();
    }
    return due.length;
  }
}

class HubSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(
    private readonly hub: RelayHub,
    readonly peerKey: string,
  ) {}
  send(data: string): void {
    const slot = this.hub.peers.get(this.peerKey);
    if (slot?.socket === this) slot.inbox.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    const slot = this.hub.peers.get(this.peerKey);
    if (slot?.socket === this) {
      slot.socket = null;
      slot.joined = false;
    }
  }
}

interface PeerSlot {
  clientId: string;
  socket: HubSocket | null;
  toOpen: HubSocket | null;
  joined: boolean;
  inbox: Record<string, unknown>[];
  outbox: unknown[];
}

class RelayHub {
  clock = 0;
  log: { clock: number; op: SheetOp }[] = [];
  state = new Map<string, SheetOp>();
  commentLog: CommentOp[] = [];
  peers = new Map<string, PeerSlot>();

  connectFor = (peerKey: string, clientId: string): (() => SocketLike) => {
    return () => {
      const slot: PeerSlot = this.peers.get(peerKey) ?? {
        clientId,
        socket: null,
        toOpen: null,
        joined: false,
        inbox: [],
        outbox: [],
      };
      const socket = new HubSocket(this, peerKey);
      slot.socket = socket;
      slot.toOpen = socket;
      slot.joined = false;
      this.peers.set(peerKey, slot);
      return socket;
    };
  };

  cut(peerKey: string): void {
    const slot = this.peers.get(peerKey);
    if (!slot?.socket) return;
    const sock = slot.socket;
    slot.socket = null;
    slot.toOpen = null;
    slot.joined = false;
    slot.inbox = [];
    slot.outbox = [];
    sock.onclose?.();
  }

  private writeOp(op: SheetOp): boolean {
    const { id } = entityKey(op);
    const cur = this.state.get(id);
    if (cur && !beats({ ts: op.ts, author: op.author }, { ts: cur.ts, author: cur.author })) return false;
    this.state.set(id, op);
    this.clock += 1;
    this.log.push({ clock: this.clock, op });
    return true;
  }

  private broadcast(senderKey: string, msg: Record<string, unknown>): void {
    for (const [key, peer] of this.peers) {
      if (key !== senderKey && peer.joined && peer.socket) peer.outbox.push(msg);
    }
  }

  private handle(peerKey: string, slot: PeerSlot, frame: Record<string, unknown>): void {
    switch (frame.t) {
      case "hello": {
        slot.joined = true;
        const since = frame.since as number | undefined;
        if (since !== undefined) {
          slot.outbox.push({ t: "op", ops: [], from: "server", clock: this.clock });
          const missed = this.log.filter((e) => e.clock > since).map((e) => e.op);
          if (missed.length) slot.outbox.push({ t: "sheetOp", ops: missed, from: "server", clock: this.clock });
        } else {
          const all = [...this.state.values()];
          const liveRows = new Set(all.filter((o) => o.kind === "row").map((o) => o.rowId));
          slot.outbox.push({
            t: "welcome",
            clientId: slot.clientId,
            clock: this.clock,
            members: [],
            snapshot: {
              room: ROOM,
              clock: this.clock,
              sheet: {
                [SHEET]: {
                  rows: all.filter((o) => o.kind === "row"),
                  cells: all.filter((o) => o.kind === "cell" && liveRows.has(o.rowId)),
                  derivedColumnIds: [],
                  columns: all.filter((o) => o.kind === "column"),
                  resourceCalendars: all.filter((o) => o.kind === "resourceCalendar"),
                  recurrences: all.filter((o) => o.kind === "recurrence"),
                  scenarios: all.filter((o) => o.kind === "scenario"),
                },
              },
            },
          });
        }
        return;
      }
      case "sheetOp": {
        const ops = frame.ops as SheetOp[];
        const accepted: SheetOp[] = [];
        for (const op of ops) {
          if (this.writeOp(op)) accepted.push(op);
        }
        if (accepted.length) {
          slot.outbox.push({ t: "op", ops: [], from: slot.clientId, clock: this.clock });
          this.broadcast(peerKey, { t: "sheetOp", ops: accepted, from: slot.clientId, clock: this.clock });
        }
        return;
      }
      case "commentOp": {
        const ops = frame.ops as CommentOp[];
        this.commentLog.push(...ops);
        this.broadcast(peerKey, { t: "commentOp", ops, from: slot.clientId, clock: this.clock });
        return;
      }
      case "ping":
        slot.outbox.push({ t: "pong" });
        return;
      default:
        return;
    }
  }

  async pump(timer: FakeTimer): Promise<void> {
    for (let quiet = 0, i = 0; quiet < 4 && i < 200; i++) {
      await new Promise((r) => setTimeout(r, 0));
      let moved = false;
      for (const [peerKey, slot] of this.peers) {
        if (slot.toOpen) {
          const s = slot.toOpen;
          slot.toOpen = null;
          s.onopen?.();
          moved = true;
        }
        while (slot.inbox.length) {
          this.handle(peerKey, slot, slot.inbox.shift()!);
          moved = true;
        }
        while (slot.outbox.length && slot.socket) {
          slot.socket.onmessage?.({ data: JSON.stringify(slot.outbox.shift()) });
          moved = true;
        }
      }
      if (timer.fire(600) > 0) moved = true;
      quiet = moved ? 0 : quiet + 1;
    }
  }
}

interface RemotePeerState extends SyncedState {
  sharedScenarios: (SharedScenario & { mine: boolean })[];
  roomComments: Comment[];
  emitComment: ((op: CommentOp) => void) | null;
  mutate: (fn: (s: Sheet) => Sheet) => void;
  postComment: (c: Comment) => void;
  applyRemoteCells: (writes: { rowId: RowId; columnId: ColumnId; value: CellValue }[]) => void;
  applyRemoteRow: (row: { rowId: RowId; parentId: RowId | null; order: string }) => void;
  applyRemoteRows: (rows: { rowId: RowId; parentId: RowId | null; order: string }[]) => void;
  applyRemoteRowDelete: (rowId: RowId) => void;
  applyRemoteResourceCalendar: (resourceId: string, value: unknown) => boolean;
  applyRemoteRecurrence: (summaryId: string, value: unknown) => boolean;
  applyRemoteColumn: (columnId: string, value: unknown, after?: string | null) => "unreadable" | "system-column" | null;
  applyRemoteScenario: (scenarioId: string, shared: SharedScenario | null, mine: boolean) => void;
}

/** Build a lightweight independent peer store supporting bridge + commentBridge without sharing Bob's singletons. */
function makeRemotePeer(initial: Sheet, identity: string, clientId: string, hub: RelayHub, timer: FakeTimer) {
  const peerStore = create<RemotePeerState>((set, get) => ({
    sheet: initial,
    scenarioShares: {},
    sharedScenarios: [],
    scenarioEdit: null,
    roomComments: [],
    emitComment: null,
    mutate: (fn) => set((st) => ({ sheet: fn(st.sheet) })),
    postComment: (c) => {
      set((st) => ({ roomComments: [...st.roomComments, c] }));
      get().emitComment?.({
        kind: "post",
        commentId: c.id,
        rowId: c.rowId,
        parentId: c.parentId,
        author: c.author,
        at: c.at,
        body: c.body,
      } as unknown as CommentOp);
    },
    applyRemoteCells: (writes) =>
      set((st) => {
        const rows = st.sheet.rows.map((r) => {
          const hit = writes.filter((w) => w.rowId === r.id);
          if (!hit.length) return r;
          const cells = { ...r.cells };
          for (const w of hit) cells[w.columnId] = w.value;
          return { ...r, cells };
        });
        return { sheet: { ...st.sheet, rows } };
      }),
    applyRemoteRow: (row) => get().applyRemoteRows([row]),
    applyRemoteRows: (rows) =>
      set((st) => {
        const map = new Map(st.sheet.rows.map((r) => [r.id, r]));
        for (const r of rows) {
          const cur = map.get(r.rowId);
          map.set(r.rowId, cur ? { ...cur, parentId: r.parentId, order: r.order } : { id: r.rowId, parentId: r.parentId, order: r.order, cells: {} });
        }
        return { sheet: { ...st.sheet, rows: [...map.values()] } };
      }),
    applyRemoteRowDelete: (rowId) =>
      set((st) => ({ sheet: { ...st.sheet, rows: st.sheet.rows.filter((r) => r.id !== rowId) } })),
    applyRemoteResourceCalendar: (resourceId, value) => {
      if (value === null) {
        set((st) => {
          const next = { ...st.sheet.resourceCalendars };
          delete next[resourceId];
          return { sheet: { ...st.sheet, resourceCalendars: next } };
        });
        return true;
      }
      const parsed = ResourceCalendarSchema.safeParse(value);
      if (!parsed.success) return false;
      set((st) => ({
        sheet: { ...st.sheet, resourceCalendars: { ...st.sheet.resourceCalendars, [resourceId]: parsed.data } },
      }));
      return true;
    },
    applyRemoteRecurrence: (summaryId, value) => {
      if (value === null) {
        set((st) => {
          const next = { ...st.sheet.recurrences };
          delete next[summaryId];
          return { sheet: { ...st.sheet, recurrences: next } };
        });
        return true;
      }
      const parsed = RecurrenceSchema.safeParse(value);
      if (!parsed.success) return false;
      set((st) => ({ sheet: { ...st.sheet, recurrences: { ...st.sheet.recurrences, [summaryId]: parsed.data } } }));
      return true;
    },
    applyRemoteColumn: (columnId, value, after) => {
      if (value === null) {
        set((st) => ({ sheet: { ...st.sheet, columns: st.sheet.columns.filter((c) => c.id !== columnId) } }));
        return null;
      }
      const parsed = ColumnSchema.safeParse(value);
      if (!parsed.success) return "unreadable";
      set((st) => {
        const exists = st.sheet.columns.some((c) => c.id === columnId);
        if (exists) {
          return { sheet: { ...st.sheet, columns: st.sheet.columns.map((c) => (c.id === columnId ? parsed.data : c)) } };
        }
        const cols = [...st.sheet.columns];
        const idx = after ? cols.findIndex((c) => c.id === after) : -1;
        cols.splice(idx >= 0 ? idx + 1 : cols.length, 0, parsed.data);
        return { sheet: { ...st.sheet, columns: cols } };
      });
      return null;
    },
    applyRemoteScenario: (scenarioId, shared, mine) =>
      set((st) => {
        const rest = st.sharedScenarios.filter((x) => x.scenario.id !== scenarioId);
        return { sharedScenarios: shared ? [...rest, { ...shared, mine }] : rest };
      }),
  }));

  const bridge = createSheetBridge(peerStore, SHEET, {
    identity,
    name: "Alice",
    defer: (fn) => fn(),
  });
  const commentsBridge = createCommentBridge(
    {
      getState: () => ({
        setEmitter: (emit) => peerStore.setState({ emitComment: emit as ((op: CommentOp) => void) | null }),
        applyRemote: (op) => {
          if (op.kind === "post") {
            peerStore.setState((st) => ({
              roomComments: [
                ...st.roomComments,
                {
                  id: op.commentId,
                  rowId: op.rowId,
                  parentId: op.parentId,
                  author: op.author,
                  at: op.at,
                  body: op.body,
                  editedAt: null,
                  resolvedAt: null,
                  resolvedBy: null,
                  deletedAt: null,
                  reactions: {},
                } as unknown as Comment,
              ],
            }));
          }
        },
      }),
    },
    bridge.holdsOurSheet,
  );
  const transport = new SheetTransport({
    url: "ws://x",
    room: ROOM,
    clientId,
    token: "",
    author: `${identity}#a1`,
    name: "Alice",
    color: "#0af",
    apply: bridge.apply,
    applyComment: commentsBridge.apply,
    onHydrate: (id, s) => {
      if (id === SHEET) bridge.hydrate(s);
    },
    connect: hub.connectFor("alice", clientId),
    schedule: () => {},
    timer,
  });
  const detachSheet = bridge.attach(transport);
  const detachComments = commentsBridge.attach(transport);
  transport.open();
  return {
    store: peerStore,
    transport,
    done: () => {
      detachSheet();
      detachComments();
      transport.close();
    },
  };
}

function memoryDisk(): OutboxPersistence & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return { files, load: (name) => files.get(name) ?? null, save: (name, json) => void files.set(name, json) };
}

test("two active peers sync columns, resource calendars, recurring tasks, shared scenarios, comments, and offline conflict resolution", async () => {
  useSheetStore.getState().stopEditingScenario();
  useSheetStore.getState().clearRoomScenarios();
  useCommentsStore.getState().load([]);

  const base = createScheduleSheet();
  const nameCol = base.columns[0]!.id;
  const durCol = base.columns.find((c) => c.system === "duration")!.id;
  const notesCol = createColumn("Notes", "text");
  const rows: Row[] = [];
  const dig = appendRow(rows, { [nameCol]: "Dig", [durCol]: "5d", [notesCol.id]: "initial" });
  rows.push(dig);
  const pour = appendRow(rows, { [nameCol]: "Pour", [durCol]: "3d", [notesCol.id]: "pour initial" });
  rows.push(pour);

  const columns = [...base.columns, notesCol];
  const schedule = { ...base.schedule, projectStart: "2026-11-02" };
  const initial: Sheet = {
    ...base,
    id: SHEET as unknown as Sheet["id"],
    columns,
    rows,
    schedule,
    scenarios: [
      forkScenario(
        { columns, rows, schedule },
        { id: SCN, name: "Recovery", createdAt: "2026-10-21T00:00:00Z" },
      ),
    ],
  };

  useSheetStore.getState().setSheet(structuredClone(initial));
  const hub = new RelayHub();
  const timer = new FakeTimer();
  const disk = memoryDisk();

  for (const col of initial.columns) {
    hub.state.set(`column:${col.id}`, {
      kind: "column",
      sheetId: SHEET,
      columnId: col.id,
      value: col as unknown as Record<string, unknown>,
      after: null,
      ts: 1,
      author: "seed#0",
    });
  }
  for (const r of initial.rows) {
    hub.state.set(`row:${r.id}`, { kind: "row", sheetId: SHEET, rowId: r.id, parentId: r.parentId, order: r.order, ts: 1, author: "seed#0" });
    for (const [cid, val] of Object.entries(r.cells)) {
      hub.state.set(`${r.id}:${cid}`, { kind: "cell", sheetId: SHEET, rowId: r.id, columnId: cid, value: val as WireValue, ts: 1, author: "seed#0" });
    }
  }
  hub.clock = 10;

  useCollabStore.getState().connect({
    store: useSheetStore,
    url: "ws://x",
    room: ROOM,
    sheetId: SHEET,
    token: "",
    author: `${BOB}#b1`,
    clientId: "BOB",
    identity: BOB,
    name: "Bob",
    color: "#22c55e",
    connect: hub.connectFor("bob", "BOB"),
    persistence: disk,
    timer,
  });

  const alice = makeRemotePeer(structuredClone(initial), ALICE, "ALICE", hub, timer);

  try {
    await hub.pump(timer);
    assert.equal(useCollabStore.getState().status, "live", "Bob should connect live");

    // 1. Live column + cell sync: Alice adds Crew column & cell -> Bob receives it
    const crewCol = createColumn("Crew", "text");
    alice.store.getState().mutate((s) => ({
      ...s,
      columns: [...s.columns, crewCol],
      rows: s.rows.map((r) => (r.id === dig.id ? { ...r, cells: { ...r.cells, [crewCol.id]: "Alpha" } } : r)),
    }));
    await hub.pump(timer);
    assert.ok(useSheetStore.getState().sheet.columns.some((c) => c.name === "Crew"), "Bob received Alice's new column");
    assert.equal(
      useSheetStore.getState().sheet.rows.find((r) => r.id === dig.id)?.cells[crewCol.id],
      "Alpha",
      "Bob received cell inside Alice's new column",
    );

    // 2. Resource calendar + recurring task sync: Bob sets a 4-day resource calendar & recurring task -> Alice receives both and schedules identically
    const fourDay: ResourceCalendar = {
      baseCalendarId: null,
      workdays: ["monday", "tuesday", "wednesday", "thursday"],
      exceptions: [],
    };
    useSheetStore.getState().setResourceCalendar("res_bob", fourDay);
    const pattern: RecurrencePattern = RecurrencePatternSchema.parse({
      every: "week",
      interval: 1,
      weekdays: [1],
      start: "2026-11-02",
      duration: "1d",
      count: 2,
    });
    const created = useSheetStore.getState().createRecurring({ name: "Site walk", pattern });
    assert.ok("summaryId" in created, "expected recurring task creation to succeed");
    await hub.pump(timer);
    assert.deepEqual(
      alice.store.getState().sheet.resourceCalendars.res_bob?.workdays,
      fourDay.workdays,
      "Alice received Bob's resource calendar",
    );
    assert.equal(
      alice.store.getState().sheet.recurrences[created.summaryId]?.every,
      "week",
      "Alice received Bob's recurring task pattern",
    );
    const bobSched = scheduleSheet(useSheetStore.getState().sheet);
    const aliceSched = scheduleSheet(alice.store.getState().sheet);
    assert.equal(aliceSched?.projectFinish, bobSched?.projectFinish, "Alice and Bob schedule identical finish dates");

    // 3. Shared scenario + isolated comment thread: Bob shares Recovery -> Alice views it & comments on scenario thread
    const err = useSheetStore.getState().shareScenario(SCN, 2);
    assert.equal(err, null);
    // `useCollabStore` uses `createSheetBridge`'s default 250ms debounce for shared scenarios.
    await new Promise((r) => setTimeout(r, 320));
    await hub.pump(timer);
    assert.ok(
      alice.store.getState().sharedScenarios.some((x) => x.scenario.id === SCN),
      "Alice received Bob's shared scenario",
    );
    alice.store.getState().postComment({
      id: "cmt_scn_01" as Comment["id"],
      rowId: scenarioThreadId(SCN, dig.id),
      parentId: null,
      author: ALICE,
      at: 200,
      body: "What if we split Dig here?",
      editedAt: null,
      resolvedAt: null,
      resolvedBy: null,
      deletedAt: null,
      reactions: {},
    });
    await hub.pump(timer);
    const bobScenarioComment = useCommentsStore
      .getState()
      .comments.find((c) => c.rowId === scenarioThreadId(SCN, dig.id));
    assert.equal(bobScenarioComment?.body, "What if we split Dig here?");
    assert.equal(
      useCommentsStore.getState().comments.filter((c) => c.rowId === dig.id).length,
      0,
      "live task comment thread stays isolated from shared scenario discussion",
    );

    assert.ok(SCN in useSheetStore.getState().scenarioShares, "Bob's own share state tracks Recovery as shared");
    assert.ok(scenariosSheet(useSheetStore.getState()).scenarios.some((x) => x.id === SCN));

    // 4. Offline outbox & conflict resolution: Bob goes offline, edits Pour Notes; Alice writes an earlier-ts edit; Bob reconnects & keeps theirs
    hub.cut("bob");
    assert.equal(useCollabStore.getState().status, "offline");
    useSheetStore.getState().setCell(pour.id, notesCol.id as ColumnId, "bob offline note");
    const waiting = useCollabStore.getState().pendingCount;
    assert.ok(waiting >= 1, "Bob's offline edit is queued in outbox");

    const bobQueuedOp = useCollabStore
      .getState()
      .outbox.map((e) => e.op as SheetOp)
      .find((op) => op.kind === "cell" && op.rowId === pour.id && op.columnId === notesCol.id)!;
    assert.ok(bobQueuedOp, "expected queued cell op in Bob's outbox");

    hub.state.set(`${pour.id}:${notesCol.id}`, {
      kind: "cell",
      sheetId: SHEET,
      rowId: pour.id,
      columnId: notesCol.id,
      value: "alice room note",
      ts: bobQueuedOp.ts - 1,
      author: `${ALICE}#a1`,
    });
    hub.clock += 1;
    hub.log.push({
      clock: hub.clock,
      op: hub.state.get(`${pour.id}:${notesCol.id}`)!,
    });

    assert.equal(useCollabStore.getState().retrySend(), true);
    await hub.pump(timer);
    assert.equal(useCollabStore.getState().status, "live", "Bob reconnected cleanly");
    assert.equal(useCollabStore.getState().overwrites.length, 1, "Bob's overwrite against Alice's offline edit is surfaced");
    assert.equal(useCollabStore.getState().overwrites[0]!.theirs, "alice room note");

    useCollabStore.getState().keepTheirs(useCollabStore.getState().overwrites[0]!);
    await hub.pump(timer);
    assert.equal(useCollabStore.getState().overwrites.length, 0);
    assert.equal(
      useSheetStore.getState().sheet.rows.find((r) => r.id === pour.id)?.cells[notesCol.id],
      "alice room note",
    );
    assert.equal(
      alice.store.getState().sheet.rows.find((r) => r.id === pour.id)?.cells[notesCol.id],
      "alice room note",
    );
  } finally {
    alice.done();
    useCollabStore.getState().disconnect();
  }
});
