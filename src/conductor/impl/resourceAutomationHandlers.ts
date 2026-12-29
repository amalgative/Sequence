import { durationCellOf, store } from "./handlerHelpers";
import { ACTION_KINDS, AutomationRuleSchema, TRIGGER_KINDS, UNAVAILABLE_ACTIONS, UNAVAILABLE_TRIGGERS, type AutomationRule } from "../../model/automation";
import { rowLabel } from "../../model/rowLabel";
import { calendarsFor, peopleCalendarsOf, scheduleProject } from "../../engine/bridge";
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
import { type RowId } from "../../model";
import { newId } from "../../model/ids";
import { assignmentLabel, AssignmentSchema } from "../../model/assignment";
import { bucketLabel, loadBlocker, projectLoadBlocker, projectResourceLoad, resourceLoad, type ProjectResourceLoadResult } from "../../engine/resourceLoad";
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

import type * as _AT from "../actions/resourceAutomationActions";

export const h_resource_pool = () => ({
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
  });
export const h_resource_setDetails: (args: _AT.P_resource_setDetails) => unknown = ({ resource, leadTimeDays, unitOfMeasure, supplier, tags }) => {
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
  };
export const h_resource_assignments: (args: _AT.P_resource_assignments) => unknown = ({ rowId }) => {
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
  };
export const h_resource_load: (args: _AT.P_resource_load) => unknown = ({ resource, unit, from, to, scope }) => {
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
  };
export const h_resource_exportLoadCsv = async () => {
    const { resourceLoadToCsv } = await import("../../io/export/analyticsExport");
    const { sheet } = store();
    const rows = collectResourceLoadRows();
    const csv = resourceLoadToCsv(rows, sheet.name);
    const overAllocatedCount = rows.filter((r) => r.overAllocatedDays > 0).length;
    return { name: sheet.name, resourceCount: rows.length, overAllocatedCount, csv };
  };
export const h_resource_exportLoadXlsx = async () => {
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
  };
export const h_resource_duplicate: (args: _AT.P_resource_duplicate) => unknown = ({ resourceId }) => {
    const copy = useResourcePoolStore.getState().duplicate(resourceId);
    if (!copy) return { error: `No resource ${resourceId} in the workspace pool.` };
    return { duplicated: copy.id, name: copy.name, kind: copy.kind };
  };
export const h_resource_exportPoolJson = () => {
    const pool = useResourcePoolStore.getState().pool;
    return {
      filename: "amalgative-resource-pool.json",
      json: JSON.stringify({ version: 1, resources: pool }, null, 2),
      count: pool.length,
    };
  };
export const h_resource_importPoolJson: (args: _AT.P_resource_importPoolJson) => unknown = ({ json }) => {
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
  };
export const h_view_resourceLoad: (args: _AT.P_view_resourceLoad) => unknown = ({ shown, resource, unit, mode, scope }) => {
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
  };
export const h_resource_assign: (args: _AT.P_resource_assign) => unknown = ({ rowId, resourceId, units, unitKind, rateName, driving, from, to }) => {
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
  };
export const h_resource_update: (args: _AT.P_resource_update) => unknown = ({ rowId, assignmentId, units, unitKind, rateName, driving }) => {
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
  };
export const h_resource_unassign: (args: _AT.P_resource_unassign) => unknown = ({ rowId, assignmentId }) => {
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
  };
export const h_resource_calendar: (args: _AT.P_resource_calendar) => unknown = ({ resource }) => {
    const who = calendarPerson(resource);
    if ("error" in who) return who;
    return calendarView(who.id, who.name);
  };
export const h_resource_setCalendar: (args: _AT.P_resource_setCalendar) => unknown = ({ resource, base, workdays, hoursPerDay, clear }) => {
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
  };
export const h_resource_addLeave: (args: _AT.P_resource_addLeave) => unknown = ({ resource, from, to, note, working }) => {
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
  };
export const h_resource_removeLeave: (args: _AT.P_resource_removeLeave) => unknown = ({ resource, from, to }) => {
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
  };
