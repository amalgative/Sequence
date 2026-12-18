import { test } from "node:test";
import assert from "node:assert/strict";
import { dashboardPage, dashboardPages, DASHBOARD_PAGE, printOff, scaleOp, wrap } from "./dashboardPage";
import { estimateTextWidth, type DrawOp, type PlottedPage } from "./draw";
import { pagesToSvg } from "./svg";
import type { DashboardData, WidgetData } from "../engine/dashboard";

/**
 * §12.2's PRINTED dashboard — the printed (SVG) half of the owner's ruling. It draws the SAME
 * widget data the screen does; these pin that it prints each kind, says what it could not fit, and
 * turns into a real file through the plotter's own SVG path.
 */

const data = (widgets: { data: WidgetData; span?: number; title?: string }[], columns = 3): DashboardData => ({
  name: "Site dashboard",
  columns,
  scope: "This schedule only (Test).",
  widgets: widgets.map((w, i) => ({ id: `wdg_${i}`, title: w.title ?? `W${i}`, span: w.span ?? 1, data: w.data })),
});
const texts = (p: PlottedPage) => p.ops.flatMap((o) => (o.op === "text" ? [o.text] : []));

test("⛔ the page is A3 landscape and says its scope", () => {
  const p = dashboardPage({ data: data([]), family: "Liberation Sans" });
  assert.equal(p.widthMm, 420);
  assert.equal(p.heightMm, 297);
  assert.equal(p.widthPx, Math.round((420 * DASHBOARD_PAGE.dpi) / 25.4));
  assert.ok(texts(p).includes("This schedule only (Test)."));
});

test("⛔ a metric prints its number in its status colour", () => {
  const p = dashboardPage({ data: data([{ data: { kind: "metric", value: "68,000.00", raw: 68000, status: "bad", label: "Total Budget", trend: { direction: "up", delta: 8000, since: "Site #1" }, notes: [] } }]), family: "F" });
  const value = p.ops.find((o) => o.op === "text" && o.text === "68,000.00");
  assert.ok(value && value.op === "text");
  assert.equal(value.fill, "#c53030", "a bad metric did not print red");
  assert.ok(texts(p).includes("▲ +8000 since Site #1"), "the trend arrow is not on the page");
});

test("⛔ a column chart prints one bar per category, scaled to the largest", () => {
  const p = dashboardPage({
    data: data([{ data: { kind: "chart", chart: "column", labels: ["A", "B"], series: [{ name: "v", values: [10, 20] }], points: [], notes: [] } }]),
    family: "F",
  });
  const bars = p.ops.filter((o) => o.op === "rect" && o.fill === "#4e79a7");
  assert.equal(bars.length, 2);
  const [a, b] = bars.map((o) => (o.op === "rect" ? o.h : 0));
  assert.ok(Math.abs(b - 2 * a) < 1e-6, "B is not twice A");
});

test("⚠ a pie prints one slice per category, and a donut punches its hole", () => {
  const chart = (c: "pie" | "donut") =>
    dashboardPage({ data: data([{ data: { kind: "chart", chart: c, labels: ["A", "B", "C"], series: [{ name: "v", values: [1, 1, 2] }], points: [], notes: [] } }]), family: "F" });
  assert.equal(chart("pie").ops.filter((o) => o.op === "polygon").length, 3);
  assert.equal(chart("donut").ops.filter((o) => o.op === "circle").length, 1);
});

test("⛔ a widget's notes print with it — the page says what the screen says", () => {
  const p = dashboardPage({ data: data([{ data: { kind: "sCurve", data: null, notes: ["Costing is not enabled on this project."] } }]), family: "F" });
  assert.ok(texts(p).some((t) => t.startsWith("Costing is not enabled")));
});

test("⛔ rows that do not fit carry on to the NEXT page — nothing is left off", () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ data: { kind: "text", text: `widget ${i}`, image: null, notes: [] } as WidgetData }));
  const pages = dashboardPages({ data: data(many, 1), family: "F" });
  assert.ok(pages.length > 1, "twelve full-width rows fitted on one A3 page");
  assert.deepEqual(pages.map((p) => p.index), pages.map((_, i) => i + 1));
  assert.ok(pages.every((p) => p.total === pages.length));
  const printed = pages.flatMap(texts).filter((t) => t.startsWith("widget "));
  assert.deepEqual(printed.sort(), many.map((_, i) => `widget ${i}`).sort(), "a widget went missing between pages");
  assert.ok(!pages.flatMap(texts).some((t) => /did not fit/.test(t)));
  // ⚠ The control: a dashboard that fits is ONE page.
  assert.equal(dashboardPages({ data: data(many.slice(0, 3)), family: "F" }).length, 1);
});

test("⚠ an S-curve with no values draws no line along zero", () => {
  const empty = { periods: [{ label: "2026-01", end: "2026-01-31" }, { label: "2026-02", end: "2026-02-28" }], planned: [null, null], baseline: [null, null], earned: null, actual: null, notes: [] };
  const p = dashboardPage({ data: data([{ data: { kind: "sCurve", data: empty, notes: [] } }]), family: "F" });
  assert.equal(p.ops.filter((o) => o.op === "polyline").length, 0);
  const some = { ...empty, baseline: [10, 20] };
  const q = dashboardPage({ data: data([{ data: { kind: "sCurve", data: some, notes: [] } }]), family: "F" });
  const lines = q.ops.filter((o) => o.op === "polyline");
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0].op === "polyline" ? lines[0].dash : null, [6, 4], "the baseline lost its dash when planned was empty");
});

