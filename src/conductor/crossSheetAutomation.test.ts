import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { automationIdle, startAutomation } from "./automation";
import { useSheetStore } from "../store/sheetStore";
import { useSettingsStore } from "../state/settingsStore";
import { useNotificationsStore } from "../state/notificationsStore";
import { useAutomationStore } from "../state/automationStore";
import { UTC_CLOCK } from "../engine/automation";
import { decodeLink } from "../model/predecessorCell";
import { findSystemColumn, type Sheet } from "../model";
import { demoSheet } from "../model/factory";
import { toDayIndex } from "../model/dates";

let T = 0;
const at = (date: string, hhmm = "09:00") =>
  UTC_CLOCK.fromLocal(toDayIndex(date), Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)));

const stopAutomation = startAutomation({ now: () => T, clock: UTC_CLOCK, tickMs: 0 });
after(() => stopAutomation());

const store = () => useSheetStore.getState();
const call = async (name: string, params: Record<string, unknown> = {}) => {
  const r = await conductor.dispatch(name, params);
  assert.ok(r.ok, `${name} failed: ${!r.ok && r.error}`);
  return r.result as Record<string, unknown> & { error?: string };
};

const col = (sheet: Sheet, name: string) => sheet.columns.find((c) => c.name === name)!;
const row = (sheet: Sheet, name: string) =>
  sheet.rows.find((r) => r.cells[sheet.columns[0]!.id] === name)!;

beforeEach(async () => {
  await automationIdle();
  T = at("2026-03-02", "09:00");
  const s = demoSheet();
  store().setSheet(s);
  store().addColumn("Status", "text");
  store().addColumn("Approval", "text");
  useAutomationStore.getState().clear();
  useNotificationsStore.setState({ notifications: [] });
  useSettingsStore.getState().update((cfg) => ({
    ...cfg,
    automation: { askAboveRows: 25 },
    collab: { ...cfg.collab, identity: "Alex" },
  }));
});

test("automation copyRow copies matching columns to a sibling sheet while keeping the source row", async () => {
  const sourceId = store().sheet.id;
  const targetId = store().addSheet("Target Archive", true, false);
  store().switchSheet(targetId);
  store().addColumn("Status", "text");
  store().switchSheet(sourceId);

  const taskCol = col(store().sheet, "Task name");
  const statusCol = col(store().sheet, "Status");
  const pour = row(store().sheet, "Pour slab");
  store().setCell(pour.id, statusCol.id, "Ready");

  const saved = await call("automation.save", {
    name: "Copy Ready Rows",
    trigger: { kind: "rowChanged", columnIds: [statusCol.id] },
    conditions: {
      groups: [{ combinator: "and", conditions: [{ columnId: statusCol.id, op: "equals", value: "Ready" }] }],
    },
    actions: [{ kind: "copyRow", targetSheetId: targetId }],
  });
  assert.ok(saved.saved, String(saved.error));

  const ran = await call("automation.run", { ruleId: String(saved.saved) });
  assert.equal(ran.outcome, "ran", String(ran.error));

  const targetSheet = store().sheets.find((s) => s.id === targetId)!;
  const copied = targetSheet.rows.find((r) => r.cells[targetSheet.columns[0]!.id] === "Pour slab");
  assert.ok(copied, "expected copied row on target sheet");
  assert.equal(copied!.cells[col(targetSheet, "Status").id], "Ready");
  assert.ok(store().sheet.rows.some((r) => r.id === pour.id), "source row must remain after copyRow");
  assert.ok(col(store().sheet, "Task name").id === taskCol.id);
});

