import { isGroupable } from "../../model/column";
import { LookaheadSettingsSchema } from "../../model/lookAheadSettings";
import { clampRowHeight, clampSplitRatio } from "../../model/view";
import type { ColumnId } from "../../model";
import { type SheetState } from "../sheetTypes";
import { type SheetGet, type SheetSet } from "./artifactsSlice";

type ViewSlice = Pick<
  SheetState,
  | "setSearch"
  | "setFlatten"
  | "toggleFilter"
  | "setCompareBaseline"
  | "setSecondaryBaseline"
  | "setShowGanttBadges"
  | "setCompareScenario"
  | "setFilter"
  | "setGroupBy"
  | "setCollapsed"
  | "toggleGroupCollapsed"
  | "setLinkMode"
  | "setCriticalOnly"
  | "setHighlightCritical"
  | "setTrace"
  | "setTimescale"
  | "setUnderlays"
  | "setBoardWipLimit"
  | "setBoardFieldColumnIds"
  | "setRowHeight"
  | "setSplitRatio"
  | "setLookAheadSettings"
  | "stepLookAhead"
  | "showLookAhead"
  | "exitLookAhead"
  | "setBarLabelSlot"
  | "setSort"
  | "toggleSort"
>;

/** Transient view state mutations (filtering, grouping, sorting, board/look-ahead display, zoom). */
export function createViewSlice(set: SheetSet, get: SheetGet): ViewSlice {
  return {
    setSearch: (search) => set((s) => ({ view: { ...s.view, search } })),
    setFlatten: (flatten) => set((s) => ({ view: { ...s.view, flatten } })),

    toggleFilter: () => {
      const v = get().view;
      if (v.filter && v.filter.conditions.length > 0) {
        set((s2) => ({ view: { ...s2.view, filter: undefined, suspendedFilter: v.filter } }));
        return "suspended";
      }
      if (v.suspendedFilter && v.suspendedFilter.conditions.length > 0) {
        set((s2) => ({ view: { ...s2.view, filter: v.suspendedFilter, suspendedFilter: undefined } }));
        return "restored";
      }
      // ⚠ Reported rather than silent (invariant 8): with nothing to toggle the
      // caller can tell "no filter here" from "the call did nothing".
      return "nothing";
    },

    setCompareBaseline: (baselineId) =>
      set((s) => ({
        view: {
          ...s.view,
          compareBaselineId: baselineId,
          ...(s.view.secondaryBaselineId && s.view.secondaryBaselineId === baselineId
            ? { secondaryBaselineId: null }
            : {}),
        },
      })),

    setSecondaryBaseline: (baselineId) =>
      set((s) => ({ view: { ...s.view, secondaryBaselineId: baselineId } })),

    setShowGanttBadges: (show) =>
      set((s) => ({ view: { ...s.view, showGanttBadges: show } })),

    setCompareScenario: (scenarioId) =>
      set((s) => ({ view: { ...s.view, compareScenarioId: scenarioId } })),

    setFilter: (filter) =>
      set((s) => ({
        view: {
          ...s.view,
          // An empty condition list is not a filter — keeping one would leave the
          // toolbar claiming the sheet is filtered while every row shows.
          filter: filter && filter.conditions.length > 0 ? filter : undefined,
          /**
           * ⚠⚠ **Setting a filter always drops a SUSPENDED one**, and clearing
           * one especially. Otherwise §3.4's "show every row again" would leave
           * a ghost that `Mod+Shift+L` restores — a filter the person had
           * cleared coming back from nowhere.
           *
           * ⚠ Here rather than in `view.clearFilter` so BOTH doors get it: the
           * action and `ViewsPanel`'s own Clear button both go through this
           * setter, and a rule enforced at one door is this codebase's most
           * frequent defect.
           */
          suspendedFilter: undefined,
        },
      })),

    /**
     * Replace the grouping levels — §3.4's "group by one or more columns".
     *
     * ⚠⚠ **Whole list in, whole list out.** An `addLevel`/`removeLevel` pair
     * would put the ORDER of the levels — which is the entire semantics of
     * multi-level grouping — in two places at once, and the panel that reorders
     * them would be the copy that drifts.
     *
     * ⚠ **Ungroupable columns are dropped, not refused.** §3.4 allows four
     * column types and `isGroupable` is the one authority; a level naming a text
     * column would make one group per row, which is a list with extra lines.
     * ▶ Refusing the whole call instead would make an agent's "group by trade and
     * notes" do nothing at all, with the good half discarded for the bad.
     *
     * ⚠ And duplicates are dropped: grouping by Trade inside Trade makes a level
     * where every group holds exactly one group.
     */
    setGroupBy: (columnIds) =>
      set((s) => {
        const seen = new Set<string>();
        const levels: ColumnId[] = [];
        for (const id of columnIds ?? []) {
          const column = s.sheet.columns.find((c) => c.id === id);
          if (!column || !isGroupable(column) || seen.has(id)) continue;
          seen.add(id);
          levels.push(id);
        }
        /*
         * ⚠ Folded groups are dropped with the levels. `collapsedGroups` holds
         * COMPOSITE keys built from the old levels; kept across a regroup they
         * match nothing, and the one case where they DO match — regrouping back
         * to the same columns — restores a fold the author cannot see the cause
         * of. Same reason a saved view does not carry it.
         */
        return { view: { ...s.view, groupBy: levels, collapsedGroups: new Set<string>() } };
      }),

    setCollapsed: (collapsed) => set((s) => ({ view: { ...s.view, collapsed } })),

    toggleGroupCollapsed: (key) =>
      set((s) => {
        // ⚠ A NEW Set every time. Mutating in place leaves the reference equal,
        // and zustand's selectors compare by identity — the row model would not
        // rebuild and the group would appear not to collapse at all.
        const next = new Set(s.view.collapsedGroups);
        if (!next.delete(key)) next.add(key);
        return { view: { ...s.view, collapsedGroups: next } };
      }),

    setLinkMode: (linkMode) => set((s) => ({ view: { ...s.view, linkMode } })),
    setCriticalOnly: (criticalOnly) => set((s) => ({ view: { ...s.view, criticalOnly } })),
    setHighlightCritical: (highlightCritical) => set((s) => ({ view: { ...s.view, highlightCritical } })),
    setTrace: (trace) => set((s) => ({ view: { ...s.view, trace } })),
    setTimescale: (timescale) => set((s) => ({ view: { ...s.view, timescale } })),
    setUnderlays: (underlays) => set((s) => ({ view: { ...s.view, underlays } })),
    setBoardWipLimit: (columnId, laneKey, limit) =>
      set((s) => {
        const prevCol = s.view.boardWipLimits[columnId] ?? {};
        const nextLimits = { ...s.view.boardWipLimits };
        if (limit === null || !Number.isFinite(limit) || limit <= 0) {
          if (!(laneKey in prevCol)) return s;
          const nextCol = { ...prevCol };
          delete nextCol[laneKey];
          if (Object.keys(nextCol).length === 0) {
            delete nextLimits[columnId];
          } else {
            nextLimits[columnId] = nextCol;
          }
        } else {
          const rounded = Math.max(1, Math.round(limit));
          nextLimits[columnId] = { ...prevCol, [laneKey]: rounded };
        }
        return { view: { ...s.view, boardWipLimits: nextLimits } };
      }),
    setBoardFieldColumnIds: (columnIds) =>
      set((s) => ({
        view: {
          ...s.view,
          boardFieldColumnIds: [...new Set(columnIds.filter((id) => typeof id === "string" && id.trim() !== ""))],
        },
      })),

    setRowHeight: (px) =>
      set((s) => ({ view: { ...s.view, rowHeight: clampRowHeight(px) } })),

    // ⚠ `null` passes through rather than clamping to the default number: the
    // field's null means "the default", and storing 0.45 instead would make a
    // view that never touched the divider indistinguishable from one deliberately
    // saved at 0.45 — and `applyView`'s `?? null` reads the difference.
    setSplitRatio: (ratio) =>
      set((s) => ({ view: { ...s.view, splitRatio: ratio === null ? null : clampSplitRatio(ratio) } })),

    setLookAheadSettings: (patch) => {
      const current = LookaheadSettingsSchema.parse(get().sheet.lookAhead ?? {});
      // ⚠ Parsed WHOLE, so a bad field throws here and nothing is half-written.
      const next = LookaheadSettingsSchema.parse({ ...current, ...patch });
      if (JSON.stringify(next) !== JSON.stringify(current)) {
        set((s) => ({ sheet: { ...s.sheet, lookAhead: next }, dirty: true }));
      }
      return next;
    },

    stepLookAhead: (weeks, absolute) => {
      const v = get().view.lookAhead;
      // ⚠ Bounded at a year either way: past that it is not a look-AHEAD, and a runaway button
      // press should not walk the window off the end of the programme into nowhere.
      const raw = Math.trunc(absolute ? weeks : v.offsetWeeks + weeks);
      const offsetWeeks = Math.max(-52, Math.min(52, raw));
      set((s) => ({ view: { ...s.view, lookAhead: { ...s.view.lookAhead, offsetWeeks } } }));
      return offsetWeeks;
    },

    showLookAhead: (showing) =>
      set((s) => ({
        view: {
          ...s.view,
          // ⚠ Already showing: keep what the FIRST show put aside. Switching Gantt → Calendar
          // must still exit to the view from before either, not to the Gantt look-ahead.
          lookAhead: { ...s.view.lookAhead, showing: s.view.lookAhead.showing ? { ...showing, restoreDock: s.view.lookAhead.showing.restoreDock, restoreSplit: s.view.lookAhead.showing.restoreSplit } : showing },
        },
      })),

    exitLookAhead: () => {
      const was = get().view.lookAhead.showing;
      if (!was) return null;
      set((s) => ({
        view: {
          ...s.view,
          lookAhead: { ...s.view.lookAhead, showing: null },
          // ⚠ The divider back where it was, when the look-ahead had to open the timeline.
          ...(was.restoreSplit !== null ? { splitRatio: was.restoreSplit } : {}),
        },
      }));
      return was;
    },

    setBarLabelSlot: (slot, columnId) =>
      set((s) => ({ view: { ...s.view, barLabels: { ...s.view.barLabels, [slot]: columnId } } })),

    setSort: (sort) => set((s) => ({ view: { ...s.view, sort } })),

    toggleSort: (columnId, additive = false) =>
      set((s) => {
        // asc → desc → off. Sorting is a VIEW property (§3.4): the sheet's own row
        // order is never touched, so clearing restores it exactly.
        if (additive && s.view.sort.length > 0) {
          const idx = s.view.sort.findIndex((entry) => entry.columnId === columnId);
          if (idx < 0) {
            return { view: { ...s.view, sort: [...s.view.sort, { columnId, dir: "asc" }] } };
          }
          const existing = s.view.sort[idx]!;
          if (existing.dir === "asc") {
            return {
              view: {
                ...s.view,
                sort: s.view.sort.map((entry, i) => (i === idx ? { ...entry, dir: "desc" } : entry)),
              },
            };
          }
          return {
            view: {
              ...s.view,
              sort: s.view.sort.filter((_, i) => i !== idx),
            },
          };
        }
        const current = s.view.sort[0];
        if (!current || current.columnId !== columnId) {
          return { view: { ...s.view, sort: [{ columnId, dir: "asc" }] } };
        }
        if (current.dir === "asc") {
          return { view: { ...s.view, sort: [{ columnId, dir: "desc" }] } };
        }
        return { view: { ...s.view, sort: [] } };
      }),
  };
}
