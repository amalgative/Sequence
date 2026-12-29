import { NO_ARGS, register } from "./context";
import { z } from "zod";
import { CONSTRAINT_TYPES } from "../../model";

const LEVEL_OPTION_PARAMS = {
  withinFloatOnly: z
    .boolean()
    .optional()
    .describe(
      "The default (true): keep the finish date, moving tasks only within their float. False lets the project finish move — a choice, never an assumption.",
    ),
  resourceIds: z.array(z.string()).optional().describe("Which resources to consider. Omit for all of them."),
  rowIds: z
    .array(z.string())
    .optional()
    .describe("The only rows that may move. Omit for any row. Days with none of these rows booked are left alone."),
  priorityColumnId: z
    .string()
    .optional()
    .describe("The priority column. Lower sorts first and is protected; blank moves first."),
  windowFrom: z.string().optional().describe("First day to level, YYYY-MM-DD. Needs windowTo too."),
  windowTo: z.string().optional().describe("Last day to level, YYYY-MM-DD. Needs windowFrom too."),
};

let _implPromise: Promise<typeof import("../impl/editScheduleHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/editScheduleHandlers"));

register({
  name: "edit.undo",
  title: "Undo",
  summary: "Step back one change",
  description: "Step back one change.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_edit_undo(),
});

register({
  name: "edit.redo",
  title: "Redo",
  summary: "Step forward one change",
  description: "Step forward one change.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_edit_redo(),
});

const _p_row_insert = z.object({
    afterRowId: z.string().optional(),
    position: z.enum(["above", "below"]).optional(),
  });
export type P_row_insert = z.infer<typeof _p_row_insert>;
register({
  name: "row.insert",
  title: "Row",
  summary: "Add a row beside the selection, as a sibling of it",
  description:
    "Add a row beside the selection, as a sibling of it. ⚠ `position` is 'below' by default, which is what Ctrl/Cmd+Enter does. 'above' inserts before the row AND before its children — the sibling position a person means when they point at a summary row and say 'above this'.",
  kind: "mutate",
  params: _p_row_insert,
  handler: async (args) => (await _impl()).h_row_insert(args),
});

const _p_row_delete = z.object({ rowIds: z.array(z.string()).optional() });
export type P_row_delete = z.infer<typeof _p_row_delete>;
register({
  name: "row.delete",
  title: "Delete row",
  summary: "Delete rows and their whole subtrees",
  description: "Delete rows and their whole subtrees. A child never survives its parent.",
  kind: "mutate",
  params: _p_row_delete,
  handler: async (args) => (await _impl()).h_row_delete(args),
});

const _p_row_indent = z.object({ rowId: z.string().optional() });
export type P_row_indent = z.infer<typeof _p_row_indent>;
register({
  name: "row.indent",
  title: "Indent",
  summary: "Make the row a child of the one above it",
  description: "Make the row a child of the one above it. Its parent becomes a summary.",
  kind: "mutate",
  params: _p_row_indent,
  handler: async (args) => (await _impl()).h_row_indent(args),
});

const _p_row_outdent = z.object({ rowId: z.string().optional() });
export type P_row_outdent = z.infer<typeof _p_row_outdent>;
register({
  name: "row.outdent",
  title: "Outdent",
  summary: "Move the row up one level in the hierarchy",
  description: "Move the row up one level in the hierarchy.",
  kind: "mutate",
  params: _p_row_outdent,
  handler: async (args) => (await _impl()).h_row_outdent(args),
});

const _p_row_move = z
    .object({
      rowId: z.string().optional(),
      beforeRowId: z.string().optional(),
      afterRowId: z.string().optional(),
      /** ⚠ Nullable AND optional, and the two differ: `null` is the end of the sheet. */
      endOfRowId: z.string().nullable().optional(),
    })
    .refine(
      (p) =>
        [p.beforeRowId !== undefined, p.afterRowId !== undefined, p.endOfRowId !== undefined].filter(
          Boolean,
        ).length === 1,
      { message: "Give exactly one of beforeRowId, afterRowId or endOfRowId." },
    );
