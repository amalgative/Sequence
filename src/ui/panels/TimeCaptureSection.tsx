import { useMemo, useState } from "react";
import { Select } from "../../common/Select";
import { useSheetStore } from "../../store/sheetStore";
import { RECORD_TIME_FEED_MODES, SequenceExportBundleSchema, type RecordTimeFeedMode } from "../../model/interop";
import { parseTimeCaptureInput, timeCaptureTemplateCsv } from "../../model/timeCaptureImport";
import { planRecordTimeFeed } from "../../engine/interopBridge";
import { conductor } from "../../conductor/actions";
import { openPanel } from "../../model/viewSurfaces";
import { useT } from "../../i18n";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { field } from "./resourcePanelStyles";

/**
 * Approved time capture feed (`spec.md` §9.4): lets schedulers switch feed
 * modes (`off` / `suggest` / `automatic`), upload or paste approved-hours CSV or
 * JSON, preview the exact Units % complete and Remaining Duration diff (never
 * overwriting Physical % complete), and apply approved hours.
 */
export function TimeCaptureSection() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const mode: RecordTimeFeedMode = sheet.recordTimeFeedMode ?? "suggest";
  const [rawInput, setRawInput] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<{
    projectName: string;
    hoursUpdatedRows: number;
    hoursDiffsCount: number;
    hoursUnmatched: string[];
    documentsTotal: number;
    delaysQueued: number;
    costCodesMatched: number;
    costCodesUnmatched: string[];
  } | null>(null);

  const recordBundle = useMemo(() => {
    const trimmed = rawInput.trim();
    if (!trimmed.startsWith("{")) return null;
    try {
      const res = SequenceExportBundleSchema.safeParse(JSON.parse(trimmed));
      return res.success ? res.data : null;
    } catch {
      return null;
    }
  }, [rawInput]);

  const parsed = useMemo(() => {
    if (!rawInput.trim()) return null;
    return parseTimeCaptureInput(rawInput, sheet);
  }, [rawInput, sheet]);

  const plan = useMemo(() => {
    if (!parsed || !parsed.ok || parsed.payload.entries.length === 0) return null;
    return planRecordTimeFeed(sheet, parsed.payload, mode === "off" ? "suggest" : mode);
  }, [parsed, sheet, mode]);

  const rowLabel = (rowId: string): string => {
    const r = sheet.rows.find((x) => x.id === rowId);
    const col = sheet.columns.find((c) => c.type === "text") ?? sheet.columns[0];
    return (r && col ? String(r.cells[col.id] ?? "") : "") || rowId;
  };

  const downloadTemplate = async () => {
    const csv = timeCaptureTemplateCsv(sheet);
    const stem = (sheet.name || "schedule").trim().replace(/[^\w-]+/g, "_") || "schedule";
    const saved = await saveArtifact({
      defaultName: `${stem}-time-capture-template.csv`,
      data: csv,
      mime: "text/csv;charset=utf-8",
      format: ARTIFACT_FORMATS.csv,
      title: tr("Download time capture template"),
    });
    if (saved) setStatus(tr("Saved time capture CSV template."));
  };

  const exportTimesheet = async () => {
    const res = await conductor.dispatch("interop.exportRecordTimeCsv", {});
    const out = (res.ok ? res.result : { error: res.error }) as { filename?: string; csv?: string; rows?: number; error?: string };
    if (out.error || !out.csv) {
      setStatus(out.error ?? tr("Failed to export timesheet CSV."));
      return;
    }
    const saved = await saveArtifact({
      defaultName: out.filename ?? "timesheet.csv",
      data: out.csv,
      mime: "text/csv;charset=utf-8",
      format: ARTIFACT_FORMATS.csv,
      title: tr("Export recorded timesheet CSV"),
    });
    if (saved) setStatus(tr(`Exported ${out.rows ?? 0} row(s) to CSV.`));
  };

  const applyImport = async () => {
    if (!parsed || !parsed.ok || parsed.payload.entries.length === 0) return;
    setStatus(null);
    const res = await conductor.dispatch(
      "interop.importRecordTime",
      {
        payload: JSON.stringify(parsed.payload),
        apply: true,
      },
      { consent: "confirm" },
    );
    if (!res.ok) {
      setStatus(res.error);
      return;
    }
    const out = res.result as { updatedRows?: number; error?: string };
    if (out?.error) {
      setStatus(out.error);
      return;
    }
    setStatus(
      `Applied approved hours across ${out?.updatedRows ?? 0} row(s). Physical % complete stayed untouched.`,
    );
  };

  const applyRecordBundle = async () => {
    if (!recordBundle) return;
    setStatus(null);
    const res = await conductor.dispatch(
      "interop.importRecordBundle",
      {
        payload: rawInput,
        applyHours: mode !== "off",
        importDocuments: true,
        importDelays: true,
        importCostSummary: true,
      },
      { consent: "confirm" },
    );
    if (!res.ok) {
      setStatus(res.error);
      return;
    }
    const out = res.result as {
      error?: string;
      projectName?: string;
      hoursUpdatedRows?: number;
      hoursDiffs?: unknown[];
      hoursUnmatched?: string[];
      documentsLinked?: number;
      documentsUpdated?: number;
      delaysQueued?: number;
      costCodesMatched?: number;
      costCodesUnmatched?: string[];
    };
    if (out?.error) {
      setStatus(out.error);
      return;
    }
    const documentsTotal = (out.documentsLinked ?? 0) + (out.documentsUpdated ?? 0);
    setImportSummary({
      projectName: out.projectName || recordBundle.projectName || recordBundle.job,
      hoursUpdatedRows: out.hoursUpdatedRows ?? 0,
      hoursDiffsCount: out.hoursDiffs?.length ?? 0,
      hoursUnmatched: out.hoursUnmatched ?? [],
      documentsTotal,
      delaysQueued: out.delaysQueued ?? 0,
      costCodesMatched: out.costCodesMatched ?? 0,
      costCodesUnmatched: out.costCodesUnmatched ?? [],
    });
    setStatus(
      `Imported Record bundle: ${out.hoursUpdatedRows ?? 0} hour row(s), ${documentsTotal} doc link(s), ${out.delaysQueued ?? 0} delay(s), ${out.costCodesMatched ?? 0} cost code(s). Physical % complete untouched.`,
    );
  };

  return (
    <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--text-dim)" }}>
        Time capture feed
      </div>
      <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10, color: "var(--text-dim)" }}>
        Feed mode
        <Select
          ariaLabel="Time capture feed mode"
          value={mode}
          onChange={(v) => {
            void conductor.dispatch("interop.setTimeFeedMode", {
              mode: v as RecordTimeFeedMode,
            });
          }}
          style={field}
          options={RECORD_TIME_FEED_MODES.map((m) => ({
            value: m,
            label: m === "off" ? "Off (cost only)" : m === "suggest" ? "Suggest diff" : "Automatic",
          }))}
        />
      </label>

      <div style={{ display: "flex", alignItems: "flex-end", gap: 6 }}>
        <label style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3, fontSize: 10, color: "var(--text-dim)" }}>
          Load CSV / JSON
          <input
            aria-label="Upload approved hours CSV or JSON"
            type="file"
            accept=".csv,.json,text/csv,application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              const text = await file.text();
              setRawInput(text);
              setStatus(null);
            }}
            style={{ ...field, fontSize: 10 }}
          />
        </label>
        <button
          type="button"
          data-time-capture-sample
          className="tool"
          onClick={() => {
            const nameCol = sheet.columns.find((c) => c.type === "text") ?? sheet.columns[0];
            const parentIds = new Set(sheet.rows.map((r) => r.parentId).filter(Boolean));
            const leafNames = nameCol
              ? sheet.rows
                  .filter((r) => !parentIds.has(r.id))
                  .map((r) => String(r.cells[nameCol.id] ?? "").trim())
                  .filter(Boolean)
                  .slice(0, 2)
              : [];
            const first = leafNames[0] || "Design Review";
            const second = leafNames[1] || "Site Survey";
            const csvCell = (val: string) => (/[",\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val);
            setRawInput(
              [
                "taskName,approvedHours,period,actualCost",
                `${csvCell(first)},12,2026-W12,960`,
                `${csvCell(second)},8,2026-W12,640`,
              ].join("\n"),
            );
            setStatus(null);
          }}
          style={{ fontSize: 10, padding: "4px 7px", whiteSpace: "nowrap" }}
        >
          {tr("Load sample")}
        </button>
      </div>

      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        <button
          type="button"
          data-time-capture-template=""
          className="tool"
          onClick={() => void downloadTemplate()}
          style={{ flex: 1, fontSize: 10, padding: "2px 6px" }}
        >
          {tr("Template CSV…")}
        </button>
        <button
          type="button"
          data-time-capture-export=""
          className="tool"
          onClick={() => void exportTimesheet()}
          style={{ flex: 1, fontSize: 10, padding: "2px 6px" }}
        >
          {tr("Export CSV…")}
        </button>
      </div>

      <textarea
        aria-label="Approved hours input"
        rows={3}
        placeholder="taskName,approvedHours,period,actualCost"
        value={rawInput}
        onChange={(e) => {
          setRawInput(e.target.value);
          setStatus(null);
        }}
        style={{ ...field, resize: "vertical", fontSize: 10, fontFamily: "monospace" }}
      />

      {parsed && !parsed.ok && (
        <div style={{ fontSize: 10, color: "var(--danger)" }}>{parsed.error}</div>
      )}

      {parsed && parsed.ok && (
        <div
          data-time-capture-validation=""
          style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 10 }}
        >
          <span style={{ padding: "1px 6px", borderRadius: 10, border: "1px solid var(--border)", color: "var(--accent)" }}>
            {tr("Matched")}: {parsed.payload.entries.length}
          </span>
          {parsed.unmatched.length > 0 && (
            <span style={{ padding: "1px 6px", borderRadius: 10, border: "1px solid var(--border)", color: "var(--danger)" }}>
              {tr("Unmatched")}: {parsed.unmatched.length}
            </span>
          )}
        </div>
      )}

      {recordBundle && (
        <div
          data-record-bundle-preview=""
          style={{
            border: "1px solid var(--border)",
            borderRadius: 4,
            padding: "6px 7px",
            display: "flex",
            flexDirection: "column",
            gap: 5,
            fontSize: 10,
          }}
        >
          <div style={{ fontWeight: 600, color: "var(--text)" }}>
            {tr("Record bundle")}: {recordBundle.projectName || recordBundle.job}
          </div>
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap", color: "var(--text-dim)" }}>
            <span>{tr("Hours")}: {recordBundle.approvedHours.entries.length}</span>
            <span>{tr("Documents")}: {recordBundle.documentLinks.length}</span>
            <span>{tr("Delays")}: {recordBundle.delays.length}</span>
            <span>{tr("Cost codes")}: {recordBundle.costSummary.length}</span>
          </div>
          <button
            type="button"
            data-record-bundle-import=""
            onClick={() => void applyRecordBundle()}
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-fg)",
              border: 0,
              borderRadius: 3,
              padding: "4px 8px",
              font: "inherit",
              fontSize: 11,
              cursor: "pointer",
            }}
          >
            {tr("Import Record bundle")}
          </button>
        </div>
      )}

      {parsed && parsed.ok && parsed.unmatched.length > 0 && (
        <div style={{ fontSize: 10, color: "var(--warn, var(--text-dim))" }}>
          Unmatched rows: {parsed.unmatched.join(", ")}
        </div>
      )}

      {plan && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
            Preview ({plan.diffs.length} change{plan.diffs.length === 1 ? "" : "s"}, {plan.totalApprovedHours}h total · Physical % complete untouched)
          </div>
          {plan.diffs.slice(0, 6).map((d) => (
            <div
              key={d.rowId}
              style={{
                border: "1px solid var(--border)",
                borderRadius: 3,
                padding: "3px 5px",
                fontSize: 10,
                display: "flex",
                flexDirection: "column",
                gap: 1,
              }}
            >
              <strong style={{ color: "var(--text)", fontWeight: 500 }}>{rowLabel(d.rowId)}</strong>
              <span style={{ color: "var(--text-dim)" }}>
                Units %: {Math.round((d.previousUnitsFraction ?? 0) * 100)}% → {Math.round(d.proposedUnitsFraction * 100)}%
                {d.proposedRemainingDuration !== null ? ` · Rem: ${d.proposedRemainingDuration}d` : ""}
              </span>
            </div>
          ))}
          {plan.diffs.length > 6 && (
            <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
              +{plan.diffs.length - 6} more row(s)
            </div>
          )}
          <button
            type="button"
            disabled={mode === "off" || plan.diffs.length === 0}
            onClick={() => void applyImport()}
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-fg)",
              border: 0,
              borderRadius: 3,
              padding: "4px 8px",
              font: "inherit",
              fontSize: 11,
              cursor: mode === "off" || plan.diffs.length === 0 ? "default" : "pointer",
              opacity: mode === "off" || plan.diffs.length === 0 ? 0.5 : 1,
            }}
          >
            Apply approved hours
          </button>
        </div>
      )}

      {importSummary && (
        <div
          data-record-import-summary=""
          style={{
            border: "1px solid var(--border)",
            borderRadius: 4,
            padding: "6px 7px",
            display: "flex",
            flexDirection: "column",
            gap: 4,
            fontSize: 10,
          }}
        >
          <div style={{ fontWeight: 600, color: "var(--text)" }}>
            {tr("Record bundle")}: {importSummary.projectName}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", color: "var(--text-dim)" }}>
            <span>{tr("Hours")}: {importSummary.hoursUpdatedRows} / {importSummary.hoursDiffsCount}</span>
            <span>{tr("Documents")}: {importSummary.documentsTotal}</span>
            <span>{tr("Delays")}: {importSummary.delaysQueued}</span>
            <span>{tr("Cost codes")}: {importSummary.costCodesMatched}</span>
          </div>
          {importSummary.costCodesUnmatched.length > 0 && (
            <div style={{ color: "var(--warn, #d97706)" }}>
              {tr("Unmatched cost codes")}: {importSummary.costCodesUnmatched.join(", ")}
            </div>
          )}
          {importSummary.hoursUnmatched.length > 0 && (
            <div style={{ color: "var(--warn, #d97706)" }}>
              {tr("Unmatched hour rows")}: {importSummary.hoursUnmatched.join(", ")}
            </div>
          )}
          {importSummary.delaysQueued > 0 && (
            <button
              type="button"
              className="tool"
              data-record-jump-recovery=""
              onClick={() => openPanel("recovery")}
              style={{ alignSelf: "flex-start", fontSize: 10, padding: "2px 7px" }}
            >
              {tr("Review delays in Recovery")}
            </button>
          )}
        </div>
      )}

      {status && (
        <div data-testid="time-capture-status" style={{ fontSize: 10, color: "var(--text-dim)" }}>
          {status}
        </div>
      )}
    </div>
  );
}
