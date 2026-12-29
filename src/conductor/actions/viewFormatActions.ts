import { NO_ARGS, register } from "./context";
import { z } from "zod";
import { BarFillSchema } from "../../model/barFill";
import { BAR_SHAPES, MILESTONE_SHAPES } from "../../model/barShape";
import { BAR_LABEL_SLOTS, FILTER_OPERATORS, TIER_UNITS } from "../../model/view";
import { type RulesPanelTab } from "../../state/rulesPanelStore";

const STUDIO_TABS = ["item", "styles", "rules", "look"] as const satisfies readonly RulesPanelTab[];

let _implPromise: Promise<typeof import("../impl/viewFormatHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/viewFormatHandlers"));

register({
  name: "rules.list",
  title: "List formatting rules",
  summary: "The formatting rules in order, with what each matches, what it paints and whether it is on",
  description:
    "The ordered rule list, with everything a rule must state about itself: its position (order IS the semantics — first match wins per property), whether it is enabled, which properties it sets, its live match count, and ⚠ any property it sets that NEVER wins on any row it matches — shadowed by an earlier rule or by a per-bar override. A rule matching nothing is reported by its count of 0 rather than as shadowed.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_rules_list(),
});

const _p_rules_add = z.object({ name: z.string().optional() });
export type P_rules_add = z.infer<typeof _p_rules_add>;
register({
  name: "rules.add",
  title: "Add a formatting rule",
  summary: "Add a formatting rule. It starts with no conditions, which matches every row",
  description:
    "Append a rule. It starts with no conditions, which MATCHES EVERY ROW — that is how a whole sheet is painted, and a rule that matched nothing would be indistinguishable from a broken one.",
  kind: "mutate",
  params: _p_rules_add,
  handler: async (args) => (await _impl()).h_rules_add(args),
});

const _p_rules_duplicate = z.object({ rule: z.string() });
export type P_rules_duplicate = z.infer<typeof _p_rules_duplicate>;
register({
  name: "rules.duplicate",
  title: "Duplicate a rule",
  summary: "Copy a rule by name or id",
  description:
    "Copy a rule by name or id. ⚠ The copy lands directly BELOW its original and arrives DISABLED: order is the semantics, so a copy appended to the bottom would be shadowed by the rule it came from, and two identical enabled rules change nothing while looking like they should.",
  kind: "mutate",
  params: _p_rules_duplicate,
  handler: async (args) => (await _impl()).h_rules_duplicate(args),
});

const _p_rules_rename = z.object({ rule: z.string(), name: z.string() });
export type P_rules_rename = z.infer<typeof _p_rules_rename>;
register({
  name: "rules.rename",
  title: "Rename a rule",
  summary: "Give a rule a name",
  description:
    "Give a rule a name. ⚠ Names are how every other rules action refers to one, so an unnamed rule is reachable by id alone.",
  kind: "mutate",
  params: _p_rules_rename,
  handler: async (args) => (await _impl()).h_rules_rename(args),
});

const _p_rules_setCondition = z.object({
    rule: z.string(),
    combinator: z.enum(["and", "or"]).optional(),
    conditions: z
      .array(
        z.object({
          column: z.string().describe("Column name or id"),
          op: z.enum(FILTER_OPERATORS),
          value: z.unknown().optional(),
        }),
      )
      .describe("Empty matches every row"),
  });
export type P_rules_setCondition = z.infer<typeof _p_rules_setCondition>;
register({
  name: "rules.setCondition",
  title: "Set a rule's conditions",
  summary: "Replace a rule's conditions. It replaces them rather than adding to them",
  description:
    "Replace a rule's conditions. ⚠ REPLACES rather than appends — a rule's conditions are one expression, not a list you add to, and appending would silently narrow a rule every time it was called. Pass an empty list to match EVERY row, which is how a whole sheet is painted. The usual example is two conditions combined with `and`: Total Float < 5d AND Critical = false.",
  kind: "mutate",
  params: _p_rules_setCondition,
  handler: async (args) => (await _impl()).h_rules_setCondition(args),
});

