import { store } from "./handlerHelpers";
import { findSystemColumn, newId, type ColumnId, type RowId, type Sheet } from "../../model";
import { formulaSource, isFormula, parse } from "../../engine/formula/parse";
import { evaluateSheet, formulaValue, summaryFormulaError, summaryFormulaValue } from "../../engine/formula/evaluate";
import { computePivotMatrix, pivotMatrixToCsv } from "../../engine/pivotMatrix";
import { buildAwardPromotionPlan, evaluateBidLeveling } from "../../engine/bidLeveling";
import { evaluateBimReconciliation } from "../../engine/bimReconciliation";
import { solveGoalSeek } from "../../engine/goalSeek";
import { findSovColumns } from "../../engine/scheduleOfValues";
import { useCostCodeStore } from "../../state/costCodeStore";
import { useWorkbookMatrixModalStore } from "../../state/workbookMatrixModalStore";
import type * as _AT from "../actions/spreadsheetActions";

export const h_sheet_setSummaryField: (args: _AT.P_sheet_setSummaryField) => unknown = (args) => {
  if (isFormula(args.value)) {
    try {
      parse(args.value);
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Invalid summary formula." };
    }
  }
  const id = store().upsertSummaryField(args);
  const { sheet, formulas } = store();
  const field = (sheet.summaryFields ?? []).find((f) => f.id === id);
  return {
    id,
    name: field?.name ?? args.name,
    type: field?.type ?? args.type ?? "number",
    value: field?.value ?? args.value ?? null,
    evaluated: field && formulas && isFormula(field.value) ? summaryFormulaValue(formulas, field.id) : (field?.value ?? null),
    error: field && formulas ? summaryFormulaError(formulas, field.id) : undefined,
  };
};

export const h_sheet_deleteSummaryField: (args: _AT.P_sheet_deleteSummaryField) => unknown = ({ nameOrId }) => {
  const before = (store().sheet.summaryFields ?? []).length;
  store().deleteSummaryField(nameOrId);
  const after = (store().sheet.summaryFields ?? []).length;
  return { deleted: after < before, remaining: after };
};

export const h_sheet_listSummaryFields = () => {
  const { sheet, formulas } = store();
  const fields = (sheet.summaryFields ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    type: f.type,
    value: f.value,
    locked: f.locked === true,
    evaluated: formulas && isFormula(f.value) ? summaryFormulaValue(formulas, f.id) : f.value,
    error: formulas ? summaryFormulaError(formulas, f.id) : undefined,
  }));
  return { count: fields.length, fields };
};

export const h_spreadsheet_openMatrix: (args: _AT.P_spreadsheet_openMatrix) => unknown = ({ tab }) => {
  useWorkbookMatrixModalStore.getState().open(tab ?? "pivot");
  return { opened: tab ?? "pivot" };
};

export const h_spreadsheet_computePivot: (args: _AT.P_spreadsheet_computePivot) => unknown = (args) => {
  const { sheet, formulas } = store();
  const res = computePivotMatrix(sheet, formulas, args);
  if ("error" in res) return res;
  return { ...res, csv: pivotMatrixToCsv(res) };
};

export const h_spreadsheet_goalSeek: (args: _AT.P_spreadsheet_goalSeek) => unknown = (args) => {
  const s = store();
  const target = args.targetSummaryField
    ? ({ kind: "summary", name: args.targetSummaryField } as const)
    : args.targetRowId && args.targetColumnId
      ? ({ kind: "cell", rowId: args.targetRowId, columnId: args.targetColumnId } as const)
      : null;
  if (!target) return { error: "Specify targetSummaryField or targetRowId + targetColumnId." };

  const variable = args.variableSummaryField
    ? ({ kind: "summary", name: args.variableSummaryField } as const)
    : args.variableRowId && args.variableColumnId
      ? ({ kind: "cell", rowId: args.variableRowId, columnId: args.variableColumnId } as const)
      : null;
  if (!variable) return { error: "Specify variableSummaryField or variableRowId + variableColumnId." };

  const solved = solveGoalSeek(s.sheet, s.sheets, {
    target,
    variable,
    goal: args.goal,
  });
  if (!solved.ok) return { error: solved.error };

  let applied = false;
  if (args.apply) {
    s.runAsOneStep(() => {
      if (variable.kind === "summary") {
        store().upsertSummaryField({ name: variable.name, value: solved.solvedValue });
      } else {
        store().setCell(variable.rowId as RowId, variable.columnId as ColumnId, solved.solvedValue);
      }
    });
    applied = true;
  }

  return { ...solved, applied };
};