export const h_recurrence_preview: (args: _AT.P_recurrence_preview) => unknown = (params) => {
    const checked = patternFrom(params);
    if ("error" in checked) return checked;
    const isWorking = recurrenceWorkingDay(store().sheet);
    const problem = patternProblem(checked.pattern, isWorking);
    if (problem) return { error: problem };
    return { description: describePattern(checked.pattern), dates: occurrenceDates(checked.pattern, isWorking) };
  };
export const h_recurrence_create: (args: _AT.P_recurrence_create) => unknown = ({ name, after, ...params }) => {
    const s = store();
    if (!s.sheet.scheduleEnabled) return { error: "Recurring tasks need the schedule turned on for this sheet." };
    const checked = patternFrom(params);
    if ("error" in checked) return checked;
    const made = s.createRecurring({ name, pattern: checked.pattern, after: after ?? (s.selection.rowId as string | null) });
    if ("error" in made) return made;
    return { ...recurrenceView(String(made.summaryId)), created: made.occurrences.length };
  };
export const h_recurrence_read: (args: _AT.P_recurrence_read) => unknown = ({ row }) => {
    const target = recurringTarget(row);
    if ("error" in target) return target;
    return recurrenceView(target.summaryId);
  };
export const h_recurrence_edit: (args: _AT.P_recurrence_edit) => unknown = ({ row, ...params }) => {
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
  };
export const h_recurrence_stop: (args: _AT.P_recurrence_stop) => unknown = ({ row }) => {
    const target = recurringTarget(row);
    if ("error" in target) return target;
    const s = store();
    const view = recurrenceView(target.summaryId);
    s.stopRecurrence(target.summaryId);
    return { rowId: target.summaryId, name: view.name, kept: view.occurrences.length };
  };
export const h_automation_describe = () => ({
    triggers: TRIGGER_KINDS,
    actions: ACTION_KINDS,
    unavailableTriggers: UNAVAILABLE_TRIGGERS,
    unavailableActions: UNAVAILABLE_ACTIONS,
    placeholders: ["{Column name}", "{row}", "{rule}", "{today}"],
    askAboveRows: useSettingsStore.getState().settings.automation.askAboveRows,
    maxChainDepth: MAX_DEPTH,
  });
export const h_automation_list = () => ({ rules: (store().sheet.automations ?? []).map(automationView) });
export const h_automation_save: (args: _AT.P_automation_save) => unknown = (p) => {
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
  };
export const h_automation_enable: (args: _AT.P_automation_enable) => unknown = ({ ruleId, enabled }) => {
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
  };
export const h_automation_reorder: (args: _AT.P_automation_reorder) => unknown = ({ ruleId, position }) => {
    const list = store().sheet.automations ?? [];
    const rule = list.find((r) => r.id === ruleId);
    if (!rule) return { error: `No automation rule ${ruleId} on this sheet.` };
    store().moveAutomation(ruleId, position - 1);
    return { ruleId, name: rule.name, order: (store().sheet.automations ?? []).map((r) => r.name) };
  };
export const h_automation_delete: (args: _AT.P_automation_delete) => unknown = ({ ruleId }) => {
    const rule = (store().sheet.automations ?? []).find((r) => r.id === ruleId);
    if (!rule) return { error: `No automation rule ${ruleId} on this sheet.` };
    store().deleteAutomation(ruleId);
    return { deleted: ruleId, name: rule.name };
  };
export const h_automation_run: (args: _AT.P_automation_run) => unknown = async ({ ruleId }) => {
    const r = await runNow(ruleId);
    if (r.error) return { error: r.error };
    const rule = (store().sheet.automations ?? []).find((x) => x.id === ruleId)!;
    const runs = (store().sheet.automationRuns ?? []).filter((x) => x.ruleId === ruleId);
    const last = runs[runs.length - 1];
    return { ruleId, name: rule.name, rows: r.rows ?? 0, outcome: last?.outcome ?? null, changes: last?.changes.length ?? 0, effects: last?.effects ?? [], problems: last?.problems ?? [] };
  };
