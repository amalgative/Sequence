import { durationCellOf, NO_ARGS, register, store } from "./context";
import { ACTION_KINDS, AutomationRuleSchema, RECURRENCES, TRIGGER_KINDS, UNAVAILABLE_ACTIONS, UNAVAILABLE_TRIGGERS, type AutomationRule } from "../../model/automation";
import { APPROVAL_DECISIONS, APPROVAL_MODES, WORKFLOW_REQUEST_KINDS, WORKFLOW_REQUEST_STATUSES } from "../../model/workflowRequest";
import { rowLabel } from "../../model/rowLabel";
import { calendarsFor, peopleCalendarsOf, scheduleProject } from "../../engine/bridge";
import { RESOURCE_LOAD_SCOPES } from "../../model/dashboard";
import { WEEKDAY_NAMES } from "../../model/dates";
import { personCalendarDef } from "../../engine/resourceCalendar";
import {
  datesBetween,
  exceptionRuns,
  mergeExceptions,
  removeExceptions,
  ResourceCalendarSchema,
  type ResourceCalendar,
} from "../../model/resourceCalendar";
import {
  describePattern,
  MONTH_BY,
  NTH_NAMES,
  NTHS,
  occurrenceDates,
  occurrencesOf,
  patternProblem,
  RecurrencePatternSchema,
  recurrenceWorkingDay,
  recurringTaskOf,
  type RecurrencePattern,
} from "../../model/recurrence";
import { ruleSentence } from "../../model/automationSentence";
import { dryRunAutomationRule, findLoop, loopSentence, ruleProblems } from "../../engine/automation";
import { answerCatchUp, answerPaused, automationNow, checkDue, MAX_DEPTH, runNow, sentenceNames, workflowEvent } from "../automation";
import { useAutomationStore } from "../../state/automationStore";
import { z } from "zod";
import { type RowId } from "../../model";
import { newId } from "../../model/ids";
import { assignmentLabel, AssignmentSchema, UNIT_KINDS } from "../../model/assignment";
import { LOAD_UNITS, bucketLabel, loadBlocker, projectLoadBlocker, projectResourceLoad, resourceLoad, type ProjectResourceLoadResult } from "../../engine/resourceLoad";
import { useResourceLoadStore } from "../../state/resourceLoadStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useWorkflowRequestDialogStore } from "../../state/workflowRequestDialogStore";
import type { ResourceLoadExportRow } from "../../io/export/analyticsExport";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function collectResourceLoadRows(): ResourceLoadExportRow[] {
  const { sheet, derived } = store();
  const pool = useResourcePoolStore.getState().pool;
  const assignCounts = new Map<string, number>();
  for (const list of Object.values(sheet.assignments ?? {})) {
    for (const a of list) {
      assignCounts.set(a.resourceId, (assignCounts.get(a.resourceId) ?? 0) + 1);
    }
  }
  const loadById = new Map<string, { peak: number; peakDate: string; overDays: number; indDays: number; personDays: number }>();
  if (derived && sheet.resourcingEnabled) {
    const weekStart = useSettingsStore.getState().settings.grid.firstDayOfWeek;
    const loaded = resourceLoad(derived, sheet.assignments ?? {}, pool, {
      unit: "day",
      weekStart,
      people: peopleCalendarsOf(sheet),
    });
    for (const sr of loaded.series) {
      let peakDate = "";
      let bestPeak = -1;
      for (const b of sr.buckets) {
        if (b.peak >= bestPeak && b.peak > 0) {
          bestPeak = b.peak;
          peakDate = b.peakDate || b.start;
        }
      }
      loadById.set(sr.resourceId, {
        peak: Math.round(sr.peak * 100) / 100,
        peakDate,
        overDays: sr.overDays,
        indDays: sr.indeterminateDays,
        personDays: Math.round(sr.personDays * 100) / 100,
      });
    }
  }
  const poolById = new Map(pool.map((r) => [String(r.id), r]));
  const orderedIds: string[] = [...pool.map((r) => String(r.id))];
  for (const id of assignCounts.keys()) {
    if (!poolById.has(id)) orderedIds.push(id);
  }
  return orderedIds.map((id) => {
    const res = poolById.get(id);
    const load = loadById.get(id);
    const cap = res?.capacity?.[0];
    const capStr = cap
      ? cap.count !== null
        ? String(cap.count)
        : cap.percent !== null
          ? `${cap.percent}%`
          : "100%"
      : "100%";
    const unitStr = res?.rates?.[0]?.unit ?? "day";
    return {
      resourceId: id,
      resource: res?.name ?? `Unknown (${id})`,
      kind: res?.kind ?? "unknown",
      capacity: capStr,
      unit: unitStr,
      assignments: assignCounts.get(id) ?? 0,
      totalPersonDays: load?.personDays ?? 0,
      peakLoad: load?.peak ?? 0,
      peakDate: load?.peakDate ?? "",
      overAllocatedDays: load?.overDays ?? 0,
      indeterminateDays: load?.indDays ?? 0,
    };
  });
}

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
    "Each resource's load over time, in periods of a day, a week or a month: the busiest day's load in each period (percent of one full-time unit) beside the lowest capacity in it, the person-days demanded, every task contributing, and whether any day in the period is over capacity. A period is over-allocated when it holds an over-capacity day. Load counts working days only, excluding summary and finished rows. Pass scope='allProjectSheets' to aggregate demand across every scheduled sheet in this project, or omit for the active schedule only. When there is nothing to show, `blocked` says why and how to fix it.",
  kind: "read",
  params: z.object({
    resource: z.string().optional().describe("One resource, by id or name. Omit for every resource the schedule assigns."),
    unit: z.enum(LOAD_UNITS).optional().describe("Period length: day, week (the default) or month."),
    from: z.string().optional().describe("First day to cover, YYYY-MM-DD. Omit to start at the first loaded day."),
    to: z.string().optional().describe("Last day to cover, YYYY-MM-DD. Omit to end at the last loaded day."),
    scope: z.enum(RESOURCE_LOAD_SCOPES).optional().describe("activeSheet (default) or allProjectSheets"),
  }),
  handler: ({ resource, unit, from, to, scope }) => {
    const { sheet, sheets, derived } = store();
    const pool = useResourcePoolStore.getState().pool;
    const allProject = scope === "allProjectSheets";

    const resultsBySheetId = new Map<string, typeof derived>();
    const peopleBySheet = new Map<string, ReturnType<typeof peopleCalendarsOf>>();
    if (allProject) {
      for (const s of sheets) {
        if (!s.scheduleEnabled) continue;
        resultsBySheetId.set(String(s.id), s.id === sheet.id ? derived : scheduleProject(sheets, s.id));
        peopleBySheet.set(String(s.id), peopleCalendarsOf(s));
      }
      const blocked = projectLoadBlocker(sheets, pool, resultsBySheetId, peopleBySheet);
      if (blocked) return { blocked, resources: [] };
    } else {
      const blocked = loadBlocker(sheet, pool, derived, peopleCalendarsOf(sheet));
      if (blocked) return { blocked, resources: [] };
    }

    let resourceIds: string[] | undefined;
    if (resource) {
      const found = pool.find((r) => r.id === resource) ?? pool.find((r) => r.name === resource);
      const assigned = allProject
        ? sheets.some((s) => Object.values(s.assignments ?? {}).some((l) => l.some((a) => a.resourceId === resource)))
        : Object.values(sheet.assignments).some((l) => l.some((a) => a.resourceId === resource));
      if (!found && !assigned) return { error: `No resource ${resource} in the pool or on this schedule. Call resource.pool to list them.` };
      resourceIds = [found?.id ?? resource];
    }
    const weekStart = useSettingsStore.getState().settings.grid.firstDayOfWeek;
    const u = unit ?? "week";
    const r = allProject
      ? projectResourceLoad(sheets, resultsBySheetId, pool, { unit: u, weekStart, resourceIds, from, to, peopleBySheet })
      : resourceLoad(derived!, sheet.assignments, pool, { unit: u, weekStart, resourceIds, from, to, people: peopleCalendarsOf(sheet) });
    const rowMeta = allProject ? (r as ProjectResourceLoadResult).rowMeta : null;
    const nameCol = sheet.columns[0]?.id ?? "";
    const rowName = (id: string) => rowMeta?.get(id)?.rowName ?? (String(sheet.rows.find((row) => String(row.id) === id)?.cells[nameCol] ?? "") || null);
    const r1 = (n: number) => Math.round(n * 10) / 10;
    return {
      unit: u,
      range: r.range,
      scope: allProject ? "All project sheets." : "This schedule only.",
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
          rows: b.rows.map((x) => ({
            rowId: x.rowId,
            name: rowName(x.rowId),
            ...(rowMeta?.get(x.rowId) ? { sheetId: rowMeta.get(x.rowId)!.sheetId, sheetName: rowMeta.get(x.rowId)!.sheetName } : {}),
            personDays: r1(x.personDays),
            atPeak: r1(x.atPeak),
          })),
        })),
      })),
    };
  },
});

