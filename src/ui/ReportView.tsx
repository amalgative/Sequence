import { useEffect, useMemo, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { useSheetStore } from "../store/sheetStore";
import { useReportViewStore } from "../state/reportViewStore";
import { makeValueReader } from "../model/formatting";
import { activeBaseline } from "../model/baseline";
import { runReport, type ReportColumn } from "../model/reportRun";
import { coerce } from "../model/coerce";
import type { ColumnId, RowId } from "../model";
import { TakeSnapshot } from "./SnapshotView";
import { choiceContext, choicesFor, highlightFor, resolveTyped, stepHighlight, visibleChoices, withChoice } from "../model/cellChoices";
import { CellPicker, choiceDomId } from "../render/grid/CellPicker";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { usePermissionsStore } from "../state/permissionsStore";
import { useSettingsStore } from "../state/settingsStore";

/**
 * §12.1 — a report, open: its rows, group subtotals and summary rows, over the schedule AS IT IS
 * NOW, and **editable in place** where a cell is editable in the grid (owner's ruling, 2026-09-23).
 *
 * ⚠ An overlay, like the output preview, rather than a dock panel: a report is a wide table, and
 * the dock's set of panels is part of what a workspace profile saves — adding one is its own
 * change. ⚠ It re-runs on every render from the store's sheet and schedule result, so an edit made
 * here, or anywhere else, shows at once; a report that kept yesterday's numbers after an edit is
 * the failure §12.3's snapshots exist to make DELIBERATE.
 *
 * ⚠ An edit goes through `setCell`, the grid's own write — so it is one undo step, it lands in
 * the history, and it is coerced by the column's type exactly as typing into the grid is.
 */
export function ReportView() {
  const openId = useReportViewStore((s) => s.openId);
  const close = useReportViewStore((s) => s.close);
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const setCell = useSheetStore((s) => s.setCell);
  /** `seed` is what the editor OPENED with — the picker shows every choice until the draft differs. */
  const [editing, setEditing] = useState<{ rowId: string; columnId: string; draft: string; seed: string } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  /**
   * §2.1's cell picker, in place here as in the grid — "editable in place where a
   * cell is editable in the grid" would be half true if the report's editor were a
   * bare text box for a symbol or a contact. The same `choicesFor` and the same
   * `CellPicker`, so the two editors offer the same thing.
   */
  const [pick, setPick] = useState(-1);
  const [editorEl, setEditorEl] = useState<HTMLInputElement | null>(null);
  const pool = useResourcePoolStore((s) => s.pool);
  const grants = usePermissionsStore((s) => s.assignments);
  const collab = useSettingsStore((s) => s.settings.collab);
  const choiceCtx = useMemo(
    () => choiceContext({ pool, grants, collab, columns: sheet.columns, rows: sheet.rows }),
    [pool, grants, collab, sheet.columns, sheet.rows],
  );
  const editColumn = editing ? sheet.columns.find((c) => c.id === editing.columnId) : undefined;
  const picker = useMemo(() => (editColumn ? choicesFor(editColumn, choiceCtx) : null), [editColumn, choiceCtx]);
  const shown = picker && editing ? visibleChoices(picker.choices, editing.draft, editing.seed, picker.many) : [];
  const begin = (rowId: string, columnId: string, text: string) => {
    const column = sheet.columns.find((c) => c.id === columnId);
    const offered = column ? choicesFor(column, choiceCtx) : null;
    setEditing({ rowId, columnId, draft: text, seed: text });
    setPick(offered ? highlightFor(visibleChoices(offered.choices, text, text, offered.many), text, text, offered) : -1);
  };
  const type = (next: string) => {
    if (!editing) return;
    setEditing({ ...editing, draft: next });
    if (picker) setPick(highlightFor(visibleChoices(picker.choices, next, editing.seed, picker.many), next, editing.seed, picker));
  };

  const report = (sheet.reports ?? []).find((r) => r.id === openId) ?? null;
  const result = useMemo(() => {
    if (!report) return null;
    return runReport(sheet, report, makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet)));
  }, [sheet, derived, report]);

  /*
   * ⚠ Escape closes the report from ANYWHERE while it is open — a listener on the overlay alone
   * missed it once focus had left the table, which it does the moment a cell edit commits. The
   * app's own Escape ladder defers to an `aria-modal` surface, so this is the only handler.
   * ⚠ Not while a cell is being edited: there Escape cancels the edit, and that handler stops it.
   */
  useEffect(() => {
    if (!openId) return;
    const onKey = (e: KeyboardEvent) => {
      // ⚠ Only while it is the modal on top — `isTopModalNow`; else the key is left for the one that is.
      if (e.key === "Escape" && !editing && isTopModalNow(dialogRef.current)) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId, editing, close]);

  /*
   * ⚠ Focus goes back where it came from when the report closes. Found by driving: after closing
   * it, focus sat on <body>, which the app's shortcuts do not reach — Ctrl+Z did nothing, so the
   * edit just made in the report could not be undone from the keyboard (Edit ▸ Undo still could).
   */
  useEffect(() => {
    if (!openId) return;
    const before = document.activeElement as HTMLElement | null;
    return () => {
      const back = before && before !== document.body && document.contains(before) ? before : document.querySelector<HTMLElement>(".grid-root");
      back?.focus();
    };
  }, [openId]);

  // ⚠ Focus in on open and kept in by Tab — the grid behind is live (`modalFocus.ts`).
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open: !!openId });

  if (!openId) return null;

  const commit = (col: ReportColumn, chosen?: string) => {
    if (!editing) return;
    const column = sheet.columns.find((c) => c.id === col.id);
    if (!column) return setEditing(null);
    // ⚠ The grid's rule: a pick writes itself; a TYPED name on a free list is
    // written the way the list spells it (`resolveTyped`).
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
    setCell(editing.rowId as RowId, col.id as ColumnId, r.value);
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
            Close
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
                    <tr key={line.rowId} data-report-row={line.rowId}>
                      {result.columns.map((c, ci) => {
                        const isEditing = editing?.rowId === line.rowId && editing.columnId === c.id;
                        return (
                          <td
                            key={c.id}
                            style={{ ...td, paddingLeft: ci === 0 ? 8 + line.depth * 14 : td.paddingLeft, cursor: c.editable ? "text" : "default" }}
                            title={c.editable ? "Double-click to edit" : "Calculated — edit the schedule to change it"}
                            onDoubleClick={() => c.editable && begin(line.rowId, c.id, line.text[c.id] ?? "")}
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