export const h_bid_analyzeLeveling: (args: _AT.P_bid_analyzeLeveling) => unknown = (args) => {
  const { sheet, formulas } = store();
  return evaluateBidLeveling(sheet, formulas, {
    baselineColumnId: args.baselineColumn,
    bidderColumnIds: args.bidderColumns,
    autoPlugScopeGaps: args.autoPlugScopeGaps,
    outlierThresholdPct: args.outlierThresholdPct,
    divisionAwards: args.divisionAwards,
  });
};

export const h_bid_promoteToSov: (args: _AT.P_bid_promoteToSov) => unknown = (args) => {
  const s0 = store();
  const analysis = evaluateBidLeveling(s0.sheet, s0.formulas, {
    baselineColumnId: args.baselineColumn,
    bidderColumnIds: args.bidderColumns,
    autoPlugScopeGaps: args.autoPlugScopeGaps,
    outlierThresholdPct: args.outlierThresholdPct,
    divisionAwards: args.divisionAwards,
  });
  if ("error" in analysis) return analysis;

  const plan = buildAwardPromotionPlan(analysis);
  const targetName = args.sheetName?.trim() || `${s0.sheet.name} — Awarded SOV`;
  const sovSheetId = s0.addSovSheet({
    name: targetName,
    direction: args.direction,
    defaultRetentionPercent: 10,
    switchTo: true,
  });

  // Register any missing CSI codes in the workspace chart of accounts.
  const ccStore = useCostCodeStore.getState();
  const existing = new Set(ccStore.codes.map((c) => c.code.trim().toLowerCase()));
  for (const item of plan) {
    const code = item.csiCode.trim();
    if (code && !existing.has(code.toLowerCase())) {
      ccStore.add(code, item.description);
      existing.add(code.toLowerCase());
    }
  }

  store().runAsOneStep(() => {
    const st = store();
    const bidderCol =
      st.sheet.columns.find((c) => c.name.trim().toLowerCase() === "winning bidder")?.id ??
      st.addColumn("Winning Bidder", "text", null);
    const cols = findSovColumns(store().sheet);
    let lastRowId: RowId | undefined = store().sheet.rows[store().sheet.rows.length - 1]?.id;
    const writes: { rowId: RowId; columnId: ColumnId; value: string | number }[] = [];

    for (const item of plan) {
      const rowId = store().addRow(lastRowId, "below");
      lastRowId = rowId;
      if (cols.item) writes.push({ rowId, columnId: cols.item.id, value: item.itemNo });
      if (cols.description) writes.push({ rowId, columnId: cols.description.id, value: item.description });
      if (cols.costCode) writes.push({ rowId, columnId: cols.costCode.id, value: item.csiCode });
      if (cols.scheduledValue) writes.push({ rowId, columnId: cols.scheduledValue.id, value: item.awardedAmount });
      if (bidderCol) writes.push({ rowId, columnId: bidderCol, value: item.winningBidder });
    }
    if (writes.length > 0) store().setCells(writes);
  });

  return {
    sheetId: String(sovSheetId),
    sheetName: targetName,
    lineCount: plan.length,
    awardedTotal: analysis.combinedAwardTotal,
  };
};

