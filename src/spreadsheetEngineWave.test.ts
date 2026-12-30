import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createPlainSheet, createRow } from "./model/factory";
import { siblingPath } from "./model/siblingRepo";
import { AEC_WORKBOOK_PRESETS } from "./model/aecWorkbookPresets";
import { resolveRowStudioLinks } from "./model/studioLinks";
import { evaluateSheet, formulaError, formulaValue, summaryFormulaError, summaryFormulaValue } from "./engine/formula/evaluate";
import { computePivotMatrix, pivotMatrixToCsv } from "./engine/pivotMatrix";
import { evaluateBidLeveling } from "./engine/bidLeveling";
import { solveGoalSeek } from "./engine/goalSeek";
import { readRemoteSheetSnapshot, upsertRemoteSheetGrid, upsertRemoteWorkbookTabs } from "./engine/remoteMcpClient";
import { conductor } from "./conductor/actions";
import { useSheetStore } from "./store/sheetStore";

test("all 6 AEC non-schedule workbook presets build cleanly and evaluate with zero formula errors", () => {
  assert.equal(AEC_WORKBOOK_PRESETS.length, 6);
  for (const preset of AEC_WORKBOOK_PRESETS) {
    assert.equal(preset.scheduleEnabled, false, `${preset.id} must be non-schedule`);
    const built = preset.build({ start: "2026-01-05" });
    assert.equal(built.sheets.length, preset.sheetCount, `${preset.id} sheet count`);
    for (const sh of built.sheets) {
      const res = evaluateSheet(sh, built.sheets);
      assert.equal(res.cycles.length, 0, `${preset.id} (${sh.name}) has formula cycles`);
      assert.equal(res.errors.size, 0, `${preset.id} (${sh.name}) cell errors: ${[...res.errors.values()].join("; ")}`);
      assert.equal(
        res.summaryErrors?.size ?? 0,
        0,
        `${preset.id} (${sh.name}) summary errors: ${[...(res.summaryErrors?.values() ?? [])].join("; ")}`,
      );
    }
  }
});

test("Pivot / Cross-Tab Matrix computes 2D aggregations and exports CSV", () => {
  const cLvl = createColumn("Level", "text");
  const cCat = createColumn("Category", "text");
  const cCost = createColumn("Cost", "currency");
  const sheet = {
    ...createPlainSheet("BIM Quantities", [cLvl, cCat, cCost]),
    rows: [
      createRow({ [cLvl.id]: "L1", [cCat.id]: "Door", [cCost.id]: 1200 }),
      createRow({ [cLvl.id]: "L1", [cCat.id]: "Door", [cCost.id]: 800 }),
      createRow({ [cLvl.id]: "L1", [cCat.id]: "Wall", [cCost.id]: 5000 }),
      createRow({ [cLvl.id]: "L2", [cCat.id]: "Door", [cCost.id]: 1500 }),
    ],
  };

  const res = computePivotMatrix(sheet, null, {
    rowField: "Level",
    colField: "Category",
    valueField: "Cost",
    agg: "sum",
  });
  assert.ok(!("error" in res));
  assert.deepEqual(res.rowKeys, ["L1", "L2"]);
  assert.deepEqual(res.colKeys, ["Door", "Wall"]);
  assert.deepEqual(res.cells, [
    [2000, 5000],
    [1500, 0],
  ]);
  assert.equal(res.grandTotal, 8500);
  const csv = pivotMatrixToCsv(res);
  assert.match(csv, /^Level,Door,Wall,Total/);
  assert.match(csv, /TOTAL,3500,5000,8500/);
});

test("Bid Leveling plugs scope gaps, flags >15% outliers, and promotes winning bids to SOV & Schedule", async () => {
  const preset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-redline-bid-leveling")!;
  const built = preset.build({ start: "2026-01-05" });
  const matrixSheet = built.sheets[0]!;
  useSheetStore.getState().openProject(built.sheets, matrixSheet.id);

  const analysis = evaluateBidLeveling(matrixSheet, useSheetStore.getState().formulas);
  assert.ok(!("error" in analysis));
  assert.equal(analysis.bidders.length, 3);
  const summit = analysis.bidders.find((b) => b.bidderName === "Summit Trades")!;
  assert.equal(summit.scopeGapCount, 1, "Summit's 0 on Div 05 steel must be auto-plugged");
  assert.equal(summit.scopePlugTotal, 310000);
  assert.ok(analysis.bidders.some((b) => b.outlierHighCount > 0 || b.outlierLowCount > 0), "flags >15% outliers");

  const sovRes = await conductor.dispatch("bid.promoteToSov", {});
  assert.equal(sovRes.ok, true);
  const sovOut = sovRes.ok ? (sovRes.result as { sheetName: string; lineCount: number }) : null;
  assert.equal(sovOut?.lineCount, 5);
  assert.match(sovOut?.sheetName ?? "", /Awarded SOV/);

  // Switch back to Bid Leveling Matrix and promote to Schedule
  useSheetStore.getState().switchSheet(matrixSheet.id);
  const schedRes = await conductor.dispatch("bid.promoteToSchedule", {});
  assert.equal(schedRes.ok, true);
  const schedOut = schedRes.ok ? (schedRes.result as { sheetName: string; lineCount: number }) : null;
  assert.equal(schedOut?.lineCount, 5);
  assert.equal(useSheetStore.getState().sheet.scheduleEnabled, true);
});

