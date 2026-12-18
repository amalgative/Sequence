/**
 * Views and filters — `spec.md` §6.8.
 *
 * "Views are objects: named, described, and owned." They live on the sheet and
 * travel with the file, which is §0.1's deliberate break from the established schedulers — where a
 * layout is per-user, unshareable, and dies with the machine it was made on.
 *
 * ⚠ **Applying a view is not an edit.** It changes how the sheet is looked at
 * and touches no cell (§3.4), so it does not enter the undo stack. Putting a
 * glance and a data change on the same stack makes Ctrl+Z unpredictable.
 *
 * ⚠ **`shared` is intent, not permission.** Invariant 6 puts permission on the
 * server, per reader, per row, per column. There is no server until Phase 4, so
 * the badge below records what someone meant and protects nothing.
 */

import { useRef, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { savedViewWords } from "../../state/savedViewSettings";
import { Toggle } from "../../common/Toggle";
import { Select } from "../../common/Select";
import { COLUMN_TYPES, type ColumnId, type ColumnType } from "../../model";
import { isGroupable } from "../../model/column";
import { hideRefusal } from "../../model/columnPlacement";
import { BAR_LABEL_SLOTS, NAME_COLUMN, ROW_HEIGHT_MAX, ROW_HEIGHT_MIN, describeViewSummary } from "../../model/view";
import { describeConversion, previewConversion } from "../../model/convert";
import { specRef } from "../../specRef";
import { affirming } from "../buttonWeight";
import { conductor } from "../../conductor/actions";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { useColumnSetsStore } from "../../state/columnSetsStore";
import { useT } from "../../i18n";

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

const btn: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 11,
  padding: "2px 7px",
};

