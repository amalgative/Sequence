import { NO_ARGS, register } from "./context";
import { z } from "zod";
import { DELAY_CATEGORIES } from "../../engine/forensicDelay";
import { PERIOD_UNITS } from "../../engine/cashflow";
import { EAC_FORMULAS } from "../../model/costSettings";

const COMPARE_VERSIONS = z
  .array(z.string().min(1))
  .min(2)
  .max(4)
  .describe('Two to four versions: "current" for the current schedule, otherwise scenario ids or names. The first is the one the others are measured against.');

let _implPromise: Promise<typeof import("../impl/costScenarioHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/costScenarioHandlers"));

const _p_cost_earnedValue = z.object({
    formula: z
      .enum(EAC_FORMULAS)
      .optional()
      .describe("The selectable EAC formula. Defaults to the one chosen for this schedule (CPI-based if none was chosen)."),
  });
export type P_cost_earnedValue = z.infer<typeof _p_cost_earnedValue>;
register({
  name: "cost.earnedValue",
  title: "Earned value",
  summary: "The eleven earned-value metrics at the data date, per row and rolled up for the project",
  description:
    "The eleven metrics at the data date — PV, EV, AC, CV, SV, CPI, SPI, EAC, ETC, VAC and TCPI — per row and rolled up for the project. EV is measured on % Complete (PHYSICAL), never the duration percentage: they are separate columns, and a CPI computed from duration progress looks exactly like a CPI and is not one. Every EAC names the formula that produced it, and anything that could not be computed says why.",
  kind: "read",
  params: _p_cost_earnedValue,
  handler: async (args) => (await _impl()).h_cost_earnedValue(args),
});

register({
  name: "cost.currencies",
  title: "Show programme currencies & exchange rates",
  summary: "List the programme's base currency, exchange rates, and any unrated foreign currencies",
  description:
    "Show the active schedule's base currency, its configured exchange rates (including effective dates), foreign currencies referenced in the workspace resource pool, and any missing conversions that leave task costs indeterminate.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_cost_currencies(),
});

const _p_cost_setBaseCurrency = z.object({
    currency: z.string().regex(/^[A-Za-z]{3}$/).describe("Three-letter ISO currency code such as USD, EUR, or GBP"),
  });
export type P_cost_setBaseCurrency = z.infer<typeof _p_cost_setBaseCurrency>;
register({
  name: "cost.setBaseCurrency",
  title: "Set programme base currency",
  summary: "Set the reporting currency that multi-currency costs convert into",
  description:
    "Set the three-letter currency code used as the programme's reporting base currency for cost totals, cash flow, and earned value.",
  kind: "mutate",
  params: _p_cost_setBaseCurrency,
  handler: async (args) => (await _impl()).h_cost_setBaseCurrency(args),
});

const _p_cost_setExchangeRate = z.object({
    currency: z.string().regex(/^[A-Za-z]{3}$/).describe("Three-letter foreign currency code"),
    rateToBase: z.number().positive().describe("Units of the programme base currency per 1 unit of this currency"),
    effectiveFrom: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional()
      .describe("Optional YYYY-MM-DD effective date; omit or null for an undated baseline rate"),
  });
export type P_cost_setExchangeRate = z.infer<typeof _p_cost_setExchangeRate>;
register({
  name: "cost.setExchangeRate",
  title: "Set currency exchange rate",
  summary: "Set an exchange rate from a foreign currency to the base currency",
  description:
    "Store or update a positive exchange rate converting one foreign currency into the programme base currency, optionally effective from a given date.",
  kind: "mutate",
  params: _p_cost_setExchangeRate,
  handler: async (args) => (await _impl()).h_cost_setExchangeRate(args),
});

const _p_cost_removeExchangeRate = z.object({
    currency: z.string().regex(/^[A-Za-z]{3}$/).describe("Three-letter foreign currency code"),
    effectiveFrom: z.string().nullable().optional().describe("Specific effective date to remove, or omit to remove all entries for the currency"),
  });
