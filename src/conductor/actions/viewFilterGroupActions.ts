import { NO_ARGS, register } from "./context";
import { z } from "zod";
import { CREATABLE_COLUMN_TYPES } from "../../model/column";
import { SYMBOL_SET_IDS } from "../../model/symbols";
import { LINK_MODES } from "../../model/view";

const boardExportFilterParams = z.object({
  search: z.string().optional(),
  criticalOnly: z.boolean().optional(),
  overdueOnly: z.boolean().optional(),
  assignedOnly: z.boolean().optional(),
  tag: z.string().nullable().optional(),
  today: z.string().optional(),
});

let _implPromise: Promise<typeof import("../impl/viewFilterGroupHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/viewFilterGroupHandlers"));

const _p_view_filter = z.object({ search: z.string() });
export type P_view_filter = z.infer<typeof _p_view_filter>;
register({
  name: "view.filter",
  title: "Filter rows…",
  summary: "Free-text filter across every column",
  description:
    "Free-text filter across every column. Matches keep their ancestors and descendants as greyed context, which are never counted.",
  kind: "mutate",
  params: _p_view_filter,
  handler: async (args) => (await _impl()).h_view_filter(args),
});

register({
  name: "view.toggleFilter",
  title: "Toggle filter",
  summary: "Set the saved filter aside without losing it, or put it back",
  description:
    "Set the saved filter aside without losing it, or put it back. \u26a0 Distinct from `view.clearFilter`, which discards BOTH the filter and the search: this one is reversible and touches neither the search nor the conditions. \u26a0 Reports `suspended`, `restored` or `nothing`, so a caller can tell an unfiltered sheet from a call that did not land.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_view_toggleFilter(),
});

const _p_view_compareBaseline = z.object({
    baseline: z.string().nullable().describe("A baseline id or name, or null to compare against the primary again."),
  });
export type P_view_compareBaseline = z.infer<typeof _p_view_compareBaseline>;
register({
  name: "view.compareBaseline",
  title: "Compare against a baseline",
  summary: "Read the variance columns and the baseline bars against another baseline, without changing the primary",
  description:
    "Read the variance columns and the Gantt's baseline bars against ANOTHER baseline, without changing the primary. \u26a0 The primary is the contractual baseline and is untouched; pass null to go back to it. \u26a0 A baseline named here that does not exist leaves the primary in place rather than blanking every variance column.",
  kind: "mutate",
  params: _p_view_compareBaseline,
  handler: async (args) => (await _impl()).h_view_compareBaseline(args),
});

register({
  name: "view.clearFilter",
  title: "Clear all filters",
  summary: "Show every row again, clearing the search box, the saved filter's conditions and Show only critical",
  description:
    "Show every row again. Clears EVERY thing that hides a row: the free-text search, the saved filter's conditions and Show only critical. \u26a0 They are separate and they compose, so clearing one is not 'show every row again' — which is what this action promised while doing exactly that. ⚠ With nothing to clear it changes nothing and says so: `changed: false` and a `note`.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_view_clearFilter(),
});

const _p_view_groupBy = z.object({
    column: z
      .union([z.string(), z.array(z.string()).min(1)])
      .describe("A column name or id — or several, outermost first, to nest the grouping."),
  });
export type P_view_groupBy = z.infer<typeof _p_view_groupBy>;
register({
  name: "view.groupBy",
  title: "Group rows by…",
  summary: "Group rows by one or more columns, with a count and totals on each group header",
  description:
    "Group by a dropdown, contact, symbol or date column — or by several, nesting one level inside the next, outermost first — with a count and per-group aggregates on each group header. Grouping REPLACES the hierarchy in the display — rows flatten under their group — but moves nothing: clearing it restores the tree. Refuses a column type that cannot be grouped by.",
  kind: "mutate",
  /**
   * ⚠ A column NAME or id. Ids are opaque (invariant 7), so a menu prompt or an
   * agent asking for "Trade" is the realistic call; requiring `col_…` would make
   * this reachable only from a picker that already knows the id.
   */
  /**
   * ⚠ ONE parameter that takes one column or several, rather than a `column` and
   * a `columns` beside it. Two params meaning the same thing is two orders of
   * precedence to get wrong, and the caller that passes both would be answered
   * by whichever branch happened to be written first.
   */
  params: _p_view_groupBy,
  handler: async (args) => (await _impl()).h_view_groupBy(args),
});

