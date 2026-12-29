import { NO_ARGS, register } from "./context";
import { ACTION_KINDS, RECURRENCES, TRIGGER_KINDS } from "../../model/automation";
import { APPROVAL_DECISIONS, APPROVAL_MODES, WORKFLOW_REQUEST_KINDS, WORKFLOW_REQUEST_STATUSES } from "../../model/workflowRequest";
import { RESOURCE_LOAD_SCOPES } from "../../model/dashboard";
import { WEEKDAY_NAMES } from "../../model/dates";
import { MONTH_BY, NTH_NAMES } from "../../model/recurrence";
import { z } from "zod";
import { UNIT_KINDS } from "../../model/assignment";
import { LOAD_UNITS } from "../../engine/resourceLoad";

const RECURRENCE_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const recurrencePatternParams = {
  every: z.enum(RECURRENCES).describe("How often: day (every working day), week or month"),
  interval: z.number().int().min(1).max(52).optional().describe("Every 1st, 2nd, 3rd… day, week or month. Default 1."),
  weekdays: z
    .array(z.enum(WEEKDAY_NAMES))
    .min(1)
    .optional()
    .describe('For a weekly pattern: the days it falls on, e.g. ["monday","wednesday"]'),
  monthBy: z.enum(MONTH_BY).optional().describe("For a monthly pattern: on a day of the month, or on the nth weekday"),
  dayOfMonth: z.number().int().min(1).max(31).optional().describe("For monthly by day: 1–31. A shorter month uses its last day."),
  nth: z.enum(NTH_NAMES).optional().describe("For monthly by weekday: first, second, third, fourth or last"),
  weekday: z.enum(WEEKDAY_NAMES).optional().describe("For monthly by weekday: which weekday"),
  start: RECURRENCE_DAY.describe("The first day it may fall on, YYYY-MM-DD"),
  count: z.number().int().min(1).optional().describe("End after this many occurrences in all"),
  until: RECURRENCE_DAY.optional().describe("Or end by this date, YYYY-MM-DD, inclusive"),
  duration: z.string().min(1).optional().describe('Each occurrence\'s duration, e.g. "1d", "2h", or "0d" for a milestone. Default 1d.'),
};

let _implPromise: Promise<typeof import("../impl/resourceAutomationHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/resourceAutomationHandlers"));

register({
  name: "resource.pool",
  title: "List the resource pool",
  summary: "Every resource in the workspace pool, with its kind, rates and capacity",
  description:
    "The workspace-level pool — every resource with its kind, rates and capacity profile. ⚠ The pool is shared across the workspace and is NOT in the .ammg, so a schedule opened from somebody else may name resources absent here.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_resource_pool(),
});

const _p_resource_setDetails = z.object({
    resource: z.string().min(1).describe("Resource id or name"),
    leadTimeDays: z.number().nonnegative().optional(),
    unitOfMeasure: z.string().optional(),
    supplier: z.string().optional(),
    tags: z.array(z.string()).optional(),
  });
export type P_resource_setDetails = z.infer<typeof _p_resource_setDetails>;
register({
  name: "resource.setDetails",
  title: "Set a resource's own details",
  summary: "A resource's own attributes — lead time, unit of measure, and the rest, by kind",
  description:
    "The per-kind attributes on a resource in the pool: mobilisation/material LEAD TIME (equipment and material), UNIT OF MEASURE and SUPPLIER (material), and SKILLS/TAGS (person). Omit a field to leave it. ⚠⚠ NOT `resource.update`, which edits an ASSIGNMENT's units and rate on a row — two different objects, and the names are one letter apart in meaning.",
  kind: "mutate",
  params: _p_resource_setDetails,
  handler: async (args) => (await _impl()).h_resource_setDetails(args),
});

const _p_resource_assignments = z.object({ rowId: z.string().optional() });
export type P_resource_assignments = z.infer<typeof _p_resource_assignments>;
register({
  name: "resource.assignments",
  title: "What is assigned",
  summary: "What is assigned to a row, or to every row, with units, rate and whether it drives the duration",
  description:
    "The assignments on a row, or on every row when none is given. Each carries its units, unit kind, rate selection, whether it drives duration, and its optional date sub-range. ⚠ A resource this workspace cannot name is reported as unknown rather than dropped.",
  kind: "read",
  params: _p_resource_assignments,
  handler: async (args) => (await _impl()).h_resource_assignments(args),
});

