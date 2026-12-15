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

import { useMemo, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { overAllocations, scheduleLoad, type DayLoad } from "../../engine/allocation";
import { loadBlocker } from "../../engine/resourceLoad";
import { useResourceLoadStore } from "../../state/resourceLoadStore";
import type { LevellingMove } from "../../engine/levelling";
import { conductor } from "../../conductor/conductor";
import { hasTauri } from "../../ipc/commands";
import { confirmApply } from "../webApply";
import { ProposalReview, type ProposalItem } from "./ProposalReview";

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
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const pool = useResourcePoolStore((s) => s.pool);
  const shown = useResourceLoadStore((s) => s.shown);
  const blocker = loadBlocker(sheet, pool, derived);
  return (
    <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
      <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>LOAD OVER TIME</div>
      <button
        data-load-toggle
        onClick={() => useResourceLoadStore.getState().setShown(!shown)}
        style={{ ...field, cursor: "pointer" }}
      >
        {shown ? "Hide the load chart" : "Show the load chart under the Gantt"}
      </button>
      <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
        {blocker ??
          "Each resource’s load by day, week or month against its capacity, lined up with the Gantt. Over capacity is red — the same days levelling resolves. This schedule only."}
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

  const [moves, setMoves] = useState<LevellingMove[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [finish, setFinish] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<Set<string>>(new Set());
  const [withinFloatOnly, setWithinFloatOnly] = useState(true);

  const load = useMemo(() => {
    if (!derived || !sheet.resourcingEnabled) return null;
    // ⛔ `scheduleLoad` — the ONE reading, shared with levelling and the load chart.
    // It takes the working days from the engine's own reasoning, so this panel
    // cannot grow a second opinion about the calendar (it used to pass
    // `workingDayReaderFor` itself while levelling passed nothing, and the two
    // disagreed about weekends).
    const loads = scheduleLoad(derived, sheet.assignments, pool);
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

  const propose = async (accept?: string[]) => {
    const r = await conductor.dispatch(
      "schedule.level",
      { withinFloatOnly, ...(accept?.length ? { accept } : {}) },
      { consent: "proposal" },
    );
    if (!r.ok) {
      setMoves(null);
      setNotice(r.error ?? "Levelling could not run.");
      return;
    }
    const p = r.result as {
      moves?: LevellingMove[];
      projectFinish?: { before: string; after: string; deltaDays: number };
      unresolved?: DayLoad[];
      blocked?: string;
      error?: string;
    } | null;
    // ⚠ The handler's §15.2 refusal comes back as an OK dispatch carrying an
    // `error` — the action ran and declined. Showing it as a failed dispatch
    // would read as a bug rather than as the capability rule it is.
    if (!p || p.error || p.blocked) {
      setMoves(null);
      setNotice(p?.error ?? p?.blocked ?? "Levelling returned nothing.");
      return;
    }
    setNotice(
      p.unresolved?.length
        ? `${p.unresolved.length} over-allocated day${p.unresolved.length === 1 ? "" : "s"} this proposal cannot resolve.`
        : null,
    );
    setFinish(
      p.projectFinish && p.projectFinish.deltaDays !== 0
        ? `Project finish ${p.projectFinish.before} → ${p.projectFinish.after} (+${p.projectFinish.deltaDays}d)`
        : p.projectFinish
          ? `Project finish unchanged at ${p.projectFinish.before}.`
          : null,
    );
    if (accept?.length) {
      // Applied. Drop the stale proposal rather than leave moves on screen that
      // have already happened — re-propose to see what is left.
      setMoves(null);
      setAccepted(new Set());
      return;
    }
    setMoves(p.moves ?? []);
    setAccepted(new Set(p.moves?.map((m) => m.rowId) ?? []));
  };

  const items: ProposalItem[] = (moves ?? []).map((m) => ({
    id: m.rowId,
    label: m.name,
    // ⚠ A move that leaves the row's float is the one with a cost, so it is the
    // one marked — §7.6 offers levelling beyond float as a choice, and a reader
    // ticking boxes needs to see which ticks move the finish.
    emphasis: !m.withinFloat,
    trailing: `+${m.delayDays}d${m.withinFloat ? "" : " · past float"}`,
    detail: [
      <>
        {m.before.start} → {m.after.start}
      </>,
      // §7.6's "the over-allocation being resolved", named rather than implied.
      <>
        {m.resolves.resourceName ?? nameOfResource(m.resolves.resourceId)} on {m.resolves.date}:{" "}
        {Math.round(m.resolves.allocated)}% of {Math.round(m.resolves.available)}%
      </>,
    ],
  }));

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
              <div style={{ color: "var(--text-dim)", fontSize: 10, paddingLeft: 6 }}>
                {Math.round(d.allocated)}% of {Math.round(d.available)}% ·{" "}
                {d.rowIds.map(nameOfRow).join(", ")}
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
        <label
          style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", marginBottom: 4 }}
        >
          <input
            type="checkbox"
            checked={withinFloatOnly}
            onChange={(e) => setWithinFloatOnly(e.target.checked)}
          />
          <span style={{ color: "var(--text)", fontSize: 11 }}>Level within float only</span>
        </label>
        <button onClick={() => void propose()} style={{ ...field, cursor: "pointer" }}>
          Propose levelling
        </button>

        {notice && (
          <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 6, lineHeight: 1.5 }}>
            {notice}
          </div>
        )}

        {moves !== null && (
          <div style={{ marginTop: 6 }}>
            {/*
              ⛔ Applying is allowed on the web BEHIND CONFIRMATION since 2026-09-23 (owner's
              ruling; it was preview-only by §15.2). The web asks before it dispatches —
              `ui/webApply.ts` — and the desktop's confirmation is this checkbox list, as before.
            */}
            <ProposalReview
              items={items}
              accepted={accepted}
              onToggle={(id: string) =>
                setAccepted((prev) => {
                  const next = new Set(prev);
                  if (!next.delete(id)) next.add(id);
                  return next;
                })
              }
              action={
                <button
                  onClick={() => {
                    if (!confirmApply("levelling", accepted.size, { web: !hasTauri(), confirm: (m) => window.confirm(m) })) return;
                    void propose([...accepted]);
                  }}
                  disabled={accepted.size === 0}
                  style={{ ...field, cursor: accepted.size ? "pointer" : "default" }}
                >
                  Apply {accepted.size} move{accepted.size === 1 ? "" : "s"}
                </button>
              }
              summary={finish}
              emptyLabel="Nothing to level — no move would resolve a conflict."
              caveat="Levelling only ever delays. It never splits a row, stretches a duration or re-rates a resource, and an accepted set lands as one undo step."
            />
          </div>
        )}
      </div>
    </div>
  );
}
