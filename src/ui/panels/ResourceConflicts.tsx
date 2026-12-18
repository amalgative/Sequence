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

import { useMemo } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { peopleCalendarsOf } from "../../engine/bridge";
import { overAllocations, scheduleLoad } from "../../engine/allocation";
import { loadBlocker } from "../../engine/resourceLoad";
import { useResourceLoadStore } from "../../state/resourceLoadStore";
import { conductor } from "../../conductor/conductor";
import { useT } from "../../i18n";

import { field } from "./resourcePanelStyles";

/**
 * §7.5 for this schedule — the way to the load chart under the Gantt.
 *
 * ⚠ A button and a sentence, not the chart: a time axis in a ~220px rail would be a
 * thumbnail of the one beside it. The chart lines up under the Gantt instead
 * (`render/ResourceLoadPane.tsx`). ⚠ When there is nothing to chart it SAYS why and how
 * to get there, in the words the chart itself uses (`loadBlocker`).
 */
export function LoadChartEntry() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const pool = useResourcePoolStore((s) => s.pool);
  const shown = useResourceLoadStore((s) => s.shown);
  const blocker = loadBlocker(sheet, pool, derived, peopleCalendarsOf(sheet));
  return (
    <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
      <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>{tr("LOAD OVER TIME")}</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button
          data-load-toggle
          onClick={() => useResourceLoadStore.getState().setShown(!shown)}
          style={{ ...field, cursor: "pointer" }}
        >
          {shown ? tr("Hide the load chart") : tr("Show the load chart under the Gantt")}
        </button>
        <button
          type="button"
          data-heatmap-open
          onClick={() => {
            useResourceLoadStore.getState().setScope("activeSheet");
            useResourceLoadStore.getState().setMode("heatmap");
            useResourceLoadStore.getState().setShown(true);
          }}
          style={{ ...field, cursor: "pointer" }}
        >
          {tr("Open capacity heatmap")}
        </button>
        {sheets.length > 1 && (
          <button
            type="button"
            data-heatmap-all-sheets
            onClick={() => {
              useResourceLoadStore.getState().setScope("allProjectSheets");
              useResourceLoadStore.getState().setMode("heatmap");
              useResourceLoadStore.getState().setShown(true);
            }}
            style={{ ...field, cursor: "pointer" }}
          >
            {tr("All sheets heatmap")}
          </button>
        )}
      </div>
      <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
        {blocker ??
          tr("Each resource's load by day, week or month against its capacity, lined up with the Gantt. Over capacity is red — switch between this schedule and all project sheets.")}
      </div>
    </div>
  );
}

/**
 * §7.6 — the over-allocations, and the levelling proposal that resolves them.
 *
 * ⚠⚠ **`engine/allocation.ts` had no surface at all until this.** It has been
 * computing per-resource daily load since the levelling engine landed, and the
 * only thing that read it was `proposeLevelling`. A conflict nobody can see is a
 * conflict nobody fixes, and it also made levelling unreadable — the moves name
 * "the over-allocation being resolved" and there was nowhere to check the claim.
 *
 * ⚠ The conflict list is a READ and runs everywhere. Levelling is dispatched
 * through the conductor rather than calling `proposeLevelling` here, so §15.2's
 * desktop-only rule stays in one place and an accepted set lands as ONE undo
 * step — both of which a panel calling the engine directly would lose.
 */
