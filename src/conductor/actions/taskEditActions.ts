import { register } from "./context";
import { z } from "zod";
import { RELATIONSHIP_TYPES } from "../../model";
import { HAMMOCK_ENDS } from "../../model/hammockCell";

const progressParams = z.object({
  rowIds: z.array(z.string()).optional().describe("Defaults to the selected rows"),
  today: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe("The date to record against when the sheet has no data date. Defaults to today"),
});

let _implPromise: Promise<typeof import("../impl/taskEditHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/taskEditHandlers"));

const _p_row_markComplete = progressParams;
export type P_row_markComplete = z.infer<typeof _p_row_markComplete>;
register({
  name: "row.markComplete",
  title: "Mark complete",
  summary: "Record the selected rows as finished, with actual dates as of the data date or today",
  description:
    "Record rows as finished. Each unfinished task gets an actual start (its existing one, else its current start — or the data date if that is earlier) and an actual finish of the data date (today when the sheet has no data date) — or its current finish if that is earlier, so a task planned to end last month is recorded as ending then — never before its start. A milestone's actual start and finish are its own date, no later than the data date. Physical percent complete becomes 100% where that column exists. A summary row marks its unfinished tasks. Rows already finished are left exactly as they are, and locked rows are skipped. Give `rowIds`, or the selected rows. One undo step for all of them.",
  kind: "mutate",
  params: _p_row_markComplete,
  handler: async (args) => (await _impl()).h_row_markComplete(args),
});

const _p_row_markNotStarted = progressParams;
export type P_row_markNotStarted = z.infer<typeof _p_row_markNotStarted>;
register({
  name: "row.markNotStarted",
  title: "Mark not started",
  summary: "Reopen the selected rows: clear their actual dates and progress",
  description:
    "Reopen rows. Clears actual start, actual finish, remaining duration, and the duration and physical percent complete on every task that has an actual date, so the schedule plans it again from its logic. A summary row reopens its tasks. Rows with no actual dates are left alone, and locked rows are skipped. Give `rowIds`, or the selected rows. One undo step for all of them.",
  kind: "mutate",
  params: _p_row_markNotStarted,
  handler: async (args) => (await _impl()).h_row_markNotStarted(args),
});

const _p_row_split = z.object({
    row: z.string().min(1).optional().describe("The row id; defaults to the selected row"),
    at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("The first day of the pause, YYYY-MM-DD"),
    days: z.number().int().min(1).default(1).describe("How long the pause lasts, in the task's days"),
  });
export type P_row_split = z.infer<typeof _p_row_split>;
register({
  name: "row.split",
  title: "Split a task…",
  summary: "Pause a task's work on a date and resume it later, pushing its finish out",
  description:
    "Split a task: its work stops on `at` (YYYY-MM-DD, a day inside its bar) and resumes `days` days later (default 1) — working days, or calendar days on a task whose duration is elapsed (ed). The duration stays the work; the finish moves out by the pause, and what follows the task moves with it. The pause is kept relative to the task's work, so it travels with the task when the task moves. A started task pauses only its remaining work. Refused, with the reason, on a summary, a milestone, a finished task, a day before the first day's work or after the last, and a day already inside a pause. Splitting at the first day of a later piece makes the pause before it longer. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: _p_row_split,
  handler: async (args) => (await _impl()).h_row_split(args),
});

const _p_row_unsplit = z.object({
    row: z.string().min(1).optional().describe("The row id; defaults to the selected row"),
    index: z.number().int().min(0).optional().describe("Which pause, from 0; every pause when left out"),
  });
export type P_row_unsplit = z.infer<typeof _p_row_unsplit>;
register({
  name: "row.unsplit",
  title: "Remove a split…",
  summary: "Close a pause in a task, or every pause, so the work runs straight through",
  description:
    "Remove a pause from a split task. `index` is which pause, counting from 0 in the order they fall; leave it out to remove every pause. The finish comes back in by the pause, and what follows the task moves with it. Refused when the task has no pause or no pause with that number. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: _p_row_unsplit,
  handler: async (args) => (await _impl()).h_row_unsplit(args),
});

