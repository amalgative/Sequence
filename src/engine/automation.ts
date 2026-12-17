/**
 * §11 — automation's pure half: what an edit WAS, which rules it triggers and for which rows,
 * whether a rule's conditions hold, when a time-based rule comes due, and whether a set of rules
 * triggers itself.
 *
 * ⚠ Clock-free and store-free, like the engine it sits in: every function that needs the time takes
 * it, and the wall-clock conversion is an argument (`WallClock`) so a test can pin a zone. The runner
 * that touches stores is `conductor/automation.ts`.
 *
 * ⚠⚠ **An edit is diffed from the sheet BEFORE and AFTER, not reported by whoever made it.** §11.2's
 * triggers are about what changed, and a paste, a fill, an import, an undo-free agent call and a
 * person typing all change the sheet the same way. A trigger fed by callers would be one that fires
 * for the grid and silently not for everything else.
 */

import type { CellValue, Column, Row, Sheet } from "../model";
import { activeBaseline } from "../model/baseline";
import { filterMatches, makeValueReader, type ValueReader } from "../model/formatting";
import {
  ROW_ACTIONS,
  SHEET_TRIGGERS,
  placeholdersIn,
  BUILTIN_PLACEHOLDERS,
  type AutomationConditions,
  type AutomationRule,
  type AutomationTrigger,
} from "../model/automation";
import { dayOfWeek, fromDayIndex, toDayIndex, WEEKDAY_NAMES, type DayIndex } from "../model/dates";
import { findSystemColumn, isDerived, isDerivedColumn } from "../model/column";
import { rowLabel } from "../model/rowLabel";
import { formatCell } from "../model/coerce";
import type { ScheduleResult } from "./schedule/types";
import type { CalendarDef } from "./calendar/calendar";

/* ───────────────────────────── what an edit was ───────────────────────────── */

export interface CellChange {
  rowId: string;
  columnId: string;
  before: CellValue;
  after: CellValue;
}
export interface DateMove {
  rowId: string;
  /** Calendar days the START moved, signed. */
  startDays: number;
  finishDays: number;
}
export interface EditEvent {
  added: string[];
  changes: CellChange[];
  moves: DateMove[];
}

const same = (a: CellValue | undefined, b: CellValue | undefined): boolean => {
  const x = a ?? null;
  const y = b ?? null;
  if (Array.isArray(x) || Array.isArray(y)) return JSON.stringify(x) === JSON.stringify(y);
  return x === y;
};

/**
 * The edit between two sheets: rows added, authored cells changed, and — from the ENGINE's two
 * results — how far each surviving row's dates moved (§11.2: "a row's dates moved by more than N").
 *
 * ⚠ Only AUTHORED cells are compared (A5): a derived date lives in `derived`, and a move there is
 * reported as a move, not as a cell change nobody typed.
 */
export function editEvent(before: Sheet, after: Sheet, derivedBefore: ScheduleResult | null, derivedAfter: ScheduleResult | null): EditEvent {
  const prior = new Map(before.rows.map((r) => [r.id as string, r]));
  const added: string[] = [];
  const changes: CellChange[] = [];
  for (const row of after.rows) {
    const was = prior.get(row.id);
    if (!was) {
      added.push(row.id);
      continue;
    }
    if (was === row) continue;
    const keys = new Set([...Object.keys(was.cells), ...Object.keys(row.cells)]);
    for (const columnId of keys) {
      if (!same(was.cells[columnId], row.cells[columnId])) changes.push({ rowId: row.id, columnId, before: was.cells[columnId] ?? null, after: row.cells[columnId] ?? null });
    }
  }
  const moves: DateMove[] = [];
  if (derivedBefore && derivedAfter) {
    for (const [id, now] of derivedAfter.tasks) {
      const then = derivedBefore.tasks.get(id);
      if (!then || !prior.has(id)) continue;
      const startDays = now.startDay - then.startDay;
      const finishDays = now.finishDay - then.finishDay;
      if (startDays !== 0 || finishDays !== 0) moves.push({ rowId: id, startDays, finishDays });
    }
  }
  return { added, changes, moves };
}

export const isEmptyEvent = (e: EditEvent) => e.added.length === 0 && e.changes.length === 0 && e.moves.length === 0;

/* ───────────────────────────── conditions ───────────────────────────── */

