import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { automationIdle, catchUpOnOpen, checkDue, startAutomation } from "./automation";
import { useSheetStore } from "../store/sheetStore";
import { useSettingsStore } from "../state/settingsStore";
import { useNotificationsStore } from "../state/notificationsStore";
import { useAutomationStore } from "../state/automationStore";
import { demoSheet } from "../model/factory";
import { toDayIndex } from "../model/dates";
import { UTC_CLOCK } from "../engine/automation";
import type { Sheet } from "../model";

/**
 * §11's runner end to end, through the CONDUCTOR — the doors the panel and an agent use — against the
 * real store, so "one undo step" and "lands in history" are the store's own behaviour, not a model of it.
 */

let T = 0;
const at = (date: string, hhmm = "00:00") => UTC_CLOCK.fromLocal(toDayIndex(date), Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)));
// ⚠ Stopped at the end, so a runner that started a timer anyway ends in a failed test rather than
//   a file that never exits (`automationRunnerEdges.test.ts` holds tickMs 0 to no timer at all).
const stopAutomation = startAutomation({ now: () => T, clock: UTC_CLOCK, tickMs: 0 });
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
const runs = () => sheet().automationRuns ?? [];
const setAskAbove = (n: number) => useSettingsStore.getState().update((s) => ({ ...s, automation: { askAboveRows: n }, collab: { ...s.collab, identity: "Ann" } }));

beforeEach(async () => {
  await automationIdle();
  T = at("2026-03-02", "09:00");
  const s: Sheet = demoSheet();
  store().setSheet(s);
  store().addColumn("Status", "text");
  store().addColumn("Priority", "text");
  useAutomationStore.getState().clear();
  useNotificationsStore.setState({ notifications: [] });
  setAskAbove(25);
});

const statusRule = async (extra: Record<string, unknown> = {}) =>
  call("automation.save", {
    name: "Escalate",
    trigger: { kind: "valueChanged", columnId: col("Status").id, to: "Delayed" },
    conditions: { groups: [{ conditions: [{ columnId: col("Total float").id, op: "lessThan", value: 100 }] }] },
    actions: [
      { kind: "alert", to: { owner: false, me: true }, message: "{Task name} is late" },
      { kind: "setCell", columnId: col("Priority").id, value: "High" },
    ],
    ...extra,
  });

test("⛔ an edit triggers a rule: it alerts, sets the cell, and records what it touched, before → after", async () => {
  const saved = await statusRule();
  assert.ok(saved.saved, String(saved.error));
  assert.match(String(saved.sentence), /^When Status changes to Delayed, if Total float is less than 100, alert you/);

  store().setCell(row("Excavate").id, col("Status").id, "Delayed");
  await automationIdle();

  assert.equal(cell("Excavate", "Priority"), "High", "the rule set the cell");
  assert.equal(cell("Blinding", "Priority"), null, "and only on the row that changed");
  const alerts = useNotificationsStore.getState().notifications.filter((n) => n.kind === "alert");
  assert.deepEqual(alerts.map((n) => [n.cause, n.recipient, n.actor]), [["Excavate is late", "Ann", "Automation · Escalate"]]);
  const run = runs().at(-1)!;
  assert.equal(run.outcome, "ran");
  assert.match(run.cause, /Status changed from empty to Delayed on Excavate/);
  assert.deepEqual(run.changes, [{ rowId: row("Excavate").id, row: "Excavate", column: "Priority", before: "", after: "High" }]);
  assert.match(run.effects.join(), /Alerted Ann about Excavate: “Excavate is late”/);
});

test("⛔ “the row's owner and you” reaches YOU when no name is set — even when the row has an owner", async () => {
  // Found capturing the docs: with no identity, "you" is the empty name, and it was filtered out
  // alongside an ownerless row's empty owner whenever anybody else was on the list.
  useSettingsStore.getState().update((s) => ({ ...s, collab: { ...s.collab, identity: "" } }));
  store().setCell(row("Excavate").id, col("Owner").id, "Bob");
  await statusRule({ actions: [{ kind: "alert", to: { owner: true, me: true }, message: "{Task name} is late" }] });
  const recipientsFor = async (rowName: string) => {
    useNotificationsStore.setState({ notifications: [] });
    store().setCell(row(rowName).id, col("Status").id, "Delayed");
    await automationIdle();
    return useNotificationsStore.getState().notifications.filter((n) => n.kind === "alert").map((n) => n.recipient);
  };
  assert.deepEqual(await recipientsFor("Excavate"), ["Bob", ""], "the owner AND you (unnamed)");
  assert.match(runs().at(-1)!.effects.join(), /Alerted Bob, you about Excavate/);
  // ⚠ The controls: an ownerless row's empty owner is still nobody — "you" once, not twice…
  assert.deepEqual(await recipientsFor("Blinding"), [""], "no owner: you, once");
  // …and an owner-only alert to an ownerless row does not quietly become one to you when others are named.
  await call("automation.save", { name: "Owner only", trigger: { kind: "valueChanged", columnId: col("Priority").id }, actions: [{ kind: "alert", to: { owner: true, me: false, people: ["Cy"] }, message: "m" }] });
  useNotificationsStore.setState({ notifications: [] });
  store().setCell(row("Blinding").id, col("Priority").id, "Low");
  await automationIdle();
  assert.deepEqual(useNotificationsStore.getState().notifications.filter((n) => n.kind === "alert").map((n) => n.recipient), ["Cy"]);
});

