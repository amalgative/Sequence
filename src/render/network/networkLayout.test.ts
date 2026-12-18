import { test } from "node:test";
import assert from "node:assert/strict";
import { createKanbanSheet, demoSheet } from "../../model/factory";
import { scheduleSheet } from "../../engine/bridge";
import { computeArrangePositions, createFlowEdge, NETWORK_MODES } from "../../model/networkCanvas";
import { encodeLink } from "../../model/predecessorCell";
import { buildNetworkLayout, buildNetworkSvg, buildProjectNetworkLayout, edgeSvgPath, networkLayoutToPlottedPage } from "./networkLayout";
import { pagesToPdf } from "../../output/pdf";
import { pagesToPptx } from "../../output/pptx";

test("NETWORK_MODES and buildNetworkLayout support schedule, flow, hierarchy, and hybrid modes", () => {
  assert.deepEqual(NETWORK_MODES, ["schedule", "flow", "hierarchy", "hybrid"]);
  const sheet = demoSheet();
  const derived = scheduleSheet(sheet);

  const leafA = sheet.rows.find((r) => !sheet.rows.some((c) => c.parentId === r.id))!;
  const leafB = sheet.rows.find((r) => r.id !== leafA.id && !sheet.rows.some((c) => c.parentId === r.id))!;
  const fe = createFlowEdge(String(leafA.id), String(leafB.id), { style: "decision", label: "Review" });

  const flowLayout = buildNetworkLayout(sheet, derived, {
    mode: "flow",
    flowEdges: [fe],
    positions: { [String(leafA.id)]: { x: 100, y: 120 } },
  });
  const nodeA = flowLayout.nodes.find((n) => n.rowId === String(leafA.id))!;
  assert.equal(nodeA.x, 100);
  assert.equal(nodeA.y, 120);
  assert.ok(flowLayout.edges.some((e) => e.kind === "flow" && e.label === "Review"));

  const hierarchyLayout = buildNetworkLayout(sheet, derived, { mode: "hierarchy" });
  assert.ok(hierarchyLayout.edges.some((e) => e.kind === "hierarchy"), "hierarchy mode emits parent->child edges");

  const hybridLayout = buildNetworkLayout(sheet, derived, { mode: "hybrid", flowEdges: [fe] });
  assert.ok(hybridLayout.edges.some((e) => e.kind === "flow"));
});

test("buildNetworkLayout works on non-scheduled Kanban sheets and formats curved vs orthogonal paths", () => {
  const kanban = createKanbanSheet("Flow Sheet");
  const tagsCol = kanban.columns.find((c) => c.name === "Tags")!;
  kanban.rows[0]!.cells[tagsCol.id] = "UI, Urgent";
  kanban.checklists = { [kanban.rows[0]!.id]: [{ id: "chk_1", text: "Draft", done: true }] };

  const fe = createFlowEdge(String(kanban.rows[0]!.id), String(kanban.rows[1]!.id), { style: "bidirectional", label: "Sync" });
  const layout = buildNetworkLayout(kanban, null, { mode: "flow", flowEdges: [fe] });

  assert.equal(layout.nodes.length, kanban.rows.length);
  assert.deepEqual(layout.nodes[0]?.tags?.map((t) => t.label), ["UI", "Urgent"]);
  assert.deepEqual(layout.nodes[0]?.checklist, { done: 1, total: 1, percent: 100 });
  assert.equal(layout.edges.length, 1);

  const curved = edgeSvgPath(layout.edges[0]!, "curved");
  const elbow = edgeSvgPath(layout.edges[0]!, "orthogonal");
  assert.match(curved, /^M \d+/);
  assert.ok(curved.includes(" C "));
  assert.ok(elbow.includes(" L ") && !elbow.includes(" C "));

  const svg = buildNetworkSvg(layout, { routing: "orthogonal", theme: "light" });
  assert.ok(svg.includes("marker-start="));
  assert.ok(svg.includes("Sync"));
});