register({
  name: "resource.exportLoadCsv",
  title: "Export resource load as CSV…",
  summary: "Export workspace resource pool, assignments, peak load, and over-allocated days as CSV",
  description:
    "Formats the resource pool and active schedule load metrics (assignments, total person-days, peak load, peak date, over-allocated days) into RFC-4180 CSV.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const { resourceLoadToCsv } = await import("../../io/export/analyticsExport");
    const { sheet } = store();
    const rows = collectResourceLoadRows();
    const csv = resourceLoadToCsv(rows, sheet.name);
    const overAllocatedCount = rows.filter((r) => r.overAllocatedDays > 0).length;
    return { name: sheet.name, resourceCount: rows.length, overAllocatedCount, csv };
  },
});

register({
  name: "resource.exportLoadXlsx",
  title: "Export resource load as XLSX…",
  summary: "Export workspace resource pool, assignments, peak load, and over-allocated days as XLSX",
  description:
    "Builds a styled .xlsx workbook (base64-encoded) summarizing the resource pool, assignments, total person-days, peak load, and over-allocated days.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const { resourceLoadToXlsx } = await import("../../io/export/analyticsExport");
    const { sheet } = store();
    const rows = collectResourceLoadRows();
    const bytes = resourceLoadToXlsx(rows, sheet.name, Date.now());
    const overAllocatedCount = rows.filter((r) => r.overAllocatedDays > 0).length;
    return {
      name: sheet.name,
      resourceCount: rows.length,
      overAllocatedCount,
      xlsxBase64: toBase64(bytes),
    };
  },
});

register({
  name: "resource.duplicate",
  title: "Duplicate resource",
  summary: "Clone a workspace resource including its rates and capacity curve",
  description: "Duplicate an existing resource in the workspace resource pool with fresh resource and rate ids.",
  kind: "mutate",
  params: z.object({ resourceId: z.string().min(1) }),
  handler: ({ resourceId }) => {
    const copy = useResourcePoolStore.getState().duplicate(resourceId);
    if (!copy) return { error: `No resource ${resourceId} in the workspace pool.` };
    return { duplicated: copy.id, name: copy.name, kind: copy.kind };
  },
});

