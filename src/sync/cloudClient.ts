/**
 * Amalgative Server v0.2.12+ Cloud client helpers:
 * - `GET /cloud/me`
 * - `GET /cloud/projects`
 * - `GET /cloud/notifications/stream` (Server-Sent Events)
 *
 * Pure over an injected `Fetcher`, returning typed `{ ok: true, ... } | { error: string }`
 * values and never throwing or logging session credentials.
 */

import { httpOriginFrom, type Fetcher } from "./serverAdmin";

export interface CloudUserProfile {
  readonly id?: string;
  readonly identity: string;
  readonly email?: string;
  readonly displayName?: string;
  readonly roles?: readonly string[];
  readonly orgId?: string;
  readonly [key: string]: unknown;
}

export interface CloudProjectSummary {
  readonly id: string;
  readonly name: string;
  readonly roomId?: string;
  readonly role?: string;
  readonly updatedAt?: number | string;
  readonly [key: string]: unknown;
}

export interface CloudSseEvent {
  readonly event: string;
  readonly data: string;
  readonly id?: string;
}

export interface CloudNotificationEvent {
  readonly id?: string;
  readonly event: string;
  readonly title?: string;
  readonly body?: string;
  readonly projectId?: string;
  readonly roomId?: string;
  readonly createdAt?: number | string;
  readonly raw: unknown;
}

export interface CloudNotificationStreamHandlers {
  readonly onEvent: (event: CloudNotificationEvent) => void;
  readonly onStatus?: (status: "live" | "error") => void;
  readonly onError?: (error: string) => void;
}

export interface CloudNotificationStreamHandle {
  readonly close: () => void;
}

function bearerHeaders(token: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${token.trim()}`,
    ...(extra ?? {}),
  };
}

async function cloudJsonGet<T>(
  serverUrl: string,
  sessionToken: string,
  path: string,
  what: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; data: T } | { error: string }> {
  if (!serverUrl.trim()) {
    return { error: "No server address is set (Settings ▸ Collaboration)." };
  }
  if (!sessionToken.trim()) {
    return { error: `Sign in first to ${what}.` };
  }
  const pre = httpOriginFrom(serverUrl);
  if ("error" in pre) return pre;

  const doFetch = fetcher ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${pre.origin}${path}`, {
      method: "GET",
      headers: bearerHeaders(sessionToken),
    });
  } catch (err) {
    return { error: `Could not reach ${pre.origin}: ${err instanceof Error ? err.message : String(err)}` };
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok) {
    const msg =
      body && typeof body === "object" && "error" in body && typeof (body as { error?: unknown }).error === "string"
        ? ` — ${(body as { error: string }).error}`
        : "";
    return { error: `Could not ${what} (HTTP ${res.status})${msg}.` };
  }
  if (body === null || typeof body !== "object") {
    return { error: `Could not ${what}: invalid server JSON.` };
  }
  return { ok: true, data: body as T };
}

export async function fetchCloudMe(
  serverUrl: string,
  sessionToken: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; profile: CloudUserProfile } | { error: string }> {
  const res = await cloudJsonGet<Record<string, unknown>>(serverUrl, sessionToken, "/cloud/me", "load cloud profile", fetcher);
  if ("error" in res) return res;
  const candidate =
    res.data.user && typeof res.data.user === "object"
      ? (res.data.user as Record<string, unknown>)
      : res.data;
  const identity = String(candidate.identity ?? candidate.email ?? candidate.id ?? "").trim();
  if (!identity) return { error: "Cloud profile response did not include an identity." };
  return {
    ok: true,
    profile: {
      ...candidate,
      identity,
    } as CloudUserProfile,
  };
}

export async function fetchCloudProjects(
  serverUrl: string,
  sessionToken: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; projects: CloudProjectSummary[] } | { error: string }> {
  const res = await cloudJsonGet<unknown>(serverUrl, sessionToken, "/cloud/projects", "list cloud projects", fetcher);
  if ("error" in res) return res;
  const rawList = Array.isArray(res.data)
    ? res.data
    : res.data && typeof res.data === "object" && Array.isArray((res.data as { projects?: unknown }).projects)
      ? (res.data as { projects: unknown[] }).projects
      : null;
  if (!rawList) return { error: "Cloud projects response did not contain a projects list." };
  const projects: CloudProjectSummary[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const id = String(obj.id ?? obj.projectId ?? "").trim();
    const name = String(obj.name ?? obj.title ?? id).trim();
    if (!id) continue;
    projects.push({
      ...obj,
      id,
      name,
    } as CloudProjectSummary);
  }
  return { ok: true, projects };
}

