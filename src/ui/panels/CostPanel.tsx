/**
 * §8.3's chart of accounts, and what the programme's money looks like through it.
 *
 * ⚠ Its own panel rather than a Settings section: §18.2.1's tree has no Cost
 * group, and adding one would invent a section the spec does not list. `panels.ts`
 * records the reasoning.
 *
 * ⚠ **The codes are WORKSPACE-level and the allocations are on the SHEET**, and
 * the panel says so — that split is the confusing part of §8.3, and a surface
 * showing both without naming which is which teaches the wrong model.
 *
 * ⚠⚠ Laid out for the rail's 220px floor, like `ResourcesPanel`: everything
 * stacks, and there is no two-column form.
 */

import { useMemo, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useCostCodeStore } from "../../state/costCodeStore";
import { COMMON_CURRENCIES, currencySymbol, missingExchangeRates } from "../../model/costSettings";
import { conductor } from "../../conductor/actions";
import { costReadersFor, currencyExposureSummary, rowCosts } from "../../engine/cost";
import { projectEarnedValue } from "../../engine/earnedValue";
import { evaluateBudgetRevision, evaluateChangeControl, exportChangeControlCsv } from "../../engine/changeControl";
import { classifyCostVariance, formatCostSummaryMarkdown, type CostVarianceCategory } from "../../model/panelSummaries";
import { findSystemColumn } from "../../model";
import { rowLabel } from "../../model/rowLabel";
import { SovSection } from "./SovSection";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { allocationProblem, rollUpByCostCode } from "../../model/costCode";
import type { RowId } from "../../model/ids";
import { specRef } from "../../specRef";
import { useT } from "../../i18n";
import { useNoticeStore } from "../../state/noticeStore";