export type P_cost_removeExchangeRate = z.infer<typeof _p_cost_removeExchangeRate>;
register({
  name: "cost.removeExchangeRate",
  title: "Remove currency exchange rate",
  summary: "Remove an exchange rate entry from the programme",
  description:
    "Remove a specific dated/undated exchange rate entry, or all exchange rates for a currency when no date is specified.",
  kind: "mutate",
  params: _p_cost_removeExchangeRate,
  handler: async (args) => (await _impl()).h_cost_removeExchangeRate(args),
});

register({
  name: "cost.changeSummary",
  title: "Summarize Change Control sheets",
  summary: "Roll up approved budget changes, pending changes, commitments, actuals, and revised BAC across Change Control sheets",
  description:
    "Evaluate all Change Control ledger sheets in the project, converting foreign-currency lines into the programme base currency, breaking totals down by cost code, and computing revised BAC when costing is enabled.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_cost_changeSummary(),
});

register({
  name: "cost.exportChangeSummaryCsv",
  title: "Export Change Control summary CSV",
  summary: "Export revised budget, Change Control deltas, and cost-code breakdown as CSV",
  description:
    "Serialize the project's Change Control ledger rollups (original BAC, approved budget delta, revised BAC, pending changes, committed, actual, and per-cost-code totals) as CSV text.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_cost_exportChangeSummaryCsv(),
});

register({
  name: "cost.byCode",
  title: "Cost by code",
  summary: "The same money as the WBS rollup, read up the cost-code tree instead",
  description:
    "The cost breakdown structure — the same money as the WBS rollup, read up the cost-code tree instead. Returns each code's own and rolled-up total, plus the cost that is UNCODED and the cost coded to a code this workspace does not hold. Neither is folded into a code: inventing a home for unclassified money is how a cost report comes to balance while being wrong.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_cost_byCode(),
});

const _p_schedule_scenario_new = z.object({
    name: z.string().min(1).describe("`Recovery — 6 week pull`, not `Scenario 2`."),
    at: z.string().describe("ISO instant. ⚠ Supplied, never Date.now() — the model is clock-free."),
    by: z.string().optional(),
  });
export type P_schedule_scenario_new = z.infer<typeof _p_schedule_scenario_new>;
register({
  name: "schedule.scenario.new",
  title: "New scenario…",
  summary: "Fork this schedule into a named sandbox that reschedules on its own and notifies nobody",
  description:
    "Fork this schedule into a named, sandboxed copy that reschedules independently and notifies nobody. It carries rows, columns, schedule settings and recurring tasks' patterns — not baselines, comments or history, each for a stated reason. The live sheet is untouched. While a scenario is open for editing, the fork is of that scenario as it stands.",
  kind: "mutate",
  params: _p_schedule_scenario_new,
  handler: async (args) => (await _impl()).h_schedule_scenario_new(args),
});

const _p_schedule_scenario_duplicate = z.object({
    scenarioId: z.string().min(1).describe("A scenario id or name."),
    name: z.string().optional().describe("Optional name for the copy; defaults to '<source> (copy)'."),
    at: z.string().optional().describe("ISO instant. Defaults to current ISO time."),
    by: z.string().optional(),
  });
export type P_schedule_scenario_duplicate = z.infer<typeof _p_schedule_scenario_duplicate>;
register({
  name: "schedule.scenario.duplicate",
  title: "Duplicate a scenario",
  summary: "Copy an existing scenario into a new independent scenario on this sheet",
  description:
    "Duplicate an existing scenario (or one shared with the room) into a new independent sandbox on this sheet, preserving its tasks, columns, schedule settings, and recurring patterns.",
  kind: "mutate",
  params: _p_schedule_scenario_duplicate,
  handler: async (args) => (await _impl()).h_schedule_scenario_duplicate(args),
});

const _p_schedule_scenario_diff = z.object({ scenarioId: z.string().min(1) });
export type P_schedule_scenario_diff = z.infer<typeof _p_schedule_scenario_diff>;
register({
  name: "schedule.scenario.diff",
  title: "Compare with live",
  summary: "What a scenario changed: rows added and removed, every date and cost movement, and the effect on the finish",
  description:
    "The scenario diff: rows added, rows removed, and every date AND COST movement between a scenario and the live schedule, plus the knock-on to the project finish. Reports what it could not compute rather than returning an empty diff.",
  kind: "read",
  params: _p_schedule_scenario_diff,
  handler: async (args) => (await _impl()).h_schedule_scenario_diff(args),
});

