import { NO_ARGS, register, selectedRowRange, store, ws } from "./context";
import { activeBaseline } from "../../model/baseline";
import { z } from "zod";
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
import { SEARCH_KINDS, SEARCH_NOT_YET, SavedSearchSchema } from "../../model/savedSearch";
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

// ---------------------------------------------------------------------------
// §19 — search, and automatic backups
// ---------------------------------------------------------------------------
//
// ⛔ Owner's rulings, 2026-09-24. SEARCH covers the open schedule — rows (as displayed, dates
// included), comments, reports, dashboards, packs, snapshots, views, formatting rules, settings —
// with type facets, recent and saved searches, and a jump to whatever it finds. BACKUPS are taken
// on every save, kept per schedule (last 5 + 7 daily + 4 weekly), listed, restored as a NEW
// document, and taken on request. Their on/off and counts are ordinary settings, so `settings.set`
// is their door (`backups.enabled`, `backups.keepLast`, `backups.keepDaily`, `backups.keepWeekly`).
//
// ⚠ The logic is in `engine/search.ts`, `conductor/search.ts`, `engine/backupRetention.ts` and
// `store/backups.ts`; this section only registers it.


const SearchKindParam = z.enum(SEARCH_KINDS);

/** "Tue 24 Sep 2026, 14:05" in the person's own time — how the restore list says WHEN. */
const whenOf = (at: number) =>
  // ⚠ To the SECOND: three saves in one minute are three backups, and a list of three identical
  //   times gives nobody a way to choose between them (found by driving).
  new Date(at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

register({
  name: "search.open",
  title: "Search everything…",
  summary: "Search this schedule — rows, comments, reports, dashboards, packs, snapshots, views, rules and settings",
  description:
    "Open the search box over the open schedule, optionally with a query and facets already in it. Everything it finds is one keystroke away: Enter jumps to the selected result. For the results themselves, use search.run.",
  kind: "read",
  params: z.object({ query: z.string().optional(), kinds: z.array(SearchKindParam).optional() }),
  handler: ({ query, kinds }) => {
    useSearchStore.getState().show(query, kinds);
    return { opened: "search", query: useSearchStore.getState().query };
  },
});

register({
  name: "search.run",
  title: "Search",
  summary: "Find text anywhere in this schedule, with how many matches of each kind",
  description:
    "The search over the OPEN schedule: every column of every row as the grid DISPLAYS it (so computed start and finish dates, formula results, predecessors as row numbers and resource names are all found), comments, reports, dashboards, packs, snapshots (by name), views, conditional-formatting rules and settings. Every word must match; \"quoted phrases\" match whole; case and accents are ignored. `kinds` narrows the results to those facets — `facets` always counts every kind, so a narrowed search still says what else matched. `remember: true` adds the search to the person's recent searches. ⚠ Attachment contents and other schedules in the workspace are NOT searched: that needs the server. Jump to a result with search.jump.",
  kind: "read",
  params: z.object({
    query: z.string(),
    kinds: z.array(SearchKindParam).optional(),
    limit: z.number().int().min(1).max(500).optional(),
    remember: z.boolean().optional(),
  }),
  handler: ({ query, kinds, limit, remember }) => {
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
  },
});

register({
  name: "search.jump",
  title: "Go to a search result",
  summary: "Go to what a search found — select the row, open the report or dashboard, or open its panel",
  description:
    "Take the screen to one search.run result: a row is selected (its collapsed parents unfolded, the matched cell selected when that column is shown) and `hiddenByFilter` says when the grid's filter or search box is hiding it — the filter is not cleared for you; a comment opens its row's detail panel (or the Comments panel for the schedule's own conversation); a report, dashboard or snapshot opens; a pack, view or rule opens its panel; a setting opens Settings searched for it. Pass `kind` and `id` from the result, and `columnId`/`rowId` when it had them.",
  kind: "read",
  params: z.object({ kind: SearchKindParam, id: z.string(), columnId: z.string().optional(), rowId: z.string().nullable().optional(), sheetId: z.string().optional() }),
  handler: (t) => jumpTo(t),
});

register({
  name: "search.save",
  title: "Save a search…",
  summary: "Save a search with this schedule under a name, so anyone who opens it can run it again",
  description:
    "Save a search on the SHEET — like a view, it travels with the file. Pass an existing `id` to replace it. One undo step. Run it again with search.open or search.run using its query and kinds (search.list lists them).",
  kind: "mutate",
  params: z.object({ name: z.string().min(1), query: z.string().min(1), kinds: z.array(SearchKindParam).optional(), id: z.string().optional() }),
  handler: ({ name, query, kinds, id }) => {
    const list = store().sheet.savedSearches ?? [];
    if (id && !list.some((x) => x.id === id)) return { error: `No saved search ${id} on this schedule.` };
    const saved = SavedSearchSchema.parse({ id: id ?? newId("savedSearch"), name: name.trim(), query: query.trim(), kinds: kinds ?? [] });
    store().setSavedSearches(id ? list.map((x) => (x.id === id ? saved : x)) : [...list, saved]);
    return { saved: saved.id, name: saved.name, query: saved.query, kinds: saved.kinds, created: !id };
  },
});

register({
  name: "search.deleteSaved",
  title: "Delete a saved search",
  summary: "Remove a saved search from this schedule",
  description: "Remove one of the schedule's saved searches. One undo step.",
  kind: "mutate",
  params: z.object({ id: z.string() }),
  handler: ({ id }) => {
    const list = store().sheet.savedSearches ?? [];
    const gone = list.find((x) => x.id === id);
    if (!gone) return { error: `No saved search ${id} on this schedule.` };
    store().setSavedSearches(list.filter((x) => x.id !== id));
    return { deleted: id, name: gone.name };
  },
});

register({
  name: "search.list",
  title: "Saved and recent searches",
  summary: "This schedule's saved searches, and your recent ones",
  description:
    "The open schedule's saved searches (kept in the file) and the person's recent searches (kept with their own settings, never in the file), newest first.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    saved: (store().sheet.savedSearches ?? []).map((x) => ({ id: x.id, name: x.name, query: x.query, kinds: x.kinds })),
    recent: useSearchStore.getState().recent.map((r) => ({ query: r.query, kinds: r.kinds, at: new Date(r.at).toISOString() })),
  }),
});