/**
 * Pure Server-Sent Events (SSE) chunk parser. Splits complete `\n\n` frames while
 * preserving any trailing incomplete frame in `rest`.
 */
export function parseSseBuffer(buffer: string): { events: CloudSseEvent[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const blocks = normalized.split("\n\n");
  const rest = blocks.pop() ?? "";
  const events: CloudSseEvent[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    let event = "message";
    let id: string | undefined;
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      let val = colon === -1 ? "" : line.slice(colon + 1);
      if (val.startsWith(" ")) val = val.slice(1);
      if (field === "event") event = val || "message";
      else if (field === "id") id = val;
      else if (field === "data") dataLines.push(val);
    }
    if (dataLines.length > 0) {
      events.push({ event, data: dataLines.join("\n"), ...(id !== undefined ? { id } : {}) });
    }
  }

  return { events, rest };
}

function toNotificationEvent(sse: CloudSseEvent): CloudNotificationEvent {
  let raw: unknown = sse.data;
  try {
    raw = JSON.parse(sse.data) as unknown;
  } catch {
    raw = sse.data;
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    return {
      id: sse.id ?? (typeof obj.id === "string" ? obj.id : undefined),
      event: sse.event,
      title: typeof obj.title === "string" ? obj.title : typeof obj.summary === "string" ? obj.summary : undefined,
      body: typeof obj.body === "string" ? obj.body : typeof obj.message === "string" ? obj.message : undefined,
      projectId: typeof obj.projectId === "string" ? obj.projectId : undefined,
      roomId: typeof obj.roomId === "string" ? obj.roomId : undefined,
      createdAt:
        typeof obj.createdAt === "number" || typeof obj.createdAt === "string" ? obj.createdAt : undefined,
      raw,
    };
  }
  return {
    id: sse.id,
    event: sse.event,
    body: typeof raw === "string" ? raw : undefined,
    raw,
  };
}

/**
 * Subscribe to `GET /cloud/notifications/stream` using streaming `fetch` + `AbortController`
 * so bearer session auth headers are sent safely (unlike `EventSource`).
 */
export function subscribeCloudNotifications(
  serverUrl: string,
  sessionToken: string,
  handlers: CloudNotificationStreamHandlers,
  options?: { readonly fetcher?: Fetcher },
): CloudNotificationStreamHandle {
  const controller = new AbortController();
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    controller.abort();
  };

  if (!serverUrl.trim() || !sessionToken.trim()) {
    handlers.onStatus?.("error");
    handlers.onError?.("Server URL and session token are required for cloud notifications.");
    return { close };
  }

  const pre = httpOriginFrom(serverUrl);
  if ("error" in pre) {
    handlers.onStatus?.("error");
    handlers.onError?.(pre.error);
    return { close };
  }

  const doFetch = options?.fetcher ?? fetch;
  void (async () => {
    try {
      const res = await doFetch(`${pre.origin}/cloud/notifications/stream`, {
        method: "GET",
        headers: bearerHeaders(sessionToken, { Accept: "text/event-stream" }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        if (!closed) {
          handlers.onStatus?.("error");
          handlers.onError?.(`Cloud notification stream failed (HTTP ${res.status}).`);
        }
        return;
      }
      handlers.onStatus?.("live");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          buffer += decoder.decode(value, { stream: true });
          const parsed = parseSseBuffer(buffer);
          buffer = parsed.rest;
          for (const ev of parsed.events) {
            handlers.onEvent(toNotificationEvent(ev));
          }
        }
      }
      if (!closed) {
        handlers.onStatus?.("error");
      }
    } catch (err) {
      if (closed || (err instanceof DOMException && err.name === "AbortError")) return;
      handlers.onStatus?.("error");
      handlers.onError?.(err instanceof Error ? err.message : String(err));
    }
  })();

  return { close };
}
