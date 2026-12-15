#!/usr/bin/env node
// FORKED from Redline (mcp-server/server.mjs) on 2026-07-28.
// Domain-free by construction — it relays whatever manifest the app publishes
// and knows nothing about markups, rows or dates. Divergence from the donor is
// listed in ../../SHARED_UI.md.
/**
 * Amalgative Sequence — MCP server.
 *
 * Bridges an AI client to a running Amalgative Sequence. It is BOTH:
 *   1. an MCP server over stdio (the AI client connects here), and
 *   2. a WebSocket server (Sequence connects OUT to here — a webview can't host
 *      a server, but it can dial one).
 *
 * Sequence publishes its conductor tool manifest on connect; this process relays
 * those as MCP tools, and forwards each `tools/call` to the conductor — the same
 * schema-validated actions the GUI uses (`plan.md` A13, invariant 9). See
 * ../src/conductor/ for the app side.
 *
 * ⚠ Every dispatch runs with exactly the rights of whoever is at the app, and
 * `plan.md` §3.1's guards still apply: a `proposal` action returns a diff rather
 * than applying it, and a `confirm` action refuses without explicit human
 * approval. An agent may propose; only a person accepts.
 *
 * Run:  cd mcp-server && npm install && node server.mjs
 * Env:  AMSQ_MCP_PORT      (default 8787) — must match settings.ai.mcpBridge.url.
 *       AMSQ_MCP_HTTP_PORT (optional)     — expose Streamable HTTP + Bearer auth at /mcp & /health.
 *       AMSQ_MCP_HTTP_HOST (default 127.0.0.1)
 *       AMSQ_MCP_TOKEN     (required when AMSQ_MCP_HTTP_HOST is non-loopback)
 *       AMSQ_MCP_NO_STDIO  ("1" to disable stdio transport, e.g. HTTP-only daemon mode)
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { WebSocketServer } from "ws";
import { randomUUID } from "node:crypto";
import { startMcpHttpServer } from "./httpServer.mjs";

const PORT = Number(process.env.AMSQ_MCP_PORT || 8787);

// ── App connection (WebSocket) ──────────────────────────────────────────────
let appSocket = null;
let tools = []; // latest manifest from Sequence: { name, title, description, inputSchema }
const pending = new Map(); // dispatch id -> { resolve, timer }

const wss = new WebSocketServer({ host: "127.0.0.1", port: PORT });
wss.on("connection", (ws) => {
  appSocket = ws;
  ws.on("message", (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (msg.t === "manifest" && Array.isArray(msg.tools)) {
      tools = msg.tools;
      console.error(`[amsq-mcp] Sequence connected — ${tools.length} tools`);
    } else if (msg.t === "result" && pending.has(msg.id)) {
      const { resolve, timer } = pending.get(msg.id);
      clearTimeout(timer);
      pending.delete(msg.id);
      resolve(msg);
    }
  });
  ws.on("close", () => {
    if (appSocket === ws) appSocket = null;
    console.error("[amsq-mcp] Sequence disconnected");
  });
});
console.error(`[amsq-mcp] waiting for Sequence on ws://127.0.0.1:${PORT}`);

/** Send an action to Sequence's conductor and await its result. */
function dispatch(name, params) {
  return new Promise((resolve) => {
    if (!appSocket || appSocket.readyState !== appSocket.OPEN) {
      resolve({ ok: false, error: "Sequence is not connected to the MCP bridge." });
      return;
    }
    const id = randomUUID();
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({ ok: false, error: "Sequence dispatch timed out." });
    }, 15000);
    pending.set(id, { resolve, timer });
    appSocket.send(JSON.stringify({ t: "dispatch", id, name, params }));
  });
}

// ── MCP server factory (shared by stdio and Streamable HTTP transports) ────────
// MCP requires each tool's inputSchema to be an object schema; degrade any
// non-object (or missing) schema to a permissive object so tools/list never
// fails validation.
const asObjectSchema = (s) =>
  s && typeof s === "object" && s.type === "object" ? s : { type: "object" };

function createMcpServer() {
  const server = new Server(
    { name: "amalgative-sequence", version: "0.1.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((t) => ({
      name: t.name.replace(/\./g, "_"), // MCP tool names avoid dots
      description: `${t.title} — ${t.description}`,
      inputSchema: asObjectSchema(t.inputSchema),
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const name = String(req.params.name).replace(/_/g, "."); // back to conductor id
    const result = await dispatch(name, req.params.arguments ?? {});
    return {
      content: [{ type: "text", text: JSON.stringify(result.ok ? result.result : { error: result.error }) }],
      isError: !result.ok,
    };
  });

  return server;
}

const httpPortRaw = process.env.AMSQ_MCP_HTTP_PORT;
if (httpPortRaw !== undefined && httpPortRaw !== "") {
  const host = process.env.AMSQ_MCP_HTTP_HOST || "127.0.0.1";
  const port = Number(httpPortRaw);
  const token = process.env.AMSQ_MCP_TOKEN || "";
  try {
    const started = await startMcpHttpServer({
      host,
      port,
      token,
      createMcpServer,
      status: () => ({
        connected: Boolean(appSocket && appSocket.readyState === appSocket.OPEN),
        tools: tools.length,
      }),
    });
    console.error(`[amsq-mcp] MCP Streamable HTTP ready on http://${host}:${started.port}/mcp`);
  } catch (err) {
    console.error(`[amsq-mcp] HTTP start refused: ${err instanceof Error ? err.message : String(err)}`);
    wss.close();
    process.exit(1);
  }
}

if (process.env.AMSQ_MCP_NO_STDIO !== "1") {
  const stdioServer = createMcpServer();
  await stdioServer.connect(new StdioServerTransport());
  console.error("[amsq-mcp] MCP stdio server ready");
}
