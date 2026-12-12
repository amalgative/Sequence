import { useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useReportViewStore } from "../../state/reportViewStore";
import { conductor } from "../../conductor/actions";
import { Select } from "../../common/Select";
import { isGroupable } from "../../model/column";
import { REPORT_SUMMARY_FNS, type Report, type ReportSummaryFn } from "../../model/report";
import { specRef } from "../../specRef";
import { OrphanSnapshots, SnapshotList } from "../SnapshotView";

/**
 * §12.1 — reports: list, write, open.
 *
 * ⚠ Saves and deletes go through the CONDUCTOR (`report.save`, `report.delete`), not the store —
 * the same door an agent uses (invariant 9), so the validation a person meets is the validation an
 * agent meets, and there is one place a report is checked before it lands on the schedule.
 * ⚠ Columns are offered by NAME, because a report stores names (§12.1: "chosen by name").
 */

const OPS = ["equals", "notEquals", "contains", "notContains", "isEmpty", "isNotEmpty", "greaterThan", "lessThan"] as const;
const OP_LABEL: Record<(typeof OPS)[number], string> = {
  equals: "is",
  notEquals: "is not",
  contains: "contains",
  notContains: "does not contain",
  isEmpty: "is empty",
  isNotEmpty: "is not empty",
  greaterThan: "is after / more than",
  lessThan: "is before / less than",
};
const FN_LABEL: Record<ReportSummaryFn, string> = {
  count: "Count",
  sum: "Sum",
  average: "Average",
  min: "Minimum",
  max: "Maximum",
  earliest: "Earliest",
  latest: "Latest",
  worst: "Worst",
};

interface Draft {
  id?: string;
  name: string;
  columns: string[];
  conditions: { column: string; op: (typeof OPS)[number]; value: string }[];
  combinator: "and" | "or";
  groupBy: string;
  sortColumn: string;
  sortDir: "asc" | "desc";
  summaries: { column: string; fn: ReportSummaryFn }[];
  includeSummaryRows: boolean;
}

const blank = (): Draft => ({
  name: "",
  columns: [],
  conditions: [],
  combinator: "and",
  groupBy: "",
  sortColumn: "",
  sortDir: "asc",
  summaries: [],
  includeSummaryRows: false,
});

function draftOf(r: Report): Draft {
  return {
    id: r.id,
    name: r.name,
    columns: r.columns,
    conditions: r.filter.conditions.map((c) => ({ column: c.column, op: c.op as Draft["conditions"][number]["op"], value: c.value === undefined ? "" : String(c.value) })),
    combinator: r.filter.combinator,
    groupBy: r.groupBy[0] ?? "",
    sortColumn: r.sort[0]?.column ?? "",
    sortDir: r.sort[0]?.dir ?? "asc",
    summaries: r.summaries,
    includeSummaryRows: r.includeSummaryRows,
  };
}

