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

test("allProjectSheets resolves sibling scheduled derived values and portfolio cost/quality scopes", async () => {
  const { createRow, createScheduleSheet } = await import("../model/factory");
  const { scheduleSheet } = await import("./bridge");
  const s1 = createScheduleSheet("Schedule A");
  const s2 = createScheduleSheet("Schedule B");
  s1.costingEnabled = true;
  s2.costingEnabled = true;
  const dur1 = s1.columns.find((c) => c.system === "duration")!.id;
  const dur2 = s2.columns.find((c) => c.system === "duration")!.id;
  s1.rows = [createRow({ [s1.columns[0]!.id]: "Task A", [dur1]: "3d" }, null, "a0")];
  s2.rows = [createRow({ [s2.columns[0]!.id]: "Task B", [dur2]: "5d" }, null, "a0")];

  const dash = DashboardSchema.parse({
    id: "dsh_rollup",
    name: "Portfolio Rollup",
    columns: 2,
    widgets: [
      WidgetSchema.parse({
        id: "wdg_dur",
        kind: "metric",
        title: "Avg Float",
        span: 1,
        column: "Total Float",
        fn: "average",
        source: { reportId: null, allProjectSheets: true },
      }),
      WidgetSchema.parse({
        id: "wdg_qual",
        kind: "quality",
        title: "Portfolio Quality",
        span: 1,
        scope: "allProjectSheets",
      }),
      WidgetSchema.parse({
        id: "wdg_cost",
        kind: "costSummary",
        title: "Portfolio Cost",
        span: 1,
        scope: "allProjectSheets",
      }),
    ],
  });

  const data = dashboardData(dash, {
    sheet: s1,
    sheets: [s1, s2],
    read: makeValueReader(s1.columns, s1.rows, scheduleSheet(s1)),
    quality: null,
    sCurve: () => null,
    viewIds: [],
  });
  assert.equal(data.scope, "All project sheets (2).");
  assert.equal((data.widgets[0]!.data as { raw: number | null }).raw !== null, true);
  assert.equal(data.widgets[1]!.data.kind, "quality");
  const qData = data.widgets[1]!.data as { summary: { passed: number; checks: unknown[] } | null };
  assert.ok(qData.summary && qData.summary.checks.length > 0);
  assert.equal(data.widgets[2]!.data.kind, "costSummary");
});