test("Locked columns refuse user fill/paste/clear; pasteAt validates rules, accepts formulas, and tiles ranges", () => {
  const cLocked = createColumn("elementId", "text", { locked: true, options: { ownerApp: "draft" } });
  const cFire = createColumn("fireRating", "text", {
    validation: { pattern: "^(20M|45M|60M|90M|1HR|2HR)$" },
  });
  const cAmt = createColumn("Amount", "currency");
  const cCalc = createColumn("Double", "currency");
  const sheet = {
    ...createPlainSheet("Locked Test", [cLocked, cFire, cAmt, cCalc]),
    rows: [
      createRow({ [cLocked.id]: "el_1", [cFire.id]: "60M", [cAmt.id]: 100 }),
      createRow({ [cLocked.id]: "el_2", [cFire.id]: "45M", [cAmt.id]: 200 }),
      createRow({ [cLocked.id]: "el_3", [cFire.id]: "20M", [cAmt.id]: 300 }),
    ],
  };

  useSheetStore.getState().openProject([sheet], sheet.id);
  const st = () => useSheetStore.getState();

  // 1. Locked column refuses clearBlock, fillDown, and pasteAt
  st().clearBlock([sheet.rows[0]!.id], [cLocked.id]);
  assert.equal(st().sheet.rows[0]!.cells[cLocked.id], "el_1");
  st().fillDown(sheet.rows[0]!.id, cLocked.id, 2);
  assert.equal(st().sheet.rows[1]!.cells[cLocked.id], "el_2");
  const lockedPaste = st().pasteAt("hacked", sheet.rows[0]!.id, cLocked.id);
  assert.equal(lockedPaste.cellsPasted, 0);
  assert.equal(lockedPaste.failures.length, 1);
  assert.match(lockedPaste.failures[0]!.reason, /locked/i);

  // 2. Validation pattern refuses invalid fire rating on pasteAt
  const badFire = st().pasteAt("INVALID_RATING", sheet.rows[0]!.id, cFire.id);
  assert.equal(badFire.cellsPasted, 0);
  assert.equal(badFire.failures.length, 1);
  assert.equal(st().sheet.rows[0]!.cells[cFire.id], "60M");

  // 3. Formula paste into currency column + rectangular 1x1 -> 3x1 range tile-paste!
  const tilePaste = st().pasteAt("=[Amount]@row * 2", sheet.rows[0]!.id, cCalc.id, {
    rowIds: sheet.rows.map((r) => r.id),
    columnIds: [cCalc.id],
  });
  assert.equal(tilePaste.cellsPasted, 3);
  assert.equal(tilePaste.failures.length, 0);
  const f = st().formulas!;
  assert.equal(formulaValue(f, sheet.rows[0]!.id, cCalc.id), 200);
  assert.equal(formulaValue(f, sheet.rows[1]!.id, cCalc.id), 400);
  assert.equal(formulaValue(f, sheet.rows[2]!.id, cCalc.id), 600);
});

test("Goal-Seek solves [OH&P %]# to hit an exact target Grand Total Bid and applies in one undo step", async () => {
  const preset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-csi-rate-book")!;
  const built = preset.build({ start: "2026-01-05" });
  useSheetStore.getState().openProject(built.sheets, built.sheets[0]!.id);

  const targetGoal = 225000;
  const preview = solveGoalSeek(useSheetStore.getState().sheet, useSheetStore.getState().sheets, {
    target: { kind: "summary", name: "Grand Total Bid" },
    variable: { kind: "summary", name: "OH&P %" },
    goal: targetGoal,
  });
  assert.equal(preview.ok, true);
  if (preview.ok) {
    assert.equal(preview.converged, true);
    assert.ok(Math.abs(preview.achievedValue - targetGoal) < 0.05);
  }

  const applied = await conductor.dispatch("spreadsheet.goalSeek", {
    targetSummaryField: "Grand Total Bid",
    variableSummaryField: "OH&P %",
    goal: targetGoal,
    apply: true,
  });
  assert.equal(applied.ok, true);
  const curSheet = useSheetStore.getState().sheet;
  const grandField = (curSheet.summaryFields ?? []).find((f) => f.name === "Grand Total Bid")!;
  const achieved = summaryFormulaValue(useSheetStore.getState().formulas!, grandField.id);
  assert.ok(typeof achieved === "number" && Math.abs(achieved - targetGoal) < 0.05);
  assert.equal(formulaError(useSheetStore.getState().formulas!, curSheet.rows[0]!.id, curSheet.columns[7]!.id), undefined);
  assert.equal(summaryFormulaError(useSheetStore.getState().formulas!, grandField.id), undefined);

  // One undo step restores the original OH&P % (0.15)
  useSheetStore.getState().undo();
  const ohpAfterUndo = (useSheetStore.getState().sheet.summaryFields ?? []).find((f) => f.name === "OH&P %")!;
  assert.equal(ohpAfterUndo.value, 0.15);
});

