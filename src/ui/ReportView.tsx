import { useEffect, useMemo, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { useSheetStore } from "../store/sheetStore";
import { useReportViewStore } from "../state/reportViewStore";
import { runProjectReport } from "../engine/projectReport";
import { isEditableInReport, type ReportColumn, type ReportLine } from "../model/reportRun";
import { formatReportMarkdown } from "../model/panelSummaries";
import { coerce } from "../model/coerce";
import type { ColumnId, RowId } from "../model";
import { TakeSnapshot } from "./SnapshotView";
import { conductor } from "../conductor/actions";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { fileStem } from "./resultSentence";
import { hasTauri } from "../ipc/commands";
import { choiceContext, choicesFor, highlightFor, resolveTyped, stepHighlight, visibleChoices, withChoice } from "../model/cellChoices";
import { CellPicker, choiceDomId } from "../render/grid/CellPicker";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { usePermissionsStore } from "../state/permissionsStore";
import { useSettingsStore } from "../state/settingsStore";
import { useCostCodeStore } from "../state/costCodeStore";
import { useT } from "../i18n";
import { RibbonIcon, onRibbonTabListKeyDown, type RibbonIconName } from "../render/RibbonIcon";

type ReportRibbonTab = "filter" | "export";
const REPORT_RIBBON_TABS: readonly ReportRibbonTab[] = ["filter", "export"];

/**
 * §12.1 — a report, open: its rows (across one or many project sheets, or as a
 * sheet summary), group subtotals and summary rows, and editable in place where
 * a source cell is editable in the grid.
 */
export function ReportView() {
  const { t, tr } = useT();
  const openId = useReportViewStore((s) => s.openId);
  const close = useReportViewStore((s) => s.close);
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const setCellOnSheet = useSheetStore((s) => s.setCellOnSheet);
  const costCodes = useCostCodeStore((s) => s.codes);

  const [editing, setEditing] = useState<{ sheetId: string; rowId: string; columnId: string; draft: string; seed: string } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pick, setPick] = useState(-1);
  const [editorEl, setEditorEl] = useState<HTMLInputElement | null>(null);
  const [search, setSearch] = useState("");
  const [sortState, setSortState] = useState<{ columnId: string; dir: "asc" | "desc" } | null>(null);
  const [exportNote, setExportNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [reportTab, setReportTab] = useState<ReportRibbonTab>("filter");
  const [ribbonCollapsed, setRibbonCollapsed] = useState(false);
  const pool = useResourcePoolStore((s) => s.pool);
  const grants = usePermissionsStore((s) => s.assignments);
  const collab = useSettingsStore((s) => s.settings.collab);

  const editSheet = useMemo(
    () => (editing ? sheets.find((s) => String(s.id) === editing.sheetId) ?? sheet : sheet),
    [editing, sheets, sheet],
  );
  const choiceCtx = useMemo(
    () => choiceContext({ pool, grants, collab, columns: editSheet.columns, rows: editSheet.rows }),
    [pool, grants, collab, editSheet.columns, editSheet.rows],
  );

  const report = (sheet.reports ?? []).find((r) => r.id === openId) ?? null;
  const result = useMemo(() => {
    if (!report) return null;
    return runProjectReport({ activeSheet: sheet, sheets, report, activeDerived: derived, costCodes });
  }, [sheet, sheets, derived, report, costCodes]);

  const displayedLines = useMemo(() => {
    if (!result?.ok) return [] as ReportLine[];
    const q = search.trim().toLowerCase();
    const rowMatches = (line: Extract<ReportLine, { kind: "row" }>) => {
      if (!q) return true;
      return result.columns.some((c) => (line.text[c.id] ?? "").toLowerCase().includes(q));
    };

    const filtered: ReportLine[] = [];
    if (!q) {
      filtered.push(...result.lines);
    } else {
      for (let i = 0; i < result.lines.length; i += 1) {
        const line = result.lines[i]!;
        if (line.kind !== "group") {
          if (rowMatches(line)) filtered.push(line);
          continue;
        }
        let hasChildMatch = false;
        for (let j = i + 1; j < result.lines.length; j += 1) {
          const next = result.lines[j]!;
          if (next.kind === "group" && next.depth <= line.depth) break;
          if (next.kind === "row" && rowMatches(next)) {
            hasChildMatch = true;
            break;
          }
        }
        if (hasChildMatch) filtered.push(line);
      }
    }

    if (!sortState) return filtered;
    const col = result.columns.find((c) => c.id === sortState.columnId);
    if (!col) return filtered;
    const dir = sortState.dir === "asc" ? 1 : -1;
    const cmpRows = (a: Extract<ReportLine, { kind: "row" }>, b: Extract<ReportLine, { kind: "row" }>) => {
      const av = a.values[col.id];
      const bv = b.values[col.id];
      if (typeof av === "number" && typeof bv === "number" && Number.isFinite(av) && Number.isFinite(bv)) {
        return (av - bv) * dir;
      }
      const at = a.text[col.id] ?? "";
      const bt = b.text[col.id] ?? "";
      return at.localeCompare(bt, undefined, { numeric: true, sensitivity: "base" }) * dir;
    };

    const sorted: ReportLine[] = [];
    let segment: Extract<ReportLine, { kind: "row" }>[] = [];
    const flushSegment = () => {
      if (segment.length === 0) return;
      segment.sort(cmpRows);
      sorted.push(...segment);
      segment = [];
    };
    for (const line of filtered) {
      if (line.kind === "group") {
        flushSegment();
        sorted.push(line);
      } else {
        segment.push(line);
      }
    }
    flushSegment();
    return sorted;
  }, [result, search, sortState]);

  useEffect(() => {
    setSearch("");
    setSortState(null);
    setExportNote(null);
  }, [openId]);

  const resolveTargetColumn = (sheetId: string, col: ReportColumn) => {
    const targetSheet = sheets.find((s) => String(s.id) === sheetId) ?? sheet;
    const targetColId = col.sheetColumnIds?.[sheetId] ?? col.id;
    return { targetSheet, column: targetSheet.columns.find((c) => c.id === targetColId) };
  };

  const editingReportCol = editing && result?.ok ? result.columns.find((c) => c.id === editing.columnId) : undefined;
  const editColumn = editing && editingReportCol ? resolveTargetColumn(editing.sheetId, editingReportCol).column : undefined;
  const picker = useMemo(() => (editColumn ? choicesFor(editColumn, choiceCtx) : null), [editColumn, choiceCtx]);
  const shown = picker && editing ? visibleChoices(picker.choices, editing.draft, editing.seed, picker.many) : [];

  const begin = (sheetId: string, rowId: string, col: ReportColumn, text: string) => {
    const { targetSheet, column } = resolveTargetColumn(sheetId, col);
    if (!column || !isEditableInReport(column)) return;
    const ctx = choiceContext({ pool, grants, collab, columns: targetSheet.columns, rows: targetSheet.rows });
    const offered = choicesFor(column, ctx);
    setEditing({ sheetId, rowId, columnId: col.id, draft: text, seed: text });
    setPick(offered ? highlightFor(visibleChoices(offered.choices, text, text, offered.many), text, text, offered) : -1);
  };

  const type = (next: string) => {
    if (!editing) return;
    setEditing({ ...editing, draft: next });
    if (picker) setPick(highlightFor(visibleChoices(picker.choices, next, editing.seed, picker.many), next, editing.seed, picker));
  };

  useEffect(() => {
    if (!openId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !editing && isTopModalNow(dialogRef.current)) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId, editing, close]);

  useEffect(() => {
    if (!openId) return;
    const before = document.activeElement as HTMLElement | null;
    return () => {
      const back = before && before !== document.body && document.contains(before) ? before : document.querySelector<HTMLElement>(".grid-root");
      back?.focus();
    };
  }, [openId]);

  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open: !!openId });

  if (!openId) return null;

  const exportReport = async (kind: "csv" | "xlsx" | "pdf") => {
    if (!report) return;
    const action = kind === "csv" ? "report.exportCsv" : kind === "xlsx" ? "report.exportXlsx" : "report.exportPdf";
    const r = await conductor.dispatch(action, { reportId: report.id });
    const res = (r.ok ? r.result : { error: r.error }) as { csv?: string; base64?: string; error?: string };
    try {
      let written: string | null = null;
      const stem = fileStem(report.name);
      if (kind === "csv" && res.csv !== undefined) {
        written = await saveArtifact({
          defaultName: `${stem}.csv`,
          data: res.csv,
          mime: "text/csv",
          format: ARTIFACT_FORMATS.csv,
          title: "Export report as CSV",
        });
      } else if (res.base64) {
        const bin = atob(res.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        written = await saveArtifact({
          defaultName: `${stem}.${kind}`,
          data: bytes,
          mime: kind === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
          format: kind === "xlsx" ? ARTIFACT_FORMATS.xlsx : ARTIFACT_FORMATS.pdf,
          title: `Export report as ${kind.toUpperCase()}`,
        });
      } else {
        setExportNote({ text: res.error ?? "The report could not be exported.", error: true });
        return;
      }
      setExportNote(
        written
          ? { text: hasTauri() ? `Written to ${written}` : `Downloaded ${written}.` }
          : { text: "Export cancelled." },
      );
    } catch (e) {
      setExportNote({ text: `Could not write the file: ${e instanceof Error ? e.message : String(e)}`, error: true });
    }
  };

  const commit = (col: ReportColumn, chosen?: string) => {
    if (!editing) return;
    const { targetSheet, column } = resolveTargetColumn(editing.sheetId, col);
    if (!column || !isEditableInReport(column)) return setEditing(null);
    const offered = chosen === undefined ? choicesFor(column, choiceCtx) : null;
    const text =
      chosen ??
      (offered?.free && (column.type === "contact" || column.type === "dropdown")
        ? resolveTyped(editing.draft, offered.choices, offered.many)
        : editing.draft);
    const r = coerce(text, column);
    if (!r.ok) {
      setRefusal(`${col.name}: ${r.reason}`);
      return;
    }
    setCellOnSheet(targetSheet.id, editing.rowId as RowId, column.id as ColumnId, r.value);
    setRefusal(null);
    setEditing(null);
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={report ? `Report: ${report.name}` : "Report"}
      data-report-view
      style={backdrop}
      onClick={close}
    >
      <div style={sheetBox} onClick={(e) => e.stopPropagation()}>
        {(() => {
          const hasData = Boolean(report && result?.ok);
          const trayOpen = hasData && !ribbonCollapsed;
          const tabsMeta: readonly [ReportRibbonTab, string, RibbonIconName, number][] = [
            ["filter", tr("Filter"), "filter", search.trim() ? 1 : 0],
            ["export", tr("Export"), "export", 0],
          ];
          return (
            <div data-board-ribbon="true" data-ribbon-open={trayOpen ? "true" : "false"}>
              <div data-ribbon-tabs="true">
                <div data-ribbon-strip-item="true">
                  <RibbonIcon name="report" />
                  <strong style={{ fontSize: 13 }}>{report?.name ?? "Report"}</strong>
                  {result?.ok && (
                    <span
                      data-report-live-badge
                      style={{
                        color: "var(--accent)",
                        fontSize: 10,
                        padding: "1px 6px",
                        borderRadius: 999,
                        border: "1px solid var(--border)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Live · {displayedLines.filter((l) => l.kind === "row").length} / {result.rowCount} rows · {result.scope}
                    </span>
                  )}
                </div>
                {hasData && (
                  <div
                    role="tablist"
                    aria-label={tr("Report ribbon")}
                    data-ribbon-tablist="true"
                    onKeyDown={(e) =>
                      onRibbonTabListKeyDown(e, REPORT_RIBBON_TABS, reportTab, (next) => {
                        setReportTab(next);
                        setRibbonCollapsed(false);
                      })
                    }
                  >
                    {tabsMeta.map(([id, label, icon, badge]) => {
                      const isOpen = trayOpen && reportTab === id;
                      const isRemembered = ribbonCollapsed && reportTab === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="tab"
                          data-ribbon-tab={id}
                          data-ribbon-remembered={isRemembered ? "true" : undefined}
                          aria-selected={isOpen}
                          onClick={() => {
                            if (isOpen) {
                              setRibbonCollapsed(true);
                            } else {
                              setReportTab(id);
                              setRibbonCollapsed(false);
                            }
                          }}
                        >
                          <RibbonIcon name={icon} />
                          <span>{label}</span>
                          {badge > 0 && <span data-ribbon-badge="true">{badge}</span>}
                          {isOpen && <span data-ribbon-tab-flag="true" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                )}
                <span style={{ flex: 1 }} />
                <div data-ribbon-strip-item="true">
                  {exportNote && (
                    <span role="status" style={{ fontSize: 11, color: exportNote.error ? "var(--danger)" : "var(--text-dim)" }}>
                      {exportNote.text}
                    </span>
                  )}
                  <button type="button" data-ribbon-btn="" onClick={close}>
                    <RibbonIcon name="clear" size={11} />
                    <span>{t("common.close")}</span>
                  </button>
                  {hasData && (
                    <button
                      type="button"
                      data-ribbon-collapse
                      aria-expanded={!ribbonCollapsed}
                      title={ribbonCollapsed ? tr("Expand ribbon") : tr("Collapse ribbon")}
                      aria-label={ribbonCollapsed ? tr("Expand ribbon") : tr("Collapse ribbon")}
                      onClick={() => setRibbonCollapsed((v) => !v)}
                    >
                      <RibbonIcon name={ribbonCollapsed ? "chevronDown" : "chevronUp"} size={12} />
                    </button>
                  )}
                </div>
              </div>

              {trayOpen && report && result?.ok && (
                <div
                  key={reportTab}
                  data-ribbon-tray="true"
                  role="tabpanel"
                  aria-label={tr(reportTab === "filter" ? "Filter" : "Export")}
                >
                  {reportTab === "filter" && (
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <div data-ribbon-search="true">
                          <RibbonIcon name="search" size={12} />
                          <input
                            type="text"
                            data-report-search
                            aria-label="Filter report rows"
                            placeholder="Filter rows…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            style={{ width: 170 }}
                          />
                        </div>
                        {search.trim() && (
                          <button type="button" data-ribbon-btn="" onClick={() => setSearch("")}>
                            <RibbonIcon name="clear" size={11} />
                            <span>{tr("Clear")}</span>
                          </button>
                        )}
                      </div>
                      <div data-ribbon-group-label="true">{tr("Search")}</div>
                    </div>
                  )}

                  {reportTab === "export" && (
                    <>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <button
                            type="button"
                            data-ribbon-btn=""
                            data-report-copy-md
                            onClick={async () => {
                              const md = formatReportMarkdown(
                                report.name,
                                result.columns,
                                displayedLines.map((l) =>
                                  l.kind === "group"
                                    ? { kind: "group", label: l.label }
                                    : { kind: l.kind, text: l.text },
                                ),
                              );
                              try {
                                if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
                                await navigator.clipboard.writeText(md);
                                setExportNote({ text: `Copied Markdown report (${displayedLines.filter((l) => l.kind === "row").length} rows).` });
                              } catch {
                                setExportNote({ text: "Could not access system clipboard — try CSV instead.", error: true });
                              }
                            }}
                          >
                            <RibbonIcon name="copy" />
                            <span>Copy MD</span>
                          </button>
                          <button type="button" data-ribbon-btn="" data-report-export="csv" onClick={() => void exportReport("csv")}>
                            <RibbonIcon name="csv" />
                            <span>CSV…</span>
                          </button>
                          <button type="button" data-ribbon-btn="" data-report-export="xlsx" onClick={() => void exportReport("xlsx")}>
                            <RibbonIcon name="csv" />
                            <span>XLSX…</span>
                          </button>
                          <button type="button" data-ribbon-btn="" data-report-export="pdf" onClick={() => void exportReport("pdf")}>
                            <RibbonIcon name="pdf" />
                            <span>PDF…</span>
                          </button>
                        </div>
                        <div data-ribbon-group-label="true">{tr("Copy & Files")}</div>
                      </div>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <TakeSnapshot key={report.id} source="report" id={report.id} sourceName={report.name} />
                        </div>
                        <div data-ribbon-group-label="true">{tr("Archive")}</div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {!report && <p style={pad}>That report is no longer on this schedule.</p>}
        {result && !result.ok && (
          <p role="alert" style={{ ...pad, color: "var(--danger)" }}>
            {result.error}
          </p>
        )}
        {result?.ok && (
          <div style={{ overflow: "auto", flex: 1 }}>
            {(result.problems.length > 0 || refusal) && (
              <ul style={{ margin: 0, padding: "8px 14px 8px 30px", color: "var(--warning, #8f5b00)", fontSize: 11 }}>
                {refusal && <li role="alert">{refusal}</li>}
                {result.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
            <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 12 }}>
              <thead>
                <tr>
                  {result.columns.map((c) => {
                    const activeSort = sortState?.columnId === c.id ? sortState.dir : null;
                    return (
                      <th
                        key={c.id}
                        data-report-sort-col={c.id}
                        aria-sort={activeSort === "asc" ? "ascending" : activeSort === "desc" ? "descending" : undefined}
                        title="Click to sort column"
                        onClick={() =>
                          setSortState((prev) =>
                            prev?.columnId !== c.id
                              ? { columnId: c.id, dir: "asc" }
                              : prev.dir === "asc"
                                ? { columnId: c.id, dir: "desc" }
                                : null,
                          )
                        }
                        style={{ ...th, cursor: "pointer", userSelect: "none" }}
                      >
                        {c.name}
                        {activeSort && <span style={{ marginLeft: 4 }}>{activeSort === "asc" ? "▲" : "▼"}</span>}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {displayedLines.map((line, i) =>
                  line.kind === "group" ? (
                    <tr key={`g${i}`} data-report-group style={{ background: "var(--bg-panel)" }}>
                      {result.columns.map((c, ci) => (
                        <td key={c.id} style={{ ...td, fontWeight: 600, paddingLeft: ci === 0 ? 8 + line.depth * 14 : td.paddingLeft }}>
                          {ci === 0 ? `${line.label} (${line.count})` : (line.subtotals[c.id] ?? "")}
                        </td>
                      ))}
                    </tr>
                  ) : (
                    <tr key={line.sheetId ? `${line.sheetId}:${line.rowId}` : line.rowId} data-report-row={line.rowId}>
                      {result.columns.map((c, ci) => {
                        const rowSheetId = line.sheetId ?? String(sheet.id);
                        const { column: targetCol } = resolveTargetColumn(rowSheetId, c);
                        const cellEditable = c.editable && Boolean(targetCol && isEditableInReport(targetCol));
                        const isEditing =
                          editing?.sheetId === rowSheetId &&
                          editing.rowId === line.rowId &&
                          editing.columnId === c.id;
                        return (
                          <td
                            key={c.id}
                            style={{ ...td, paddingLeft: ci === 0 ? 8 + line.depth * 14 : td.paddingLeft, cursor: cellEditable ? "text" : "default" }}
                            title={cellEditable ? "Double-click to edit" : "Calculated or read-only"}
                            onDoubleClick={() => cellEditable && begin(rowSheetId, line.rowId, c, line.text[c.id] ?? "")}
                          >
                            {isEditing ? (
                              <>
                                <input
                                  autoFocus
                                  ref={setEditorEl}
                                  role={picker ? "combobox" : undefined}
                                  aria-label={`Edit ${c.name}`}
                                  aria-autocomplete={picker ? "list" : undefined}
                                  aria-expanded={picker ? shown.length > 0 : undefined}
                                  aria-controls={picker ? `report-pick-${c.id}` : undefined}
                                  aria-activedescendant={picker && pick >= 0 ? choiceDomId(`report-pick-${c.id}`, pick) : undefined}
                                  value={editing.draft}
                                  onChange={(e) => type(e.target.value)}
                                  onBlur={() => commit(c)}
                                  onKeyDown={(e) => {
                                    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && shown.length > 0) {
                                      e.preventDefault();
                                      setPick((i) => stepHighlight(i, e.key === "ArrowDown" ? 1 : -1, shown.length));
                                      return;
                                    }
                                    if (e.key === "Enter") {
                                      commit(c, picker && pick >= 0 && shown[pick] ? withChoice(editing.draft, shown[pick].value, picker.many) : undefined);
                                    }
                                    if (e.key === "Escape") {
                                      e.stopPropagation();
                                      setEditing(null);
                                      setRefusal(null);
                                    }
                                  }}
                                  style={{ width: "100%", font: "inherit" }}
                                />
                                {picker && (
                                  <CellPicker
                                    anchor={editorEl}
                                    listId={`report-pick-${c.id}`}
                                    label={`Choices for ${c.name}`}
                                    shown={shown}
                                    highlight={pick}
                                    onHighlight={setPick}
                                    onPick={(value) => commit(c, withChoice(editing.draft, value, picker.many))}
                                  />
                                )}
                              </>
                            ) : (
                              line.text[c.id]
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ),
                )}
              </tbody>
              {result.summaries.length > 0 && (
                <tfoot>
                  {result.summaries.map((s) => (
                    <tr key={`${s.fn}-${s.column}`} data-report-summary>
                      <td colSpan={result.columns.length} style={{ ...td, borderTop: "2px solid var(--border)" }}>
                        <strong>{SUMMARY_LABEL[s.fn]}</strong> of {s.column}: {s.value || "—"}
                      </td>
                    </tr>
                  ))}
                </tfoot>
              )}
            </table>
            {result.rowCount === 0 && <p style={pad}>No rows match this report.</p>}
          </div>
        )}
      </div>
    </div>
  );
}

const SUMMARY_LABEL = { count: "Count", sum: "Sum", average: "Average", min: "Minimum", max: "Maximum", earliest: "Earliest", latest: "Latest", worst: "Worst" } as const;
const backdrop: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.45)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  // ⚠ 60, the output preview's layer and for its reason: above `.menubar` (50), BELOW
  //   `.modal-backdrop` (100) so a dialog opened from here is not hidden under it.
  zIndex: 60,
};
const sheetBox: React.CSSProperties = {
  width: "min(1100px, 94vw)",
  height: "min(760px, 88vh)",
  display: "flex",
  flexDirection: "column",
  background: "var(--bg-app)",
  color: "var(--text)",
  border: "1px solid var(--border)",
  borderRadius: 6,
  overflow: "hidden",
};
const pad: React.CSSProperties = { padding: "10px 14px", margin: 0 };
const th: React.CSSProperties = {
  position: "sticky",
  top: 0,
  background: "var(--bg-panel)",
  textAlign: "left",
  padding: "5px 8px",
  borderBottom: "1px solid var(--border)",
  fontWeight: 600,
};
const td: React.CSSProperties = { padding: "4px 8px", paddingLeft: 8, borderBottom: "1px solid var(--border)", whiteSpace: "nowrap" };