export function ViewsPanel() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const view = useSheetStore((s) => s.view);
  const saveView = useSheetStore((s) => s.saveView);
  const applyView = useSheetStore((s) => s.applyView);
  const deleteView = useSheetStore((s) => s.deleteView);
  const duplicateView = useSheetStore((s) => s.duplicateView);
  const setDefaultView = useSheetStore((s) => s.setDefaultView);
  const setSearch = useSheetStore((s) => s.setSearch);
  /** For a saved Calendar person's name (`savedViewWords`). */
  const pool = useResourcePoolStore((s) => s.pool);

  const [name, setName] = useState("");
  const [viewFilterText, setViewFilterText] = useState("");
  const [updatedId, setUpdatedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [viewNote, setViewNote] = useState<{ text: string; error?: boolean } | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  const describeCurrent = () =>
    describeViewSummary({
      search: view.search,
      filter: view.filter,
      sort: view.sort,
      flatten: view.flatten,
      groupBy: view.groupBy,
      columns: sheet.columns,
    });

  const viewQuery = viewFilterText.trim().toLowerCase();
  const visibleViews = sheet.views.filter((v) => {
    if (!viewQuery) return true;
    const summary = describeViewSummary({
      search: v.search,
      filter: v.filter,
      sort: v.sort,
      flatten: v.flatten,
      groupBy: v.groupBy,
      columns: sheet.columns,
      emptyText: "no filter",
    });
    const hay = `${v.name} ${v.description ?? ""} ${summary}`.toLowerCase();
    return hay.includes(viewQuery);
  });

  const exportViewsJson = async () => {
    const r = await conductor.dispatch("view.exportJson", {});
    const res = (r.ok ? r.result : { error: String(r.error) }) as { filename?: string; json?: string; count?: number; error?: string };
    if (res.error || typeof res.json !== "string") {
      setViewNote({ text: res.error ?? "Could not export views.", error: true });
      return;
    }
    const written = await saveArtifact({
      defaultName: res.filename ?? "views.json",
      data: res.json,
      mime: "application/json;charset=utf-8",
      format: ARTIFACT_FORMATS.json,
      title: tr("Export saved views JSON"),
    });
    setViewNote({
      text: written ? `Exported ${res.count ?? 0} saved view${res.count === 1 ? "" : "s"}.` : "Export cancelled.",
    });
  };

  const importViewsJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const json = await file.text();
      const r = await conductor.dispatch("view.importJson", { json });
      const res = (r.ok ? r.result : { error: String(r.error) }) as { imported?: number; skipped?: number; error?: string };
      if (res.error) {
        setViewNote({ text: res.error, error: true });
        return;
      }
      const n = res.imported ?? 0;
      setViewNote({
        text: n > 0 ? `Imported ${n} saved view${n === 1 ? "" : "s"}.` : "No valid saved views found in file.",
        error: n === 0,
      });
    } catch (e) {
      setViewNote({ text: e instanceof Error ? e.message : String(e), error: true });
    }
  };

  const commitRename = async (viewId: string) => {
    const trimmed = renameText.trim();
    if (!trimmed) return;
    const r = await conductor.dispatch("view.rename", { viewId, name: trimmed });
    const res = (r.ok ? r.result : { error: String(r.error) }) as { renamed?: string; error?: string };
    if (res.error) {
      setViewNote({ text: res.error, error: true });
      return;
    }
    setRenamingId(null);
    setRenameText("");
    setViewNote({ text: `Renamed view to “${trimmed}”.` });
  };

  return (
    <div className="rail-panel-body">
      <div className="rail-card">
        <div className="rail-card-head" style={{ gap: 4, flexWrap: "wrap" }}>
          <span>{tr("Save current view")}</span>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            <button
              type="button"
              data-views-export-json
              disabled={sheet.views.length === 0}
              onClick={() => void exportViewsJson()}
              className="rail-btn"
            >
              {tr("Export JSON…")}
            </button>
            <button
              type="button"
              data-views-import-json
              onClick={() => importRef.current?.click()}
              className="rail-btn"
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
                void importViewsJson(file);
              }}
            />
          </div>
        </div>
        <div style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.4 }}>
          {describeCurrent()}
        </div>
        <div className="rail-row">
          <input
            aria-label="New view name"
            value={name}
            placeholder="Name this view…"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && name.trim()) {
                saveView(name.trim());
                setName("");
              }
            }}
            className="rail-input"
            style={{ flex: 1 }}
          />
          <button
            type="button"
            disabled={!name.trim()}
            onClick={() => {
              saveView(name.trim());
              setName("");
            }}
            className={name.trim() ? "rail-btn rail-btn-primary" : "rail-btn"}
          >
            {tr("Save")}
          </button>
        </div>
        {sheet.views.length > 0 && (
          <input
            type="search"
            data-views-search
            aria-label={tr("Search views")}
            placeholder={tr("Search views…")}
            value={viewFilterText}
            onChange={(e) => setViewFilterText(e.target.value)}
            className="rail-input"
            style={{ marginTop: 4 }}
          />
        )}
        {viewNote && (
          <div
            role={viewNote.error ? "alert" : "status"}
            aria-live="polite"
            style={{ color: viewNote.error ? "var(--danger)" : "var(--text-dim)", fontSize: 10, marginTop: 4 }}
          >
            {viewNote.text}
          </div>
        )}
      </div>

      {sheet.views.length === 0 ? (
        <div className="rail-card">
          <div style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.45 }}>
            No views yet. Filter or sort the sheet, then save it as one so it travels with the file.
          </div>
        </div>
      ) : visibleViews.length === 0 ? (
        <div className="rail-card">
          <div style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.45 }}>
            {tr("No saved views match search.")}
          </div>
        </div>
      ) : null}

      {visibleViews.map((v) => {
        const isDefault = sheet.defaultViewId === v.id;
        const isRenaming = renamingId === v.id;
        return (
          <div key={v.id} data-saved-view-card={v.id} className="rail-card" style={{ gap: 5 }}>
            <div className="rail-card-head">
              {isRenaming ? (
                <div className="rail-row" style={{ gap: 4, flex: 1 }}>
                  <input
                    data-view-rename-input={v.id}
                    aria-label={tr("Rename view")}
                    value={renameText}
                    onChange={(e) => setRenameText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void commitRename(v.id);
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
                    data-view-rename-save={v.id}
                    disabled={!renameText.trim()}
                    onClick={() => void commitRename(v.id)}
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
                <div className="rail-row" style={{ gap: 6 }}>
                  <strong style={{ color: "var(--text)", fontSize: 12 }}>{v.name}</strong>
                  {isDefault && (
                    <span style={{ color: "var(--accent, #22c55e)", fontSize: 10 }}>default</span>
                  )}
                  {/* Intent, not protection — see the file header. */}
                  <span style={{ color: "var(--text-dim)", fontSize: 10, fontWeight: 400 }}>
                    {v.shared ? "shared" : "personal"}
                  </span>
                </div>
              )}
              <button
                type="button"
                aria-label={`Delete view ${v.name}`}
                onClick={() => deleteView(v.id)}
                className="rail-btn"
                style={{ color: "var(--text-dim)", padding: "2px 6px", minHeight: 22 }}
              >
                ✕
              </button>
            </div>
            {v.description && (
              <div style={{ color: "var(--text-dim)", fontSize: 11 }}>{v.description}</div>
            )}
            <div style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.4 }}>
              {describeViewSummary({
                search: v.search,
                filter: v.filter,
                sort: v.sort,
                flatten: v.flatten,
                groupBy: v.groupBy,
                columns: sheet.columns,
                emptyText: "no filter",
              })}
              {/* The Board's axes and the Calendar's person (0.6.6) — only those the view carries. */}
              {savedViewWords(sheet, pool, v).map((w) => ` · ${w}`).join("")}
            </div>
            <div className="rail-row" style={{ flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => {
                  applyView(v.id);
                  // The grid reads `search` from the store's view state; keep the
                  // filter box in step so the two never disagree on screen.
                  setSearch(v.search);
                }}
                className="rail-btn"
              >
                Apply
              </button>
              <button
                type="button"
                data-view-update={v.id}
                title="Overwrite this saved view with current filters, layout, and Gantt zoom"
                onClick={() => {
                  void conductor.dispatch("view.update", { viewId: v.id }).then((r) => {
                    if (r.ok) setUpdatedId(v.id);
                  });
                }}
                className="rail-btn"
              >
                {updatedId === v.id ? "Updated" : "Update"}
              </button>
              <button
                type="button"
                data-view-rename={v.id}
                onClick={() => {
                  setRenamingId(v.id);
                  setRenameText(v.name);
                }}
                className="rail-btn"
              >
                {tr("Rename")}
              </button>
              <button type="button" onClick={() => duplicateView(v.id, `${v.name} (copy)`)} className="rail-btn">
                {tr("Duplicate")}
              </button>
              <button type="button" onClick={() => setDefaultView(isDefault ? null : v.id)} className="rail-btn">
                {isDefault ? "Unset default" : "Make default"}
              </button>
            </div>
          </div>
        );
      })}

      <FilterBuilder />
      <GroupByPicker />
      <BarLabelPicker />
      <RowHeightPicker />
      <ColumnVisibility />
      <ColumnSetsSection />
    </div>
  );
}

