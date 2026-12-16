import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { fetchServerInfo } from "./serverInfo";
import { SheetTransport, type ConnectionState, type SocketLike } from "./transport";
import { CLIENT_PRODUCT, PRODUCT_SCHEMA_VERSION } from "./protocol";
import { mentionsIn } from "../model/comment";
import type { CommentOp } from "../model/commentWire";
import type { SheetOp } from "../model/wire";
import type { Conflict } from "./client";
import { useCommentsStore } from "../state/commentsStore";
import { useNotificationsStore } from "../state/notificationsStore";
import { useSettingsStore } from "../state/settingsStore";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

async function waitFor(cond: () => boolean, label: string, timeoutMs = 5000): Promise<void> {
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

function encodeWsFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  if (len < 126) {
    const out = Buffer.allocUnsafe(2 + len);
    out[0] = 0x80 | opcode;
    out[1] = len;
    payload.copy(out, 2);
    return out;
  }
  const out = Buffer.allocUnsafe(4 + len);
  out[0] = 0x80 | opcode;
  out[1] = 126;
  out.writeUInt16BE(len, 2);
  payload.copy(out, 4);
  return out;
}

interface LoopbackPeer {
  socket: Duplex;
  clientId: string;
  sendJson: (frame: unknown) => void;
  closeWith: (code: number, reason: string) => void;
}

/**
 * Minimal RFC 6455 WS + HTTP loopback server implementing Sequence's handshake,
 * sheet/comment fanout, dynamic-view narrowing, sheetHistoryReq, and 1001 shutdown.
 */
