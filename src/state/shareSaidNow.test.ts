/**
 * The Scenarios panel's status line after the room refuses a share (0.6.6) — `shareSaidNow`.
 *
 * Share answers at once ("“Recovery” is shared with the room") and the room answers later. A refusal
 * (`not-sharer`: a colleague shares the same id; `role`: this person may not) takes the scenario out
 * of `scenarioShares` and the badge goes — but the line went on saying it was shared until the next
 * action. It now says the refusal, in the refused-changes notice's own words.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { shareSaidNow, refusalWords } from "./offlineChanges";
import { useCollabStore } from "./collabStore";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "../conductor/actions";
import { describe } from "../ui/resultSentence";
import { appendRow, createScheduleSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import type { SocketLike } from "../sync/transport";
import type { Row, RowId, Sheet } from "../model";
import type { ScenarioOp, SheetOp } from "../model/wire";

const SCN = "scn_saidnow000000000000000001";
const RECOVERY = { scenarioId: SCN, name: "Recovery" };
const header = (scenarioId = SCN, value: Record<string, unknown> | null = { name: "Recovery" }): ScenarioOp =>
  ({ kind: "scenario", sheetId: "sht_x", scenarioId, part: 0, value, ts: 1, author: "me#a1b2c3d4" }) as ScenarioOp;

test("still shared: nothing to correct — the share's own words stand", () => {
  assert.equal(shareSaidNow(RECOVERY, { [SCN]: 1 }, [{ op: header(), reason: "not-sharer" }]), null, "an older refusal, kept until dismissed, is not why it is shared now");
});

test("⛔ refused `not-sharer`: the line says it is NOT shared, why, in the notice's words — and as an error", () => {
  const now = shareSaidNow(RECOVERY, {}, [{ op: header(), reason: "not-sharer" }]);
  assert.ok(now, "the line went on claiming it was shared");
  assert.equal(now.error, true);
  assert.equal(now.text, `“Recovery” is not shared with the room — the server refused it: ${refusalWords("not-sharer")}.`);
});

test("⛔ the LAST refusal of that scenario's share is the one said — not an older one, nor another scenario's, nor an unshare's or a row part's", () => {
  const now = shareSaidNow(RECOVERY, {}, [
    { op: header(), reason: "role" },
    { op: header(), reason: "not-sharer" },
    { op: header("scn_another00000000000000001"), reason: "too-large" },
    { op: header(SCN, null), reason: "server:x" },
    { op: { ...header(), part: 2, value: { rev: "r", rows: [] } } as ScenarioOp, reason: "too-large" },
  ]);
  assert.ok(now);
  assert.match(now.text, new RegExp(refusalWords("not-sharer").slice(0, 40)));
  assert.doesNotMatch(now.text, /larger than|your role|server returned/);
});

test("no longer shared, and nothing refused it: said plainly, not as an error", () => {
  assert.deepEqual(shareSaidNow(RECOVERY, {}, [{ op: header("scn_another00000000000000001"), reason: "not-sharer" }]), {
    text: "“Recovery” is no longer shared with the room.",
    error: false,
  });
});

// ── End to end: the action's own answer, the room's refusal, the store's state ─────────────────────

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
}

test("⛔ Share, then the room refuses it `not-sharer`: what the panel's line is built from now says refused", async () => {
  const SHEET = "sht_saidnow";
  const base = createScheduleSheet();
  const name = base.columns[0]!.id as string;
  const rows: Row[] = [];
  rows.push(appendRow(rows, { [name]: "Dig" }));
  const sheet: Sheet = { ...base, id: SHEET as unknown as Sheet["id"], rows: rows.map((r) => ({ ...r, id: "row_saidnow0000000000000001" as RowId })) };
  useSheetStore.getState().stopEditingScenario();
  useSheetStore.getState().setSheet({ ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-21T00:00:00Z" })] });
  useSheetStore.getState().clearRoomScenarios();
  const socket = new FakeSocket();
  useCollabStore.getState().connect({
    store: useSheetStore,
    url: "ws://x",
    room: "project:p1",
    sheetId: SHEET,
    token: "",
    author: "me@example.test#a1b2c3d4",
    clientId: "ME",
    identity: "me@example.test",
    name: "Me",
    color: "#f00",
    connect: () => socket,
  });
  socket.onopen?.();
  try {
    const r = await conductor.dispatch("schedule.scenario.share", { scenarioId: SCN });
    assert.ok(r.ok);
    const result = r.result as { shared: boolean; scenario: { id: string; name: string } };
    const d = describe("schedule.scenario.share", result);
    assert.ok(d && "text" in d && /is shared with the room/.test(d.text), "the control: Share said it was shared");
    const shared = { scenarioId: result.scenario.id, name: result.scenario.name };
    assert.equal(shareSaidNow(shared, useSheetStore.getState().scenarioShares, useCollabStore.getState().refusals), null, "shared, and the line stands");

    await new Promise((res) => setTimeout(res, 400));
    const sent = socket.sent.filter((m) => m.t === "sheetOp").flatMap((m) => m.ops as SheetOp[]);
    const head = sent.find((op): op is ScenarioOp => op.kind === "scenario" && op.part === 0 && op.value !== null);
    assert.ok(head, "the header went out");
    socket.onmessage?.({ data: JSON.stringify({ t: "sheetRefused", refused: [{ op: head, reason: "not-sharer" }] }) });

    assert.equal(SCN in useSheetStore.getState().scenarioShares, false, "the control: the refusal unshared it");
    const now = shareSaidNow(shared, useSheetStore.getState().scenarioShares, useCollabStore.getState().refusals);
    assert.ok(now);
    assert.equal(now.error, true);
    assert.match(now.text, /^“Recovery” is not shared with the room — the server refused it: a colleague already shares a scenario with the same id/);
  } finally {
    useCollabStore.getState().disconnect();
  }
});
