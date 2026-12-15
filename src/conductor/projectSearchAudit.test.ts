import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { automationIdle, startAutomation } from "./automation";
import { UTC_CLOCK } from "../engine/automation";
import { toDayIndex } from "../model/dates";
import { demoSheet } from "../model/factory";
import { useSheetStore } from "../store/sheetStore";
import { useHistoryStore } from "../state/historyStore";
import { useAutomationStore } from "../state/automationStore";
import { useSettingsStore } from "../state/settingsStore";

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

beforeEach(async () => {
  await automationIdle();
  T = at("2026-03-02", "09:00");
  store().setSheet(demoSheet());
  useAutomationStore.getState().clear();
  useHistoryStore.setState({ entries: [], fileTotal: 0, droppedByAge: 0, droppedByCap: 0, remote: null });
  useSettingsStore.getState().update((s) => ({ ...s, collab: { ...s.collab, identity: "Alex" } }));
});

test("project-wide search finds sibling sheet rows and search.jump switches to that sheet", async () => {
  const sheetAId = store().sheet.id;
  const sheetBId = store().addSheet("MEP Package", true, true);
  store().addRow();
  const targetRow = store().sheet.rows[0]!;
  const nameColB = store().sheet.columns[0]!;
  store().setCell(targetRow.id, nameColB.id, "Commission Chiller Plant");

  // Switch back to Sheet A so MEP Package is a non-active sibling sheet.
  store().switchSheet(sheetAId);

  const searched = await call("search.run", { query: "Commission Chiller" });
  assert.equal(searched.total, 1);
  const hits = searched.results as { kind: string; id: string; where: string; sheetId?: string; sheetName?: string }[];
  assert.equal(hits[0]!.sheetId, sheetBId);
  assert.equal(hits[0]!.sheetName, "MEP Package");
  assert.match(hits[0]!.where, /^MEP Package · Row 1$/);

  const jumped = await call("search.jump", {
    kind: hits[0]!.kind,
    id: hits[0]!.id,
    sheetId: hits[0]!.sheetId,
  });
  assert.equal(jumped.selected, targetRow.id);
  assert.equal(store().sheet.id, sheetBId, "jumpTo should switch active sheet to the sibling hit's sheet");
});

test("history.export supports JSON audit format with automation runs and workflow approval records", async () => {
  const approvalColId = store().addColumn("Approval", "text")!;
  const nameCol = store().sheet.columns[0]!;

  const rule = await call("automation.save", {
    name: "Audit Approval Rule",
    trigger: { kind: "rowChanged", columnIds: [nameCol.id] },
    conditions: {
      groups: [{ combinator: "and", conditions: [{ columnId: nameCol.id, op: "equals", value: "Pour slab" }] }],
    },
    actions: [
      {
        kind: "requestApproval",
        approvers: ["Dana"],
        outcomeColumnId: approvalColId,
        approvedValue: "Approved",
        message: "Review {row}",
      },
    ],
  });
  await call("automation.run", { ruleId: String(rule.saved) });

  const reqs = await call("automation.listRequests", { status: "pending" });
  const reqId = (reqs.requests as { id: string }[])[0]!.id;
  await call("automation.respondApproval", {
    requestId: reqId,
    approver: "Dana",
    decision: "approved",
    comment: "Verified on drawing",
  });

  // CSV default stays backward-compatible.
  const csvRes = await call("history.export", {});
  assert.ok(typeof csvRes.csv === "string" && csvRes.csv.includes("Amalgative Sequence"));

  // JSON audit export carries provenance, automationRuns, and workflowRequests.
  const jsonRes = await call("history.export", { format: "json" });
  assert.equal(jsonRes.format, "json");
  const parsed = JSON.parse(String(jsonRes.json)) as {
    schemaVersion: number;
    provenance: { product: string; sheetName: string };
    automationRuns: { ruleName: string }[];
    workflowRequests: { status: string; decisions: { approver: string; decision: string }[] }[];
  };
  assert.equal(parsed.schemaVersion, 1);
  assert.equal(parsed.provenance.product, "Amalgative Sequence");
  assert.ok(parsed.automationRuns.some((r) => r.ruleName === "Audit Approval Rule"));
  assert.equal(parsed.workflowRequests[0]!.status, "approved");
  assert.equal(parsed.workflowRequests[0]!.decisions[0]!.approver, "Dana");
});
