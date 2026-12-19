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
import { RibbonIcon, onRibbonTabListKeyDown, type RibbonIconName } from "./RibbonIcon";

type ScheduleRibbonTab = "timeline" | "analysis" | "format" | "tools";
const SCHEDULE_RIBBON_TAB_KEY = "amalgative.sequence.scheduleRibbonTab";
const SCHEDULE_RIBBON_COLLAPSED_KEY = "amalgative.sequence.scheduleRibbonCollapsed";
const SCHEDULE_RIBBON_TABS: readonly ScheduleRibbonTab[] = ["timeline", "analysis", "format", "tools"];

function readScheduleRibbonTab(): ScheduleRibbonTab {
  if (typeof window === "undefined") return "timeline";
  try {
    const raw = window.localStorage.getItem(SCHEDULE_RIBBON_TAB_KEY);
    if (raw === "timeline" || raw === "analysis" || raw === "format" || raw === "tools") return raw;
  } catch {
    // ignore storage errors
  }
  return "timeline";
}

function readScheduleRibbonCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SCHEDULE_RIBBON_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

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
  const [scheduleTab, setScheduleTabState] = useState<ScheduleRibbonTab>(readScheduleRibbonTab);
  const [ribbonCollapsed, setRibbonCollapsedState] = useState<boolean>(readScheduleRibbonCollapsed);
  const setScheduleTab = (next: ScheduleRibbonTab) => {
    setScheduleTabState(next);
    try {
      window.localStorage.setItem(SCHEDULE_RIBBON_TAB_KEY, next);
    } catch {
      // ignore storage errors
    }
  };
  const setRibbonCollapsed = (next: boolean | ((prev: boolean) => boolean)) => {
    setRibbonCollapsedState((prev) => {
      const val = typeof next === "function" ? next(prev) : next;
      try {
        window.localStorage.setItem(SCHEDULE_RIBBON_COLLAPSED_KEY, val ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return val;
    });
  };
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

  const analysisActiveCount =
    (view.trace ? 1 : 0) +
    (primaryBaselineId ? 1 : 0) +
    (ganttLook.showProgressLine ? 1 : 0) +
    (view.showGanttBadges ? 1 : 0) +
    (ganttLook.neckCollapsedSummaries ? 1 : 0);

  const scheduleTabMeta: readonly [ScheduleRibbonTab, string, RibbonIconName, number][] = [
    ["timeline", tr("Timeline"), "timeline", 0],
    ["analysis", tr("Analysis"), "analysis", analysisActiveCount],
    ["format", tr("Format"), "format", hasQuickFormat ? 1 : 0],
    ["tools", tr("Tools"), "tools", targetRowIds.length > 1 ? targetRowIds.length : 0],
  ];

  const activeTabLabel =
    scheduleTab === "timeline"
      ? tr("Timeline")
      : scheduleTab === "analysis"
        ? tr("Analysis")
        : scheduleTab === "format"
          ? tr("Format")
          : tr("Tools");

  return (
    <div
      data-schedule-toolbar
      data-board-ribbon="true"
      data-ribbon-open={!ribbonCollapsed ? "true" : "false"}
    >
      {/* Tier 1: Folder tabs + pinned search + status chips + pinned primary actions */}
      <div data-ribbon-tabs="true" style={{ flexWrap: "wrap" }}>
        <div
          role="tablist"
          aria-label={tr("Schedule ribbon")}
          data-ribbon-tablist="true"
          onKeyDown={(e) =>
            onRibbonTabListKeyDown(e, SCHEDULE_RIBBON_TABS, scheduleTab, (next) => {
              setScheduleTab(next);
              setRibbonCollapsed(false);
            })
          }
        >
          {scheduleTabMeta.map(([id, label, icon, badge]) => {
            const isOpen = !ribbonCollapsed && scheduleTab === id;
            const isRemembered = ribbonCollapsed && scheduleTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                data-ribbon-tab={id}
                data-ribbon-remembered={isRemembered ? "true" : undefined}
                aria-selected={isOpen}
                onClick={() => {
                  if (isOpen) {
                    setRibbonCollapsed(true);
                  } else {
                    setScheduleTab(id);
                    setRibbonCollapsed(false);
                  }
                }}
              >
                <RibbonIcon name={icon} />
                <span>{label}</span>
                {badge > 0 && <span data-ribbon-badge="true">{badge}</span>}
                {isOpen && <span data-ribbon-tab-flag="true" aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        <div data-ribbon-strip-item="true">
          <div data-ribbon-search="true">
            <RibbonIcon name="search" size={12} />
            <input
              value={view.search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Filter rows"
              // ⚠ §6.5's presentation mode drops the HINT, never the field or a filter in force: an empty
              //   box reading "Filter rows…" is editor chrome in a capture; a filter's own text is not.
              placeholder={presenting ? undefined : "Filter rows…"}
              style={{ width: 150 }}
            />
          </div>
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
        </div>

        <span style={{ flex: 1 }} />

        <div data-ribbon-strip-item="true">
          {onToggleQuickFilter && (
            <Tooltip content="Show or hide quick filter chips (Critical, Milestones, Incomplete, Overdue)">
              <button
                type="button"
                data-ribbon-btn=""
                aria-label="Toggle quick filter bar"
                aria-pressed={quickFilterOpen}
                data-active={quickFilterActive ? "true" : undefined}
                onClick={onToggleQuickFilter}
              >
                <RibbonIcon name="filter" />
                <span>{quickFilterActive ? "Filter •" : "Filter"}</span>
              </button>
            </Tooltip>
          )}
          <span data-ribbon-sep="true" aria-hidden="true" />
          <Tooltip content={tr("Client View: hide dependency arrows and add soft phase bands")}>
            <button
              type="button"
              data-ribbon-btn=""
              data-toolbar-client-view
              aria-pressed={clientTimeline}
              onClick={toggleClientTimeline}
            >
              <RibbonIcon name="clientView" />
              <span>{tr("Client view")}</span>
            </button>
          </Tooltip>
          <Tooltip content={tr("Focus mode: hide side rail and status chrome for client review")}>
            <button
              type="button"
              data-ribbon-btn=""
              data-toolbar-focus-toggle
              aria-pressed={focusMode}
              onClick={toggleFocusMode}
            >
              <RibbonIcon name="focus" />
              <span>{tr("Focus")}</span>
            </button>
          </Tooltip>
          <Tooltip content={tr("Launch full-screen client presentation slideshow across views")}>
            <button
              type="button"
              data-ribbon-btn="primary"
              data-toolbar-present-deck
              onClick={() => void conductor.dispatch("view.presentDeck", { on: true })}
            >
              <RibbonIcon name="present" />
              <span>{tr("Present")}</span>
            </button>
          </Tooltip>
          <button
            type="button"
            data-ribbon-collapse
            aria-expanded={!ribbonCollapsed}
            title={ribbonCollapsed ? tr("Expand ribbon") : tr("Collapse ribbon")}
            aria-label={ribbonCollapsed ? tr("Expand ribbon") : tr("Collapse ribbon")}
            onClick={() => setRibbonCollapsed((v) => !v)}
          >
            <RibbonIcon name={ribbonCollapsed ? "chevronDown" : "chevronUp"} size={12} />
          </button>
        </div>
      </div>

      {/* Tier 2: Open folder drawer */}
      {!ribbonCollapsed && (
        <div
          key={scheduleTab}
          data-ribbon-tray="true"
          role="tabpanel"
          aria-label={activeTabLabel}
          style={{ flexWrap: "wrap" }}
        >
          {scheduleTab === "timeline" && (
            <>
              <div data-ribbon-group="true">
                <div data-ribbon-group-controls="true">
                  <Tooltip content="Zoom the timescale out — show more of the schedule">
                    <button type="button" data-ribbon-btn="icon" onClick={() => setPxPerDay(zoomOut)} aria-label="Zoom out">
                      <RibbonIcon name="zoomOut" />
                    </button>
                  </Tooltip>
                  <Tooltip content="Zoom the timescale in — show more detail">
                    <button type="button" data-ribbon-btn="icon" onClick={() => setPxPerDay(zoomIn)} aria-label="Zoom in">
                      <RibbonIcon name="zoomIn" />
                    </button>
                  </Tooltip>
                  {onFitSchedule && (
                    <Tooltip content={tr("Fit full schedule to viewport")}>
                      <button
                        type="button"
                        data-ribbon-btn=""
                        data-gantt-fit
                        onClick={onFitSchedule}
                        aria-label={tr("Fit schedule to view")}
                      >
                        <RibbonIcon name="fit" />
                        <span>{tr("Fit")}</span>
                      </button>
                    </Tooltip>
                  )}
                  {onFitSelection && (
                    <Tooltip content={tr("Fit selected rows to viewport")}>
                      <button
                        type="button"
                        data-ribbon-btn=""
                        data-toolbar-fit-selection
                        disabled={targetRowIds.length === 0}
                        onClick={onFitSelection}
                        aria-label={tr("Fit selected rows to view")}
                      >
                        <span>{tr("Fit sel")}</span>
                      </button>
                    </Tooltip>
                  )}
                  {onJumpToday && (
                    <Tooltip content={tr("Jump to today")}>
                      <button
                        type="button"
                        data-ribbon-btn=""
                        data-gantt-today
                        onClick={onJumpToday}
                        aria-label={tr("Jump to today")}
                      >
                        <RibbonIcon name="today" />
                        <span>{tr("Today")}</span>
                      </button>
                    </Tooltip>
                  )}
                </div>
                <div data-ribbon-group-label="true">{tr("Zoom & Jump")}</div>
              </div>

              <div data-ribbon-group="true">
                <div data-ribbon-group-controls="true">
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
                            data-ribbon-btn="icon"
                            data-gantt-scale-preset={id}
                            aria-pressed={active}
                            onClick={() => setPxPerDay(() => px)}
                          >
                            {label}
                          </button>
                        </Tooltip>
                      );
                    })}
                  </div>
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
                </div>
                <div data-ribbon-group-label="true">{tr("Scale")}</div>
              </div>

              <div data-ribbon-group="true">
                <div data-ribbon-group-controls="true" role="group" aria-label={tr("Look-ahead presets")} data-toolbar-lookahead-group>
                  {([3, 6] as const).map((weeks) => {
                    const laShowing = Boolean(view.lookAhead?.showing);
                    const curLen = sheet.lookAhead?.length ?? 3;
                    const curUnit = sheet.lookAhead?.unit ?? "weeks";
                    const isOn = laShowing && curUnit === "weeks" && curLen === weeks;
                    return (
                      <Tooltip key={weeks} content={tr(weeks === 3 ? "Show 3-week look-ahead window in Gantt" : "Show 6-week look-ahead window in Gantt")}>
                        <button
                          type="button"
                          data-ribbon-btn=""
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
                        data-ribbon-btn="icon"
                        data-toolbar-lookahead-clear
                        onClick={() => void conductor.dispatch("view.lookAhead", { show: false })}
                        aria-label={tr("Exit look-ahead view")}
                      >
                        <RibbonIcon name="clear" size={11} />
                      </button>
                    </Tooltip>
                  )}
                </div>
                <div data-ribbon-group-label="true">{tr("Look-ahead")}</div>
              </div>

              <div data-ribbon-group="true">
                <div data-ribbon-group-controls="true">
                  <Select
                    ariaLabel="Relationship lines"
                    value={linkMode}
                    onChange={(v) => setLinkMode(v as LinkMode)}
                    options={LINK_MODES.map((m) => ({ value: m, label: LINK_MODE_LABELS[m] }))}
                  />
                  {/* §7.5 for this schedule — the load chart under the Gantt (`ResourceLoadPane`). */}
                  <Tooltip content="Show each resource's load under the Gantt, with over-allocation in red">
                    <span>
                      <Toggle label="Resource load" inline checked={loadShown} onChange={(v) => useResourceLoadStore.getState().setShown(v)} />
                    </span>
                  </Tooltip>
                  {onToggleLegend && (
                    <Tooltip content={tr("Show or hide Gantt live summary & legend bar")}>
                      <button
                        type="button"
                        data-ribbon-btn=""
                        data-gantt-legend-toggle
                        aria-pressed={legendOpen}
                        onClick={onToggleLegend}
                      >
                        <RibbonIcon name="legend" />
                        <span>{tr("Legend")}</span>
                      </button>
                    </Tooltip>
                  )}
                </div>
                <div data-ribbon-group-label="true">{tr("Display")}</div>
              </div>
            </>
          )}

          {scheduleTab === "analysis" && (
            <>
              <div data-ribbon-group="true">
                <div data-ribbon-group-controls="true">
                  <Tooltip content="Spotlight the driving chain for the selected row (or click again to clear)">
                    <button
                      type="button"
                      data-ribbon-btn=""
                      data-gantt-trace-toggle
                      aria-pressed={Boolean(view.trace)}
                      disabled={!view.trace && !primaryId}
                      onClick={() => {
                        if (view.trace) setTrace(null);
                        else if (primaryId) setTrace({ rowId: primaryId as RowId, direction: "both" });
                      }}
                    >
                      <RibbonIcon name="trace" />
                      <span>{tr("Trace")}</span>
                    </button>
                  </Tooltip>
                  <Tooltip content="Show or hide the data-date progress line on the Gantt canvas">
                    <button
                      type="button"
                      data-ribbon-btn=""
                      data-gantt-progress-line-toggle
                      aria-pressed={ganttLook.showProgressLine}
                      onClick={() =>
                        useSettingsStore.getState().update((s) => ({
                          ...s,
                          gantt: { ...s.gantt, showProgressLine: !ganttLook.showProgressLine },
                        }))
                      }
                    >
                      <RibbonIcon name="progressLine" />
                      <span>{tr("Progress line")}</span>
                    </button>
                  </Tooltip>
                  <Tooltip content={tr("Show inline float and baseline variance badges beside Gantt bars")}>
                    <button
                      type="button"
                      data-ribbon-btn=""
                      data-gantt-badges-toggle
                      aria-pressed={Boolean(view.showGanttBadges)}
                      onClick={() => useSheetStore.getState().setShowGanttBadges(!view.showGanttBadges)}
                    >
                      <RibbonIcon name="badges" />
                      <span>{tr("Badges")}</span>
                    </button>
                  </Tooltip>
                  <Tooltip content="Neck collapsed summary bars across inactive gaps">
                    <button
                      type="button"
                      data-ribbon-btn=""
                      data-gantt-neck-toggle
                      aria-pressed={ganttLook.neckCollapsedSummaries}
                      onClick={() =>
                        useSettingsStore.getState().update((s) => ({
                          ...s,
                          gantt: { ...s.gantt, neckCollapsedSummaries: !ganttLook.neckCollapsedSummaries },
                        }))
                      }
                    >
                      <RibbonIcon name="necking" />
                      <span>{tr("Necking")}</span>
                    </button>
                  </Tooltip>
                </div>
                <div data-ribbon-group-label="true">{tr("Critical & Trace")}</div>
              </div>

              <div data-ribbon-group="true">
                <div data-ribbon-group-controls="true">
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
                      data-ribbon-btn=""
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
                    >
                      <RibbonIcon name="baseline" />
                      <span>{tr("Baseline")}</span>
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
                          height: 24,
                          fontSize: 11,
                          padding: "0 5px",
                          border: "1px solid var(--border)",
                          borderRadius: 4,
                          background: "var(--bg-app)",
                          color: "var(--text)",
                          fontFamily: "inherit",
                        }}
                      />
                    </label>
                  </Tooltip>
                </div>
                <div data-ribbon-group-label="true">{tr("Baseline & Status")}</div>
              </div>

              <div data-ribbon-group="true">
                <div data-ribbon-group-controls="true">
                  <UnderlayControl />
                  <GanttMediaControl />
                </div>
                <div data-ribbon-group-label="true">{tr("Overlays")}</div>
              </div>
            </>
          )}

          {scheduleTab === "format" && (
            <>
              <div data-ribbon-group="true">
                <div data-ribbon-group-controls="true" data-quick-format-cluster>
                  <Tooltip content="Bold selected row(s)">
                    <button
                      type="button"
                      data-ribbon-btn="icon"
                      disabled={targetRowIds.length === 0}
                      aria-label="Toggle bold on selected row"
                      aria-pressed={Boolean(primaryFmt.bold)}
                      onClick={() => patchTargets({ bold: !primaryFmt.bold })}
                      style={{ fontWeight: 700 }}
                    >
                      B
                    </button>
                  </Tooltip>
                  <Tooltip content="Italic selected row(s)">
                    <button
                      type="button"
                      data-ribbon-btn="icon"
                      disabled={targetRowIds.length === 0}
                      aria-label="Toggle italic on selected row"
                      aria-pressed={Boolean(primaryFmt.italic)}
                      onClick={() => patchTargets({ italic: !primaryFmt.italic })}
                      style={{ fontStyle: "italic" }}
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
                        width: 24,
                        height: 24,
                        padding: 1,
                        border: "1px solid var(--border)",
                        borderRadius: 4,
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
                        width: 24,
                        height: 24,
                        padding: 1,
                        border: "1px solid var(--border)",
                        borderRadius: 4,
                        background: "transparent",
                        cursor: targetRowIds.length === 0 ? "default" : "pointer",
                        opacity: targetRowIds.length === 0 ? 0.45 : 1,
                      }}
                    />
                  </Tooltip>
                </div>
                <div data-ribbon-group-label="true">{tr("Text & Color")}</div>
              </div>

              <div data-ribbon-group="true">
                <div data-ribbon-group-controls="true">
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
                        data-ribbon-btn="icon"
                        aria-label="Clear custom formatting on selected row"
                        onClick={clearQuickFormat}
                      >
                        <RibbonIcon name="clear" size={11} />
                      </button>
                    </Tooltip>
                  )}
                  <Tooltip content="Customize bar colors, shapes, fills, borders, labels, and formatting rules">
                    <button
                      type="button"
                      data-ribbon-btn=""
                      onClick={() => {
                        useRulesPanelStore.getState().setActiveTab("item");
                        openPanel("rules");
                      }}
                      aria-label="Customize item and bar style"
                    >
                      <RibbonIcon name="style" />
                      <span>{tr("Style")}</span>
                    </button>
                  </Tooltip>
                </div>
                <div data-ribbon-group-label="true">{tr("Styles")}</div>
              </div>
            </>
          )}

          {scheduleTab === "tools" && (
            <>
              <div data-ribbon-group="true">
                <div data-ribbon-group-controls="true">
                  <Tooltip content={tr("Open Find & replace in grid (Mod+H)")}>
                    <button
                      type="button"
                      data-ribbon-btn=""
                      data-toolbar-find-replace
                      onClick={() => void conductor.dispatch("edit.findReplace", {})}
                    >
                      <RibbonIcon name="find" />
                      <span>{tr("Find & replace")}</span>
                    </button>
                  </Tooltip>
                  {onOpenBulkEdit && (
                    <Tooltip content={tr("Bulk edit selected rows (% Complete, date shift, column fill, resource)")}>
                      <button
                        type="button"
                        data-ribbon-btn=""
                        data-toolbar-bulk-edit
                        disabled={targetRowIds.length === 0}
                        onClick={onOpenBulkEdit}
                      >
                        <RibbonIcon name="bulkEdit" />
                        <span>{targetRowIds.length > 1 ? `${tr("Bulk edit")} (${targetRowIds.length})` : tr("Bulk edit")}</span>
                      </button>
                    </Tooltip>
                  )}
                  <Tooltip content={tr("Copy selected rows as tab-separated values (TSV)")}>
                    <button
                      type="button"
                      data-ribbon-btn=""
                      data-toolbar-copy-tsv
                      disabled={targetRowIds.length === 0}
                      onClick={() => void copySelectionTsv()}
                    >
                      <RibbonIcon name="copy" />
                      <span>{tr("Copy TSV")}</span>
                    </button>
                  </Tooltip>
                </div>
                <div data-ribbon-group-label="true">{tr("Edit & Data")}</div>
              </div>

              <div data-ribbon-group="true">
                <div data-ribbon-group-controls="true">
                  <Tooltip content={tr("Compact toolbar into Studio mode (declutter secondary controls)")}>
                    <button
                      type="button"
                      data-ribbon-btn=""
                      data-toolbar-compact-toggle
                      aria-pressed={compactToolbar}
                      onClick={() => {
                        const enteringStudio = !compactToolbar;
                        toggleCompactToolbar();
                        if (enteringStudio) setRibbonCollapsed(true);
                      }}
                    >
                      <RibbonIcon name="studio" />
                      <span>{tr("Studio")}</span>
                    </button>
                  </Tooltip>
                </div>
                <div data-ribbon-group-label="true">{tr("Workspace")}</div>
              </div>
            </>
          )}
        </div>
      )}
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
