/**
 * §5.6 — impact and recovery, in one place.
 *
 * ⚠⚠ **Built to close a gap that was accumulating rather than to add a feature.**
 * §5.6's compression assistant, its fragnets and its impact records all shipped
 * as engine modules reachable only by agent or command palette. Three
 * capabilities with no surface is how a product ends up with more in it than
 * anyone can find — so they are surfaced together, in the section that owns them.
 *
 * ⚠ Everything here is allowed on the web surface. §15.2 withholds nothing any more: XER
 * interchange left its list 2026-09-17, and levelling apply, scenario merge (both behind
 * confirmation), plot setup and "structural sheet administration" (never defined) 2026-09-23.
 *
 * ⚠ Laid out for the rail's 220px floor, like every panel since the Profiles
 * section was found crushed there.
 */

import { useMemo, useState } from "react";
import { Select } from "../../common/Select";
import { useSheetStore } from "../../store/sheetStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useCollabStore } from "../../state/collabStore";
import { buildResourceOpenUrl } from "../../state/authCallback";
import type { RowId } from "../../model";
import { conductor } from "../../conductor/actions";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { compressionCandidates } from "../../engine/compression";
import { costMapFor, costReadersFor } from "../../engine/cost";
import { compareBaselines } from "../../engine/windows";
import { delayWindowsForSheet } from "../../engine/delayWindows";
import {
  asPlannedVsAsBuilt,
  DELAY_CATEGORIES,
  forensicDelayToCsv,
  forensicDelayToMarkdown,
  runCollapsedAsBuilt,
  runTimeImpactAnalysis,
  type DelayCategory,
} from "../../engine/forensicDelay";
import { specRef } from "../../specRef";
import { rowLabel } from "../../model/rowLabel";
import { activeBaseline } from "../../model/baseline";
import { useT } from "../../i18n";