export type P_row_move = z.infer<typeof _p_row_move>;
register({
  name: "row.move",
  title: "Move row",
  summary: "Move a row — and its whole subtree — to a named destination, in ONE edit",
  description:
    "Move a row — and its whole subtree — to a named destination, in ONE edit. Exactly one of `beforeRowId`, `afterRowId` or `endOfRowId` says where: `beforeRowId` lands immediately above that row as a sibling of it; `afterRowId` lands after that row AND everything beneath it; `endOfRowId` appends as its last child, or as the last top-level row when it is null. ⚠ Prefer this over repeating `row.moveUp` — each one-step move is its own commit, undo step, history entry and wire diff, through intermediate orders nobody chose. ⚠ A row cannot be moved inside its own subtree; that is declined, not clamped.",
  kind: "mutate",
  params: _p_row_move,
  handler: async (args) => (await _impl()).h_row_move(args),
});

const _p_row_moveUp = z.object({ rowId: z.string().optional() });
export type P_row_moveUp = z.infer<typeof _p_row_moveUp>;
register({
  name: "row.moveUp",
  title: "Move row up",
  summary: "Move the row one position up, taking everything under it",
  description:
    "Move the row one position up, taking its subtree with it. ⚠ One STEP, expressed against the flat array — for a move to a known destination use `row.move`, which is one edit rather than a run of them.",
  kind: "mutate",
  params: _p_row_moveUp,
  handler: async (args) => (await _impl()).h_row_moveUp(args),
});

const _p_row_moveDown = z.object({ rowId: z.string().optional() });
export type P_row_moveDown = z.infer<typeof _p_row_moveDown>;
register({
  name: "row.moveDown",
  title: "Move row down",
  summary: "Move the row one position down, taking everything under it",
  description:
    "Move the row one position down, taking its subtree with it. ⚠ One STEP — see `row.move` for a destination.",
  kind: "mutate",
  params: _p_row_moveDown,
  handler: async (args) => (await _impl()).h_row_moveDown(args),
});

const _p_rows_duplicate = z.object({
    rows: z.array(z.string().min(1)).optional().describe("Row ids to copy; defaults to the selected rows"),
  });
export type P_rows_duplicate = z.infer<typeof _p_rows_duplicate>;
register({
  name: "rows.duplicate",
  title: "Duplicate",
  summary: "Copy the selected rows, and everything under a selected summary, directly below them",
  description:
    "Copy rows as one block placed directly below the last of them, at its level; a summary brings every row beneath it. The copies keep their names, values, formatting, resources and cost codes, and are selected afterwards. Links between copied rows are recreated between the copies; links to rows that were not copied are left off, so nothing outside is driven twice, and the notice says how many. Progress starts again on the copies: actual dates, remaining duration, percent complete and actual cost are cleared. Baselines, comments, attachments and Build quantity links stay with the originals. A locked row can be duplicated, and its copy is not locked. A recurring task copied with all of its occurrences (select the task) repeats on the same pattern; occurrences copied without it are ordinary tasks, and the notice says so. Give rows, or the selected rows are copied. One undo step.",
  kind: "mutate",
  params: _p_rows_duplicate,
  handler: async (args) => (await _impl()).h_rows_duplicate(args),
});

register({
  name: "schedule.read",
  title: "Read the schedule",
  summary: "Every row with its computed start, finish, float, criticality and status",
  description:
    "Every row with its computed start, finish, float, criticality and status — the whole schedule as the engine sees it.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_schedule_read(),
});

const _p_schedule_explain = z.object({ rowId: z.string().optional().describe("Defaults to the selected row") });
export type P_schedule_explain = z.infer<typeof _p_schedule_explain>;
register({
  name: "schedule.explain",
  title: "Why is this date?",
  summary: "For one row, what is driving its dates: the predecessor, the constraint, the calendar and its float",
  description:
    "For one row: the driving predecessor, the binding constraint, the calendar in force, float, the non-working days inside its span, and — where its work is paused — each pause that moved its finish, as a sentence with the dates either side. It is the answer to 'why did this move?', which is what a schedule review consists of.",
  kind: "read",
  params: _p_schedule_explain,
  handler: async (args) => (await _impl()).h_schedule_explain(args),
});

