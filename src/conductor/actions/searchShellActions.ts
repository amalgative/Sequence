import { NO_ARGS, register } from "./context";
import { z } from "zod";
import { PANELS } from "../../panels/panels";
import { SEARCH_KINDS } from "../../model/savedSearch";

const SearchKindParam = z.enum(SEARCH_KINDS);
const FIND_SCOPES = ["all", "columns", "selection"] as const;
const RAIL_PANEL = z
  .enum(PANELS.map((p) => p.id) as unknown as [string, ...string[]])
  .describe("A panel id, e.g. `baselines`");

let _implPromise: Promise<typeof import("../impl/searchShellHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/searchShellHandlers"));

const _p_search_open = z.object({ query: z.string().optional(), kinds: z.array(SearchKindParam).optional() });
export type P_search_open = z.infer<typeof _p_search_open>;
register({
  name: "search.open",
  title: "Search everything…",
  summary: "Search this schedule — rows, comments, reports, dashboards, packs, snapshots, views, rules and settings",
  description:
    "Open the search box over the open schedule, optionally with a query and facets already in it. Everything it finds is one keystroke away: Enter jumps to the selected result. For the results themselves, use search.run.",
  kind: "read",
  params: _p_search_open,
  handler: async (args) => (await _impl()).h_search_open(args),
});

const _p_search_run = z.object({
    query: z.string(),
    kinds: z.array(SearchKindParam).optional(),
    limit: z.number().int().min(1).max(500).optional(),
    remember: z.boolean().optional(),
  });
export type P_search_run = z.infer<typeof _p_search_run>;
register({
  name: "search.run",
  title: "Search",
  summary: "Find text anywhere in this schedule, with how many matches of each kind",
  description:
    "The search over the OPEN schedule: every column of every row as the grid DISPLAYS it (so computed start and finish dates, formula results, predecessors as row numbers and resource names are all found), comments, reports, dashboards, packs, snapshots (by name), views, conditional-formatting rules and settings. Every word must match; \"quoted phrases\" match whole; case and accents are ignored. `kinds` narrows the results to those facets — `facets` always counts every kind, so a narrowed search still says what else matched. `remember: true` adds the search to the person's recent searches. ⚠ Attachment contents and other schedules in the workspace are NOT searched: that needs the server. Jump to a result with search.jump.",
  kind: "read",
  params: _p_search_run,
  handler: async (args) => (await _impl()).h_search_run(args),
});

const _p_search_jump = z.object({ kind: SearchKindParam, id: z.string(), columnId: z.string().optional(), rowId: z.string().nullable().optional(), sheetId: z.string().optional() });
export type P_search_jump = z.infer<typeof _p_search_jump>;
register({
  name: "search.jump",
  title: "Go to a search result",
  summary: "Go to what a search found — select the row, open the report or dashboard, or open its panel",
  description:
    "Take the screen to one search.run result: a row is selected (its collapsed parents unfolded, the matched cell selected when that column is shown) and `hiddenByFilter` says when the grid's filter or search box is hiding it — the filter is not cleared for you; a comment opens its row's detail panel (or the Comments panel for the schedule's own conversation); a report, dashboard or snapshot opens; a pack, view or rule opens its panel; a setting opens Settings searched for it. Pass `kind` and `id` from the result, and `columnId`/`rowId` when it had them.",
  kind: "read",
  params: _p_search_jump,
  handler: async (args) => (await _impl()).h_search_jump(args),
});

const _p_search_save = z.object({ name: z.string().min(1), query: z.string().min(1), kinds: z.array(SearchKindParam).optional(), id: z.string().optional() });
export type P_search_save = z.infer<typeof _p_search_save>;
register({
  name: "search.save",
  title: "Save a search…",
  summary: "Save a search with this schedule under a name, so anyone who opens it can run it again",
  description:
    "Save a search on the SHEET — like a view, it travels with the file. Pass an existing `id` to replace it. One undo step. Run it again with search.open or search.run using its query and kinds (search.list lists them).",
  kind: "mutate",
  params: _p_search_save,
  handler: async (args) => (await _impl()).h_search_save(args),
});

const _p_search_deleteSaved = z.object({ id: z.string() });
export type P_search_deleteSaved = z.infer<typeof _p_search_deleteSaved>;
register({
  name: "search.deleteSaved",
  title: "Delete a saved search",
  summary: "Remove a saved search from this schedule",
  description: "Remove one of the schedule's saved searches. One undo step.",
  kind: "mutate",
  params: _p_search_deleteSaved,
  handler: async (args) => (await _impl()).h_search_deleteSaved(args),
});