const _p_schedule_scenario_remove = z.object({ scenarioId: z.string().min(1) });
export type P_schedule_scenario_remove = z.infer<typeof _p_schedule_scenario_remove>;
register({
  name: "schedule.scenario.remove",
  title: "Discard a scenario",
  summary: "Delete a scenario and everything in it. The live schedule is untouched",
  description:
    "Delete a scenario and everything in it. ⚠ The LIVE schedule is untouched; a scenario is a fork, so discarding one throws away only the what-if. ⚠ Irreversible except by undo, and it is not merged first: anything you wanted keeping should be merged before this.",
  kind: "mutate",
  /**
   * ⚠ NOT guarded. §3.1's `proposal` guard is for bulk DATE MOVEMENT, and this
   * moves no dates in the live programme — `schedule.scenario.merge` carries the
   * guard because it writes back, and this deliberately does not.
   */
  params: _p_schedule_scenario_remove,
  handler: async (args) => (await _impl()).h_schedule_scenario_remove(args),
});

const _p_cost_allocate = z.object({
    rowId: z.string().optional(),
    allocations: z.array(z.object({ codeId: z.string().min(1), share: z.number().min(0).max(100) })),
  });
export type P_cost_allocate = z.infer<typeof _p_cost_allocate>;
register({
  name: "cost.allocate",
  title: "Split a row across cost codes",
  summary: "How one row's cost is divided between cost codes. Replaces the whole split rather than adding to it",
  description:
    "A second tree over the same money — how one row's cost is divided between cost codes. ⚠ Replaces the WHOLE split rather than adding to it: shares are read together, and an add-one-code call invites a caller to leave the total at 130% one call at a time. Pass an empty list to uncode the row. ⚠ Shares are percentages. A split that does NOT total 100 is accepted and REPORTED — an unbalanced split is reported rather than scaled, because a chart of accounts that always balances and is sometimes wrong is the worst combination available. The reply carries `total` and `balanced`.",
  kind: "mutate",
  params: _p_cost_allocate,
  handler: async (args) => (await _impl()).h_cost_allocate(args),
});

const _p_schedule_scenario_merge = z.object({
    scenarioId: z.string().min(1),
    accept: z
      .array(z.string())
      .optional()
      .describe("Row ids from a `diff` call. Omit to receive the diff without merging."),
  });
export type P_schedule_scenario_merge = z.infer<typeof _p_schedule_scenario_merge>;
register({
  name: "schedule.scenario.merge",
  title: "Merge back…",
  summary: "Merge a scenario back into the live schedule, whole or row by row, as a single undo step",
  description:
    "Merge a scenario back into the live schedule, whole or row by row. Pass `accept` with the row ids to take; the whole accepted set lands as ONE undo step. ⚠ Accepting a row the scenario ADDED inserts it, and one it REMOVED deletes it. Columns are never merged, even when every row is accepted — only schedule.scenario.adopt adds the columns a scenario made. The scenario is kept afterwards, so it can be re-diffed.",
  kind: "mutate",
  /**
   * ⚠ Guarded, because this is bulk date movement by any reading — `plan.md`
   * invariant 4 names scenario merge in the same breath as levelling, and
   * `engine/proposal.ts` was written for both.
   */
  guard: "proposal",
  params: _p_schedule_scenario_merge,
  handler: async (args) => (await _impl()).h_schedule_scenario_merge(args),
});

const _p_schedule_scenario_compare = z.object({
    versions: COMPARE_VERSIONS,
    onlyChanged: z.boolean().optional().describe("Leave out tasks that are the same in every version."),
  });
