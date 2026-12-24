import { test } from "node:test";
import assert from "node:assert/strict";
import { callRemoteMcp, callRemoteMcpTool, deriveRemoteMcpUrl, probeRemoteMcp } from "./remoteMcpClient";

test("deriveRemoteMcpUrl converts ws/wss/http URLs to /mcp cleanly", () => {
  assert.equal(deriveRemoteMcpUrl("ws://127.0.0.1:8787"), "http://127.0.0.1:8787/mcp");
  assert.equal(deriveRemoteMcpUrl("wss://sync.example.com/"), "https://sync.example.com/mcp");
  assert.equal(deriveRemoteMcpUrl("https://sync.example.com/mcp"), "https://sync.example.com/mcp");
  assert.equal(deriveRemoteMcpUrl("http://localhost:8787/mcp/"), "http://localhost:8787/mcp");
  assert.equal(deriveRemoteMcpUrl(""), "");
  assert.equal(deriveRemoteMcpUrl("not-a-url"), "");
});

test("probeRemoteMcp initializes and lists tools using Bearer token", async () => {
  const requests: { url: string; auth: string | null; method: string }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { method: string; id: number };
    const headers = (init?.headers ?? {}) as Record<string, string>;
    requests.push({ url: String(input), auth: headers.Authorization ?? null, method: body.method });
    if (body.method === "initialize") {
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { serverInfo: { name: "amalgative-server", version: "0.3.0" } } }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: body.id,
        result: { tools: [{ name: "sheet.permissions" }, { name: "sheet.readSnapshot" }, { name: "sheet.writeCell" }] },
      }),
      { status: 200 },
    );
  }) as unknown as typeof fetch;

  const res = await probeRemoteMcp({
    url: "ws://localhost:8787",
    token: "secret-tok",
    fetchImpl,
  });

  assert.equal(res.ok, true);
  assert.equal(res.serverName, "amalgative-server");
  assert.equal(res.serverVersion, "0.3.0");
  assert.deepEqual(res.tools.map((t) => t.name), ["sheet.permissions", "sheet.readSnapshot", "sheet.writeCell"]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0]!.url, "http://localhost:8787/mcp");
  assert.equal(requests[0]!.auth, "Bearer secret-tok");
});

test("callRemoteMcp and callRemoteMcpTool surface 401, JSON-RPC errors, and network failures safely", async () => {
  const unauth = await callRemoteMcp({
    url: "https://sync.example.com",
    method: "initialize",
    fetchImpl: (async () =>
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32001, message: "Unauthorized" } }), { status: 401 })) as unknown as typeof fetch,
  });
  assert.equal(unauth.ok, false);
  assert.equal(unauth.status, 401);
  assert.equal(unauth.error, "Unauthorized");

  const badNet = await callRemoteMcpTool({
    url: "https://sync.example.com",
    name: "sheet.writeCell",
    args: { roomId: "project:1" },
    fetchImpl: (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch,
  });
  assert.equal(badNet.ok, false);
  assert.equal(badNet.status, 0);
  assert.equal(badNet.error, "ECONNREFUSED");

  // Server v0.2.17 live service toggle: 503 { error: "service disabled", service: "mcp" }
  const disabled = await probeRemoteMcp({
    url: "https://sync.example.com",
    fetchImpl: (async () =>
      new Response(JSON.stringify({ error: "service disabled", service: "mcp" }), { status: 503 })) as unknown as typeof fetch,
  });
  assert.equal(disabled.ok, false);
  assert.equal(disabled.status, 503);
  assert.match(disabled.error ?? "", /Remote MCP service is disabled.*\/admin/i);

  const plainErr = await callRemoteMcp({
    url: "https://sync.example.com",
    method: "tools/list",
    fetchImpl: (async () =>
      new Response(JSON.stringify({ error: "rate limited" }), { status: 429 })) as unknown as typeof fetch,
  });
  assert.equal(plainErr.ok, false);
  assert.equal(plainErr.status, 429);
  assert.equal(plainErr.error, "rate limited");
});
