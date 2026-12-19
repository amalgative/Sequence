import { useEffect, useMemo, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { useSheetStore } from "../store/sheetStore";
import { useSnapshotViewStore } from "../state/snapshotViewStore";
import { conductor } from "../conductor/actions";
import type { DashboardData } from "../engine/dashboard";
import type { ReportResult } from "../model/reportRun";
import type { PlottedPage } from "../output/draw";
import { pagesToSvg } from "../output/svg";
import { WidgetBody } from "./DashboardView";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { fileStem } from "./resultSentence";
import { hasTauri } from "../ipc/commands";
import { defaultName, formatSnapshotSummaryMarkdown, nextNumber, snapshotsOf } from "../engine/snapshot";
import { useT } from "../i18n";
import { days } from "../conductor/pack";
import { RibbonIcon, onRibbonTabListKeyDown, type RibbonIconName } from "../render/RibbonIcon";

type SnapshotRibbonTab = "actions" | "export";
const SNAPSHOT_RIBBON_TABS: readonly SnapshotRibbonTab[] = ["actions", "export"];

/**
 * §12.3 — a snapshot, FROZEN: exactly what the report or dashboard showed when it was taken, and a
 * banner saying so. ⛔ Nothing here reads today's schedule — no reader, no report run, no live
 * Gantt. A snapshot that recalculated on opening would be last month's report restated.
 *
 * Also the COMPARE view: two snapshots of the same source, earlier then later (`snapshot.compare`).
 */
export function SnapshotView() {
  const { tr } = useT();
  const openId = useSnapshotViewStore((s) => s.openId);
  const compare = useSnapshotViewStore((s) => s.compare);
  const openCompare = useSnapshotViewStore((s) => s.openCompare);
  const close = useSnapshotViewStore((s) => s.close);
  const snapshots = useSheetStore((s) => s.sheet.snapshots ?? []);
  const snap = snapshots.find((x) => x.id === openId) ?? null;
  const previousSnap = useMemo(() => {
    if (!snap) return null;
    const sameSource = snapshotsOf(snapshots, snap.sourceId);
    const idx = sameSource.findIndex((x) => x.id === snap.id);
    return idx >= 0 && sameSource[idx + 1] ? sameSource[idx + 1]! : null;
  }, [snap, snapshots]);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [comparison, setComparison] = useState<Record<string, unknown> | null>(null);
  const [snapTab, setSnapTab] = useState<SnapshotRibbonTab>("actions");
  const [ribbonCollapsed, setRibbonCollapsed] = useState(false);

  // ⚠ A note belongs to the snapshot it was about — "Downloaded X.csv" must not follow you into the next one.
  useEffect(() => {
    setNote(null);
  }, [openId, compare]);

  useEffect(() => {
    if (!compare) return setComparison(null);
    void conductor.dispatch("snapshot.compare", compare).then((r) => setComparison((r.ok ? r.result : { error: r.error }) as Record<string, unknown>));
  }, [compare]);

  useEffect(() => {
    if (!openId && !compare) return;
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
  }, [openId, compare, close]);

  const ganttSvgs = useMemo(() => {
    const g = (snap?.content as { gantt?: Record<string, PlottedPage> } | undefined)?.gantt ?? {};
    return Object.fromEntries(Object.entries(g).map(([id, page]) => [id, pagesToSvg([page])[0]]));
  }, [snap]);

  // ⚠ Focus in on open and kept in by Tab — the grid behind is live (`modalFocus.ts`).
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open: !!(openId || compare) });

  if (!openId && !compare) return null;

  const exportIt = async (mode: "default" | "zip" | "pptx" = "default") => {
    if (!snap) return;
    // §12.10 — a produced pack also exports one PDF per section, as a ZIP, or as an editable PPTX deck.
    const r = await conductor.dispatch(
      mode === "zip" ? "pack.exportZip" : mode === "pptx" ? "pack.exportPptx" : "snapshot.export",
      { snapshotId: snap.id },
    );
    const res = (r.ok ? r.result : { error: r.error }) as {
      csv?: string;
      base64?: string;
      error?: string;
    };
    try {
      let written: string | null = null;
      if (res.csv !== undefined) {
        written = await saveArtifact({
          defaultName: `${fileStem(snap.name)}.csv`,
          data: res.csv,
          mime: "text/csv",
          format: ARTIFACT_FORMATS.csv,
          title: "Export snapshot",
        });
      } else if (res.base64 && mode === "zip") {
        const bin = atob(res.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        written = await saveArtifact({ defaultName: `${fileStem(snap.name)}.zip`, data: bytes, mime: "application/zip", format: ARTIFACT_FORMATS.zip, title: "Export one file per part" });
      } else if (res.base64 && mode === "pptx") {
        const bin = atob(res.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        written = await saveArtifact({
          defaultName: `${fileStem(snap.name)}.pptx`,
          data: bytes,
          mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          format: ARTIFACT_FORMATS.pptx,
          title: "Export pack as PPTX",
        });
      } else if (res.base64) {
        const bin = atob(res.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        written = await saveArtifact({
          defaultName: `${fileStem(snap.name)}.pdf`,
          data: bytes,
          mime: "application/pdf",
          format: ARTIFACT_FORMATS.pdf,
          title: "Export snapshot",
        });
      } else
        return setNote({
          text: res.error ?? "The snapshot could not be exported.",
          error: true,
        });
      setNote(
        written
          ? {
              text: hasTauri() ? `Written to ${written}` : `Downloaded ${written}.`,
            }
          : { text: "Export cancelled." },
      );
    } catch (e) {
      setNote({
        text: `Could not write the file: ${e instanceof Error ? e.message : String(e)}`,
        error: true,
      });
    }
  };

  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={snap ? `Snapshot: ${snap.name}` : "Compare snapshots"} data-snapshot-view style={backdrop} onClick={close}>
      <div style={frame} onClick={(e) => e.stopPropagation()}>
        {(() => {
          const hasSnap = Boolean(snap);
          const trayOpen = hasSnap && !ribbonCollapsed;
          const tabsMeta: readonly [SnapshotRibbonTab, string, RibbonIconName][] = [
            ["actions", tr("Actions"), "snapshot"],
            ["export", tr("Export"), "export"],
          ];
          return (
            <div data-board-ribbon="true" data-ribbon-open={trayOpen ? "true" : "false"}>
              <div data-ribbon-tabs="true">
                <div data-ribbon-strip-item="true">
                  <RibbonIcon name="snapshot" />
                  <strong style={{ fontSize: 13 }}>{snap ? snap.name : "Compare snapshots"}</strong>
                  {snap && (
                    <span data-frozen style={{ fontSize: 11, color: "var(--warning, #8f5b00)", whiteSpace: "nowrap" }}>
                      Snapshot · taken {snap.takenAt.slice(0, 16).replace("T", " ")} · frozen
                    </span>
                  )}
                </div>
                {hasSnap && (
                  <div
                    role="tablist"
                    aria-label={tr("Snapshot ribbon")}
                    data-ribbon-tablist="true"
                    onKeyDown={(e) =>
                      onRibbonTabListKeyDown(e, SNAPSHOT_RIBBON_TABS, snapTab, (next) => {
                        setSnapTab(next);
                        setRibbonCollapsed(false);
                      })
                    }
                  >
                    {tabsMeta.map(([id, label, icon]) => {
                      const isOpen = trayOpen && snapTab === id;
                      const isRemembered = ribbonCollapsed && snapTab === id;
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
                              setSnapTab(id);
                              setRibbonCollapsed(false);
                            }
                          }}
                        >
                          <RibbonIcon name={icon} />
                          <span>{label}</span>
                          {isOpen && <span data-ribbon-tab-flag="true" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                )}
                <span style={{ flex: 1 }} />
                <div data-ribbon-strip-item="true">
                  {note && (
                    <span role="status" style={{ fontSize: 11, color: note.error ? "var(--danger)" : "var(--text-dim)" }}>
                      {note.text}
                    </span>
                  )}
                  <button type="button" data-ribbon-btn="" onClick={close}>
                    <RibbonIcon name="clear" size={11} />
                    <span>Close</span>
                  </button>
                  {hasSnap && (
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

              {trayOpen && snap && (
                <div
                  key={snapTab}
                  data-ribbon-tray="true"
                  role="tabpanel"
                  aria-label={tr(snapTab === "actions" ? "Actions" : "Export")}
                >
                  {snapTab === "actions" && (
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-snapshot-copy-md=""
                          onClick={async () => {
                            const md = formatSnapshotSummaryMarkdown(snap);
                            try {
                              await navigator.clipboard?.writeText(md);
                              setNote({ text: tr("Copied snapshot Markdown summary.") });
                            } catch {
                              setNote({ text: tr("Clipboard unavailable."), error: true });
                            }
                          }}
                        >
                          <RibbonIcon name="copy" />
                          <span>{tr("Copy summary (MD)")}</span>
                        </button>
                        {previousSnap && (
                          <button
                            type="button"
                            data-ribbon-btn=""
                            data-snapshot-compare-prev=""
                            title={`Compare against “${previousSnap.name}”`}
                            onClick={() => openCompare(previousSnap.id, snap.id)}
                          >
                            <RibbonIcon name="compare" />
                            <span>{tr("Compare with previous")}</span>
                          </button>
                        )}
                      </div>
                      <div data-ribbon-group-label="true">{tr("Summary & Compare")}</div>
                    </div>
                  )}

                  {snapTab === "export" && (
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button type="button" data-ribbon-btn="" onClick={() => void exportIt()}>
                          <RibbonIcon name={snap.kind === "report" ? "csv" : "pdf"} />
                          <span>{snap.kind === "report" ? "Export as CSV…" : "Export as PDF…"}</span>
                        </button>
                        {snap.kind === "pack" && (
                          <>
                            <button type="button" data-ribbon-btn="" onClick={() => void exportIt("zip")} title="One PDF per section, in a ZIP — page numbers are the whole pack's">
                              <RibbonIcon name="archive" />
                              <span>Export one file per part…</span>
                            </button>
                            <button
                              type="button"
                              data-ribbon-btn=""
                              data-pack-export-pptx
                              onClick={() => void exportIt("pptx")}
                              title="Export all frozen pack pages as an editable multi-slide presentation (.pptx)"
                            >
                              <RibbonIcon name="present" />
                              <span>Export as PPTX…</span>
                            </button>
                          </>
                        )}
                      </div>
                      <div data-ribbon-group-label="true">{tr("Deliverables")}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}
        <div style={{ overflow: "auto", flex: 1, padding: 12 }}>
          {snap?.kind === "report" && <FrozenReport result={(snap.content as { result: ReportResult }).result} />}
          {snap?.kind === "dashboard" && <FrozenDashboard data={(snap.content as { data: DashboardData }).data} ganttSvgs={ganttSvgs} />}
          {snap?.kind === "pack" && <FrozenPack key={snap.id} content={snap.content as PackPagesContent} />}
          {compare && <Comparison value={comparison} />}
        </div>
      </div>
    </div>
  );
}

/**
 * §12.3's "Take snapshot" — on an open report or dashboard. It freezes what is on screen NOW and
 * says so, with a way straight into the frozen copy; the live view it sits in keeps changing.
 *
 * ⚠ Owner's ruling, 2026-09-24: the name is asked for AT TAKING — the default offered, editable —
 * and fixed after. A snapshot is a record of what was issued; one that could be renamed later is a
 * record whose label can stop matching what was sent.
 * ⚠ Escape in the name field cancels the naming, not the report: the view it sits in closes on
 * Escape from anywhere, so the field stops that key going further.
 */
export function TakeSnapshot({ source, id, sourceName }: { source: "report" | "dashboard"; id: string; sourceName: string }) {
  const [taken, setTaken] = useState<{ id?: string; text: string; error?: boolean } | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const openSnapshot = useSnapshotViewStore((s) => s.open);
  const snapshots = useSheetStore((s) => s.sheet.snapshots ?? []);
  const dataDate = useSheetStore((s) => s.sheet.schedule.dataDate ?? null);
  const suggested = defaultName(sourceName, nextNumber(snapshots, id), dataDate);
  const take = async (name: string) => {
    setNaming(null);
    const r = await conductor.dispatch("snapshot.take", { source, id, ...(name.trim() && name.trim() !== suggested ? { name: name.trim() } : {}) });
    const res = (r.ok ? r.result : { error: r.error }) as { taken?: string; name?: string; error?: string };
    setTaken(res.taken ? { id: res.taken, text: `Took “${res.name}”.` } : { text: res.error ?? "The snapshot could not be taken.", error: true });
  };
  return (
    <>
      {taken && naming === null && (
        <span data-snapshot-taken style={{ fontSize: 11, color: taken.error ? "var(--danger)" : "var(--text-dim)" }}>
          {taken.text}{" "}
          {taken.id && (
            <button className="tool" onClick={() => openSnapshot(taken.id!)}>
              Open it
            </button>
          )}
        </span>
      )}
      {naming === null ? (
        <button className="btn" data-take-snapshot onClick={() => (setNaming(suggested), setTaken(null))} title="Freeze what this shows now as a dated, numbered snapshot">
          Take snapshot
        </button>
      ) : (
        <span data-snapshot-naming style={{ display: "inline-flex", gap: 6, alignItems: "baseline" }}>
          <input
            aria-label="Snapshot name"
            autoFocus
            value={naming}
            size={Math.min(48, Math.max(24, naming.length + 2))}
            onChange={(e) => setNaming(e.target.value)}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === "Enter") void take(naming);
              if (e.key === "Escape") {
                e.stopPropagation();
                setNaming(null);
              }
            }}
            style={{ background: "var(--bg-input, transparent)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)", font: "inherit", fontSize: 12, padding: "2px 6px" }}
          />
          <button className="btn" data-take-snapshot-confirm onClick={() => void take(naming)}>
            Take
          </button>
          <button className="tool" onClick={() => setNaming(null)}>
            Cancel
          </button>
        </span>
      )}
    </>
  );
}

/**
 * A report's or dashboard's snapshots, newest first, under its row in the Reports or Dashboards
 * panel: open one, compare it with the one before, or delete it. Collapsed until asked for, so a
 * year of monthly snapshots does not bury the list it hangs off.
 */
export function SnapshotList({ sourceId }: { sourceId: string }) {
  const all = useSheetStore((s) => s.sheet.snapshots ?? []);
  const view = useSnapshotViewStore();
  const [shown, setShown] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const mine = useMemo(() => snapshotsOf(all, sourceId), [all, sourceId]);
  if (mine.length === 0) return null;
  return (
    <div data-snapshot-list style={{ padding: "0 12px 6px 24px", fontSize: 11 }}>
      <button className="tool" aria-expanded={shown} onClick={() => setShown(!shown)}>
        {shown ? "▾" : "▸"} {mine.length === 1 ? "1 snapshot" : `${mine.length} snapshots`}
      </button>
      {shown &&
        mine.map((s, i) => (
          <div
            key={s.id}
            data-snapshot-item
            style={{
              display: "flex",
              gap: 6,
              alignItems: "center",
              padding: "2px 0",
            }}
          >
            <span
              style={{
                flex: 1,
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
              title={`${s.name} — taken ${s.takenAt.slice(0, 16).replace("T", " ")}`}
            >
              {s.name}
            </span>
            <button className="tool" onClick={() => view.open(s.id)}>
              Open
            </button>
            {mine[i + 1] && (
              <button className="tool" title={`What changed since “${mine[i + 1].name}”`} onClick={() => view.openCompare(mine[i + 1].id, s.id)}>
                Compare
              </button>
            )}
            <button
              className="tool"
              aria-label={`Delete ${s.name}`}
              onClick={async () => {
                const r = await conductor.dispatch("snapshot.delete", {
                  snapshotId: s.id,
                });
                setMessage(r.ok ? `Deleted “${s.name}” — Undo brings it back.` : r.error);
              }}
            >
              ✕
            </button>
          </div>
        ))}
      {message && <p style={{ margin: "2px 0", color: "var(--text-dim)" }}>{message}</p>}
    </div>
  );
}

function FrozenReport({ result }: { result: ReportResult }) {
  const { tr } = useT();
  const [search, setSearch] = useState("");
  if (!result.ok) return <p style={{ color: "var(--danger)" }}>{result.error}</p>;
  const q = search.trim().toLowerCase();
  const rowMatches = (line: Extract<(typeof result.lines)[number], { kind: "row" }>) =>
    !q || result.columns.some((c) => (line.text[c.id] ?? "").toLowerCase().includes(q));
  const filteredLines = q
    ? result.lines.filter((l) => (l.kind === "group" ? l.label.toLowerCase().includes(q) : rowMatches(l)))
    : result.lines;
  const shownRows = filteredLines.filter((l) => l.kind === "row").length;
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
        <span style={{ color: "var(--text-dim)", fontSize: 11 }}>
          {q ? `${shownRows} of ${result.rowCount}` : result.rowCount} rows · {result.scope}
        </span>
        <input
          type="search"
          data-snapshot-report-search=""
          aria-label={tr("Search snapshot rows")}
          placeholder={tr("Search snapshot rows…")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            marginLeft: "auto",
            width: 220,
            font: "inherit",
            fontSize: 11,
            padding: "2px 7px",
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "var(--bg-app)",
            color: "var(--text)",
          }}
        />
      </div>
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
          {filteredLines.map((l, i) =>
            l.kind === "group" ? (
              <tr key={`g${i}`} style={{ background: "var(--bg-panel)" }}>
                {result.columns.map((c, ci) => (
                  <td key={c.id} style={{ ...td, fontWeight: 600 }}>
                    {ci === 0 ? `${l.label} (${l.count})` : (l.subtotals[c.id] ?? "")}
                  </td>
                ))}
              </tr>
            ) : (
              <tr key={l.rowId} data-snapshot-row>
                {result.columns.map((c) => (
                  <td key={c.id} style={td}>
                    {l.text[c.id]}
                  </td>
                ))}
              </tr>
            ),
          )}
        </tbody>
      </table>
      {result.summaries.map((s) => (
        <p key={`${s.fn}${s.column}`} style={{ margin: "4px 0", fontSize: 12 }}>
          <strong>{s.fn}</strong> of {s.column}: {s.value || "—"}
        </p>
      ))}
    </div>
  );
}

function FrozenDashboard({ data, ganttSvgs }: { data: DashboardData; ganttSvgs: Record<string, string> }) {
  return (
    <div
      style={{
        display: "grid",
        gap: 12,
        gridTemplateColumns: `repeat(${data.columns}, minmax(0, 1fr))`,
        alignContent: "start",
      }}
    >
      {data.widgets.map((w) => (
        <section key={w.id} data-widget={w.data.kind} style={{ ...card, gridColumn: `span ${w.span}` }}>
          {w.title && <h3 style={{ margin: "0 0 8px", fontSize: 12, fontWeight: 600 }}>{w.title}</h3>}
          <WidgetBody data={w.data} frozenGanttSvg={w.data.kind === "gantt" ? (ganttSvgs[w.id] ?? null) : undefined} />
          {w.data.notes.length > 0 && (
            <ul
              style={{
                margin: "8px 0 0",
                paddingLeft: 16,
                color: "var(--text-dim)",
                fontSize: 10,
              }}
            >
              {w.data.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

/**
 * The snapshots whose report, dashboard or pack has since been DELETED. ⚠ Found by the docs
 * capture: they stayed in the file (a snapshot is a record of what was issued, and deleting the
 * report must not delete last month's), but the panels listed snapshots only under their source —
 * so nothing reached them. They are listed here under the name they were taken from.
 */
export function OrphanSnapshots({ kind }: { kind: "report" | "dashboard" | "pack" }) {
  const sheet = useSheetStore((s) => s.sheet);
  const orphans = useMemo(() => {
    const live = new Set<string>([...(sheet.reports ?? []), ...(sheet.dashboards ?? []), ...(sheet.packs ?? [])].map((x) => x.id));
    const bySource = new Map<string, string>();
    for (const s of sheet.snapshots ?? []) if (s.kind === kind && !live.has(s.sourceId)) bySource.set(s.sourceId, s.sourceName);
    return [...bySource];
  }, [sheet, kind]);
  if (orphans.length === 0) return null;
  return (
    <div data-orphan-snapshots style={{ marginTop: 8 }}>
      <p style={{ padding: "0 12px", margin: "4px 0", color: "var(--text-dim)", fontSize: 11 }}>Snapshots of deleted {kind === "pack" ? "packs" : `${kind}s`} — kept, as the record of what was issued:</p>
      {orphans.map(([sourceId, name]) => (
        <div key={sourceId}>
          <div style={{ padding: "2px 12px", fontSize: 12, color: "var(--text-dim)" }}>{name} (deleted)</div>
          <SnapshotList sourceId={sourceId} />
        </div>
      ))}
    </div>
  );
}

interface PackPagesContent {
  pages: PlottedPage[];
  sections: { number: string; title: string; kind: string; firstPage: number; pageCount: number }[];
  problems: string[];
}

/**
 * §12.10 — a produced pack: its FROZEN pages, one at a time, with the contents down the side. One
 * page is drawn at once — a 40-page A3 programme as forty live SVGs would stall the window.
 */
function FrozenPack({ content }: { content: PackPagesContent }) {
  const [at, setAt] = useState(0);
  const total = content.pages.length;
  const svg = useMemo(() => (content.pages[at] ? pagesToSvg([content.pages[at]])[0] : ""), [content, at]);
  const section = [...content.sections].reverse().find((s) => s.firstPage <= at + 1);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: 12, height: "100%" }}>
      <nav aria-label="Pack contents" style={{ fontSize: 12, overflow: "auto" }}>
        {content.sections.map((s) => (
          <button
            key={`${s.number}${s.title}${s.firstPage}`}
            className="tool"
            data-pack-section
            aria-current={section === s ? "true" : undefined}
            onClick={() => setAt(s.firstPage - 1)}
            style={{ display: "flex", width: "100%", justifyContent: "space-between", gap: 6, fontWeight: section === s ? 600 : 400 }}
          >
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {s.number && `${s.number} `}
              {s.title}
            </span>
            <span style={{ color: "var(--text-dim)" }}>{s.firstPage}</span>
          </button>
        ))}
        {content.problems.map((p) => (
          <p key={p} style={{ color: "var(--danger)", fontSize: 11 }}>
            ⚠ {p}
          </p>
        ))}
      </nav>
      <div style={{ display: "grid", gridTemplateRows: "auto 1fr", gap: 8, minHeight: 0 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button className="tool" aria-label="Previous page" disabled={at === 0} onClick={() => setAt(at - 1)}>
            ←
          </button>
          <span data-pack-page>
            Page {at + 1} of {total}
          </span>
          <button className="tool" aria-label="Next page" disabled={at >= total - 1} onClick={() => setAt(at + 1)}>
            →
          </button>
        </div>
        <div data-pack-page-svg style={{ overflow: "auto", background: "#fff", borderRadius: 4, minHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg.replace(/<svg /, '<svg style="width:100%;height:auto;display:block" ') }} />
      </div>
    </div>
  );
}

function Comparison({ value }: { value: Record<string, unknown> | null }) {
  if (!value) return <p style={{ color: "var(--text-dim)" }}>Comparing…</p>;
  if (typeof value.error === "string") return <p style={{ color: "var(--danger)" }}>{value.error}</p>;
  const head = (
    <p style={{ margin: "0 0 8px" }}>
      From <strong>{String(value.earlier)}</strong> to <strong>{String(value.later)}</strong>
    </p>
  );
  if (value.kind === "pack") {
    const changes = (value.changes as { name: string; change: string; was: string; now: string; moved: number | null }[]) ?? [];
    return (
      <div data-comparison="pack" style={{ fontSize: 12 }}>
        {head}
        {changes.length === 0 && <p>No task was added, removed or moved between them.</p>}
        {changes.length > 0 && (
          <ul style={{ paddingLeft: 16 }}>
            {changes.map((c, i) => (
              <li key={i}>
                {c.name} — {c.change}
                {(c.was || c.now) && `: ${c.was || "—"} → ${c.now || "—"}`}
                {c.moved !== null && c.moved !== 0 && ` (${days(c.moved, true)})`}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  if (value.kind === "dashboard") {
    const widgets = (value.widgets as { title: string; changes: string[] }[]) ?? [];
    return (
      <div data-comparison="dashboard">
        {head}
        {widgets.length === 0 && <p>No widget's numbers changed.</p>}
        {widgets.map((w) => (
          <p key={w.title} style={{ margin: "4px 0" }}>
            <strong>{w.title}</strong>: {w.changes.join("; ")}
          </p>
        ))}
      </div>
    );
  }
  const added = (value.added as { label: string }[]) ?? [];
  const removed = (value.removed as { label: string }[]) ?? [];
  const changed =
    (value.changed as {
      label: string;
      column: string;
      from: string;
      to: string;
    }[]) ?? [];
  const summaries = (value.summaries as { what: string; from: string; to: string }[]) ?? [];
  const only = value.columnsOnlyIn as { earlier: string[]; later: string[] };
  return (
    <div data-comparison="report" style={{ fontSize: 12 }}>
      {head}
      {added.length + removed.length + changed.length + summaries.length === 0 && <p>Nothing changed between them.</p>}
      {added.length > 0 && (
        <p>
          <strong>New rows:</strong> {added.map((a) => a.label).join(", ")}
        </p>
      )}
      {removed.length > 0 && (
        <p>
          <strong>Rows no longer in it:</strong> {removed.map((a) => a.label).join(", ")}
        </p>
      )}
      {changed.length > 0 && (
        <ul style={{ paddingLeft: 16 }}>
          {changed.map((c, i) => (
            <li key={i}>
              {c.label} — {c.column}: {c.from || "—"} → {c.to || "—"}
            </li>
          ))}
        </ul>
      )}
      {summaries.map((s) => (
        <p key={s.what}>
          <strong>{s.what}</strong>: {s.from || "—"} → {s.to || "—"}
        </p>
      ))}
      {(only?.earlier.length > 0 || only?.later.length > 0) && (
        <p style={{ color: "var(--text-dim)" }}>Not compared — columns in only one of them: {[...only.earlier, ...only.later].join(", ")}.</p>
      )}
    </div>
  );
}

const backdrop: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.45)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  // ⚠ 60, the report and dashboard views' layer — see `theme/popupStacking.test.ts`.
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
  borderRadius: 6,
  padding: 10,
  background: "var(--bg-panel)",
  minWidth: 0,
};
const th: React.CSSProperties = {
  textAlign: "left",
  padding: "5px 8px",
  borderBottom: "1px solid var(--border)",
  fontWeight: 600,
};
const td: React.CSSProperties = {
  padding: "4px 8px",
  borderBottom: "1px solid var(--border)",
  whiteSpace: "nowrap",
};
