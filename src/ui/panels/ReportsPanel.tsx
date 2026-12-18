import { useMemo, useRef, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useReportViewStore } from "../../state/reportViewStore";
import { conductor } from "../../conductor/actions";
import { Select } from "../../common/Select";
import { isGroupable } from "../../model/column";
import { SHEET_SUMMARY_COLUMN_NAMES } from "../../engine/projectReport";
import { computePortfolioSummary } from "../../engine/portfolioSummary";
import { useTodayIso } from "../../state/useTodayIso";
import {
  REPORT_MODES,
  REPORT_SUMMARY_FNS,
  type Report,
  type ReportMode,
  type ReportSource,
  type ReportSourceKind,
  type ReportSummaryFn,
} from "../../model/report";
import { REPORT_PRESETS } from "../../model/reportPresets";
import { specRef } from "../../specRef";
import { OrphanSnapshots, SnapshotList } from "../SnapshotView";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { fileStem } from "../resultSentence";
import { useT } from "../../i18n";

/**
 * §12.1 — reports: list, write, open.
 *
 * Saves and deletes go through the conductor (`report.save`, `report.delete`)
 * so agents and the panel share one validation seam. Columns are chosen by name
 * so sibling sheets sharing columns report cleanly across one project.
 */

const OPS = ["equals", "notEquals", "contains", "notContains", "isEmpty", "isNotEmpty", "greaterThan", "lessThan"] as const;
const OP_LABEL: Record<(typeof OPS)[number], string> = {
  equals: "is",
  notEquals: "is not",
  contains: "contains",
  notContains: "does not contain",
  isEmpty: "is empty",
  isNotEmpty: "is not empty",
  greaterThan: "is after / more than",
  lessThan: "is before / less than",
};
const FN_LABEL: Record<ReportSummaryFn, string> = {
  count: "Count",
  sum: "Sum",
  average: "Average",
  min: "Minimum",
  max: "Maximum",
  earliest: "Earliest",
  latest: "Latest",
  worst: "Worst",
};

interface Draft {
  id?: string;
  name: string;
  mode: ReportMode;
  sourceKind: ReportSourceKind;
  selectedSheetIds: string[];
  namePattern: string;
  columns: string[];
  conditions: { column: string; op: (typeof OPS)[number]; value: string }[];
  combinator: "and" | "or";
  groupBy: string;
  sortColumn: string;
  sortDir: "asc" | "desc";
  summaries: { column: string; fn: ReportSummaryFn }[];
  includeSummaryRows: boolean;
}

const blank = (): Draft => ({
  name: "",
  mode: "rows",
  sourceKind: "thisSchedule",
  selectedSheetIds: [],
  namePattern: "",
  columns: [],
  conditions: [],
  combinator: "and",
  groupBy: "",
  sortColumn: "",
  sortDir: "asc",
  summaries: [],
  includeSummaryRows: false,
});

function draftOf(r: Report): Draft {
  const firstSrc = r.sources[0] ?? { kind: "thisSchedule" as const };
  return {
    id: r.id,
    name: r.name,
    mode: r.mode ?? "rows",
    sourceKind: firstSrc.kind,
    selectedSheetIds: firstSrc.kind === "sheets" ? [...firstSrc.sheetIds] : [],
    namePattern: firstSrc.kind === "namePattern" ? firstSrc.pattern : "",
    columns: r.columns,
    conditions: r.filter.conditions.map((c) => ({ column: c.column, op: c.op as Draft["conditions"][number]["op"], value: c.value === undefined ? "" : String(c.value) })),
    combinator: r.filter.combinator,
    groupBy: r.groupBy[0] ?? "",
    sortColumn: r.sort[0]?.column ?? "",
    sortDir: r.sort[0]?.dir ?? "asc",
    summaries: r.summaries,
    includeSummaryRows: r.includeSummaryRows,
  };
}

