import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { answerCatchUp, automationIdle, catchUpOnOpen, checkDue, qualityCompleted, sentenceNames, startAutomation } from "./automation";
import { useSheetStore } from "../store/sheetStore";
import { useSettingsStore } from "../state/settingsStore";
import { useNotificationsStore } from "../state/notificationsStore";
import { useAutomationStore } from "../state/automationStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { demoSheet } from "../model/factory";
import { toDayIndex } from "../model/dates";
import { AutomationRuleSchema } from "../model/automation";
import { ReportSchema } from "../model/report";
import { DashboardSchema } from "../model/dashboard";
import { PackSchema } from "../model/pack";
import { ResourceSchema } from "../model/resource";
import { newId } from "../model/ids";
import { UTC_CLOCK } from "../engine/automation";
import type { Sheet } from "../model";

/**
 * §11's runner at its EDGES — the 0.6.x mutation sweep's survivors, each pinned where the two versions
 * part: exactly ten minutes between checks, a rule saved after the file opened, a row deleted while
 * its run was queued, a second resource in the pool. Same doors and stores as `automationRunner.test.ts`.
 */

// ⚠ The runner is started with tickMs 0, and a timer here would keep this file's process alive for
//   ever — so setInterval is watched while it starts, and a call is RECORDED rather than obeyed.
const intervals: number[] = [];
const realSetInterval = globalThis.setInterval;
const watchIntervals = () => {
  globalThis.setInterval = ((_fn: () => void, ms?: number) => {
    intervals.push(ms ?? 0);
    return { watched: true } as unknown as ReturnType<typeof setInterval>;
  }) as unknown as typeof setInterval;
};
const unwatchIntervals = () => {
  globalThis.setInterval = realSetInterval;
};

let T = 0;
const at = (date: string, hhmm = "00:00") => UTC_CLOCK.fromLocal(toDayIndex(date), Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)));
watchIntervals();
const stopAutomation = startAutomation({ now: () => T, clock: UTC_CLOCK, tickMs: 0 });
unwatchIntervals();
after(() => stopAutomation());

const store = () => useSheetStore.getState();
const sheet = () => store().sheet;
const col = (name: string) => sheet().columns.find((c) => c.name === name)!;
const row = (name: string) => sheet().rows.find((r) => r.cells[sheet().columns[0]!.id] === name)!;
const cell = (rowName: string, colName: string) => row(rowName).cells[col(colName).id] ?? null;
const call = async (name: string, params: Record<string, unknown> = {}) => {
  const r = await conductor.dispatch(name, params);
  assert.ok(r.ok, `${name} failed to dispatch: ${!r.ok && r.error}`);
  return r.result as Record<string, unknown> & { error?: string };
};
const save = async (params: Record<string, unknown>) => {
  const r = await call("automation.save", params);
  assert.ok(r.saved, String(r.error));
  return String(r.saved);
};
const runs = () => sheet().automationRuns ?? [];
const setAskAbove = (n: number) => useSettingsStore.getState().update((s) => ({ ...s, automation: { askAboveRows: n }, collab: { ...s.collab, identity: "Ann" } }));
const only = (name: string) => ({ groups: [{ conditions: [{ columnId: sheet().columns[0]!.id, op: "equals", value: name }] }] });
const resource = (name: string) => ResourceSchema.parse({ id: newId("resource"), kind: "equipment", name });

beforeEach(async () => {
  await automationIdle();
  T = at("2026-03-02", "09:00");
  const s: Sheet = demoSheet();
  store().setSheet(s);
  store().addColumn("Status", "text");
  store().addColumn("Priority", "text");
  useAutomationStore.getState().clear();
  useNotificationsStore.setState({ notifications: [] });
  useResourcePoolStore.setState({ pool: [] });
  setAskAbove(25);
});

/* ───────────────────────────── names and what a run touched ───────────────────────────── */