/**
 * §2.2's conversion preview — "the dialog reports how many cells convert
 * cleanly, how many coerce, and how many will be emptied, BEFORE anything is
 * written. A conversion that would empty cells requires a second confirmation."
 *
 * ⚠ **Two buttons, and the destructive one is not the default.** The confirm
 * only appears when cells would be lost, and it names the number rather than
 * saying "are you sure" — a confirmation that does not say what it costs is a
 * speed bump, not a safeguard.
 */
function ConvertDialog({
  columnId,
  type,
  onClose,
}: {
  columnId: ColumnId;
  type: ColumnType;
  onClose: () => void;
}) {
  const sheet = useSheetStore((s) => s.sheet);
  const convert = useSheetStore((s) => s.convertColumnType);
  const column = sheet.columns.find((c) => c.id === columnId);
  if (!column) return null;

  const preview = previewConversion(sheet.rows, column, { ...column, type });
  const destructive = preview.needsConfirmation;

  return (
    <div
      style={{
        border: `1px solid ${destructive ? "var(--danger, #c0392b)" : "var(--border)"}`,
        borderRadius: 4,
        padding: "8px 9px",
        marginTop: 8,
      }}
    >
      <div style={{ color: "var(--text)", marginBottom: 4 }}>
        {column.name}: {column.type} → {type}
      </div>
      <div style={{ color: "var(--text-dim)", lineHeight: 1.5, marginBottom: 6 }}>
        {describeConversion(preview)}
      </div>

      {preview.samples.length > 0 && (
        <div style={{ marginBottom: 8, fontSize: 10, lineHeight: 1.5 }}>
          {preview.samples.slice(0, 4).map((s, i) => (
            <div
              key={i}
              style={{ color: s.to === null ? "var(--danger, #c0392b)" : "var(--text-dim)" }}
            >
              {s.to === null ? "emptied" : "changed"}: “{s.from}” — {s.note}
            </div>
          ))}
        </div>
      )}

      <div style={{ display: "flex", gap: 5 }}>
        <button onClick={onClose} style={btn}>
          Cancel
        </button>
        {/*
          ⚠⚠ **The non-destructive branch was a NO-OP and it looked like a
          decision.** This was one `style` object with two ternaries falling back
          to `var(--text)` and `var(--border)` — which is exactly what `btn`
          above already sets. So an ordinary Convert rendered byte-identically to
          the Cancel beside it: an affirming action drawn as its own dismissal.
          Only the destructive case ever differed from `btn` at all.

          ⚠ The DESTRUCTIVE branch is deliberately unchanged — outlined danger,
          exactly as it was. It was already distinct from Cancel, so it is not
          part of this defect, and whether danger reads as outlined or filled is
          an open cross-product question with Redline that no session should
          settle by editing one repo.
        */}
        <button
          onClick={() => {
            convert(columnId, type);
            onClose();
          }}
          style={
            destructive
              ? {
                  ...btn,
                  color: "var(--danger, #c0392b)",
                  borderColor: "var(--danger, #c0392b)",
                }
              : { ...btn, ...affirming }
          }
        >
          {destructive ? `Convert and empty ${preview.emptied}` : "Convert"}
        </button>
      </div>
    </div>
  );
}