const _p_rules_setFormat = z.object({
    rule: z.string(),
    background: z.string().nullable().optional().describe("Row background, e.g. #f5b301"),
    textColor: z.string().nullable().optional(),
    bold: z.boolean().nullable().optional(),
    italic: z.boolean().nullable().optional(),
    barFill: BarFillSchema.nullable().optional().describe("A solid colour string or a gradient/hatch/pattern fill object"),
    barStroke: z.string().nullable().optional(),
    barStrokeWidth: z.number().nullable().optional(),
    barDash: z.array(z.number()).nullable().optional(),
    barHeight: z.number().nullable().optional().describe("A FRACTION of the row; above 1 grows the row"),
    barOpacity: z.number().nullable().optional(),
    barLabel: z.string().nullable().optional(),
    barShape: z.enum(BAR_SHAPES).nullable().optional(),
    barMilestoneShape: z.enum(MILESTONE_SHAPES).nullable().optional(),
    barCornerRadius: z.number().min(0).max(20).nullable().optional(),
    barProgressColor: z.string().nullable().optional(),
    barLabelColor: z.string().nullable().optional(),
    barShadow: z.boolean().nullable().optional(),
    barStartCap: z.enum(MILESTONE_SHAPES).nullable().optional(),
    barEndCap: z.enum(MILESTONE_SHAPES).nullable().optional(),
  });
export type P_rules_setFormat = z.infer<typeof _p_rules_setFormat>;
register({
  name: "rules.setFormat",
  title: "Set what a rule paints",
  summary: "What a rule paints. It merges with what the rule already sets",
  description:
    "Set any of the thirteen format properties on a rule. ⚠ MERGES with what the rule already sets — pass null for a property to CLEAR it, which is not the same as setting it to a falsy value: an absent property lets a later rule win it (rules resolve first-match-per-property), while a stored one blocks it forever.",
  kind: "mutate",
  params: _p_rules_setFormat,
  handler: async (args) => (await _impl()).h_rules_setFormat(args),
});

const _p_rules_scope = z.object({
    rule: z.string(),
    columns: z.array(z.string()).describe("Column names or ids; empty means the whole row"),
  });
export type P_rules_scope = z.infer<typeof _p_rules_scope>;
register({
  name: "rules.scope",
  title: "Scope a rule to columns",
  summary: "Limit a rule's cell colours to named columns instead of the whole row",
  description:
    "A rule is scoped to the whole row or to named columns. Pass column names to limit this rule's CELL properties (row colour, text colour, bold, italic) to those columns; pass none to go back to the whole row. ⚠ The BAR is always the row's and is never scoped — a bar has no column to belong to, so a rule scoped to Status still colours that row's bar.",
  kind: "mutate",
  params: _p_rules_scope,
  handler: async (args) => (await _impl()).h_rules_scope(args),
});

const _p_rules_setViews = z.object({
    rule: z.string(),
    views: z.array(z.string()).describe("Saved view names or ids; empty means all views"),
  });
export type P_rules_setViews = z.infer<typeof _p_rules_setViews>;
register({
  name: "rules.setViews",
  title: "Scope a rule to views",
  summary: "Limit a formatting rule to named saved views instead of all views",
  description:
    "Restrict a conditional formatting rule to specific saved views by view name or id, or pass an empty array to apply the rule across all views.",
  kind: "mutate",
  params: _p_rules_setViews,
  handler: async (args) => (await _impl()).h_rules_setViews(args),
});

const _p_rules_enable = z.object({ rule: z.string(), enabled: z.boolean() });
export type P_rules_enable = z.infer<typeof _p_rules_enable>;
register({
  name: "rules.enable",
  title: "Enable or disable a rule",
  summary: "Turn a rule off without deleting it, or back on",
  description:
    "Disabling is for a rule you do not want TODAY; deleting is for one that is wrong. A disabled rule keeps its position, its conditions and its match count, and contributes nothing.",
  kind: "mutate",
  params: _p_rules_enable,
  handler: async (args) => (await _impl()).h_rules_enable(args),
});

const _p_rules_move = z.object({ rule: z.string(), direction: z.enum(["up", "down"]) });
export type P_rules_move = z.infer<typeof _p_rules_move>;
register({
  name: "rules.move",
  title: "Reorder a rule",
  summary: "Move a rule up or down",
  description:
    "Move a rule up or down. ⚠ This is an EDIT to how the sheet looks, not a display preference: rules resolve first-match-per-property, so order decides which rule wins. Undoable like any other edit.",
  kind: "mutate",
  params: _p_rules_move,
  handler: async (args) => (await _impl()).h_rules_move(args),
});

