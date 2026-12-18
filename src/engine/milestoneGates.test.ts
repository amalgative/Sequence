import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "./bridge";
import { extractExecutiveMilestoneGates } from "./milestoneGates";

test("extractExecutiveMilestoneGates sorts milestones chronologically, flags critical/complete, and honors limit", () => {
  const sheet = demoSheet();
  const derived = scheduleSheet(sheet);
  assert.ok(derived);

  // Empty / unscheduled returns []
  assert.deepEqual(extractExecutiveMilestoneGates(sheet, null), []);

  const titleCol = sheet.columns[0]!;
  const durCol = sheet.columns.find((c) => c.system === "duration");
  const pctCol = sheet.columns.find((c) => c.system === "percentCompleteDuration");
  assert.ok(durCol);

  // Force two work rows to be 0-day milestones in reverse row order to verify chronological sort
  const work = sheet.rows.filter((r) => r.parentId);
  assert.ok(work.length >= 3);
  work[0]!.cells[titleCol.id] = "90% CD Issue";
  work[0]!.cells[durCol!.id] = "0d";
  work[2]!.cells[titleCol.id] = "30% SD Gate";
  work[2]!.cells[durCol!.id] = "0d";
  if (pctCol) work[2]!.cells[pctCol.id] = 1;

  const updated = scheduleSheet(sheet)!;
  const gates = extractExecutiveMilestoneGates(sheet, updated, 8);
  assert.ok(gates.length >= 2);
  for (let i = 1; i < gates.length; i++) {
    assert.ok(gates[i]!.dayIndex >= gates[i - 1]!.dayIndex);
  }
  const sdGate = gates.find((g) => g.title === "30% SD Gate");
  assert.ok(sdGate);
  assert.equal(sdGate.complete, true);

  assert.equal(extractExecutiveMilestoneGates(sheet, updated, 1).length, 1);
});
