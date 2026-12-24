/**
 * §14.3's publishing half, client-side.
 *
 * ⚠ The interesting assertions here are the REFUSALS and the URL derivation, not
 * the happy path: a wrong scheme would put an admin token on the wire in clear,
 * and a silent failure is the mistake `collab.connect` already had to be
 * corrected for.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bytesToBase64,
  httpOriginFrom,
  listPublishedLinks,
  mintPublishedLink,
  publishPreflight,
  revokePublishedLink,
  type MintRequest,
  type PublishDeps,
} from "./publish";

const DEPS: PublishDeps = { serverUrl: "ws://127.0.0.1:8787", adminToken: "adm" };

const REQUEST: MintRequest = {
  capability: "viewSheet",
  targetId: "sht_1",
  createdBy: "ann@x",
  contentType: "application/pdf",
  renderedAt: 1_800_000_000_000,
  bytesBase64: "JVBERi0=",
};

/** A fetcher that records what it was asked and answers with what it is given. */
function fakeFetch(response: Partial<Response> & { json?: () => Promise<unknown> }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return {
      ok: response.ok ?? true,
      status: response.status ?? 200,
      json: response.json ?? (async () => ({})),
    } as Response;
  };
  return { calls, fetcher };
}

test("⚠ wss maps to https and ws to http — never the other way round", () => {
  // Mapping a secure socket to a plaintext origin would send the admin token in
  // the clear, which is a downgrade performed by a helper nobody would think to
  // look at.
  assert.deepEqual(httpOriginFrom("wss://plan.example.test"), { origin: "https://plan.example.test" });
  assert.deepEqual(httpOriginFrom("ws://127.0.0.1:8787"), { origin: "http://127.0.0.1:8787" });
  assert.deepEqual(httpOriginFrom("https://plan.example.test:9000"), { origin: "https://plan.example.test:9000" });
});

test("an address that is not a server address is refused with the reason", () => {
  assert.ok("error" in httpOriginFrom("not a url"));
  // ⚠ Refused rather than guessed at: a scheme nobody recognised is not http.
  assert.ok("error" in httpOriginFrom("ftp://plan.example.test"));
});

test("⚠ preflight refuses BEFORE anything is rendered, and names the missing thing", async () => {
  // Plotting a 40-page programme and then finding there is nowhere to send it
  // wastes the only slow part — on an action the person has already confirmed.
  const noUrl = publishPreflight({ serverUrl: "", adminToken: "adm" });
  const noToken = publishPreflight({ serverUrl: "ws://x", adminToken: "" });
  assert.match("error" in noUrl ? noUrl.error : "", /server address/i);
  assert.match("error" in noToken ? noToken.error : "", /admin token/i);
  // And the refusal reaches the caller rather than a request being sent anyway.
  const { calls, fetcher } = fakeFetch({});
  const out = await mintPublishedLink({ serverUrl: "ws://x", adminToken: "", fetcher }, REQUEST);
  assert.ok("error" in out);
  assert.equal(calls.length, 0, "a request went out with no admin token");
});

test("a minted link comes back as a whole URL, because the token is never stored", async () => {
  const { calls, fetcher } = fakeFetch({
    status: 201,
    json: async () => ({ id: "lnk_1", token: "tok-abc", renderedAt: 7 }),
  });
  const out = await mintPublishedLink({ ...DEPS, fetcher }, REQUEST);
  assert.deepEqual(out, { id: "lnk_1", url: "http://127.0.0.1:8787/p/tok-abc", renderedAt: 7 });
  assert.equal(calls[0]!.url, "http://127.0.0.1:8787/admin/links");
  assert.equal((calls[0]!.init.headers as Record<string, string>)["authorization"], "Bearer adm");
});

test("⚠ a refused admin token is named, not reported as a status code", async () => {
  // "Publish failed: 401" sends somebody to look at their network; this sends
  // them to the one setting that is wrong.
  const { fetcher } = fakeFetch({ ok: false, status: 401 });
  const out = await mintPublishedLink({ ...DEPS, fetcher }, REQUEST);
  assert.match("error" in out ? out.error : "", /admin token/i);
});

test("⚠ a server that cannot be reached is an ERROR, never a silent no-op", async () => {
  const fetcher = async () => {
    throw new Error("ECONNREFUSED");
  };
  const minted = await mintPublishedLink({ ...DEPS, fetcher }, REQUEST);
  const listed = await listPublishedLinks({ ...DEPS, fetcher });
  const revoked = await revokePublishedLink({ ...DEPS, fetcher }, "lnk_1");
  for (const r of [minted, listed, revoked]) {
    assert.ok("error" in r, "a failure came back as a success");
    assert.match((r as { error: string }).error, /ECONNREFUSED/);
  }
});