export const h_bid_promoteToSchedule: (args: _AT.P_bid_promoteToSchedule) => unknown = (args) => {
  const s0 = store();
  const analysis = evaluateBidLeveling(s0.sheet, s0.formulas, {
    baselineColumnId: args.baselineColumn,
    bidderColumnIds: args.bidderColumns,
    autoPlugScopeGaps: args.autoPlugScopeGaps,
    outlierThresholdPct: args.outlierThresholdPct,
    divisionAwards: args.divisionAwards,
  });
  if ("error" in analysis) return analysis;

  const plan = buildAwardPromotionPlan(analysis);
  const targetName = args.sheetName?.trim() || `${s0.sheet.name} — Awarded Schedule`;
  const schedSheetId = s0.addSheet(targetName, true, true);

  store().runAsOneStep(() => {
    const st = store();
    if (!st.sheet.costingEnabled) st.setCostingEnabled(true);
    const subCol =
      store().sheet.columns.find((c) => c.name.trim().toLowerCase() === "subcontractor")?.id ??
      store().addColumn("Subcontractor", "text", null);
    const csiCol =
      store().sheet.columns.find((c) => c.name.trim().toLowerCase() === "csi code")?.id ??
      store().addColumn("CSI Code", "text", null);

    const cur = store();
    const nameCol = cur.sheet.columns[0]!;
    const durCol = findSystemColumn(cur.sheet.columns, "duration");
    const fixedCostCol = findSystemColumn(cur.sheet.columns, "fixedCost");
    let lastRowId: RowId | undefined = cur.sheet.rows[cur.sheet.rows.length - 1]?.id;
    const writes: { rowId: RowId; columnId: ColumnId; value: string | number }[] = [];

    for (const item of plan) {
      const rowId = store().addRow(lastRowId, "below");
      lastRowId = rowId;
      writes.push({ rowId, columnId: nameCol.id, value: item.description });
      if (durCol) writes.push({ rowId, columnId: durCol.id, value: "10d" });
      if (fixedCostCol) writes.push({ rowId, columnId: fixedCostCol.id, value: item.awardedAmount });
      if (subCol) writes.push({ rowId, columnId: subCol, value: item.winningBidder });
      if (csiCol) writes.push({ rowId, columnId: csiCol, value: item.csiCode });
    }
    if (writes.length > 0) store().setCells(writes);
  });

  return {
    sheetId: String(schedSheetId),
    sheetName: targetName,
    lineCount: plan.length,
    awardedTotal: analysis.combinedAwardTotal,
  };
};

export const h_bid_stampAwardsToSheet: (args: _AT.P_bid_stampAwardsToSheet) => unknown = (args) => {
  const s0 = store();
  const analysis = evaluateBidLeveling(s0.sheet, s0.formulas, {
    baselineColumnId: args.baselineColumn,
    bidderColumnIds: args.bidderColumns,
    autoPlugScopeGaps: args.autoPlugScopeGaps,
    outlierThresholdPct: args.outlierThresholdPct,
    divisionAwards: args.divisionAwards,
  });
  if ("error" in analysis) return analysis;

  const apparentLowBidder = analysis.bidders.find((b) => b.isApparentLow)?.bidderName ?? "";

  s0.runAsOneStep(() => {
    const cur = store();
    const bidderColId =
      cur.sheet.columns.find((c) => c.name.trim().toLowerCase() === "awarded bidder")?.id ??
      cur.addColumn("Awarded Bidder", "text", null);
    const amountColId =
      store().sheet.columns.find((c) => c.name.trim().toLowerCase() === "awarded amount")?.id ??
      store().addColumn("Awarded Amount", "currency", null);

    const writes: { rowId: RowId; columnId: ColumnId; value: string | number }[] = [];
    for (const r of analysis.rows) {
      if (bidderColId) writes.push({ rowId: r.rowId as RowId, columnId: bidderColId, value: r.winningBidderName });
      if (amountColId) writes.push({ rowId: r.rowId as RowId, columnId: amountColId, value: r.awardedAmount });
    }
    if (writes.length > 0) store().setCells(writes);

    store().upsertSummaryField({
      name: "Selected Split Award",
      type: "currency",
      value: analysis.combinedAwardTotal,
    });
    const hasCamelApparent = (store().sheet.summaryFields ?? []).some(
      (f) => f.name.trim().toLowerCase() === "apparentlowbidder",
    );
    store().upsertSummaryField({
      name: hasCamelApparent ? "apparentLowBidder" : "Apparent Low Bidder",
      type: "text",
      value: apparentLowBidder,
    });
  });

  return {
    stampedRows: analysis.rows.length,
    combinedAwardTotal: analysis.combinedAwardTotal,
    apparentLowBidder,
  };
};

