import type { ChartConfiguration } from "chart.js";
import { currencySymbol } from "../model/costSettings";
import type { SCurveData, WidgetData } from "../engine/dashboard";

/**
 * Widget DATA → a Chart.js configuration. Pure, so the mapping from §12.2's eight chart types to
 * the library's is testable without a canvas.
 *
 * ⚠ `bar` is HORIZONTAL and `column` VERTICAL — §12.2 lists both, and in the construction reports
 * this product imitates a "bar" chart runs sideways. Chart.js calls both `bar` and tells them apart
 * by `indexAxis`.
 */
export function chartConfig(data: Extract<WidgetData, { kind: "chart" }>, colours: string[]): ChartConfiguration {
  const colour = (i: number) => colours[i % colours.length];
  switch (data.chart) {
    case "scatter":
      return {
        type: "scatter",
        data: { datasets: [{ label: "Rows", data: data.points.map((p) => ({ x: p.x, y: p.y })), backgroundColor: colour(0) }] },
      };
    case "pie":
    case "donut":
      return {
        type: data.chart === "pie" ? "pie" : "doughnut",
        data: {
          labels: data.labels,
          datasets: [{ label: data.series[0]?.name ?? "", data: data.series[0]?.values ?? [], backgroundColor: data.labels.map((_, i) => colour(i)) }],
        },
      };
    case "line":
    case "area":
      return {
        type: "line",
        data: {
          labels: data.labels,
          datasets: data.series.map((s, i) => ({ label: s.name, data: s.values, borderColor: colour(i), backgroundColor: colour(i), fill: data.chart === "area" })),
        },
      };
    case "bar":
    case "column":
    case "stacked":
      return {
        type: "bar",
        data: {
          labels: data.labels,
          datasets: data.series.map((s, i) => ({ label: s.name, data: s.values, backgroundColor: colour(i) })),
        },
        options: {
          indexAxis: data.chart === "bar" ? "y" : "x",
          scales: data.chart === "stacked" ? { x: { stacked: true }, y: { stacked: true } } : undefined,
          plugins: { legend: { display: data.series.length > 1 } },
        },
      };
  }
}

/**
 * §8.7's S-curve: cumulative planned and baseline as lines, and earned and actual as the single
 * points they are — there is no earned or actual HISTORY until snapshots exist (§12.3), and drawing
 * one as a line would invent it.
 */
export function sCurveConfig(data: SCurveData, colours: string[]): ChartConfiguration {
  const at = (date: string) => Math.max(0, data.periods.findIndex((p) => p.end >= date));
  /**
   * Earned or actual across the periods: the snapshots' frozen points (§12.3) plus today's, each
   * in the period its date falls in. ⚠ Joined only BETWEEN points that exist (`spanGaps`) — a
   * period nobody snapshotted has no value, and the line does not pretend otherwise.
   */
  const point = (p: { date: string; value: number } | null, history: { date: string; value: number }[] = []) => {
    const out: (number | null)[] = data.periods.map(() => null);
    for (const h of [...history, ...(p ? [p] : [])]) out[at(h.date)] = h.value;
    return out;
  };
  return {
    type: "line",
    data: {
      labels: data.periods.map((p) => p.label),
      datasets: [
        { label: "Planned", data: data.planned, borderColor: colours[0], backgroundColor: colours[0], spanGaps: true },
        { label: "Baseline", data: data.baseline, borderColor: colours[1], backgroundColor: colours[1], borderDash: [6, 4], spanGaps: true },
        {
          label: data.earnedHistory?.length ? "Earned (snapshots and data date)" : "Earned (at the data date)",
          data: point(data.earned, data.earnedHistory),
          borderColor: colours[2],
          backgroundColor: colours[2],
          showLine: (data.earnedHistory?.length ?? 0) > 0,
          spanGaps: true,
          pointRadius: 6,
        },
        {
          label: data.actualHistory?.length ? "Actual (snapshots and data date)" : "Actual (at the data date)",
          data: point(data.actual, data.actualHistory),
          borderColor: colours[3],
          backgroundColor: colours[3],
          showLine: (data.actualHistory?.length ?? 0) > 0,
          spanGaps: true,
          pointRadius: 6,
          pointStyle: "rectRot",
        },
      ],
    },
    options: data.currency
      ? {
          scales: {
            y: {
              ticks: {
                callback: (v) => `${currencySymbol(data.currency!)}${Number(v).toLocaleString()}`,
              },
            },
          },
        }
      : undefined,
  };
}