export type P_schedule_scenario_compare = z.infer<typeof _p_schedule_scenario_compare>;
register({
  name: "schedule.scenario.compare",
  title: "Compare scenarios",
  summary: "Two to four versions side by side: finish, critical path, cost, and every task that differs",
  description:
    'Compare two to four versions of the schedule side by side — "current" for the current schedule, or scenario ids or names. Returns a summary per version (finish date, the least total float on the critical path, the number of critical tasks, tasks that joined or left the critical path, the cost total and by cost code, the number of tasks that differ) and a per-task list of differences (start, finish, duration and float changes, tasks added or removed, links added or removed, cost). Everything is measured against the FIRST version. Pass onlyChanged to drop tasks that are the same in every version. A version that does not schedule says so rather than reporting nothing changed.',
  kind: "read",
  params: _p_schedule_scenario_compare,
  handler: async (args) => (await _impl()).h_schedule_scenario_compare(args),
});

const _p_view_compareScenarios = z.object({ versions: COMPARE_VERSIONS.optional() });
export type P_view_compareScenarios = z.infer<typeof _p_view_compareScenarios>;
register({
  name: "view.compareScenarios",
  title: "Compare scenarios…",
  summary: "Open the Compare scenarios view: what-if versions side by side, with Adopt",
  description:
    'Open the Compare scenarios view. With no versions it shows the current schedule beside up to three of this schedule\'s scenarios (and scenarios colleagues shared with the room); pass versions ("current", scenario ids or names, two to four) to choose. Opening it changes nothing.',
  kind: "read",
  params: _p_view_compareScenarios,
  handler: async (args) => (await _impl()).h_view_compareScenarios(args),
});

const _p_schedule_scenario_adopt = z.object({
    scenarioId: z.string().min(1).describe("A scenario id or name."),
    apply: z.boolean().optional().describe("true to adopt it; omitted, the action reports what would change and changes nothing."),
  });
export type P_schedule_scenario_adopt = z.infer<typeof _p_schedule_scenario_adopt>;
register({
  name: "schedule.scenario.adopt",
  title: "Adopt a scenario…",
  summary: "Make a scenario the current schedule — its tasks and schedule settings replace these, as one undo step",
  description:
    "Adopt a scenario: its tasks replace the current schedule's — changed tasks take the scenario's values, tasks it added are added, tasks it does not have are deleted — and its schedule settings (the data date included) come across. Columns the scenario has and the current schedule does not are added, with the scenario's values, after the column that precedes them in the scenario; existing columns are never renamed, retyped, moved or removed. This is the scenario merged back whole, so it lands as ONE undo step and the scenario is kept. Without apply:true it only reports what would change, and addsColumns names the columns it would add. ⚠ Refused when the scenario does not schedule.",
  kind: "mutate",
  guard: "proposal",
  params: _p_schedule_scenario_adopt,
  handler: async (args) => (await _impl()).h_schedule_scenario_adopt(args),
});

const _p_schedule_scenario_edit = z.object({ scenarioId: z.string().min(1).describe("A scenario id or name.") });
export type P_schedule_scenario_edit = z.infer<typeof _p_schedule_scenario_edit>;
register({
  name: "schedule.scenario.edit",
  title: "Edit a scenario…",
  summary: "Open a scenario's tasks for editing — every change goes to the scenario, never the live schedule",
  description:
    "Open a scenario for editing: its tasks come onto the grid and the Gantt, and every edit — durations, dates and constraints, links, added and deleted tasks, recurring tasks — goes to the scenario until schedule.scenario.stopEditing. The live schedule is set aside untouched; saving still saves it, with the scenario's edits kept in the file. Undo works inside the scenario on its own history. A private scenario's edits reach nobody; one you have shared with the room (schedule.scenario.share) sends each edit to your colleagues' copies. Compare and Adopt see each edit as it is made. A baseline cannot be taken while a scenario is open. A scenario a colleague shared is theirs to edit — open it to look at with schedule.scenario.view.",
  kind: "mutate",
  params: _p_schedule_scenario_edit,
  handler: async (args) => (await _impl()).h_schedule_scenario_edit(args),
});

register({
  name: "schedule.scenario.stopEditing",
  title: "Return to the live schedule",
  summary: "Stop editing the scenario and put the live schedule back; the scenario keeps its edits",
  description:
    "Stop editing the open scenario and put the live schedule back on the grid and the Gantt. The scenario keeps every edit made in it. If anything changed, the visit becomes ONE step in the live schedule's undo history, so Undo there takes the scenario's edits back and Redo restores them; nothing in the live schedule itself was changed. Refused when no scenario is open.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_schedule_scenario_stopEditing(),
});