const FILTER_OPS = [
  { value: "equals", label: "is" },
  { value: "notEquals", label: "is not" },
  { value: "contains", label: "contains" },
  { value: "notContains", label: "does not contain" },
  { value: "greaterThan", label: ">" },
  { value: "lessThan", label: "<" },
  { value: "isEmpty", label: "is empty" },
  { value: "isNotEmpty", label: "is not empty" },
] as const;

/**
 * §3.4's saved filter — "a set of conditions on any columns, combined with
 * AND/OR groups".
 *
 * ⚠ **Distinct from the free-text box**, and they compose: this narrows the
 * sheet, then search narrows that. §3.4 lists both, and `ViewSchema.filter` has
 * carried the field since views were added with nothing ever reading it.
 *
 * ⚠ **Filtering never hides a match's ancestors or descendants** — `arrange`
 * keeps them, greyed and uncounted (§3.4). That is why the count below says
 * "N of M rows" while more than N rows are on screen; it is the honest number.
 * ⛔⛔ **AND/OR NESTING IS NOT MODELLED EITHER, AND THIS SAID IT WAS** — corrected 2026-09-16
 * while sizing it for the 0.6.0 sprint. `FilterSchema` is `{ combinator, conditions[] }`: ONE flat
 * list with ONE combinator, and no recursive group anywhere in `model/view.ts`. The panel edits
 * exactly what the model holds.
 * ⚠ The claim mattered because it made the gap look like a panel job. §3.4 asks for *"conditions on
 * any columns, combined with AND/OR groups"*, and delivering that needs a recursive schema, the
 * evaluator in `arrange`, the panel, and a migration for every saved view — not an afternoon in
 * this file. **A comment that says the hard half is already done is worse than no comment**, and
 * this repo has now found that shape in a phase gate, a status row and here, in one week.
 */
/**
 * Group by — §3.4, ROADMAP 2.5.
 *
 * "Group by any dropdown, contact, symbol or date column, with counts and
 * per-group summary rows."
 *
 * ⚠ **The picker offers only those four types**, and says so when a sheet has
 * none of them rather than presenting an empty dropdown. `ViewSchema.groupByColumnId`
 * had carried this field since views were added with nothing reading it.
 *
 * ⚠ Grouping REPLACES the hierarchy while it is on (§3.4), which is stated here
 * because it is genuinely surprising the first time: the indents vanish and
 * every row sits flat under its group. Clearing the group restores the tree —
 * nothing was moved.
 */
/**
 * §6.2's bar label slots — "left, right, inside, above — each slot bound to any
 * column or a formula".
 *
 * ⚠ A formula needs nothing special here: a formula lives in a COLUMN (§3.6), so
 * binding a slot to that column binds it to the formula.
 *
 * ⚠ These are the SCREEN's slots. An output template keeps its own
 * (`output/template.ts`) on purpose — §12.5 says the working view and the
 * published artifact are different objects, and a report may caption bars with
 * the client's reference while the working view shows the task name. Period
 * bands went the other way because a band states a fact about the programme.
 */
/**
 * §6.2 — "Row height [...] adjustable".
 *
 * ⚠ One control for BOTH panels, because they are one view. The grid and the
 * Gantt are aligned by row index × row height, so a per-panel setting would not
 * be a preference, it would be a misalignment with a dial on it.
 */
