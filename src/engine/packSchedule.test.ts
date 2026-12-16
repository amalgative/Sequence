import { test } from "node:test";
import assert from "node:assert/strict";
import { PackSchema } from "../model/pack";
import { buildPackDeliveryPayload, computeNextPackDue, deliverPackWebhook, dueScheduledPacks, validateWebhookUrl } from "./packSchedule";

test("computeNextPackDue calculates daily, weekly, fortnightly, and clamped monthly UTC timestamps", () => {
  assert.equal(
    computeNextPackDue({ enabled: false, cadence: "daily", dayOfWeek: 1, dayOfMonth: 1, timeUtc: "08:00" }, "2026-06-10T07:00:00.000Z"),
    null,
  );
  assert.equal(
    computeNextPackDue({ enabled: true, cadence: "daily", dayOfWeek: 1, dayOfMonth: 1, timeUtc: "08:00" }, "2026-06-10T07:00:00.000Z"),
    "2026-06-10T08:00:00.000Z",
  );
  assert.equal(
    computeNextPackDue({ enabled: true, cadence: "daily", dayOfWeek: 1, dayOfMonth: 1, timeUtc: "08:00" }, "2026-06-10T09:00:00.000Z"),
    "2026-06-11T08:00:00.000Z",
  );
  // 2026-06-10 is Wednesday (dow 3); next Monday (dow 1) is 2026-06-15
  assert.equal(
    computeNextPackDue({ enabled: true, cadence: "weekly", dayOfWeek: 1, dayOfMonth: 1, timeUtc: "08:00" }, "2026-06-10T10:00:00.000Z"),
    "2026-06-15T08:00:00.000Z",
  );
  // On Monday past 08:00, fortnightly advances 14 days
  assert.equal(
    computeNextPackDue({ enabled: true, cadence: "fortnightly", dayOfWeek: 1, dayOfMonth: 1, timeUtc: "08:00" }, "2026-06-15T09:00:00.000Z"),
    "2026-06-29T08:00:00.000Z",
  );
  // Monthly clamps to 28 in February
  assert.equal(
    computeNextPackDue({ enabled: true, cadence: "monthly", dayOfWeek: 1, dayOfMonth: 28, timeUtc: "09:30" }, "2026-02-01T00:00:00.000Z"),
    "2026-02-28T09:30:00.000Z",
  );
});

test("dueScheduledPacks filters enabled packs whose nextDueAt is <= nowIso", () => {
  const due = PackSchema.parse({
    id: "pck_1",
    name: "Weekly Board Pack",
    parts: [],
    schedule: { enabled: true, cadence: "weekly", dayOfWeek: 1, dayOfMonth: 1, timeUtc: "08:00", recipients: ["pm@example.com"], nextDueAt: "2026-06-10T08:00:00.000Z" },
  });
  const future = PackSchema.parse({
    id: "pck_2",
    name: "Future Pack",
    parts: [],
    schedule: { enabled: true, cadence: "weekly", dayOfWeek: 5, dayOfMonth: 1, timeUtc: "08:00", recipients: [], nextDueAt: "2026-06-12T08:00:00.000Z" },
  });
  const paused = PackSchema.parse({
    id: "pck_3",
    name: "Paused Pack",
    parts: [],
    schedule: { enabled: false, cadence: "daily", dayOfWeek: 1, dayOfMonth: 1, timeUtc: "08:00", recipients: [], nextDueAt: "2026-06-01T08:00:00.000Z" },
  });
  const result = dueScheduledPacks([due, future, paused], "2026-06-10T10:00:00.000Z");
  assert.deepEqual(result.map((p) => p.id), ["pck_1"]);
});

test("validateWebhookUrl requires https:// or loopback http://", () => {
  assert.deepEqual(validateWebhookUrl("https://hooks.example.com/pack"), {
    ok: true,
    url: "https://hooks.example.com/pack",
  });
  assert.equal(validateWebhookUrl("http://127.0.0.1:8787/hook").ok, true);
  assert.equal(validateWebhookUrl("http://localhost:3000/hook").ok, true);
  assert.equal(validateWebhookUrl("http://hooks.example.com/pack").ok, false);
  assert.equal(validateWebhookUrl("not a url").ok, false);
  assert.equal(validateWebhookUrl("   ").ok, false);
});

test("buildPackDeliveryPayload and deliverPackWebhook POST structured pack metadata", async () => {
  const pack = PackSchema.parse({
    id: "pck_wh",
    name: "Executive Pack",
    parts: [],
    schedule: {
      enabled: true,
      cadence: "weekly",
      recipients: ["lead@example.com"],
      deliveryMode: "webhook",
      webhookUrl: "https://hooks.example.com/sequence",
    },
  });
  const payload = buildPackDeliveryPayload({
    sheetId: "sht_1",
    sheetTitle: "Tower Alpha",
    pack,
    producedAt: "2026-06-10T08:00:00.000Z",
    snapshotId: "snp_1",
    snapshotName: "Executive Pack #1",
    pages: 6,
    dataDate: "2026-06-10",
    problems: [],
  });
  assert.equal(payload.kind, "sequence.reportPack.v1");
  assert.equal(payload.pages, 6);

  let capturedBody = "";
  const okRes = await deliverPackWebhook("https://hooks.example.com/sequence", payload, async (_url, init) => {
    capturedBody = String(init.body ?? "");
    return new Response(JSON.stringify({ received: true }), { status: 202 });
  });
  assert.deepEqual(okRes, { ok: true, status: 202 });
  assert.equal(JSON.parse(capturedBody).snapshotId, "snp_1");

  const errRes = await deliverPackWebhook("https://hooks.example.com/sequence", payload, async () =>
    new Response("bad gateway", { status: 502 }),
  );
  assert.equal(errRes.ok, false);
  if (!errRes.ok) assert.match(errRes.error, /HTTP 502/);
});
