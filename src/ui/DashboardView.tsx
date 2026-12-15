import { useEffect, useMemo, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { useSheetStore } from "../store/sheetStore";
import { useDashboardViewStore } from "../state/dashboardViewStore";
import { useReportViewStore } from "../state/reportViewStore";
import { conductor } from "../conductor/actions";
import { dashboardInputsFor } from "../conductor/dashboardInputs";
import { dashboardData, loadSeverity, type WidgetData } from "../engine/dashboard";
import { sequenceHost } from "../licensing/sequenceHost";
import { ChartCanvas, SERIES_COLOURS } from "./ChartCanvas";
import { chartConfig, sCurveConfig } from "./dashboardCharts";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { fileStem } from "./resultSentence";
import { hasTauri } from "../ipc/commands";
import { TakeSnapshot } from "./SnapshotView";

/**
 * §12.2 — a dashboard, open. Every number comes from `engine/dashboard.ts` through the same inputs
 * the `dashboard.data` action and the printed page use (`conductor/dashboardInputs.ts`).
 *
 * ⚠ An overlay, like the report view and the output preview, and at their layer (60) for their
 * reason. ⚠ It recomputes from the store on every render, so it is LIVE (§12.2: "an embedded
 * report, live"; "a live Gantt") — a frozen dashboard is §12.3's snapshot, a deliberate act.
 */
export function DashboardView() {
  const openId = useDashboardViewStore((s) => s.openId);
  const close = useDashboardViewStore((s) => s.close);
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const dashboard = (sheet.dashboards ?? []).find((d) => d.id === openId) ?? null;
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const data = useMemo(() => (dashboard ? dashboardData(dashboard, dashboardInputsFor(sheet, derived, dashboard.id, sheets)) : null), [dashboard, sheet, derived, sheets]);

  useEffect(() => {
    if (!openId) return;
    const before = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      // ⚠ Only while it is the modal on top — `isTopModalNow`; else the key is left for the one that is.
      if (e.key === "Escape" && isTopModalNow(dialogRef.current)) close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const back = before && before !== document.body && document.contains(before) ? before : document.querySelector<HTMLElement>(".grid-root");
      back?.focus();
    };
  }, [openId, close]);

  // ⚠ Focus in on open and kept in by Tab — the grid behind is live (`modalFocus.ts`).
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open: !!openId });

  if (!openId) return null;

  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={dashboard ? `Dashboard: ${dashboard.name}` : "Dashboard"} data-dashboard-view style={backdrop} onClick={close}>
      <div style={frame} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10, padding: "10px 14px", borderBottom: "1px solid var(--border)" }}>
          <strong style={{ fontSize: 14 }}>{dashboard?.name ?? "Dashboard"}</strong>
          {data && <span style={{ color: "var(--text-dim)", fontSize: 11 }}>{data.scope}</span>}
          <span style={{ flex: 1 }} />
          {note && <span style={{ fontSize: 11, color: note.error ? "var(--danger)" : "var(--text-dim)" }}>{note.text}</span>}
          {dashboard && <TakeSnapshot key={dashboard.id} source="dashboard" id={dashboard.id} sourceName={dashboard.name} />}
          {dashboard && (
            <button className="btn" onClick={() => void exportPdf(dashboard.id, dashboard.name, setNote)}>
              Export as PDF…
            </button>
          )}
          <button className="tool" onClick={close}>
            Close
          </button>
        </div>
        {!dashboard && <p style={{ padding: 14 }}>That dashboard is no longer on this schedule.</p>}
        {data && (
          <div style={{ overflow: "auto", flex: 1, padding: 12, display: "grid", gap: 12, gridTemplateColumns: `repeat(${data.columns}, minmax(0, 1fr))`, alignContent: "start" }}>
            {data.widgets.length === 0 && <p style={{ color: "var(--text-dim)" }}>This dashboard has no widgets yet — Edit it from the Dashboards panel.</p>}
            {data.widgets.map((w) => (
              <section key={w.id} data-widget={w.data.kind} style={{ ...card, gridColumn: `span ${w.span}` }}>
                {w.title && <h3 style={{ margin: "0 0 8px", fontSize: 12, fontWeight: 600 }}>{w.title}</h3>}
                <WidgetBody data={w.data} />
                {w.data.notes.length > 0 && (
                  <ul style={{ margin: "8px 0 0", paddingLeft: 16, color: "var(--text-dim)", fontSize: 10 }}>
                    {w.data.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * One widget's body. ⚠ `frozenGanttSvg` is a §12.3 snapshot's own Gantt: a frozen dashboard must
 * show the plot it froze, never today's — so when it is given, the live Gantt is not drawn.
 */
export function WidgetBody({ data, frozenGanttSvg }: { data: WidgetData; frozenGanttSvg?: string | null }) {
  switch (data.kind) {
    case "metric":
      return (
        <div>
          <div
            data-metric-status={data.status}
            style={{ fontSize: 28, fontWeight: 600, color: data.status === "bad" ? "var(--danger)" : data.status === "good" ? "var(--success, #3a9c5a)" : "var(--text)" }}
          >
            {data.value || "—"}
          </div>
          <div style={{ color: "var(--text-dim)", fontSize: 11 }}>{data.label}</div>
          {data.trend && (
            <div data-metric-trend={data.trend.direction} style={{ fontSize: 11, marginTop: 4 }}>
              {data.trend.direction === "up" ? "▲" : data.trend.direction === "down" ? "▼" : "▶"} {data.trend.text ?? `${data.trend.delta > 0 ? "+" : ""}${Math.round(data.trend.delta * 100) / 100}`} since {data.trend.since}
            </div>
          )}
        </div>
      );
    case "chart":
      return data.labels.length || data.points.length ? <ChartCanvas config={chartConfig(data, SERIES_COLOURS)} label={`${data.chart} chart`} /> : <Empty />;
    case "sCurve":
      return data.data && data.data.periods.length ? <ChartCanvas config={sCurveConfig(data.data, SERIES_COLOURS)} label="S-curve" /> : <Empty />;
    case "costSummary":
      if (data.off) return <CostingOff text={data.off} />;
      return (
        <div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <tbody>
              {(data.figures ?? []).map((f) => (
                <tr key={f.key} data-cost-figure={f.key}>
                  <td style={{ padding: "2px 0", color: "var(--text-dim)" }}>{f.label}</td>
                  {/* ⚠ A figure that cannot be measured is a dash, never 0 — the note says why. */}
                  <td style={{ padding: "2px 0", textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{f.value || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.dataDate && <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4 }}>At the data date, {data.dataDate}</div>}
        </div>
      );
    case "earnedValue":
      if (data.off) return <CostingOff text={data.off} />;
      return (
        <div>
          <div style={{ display: "flex", gap: 16 }}>
            {(["cpi", "spi"] as const).map((k) => {
              const ix = data[k];
              return (
                <div key={k} data-performance={k} data-metric-status={ix?.status ?? "neutral"}>
                  <div style={{ fontSize: 28, fontWeight: 600, color: ix?.status === "bad" ? "var(--danger)" : ix?.status === "good" ? "var(--success, #3a9c5a)" : "var(--text)" }}>{ix?.value || "—"}</div>
                  <div style={{ color: "var(--text-dim)", fontSize: 11 }}>{k === "cpi" ? "CPI — cost performance" : "SPI — schedule performance"}</div>
                </div>
              );
            })}
          </div>
          <div data-eac style={{ fontSize: 12, marginTop: 8 }}>
            Forecast at completion (EAC): <strong>{data.eac?.value || "—"}</strong>
            {data.vac?.value ? <span style={{ color: "var(--text-dim)" }}> · variance at completion {data.vac.value}</span> : null}
          </div>
          {/* §8.5 — the formula is named on every result that carries an EAC, blank or not. */}
          <div data-eac-formula style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 2 }}>
            EAC formula: {data.formulaLabel}
          </div>
          {data.dataDate && <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 2 }}>At the data date, {data.dataDate}</div>}
        </div>
      );
    case "resourceLoad":
      return <ResourceLoadWidget data={data} />;
    case "report":
      return <ReportWidget data={data} />;
    case "gantt":
      if (frozenGanttSvg !== undefined) return frozenGanttSvg ? <SvgBox svg={frozenGanttSvg} /> : <Empty />;
      return <GanttWidget templateId={data.templateId} />;
    case "quality":
      return data.summary ? (
        <div>
          <div style={{ fontSize: 13 }}>
            <strong>{data.summary.passed}</strong> passed · <strong style={{ color: data.summary.failed ? "var(--danger)" : undefined }}>{data.summary.failed}</strong> failed ·{" "}
            {data.summary.notApplicable} could not run
          </div>
          <ul style={{ margin: "6px 0 0", paddingLeft: 16, fontSize: 11 }}>
            {data.summary.checks
              .filter((c) => c.status === "fail")
              .map((c) => (
                <li key={c.name}>{c.name}</li>
              ))}
          </ul>
        </div>
      ) : (
        <Empty />
      );
    case "shortcuts":
      return (
        <ul style={{ margin: 0, paddingLeft: 16 }}>
          {data.links.map((l) => (
            <li key={l.label}>
              <button className="tool" disabled={!!l.broken} title={l.broken ?? undefined} onClick={() => follow(l.target)}>
                {l.label}
              </button>
              {l.broken && <span style={{ color: "var(--danger)", fontSize: 10 }}> {l.broken}</span>}
            </li>
          ))}
        </ul>
      );
    case "text":
      return (
        <div style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>
          {data.image && <img src={data.image} alt="" style={{ maxWidth: "100%", maxHeight: 120, display: "block", marginBottom: 6 }} />}
          {data.text}
        </div>
      );
  }
}

/**
 * Print, then hand the PDF to the same save path every export uses (a chooser on the desktop, a
 * download on the web) — and say where it went, or that it was cancelled.
 */
async function exportPdf(dashboardId: string, name: string, setNote: (n: { text: string; error?: boolean } | null) => void) {
  const r = await conductor.dispatch("dashboard.exportPdf", { dashboardId });
  const res = (r.ok ? r.result : { error: r.error }) as { base64?: string; error?: string };
  if (!res.base64) return setNote({ text: res.error ?? "The dashboard could not be printed.", error: true });
  const bin = atob(res.base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  try {
    const written = await saveArtifact({ defaultName: `${fileStem(name)}.pdf`, data: bytes, mime: "application/pdf", format: ARTIFACT_FORMATS.pdf, title: "Export dashboard" });
    setNote(written ? { text: hasTauri() ? `Written to ${written}` : `Downloaded ${written}.` } : { text: "Export cancelled." });
  } catch (e) {
    setNote({ text: `Could not write the file: ${e instanceof Error ? e.message : String(e)}`, error: true });
  }
}

function follow(target: Extract<WidgetData, { kind: "shortcuts" }>["links"][number]["target"]) {
  if (target.kind === "report") {
    useDashboardViewStore.getState().close();
    useReportViewStore.getState().open(target.id);
  } else if (target.kind === "view") {
    useDashboardViewStore.getState().close();
    useSheetStore.getState().applyView(target.id);
  } else {
    void sequenceHost.openExternal(target.url);
  }
}

/**
 * §7.5's heatmap for this schedule — resources down, periods across. Each cell is the busiest
 * day's load against capacity: red, deeper the further over, with the figure written in it (§7.5:
 * "shows the figure, not just the colour"). ⚠ Nothing to show is SAID, with how to get there.
 */
function ResourceLoadWidget({ data }: { data: Extract<WidgetData, { kind: "resourceLoad" }> }) {
  if (data.off) return <p data-load-off style={{ margin: 0, fontSize: 12, lineHeight: 1.5 }}>{data.off}</p>;
  if (!data.resources.length || !data.periods.length) return <Empty />;
  const pc = (n: number) => `${Math.round(n)}%`;
  return (
    <div style={{ overflowX: "auto" }}>
      <table data-load-heatmap style={{ borderCollapse: "collapse", fontSize: 10, fontVariantNumeric: "tabular-nums" }}>
        <thead>
          <tr>
            <th style={{ textAlign: "left", padding: "2px 6px 2px 0", fontWeight: 600 }}>Resource</th>
            {data.periods.map((p) => (
              <th key={p.start} style={{ padding: "2px 3px", fontWeight: 400, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                {p.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.resources.map((r) => (
            <tr key={r.id} data-load-resource={r.id}>
              <td style={{ padding: "2px 6px 2px 0", whiteSpace: "nowrap" }}>
                {r.name}
                {r.overDays > 0 && (
                  <span style={{ color: "var(--danger)" }}>
                    {" "}
                    · over on {r.overDays} day{r.overDays === 1 ? "" : "s"}
                  </span>
                )}
              </td>
              {r.cells.map((c, i) => {
                const sev = loadSeverity(c);
                const p = data.periods[i];
                return (
                  <td
                    key={p.start}
                    data-load-cell={c.over ? "over" : c.peak > 0 ? "load" : "idle"}
                    title={c.peak > 0 ? `${p.label}: busiest day ${pc(c.peak)} of ${pc(c.capacity)}${c.over ? ` · over capacity on ${c.overDays} day${c.overDays === 1 ? "" : "s"}` : ""} · ${Math.round(c.personDays * 10) / 10} person-days` : `${p.label}: nothing assigned`}
                    style={{
                      minWidth: 30,
                      padding: "2px 3px",
                      textAlign: "center",
                      border: "1px solid var(--border)",
                      background: sev ? `rgba(${sev.tone === "over" ? "197, 48, 48" : "78, 121, 167"}, ${sev.strength})` : undefined,
                      color: sev?.tone === "over" ? "#fff" : undefined,
                      fontWeight: c.over ? 700 : 400,
                    }}
                  >
                    {c.peak > 0 ? pc(c.peak) : ""}
                    {c.indeterminate ? "?" : ""}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReportWidget({ data }: { data: Extract<WidgetData, { kind: "report" }> }) {
  const r = data.result;
  if (!r) return <Empty />;
  if (!r.ok) return <p style={{ color: "var(--danger)", fontSize: 11, margin: 0 }}>{r.error}</p>;
  const rows = r.lines.filter((l) => l.kind === "row").slice(0, 12);
  return (
    <div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
        <thead>
          <tr>
            {r.columns.map((c) => (
              <th key={c.id} style={{ textAlign: "left", borderBottom: "1px solid var(--border)", padding: "2px 4px" }}>
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((l) =>
            l.kind === "row" ? (
              <tr key={l.rowId}>
                {r.columns.map((c) => (
                  <td key={c.id} style={{ padding: "2px 4px", borderBottom: "1px solid var(--border)" }}>
                    {l.text[c.id]}
                  </td>
                ))}
              </tr>
            ) : null,
          )}
        </tbody>
      </table>
      <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 4 }}>
        {r.rowCount > rows.length ? `${rows.length} of ${r.rowCount} rows shown · ` : ""}
        {r.summaries.map((s) => `${s.fn} of ${s.column}: ${s.value || "—"}`).join(" · ")}
      </div>
    </div>
  );
}

/**
 * §12.2's "live Gantt at a fixed timescale", through an output template — the timescale IS the
 * template's, so the widget matches what that template prints. Drawn by `output.exportSvg`, the
 * plotter's own renderer, rather than by a second Gantt drawer.
 */
function GanttWidget({ templateId }: { templateId: string | null }) {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void conductor.dispatch("output.exportSvg", { ...(templateId ? { templateId } : {}), page: 1 }).then((r) => {
      if (!live) return;
      const res = (r.ok ? r.result : { error: r.error }) as { documents?: string[]; error?: string };
      if (res.error) setError(res.error);
      else setSvg(res.documents?.[0] ?? null);
    });
    return () => {
      live = false;
    };
  }, [templateId, sheet, derived]);
  if (error) return <p style={{ color: "var(--danger)", fontSize: 11, margin: 0 }}>{error}</p>;
  if (!svg) return <Empty />;
  return <SvgBox svg={svg} />;
}

/** The plotter's own SVG — the same markup the output preview shows — scaled to the widget. */
function SvgBox({ svg }: { svg: string }) {
  return <div data-gantt-svg style={{ width: "100%", overflow: "hidden" }} dangerouslySetInnerHTML={{ __html: svg.replace(/<svg /, '<svg style="width:100%;height:auto" ') }} />;
}

/** §8.1 — costing is off: say so, and how to turn it on, in the body rather than a footnote. */
function CostingOff({ text }: { text: string }) {
  return (
    <p data-costing-off style={{ margin: 0, fontSize: 12, lineHeight: 1.5 }}>
      {text}
    </p>
  );
}

function Empty() {
  return <div style={{ color: "var(--text-dim)", fontSize: 11 }}>Nothing to show.</div>;
}

const backdrop: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.45)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  // ⚠ 60, the output preview's and report view's layer — see `theme/popupStacking.test.ts`.
  zIndex: 60,
};
const frame: React.CSSProperties = {
  width: "min(1280px, 96vw)",
  height: "min(860px, 92vh)",
  display: "flex",
  flexDirection: "column",
  background: "var(--bg-app)",
  color: "var(--text)",
  border: "1px solid var(--border)",
  borderRadius: 6,
  overflow: "hidden",
};
const card: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: 6, padding: 10, background: "var(--bg-panel)", minWidth: 0 };