register({
  name: "resource.exportPoolJson",
  title: "Export resource pool JSON",
  summary: "Serialize the workspace resource pool (names, kinds, rates, capacity) as portable JSON",
  description: "Export all workspace resources, rates, and capacity curves as a portable JSON bundle.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const pool = useResourcePoolStore.getState().pool;
    return {
      filename: "amalgative-resource-pool.json",
      json: JSON.stringify({ version: 1, resources: pool }, null, 2),
      count: pool.length,
    };
  },
});

register({
  name: "resource.importPoolJson",
  title: "Import resource pool JSON",
  summary: "Validate and append resources from JSON into the workspace pool",
  description: "Parse a JSON resource pool export ({ resources: [...] }, an array, or a single resource object) and append valid resources with fresh ids.",
  kind: "mutate",
  params: z.object({ json: z.string().min(1) }),
  handler: ({ json }) => {
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(json);
    } catch (e) {
      return { error: `Invalid resource pool JSON: ${e instanceof Error ? e.message : String(e)}` };
    }
    const items = Array.isArray(parsedRaw)
      ? parsedRaw
      : typeof parsedRaw === "object" && parsedRaw !== null && Array.isArray((parsedRaw as { resources?: unknown }).resources)
        ? (parsedRaw as { resources: unknown[] }).resources
        : [parsedRaw];
    return useResourcePoolStore.getState().importResources(items);
  },
});