test("⚠ sentenceNames resolves each id to ITS OWN report, dashboard, pack and resource", () => {
  const pool = [resource("Crane"), resource("Hoist")];
  useResourcePoolStore.setState({ pool });
  const reports = [ReportSchema.parse({ id: newId("report"), name: "Weekly" }), ReportSchema.parse({ id: newId("report"), name: "Monthly" })];
  const dashboards = [DashboardSchema.parse({ id: newId("dashboard"), name: "Board" }), DashboardSchema.parse({ id: newId("dashboard"), name: "Site" })];
  const packs = [PackSchema.parse({ id: newId("pack"), name: "Pack one" }), PackSchema.parse({ id: newId("pack"), name: "Pack two" })];
  const names = sentenceNames({ ...sheet(), reports, dashboards, packs });
  for (const i of [0, 1]) {
    assert.equal(names.report!(reports[i]!.id), reports[i]!.name);
    assert.equal(names.dashboard!(dashboards[i]!.id), dashboards[i]!.name);
    assert.equal(names.pack!(packs[i]!.id), packs[i]!.name);
    assert.equal(names.resource!(pool[i]!.id), pool[i]!.name);
  }
});

test("⚠ a run that locks rows records each lock, unlocked → locked", async () => {
  await save({ name: "Lock", trigger: { kind: "rowAdded" }, conditions: only("Excavate"), actions: [{ kind: "lockRow", locked: true }] });
  const r = await call("automation.run", { ruleId: sheet().automations![0]!.id });
  assert.equal(r.outcome, "ran");
  assert.deepEqual(runs().at(-1)!.changes, [{ rowId: row("Excavate").id, row: "Excavate", column: "Lock", before: "unlocked", after: "locked" }]);
});

test("⚠ assigning a resource: this one, beside one the row already has, and recorded by NAME", async () => {
  store().setResourcingEnabled(true);
  const [crane, hoist] = [resource("Crane"), resource("Hoist")];
  useResourcePoolStore.setState({ pool: [crane, hoist] });
  await call("resource.assign", { rowId: row("Excavate").id, resourceId: crane.id, units: 100 });
  assert.deepEqual((sheet().assignments[row("Excavate").id] ?? []).map((a) => a.resourceId), [crane.id], "control: the row already has the crane");
  await save({ name: "Hoist it", trigger: { kind: "valueChanged", columnId: col("Status").id }, actions: [{ kind: "assignResource", resourceId: hoist.id, units: 50 }] });
  store().setCell(row("Excavate").id, col("Status").id, "Lift");
  await automationIdle();
  assert.deepEqual((sheet().assignments[row("Excavate").id] ?? []).map((a) => a.resourceId), [crane.id, hoist.id], "another resource on the row is no reason to skip");
  assert.deepEqual(runs().at(-1)!.changes.filter((c) => c.column === "Resources"), [{ rowId: row("Excavate").id, row: "Excavate", column: "Resources", before: "Crane", after: "Crane, Hoist" }]);
  // …and fired again, it does not stack a duplicate of the one it already assigned.
  store().setCell(row("Excavate").id, col("Status").id, "Again");
  await automationIdle();
  assert.deepEqual((sheet().assignments[row("Excavate").id] ?? []).map((a) => a.resourceId), [crane.id, hoist.id]);
});

test("⚠ the only resource in the pool is assigned — found by its OWN id", async () => {
  store().setResourcingEnabled(true);
  const crane = resource("Crane");
  useResourcePoolStore.setState({ pool: [crane] });
  const id = await save({ name: "Crane", trigger: { kind: "rowAdded" }, conditions: only("Excavate"), actions: [{ kind: "assignResource", resourceId: crane.id, units: 100 }] });
  await call("automation.run", { ruleId: id });
  assert.deepEqual(runs().at(-1)!.problems, []);
  assert.deepEqual((sheet().assignments[row("Excavate").id] ?? []).map((a) => a.resourceId), [crane.id]);
});