test("⛔ a run is ONE undo step, separate from the edit that caused it — and undo keeps its history", async () => {
  await statusRule({ actions: [
    { kind: "setCell", columnId: col("Priority").id, value: "High" },
    { kind: "assignOwner", owner: "Bob" },
  ] });
  store().setCell(row("Excavate").id, col("Status").id, "Delayed");
  await automationIdle();
  assert.equal(cell("Excavate", "Priority"), "High");
  assert.equal(cell("Excavate", "Owner"), "Bob");
  const logged = runs().length;

  store().undo();
  await automationIdle();
  assert.equal(cell("Excavate", "Priority"), null, "one undo takes back the WHOLE run…");
  assert.equal(cell("Excavate", "Owner"), null, "…both of its edits");
  assert.equal(cell("Excavate", "Status"), "Delayed", "…and not the person's edit that caused it");
  assert.equal(runs().length, logged, "⚠ the run's record survives the undo");

  store().undo();
  await automationIdle();
  assert.equal(cell("Excavate", "Status"), null, "the second undo is the person's edit");
  assert.equal(runs().length, logged, "⚠ and undoing does not RE-trigger anything");
});

test("⛔ a self-triggering rule is refused at SAVE, with the loop shown", async () => {
  const r = await call("automation.save", {
    name: "Touch",
    trigger: { kind: "rowChanged" },
    actions: [{ kind: "setCell", columnId: col("Priority").id, value: "Seen" }],
  });
  assert.equal(r.saved, undefined);
  assert.match(String(r.error), /would trigger itself/);
  assert.match(String(r.error), /“Touch” sets Priority, which triggers “Touch” again/);
  assert.equal((sheet().automations ?? []).length, 0);
});

test("⛔ a chain runs to depth 3 and STOPS, reported in the history and to you", async () => {
  const link = (name: string, from: string, to: string) =>
    call("automation.save", { name, trigger: { kind: "rowChanged", columnIds: [col(from).id] }, actions: [{ kind: "setCell", columnId: col(to).id, value: "x" }] });
  store().addColumn("A", "text");
  store().addColumn("B", "text");
  store().addColumn("C", "text");
  for (const [n, f, t] of [["One", "Status", "A"], ["Two", "A", "B"], ["Three", "B", "C"], ["Four", "C", "Priority"]] as const) assert.ok((await link(n, f, t)).saved);

  store().setCell(row("Excavate").id, col("Status").id, "go");
  await automationIdle();

  assert.deepEqual(["A", "B", "C"].map((c) => cell("Excavate", c)), ["x", "x", "x"], "depths 1, 2 and 3 ran");
  assert.equal(cell("Excavate", "Priority"), null, "⛔ the fourth did not");
  const stopped = runs().find((r) => r.outcome === "stopped")!;
  assert.equal(stopped.ruleName, "Four");
  assert.equal(stopped.depth, 4);
  assert.match(stopped.problems[0]!, /stopped at depth 3: an edit → One → Two → Three → Four/);
  assert.deepEqual(runs().filter((r) => r.outcome === "ran").map((r) => [r.ruleName, r.depth]), [["One", 1], ["Two", 2], ["Three", 3]]);
  assert.ok(useNotificationsStore.getState().notifications.some((n) => /stopped a chain/.test(n.cause)), "and it is REPORTED, not only logged");
});

