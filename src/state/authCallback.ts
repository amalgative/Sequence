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