function findPayAppContinuationSheet(sheets: readonly Sheet[], active: Sheet, sheetId?: string): Sheet | null {
  if (sheetId?.trim()) {
    const needle = sheetId.trim();
    return (
      sheets.find((sh) => String(sh.id) === needle) ??
      sheets.find((sh) => sh.name.trim().toLowerCase() === needle.toLowerCase()) ??
      null
    );
  }
  const isG703 = (sh: Sheet) => {
    const names = new Set(sh.columns.map((c) => c.name.trim().toLowerCase()));
    return (
      names.has("scheduled value") &&
      (names.has("this period") || names.has("work completed") || names.has("previous application"))
    );
  };
  if (isG703(active)) return active;
  return (
    sheets.find((sh) => /g703|continuation/i.test(sh.name) && isG703(sh)) ??
    sheets.find(isG703) ??
    null
  );
}

export const h_payApp_advancePeriod: (args: _AT.P_payApp_advancePeriod) => unknown = ({
  sheetId,
  nextPeriodDate,
}) => {
  const s0 = store();
  const prevActiveId = s0.sheet.id;
  const g703 = findPayAppContinuationSheet(s0.sheets, s0.sheet, sheetId);
  if (!g703) {
    return { error: "No AIA G703 Continuation pay-application sheet found in this workbook." };
  }

  const evalRes = evaluateSheet(g703, s0.sheets);

  const appNoField = (g703.summaryFields ?? []).find(
    (f) => f.name.trim().toLowerCase() === "application no",
  );
  const rawPeriod = appNoField ? Number(appNoField.value) : NaN;
  const closedCount = s0.sheets.filter((sh) => /^pay app #\d+/i.test(sh.name.trim())).length;
  const periodNo = Number.isFinite(rawPeriod) && rawPeriod >= 1 ? Math.floor(rawPeriod) : closedCount + 1;

  // Build unique locked snapshot tab name: `Pay App #<N> (Closed)`
  const baseSnapName = `Pay App #${periodNo} (Closed)`;
  const existingNames = new Set(s0.sheets.map((sh) => sh.name.trim().toLowerCase()));
  let snapName = baseSnapName;
  let suffix = 2;
  while (existingNames.has(snapName.toLowerCase())) {
    snapName = `${baseSnapName} (${suffix++})`;
  }

  // Freeze evaluated values & lock every column, row, and summary field on the historical archive tab.
  const cloned = structuredClone(g703);
  const snapSheetId = newId("sheet");
  const frozenCols = cloned.columns.map((c) => ({
    ...c,
    locked: true,
    formula: undefined,
  }));
  const frozenRows = cloned.rows.map((r) => {
    const nextCells = { ...r.cells };
    for (const col of g703.columns) {
      const rawCell = r.cells[col.id];
      const src = formulaSource(col.formula, rawCell);
      if (src !== null) {
        const val = formulaValue(evalRes, r.id, col.id);
        nextCells[col.id] = val !== undefined ? val : null;
      }
    }
    return { ...r, cells: nextCells };
  });
  const frozenSummary = (cloned.summaryFields ?? []).map((f) => ({
    ...f,
    locked: true,
    value: isFormula(f.value) ? (summaryFormulaValue(evalRes, f.id) ?? null) : f.value,
  }));

  const snapshotSheet: Sheet = {
    ...cloned,
    id: snapSheetId,
    name: snapName,
    columns: frozenCols,
    rows: frozenRows,
    lockedRows: frozenRows.map((r) => r.id),
    summaryFields: frozenSummary,
    views: cloned.views.map((v) => ({ ...v, sheetId: snapSheetId })),
  };

  s0.insertProjectSheet(snapshotSheet, false, g703.id);

  // Switch to G703 Continuation to roll `Previous Application + This Period` -> `Previous Application`
  // while preserving every row ID and key column (`itemKey`, `markupId`, `CSI Code`, `Item No.`).
  const switched = g703.id !== prevActiveId;
  if (switched) store().switchSheet(g703.id);

  let rolledRowCount = 0;
  let totalPreviousCompleted = 0;
  const nextPeriod = periodNo + 1;

  try {
    store().runAsOneStep(() => {
      const st = store();
      const findCol = (name: string) =>
        st.sheet.columns.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());

      let prevCol = findCol("Previous Application");
      let thisCol = findCol("This Period");
      const workCol = findCol("Work Completed");

      if (!prevCol) {
        const id = st.addColumn("Previous Application", "currency", null);
        if (id) prevCol = store().sheet.columns.find((c) => c.id === id);
      }
      if (!thisCol) {
        const id = store().addColumn("This Period", "currency", null);
        if (id) thisCol = store().sheet.columns.find((c) => c.id === id);
      }
      if (workCol && !workCol.formula) {
        store().setColumnFormula(workCol.id, "=ROUND([Previous Application]@row + [This Period]@row, 2)");
      }

      const cur = store();
      const firstCol = cur.sheet.columns[0];
      const writes: { rowId: RowId; columnId: ColumnId; value: number }[] = [];

      for (const row of cur.sheet.rows) {
        const firstVal = firstCol ? String(row.cells[firstCol.id] ?? "").trim().toUpperCase() : "";
        if (firstVal === "TOTAL") continue;

        const prevVal = prevCol ? Number(row.cells[prevCol.id] ?? 0) : 0;
        const thisVal = thisCol ? Number(row.cells[thisCol.id] ?? 0) : 0;
        let rolled =
          (Number.isFinite(prevVal) ? prevVal : 0) + (Number.isFinite(thisVal) ? thisVal : 0);

        // If transitioning from a single-period sheet where only `Work Completed` had values:
        if (rolled === 0 && workCol) {
          const ev = formulaValue(evalRes, row.id, workCol.id);
          const rawW = ev !== undefined ? Number(ev) : Number(row.cells[workCol.id] ?? 0);
          if (Number.isFinite(rawW) && rawW > 0) rolled = rawW;
        }
        rolled = Math.round(rolled * 100) / 100;

        if (prevCol) writes.push({ rowId: row.id, columnId: prevCol.id, value: rolled });
        if (thisCol) writes.push({ rowId: row.id, columnId: thisCol.id, value: 0 });
        totalPreviousCompleted = Math.round((totalPreviousCompleted + rolled) * 100) / 100;
        rolledRowCount++;
      }

      if (writes.length > 0) store().setCells(writes);
      store().upsertSummaryField({ name: "Application No", type: "number", value: nextPeriod });
      if (nextPeriodDate?.trim()) {
        store().upsertSummaryField({ name: "Period To", type: "date", value: nextPeriodDate.trim() });
      }
    });

    // Keep sibling `G702 Summary` Application No / Period To synchronized if present.
    const g702 = store().sheets.find(
      (sh) => sh.id !== g703.id && /g702/i.test(sh.name) && (sh.summaryFields ?? []).length > 0,
    );
    if (g702) {
      store().switchSheet(g702.id);
      store().runAsOneStep(() => {
        store().upsertSummaryField({ name: "Application No", type: "number", value: nextPeriod });
        if (nextPeriodDate?.trim()) {
          store().upsertSummaryField({ name: "Period To", type: "date", value: nextPeriodDate.trim() });
        }
      });
    }
  } finally {
    if (store().sheet.id !== prevActiveId) {
      store().switchSheet(prevActiveId);
    }
  }

  return {
    closedPeriod: periodNo,
    nextPeriod,
    snapshotSheetId: String(snapSheetId),
    snapshotSheetName: snapName,
    rolledRowCount,
    totalPreviousCompleted,
  };
};