test("sheet.upsertGrid provisions headers, locks companion columns, preserves Sequence columns, and attaches deep links", async () => {
  const base = createPlainSheet("Scratch");
  useSheetStore.getState().openProject([base], base.id);

  // 1. Initial Draft DATALINK push creates a non-schedule sheet in one undo step
  const r1 = await conductor.dispatch("sheet.upsertGrid", {
    sheetName: "BIM Doors",
    sourceApp: "draft",
    sourceDoc: "Tower-A.ambd",
    headers: ["elementId", "category", "typeName", "level", "mark", "fireRating"],
    rows: [
      ["el_d1", "door", "HM 915x2135", "L1", "D-101", "60M"],
      ["el_d2", "door", "Wood 915x2135", "L1", "D-102", "20M"],
    ],
  });
  assert.equal(r1.ok, true);
  const out1 = r1.ok ? (r1.result as { insertedRows: number; updatedRows: number; lockedColumns: string[]; sheetId: string }) : null;
  assert.equal(out1?.insertedRows, 2);
  assert.equal(out1?.updatedRows, 0);
  assert.ok(out1?.lockedColumns.includes("elementId"));
  assert.ok(out1?.lockedColumns.includes("typeName"));

  // Switch to the newly created BIM Doors sheet & add a Sequence-owned Unit Cost column
  const doorsSheet = useSheetStore.getState().sheets.find((s) => s.name === "BIM Doors")!;
  assert.equal(doorsSheet.scheduleEnabled, false);
  useSheetStore.getState().switchSheet(doorsSheet.id);
  const costColId = useSheetStore.getState().addColumn("Unit Cost", "currency", null)!;
  useSheetStore.getState().setCell(useSheetStore.getState().sheet.rows[0]!.id, costColId, 1450);

  // Verify Draft deep-link provenance and studioLinks jump badge
  const row0 = useSheetStore.getState().sheet.rows[0]!;
  const links0 = useSheetStore.getState().sheet.documentLinks?.[row0.id] ?? [];
  assert.ok(links0.some((l) => l.url.startsWith("amalgative-draft://open?elementId=el_d1")));
  const studio = resolveRowStudioLinks(row0, useSheetStore.getState().sheet, useSheetStore.getState().sheets);
  assert.equal(studio.submittal?.primaryApp, "draft");

  // 2. Re-upsert updates el_d1's typeName and inserts el_d3 while PRESERVING Sequence's Unit Cost = 1450!
  const r2 = await conductor.dispatch("sheet.upsertGrid", {
    sheetId: String(doorsSheet.id),
    sourceApp: "draft",
    headers: ["elementId", "typeName", "fireRating"],
    rows: [
      ["el_d1", "HM 915x2135 Rev B", "90M"],
      ["el_d3", "Storefront Pair", "0M"],
    ],
  });
  assert.equal(r2.ok, true);
  const out2 = r2.ok ? (r2.result as { insertedRows: number; updatedRows: number }) : null;
  assert.equal(out2?.updatedRows, 1);
  assert.equal(out2?.insertedRows, 1);

  const after = useSheetStore.getState().sheet;
  assert.equal(after.rows.length, 3);
  const typeCol = after.columns.find((c) => c.name === "typeName")!;
  assert.equal(after.rows[0]!.cells[typeCol.id], "HM 915x2135 Rev B");
  assert.equal(after.rows[0]!.cells[costColId], 1450, "Sequence-owned column must survive companion upsert");
});