const _p_rules_delete = z.object({ rule: z.string() });
export type P_rules_delete = z.infer<typeof _p_rules_delete>;
register({
  name: "rules.delete",
  title: "Delete a rule",
  summary: "Remove a rule by name or id",
  description:
    "Remove a rule by name or id. Undoable. ⚠ If you are unsure, `rules.enable` with false keeps it and its match count — disable rather than delete.",
  kind: "mutate",
  params: _p_rules_delete,
  handler: async (args) => (await _impl()).h_rules_delete(args),
});

const _p_rules_saveSet = z.object({ name: z.string() });
export type P_rules_saveSet = z.infer<typeof _p_rules_saveSet>;
register({
  name: "rules.saveSet",
  title: "Save the rules as a named standard",
  summary: "Save this sheet's rules as a named standard other sheets can use",
  description:
    "Capture this sheet's rule list as a workspace standard that can be applied to another sheet. ⚠ It is a COPY taken now: editing the sheet's rules afterwards does not change the standard, and editing the standard does not change any sheet it was already applied to.",
  kind: "mutate",
  params: _p_rules_saveSet,
  handler: async (args) => (await _impl()).h_rules_saveSet(args),
});

register({
  name: "rules.listSets",
  title: "List named rule standards",
  summary: "The workspace's saved rule standards",
  description:
    "The workspace's saved rule standards. These are workspace-level and reusable — the sheet's own rules travel in the file instead, and `rules.list` is the action for those.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_rules_listSets(),
});

const _p_rules_applySet = z.object({ set: z.string() });
export type P_rules_applySet = z.infer<typeof _p_rules_applySet>;
register({
  name: "rules.applySet",
  title: "Apply a named standard",
  summary: "Apply a saved standard. It adds its rules to this sheet rather than replacing them",
  description:
    "Apply a saved standard by name or id. ⚠ It ADDS its rules to this sheet's existing list rather than replacing it: 'a sheet that silently lost its own formatting on import would be the worst possible outcome of a helpful act'. ⚠ They are appended at the END, which is the LOWEST precedence, so where the two disagree the sheet's own rules win — the result reports how many of the arriving properties are already shadowed, because a standard that lands doing nothing should say so rather than look applied.",
  kind: "mutate",
  params: _p_rules_applySet,
  handler: async (args) => (await _impl()).h_rules_applySet(args),
});

const _p_rules_renameSet = z.object({ set: z.string(), name: z.string() });
export type P_rules_renameSet = z.infer<typeof _p_rules_renameSet>;
register({
  name: "rules.renameSet",
  title: "Rename a standard",
  summary: "Rename a saved rule standard",
  description: "Rename a saved rule standard. An empty name is refused rather than applied — a nameless standard cannot be picked out of a list.",
  kind: "mutate",
  params: _p_rules_renameSet,
  handler: async (args) => (await _impl()).h_rules_renameSet(args),
});

const _p_rules_deleteSet = z.object({ set: z.string() });
export type P_rules_deleteSet = z.infer<typeof _p_rules_deleteSet>;
register({
  name: "rules.deleteSet",
  title: "Delete a standard",
  summary: "Remove a saved rule standard from the workspace",
  description:
    "Remove a saved rule standard from the workspace. ⚠ This does NOT touch any sheet the standard was applied to — applying copies the rules in, so a sheet keeps what it was given.",
  kind: "mutate",
  params: _p_rules_deleteSet,
  handler: async (args) => (await _impl()).h_rules_deleteSet(args),
});

const _p_format_setRowStyle = z.object({
    rows: z.array(z.string()).optional().describe("Rows to style; defaults to the current selection"),
    clear: z.boolean().optional().describe("Reset all manual overrides on the target rows back to conditional rules"),
    background: z.string().nullable().optional(),
    textColor: z.string().nullable().optional(),
    bold: z.boolean().nullable().optional(),
    italic: z.boolean().nullable().optional(),
    barFill: BarFillSchema.nullable().optional(),
    barStroke: z.string().nullable().optional(),
    barStrokeWidth: z.number().nullable().optional(),
    barDash: z.array(z.number()).nullable().optional(),
    barHeight: z.number().nullable().optional(),
    barOpacity: z.number().nullable().optional(),
    barLabel: z.string().nullable().optional(),
    barShape: z.enum(BAR_SHAPES).nullable().optional(),
    barMilestoneShape: z.enum(MILESTONE_SHAPES).nullable().optional(),
    barCornerRadius: z.number().min(0).max(20).nullable().optional(),
    barProgressColor: z.string().nullable().optional(),
    barLabelColor: z.string().nullable().optional(),
    barShadow: z.boolean().nullable().optional(),
    barStartCap: z.enum(MILESTONE_SHAPES).nullable().optional(),
    barEndCap: z.enum(MILESTONE_SHAPES).nullable().optional(),
  });