register({
  name: "schedule.checkQuality",
  title: "Run the quality check",
  // ⚠ One palette line, 130 characters — `productCopy.test.ts` measures it.
  summary: "The DCMA 14-point assessment plus Sequence's own checks — pass, fail, why a check could not run, or that you switched it off",
  description:
    "The DCMA 14-point assessment plus Sequence's own additions. Each check reports pass, fail, or notApplicable WITH the reason it could not run — a 14-point report where four points quietly scored themselves is worse than one that admits to ten. A check the person has switched off in Scheduling ▸ Quality is still returned, with the status `deselected`: that is a DIFFERENT finding from notApplicable, which means the check asked for data nobody has.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_schedule_checkQuality(),
});

register({
  name: "schedule.exportQualityCsv",
  title: "Export schedule quality scorecard (CSV)…",
  summary: "Export the DCMA 14-point and schedule health checks as RFC 4180 CSV",
  description: "Evaluates schedule health checks with active quality thresholds and formats the full scorecard and flagged row numbers as CSV.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_schedule_exportQualityCsv(),
});

register({
  name: "schedule.exportQualityPdf",
  title: "Export schedule quality scorecard (PDF)…",
  summary: "Export the DCMA 14-point and schedule health checks as a paginated vector PDF",
  description: "Evaluates schedule health checks with active quality thresholds and plots a printable vector PDF scorecard (base64-encoded).",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_schedule_exportQualityPdf(),
});

const _p_baseline_exportVarianceCsv = z.object({ baselineId: z.string().optional() });
export type P_baseline_exportVarianceCsv = z.infer<typeof _p_baseline_exportVarianceCsv>;
register({
  name: "baseline.exportVarianceCsv",
  title: "Export baseline variance scorecard (CSV)…",
  summary: "Export task-by-task variances against the active or selected baseline as CSV",
  description:
    "Computes baseline start/finish variance across non-summary tasks against the active primary baseline (or `baselineId`) and formats the scorecard as RFC-4180 CSV.",
  kind: "read",
  params: _p_baseline_exportVarianceCsv,
  handler: async (args) => (await _impl()).h_baseline_exportVarianceCsv(args),
});

const _p_baseline_exportVariancePdf = z.object({ baselineId: z.string().optional() });
export type P_baseline_exportVariancePdf = z.infer<typeof _p_baseline_exportVariancePdf>;
register({
  name: "baseline.exportVariancePdf",
  title: "Export baseline variance scorecard (PDF)…",
  summary: "Export the baseline variance scorecard and slipping tasks as a paginated vector PDF",
  description:
    "Computes baseline start/finish variance against the active primary baseline (or `baselineId`) and renders a paginated vector PDF report (base64-encoded).",
  kind: "read",
  params: _p_baseline_exportVariancePdf,
  handler: async (args) => (await _impl()).h_baseline_exportVariancePdf(args),
});

const _p_schedule_takeBaseline = z.object({
    name: z.string().min(1).describe('Something that means something in six months, e.g. "Rev C — approved 2026-03-14"'),
    takenBy: z.string().optional(),
    takenAt: z.string().optional().describe("ISO instant; defaults to now"),
  });
export type P_schedule_takeBaseline = z.infer<typeof _p_schedule_takeBaseline>;
register({
  name: "schedule.takeBaseline",
  title: "Take a baseline…",
  summary: "Freeze today's computed dates under a name",
  description:
    "Freeze today's computed dates under a name. Append-only: an existing baseline is never overwritten, because a baseline is what a delay claim is argued against.",
  kind: "mutate",
  params: _p_schedule_takeBaseline,
  handler: async (args) => (await _impl()).h_schedule_takeBaseline(args),
});

register({
  name: "schedule.listBaselines",
  title: "Baselines…",
  summary: "Every baseline on this sheet, and which one variance compares against",
  description: "Every baseline on this sheet, and which one variance compares against.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_schedule_listBaselines(),
});

