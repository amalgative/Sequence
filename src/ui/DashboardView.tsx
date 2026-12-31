import { useEffect, useMemo, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { Select } from "../common/Select";
import { useSheetStore } from "../store/sheetStore";
import { useDashboardViewStore } from "../state/dashboardViewStore";
import { useReportViewStore } from "../state/reportViewStore";
import { usePresentationDeckStore } from "../state/presentationDeckStore";
import { useOutputStore } from "../state/outputStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { conductor } from "../conductor/actions";
import { dashboardInputsFor } from "../conductor/dashboardInputs";
import { dashboardData, loadSeverity, type DashboardGlobalFilter, type WidgetData } from "../engine/dashboard";
import { openPanel } from "../model/viewSurfaces";
import { CHART_FNS, CHART_TYPES, PERIOD_UNITS, RESOURCE_LOAD_UNITS, uniqueDashboardName, type Dashboard, type Widget } from "../model/dashboard";
import { REPORT_SUMMARY_FNS } from "../model/report";
import { sequenceHost } from "../licensing/sequenceHost";
import { ChartCanvas, SERIES_COLOURS } from "./ChartCanvas";
import { chartConfig, sCurveConfig } from "./dashboardCharts";
import { DASHBOARD_STARTERS, defaultWidgetForKind, WIDGET_KIND_CATALOG } from "./dashboardWidgetHelper";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { fileStem } from "./resultSentence";
import { hasTauri } from "../ipc/commands";
import { TakeSnapshot } from "./SnapshotView";
import { useT } from "../i18n";
import { RibbonIcon, onRibbonTabListKeyDown, type RibbonIconName } from "../render/RibbonIcon";

type DashboardRibbonTab = "filter" | "layout" | "export";
const DASHBOARD_RIBBON_TABS: readonly DashboardRibbonTab[] = ["filter", "layout", "export"];

type CrossFilter = { column: string; value: string; sourceWidgetId: string };

function dashCsvCell(v: string | number | null | undefined): string {
  const raw = String(v ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function widgetDataToCsv(title: string, data: WidgetData): string | null {
  switch (data.kind) {
    case "metric":
      return ["Label,Value,Status", [dashCsvCell(data.label || title), dashCsvCell(data.value), dashCsvCell(data.status)].join(",")].join("\n");
    case "chart": {
      if (data.points.length > 0 && data.labels.length === 0) {
        return ["Label,X,Y", ...data.points.map((p) => [dashCsvCell(p.label), dashCsvCell(p.x), dashCsvCell(p.y)].join(","))].join("\n");
      }
      const headers = ["Label", ...data.series.map((s) => dashCsvCell(s.name))];
      const rows = data.labels.map((lbl, i) => [dashCsvCell(lbl), ...data.series.map((s) => dashCsvCell(s.values[i] ?? ""))].join(","));
      return [headers.join(","), ...rows].join("\n");
    }
    case "costSummary":
      if (!data.figures) return null;
      return ["Metric,Value", ...data.figures.map((f) => [dashCsvCell(f.label), dashCsvCell(f.value)].join(","))].join("\n");
    case "quality":
      if (!data.summary) return null;
      return ["Check,Status,Detail", ...data.summary.checks.map((c) => [dashCsvCell(c.name), dashCsvCell(c.status), dashCsvCell(c.detail ?? "")].join(","))].join("\n");
    case "sCurve": {
      const sc = data.data;
      if (!sc?.periods.length) return null;
      return [
        "Period,End,Planned,Baseline",
        ...sc.periods.map((p, i) => [dashCsvCell(p.label), dashCsvCell(p.end), dashCsvCell(sc.planned[i] ?? ""), dashCsvCell(sc.baseline[i] ?? "")].join(",")),
      ].join("\n");
    }
    case "designApprovals":
      return [
        "Status,Count",
        ["Approved", dashCsvCell(data.approved)].join(","),
        ["Revise", dashCsvCell(data.revise)].join(","),
        ["Hold", dashCsvCell(data.hold)].join(","),
        ["Pending", dashCsvCell(data.pending)].join(","),
        ["Total", dashCsvCell(data.total)].join(","),
      ].join("\n");
    case "submittalReadiness":
      return [
        "Bucket,Count",
        ...data.buckets.map((b) => [dashCsvCell(b.label), dashCsvCell(b.count)].join(",")),
        ["Total", dashCsvCell(data.total)].join(","),
      ].join("\n");
    case "workbookSummary":
      return [
        "Variable,Value",
        ...data.kpis.map((k) => [dashCsvCell(k.name), dashCsvCell(k.value)].join(",")),
        ...data.costSplit.map((c) => [dashCsvCell(`Cost Split: ${c.label}`), dashCsvCell(c.amount)].join(",")),
        ...(data.carbonSummary
          ? [
              [dashCsvCell("6D Embodied Carbon (tCO2e)"), dashCsvCell(data.carbonSummary.totalTCo2e)].join(","),
              ...(data.carbonSummary.lowCarbonTCo2e !== null
                ? [[dashCsvCell("Low-Carbon Alt (tCO2e)"), dashCsvCell(data.carbonSummary.lowCarbonTCo2e)].join(",")]
                : []),
            ]
          : []),
      ].join("\n");
    default:
      return null;
  }
}

/**
 * §12.2 — a dashboard, open. Every number comes from `engine/dashboard.ts` through the same inputs
 * the `dashboard.data` action and the printed page use (`conductor/dashboardInputs.ts`).
 *
 * ⚠ An overlay, like the report view and the output preview, and at their layer (60) for their
 * reason. ⚠ It recomputes from the store on every render, so it is LIVE (§12.2: "an embedded
 * report, live"; "a live Gantt") — a frozen dashboard is §12.3's snapshot, a deliberate act.
 */
export function DashboardView() {
  const { t, tr } = useT();
  const openId = useDashboardViewStore((s) => s.openId);
  const open = useDashboardViewStore((s) => s.open);
  const close = useDashboardViewStore((s) => s.close);
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const dashboards = sheet.dashboards ?? [];
  const deckActive = usePresentationDeckStore((s) => s.active);
  const isStarterMode = openId === "__starter__";
  const dashboard = !isStarterMode ? (dashboards.find((d) => d.id === openId) ?? null) : null;

  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [editing, setEditing] = useState(false);
  const [showGallery, setShowGallery] = useState(false);
  const [configIndex, setConfigIndex] = useState<number | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [crossFilter, setCrossFilter] = useState<CrossFilter | null>(null);
  const [globalFilter, setGlobalFilter] = useState<DashboardGlobalFilter>({});
  const [dashTab, setDashTab] = useState<DashboardRibbonTab>("filter");
  const [ribbonCollapsed, setRibbonCollapsed] = useState(false);

  useEffect(() => {
    setCrossFilter(null);
    setGlobalFilter({});
    setConfigIndex(null);
    setShowGallery(false);
    setNote(null);
    setTitleDraft(dashboard?.name ?? "");
  }, [openId, dashboard?.id]);

  useEffect(() => {
    if (dashboard && !editing) setTitleDraft(dashboard.name);
  }, [dashboard?.name, editing]);

  const ownerOptions = useMemo(() => {
    const names = new Set<string>();
    const ownerCols = sheet.columns.filter((c) => c.system === "owner" || c.type === "contact");
    for (const row of sheet.rows) {
      for (const c of ownerCols) {
        const v = row.cells[c.id];
        if (typeof v === "string" && v.trim()) names.add(v.trim());
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [sheet.columns, sheet.rows]);

  const hasGlobalFilter = Boolean(
    globalFilter.text?.trim() ||
      globalFilter.owner?.trim() ||
      globalFilter.startFrom?.trim() ||
      globalFilter.finishTo?.trim() ||
      globalFilter.criticalOnly,
  );

  const data = useMemo(
    () =>
      dashboard
        ? dashboardData(dashboard, { ...dashboardInputsFor(sheet, derived, dashboard.id, sheets), crossFilter, globalFilter })
        : null,
    [dashboard, sheet, derived, sheets, crossFilter, globalFilter],
  );

  useEffect(() => {
    if (!openId) return;
    const before = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      // ⚠ Only while it is the modal on top — `isTopModalNow`; else the key is left for the one that is.
      if (e.key === "Escape" && isTopModalNow(dialogRef.current)) {
        if (configIndex !== null) {
          setConfigIndex(null);
          return;
        }
        if (showGallery) {
          setShowGallery(false);
          return;
        }
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const back = before && before !== document.body && document.contains(before) ? before : document.querySelector<HTMLElement>(".grid-root");
      back?.focus();
    };
  }, [openId, close, configIndex, showGallery]);

  // ⚠ Focus in on open and kept in by Tab — the grid behind is live (`modalFocus.ts`).
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open: !!openId });

  if (!openId) return null;

  const persistDashboard = async (next: { id?: string; name: string; columns: number; widgets: Record<string, unknown>[] }) => {
    const r = await conductor.dispatch("dashboard.save", next);
    const res = (r.ok ? r.result : { error: r.error }) as { saved?: string; error?: string };
    if (res.error) {
      setNote({ text: res.error, error: true });
      return null;
    }
    setNote(null);
    return res.saved ?? null;
  };

  const createFromStarter = async (spec: { name: string; columns: number; widgets: Record<string, unknown>[] }, startEditing = false) => {
    const savedId = await persistDashboard(spec);
    if (savedId) {
      setEditing(startEditing);
      setShowGallery(startEditing && spec.widgets.length === 0);
      open(savedId);
    }
  };

  const mutateWidgets = async (widgets: Record<string, unknown>[], columns = dashboard?.columns ?? 3, name = dashboard?.name ?? "Dashboard") => {
    if (!dashboard) return;
    await persistDashboard({ id: dashboard.id, name, columns, widgets });
  };

  const moveWidget = (from: number, to: number) => {
    if (!dashboard || from === to || to < 0 || to >= dashboard.widgets.length) return;
    const next = [...(dashboard.widgets as unknown as Record<string, unknown>[])];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    if (configIndex === from) setConfigIndex(to);
    void mutateWidgets(next);
  };

  const toggleCrossFilter = (widgetId: string, rawWidget: Widget | undefined, clickedValue: string) => {
    if (!rawWidget || rawWidget.kind !== "chart") return;
    setCrossFilter((prev) =>
      prev && prev.column === rawWidget.category && prev.value === clickedValue && prev.sourceWidgetId === widgetId
        ? null
        : { column: rawWidget.category, value: clickedValue, sourceWidgetId: widgetId },
    );
  };

  const showStarterView = isStarterMode || (!dashboard && dashboards.length === 0);

  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={dashboard ? `Dashboard: ${dashboard.name}` : "Dashboard"} data-dashboard-view style={backdrop} onClick={close}>
      <div style={frame} onClick={(e) => e.stopPropagation()}>
        {(() => {
          const filterCount =
            (globalFilter.text?.trim() ? 1 : 0) +
            (globalFilter.owner?.trim() ? 1 : 0) +
            (globalFilter.startFrom?.trim() ? 1 : 0) +
            (globalFilter.finishTo?.trim() ? 1 : 0) +
            (globalFilter.criticalOnly ? 1 : 0);
          const showTabs = !showStarterView && Boolean(dashboard);
          const trayOpen = showTabs && !ribbonCollapsed;
          const dashTabsMeta: readonly [DashboardRibbonTab, string, RibbonIconName, number][] = [
            ["filter", tr("Filter"), "filter", filterCount],
            ["layout", tr("Layout"), "dashboard", editing ? 1 : 0],
            ["export", tr("Export"), "export", 0],
          ];
          return (
            <div data-board-ribbon="true" data-ribbon-open={trayOpen ? "true" : "false"} style={{ borderTopLeftRadius: "inherit", borderTopRightRadius: "inherit" }}>
              <div data-ribbon-tabs="true">
                <div data-ribbon-strip-item="true">
                  {dashboards.length > 0 && !showStarterView && dashboard ? (
                    editing ? (
                      <input
                        aria-label="Dashboard title"
                        value={titleDraft}
                        onChange={(e) => setTitleDraft(e.target.value)}
                        onBlur={() => {
                          const trimmed = titleDraft.trim();
                          if (trimmed && trimmed !== dashboard.name) {
                            void mutateWidgets(dashboard.widgets as unknown as Record<string, unknown>[], dashboard.columns, trimmed);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        }}
                        style={{ ...inlineInput, fontSize: 13, fontWeight: 600, width: 200, height: 24 }}
                      />
                    ) : (
                      <Select
                        ariaLabel="Switch dashboard"
                        value={dashboard.id}
                        options={dashboards.map((d: Dashboard) => ({ value: d.id, label: d.name }))}
                        onChange={(id) => id && open(id)}
                      />
                    )
                  ) : (
                    <strong style={{ fontSize: 13, display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <RibbonIcon name="dashboard" />
                      <span>{showStarterView ? "Create Dashboard" : dashboard?.name ?? "Dashboard"}</span>
                    </strong>
                  )}
                  {data && <span style={{ color: "var(--text-dim)", fontSize: 11, whiteSpace: "nowrap" }}>{data.scope}</span>}
                </div>
                {showTabs && (
                  <div
                    role="tablist"
                    aria-label={tr("Dashboard ribbon")}
                    data-ribbon-tablist="true"
                    onKeyDown={(e) =>
                      onRibbonTabListKeyDown(e, DASHBOARD_RIBBON_TABS, dashTab, (next) => {
                        setDashTab(next);
                        setRibbonCollapsed(false);
                      })
                    }
                  >
                    {dashTabsMeta.map(([id, label, icon, badge]) => {
                      const isOpen = trayOpen && dashTab === id;
                      const isRemembered = ribbonCollapsed && dashTab === id;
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
                              setDashTab(id);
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
                  {note && <span style={{ fontSize: 11, color: note.error ? "var(--danger)" : "var(--text-dim)" }}>{note.text}</span>}
                  {!showStarterView && (
                    <button type="button" data-ribbon-btn="" onClick={() => (setEditing(false), open("__starter__"))}>
                      <RibbonIcon name="plus" size={12} />
                      <span>New</span>
                    </button>
                  )}
                  {showStarterView && dashboards.length > 0 && (
                    <button type="button" data-ribbon-btn="" onClick={() => open(dashboards[0].id)}>
                      <RibbonIcon name="chevronLeft" size={12} />
                      <span>Back to dashboards</span>
                    </button>
                  )}
                  {showTabs && (
                    <button
                      type="button"
                      data-ribbon-btn={editing ? "primary" : ""}
                      aria-pressed={editing}
                      onClick={() => {
                        const next = !editing;
                        setEditing(next);
                        setConfigIndex(null);
                        if (next) {
                          setDashTab("layout");
                          setRibbonCollapsed(false);
                        }
                      }}
                    >
                      <RibbonIcon name="style" size={12} />
                      <span>{editing ? "Done editing" : "Edit layout"}</span>
                    </button>
                  )}
                  <button type="button" data-ribbon-btn="" onClick={close}>
                    <RibbonIcon name="clear" size={11} />
                    <span>{t("common.close")}</span>
                  </button>
                  {showTabs && (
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

              {trayOpen && dashboard && (
                <div
                  key={dashTab}
                  data-ribbon-tray="true"
                  role="tabpanel"
                  aria-label={tr(dashTab === "filter" ? "Filter" : dashTab === "layout" ? "Layout" : "Export")}
                >
                  {dashTab === "filter" && (!deckActive || hasGlobalFilter) && (
                    <div data-dashboard-filter-bar style={{ display: "contents" }}>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <div data-ribbon-search="true">
                            <RibbonIcon name="search" size={12} />
                            <input
                              type="search"
                              aria-label="Filter dashboard tasks"
                              data-dashboard-filter-text
                              placeholder={tr("Filter tasks…")}
                              value={globalFilter.text ?? ""}
                              onChange={(e) => setGlobalFilter((g) => ({ ...g, text: e.target.value }))}
                              style={{ width: 150 }}
                            />
                          </div>
                          {ownerOptions.length > 0 && (
                            <div style={{ width: 145 }}>
                              <Select
                                ariaLabel="Filter dashboard by owner"
                                value={globalFilter.owner ?? ""}
                                options={[{ value: "", label: tr("All owners") }, ...ownerOptions.map((o) => ({ value: o, label: o }))]}
                                onChange={(v) => setGlobalFilter((g) => ({ ...g, owner: v }))}
                              />
                            </div>
                          )}
                        </div>
                        <div data-ribbon-group-label="true">{tr("Search & Owner")}</div>
                      </div>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--text-dim)" }}>
                            <span>{tr("From")}</span>
                            <input
                              type="date"
                              aria-label="Dashboard filter start date"
                              data-dashboard-filter-from
                              value={globalFilter.startFrom ?? ""}
                              onChange={(e) => setGlobalFilter((g) => ({ ...g, startFrom: e.target.value }))}
                              style={{ ...inlineInput, width: 120, fontSize: 11, height: 24, padding: "0 5px" }}
                            />
                          </label>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--text-dim)" }}>
                            <span>{tr("To")}</span>
                            <input
                              type="date"
                              aria-label="Dashboard filter finish date"
                              data-dashboard-filter-to
                              value={globalFilter.finishTo ?? ""}
                              onChange={(e) => setGlobalFilter((g) => ({ ...g, finishTo: e.target.value }))}
                              style={{ ...inlineInput, width: 120, fontSize: 11, height: 24, padding: "0 5px" }}
                            />
                          </label>
                        </div>
                        <div data-ribbon-group-label="true">{tr("Date Range")}</div>
                      </div>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <button
                            type="button"
                            data-ribbon-btn="pill"
                            data-dashboard-filter-critical
                            aria-pressed={Boolean(globalFilter.criticalOnly)}
                            onClick={() => setGlobalFilter((g) => ({ ...g, criticalOnly: !g.criticalOnly }))}
                          >
                            {tr("Critical only")}
                          </button>
                          {hasGlobalFilter && (
                            <>
                              <button
                                type="button"
                                data-ribbon-btn="primary"
                                data-dashboard-apply-grid
                                onClick={() => {
                                  const query = (globalFilter.text?.trim() || globalFilter.owner?.trim() || "").trim();
                                  if (query) void conductor.dispatch("view.filter", { search: query });
                                  if (globalFilter.criticalOnly) void conductor.dispatch("view.criticalOnly", { on: true });
                                  close();
                                }}
                              >
                                {tr("Apply to Grid")}
                              </button>
                              <button type="button" data-ribbon-btn="" onClick={() => setGlobalFilter({})}>
                                <RibbonIcon name="clear" size={11} />
                                <span>{tr("Clear")}</span>
                              </button>
                            </>
                          )}
                        </div>
                        <div data-ribbon-group-label="true">{tr("Focus")}</div>
                      </div>
                    </div>
                  )}

                  {dashTab === "layout" && (
                    <>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <Select
                            ariaLabel="Dashboard columns"
                            value={String(dashboard.columns)}
                            options={["1", "2", "3", "4"].map((c) => ({ value: c, label: `${c} col${c === "1" ? "" : "s"}` }))}
                            onChange={(c) => void mutateWidgets(dashboard.widgets as unknown as Record<string, unknown>[], Number(c))}
                          />
                          {[
                            [2, "Executive 2×"],
                            [3, "Balanced 3×"],
                            [4, "Dense 4×"],
                          ].map(([cols, label]) => (
                            <button
                              key={String(cols)}
                              type="button"
                              data-ribbon-btn=""
                              data-dashboard-layout-preset={cols}
                              aria-pressed={dashboard.columns === cols}
                              onClick={() => void mutateWidgets(dashboard.widgets as unknown as Record<string, unknown>[], Number(cols))}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <div data-ribbon-group-label="true">{tr("Columns & Presets")}</div>
                      </div>
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <button
                            type="button"
                            data-ribbon-btn="primary"
                            aria-expanded={showGallery}
                            onClick={() => {
                              if (!editing) setEditing(true);
                              setShowGallery((v) => !v);
                            }}
                          >
                            <RibbonIcon name="plus" size={12} />
                            <span>Add widget</span>
                          </button>
                        </div>
                        <div data-ribbon-group-label="true">{tr("Widgets")}</div>
                      </div>
                    </>
                  )}

                  {dashTab === "export" && (
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <TakeSnapshot key={dashboard.id} source="dashboard" id={dashboard.id} sourceName={dashboard.name} />
                        <button type="button" data-ribbon-btn="" onClick={() => void exportDashboardFile("pdf", dashboard.id, dashboard.name, setNote)}>
                          <RibbonIcon name="pdf" />
                          <span>{tr("Export as PDF…")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-testid="dashboard-export-pptx"
                          onClick={() => void exportDashboardFile("pptx", dashboard.id, dashboard.name, setNote)}
                        >
                          <RibbonIcon name="present" />
                          <span>{tr("Export as PPTX…")}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Deliverables")}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {showStarterView && (
          <div data-dashboard-starters tabIndex={0} role="region" aria-label="Dashboard starters" style={{ overflow: "auto", flex: 1, padding: 18, display: "grid", gap: 16, alignContent: "start" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 16 }}>Choose a 1-click starter or begin blank</h2>
                <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--text-dim)" }}>
                  Starters auto-wire widgets to this sheet&rsquo;s existing columns and can be customized visually right on the canvas.
                </p>
              </div>
              <button
                className="tool"
                onClick={() =>
                  void createFromStarter(
                    {
                      name: uniqueDashboardName("Custom Dashboard", dashboards.map((d) => d.name)),
                      columns: 3,
                      widgets: [],
                    },
                    true,
                  )
                }
              >
                Start blank…
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
              {DASHBOARD_STARTERS.map((s) => (
                <div key={s.id} data-starter-card={s.id} style={{ ...card, display: "flex", flexDirection: "column", gap: 8, padding: 14 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>{s.title}</strong>
                  </div>
                  <p style={{ margin: 0, fontSize: 12, color: "var(--text-dim)", flex: 1, lineHeight: 1.45 }}>{s.description}</p>
                  <button
                    className="btn"
                    onClick={() => void createFromStarter(s.build({ columns: sheet.columns, scheduleEnabled: sheet.scheduleEnabled }, dashboards.map((d) => d.name)), false)}
                  >
                    Create &amp; open
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {!showStarterView && !dashboard && <p style={{ padding: 14 }}>That dashboard is no longer on this schedule.</p>}

        {!showStarterView && dashboard && editing && showGallery && (
          <div data-widget-gallery tabIndex={0} role="region" aria-label="Widget gallery" style={{ padding: "10px 14px", borderBottom: "1px solid var(--border)", background: "var(--bg-panel)", maxHeight: 220, overflowY: "auto" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
              <strong style={{ fontSize: 12 }}>Add a widget to “{dashboard.name}”</strong>
              <button className="tool" onClick={() => setShowGallery(false)}>
                Hide gallery
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 8 }}>
              {WIDGET_KIND_CATALOG.map((k) => (
                <button
                  key={k.kind}
                  data-add-widget-kind={k.kind}
                  className="tool"
                  style={{ textAlign: "left", padding: "8px 10px", display: "grid", gap: 2, height: "auto", whiteSpace: "normal", border: "1px solid var(--border)", borderRadius: 4 }}
                  onClick={() => {
                    const nextWidget = defaultWidgetForKind(k.kind, { columns: sheet.columns, scheduleEnabled: sheet.scheduleEnabled });
                    const nextWidgets = [...(dashboard.widgets as unknown as Record<string, unknown>[]), nextWidget];
                    setShowGallery(false);
                    setConfigIndex(nextWidgets.length - 1);
                    void mutateWidgets(nextWidgets);
                  }}
                >
                  <strong style={{ fontSize: 12 }}>{k.label}</strong>
                  <span style={{ fontSize: 10, color: "var(--text-dim)", lineHeight: 1.35 }}>{k.summary}</span>
                </button>
              ))}
            </div>
          </div>
        )}



        {!showStarterView && dashboard && crossFilter && (
          <div
            role="status"
            data-cross-filter-bar
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 8,
              padding: "6px 14px",
              borderBottom: "1px solid var(--border)",
              background: "var(--bg-panel)",
              fontSize: 12,
            }}
          >
            <span>
              Filtered by <strong>{crossFilter.column}</strong> = <strong>&ldquo;{crossFilter.value}&rdquo;</strong>
            </span>
            <button
              className="btn"
              onClick={() => {
                void conductor.dispatch("view.filter", { search: crossFilter.value });
                close();
              }}
            >
              Show matching rows in Grid
            </button>
            <button className="tool" onClick={() => setCrossFilter(null)}>
              Clear filter
            </button>
          </div>
        )}

        {!showStarterView && dashboard && data && (
          <div tabIndex={0} role="region" aria-label="Dashboard widgets" style={{ overflow: "auto", flex: 1, padding: 14, paddingBottom: deckActive ? 82 : 14, display: "grid", gap: 14, gridTemplateColumns: `repeat(${data.columns}, minmax(0, 1fr))`, alignContent: "start" }}>
            {data.widgets.length === 0 && (
              <div style={{ gridColumn: `span ${data.columns}`, padding: 24, border: "1px dashed var(--border)", borderRadius: 6, textAlign: "center", color: "var(--text-dim)" }}>
                <p style={{ margin: "0 0 10px" }}>This dashboard has no widgets yet.</p>
                <button className="btn" onClick={() => (setEditing(true), setShowGallery(true))}>
                  + Add your first widget
                </button>
              </div>
            )}
            {data.widgets.map((w, idx) => {
              const rawWidget = dashboard.widgets[idx] as Widget | undefined;
              const isConfigOpen = editing && configIndex === idx;
              const visibleNotes = editing
                ? w.data.notes
                : w.data.notes.filter((n) => !n.startsWith("No trend yet"));
              return (
                <section
                  key={w.id}
                  className="dashboard-widget-card"
                  data-widget={w.data.kind}
                  draggable={editing && configIndex === null}
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => {
                    if (editing && dragIndex !== null && dragIndex !== idx) e.preventDefault();
                  }}
                  onDrop={() => {
                    if (editing && dragIndex !== null) moveWidget(dragIndex, idx);
                    setDragIndex(null);
                  }}
                  onDragEnd={() => setDragIndex(null)}
                  style={{
                    ...card,
                    gridColumn: `span ${Math.min(w.span, data.columns)}`,
                    outline: isConfigOpen ? "2px solid var(--accent)" : undefined,
                  }}
                >
                  {editing && (
                    <div
                      data-widget-edit-bar
                      style={{
                        display: "flex",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 4,
                        paddingBottom: 6,
                        marginBottom: 8,
                        borderBottom: "1px solid var(--border)",
                        fontSize: 11,
                      }}
                    >
                      <span title="Drag card to reorder" style={{ cursor: "grab", color: "var(--text-dim)", paddingRight: 4 }}>
                        ⋮⋮
                      </span>
                      <button className="tool" aria-label={`Move widget ${idx + 1} left`} disabled={idx === 0} onClick={() => moveWidget(idx, idx - 1)}>
                        ←
                      </button>
                      <button className="tool" aria-label={`Move widget ${idx + 1} right`} disabled={idx === data.widgets.length - 1} onClick={() => moveWidget(idx, idx + 1)}>
                        →
                      </button>
                      {[1, 2, 3, 4].map((span) => (
                        <button
                          key={span}
                          className={w.span === span ? "btn" : "tool"}
                          aria-label={`Set widget ${idx + 1} span ${span}`}
                          aria-pressed={w.span === span}
                          onClick={() => {
                            const next = (dashboard.widgets as unknown as Record<string, unknown>[]).map((item, j) => (j === idx ? { ...item, span } : item));
                            void mutateWidgets(next);
                          }}
                        >
                          {span}×
                        </button>
                      ))}
                      <span style={{ flex: 1 }} />
                      <button
                        type="button"
                        className="tool"
                        data-widget-duplicate={idx}
                        aria-label={`Duplicate widget ${idx + 1}`}
                        onClick={() => {
                          const raw = dashboard.widgets[idx] as unknown as Record<string, unknown> | undefined;
                          if (!raw) return;
                          const copy = { ...JSON.parse(JSON.stringify(raw)), id: `w_${Date.now().toString(36)}_${idx}` };
                          const next = [...(dashboard.widgets as unknown as Record<string, unknown>[])];
                          next.splice(idx + 1, 0, copy);
                          void mutateWidgets(next);
                        }}
                      >
                        Duplicate
                      </button>
                      <button
                        className={isConfigOpen ? "btn" : "tool"}
                        aria-label={`Configure widget ${idx + 1}`}
                        aria-expanded={isConfigOpen}
                        onClick={() => setConfigIndex(isConfigOpen ? null : idx)}
                      >
                        ⚙ Configure
                      </button>
                      <button
                        className="tool"
                        aria-label={`Remove widget ${idx + 1}`}
                        onClick={() => {
                          setConfigIndex(null);
                          void mutateWidgets((dashboard.widgets as unknown as Record<string, unknown>[]).filter((_, j) => j !== idx));
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  )}

                  {isConfigOpen && rawWidget && (
                    <WidgetConfigForm
                      widget={rawWidget as unknown as Record<string, unknown>}
                      sheetColumns={sheet.columns.map((c) => c.name)}
                      reports={(sheet.reports ?? []).map((r) => ({ value: r.id, label: r.name }))}
                      onApply={(updated) => {
                        const next = (dashboard.widgets as unknown as Record<string, unknown>[]).map((item, j) => (j === idx ? updated : item));
                        void mutateWidgets(next);
                      }}
                      onDone={() => setConfigIndex(null)}
                    />
                  )}

                  {(w.title || widgetDataToCsv(w.title, w.data)) && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6, margin: "0 0 8px" }}>
                      {w.title && <h3 style={{ margin: 0, fontSize: 12, fontWeight: 600, flex: 1 }}>{w.title}</h3>}
                      {widgetDataToCsv(w.title, w.data) && (
                        <button
                          type="button"
                          className="tool dashboard-widget-hover-action"
                          data-widget-export-csv={idx}
                          style={{ fontSize: 10, padding: "1px 6px" }}
                          onClick={async () => {
                            const csv = widgetDataToCsv(w.title, w.data);
                            if (!csv) return;
                            const written = await saveArtifact({
                              defaultName: `${fileStem(w.title || `widget-${idx + 1}`)}.csv`,
                              data: csv,
                              mime: "text/csv;charset=utf-8",
                              format: ARTIFACT_FORMATS.csv,
                              title: "Export widget CSV",
                            });
                            setNote(written ? { text: `Exported ${w.title || "widget"} CSV.` } : { text: "Export cancelled." });
                          }}
                        >
                          CSV
                        </button>
                      )}
                    </div>
                  )}
                  <WidgetBody
                    data={w.data}
                    onChartElementClick={w.data.kind === "chart" ? (label) => toggleCrossFilter(w.id, rawWidget, label) : undefined}
                    onDrilldown={
                      w.data.kind === "quality"
                        ? () => {
                            close();
                            openPanel("quality");
                          }
                        : w.data.kind === "metric"
                          ? () => {
                              if (rawWidget?.kind === "metric" && rawWidget.source.reportId) {
                                close();
                                useReportViewStore.getState().open(rawWidget.source.reportId);
                              } else {
                                const query = (globalFilter.text?.trim() || globalFilter.owner?.trim() || "").trim();
                                if (query) void conductor.dispatch("view.filter", { search: query });
                                if (globalFilter.criticalOnly) void conductor.dispatch("view.criticalOnly", { on: true });
                                close();
                              }
                            }
                          : undefined
                    }
                    drilldownLabel={
                      w.data.kind === "quality"
                        ? tr("Inspect checks →")
                        : w.data.kind === "metric"
                          ? rawWidget?.kind === "metric" && rawWidget.source.reportId
                            ? tr("Open report →")
                            : tr("View in Grid →")
                          : undefined
                    }
                  />
                  {w.data.kind === "chart" && (
                    <div className="dashboard-widget-hover-action" style={{ marginTop: 4, fontSize: 10, color: "var(--text-dim)" }}>
                      Click any bar or slice to filter the dashboard.
                    </div>
                  )}
                  {visibleNotes.length > 0 && (
                    <ul style={{ margin: "8px 0 0", paddingLeft: 16, color: "var(--text-dim)", fontSize: 10 }}>
                      {visibleNotes.map((n) => (
                        <li key={n}>{n}</li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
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
export function WidgetBody({
  data,
  frozenGanttSvg,
  onChartElementClick,
  onDrilldown,
  drilldownLabel,
}: {
  data: WidgetData;
  frozenGanttSvg?: string | null;
  onChartElementClick?: (label: string) => void;
  onDrilldown?: () => void;
  drilldownLabel?: string;
}) {
  switch (data.kind) {
    case "metric":
      return (
        <div>
          <div
            data-metric-status={data.status}
            style={{ fontSize: 32, fontWeight: 700, letterSpacing: "-0.02em", color: data.status === "bad" ? "var(--danger)" : data.status === "good" ? "var(--success, #3a9c5a)" : "var(--text)" }}
          >
            {data.value || "—"}
          </div>
          <div style={{ color: "var(--text-dim)", fontSize: 11 }}>{data.label}</div>
          {data.trend && (
            <div data-metric-trend={data.trend.direction} style={{ fontSize: 11, marginTop: 4 }}>
              {data.trend.direction === "up" ? "▲" : data.trend.direction === "down" ? "▼" : "▶"} {data.trend.text ?? `${data.trend.delta > 0 ? "+" : ""}${Math.round(data.trend.delta * 100) / 100}`} since {data.trend.since}
            </div>
          )}
          {onDrilldown && drilldownLabel && (
            <button type="button" className="tool dashboard-widget-hover-action" data-widget-drilldown="metric" onClick={onDrilldown} style={{ marginTop: 6, fontSize: 10 }}>
              {drilldownLabel}
            </button>
          )}
        </div>
      );
    case "chart":
      return data.labels.length || data.points.length ? (
        <ChartCanvas
          config={chartConfig(data, SERIES_COLOURS)}
          label={`${data.chart} chart`}
          onElementClick={onChartElementClick ? (_idx, label) => label && onChartElementClick(label) : undefined}
        />
      ) : (
        <Empty />
      );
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
          {onDrilldown && drilldownLabel && (
            <button type="button" className="tool dashboard-widget-hover-action" data-widget-drilldown="quality" onClick={onDrilldown} style={{ marginTop: 6, fontSize: 10 }}>
              {drilldownLabel}
            </button>
          )}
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
    case "designApprovals":
      return <DesignApprovalsWidget data={data} />;
    case "submittalReadiness":
      return <SubmittalReadinessWidget data={data} />;
    case "workbookSummary":
      return <WorkbookSummaryWidget data={data} />;
  }
}

/**
 * Export the dashboard to PDF or PPTX through the shared save path (desktop chooser
 * or browser download) and report the written path or cancellation.
 */
async function exportDashboardFile(
  kind: "pdf" | "pptx",
  dashboardId: string,
  name: string,
  setNote: (n: { text: string; error?: boolean } | null) => void,
) {
  const action = kind === "pptx" ? "dashboard.exportPptx" : "dashboard.exportPdf";
  const r = await conductor.dispatch(action, { dashboardId });
  const res = (r.ok ? r.result : { error: r.error }) as { base64?: string; error?: string };
  if (!res.base64) return setNote({ text: res.error ?? "The dashboard could not be exported.", error: true });
  const bin = atob(res.base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const mime =
    kind === "pptx"
      ? "application/vnd.openxmlformats-officedocument.presentationml.presentation"
      : "application/pdf";
  const format = kind === "pptx" ? ARTIFACT_FORMATS.pptx : ARTIFACT_FORMATS.pdf;
  try {
    const written = await saveArtifact({
      defaultName: `${fileStem(name)}.${kind}`,
      data: bytes,
      mime,
      format,
      title: "Export dashboard",
    });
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
    void conductor.dispatch("output.exportSvg", { ...(templateId ? { templateId } : {}), page: 1, compactGrid: true }).then((r) => {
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

function DesignApprovalsWidget({ data }: { data: Extract<WidgetData, { kind: "designApprovals" }> }) {
  const { tr } = useT();
  const pct = data.approvalRate === null ? "—" : `${Math.round(data.approvalRate * 100)}%`;
  const chips: { key: string; label: string; count: number; color: string }[] = [
    { key: "approved", label: tr("Approved"), count: data.approved, color: "#16a34a" },
    { key: "revise", label: tr("Revise"), count: data.revise, color: "#d97706" },
    { key: "hold", label: tr("Hold"), count: data.hold, color: "#dc2626" },
    { key: "pending", label: tr("Pending"), count: data.pending, color: "var(--text-dim)" },
  ];
  return (
    <div data-widget-design-approvals style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
        <span style={{ fontSize: 30, fontWeight: 700, letterSpacing: "-0.02em", color: data.approved > 0 ? "var(--success, #3a9c5a)" : "var(--text)" }}>
          {pct}
        </span>
        <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
          {data.approved}/{data.total} {tr("approved")}
        </span>
      </div>
      {data.total > 0 && (
        <div style={{ display: "flex", height: 8, borderRadius: 999, overflow: "hidden", background: "var(--bg-app)" }}>
          {chips
            .filter((c) => c.count > 0)
            .map((c) => (
              <div
                key={c.key}
                title={`${c.label}: ${c.count}`}
                style={{ width: `${(c.count / data.total) * 100}%`, background: c.color }}
              />
            ))}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6 }}>
        {chips.map((c) => (
          <div
            key={c.key}
            style={{
              padding: "4px 6px",
              borderRadius: 6,
              background: "var(--bg-app)",
              border: "1px solid var(--border)",
              fontSize: 10,
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 13, color: c.color, fontVariantNumeric: "tabular-nums" }}>{c.count}</div>
            <div style={{ color: "var(--text-dim)" }}>{c.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function WorkbookSummaryWidget({ data }: { data: Extract<WidgetData, { kind: "workbookSummary" }> }) {
  const { tr } = useT();
  const splitTotal = data.costSplit.reduce((s, x) => s + x.amount, 0);
  const splitColors = ["#2563eb", "#16a34a", "#d97706", "#7c3aed"];
  return (
    <div data-widget-workbook-summary style={{ display: "grid", gap: 8 }}>
      {data.kpis.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 6 }}>
          {data.kpis.map((k) => (
            <div
              key={k.name}
              style={{
                padding: "5px 7px",
                borderRadius: 5,
                border: `1px solid ${k.computed ? "var(--accent)" : "var(--border)"}`,
                background: k.computed ? "color-mix(in srgb, var(--accent) 8%, transparent)" : "var(--bg-app)",
              }}
            >
              <div style={{ fontSize: 10, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {k.name}
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{k.value}</div>
            </div>
          ))}
        </div>
      )}
      {data.costSplit.length > 0 && splitTotal > 0 && (
        <div style={{ display: "grid", gap: 4 }}>
          <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>{tr("5D Cost Split")}</div>
          <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", background: "var(--border)" }}>
            {data.costSplit.map((seg, i) => (
              <div
                key={seg.label}
                title={`${seg.label}: ${seg.amount.toLocaleString()} (${Math.round((seg.amount / splitTotal) * 100)}%)`}
                style={{ width: `${(seg.amount / splitTotal) * 100}%`, background: splitColors[i % splitColors.length] }}
              />
            ))}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, fontSize: 10.5, color: "var(--text-dim)" }}>
            {data.costSplit.map((seg, i) => (
              <span key={seg.label} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <span style={{ width: 7, height: 7, borderRadius: 2, background: splitColors[i % splitColors.length] }} />
                {seg.label} {Math.round((seg.amount / splitTotal) * 100)}%
              </span>
            ))}
          </div>
        </div>
      )}
      {data.carbonSummary && (
        <div
          data-widget-carbon-summary
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            padding: "5px 8px",
            borderRadius: 5,
            border: "1px solid var(--border)",
            background: "var(--bg-app)",
            fontSize: 11,
          }}
        >
          <span style={{ fontWeight: 600, color: "var(--text-dim)" }}>{tr("6D Embodied Carbon")}</span>
          <span style={{ fontVariantNumeric: "tabular-nums" }}>
            <strong>{data.carbonSummary.totalTCo2e.toLocaleString()} tCO2e</strong>
            {data.carbonSummary.lowCarbonTCo2e !== null && (
              <span style={{ marginLeft: 8, color: "#16a34a" }}>
                Low-C: {data.carbonSummary.lowCarbonTCo2e.toLocaleString()} tCO2e
                {data.carbonSummary.savedPct !== null ? ` (-${data.carbonSummary.savedPct}%)` : ""}
              </span>
            )}
          </span>
        </div>
      )}
      {data.scenarios.length > 1 && (
        <div style={{ display: "grid", gap: 3 }}>
          <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>
            {tr("VE Scenarios")} ({data.scenarios[0]?.primaryKpi})
          </div>
          {data.scenarios.map((sc) => (
            <div key={sc.name} style={{ display: "flex", justifyContent: "space-between", fontSize: 11, gap: 6 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sc.name}</span>
              <span style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                <strong>{sc.value}</strong>
                {sc.delta !== null && sc.delta !== 0 && (
                  <span style={{ marginLeft: 5, color: sc.delta < 0 ? "#16a34a" : "#dc2626", fontSize: 10 }}>
                    {sc.delta > 0 ? "+" : ""}
                    {sc.delta.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                    {sc.deltaPct !== null ? ` (${sc.delta > 0 ? "+" : ""}${sc.deltaPct}%)` : ""}
                  </span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SubmittalReadinessWidget({ data }: { data: Extract<WidgetData, { kind: "submittalReadiness" }> }) {
  const { tr } = useT();
  const pct = data.readyRate === null ? "—" : `${Math.round(data.readyRate * 100)}%`;
  const toneColor = (tone: "good" | "warn" | "bad" | "neutral") =>
    tone === "good" ? "#16a34a" : tone === "warn" ? "#d97706" : tone === "bad" ? "#dc2626" : "var(--text-dim)";
  return (
    <div data-widget-submittal-readiness style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
        <span style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.02em", color: data.ready > 0 ? "var(--success, #3a9c5a)" : "var(--text)" }}>
          {pct}
        </span>
        <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
          {data.ready}/{data.total} {tr("ready for issue")}
        </span>
      </div>
      <div style={{ display: "grid", gap: 5 }}>
        {data.buckets.map((b) => {
          const w = data.total > 0 ? Math.round((b.count / data.total) * 100) : 0;
          return (
            <div key={b.label} style={{ display: "grid", gridTemplateColumns: "92px 1fr 28px", alignItems: "center", gap: 8, fontSize: 11 }}>
              <span style={{ color: "var(--text-dim)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {tr(b.label)}
              </span>
              <div style={{ height: 7, borderRadius: 999, background: "var(--bg-app)", overflow: "hidden" }}>
                <div style={{ width: `${w}%`, height: "100%", background: toneColor(b.tone) }} />
              </div>
              <span style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{b.count}</span>
            </div>
          );
        })}
      </div>
      {data.byKind.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
          {data.byKind.map((k) => (
            <span
              key={k.kind}
              style={{
                fontSize: 10,
                padding: "2px 7px",
                borderRadius: 999,
                border: "1px solid var(--border)",
                background: "var(--bg-app)",
                color: "var(--text-dim)",
              }}
            >
              {k.kind}: <strong style={{ color: "var(--text)" }}>{k.count}</strong>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Empty() {
  return <div style={{ color: "var(--text-dim)", fontSize: 11 }}>Nothing to show.</div>;
}

function WidgetConfigForm({
  widget,
  sheetColumns,
  reports,
  onApply,
  onDone,
}: {
  widget: Record<string, unknown>;
  sheetColumns: string[];
  reports: { value: string; label: string }[];
  onApply: (updated: Record<string, unknown>) => void;
  onDone: () => void;
}) {
  const templates = useOutputStore((s) => s.templates);
  const pool = useResourcePoolStore((s) => s.pool);
  const colOptions = sheetColumns.map((n) => ({ value: n, label: n }));
  const sourceOptions = [
    { value: "", label: "Whole sheet" },
    { value: "__all_sheets__", label: "All project sheets" },
    ...reports,
  ];
  const patch = (next: Record<string, unknown>) => onApply({ ...widget, ...next });

  return (
    <div
      data-widget-config
      style={{
        display: "grid",
        gap: 6,
        padding: 8,
        marginBottom: 8,
        borderRadius: 4,
        border: "1px solid var(--border)",
        background: "var(--bg-app)",
        fontSize: 11,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <strong>Widget settings</strong>
        <button className="btn" onClick={onDone}>
          Done
        </button>
      </div>
      <input
        aria-label="Widget title"
        placeholder="Title (optional)"
        value={String(widget.title ?? "")}
        onChange={(e) => patch({ title: e.target.value })}
        style={inlineInput}
      />
      {(widget.kind === "metric" || widget.kind === "chart") && (
        <Select
          ariaLabel="Widget data source"
          value={
            (widget.source as { reportId: string | null; allProjectSheets?: boolean } | undefined)?.allProjectSheets
              ? "__all_sheets__"
              : String((widget.source as { reportId: string | null } | undefined)?.reportId ?? "")
          }
          options={sourceOptions}
          onChange={(v) =>
            patch({
              source:
                v === "__all_sheets__"
                  ? { reportId: null, allProjectSheets: true }
                  : { reportId: v || null },
            })
          }
        />
      )}
      {widget.kind === "metric" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
          <Select ariaLabel="Metric function" value={String(widget.fn ?? "count")} options={REPORT_SUMMARY_FNS.map((f) => ({ value: f, label: f }))} onChange={(v) => patch({ fn: v })} />
          <Select ariaLabel="Metric column" value={String(widget.column ?? sheetColumns[0] ?? "")} options={colOptions} onChange={(v) => patch({ column: v })} />
          <input
            aria-label="Metric green threshold"
            placeholder="Green at…"
            value={widget.good == null ? "" : String(widget.good)}
            onChange={(e) => patch({ good: e.target.value === "" ? null : Number(e.target.value) })}
            style={inlineInput}
          />
          <input
            aria-label="Metric red threshold"
            placeholder="Red at…"
            value={widget.bad == null ? "" : String(widget.bad)}
            onChange={(e) => patch({ bad: e.target.value === "" ? null : Number(e.target.value) })}
            style={inlineInput}
          />
        </div>
      )}
      {widget.kind === "chart" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
          <Select ariaLabel="Chart type" value={String(widget.chart ?? "column")} options={CHART_TYPES.map((t) => ({ value: t, label: t }))} onChange={(v) => patch({ chart: v })} />
          <Select ariaLabel="Chart category column" value={String(widget.category ?? sheetColumns[0] ?? "")} options={colOptions} onChange={(v) => patch({ category: v })} />
          <Select ariaLabel="Chart function" value={String(widget.fn ?? "count")} options={CHART_FNS.map((f) => ({ value: f, label: f }))} onChange={(v) => patch({ fn: v })} />
          <Select ariaLabel="Chart value column" value={String(widget.value ?? sheetColumns[0] ?? "")} options={colOptions} onChange={(v) => patch({ value: v })} />
          {widget.chart === "stacked" && (
            <Select
              ariaLabel="Chart stack series"
              value={String(widget.series ?? "")}
              options={[{ value: "", label: "No split" }, ...colOptions]}
              onChange={(v) => patch({ series: v || null })}
            />
          )}
        </div>
      )}
      {widget.kind === "sCurve" && (
        <Select ariaLabel="S-curve period unit" value={String(widget.unit ?? "month")} options={PERIOD_UNITS.map((u) => ({ value: u, label: `By ${u}` }))} onChange={(v) => patch({ unit: v })} />
      )}
      {(widget.kind === "resourceLoad" ||
        widget.kind === "costSummary" ||
        widget.kind === "earnedValue" ||
        widget.kind === "quality") && (
        <Select
          ariaLabel="Widget scope"
          value={String(widget.scope ?? "activeSheet")}
          options={[
            { value: "activeSheet", label: "This schedule" },
            { value: "allProjectSheets", label: "All project sheets" },
          ]}
          onChange={(v) => patch({ scope: v === "allProjectSheets" ? "allProjectSheets" : undefined })}
        />
      )}
      {widget.kind === "resourceLoad" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
          <Select ariaLabel="Resource load period" value={String(widget.unit ?? "week")} options={RESOURCE_LOAD_UNITS.map((u) => ({ value: u, label: `By ${u}` }))} onChange={(v) => patch({ unit: v })} />
          <Select
            ariaLabel="Resource filter"
            value={String(widget.resourceId ?? "")}
            options={[{ value: "", label: "All resources" }, ...pool.map((r) => ({ value: r.id, label: r.name }))]}
            onChange={(v) => patch({ resourceId: v || null })}
          />
        </div>
      )}
      {widget.kind === "report" && (
        <Select
          ariaLabel="Embedded report"
          value={String(widget.reportId ?? "")}
          options={reports.length ? reports : [{ value: "", label: "No reports saved yet" }]}
          onChange={(v) => patch({ reportId: v })}
        />
      )}
      {widget.kind === "gantt" && (
        <Select
          ariaLabel="Gantt template"
          value={String(widget.templateId ?? "")}
          options={[{ value: "", label: "Default output template" }, ...templates.map((t) => ({ value: t.id, label: t.name }))]}
          onChange={(v) => patch({ templateId: v || null })}
        />
      )}
      {widget.kind === "text" && (
        <>
          <textarea aria-label="Notes text" rows={3} value={String(widget.text ?? "")} onChange={(e) => patch({ text: e.target.value })} style={inlineInput} />
          <input aria-label="Image URL" placeholder="Image URL (optional)" value={String(widget.image ?? "")} onChange={(e) => patch({ image: e.target.value || null })} style={inlineInput} />
        </>
      )}
    </div>
  );
}

const inlineInput: React.CSSProperties = {
  background: "var(--bg-panel)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 12,
  padding: "4px 6px",
  minWidth: 0,
};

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
const card: React.CSSProperties = {
  border: "1px solid var(--border)",
  borderRadius: 10,
  padding: "14px 16px",
  background: "var(--bg-panel)",
  minWidth: 0,
  boxShadow: "0 2px 10px rgba(0, 0, 0, 0.06)",
};
