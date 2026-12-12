import { test } from "node:test";
import assert from "node:assert/strict";
import { chartConfig, sCurveConfig } from "./dashboardCharts";
import type { WidgetData } from "../engine/dashboard";

/** §12.2's eight chart types → Chart.js, and §8.7's S-curve — the on-screen half of the ruling. */

const chart = (c: Extract<WidgetData, { kind: "chart" }>["chart"], series = [{ name: "v", values: [1, 2] }]): Extract<WidgetData, { kind: "chart" }> => ({
  kind: "chart",
  chart: c,
  labels: ["A", "B"],
  series,
  points: [{ x: 1, y: 2, label: "r" }],
  notes: [],
});
const C = ["#1", "#2", "#3", "#4"];

test("⛔ 'bar' runs sideways and 'column' upright — the construction-report meanings", () => {
  const bar = chartConfig(chart("bar"), C);
  const column = chartConfig(chart("column"), C);
  assert.equal(bar.type, "bar");
  assert.equal((bar.options as { indexAxis?: string }).indexAxis, "y");
  assert.equal((column.options as { indexAxis?: string }).indexAxis, "x");
});

test("⚠ stacked stacks both axes; area fills; pie and donut are different types", () => {
  const stacked = chartConfig(chart("stacked", [{ name: "a", values: [1, 2] }, { name: "b", values: [3, 4] }]), C);
  assert.deepEqual((stacked.options as { scales: unknown }).scales, { x: { stacked: true }, y: { stacked: true } });
  assert.equal((chartConfig(chart("area"), C).data.datasets[0] as { fill?: boolean }).fill, true);
  assert.equal((chartConfig(chart("line"), C).data.datasets[0] as { fill?: boolean }).fill, false);
  assert.equal(chartConfig(chart("pie"), C).type, "pie");
  assert.equal(chartConfig(chart("donut"), C).type, "doughnut");
  assert.deepEqual(chartConfig(chart("scatter"), C).data.datasets[0].data, [{ x: 1, y: 2 }]);
});

test("⛔ the S-curve draws earned and actual as the single points they are, not as lines", () => {
  const cfg = sCurveConfig(
    {
      periods: [
        { label: "2026-01", end: "2026-01-31" },
        { label: "2026-02", end: "2026-02-28" },
        { label: "2026-03", end: "2026-03-31" },
      ],
      planned: [10, 30, 60],
      baseline: [5, 25, 60],
      earned: { date: "2026-02-10", value: 20 },
      actual: { date: "2026-02-10", value: 22 },
      notes: [],
    },
    C,
  );
  const [planned, baseline, earned, actual] = cfg.data.datasets as { data: (number | null)[]; showLine?: boolean }[];
  assert.deepEqual(planned.data, [10, 30, 60]);
  assert.deepEqual(baseline.data, [5, 25, 60]);
  // The data date falls in February: one value there, nothing either side.
  assert.deepEqual(earned.data, [null, 20, null]);
  assert.deepEqual(actual.data, [null, 22, null]);
  assert.equal(earned.showLine, false, "an earned 'curve' would invent a history there is no snapshot for");
});
