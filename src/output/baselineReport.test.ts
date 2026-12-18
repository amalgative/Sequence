import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import {
  baselineVarianceToCsv,
  baselineVarianceToPdfPages,
  extractBaselineVariance,
} from "./baselineReport";
import { pagesToPdf } from "./pdf";
import { SHIPPED_FAMILY, faceLibrary } from "./faceStore";

describe("baselineReport", () => {
  it("computes variance summary counts and slippage metrics against a baseline", () => {
    const base = demoSheet();
    const derivedBefore = scheduleSheet(base);
    assert.ok(derivedBefore);
    const baselineRows: Record<string, { start: string; finish: string; cost: number | null; durationDays: number }> = {};
    for (const [id, t] of derivedBefore.tasks) {
      baselineRows[id] = { start: t.start, finish: t.finish, cost: null, durationDays: t.finishDay - t.startDay + 1 };
    }
    const firstLeaf = base.rows.find((r) => derivedBefore.tasks.get(r.id)?.role !== "summary")!;
    // Simulate a 4-day late baseline target (baseline was earlier by 4d)
    const orig = baselineRows[firstLeaf.id]!;
    baselineRows[firstLeaf.id] = { ...orig, finish: "2026-01-01", start: "2026-01-01" };

    const sheet = {
      ...base,
      schedule: { ...base.schedule, primaryBaselineId: "b1" },
      baselines: [
        {
          id: "b1",
          name: "Contract Rev A",
          takenAt: "2026-01-05T00:00:00.000Z",
          takenBy: "PM",
          partial: false,
          rows: baselineRows,
        },
      ],
    };

    const summary = extractBaselineVariance(sheet, derivedBefore);
    assert.equal(summary.baselineName, "Contract Rev A");
    assert.ok(summary.slipped >= 1);
    assert.ok(summary.maxFinishSlipDays > 0);

    const { csv } = baselineVarianceToCsv(sheet, derivedBefore);
    assert.ok(csv.includes("Contract Rev A"));
    assert.ok(csv.includes("Slipped"));

    const { pages } = baselineVarianceToPdfPages(sheet, derivedBefore, { family: SHIPPED_FAMILY });
    assert.ok(pages.length >= 1);
    const pdf = pagesToPdf(pages, { library: faceLibrary() });
    assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
  });
});
