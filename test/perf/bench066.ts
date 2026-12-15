/**
 * Headless timing of 0.6.6's features on a large programme — the 0.6.6 performance pass's table.
 *
 *   node --import tsx test/perf/bench066.ts                 # 5,000 base rows (~6,700 with the series)
 *   node --import tsx test/perf/bench066.ts 10000           # one size (~11,700)
 *   ONLY=levelling,offline node --import tsx test/perf/bench066.ts   # some sections
 *   SLOW_RUNS=0 …                                            # the heavy rows once, no warm-up
 *
 * Sections: `levelling`, `offline`, `share`, `board`. The fixture is `schedule066` (`schedule065` +
 * forty people, comments, a colleague's shared scenario). Prints the MEDIAN of the runs after one
 * warm-up, in milliseconds. ⚠ Not in the gate — the guards are the work counts in
 * `engine/levellingReuse.test.ts`, `state/offlineBatch.test.ts` and `model/scenarioShareReuse.test.ts`.
 *
 * The collaboration rows run the REAL store, bridge, transport and collaboration store against a
 * socket driven by hand (`HandSocket`): "offline" is a session whose socket never opened, "live" one
 * that has had its welcome and handshake pong. The disk is in memory, so a row's time is the
 * app's own work (serialising, sorting, scheduling) and not a disk's.
 *
 * ⚠ Every row that times a cached answer says so; the rows that time first-time work hand in a fresh
 * object each run, so no run is answered from an earlier one.
 */

import { schedule066 } from "./schedule066";
import { scheduleSheet, peopleCalendarsOf } from "../../src/engine/bridge";
import { proposeLevelling, selectionWithResult } from "../../src/engine/levelling";
import { resourceLoad } from "../../src/engine/resourceLoad";
import { overPeriods } from "../../src/render/resourceLoadGeometry";
import { compareScenarios, scenarioGhost } from "../../src/engine/scenarioCompare";
import { encodeSharedScenario, assembleSharedScenario, scenarioThreadId } from "../../src/model/scenarioShare";
import { commentCount, type Comment } from "../../src/model/comment";
import { buildBoard, canGroupBy } from "../../src/render/board/layout";
import { calendarGrid } from "../../src/render/calendar/layout";
import { previewCalendarDrag } from "../../src/render/calendar/calendarDrag";
import { useSheetStore } from "../../src/store/sheetStore";
import { useResourcePoolStore } from "../../src/state/resourcePoolStore";
import { useLevellingReviewStore } from "../../src/state/levellingReviewStore";
import { useCollabStore, type OutboxPersistence } from "../../src/state/collabStore";
import { outboxKey, serializeOutbox, type QueuedChange } from "../../src/sync/outbox";
import { conductor } from "../../src/conductor/actions";
import type { SocketLike, TimerLike } from "../../src/sync/transport";
import type { ColumnId, RowId, Sheet } from "../../src/model";
import type { Scenario } from "../../src/model/scenario";
import type { SheetOp } from "../../src/model/wire";
import type { LevellingProposal } from "../../src/engine/levelling";

const only = (process.env.ONLY ?? "").split(",").filter(Boolean);
const want = (section: string) => only.length === 0 || only.includes(section);
/** Runs for the heavy rows (a whole proposal, a 1,000-op apply). 0: one run, no warm-up. */
const SLOW = Number(process.env.SLOW_RUNS ?? 3);

function med(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}
function line(label: string, ms: number, extra = ""): void {
  console.log(`  ${label.padEnd(64)} ${ms.toFixed(1).padStart(9)} ms${extra ? `  ${extra}` : ""}`);
}
/** Time only `act`, after an untimed `setup` — the median of `runs`, after one warm-up (none for 0). */
function timeAfter(label: string, setup: () => void, act: () => unknown, runs = 5, teardown?: () => void): number {
  const xs: number[] = [];
  const first = runs > 0 ? 0 : 1;
  for (let i = first; i <= Math.max(1, runs); i++) {
    setup();
    const t0 = performance.now();
    act();
    if (i > 0) xs.push(performance.now() - t0);
    teardown?.();
  }
  const m = med(xs);
  line(label, m);
  return m;
}
const time = (label: string, act: () => unknown, runs = 5) => timeAfter(label, () => {}, act, runs);
async function timeAsync(label: string, setup: () => Promise<void> | void, act: () => Promise<unknown> | unknown, runs = 3, teardown?: () => void): Promise<number> {
  const xs: number[] = [];
  const first = runs > 0 ? 0 : 1;
  for (let i = first; i <= Math.max(1, runs); i++) {
    await setup();
    const t0 = performance.now();
    await act();
    if (i > 0) xs.push(performance.now() - t0);
    teardown?.();
  }
  const m = med(xs);
  line(label, m);
  return m;
}