function createRfc6455LoopbackServer() {
  const peers = new Set<LoopbackPeer>();
  const hellos: Record<string, unknown>[] = [];
  const members: { clientId: string; presence: Record<string, unknown> }[] = [];
  let clock = 10;
  let narrowedWelcomeSheet: Record<string, unknown> | null = null;
  let historyReply: { sheetId: string; entries: unknown[]; total: number; hasMore: boolean } | null = null;
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.url === "/info") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          name: "Amalgative Server",
          version: "0.2.5",
          rooms: 1,
          schemas: { sequence: PRODUCT_SCHEMA_VERSION },
          capabilities: {
            cloud: {
              hubNotifications: true,
              blobOffload: { enabled: true },
            },
          },
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  server.on("upgrade", (req: IncomingMessage, socket: Duplex) => {
    const key = req.headers["sec-websocket-key"];
    if (typeof key !== "string") {
      socket.destroy();
      return;
    }
    const accept = createHash("sha1").update(key + WS_GUID).digest("base64");
    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${accept}`,
        "",
        "",
      ].join("\r\n"),
    );

    const peer: LoopbackPeer = {
      socket,
      clientId: "",
      sendJson: (frame) => {
        if (!socket.destroyed) socket.write(encodeWsFrame(0x1, Buffer.from(JSON.stringify(frame), "utf8")));
      },
      closeWith: (code, reason) => {
        if (socket.destroyed) return;
        const reasonBuf = Buffer.from(reason, "utf8");
        const buf = Buffer.allocUnsafe(2 + reasonBuf.length);
        buf.writeUInt16BE(code, 0);
        reasonBuf.copy(buf, 2);
        socket.write(encodeWsFrame(0x8, buf));
        socket.end();
      },
    };
    peers.add(peer);

    let buf = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const b0 = buf[0]!;
        const b1 = buf[1]!;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f;
        let offset = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          offset = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          offset = 10;
        }
        const maskBytes = masked ? 4 : 0;
        if (buf.length < offset + maskBytes + len) return;
        const mask = masked ? buf.subarray(offset, offset + 4) : null;
        const rawPayload = Buffer.from(buf.subarray(offset + maskBytes, offset + maskBytes + len));
        buf = buf.subarray(offset + maskBytes + len);
        if (mask) {
          for (let i = 0; i < rawPayload.length; i++) rawPayload[i]! ^= mask[i % 4]!;
        }
        if (opcode === 0x8) {
          socket.end();
          return;
        }
        if (opcode === 0x9) {
          socket.write(encodeWsFrame(0xa, rawPayload));
          continue;
        }
        if (opcode !== 0x1) continue;
        const msg = JSON.parse(rawPayload.toString("utf8")) as Record<string, unknown>;
        handleClientFrame(peer, msg);
      }
    });

    socket.on("close", () => {
      peers.delete(peer);
      if (peer.clientId) {
        const idx = members.findIndex((m) => m.clientId === peer.clientId);
        if (idx >= 0) members.splice(idx, 1);
      }
    });
  });

  function handleClientFrame(peer: LoopbackPeer, msg: Record<string, unknown>) {
    switch (msg.t) {
      case "hello": {
        hellos.push(msg);
        peer.clientId = String(msg.clientId ?? "");
        const presence = (msg.presence ?? { name: peer.clientId, color: "#00aa66" }) as Record<string, unknown>;
        if (!members.some((m) => m.clientId === peer.clientId)) {
          members.push({ clientId: peer.clientId, presence });
        }
        peer.sendJson({
          t: "welcome",
          clientId: peer.clientId,
          clock,
          members: [...members],
          snapshot: {
            room: String(msg.room ?? ""),
            clock,
            ...(narrowedWelcomeSheet ? { sheet: narrowedWelcomeSheet } : {}),
          },
        });
        for (const p of peers) {
          if (p !== peer) p.sendJson({ t: "presence", members: [...members] });
        }
        break;
      }
      case "ping":
        peer.sendJson({ t: "pong" });
        break;
      case "presence": {
        const entry = members.find((m) => m.clientId === peer.clientId);
        if (entry && msg.presence && typeof msg.presence === "object") {
          entry.presence = msg.presence as Record<string, unknown>;
        }
        for (const p of peers) p.sendJson({ t: "presence", members: [...members] });
        break;
      }
      case "sheetOp": {
        clock += 1;
        for (const p of peers) {
          if (p !== peer) p.sendJson({ t: "sheetOp", ops: msg.ops, from: peer.clientId, clock });
        }
        break;
      }
      case "commentOp": {
        clock += 1;
        for (const p of peers) {
          if (p !== peer) p.sendJson({ t: "commentOp", ops: msg.ops, from: peer.clientId, clock });
        }
        break;
      }
      case "sheetHistoryReq": {
        const sheetId = String(msg.sheetId ?? "");
        const payload = historyReply ?? { sheetId, entries: [], total: 0, hasMore: false };
        peer.sendJson({ t: "sheetHistory", ...payload, sheetId });
        break;
      }
    }
  }

  return {
    peers,
    hellos,
    setNarrowedWelcomeSheet(sheet: Record<string, unknown>) {
      narrowedWelcomeSheet = sheet;
    },
    setHistoryReply(reply: { sheetId: string; entries: unknown[]; total: number; hasMore: boolean }) {
      historyReply = reply;
    },
    async start(): Promise<number> {
      await new Promise<void>((resolveStart) => server.listen(0, "127.0.0.1", resolveStart));
      const addr = server.address();
      if (!addr || typeof addr === "string") throw new Error("Failed to bind loopback server");
      return addr.port;
    },
    shutdownGracefully(): void {
      for (const p of [...peers]) p.closeWith(1001, "server_shutdown");
    },
    async stop(): Promise<void> {
      for (const p of [...peers]) {
        try {
          p.socket.destroy();
        } catch {
          /* ignore */
        }
      }
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    },
  };
}

test("real TCP HTTP + RFC 6455 WS loopback: /info capabilities.cloud, hello, presence, LWW, narrowing, history, comments, and 1001 reconnect", async () => {
  const srv = createRfc6455LoopbackServer();
  const port = await srv.start();
  const httpBase = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;

  const aliceOps: SheetOp[] = [];
  const bobOps: SheetOp[] = [];
  const bobComments: CommentOp[] = [];
  const bobHydrated: { sheetId: string; rows: unknown[]; cells: unknown[]; derivedColumnIds: string[] }[] = [];
  const bobHistory: { sheetId: string; entries: unknown[]; total: number; hasMore?: boolean }[] = [];
  let alicePeersCount = 0;
  const aliceStates: ConnectionState[] = [];

  srv.setNarrowedWelcomeSheet({
    sht_1: {
      rows: [{ id: "row_visible" }],
      cells: [{ rowId: "row_visible", columnId: "col_name", value: "Filtered Scope" }],
      derivedColumnIds: ["col_start"],
    },
  });
  srv.setHistoryReply({
    sheetId: "sht_1",
    entries: [
      { id: "hst_1", sheetId: "sht_1", at: 1700000000000, author: "alice", kind: "cell", rowId: "row_visible", columnId: "col_name", before: "Old", after: "Filtered Scope" },
    ],
    total: 4,
    hasMore: true,
  });

  const alice = new SheetTransport({
    url: wsUrl,
    room: "project:loopback",
    clientId: "cli_alice",
    token: "room_tok_1",
    identity: "alice@example.com",
    author: "alice@example.com",
    name: "Alice",
    color: "#1f77b4",
    backoffMs: 25,
    maxBackoffMs: 50,
    connect: nodeWebSocketLike,
    apply: (op) => aliceOps.push(op),
    onPeers: (ps) => {
      alicePeersCount = ps.length;
    },
    onState: (s) => aliceStates.push(s),
  });

  const bob = new SheetTransport({
    url: wsUrl,
    room: "project:loopback",
    clientId: "cli_bob",
    token: "room_tok_1",
    identity: "alex",
    author: "alex",
    name: "Alex",
    color: "#2ca02c",
    backoffMs: 25,
    maxBackoffMs: 50,
    connect: nodeWebSocketLike,
    apply: (op) => bobOps.push(op),
    applyComment: (op) => bobComments.push(op),
    onHydrate: (sheetId, state) => bobHydrated.push({ sheetId, ...state }),
    onHistory: (sheetId, entries, total, hasMore) => bobHistory.push({ sheetId, entries, total, hasMore }),
  });

  try {
    // 1. Real HTTP GET /info with v0.2.5 additive capabilities.cloud
    const infoRes = await fetchServerInfo(httpBase);
    assert.equal("ok" in infoRes && infoRes.ok, true);
    if ("ok" in infoRes) {
      assert.equal(infoRes.info.version, "0.2.5");
      assert.equal(infoRes.info.capabilities?.cloud?.hubNotifications, true);
    }

    // 2. Connect both clients over real TCP WebSockets & verify hello + narrowed welcome + presence
    alice.declareDerivedColumns("sht_1", ["col_start"]);
    alice.open();
    bob.declareDerivedColumns("sht_1", ["col_start"]);
    bob.open();

    await waitFor(
      () => srv.hellos.length >= 2 && alicePeersCount === 1 && bobHydrated.length === 1,
      "both handshakes, presence, and narrowed welcome",
    );
    assert.equal(srv.hellos[0]!.product, CLIENT_PRODUCT);
    assert.equal(srv.hellos[0]!.productSchemaVersion, PRODUCT_SCHEMA_VERSION);
    assert.equal(bobHydrated[0]!.rows.length, 1);
    assert.deepEqual(bobHydrated[0]!.derivedColumnIds, ["col_start"]);

    // 3. LWW cell op + clean @mention commentOp over real TCP WS frames
    alice.client.localRow({
      kind: "row",
      sheetId: "sht_1",
      rowId: "row_1",
      parentId: null,
      order: "a0",
    });
    alice.client.localCell("sht_1", "row_1", "col_name", "Foundation");
    alice.comments.local({
      kind: "post",
      commentId: "cmt_tcp_1",
      rowId: "row_1",
      parentId: null,
      author: "alice@example.com",
      at: 1700000005000,
      body: "Ping @alex and @alice@example.com on pour window",
    });

    await waitFor(
      () => bobOps.some((o) => o.kind === "cell" && o.value === "Foundation") && bobComments.length === 1,
      "LWW cell and commentOp fanout to Bob",
    );
    const receivedComment = bobComments[0]!;
    assert.equal(receivedComment.kind, "post");
    if (receivedComment.kind === "post") {
      assert.deepEqual(mentionsIn(receivedComment.body), ["alex", "alice@example.com"]);
    }

    // 4. Paginated sheetHistoryReq / sheetHistory round-trip
    bob.requestHistory("sht_1", 10, 50);
    await waitFor(() => bobHistory.length === 1, "sheetHistory reply");
    assert.equal(bobHistory[0]!.total, 4);
    assert.equal(bobHistory[0]!.hasMore, true);
    assert.equal(bobHistory[0]!.entries.length, 1);

    // 5. Graceful close 1001 "server_shutdown" triggers offline -> prompt backoff reconnect -> live
    aliceStates.length = 0;
    srv.shutdownGracefully();
    await waitFor(
      () => aliceStates.includes("offline") && alice.connectionState === "live" && srv.hellos.length >= 3,
      "1001 server_shutdown reconnect back to live",
    );
    assert.equal(aliceStates.includes("refused"), false);
  } finally {
    alice.close();
    bob.close();
    await srv.stop();
  }
});

test("live sibling Amalgative Server smoke check (skips cleanly if unavailable)", async (t) => {
  const serverEntry = resolve(process.cwd(), "../Amalgative Server/apps/self-hosted/src/server.ts");
  const configEntry = resolve(process.cwd(), "../Amalgative Server/apps/self-hosted/src/config.ts");
  if (!existsSync(serverEntry) || !existsSync(configEntry)) {
    t.skip("Sibling Amalgative Server checkout not present alongside workspace");
    return;
  }

  let serverMod: { startSelfHostedServer: (cfg: unknown, ext?: unknown) => Promise<{ url: string; port: number; createRoomCode: (r: string) => string; close: () => Promise<void> }> };
  let configMod: { loadConfig: (env: NodeJS.ProcessEnv) => Record<string, unknown> };
  try {
    serverMod = await import(pathToFileURL(serverEntry).href);
    configMod = await import(pathToFileURL(configEntry).href);
  } catch (err) {
    t.skip(`Sibling server import skipped: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }

  const dataDir = mkdtempSync(join(process.cwd(), "node_modules", ".sequence-live-srv-"));
  let handle: Awaited<ReturnType<typeof serverMod.startSelfHostedServer>> | null = null;
  let alice: SheetTransport | null = null;
  let bob: SheetTransport | null = null;

  try {
    const cfg = configMod.loadConfig({
      AMED_SERVER_HOST: "127.0.0.1",
      AMED_SERVER_PORT: "0",
      AMED_DATA_DIR: dataDir,
      AMED_DEV: "1",
      AMED_ADMIN_TOKEN: "seq-test-admin",
      AMED_JOIN_CODE: "",
      AMED_WORKSPACE_ID: "seq-integration",
    });
    handle = await serverMod.startSelfHostedServer(cfg, {
      extraCapabilities: { cloud: { hubNotifications: true } },
    });

    const httpBase = `http://127.0.0.1:${handle.port}`;
    const wsUrl = `ws://127.0.0.1:${handle.port}`;
    const info = await fetchServerInfo(httpBase);
    assert.equal("ok" in info && info.ok, true);
    if ("ok" in info) {
      assert.equal(info.info.capabilities?.cloud?.hubNotifications, true);
    }

    const room = "project:live-smoke";
    const sheetId = "seq-integration";
    const permRes = await fetch(`${httpBase}/admin/permissions`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer seq-test-admin",
      },
      body: JSON.stringify({
        workspaceId: sheetId,
        assignments: [
          { id: "a_alice", principal: { kind: "user", id: "alice@example.com" }, role: "owner", scope: "workspace", objectId: "" },
          { id: "a_alex", principal: { kind: "user", id: "alex" }, role: "editor", scope: "workspace", objectId: "" },
        ],
        groups: [],
        dynamicViews: [],
      }),
    });
    assert.equal(permRes.status, 200);

    const roomCode = handle.createRoomCode(room);
    const bobOps: SheetOp[] = [];
    const bobComments: CommentOp[] = [];
    let alicePeers = 0;
    let bobPeers = 0;

    alice = new SheetTransport({
      url: wsUrl,
      room,
      clientId: "cli_live_a",
      token: roomCode,
      identity: "alice@example.com",
      author: "alice@example.com",
      name: "Alice",
      color: "#1b7837",
      connect: nodeWebSocketLike,
      apply: () => {},
      onPeers: (ps) => {
        alicePeers = ps.length;
      },
    });
    bob = new SheetTransport({
      url: wsUrl,
      room,
      clientId: "cli_live_b",
      token: roomCode,
      identity: "alex",
      author: "alex",
      name: "Alex",
      color: "#2b83ba",
      connect: nodeWebSocketLike,
      apply: (op) => bobOps.push(op),
      applyComment: (op) => bobComments.push(op),
      onPeers: (ps) => {
        bobPeers = ps.length;
      },
    });

    alice.declareDerivedColumns(sheetId, ["col_start"]);
    alice.open();
    bob.declareDerivedColumns(sheetId, ["col_start"]);
    bob.open();

    await waitFor(
      () => alicePeers === 1 && bobPeers === 1,
      "live server peer discovery",
      15_000,
    );

    alice.client.localRow({
      kind: "row",
      sheetId,
      rowId: "row_live_1",
      parentId: null,
      order: "a0",
    });
    alice.client.localCell(sheetId, "row_live_1", "col_name", "Live Check");
    alice.comments.local({
      kind: "post",
      commentId: "cmt_live_1",
      rowId: "row_live_1",
      parentId: null,
      author: "alice@example.com",
      at: Date.now(),
      body: "Live verify @alex",
    });

    await waitFor(
      () => bobOps.some((o) => o.kind === "cell" && o.value === "Live Check") && bobComments.length === 1,
      "live server sheetOp + commentOp fanout",
      15_000,
    );
  } finally {
    alice?.close();
    bob?.close();
    await handle?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("multi-client loopback: concurrent disjoint cells converge, same-cell race raises conflict, and remote @mention files notification", async () => {
  const srv = createRfc6455LoopbackServer();
  const port = await srv.start();
  const wsUrl = `ws://127.0.0.1:${port}`;
  const sheetId = "sht_collab_e2e";

  const aliceCells = new Map<string, unknown>();
  const bobCells = new Map<string, unknown>();
  const aliceConflicts: Conflict[] = [];
  const bobConflicts: Conflict[] = [];

  useCommentsStore.getState().clear();
  useNotificationsStore.getState().clear();
  useSettingsStore.getState().update((s) => ({
    ...s,
    collab: { ...s.collab, identity: "bob@example.com" },
    notifications: { ...s.notifications, digest: "immediate", quietHours: false, hourlyCap: 20 },
  }));

  let alicePeers = 0;
  let bobPeers = 0;
  const alice = new SheetTransport({
    url: wsUrl,
    room: "project:multi-e2e",
    clientId: "cli_mc_a",
    token: "room_tok_1",
    identity: "alice@example.com",
    author: "alice@example.com",
    name: "Alice",
    color: "#1b7837",
    connect: nodeWebSocketLike,
    apply: (op) => {
      if (op.kind === "cell") aliceCells.set(`${op.rowId}:${op.columnId}`, op.value);
    },
    onPeers: (ps) => {
      alicePeers = ps.length;
    },
    onConflicts: (cs) => {
      aliceConflicts.length = 0;
      aliceConflicts.push(...cs);
    },
  });

  const bob = new SheetTransport({
    url: wsUrl,
    room: "project:multi-e2e",
    clientId: "cli_mc_b",
    token: "room_tok_1",
    identity: "bob@example.com",
    author: "bob@example.com",
    name: "Bob",
    color: "#2b83ba",
    connect: nodeWebSocketLike,
    apply: (op) => {
      if (op.kind === "cell") bobCells.set(`${op.rowId}:${op.columnId}`, op.value);
    },
    applyComment: (op) => useCommentsStore.getState().applyRemote(op),
    onPeers: (ps) => {
      bobPeers = ps.length;
    },
    onConflicts: (cs) => {
      bobConflicts.length = 0;
      bobConflicts.push(...cs);
    },
  });

  try {
    alice.declareDerivedColumns(sheetId, []);
    bob.declareDerivedColumns(sheetId, []);
    alice.open();
    bob.open();
    await waitFor(() => alicePeers === 1 && bobPeers === 1, "both clients see each other in presence");

    // Disjoint columns on row_mc converge without conflict
    alice.client.localRow({ kind: "row", sheetId, rowId: "row_mc", parentId: null, order: "a0" });
    alice.client.localCell(sheetId, "row_mc", "col_name", "Excavation");
    bob.client.localCell(sheetId, "row_mc", "col_notes", "Permit approved");
    await waitFor(
      () => bobCells.get("row_mc:col_name") === "Excavation" && aliceCells.get("row_mc:col_notes") === "Permit approved",
      "concurrent disjoint column edits converge",
    );
    assert.equal(aliceConflicts.length, 0);
    assert.equal(bobConflicts.length, 0);

    // Same-cell concurrent race over live WS raises a deterministic LWW conflict on the overwritten peer
    bob.client.localCell(sheetId, "row_mc", "col_name", "Bob initial");
    await waitFor(() => aliceCells.get("row_mc:col_name") === "Bob initial", "Alice receives Bob write");

    // Alice's Lamport clock ticked past Bob's ts on receive, so Alice's reply strictly wins LWW
    alice.client.localCell(sheetId, "row_mc", "col_name", "Alice wins race");
    await waitFor(() => bobConflicts.length > 0, "overwritten write records conflict on Bob");
    assert.equal(bobConflicts[0]!.mine, "Bob initial");
    assert.equal(bobConflicts[0]!.theirs, "Alice wins race");
    assert.equal(bobCells.get("row_mc:col_name"), "Alice wins race");

    // Remote @bob@example.com comment delivers notification into useNotificationsStore
    alice.comments.local({
      kind: "post",
      commentId: "cmt_mc_mention",
      rowId: "row_mc",
      parentId: null,
      author: "alice@example.com",
      at: Date.now(),
      body: "Please inspect @bob@example.com before pour",
    });
    await waitFor(
      () => useNotificationsStore.getState().notifications.some((n) => n.kind === "mention" && n.recipient === "bob@example.com"),
      "remote @mention produces notification in notificationsStore",
    );
  } finally {
    alice.close();
    bob.close();
    await srv.stop();
  }
});