test("⛔ a run over more than N rows PAUSES and asks — nothing happens until you answer", async () => {
  setAskAbove(3);
  const saved = await call("automation.save", { name: "Mark all", trigger: { kind: "rowAdded" }, actions: [{ kind: "setCell", columnId: col("Priority").id, value: "Low" }] });
  const n = sheet().rows.length;
  assert.ok(n > 3, "the control: more rows than N");
  const r = await call("automation.run", { ruleId: saved.saved });
  assert.equal(r.outcome, "paused");
  assert.equal(sheet().rows.filter((x) => x.cells[col("Priority").id] === "Low").length, 0, "⛔ paused means NOTHING was written");
  const pending = useAutomationStore.getState().paused;
  assert.equal(pending.length, 1);
  assert.equal(pending[0]!.rows.length, n);
  assert.match(runs().at(-1)!.problems[0]!, new RegExp(`${n} rows at once, more than the 3 you allow`));

  const pastBefore = store().past.length;
  await call("automation.answer", { pausedId: pending[0]!.id, run: true });
  assert.equal(sheet().rows.filter((x) => x.cells[col("Priority").id] === "Low").length, n, "yes: every row it named");
  assert.equal(store().past.length, pastBefore + 1, `⛔ ${n} rows written as ONE undo step`);
  assert.equal(useAutomationStore.getState().paused.length, 0);

  // The control: at or under N it does not ask.
  setAskAbove(n);
  const again = await call("automation.run", { ruleId: saved.saved });
  assert.equal(again.outcome, "ran");
});

test("a declined pause is recorded as declined", async () => {
  setAskAbove(1);
  const saved = await call("automation.save", { name: "Mark", trigger: { kind: "rowAdded" }, actions: [{ kind: "lockRow" }] });
  await call("automation.run", { ruleId: saved.saved });
  const p = useAutomationStore.getState().paused[0]!;
  await call("automation.answer", { pausedId: p.id, run: false });
  assert.equal(runs().at(-1)!.outcome, "declined");
  assert.deepEqual(sheet().lockedRows, []);
});

test("⛔ CATCH-UP: rules due while closed are ASKED about on open — none runs until answered, and the answer is recorded", async () => {
  T = at("2026-03-02", "07:00");
  const daily = await call("automation.save", { name: "Daily baseline", trigger: { kind: "recurring", every: "day", time: "08:00" }, actions: [{ kind: "baseline", name: "Daily {today}" }] });
  const weekly = await call("automation.save", { name: "Monday note", trigger: { kind: "recurring", every: "week", weekday: 1, time: "08:00" }, actions: [{ kind: "comment", body: "Week starts" }] });
  const baselines = sheet().baselines.length;

  // "Closed" for three days; opened at 09:00 on the 5th.
  T = at("2026-03-05", "09:00");
  const asked = catchUpOnOpen(T);
  assert.deepEqual(asked.map((a) => [a.ruleName, a.count]), [["Daily baseline", 4], ["Monday note", 1]]);
  assert.match(asked[0]!.summary, /came due 4 times, last 2026-03-05 08:00/);
  assert.equal(sheet().baselines.length, baselines, "⛔ NOTHING ran before the question was answered");
  assert.equal(runs().length, 0);

  // The timer must not run them behind the question's back.
  await checkDue(T + 60_000);
  assert.equal(sheet().baselines.length, baselines, "the clock leaves a pending question alone");

  const answer = await call("automation.catchUp", { run: [daily.saved] });
  assert.deepEqual(answer, { ran: ["Daily baseline"], skipped: ["Monday note"] });
  assert.equal(sheet().baselines.length, baselines + 1, "caught up ONCE, not four times");
  assert.deepEqual(runs().map((r) => [r.ruleName, r.outcome]), [["Daily baseline", "ran"], ["Monday note", "skipped"]]);
  assert.match(runs()[0]!.cause, /Caught up: came due 4 times/);

  // Reopening asks nothing: both clocks moved, run or skipped.
  assert.deepEqual(catchUpOnOpen(T + 60_000), []);
  void weekly;
});

test("⛔ while OPEN, a due rule runs on the clock without asking", async () => {
  T = at("2026-03-02", "07:00");
  await call("automation.save", { name: "Daily", trigger: { kind: "recurring", every: "day", time: "08:00" }, actions: [{ kind: "alert", to: { owner: false, me: true }, message: "Morning" }] });
  catchUpOnOpen(T);
  await checkDue(at("2026-03-02", "07:59"));
  assert.equal(runs().length, 0, "not yet due");
  await checkDue(at("2026-03-02", "08:00"));
  assert.deepEqual(runs().map((r) => r.outcome), ["ran"]);
  await checkDue(at("2026-03-02", "08:01"));
  assert.equal(runs().length, 1, "and not again for the same occurrence");
});

