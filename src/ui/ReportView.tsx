import { useEffect, useMemo, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { useSheetStore } from "../store/sheetStore";
import { useReportViewStore } from "../state/reportViewStore";
import { runProjectReport } from "../engine/projectReport";
import { isEditableInReport, type ReportColumn } from "../model/reportRun";
import { coerce } from "../model/coerce";
import type { ColumnId, RowId } from "../model";
import { TakeSnapshot } from "./SnapshotView";
import { choiceContext, choicesFor, highlightFor, resolveTyped, stepHighlight, visibleChoices, withChoice } from "../model/cellChoices";
import { CellPicker, choiceDomId } from "../render/grid/CellPicker";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { usePermissionsStore } from "../state/permissionsStore";
import { useSettingsStore } from "../state/settingsStore";
import { useCostCodeStore } from "../state/costCodeStore";
import { useT } from "../i18n";

/**
 * §12.1 — a report, open: its rows (across one or many project sheets, or as a
 * sheet summary), group subtotals and summary rows, and editable in place where
 * a source cell is editable in the grid.
 */
export function ReportView() {
  const { t } = useT();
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
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, padding: "10px 14px", borderBottom: "1px solid var(--border)" }}>
          <strong style={{ fontSize: 14 }}>{report?.name ?? "Report"}</strong>
          {result?.ok && <span style={{ color: "var(--text-dim)", fontSize: 11 }}>{result.rowCount} rows · {result.scope}</span>}
          <span style={{ flex: 1 }} />
          {report && result?.ok && <TakeSnapshot key={report.id} source="report" id={report.id} sourceName={report.name} />}
          <button className="tool" onClick={close}>
            {t("common.close")}
          </button>
        </div>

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
                  {result.columns.map((c) => (
                    <th key={c.id} style={th}>
                      {c.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.lines.map((line, i) =>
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