const _p_schedule_scenario_share = z.object({
    scenarioId: z.string().min(1).describe("A scenario id or name."),
    at: z.number().int().nonnegative().optional().describe("When, epoch ms. Defaults to now."),
    asCopy: z
      .boolean()
      .optional()
      .describe(
        "Share a copy of it under a new id, named “… (copy)”, and leave the original unshared — for when a colleague already shares a scenario with the same id (two copies of one schedule carry the same scenario ids).",
      ),
  });
export type P_schedule_scenario_share = z.infer<typeof _p_schedule_scenario_share>;
register({
  name: "schedule.scenario.share",
  title: "Share a scenario with the room…",
  summary: "Share one of your scenarios with everyone in the shared schedule — they can compare it, look at it and comment on it",
  description:
    "Share one of this schedule's scenarios with the room. Everyone in the shared schedule who can see all of it gets it in their Scenarios panel: they can compare it with the current schedule, draw it as ghost bars on the Gantt, open it to look at (not to change), comment on it, and — if they may change the live schedule — adopt it. Every edit you make to it afterwards reaches them. Only you can change or unshare it. Not sent to anyone whose access is limited to some rows or columns, because a scenario is a copy of every row and column. Works offline: the share waits and is sent when the connection is back. Refused when this schedule is not shared, or when one task is too large to send.",
  kind: "mutate",
  params: _p_schedule_scenario_share,
  handler: async (args) => (await _impl()).h_schedule_scenario_share(args),
});

const _p_schedule_scenario_unshare = z.object({ scenarioId: z.string().min(1).describe("A scenario id or name.") });
export type P_schedule_scenario_unshare = z.infer<typeof _p_schedule_scenario_unshare>;
register({
  name: "schedule.scenario.unshare",
  title: "Stop sharing a scenario",
  summary: "Stop sharing one of your scenarios — it goes from your colleagues' Scenarios panels; your copy stays",
  description:
    "Stop sharing a scenario you shared. It disappears from every colleague's Scenarios panel (and closes for anyone looking at it); your own copy is untouched, and so is its conversation. Only the person who shared a scenario can unshare it. Works offline: the unshare waits and is sent when the connection is back.",
  kind: "mutate",
  params: _p_schedule_scenario_unshare,
  handler: async (args) => (await _impl()).h_schedule_scenario_unshare(args),
});

const _p_schedule_scenario_view = z.object({ scenarioId: z.string().min(1).describe("A scenario id or name.") });
export type P_schedule_scenario_view = z.infer<typeof _p_schedule_scenario_view>;
register({
  name: "schedule.scenario.view",
  title: "Look at a shared scenario",
  summary: "Open a colleague's shared scenario on the grid and the Gantt to look at — nothing in it can be changed",
  description:
    "Open a scenario a colleague shared with the room: its tasks come onto the grid and the Gantt, with its own dates, until schedule.scenario.stopEditing. Nothing in it can be changed — it is the colleague's; every edit is refused and said. Comment on it instead, or adopt it. If they change it meanwhile, what is on screen follows; if they unshare it, it closes and the live schedule comes back. One of this schedule's own scenarios opens for editing instead (schedule.scenario.edit).",
  kind: "mutate",
  params: _p_schedule_scenario_view,
  handler: async (args) => (await _impl()).h_schedule_scenario_view(args),
});

register({
  name: "schedule.scenario.shared",
  title: "Shared scenarios",
  summary: "Which scenarios are shared with the room — yours and your colleagues' — who shared each, and its comment count",
  description:
    "List the scenarios shared with the room: each colleague's (with who shared it and when), and which of this schedule's own you have shared. Each carries its number of tasks and of comments in its conversation. Empty when this schedule is not shared, or when your access is limited to some rows or columns (shared scenarios are sent only to people who see the whole schedule).",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_schedule_scenario_shared(),
});

const _p_view_compareScenario = z.object({
    scenario: z.string().nullable().describe("A scenario id or name, or null to stop."),
  });
