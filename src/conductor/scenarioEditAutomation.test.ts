/**
 * §11's time-based rules and §5.3's alerts while a scenario is open for editing (0.6.5).
 *
 * A rule acts on the programme and an alert reports on it; with a scenario on screen the rows and the
 * dates are a what-if's, and §4.10 says a scenario "does not notify anyone". So: a rule that comes due
 * while a scenario is open waits and runs on the LIVE schedule once back; an alert the scenario's dates
 * would raise is never filed — and the same change made live IS filed (the control).
 */

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { automationIdle, catchUpOnOpen, checkDue, startAutomation } from "./automation";
import { useSheetStore } from "../store/sheetStore";
import { useSettingsStore } from "../state/settingsStore";
import { useNotificationsStore, startAlertRecorder } from "../state/notificationsStore";
import { useAutomationStore } from "../state/automationStore";
import { appendRow, demoSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import { toDayIndex } from "../model/dates";
import { UTC_CLOCK } from "../engine/automation";
import type { Sheet } from "../model";

let T = 0;
const at = (date: string, hhmm = "00:00") => UTC_CLOCK.fromLocal(toDayIndex(date), Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)));
const stopAutomation = startAutomation({ now: () => T, clock: UTC_CLOCK, tickMs: 0 });
after(() => stopAutomation());

const store = () => useSheetStore.getState();
const SCN = "scn_recovery000000000000001";
const runs = () => store().sheet.automationRuns ?? [];

async function fresh(): Promise<Sheet> {
  await automationIdle();
  const base = demoSheet();
  const col = (system: string) => base.columns.find((c) => c.system === system)!.id;
  // A manual row that is OVERDUE once the data date passes its finish — a real alert transition.
  const survey = appendRow(base.rows, {
    [base.columns[0]!.id]: "Site survey",
    [col("duration")]: "2d",
    [col("scheduling")]: "manual",
    [col("start")]: "2026-01-22",
    [col("finish")]: "2026-01-23",
  });
  const sheet: Sheet = { ...base, rows: [...base.rows, survey], schedule: { ...base.schedule, dataDate: "2026-01-20" } };
  store().setSheet({ ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-19T00:00:00Z" })] });
  useAutomationStore.getState().clear();
  useNotificationsStore.getState().clear();
  useSettingsStore.getState().update((s) => ({
    ...s,
    automation: { askAboveRows: 25 },
    collab: { ...s.collab, identity: "ann" },
    notifications: { ...s.notifications, digest: "immediate", quietHours: false, hourlyCap: 200 },
  }));
  return store().sheet;
}

test("⛔ a time-based rule due while a scenario is open waits — and runs on the live schedule once back", async () => {
  await fresh();
  T = at("2026-03-02", "07:00");
  const saved = await conductor.dispatch("automation.save", {
    name: "Daily",
    trigger: { kind: "recurring", every: "day", time: "08:00" },
    actions: [{ kind: "alert", to: { owner: false, me: true }, message: "Morning" }],
  });
  assert.ok(saved.ok);
  catchUpOnOpen(T);
  store().editScenario(SCN);
  await checkDue(at("2026-03-02", "08:00"));
  assert.equal(runs().length, 0, "a rule ran while a what-if was on screen");
  store().stopEditingScenario();
  await checkDue(at("2026-03-02", "08:01"));
  assert.deepEqual(runs().map((r) => r.outcome), ["ran"], `back on the live schedule it ran, once (${JSON.stringify({ runs: runs(), catchUp: useAutomationStore.getState().catchUp, rules: store().sheet.automations })})`);
});

test("⛔ an alert the scenario's dates would raise is never filed — the same change made live is", async () => {
  await fresh();
  const notifications = () => useNotificationsStore.getState().notifications;
  const stop = startAlertRecorder(useSheetStore, { now: () => 1_800_000_000_000 });
  try {
    const later = (s: Sheet): Sheet => ({ ...s, schedule: { ...s.schedule, dataDate: "2026-01-27" } });
    store().editScenario(SCN);
    store().setSheet(later(store().sheet)); // the scenario's data date passes Site survey's finish
    assert.equal(store().sheet.schedule.dataDate, "2026-01-27", "the change landed in the scenario");
    assert.deepEqual(notifications(), [], "a what-if filed an alert");
    store().stopEditingScenario();
    assert.deepEqual(notifications(), [], "returning filed the what-if's alert");
    // ⚠ The control: the same change on the live schedule does fire, so the silence above is the
    // scenario's and not a fixture with nothing to say.
    store().setSheet(later(store().sheet));
    assert.ok(notifications().length > 0, "the fixture raises no alert, so this test cannot fail");
  } finally {
    stop();
  }
});
