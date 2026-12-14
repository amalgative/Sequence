import { durationCellOf, localToday, NO_ARGS, register, selectedRowRange, store } from "./context";
import { ACTION_KINDS, AutomationRuleSchema, TRIGGER_KINDS, UNAVAILABLE_ACTIONS, UNAVAILABLE_TRIGGERS, type AutomationRule } from "../../model/automation";
import { ruleSentence } from "../../model/automationSentence";
import { findLoop, loopSentence, ruleProblems } from "../../engine/automation";
import { answerCatchUp, answerPaused, automationNow, checkDue, MAX_DEPTH, runNow, sentenceNames } from "../automation";
import { useAutomationStore } from "../../state/automationStore";
import { z } from "zod";
import { RELATIONSHIP_TYPES, type ColumnId, type RowId } from "../../model";
import { addLinkWrite, removeLinkWrite } from "../../model/linkEdit";
import { moveBars, nudgeBar } from "../../model/barNudgeSurface";
import { newId } from "../../model/ids";
import { assignmentLabel, AssignmentSchema, UNIT_KINDS } from "../../model/assignment";
import { LOAD_UNITS, bucketLabel, loadBlocker, resourceLoad } from "../../engine/resourceLoad";
import { useResourceLoadStore } from "../../state/resourceLoadStore";
import { useCommentsStore } from "../../state/commentsStore";
import { isResolved, repliesTo, threadRoots } from "../../model/comment";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useNoticeStore } from "../../state/noticeStore";
import { planMarkComplete, planMarkNotStarted } from "../../engine/progressMark";
import { useSettingsStore } from "../../state/settingsStore";
import { planSplitAt, planSplitDays, planUnsplit, type SplitPlan } from "../../engine/splitEdit";
import { planClearHammock, planSetHammock, type HammockPlan } from "../../engine/hammockEdit";
import { HAMMOCK_ENDS } from "../../model/hammockCell";
import { planLinkChain, planUnlinkAmong } from "../../model/linkChain";
import { selectedInDisplayOrder } from "../../store/displayOrder";

// ---------------------------------------------------------------------------
// Resources — spec.md §7.1 and §7.3
//
// ⚠⚠ **Invariant 9's exact shape, found while building §7.4.** "Nothing is
// reachable only by clicking. Every user-facing capability registers as a
// conductor action BEFORE it gets a button." §7.3's assignments shipped with a
// button and no action: the ONLY way to assign was the Resources panel, which
// acts on the grid selection. So the agent surface, the MCP bridge, the command
// palette and automation all lacked a capability the product has had since the
// pool landed — and the panel's own header admits the grid cell and the drag are
// not built, which left no route at all.
//
// ⚠ The pool is WORKSPACE-level and assignments are on the SHEET. Both are here
// because an agent cannot assign without first knowing what it may assign.
// ---------------------------------------------------------------------------

register({
  name: "resource.pool",
  title: "List the resource pool",
  summary: "Every resource in the workspace pool, with its kind, rates and capacity",
  description:
    "The workspace-level pool — every resource with its kind, rates and capacity profile. ⚠ The pool is shared across the workspace and is NOT in the .ammg, so a schedule opened from somebody else may name resources absent here.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    resources: useResourcePoolStore.getState().pool.map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      external: r.external,
      rateNames: [...new Set(r.rates.map((x) => x.name))],
      // ⚠ Reported as a count, not a boolean: "has a profile" hides that an
      // unprofiled resource is assumed one full-time unit, which is what makes
      // the over-allocation list weak (§7.6).
      capacitySteps: r.capacity.length,
    })),
  }),
});

register({
  name: "resource.setDetails",
  title: "Set a resource's own details",
  summary: "A resource's own attributes — lead time, unit of measure, and the rest, by kind",
  description:
    "The per-kind attributes on a resource in the pool: mobilisation/material LEAD TIME (equipment and material), UNIT OF MEASURE and SUPPLIER (material), and SKILLS/TAGS (person). Omit a field to leave it. ⚠⚠ NOT `resource.update`, which edits an ASSIGNMENT's units and rate on a row — two different objects, and the names are one letter apart in meaning.",
  kind: "mutate",
  params: z.object({
    resource: z.string().min(1).describe("Resource id or name"),
    leadTimeDays: z.number().nonnegative().optional(),
    unitOfMeasure: z.string().optional(),
    supplier: z.string().optional(),
    tags: z.array(z.string()).optional(),
  }),
  handler: ({ resource, leadTimeDays, unitOfMeasure, supplier, tags }) => {
    const pool = useResourcePoolStore.getState().pool;
    const found = pool.find((r) => r.id === resource) ?? pool.find((r) => r.name === resource);
    if (!found) return { error: `No resource: ${resource}` };
    /**
     * ⚠ A PATCH — only the keys supplied are touched. Spreading `found` and
     * overwriting with `undefined` would clear the fields a caller did not
     * mention, which is how "set the supplier" silently erases a lead time.
     */
    const next = {
      ...found,
      ...(leadTimeDays === undefined ? {} : { leadTimeDays }),
      ...(unitOfMeasure === undefined ? {} : { unitOfMeasure }),
      ...(supplier === undefined ? {} : { supplier }),
      ...(tags === undefined ? {} : { tags }),
    };
    /**
     * ⚠ The store re-parses through `ResourceSchema`, so §7.1's own rules still
     * apply and a bad value is refused rather than stored. `update` returns
     * false in that case and this reports it rather than claiming success.
     */
    if (!useResourcePoolStore.getState().update(next)) {
      return { error: "The pool refused the change — see the rules for this kind." };
    }
    const after = useResourcePoolStore.getState().pool.find((r) => r.id === found.id)!;
    return {
      id: after.id,
      name: after.name,
      kind: after.kind,
      leadTimeDays: after.leadTimeDays,
      unitOfMeasure: after.unitOfMeasure,
      supplier: after.supplier,
      tags: after.tags,
    };
  },
});

register({
  name: "resource.assignments",
  title: "What is assigned",
  summary: "What is assigned to a row, or to every row, with units, rate and whether it drives the duration",
  description:
    "The assignments on a row, or on every row when none is given. Each carries its units, unit kind, rate selection, whether it drives duration, and its optional date sub-range. ⚠ A resource this workspace cannot name is reported as unknown rather than dropped.",
  kind: "read",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const sheet = store().sheet;
    const pool = useResourcePoolStore.getState().pool;
    const ids = rowId ? [rowId] : Object.keys(sheet.assignments);
    return {
      rows: ids.map((id) => ({
        rowId: id,
        label: assignmentLabel(sheet.assignments, id, pool),
        assignments: (sheet.assignments[id] ?? []).map((a) => ({
          id: a.id,
          resourceId: a.resourceId,
          resourceName: pool.find((r) => r.id === a.resourceId)?.name ?? null,
          units: a.units,
          unitKind: a.unitKind,
          rateName: a.rateName,
          driving: a.driving,
          from: a.from,
          to: a.to,
        })),
      })),
    };
  },
});