register({
  name: "search.list",
  title: "Saved and recent searches",
  summary: "This schedule's saved searches, and your recent ones",
  description:
    "The open schedule's saved searches (kept in the file) and the person's recent searches (kept with their own settings, never in the file), newest first.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_search_list(),
});

register({
  name: "search.clearRecent",
  title: "Clear recent searches",
  summary: "Forget your recent searches",
  description: "Forget the person's recent searches. Saved searches are the schedule's and are not touched.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_search_clearRecent(),
});

const _p_edit_findReplace = z
    .object({
      find: z.string().optional(),
      replace: z.string().optional(),
      matchCase: z.boolean().optional(),
      wholeWord: z.boolean().optional(),
      regex: z.boolean().optional(),
      scope: z.enum(FIND_SCOPES).optional(),
    })
    .strict();
export type P_edit_findReplace = z.infer<typeof _p_edit_findReplace>;
register({
  name: "edit.findReplace",
  title: "Find and replace…",
  summary: "Find text in the grid's cells and replace it, one match at a time or all at once",
  description:
    "Open the Find and replace dialog over the grid, optionally with its fields already filled in. The dialog counts matches as you type, highlights them in the grid, steps through them with Find next, and replaces one cell or all of them. To replace without the dialog, use edit.replace.",
  kind: "read",
  params: _p_edit_findReplace,
  handler: async (args) => (await _impl()).h_edit_findReplace(args),
});

const _p_edit_replace = z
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
    .strict();
export type P_edit_replace = z.infer<typeof _p_edit_replace>;
register({
  name: "edit.replace",
  title: "Replace text in cells",
  summary: "Replace text in the grid's cells, or count the matches first, as one undo step",
  description:
    "Find text in the cells a person can type into and replace it, as ONE undo step. Searches what each cell's editor shows (a date as 2026-01-09, a percentage as 50), in text, number, currency, percent, date, duration, dropdown, contact and symbol columns. Options: matchCase (off by default), wholeWord (no letter or digit touching either side), regex (a JavaScript regular expression; the replacement may use $1, $<name>, $& and $$ — without regex the replacement is literal). Scope: all (every such column), columns (only the ones named in columns, by name or id), or selection (the selected block of cells); rowIds narrows any scope further. Never replaced, and counted instead: cells in locked rows (lockedRows), results a column refuses — not a valid duration, number or date, off a restricted dropdown list, against the column's validation rules (refused, per column, with the reason), and cells holding a formula (formulas). Calculated columns such as Start, Finish and the floats, and a summary's duration, are not searched. dryRun: true counts and lists what would change and writes nothing. matchList lists the first matches (limit, default 50).",
  kind: "mutate",
  params: _p_edit_replace,
  handler: async (args) => (await _impl()).h_edit_replace(args),
});

const _p_backup_list = z.object({ all: z.boolean().optional() });
export type P_backup_list = z.infer<typeof _p_backup_list>;
register({
  name: "backup.list",
  title: "Backups",
  summary: "The automatic backups of this schedule — when each was taken, its size and how many rows it had",
  description:
    "The automatic backups of the OPEN schedule (or of every schedule with `all: true` — the way back to a schedule whose file is lost), newest first: when, size in bytes, row count, and the schedule's name then. A schedule is identified by the id written inside its file, so a renamed or moved file keeps its backups. Restore one with backup.restore. `enabled` and `policy` are the person's settings (settings.set backups.*).",
  kind: "read",
  params: _p_backup_list,
  handler: async (args) => (await _impl()).h_backup_list(args),
});

const _p_backup_restore = z.object({ id: z.string(), key: z.string().optional(), replaceUnsaved: z.boolean().optional() });
export type P_backup_restore = z.infer<typeof _p_backup_restore>;
register({
  name: "backup.restore",
  title: "Restore a backup…",
  summary: "Open a backup as a new, unsaved schedule — the file it was taken from is not touched",
  description:
    "Open one of backup.list's backups as a NEW, UNSAVED document named \"<name> (restored <when>)\": it has no file, so Save asks where and autosave leaves it alone, and the schedule's own file is never overwritten. ⚠ It REPLACES what is on screen, so a schedule with unsaved changes is refused unless `replaceUnsaved: true` — save first, or say so. Pass `key` for another schedule's backup (from backup.list all: true); it defaults to the open schedule.",
  kind: "mutate",
  params: _p_backup_restore,
  handler: async (args) => (await _impl()).h_backup_restore(args),
});

