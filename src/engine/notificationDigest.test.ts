import { test } from "node:test";
import assert from "node:assert/strict";
import { NotificationSchema } from "../model/notification";
import { summarizeHeldDigest } from "./notificationDigest";

test("summarizeHeldDigest counts held notifications by reason, formats quiet hours, and builds plainText", () => {
  const at = new Date(2026, 6, 10, 22, 30, 0).getTime(); // 22:30 local
  const notifications = [
    NotificationSchema.parse({
      id: "ntf_1",
      at: at - 60_000,
      kind: "mention",
      recipient: "alex",
      actor: "ann",
      rowId: "row_1",
      commentId: "cmt_1",
      cause: "ann mentioned you in a row you follow",
      heldFor: "quietHours",
    }),
    NotificationSchema.parse({
      id: "ntf_2",
      at: at - 30_000,
      kind: "reply",
      recipient: "alex",
      actor: "bob",
      rowId: "row_2",
      commentId: "cmt_2",
      cause: "bob replied in a thread you are in, on a row you follow",
      heldFor: "cap",
    }),
    NotificationSchema.parse({
      id: "ntf_3",
      at: at - 10_000,
      kind: "comment",
      recipient: "alex",
      actor: "sam",
      rowId: null,
      commentId: "cmt_3",
      cause: "sam commented in the sheet conversation",
      heldFor: null,
    }),
    NotificationSchema.parse({
      id: "ntf_4",
      at: at - 5_000,
      kind: "mention",
      recipient: "other",
      actor: "ann",
      rowId: "row_1",
      commentId: "cmt_4",
      cause: "ann mentioned you in a row you follow",
      heldFor: "cadence",
    }),
  ];

  const summary = summarizeHeldDigest({
    notifications,
    recipient: "alex",
    cadence: "daily",
    quietHours: { enabled: true, startMinute: 20 * 60, endMinute: 7 * 60 },
    hourlyCap: 20,
    now: at,
  });

  assert.equal(summary.heldCount, 2);
  assert.deepEqual(summary.byReason, { cap: 1, quietHours: 1, cadence: 0 });
  assert.equal(summary.quietActiveNow, true);
  assert.equal(summary.quietHoursText, "20:00–07:00 local (active now)");
  assert.match(summary.plainText, /Held notifications: 2/);
  assert.match(summary.plainText, /\[quietHours\] ann mentioned you/);
  assert.match(summary.plainText, /\[cap\] bob replied/);
  assert.doesNotMatch(summary.plainText, /sam commented/);
});
