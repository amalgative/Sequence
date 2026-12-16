import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNetworkLayout, buildNetworkSvg, nextNetworkNodeId, type NetworkLayout } from "./networkLayout";
import { findSystemColumn, type RowId } from "../../model";
import { createRow, createScheduleSheet, demoSheet } from "../../model/factory";
import { scheduleSheet } from "../../engine/bridge";

test("buildNetworkLayout layers predecessors left-to-right and marks driving critical edges", () => {
  const sheet = demoSheet();
  const derived = scheduleSheet(sheet);
  const full = buildNetworkLayout(sheet, derived);
  assert.ok(full.nodes.length > 0, "expected network nodes from demoSheet");
  assert.ok(full.edges.length > 0, "expected dependency edges from demoSheet");

  const nodeById = new Map(full.nodes.map((n) => [n.rowId, n]));
  for (const edge of full.edges) {
    const from = nodeById.get(edge.fromRowId)!;
    const to = nodeById.get(edge.toRowId)!;
    assert.ok(from.layer < to.layer, `expected ${from.name} layer (${from.layer}) < ${to.name} layer (${to.layer})`);
  }

  const crit = buildNetworkLayout(sheet, derived, { criticalOnly: true });
  assert.ok(crit.nodes.length > 0);
  assert.ok(crit.nodes.every((n) => n.critical));
  assert.ok(crit.nodes.length <= full.nodes.length);

  const withSummaries = buildNetworkLayout(sheet, derived, { includeSummaries: true });
  assert.ok(withSummaries.nodes.some((n) => n.role === "summary"));
  assert.ok(!full.nodes.some((n) => n.role === "summary"));
});

test("buildNetworkLayout stays finite and layer-valid even when dependencies contain a cycle", () => {
  const sheet = createScheduleSheet("Cycle check");
  const nameCol = sheet.columns.find((c) => c.type === "text")!;
  const predCol = findSystemColumn(sheet.columns, "predecessors")!;
  const durCol = findSystemColumn(sheet.columns, "duration")!;
  const r1 = createRow({ [nameCol.id]: "Alpha", [durCol.id]: 2 });
  const r2 = createRow({ [nameCol.id]: "Beta", [durCol.id]: 3, [predCol.id]: [`${r1.id}:FS:0`] });
  r1.cells[predCol.id] = [`${r2.id}:FS:0`];
  sheet.rows = [r1, r2];

  const derived = scheduleSheet(sheet);
  const layout = buildNetworkLayout(sheet, derived);
  assert.equal(layout.nodes.length, 2);
  assert.equal(layout.edges.length, 2);
  assert.ok(layout.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
  assert.ok(layout.nodes.some((n) => n.rowId === (r1.id as RowId)));
});

test("nextNetworkNodeId traverses along links and same-layer siblings cleanly", () => {
  const layout: NetworkLayout = {
    nodes: [
      { rowId: "a", code: "#1", name: "Start", role: "task", start: "2026-01-01", finish: "2026-01-02", durationDays: 2, totalFloat: 0, freeFloat: 0, percentComplete: 0, critical: true, layer: 0, x: 32, y: 32, w: 220, h: 96 },
      { rowId: "b", code: "#2", name: "Top", role: "task", start: "2026-01-03", finish: "2026-01-04", durationDays: 2, totalFloat: 4, freeFloat: 4, percentComplete: 50, critical: false, layer: 1, x: 324, y: 32, w: 220, h: 96 },
      { rowId: "c", code: "#3", name: "Bottom <crit>", role: "milestone", start: "2026-01-03", finish: "2026-01-03", durationDays: 0, totalFloat: 0, freeFloat: 0, percentComplete: 100, critical: true, layer: 1, x: 324, y: 152, w: 220, h: 96 },
    ],
    edges: [
      { id: "a->b", fromRowId: "a", toRowId: "b", type: "FS", lagDays: 0, driving: false, critical: false, x1: 252, y1: 80, x2: 324, y2: 80 },
      { id: "a->c", fromRowId: "a", toRowId: "c", type: "SS", lagDays: 2, driving: true, critical: true, x1: 252, y1: 80, x2: 324, y2: 200 },
    ],
    width: 600,
    height: 320,
    criticalCount: 2,
    cycleCount: 0,
  };

  const empty: NetworkLayout = { nodes: [], edges: [], width: 480, height: 320, criticalCount: 0, cycleCount: 0 };
  assert.equal(nextNetworkNodeId(empty, null, "right"), null);
  assert.equal(nextNetworkNodeId(layout, null, "right"), "a");
  assert.equal(nextNetworkNodeId(layout, "a", "right"), "b", "picks outgoing neighbor closest in Y");
  assert.equal(nextNetworkNodeId(layout, "b", "down"), "c", "down moves to next node in same layer");
  assert.equal(nextNetworkNodeId(layout, "c", "down"), "c", "down clamps at bottom of layer");
  assert.equal(nextNetworkNodeId(layout, "c", "up"), "b", "up moves to previous node in same layer");
  assert.equal(nextNetworkNodeId(layout, "c", "left"), "a", "left follows incoming predecessor link");
  assert.equal(nextNetworkNodeId(layout, "a", "left"), "a", "left clamps when no earlier layer exists");

  const svgLight = buildNetworkSvg(layout, { theme: "light", selectedRowId: "c", title: "A & B <1>" });
  assert.ok(svgLight.includes("<title>A &amp; B &lt;1&gt;</title>"));
  assert.ok(svgLight.includes("Bottom &lt;crit&gt;"));
  assert.ok(svgLight.includes("SS+2d"));
  assert.ok(svgLight.includes("#157a3a"), "uses light accent color for selected node/edges");
  assert.ok(svgLight.includes("#f8fafc"), "uses light background color");

  const svgDark = buildNetworkSvg(layout, { theme: "dark", selectedRowId: null });
  assert.ok(svgDark.includes("#121518"), "uses dark background color");
  assert.ok(svgDark.includes("#ef4444"), "highlights critical edges/nodes in dark danger color");
});