/** A socket driven by hand: `open()` runs the handshake as a room would — welcome, then the pong. */
class HandSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(private readonly sheetId: string) {}
  send(data: string): void {
    if ((JSON.parse(data) as { t: string }).t === "ping") queueMicrotask(() => this.deliver({ t: "pong" }));
  }
  close(): void {}
  deliver(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  open(): void {
    this.onopen?.();
    this.deliver({
      t: "welcome",
      clientId: "ME",
      snapshot: { room: "project:perf", clock: 1, sheet: { [this.sheetId]: { rows: [], cells: [], derivedColumnIds: [], columns: [] } } },
      members: [],
      clock: 1,
    });
  }
}
const noTimer: TimerLike = { set: () => 0, clear: () => {} };
function memoryDisk(): OutboxPersistence & { files: Map<string, string>; writes: number; bytes: number } {
  const files = new Map<string, string>();
  const disk = {
    files,
    writes: 0,
    bytes: 0,
    load: (name: string) => files.get(name) ?? null,
    save: (name: string, json: string) => {
      disk.writes++;
      disk.bytes += json.length;
      files.set(name, json);
    },
  };
  return disk;
}
const fresh = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

const sizes = process.argv.slice(2).map(Number).filter(Boolean);
for (const n of sizes.length ? sizes : [5000]) {
  const t0 = performance.now();
  const f = schedule066({ rows: n });
  const { sheet, pool, col, leafIds } = f;
  console.log(
    `\n${n} base rows → ${sheet.rows.length} rows, ${pool.length} people, ${f.comments.length} comments, a shared scenario in ${f.shared.parts.length} parts — built in ${(performance.now() - t0).toFixed(0)} ms`,
  );
  useResourcePoolStore.setState({ pool });
  const st = useSheetStore.getState;
  const SHEET = String(sheet.id);
  const before = scheduleSheet(sheet)!;
  const dur = col.duration! as ColumnId;
  const trade = col.trade! as ColumnId;
  /** The sheet as an edit leaves it: every field the same, the rows a new list — nothing cached for it. */
  const edited = (): Sheet => ({ ...sheet, rows: [...sheet.rows] });

  if (want("levelling")) {
    console.log(" levelling");
    let proposal: LevellingProposal = proposeLevelling(sheet, sheet.assignments, pool, {});
    console.log(`    (${proposal.moves.length} moves, ${proposal.unresolved.length} days left, finish ${proposal.projectFinish.before} → ${proposal.projectFinish.after})`);
    let s = edited();
    timeAfter("levelling: propose (a sheet not levelled before)", () => (s = edited()), () => (proposal = proposeLevelling(s, s.assignments, pool, {})), SLOW);
    timeAfter("levelling: propose, let the finish move", () => (s = edited()), () => proposeLevelling(s, s.assignments, pool, { withinFloatOnly: false }), SLOW);
    const half = proposal.moves.filter((_, i) => i % 2 === 0).map((m) => m.rowId);
    s = edited();
    proposal = proposeLevelling(s, s.assignments, pool, {});
    time("levelling: one tick after the proposal (selectionWithResult)", () => selectionWithResult(s, s.assignments, pool, proposal, half, {}), 5);

    // The review in the store: a proposal on the store's sheet, then ticks, then Apply.
    st().replaceSheet(edited());
    const res = await conductor.dispatch("schedule.levelPropose", {});
    const offered = (res.ok ? res.result : null) as LevellingProposal | null;
    const review = useLevellingReviewStore.getState;
    review().show();
    review().setProposal(offered!, { sheet: st().sheet, pool, scenarioId: null });
    const firstMove = offered!.moves[0]?.rowId;
    if (firstMove) time("levelling: review tick (store toggle)", () => review().toggle(firstMove), 7);
    await timeAsync(
      "levelling: Apply after reviewing (schedule.levelApply)",
      async () => {
        st().replaceSheet(edited());
        const r = await conductor.dispatch("schedule.levelPropose", {});
        proposal = (r.ok ? r.result : null) as LevellingProposal;
      },
      () => conductor.dispatch("schedule.levelApply", { accept: proposal.moves.map((m) => m.rowId), basis: proposal.basis }, { consent: "proposal" }),
      SLOW,
    );
    review().close();

    const people = peopleCalendarsOf(sheet);
    time("load chart: resourceLoad + overPeriods (every person)", () => {
      const load = resourceLoad(before, sheet.assignments, pool, { people });
      for (const x of load.series) overPeriods(x.buckets);
    }, 5);
  }

  if (want("offline")) {
    console.log(" offline");
    const tsv = (k: number) => Array.from({ length: 1000 }, (_, i) => `${((i + k) % 9) + 1}d`).join("\n");
    let k = 0;
    const connect = (disk: OutboxPersistence, socket?: HandSocket) =>
      useCollabStore.getState().connect({
        store: useSheetStore,
        url: "ws://perf",
        room: "project:perf",
        sheetId: SHEET,
        token: "",
        author: "me@example.com#a1",
        clientId: "ME",
        identity: "me@example.com",
        name: "Me",
        color: "#f00",
        connect: () => socket ?? new HandSocket(SHEET),
        persistence: disk,
        timer: noTimer,
      });
    const leave = () => useCollabStore.getState().disconnect();
    let disk = memoryDisk();
    const offline = () => {
      st().replaceSheet(sheet);
      disk = memoryDisk();
      connect(disk);
    };

    timeAfter("no session: pasteAt 1,000 cells", () => st().replaceSheet(sheet), () => st().pasteAt(tsv(++k), leafIds[200]! as RowId, dur), 3);
    timeAfter("offline: pasteAt 1,000 cells (queued + on disk)", offline, () => st().pasteAt(tsv(++k), leafIds[200]! as RowId, dur), SLOW, leave);
    offline();
    st().pasteAt(tsv(++k), leafIds[200]! as RowId, dur);
    console.log(`    (one paste: ${disk.writes} outbox writes, ${(disk.bytes / 1e6).toFixed(1)} MB serialised, ${(([...disk.files.values()][0] ?? "").length / 1e6).toFixed(2)} MB on disk)`);
    leave();
    timeAfter("no session: fillDown 1,000 rows", () => st().replaceSheet(sheet), () => st().fillDown(leafIds[100]! as RowId, trade, 1000), 3);
    timeAfter("offline: fillDown 1,000 rows", offline, () => st().fillDown(leafIds[100]! as RowId, trade, 1000), SLOW, leave);
    timeAfter(
      "offline: one setCell with 1,000 changes already waiting",
      () => {
        offline();
        st().pasteAt(tsv(++k), leafIds[200]! as RowId, dur);
      },
      () => st().setCell(leafIds[5]! as RowId, dur, `${(++k % 9) + 1}d`),
      3,
      leave,
    );

    // Restore: an outbox of N cell edits left by a crash, read back on connect.
    const key = outboxKey("me@example.com", "project:perf", SHEET);
    const queued = (count: number): string => {
      const entries: QueuedChange[] = Array.from({ length: count }, (_, i) => ({
        seq: i + 1,
        keyspace: "sheet",
        offline: true,
        base: null,
        op: { kind: "cell", sheetId: SHEET, rowId: leafIds[i % leafIds.length]!, columnId: i % 2 ? trade : dur, value: i % 2 ? `Trade ${i}` : `${(i % 9) + 1}d`, ts: 10 + i, author: "me@example.com#a0" } as SheetOp,
      }));
      return serializeOutbox(key, { entries, refused: [] });
    };
    for (const count of [1000, 3000]) {
      const blob = queued(count);
      timeAfter(
        `restore on connect: ${count.toLocaleString()} waiting changes`,
        () => {
          st().replaceSheet(sheet);
          disk = memoryDisk();
          disk.load = () => blob;
        },
        () => connect(disk),
        count > 1000 ? Math.min(SLOW, 1) : SLOW,
        leave,
      );
    }

    // The backlog drain: a colleague's 1,000 edits arrive as two 500-op frames on a live session.
    const colleague = (j: number): SheetOp[] =>
      Array.from({ length: 500 }, (_, i) => ({ kind: "cell", sheetId: SHEET, rowId: leafIds[(j * 500 + i) % leafIds.length]!, columnId: i % 2 ? trade : dur, value: i % 2 ? `Kim ${j}.${i}` : `${(i % 9) + 1}d`, ts: 5000 + j * 500 + i, author: "kim@example.com#k" }) as SheetOp);
    let sock = new HandSocket(SHEET);
    await timeAsync(
      "live: a colleague's 1,000 edits arrive (two 500-op frames)",
      async () => {
        st().replaceSheet(sheet);
        sock = new HandSocket(SHEET);
        connect(memoryDisk(), sock);
        sock.open();
        await new Promise((r) => setTimeout(r, 0));
      },
      () => {
        sock.deliver({ t: "sheetOp", ops: colleague(0), from: "kim", clock: 2 });
        sock.deliver({ t: "sheetOp", ops: colleague(1), from: "kim", clock: 3 });
      },
      SLOW,
      leave,
    );
    // Back online after a 1,000-cell paste offline: the queue drains (paced, here at once) and a
    // colleague's 1,000 edits made meanwhile arrive, through the overwrite bookkeeping.
    await timeAsync(
      "reconnect: a colleague's 1,000 arrive over 1,000 waiting",
      () => {
        st().replaceSheet(sheet);
        sock = new HandSocket(SHEET);
        connect(memoryDisk(), sock);
        st().pasteAt(tsv(++k), leafIds[0]! as RowId, dur);
      },
      async () => {
        sock.open();
        await new Promise((r) => setTimeout(r, 0));
        useCollabStore.getState().retrySend();
        sock.deliver({ t: "sheetOp", ops: colleague(0), from: "kim", clock: 2 });
        sock.deliver({ t: "sheetOp", ops: colleague(1), from: "kim", clock: 3 });
        await new Promise((r) => setTimeout(r, 0));
      },
      SLOW,
      leave,
    );
  }

  if (want("share")) {
    console.log(" shared scenarios");
    const mine = sheet.scenarios[0]!;
    const meta = { sharedBy: "me@example.com", sharedByName: "Me", sharedAt: 1 };
    let copy: Scenario = fresh(mine);
    timeAfter("share: encode a scenario never encoded (first share)", () => (copy = fresh(mine)), () => encodeSharedScenario(copy, meta), 5);
    encodeSharedScenario(mine, meta);
    let e = 0;
    let next: Scenario = mine;
    timeAfter(
      "share: encode again after one task edited",
      () => (next = { ...mine, rows: mine.rows.map((r, i) => (i === 300 ? { ...r, cells: { ...r.cells, [dur]: `${(++e % 9) + 1}d` } } : r)) }),
      () => encodeSharedScenario(next, meta),
      5,
    );
    const parts = new Map<number, Record<string, unknown> | null>();
    f.shared.parts.forEach((p, i) => parts.set(i + 1, p as unknown as Record<string, unknown>));
    parts.set(0, f.shared.header as unknown as Record<string, unknown>);
    time("receive: assembleSharedScenario (header + every part)", () => assembleSharedScenario(f.shared.scenarioId, f.shared.header as never, parts), 5);
    const assembled = assembleSharedScenario(f.shared.scenarioId, f.shared.header as never, parts);
    if (assembled.state !== "complete") throw new Error("the shared scenario did not assemble");
    const room = assembled.shared.scenario;
    const withRoom: Sheet = { ...sheet, scenarios: [...sheet.scenarios.filter((x) => x.id !== room.id), room] };
    time("compare: current vs a room scenario", () => compareScenarios(withRoom, ["current", room.id], { pool }), 3);
    time("gantt: scenarioGhost of a room scenario, first draw", () => scenarioGhost(withRoom, { ...room }), 3);

    const visible = leafIds.slice(400, 460);
    const threadOf = (id: string) => scenarioThreadId(f.shared.scenarioId, id);
    const count = (list: Comment[]) => {
      let total = 0;
      for (const id of visible) total += commentCount(list, threadOf(id)) + commentCount(list, threadOf(id));
      return total;
    };
    time("grid: comment counts, 60 rows drawn (badge + column), same list", () => count(f.comments), 21);
    let list = [...f.comments];
    timeAfter("grid: comment counts, 60 rows drawn, a comment just added", () => (list = [...f.comments]), () => count(list), 21);
  }

  if (want("board")) {
    console.log(" calendar and board");
    const leaves = leafIds.filter((id) => before.tasks.get(id)?.role !== "summary");
    const nameOf = (id: string) => pool.find((p) => p.id === id)?.name ?? "Unknown resource";
    const groupBy = sheet.columns.find(canGroupBy)?.id;
    if (groupBy) {
      time("board: buildBoard, lanes only", () => buildBoard({ sheet, groupByColumnId: groupBy, rowIds: leaves }), 5);
      time("board: buildBoard, swimlanes by person", () => buildBoard({ sheet, groupByColumnId: groupBy, rowIds: leaves, swimlanePeople: { assignments: sheet.assignments, nameOf } }), 5);
    } else console.log("    (no groupable column)");
    time("calendar: calendarGrid, a busy month", () => calendarGrid({ anchor: "2026-06-15", mode: "month", result: before, rowIds: leaves, weekStart: "monday" } as never), 5);
    const mover = leaves.find((id) => before.tasks.get(id)?.status === "notStarted" && before.tasks.get(id)!.start >= "2026-06-01")!;
    const from = before.tasks.get(mover)!.startDay;
    let over = 0;
    const say = { nameOf: (id: string) => id };
    time("calendar: drag preview, the pointer onto another day", () => previewCalendarDrag({ sheet, result: before, rowId: mover, zone: "move", fromDay: from, overDay: from + 1 + (++over % 5) }, say), 5);
  }
}
process.exit(0);
