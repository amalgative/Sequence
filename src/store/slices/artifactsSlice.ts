import { type SheetState } from "../sheetTypes";
import { UNDO_LIMIT, gated } from "../sheetHelpers";
import { trimRuns } from "../../model/automation";
import { newId, SheetSummaryFieldSchema, SheetSummaryScenarioSchema, type Sheet } from "../../model";
import { applySummaryScenarioToSheet, captureSummaryScenarioValues } from "../../engine/summaryScenarios";
import { hiddenByView } from "../../model/columnPlacement";
import { captureBaseline, type Baseline, type BaselineRowInput } from "../../model/baseline";
import { costOfFor } from "../../engine/cost";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useBoardViewStore } from "../../state/boardViewStore";
import { useCalendarViewStore } from "../../state/calendarViewStore";
import { boardChoiceFromView, boardSettingsToSave, calendarPersonFromView, calendarSettingsToSave } from "../../state/savedViewSettings";
import { planCreateRecurring, planEditRecurrence, planStopRecurrence } from "../../model/recurrence";
import { ViewSchema, type View } from "../../model/view";
import { timelineGetZoom, timelineSetZoom } from "../../model/timelineSurface";
import { FormatRuleSchema } from "../../model/formatting";
import { applyRuleSet as addRuleSet } from "../../model/ruleSet";
import { PeriodBandSchema } from "../../model/periodBand";

let batchDepth = 0;

export type SheetSet = (partial: SheetState | Partial<SheetState> | ((s: SheetState) => SheetState | Partial<SheetState>), replace?: false) => void;
export type SheetGet = () => SheetState;
export type SheetCommit = (mutate: (sheet: Sheet) => Sheet) => void;

type ArtifactsSlice = Pick<
  SheetState,
  | "addPeriodBand"
  | "updatePeriodBand"
  | "deletePeriodBand"
  | "addRule"
  | "applyRuleSet"
  | "updateRule"
  | "moveRule"
  | "reorderRule"
  | "deleteRule"
  | "duplicateRule"
  | "saveView"
  | "updateView"
  | "renameView"
  | "applyView"
  | "setColumnHidden"
  | "duplicateView"
  | "importViews"
  | "deleteView"
  | "saveReport"
  | "saveDashboard"
  | "savePack"
  | "deletePack"
  | "saveAutomation"
  | "deleteAutomation"
  | "moveAutomation"
  | "recordAutomationRuns"
  | "setRowsLocked"
  | "runAsOneStep"
  | "addSnapshot"
  | "setSavedSearches"
  | "deleteSnapshot"
  | "deleteDashboard"
  | "saveMilestoneMap"
  | "deleteMilestoneMap"
  | "addMedia"
  | "removeMedia"
  | "updateMediaPlacement"
  | "attachRowFile"
  | "removeRowAttachment"
  | "upsertSummaryField"
  | "deleteSummaryField"
  | "saveSummaryScenario"
  | "applySummaryScenario"
  | "deleteSummaryScenario"
  | "renameRowAttachment"
  | "deleteReport"
  | "setDefaultView"
  | "takeBaseline"
  | "setPrimaryBaseline"
  | "setProjectCalendar"
  | "setCalendars"
  | "setResourceCalendar"
  | "createRecurring"
  | "editRecurrence"
  | "stopRecurrence"
  | "setHourPrecision"
  | "setAutoCalculate"
  | "recalculate"
  | "setCriticalThreshold"
  | "setDefaultSchedulingMode"
  | "setEacFormula"
  | "setBaseCurrency"
  | "setExchangeRate"
  | "removeExchangeRate"
  | "deleteBaseline"
>;