const _p_row_setSplit = z.object({
    row: z.string().min(1).optional().describe("The row id; defaults to the selected row"),
    index: z.number().int().min(0).describe("Which pause, from 0"),
    days: z.number().int().min(1).describe("The pause's new length, in the task's days"),
  });
export type P_row_setSplit = z.infer<typeof _p_row_setSplit>;
register({
  name: "row.setSplit",
  title: "Change a pause's length…",
  summary: "Make one pause in a split task longer or shorter",
  description:
    "Set how long one pause in a split task lasts: `days` days (at least 1 — remove the split to close it), in the task's days. `index` is which pause, counting from 0 in the order they fall. The finish and what follows the task move by the difference. Dragging a later piece of a split bar does the same. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: _p_row_setSplit,
  handler: async (args) => (await _impl()).h_row_setSplit(args),
});

const _p_row_setHammock = z.object({
    row: z.string().min(1).optional().describe("The row id to make a hammock; defaults to the selected row"),
    startRow: z.string().min(1).describe("The row id anchoring the hammock's start"),
    startEnd: z.enum(HAMMOCK_ENDS).default("start").describe("Whether to anchor to startRow's start or finish"),
    finishRow: z.string().min(1).describe("The row id anchoring the hammock's finish"),
    finishEnd: z.enum(HAMMOCK_ENDS).default("finish").describe("Whether to anchor to finishRow's start or finish"),
  });
export type P_row_setHammock = z.infer<typeof _p_row_setHammock>;
register({
  name: "row.setHammock",
  title: "Set hammock endpoints…",
  summary: "Bind a hammock / level-of-effort row so its span tracks two other rows",
  description:
    "Bind a hammock row (`row`, defaulting to the selected row) so its start tracks `startRow` (`startEnd`: start or finish, default start) and its finish tracks `finishRow` (`finishEnd`: start or finish, default finish). Its duration becomes derived and calendar-aware, and it cannot drive other rows or form a cycle. One undo step.",
  kind: "mutate",
  params: _p_row_setHammock,
  handler: async (args) => (await _impl()).h_row_setHammock(args),
});

const _p_row_clearHammock = z.object({
    row: z.string().min(1).optional().describe("The hammock row id; defaults to the selected row"),
  });
export type P_row_clearHammock = z.infer<typeof _p_row_clearHammock>;
register({
  name: "row.clearHammock",
  title: "Clear hammock",
  summary: "Unbind a hammock row and convert it back into an ordinary task",
  description:
    "Remove a row's hammock endpoint binding so it returns to being an ordinary task with an authored duration. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: _p_row_clearHammock,
  handler: async (args) => (await _impl()).h_row_clearHammock(args),
});

const _p_row_link = z.object({
    from: z.string().min(1).describe("The predecessor's row id"),
    to: z.string().min(1).describe("The successor's row id — the row that gains the predecessor"),
    type: z.enum(RELATIONSHIP_TYPES).default("FS"),
    lagDays: z.number().int().default(0).describe("Lag in working days; negative is a lead"),
  });
export type P_row_link = z.infer<typeof _p_row_link>;
register({
  name: "row.link",
  title: "Link two rows…",
  summary: "Make one row depend on another, finish-to-start unless you say otherwise",
  description:
    "Add a dependency: `to` depends on `from` (from is the predecessor). Type defaults to FS and lag to 0 days. Refused, with the reason, when it would link a row to itself, touch a summary (a summary's dates come from its children, so logic on it is ignored), duplicate an existing link between the two, or make a loop. One undo step. The Gantt's link drag and its bar menu's Link to… apply the same rule.",
  kind: "mutate",
  params: _p_row_link,
  handler: async (args) => (await _impl()).h_row_link(args),
});

const _p_row_unlink = z.object({
    from: z.string().min(1).describe("The predecessor's row id"),
    to: z.string().min(1).describe("The successor's row id"),
  });