register({
  name: "view.resourceLoad",
  title: "Show resource load under the Gantt",
  summary: "Show or hide the resource load chart under the Gantt, and choose the resource and period it shows",
  description:
    "Show or hide the chart of resource load under the Gantt — lined up with the Gantt's own zoom and scroll, over-allocated periods in red. Omit `shown` to toggle. `resource` (id or name) chooses whose load is drawn, `unit` the period (auto follows the zoom), `mode` stacks each bar by task or draws one bar per period, `scope` picks activeSheet or allProjectSheets. A view setting only: it changes nothing in the schedule and is not saved. resource.load returns the same figures as data.",
  kind: "read",
  params: z
    .object({
      shown: z.boolean().optional().describe("true to show, false to hide; omit to toggle"),
      resource: z.string().optional().describe("Resource id or name to chart"),
      unit: z.enum(["auto", ...LOAD_UNITS]).optional(),
      mode: z.enum(["stacked", "single"]).optional(),
      scope: z.enum(RESOURCE_LOAD_SCOPES).optional(),
    })
    .strict(),
  handler: ({ shown, resource, unit, mode, scope }) => {
    const st = useResourceLoadStore.getState();
    if (resource !== undefined) {
      const pool = useResourcePoolStore.getState().pool;
      const found = pool.find((r) => r.id === resource) ?? pool.find((r) => r.name === resource);
      if (!found) return { error: `No resource ${resource} in the pool. Call resource.pool to list them.` };
      st.setResource(found.id);
    }
    if (unit !== undefined) st.setUnit(unit);
    if (mode !== undefined) st.setMode(mode);
    if (scope !== undefined) st.setScope(scope);
    st.setShown(shown ?? !st.shown);
    const after = useResourceLoadStore.getState();
    return { shown: after.shown, resourceId: after.resourceId, unit: after.unit, mode: after.mode, scope: after.scope };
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

function calendarPerson(resource: string): { id: string; name: string | null } | { error: string } {
  const pool = useResourcePoolStore.getState().pool;
  const found = pool.find((r) => r.id === resource) ?? pool.find((r) => r.name === resource);
  if (found) return { id: found.id, name: found.name };
  const sheet = store().sheet;
  const assigned = Object.values(sheet.assignments).some((l) => l.some((a) => a.resourceId === resource));
  if (assigned || resource in sheet.resourceCalendars) return { id: resource, name: null };
  return { error: `No resource ${resource} in the pool or on this schedule. Call resource.pool to list them.` };
}

function calendarView(id: string, name: string | null) {
  const sheet = store().sheet;
  const entry = sheet.resourceCalendars[id] ?? null;
  const calendars = calendarsFor(sheet);
  const project = calendars[0]!;
  const baseId = entry?.baseCalendarId ?? null;
  const base = baseId === null ? project : (calendars.find((c) => c.id === baseId) ?? project);
  const def = entry ? personCalendarDef(id, entry, calendars) : null;
  const rows = [...(store().derived?.tasks ?? new Map()).entries()].filter(
    ([, t]) => t.explanation?.calendar.source === "resource" && t.explanation.calendar.id.split(/[:+]/).includes(id),
  );
  return {
    resourceId: id,
    name,
    hasOwnCalendar: entry !== null,
    basedOn: { id: base.id, name: base.name, isProjectCalendar: base.id === project.id },
    workdays: def?.workdays ?? base.workdays,
    ownWorkdays: entry?.workdays !== undefined,
    hoursPerDay: (def ?? base).hoursPerDay ?? null,
    leave: exceptionRuns(entry?.exceptions ?? []).map((r) => ({
      from: r.from,
      to: r.to,
      days: r.dates.length,
      kind: r.working ? "extra working day" : "leave",
      ...(r.note ? { note: r.note } : {}),
    })),
    rowsWorkedToIt: rows.length,
    note: !sheet.resourcingEnabled
      ? "Resourcing is off for this schedule, so nobody's own calendar moves any dates until it is turned on."
      : entry === null
        ? "No calendar of their own: the rows they drive work to the project calendar."
        : "Rows this person drives work to this calendar unless the row names its own; rows several people drive work only the days they all work.",
  };
}

function baseRefusal(base: string | null | undefined): string | null {
  if (base === undefined || base === null) return null;
  const calendars = calendarsFor(store().sheet);
  if (calendars.some((c) => c.id === base)) return null;
  return `No calendar ${base} on this schedule. Call schedule.calendars to list them, or pass null for the project calendar.`;
}

register({
  name: "resource.calendar",
  title: "A person's own calendar",
  summary: "The working week, hours and leave a person works to on this schedule",
  description:
    "A person's own working calendar on this schedule: which calendar it starts from, their working weekdays and hours, and their dated leave and extra working days, with how many rows currently work to it. Tasks they drive follow it, so their leave moves those tasks. A person with no calendar of their own works to the project calendar.",
  kind: "read",
  params: z.object({
    resource: z.string().min(1).describe("The person, by name or id"),
  }),
  handler: ({ resource }) => {
    const who = calendarPerson(resource);
    if ("error" in who) return who;
    return calendarView(who.id, who.name);
  },
});

register({
  name: "resource.setCalendar",
  title: "Set a person's working week",
  summary: "Give a person their own calendar — which calendar it starts from, their weekdays and their hours",
  description:
    "Gives a person their own working calendar on this schedule, or changes it. Choose the calendar it starts from (one of this schedule's calendars, or null for the project calendar), and optionally their own working weekdays and hours a day. Leave a field out to keep it as it is. Tasks this person drives then follow their calendar: a task with only them on it works their days, and a task several people drive works only the days they all work. A row with its own calendar keeps it. Pass clear: true to remove their calendar and return them to the project calendar.",
  kind: "mutate",
  params: z.object({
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
  }),
  handler: ({ resource, base, workdays, hoursPerDay, clear }) => {
    const who = calendarPerson(resource);
    if ("error" in who) return who;
    const s = store();
    const finishBefore = s.derived?.projectFinish ?? null;
    if (clear) {
      s.setResourceCalendar(who.id, null);
      return { ...calendarView(who.id, who.name), projectFinish: { before: finishBefore, after: store().derived?.projectFinish ?? null } };
    }
    const refused = baseRefusal(base);
    if (refused) return { error: refused };
    const current = s.sheet.resourceCalendars[who.id] ?? ResourceCalendarSchema.parse({});
    const next: ResourceCalendar = { ...current };
    if (base !== undefined) next.baseCalendarId = base;
    if (workdays === null) delete next.workdays;
    else if (workdays !== undefined) next.workdays = workdays;
    if (hoursPerDay === null) delete next.hoursPerDay;
    else if (hoursPerDay !== undefined) next.hoursPerDay = hoursPerDay;
    if (next.hoursPerDay !== undefined) {
      const calendars = calendarsFor(s.sheet);
      const b = next.baseCalendarId === null ? calendars[0] : calendars.find((c) => c.id === next.baseCalendarId);
      if (b?.shifts && b.shifts.length > 0) {
        return {
          error: `${b.name} sets its working day as shifts, which fix the hours. Choose a calendar without shifts, or leave the hours to it.`,
        };
      }
    }
    s.setResourceCalendar(who.id, ResourceCalendarSchema.parse(next));
    return { ...calendarView(who.id, who.name), projectFinish: { before: finishBefore, after: store().derived?.projectFinish ?? null } };
  },
});

register({
  name: "resource.addLeave",
  title: "Add leave for a person",
  summary: "Mark days a person is away — or extra days they work — so the tasks they drive follow",
  description:
    "Records dates a person is away (leave, training, a site visit elsewhere) on their own calendar, from one date to another inclusive. Tasks they drive then stop for those days and finish later; a task whose row names its own calendar keeps working, and the load chart shows the person booked on leave. Pass working: true instead to record extra days they DO work, such as a Saturday. A person with no calendar yet gets one based on the project calendar. A later entry for the same date replaces the earlier one.",
  kind: "mutate",
  params: z.object({
    resource: z.string().min(1).describe("The person, by name or id"),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("First day, YYYY-MM-DD"),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Last day, YYYY-MM-DD, inclusive. Omit for one day."),
    note: z.string().optional().describe("What it is, e.g. \"Annual leave\""),
    working: z.boolean().optional().describe("true records extra working days instead of leave"),
  }),
  handler: ({ resource, from, to, note, working }) => {
    const who = calendarPerson(resource);
    if ("error" in who) return who;
    const dates = datesBetween(from, to ?? from);
    if (!Array.isArray(dates)) return { error: dates.error };
    const s = store();
    const finishBefore = s.derived?.projectFinish ?? null;
    const current = s.sheet.resourceCalendars[who.id] ?? ResourceCalendarSchema.parse({});
    const added = dates.map((date) => ({ date, working: working ?? false, ...(note ? { note } : {}) }));
    s.setResourceCalendar(who.id, { ...current, exceptions: mergeExceptions(current.exceptions, added) });
    return {
      added: dates.length,
      ...calendarView(who.id, who.name),
      projectFinish: { before: finishBefore, after: store().derived?.projectFinish ?? null },
    };
  },
});

register({
  name: "resource.removeLeave",
  title: "Remove a person's leave",
  summary: "Take dates off a person's leave or extra working days",
  description:
    "Removes the leave (or extra working days) recorded on a person's own calendar from one date to another inclusive, so those days follow their working week again. Dates with nothing recorded are ignored, and the answer says how many were removed.",
  kind: "mutate",
  params: z.object({
    resource: z.string().min(1).describe("The person, by name or id"),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("First day, YYYY-MM-DD"),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Last day, YYYY-MM-DD, inclusive. Omit for one day."),
  }),
  handler: ({ resource, from, to }) => {
    const who = calendarPerson(resource);
    if ("error" in who) return who;
    const dates = datesBetween(from, to ?? from);
    if (!Array.isArray(dates)) return { error: dates.error };
    const s = store();
    const current = s.sheet.resourceCalendars[who.id];
    if (!current) return { removed: 0, ...calendarView(who.id, who.name) };
    const kept = removeExceptions(current.exceptions, dates);
    const removed = current.exceptions.length - kept.length;
    if (removed > 0) s.setResourceCalendar(who.id, { ...current, exceptions: kept });
    return { removed, ...calendarView(who.id, who.name) };
  },
});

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

type PatternParams = {
  every?: "day" | "week" | "month";
  interval?: number;
  weekdays?: (typeof WEEKDAY_NAMES)[number][];
  monthBy?: "day" | "weekday";
  dayOfMonth?: number;
  nth?: (typeof NTH_NAMES)[number];
  weekday?: (typeof WEEKDAY_NAMES)[number];
  start?: string;
  count?: number;
  until?: string;
  duration?: string;
};

function patternParamsOf(p: RecurrencePattern) {
  return {
    every: p.every,
    interval: p.interval,
    ...(p.every === "week" ? { weekdays: [...new Set(p.weekdays)].sort((a, b) => a - b).map((d) => WEEKDAY_NAMES[d]!) } : {}),
    ...(p.every === "month"
      ? p.monthBy === "day"
        ? { monthBy: "day" as const, dayOfMonth: p.dayOfMonth }
        : { monthBy: "weekday" as const, nth: NTH_NAMES[NTHS.indexOf(p.nth)]!, weekday: WEEKDAY_NAMES[p.weekday]! }
      : {}),
    start: p.start,
    ...(p.endBy === "count" ? { count: p.count } : { until: p.until }),
    duration: p.duration,
  };
}

function patternFrom(params: PatternParams, base?: RecurrencePattern): { pattern: RecurrencePattern } | { error: string } {
  if (params.count !== undefined && params.until !== undefined) {
    return { error: "Say how it ends one way: after a number of times (count) or by a date (until), not both." };
  }
  if (!base && params.count === undefined && params.until === undefined) {
    return { error: "Say how it ends: after a number of times (count) or by a date (until)." };
  }
  const raw: Record<string, unknown> = {
    ...(base ? RecurrencePatternSchema.strip().parse(base) : {}),
    ...(params.every !== undefined ? { every: params.every } : {}),
    ...(params.interval !== undefined ? { interval: params.interval } : {}),
    ...(params.weekdays !== undefined ? { weekdays: params.weekdays.map((w) => WEEKDAY_NAMES.indexOf(w)) } : {}),
    ...(params.monthBy !== undefined ? { monthBy: params.monthBy } : {}),
    ...(params.dayOfMonth !== undefined ? { dayOfMonth: params.dayOfMonth } : {}),
    ...(params.nth !== undefined ? { nth: NTHS[NTH_NAMES.indexOf(params.nth)] } : {}),
    ...(params.weekday !== undefined ? { weekday: WEEKDAY_NAMES.indexOf(params.weekday) } : {}),
    ...(params.start !== undefined ? { start: params.start } : {}),
    ...(params.count !== undefined ? { endBy: "count", count: params.count } : {}),
    ...(params.until !== undefined ? { endBy: "date", until: params.until } : {}),
    ...(params.duration !== undefined ? { duration: params.duration } : {}),
  };
  if (!base && params.every === "week" && params.weekdays === undefined && params.start) {
    raw.weekdays = [new Date(`${params.start}T00:00:00Z`).getUTCDay()];
  }
  if (!base && params.every === "month" && params.monthBy === undefined && params.start) {
    if (params.nth !== undefined || params.weekday !== undefined) raw.monthBy = "weekday";
    else if (params.dayOfMonth === undefined) raw.dayOfMonth = Number(params.start.slice(8));
  }
  const parsed = RecurrencePatternSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: `That pattern cannot be used: ${issue?.path.join(".") || "pattern"} — ${issue?.message ?? "invalid"}.` };
  }
  return { pattern: parsed.data };
}

function recurringTarget(row: string | undefined): { summaryId: string } | { error: string } {
  const s = store();
  const id = row ?? (s.selection.rowId as string | null) ?? null;
  if (!id) return { error: "Select a recurring task, or one of its occurrences, first." };
  const summaryId = recurringTaskOf(s.sheet, id);
  if (!summaryId) return { error: "That row does not repeat. Insert one with Insert ▸ Recurring task…" };
  return { summaryId };
}

function recurrenceView(summaryId: string) {
  const s = store();
  const rec = s.sheet.recurrences[summaryId]!;
  const nameCol = s.sheet.columns[0]?.id;
  const row = s.sheet.rows.find((r) => String(r.id) === summaryId);
  const occurrences = occurrencesOf(s.sheet, summaryId);
  const count = (st: string) => occurrences.filter((o) => o.status === st).length;
  return {
    rowId: summaryId,
    name: nameCol && row ? String(row.cells[nameCol] ?? "") : "",
    description: describePattern(rec),
    pattern: patternParamsOf(rec),
    occurrences,
    notStarted: count("notStarted"),
    started: count("started"),
    finished: count("finished"),
  };
}

register({
  name: "recurrence.preview",
  title: "Preview a repeating pattern",
  summary: "The dates a repeating pattern would fall on, without inserting anything",
  description:
    "Works out the dates a repeating pattern falls on, on this schedule's working calendar, without changing anything. A daily pattern skips non-working days; a weekly or monthly one that falls on a non-working day moves to the next working day. Returns the dates and the pattern in words, or what is wrong with it.",
  kind: "read",
  params: z.object(recurrencePatternParams),
  handler: (params) => {
    const checked = patternFrom(params);
    if ("error" in checked) return checked;
    const isWorking = recurrenceWorkingDay(store().sheet);
    const problem = patternProblem(checked.pattern, isWorking);
    if (problem) return { error: problem };
    return { description: describePattern(checked.pattern), dates: occurrenceDates(checked.pattern, isWorking) };
  },
});

register({
  name: "recurrence.create",
  title: "Recurring task",
  summary: "Insert a task that repeats — daily, weekly or monthly — as one row with its occurrences under it",
  description:
    "Inserts a recurring task: one summary row named as given, with a row under it for every occurrence of the pattern. Each occurrence is an ordinary task held on its date by a Start No Earlier Than constraint, so it can be linked, progressed, commented on and slipped by its predecessors one at a time. A daily pattern skips non-working days; a weekly or monthly one that falls on a non-working day moves to the next working day. The task goes below the selected row (or the row given), folded so it shows as one line. One undo step takes it all away.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).describe("The recurring task's name, e.g. Site meeting"),
    after: z.string().optional().describe("Insert below this row id. Default: the selected row, or the end."),
    ...recurrencePatternParams,
  }),
  handler: ({ name, after, ...params }) => {
    const s = store();
    if (!s.sheet.scheduleEnabled) return { error: "Recurring tasks need the schedule turned on for this sheet." };
    const checked = patternFrom(params);
    if ("error" in checked) return checked;
    const made = s.createRecurring({ name, pattern: checked.pattern, after: after ?? (s.selection.rowId as string | null) });
    if ("error" in made) return made;
    return { ...recurrenceView(String(made.summaryId)), created: made.occurrences.length };
  },
});

