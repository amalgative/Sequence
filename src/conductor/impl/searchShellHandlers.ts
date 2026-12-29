// Backup on/off and retention counts are ordinary settings (`backups.enabled`, `backups.keepLast`,
// `backups.keepDaily`, `backups.keepWeekly`), read through `backupPolicy()`.
import { selectedRowRange, store, ws } from "./handlerHelpers";
import { activeBaseline } from "../../model/baseline";
import { newId } from "../../model/ids";
import { costOfFor } from "../../engine/cost";
import { useCommentsStore } from "../../state/commentsStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { hasTauri, openNewWindow } from "../../ipc/commands";
import { useSheetStore, hasUnsavedWork, liveSheet } from "../../store/sheetStore";
import { openPanel } from "../../model/viewSurfaces";
import { PANELS, VISIBLE_PANELS } from "../../panels/panels";
import { DETAIL_SECTIONS, rowDetailFields } from "../../model/rowDetail";
import { sheetBackedReader } from "../../model/sheetBacked";
import { makeFormulaCellReader } from "../../engine/formula/evaluate";
import { useHistoryStore } from "../../state/historyStore";
import { bytesToBase64 } from "../../sync/publish";
import { SEARCH_NOT_YET, SavedSearchSchema } from "../../model/savedSearch";
import { jumpTo, runSearch } from "../search";
import { useSearchStore } from "../../state/searchStore";
import { backupBytes, backupNow, backupPolicy, backupsWhere, listBackups, readBackup } from "../../store/backups";
import { backupKeyFor, formatBytes } from "../../engine/backupRetention";
import { applyReplace, planReplace, selectionBlock, visibleRowOrder } from "../findReplace";
import { useFindReplaceStore } from "../../state/findReplaceStore";
import { NOTHING_SELECTED, timelineFitRows, timelineToday, timelineZoom } from "../../model/timelineSurface";
import { unbindKey } from "../../state/keybindingsEdit";
import { requestSettingsSection } from "../../state/settingsTarget";
import { drawnRail, reorderedRail } from "../../model/railOrder";
import type * as _AT from "../actions/searchShellActions";