export type P_row_unlink = z.infer<typeof _p_row_unlink>;
register({
  name: "row.unlink",
  title: "Remove a link…",
  summary: "Remove the dependency between two rows",
  description:
    "Remove the dependency `from` → `to` (from is the predecessor), whatever its type and lag. Refused when the two are not linked. One undo step. The Gantt bar menu's Unlink lists a row's links both ways and calls this.",
  kind: "mutate",
  params: _p_row_unlink,
  handler: async (args) => (await _impl()).h_row_unlink(args),
});

const _p_row_nudge = z.object({
    days: z
      .number()
      .int()
      .refine((d) => d !== 0, "Give a non-zero number of days.")
      .describe("Whole days; negative moves earlier"),
    rowId: z.string().optional().describe("Defaults to the selected row"),
  });
export type P_row_nudge = z.infer<typeof _p_row_nudge>;
register({
  name: "row.nudge",
  title: "Move a bar by days…",
  summary: "Move the selected bar earlier or later by whole days, exactly as dragging it would",
  description:
    "Move a row's bar by `days` (negative is earlier) through the SAME rules as dragging it on the Gantt: an unstarted auto-scheduled row gains a start-no-earlier-than constraint (or the drag constraint the settings choose) and what follows it moves by logic; a manual row's start moves; a started row moves its actual start and a finished row both actuals; a move earlier stops at the earliest date its logic allows, and an actual date stops at the data date (today without one) — the result says which. A summary is refused. One undo step, and the app shows a notice with Undo. `rowId` defaults to the selected row; with no `rowId` and several rows selected, every selected row moves together, as `rows.move` does.",
  kind: "mutate",
  params: _p_row_nudge,
  handler: async (args) => (await _impl()).h_row_nudge(args),
});

const _p_row_resize = z.object({
    days: z
      .number()
      .int()
      .refine((d) => d !== 0, "Give a non-zero number of days.")
      .describe("Whole working days; negative makes it shorter"),
    rowId: z.string().optional().describe("Defaults to the selected row"),
  });
export type P_row_resize = z.infer<typeof _p_row_resize>;
register({
  name: "row.resize",
  title: "Lengthen or shorten a task by days…",
  summary: "Make the selected task longer or shorter by whole working days, exactly as dragging its end would",
  description:
    "Change a task's length by `days` working days (negative is shorter) through the SAME rules as dragging the end of its bar on the Gantt or its span on the Calendar: an unstarted or started task's duration changes (an elapsed duration stays elapsed, a duration in hours keeps its hours, and nothing goes below one day), and what follows it moves by logic; a finished task's actual finish moves instead, never before its actual start or past the data date (today without one). A summary is refused (its dates come from its children), and so is a milestone (it has no length). One undo step, and the app shows a notice with Undo. `rowId` defaults to the selected row. The Calendar's Alt+Shift+= / - (Option on a Mac) run this.",
  kind: "mutate",
  params: _p_row_resize,
  handler: async (args) => (await _impl()).h_row_resize(args),
});

const _p_rows_move = z.object({
    days: z
      .number()
      .int()
      .refine((d) => d !== 0, "Give a non-zero number of days.")
      .describe("Whole days; negative moves earlier"),
    rows: z.array(z.string().min(1)).optional().describe("Row ids to move; defaults to the selected rows"),
  });
export type P_rows_move = z.infer<typeof _p_rows_move>;
register({
  name: "rows.move",
  title: "Move several bars by days…",
  summary: "Move every selected bar earlier or later by the same whole days, as dragging them together would",
  description:
    "Move several rows' bars by the same `days` (negative is earlier) in one step, each by the rule that fits it — the same rules as dragging one bar: an unstarted auto-scheduled row gains a start-no-earlier-than constraint (or the drag constraint the settings choose) and what follows it moves by logic; a manual row's start moves; a started row moves its actual start and a finished row both actuals. Each row stops at its own limit — a move earlier at the earliest date its logic allows, an actual date at the data date (today without one). Summaries and locked rows are skipped. One undo step for all of them, and one notice that says how many moved and which stopped or were skipped, and why. `rows` defaults to the selected rows; one row behaves exactly as `row.nudge`.",
  kind: "mutate",
  params: _p_rows_move,
  handler: async (args) => (await _impl()).h_rows_move(args),
});