test("⚠ a locked row refuses a rule's write — and the history says so", async () => {
  await statusRule({ conditions: {} });
  await call("row.lock", { rowIds: [row("Excavate").id] });
  store().setCell(row("Excavate").id, col("Status").id, "Delayed");
  await automationIdle();
  assert.equal(cell("Excavate", "Status"), null, "the person's own edit is refused by the lock too");
  await call("row.unlock", { rowIds: [row("Excavate").id] });
  store().setCell(row("Excavate").id, col("Status").id, "Delayed");
  await call("row.lock", { rowIds: [row("Excavate").id] });
  // Fire the rule by hand now the row is locked.
  const id = sheet().automations![0]!.id;
  await call("automation.run", { ruleId: id });
  assert.equal(cell("Excavate", "Priority"), null);
  assert.match(runs().at(-1)!.problems.join(), /Excavate is locked, so it was not changed/);
});

test("rules run in their STATED order, and reorder changes it", async () => {
  const mk = (name: string, value: string) => call("automation.save", { name, trigger: { kind: "valueChanged", columnId: col("Status").id }, actions: [{ kind: "setCell", columnId: col("Priority").id, value }] });
  const first = await mk("First", "1");
  await mk("Second", "2");
  store().setCell(row("Excavate").id, col("Status").id, "a");
  await automationIdle();
  assert.equal(cell("Excavate", "Priority"), "2", "the last rule in the order wrote last");
  await call("automation.reorder", { ruleId: first.saved, position: 2 });
  store().setCell(row("Excavate").id, col("Status").id, "b");
  await automationIdle();
  assert.equal(cell("Excavate", "Priority"), "1", "moved to the end, it writes last");
});

test("a disabled rule does not run; a formula's RESULT is what a set-cell writes", async () => {
  // ⚠ Another rule stays ON, so "no rule is on at all" cannot be what keeps the disabled one quiet.
  await call("automation.save", { name: "Other", trigger: { kind: "rowAdded" }, actions: [{ kind: "lockRow" }] });
  const saved = await call("automation.save", { name: "Double", trigger: { kind: "valueChanged", columnId: col("Status").id }, actions: [{ kind: "setCell", columnId: col("Budget").id, value: "=2*21" }] });
  await call("automation.enable", { ruleId: saved.saved, enabled: false });
  store().setCell(row("Excavate").id, col("Status").id, "a");
  await automationIdle();
  assert.equal(runs().length, 0, "off means off");
  await call("automation.enable", { ruleId: saved.saved, enabled: true });
  store().setCell(row("Excavate").id, col("Status").id, "b");
  await automationIdle();
  assert.equal(cell("Excavate", "Budget"), 42, "the RESULT, coerced by the currency column — not the formula text");
});

test("⚠ a date rule's catch-up counts its offset in words: 1 day, 2 days", async () => {
  store().addColumn("Due", "date");
  store().setCell(row("Excavate").id, col("Due").id, "2026-03-04");
  T = at("2026-03-01", "07:00");
  for (const offsetDays of [-1, 2]) {
    await call("automation.save", { name: `Off ${offsetDays}`, trigger: { kind: "dateReached", columnId: col("Due").id, offsetDays, time: "08:00" }, actions: [{ kind: "comment", body: "Due" }] });
  }
  const asked = catchUpOnOpen(at("2026-03-09", "09:00"));
  assert.deepEqual(asked.map((a) => a.summary), ["1 row reached Due minus 1 day", "1 row reached Due plus 2 days"]);
});

test("automation.dryRun previews saved and draft rules with zero side effects", async () => {
  const beforeBudget = cell("Excavate", "Budget");
  const saved = await call("automation.save", {
    name: "Flag Excavate",
    trigger: { kind: "valueChanged", columnId: col("Status").id },
    conditions: {
      combinator: "and",
      groups: [{ combinator: "and", conditions: [{ columnId: store().sheet.columns[0]!.id, op: "equals", value: "Excavate" }] }],
    },
    actions: [{ kind: "setCell", columnId: col("Budget").id, value: "999" }],
  });
  const dry = await call("automation.dryRun", { ruleId: saved.saved });
  assert.deepEqual(dry.matchedRowIds, [row("Excavate").id]);
  assert.equal(cell("Excavate", "Budget"), beforeBudget, "dry-run must not mutate target cell");
  assert.equal(runs().length, 0, "dry-run must not append an automation run record");

  const draftDry = await call("automation.dryRun", {
    rule: {
      id: "aut_preview",
      name: "Draft preview",
      trigger: { kind: "rowAdded" },
      conditions: { combinator: "and", groups: [] },
      actions: [{ kind: "alert", to: { owner: false, me: true, people: [] }, message: "{row}" }],
    },
  });
  assert.equal((draftDry.matchedRowIds as string[]).length, store().sheet.rows.length);
  assert.equal(runs().length, 0);
});
