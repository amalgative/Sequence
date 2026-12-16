import { test } from "node:test";
import assert from "node:assert/strict";
import { createKanbanSheet, demoSheet } from "./factory";
import {
  costAndChangesStarterDraft,
  DashboardSchema,
  executiveSummaryStarterDraft,
  scheduleHealthStarterDraft,
  trackerBoardStarterDraft,
  uniqueDashboardName,
} from "./dashboard";

test("uniqueDashboardName avoids existing titles cleanly", () => {
  assert.equal(uniqueDashboardName("Executive Summary", []), "Executive Summary");
  assert.equal(uniqueDashboardName("Executive Summary", ["Executive Summary"]), "Executive Summary 2");
  assert.equal(uniqueDashboardName("Executive Summary", ["Executive Summary", "Executive Summary 2"]), "Executive Summary 3");
});

test("all 4 dashboard starter builders emit schema-valid dashboards", () => {
  const scheduled = demoSheet();
  const kanban = createKanbanSheet("Sprint Board");

  const specs = [
    executiveSummaryStarterDraft({ columns: scheduled.columns }, []),
    scheduleHealthStarterDraft({ columns: scheduled.columns }, ["Executive Summary"]),
    trackerBoardStarterDraft({ columns: kanban.columns }, []),
    costAndChangesStarterDraft([]),
  ];

  for (const spec of specs) {
    assert.ok(spec.name.length > 0);
    assert.ok(spec.widgets.length >= 3);
    const parsed = DashboardSchema.safeParse({
      id: "dsh_test",
      name: spec.name,
      columns: spec.columns,
      widgets: spec.widgets.map((w, i) => ({ id: `wdg_${i}`, ...w })),
    });
    assert.ok(parsed.success, `starter "${spec.name}" failed schema validation: ${!parsed.success ? parsed.error.message : ""}`);
  }

  const tracker = specs[2]!;
  assert.equal(
    tracker.widgets.some((w) => w.kind === "gantt" || w.kind === "quality"),
    false,
    "trackerBoardStarterDraft should omit schedule-specific widgets",
  );
});
