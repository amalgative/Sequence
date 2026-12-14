import { test } from "node:test";
import assert from "node:assert/strict";
import { advanceByCadence, evaluateDataDateCadence } from "./dataDateCadence";
import { createRow, createScheduleSheet } from "../model/factory";
import { useSheetStore } from "../store/sheetStore";
import { useSettingsStore } from "../state/settingsStore";
import { conductor } from "../conductor/actions";

test("advanceByCadence computes weekly, fortnightly, and month-clamped monthly dates", () => {
  assert.equal(advanceByCadence("2026-01-12", "weekly"), "2026-01-19");
  assert.equal(advanceByCadence("2026-01-12", "fortnightly"), "2026-01-26");
  // Non-leap Feb clamps Jan 31 → Feb 28; leap Feb (2024) clamps Jan 31 → Feb 29.
  assert.equal(advanceByCadence("2026-01-31", "monthly"), "2026-02-28");
  assert.equal(advanceByCadence("2024-01-31", "monthly"), "2024-02-29");
  assert.equal(advanceByCadence("2026-12-15", "monthly"), "2027-01-15");
});

test("evaluateDataDateCadence classifies unconfigured, noDataDate, onTrack, dueToday, and overdue", () => {
  assert.deepEqual(evaluateDataDateCadence("2026-03-01", "none", "2026-03-20"), {
    cadence: "none",
    currentDataDate: "2026-03-01",
    nextDate: null,
    overdueDays: 0,
    status: "unconfigured",
  });

  assert.deepEqual(evaluateDataDateCadence(null, "weekly", "2026-03-20"), {
    cadence: "weekly",
    currentDataDate: null,
    nextDate: "2026-03-20",
    overdueDays: 0,
    status: "noDataDate",
  });

  assert.equal(evaluateDataDateCadence("2026-03-01", "weekly", "2026-03-07").status, "onTrack");
  assert.deepEqual(evaluateDataDateCadence("2026-03-01", "weekly", "2026-03-08"), {
    cadence: "weekly",
    currentDataDate: "2026-03-01",
    nextDate: "2026-03-08",
    overdueDays: 0,
    status: "dueToday",
  });

  assert.deepEqual(evaluateDataDateCadence("2026-03-01", "weekly", "2026-03-11"), {
    cadence: "weekly",
    currentDataDate: "2026-03-01",
    nextDate: "2026-03-08",
    overdueDays: 3,
    status: "overdue",
  });
});

test("schedule.dataDateCadence reports status and affected rows under configured cadence", async () => {
  const base = createScheduleSheet("Cadence test");
  const nameId = base.columns[0]!.id;
  const durId = base.columns.find((c) => c.system === "duration")!.id;
  const startId = base.columns.find((c) => c.system === "start")!.id;
  const sheet = {
    ...base,
    schedule: { ...base.schedule, start: "2026-03-02", dataDate: "2026-03-02" },
    rows: [createRow({ [nameId]: "Site prep", [durId]: "5d", [startId]: "2026-03-02" })],
  };

  const prev = useSettingsStore.getState().user;
  useSheetStore.getState().setSheet(sheet);
  try {
    useSettingsStore.getState().update((s) => ({
      ...s,
      progress: { ...s.progress, dataDateCadence: "weekly" },
    }));
    const dispatchRes = await conductor.dispatch("schedule.dataDateCadence", {
      asOf: "2026-03-12",
    });
    assert.equal(dispatchRes.ok, true);
    const res = dispatchRes.result as {
      cadence: string;
      currentDataDate: string | null;
      nextDate: string | null;
      overdueDays: number;
      status: string;
      affectedRows: number | null;
    };
    assert.equal(res.cadence, "weekly");
    assert.equal(res.currentDataDate, "2026-03-02");
    assert.equal(res.nextDate, "2026-03-09");
    assert.equal(res.overdueDays, 3);
    assert.equal(res.status, "overdue");
    assert.equal(typeof res.affectedRows, "number");
  } finally {
    useSettingsStore.getState().setSettings(prev);
  }
});
