/**
 * §15.4's words — the status the person reads, and when closing the window mentions what is waiting.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { closeShouldMentionUnsent, refusalWords, syncStatusWords } from "./offlineChanges";

const base = { status: "live" as const, pendingCount: 0, sending: false, allSent: false, connectionError: null };

test("⛔ the status says offline and HOW MANY changes are waiting — singular and plural", () => {
  assert.equal(syncStatusWords({ ...base, status: "offline", pendingCount: 3 })?.text, "Offline — 3 changes not yet sent");
  assert.equal(syncStatusWords({ ...base, status: "offline", pendingCount: 1 })?.text, "Offline — 1 change not yet sent");
  assert.equal(syncStatusWords({ ...base, status: "offline" })?.text, "Offline — reconnecting");
  assert.equal(syncStatusWords({ ...base, status: "connecting", pendingCount: 2 })?.text, "Offline — 2 changes not yet sent");
  assert.equal(syncStatusWords({ ...base, status: "connecting" })?.text, "Connecting…");
});

test("⛔ Sending… while a backlog drains; All changes sent when it is done; nothing on an ordinary live session", () => {
  assert.equal(syncStatusWords({ ...base, sending: true, pendingCount: 40 })?.text, "Sending… 40 to go");
  assert.equal(syncStatusWords({ ...base, allSent: true })?.text, "All changes sent");
  assert.equal(syncStatusWords(base), null, "a permanent badge on a healthy session is noise");
  assert.equal(syncStatusWords({ ...base, pendingCount: 1 }), null, "a live edit in flight for milliseconds is not news");
});

test("⛔ a refused connection says WHY, in words, with what is waiting", () => {
  const w = syncStatusWords({ ...base, status: "refused", pendingCount: 2, connectionError: { code: "unauthorized", message: "x" } });
  assert.equal(w?.text, "Not connected — the server no longer accepts your join code or identity for this room. 2 changes not yet sent");
});

test("⚠ after leaving the room, what is waiting is still counted — and when it will go", () => {
  assert.equal(
    syncStatusWords({ ...base, status: "idle", pendingCount: 2 })?.text,
    "2 changes not yet sent — they will be sent when you connect to this room again",
  );
  assert.equal(syncStatusWords({ ...base, status: "idle" }), null);
});

test("⛔ closing mentions waiting changes when offline or replaying — never for a live edit in flight", () => {
  assert.equal(closeShouldMentionUnsent({ status: "offline", pendingCount: 1, sending: false }), true);
  assert.equal(closeShouldMentionUnsent({ status: "refused", pendingCount: 1, sending: false }), true);
  assert.equal(closeShouldMentionUnsent({ status: "idle", pendingCount: 1, sending: false }), true);
  assert.equal(closeShouldMentionUnsent({ status: "live", pendingCount: 30, sending: true }), true);
  assert.equal(closeShouldMentionUnsent({ status: "live", pendingCount: 1, sending: false }), false);
  assert.equal(closeShouldMentionUnsent({ status: "offline", pendingCount: 0, sending: false }), false);
});

test("a refusal is said in plain words — the deleted column, the deleted row, the lost permission, a frame refused whole", () => {
  assert.match(refusalWords("column-deleted"), /column was deleted by a colleague/);
  assert.match(refusalWords("row-deleted"), /colleague deleted that row/);
  assert.match(refusalWords("role"), /your role on this schedule/);
  assert.match(refusalWords("server:rate_limited", "slow down"), /error each time it was sent \(slow down\)/);
  assert.match(refusalWords("something-new"), /\(something-new\)/, "an unknown reason is still said, not hidden");
});
