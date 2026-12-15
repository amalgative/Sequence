/**
 * §7.7 My Work & Cross-Sheet Person Workload engine.
 *
 * Collects rows a person owns (`owner` column, accountability) or is assigned to
 * (`assignments` / resource pool, work capacity) across all project sheets,
 * groups them into due windows relative to an explicit `asOf` date, computes
 * cross-sheet workload summaries, and builds inline progress/status cell edits.
 *
 * Pure and clock-free (A3): callers pass `asOf` explicitly.
 */

import type { CellValue, ColumnId, Sheet } from "../model";
import { toDayIndex } from "../model/dates";
import { ownerOf } from "../model/owner";
import { percentToEngine } from "../model/percentScale";
import { resolveAssignments } from "../model/assignment";
import type { Resource } from "../model/resource";
import { scheduleProject } from "./bridge";
import { leafRowIds } from "./earnedValue";
import type { ScheduleResult } from "./schedule/types";

export const MY_WORK_BUCKETS = [
  "overdue",
  "dueThisWeek",
  "dueNextWeek",
  "upcoming",
  "unscheduled",
  "completed",
] as const;
export type MyWorkBucket = (typeof MY_WORK_BUCKETS)[number];

export const MY_WORK_ROLES = ["all", "owner", "assigned"] as const;
export type MyWorkRoleFilter = (typeof MY_WORK_ROLES)[number];

export interface MyWorkItem {
  sheetId: string;
  sheetName: string;
  rowId: string;
  name: string;
  owner: string | null;
  assignees: string[];
  isOwner: boolean;
  isAssigned: boolean;
  start: string | null;
  finish: string | null;
  totalFloat: number | null;
  critical: boolean;
  percentDuration: number | null;
  percentPhysical: number | null;
  status: string | null;
  bucket: MyWorkBucket;
  dueInDays: number | null;
}

export interface PersonWorkload {
  person: string;
  ownedCount: number;
  assignedCount: number;
  openCount: number;
  overdueCount: number;
  dueThisWeekCount: number;
  criticalCount: number;
  sheetNames: string[];
}

export interface MyWorkSummary {
  total: number;
  overdue: number;
  dueThisWeek: number;
  dueNextWeek: number;
  upcoming: number;
  unscheduled: number;
  completed: number;
  critical: number;
}

export interface MyWorkResult {
  asOf: string;
  person: string | null;
  role: MyWorkRoleFilter;
  includeCompleted: boolean;
  people: string[];
  sheetCount: number;
  summary: MyWorkSummary;
  workloadByPerson: PersonWorkload[];
  items: MyWorkItem[];
  groups: { bucket: MyWorkBucket; items: MyWorkItem[] }[];
}

export interface EvaluateMyWorkOptions {
  activeSheet: Sheet;
  sheets: readonly Sheet[];
  pool: readonly Resource[];
  activeDerived?: ScheduleResult | null;
  person?: string | null;
  role?: MyWorkRoleFilter;
  asOf: string;
  includeCompleted?: boolean;
}

function addPerson(seenLower: Map<string, string>, name: string | null | undefined) {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return;
  const key = trimmed.toLowerCase();
  if (!seenLower.has(key)) seenLower.set(key, trimmed);
}