test("listing and revoking hit the right routes with the token", async () => {
  const listing = fakeFetch({ json: async () => ({ links: [{ id: "lnk_1", accessCount: 3 }] }) });
  const listed = await listPublishedLinks({ ...DEPS, fetcher: listing.fetcher });
  assert.equal("links" in listed ? listed.links[0]!.accessCount : -1, 3);
  assert.equal(listing.calls[0]!.url, "http://127.0.0.1:8787/admin/links");
  assert.equal(listing.calls[0]!.init.method, "GET");

  const revoking = fakeFetch({});
  await revokePublishedLink({ ...DEPS, fetcher: revoking.fetcher }, "lnk_1");
  assert.equal(revoking.calls[0]!.url, "http://127.0.0.1:8787/admin/links/revoke");
  assert.equal(revoking.calls[0]!.init.body, JSON.stringify({ id: "lnk_1" }));
});

test("⚠ base64 survives a large export — a spread of megabytes overflows the stack", () => {
  const big = new Uint8Array(300_000).fill(65);
  const encoded = bytesToBase64(big);
  assert.equal(atob(encoded).length, 300_000);
  // The control: a short one is encoded the ordinary way too.
  assert.equal(bytesToBase64(new Uint8Array([37, 80, 68, 70])), btoa("%PDF"));
});

test("⚠⚠ a 413 is named as SIZE, not as a status code — the twin of the 401 above", () => {
  // Sweep fifteen (2026-09-02): `refusalText`'s 401 branch was tested and its 413
  // branch was not, so inverting `res.status === 413` left the suite green. This is
  // the one refusal a person can actually act on — publishing a 40-page plot is
  // exactly how it happens — and "Could not publish (HTTP 413)" tells them to look at
  // their network for a problem that is the size of the drawing.
  //
  // ⚠ It is asynchronous because `refusalText` reads the body; `mintPublishedLink`
  // is the caller that gets there.
  return (async () => {
    const { fetcher } = fakeFetch({ ok: false, status: 413 });
    const out = await mintPublishedLink({ ...DEPS, fetcher }, REQUEST);
    assert.ok("error" in out, "a refusal came back as a success");
    assert.match(out.error, /too large/i, `a 413 was reported as a bare status: ${out.error}`);
    assert.doesNotMatch(out.error, /413/, "the status code leaked into the sentence a person reads");
  })();
});

test("⚠ an unremarkable failure still carries its status and the server's detail — the control", async () => {
  // Without this, a `refusalText` that answered "too large" for everything would pass
  // the test above. 500 is neither of the two named cases.
  const { fetcher } = fakeFetch({ ok: false, status: 500, json: async () => ({ error: "disk full" }) });
  const out = await mintPublishedLink({ ...DEPS, fetcher }, REQUEST);
  assert.ok("error" in out);
  assert.match(out.error, /500/);
  assert.match(out.error, /disk full/);
});

test("Server v0.2.17 503 service-disabled refusal names the disabled service and /admin ▸ Services", async () => {
  const { fetcher } = fakeFetch({
    ok: false,
    status: 503,
    json: async () => ({ error: "service disabled", service: "sequence" }),
  });
  const out = await mintPublishedLink({ ...DEPS, fetcher }, REQUEST);
  assert.ok("error" in out);
  assert.match(out.error, /Sequence service is disabled.*\/admin/i);
});

test("⚠ EQUIVALENT — the chunk loop's `<` at an EXACT multiple of the chunk size", () => {
  // Sweep fifteen: `for (let i = 0; i < bytes.length; i += CHUNK)` survives as `<=`.
  // ⛔ **Do not retry it.** The extra iteration happens only when `bytes.length` is an
  // exact multiple of `CHUNK` (0x8000), and there `bytes.subarray(len, len + CHUNK)`
  // is EMPTY — `String.fromCharCode()` of nothing is `""`, so the accumulated string
  // is byte-identical. Recorded as `equivalent`.
  //
  // ⚠⚠ **The boundary is pinned anyway, because it had never been landed on.** The
  // large-export test above uses 300,000 bytes, which is not a multiple of 32,768 —
  // so the exact-multiple case, the only one where the two readings could have
  // differed, was never encoded by anything. That is this record's most repeated
  // shape and it costs three lines to close.
  for (const n of [0, 0x8000, 0x8000 * 2, 0x8000 + 1]) {
    const encoded = bytesToBase64(new Uint8Array(n).fill(66));
    assert.equal(atob(encoded).length, n, `${n} bytes did not round-trip`);
  }
});
