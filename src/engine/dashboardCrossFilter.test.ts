import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createKanbanSheet } from "../model/factory";
import { makeValueReader } from "../model/formatting";
import { DashboardSchema, WidgetSchema } from "../model/dashboard";
import { dashboardData, type DashboardInputs } from "./dashboard";

function makeInputs(crossFilter?: DashboardInputs["crossFilter"]): DashboardInputs {
  const sheet = createKanbanSheet("Tracker");
  const tagsCol = sheet.columns.find((c) => c.name === "Tags")!;
  const statusCol = sheet.columns.find((c) => c.name === "Status")!;
  const pointsCol = createColumn("Points", "number");
  sheet.columns.push(pointsCol);
  sheet.rows[0]!.cells[statusCol.id] = "Backlog";
  sheet.rows[0]!.cells[tagsCol.id] = "UI, Urgent";
  sheet.rows[0]!.cells[pointsCol.id] = 5;
  sheet.rows[1]!.cells[statusCol.id] = "Done";
  sheet.rows[1]!.cells[tagsCol.id] = "API";
  sheet.rows[1]!.cells[pointsCol.id] = 3;
  sheet.rows[2]!.cells[statusCol.id] = "Done";
  sheet.rows[2]!.cells[tagsCol.id] = "UI";
  sheet.rows[2]!.cells[pointsCol.id] = 8;

  return {
    sheet,
    read: makeValueReader(sheet.columns, sheet.rows, null),
    quality: null,
    sCurve: () => null,
    viewIds: [],
    crossFilter,
  };
}

test("dashboardData cross-filter narrows metrics and peer charts while preserving source chart categories", () => {
  const dashboard = DashboardSchema.parse({
    id: "dsh_cf",
    name: "CF",
    columns: 3,
    widgets: [
      WidgetSchema.parse({ id: "wdg_status", kind: "chart", title: "Status", span: 2, chart: "column", category: "Status", value: "Item", fn: "count" }),
      WidgetSchema.parse({ id: "wdg_points", kind: "metric", title: "Points", span: 1, column: "Points", fn: "sum" }),
      WidgetSchema.parse({ id: "wdg_tags", kind: "chart", title: "Priority", span: 1, chart: "donut", category: "Priority", value: "Item", fn: "count" }),
    ],
  });

  const baseline = dashboardData(dashboard, makeInputs());
  assert.equal(baseline.widgets[1]!.data.kind, "metric");
  assert.equal((baseline.widgets[1]!.data as { value: string }).value, "16");

  // Filter by Status = "Done" originating from wdg_status
  const filteredByStatus = dashboardData(dashboard, makeInputs({ column: "Status", value: "Done", sourceWidgetId: "wdg_status" }));
  // Source chart keeps all Status buckets
  const statusChart = filteredByStatus.widgets[0]!.data as { kind: "chart"; labels: string[] };
  assert.ok(statusChart.labels.includes("Backlog") && statusChart.labels.includes("Done"));
  // Downstream metric sums only Done rows (3 + 8 = 11)
  assert.equal((filteredByStatus.widgets[1]!.data as { value: string }).value, "11");

  // Multi-select dropdown filter matches array membership cleanly
  const filteredByTag = dashboardData(dashboard, makeInputs({ column: "Tags", value: "UI", sourceWidgetId: "other" }));
  // Rows 0 (5 pts) and 2 (8 pts) have tag "UI" => 13 pts
  assert.equal((filteredByTag.widgets[1]!.data as { value: string }).value, "13");
});
