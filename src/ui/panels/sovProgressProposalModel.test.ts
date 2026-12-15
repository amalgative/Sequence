import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isSovProgressProposal,
  sovProgressAppliedNote,
  sovProgressItems,
  sovProgressSummary,
  type SovProgressProposalResult,
} from "./sovProgressProposalModel";

test("isSovProgressProposal narrows only matching §8.8 proposal results", () => {
  assert.equal(isSovProgressProposal(null), false);
  assert.equal(isSovProgressProposal({ kind: "other" }), false);
  assert.equal(isSovProgressProposal({ changes: [] }), false);

  const sample: SovProgressProposalResult = {
    kind: "sovProgressProposal",
    sheetId: "sht_abc",
    sheetName: "Owner SOV",
    applied: false,
    currency: "GBP",
    changes: [
      {
        rowId: "row_1",
        itemNo: "1.2",
        description: "Piling",
        costCode: "01.200",
        source: "costCode",
        physicalPercent: 60,
        revisedValue: 100000,
        previousCompleted: 20000,
        beforeThisPeriod: 15000,
        afterThisPeriod: 40000,
        delta: 25000,
      },
    ],
    unchangedCount: 2,
    unlinkedCount: 1,
    totalBefore: 15000,
    totalAfter: 40000,
    totalDelta: 25000,
  };

  assert.equal(isSovProgressProposal(sample), true);
  const items = sovProgressItems(sample);
  assert.equal(items.length, 1);
  assert.equal(items[0]!.label, "1.2 — Piling");
  assert.match(String(items[0]!.detail[0]), /Physical 60% \(cost code\)/);
  assert.equal(items[0]!.trailing, "+GBP 25,000");
  assert.match(sovProgressSummary(sample), /1 line would update/);
  assert.match(sovProgressAppliedNote(sample), /Updated "This period" on 1 SOV line/);
});
