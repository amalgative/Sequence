import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { siblingPath } from "../model/siblingRepo";

import { fetchServerInfo } from "./serverInfo";
import { SheetTransport, type SocketLike } from "./transport";
import { PRODUCT_SCHEMA_VERSION } from "./protocol";
import { MOODBOARD_SYNC_RESOURCE_ID } from "../model/moodboard";
import type { Conflict } from "./client";
import type { SheetOp } from "../model/wire";
import type { CommentOp } from "../model/commentWire";

async function waitFor(cond: () => boolean, label: string, timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for: ${label}`);
    }
    await new Promise((r) => setTimeout(r, 15));
  }
}

function nodeWebSocketLike(url: string): SocketLike {
  const ws = new WebSocket(url);
  const sock: SocketLike = {
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
    send: (data) => ws.send(data),
    close: () => {
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    },
  };
  ws.addEventListener("open", () => sock.onopen?.());
  ws.addEventListener("close", (ev) => sock.onclose?.({ code: ev.code, reason: ev.reason }));
  ws.addEventListener("error", (ev) => sock.onerror?.(ev));
  ws.addEventListener("message", (ev) => sock.onmessage?.({ data: ev.data }));
  return sock;
}

test("live two-peer sync parity against real Server: presence, cells, LWW conflict+restore, offline replay, @mentions, sheetHistory, scenario relay", async (t) => {
  const serverEntry = siblingPath("Server/apps/self-hosted/src/server.ts");
  const configEntry = siblingPath("Server/apps/self-hosted/src/config.ts");
  if (!existsSync(serverEntry) || !existsSync(configEntry)) {
    t.skip(`Sibling Server checkout not present at ${serverEntry}`);
    return;
  }

  let serverMod: { startSelfHostedServer: (cfg: unknown, ext?: unknown) => Promise<{ port: number; createRoomCode: (room: string) => string; close: () => Promise<void> }> };
  let configMod: { loadConfig: (env: Record<string, string>) => unknown };
  try {
    serverMod = (await import(pathToFileURL(serverEntry).href)) as typeof serverMod;
    configMod = (await import(pathToFileURL(configEntry).href)) as typeof configMod;
  } catch (err) {
    t.skip(`Sibling server import skipped: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }

  const dataDir = mkdtempSync(join(process.cwd(), "node_modules", ".sequence-live-parity-"));
  let handle: Awaited<ReturnType<typeof serverMod.startSelfHostedServer>> | null = null;
  let alice: SheetTransport | null = null;
  let bob: SheetTransport | null = null;

  try {
    const cfg = configMod.loadConfig({
      AMED_SERVER_HOST: "127.0.0.1",
      AMED_SERVER_PORT: "0",
      AMED_DATA_DIR: dataDir,
      AMED_DEV: "1",
      AMED_ADMIN_TOKEN: "seq-parity-admin",
      AMED_JOIN_CODE: "",
      AMED_WORKSPACE_ID: "seq-parity-ws",
    });
    handle = await serverMod.startSelfHostedServer(cfg, {
      extraCapabilities: { cloud: { hubNotifications: true } },
    });

    const httpBase = `http://127.0.0.1:${handle.port}`;
    const wsUrl = `ws://127.0.0.1:${handle.port}`;

    // 1. Handshake capability discovery
    const info = await fetchServerInfo(httpBase);
    assert.equal("ok" in info && info.ok, true);
    if ("ok" in info) {
      assert.equal(info.info.schemas?.sequence, PRODUCT_SCHEMA_VERSION);
      assert.equal(typeof info.info.services?.record, "boolean");
    }

    const recordOpenRes = await fetch(`${httpBase}/open/resource?kind=record_job&id=job-1`);
    assert.equal(recordOpenRes.status, 200);
    assert.match(await recordOpenRes.text(), /amalgative-record:\/\/open/);

    const recordWsOpenRes = await fetch(`${httpBase}/open/resource?kind=record_workspace&id=ws-1`);
    assert.equal(recordWsOpenRes.status, 200);
    assert.match(await recordWsOpenRes.text(), /amalgative-record:\/\/open/);

    const portalLinksRes = await fetch(`${httpBase}/admin/record-portal-links`, {
      headers: { authorization: "Bearer seq-parity-admin" },
    });
    assert.equal(portalLinksRes.status, 200);
    const portalLinksBody = (await portalLinksRes.json()) as unknown;
    assert.ok(portalLinksBody && typeof portalLinksBody === "object");

    const room = "project:live-parity";
    const sheetId = "seq-parity-ws";
    const permRes = await fetch(`${httpBase}/admin/permissions`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer seq-parity-admin",
      },
      body: JSON.stringify({
        workspaceId: sheetId,
        assignments: [
          { id: "p_alice", principal: { kind: "user", id: "alice@example.com" }, role: "owner", scope: "workspace", objectId: "" },
          { id: "p_bob", principal: { kind: "user", id: "bob@example.com" }, role: "editor", scope: "workspace", objectId: "" },
        ],
        groups: [],
        dynamicViews: [
          {
            id: "dyn_sub",
            name: "Subcontractor View",
            rows: { combinator: "and", conditions: [{ columnId: "col_contractor", op: "equals", value: "Acme Steel" }] },
            columnIds: ["col_task", "col_contractor"],
            editableColumnIds: ["col_task"],
            principals: [{ kind: "user", id: "subcontractor@example.com" }],
          },
        ],
      }),
    });
    assert.equal(permRes.status, 200);

    const roomCode = handle.createRoomCode(room);

    const aliceCells = new Map<string, unknown>();
    const bobCells = new Map<string, unknown>();
    const bobMoodboards: unknown[] = [];
    const carolMoodboards: unknown[] = [];
    const aliceScenarios: SheetOp[] = [];
    const bobScenarios: SheetOp[] = [];
    const bobComments: CommentOp[] = [];
    const bobConflicts: Conflict[] = [];
    let alicePeers = 0;
    let bobPeers = 0;
    let historyResult: { sheetId: string; entries: unknown[]; total: number; hasMore?: boolean } | null = null;

    alice = new SheetTransport({
      url: wsUrl,
      room,
      clientId: "cli_parity_alice",
      token: roomCode,
      identity: "alice@example.com",
      author: "alice@example.com",
      name: "Alice",
      color: "#2e7d32",
      connect: nodeWebSocketLike,
      apply: (op) => {
        if (op.kind === "cell") aliceCells.set(`${op.rowId}:${op.columnId}`, op.value);
        if (op.kind === "scenario") aliceScenarios.push(op);
      },
      onPeers: (ps) => {
        alicePeers = ps.length;
      },
      onHistory: (sId, entries, total, hasMore) => {
        historyResult = { sheetId: sId, entries, total, hasMore };
      },
      onRefused: (r) => {
        throw new Error(`Alice refused: ${JSON.stringify(r)}`);
      },
      onCommentRefused: (r) => {
        throw new Error(`Alice comment refused: ${JSON.stringify(r)}`);
      },
    });

    bob = new SheetTransport({
      url: wsUrl,
      room,
      clientId: "cli_parity_bob",
      token: roomCode,
      identity: "bob@example.com",
      author: "bob@example.com",
      name: "Bob",
      color: "#1565c0",
      connect: nodeWebSocketLike,
      apply: (op) => {
        if (op.kind === "cell") bobCells.set(`${op.rowId}:${op.columnId}`, op.value);
        if (op.kind === "scenario") bobScenarios.push(op);
        if (op.kind === "resourceCalendar" && op.resourceId === MOODBOARD_SYNC_RESOURCE_ID) {
          bobMoodboards.push(op.value);
        }
      },
      applyComment: (op) => bobComments.push(op),
      onPeers: (ps) => {
        bobPeers = ps.length;
      },
      onConflicts: (cs) => {
        bobConflicts.length = 0;
        bobConflicts.push(...cs);
      },
      onRefused: (r) => {
        throw new Error(`Bob refused: ${JSON.stringify(r)}`);
      },
      onCommentRefused: (r) => {
        throw new Error(`Bob comment refused: ${JSON.stringify(r)}`);
      },
    });

    alice.declareDerivedColumns(sheetId, []);
    bob.declareDerivedColumns(sheetId, []);
    alice.open();
    bob.open();

    // 2. Live mutual presence
    await waitFor(() => alicePeers === 1 && bobPeers === 1, "two live peers see each other", 15_000);

    // 3. Disjoint live cell convergence
    alice.client.localRow({ kind: "row", sheetId, rowId: "row_p1", parentId: null, order: "a0" });
    alice.client.localCell(sheetId, "row_p1", "col_task", "Pour Slab");
    bob.client.localCell(sheetId, "row_p1", "col_notes", "Inspector confirmed");
    await waitFor(
      () => bobCells.get("row_p1:col_task") === "Pour Slab" && aliceCells.get("row_p1:col_notes") === "Inspector confirmed",
      "disjoint cell convergence across real server",
    );

    // 4. Same-cell race -> LWW conflict on Bob + 1-click restore convergence
    bob.client.localCell(sheetId, "row_p1", "col_task", "Pour Slab (Bob Draft)");
    await waitFor(() => aliceCells.get("row_p1:col_task") === "Pour Slab (Bob Draft)", "Alice sees Bob write before race");
    alice.client.localCell(sheetId, "row_p1", "col_task", "Pour Slab (Alice Final)");
    await waitFor(() => bobConflicts.length > 0 && bobCells.get("row_p1:col_task") === "Pour Slab (Alice Final)", "Bob records conflict");
    assert.equal(bobConflicts[0]!.mine, "Pour Slab (Bob Draft)");
    assert.equal(bobConflicts[0]!.theirs, "Pour Slab (Alice Final)");

    // Restore Bob's value cleanly
    bob.client.restore(bobConflicts[0]!);
    await waitFor(() => aliceCells.get("row_p1:col_task") === "Pour Slab (Bob Draft)", "conflict restore syncs back to Alice");

    // 5. Offline queue & reconnect replay (wait for server to observe Bob's disconnect cleanly first)
    bob.close();
    await waitFor(() => alicePeers === 0, "server observes Bob disconnect", 5_000);
    bob.client.localCell(sheetId, "row_p1", "col_offline", "Entered while offline");
    assert.ok(bob.pendingCount >= 1);
    bob.open();
    await waitFor(
      () =>
        aliceCells.get("row_p1:col_offline") === "Entered while offline" &&
        alicePeers === 1 &&
        bobPeers === 1,
      "reconnected outbox replays to Alice and presence restores",
      15_000,
    );

    // 6. @mention comment fanout & durable SQLite sheetHistory query
    alice.comments.local({
      kind: "post",
      commentId: "cmt_parity_1",
      rowId: "row_p1",
      parentId: null,
      author: "alice@example.com",
      at: Date.now(),
      body: "Ready for @bob@example.com review",
    });
    await waitFor(
      () => bobComments.some((c) => c.kind === "post" && c.commentId === "cmt_parity_1"),
      "@mention comment fans out",
    );

    alice.requestHistory(sheetId, 20);
    await waitFor(() => historyResult !== null && historyResult.entries.length > 0, "server returns SQLite sheetHistory");
    assert.equal(historyResult!.sheetId, sheetId);

    // 7. Shared scenario relay (share + unshare)
    alice.client.localScenario(sheetId, "scn_parity_1", 0, {
      id: "scn_parity_1",
      name: "Accelerated Concrete",
      sharedBy: "alice@example.com",
      createdAt: Date.now(),
    });
    await waitFor(
      () => bobScenarios.some((s) => s.kind === "scenario" && s.scenarioId === "scn_parity_1" && s.value !== null),
      "shared scenario relays to peer",
    );

    alice.client.localScenario(sheetId, "scn_parity_1", 0, null);
    await waitFor(
      () => bobScenarios.some((s) => s.kind === "scenario" && s.scenarioId === "scn_parity_1" && s.value === null),
      "unshared scenario tombstone relays to peer",
    );

    // 8. Live Mood Board layout sync + late-joiner welcome snapshot hydration
    alice.client.localResourceCalendar(sheetId, MOODBOARD_SYNC_RESOURCE_ID, {
      background: "cork",
      snapToGrid: true,
      cards: {
        row_p1: { x: 240, y: 128, w: 240, h: 220, z: 2, frame: "polaroid", pinned: true },
      },
      frames: [],
      swatches: [{ id: "mbSwatch_parity", label: "Sage", hex: "#2E7D32", x: 32, y: 48 }],
      connectors: [],
    });
    await waitFor(() => bobMoodboards.length > 0, "live Mood Board op relays from Alice to Bob");
    const bobMb = bobMoodboards[bobMoodboards.length - 1] as {
      background: string;
      cards: Record<string, { x: number; pinned?: boolean }>;
    };
    assert.equal(bobMb.background, "cork");
    assert.equal(bobMb.cards.row_p1!.x, 240);
    assert.equal(bobMb.cards.row_p1!.pinned, true);

    const carol = new SheetTransport({
      url: wsUrl,
      room,
      clientId: "cli_parity_carol",
      token: roomCode,
      identity: "alice@example.com",
      author: "alice@example.com",
      name: "Carol",
      color: "#6a1b9a",
      connect: nodeWebSocketLike,
      apply: (op) => {
        if (op.kind === "resourceCalendar" && op.resourceId === MOODBOARD_SYNC_RESOURCE_ID) {
          carolMoodboards.push(op.value);
        }
      },
    });
    try {
      carol.open();
      await waitFor(() => carolMoodboards.length > 0, "late joiner Carol receives Mood Board in welcome snapshot");
      const carolMb = carolMoodboards[0] as { background: string; swatches: { hex: string }[] };
      assert.equal(carolMb.background, "cork");
      assert.equal(carolMb.swatches[0]!.hex, "#2E7D32");
    } finally {
      carol.close();
    }

    // 9. Dynamic View per-reader row/column narrowing & write enforcement (ROADMAP 4.7, 4.12)
    alice.client.localColumn(sheetId, "col_contractor", { title: "Contractor", type: "text" }, "col_task");
    alice.client.localCell(sheetId, "row_p1", "col_contractor", "Acme Steel");
    alice.client.localRow({ kind: "row", sheetId, rowId: "row_secret", parentId: null, order: "a1" });
    alice.client.localCell(sheetId, "row_secret", "col_task", "Confidential Bid");
    alice.client.localCell(sheetId, "row_secret", "col_contractor", "Internal Only");
    alice.client.localCell(sheetId, "row_secret", "col_notes", "Executive margin");
    await waitFor(() => bobCells.get("row_secret:col_notes") === "Executive margin", "Alice rows committed before dynamic peer joins");

    const subCells = new Map<string, unknown>();
    const subRefused: SheetOp[] = [];
    let subPeers = -1;
    const sub = new SheetTransport({
      url: wsUrl,
      room,
      clientId: "cli_parity_sub",
      token: roomCode,
      identity: "subcontractor@example.com",
      author: "subcontractor@example.com",
      name: "Subcontractor",
      color: "#ef6c00",
      connect: nodeWebSocketLike,
      apply: (op) => {
        if (op.kind === "cell") subCells.set(`${op.rowId}:${op.columnId}`, op.value);
      },
      onHydrate: (_sId, snap) => {
        for (const op of snap.cells as SheetOp[]) {
          if (op.kind === "cell") subCells.set(`${op.rowId}:${op.columnId}`, op.value);
        }
      },
      onPeers: (ps) => {
        subPeers = ps.length;
      },
      onRefused: (list) => {
        for (const r of list) subRefused.push(r.op);
      },
    });
    try {
      sub.declareDerivedColumns(sheetId, []);
      sub.open();
      await waitFor(() => subCells.get("row_p1:col_contractor") === "Acme Steel", "subcontractor receives matching Dynamic View row");
      assert.equal(subCells.has("row_p1:col_notes"), false, "non-view column is omitted from welcome snapshot");
      assert.equal(subCells.has("row_secret:col_task"), false, "non-matching row is omitted from welcome snapshot");
      assert.equal(subPeers, 0, "dynamic view recipient sees no room roster");

      // Live narrowing: permitted row streams, hidden row stays excluded
      alice.client.localCell(sheetId, "row_p1", "col_task", "Pour Slab (Live)");
      alice.client.localCell(sheetId, "row_secret", "col_task", "Secret Update");
      await waitFor(() => subCells.get("row_p1:col_task") === "Pour Slab (Live)", "live update on permitted row arrives");
      assert.equal(subCells.has("row_secret:col_task"), false, "live update on excluded row does not leak");

      // Write narrowing: editing non-editable column is refused, editable column commits
      sub.client.localCell(sheetId, "row_p1", "col_contractor", "Tampered");
      await waitFor(() => subRefused.some((op) => op.kind === "cell" && op.columnId === "col_contractor"), "write outside editableColumnIds refused");
      sub.client.localCell(sheetId, "row_p1", "col_task", "Pour Slab (Sub Confirmed)");
      await waitFor(() => aliceCells.get("row_p1:col_task") === "Pour Slab (Sub Confirmed)", "write inside editableColumnIds reaches peers");
    } finally {
      sub.close();
    }

    // 10. Published Read-Only Links lifecycle: mint, fetch, inspect list, revoke (ROADMAP 4.13)
    const pdfPayload = "%PDF-1.4\n% Published Schedule v0.9.13\n";
    const mintRes = await fetch(`${httpBase}/admin/links`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer seq-parity-admin",
      },
      body: JSON.stringify({
        capability: "viewSheet",
        targetId: sheetId,
        createdBy: "alice@example.com",
        contentType: "application/pdf",
        filename: "schedule-parity.pdf",
        bytesBase64: Buffer.from(pdfPayload, "utf8").toString("base64"),
      }),
    });
    assert.equal(mintRes.status, 201);
    const minted = (await mintRes.json()) as { id: string; path: string };
    assert.ok(minted.path.startsWith("/p/"));

    const pubGet = await fetch(`${httpBase}${minted.path}`);
    assert.equal(pubGet.status, 200);
    assert.match(await pubGet.text(), /Published Schedule v0\.9\.13/);

    const revokeRes = await fetch(`${httpBase}/admin/links/revoke`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer seq-parity-admin",
      },
      body: JSON.stringify({ id: minted.id }),
    });
    assert.equal(revokeRes.status, 200);

    const revokedGet = await fetch(`${httpBase}${minted.path}`);
    assert.ok(revokedGet.status >= 400, `expected revoked published link >= 400, got ${revokedGet.status}`);
  } finally {
    alice?.close();
    bob?.close();
    await handle?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