test("Track 7.1: typed sheet.readSnapshot, { value, formula } upsertGrid, workbook.upsertTabs, and remote MCP parity", async () => {
  const base = createPlainSheet("Scratch");
  useSheetStore.getState().openProject([base], base.id);

  // Multi-tab workbook.upsertTabs with { value, formula } cells, canonical 5D Rate Book, and keyed rows across assemblyId/csiCode
  const up = await conductor.dispatch("workbook.upsertTabs", {
    roomId: "room-5d",
    sourceApp: "redline",
    sourceDoc: "A-101.pdf",
    tabs: [
      {
        sheetName: "5D Rate Pack",
        keyColumn: "assemblyId",
        columns: [
          { id: "assemblyId", name: "code", type: "text", locked: true },
          { id: "name", name: "name", type: "text" },
          { id: "unit", name: "unit", type: "text" },
          { id: "unitPrice", name: "unitPrice", type: "currency", formula: "=ROUND([laborCost]@row + [materialCost]@row + [equipmentCost]@row + [subCost]@row, 2)" },
          { id: "laborCost", name: "laborCost", type: "currency" },
          { id: "materialCost", name: "materialCost", type: "currency" },
          { id: "equipmentCost", name: "equipmentCost", type: "currency" },
          { id: "subCost", name: "subCost", type: "currency" },
        ],
        rows: [
          { assemblyId: "03 30 00", name: "Slab on Grade", unit: "SF", laborCost: 5.2, materialCost: 6.8, equipmentCost: 1.5, subCost: 1.0 },
          { assemblyId: "09 29 00", name: "GWB Partition", unit: "LF", laborCost: 22.0, materialCost: 18.5, equipmentCost: 1.5, subCost: 6.0 },
        ],
      },
      {
        sheetName: "Live Estimate",
        keyColumn: "csiCode",
        columns: [
          { id: "csiCode", name: "csiCode", type: "text", locked: true },
          { id: "qty", name: "qty", type: "number" },
          { id: "total", name: "total", type: "currency" },
        ],
        rows: [
          {
            csiCode: "03 30 00",
            qty: 100,
            total: { value: 0, formula: "=ROUND([qty]@row * XLOOKUP([csiCode]@row, '5D Rate Pack'![code], '5D Rate Pack'![unitPrice], 0) * (1 + [OH&P %]#), 2)" },
          },
        ],
        summary: {
          "OH&P %": { value: 0.1, type: "percent" },
          "Include Alt 1": true,
          "Grand Total": { formula: "=SUM(ALL([total]))", type: "currency" },
        },
      },
    ],
  });
  assert.equal(up.ok, true);
  const upRes = up.ok ? (up.result as { tabCount: number; upserted: number; created: number }) : null;
  assert.equal(upRes?.tabCount, 2);
  assert.equal(upRes?.upserted, 3);

  // Typed sheet.readSnapshot returns numeric rawValue + formula + formatted display + summary scalar map
  const snapRes = await conductor.dispatch("sheet.readSnapshot", { roomId: "room-5d", sheetId: "Live Estimate" });
  assert.equal(snapRes.ok, true);
  const snap = snapRes.ok
    ? (snapRes.result as {
        columns: { id: string; name: string }[];
        rows: { id: string }[];
        cells: { rowId: string; columnId: string; rawValue: unknown; formula?: string; display: string }[];
        cellMeta: Record<string, { rawValue: unknown; formula?: string; display: string }>;
        summary: Record<string, unknown>;
      })
    : null;
  assert.ok(snap);
  const totalCol = snap!.columns.find((c) => c.name === "total")!;
  const totalCell = snap!.cellMeta[`${snap!.rows[0]!.id}::${totalCol.id}`]!;
  assert.equal(totalCell.rawValue, 1595, "100 * 14.50 * 1.10 = 1595 typed number (no regex parsing)");
  assert.ok(totalCell.formula?.includes("XLOOKUP"));
  assert.equal(typeof totalCell.display, "string");
  assert.ok(snap!.cells.some((c) => c.columnId === totalCol.id && c.rawValue === 1595));
  assert.equal(snap!.summary["OH&P %"], 0.1);
  assert.equal(snap!.summary["Include Alt 1"], true);
  assert.equal(snap!.summary["Grand Total"], 1595);

  // Verify Redline's sequenceClient + sequence5dSync extractors consume this snapshot verbatim (when sibling repo present)
  const seqClientPath = siblingPath("Redline/src/ipc/sequenceClient.ts");
  const seqSyncPath = siblingPath("Redline/src/engine/measure/sequence5dSync.ts");
  if (existsSync(seqClientPath) && existsSync(seqSyncPath)) {
    const clientMod = (await import(pathToFileURL(seqClientPath).href)) as {
      normalizeSequenceSnapshot: (raw: unknown, roomId: string, sheetId: string) => unknown;
    };
    const syncMod = (await import(pathToFileURL(seqSyncPath).href)) as {
      extractUnitRatePackFromSequenceSnapshot: (snap: unknown) => { rates: { assemblyId: string; unitCost: number; laborCost?: number }[] };
    };
    const rateSnapRes = await conductor.dispatch("sheet.readSnapshot", { roomId: "room-5d", sheetId: "5D Rate Pack" });
    assert.equal(rateSnapRes.ok, true);
    const normRate = clientMod.normalizeSequenceSnapshot(rateSnapRes.ok ? rateSnapRes.result : {}, "room-5d", "5D Rate Pack");
    const pack = syncMod.extractUnitRatePackFromSequenceSnapshot(normRate);
    assert.equal(pack.rates.length, 2);
    assert.equal(pack.rates[0]!.assemblyId, "03 30 00");
    assert.equal(pack.rates[0]!.unitCost, 14.5);
    assert.equal(pack.rates[0]!.laborCost, 5.2);
  }

  // Verify remoteMcpClient typed snapshot + fallback when older server lacks sheet.upsertGrid
  const writeCalls: Record<string, unknown>[] = [];
  const mockFetch: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      id: number;
      params?: { name?: string; arguments?: Record<string, unknown> };
    };
    const tool = body.params?.name ?? "";
    if (tool === "sheet.upsertGrid" || tool === "workbook.upsertTabs") {
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: body.id, error: { code: -32601, message: "Unknown tool" } }),
        { status: 404, headers: { "Content-Type": "application/json" } },
      );
    }
    if (tool === "sheet.readSnapshot") {
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: JSON.stringify(snap) }] } }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (tool === "sheet.writeCell") {
      writeCalls.push(body.params?.arguments ?? {});
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: JSON.stringify({ accepted: 1 }) }] } }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }), { status: 200 });
  };
  const remoteSnap = await readRemoteSheetSnapshot({
    url: "https://collab.example.com",
    roomId: "room-5d",
    sheetId: "Live Estimate",
    fetchImpl: mockFetch,
  });
  assert.equal(remoteSnap.ok, true);
  assert.equal(remoteSnap.result?.summary["Grand Total"], 1595);

  const fbRes = await upsertRemoteSheetGrid({
    url: "https://collab.example.com",
    args: { roomId: "room-5d", sheetId: "Live Estimate", keyColumn: "csiCode", rows: [{ csiCode: "03 30 00", qty: 120 }] },
    fetchImpl: mockFetch,
  });
  assert.equal(fbRes.ok, false, "zero-backcompat client reports missing sheet.upsertGrid directly without cell-by-cell fallback");

  const fbTabs = await upsertRemoteWorkbookTabs({
    url: "https://collab.example.com",
    roomId: "room-5d",
    tabs: [{ sheetId: "Live Estimate", keyColumn: "csiCode", rows: [{ csiCode: "03 30 00", qty: 150 }] }],
    fetchImpl: mockFetch,
  });
  assert.equal(fbTabs.ok, false, "zero-backcompat client reports missing workbook.upsertTabs directly");
  assert.equal(writeCalls.length, 0);
});