export type P_format_setRowStyle = z.infer<typeof _p_format_setRowStyle>;
register({
  name: "format.setRowStyle",
  title: "Set item and bar style",
  summary: "Customize bar, row, and card styling for one or more rows (override over rules)",
  description:
    "Set or clear per-row styling properties (bar fill/gradient/hatch/pattern, shape, corner radius, border stroke/width/dash, height, opacity, shadow, progress colour, start/end caps, milestone shape, label, label colour, row background, text colour, bold, italic). Pass null for a property to clear it; pass clear: true to reset all overrides back to conditional rules. Defaults to the selected rows when `rows` is omitted.",
  kind: "mutate",
  params: _p_format_setRowStyle,
  handler: async (args) => (await _impl()).h_format_setRowStyle(args),
});

const _p_format_copy = z.object({
    row: z.string().optional().describe("The row to copy from; the selected row if omitted"),
    column: z.string().optional().describe("A column of that row, to copy a cell's formatting; omit for the whole row"),
    wholeRow: z.boolean().optional().describe("Copy the whole row's formatting, bar included, even with a cell selected"),
    sticky: z.boolean().optional().describe("Keep applying until stopped, instead of once"),
  });
export type P_format_copy = z.infer<typeof _p_format_copy>;
register({
  name: "format.copy",
  title: "Copy formatting",
  summary: "Pick up a cell's or a row's own formatting, to apply to the next rows you click",
  description:
    "Pick up the OWN formatting of a cell or a row — its manual override, never a conditional formatting rule — so the next rows clicked (or format.paste) take it. A cell gives what a cell shows: fill, text colour, bold and italic. A row gives all of that and the bar's style too. Give `row` and `column` for a cell, `row` alone for a whole row; with neither, the selection decides — whole rows if rows are selected whole or the range spans every column shown, otherwise the active cell. `wholeRow: true` takes the active cell's whole row. Single-use: the first paste spends it. `sticky: true` keeps it until format.stop (Esc on screen). Nothing on the sheet changes until a paste.",
  kind: "mutate",
  params: _p_format_copy,
  handler: async (args) => (await _impl()).h_format_copy(args),
});

const _p_format_paste = z.object({
    rows: z.array(z.string()).optional().describe("The rows to format; the selected rows if omitted"),
  });
export type P_format_paste = z.infer<typeof _p_format_paste>;
register({
  name: "format.paste",
  title: "Paste formatting",
  summary: "Apply the copied formatting to rows",
  description:
    "Apply the formatting format.copy picked up to `rows` (the selected rows if omitted), as ONE undo step. The target's own formatting in scope is REPLACED, not merged: a property the source did not set is removed from the target, so copying from a plain row clears. A cell's formatting replaces the target row's fill, text colour, bold and italic and leaves its bar alone; a row's replaces everything, bar included. Conditional formatting rules are never changed — a rule still colours whatever the pasted formatting leaves unset. Locked rows are skipped and counted. Unless the copy was sticky, the first paste that reaches an unlocked row ends it.",
  kind: "mutate",
  params: _p_format_paste,
  handler: async (args) => (await _impl()).h_format_paste(args),
});

register({
  name: "format.stop",
  title: "Stop copying formatting",
  summary: "Put the copied formatting down without applying it",
  description: "End Copy formatting — single-use or sticky — without applying it anywhere. Esc does the same on screen.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_format_stop(),
});

const _p_view_timescale = z.object({
    upper: z.enum(TIER_UNITS).optional().describe("The coarse band; omit both for auto"),
    lower: z.enum(TIER_UNITS).optional(),
  });
