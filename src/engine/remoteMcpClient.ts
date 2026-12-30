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
    Accept: "application/json, text/event-stream",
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

export type RemoteScalar = string | number | boolean | null;

export interface RemoteSnapshotCell {
  readonly rowId: string;
  readonly columnId: string;
  readonly rawValue: RemoteScalar;
  readonly display: string;
  readonly formula?: string;
}

export interface RemoteSheetSnapshot {
  readonly roomId: string;
  readonly sheetId: string;
  readonly title?: string;
  readonly columns: readonly { id: string; name: string; type?: string; locked?: boolean }[];
  readonly rows: readonly { id: string; parentId?: string | null }[];
  readonly cells: readonly RemoteSnapshotCell[];
  readonly summary: Readonly<Record<string, RemoteScalar>>;
}

function parseMcpToolPayload(result: unknown): Record<string, unknown> | null {
  if (!result || typeof result !== "object") return null;
  const r = result as { structuredContent?: unknown; content?: { type?: string; text?: string }[] };
  if (r.structuredContent && typeof r.structuredContent === "object") {
    return r.structuredContent as Record<string, unknown>;
  }
  const text = r.content?.find((c) => typeof c.text === "string")?.text;
  if (!text) return result as Record<string, unknown>;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function readRemoteSheetSnapshot(opts: {
  readonly url: string;
  readonly token?: string;
  readonly roomId: string;
  readonly sheetId?: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<RemoteMcpCallResult<RemoteSheetSnapshot>> {
  const res = await callRemoteMcpTool({
    url: opts.url,
    token: opts.token,
    name: "sheet.readSnapshot",
    args: { roomId: opts.roomId, ...(opts.sheetId ? { sheetId: opts.sheetId } : {}) },
    fetchImpl: opts.fetchImpl,
  });
  if (!res.ok) return { ok: false, status: res.status, error: res.error };
  const raw = parseMcpToolPayload(res.result);
  if (!raw) return { ok: false, status: res.status, error: "Empty snapshot payload." };

  const scoped =
    opts.sheetId && !Array.isArray(raw.rows) && raw[opts.sheetId] && typeof raw[opts.sheetId] === "object"
      ? (raw[opts.sheetId] as Record<string, unknown>)
      : raw;

  const columns = Array.isArray(scoped.columns)
    ? (scoped.columns as { id?: string; name?: string; type?: string; locked?: boolean }[]).map((c, i) => ({
        id: String(c.id ?? `col_${i}`),
        name: String(c.name ?? c.id ?? `Col ${i + 1}`),
        ...(c.type ? { type: c.type } : {}),
        ...(c.locked ? { locked: true } : {}),
      }))
    : [];
  const rows = Array.isArray(scoped.rows)
    ? (scoped.rows as { id?: string; parentId?: string | null }[]).map((r, i) => ({
        id: String(r.id ?? `row_${i}`),
        parentId: r.parentId ?? null,
      }))
    : [];
  const cells: RemoteSnapshotCell[] = [];
  if (Array.isArray(scoped.cells)) {
    for (const c of scoped.cells as {
      rowId?: string;
      columnId?: string;
      rawValue?: unknown;
      display?: unknown;
      formula?: unknown;
    }[]) {
      if (!c.rowId || !c.columnId) continue;
      const rv = c.rawValue;
      const rawValue: RemoteScalar =
        typeof rv === "string" || typeof rv === "number" || typeof rv === "boolean" ? rv : null;
      cells.push({
        rowId: String(c.rowId),
        columnId: String(c.columnId),
        rawValue,
        display: c.display !== undefined ? String(c.display) : rawValue === null ? "" : String(rawValue),
        ...(typeof c.formula === "string" ? { formula: c.formula } : {}),
      });
    }
  }
  const summary: Record<string, RemoteScalar> = {};
  if (scoped.summary && typeof scoped.summary === "object") {
    for (const [k, v] of Object.entries(scoped.summary as Record<string, unknown>)) {
      if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        summary[k] = v;
      }
    }
  }
  return {
    ok: true,
    status: res.status,
    result: {
      roomId: String(scoped.roomId ?? opts.roomId),
      sheetId: String(scoped.sheetId ?? opts.sheetId ?? ""),
      ...(typeof scoped.title === "string" ? { title: scoped.title } : {}),
      columns,
      rows,
      cells,
      summary,
    },
  };
}

export async function upsertRemoteSheetGrid(opts: {
  readonly url: string;
  readonly token?: string;
  readonly args: Record<string, unknown>;
  readonly fetchImpl?: typeof fetch;
}): Promise<RemoteMcpCallResult<Record<string, unknown>>> {
  const res = await callRemoteMcpTool({
    url: opts.url,
    token: opts.token,
    name: "sheet.upsertGrid",
    args: opts.args,
    fetchImpl: opts.fetchImpl,
  });
  if (!res.ok) return { ok: false, status: res.status, error: res.error };
  return { ok: true, status: res.status, result: parseMcpToolPayload(res.result) ?? {} };
}

export async function upsertRemoteWorkbookTabs(opts: {
  readonly url: string;
  readonly token?: string;
  readonly roomId: string;
  readonly tabs: readonly Record<string, unknown>[];
  readonly fetchImpl?: typeof fetch;
}): Promise<RemoteMcpCallResult<Record<string, unknown>>> {
  const res = await callRemoteMcpTool({
    url: opts.url,
    token: opts.token,
    name: "workbook.upsertTabs",
    args: { roomId: opts.roomId, tabs: opts.tabs },
    fetchImpl: opts.fetchImpl,
  });
  if (!res.ok) return { ok: false, status: res.status, error: res.error };
  return { ok: true, status: res.status, result: parseMcpToolPayload(res.result) ?? {} };
}