test("computeArrangePositions supports pdm, tree, and status presets", () => {
  const rows = [
    { rowId: "r1", parentId: null, statusKey: "Todo", layer: 0 },
    { rowId: "r2", parentId: "r1", statusKey: "Doing", layer: 1 },
    { rowId: "r3", parentId: null, statusKey: "Todo", layer: 0 },
  ];
  const pdm = computeArrangePositions(rows, "pdm");
  const tree = computeArrangePositions(rows, "tree");
  const status = computeArrangePositions(rows, "status");
  assert.ok(pdm.r2!.x > pdm.r1!.x);
  assert.ok(tree.r2!.y > tree.r1!.y);
  assert.equal(status.r1!.x, status.r3!.x);
  assert.ok(status.r2!.x > status.r1!.x);
});

test("buildProjectNetworkLayout combines multi-sheet bands and renders cross-sheet predecessor links", () => {
  const s1 = createKanbanSheet("Design");
  const s2 = createKanbanSheet("Field");
  const pred2 = { id: "col_pred" as never, name: "Predecessors", type: "predecessors" as const, system: "predecessors" as const, hidden: false, width: 120, options: {} };
  s2.columns.push(pred2);
  s2.rows[0]!.cells[pred2.id] = [encodeLink({ fromSheetId: s1.id, from: s1.rows[0]!.id, type: "FS", lagDays: 0 })];

  const proj = buildProjectNetworkLayout([s1, s2], String(s1.id), null, {
    nodeColors: { [String(s1.rows[0]!.id)]: "#16a34a" },
  });
  assert.equal(proj.sheetBands.length, 2);
  assert.ok(proj.edges.some((e) => e.crossSheet === true && e.fromRowId === String(s1.rows[0]!.id) && e.toRowId === String(s2.rows[0]!.id)));
  assert.equal(proj.nodes.find((n) => n.rowId === String(s1.rows[0]!.id))?.nodeColor, "#16a34a");
});

test("buildNetworkLayout and buildNetworkSvg render all card shapes, arrow styles, straight routing, and comment counts", () => {
  const kanban = createKanbanSheet("Shape Test");
  const r0 = String(kanban.rows[0]!.id);
  const r1 = String(kanban.rows[1]!.id);
  const fe = createFlowEdge(r0, r1, {
    style: "solid",
    arrowHead: "diamond",
    lineStyle: "dotted",
    routing: "straight",
    label: "Check",
  });

  const layout = buildNetworkLayout(kanban, null, {
    mode: "flow",
    flowEdges: [fe],
    nodeShapes: { [r0]: "diamond", [r1]: "hexagon" },
    commentCountOf: (id) => (id === r0 ? 3 : 0),
  });

  const straight = edgeSvgPath(layout.edges[0]!, "straight");
  assert.match(straight, /^M \d+ \d+ L \d+ \d+$/);
  assert.equal(layout.nodes.find((n) => n.rowId === r0)?.shape, "diamond");
  assert.equal(layout.nodes.find((n) => n.rowId === r0)?.commentCount, 3);
  assert.equal(layout.nodes.find((n) => n.rowId === r1)?.shape, "hexagon");

  const svg = buildNetworkSvg(layout, { theme: "dark" });
  assert.ok(svg.includes("<polygon"), "SVG exports polygon shapes for diamond and hexagon");
  assert.ok(svg.includes("url(#net-diamond)"), "SVG uses diamond arrowhead marker");
  assert.ok(svg.includes('stroke-dasharray="2 3"'), "SVG renders dotted edge line style");
});

test("Network Diagram V2 supports compact & phase swimlane layout modes and vector PDF/PPTX export", () => {
  const sheet = demoSheet();
  const derived = scheduleSheet(sheet);
  const standard = buildNetworkLayout(sheet, derived, { layoutStyle: "standard" });
  const compact = buildNetworkLayout(sheet, derived, { layoutStyle: "compact" });
  assert.ok(compact.width <= standard.width && compact.height <= standard.height);

  const phase = buildNetworkLayout(sheet, derived, { layoutStyle: "phase" });
  assert.ok((phase.phaseBands?.length ?? 0) >= 1, "phase layout emits swimlane bands");
  const svg = buildNetworkSvg(phase, { theme: "light", title: "Phase Net" });
  assert.ok(svg.includes(phase.phaseBands![0]!.label));

  const page = networkLayoutToPlottedPage(phase, { theme: "light", title: "Phase Net" });
  assert.ok(page.ops.length > 5);
  const pdf = pagesToPdf([page]);
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
  const pptx = pagesToPptx([page], { title: "Phase Net" });
  // PK zip header
  assert.equal(pptx[0], 0x50);
  assert.equal(pptx[1], 0x4b);
});

