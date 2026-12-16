import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "./actions";
import { demoSheet } from "../model/factory";

test("automation.createRequest adds pending update & approval requests directly on a row", async () => {
  const sheet = demoSheet();
  useSheetStore.getState().replaceSheet(sheet);
  const rowId = String(sheet.rows[0]!.id);

  const created = await conductor.dispatch("automation.createRequest", {
    kind: "update",
    rowId,
    recipients: ["Alex"],
    message: "Please confirm duration",
  });
  assert.equal(created.ok, true);
  assert.equal((useSheetStore.getState().sheet.workflowRequests ?? []).length, 1);

  const listed = await conductor.dispatch("automation.listRequests", { status: "pending" });
  assert.equal(listed.ok, true);
  assert.equal((listed.result as { pendingCount: number }).pendingCount, 1);
});

test("approvalDecided trigger fires chained automation rules when an approval resolves", async () => {
  const sheet = demoSheet();
  const textCol = sheet.columns[0]!.id;
  useSheetStore.getState().replaceSheet(sheet);
  const rowId = String(sheet.rows[0]!.id);

  const saved = await conductor.dispatch("automation.save", {
    name: "Lock & mark on approval",
    enabled: true,
    trigger: { kind: "approvalDecided", outcome: "approved" },
    conditions: { combinator: "and" as const, groups: [] },
    actions: [{ kind: "setCell", columnId: textCol, value: "Signed Off" }],
  });
  assert.equal(saved.ok, true);

  const created = await conductor.dispatch("automation.createRequest", {
    kind: "approval",
    rowId,
    recipients: ["PM"],
    message: "Sign off phase 1",
    mode: "parallel",
  });
  assert.equal(created.ok, true);
  const reqId = (created.result as { request: { id: string } }).request.id;

  const decided = await conductor.dispatch("automation.respondApproval", {
    requestId: reqId,
    approver: "PM",
    decision: "approved",
    comment: "LGTM",
  });
  assert.equal(decided.ok, true);
  const updatedRow = useSheetStore.getState().sheet.rows.find((r) => String(r.id) === rowId);
  assert.equal(updatedRow?.cells[textCol], "Signed Off");
});
