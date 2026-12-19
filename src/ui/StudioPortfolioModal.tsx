import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "../common/Dialog";
import {
  portfolioToCsv,
  portfolioToMarkdown,
  summarizePortfolioProjects,
  type PortfolioProjectInput,
} from "../engine/portfolio";
import { parsePortfolioProjectBytes } from "../conductor/portfolioLoader";
import { conductor } from "../conductor/actions";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { usePortfolioModalStore } from "../state/portfolioModalStore";
import { useNoticeStore } from "../state/noticeStore";
import { useSheetStore } from "../store/sheetStore";
import { useT } from "../i18n";

export function StudioPortfolioModal() {
  const { tr } = useT();
  const open = usePortfolioModalStore((s) => s.open);
  const closeModal = usePortfolioModalStore((s) => s.closeModal);
  const pendingFiles = usePortfolioModalStore((s) => s.pendingFiles);
  const clearPendingFiles = usePortfolioModalStore((s) => s.clearPendingFiles);
  const activeSheets = useSheetStore((s) => s.sheets);
  const activeSheet = useSheetStore((s) => s.sheet);

  const [includeActive, setIncludeActive] = useState(true);
  const [loadedProjects, setLoadedProjects] = useState<PortfolioProjectInput[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || pendingFiles.length === 0) return;
    let alive = true;
    setLoading(true);
    void (async () => {
      const parsed: PortfolioProjectInput[] = [];
      let skipped = 0;
      for (const f of pendingFiles) {
        const p = await parsePortfolioProjectBytes(f.name, f.bytes);
        if (p) parsed.push(p);
        else skipped++;
      }
      if (!alive) return;
      if (parsed.length > 0) setLoadedProjects((prev) => [...prev, ...parsed]);
      setStatus(
        skipped > 0
          ? `Loaded ${parsed.length} project file(s); skipped ${skipped} unreadable file(s).`
          : `Loaded ${parsed.length} project file(s).`,
      );
      clearPendingFiles();
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [open, pendingFiles, clearPendingFiles]);

  const combinedProjects = useMemo<PortfolioProjectInput[]>(() => {
    const list: PortfolioProjectInput[] = [];
    if (includeActive) {
      const sheets = activeSheets.length > 0 ? activeSheets : [activeSheet];
      list.push({ fileName: `${activeSheet.name || "Active Project"}.amsq`, sheets });
    }
    return [...list, ...loadedProjects];
  }, [includeActive, activeSheets, activeSheet, loadedProjects]);

  const summary = useMemo(() => summarizePortfolioProjects(combinedProjects), [combinedProjects]);

  const onPickFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setLoading(true);
    setStatus(null);
    const parsed: PortfolioProjectInput[] = [];
    let skipped = 0;
    for (const f of Array.from(files)) {
      const buf = new Uint8Array(await f.arrayBuffer());
      const p = await parsePortfolioProjectBytes(f.name, buf);
      if (p) parsed.push(p);
      else skipped++;
    }
    setLoadedProjects((prev) => [...prev, ...parsed]);
    setStatus(
      skipped > 0
        ? `Added ${parsed.length} project(s); skipped ${skipped}.`
        : `Added ${parsed.length} project file(s).`,
    );
    setLoading(false);
  };

  if (!open) return null;

  return (
    <Dialog
      title={tr("Studio Portfolio")}
      className="modal-wide"
      onCancel={closeModal}
      onConfirm={closeModal}
      confirmLabel={tr("Close")}
    >
      <div data-studio-portfolio-modal style={{ display: "grid", gap: 12, fontSize: 12, width: "100%", minWidth: 0, maxHeight: "68vh", overflow: "auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="tool"
            onClick={() => fileInputRef.current?.click()}
            disabled={loading}
          >
            + {tr("Add .amsq projects…")}
          </button>
          <button
            type="button"
            className="tool"
            onClick={() => {
              void navigator.clipboard?.writeText(portfolioToMarkdown(summary));
              useNoticeStore.getState().show("Copied Studio Portfolio Markdown summary.");
            }}
          >
            {tr("Copy Summary (MD)")}
          </button>
          <button
            type="button"
            className="tool"
            data-portfolio-export-pdf
            onClick={() => {
              void (async () => {
                const res = await conductor.dispatch("portfolio.exportPdf", {
                  summaryJson: JSON.stringify(summary),
                });
                const payload = res.ok
                  ? (res.result as { filename?: string; mime?: string; base64?: string; error?: string })
                  : { error: res.error };
                if (payload.error || !payload.base64) {
                  useNoticeStore.getState().show(payload.error ?? "Portfolio PDF export failed.", { tone: "refusal", undoAfter: null });
                  return;
                }
                const raw = atob(payload.base64);
                const bytes = new Uint8Array(raw.length);
                for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
                await saveArtifact({
                  defaultName: payload.filename ?? "studio-portfolio.pdf",
                  data: bytes,
                  mime: payload.mime ?? "application/pdf",
                  format: ARTIFACT_FORMATS.pdf,
                  title: tr("Export Studio Portfolio PDF"),
                });
                useNoticeStore.getState().show(`Exported ${payload.filename ?? "studio-portfolio.pdf"}.`);
              })();
            }}
          >
            {tr("Export PDF…")}
          </button>
          <button
            type="button"
            className="tool"
            onClick={() => {
              void saveArtifact({
                defaultName: "studio-portfolio.csv",
                data: portfolioToCsv(summary),
                mime: "text/csv;charset=utf-8",
                format: ARTIFACT_FORMATS.csv,
                title: tr("Export Studio Portfolio CSV"),
              });
            }}
          >
            {tr("Export CSV…")}
          </button>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={includeActive}
              onChange={(e) => setIncludeActive(e.target.checked)}
            />
            {tr("Include active project")}
          </label>
          {loadedProjects.length > 0 && (
            <button type="button" className="tool" onClick={() => setLoadedProjects([])}>
              {tr("Clear added")}
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".amsq,.amseq,.json"
            hidden
            onChange={(e) => {
              void onPickFiles(e.target.files);
              e.target.value = "";
            }}
          />
          {status && <span style={{ color: "var(--text-dim)", fontSize: 11 }}>{status}</span>}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
          {[
            { label: tr("Projects"), val: summary.projectCount },
            { label: tr("Milestones"), val: summary.totalMilestones },
            { label: tr("Approved"), val: `${summary.approvalRatePct}%` },
            { label: tr("Resources"), val: summary.resources.length },
          ].map((kpi) => (
            <div
              key={kpi.label}
              style={{
                border: "1px solid var(--border)",
                borderRadius: 8,
                padding: "10px 12px",
                background: "var(--bg-elev)",
              }}
            >
              <div style={{ fontSize: 10, color: "var(--text-dim)", textTransform: "uppercase" }}>{kpi.label}</div>
              <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{kpi.val}</div>
            </div>
          ))}
        </div>

        <section>
          <h4 style={{ margin: "0 0 6px", fontSize: 12 }}>{tr("Design Approval Status")}</h4>
          <div style={{ display: "grid", gap: 6 }}>
            {summary.projects.map((p, idx) => (
              <div
                key={`${p.fileName}-${idx}`}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 6,
                  padding: "8px 10px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <strong>{p.projectName}</strong>
                  <span style={{ color: "var(--text-dim)", marginLeft: 8, fontSize: 11 }}>
                    {p.sheetCount} sheets · {p.totalRows} items
                    {p.averagePercentComplete !== null ? ` · ${p.averagePercentComplete}% avg` : ""}
                  </span>
                </div>
                <div style={{ fontSize: 11, display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <span style={{ padding: "1px 6px", borderRadius: 999, background: "#dcfce7", color: "#14532d", fontWeight: 600 }}>A: {p.approvals.approved}</span>
                  <span style={{ padding: "1px 6px", borderRadius: 999, background: "#fef3c7", color: "#78350f", fontWeight: 600 }}>R: {p.approvals.revise}</span>
                  <span style={{ padding: "1px 6px", borderRadius: 999, background: "#fee2e2", color: "#7f1d1d", fontWeight: 600 }}>H: {p.approvals.hold}</span>
                  <span style={{ padding: "1px 6px", borderRadius: 999, background: "#e2e8f0", color: "#1e293b", fontWeight: 600 }}>P: {p.approvals.pending}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {summary.milestones.length > 0 && (
          <section>
            <h4 style={{ margin: "0 0 6px", fontSize: 12 }}>{tr("Executive Milestones")}</h4>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)", color: "var(--text-dim)" }}>
                  <th style={{ padding: "4px 6px" }}>{tr("Date")}</th>
                  <th style={{ padding: "4px 6px" }}>{tr("Project")}</th>
                  <th style={{ padding: "4px 6px" }}>{tr("Milestone")}</th>
                  <th style={{ padding: "4px 6px" }}>{tr("Status")}</th>
                </tr>
              </thead>
              <tbody>
                {summary.milestones.slice(0, 20).map((m, idx) => (
                  <tr key={`${m.projectName}-${m.title}-${idx}`} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "4px 6px", whiteSpace: "nowrap" }}>{m.date || "—"}</td>
                    <td style={{ padding: "4px 6px" }}>{m.projectName}</td>
                    <td style={{ padding: "4px 6px" }}>{m.title}</td>
                    <td style={{ padding: "4px 6px" }}>{m.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {summary.resources.length > 0 && (
          <section>
            <h4 style={{ margin: "0 0 6px", fontSize: 12 }}>{tr("Cross-Project Resource Load")}</h4>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)", color: "var(--text-dim)" }}>
                  <th style={{ padding: "4px 6px" }}>{tr("Resource")}</th>
                  <th style={{ padding: "4px 6px" }}>{tr("Projects")}</th>
                  <th style={{ padding: "4px 6px" }}>{tr("Assigned")}</th>
                  <th style={{ padding: "4px 6px" }}>{tr("Load")}</th>
                </tr>
              </thead>
              <tbody>
                {summary.resources.slice(0, 20).map((r) => (
                  <tr key={r.resource} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "4px 6px", fontWeight: 600 }}>{r.resource}</td>
                    <td style={{ padding: "4px 6px" }}>{r.projectCount}</td>
                    <td style={{ padding: "4px 6px" }}>{r.taskCount}</td>
                    <td style={{ padding: "4px 6px", color: r.overloaded ? "var(--danger, #dc2626)" : "var(--text-dim)" }}>
                      {r.overloaded ? tr("High") : tr("Normal")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </Dialog>
  );
}