const _p_rows_link = z.object({
    rows: z.array(z.string().min(1)).optional().describe("Row ids to chain, in order; defaults to the selected rows as shown"),
    type: z.enum(RELATIONSHIP_TYPES).default("FS").describe("The relationship type of every link; FS unless you say otherwise"),
    lagDays: z.number().int().default(0).describe("Lag on every link in working days; negative is a lead"),
  });
export type P_rows_link = z.infer<typeof _p_rows_link>;
register({
  name: "rows.link",
  title: "Link selected tasks",
  summary: "Chain the selected tasks one after another, finish-to-start, in the order shown",
  description:
    "Link the selected tasks into a chain in the order the schedule shows them, top to bottom — not the order they were clicked: each task becomes the predecessor of the next (A then B then C). Type defaults to FS (finish-to-start) and lag to 0 working days. Summary rows are left out of the chain, because a summary's dates come from its tasks and the schedule ignores links on one. A neighbouring pair that is already linked, by any type, is left as it is and counted. A locked task is skipped and named. If any new link would make a loop, nothing is linked and the reason names the two tasks. Refused when fewer than two tasks are selected. One undo step for every link, and one notice saying how many were linked. `rows` (row ids, in the order to chain them) defaults to the selected rows as shown. `Mod+L`.",
  kind: "mutate",
  params: _p_rows_link,
  handler: async (args) => (await _impl()).h_rows_link(args),
});

const _p_rows_unlink = z.object({
    rows: z.array(z.string().min(1)).optional().describe("Row ids whose links to each other are removed; defaults to the selected rows as shown"),
  });
export type P_rows_unlink = z.infer<typeof _p_rows_unlink>;
register({
  name: "rows.unlink",
  title: "Unlink selected tasks",
  summary: "Remove every link between the selected tasks, keeping their links to other tasks",
  description:
    "Remove every link BETWEEN the selected tasks, in either direction and of any type or lag — whether or not the two are next to each other. Links from a selected task to a task outside the selection, or from outside into it, are kept. A link into a locked task is kept and named. Refused when fewer than two tasks are selected, or when none of them are linked to each other. One undo step, and one notice saying how many links were removed. `rows` (row ids) defaults to the selected rows as shown. `Mod+Shift+U`.",
  kind: "mutate",
  params: _p_rows_unlink,
  handler: async (args) => (await _impl()).h_rows_unlink(args),
});

const _p_comment_list = z.object({
    rowId: z.string().optional(),
    scenarioId: z.string().optional().describe("A scenario id or name: that scenario's conversation."),
    all: z.boolean().optional().describe("Every thread, row-level and sheet-level."),
  });
export type P_comment_list = z.infer<typeof _p_comment_list>;
register({
  name: "comment.list",
  title: "Read comments",
  summary: "Read a row's conversation, or the sheet-level one",
  description:
    "The comment threads. Give `rowId` for one row's conversation; omit it for the SHEET-level conversation, which is a distinct thread rather than 'all comments'. Give `scenarioId` for a shared scenario's conversation — with `rowId`, one of its tasks' (a scenario task's thread is its own, apart from the live task's). ⚠ Pass `all: true` for every thread on the schedule. ⚠ Resolved threads are returned and marked, never hidden — they are kept, collapsed.",
  kind: "read",
  params: _p_comment_list,
  handler: async (args) => (await _impl()).h_comment_list(args),
});

