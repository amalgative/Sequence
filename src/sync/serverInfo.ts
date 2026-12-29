/**
 * HTTP helpers for Amalgative Server v0.2.1 discovery (`GET /info`) and opt-in
 * Email OTP / OIDC session authentication (`/auth/*`).
 *
 * Pure over an injected `Fetcher`, returning typed `{ ok: true, ... } | { error: string }`
 * values and never throwing or logging credentials.
 */

import { formatServiceDisabledError, httpOriginFrom, type Fetcher } from "./serverAdmin";

export const SERVER_SERVICE_KEYS = [
  "redline",
  "draft",
  "sequence",
  "record",
  "mailDav",
  "mailShares",
  "mailAutoReply",
  "mcp",
  "pkiRelay",
] as const;
export type ServerServiceKey = (typeof SERVER_SERVICE_KEYS)[number];
export type ServerServicesMap = Partial<Record<ServerServiceKey, boolean>>;

export interface ServerMailIntegrationInfo {
  readonly enabled?: boolean;
  readonly caldavPath?: string;
  readonly carddavPath?: string;
  readonly spacesPath?: string;
  readonly mailShares?: boolean;
  readonly autoReply?: boolean;
}

export interface AuthConfig {
  readonly mode: "off" | "optional" | "required";
  readonly emailEnabled: boolean;
  readonly oidcEnabled: boolean;
  readonly oidcIssuer?: string | null;
  readonly allowedDomains?: readonly string[];
  readonly sessionTtlHours?: number;
  readonly legacyJoinAllowed?: boolean;
}

export interface ServerDeepLinksInfo {
  readonly enabled: boolean;
  readonly openPath?: string;
  readonly scheme?: string;
}

export interface ServerInfo {
  readonly name: string;
  readonly version: string;
  readonly build?: { readonly channel: string; readonly releasedOn?: string } | null;
  readonly rooms: number;
  readonly license?: string;
  readonly adminConfigured?: boolean;
  /** Optional live per-service toggle flags advertised by Amalgative Server v0.2.17+. */
  readonly services?: ServerServicesMap;
  readonly pkiRelay?: { readonly enabled: boolean };
  readonly auth?: AuthConfig;
  /** Optional desktop pairing URI exposed by Amalgative Server v0.2.12+ (`amalgative://connect?url=...`). */
  readonly connectUri?: string;
  /** Optional cross-app deep-link capability advertised by Amalgative Server v0.2.13+. */
  readonly deepLinks?: ServerDeepLinksInfo;
  /** Optional Mail/CalDAV/CardDAV integration flags advertised by Amalgative Server v0.2.14+. */
  readonly mailIntegration?: ServerMailIntegrationInfo;
  readonly schemas?: Readonly<Record<string, string>>;
  /** Optional additive server capabilities (e.g. `capabilities.cloud` in v0.2.5+). */
  readonly capabilities?: {
    readonly cloud?: Readonly<Record<string, unknown>>;
    readonly [key: string]: unknown;
  };
  readonly [key: string]: unknown;
}

export interface AuthSession {
  readonly id?: string;
  readonly identity: string;
  readonly provider?: string;
  readonly createdAt?: number;
  readonly expiresAt?: number;
}

export interface ActiveAuthSession {
  readonly id?: string;
  readonly identity?: string;
  readonly provider?: string;
  readonly createdAt?: number;
  readonly lastSeen?: number;
  readonly expiresAt?: number;
  readonly current?: boolean;
}

export type EmailAuthStartResult =
  | { readonly ok: true; readonly challengeId: string; readonly expiresInSec?: number; readonly expiresAt?: number }
  | { readonly error: string };

export type EmailAuthVerifyResult =
  | { readonly ok: true; readonly token: string; readonly session: AuthSession }
  | { readonly error: string };

