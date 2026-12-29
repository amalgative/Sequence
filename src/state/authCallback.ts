/**
 * Browser `/login?app_redirect=...` hash callback helpers for opt-in Server v0.2.4 identity.
 */

export function extractAuthTokenFromHash(hash: string): string | null {
  const cleaned = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!cleaned) return null;
  const params = new URLSearchParams(cleaned);
  const tok = params.get("token")?.trim() ?? "";
  return tok.startsWith("ams_") ? tok : null;
}

export function defaultAppRedirect(
  isDesktop: boolean,
  loc?: { readonly origin?: string; readonly pathname?: string },
): string {
  if (isDesktop) return "amalgative-sequence://auth";
  const origin = loc?.origin ?? "";
  if (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) {
    return `${origin}${loc?.pathname || "/"}`;
  }
  return "";
}

export interface ParsedConnectUri {
  readonly serverUrl: string;
  readonly room?: string;
}

const ALLOWED_SERVER_PROTOCOLS = new Set(["http:", "https:", "ws:", "wss:"]);

function normalizeServerTarget(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_SERVER_PROTOCOLS.has(parsed.protocol)) return null;
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

/**
 * Parse an Amalgative Server pairing URI (`amalgative://connect?url=...&room=...`)
 * into a validated server URL and optional room identifier.
 */
export function parseConnectUri(uri: string): ParsedConnectUri | null {
  const trimmed = uri.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "amalgative:" && (parsed.hostname === "connect" || parsed.pathname === "//connect" || parsed.pathname === "/connect")) {
      const target = parsed.searchParams.get("url");
      if (!target) return null;
      const serverUrl = normalizeServerTarget(target);
      if (!serverUrl) return null;
      const room = parsed.searchParams.get("room")?.trim() || undefined;
      return room ? { serverUrl, room } : { serverUrl };
    }
    const direct = normalizeServerTarget(trimmed);
    return direct ? { serverUrl: direct } : null;
  } catch {
    return null;
  }
}

/**
 * Extract a pairing target from a browser query string (`?connect=amalgative://connect?url=...`
 * or `?connect=https://...`).
 */
export function extractConnectUriFromSearch(search: string): ParsedConnectUri | null {
  const cleaned = search.startsWith("?") ? search.slice(1) : search;
  if (!cleaned) return null;
  const params = new URLSearchParams(cleaned);
  const raw = params.get("connect");
  if (!raw) return null;
  return parseConnectUri(raw);
}

export const DEEP_LINK_RESOURCE_KINDS = [
  "planroom",
  "huddle",
  "draft_space",
  "sequence_room",
  "sign_request",
  "mail_thread",
  "record_job",
  "record_workspace",
] as const;
export type DeepLinkResourceKind = (typeof DEEP_LINK_RESOURCE_KINDS)[number];

export interface ParsedDeepLink {
  readonly kind: DeepLinkResourceKind;
  readonly id: string;
  readonly code?: string;
  readonly label?: string;
}

const DEEP_LINK_KIND_SET = new Set<string>(DEEP_LINK_RESOURCE_KINDS);
const APP_SCHEMES_BY_KIND: Record<DeepLinkResourceKind, string> = {
  planroom: "amalgative-redline://open",
  huddle: "amalgative-redline://open",
  draft_space: "amalgative-draft://open",
  sequence_room: "amalgative-sequence://open",
  sign_request: "amalgative-redline://open",
  mail_thread: "amalgative-mail://open",
  record_job: "amalgative-record://open",
  record_workspace: "amalgative-record://open",
};
const ALLOWED_DEEP_LINK_PROTOCOLS = new Set([
  "amalgative:",
  "amalgative-redline:",
  "amalgative-draft:",
  "amalgative-sequence:",
  "amalgative-mail:",
  "amalgative-record:",
]);
const ALLOWED_EXTERNAL_LINK_PROTOCOLS = new Set([
  "http:",
  "https:",
  "amalgative:",
  "amalgative-redline:",
  "amalgative-draft:",
  "amalgative-sequence:",
  "amalgative-mail:",
  "amalgative-record:",
]);

function httpOriginFromServerUrl(serverUrl: string | null | undefined): string | null {
  const raw = serverUrl?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "wss:" || parsed.protocol === "https:") return `https://${parsed.host}`;
    if (parsed.protocol === "ws:" || parsed.protocol === "http:") return `http://${parsed.host}`;
    return null;
  } catch {
    return null;
  }
}

