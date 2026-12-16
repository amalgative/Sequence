/**
 * Publishing a read-only link — `spec.md` §14.3, and the client half of
 * `docs/hosting.md` §2.7.
 *
 * **The user decided both open questions on 2026-07-31: a published sheet is a
 * STATIC EXPORT frozen at mint, and the ROOM HOST serves it.** What that means
 * here is that publishing is an *export followed by an upload*, not the
 * establishing of a live read path — the server is handed bytes, and never learns
 * anything about the programme those bytes came from.
 *
 * ⚠ **A published link carries the PUBLISHER's authority, not a view's.** The
 * export is what this person could already see, frozen and handed on — the same
 * act as emailing a PDF, which is why it does not contradict invariant 6. It is
 * NOT §14.2 evaluated per reader, and the server cannot check what is inside the
 * bytes. Anything that must be evaluated per reader belongs on the room path,
 * where the narrowing chokepoint is.
 *
 * ⚠ **PDF, never SVG.** `output/` emits both and SVG is the sharper artifact, but
 * an `image/svg+xml` response is a document that may carry `<script>` and would
 * run in the server's own origin. The servers repo refuses it at mint; this module
 * does not offer it, so the two agree rather than one discovering the other's rule
 * at runtime.
 *
 * ⚠ **Today publishing needs the server's ADMIN token**, because self-hosted has
 * no other authentication — the same limit `hello.identity` carries. §14.3 reads
 * as though any editor may publish a view, and that stays true only once the
 * server can authenticate a person; it is the same gap as `docs/hosting.md` §4a's
 * missing admin API, recorded there rather than papered over here.
 */

import { authHeaders, refusalText, serverAdminPreflight, type ServerAdminDeps } from "./serverAdmin";

/** What the host is asked to store. Mirrors the servers repo's `MintRequestSchema`. */
export interface MintRequest {
  capability: "viewSheet";
  targetId: string;
  viewId?: string;
  expiresAt?: number;
  password?: string;
  noDownload?: boolean;
  createdBy: string;
  contentType: "application/pdf";
  filename?: string;
  renderedAt: number;
  bytesBase64: string;
}

export interface PublishedLinkRow {
  id: string;
  capability: string;
  targetId: string;
  viewId: string | null;
  createdAt: number;
  createdBy: string;
  expiresAt: number | null;
  accessCount: number;
  revokedAt: number | null;
  hasPassword: boolean;
  noDownload: boolean;
}

/**
 * ⚠ **The HTTP client lives in `serverAdmin.ts` now**, extracted when the
 * permission model became the second consumer of the same authenticated surface.
 * These re-exports keep this module's callers unchanged.
 */
export type PublishDeps = ServerAdminDeps;
export { httpOriginFrom, serverAdminPreflight as publishPreflight } from "./serverAdmin";

/** Bytes → base64, without assuming a Buffer. ⚠ Chunked: a 4 MB spread overflows the stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/**
 * Mint a link for an already-rendered export.
 *
 * ⚠ **The token comes back exactly once and is never stored** — the server keeps
 * only a hash of it, so a link nobody copied is a link nobody can ever open again.
 * That is why the result carries the whole URL rather than an id to look up later.
 */
export async function mintPublishedLink(
  deps: PublishDeps,
  request: MintRequest,
): Promise<{ id: string; url: string; renderedAt: number } | { error: string }> {
  const pre = serverAdminPreflight(deps);
  if ("error" in pre) return pre;
  const doFetch = deps.fetcher ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${pre.origin}/admin/links`, {
      method: "POST",
      headers: authHeaders(deps),
      body: JSON.stringify(request),
    });
  } catch (e) {
    // ⚠ A refusal with the REASON, never a silent failure: a publish that does
    // nothing and says nothing is indistinguishable from a server that is down —
    // the mistake `collab.connect` had to be corrected for.
    return { error: `Could not reach ${pre.origin}: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!res.ok) return { error: await refusalText(res, "publish") };
  const body = (await res.json()) as { id: string; token: string; renderedAt: number };
  return { id: body.id, url: `${pre.origin}/p/${body.token}`, renderedAt: body.renderedAt };
}

export interface CalendarFeedMintRequest {
  capability: "viewSheet";
  targetId: string;
  expiresAt?: number;
  createdBy: string;
  contentType: "text/calendar";
  filename?: string;
  renderedAt: number;
  bytesBase64: string;
}

export async function mintCalendarFeedLink(
  deps: PublishDeps,
  request: CalendarFeedMintRequest,
): Promise<{ id: string; url: string; webcalUrl: string; renderedAt: number } | { error: string }> {
  const pre = serverAdminPreflight(deps);
  if ("error" in pre) return pre;
  const doFetch = deps.fetcher ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${pre.origin}/admin/links`, {
      method: "POST",
      headers: authHeaders(deps),
      body: JSON.stringify(request),
    });
  } catch (e) {
    return { error: `Could not reach ${pre.origin}: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!res.ok) return { error: await refusalText(res, "publish calendar feed") };
  const body = (await res.json()) as { id: string; token: string; renderedAt: number };
  const url = `${pre.origin}/p/${body.token}`;
  const webcalUrl = url.startsWith("https://")
    ? `webcal://${url.slice("https://".length)}`
    : url.startsWith("http://")
      ? `webcal://${url.slice("http://".length)}`
      : url;
  return { id: body.id, url, webcalUrl, renderedAt: body.renderedAt };
}

/** §14.3 — "listed with their access counts". */
export async function listPublishedLinks(
  deps: PublishDeps,
): Promise<{ links: PublishedLinkRow[] } | { error: string }> {
  const pre = serverAdminPreflight(deps);
  if ("error" in pre) return pre;
  const doFetch = deps.fetcher ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${pre.origin}/admin/links`, { method: "GET", headers: authHeaders(deps) });
  } catch (e) {
    return { error: `Could not reach ${pre.origin}: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!res.ok) return { error: await refusalText(res, "list published links") };
  return (await res.json()) as { links: PublishedLinkRow[] };
}

/** §14.3 — "revocable individually". ⚠ Revoking also drops the stored export. */
export async function revokePublishedLink(
  deps: PublishDeps,
  id: string,
): Promise<{ ok: true } | { error: string }> {
  const pre = serverAdminPreflight(deps);
  if ("error" in pre) return pre;
  const doFetch = deps.fetcher ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${pre.origin}/admin/links/revoke`, {
      method: "POST",
      headers: authHeaders(deps),
      body: JSON.stringify({ id }),
    });
  } catch (e) {
    return { error: `Could not reach ${pre.origin}: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!res.ok) return { error: await refusalText(res, "revoke") };
  return { ok: true };
}