export const h_bim_analyzeReconciliation: (args: _AT.P_bim_analyzeReconciliation) => unknown = (args) => {
  const { sheet, formulas } = store();
  return evaluateBimReconciliation(sheet, formulas, {
    qty2dColumnId: args.qty2dColumn,
    qty3dColumnId: args.qty3dColumn,
    tolerancePct: args.tolerancePct,
    defaultStrategy: args.defaultStrategy,
    lineChoices: args.lineChoices,
  });
};

export const h_bim_applyReconciliation: (args: _AT.P_bim_applyReconciliation) => unknown = (args) => {
  const s0 = store();
  const analysis = evaluateBimReconciliation(s0.sheet, s0.formulas, {
    qty2dColumnId: args.qty2dColumn,
    qty3dColumnId: args.qty3dColumn,
    tolerancePct: args.tolerancePct,
    defaultStrategy: args.defaultStrategy,
    lineChoices: args.lineChoices,
  });
  if ("error" in analysis) return analysis;

  const targetName = args.targetColumn?.trim() || "Reconciled Qty";
  let updatedRows = 0;

  s0.runAsOneStep(() => {
    const cur = store();
    let col = cur.sheet.columns.find((c) => c.name.trim().toLowerCase() === targetName.toLowerCase());
    if (!col) {
      const id = cur.addColumn(targetName, "number", null);
      if (id) col = store().sheet.columns.find((c) => c.id === id);
    }
    if (!col) return;
    const writes: { rowId: RowId; columnId: ColumnId; value: number }[] = analysis.rows.map((r) => ({
      rowId: r.rowId as RowId,
      columnId: col!.id,
      value: r.reconciledQty,
    }));
    if (writes.length > 0) {
      store().setCells(writes);
      updatedRows = writes.length;
    }
  });

  return {
    columnName: targetName,
    updatedRows,
    totalReconciled: analysis.totalReconciled,
    flaggedCount: analysis.flaggedCount,
  };
};

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