/**
 * §11.3 — do a row's values satisfy the conditions? Groups combine with the outer AND/OR; each group
 * is §3.4's filter, judged by `filterMatches` through the same reader a formatting rule uses — so a
 * condition on Total float or Finish variance reads the ENGINE's value, not a cell.
 * ⚠ No groups is true: a rule with no conditions acts on every row its trigger names.
 */
export function conditionsMatch(conditions: AutomationConditions, rowId: string, read: ValueReader): boolean {
  const groups = conditions.groups.filter((g) => g.conditions.length > 0);
  if (groups.length === 0) return true;
  const results = groups.map((g) => filterMatches(g, rowId, read));
  return conditions.combinator === "or" ? results.some(Boolean) : results.every(Boolean);
}

export const hasConditions = (c: AutomationConditions) => c.groups.some((g) => g.conditions.length > 0);

/* ───────────────────────────── which rows a trigger names ───────────────────────────── */

const norm = (v: CellValue | undefined): string => (v === null || v === undefined ? "" : Array.isArray(v) ? v.join(", ") : String(v)).toLowerCase();
const matchesValue = (want: string | null, v: CellValue | undefined) => want === null || norm(v) === want.toLowerCase();

export interface Triggered {
  rowId: string;
  /** Why, in words, for the run history. */
  why: string;
}

function textOf(v: CellValue | undefined): string {
  if (v === null || v === undefined || v === "") return "empty";
  return Array.isArray(v) ? v.join(", ") : String(v);
}

/**
 * The rows an EDIT triggers a rule for — before conditions. Empty for a rule whose trigger is not
 * edit-driven (time-based and quality-check rules come due another way).
 */
export function rowsTriggered(trigger: AutomationTrigger, event: EditEvent, sheet: Pick<Sheet, "rows" | "columns">): Triggered[] {
  const name = (id: string) => sheet.columns.find((c) => c.id === id)?.name ?? "a column";
  const label = (id: string) => rowLabel(sheet.rows, sheet.columns, id);
  const out = new Map<string, string>();
  switch (trigger.kind) {
    case "rowAdded":
      for (const id of event.added) out.set(id, `${label(id)} was added`);
      break;
    case "rowChanged": {
      const watch = new Set(trigger.columnIds);
      for (const c of event.changes) {
        if (watch.size && !watch.has(c.columnId)) continue;
        if (!out.has(c.rowId)) out.set(c.rowId, `${name(c.columnId)} changed on ${label(c.rowId)}`);
      }
      break;
    }
    case "valueChanged":
      for (const c of event.changes) {
        if (c.columnId !== trigger.columnId) continue;
        if (!matchesValue(trigger.from, c.before) || !matchesValue(trigger.to, c.after)) continue;
        out.set(c.rowId, `${name(c.columnId)} changed from ${textOf(c.before)} to ${textOf(c.after)} on ${label(c.rowId)}`);
      }
      break;
    case "datesMoved":
      for (const m of event.moves) {
        const s = Math.abs(m.startDays);
        const f = Math.abs(m.finishDays);
        const hit = trigger.measure === "start" ? s > trigger.days : trigger.measure === "finish" ? f > trigger.days : Math.max(s, f) > trigger.days;
        if (!hit) continue;
        const moved = trigger.measure === "start" ? m.startDays : trigger.measure === "finish" ? m.finishDays : Math.abs(m.finishDays) >= Math.abs(m.startDays) ? m.finishDays : m.startDays;
        out.set(m.rowId, `${label(m.rowId)} moved ${Math.abs(moved)} day${Math.abs(moved) === 1 ? "" : "s"} ${moved > 0 ? "later" : "earlier"}`);
      }
      break;
    default:
      break;
  }
  return [...out].map(([rowId, why]) => ({ rowId, why }));
}

/**
 * The rows a quality check names for a rule — `null` when the trigger does not fire at all.
 * ⚠ With `onlyWhenFailing`, the rows are the ones the failing check TRIPPED — the check's own list,
 * so "a row with no owner" is acted on by the rule that asked about owners.
 */