const _p_view_collapseToLevel = z.object({
    level: z.number().int().min(0).max(20).describe("Outline level. 1 is the top level alone; 0 expands everything."),
  });
export type P_view_collapseToLevel = z.infer<typeof _p_view_collapseToLevel>;
register({
  name: "view.collapseToLevel",
  title: "Collapse to outline level",
  summary: "Collapse to an outline depth, so a long programme reads as its summary bars",
  description:
    "Show outline depths 0 \u2026 N\u22121 and collapse everything at or below N\u22121, so a 400-row programme reads as its summary bars. \u26a0 The SAME definition applies when plotting (`model/row.ts`), so the view and the page cannot disagree about what \"level 2\" means. \u26a0 Not undoable: it changes how the sheet is LOOKED at and touches no cell, so it does not belong on the same stack as a data edit. Pass level 0 or omit to expand everything. ⚠ A level that would fold or unfold nothing (already there, or no row nested that deep) says so: `changed: false` and a `note`.",
  kind: "mutate",
  params: _p_view_collapseToLevel,
  handler: async (args) => (await _impl()).h_view_collapseToLevel(args),
});

const _p_view_flatten = z.object({
    flatten: z.boolean().describe("true to flatten matches, false to keep greyed context rows"),
  });
export type P_view_flatten = z.infer<typeof _p_view_flatten>;
register({
  name: "view.flatten",
  title: "Flatten filtered rows",
  summary: "Show filter matches as a flat list instead of keeping their parents and children on screen as context",
  description:
    "Show filter matches as a flat list instead of keeping their ancestors and descendants on screen as greyed context. \u26a0\u26a0 This only has a VISIBLE effect while something is filtering: on an unfiltered sheet the setting is stored and the hierarchy is unchanged, which is why the result reports whether it is currently biting. \u26a0 Saved into a named view like the rest of the way you are looking at the sheet.",
  kind: "mutate",
  params: _p_view_flatten,
  handler: async (args) => (await _impl()).h_view_flatten(args),
});

register({
  name: "view.clearGroupBy",
  title: "Clear grouping",
  summary: "Restore the hierarchy on screen. No row is moved either way",
  description:
    "Restore the hierarchy in the display. No row is moved either way. ⚠ With nothing to clear it changes nothing and says so: `changed: false` and a `note`.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_view_clearGroupBy(),
});

const _p_column_insert = z.object({
    name: z.string().min(1).describe("The column heading"),
    type: z.enum(CREATABLE_COLUMN_TYPES as unknown as [string, ...string[]]).default("text"),
    after: z
      .string()
      .optional()
      .describe("Column id to place it after (to its right). Omit both this and `before` to put it last"),
    before: z
      .string()
      .optional()
      .describe(
        "Column id to place it before (to its left). Refused for the first column, which holds each row's name",
      ),
    symbolSet: z
      .enum(SYMBOL_SET_IDS)
      .optional()
      .describe(
        "For a symbol column only: which icon set it draws — ryg (red, yellow, green), rygb (and blue), " +
          "stars, effort (bars), flags or priority (arrows). Omitted, the traffic light.",
      ),
    values: z
      .array(z.string())
      .optional()
      .describe("For a dropdown column only: initial list of choices in display order."),
    restrictToListValues: z
      .boolean()
      .optional()
      .describe("For a dropdown column only: reject cell values outside the dropdown list."),
    colors: z
      .record(z.string())
      .optional()
      .describe("For a dropdown column only: optional pill colour hex map keyed by option label."),
    multiSelect: z
      .boolean()
      .optional()
      .describe("For a dropdown column only: allow choosing multiple comma-separated values per cell."),
  });
export type P_column_insert = z.infer<typeof _p_column_insert>;
register({
  name: "column.insert",
  title: "Add a column",
  summary: "Add a column to this sheet",
  description:
    "Add a column to this sheet. ⚠⚠ Until 2026-08-20 NOTHING in this product added one: a sheet's shape was fixed when it was created unless you imported one, and `Insert ▸ Column…` was greyed for exactly that reason. Only AUTHORED types may be created — a derived type (`formula`, `createdAt`, the counts, the quantity) is owned by the engine or by Build, and `predecessors`, `resourceAssignment` and `linkToSheet` are system singletons or cross-sheet. ⚠ Placed with `after` or `before`; inserted inside the frozen block, the freeze grows by one so every column that was frozen stays frozen, and the result says so.",
  kind: "mutate",
  params: _p_column_insert,
  handler: async (args) => (await _impl()).h_column_insert(args),
});