register({
  name: "backup.now",
  title: "Back up now",
  summary: "Take a backup of the schedule as it is on screen, and save a copy wherever you like",
  description:
    "Take a backup of the open schedule AS IT IS ON SCREEN — unsaved changes included, over the file's last saved copy so its whole history comes too — even when automatic backups are off, then hand back the whole .amsq (base64) so a person can keep a copy outside the app. It is pruned like any other.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_backup_now(),
});

register({
  name: "schedule.rowDetail",
  title: "Row detail",
  summary: "Open the row detail panel for the selected row, including the columns the grid hides",
  description:
    "Open the row detail panel for the selected row — every column INCLUDING the hidden ones (the constraint block, the progress columns and the variances all ship hidden, so this is the only surface that shows them), plus the explanation of the row's dates. ⚠ Read-only: the grid is the editing surface, and a derived column cannot be written back at all. ⚠ Comments, attachments, the activity log and linked records are named in and are NOT built — the panel says which section describes each and what blocks it.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_schedule_rowDetail(),
});

const _p_toolbar_toggle = z.object({ shown: z.boolean().optional().describe("true to show, false to hide; omit to toggle") }).strict();
export type P_toolbar_toggle = z.infer<typeof _p_toolbar_toggle>;
register({
  name: "toolbar.toggle",
  title: "Show or hide the toolbar",
  summary: "Show or hide the toolbar under the menu bar",
  description:
    "Show or hide the app toolbar. Omit `shown` to toggle. ⚠ Recorded in the workspace layout, so a workspace profile captures it beside the rail and the menus — and like them it HIDES rather than removes: every toolbar button is a registered action, reachable from the menus, the palette and its chord whatever this says.",
  kind: "mutate",
  params: _p_toolbar_toggle,
  handler: async (args) => (await _impl()).h_toolbar_toggle(args),
});

const _p_view_zoom = z.object({ direction: z.enum(["in", "out", "fit"]) }).strict();
export type P_view_zoom = z.infer<typeof _p_view_zoom>;
register({
  name: "view.zoom",
  title: "Zoom the timeline",
  summary: "Zoom the timeline in or out, or fit the whole programme to its width",
  description:
    "Zoom the Gantt's timescale — `in`, `out`, or `fit` the whole programme to the timeline's width (the toolbar's buttons; `Mod+=`, `Mod+-` and `Mod+0` with the timeline focused). ⚠ Refuses with a reason when no timeline is showing rather than zooming something nobody can see. ⚠ The zoom is NOT saved with a view — whether a view pins its zoom is a decision `render/ScheduleView.tsx` records as unmade, and this action does not make it.",
  kind: "read",
  params: _p_view_zoom,
  handler: async (args) => (await _impl()).h_view_zoom(args),
});

register({
  name: "view.zoomToFit",
  title: "Zoom to fit",
  summary: "Zoom and scroll the timeline so the whole programme fits its width",
  description:
    "Zoom the Gantt's timescale and scroll it so every bar, first start to last finish, fits the timeline's visible width — with the timeline's own margin of three days before and seven after, room for the last bar's label. The header tiers follow the new zoom. Clamped to the zoom range the buttons reach, so a programme too long to fit at the widest zoom starts at the left edge and runs on. `Mod+0` with the timeline focused. ⚠ Refuses with a reason when no timeline is showing. ⚠ The zoom is not saved with a view.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_view_zoomToFit(),
});

const _p_view_zoomToSelection = z
    .object({ rows: z.array(z.string()).optional().describe("Row ids to fit; omit to fit the selection") })
    .strict();
export type P_view_zoomToSelection = z.infer<typeof _p_view_zoomToSelection>;
register({
  name: "view.zoomToSelection",
  title: "Zoom to selection",
  summary: "Zoom and scroll the timeline so the selected tasks fill its width",
  description:
    "Zoom the Gantt's timescale and scroll it so the selected tasks' span — the earliest start to the latest finish among them, one row or many — fills the timeline's visible width, with a small margin either side, its start near the left edge. Pass `rows` to fit those rows instead of the selection. Clamped to the zoom range the buttons reach, so a single milestone zooms in as far as the timeline goes and sits at the left. `Mod+Shift+0` with the timeline focused; double-clicking a summary bar zooms to that summary. ⚠ Refuses with a reason when nothing is selected, when the selected rows have no dates, or when no timeline is showing.",
  kind: "read",
  params: _p_view_zoomToSelection,
  handler: async (args) => (await _impl()).h_view_zoomToSelection(args),
});

register({
  name: "view.today",
  title: "Scroll the timeline to today",
  summary: "Scroll the timeline so today is in the middle",
  description:
    "Scroll the Gantt so today sits in the middle of the timeline (the toolbar's Today; `Mod+T` with the timeline focused, desktop only — the browser keeps it on the web). ⚠ Today is the one clock read on the timeline and is UI-only: this moves the view and changes nothing in the schedule.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_view_today(),
});