register({
  name: "resource.load",
  title: "Resource load over time",
  summary: "Each resource's load per day, week or month, against its capacity, with over-allocated periods flagged",
  description:
    "Each resource's load on this schedule over time, in periods of a day, a week or a month: the busiest day's load in each period (percent of one full-time unit) beside the lowest capacity in it, the person-days demanded, every task contributing, and whether any day in the period is over capacity. ⚠ A period is over-allocated exactly when it holds one of the days levelling would resolve — the same reading, not a second calculation. ⚠ Load counts working days only, and not summary rows or finished rows. ⚠ This schedule only: load from other projects sharing the same people is not included. When there is nothing to show, `blocked` says why and how to fix it.",
  kind: "read",
  params: z.object({
    resource: z.string().optional().describe("One resource, by id or name. Omit for every resource the schedule assigns."),
    unit: z.enum(LOAD_UNITS).optional().describe("Period length: day, week (the default) or month."),
    from: z.string().optional().describe("First day to cover, YYYY-MM-DD. Omit to start at the first loaded day."),
    to: z.string().optional().describe("Last day to cover, YYYY-MM-DD. Omit to end at the last loaded day."),
  }),
  handler: ({ resource, unit, from, to }) => {
    const { sheet, derived } = store();
    const pool = useResourcePoolStore.getState().pool;
    const blocked = loadBlocker(sheet, pool, derived);
    if (blocked) return { blocked, resources: [] };
    let resourceIds: string[] | undefined;
    if (resource) {
      const found = pool.find((r) => r.id === resource) ?? pool.find((r) => r.name === resource);
      const assigned = Object.values(sheet.assignments).some((l) => l.some((a) => a.resourceId === resource));
      if (!found && !assigned) return { error: `No resource ${resource} in the pool or on this schedule. Call resource.pool to list them.` };
      resourceIds = [found?.id ?? resource];
    }
    const weekStart = useSettingsStore.getState().settings.grid.firstDayOfWeek;
    const u = unit ?? "week";
    const r = resourceLoad(derived!, sheet.assignments, pool, { unit: u, weekStart, resourceIds, from, to });
    const nameCol = sheet.columns[0]?.id ?? "";
    const rowName = (id: string) => String(sheet.rows.find((row) => String(row.id) === id)?.cells[nameCol] ?? "") || null;
    const r1 = (n: number) => Math.round(n * 10) / 10;
    return {
      unit: u,
      range: r.range,
      scope: "This schedule only.",
      resources: r.series.map((sr) => ({
        resourceId: sr.resourceId,
        name: sr.name,
        peak: r1(sr.peak),
        overAllocatedDays: sr.overDays,
        indeterminateDays: sr.indeterminateDays,
        personDays: r1(sr.personDays),
        capacity: sr.capacity.map((c) => ({ start: c.start, end: c.end, capacity: c.capacity })),
        buckets: sr.buckets.map((b) => ({
          label: bucketLabel(u, b.start),
          start: b.start,
          end: b.end,
          peak: r1(b.peak),
          peakDate: b.peakDate,
          capacity: r1(b.capacity),
          personDays: r1(b.personDays),
          overAllocated: b.over,
          overDays: b.overDays,
          indeterminateDays: b.indeterminateDays,
          rows: b.rows.map((x) => ({ rowId: x.rowId, name: rowName(x.rowId), personDays: r1(x.personDays), atPeak: r1(x.atPeak) })),
        })),
      })),
    };
  },
});

register({
  name: "view.resourceLoad",
  title: "Show resource load under the Gantt",
  summary: "Show or hide the resource load chart under the Gantt, and choose the resource and period it shows",
  description:
    "Show or hide the chart of resource load under the Gantt — lined up with the Gantt's own zoom and scroll, over-allocated periods in red. Omit `shown` to toggle. `resource` (id or name) chooses whose load is drawn, `unit` the period (auto follows the zoom), `mode` stacks each bar by task or draws one bar per period. ⚠ A view setting only: it changes nothing in the schedule and is not saved. resource.load returns the same figures as data.",
  kind: "read",
  params: z
    .object({
      shown: z.boolean().optional().describe("true to show, false to hide; omit to toggle"),
      resource: z.string().optional().describe("Resource id or name to chart"),
      unit: z.enum(["auto", ...LOAD_UNITS]).optional(),
      mode: z.enum(["stacked", "single"]).optional(),
    })
    .strict(),
  handler: ({ shown, resource, unit, mode }) => {
    const st = useResourceLoadStore.getState();
    if (resource !== undefined) {
      const pool = useResourcePoolStore.getState().pool;
      const found = pool.find((r) => r.id === resource) ?? pool.find((r) => r.name === resource);
      if (!found) return { error: `No resource ${resource} in the pool. Call resource.pool to list them.` };
      st.setResource(found.id);
    }
    if (unit !== undefined) st.setUnit(unit);
    if (mode !== undefined) st.setMode(mode);
    st.setShown(shown ?? !st.shown);
    const after = useResourceLoadStore.getState();
    return { shown: after.shown, resourceId: after.resourceId, unit: after.unit, mode: after.mode };
  },
});

register({
  name: "resource.assign",
  title: "Assign a resource",
  summary: "Put a resource from the pool onto a row",
  description:
    "Put a resource from the pool onto a row. Units are a percentage of capacity, a headcount, or fixed hours — the kind is stated, never inferred from the resource. ⚠⚠ On a row whose Duration type is Fixed Work this CHANGES THE DURATION and therefore the dates; on the default Fixed Duration it does not. ⚠ Non-driving assignments cost and load but never influence duration. ⚠ Refused when the resourcing is off for the project, and when the resource is not in the pool.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional(),
    resourceId: z.string(),
    units: z.number().nonnegative().optional(),
    unitKind: z.enum(UNIT_KINDS).optional(),
    rateName: z.string().optional(),
    driving: z.boolean().optional(),
    from: z.string().nullable().optional(),
    to: z.string().nullable().optional(),
  }),
  handler: ({ rowId, resourceId, units, unitKind, rateName, driving, from, to }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return { assigned: false, reason: "No row given and none selected." };

    const sheet = store().sheet;
    if (!sheet.rows.some((r) => r.id === id)) {
      return { assigned: false, reason: `No row ${id} on this sheet.` };
    }

    /**
     * ⚠ §7.2's per-project toggle, refused rather than ignored — the panel
     * disables its button for the same reason. Assigning into a project that has
     * opted out would store resourcing that DCMA 10 then declines to check,
     * which reads as the check being broken.
     */
    if (!sheet.resourcingEnabled) {
      return {
        assigned: false,
        reason: "Resourcing is off for this project. Turn it on before assigning.",
      };
    }

    /**
     * ⚠⚠ Refused, even though the MODEL allows an unresolvable resourceId. That
     * allowance exists so a sheet from another workspace keeps its resourcing on
     * open (`model/assignment.ts`) — it is about LOADING, not authoring. Minting
     * a new assignment against a resource nobody has is a typo, and accepting it
     * would put "Unknown resource" on the row with no way to tell which.
     */
    const pool = useResourcePoolStore.getState().pool;
    if (!pool.some((r) => r.id === resourceId)) {
      return {
        assigned: false,
        reason: `No resource ${resourceId} in the pool. Call resource.pool to list them.`,
      };
    }

    const assignment = AssignmentSchema.parse({
      id: newId("assignment"),
      resourceId,
      ...(units === undefined ? {} : { units }),
      ...(unitKind === undefined ? {} : { unitKind }),
      ...(rateName === undefined ? {} : { rateName }),
      ...(driving === undefined ? {} : { driving }),
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
    });

    const durationBefore = durationCellOf(store().sheet, id);
    store().assign(id as never, assignment);
    const durationAfter = durationCellOf(store().sheet, id);

    return {
      assigned: true,
      assignmentId: assignment.id,
      rowId: id,
      /**
       * ⚠ Surfaced rather than left to be noticed. §7.4's Fixed Work moves the
       * duration as a CONSEQUENCE of assigning, and an agent that assigned four
       * people should be told the programme moved rather than discovering it in
       * a later read.
       */
      durationChanged: durationBefore === durationAfter ? null : { from: durationBefore, to: durationAfter },
    };
  },
});