export type P_view_compareScenario = z.infer<typeof _p_view_compareScenario>;
register({
  name: "view.compareScenario",
  title: "Show a scenario on the Gantt",
  summary: "Draw a scenario's dates as ghost bars under the current schedule's, in place of the baseline bars",
  description:
    "Draw a scenario's dates on the Gantt as ghost bars under the current schedule's bars — the same thin bars a baseline comparison draws, and in their place while it is on. Pass null to go back to the baseline bars. Changes no task.",
  kind: "mutate",
  params: _p_view_compareScenario,
  handler: async (args) => (await _impl()).h_view_compareScenario(args),
});

const _p_schedule_scenario_exportComparison = z.object({
    versions: COMPARE_VERSIONS,
    format: z.enum(["xlsx", "csv"]).optional().describe("xlsx (the default) or csv."),
    onlyChanged: z.boolean().optional(),
  });
export type P_schedule_scenario_exportComparison = z.infer<typeof _p_schedule_scenario_exportComparison>;
register({
  name: "schedule.scenario.exportComparison",
  title: "Export a scenario comparison…",
  summary: "The scenario comparison as a spreadsheet (XLSX) or CSV: the summary, then every task that differs",
  description:
    "The Compare scenarios table written out — the summary per version (finish, critical-path float, critical tasks, cost and cost by code, tasks changed), then one row per task with each version's start, finish, duration and float and what changed, in words. As XLSX (returned base64-encoded) or CSV. Versions as for schedule.scenario.compare; onlyChanged leaves out tasks that are the same everywhere.",
  kind: "read",
  params: _p_schedule_scenario_exportComparison,
  handler: async (args) => (await _impl()).h_schedule_scenario_exportComparison(args),
});

register({
  name: "schedule.compression",
  title: "Compression assistant",
  summary: "Candidates for shortening the schedule: the rows on the critical path, longest first",
  description:
    "The candidates for shortening the schedule: the rows ON THE CRITICAL PATH, ranked longest first, with their duration, float, assigned resources and cost. It ranks and proposes; it does not act. ⚠ Rows with float are excluded — shortening one moves nothing, and offering it sends somebody to spend money on a row that is not the constraint. ⚠ Cost to CRASH is not computed: there is no crash model to compute it from.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_schedule_compression(),
});

register({
  name: "schedule.exportCompressionCsv",
  title: "Export compression candidates CSV",
  summary: "Serialize ranked critical-path compression candidates and daily costs to CSV",
  description:
    "Export the critical-path schedule compression candidate list (row id, task name, remaining duration in working days, assigned resources, total cost, and daily rate) as CSV text.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_schedule_exportCompressionCsv(),
});

const _p_schedule_fragnet_insert = z.object({
    fragnetId: z.string().min(1),
    scenarioId: z.string().min(1).describe("Always a scenario, never the live schedule."),
    attachToRowId: z.string().min(1).describe("The row the fragnet hangs off."),
    name: z.string().optional().describe("The impact record's name. Defaults to the fragnet's."),
    at: z.string().describe("ISO instant. ⚠ Supplied, never Date.now()."),
  });
export type P_schedule_fragnet_insert = z.infer<typeof _p_schedule_fragnet_insert>;
register({
  name: "schedule.fragnet.insert",
  title: "Insert a fragnet…",
  summary: "Model a delay as a small set of linked rows inside a scenario, and report what it costs the finish",
  description:
    "The fragnet insertion: model a delay event as a small set of rows with logic, insert it INTO A SCENARIO (never the live schedule), recalculate, and record the effect on the project finish as a named impact record. ⚠ The before/after is measured against the scenario as it stood, not against live — otherwise every other change the scenario carries is attributed to this delay.",
  kind: "mutate",
  /**
   * ⚠ Guarded. Inserting a delay event moves the project finish, which is bulk
   * date movement by any reading — `plan.md` invariant 4, and the same guard
   * levelling and scenario merge carry.
   */
  guard: "proposal",
  params: _p_schedule_fragnet_insert,
  handler: async (args) => (await _impl()).h_schedule_fragnet_insert(args),
});

const _p_schedule_windows = z.object({
    before: z.string().min(1).describe("Baseline id. ⚠ Direction is YOUR ordering, not the capture dates."),
    after: z.string().min(1),
    windowFrom: z.string().optional(),
    windowTo: z.string().optional(),
  });