const _p_resource_load = z.object({
    resource: z.string().optional().describe("One resource, by id or name. Omit for every resource the schedule assigns."),
    unit: z.enum(LOAD_UNITS).optional().describe("Period length: day, week (the default) or month."),
    from: z.string().optional().describe("First day to cover, YYYY-MM-DD. Omit to start at the first loaded day."),
    to: z.string().optional().describe("Last day to cover, YYYY-MM-DD. Omit to end at the last loaded day."),
    scope: z.enum(RESOURCE_LOAD_SCOPES).optional().describe("activeSheet (default) or allProjectSheets"),
  });
export type P_resource_load = z.infer<typeof _p_resource_load>;
register({
  name: "resource.load",
  title: "Resource load over time",
  summary: "Each resource's load per day, week or month, against its capacity, with over-allocated periods flagged",
  description:
    "Each resource's load over time, in periods of a day, a week or a month: the busiest day's load in each period (percent of one full-time unit) beside the lowest capacity in it, the person-days demanded, every task contributing, and whether any day in the period is over capacity. A period is over-allocated when it holds an over-capacity day. Load counts working days only, excluding summary and finished rows. Pass scope='allProjectSheets' to aggregate demand across every scheduled sheet in this project, or omit for the active schedule only. When there is nothing to show, `blocked` says why and how to fix it.",
  kind: "read",
  params: _p_resource_load,
  handler: async (args) => (await _impl()).h_resource_load(args),
});

register({
  name: "resource.exportLoadCsv",
  title: "Export resource load as CSV…",
  summary: "Export workspace resource pool, assignments, peak load, and over-allocated days as CSV",
  description:
    "Formats the resource pool and active schedule load metrics (assignments, total person-days, peak load, peak date, over-allocated days) into RFC-4180 CSV.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_resource_exportLoadCsv(),
});

register({
  name: "resource.exportLoadXlsx",
  title: "Export resource load as XLSX…",
  summary: "Export workspace resource pool, assignments, peak load, and over-allocated days as XLSX",
  description:
    "Builds a styled .xlsx workbook (base64-encoded) summarizing the resource pool, assignments, total person-days, peak load, and over-allocated days.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_resource_exportLoadXlsx(),
});

const _p_resource_duplicate = z.object({ resourceId: z.string().min(1) });
export type P_resource_duplicate = z.infer<typeof _p_resource_duplicate>;
register({
  name: "resource.duplicate",
  title: "Duplicate resource",
  summary: "Clone a workspace resource including its rates and capacity curve",
  description: "Duplicate an existing resource in the workspace resource pool with fresh resource and rate ids.",
  kind: "mutate",
  params: _p_resource_duplicate,
  handler: async (args) => (await _impl()).h_resource_duplicate(args),
});

register({
  name: "resource.exportPoolJson",
  title: "Export resource pool JSON",
  summary: "Serialize the workspace resource pool (names, kinds, rates, capacity) as portable JSON",
  description: "Export all workspace resources, rates, and capacity curves as a portable JSON bundle.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_resource_exportPoolJson(),
});

const _p_resource_importPoolJson = z.object({ json: z.string().min(1) });
export type P_resource_importPoolJson = z.infer<typeof _p_resource_importPoolJson>;
register({
  name: "resource.importPoolJson",
  title: "Import resource pool JSON",
  summary: "Validate and append resources from JSON into the workspace pool",
  description: "Parse a JSON resource pool export ({ resources: [...] }, an array, or a single resource object) and append valid resources with fresh ids.",
  kind: "mutate",
  params: _p_resource_importPoolJson,
  handler: async (args) => (await _impl()).h_resource_importPoolJson(args),
});

const _p_view_resourceLoad = z
    .object({
      shown: z.boolean().optional().describe("true to show, false to hide; omit to toggle"),
      resource: z.string().optional().describe("Resource id or name to chart"),
      unit: z.enum(["auto", ...LOAD_UNITS]).optional(),
      mode: z.enum(["stacked", "single"]).optional(),
      scope: z.enum(RESOURCE_LOAD_SCOPES).optional(),
    })
    .strict();
export type P_view_resourceLoad = z.infer<typeof _p_view_resourceLoad>;
register({
  name: "view.resourceLoad",
  title: "Show resource load under the Gantt",
  summary: "Show or hide the resource load chart under the Gantt, and choose the resource and period it shows",
  description:
    "Show or hide the chart of resource load under the Gantt — lined up with the Gantt's own zoom and scroll, over-allocated periods in red. Omit `shown` to toggle. `resource` (id or name) chooses whose load is drawn, `unit` the period (auto follows the zoom), `mode` stacks each bar by task or draws one bar per period, `scope` picks activeSheet or allProjectSheets. A view setting only: it changes nothing in the schedule and is not saved. resource.load returns the same figures as data.",
  kind: "read",
  params: _p_view_resourceLoad,
  handler: async (args) => (await _impl()).h_view_resourceLoad(args),
});