test("automation moveRow moves unlocked rows to a sibling sheet and skips locked rows", async () => {
  const sourceId = store().sheet.id;
  const targetId = store().addSheet("Punch List", false, false);
  const statusCol = col(store().sheet, "Status");
  const pour = row(store().sheet, "Pour slab");
  const excavate = row(store().sheet, "Excavate");

  store().setCell(pour.id, statusCol.id, "Move");
  store().setCell(excavate.id, statusCol.id, "Move");
  store().setRowsLocked([excavate.id], true);

  const saved = await call("automation.save", {
    name: "Move Flagged Rows",
    trigger: { kind: "rowChanged", columnIds: [statusCol.id] },
    conditions: {
      groups: [{ combinator: "and", conditions: [{ columnId: statusCol.id, op: "equals", value: "Move" }] }],
    },
    actions: [{ kind: "moveRow", targetSheetId: targetId }],
  });
  assert.ok(saved.saved, String(saved.error));

  const ran = await call("automation.run", { ruleId: String(saved.saved) });
  assert.equal(ran.outcome, "ran");
  assert.ok((ran.problems as string[]).some((p) => p.includes("locked")), "locked row should report a problem");

  const targetSheet = store().sheets.find((s) => s.id === targetId)!;
  assert.ok(
    targetSheet.rows.some((r) => r.cells[targetSheet.columns[0]!.id] === "Pour slab"),
    "unlocked row moved to target sheet",
  );
  assert.equal(
    targetSheet.rows.some((r) => r.cells[targetSheet.columns[0]!.id] === "Excavate"),
    false,
    "locked row must not move",
  );
  assert.equal(store().sheet.rows.some((r) => r.id === pour.id), false, "moved row removed from source sheet");
  assert.ok(store().sheet.rows.some((r) => r.id === excavate.id), "locked row remains on source sheet");
  assert.equal(store().sheet.id, sourceId);
});

test("automation createLinkedRow links a new sibling sheet row via cross-sheet predecessor and drives schedule dates", async () => {
  const sourceId = store().sheet.id;
  const targetId = store().addSheet("Commissioning", true, false);
  const pour = row(store().sheet, "Pour slab");
  const nameCol = col(store().sheet, "Task name");

  const saved = await call("automation.save", {
    name: "Spawn Commissioning Row",
    trigger: { kind: "rowChanged", columnIds: [nameCol.id] },
    conditions: {
      groups: [{ combinator: "and", conditions: [{ columnId: nameCol.id, op: "equals", value: "Pour slab" }] }],
    },
    actions: [{ kind: "createLinkedRow", targetSheetId: targetId, linkType: "FS", lagDays: 2 }],
  });
  assert.ok(saved.saved, String(saved.error));

  const ran = await call("automation.run", { ruleId: String(saved.saved) });
  assert.equal(ran.outcome, "ran");

  const sourceDerived = store().derived!;
  const pourTask = sourceDerived.tasks.get(pour.id)!;
  assert.ok(pourTask, "source row must be scheduled");

  store().switchSheet(targetId);
  const targetSheet = store().sheet;
  const predCol = findSystemColumn(targetSheet.columns, "predecessors")!;
  const created = targetSheet.rows.find((r) => r.cells[targetSheet.columns[0]!.id] === "Pour slab");
  assert.ok(created, "linked row must be created on target sheet");

  const rawPreds = created!.cells[predCol.id] as string[];
  assert.equal(rawPreds.length, 1);
  const decoded = decodeLink(rawPreds[0]!);
  assert.deepEqual(decoded, {
    fromSheetId: sourceId,
    from: pour.id,
    type: "FS",
    lagDays: 2,
  });

  const targetTask = store().derived!.tasks.get(created!.id)!;
  assert.ok(targetTask, "target linked row must schedule");
  assert.ok(
    targetTask.startDay > pourTask.finishDay,
    `expected target startDay (${targetTask.startDay}) after source finishDay (${pourTask.finishDay})`,
  );
});

test("automation requestUpdate creates pending form request, enforces column scope, and applies valid submission", async () => {
  const statusCol = col(store().sheet, "Status");
  const approvalCol = col(store().sheet, "Approval");
  const nameCol = col(store().sheet, "Task name");
  const pour = row(store().sheet, "Pour slab");

  const saved = await call("automation.save", {
    name: "Ask Status Update",
    trigger: { kind: "rowChanged", columnIds: [nameCol.id] },
    conditions: {
      groups: [{ combinator: "and", conditions: [{ columnId: nameCol.id, op: "equals", value: "Pour slab" }] }],
    },
    actions: [
      {
        kind: "requestUpdate",
        to: { owner: false, me: false, people: ["Subcontractor A"] },
        columnIds: [statusCol.id],
        message: "Report status for {row}",
      },
    ],
  });
  assert.ok(saved.saved, String(saved.error));

  await call("automation.run", { ruleId: String(saved.saved) });

  const listed = await call("automation.listRequests", { status: "pending" });
  assert.equal(listed.pendingCount, 1);
  const req = (listed.requests as { id: string; kind: string; rowId: string }[])[0]!;
  assert.equal(req.kind, "update");
  assert.equal(req.rowId, pour.id);

  const refused = await call("automation.respondUpdate", {
    requestId: req.id,
    values: { [approvalCol.id]: "Bypass" },
  });
  assert.ok(refused.error, "writing an unrequested column must fail");

  const applied = await call("automation.respondUpdate", {
    requestId: req.id,
    values: { [statusCol.id]: "In Progress" },
    comment: "Crew on site",
  });
  assert.equal(applied.error, undefined);
  assert.deepEqual(applied.updatedColumns, ["Status"]);
  assert.equal(row(store().sheet, "Pour slab").cells[statusCol.id], "In Progress");

  const afterList = await call("automation.listRequests", { status: "pending" });
  assert.equal(afterList.pendingCount, 0);
});

