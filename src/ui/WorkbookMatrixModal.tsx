import { useEffect, useMemo, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { Select } from "../common/Select";
import { useSheetStore } from "../store/sheetStore";
import { useCollabStore } from "../state/collabStore";
import { useNoticeStore } from "../state/noticeStore";
import { probeRemoteMcp, type RemoteMcpTool } from "../engine/remoteMcpClient";
import { useWorkbookMatrixModalStore, type WorkbookMatrixTab } from "../state/workbookMatrixModalStore";
import { conductor } from "../conductor/actions";
import { computePivotMatrix, PIVOT_AGGS, pivotMatrixToCsv, type PivotAgg } from "../engine/pivotMatrix";
import { bidLevelingToCsv, detectBidLevelingColumns, evaluateBidLeveling } from "../engine/bidLeveling";
import {
  bimReconciliationToCsv,
  detectReconciliationColumns,
  evaluateBimReconciliation,
  RECONCILE_STRATEGIES,
  type ReconcileStrategy,
} from "../engine/bimReconciliation";
import { evaluateSummaryScenarios } from "../engine/summaryScenarios";
import { solveGoalSeek, type GoalSeekResult } from "../engine/goalSeek";
import { isDerivedColumn } from "../model/column";
import { formulaSource, isFormula } from "../engine/formula/parse";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { useT } from "../i18n";

function fmtMoney(n: number): string {
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function WorkbookMatrixModal() {
  const { tr } = useT();
  const isOpen = useWorkbookMatrixModalStore((s) => s.isOpen);
  const activeTab = useWorkbookMatrixModalStore((s) => s.activeTab);
  const pendingPdfKind = useWorkbookMatrixModalStore((s) => s.pendingPdfKind);
  const clearPendingPdf = useWorkbookMatrixModalStore((s) => s.clearPendingPdf);
  const pendingRecordSovExport = useWorkbookMatrixModalStore((s) => s.pendingRecordSovExport);
  const clearPendingRecordSovExport = useWorkbookMatrixModalStore((s) => s.clearPendingRecordSovExport);
  const pendingWorkbookXlsxExport = useWorkbookMatrixModalStore((s) => s.pendingWorkbookXlsxExport);
  const clearPendingWorkbookXlsxExport = useWorkbookMatrixModalStore((s) => s.clearPendingWorkbookXlsxExport);
  const setTab = useWorkbookMatrixModalStore((s) => s.setTab);
  const close = useWorkbookMatrixModalStore((s) => s.close);

  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const formulas = useSheetStore((s) => s.formulas);
  const select = useSheetStore((s) => s.select);
  const saveSummaryScenario = useSheetStore((s) => s.saveSummaryScenario);
  const applySummaryScenario = useSheetStore((s) => s.applySummaryScenario);
  const deleteSummaryScenario = useSheetStore((s) => s.deleteSummaryScenario);
  const [newScenarioName, setNewScenarioName] = useState("");
  const [newScenarioNote, setNewScenarioNote] = useState("");

  // --- Suite Sync (/mcp) state (token stays in memory only, never persisted) ---
  const collabServerUrl = useCollabStore((s) => s.serverUrl);
  const collabRoomId = useCollabStore((s) => s.room);
  const [syncUrl, setSyncUrl] = useState(() => collabServerUrl || "http://localhost:8080");
  const [syncRoomId, setSyncRoomId] = useState(() => sheet.roomId || collabRoomId || "project:5d");
  const [syncToken, setSyncToken] = useState("");
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncTools, setSyncTools] = useState<readonly RemoteMcpTool[] | null>(null);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useModalFocus(dialogRef, { open: isOpen });

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isTopModalNow(dialogRef.current)) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, close]);

  // --- Pivot state ---
  const visibleCols = useMemo(() => sheet.columns.filter((c) => !c.hidden), [sheet.columns]);
  const numericCols = useMemo(
    () => sheet.columns.filter((c) => c.type === "number" || c.type === "currency" || c.type === "percent" || c.type === "formula"),
    [sheet.columns],
  );
  const [rowField, setRowField] = useState<string>("");
  const [colField, setColField] = useState<string>("");
  const [valueField, setValueField] = useState<string>("");
  const [agg, setAgg] = useState<PivotAgg>("sum");
  const [includeSummaries, setIncludeSummaries] = useState(false);

  const effectiveRowField = rowField && sheet.columns.some((c) => c.id === rowField) ? rowField : (visibleCols[0]?.id ?? "");
  const effectiveColField = colField && sheet.columns.some((c) => c.id === colField) ? colField : "";
  const effectiveValField =
    valueField && sheet.columns.some((c) => c.id === valueField)
      ? valueField
      : (numericCols[0]?.id ?? "");

  const pivotResult = useMemo(() => {
    if (!isOpen || activeTab !== "pivot" || !effectiveRowField) return null;
    return computePivotMatrix(sheet, formulas, {
      rowField: effectiveRowField,
      ...(effectiveColField ? { colField: effectiveColField } : {}),
      ...(effectiveValField ? { valueField: effectiveValField } : {}),
      agg,
      includeSummaryRows: includeSummaries,
    });
  }, [isOpen, activeTab, sheet, formulas, effectiveRowField, effectiveColField, effectiveValField, agg, includeSummaries]);

  // --- Bid Leveling state ---
  const detectedBid = useMemo(() => detectBidLevelingColumns(sheet), [sheet]);
  const [baselineColId, setBaselineColId] = useState<string>("");
  const [autoPlug, setAutoPlug] = useState(true);
  const [outlierPct, setOutlierPct] = useState("15");
  const [divisionAwards, setDivisionAwards] = useState<Record<string, string>>({});
  const [promoting, setPromoting] = useState(false);

  const effectiveBaselineId =
    baselineColId && sheet.columns.some((c) => c.id === baselineColId)
      ? baselineColId
      : (detectedBid.baselineColumnId ?? numericCols[0]?.id ?? "");

  const bidAnalysis = useMemo(() => {
    if (!isOpen || activeTab !== "bidLeveling" || !effectiveBaselineId) return null;
    const thresh = Number(outlierPct);
    return evaluateBidLeveling(sheet, formulas, {
      baselineColumnId: effectiveBaselineId,
      autoPlugScopeGaps: autoPlug,
      outlierThresholdPct: Number.isFinite(thresh) && thresh > 0 ? thresh : 15,
      divisionAwards,
    });
  }, [isOpen, activeTab, sheet, formulas, effectiveBaselineId, autoPlug, outlierPct, divisionAwards]);

  // --- 2D vs 3D BIM Reconciliation state ---
  const detectedRec = useMemo(() => detectReconciliationColumns(sheet), [sheet]);
  const [qty2dColId, setQty2dColId] = useState<string>("");
  const [qty3dColId, setQty3dColId] = useState<string>("");
  const [recTolPct, setRecTolPct] = useState("5");
  const [recDefaultStrategy, setRecDefaultStrategy] = useState<ReconcileStrategy>("max");
  const [recLineChoices, setRecLineChoices] = useState<Record<string, ReconcileStrategy>>({});
  const [applyingRec, setApplyingRec] = useState(false);

  const effective2dColId =
    qty2dColId && sheet.columns.some((c) => c.id === qty2dColId)
      ? qty2dColId
      : (detectedRec.qty2dColumnId ?? numericCols[0]?.id ?? "");
  const effective3dColId =
    qty3dColId && sheet.columns.some((c) => c.id === qty3dColId)
      ? qty3dColId
      : (detectedRec.qty3dColumnId ?? numericCols.find((c) => c.id !== effective2dColId)?.id ?? "");

  const recAnalysis = useMemo(() => {
    if (!isOpen || activeTab !== "reconcile" || !effective2dColId || !effective3dColId) return null;
    const tol = Number(recTolPct);
    return evaluateBimReconciliation(sheet, formulas, {
      qty2dColumnId: effective2dColId,
      qty3dColumnId: effective3dColId,
      tolerancePct: Number.isFinite(tol) && tol >= 0 ? tol : 5,
      defaultStrategy: recDefaultStrategy,
      lineChoices: recLineChoices,
    });
  }, [isOpen, activeTab, sheet, formulas, effective2dColId, effective3dColId, recTolPct, recDefaultStrategy, recLineChoices]);

  // --- Goal Seek state ---
  const formulaTargets = useMemo(() => {
    const out: { value: string; label: string; kind: "summary" | "cell"; rowId?: string; colId?: string; name?: string }[] = [];
    for (const f of sheet.summaryFields ?? []) {
      if (isFormula(f.value)) {
        out.push({ value: `summary:${f.name}`, label: `[${f.name}]# (Summary formula)`, kind: "summary", name: f.name });
      }
    }
    for (let ri = 0; ri < Math.min(sheet.rows.length, 200); ri++) {
      const r = sheet.rows[ri]!;
      for (const c of sheet.columns) {
        const raw = r.cells[c.id];
        const src = formulaSource(c.formula, raw);
        if (src === "cell" || src === "column") {
          out.push({
            value: `cell:${r.id}:${c.id}`,
            label: `Row ${ri + 1} · ${c.name}`,
            kind: "cell",
            rowId: String(r.id),
            colId: String(c.id),
          });
        }
      }
    }
    return out;
  }, [sheet]);

  const numericVariables = useMemo(() => {
    const out: { value: string; label: string; kind: "summary" | "cell"; rowId?: string; colId?: string; name?: string }[] = [];
    for (const f of sheet.summaryFields ?? []) {
      if (!isFormula(f.value) && !f.locked && (f.type === "number" || f.type === "currency" || f.type === "percent")) {
        out.push({ value: `summary:${f.name}`, label: `[${f.name}]# (${f.type})`, kind: "summary", name: f.name });
      }
    }
    for (let ri = 0; ri < Math.min(sheet.rows.length, 100); ri++) {
      const r = sheet.rows[ri]!;
      for (const c of sheet.columns) {
        if (isDerivedColumn(c) || c.locked) continue;
        if (c.type !== "number" && c.type !== "currency" && c.type !== "percent") continue;
        const raw = r.cells[c.id];
        if (isFormula(raw)) continue;
        out.push({
          value: `cell:${r.id}:${c.id}`,
          label: `Row ${ri + 1} · ${c.name}`,
          kind: "cell",
          rowId: String(r.id),
          colId: String(c.id),
        });
      }
    }
    return out;
  }, [sheet]);

  const [gsTargetKey, setGsTargetKey] = useState("");
  const [gsVarKey, setGsVarKey] = useState("");
  const [gsGoal, setGsGoal] = useState("");
  const [gsPreview, setGsPreview] = useState<GoalSeekResult | null>(null);

  const effectiveTargetKey =
    gsTargetKey && formulaTargets.some((t) => t.value === gsTargetKey)
      ? gsTargetKey
      : (formulaTargets[0]?.value ?? "");
  const effectiveVarKey =
    gsVarKey && numericVariables.some((v) => v.value === gsVarKey)
      ? gsVarKey
      : (numericVariables[0]?.value ?? "");

  useEffect(() => {
    if (!pendingPdfKind) return;
    const kind = pendingPdfKind;
    clearPendingPdf();
    void conductor.dispatch("spreadsheet.exportPdf", { kind }).then(async (res) => {
      if (!res.ok) {
        useNoticeStore.getState().show(res.error ?? "PDF export failed.");
        return;
      }
      const payload = res.result as { error?: string; filename?: string; base64?: string; pages?: number };
      if (payload.error || !payload.base64) {
        useNoticeStore.getState().show(payload.error ?? "PDF export failed.");
        return;
      }
      await saveArtifact({
        defaultName: payload.filename ?? `${sheet.name || "workbook"}-${kind}.pdf`,
        data: decodeBase64Bytes(payload.base64),
        mime: "application/pdf",
        format: ARTIFACT_FORMATS.pdf,
        title: `Export ${payload.filename ?? "PDF"}`,
      });
      useNoticeStore.getState().show(`Saved ${payload.filename ?? "report.pdf"} (${payload.pages ?? 1} page(s)).`);
    });
  }, [pendingPdfKind, clearPendingPdf, sheet.name]);

  useEffect(() => {
    if (!pendingRecordSovExport) return;
    clearPendingRecordSovExport();
    void conductor.dispatch("interop.exportSovHandoff", {}).then(async (res) => {
      if (!res.ok) {
        useNoticeStore.getState().show(res.error ?? "Record SOV export failed.");
        return;
      }
      const payload = res.result as {
        error?: string;
        filename?: string;
        text?: string;
        applicationNumber?: number;
        lineCount?: number;
      };
      if (payload.error || !payload.text) {
        useNoticeStore.getState().show(payload.error ?? "Record SOV export failed.");
        return;
      }
      const fname = payload.filename ?? `${sheet.name || "pay-app"}-record-sov.json`;
      await saveArtifact({
        defaultName: fname,
        data: new TextEncoder().encode(payload.text),
        mime: "application/json",
        format: ARTIFACT_FORMATS.json,
        title: `Export ${fname}`,
      });
      useNoticeStore
        .getState()
        .show(`Saved ${fname} (App #${payload.applicationNumber ?? 1}, ${payload.lineCount ?? 0} lines) for Amalgative Record.`);
    });
  }, [pendingRecordSovExport, clearPendingRecordSovExport, sheet.name]);

  useEffect(() => {
    if (!pendingWorkbookXlsxExport) return;
    clearPendingWorkbookXlsxExport();
    void conductor.dispatch("file.exportXlsx", { allSheets: true }).then(async (res) => {
      if (!res.ok) {
        useNoticeStore.getState().show(res.error ?? "Workbook .xlsx export failed.");
        return;
      }
      const payload = res.result as { error?: string; filename?: string; base64?: string; rows?: number };
      if (payload.error || !payload.base64) {
        useNoticeStore.getState().show(payload.error ?? "Workbook .xlsx export failed.");
        return;
      }
      const fname = payload.filename ?? `${sheet.name || "workbook"}.xlsx`;
      await saveArtifact({
        defaultName: fname,
        data: decodeBase64Bytes(payload.base64),
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        format: ARTIFACT_FORMATS.xlsx,
        title: `Export ${fname}`,
      });
      useNoticeStore
        .getState()
        .show(`Saved ${fname} (${sheets.length} tab(s), ${payload.rows ?? 0} rows).`);
    });
  }, [pendingWorkbookXlsxExport, clearPendingWorkbookXlsxExport, sheet.name, sheets.length]);

  const scenarioComparison = useMemo(() => {
    if (!isOpen || activeTab !== "scenarios") return null;
    return evaluateSummaryScenarios(sheet, sheets);
  }, [isOpen, activeTab, sheet, sheets]);

  if (!isOpen) return null;

  const runGoalSeekPreview = () => {
    const tObj = formulaTargets.find((t) => t.value === effectiveTargetKey);
    const vObj = numericVariables.find((v) => v.value === effectiveVarKey);
    const goalNum = Number(gsGoal.replace(/[$,\s]/g, ""));
    if (!tObj || !vObj || !Number.isFinite(goalNum)) {
      setGsPreview({ ok: false, error: "Select a formula target, a variable input, and a numeric goal." });
      return;
    }
    const res = solveGoalSeek(sheet, sheets, {
      target:
        tObj.kind === "summary"
          ? { kind: "summary", name: tObj.name! }
          : { kind: "cell", rowId: tObj.rowId!, columnId: tObj.colId! },
      variable:
        vObj.kind === "summary"
          ? { kind: "summary", name: vObj.name! }
          : { kind: "cell", rowId: vObj.rowId!, columnId: vObj.colId! },
      goal: goalNum,
    });
    setGsPreview(res);
  };

  const applyGoalSeek = async () => {
    const tObj = formulaTargets.find((t) => t.value === effectiveTargetKey);
    const vObj = numericVariables.find((v) => v.value === effectiveVarKey);
    const goalNum = Number(gsGoal.replace(/[$,\s]/g, ""));
    if (!tObj || !vObj || !Number.isFinite(goalNum)) return;
    const r = await conductor.dispatch("spreadsheet.goalSeek", {
      ...(tObj.kind === "summary"
        ? { targetSummaryField: tObj.name }
        : { targetRowId: tObj.rowId, targetColumnId: tObj.colId }),
      ...(vObj.kind === "summary"
        ? { variableSummaryField: vObj.name }
        : { variableRowId: vObj.rowId, variableColumnId: vObj.colId }),
      goal: goalNum,
      apply: true,
    });
    if (!r.ok) {
      useNoticeStore.getState().show(r.error ?? "Goal Seek failed.");
      return;
    }
    const res = r.result as GoalSeekResult & { error?: string };
    if ("error" in res && res.error) {
      useNoticeStore.getState().show(res.error);
      return;
    }
    setGsPreview(res);
    useNoticeStore.getState().show(tr("Goal Seek applied in one undo step."));
  };

  const promoteAward = async (dest: "sov" | "schedule") => {
    if (promoting) return;
    setPromoting(true);
    try {
      const action = dest === "sov" ? "bid.promoteToSov" : "bid.promoteToSchedule";
      const r = await conductor.dispatch(action, {
        baselineColumn: effectiveBaselineId,
        autoPlugScopeGaps: autoPlug,
        outlierThresholdPct: Number(outlierPct) || 15,
        divisionAwards,
      });
      if (!r.ok) {
        useNoticeStore.getState().show(r.error ?? "Promotion failed.");
        return;
      }
      const res = r.result as { error?: string; sheetName?: string; lineCount?: number };
      if (res.error) {
        useNoticeStore.getState().show(res.error);
        return;
      }
      useNoticeStore
        .getState()
        .show(`Promoted ${res.lineCount ?? 0} awarded scope items into "${res.sheetName ?? ""}".`);
      close();
    } finally {
      setPromoting(false);
    }
  };

  const stampAwardsToSheet = async () => {
    if (promoting) return;
    setPromoting(true);
    try {
      const r = await conductor.dispatch("bid.stampAwardsToSheet", {
        baselineColumn: effectiveBaselineId,
        autoPlugScopeGaps: autoPlug,
        outlierThresholdPct: Number(outlierPct) || 15,
        divisionAwards,
      });
      if (!r.ok) {
        useNoticeStore.getState().show(r.error ?? "Award stamping failed.");
        return;
      }
      const res = r.result as { error?: string; stampedRows?: number };
      if (res.error) {
        useNoticeStore.getState().show(res.error);
        return;
      }
      useNoticeStore
        .getState()
        .show(`Stamped winning awards across ${res.stampedRows ?? 0} scope lines.`);
    } finally {
      setPromoting(false);
    }
  };

  const exportPdfReport = async (kind: "pivot" | "bidLeveling" | "reconciliation") => {
    const res = await conductor.dispatch("spreadsheet.exportPdf", {
      kind,
      ...(kind === "pivot"
        ? {
            rowField: effectiveRowField,
            ...(effectiveColField ? { colField: effectiveColField } : {}),
            ...(effectiveValField ? { valueField: effectiveValField } : {}),
            agg,
          }
        : kind === "bidLeveling"
          ? {
              baselineColumn: effectiveBaselineId,
              autoPlugScopeGaps: autoPlug,
              outlierThresholdPct: Number(outlierPct) || 15,
              divisionAwards,
            }
          : {
              qty2dColumn: effective2dColId,
              qty3dColumn: effective3dColId,
              tolerancePct: Number(recTolPct) || 5,
              defaultStrategy: recDefaultStrategy,
              lineChoices: recLineChoices,
            }),
    });
    if (!res.ok) {
      useNoticeStore.getState().show(res.error ?? "PDF export failed.");
      return;
    }
    const payload = res.result as { error?: string; filename?: string; base64?: string; pages?: number };
    if (payload.error || !payload.base64) {
      useNoticeStore.getState().show(payload.error ?? "PDF export failed.");
      return;
    }
    await saveArtifact({
      defaultName: payload.filename ?? `${sheet.name || "workbook"}-${kind}.pdf`,
      data: decodeBase64Bytes(payload.base64),
      mime: "application/pdf",
      format: ARTIFACT_FORMATS.pdf,
      title: `Export ${payload.filename ?? "PDF"}`,
    });
    useNoticeStore.getState().show(`Saved ${payload.filename ?? "report.pdf"} (${payload.pages ?? 1} page(s)).`);
  };

  const applyReconciliation = async () => {
    if (applyingRec) return;
    setApplyingRec(true);
    try {
      const r = await conductor.dispatch("bim.applyReconciliation", {
        qty2dColumn: effective2dColId,
        qty3dColumn: effective3dColId,
        tolerancePct: Number(recTolPct) || 5,
        defaultStrategy: recDefaultStrategy,
        lineChoices: recLineChoices,
      });
      if (!r.ok) {
        useNoticeStore.getState().show(r.error ?? "Reconciliation failed.");
        return;
      }
      const out = r.result as { error?: string; updatedRows?: number; columnName?: string };
      if (out.error) {
        useNoticeStore.getState().show(out.error);
        return;
      }
      useNoticeStore
        .getState()
        .show(`Applied ${out.updatedRows ?? 0} reconciled quantities into "${out.columnName ?? "Reconciled Qty"}".`);
      close();
    } finally {
      setApplyingRec(false);
    }
  };

  const tabBtn = (id: WorkbookMatrixTab, label: string) => (
    <button
      key={id}
      type="button"
      data-matrix-tab={id}
      className={activeTab === id ? "btn" : "tool"}
      onClick={() => setTab(id)}
      style={{ fontSize: 11.5, padding: "4px 10px" }}
    >
      {tr(label)}
    </button>
  );

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={tr("Workbook Matrix, Bid Leveling & Goal Seek")}
      data-workbook-matrix-modal
      className="modal-backdrop"
      onClick={close}
      style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(1040px, 96vw)",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 8,
          boxShadow: "0 16px 40px rgba(0,0,0,0.48)",
          color: "var(--text)",
          fontSize: 12,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "10px 14px",
            borderBottom: "1px solid var(--border)",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <strong style={{ fontSize: 13.5 }}>{tr("5D Workbook Analysis")}</strong>
            <span style={{ color: "var(--text-dim)", fontSize: 11 }}>· {sheet.name}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {tabBtn("pivot", "Pivot Matrix")}
            {tabBtn("bidLeveling", "Bid Leveling")}
            {tabBtn("reconcile", "2D vs 3D Reconcile")}
            {tabBtn("scenarios", "VE Scenarios")}
            {tabBtn("goalSeek", "Goal Seek")}
            {tabBtn("suiteSync", "Suite Sync")}
            <button type="button" className="tool" onClick={close} aria-label={tr("Close")}>
              ✕
            </button>
          </div>
        </div>

        <div style={{ flex: "1 1 auto", overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
          {activeTab === "pivot" && (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
                  <span style={{ color: "var(--text-dim)" }}>{tr("Rows")}</span>
                  <Select
                    ariaLabel={tr("Pivot rows")}
                    value={effectiveRowField}
                    onChange={setRowField}
                    options={sheet.columns.map((c) => ({ value: c.id, label: c.name }))}
                    style={{ width: 170 }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
                  <span style={{ color: "var(--text-dim)" }}>{tr("Columns (optional)")}</span>
                  <Select
                    ariaLabel={tr("Pivot columns")}
                    value={effectiveColField}
                    onChange={setColField}
                    options={[{ value: "", label: "— None (1D rollup) —" }, ...sheet.columns.map((c) => ({ value: c.id, label: c.name }))]}
                    style={{ width: 170 }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
                  <span style={{ color: "var(--text-dim)" }}>{tr("Values")}</span>
                  <Select
                    ariaLabel={tr("Pivot values")}
                    value={effectiveValField}
                    onChange={setValueField}
                    options={[{ value: "", label: "— Row count —" }, ...numericCols.map((c) => ({ value: c.id, label: c.name }))]}
                    style={{ width: 170 }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
                  <span style={{ color: "var(--text-dim)" }}>{tr("Aggregation")}</span>
                  <Select
                    ariaLabel={tr("Pivot aggregation")}
                    value={agg}
                    onChange={(v) => setAgg(v as PivotAgg)}
                    options={PIVOT_AGGS.map((a) => ({ value: a, label: a.toUpperCase() }))}
                    style={{ width: 120 }}
                  />
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, paddingBottom: 4 }}>
                  <input
                    type="checkbox"
                    checked={includeSummaries}
                    onChange={(e) => setIncludeSummaries(e.target.checked)}
                  />
                  {tr("Include WBS summary rows")}
                </label>
                {pivotResult && !("error" in pivotResult) && (
                  <>
                    <button
                      type="button"
                      className="tool"
                      onClick={() => {
                        const csv = pivotMatrixToCsv(pivotResult);
                        void saveArtifact({
                          defaultName: `${sheet.name || "sheet"}-pivot.csv`,
                          data: csv,
                          mime: "text/csv;charset=utf-8",
                          format: ARTIFACT_FORMATS.csv,
                          title: "Export Pivot Matrix CSV",
                        });
                      }}
                    >
                      {tr("Export CSV")}
                    </button>
                    <button
                      type="button"
                      className="tool"
                      data-export-pivot-pdf
                      onClick={() => void exportPdfReport("pivot")}
                    >
                      {tr("Export PDF…")}
                    </button>
                  </>
                )}
              </div>

              {pivotResult && "error" in pivotResult ? (
                <div style={{ color: "var(--danger)", padding: 10 }}>{pivotResult.error}</div>
              ) : pivotResult ? (
                <div style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: 6 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
                    <thead>
                      <tr style={{ background: "var(--bg-app)", borderBottom: "1px solid var(--border)" }}>
                        <th style={{ textAlign: "left", padding: "6px 8px" }}>{pivotResult.rowFieldName}</th>
                        {pivotResult.colKeys.map((ck) => (
                          <th key={ck} style={{ textAlign: "right", padding: "6px 8px" }}>
                            {ck}
                          </th>
                        ))}
                        {pivotResult.colFieldName && (
                          <th style={{ textAlign: "right", padding: "6px 8px" }}>{tr("Total")}</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {pivotResult.rowKeys.map((rk, ri) => (
                        <tr key={rk} style={{ borderBottom: "1px solid var(--border)" }}>
                          <td style={{ padding: "5px 8px", fontWeight: 600 }}>{rk}</td>
                          {pivotResult.cells[ri]!.map((val, ci) => {
                            const matches = pivotResult.matchingRowIds[ri]![ci] ?? [];
                            return (
                              <td
                                key={ci}
                                title={matches.length > 0 ? `${matches.length} matching row(s) — click to jump` : undefined}
                                onClick={() => {
                                  if (matches[0]) {
                                    select(matches[0] as never, (effectiveValField || effectiveRowField) as never);
                                    close();
                                  }
                                }}
                                style={{
                                  textAlign: "right",
                                  padding: "5px 8px",
                                  cursor: matches.length > 0 ? "pointer" : "default",
                                  fontVariantNumeric: "tabular-nums",
                                }}
                              >
                                {agg === "count" ? val : fmtMoney(val)}
                              </td>
                            );
                          })}
                          {pivotResult.colFieldName && (
                            <td style={{ textAlign: "right", padding: "5px 8px", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                              {agg === "count" ? pivotResult.rowTotals[ri]! : fmtMoney(pivotResult.rowTotals[ri]!)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: "var(--bg-app)", fontWeight: 700, borderTop: "2px solid var(--border)" }}>
                        <td style={{ padding: "6px 8px" }}>{tr("TOTAL")}</td>
                        {pivotResult.colTotals.map((ct, ci) => (
                          <td key={ci} style={{ textAlign: "right", padding: "6px 8px", fontVariantNumeric: "tabular-nums" }}>
                            {agg === "count" ? ct : fmtMoney(ct)}
                          </td>
                        ))}
                        {pivotResult.colFieldName && (
                          <td style={{ textAlign: "right", padding: "6px 8px", fontVariantNumeric: "tabular-nums" }}>
                            {agg === "count" ? pivotResult.grandTotal : fmtMoney(pivotResult.grandTotal)}
                          </td>
                        )}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : null}
            </>
          )}

          {activeTab === "bidLeveling" && (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
                  <span style={{ color: "var(--text-dim)" }}>{tr("Estimator Baseline column")}</span>
                  <Select
                    ariaLabel={tr("Estimator Baseline column")}
                    value={effectiveBaselineId}
                    onChange={setBaselineColId}
                    options={numericCols.map((c) => ({ value: c.id, label: c.name }))}
                    style={{ width: 200 }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
                  <span style={{ color: "var(--text-dim)" }}>{tr("Outlier threshold (%)")}</span>
                  <input
                    aria-label={tr("Outlier threshold percent")}
                    type="number"
                    min={1}
                    max={100}
                    value={outlierPct}
                    onChange={(e) => setOutlierPct(e.target.value)}
                    style={{ width: 76, height: 26, padding: "0 6px" }}
                  />
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, paddingBottom: 5 }}>
                  <input type="checkbox" checked={autoPlug} onChange={(e) => setAutoPlug(e.target.checked)} />
                  {tr("Auto-plug missing scope gaps with Baseline")}
                </label>
                {bidAnalysis && !("error" in bidAnalysis) && (
                  <div style={{ marginLeft: "auto", display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <button
                      type="button"
                      className="tool"
                      data-export-bid-csv
                      onClick={() => {
                        const csv = bidLevelingToCsv(bidAnalysis);
                        void saveArtifact({
                          defaultName: `${sheet.name || "bid-leveling"}.csv`,
                          data: new TextEncoder().encode(csv),
                          mime: "text/csv;charset=utf-8",
                          format: ARTIFACT_FORMATS.csv,
                          title: "Export Bid Leveling CSV",
                        });
                      }}
                    >
                      {tr("Export CSV")}
                    </button>
                    <button
                      type="button"
                      className="tool"
                      data-export-bid-pdf
                      onClick={() => void exportPdfReport("bidLeveling")}
                    >
                      {tr("Export PDF…")}
                    </button>
                    <button
                      type="button"
                      className="tool"
                      data-stamp-bid-awards
                      disabled={promoting}
                      onClick={() => void stampAwardsToSheet()}
                    >
                      {tr("Stamp Awards")}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      data-promote-bid-sov
                      disabled={promoting}
                      onClick={() => void promoteAward("sov")}
                    >
                      {tr("Promote to SOV")}
                    </button>
                    <button
                      type="button"
                      className="tool"
                      data-promote-bid-schedule
                      disabled={promoting}
                      onClick={() => void promoteAward("schedule")}
                    >
                      {tr("Promote to Schedule")}
                    </button>
                  </div>
                )}
              </div>

              {bidAnalysis && "error" in bidAnalysis ? (
                <div style={{ color: "var(--text-dim)", padding: 12, border: "1px dashed var(--border)", borderRadius: 6 }}>
                  {bidAnalysis.error}
                </div>
              ) : bidAnalysis ? (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 8 }}>
                    <div style={{ padding: 8, background: "var(--bg-app)", border: "1px solid var(--border)", borderRadius: 6 }}>
                      <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{tr("Estimator Baseline")}</div>
                      <div style={{ fontSize: 15, fontWeight: 700 }}>{fmtMoney(bidAnalysis.baselineTotal)}</div>
                    </div>
                    <div style={{ padding: 8, background: "var(--bg-app)", border: "1px solid var(--border)", borderRadius: 6 }}>
                      <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{tr("Selected Split Award")}</div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: "var(--accent)" }}>
                        {fmtMoney(bidAnalysis.combinedAwardTotal)}
                      </div>
                      <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                        {bidAnalysis.combinedSpreadPct >= 0 ? "+" : ""}
                        {bidAnalysis.combinedSpreadPct.toFixed(1)}% vs Baseline
                      </div>
                    </div>
                    {bidAnalysis.bidders.map((b) => (
                      <div
                        key={b.columnId}
                        style={{
                          padding: 8,
                          background: "var(--bg-app)",
                          border: `1px solid ${b.isApparentLow ? "var(--accent)" : "var(--border)"}`,
                          borderRadius: 6,
                        }}
                      >
                        <div style={{ fontSize: 10, color: "var(--text-dim)", display: "flex", justifyContent: "space-between" }}>
                          <span>#{b.rank} {b.bidderName}</span>
                          {b.isApparentLow && <strong style={{ color: "var(--accent)" }}>LOW</strong>}
                        </div>
                        <div style={{ fontSize: 14, fontWeight: 700 }}>{fmtMoney(b.leveledTotal)}</div>
                        <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                          Plugs: {b.scopeGapCount} · Outliers: {b.outlierHighCount + b.outlierLowCount}
                        </div>
                      </div>
                    ))}
                  </div>

                  {bidAnalysis.divisions.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                      <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>{tr("Winning Bidder by Division:")}</span>
                      {bidAnalysis.divisions.map((d) => (
                        <label
                          key={d.division}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "3px 7px",
                            background: "var(--bg-app)",
                            border: "1px solid var(--border)",
                            borderRadius: 5,
                            fontSize: 11,
                          }}
                        >
                          <strong>{d.division}</strong>
                          <Select
                            ariaLabel={`Winning bidder for ${d.division}`}
                            value={d.selectedBidderColumnId ?? ""}
                            onChange={(val) => setDivisionAwards((prev) => ({ ...prev, [d.division]: val }))}
                            options={bidAnalysis.bidders.map((b) => ({ value: b.columnId, label: b.bidderName }))}
                            style={{ width: 130 }}
                          />
                        </label>
                      ))}
                    </div>
                  )}

                  <div style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: 6 }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
                      <thead>
                        <tr style={{ background: "var(--bg-app)", borderBottom: "1px solid var(--border)" }}>
                          <th style={{ textAlign: "left", padding: "6px 8px" }}>CSI</th>
                          <th style={{ textAlign: "left", padding: "6px 8px" }}>{tr("Scope")}</th>
                          <th style={{ textAlign: "right", padding: "6px 8px" }}>{tr("Baseline")}</th>
                          {bidAnalysis.bidders.map((b) => (
                            <th key={b.columnId} style={{ textAlign: "right", padding: "6px 8px" }}>
                              {b.bidderName}
                            </th>
                          ))}
                          <th style={{ textAlign: "left", padding: "6px 8px" }}>{tr("Award")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bidAnalysis.rows.map((r) => (
                          <tr key={r.rowId} style={{ borderBottom: "1px solid var(--border)" }}>
                            <td style={{ padding: "5px 8px", fontFamily: "var(--font-mono, monospace)", fontSize: 10.5 }}>
                              {r.csiCode || r.division}
                            </td>
                            <td style={{ padding: "5px 8px" }}>{r.description}</td>
                            <td style={{ textAlign: "right", padding: "5px 8px", fontVariantNumeric: "tabular-nums" }}>
                              {fmtMoney(r.baselineAmount)}
                            </td>
                            {r.cells.map((c) => {
                              const bg = c.plugged
                                ? "rgba(217, 119, 6, 0.16)"
                                : c.outlier === "high"
                                  ? "rgba(220, 38, 38, 0.16)"
                                  : c.outlier === "low"
                                    ? "rgba(37, 99, 235, 0.15)"
                                    : "transparent";
                              return (
                                <td
                                  key={c.bidderColumnId}
                                  style={{
                                    textAlign: "right",
                                    padding: "5px 8px",
                                    background: bg,
                                    fontVariantNumeric: "tabular-nums",
                                  }}
                                >
                                  <div>{fmtMoney(c.leveledAmount)}</div>
                                  {c.plugged ? (
                                    <span style={{ fontSize: 9.5, color: "#d97706", fontWeight: 700 }}>PLUGGED</span>
                                  ) : c.outlier !== "none" ? (
                                    <span
                                      style={{
                                        fontSize: 9.5,
                                        color: c.outlier === "high" ? "var(--danger)" : "var(--accent)",
                                        fontWeight: 700,
                                      }}
                                    >
                                      {c.variancePct >= 0 ? "+" : ""}
                                      {c.variancePct.toFixed(1)}%
                                    </span>
                                  ) : null}
                                </td>
                              );
                            })}
                            <td style={{ padding: "5px 8px", fontWeight: 600 }}>
                              {r.winningBidderName} ({fmtMoney(r.awardedAmount)})
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </>
          )}

          {activeTab === "reconcile" && (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
                  <span style={{ color: "var(--text-dim)" }}>{tr("2D Takeoff Qty column")}</span>
                  <Select
                    ariaLabel={tr("2D Takeoff Qty column")}
                    value={effective2dColId}
                    onChange={setQty2dColId}
                    options={numericCols.map((c) => ({ value: c.id, label: c.name }))}
                    style={{ width: 170 }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
                  <span style={{ color: "var(--text-dim)" }}>{tr("3D BIM Qty column")}</span>
                  <Select
                    ariaLabel={tr("3D BIM Qty column")}
                    value={effective3dColId}
                    onChange={setQty3dColId}
                    options={numericCols.map((c) => ({ value: c.id, label: c.name }))}
                    style={{ width: 170 }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
                  <span style={{ color: "var(--text-dim)" }}>{tr("Default strategy")}</span>
                  <Select
                    ariaLabel={tr("Reconciliation default strategy")}
                    value={recDefaultStrategy}
                    onChange={(v) => setRecDefaultStrategy(v as ReconcileStrategy)}
                    options={[
                      { value: "max", label: "Conservative MAX(2D, 3D)" },
                      { value: "redline2d", label: "2D Redline Takeoff" },
                      { value: "draft3d", label: "3D Draft BIM" },
                      { value: "average", label: "Average (2D + 3D) / 2" },
                    ]}
                    style={{ width: 195 }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
                  <span style={{ color: "var(--text-dim)" }}>{tr("Tolerance (%)")}</span>
                  <input
                    aria-label={tr("Variance tolerance percent")}
                    type="number"
                    min={0}
                    max={100}
                    value={recTolPct}
                    onChange={(e) => setRecTolPct(e.target.value)}
                    style={{ width: 68, height: 26, padding: "0 6px" }}
                  />
                </label>
                {recAnalysis && !("error" in recAnalysis) && (
                  <div style={{ marginLeft: "auto", display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <button
                      type="button"
                      className="tool"
                      data-export-reconcile-csv
                      onClick={() => {
                        const csv = bimReconciliationToCsv(recAnalysis);
                        void saveArtifact({
                          defaultName: `${sheet.name || "2d-3d-reconciliation"}.csv`,
                          data: new TextEncoder().encode(csv),
                          mime: "text/csv;charset=utf-8",
                          format: ARTIFACT_FORMATS.csv,
                          title: "Export 2D/3D Reconciliation CSV",
                        });
                      }}
                    >
                      {tr("Export CSV")}
                    </button>
                    <button
                      type="button"
                      className="tool"
                      data-export-reconcile-pdf
                      onClick={() => void exportPdfReport("reconciliation")}
                    >
                      {tr("Export PDF…")}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      data-apply-bim-reconcile
                      disabled={applyingRec}
                      onClick={() => void applyReconciliation()}
                    >
                      {tr("Apply Reconciled Quantities")}
                    </button>
                  </div>
                )}
              </div>

              {recAnalysis && "error" in recAnalysis ? (
                <div style={{ color: "var(--text-dim)", padding: 12, border: "1px dashed var(--border)", borderRadius: 6 }}>
                  {recAnalysis.error}
                </div>
              ) : recAnalysis ? (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 8 }}>
                    <div style={{ padding: 8, background: "var(--bg-app)", border: "1px solid var(--border)", borderRadius: 6 }}>
                      <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{tr("2D Takeoff Total")}</div>
                      <div style={{ fontSize: 15, fontWeight: 700 }}>{recAnalysis.total2d.toLocaleString()}</div>
                    </div>
                    <div style={{ padding: 8, background: "var(--bg-app)", border: "1px solid var(--border)", borderRadius: 6 }}>
                      <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{tr("3D BIM Total")}</div>
                      <div style={{ fontSize: 15, fontWeight: 700 }}>{recAnalysis.total3d.toLocaleString()}</div>
                    </div>
                    <div style={{ padding: 8, background: "var(--bg-app)", border: "1px solid var(--border)", borderRadius: 6 }}>
                      <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{tr("Flagged Variances")}</div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: recAnalysis.flaggedCount > 0 ? "var(--danger)" : "var(--accent)" }}>
                        {recAnalysis.flaggedCount} / {recAnalysis.rows.length}
                      </div>
                    </div>
                    <div style={{ padding: 8, background: "var(--bg-app)", border: "1px solid var(--border)", borderRadius: 6 }}>
                      <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{tr("Reconciled Total")}</div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: "var(--accent)" }}>{recAnalysis.totalReconciled.toLocaleString()}</div>
                    </div>
                  </div>

                  <div style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: 6 }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
                      <thead>
                        <tr style={{ background: "var(--bg-app)", borderBottom: "1px solid var(--border)" }}>
                          <th style={{ textAlign: "left", padding: "6px 8px" }}>{tr("Space / CSI")}</th>
                          <th style={{ textAlign: "left", padding: "6px 8px" }}>{tr("Item")}</th>
                          <th style={{ textAlign: "right", padding: "6px 8px" }}>{tr("2D Qty")}</th>
                          <th style={{ textAlign: "right", padding: "6px 8px" }}>{tr("3D BIM")}</th>
                          <th style={{ textAlign: "right", padding: "6px 8px" }}>{tr("Delta")}</th>
                          <th style={{ textAlign: "left", padding: "6px 8px" }}>{tr("Source Choice")}</th>
                          <th style={{ textAlign: "right", padding: "6px 8px" }}>{tr("Reconciled")}</th>
                          <th style={{ textAlign: "center", padding: "6px 8px" }}>{tr("Links")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recAnalysis.rows.map((r) => (
                          <tr key={r.rowId} style={{ borderBottom: "1px solid var(--border)" }}>
                            <td style={{ padding: "5px 8px", color: "var(--text-dim)", fontSize: 11 }}>
                              {r.space} · {r.csiCode}
                            </td>
                            <td style={{ padding: "5px 8px", fontWeight: 600 }}>{r.description}</td>
                            <td style={{ textAlign: "right", padding: "5px 8px", fontVariantNumeric: "tabular-nums" }}>{r.qty2d.toLocaleString()}</td>
                            <td style={{ textAlign: "right", padding: "5px 8px", fontVariantNumeric: "tabular-nums" }}>{r.qty3d.toLocaleString()}</td>
                            <td
                              style={{
                                textAlign: "right",
                                padding: "5px 8px",
                                fontVariantNumeric: "tabular-nums",
                                color: r.flagged ? "var(--danger)" : "var(--text-dim)",
                                fontWeight: r.flagged ? 700 : 400,
                              }}
                            >
                              {r.delta >= 0 ? "+" : ""}
                              {r.delta} ({r.deltaPct >= 0 ? "+" : ""}
                              {r.deltaPct}%)
                            </td>
                            <td style={{ padding: "4px 8px" }}>
                              <Select
                                ariaLabel={`Reconcile strategy for ${r.description}`}
                                value={r.strategy}
                                onChange={(v) =>
                                  setRecLineChoices((prev) => ({ ...prev, [r.rowId]: v as ReconcileStrategy }))
                                }
                                options={RECONCILE_STRATEGIES.map((s) => ({
                                  value: s,
                                  label: s === "redline2d" ? "2D Takeoff" : s === "draft3d" ? "3D BIM" : s === "max" ? "MAX" : "Avg",
                                }))}
                                style={{ width: 108 }}
                              />
                            </td>
                            <td style={{ textAlign: "right", padding: "5px 8px", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                              {r.reconciledQty.toLocaleString()}
                            </td>
                            <td style={{ textAlign: "center", padding: "5px 8px", whiteSpace: "nowrap" }}>
                              {r.redlineUrl && (
                                <a
                                  href={r.redlineUrl}
                                  title={r.redlineUrl}
                                  style={{ fontSize: 10.5, marginRight: 6, color: "var(--accent)" }}
                                >
                                  2D↗
                                </a>
                              )}
                              {r.draftUrl && (
                                <a
                                  href={r.draftUrl}
                                  title={r.draftUrl}
                                  style={{ fontSize: 10.5, color: "var(--accent)" }}
                                >
                                  3D↗
                                </a>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </>
          )}

          {activeTab === "scenarios" && scenarioComparison && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <input
                  type="text"
                  aria-label={tr("New VE scenario name")}
                  data-ve-scenario-name
                  placeholder={tr("Scenario name (e.g. VE Option B)…")}
                  value={newScenarioName}
                  onChange={(e) => setNewScenarioName(e.target.value)}
                  style={{ height: 26, padding: "0 8px", width: 210 }}
                />
                <input
                  type="text"
                  aria-label={tr("New VE scenario note")}
                  placeholder={tr("Optional note…")}
                  value={newScenarioNote}
                  onChange={(e) => setNewScenarioNote(e.target.value)}
                  style={{ height: 26, padding: "0 8px", width: 220 }}
                />
                <button
                  type="button"
                  className="btn"
                  data-ve-scenario-save
                  disabled={!newScenarioName.trim()}
                  onClick={() => {
                    const nm = newScenarioName.trim();
                    if (!nm) return;
                    saveSummaryScenario({ name: nm, note: newScenarioNote.trim() || undefined });
                    useNoticeStore.getState().show(`Saved VE scenario "${nm}".`);
                    setNewScenarioName("");
                    setNewScenarioNote("");
                  }}
                >
                  {tr("Save Current Snapshot")}
                </button>
                <button
                  type="button"
                  className="tool"
                  data-export-scenarios-pdf
                  onClick={() => useWorkbookMatrixModalStore.getState().requestPdfExport("scenarios")}
                  style={{ marginLeft: "auto" }}
                >
                  {tr("Export PDF…")}
                </button>
              </div>

              {scenarioComparison.inputRows.length === 0 && scenarioComparison.outputRows.length === 0 ? (
                <div style={{ color: "var(--text-dim)", padding: 12 }}>
                  {tr("Add Sheet Summary variables (e.g. [OH&P %]#, [Include Alt 1]#, [Grand Total Bid]#) to compare VE scenarios side by side.")}
                </div>
              ) : (
                <div style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: 6 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
                    <thead>
                      <tr style={{ background: "var(--bg-app)", borderBottom: "1px solid var(--border)" }}>
                        <th style={{ textAlign: "left", padding: "6px 8px" }}>{tr("Summary Variable / KPI")}</th>
                        {scenarioComparison.columns.map((col) => (
                          <th key={col.id} style={{ textAlign: "right", padding: "6px 8px", whiteSpace: "nowrap" }}>
                            <div>{col.name}</div>
                            {!col.isLive && (
                              <div style={{ display: "inline-flex", gap: 4, marginTop: 4 }}>
                                <button
                                  type="button"
                                  className="tool"
                                  data-ve-scenario-apply={col.id}
                                  onClick={() => {
                                    if (applySummaryScenario(col.id)) {
                                      useNoticeStore.getState().show(`Applied VE scenario "${col.name}".`);
                                    }
                                  }}
                                  style={{ fontSize: 10, padding: "1px 6px" }}
                                >
                                  {tr("Apply")}
                                </button>
                                <button
                                  type="button"
                                  className="tool"
                                  data-ve-scenario-delete={col.id}
                                  onClick={() => {
                                    deleteSummaryScenario(col.id);
                                    useNoticeStore.getState().show(`Deleted VE scenario "${col.name}".`);
                                  }}
                                  style={{ fontSize: 10, padding: "1px 5px" }}
                                >
                                  ×
                                </button>
                              </div>
                            )}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {scenarioComparison.inputRows.map((row) => (
                        <tr key={`in-${row.name}`} style={{ borderBottom: "1px solid var(--border)" }}>
                          <td style={{ padding: "5px 8px", color: "var(--text-dim)" }}>[{row.name}]#</td>
                          {row.values.map((v, idx) => (
                            <td key={idx} style={{ textAlign: "right", padding: "5px 8px" }}>
                              {v === null || v === undefined || v === ""
                                ? "—"
                                : typeof v === "boolean"
                                  ? v
                                    ? "Yes"
                                    : "No"
                                  : typeof v === "number" && row.type === "percent"
                                    ? `${Math.round(v * 1000) / 10}%`
                                    : typeof v === "number" && row.type === "currency"
                                      ? fmtMoney(v)
                                      : String(v)}
                            </td>
                          ))}
                        </tr>
                      ))}
                      {scenarioComparison.outputRows.map((row) => (
                        <tr
                          key={`out-${row.name}`}
                          style={{
                            borderBottom: "1px solid var(--border)",
                            background: "color-mix(in srgb, var(--accent) 6%, transparent)",
                            fontWeight: 600,
                          }}
                        >
                          <td style={{ padding: "6px 8px" }}>{row.name}</td>
                          {row.values.map((v, idx) => {
                            const delta = row.deltas[idx];
                            const dp = row.deltaPcts[idx];
                            const disp =
                              v === null || v === undefined || v === ""
                                ? "—"
                                : typeof v === "number" && row.type === "currency"
                                  ? fmtMoney(v)
                                  : typeof v === "number" && row.type === "percent"
                                    ? `${Math.round(v * 1000) / 10}%`
                                    : String(v);
                            return (
                              <td key={idx} style={{ textAlign: "right", padding: "6px 8px", whiteSpace: "nowrap" }}>
                                <div>{disp}</div>
                                {idx > 0 && delta !== null && delta !== 0 && (
                                  <div
                                    style={{
                                      fontSize: 10,
                                      fontWeight: 500,
                                      color: delta < 0 ? "var(--ok, #16a34a)" : "var(--danger, #dc2626)",
                                    }}
                                  >
                                    {delta > 0 ? "+" : ""}
                                    {fmtMoney(delta)}
                                    {dp !== null ? ` (${delta > 0 ? "+" : ""}${dp}%)` : ""}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === "goalSeek" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 580 }}>
              <div style={{ color: "var(--text-dim)", fontSize: 11.5 }}>
                {tr("Solve for a Sheet Summary variable (e.g. [OH&P %]# or [Cost Scale]#) or numeric input cell so a formula cell hits your exact target bid total.")}
              </div>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5 }}>
                <span>{tr("Set formula target")}</span>
                <Select
                  ariaLabel={tr("Goal Seek target")}
                  value={effectiveTargetKey}
                  onChange={setGsTargetKey}
                  options={
                    formulaTargets.length > 0
                      ? formulaTargets.map((t) => ({ value: t.value, label: t.label }))
                      : [{ value: "", label: "— No formula cells or summary formulas on this sheet —" }]
                  }
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5 }}>
                <span>{tr("To target value")}</span>
                <input
                  aria-label={tr("Goal Seek target value")}
                  type="text"
                  placeholder="e.g. 1250000"
                  value={gsGoal}
                  onChange={(e) => setGsGoal(e.target.value)}
                  style={{ height: 28, padding: "0 8px" }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5 }}>
                <span>{tr("By changing variable")}</span>
                <Select
                  ariaLabel={tr("Goal Seek variable")}
                  value={effectiveVarKey}
                  onChange={setGsVarKey}
                  options={
                    numericVariables.length > 0
                      ? numericVariables.map((v) => ({ value: v.value, label: v.label }))
                      : [{ value: "", label: "— No editable numeric variables —" }]
                  }
                />
              </label>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="tool" data-goal-seek-solve onClick={runGoalSeekPreview}>
                  {tr("Preview Solution")}
                </button>
                <button
                  type="button"
                  className="btn"
                  data-goal-seek-apply
                  disabled={!gsPreview || !gsPreview.ok}
                  onClick={() => void applyGoalSeek()}
                >
                  {tr("Apply to Sheet")}
                </button>
              </div>
              {gsPreview && (
                <div
                  data-goal-seek-result
                  style={{
                    padding: 10,
                    borderRadius: 6,
                    background: "var(--bg-app)",
                    border: `1px solid ${gsPreview.ok && gsPreview.converged ? "var(--accent)" : "var(--danger)"}`,
                    fontSize: 11.5,
                  }}
                >
                  {!gsPreview.ok ? (
                    <span style={{ color: "var(--danger)" }}>{gsPreview.error}</span>
                  ) : (
                    <>
                      <div>
                        <strong>{gsPreview.converged ? tr("Converged") : tr("Best approximation")}</strong> ({gsPreview.iterations} iterations)
                      </div>
                      <div style={{ marginTop: 4 }}>
                        Variable: <code>{gsPreview.initialValue}</code> → <strong><code>{gsPreview.solvedValue}</code></strong>
                      </div>
                      <div>
                        Target achieved: <strong>{fmtMoney(gsPreview.achievedValue)}</strong> (residual {gsPreview.residual})
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === "suiteSync" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 640 }}>
              <div style={{ color: "var(--text-dim)", fontSize: 11.5 }}>
                {tr("Connect directly to Amalgative Server (/mcp) to push live 5D workbook tabs (sheet.upsertGrid / workbook.upsertTabs) or pull companion updates from Amalgative Draft and Redline.")}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5 }}>
                  <span>{tr("Server URL")}</span>
                  <input
                    type="text"
                    aria-label={tr("Remote MCP Server URL")}
                    data-suite-sync-url
                    value={syncUrl}
                    onChange={(e) => setSyncUrl(e.target.value)}
                    placeholder="https://sync.yourfirm.com"
                    style={{ height: 28, padding: "0 8px" }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5 }}>
                  <span>{tr("Room ID")}</span>
                  <input
                    type="text"
                    aria-label={tr("Remote MCP Room ID")}
                    data-suite-sync-room
                    value={syncRoomId}
                    onChange={(e) => setSyncRoomId(e.target.value)}
                    placeholder="project:5d-estimate"
                    style={{ height: 28, padding: "0 8px" }}
                  />
                </label>
              </div>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5 }}>
                <span>{tr("Session / Bearer Token (optional, kept in memory only)")}</span>
                <input
                  type="password"
                  aria-label={tr("Remote MCP Bearer Token")}
                  data-suite-sync-token
                  value={syncToken}
                  onChange={(e) => setSyncToken(e.target.value)}
                  placeholder="ams_..."
                  style={{ height: 28, padding: "0 8px" }}
                />
              </label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <button
                  type="button"
                  className="tool"
                  data-suite-sync-probe
                  disabled={syncBusy || !syncUrl.trim()}
                  onClick={async () => {
                    setSyncBusy(true);
                    setSyncStatus(null);
                    try {
                      const res = await probeRemoteMcp({ url: syncUrl, token: syncToken || undefined });
                      if (!res.ok) {
                        setSyncTools(null);
                        setSyncStatus(res.error ?? `Probe failed (HTTP ${res.status}).`);
                      } else {
                        setSyncTools(res.tools);
                        setSyncStatus(
                          `Connected to ${res.serverName ?? "amalgative-remote-mcp"} ${res.serverVersion ?? ""} (${res.tools.length} tools).`,
                        );
                      }
                    } finally {
                      setSyncBusy(false);
                    }
                  }}
                >
                  {tr("Probe /mcp")}
                </button>
                <button
                  type="button"
                  className="btn"
                  data-suite-sync-push-active
                  disabled={syncBusy || !syncUrl.trim() || !syncRoomId.trim()}
                  onClick={async () => {
                    setSyncBusy(true);
                    try {
                      const res = await conductor.dispatch("interop.pushRemoteWorkbook", {
                        serverUrl: syncUrl,
                        roomId: syncRoomId,
                        ...(syncToken.trim() ? { token: syncToken.trim() } : {}),
                        allTabs: false,
                      });
                      const out = (res.ok ? res.result : { error: res.error }) as { error?: string; rowsUpserted?: number; cellsWritten?: number };
                      const msg = out.error
                        ? out.error
                        : `Pushed "${sheet.name}" (${out.rowsUpserted ?? sheet.rows.length} rows, ${out.cellsWritten ?? 0} cells).`;
                      setSyncStatus(msg);
                      useNoticeStore.getState().show(msg);
                    } finally {
                      setSyncBusy(false);
                    }
                  }}
                >
                  {tr("Push Active Tab")}
                </button>
                <button
                  type="button"
                  className="tool"
                  data-suite-sync-push-all
                  disabled={syncBusy || !syncUrl.trim() || !syncRoomId.trim()}
                  onClick={async () => {
                    setSyncBusy(true);
                    try {
                      const res = await conductor.dispatch("interop.pushRemoteWorkbook", {
                        serverUrl: syncUrl,
                        roomId: syncRoomId,
                        ...(syncToken.trim() ? { token: syncToken.trim() } : {}),
                        allTabs: true,
                      });
                      const out = (res.ok ? res.result : { error: res.error }) as { error?: string; tabCount?: number; totalRowsUpserted?: number };
                      const msg = out.error
                        ? out.error
                        : `Pushed ${out.tabCount ?? sheets.length} workbook tab(s) (${out.totalRowsUpserted ?? 0} rows upserted).`;
                      setSyncStatus(msg);
                      useNoticeStore.getState().show(msg);
                    } finally {
                      setSyncBusy(false);
                    }
                  }}
                >
                  {tr("Push All Tabs")} ({sheets.length})
                </button>
                <button
                  type="button"
                  className="tool"
                  data-suite-sync-pull
                  disabled={syncBusy || !syncUrl.trim() || !syncRoomId.trim()}
                  onClick={async () => {
                    setSyncBusy(true);
                    try {
                      const res = await conductor.dispatch("interop.pullRemoteSheet", {
                        serverUrl: syncUrl,
                        roomId: syncRoomId,
                        sheetId: sheet.name,
                        ...(syncToken.trim() ? { token: syncToken.trim() } : {}),
                      });
                      const out = (res.ok ? res.result : { error: res.error }) as { error?: string; pulledRows?: number; pulledColumns?: number };
                      const msg = out.error
                        ? out.error
                        : `Pulled ${out.pulledRows ?? 0} rows across ${out.pulledColumns ?? 0} columns into "${sheet.name}".`;
                      setSyncStatus(msg);
                      useNoticeStore.getState().show(msg);
                    } finally {
                      setSyncBusy(false);
                    }
                  }}
                >
                  {tr("Pull Snapshot")}
                </button>
              </div>
              {syncStatus && (
                <div
                  data-suite-sync-status
                  style={{
                    padding: 9,
                    borderRadius: 6,
                    background: "var(--bg-app)",
                    border: "1px solid var(--border)",
                    fontSize: 11.5,
                  }}
                >
                  {syncStatus}
                </div>
              )}
              {syncTools && syncTools.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {syncTools.map((tool) => (
                    <span
                      key={tool.name}
                      style={{
                        padding: "2px 7px",
                        borderRadius: 999,
                        fontSize: 10.5,
                        border: "1px solid var(--border)",
                        background: "var(--bg-app)",
                      }}
                    >
                      <code>{tool.name}</code>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