/**
 * Build cross-app (`amalgative://open`), app-specific (`amalgative-sequence://open`, etc.),
 * and web handoff (`/open/resource`) URLs matching Amalgative Server v0.2.13+.
 */
export function buildResourceOpenUrl(
  serverUrl: string | null | undefined,
  target: ParsedDeepLink,
  deepLinks?: { readonly openPath?: string; readonly scheme?: string },
): { readonly openUrl: string; readonly appUrl: string; readonly webOpenUrl: string | null } {
  const params = new URLSearchParams();
  params.set("kind", target.kind);
  params.set("id", target.id.trim());
  if (target.code?.trim()) params.set("code", target.code.trim());
  if (target.label?.trim()) params.set("label", target.label.trim());
  const qs = params.toString();

  const baseScheme = (deepLinks?.scheme?.trim() || "amalgative://open").replace(/\?.*$/, "");
  const openPath = deepLinks?.openPath?.trim() || "/open/resource";
  const normalizedPath = openPath.startsWith("/") ? openPath : `/${openPath}`;
  const origin = httpOriginFromServerUrl(serverUrl);

  return {
    openUrl: `${baseScheme}?${qs}`,
    appUrl: `${APP_SCHEMES_BY_KIND[target.kind]}?${qs}`,
    webOpenUrl: origin ? `${origin}${normalizedPath}?${qs}` : null,
  };
}

/** Amalgative Server v0.2.14+: read-only CalDAV & CardDAV subscription URLs for a server. */
export function davUrlsForServer(serverUrl: string | null | undefined): {
  readonly caldavUrl: string;
  readonly carddavUrl: string;
} | null {
  const origin = httpOriginFromServerUrl(serverUrl);
  if (!origin) return null;
  return {
    caldavUrl: `${origin}/caldav/team/`,
    carddavUrl: `${origin}/carddav/directory/`,
  };
}

function parseDeepLinkParams(params: URLSearchParams): ParsedDeepLink | null {
  const kind = params.get("kind")?.trim() ?? "";
  const id = params.get("id")?.trim() ?? "";
  if (!DEEP_LINK_KIND_SET.has(kind) || !id) return null;
  const code = params.get("code")?.trim() || undefined;
  const label = params.get("label")?.trim() || undefined;
  return {
    kind: kind as DeepLinkResourceKind,
    id,
    ...(code !== undefined ? { code } : {}),
    ...(label !== undefined ? { label } : {}),
  };
}

/**
 * Parse a cross-app deep link URI (`amalgative://open?...`, `amalgative-sequence://open?...`,
 * `amalgative-redline://open?...`, `amalgative-draft://open?...`, or `http(s)://.../open/resource?...`).
 */
export function parseDeepLinkUri(uri: string): ParsedDeepLink | null {
  const trimmed = uri.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (ALLOWED_DEEP_LINK_PROTOCOLS.has(parsed.protocol)) {
      const host = parsed.hostname.toLowerCase();
      const path = parsed.pathname.toLowerCase();
      if (host === "open" || path === "//open" || path === "/open" || path.endsWith("/open/resource")) {
        return parseDeepLinkParams(parsed.searchParams);
      }
      return null;
    }
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.pathname.replace(/\/+$/, "").endsWith("/open/resource")) {
      return parseDeepLinkParams(parsed.searchParams);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Extract a cross-app deep link target from a browser query string (`?open=amalgative%3A%2F%2Fopen%3F...`
 * or direct `?kind=sequence_room&id=...`).
 */
export function extractDeepLinkFromSearch(search: string): ParsedDeepLink | null {
  const cleaned = search.startsWith("?") ? search.slice(1) : search;
  if (!cleaned) return null;
  const params = new URLSearchParams(cleaned);
  const wrapped = params.get("open");
  if (wrapped) return parseDeepLinkUri(wrapped);
  return parseDeepLinkParams(params);
}

/**
 * Validate that an external or cross-app link uses only a sanctioned web or Amalgative scheme.
 */
export function isSafeExternalLinkUrl(url: string | null | undefined): boolean {
  const trimmed = url?.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return ALLOWED_EXTERNAL_LINK_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}