test("Track 7.3: dual 2D+3D provenance (markupId + elementId + spaceId) and exact 1-based Redline Punch & Plan Room URIs", async () => {
  const base = createPlainSheet("Scratch");
  useSheetStore.getState().openProject([base], base.id);

  // 1. Punch mode: markupId + elementId + spaceId + 1-based page + doc
  const r1 = await conductor.dispatch("sheet.upsertGrid", {
    sheetName: "2D vs 3D Reconciliation",
    keyColumn: "spaceId",
    sourceDoc: "A101.pdf",
    headers: ["spaceId", "markupId", "elementId", "page", "measuredQty", "bimQty"],
    rows: [["sp_101", "m-42", "el_slab_101", 3, 4200, 4180]],
  });
  assert.equal(r1.ok, true);
  const sheet = useSheetStore.getState().sheets.find((s) => s.name === "2D vs 3D Reconciliation")!;
  const row0 = sheet.rows[0]!;
  const links = sheet.documentLinks?.[row0.id] ?? [];
  const draftLink = links.find((l) => l.url.startsWith("amalgative-draft://"));
  const redlineLink = links.find((l) => l.url.startsWith("amalgative-redline://"));
  assert.ok(draftLink, "Draft 3D link attached");
  assert.ok(redlineLink, "Redline 2D link attached simultaneously");
  assert.equal(draftLink!.url, "amalgative-draft://open?elementId=el_slab_101&spaceId=sp_101&doc=A101.pdf");
  assert.equal(redlineLink!.url, "amalgative-redline://punch?markupId=m-42&page=3&doc=A101.pdf");

  // Verify all 3 provenance keys are locked
  for (const colName of ["spaceId", "markupId", "elementId"]) {
    assert.equal(sheet.columns.find((c) => c.name === colName)?.locked, true, `${colName} must be locked`);
  }
  const studio = resolveRowStudioLinks(row0, sheet, useSheetStore.getState().sheets);
  assert.equal(studio.submittal?.label, "2D+3D (2)");
  assert.equal(studio.submittal?.companionLinks?.length, 2);

  // 2. Plan Room + 3D Pin mode: amalgative-redline://planroom?server=...&code=...&fileId=...&page=<1-based>&markupId=...&pinId=...
  const r2 = await conductor.dispatch("sheet.upsertGrid", {
    sheetName: "Plan Room 3D Pins",
    keyColumn: "markupId",
    planroom: { server: "https://collab.example.com", code: "PR-42", fileId: "file-7" },
    headers: ["markupId", "elementId", "spaceId", "page", "pinId"],
    rows: [["mk-99", "el_col_7", "sp_core", 2, "pin-3d-8"]],
  });
  assert.equal(r2.ok, true);
  const prSheet = useSheetStore.getState().sheets.find((s) => s.name === "Plan Room 3D Pins")!;
  const prLinks = prSheet.documentLinks?.[prSheet.rows[0]!.id] ?? [];
  const prRedline = prLinks.find((l) => l.url.startsWith("amalgative-redline://planroom?"));
  assert.ok(prRedline, "Plan Room URI emitted");
  assert.equal(
    prRedline!.url,
    "amalgative-redline://planroom?server=https%3A%2F%2Fcollab.example.com&code=PR-42&fileId=file-7&page=2&markupId=mk-99&pinId=pin-3d-8",
  );

  // Verify Redline's parseCollabHandoffUrl parses both emitted URIs cleanly (0-based internal page)
  const handoffPath = siblingPath("Redline/src/engine/interop/collabHandoff.ts");
  if (existsSync(handoffPath)) {
    const hMod = (await import(pathToFileURL(handoffPath).href)) as {
      parseCollabHandoffUrl: (u: string) => { kind: string; page?: number; markupId?: string; pinId?: string; code?: string; doc?: string } | null;
    };
    const parsedPunch = hMod.parseCollabHandoffUrl(redlineLink!.url);
    assert.equal(parsedPunch?.kind, "punch");
    assert.equal(parsedPunch?.page, 2, "1-based page=3 parses to 0-based page 2 in Redline");
    assert.equal(parsedPunch?.markupId, "m-42");
    assert.equal(parsedPunch?.doc, "A101.pdf");

    const parsedPr = hMod.parseCollabHandoffUrl(prRedline!.url);
    assert.equal(parsedPr?.kind, "planroom");
    assert.equal(parsedPr?.code, "PR-42");
    assert.equal(parsedPr?.page, 1, "1-based page=2 parses to 0-based page 1 in Redline");
    assert.equal(parsedPr?.markupId, "mk-99");
    assert.equal(parsedPr?.pinId, "pin-3d-8");
  }
});

test("Track 7.4: Pay-App Close & Advance Pay Period, canonical 5D Rate Book, and boolean bidAlternate toggles", async () => {
  // 1. Canonical 5D Rate Book + boolean [Include Alt 1]# / [Include Deduct Alt 2]# toggles
  const ratePreset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-csi-rate-book")!;
  const builtRates = ratePreset.build({ start: "2026-12-30", name: "5D Takeoff" });
  const [tk, rb] = builtRates.sheets;
  assert.deepEqual(
    rb!.columns.slice(0, 8).map((c) => c.name),
    ["code", "name", "unit", "unitPrice", "laborCost", "materialCost", "equipmentCost", "subCost"],
    "Rate Book columns match Redline 5D rate-pack contract",
  );
  useSheetStore.getState().openProject(builtRates.sheets, tk!.id);
  const grandFieldId = tk!.summaryFields!.find((f) => f.name === "Grand Total Bid")!.id;
  const totalWithAlt1 = Number(summaryFormulaValue(useSheetStore.getState().formulas!, grandFieldId));
  assert.ok(totalWithAlt1 > 0);

  // Toggle [Include Alt 1]# from true -> false and verify Grand Total Bid drops by Alt 1 Breakout!
  const alt1FieldId = tk!.summaryFields!.find((f) => f.name === "Alt 1 Breakout")!.id;
  const alt1Amt = Number(summaryFormulaValue(useSheetStore.getState().formulas!, alt1FieldId));
  assert.ok(alt1Amt > 0);
  await conductor.dispatch("sheet.setSummaryField", { name: "Include Alt 1", type: "checkbox", value: false });
  const totalWithoutAlt1 = Number(summaryFormulaValue(useSheetStore.getState().formulas!, grandFieldId));
  assert.ok(Math.abs(totalWithAlt1 - totalWithoutAlt1 - alt1Amt) < 0.02, "Disabling [Include Alt 1]# removes Alt 1 from Grand Total");

  // 2. Multi-period AIA G702/G703 Close & Advance Pay Period
  const g702Preset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-redline-g702-5d")!;
  const builtPay = g702Preset.build({ start: "2026-12-30" });
  useSheetStore.getState().openProject(builtPay.sheets, builtPay.sheets[0]!.id);

  const g703Before = useSheetStore.getState().sheets.find((s) => s.name === "G703 Continuation")!;
  const origRowIds = g703Before.rows.map((r) => r.id);
  const prevColId = g703Before.columns.find((c) => c.name === "Previous Application")!.id;
  const thisColId = g703Before.columns.find((c) => c.name === "This Period")!.id;
  const workColId = g703Before.columns.find((c) => c.name === "Work Completed")!.id;

  const adv = await conductor.dispatch("payApp.advancePeriod", { nextPeriodDate: "2027-01-31" });
  assert.equal(adv.ok, true);
  const advOut = adv.ok
    ? (adv.result as { closedPeriod: number; nextPeriod: number; snapshotSheetName: string; rolledRowCount: number; totalPreviousCompleted: number })
    : null;
  assert.equal(advOut?.closedPeriod, 1);
  assert.equal(advOut?.nextPeriod, 2);
  assert.equal(advOut?.snapshotSheetName, "Pay App #1 (Closed)");
  assert.equal(advOut?.rolledRowCount, 3);
  assert.equal(advOut?.totalPreviousCompleted, 295000); // 148000 + 120000 + 27000

  // Locked snapshot tab preserves Period #1 values and locks all columns & rows
  const snapTab = useSheetStore.getState().sheets.find((s) => s.name === "Pay App #1 (Closed)")!;
  assert.ok(snapTab);
  assert.ok(snapTab.columns.every((c) => c.locked === true), "All snapshot columns locked");
  assert.equal(snapTab.lockedRows?.length, snapTab.rows.length, "All snapshot rows locked");
  assert.equal(snapTab.rows[0]!.cells[workColId], 148000, "Period #1 Work Completed frozen on archive tab");

  // Live G703 rolled Previous + This Period -> Previous Application, reset This Period = 0, preserved row IDs & itemKey
  const g703After = useSheetStore.getState().sheets.find((s) => s.name === "G703 Continuation")!;
  assert.deepEqual(g703After.rows.map((r) => r.id), origRowIds, "Row IDs preserved for Field Progress Walk");
  assert.equal(g703After.rows[0]!.cells[prevColId], 148000);
  assert.equal(g703After.rows[0]!.cells[thisColId], 0);
  assert.equal(g703After.summaryFields?.find((f) => f.name === "Application No")?.value, 2);

  // Period #2 Redline Field Progress Walk upsert by itemKey updates This Period without touching Pay App #1 (Closed)
  const p2 = await conductor.dispatch("sheet.upsertGrid", {
    sheetId: String(g703After.id),
    keyColumn: "itemKey",
    headers: ["itemKey", "This Period"],
    rows: [["033000:01", 25000]],
  });
  assert.equal(p2.ok, true);
  const g703P2 = useSheetStore.getState().sheets.find((s) => s.name === "G703 Continuation")!;
  const p2Eval = evaluateSheet(g703P2, useSheetStore.getState().sheets);
  assert.equal(formulaValue(p2Eval, g703P2.rows[0]!.id, workColId), 173000); // 148000 + 25000
  const snapTabStillFrozen = useSheetStore.getState().sheets.find((s) => s.name === "Pay App #1 (Closed)")!;
  assert.equal(snapTabStillFrozen.rows[0]!.cells[workColId], 148000, "Archived Pay App #1 stays immutable");
});

