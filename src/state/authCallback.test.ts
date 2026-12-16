import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultAppRedirect, extractAuthTokenFromHash } from "./authCallback";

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
