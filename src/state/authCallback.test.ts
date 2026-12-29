import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildResourceOpenUrl,
  davUrlsForServer,
  defaultAppRedirect,
  extractAuthTokenFromHash,
  extractConnectUriFromSearch,
  extractDeepLinkFromSearch,
  isSafeExternalLinkUrl,
  parseConnectUri,
  parseDeepLinkUri,
} from "./authCallback";

test("extractAuthTokenFromHash accepts valid ams_ tokens and rejects empty or non-ams tokens", () => {
  assert.equal(extractAuthTokenFromHash("#token=ams_abc_123"), "ams_abc_123");
  assert.equal(extractAuthTokenFromHash("#foo=bar&token=ams_xyz%2B9"), "ams_xyz+9");
  assert.equal(extractAuthTokenFromHash("token=ams_plain"), "ams_plain");
  assert.equal(extractAuthTokenFromHash("#token=not_vouched"), null);
  assert.equal(extractAuthTokenFromHash("#other=1"), null);
  assert.equal(extractAuthTokenFromHash(""), null);
});

test("defaultAppRedirect picks desktop scheme or loopback web origin", () => {
  assert.equal(defaultAppRedirect(true, { origin: "http://127.0.0.1:4173", pathname: "/" }), "amalgative-sequence://auth");
  assert.equal(defaultAppRedirect(false, { origin: "http://127.0.0.1:4173", pathname: "/" }), "http://127.0.0.1:4173/");
  assert.equal(defaultAppRedirect(false, { origin: "http://localhost:1450", pathname: "/app" }), "http://localhost:1450/app");
  assert.equal(defaultAppRedirect(false, { origin: "https://sequence.amalgative.com", pathname: "/" }), "");
});

test("parseConnectUri and extractConnectUriFromSearch validate pairing URIs and protocols", () => {
  assert.deepEqual(
    parseConnectUri("amalgative://connect?url=https%3A%2F%2Fcloud.example.com%2F&room=canal"),
    { serverUrl: "https://cloud.example.com", room: "canal" },
  );
  assert.deepEqual(
    parseConnectUri("wss://collab.example.com/ws/"),
    { serverUrl: "wss://collab.example.com/ws" },
  );
  assert.deepEqual(
    parseConnectUri("http://127.0.0.1:8080/"),
    { serverUrl: "http://127.0.0.1:8080" },
  );
  assert.deepEqual(
    parseConnectUri("amalgative://connect?url=ws%3A%2F%2F127.0.0.1%3A8080"),
    { serverUrl: "ws://127.0.0.1:8080" },
  );
  assert.equal(parseConnectUri("amalgative://wrong?url=https%3A%2F%2Fcloud.example.com"), null);
  assert.equal(parseConnectUri("amalgative://connect?url=javascript%3Aalert(1)"), null);
  assert.equal(parseConnectUri("ftp://example.com"), null);
  assert.deepEqual(
    extractConnectUriFromSearch("?connect=amalgative%3A%2F%2Fconnect%3Furl%3Dhttps%253A%252F%252Fcloud.example.com"),
    { serverUrl: "https://cloud.example.com" },
  );
  assert.equal(extractConnectUriFromSearch("?other=1"), null);
});

test("buildResourceOpenUrl emits cross-app, app-specific, and web handoff URLs (Server v0.2.13+)", () => {
  const seq = buildResourceOpenUrl(
    "wss://cloud.example.com/ws",
    { kind: "sequence_room", id: "canal-dd", code: "CD", label: "Canal DD" },
    { openPath: "/open/resource", scheme: "amalgative://open" },
  );
  assert.equal(seq.openUrl, "amalgative://open?kind=sequence_room&id=canal-dd&code=CD&label=Canal+DD");
  assert.equal(seq.appUrl, "amalgative-sequence://open?kind=sequence_room&id=canal-dd&code=CD&label=Canal+DD");
  assert.equal(seq.webOpenUrl, "https://cloud.example.com/open/resource?kind=sequence_room&id=canal-dd&code=CD&label=Canal+DD");

  assert.ok(buildResourceOpenUrl(null, { kind: "planroom", id: "pr_1" }).appUrl.startsWith("amalgative-redline://open?"));
  assert.ok(buildResourceOpenUrl(null, { kind: "huddle", id: "hd_1" }).appUrl.startsWith("amalgative-redline://open?"));
  assert.ok(buildResourceOpenUrl(null, { kind: "draft_space", id: "dr_1" }).appUrl.startsWith("amalgative-draft://open?"));
  assert.equal(buildResourceOpenUrl("", { kind: "sequence_room", id: "r1" }).webOpenUrl, null);
});