export type P_view_timescale = z.infer<typeof _p_view_timescale>;
register({
  name: "view.timescale",
  title: "Timescale columns",
  summary: "Fix the timescale columns down the Gantt, or go back to choosing them automatically",
  description:
    "Fix the timescale tier pair — the columns down the Gantt — or pass no pair to go back to AUTO. ⚠ Auto is the default and picks a pair from the zoom so the header degrades gracefully; this is the escape hatch for a reader who wants weeks on a year-long schedule whatever the density heuristic says. Pairs only: a header reading `day / month` is nonsense. Captured by a saved view.",
  kind: "mutate",
  params: _p_view_timescale,
  handler: async (args) => (await _impl()).h_view_timescale(args),
});

const _p_view_splitRatio = z.object({
    ratio: z
      .number()
      .min(0)
      .max(1)
      .optional()
      .describe("0 = timeline only, 1 = grid only; omit to restore the default"),
  });
export type P_view_splitRatio = z.infer<typeof _p_view_splitRatio>;
register({
  name: "view.splitRatio",
  title: "Split the schedule pane",
  summary: "Where the divider sits between the grid and the Gantt",
  description:
    "The divider, as the fraction of the width the GRID takes — 1 is grid only, 0 is the standalone Gantt, and omitting the ratio restores the default. ⚠ Deliberately NOT clamped away from the extremes: the divider can be taken to either end, and that is how the one-pane layouts are made. Captured by a saved view.",
  kind: "mutate",
  params: _p_view_splitRatio,
  handler: async (args) => (await _impl()).h_view_splitRatio(args),
});

const _p_view_columnVisible = z.object({
    column: z.string().describe("A column id or its exact name"),
    visible: z.boolean().describe("false to hide it, true to show it again"),
  });
export type P_view_columnVisible = z.infer<typeof _p_view_columnVisible>;
register({
  name: "view.columnVisible",
  title: "Show or hide a column",
  summary: "Hide a column without deleting it, or show it again",
  description:
    "Hide a column without deleting it, or show a hidden one again. ⚠ A COMMIT, not view state: column visibility lives on the sheet and travels with the file, so it undoes like any other edit and a saved view restores it. ⚠ Refused for the last visible column, and for the first column, which holds each row's name. ⚠ Showing is the only way to see a column that ships hidden — the constraint block, the progress columns and the variances all do.",
  kind: "mutate",
  params: _p_view_columnVisible,
  handler: async (args) => (await _impl()).h_view_columnVisible(args),
});

const _p_view_freezeColumns = z.object({ count: z.number().int().min(0) });
export type P_view_freezeColumns = z.infer<typeof _p_view_freezeColumns>;
register({
  name: "view.freezeColumns",
  title: "Freeze leading columns",
  summary: "Keep the leading columns in view while the rest scroll",
  description:
    "Keep a count of leading columns visible while the rest scroll, in the Grid and beside the Gantt. ⚠ CLAMPED to leave at least one column scrollable: freezing every column looks exactly like a grid that has stopped responding to horizontal scroll, and the way out is not discoverable. The clamped value is returned, so a caller asking for more is told what it got.",
  kind: "mutate",
  params: _p_view_freezeColumns,
  handler: async (args) => (await _impl()).h_view_freezeColumns(args),
});

const _p_view_rowHeight = z.object({ px: z.number() });
export type P_view_rowHeight = z.infer<typeof _p_view_rowHeight>;
register({
  name: "view.rowHeight",
  title: "Row height",
  summary: "Row height for the grid and the Gantt together — they are one view and share it",
  description:
    "Row height in pixels for the grid AND the Gantt — they are one view and share it. Clamped to a sensible range; out-of-range values are clamped rather than refused.",
  kind: "mutate",
  params: _p_view_rowHeight,
  handler: async (args) => (await _impl()).h_view_rowHeight(args),
});

const _p_view_barLabel = z.object({
    slot: z.enum(BAR_LABEL_SLOTS),
    column: z.string().optional(),
  });
export type P_view_barLabel = z.infer<typeof _p_view_barLabel>;
register({
  name: "view.barLabel",
  title: "Bar label slot",
  summary: "Put a column's value in one of the four label slots around a Gantt bar, or switch the slot off",
  description:
    "Bind one of the four bar-label slots (left, right, inside, above) to a column, or pass no column to switch it off. Accepts a column NAME or id, or '__name' for the sheet's first column whatever it is called. A slot bound to a formula column shows the formula's result.",
  kind: "mutate",
  params: _p_view_barLabel,
  handler: async (args) => (await _impl()).h_view_barLabel(args),
});