export const h_spreadsheet_exportPdf: (args: _AT.P_spreadsheet_exportPdf) => Promise<unknown> = async (args) => {
  const { sheet, sheets, formulas } = store();
  const [
    { ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY },
    { payAppWorkbookToPdfPages, bidLevelingToPdfPages, pivotMatrixToPdfPages, summaryScenariosToPdfPages, bimReconciliationToPdfPages },
    { pagesToPdf },
  ] = await Promise.all([
    import("../../output/faceStore"),
    import("../../output/workbookReports"),
    import("../../output/pdf"),
  ]);

  await ensureFamilyLoaded(SHIPPED_FAMILY).catch(() => {
    /* headless/Node callers without browser fetch fall back to standard PDF font metrics */
  });
  const measure = faceMeasurer(SHIPPED_FAMILY) ?? undefined;
  const stem = (sheet.name || "workbook").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workbook";

  let pages;
  let filename = `${stem}-${args.kind}.pdf`;

  if (args.kind === "payApp") {
    ({ pages } = payAppWorkbookToPdfPages(sheets, {
      family: SHIPPED_FAMILY,
      measure,
      projectTitle: sheet.name,
    }));
    filename = `${stem}-pay-application.pdf`;
  } else if (args.kind === "bidLeveling") {
    const analysis = evaluateBidLeveling(sheet, formulas, {
      baselineColumnId: args.baselineColumn,
      autoPlugScopeGaps: args.autoPlugScopeGaps,
      outlierThresholdPct: args.outlierThresholdPct,
      divisionAwards: args.divisionAwards,
    });
    if ("error" in analysis) return analysis;
    ({ pages } = bidLevelingToPdfPages(analysis, {
      family: SHIPPED_FAMILY,
      measure,
      title: sheet.name,
    }));
    filename = `${stem}-bid-leveling.pdf`;
  } else if (args.kind === "scenarios") {
    const { evaluateSummaryScenarios } = await import("../../engine/summaryScenarios");
    const comparison = evaluateSummaryScenarios(sheet, sheets);
    ({ pages } = summaryScenariosToPdfPages(comparison, {
      family: SHIPPED_FAMILY,
      measure,
      title: sheet.name,
    }));
    filename = `${stem}-ve-scenarios.pdf`;
  } else if (args.kind === "reconciliation") {
    const analysis = evaluateBimReconciliation(sheet, formulas, {
      qty2dColumnId: args.qty2dColumn,
      qty3dColumnId: args.qty3dColumn,
      tolerancePct: args.tolerancePct,
      defaultStrategy: args.defaultStrategy,
      lineChoices: args.lineChoices,
    });
    if ("error" in analysis) return analysis;
    ({ pages } = bimReconciliationToPdfPages(analysis, {
      family: SHIPPED_FAMILY,
      measure,
      title: sheet.name,
    }));
    filename = `${stem}-2d-3d-reconciliation.pdf`;
  } else {
    const rowField = args.rowField || sheet.columns[0]?.id || "";
    const pivot = computePivotMatrix(sheet, formulas, {
      rowField,
      ...(args.colField ? { colField: args.colField } : {}),
      ...(args.valueField ? { valueField: args.valueField } : {}),
      agg: args.agg,
    });
    if ("error" in pivot) return pivot;
    ({ pages } = pivotMatrixToPdfPages(pivot, {
      family: SHIPPED_FAMILY,
      measure,
      title: sheet.name,
    }));
    filename = `${stem}-pivot.pdf`;
  }

  const bytes = pagesToPdf(pages, { library: faceLibrary() });
  return {
    filename,
    mime: "application/pdf",
    artifact: "pdf" as const,
    base64: bytesToBase64(bytes),
    pages: pages.length,
    kind: args.kind,
  };
};