test("parseDeepLinkUri, extractDeepLinkFromSearch, and isSafeExternalLinkUrl validate deep links safely", () => {
  assert.deepEqual(
    parseDeepLinkUri("amalgative://open?kind=sequence_room&id=room-42&label=Schedule"),
    { kind: "sequence_room", id: "room-42", label: "Schedule" },
  );
  assert.deepEqual(
    parseDeepLinkUri("amalgative-draft://open?kind=draft_space&id=ds-7&code=A1"),
    { kind: "draft_space", id: "ds-7", code: "A1" },
  );
  assert.deepEqual(
    parseDeepLinkUri("https://cloud.example.com/open/resource?kind=planroom&id=pr-9"),
    { kind: "planroom", id: "pr-9" },
  );
  assert.equal(parseDeepLinkUri("amalgative://open?kind=unknown&id=1"), null);
  assert.equal(parseDeepLinkUri("amalgative://open?kind=huddle"), null);
  assert.equal(parseDeepLinkUri("javascript:alert(1)"), null);

  assert.deepEqual(
    extractDeepLinkFromSearch("?open=amalgative%3A%2F%2Fopen%3Fkind%3Dsequence_room%26id%3Dabc"),
    { kind: "sequence_room", id: "abc" },
  );
  assert.deepEqual(
    extractDeepLinkFromSearch("?kind=huddle&id=h-123"),
    { kind: "huddle", id: "h-123" },
  );

  assert.equal(isSafeExternalLinkUrl("https://cloud.example.com/open/resource?kind=sequence_room&id=1"), true);
  assert.equal(isSafeExternalLinkUrl("amalgative://open?kind=sequence_room&id=1"), true);
  assert.equal(isSafeExternalLinkUrl("amalgative-sequence://open?kind=sequence_room&id=1"), true);
  assert.equal(isSafeExternalLinkUrl("javascript:alert(1)"), false);
  assert.equal(isSafeExternalLinkUrl("data:text/html,<script>"), false);
  assert.equal(isSafeExternalLinkUrl(""), false);
  assert.equal(isSafeExternalLinkUrl("amalgative-mail://open?kind=mail_thread&id=m-1"), true);
  assert.deepEqual(
    extractDeepLinkFromSearch("?kind=sign_request&id=sr-9"),
    { kind: "sign_request", id: "sr-9" },
  );
  assert.deepEqual(
    extractDeepLinkFromSearch("?kind=mail_thread&id=mt-4"),
    { kind: "mail_thread", id: "mt-4" },
  );
  const rec = buildResourceOpenUrl(
    "wss://cloud.example.com/ws",
    { kind: "record_job", id: "job-42", label: "Canal Job" },
    { openPath: "/open/resource", scheme: "amalgative://open" },
  );
  assert.equal(rec.appUrl, "amalgative-record://open?kind=record_job&id=job-42&label=Canal+Job");
  assert.equal(rec.webOpenUrl, "https://cloud.example.com/open/resource?kind=record_job&id=job-42&label=Canal+Job");
  assert.equal(isSafeExternalLinkUrl("amalgative-record://open?kind=record_job&id=job-42"), true);
  assert.deepEqual(
    parseDeepLinkUri("amalgative-record://open?kind=record_job&id=job-42"),
    { kind: "record_job", id: "job-42" },
  );
  assert.deepEqual(
    extractDeepLinkFromSearch("?kind=record_job&id=job-42"),
    { kind: "record_job", id: "job-42" },
  );
  assert.deepEqual(
    parseDeepLinkUri("https://cloud.example.com/open/resource/?kind=record_job&id=job-99"),
    { kind: "record_job", id: "job-99" },
  );
  assert.equal(parseDeepLinkUri("amalgative-record://invalid?kind=record_job&id=1"), null);
  const recWs = buildResourceOpenUrl(
    "wss://cloud.example.com/ws",
    { kind: "record_workspace", id: "ws-canal", label: "Canal Workspace" },
    { openPath: "/open/resource", scheme: "amalgative://open" },
  );
  assert.equal(recWs.appUrl, "amalgative-record://open?kind=record_workspace&id=ws-canal&label=Canal+Workspace");
  assert.equal(recWs.webOpenUrl, "https://cloud.example.com/open/resource?kind=record_workspace&id=ws-canal&label=Canal+Workspace");
  assert.deepEqual(
    parseDeepLinkUri("amalgative-record://open?kind=record_workspace&id=ws-canal"),
    { kind: "record_workspace", id: "ws-canal" },
  );
  assert.deepEqual(
    extractDeepLinkFromSearch("?kind=record_workspace&id=ws-canal"),
    { kind: "record_workspace", id: "ws-canal" },
  );
});

test("davUrlsForServer returns read-only CalDAV/CardDAV URLs for Amalgative Server v0.2.14", () => {
  assert.deepEqual(davUrlsForServer("wss://studio.example.com/ws"), {
    caldavUrl: "https://studio.example.com/caldav/team/",
    carddavUrl: "https://studio.example.com/carddav/directory/",
  });
  assert.equal(davUrlsForServer(""), null);
});