const _p_resource_assign = z.object({
    rowId: z.string().optional(),
    resourceId: z.string(),
    units: z.number().nonnegative().optional(),
    unitKind: z.enum(UNIT_KINDS).optional(),
    rateName: z.string().optional(),
    driving: z.boolean().optional(),
    from: z.string().nullable().optional(),
    to: z.string().nullable().optional(),
  });
export type P_resource_assign = z.infer<typeof _p_resource_assign>;
register({
  name: "resource.assign",
  title: "Assign a resource",
  summary: "Put a resource from the pool onto a row",
  description:
    "Put a resource from the pool onto a row. Units are a percentage of capacity, a headcount, or fixed hours — the kind is stated, never inferred from the resource. ⚠⚠ On a row whose Duration type is Fixed Work this CHANGES THE DURATION and therefore the dates; on the default Fixed Duration it does not. ⚠ Non-driving assignments cost and load but never influence duration. ⚠ Refused when the resourcing is off for the project, and when the resource is not in the pool.",
  kind: "mutate",
  params: _p_resource_assign,
  handler: async (args) => (await _impl()).h_resource_assign(args),
});

const _p_resource_update = z.object({
    rowId: z.string().optional(),
    assignmentId: z.string().min(1),
    units: z.number().nonnegative().optional(),
    unitKind: z.enum(UNIT_KINDS).optional(),
    rateName: z.string().optional(),
    driving: z.boolean().optional(),
  });
export type P_resource_update = z.infer<typeof _p_resource_update>;
register({
  name: "resource.update",
  title: "Change an assignment",
  summary: "Change an assignment's units, rate or whether it drives the row's duration",
  description:
    "The units, unit kind, rate selection and driving flag on an existing assignment. ⚠⚠ Units and `driving` both feed the triangle, so changing either on a Fixed Work row MOVES THE DURATION — the reply says if it did. ⚠ A non-driving assignment still costs and still loads; it only stops influencing duration. ⚠ The rate is chosen by NAME because rates are effective-dated: \"standard\" is a series over time, and `rateAt` resolves it per date.",
  kind: "mutate",
  params: _p_resource_update,
  handler: async (args) => (await _impl()).h_resource_update(args),
});

const _p_resource_unassign = z.object({ rowId: z.string().optional(), assignmentId: z.string() });
export type P_resource_unassign = z.infer<typeof _p_resource_unassign>;
register({
  name: "resource.unassign",
  title: "Remove an assignment",
  summary: "Take one assignment off a row",
  description:
    "Take one assignment off a row. ⚠ On a Fixed Work row this changes the duration back. ⚠ Removing the LAST driving resource leaves the duration standing rather than stretching it — an unresourced Fixed Work row has no computable duration.",
  kind: "mutate",
  params: _p_resource_unassign,
  handler: async (args) => (await _impl()).h_resource_unassign(args),
});

const _p_resource_calendar = z.object({
    resource: z.string().min(1).describe("The person, by name or id"),
  });
export type P_resource_calendar = z.infer<typeof _p_resource_calendar>;
register({
  name: "resource.calendar",
  title: "A person's own calendar",
  summary: "The working week, hours and leave a person works to on this schedule",
  description:
    "A person's own working calendar on this schedule: which calendar it starts from, their working weekdays and hours, and their dated leave and extra working days, with how many rows currently work to it. Tasks they drive follow it, so their leave moves those tasks. A person with no calendar of their own works to the project calendar.",
  kind: "read",
  params: _p_resource_calendar,
  handler: async (args) => (await _impl()).h_resource_calendar(args),
});

const _p_resource_setCalendar = z.object({
    resource: z.string().min(1).describe("The person, by name or id"),
    base: z
      .string()
      .nullable()
      .optional()
      .describe("The calendar theirs starts from — a calendar id from schedule.calendars, or null for the project calendar"),
    workdays: z
      .array(z.enum(WEEKDAY_NAMES))
      .min(1)
      .nullable()
      .optional()
      .describe("Their own working weekdays, e.g. [\"monday\",\"tuesday\",\"wednesday\"]. null goes back to the base calendar's week."),
    hoursPerDay: z
      .number()
      .positive()
      .max(24)
      .nullable()
      .optional()
      .describe("Their own working hours a day. null goes back to the base calendar's hours."),
    clear: z.boolean().optional().describe("true removes their calendar entirely, leave included"),
  });