function RowHeightPicker() {
  const rowHeight = useSheetStore((s) => s.view.rowHeight);
  const setRowHeight = useSheetStore((s) => s.setRowHeight);
  return (
    <div style={{ borderTop: "1px solid var(--border)", marginTop: 10, paddingTop: 8 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span style={{ color: "var(--text)" }}>Row height</span>
        <input
          aria-label="Row height"
          type="range"
          min={ROW_HEIGHT_MIN}
          max={ROW_HEIGHT_MAX}
          value={rowHeight}
          onChange={(e) => setRowHeight(Number(e.target.value))}
          style={{ flex: 1, minWidth: 0 }}
        />
        <span style={{ color: "var(--text-dim)", width: 32, textAlign: "right" }}>{rowHeight}</span>
      </div>
    </div>
  );
}

function BarLabelPicker() {
  const sheet = useSheetStore((s) => s.sheet);
  const barLabels = useSheetStore((s) => s.view.barLabels);
  const setBarLabelSlot = useSheetStore((s) => s.setBarLabelSlot);

  const options = [
    { value: "", label: "— none —" },
    { value: NAME_COLUMN, label: "Task name" },
    ...sheet.columns.filter((c) => !c.hidden).map((c) => ({ value: c.id, label: c.name })),
  ];

  return (
    <div style={{ borderTop: "1px solid var(--border)", marginTop: 10, paddingTop: 8 }}>
      <div style={{ color: "var(--text)", marginBottom: 6 }}>Bar labels</div>
      {BAR_LABEL_SLOTS.map((slot) => (
        <div key={slot} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 5 }}>
          <span style={{ width: 46, color: "var(--text-dim)", textTransform: "capitalize" }}>
            {slot}
          </span>
          <Select
            ariaLabel={`Bar label ${slot}`}
            value={barLabels[slot] ?? ""}
            onChange={(v) => setBarLabelSlot(slot, v === "" ? null : v)}
            options={options}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * §3.4's grouping levels — one row per level, outermost first.
 *
 * ## ⚠⚠ THE ORDER IS THE FEATURE
 *
 * Trade inside Status and Status inside Trade are different screens, so the
 * levels are reorderable and are drawn top-to-bottom in the order they nest.
 * ▶ The arrows say which way is outer; a flat list of checkboxes would let
 * somebody pick two columns and have no way to say which one divides first.
 *
 * ⚠ A column already used is removed from the OTHER levels' options rather than
 * offered and then dropped by the store. Offering a choice that silently does
 * nothing is the shape `MenuBar` renders disabled for exactly this reason.
 */
function GroupByPicker() {
  const sheet = useSheetStore((s) => s.sheet);
  const groupBy = useSheetStore((s) => s.view.groupBy);
  const setGroupBy = useSheetStore((s) => s.setGroupBy);
  const groupable = sheet.columns.filter((c) => !c.hidden && isGroupable(c));
  const used = new Set(groupBy);
  const spare = groupable.filter((c) => !used.has(c.id));
  /*
   * ## ⚠⚠ A LEVEL WHOSE COLUMN IS GONE IS SHOWN, NOT SWALLOWED
   *
   * Deleting a column leaves its id in `groupBy`; `rowModel` drops the level so
   * the grid still draws, and **nothing anywhere said a level had gone**. The
   * screen simply grouped more coarsely than the panel claimed — the silent half
   * of invariant 8, where what vanishes is not a row but a rule about rows.
   *
   * ▶ So the dead level keeps its numbered place and says what happened, with the
   * one control that helps: remove it. ⚠ It is NOT auto-removed — that would edit
   * the author's view on their behalf while they were looking at something else,
   * and the id is the only record of which column it was.
   */
  const missing = groupBy.filter((id) => !sheet.columns.some((c) => c.id === id));

  const replace = (i: number, id: ColumnId | null) =>
    setGroupBy(id === null ? groupBy.filter((_, j) => j !== i) : groupBy.map((x, j) => (j === i ? id : x)));

  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= groupBy.length) return;
    const next = [...groupBy];
    [next[i], next[j]] = [next[j], next[i]];
    setGroupBy(next);
  };

  return (
    <div style={{ borderTop: "1px solid var(--border)", marginTop: 10, paddingTop: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
        <span style={{ flex: 1, color: "var(--text)" }}>Group by</span>
        {groupBy.length > 0 && (
          <button onClick={() => setGroupBy([])} style={btn} aria-label="Clear the grouping">
            Clear
          </button>
        )}
      </div>

      {groupable.length === 0 ? (
        <p style={{ color: "var(--text-dim)", lineHeight: 1.45, margin: 0 }}>
          No groupable column. Grouping works on a dropdown, contact, symbol or date
          {specRef("§3.4")} column — grouping by free text would make one group per row.
        </p>
      ) : (
        <>
          {groupBy.map((id, i) => (
            <div key={id} style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 4 }}>
              <span style={{ color: "var(--text-dim)", width: 14, textAlign: "right" }}>{i + 1}</span>
              {!sheet.columns.some((c) => c.id === id) ? (
                <>
                  <span style={{ flex: 1, color: "var(--text-dim)" }}>
                    A removed column — this level groups nothing
                  </span>
                  <button onClick={() => replace(i, null)} style={btn} aria-label={`Remove level ${i + 1}`}>
                    Remove
                  </button>
                </>
              ) : (
              <>
              <div style={{ flex: 1 }}>
                <Select
                  ariaLabel={`Grouping level ${i + 1}`}
                  value={id}
                  onChange={(v) => replace(i, v === "" ? null : (v as ColumnId))}
                  options={[
                    { value: "", label: "Remove this level" },
                    ...groupable
                      .filter((c) => c.id === id || !used.has(c.id))
                      .map((c) => ({ value: c.id as string, label: c.name })),
                  ]}
                />
              </div>
              <button
                onClick={() => move(i, -1)}
                disabled={i === 0}
                style={btn}
                aria-label={`Move level ${i + 1} out one`}
              >
                ↑
              </button>
              <button
                onClick={() => move(i, 1)}
                disabled={i === groupBy.length - 1}
                style={btn}
                aria-label={`Move level ${i + 1} in one`}
              >
                ↓
              </button>
              </>
              )}
            </div>
          ))}

          {spare.length > 0 && (
            <Select
              ariaLabel={groupBy.length === 0 ? "Group rows by column" : "Add a grouping level"}
              value=""
              onChange={(v) => v !== "" && setGroupBy([...groupBy, v as ColumnId])}
              options={[
                {
                  value: "",
                  label: groupBy.length === 0 ? "None — keep the hierarchy" : "Add a level…",
                },
                ...spare.map((c) => ({ value: c.id as string, label: c.name })),
              ]}
            />
          )}

          {groupBy.length > 0 && (
            <p style={{ color: "var(--text-dim)", lineHeight: 1.45, margin: "6px 0 0" }}>
              Grouping replaces the hierarchy on screen. Clearing it brings the
              indents back — no row has moved.
              {groupBy.length > 1 && " Each level divides the one above it."}
            </p>
          )}
          {missing.length > 0 && (
            <p style={{ color: "var(--text-dim)", lineHeight: 1.45, margin: "6px 0 0" }}>
              {missing.length === 1 ? "One level names" : `${missing.length} levels name`} a column that
              is no longer on this sheet, so {missing.length === 1 ? "it is" : "they are"} not grouping
              anything. Remove {missing.length === 1 ? "it" : "them"} to tidy the view.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function FilterBuilder() {
  const sheet = useSheetStore((s) => s.sheet);
  const filter = useSheetStore((s) => s.view.filter);
  const setFilter = useSheetStore((s) => s.setFilter);
  const conditions = filter?.conditions ?? [];

  const update = (i: number, patch: Partial<(typeof conditions)[number]>) => {
    const next = conditions.map((c, j) => (j === i ? { ...c, ...patch } : c));
    setFilter({ combinator: filter?.combinator ?? "and", conditions: next });
  };

  return (
    <div style={{ borderTop: "1px solid var(--border)", marginTop: 10, paddingTop: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
        <span style={{ flex: 1, color: "var(--text)" }}>Filter</span>
        {conditions.length > 1 && (
          <Select
            ariaLabel="Combine filter conditions"
            value={filter?.combinator ?? "and"}
            onChange={(v) =>
              setFilter({ combinator: v as "and" | "or", conditions })
            }
            options={[
              { value: "and", label: "match all" },
              { value: "or", label: "match any" },
            ]}
          />
        )}
        {conditions.length > 0 && (
          <button onClick={() => setFilter(undefined)} style={btn} aria-label="Clear the filter">
            Clear
          </button>
        )}
      </div>

      {conditions.length === 0 && (
        <p style={{ color: "var(--text-dim)", lineHeight: 1.45, margin: "0 0 8px" }}>
          No filter. Matching rows keep their parents and children on screen,
          greyed for context and never counted.
        </p>
      )}

      {conditions.map((c, i) => (
        <div key={i} style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: 5 }}>
          <Select
            ariaLabel={`Filter ${i + 1} column`}
            value={c.columnId}
            onChange={(v) => update(i, { columnId: v as typeof c.columnId })}
            options={sheet.columns.map((col) => ({ value: col.id, label: col.name }))}
          />
          <Select
            ariaLabel={`Filter ${i + 1} operator`}
            value={c.op}
            onChange={(v) => update(i, { op: v as typeof c.op })}
            options={FILTER_OPS.map((o) => ({ value: o.value as string, label: o.label }))}
          />
          {c.op !== "isEmpty" && c.op !== "isNotEmpty" && (
            <input
              aria-label={`Filter ${i + 1} value`}
              value={String(c.value ?? "")}
              placeholder="value"
              onChange={(e) => update(i, { value: e.target.value })}
              style={{ ...field, width: 70 }}
            />
          )}
          <button
            aria-label={`Remove filter condition ${i + 1}`}
            onClick={() =>
              setFilter({
                combinator: filter?.combinator ?? "and",
                conditions: conditions.filter((_, j) => j !== i),
              })
            }
            style={btn}
          >
            ✕
          </button>
        </div>
      ))}

      <button
        onClick={() =>
          setFilter({
            combinator: filter?.combinator ?? "and",
            conditions: [
              ...conditions,
              { columnId: sheet.columns[0].id, op: "contains", value: "" },
            ],
          })
        }
        style={{ ...btn, width: "100%", padding: "3px 8px" }}
      >
        Add a condition
      </button>
    </div>
  );
}

/**
 * Which columns the sheet shows — §2.3, and the other half of §6.8's saved
 * column set.
 *
 * ⚠ **This exists because `hidden` had no way back.** `constraint`,
 * `constraintDate`, `scheduling` and §5.2's four variance columns all ship
 * hidden by default for good reasons, and until now the only thing that could
 * ever unhide one was applying a saved view that happened to include it — which
 * you could not create, because you could not show the column first. Invariant 9
 * is "nothing reachable only by clicking"; these were reachable by nothing.
 */
function ColumnVisibility() {
  const sheet = useSheetStore((s) => s.sheet);
  const setColumnHidden = useSheetStore((s) => s.setColumnHidden);
  const setFrozenColumnCount = useSheetStore((s) => s.setFrozenColumnCount);
  const frozen = useSheetStore((s) => s.view.frozenColumnCount);
  const hasBaseline = sheet.baselines.length > 0;
  const [open, setOpen] = useState(false);
  /** §2.2 — the conversion awaiting its preview. Nothing is written until it is. */
  const [pending, setPending] = useState<{ columnId: ColumnId; type: ColumnType } | null>(null);

  const hiddenCount = sheet.columns.filter((c) => c.hidden).length;

  return (
    <div style={{ borderTop: "1px solid var(--border)", marginTop: 10, paddingTop: 8 }}>
      <button
        onClick={() => setOpen((v) => !v)}
        style={{ ...btn, width: "100%", textAlign: "left", padding: "3px 6px" }}
      >
        {open ? "▾" : "▸"} Columns
        {hiddenCount > 0 && (
          <span style={{ color: "var(--text-dim)" }}> — {hiddenCount} hidden</span>
        )}
      </button>

      {pending && (
        <ConvertDialog
          columnId={pending.columnId}
          type={pending.type}
          onClose={() => setPending(null)}
        />
      )}
      {open && (
        <div style={{ marginTop: 6 }}>
          {/*
            §2.2's freeze. A count of LEADING columns, so it keeps meaning the
            same thing after a reorder — freezing by id would leave a frozen
            column stranded in the middle of the sheet.
          */}
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "2px 4px 6px",
              color: "var(--text-dim)",
            }}
          >
            <span style={{ flex: 1 }}>Freeze leading columns</span>
            <input
              type="number"
              min={0}
              max={Math.max(0, sheet.columns.filter((c) => !c.hidden).length - 1)}
              aria-label="Freeze leading columns"
              value={frozen}
              onChange={(e) => setFrozenColumnCount(Number(e.target.value) || 0)}
              style={{
                width: 46,
                background: "var(--bg-input, transparent)",
                border: "1px solid var(--border)",
                borderRadius: 4,
                color: "var(--text)",
                font: "inherit",
                fontSize: 11,
                padding: "2px 4px",
              }}
            />
          </label>
          {sheet.columns.map((c) => {
            // §5.2's variance columns read from the primary baseline. Showing
            // one before a baseline exists gives a column of blanks, and the
            // blank is honest — "we never said" — but only if the panel says so
            // rather than leaving the reader to assume the feature is broken.
            const needsBaseline =
              !hasBaseline &&
              (c.system === "baselineStart" ||
                c.system === "baselineFinish" ||
                c.system === "startVariance" ||
                c.system === "finishVariance");
            return (
              <div
                key={c.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "2px 4px",
                  color: needsBaseline ? "var(--text-dim)" : "var(--text)",
                }}
              >
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
                  {c.name}
                </span>
                {needsBaseline && (
                  <span style={{ fontSize: 10, color: "var(--text-dim)" }}>no baseline</span>
                )}
                <Select
                  ariaLabel={`Type of ${c.name}`}
                  value={c.type}
                  onChange={(t) => setPending({ columnId: c.id, type: t as ColumnType })}
                  options={COLUMN_TYPES.map((t) => ({ value: t, label: t }))}
                  disabled={Boolean(c.system) && sheet.scheduleEnabled}
                />
                <Toggle
                  label=""
                  inline
                  ariaLabel={`Show column ${c.name}`}
                  checked={!c.hidden}
                  onChange={(v) => setColumnHidden(c.id, !v)}
                  // ⚠ The rule `view.columnVisible` and the header menu apply — the first column is
                  // each row's name, and the last visible one cannot go.
                  disabled={hideRefusal(sheet.columns, c.id) !== null}
                  title={
                    hideRefusal(sheet.columns, c.id) ??
                    (needsBaseline
                      ? "Take a baseline first — until then every row reads blank, which means 'we never said', not 'on plan'."
                      : `Show the ${c.name} column`)
                  }
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ColumnSetsSection() {
  const columnSets = useColumnSetsStore((s) => s.sets);
  const [colSetName, setColSetName] = useState("");
  const [colSetNote, setColSetNote] = useState<{ text: string; error?: boolean } | null>(null);

  return (
    <div style={{ marginTop: 14, paddingTop: 10, borderTop: "1px solid var(--border)" }} data-column-sets>
      <div style={{ color: "var(--text)", fontSize: 13, marginBottom: 2 }}>Column sets</div>
      <p style={{ color: "var(--text-dim)", lineHeight: 1.45, margin: "0 0 8px", fontSize: 11 }}>
        Save custom columns from this sheet so other schedules and reports align by column name and type.
      </p>
      <div style={{ display: "flex", gap: 5, marginBottom: 8 }}>
        <input
          aria-label="Column set name"
          value={colSetName}
          placeholder="Save custom columns as…"
          onChange={(e) => setColSetName(e.target.value)}
          style={{ ...field, flex: 1, padding: "2px 6px" }}
        />
        <button
          type="button"
          className="tool"
          disabled={!colSetName.trim()}
          onClick={async () => {
            const r = await conductor.dispatch("columnSet.save", { name: colSetName.trim(), replace: true });
            const res = (r.ok ? r.result : { error: r.error }) as { error?: string; name?: string; columns?: number };
            if (res.error) setColSetNote({ text: res.error, error: true });
            else {
              setColSetNote({ text: `Saved “${res.name}” (${res.columns ?? 0} columns).` });
              setColSetName("");
            }
          }}
        >
          Save set
        </button>
      </div>
      {colSetNote && (
        <div role={colSetNote.error ? "alert" : "status"} style={{ color: colSetNote.error ? "var(--danger)" : "var(--text-dim)", fontSize: 11, marginBottom: 6 }}>
          {colSetNote.text}
        </div>
      )}
      {columnSets.length === 0 ? (
        <div style={{ color: "var(--text-dim)", fontSize: 11 }}>No column sets saved yet.</div>
      ) : (
        <div style={{ display: "grid", gap: 4 }}>
          {columnSets.map((cs) => (
            <div
              key={cs.id}
              data-column-set={cs.name}
              style={{ display: "flex", alignItems: "center", gap: 6, border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cs.name}</div>
                <div style={{ color: "var(--text-dim)", fontSize: 10 }}>
                  {cs.columns.length} column{cs.columns.length === 1 ? "" : "s"}
                </div>
              </div>
              <button
                type="button"
                className="tool"
                onClick={async () => {
                  const r = await conductor.dispatch("columnSet.apply", { setId: cs.id });
                  const res = (r.ok ? r.result : { error: r.error }) as { error?: string; added?: string[]; skipped?: string[]; conflicts?: { name: string }[] };
                  if (res.error) setColSetNote({ text: res.error, error: true });
                  else {
                    const added = res.added?.length ?? 0;
                    const conflicts = res.conflicts?.length ?? 0;
                    setColSetNote({
                      text: added > 0
                        ? `Added ${res.added!.join(", ")}.${conflicts ? ` ${conflicts} type conflict(s) skipped.` : ""}`
                        : `Already matches (${res.skipped?.length ?? 0} skipped).`,
                    });
                  }
                }}
              >
                Apply
              </button>
              <button
                type="button"
                className="tool"
                aria-label={`Delete column set ${cs.name}`}
                onClick={() => void conductor.dispatch("columnSet.delete", { setId: cs.id })}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