const _p_schedule_setDataDate = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    apply: z
      .boolean()
      .optional()
      .describe("Accept the proposed diff and move the dates. Omit to receive the diff only."),
  });
export type P_schedule_setDataDate = z.infer<typeof _p_schedule_setDataDate>;
register({
  name: "schedule.setDataDate",
  title: "Set the data date…",
  summary: "The date all progress and variance is stated as of. Moving it re-forecasts every row still in progress",
  description:
    "The date all progress and variance is stated as of. Moving it re-forecasts every in-progress row's remainder — so it is BULK DATE MOVEMENT, which is always proposed as a diff rather than applied silently. Called normally it applies NOTHING and returns the rows that would move, largest movement first, with the project finish before and after. Pass `apply: true` to accept that diff and carry it out.",
  kind: "mutate",
  /**
   * ⚠ **The first guarded action in the product.** §3.1's `proposal` guard has
   * been implemented and tested since Phase 0 and was used by NOTHING — 71
   * actions, no guards — because levelling and scenario merge are Phase 6+.
   * This one moves dates in bulk today, and shipped as a plain mutate: an agent
   * could re-forecast an entire programme in one call with nothing shown to
   * anyone. `docs/hosting.md` §2.11 requires the server to enforce the same
   * refusal rather than trust a client that ignores it.
   */
  guard: "proposal",
  params: _p_schedule_setDataDate,
  handler: async (args) => (await _impl()).h_schedule_setDataDate(args),
});

const _p_schedule_constraint = z.object({
    type: z.enum(CONSTRAINT_TYPES),
    date: z
      .string()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Give a YYYY-MM-DD date, or omit it for asap/alap.")
      .optional()
      .describe("Required for the six dated constraints; ignored by asap and alap"),
  });
export type P_schedule_constraint = z.infer<typeof _p_schedule_constraint>;
register({
  name: "schedule.constraint",
  title: "Set a constraint…",
  summary: "Put a constraint on the selected row, such as start no earlier than a given date",
  description:
    "The eight constraints on the selected row. ⚠ `asap` and `alap` take no date and CLEAR any existing one — a constraint date with no constraint to use it is a value nothing reads. The other six require a date. ⚠ Hard constraints (start-no-later-than, finish-no-later-than, must-start-on, must-finish-on) can drive float negative, which is intended and which the quality check counts — the engine preserves it rather than clamping.",
  kind: "mutate",
  params: _p_schedule_constraint,
  handler: async (args) => (await _impl()).h_schedule_constraint(args),
});

const _p_schedule_deadline = z.object({
    date: z
      .string()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Give a YYYY-MM-DD date, or an empty string to clear it.")
      .describe("YYYY-MM-DD, or empty to clear the deadline"),
  });
export type P_schedule_deadline = z.infer<typeof _p_schedule_deadline>;
register({
  name: "schedule.deadline",
  title: "Set a deadline…",
  summary: "A date the selected row's finish must not pass. It warns rather than moving anything",
  description:
    "The deadline on the selected row — a date the finish must not pass. ⚠ It NEVER moves the schedule: unlike the eight constraints it sits beside in the menu, a deadline only raises a flag when the row finishes after it, which is why it is kept separate from constraints. Pass an empty date to clear it.",
  kind: "mutate",
  params: _p_schedule_deadline,
  handler: async (args) => (await _impl()).h_schedule_deadline(args),
});

const _p_schedule_levelPropose = z.object({
    ...LEVEL_OPTION_PARAMS,
    accept: z
      .array(z.string())
      .optional()
      .describe("Row ids from the moves: also report what applying exactly these would do. Nothing is applied."),
  });