export type P_schedule_windows = z.infer<typeof _p_schedule_windows>;
register({
  name: "schedule.windows",
  title: "Windows analysis",
  summary: "Compare two baselines over a chosen window and report what moved, worst slip first",
  description:
    "The windows analysis: compare two baselines over a chosen window and report what moved, worst slip first, with rows added and removed named as scope change. ⚠ It reports MOVEMENT, NOT CAUSATION — a row that slipped inside its float caused nothing, and saying which row moved the project finish is forensic delay analysis, which is out of scope for this version. `critical` is carried so slippage that mattered can be told from slippage that did not. ⚠ Two points in HISTORY are not offered: the log is cell-level deltas, so reconstructing a past schedule from a possibly-trimmed log would compare against a schedule that never existed.",
  kind: "read",
  params: _p_schedule_windows,
  handler: async (args) => (await _impl()).h_schedule_windows(args),
});

const _p_schedule_windows_finish = z.object({
    milestoneRowId: z
      .string()
      .optional()
      .describe("Measure to this row's finish instead of the project finish."),
    baselineIds: z
      .array(z.string())
      .optional()
      .describe("Baseline ids in the order to compare them. Omit to use every whole-schedule baseline, oldest first."),
  });
export type P_schedule_windows_finish = z.infer<typeof _p_schedule_windows_finish>;
register({
  name: "schedule.windows.finish",
  title: "Windows analysis: the finish, baseline to baseline",
  summary: "How far the finish moved between each baseline and the next, and which driving rows it is charged to",
  description:
    "Splits the schedule into windows, one between each whole-schedule baseline and the next in the order they were taken. For each window it reports how far the project finish moved in working days (or a milestone's, if you name one), the rows driving the finish when the window closed, and how the movement is charged to them: each driving row carries the time it added beyond what reached it from the row before, so the charges add up to the movement. A row that slipped inside its float is not on the driving rows and is charged nothing. Rows new in a window are charged together as added scope. Baselines that cover only a selection are left out and named. ⚠ A baseline keeps dates, not links, so the driving rows are traced through the links as they are now. This measures the movement; it does not settle cause, concurrency or entitlement.",
  kind: "read",
  params: _p_schedule_windows_finish,
  handler: async (args) => (await _impl()).h_schedule_windows_finish(args),
});

const _p_schedule_dataDateCadence = z.object({
    asOf: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Reference YYYY-MM-DD date; defaults to today"),
  });
export type P_schedule_dataDateCadence = z.infer<typeof _p_schedule_dataDateCadence>;
register({
  name: "schedule.dataDateCadence",
  title: "Check data-date reporting cadence",
  summary: "Check whether the schedule's data date is on track, due, or overdue for the reporting cadence",
  description:
    "Evaluate the active schedule's data date against the configured reporting cadence (manual, weekly, fortnightly, or monthly), returning the next expected reporting date, days overdue, and how many rows a rollover to that date would move.",
  kind: "read",
  params: _p_schedule_dataDateCadence,
  handler: async (args) => (await _impl()).h_schedule_dataDateCadence(args),
});

const _p_schedule_forensicAsPlannedVsAsBuilt = z.object({
    baselineId: z.string().optional().describe("Baseline id; defaults to primary baseline or first baseline"),
  });
export type P_schedule_forensicAsPlannedVsAsBuilt = z.infer<typeof _p_schedule_forensicAsPlannedVsAsBuilt>;
register({
  name: "schedule.forensicAsPlannedVsAsBuilt",
  title: "Forensic delay: As-Planned vs. As-Built",
  summary: "Compare planned baseline dates against current or actual dates with working-day variances and delay categories",
  description:
    "Compares every leaf task against a chosen baseline (defaults to the active primary baseline) and computes working-day start and finish variances plus excusable/compensable totals.",
  kind: "read",
  params: _p_schedule_forensicAsPlannedVsAsBuilt,
  handler: async (args) => (await _impl()).h_schedule_forensicAsPlannedVsAsBuilt(args),
});