/** Collect distinct people from row owners, pool `person` resources, and sheet assignments. */
export function listProjectPeople(sheets: readonly Sheet[], pool: readonly Resource[]): string[] {
  const seen = new Map<string, string>();
  for (const res of pool) {
    if (res.kind === "person") addPerson(seen, res.name);
    addPerson(seen, res.contact);
  }
  for (const sh of sheets) {
    for (const row of sh.rows) {
      addPerson(seen, ownerOf(sh, String(row.id)));
      for (const a of resolveAssignments(sh.assignments, String(row.id), pool as Resource[])) {
        if (a.resource) {
          addPerson(seen, a.resource.name);
          addPerson(seen, a.resource.contact);
        }
      }
    }
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

function classifyBucket(
  finish: string | null,
  asOfDay: number,
  isCompleted: boolean,
): { bucket: MyWorkBucket; dueInDays: number | null } {
  if (isCompleted) {
    if (!finish) return { bucket: "completed", dueInDays: null };
    try {
      return { bucket: "completed", dueInDays: toDayIndex(finish) - asOfDay };
    } catch {
      return { bucket: "completed", dueInDays: null };
    }
  }
  if (!finish) return { bucket: "unscheduled", dueInDays: null };
  let diff: number;
  try {
    diff = toDayIndex(finish) - asOfDay;
  } catch {
    return { bucket: "unscheduled", dueInDays: null };
  }
  if (diff < 0) return { bucket: "overdue", dueInDays: diff };
  if (diff <= 6) return { bucket: "dueThisWeek", dueInDays: diff };
  if (diff <= 13) return { bucket: "dueNextWeek", dueInDays: diff };
  return { bucket: "upcoming", dueInDays: diff };
}

function textVal(v: unknown): string | null {
  if (typeof v !== "string") return v == null ? null : String(v).trim() || null;
  const t = v.trim();
  return t === "" ? null : t;
}

/** Evaluate §7.7 My Work & per-person cross-sheet workload across the project. */
export function evaluateMyWork(opts: EvaluateMyWorkOptions): MyWorkResult {
  const { activeSheet, pool, activeDerived = null } = opts;
  const projectSheets = opts.sheets.some((s) => s.id === activeSheet.id)
    ? [...opts.sheets]
    : [activeSheet, ...opts.sheets];

  const role: MyWorkRoleFilter = opts.role ?? "all";
  const includeCompleted = opts.includeCompleted ?? false;
  const personTrimmed = (opts.person ?? "").trim();
  const personLower = personTrimmed ? personTrimmed.toLowerCase() : null;
  const asOfDay = toDayIndex(opts.asOf);
  const people = listProjectPeople(projectSheets, pool);

  const scheduleBySheet = new Map<string, ScheduleResult | null>();
  for (const sh of projectSheets) {
    if (!sh.scheduleEnabled) {
      scheduleBySheet.set(String(sh.id), null);
    } else if (sh.id === activeSheet.id && activeDerived) {
      scheduleBySheet.set(String(sh.id), activeDerived);
    } else {
      scheduleBySheet.set(String(sh.id), scheduleProject(projectSheets, sh.id));
    }
  }

  const allItems: MyWorkItem[] = [];
  const workloadMap = new Map<
    string,
    {
      person: string;
      ownedCount: number;
      assignedCount: number;
      openCount: number;
      overdueCount: number;
      dueThisWeekCount: number;
      criticalCount: number;
      sheets: Set<string>;
      countedRows: Set<string>;
    }
  >();

  const bumpPerson = (displayName: string) => {
    const key = displayName.trim().toLowerCase();
    let cur = workloadMap.get(key);
    if (!cur) {
      cur = {
        person: displayName.trim(),
        ownedCount: 0,
        assignedCount: 0,
        openCount: 0,
        overdueCount: 0,
        dueThisWeekCount: 0,
        criticalCount: 0,
        sheets: new Set<string>(),
        countedRows: new Set<string>(),
      };
      workloadMap.set(key, cur);
    }
    return cur;
  };

  for (const sh of projectSheets) {
    const res = scheduleBySheet.get(String(sh.id)) ?? null;
    const leaves = new Set(leafRowIds(sh));
    const nameCol = sh.columns[0];
    const startCol = sh.columns.find((c) => c.system === "start");
    const finishCol = sh.columns.find((c) => c.system === "finish");
    const physCol = sh.columns.find((c) => c.system === "percentCompletePhysical");
    const durCol = sh.columns.find((c) => c.system === "percentCompleteDuration");
    const actualFinishCol = sh.columns.find((c) => c.system === "actualFinish");
    const statusCol = sh.columns.find((c) => c.name.trim().toLowerCase() === "status");

    for (const row of sh.rows) {
      const rid = String(row.id);
      if (!leaves.has(rid)) continue;

      const owner = ownerOf(sh, rid);
      const resolvedAsg = resolveAssignments(sh.assignments, rid, pool as Resource[]);
      const assignees = resolvedAsg
        .map((a) => a.resource?.name ?? a.assignment.resourceId)
        .filter((v, i, arr) => arr.indexOf(v) === i);
      const assigneeMatchesTarget = (targetLower: string) =>
        resolvedAsg.some(
          (a) =>
            (a.resource?.name?.trim().toLowerCase() ?? "") === targetLower ||
            (a.resource?.contact?.trim().toLowerCase() ?? "") === targetLower ||
            a.assignment.resourceId.toLowerCase() === targetLower,
        );

      const hasAnyOwnerOrAssignee = Boolean(owner) || assignees.length > 0;
      const isOwner = personLower ? (owner?.toLowerCase() ?? "") === personLower : Boolean(owner);
      const isAssigned = personLower ? assigneeMatchesTarget(personLower) : assignees.length > 0;

      const taskDerived = res?.tasks.get(rid);
      const start = taskDerived?.start ?? (startCol ? textVal(row.cells[startCol.id]) : null);
      const finish = taskDerived?.finish ?? (finishCol ? textVal(row.cells[finishCol.id]) : null);
      const totalFloat = taskDerived ? taskDerived.totalFloat : null;
      const critical = taskDerived?.critical ?? false;
      const percentPhysical =
        physCol !== undefined ? (percentToEngine(row.cells[physCol.id]) ?? null) : null;
      const percentDuration =
        taskDerived?.percentCompleteDuration ??
        (durCol !== undefined ? (percentToEngine(row.cells[durCol.id]) ?? null) : null);
      const actualFinish = actualFinishCol ? textVal(row.cells[actualFinishCol.id]) : null;
      const status = statusCol ? textVal(row.cells[statusCol.id]) : null;
      const statusDone = status ? /^(complete|completed|done|closed)$/i.test(status) : false;
      const isCompleted =
        Boolean(actualFinish) ||
        statusDone ||
        (percentPhysical !== null && percentPhysical >= 100) ||
        (percentDuration !== null && percentDuration >= 100);

      const { bucket, dueInDays } = classifyBucket(finish, asOfDay, isCompleted);

      // Update cross-sheet workload summary (open work across every named owner & assignee)
      if (!isCompleted && hasAnyOwnerOrAssignee) {
        const uniqueRowKey = `${sh.id}:${rid}`;
        if (owner) {
          const w = bumpPerson(owner);
          w.ownedCount += 1;
          w.sheets.add(sh.name);
          if (!w.countedRows.has(uniqueRowKey)) {
            w.countedRows.add(uniqueRowKey);
            w.openCount += 1;
            if (bucket === "overdue") w.overdueCount += 1;
            if (bucket === "dueThisWeek") w.dueThisWeekCount += 1;
            if (critical) w.criticalCount += 1;
          }
        }
        for (const a of resolvedAsg) {
          const label = a.resource?.name?.trim() || a.assignment.resourceId;
          const w = bumpPerson(label);
          w.assignedCount += 1;
          w.sheets.add(sh.name);
          if (!w.countedRows.has(uniqueRowKey)) {
            w.countedRows.add(uniqueRowKey);
            w.openCount += 1;
            if (bucket === "overdue") w.overdueCount += 1;
            if (bucket === "dueThisWeek") w.dueThisWeekCount += 1;
            if (critical) w.criticalCount += 1;
          }
        }
      }

      if (!hasAnyOwnerOrAssignee) continue;
      const matchesPerson = personLower ? isOwner || isAssigned : true;
      if (!matchesPerson) continue;
      if (role === "owner" && !isOwner) continue;
      if (role === "assigned" && !isAssigned) continue;

      const taskName = (nameCol ? textVal(row.cells[nameCol.id]) : null) ?? "(untitled)";
      allItems.push({
        sheetId: String(sh.id),
        sheetName: sh.name,
        rowId: rid,
        name: taskName,
        owner,
        assignees,
        isOwner,
        isAssigned,
        start,
        finish,
        totalFloat,
        critical,
        percentDuration,
        percentPhysical,
        status,
        bucket,
        dueInDays,
      });
    }
  }

  const summary: MyWorkSummary = {
    total: 0,
    overdue: 0,
    dueThisWeek: 0,
    dueNextWeek: 0,
    upcoming: 0,
    unscheduled: 0,
    completed: 0,
    critical: 0,
  };

  for (const item of allItems) {
    summary[item.bucket] += 1;
    if (item.bucket !== "completed") {
      summary.total += 1;
      if (item.critical) summary.critical += 1;
    }
  }

  const visibleItems = includeCompleted
    ? allItems
    : allItems.filter((item) => item.bucket !== "completed");

  const compareItem = (a: MyWorkItem, b: MyWorkItem) => {
    if (a.finish && b.finish && a.finish !== b.finish) return a.finish.localeCompare(b.finish);
    if (a.finish && !b.finish) return -1;
    if (!a.finish && b.finish) return 1;
    if (a.critical !== b.critical) return a.critical ? -1 : 1;
    const shCmp = a.sheetName.localeCompare(b.sheetName);
    return shCmp !== 0 ? shCmp : a.name.localeCompare(b.name);
  };

  const groups = MY_WORK_BUCKETS.map((bucket) => ({
    bucket,
    items: visibleItems.filter((item) => item.bucket === bucket).sort(compareItem),
  })).filter((g) => g.items.length > 0);

  const sortedItems = groups.flatMap((g) => g.items);

  const workloadByPerson: PersonWorkload[] = [...workloadMap.values()]
    .map((w) => ({
      person: w.person,
      ownedCount: w.ownedCount,
      assignedCount: w.assignedCount,
      openCount: w.openCount,
      overdueCount: w.overdueCount,
      dueThisWeekCount: w.dueThisWeekCount,
      criticalCount: w.criticalCount,
      sheetNames: [...w.sheets].sort(),
    }))
    .sort((a, b) => b.openCount - a.openCount || b.overdueCount - a.overdueCount || a.person.localeCompare(b.person));

  return {
    asOf: opts.asOf,
    person: personTrimmed || null,
    role,
    includeCompleted,
    people,
    sheetCount: projectSheets.length,
    summary,
    workloadByPerson,
    items: sortedItems,
    groups,
  };
}

export interface MyWorkItemPatch {
  percentPhysical?: number;
  status?: string;
  markComplete?: boolean;
  asOf?: string;
}

/** Build inline cell writes for a My Work progress or status update on `sheet`. */
export function buildMyWorkUpdateCells(
  sheet: Sheet,
  _rowId: string,
  patch: MyWorkItemPatch,
): { colId: ColumnId; value: CellValue }[] {
  const updates: { colId: ColumnId; value: CellValue }[] = [];
  const physCol = sheet.columns.find((c) => c.system === "percentCompletePhysical");
  const actualFinishCol = sheet.columns.find((c) => c.system === "actualFinish");
  const remCol = sheet.columns.find((c) => c.system === "remainingDuration");
  const statusCol = sheet.columns.find((c) => c.name.trim().toLowerCase() === "status");

  if (patch.markComplete) {
    if (physCol) updates.push({ colId: physCol.id, value: 1 });
    if (remCol) updates.push({ colId: remCol.id, value: "0d" });
    if (actualFinishCol && patch.asOf) {
      updates.push({ colId: actualFinishCol.id, value: patch.asOf });
    }
    if (statusCol) {
      const allowed = Array.isArray(statusCol.options.values) ? statusCol.options.values : null;
      if (!allowed || allowed.length === 0 || allowed.includes("Complete")) {
        updates.push({ colId: statusCol.id, value: "Complete" });
      }
    }
    return updates;
  }

  if (patch.percentPhysical !== undefined && Number.isFinite(patch.percentPhysical) && physCol) {
    const clamped = Math.max(0, Math.min(100, patch.percentPhysical));
    updates.push({ colId: physCol.id, value: Math.round(clamped * 100) / 10000 });
  }
  if (patch.status !== undefined && statusCol) {
    updates.push({ colId: statusCol.id, value: patch.status });
  }

  return updates;
}