export type P_resource_setCalendar = z.infer<typeof _p_resource_setCalendar>;
register({
  name: "resource.setCalendar",
  title: "Set a person's working week",
  summary: "Give a person their own calendar — which calendar it starts from, their weekdays and their hours",
  description:
    "Gives a person their own working calendar on this schedule, or changes it. Choose the calendar it starts from (one of this schedule's calendars, or null for the project calendar), and optionally their own working weekdays and hours a day. Leave a field out to keep it as it is. Tasks this person drives then follow their calendar: a task with only them on it works their days, and a task several people drive works only the days they all work. A row with its own calendar keeps it. Pass clear: true to remove their calendar and return them to the project calendar.",
  kind: "mutate",
  params: _p_resource_setCalendar,
  handler: async (args) => (await _impl()).h_resource_setCalendar(args),
});

const _p_resource_addLeave = z.object({
    resource: z.string().min(1).describe("The person, by name or id"),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("First day, YYYY-MM-DD"),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Last day, YYYY-MM-DD, inclusive. Omit for one day."),
    note: z.string().optional().describe("What it is, e.g. \"Annual leave\""),
    working: z.boolean().optional().describe("true records extra working days instead of leave"),
  });
export type P_resource_addLeave = z.infer<typeof _p_resource_addLeave>;
register({
  name: "resource.addLeave",
  title: "Add leave for a person",
  summary: "Mark days a person is away — or extra days they work — so the tasks they drive follow",
  description:
    "Records dates a person is away (leave, training, a site visit elsewhere) on their own calendar, from one date to another inclusive. Tasks they drive then stop for those days and finish later; a task whose row names its own calendar keeps working, and the load chart shows the person booked on leave. Pass working: true instead to record extra days they DO work, such as a Saturday. A person with no calendar yet gets one based on the project calendar. A later entry for the same date replaces the earlier one.",
  kind: "mutate",
  params: _p_resource_addLeave,
  handler: async (args) => (await _impl()).h_resource_addLeave(args),
});

const _p_resource_removeLeave = z.object({
    resource: z.string().min(1).describe("The person, by name or id"),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("First day, YYYY-MM-DD"),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Last day, YYYY-MM-DD, inclusive. Omit for one day."),
  });
export type P_resource_removeLeave = z.infer<typeof _p_resource_removeLeave>;
register({
  name: "resource.removeLeave",
  title: "Remove a person's leave",
  summary: "Take dates off a person's leave or extra working days",
  description:
    "Removes the leave (or extra working days) recorded on a person's own calendar from one date to another inclusive, so those days follow their working week again. Dates with nothing recorded are ignored, and the answer says how many were removed.",
  kind: "mutate",
  params: _p_resource_removeLeave,
  handler: async (args) => (await _impl()).h_resource_removeLeave(args),
});

const _p_recurrence_preview = z.object(recurrencePatternParams);
export type P_recurrence_preview = z.infer<typeof _p_recurrence_preview>;
register({
  name: "recurrence.preview",
  title: "Preview a repeating pattern",
  summary: "The dates a repeating pattern would fall on, without inserting anything",
  description:
    "Works out the dates a repeating pattern falls on, on this schedule's working calendar, without changing anything. A daily pattern skips non-working days; a weekly or monthly one that falls on a non-working day moves to the next working day. Returns the dates and the pattern in words, or what is wrong with it.",
  kind: "read",
  params: _p_recurrence_preview,
  handler: async (args) => (await _impl()).h_recurrence_preview(args),
});

const _p_recurrence_create = z.object({
    name: z.string().min(1).describe("The recurring task's name, e.g. Site meeting"),
    after: z.string().optional().describe("Insert below this row id. Default: the selected row, or the end."),
    ...recurrencePatternParams,
  });
export type P_recurrence_create = z.infer<typeof _p_recurrence_create>;
register({
  name: "recurrence.create",
  title: "Recurring task",
  summary: "Insert a task that repeats — daily, weekly or monthly — as one row with its occurrences under it",
  description:
    "Inserts a recurring task: one summary row named as given, with a row under it for every occurrence of the pattern. Each occurrence is an ordinary task held on its date by a Start No Earlier Than constraint, so it can be linked, progressed, commented on and slipped by its predecessors one at a time. A daily pattern skips non-working days; a weekly or monthly one that falls on a non-working day moves to the next working day. The task goes below the selected row (or the row given), folded so it shows as one line. One undo step takes it all away.",
  kind: "mutate",
  params: _p_recurrence_create,
  handler: async (args) => (await _impl()).h_recurrence_create(args),
});

