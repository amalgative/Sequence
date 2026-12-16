import { test } from "node:test";
import assert from "node:assert/strict";
import { appendRow, createScheduleSheet } from "../model/factory";
import { encodeLink } from "../model/predecessorCell";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { useSettingsStore } from "../state/settingsStore";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "./actions";

function resetMultiSheetProject() {
  const s1 = createScheduleSheet("Design");
  const name1 = s1.columns[0].id;
  const dur1 = s1.columns.find((c) => c.system === "duration")!.id;
  s1.rows = [
    appendRow([], { [name1]: "Concept", [dur1]: "4d" }),
    appendRow([], { [name1]: "Permit", [dur1]: "3d" }),
  ];

  const s2 = createScheduleSheet("Site Works");
  const name2 = s2.columns[0].id;
  const dur2 = s2.columns.find((c) => c.system === "duration")!.id;
  const pred2 = s2.columns.find((c) => c.system === "predecessors")!.id;
  s2.rows = [
    appendRow([], {
      [name2]: "Mobilize",
      [dur2]: "5d",
      [pred2]: [encodeLink({ from: s1.rows[1].id, fromSheetId: s1.id, type: "FS", lagDays: 1 })],
    }),
  ];

  const s3 = createScheduleSheet("Register Only");
  s3.scheduleEnabled = false;

  useSheetStore.getState().openProject([s1, s2, s3], s1.id, {});
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useSettingsStore.getState().applyWorkspace({});
  useSettingsStore.getState().applyProject({});
  return { s1, s2, s3 };
}

test("project.syncConventions aligns calendar, data date, start, critical threshold, and skips unscheduled sheets", async () => {
  const { s1, s2, s3 } = resetMultiSheetProject();
  const cal6Day = {
    id: "cal_6day",
    name: "Six-Day Site",
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const,
    hoursPerDay: 9,
    exceptions: [],
  };
  const st = useSheetStore.getState();
  st.setCalendars([{ ...cal6Day, workdays: [...cal6Day.workdays] }]);
  st.setProjectCalendar({ ...cal6Day, workdays: [...cal6Day.workdays] });
  st.setCriticalThreshold(3);
  st.setHourPrecision(true);

  const res = await conductor.dispatch("project.syncConventions", {});
  assert.equal(res.ok, true);
  if (!res.ok) return;
  const payload = res.result as { syncedSheets: number; names: string[] };
  assert.equal(payload.syncedSheets, 1);
  assert.deepEqual(payload.names, [s2.name]);

  const after = useSheetStore.getState().sheets;
  const aligned2 = after.find((x) => x.id === s2.id)!;
  const untouched3 = after.find((x) => x.id === s3.id)!;

  assert.equal(aligned2.schedule.criticalThresholdDays, 3);
  assert.equal(aligned2.schedule.hourPrecision, true);
  assert.equal(aligned2.schedule.projectCalendar?.id, "cal_6day");
  assert.equal(aligned2.schedule.calendars?.some((c) => c.id === "cal_6day"), true);

  // Unscheduled sheet was skipped by syncConventions (custom calendar list not merged onto non-scheduled sheet)
  assert.equal(untouched3.scheduleEnabled, false);
  assert.equal(untouched3.schedule.calendars?.some((c) => c.id === "cal_6day") ?? false, false);
  assert.equal(s1.id, useSheetStore.getState().sheet.id);
});

test("project.takeBaseline captures a synchronized baseline across every scheduled sheet with cross-sheet CPM dates", async () => {
  const { s1, s2, s3 } = resetMultiSheetProject();

  const res = await conductor.dispatch("project.takeBaseline", {
    name: "IFC Baseline",
    takenAt: "2026-04-01T08:00:00.000Z",
    takenBy: "lead@example.com",
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  const out = res.result as { name: string; sheetCount: number; sheets: string[] };
  assert.equal(out.name, "IFC Baseline");
  assert.equal(out.sheetCount, 2);
  assert.deepEqual(out.sheets, [s1.name, s2.name]);

  const sheets = useSheetStore.getState().sheets;
  const b1 = sheets.find((x) => x.id === s1.id)!.baselines;
  const b2 = sheets.find((x) => x.id === s2.id)!.baselines;
  const b3 = sheets.find((x) => x.id === s3.id)!.baselines;

  assert.equal(b1.length, 1);
  assert.equal(b2.length, 1);
  assert.equal(b3.length, 0);
  assert.equal(b1[0]!.name, "IFC Baseline");
  assert.equal(b2[0]!.name, "IFC Baseline");
  assert.equal(b1[0]!.takenAt, "2026-04-01T08:00:00.000Z");
  assert.equal(b2[0]!.takenAt, "2026-04-01T08:00:00.000Z");
  assert.equal(b2[0]!.takenBy, "lead@example.com");

  // Cross-sheet link pushed Mobilize (s2 row 0) later than Permit (s1 row 1)
  const permitFinish = b1[0]!.rows[s1.rows[1].id]!.finish;
  const mobStart = b2[0]!.rows[s2.rows[0].id]!.start;
  assert.ok(mobStart > permitFinish, `expected ${mobStart} > ${permitFinish}`);
});