const _p_column_convertType = z.object({
    to: z
      .enum(CREATABLE_COLUMN_TYPES as unknown as [string, ...string[]])
      .describe(
        "The type to convert to. Only types a person may AUTHOR — the conversion moves a " +
          "column between authored types and no further. A derived type (`formula`, `autoNumber`, " +
          "the counts, the `quantity`) is owned by the engine or by Build, and `predecessors`, " +
          "`resourceAssignment` and `linkToSheet` are system singletons or cross-sheet.",
      ),
    column: z.string().optional().describe("A column name or id. Defaults to the selected column"),
    apply: z
      .boolean()
      .optional()
      .describe("Accept the preview and convert. Omit to receive the preview only."),
  });
export type P_column_convertType = z.infer<typeof _p_column_convertType>;
register({
  name: "column.convertType",
  title: "Change column type…",
  summary: "Change a column's type. It reports what the conversion would do before anything is written",
  description:
    "Convert a column to another type. ⚠ Called normally it applies NOTHING and returns what the conversion would do — how many cells convert cleanly, how many are stored differently from what was typed, and how many would be EMPTIED, with examples. Pass `apply: true` to accept that and carry it out. ⚠ Emptying is real data loss and is why this is a proposal: it requires a second confirmation, and accepting the preview is that confirmation.",
  kind: "mutate",
  guard: "proposal",
  params: _p_column_convertType,
  handler: async (args) => (await _impl()).h_column_convertType(args),
});

const _p_column_autoFit = z.object({
    columnId: z.string().optional(),
    all: z.boolean().optional(),
  });
export type P_column_autoFit = z.infer<typeof _p_column_autoFit>;
register({
  name: "column.autoFit",
  title: "Auto-fit column widths",
  summary: "Size one column or every visible column to fit its header and cell text",
  description:
    "Measures the header title and formatted values across visible rows and resizes the specified column (or all visible columns when `all` is true or `columnId` is omitted) to fit cleanly.",
  kind: "mutate",
  params: _p_column_autoFit,
  handler: async (args) => (await _impl()).h_column_autoFit(args),
});

const _p_view_sort = z.object({
    column: z.string(),
    dir: z.enum(["asc", "desc"]).optional().describe("Ascending by default"),
  });
export type P_view_sort = z.infer<typeof _p_view_sort>;
register({
  name: "view.sort",
  title: "Sort by…",
  summary: "Sort the view by one column. The sheet's own row order is never touched",
  description:
    "Sort the view by one column. ⚠ A VIEW property, not a reorder: the sheet's own row order is never touched, so clearing restores it exactly — which is the deliberate break from a spreadsheet that sorts your data in place. Captured by a saved view.",
  kind: "mutate",
  /** A column NAME or id, for `view.groupBy`'s reason — ids are opaque (invariant 7). */
  params: _p_view_sort,
  handler: async (args) => (await _impl()).h_view_sort(args),
});

register({
  name: "view.clearSort",
  title: "Clear sort",
  summary: "Return to the sheet's own row order. Nothing moves — only the way it was displayed",
  description:
    "Return to the sheet's own row order. Nothing moves either way — the order was never changed, only the way it was displayed. ⚠ With nothing to clear it changes nothing and says so: `changed: false` and a `note`.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_view_clearSort(),
});

const _p_view_linkMode = z.object({ mode: z.enum(LINK_MODES) });
export type P_view_linkMode = z.infer<typeof _p_view_linkMode>;
register({
  name: "view.linkMode",
  title: "Relationship lines",
  summary: "How much of the logic the Gantt draws: every link, the critical path, or just the selected row's chain",
  description:
    "How much of the logic the Gantt draws: 'all', 'critical' for the critical path only, 'chain' for just the selected row's driving chain both ways, or 'none'. ⚠ On a large schedule 'all' is the unusable setting — there are more links than bars — and the chain mode is the one that makes a 4,000-row schedule legible.",
  kind: "mutate",
  params: _p_view_linkMode,
  handler: async (args) => (await _impl()).h_view_linkMode(args),
});

