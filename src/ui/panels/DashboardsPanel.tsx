import { useRef, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useDashboardViewStore } from "../../state/dashboardViewStore";
import { usePortfolioModalStore } from "../../state/portfolioModalStore";
import { useOutputStore } from "../../state/outputStore";
import { conductor } from "../../conductor/actions";
import { Select } from "../../common/Select";
import { CHART_FNS, CHART_TYPES, PERIOD_UNITS, RESOURCE_LOAD_UNITS, type Dashboard } from "../../model/dashboard";
import { DASHBOARD_STARTERS, defaultWidgetForKind, WIDGET_KIND_CATALOG } from "../dashboardWidgetHelper";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { REPORT_SUMMARY_FNS } from "../../model/report";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { specRef } from "../../specRef";
import { OrphanSnapshots, SnapshotList } from "../SnapshotView";
import { useT } from "../../i18n";

/**
 * §12.2 — dashboards: list, write, open.
 *
 * ⚠ Saves and deletes go through the CONDUCTOR (`dashboard.save`, `dashboard.delete`), the door an
 * agent uses, so the validation a person meets is the one an agent meets (invariant 9).
 * ⚠ A widget is edited as plain fields per kind; the dashboard is saved whole.
 */

type Draft = { id?: string; name: string; columns: number; widgets: Record<string, unknown>[] };

const kindLabel = (kind: string) => WIDGET_KIND_CATALOG.find((k) => k.kind === kind)?.label ?? kind;

