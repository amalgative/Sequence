import { durationCellOf, NO_ARGS, register, store } from "./context";
import { ACTION_KINDS, AutomationRuleSchema, TRIGGER_KINDS, UNAVAILABLE_ACTIONS, UNAVAILABLE_TRIGGERS, type AutomationRule } from "../../model/automation";
import { ruleSentence } from "../../model/automationSentence";
import { findLoop, loopSentence, ruleProblems } from "../../engine/automation";
import { answerCatchUp, answerPaused, automationNow, checkDue, MAX_DEPTH, runNow, sentenceNames } from "../automation";
import { useAutomationStore } from "../../state/automationStore";
import { z } from "zod";
import { type RowId } from "../../model";
import { newId } from "../../model/ids";
import { assignmentLabel, AssignmentSchema, UNIT_KINDS } from "../../model/assignment";
import { LOAD_UNITS, bucketLabel, loadBlocker, resourceLoad } from "../../engine/resourceLoad";
import { useResourceLoadStore } from "../../state/resourceLoadStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useSettingsStore } from "../../state/settingsStore";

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