register({
  name: "recurrence.read",
  title: "How a task repeats",
  summary: "A recurring task's pattern in words, and where each of its occurrences stands",
  description:
    "Describes a recurring task: its pattern in words and as fields, and each occurrence with its date and whether it has not started, started or finished. Pass the task's row or one of its occurrences; the selected row is used when none is given.",
  kind: "read",
  params: z.object({ row: z.string().optional().describe("The recurring task or one of its occurrences, by row id") }),
  handler: ({ row }) => {
    const target = recurringTarget(row);
    if ("error" in target) return target;
    return recurrenceView(target.summaryId);
  },
});

register({
  name: "recurrence.edit",
  title: "Change how a task repeats",
  summary: "Change a recurring task's pattern; occurrences already started or finished are kept",
  description:
    "Changes how a recurring task repeats. Give only what changes — the rest of the pattern stays. Occurrences that have started or finished are kept exactly as they are and count toward an end-after total; the not-started ones are moved to the new pattern's dates after the last started one, keeping their links, comments and notes; any left over are removed and extra dates get new occurrences. One undo step reverses it.",
  kind: "mutate",
  params: z.object({
    row: z.string().optional().describe("The recurring task or one of its occurrences, by row id. Default: the selected row."),
    ...recurrencePatternParams,
    every: recurrencePatternParams.every.optional(),
    start: recurrencePatternParams.start.optional(),
  }),
  handler: ({ row, ...params }) => {
    const target = recurringTarget(row);
    if ("error" in target) return target;
    const s = store();
    const checked = patternFrom(params, s.sheet.recurrences[target.summaryId]!);
    if ("error" in checked) return checked;
    const edit = s.editRecurrence(target.summaryId, checked.pattern);
    if ("error" in edit) return edit;
    return {
      ...recurrenceView(target.summaryId),
      kept: edit.kept,
      moved: edit.redated,
      added: edit.added,
      removed: edit.removed,
    };
  },
});

