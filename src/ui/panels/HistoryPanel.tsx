/**
 * §13.4's **sheet history** — the activity log, whole.
 *
 * ⚠⚠ **`structure` entries were recorded and unreadable.** Sheet diffs, §14's
 * permission changes and comments all write them, and nothing rendered one: a
 * `structure` entry carries no `rowId`, and the only surface was
 * `RowDetailPanel`'s `RowActivity`, which filters by `rowId`. Every structural
 * change in the product went into the log, was exportable by an agent through
 * `history.export`, and was invisible on screen. `activityLog.ts` carries why
 * that is the no-surface pattern arriving through a filter rather than a missing
 * importer.
 *
 * ⚠ **`RowActivity` is not replaced.** §13.4 asks for row history *and* sheet
 * history and they answer different questions — "what happened to this row" sits
 * beside the row, and "what happened to this programme" is a panel. The two
 * share `historyStore`, `filterHistory` and `toCsv` rather than a component.
 *
 * ⚠ The room's record wins while connected, and says so. §13.4's log is what an
 * audit argues from, and the local log is only what happened on this machine —
 * `historyStore` keeps the two separate on purpose and this panel must not blend
 * them into one list.
 *
 * ⚠ Laid out for the rail's 220px floor, like every panel since the Profiles
 * section was found crushed there.
 */