export function ReportsPanel() {
  const sheet = useSheetStore((s) => s.sheet);
  const openReport = useReportViewStore((s) => s.open);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const reports = sheet.reports ?? [];
  const names = sheet.columns.map((c) => c.name);
  const groupable = sheet.columns.filter(isGroupable).map((c) => c.name);
  const nameOptions = names.map((n) => ({ value: n, label: n }));

  const save = async () => {
    if (!draft) return;
    const r = await conductor.dispatch("report.save", {
      ...(draft.id ? { id: draft.id } : {}),
      name: draft.name.trim(),
      columns: draft.columns,
      filter: {
        combinator: draft.combinator,
        conditions: draft.conditions.map((c) => ({ column: c.column, op: c.op, ...(c.op === "isEmpty" || c.op === "isNotEmpty" ? {} : { value: c.value }) })),
      },
      groupBy: draft.groupBy ? [draft.groupBy] : [],
      sort: draft.sortColumn ? [{ column: draft.sortColumn, dir: draft.sortDir }] : [],
      summaries: draft.summaries,
      includeSummaryRows: draft.includeSummaryRows,
    });
    const res = (r.ok ? r.result : { error: r.error }) as { saved?: string; error?: string };
    if (res.error) return setMessage({ text: res.error, error: true });
    setMessage({ text: `Saved “${draft.name.trim()}”.` });
    setDraft(null);
    if (res.saved) openReport(res.saved);
  };

  const remove = async (r: Report) => {
    const res = await conductor.dispatch("report.delete", { reportId: r.id });
    setMessage(res.ok ? { text: `Deleted “${r.name}” — Undo brings it back.` } : { text: res.error, error: true });
  };

  return (
    // ⚠ The panel scrolls ITSELF, as every rail panel does (`CostPanel`, `ViewsPanel`): the rail's
    //   host leaves overflow to its panel, and a long form here scrolled the whole WINDOW instead —
    //   menu bar off the top, status bar over the grid. Found by driving the dashboards editor.
    <div style={{ overflow: "auto", height: "100%", fontSize: 12 }}>
      <div style={head}>REPORTS{specRef("§12.1")}</div>
      <p style={note}>A report covers this schedule only. Reporting across schedules comes with projects.</p>
      {message && (
        <p role={message.error ? "alert" : "status"} style={{ ...note, color: message.error ? "var(--danger)" : "var(--text)" }}>
          {message.text}
        </p>
      )}

      {!draft && (
        <div style={{ padding: "4px 12px" }}>
          <button className="tool" onClick={() => (setDraft(blank()), setMessage(null))}>
            New report
          </button>
        </div>
      )}

      {!draft &&
        reports.map((r) => (
          <div key={r.id}>
          <div data-report-item style={{ padding: "6px 12px", borderBottom: "1px solid var(--border)", display: "flex", gap: 6, alignItems: "center" }}>
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
            <button className="tool" onClick={() => openReport(r.id)}>
              Open
            </button>
            <button className="tool" onClick={() => (setDraft(draftOf(r)), setMessage(null))}>
              Edit
            </button>
            <button className="tool" aria-label={`Delete ${r.name}`} onClick={() => void remove(r)}>
              ✕
            </button>
          </div>
          <SnapshotList sourceId={r.id} />
          </div>
        ))}
      {!draft && reports.length === 0 && <p style={note}>No reports yet.</p>}
      {!draft && <OrphanSnapshots kind="report" />}

      {draft && (
        <div style={{ padding: "6px 12px", display: "grid", gap: 8 }}>
          <label style={lab}>
            Name
            <input aria-label="Report name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} style={field} />
          </label>

          <fieldset style={box}>
            <legend>Columns (none ticked = every visible column)</legend>
            <div style={{ maxHeight: 140, overflow: "auto" }}>
              {names.map((n) => (
                <label key={n} style={{ display: "block" }}>
                  <input
                    type="checkbox"
                    checked={draft.columns.includes(n)}
                    onChange={(e) => setDraft({ ...draft, columns: e.target.checked ? [...draft.columns, n] : draft.columns.filter((x) => x !== n) })}
                  />{" "}
                  {n}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset style={box}>
            <legend>Only rows where</legend>
            {draft.conditions.map((c, i) => (
              <div key={i} style={{ display: "grid", gap: 3, marginBottom: 6 }}>
                <Select ariaLabel={`Condition ${i + 1} column`} value={c.column} options={nameOptions} onChange={(v) => setDraft({ ...draft, conditions: draft.conditions.map((x, j) => (j === i ? { ...x, column: v } : x)) })} />
                <Select
                  ariaLabel={`Condition ${i + 1} test`}
                  value={c.op}
                  options={OPS.map((o) => ({ value: o, label: OP_LABEL[o] }))}
                  onChange={(v) => setDraft({ ...draft, conditions: draft.conditions.map((x, j) => (j === i ? { ...x, op: v } : x)) })}
                />
                {c.op !== "isEmpty" && c.op !== "isNotEmpty" && (
                  <input aria-label={`Condition ${i + 1} value`} value={c.value} placeholder="value, or a date as 2026-03-01" onChange={(e) => setDraft({ ...draft, conditions: draft.conditions.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} style={field} />
                )}
                <button className="tool" onClick={() => setDraft({ ...draft, conditions: draft.conditions.filter((_, j) => j !== i) })}>
                  Remove
                </button>
              </div>
            ))}
            {draft.conditions.length > 1 && (
              <Select ariaLabel="Combine conditions" value={draft.combinator} options={[{ value: "and", label: "All must match" }, { value: "or", label: "Any may match" }]} onChange={(v) => setDraft({ ...draft, combinator: v })} />
            )}
            <button className="tool" disabled={names.length === 0} onClick={() => setDraft({ ...draft, conditions: [...draft.conditions, { column: names[0], op: "equals", value: "" }] })}>
              Add a condition
            </button>
          </fieldset>

          <label style={lab}>
            Group by
            <Select ariaLabel="Group by" value={draft.groupBy} options={[{ value: "", label: "No grouping" }, ...groupable.map((n) => ({ value: n, label: n }))]} onChange={(v) => setDraft({ ...draft, groupBy: v })} />
          </label>

          <label style={lab}>
            Sort by
            <Select ariaLabel="Sort by" value={draft.sortColumn} options={[{ value: "", label: "Schedule order" }, ...nameOptions]} onChange={(v) => setDraft({ ...draft, sortColumn: v })} />
            {draft.sortColumn && <Select ariaLabel="Sort direction" value={draft.sortDir} options={[{ value: "asc", label: "Ascending" }, { value: "desc", label: "Descending" }]} onChange={(v) => setDraft({ ...draft, sortDir: v })} />}
          </label>

          <fieldset style={box}>
            <legend>Summary rows</legend>
            {draft.summaries.map((s, i) => (
              <div key={i} style={{ display: "grid", gap: 3, marginBottom: 6 }}>
                <Select ariaLabel={`Summary ${i + 1} function`} value={s.fn} options={REPORT_SUMMARY_FNS.map((f) => ({ value: f, label: FN_LABEL[f] }))} onChange={(v) => setDraft({ ...draft, summaries: draft.summaries.map((x, j) => (j === i ? { ...x, fn: v } : x)) })} />
                <Select ariaLabel={`Summary ${i + 1} column`} value={s.column} options={nameOptions} onChange={(v) => setDraft({ ...draft, summaries: draft.summaries.map((x, j) => (j === i ? { ...x, column: v } : x)) })} />
                <button className="tool" onClick={() => setDraft({ ...draft, summaries: draft.summaries.filter((_, j) => j !== i) })}>
                  Remove
                </button>
              </div>
            ))}
            <button className="tool" disabled={names.length === 0} onClick={() => setDraft({ ...draft, summaries: [...draft.summaries, { column: names[0], fn: "count" }] })}>
              Add a summary
            </button>
          </fieldset>

          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={draft.includeSummaryRows} onChange={(e) => setDraft({ ...draft, includeSummaryRows: e.target.checked })} />
            Also list rows that roll up others (they count the same work twice)
          </label>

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

const head: React.CSSProperties = { padding: "8px 12px 4px", color: "var(--text-dim)", fontSize: 10, letterSpacing: 0.4 };
const note: React.CSSProperties = { padding: "0 12px", margin: "4px 0", color: "var(--text-dim)", fontSize: 11, lineHeight: 1.5 };
const lab: React.CSSProperties = { display: "grid", gap: 3 };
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
