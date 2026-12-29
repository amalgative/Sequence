/**
 * Talking to a collaboration server's ADMIN API.
 *
 * ⚠ **Extracted from `publish.ts` when the second consumer arrived**, which is the
 * point at which "the publishing client" stopped being an honest name for it.
 * §14.3's links and `docs/hosting.md` §4a's permission model are two features that
 * happen to share one authenticated HTTP surface; a permissions module importing
 * from a file called `publish` would read as an accident every time somebody found
 * it.
 *
 * ⚠ **Everything here is the same limit twice: on self-hosted the ADMIN TOKEN is
 * the only authentication there is.** It is the same class of caveat
 * `hello.identity` carries — the server has no way to know who is at the keyboard,
 * so "who published this" and "who wrote these rules" are declared names, useful in
 * a listing and worth nothing as proof. Cloud, where the control plane
 * authenticates, is where that stops being true.
 */

/**
 * The HTTP origin of a collaboration server, from the WebSocket address the app
 * already has.
 *
 * ⚠ **Derived rather than configured as a second setting.** Two addresses for one
 * server is two things to get out of step, and the failure mode is a published link
 * or a permission model aimed at a host that serves neither. ⚠ `wss` must map to
 * `https` and `ws` to `http`: mapping a secure socket to a plaintext origin would
 * put the admin token on the wire in clear, so an unrecognised scheme is refused
 * rather than guessed at.
 */
export function httpOriginFrom(serverUrl: string): { origin: string } | { error: string } {
  let parsed: URL;
  try {
    parsed = new URL(serverUrl);
  } catch {
    return { error: `"${serverUrl}" is not a valid server address.` };
  }
  const scheme =
    parsed.protocol === "wss:" || parsed.protocol === "https:"
      ? "https"
      : parsed.protocol === "ws:" || parsed.protocol === "http:"
        ? "http"
        : null;
  if (!scheme) return { error: `Cannot reach a server over "${parsed.protocol}" — expected ws, wss, http or https.` };
  return { origin: `${scheme}://${parsed.host}` };
}

/** Injected so every path here is testable without a server. */
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export interface ServerAdminDeps {
  serverUrl: string;
  adminToken: string;
  fetcher?: Fetcher;
}

export function authHeaders(deps: ServerAdminDeps): Record<string, string> {
  return { authorization: `Bearer ${deps.adminToken}`, "content-type": "application/json" };
}

/**
 * ⚠ **Refused BEFORE any work is done.** For publishing that means before a
 * 40-page programme is plotted; for the permission model it means before anything
 * claims to have been synced. Either way the person is told which setting is
 * missing rather than watching something fail later for a reason that names neither.
 */
export function serverAdminPreflight(deps: ServerAdminDeps): { origin: string } | { error: string } {
  if (!deps.serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
  if (!deps.adminToken) {
    return {
      error:
        "No server admin token (or scoped workspace-owner token `amw_…`) is set — set it in the Permissions panel.",
    };
  }
  return httpOriginFrom(deps.serverUrl);
}

const SERVICE_LABELS: Record<string, string> = {
  redline: "Redline",
  draft: "Draft",
  sequence: "Sequence",
  record: "Record",
  mailDav: "CalDAV & CardDAV",
  mailShares: "Mail Shares",
  mailAutoReply: "Mail Auto-Reply",
  mcp: "Remote MCP",
  pkiRelay: "PKI Relay",
};

/** Format Amalgative Server v0.2.17+ `503 { error: "service disabled", service }` responses. */
export function formatServiceDisabledError(service: unknown): string {
  const key = typeof service === "string" ? service.trim() : "";
  const label = (key && SERVICE_LABELS[key]) || (key || "requested");
  return `The ${label} service is disabled on this server (re-enable it in /admin ▸ Services).`;
}

/**
 * ⚠ **A 401 is named for what it is.** "Failed: 401" sends somebody to look at
 * their network; "the admin token was refused" sends them to the one setting that
 * is actually wrong.
 */
export async function refusalText(res: Response, what: string): Promise<string> {
  if (res.status === 401) return `The server refused the admin token (or workspace-owner token), so ${what} is not permitted.`;
  if (res.status === 413) return "That is too large for this server to accept.";
  let detail = "";
  try {
    const body = (await res.json()) as { error?: string; service?: string };
    if (res.status === 503 && body.error === "service disabled") {
      return formatServiceDisabledError(body.service);
    }
    detail = body.error ? ` — ${body.error}` : "";
  } catch {
    /* a non-JSON body tells the reader nothing useful */
  }
  return `Could not ${what} (HTTP ${res.status})${detail}.`;
}

/**
 * One request, with the two failures that must never be silent already handled.
 *
 * ⚠ **A server that cannot be reached is an ERROR, never a no-op.** A control that
 * does nothing and says nothing is indistinguishable from a server that is down —
 * the mistake `collab.connect` had to be corrected for, and the reason every
 * refusal in this registry carries its reason.
 */
export async function adminRequest(
  deps: ServerAdminDeps,
  path: string,
  init: RequestInit,
  what: string,
): Promise<{ origin: string; body: unknown } | { error: string }> {
  const pre = serverAdminPreflight(deps);
  if ("error" in pre) return pre;
  const doFetch = deps.fetcher ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${pre.origin}${path}`, { ...init, headers: authHeaders(deps) });
  } catch (e) {
    return { error: `Could not reach ${pre.origin}: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!res.ok) return { error: await refusalText(res, what) };
  return { origin: pre.origin, body: await res.json() };
}