test("Network Diagram V3 collapsible phase swimlanes omit hidden nodes and compact layout height", () => {
  const sheet = demoSheet();
  const derived = scheduleSheet(sheet);
  const full = buildNetworkLayout(sheet, derived, { layoutStyle: "phase" });
  assert.ok((full.phaseBands?.length ?? 0) >= 1);
  const firstBand = full.phaseBands![0]!;
  const collapsed = buildNetworkLayout(sheet, derived, {
    layoutStyle: "phase",
    collapsedPhases: new Set([firstBand.label]),
  });
  const collapsedBand = collapsed.phaseBands!.find((b) => b.label === firstBand.label);
  assert.ok(collapsedBand);
  assert.equal(collapsedBand.collapsed, true);
  assert.equal(collapsedBand.height, 30);
  assert.ok(collapsedBand.height < firstBand.height);
  assert.ok((collapsedBand.hiddenCount ?? 0) >= 1);
  assert.ok(collapsed.nodes.length < full.nodes.length);
  assert.ok(collapsed.edges.length <= full.edges.length);
});

test("Network Diagram V4 separates bidirectional loop edges and renders foreground label pills", () => {
  const kanban = createKanbanSheet("Loop Test");
  const r0 = String(kanban.rows[0]!.id);
  const r1 = String(kanban.rows[1]!.id);
  const forward = createFlowEdge(r0, r1, { style: "solid", label: "Submit 90%" });
  const reverse = createFlowEdge(r1, r0, { style: "dashed", label: "Permit comments" });

  const layout = buildNetworkLayout(kanban, null, {
    mode: "flow",
    flowEdges: [forward, reverse],
  });
  assert.equal(layout.edges.length, 2);
  const eFwd = layout.edges.find((e) => e.fromRowId === r0 && e.toRowId === r1)!;
  const eRev = layout.edges.find((e) => e.fromRowId === r1 && e.toRowId === r0)!;
  assert.ok((eFwd.curveOffset ?? 0) !== 0, "bidirectional edges receive non-zero curveOffset");
  assert.ok((eRev.curveOffset ?? 0) !== 0, "reverse edge receives non-zero curveOffset");

  const dist = Math.hypot((eFwd.labelX ?? 0) - (eRev.labelX ?? 0), (eFwd.labelY ?? 0) - (eRev.labelY ?? 0));
  assert.ok(dist >= 20, `expected bidirectional edge labels >= 20px apart, got ${dist}`);
  assert.ok(edgeSvgPath(eFwd, "curved").includes(" Q "));
  assert.ok(edgeSvgPath(eRev, "curved").includes(" Q "));

  const svg = buildNetworkSvg(layout, { theme: "light" });
  assert.ok(svg.includes('rx="9"'));
  assert.ok(svg.includes("Submit 90%") && svg.includes("Permit comments"));

  const page = networkLayoutToPlottedPage(layout, { theme: "light" });
  const pillRects = page.ops.filter((op) => op.op === "rect" && op.radius === 8 && op.layer === "bars");
  assert.equal(pillRects.length, 2);

  const archPage = networkLayoutToPlottedPage(layout, {
    theme: "light",
    size: "11x17 landscape",
    titleBlock: true,
    clientName: "Canal Branch Library",
    subtitle: "60% DD Logic Diagram",
  });
  assert.equal(archPage.widthMm, 431.8);
  assert.equal(archPage.heightMm, 279.4);
  assert.ok(archPage.ops.some((op) => op.op === "rect" && op.from === "titleblock"));
  assert.ok(archPage.ops.some((op) => op.op === "text" && op.from === "titleblock" && op.text.includes("CANAL BRANCH LIBRARY")));

  const phasedPage = networkLayoutToPlottedPage(
    {
      ...layout,
      phaseBands: [{ label: "60% Design Development", y: 0, height: 180 }],
    },
    { theme: "light" },
  );
  assert.ok(phasedPage.ops.some((op) => op.from === "phase-band" && op.op === "rect"));
  assert.ok(phasedPage.ops.some((op) => op.from === "phase-band" && op.op === "text" && op.text.includes("60% Design Development")));
});