async function jsonRequest<T>(
  serverUrl: string,
  path: string,
  init: RequestInit,
  what: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; data: T } | { error: string }> {
  if (!serverUrl.trim()) {
    return { error: "No server address is set (Settings ▸ Collaboration)." };
  }
  const pre = httpOriginFrom(serverUrl);
  if ("error" in pre) return pre;

  const doFetch = fetcher ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${pre.origin}${path}`, init);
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
    if (
      res.status === 503 &&
      body &&
      typeof body === "object" &&
      (body as { error?: unknown }).error === "service disabled"
    ) {
      return { error: formatServiceDisabledError((body as { service?: unknown }).service) };
    }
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

export async function fetchServerInfo(
  serverUrl: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; info: ServerInfo } | { error: string }> {
  const res = await jsonRequest<ServerInfo>(serverUrl, "/info", { method: "GET" }, "inspect server capabilities", fetcher);
  if ("error" in res) return res;
  return { ok: true, info: res.data };
}

export async function fetchAuthConfig(
  serverUrl: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; config: AuthConfig } | { error: string }> {
  const res = await jsonRequest<AuthConfig>(serverUrl, "/auth/config", { method: "GET" }, "read auth configuration", fetcher);
  if ("error" in res) return res;
  return { ok: true, config: res.data };
}

export async function startEmailAuth(
  serverUrl: string,
  email: string,
  fetcher?: Fetcher,
): Promise<EmailAuthStartResult> {
  const trimmed = email.trim();
  if (!trimmed) return { error: "Enter an email address first." };
  const res = await jsonRequest<{ challengeId?: string; expiresInSec?: number; expiresAt?: number }>(
    serverUrl,
    "/auth/email/start",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: trimmed }),
    },
    "start email sign-in",
    fetcher,
  );
  if ("error" in res) return res;
  if (!res.data.challengeId) return { error: "Server did not return a sign-in challenge." };
  return {
    ok: true,
    challengeId: res.data.challengeId,
    ...(res.data.expiresInSec !== undefined ? { expiresInSec: res.data.expiresInSec } : {}),
    ...(res.data.expiresAt !== undefined ? { expiresAt: res.data.expiresAt } : {}),
  };
}

export async function verifyEmailAuth(
  serverUrl: string,
  input: { readonly challengeId: string; readonly email: string; readonly code: string },
  fetcher?: Fetcher,
): Promise<EmailAuthVerifyResult> {
  const res = await jsonRequest<{ token?: string; session?: AuthSession }>(
    serverUrl,
    "/auth/email/verify",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        challengeId: input.challengeId.trim(),
        email: input.email.trim(),
        code: input.code.trim(),
      }),
    },
    "verify email code",
    fetcher,
  );
  if ("error" in res) return res;
  if (!res.data.token || !res.data.session) {
    return { error: "Server did not return a session token." };
  }
  return { ok: true, token: res.data.token, session: res.data.session };
}

export async function fetchAuthSession(
  serverUrl: string,
  token: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; session: AuthSession } | { error: string }> {
  const tok = token.trim();
  if (!tok) return { error: "No session token set." };
  const res = await jsonRequest<{ session?: AuthSession } & AuthSession>(
    serverUrl,
    "/auth/session",
    {
      method: "GET",
      headers: { authorization: `Bearer ${tok}` },
    },
    "check session",
    fetcher,
  );
  if ("error" in res) return res;
  const session = res.data.session ?? res.data;
  return { ok: true, session };
}

export async function logoutAuthSession(
  serverUrl: string,
  token: string,
  fetcher?: Fetcher,
): Promise<{ ok: true } | { error: string }> {
  const tok = token.trim();
  if (!tok) return { ok: true };
  const res = await jsonRequest<Record<string, unknown>>(
    serverUrl,
    "/auth/logout",
    {
      method: "POST",
      headers: { authorization: `Bearer ${tok}` },
    },
    "sign out",
    fetcher,
  );
  if ("error" in res) return res;
  return { ok: true };
}

export function getOidcStartUrl(serverUrl: string, redirect?: string): string | null {
  const pre = httpOriginFrom(serverUrl);
  if ("error" in pre) return null;
  const qs = redirect ? `?redirect=${encodeURIComponent(redirect)}` : "";
  return `${pre.origin}/auth/oidc/start${qs}`;
}

export function getBrowserLoginUrl(serverUrl: string, appRedirect?: string): string | null {
  const pre = httpOriginFrom(serverUrl);
  if ("error" in pre) return null;
  const qs = appRedirect ? `?app_redirect=${encodeURIComponent(appRedirect)}` : "";
  return `${pre.origin}/login${qs}`;
}

export async function listAuthSessions(
  serverUrl: string,
  token: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; sessions: ActiveAuthSession[] } | { error: string }> {
  const tok = token.trim();
  if (!tok) return { error: "No session token set." };
  const res = await jsonRequest<{ sessions?: ActiveAuthSession[] }>(
    serverUrl,
    "/auth/sessions",
    {
      method: "GET",
      headers: { authorization: `Bearer ${tok}` },
    },
    "list active sessions",
    fetcher,
  );
  if ("error" in res) return res;
  return { ok: true, sessions: Array.isArray(res.data.sessions) ? res.data.sessions : [] };
}

export async function logoutOtherSessions(
  serverUrl: string,
  token: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; revoked: number } | { error: string }> {
  const tok = token.trim();
  if (!tok) return { error: "No session token set." };
  const res = await jsonRequest<{ revoked?: number }>(
    serverUrl,
    "/auth/logout-others",
    {
      method: "POST",
      headers: { authorization: `Bearer ${tok}` },
    },
    "sign out other sessions",
    fetcher,
  );
  if ("error" in res) return res;
  return { ok: true, revoked: typeof res.data.revoked === "number" ? res.data.revoked : 0 };
}

export interface ServerSpaceSummary {
  readonly id: string;
  readonly kind?: string;
  readonly label?: string;
  readonly private?: boolean;
  readonly updatedAt?: number;
  readonly [key: string]: unknown;
}

/** Amalgative Server v0.2.14+: fetch private-space filtered rooms for the signed-in user. */
export async function fetchMySpaces(
  serverUrl: string,
  token: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; spaces: ServerSpaceSummary[] } | { error: string }> {
  const tok = token.trim();
  if (!tok) return { error: "No session token set." };
  const res = await jsonRequest<{ spaces?: ServerSpaceSummary[] }>(
    serverUrl,
    "/me/spaces",
    {
      method: "GET",
      headers: { authorization: `Bearer ${tok}` },
    },
    "list accessible spaces",
    fetcher,
  );
  if ("error" in res) return res;
  return { ok: true, spaces: Array.isArray(res.data.spaces) ? res.data.spaces : [] };
}

export { summarizeCloudCapabilities } from "../model/cloudCapabilities";
