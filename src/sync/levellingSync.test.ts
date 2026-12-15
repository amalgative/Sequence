/**
 * Levelling you approve (0.6.6) in a shared room — applying is an ORDINARY live edit.
 *
 * The claims: proposing sends the room nothing; applying on the live schedule sends the accepted
 * moves through the same ops as any edit (the constraint cells of exactly the accepted rows, and
 * nothing else); and applying inside a scenario sends nothing at all.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { conductor } from "../conductor/actions";
import { appendRow, createScheduleSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import { ResourceSchema } from "../model/resource";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import { createSheetBridge } from "./bridge";
import { SheetTransport, type SocketLike } from "./transport";
import type { SheetOp } from "../model/wire";
import type { Row, Sheet } from "../model";

const SHEET = "sht_levelsync";
const SCN = "scn_levelsync000000000000001";
const store = () => useSheetStore.getState();
const CONSENT = { consent: "proposal" } as const;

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
  batches(): SheetOp[][] {
    return this.sent.filter((m) => m.t === "sheetOp").map((m) => m.ops as SheetOp[]);
  }
}

function wired() {
  const base = createScheduleSheet();
  const col = (s: string) => base.columns.find((c) => c.system === s)!.id as string;
  const rows: Row[] = [];
  const ids: string[] = [];
  for (const name of ["Pour slab", "Strip formwork", "Backfill"]) {
    const r = appendRow(rows, { [base.columns[0]!.id]: name, [col("duration")]: "5d" });
    rows.push(r);
    ids.push(String(r.id));
  }
  const mason = ResourceSchema.parse({ id: "res_mason_sync", kind: "person", name: "A. Mason" });
  useResourcePoolStore.setState({ pool: [mason] });
  const sheet: Sheet = {
    ...base,
    id: SHEET as unknown as Sheet["id"],
    rows,
    resourcingEnabled: true,
    assignments: Object.fromEntries(ids.map((id) => [id, [AssignmentSchema.parse({ id: newId("assignment"), resourceId: mason.id })]])),
  };
  store().setSheet({ ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-20T00:00:00Z" })] });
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
  return { socket, detach, ids, col: { constraint: col("constraint"), constraintDate: col("constraintDate") } };
}

type Proposal = { moves: { rowId: string; after: { start: string } }[]; basis: string };

test("⛔ applying levelling on the live schedule reaches the room as the accepted row's constraint cells, nothing else — proposing sends nothing", async () => {
  const w = wired();
  try {
    const before = w.socket.batches().length;
    const p = (await conductor.dispatch("schedule.levelPropose", { withinFloatOnly: false })) as { ok: true; result: Proposal };
    assert.equal(p.result.moves.length, 2, "fixture: two moves");
    assert.equal(w.socket.batches().length, before, "a proposal reached the room");

    const take = p.result.moves[0];
    const r = await conductor.dispatch("schedule.levelApply", { withinFloatOnly: false, accept: [take.rowId], basis: p.result.basis }, CONSENT);
    assert.equal(r.ok, true);
    const sent = w.socket.batches().slice(before);
    const ops = sent.flat();
    const cells = ops.filter((op): op is Extract<SheetOp, { kind: "cell" }> => op.kind === "cell");
    assert.equal(cells.length, ops.length, "nothing but cell writes");
    assert.equal(cells.length, 2, "the constraint and its date — the same two cells any constraint edit sends");
    const touched = new Set(cells.map((op) => op.rowId));
    assert.deepEqual([...touched], [take.rowId], "only the accepted row's cells were sent");
    const byColumn = Object.fromEntries(cells.map((op) => [op.columnId, op.value]));
    assert.equal(byColumn[w.col.constraint], "startNoEarlierThan");
    assert.equal(byColumn[w.col.constraintDate], take.after.start);
  } finally {
    w.detach();
  }
});

test("⛔ applying levelling inside a scenario sends the room NOTHING", async () => {
  const w = wired();
  try {
    store().editScenario(SCN);
    const before = w.socket.batches().length;
    const p = (await conductor.dispatch("schedule.levelPropose", { withinFloatOnly: false })) as { ok: true; result: Proposal };
    const r = await conductor.dispatch(
      "schedule.levelApply",
      { withinFloatOnly: false, accept: p.result.moves.map((m) => m.rowId), basis: p.result.basis },
      CONSENT,
    );
    assert.equal(r.ok, true);
    assert.equal((r as { result: { applied: boolean } }).result.applied, true, "fixture: the moves were applied, to the scenario");
    store().stopEditingScenario();
    assert.deepEqual(w.socket.batches().slice(before), [], "a what-if reached the room");
  } finally {
    w.detach();
  }
});