export function qualityTriggered(
  trigger: Extract<AutomationTrigger, { kind: "qualityCheck" }>,
  checks: readonly { ref: string; status: string; rows: readonly string[] }[],
): { rows: string[]; why: string } | null {
  const pool = trigger.check === null ? checks : checks.filter((c) => c.ref === trigger.check);
  if (!trigger.onlyWhenFailing) return { rows: [], why: trigger.check === null ? "The quality check ran" : `The quality check ran check ${trigger.check}` };
  const failing = pool.filter((c) => c.status === "fail");
  if (failing.length === 0) return null;
  return { rows: [...new Set(failing.flatMap((c) => c.rows))], why: `Quality check ${failing.map((c) => c.ref).join(", ")} failed` };
}

/* ───────────────────────────── time ───────────────────────────── */

/** Epoch ms ⇄ a local wall-clock day and minute. An argument, so a test can pin the zone. */
export interface WallClock {
  toLocal(ms: number): { day: DayIndex; minute: number };
  fromLocal(day: DayIndex, minute: number): number;
}

export const UTC_CLOCK: WallClock = {
  toLocal: (ms) => ({ day: Math.floor(ms / 86_400_000), minute: Math.floor((ms % 86_400_000) / 60_000) }),
  fromLocal: (day, minute) => day * 86_400_000 + minute * 60_000,
};

/** The machine's own zone — what "every day at 08:00" means to the person sitting at it. */
export const LOCAL_CLOCK: WallClock = {
  toLocal: (ms) => {
    const d = new Date(ms);
    return { day: toDayIndex(`${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`), minute: d.getHours() * 60 + d.getMinutes() };
  },
  fromLocal: (day, minute) => {
    const [y, m, dd] = fromDayIndex(day).split("-").map(Number) as [number, number, number];
    return new Date(y, m - 1, dd, Math.floor(minute / 60), minute % 60).getTime();
  },
};

const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/**
 * Is `day` a working day on this calendar? ⚠ The schedule's OWN calendar — its workdays and its
 * exceptions both ways (a shutdown removes a day, a Saturday pour adds one) — so "working days only"
 * means what the programme means by it.
 */
export function workingDayOf(def: Pick<CalendarDef, "workdays" | "exceptions">): (day: DayIndex) => boolean {
  const exceptions = new Map((def.exceptions ?? []).map((e) => [toDayIndex(e.date), e.working]));
  const workdays = new Set(def.workdays);
  return (day) => exceptions.get(day) ?? workdays.has(WEEKDAY_NAMES[dayOfWeek(day)]!);
}

/** The longest catch-up this computes, in days. ⚠ Ten years: past that the count is capped, never wrong about "some". */
const MAX_DAYS = 3660;

/**
 * Every occurrence of a recurring trigger in `(since, now]`, as epoch ms, oldest first.
 *
 * ⚠ Working days only: a DAILY rule skips a non-working day; a WEEKLY or MONTHLY one moves to the
 * next working day — "baseline on the 1st" on a Sunday wants Monday, not nothing.
 */
