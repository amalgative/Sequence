import { test } from "node:test";
import assert from "node:assert/strict";
import { appendRow, createScheduleSheet } from "../model/factory";
import { captureBaseline } from "../model/baseline";
import { scheduleSheet } from "./bridge";
import {
  asPlannedVsAsBuilt,
  forensicDelayToCsv,
  forensicDelayToMarkdown,
  runCollapsedAsBuilt,
  runTimeImpactAnalysis,
} from "./forensicDelay";

function twoTaskChain() {
  const base = createScheduleSheet("Delay test");
  const nameCol = base.columns[0].id;
  const durCol = base.columns.find((c) => c.system === "duration")!.id;
  const predCol = base.columns.find((c) => c.system === "predecessors")!.id;

  const rows: ReturnType<typeof appendRow>[] = [];
  const a = appendRow(rows, { [nameCol]: "Foundation", [durCol]: "5d" });
  rows.push(a);
  const b = appendRow(rows, { [nameCol]: "Framing", [durCol]: "5d", [predCol]: [`${a.id}:FS:0`] });
  rows.push(b);

  return { sheet: { ...base, rows, scheduleEnabled: true }, durCol, aId: String(a.id), bId: String(b.id) };
}

test("asPlannedVsAsBuilt computes working-day variance and category totals against baseline", () => {
  const { sheet, durCol, aId, bId } = twoTaskChain();
  const baseRes = scheduleSheet(sheet)!;
  const baseRows: Record<string, { start: string; finish: string; durationDays: number }> = {};
  for (const [id, t] of baseRes.tasks) {
    if (t.role !== "summary") baseRows[id] = { start: t.start, finish: t.finish, durationDays: 5 };
  }
  const baseline = captureBaseline({
    id: "bl_1",
    name: "Baseline 1",
    takenAt: "2026-01-05T08:00:00Z",
    rows: baseRows,
    partial: false,
  });

  // Slip Foundation by 3 working days (5d -> 8d)
  const slipped = {
    ...sheet,
    rows: sheet.rows.map((r) => (String(r.id) === aId ? { ...r, cells: { ...r.cells, [durCol]: "8d" } } : r)),
  };
  const derived = scheduleSheet(slipped)!;
  const report = asPlannedVsAsBuilt(slipped, baseline, derived, {
    [aId]: { category: "excusable-compensable", note: "Owner RFI" },
    [bId]: { category: "concurrent" },
  });

  assert.equal(report.projectFinishVarianceDays, 3);
  assert.equal(report.rows.length, 2);
  assert.equal(report.totals.excusableCompensableDays, 3);
  assert.equal(report.totals.concurrentDays, 3);
  assert.match(forensicDelayToMarkdown(report), /# Forensic Delay Analysis/);
  assert.match(forensicDelayToCsv(report), /excusable-compensable/);
});

test("runTimeImpactAnalysis quantifies finish impact and newly critical tasks without mutating input", () => {
  const { sheet, aId } = twoTaskChain();
  const before = scheduleSheet(sheet)!;
  const tia = runTimeImpactAnalysis(sheet, [
    { id: "ev1", name: "Permit hold", targetRowId: aId, addedDays: 4, category: "excusable-non-compensable" },
  ]);

  assert.equal(tia.totalImpactDays, 4);
  assert.equal(tia.totals.excusableNonCompensableDays, 4);
  assert.equal(scheduleSheet(sheet)!.projectFinish, before.projectFinish);
});

test("runCollapsedAsBuilt recovers finish gain when documented delays are subtracted", () => {
  const { sheet, aId } = twoTaskChain();
  const collapsed = runCollapsedAsBuilt(sheet, [
    { rowId: aId, subtractDays: 2, category: "non-excusable" },
  ]);
  assert.equal(collapsed.recoverableDays, 2);
  assert.equal(collapsed.appliedRemovals[0]!.subtractedDays, 2);
  assert.equal(collapsed.totals.nonExcusableDays, 2);
});

test("forensicDelay handles early finish negative variances, milestone TIA targets, and zero collapsed removals", () => {
  const { sheet, durCol, aId, bId } = twoTaskChain();
  const baseRes = scheduleSheet(sheet)!;
  const baseRows: Record<string, { start: string; finish: string; durationDays: number }> = {};
  for (const [id, t] of baseRes.tasks) {
    if (t.role !== "summary") baseRows[id] = { start: t.start, finish: t.finish, durationDays: 5 };
  }
  const baseline = captureBaseline({
    id: "bl_early",
    name: "Early Check",
    takenAt: "2026-01-05T08:00:00Z",
    rows: baseRows,
    partial: false,
  });

  // Shorten Foundation 5d -> 3d to verify negative finishVarianceDays without accruing positive delay totals
  const ahead = {
    ...sheet,
    rows: sheet.rows.map((r) => (String(r.id) === aId ? { ...r, cells: { ...r.cells, [durCol]: "3d" } } : r)),
  };
  const derived = scheduleSheet(ahead)!;
  const report = asPlannedVsAsBuilt(ahead, baseline, derived);
  assert.equal(report.projectFinishVarianceDays, -2);
  assert.equal(report.totals.nonExcusableDays, 0);

  const tiaMilestone = runTimeImpactAnalysis(
    sheet,
    [{ id: "ev2", name: "Gain on B", targetRowId: bId, addedDays: 3, category: "excusable-compensable" }],
    { milestoneRowId: bId },
  );
  assert.equal(tiaMilestone.milestoneRowId, bId);
  assert.ok(tiaMilestone.postImpactMilestoneFinish! > tiaMilestone.preImpactMilestoneFinish!);

  const noGain = runCollapsedAsBuilt(sheet, [{ rowId: aId, subtractDays: 0, category: "concurrent" }]);
  assert.equal(noGain.recoverableDays, 0);
});
