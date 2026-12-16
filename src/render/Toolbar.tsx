/**
 * The view toolbar — search, flatten, the critical-only filter and the trace, zoom and link visibility.
 *
 * It belongs to the *view*, not to either half of it: §3.4's filter applies to
 * the grid and the Gantt identically, so a toolbar inside one panel would either
 * lie about the other or have to be duplicated.
 */

import { useSheetStore } from "../store/sheetStore";
import { useMilestoneMapViewStore } from "../state/milestoneMapViewStore";
import { zoomIn, zoomOut } from "./gantt/hitTest";
import { LINK_MODE_LABELS } from "./gantt/linkVisibility";
import { LINK_MODES, TIMESCALE_PAIRS, isFiltering, type LinkMode, type TimescalePair } from "../model/view";
import { Toggle } from "../common/Toggle";
import { Select } from "../common/Select";
import { Tooltip } from "../common/Tooltip";
import { UnderlayControl } from "./gantt/UnderlayControl";
import { useResourceLoadStore } from "../state/resourceLoadStore";
import { openPanel } from "../model/viewSurfaces";

export function Toolbar({
  shown,
  matched,
  total,
  pxPerDay,
  setPxPerDay,
  linkMode,
  setLinkMode,
  scaleLabel,
  quickFilterOpen = false,
  quickFilterActive = false,
  onToggleQuickFilter,
}: {
  shown: number;
  matched: number;
  total: number;
  pxPerDay: number;
  setPxPerDay: (fn: (z: number) => number) => void;
  linkMode: LinkMode;
  setLinkMode: (v: LinkMode) => void;
  scaleLabel: string;
  quickFilterOpen?: boolean;
  quickFilterActive?: boolean;
  onToggleQuickFilter?: () => void;
}) {
  const view = useSheetStore((s) => s.view);
  const setSearch = useSheetStore((s) => s.setSearch);
  const setTimescale = useSheetStore((s) => s.setTimescale);
  const setFlatten = useSheetStore((s) => s.setFlatten);
  const setCriticalOnly = useSheetStore((s) => s.setCriticalOnly);
  const setTrace = useSheetStore((s) => s.setTrace);
  // The traced row's name, for the chip — the sheet's first column, whatever it is called.
  const traceName = useSheetStore((s) => {
    const id = s.view.trace?.rowId;
    const col = s.sheet.columns[0]?.id;
    return id && col ? String(s.sheet.rows.find((r) => r.id === id)?.cells[col] ?? "") : "";
  });
  // ⚠ A saved filter counts as filtering too. This read `view.search` alone, so
  // a §3.4 filter narrowed the sheet while the toolbar showed no count at all —
  // and §3.4's whole point is that "12 of 400 rows" always means twelve real
  // matches, with ancestors and descendants on screen but never counted.
  //
  // ⚠⚠ The rule now lives in `model/view.ts`. This file had the CORRECT version
  // while `view.clearFilter` had a wrong one, and the fix for that copied this
  // expression rather than sharing it — making a third. A spec rule that can
  // grow a third clause has to grow in one place.
  const filtering = isFiltering(view);
  const presenting = useMilestoneMapViewStore((s) => s.presenting);
  const loadShown = useResourceLoadStore((s) => s.shown);
  const dim = { fontSize: 11, color: "var(--text-dim)" } as const;

  return (
    <div
      style={{
        flex: "0 0 auto",
        display: "flex",
        alignItems: "center",
        // ⚠ WRAPS (2026-10-06): with a rail panel open in a 1024 px window the view is ~650 px wide,
        // and one unbreakable row put the Resource load switch past the window's edge.
        flexWrap: "wrap",
        gap: 10,
        rowGap: 6,
        padding: "5px 8px",
        borderBottom: "1px solid var(--border)",
        background: "var(--bg-panel)",
      }}
    >
      <input
        value={view.search}
        onChange={(e) => setSearch(e.target.value)}
        aria-label="Filter rows"
        // ⚠ §6.5's presentation mode drops the HINT, never the field or a filter in force: an empty
        //   box reading "Filter rows…" is editor chrome in a capture; a filter's own text is not.
        placeholder={presenting ? undefined : "Filter rows…"}
        style={{
          width: 180,
          padding: "3px 7px",
          fontSize: 11,
          background: "var(--bg-app)",
          border: "1px solid var(--border)",
          borderRadius: 3,
          color: "var(--text)",
        }}
      />
      {filtering && (
        <>
          <Toggle label="Flatten" inline checked={view.flatten} onChange={setFlatten} />
          {/* Greyed context rows are shown but never counted (§3.4). */}
          <span style={dim}>
            {matched} of {total} rows
            {shown > matched ? ` · ${shown - matched} shown for context` : ""}
          </span>
        </>
      )}
      {/*
        "Show only critical" is a filter, so it is SAID where the other filters are — with its own
        way out beside it, like the search box's text is its own way out. Clear all filters clears it too.
      */}
      {view.criticalOnly && (
        <span style={{ ...chip, color: "var(--danger)" }} data-filter-chip="critical">
          Critical only
          <Tooltip content="Show every row again, not only the critical ones">
            <button onClick={() => setCriticalOnly(false)} style={chipX} aria-label="Stop showing only critical">
              ✕
            </button>
          </Tooltip>
        </span>
      )}
      {/* The trace names its row and says how to end it — Esc, or this ✕. */}
      {view.trace && (
        <span style={chip} data-trace-chip={view.trace.direction}>
          {view.trace.direction === "drivers" ? "Tracing what drives " : "Tracing what moves with "}
          {traceName || "the selected task"}
          <Tooltip content="Clear the trace (Esc)">
            <button onClick={() => setTrace(null)} style={chipX} aria-label="Clear the trace">
              ✕
            </button>
          </Tooltip>
        </span>
      )}
      {view.sort.length > 0 && <span style={dim}>sorted · the sheet&apos;s own order is unchanged</span>}
      <span style={{ flex: 1 }} />
      <Tooltip content="Zoom the timescale out — show more of the schedule">
        <button onClick={() => setPxPerDay(zoomOut)} style={btn} aria-label="Zoom out">
          −
        </button>
      </Tooltip>
      <Tooltip content="Zoom the timescale in — show more detail">
        <button onClick={() => setPxPerDay(zoomIn)} style={btn} aria-label="Zoom in">
          +
        </button>
      </Tooltip>
      {/*
        §6.2's timescale columns.
        ⚠ This was a read-only LABEL of whatever the zoom had chosen. It is a
        choice now, with "Auto" first and still the default: auto degrades the
        header gracefully as you zoom, and a programme that re-labelled itself
        every time someone zoomed would be worse than one that does not. The
        explicit pairs are the escape hatch — weeks on a year-long job, whatever
        the density heuristic thinks.
        ⚠ PAIRS, not two dropdowns: a header reading "day / month" is nonsense,
        and offering it and then refusing it is worse than not offering it.
      */}
      <Tooltip
        content={
          view.timescale
            ? `Timescale columns fixed at ${view.timescale.upper} / ${view.timescale.lower} — ${pxPerDay.toFixed(1)} px per day`
            : `${pxPerDay.toFixed(1)} pixels per day — the header tiers follow the zoom`
        }
      >
        <span>
          <Select
            ariaLabel="Timescale columns"
            value={view.timescale ? `${view.timescale.upper}/${view.timescale.lower}` : ""}
            onChange={(v) => {
              if (v === "") return setTimescale(null);
              const [upper, lower] = v.split("/");
              setTimescale({ upper, lower } as TimescalePair);
            }}
            // ⚠ From `TIMESCALE_PAIRS`, which the View menu also reads. It was
            // this hand-written list, and the menu's own copy had drifted so far
            // it offered single units against a pair-taking action.
            options={[
              { value: "", label: `Auto — ${scaleLabel}` },
              ...TIMESCALE_PAIRS.map((p) => ({
                value: `${p.upper}/${p.lower}`,
                label: p.label,
              })),
            ]}
          />
        </span>
      </Tooltip>
      {/*
        A switch, not a checkbox. `Toggle`'s own note draws the line: a checkbox
        says "include this in the thing I'm about to do", a switch says "this
        mode is on". Relationship lines are a mode of the Gantt — they change
        what is drawn, not what an action will operate on.
      */}
      {/*
        §6.2's three link modes plus off. ⚠ A Select, not the Toggle this used to
        be: "the selected row's chain only" is the mode §6.2 calls the one that
        makes a 4,000-row programme legible, and it cannot be expressed as on/off.
      */}
      <Select
        ariaLabel="Relationship lines"
        value={linkMode}
        onChange={(v) => setLinkMode(v as LinkMode)}
        options={LINK_MODES.map((m) => ({ value: m, label: LINK_MODE_LABELS[m] }))}
      />
      {/* §6.6 — an underlay behind the bars; a view property like the link mode beside it. */}
      <UnderlayControl />
      {onToggleQuickFilter && (
        <Tooltip content="Show or hide quick filter chips (Critical, Milestones, Incomplete, Overdue)">
          <button
            type="button"
            aria-label="Toggle quick filter bar"
            aria-pressed={quickFilterOpen}
            onClick={onToggleQuickFilter}
            style={{
              ...btn,
              borderColor: quickFilterActive || quickFilterOpen ? "var(--accent)" : "var(--border)",
              color: quickFilterActive || quickFilterOpen ? "var(--accent)" : "var(--text)",
              fontWeight: quickFilterActive ? 600 : 400,
            }}
          >
            {quickFilterActive ? "Filter •" : "Filter"}
          </button>
        </Tooltip>
      )}
      <Tooltip content="Customize bar colors, shapes, fills, borders, labels, and formatting rules">
        <button type="button" onClick={() => openPanel("rules")} style={btn} aria-label="Customize item and bar style">
          Style
        </button>
      </Tooltip>
      {/* §7.5 for this schedule — the load chart under the Gantt (`ResourceLoadPane`). A switch,
          by `Toggle`'s own rule: it is a mode of the view, not an input to an action. */}
      <Tooltip content="Show each resource's load under the Gantt, with over-allocation in red">
        <span>
          <Toggle label="Resource load" inline checked={loadShown} onChange={(v) => useResourceLoadStore.getState().setShown(v)} />
        </span>
      </Tooltip>
    </div>
  );
}

/** A mode or filter in force, with its own ✕. */
const chip: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  fontSize: 11,
  padding: "1px 2px 1px 7px",
  border: "1px solid var(--border)",
  borderRadius: 10,
  color: "var(--text)",
  whiteSpace: "nowrap",
};

const chipX: React.CSSProperties = {
  background: "transparent",
  border: 0,
  color: "var(--text-dim)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 10,
  padding: "0 4px",
};

const btn: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  cursor: "pointer",
  font: "inherit",
  padding: "1px 7px",
};