register({
  name: "resource.update",
  title: "Change an assignment",
  summary: "Change an assignment's units, rate or whether it drives the row's duration",
  description:
    "The units, unit kind, rate selection and driving flag on an existing assignment. ⚠⚠ Units and `driving` both feed the triangle, so changing either on a Fixed Work row MOVES THE DURATION — the reply says if it did. ⚠ A non-driving assignment still costs and still loads; it only stops influencing duration. ⚠ The rate is chosen by NAME because rates are effective-dated: \"standard\" is a series over time, and `rateAt` resolves it per date.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional(),
    assignmentId: z.string().min(1),
    units: z.number().nonnegative().optional(),
    unitKind: z.enum(UNIT_KINDS).optional(),
    rateName: z.string().optional(),
    driving: z.boolean().optional(),
  }),
  handler: ({ rowId, assignmentId, units, unitKind, rateName, driving }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return { updated: false, reason: "No row given and none selected." };
    if (!(store().sheet.assignments[id] ?? []).some((a) => a.id === assignmentId)) {
      return { updated: false, reason: `No assignment ${assignmentId} on row ${id}.` };
    }

    const patch = {
      ...(units === undefined ? {} : { units }),
      ...(unitKind === undefined ? {} : { unitKind }),
      ...(rateName === undefined ? {} : { rateName }),
      ...(driving === undefined ? {} : { driving }),
    };
    if (Object.keys(patch).length === 0) {
      return { updated: false, reason: "Nothing to change — give at least one field." };
    }

    const durationBefore = durationCellOf(store().sheet, id);
    store().updateAssignment(id as never, assignmentId, patch);
    const durationAfter = durationCellOf(store().sheet, id);

    return {
      updated: true,
      rowId: id,
      assignmentId,
      changed: Object.keys(patch),
      durationChanged:
        durationBefore === durationAfter ? null : { from: durationBefore, to: durationAfter },
    };
  },
});

register({
  name: "resource.unassign",
  title: "Remove an assignment",
  summary: "Take one assignment off a row",
  description:
    "Take one assignment off a row. ⚠ On a Fixed Work row this changes the duration back. ⚠ Removing the LAST driving resource leaves the duration standing rather than stretching it — an unresourced Fixed Work row has no computable duration.",
  kind: "mutate",
  params: z.object({ rowId: z.string().optional(), assignmentId: z.string() }),
  handler: ({ rowId, assignmentId }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return { removed: false, reason: "No row given and none selected." };
    if (!(store().sheet.assignments[id] ?? []).some((a) => a.id === assignmentId)) {
      return { removed: false, reason: `No assignment ${assignmentId} on row ${id}.` };
    }

    const durationBefore = durationCellOf(store().sheet, id);
    store().unassign(id as never, assignmentId);
    const durationAfter = durationCellOf(store().sheet, id);

    return {
      removed: true,
      rowId: id,
      durationChanged: durationBefore === durationAfter ? null : { from: durationBefore, to: durationAfter },
    };
  },
});

// ---------------------------------------------------------------------------
// §11 — automation
//
// ⚠ Thin on purpose: the rules are `model/automation.ts`, their sentence `model/automationSentence.ts`,
// matching, clocks and loops `engine/automation.ts`, and the runner `conductor/automation.ts`. These
// are the DOORS — the panel, the palette, the menu and an agent all come through them (invariant 9).
// ---------------------------------------------------------------------------

/** A rule as a person and an agent read it: the sentence first, then what it is made of. */
function automationView(rule: AutomationRule) {
  const { sheet } = store();
  const runs = (sheet.automationRuns ?? []).filter((r) => r.ruleId === rule.id);
  const last = runs[runs.length - 1];
  return {
    id: rule.id,
    name: rule.name,
    enabled: rule.enabled,
    sentence: ruleSentence(rule, sentenceNames(sheet)),
    trigger: rule.trigger,
    conditions: rule.conditions,
    actions: rule.actions,
    runs: runs.length,
    lastRun: last ? { at: last.at, outcome: last.outcome, cause: last.cause } : null,
  };
}

/** Everything that stops a rule being saved — its own problems, then a loop through it (§11.5). */
function automationRefusal(rule: AutomationRule, others: AutomationRule[]): string | null {
  const { sheet } = store();
  const problems = ruleProblems(rule, sheet, { resourceIds: new Set(useResourcePoolStore.getState().pool.map((r) => r.id)) });
  if (problems.length) return `That rule cannot be saved: ${problems.join("; ")}.`;
  const loop = findLoop([...others, rule], rule.id, sheet.columns);
  if (loop) return `That rule would trigger itself, so it was not saved: ${loopSentence(loop, sheet.columns)}. Narrow a trigger to named columns or values, or change what the rule sets.`;
  return null;
}

register({
  name: "automation.describe",
  title: "What automation can do",
  summary: "The triggers, conditions and actions a rule can use — and the ones not available here, with why",
  description:
    "The automation vocabulary. Triggers: " +
    TRIGGER_KINDS.join(", ") +
    ". Actions: " +
    ACTION_KINDS.join(", ") +
    ". Conditions are groups of filter conditions ({columnId, op, value}) combined AND/OR, read through the same value reader as conditional formatting, so derived values (Start, Finish, Total float, Critical, variance) are conditions like any column. Messages, comments and baseline names interpolate {Column name}, {row}, {rule} and {today}. Also returns what is NOT available (email, update and approval requests, cross-sheet rows, form triggers) with the reason, and the row count above which a run pauses to ask.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    triggers: TRIGGER_KINDS,
    actions: ACTION_KINDS,
    unavailableTriggers: UNAVAILABLE_TRIGGERS,
    unavailableActions: UNAVAILABLE_ACTIONS,
    placeholders: ["{Column name}", "{row}", "{rule}", "{today}"],
    askAboveRows: useSettingsStore.getState().settings.automation.askAboveRows,
    maxChainDepth: MAX_DEPTH,
  }),
});

register({
  name: "automation.list",
  title: "Automation rules…",
  summary: "This sheet's automation rules, in the order they run, each read back as a sentence",
  description: "The rules on this sheet, in their stated order, each with its sentence, whether it is on, and its last run.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({ rules: (store().sheet.automations ?? []).map(automationView) }),
});

