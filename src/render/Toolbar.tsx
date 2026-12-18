/**
 * The view toolbar — search, flatten, the critical-only filter and the trace, zoom and link visibility.
 *
 * It belongs to the *view*, not to either half of it: §3.4's filter applies to
 * the grid and the Gantt identically, so a toolbar inside one panel would either
 * lie about the other or have to be duplicated.
 */

import { useState } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useSettingsStore } from "../state/settingsStore";
import { useMilestoneMapViewStore } from "../state/milestoneMapViewStore";
import { useStudioModeStore } from "../state/studioModeStore";
import type { RowId } from "../model";
import { useT } from "../i18n";
import { zoomIn, zoomOut } from "./gantt/hitTest";
import { LINK_MODE_LABELS } from "./gantt/linkVisibility";
import { LINK_MODES, TIMESCALE_PAIRS, isFiltering, type LinkMode, type TimescalePair } from "../model/view";
import { Toggle } from "../common/Toggle";
import { Select } from "../common/Select";
import { Tooltip } from "../common/Tooltip";
import { UnderlayControl } from "./gantt/UnderlayControl";
import { GanttMediaControl } from "./gantt/GanttMediaControl";
import { useResourceLoadStore } from "../state/resourceLoadStore";
import { openPanel } from "../model/viewSurfaces";
import { allNamedStyles, useNamedStylesStore } from "../state/namedStylesStore";
import { cloneFormat } from "../model/namedStyle";
import type { RowFormat } from "../model/formatting";
import { selectedRowIds } from "../store/rowSelection";
import { useRulesPanelStore } from "../state/rulesPanelStore";
import { conductor } from "../conductor/actions";
import { useNoticeStore } from "../state/noticeStore";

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
  onFitSchedule,
  onFitSelection,
  onJumpToday,
  legendOpen = false,
  onToggleLegend,
  onOpenBulkEdit,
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
  onFitSchedule?: () => void;
  onFitSelection?: () => void;
  onJumpToday?: () => void;
  legendOpen?: boolean;
  onToggleLegend?: () => void;
  onOpenBulkEdit?: () => void;
}) {
  const view = useSheetStore((s) => s.view);
  const sheet = useSheetStore((s) => s.sheet);
  const ganttLook = useSettingsStore((s) => s.settings.gantt);
  const compactToolbar = useStudioModeStore((s) => s.compactToolbar);
  const toggleCompactToolbar = useStudioModeStore((s) => s.toggleCompactToolbar);
  const focusMode = useStudioModeStore((s) => s.focusMode);
  const toggleFocusMode = useStudioModeStore((s) => s.toggleFocusMode);
  const clientTimeline = useStudioModeStore((s) => s.clientTimeline);
  const toggleClientTimeline = useStudioModeStore((s) => s.toggleClientTimeline);
  const [moreOpen, setMoreOpen] = useState(false);
  const { tr } = useT();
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
  const rows = useSheetStore((s) => s.sheet.rows);
  const baselines = useSheetStore((s) => s.sheet.baselines);
  const primaryBaselineId = useSheetStore((s) => s.sheet.schedule.primaryBaselineId ?? null);
  const dataDate = useSheetStore((s) => s.sheet.schedule.dataDate ?? "");
  const setPrimaryBaseline = useSheetStore((s) => s.setPrimaryBaseline);
  const setCompareBaseline = useSheetStore((s) => s.setCompareBaseline);
  const selection = useSheetStore((s) => s.selection);
  const barOverrides = useSheetStore((s) => s.sheet.barOverrides);
  const setBarOverrides = useSheetStore((s) => s.setBarOverrides);
  const setFrozenColumnCount = useSheetStore((s) => s.setFrozenColumnCount);
  const customStyles = useNamedStylesStore((s) => s.custom);
  const styles = allNamedStyles(customStyles);
  const targetRowIds = (() => {
    const order = rows.map((r) => String(r.id));
    const picked = selectedRowIds(selection, order);
    return picked.length > 0 ? picked : selection.rowId ? [String(selection.rowId)] : [];
  })();
  const primaryId = targetRowIds[0] ?? null;
  const primaryFmt = primaryId ? barOverrides[primaryId] ?? {} : {};
  const hasQuickFormat = targetRowIds.some((id) => {
    const fmt = barOverrides[id];
    return !!fmt && Object.keys(fmt).length > 0;
  });
  const patchTargets = (patch: Partial<RowFormat>) => {
    if (targetRowIds.length === 0) return;
    const next = { ...barOverrides };
    for (const id of targetRowIds) {
      next[id] = { ...(next[id] ?? {}), ...patch };
    }
    setBarOverrides(next);
  };
  const applyQuickStyle = (styleId: string) => {
    if (!styleId || targetRowIds.length === 0) return;
    const st = styles.find((s) => s.id === styleId);
    if (!st) return;
    const next = { ...barOverrides };
    for (const id of targetRowIds) {
      next[id] = cloneFormat(st.format);
    }
    setBarOverrides(next);
  };
  const clearQuickFormat = () => {
    if (targetRowIds.length === 0) return;
    const next = { ...barOverrides };
    for (const id of targetRowIds) delete next[id];
    setBarOverrides(next);
  };
  const quickBarHex = typeof primaryFmt.barFill === "string" && /^#[0-9a-fA-F]{6}$/.test(primaryFmt.barFill) ? primaryFmt.barFill : "#3ea86c";
  const quickRowHex = typeof primaryFmt.background === "string" && /^#[0-9a-fA-F]{6}$/.test(primaryFmt.background) ? primaryFmt.background : "#1f2937";
  const dim = { fontSize: 11, color: "var(--text-dim)" } as const;

  const copySelectionTsv = async () => {
    if (targetRowIds.length === 0) return;
    const sheet = useSheetStore.getState().sheet;
    const visibleCols = sheet.columns.filter((c) => !c.hidden);
    const idSet = new Set(targetRowIds);
    const targetRows = sheet.rows.filter((r) => idSet.has(String(r.id)));
    const sanitizeTsv = (v: unknown) =>
      String(v ?? "")
        .replace(/[\r\n\t]+/g, " ")
        .trim();
    const lines = [
      visibleCols.map((c) => sanitizeTsv(c.name)).join("\t"),
      ...targetRows.map((r) => visibleCols.map((c) => sanitizeTsv(r.cells[c.id])).join("\t")),
    ];
    try {
      await navigator.clipboard?.writeText(lines.join("\n"));
      useNoticeStore.getState().show(`Copied ${targetRows.length} row(s) as TSV.`);
    } catch {
      useNoticeStore.getState().show("Clipboard access unavailable.", { tone: "refusal", undoAfter: null });
    }
  };

  const quickFormatCluster = (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }} data-quick-format-cluster>
      {!compactToolbar && <span className="toolbar-divider" aria-hidden />}
      <Tooltip content="Bold selected row(s)">
        <button
          type="button"
          disabled={targetRowIds.length === 0}
          aria-label="Toggle bold on selected row"
          aria-pressed={Boolean(primaryFmt.bold)}
          onClick={() => patchTargets({ bold: !primaryFmt.bold })}
          style={{
            ...btn,
            fontWeight: 700,
            minWidth: 22,
            padding: "1px 5px",
            borderColor: primaryFmt.bold ? "var(--accent)" : "var(--border)",
            color: primaryFmt.bold ? "var(--accent)" : "var(--text)",
            opacity: targetRowIds.length === 0 ? 0.45 : 1,
          }}
        >
          B
        </button>
      </Tooltip>
      <Tooltip content="Italic selected row(s)">
        <button
          type="button"
          disabled={targetRowIds.length === 0}
          aria-label="Toggle italic on selected row"
          aria-pressed={Boolean(primaryFmt.italic)}
          onClick={() => patchTargets({ italic: !primaryFmt.italic })}
          style={{
            ...btn,
            fontStyle: "italic",
            minWidth: 22,
            padding: "1px 5px",
            borderColor: primaryFmt.italic ? "var(--accent)" : "var(--border)",
            color: primaryFmt.italic ? "var(--accent)" : "var(--text)",
            opacity: targetRowIds.length === 0 ? 0.45 : 1,
          }}
        >
          I
        </button>
      </Tooltip>
      <Tooltip content="Quick bar colour for selected row(s)">
        <input
          type="color"
          disabled={targetRowIds.length === 0}
          aria-label="Quick bar fill colour"
          value={quickBarHex}
          onChange={(e) => patchTargets({ barFill: e.target.value })}
          style={{
            width: 22,
            height: 20,
            padding: 1,
            border: "1px solid var(--border)",
            borderRadius: 3,
            background: "transparent",
            cursor: targetRowIds.length === 0 ? "default" : "pointer",
            opacity: targetRowIds.length === 0 ? 0.45 : 1,
          }}
        />
      </Tooltip>
      <Tooltip content="Quick row background colour for selected row(s)">
        <input
          type="color"
          disabled={targetRowIds.length === 0}
          aria-label="Quick row background colour"
          value={quickRowHex}
          onChange={(e) => patchTargets({ background: e.target.value })}
          style={{
            width: 22,
            height: 20,
            padding: 1,
            border: "1px solid var(--border)",
            borderRadius: 3,
            background: "transparent",
            cursor: targetRowIds.length === 0 ? "default" : "pointer",
            opacity: targetRowIds.length === 0 ? 0.45 : 1,
          }}
        />
      </Tooltip>
      <Select
        ariaLabel="Quick apply named style"
        value=""
        placeholder="Style preset…"
        options={[
          { value: "", label: "Style preset…" },
          ...styles.map((st) => ({ value: st.id, label: st.name })),
        ]}
        onChange={applyQuickStyle}
      />
      {hasQuickFormat && (
        <Tooltip content="Clear custom formatting on selected row(s)">
          <button
            type="button"
            aria-label="Clear custom formatting on selected row"
            onClick={clearQuickFormat}
            style={{ ...btn, color: "var(--text-dim)", padding: "1px 5px" }}
          >
            ✕
          </button>
        </Tooltip>
      )}
    </div>
  );

  return (
    <div
      data-schedule-toolbar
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
          {view.trace.direction === "drivers"
            ? "Tracing what drives "
            : view.trace.direction === "both"
              ? "Spotlighting chain for "
              : "Tracing what moves with "}
          {traceName || "the selected task"}
          <Tooltip content="Clear the trace (Esc)">
            <button onClick={() => setTrace(null)} style={chipX} aria-label="Clear the trace">
              ✕
            </button>
          </Tooltip>
        </span>
      )}
      {view.sort.length > 0 && <span style={dim}>sorted · the sheet&apos;s own order is unchanged</span>}
      {view.frozenColumnCount > 0 && (
        <span style={chip} data-frozen-chip={view.frozenColumnCount}>
          Frozen: {view.frozenColumnCount} col{view.frozenColumnCount === 1 ? "" : "s"}
          <Tooltip content="Unfreeze leading columns">
            <button onClick={() => setFrozenColumnCount(0)} style={chipX} aria-label="Unfreeze columns">
              ✕
            </button>
          </Tooltip>
        </span>
      )}
      <span style={{ flex: 1 }} />
      {!compactToolbar && quickFormatCluster}
      <span className="toolbar-divider" aria-hidden />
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
      {onFitSchedule && (
        <Tooltip content={tr("Fit full schedule to viewport")}>
          <button
            type="button"
            data-gantt-fit
            onClick={onFitSchedule}
            style={btn}
            aria-label={tr("Fit schedule to view")}
          >
            {tr("Fit")}
          </button>
        </Tooltip>
      )}
      {onFitSelection && (
        <Tooltip content={tr("Fit selected rows to viewport")}>
          <button
            type="button"
            data-toolbar-fit-selection
            disabled={targetRowIds.length === 0}
            onClick={onFitSelection}
            style={{
              ...btn,
              opacity: targetRowIds.length === 0 ? 0.45 : 1,
              cursor: targetRowIds.length === 0 ? "default" : "pointer",
            }}
            aria-label={tr("Fit selected rows to view")}
          >
            {tr("Fit sel")}
          </button>
        </Tooltip>
      )}
      {onJumpToday && (
        <Tooltip content={tr("Jump to today")}>
          <button
            type="button"
            data-gantt-today
            onClick={onJumpToday}
            style={btn}
            aria-label={tr("Jump to today")}
          >
            {tr("Today")}
          </button>
        </Tooltip>
      )}
      <div style={{ display: "inline-flex", alignItems: "center", gap: 2 }} role="group" aria-label={tr("Timescale presets")}>
        {(
          [
            ["week", "W", 24, "Week scale"],
            ["month", "M", 8, "Month scale"],
            ["quarter", "Q", 3, "Quarter scale"],
          ] as const
        ).map(([id, label, px, tip]) => {
          const active =
            id === "week"
              ? pxPerDay >= 16
              : id === "month"
                ? pxPerDay >= 5 && pxPerDay < 16
                : pxPerDay < 5;
          return (
            <Tooltip key={id} content={tr(tip)}>
              <button
                type="button"
                data-gantt-scale-preset={id}
                aria-pressed={active}
                onClick={() => setPxPerDay(() => px)}
                style={{
                  ...btn,
                  minWidth: 22,
                  padding: "2px 6px",
                  fontWeight: active ? 600 : 400,
                  borderColor: active ? "var(--accent)" : "var(--border)",
                  backgroundColor: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : undefined,
                }}
              >
                {label}
              </button>
            </Tooltip>
          );
        })}
      </div>
      {!compactToolbar && (
        <div style={{ display: "inline-flex", alignItems: "center", gap: 2 }} role="group" aria-label={tr("Look-ahead presets")} data-toolbar-lookahead-group>
          {([3, 6] as const).map((weeks) => {
            const laShowing = Boolean(view.lookAhead?.showing);
            const curLen = sheet.lookAhead?.length ?? 3;
            const curUnit = sheet.lookAhead?.unit ?? "weeks";
            const isOn = laShowing && curUnit === "weeks" && curLen === weeks;
            return (
              <Tooltip key={weeks} content={tr(weeks === 3 ? "Show 3-week look-ahead window in Gantt" : "Show 6-week look-ahead window in Gantt")}>
                <button
                  type="button"
                  data-toolbar-lookahead={weeks}
                  aria-pressed={isOn}
                  onClick={() => {
                    if (isOn) {
                      void conductor.dispatch("view.lookAhead", { show: false });
                      return;
                    }
                    void (async () => {
                      await conductor.dispatch("schedule.setLookAhead", { length: weeks, unit: "weeks" });
                      await conductor.dispatch("view.lookAhead", { target: "gantt", show: true });
                    })();
                  }}
                  style={{
                    ...btn,
                    minWidth: 26,
                    padding: "2px 6px",
                    fontWeight: isOn ? 600 : 400,
                    borderColor: isOn ? "var(--accent)" : "var(--border)",
                    backgroundColor: isOn ? "color-mix(in srgb, var(--accent) 16%, transparent)" : undefined,
                  }}
                >
                  {weeks}W
                </button>
              </Tooltip>
            );
          })}
          {view.lookAhead?.showing && (
            <Tooltip content={tr("Exit look-ahead view")}>
              <button
                type="button"
                data-toolbar-lookahead-clear
                onClick={() => void conductor.dispatch("view.lookAhead", { show: false })}
                style={btn}
                aria-label={tr("Exit look-ahead view")}
              >
                ✕
              </button>
            </Tooltip>
          )}
        </div>
      )}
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
        <button
          type="button"
          onClick={() => {
            useRulesPanelStore.getState().setActiveTab("item");
            openPanel("rules");
          }}
          style={btn}
          aria-label="Customize item and bar style"
        >
          Style
        </button>
      </Tooltip>
      {(() => {
        const advancedControls = (
          <>
            {compactToolbar && quickFormatCluster}
            {/* §6.6 — an underlay behind the bars; a view property like the link mode beside it. */}
            <UnderlayControl />
            <GanttMediaControl />
            <Tooltip content="Spotlight the driving chain for the selected row (or click again to clear)">
              <button
                type="button"
                data-gantt-trace-toggle
                aria-pressed={Boolean(view.trace)}
                disabled={!view.trace && !primaryId}
                onClick={() => {
                  if (view.trace) setTrace(null);
                  else if (primaryId) setTrace({ rowId: primaryId as RowId, direction: "both" });
                }}
                style={{
                  ...btn,
                  borderColor: view.trace ? "var(--accent)" : "var(--border)",
                  color: view.trace ? "var(--accent)" : "var(--text)",
                  opacity: !view.trace && !primaryId ? 0.45 : 1,
                }}
              >
                {tr("Trace")}
              </button>
            </Tooltip>
            <Tooltip content="Neck collapsed summary bars across inactive gaps">
              <button
                type="button"
                data-gantt-neck-toggle
                aria-pressed={ganttLook.neckCollapsedSummaries}
                onClick={() =>
                  useSettingsStore.getState().update((s) => ({
                    ...s,
                    gantt: { ...s.gantt, neckCollapsedSummaries: !ganttLook.neckCollapsedSummaries },
                  }))
                }
                style={{
                  ...btn,
                  borderColor: ganttLook.neckCollapsedSummaries ? "var(--accent)" : "var(--border)",
                  color: ganttLook.neckCollapsedSummaries ? "var(--accent)" : "var(--text)",
                }}
              >
                {tr("Necking")}
              </button>
            </Tooltip>
            <Tooltip content="Show or hide the data-date progress line on the Gantt canvas">
              <button
                type="button"
                data-gantt-progress-line-toggle
                aria-pressed={ganttLook.showProgressLine}
                onClick={() =>
                  useSettingsStore.getState().update((s) => ({
                    ...s,
                    gantt: { ...s.gantt, showProgressLine: !ganttLook.showProgressLine },
                  }))
                }
                style={{
                  ...btn,
                  borderColor: ganttLook.showProgressLine ? "var(--accent)" : "var(--border)",
                  color: ganttLook.showProgressLine ? "var(--accent)" : "var(--text)",
                }}
              >
                {tr("Progress line")}
              </button>
            </Tooltip>
            <Tooltip content={tr("Show inline float and baseline variance badges beside Gantt bars")}>
              <button
                type="button"
                data-gantt-badges-toggle
                aria-pressed={Boolean(view.showGanttBadges)}
                onClick={() => useSheetStore.getState().setShowGanttBadges(!view.showGanttBadges)}
                style={{
                  ...btn,
                  borderColor: view.showGanttBadges ? "var(--accent)" : "var(--border)",
                  color: view.showGanttBadges ? "var(--accent)" : "var(--text)",
                }}
              >
                {tr("Badges")}
              </button>
            </Tooltip>
            <Tooltip
              content={
                baselines.length === 0
                  ? tr("Take a baseline first in Panels ▸ Baselines")
                  : primaryBaselineId
                    ? tr("Hide baseline bars on the Gantt")
                    : tr("Show primary baseline bars on the Gantt")
              }
            >
              <button
                type="button"
                data-toolbar-baseline-toggle
                disabled={baselines.length === 0}
                aria-pressed={Boolean(primaryBaselineId)}
                onClick={() => {
                  if (primaryBaselineId) {
                    setPrimaryBaseline(null);
                    if (view.compareBaselineId) setCompareBaseline(null);
                  } else if (baselines[0]) {
                    setPrimaryBaseline(baselines[0].id);
                  }
                }}
                style={{
                  ...btn,
                  borderColor: primaryBaselineId ? "var(--accent)" : "var(--border)",
                  color: primaryBaselineId ? "var(--accent)" : "var(--text)",
                  opacity: baselines.length === 0 ? 0.45 : 1,
                  cursor: baselines.length === 0 ? "default" : "pointer",
                }}
              >
                {tr("Baseline")}
              </button>
            </Tooltip>
            <Tooltip content={tr("Set schedule data date (status date)")}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "var(--text-dim)" }}>
                <span>{tr("Data date")}</span>
                <input
                  type="date"
                  data-toolbar-data-date
                  aria-label={tr("Data date")}
                  value={dataDate}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (!next) {
                      const cur = useSheetStore.getState().sheet;
                      useSheetStore.getState().setSheet({ ...cur, schedule: { ...cur.schedule, dataDate: null } });
                      useNoticeStore.getState().show("Cleared schedule data date.");
                      return;
                    }
                    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) return;
                    void conductor.dispatch("schedule.setDataDate", { date: next, apply: true }, { consent: "proposal" }).then((r) => {
                      const res = (r.ok ? r.result : null) as { moved?: number; blocked?: string } | null;
                      if (res && !res.blocked) {
                        useNoticeStore.getState().show(`Set data date to ${next}${res.moved ? ` (${res.moved} task${res.moved === 1 ? "" : "s"} adjusted)` : ""}.`);
                      } else {
                        const cur = useSheetStore.getState().sheet;
                        useSheetStore.getState().setSheet({ ...cur, schedule: { ...cur.schedule, dataDate: next } });
                        useNoticeStore.getState().show(`Set data date to ${next}.`);
                      }
                    });
                  }}
                  style={{
                    fontSize: 11,
                    padding: "1px 4px",
                    border: "1px solid var(--border)",
                    borderRadius: 3,
                    background: "var(--bg-app)",
                    color: "var(--text)",
                    fontFamily: "inherit",
                  }}
                />
              </label>
            </Tooltip>
            <Tooltip content={tr("Open Find & replace in grid (Mod+H)")}>
              <button
                type="button"
                data-toolbar-find-replace
                onClick={() => void conductor.dispatch("edit.findReplace", {})}
                style={btn}
              >
                {tr("Find & replace")}
              </button>
            </Tooltip>
            {onOpenBulkEdit && (
              <Tooltip content={tr("Bulk edit selected rows (% Complete, date shift, column fill, resource)")}>
                <button
                  type="button"
                  data-toolbar-bulk-edit
                  disabled={targetRowIds.length === 0}
                  onClick={onOpenBulkEdit}
                  style={{
                    ...btn,
                    opacity: targetRowIds.length === 0 ? 0.45 : 1,
                    cursor: targetRowIds.length === 0 ? "default" : "pointer",
                  }}
                >
                  {targetRowIds.length > 1 ? `${tr("Bulk edit")} (${targetRowIds.length})` : tr("Bulk edit")}
                </button>
              </Tooltip>
            )}
            <Tooltip content={tr("Copy selected rows as tab-separated values (TSV)")}>
              <button
                type="button"
                data-toolbar-copy-tsv
                disabled={targetRowIds.length === 0}
                onClick={() => void copySelectionTsv()}
                style={{
                  ...btn,
                  opacity: targetRowIds.length === 0 ? 0.45 : 1,
                  cursor: targetRowIds.length === 0 ? "default" : "pointer",
                }}
              >
                {tr("Copy TSV")}
              </button>
            </Tooltip>
            {onToggleLegend && (
              <Tooltip content={tr("Show or hide Gantt live summary & legend bar")}>
                <button
                  type="button"
                  data-gantt-legend-toggle
                  aria-pressed={legendOpen}
                  onClick={onToggleLegend}
                  style={{
                    ...btn,
                    borderColor: legendOpen ? "var(--accent)" : "var(--border)",
                    color: legendOpen ? "var(--accent)" : "var(--text)",
                  }}
                >
                  {tr("Legend")}
                </button>
              </Tooltip>
            )}
            {/* §7.5 for this schedule — the load chart under the Gantt (`ResourceLoadPane`). A switch,
                by `Toggle`'s own rule: it is a mode of the view, not an input to an action. */}
            <Tooltip content="Show each resource's load under the Gantt, with over-allocation in red">
              <span>
                <Toggle label="Resource load" inline checked={loadShown} onChange={(v) => useResourceLoadStore.getState().setShown(v)} />
              </span>
            </Tooltip>
          </>
        );
        return compactToolbar ? (
          <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
            <button
              type="button"
              data-toolbar-more-toggle
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
              style={{
                ...btn,
                borderColor: moreOpen ? "var(--accent)" : "var(--border)",
                color: moreOpen ? "var(--accent)" : "var(--text)",
              }}
            >
              {tr("Tools ▾")}
            </button>
            {moreOpen && (
              <div className="toolbar-more-menu" data-toolbar-more-menu role="region" aria-label={tr("More toolbar tools")}>
                {advancedControls}
              </div>
            )}
          </div>
        ) : (
          advancedControls
        );
      })()}
      <span className="toolbar-divider" aria-hidden />
      <Tooltip content={tr("Client View: hide dependency arrows and add soft phase bands")}>
        <button
          type="button"
          data-toolbar-client-view
          aria-pressed={clientTimeline}
          onClick={toggleClientTimeline}
          style={{
            ...btn,
            borderColor: clientTimeline ? "var(--accent)" : "var(--border)",
            color: clientTimeline ? "var(--accent)" : "var(--text)",
            fontWeight: clientTimeline ? 600 : 400,
          }}
        >
          {tr("Client view")}
        </button>
      </Tooltip>
      <Tooltip content={tr("Compact toolbar into Studio mode (declutter secondary controls)")}>
        <button
          type="button"
          data-toolbar-compact-toggle
          aria-pressed={compactToolbar}
          onClick={() => {
            setMoreOpen(false);
            toggleCompactToolbar();
          }}
          style={{
            ...btn,
            borderColor: compactToolbar ? "var(--accent)" : "var(--border)",
            color: compactToolbar ? "var(--accent)" : "var(--text)",
            fontWeight: compactToolbar ? 600 : 400,
          }}
        >
          {tr("Studio")}
        </button>
      </Tooltip>
      <Tooltip content={tr("Focus mode: hide side rail and status chrome for client review")}>
        <button
          type="button"
          data-toolbar-focus-toggle
          aria-pressed={focusMode}
          onClick={toggleFocusMode}
          style={{
            ...btn,
            borderColor: focusMode ? "var(--accent)" : "var(--border)",
            color: focusMode ? "var(--accent)" : "var(--text)",
            fontWeight: focusMode ? 600 : 400,
          }}
        >
          {tr("Focus")}
        </button>
      </Tooltip>
      <Tooltip content={tr("Launch full-screen client presentation slideshow across views")}>
        <button
          type="button"
          data-toolbar-present-deck
          onClick={() => void conductor.dispatch("view.presentDeck", { on: true })}
          style={{
            ...btn,
            borderColor: "var(--accent)",
            color: "var(--accent)",
            fontWeight: 600,
          }}
        >
          {tr("Present")}
        </button>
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