const whenOf = (at: number) =>
  // ⚠ To the SECOND: three saves in one minute are three backups, and a list of three identical
  //   times gives nobody a way to choose between them (found by driving).
  new Date(at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const railVisible = () => drawnRail(VISIBLE_PANELS, ws().workspace.rail).map((p) => p.id);

export const h_search_open: (args: _AT.P_search_open) => unknown = ({ query, kinds }) => {
    useSearchStore.getState().show(query, kinds);
    return { opened: "search", query: useSearchStore.getState().query };
  };
export const h_search_run: (args: _AT.P_search_run) => unknown = ({ query, kinds, limit, remember }) => {
    const result = runSearch(query, kinds ?? [], limit ?? 50);
    if (remember && result.terms.length) useSearchStore.getState().remember(query, kinds ?? [], Date.now());
    return {
      query,
      kinds: kinds ?? [],
      total: result.total,
      facets: result.facets,
      results: result.hits.map((h) => ({
        kind: h.kind,
        id: h.id,
        title: h.title,
        where: h.where,
        field: h.field,
        snippet: h.snippet,
        ...(h.columnId ? { columnId: h.columnId } : {}),
        ...(h.kind === "comment" || h.kind === "document" ? { rowId: h.rowId ?? null } : {}),
        ...(h.sheetId ? { sheetId: h.sheetId, sheetName: h.sheetName } : {}),
      })),
      more: result.more,
      notSearched: SEARCH_NOT_YET,
    };
  };
export const h_search_jump: (args: _AT.P_search_jump) => unknown = (t) => jumpTo(t);
export const h_search_save: (args: _AT.P_search_save) => unknown = ({ name, query, kinds, id }) => {
    const list = store().sheet.savedSearches ?? [];
    if (id && !list.some((x) => x.id === id)) return { error: `No saved search ${id} on this schedule.` };
    const saved = SavedSearchSchema.parse({ id: id ?? newId("savedSearch"), name: name.trim(), query: query.trim(), kinds: kinds ?? [] });
    store().setSavedSearches(id ? list.map((x) => (x.id === id ? saved : x)) : [...list, saved]);
    return { saved: saved.id, name: saved.name, query: saved.query, kinds: saved.kinds, created: !id };
  };
export const h_search_deleteSaved: (args: _AT.P_search_deleteSaved) => unknown = ({ id }) => {
    const list = store().sheet.savedSearches ?? [];
    const gone = list.find((x) => x.id === id);
    if (!gone) return { error: `No saved search ${id} on this schedule.` };
    store().setSavedSearches(list.filter((x) => x.id !== id));
    return { deleted: id, name: gone.name };
  };
export const h_search_list = () => ({
    saved: (store().sheet.savedSearches ?? []).map((x) => ({ id: x.id, name: x.name, query: x.query, kinds: x.kinds })),
    recent: useSearchStore.getState().recent.map((r) => ({ query: r.query, kinds: r.kinds, at: new Date(r.at).toISOString() })),
  });
export const h_search_clearRecent = () => {
    const n = useSearchStore.getState().recent.length;
    useSearchStore.getState().clearRecent();
    return { cleared: n };
  };
export const h_edit_findReplace: (args: _AT.P_edit_findReplace) => unknown = (prefill) => {
    useFindReplaceStore.getState().show(prefill);
    return { opened: "findReplace" };
  };
export const h_edit_replace: (args: _AT.P_edit_replace) => unknown = ({ find, replace, matchCase, wholeWord, regex, scope = "all", columns: named, rowIds, dryRun, limit = 50 }) => {
    if (replace === undefined && !dryRun) {
      return { error: "Say what to replace it with — pass replace (an empty string deletes the matched text), or dryRun: true to count first." };
    }
    const s = store();
    const { sheet } = s;

    let columnIds: string[] | undefined;
    if (named?.length) {
      const resolved: string[] = [];
      for (const n of named) {
        const col = sheet.columns.find((c) => c.id === n) ?? sheet.columns.find((c) => c.name.toLowerCase() === n.trim().toLowerCase());
        if (!col) return { error: `No column "${n}". This sheet has: ${sheet.columns.map((c) => c.name).join(", ")}.` };
        resolved.push(col.id);
      }
      columnIds = resolved;
    } else if (scope === "columns") {
      return { error: "Name the columns to look in, or use scope all." };
    }

    let rows: string[] | undefined = rowIds;
    if (scope === "selection") {
      const block = selectionBlock();
      if (!block) return { error: "Select the cells to look in first, or use scope all." };
      columnIds = columnIds ? columnIds.filter((id) => block.columnIds.includes(id)) : block.columnIds;
      rows = rows ? rows.filter((id) => block.rowIds.includes(id)) : block.rowIds;
    }

    const plan = planReplace({
      sheet,
      derived: s.derived,
      spec: { find, matchCase, wholeWord, regex },
      replace: replace ?? "",
      columnIds,
      rowIds: rows,
      rowOrder: visibleRowOrder(),
    });
    if (plan.error) return { error: plan.error };
    if (!dryRun) applyReplace(plan);

    const position = new Map(sheet.rows.map((r, i) => [r.id as string, i + 1]));
    const nameOf = new Map(sheet.columns.map((c) => [c.id as string, c.name]));
    return {
      dryRun: !!dryRun,
      find,
      ...(replace !== undefined ? { replace } : {}),
      scope,
      matches: plan.matches,
      rows: plan.rows,
      replaced: dryRun ? 0 : plan.replaced,
      replacedRows: dryRun ? 0 : plan.replacedRows,
      ...(dryRun ? { wouldReplace: plan.replaced, wouldReplaceRows: plan.replacedRows } : {}),
      lockedRows: plan.lockedRows,
      refused: plan.refused.map((r) => ({ column: r.column, count: r.count, reason: r.reason })),
      formulas: plan.formulas,
      unchanged: plan.unchanged,
      matchList: plan.hits.slice(0, limit).map((h) => ({
        rowId: h.rowId,
        row: position.get(h.rowId) ?? null,
        columnId: h.columnId,
        column: nameOf.get(h.columnId) ?? h.columnId,
        before: h.before,
        after: h.after,
        status: h.status,
        ...(h.reason ? { reason: h.reason } : {}),
      })),
      more: Math.max(0, plan.hits.length - limit),
    };
  };
export const h_backup_list: (args: _AT.P_backup_list) => unknown = async ({ all }) => {
    const key = all ? null : backupKeyFor(String(store().sheet.id));
    if (!all && (!store().documentOpen || !key)) return { error: "Open a schedule to see its backups, or pass all: true for every schedule's." };
    const { enabled, ...policy } = backupPolicy();
    try {
      const list = await listBackups(key);
      return {
        where: backupsWhere(),
        enabled,
        policy,
        backups: list.map((b) => ({ key: b.key, id: b.id, at: new Date(b.at).toISOString(), when: whenOf(b.at), size: b.size, rows: b.rows, name: b.name })),
      };
    } catch (e) {
      return { error: `The backups could not be listed: ${e instanceof Error ? e.message : String(e)}` };
    }
  };
export const h_backup_restore: (args: _AT.P_backup_restore) => unknown = async ({ id, key, replaceUnsaved }) => {
    const s = store();
    if (s.documentOpen && hasUnsavedWork(s) && !replaceUnsaved) {
      return { error: "This schedule has unsaved changes. Save it first, or restore anyway to set them aside — the restored copy replaces what is on screen." };
    }
    const k = key ?? backupKeyFor(String(s.sheet.id));
    if (!k) return { error: "Say which schedule's backup — pass the key from backup.list." };
    try {
      const entry = (await listBackups(k)).find((b) => b.id === id);
      if (!entry) return { error: `There is no backup ${id} of that schedule.` };
      const opened = await readBackup(entry);
      const was = opened.sheet.name;
      const name = `${was} (restored ${whenOf(entry.at)})`;
      store().openAsNew(opened, name);
      return { restored: entry.id, name, from: was, when: whenOf(entry.at), rows: opened.sheet.rows.length, unsaved: true };
    } catch (e) {
      return { error: `That backup could not be opened: ${e instanceof Error ? e.message : String(e)}` };
    }
  };
export const h_backup_now = async () => {
    const s = store();
    if (!s.documentOpen) return { error: "Open a schedule to back it up." };
    try {
      const { entry, pruned } = await backupNow(liveSheet(s), hasTauri() ? s.path : null, useHistoryStore.getState().entries, useCommentsStore.getState().comments);
      const bytes = await backupBytes(entry);
      const stem = (entry.name ?? s.sheet.name).trim().replace(/[^\w\- ]+/g, "").replace(/\s+/g, "-") || "schedule";
      return {
        taken: entry.id,
        name: entry.name ?? s.sheet.name,
        rows: entry.rows,
        size: entry.size,
        sizeText: formatBytes(entry.size),
        pruned,
        where: backupsWhere(),
        filename: `${stem}-backup-${entry.id.slice(0, 8)}.amsq`,
        base64: bytesToBase64(bytes),
      };
    } catch (e) {
      return { error: `The backup could not be taken: ${e instanceof Error ? e.message : String(e)}` };
    }
  };
export const h_schedule_rowDetail = () => {
    const { selection, sheet, sheets, derived, formulas } = useSheetStore.getState();
    if (!selection.rowId) return { error: "Select a row first." };
    const row = sheet.rows.find((r) => r.id === selection.rowId);
    if (!row) return { error: "The selected row no longer exists." };
    openPanel("detail");
    const primaryBaseline = activeBaseline(sheet);
    const pool = useResourcePoolStore.getState().pool;
    const fields = rowDetailFields(
      sheet.columns,
      row,
      derived?.tasks.get(row.id),
      primaryBaseline,
      costOfFor(sheet, derived, pool)(row.id),
      sheet.rows.map((r) => String(r.id)),
      sheetBackedReader(sheet, pool),
      sheets.filter((s) => s.id !== sheet.id).map((s) => ({ id: s.id, name: s.name, rowIds: s.rows.map((r) => r.id) })),
      makeFormulaCellReader(formulas),
    );
    return {
      row: sheet.rows.findIndex((r) => r.id === row.id) + 1,
      // ⚠ The agent gets the same answer the panel shows, hidden columns and
      // all — A13's point is that the registry IS the surface, so a capability
      // that returned less than the panel would make the two disagree.
      fields: fields.map((f) => ({
        name: f.name,
        value: f.empty ? null : f.text,
        hidden: f.hidden || undefined,
        derived: f.derived || undefined,
      })),
      notBuilt: DETAIL_SECTIONS.filter((s) => !s.built).map((s) => `${s.label} — ${s.blockedBy}`),
    };
  };
export const h_toolbar_toggle: (args: _AT.P_toolbar_toggle) => unknown = ({ shown }) => {
    const w = ws().workspace;
    const hidden = shown === undefined ? !w.toolbar.hidden : !shown;
    ws().setWorkspace({ ...w, toolbar: { ...w.toolbar, hidden } });
    return { toolbar: hidden ? "hidden" : "shown" };
  };
export const h_view_zoom: (args: _AT.P_view_zoom) => unknown = ({ direction }) => {
    const r = timelineZoom(direction);
    return r.ok ? { zoomed: direction, pxPerDay: Math.round(r.pxPerDay * 100) / 100 } : { error: r.reason };
  };
export const h_view_zoomToFit = () => {
    const r = timelineZoom("fit");
    return r.ok ? { zoomed: "fit", pxPerDay: Math.round(r.pxPerDay * 100) / 100 } : { error: r.reason };
  };
export const h_view_zoomToSelection: (args: _AT.P_view_zoomToSelection) => unknown = ({ rows }) => {
    const ids = rows ?? selectedRowRange();
    if (!ids.length) return { error: NOTHING_SELECTED };
    const r = timelineFitRows(ids);
    return r.ok
      ? { zoomedTo: { start: r.day, finish: r.finish }, rows: ids.length, pxPerDay: Math.round(r.pxPerDay * 100) / 100 }
      : { error: r.reason };
  };
export const h_view_today = () => {
    const r = timelineToday();
    return r.ok ? { scrolledTo: r.day } : { error: r.reason };
  };
export const h_keys_unbind: (args: _AT.P_keys_unbind) => unknown = ({ key, command }) => unbindKey({ key, command });
export const h_keys_customize = () => {
    requestSettingsSection({ group: "general", section: "shortcuts" });
    openPanel("settings");
    return { opened: "settings", section: "General ▸ Shortcuts" };
  };
export const h_rail_reorder: (args: _AT.P_rail_reorder) => unknown = ({ order }) => {
    const dupes = order.filter((id: string, i: number) => order.indexOf(id) !== i);
    if (dupes.length) return { error: `${[...new Set(dupes)].join(", ")} is named more than once.` };
    ws().setRailOrder(reorderedRail(PANELS, ws().workspace.rail, order));
    return { visible: railVisible() };
  };
export const h_rail_hide: (args: _AT.P_rail_hide) => unknown = ({ panel }) => {
    ws().setRailPanelHidden(panel, true);
    return { hidden: panel, label: PANELS.find((p) => p.id === panel)?.label ?? panel, visible: railVisible() };
  };
export const h_rail_show: (args: _AT.P_rail_show) => unknown = ({ panel }) => {
    ws().setRailPanelHidden(panel, false);
    return { shown: panel, label: PANELS.find((p) => p.id === panel)?.label ?? panel, visible: railVisible() };
  };
export const h_rail_reset = () => {
    const w = ws().workspace;
    ws().setWorkspace({ ...w, rail: { ...w.rail, hidden: [], order: [] } });
    return { visible: railVisible() };
  };
export const h_window_newWindow = async () => {
    const res = await openNewWindow();
    if (!res.opened) return { error: res.error };
    return res;
  };
