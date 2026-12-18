/**
 * Baselines — `spec.md` §5.1.
 *
 * Lists what has been captured and which one variance compares against. There is
 * no edit affordance anywhere here, deliberately: a baseline is immutable once
 * taken, because it is what a delay claim is argued against.
 */

import { useMemo } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../../conductor/actions";
import { activeBaseline, coverage } from "../../model/baseline";
import { computeBaselineTrend } from "../../engine/baselineTrend";
import { extractBaselineVariance } from "../../output/baselineReport";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { useNoticeStore } from "../../state/noticeStore";
import { useT } from "../../i18n";

export function BaselinesPanel() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const setPrimary = useSheetStore((s) => s.setPrimaryBaseline);
  const secondaryBaselineId = useSheetStore((s) => s.view.secondaryBaselineId ?? null);
  const setSecondaryBaseline = useSheetStore((s) => s.setSecondaryBaseline);
  const takeBaseline = useSheetStore((s) => s.takeBaseline);
  /** A baseline records the LIVE schedule, so none is taken while a scenario is open for editing. */
  const scenarioOpen = useSheetStore((s) => s.scenarioEdit !== null);
  const rowIds = sheet.rows.map((r) => r.id as string);
  const trend = useMemo(() => computeBaselineTrend(sheet, derived), [sheet, derived]);
  const primaryBase = activeBaseline(sheet);
  const scorecard = useMemo(
    () => (primaryBase ? extractBaselineVariance(sheet, derived, primaryBase.id) : null),
    [sheet, derived, primaryBase],
  );
  const topSlipping = useMemo(
    () =>
      (scorecard?.rows ?? [])
        .filter((r) => r.finishVarDays !== null && r.finishVarDays > 0)
        .sort((a, b) => (b.finishVarDays ?? 0) - (a.finishVarDays ?? 0) || a.rowNumber - b.rowNumber)
        .slice(0, 5),
    [scorecard],
  );

  const exportVariance = async (fmt: "csv" | "pdf") => {
    const stem = (sheet.name || "baseline").replace(/[^\w-]+/g, "_") || "baseline";
    const r = await conductor.dispatch(
      fmt === "csv" ? "baseline.exportVarianceCsv" : "baseline.exportVariancePdf",
      {},
    );
    const res = (r.ok ? r.result : { error: r.error }) as { csv?: string; pdfBase64?: string; error?: string };
    if (fmt === "csv" && res.csv) {
      await saveArtifact({
        defaultName: `${stem}-variance.csv`,
        data: res.csv,
        mime: "text/csv;charset=utf-8",
        format: ARTIFACT_FORMATS.csv,
        title: "Export baseline variance CSV",
      });
      useNoticeStore.getState().show(`Saved ${stem}-variance.csv`);
      return;
    }
    if (fmt === "pdf" && res.pdfBase64) {
      const bin = atob(res.pdfBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await saveArtifact({
        defaultName: `${stem}-variance.pdf`,
        data: bytes,
        mime: "application/pdf",
        format: ARTIFACT_FORMATS.pdf,
        title: "Export baseline variance PDF",
      });
      useNoticeStore.getState().show(`Saved ${stem}-variance.pdf`);
      return;
    }
    useNoticeStore.getState().show(res.error ?? "Baseline export failed.", { tone: "refusal", undoAfter: null });
  };

  return (
    <div className="rail-panel-body">
      <div className="rail-card">
        <div className="rail-row">
          <button
            type="button"
            className="rail-btn rail-btn-primary"
            disabled={scenarioOpen}
            title={scenarioOpen ? "A scenario is open for editing. Return to the live schedule to take a baseline of it." : undefined}
            onClick={() => {
              const name = window.prompt(
                "Name this baseline — something that will mean something in six months:",
                "Contract baseline",
              );
              if (name) takeBaseline(name, new Date().toISOString());
            }}
          >
            Take a baseline
          </button>
          {sheets.length > 1 && (
            <button
              type="button"
              className="rail-btn"
              disabled={scenarioOpen}
              title={scenarioOpen ? "Return to the live schedule first." : "Take the same named baseline across every scheduled sheet in this project"}
              onClick={() => {
                const name = window.prompt(
                  "Name this synchronized project baseline (applied across all scheduled sheets):",
                  "Project baseline",
                );
                if (name) void conductor.dispatch("project.takeBaseline", { name });
              }}
            >
              Take project baseline…
            </button>
          )}
        </div>
        {sheets.length > 1 && (
          <div className="rail-row">
            <button
              type="button"
              className="rail-btn"
              title="Copy this sheet's calendar, data date, start, and rules to all other scheduled sheets"
              onClick={() => void conductor.dispatch("project.syncConventions", {})}
            >
              Align calendar &amp; data date across sheets
            </button>
          </div>
        )}
      </div>

      {sheet.baselines.length === 0 && (
        <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.55 }}>
          No baselines yet. Until one exists, variance is unmeasurable and DCMA
          checks 11 and 14 report <em>not applicable</em> rather than passing.
        </div>
      )}

      {scorecard && scorecard.baselineId && (
        <div className="rail-card" data-baseline-scorecard style={{ gap: 6 }}>
          <div className="rail-card-head">
            <strong style={{ fontSize: 11, color: "var(--text)" }}>
              {tr("Variance scorecard")}
            </strong>
            <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{scorecard.baselineName}</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 8px", fontSize: 10, color: "var(--text-dim)" }}>
            <span>
              {tr("Slipped")}: <strong style={{ color: scorecard.slipped > 0 ? "var(--danger)" : "var(--text)" }}>{scorecard.slipped}</strong>
            </span>
            <span>
              {tr("On time")}: <strong style={{ color: "var(--text)" }}>{scorecard.onTime}</strong>
            </span>
            <span>
              {tr("Early")}: <strong style={{ color: "var(--accent)" }}>{scorecard.early}</strong>
            </span>
            <span>
              {tr("Max slip")}: <strong style={{ color: scorecard.maxFinishSlipDays > 0 ? "var(--danger)" : "var(--text)" }}>+{scorecard.maxFinishSlipDays}d</strong>
            </span>
            <span>
              {tr("Critical slipped")}: <strong style={{ color: scorecard.criticalSlipped > 0 ? "var(--danger)" : "var(--text)" }}>{scorecard.criticalSlipped}</strong>
            </span>
            <span>
              {tr("Baselined")}: <strong style={{ color: "var(--text)" }}>{scorecard.baselined}/{scorecard.total}</strong>
            </span>
          </div>
          {topSlipping.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 3, borderTop: "1px solid var(--border)", paddingTop: 5 }}>
              <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{tr("Top slipping tasks")}</span>
              {topSlipping.map((item) => (
                <button
                  key={item.rowId}
                  type="button"
                  onClick={() => useSheetStore.getState().select(item.rowId as never, null)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                    width: "100%",
                    background: "transparent",
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                    padding: "2px 6px",
                    color: "var(--text)",
                    fontSize: 10,
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    #{item.rowNumber} {item.name}
                  </span>
                  <span style={{ color: "var(--danger)", fontWeight: 600, flex: "0 0 auto" }}>
                    +{item.finishVarDays}d
                  </span>
                </button>
              ))}
            </div>
          )}
          <div style={{ display: "flex", gap: 4 }}>
            <button
              type="button"
              data-baseline-export-csv
              onClick={() => void exportVariance("csv")}
              className="rail-btn"
              style={{ flex: 1 }}
            >
              {tr("CSV…")}
            </button>
            <button
              type="button"
              data-baseline-export-pdf
              onClick={() => void exportVariance("pdf")}
              className="rail-btn"
              style={{ flex: 1 }}
            >
              {tr("PDF…")}
            </button>
          </div>
        </div>
      )}

      {trend.length >= 2 && (() => {
        const currentPt = trend[trend.length - 1]!;
        const minDrift = Math.min(0, ...trend.map((pt) => pt.finishDriftDays));
        const maxDrift = Math.max(1, ...trend.map((pt) => pt.finishDriftDays));
        const span = Math.max(1, maxDrift - minDrift);
        const W = 236;
        const H = 64;
        const PAD_X = 12;
        const PAD_Y = 12;
        const pts = trend.map((pt, idx) => {
          const x = trend.length === 1 ? W / 2 : PAD_X + (idx / (trend.length - 1)) * (W - PAD_X * 2);
          const y = PAD_Y + (1 - (pt.finishDriftDays - minDrift) / span) * (H - PAD_Y * 2);
          return { x, y, pt };
        });
        const zeroY = PAD_Y + (1 - (0 - minDrift) / span) * (H - PAD_Y * 2);
        const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
        const drift = currentPt.finishDriftDays;
        const driftLabel = drift === 0 ? "0d" : `${drift > 0 ? `+${drift}` : drift}d`;
        return (
          <div className="rail-card" data-baseline-trend-chart style={{ gap: 6 }}>
            <div className="rail-card-head">
              <strong style={{ fontSize: 11, color: "var(--text)" }}>{tr("Baseline & float erosion")}</strong>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 600,
                  color: drift > 0 ? "var(--danger)" : drift < 0 ? "var(--accent)" : "var(--text-dim)",
                }}
              >
                {driftLabel} {tr("finish drift")}
              </span>
            </div>
            <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: "block", overflow: "visible" }} role="img" aria-label={tr("Finish drift across captured baselines")}>
              <line x1={PAD_X} y1={zeroY} x2={W - PAD_X} y2={zeroY} stroke="var(--border)" strokeDasharray="3 3" strokeWidth={1} />
              <polyline fill="none" stroke="var(--accent)" strokeWidth={1.75} points={poly} />
              {pts.map(({ x, y, pt }) => (
                <g key={pt.id}>
                  <circle
                    cx={x}
                    cy={y}
                    r={pt.isCurrent ? 3.5 : 2.8}
                    fill={pt.finishDriftDays > 0 ? "var(--danger)" : "var(--accent)"}
                  >
                    <title>{`${pt.label}: ${pt.projectFinish ?? "—"} (${pt.finishDriftDays >= 0 ? `+${pt.finishDriftDays}` : pt.finishDriftDays}d)`}</title>
                  </circle>
                </g>
              ))}
            </svg>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 10, color: "var(--text-dim)" }}>
              <span>{tr("Slipped")}: <strong style={{ color: "var(--text)" }}>{currentPt.slippedRows}</strong></span>
              {currentPt.criticalCount !== null && (
                <span>{tr("Critical")}: <strong style={{ color: "var(--text)" }}>{currentPt.criticalCount}</strong></span>
              )}
              {currentPt.avgFloatDays !== null && (
                <span>{tr("Avg float")}: <strong style={{ color: "var(--text)" }}>{currentPt.avgFloatDays}d</strong></span>
              )}
            </div>
          </div>
        );
      })()}

      {sheet.baselines.map((b) => {
        const primary = b.id === sheet.schedule.primaryBaselineId;
        const cov = coverage(b, rowIds);
        return (
          <div key={b.id} className="rail-card" style={{ gap: 4 }}>
            <div className="rail-card-head">
              <span style={{ color: "var(--text)" }}>{b.name}</span>
              {primary ? (
                <span style={{ fontSize: 10, color: "var(--accent)", fontWeight: 500 }}>primary</span>
              ) : (
                <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  {sheet.baselines.length >= 2 && (
                    <button
                      type="button"
                      data-baseline-secondary={b.id}
                      aria-pressed={secondaryBaselineId === b.id}
                      onClick={() => setSecondaryBaseline(secondaryBaselineId === b.id ? null : b.id)}
                      className="rail-btn"
                      style={{
                        fontSize: 10,
                        padding: "2px 7px",
                        minHeight: 22,
                        borderColor: secondaryBaselineId === b.id ? "var(--accent)" : undefined,
                        color: secondaryBaselineId === b.id ? "var(--accent)" : undefined,
                      }}
                      title={tr("Overlay this baseline beside the primary baseline bars in Gantt")}
                    >
                      {tr("2nd overlay")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPrimary(b.id)}
                    className="rail-btn"
                    style={{ fontSize: 10, padding: "2px 7px", minHeight: 22 }}
                  >
                    compare against this
                  </button>
                </div>
              )}
            </div>
            <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
              {b.takenAt.slice(0, 10)}
              {b.takenBy ? ` · ${b.takenBy}` : ""} · {cov.covered} of {cov.total} rows
              {/* A partial baseline must never let the rows it skipped look like
                  they were on plan (§5.1), so the panel says so up front. */}
              {cov.missing.length > 0 && (
                <span style={{ color: "var(--danger)" }}>
                  {" "}
                  · {cov.missing.length} unbaselined
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