const _p_recurrence_read = z.object({ row: z.string().optional().describe("The recurring task or one of its occurrences, by row id") });
export type P_recurrence_read = z.infer<typeof _p_recurrence_read>;
register({
  name: "recurrence.read",
  title: "How a task repeats",
  summary: "A recurring task's pattern in words, and where each of its occurrences stands",
  description:
    "Describes a recurring task: its pattern in words and as fields, and each occurrence with its date and whether it has not started, started or finished. Pass the task's row or one of its occurrences; the selected row is used when none is given.",
  kind: "read",
  params: _p_recurrence_read,
  handler: async (args) => (await _impl()).h_recurrence_read(args),
});

const _p_recurrence_edit = z.object({
    row: z.string().optional().describe("The recurring task or one of its occurrences, by row id. Default: the selected row."),
    ...recurrencePatternParams,
    every: recurrencePatternParams.every.optional(),
    start: recurrencePatternParams.start.optional(),
  });
export type P_recurrence_edit = z.infer<typeof _p_recurrence_edit>;
register({
  name: "recurrence.edit",
  title: "Change how a task repeats",
  summary: "Change a recurring task's pattern; occurrences already started or finished are kept",
  description:
    "Changes how a recurring task repeats. Give only what changes — the rest of the pattern stays. Occurrences that have started or finished are kept exactly as they are and count toward an end-after total; the not-started ones are moved to the new pattern's dates after the last started one, keeping their links, comments and notes; any left over are removed and extra dates get new occurrences. One undo step reverses it.",
  kind: "mutate",
  params: _p_recurrence_edit,
  handler: async (args) => (await _impl()).h_recurrence_edit(args),
});

const _p_recurrence_stop = z.object({ row: z.string().optional().describe("The recurring task or one of its occurrences, by row id. Default: the selected row.") });
export type P_recurrence_stop = z.infer<typeof _p_recurrence_stop>;
register({
  name: "recurrence.stop",
  title: "Stop a task repeating",
  summary: "Keep a recurring task's occurrences as ordinary tasks and forget its pattern",
  description:
    "Stops a task repeating: its pattern is forgotten and every occurrence stays where it is as an ordinary task under the same summary row. Nothing moves. To remove occurrences, delete those rows.",
  kind: "mutate",
  params: _p_recurrence_stop,
  handler: async (args) => (await _impl()).h_recurrence_stop(args),
});

register({
  name: "automation.describe",
  title: "What automation can do",
  summary: "The triggers, conditions and actions a rule can use — and the ones not available here, with why",
  description:
    "The automation vocabulary. Triggers: " +
    TRIGGER_KINDS.join(", ") +
    ". Actions: " +
    ACTION_KINDS.join(", ") +
    ". Conditions are groups of filter conditions ({columnId, op, value}) combined AND/OR, read through the same value reader as conditional formatting, so derived values (Start, Finish, Total float, Critical, variance) are conditions like any column. Messages, comments and baseline names interpolate {Column name}, {row}, {rule} and {today}. Also returns what is not available in local builds (email and external form triggers) with the reason, and the row count above which a run pauses to ask.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_automation_describe(),
});

register({
  name: "automation.list",
  title: "Automation rules…",
  summary: "This sheet's automation rules, in the order they run, each read back as a sentence",
  description: "The rules on this sheet, in their stated order, each with its sentence, whether it is on, and its last run.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_automation_list(),
});

const _p_automation_save = z.object({
    id: z.string().optional().describe("Omit to create. Pass an existing rule's id to replace it in place."),
    name: z.string().min(1),
    enabled: z.boolean().optional(),
    trigger: z.record(z.string(), z.unknown()),
    conditions: z.record(z.string(), z.unknown()).optional(),
    actions: z.array(z.record(z.string(), z.unknown())),
  });