const _p_schedule_forensicTia = z.object({
    events: z.array(
      z.object({
        id: z.string().default("tia_1"),
        name: z.string().default("Delay event"),
        targetRowId: z.string(),
        addedDays: z.number().nonnegative(),
        category: z.enum(DELAY_CATEGORIES).default("excusable-compensable"),
        note: z.string().optional(),
      }),
    ),
    milestoneRowId: z.string().optional(),
  });
export type P_schedule_forensicTia = z.infer<typeof _p_schedule_forensicTia>;
register({
  name: "schedule.forensicTia",
  title: "Forensic delay: Time Impact Analysis",
  summary: "Model one or more delay events onto target tasks to measure finish impact without changing the live schedule",
  description:
    "Applies delay events to copies of the active schedule to measure finish date impact and newly critical tasks.",
  kind: "read",
  params: _p_schedule_forensicTia,
  handler: async (args) => (await _impl()).h_schedule_forensicTia(args),
});

const _p_schedule_forensicCollapsedAsBuilt = z.object({
    removals: z.array(
      z.object({
        rowId: z.string(),
        subtractDays: z.number().nonnegative(),
        category: z.enum(DELAY_CATEGORIES).default("non-excusable"),
      }),
    ),
  });
export type P_schedule_forensicCollapsedAsBuilt = z.infer<typeof _p_schedule_forensicCollapsedAsBuilt>;
register({
  name: "schedule.forensicCollapsedAsBuilt",
  title: "Forensic delay: Collapsed As-Built",
  summary: "Remove specified delay durations from a copy of the schedule to compute the but-for completion date",
  description:
    "Subtracts specified delay durations on a copy of the current schedule to calculate the but-for completion date and recoverable working days.",
  kind: "read",
  params: _p_schedule_forensicCollapsedAsBuilt,
  handler: async (args) => (await _impl()).h_schedule_forensicCollapsedAsBuilt(args),
});

const _p_schedule_exportForensicDelay = z.object({
    baselineId: z.string().optional(),
    format: z.enum(["markdown", "csv", "json"]).default("markdown"),
  });
export type P_schedule_exportForensicDelay = z.infer<typeof _p_schedule_exportForensicDelay>;
register({
  name: "schedule.exportForensicDelay",
  title: "Export forensic delay report",
  summary: "Export the As-Planned vs. As-Built comparison as Markdown, CSV, or JSON",
  description:
    "Formats the baseline As-Planned vs. As-Built forensic delay report in markdown, csv, or json.",
  kind: "read",
  params: _p_schedule_exportForensicDelay,
  handler: async (args) => (await _impl()).h_schedule_exportForensicDelay(args),
});

const _p_cost_exportSummaryCsv = z.object({ unit: z.enum(PERIOD_UNITS).default("month") });
export type P_cost_exportSummaryCsv = z.infer<typeof _p_cost_exportSummaryCsv>;
register({
  name: "cost.exportSummaryCsv",
  title: "Export cost & earned value summary as CSV…",
  summary: "Export Earned Value KPIs, cost code rollup, and time-phased cash flow as CSV",
  description:
    "Formats project Earned Value metrics (BAC, PV, EV, AC, CV, SV, CPI, SPI, EAC, VAC), Cost Code totals, and Cash Flow S-curve periods as RFC-4180 CSV.",
  kind: "read",
  params: _p_cost_exportSummaryCsv,
  handler: async (args) => (await _impl()).h_cost_exportSummaryCsv(args),
});

const _p_cost_exportSummaryXlsx = z.object({ unit: z.enum(PERIOD_UNITS).default("month") });
export type P_cost_exportSummaryXlsx = z.infer<typeof _p_cost_exportSummaryXlsx>;
register({
  name: "cost.exportSummaryXlsx",
  title: "Export cost & earned value summary as XLSX…",
  summary: "Export Earned Value KPIs, cost code rollup, and time-phased cash flow as XLSX",
  description:
    "Builds a styled .xlsx workbook (base64-encoded) with Earned Value KPIs, Cost Code rollup, and Cash Flow S-curve periods.",
  kind: "read",
  params: _p_cost_exportSummaryXlsx,
  handler: async (args) => (await _impl()).h_cost_exportSummaryXlsx(args),
});
