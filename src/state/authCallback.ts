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