const _p_comment_add = z.object({
    rowId: z.string().nullable().optional(),
    scenarioId: z.string().optional().describe("A shared scenario's id or name: comment on its conversation."),
    parentId: z.string().nullable().optional(),
    body: z.string().min(1),
    at: z.number().int().nonnegative().describe("Epoch ms. ⚠ Supplied, never Date.now()."),
    author: z.string().optional().describe("Defaults to the configured identity."),
  });
export type P_comment_add = z.infer<typeof _p_comment_add>;
register({
  name: "comment.add",
  title: "Post a comment",
  summary: "Post a comment on a row or on the sheet, optionally as a reply",
  description:
    "Add a comment. Give `rowId` to comment on a row, or omit it for the sheet-level conversation. Give `scenarioId` to comment on a SHARED scenario — on the scenario as a whole, or with `rowId` on one of its tasks; everyone the scenario is shared with sees it, and an @mention there notifies without granting anything. `parentId` makes it a reply. ⚠⚠ On a row of the schedule, an @mention GRANTS the mentioned person sight of that row — recorded, attributed and revocable, and it appears wherever permissions are listed. ⚠ A commenter cannot mention somebody into a row they cannot see themselves. ⚠ `at` is supplied, never read from a clock, so the model stays reproducible.",
  kind: "mutate",
  params: _p_comment_add,
  handler: async (args) => (await _impl()).h_comment_add(args),
});

const _p_comment_resolve = z.object({
    id: z.string().min(1),
    resolved: z.boolean().default(true),
    at: z.number().int().nonnegative(),
    actor: z.string().optional(),
  });
export type P_comment_resolve = z.infer<typeof _p_comment_resolve>;
register({
  name: "comment.resolve",
  title: "Resolve or reopen a thread",
  summary: "Resolve a thread or reopen it",
  description:
    "Resolve or unresolve a comment thread. ⚠ A thread is resolved when its ROOT is, not when every reply is — resolving a reply is meaningless and is refused. ⚠ Resolved threads are RETAINED and collapsed, never deleted.",
  kind: "mutate",
  params: _p_comment_resolve,
  handler: async (args) => (await _impl()).h_comment_resolve(args),
});

const _p_comment_exportCsv = z.object({
    rowId: z.string().nullable().optional(),
    search: z.string().optional(),
    author: z.string().optional(),
    includeResolved: z.boolean().default(true),
  });
export type P_comment_exportCsv = z.infer<typeof _p_comment_exportCsv>;
register({
  name: "comment.exportCsv",
  title: "Export comments as CSV…",
  summary: "Export schedule and row comment threads as RFC-4180 CSV",
  description:
    "Formats active (or resolved, when `includeResolved: true`) schedule/row comments as CSV with columns ID, Scope, Row, Author, Created At, Status, Parent ID, and Body. Supports optional `search`, `author`, and `rowId` filters.",
  kind: "read",
  params: _p_comment_exportCsv,
  handler: async (args) => (await _impl()).h_comment_exportCsv(args),
});

const _p_row_bulkEdit = z.object({
    rowIds: z.array(z.string()).min(1).describe("Rows to update"),
    percentComplete: z.number().min(0).max(100).optional().describe("Physical % complete (0-100)"),
    shiftDays: z.number().int().optional().describe("Whole working days to shift rows"),
    columnId: z.string().optional().describe("Target column id for cell fill"),
    value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional().describe("Cell value to write when columnId is set"),
    resourceId: z.string().optional().describe("Workspace resource id to assign to each row"),
  });
export type P_row_bulkEdit = z.infer<typeof _p_row_bulkEdit>;
register({
  name: "row.bulkEdit",
  title: "Bulk edit rows…",
  summary: "Apply physical % complete, date shift, a cell value, or a resource assignment across multiple rows",
  description:
    "Update multiple rows at once: set physical % complete (0-100), shift bars by whole days (positive later, negative earlier), write a value to a chosen non-derived column, or assign a resource from the workspace pool.",
  kind: "mutate",
  params: _p_row_bulkEdit,
  handler: async (args) => (await _impl()).h_row_bulkEdit(args),
});