export const h_spreadsheet_toggleShowFormulas = () => {
  const st = useWorkbookMatrixModalStore.getState();
  st.toggleShowFormulas();
  return { showFormulas: useWorkbookMatrixModalStore.getState().showFormulas };
};

export const h_spreadsheet_saveScenario: (args: _AT.P_spreadsheet_saveScenario) => unknown = ({ name, note }) => {
  const id = store().saveSummaryScenario({ name, note });
  const sc = (store().sheet.summaryScenarios ?? []).find((s) => s.id === id);
  return {
    id,
    name: sc?.name ?? name,
    fieldCount: Object.keys(sc?.values ?? {}).length,
    totalScenarios: (store().sheet.summaryScenarios ?? []).length,
  };
};

export const h_spreadsheet_applyScenario: (args: _AT.P_spreadsheet_applyScenario) => unknown = ({ id }) => {
  const target = (store().sheet.summaryScenarios ?? []).find(
    (s) => s.id === id || s.name.trim().toLowerCase() === id.trim().toLowerCase(),
  );
  if (!target) return { error: `Scenario "${id}" not found on this sheet.` };
  store().applySummaryScenario(target.id);
  return { id: target.id, name: target.name, applied: true };
};

export const h_spreadsheet_deleteScenario: (args: _AT.P_spreadsheet_deleteScenario) => unknown = ({ id }) => {
  const deleted = store().deleteSummaryScenario(id);
  return { id, deleted, remaining: (store().sheet.summaryScenarios ?? []).length };
};

export const h_spreadsheet_compareScenarios = async () => {
  const { evaluateSummaryScenarios } = await import("../../engine/summaryScenarios");
  const { sheet, sheets } = store();
  return evaluateSummaryScenarios(sheet, sheets);
};

export const h_spreadsheet_audit5d = async () => {
  const { audit5dWorkbook } = await import("../../engine/aiWorkbookWorkflows");
  const { sheet, sheets } = store();
  return audit5dWorkbook(sheet, sheets);
};

export const h_spreadsheet_proposeVePlan: (args: _AT.P_spreadsheet_proposeVePlan) => Promise<unknown> = async ({
  targetBudget,
}) => {
  const { propose5dVePlan } = await import("../../engine/aiWorkbookWorkflows");
  const { sheet, sheets } = store();
  return propose5dVePlan(sheet, sheets, targetBudget);
};

export const h_spreadsheet_draftPayAppSummary = async () => {
  const { draft5dPayAppSummary } = await import("../../engine/aiWorkbookWorkflows");
  const { sheet, sheets } = store();
  return draft5dPayAppSummary(sheets, sheet);
};