register({
  name: "recurrence.stop",
  title: "Stop a task repeating",
  summary: "Keep a recurring task's occurrences as ordinary tasks and forget its pattern",
  description:
    "Stops a task repeating: its pattern is forgotten and every occurrence stays where it is as an ordinary task under the same summary row. Nothing moves. To remove occurrences, delete those rows.",
  kind: "mutate",
  params: z.object({ row: z.string().optional().describe("The recurring task or one of its occurrences, by row id. Default: the selected row.") }),
  handler: ({ row }) => {
    const target = recurringTarget(row);
    if ("error" in target) return target;
    const s = store();
    const view = recurrenceView(target.summaryId);
    s.stopRecurrence(target.summaryId);
    return { rowId: target.summaryId, name: view.name, kept: view.occurrences.length };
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
  const { sheet, sheets } = store();
  const problems = ruleProblems(rule, sheet, {
    resourceIds: new Set(useResourcePoolStore.getState().pool.map((r) => r.id)),
    sheetIds: new Set(sheets.map((s) => s.id)),
    currentSheetId: sheet.id,
  });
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
    ". Conditions are groups of filter conditions ({columnId, op, value}) combined AND/OR, read through the same value reader as conditional formatting, so derived values (Start, Finish, Total float, Critical, variance) are conditions like any column. Messages, comments and baseline names interpolate {Column name}, {row}, {rule} and {today}. Also returns what is not available in local builds (email and external form triggers) with the reason, and the row count above which a run pauses to ask.",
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
    "Create or replace a rule. `trigger` is one of: {kind:'rowAdded'}; {kind:'rowChanged', columnIds?}; {kind:'valueChanged', columnId, from?, to?}; {kind:'dateReached', columnId, offsetDays?, time?}; {kind:'recurring', every:'day'|'week'|'month', weekday?, dayOfMonth?, time?, workingDaysOnly?}; {kind:'qualityCheck', check?, onlyWhenFailing?}; {kind:'datesMoved', days, measure?}. `conditions` is {combinator, groups:[{combinator, conditions:[{columnId, op, value}]}]}. `actions`, in order: alert {to:{owner, me, people}, message}; setCell {columnId, value — text, or '=formula' for its result}; assignOwner {owner}; assignResource {resourceId, units}; lockRow {locked}; comment {body}; baseline {name}; snapshot {source, sourceId}; producePack {packId}; moveRow {targetSheetId}; copyRow {targetSheetId}; createLinkedRow {targetSheetId, linkType?, lagDays?}; requestUpdate {to:{owner, me, people}, columnIds, message}; requestApproval {approvers, mode?, outcomeColumnId?, approvedValue?, rejectedValue?, lockOnApprove?, message}. Refused at save — with the loop shown — when the rule would trigger itself, directly or through other rules, or names columns, target sheets, reports or resources that do not exist. New rules go last; one undo step.",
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
  name: "automation.dryRun",
  title: "Preview / test automation rule",
  summary: "Dry-run a saved or draft automation rule to see matched rows without mutating the sheet",
  description:
    "Evaluates a saved rule (`ruleId`) or draft rule (`rule`) against the live sheet without making any edits, returning `matchedRowIds`, `matchedRows`, `wouldPause`, and a summary `note`.",
  kind: "read",
  params: z.object({
    ruleId: z.string().optional(),
    rule: z.unknown().optional(),
  }),
  handler: ({ ruleId, rule }) => {
    const s = store();
    let target: AutomationRule | null = null;
    if (ruleId) {
      target = (s.sheet.automations ?? []).find((x) => x.id === ruleId) ?? null;
      if (!target) return { error: `No automation rule "${ruleId}" on this sheet.` };
    } else if (rule !== undefined) {
      const parsed = AutomationRuleSchema.safeParse(rule);
      if (!parsed.success) {
        return { error: `Invalid automation rule draft: ${parsed.error.issues[0]?.message ?? "schema error"}` };
      }
      target = parsed.data;
    } else {
      return { error: "Provide `ruleId` or a draft `rule` object." };
    }
    const askAboveRows = useSettingsStore.getState().settings.automation.askAboveRows;
    return dryRunAutomationRule(target, s.sheet, s.derived, { pauseThreshold: askAboveRows });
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
  name: "automation.listRequests",
  title: "List update and approval requests",
  summary: "List in-app update and approval requests created by automation rules",
  description: "Lists pending and completed update and approval requests on this sheet, newest first, optionally filtered by status.",
  kind: "read",
  params: z.object({ status: z.enum(WORKFLOW_REQUEST_STATUSES).optional().describe("Optional status filter") }),
  handler: ({ status }) => {
    const all = store().sheet.workflowRequests ?? [];
    const filtered = status ? all.filter((r) => r.status === status) : all;
    return {
      total: all.length,
      pendingCount: all.filter((r) => r.status === "pending").length,
      requests: [...filtered].reverse(),
    };
  },
});

function buildAndStoreWorkflowRequest(params: {
  kind: "update" | "approval";
  rowId: string;
  recipients: string[];
  columnIds: string[];
  message: string;
  mode?: "parallel" | "sequential";
  outcomeColumnId?: string;
  approvedValue?: string;
  rejectedValue?: string;
  lockOnApprove?: boolean;
}) {
  const { sheet } = store();
  const row = sheet.rows.find((r) => String(r.id) === params.rowId);
  if (!row) return { error: `No row with id ${params.rowId}.` };
  const req = {
    id: newId("workflowRequest"),
    kind: params.kind,
    status: "pending" as const,
    ruleId: "manual",
    ruleName: "Manual request",
    rowId: params.rowId,
    rowLabel: rowLabel(sheet.rows, sheet.columns, params.rowId),
    createdAt: automationNow(),
    resolvedAt: null,
    message: params.message,
    recipients: params.recipients,
    columnIds: params.columnIds,
    ...(params.kind === "approval"
      ? {
          mode: params.mode ?? ("parallel" as const),
          outcomeColumnId: params.outcomeColumnId,
          approvedValue: params.approvedValue ?? "Approved",
          rejectedValue: params.rejectedValue ?? "Rejected",
          lockOnApprove: params.lockOnApprove ?? true,
        }
      : {}),
    decisions: [],
    responseComment: "",
  };
  store().addWorkflowRequest(req);
  return {
    request: req,
    pendingCount: (store().sheet.workflowRequests ?? []).filter((r) => r.status === "pending").length,
  };
}

register({
  name: "automation.createRequest",
  title: "Create update or approval request",
  summary: "Create a manual in-app update request or approval request on a row",
  description:
    "Adds a pending update request (asking recipients to fill named columns) or approval request (sequential or parallel sign-off) directly to a row.",
  kind: "mutate",
  params: z.object({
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
  }),
  handler: (params) => buildAndStoreWorkflowRequest(params),
});

register({
  name: "automate.updateRequest",
  title: "Request an update…",
  summary: "Open the Request an Update dialog (or send an update request directly when parameters are given)",
  description:
    "Send a row update request. Without parameters (menu/toolbar/palette), opens the interactive Request an Update dialog for the selected row; with `rowId` and `message`, creates the pending update request directly.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional().describe("Optional row id (omit to open the dialog on the selected row)"),
    recipients: z.array(z.string().min(1)).default(["Owner"]),
    columnIds: z.array(z.string().min(1)).default([]),
    message: z.string().optional(),
  }),
  handler: ({ rowId, recipients, columnIds, message }) => {
    const { sheet, selection } = store();
    if (!message) {
      const targetRow = rowId ?? (selection.rowId ? String(selection.rowId) : sheet.rows[0] ? String(sheet.rows[0].id) : null);
      if (!targetRow) return { error: "Add a row first before requesting an update." };
      useWorkflowRequestDialogStore.getState().open("update", targetRow);
      return { opened: "update", rowId: targetRow };
    }
    const targetRow = rowId ?? (selection.rowId ? String(selection.rowId) : sheet.rows[0] ? String(sheet.rows[0].id) : "");
    if (!targetRow) return { error: "Add a row first before requesting an update." };
    return buildAndStoreWorkflowRequest({ kind: "update", rowId: targetRow, recipients, columnIds, message });
  },
});