register({
  name: "search.clearRecent",
  title: "Clear recent searches",
  summary: "Forget your recent searches",
  description: "Forget the person's recent searches. Saved searches are the schedule's and are not touched.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const n = useSearchStore.getState().recent.length;
    useSearchStore.getState().clearRecent();
    return { cleared: n };
  },
});

// ---------------------------------------------------------------------------
// Find and replace — Edit ▸ Find and replace… (Ctrl+H; Cmd+Option+F on a Mac, where Cmd+H hides the
// app). The dialog and `edit.replace` plan with ONE function (`conductor/findReplace.ts`), so the
// count a person sees and the count an agent is told cannot differ.
// ---------------------------------------------------------------------------


const FIND_SCOPES = ["all", "columns", "selection"] as const;

register({
  name: "edit.findReplace",
  title: "Find and replace…",
  summary: "Find text in the grid's cells and replace it, one match at a time or all at once",
  description:
    "Open the Find and replace dialog over the grid, optionally with its fields already filled in. The dialog counts matches as you type, highlights them in the grid, steps through them with Find next, and replaces one cell or all of them. To replace without the dialog, use edit.replace.",
  kind: "read",
  params: z
    .object({
      find: z.string().optional(),
      replace: z.string().optional(),
      matchCase: z.boolean().optional(),
      wholeWord: z.boolean().optional(),
      regex: z.boolean().optional(),
      scope: z.enum(FIND_SCOPES).optional(),
    })
    .strict(),
  handler: (prefill) => {
    useFindReplaceStore.getState().show(prefill);
    return { opened: "findReplace" };
  },
});