export type P_schedule_levelPropose = z.infer<typeof _p_schedule_levelPropose>;
register({
  name: "schedule.levelPropose",
  title: "Propose levelling",
  summary: "Suggest which tasks to delay so nobody is booked beyond their capacity. Changes nothing",
  description:
    "Resolve resource over-allocation by delaying tasks — as a PROPOSAL that changes nothing. Returns each suggested move: the task, its current and proposed dates, how many working days later it starts (`delayWorkingDays`, on the task's own calendar), the over-allocation it resolves (person, day, load against capacity), its float before (`floatBefore`) and whether the move fits inside it, and how far the project finish moves if that move alone were applied (`finishImpactDays`, working days). Also the project finish before and after the whole proposal, and every over-allocated day it could NOT resolve, each with its reason in words. Levelling only ever delays; it never splits, stretches or re-rates anything. It never moves a task that has started, an occurrence of a recurring task (each keeps the date its pattern gave it — the other tasks move around it), or a task with a constraint somebody set other than start-no-earlier-than; a resource's own working calendar and leave are its capacity. Pass `accept` (row ids from the moves) to also get `selection`: the finish, the rows that would move and the conflicts left if exactly those were applied. Pass the returned `basis` to schedule.levelApply so it applies exactly what was reviewed. While a scenario is open the proposal is about the scenario.",
  kind: "read",
  params: _p_schedule_levelPropose,
  handler: async (args) => (await _impl()).h_schedule_levelPropose(args),
});

const _p_schedule_levelApply = z.object({
    ...LEVEL_OPTION_PARAMS,
    accept: z.array(z.string()).min(1).describe("Row ids from the proposal's moves. The whole set lands as ONE undo step."),
    basis: z
      .string()
      .optional()
      .describe("The proposal's `basis`. When given, nothing is applied unless a fresh proposal still has exactly those moves."),
  });
export type P_schedule_levelApply = z.infer<typeof _p_schedule_levelApply>;
register({
  name: "schedule.levelApply",
  title: "Apply levelling",
  summary: "Carry out the levelling moves you accepted, as one step you can undo",
  description:
    "Carry out the accepted moves of a levelling proposal (see schedule.levelPropose), as ONE undo step. Give the same options the proposal was made with, `accept` (row ids from its moves) and the proposal's `basis`: the proposal is made again and, if the schedule has changed so that its moves differ from the ones reviewed, nothing is applied and you are asked to propose again. Each accepted task gets a start-no-earlier-than constraint on its proposed start. Returns the moves applied, the project finish before and after them, and the over-allocated days they leave, each with its reason. On the live schedule this is an ordinary edit, shared with everyone working on it; while a scenario is open it changes only the scenario.",
  kind: "mutate",
  guard: "proposal",
  params: _p_schedule_levelApply,
  handler: async (args) => (await _impl()).h_schedule_levelApply(args),
});

const _p_schedule_level = z.object({
    ...LEVEL_OPTION_PARAMS,
    accept: z
      .array(z.string())
      .optional()
      .describe(
        "Row ids from a previous call's moves. The whole accepted set lands as ONE undo step.",
      ),
  });
export type P_schedule_level = z.infer<typeof _p_schedule_level>;
register({
  name: "schedule.level",
  title: "Level resources…",
  summary: "Resolve resource over-allocation by delaying rows. It proposes the moves rather than making them",
  description:
    "Resolve resource over-allocation by delaying rows. Called normally it applies NOTHING and returns the suggested moves — each with the row, its current and proposed dates, the over-allocation being resolved, and whether the move fits inside the row's float — plus the knock-on to the project finish and any conflict it could NOT fix, with the reason. Pass `accept` with the row ids you want to carry out. Levelling only ever delays; it never splits, stretches or re-rates anything. ⚠ The combined form of schedule.levelPropose and schedule.levelApply, kept for callers that already use it; those two add the working-day figures, a preview of a subset, and a check that the moves applied are the ones reviewed.",
  kind: "mutate",
  guard: "proposal",
  params: _p_schedule_level,
  handler: async (args) => (await _impl()).h_schedule_level(args),
});

const _p_schedule_levelReview = z.object({
    resource: z.string().optional().describe("Level only this resource — id or name."),
    selected: z.boolean().optional().describe("Only the selected tasks may move."),
    withinFloatOnly: z.boolean().optional().describe("false to start with the finish date allowed to move."),
  });
