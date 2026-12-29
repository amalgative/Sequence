/**
 * §19's search, wired to the running app — the index over the open schedule, and the JUMP.
 *
 * ⚠ One index for the whole app, brought up to date on every query. `SearchIndex.update` rebuilds
 * only what changed since the last query (see `engine/search.ts`), so typing into the search box
 * re-queries prepared text and does not re-format a few thousand rows per keystroke.
 * ⚠ The search box calls `runSearch` directly for its live results, and dispatches `search.jump`
 * and `search.run` for what a person commits to — the same two doors an agent uses.
 */

import { SearchIndex, type SearchHit, type SearchKind, type SearchResult } from "../engine/search";
import { activeBaseline } from "../model/baseline";
import { ancestorsOf, type ColumnId, type RowId, type Sheet, type SheetId } from "../model";
import { arrange } from "../model/arrange";
import { makeValueReader } from "../model/formatting";
import { sheetBackedReader } from "../model/sheetBacked";
import { costOfFor } from "../engine/cost";
import { scheduleSheet } from "../engine/bridge";
import type { ScheduleResult } from "../engine/schedule/types";
import { openPanel, showBoard } from "../model/viewSurfaces";
import { useBoardViewStore } from "../state/boardViewStore";
import { useSheetStore } from "../store/sheetStore";
import { useCommentsStore } from "../state/commentsStore";
import { useHistoryStore } from "../state/historyStore";
import { useSettingsStore } from "../state/settingsStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useReportViewStore } from "../state/reportViewStore";
import { useDashboardViewStore } from "../state/dashboardViewStore";
import { useSnapshotViewStore } from "../state/snapshotViewStore";
import { useMilestoneMapViewStore } from "../state/milestoneMapViewStore";
import { useCollabStore } from "../state/collabStore";
import { useSearchStore } from "../state/searchStore";
import { criticalFilterMatch } from "../engine/schedule/critical";
import { isScenarioThread } from "../model/scenarioShare";

const index = new SearchIndex();
const siblingScheduleCache = new WeakMap<Sheet, ScheduleResult | null>();

function cachedSiblingSchedule(sib: Sheet): ScheduleResult | null {
  if (!sib.scheduleEnabled) return null;
  if (!siblingScheduleCache.has(sib)) {
    siblingScheduleCache.set(sib, scheduleSheet(sib));
  }
  return siblingScheduleCache.get(sib) ?? null;
}

/** Bring the index up to date with the app as it is now, and return it. */
export function currentIndex(): SearchIndex {
  const { sheet, sheets, derived, formulas } = useSheetStore.getState();
  const pool = useResourcePoolStore.getState().pool;
  const siblingSheets = sheets
    .filter((s) => s.id !== sheet.id)
    .map((sib) => ({ sheet: sib, derived: cachedSiblingSchedule(sib) }));
  const collab = useCollabStore.getState();
  const roomsMap = new Map<string, { roomId: string; projectId?: string; sheetIds?: readonly string[]; updatedAt?: number }>();
  for (const r of collab.workspaceRooms) roomsMap.set(r.roomId, r);
  if (collab.room) {
    const existing = roomsMap.get(collab.room);
    if (!existing) {
      roomsMap.set(collab.room, {
        roomId: collab.room,
        ...(collab.sheetId ? { sheetIds: [collab.sheetId] } : {}),
      });
    }
  }
  return index.update({
    sheet,
    derived,
    formulas,
    comments: useCommentsStore.getState().comments,
    history: useHistoryStore.getState().entries,
    // ⚠ The grid's own display settings object, so a date searches as the grid shows it.
    displayFormat: useSettingsStore.getState().settings.grid,
    baseline: activeBaseline(sheet),
    costOf: sheet.costingEnabled ? costOfFor(sheet, derived, pool) : undefined,
    backed: sheetBackedReader(sheet, pool),
    context: pool,
    siblingSheets,
    workspaceRooms: [...roomsMap.values()],
  });
}

export function runSearch(query: string, kinds: readonly SearchKind[] = [], limit = 50): SearchResult {
  return currentIndex().query(query, { kinds, limit });
}

export type JumpTarget = Pick<SearchHit, "kind" | "id"> & { columnId?: string; rowId?: string | null; sheetId?: string };

/**
 * Take a person to what a result names. Returns what happened, or `{ error }`.
 *
 * - a row: unfold its parents, select it (the matched cell when that column is shown), and say
 *   so if the grid's filter or search box is hiding it rather than quietly clearing them;
 * - a comment: its row's detail panel, where row threads live — or the Comments panel for the
 *   schedule's own conversation;
 * - a report, dashboard or snapshot: opened; a pack, a view or a rule: its panel;
 * - a setting: Settings, searched for it.
 */