test("⚠ a UNIQUE column refuses a rule's write that duplicates ANOTHER row's value", async () => {
  store().addColumn("Code", "text");
  store().setColumnValidation(col("Code").id, { unique: true });
  store().setCell(row("Blinding").id, col("Code").id, "X1");
  const id = await save({ name: "Code", trigger: { kind: "rowAdded" }, conditions: only("Excavate"), actions: [{ kind: "setCell", columnId: col("Code").id, value: "X1" }] });
  await call("automation.run", { ruleId: id });
  assert.equal(cell("Excavate", "Code"), null);
  assert.match(runs().at(-1)!.problems.join(), /must be unique/);
});

/* ───────────────────────────── the actions ───────────────────────────── */

test("⚠ an alert to YOU alone does not also go to the row's owner", async () => {
  store().setCell(row("Excavate").id, col("Owner").id, "Bob");
  await save({ name: "Tell me", trigger: { kind: "valueChanged", columnId: col("Status").id }, actions: [{ kind: "alert", to: { owner: false, me: true }, message: "{row} changed" }] });
  store().setCell(row("Excavate").id, col("Status").id, "Late");
  await automationIdle();
  const alerts = useNotificationsStore.getState().notifications.filter((n) => n.kind === "alert");
  assert.deepEqual(alerts.map((n) => n.recipient), ["Ann"]);
});

test("⚠ a comment on one row names it; on several, counts them", async () => {
  const one = await save({ name: "One", trigger: { kind: "rowAdded" }, conditions: only("Excavate"), actions: [{ kind: "comment", body: "Seen" }] });
  assert.deepEqual((await call("automation.run", { ruleId: one })).effects, ["Commented on Excavate"]);
  const all = await save({ name: "All", trigger: { kind: "rowAdded" }, actions: [{ kind: "comment", body: "Seen" }] });
  const n = sheet().rows.length;
  assert.deepEqual((await call("automation.run", { ruleId: all })).effects, [`Commented on ${n} rows`]);
});

test("⚠ a run that changed nothing and hit a problem is FAILED, not ran", async () => {
  const id = await save({ name: "Blocked", trigger: { kind: "rowAdded" }, conditions: only("Excavate"), actions: [{ kind: "setCell", columnId: col("Priority").id, value: "High" }] });
  await call("row.lock", { rowIds: [row("Excavate").id] });
  const r = await call("automation.run", { ruleId: id });
  assert.equal(r.outcome, "failed");
  assert.match(runs().at(-1)!.problems.join(), /locked/);
});

test("⚠ a rule with only sheet-level actions does not count rows against the ask-above limit", async () => {
  setAskAbove(1);
  const id = await save({ name: "Baseline", trigger: { kind: "rowAdded" }, actions: [{ kind: "baseline", name: "Auto" }] });
  const r = await call("automation.run", { ruleId: id });
  assert.ok(Number(r.rows) > 1, "control: it names more rows than the limit");
  assert.equal(r.outcome, "ran");
  assert.equal(useAutomationStore.getState().paused.length, 0);
});

/* ───────────────────────────── edits ───────────────────────────── */

test("⚠ a row deleted while its run waited in the queue is not acted on", async () => {
  await save({ name: "Prioritise", trigger: { kind: "valueChanged", columnId: col("Status").id }, actions: [{ kind: "setCell", columnId: col("Priority").id, value: "High" }] });
  const id = row("Excavate").id;
  store().setCell(id, col("Status").id, "Late");
  store().deleteRows([id]);
  await automationIdle();
  assert.equal(sheet().rows.some((r) => r.id === id), false, "control: the row is gone");
  assert.deepEqual(runs(), []);
});

test("⚠ an edit that triggers several rows says the first, and how many MORE", async () => {
  await save({ name: "Watch", trigger: { kind: "rowChanged", columnIds: [col("Status").id] }, actions: [{ kind: "comment", body: "x" }] });
  store().setCell(row("Excavate").id, col("Status").id, "a");
  await automationIdle();
  assert.equal(runs().at(-1)!.cause, "Status changed on Excavate");
  store().setCells([
    { rowId: row("Excavate").id, columnId: col("Status").id, value: "b" },
    { rowId: row("Blinding").id, columnId: col("Status").id, value: "b" },
  ] as never);
  await automationIdle();
  assert.equal(runs().at(-1)!.cause, "Status changed on Excavate, and 1 more");
});