export function recurringOccurrences(
  t: Extract<AutomationTrigger, { kind: "recurring" }>,
  since: number,
  now: number,
  clock: WallClock,
  isWorking: (day: DayIndex) => boolean = () => true,
): number[] {
  if (now <= since) return [];
  const minute = minuteOf(t.time);
  const last = clock.toLocal(now).day;
  /**
   * ⚠ From well BEFORE `since`: a weekly or monthly occurrence moved to the next working day can
   * land inside the window from a day outside it, and a shutdown can carry it from any distance — a
   * monthly rule on the 2nd inside an April close lands on 1 May. This scanned from `since - 14`,
   * which a normal calendar never outruns and a close does, so that occurrence was never generated.
   * The whole catch-up is scanned instead: an occurrence at or before `since` is dropped by the
   * window test below, so the scan's start only decides what CAN be found, never what is.
   */
  const first = last - MAX_DAYS;
  /**
   * ⚠⚠ **Bounded by the window, not by a fixed number of days.** It was 31 days, so a shutdown
   * longer than a month had the occurrence fire ON a shut day, 31 days in. The walk now stops at
   * `last`: an occurrence still on a non-working day at the end of the window has not come due —
   * it lands after `now`, the window filter drops it, and the check after the shutdown finds it.
   * That also makes a calendar with no working day at all terminate: nothing ever comes due.
   * ⚠ `reach` carries the walk between targets, which only ever increase — the days between a
   * target and its answer are all non-working, so a later target inside them has the same answer.
   * Without it a long shutdown re-walked itself once per target.
   */
  let reach = first;
  const nextWorking = (d: DayIndex) => {
    let x = Math.max(d, reach);
    while (x <= last && !isWorking(x)) x++;
    reach = x;
    return x;
  };
  const out = new Set<number>();
  for (let d = first; d <= last; d++) {
    let target: DayIndex | null = null;
    if (t.every === "day") target = t.workingDaysOnly && !isWorking(d) ? null : d;
    else if (t.every === "week") target = dayOfWeek(d) === t.weekday ? d : null;
    else {
      const [y, m, dom] = fromDayIndex(d).split("-").map(Number) as [number, number, number];
      const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
      target = dom === Math.min(t.dayOfMonth, daysInMonth) ? d : null;
    }
    if (target === null) continue;
    if (t.workingDaysOnly && t.every !== "day") target = nextWorking(target);
    const at = clock.fromLocal(target, minute);
    if (at > since && at <= now) out.add(at);
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * The rows whose date (plus the offset, at the rule's time) falls in `(since, now]` — §11.2's "a date
 * column is reached, or is N days before/after".
 * ⚠ A date moved into the PAST by an edit is not "reached" retroactively: it was never crossed while
 * the rule was watching, and firing on it would turn every correction into an alert.
 */
export function dateReachedRows(
  t: Extract<AutomationTrigger, { kind: "dateReached" }>,
  rowIds: readonly string[],
  read: ValueReader,
  since: number,
  now: number,
  clock: WallClock,
): { rowId: string; at: number }[] {
  if (now <= since) return [];
  const minute = minuteOf(t.time);
  const out: { rowId: string; at: number }[] = [];
  for (const rowId of rowIds) {
    const v = read(rowId, t.columnId);
    if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(v)) continue;
    let day: DayIndex;
    try {
      day = toDayIndex(v.slice(0, 10)) + t.offsetDays;
    } catch {
      continue;
    }
    const at = clock.fromLocal(day, minute);
    if (at > since && at <= now) out.push({ rowId, at });
  }
  return out;
}

/* ───────────────────────────── loops (§11.5) ───────────────────────────── */

/**
 * The system columns whose cells the schedule can move dates from — what `bridge.ts`'s
 * `sheetToScheduleInput` hands the engine, plus Work, because the store's `setCell` closes §7.4's
 * triangle on a Work edit and that rewrites Duration.
 *
 * ⚠⚠ **Not "every system column".** `system` marks a stable identity, not engine ownership (see
 * `SCHEDULE_SYSTEM_COLUMNS`): Owner, the cost columns, Physical and Units % complete and the Duration
 * type are all system columns the engine never reads. Counting them made "dates moved by more than
 * N days → assign an owner" a refused loop when it cannot re-fire itself.
 * ⚠ Deadline is read by the engine and deliberately NOT here — §4.5: "a date that never moves the
 * schedule but raises a variance flag".
 * ⚠ Start and Finish are here although a rule cannot set them (`isDerivedColumn`), because on a
 * manual row (§4.6) they ARE the dates the engine is given.
 */
export const DATE_MOVING_SYSTEM_COLUMNS: ReadonlySet<string> = new Set([
  "duration",
  "predecessors",
  "constraint",
  "constraintDate",
  "calendar",
  "scheduling",
  "start",
  "finish",
  "actualStart",
  "actualFinish",
  "remainingDuration",
  "percentCompleteDuration",
  "work",
]);

/**
 * What a rule's actions WRITE, as far as another trigger can see: columns (with the value when it is
 * a literal, `null` when it is a formula's result or otherwise unknown) and whether the schedule's
 * dates may move.
 * ⚠ Conservative on purpose: a loop refused that would have converged is a rule the author rewrites;
 * a loop allowed that does not is a rule that runs three deep on every edit. ⚠ But only as far as a
 * write CAN move dates — `DATE_MOVING_SYSTEM_COLUMNS`.
 */
export function writesOf(rule: Pick<AutomationRule, "actions">, columns: readonly Column[]): { columns: Map<string, string | null>; datesMayMove: boolean } {
  const out = new Map<string, string | null>();
  let dates = false;
  const byId = new Map(columns.map((c) => [c.id as string, c]));
  const write = (id: string | undefined, v: string | null) => {
    if (!id) return;
    out.set(id, out.has(id) && out.get(id) !== v ? null : v);
    const system = byId.get(id)?.system;
    if (system && DATE_MOVING_SYSTEM_COLUMNS.has(system)) dates = true;
  };
  for (const a of rule.actions) {
    if (a.kind === "setCell") write(a.columnId, a.value.startsWith("=") ? null : a.value);
    else if (a.kind === "assignOwner") write(findSystemColumn(columns as Column[], "owner")?.id, a.owner);
    else if (a.kind === "assignResource") {
      // §7.4: on a Fixed Work row, assigning rewrites Duration and Work — so dates may move.
      write(findSystemColumn(columns as Column[], "duration")?.id, null);
      write(findSystemColumn(columns as Column[], "work")?.id, null);
      dates = true;
    } else if (a.kind === "requestApproval" && a.outcomeColumnId) {
      write(a.outcomeColumnId, null);
    }
  }
  return { columns: out, datesMayMove: dates };
}

/** Can `writer`'s actions trigger `target`? Returns the column (or "dates") that would, or null. */
function edge(writer: AutomationRule, target: AutomationRule, columns: readonly Column[]): string | null {
  const w = writesOf(writer, columns);
  const t = target.trigger;
  if (t.kind === "rowChanged") {
    for (const id of w.columns.keys()) if (t.columnIds.length === 0 || t.columnIds.includes(id)) return id;
    return null;
  }
  if (t.kind === "valueChanged") {
    if (!w.columns.has(t.columnId)) return null;
    const v = w.columns.get(t.columnId)!;
    if (t.to !== null && v !== null && v.toLowerCase() !== t.to.toLowerCase()) return null;
    // ⚠ A rule that sets the very value it fires on is a no-op against ITSELF: the cell already
    // holds it, so its own write changes nothing and cannot re-fire it.
    if (writer.id === target.id && t.to !== null && v !== null) return null;
    return t.columnId;
  }
  if (t.kind === "datesMoved") return w.datesMayMove ? "dates" : null;
  return null;
}

export interface LoopStep {
  ruleId: string;
  ruleName: string;
  /** What the rule writes that fires the next one — a column id, or "dates". */
  via: string;
}

/**
 * §11.5 — a loop through `startId`: the rules in order, each one's write triggering the next, back to
 * the first. `null` when there is none. ⚠ Among ENABLED rules plus the one being saved, whether it
 * is enabled or not — switching it on later must not be the moment a loop appears.
 */
export function findLoop(rules: readonly AutomationRule[], startId: string, columns: readonly Column[]): LoopStep[] | null {
  const live = rules.filter((r) => r.enabled || r.id === startId);
  const start = live.find((r) => r.id === startId);
  if (!start) return null;
  const seen = new Set<string>();
  const path: LoopStep[] = [];
  const visit = (rule: AutomationRule): boolean => {
    for (const next of live) {
      const via = edge(rule, next, columns);
      if (via === null) continue;
      path.push({ ruleId: rule.id, ruleName: rule.name, via });
      if (next.id === startId) return true;
      if (!seen.has(next.id)) {
        seen.add(next.id);
        if (visit(next)) return true;
      }
      path.pop();
    }
    return false;
  };
  return visit(start) ? path : null;
}

/** "“A” sets Priority, which triggers “B”; “B” sets Status, which triggers “A” again." */
export function loopSentence(steps: readonly LoopStep[], columns: readonly Column[]): string {
  const what = (via: string) => (via === "dates" ? "may move dates" : `sets ${columns.find((c) => c.id === via)?.name ?? "a column"}`);
  return steps
    .map((s, i) => {
      const next = steps[(i + 1) % steps.length]!;
      const again = i === steps.length - 1 ? " again" : "";
      return `“${s.ruleName}” ${what(s.via)}, which triggers “${next.ruleName}”${again}`;
    })
    .join("; ");
}

/* ───────────────────────────── validity at save ───────────────────────────── */

export interface RuleContext {
  resourceIds: ReadonlySet<string>;
  sheetIds?: ReadonlySet<string>;
  currentSheetId?: string;
}

const isDateColumn = (c: Column) => c.type === "date" || c.system === "start" || c.system === "finish";

/**
 * Everything wrong with a rule that can be known at SAVE, in words — a rule found broken only when
 * it fires at 08:00 on a Monday is the failure this moves earlier. Loops are `findLoop`'s.
 */
export function ruleProblems(rule: AutomationRule, sheet: Pick<Sheet, "columns" | "reports" | "dashboards" | "packs" | "resourcingEnabled" | "scheduleEnabled">, ctx: RuleContext): string[] {
  const out: string[] = [];
  const byId = new Map(sheet.columns.map((c) => [c.id as string, c]));
  const need = (id: string, where: string) => {
    if (!byId.has(id)) out.push(`${where} names a column this sheet does not have`);
  };
  const t = rule.trigger;
  if (rule.actions.length === 0) out.push("A rule needs at least one action");
  if (t.kind === "rowChanged") t.columnIds.forEach((id) => need(id, "The trigger"));
  if (t.kind === "valueChanged") need(t.columnId, "The trigger");
  if (t.kind === "dateReached") {
    const c = byId.get(t.columnId);
    if (!c) out.push("The trigger names a column this sheet does not have");
    else if (!isDateColumn(c)) out.push(`“${c.name}” is not a date column, so it is never reached`);
  }
  if (t.kind === "datesMoved" && !sheet.scheduleEnabled) out.push("Dates only move on a scheduled sheet — turn the schedule on first");
  for (const g of rule.conditions.groups) for (const c of g.conditions) need(c.columnId, "A condition");
  const rowActions = rule.actions.filter((a) => ROW_ACTIONS.has(a.kind));
  const rowsFromCheck = t.kind === "qualityCheck" && t.onlyWhenFailing;
  if (SHEET_TRIGGERS.has(t.kind) && rowActions.length && !rowsFromCheck && !hasConditions(rule.conditions)) {
    out.push("This trigger has no row of its own, so add a condition saying which rows to act on — or use only alerts, comments, baselines, snapshots and packs");
  }
  const names = new Set(sheet.columns.map((c) => c.name.toLowerCase()));
  for (const a of rule.actions) {
    if (a.kind === "setCell") {
      const c = byId.get(a.columnId);
      if (!c) out.push("“Set a cell” names a column this sheet does not have");
      else if (isDerivedColumn(c) || isDerived(c.type)) out.push(`“${c.name}” is calculated, so a rule cannot set it`);
    }
    if (a.kind === "assignOwner" && !findSystemColumn(sheet.columns as Column[], "owner")) out.push("This sheet has no Owner column to write to");
    if (a.kind === "assignResource") {
      if (!sheet.resourcingEnabled) out.push("Resourcing is off for this project, so a rule cannot assign a resource");
      else if (!ctx.resourceIds.has(a.resourceId)) out.push("“Assign a resource” names a resource that is not in the pool");
    }
    if (a.kind === "snapshot") {
      const list = a.source === "report" ? sheet.reports : sheet.dashboards;
      if (!(list ?? []).some((x) => x.id === a.sourceId)) out.push(`“Take a snapshot” names a ${a.source} this schedule does not have`);
    }
    if (a.kind === "producePack" && !(sheet.packs ?? []).some((p) => p.id === a.packId)) out.push("“Produce a pack” names a pack this schedule does not have");
    if (a.kind === "moveRow" || a.kind === "copyRow" || a.kind === "createLinkedRow") {
      if (ctx.sheetIds && !ctx.sheetIds.has(a.targetSheetId)) out.push("The target sheet named by this rule does not exist");
      if ((a.kind === "moveRow" || a.kind === "copyRow") && ctx.currentSheetId && a.targetSheetId === ctx.currentSheetId) {
        out.push("Choose a different target sheet than this one");
      }
    }
    if (a.kind === "requestUpdate") {
      if (!a.to.owner && !a.to.me && a.to.people.length === 0) out.push("An update request needs someone to ask");
      for (const id of a.columnIds) {
        const c = byId.get(id);
        if (!c) out.push("“Request an update” names a column this sheet does not have");
        else if (isDerivedColumn(c) || isDerived(c.type)) out.push(`“${c.name}” is calculated, so an update request cannot edit it`);
      }
    }
    if (a.kind === "requestApproval") {
      if (a.approvers.length === 0) out.push("An approval request needs at least one approver");
      if (a.outcomeColumnId) {
        const c = byId.get(a.outcomeColumnId);
        if (!c) out.push("“Request an approval” names an outcome column this sheet does not have");
        else if (isDerivedColumn(c) || isDerived(c.type)) out.push(`“${c.name}” is calculated, so an approval outcome cannot be written to it`);
      }
    }
    const text =
      a.kind === "alert" ? a.message
      : a.kind === "comment" ? a.body
      : a.kind === "baseline" ? a.name
      : a.kind === "requestUpdate" || a.kind === "requestApproval" ? a.message
      : null;
    if (text !== null) {
      const unknown = placeholdersIn(text).filter((p) => !names.has(p.toLowerCase()) && !(BUILTIN_PLACEHOLDERS as readonly string[]).includes(p.toLowerCase()));
      if (unknown.length) out.push(`${unknown.map((u) => `{${u}}`).join(", ")} ${unknown.length === 1 ? "names no column" : "name no column"} — use a column's name, {row}, {rule} or {today}`);
    }
    if (a.kind === "alert" && !a.to.owner && !a.to.me && a.to.people.length === 0) out.push("An alert needs someone to tell");
  }
  return out;
}

/* ───────────────────────────── interpolation ───────────────────────────── */

/**
 * What `{name}` means for one row: a column's value as the grid shows it (derived values through the
 * reader), or `{row}`, `{rule}`, `{today}`. ⚠ `undefined` leaves the placeholder as typed — refused at
 * save, so reaching here means a column was renamed since.
 */
export function placeholderValue(
  sheet: Pick<Sheet, "rows" | "columns">,
  read: ValueReader,
  rowId: string | null,
  extra: { rule: string; today: string },
): (name: string) => string | undefined {
  return (name) => {
    const key = name.toLowerCase();
    if (key === "rule") return extra.rule;
    if (key === "today") return extra.today;
    if (key === "row") return rowId ? rowLabel(sheet.rows as Row[], sheet.columns as Column[], rowId) : "this sheet";
    const col = sheet.columns.find((c) => c.name.toLowerCase() === key);
    if (!col) return undefined;
    if (!rowId) return "";
    const v = read(rowId, col.id);
    if (v === null || v === undefined || v === "") return "";
    if (typeof v === "boolean") return v ? "yes" : "no";
    if (isDerivedColumn(col)) return String(v);
    return formatCell(v as CellValue, col);
  };
}

export interface AutomationDryRunResult {
  ruleName: string;
  triggerKind: AutomationTrigger["kind"];
  matchedRowIds: string[];
  matchedRows: { rowId: string; label: string }[];
  actionKinds: string[];
  wouldPause: boolean;
  pauseThreshold: number;
  note: string;
}

/**
 * Preview which rows on `sheet` currently match a rule's conditions and whether
 * applying row actions would trip the batch pause threshold — without mutating anything.
 */
export function dryRunAutomationRule(
  rule: AutomationRule,
  sheet: Sheet,
  derived: ScheduleResult | null,
  opts: { pauseThreshold?: number; todayIso?: string } = {},
): AutomationDryRunResult {
  const baseline = activeBaseline(sheet);
  const read = makeValueReader(
    sheet.columns as Column[],
    sheet.rows as Row[],
    derived,
    baseline,
    opts.todayIso,
  );
  const matchedRows: { rowId: string; label: string }[] = [];
  for (const row of sheet.rows) {
    const id = String(row.id);
    if (conditionsMatch(rule.conditions, id, read)) {
      matchedRows.push({
        rowId: id,
        label: rowLabel(sheet.rows as Row[], sheet.columns as Column[], id),
      });
    }
  }
  const matchedRowIds = matchedRows.map((r) => r.rowId);
  const actionKinds = rule.actions.map((a) => a.kind);
  const pauseThreshold = opts.pauseThreshold ?? 25;
  const hasRowAction = rule.actions.some((a) => ROW_ACTIONS.has(a.kind));
  const wouldPause = hasRowAction && matchedRowIds.length > pauseThreshold;
  const isSheetTrigger = SHEET_TRIGGERS.has(rule.trigger.kind);

  const note =
    matchedRowIds.length === 0
      ? "No rows currently match this rule's conditions."
      : wouldPause
        ? `${matchedRowIds.length} rows match (above pause threshold ${pauseThreshold}) — running will ask for confirmation.`
        : isSheetTrigger
          ? `Sheet-level trigger (${rule.trigger.kind}); ${matchedRowIds.length} row(s) currently satisfy conditions.`
          : `${matchedRowIds.length} row(s) currently satisfy this rule's conditions.`;

  return {
    ruleName: rule.name || "Untitled rule",
    triggerKind: rule.trigger.kind,
    matchedRowIds,
    matchedRows,
    actionKinds,
    wouldPause,
    pauseThreshold,
    note,
  };
}
