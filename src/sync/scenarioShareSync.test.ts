/**
 * Shared scenarios in a room — the `scenario` op (wire 1.4.0, 0.6.6's "Share and discuss scenarios").
 *
 * The claims. SHARING sends the scenario's row parts and then its header, each in a frame of its own
 * and after the batch's rows and cells; an edit to it re-sends only the part it changed; unsharing
 * sends the header's null first and then clears the rows; a live edit sends no scenario op. A
 * colleague's scenario is shown only when whole, keeps the last whole version while an edit is on its
 * way, is never put in the file, follows last-writer-wins per part, and an unshare is not undone by an
 * older share. A joiner gets the room's scenarios; a reader the room sends none to (a narrowed one)
 * has none. The room's copy of one's own scenario marks it shared and only the difference is sent.
 * OFFLINE: shared and edited while away it waits — one write per part, on disk — and goes after the
 * room's catch-up; a restart brings it back. Its conversation is ordinary comments on its thread key,
 * granting nobody anything. Adopting one is an ordinary live edit, recorded in its thread. A
 * colleague's opens to look at and refuses every edit. While a shared scenario is on screen the grid
 * counts its tasks' threads, as the Detail panel shows them; a colleague's unshare is said, naming
 * them, and focus it took is rescued; the same id shared first by a colleague is said at Share and
 * in the refusal, and shared as a copy under a new id.
 */

import { test } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { liveSheet, roomScenarioOf, sameIdSharedByColleague, scenariosSheet, sharedScenarioOnScreen, useSheetStore } from "../store/sheetStore";
import { useCollabStore } from "../state/collabStore";
import { conductor } from "../conductor/actions";
import { commentCount } from "../model/comment";
import { refusalWords, sameIdShareRefusals } from "../state/offlineChanges";
import { unsharedSentence, watchScenarioUnshared } from "../ui/scenarioUnshared";
import { useCommentsStore } from "../state/commentsStore";
import { usePermissionsStore } from "../state/permissionsStore";
import { useNoticeStore } from "../state/noticeStore";
import { appendRow, createColumn, createScheduleSheet } from "../model/factory";
import { forkScenario, type Scenario } from "../model/scenario";
import { encodeSharedScenario, scenarioThreadId, type ShareMeta } from "../model/scenarioShare";
import { createSheetBridge } from "./bridge";
import { createCommentBridge } from "./commentBridge";
import { SheetTransport, wireOrder, type SocketLike, type TimerLike } from "./transport";
import { entityKey, ScenarioOpSchema, SheetOpSchema, WIRE_SCHEMA_VERSION, type ScenarioOp, type SheetOp } from "../model/wire";
import { WireSheetStateSchema } from "./protocol";
import type { QueuedChange } from "./outbox";
import type { CommentOp } from "../model/commentWire";
import type { ColumnId, Row, RowId, Sheet } from "../model";

const SHEET = "sht_scenarioshare";
const SCN = "scn_recovery000000000000001";
const THEIRS = "scn_kimsplan00000000000000001";
const ME = "me@example.com";
const KIM = "kim@example.com";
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
  frames(): SheetOp[][] {
    return this.sent.filter((m) => m.t === "sheetOp").map((m) => m.ops as SheetOp[]);
  }
  comments(): CommentOp[] {
    return this.sent.filter((m) => m.t === "commentOp").flatMap((m) => m.ops as CommentOp[]);
  }
}

class FakeTimer implements TimerLike {
  private next = 1;
  pending = new Map<number, { fn: () => void; ms: number }>();
  set = (fn: () => void, ms: number) => {
    const id = this.next++;
    this.pending.set(id, { fn, ms });
    return id;
  };
  clear = (h: unknown) => void this.pending.delete(h as number);
  fire(): void {
    for (const [id, t] of [...this.pending]) {
      this.pending.delete(id);
      t.fn();
    }
  }
}

/** Dig 5d → Pour 3d, a Notes column, and one scenario of this schedule's, forked from it. `extra` more tasks. */
interface Ids {
  name: string;
  dur: string;
  notes: string;
  dig: RowId;
  pour: RowId;
}