test("automation requestApproval enforces sequential order, writes outcome column, locks row, and blocks self-loops", async () => {
  const approvalCol = col(store().sheet, "Approval");
  const nameCol = col(store().sheet, "Task name");
  const pour = row(store().sheet, "Pour slab");

  // Self-loop check: watching Approval and writing Approval in requestApproval must be refused at save.
  const loopRes = await call("automation.save", {
    name: "Self Loop Approval",
    trigger: { kind: "rowChanged", columnIds: [approvalCol.id] },
    actions: [
      {
        kind: "requestApproval",
        approvers: ["Alice"],
        outcomeColumnId: approvalCol.id,
        message: "Loop check",
      },
    ],
  });
  assert.ok(loopRes.error, "self-triggering approval outcome loop must be refused");

  const saved = await call("automation.save", {
    name: "Two-Stage Approval",
    trigger: { kind: "rowChanged", columnIds: [nameCol.id] },
    conditions: {
      groups: [{ combinator: "and", conditions: [{ columnId: nameCol.id, op: "equals", value: "Pour slab" }] }],
    },
    actions: [
      {
        kind: "requestApproval",
        approvers: ["Alice", "Bob"],
        mode: "sequential",
        outcomeColumnId: approvalCol.id,
        approvedValue: "Signed Off",
        rejectedValue: "Rejected",
        lockOnApprove: true,
        message: "Sign off {row}",
      },
    ],
  });
  assert.ok(saved.saved, String(saved.error));

  await call("automation.run", { ruleId: String(saved.saved) });

  const listed = await call("automation.listRequests", { status: "pending" });
  const reqId = (listed.requests as { id: string }[])[0]!.id;

  const outOfOrder = await call("automation.respondApproval", {
    requestId: reqId,
    approver: "Bob",
    decision: "approved",
  });
  assert.ok(outOfOrder.error, "Bob cannot approve before Alice in sequential mode");

  const step1 = await call("automation.respondApproval", {
    requestId: reqId,
    approver: "Alice",
    decision: "approved",
    comment: "Stage 1 ok",
  });
  assert.equal(step1.status, "pending");
  assert.equal(step1.locked, false);

  const step2 = await call("automation.respondApproval", {
    requestId: reqId,
    approver: "Bob",
    decision: "approved",
    comment: "Final sign-off",
  });
  assert.equal(step2.status, "approved");
  assert.equal(step2.outcomeWritten, true);
  assert.equal(step2.locked, true);
  assert.equal(row(store().sheet, "Pour slab").cells[approvalCol.id], "Signed Off");
  assert.ok((store().sheet.lockedRows ?? []).includes(pour.id), "approved row must be locked");
});

test("automate.updateRequest and automate.approval support dialog-open and direct request modes", async () => {
  const { useWorkflowRequestDialogStore } = await import("../state/workflowRequestDialogStore");
  const pour = row(store().sheet, "Pour slab");
  const statusCol = col(store().sheet, "Status");

  const openedUpd = await call("automate.updateRequest", { rowId: String(pour.id) });
  assert.equal(openedUpd.opened, "update");
  assert.equal(useWorkflowRequestDialogStore.getState().kind, "update");
  useWorkflowRequestDialogStore.getState().close();

  const createdUpd = await call("automate.updateRequest", {
    rowId: String(pour.id),
    recipients: ["Lead"],
    columnIds: [statusCol.id],
    message: "Confirm concrete cure status",
  });
  const req = createdUpd.request as { id: string; kind: string };
  assert.equal(req.kind, "update");
  assert.ok(Number(createdUpd.pendingCount) >= 1);

  const openedApp = await call("automate.approval", { rowId: String(pour.id) });
  assert.equal(openedApp.opened, "approval");
  assert.equal(useWorkflowRequestDialogStore.getState().kind, "approval");
  useWorkflowRequestDialogStore.getState().close();
});
