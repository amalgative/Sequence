/**
 * §7.1's resource pool and §7.3's assignments — the authoring surface.
 *
 * ⚠ The pool is WORKSPACE-level and the assignments are on the SHEET, and this
 * panel shows both because that is the one place the distinction is confusing:
 * deleting a resource does not delete the assignments that name it, and the
 * panel has to make that legible rather than merely true.
 *
 * ⚠⚠ **Laid out for a ~150px rail.** The handoff records three defects found by
 * driving §18.2.1's Profiles section, one of which was "the rows crushed in the
 * ~150px rail dock". Every control here stacks vertically for that reason; there
 * is no two-column form anywhere in this file.
 *
 * ⚠ §7.3 offers three ways to assign — "the grid cell, the detail panel, or drag
 * from a resource list onto Gantt bars". This builds the simplest honest one:
 * assign the selected row from the pool list. The drag and the cell editor are
 * not built, and the panel says which row it would act on rather than leaving
 * the button's target implicit.
 */

import { useMemo, useRef, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import {
  RESOURCE_KINDS,
  type ResourceKind,
} from "../../model/resource";
import {
  AssignmentSchema,
  resolveAssignments,
} from "../../model/assignment";
import { newId } from "../../model/ids";
import type { RowId } from "../../model/ids";
import { specRef } from "../../specRef";
import { conductor } from "../../conductor/actions";
import { evaluateMyWork } from "../../engine/myWork";
import { peopleCalendarsOf } from "../../engine/bridge";
import { overAllocations, scheduleLoad } from "../../engine/allocation";

import { KIND_LABEL, field } from "./resourcePanelStyles";
import { AssignmentRow } from "./ResourceAssignmentRow";
import { ResourceRow } from "./ResourcePoolRow";
import { LoadChartEntry, Conflicts } from "./ResourceConflicts";
import { TimeCaptureSection } from "./TimeCaptureSection";
import { useT } from "../../i18n";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { useNoticeStore } from "../../state/noticeStore";
import { useCollabStore } from "../../state/collabStore";
import { davUrlsForServer } from "../../state/authCallback";

export function ResourcesPanel() {
  const { tr } = useT();
  const pool = useResourcePoolStore((s) => s.pool);
  const serverUrl = useCollabStore((s) => s.serverUrl);
  const mailDavDisabled = useCollabStore((s) => s.serverInfo?.services?.mailDav === false);
  const davUrls = useMemo(() => davUrlsForServer(serverUrl), [serverUrl]);
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const selection = useSheetStore((s) => s.selection);
  const derived = useSheetStore((s) => s.derived);

  const myWork = evaluateMyWork({
    activeSheet: sheet,
    sheets,
    pool,
    activeDerived: derived,
    asOf: sheet.schedule.dataDate ?? "1970-01-01",
  });

  const [kind, setKind] = useState<ResourceKind>("person");
  const [name, setName] = useState("");
  const [poolSearch, setPoolSearch] = useState("");
  const [poolFilter, setPoolFilter] = useState<"all" | "over" | "unassigned">("all");
  const poolImportRef = useRef<HTMLInputElement>(null);

  const assignedResourceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const list of Object.values(sheet.assignments ?? {})) {
      for (const a of list) ids.add(a.resourceId);
    }
    return ids;
  }, [sheet.assignments]);

  const overAllocatedResourceIds = useMemo(() => {
    if (!derived || !sheet.resourcingEnabled || pool.length === 0) return new Set<string>();
    const loads = scheduleLoad(derived, sheet.assignments, pool, peopleCalendarsOf(sheet));
    return new Set(overAllocations(loads).map((o) => o.resourceId));
  }, [derived, sheet, pool]);

  const filteredPool = useMemo(() => {
    const q = poolSearch.trim().toLowerCase();
    return pool.filter((r) => {
      if (poolFilter === "over" && !overAllocatedResourceIds.has(r.id)) return false;
      if (poolFilter === "unassigned" && assignedResourceIds.has(r.id)) return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || KIND_LABEL[r.kind].toLowerCase().includes(q);
    });
  }, [pool, poolFilter, poolSearch, overAllocatedResourceIds, assignedResourceIds]);

  const exportPoolJson = async () => {
    const res = await conductor.dispatch("resource.exportPoolJson", {});
    const out = (res.ok ? res.result : { error: res.error }) as { filename?: string; json?: string; count?: number; error?: string };
    if (out.error || !out.json) {
      useNoticeStore.getState().show(out.error ?? "Resource pool export failed.", { tone: "refusal", undoAfter: null });
      return;
    }
    await saveArtifact({
      defaultName: out.filename ?? "amalgative-resource-pool.json",
      data: out.json,
      mime: "application/json",
      format: ARTIFACT_FORMATS.json,
      title: tr("Export resource pool JSON"),
    });
    useNoticeStore.getState().show(`Exported ${out.count ?? 0} resource(s).`);
  };

  const importPoolJson = async (file?: File) => {
    if (!file) return;
    const text = await file.text();
    const res = await conductor.dispatch("resource.importPoolJson", { json: text });
    const out = (res.ok ? res.result : { error: res.error }) as { imported?: number; skipped?: number; error?: string };
    if (out.error) {
      useNoticeStore.getState().show(out.error, { tone: "refusal", undoAfter: null });
      return;
    }
    useNoticeStore.getState().show(
      `Imported ${out.imported ?? 0} resource(s)${(out.skipped ?? 0) > 0 ? ` (${out.skipped} skipped)` : ""}.`,
    );
  };

  const selectedRowId = selection.rowId;
  const selectedRow = sheet.rows.find((r) => r.id === selectedRowId);
  const rowNumber = selectedRow ? sheet.rows.indexOf(selectedRow) + 1 : null;
  const rowName = selectedRow
    ? String(selectedRow.cells[sheet.columns[0]?.id ?? ""] ?? "") || `Row ${rowNumber}`
    : null;

  const assigned = selectedRowId
    ? resolveAssignments(sheet.assignments, String(selectedRowId), pool)
    : [];

  /**
   * ⚠⚠ **Found by driving, and it reads as a broken feature.** Assigning the
   * first row of the demo programme — a summary — left DCMA 10 at 100% failed
   * with nothing said, because `eligible()` drops summaries from every check
   * (their dates and float are their children's, §4.8). The assignment was
   * stored correctly and the check was right; the two together looked like a bug.
   *
   * ⚠ Not REFUSED, because §7 nowhere forbids resourcing a summary and inventing
   * that rule here would answer a question the spec left open. Stated instead —
   * the habit the notifications panel follows about its email channel.
   */
  const isSummary = selectedRowId
    ? derived?.tasks.get(String(selectedRowId))?.role === "summary"
    : false;

  const add = () => {
    useResourcePoolStore.getState().add(kind, name);
    setName("");
  };

  const exportLoad = async (fmt: "csv" | "xlsx") => {
    const stem = (sheet.name || "resource-load").replace(/[^\w-]+/g, "_") || "resource-load";
    const r = await conductor.dispatch(
      fmt === "csv" ? "resource.exportLoadCsv" : "resource.exportLoadXlsx",
      {},
    );
    const res = (r.ok ? r.result : { error: r.error }) as { csv?: string; xlsxBase64?: string; error?: string };
    if (fmt === "csv" && res.csv) {
      await saveArtifact({
        defaultName: `${stem}-resource-load.csv`,
        data: res.csv,
        mime: "text/csv;charset=utf-8",
        format: ARTIFACT_FORMATS.csv,
        title: "Export resource load CSV",
      });
      useNoticeStore.getState().show(`Saved ${stem}-resource-load.csv`);
      return;
    }
    if (fmt === "xlsx" && res.xlsxBase64) {
      const bin = atob(res.xlsxBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await saveArtifact({
        defaultName: `${stem}-resource-load.xlsx`,
        data: bytes,
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        format: ARTIFACT_FORMATS.xlsx,
        title: "Export resource load XLSX",
      });
      useNoticeStore.getState().show(`Saved ${stem}-resource-load.xlsx`);
      return;
    }
    useNoticeStore.getState().show(res.error ?? "Resource load export failed.", { tone: "refusal", undoAfter: null });
  };

  return (
    <div className="rail-panel-body">
      {/* §7.2 — the per-project toggle. Stated at the top because every number
          below it means something different depending on this one switch. */}
      <div className="rail-card" style={{ gap: 6 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={sheet.resourcingEnabled}
            onChange={(e) => useSheetStore.getState().setResourcingEnabled(e.target.checked)}
          />
          <span style={{ color: "var(--text)", fontWeight: 500 }}>Resourcing on this project</span>
        </label>
        <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.45 }}>
          {sheet.resourcingEnabled
            ? "The quality check grades unresourced rows (DCMA 10)."
            : /* ⚠ Says what turning it ON would do, not merely that it is off —
                 a checkbox whose consequence is invisible gets left alone. */
              "Off, so DCMA 10 reports “could not run” rather than failing every row. Assignments are kept either way."}
        </div>
      </div>

      {/* §8.1 — the per-project COSTING toggle, beside §7.2's rather than in the
          Cost panel, because `CostPanel` has always told the reader costing is
          "switched on in the Resources panel". */}
      <div className="rail-card" style={{ gap: 6 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={sheet.costingEnabled}
            onChange={(e) => useSheetStore.getState().setCostingEnabled(e.target.checked)}
          />
          <span style={{ color: "var(--text)", fontWeight: 500 }}>Costing on this project</span>
        </label>
        <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.45 }}>
          {sheet.costingEnabled
            ? /* ⚠ §4.8's weighting is named here because it changes what an
                 EXISTING column means, silently, on every summary row. */
              `Costs total, earned value computes, and summary % Complete weights by budget cost where every child is priced${specRef("§4.8")}.`
            : /* ⚠ Says what turning it ON would do — the same rule §7.2's note
                 follows, and the reason neither says merely "off". */
              "Off, so costs do not total and earned value reports that costing is not enabled. Amounts, rates and cost codes are kept either way."}
        </div>
      </div>

      {/* The pool. */}
      <div className="rail-card" style={{ gap: 6 }}>
        <div className="rail-card-head" style={{ fontSize: 11, color: "var(--text-dim)" }}>
          Pool · shared across workspace
        </div>
        <select aria-label="Kind of resource"
          value={kind}
          onChange={(e) => setKind(e.target.value as ResourceKind)}
          className="rail-input"
        >
          {RESOURCE_KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <input
          value={name}
          placeholder="Name…"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
          className="rail-input"
        />
        <button type="button" onClick={add} className="rail-btn rail-btn-primary">
          {tr("Add resource")}
        </button>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            type="button"
            data-resources-export-json
            onClick={() => void exportPoolJson()}
            disabled={pool.length === 0}
            className="rail-btn"
            style={{ flex: 1, fontSize: 10, padding: "2px 6px" }}
          >
            {tr("Export JSON…")}
          </button>
          <button
            type="button"
            data-resources-import-json
            onClick={() => poolImportRef.current?.click()}
            className="rail-btn"
            style={{ flex: 1, fontSize: 10, padding: "2px 6px" }}
          >
            {tr("Import JSON…")}
          </button>
          <input
            ref={poolImportRef}
            type="file"
            accept=".json,application/json"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.currentTarget.value = "";
              void importPoolJson(file);
            }}
          />
        </div>
        <input
          type="search"
          data-resources-search
          aria-label={tr("Search resources")}
          placeholder={tr("Search resources…")}
          value={poolSearch}
          onChange={(e) => setPoolSearch(e.target.value)}
          className="rail-input"
        />
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {(
            [
              ["all", "All"],
              ["over", "Over-allocated"],
              ["unassigned", "Unassigned"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-resources-filter={id}
              aria-pressed={poolFilter === id}
              onClick={() => setPoolFilter(id)}
              className="rail-btn"
              style={{
                fontSize: 10,
                padding: "1px 6px",
                minHeight: 20,
                borderColor: poolFilter === id ? "var(--accent)" : undefined,
                color: poolFilter === id ? "var(--accent)" : undefined,
              }}
            >
              {tr(label)}
            </button>
          ))}
        </div>
      </div>

      {pool.length === 0 ? (
        <Note>
          No resources yet. Nothing is shipped seeded — there is no house crew we could
          guess at{specRef("§7.1")}.
        </Note>
      ) : filteredPool.length === 0 ? (
        <Note>{tr("No matching resources.")}</Note>
      ) : (
        filteredPool.map((r) => (
          <ResourceRow
            key={r.id}
            resource={r}
            canAssign={sheet.resourcingEnabled && selectedRowId !== null}
            rowNumber={rowNumber}
            onAssign={() =>
              useSheetStore.getState().assign(
                selectedRowId as RowId,
                AssignmentSchema.parse({ id: newId("assignment"), resourceId: r.id }),
              )
            }
          />
        ))
      )}

      {/* What is on the selected row. */}
      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
          {rowName ? `ON “${rowName}”` : "NO ROW SELECTED"}
        </div>
        {isSummary && sheet.resourcingEnabled && (
          <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6, lineHeight: 1.5 }}>
            ⚠ This is a summary row. You can assign it, but the quality check excludes
            summaries from every check — DCMA 10 will not count it.
          </div>
        )}
        {!sheet.resourcingEnabled ? (
          <Note>Turn resourcing on to assign.</Note>
        ) : assigned.length === 0 ? (
          <Note>Nothing assigned to this row.</Note>
        ) : (
          assigned.map(({ assignment, resource }) => (
            <AssignmentRow
              key={assignment.id}
              assignment={assignment}
              resource={resource}
              rowId={selectedRowId as RowId}
              rowDates={{
                start: derived?.tasks.get(String(selectedRowId))?.start ?? null,
                finish: derived?.tasks.get(String(selectedRowId))?.finish ?? null,
              }}
            />
          ))
        )}
      </div>

      <LoadChartEntry />

      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)", display: "flex", gap: 4 }}>
        <button
          type="button"
          data-resource-export-csv
          onClick={() => void exportLoad("csv")}
          className="rail-btn"
          style={{ flex: 1 }}
        >
          {tr("CSV…")}
        </button>
        <button
          type="button"
          data-resource-export-xlsx
          onClick={() => void exportLoad("xlsx")}
          className="rail-btn"
          style={{ flex: 1 }}
        >
          {tr("XLSX…")}
        </button>
      </div>
      {davUrls && (
        <div style={{ padding: "0 12px 8px" }}>
          <button
            type="button"
            data-resources-copy-carddav
            className="rail-btn"
            disabled={mailDavDisabled}
            title={
              mailDavDisabled
                ? "CalDAV & CardDAV service is disabled on this server (/admin ▸ Services)"
                : davUrls.carddavUrl
            }
            onClick={() => {
              void navigator.clipboard
                ?.writeText(davUrls.carddavUrl)
                .then(() => useNoticeStore.getState().show(`Copied CardDAV URL: ${davUrls.carddavUrl}`))
                .catch(() => useNoticeStore.getState().show(davUrls.carddavUrl));
            }}
            style={{ width: "100%" }}
          >
            {tr("Copy CardDAV")}
          </button>
        </div>
      )}

      <Conflicts />

      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 4 }}>
          MY WORK · ALL PROJECT SHEETS{specRef("§7.7")}
        </div>
        <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 6, lineHeight: 1.45 }}>
          {myWork.summary.total} open across {myWork.sheetCount} sheet{myWork.sheetCount === 1 ? "" : "s"} ({myWork.summary.overdue} overdue, {myWork.summary.dueThisWeek} due this week).
        </div>
        <button
          type="button"
          onClick={() => void conductor.dispatch("work.openMyWork", {})}
          style={{ ...field, cursor: "pointer" }}
        >
          Open My Work…
        </button>
      </div>

      {/* ⚠ Stated rather than left to be discovered. */}
      <TimeCaptureSection />
      <Note>
        Rates and capacity profiles{specRef("§7.1")}, date sub-ranges{specRef("§7.3")} and
        the duration triangle{specRef("§7.4")} all have editors now — set a row’s Duration
        type to Fixed Work and assigning re-plans it. Load over time{specRef("§7.5")} is charted
        for this schedule under the Gantt and as a dashboard widget; My Work{specRef("§7.7")} aggregates
        owned and assigned items across all sheets in this project, while cross-workspace federation
        waits on the collaboration server.
      </Note>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: "8px 12px", fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
      {children}
    </div>
  );
}