export function jumpTo(t: JumpTarget): Record<string, unknown> {
  if (t.sheetId && t.sheetId !== useSheetStore.getState().sheet.id) {
    if (!useSheetStore.getState().switchSheet(t.sheetId as SheetId)) {
      return { error: "That sheet is no longer in this project." };
    }
  }
  const s = useSheetStore.getState();
  const { sheet } = s;
  switch (t.kind) {
    case "row":
    case "comment": {
      if (t.kind === "comment" && !t.rowId) {
        openPanel("comments");
        return { opened: "comments", comment: t.id };
      }
      // A shared scenario's conversation (0.6.6) lives in the Scenarios panel, not on a row.
      if (t.kind === "comment" && isScenarioThread(t.rowId)) {
        openPanel("scenarios");
        return { opened: "scenarios", comment: t.id };
      }
      const rowId = (t.kind === "row" ? t.id : t.rowId) as RowId;
      const row = sheet.rows.find((r) => r.id === rowId);
      if (!row) return { error: "That row is no longer in the schedule." };
      // Unfold every summary above it, so the grid can draw it.
      const above = new Set(ancestorsOf(sheet.rows, rowId).map((r) => r.id));
      if ([...s.view.collapsed].some((id) => above.has(id))) {
        s.setCollapsed(new Set([...s.view.collapsed].filter((id) => !above.has(id))));
      }
      const shown = sheet.columns.filter((c) => !c.hidden);
      const col = t.kind === "row" && t.columnId && shown.some((c) => c.id === t.columnId) ? (t.columnId as ColumnId) : (shown[0]?.id ?? null);
      s.select(rowId, col);
      // ⚠ Said, not fixed: clearing somebody's filter to show one row would undo work they meant.
      const read = makeValueReader(sheet.columns, sheet.rows, s.derived, activeBaseline(sheet));
      // ⚠ Every hider the grid applies — "Show only critical" included — or a row it hides reads as shown.
      const hidden = !arrange(sheet, { filter: s.view.filter, search: s.view.search, read, criticalOnly: s.view.criticalOnly, isCritical: criticalFilterMatch(s.derived) }).some((a) => a.row.id === rowId);
      if (t.kind === "comment") openPanel("detail");
      return {
        selected: rowId,
        row: sheet.rows.indexOf(row) + 1,
        ...(t.kind === "comment" ? { opened: "detail", comment: t.id } : {}),
        ...(hidden ? { hiddenByFilter: true } : {}),
      };
    }
    case "report":
      if (!(sheet.reports ?? []).some((r) => r.id === t.id)) return { error: "That report is no longer on this schedule." };
      useReportViewStore.getState().open(t.id);
      return { opened: "report", id: t.id };
    case "dashboard":
      if (!(sheet.dashboards ?? []).some((d) => d.id === t.id)) return { error: "That dashboard is no longer on this schedule." };
      useDashboardViewStore.getState().open(t.id);
      return { opened: "dashboard", id: t.id };
    case "snapshot":
      if (!(sheet.snapshots ?? []).some((x) => x.id === t.id)) return { error: "That snapshot is no longer on this schedule." };
      useSnapshotViewStore.getState().open(t.id);
      return { opened: "snapshot", id: t.id };
    case "pack":
      openPanel("packs");
      return { opened: "packs", id: t.id };
    case "view":
      openPanel("views");
      return { opened: "views", id: t.id };
    case "rule":
      openPanel("rules");
      return { opened: "rules", id: t.id };
    case "map":
      if (!(sheet.milestoneMaps ?? []).some((m) => m.id === t.id)) return { error: "That milestone map is no longer on this schedule." };
      useMilestoneMapViewStore.getState().showMap(t.id);
      return { opened: "milestoneMap", id: t.id };
    case "board": {
      if (t.rowId && sheet.rows.some((r) => r.id === t.rowId)) {
        const rowId = t.rowId as RowId;
        const shown = sheet.columns.filter((c) => !c.hidden);
        s.select(rowId, shown[0]?.id ?? null);
      }
      useBoardViewStore.getState().setMode("moodboard");
      showBoard();
      return {
        opened: "board",
        mode: "moodboard",
        id: t.id,
        ...(t.rowId ? { selected: t.rowId } : {}),
      };
    }
    case "document": {
      if (t.rowId && sheet.rows.some((r) => r.id === t.rowId)) {
        const rowId = t.rowId as RowId;
        const above = new Set(ancestorsOf(sheet.rows, rowId).map((r) => r.id));
        if ([...s.view.collapsed].some((id) => above.has(id))) {
          s.setCollapsed(new Set([...s.view.collapsed].filter((id) => !above.has(id))));
        }
        const shown = sheet.columns.filter((c) => !c.hidden);
        s.select(rowId, shown[0]?.id ?? null);
      }
      openPanel("documents");
      return { opened: "documents", id: t.id, ...(t.rowId ? { selected: t.rowId } : {}) };
    }
    case "history": {
      if (t.rowId && sheet.rows.some((r) => r.id === t.rowId)) {
        const rowId = t.rowId as RowId;
        const above = new Set(ancestorsOf(sheet.rows, rowId).map((r) => r.id));
        if ([...s.view.collapsed].some((id) => above.has(id))) {
          s.setCollapsed(new Set([...s.view.collapsed].filter((id) => !above.has(id))));
        }
        const shown = sheet.columns.filter((c) => !c.hidden);
        s.select(rowId, shown[0]?.id ?? null);
      }
      openPanel("history");
      return { opened: "history", id: t.id, ...(t.rowId ? { selected: t.rowId } : {}) };
    }
    case "room":
      openPanel("permissions");
      return { opened: "permissions", id: t.id };
    case "setting": {
      // A section id is `section:<group>/<section>`; a setting's id is its path. Either way the
      // Settings panel opens searched for its label, which its own search finds.
      const label = t.id.startsWith("section:") ? t.id.split("/").pop() ?? "" : t.id;
      useSearchStore.setState({ settingsQuery: label });
      openPanel("settings");
      return { opened: "settings", setting: t.id };
    }
  }
}