register({
  name: "edit.replace",
  title: "Replace text in cells",
  summary: "Replace text in the grid's cells, or count the matches first, as one undo step",
  description:
    "Find text in the cells a person can type into and replace it, as ONE undo step. Searches what each cell's editor shows (a date as 2026-01-09, a percentage as 50), in text, number, currency, percent, date, duration, dropdown, contact and symbol columns. Options: matchCase (off by default), wholeWord (no letter or digit touching either side), regex (a JavaScript regular expression; the replacement may use $1, $<name>, $& and $$ — without regex the replacement is literal). Scope: all (every such column), columns (only the ones named in columns, by name or id), or selection (the selected block of cells); rowIds narrows any scope further. Never replaced, and counted instead: cells in locked rows (lockedRows), results a column refuses — not a valid duration, number or date, off a restricted dropdown list, against the column's validation rules (refused, per column, with the reason), and cells holding a formula (formulas). Calculated columns such as Start, Finish and the floats, and a summary's duration, are not searched. dryRun: true counts and lists what would change and writes nothing. matchList lists the first matches (limit, default 50).",
  kind: "mutate",
  params: z
    .object({
      find: z.string().min(1).describe("The text, or the pattern when regex is on"),
      replace: z.string().optional().describe("What each match becomes. Required unless dryRun; an empty string deletes the matched text"),
      matchCase: z.boolean().optional(),
      wholeWord: z.boolean().optional(),
      regex: z.boolean().optional(),
      scope: z.enum(FIND_SCOPES).optional().describe("all (default), columns, or selection"),
      columns: z.array(z.string()).optional().describe("Column names or ids to look in"),
      rowIds: z.array(z.string()).optional().describe("Only these rows"),
      dryRun: z.boolean().optional().describe("Count and list, write nothing"),
      limit: z.number().int().min(0).max(500).optional().describe("How many matches to list. Default 50"),
    })
    .strict(),
  handler: ({ find, replace, matchCase, wholeWord, regex, scope = "all", columns: named, rowIds, dryRun, limit = 50 }) => {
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
  },
});

register({
  name: "backup.list",
  title: "Backups",
  summary: "The automatic backups of this schedule — when each was taken, its size and how many rows it had",
  description:
    "The automatic backups of the OPEN schedule (or of every schedule with `all: true` — the way back to a schedule whose file is lost), newest first: when, size in bytes, row count, and the schedule's name then. A schedule is identified by the id written inside its file, so a renamed or moved file keeps its backups. Restore one with backup.restore. `enabled` and `policy` are the person's settings (settings.set backups.*).",
  kind: "read",
  params: z.object({ all: z.boolean().optional() }),
  handler: async ({ all }) => {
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
  },
});

register({
  name: "backup.restore",
  title: "Restore a backup…",
  summary: "Open a backup as a new, unsaved schedule — the file it was taken from is not touched",
  description:
    "Open one of backup.list's backups as a NEW, UNSAVED document named \"<name> (restored <when>)\": it has no file, so Save asks where and autosave leaves it alone, and the schedule's own file is never overwritten. ⚠ It REPLACES what is on screen, so a schedule with unsaved changes is refused unless `replaceUnsaved: true` — save first, or say so. Pass `key` for another schedule's backup (from backup.list all: true); it defaults to the open schedule.",
  kind: "mutate",
  params: z.object({ id: z.string(), key: z.string().optional(), replaceUnsaved: z.boolean().optional() }),
  handler: async ({ id, key, replaceUnsaved }) => {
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
  },
});

register({
  name: "backup.now",
  title: "Back up now",
  summary: "Take a backup of the schedule as it is on screen, and save a copy wherever you like",
  description:
    "Take a backup of the open schedule AS IT IS ON SCREEN — unsaved changes included, over the file's last saved copy so its whole history comes too — even when automatic backups are off, then hand back the whole .amsq (base64) so a person can keep a copy outside the app. It is pruned like any other.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => {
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
  },
});

// ---------------------------------------------------------------------------
// The workspace layout — plan.md D11
// ---------------------------------------------------------------------------