test("⚠ a Gantt widget is the plotter's page, scaled into its cell", () => {
  const gantt: PlottedPage = { index: 1, total: 1, widthPx: 1000, heightPx: 500, widthMm: 100, heightMm: 50, bleedPx: 0, ops: [{ op: "rect", x: 100, y: 50, w: 200, h: 100, fill: "#123456" }] };
  const p = dashboardPage({ data: data([{ data: { kind: "gantt", templateId: null, notes: [] }, span: 3 }]), family: "F", gantt: new Map([["wdg_0", gantt]]) });
  const bar = p.ops.find((o) => o.op === "rect" && o.fill === "#123456");
  assert.ok(bar && bar.op === "rect" && bar.w !== 200 && Math.abs(bar.w / bar.h - 2) < 1e-6, "the Gantt was not scaled uniformly into its cell");
  const missing = dashboardPage({ data: data([{ data: { kind: "gantt", templateId: null, notes: [] } }]), family: "F" });
  assert.ok(texts(missing).includes("No Gantt could be plotted for this widget."));
});

test("⚠ scaleOp scales every op kind and moves it", () => {
  const t = scaleOp({ op: "text", x: 10, y: 20, text: "a", size: 10, family: "F", fill: "#000" }, 0.5, 100, 200);
  assert.deepEqual([t.op === "text" && t.x, t.op === "text" && t.y, t.op === "text" && t.size], [105, 210, 5]);
  const l = scaleOp({ op: "polyline", points: [[0, 0], [10, 10]], stroke: "#000" }, 2, 1, 1);
  assert.deepEqual(l.op === "polyline" ? l.points : [], [[1, 1], [21, 21]]);
});

test("⚠ text wraps by measured width, keeping every word", () => {
  const lines = wrap("the quick brown fox jumps over the lazy dog", 11, 60, estimateTextWidth);
  assert.ok(lines.length > 1);
  assert.equal(lines.join(" "), "the quick brown fox jumps over the lazy dog");
});

test("⛔ the page becomes a real SVG through the plotter's own path", () => {
  const p = dashboardPage({ data: data([{ data: { kind: "quality", summary: { passed: 10, failed: 1, notApplicable: 6, checks: [{ name: "3 Lags", status: "fail" }] }, notes: [] } }]), family: "F" });
  const [svg] = pagesToSvg([p]);
  assert.match(svg, /^<svg[\s\S]*<\/svg>\s*$/);
  assert.match(svg, /10 passed · 1 failed · 6 could not run/);
});

test("printOff renders a wrapped line landing at exact bottom edge (y + 12 === b.y + b.h) and clips beyond it", () => {
  const ctx = {
    c: { text: "#111", dim: "#555", line: "#ccc", background: "#fff", card: "#eee", good: "#0a0", bad: "#a00", series: [] },
    f: "Liberation Sans",
    measure: estimateTextWidth,
  };
  const msg = "Costing is disabled.\nEnable it in settings.";

  const exactOne: DrawOp[] = [];
  printOff(msg, { x: 10, y: 20, w: 300, h: 12 }, exactOne, ctx);
  assert.equal(exactOne.length, 1);

  const clippedOne: DrawOp[] = [];
  printOff(msg, { x: 10, y: 20, w: 300, h: 11 }, clippedOne, ctx);
  assert.equal(clippedOne.length, 0);

  const exactTwo: DrawOp[] = [];
  printOff(msg, { x: 10, y: 20, w: 300, h: 26 }, exactTwo, ctx);
  assert.equal(exactTwo.length, 2);

  const clippedSecond: DrawOp[] = [];
  printOff(msg, { x: 10, y: 20, w: 300, h: 25 }, clippedSecond, ctx);
  assert.equal(clippedSecond.length, 1);
});

test("designApprovals and submittalReadiness widgets draw vector bars and counts", () => {
  const page = dashboardPage({
    data: data([
      {
        title: "Design Approvals",
        span: 1,
        data: {
          kind: "designApprovals",
          total: 4,
          approved: 2,
          revise: 1,
          hold: 0,
          pending: 1,
          approvalRate: 0.5,
          boardCount: 1,
          notes: [],
        },
      },
      {
        title: "Submittal Readiness",
        span: 2,
        data: {
          kind: "submittalReadiness",
          total: 4,
          ready: 2,
          inReview: 1,
          needsAction: 1,
          draft: 0,
          readyRate: 0.5,
          buckets: [
            { label: "Ready / Issued", count: 2, tone: "good" },
            { label: "In Review", count: 1, tone: "warn" },
            { label: "Needs Action", count: 1, tone: "bad" },
            { label: "Draft", count: 0, tone: "neutral" },
          ],
          byKind: [{ kind: "Draft", count: 2 }],
          notes: [],
        },
      },
    ]),
    family: "F",
  });
  const labelTexts = texts(page);
  assert.ok(labelTexts.some((t) => t.includes("50%")));
  assert.ok(labelTexts.some((t) => t.includes("2/4 approved")));
  assert.ok(labelTexts.some((t) => t.includes("2/4 submittals")));
  assert.ok(page.ops.some((o) => o.op === "rect" && o.fill === "#2f855a"));
});