export function RecoveryPanel() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const pool = useResourcePoolStore((s) => s.pool);
  const serverUrl = useSettingsStore((s) => s.settings.collab.serverUrl);
  const serverInfo = useCollabStore((s) => s.serverInfo);

  const [scenarioId, setScenarioId] = useState("");
  const [fragnetId, setFragnetId] = useState("");
  const [fromBaseline, setFromBaseline] = useState("");
  const [toBaseline, setToBaseline] = useState("");
  const [forensicTab, setForensicTab] = useState<"apab" | "tia" | "collapsed">("apab");
  const [forensicBaselineId, setForensicBaselineId] = useState("");
  const [tiaTargetRowId, setTiaTargetRowId] = useState("");
  const [tiaDays, setTiaDays] = useState(5);
  const [tiaCategory, setTiaCategory] = useState<DelayCategory>("excusable-compensable");
  const [collapsedRowId, setCollapsedRowId] = useState("");
  const [collapsedDays, setCollapsedDays] = useState(3);
  const [collapsedCategory, setCollapsedCategory] = useState<DelayCategory>("non-excusable");
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [compressionNote, setCompressionNote] = useState<string | null>(null);
  const [recordDelayStatus, setRecordDelayStatus] = useState<string | null>(null);

  const selectedRowId = selection.rowId ? String(selection.rowId) : null;
  const selectedRow = sheet.rows.find((r) => String(r.id) === selectedRowId);
  const rowNumber = selectedRow ? sheet.rows.indexOf(selectedRow) + 1 : null;

  const nameOf = (rowId: string) => rowLabel(sheet.rows, sheet.columns, rowId);

  const costs =
    derived && sheet.costingEnabled
      ? costMapFor(derived, sheet.assignments, pool, costReadersFor(sheet))
      : new Map();
  const report = derived
    ? compressionCandidates(derived, nameOf, sheet.assignments, pool, costs)
    : null;

  const a = sheet.baselines.find((b) => b.id === fromBaseline);
  const b2 = sheet.baselines.find((b) => b.id === toBaseline);
  const windows =
    a && b2
      ? compareBaselines(
          a,
          b2,
          nameOf,
          null,
          // ⚠ Only when the sheet schedules — otherwise `critical` stays null,
          // which says "nobody asked" rather than "off the critical path".
          derived ? (rowId) => derived.tasks.get(rowId)?.critical ?? false : undefined,
        )
      : null;

  /**
   * §5.6's windows, baseline to baseline. ⚠ Through `delayWindowsForSheet`, the
   * same seam `schedule.windows.finish` uses, so the panel and the action cannot
   * read different calendars or links. Memoised on the sheet: it compiles a
   * calendar, and the panel re-renders on every selection change.
   */
  const [measureTo, setMeasureTo] = useState("");
  const milestones = useMemo(
    () =>
      derived
        ? sheet.rows
            .filter((r) => derived.tasks.get(String(r.id))?.role === "milestone")
            .map((r) => ({ id: String(r.id), name: nameOf(String(r.id)) }))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheet, derived],
  );
  const series = useMemo(
    () =>
      sheet.scheduleEnabled
        ? delayWindowsForSheet(sheet, nameOf, {
            milestoneRowId: milestones.some((m) => m.id === measureTo) ? measureTo : null,
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheet, measureTo, milestones],
  );
  const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

  const money = (v: number | null) =>
    v === null ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: 0 });

  const insert = () => {
    if (!fragnetId || !scenarioId || !selectedRowId) return;
    // ⚠ The instant is supplied here, at the edge — the model is clock-free.
    useSheetStore
      .getState()
      .insertFragnet(fragnetId, scenarioId, selectedRowId, "", new Date().toISOString());
  };

  const exportCompressionCsv = async () => {
    const r = await conductor.dispatch("schedule.exportCompressionCsv", {});
    const res = (r.ok ? r.result : { error: String(r.error) }) as { filename?: string; csv?: string; count?: number; error?: string };
    if (res.error || typeof res.csv !== "string") {
      setCompressionNote(res.error ?? "Could not export compression candidates.");
      return;
    }
    const written = await saveArtifact({
      defaultName: res.filename ?? "compression.csv",
      data: res.csv,
      mime: "text/csv;charset=utf-8",
      format: ARTIFACT_FORMATS.csv,
      title: tr("Export compression candidates CSV"),
    });
    setCompressionNote(written ? `Exported ${res.count ?? 0} candidate${res.count === 1 ? "" : "s"}.` : "Export cancelled.");
  };

  const totalCriticalDays = report?.candidates.reduce((sum, c) => sum + c.durationDays, 0) ?? 0;
  const maxCandidateDays = report?.candidates.reduce((max, c) => Math.max(max, c.durationDays), 0) ?? 0;

  return (
    <div className="rail-panel-body">
      {/* ── §5.6's compression assistant ───────────────────────────────── */}
      <div className="rail-card" style={{ gap: 4 }}>
        <div className="rail-card-head" style={{ fontSize: 11, gap: 4, flexWrap: "wrap" }}>
          <span>Compression · critical path only</span>
          <button
            type="button"
            className="rail-btn"
            data-recovery-export-csv
            disabled={!report || Boolean(report.blocked) || report.candidates.length === 0}
            onClick={() => void exportCompressionCsv()}
          >
            {tr("Export CSV…")}
          </button>
        </div>
        {/* ⚠ Says WHY the list is short. A compression list that silently omitted
            everything with float would read as "nothing can be shortened". */}
        <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.45 }}>
          Rows with float are not listed — shortening one moves nothing.
        </div>
        {report && !report.blocked && report.candidates.length > 0 && (
          <div
            data-recovery-compression-summary
            style={{
              display: "flex",
              gap: 6,
              flexWrap: "wrap",
              fontSize: 10,
              color: "var(--text-dim)",
              marginTop: 2,
            }}
          >
            <span>{report.candidates.length} candidates</span>
            <span>· {tr("Longest")}: {maxCandidateDays}d</span>
            <span>· {tr("Total")}: {totalCriticalDays}d</span>
          </div>
        )}
        {compressionNote && (
          <div role="status" aria-live="polite" style={{ color: "var(--accent)", fontSize: 10 }}>
            {compressionNote}
          </div>
        )}
      </div>

      {!report ? (
        <Note>Enable the schedule on this sheet to look for compression.</Note>
      ) : report.blocked ? (
        <div style={{ padding: "8px 12px", color: "var(--danger)", fontSize: 11, lineHeight: 1.5 }}>
          ⚠ {report.blocked}
        </div>
      ) : report.candidates.length === 0 ? (
        <Note>No critical rows with duration to shorten.</Note>
      ) : (
        report.candidates.map((c) => (
          <button
            key={c.rowId}
            type="button"
            data-recovery-candidate={c.rowId}
            onClick={() => useSheetStore.getState().select(c.rowId as RowId, sheet.columns[0]?.id ?? null)}
            style={{
              display: "block",
              width: "100%",
              textAlign: "left",
              background: "transparent",
              border: 0,
              borderBottom: "1px solid var(--border)",
              padding: "6px 12px",
              font: "inherit",
              cursor: "pointer",
            }}
          >
            <div style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
              <span style={{ color: "var(--text)", wordBreak: "break-word" }}>{c.name}</span>
              <span style={{ flex: 1 }} />
              <span style={{ color: "var(--text)" }}>{c.durationDays}d</span>
            </div>
            <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
              {c.resources.length > 0 && <div>{c.resources.join(", ")}</div>}
              {c.cost !== null && (
                <div>
                  {money(c.cost)} · {money(c.dailyCost)}/day
                </div>
              )}
            </div>
          </button>
        ))
      )}

      {/* ⚠⚠ The gap §5.6 names and does not define, stated where somebody is
          deciding what to compress rather than buried in a module header. */}
      {report && !report.blocked && report.candidates.length > 0 && (
        <Note>⚠ {report.costToCrashNote}</Note>
      )}

      {/* ── §5.6's fragnets ────────────────────────────────────────────── */}
      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
          DELAY EVENTS · INSERTED INTO A SCENARIO, NEVER LIVE
        </div>
        {sheet.fragnets.length === 0 ? (
          <Note>
            No fragnets. One models a delay event as a small set of rows with logic, and
            change records will carry them{specRef("§8.6")}. Authoring is by agent or
            command palette — there is no editor here yet.
          </Note>
        ) : sheet.scenarios.length === 0 ? (
          <Note>
            {sheet.fragnets.length} fragnet(s), and no scenario to insert into. A delay
            event goes into a scenario first{specRef("§5.6")}{specRef("§8.6")} — fork one
            in the Scenarios panel.
          </Note>
        ) : (
          <>
            <Select
              ariaLabel="Delay event"
              value={fragnetId}
              onChange={setFragnetId}
              style={{ ...field, marginBottom: 4 }}
              options={[
                { value: "", label: "Which delay event…" },
                ...sheet.fragnets.map((f) => ({
                  value: f.id,
                  label: `${f.name} (${f.rows.length} rows)`,
                })),
              ]}
            />
            <Select
              ariaLabel="Scenario"
              value={scenarioId}
              onChange={setScenarioId}
              style={{ ...field, marginBottom: 4 }}
              options={[
                { value: "", label: "Into which scenario…" },
                ...sheet.scenarios.map((s) => ({
                  value: s.id,
                  label: s.name,
                })),
              ]}
            />
            <button
              type="button"
              onClick={insert}
              disabled={!fragnetId || !scenarioId || !selectedRowId}
              style={{ ...field, cursor: fragnetId && scenarioId && selectedRowId ? "pointer" : "default" }}
            >
              {selectedRowId ? `Hang it off row ${rowNumber}` : "Select the row it delays"}
            </button>
          </>
        )}
      </div>

      {/* ── §5.6's impact records ──────────────────────────────────────── */}
      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
          IMPACT RECORDS
        </div>
        {sheet.impacts.length === 0 ? (
          <Note>None. Inserting a delay event records one.</Note>
        ) : (
          sheet.impacts.map((i) => (
            <div key={i.id} style={{ marginBottom: 6 }}>
              <div style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
                <span style={{ color: "var(--text)", wordBreak: "break-word" }}>{i.name}</span>
                <span style={{ flex: 1 }} />
                {/* ⚠ A delta of 0 that is REAL — the delay absorbed into float —
                    is a finding, and reads differently from one the engine could
                    not measure. `blocked` below is what tells them apart. */}
                <span style={{ color: i.deltaDays > 0 ? "var(--danger)" : "var(--text)" }}>
                  {i.deltaDays > 0 ? `+${i.deltaDays}d` : `${i.deltaDays}d`}
                </span>
              </div>
              <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
                {i.projectFinishBefore && (
                  <div>
                    {i.projectFinishBefore} → {i.projectFinishAfter} · {i.insertedRowIds.length} rows
                  </div>
                )}
                {i.blocked && <div style={{ color: "var(--danger)" }}>⚠ {i.blocked}</div>}
              </div>
            </div>
          ))
        )}
      </div>

      {/* ── §5.6's windows analysis, window by window ──────────────────── */}
      <div data-recovery-windows style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
          WINDOWS · HOW THE FINISH MOVED, BASELINE TO BASELINE
        </div>
        {!series ? (
          <Note>Enable the schedule on this sheet to analyse its windows.</Note>
        ) : series.blocked ? (
          <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>{series.blocked}</div>
        ) : (
          <>
            {milestones.length > 0 && (
              <Select
                value={measureTo}
                onChange={setMeasureTo}
                style={{ ...field, marginBottom: 6 }}
                ariaLabel="Measure the finish of"
                options={[
                  { value: "", label: "Measure to: the project finish" },
                  ...milestones.map((m) => ({
                    value: m.id,
                    label: `Measure to: ${m.name}`,
                  })),
                ]}
              />
            )}
            {series.windows.map((w) => (
              <div key={`${w.from.baselineId}>${w.to.baselineId}`} data-window style={{ marginBottom: 8 }}>
                <div style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
                  <span style={{ color: "var(--text)", wordBreak: "break-word" }}>
                    {w.from.name} → {w.to.name}
                  </span>
                  <span style={{ flex: 1 }} />
                  {!w.blocked && (
                    <span
                      data-window-movement
                      style={{ color: w.movementWorkingDays > 0 ? "var(--danger)" : "var(--text)" }}
                    >
                      {signed(w.movementWorkingDays)} wd
                    </span>
                  )}
                </div>
                <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
                  {w.from.takenOn} → {w.to.takenOn}
                  {w.finishBefore && w.finishAfter && (
                    <>
                      {" "}· finish {w.finishBefore.date} → {w.finishAfter.date} ({signed(w.movementCalendarDays)} calendar days)
                    </>
                  )}
                </div>
                {w.blocked ? (
                  <div style={{ color: "var(--danger)", fontSize: 10, lineHeight: 1.5 }}>⚠ {w.blocked}</div>
                ) : (
                  <>
                    {w.charges.length === 0 ? (
                      <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
                        Nothing on the driving rows moved the finish in this window.
                      </div>
                    ) : (
                      w.charges.map((c) => (
                        <div
                          key={c.rowIds.join(",")}
                          data-window-charge
                          style={{ display: "flex", gap: 6, alignItems: "baseline", fontSize: 11 }}
                        >
                          <span style={{ color: c.days > 0 ? "var(--danger)" : "var(--text-dim)", fontSize: 10 }}>●</span>
                          <span style={{ color: "var(--text)", wordBreak: "break-word" }}>
                            {c.kind === "addedScope" ? `Added: ${c.names.join(", ")}` : c.names.join(", ")}
                          </span>
                          <span style={{ flex: 1 }} />
                          <span style={{ color: c.days > 0 ? "var(--danger)" : "var(--text)" }}>{signed(c.days)} wd</span>
                        </div>
                      ))
                    )}
                    {w.unchargedDays !== 0 && (
                      <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
                        {signed(w.unchargedDays)} wd not charged to a row: {w.finishBefore?.name} held the finish
                        when the window opened.
                      </div>
                    )}
                    {/* ⚠ The driving rows themselves, not only the charged ones — a
                        window that charged nothing still had a path, and the reader
                        checking the answer needs to see which. */}
                    <div data-window-path style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5, marginTop: 2 }}>
                      Driving at close: {w.drivingPath.map((p) => p.name).join(" → ")}
                    </div>
                  </>
                )}
              </div>
            ))}
            {series.skipped.length > 0 && (
              <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
                Left out: {series.skipped.map((s) => s.name).join(", ")} — partial baselines do not hold the
                project's finish.
              </div>
            )}
            <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
              ⚠ A negative charge is time recovered on that row, or float it had in hand when the window
              opened. {series.caveat}
            </div>
          </>
        )}
      </div>

      {/* ── §5.6's windows analysis ─────────────────────────────────── */}
      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
          WHAT MOVED BETWEEN TWO BASELINES
        </div>
        {sheet.baselines.length < 2 ? (
          <Note>
            Needs two baselines; this schedule has {sheet.baselines.length}. Comparing two
            points in HISTORY{specRef("§5.6")} is not built, because the activity log
            {specRef("§13.4")} records cell-level deltas, and rebuilding a past schedule
            from a trimmed one would compare against a schedule that never existed.
          </Note>
        ) : (
          <>
            <Select
              ariaLabel="From baseline"
              value={fromBaseline}
              onChange={setFromBaseline}
              style={{ ...field, marginBottom: 4 }}
              options={[
                { value: "", label: "From baseline…" },
                ...sheet.baselines.map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
            <Select
              ariaLabel="To baseline"
              value={toBaseline}
              onChange={setToBaseline}
              style={{ ...field, marginBottom: 4 }}
              options={[
                { value: "", label: "To baseline…" },
                ...sheet.baselines.map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
          </>
        )}

        {windows && (
          windows.blocked ? (
            <div style={{ color: "var(--danger)", fontSize: 10, lineHeight: 1.5 }}>⚠ {windows.blocked}</div>
          ) : (
            <>
              <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 4 }}>
                {windows.summary.slipped} slipped · {windows.summary.pulledEarlier} pulled earlier ·{" "}
                {windows.unchangedCount} unchanged
              </div>
              {windows.moved.slice(0, 12).map((m) => (
                <div key={m.rowId} style={{ display: "flex", gap: 6, alignItems: "baseline", marginBottom: 2 }}>
                  {/* ⚠⚠ Critical is MARKED, because a ranked slip list otherwise
                      reads as blame — and a row that slipped inside its float
                      caused nothing. */}
                  <span style={{ color: m.critical ? "var(--danger)" : "var(--text-dim)", fontSize: 10 }}>
                    {m.critical ? "●" : "○"}
                  </span>
                  <span style={{ color: "var(--text)", wordBreak: "break-word" }}>{m.name}</span>
                  <span style={{ flex: 1 }} />
                  <span style={{ color: "var(--text)" }}>
                    {m.finishDeltaDays > 0 ? `+${m.finishDeltaDays}d` : `${m.finishDeltaDays}d`}
                  </span>
                </div>
              ))}
              {(windows.addedRows.length > 0 || windows.removedRows.length > 0) && (
                <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4 }}>
                  Scope: {windows.addedRows.length} added, {windows.removedRows.length} removed
                </div>
              )}
              {/* ⚠⚠ The caveat, where the slip list is — not in a source file. */}
              <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
                ⚠ {windows.summary.caveat}
              </div>
            </>
          )
        )}
      </div>

      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }} data-forensic-delay-section>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
          <div style={{ fontWeight: 600 }}>{tr("Forensic delay")}</div>
          <div style={{ display: "flex", gap: 4 }}>
            {(
              [
                ["apab", "AP / AB"],
                ["tia", "TIA"],
                ["collapsed", "But-for"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                data-forensic-tab={k}
                aria-pressed={forensicTab === k}
                onClick={() => setForensicTab(k)}
                style={{
                  background: forensicTab === k ? "color-mix(in srgb, var(--accent) 18%, transparent)" : "transparent",
                  border: `1px solid ${forensicTab === k ? "var(--accent)" : "var(--border)"}`,
                  borderRadius: 3,
                  color: "var(--text)",
                  fontSize: 10,
                  padding: "1px 6px",
                  cursor: "pointer",
                }}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {forensicTab === "apab" && (() => {
          const activeBase =
            sheet.baselines.find((b) => b.id === forensicBaselineId) ??
            activeBaseline(sheet) ??
            sheet.baselines[0];
          if (!activeBase) {
            return <div style={{ color: "var(--text-dim)", fontSize: 10 }}>Take a baseline to compare As-Planned vs. As-Built.</div>;
          }
          const report = asPlannedVsAsBuilt(sheet, activeBase, derived);
          return (
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <Select
                ariaLabel="Forensic baseline"
                value={activeBase.id}
                onChange={setForensicBaselineId}
                style={field}
                options={sheet.baselines.map((b) => ({ value: b.id, label: b.name }))}
              />
              <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                Planned: {report.plannedFinish ?? "—"} · Current: {report.currentFinish ?? "—"} · Net Δ:{" "}
                {report.projectFinishVarianceDays !== null ? `${report.projectFinishVarianceDays}d` : "—"}
              </div>
              <div style={{ maxHeight: 110, overflowY: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
                {report.rows.slice(0, 12).map((r) => (
                  <div key={r.rowId} style={{ display: "flex", justifyContent: "space-between", fontSize: 10, gap: 6 }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {r.critical ? "● " : ""}{r.name}
                    </span>
                    <span style={{ color: (r.finishVarianceDays ?? 0) > 0 ? "var(--danger)" : "var(--text-dim)", flexShrink: 0 }}>
                      {r.finishVarianceDays === null ? "—" : r.finishVarianceDays > 0 ? `+${r.finishVarianceDays}d` : `${r.finishVarianceDays}d`}
                    </span>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(forensicDelayToMarkdown(report));
                    setExportStatus("Copied Markdown");
                  }}
                  style={{ ...field, width: "auto", cursor: "pointer", fontSize: 10 }}
                >
                  {tr("Copy Markdown")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(forensicDelayToCsv(report));
                    setExportStatus("Copied CSV");
                  }}
                  style={{ ...field, width: "auto", cursor: "pointer", fontSize: 10 }}
                >
                  {tr("Copy CSV")}
                </button>
                <button
                  type="button"
                  data-forensic-export-md
                  onClick={async () => {
                    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
                    const written = await saveArtifact({
                      defaultName: `${stem}-forensic-delay.md`,
                      data: forensicDelayToMarkdown(report),
                      mime: "text/markdown;charset=utf-8",
                      format: { label: "Markdown (.md)", extensions: ["md"] },
                      title: tr("Export delay report (MD)"),
                    });
                    setExportStatus(written ? "Exported Markdown" : "Export cancelled");
                  }}
                  style={{ ...field, width: "auto", cursor: "pointer", fontSize: 10 }}
                >
                  {tr("Export MD…")}
                </button>
                <button
                  type="button"
                  data-forensic-export-csv
                  onClick={async () => {
                    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
                    const written = await saveArtifact({
                      defaultName: `${stem}-forensic-delay.csv`,
                      data: forensicDelayToCsv(report),
                      mime: "text/csv;charset=utf-8",
                      format: ARTIFACT_FORMATS.csv,
                      title: tr("Export CSV…"),
                    });
                    setExportStatus(written ? "Exported CSV" : "Export cancelled");
                  }}
                  style={{ ...field, width: "auto", cursor: "pointer", fontSize: 10 }}
                >
                  {tr("Export CSV…")}
                </button>
              </div>
              {exportStatus && <div role="status" aria-live="polite" style={{ fontSize: 10, color: "var(--accent)" }}>{exportStatus}</div>}
            </div>
          );
        })()}

        {forensicTab === "tia" && (() => {
          const targetId = tiaTargetRowId || (sheet.rows[0] ? String(sheet.rows[0].id) : "");
          const tia = targetId
            ? runTimeImpactAnalysis(sheet, [
                { id: "tia_preview", name: "Modeled event", targetRowId: targetId, addedDays: tiaDays, category: tiaCategory },
              ])
            : null;
          return (
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <Select
                ariaLabel="TIA target row"
                value={targetId}
                onChange={setTiaTargetRowId}
                style={field}
                options={sheet.rows.slice(0, 40).map((r) => ({ value: String(r.id), label: nameOf(String(r.id)) }))}
              />
              <div style={{ display: "flex", gap: 4 }}>
                <input
                  type="number"
                  aria-label="TIA added days"
                  min={0}
                  value={tiaDays}
                  onChange={(e) => setTiaDays(Math.max(0, Number(e.target.value) || 0))}
                  style={{ ...field, width: 64 }}
                />
                <Select
                  ariaLabel="TIA delay category"
                  value={tiaCategory}
                  onChange={(v) => setTiaCategory(v as DelayCategory)}
                  style={{ ...field, flex: 1 }}
                  options={DELAY_CATEGORIES.map((c) => ({ value: c, label: c }))}
                />
              </div>
              {tia && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <div data-forensic-tia-result style={{ fontSize: 10, color: "var(--text-dim)" }}>
                    Pre: {tia.preImpactFinish ?? "—"} → Post: {tia.postImpactFinish ?? "—"} · Impact: {tia.totalImpactDays}d
                  </div>
                  <button
                    type="button"
                    data-forensic-tia-copy-md
                    onClick={() => {
                      const md = [
                        `# Time Impact Analysis — ${sheet.name || "Schedule"}`,
                        `Target row: ${nameOf(targetId)} · Added delay: ${tiaDays}d (${tiaCategory})`,
                        `Pre-impact finish: ${tia.preImpactFinish ?? "—"} → Post-impact finish: ${tia.postImpactFinish ?? "—"} · Net impact: ${tia.totalImpactDays}d`,
                      ].join("\n");
                      void navigator.clipboard?.writeText(md);
                      setExportStatus("Copied TIA summary");
                    }}
                    style={{ ...field, width: "auto", alignSelf: "flex-start", cursor: "pointer", fontSize: 10 }}
                  >
                    {tr("Copy TIA summary (MD)")}
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {forensicTab === "collapsed" && (() => {
          const targetId = collapsedRowId || (sheet.rows[0] ? String(sheet.rows[0].id) : "");
          const cab = targetId
            ? runCollapsedAsBuilt(sheet, [
                { rowId: targetId, subtractDays: collapsedDays, category: collapsedCategory },
              ])
            : null;
          return (
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <Select
                ariaLabel="Collapsed target row"
                value={targetId}
                onChange={setCollapsedRowId}
                style={field}
                options={sheet.rows.slice(0, 40).map((r) => ({ value: String(r.id), label: nameOf(String(r.id)) }))}
              />
              <div style={{ display: "flex", gap: 4 }}>
                <input
                  type="number"
                  aria-label="Delay days to subtract"
                  min={0}
                  value={collapsedDays}
                  onChange={(e) => setCollapsedDays(Math.max(0, Number(e.target.value) || 0))}
                  style={{ ...field, width: 64 }}
                />
                <Select
                  ariaLabel="Collapsed delay category"
                  value={collapsedCategory}
                  onChange={(v) => setCollapsedCategory(v as DelayCategory)}
                  style={{ ...field, flex: 1 }}
                  options={DELAY_CATEGORIES.map((c) => ({ value: c, label: c }))}
                />
              </div>
              {cab && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <div data-forensic-collapsed-result style={{ fontSize: 10, color: "var(--text-dim)" }}>
                    Current: {cab.currentFinish ?? "—"} → But-for: {cab.butForFinish ?? "—"} · Recoverable: {cab.recoverableDays}d
                  </div>
                  <button
                    type="button"
                    data-forensic-collapsed-copy-md
                    onClick={() => {
                      const md = [
                        `# Collapsed As-Built — ${sheet.name || "Schedule"}`,
                        `Extracted row: ${nameOf(targetId)} · Subtracted delay: ${collapsedDays}d (${collapsedCategory})`,
                        `Current finish: ${cab.currentFinish ?? "—"} → But-for finish: ${cab.butForFinish ?? "—"} · Recoverable: ${cab.recoverableDays}d`,
                      ].join("\n");
                      void navigator.clipboard?.writeText(md);
                      setExportStatus("Copied Collapsed summary");
                    }}
                    style={{ ...field, width: "auto", alignSelf: "flex-start", cursor: "pointer", fontSize: 10 }}
                  >
                    {tr("Copy collapsed summary (MD)")}
                  </button>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      <div
        data-record-delay-queue=""
        style={{
          padding: "8px 12px",
          borderTop: "1px solid var(--border)",
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--text-dim)" }}>
          {tr("Record delay review queue")} ({sheet.recordDelays?.length ?? 0})
        </div>
        {recordDelayStatus && (
          <div
            role="status"
            aria-live="polite"
            data-record-delay-status=""
            style={{ fontSize: 10, color: "var(--accent)", lineHeight: 1.4 }}
          >
            {recordDelayStatus}
          </div>
        )}
        {!sheet.recordDelays || sheet.recordDelays.length === 0 ? (
          <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
            {tr("No Record daily-log delays queued yet.")}
          </div>
        ) : (
          sheet.recordDelays.map((item) => {
            const matchDays = /(\d+)\s*(?:working\s*)?(?:day|days|d\b)/i.exec(item.delays);
            const inferredDays = matchDays ? Math.max(1, Math.min(365, Number.parseInt(matchDays[1]!, 10))) : 1;
            const isWeather = /rain|storm|snow|wind|ice|weather|heat|flood|freeze/i.test(
              `${item.delays} ${item.weather ?? ""}`,
            );
            const openLinks = buildResourceOpenUrl(
              serverUrl,
              { kind: "record_job", id: item.recordId, label: item.date || item.recordId },
              serverInfo?.deepLinks,
            );
            return (
              <div
                key={item.recordId}
                data-record-delay-item={item.recordId}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 4,
                  padding: "5px 7px",
                  fontSize: 10,
                  display: "flex",
                  flexDirection: "column",
                  gap: 3,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                  <strong style={{ color: "var(--text)", fontWeight: 600 }}>{item.date || item.recordId}</strong>
                  <span style={{ color: "var(--text-dim)", textTransform: "capitalize" }}>{item.status}</span>
                </div>
                <div style={{ color: "var(--text)" }}>{item.delays}</div>
                {item.weather && <div style={{ color: "var(--text-dim)" }}>{item.weather}</div>}
                <div style={{ display: "flex", gap: 4, marginTop: 2, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="tool"
                    data-record-delay-tia={item.recordId}
                    onClick={() => {
                      const target = selectedRowId ?? String(sheet.rows[0]?.id ?? "");
                      setForensicTab("tia");
                      if (target) setTiaTargetRowId(target);
                      setTiaDays(inferredDays);
                      setTiaCategory(isWeather ? "excusable-non-compensable" : "excusable-compensable");
                      setRecordDelayStatus(
                        `Seeded TIA with ${inferredDays}d (${isWeather ? "excusable-non-compensable" : "excusable-compensable"}) from ${item.date || item.recordId}.`,
                      );
                    }}
                    style={{ fontSize: 10, padding: "2px 6px" }}
                  >
                    {tr("Model in TIA")}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    data-record-delay-fragnet={item.recordId}
                    onClick={async () => {
                      const r = await conductor.dispatch(
                        "interop.modelRecordDelay",
                        {
                          recordId: item.recordId,
                          ...(selectedRowId ? { attachToRowId: selectedRowId } : {}),
                        },
                        { consent: "proposal" },
                      );
                      const res = (r.ok ? r.result : { error: r.error }) as {
                        error?: string;
                        scenarioName?: string;
                        addedDays?: number;
                        impact?: { deltaDays?: number };
                      };
                      if (res.error) {
                        setRecordDelayStatus(res.error);
                        return;
                      }
                      const delta = res.impact?.deltaDays ?? 0;
                      setRecordDelayStatus(
                        `Created sandboxed scenario "${res.scenarioName}" (${res.addedDays ?? inferredDays}d, Δ ${delta > 0 ? `+${delta}` : delta}d).`,
                      );
                    }}
                    style={{ fontSize: 10, padding: "2px 6px" }}
                  >
                    {tr("Create Fragnet")}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    data-record-delay-review={item.recordId}
                    onClick={() =>
                      void conductor.dispatch("interop.updateRecordDelayStatus", {
                        recordId: item.recordId,
                        status: "reviewed",
                      })
                    }
                    style={{ fontSize: 10, padding: "2px 6px" }}
                  >
                    {tr("Mark reviewed")}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    data-record-delay-dismiss={item.recordId}
                    onClick={() =>
                      void conductor.dispatch("interop.updateRecordDelayStatus", {
                        recordId: item.recordId,
                        status: "dismissed",
                      })
                    }
                    style={{ fontSize: 10, padding: "2px 6px" }}
                  >
                    {tr("Dismiss")}
                  </button>
                  <a
                    href={openLinks.webOpenUrl ?? openLinks.appUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="tool"
                    data-record-delay-open-record={item.recordId}
                    style={{ fontSize: 10, padding: "2px 6px", textDecoration: "none" }}
                  >
                    {tr("Open in Record")}
                  </a>
                </div>
              </div>
            );
          })
        )}
      </div>

      <Note>
        Solving for a target date{specRef("§5.6")} is undecided, and the spec says it
        probably should not exist — automatic compression produces schedules nobody
        believes.
      </Note>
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

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: "8px 12px", fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
      {children}
    </div>
  );
}