function wired(o: { open?: boolean; extra?: number; noteBytes?: number; restore?: QueuedChange[]; keep?: Ids } = {}): ReturnType<typeof session> {
  store().stopEditingScenario();
  store().clearRoomScenarios();
  useCommentsStore.getState().load([]);
  if (o.keep) return session(o, o.keep);
  const base = createScheduleSheet();
  const name = base.columns[0]!.id as string;
  const dur = base.columns.find((c) => c.system === "duration")!.id as string;
  const notes = createColumn("Notes", "text");
  const built: Row[] = [];
  built.push(appendRow(built, { [name]: "Dig", [dur]: "5d" }));
  built.push(appendRow(built, { [name]: "Pour", [dur]: "3d" }));
  for (let i = 0; i < (o.extra ?? 0); i++) built.push(appendRow(built, { [name]: `Task ${i}`, [dur]: "1d", [notes.id]: "n".repeat(o.noteBytes ?? 20) }));
  // ⚠⚠ FIXED row ids, not `newId`'s random ones. A shared scenario is cut where its row ids' hashes
  // fall (`partStride`), so random ids make the NUMBER of parts random: this 902-task schedule is cut
  // into anything from 2 to 20+ row parts, and about one run in five hundred it came to two — failing
  // "re-sends ONE part"'s more-than-three-ops control, and "header before its parts" (whose first
  // delivery would then be the whole scenario). Seen 2 times in 600 runs; 405 in 200,000 simulated
  // cuttings. Fixed ids cut the same programme the same way every run; the claim that ANY ids cut so
  // an edit re-sends one part is `model/scenarioShare.test.ts`'s, over many random sets.
  const rows = built.map((r, i) => ({ ...r, id: `row_scnshare${String(i).padStart(14, "0")}` as RowId }));
  const dig = rows[0]!;
  const pour = rows[1]!;
  const sheet: Sheet = { ...base, id: SHEET as unknown as Sheet["id"], columns: [...base.columns, notes], rows, schedule: { ...base.schedule, projectStart: "2026-11-02" } };
  store().setSheet({ ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-21T00:00:00Z" })] });
  store().clearRoomScenarios();
  return session(o, { name, dur, notes: notes.id as string, dig: dig.id as RowId, pour: pour.id as RowId });
}

/** A session on the schedule in the store — a fresh bridge and transport, as a restart makes. */
function session(o: { open?: boolean; restore?: QueuedChange[] }, ids: Ids) {
  const socket = new FakeSocket();
  const timer = new FakeTimer();
  const refused: { op: SheetOp; reason: string }[] = [];
  const problems: Record<string, string | null> = {};
  const bridge = createSheetBridge(useSheetStore, SHEET, {
    identity: ME,
    name: "Me",
    // ⚠ At once, so a test reads the frames the edit produced without waiting a quarter-second.
    defer: (fn) => fn(),
    onShareProblem: (id, reason) => void (problems[id] = reason),
  });
  const comments = createCommentBridge(useCommentsStore, bridge.holdsOurSheet);
  const transport = new SheetTransport({
    url: "ws://x",
    room: "project:p1",
    clientId: "ME",
    token: "",
    author: `${ME}#s1`,
    name: "Me",
    color: "#f00",
    apply: bridge.apply,
    applyComment: comments.apply,
    onHydrate: (id, state) => {
      if (id === SHEET) bridge.hydrate(state);
    },
    // As `collabStore` wires it: listed, and a refused share no longer claimed.
    onRefused: (r) => {
      refused.push(...r);
      bridge.shareRefused(r);
    },
    connect: () => socket,
    schedule: () => {},
    timer,
  });
  if (o.restore) transport.restore(o.restore);
  const detach = bridge.attach(transport);
  const detachComments = comments.attach(transport);
  if (o.open ?? true) {
    transport.open();
    socket.onopen?.();
  }
  return {
    socket,
    timer,
    transport,
    refused,
    problems,
    ...ids,
    done: () => {
      detach();
      detachComments();
      transport.close();
    },
  };
}

/** Every scenario op on the wire, in order, and the frames that held them. */
const scenarioFrames = (socket: FakeSocket, from = 0) => socket.frames().slice(from).filter((f) => f.some((op) => op.kind === "scenario"));
const partsOf = (frames: SheetOp[][]) => frames.flat().filter((op): op is ScenarioOp => op.kind === "scenario");

/** A colleague's scenario as the ops it travels as, stamped from `ts`. */
function kimsOps(scenario: Scenario, ts: number, meta: Partial<ShareMeta> = {}): ScenarioOp[] {
  const enc = encodeSharedScenario(scenario, { sharedBy: KIM, sharedByName: "Kim", sharedAt: 1_760_000_000_000, ...meta });
  assert.ok(enc.ok);
  const ops: ScenarioOp[] = enc.parts.map((p, i) => ({ kind: "scenario", sheetId: SHEET, scenarioId: scenario.id, part: i + 1, value: { ...p }, ts: ts + i, author: `${KIM}#k1` }));
  ops.push({ kind: "scenario", sheetId: SHEET, scenarioId: scenario.id, part: 0, value: { ...enc.header }, ts: ts + enc.parts.length, author: `${KIM}#k1` });
  return JSON.parse(JSON.stringify(ops));
}

/** Kim's own fork of the live schedule, with Dig at `digDays`. */
function kimsScenario(w: ReturnType<typeof wired>, digDays = "9d", id = THEIRS): Scenario {
  const live = liveSheet(store());
  const rows = live.rows.map((r) => (r.id === w.dig ? { ...r, cells: { ...r.cells, [w.dur]: digDays } } : r));
  return forkScenario({ ...live, rows }, { id, name: "Kim's resequence", createdAt: "2026-10-20T00:00:00Z" });
}

const remote = (socket: FakeSocket, ops: SheetOp[]) =>
  socket.onmessage?.({ data: JSON.stringify({ t: "sheetOp", ops, from: "KIM", clock: Math.max(...ops.map((o) => o.ts)) }) });

const roomScenario = (id = THEIRS) => store().sharedScenarios.find((r) => r.scenario.id === id);

// ── The op ──────────────────────────────────────────────────────────────────────────────────────

test("the wire: 1.4.0, a `scenario` op names a sheet, a scenario and a part, and its LWW entity is per PART", () => {
  assert.equal(WIRE_SCHEMA_VERSION, "1.4.0");
  const op = { kind: "scenario", sheetId: SHEET, scenarioId: SCN, part: 2, value: { rev: "x", rows: [] }, ts: 4, author: "a" };
  assert.ok(SheetOpSchema.safeParse(op).success);
  assert.deepEqual(entityKey(ScenarioOpSchema.parse(op)), { scope: SHEET, id: `scenario:${SCN}:2` });
  assert.ok(SheetOpSchema.safeParse({ ...op, value: null }).success, "null — unshared, or a cleared part");
  for (const bad of [{ ...op, part: -1 }, { ...op, part: 1.5 }, { ...op, scenarioId: "" }, { ...op, value: "rows" }, { ...op, extra: 1 }]) {
    assert.equal(SheetOpSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
  assert.ok(WireSheetStateSchema.safeParse({ rows: [], cells: [], scenarios: [op, { junk: true }] }).success, "entries are unknown until applied");
});

// ── Sharing ─────────────────────────────────────────────────────────────────────────────────────

test("⛔ Share sends the scenario's row parts and THEN its header — each op in a frame of its own", () => {
  const w = wired({ extra: 900, noteBytes: 300 });
  try {
    const mark = w.socket.frames().length;
    assert.equal(store().shareScenario(SCN, 1_760_000_000_000), null);
    const frames = scenarioFrames(w.socket, mark);
    assert.ok(frames.length >= 3, `${frames.length} frames — a header and at least two row parts`);
    for (const f of frames) assert.equal(f.length, 1, "a part travels alone");
    const ops = partsOf(frames);
    assert.equal(ops.at(-1)!.part, 0, "the header goes LAST");
    assert.deepEqual(ops.slice(0, -1).map((o) => o.part), ops.slice(0, -1).map((_, i) => i + 1));
    const header = ops.at(-1)!.value!;
    assert.equal(header.sharedBy, ME);
    assert.equal(header.sharedByName, "Me");
    assert.equal(header.name, "Recovery");
    assert.deepEqual(header.parts, ops.slice(0, -1).map((o) => o.value!.rev));
    assert.ok(SCN in store().scenarioShares);
  } finally {
    w.done();
  }
});

test("⛔⛔ an edit inside a shared scenario re-sends ONE row part and the header — not the whole scenario", () => {
  const w = wired({ extra: 900, noteBytes: 300 });
  try {
    store().shareScenario(SCN, 1);
    const total = partsOf(scenarioFrames(w.socket)).length;
    assert.ok(total > 3, `the control: ${total} ops — the header and more than two row parts, so ONE is not all of them`);
    assert.equal(store().editScenario(SCN), null);
    const mark = w.socket.frames().length;
    store().setCell(w.pour, w.dur as ColumnId, "8d");
    const ops = partsOf(scenarioFrames(w.socket, mark));
    assert.equal(ops.length, 2, `sent ${ops.map((o) => o.part).join(",")}`);
    assert.notEqual(ops[0]!.part, 0, "the row part first");
    assert.equal(ops[1]!.part, 0, "then the header naming its new rev");
    assert.equal(w.socket.frames().slice(mark).flat().filter((o) => o.kind === "cell").length, 0, "and NOTHING to the live schedule");
    store().stopEditingScenario();
  } finally {
    w.done();
  }
});

test("⛔ a live edit sends no scenario op — only a change to a SHARED scenario does", () => {
  const w = wired();
  try {
    store().shareScenario(SCN, 1);
    const mark = w.socket.frames().length;
    store().setCell(w.dig, w.dur as ColumnId, "6d");
    const after = w.socket.frames().slice(mark).flat();
    assert.ok(after.some((o) => o.kind === "cell"), "the control: the edit went");
    assert.equal(after.filter((o) => o.kind === "scenario").length, 0);
  } finally {
    w.done();
  }
});

test("⛔ Unshare sends the header's null FIRST, then clears every row part", () => {
  const w = wired({ extra: 900, noteBytes: 300 });
  try {
    store().shareScenario(SCN, 1);
    const sentParts = partsOf(scenarioFrames(w.socket)).filter((o) => o.part > 0).length;
    const mark = w.socket.frames().length;
    assert.equal(store().unshareScenario(SCN), null);
    const ops = partsOf(scenarioFrames(w.socket, mark));
    assert.equal(ops[0]!.part, 0);
    assert.equal(ops[0]!.value, null);
    assert.deepEqual(ops.slice(1).map((o) => [o.part, o.value]), Array.from({ length: sentParts }, (_, i) => [i + 1, null]));
    assert.equal(SCN in store().scenarioShares, false);
    assert.ok(liveSheet(store()).scenarios.some((s) => s.id === SCN), "this person's copy stays");
    assert.match(store().unshareScenario(SCN) ?? "", /not shared/);
  } finally {
    w.done();
  }
});

test("⛔ my share's stamp stands: an OLDER unshare of the same scenario arriving late does not unshare it", () => {
  const w = wired();
  try {
    // The room has moved on (a colleague's edit at 100), so this share is stamped above 100. An earlier
    // session of mine unshared it at 50; a slow relay delivers that now.
    remote(w.socket, [{ kind: "cell", sheetId: SHEET, rowId: w.pour, columnId: w.name, value: "Pour", ts: 100, author: `${KIM}#k1` }]);
    store().shareScenario(SCN, 1);
    const header = partsOf(scenarioFrames(w.socket)).at(-1)!;
    assert.ok(header.ts > 50, "the control: the share is stamped above the late op");
    remote(w.socket, [{ kind: "scenario", sheetId: SHEET, scenarioId: SCN, part: 0, value: null, ts: 50, author: `${ME}#old` }]);
    assert.ok(SCN in store().scenarioShares, "still shared — the late unshare is older");
  } finally {
    w.done();
  }
});

test("⛔ unshared from my OTHER device: it is no longer marked shared here, and a later edit sends nothing", () => {
  const w = wired();
  try {
    store().shareScenario(SCN, 1);
    const stamp = Math.max(...partsOf(scenarioFrames(w.socket)).map((o) => o.ts));
    remote(w.socket, [{ kind: "scenario", sheetId: SHEET, scenarioId: SCN, part: 0, value: null, ts: stamp + 10, author: `${ME}#laptop` }]);
    assert.equal(SCN in store().scenarioShares, false, "the room says it is not shared");
    const mark = w.socket.frames().length;
    store().editScenario(SCN);
    store().setCell(w.dig, w.dur as ColumnId, "2d");
    store().stopEditingScenario();
    assert.equal(partsOf(scenarioFrames(w.socket, mark)).length, 0, "a private scenario again: its edits stay here");
  } finally {
    w.done();
  }
});

test("⛔⛔ the room REFUSES the share (a viewer, a narrowed reader): it is listed, no longer marked shared, and nothing more is sent for it", () => {
  const w = wired();
  try {
    store().shareScenario(SCN, 1);
    const header = partsOf(scenarioFrames(w.socket)).at(-1)!;
    assert.equal(header.part, 0);
    const mark = w.socket.frames().length;
    w.socket.onmessage?.({ data: JSON.stringify({ t: "sheetRefused", refused: [{ op: header, reason: "role" }] }) });
    assert.ok(w.refused.some((r) => r.reason === "role" && r.op.kind === "scenario"), "the refusal is listed");
    assert.equal(SCN in store().scenarioShares, false, "the panel no longer says shared");
    assert.equal(partsOf(scenarioFrames(w.socket, mark)).length, 0, "no unshare sent for a share the room never took");
    store().editScenario(SCN);
    store().setCell(w.dig, w.dur as ColumnId, "2d");
    store().stopEditingScenario();
    assert.equal(partsOf(scenarioFrames(w.socket, mark)).length, 0, "and its edits stay here");
  } finally {
    w.done();
  }
});

test("⛔ shared again after a refusal, it is sent WHOLE — the room never took the first one", () => {
  const w = wired();
  try {
    store().shareScenario(SCN, 1);
    const header = partsOf(scenarioFrames(w.socket)).at(-1)!;
    w.socket.onmessage?.({ data: JSON.stringify({ t: "sheetRefused", refused: [{ op: header, reason: "role" }] }) });
    // Nothing about the scenario changed: an "only what changed" send would be the header alone.
    const again = w.socket.frames().length;
    assert.equal(store().shareScenario(SCN, 1), null);
    assert.deepEqual(partsOf(scenarioFrames(w.socket, again)).map((o) => o.part).sort(), [0, 1], "every part and the header");
  } finally {
    w.done();
  }
});

test("⛔ Discarding a shared scenario unshares it", () => {
  const w = wired();
  try {
    store().shareScenario(SCN, 1);
    const mark = w.socket.frames().length;
    store().removeScenario(SCN);
    const ops = partsOf(scenarioFrames(w.socket, mark));
    assert.equal(ops[0]?.part, 0);
    assert.equal(ops[0]?.value, null);
  } finally {
    w.done();
  }
});

test("⛔ a task too large to carry is refused at Share, in words — never shown as shared and never sent", () => {
  const w = wired();
  try {
    const sc = liveSheet(store()).scenarios[0]!;
    const big = { ...sc, rows: sc.rows.map((r, i) => (i === 0 ? { ...r, cells: { ...r.cells, [w.notes]: "x".repeat(300 * 1024) } } : r)) };
    store().setSheet({ ...liveSheet(store()), scenarios: [big] });
    const mark = w.socket.frames().length;
    assert.match(store().shareScenario(SCN, 1) ?? "", /Task 1 of “Recovery”.*256 KB/);
    assert.equal(SCN in store().scenarioShares, false);
    assert.equal(partsOf(scenarioFrames(w.socket, mark)).length, 0);
  } finally {
    w.done();
  }
});

test("⛔ a shared scenario that GROWS a task too large is reported beside it, and not sent", () => {
  const w = wired();
  try {
    store().shareScenario(SCN, 1);
    assert.equal(w.problems[SCN], null);
    const mark = w.socket.frames().length;
    store().editScenario(SCN);
    store().setCell(w.dig, w.notes as ColumnId, "x".repeat(300 * 1024));
    store().stopEditingScenario();
    assert.match(w.problems[SCN] ?? "", /Task 1 of “Recovery”/);
    assert.equal(partsOf(scenarioFrames(w.socket, mark)).length, 0);
  } finally {
    w.done();
  }
});

// ── Receiving ───────────────────────────────────────────────────────────────────────────────────

test("⛔⛔ a colleague's shared scenario arrives in the room's list — and NOT in this file", () => {
  const w = wired();
  try {
    const dirty = store().dirty;
    const before = store().sheet;
    remote(w.socket, kimsOps(kimsScenario(w), 50));
    const got = roomScenario();
    assert.ok(got, "it arrived");
    assert.equal(got.scenario.name, "Kim's resequence");
    assert.equal(got.sharedBy, KIM);
    assert.equal(got.sharedByName, "Kim");
    assert.equal(got.mine, false);
    assert.equal(store().sheet, before, "the sheet — what a save writes — is untouched");
    assert.equal(store().dirty, dirty, "nothing to save");
    assert.ok(scenariosSheet(store()).scenarios.some((s) => s.id === THEIRS), "Compare and the ghost bars see it");
    assert.equal(scenariosSheet(store()), scenariosSheet(store()), "the same object while nothing changed");
    assert.equal(w.socket.frames().flat().filter((o) => o.kind === "scenario").length, 0, "and it is not echoed");
  } finally {
    w.done();
  }
});

test("⛔ its header before its parts: nothing is shown until it is whole", () => {
  const w = wired({ extra: 900, noteBytes: 300 });
  try {
    const ops = kimsOps(kimsScenario(w), 50);
    assert.ok(ops.length > 3, `the control: ${ops.length} ops — more parts than the first delivery below holds`);
    remote(w.socket, [ops.at(-1)!, ...ops.slice(0, 2)]);
    assert.equal(roomScenario(), undefined, "the header names parts not here yet");
    remote(w.socket, ops.slice(2, -1));
    assert.ok(roomScenario(), "whole now");
  } finally {
    w.done();
  }
});

test("⛔ a colleague's edit on its way keeps the LAST WHOLE version on screen", () => {
  const w = wired({ extra: 900, noteBytes: 300 });
  try {
    const first = kimsOps(kimsScenario(w, "9d"), 50);
    remote(w.socket, first);
    const dig = () => roomScenario()!.scenario.rows.find((r) => r.id === w.dig)!.cells[w.dur];
    assert.equal(dig(), "9d");
    const second = kimsOps(kimsScenario(w, "12d"), 500);
    const header = second.at(-1)!;
    const changed = second.filter((o, i) => o.part > 0 && o.value!.rev !== first[i]!.value!.rev);
    assert.equal(changed.length, 1, "the control: one part changed");
    remote(w.socket, [header]);
    assert.equal(dig(), "9d", "header first: still the old version, not a mix");
    remote(w.socket, changed);
    assert.equal(dig(), "12d");
  } finally {
    w.done();
  }
});

test("⛔ last writer wins per part: an older version arriving late changes nothing", () => {
  const w = wired();
  try {
    remote(w.socket, kimsOps(kimsScenario(w, "12d"), 500));
    remote(w.socket, kimsOps(kimsScenario(w, "9d"), 50));
    assert.equal(roomScenario()!.scenario.rows.find((r) => r.id === w.dig)!.cells[w.dur], "12d");
  } finally {
    w.done();
  }
});

test("⛔ unshared: it goes — and an older share arriving later does not bring it back", () => {
  const w = wired();
  try {
    remote(w.socket, kimsOps(kimsScenario(w), 50));
    assert.ok(roomScenario());
    remote(w.socket, [{ kind: "scenario", sheetId: SHEET, scenarioId: THEIRS, part: 0, value: null, ts: 900, author: `${KIM}#k1` }]);
    assert.equal(roomScenario(), undefined);
    remote(w.socket, kimsOps(kimsScenario(w), 60));
    assert.equal(roomScenario(), undefined, "stale: the unshare's stamp stands");
    assert.equal(scenariosSheet(store()).scenarios.some((s) => s.id === THEIRS), false);
  } finally {
    w.done();
  }
});

test("⛔ a part for ANOTHER sheet is not this bridge's business", () => {
  const w = wired();
  try {
    remote(w.socket, kimsOps(kimsScenario(w), 50).map((o) => ({ ...o, sheetId: "sht_other" })));
    assert.equal(roomScenario(), undefined);
  } finally {
    w.done();
  }
});

test("⛔ a scenario from a newer build is said and not shown — the rest of the room is unaffected", () => {
  const w = wired();
  try {
    const ops = kimsOps(kimsScenario(w), 50);
    ops.at(-1)!.value!.v = 99;
    const warn = console.warn;
    const said: string[] = [];
    console.warn = (m: string) => void said.push(m);
    try {
      remote(w.socket, ops);
    } finally {
      console.warn = warn;
    }
    assert.equal(roomScenario(), undefined);
    assert.ok(said.some((m) => /newer build/.test(m)), said.join(" | "));
  } finally {
    w.done();
  }
});

// ── Joining ─────────────────────────────────────────────────────────────────────────────────────

const welcome = (socket: FakeSocket, state: Record<string, unknown>) =>
  socket.onmessage?.({
    data: JSON.stringify({ t: "welcome", clientId: "ME", snapshot: { room: "project:p1", clock: 9, sheet: { [SHEET]: { rows: [], cells: [], ...state } } }, members: [], clock: 9 }),
  });

test("⛔ a joiner gets the room's scenarios — parts in any order, a bad entry said, another sheet's dropped", () => {
  const w = wired({ extra: 400, noteBytes: 300 });
  try {
    const ops = kimsOps(kimsScenario(w), 50);
    const shuffled = [ops.at(-1)!, ...ops.slice(0, -1).reverse(), { kind: "scenario", junk: 1 }, { ...ops[0]!, sheetId: "sht_other" }];
    const warn = console.warn;
    const said: string[] = [];
    console.warn = (m: string) => void said.push(m);
    try {
      welcome(w.socket, { scenarios: shuffled });
    } finally {
      console.warn = warn;
    }
    assert.ok(roomScenario(), "whole, whatever order the room listed it in");
    assert.ok(said.some((m) => /2 parts of the room's shared scenarios could not be read/.test(m)), said.join(" | "));
  } finally {
    w.done();
  }
});

test("⛔⛔ a reader the room sends NO scenarios to — narrowed by rows or columns — has none, and holds no thread", () => {
  const w = wired();
  try {
    // What the room sends a narrowed reader: no `scenarios` key at all, and no comment on a scenario
    // thread (their row allow-list never names a `scenario:` key). Nothing here may invent one.
    welcome(w.socket, {});
    assert.equal(store().sharedScenarios.length, 0);
    assert.equal(scenariosSheet(store()), liveSheet(store()), "only this schedule's own scenarios");
    assert.equal(roomScenarioOf(store(), THEIRS), null);
  } finally {
    w.done();
  }
});

test("⛔⛔ the room's copy of MY scenario marks it shared — and only what this file changed since is sent", () => {
  const w = wired({ extra: 900, noteBytes: 300 });
  try {
    // What the room holds: this person's scenario as shared in an earlier session.
    const sc = liveSheet(store()).scenarios[0]!;
    const enc = encodeSharedScenario(sc, { sharedBy: ME, sharedByName: "Me", sharedAt: 7 });
    assert.ok(enc.ok);
    const held: ScenarioOp[] = [
      ...enc.parts.map((p, i) => ({ kind: "scenario" as const, sheetId: SHEET, scenarioId: SCN, part: i + 1, value: { ...p }, ts: 10 + i, author: `${ME}#old` })),
      { kind: "scenario", sheetId: SHEET, scenarioId: SCN, part: 0, value: { ...enc.header }, ts: 5, author: `${ME}#old` },
    ];
    // …and since then the file was edited with no session open: one task changed.
    const rows = sc.rows.map((r) => (r.id === w.pour ? { ...r, cells: { ...r.cells, [w.dur]: "11d" } } : r));
    store().setSheet({ ...liveSheet(store()), scenarios: [{ ...sc, rows }] });
    const mark = w.socket.frames().length;
    welcome(w.socket, { scenarios: JSON.parse(JSON.stringify(held)) });
    assert.equal(store().scenarioShares[SCN], 7, "shared, since when the room says");
    assert.equal(roomScenarioOf(store(), SCN), null, "this file's own copy is the one shown");
    const ops = partsOf(scenarioFrames(w.socket, mark));
    assert.equal(ops.length, 2, `the changed part and the header (sent ${ops.map((o) => o.part)})`);
    assert.equal(ops[1]!.part, 0);
    // ⚠ The same id in the room — but MINE: no clash, and Share is not refused for it.
    assert.equal(sameIdSharedByColleague(store(), SCN), null, "my own copy in the room is not a colleague's");
    assert.equal(store().shareScenario(SCN, 8), null);
  } finally {
    w.done();
  }
});

test("⛔ the room's copy of my scenario that this file does NOT have is shown, as mine — to look at, or to unshare", () => {
  const w = wired();
  try {
    const other = forkScenario(liveSheet(store()), { id: "scn_fromanothercopy00000000001", name: "From the other copy", createdAt: "2026-10-01" });
    const enc = encodeSharedScenario(other, { sharedBy: ME, sharedByName: "Me", sharedAt: 3 });
    assert.ok(enc.ok);
    const mark = w.socket.frames().length;
    remote(w.socket, [
      ...enc.parts.map((p, i) => ({ kind: "scenario" as const, sheetId: SHEET, scenarioId: other.id, part: i + 1, value: { ...p }, ts: 20 + i, author: `${ME}#old` })),
      { kind: "scenario", sheetId: SHEET, scenarioId: other.id, part: 0, value: { ...enc.header }, ts: 40, author: `${ME}#old` },
    ]);
    const r = roomScenarioOf(store(), other.id);
    assert.ok(r?.mine);
    assert.ok(other.id in store().scenarioShares);
    assert.equal(partsOf(scenarioFrames(w.socket, mark)).length, 0, "nothing in this file to send");
    assert.equal(store().unshareScenario(other.id), null);
    const ops = partsOf(scenarioFrames(w.socket, mark));
    assert.equal(ops[0]?.part, 0);
    assert.equal(ops[0]?.value, null, "unshared from here");
    assert.equal(roomScenarioOf(store(), other.id), null, "and gone from the list");
  } finally {
    w.done();
  }
});

test("⛔⛔ a store that keeps NO shares never sends an unshare — the room's copy of my scenario is not withdrawn by a send that runs after it", () => {
  // A `StoreLike` with no `scenarioShares` and no `applyRemoteScenario` — a store that has never heard
  // of sharing. The room hands it this person's own shared scenario; a later edit triggers a send.
  // Withdrawing the scenario because "it is not in the list" would unshare it from the whole room.
  let sheet: Sheet = { ...createScheduleSheet(), id: SHEET as unknown as Sheet["id"] };
  const listeners: ((s: { sheet: Sheet }, p: { sheet: Sheet }) => void)[] = [];
  const fake = {
    getState: () => ({
      sheet,
      applyRemoteCells: () => {},
      applyRemoteRow: () => {},
      applyRemoteRows: () => {},
      applyRemoteRowDelete: () => {},
      applyRemoteResourceCalendar: () => true,
      applyRemoteRecurrence: () => true,
      applyRemoteColumn: () => null,
    }),
    subscribe: (l: (s: { sheet: Sheet }, p: { sheet: Sheet }) => void) => {
      listeners.push(l);
      return () => {};
    },
  };
  const socket = new FakeSocket();
  const bridge = createSheetBridge(fake as never, SHEET, { identity: ME, defer: (fn) => fn() });
  const transport = new SheetTransport({ url: "ws://x", room: "project:p1", clientId: "ME", token: "", author: `${ME}#s1`, name: "Me", color: "#f00", apply: bridge.apply, connect: () => socket, schedule: () => {} });
  bridge.attach(transport);
  transport.open();
  socket.onopen?.();
  const mine = forkScenario(sheet, { id: SCN, name: "Mine", createdAt: "2026-10-01" });
  const enc = encodeSharedScenario(mine, { sharedBy: ME, sharedByName: "Me", sharedAt: 1 });
  assert.ok(enc.ok);
  remote(socket, [
    ...enc.parts.map((p, i) => ({ kind: "scenario" as const, sheetId: SHEET, scenarioId: SCN, part: i + 1, value: { ...p }, ts: 10 + i, author: `${ME}#old` })),
    { kind: "scenario", sheetId: SHEET, scenarioId: SCN, part: 0, value: { ...enc.header }, ts: 30, author: `${ME}#old` },
  ]);
  const prev = sheet;
  sheet = { ...sheet, scenarios: [mine] };
  for (const l of listeners) l({ sheet }, { sheet: prev });
  assert.equal(partsOf(scenarioFrames(socket)).length, 0, "nothing withdrawn");
  transport.close();
});

// ── Offline ─────────────────────────────────────────────────────────────────────────────────────

test("⛔⛔ shared OFFLINE: it waits in the outbox, and goes after the room's catch-up — after the batch's cells", () => {
  const w = wired({ open: false, extra: 400, noteBytes: 300 });
  try {
    store().setCell(w.dig, w.dur as ColumnId, "6d");
    store().shareScenario(SCN, 1);
    assert.equal(w.socket.frames().length, 0, "nothing on the wire");
    const waiting = w.transport.outbox;
    assert.ok(waiting.some((e) => (e.op as SheetOp).kind === "scenario"), "the share is in the outbox");
    assert.ok(waiting.some((e) => (e.op as SheetOp).kind === "cell"));
    // The order a backlog goes out in: the cell before every scenario part.
    const order = wireOrder(waiting).map((e) => (e.op as SheetOp).kind);
    assert.ok(order.lastIndexOf("cell") < order.indexOf("scenario"), order.join(","));
    w.transport.open();
    w.socket.onopen?.();
    assert.equal(w.socket.frames().length, 0, "the backlog waits for the room's catch-up");
    w.socket.onmessage?.({ data: JSON.stringify({ t: "pong" }) });
    const kinds = w.socket.frames().map((f) => f[0]!.kind);
    assert.ok(kinds.indexOf("cell") >= 0 && kinds.indexOf("cell") < kinds.indexOf("scenario"), kinds.join(","));
    assert.equal(partsOf(scenarioFrames(w.socket)).at(-1)!.part, 0, "the header last");
  } finally {
    w.done();
  }
});

test("⛔⛔ edited FIVE times offline: one write of each part waits, not five — the newer write supersedes the older", () => {
  const w = wired({ open: false, extra: 400, noteBytes: 300 });
  try {
    store().shareScenario(SCN, 1);
    const shared = w.transport.outbox.length;
    store().editScenario(SCN);
    for (const d of ["6d", "7d", "8d", "9d", "10d"]) store().setCell(w.pour, w.dur as ColumnId, d);
    store().stopEditingScenario();
    const parts = w.transport.outbox.filter((e) => (e.op as SheetOp).kind === "scenario");
    const keys = parts.map((e) => entityKey(e.op as SheetOp).id);
    assert.equal(new Set(keys).size, keys.length, "one entry per part");
    assert.equal(parts.length, shared, "no more entries than the first share made");
    const pourPart = parts.find((e) => {
      const op = e.op as ScenarioOp;
      return op.part > 0 && (op.value!.rows as Row[]).some((r) => r.id === w.pour);
    })!;
    const row = ((pourPart.op as ScenarioOp).value!.rows as Row[]).find((r) => r.id === w.pour)!;
    assert.equal(row.cells[w.dur], "10d", "the latest");
  } finally {
    w.done();
  }
});

test("⛔ a CELL edited twice offline still keeps both writes — only scenario parts are superseded", () => {
  const w = wired({ open: false });
  try {
    store().setCell(w.dig, w.dur as ColumnId, "6d");
    store().setCell(w.dig, w.dur as ColumnId, "7d");
    assert.equal(w.transport.outbox.filter((e) => (e.op as SheetOp).kind === "cell").length, 2);
  } finally {
    w.done();
  }
});

test("⛔ a RESTART: the queued share comes back from disk, is sent, and the scenario shows as shared", () => {
  const first = wired({ open: false });
  store().shareScenario(SCN, 1);
  const saved: QueuedChange[] = JSON.parse(JSON.stringify(first.transport.outbox));
  first.done();
  assert.ok(saved.length > 0);
  // The app restarts on the same schedule: nothing in the store says the scenario is shared.
  const w = wired({ open: false, restore: saved, keep: first });
  assert.equal(liveSheet(store()).rows.find((r) => r.id === first.dig)?.id, first.dig, "the control: the same schedule");
  try {
    assert.ok(SCN in store().scenarioShares, "the restored queue says it is this person's, shared");
    w.transport.open();
    w.socket.onopen?.();
    w.socket.onmessage?.({ data: JSON.stringify({ t: "pong" }) });
    const ops = partsOf(scenarioFrames(w.socket));
    assert.equal(ops.at(-1)?.part, 0);
    assert.deepEqual(
      ops.map((o) => [o.part, o.ts]),
      saved.map((e) => e.op as ScenarioOp).map((o) => [o.part, o.ts]),
      "as stamped — never re-stamped",
    );
  } finally {
    w.done();
  }
});

// ── Discussing it ───────────────────────────────────────────────────────────────────────────────

test("⛔⛔ a comment on a shared scenario is an ORDINARY comment op on its thread key — and grants nobody anything", () => {
  const w = wired();
  try {
    usePermissionsStore.setState({ mentionGrants: [] } as never);
    const grantsBefore = JSON.stringify(usePermissionsStore.getState());
    useCommentsStore.getState().add({ rowId: scenarioThreadId(SCN), author: ME, body: "@kim@example.com does this hold the pour?", at: 1, sheetId: SHEET });
    const posted = w.socket.comments().find((c) => c.kind === "post");
    assert.ok(posted && posted.kind === "post");
    assert.equal(posted.rowId, `scenario:${SCN}`);
    assert.equal(JSON.stringify(usePermissionsStore.getState()), grantsBefore, "a mention there grants no row");
    // A task inside it has its own thread, apart from the live task's.
    useCommentsStore.getState().add({ rowId: scenarioThreadId(SCN, w.dig), author: ME, body: "and this one", at: 2, sheetId: null });
    const second = w.socket.comments().filter((c) => c.kind === "post")[1];
    assert.ok(second && second.kind === "post" && second.rowId === `scenario:${SCN}:${w.dig}` && second.rowId !== w.dig);
  } finally {
    w.done();
  }
});

test("⛔ a colleague's comment on the scenario arrives in its thread", () => {
  const w = wired();
  try {
    w.socket.onmessage?.({
      data: JSON.stringify({
        t: "commentOp",
        ops: [{ kind: "post", commentId: "cmt_kim0000000000000000001", stamp: { ts: 70, author: `${KIM}#k1` }, rowId: scenarioThreadId(THEIRS), parentId: null, author: KIM, at: 70, body: "Shared — have a look" }],
        from: "KIM",
        clock: 70,
      }),
    });
    const got = useCommentsStore.getState().comments.find((c) => c.rowId === scenarioThreadId(THEIRS));
    assert.equal(got?.body, "Shared — have a look");
  } finally {
    w.done();
  }
});

// ── Adopting it together ────────────────────────────────────────────────────────────────────────

test("⛔⛔ adopting a colleague's shared scenario is an ORDINARY live edit — and its thread records who and when", () => {
  const w = wired();
  try {
    remote(w.socket, kimsOps(kimsScenario(w, "9d"), 50));
    const mark = w.socket.frames().length;
    const before = Date.now();
    assert.deepEqual(store().adoptScenario(THEIRS), []);
    const dig = liveSheet(store()).rows.find((r) => r.id === w.dig)!;
    assert.equal(dig.cells[w.dur], "9d", "the live schedule took Kim's plan");
    const sent = w.socket.frames().slice(mark).flat();
    assert.ok(sent.some((o) => o.kind === "cell" && o.rowId === w.dig && o.value === "9d"), "it reached the room as a cell edit");
    assert.equal(sent.filter((o) => o.kind === "scenario").length, 0, "the scenario itself is untouched — it is Kim's");
    const record = useCommentsStore.getState().comments.find((c) => c.rowId === scenarioThreadId(THEIRS));
    assert.ok(record, "recorded in the scenario's conversation");
    assert.match(record.body, /Adopted it into the live schedule/);
    assert.ok(record.at >= before, "when");
    assert.ok(w.socket.comments().some((c) => c.kind === "post" && c.rowId === scenarioThreadId(THEIRS)), "and that record goes to the room");
  } finally {
    w.done();
  }
});

test("⛔ adopting a PRIVATE scenario records nothing — there is nobody in its conversation", () => {
  const w = wired();
  try {
    store().editScenario(SCN);
    store().setCell(w.dig, w.dur as ColumnId, "4d");
    store().stopEditingScenario();
    store().adoptScenario(SCN);
    assert.equal(liveSheet(store()).rows.find((r) => r.id === w.dig)!.cells[w.dur], "4d", "the control: it adopted");
    assert.equal(useCommentsStore.getState().comments.length, 0);
  } finally {
    w.done();
  }
});

// ── Looking at a colleague's ────────────────────────────────────────────────────────────────────

test("⛔⛔ a colleague's scenario opens to LOOK AT: its tasks on screen, every edit refused and said, the live schedule untouched", () => {
  const w = wired();
  try {
    remote(w.socket, kimsOps(kimsScenario(w, "9d"), 50));
    assert.match(store().editScenario(THEIRS) ?? "", /No scenario/, "not this schedule's to edit");
    assert.equal(store().viewScenario(THEIRS), null);
    assert.equal(store().scenarioEdit?.readOnly, true);
    assert.equal(store().sheet.rows.find((r) => r.id === w.dig)!.cells[w.dur], "9d", "Kim's plan on screen");
    const mark = w.socket.frames().length;
    const shown = store().sheet;
    store().setCell(w.dig, w.dur as ColumnId, "1d");
    assert.equal(store().sheet, shown, "refused");
    assert.match(useNoticeStore.getState().notice?.text ?? "", /Kim's, shared with the room to look at/);
    assert.equal(w.socket.frames().length, mark, "nothing sent");
    store().stopEditingScenario();
    assert.equal(liveSheet(store()).rows.find((r) => r.id === w.dig)!.cells[w.dur], "5d", "the live schedule as it was");
    assert.equal(store().scenarioEdit, null);
  } finally {
    w.done();
  }
});

test("⛔ what is open to look at follows Kim's update — and closes, said, when Kim unshares it", () => {
  const w = wired();
  try {
    remote(w.socket, kimsOps(kimsScenario(w, "9d"), 50));
    store().viewScenario(THEIRS);
    remote(w.socket, kimsOps(kimsScenario(w, "12d"), 500));
    assert.equal(store().sheet.rows.find((r) => r.id === w.dig)!.cells[w.dur], "12d");
    remote(w.socket, [{ kind: "scenario", sheetId: SHEET, scenarioId: THEIRS, part: 0, value: null, ts: 900, author: `${KIM}#k1` }]);
    assert.equal(store().scenarioEdit, null, "closed");
    assert.equal(store().sheet.rows.find((r) => r.id === w.dig)!.cells[w.dur], "5d", "the live schedule back");
    assert.match(useNoticeStore.getState().notice?.text ?? "", /no longer shared — Kim unshared it — so it has closed/, "who unshared it, named");
  } finally {
    w.done();
  }
});

test("⛔ only the person who shared it may share or unshare it", () => {
  const w = wired();
  try {
    remote(w.socket, kimsOps(kimsScenario(w), 50));
    assert.match(store().shareScenario(THEIRS, 1) ?? "", /only the person who shared it/);
    assert.match(store().unshareScenario(THEIRS) ?? "", /only the person who shared it/);
    assert.ok(roomScenario(), "still Kim's, still shared");
  } finally {
    w.done();
  }
});

test("⛔ the session ends: every room scenario goes — the file's own scenarios stay", () => {
  const w = wired();
  try {
    remote(w.socket, kimsOps(kimsScenario(w), 50));
    store().shareScenario(SCN, 1);
    store().viewScenario(THEIRS);
    store().clearRoomScenarios();
    assert.equal(store().sharedScenarios.length, 0);
    assert.deepEqual(store().scenarioShares, {});
    assert.equal(store().scenarioEdit, null, "what was open to look at closed");
    assert.ok(liveSheet(store()).scenarios.some((s) => s.id === SCN));
  } finally {
    w.done();
  }
});

// ── Loose ends (0.6.6): the grid's counts, a colleague's unshare, and the same id twice ──────────

test("⛔⛔ the grid's comment counts are the threads the Detail panel opens — a shared scenario's tasks', not the live tasks'", () => {
  const w = wired();
  try {
    remote(w.socket, kimsOps(kimsScenario(w), 50));
    const add = (rowId: string, at: number) => useCommentsStore.getState().add({ rowId, author: ME, body: `on ${rowId}`, at, sheetId: null });
    add(w.dig, 1);
    add(scenarioThreadId(THEIRS, w.dig), 2);
    add(scenarioThreadId(THEIRS, w.dig), 3);
    add(scenarioThreadId(SCN, w.dig), 4);
    // What `Grid.tsx` counts for a row: the thread `sharedScenarioOnScreen` names, else the row's own.
    const gridCount = (rowId: string) => {
      const on = sharedScenarioOnScreen(store());
      return commentCount(useCommentsStore.getState().comments, on ? scenarioThreadId(on, rowId) : rowId);
    };
    assert.equal(gridCount(w.dig), 1, "the live schedule: the live task's one comment");
    assert.equal(store().viewScenario(THEIRS), null);
    assert.equal(sharedScenarioOnScreen(store()), THEIRS);
    assert.equal(gridCount(w.dig), 2, "Kim's scenario open to look at: ITS task's two, not the live task's one");
    store().stopEditingScenario();
    // A PRIVATE scenario of mine keeps the live task's thread — the Detail panel's rule.
    store().editScenario(SCN);
    assert.equal(sharedScenarioOnScreen(store()), null);
    assert.equal(gridCount(w.dig), 1);
    store().stopEditingScenario();
    // …and once I share it, its own thread.
    store().shareScenario(SCN, 1);
    store().editScenario(SCN);
    assert.equal(sharedScenarioOnScreen(store()), SCN);
    assert.equal(useCommentsStore.getState().comments.filter((c) => c.rowId === w.dig).length, 1, "the control: the live task has one too");
    useCommentsStore.getState().add({ rowId: w.dig, author: ME, body: "another on the live task", at: 5, sheetId: null });
    assert.equal(gridCount(w.dig), 1, "my shared scenario's task: the one comment on scenario:SCN:dig, not the live task's two");
    store().stopEditingScenario();
  } finally {
    w.done();
  }
});

test("⚠ the grid and the Detail panel ask the SAME function whose thread a row's comments are", () => {
  const read = (rel: string) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", rel), "utf8");
  const grid = read("render/grid/Grid.tsx");
  assert.match(grid, /const threadScenario = useSheetStore\(sharedScenarioOnScreen\);/);
  assert.match(grid, /const threadOf = \(rowId: string\): string => \(threadScenario \? scenarioThreadId\(threadScenario, rowId\) : rowId\);/);
  assert.equal(grid.match(/commentCount\(comments, threadOf\(row\.id\)\)/g)?.length, 2, "the gutter badge AND the Comment count column");
  assert.doesNotMatch(grid, /commentCount\(comments, row\.id\)/, "no count of the live row's thread left");
  assert.match(read("ui/panels/RowCollabSections.tsx"), /const scenarioId = useSheetStore\(sharedScenarioOnScreen\);/);
});

/** A page with a window, a document, a grid and the element that had focus — stubbed, and put back. */
function fakePage() {
  class FakeElement {
    isConnected = true;
    focused = 0;
    constructor(readonly within: string | null = null) {}
    focus() {
      this.focused++;
    }
    closest(sel: string) {
      return this.within && sel.includes(this.within) ? this : null;
    }
  }
  const g = globalThis as Record<string, unknown>;
  const saved = { window: g.window, document: g.document, HTMLElement: g.HTMLElement };
  const frames: (() => void)[] = [];
  const body = new FakeElement();
  const gridEl = new FakeElement();
  const panelEl = new FakeElement();
  const doc = {
    activeElement: body as InstanceType<typeof FakeElement>,
    body,
    querySelector: (sel: string) => (sel === ".grid-root" ? gridEl : sel === "[data-room-scenario] button" ? panelEl : null),
  };
  g.HTMLElement = FakeElement;
  g.document = doc;
  g.window = { requestAnimationFrame: (f: () => void) => (frames.push(f), frames.length) };
  return {
    doc,
    gridEl,
    panelEl,
    make: (within: string | null = null) => new FakeElement(within),
    /** React has re-rendered: run what waited for the frame. */
    frame: () => frames.splice(0).forEach((f) => f()),
    restore: () => {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete g[k];
        else g[k] = v;
      }
    },
  };
}

test("⛔⛔ Kim unshares the scenario I am LOOKING AT with focus on its banner: said politely — by Kim — and focus lands on the grid", () => {
  const w = wired();
  const page = fakePage();
  const said: string[] = [];
  const stop = watchScenarioUnshared(useSheetStore, (t) => void said.push(t));
  try {
    remote(w.socket, kimsOps(kimsScenario(w), 50));
    store().viewScenario(THEIRS);
    const bannerButton = page.make();
    page.doc.activeElement = bannerButton;
    remote(w.socket, [{ kind: "scenario", sheetId: SHEET, scenarioId: THEIRS, part: 0, value: null, ts: 900, author: `${KIM}#k1` }]);
    assert.equal(store().scenarioEdit, null, "the control: it closed");
    bannerButton.isConnected = false; // React took the banner away
    page.frame();
    assert.equal(page.gridEl.focused, 1, "focus rescued to the grid");
    // ⚠ Said ONCE (0.6.6 accessibility walk): by the notice, which is a live region and is what a
    // sighted person sees — the unshare region is cleared, not made to say it a second time.
    assert.match(useNoticeStore.getState().notice?.text ?? "", /^“Kim's resequence” is no longer shared — Kim unshared it — so it has closed/);
    assert.deepEqual(said, [""]);
    assert.equal(unsharedSentence({ scenarioId: THEIRS, name: "Kim's resequence", by: "kim", wasOpen: true }), "Kim unshared “Kim's resequence”, so it has closed and the live schedule is back.");
  } finally {
    stop();
    page.restore();
    w.done();
  }
});

test("⛔ focus INSIDE the Scenarios panel's entry for it lands in the panel; focus still on the page is left alone", () => {
  const w = wired();
  const page = fakePage();
  const said: string[] = [];
  const stop = watchScenarioUnshared(useSheetStore, (t) => void said.push(t));
  try {
    remote(w.socket, kimsOps(kimsScenario(w), 50));
    remote(w.socket, kimsOps(kimsScenario(w, "4d", "scn_kimsother000000000000001"), 60));
    const lookAt = page.make("[data-room-scenarios]");
    page.doc.activeElement = lookAt;
    remote(w.socket, [{ kind: "scenario", sheetId: SHEET, scenarioId: THEIRS, part: 0, value: null, ts: 900, author: `${KIM}#k1` }]);
    lookAt.isConnected = false;
    page.frame();
    assert.equal(page.panelEl.focused, 1, "the panel's next scenario, not the grid");
    assert.equal(page.gridEl.focused, 0);
    assert.match(said[0] ?? "", /^Kim unshared “Kim's resequence”; it has gone from your Scenarios panel\.$/);
    // Focus somewhere that stays (a grid cell): moved nowhere, still said.
    const cell = page.make();
    page.doc.activeElement = cell;
    remote(w.socket, [{ kind: "scenario", sheetId: SHEET, scenarioId: "scn_kimsother000000000000001", part: 0, value: null, ts: 901, author: `${KIM}#k1` }]);
    page.frame();
    assert.equal(page.gridEl.focused + page.panelEl.focused, 1, "nothing moved");
    assert.equal(said.length, 2);
  } finally {
    stop();
    page.restore();
    w.done();
  }
});

test("⛔ my OWN Return to live, or the session ending, is not announced as an unshare", () => {
  const w = wired();
  const said: string[] = [];
  const stop = watchScenarioUnshared(useSheetStore, (t) => void said.push(t));
  try {
    remote(w.socket, kimsOps(kimsScenario(w), 50));
    store().viewScenario(THEIRS);
    store().stopEditingScenario();
    store().viewScenario(THEIRS);
    store().clearRoomScenarios();
    assert.equal(store().scenarioEdit, null, "the control: it closed");
    assert.deepEqual(said, []);
  } finally {
    stop();
    w.done();
  }
});

test("unsharedSentence names who, with a capital, and says what became of it", () => {
  assert.equal(unsharedSentence({ scenarioId: "s", name: "Plan B", by: "kim", wasOpen: false }), "Kim unshared “Plan B”; it has gone from your Scenarios panel.");
  assert.match(unsharedSentence({ scenarioId: "s", name: "Plan B", by: "you, from another copy of this schedule,", wasOpen: true }), /^You, from another copy of this schedule, unshared “Plan B”, so it has closed/);
});

test("⛔⛔ the SAME scenario id shared by a colleague first (two copies of one schedule): Share says so at once, sends nothing, and offers a copy", () => {
  const w = wired();
  try {
    // Kim works from a copy of this schedule: her scenario carries MY scenario's id.
    remote(w.socket, kimsOps(kimsScenario(w, "9d", SCN), 50));
    assert.equal(sameIdSharedByColleague(store(), SCN)?.sharedByName, "Kim");
    const mark = w.socket.frames().length;
    const refused = store().shareScenario(SCN, 1) ?? "";
    assert.match(refused, /^Kim already shares a scenario with the same id as “Recovery” \(theirs is called “Kim's resequence”\) — two copies/);
    assert.match(refused, /Share as a copy/);
    assert.equal(SCN in store().scenarioShares, false);
    assert.equal(partsOf(scenarioFrames(w.socket, mark)).length, 0, "not sent to be refused");
    // Share as a copy: a new id, "(copy)", shared — the original left as it is.
    const made = store().shareScenarioAsCopy(SCN, 2);
    assert.ok("copy" in made, JSON.stringify(made));
    assert.notEqual(made.copy.id, SCN);
    assert.equal(made.copy.name, "Recovery (copy)");
    assert.ok(made.copy.id in store().scenarioShares);
    assert.equal(SCN in store().scenarioShares, false, "the original stays unshared");
    assert.ok(liveSheet(store()).scenarios.some((s) => s.id === SCN), "and stays");
    const sent = partsOf(scenarioFrames(w.socket, mark));
    assert.ok(sent.length > 0 && sent.every((o) => o.scenarioId === made.copy.id), "the copy went, under its own id");
    assert.equal(sent.at(-1)!.part, 0);
    assert.equal(sent.at(-1)!.value!.name, "Recovery (copy)");
  } finally {
    w.done();
  }
});

test("⛔ refused `not-sharer` by the room: the words say a colleague shares the same id, and the refusal offers Share as a copy for it", () => {
  const w = wired();
  try {
    store().shareScenario(SCN, 1);
    const header = partsOf(scenarioFrames(w.socket)).at(-1)!;
    w.socket.onmessage?.({ data: JSON.stringify({ t: "sheetRefused", refused: [{ op: header, reason: "not-sharer" }] }) });
    assert.equal(SCN in store().scenarioShares, false, "the control: not claimed as shared");
    assert.match(refusalWords("not-sharer"), /a colleague already shares a scenario with the same id.*Share as a copy/);
    assert.deepEqual(sameIdShareRefusals(w.refused, liveSheet(store()).scenarios), [{ id: SCN, name: "Recovery" }]);
    assert.deepEqual(sameIdShareRefusals(w.refused.map((r) => ({ ...r, reason: "role" })), liveSheet(store()).scenarios), [], "only a not-sharer refusal");
    assert.deepEqual(sameIdShareRefusals(w.refused, []), [], "only a scenario this file still has");
    assert.equal(sameIdShareRefusals([...w.refused, ...w.refused], liveSheet(store()).scenarios).length, 1, "once per scenario, however often refused");
  } finally {
    w.done();
  }
});

test("⛔ Share as a copy through the action — what the panel's and the refusal's buttons dispatch", async () => {
  const w = wired();
  const room = useCollabStore.getState().room;
  useCollabStore.setState({ room: "project:p1" } as never);
  try {
    remote(w.socket, kimsOps(kimsScenario(w, "9d", SCN), 50));
    const plain = await conductor.dispatch("schedule.scenario.share", { scenarioId: SCN });
    assert.ok(plain.ok);
    assert.match(String((plain.result as { error?: string }).error), /already shares a scenario with the same id/);
    const r = await conductor.dispatch("schedule.scenario.share", { scenarioId: SCN, asCopy: true });
    assert.ok(r.ok);
    const result = r.result as { shared: boolean; scenario: { id: string; name: string }; copyOf: { id: string } };
    assert.equal(result.shared, true);
    assert.equal(result.copyOf.id, SCN);
    assert.ok(result.scenario.id in store().scenarioShares);
  } finally {
    useCollabStore.setState({ room } as never);
    w.done();
  }
});
