/**
 * §8.8 Schedule of Values & Payment Applications rail section for CostPanel.
 * Stacked layout designed for the 220px activity rail floor.
 */

import { useRef, useState } from "react";
import { Select } from "../../common/Select";
import { conductor } from "../../conductor/actions";
import { evaluateProjectSov } from "../../engine/scheduleOfValues";
import { useSheetStore } from "../../store/sheetStore";
import type { RowId } from "../../model";
import { useT } from "../../i18n";
import { currencySymbol, type ExchangeRate } from "../../model/costSettings";
import type { CostCode } from "../../model/costCode";
import type { SovDirection, SovExportLayout } from "../../model/sov";
import type { Sheet } from "../../model/sheet";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { SovProgressProposal } from "./SovProgressProposal";
import type { SovProgressProposalResult } from "./sovProgressProposalModel";

function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function localTodayDate(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function SovSection({
  sheet,
  sheets,
  codes,
  baseCurrency,
  exchangeRates,
  asOfDate,
  fieldStyle,
  ghostStyle,
}: {
  sheet: Sheet;
  sheets: readonly Sheet[];
  codes: readonly CostCode[];
  baseCurrency: string;
  exchangeRates: readonly ExchangeRate[];
  asOfDate: string;
  fieldStyle: React.CSSProperties;
  ghostStyle: React.CSSProperties;
}) {
  const { tr } = useT();
  const effectiveAsOf = asOfDate || localTodayDate();
  const portfolio = evaluateProjectSov(sheets, codes, baseCurrency, exchangeRates, effectiveAsOf);
  const focused =
    portfolio.sheets.find((s) => s.sheetId === String(sheet.id)) ??
    portfolio.sheets[0] ??
    null;

  const [newSubParty, setNewSubParty] = useState("");
  const [lineSearch, setLineSearch] = useState("");
  const [lineFilter, setLineFilter] = useState<"all" | "overbilled" | "variance">("all");
  const [periodLabel, setPeriodLabel] = useState("");
  const [periodEnd, setPeriodEnd] = useState(() => effectiveAsOf);
  const [certifiedBy, setCertifiedBy] = useState("Contract Administrator");
  const [certStatus, setCertStatus] = useState<"certified" | "disputed">("certified");
  const [paymentNoticeDate, setPaymentNoticeDate] = useState(() => effectiveAsOf);
  const [payLessNoticeDate, setPayLessNoticeDate] = useState("");
  const [payLessReason, setPayLessReason] = useState("");
  const [advancePeriod, setAdvancePeriod] = useState(true);
  const [layout, setLayout] = useState<SovExportLayout>("us-continuation");
  const [proposal, setProposal] = useState<SovProgressProposalResult | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const redline5dInputRef = useRef<HTMLInputElement>(null);

  const handleRedline5dFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const isXlsx = /\.xlsx$/i.test(file.name);
    let params: Record<string, unknown> = {
      fileName: file.name,
      ...(focused ? { sheetId: focused.sheetId } : {}),
    };
    if (isXlsx) {
      const buf = new Uint8Array(await file.arrayBuffer());
      let bin = "";
      const CHUNK = 0x8000;
      for (let i = 0; i < buf.length; i += CHUNK) {
        bin += String.fromCharCode(...buf.subarray(i, i + CHUNK));
      }
      params = { ...params, base64: btoa(bin) };
    } else {
      params = { ...params, payload: await file.text() };
    }
    const res = await conductor.dispatch("interop.importRedline5dSov", params);
    const out = (res.ok ? res.result : { error: res.error }) as {
      error?: string;
      imported?: number;
      updated?: number;
      sheetName?: string;
    };
    if (out.error) {
      setStatusNote(out.error);
      return;
    }
    setStatusNote(
      `Imported ${out.imported ?? 0} new / ${out.updated ?? 0} updated 5D SOV lines into “${out.sheetName ?? "Schedule of Values"}”.`,
    );
  };

  const moneyBase = (v: number) =>
    `${currencySymbol(portfolio.baseCurrency)}${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const moneySheet = (cur: string, v: number) =>
    `${currencySymbol(cur)}${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

  const createSov = async (direction: SovDirection) => {
    const counterparty = direction === "incoming" ? newSubParty.trim() : "";
    const res = await conductor.dispatch("project.addSovSheet", {
      direction,
      ...(counterparty ? { counterparty } : {}),
    });
    if (res.ok) {
      if (direction === "incoming") setNewSubParty("");
      setStatusNote(
        direction === "incoming" ? "Created Subcontract Claim In SOV sheet." : "Created Owner Claim Out SOV sheet.",
      );
    } else {
      setStatusNote(res.error);
    }
  };

  const proposeProgress = async () => {
    if (!focused) return;
    const res = await conductor.dispatch(
      "sov.proposeFromProgress",
      { sheetId: focused.sheetId, apply: false },
      { consent: "proposal" },
    );
    if (res.ok) {
      setProposal(res.result as SovProgressProposalResult);
      setStatusNote(null);
    } else {
      setStatusNote(res.error);
    }
  };

  const submitApplication = async () => {
    if (!focused) return;
    const nextNum = focused.applications.reduce((m, a) => Math.max(m, a.number), 0) + 1;
    const label = periodLabel.trim() || `Application #${nextNum}`;
    const res = await conductor.dispatch("sov.submitApplication", {
      sheetId: focused.sheetId,
      periodLabel: label,
      periodEnd: periodEnd || effectiveAsOf,
      status: "submitted",
      at: effectiveAsOf,
    });
    if (res.ok) {
      setPeriodLabel("");
      setStatusNote(`Submitted ${label}.`);
    } else {
      setStatusNote(res.error);
    }
  };

  const latestApp = focused?.applications[focused.applications.length - 1] ?? null;

  const certifyLatest = async () => {
    if (!focused || !latestApp) return;
    const res = await conductor.dispatch("sov.certifyApplication", {
      sheetId: focused.sheetId,
      applicationId: String(latestApp.id),
      status: certStatus,
      certifiedBy: certifiedBy.trim() || "Contract Administrator",
      at: effectiveAsOf,
      paymentNoticeDate: paymentNoticeDate.trim() || null,
      payLessNoticeDate: payLessNoticeDate.trim() || null,
      payLessReason: payLessReason.trim() || undefined,
      advancePeriod: certStatus === "certified" && advancePeriod,
    });
    if (res.ok) {
      setStatusNote(`Application #${latestApp.number} marked ${certStatus}.`);
    } else {
      setStatusNote(res.error);
    }
  };

  const releaseStep = async (stepId: string) => {
    if (!focused) return;
    const res = await conductor.dispatch("sov.releaseRetention", {
      sheetId: focused.sheetId,
      stepId,
      at: effectiveAsOf,
    });
    if (res.ok) {
      setStatusNote("Retention milestone released.");
    } else {
      setStatusNote(res.error);
    }
  };

  const runExport = async (format: "csv" | "xlsx" | "json" | "pdf") => {
    if (!focused) return;
    const res = await conductor.dispatch("sov.export", {
      sheetId: focused.sheetId,
      ...(latestApp ? { applicationId: String(latestApp.id) } : {}),
      layout,
      format,
      now: Date.now(),
    });
    if (!res.ok) {
      setStatusNote(res.error);
      return;
    }
    const payload = res.result as {
      filename: string;
      mime: string;
      artifact: "csv" | "xlsx" | "json" | "pdf";
      text?: string;
      base64?: string;
    };
    const written = await saveArtifact({
      defaultName: payload.filename,
      data: payload.base64 ? decodeBase64Bytes(payload.base64) : (payload.text ?? ""),
      mime: payload.mime,
      format: ARTIFACT_FORMATS[payload.artifact],
      title: `Export ${payload.filename}`,
    });
    if (written) setStatusNote(`Saved ${payload.filename}.`);
  };

  return (
    <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
      <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
        SCHEDULE OF VALUES · PAY APPS
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 8 }}>
        <button
          type="button"
          onClick={() => void createSov("outgoing")}
          style={{ ...fieldStyle, cursor: "pointer" }}
        >
          New Owner SOV (Claim out)
        </button>
        <button
          type="button"
          data-testid="import-redline-5d-sov"
          onClick={() => redline5dInputRef.current?.click()}
          style={{ ...fieldStyle, cursor: "pointer" }}
        >
          {tr("Import Redline 5D SOV…")}
        </button>
        <button
          type="button"
          data-testid="open-bid-leveling-matrix"
          onClick={() => void conductor.dispatch("spreadsheet.openMatrix", { tab: "bidLeveling" })}
          style={{ ...fieldStyle, cursor: "pointer" }}
        >
          {tr("Bid Leveling")} / {tr("Pivot Matrix")}…
        </button>
        <input
          ref={redline5dInputRef}
          type="file"
          accept=".json,.csv,.xlsx,application/json,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          hidden
          aria-label="Choose Redline 5D SOV JSON, CSV, or XLSX file"
          onChange={(e) => {
            void handleRedline5dFile(e.target.files);
            e.target.value = "";
          }}
        />
        <div style={{ display: "flex", gap: 4 }}>
          <input
            aria-label="Subcontractor name"
            value={newSubParty}
            placeholder="Subcontractor name…"
            onChange={(e) => setNewSubParty(e.target.value)}
            style={{ ...fieldStyle, flex: 1 }}
          />
          <button
            type="button"
            onClick={() => void createSov("incoming")}
            style={{ ...fieldStyle, width: "auto", padding: "3px 7px", cursor: "pointer" }}
          >
            + Sub SOV
          </button>
        </div>
      </div>

      {portfolio.sheetCount === 0 ? (
        <div style={{ fontSize: 10, color: "var(--text-dim)", lineHeight: 1.45 }}>
          Create an outgoing Owner SOV or incoming Subcontract SOV to track billing lines, stored materials, certification, and retention releases.
        </div>
      ) : (
        <div style={{ fontSize: 11, lineHeight: 1.55 }}>
          <div style={{ paddingBottom: 6, marginBottom: 6, borderBottom: "1px solid var(--border)" }}>
            <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 3 }}>
              PORTFOLIO ({portfolio.baseCurrency})
            </div>
            <RowStat label="Owner claim out sum" value={moneyBase(portfolio.outgoing.revisedContractSum)} />
            <RowStat label="Owner certified" value={moneyBase(portfolio.outgoing.certifiedTotal)} />
            <RowStat label="Subcontract sums" value={moneyBase(portfolio.incoming.revisedContractSum)} />
            <RowStat label="Subcontract certified actuals" value={moneyBase(portfolio.subcontractActualsRecognized)} />
            <RowStat label="Net spread" value={moneyBase(portfolio.netSpread)} strong />
          </div>

          {portfolio.missingRates.length > 0 && (
            <div style={{ fontSize: 10, color: "var(--warn, #d97706)", marginBottom: 6 }}>
              Missing exchange rate for {portfolio.missingRates.join(", ")} into {portfolio.baseCurrency}.
            </div>
          )}

          {portfolio.disclosureNotice && (
            <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 6, lineHeight: 1.4 }}>
              ⚠ {portfolio.disclosureNotice}
            </div>
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
            {portfolio.sheets.map((s) => {
              const active = focused?.sheetId === s.sheetId;
              return (
                <button
                  key={s.sheetId}
                  type="button"
                  onClick={() => void conductor.dispatch("project.switchSheet", { sheetId: s.sheetId })}
                  style={{
                    ...ghostStyle,
                    borderColor: active ? "var(--accent)" : "var(--border)",
                    color: active ? "var(--text)" : "var(--text-dim)",
                  }}
                >
                  {s.sheetName} ({s.direction === "incoming" ? "in" : "out"})
                </button>
              );
            })}
          </div>

          {focused && (
            <div style={{ borderTop: "1px solid var(--border)", paddingTop: 6 }}>
              <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 4 }}>
                {focused.sheetName.toUpperCase()} · {focused.direction === "incoming" ? "SUBCONTRACT CLAIM IN" : "OWNER CLAIM OUT"}
              </div>

              <div
                data-sov-summary-strip
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                  gap: 4,
                  padding: "4px 6px",
                  marginBottom: 6,
                  border: "1px solid var(--border)",
                  borderRadius: 4,
                  background: "var(--bg-elev)",
                  fontSize: 10,
                }}
              >
                <div>
                  <div style={{ color: "var(--text-dim)" }}>{tr("Revised")}</div>
                  <strong>{moneySheet(focused.currency, focused.totals.revisedContractSum)}</strong>
                </div>
                <div>
                  <div style={{ color: "var(--text-dim)" }}>{tr("Net retention")}</div>
                  <strong>{moneySheet(focused.currency, focused.totals.netRetentionHeld)}</strong>
                </div>
                <div>
                  <div style={{ color: "var(--text-dim)" }}>{tr("Net due")}</div>
                  <strong style={{ color: "var(--accent)" }}>{moneySheet(focused.currency, focused.totals.currentPaymentDue)}</strong>
                </div>
              </div>

              <label style={{ display: "block", fontSize: 10, color: "var(--text-dim)", marginBottom: 2 }}>
                Counterparty
              </label>
              <input
                aria-label="SOV counterparty"
                value={focused.counterparty}
                placeholder="Owner or subcontractor…"
                onChange={(e) =>
                  void conductor.dispatch("sov.configure", {
                    sheetId: focused.sheetId,
                    counterparty: e.target.value,
                  })
                }
                style={{ ...fieldStyle, marginBottom: 4 }}
              />

              <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
                <input
                  aria-label="SOV contract reference"
                  value={focused.contractRef}
                  placeholder="Contract ref…"
                  onChange={(e) =>
                    void conductor.dispatch("sov.configure", {
                      sheetId: focused.sheetId,
                      contractRef: e.target.value,
                    })
                  }
                  style={{ ...fieldStyle, flex: 1 }}
                />
                <input
                  aria-label="SOV default retention percent"
                  value={String(focused.defaultRetentionPercent)}
                  inputMode="decimal"
                  title="Default retention %"
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n >= 0 && n <= 100) {
                      void conductor.dispatch("sov.configure", {
                        sheetId: focused.sheetId,
                        defaultRetentionPercent: n,
                      });
                    }
                  }}
                  style={{ ...fieldStyle, width: 52 }}
                />
              </div>

              <RowStat label="Revised sum" value={moneySheet(focused.currency, focused.totals.revisedContractSum)} />
              <RowStat label="Completed & stored" value={moneySheet(focused.currency, focused.totals.totalCompletedAndStored)} />
              <RowStat label="Materials stored" value={moneySheet(focused.currency, focused.totals.materialsStored)} />
              <RowStat label="Net retention held" value={moneySheet(focused.currency, focused.totals.netRetentionHeld)} />
              <RowStat label="Retention released" value={moneySheet(focused.currency, focused.totals.retentionReleased)} />
              <RowStat label="Current payment due" value={moneySheet(focused.currency, focused.totals.currentPaymentDue)} strong />
              {focused.totals.pendingChangesExposure !== 0 && (
                <RowStat
                  label="Pending change exposure"
                  value={moneySheet(focused.currency, focused.totals.pendingChangesExposure)}
                />
              )}

              {focused.progressGaps.length > 0 && (
                <div style={{ marginTop: 6, fontSize: 10, color: "var(--warn, #d97706)", lineHeight: 1.4 }}>
                  ⚠ {focused.progressGaps.length} line{focused.progressGaps.length === 1 ? "" : "s"} show claim-vs-physical variance (top: {focused.progressGaps[0]!.description || focused.progressGaps[0]!.itemNo} {focused.progressGaps[0]!.progressVariancePercent! > 0 ? "+" : ""}{focused.progressGaps[0]!.progressVariancePercent}%).
                </div>
              )}

              {focused.costCodeDisagreements.length > 0 && (
                <div style={{ marginTop: 4, fontSize: 10, color: "var(--danger)", lineHeight: 1.4 }}>
                  ⚠ {focused.costCodeDisagreements[0]!.message}
                </div>
              )}

              {focused.overBilledLines.length > 0 && (
                <div style={{ marginTop: 4, fontSize: 10, color: "var(--danger)", lineHeight: 1.4 }}>
                  ⚠ {focused.overBilledLines.length} over-billed line{focused.overBilledLines.length === 1 ? "" : "s"} exceed revised value.
                </div>
              )}

              <div style={{ marginTop: 6 }}>
                <button
                  type="button"
                  onClick={() => void proposeProgress()}
                  style={{ ...fieldStyle, cursor: "pointer" }}
                >
                  Propose from physical progress
                </button>
              </div>

              <div style={{ marginTop: 8, paddingTop: 6, borderTop: "1px solid var(--border)" }} data-sov-lines-box>
                <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 4 }}>
                  {tr("LINE ITEMS")} ({focused.lines.length})
                </div>
                <input
                  type="search"
                  data-sov-line-search
                  aria-label={tr("Search SOV lines")}
                  placeholder={tr("Search SOV lines…")}
                  value={lineSearch}
                  onChange={(e) => setLineSearch(e.target.value)}
                  style={{ ...fieldStyle, marginBottom: 4 }}
                />
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 4 }}>
                  {(
                    [
                      ["all", tr("All")],
                      ["overbilled", tr("Over-billed")],
                      ["variance", tr("Variance")],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      data-sov-line-filter={k}
                      aria-pressed={lineFilter === k}
                      onClick={() => setLineFilter(k)}
                      style={{
                        ...ghostStyle,
                        borderColor: lineFilter === k ? "var(--accent)" : "var(--border)",
                        color: lineFilter === k ? "var(--accent)" : "var(--text-dim)",
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                {(() => {
                  const q = lineSearch.trim().toLowerCase();
                  const filteredLines = focused.lines.filter((line) => {
                    if (lineFilter === "overbilled" && !line.overBilled) return false;
                    if (lineFilter === "variance" && line.progressVariancePercent === null) return false;
                    if (q && !`${line.itemNo} ${line.description} ${line.costCode}`.toLowerCase().includes(q)) {
                      return false;
                    }
                    return true;
                  });
                  if (filteredLines.length === 0) {
                    return <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{tr("No matching SOV lines.")}</div>;
                  }
                  return (
                    <div style={{ maxHeight: 130, overflowY: "auto", display: "grid", gap: 3 }}>
                      {filteredLines.slice(0, 20).map((line) => (
                        <button
                          key={line.rowId}
                          type="button"
                          data-sov-line={line.rowId}
                          onClick={async () => {
                            if (String(sheet.id) !== focused.sheetId) {
                              await conductor.dispatch("project.switchSheet", { sheetId: focused.sheetId });
                            }
                            const targetSheet = useSheetStore.getState().sheet;
                            useSheetStore.getState().select(line.rowId as RowId, targetSheet.columns[0]?.id ?? null);
                          }}
                          style={{
                            ...ghostStyle,
                            textAlign: "left",
                            display: "flex",
                            justifyContent: "space-between",
                            gap: 6,
                            padding: "2px 5px",
                          }}
                        >
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--text)" }}>
                            {line.itemNo ? `${line.itemNo} · ` : ""}
                            {line.description || "(Untitled)"}
                          </span>
                          <span style={{ color: line.overBilled ? "var(--danger)" : "var(--text-dim)", flexShrink: 0 }}>
                            {Math.round(line.claimedTotalPercent)}% · {moneySheet(focused.currency, line.balanceToFinish)}
                          </span>
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {proposal && proposal.sheetId === focused.sheetId && (
                <div style={{ marginTop: 6, border: "1px solid var(--border)", borderRadius: 4 }}>
                  <SovProgressProposal value={proposal} onApplied={() => setProposal(null)} />
                </div>
              )}

              <div style={{ marginTop: 8, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 4 }}>
                  PAYMENT APPLICATION
                </div>
                <input
                  aria-label="Application period label"
                  value={periodLabel}
                  placeholder={`Period label (e.g. App #${focused.applications.length + 1})`}
                  onChange={(e) => setPeriodLabel(e.target.value)}
                  style={{ ...fieldStyle, marginBottom: 4 }}
                />
                <div style={{ display: "flex", gap: 4 }}>
                  <input
                    aria-label="Application period end date"
                    value={periodEnd}
                    placeholder="YYYY-MM-DD"
                    onChange={(e) => setPeriodEnd(e.target.value)}
                    style={{ ...fieldStyle, flex: 1 }}
                  />
                  <button
                    type="button"
                    onClick={() => void submitApplication()}
                    style={{ ...fieldStyle, width: "auto", padding: "3px 8px", cursor: "pointer" }}
                  >
                    Submit app
                  </button>
                </div>
              </div>

              {latestApp && (
                <div style={{ marginTop: 8, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                  <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 4 }}>
                    LATEST: #{latestApp.number} · {latestApp.periodLabel} ({latestApp.status})
                  </div>
                  <div style={{ display: "flex", gap: 4, marginBottom: 4 }}>
                    <Select
                      ariaLabel="Certification status"
                      value={certStatus}
                      onChange={(v) => setCertStatus(v as "certified" | "disputed")}
                      style={{ ...fieldStyle, width: 92 }}
                      options={[
                        { value: "certified", label: "Certify" },
                        { value: "disputed", label: "Dispute" },
                      ]}
                    />
                    <input
                      aria-label="Certified by"
                      value={certifiedBy}
                      placeholder="Assessor…"
                      onChange={(e) => setCertifiedBy(e.target.value)}
                      style={{ ...fieldStyle, flex: 1 }}
                    />
                  </div>
                  <div style={{ display: "flex", gap: 4, marginBottom: 4 }}>
                    <input
                      aria-label="Payment notice date"
                      value={paymentNoticeDate}
                      placeholder="Payment notice"
                      title="Payment notice date (YYYY-MM-DD)"
                      onChange={(e) => setPaymentNoticeDate(e.target.value)}
                      style={{ ...fieldStyle, flex: 1 }}
                    />
                    <input
                      aria-label="Pay-less notice date"
                      value={payLessNoticeDate}
                      placeholder="Pay-less date"
                      title="Optional pay-less notice date (YYYY-MM-DD)"
                      onChange={(e) => setPayLessNoticeDate(e.target.value)}
                      style={{ ...fieldStyle, flex: 1 }}
                    />
                  </div>
                  <input
                    aria-label="Pay-less or certification note"
                    value={payLessReason}
                    placeholder="Pay-less / disallowance reason…"
                    onChange={(e) => setPayLessReason(e.target.value)}
                    style={{ ...fieldStyle, marginBottom: 4 }}
                  />
                  <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: "var(--text-dim)", marginBottom: 4 }}>
                    <input
                      type="checkbox"
                      checked={advancePeriod}
                      onChange={(e) => setAdvancePeriod(e.target.checked)}
                    />
                    Roll certified work into Previous & reset This period
                  </label>
                  <button
                    type="button"
                    onClick={() => void certifyLatest()}
                    style={{ ...fieldStyle, cursor: "pointer" }}
                  >
                    Record {certStatus === "certified" ? "certification" : "dispute"}
                  </button>
                </div>
              )}

              <div style={{ marginTop: 8, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 4 }}>
                  RETENTION STEPS ({Math.round(focused.releasedFraction * 100)}% RELEASED)
                </div>
                {focused.retentionSteps.map((step) => (
                  <div
                    key={step.id}
                    style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, marginBottom: 3 }}
                  >
                    <span style={{ color: "var(--text)", flex: 1 }}>
                      {step.label}
                      {step.releasedAt ? ` · ${step.releasedAt}` : ""}
                    </span>
                    {!step.releasedAt ? (
                      <button
                        type="button"
                        onClick={() => void releaseStep(String(step.id))}
                        style={ghostStyle}
                      >
                        Release
                      </button>
                    ) : (
                      <span style={{ color: "var(--text-dim)" }}>Done</span>
                    )}
                  </div>
                ))}
              </div>

              <div style={{ marginTop: 8, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 4 }}>
                  EXPORT CERTIFIED / APPLICATION
                </div>
                <Select
                  ariaLabel="SOV export layout"
                  value={layout}
                  onChange={(v) => setLayout(v as SovExportLayout)}
                  style={{ ...fieldStyle, marginBottom: 4 }}
                  options={[
                    { value: "us-continuation", label: "US Continuation (G702/G703-style)" },
                    { value: "uk-valuation", label: "UK Interim Valuation & Notice" },
                    { value: "neutral", label: "Neutral SOV Schedule" },
                  ]}
                />
                <div style={{ display: "flex", gap: 4 }}>
                  {(["csv", "xlsx", "pdf", "json"] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      data-sov-export={fmt}
                      onClick={() => void runExport(fmt)}
                      style={{ ...fieldStyle, flex: 1, cursor: "pointer", textTransform: "uppercase" }}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  data-sov-export-record-handoff=""
                  onClick={async () => {
                    const res = await conductor.dispatch("interop.exportSovHandoff", {
                      sheetId: focused.sheetId,
                    });
                    const out = (res.ok ? res.result : { error: res.error }) as {
                      error?: string;
                      sheetName?: string;
                      applicationNumber?: number;
                      text?: string;
                    };
                    if (out.error || !out.text) {
                      setStatusNote(out.error ?? "Record SOV export failed.");
                      return;
                    }
                    const stem = (out.sheetName || "sov").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sov";
                    await saveArtifact({
                      defaultName: `${stem}-app${out.applicationNumber ?? 1}-record-sov.json`,
                      data: new TextEncoder().encode(out.text),
                      mime: "application/json",
                      format: { label: "Record SOV Handoff (.json)", extensions: ["json"] },
                      title: tr("Export Record SOV (JSON)"),
                    });
                    setStatusNote(`Exported Record SOV proposal (App #${out.applicationNumber ?? 1}).`);
                  }}
                  style={{ ...fieldStyle, width: "100%", marginTop: 4, cursor: "pointer" }}
                >
                  {tr("Export Record SOV (JSON)")}
                </button>
              </div>
            </div>
          )}

          {statusNote && (
            <div role="status" style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 6 }}>
              {statusNote}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function RowStat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", fontWeight: strong ? 600 : 400 }}>
      <span style={{ color: "var(--text-dim)" }}>{label}</span>
      <span style={{ color: "var(--text)" }}>{value}</span>
    </div>
  );
}
