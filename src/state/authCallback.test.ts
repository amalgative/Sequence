import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultAppRedirect, extractAuthTokenFromHash, extractConnectUriFromSearch, parseConnectUri } from "./authCallback";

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
  assert.equal(parseConnectUri("amalgative://connect?url=javascript%3Aalert(1)"), null);
  assert.equal(parseConnectUri("ftp://example.com"), null);
  assert.deepEqual(
    extractConnectUriFromSearch("?connect=amalgative%3A%2F%2Fconnect%3Furl%3Dhttps%253A%252F%252Fcloud.example.com"),
    { serverUrl: "https://cloud.example.com" },
  );
  assert.equal(extractConnectUriFromSearch("?other=1"), null);
});
