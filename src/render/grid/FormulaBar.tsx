import { useEffect, useRef, useState } from "react";
import type { Column, Row, Sheet, SheetSummaryField } from "../../model";
import { isUserReadOnlyColumn } from "../../model/column";
import { coerce, editText, validate } from "../../model/coerce";
import { formulaSource, isFormula, parse } from "../../engine/formula/parse";
import { useSheetStore } from "../../store/sheetStore";
import { useNoticeStore } from "../../state/noticeStore";
import { useWorkbookMatrixModalStore } from "../../state/workbookMatrixModalStore";
import { useDashboardViewStore } from "../../state/dashboardViewStore";
import { workbook5dStarterDraft } from "../../model/dashboard";
import { conductor } from "../../conductor/actions";
import { useT } from "../../i18n";
import { FormulaAutocomplete, type AutocompleteSheet } from "./FormulaAutocomplete";

export function FormulaBar({
  sheet,
  sheets,
  row,
  rowNumber,
  column,
  summaryOpen,
  onToggleSummary,
}: {
  sheet: Sheet;
  sheets: readonly Sheet[];
  row: Row | null;
  rowNumber: number | null;
  column: Column | null;
  summaryOpen: boolean;
  onToggleSummary: () => void;
}) {
  const { tr } = useT();
  const setCell = useSheetStore((s) => s.setCell);
  const setFrozenColumnCount = useSheetStore((s) => s.setFrozenColumnCount);
  const setFilter = useSheetStore((s) => s.setFilter);
  const frozenColumnCount = useSheetStore((s) => s.view.frozenColumnCount);
  const activeFilterCount = useSheetStore((s) => s.view.filter?.conditions.length ?? 0);
  const setColumnFormula = useSheetStore((s) => s.setColumnFormula);
  const openMatrix = useWorkbookMatrixModalStore((s) => s.open);
  const showFormulas = useWorkbookMatrixModalStore((s) => s.showFormulas);
  const toggleShowFormulas = useWorkbookMatrixModalStore((s) => s.toggleShowFormulas);
  const showDataBars = useWorkbookMatrixModalStore((s) => s.showDataBars);
  const toggleShowDataBars = useWorkbookMatrixModalStore((s) => s.toggleShowDataBars);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [scope, setScope] = useState<"cell" | "column">("cell");
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);

  const rowLocked = row ? (sheet.lockedRows ?? []).includes(row.id) : false;
  const colReadOnly = column ? isUserReadOnlyColumn(column) : false;
  const locked = scope === "cell" ? colReadOnly || rowLocked : colReadOnly;

  const rawValue = (() => {
    if (!column) return "";
    if (scope === "column") return column.formula ?? "";
    if (!row) return "";
    const cell = row.cells[column.id];
    const src = formulaSource(column.formula, cell);
    if (src === "cell" && typeof cell === "string") return cell;
    if (src === "column" && column.formula) return column.formula;
    return editText(cell ?? null, column);
  })();

  useEffect(() => {
    if (!focused) setDraft(rawValue);
  }, [rawValue, focused, row?.id, column?.id, scope]);

  const otherSheets: AutocompleteSheet[] = sheets
    .filter((s) => s.id !== sheet.id)
    .map((s) => ({ id: s.id, name: s.name, columns: s.columns }));
  const summaryFields: readonly SheetSummaryField[] = sheet.summaryFields ?? [];

  const commitDraft = () => {
    if (!column) return;
    if (locked) {
      const reason = rowLocked
        ? tr("This row is locked — unlock it to edit.")
        : column.locked
          ? `Column "${column.name}" is locked — unlock it to edit.`
          : `Column "${column.name}" is computed by the engine.`;
      useNoticeStore.getState().show(reason);
      setDraft(rawValue);
      return;
    }
    const trimmed = draft.trim();
    if (scope === "column") {
      if (!trimmed) {
        setColumnFormula(column.id, null);
        return;
      }
      const expr = trimmed.startsWith("=") ? trimmed : `=${trimmed}`;
      try {
        parse(expr);
      } catch (e) {
        useNoticeStore.getState().show(e instanceof Error ? e.message : "Invalid column formula.");
        return;
      }
      setColumnFormula(column.id, expr);
      return;
    }
    if (!row) return;
    if (isFormula(trimmed)) {
      try {
        parse(trimmed);
      } catch (e) {
        useNoticeStore.getState().show(e instanceof Error ? e.message : "Invalid formula.");
        return;
      }
      setCell(row.id, column.id, trimmed);
      return;
    }
    const coerced = coerce(draft, column);
    if (!coerced.ok) {
      useNoticeStore.getState().show(coerced.reason);
      return;
    }
    if (column.validation) {
      const others = sheet.rows
        .filter((r) => r.id !== row.id)
        .map((r) => r.cells[column.id] ?? null);
      const problem = validate(coerced.value, column, { others });
      if (problem) {
        useNoticeStore.getState().show(problem);
        return;
      }
    }
    setCell(row.id, column.id, coerced.value);
  };

  const summaryCount = summaryFields.length;
  const hasPayAppSheet = sheets.some((sh) => {
    const names = new Set(sh.columns.map((c) => c.name.trim().toLowerCase()));
    return names.has("scheduled value") && (names.has("this period") || names.has("previous application") || /g703/i.test(sh.name));
  });
  const addrLabel =
    column && rowNumber !== null
      ? scope === "column"
        ? `Col · ${column.name}`
        : `R${rowNumber} · ${column.name}`
      : column
        ? column.name
        : tr("No cell");

  return (
    <div
      data-formula-bar
      style={{
        flex: "0 0 auto",
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "3px 8px",
        background: "var(--bg-panel)",
        borderBottom: "1px solid var(--border)",
        fontSize: 11,
        minHeight: 30,
      }}
    >
      <span
        data-formula-bar-addr
        title={column?.description ?? addrLabel}
        style={{
          fontFamily: "var(--font-mono, monospace)",
          fontSize: 10.5,
          color: "var(--text-dim)",
          background: "var(--bg-app)",
          border: "1px solid var(--border)",
          borderRadius: 4,
          padding: "2px 6px",
          maxWidth: 165,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          flex: "0 0 auto",
        }}
      >
        {locked ? "🔒 " : ""}
        {addrLabel}
      </span>

      {column && !colReadOnly && (
        <button
          type="button"
          className={scope === "column" ? "tool active" : "tool"}
          title={
            scope === "column"
              ? tr("Editing column formula — click to edit active cell")
              : tr("Switch to editing this column's default formula")
          }
          onClick={() => setScope((s) => (s === "cell" ? "column" : "cell"))}
          style={{ fontSize: 10, padding: "2px 6px", flex: "0 0 auto" }}
        >
          {scope === "column" ? "Col fx" : "fx"}
        </button>
      )}

      <div style={{ position: "relative", flex: "1 1 auto", minWidth: 120, display: "flex", alignItems: "center", gap: 4 }}>
        <input
          ref={inputRef}
          data-formula-bar-input
          aria-label={tr("Formula bar")}
          value={draft}
          disabled={!column || (scope === "cell" && !row)}
          readOnly={locked}
          placeholder={
            locked
              ? tr("Read-only (locked or computed column)")
              : scope === "column"
                ? tr("=Column formula (e.g. =[Qty]@row * [Unit Rate]@row)")
                : tr("Value or =formula (use [Column]@row, [Variable]#, XLOOKUP…)")
          }
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitDraft();
              inputRef.current?.blur();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setDraft(rawValue);
              inputRef.current?.blur();
            }
          }}
          style={{
            flex: "1 1 auto",
            minWidth: 0,
            height: 22,
            padding: "0 7px",
            fontSize: 11,
            fontFamily: isFormula(draft) ? "var(--font-mono, monospace)" : "inherit",
            background: locked ? "var(--bg-panel)" : "var(--bg-app)",
            color: locked ? "var(--text-dim)" : "var(--text)",
            border: "1px solid var(--border)",
            borderRadius: 4,
          }}
        />
        {focused && !locked && (
          <>
            <button
              type="button"
              className="tool"
              aria-label={tr("Apply formula")}
              onMouseDown={(e) => {
                e.preventDefault();
                commitDraft();
                inputRef.current?.blur();
              }}
              style={{ fontSize: 10.5, padding: "2px 6px" }}
            >
              ✓
            </button>
            <button
              type="button"
              className="tool"
              aria-label={tr("Cancel formula edit")}
              onMouseDown={(e) => {
                e.preventDefault();
                setDraft(rawValue);
                inputRef.current?.blur();
              }}
              style={{ fontSize: 10.5, padding: "2px 6px" }}
            >
              ✕
            </button>
            <FormulaAutocomplete
              anchor={inputRef.current}
              draft={draft}
              columns={sheet.columns}
              otherSheets={otherSheets}
              summaryFields={summaryFields}
              onInsert={(next) => {
                setDraft(next);
                inputRef.current?.focus();
              }}
            />
          </>
        )}
      </div>

      <button
        type="button"
        data-toggle-show-formulas
        className={showFormulas ? "tool active" : "tool"}
        title={tr("Show formulas in cells (Ctrl+`)")}
        onClick={toggleShowFormulas}
        style={{ fontSize: 10.5, padding: "2px 6px", flex: "0 0 auto" }}
      >
        =fx
      </button>

      <button
        type="button"
        data-toggle-data-bars
        className={showDataBars ? "tool active" : "tool"}
        title={tr("Toggle inline percent and variance data-bars")}
        onClick={toggleShowDataBars}
        style={{ fontSize: 10.5, padding: "2px 6px", flex: "0 0 auto" }}
      >
        {tr("Bars")}
      </button>

      <button
        type="button"
        data-formula-freeze-toggle
        className={frozenColumnCount > 0 ? "tool active" : "tool"}
        title={
          frozenColumnCount > 0
            ? tr("Unfreeze leading columns")
            : tr("Freeze leading columns up to the selected column")
        }
        onClick={() => {
          if (frozenColumnCount > 0) {
            setFrozenColumnCount(0);
          } else {
            const visibleCols = sheet.columns.filter((c) => !c.hidden);
            const selIdx = column
              ? visibleCols.findIndex((c) => c.id === column.id)
              : 0;
            const target = Math.max(1, Math.min(selIdx >= 0 ? selIdx + 1 : 1, Math.max(1, visibleCols.length - 1)));
            setFrozenColumnCount(target);
          }
        }}
        style={{ fontSize: 10.5, padding: "2px 6px", flex: "0 0 auto" }}
      >
        {frozenColumnCount > 0 ? `${tr("Freeze")} (${frozenColumnCount})` : tr("Freeze")}
      </button>

      {activeFilterCount > 0 && (
        <button
          type="button"
          data-formula-clear-filter
          className="tool active"
          title={tr("Clear active column filters")}
          onClick={() => setFilter(undefined)}
          style={{ fontSize: 10.5, padding: "2px 6px", flex: "0 0 auto" }}
        >
          {tr("Clear Filter")} ({activeFilterCount})
        </button>
      )}

      <button
        type="button"
        data-toggle-sheet-summary
        className={summaryOpen ? "tool active" : "tool"}
        title={tr("Toggle Sheet Summary & Named Variables block ([Var]#)")}
        onClick={onToggleSummary}
        style={{ fontSize: 10.5, padding: "2px 7px", flex: "0 0 auto" }}
      >
        # {tr("Summary")}
        {summaryCount > 0 ? ` (${summaryCount})` : ""}
      </button>

      <button
        type="button"
        data-open-workbook-matrix
        className="tool"
        title={tr("Open Pivot Matrix, Bid Leveling & Goal-Seek studio")}
        onClick={() => openMatrix("pivot")}
        style={{ fontSize: 10.5, padding: "2px 7px", flex: "0 0 auto" }}
      >
        {tr("Pivot / Bids…")}
      </button>

      {hasPayAppSheet && (
        <>
          <button
            type="button"
            data-advance-pay-period
            className="tool"
            title={tr("Snapshot current Pay App as a locked tab and roll Previous + This Period forward")}
            onClick={() => {
              void conductor.dispatch("payApp.advancePeriod", {}).then((res) => {
                if (!res.ok) {
                  useNoticeStore.getState().show(res.error);
                } else {
                  const out = res.result as { snapshotSheetName?: string; nextPeriod?: number; error?: string };
                  useNoticeStore
                    .getState()
                    .show(
                      out.error ??
                        `Archived "${out.snapshotSheetName ?? "Pay App"}" and advanced to Pay Period #${out.nextPeriod ?? ""}.`,
                    );
                }
              });
            }}
            style={{ fontSize: 10.5, padding: "2px 7px", flex: "0 0 auto" }}
          >
            {tr("Close & Advance Pay Period")}
          </button>
          <button
            type="button"
            data-export-payapp-pdf
            className="tool"
            title={tr("Export AIA G702/G703 Pay Application as vector PDF")}
            onClick={() => useWorkbookMatrixModalStore.getState().requestPdfExport("payApp")}
            style={{ fontSize: 10.5, padding: "2px 7px", flex: "0 0 auto" }}
          >
            {tr("Pay App PDF…")}
          </button>
          <button
            type="button"
            data-export-payapp-record-sov
            className="tool"
            title={tr("Export proposed G702/G703 SOV handoff JSON for Amalgative Record certification")}
            onClick={() => useWorkbookMatrixModalStore.getState().requestRecordSovExport()}
            style={{ fontSize: 10.5, padding: "2px 7px", flex: "0 0 auto" }}
          >
            {tr("Record SOV…")}
          </button>
        </>
      )}

      {!sheet.scheduleEnabled && (
        <>
          <button
            type="button"
            data-export-workbook-xlsx
            className="tool"
            title={tr("Export all workbook tabs with live formulas and Sheet Summary fields to .xlsx")}
            onClick={() => useWorkbookMatrixModalStore.getState().requestWorkbookXlsxExport()}
            style={{ fontSize: 10.5, padding: "2px 7px", flex: "0 0 auto" }}
          >
            {tr("Workbook .xlsx")}
          </button>
          <button
            type="button"
            data-open-5d-dashboard
            className="tool"
            title={tr("Open live 5D Executive Dashboard for this workbook")}
            onClick={() => {
              const existing = sheet.dashboards?.[0];
              if (existing) {
                useDashboardViewStore.getState().open(existing.id);
                return;
              }
              const draft = workbook5dStarterDraft(sheet, (sheet.dashboards ?? []).map((d) => d.name));
              void conductor
                .dispatch("dashboard.create", {
                  name: draft.name,
                  columns: draft.columns,
                  widgets: draft.widgets,
                })
                .then((res) => {
                  if (res.ok) {
                    const out = res.result as { id?: string };
                    if (out.id) useDashboardViewStore.getState().open(out.id);
                  }
                });
            }}
            style={{ fontSize: 10.5, padding: "2px 7px", flex: "0 0 auto" }}
          >
            {tr("Dashboard")}
          </button>
          <button
            type="button"
            data-open-suite-sync
            className="tool"
            title={tr("Push or pull live 5D workbook tabs with Amalgative Server (/mcp)")}
            onClick={() => openMatrix("suiteSync")}
            style={{ fontSize: 10.5, padding: "2px 7px", flex: "0 0 auto" }}
          >
            {tr("Suite Sync…")}
          </button>
        </>
      )}

      <button
        type="button"
        data-open-goal-seek
        className="tool"
        title={tr("Solve a summary variable or input cell to hit a target total")}
        onClick={() => openMatrix("goalSeek")}
        style={{ fontSize: 10.5, padding: "2px 7px", flex: "0 0 auto" }}
      >
        {tr("Goal Seek…")}
      </button>
    </div>
  );
}
