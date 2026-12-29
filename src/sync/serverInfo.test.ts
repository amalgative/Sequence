import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fetchAuthConfig,
  fetchAuthSession,
  fetchMySpaces,
  fetchServerInfo,
  getBrowserLoginUrl,
  getOidcStartUrl,
  listAuthSessions,
  logoutAuthSession,
  logoutOtherSessions,
  startEmailAuth,
  summarizeCloudCapabilities,
  verifyEmailAuth,
} from "./serverInfo";
import type { Fetcher } from "./serverAdmin";

test("fetchServerInfo and fetchAuthConfig parse GET /info and GET /auth/config cleanly", async () => {
  const seen: string[] = [];
  const fetcher: Fetcher = async (url) => {
    seen.push(url);
    if (url.endsWith("/info")) {
      return new Response(
        JSON.stringify({
          name: "amalgative-self-hosted",
          version: "0.2.1",
          license: "Apache-2.0",
          rooms: 3,
          auth: { mode: "optional", emailEnabled: true, oidcEnabled: true },
          schemas: { protocol: "1", sequence: "1.4.0", redline: "1.0.0", draft: "1.0.0" },
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({ mode: "optional", emailEnabled: true, oidcEnabled: false }),
      { status: 200 },
    );
  };

  const infoRes = await fetchServerInfo("wss://collab.example.com/ws", fetcher);
  assert.equal("ok" in infoRes && infoRes.ok, true);
  if ("ok" in infoRes) {
    assert.equal(infoRes.info.version, "0.2.1");
    assert.equal(infoRes.info.schemas?.sequence, "1.4.0");
  }

  const cfgRes = await fetchAuthConfig("ws://127.0.0.1:8787", fetcher);
  assert.equal("ok" in cfgRes && cfgRes.ok, true);
  if ("ok" in cfgRes) {
    assert.equal(cfgRes.config.mode, "optional");
    assert.equal(cfgRes.config.emailEnabled, true);
  }

  assert.deepEqual(seen, ["https://collab.example.com/info", "http://127.0.0.1:8787/auth/config"]);
});

test("email OTP start/verify, session check, logout, and OIDC start URL handle auth tokens properly", async () => {
  const fetcher: Fetcher = async (url, init) => {
    const auth = (init.headers as Record<string, string> | undefined)?.authorization;
    if (url.endsWith("/auth/email/start")) {
      return new Response(
        JSON.stringify({ ok: true, challengeId: "chg_1", expiresInSec: 600, expiresAt: 1700000600 }),
        { status: 200 },
      );
    }
    if (url.endsWith("/auth/email/verify")) {
      return new Response(
        JSON.stringify({
          ok: true,
          token: "ams_tok_123",
          session: { identity: "alice@firm.example", provider: "email" },
        }),
        { status: 200 },
      );
    }
    if (url.endsWith("/auth/session")) {
      assert.equal(auth, "Bearer ams_tok_123");
      return new Response(JSON.stringify({ identity: "alice@firm.example" }), { status: 200 });
    }
    if (url.endsWith("/auth/logout")) {
      assert.equal(auth, "Bearer ams_tok_123");
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
  };

  const started = await startEmailAuth("http://127.0.0.1:8787", "alice@firm.example", fetcher);
  assert.equal("ok" in started && started.challengeId, "chg_1");
  if ("ok" in started) {
    assert.equal(started.expiresInSec, 600);
    assert.equal(started.expiresAt, 1700000600);
  }

  const verified = await verifyEmailAuth(
    "http://127.0.0.1:8787",
    { challengeId: "chg_1", email: "alice@firm.example", code: "123456" },
    fetcher,
  );
  assert.equal("ok" in verified && verified.token, "ams_tok_123");
  if ("ok" in verified) assert.equal(verified.session.identity, "alice@firm.example");

  const sess = await fetchAuthSession("http://127.0.0.1:8787", "ams_tok_123", fetcher);
  assert.equal("ok" in sess && sess.session.identity, "alice@firm.example");

  const out = await logoutAuthSession("http://127.0.0.1:8787", "ams_tok_123", fetcher);
  assert.equal("ok" in out && out.ok, true);

  assert.equal(
    getOidcStartUrl("wss://collab.firm.example", "https://sequence.amalgative.com/"),
    "https://collab.firm.example/auth/oidc/start?redirect=https%3A%2F%2Fsequence.amalgative.com%2F",
  );
  assert.equal(getOidcStartUrl("ftp://invalid"), null);
});

test("serverInfo returns clear error objects on network failures and HTTP errors", async () => {
  const netErr = await fetchServerInfo("http://127.0.0.1:8787", async () => {
    throw new Error("ECONNREFUSED");
  });
  assert.match("error" in netErr ? netErr.error : "", /ECONNREFUSED/);

  const httpErr = await startEmailAuth("http://127.0.0.1:8787", "user@firm.example", async () =>
    new Response(JSON.stringify({ error: "rate limited" }), { status: 429 }),
  );
  assert.match("error" in httpErr ? httpErr.error : "", /\(HTTP 429\) — rate limited/);
});

test("getBrowserLoginUrl, listAuthSessions, and logoutOtherSessions support Server v0.2.4 flows", async () => {
  assert.equal(
    getBrowserLoginUrl("wss://collab.firm.example", "amalgative-sequence://auth"),
    "https://collab.firm.example/login?app_redirect=amalgative-sequence%3A%2F%2Fauth",
  );
  assert.equal(
    getBrowserLoginUrl("ws://127.0.0.1:8787", "http://127.0.0.1:4173/"),
    "http://127.0.0.1:8787/login?app_redirect=http%3A%2F%2F127.0.0.1%3A4173%2F",
  );
  assert.equal(getBrowserLoginUrl("http://127.0.0.1:8787"), "http://127.0.0.1:8787/login");
  assert.equal(getBrowserLoginUrl("ftp://bad"), null);

  const fetcher: Fetcher = async (url, init) => {
    const auth = (init.headers as Record<string, string> | undefined)?.authorization;
    assert.equal(auth, "Bearer ams_sess_1");
    if (url.endsWith("/auth/sessions")) {
      return new Response(
        JSON.stringify({
          sessions: [
            { id: "s1", provider: "oidc", current: true, lastSeen: 1700000000 },
            { id: "s2", provider: "email", current: false, lastSeen: 1699990000 },
          ],
        }),
        { status: 200 },
      );
    }
    if (url.endsWith("/auth/logout-others")) {
      return new Response(JSON.stringify({ ok: true, revoked: 2 }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  };

  const listed = await listAuthSessions("ws://127.0.0.1:8787", "ams_sess_1", fetcher);
  assert.equal("ok" in listed && listed.ok, true);
  if ("ok" in listed) {
    assert.equal(listed.sessions.length, 2);
    assert.equal(listed.sessions[0]!.current, true);
  }

  const revoked = await logoutOtherSessions("ws://127.0.0.1:8787", "ams_sess_1", fetcher);
  assert.equal("ok" in revoked && revoked.revoked, 2);
});

test("fetchServerInfo preserves optional additive capabilities.cloud metadata (Server v0.2.5+)", async () => {
  const payload = {
    name: "Amalgative Server",
    version: "0.2.5",
    rooms: 3,
    capabilities: {
      cloud: {
        hubNotifications: true,
        blobOffload: { enabled: true, maxInlineBytes: 262144 },
        oidcRoleMapping: ["entra", "google-workspace"],
      },
      customExtension: "enabled",
    },
  };
  const res = await fetchServerInfo("wss://cloud.amalgative.example", async () =>
    new Response(JSON.stringify(payload), { status: 200 }),
  );
  assert.equal("ok" in res && res.ok, true);
  if ("ok" in res) {
    assert.equal(res.info.version, "0.2.5");
    assert.equal(res.info.capabilities?.cloud?.hubNotifications, true);
    assert.equal(res.info.capabilities?.customExtension, "enabled");
  }
});

test("summarizeCloudCapabilities handles absent, disabled, and active cloud flags safely", () => {
  assert.deepEqual(summarizeCloudCapabilities(undefined), { enabled: false, features: [] });
  assert.deepEqual(summarizeCloudCapabilities({ cloud: {} }), { enabled: false, features: [] });
  assert.deepEqual(
    summarizeCloudCapabilities({
      cloud: { hubNotifications: false, blobOffload: { enabled: false }, emptyList: [] },
    }),
    { enabled: false, features: [] },
  );
  const summary = summarizeCloudCapabilities({
    cloud: {
      hubNotifications: true,
      blobOffload: { enabled: true, maxInlineBytes: 262144 },
      oidcRoleMapping: ["entra", "google-workspace"],
    },
  });
  assert.equal(summary.enabled, true);
  assert.deepEqual(summary.features, [
    "Hub notifications",
    "Blob offload",
    "Oidc role mapping (entra, google-workspace)",
  ]);
});

test("fetchServerInfo preserves additive deepLinks metadata (Server v0.2.13+)", async () => {
  const res = await fetchServerInfo("wss://cloud.amalgative.example", async () =>
    new Response(
      JSON.stringify({
        name: "Amalgative Server",
        version: "0.2.13",
        rooms: 4,
        deepLinks: { enabled: true, openPath: "/open/resource", scheme: "amalgative://open" },
      }),
      { status: 200 },
    ),
  );
  assert.equal("ok" in res && res.ok, true);
  if ("ok" in res) {
    assert.deepEqual(res.info.deepLinks, {
      enabled: true,
      openPath: "/open/resource",
      scheme: "amalgative://open",
    });
  }
});

test("fetchMySpaces supports Amalgative Server v0.2.14", async () => {
  const res = await fetchMySpaces("https://studio.example.com", "ams_test", async (url, init) => {
    assert.equal(String(url), "https://studio.example.com/me/spaces");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer ams_test");
    return new Response(JSON.stringify({ spaces: [{ id: "sp_1", kind: "sequence_room", label: "Canal Library" }] }), { status: 200 });
  });
  assert.equal("ok" in res && res.ok, true);
  if ("ok" in res) assert.equal(res.spaces[0]?.id, "sp_1");
});

test("fetchServerInfo parses Server v0.2.17/v0.2.19 services flags and formats 503 service disabled", async () => {
  const infoRes = await fetchServerInfo("https://studio.example.com", async () =>
    new Response(
      JSON.stringify({
        name: "amalgative-self-hosted",
        version: "0.2.19",
        rooms: 2,
        services: { sequence: true, record: false, mailDav: false, mcp: false, pkiRelay: false },
        mailIntegration: { enabled: false, caldavPath: "/caldav/team/", carddavPath: "/carddav/directory/" },
      }),
      { status: 200 },
    ),
  );
  assert.equal("ok" in infoRes && infoRes.ok, true);
  if ("ok" in infoRes) {
    assert.equal(infoRes.info.services?.sequence, true);
    assert.equal(infoRes.info.services?.record, false);
    assert.equal(infoRes.info.services?.mailDav, false);
    assert.equal(infoRes.info.services?.mcp, false);
    assert.equal(infoRes.info.mailIntegration?.caldavPath, "/caldav/team/");
  }

  const disabledRes = await fetchMySpaces("https://studio.example.com", "ams_test", async () =>
    new Response(JSON.stringify({ error: "service disabled", service: "mailDav" }), { status: 503 }),
  );
  assert.ok("error" in disabledRes);
  assert.match(disabledRes.error, /CalDAV & CardDAV service is disabled.*\/admin/i);

  const recordDisabled = await fetchMySpaces("https://studio.example.com", "ams_test", async () =>
    new Response(JSON.stringify({ error: "service disabled", service: "record" }), { status: 503 }),
  );
  assert.ok("error" in recordDisabled);
  assert.match(recordDisabled.error, /Record service is disabled.*\/admin/i);
});