/* ───────────────────────────── the clock ───────────────────────────── */

const daily = (extra: Record<string, unknown> = {}) =>
  save({ name: "Daily", trigger: { kind: "recurring", every: "day", time: "08:00" }, actions: [{ kind: "comment", body: "Morning" }], ...extra });

test("⚠ a rule saved AFTER the file opened counts from when it was saved, not from the beginning of time", async () => {
  T = at("2026-03-02", "07:55");
  catchUpOnOpen(T);
  T = at("2026-03-02", "07:58");
  await daily();
  await checkDue(at("2026-03-02", "08:00"));
  assert.equal(runs().at(-1)!.cause, "Came due 2026-03-02 08:00");
});

test("⚠ checks EXACTLY ten minutes apart are not a sleep — the rule runs; eleven minutes apart it is asked about", async () => {
  T = at("2026-03-02", "07:00");
  await daily();
  catchUpOnOpen(T);
  await checkDue(at("2026-03-02", "07:50"));
  await checkDue(at("2026-03-02", "08:00"));
  assert.deepEqual(runs().map((r) => r.outcome), ["ran"]);
  assert.equal(useAutomationStore.getState().catchUp ?? null, null);
  // The next morning: a check at 07:49, then none until 08:00 — eleven minutes.
  await checkDue(at("2026-03-03", "07:49"));
  await checkDue(at("2026-03-03", "08:00"));
  assert.deepEqual(runs().map((r) => r.outcome), ["ran"], "after a sleep it ASKS");
  assert.deepEqual((useAutomationStore.getState().catchUp ?? []).map((c) => c.ruleName), ["Daily"]);
});

test("⚠ a due rule whose conditions name no row is recorded SKIPPED, not run", async () => {
  T = at("2026-03-02", "07:00");
  await save({ name: "Nobody", trigger: { kind: "recurring", every: "day", time: "08:00" }, conditions: only("No such row"), actions: [{ kind: "lockRow", locked: true }] });
  catchUpOnOpen(T);
  await checkDue(at("2026-03-02", "08:00"));
  assert.deepEqual(runs().map((r) => r.outcome), ["skipped"]);
  assert.match(runs()[0]!.cause, /nothing matched its conditions/);
});

test("⚠ the catch-up question's last occurrence is the LATEST one", async () => {
  T = at("2026-03-02", "07:00");
  await daily();
  const asked = catchUpOnOpen(at("2026-03-05", "09:00"));
  assert.equal(asked[0]!.count, 4);
  assert.equal(asked[0]!.lastDue, at("2026-03-05", "08:00"));
});

/** A date column, two rows due on the 3rd and 4th, and a rule that fires at 08:00 on the day. */
async function dueDates(offsetDays = 0) {
  store().addColumn("Due", "date");
  store().setCell(row("Excavate").id, col("Due").id, "2026-03-03");
  store().setCell(row("Blinding").id, col("Due").id, "2026-03-04");
  T = at("2026-03-02", "07:00");
  return save({ name: "Reached", trigger: { kind: "dateReached", columnId: col("Due").id, offsetDays, time: "08:00" }, actions: [{ kind: "comment", body: "Due" }] });
}

test("⛔ a date column REACHED while open runs its rule on that row, named in the words of the column", async () => {
  await dueDates();
  catchUpOnOpen(at("2026-03-03", "07:55"));
  await checkDue(at("2026-03-03", "08:00"));
  const run = runs().at(-1)!;
  assert.equal(run.outcome, "ran");
  assert.deepEqual(run.rows, [row("Excavate").id]);
  assert.equal(run.cause, "1 row reached Due");
});