test("Items 2-4: 2D vs 3D BIM Reconciliation, 5D Vector PDF exports (Pay App / Bid Leveling / Pivot), and Show Formulas toggle", async () => {
  // 1. 2D vs 3D BIM Quantity Reconciliation on 5D Quantity Takeoff preset
  const ratePreset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-csi-rate-book")!;
  const builtRates = ratePreset.build({ start: "2026-12-30", name: "5D Takeoff" });
  useSheetStore.getState().openProject(builtRates.sheets, builtRates.sheets[0]!.id);

  const recRes = await conductor.dispatch("bim.analyzeReconciliation", {
    tolerancePct: 1,
    defaultStrategy: "max",
  });
  assert.equal(recRes.ok, true);
  const rec = recRes.ok
    ? (recRes.result as {
        rows: { rowId: string; qty2d: number; qty3d: number; flagged: boolean; reconciledQty: number; redlineUrl: string | null; draftUrl: string | null }[];
        flaggedCount: number;
        totalReconciled: number;
      })
    : null;
  assert.ok(rec && rec.rows.length === 4);
  assert.ok(rec!.flaggedCount >= 1, "At least one line exceeds 1% 2D-vs-3D tolerance");
  assert.ok(rec!.rows[0]!.redlineUrl?.startsWith("amalgative-redline://punch?"));
  assert.ok(rec!.rows[0]!.draftUrl?.startsWith("amalgative-draft://open?"));

  const applyRec = await conductor.dispatch("bim.applyReconciliation", {
    tolerancePct: 1,
    defaultStrategy: "max",
    lineChoices: { [rec!.rows[0]!.rowId]: "draft3d" },
  });
  assert.equal(applyRec.ok, true);
  const appliedCol = useSheetStore.getState().sheet.columns.find((c) => c.name === "Reconciled Qty")!;
  assert.ok(appliedCol);
  assert.equal(useSheetStore.getState().sheet.rows[0]!.cells[appliedCol.id], 4180, "Per-line draft3d override applied");
  useSheetStore.getState().undo();
  assert.equal(
    useSheetStore.getState().sheet.columns.some((c) => c.name === "Reconciled Qty"),
    false,
    "Reconciliation apply undoes in one step",
  );

  // 2. Vector PDF exports: Pivot, Bid Leveling, and Pay App
  const pivotPdf = await conductor.dispatch("spreadsheet.exportPdf", {
    kind: "pivot",
    rowField: "CSI Code",
    valueField: "Bid Price",
    agg: "sum",
  });
  assert.equal(pivotPdf.ok, true);
  const pOut = pivotPdf.ok ? (pivotPdf.result as { base64: string; pages: number; mime: string }) : null;
  assert.equal(pOut?.mime, "application/pdf");
  assert.ok((pOut?.pages ?? 0) >= 1);
  assert.ok(Buffer.from(pOut!.base64, "base64").toString("ascii", 0, 5).startsWith("%PDF-"));

  const bidPreset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-redline-bid-leveling")!;
  const builtBid = bidPreset.build({ start: "2026-12-30" });
  useSheetStore.getState().openProject(builtBid.sheets, builtBid.sheets[0]!.id);
  const bidPdf = await conductor.dispatch("spreadsheet.exportPdf", { kind: "bidLeveling" });
  assert.equal(bidPdf.ok, true);
  const bOut = bidPdf.ok ? (bidPdf.result as { base64: string; pages: number }) : null;
  assert.ok((bOut?.pages ?? 0) >= 2, "Bid Leveling PDF includes Bidder Summary + Line-by-Line Awards pages");
  assert.ok(Buffer.from(bOut!.base64, "base64").toString("ascii", 0, 5).startsWith("%PDF-"));

  const payPreset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-redline-g702-5d")!;
  const builtPay = payPreset.build({ start: "2026-12-30" });
  useSheetStore.getState().openProject(builtPay.sheets, builtPay.sheets[0]!.id);
  const payPdf = await conductor.dispatch("spreadsheet.exportPdf", { kind: "payApp" });
  assert.equal(payPdf.ok, true);
  const payOut = payPdf.ok ? (payPdf.result as { base64: string; pages: number }) : null;
  assert.ok((payOut?.pages ?? 0) >= 2, "Pay App PDF includes G702 Cover + G703 Continuation pages");
  assert.ok(Buffer.from(payOut!.base64, "base64").toString("ascii", 0, 5).startsWith("%PDF-"));

  // 3. Show Formulas toggle action
  const f1 = await conductor.dispatch("spreadsheet.toggleShowFormulas", {});
  assert.equal(f1.ok, true);
  assert.equal((f1.ok ? (f1.result as { showFormulas: boolean }).showFormulas : false), true);
  const f2 = await conductor.dispatch("spreadsheet.toggleShowFormulas", {});
  assert.equal(f2.ok, true);
  assert.equal((f2.ok ? (f2.result as { showFormulas: boolean }).showFormulas : true), false);
});