export function CostPanel() {
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const pool = useResourcePoolStore((s) => s.pool);
  const codes = useCostCodeStore((s) => s.codes);
  const { tr, bcp47 } = useT();

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState<string>("");
  const [addCodeId, setAddCodeId] = useState<string>("");
  const [fxCurrency, setFxCurrency] = useState<string>("EUR");
  const [fxRate, setFxRate] = useState<string>("");
  const [fxFrom, setFxFrom] = useState<string>("");
  const [varianceFilter, setVarianceFilter] = useState<"all" | "over" | "under" | "unbudgeted">("all");

  const baseCurrency = sheet.cost?.baseCurrency ?? "USD";
  const exchangeRates = sheet.cost?.exchangeRates ?? [];
  const usedCurrencies = new Set<string>();
  for (const res of pool) {
    for (const rate of res.rates) {
      if (rate.currency) usedCurrencies.add(rate.currency);
    }
  }
  for (const col of sheet.columns) {
    if (col.type === "currency" && typeof col.options.currency === "string" && col.options.currency.trim()) {
      usedCurrencies.add(col.options.currency.trim().toUpperCase());
    }
  }
  const asOfDate = sheet.schedule.dataDate ?? sheet.schedule.projectStart ?? "";
  const missingRates = missingExchangeRates(
    baseCurrency,
    exchangeRates,
    usedCurrencies,
    asOfDate,
  );
  const currencyChoices = (COMMON_CURRENCIES as readonly string[]).includes(baseCurrency)
    ? [...COMMON_CURRENCIES]
    : [baseCurrency, ...COMMON_CURRENCIES];
  const foreignChoices = COMMON_CURRENCIES.filter((c) => c !== baseCurrency);
  const effectiveFxCurrency = fxCurrency === baseCurrency ? (foreignChoices[0] ?? "EUR") : fxCurrency;
  const parsedFxRate = Number(fxRate);
  const canSetFx = fxRate.trim() !== "" && Number.isFinite(parsedFxRate) && parsedFxRate > 0;
  const changeSummary = evaluateChangeControl(sheets, baseCurrency, exchangeRates, asOfDate);
  const evProject = derived && sheet.costingEnabled
    ? projectEarnedValue(sheet, sheet.cost?.eacFormula ?? "cpi")
    : null;
  const originalBac = evProject ? (evProject.project.bac ?? 0) : 0;
  const budgetRevision = evaluateBudgetRevision(originalBac, changeSummary);

  const exportChangeCsv = () => {
    const csv = exportChangeControlCsv(changeSummary, sheet.costingEnabled ? originalBac : undefined);
    void saveArtifact({
      defaultName: "change-control-summary.csv",
      data: csv,
      mime: "text/csv;charset=utf-8",
      format: ARTIFACT_FORMATS.csv,
      title: "Export Change Control summary CSV",
    });
  };

  const exportCostSummary = async (fmt: "csv" | "xlsx") => {
    const stem = (sheet.name || "cost-summary").replace(/[^\w-]+/g, "_") || "cost-summary";
    const r = await conductor.dispatch(
      fmt === "csv" ? "cost.exportSummaryCsv" : "cost.exportSummaryXlsx",
      { unit: "month" },
    );
    const res = (r.ok ? r.result : { error: r.error }) as { csv?: string; xlsxBase64?: string; error?: string };
    if (fmt === "csv" && res.csv) {
      await saveArtifact({
        defaultName: `${stem}-cost-summary.csv`,
        data: res.csv,
        mime: "text/csv;charset=utf-8",
        format: ARTIFACT_FORMATS.csv,
        title: "Export cost summary CSV",
      });
      useNoticeStore.getState().show(`Saved ${stem}-cost-summary.csv`);
      return;
    }
    if (fmt === "xlsx" && res.xlsxBase64) {
      const bin = atob(res.xlsxBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await saveArtifact({
        defaultName: `${stem}-cost-summary.xlsx`,
        data: bytes,
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        format: ARTIFACT_FORMATS.xlsx,
        title: "Export cost summary XLSX",
      });
      useNoticeStore.getState().show(`Saved ${stem}-cost-summary.xlsx`);
      return;
    }
    useNoticeStore.getState().show(res.error ?? "Cost summary export failed.", { tone: "refusal", undoAfter: null });
  };

  const selectedRowId = selection.rowId ? String(selection.rowId) : null;
  const selectedRow = sheet.rows.find((r) => String(r.id) === selectedRowId);
  const rowNumber = selectedRow ? sheet.rows.indexOf(selectedRow) + 1 : null;

  const costs =
    derived && sheet.costingEnabled
      ? rowCosts(derived, sheet.assignments, pool, costReadersFor(sheet))
      : [];
  const exposure = currencyExposureSummary(sheet, derived, pool);
  const { totals, uncoded, unknownCode } = rollUpByCostCode(costs, sheet.costAllocations, codes);

  const varianceRows = useMemo(() => {
    if (!sheet.costingEnabled) return [] as { rowId: string; rowLabel: string; planned: number; actual: number; variance: number; category: CostVarianceCategory }[];
    const parentIds = new Set(sheet.rows.map((r) => r.parentId).filter((p): p is NonNullable<typeof p> => Boolean(p)).map(String));
    const plannedMap = new Map(costs.map((c) => [c.rowId, c.total]));
    const evMap = new Map((evProject?.rows ?? []).map((r) => [r.rowId, r]));
    const actualCol = findSystemColumn(sheet.columns, "actualCost");
    return sheet.rows
      .filter((r) => !parentIds.has(String(r.id)))
      .map((r) => {
        const id = String(r.id);
        const evRow = evMap.get(id);
        const rawActual = actualCol ? r.cells[actualCol.id] : null;
        const parsedActual = typeof rawActual === "number" ? rawActual : typeof rawActual === "string" && rawActual.trim() ? Number(rawActual) : 0;
        const actual = evRow?.ac ?? (Number.isFinite(parsedActual) ? parsedActual : 0);
        const planned = evRow?.bac ?? plannedMap.get(id) ?? 0;
        const variance = actual - planned;
        return {
          rowId: id,
          rowLabel: rowLabel(sheet.rows, sheet.columns, id),
          planned,
          actual,
          variance,
          category: classifyCostVariance(planned, actual),
        };
      });
  }, [sheet.costingEnabled, sheet.rows, sheet.columns, costs, evProject]);

  const filteredVarianceRows = useMemo(() => {
    const matching =
      varianceFilter === "all"
        ? varianceRows.filter((r) => r.planned > 0 || r.actual > 0)
        : varianceRows.filter((r) => r.category === varianceFilter);
    return [...matching].sort((a, b) => Math.abs(b.variance) - Math.abs(a.variance)).slice(0, 10);
  }, [varianceRows, varianceFilter]);

  const copyCostSummaryMd = async () => {
    const plannedTotal = costs.reduce((s, c) => s + c.total, 0);
    const md = formatCostSummaryMarkdown({
      sheetName: sheet.name,
      baseCurrency,
      asOf: asOfDate || "—",
      plannedTotal,
      revisedBac: budgetRevision.revisedBac,
      ev: evProject?.project.ev ?? null,
      ac: evProject?.project.ac ?? null,
      cpi: evProject?.project.cpi ?? null,
      rows: filteredVarianceRows,
    });
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(md);
      useNoticeStore.getState().show(`Copied cost summary Markdown (${filteredVarianceRows.length} rows).`);
    } catch {
      useNoticeStore.getState().show("Could not access system clipboard — try Export CSV instead.", { tone: "refusal", undoAfter: null });
    }
  };

  const split = selectedRowId ? (sheet.costAllocations[selectedRowId] ?? []) : [];
  const problem = allocationProblem(split);

  const money = (v: number) => `${currencySymbol(baseCurrency)}${v.toLocaleString(bcp47, { maximumFractionDigits: 0 })}`;
  /** Indent by depth, so a chart of accounts reads as a tree in a narrow rail. */
  const depthOf = (id: string): number => {
    let d = 0;
    let cur = codes.find((c) => c.id === id)?.parentId ?? null;
    while (cur && d < 12) {
      d++;
      cur = codes.find((c) => c.id === cur)?.parentId ?? null;
    }
    return d;
  };

  /**
   * ⚠ Set a share without normalising the rest. §8.3's splits are reported when
   * they do not total 100, never scaled — a chart of accounts that always
   * balances and is sometimes wrong is the worst combination available.
   *
   * ⚠ A non-numeric or negative entry leaves the split untouched rather than
   * writing NaN, which would make the row's whole cost vanish from every code.
   */
  const setShare = (codeId: string, raw: string) => {
    if (!selectedRowId) return;
    const share = Number(raw);
    if (!Number.isFinite(share) || share < 0 || share > 100) return;
    useSheetStore
      .getState()
      .setCostAllocation(
        selectedRowId as RowId,
        split.map((a) => (a.codeId === codeId ? { ...a, share } : a)),
      );
  };

  /**
   * ⚠ A second code arrives at whatever is UNALLOCATED, or 0 when the row is
   * already fully coded — never at 100, which would silently over-allocate every
   * row somebody split.
   */
  const addToSplit = () => {
    if (!selectedRowId || !addCodeId) return;
    const used = split.reduce((sum, a) => sum + a.share, 0);
    useSheetStore
      .getState()
      .setCostAllocation(selectedRowId as RowId, [
        ...split,
        { codeId: addCodeId, share: Math.max(0, 100 - used) },
      ]);
    setAddCodeId("");
  };

  const add = () => {
    if (!code.trim()) return;
    useCostCodeStore.getState().add(code, name, parentId || null);
    setCode("");
    setName("");
  };

  /** Code this row entirely to one code — the simple case §8.3 leads with. */
  const allocateAll = (codeId: string) => {
    if (!selectedRowId) return;
    useSheetStore.getState().setCostAllocation(selectedRowId as RowId, [{ codeId, share: 100 }]);
  };

  return (
    <div className="rail-panel-body">
      {!sheet.costingEnabled && (
        <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.5 }}>
          Costing is off for this project{specRef("§8.1")}. Codes can still be authored —
          they are a workspace standard — but nothing will total until it is switched on in
          the Resources panel.
        </div>
      )}

      {/* Programme currencies & exchange rates. */}
      <div className="rail-card" style={{ gap: 6 }}>
        <div className="rail-card-head" style={{ fontSize: 11, color: "var(--text-dim)" }}>
          Currencies · on this sheet
        </div>
        <label style={{ display: "block", fontSize: 10, color: "var(--text-dim)", marginBottom: 2 }}>
          Base currency
        </label>
        <select
          aria-label="Base currency"
          value={baseCurrency}
          onChange={(e) => void conductor.dispatch("cost.setBaseCurrency", { currency: e.target.value })}
          style={{ ...field, marginBottom: 6 }}
        >
          {currencyChoices.map((c) => (
            <option key={c} value={c}>
              {c} ({currencySymbol(c).trim()})
            </option>
          ))}
        </select>

        {missingRates.length > 0 && (
          <div
            role="status"
            style={{
              fontSize: 10,
              color: "var(--warn, #d97706)",
              marginBottom: 6,
              lineHeight: 1.45,
            }}
          >
            Missing exchange rate for {missingRates.join(", ")} into {baseCurrency}
            {asOfDate ? ` as of ${asOfDate}` : ""}.
          </div>
        )}

        {exchangeRates.map((r) => (
          <div
            key={`${r.currency}:${r.effectiveFrom ?? ""}`}
            style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 3, fontSize: 10 }}
          >
            <span style={{ color: "var(--text)" }}>
              1 {r.currency} = {r.rateToBase} {baseCurrency}
              <span style={{ color: "var(--text-dim)" }}>
                {r.effectiveFrom ? ` from ${r.effectiveFrom}` : " (always)"}
              </span>
            </span>
            <span style={{ flex: 1 }} />
            <button
              type="button"
              aria-label={`Remove exchange rate for ${r.currency}${r.effectiveFrom ? ` from ${r.effectiveFrom}` : ""}`}
              onClick={() =>
                void conductor.dispatch("cost.removeExchangeRate", {
                  currency: r.currency,
                  effectiveFrom: r.effectiveFrom ?? null,
                })
              }
              style={ghost}
            >
              ✕
            </button>
          </div>
        ))}

        <select
          aria-label="Exchange rate currency"
          value={effectiveFxCurrency}
          onChange={(e) => setFxCurrency(e.target.value)}
          style={{ ...field, marginTop: 4, marginBottom: 4 }}
        >
          {foreignChoices.map((c) => (
            <option key={c} value={c}>
              {c} → {baseCurrency}
            </option>
          ))}
        </select>
        <input
          aria-label="Exchange rate to base"
          value={fxRate}
          inputMode="decimal"
          placeholder={`1 ${effectiveFxCurrency} in ${baseCurrency} (e.g. 1.08)`}
          onChange={(e) => setFxRate(e.target.value)}
          style={{ ...field, marginBottom: 4 }}
        />
        <input
          aria-label="Exchange rate effective date"
          value={fxFrom}
          placeholder="Effective from (YYYY-MM-DD, blank = always)"
          onChange={(e) => setFxFrom(e.target.value)}
          style={{ ...field, marginBottom: 4 }}
        />
        <button
          type="button"
          disabled={!canSetFx}
          title={canSetFx ? undefined : "Enter a positive exchange rate first"}
          onClick={() => {
            if (!canSetFx) return;
            void conductor.dispatch("cost.setExchangeRate", {
              currency: effectiveFxCurrency,
              rateToBase: parsedFxRate,
              effectiveFrom: fxFrom.trim() || null,
            });
            setFxRate("");
            setFxFrom("");
          }}
          style={{ ...field, cursor: canSetFx ? "pointer" : "default", opacity: canSetFx ? 1 : 0.5 }}
        >
          Set rate
        </button>
      </div>

      {sheet.costingEnabled && exposure.length > 0 && (
        <div className="rail-card" data-currency-exposure style={{ gap: 4 }}>
          <div className="rail-card-head" style={{ fontSize: 11, color: "var(--text-dim)" }}>
            Currency exposure
          </div>
          {exposure.map((e) => (
            <div
              key={e.currency}
              style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 6, fontSize: 11 }}
            >
              <span style={{ color: "var(--text)", fontWeight: 500 }}>
                {e.currency} · {currencySymbol(e.currency)}
                {Math.round(e.totalNative).toLocaleString(bcp47)}
              </span>
              <span style={{ color: e.missingRateCount > 0 ? "var(--warn, #d97706)" : "var(--text-dim)", fontSize: 10 }}>
                {e.missingRateCount > 0
                  ? `${e.missingRateCount} missing FX`
                  : e.currency === baseCurrency
                    ? `${e.rowCount} row${e.rowCount === 1 ? "" : "s"}`
                    : `${currencySymbol(baseCurrency)}${Math.round(e.convertedToBase ?? 0).toLocaleString(bcp47)}`}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* The chart of accounts. */}
      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)", display: "flex", gap: 4, flexWrap: "wrap" }}>
        <button
          type="button"
          data-cost-export-csv
          onClick={() => void exportCostSummary("csv")}
          style={{ ...field, flex: 1, cursor: "pointer" }}
        >
          {tr("CSV…")}
        </button>
        <button
          type="button"
          data-cost-export-xlsx
          onClick={() => void exportCostSummary("xlsx")}
          style={{ ...field, flex: 1, cursor: "pointer" }}
        >
          {tr("XLSX…")}
        </button>
        <button
          type="button"
          data-cost-copy-md
          onClick={() => void copyCostSummaryMd()}
          style={{ ...field, flex: "1 1 100%", cursor: "pointer" }}
        >
          {tr("Copy summary (MD)")}
        </button>
      </div>
      {sheet.costingEnabled && (
        <div className="rail-card" data-cost-variance-card style={{ gap: 6 }}>
          <div className="rail-card-head" style={{ fontSize: 11, color: "var(--text-dim)" }}>
            {tr("Budget vs. Actual")}
          </div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {([
              ["all", "All"],
              ["over", "Over budget"],
              ["under", "Under budget"],
              ["unbudgeted", "Unbudgeted"],
            ] as const).map(([key, label]) => {
              const active = varianceFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  data-cost-variance-filter={key}
                  aria-pressed={active}
                  onClick={() => setVarianceFilter(key)}
                  style={{
                    ...ghost,
                    borderColor: active ? "var(--accent)" : "var(--border)",
                    color: active ? "var(--accent)" : "var(--text-dim)",
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {tr(label)}
                </button>
              );
            })}
          </div>
          {filteredVarianceRows.length === 0 ? (
            <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{tr("No matching cost rows.")}</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {filteredVarianceRows.map((vr) => (
                <button
                  key={vr.rowId}
                  type="button"
                  data-cost-variance-row={vr.rowId}
                  onClick={() => useSheetStore.getState().select(vr.rowId as RowId, sheet.columns[0]?.id ?? null)}
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                    gap: 6,
                    width: "100%",
                    textAlign: "left",
                    background: "transparent",
                    border: "1px solid var(--border)",
                    borderRadius: 3,
                    padding: "3px 6px",
                    fontSize: 10,
                    color: "var(--text)",
                    cursor: "pointer",
                  }}
                  title={tr("Jump to this task in the grid")}
                >
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {vr.rowLabel}
                  </span>
                  <span
                    style={{
                      color: vr.variance > 0 ? "var(--danger)" : vr.variance < 0 ? "var(--accent)" : "var(--text-dim)",
                      fontWeight: 600,
                      flexShrink: 0,
                    }}
                  >
                    {vr.variance > 0 ? `+${money(vr.variance)}` : money(vr.variance)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
          COST CODES · SHARED ACROSS THE WORKSPACE
        </div>
        <input value={code} placeholder="Code, e.g. 01.100" onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") add(); }} style={{ ...field, marginBottom: 4 }} />
        <input value={name} placeholder="Name…" onChange={(e) => setName(e.target.value)}
          style={{ ...field, marginBottom: 4 }} />
        <select aria-label="Parent code" value={parentId} onChange={(e) => setParentId(e.target.value)} style={{ ...field, marginBottom: 4 }}>
          <option value="">No parent (top level)</option>
          {codes.map((c) => (
            <option key={c.id} value={c.id}>{c.code}{c.name ? ` — ${c.name}` : ""}</option>
          ))}
        </select>
        {/* ⚠ Greyed until a code is typed: `add` refuses a blank code, and an enabled button that
            does nothing when pressed was found driving every panel before 0.6.4. */}
        <button onClick={add} disabled={!code.trim()} title={code.trim() ? undefined : "Type a code first, e.g. 01.100"}
          style={{ ...field, cursor: code.trim() ? "pointer" : "default", opacity: code.trim() ? 1 : 0.5 }}>Add code</button>
      </div>

      {codes.length === 0 ? (
        <Note>
          No codes yet. Nothing is shipped seeded — there is no chart of accounts we could
          guess at, and the chart of accounts is a firm's own standard{specRef("§8.3")}.
        </Note>
      ) : (
        totals.map((t) => (
          <div key={t.codeId} style={{ padding: "6px 12px", borderBottom: "1px solid var(--border)" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 6, paddingLeft: depthOf(t.codeId) * 10 }}>
              <span style={{ color: "var(--text)" }}>{t.code}</span>
              <span style={{ color: "var(--text-dim)", fontSize: 10 }}>{t.name}</span>
              <span style={{ flex: 1 }} />
              {/* ⚠ The ROLLED total is the headline — a chart of accounts is read
                  at its headings. `own` is shown only where it differs, so a leaf
                  does not print the same number twice. */}
              <span style={{ color: "var(--text)" }}>{money(t.rolled)}</span>
            </div>
            {t.own !== t.rolled && t.own !== 0 && (
              <div style={{ paddingLeft: depthOf(t.codeId) * 10 + 4, color: "var(--text-dim)", fontSize: 10 }}>
                {money(t.own)} directly
              </div>
            )}
            <div style={{ display: "flex", gap: 4, marginTop: 3, paddingLeft: depthOf(t.codeId) * 10 }}>
              {selectedRowId && (
                <button onClick={() => allocateAll(t.codeId)} style={ghost}>
                  Code row {rowNumber} here
                </button>
              )}
              <button onClick={() => useCostCodeStore.getState().remove(t.codeId)}
                title="Remove from the workspace. Children move up to this code's parent; rows already coded to it read as “unknown”."
                style={ghost}>✕</button>
            </div>
          </div>
        ))
      )}

      {/* ⚠⚠ Money with nowhere to go, stated rather than folded into a code. */}
      {(uncoded > 0 || unknownCode > 0) && (
        <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
          {uncoded > 0 && (
            <div style={{ display: "flex", gap: 6 }}>
              <span style={{ color: "var(--danger)" }}>Uncoded</span>
              <span style={{ flex: 1 }} />
              <span style={{ color: "var(--text)" }}>{money(uncoded)}</span>
            </div>
          )}
          {unknownCode > 0 && (
            <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
              <span style={{ color: "var(--danger)" }}>Unknown code</span>
              <span style={{ flex: 1 }} />
              <span style={{ color: "var(--text)" }}>{money(unknownCode)}</span>
            </div>
          )}
          <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
            ⚠ Not folded into any code. The code tree is a chart of accounts{specRef("§8.3")},
            and giving unclassified money a home is how a cost report balances while being
            wrong.
          </div>
        </div>
      )}

      {/* This row's split. */}
      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
          {selectedRow ? `ROW ${rowNumber}'S SPLIT · ON THIS SHEET` : "NO ROW SELECTED"}
        </div>
        {split.length === 0 ? (
          <Note>Not coded.</Note>
        ) : (
          split.map((a) => (
            <div key={a.codeId} style={{ display: "flex", gap: 6, marginBottom: 2 }}>
              <span style={{ color: "var(--text)" }}>
                {codes.find((c) => c.id === a.codeId)?.code ?? "Unknown code"}
              </span>
              {/* ⚠ Editable in place. §8.3's "a row may split its cost across
                  several" is unusable if every share is fixed at 100. */}
              <input
                value={String(a.share)}
                inputMode="decimal"
                aria-label={`share for ${codes.find((c) => c.id === a.codeId)?.code ?? "unknown code"}`}
                onChange={(e) => setShare(a.codeId, e.target.value)}
                style={{ ...field, width: 48, fontSize: 10, padding: "1px 3px" }}
              />
              <span style={{ color: "var(--text-dim)", fontSize: 10 }}>%</span>
              <span style={{ flex: 1 }} />
              <button
                onClick={() =>
                  useSheetStore.getState().setCostAllocation(
                    selectedRowId as RowId,
                    split.filter((x) => x.codeId !== a.codeId),
                  )
                }
                style={ghost}
              >
                ✕
              </button>
            </div>
          ))
        )}
        {/* Add another code to this row's split — §8.3's "several". */}
        {selectedRowId && codes.length > 0 && (
          <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
            <select aria-label="Add a cost code to this row"
              value={addCodeId}
              onChange={(e) => setAddCodeId(e.target.value)}
              style={{ ...field, fontSize: 10 }}
            >
              <option value="">Add a code…</option>
              {codes
                .filter((c) => !split.some((a) => a.codeId === c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}
                  </option>
                ))}
            </select>
            <button onClick={addToSplit} disabled={!addCodeId} style={ghost}>
              +
            </button>
          </div>
        )}
        {/* ⚠ Reported, never corrected — §8.3's shares are not normalised. */}
        {problem && (
          <div style={{ color: "var(--danger)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
            ⚠ {problem}
          </div>
        )}
      </div>

      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
          CHANGE CONTROL · PROJECT SHEETS
        </div>
        {changeSummary.sheetCount === 0 ? (
          <>
            <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 6, lineHeight: 1.45 }}>
              Track budget deltas, commitments, and actuals on a sibling Change Control sheet.
            </div>
            <button
              type="button"
              onClick={() => void conductor.dispatch("project.addChangeSheet", {})}
              style={{ ...field, cursor: "pointer" }}
            >
              Create Change Control sheet
            </button>
          </>
        ) : (
          <div style={{ fontSize: 11, lineHeight: 1.6 }}>
            {sheet.costingEnabled && (
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--text-dim)" }}>Original budget (BAC)</span>
                <span style={{ color: "var(--text)" }}>{money(budgetRevision.originalBac)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--text-dim)" }}>Approved budget delta</span>
              <span style={{ color: "var(--text)" }}>{money(changeSummary.approvedBudgetDelta)}</span>
            </div>
            {sheet.costingEnabled && (
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}>
                <span style={{ color: "var(--text-dim)" }}>Revised budget (BAC)</span>
                <span style={{ color: "var(--text)" }}>{money(budgetRevision.revisedBac)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--text-dim)" }}>Pending changes</span>
              <span style={{ color: "var(--text)" }}>{money(changeSummary.pendingBudgetDelta)}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--text-dim)" }}>Committed</span>
              <span style={{ color: "var(--text)" }}>{money(changeSummary.committedTotal)}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--text-dim)" }}>Actual</span>
              <span style={{ color: "var(--text)" }}>{money(changeSummary.actualTotal)}</span>
            </div>
            {changeSummary.byCostCode.length > 0 && (
              <div style={{ marginTop: 6, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 2 }}>
                  BY COST CODE
                </div>
                {changeSummary.byCostCode.map((c) => (
                  <div key={c.costCode} style={{ display: "flex", justifyContent: "space-between", fontSize: 10 }}>
                    <span style={{ color: "var(--text)" }}>{c.costCode}</span>
                    <span style={{ color: "var(--text-dim)" }}>
                      {money(c.approvedBudgetDelta)} · {money(c.committedTotal)} · {money(c.actualTotal)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {changeSummary.missingRates.length > 0 && (
              <div style={{ fontSize: 10, color: "var(--warn, #d97706)", marginTop: 4 }}>
                Missing exchange rate for {changeSummary.missingRates.join(", ")} in Change Control lines.
              </div>
            )}
            <div style={{ display: "flex", gap: 4, marginTop: 6 }}>
              <button
                type="button"
                onClick={() => void conductor.dispatch("project.addChangeSheet", {})}
                style={{ ...field, flex: 1, cursor: "pointer" }}
              >
                Add Change Control sheet
              </button>
              <button
                type="button"
                onClick={exportChangeCsv}
                style={{ ...field, width: "auto", padding: "3px 8px", cursor: "pointer" }}
              >
                Export CSV
              </button>
            </div>
          </div>
        )}
      </div>

      <SovSection
        sheet={sheet}
        sheets={sheets}
        codes={codes}
        baseCurrency={baseCurrency}
        exchangeRates={exchangeRates}
        asOfDate={asOfDate}
        fieldStyle={field}
        ghostStyle={ghost}
      />
    </div>
  );
}

const field: React.CSSProperties = {
  width: "100%",
  minWidth: 0,
  boxSizing: "border-box",
  backgroundColor: "var(--bg-app)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "4px 7px",
};

const ghost: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text-dim)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 10,
  padding: "1px 5px",
};

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: "8px 12px", fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
      {children}
    </div>
  );
}