export function Conflicts() {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const pool = useResourcePoolStore((s) => s.pool);

  const load = useMemo(() => {
    if (!derived || !sheet.resourcingEnabled) return null;
    // ⛔ `scheduleLoad` — the ONE reading, shared with levelling and the load chart.
    // It takes the working days from the engine's own reasoning, so this panel
    // cannot grow a second opinion about the calendar (it used to pass
    // `workingDayReaderFor` itself while levelling passed nothing, and the two
    // disagreed about weekends).
    const loads = scheduleLoad(derived, sheet.assignments, pool, peopleCalendarsOf(sheet));
    return {
      over: overAllocations(loads),
      // ⚠ Counted and shown, never dropped — invariant 8. `overAllocations`
      // excludes an indeterminate day on purpose (the load is a floor, and
      // moving somebody's dates on a maybe is worse than saying nothing), so
      // this panel is the only thing that can tell you those days exist.
      indeterminate: loads.filter((l) => l.indeterminate).length,
    };
  }, [derived, sheet.assignments, sheet.resourcingEnabled, pool]);

  if (!sheet.resourcingEnabled) return null;

  const nameOfResource = (id: string) => pool.find((r) => r.id === id)?.name ?? "Unknown resource";
  const nameOfRow = (id: string) => {
    const row = sheet.rows.find((r) => String(r.id) === id);
    return row ? String(row.cells[sheet.columns[0]?.id ?? ""] ?? "") || "Untitled" : id;
  };

  return (
    <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
      <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
        LOAD · WHO IS OVER-COMMITTED, AND WHEN
      </div>

      {!derived ? (
        <div style={{ padding: "8px 12px", fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>This sheet does not schedule, so there are no dates to load against.</div>
      ) : !load || load.over.length === 0 ? (
        <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
          No day exceeds capacity.
          {/* ⚠ Says what was NOT checked. With no capacity profile a resource is
              one full-time unit, and "nothing over" on an unprofiled pool is a
              much weaker statement than it looks. */}
          {pool.every((r) => r.capacity.length === 0) &&
            " No resource has a capacity profile, so each is assumed to be one full-time unit — set one under a resource’s Capacity above."}
        </div>
      ) : (
        <>
          {load.over.slice(0, 20).map((d) => (
            <div key={`${d.resourceId}:${d.date}`} style={{ marginBottom: 3 }}>
              <div style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
                <span style={{ color: "var(--danger)" }}>{nameOfResource(d.resourceId)}</span>
                <span style={{ flex: 1 }} />
                <span style={{ color: "var(--text-dim)", fontSize: 10 }}>{d.date}</span>
              </div>
              <div style={{ color: "var(--text-dim)", fontSize: 10, paddingLeft: 6, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
                <span>{Math.round(d.allocated)}% of {Math.round(d.available)}% ·</span>
                {d.rowIds.map((rowId, idx) => (
                  <button
                    key={rowId}
                    type="button"
                    data-conflict-row={rowId}
                    onClick={() => useSheetStore.getState().select(rowId as never, null)}
                    style={{
                      background: "transparent",
                      border: 0,
                      padding: 0,
                      font: "inherit",
                      color: "var(--accent)",
                      cursor: "pointer",
                      textDecoration: "underline",
                    }}
                  >
                    {nameOfRow(rowId)}{idx < d.rowIds.length - 1 ? "," : ""}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {/* ⚠ Invariant 8 — a truncated list says it was truncated. */}
          {load.over.length > 20 && (
            <div style={{ color: "var(--text-dim)", fontSize: 10 }}>
              …and {load.over.length - 20} more over-allocated days.
            </div>
          )}
        </>
      )}

      {load && load.indeterminate > 0 && (
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
          ⚠ {load.indeterminate} day{load.indeterminate === 1 ? " is" : "s are"} indeterminate — an
          assignment states hours with no hours-per-day on the resource, so the load is a floor and
          is not reported as over-allocated either way.
        </div>
      )}

      <div style={{ marginTop: 8, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
        {/*
          0.6.6 — the review is its own surface now (`ui/LevellingReview.tsx`): the moves, each
          accepted or rejected, ghost bars on the Gantt and the finish as the ticks change. It used to
          be a checkbox list squeezed in here; one review, opened from here, the Schedule menu and
          the load chart, is the one renderer rather than three.
        */}
        <button
          data-review-levelling
          onClick={() => void conductor.dispatch("schedule.levelReview", {})}
          style={{ ...field, cursor: "pointer" }}
        >
          Review levelling…
        </button>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
          Suggests which tasks to delay so nobody is booked beyond their capacity. You accept or reject each move; nothing
          changes until you apply.
        </div>
      </div>
    </div>
  );
}