const _p_keys_unbind = z
    .object({
      key: z.string().min(1).describe("The chord it is bound to now: `Ctrl/Cmd+Y`, `F9`"),
      command: z.string().min(1).describe("The command it runs, e.g. `edit.redo`"),
    })
    .strict();
export type P_keys_unbind = z.infer<typeof _p_keys_unbind>;
register({
  name: "keys.unbind",
  title: "Turn a key binding off",
  summary: "Turn off one key binding, so the key does nothing for that command",
  description:
    "Turn off the binding of `key` to `command`. A shipped binding gains a `-command` line in your layer, which is the cascade's own way to switch one off; one of your own is removed. ⚠ Takes effect immediately. ⚠ Refuses when that key is not bound to that command NOW — including one already turned off — rather than writing a line that changes nothing. `keys.reset` with the same pair turns it back on.",
  kind: "mutate",
  params: _p_keys_unbind,
  handler: async (args) => (await _impl()).h_keys_unbind(args),
});

register({
  name: "keys.customize",
  title: "Customise keyboard shortcuts",
  summary: "Open the Keyboard shortcuts screen to search, change or reset a shortcut",
  description:
    "Open Settings at General ▸ Shortcuts — search the bindings, record a new chord by pressing it, see what it would take over, turn one off, or reset one or all. ⚠ The screen dispatches `keys.bind`, `keys.unbind` and `keys.reset`, so an agent has the identical reach without opening it.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_keys_customize(),
});

const _p_rail_reorder = z.object({ order: z.array(RAIL_PANEL).min(1).describe("Panel ids, first first") }).strict();
export type P_rail_reorder = z.infer<typeof _p_rail_reorder>;
register({
  name: "rail.reorder",
  title: "Reorder the rail",
  summary: "Put rail panels in the order you choose; the rest follow in their current order. Backups and Settings stay at the bottom",
  description:
    "Reorder the activity rail — what dragging an icon does. The panels named in `order` go first, in that order; every other panel keeps its current place behind them. ⚠ Backups and Settings are pinned to the bottom of the rail: naming them reorders that pair between themselves and never moves them to the top, and naming any other panel never moves it into the bottom pair. ⚠ Hidden panels keep their place too, so showing one again puts it back where it was. ⚠ Recorded in the workspace, so a profile captures it, and a panel added in a later release still appears at the end. ⚠ Ids this build does not know, from a profile written by a newer one, are kept rather than dropped.",
  kind: "mutate",
  params: _p_rail_reorder,
  handler: async (args) => (await _impl()).h_rail_reorder(args),
});

const _p_rail_hide = z.object({ panel: RAIL_PANEL }).strict();
export type P_rail_hide = z.infer<typeof _p_rail_hide>;
register({
  name: "rail.hide",
  title: "Hide a rail panel",
  summary: "Take a panel's icon off the rail — the panel still opens from View ▸ Panels and the palette",
  description:
    "Hide one panel's icon from the activity rail. ⚠ Hides, never removes: the panel stays reachable by name, and the workspace records it as HIDDEN so a profile saved now still shows panels added later. Same effect as `workspace.railPanel` with `hidden: true`.",
  kind: "mutate",
  params: _p_rail_hide,
  handler: async (args) => (await _impl()).h_rail_hide(args),
});

const _p_rail_show = z.object({ panel: RAIL_PANEL }).strict();
export type P_rail_show = z.infer<typeof _p_rail_show>;
register({
  name: "rail.show",
  title: "Show a rail panel",
  summary: "Put a hidden panel's icon back on the rail, where it was",
  description:
    "Show a hidden panel's icon on the activity rail again, in the place it held — hiding never forgot its position. Same effect as `workspace.railPanel` with `hidden: false`.",
  kind: "mutate",
  params: _p_rail_show,
  handler: async (args) => (await _impl()).h_rail_show(args),
});

register({
  name: "rail.reset",
  title: "Reset the rail",
  summary: "Show every rail panel again, in the shipped workflow order, with Backups and Settings at the bottom",
  description:
    "Show every rail panel again, in the shipped order: arranged by workflow, with a thin line between each part, and Backups and Settings at the bottom. ⚠ The rail ONLY — the menus, the dock and the drawer's width are left as they are; `workspace.reset` is the whole layout.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_rail_reset(),
});

register({
  name: "window.newWindow",
  title: "New window",
  summary: "Open a new Amalgative Sequence window",
  description:
    "Open a second independent Amalgative Sequence window on desktop, or a fresh workspace tab on the web.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_window_newWindow(),
});
