import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createKanbanSheet } from "../model/factory";
import { makeValueReader } from "../model/formatting";
import { DashboardSchema, WidgetSchema } from "../model/dashboard";
import { dashboardData } from "./dashboard";

test("dashboard widgets with allProjectSheets aggregate directly across all sheets without needing a saved report", () => {
  const s1 = createKanbanSheet("Phase 1");
  const s2 = createKanbanSheet("Phase 2");
  const pts1 = createColumn("Points", "number");
  const pts2 = { ...pts1 };
  s1.columns.push(pts1);
  s2.columns.push(pts2);

  s1.rows[0]!.cells[pts1.id] = 4;
  s1.rows[1]!.cells[pts1.id] = 6;
  s2.rows[0]!.cells[pts2.id] = 5;
  s2.rows[1]!.cells[pts2.id] = 10;

  const dashboard = DashboardSchema.parse({
    id: "dsh_all",
    name: "Portfolio Overview",
    columns: 2,
    widgets: [
      WidgetSchema.parse({
        id: "wdg_total_pts",
        kind: "metric",
        title: "Total Points",
        span: 1,
        column: "Points",
        fn: "sum",
        source: { reportId: null, allProjectSheets: true },
      }),
      WidgetSchema.parse({
        id: "wdg_by_status",
        kind: "chart",
        title: "Status Across Project",
        span: 1,
        chart: "column",
        category: "Status",
        value: "Points",
        fn: "sum",
        source: { reportId: null, allProjectSheets: true },
      }),
    ],
  });

  const data = dashboardData(dashboard, {
    sheet: s1,
    sheets: [s1, s2],
    read: makeValueReader(s1.columns, s1.rows, null),
    quality: null,
    sCurve: () => null,
    viewIds: [],
  });

  assert.equal(data.scope, "All project sheets (2).");
  assert.equal(data.widgets[0]?.data.kind, "metric");
  assert.equal((data.widgets[0]?.data as { value: string }).value, "25");
  assert.equal(data.widgets[1]?.data.kind, "chart");
  const chart = data.widgets[1]?.data as { labels: string[]; series: { name: string; values: number[] }[] };
  assert.ok(chart.labels.length >= 1);
  const sumBars = chart.series[0]!.values.reduce((a, b) => a + b, 0);
  assert.equal(sumBars, 25);
});