export type P_automation_save = z.infer<typeof _p_automation_save>;
register({
  name: "automation.save",
  title: "Save an automation rule…",
  summary: "Create or replace an automation rule: a trigger, conditions and actions",
  description:
    "Create or replace a rule. `trigger` is one of: {kind:'rowAdded'}; {kind:'rowChanged', columnIds?}; {kind:'valueChanged', columnId, from?, to?}; {kind:'dateReached', columnId, offsetDays?, time?}; {kind:'recurring', every:'day'|'week'|'month', weekday?, dayOfMonth?, time?, workingDaysOnly?}; {kind:'qualityCheck', check?, onlyWhenFailing?}; {kind:'datesMoved', days, measure?}. `conditions` is {combinator, groups:[{combinator, conditions:[{columnId, op, value}]}]}. `actions`, in order: alert {to:{owner, me, people}, message}; setCell {columnId, value — text, or '=formula' for its result}; assignOwner {owner}; assignResource {resourceId, units}; lockRow {locked}; comment {body}; baseline {name}; snapshot {source, sourceId}; producePack {packId}; moveRow {targetSheetId}; copyRow {targetSheetId}; createLinkedRow {targetSheetId, linkType?, lagDays?}; requestUpdate {to:{owner, me, people}, columnIds, message}; requestApproval {approvers, mode?, outcomeColumnId?, approvedValue?, rejectedValue?, lockOnApprove?, message}. Refused at save — with the loop shown — when the rule would trigger itself, directly or through other rules, or names columns, target sheets, reports or resources that do not exist. New rules go last; one undo step.",
  kind: "mutate",
  params: _p_automation_save,
  handler: async (args) => (await _impl()).h_automation_save(args),
});

const _p_automation_enable = z.object({ ruleId: z.string(), enabled: z.boolean() });
export type P_automation_enable = z.infer<typeof _p_automation_enable>;
register({
  name: "automation.enable",
  title: "Turn an automation rule on or off",
  summary: "Switch one automation rule on or off",
  description: "Turn one rule on or off; each rule is enabled individually. ⚠ Switching one ON re-checks it for loops with the rules already on, and starts its clock: occurrences while it was off are not owed. One undo step.",
  kind: "mutate",
  params: _p_automation_enable,
  handler: async (args) => (await _impl()).h_automation_enable(args),
});

const _p_automation_reorder = z.object({ ruleId: z.string(), position: z.number().int().min(1) });
export type P_automation_reorder = z.infer<typeof _p_automation_reorder>;
register({
  name: "automation.reorder",
  title: "Move an automation rule",
  summary: "Change where a rule runs in the sheet's order",
  description: "Rules run in a stated order. Move one rule to `position` (1 is first). One undo step.",
  kind: "mutate",
  params: _p_automation_reorder,
  handler: async (args) => (await _impl()).h_automation_reorder(args),
});

const _p_automation_delete = z.object({ ruleId: z.string() });
export type P_automation_delete = z.infer<typeof _p_automation_delete>;
register({
  name: "automation.delete",
  title: "Delete an automation rule",
  summary: "Remove an automation rule — its history stays",
  description: "Remove a rule. Its run history is kept, because it is the record of what the rule did. One undo step brings the rule back.",
  kind: "mutate",
  params: _p_automation_delete,
  handler: async (args) => (await _impl()).h_automation_delete(args),
});

const _p_automation_run = z.object({ ruleId: z.string() });
export type P_automation_run = z.infer<typeof _p_automation_run>;
register({
  name: "automation.run",
  title: "Run an automation rule now",
  summary: "Run one rule now, on the rows its conditions name",
  description:
    "Run a rule by hand, now, on every row its conditions match (a recurring or quality-check rule without conditions acts on the sheet only). It is an ordinary edit: one undo step, recorded in the rule's history and in the activity log. ⚠ More rows than the ask-above setting PAUSES it to ask, as any run does. A time-based rule's clock is not moved.",
  kind: "mutate",
  params: _p_automation_run,
  handler: async (args) => (await _impl()).h_automation_run(args),
});

const _p_automation_history = z.object({ ruleId: z.string().optional(), limit: z.number().int().min(1).max(500).optional() });
export type P_automation_history = z.infer<typeof _p_automation_history>;
register({
  name: "automation.history",
  title: "Automation history…",
  summary: "What automation rules did — each run, what it touched, before and after",
  description:
    "The run history, newest first: each run's cause, outcome (ran, paused, declined, skipped, stopped, failed), depth in a chain, the rows and cells it touched with before → after, what else it did (alerts, comments, baselines, snapshots) and what it could not do. `ruleId` narrows to one rule. ⚠ Undo reverses a run's edits, never its record.",
  kind: "read",
  params: _p_automation_history,
  handler: async (args) => (await _impl()).h_automation_history(args),
});

register({
  name: "automation.pending",
  title: "Automation waiting for you",
  summary: "Runs paused to ask you, and rules that came due while the app was closed",
  description: "What automation is waiting to ask: runs PAUSED because they would act on more rows than the ask-above setting (answer with automation.answer), and time-based rules that came due while the app was closed (answer with automation.catchUp). Nothing in either list has run.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_automation_pending(),
});

