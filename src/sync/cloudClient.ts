/**
 * Amalgative Server v0.2.12–v0.2.17 & Amalgative Cloud v0.1.0 client helpers:
 * - `GET /cloud/me`
 * - `GET / POST / DELETE /cloud/projects`, `GET /cloud/projects/:id/links`
 * - `GET / PATCH /cloud/org`
 * - `POST /cloud/billing/checkout`, `POST /cloud/billing/portal`
 * - `GET /cloud/notifications/stream` (Server-Sent Events)
 * - Server v0.2.13–v0.2.17 outbound webhook event registry
 *
 * Pure over an injected `Fetcher`, returning typed `{ ok: true, ... } | { error: string }`
 * values and never throwing or logging session credentials.
 */

import { httpOriginFrom, type Fetcher } from "./serverAdmin";
export { isCloudOrgOwner } from "../model/cloudCapabilities";

export const SERVER_WEBHOOK_EVENTS = [
  "draft.push",
  "draft.branch",
  "signrequest.created",
  "signrequest.updated",
  "signrequest.completed",
  "signrequest.deleted",
  "upload.aborted",
  "record.synced",
  "record.portal.opened",
  "record.portal.revoked",
  "mailshare.revoked",
  "service.toggled",
] as const;

export type ServerWebhookEvent = (typeof SERVER_WEBHOOK_EVENTS)[number];

const WEBHOOK_EVENT_LABELS: Record<ServerWebhookEvent, string> = {
  "draft.push": "Draft drawing pushed",
  "draft.branch": "Draft branch created",
  "signrequest.created": "Signature request created",
  "signrequest.updated": "Signature request updated",
  "signrequest.completed": "Signature request completed",
  "signrequest.deleted": "Signature request deleted",
  "upload.aborted": "File upload aborted",
  "record.synced": "Record workspace synced",
  "record.portal.opened": "Record portal link opened",
  "record.portal.revoked": "Record portal link revoked",
  "mailshare.revoked": "Mail share link revoked",
  "service.toggled": "Server service toggled",
};

export function isKnownWebhookEvent(event: string): event is ServerWebhookEvent {
  return event in WEBHOOK_EVENT_LABELS;
}

export function describeWebhookEvent(event: string): string {
  return isKnownWebhookEvent(event) ? WEBHOOK_EVENT_LABELS[event] : event;
}

export interface CloudProjectLink {
  readonly id?: string;
  readonly kind?: string;
  readonly label?: string;
  readonly targetId?: string;
  readonly code?: string;
  readonly openUrl?: string;
  readonly webOpenUrl?: string;
  readonly [key: string]: unknown;
}

export interface CloudOrgSummary {
  readonly id: string;
  readonly name: string;
  readonly slug?: string;
  readonly plan?: string;
  readonly defaultRole?: string;
  readonly billingEmail?: string;
  readonly [key: string]: unknown;
}

export interface CloudUserProfile {
  readonly id?: string;
  readonly identity: string;
  readonly email?: string;
  readonly displayName?: string;
  readonly roles?: readonly string[];
  readonly defaultRole?: string;
  readonly orgId?: string;
  readonly org?: Partial<CloudOrgSummary>;
  readonly links?: readonly CloudProjectLink[];
  readonly [key: string]: unknown;
}

