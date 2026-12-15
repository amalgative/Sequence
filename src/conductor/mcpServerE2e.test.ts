/**
 * Real MCP server (stdio JSON-RPC 2.0 <-> WebSocket <-> mcpBridge <-> conductor) end-to-end test.
 *
 * Exercises the actual `mcp-server/server.mjs` child process over real stdin/stdout JSON-RPC and a
 * real localhost WebSocket connected from `mcpBridge.ts` with all conductor actions registered.
 * Skips cleanly when `mcp-server/node_modules` is absent (e.g. a clean snapshot running root `npm ci` only).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { conductor } from "./actions";
import { startMcpBridge, stopMcpBridge, isMcpBridgeConnected } from "./mcpBridge";
import { demoSheet } from "../model/factory";
import { useSheetStore } from "../store/sheetStore";

const SDK_DIR = fileURLToPath(new URL("../../mcp-server/node_modules/@modelcontextprotocol/sdk", import.meta.url));
const SERVER_PATH = fileURLToPath(new URL("../../mcp-server/server.mjs", import.meta.url));
const SERVER_PKG = fileURLToPath(new URL("../../mcp-server/package.json", import.meta.url));

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id?: number | string;
  result?: unknown;
  error?: { code: number; message: string };
}

class StdioMcpClient {
  private buffer = "";
  private nextId = 1;
  private readonly waiters = new Map<number, { resolve: (msg: JsonRpcResponse) => void; reject: (err: Error) => void }>();

  constructor(private readonly child: ChildProcessWithoutNullStreams) {
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      this.buffer += chunk;
      let nl = this.buffer.indexOf("\n");
      while (nl !== -1) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        nl = this.buffer.indexOf("\n");
        if (!line) continue;
        let msg: JsonRpcResponse;
        try {
          msg = JSON.parse(line) as JsonRpcResponse;
        } catch {
          continue;
        }
        if (typeof msg.id === "number" && this.waiters.has(msg.id)) {
          const w = this.waiters.get(msg.id)!;
          this.waiters.delete(msg.id);
          w.resolve(msg);
        }
      }
    });
  }

  request(method: string, params?: unknown, timeoutMs = 10_000): Promise<JsonRpcResponse> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(id);
        reject(new Error(`MCP request ${method} (#${id}) timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.waiters.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }

  notify(method: string, params?: unknown): void {
    this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  }
}

function waitForStderr(child: ChildProcessWithoutNullStreams, pattern: RegExp, timeoutMs = 10_000): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = "";
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for ${pattern} in mcp-server stderr; saw:\n${text}`));
    }, timeoutMs);
    const onData = (chunk: Buffer | string) => {
      text += String(chunk);
      if (pattern.test(text)) {
        cleanup();
        resolve(text);
      }
    };
    const onExit = (code: number | null) => {
      cleanup();
      reject(new Error(`mcp-server exited prematurely (${code}); stderr:\n${text}`));
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.stderr.off("data", onData);
      child.off("exit", onExit);
    };
    child.stderr.on("data", onData);
    child.once("exit", onExit);
  });
}

test("mcp-server exposes conductor manifest over stdio JSON-RPC and enforces consent guards end-to-end", async (t) => {
  if (!existsSync(SDK_DIR)) {
    t.skip("mcp-server dependencies are not installed (run `npm --prefix mcp-server ci` to enable E2E test)");
    return;
  }

  // Ensure the conductor registry is loaded before the bridge publishes the manifest.
  assert.ok(conductor.manifest().length >= 350, "expected full conductor manifest");

  const req = createRequire(SERVER_PKG);
  const { WebSocket: WsWebSocket } = req("ws") as { WebSocket: typeof WebSocket };
  const prevWebSocket = (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
  (globalThis as { WebSocket?: typeof WebSocket }).WebSocket = WsWebSocket;

  const port = 18000 + Math.floor(Math.random() * 10000);
  const child = spawn(process.execPath, [SERVER_PATH], {
    env: { ...process.env, AMSQ_MCP_PORT: String(port) },
    stdio: ["pipe", "pipe", "pipe"],
  });

  try {
    useSheetStore.getState().setSheet(demoSheet());
    const initialDataDate = useSheetStore.getState().sheet.schedule.dataDate;

    await waitForStderr(child, new RegExp(`waiting for Sequence on ws://127\\.0\\.0\\.1:${port}`));

    const connected = waitForStderr(child, /Sequence connected — \d+ tools/);
    startMcpBridge(`ws://127.0.0.1:${port}`);
    await connected;
    assert.equal(isMcpBridgeConnected(), true, "bridge should report connected after handshake");

    const client = new StdioMcpClient(child);

    // 1. MCP initialize handshake
    const init = await client.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "sequence-e2e", version: "0.9.0" },
    });
    assert.equal(init.error, undefined);
    assert.equal((init.result as { serverInfo?: { name?: string } })?.serverInfo?.name, "amalgative-sequence");
    client.notify("notifications/initialized");

    // 2. tools/list reflects merged 0.6.5/0.6.6 + 0.8.x conductor manifest
    const listResp = await client.request("tools/list", {});
    assert.equal(listResp.error, undefined);
    const listed = (listResp.result as { tools: { name: string }[] }).tools;
    const names = new Set(listed.map((tool) => tool.name));
    assert.ok(listed.length >= 350, `expected >= 350 MCP tools, got ${listed.length}`);
    for (const expectedTool of [
      "schedule_read",
      "schedule_setDataDate",
      "publish_link",
      "recurrence_create",
      "resource_setCalendar",
      "schedule_levelPropose",
      "project_addChangeSheet",
    ]) {
      assert.ok(names.has(expectedTool), `missing expected MCP tool ${expectedTool}`);
    }

    // 3. Read action succeeds end-to-end over stdio -> WS -> conductor -> WS -> stdio
    const readResp = await client.request("tools/call", { name: "schedule_read", arguments: {} });
    assert.equal(readResp.error, undefined);
    const readCall = readResp.result as { isError?: boolean; content: { type: string; text: string }[] };
    assert.notEqual(readCall.isError, true, "schedule_read should succeed");
    const parsedRead = JSON.parse(readCall.content[0]!.text) as { rows?: unknown[]; projectStart?: string };
    assert.ok(Array.isArray(parsedRead.rows) && parsedRead.rows.length > 0, "schedule_read should return demo rows");
    assert.ok(typeof parsedRead.projectStart === "string", "schedule_read should return projectStart");

    // 4. Proposal-guarded action (`schedule.setDataDate`) is refused over MCP without explicit consent and mutates nothing
    const proposalResp = await client.request("tools/call", {
      name: "schedule_setDataDate",
      arguments: { date: "2026-06-15", apply: true },
    });
    const proposalCall = proposalResp.result as { isError?: boolean; content: { type: string; text: string }[] };
    assert.equal(proposalCall.isError, true, "proposal-guarded action must refuse over MCP without consent");
    assert.match(proposalCall.content[0]!.text, /proposal|consent/i);
    assert.equal(
      useSheetStore.getState().sheet.schedule.dataDate,
      initialDataDate,
      "dataDate must remain untouched when proposal guard refuses",
    );

    // 5. Confirm-guarded action (`publish.link`) is refused over MCP without explicit human confirmation
    const confirmResp = await client.request("tools/call", {
      name: "publish_link",
      arguments: {},
    });
    const confirmCall = confirmResp.result as { isError?: boolean; content: { type: string; text: string }[] };
    assert.equal(confirmCall.isError, true, "confirm-guarded action must refuse over MCP without human confirmation");
    assert.match(confirmCall.content[0]!.text, /human approval|consent/i);
  } finally {
    stopMcpBridge();
    if (prevWebSocket === undefined) delete (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
    else (globalThis as { WebSocket?: typeof WebSocket }).WebSocket = prevWebSocket;
    child.stdin.end();
    child.kill("SIGTERM");
    await new Promise<void>((resolve) => {
      const killTimer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 2000);
      child.once("exit", () => {
        clearTimeout(killTimer);
        resolve();
      });
    });
  }
});

function sendHttp(
  url: string,
  opts: { method: string; headers?: Record<string, string>; body?: string },
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, { method: opts.method, headers: opts.headers }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: data }));
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

test("mcp-server Streamable HTTP enforces Bearer auth, serves /health & tools, and enforces consent guards", async (t) => {
  if (!existsSync(SDK_DIR)) {
    t.skip("mcp-server dependencies are not installed (run `npm --prefix mcp-server ci` to enable E2E test)");
    return;
  }

  assert.ok(conductor.manifest().length >= 350, "expected full conductor manifest");

  const req = createRequire(SERVER_PKG);
  const { WebSocket: WsWebSocket } = req("ws") as { WebSocket: typeof WebSocket };
  const prevWebSocket = (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
  (globalThis as { WebSocket?: typeof WebSocket }).WebSocket = WsWebSocket;

  const wsPort = 28000 + Math.floor(Math.random() * 5000);
  const httpPort = wsPort + 1000;
  const authValue = "test-bearer-value";
  const child = spawn(process.execPath, [SERVER_PATH], {
    env: {
      ...process.env,
      AMSQ_MCP_PORT: String(wsPort),
      AMSQ_MCP_HTTP_PORT: String(httpPort),
      AMSQ_MCP_HTTP_HOST: "127.0.0.1",
      AMSQ_MCP_TOKEN: authValue,
      AMSQ_MCP_NO_STDIO: "1",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  try {
    useSheetStore.getState().setSheet(demoSheet());
    const initialDataDate = useSheetStore.getState().sheet.schedule.dataDate;

    await waitForStderr(child, new RegExp(`MCP Streamable HTTP ready on http://127\\.0\\.0\\.1:${httpPort}/mcp`));
    const connected = waitForStderr(child, /Sequence connected — \d+ tools/);
    startMcpBridge(`ws://127.0.0.1:${wsPort}`);
    await connected;

    const baseUrl = `http://127.0.0.1:${httpPort}`;

    // 1. GET /health reports connected bridge & tool count
    const health = await sendHttp(`${baseUrl}/health`, { method: "GET" });
    assert.equal(health.status, 200);
    const healthJson = JSON.parse(health.body) as { ok?: boolean; connected?: boolean; tools?: number };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.connected, true);
    assert.ok((healthJson.tools ?? 0) >= 350);

    // 2. POST /mcp refuses missing or wrong Bearer token with 401
    const unauth = await sendHttp(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    assert.equal(unauth.status, 401);

    const wrongAuth = await sendHttp(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: "Bearer wrong-value",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    assert.equal(wrongAuth.status, 401);

    const postMcp = async (id: number, method: string, params: unknown) => {
      const resp = await sendHttp(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${authValue}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      });
      assert.equal(resp.status, 200, `${method} expected HTTP 200, got ${resp.status}: ${resp.body}`);
      return JSON.parse(resp.body) as JsonRpcResponse;
    };

    // 3. Valid Bearer token: initialize + tools/list + schedule_read
    const init = await postMcp(3, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "http-e2e", version: "0.9.0" },
    });
    assert.equal((init.result as { serverInfo?: { name?: string } })?.serverInfo?.name, "amalgative-sequence");

    const listed = await postMcp(4, "tools/list", {});
    const tools = (listed.result as { tools: { name: string }[] }).tools;
    assert.ok(tools.length >= 350);

    const readResp = await postMcp(5, "tools/call", { name: "schedule_read", arguments: {} });
    const readCall = readResp.result as { isError?: boolean; content: { text: string }[] };
    assert.notEqual(readCall.isError, true);
    const parsedRead = JSON.parse(readCall.content[0]!.text) as { rows?: unknown[] };
    assert.ok(Array.isArray(parsedRead.rows) && parsedRead.rows.length > 0);

    // 4. Guards remain strictly enforced over HTTP (`proposal` and `confirm`)
    const proposalResp = await postMcp(6, "tools/call", {
      name: "schedule_setDataDate",
      arguments: { date: "2026-06-15", apply: true },
    });
    const proposalCall = proposalResp.result as { isError?: boolean; content: { text: string }[] };
    assert.equal(proposalCall.isError, true);
    assert.match(proposalCall.content[0]!.text, /proposal|consent/i);
    assert.equal(useSheetStore.getState().sheet.schedule.dataDate, initialDataDate);

    const confirmResp = await postMcp(7, "tools/call", { name: "publish_link", arguments: {} });
    const confirmCall = confirmResp.result as { isError?: boolean; content: { text: string }[] };
    assert.equal(confirmCall.isError, true);
    assert.match(confirmCall.content[0]!.text, /human approval|consent/i);
  } finally {
    stopMcpBridge();
    if (prevWebSocket === undefined) delete (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
    else (globalThis as { WebSocket?: typeof WebSocket }).WebSocket = prevWebSocket;
    child.stdin.end();
    child.kill("SIGTERM");
    await new Promise<void>((resolve) => {
      const killTimer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 2000);
      child.once("exit", () => {
        clearTimeout(killTimer);
        resolve();
      });
    });
  }
});

test("mcp-server refuses to bind a non-loopback HTTP host without AMSQ_MCP_TOKEN", async (t) => {
  if (!existsSync(SDK_DIR)) {
    t.skip("mcp-server dependencies are not installed (run `npm --prefix mcp-server ci` to enable E2E test)");
    return;
  }

  const wsPort = 34000 + Math.floor(Math.random() * 5000);
  const httpPort = wsPort + 1000;
  const child = spawn(process.execPath, [SERVER_PATH], {
    env: {
      ...process.env,
      AMSQ_MCP_PORT: String(wsPort),
      AMSQ_MCP_HTTP_PORT: String(httpPort),
      AMSQ_MCP_HTTP_HOST: "0.0.0.0",
      AMSQ_MCP_TOKEN: "",
      AMSQ_MCP_NO_STDIO: "1",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });

  const code = await new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Timed out waiting for non-loopback HTTP security refusal exit"));
    }, 8000);
    child.once("exit", (exitCode) => {
      clearTimeout(timer);
      resolve(exitCode);
    });
  });

  assert.notEqual(code, 0, "must exit non-zero when non-loopback HTTP host has no token");
  assert.match(stderr, /AMSQ_MCP_TOKEN/);
});