const _p_automation_answer = z.object({ pausedId: z.string(), run: z.boolean() });
export type P_automation_answer = z.infer<typeof _p_automation_answer>;
register({
  name: "automation.answer",
  title: "Answer a paused automation run",
  summary: "Let a paused run go ahead, or decline it",
  description: "A run that would act on more rows than the ask-above setting waits for this. `run: true` lets it act on the rows it named (still one undo step); `false` declines, and the history records that you did.",
  kind: "mutate",
  params: _p_automation_answer,
  handler: async (args) => (await _impl()).h_automation_answer(args),
});

const _p_automation_dryRun = z.object({
    ruleId: z.string().optional(),
    rule: z.unknown().optional(),
  });
export type P_automation_dryRun = z.infer<typeof _p_automation_dryRun>;
register({
  name: "automation.dryRun",
  title: "Preview / test automation rule",
  summary: "Dry-run a saved or draft automation rule to see matched rows without mutating the sheet",
  description:
    "Evaluates a saved rule (`ruleId`) or draft rule (`rule`) against the live sheet without making any edits, returning `matchedRowIds`, `matchedRows`, `wouldPause`, and a summary `note`.",
  kind: "read",
  params: _p_automation_dryRun,
  handler: async (args) => (await _impl()).h_automation_dryRun(args),
});

const _p_automation_catchUp = z.object({ run: z.array(z.string()).default([]) });
export type P_automation_catchUp = z.infer<typeof _p_automation_catchUp>;
register({
  name: "automation.catchUp",
  title: "Run rules that came due while closed",
  summary: "Answer the catch-up question: run the rules you choose, skip the rest",
  description:
    "Owner's ruling: time-based rules that came due while the app was closed are ASKED about on open, never run silently. Pass the ids of the rules to run in `run`; every other rule in the question is skipped. Both are recorded in each rule's history, and a skipped rule is not asked about again for the same occurrences.",
  kind: "mutate",
  params: _p_automation_catchUp,
  handler: async (args) => (await _impl()).h_automation_catchUp(args),
});

register({
  name: "automation.checkDue",
  title: "Run due automation rules",
  summary: "Run recurring and date rules that have come due since the last check",
  description: "The time-based triggers. Runs every enabled recurring or date-reached rule that has come due since it was last checked. The app calls this on a timer while it is open; an agent may call it too. ⚠ What came due while the app was CLOSED is not run here — it is asked about (automation.pending).",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_automation_checkDue(),
});

const _p_automation_listRequests = z.object({ status: z.enum(WORKFLOW_REQUEST_STATUSES).optional().describe("Optional status filter") });
export type P_automation_listRequests = z.infer<typeof _p_automation_listRequests>;
register({
  name: "automation.listRequests",
  title: "List update and approval requests",
  summary: "List in-app update and approval requests created by automation rules",
  description: "Lists pending and completed update and approval requests on this sheet, newest first, optionally filtered by status.",
  kind: "read",
  params: _p_automation_listRequests,
  handler: async (args) => (await _impl()).h_automation_listRequests(args),
});

const _p_automation_createRequest = z.object({
    kind: z.enum(WORKFLOW_REQUEST_KINDS).describe("update or approval"),
    rowId: z.string().min(1).describe("Target row id"),
    recipients: z.array(z.string().min(1)).default([]).describe("Recipient or approver names"),
    columnIds: z.array(z.string().min(1)).default([]).describe("Column ids editable in an update request"),
    message: z.string().min(1).describe("Prompt shown to recipients/approvers"),
    mode: z.enum(APPROVAL_MODES).default("parallel").describe("Approval order: parallel or sequential"),
    outcomeColumnId: z.string().optional().describe("Optional column to write approval outcome"),
    approvedValue: z.string().default("Approved"),
    rejectedValue: z.string().default("Rejected"),
    lockOnApprove: z.boolean().default(false),
  });
export type P_automation_createRequest = z.infer<typeof _p_automation_createRequest>;
register({
  name: "automation.createRequest",
  title: "Create update or approval request",
  summary: "Create a manual in-app update request or approval request on a row",
  description:
    "Adds a pending update request (asking recipients to fill named columns) or approval request (sequential or parallel sign-off) directly to a row.",
  kind: "mutate",
  params: _p_automation_createRequest,
  handler: async (args) => (await _impl()).h_automation_createRequest(args),
});

const _p_automate_updateRequest = z.object({
    rowId: z.string().optional().describe("Optional row id (omit to open the dialog on the selected row)"),
    recipients: z.array(z.string().min(1)).default(["Owner"]),
    columnIds: z.array(z.string().min(1)).default([]),
    message: z.string().optional(),
  });