export function DashboardsPanel() {
  const sheet = useSheetStore((s) => s.sheet);
  const templates = useOutputStore((s) => s.templates);
  const pool = useResourcePoolStore((s) => s.pool);
  const open = useDashboardViewStore((s) => s.open);
  const { t, tr } = useT();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [search, setSearch] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  const dashboards = sheet.dashboards ?? [];
  const dashQuery = search.trim().toLowerCase();
  const visibleDashboards = dashboards.filter((d) => {
    if (!dashQuery) return true;
    const widgetText = d.widgets.map((w) => `${w.kind} ${w.title ?? ""}`).join(" ");
    return `${d.name} ${widgetText}`.toLowerCase().includes(dashQuery);
  });

  const duplicateDashboard = async (d: Dashboard) => {
    const r = await conductor.dispatch("dashboard.save", {
      name: `${d.name} (copy)`,
      columns: d.columns,
      widgets: d.widgets,
    });
    const res = (r.ok ? r.result : { error: r.error }) as { saved?: string; error?: string };
    if (res.error) return setMessage({ text: res.error, error: true });
    setMessage({ text: `Duplicated “${d.name}” as “${d.name} (copy)”.` });
  };

  const commitRename = async (d: Dashboard) => {
    const trimmed = renameText.trim();
    if (!trimmed) return;
    const r = await conductor.dispatch("dashboard.save", {
      id: d.id,
      name: trimmed,
      columns: d.columns,
      widgets: d.widgets,
    });
    const res = (r.ok ? r.result : { error: r.error }) as { saved?: string; error?: string };
    if (res.error) return setMessage({ text: res.error, error: true });
    setRenamingId(null);
    setRenameText("");
    setMessage({ text: `Renamed dashboard to “${trimmed}”.` });
  };

  const exportDashboardsJson = async () => {
    const r = await conductor.dispatch("dashboard.exportJson", {});
    const res = (r.ok ? r.result : { error: String(r.error) }) as { filename?: string; json?: string; count?: number; error?: string };
    if (res.error || typeof res.json !== "string") {
      return setMessage({ text: res.error ?? "Could not export dashboards.", error: true });
    }
    const written = await saveArtifact({
      defaultName: res.filename ?? "dashboards.json",
      data: res.json,
      mime: "application/json;charset=utf-8",
      format: ARTIFACT_FORMATS.json,
      title: tr("Export saved dashboards JSON"),
    });
    setMessage({ text: written ? `Exported ${res.count ?? 0} dashboard${res.count === 1 ? "" : "s"}.` : "Export cancelled." });
  };

  const importDashboardsJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const json = await file.text();
      const r = await conductor.dispatch("dashboard.importJson", { json });
      const res = (r.ok ? r.result : { error: String(r.error) }) as { imported?: number; error?: string };
      if (res.error) return setMessage({ text: res.error, error: true });
      const n = res.imported ?? 0;
      setMessage({ text: n > 0 ? `Imported ${n} dashboard${n === 1 ? "" : "s"}.` : "No valid dashboards found in file.", error: n === 0 });
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : String(e), error: true });
    }
  };
  const names = sheet.columns.map((c) => c.name);
  const nameOptions = names.map((n) => ({ value: n, label: n }));
  const reportOptions = (sheet.reports ?? []).map((r) => ({ value: r.id, label: r.name }));
  const sourceOptions = [
    { value: "", label: "The whole schedule" },
    { value: "__all_sheets__", label: "All project sheets" },
    ...reportOptions,
  ];

  const save = async () => {
    if (!draft) return;
    const r = await conductor.dispatch("dashboard.save", { ...(draft.id ? { id: draft.id } : {}), name: draft.name.trim(), columns: draft.columns, widgets: draft.widgets });
    const res = (r.ok ? r.result : { error: r.error }) as { saved?: string; error?: string };
    if (res.error) return setMessage({ text: res.error, error: true });
    setMessage({ text: `Saved “${draft.name.trim()}”.` });
    setDraft(null);
    if (res.saved) open(res.saved);
  };

  const setWidget = (i: number, patch: Record<string, unknown>) =>
    draft && setDraft({ ...draft, widgets: draft.widgets.map((w, j) => (j === i ? { ...w, ...patch } : w)) });
  const move = (i: number, by: number) => {
    if (!draft) return;
    const ws = [...draft.widgets];
    const [w] = ws.splice(i, 1);
    ws.splice(Math.max(0, Math.min(ws.length, i + by)), 0, w);
    setDraft({ ...draft, widgets: ws });
  };

  return (
    // ⚠ Scrolls itself, like every rail panel — see the same note in `ReportsPanel`.
    <div className="rail-panel-body">
      <div className="rail-card" style={{ gap: 6 }}>
        <div className="rail-card-head">{t("dashboards.title")}{specRef("§12.2")}</div>
        <div style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.45 }}>
          A dashboard covers this schedule only. Dashboards across schedules come with projects.
        </div>
        {!draft && (
          <div style={{ display: "grid", gap: 6 }}>
            <div className="rail-row" style={{ flexWrap: "wrap" }}>
              <button type="button" className="rail-btn rail-btn-primary" onClick={() => open("__starter__")}>
                + {t("dashboards.title")}
              </button>
              <button type="button" className="rail-btn" onClick={() => (setDraft({ name: "", columns: 3, widgets: [] }), setMessage(null))}>
                {t("common.create")}
              </button>
              <button
                type="button"
                className="rail-btn"
                data-open-studio-portfolio
                onClick={() => usePortfolioModalStore.getState().openModal()}
              >
                {tr("Studio Portfolio…")}
              </button>
              <button
                type="button"
                className="rail-btn"
                data-dashboards-export-json
                disabled={dashboards.length === 0}
                onClick={() => void exportDashboardsJson()}
              >
                {tr("Export JSON…")}
              </button>
              <button
                type="button"
                className="rail-btn"
                data-dashboards-import-json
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
                  void importDashboardsJson(file);
                }}
              />
            </div>
            {dashboards.length > 0 && (
              <input
                type="search"
                data-dashboards-search
                aria-label={tr("Search dashboards")}
                placeholder={tr("Search dashboards…")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="rail-input"
              />
            )}
            <div style={{ display: "grid", gap: 4 }}>
              <span style={{ color: "var(--text-dim)", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.4 }}>
                {t("dashboards.starters")}
              </span>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                {DASHBOARD_STARTERS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="rail-btn"
                    title={s.description}
                    onClick={async () => {
                      const spec = s.build({ columns: sheet.columns, scheduleEnabled: sheet.scheduleEnabled }, dashboards.map((d) => d.name));
                      const r = await conductor.dispatch("dashboard.save", spec);
                      const res = (r.ok ? r.result : { error: r.error }) as { saved?: string; error?: string };
                      if (res.error) return setMessage({ text: res.error, error: true });
                      setMessage({ text: `Created “${spec.name}”.` });
                      if (res.saved) open(res.saved);
                    }}
                  >
                    {tr(s.title)}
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
        visibleDashboards.map((d: Dashboard) => {
          const isRenaming = renamingId === d.id;
          return (
            <div key={d.id} className="rail-card" style={{ gap: 6 }}>
              <div data-dashboard-item={d.id} className="rail-row" style={{ flexWrap: "wrap" }}>
                {isRenaming ? (
                  <div className="rail-row" style={{ gap: 4, flex: 1 }}>
                    <input
                      data-dashboard-rename-input={d.id}
                      aria-label={tr("Rename dashboard")}
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void commitRename(d);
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
                      onClick={() => void commitRename(d)}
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
                  <strong style={{ flex: "1 1 90px", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{d.name}</strong>
                )}
                <button type="button" className="rail-btn" onClick={() => open(d.id)}>
                  {t("dashboards.open")}
                </button>
                <button type="button" className="rail-btn" onClick={() => (setDraft({ id: d.id, name: d.name, columns: d.columns, widgets: d.widgets as unknown as Record<string, unknown>[] }), setMessage(null))}>
                  Edit
                </button>
                <button
                  type="button"
                  className="rail-btn"
                  data-dashboard-rename={d.id}
                  onClick={() => {
                    setRenamingId(d.id);
                    setRenameText(d.name);
                  }}
                >
                  {tr("Rename")}
                </button>
                <button type="button" className="rail-btn" data-dashboard-duplicate={d.id} onClick={() => void duplicateDashboard(d)}>
                  {tr("Duplicate")}
                </button>
                <button
                  type="button"
                  className="rail-btn"
                  aria-label={`Delete ${d.name}`}
                  onClick={async () => {
                    const r = await conductor.dispatch("dashboard.delete", { dashboardId: d.id });
                    setMessage(r.ok ? { text: `Deleted “${d.name}” — Undo brings it back.` } : { text: r.error, error: true });
                  }}
                >
                  ✕
                </button>
              </div>
              <SnapshotList sourceId={d.id} />
            </div>
          );
        })}
      {!draft && dashboards.length === 0 ? (
        <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11 }}>No dashboards yet.</div>
      ) : !draft && visibleDashboards.length === 0 ? (
        <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11 }}>{tr("No dashboards match search.")}</div>
      ) : null}
      {!draft && <OrphanSnapshots kind="dashboard" />}

      {draft && (
        <div className="rail-card" style={{ gap: 8 }}>
          <label className="rail-field">
            <span className="rail-field-label">Name</span>
            <input aria-label="Dashboard name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="rail-input" />
          </label>
          <label className="rail-field">
            <span className="rail-field-label">Columns</span>
            <Select ariaLabel="Dashboard columns" value={String(draft.columns)} options={["1", "2", "3", "4"].map((v) => ({ value: v, label: v }))} onChange={(v) => setDraft({ ...draft, columns: Number(v) })} />
          </label>

          {draft.widgets.map((w, i) => (
            <fieldset key={i} data-widget-editor={String(w.kind)} style={box}>
              <legend>
                {i + 1}. {kindLabel(String(w.kind))}
              </legend>
              <div style={{ display: "grid", gap: 4 }}>
                <input aria-label={`Widget ${i + 1} title`} placeholder="Title (optional)" value={String(w.title ?? "")} onChange={(e) => setWidget(i, { title: e.target.value })} style={field} />
                <Select ariaLabel={`Widget ${i + 1} width`} value={String(w.span ?? 1)} options={["1", "2", "3", "4"].map((v) => ({ value: v, label: `${v} column${v === "1" ? "" : "s"} wide` }))} onChange={(v) => setWidget(i, { span: Number(v) })} />
                {(w.kind === "metric" || w.kind === "chart") && (
                  <Select
                    ariaLabel={`Widget ${i + 1} rows`}
                    value={
                      (w.source as { reportId: string | null; allProjectSheets?: boolean } | undefined)?.allProjectSheets
                        ? "__all_sheets__"
                        : String((w.source as { reportId: string | null } | undefined)?.reportId ?? "")
                    }
                    options={sourceOptions}
                    onChange={(v) =>
                      setWidget(i, {
                        source:
                          v === "__all_sheets__"
                            ? { reportId: null, allProjectSheets: true }
                            : { reportId: v || null },
                      })
                    }
                  />
                )}
                {w.kind === "metric" && (
                  <>
                    <Select ariaLabel={`Widget ${i + 1} function`} value={String(w.fn)} options={REPORT_SUMMARY_FNS.map((f) => ({ value: f, label: f }))} onChange={(v) => setWidget(i, { fn: v })} />
                    <Select ariaLabel={`Widget ${i + 1} column`} value={String(w.column)} options={nameOptions} onChange={(v) => setWidget(i, { column: v })} />
                    <input aria-label={`Widget ${i + 1} good at`} placeholder="Green at (optional)" value={w.good == null ? "" : String(w.good)} onChange={(e) => setWidget(i, { good: e.target.value === "" ? null : Number(e.target.value) })} style={field} />
                    <input aria-label={`Widget ${i + 1} bad at`} placeholder="Red at (optional)" value={w.bad == null ? "" : String(w.bad)} onChange={(e) => setWidget(i, { bad: e.target.value === "" ? null : Number(e.target.value) })} style={field} />
                  </>
                )}
                {w.kind === "chart" && (
                  <>
                    <Select ariaLabel={`Widget ${i + 1} chart type`} value={String(w.chart)} options={CHART_TYPES.map((t) => ({ value: t, label: t }))} onChange={(v) => setWidget(i, { chart: v })} />
                    <Select ariaLabel={`Widget ${i + 1} category`} value={String(w.category)} options={nameOptions} onChange={(v) => setWidget(i, { category: v })} />
                    <Select ariaLabel={`Widget ${i + 1} function`} value={String(w.fn)} options={CHART_FNS.map((f) => ({ value: f, label: f }))} onChange={(v) => setWidget(i, { fn: v })} />
                    <Select ariaLabel={`Widget ${i + 1} value`} value={String(w.value)} options={nameOptions} onChange={(v) => setWidget(i, { value: v })} />
                    {w.chart === "stacked" && (
                      <Select ariaLabel={`Widget ${i + 1} series`} value={String(w.series ?? "")} options={[{ value: "", label: "No split" }, ...nameOptions]} onChange={(v) => setWidget(i, { series: v || null })} />
                    )}
                  </>
                )}
                {(w.kind === "resourceLoad" ||
                  w.kind === "costSummary" ||
                  w.kind === "earnedValue" ||
                  w.kind === "quality") && (
                  <Select
                    ariaLabel={`Widget ${i + 1} scope`}
                    value={String((w as { scope?: string }).scope ?? "activeSheet")}
                    options={[
                      { value: "activeSheet", label: "This schedule" },
                      { value: "allProjectSheets", label: "All project sheets" },
                    ]}
                    onChange={(v) => setWidget(i, { scope: v === "allProjectSheets" ? "allProjectSheets" : undefined })}
                  />
                )}
                {w.kind === "earnedValue" && (
                  // ⚠ No formula picker here: the EAC formula is the programme's, so a dashboard cannot quote a different forecast.
                  <span style={{ color: "var(--text-dim)", fontSize: 10 }}>Uses this schedule's EAC formula — the one chosen in the row details' Earned value section.</span>
                )}
                {w.kind === "resourceLoad" && (
                  <>
                    <Select ariaLabel={`Widget ${i + 1} period`} value={String(w.unit ?? "week")} options={RESOURCE_LOAD_UNITS.map((u) => ({ value: u, label: `By ${u}` }))} onChange={(v) => setWidget(i, { unit: v })} />
                    <Select
                      ariaLabel={`Widget ${i + 1} resource`}
                      value={String(w.resourceId ?? "")}
                      options={[{ value: "", label: "Every resource on this schedule" }, ...pool.map((r) => ({ value: r.id, label: r.name }))]}
                      onChange={(v) => setWidget(i, { resourceId: v || null })}
                    />
                  </>
                )}
                {w.kind === "sCurve" && <Select ariaLabel={`Widget ${i + 1} period`} value={String(w.unit)} options={PERIOD_UNITS.map((u) => ({ value: u, label: `By ${u}` }))} onChange={(v) => setWidget(i, { unit: v })} />}
                {w.kind === "report" && (
                  <Select ariaLabel={`Widget ${i + 1} report`} value={String(w.reportId ?? "")} options={reportOptions.length ? reportOptions : [{ value: "", label: "No reports yet — write one first" }]} onChange={(v) => setWidget(i, { reportId: v })} />
                )}
                {w.kind === "gantt" && (
                  <Select
                    ariaLabel={`Widget ${i + 1} template`}
                    value={String(w.templateId ?? "")}
                    options={[{ value: "", label: "The first output template" }, ...templates.map((t) => ({ value: t.id, label: t.name }))]}
                    onChange={(v) => setWidget(i, { templateId: v || null })}
                  />
                )}
                {w.kind === "shortcuts" && <ShortcutsEditor links={(w.links as Link[]) ?? []} onChange={(links) => setWidget(i, { links })} reports={reportOptions} views={sheet.views.map((v) => ({ value: v.id, label: v.name }))} />}
                {w.kind === "text" && (
                  <>
                    <textarea aria-label={`Widget ${i + 1} text`} value={String(w.text ?? "")} onChange={(e) => setWidget(i, { text: e.target.value })} rows={3} style={field} />
                    <input aria-label={`Widget ${i + 1} image`} placeholder="Image URL (optional)" value={String(w.image ?? "")} onChange={(e) => setWidget(i, { image: e.target.value || null })} style={field} />
                  </>
                )}
                <div style={{ display: "flex", gap: 4 }}>
                  <button className="tool" disabled={i === 0} onClick={() => move(i, -1)}>
                    Up
                  </button>
                  <button className="tool" disabled={i === draft.widgets.length - 1} onClick={() => move(i, 1)}>
                    Down
                  </button>
                  <button className="tool" onClick={() => setDraft({ ...draft, widgets: draft.widgets.filter((_, j) => j !== i) })}>
                    Remove
                  </button>
                </div>
              </div>
            </fieldset>
          ))}

          <Select
            ariaLabel="Add a widget"
            value=""
            placeholder="Add a widget…"
            options={[{ value: "", label: "Add a widget…" }, ...WIDGET_KIND_CATALOG.map((k) => ({ value: k.kind, label: k.label }))]}
            onChange={(v) => v && setDraft({ ...draft, widgets: [...draft.widgets, defaultWidgetForKind(v, { columns: sheet.columns, scheduleEnabled: sheet.scheduleEnabled })] })}
          />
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

type Link = { label: string; target: { kind: "report" | "view"; id: string } | { kind: "url"; url: string } };

function ShortcutsEditor({ links, onChange, reports, views }: { links: Link[]; onChange: (l: Link[]) => void; reports: { value: string; label: string }[]; views: { value: string; label: string }[] }) {
  return (
    <div style={{ display: "grid", gap: 4 }}>
      {links.map((l, i) => (
        <div key={i} style={{ display: "grid", gap: 2, borderTop: "1px solid var(--border)", paddingTop: 4 }}>
          <input aria-label={`Link ${i + 1} label`} placeholder="Label" value={l.label} onChange={(e) => onChange(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} style={field} />
          <Select
            ariaLabel={`Link ${i + 1} goes to`}
            value={l.target.kind}
            options={[
              { value: "report", label: "A report" },
              { value: "view", label: "A saved view" },
              { value: "url", label: "A web address" },
            ]}
            onChange={(k) => onChange(links.map((x, j) => (j === i ? { ...x, target: k === "url" ? { kind: "url", url: "https://" } : { kind: k, id: (k === "report" ? reports : views)[0]?.value ?? "" } } : x)))}
          />
          {l.target.kind === "url" ? (
            <input aria-label={`Link ${i + 1} address`} value={l.target.url} onChange={(e) => onChange(links.map((x, j) => (j === i ? { ...x, target: { kind: "url", url: e.target.value } } : x)))} style={field} />
          ) : (
            <Select
              ariaLabel={`Link ${i + 1} target`}
              value={l.target.id}
              options={(l.target.kind === "report" ? reports : views).length ? (l.target.kind === "report" ? reports : views) : [{ value: "", label: "None saved yet" }]}
              onChange={(id) => onChange(links.map((x, j) => (j === i ? { ...x, target: { kind: (x.target as { kind: "report" | "view" }).kind, id } } : x)))}
            />
          )}
          <button className="tool" onClick={() => onChange(links.filter((_, j) => j !== i))}>
            Remove link
          </button>
        </div>
      ))}
      <button className="tool" onClick={() => onChange([...links, { label: "", target: { kind: "url", url: "https://" } }])}>
        Add a link
      </button>
    </div>
  );
}

const box: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: 4, padding: "4px 8px", margin: 0 };
const field: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "2px 5px",
  minWidth: 0,
};