import { useEffect, useMemo, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { HISTORY_LIMIT, useHistoryStore } from "../../state/historyStore";
import { retentionCutoff } from "../../model/history";
import { useCollabStore } from "../../state/collabStore";
import { conductor } from "../../conductor/conductor";
import {
  authorsIn,
  byKind,
  countsByKind,
  describeAuthor,
  describeEntry,
  KIND_FILTERS,
  KIND_LABELS,
  inRange,
  matchesAuthor,
  newestFirst,
  parseDateRange,
  retentionLines,
  type KindFilter,
} from "./activityLog";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { specRef } from "../../specRef";
import { useT } from "../../i18n";

function isoDayOffset(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
}

export function HistoryPanel() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const entries = useHistoryStore((s) => s.entries);
  const droppedByAge = useHistoryStore((s) => s.droppedByAge);
  const droppedByCap = useHistoryStore((s) => s.droppedByCap);
  const retentionDays = useHistoryStore((s) => s.retentionDays);
  const retain = useHistoryStore((s) => s.retain);
  const startedAt = useHistoryStore((s) => s.startedAt);
  const fileTotal = useHistoryStore((s) => s.fileTotal);
  const remote = useHistoryStore((s) => s.remote);
  const connected = useCollabStore((s) => s.status === "live");
  const requestHistory = useCollabStore((s) => s.requestHistory);

  const [kind, setKind] = useState<KindFilter>("all");
  const [author, setAuthor] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [rangePreset, setRangePreset] = useState<"all" | "today" | "7d" | "30d" | "custom">("all");
  const [note, setNote] = useState<string | null>(null);
  const [expandedDiffId, setExpandedDiffId] = useState<string | null>(null);
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");

  /**
   * ⚠ Ask the room whenever this panel is open while connected, on
   * `RowActivity`'s precedent: a history request is cheap and a request rather
   * than a subscription, and asking only on connect shows a record that
   * silently ages while somebody watches it.
   */
  useEffect(() => {
    if (connected) requestHistory();
  }, [connected, requestHistory]);

  /**
   * §13.4's window, applied when the panel OPENS. The log prunes on append, so a
   * session left idle past the window would otherwise show entries the line above
   * the list says are not held.
   */
  useEffect(() => {
    retain(Date.now());
  }, [retain]);

  const showingRoom = connected && remote !== null;
  const source = showingRoom ? remote!.entries : entries;

  /**
   * §19's *"Audit export — the full activity log over a date range (§13.4)"*.
   *
   * ⚠ A bad range narrows NOTHING rather than emptying the list. Showing zero
   * entries while somebody is still typing "2026-0" reads as "there is no
   * history", which is a worse answer than showing everything and refusing at
   * the export.
   */
  const names = useMemo(
    () => ({
      // ⚠ §1.4's row NUMBER, null when the row is gone — `history.export`'s rule.
      rowNumber: (rowId: string) => {
        const i = sheet.rows.findIndex((r) => r.id === rowId);
        return i === -1 ? null : i + 1;
      },
      columnName: (columnId: string) =>
        sheet.columns.find((c) => c.id === columnId)?.name ?? columnId,
    }),
    [sheet],
  );

  const range = useMemo(() => parseDateRange(fromDay, toDay), [fromDay, toDay]);

  const shown = useMemo(() => {
    const byAuthor = author ? source.filter((e) => matchesAuthor(e, author)) : source;
    const dated = range.ok ? byAuthor.filter((e) => inRange(e, range)) : byAuthor;
    const q = search.trim().toLowerCase();
    const searched = q
      ? dated.filter((e) => `${describeEntry(e, names)} ${describeAuthor(e)}`.toLowerCase().includes(q))
      : dated;
    return newestFirst(byKind(searched, kind));
  }, [source, kind, author, range, search, names]);

  const counts = useMemo(() => countsByKind(source), [source]);
  const people = useMemo(() => authorsIn(source), [source]);

  const existingRows = useMemo(() => new Set(sheet.rows.map((r) => String(r.id))), [sheet.rows]);

  const applyRangePreset = (preset: "all" | "today" | "7d" | "30d") => {
    setRangePreset(preset);
    if (preset === "all") {
      setFromDay("");
      setToDay("");
      return;
    }
    const today = isoDayOffset(0);
    setToDay(today);
    setFromDay(preset === "today" ? today : preset === "7d" ? isoDayOffset(7) : isoDayOffset(30));
  };

  const restoreCellPoint = async (rowId: string, at: number) => {
    const res = (await conductor.dispatch("history.restoreRow", { rowId, at })) as {
      ok?: boolean;
      error?: string;
      result?: { error?: string; note?: string; restored?: boolean; changes?: number };
    };
    if (res.ok === false || res.error || res.result?.error) {
      setNote(res.result?.error ?? res.error ?? "Could not restore this row.");
      return;
    }
    if (res.result?.note) {
      setNote(res.result.note);
      return;
    }
    const rowNo = names.rowNumber(rowId);
    setNote(
      `Restored ${res.result?.changes ?? 1} cell(s)${rowNo ? ` on Row ${rowNo}` : ""} to ${new Date(at).toLocaleString()}.`,
    );
  };

  const exportLog = async (format: "csv" | "json" = "csv") => {
    if (!range.ok) {
      setNote(range.reason);
      return;
    }
    const filter = {
      ...(author ? { author } : {}),
      ...(kind === "all" ? {} : { kind }),
      ...(range.from === undefined ? {} : { from: range.from }),
      ...(range.to === undefined ? {} : { to: range.to }),
      ...(format === "json" ? { format: "json" as const } : {}),
    };
    const r = (await conductor.dispatch("history.export", filter)) as {
      result?: { csv?: string; json?: string; error?: string; source?: string; entries?: number };
    };
    const payload = format === "json" ? r.result?.json : r.result?.csv;
    if (!r.result || r.result.error || !payload) {
      setNote(r.result?.error ?? "Nothing to export.");
      return;
    }
    let written: string | null;
    try {
      written = await saveArtifact(
        format === "json"
          ? {
              defaultName: `audit-${sheet.name || "schedule"}.json`,
              data: payload,
              mime: "application/json;charset=utf-8",
              format: ARTIFACT_FORMATS.json,
              title: "Export JSON audit log",
            }
          : {
              defaultName: `activity-${sheet.name || "schedule"}.csv`,
              data: payload,
              mime: "text/csv;charset=utf-8",
              format: ARTIFACT_FORMATS.csv,
              title: "Export the activity record",
            },
      );
    } catch (e) {
      return setNote(`Could not write the file: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!written) return setNote("Export cancelled.");
    const n = r.result.entries ?? 0;
    setNote(`Exported ${n} entr${n === 1 ? "y" : "ies"} from the ${r.result.source} record (${format.toUpperCase()}).`);
  };

  return (
    <div className="rail-panel-body">
      <div className="rail-card" style={{ gap: 6 }}>
        <div className="rail-card-head">
          {tr("Sheet history")}{specRef("§13.4", "dot")}
        </div>

        {/* ⚠ Whose record this is, before the list — the caveat has to reach
            somebody who reads one line and stops. */}
        <div style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.45 }}>
          {showingRoom ? (
            <>
              From the <strong>room</strong> — everyone&rsquo;s changes, as the server
              recorded them.
              {remote!.total > remote!.entries.length
                ? ` ⚠ Showing the newest ${remote!.entries.length} of ${remote!.total} you can see.`
                : ""}
            </>
          ) : (
            <>
              Changes made <strong>on this machine</strong>
              {startedAt ? `, from ${new Date(startedAt).toLocaleString()}` : ""}. A
              colleague&rsquo;s edits are not here.
              {fileTotal > entries.length
                ? ` ⚠ Showing the newest ${entries.length} of ${fileTotal} in the file.`
                : ""}
            </>
          )}
        </div>
        {!showingRoom && (
          <div data-retention style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.45 }}>
            {retentionLines(
              {
                days: retentionDays,
                cutoff: retentionCutoff(Date.now(), retentionDays),
                droppedByAge,
                droppedByCap,
                ceiling: HISTORY_LIMIT,
              },
              (ms) => new Date(ms).toLocaleString(),
            ).join(" ")}
          </div>
        )}
      </div>

      <div className="rail-card" style={{ gap: 6 }}>
        <input
          type="search"
          data-history-search
          aria-label={tr("Search history")}
          placeholder={tr("Search history…")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rail-input"
        />
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {(
            [
              ["all", tr("All")],
              ["today", tr("Today")],
              ["7d", tr("7d")],
              ["30d", tr("30d")],
            ] as const
          ).map(([preset, label]) => (
            <button
              key={preset}
              type="button"
              className="rail-btn"
              data-history-range={preset}
              aria-pressed={rangePreset === preset}
              onClick={() => applyRangePreset(preset)}
              style={{
                borderColor: rangePreset === preset ? "var(--accent)" : undefined,
                color: rangePreset === preset ? "var(--accent)" : undefined,
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as KindFilter)}
          aria-label="Filter by kind"
          style={field}
        >
          {KIND_FILTERS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABELS[k]}
              {k === "all" ? ` (${source.length})` : ` (${counts[k]})`}
            </option>
          ))}
        </select>

        {/* ⚠ Offered only when the log names anybody. A picker with one empty
            option on a solo programme is a control that cannot do anything. */}
        {people.length > 0 && (
          <select
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            aria-label="Filter by person"
            style={{ ...field, marginTop: 4 }}
          >
            <option value="">Everyone</option>
            {people.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        )}

        {/* §19's date range. ⚠ Two boxes rather than a picker: the rail is
            220px and a native date input collapses in it. */}
        <input
          value={fromDay}
          onChange={(e) => {
            setRangePreset("custom");
            setFromDay(e.target.value);
          }}
          placeholder="From (YYYY-MM-DD)"
          aria-label="From date"
          style={{ ...field, marginTop: 4 }}
        />
        <input
          value={toDay}
          onChange={(e) => {
            setRangePreset("custom");
            setToDay(e.target.value);
          }}
          placeholder="To (YYYY-MM-DD)"
          aria-label="To date"
          style={{ ...field, marginTop: 2 }}
        />
        {!range.ok && (
          <div style={{ color: "var(--danger)", fontSize: 10, marginTop: 3 }}>{range.reason}</div>
        )}

        <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
          <button type="button" onClick={() => void exportLog("csv")} style={{ ...field, flex: 1, cursor: "pointer" }}>
            {tr("Export CSV…")}
          </button>
          <button type="button" onClick={() => void exportLog("json")} style={{ ...field, flex: 1, cursor: "pointer" }}>
            {tr("Export JSON audit…")}
          </button>
        </div>
        {note && (
          <div role="status" aria-live="polite" style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
            {note}
          </div>
        )}
      </div>

      {shown.length === 0 ? (
        <div style={{ padding: "10px 12px", fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>
          {source.length === 0
            ? "Nothing recorded yet. The log starts when the schedule is opened."
            : "Nothing matches this filter."}
        </div>
      ) : (
        shown.map((e) => {
          const canRestore = e.kind === "cell" && existingRows.has(String(e.rowId));
          return (
            <div
              key={e.id}
              style={{ padding: "6px 12px", borderBottom: "1px solid var(--border)", lineHeight: 1.5 }}
            >
              <div style={{ color: "var(--text)", wordBreak: "break-word", fontSize: 11 }}>
                {describeEntry(e, names)}
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                  color: "var(--text-dim)",
                  fontSize: 10,
                }}
              >
                <span>
                  {new Date(e.at).toLocaleString()} · {describeAuthor(e)}
                </span>
                {canRestore && (
                  <div style={{ display: "flex", gap: 4, alignItems: "center", flexShrink: 0 }}>
                    <button
                      type="button"
                      data-history-diff-toggle={e.id}
                      aria-expanded={expandedDiffId === e.id}
                      onClick={() => setExpandedDiffId((prev) => (prev === e.id ? null : e.id))}
                      style={{
                        fontSize: 10,
                        padding: "1px 6px",
                        border: "1px solid var(--border)",
                        borderRadius: 3,
                        background: "var(--bg-app)",
                        color: "var(--text-dim)",
                        cursor: "pointer",
                      }}
                    >
                      {expandedDiffId === e.id ? tr("Hide diff") : tr("Diff")}
                    </button>
                    <button
                      type="button"
                      data-testid="history-restore-btn"
                      onClick={() => void restoreCellPoint(String(e.rowId), e.at)}
                      style={{
                        fontSize: 10,
                        padding: "1px 6px",
                        border: "1px solid var(--border)",
                        borderRadius: 3,
                        background: "var(--bg-app)",
                        color: "var(--text)",
                        cursor: "pointer",
                      }}
                    >
                      Restore
                    </button>
                  </div>
                )}
              </div>
              {canRestore && expandedDiffId === e.id && (() => {
                const liveRow = sheet.rows.find((r) => String(r.id) === String(e.rowId));
                const liveVal = e.columnId && liveRow ? liveRow.cells[e.columnId] : undefined;
                const fmt = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : Array.isArray(v) ? `${v.length} item(s)` : String(v));
                return (
                  <div
                    data-history-diff-panel={e.id}
                    style={{
                      marginTop: 4,
                      padding: "4px 6px",
                      borderRadius: 3,
                      border: "1px solid var(--border)",
                      background: "var(--bg-app)",
                      fontSize: 10,
                      color: "var(--text-dim)",
                      lineHeight: 1.45,
                    }}
                  >
                    <div>Recorded: {fmt(e.before)} → {fmt(e.after)}</div>
                    <div>Current live value: <strong style={{ color: "var(--text)" }}>{fmt(liveVal)}</strong></div>
                  </div>
                );
              })()}
            </div>
          );
        })
      )}

      {showingRoom && remote && (remote.hasMore || remote.total > remote.entries.length) && remote.entries.length > 0 && (
        <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
          <button
            type="button"
            data-testid="load-older-history"
            onClick={() => requestHistory({ limit: 200, before: remote.entries[0]!.at })}
            style={{ ...field, cursor: "pointer" }}
          >
            {tr("Load older history")} ({remote.entries.length} / {remote.total})
          </button>
        </div>
      )}

      {/* ⚠ Where the neighbouring controls are. The sentence that stood here
          said §13.4's retention window was not built; it is, and the line under
          the heading states it — so this now names only where to change it. */}
      <div style={{ padding: "8px 12px", fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
        ⚠ Restoring a row and recovering a deleted one are on the row&rsquo;s own
        Activity section, beside the row they act on. How long changes are kept is
        set in Settings ▸ Advanced ▸ Data{specRef("§13.4")}.
      </div>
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