export type P_automate_updateRequest = z.infer<typeof _p_automate_updateRequest>;
register({
  name: "automate.updateRequest",
  title: "Request an update…",
  summary: "Open the Request an Update dialog (or send an update request directly when parameters are given)",
  description:
    "Send a row update request. Without parameters (menu/toolbar/palette), opens the interactive Request an Update dialog for the selected row; with `rowId` and `message`, creates the pending update request directly.",
  kind: "mutate",
  params: _p_automate_updateRequest,
  handler: async (args) => (await _impl()).h_automate_updateRequest(args),
});

const _p_automate_approval = z.object({
    rowId: z.string().optional().describe("Optional row id (omit to open the dialog on the selected row)"),
    approvers: z.array(z.string().min(1)).default(["Project Manager"]),
    mode: z.enum(APPROVAL_MODES).default("parallel"),
    outcomeColumnId: z.string().optional(),
    approvedValue: z.string().default("Approved"),
    rejectedValue: z.string().default("Rejected"),
    lockOnApprove: z.boolean().default(true),
    message: z.string().optional(),
  });
export type P_automate_approval = z.infer<typeof _p_automate_approval>;
register({
  name: "automate.approval",
  title: "Request an approval…",
  summary: "Open the Request an Approval dialog (or send an approval request directly when parameters are given)",
  description:
    "Send a sequential or parallel row approval request. Without parameters (menu/toolbar/palette), opens the interactive Request an Approval dialog for the selected row; with `rowId` and `message`, creates the pending approval request directly.",
  kind: "mutate",
  params: _p_automate_approval,
  handler: async (args) => (await _impl()).h_automate_approval(args),
});

const _p_automation_respondUpdate = z.object({
    requestId: z.string().min(1).describe("Update request id"),
    values: z.record(z.string(), z.string()).describe("Map of requested columnId to submitted text value"),
    comment: z.string().optional().describe("Optional response comment"),
  });
export type P_automation_respondUpdate = z.infer<typeof _p_automation_respondUpdate>;
register({
  name: "automation.respondUpdate",
  title: "Submit an update request response",
  summary: "Apply requested cell values for a pending automation update request",
  description: "Submits values for the editable columns named in an in-app update request, validating each through the column type, applying them in one undo step, and marking the request completed.",
  kind: "mutate",
  params: _p_automation_respondUpdate,
  handler: async (args) => (await _impl()).h_automation_respondUpdate(args),
});

const _p_automation_respondApproval = z.object({
    requestId: z.string().min(1).describe("Approval request id"),
    approver: z.string().min(1).describe("Name of the person recording the decision"),
    decision: z.enum(APPROVAL_DECISIONS).describe("approved or rejected"),
    comment: z.string().optional().describe("Optional decision note"),
  });
export type P_automation_respondApproval = z.infer<typeof _p_automation_respondApproval>;
register({
  name: "automation.respondApproval",
  title: "Approve or reject a workflow request",
  summary: "Record an approver's decision on a pending approval request",
  description: "Records an approval or rejection for a pending workflow approval request. When decided, writes the configured outcome value and optionally locks the row.",
  kind: "mutate",
  params: _p_automation_respondApproval,
  handler: async (args) => (await _impl()).h_automation_respondApproval(args),
});

const _p_row_lock = z.object({ rowIds: z.array(z.string()).optional(), locked: z.boolean().default(true) });
export type P_row_lock = z.infer<typeof _p_row_lock>;
register({
  name: "row.lock",
  title: "Lock row",
  summary: "Lock rows so their cells cannot be edited until unlocked",
  description: "The row lock — a visible state, not a silent failure: a locked row shows a padlock and refuses cell edits, pastes and automation writes, each saying why. Give `rowIds`, or the selected row. `locked: false` unlocks. One undo step.",
  kind: "mutate",
  params: _p_row_lock,
  handler: async (args) => (await _impl()).h_row_lock(args),
});

const _p_row_unlock = z.object({ rowIds: z.array(z.string()).optional() });
export type P_row_unlock = z.infer<typeof _p_row_unlock>;
register({
  name: "row.unlock",
  title: "Unlock row",
  summary: "Unlock rows so their cells can be edited again",
  description: "Unlock rows locked by hand or by an automation rule. Give `rowIds`, or the selected row. One undo step.",
  kind: "mutate",
  params: _p_row_unlock,
  handler: async (args) => (await _impl()).h_row_unlock(args),
});