test("⚠ reached while CLOSED: asked with both rows and the later instant, and answered on exactly those rows", async () => {
  const id = await dueDates(-1);
  const asked = catchUpOnOpen(at("2026-03-05", "09:00"));
  assert.equal(asked[0]!.summary, "2 rows reached Due minus 1 day");
  assert.equal(asked[0]!.lastDue, at("2026-03-03", "08:00"));
  // One of the two is deleted before the person answers.
  store().deleteRows([row("Blinding").id]);
  await answerCatchUp([id]);
  assert.deepEqual(runs().at(-1)!.rows, [row("Excavate").id]);
});

test("⚠ a date moved into the past after opening is not 'reached' — even while another rule's question is pending", async () => {
  T = at("2026-03-01", "07:00");
  await daily();
  store().addColumn("Due", "date");
  await save({ name: "Reached", trigger: { kind: "dateReached", columnId: col("Due").id, time: "08:00" }, actions: [{ kind: "comment", body: "Due" }] });
  const asked = catchUpOnOpen(at("2026-03-05", "09:00"));
  assert.deepEqual(asked.map((a) => a.ruleName), ["Daily"], "control: only the daily rule is asked about");
  store().setCell(row("Excavate").id, col("Due").id, "2026-03-04");
  await checkDue(at("2026-03-05", "09:01"));
  assert.deepEqual(runs().filter((r) => r.ruleName === "Reached"), []);
});

test("⚠ a failing quality check runs the rule that listens for it", async () => {
  await save({ name: "On M3", trigger: { kind: "qualityCheck", check: "M3", onlyWhenFailing: true }, actions: [{ kind: "lockRow", locked: true }] });
  await qualityCompleted([{ ref: "M3", status: "fail", rows: [row("Excavate").id] }]);
  assert.deepEqual(sheet().lockedRows, [row("Excavate").id]);
});

test("⚠ Run now: a recurring rule without conditions acts on the SHEET; a date rule on every row", async () => {
  const sheetLevel = await daily();
  const r = await call("automation.run", { ruleId: sheetLevel });
  assert.equal(r.rows, 0);
  assert.deepEqual(r.effects, ["Commented on the sheet-level conversation"]);
  store().addColumn("Due", "date");
  const dated = await save({ name: "Reached", trigger: { kind: "dateReached", columnId: col("Due").id }, actions: [{ kind: "comment", body: "Due" }] });
  assert.equal((await call("automation.run", { ruleId: dated })).rows, sheet().rows.length);
});

test("⚠ a paused run answered YES skips a row deleted while it waited", async () => {
  setAskAbove(1);
  const id = await save({ name: "Lock all", trigger: { kind: "rowAdded" }, actions: [{ kind: "lockRow", locked: true }] });
  await call("automation.run", { ruleId: id });
  const pending = useAutomationStore.getState().paused[0]!;
  const gone = row("Blinding").id;
  assert.ok(pending.rows.includes(gone), "control: the paused run names the row");
  store().deleteRows([gone]);
  await call("automation.answer", { pausedId: pending.id, run: true });
  assert.equal(runs().at(-1)!.rows.includes(gone), false);
});

test("⚠ opening ANOTHER document while one is open asks about what came due in it", async () => {
  const other = demoSheet();
  const rule = AutomationRuleSchema.parse({ id: newId("automation"), name: "Their daily", trigger: { kind: "recurring", every: "day", time: "08:00" }, actions: [{ kind: "comment", body: "x" }], activeSince: at("2026-03-01", "09:00") });
  assert.ok(store().documentOpen, "control: a document is already open");
  store().setSheet({ ...other, automations: [rule] });
  assert.deepEqual((useAutomationStore.getState().catchUp ?? []).map((c) => c.ruleName), ["Their daily"]);
});

test("⚠ tickMs 0 starts NO timer; a positive tick starts one", () => {
  assert.deepEqual(intervals, [], "the runner above was started with tickMs 0");
  watchIntervals();
  try {
    const stop = startAutomation({ now: () => T, clock: UTC_CLOCK, tickMs: 5_000 });
    stop();
  } finally {
    unwatchIntervals();
  }
  assert.deepEqual(intervals, [5_000]);
});