export type P_schedule_levelReview = z.infer<typeof _p_schedule_levelReview>;
register({
  name: "schedule.levelReview",
  title: "Level resources…",
  summary: "Open the levelling review: see the suggested moves, accept or reject each, then apply",
  description:
    "Open the levelling review for the schedule on screen (the scenario, while one is open). It proposes moves that clear over-allocation and shows them as ghost bars on the Gantt; the person accepts or rejects each, sees the project finish change as they do, and applies the accepted set as one undo step. Nothing changes until they apply. `resource` (id or name) levels just that person — Level this person; `selected: true` lets only the selected tasks move — Level selected tasks. `withinFloatOnly: false` starts with the finish allowed to move. Opening it changes nothing.",
  kind: "read",
  params: _p_schedule_levelReview,
  handler: async (args) => (await _impl()).h_schedule_levelReview(args),
});

const _p_row_checklist_list = z.object({ rowId: z.string().optional().describe("Row id; defaults to the selected row") });
export type P_row_checklist_list = z.infer<typeof _p_row_checklist_list>;
register({
  name: "row.checklist.list",
  title: "List row checklist",
  summary: "List checklist items for a row",
  description: "List inline checklist items and completion counts for a row (defaults to the selected row).",
  kind: "read",
  params: _p_row_checklist_list,
  handler: async (args) => (await _impl()).h_row_checklist_list(args),
});

const _p_row_checklist_add = z.object({
    rowId: z.string().optional().describe("Row id; defaults to the selected row"),
    text: z.string().min(1).describe("Checklist item text"),
  });
export type P_row_checklist_add = z.infer<typeof _p_row_checklist_add>;
register({
  name: "row.checklist.add",
  title: "Add checklist item",
  summary: "Append a checklist item to a row",
  description: "Append an inline checklist item to a row (defaults to the selected row). One undo step.",
  kind: "mutate",
  params: _p_row_checklist_add,
  handler: async (args) => (await _impl()).h_row_checklist_add(args),
});

const _p_row_checklist_toggle = z.object({
    rowId: z.string().optional().describe("Row id; defaults to the selected row"),
    itemId: z.string().min(1).describe("Checklist item id"),
    done: z.boolean().optional().describe("Explicit checked state; omit to toggle"),
  });
export type P_row_checklist_toggle = z.infer<typeof _p_row_checklist_toggle>;
register({
  name: "row.checklist.toggle",
  title: "Toggle checklist item",
  summary: "Check or uncheck a checklist item on a row",
  description: "Set or toggle a checklist item's completion state on a row. One undo step.",
  kind: "mutate",
  params: _p_row_checklist_toggle,
  handler: async (args) => (await _impl()).h_row_checklist_toggle(args),
});

const _p_row_checklist_remove = z.object({
    rowId: z.string().optional().describe("Row id; defaults to the selected row"),
    itemId: z.string().min(1).describe("Checklist item id"),
  });
export type P_row_checklist_remove = z.infer<typeof _p_row_checklist_remove>;
register({
  name: "row.checklist.remove",
  title: "Remove checklist item",
  summary: "Remove a checklist item from a row",
  description: "Delete an inline checklist item from a row. One undo step.",
  kind: "mutate",
  params: _p_row_checklist_remove,
  handler: async (args) => (await _impl()).h_row_checklist_remove(args),
});

const _p_row_checklist_applyTemplate = z.object({
    rowId: z.string().optional().describe("Row id; defaults to the selected row"),
    templateId: z.string().min(1).describe("Checklist template id (site-inspection, submittal-review, design-handoff, closeout-punch)"),
  });
export type P_row_checklist_applyTemplate = z.infer<typeof _p_row_checklist_applyTemplate>;
register({
  name: "row.checklist.applyTemplate",
  title: "Apply checklist template",
  summary: "Append reusable inspection, review, handoff, or closeout checklist steps to a row",
  description:
    "Appends a named reusable checklist template to a row (deduplicating items already present, case-insensitively). One undo step.",
  kind: "mutate",
  params: _p_row_checklist_applyTemplate,
  handler: async (args) => (await _impl()).h_row_checklist_applyTemplate(args),
});