export function ReportsPanel() {
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const switchSheet = useSheetStore((s) => s.switchSheet);
  const todayIso = useTodayIso();
  const portfolio = useMemo(
    () => computePortfolioSummary(sheets, String(sheet.id), derived, todayIso),
    [sheets, sheet.id, derived, todayIso],
  );
  const openReport = useReportViewStore((s) => s.open);
  const { t, tr } = useT();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [search, setSearch] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  const reports = sheet.reports ?? [];
  const reportQuery = search.trim().toLowerCase();
  const visibleReports = reports.filter((r) => {
    if (!reportQuery) return true;
    const cols = r.columns.join(" ");
    return `${r.name} ${r.description ?? ""} ${cols}`.toLowerCase().includes(reportQuery);
  });

  const duplicateReport = async (r: Report) => {
    const { id: _ignored, ...rest } = r;
    const res = await conductor.dispatch("report.save", {
      ...rest,
      name: `${r.name} (copy)`,
    });
    const out = (res.ok ? res.result : { error: res.error }) as { saved?: string; error?: string };
    if (out.error) return setMessage({ text: out.error, error: true });
    setMessage({ text: `Duplicated “${r.name}” as “${r.name} (copy)”.` });
  };

  const commitRename = async (r: Report) => {
    const trimmed = renameText.trim();
    if (!trimmed) return;
    const res = await conductor.dispatch("report.save", {
      ...r,
      name: trimmed,
    });
    const out = (res.ok ? res.result : { error: res.error }) as { saved?: string; error?: string };
    if (out.error) return setMessage({ text: out.error, error: true });
    setRenamingId(null);
    setRenameText("");
    setMessage({ text: `Renamed report to “${trimmed}”.` });
  };

  const exportReportsJson = async () => {
    const r = await conductor.dispatch("report.exportJson", {});
    const res = (r.ok ? r.result : { error: String(r.error) }) as { filename?: string; json?: string; count?: number; error?: string };
    if (res.error || typeof res.json !== "string") {
      return setMessage({ text: res.error ?? "Could not export reports.", error: true });
    }
    const written = await saveArtifact({
      defaultName: res.filename ?? "reports.json",
      data: res.json,
      mime: "application/json;charset=utf-8",
      format: ARTIFACT_FORMATS.json,
      title: tr("Export saved reports JSON"),
    });
    setMessage({ text: written ? `Exported ${res.count ?? 0} report${res.count === 1 ? "" : "s"}.` : "Export cancelled." });
  };

  const importReportsJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const json = await file.text();
      const r = await conductor.dispatch("report.importJson", { json });
      const res = (r.ok ? r.result : { error: String(r.error) }) as { imported?: number; error?: string };
      if (res.error) return setMessage({ text: res.error, error: true });
      const n = res.imported ?? 0;
      setMessage({ text: n > 0 ? `Imported ${n} report${n === 1 ? "" : "s"}.` : "No valid reports found in file.", error: n === 0 });
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : String(e), error: true });
    }
  };

  const names: string[] = [];
  const groupable: string[] = [];
  if (draft?.mode === "sheetSummary") {
    names.push(...SHEET_SUMMARY_COLUMN_NAMES);
    groupable.push("Sheet", "Kind");
  } else {
    const seen = new Set<string>();
    const seenGroup = new Set<string>();
    const poolSheets = draft && draft.sourceKind !== "thisSchedule" ? sheets : [sheet];
    if (draft && draft.sourceKind !== "thisSchedule") {
      seen.add("sheet");
      names.push("Sheet");
      seenGroup.add("sheet");
      groupable.push("Sheet");
    }
    for (const sh of poolSheets) {
      for (const c of sh.columns) {
        const key = c.name.trim().toLowerCase();
        if (key && !seen.has(key)) {
          seen.add(key);
          names.push(c.name);
        }
        if (isGroupable(c) && key && !seenGroup.has(key)) {
          seenGroup.add(key);
          groupable.push(c.name);
        }
      }
    }
  }
  const nameOptions = names.map((n) => ({ value: n, label: n }));

  const buildSources = (d: Draft): ReportSource[] => {
    if (d.sourceKind === "allProjectSheets") return [{ kind: "allProjectSheets" }];
    if (d.sourceKind === "sheets") {
      const ids = d.selectedSheetIds.length > 0 ? d.selectedSheetIds : [String(sheet.id)];
      return [{ kind: "sheets", sheetIds: ids }];
    }
    if (d.sourceKind === "namePattern") {
      return [{ kind: "namePattern", pattern: d.namePattern.trim() || "*" }];
    }
    return [{ kind: "thisSchedule" }];
  };

  const save = async () => {
    if (!draft) return;
    const r = await conductor.dispatch("report.save", {
      ...(draft.id ? { id: draft.id } : {}),
      name: draft.name.trim(),
      sources: buildSources(draft),
      ...(draft.mode !== "rows" ? { mode: draft.mode } : {}),
      columns: draft.columns,
      filter: {
        combinator: draft.combinator,
        conditions: draft.conditions.map((c) => ({ column: c.column, op: c.op, ...(c.op === "isEmpty" || c.op === "isNotEmpty" ? {} : { value: c.value }) })),
      },
      groupBy: draft.groupBy ? [draft.groupBy] : [],
      sort: draft.sortColumn ? [{ column: draft.sortColumn, dir: draft.sortDir }] : [],
      summaries: draft.summaries,
      includeSummaryRows: draft.includeSummaryRows,
    });
    const res = (r.ok ? r.result : { error: r.error }) as { saved?: string; error?: string };
    if (res.error) return setMessage({ text: res.error, error: true });
    setMessage({ text: `Saved “${draft.name.trim()}”.` });
    setDraft(null);
    if (res.saved) openReport(res.saved);
  };

  const remove = async (r: Report) => {
    const res = await conductor.dispatch("report.delete", { reportId: r.id });
    setMessage(res.ok ? { text: `Deleted “${r.name}” — Undo brings it back.` } : { text: res.error, error: true });
  };

  return (
    <div className="rail-panel-body">
      <div
        data-portfolio-rollup="true"
        className="rail-card"
        style={{ background: "var(--bg-elev)", gap: 6 }}
      >
        <div className="rail-card-head" style={{ fontSize: 11 }}>
          <span>Portfolio rollup</span>
          <span style={{ color: "var(--text-dim)", fontWeight: 400 }}>
            {portfolio.sheetCount} sheet{portfolio.sheetCount === 1 ? "" : "s"} · {portfolio.averagePercentComplete}% avg
          </span>
          <span style={{ display: "inline-flex", gap: 4 }}>
            <button
              type="button"
              className="rail-btn"
              data-portfolio-export-csv
              style={{ fontSize: 10, padding: "1px 6px", minHeight: 20 }}
              onClick={async () => {
                const r = await conductor.dispatch("portfolio.exportCsv", {});
                const res = (r.ok ? r.result : { error: r.error }) as { name?: string; csv?: string; error?: string };
                if (typeof res.csv !== "string") return setMessage({ text: res.error ?? "Export failed.", error: true });
                const written = await saveArtifact({
                  defaultName: `${fileStem(res.name || sheet.name || "portfolio")}-portfolio.csv`,
                  data: res.csv,
                  mime: "text/csv",
                  format: ARTIFACT_FORMATS.csv,
                  title: "Export Portfolio Rollup CSV",
                });
                if (written) setMessage({ text: `Saved ${written}` });
              }}
            >
              CSV…
            </button>
            <button
              type="button"
              className="rail-btn"
              data-portfolio-export-xlsx
              style={{ fontSize: 10, padding: "1px 6px", minHeight: 20 }}
              onClick={async () => {
                const r = await conductor.dispatch("portfolio.exportXlsx", {});
                const res = (r.ok ? r.result : { error: r.error }) as { name?: string; base64?: string; error?: string };
                if (!res.base64) return setMessage({ text: res.error ?? "Export failed.", error: true });
                const bin = atob(res.base64);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                const written = await saveArtifact({
                  defaultName: `${fileStem(res.name || sheet.name || "portfolio")}-portfolio.xlsx`,
                  data: bytes,
                  mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                  format: ARTIFACT_FORMATS.xlsx,
                  title: "Export Portfolio Rollup XLSX",
                });
                if (written) setMessage({ text: `Saved ${written}` });
              }}
            >
              XLSX…
            </button>
          </span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4, fontSize: 10 }}>
          <div><span style={{ color: "var(--text-dim)" }}>Tasks</span><div><strong>{portfolio.scheduledTasks}</strong></div></div>
          <div><span style={{ color: "var(--text-dim)" }}>Critical</span><div><strong>{portfolio.criticalTasks}</strong></div></div>
          <div><span style={{ color: "var(--text-dim)" }}>Overdue</span><div><strong style={{ color: portfolio.overdueTasks > 0 ? "var(--danger)" : "inherit" }}>{portfolio.overdueTasks}</strong></div></div>
          <div><span style={{ color: "var(--text-dim)" }}>Done</span><div><strong>{portfolio.completedTasks}</strong></div></div>
        </div>
        {portfolio.earliestStart && portfolio.latestFinish && (
          <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
            Span: {portfolio.earliestStart} → {portfolio.latestFinish} ({portfolio.milestones} milestones)
          </div>
        )}
        {portfolio.sheets.length > 1 && (
          <div style={{ display: "grid", gap: 3, borderTop: "1px solid var(--border)", paddingTop: 4 }}>
            {portfolio.sheets.map((ps) => (
              <button
                key={ps.sheetId}
                type="button"
                onClick={() => switchSheet(ps.sheetId as never)}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 6,
                  padding: "2px 4px",
                  fontSize: 10,
                  background: ps.sheetId === String(sheet.id) ? "var(--bg-panel)" : "transparent",
                  border: "none",
                  borderRadius: 4,
                  color: "var(--text)",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ps.name}</span>
                <span style={{ color: "var(--text-dim)", flex: "0 0 auto" }}>
                  {ps.scheduledTasks}t · {ps.averagePercentComplete}%
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="rail-card" style={{ gap: 6 }}>
        <div className="rail-card-head">{t("reports.title")}{specRef("§12.1")}</div>
        <div style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.45 }}>
          Query this schedule or across project sheets, as rows or one summary row per sheet.
        </div>
        {!draft && (
          <div style={{ display: "grid", gap: 6 }}>
            <div className="rail-row" style={{ flexWrap: "wrap" }}>
              <button type="button" className="rail-btn rail-btn-primary" onClick={() => (setDraft(blank()), setMessage(null))}>
                + {t("reports.title")}
              </button>
              <button
                type="button"
                className="rail-btn"
                data-reports-export-json
                disabled={reports.length === 0}
                onClick={() => void exportReportsJson()}
              >
                {tr("Export JSON…")}
              </button>
              <button
                type="button"
                className="rail-btn"
                data-reports-import-json
                onClick={() => importRef.current?.click()}
              >
                {tr("Import JSON…")}
              </button>
              <input
                ref={importRef}
                type="file"
                accept=".json,application/json"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.currentTarget.value = "";
                  void importReportsJson(file);
                }}
              />
            </div>
            {reports.length > 0 && (
              <input
                type="search"
                data-reports-search
                aria-label={tr("Search reports")}
                placeholder={tr("Search reports…")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="rail-input"
              />
            )}
            <div style={{ display: "grid", gap: 4 }}>
              <span style={{ color: "var(--text-dim)", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.4 }}>
                {t("reports.premade")}
              </span>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                {REPORT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="rail-btn"
                    title={preset.description}
                    onClick={async () => {
                      const spec = preset.build(
                        { columns: sheet.columns, scheduleEnabled: sheet.scheduleEnabled },
                        reports.map((r) => r.name),
                      );
                      const r = await conductor.dispatch("report.save", spec);
                      const res = (r.ok ? r.result : { error: r.error }) as { saved?: string; error?: string };
                      if (res.error) return setMessage({ text: res.error, error: true });
                      setMessage({ text: `Created “${spec.name}”.` });
                      if (res.saved) openReport(res.saved);
                    }}
                  >
                    {tr(preset.title)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
      {message && (
        <div className="rail-card" role={message.error ? "alert" : "status"} style={{ color: message.error ? "var(--danger)" : "var(--text)", fontSize: 11 }}>
          {message.text}
        </div>
      )}

      {!draft &&
        visibleReports.map((r) => {
          const isRenaming = renamingId === r.id;
          return (
            <div key={r.id} className="rail-card" style={{ gap: 6 }}>
              <div data-report-item={r.id} className="rail-row" style={{ flexWrap: "wrap" }}>
                {isRenaming ? (
                  <div className="rail-row" style={{ gap: 4, flex: 1 }}>
                    <input
                      data-report-rename-input={r.id}
                      aria-label={tr("Rename report")}
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void commitRename(r);
                        if (e.key === "Escape") {
                          setRenamingId(null);
                          setRenameText("");
                        }
                      }}
                      className="rail-input"
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      disabled={!renameText.trim()}
                      onClick={() => void commitRename(r)}
                      className="rail-btn rail-btn-primary"
                    >
                      {tr("Save")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(null);
                        setRenameText("");
                      }}
                      className="rail-btn"
                    >
                      {tr("Cancel")}
                    </button>
                  </div>
                ) : (
                  <strong style={{ flex: "1 1 90px", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
                    {r.name}
                    {r.mode === "sheetSummary" && (
                      <span style={{ marginLeft: 5, fontSize: 10, color: "var(--text-dim)", fontWeight: 400 }}>(summary)</span>
                    )}
                  </strong>
                )}
                <button type="button" className="rail-btn" onClick={() => openReport(r.id)}>
                  Open
                </button>
                <button type="button" className="rail-btn" onClick={() => (setDraft(draftOf(r)), setMessage(null))}>
                  Edit
                </button>
                <button
                  type="button"
                  className="rail-btn"
                  data-report-rename={r.id}
                  onClick={() => {
                    setRenamingId(r.id);
                    setRenameText(r.name);
                  }}
                >
                  {tr("Rename")}
                </button>
                <button type="button" className="rail-btn" data-report-duplicate={r.id} onClick={() => void duplicateReport(r)}>
                  {tr("Duplicate")}
                </button>
                <button type="button" className="rail-btn" aria-label={`Delete ${r.name}`} onClick={() => void remove(r)}>
                  ✕
                </button>
              </div>
              <SnapshotList sourceId={r.id} />
            </div>
          );
        })}
      {!draft && reports.length === 0 ? (
        <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11 }}>No reports yet.</div>
      ) : !draft && visibleReports.length === 0 ? (
        <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11 }}>{tr("No reports match search.")}</div>
      ) : null}
      {!draft && <OrphanSnapshots kind="report" />}

      {draft && (
        <div className="rail-card" style={{ gap: 8 }}>
          <label style={lab}>
            Name
            <input aria-label="Report name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} style={field} />
          </label>

          <label style={lab}>
            Report type
            <Select
              ariaLabel="Report type"
              value={draft.mode}
              options={REPORT_MODES.map((m) => ({
                value: m,
                label: m === "sheetSummary" ? "Sheet summary (one row per sheet)" : "Rows",
              }))}
              onChange={(v) => setDraft({ ...draft, mode: v as ReportMode, columns: [], groupBy: "", sortColumn: "" })}
            />
          </label>

          <label style={lab}>
            Sources
            <Select
              ariaLabel="Report sources"
              value={draft.sourceKind}
              options={[
                { value: "thisSchedule", label: "This schedule" },
                { value: "allProjectSheets", label: "All project sheets" },
                { value: "sheets", label: "Selected sheets…" },
                { value: "namePattern", label: "Sheet name pattern…" },
              ]}
              onChange={(v) =>
                setDraft({
                  ...draft,
                  sourceKind: v as ReportSourceKind,
                  ...(v === "sheets" && draft.selectedSheetIds.length === 0 ? { selectedSheetIds: [String(sheet.id)] } : {}),
                })
              }
            />
          </label>

          {draft.sourceKind === "sheets" && (
            <fieldset style={box}>
              <legend>Sheets included</legend>
              <div style={{ maxHeight: 110, overflow: "auto" }}>
                {sheets.map((sh) => {
                  const sid = String(sh.id);
                  const checked = draft.selectedSheetIds.includes(sid);
                  return (
                    <label key={sid} style={{ display: "block" }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            selectedSheetIds: e.target.checked
                              ? [...draft.selectedSheetIds, sid]
                              : draft.selectedSheetIds.filter((x) => x !== sid),
                          })
                        }
                      />{" "}
                      {sh.name}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}

          {draft.sourceKind === "namePattern" && (
            <label style={lab}>
              Sheet name pattern
              <input
                aria-label="Sheet name pattern"
                value={draft.namePattern}
                placeholder="e.g. *Phase* or Subcontract"
                onChange={(e) => setDraft({ ...draft, namePattern: e.target.value })}
                style={field}
              />
            </label>
          )}

          <fieldset style={box}>
            <legend>Columns (none ticked = every visible column)</legend>
            <div style={{ maxHeight: 140, overflow: "auto" }}>
              {names.map((n) => (
                <label key={n} style={{ display: "block" }}>
                  <input
                    type="checkbox"
                    checked={draft.columns.includes(n)}
                    onChange={(e) => setDraft({ ...draft, columns: e.target.checked ? [...draft.columns, n] : draft.columns.filter((x) => x !== n) })}
                  />{" "}
                  {n}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset style={box}>
            <legend>Only rows where</legend>
            {draft.conditions.map((c, i) => (
              <div key={i} style={{ display: "grid", gap: 3, marginBottom: 6 }}>
                <Select ariaLabel={`Condition ${i + 1} column`} value={c.column} options={nameOptions} onChange={(v) => setDraft({ ...draft, conditions: draft.conditions.map((x, j) => (j === i ? { ...x, column: v } : x)) })} />
                <Select
                  ariaLabel={`Condition ${i + 1} test`}
                  value={c.op}
                  options={OPS.map((o) => ({ value: o, label: OP_LABEL[o] }))}
                  onChange={(v) => setDraft({ ...draft, conditions: draft.conditions.map((x, j) => (j === i ? { ...x, op: v } : x)) })}
                />
                {c.op !== "isEmpty" && c.op !== "isNotEmpty" && (
                  <input aria-label={`Condition ${i + 1} value`} value={c.value} placeholder="value, or a date as 2026-03-01" onChange={(e) => setDraft({ ...draft, conditions: draft.conditions.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} style={field} />
                )}
                <button className="tool" onClick={() => setDraft({ ...draft, conditions: draft.conditions.filter((_, j) => j !== i) })}>
                  Remove
                </button>
              </div>
            ))}
            {draft.conditions.length > 1 && (
              <Select ariaLabel="Combine conditions" value={draft.combinator} options={[{ value: "and", label: "All must match" }, { value: "or", label: "Any may match" }]} onChange={(v) => setDraft({ ...draft, combinator: v })} />
            )}
            <button className="tool" disabled={names.length === 0} onClick={() => setDraft({ ...draft, conditions: [...draft.conditions, { column: names[0], op: "equals", value: "" }] })}>
              Add a condition
            </button>
          </fieldset>

          <label style={lab}>
            Group by
            <Select ariaLabel="Group by" value={draft.groupBy} options={[{ value: "", label: "No grouping" }, ...groupable.map((n) => ({ value: n, label: n }))]} onChange={(v) => setDraft({ ...draft, groupBy: v })} />
          </label>

          <label style={lab}>
            Sort by
            <Select ariaLabel="Sort by" value={draft.sortColumn} options={[{ value: "", label: "Schedule order" }, ...nameOptions]} onChange={(v) => setDraft({ ...draft, sortColumn: v })} />
            {draft.sortColumn && <Select ariaLabel="Sort direction" value={draft.sortDir} options={[{ value: "asc", label: "Ascending" }, { value: "desc", label: "Descending" }]} onChange={(v) => setDraft({ ...draft, sortDir: v })} />}
          </label>

          <fieldset style={box}>
            <legend>Summary rows</legend>
            {draft.summaries.map((s, i) => (
              <div key={i} style={{ display: "grid", gap: 3, marginBottom: 6 }}>
                <Select ariaLabel={`Summary ${i + 1} function`} value={s.fn} options={REPORT_SUMMARY_FNS.map((f) => ({ value: f, label: FN_LABEL[f] }))} onChange={(v) => setDraft({ ...draft, summaries: draft.summaries.map((x, j) => (j === i ? { ...x, fn: v } : x)) })} />
                <Select ariaLabel={`Summary ${i + 1} column`} value={s.column} options={nameOptions} onChange={(v) => setDraft({ ...draft, summaries: draft.summaries.map((x, j) => (j === i ? { ...x, column: v } : x)) })} />
                <button className="tool" onClick={() => setDraft({ ...draft, summaries: draft.summaries.filter((_, j) => j !== i) })}>
                  Remove
                </button>
              </div>
            ))}
            <button className="tool" disabled={names.length === 0} onClick={() => setDraft({ ...draft, summaries: [...draft.summaries, { column: names[0], fn: "count" }] })}>
              Add a summary
            </button>
          </fieldset>

          {draft.mode !== "sheetSummary" && (
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={draft.includeSummaryRows} onChange={(e) => setDraft({ ...draft, includeSummaryRows: e.target.checked })} />
              Also list rows that roll up others (they count the same work twice)
            </label>
          )}

          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn" disabled={!draft.name.trim()} onClick={() => void save()}>
              Save and open
            </button>
            <button className="tool" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const lab: React.CSSProperties = { display: "grid", gap: 3 };
const box: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: 4, padding: "4px 8px", margin: 0 };
const field: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "4px 7px",
  minWidth: 0,
  width: "100%",
  boxSizing: "border-box",
};