register({
  name: "automation.save",
  title: "Save an automation rule…",
  summary: "Create or replace an automation rule: a trigger, conditions and actions",
  description:
    "Create or replace a rule. `trigger` is one of: {kind:'rowAdded'}; {kind:'rowChanged', columnIds?}; {kind:'valueChanged', columnId, from?, to?}; {kind:'dateReached', columnId, offsetDays?, time?}; {kind:'recurring', every:'day'|'week'|'month', weekday?, dayOfMonth?, time?, workingDaysOnly?}; {kind:'qualityCheck', check?, onlyWhenFailing?}; {kind:'datesMoved', days, measure?}. `conditions` is {combinator, groups:[{combinator, conditions:[{columnId, op, value}]}]}. `actions`, in order: alert {to:{owner, me, people}, message}; setCell {columnId, value — text, or '=formula' for its result}; assignOwner {owner}; assignResource {resourceId, units}; lockRow {locked}; comment {body}; baseline {name}; snapshot {source, sourceId}; producePack {packId}. ⚠ Refused at SAVE — with the loop shown — when the rule would trigger itself, directly or through other rules, and when it names columns, reports or resources this sheet does not have. New rules go last; one undo step.",
  kind: "mutate",
  params: z.object({
    id: z.string().optional().describe("Omit to create. Pass an existing rule's id to replace it in place."),
    name: z.string().min(1),
    enabled: z.boolean().optional(),
    trigger: z.record(z.string(), z.unknown()),
    conditions: z.record(z.string(), z.unknown()).optional(),
    actions: z.array(z.record(z.string(), z.unknown())),
  }),
  handler: (p) => {
    const list = store().sheet.automations ?? [];
    const existing = p.id ? list.find((r) => r.id === p.id) : undefined;
    if (p.id && !existing) return { error: `No automation rule ${p.id} on this sheet.` };
    const t = automationNow();
    const parsed = AutomationRuleSchema.safeParse({
      id: existing?.id ?? newId("automation"),
      name: p.name.trim(),
      enabled: p.enabled ?? existing?.enabled ?? true,
      trigger: p.trigger,
      conditions: p.conditions ?? existing?.conditions ?? {},
      actions: p.actions,
      activeSince: existing?.activeSince ?? t,
    });
    if (!parsed.success) return { error: `That rule is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "rule"} — ${i.message}`).join("; ")}.` };
    const rule = parsed.data;
    // ⚠ A new trigger, or switching it on, starts its clock now — what came due before was never due.
    if (existing && (JSON.stringify(existing.trigger) !== JSON.stringify(rule.trigger) || (!existing.enabled && rule.enabled))) rule.activeSince = t;
    const refusal = automationRefusal(rule, list.filter((r) => r.id !== rule.id));
    if (refusal) return { error: refusal };
    store().saveAutomation(rule);
    return { saved: rule.id, name: rule.name, created: !existing, sentence: ruleSentence(rule, sentenceNames(store().sheet)) };
  },
});

register({
  name: "automation.enable",
  title: "Turn an automation rule on or off",
  summary: "Switch one automation rule on or off",
  description: "Turn one rule on or off; each rule is enabled individually. ⚠ Switching one ON re-checks it for loops with the rules already on, and starts its clock: occurrences while it was off are not owed. One undo step.",
  kind: "mutate",
  params: z.object({ ruleId: z.string(), enabled: z.boolean() }),
  handler: ({ ruleId, enabled }) => {
    const list = store().sheet.automations ?? [];
    const rule = list.find((r) => r.id === ruleId);
    if (!rule) return { error: `No automation rule ${ruleId} on this sheet.` };
    if (rule.enabled === enabled) return { ruleId, name: rule.name, enabled, changed: false };
    const next: AutomationRule = { ...rule, enabled, activeSince: enabled ? automationNow() : rule.activeSince };
    if (enabled) {
      const loop = findLoop([...list.filter((r) => r.id !== ruleId), next], ruleId, store().sheet.columns);
      if (loop) return { error: `Switching “${rule.name}” on would start a loop, so it stays off: ${loopSentence(loop, store().sheet.columns)}.` };
    }
    store().saveAutomation(next);
    return { ruleId, name: rule.name, enabled, changed: true };
  },
});

register({
  name: "automation.reorder",
  title: "Move an automation rule",
  summary: "Change where a rule runs in the sheet's order",
  description: "Rules run in a stated order. Move one rule to `position` (1 is first). One undo step.",
  kind: "mutate",
  params: z.object({ ruleId: z.string(), position: z.number().int().min(1) }),
  handler: ({ ruleId, position }) => {
    const list = store().sheet.automations ?? [];
    const rule = list.find((r) => r.id === ruleId);
    if (!rule) return { error: `No automation rule ${ruleId} on this sheet.` };
    store().moveAutomation(ruleId, position - 1);
    return { ruleId, name: rule.name, order: (store().sheet.automations ?? []).map((r) => r.name) };
  },
});

register({
  name: "automation.delete",
  title: "Delete an automation rule",
  summary: "Remove an automation rule — its history stays",
  description: "Remove a rule. Its run history is kept, because it is the record of what the rule did. One undo step brings the rule back.",
  kind: "mutate",
  params: z.object({ ruleId: z.string() }),
  handler: ({ ruleId }) => {
    const rule = (store().sheet.automations ?? []).find((r) => r.id === ruleId);
    if (!rule) return { error: `No automation rule ${ruleId} on this sheet.` };
    store().deleteAutomation(ruleId);
    return { deleted: ruleId, name: rule.name };
  },
});

register({
  name: "automation.run",
  title: "Run an automation rule now",
  summary: "Run one rule now, on the rows its conditions name",
  description:
    "Run a rule by hand, now, on every row its conditions match (a recurring or quality-check rule without conditions acts on the sheet only). It is an ordinary edit: one undo step, recorded in the rule's history and in the activity log. ⚠ More rows than the ask-above setting PAUSES it to ask, as any run does. A time-based rule's clock is not moved.",
  kind: "mutate",
  params: z.object({ ruleId: z.string() }),
  handler: async ({ ruleId }) => {
    const r = await runNow(ruleId);
    if (r.error) return { error: r.error };
    const rule = (store().sheet.automations ?? []).find((x) => x.id === ruleId)!;
    const runs = (store().sheet.automationRuns ?? []).filter((x) => x.ruleId === ruleId);
    const last = runs[runs.length - 1];
    return { ruleId, name: rule.name, rows: r.rows ?? 0, outcome: last?.outcome ?? null, changes: last?.changes.length ?? 0, effects: last?.effects ?? [], problems: last?.problems ?? [] };
  },
});

register({
  name: "automation.history",
  title: "Automation history…",
  summary: "What automation rules did — each run, what it touched, before and after",
  description:
    "The run history, newest first: each run's cause, outcome (ran, paused, declined, skipped, stopped, failed), depth in a chain, the rows and cells it touched with before → after, what else it did (alerts, comments, baselines, snapshots) and what it could not do. `ruleId` narrows to one rule. ⚠ Undo reverses a run's edits, never its record.",
  kind: "read",
  params: z.object({ ruleId: z.string().optional(), limit: z.number().int().min(1).max(500).optional() }),
  handler: ({ ruleId, limit }) => {
    const runs = (store().sheet.automationRuns ?? []).filter((r) => !ruleId || r.ruleId === ruleId);
    return { total: runs.length, runs: [...runs].reverse().slice(0, limit ?? 50) };
  },
});

register({
  name: "automation.pending",
  title: "Automation waiting for you",
  summary: "Runs paused to ask you, and rules that came due while the app was closed",
  description: "What automation is waiting to ask: runs PAUSED because they would act on more rows than the ask-above setting (answer with automation.answer), and time-based rules that came due while the app was closed (answer with automation.catchUp). Nothing in either list has run.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const s = useAutomationStore.getState();
    return { paused: s.paused, catchUp: s.catchUp ?? [] };
  },
});

register({
  name: "automation.answer",
  title: "Answer a paused automation run",
  summary: "Let a paused run go ahead, or decline it",
  description: "A run that would act on more rows than the ask-above setting waits for this. `run: true` lets it act on the rows it named (still one undo step); `false` declines, and the history records that you did.",
  kind: "mutate",
  params: z.object({ pausedId: z.string(), run: z.boolean() }),
  handler: async ({ pausedId, run }) => {
    const r = await answerPaused(pausedId, run);
    return r.error ? { error: r.error } : { pausedId, ran: run };
  },
});

register({
  name: "automation.catchUp",
  title: "Run rules that came due while closed",
  summary: "Answer the catch-up question: run the rules you choose, skip the rest",
  description:
    "Owner's ruling: time-based rules that came due while the app was closed are ASKED about on open, never run silently. Pass the ids of the rules to run in `run`; every other rule in the question is skipped. Both are recorded in each rule's history, and a skipped rule is not asked about again for the same occurrences.",
  kind: "mutate",
  params: z.object({ run: z.array(z.string()).default([]) }),
  handler: async ({ run }) => {
    if (!useAutomationStore.getState().catchUp) return { error: "No rules are waiting to be caught up." };
    return answerCatchUp(run);
  },
});

register({
  name: "automation.checkDue",
  title: "Run due automation rules",
  summary: "Run recurring and date rules that have come due since the last check",
  description: "The time-based triggers. Runs every enabled recurring or date-reached rule that has come due since it was last checked. The app calls this on a timer while it is open; an agent may call it too. ⚠ What came due while the app was CLOSED is not run here — it is asked about (automation.pending).",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => {
    const before = (store().sheet.automationRuns ?? []).length;
    await checkDue();
    const ran = (store().sheet.automationRuns ?? []).slice(before);
    return { runs: ran.map((r) => ({ rule: r.ruleName, outcome: r.outcome, cause: r.cause })) };
  },
});

register({
  name: "row.lock",
  title: "Lock row",
  summary: "Lock rows so their cells cannot be edited until unlocked",
  description: "The row lock — a visible state, not a silent failure: a locked row shows a padlock and refuses cell edits, pastes and automation writes, each saying why. Give `rowIds`, or the selected row. `locked: false` unlocks. One undo step.",
  kind: "mutate",
  params: z.object({ rowIds: z.array(z.string()).optional(), locked: z.boolean().default(true) }),
  handler: ({ rowIds, locked }) => {
    const ids = rowIds ?? (store().selection.rowId ? [store().selection.rowId as string] : []);
    if (ids.length === 0) return { error: "No row given and none selected." };
    const unknown = ids.filter((id: string) => !store().sheet.rows.some((r) => r.id === id));
    if (unknown.length) return { error: `No row ${unknown[0]} on this sheet.` };
    store().setRowsLocked(ids as RowId[], locked);
    return { locked, rows: ids.length, lockedNow: (store().sheet.lockedRows ?? []).length };
  },
});

register({
  name: "row.unlock",
  title: "Unlock row",
  summary: "Unlock rows so their cells can be edited again",
  description: "Unlock rows locked by hand or by an automation rule. Give `rowIds`, or the selected row. One undo step.",
  kind: "mutate",
  params: z.object({ rowIds: z.array(z.string()).optional() }),
  handler: ({ rowIds }) => {
    const ids = rowIds ?? (store().selection.rowId ? [store().selection.rowId as string] : []);
    if (ids.length === 0) return { error: "No row given and none selected." };
    store().setRowsLocked(ids as RowId[], false);
    return { locked: false, rows: ids.length, lockedNow: (store().sheet.lockedRows ?? []).length };
  },
});

// ---------------------------------------------------------------------------
// Mark complete / Mark not started — spec.md §4.7's progress as one gesture.
//
// ⚠⚠ Found by the 0.6.4 drive sweep: % Complete (Duration) is engine-owned so the grid
// will not take a typed value, and the Gantt's progress handle cannot be grabbed on a bar
// at 0% — the only way to finish a task was the HIDDEN Actual finish column. The rules
// (which date, summaries, milestones) are `engine/progressMark.ts`'s, written down there.
// ⚠ ONE `setCells` for the whole selection, so one undo step however many rows it covers.
// ---------------------------------------------------------------------------


const progressParams = z.object({
  rowIds: z.array(z.string()).optional().describe("Defaults to the selected rows"),
  today: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe("The date to record against when the sheet has no data date. Defaults to today"),
});

function applyProgressPlan(plan: ReturnType<typeof planMarkComplete>) {
  if ("error" in plan) return plan;
  if (plan.writes.length) store().setCells(plan.writes as never);
  return {
    changed: plan.changed.length,
    unchanged: plan.unchanged.length,
    locked: plan.locked.length,
    summaries: plan.summaries.length,
    rows: plan.changed,
    asOf: plan.asOf,
    asOfSource: plan.asOfSource,
  };
}

register({
  name: "row.markComplete",
  title: "Mark complete",
  summary: "Record the selected rows as finished, with actual dates as of the data date or today",
  description:
    "Record rows as finished. Each unfinished task gets an actual start (its existing one, else its current start — or the data date if that is earlier) and an actual finish of the data date (today when the sheet has no data date) — or its current finish if that is earlier, so a task planned to end last month is recorded as ending then — never before its start. A milestone's actual start and finish are its own date, no later than the data date. Physical percent complete becomes 100% where that column exists. A summary row marks its unfinished tasks. Rows already finished are left exactly as they are, and locked rows are skipped. Give `rowIds`, or the selected rows. One undo step for all of them.",
  kind: "mutate",
  params: progressParams,
  handler: ({ rowIds, today }) => {
    const s = store();
    const ids = rowIds ?? selectedRowRange();
    return applyProgressPlan(planMarkComplete(s.sheet, s.derived, ids, today ?? localToday()));
  },
});

register({
  name: "row.markNotStarted",
  title: "Mark not started",
  summary: "Reopen the selected rows: clear their actual dates and progress",
  description:
    "Reopen rows. Clears actual start, actual finish, remaining duration, and the duration and physical percent complete on every task that has an actual date, so the schedule plans it again from its logic. A summary row reopens its tasks. Rows with no actual dates are left alone, and locked rows are skipped. Give `rowIds`, or the selected rows. One undo step for all of them.",
  kind: "mutate",
  params: progressParams,
  handler: ({ rowIds, today }) => {
    const s = store();
    const ids = rowIds ?? selectedRowRange();
    return applyProgressPlan(planMarkNotStarted(s.sheet, s.derived, ids, today ?? localToday()));
  },
});

// ---------------------------------------------------------------------------
// Split a task — spec.md §4.2's pause and resume (2026-10-07).
//
// ⚠ Invariant 9: the bar menu's *Split task here* and *Remove split*, a dragged piece of a split
// bar and the row details' pause list each end in one of these, so the palette and an agent reach
// exactly what the right-click does. The RULES are `engine/splitEdit.ts`'s; each is ONE cell write
// (the row's Splits cell), so one undo step.
// ---------------------------------------------------------------------------


/** The row's name as the grid shows it (its first column), for the sentence. */
function splitRowName(rowId: string): string {
  const { sheet } = store();
  const v = sheet.rows.find((r) => r.id === rowId)?.cells[sheet.columns[0]?.id ?? ""];
  return v === undefined || v === null ? "" : String(v);
}

/** Apply a split plan as ONE commit — or say why not, in words. */
function applySplitPlan(plan: SplitPlan, rowId: string) {
  if ("error" in plan) return plan;
  const before = store().sheet;
  store().setCell(plan.rowId as RowId, plan.columnId as ColumnId, plan.value as never);
  // ⚠ Measured, as `applyLinkWrite` does: a LOCKED row is left alone and the sheet is unchanged.
  if (store().sheet === before) return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to split it." };
  const task = store().derived?.tasks.get(rowId);
  return { row: rowId, splits: plan.value, said: plan.text, ...(task ? { start: task.start, finish: task.finish } : {}) };
}

register({
  name: "row.split",
  title: "Split a task…",
  summary: "Pause a task's work on a date and resume it later, pushing its finish out",
  description:
    "Split a task: its work stops on `at` (YYYY-MM-DD, a day inside its bar) and resumes `days` days later (default 1) — working days, or calendar days on a task whose duration is elapsed (ed). The duration stays the work; the finish moves out by the pause, and what follows the task moves with it. The pause is kept relative to the task's work, so it travels with the task when the task moves. A started task pauses only its remaining work. Refused, with the reason, on a summary, a milestone, a finished task, a day before the first day's work or after the last, and a day already inside a pause. Splitting at the first day of a later piece makes the pause before it longer. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The row id; defaults to the selected row"),
    at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("The first day of the pause, YYYY-MM-DD"),
    days: z.number().int().min(1).default(1).describe("How long the pause lasts, in the task's days"),
  }),
  handler: ({ row, at, days }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a task first." };
    const s = store();
    return applySplitPlan(planSplitAt(s.sheet, s.derived, String(id), at, days, splitRowName(String(id))), String(id));
  },
});

register({
  name: "row.unsplit",
  title: "Remove a split…",
  summary: "Close a pause in a task, or every pause, so the work runs straight through",
  description:
    "Remove a pause from a split task. `index` is which pause, counting from 0 in the order they fall; leave it out to remove every pause. The finish comes back in by the pause, and what follows the task moves with it. Refused when the task has no pause or no pause with that number. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The row id; defaults to the selected row"),
    index: z.number().int().min(0).optional().describe("Which pause, from 0; every pause when left out"),
  }),
  handler: ({ row, index }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a task first." };
    const s = store();
    return applySplitPlan(planUnsplit(s.sheet, s.derived, String(id), index, splitRowName(String(id))), String(id));
  },
});

register({
  name: "row.setSplit",
  title: "Change a pause's length…",
  summary: "Make one pause in a split task longer or shorter",
  description:
    "Set how long one pause in a split task lasts: `days` days (at least 1 — remove the split to close it), in the task's days. `index` is which pause, counting from 0 in the order they fall. The finish and what follows the task move by the difference. Dragging a later piece of a split bar does the same. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The row id; defaults to the selected row"),
    index: z.number().int().min(0).describe("Which pause, from 0"),
    days: z.number().int().min(1).describe("The pause's new length, in the task's days"),
  }),
  handler: ({ row, index, days }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a task first." };
    const s = store();
    return applySplitPlan(planSplitDays(s.sheet, s.derived, String(id), index, days, splitRowName(String(id))), String(id));
  },
});

// ---------------------------------------------------------------------------
// Hammock / level-of-effort rows — spec.md §4.11.
// ---------------------------------------------------------------------------

function applyHammockPlan(plan: HammockPlan, rowId: string) {
  if ("error" in plan) return plan;
  const before = store().sheet;
  store().setCell(plan.rowId as RowId, plan.columnId as ColumnId, plan.value as never);
  if (store().sheet === before) {
    return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to update its hammock." };
  }
  const task = store().derived?.tasks.get(rowId);
  if (plan.hammock === null) {
    return { row: rowId, cleared: true, said: plan.text };
  }
  return {
    row: rowId,
    hammock: plan.hammock,
    said: plan.text,
    ...(task ? { start: task.start, finish: task.finish, ...(task.spanDays !== undefined ? { spanDays: task.spanDays } : {}) } : {}),
  };
}

register({
  name: "row.setHammock",
  title: "Set hammock endpoints…",
  summary: "Bind a hammock / level-of-effort row so its span tracks two other rows",
  description:
    "Bind a hammock row (`row`, defaulting to the selected row) so its start tracks `startRow` (`startEnd`: start or finish, default start) and its finish tracks `finishRow` (`finishEnd`: start or finish, default finish). Its duration becomes derived and calendar-aware, and it cannot drive other rows or form a cycle. One undo step.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The row id to make a hammock; defaults to the selected row"),
    startRow: z.string().min(1).describe("The row id anchoring the hammock's start"),
    startEnd: z.enum(HAMMOCK_ENDS).default("start").describe("Whether to anchor to startRow's start or finish"),
    finishRow: z.string().min(1).describe("The row id anchoring the hammock's finish"),
    finishEnd: z.enum(HAMMOCK_ENDS).default("finish").describe("Whether to anchor to finishRow's start or finish"),
  }),
  handler: ({ row, startRow, startEnd, finishRow, finishEnd }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a row first." };
    const s = store();
    return applyHammockPlan(
      planSetHammock(s.sheet, String(id), startRow, startEnd, finishRow, finishEnd, splitRowName(String(id))),
      String(id),
    );
  },
});

register({
  name: "row.clearHammock",
  title: "Clear hammock",
  summary: "Unbind a hammock row and convert it back into an ordinary task",
  description:
    "Remove a row's hammock endpoint binding so it returns to being an ordinary task with an authored duration. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The hammock row id; defaults to the selected row"),
  }),
  handler: ({ row }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a hammock row first." };
    const s = store();
    return applyHammockPlan(planClearHammock(s.sheet, String(id), splitRowName(String(id))), String(id));
  },
});

// ---------------------------------------------------------------------------
// The Gantt bar menu's verbs — link, unlink, nudge (2026-10-03).
//
// ⚠ Invariant 9: the bar menu's *Link to…* and *Unlink*, and the timeline's
// Alt+Shift+←/→, are each a registered action first, so the palette and an agent
// reach exactly what the right-click does. The RULES are not here:
// `model/linkEdit.ts` owns what a link may be (the drag asks it too), and a nudge
// is the drag's own move — `model/barNudgeSurface.ts` says why it is a seam.
// ---------------------------------------------------------------------------

/** A link write, applied as ONE commit — or the reason it was refused, in words. */
function applyLinkWrite(w: ReturnType<typeof addLinkWrite>): { error: string } | null {
  if ("error" in w) return w;
  const before = store().sheet;
  store().setCell(w.rowId as RowId, w.columnId as ColumnId, w.value as never);
  // ⚠ Measured: `setCell` leaves a LOCKED row alone and returns the same sheet. Reporting a link
  // that was never written would be a lie the person only finds when the schedule disagrees.
  if (store().sheet === before) return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to change its links." };
  return null;
}

register({
  name: "row.link",
  title: "Link two rows…",
  summary: "Make one row depend on another, finish-to-start unless you say otherwise",
  description:
    "Add a dependency: `to` depends on `from` (from is the predecessor). Type defaults to FS and lag to 0 days. Refused, with the reason, when it would link a row to itself, touch a summary (a summary's dates come from its children, so logic on it is ignored), duplicate an existing link between the two, or make a loop. One undo step. The Gantt's link drag and its bar menu's Link to… apply the same rule.",
  kind: "mutate",
  params: z.object({
    from: z.string().min(1).describe("The predecessor's row id"),
    to: z.string().min(1).describe("The successor's row id — the row that gains the predecessor"),
    type: z.enum(RELATIONSHIP_TYPES).default("FS"),
    lagDays: z.number().int().default(0).describe("Lag in working days; negative is a lead"),
  }),
  handler: ({ from, to, type, lagDays }) => {
    const refused = applyLinkWrite(addLinkWrite(store().sheet, from, to, type, lagDays));
    if (refused) return refused;
    return { linked: true, from, to, type, lagDays };
  },
});

register({
  name: "row.unlink",
  title: "Remove a link…",
  summary: "Remove the dependency between two rows",
  description:
    "Remove the dependency `from` → `to` (from is the predecessor), whatever its type and lag. Refused when the two are not linked. One undo step. The Gantt bar menu's Unlink lists a row's links both ways and calls this.",
  kind: "mutate",
  params: z.object({
    from: z.string().min(1).describe("The predecessor's row id"),
    to: z.string().min(1).describe("The successor's row id"),
  }),
  handler: ({ from, to }) => {
    const refused = applyLinkWrite(removeLinkWrite(store().sheet, from, to));
    if (refused) return refused;
    return { unlinked: true, from, to };
  },
});

register({
  name: "row.nudge",
  title: "Move a bar by days…",
  summary: "Move the selected bar earlier or later by whole days, exactly as dragging it would",
  description:
    "Move a row's bar by `days` (negative is earlier) through the SAME rules as dragging it on the Gantt: an unstarted auto-scheduled row gains a start-no-earlier-than constraint (or the drag constraint the settings choose) and what follows it moves by logic; a manual row's start moves; a started row moves its actual start and a finished row both actuals; a move earlier stops at the earliest date its logic allows, and an actual date stops at the data date (today without one) — the result says which. A summary is refused. One undo step, and the app shows a notice with Undo. `rowId` defaults to the selected row; with no `rowId` and several rows selected, every selected row moves together, as `rows.move` does.",
  kind: "mutate",
  params: z.object({
    days: z
      .number()
      .int()
      .refine((d) => d !== 0, "Give a non-zero number of days.")
      .describe("Whole days; negative moves earlier"),
    rowId: z.string().optional().describe("Defaults to the selected row"),
  }),
  handler: ({ days, rowId }) => {
    // ⚠ Several rows selected and none named: the whole selection moves — the menu's *Move a day
    // later* means the bars you have selected, as the timeline's key does.
    if (!rowId) {
      const selected = selectedRowRange();
      if (selected.length > 1) return movedResult(moveBars(selected, days), selected);
    }
    const id = rowId ?? store().selection.rowId;
    if (!id) return { error: "Select a row first." };
    const out = nudgeBar(String(id), days);
    // ⚠ A stopped move that still wrote something is NOT an error — it moved, as far as it could.
    // ⚠⚠ A refusal the app's notice has ALREADY said is returned as `said`, not `error`: the menu
    // bar and the palette print an `error` as well, and the reason appeared twice (2026-10-03). An
    // agent reads `moved: false` and `said` all the same.
    if (out.moved) return { moved: true, row: id, said: out.text };
    return out.shown ? { moved: false, row: id, said: out.text } : { moved: false, error: out.text };
  },
});

/** A several-row move's outcome as an action result — the same `said`/`error` split `row.nudge` makes. */
function movedResult(out: ReturnType<typeof moveBars>, rows: readonly string[]) {
  if (out.moved) return { moved: true, rows: [...rows], said: out.text };
  return out.shown ? { moved: false, rows: [...rows], said: out.text } : { moved: false, error: out.text };
}

register({
  name: "rows.move",
  title: "Move several bars by days…",
  summary: "Move every selected bar earlier or later by the same whole days, as dragging them together would",
  description:
    "Move several rows' bars by the same `days` (negative is earlier) in one step, each by the rule that fits it — the same rules as dragging one bar: an unstarted auto-scheduled row gains a start-no-earlier-than constraint (or the drag constraint the settings choose) and what follows it moves by logic; a manual row's start moves; a started row moves its actual start and a finished row both actuals. Each row stops at its own limit — a move earlier at the earliest date its logic allows, an actual date at the data date (today without one). Summaries and locked rows are skipped. One undo step for all of them, and one notice that says how many moved and which stopped or were skipped, and why. `rows` defaults to the selected rows; one row behaves exactly as `row.nudge`.",
  kind: "mutate",
  params: z.object({
    days: z
      .number()
      .int()
      .refine((d) => d !== 0, "Give a non-zero number of days.")
      .describe("Whole days; negative moves earlier"),
    rows: z.array(z.string().min(1)).optional().describe("Row ids to move; defaults to the selected rows"),
  }),
  handler: ({ days, rows }) => {
    const ids = rows ?? selectedRowRange();
    if (ids.length === 0) return { error: "Select the rows to move first." };
    return movedResult(moveBars(ids, days), ids);
  },
});

// ---------------------------------------------------------------------------
// Link selected / Unlink selected — the several-row link verbs (2026-10-07).
//
// ⚠ The RULES are `model/linkChain.ts`'s (summaries left out, pairs already linked skipped, a loop
// refuses the whole chain, a locked successor skipped). Here: which rows (the selection in the order
// it is SHOWN — `store/displayOrder.ts`), ONE `setCells` so one undo step, and ONE notice with Undo.
// ⚠ The notice is the action's, so the Schedule menu, the bar and row menus, the chords, the palette
// and an agent all produce the same single sentence; `ui/resultSentence.ts` stays quiet on `said`.
// A refusal is returned as `error` and shown by whichever door asked.
// ---------------------------------------------------------------------------


/** The selected rows in the order the schedule shows them — the sheet's order with nothing on screen. */
function selectedShown(): string[] {
  const { selection, sheet } = store();
  return selectedInDisplayOrder(selection, sheet);
}

/** One `setCells` (one undo step), then the one notice — with Undo while it would undo this. */
function commitLinkPlan(writes: { rowId: string; columnId: string; value: string[] }[], text: string): void {
  store().setCells(writes as never);
  useNoticeStore.getState().show(text, { tone: "info", undoAfter: store().sheet });
}

register({
  name: "rows.link",
  title: "Link selected tasks",
  summary: "Chain the selected tasks one after another, finish-to-start, in the order shown",
  description:
    "Link the selected tasks into a chain in the order the schedule shows them, top to bottom — not the order they were clicked: each task becomes the predecessor of the next (A then B then C). Type defaults to FS (finish-to-start) and lag to 0 working days. Summary rows are left out of the chain, because a summary's dates come from its tasks and the schedule ignores links on one. A neighbouring pair that is already linked, by any type, is left as it is and counted. A locked task is skipped and named. If any new link would make a loop, nothing is linked and the reason names the two tasks. Refused when fewer than two tasks are selected. One undo step for every link, and one notice saying how many were linked. `rows` (row ids, in the order to chain them) defaults to the selected rows as shown. `Mod+L`.",
  kind: "mutate",
  params: z.object({
    rows: z.array(z.string().min(1)).optional().describe("Row ids to chain, in order; defaults to the selected rows as shown"),
    type: z.enum(RELATIONSHIP_TYPES).default("FS").describe("The relationship type of every link; FS unless you say otherwise"),
    lagDays: z.number().int().default(0).describe("Lag on every link in working days; negative is a lead"),
  }),
  handler: ({ rows, type, lagDays }) => {
    const plan = planLinkChain(store().sheet, rows ?? selectedShown(), type, lagDays);
    if ("error" in plan) return plan;
    commitLinkPlan(plan.writes, plan.text);
    return {
      linked: plan.linked.length,
      tasks: plan.tasks,
      links: plan.linked,
      alreadyLinked: plan.alreadyLinked,
      summariesLeftOut: plan.summaries,
      lockedSkipped: plan.locked.map((p) => p.to),
      type,
      lagDays,
      said: plan.text,
    };
  },
});

register({
  name: "rows.unlink",
  title: "Unlink selected tasks",
  summary: "Remove every link between the selected tasks, keeping their links to other tasks",
  description:
    "Remove every link BETWEEN the selected tasks, in either direction and of any type or lag — whether or not the two are next to each other. Links from a selected task to a task outside the selection, or from outside into it, are kept. A link into a locked task is kept and named. Refused when fewer than two tasks are selected, or when none of them are linked to each other. One undo step, and one notice saying how many links were removed. `rows` (row ids) defaults to the selected rows as shown. `Mod+Shift+U`.",
  kind: "mutate",
  params: z.object({
    rows: z.array(z.string().min(1)).optional().describe("Row ids whose links to each other are removed; defaults to the selected rows as shown"),
  }),
  handler: ({ rows }) => {
    const plan = planUnlinkAmong(store().sheet, rows ?? selectedShown());
    if ("error" in plan) return plan;
    commitLinkPlan(plan.writes, plan.text);
    return { unlinked: plan.unlinked.length, links: plan.unlinked, lockedKept: plan.locked, said: plan.text };
  },
});

// ---------------------------------------------------------------------------
// Comments — spec.md §13.1
//
// ⚠⚠ **§13.1's SHEET-LEVEL conversation was reachable by nothing.** The clause
// is "threaded, per row, **and** a sheet-level conversation", `CommentSchema`
// says outright that `rowId: null` "is a real value here, not 'unset'" and
// "must not be reachable only by omitting a field" — and `threadRoots(comments,
// null)` was never called. `RowComments` returns early without a selected row
// and always passes a real id. The model supported it, the store supported it,
// and no surface reached it.
//
// ⚠ Zero comment actions existed either, so it was not an agent's to reach.
// Invariant 9 again, on a capability the model documents in its own schema.
// ---------------------------------------------------------------------------

register({
  name: "comment.list",
  title: "Read comments",
  summary: "Read a row's conversation, or the sheet-level one",
  description:
    "The comment threads. Give `rowId` for one row's conversation; omit it for the SHEET-level conversation, which is a distinct thread rather than 'all comments'. ⚠ Pass `all: true` for every thread on the schedule. ⚠ Resolved threads are returned and marked, never hidden — they are kept, collapsed.",
  kind: "read",
  params: z.object({
    rowId: z.string().optional(),
    all: z.boolean().optional().describe("Every thread, row-level and sheet-level."),
  }),
  handler: ({ rowId, all }) => {
    const comments = useCommentsStore.getState().comments;
    const roots = all
      ? comments.filter((c) => c.parentId === null).sort((a, b) => a.at - b.at)
      : threadRoots(comments, rowId ?? null);
    return {
      // ⚠ Says WHICH thread was read, so an omitted `rowId` cannot be mistaken
      // for "everything" by a caller that expected it to mean that.
      scope: all ? "all" : rowId ? `row ${rowId}` : "the sheet-level conversation",
      threads: roots.map((root) => ({
        id: root.id,
        rowId: root.rowId,
        author: root.author,
        at: root.at,
        body: root.deletedAt ? null : root.body,
        deleted: root.deletedAt !== null,
        // ⚠ `isResolved`, not the expression: §13.1's rule is "a thread is
        // resolved when its ROOT is, not when every reply is", and the inline
        // version was right only because this variable happens to be named
        // `root`. The rule and its reason live in `model/comment.ts`.
        resolved: isResolved(root),
        resolvedBy: root.resolvedBy,
        replies: repliesTo(comments, root.id).map((r) => ({
          id: r.id,
          author: r.author,
          at: r.at,
          body: r.deletedAt ? null : r.body,
          deleted: r.deletedAt !== null,
        })),
      })),
    };
  },
});

register({
  name: "comment.add",
  title: "Post a comment",
  summary: "Post a comment on a row or on the sheet, optionally as a reply",
  description:
    "Add a comment. Give `rowId` to comment on a row, or omit it for the sheet-level conversation. `parentId` makes it a reply. ⚠⚠ An @mention GRANTS the mentioned person sight of that row — recorded, attributed and revocable, and it appears wherever permissions are listed. ⚠ A commenter cannot mention somebody into a row they cannot see themselves. ⚠ `at` is supplied, never read from a clock, so the model stays reproducible.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().nullable().optional(),
    parentId: z.string().nullable().optional(),
    body: z.string().min(1),
    at: z.number().int().nonnegative().describe("Epoch ms. ⚠ Supplied, never Date.now()."),
    author: z.string().optional().describe("Defaults to the configured identity."),
  }),
  handler: ({ rowId, parentId, body, at, author }) => {
    const actor = author ?? useSettingsStore.getState().settings.collab.identity;
    /**
     * ⚠ Refused rather than posted anonymously. `RowComments` makes the same
     * choice and says why: acting as an empty string would make every
     * unidentified person the same author and able to edit each other's
     * comments — and §13.1's mention grants are attributed to the commenter.
     */
    if (!actor) {
      return { posted: false, reason: "No identity is set, and a comment must be attributable." };
    }

    const target = rowId ?? null;
    if (target !== null && !store().sheet.rows.some((r) => r.id === target)) {
      return { posted: false, reason: `No row ${target} on this sheet.` };
    }

    const created = useCommentsStore.getState().add({
      rowId: target,
      parentId: parentId ?? null,
      author: actor,
      body,
      at,
      // ⚠ Handed over rather than reached for: `commentsStore` reading
      // `store/sheetStore` for this one id was half of §5's last layer cycle,
      // and this is the surface that legitimately holds both.
      sheetId: String(store().sheet.id),
    });
    return {
      posted: true,
      id: created.id,
      // ⚠ Echoed so a caller that omitted `rowId` can see it landed on the
      // sheet-level thread rather than silently on a row.
      scope: target === null ? "the sheet-level conversation" : `row ${target}`,
    };
  },
});

register({
  name: "comment.resolve",
  title: "Resolve or reopen a thread",
  summary: "Resolve a thread or reopen it",
  description:
    "Resolve or unresolve a comment thread. ⚠ A thread is resolved when its ROOT is, not when every reply is — resolving a reply is meaningless and is refused. ⚠ Resolved threads are RETAINED and collapsed, never deleted.",
  kind: "mutate",
  params: z.object({
    id: z.string().min(1),
    resolved: z.boolean().default(true),
    at: z.number().int().nonnegative(),
    actor: z.string().optional(),
  }),
  handler: ({ id, resolved, at, actor }) => {
    const who = actor ?? useSettingsStore.getState().settings.collab.identity;
    if (!who) return { resolved: false, reason: "No identity is set." };

    const comment = useCommentsStore.getState().comments.find((c) => c.id === id);
    if (!comment) return { resolved: false, reason: `No comment with id ${id}.` };
    // ⚠ `model/comment.ts` states the rule; enforcing it here keeps an agent
    // from creating a state the UI has no way to render.
    if (comment.parentId !== null) {
      return { resolved: false, reason: "Resolve the thread's root, not a reply." };
    }

    useCommentsStore.getState().resolve(id, who, resolved, at);
    return { resolved: true, id, nowResolved: resolved };
  },
});