const _p_view_highlightCritical = z.object({ on: z.boolean().optional().describe("true to highlight, false to stop; omitted toggles") });
export type P_view_highlightCritical = z.infer<typeof _p_view_highlightCritical>;
register({
  name: "view.highlightCritical",
  title: "Highlight critical path",
  summary: "Draw the critical bars and links strongly on the Gantt and mute everything else — nothing is hidden",
  description:
    "Draw the critical path strongly on the Gantt — critical bars, and the driving links between critical rows — and mute every other bar and link. Nothing is hidden or moved; to hide the rest use 'Show only critical'. Pass on: true or false, or nothing to toggle. Saved with a named view.",
  kind: "mutate",
  params: _p_view_highlightCritical,
  handler: async (args) => (await _impl()).h_view_highlightCritical(args),
});

const _p_view_criticalOnly = z.object({ on: z.boolean().optional().describe("true to filter, false to show every row again; omitted toggles") });
export type P_view_criticalOnly = z.infer<typeof _p_view_criticalOnly>;
register({
  name: "view.criticalOnly",
  title: "Show only critical",
  summary: "Filter the grid and the Gantt down to the critical tasks, their summaries kept greyed for context",
  description:
    "Filter the grid and the Gantt down to the critical tasks — total float at or below the project's critical threshold. A summary is never a match itself; it stays on screen, greyed and uncounted, above the critical work inside it. Combines with the search and the filter conditions, and Clear all filters clears it. Pass on: true or false, or nothing to toggle. Saved with a named view.",
  kind: "mutate",
  params: _p_view_criticalOnly,
  handler: async (args) => (await _impl()).h_view_criticalOnly(args),
});

const _p_view_trace = z.object({
    direction: z.enum(["drivers", "successors", "both", "off"]).default("drivers"),
    row: z.string().optional().describe("A row id or name; defaults to the selected row"),
  });
export type P_view_trace = z.infer<typeof _p_view_trace>;
register({
  name: "view.trace",
  title: "Trace drivers",
  summary: "Highlight what drives the selected task back to the start, or everything it drives — the rest muted",
  description:
    "Highlight a task's driving chain on the Gantt and mute everything else. direction 'drivers' follows what drives the task back to the start of its chain — the same driving predecessors 'Why is this date?' names; 'successors' follows everything the task drives, every branch; 'both' spotlights the full upstream + downstream driving chain; 'off' clears the trace. Acts on the selected row unless row is given. Asking again for the row and direction already traced clears it, and Esc clears it too. Not saved with a view.",
  kind: "mutate",
  params: _p_view_trace,
  handler: async (args) => (await _impl()).h_view_trace(args),
});

const _p_board_setLanes = z.object({ column: z.string().min(1).describe("The column's id or name") });
export type P_board_setLanes = z.infer<typeof _p_board_setLanes>;
register({
  name: "board.setLanes",
  title: "Board lanes by…",
  summary: "Choose which column the board's lanes come from",
  description:
    "Make the board's lanes the values of `column` (its id or its name) — a dropdown, contact, symbol or checkbox column of your own. Columns the schedule owns (Constraint, Critical and the like) cannot be lanes: a drag between lanes writes the lane column, and a board drag must never change a date. Changes how the board looks, not the sheet, so it is not an undo step; a view saved from View ▸ Saved views… remembers it.",
  kind: "mutate",
  params: _p_board_setLanes,
  handler: async (args) => (await _impl()).h_board_setLanes(args),
});

const _p_board_setSwimlanes = z.object({ by: z.string().min(1).describe('"people", "none", or a column id or name') });
export type P_board_setSwimlanes = z.infer<typeof _p_board_setSwimlanes>;
register({
  name: "board.setSwimlanes",
  title: "Board swimlanes by…",
  summary: "Split the board into swimlanes by person, by another column, or not at all",
  description:
    "Give the board a second axis: `by` is \"people\" (one swimlane per person assigned to the tasks, plus \"Nobody assigned\"; a task with several people appears in each of their swimlanes and its card names the others), \"none\", or a column's id or name (a dropdown, contact, symbol or checkbox column other than the lanes). ⚠ Swimlanes by person are for reading: moving a card into another person's swimlane does NOT reassign it, because reassigning can move dates (a person's own calendar, a fixed-work task's length) and a board drag never changes a date. Changes how the board looks, not the sheet; a view saved from View ▸ Saved views… remembers it.",
  kind: "mutate",
  params: _p_board_setSwimlanes,
  handler: async (args) => (await _impl()).h_board_setSwimlanes(args),
});