export interface CloudProjectSummary {
  readonly id: string;
  readonly name: string;
  readonly roomId?: string;
  readonly role?: string;
  readonly updatedAt?: number | string;
  readonly openUrl?: string;
  readonly webOpenUrl?: string;
  readonly links?: readonly CloudProjectLink[];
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

function isAllowedBillingRedirectUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

async function cloudJsonRequest<T>(
  serverUrl: string,
  sessionToken: string,
  path: string,
  init: { readonly method: "GET" | "POST" | "PATCH" | "DELETE"; readonly body?: unknown },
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

  const hasBody = init.body !== undefined;
  const headers = bearerHeaders(
    sessionToken,
    hasBody ? { "content-type": "application/json" } : undefined,
  );
  const doFetch = fetcher ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${pre.origin}${path}`, {
      method: init.method,
      headers,
      ...(hasBody ? { body: JSON.stringify(init.body) } : {}),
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
  if (init.method === "DELETE" && body === null) {
    return { ok: true, data: { deleted: true } as T };
  }
  if (body === null || typeof body !== "object") {
    return { error: `Could not ${what}: invalid server JSON.` };
  }
  return { ok: true, data: body as T };
}

function normalizeProjectLinks(raw: unknown): CloudProjectLink[] {
  if (!Array.isArray(raw)) return [];
  const out: CloudProjectLink[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    out.push({ ...(item as Record<string, unknown>) } as CloudProjectLink);
  }
  return out;
}

export async function fetchCloudMe(
  serverUrl: string,
  sessionToken: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; profile: CloudUserProfile } | { error: string }> {
  const res = await cloudJsonRequest<Record<string, unknown>>(
    serverUrl,
    sessionToken,
    "/cloud/me",
    { method: "GET" },
    "load cloud profile",
    fetcher,
  );
  if ("error" in res) return res;
  const candidate =
    res.data.user && typeof res.data.user === "object"
      ? (res.data.user as Record<string, unknown>)
      : res.data;
  const identity = String(candidate.identity ?? candidate.email ?? candidate.id ?? "").trim();
  if (!identity) return { error: "Cloud profile response did not include an identity." };
  const topOrg = res.data.org && typeof res.data.org === "object" ? (res.data.org as Partial<CloudOrgSummary>) : undefined;
  const topLinks = Array.isArray(res.data.links) ? normalizeProjectLinks(res.data.links) : undefined;
  return {
    ok: true,
    profile: {
      ...candidate,
      identity,
      ...(topOrg && !candidate.org ? { org: topOrg } : {}),
      ...(topLinks && !candidate.links ? { links: topLinks } : {}),
    } as CloudUserProfile,
  };
}

export async function fetchCloudProjects(
  serverUrl: string,
  sessionToken: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; projects: CloudProjectSummary[] } | { error: string }> {
  const res = await cloudJsonRequest<unknown>(
    serverUrl,
    sessionToken,
    "/cloud/projects",
    { method: "GET" },
    "list cloud projects",
    fetcher,
  );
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

export async function fetchCloudProjectLinks(
  serverUrl: string,
  sessionToken: string,
  projectId: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; links: CloudProjectLink[] } | { error: string }> {
  const pid = projectId.trim();
  if (!pid) return { error: "Project ID is required to load project links." };
  const res = await cloudJsonRequest<unknown>(
    serverUrl,
    sessionToken,
    `/cloud/projects/${encodeURIComponent(pid)}/links`,
    { method: "GET" },
    "load cloud project links",
    fetcher,
  );
  if ("error" in res) return res;
  const rawList = Array.isArray(res.data)
    ? res.data
    : res.data && typeof res.data === "object" && Array.isArray((res.data as { links?: unknown }).links)
      ? (res.data as { links: unknown[] }).links
      : null;
  if (!rawList) return { error: "Cloud project links response did not contain a links list." };
  return { ok: true, links: normalizeProjectLinks(rawList) };
}

export async function fetchCloudOrg(
  serverUrl: string,
  sessionToken: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; org: CloudOrgSummary } | { error: string }> {
  const res = await cloudJsonRequest<Record<string, unknown>>(
    serverUrl,
    sessionToken,
    "/cloud/org",
    { method: "GET" },
    "load cloud organization",
    fetcher,
  );
  if ("error" in res) return res;
  const obj =
    res.data.org && typeof res.data.org === "object"
      ? (res.data.org as Record<string, unknown>)
      : res.data;
  const id = String(obj.id ?? obj.orgId ?? "").trim();
  const name = String(obj.name ?? id).trim();
  if (!id && !name) return { error: "Cloud organization response did not include an organization." };
  return { ok: true, org: { ...obj, id: id || name, name: name || id } as CloudOrgSummary };
}

export async function updateCloudOrg(
  serverUrl: string,
  sessionToken: string,
  patch: { readonly name?: string; readonly defaultRole?: string; readonly billingEmail?: string },
  fetcher?: Fetcher,
): Promise<{ ok: true; org: CloudOrgSummary } | { error: string }> {
  const res = await cloudJsonRequest<Record<string, unknown>>(
    serverUrl,
    sessionToken,
    "/cloud/org",
    { method: "PATCH", body: patch },
    "update cloud organization",
    fetcher,
  );
  if ("error" in res) return res;
  const obj =
    res.data.org && typeof res.data.org === "object"
      ? (res.data.org as Record<string, unknown>)
      : res.data;
  const id = String(obj.id ?? obj.orgId ?? "").trim();
  const name = String(obj.name ?? patch.name ?? id).trim();
  return { ok: true, org: { ...obj, id: id || name, name: name || id } as CloudOrgSummary };
}

export async function createCloudProject(
  serverUrl: string,
  sessionToken: string,
  input: { readonly name: string; readonly description?: string },
  fetcher?: Fetcher,
): Promise<{ ok: true; project: CloudProjectSummary } | { error: string }> {
  const trimmedName = input.name.trim();
  if (!trimmedName) return { error: "Project name is required." };
  const res = await cloudJsonRequest<Record<string, unknown>>(
    serverUrl,
    sessionToken,
    "/cloud/projects",
    {
      method: "POST",
      body: { name: trimmedName, ...(input.description?.trim() ? { description: input.description.trim() } : {}) },
    },
    "create cloud project",
    fetcher,
  );
  if ("error" in res) return res;
  const obj =
    res.data.project && typeof res.data.project === "object"
      ? (res.data.project as Record<string, unknown>)
      : res.data;
  const id = String(obj.id ?? obj.projectId ?? "").trim();
  const name = String(obj.name ?? obj.title ?? trimmedName).trim();
  if (!id) return { error: "Cloud create project response did not include a project ID." };
  return { ok: true, project: { ...obj, id, name } as CloudProjectSummary };
}

export async function deleteCloudProject(
  serverUrl: string,
  sessionToken: string,
  projectId: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; deleted: true } | { error: string }> {
  const pid = projectId.trim();
  if (!pid) return { error: "Project ID is required to delete a cloud project." };
  const res = await cloudJsonRequest<Record<string, unknown>>(
    serverUrl,
    sessionToken,
    `/cloud/projects/${encodeURIComponent(pid)}`,
    { method: "DELETE" },
    "delete cloud project",
    fetcher,
  );
  if ("error" in res) return res;
  return { ok: true, deleted: true };
}

export async function createCloudBillingCheckout(
  serverUrl: string,
  sessionToken: string,
  input: { readonly plan?: string; readonly returnUrl?: string } = {},
  fetcher?: Fetcher,
): Promise<{ ok: true; url: string } | { error: string }> {
  const res = await cloudJsonRequest<Record<string, unknown>>(
    serverUrl,
    sessionToken,
    "/cloud/billing/checkout",
    { method: "POST", body: input },
    "start billing checkout",
    fetcher,
  );
  if ("error" in res) return res;
  const url = typeof res.data.url === "string" ? res.data.url.trim() : "";
  if (!isAllowedBillingRedirectUrl(url)) {
    return { error: "Billing checkout response did not include a valid HTTP(S) URL." };
  }
  return { ok: true, url };
}

export async function createCloudBillingPortal(
  serverUrl: string,
  sessionToken: string,
  input: { readonly returnUrl?: string } = {},
  fetcher?: Fetcher,
): Promise<{ ok: true; url: string } | { error: string }> {
  const res = await cloudJsonRequest<Record<string, unknown>>(
    serverUrl,
    sessionToken,
    "/cloud/billing/portal",
    { method: "POST", body: input },
    "open billing portal",
    fetcher,
  );
  if ("error" in res) return res;
  const url = typeof res.data.url === "string" ? res.data.url.trim() : "";
  if (!isAllowedBillingRedirectUrl(url)) {
    return { error: "Billing portal response did not include a valid HTTP(S) URL." };
  }
  return { ok: true, url };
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
  const fallbackTitle = isKnownWebhookEvent(sse.event) ? describeWebhookEvent(sse.event) : undefined;
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    return {
      id: sse.id ?? (typeof obj.id === "string" ? obj.id : undefined),
      event: sse.event,
      title:
        typeof obj.title === "string"
          ? obj.title
          : typeof obj.summary === "string"
            ? obj.summary
            : fallbackTitle,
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
    ...(fallbackTitle !== undefined ? { title: fallbackTitle } : {}),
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