/**
 * ⚠ These exist BEFORE any button does, which is the point of invariant 9 —
 * "nothing is reachable only by clicking". They are also the only authoring
 * route for rail and menu visibility today, so the mechanism is drivable from
 * the command palette and by an agent rather than being a schema nothing fills
 * in. This product keeps finding code finished at both ends with nothing in the
 * middle; a workspace model with no way to author it would have been the next.
 */

register({
  name: "schedule.rowDetail",
  title: "Row detail",
  summary: "Open the row detail panel for the selected row, including the columns the grid hides",
  description:
    "Open the row detail panel for the selected row — every column INCLUDING the hidden ones (the constraint block, the progress columns and the variances all ship hidden, so this is the only surface that shows them), plus the explanation of the row's dates. ⚠ Read-only: the grid is the editing surface, and a derived column cannot be written back at all. ⚠ Comments, attachments, the activity log and linked records are named in and are NOT built — the panel says which section describes each and what blocks it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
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
  },
});

// ---------------------------------------------------------------------------
// Shell polish — the app toolbar (ROADMAP 3.5.3), key rebinding (2.9) and the
// rail's order and visibility (3.5.4). Invariant 9: each is an action first.
//
// ⚠ ONE section, and the logic lives in its own modules (`model/timelineSurface`,
// `keys/rebind`, `keys/reserved`, `state/keybindingsEdit`, `model/railOrder`), so
// this file carries only the registrations — the brief that built it asked for
// exactly that, to keep a four-way merge of this file small. ⚠ The two EXISTING
// registrations it changes, `keys.bind` and `keys.reset`, are edited where they
// stand (further down, beside `keys.list`) rather than moved here.
// ---------------------------------------------------------------------------


register({
  name: "toolbar.toggle",
  title: "Show or hide the toolbar",
  summary: "Show or hide the toolbar under the menu bar",
  description:
    "Show or hide the app toolbar. Omit `shown` to toggle. ⚠ Recorded in the workspace layout, so a workspace profile captures it beside the rail and the menus — and like them it HIDES rather than removes: every toolbar button is a registered action, reachable from the menus, the palette and its chord whatever this says.",
  kind: "mutate",
  params: z.object({ shown: z.boolean().optional().describe("true to show, false to hide; omit to toggle") }).strict(),
  handler: ({ shown }) => {
    const w = ws().workspace;
    const hidden = shown === undefined ? !w.toolbar.hidden : !shown;
    ws().setWorkspace({ ...w, toolbar: { ...w.toolbar, hidden } });
    return { toolbar: hidden ? "hidden" : "shown" };
  },
});

register({
  name: "view.zoom",
  title: "Zoom the timeline",
  summary: "Zoom the timeline in or out, or fit the whole programme to its width",
  description:
    "Zoom the Gantt's timescale — `in`, `out`, or `fit` the whole programme to the timeline's width (the toolbar's buttons; `Mod+=`, `Mod+-` and `Mod+0` with the timeline focused). ⚠ Refuses with a reason when no timeline is showing rather than zooming something nobody can see. ⚠ The zoom is NOT saved with a view — whether a view pins its zoom is a decision `render/ScheduleView.tsx` records as unmade, and this action does not make it.",
  kind: "read",
  params: z.object({ direction: z.enum(["in", "out", "fit"]) }).strict(),
  handler: ({ direction }) => {
    const r = timelineZoom(direction);
    return r.ok ? { zoomed: direction, pxPerDay: Math.round(r.pxPerDay * 100) / 100 } : { error: r.reason };
  },
});

/**
 * *Zoom to fit* and *Zoom to selection* (2026-10-06) — the toolbar's and the View menu's
 * names for the two fits, beside `view.zoom`'s `fit`, which is the same fit and stays for anything
 * already calling it. ⚠ ONE fit behind all of them: `viewport.fitView`, through the timeline seam.
 */