const _p_board_moveCard = z.object({
    step: z.number().int().optional().describe("Lanes to the right; negative is left"),
    lane: z.string().optional().describe("A lane's heading, instead of a step"),
    rowId: z.string().optional().describe("Defaults to the selected row"),
  });
export type P_board_moveCard = z.infer<typeof _p_board_moveCard>;
register({
  name: "board.moveCard",
  title: "Move a card to another lane…",
  summary: "Move the selected task's card one lane left or right on the board, or into a lane by name",
  description:
    "Move a task's card on the board — what dragging it between lanes does: write the board's lane column for that task, ONE cell, and never a date. `step` moves it that many lanes to the right (negative is left), in the order the board shows them; `lane` names the lane instead (its heading, or \"Uncategorized\" to clear the cell). `rowId` defaults to the selected row. Refused, with the reason, at the first or last lane, for a summary (not on the board), and for a locked row. One undo step, with a notice and Undo. The board's Alt+Shift+← / → run this.",
  kind: "mutate",
  params: _p_board_moveCard,
  handler: async (args) => (await _impl()).h_board_moveCard(args),
});

const _p_calendar_showPerson = z.object({ person: z.string().min(1).describe('A name or resource id, "nobody", or "everyone"') });
export type P_calendar_showPerson = z.infer<typeof _p_calendar_showPerson>;
register({
  name: "calendar.showPerson",
  title: "Calendar: show one person's tasks…",
  summary: "Show only the tasks one person is on in the Calendar view, or everyone's again",
  description:
    "Filter the Calendar view by person: `person` is a person's name or resource id (only the tasks they are assigned to show), \"nobody\" (only tasks nobody is assigned to), or \"everyone\" to show every task again. The Calendar's header says whose tasks are showing. A way of looking, not an edit; a view saved from View ▸ Saved views… remembers it.",
  kind: "mutate",
  params: _p_calendar_showPerson,
  handler: async (args) => (await _impl()).h_calendar_showPerson(args),
});

const _p_board_setHideDates = z.object({
    hideDates: z.boolean().describe("True to hide date badges and date fields on the Board"),
  });
export type P_board_setHideDates = z.infer<typeof _p_board_setHideDates>;
register({
  name: "board.setHideDates",
  title: "Toggle dates on Board view",
  summary: "Show or hide due dates, overdue/critical indicators, and date sorting on the Board view",
  description:
    "Turn non-date simple Kanban mode on or off for the Board view. Hides due dates, overdue/critical indicators, and date sort options without modifying schedule cells.",
  kind: "mutate",
  params: _p_board_setHideDates,
  handler: async (args) => (await _impl()).h_board_setHideDates(args),
});

const _p_board_exportCsv = boardExportFilterParams;
export type P_board_exportCsv = z.infer<typeof _p_board_exportCsv>;
register({
  name: "board.exportCsv",
  title: "Export board as CSV…",
  summary: "Export the Kanban board cards and lane WIP counts to CSV",
  description:
    "Formats Kanban board lanes, swimlanes, WIP counts, dates, owners, and flags as RFC-4180 CSV, honoring active board filters.",
  kind: "read",
  params: _p_board_exportCsv,
  handler: async (args) => (await _impl()).h_board_exportCsv(args),
});

const _p_view_presentDeck = z
    .object({
      on: z.boolean().optional(),
      startAt: z.number().int().min(0).max(4).optional(),
    })
    .optional();
export type P_view_presentDeck = z.infer<typeof _p_view_presentDeck>;
register({
  name: "view.presentDeck",
  title: "Present client deck…",
  summary: "Start or stop full-screen multi-view client presentation mode",
  description: "Steps smoothly across Design Board, Design Schedule, Kanban Board, Milestone Map, and Executive Dashboard without editing chrome.",
  kind: "read",
  params: _p_view_presentDeck,
  handler: async (args) => (await _impl()).h_view_presentDeck(args),
});

const _p_board_exportPdf = boardExportFilterParams;
export type P_board_exportPdf = z.infer<typeof _p_board_exportPdf>;
register({
  name: "board.exportPdf",
  title: "Export board as PDF…",
  summary: "Print the Kanban board lanes and cards to a vector PDF",
  description:
    "Formats Kanban board lanes, swimlanes, WIP counts, dates, owners, and flags into a landscape vector PDF (base64-encoded).",
  kind: "read",
  params: _p_board_exportPdf,
  handler: async (args) => (await _impl()).h_board_exportPdf(args),
});