test("5D Wave 2: VE Scenario save/compare/apply/delete, Scenarios PDF, and Shift+Click multi-column toggleSort", async () => {
  const takeoffPreset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-csi-rate-book")!;
  const built = takeoffPreset.build({ start: "2026-12-30" });
  useSheetStore.getState().openProject(built.sheets, built.sheets[0]!.id);

  // 1. Starter scenarios present and compare cleanly with live deltas
  const cmp1 = await conductor.dispatch("spreadsheet.compareScenarios", {});
  assert.equal(cmp1.ok, true);
  const c1 = cmp1.ok ? (cmp1.result as { columns: { id: string; name: string }[]; outputRows: { name: string; values: number[]; deltas: (number | null)[] }[] }) : null;
  assert.ok((c1?.columns.length ?? 0) >= 3, "Current (Live) + 2 seeded VE scenarios");
  const grandRow = c1!.outputRows.find((r) => r.name === "Grand Total Bid")!;
  assert.ok(grandRow.values[0]! > grandRow.values[1]!, "Base Bid without Alt 1 is lower than Live with Alt 1");
  assert.ok((grandRow.deltas[1] ?? 0) < 0);

  // 2. Apply Base Bid scenario -> live sheet updates -> save custom VE scenario -> export PDF -> delete
  const baseScId = c1!.columns[1]!.id;
  const appRes = await conductor.dispatch("spreadsheet.applyScenario", { id: baseScId });
  assert.equal(appRes.ok, true);
  const alt1Field = (useSheetStore.getState().sheet.summaryFields ?? []).find((f) => f.name === "Include Alt 1");
  assert.equal(alt1Field?.value, false, "Apply scenario flips Include Alt 1 to false");

  const saveRes = await conductor.dispatch("spreadsheet.saveScenario", { name: "GMP Lock", note: "Owner approved" });
  assert.equal(saveRes.ok, true);
  const savedId = saveRes.ok ? (saveRes.result as { id: string }).id : "";
  assert.ok(savedId.startsWith("ssc_"));

  const scPdf = await conductor.dispatch("spreadsheet.exportPdf", { kind: "scenarios" });
  assert.equal(scPdf.ok, true);
  const scOut = scPdf.ok ? (scPdf.result as { base64: string; pages: number }) : null;
  assert.ok((scOut?.pages ?? 0) >= 1);
  assert.ok(Buffer.from(scOut!.base64, "base64").toString("ascii", 0, 5).startsWith("%PDF-"));

  const delRes = await conductor.dispatch("spreadsheet.deleteScenario", { id: savedId });
  assert.equal(delRes.ok, true);
  assert.equal((delRes.ok ? (delRes.result as { deleted: boolean }).deleted : false), true);

  // 3. Multi-column Shift+Click toggleSort
  const cols = useSheetStore.getState().sheet.columns;
  useSheetStore.getState().toggleSort(cols[0]!.id, false);
  useSheetStore.getState().toggleSort(cols[1]!.id, true);
  assert.deepEqual(useSheetStore.getState().view.sort, [
    { columnId: cols[0]!.id, dir: "asc" },
    { columnId: cols[1]!.id, dir: "asc" },
  ]);
  useSheetStore.getState().toggleSort(cols[1]!.id, true);
  assert.deepEqual(useSheetStore.getState().view.sort, [
    { columnId: cols[0]!.id, dir: "asc" },
    { columnId: cols[1]!.id, dir: "desc" },
  ]);
  useSheetStore.getState().toggleSort(cols[1]!.id, true);
  assert.deepEqual(useSheetStore.getState().view.sort, [{ columnId: cols[0]!.id, dir: "asc" }]);
});