const _p_view_setBoardWipLimit = z.object({
    column: z.string(),
    lane: z.string(),
    limit: z.number().int().min(0).nullable().optional(),
  });
export type P_view_setBoardWipLimit = z.infer<typeof _p_view_setBoardWipLimit>;
register({
  name: "view.setBoardWipLimit",
  title: "Board WIP limit",
  summary: "Set or clear a soft WIP card limit on a board lane",
  description:
    "Set a soft work-in-progress card threshold on one lane of a grouping column, or pass no limit (or 0) to clear it. Accepts a column NAME or id and a lane key or label. Exceeding the limit highlights the lane as a soft warning without blocking card moves. Captured by a saved view.",
  kind: "mutate",
  params: _p_view_setBoardWipLimit,
  handler: async (args) => (await _impl()).h_view_setBoardWipLimit(args),
});

const _p_view_setBoardFields = z.object({
    columns: z.array(z.string()).describe("Column names or ids to show on Board cards; empty resets to default"),
  });
export type P_view_setBoardFields = z.infer<typeof _p_view_setBoardFields>;
register({
  name: "view.setBoardFields",
  title: "Board card fields",
  summary: "Choose which columns appear on cards in the Board view",
  description:
    "Configure the ordered list of columns displayed on Board view cards by column names or ids. Pass an empty array to restore the default first two visible non-grouping columns. Refuses unknown column names. Captured by a saved view.",
  kind: "mutate",
  params: _p_view_setBoardFields,
  handler: async (args) => (await _impl()).h_view_setBoardFields(args),
});

const _p_format_openStudio = z.object({
    tab: z.enum(STUDIO_TABS).optional().describe("Target section tab: item, styles, rules, or look"),
  });
export type P_format_openStudio = z.infer<typeof _p_format_openStudio>;
register({
  name: "format.openStudio",
  title: "Open formatting & styles studio",
  summary: "Open the Formatting & Styles studio panel on a chosen section tab",
  description:
    "Opens the Formatting & Styles panel and switches to the requested section (`item`, `styles`, `rules`, or `look`).",
  kind: "read",
  params: _p_format_openStudio,
  handler: async (args) => (await _impl()).h_format_openStudio(args),
});

register({
  name: "format.listStyles",
  title: "List saved formatting styles",
  summary: "List built-in and custom row/bar formatting styles",
  description: "Returns all built-in and workspace-saved formatting styles available to apply to rows or rules.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_format_listStyles(),
});

const _p_format_saveStyle = z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    category: z.string().optional(),
    row: z.string().optional().describe("Row id to copy style from when format is omitted"),
    format: z.record(z.unknown()).optional(),
  });
export type P_format_saveStyle = z.infer<typeof _p_format_saveStyle>;
register({
  name: "format.saveStyle",
  title: "Save formatting style",
  summary: "Save the selected row's formatting or an explicit RowFormat as a reusable named style",
  description:
    "Creates or updates a reusable workspace style from either explicit format properties or the currently selected row's effective formatting.",
  kind: "mutate",
  params: _p_format_saveStyle,
  handler: async (args) => (await _impl()).h_format_saveStyle(args),
});

const _p_format_deleteStyle = z.object({
    style: z.string().min(1).describe("Custom style id or name"),
  });
export type P_format_deleteStyle = z.infer<typeof _p_format_deleteStyle>;
register({
  name: "format.deleteStyle",
  title: "Delete custom formatting style",
  summary: "Delete a custom workspace formatting style by name or id",
  description: "Removes a user-created style from the workspace library (built-in presets are kept).",
  kind: "mutate",
  params: _p_format_deleteStyle,
  handler: async (args) => (await _impl()).h_format_deleteStyle(args),
});

const _p_format_applyStyle = z.object({
    style: z.string().min(1).describe("Style name or id"),
    rows: z.array(z.string()).optional(),
  });
export type P_format_applyStyle = z.infer<typeof _p_format_applyStyle>;
register({
  name: "format.applyStyle",
  title: "Apply formatting style to rows",
  summary: "Apply a built-in or saved formatting style to selected rows",
  description:
    "Applies a named style preset (by id or name) to the specified `rows` or currently selected rows as a bar/row override.",
  kind: "mutate",
  params: _p_format_applyStyle,
  handler: async (args) => (await _impl()).h_format_applyStyle(args),
});
