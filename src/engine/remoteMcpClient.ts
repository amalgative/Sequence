/**
 * HTTP JSON-RPC client for Amalgative Server's permission-checked Remote MCP endpoint (`POST /mcp`).
 *
 * Converts collaboration WebSocket room URLs (`ws://` / `wss://`) into HTTP(S) `/mcp` endpoints,
 * probes server capabilities (`initialize` + `tools/list`), and invokes permission-gated MCP tools.
 */

export interface RemoteMcpTool {
  readonly name: string;
  readonly description?: string;
}

export interface RemoteMcpCallResult<T = unknown> {
  readonly ok: boolean;
  readonly status: number;
  readonly result?: T;
  readonly error?: string;
}

export interface RemoteMcpProbeResult {
  readonly ok: boolean;
  readonly status: number;
  readonly serverName?: string;
  readonly serverVersion?: string;
  readonly tools: readonly RemoteMcpTool[];
  readonly error?: string;
}

/** Derive `http(s)://<host>/mcp` from a room WebSocket or HTTP base URL. */
export function deriveRemoteMcpUrl(serverUrl: string | null | undefined): string {
  const raw = (serverUrl ?? "").trim();
  if (!raw) return "";
  let httpUrl = raw;
  if (/^wss:\/\//i.test(httpUrl)) {
    httpUrl = `https://${httpUrl.slice(6)}`;
  } else if (/^ws:\/\//i.test(httpUrl)) {
    httpUrl = `http://${httpUrl.slice(5)}`;
  }
  httpUrl = httpUrl.replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]+/i.test(httpUrl)) return "";
  return httpUrl.endsWith("/mcp") ? httpUrl : `${httpUrl}/mcp`;
}

export async function callRemoteMcp<T = unknown>(opts: {
  readonly url: string;
  readonly token?: string;
  readonly method: string;
  readonly params?: Record<string, unknown>;
  readonly id?: number;
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}): Promise<RemoteMcpCallResult<T>> {
  const target = deriveRemoteMcpUrl(opts.url);
  if (!target) {
    return { ok: false, status: 0, error: "Invalid Remote MCP URL." };
  }
  const fetchFn = opts.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const token = (opts.token ?? "").trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetchFn(target, {
      method: "POST",
      headers,
      signal: opts.signal,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: opts.id ?? 1,
        method: opts.method,
        ...(opts.params !== undefined ? { params: opts.params } : {}),
      }),
    });
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : "Network error reaching Remote MCP server.",
    };
  }

  let payload: { result?: T; error?: string | { code?: number; message?: string }; service?: string } | null = null;
  try {
    payload = (await response.json()) as {
      result?: T;
      error?: string | { code?: number; message?: string };
      service?: string;
    };
  } catch {
    return {
      ok: false,
      status: response.status,
      error: `Remote MCP HTTP ${response.status} returned invalid JSON.`,
    };
  }

  if (!response.ok || payload?.error) {
    if (response.status === 503 && payload?.error === "service disabled") {
      return {
        ok: false,
        status: response.status,
        error: "Remote MCP service is disabled on this server (re-enable it in /admin ▸ Services).",
      };
    }
    const errText =
      typeof payload?.error === "string"
        ? payload.error
        : payload?.error?.message;
    return {
      ok: false,
      status: response.status,
      error: errText || `Remote MCP HTTP ${response.status}`,
    };
  }

  return {
    ok: true,
    status: response.status,
    result: payload.result,
  };
}

export async function probeRemoteMcp(opts: {
  readonly url: string;
  readonly token?: string;
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}): Promise<RemoteMcpProbeResult> {
  const init = await callRemoteMcp<{
    serverInfo?: { name?: string; version?: string };
  }>({
    ...opts,
    method: "initialize",
    id: 1,
  });
  if (!init.ok) {
    return { ok: false, status: init.status, tools: [], error: init.error };
  }

  const list = await callRemoteMcp<{ tools?: RemoteMcpTool[] }>({
    ...opts,
    method: "tools/list",
    id: 2,
  });
  if (!list.ok) {
    return {
      ok: false,
      status: list.status,
      serverName: init.result?.serverInfo?.name,
      serverVersion: init.result?.serverInfo?.version,
      tools: [],
      error: list.error,
    };
  }

  return {
    ok: true,
    status: list.status,
    serverName: init.result?.serverInfo?.name,
    serverVersion: init.result?.serverInfo?.version,
    tools: list.result?.tools ?? [],
  };
}

export async function callRemoteMcpTool<T = unknown>(opts: {
  readonly url: string;
  readonly token?: string;
  readonly name: string;
  readonly args?: Record<string, unknown>;
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}): Promise<RemoteMcpCallResult<T>> {
  return callRemoteMcp<T>({
    url: opts.url,
    token: opts.token,
    method: "tools/call",
    params: {
      name: opts.name,
      arguments: opts.args ?? {},
    },
    signal: opts.signal,
    fetchImpl: opts.fetchImpl,
  });
}