register({
  name: "view.zoomToFit",
  title: "Zoom to fit",
  summary: "Zoom and scroll the timeline so the whole programme fits its width",
  description:
    "Zoom the Gantt's timescale and scroll it so every bar, first start to last finish, fits the timeline's visible width — with the timeline's own margin of three days before and seven after, room for the last bar's label. The header tiers follow the new zoom. Clamped to the zoom range the buttons reach, so a programme too long to fit at the widest zoom starts at the left edge and runs on. `Mod+0` with the timeline focused. ⚠ Refuses with a reason when no timeline is showing. ⚠ The zoom is not saved with a view.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const r = timelineZoom("fit");
    return r.ok ? { zoomed: "fit", pxPerDay: Math.round(r.pxPerDay * 100) / 100 } : { error: r.reason };
  },
});

register({
  name: "view.zoomToSelection",
  title: "Zoom to selection",
  summary: "Zoom and scroll the timeline so the selected tasks fill its width",
  description:
    "Zoom the Gantt's timescale and scroll it so the selected tasks' span — the earliest start to the latest finish among them, one row or many — fills the timeline's visible width, with a small margin either side, its start near the left edge. Pass `rows` to fit those rows instead of the selection. Clamped to the zoom range the buttons reach, so a single milestone zooms in as far as the timeline goes and sits at the left. `Mod+Shift+0` with the timeline focused; double-clicking a summary bar zooms to that summary. ⚠ Refuses with a reason when nothing is selected, when the selected rows have no dates, or when no timeline is showing.",
  kind: "read",
  params: z
    .object({ rows: z.array(z.string()).optional().describe("Row ids to fit; omit to fit the selection") })
    .strict(),
  handler: ({ rows }) => {
    const ids = rows ?? selectedRowRange();
    if (!ids.length) return { error: NOTHING_SELECTED };
    const r = timelineFitRows(ids);
    return r.ok
      ? { zoomedTo: { start: r.day, finish: r.finish }, rows: ids.length, pxPerDay: Math.round(r.pxPerDay * 100) / 100 }
      : { error: r.reason };
  },
});

register({
  name: "view.today",
  title: "Scroll the timeline to today",
  summary: "Scroll the timeline so today is in the middle",
  description:
    "Scroll the Gantt so today sits in the middle of the timeline (the toolbar's Today; `Mod+T` with the timeline focused, desktop only — the browser keeps it on the web). ⚠ Today is the one clock read on the timeline and is UI-only: this moves the view and changes nothing in the schedule.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const r = timelineToday();
    return r.ok ? { scrolledTo: r.day } : { error: r.reason };
  },
});

register({
  name: "keys.unbind",
  title: "Turn a key binding off",
  summary: "Turn off one key binding, so the key does nothing for that command",
  description:
    "Turn off the binding of `key` to `command`. A shipped binding gains a `-command` line in your layer, which is the cascade's own way to switch one off; one of your own is removed. ⚠ Takes effect immediately. ⚠ Refuses when that key is not bound to that command NOW — including one already turned off — rather than writing a line that changes nothing. `keys.reset` with the same pair turns it back on.",
  kind: "mutate",
  params: z
    .object({
      key: z.string().min(1).describe("The chord it is bound to now: `Ctrl/Cmd+Y`, `F9`"),
      command: z.string().min(1).describe("The command it runs, e.g. `edit.redo`"),
    })
    .strict(),
  handler: ({ key, command }) => unbindKey({ key, command }),
});

register({
  name: "keys.customize",
  title: "Customise keyboard shortcuts",
  summary: "Open the Keyboard shortcuts screen to search, change or reset a shortcut",
  description:
    "Open Settings at General ▸ Shortcuts — search the bindings, record a new chord by pressing it, see what it would take over, turn one off, or reset one or all. ⚠ The screen dispatches `keys.bind`, `keys.unbind` and `keys.reset`, so an agent has the identical reach without opening it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    requestSettingsSection({ group: "general", section: "shortcuts" });
    openPanel("settings");
    return { opened: "settings", section: "General ▸ Shortcuts" };
  },
});

