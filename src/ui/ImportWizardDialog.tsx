import { useEffect, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import type { ImportPreviewSummary } from "../model/importPreviewTypes";
import { conductor } from "../conductor/actions";
import { useImportWizardStore } from "../state/importWizardStore";
import { useSheetStore } from "../store/sheetStore";
import { useNoticeStore } from "../state/noticeStore";
import { useT } from "../i18n";

function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

const FORMAT_LABELS: Record<ImportPreviewSummary["format"], string> = {
  csv: "CSV",
  tsv: "TSV",
  xlsx: "XLSX Workbook",
  xml: "Schedule XML",
  xer: "XER",
  unknown: "Unknown",
};

export function ImportWizardDialog() {
  const { t, tr } = useT();
  const open = useImportWizardStore((s) => s.isOpen);
  const close = useImportWizardStore((s) => s.close);
  const documentOpen = useSheetStore((s) => s.documentOpen);

  const dialogRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [payload, setPayload] = useState<{ filename: string; bytes: Uint8Array } | null>(null);
  const [preview, setPreview] = useState<ImportPreviewSummary | null>(null);
  const [allSheets, setAllSheets] = useState(true);
  const [backupFirst, setBackupFirst] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useModalFocus(dialogRef, { open });

  useEffect(() => {
    if (!open) return;
    setBackupFirst(documentOpen);
    setError(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isTopModalNow(dialogRef.current)) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, documentOpen]);

  if (!open) return null;

  const inspectFile = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      setPayload({ filename: file.name, bytes: buf });
      const r = await conductor.dispatch("file.previewImport", {
        filename: file.name,
        base64: bytesToBase64(buf),
      });
      if (!r.ok) {
        setError(r.error ?? "Could not inspect file.");
        return;
      }
      const summary = r.result as ImportPreviewSummary;
      setPreview(summary);
      if (summary.error) setError(summary.error);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmImport = async () => {
    if (!payload || !preview || !preview.canImport || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (backupFirst && documentOpen) {
        await conductor.dispatch("backup.now", {});
      }
      const stem = payload.filename.replace(/\.[^.]+$/, "").trim() || undefined;
      let res;
      if (preview.format === "csv" || preview.format === "tsv") {
        const text = new TextDecoder("utf-8").decode(payload.bytes);
        res = await conductor.dispatch("file.importDelimited", { text, ...(stem ? { sheetName: stem } : {}) });
      } else if (preview.format === "xer") {
        res = await conductor.dispatch("file.importXer", { base64: bytesToBase64(payload.bytes) });
      } else if (preview.format === "xml") {
        const xml = new TextDecoder("utf-8").decode(payload.bytes);
        res = await conductor.dispatch("file.importScheduleXml", { xml });
      } else if (preview.format === "xlsx") {
        const action = preview.sheetCount > 1 && allSheets ? "file.importProjectXlsx" : "file.importXlsx";
        res = await conductor.dispatch(action, {
          base64: bytesToBase64(payload.bytes),
          ...(stem ? { sheetName: stem } : {}),
        });
      }
      if (!res?.ok) {
        setError(res?.error ?? "Import failed.");
        return;
      }
      const out = res.result as { summary?: string; error?: string } | null;
      if (out?.error) {
        setError(out.error);
        return;
      }
      useNoticeStore.getState().show(out?.summary ?? `Imported ${payload.filename}.`);
      close();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={tr("Schedule import preview")}
      data-import-wizard
      className="modal-backdrop"
      onClick={close}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(680px, 95vw)",
          maxHeight: "88vh",
          display: "flex",
          flexDirection: "column",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 6,
          boxShadow: "0 14px 36px rgba(0,0,0,0.45)",
          color: "var(--text)",
          fontSize: 12,
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", padding: "10px 14px", borderBottom: "1px solid var(--border)", gap: 8 }}>
          <strong style={{ fontSize: 14 }}>{tr("Import schedule with preview")}</strong>
          <span style={{ color: "var(--text-dim)", fontSize: 11 }}>CSV · TSV · XLSX · Schedule XML · XER</span>
          <span style={{ flex: 1 }} />
          <button type="button" className="tool" data-import-wizard-close onClick={close}>
            {t("common.close")}
          </button>
        </div>

        <div style={{ overflow: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.txt,.xlsx,.xml,.xer"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void inspectFile(f);
            }}
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void inspectFile(f);
            }}
            style={{
              border: "1px dashed var(--border)",
              borderRadius: 6,
              padding: "14px 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
              background: "var(--bg-app)",
            }}
          >
            <div>
              <div style={{ fontWeight: 600 }}>
                {payload ? payload.filename : tr("Drop a schedule file here or browse")}
              </div>
              <div style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 2 }}>
                {tr("Inspect rows, dependencies, resources, and warnings before replacing or opening sheets.")}
              </div>
            </div>
            <button type="button" className="btn" data-import-wizard-choose onClick={() => fileInputRef.current?.click()} disabled={busy}>
              {tr("Choose file…")}
            </button>
          </div>

          {error && (
            <div role="alert" style={{ padding: "8px 10px", borderRadius: 4, border: "1px solid var(--danger)", color: "var(--danger)", fontSize: 11 }}>
              {error}
            </div>
          )}

          {preview && !error && (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 11 }}>
                {[
                  [tr("Format"), FORMAT_LABELS[preview.format]],
                  [tr("Sheets"), String(preview.sheetCount)],
                  [tr("Rows"), String(preview.rowCount)],
                  [tr("Dependencies"), String(preview.dependencyCount)],
                  [tr("Resources"), String(preview.resourceCount)],
                ].map(([k, v]) => (
                  <div
                    key={k}
                    style={{
                      padding: "4px 8px",
                      borderRadius: 4,
                      border: "1px solid var(--border)",
                      background: "var(--bg-app)",
                    }}
                  >
                    <span style={{ color: "var(--text-dim)" }}>{k}: </span>
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>

              {preview.format === "xlsx" && preview.sheetCount > 1 && (
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }}>
                  <input type="checkbox" checked={allSheets} onChange={(e) => setAllSheets(e.target.checked)} />
                  <span>
                    {tr("Import all worksheet tabs")} ({preview.sheetNames.join(", ")})
                  </span>
                </label>
              )}

              {preview.warnings.length > 0 && (
                <div style={{ padding: 8, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)" }}>
                  <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 4 }}>{tr("Pre-flight notes")}</div>
                  <ul style={{ margin: 0, paddingLeft: 16, fontSize: 11, color: "var(--text-dim)", display: "grid", gap: 2 }}>
                    {preview.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {preview.columnNames.length > 0 && (
                <div style={{ overflow: "auto", border: "1px solid var(--border)", borderRadius: 4 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
                    <thead>
                      <tr>
                        {preview.columnNames.map((name, i) => (
                          <th key={i} style={{ textAlign: "left", padding: "5px 8px", borderBottom: "1px solid var(--border)", background: "var(--bg-app)" }}>
                            {name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.sampleRows.map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => (
                            <td key={ci} style={{ padding: "4px 8px", borderBottom: "1px solid var(--border)", color: "var(--text-dim)", maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {cell || "—"}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {documentOpen && (
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--text-dim)" }}>
              <input
                type="checkbox"
                data-import-wizard-backup
                checked={backupFirst}
                onChange={(e) => setBackupFirst(e.target.checked)}
              />
              <span>{tr("Take backup checkpoint of current schedule before importing")}</span>
            </label>
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "10px 14px", borderTop: "1px solid var(--border)" }}>
          <button type="button" className="tool" onClick={close}>
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="btn"
            data-import-wizard-confirm
            disabled={!preview?.canImport || busy}
            onClick={() => void confirmImport()}
          >
            {busy ? tr("Importing…") : tr("Import schedule")}
          </button>
        </div>
      </div>
    </div>
  );
}