export function createArtifactsSlice(set: SheetSet, get: SheetGet, commit: SheetCommit): ArtifactsSlice {
  return {
    addPeriodBand: (band) =>
      commit((s2) => ({
        ...s2,
        periodBands: [
          ...s2.periodBands,
          PeriodBandSchema.parse({
            ...band,
            label: band.label ?? `Phase ${s2.periodBands.length + 1}`,
          }),
        ],
      })),

    updatePeriodBand: (index, patch) =>
      commit((s2) => ({
        ...s2,
        periodBands: s2.periodBands.map((b, i) => (i === index ? { ...b, ...patch } : b)),
      })),

    deletePeriodBand: (index) =>
      commit((s2) => ({
        ...s2,
        periodBands: s2.periodBands.filter((_, i) => i !== index),
      })),

    addRule: () => {
      const id = newId("rule");
      commit((s2) => ({
        ...s2,
        formatRules: [
          ...s2.formatRules,
          FormatRuleSchema.parse({ id, name: `Rule ${s2.formatRules.length + 1}` }),
        ],
      }));
      return id;
    },

    /**
     * §3.8 — apply a named standard, which **adds** rather than replaces.
     *
     * ⚠ ONE undo step for the whole set, like `setCells` (§2.2). Applying an
     * eight-rule standard and then pressing undo eight times to get back is not
     * an undo of the thing the user did.
     */
    applyRuleSet: (ruleSet) => {
      commit((s2) => ({ ...s2, formatRules: addRuleSet(s2.formatRules, ruleSet) }));
      return ruleSet.rules.length;
    },

    updateRule: (ruleId, patch) =>
      commit((s2) => ({
        ...s2,
        formatRules: s2.formatRules.map((r) => (r.id === ruleId ? { ...r, ...patch } : r)),
      })),

    moveRule: (ruleId, direction) =>
      commit((s2) => {
        const i = s2.formatRules.findIndex((r) => r.id === ruleId);
        const j = i + direction;
        if (i < 0 || j < 0 || j >= s2.formatRules.length) return s2;
        const next = [...s2.formatRules];
        [next[i], next[j]] = [next[j], next[i]];
        return { ...s2, formatRules: next };
      }),

    reorderRule: (ruleId, toIndex) =>
      commit((s2) => {
        const from = s2.formatRules.findIndex((r) => r.id === ruleId);
        const target = Math.max(0, Math.min(s2.formatRules.length - 1, toIndex));
        if (from < 0 || from === target) return s2;
        const next = [...s2.formatRules];
        const [moved] = next.splice(from, 1);
        next.splice(target, 0, moved!);
        return { ...s2, formatRules: next };
      }),

    deleteRule: (ruleId) =>
      commit((s2) => ({ ...s2, formatRules: s2.formatRules.filter((r) => r.id !== ruleId) })),

    /**
     * §3.8's duplicate.
     *
     * ⚠ The copy lands DIRECTLY BELOW its original, not at the end. Order is
     * the semantics (§3.5 resolves first-match-per-property), so a duplicate
     * appended to the bottom would be shadowed by the rule it was copied from —
     * the feature would appear to do nothing, which is the worst way for it to
     * be wrong.
     *
     * ⚠ And it is DISABLED on arrival. Two identical enabled rules change
     * nothing about the sheet and are indistinguishable on screen; a duplicate
     * is the start of an edit, so it waits.
     */
    duplicateRule: (ruleId) => {
      const from = get().sheet.formatRules.find((r) => r.id === ruleId);
      if (!from) return null;
      const id = newId("rule");
      commit((s2) => {
        const i = s2.formatRules.findIndex((r) => r.id === ruleId);
        if (i < 0) return s2;
        const copy = { ...structuredClone(from), id, name: `${from.name} (copy)`, enabled: false };
        const next = [...s2.formatRules];
        next.splice(i + 1, 0, copy);
        return { ...s2, formatRules: next };
      });
      return id;
    },

    saveView: (name, opts) => {
      const { view, sheet } = get();
      const id = newId("view");
      const zoom = timelineGetZoom();
      commit((s2) => ({
        ...s2,
        views: [
          ...s2.views,
          ViewSchema.parse({
            id,
            name,
            type: "gantt",
            sheetId: sheet.id,
            description: opts?.description ?? "",
            owner: opts?.owner ?? "",
            shared: opts?.shared ?? false,
            search: view.search,
            sort: view.sort,
            flatten: view.flatten,
            frozenColumnCount: view.frozenColumnCount,
            filter: view.filter,
            groupBy: view.groupBy,
            linkMode: view.linkMode,
            criticalOnly: view.criticalOnly,
            highlightCritical: view.highlightCritical,
            timescale: view.timescale,
            barLabels: view.barLabels,
            rowHeight: view.rowHeight,
            splitRatio: view.splitRatio,
            ...(zoom !== null ? { zoomPxPerDay: zoom } : {}),
            underlays: view.underlays,
            boardWipLimits: view.boardWipLimits,
            boardFieldColumnIds: view.boardFieldColumnIds,
            columnIds: s2.columns.filter((c) => !c.hidden).map((c) => c.id),
            board: boardSettingsToSave(s2, useBoardViewStore.getState()),
            calendar: calendarSettingsToSave(useCalendarViewStore.getState().person),
          }),
        ],
      }));
      set((s) => ({ view: { ...s.view, activeViewId: id } }));
      return id;
    },

    updateView: (viewId) => {
      const { view, sheet } = get();
      const existing = sheet.views.find((v) => v.id === viewId);
      if (!existing) return false;
      const zoom = timelineGetZoom();
      commit((s2) => ({
        ...s2,
        views: s2.views.map((v) =>
          v.id === viewId
            ? ViewSchema.parse({
                ...v,
                search: view.search,
                sort: view.sort,
                flatten: view.flatten,
                frozenColumnCount: view.frozenColumnCount,
                filter: view.filter,
                groupBy: view.groupBy,
                linkMode: view.linkMode,
                criticalOnly: view.criticalOnly,
                highlightCritical: view.highlightCritical,
                timescale: view.timescale,
                barLabels: view.barLabels,
                rowHeight: view.rowHeight,
                splitRatio: view.splitRatio,
                zoomPxPerDay: zoom ?? undefined,
                underlays: view.underlays,
                boardWipLimits: view.boardWipLimits,
                boardFieldColumnIds: view.boardFieldColumnIds,
                columnIds: s2.columns.filter((c) => !c.hidden).map((c) => c.id),
                board: boardSettingsToSave(s2, useBoardViewStore.getState()),
                calendar: calendarSettingsToSave(useCalendarViewStore.getState().person),
              })
            : v,
        ),
      }));
      set((s) => ({ view: { ...s.view, activeViewId: viewId } }));
      return true;
    },

    applyView: (viewId) => {
      const v = get().sheet.views.find((x) => x.id === viewId);
      if (!v) return;
      // Applying a view changes only how the sheet is LOOKED at. It is not a
      // commit and never enters the undo stack — undoing a filter change would
      // put a data edit and a glance at the same sheet on the same stack.
      set((s) => ({
        view: {
          activeViewId: v.id,
          search: v.search,
          sort: v.sort,
          flatten: v.flatten,
          frozenColumnCount: v.frozenColumnCount,
          filter: v.filter,
          groupBy: v.groupBy,
          linkMode: v.linkMode,
          // ⚠ `?? false` — a view saved before these existed showed every row, unmuted.
          criticalOnly: v.criticalOnly ?? false,
          highlightCritical: v.highlightCritical ?? false,
          // ⚠ Carried, like the look-ahead below: a mode over the view, not part of it.
          trace: s.view.trace,
          // ⚠ `?? null` — a view saved before this existed has no tier pair,
          // and null is AUTO, which is exactly what it was showing.
          timescale: v.timescale ?? null,
          barLabels: v.barLabels,
          rowHeight: v.rowHeight,
          // ⚠ `?? null` for `timescale`'s reason: a view saved before this was
          // read has no ratio, and null means the default — which is what it was
          // showing. ⚠ Do NOT write `v.splitRatio || null`: 0 is a legitimate
          // saved value (§6.2's timeline-only extreme) and `||` would discard it.
          splitRatio: v.splitRatio ?? null,
          underlays: v.underlays ?? [],
          boardWipLimits: v.boardWipLimits ?? {},
          boardFieldColumnIds: v.boardFieldColumnIds ?? [],
          // ⚠ Collapse is carried across, not restored from the view. Which
          // phases you have folded shut is where you are in the sheet, not what
          // the view says about it — and a view saved by someone else snapping
          // your rows open is the kind of thing that makes saved views feel
          // unsafe to apply.
          collapsed: s.view.collapsed,
          // ⚠ Same reasoning as `collapsed` above: which groups you have folded
          // is where you are in the sheet, not what the view says about it.
          collapsedGroups: s.view.collapsedGroups,
          // ⚠ And the look-ahead mode: it is a mode OVER the view, so applying a view underneath it
          // changes what Exit returns to, never whether you are still in it.
          lookAhead: s.view.lookAhead,
        },
      }));

      // §6.3 / §6.4 — the board's axes and the calendar's person.
      const sheetNow = get().sheet;
      const board = useBoardViewStore.getState();
      const nextBoard = boardChoiceFromView(sheetNow, v.board, {
        lanesBy: board.lanesBy,
        swimlanesBy: board.swimlanesBy,
        hideDates: board.hideDates,
        mode: board.mode,
        cardWidth: board.cardWidth,
        cardHeights: board.cardHeights,
        showCovers: board.showCovers,
      });
      useBoardViewStore.setState({
        lanesBy: nextBoard.lanesBy,
        swimlanesBy: nextBoard.swimlanesBy,
        ...(nextBoard.hideDates !== undefined ? { hideDates: nextBoard.hideDates } : {}),
        ...(nextBoard.mode !== undefined ? { mode: nextBoard.mode } : {}),
        ...(nextBoard.cardWidth !== undefined ? { cardWidth: nextBoard.cardWidth } : {}),
        ...(nextBoard.cardHeights !== undefined ? { cardHeights: nextBoard.cardHeights } : {}),
        ...(nextBoard.showCovers !== undefined ? { showCovers: nextBoard.showCovers } : {}),
      });
      const calendar = useCalendarViewStore.getState();
      calendar.setPerson(calendarPersonFromView(sheetNow, useResourcePoolStore.getState().pool, v.calendar, calendar.person));
      if (typeof v.zoomPxPerDay === "number" && Number.isFinite(v.zoomPxPerDay)) {
        timelineSetZoom(v.zoomPxPerDay);
      }

      // ⚠ Column visibility DOES live on the sheet, so restoring it is a commit
      // — it is the one part of a view that is not purely a way of looking.
      // Skipped when the view records no selection, so an older view (or one
      // meaning "every column") does not blank the sheet.
      if (v.columnIds.length > 0) {
        const wanted = new Set(v.columnIds);
        // ⚠ `hiddenByView` keeps the FIRST column (each row's name) showing whatever the view says —
        // the rule the header menu, the Views panel and `view.columnVisible` already apply.
        const cols = get().sheet.columns;
        const changes = cols.some((c) => Boolean(c.hidden) !== hiddenByView(cols, wanted, c.id));
        if (changes) {
          commit((s2) => ({
            ...s2,
            columns: s2.columns.map((c) => ({ ...c, hidden: hiddenByView(s2.columns, wanted, c.id) })),
          }));
        }
      }
    },

    setColumnHidden: (columnId, hidden) => {
      commit((s2) => ({
        ...s2,
        columns: s2.columns.map((c) => (c.id === columnId ? { ...c, hidden } : c)),
      }));
    },

    duplicateView: (viewId, name) => {
      const from = get().sheet.views.find((x) => x.id === viewId);
      if (!from) return null;
      const id = newId("view");
      commit((s2) => ({ ...s2, views: [...s2.views, { ...from, id, name }] }));
      return id;
    },

    renameView: (viewId, name) => {
      const nextName = name.trim();
      if (!nextName) return false;
      const from = get().sheet.views.find((x) => x.id === viewId);
      if (!from) return false;
      commit((s2) => ({
        ...s2,
        views: s2.views.map((v) => (v.id === viewId ? { ...v, name: nextName } : v)),
      }));
      return true;
    },

    importViews: (views) => {
      if (views.length === 0) return 0;
      commit((s2) => {
        const stamped: View[] = views.map((v) =>
          ViewSchema.parse({
            ...v,
            id: newId("view"),
            sheetId: s2.id,
          }),
        );
        return { ...s2, views: [...s2.views, ...stamped] };
      });
      return views.length;
    },

    deleteView: (viewId) => {
      commit((s2) => ({
        ...s2,
        views: s2.views.filter((v) => v.id !== viewId),
        // A default pointing at a deleted view is a dangling reference that
        // would silently do nothing on the next open.
        defaultViewId: s2.defaultViewId === viewId ? null : s2.defaultViewId,
      }));
      if (get().view.activeViewId === viewId) {
        set((s) => ({ view: { ...s.view, activeViewId: null } }));
      }
    },

    saveReport: (report) => {
      commit((s2) => {
        const others = (s2.reports ?? []).filter((r) => r.id !== report.id);
        const at = (s2.reports ?? []).findIndex((r) => r.id === report.id);
        const reports = at === -1 ? [...others, report] : [...others.slice(0, at), report, ...others.slice(at)];
        return { ...s2, reports };
      });
    },

    saveDashboard: (dashboard) => {
      commit((s2) => {
        const list = s2.dashboards ?? [];
        const at = list.findIndex((d) => d.id === dashboard.id);
        const dashboards = at === -1 ? [...list, dashboard] : list.map((d, i) => (i === at ? dashboard : d));
        return { ...s2, dashboards };
      });
    },

    savePack: (pack) => {
      commit((s2) => {
        const list = s2.packs ?? [];
        const at = list.findIndex((x) => x.id === pack.id);
        return { ...s2, packs: at === -1 ? [...list, pack] : list.map((x, i) => (i === at ? pack : x)) };
      });
    },

    deletePack: (packId) => {
      commit((s2) => ({ ...s2, packs: (s2.packs ?? []).filter((x) => x.id !== packId) }));
    },

    saveAutomation: (rule) => {
      commit((s2) => {
        const list = s2.automations ?? [];
        const at = list.findIndex((x) => x.id === rule.id);
        return { ...s2, automations: at === -1 ? [...list, rule] : list.map((x, i) => (i === at ? rule : x)) };
      });
    },

    deleteAutomation: (ruleId) => {
      commit((s2) => ({ ...s2, automations: (s2.automations ?? []).filter((x) => x.id !== ruleId) }));
    },

    moveAutomation: (ruleId, toIndex) => {
      commit((s2) => {
        const list = [...(s2.automations ?? [])];
        const from = list.findIndex((x) => x.id === ruleId);
        const to = Math.max(0, Math.min(list.length - 1, toIndex));
        if (from === -1 || from === to) return s2;
        const [rule] = list.splice(from, 1);
        list.splice(to, 0, rule!);
        return { ...s2, automations: list };
      });
    },

    recordAutomationRuns: (runs) => {
      if (runs.length === 0) return;
      set((s) => ({ sheet: { ...s.sheet, automationRuns: trimRuns([...(s.sheet.automationRuns ?? []), ...runs]) }, dirty: true }));
    },

    setRowsLocked: (rowIds, locked) => {
      commit((s2) => {
        const current = new Set(s2.lockedRows ?? []);
        const known = new Set(s2.rows.map((r) => r.id as string));
        let changed = false;
        for (const id of rowIds) {
          if (!known.has(id)) continue;
          if (locked && !current.has(id)) (current.add(id), (changed = true));
          if (!locked && current.delete(id)) changed = true;
        }
        return changed ? { ...s2, lockedRows: [...current] } : s2;
      });
    },

    runAsOneStep: (fn) => {
      if (batchDepth > 0) return fn();
      const { sheet: start, past } = get();
      batchDepth++;
      try {
        fn();
      } finally {
        batchDepth--;
        // ⚠ Every commit inside pushed its own entry; the step is the stack as it was, plus the START.
        if (get().sheet !== start) set({ past: [...past, start].slice(-UNDO_LIMIT), future: [] });
      }
    },

    addSnapshot: (snapshot) => {
      commit((s2) => ({ ...s2, snapshots: [...(s2.snapshots ?? []), snapshot] }));
    },

    setSavedSearches: (searches) => {
      commit((s2) => ({ ...s2, savedSearches: searches }));
    },

    deleteSnapshot: (snapshotId) => {
      commit((s2) => ({ ...s2, snapshots: (s2.snapshots ?? []).filter((x) => x.id !== snapshotId) }));
    },

    deleteDashboard: (dashboardId) => {
      commit((s2) => ({ ...s2, dashboards: (s2.dashboards ?? []).filter((d) => d.id !== dashboardId) }));
    },

    saveMilestoneMap: (map) => {
      commit((s2) => {
        const list = s2.milestoneMaps ?? [];
        const at = list.findIndex((m) => m.id === map.id);
        return { ...s2, milestoneMaps: at === -1 ? [...list, map] : list.map((m, i) => (i === at ? map : m)) };
      });
    },

    deleteMilestoneMap: (mapId) => {
      commit((s2) => ({ ...s2, milestoneMaps: (s2.milestoneMaps ?? []).filter((m) => m.id !== mapId) }));
    },

    addMedia: (media) => {
      commit((s2) => ({ ...s2, media: [...(s2.media ?? []), media] }));
    },

    removeMedia: (mediaId) => {
      commit((s2) => ({ ...s2, media: (s2.media ?? []).filter((m) => m.id !== mediaId) }));
    },

    updateMediaPlacement: (mediaId, patch) => {
      commit((s2) => ({
        ...s2,
        media: (s2.media ?? []).map((m) => {
          if (m.id !== mediaId) return m;
          const next = { ...m };
          if (patch.ganttOffsetX === null) delete next.ganttOffsetX;
          else if (patch.ganttOffsetX !== undefined) next.ganttOffsetX = Math.round(patch.ganttOffsetX);
          if (patch.ganttOffsetY === null) delete next.ganttOffsetY;
          else if (patch.ganttOffsetY !== undefined) next.ganttOffsetY = Math.round(patch.ganttOffsetY);
          if (patch.ganttHeight === null) delete next.ganttHeight;
          else if (patch.ganttHeight !== undefined && patch.ganttHeight > 0) next.ganttHeight = Math.round(patch.ganttHeight);
          return next;
        }),
      }));
    },

    attachRowFile: (attachment) => {
      commit((s2) => ({ ...s2, attachments: [...(s2.attachments ?? []), attachment] }));
    },

    removeRowAttachment: (attachmentId) => {
      commit((s2) => ({
        ...s2,
        attachments: (s2.attachments ?? []).filter((a) => a.id !== attachmentId),
      }));
    },

    renameRowAttachment: (attachmentId, name) => {
      const nextName = name.trim();
      if (!nextName) return;
      commit((s2) => ({
        ...s2,
        attachments: (s2.attachments ?? []).map((a) => (a.id === attachmentId ? { ...a, name: nextName } : a)),
      }));
    },

    deleteReport: (reportId) => {
      commit((s2) => ({ ...s2, reports: (s2.reports ?? []).filter((r) => r.id !== reportId) }));
    },

    setDefaultView: (viewId) => {
      commit((s2) => ({
        ...s2,
        defaultViewId: viewId && s2.views.some((v) => v.id === viewId) ? viewId : null,
      }));
    },

    takeBaseline: (name, takenAt, takenBy, rowIds) => {
      const { derived, scenarioEdit } = get();
      if (!derived || scenarioEdit) return;
      commit((sheet) => {
        const targets = rowIds ?? sheet.rows.map((r) => r.id);
        const rows: Record<string, BaselineRowInput> = {};
        /**
         * §5.1's **Baseline Cost**, captured with the rest.
         *
         * ⚠⚠ `null` when costing is off, NOT 0 — the distinction §8.5's PV turns
         * on. A baseline that recorded 0 for an uncosted programme would make
         * every later cost read as a variance of the entire budget, rather than
         * as "we never said what this was meant to cost".
         */
        const costOf = costOfFor(sheet, derived, useResourcePoolStore.getState().pool);
        for (const id of targets) {
          const r = derived.tasks.get(id);
          if (!r) continue;
          rows[id] = {
            start: r.start,
            finish: r.finish,
            durationDays: Math.round(
              (Date.parse(`${r.finish}T00:00:00Z`) - Date.parse(`${r.start}T00:00:00Z`)) /
                86_400_000,
            ) + 1,
            cost: costOf(String(id)),
          };
        }
        const baseline: Baseline = captureBaseline({
          id: `bsl_${crypto.randomUUID().replace(/-/g, "").slice(0, 18)}`,
          name,
          takenAt,
          takenBy,
          rows,
          partial: targets.length < sheet.rows.length,
        });
        // Append-only. An existing baseline is never touched — re-baselining
        // supersedes, it does not overwrite (§5.1).
        return {
          ...sheet,
          baselines: [...sheet.baselines, baseline],
          // The first baseline becomes primary; later ones do not steal it,
          // because changing what every variance column compares against is a
          // decision, not a side effect of taking a snapshot.
          schedule: {
            ...sheet.schedule,
            primaryBaselineId: sheet.schedule.primaryBaselineId ?? baseline.id,
          },
        };
      });
    },

    setPrimaryBaseline: (baselineId) =>
      commit((sheet) => ({ ...sheet, schedule: { ...sheet.schedule, primaryBaselineId: baselineId } })),

    /**
     * ⚠ NEGATIVE is meaningful and must not be clamped away. §4.3: "negative
     * float is permitted, displayed, and never clamped — negative float is
     * information, and hiding it is how programmes lie." A threshold of `-5`
     * asks for "critical means already five days late", which is a real way to
     * run a recovery programme; a `Math.max(0, …)` here would refuse it
     * silently.
     *
     * ⚠ Non-finite IS refused, because `Total Float ≤ NaN` is false for every
     * row and the whole programme would quietly stop being critical.
     */
    setProjectCalendar: (calendar) =>
      commit((sheet) => ({ ...sheet, schedule: { ...sheet.schedule, projectCalendar: calendar } })),

    /**
     * ⚠ Through `commit` like `setProjectCalendar` beside it, so defining a
     * calendar joins the undo stack and re-plans in the same step — a row that
     * already names the calendar starts working to it immediately rather than
     * on the next unrelated edit.
     */
    setCalendars: (calendars) =>
      commit((sheet) => ({ ...sheet, schedule: { ...sheet.schedule, calendars } })),

    setResourceCalendar: (resourceId, calendar) =>
      commit((sheet) => {
        if (calendar === null) {
          if (!(resourceId in sheet.resourceCalendars)) return sheet;
          const rest = { ...sheet.resourceCalendars };
          delete rest[resourceId];
          return { ...sheet, resourceCalendars: rest };
        }
        return { ...sheet, resourceCalendars: { ...sheet.resourceCalendars, [resourceId]: calendar } };
      }),

    createRecurring: (input) => {
      const plan = planCreateRecurring(get().sheet, input);
      if ("error" in plan) return plan;
      commit(() => plan.sheet);
      const collapsed = new Set(get().view.collapsed);
      collapsed.add(plan.summaryId);
      const columnId = get().sheet.columns[0]?.id ?? null;
      set((s) => ({
        view: { ...s.view, collapsed },
        selection: { rowId: plan.summaryId, columnId, anchorRowId: plan.summaryId, anchorColumnId: columnId },
        editing: false,
      }));
      return plan;
    },

    editRecurrence: (summaryId, pattern) => {
      const plan = planEditRecurrence(get().sheet, summaryId, pattern);
      if ("error" in plan) return plan;
      if (plan.sheet !== get().sheet) commit(() => plan.sheet);
      return plan;
    },

    stopRecurrence: (summaryId) => {
      const before = get().sheet;
      const next = planStopRecurrence(before, summaryId);
      if (next === before) return false;
      commit(() => next);
      return true;
    },

    /**
     * ⚠ Through `commit` like every other per-sheet setting, so it joins the
     * undo stack and `gated` re-plans against the NEW value — switching to hour
     * precision reschedules in the same step rather than leaving day-grained
     * dates on screen under a setting that says otherwise.
     */
    setHourPrecision: (on) =>
      commit((sheet) => ({ ...sheet, schedule: { ...sheet.schedule, hourPrecision: on } })),

    setAutoCalculate: (on) => {
      /**
       * ⚠ Through `commit`, so it joins the undo stack and persists like any
       * other per-sheet setting — and so `gated` sees the NEW value: switching
       * to automatic recomputes in the same step rather than leaving the stale
       * result showing under a mode that says it is current.
       */
      commit((sheet) => ({ ...sheet, schedule: { ...sheet.schedule, autoCalculate: on } }));
      /**
       * ⚠⚠ **No explicit recalculate, and the line that was here was DEAD.**
       * `commit` runs `gated` against the sheet it just produced, so with `on`
       * true the gate recomputes in that same step — I wrote
       * `if (on) get().recalculate()` after it and breaking it changed nothing,
       * which is how it was found. A redundant call that looks load-bearing is
       * the next reader's wasted hour.
       */
    },

    recalculate: () => {
      /**
       * ⚠ NOT through `commit`: recalculating is not an edit. It changes no
       * row, so it must not enter the undo stack, must not mark the file dirty,
       * and must not be replicated to a peer — every client computes its own
       * dates from the same rows (`plan.md` A5).
       */
      const { sheet, sheets } = get();
      /**
       * ⚠⚠ **This set the two fields BY HAND and would have forgotten the third.**
       * `gated`'s own docblock says it returns its values together *"so a site
       * cannot take one and forget the other"* — and this site was already
       * outside it, so adding `blockedByCycles` to the state would have left
       * **Recalculate as the one route that clears a cycle warning without
       * clearing the cycle.** Press it on a circular programme and the banner
       * would vanish while the logic stayed broken.
       *
       * ⚠ Routed through `gated` instead of adding a third field here, so the
       * next field added cannot reintroduce this. **`previous` is `null`
       * deliberately**: Recalculate is an explicit request for the truth about
       * the rows as they stand, so it must NOT retain last-valid dates — that is
       * §4.4's behaviour for an incidental edit, not for someone asking.
       */
      set(gated(sheet, null, sheets));
    },

    setCriticalThreshold: (days) =>
      commit((sheet) =>
        Number.isFinite(days)
          ? { ...sheet, schedule: { ...sheet.schedule, criticalThresholdDays: days } }
          : sheet,
      ),

    /**
     * ⚠ **No validity gate here, deliberately, and it is NOT the dormant-guard
     * shape.** `setCriticalThreshold` guards `Number.isFinite` because a number
     * has out-of-band values; `SchedulingMode` is a two-member union that
     * TypeScript closes at the boundary and `z.enum` closes at the action. A
     * third check here would be the fourth dormant guard of 2026-08-20 — one
     * that cannot fire because the layer outside it already refused.
     */
    setDefaultSchedulingMode: (mode) =>
      commit((sheet) => ({
        ...sheet,
        schedule: { ...sheet.schedule, defaultSchedulingMode: mode },
      })),

    setEacFormula: (formula) =>
      commit((sheet) => ({ ...sheet, cost: { ...sheet.cost, eacFormula: formula } })),

    setBaseCurrency: (currency) => {
      const code = currency.trim().toUpperCase();
      commit((sheet) => ({ ...sheet, cost: { ...sheet.cost, baseCurrency: code } }));
    },

    setExchangeRate: (currency, rateToBase, effectiveFrom = null) => {
      const code = currency.trim().toUpperCase();
      const from = effectiveFrom ?? null;
      commit((sheet) => {
        const next = [
          ...(sheet.cost?.exchangeRates ?? []).filter(
            (r) => !(r.currency.toUpperCase() === code && (r.effectiveFrom ?? null) === from),
          ),
          { currency: code, rateToBase, effectiveFrom: from },
        ].sort((a, b) =>
          a.currency !== b.currency
            ? a.currency.localeCompare(b.currency)
            : (a.effectiveFrom ?? "").localeCompare(b.effectiveFrom ?? ""),
        );
        return { ...sheet, cost: { ...sheet.cost, exchangeRates: next } };
      });
    },

    removeExchangeRate: (currency, effectiveFrom) => {
      const code = currency.trim().toUpperCase();
      commit((sheet) => ({
        ...sheet,
        cost: {
          ...sheet.cost,
          exchangeRates: (sheet.cost?.exchangeRates ?? []).filter((r) => {
            if (r.currency.toUpperCase() !== code) return true;
            if (effectiveFrom === undefined) return false;
            return (r.effectiveFrom ?? null) !== (effectiveFrom ?? null);
          }),
        },
      }));
    },

    deleteBaseline: (baselineId) =>
      commit((sheet) => ({
        ...sheet,
        baselines: sheet.baselines.filter((b) => b.id !== baselineId),
        schedule: {
          ...sheet.schedule,
          primaryBaselineId:
            sheet.schedule.primaryBaselineId === baselineId ? null : sheet.schedule.primaryBaselineId,
        },
      })),

    upsertSummaryField: (input) => {
      const trimmed = input.name.trim();
      const lower = trimmed.toLowerCase();
      let resolvedId = input.id ?? "";
      commit((sheet) => {
        const list = [...(sheet.summaryFields ?? [])];
        const idx = list.findIndex(
          (f) => (input.id && f.id === input.id) || f.name.trim().toLowerCase() === lower,
        );
        if (idx >= 0) {
          const prev = list[idx]!;
          resolvedId = prev.id;
          list[idx] = SheetSummaryFieldSchema.parse({
            ...prev,
            name: trimmed || prev.name,
            ...(input.type !== undefined ? { type: input.type } : {}),
            ...(input.value !== undefined ? { value: input.value } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.locked !== undefined ? { locked: input.locked } : {}),
          });
        } else {
          const created = SheetSummaryFieldSchema.parse({
            id: newId("summaryField"),
            name: trimmed || "Variable",
            type: input.type ?? "number",
            value: input.value ?? null,
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.locked !== undefined ? { locked: input.locked } : {}),
          });
          resolvedId = created.id;
          list.push(created);
        }
        return { ...sheet, summaryFields: list };
      });
      return resolvedId;
    },

    deleteSummaryField: (idOrName) => {
      const needle = idOrName.trim().toLowerCase();
      if (!needle) return;
      commit((sheet) => {
        const prev = sheet.summaryFields ?? [];
        const next = prev.filter(
          (f) => f.id !== idOrName && f.name.trim().toLowerCase() !== needle,
        );
        if (next.length === prev.length) return sheet;
        const copy = { ...sheet };
        if (next.length === 0) delete copy.summaryFields;
        else copy.summaryFields = next;
        return copy;
      });
    },

    saveSummaryScenario: (input) => {
      const trimmed = input.name.trim() || "Scenario";
      const lower = trimmed.toLowerCase();
      let resolvedId = input.id ?? "";
      commit((sheet) => {
        const list = [...(sheet.summaryScenarios ?? [])];
        const values = captureSummaryScenarioValues(sheet);
        const idx = list.findIndex(
          (sc) => (input.id && sc.id === input.id) || sc.name.trim().toLowerCase() === lower,
        );
        if (idx >= 0) {
          const prev = list[idx]!;
          resolvedId = prev.id;
          list[idx] = SheetSummaryScenarioSchema.parse({
            ...prev,
            name: trimmed,
            ...(input.note !== undefined ? { note: input.note } : {}),
            createdAt: Date.now(),
            values,
          });
        } else {
          const created = SheetSummaryScenarioSchema.parse({
            id: newId("summaryScenario"),
            name: trimmed,
            ...(input.note ? { note: input.note } : {}),
            createdAt: Date.now(),
            values,
          });
          resolvedId = created.id;
          list.push(created);
        }
        return { ...sheet, summaryScenarios: list };
      });
      return resolvedId;
    },

    applySummaryScenario: (idOrName) => {
      const needle = idOrName.trim().toLowerCase();
      if (!needle) return false;
      let applied = false;
      commit((sheet) => {
        const sc = (sheet.summaryScenarios ?? []).find(
          (s) => s.id === idOrName || s.name.trim().toLowerCase() === needle,
        );
        if (!sc) return sheet;
        applied = true;
        return applySummaryScenarioToSheet(sheet, sc);
      });
      return applied;
    },

    deleteSummaryScenario: (idOrName) => {
      const needle = idOrName.trim().toLowerCase();
      if (!needle) return false;
      let removed = false;
      commit((sheet) => {
        const prev = sheet.summaryScenarios ?? [];
        const next = prev.filter(
          (s) => s.id !== idOrName && s.name.trim().toLowerCase() !== needle,
        );
        if (next.length === prev.length) return sheet;
        removed = true;
        const copy = { ...sheet };
        if (next.length === 0) delete copy.summaryScenarios;
        else copy.summaryScenarios = next;
        return copy;
      });
      return removed;
    },
  };
}