export const h_automation_history: (args: _AT.P_automation_history) => unknown = ({ ruleId, limit }) => {
    const runs = (store().sheet.automationRuns ?? []).filter((r) => !ruleId || r.ruleId === ruleId);
    return { total: runs.length, runs: [...runs].reverse().slice(0, limit ?? 50) };
  };
export const h_automation_pending = () => {
    const s = useAutomationStore.getState();
    return { paused: s.paused, catchUp: s.catchUp ?? [] };
  };
export const h_automation_answer: (args: _AT.P_automation_answer) => unknown = async ({ pausedId, run }) => {
    const r = await answerPaused(pausedId, run);
    return r.error ? { error: r.error } : { pausedId, ran: run };
  };
export const h_automation_dryRun: (args: _AT.P_automation_dryRun) => unknown = ({ ruleId, rule }) => {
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
  };
export const h_automation_catchUp: (args: _AT.P_automation_catchUp) => unknown = async ({ run }) => {
    if (!useAutomationStore.getState().catchUp) return { error: "No rules are waiting to be caught up." };
    return answerCatchUp(run);
  };
export const h_automation_checkDue = async () => {
    const before = (store().sheet.automationRuns ?? []).length;
    await checkDue();
    const ran = (store().sheet.automationRuns ?? []).slice(before);
    return { runs: ran.map((r) => ({ rule: r.ruleName, outcome: r.outcome, cause: r.cause })) };
  };
export const h_automation_listRequests: (args: _AT.P_automation_listRequests) => unknown = ({ status }) => {
    const all = store().sheet.workflowRequests ?? [];
    const filtered = status ? all.filter((r) => r.status === status) : all;
    return {
      total: all.length,
      pendingCount: all.filter((r) => r.status === "pending").length,
      requests: [...filtered].reverse(),
    };
  };
export const h_automation_createRequest: (args: _AT.P_automation_createRequest) => unknown = (params) => buildAndStoreWorkflowRequest(params);
export const h_automate_updateRequest: (args: _AT.P_automate_updateRequest) => unknown = ({ rowId, recipients, columnIds, message }) => {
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
  };
export const h_automate_approval: (args: _AT.P_automate_approval) => unknown = ({ rowId, approvers, mode, outcomeColumnId, approvedValue, rejectedValue, lockOnApprove, message }) => {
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
  };
export const h_automation_respondUpdate: (args: _AT.P_automation_respondUpdate) => unknown = async ({ requestId, values, comment }) => {
    const prev = (store().sheet.workflowRequests ?? []).find((r) => r.id === requestId);
    const res = store().respondUpdateRequest(requestId, values, { comment, at: automationNow() });
    if (!(res as { error?: string }).error && prev) {
      await workflowEvent({ kind: "requestSubmitted", rowId: prev.rowId, ruleId: prev.ruleId });
    }
    return res;
  };
export const h_automation_respondApproval: (args: _AT.P_automation_respondApproval) => unknown = async ({ requestId, approver, decision, comment }) => {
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
  };
export const h_row_lock: (args: _AT.P_row_lock) => unknown = ({ rowIds, locked }) => {
    const ids = rowIds ?? (store().selection.rowId ? [store().selection.rowId as string] : []);
    if (ids.length === 0) return { error: "No row given and none selected." };
    const unknown = ids.filter((id: string) => !store().sheet.rows.some((r) => r.id === id));
    if (unknown.length) return { error: `No row ${unknown[0]} on this sheet.` };
    store().setRowsLocked(ids as RowId[], locked);
    return { locked, rows: ids.length, lockedNow: (store().sheet.lockedRows ?? []).length };
  };
export const h_row_unlock: (args: _AT.P_row_unlock) => unknown = ({ rowIds }) => {
    const ids = rowIds ?? (store().selection.rowId ? [store().selection.rowId as string] : []);
    if (ids.length === 0) return { error: "No row given and none selected." };
    store().setRowsLocked(ids as RowId[], false);
    return { locked: false, rows: ids.length, lockedNow: (store().sheet.lockedRows ?? []).length };
  };