/**
 * ⚠ The rail's four, ROADMAP 3.5.4. `rail.show` / `rail.hide` do what
 * `workspace.railPanel` does with a flag — kept, not replaced: that action is public
 * surface an agent may already call, and these are the names the rail's own menu
 * and drag dispatch, so the verbs read as what a person did.
 */
const RAIL_PANEL = z
  .enum(PANELS.map((p) => p.id) as unknown as [string, ...string[]])
  .describe("A panel id, e.g. `baselines`");
const railVisible = () => drawnRail(VISIBLE_PANELS, ws().workspace.rail).map((p) => p.id);

register({
  name: "rail.reorder",
  title: "Reorder the rail",
  summary: "Put rail panels in the order you choose; the rest follow in their current order. Backups and Settings stay at the bottom",
  description:
    "Reorder the activity rail — what dragging an icon does. The panels named in `order` go first, in that order; every other panel keeps its current place behind them. ⚠ Backups and Settings are pinned to the bottom of the rail: naming them reorders that pair between themselves and never moves them to the top, and naming any other panel never moves it into the bottom pair. ⚠ Hidden panels keep their place too, so showing one again puts it back where it was. ⚠ Recorded in the workspace, so a profile captures it, and a panel added in a later release still appears at the end. ⚠ Ids this build does not know, from a profile written by a newer one, are kept rather than dropped.",
  kind: "mutate",
  params: z.object({ order: z.array(RAIL_PANEL).min(1).describe("Panel ids, first first") }).strict(),
  handler: ({ order }) => {
    const dupes = order.filter((id: string, i: number) => order.indexOf(id) !== i);
    if (dupes.length) return { error: `${[...new Set(dupes)].join(", ")} is named more than once.` };
    ws().setRailOrder(reorderedRail(PANELS, ws().workspace.rail, order));
    return { visible: railVisible() };
  },
});

register({
  name: "rail.hide",
  title: "Hide a rail panel",
  summary: "Take a panel's icon off the rail — the panel still opens from View ▸ Panels and the palette",
  description:
    "Hide one panel's icon from the activity rail. ⚠ Hides, never removes: the panel stays reachable by name, and the workspace records it as HIDDEN so a profile saved now still shows panels added later. Same effect as `workspace.railPanel` with `hidden: true`.",
  kind: "mutate",
  params: z.object({ panel: RAIL_PANEL }).strict(),
  handler: ({ panel }) => {
    ws().setRailPanelHidden(panel, true);
    return { hidden: panel, label: PANELS.find((p) => p.id === panel)?.label ?? panel, visible: railVisible() };
  },
});

register({
  name: "rail.show",
  title: "Show a rail panel",
  summary: "Put a hidden panel's icon back on the rail, where it was",
  description:
    "Show a hidden panel's icon on the activity rail again, in the place it held — hiding never forgot its position. Same effect as `workspace.railPanel` with `hidden: false`.",
  kind: "mutate",
  params: z.object({ panel: RAIL_PANEL }).strict(),
  handler: ({ panel }) => {
    ws().setRailPanelHidden(panel, false);
    return { shown: panel, label: PANELS.find((p) => p.id === panel)?.label ?? panel, visible: railVisible() };
  },
});

register({
  name: "rail.reset",
  title: "Reset the rail",
  summary: "Show every rail panel again, in the shipped workflow order, with Backups and Settings at the bottom",
  description:
    "Show every rail panel again, in the shipped order: arranged by workflow, with a thin line between each part, and Backups and Settings at the bottom. ⚠ The rail ONLY — the menus, the dock and the drawer's width are left as they are; `workspace.reset` is the whole layout.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const w = ws().workspace;
    ws().setWorkspace({ ...w, rail: { ...w.rail, hidden: [], order: [] } });
    return { visible: railVisible() };
  },
});

register({
  name: "window.newWindow",
  title: "New window",
  summary: "Open a new Amalgative Sequence window",
  description:
    "Open a second independent Amalgative Sequence window on desktop, or a fresh workspace tab on the web.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => {
    const res = await openNewWindow();
    if (!res.opened) return { error: res.error };
    return res;
  },
});