test("5D Wave 3: 5D Executive Dashboard starter, formula-aware widgets, and interop.pushRemoteWorkbook / pullRemoteSheet", async () => {
  const { workbook5dStarterDraft, DashboardSchema } = await import("./model/dashboard");
  const { dashboardInputsFor } = await import("./conductor/dashboardInputs");
  const { dashboardData } = await import("./engine/dashboard");
  const { dashboardPages } = await import("./output/dashboardPage");

  // 1. 5D Executive Dashboard on 5D Takeoff & CSI Unit-Rate Book
  const takeoffPreset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-csi-rate-book")!;
  const built = takeoffPreset.build({ start: "2026-12-30" });
  useSheetStore.getState().openProject(built.sheets, built.sheets[0]!.id);
  const tkSheet = useSheetStore.getState().sheet;

  const draft = workbook5dStarterDraft(tkSheet, []);
  const dash = DashboardSchema.parse({
    id: "dsh_5d_test_0000000001",
    name: draft.name,
    columns: draft.columns,
    widgets: draft.widgets.map((w, i) => ({ ...w, id: `wdg_5d_test_000000000${i}` })),
  });
  const inputs = dashboardInputsFor(tkSheet, null, dash.id, built.sheets);
  const data = dashboardData(dash, inputs);

  const summaryWidget = data.widgets.find((w) => w.data.kind === "workbookSummary");
  assert.ok(summaryWidget && summaryWidget.data.kind === "workbookSummary");
  assert.ok(summaryWidget.data.kpis.some((k) => k.name === "Grand Total Bid" && k.computed));
  assert.ok(summaryWidget.data.scenarios.length >= 3, "Live + 2 seeded VE scenarios");

  const metricWidget = data.widgets.find((w) => w.data.kind === "metric");
  assert.ok(metricWidget && metricWidget.data.kind === "metric");
  assert.ok((metricWidget.data.raw ?? 0) > 0, "formula-backed currency column sums to positive value");

  // Vector PDF / SVG page rendering succeeds cleanly for workbookSummary widget
  const pages = dashboardPages({ data, family: "sans-serif" });
  assert.ok(pages.length >= 1);

  // 2. interop.pushRemoteWorkbook (allTabs) & interop.pullRemoteSheet round-trip over mocked /mcp
  const prevFetch = globalThis.fetch;
  const seenTools: string[] = [];
  globalThis.fetch = (async (_url, init) => {
    const rpc = JSON.parse(String(init?.body ?? "{}")) as {
      id: number;
      params?: { name?: string; arguments?: Record<string, unknown> };
    };
    const tool = String(rpc.params?.name ?? "");
    seenTools.push(tool);
    if (tool === "workbook.upsertTabs") {
      const tabs = Array.isArray(rpc.params?.arguments?.tabs) ? rpc.params!.arguments!.tabs : [];
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: rpc.id,
          result: { content: [{ type: "text", text: JSON.stringify({ ok: true, tabsUpserted: tabs.length, totalRowsUpserted: 8 }) }] },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (tool === "sheet.readSnapshot") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: rpc.id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  sheetId: "5D Quantity Takeoff",
                  columns: [
                    { id: "c_mk", name: "markupId", type: "text", locked: true },
                    { id: "c_qty", name: "measuredQty", type: "number" },
                  ],
                  rows: [{ id: "r_1", index: 0 }],
                  cells: [
                    { rowId: "r_1", columnId: "c_mk", rawValue: "mk_slab_01", display: "mk_slab_01" },
                    { rowId: "r_1", columnId: "c_qty", rawValue: 4500, display: "4500" },
                  ],
                  summary: { "OH&P %": 0.14 },
                }),
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, error: { code: -32601, message: "Unknown" } }), { status: 404 });
  }) as typeof fetch;

  try {
    const pushAll = await conductor.dispatch("interop.pushRemoteWorkbook", {
      serverUrl: "https://sync.example.com",
      roomId: "project:5d",
      allTabs: true,
    });
    assert.equal(pushAll.ok, true);
    assert.equal((pushAll.ok ? (pushAll.result as { tabCount: number }).tabCount : 0), 2);

    const pull = await conductor.dispatch("interop.pullRemoteSheet", {
      serverUrl: "https://sync.example.com",
      roomId: "project:5d",
      sheetId: "5D Quantity Takeoff",
    });
    assert.equal(pull.ok, true);
    assert.equal((pull.ok ? (pull.result as { pulledRows: number }).pulledRows : 0), 1);
    const updatedOhp = (useSheetStore.getState().sheet.summaryFields ?? []).find((f) => f.name === "OH&P %");
    assert.equal(updatedOhp?.value, 0.14);
    assert.deepEqual(seenTools, ["workbook.upsertTabs", "sheet.readSnapshot"]);
  } finally {
    globalThis.fetch = prevFetch;
  }

  // 3. Seeded 5D dashboards + 5D AI Workflows (audit5d, proposeVePlan, draftPayAppSummary)
  assert.ok((built.sheets[0]!.dashboards?.length ?? 0) >= 1, "5D Takeoff preset ships a pre-seeded 5D dashboard");
  const aud = await conductor.dispatch("spreadsheet.audit5d", {});
  assert.equal(aud.ok, true);
  assert.equal((aud.ok ? (aud.result as { formulaErrors: number }).formulaErrors : -1), 0);

  const ve = await conductor.dispatch("spreadsheet.proposeVePlan", {});
  assert.equal(ve.ok, true);
  assert.ok((ve.ok ? (ve.result as { solvedVariable: string | null }).solvedVariable : null) !== null);

  const payPreset = AEC_WORKBOOK_PRESETS.find((p) => p.id === "preset-redline-g702-5d")!;
  const builtPay = payPreset.build({ start: "2026-12-30" });
  assert.ok((builtPay.sheets[0]!.dashboards?.length ?? 0) >= 1, "5D Pay App preset ships a pre-seeded 5D dashboard");
  useSheetStore.getState().openProject(builtPay.sheets, builtPay.sheets[0]!.id);
  const paySum = await conductor.dispatch("spreadsheet.draftPayAppSummary", {});
  assert.equal(paySum.ok, true);
  assert.equal((paySum.ok ? (paySum.result as { ok: boolean }).ok : false), true);
});