register({
  name: "automate.approval",
  title: "Request an approval…",
  summary: "Open the Request an Approval dialog (or send an approval request directly when parameters are given)",
  description:
    "Send a sequential or parallel row approval request. Without parameters (menu/toolbar/palette), opens the interactive Request an Approval dialog for the selected row; with `rowId` and `message`, creates the pending approval request directly.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional().describe("Optional row id (omit to open the dialog on the selected row)"),
    approvers: z.array(z.string().min(1)).default(["Project Manager"]),
    mode: z.enum(APPROVAL_MODES).default("parallel"),
    outcomeColumnId: z.string().optional(),
    approvedValue: z.string().default("Approved"),
    rejectedValue: z.string().default("Rejected"),
    lockOnApprove: z.boolean().default(true),
    message: z.string().optional(),
  }),
  handler: ({ rowId, approvers, mode, outcomeColumnId, approvedValue, rejectedValue, lockOnApprove, message }) => {
    const { sheet, selection } = store();
    if (!message) {
      const targetRow = rowId ?? (selection.rowId ? String(selection.rowId) : sheet.rows[0] ? String(sheet.rows[0].id) : null);
      if (!targetRow) return { error: "Add a row first before requesting an approval." };
      useWorkflowRequestDialogStore.getState().open("approval", targetRow);
      return { opened: "approval", rowId: targetRow };
    }
    const targetRow = rowId ?? (selection.rowId ? String(selection.rowId) : sheet.rows[0] ? String(sheet.rows[0].id) : "");
    if (!targetRow) return { error: "Add a row first before requesting an approval." };
    return buildAndStoreWorkflowRequest({
      kind: "approval",
      rowId: targetRow,
      recipients: approvers,
      columnIds: [],
      message,
      mode,
      outcomeColumnId,
      approvedValue,
      rejectedValue,
      lockOnApprove,
    });
  },
});

