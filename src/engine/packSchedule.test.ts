import { test } from "node:test";
import assert from "node:assert/strict";
import { PackSchema } from "../model/pack";
import { computeNextPackDue, dueScheduledPacks } from "./packSchedule";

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
