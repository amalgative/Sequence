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

import { useState } from "react";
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

import { KIND_LABEL, field } from "./resourcePanelStyles";
import { AssignmentRow } from "./ResourceAssignmentRow";
import { ResourceRow } from "./ResourcePoolRow";
import { LoadChartEntry, Conflicts } from "./ResourceConflicts";
import { TimeCaptureSection } from "./TimeCaptureSection";

export function ResourcesPanel() {
  const pool = useResourcePoolStore((s) => s.pool);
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

  return (
    <div style={{ overflow: "auto", height: "100%", fontSize: 12 }}>
      {/* §7.2 — the per-project toggle. Stated at the top because every number
          below it means something different depending on this one switch. */}
      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={sheet.resourcingEnabled}
            onChange={(e) => useSheetStore.getState().setResourcingEnabled(e.target.checked)}
          />
          <span style={{ color: "var(--text)" }}>Resourcing on this project</span>
        </label>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4 }}>
          {sheet.resourcingEnabled
            ? "The quality check grades unresourced rows (DCMA 10)."
            : /* ⚠ Says what turning it ON would do, not merely that it is off —
                 a checkbox whose consequence is invisible gets left alone. */
              "Off, so DCMA 10 reports “could not run” rather than failing every row. Assignments are kept either way."}
        </div>
      </div>

      {/* §8.1 — the per-project COSTING toggle, beside §7.2's rather than in the
          Cost panel, because `CostPanel` has always told the reader costing is
          "switched on in the Resources panel". ⚠ That sentence was pointing at a
          control that did not exist: `costingEnabled` was read in ten places and
          written nowhere, so every §8 figure was gated off behind a switch no
          programme could flip. */}
      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={sheet.costingEnabled}
            onChange={(e) => useSheetStore.getState().setCostingEnabled(e.target.checked)}
          />
          <span style={{ color: "var(--text)" }}>Costing on this project</span>
        </label>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4 }}>
          {sheet.costingEnabled
            ? /* ⚠ §4.8's weighting is named here because it changes what an
                 EXISTING column means, silently, on every summary row. */
              `Costs total, earned value computes, and summary % Complete weights by budget cost where every child is priced${specRef("§4.8")}.`
            : /* ⚠ Says what turning it ON would do — the same rule §7.2's note
                 follows, and the reason neither says merely "off". */
              "Off, so costs do not total and earned value reports that costing is not enabled. Amounts, rates and cost codes are kept either way."}
        </div>
        {/* ⚠ Independent of resourcing on purpose: §8.2's first clause is that "a
            project may cost-load rows with fixed amounts and no resources". */}
      </div>

      {/* The pool. */}
      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
          POOL · SHARED ACROSS THE WORKSPACE
        </div>
        <select aria-label="Kind of resource"
          value={kind}
          onChange={(e) => setKind(e.target.value as ResourceKind)}
          style={{ ...field, marginBottom: 4 }}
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
          style={{ ...field, marginBottom: 4 }}
        />
        <button onClick={add} style={{ ...field, cursor: "pointer" }}>
          Add resource
        </button>
      </div>

      {pool.length === 0 ? (
        <Note>
          No resources yet. Nothing is shipped seeded — there is no house crew we could
          guess at{specRef("§7.1")}.
        </Note>
      ) : (
        pool.map((r) => (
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