register({
  name: "automation.respondUpdate",
  title: "Submit an update request response",
  summary: "Apply requested cell values for a pending automation update request",
  description: "Submits values for the editable columns named in an in-app update request, validating each through the column type, applying them in one undo step, and marking the request completed.",
  kind: "mutate",
  params: z.object({
    requestId: z.string().min(1).describe("Update request id"),
    values: z.record(z.string(), z.string()).describe("Map of requested columnId to submitted text value"),
    comment: z.string().optional().describe("Optional response comment"),
  }),
  handler: async ({ requestId, values, comment }) => {
    const prev = (store().sheet.workflowRequests ?? []).find((r) => r.id === requestId);
    const res = store().respondUpdateRequest(requestId, values, { comment, at: automationNow() });
    if (!(res as { error?: string }).error && prev) {
      await workflowEvent({ kind: "requestSubmitted", rowId: prev.rowId, ruleId: prev.ruleId });
    }
    return res;
  },
});

register({
  name: "automation.respondApproval",
  title: "Approve or reject a workflow request",
  summary: "Record an approver's decision on a pending approval request",
  description: "Records an approval or rejection for a pending workflow approval request. When decided, writes the configured outcome value and optionally locks the row.",
  kind: "mutate",
  params: z.object({
    requestId: z.string().min(1).describe("Approval request id"),
    approver: z.string().min(1).describe("Name of the person recording the decision"),
    decision: z.enum(APPROVAL_DECISIONS).describe("approved or rejected"),
    comment: z.string().optional().describe("Optional decision note"),
  }),
  handler: async ({ requestId, approver, decision, comment }) => {
    const prev = (store().sheet.workflowRequests ?? []).find((r) => r.id === requestId);
    const res = store().respondApprovalRequest(requestId, approver, decision, { comment, at: automationNow() });
    const afterStatus = (res as { status?: string }).status;
    if (!(res as { error?: string }).error && prev && (afterStatus === "approved" || afterStatus === "rejected")) {
      await workflowEvent({
        kind: "approvalDecided",
        rowId: prev.rowId,
        ruleId: prev.ruleId,
        outcome: afterStatus,
      });
    }
    return res;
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

