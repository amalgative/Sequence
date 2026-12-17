/**
 * Compare scenarios — two to four versions of the programme side by side (0.6.5).
 *
 * Builds on §4.10's scenario model and does not add a second one: a side is either the CURRENT
 * schedule or one of `sheet.scenarios`, and each is scheduled and costed exactly as
 * `scenarioDiff.ts` does it — the live sheet with the scenario's rows, columns and schedule
 * settings spread over it, costed with the live sheet's assignments (a scenario does not fork
 * them; `model/scenario.ts` says why).
 *
 * ⚠⚠ **The FIRST side is the reference.** Every "change" — a finish that moved, a task added or
 * removed, the critical path shifting, the cost delta — is measured against it. The view puts the
 * current schedule first by default, so the usual reading is "what each what-if does to today's
 * plan"; a caller comparing two scenarios with neither being the current one picks which is first.
 *
 * ⚠ Pure: no store, no clock. `diffScenario` remains the two-sided diff the Scenarios panel's
 * row-by-row merge renders; this is the N-sided summary and difference list the Compare view and
 * its export render, and adopting reuses the merge (`adoptionRowIds` in `model/scenario.ts`).
 */

import { adoptionColumns, type Scenario, type Forkable } from "../model/scenario";
import type { Sheet } from "../model";
import type { Resource } from "../model/resource";
import { rollUpByCostCode, type AllocationsByRow, type CostCode } from "../model/costCode";
import { SCHEDULE_READS, scheduleSheet, scheduleSheetWithInput } from "./bridge";
import { describeCycle } from "./schedule/graph";
import { costMapFor, costReadersFor, scheduledCostTotal } from "./cost";
import type { Link, ScheduleResult, TaskInput } from "./schedule/types";
import { activeBaseline, type Baseline } from "../model/baseline";

/** The id that names the current schedule among the sides. */
export const CURRENT_SCHEDULE = "current";
export const CURRENT_SCHEDULE_NAME = "Current schedule";

/** One version's headline figures — a column of the summary table. */
export interface CompareSide {
  id: string;
  name: string;
  isCurrent: boolean;
  /** Set when this side does not schedule; every figure below is then empty. */
  blocked?: string;
  finish: string | null;
  /** Calendar days the finish moves against the reference (as every date movement here is). 0 on the reference itself. */
  finishDeltaDays: number | null;
  /**
   * The least total float on the critical path, in working days — 0 on an unconstrained
   * programme, negative when a deadline or constraint cannot be met. `null` when nothing is
   * critical (or the side does not schedule).
   */
  criticalFloat: number | null;
  /** Critical tasks and milestones; summaries are not counted, they repeat their children. */
  criticalCount: number | null;
  /** Tasks on the critical path here that are not on the reference's — and the reverse. */
  becameCritical: number;
  leftCritical: number;
  /** The scheduled cost total — the grid's Total cost column summed over the work rows. `null` is uncosted, not zero. */
  cost: number | null;
  costDelta: number | null;
  /** Rolled-up cost per cost code, in the chart of accounts' order, plus what is uncoded. `null` when there are no codes or costing is off. */
  costByCode: { codeId: string; label: string; total: number }[] | null;
  /** Tasks that differ from the reference, added and removed included. 0 on the reference. */
  changedCount: number;
}

/** One task, as one side has it. */
export interface TaskState {
  start: string;
  finish: string;
  startDay: number;
  finishDay: number;
  /** The planned duration in working days, as typed; `null` for a summary, whose span is its children's. */
  durationDays: number | null;
  totalFloat: number | null;
  critical: boolean;
  /** Predecessors, as readable labels (`Excavate FS +2d`), sorted. */
  links: string[];
  cost: number | null;
}

export type TaskChangeStatus = "reference" | "same" | "changed" | "added" | "removed" | "absent" | "unknown";

/** How one non-reference side differs from the reference for one task. */
export interface TaskDiff {
  status: TaskChangeStatus;
  startDays?: number;
  finishDays?: number;
  durationDays?: number;
  floatDays?: number;
  critical?: "became critical" | "no longer critical";
  linksAdded?: string[];
  linksRemoved?: string[];
  costDelta?: number;
}

/** A row of the per-task difference list. */
export interface TaskComparison {
  rowId: string;
  name: string;
  /** One per side, in side order. `null` where that side does not have the task. */
  states: (TaskState | null)[];
  /** One per side, in side order; the reference's is `{status:"reference"}`. */
  diffs: TaskDiff[];
  /** True when any side differs from the reference. */
  changed: boolean;
}

export interface ScenarioComparison {
  sides: CompareSide[];
  tasks: TaskComparison[];
  /** Set when the comparison as a whole could not be made — the reference does not schedule. */
  blocked?: string;
}

export interface CompareContext {
  pool?: Resource[];
  /** The workspace's chart of accounts — `cost.byCode`'s. */
  codes?: CostCode[];
  /** The live sheet's cost-code split per row. Not forked, like assignments. */
  allocations?: AllocationsByRow;
}

/**
 * Resolve requested sides — `"current"`, a scenario id, or a scenario's name — to the content
 * each one schedules. Returns an error string for a request that cannot be made.
 */
export function resolveSides(
  live: Sheet,
  requested: string[],
): { id: string; name: string; isCurrent: boolean; content: Forkable }[] | string {
  if (requested.length < 2 || requested.length > 4) return "Compare two, three or four versions — the current schedule counts as one.";
  const out: { id: string; name: string; isCurrent: boolean; content: Forkable }[] = [];
  for (const want of requested) {
    if (want === CURRENT_SCHEDULE) {
      out.push({ id: CURRENT_SCHEDULE, name: CURRENT_SCHEDULE_NAME, isCurrent: true, content: live });
      continue;
    }
    const s = live.scenarios.find((x) => x.id === want) ?? live.scenarios.find((x) => x.name === want);
    if (!s) return `No scenario called "${want}" on this schedule.`;
    out.push({ id: s.id, name: s.name, isCurrent: false, content: s });
  }
  const ids = out.map((s) => s.id);
  if (new Set(ids).size !== ids.length) return "The same version is named twice — pick different ones.";
  return out;
}

interface Evaluated {
  id: string;
  name: string;
  isCurrent: boolean;
  content: Forkable;
  result: ScheduleResult | null;
  blocked?: string;
  inputs: Map<string, TaskInput>;
  names: Map<string, string>;
  rowCost: (rowId: string) => number | null;
  candidate: Sheet;
}

const nameCell = (content: Forkable, row: { cells: Record<string, unknown> }) => {
  const id = content.columns[0]?.id;
  return String((id && row.cells[id]) || "(unnamed)");
};

function evaluate(live: Sheet, side: { id: string; name: string; isCurrent: boolean; content: Forkable }, pool: Resource[]): Evaluated {
  const candidate: Sheet = { ...live, columns: side.content.columns, rows: side.content.rows, schedule: side.content.schedule };
  const names = new Map(side.content.rows.map((r) => [String(r.id), nameCell(side.content, r)]));
  const base = { ...side, candidate, names, inputs: new Map<string, TaskInput>(), rowCost: () => null, result: null };
  // ⚠ The engine input comes back with the result, not built a second time for `inputs` below.
  const { input, result } = scheduleSheetWithInput(candidate);
  const label = side.isCurrent ? "The current schedule" : `"${side.name}"`;
  if (result?.cycles.length) {
    return { ...base, blocked: `${label} contains a cycle, so it cannot be compared: ` + result.cycles.map(describeCycle).join("; ") };
  }
  if (!result || result.tasks.size === 0) return { ...base, blocked: `${label} does not schedule as it stands.` };
  const inputs = new Map((input?.tasks ?? []).map((t) => [String(t.id), t]));
  let rowCost: (rowId: string) => number | null = () => null;
  if (live.costingEnabled) {
    const map = costMapFor(result, live.assignments ?? {}, pool, costReadersFor(candidate));
    rowCost = (rowId) => {
      const c = map.get(rowId);
      return c && c.priced ? c.total : null;
    };
  }
  return { ...base, result, inputs, rowCost };
}

const linkLabel = (l: Link, nameOf: (id: string) => string) => {
  const lag = l.lagDays === 0 ? "" : ` ${l.lagDays > 0 ? "+" : ""}${l.lagDays}${l.lagElapsed ? "ed" : "d"}`;
  return `${nameOf(String(l.from))} ${l.type}${lag}`;
};

function stateOf(e: Evaluated, rowId: string, nameOf: (id: string) => string): TaskState | null {
  const t = e.result?.tasks.get(rowId);
  if (!t) return null;
  const input = e.inputs.get(rowId);
  return {
    start: t.start,
    finish: t.finish,
    startDay: t.startDay,
    finishDay: t.finishDay,
    durationDays: t.role === "summary" ? null : (input?.durationDays ?? null),
    totalFloat: t.totalFloat,
    critical: t.critical,
    links: (input?.predecessors ?? []).map((l) => linkLabel(l, nameOf)).sort(),
    cost: e.rowCost(rowId),
  };
}

/** How `side` differs from `ref` for one task. Exported for the tests and the export's wording. */
export function diffTask(ref: TaskState | null, side: TaskState | null): TaskDiff {
  if (!ref && !side) return { status: "absent" };
  if (!ref) return { status: "added" };
  if (!side) return { status: "removed" };
  const d: TaskDiff = { status: "same" };
  const startDays = side.startDay - ref.startDay;
  const finishDays = side.finishDay - ref.finishDay;
  if (startDays !== 0) d.startDays = startDays;
  if (finishDays !== 0) d.finishDays = finishDays;
  if (ref.durationDays !== null && side.durationDays !== null && side.durationDays !== ref.durationDays) {
    d.durationDays = side.durationDays - ref.durationDays;
  }
  if (ref.totalFloat !== null && side.totalFloat !== null && side.totalFloat !== ref.totalFloat) {
    d.floatDays = side.totalFloat - ref.totalFloat;
  }
  if (side.critical !== ref.critical) d.critical = side.critical ? "became critical" : "no longer critical";
  const added = side.links.filter((l) => !ref.links.includes(l));
  const removed = ref.links.filter((l) => !side.links.includes(l));
  if (added.length) d.linksAdded = added;
  if (removed.length) d.linksRemoved = removed;
  if (ref.cost !== null && side.cost !== null && side.cost !== ref.cost) d.costDelta = side.cost - ref.cost;
  else if ((ref.cost === null) !== (side.cost === null)) d.costDelta = (side.cost ?? 0) - (ref.cost ?? 0);
  const changed =
    d.startDays !== undefined ||
    d.finishDays !== undefined ||
    d.durationDays !== undefined ||
    d.floatDays !== undefined ||
    d.critical !== undefined ||
    d.linksAdded !== undefined ||
    d.linksRemoved !== undefined ||
    d.costDelta !== undefined;
  if (changed) d.status = "changed";
  return d;
}

const moved = (n: number) => `${Math.abs(n)} day${Math.abs(n) === 1 ? "" : "s"} ${n > 0 ? "later" : "earlier"}`;
const signed = (n: number, unit = "") => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}${unit}`;
const money = (n: number, bcp47 = "en-US") => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString(bcp47, { maximumFractionDigits: 0 })}`;

/** One task difference in plain words — the view, the action and both exports say it the same way. */
export function describeTaskDiff(d: TaskDiff): string {
  switch (d.status) {
    case "reference":
      return "";
    case "same":
      return "no change";
    case "added":
      return "added";
    case "removed":
      return "removed";
    case "absent":
      return "";
    case "unknown":
      return "not scheduled";
  }
  const parts: string[] = [];
  // ⚠ Dates move in CALENDAR days and say so in words ("5 days earlier"); duration and float are
  // working days, written as the Duration and Total float columns write them ("−3d").
  if (d.startDays !== undefined) parts.push(`start ${moved(d.startDays)}`);
  if (d.finishDays !== undefined) parts.push(`finish ${moved(d.finishDays)}`);
  if (d.durationDays !== undefined) parts.push(`duration ${signed(d.durationDays, "d")}`);
  if (d.floatDays !== undefined) parts.push(`float ${signed(d.floatDays, "d")}`);
  if (d.critical) parts.push(d.critical);
  if (d.linksAdded) parts.push(`new link${d.linksAdded.length === 1 ? "" : "s"} ${d.linksAdded.join(", ")}`);
  if (d.linksRemoved) parts.push(`link${d.linksRemoved.length === 1 ? "" : "s"} removed ${d.linksRemoved.join(", ")}`);
  if (d.costDelta !== undefined) parts.push(`cost ${money(d.costDelta)}`);
  return parts.join("; ");
}

const criticalIds = (r: ScheduleResult) =>
  new Set([...r.tasks].filter(([, t]) => t.critical && t.role !== "summary").map(([id]) => id));

/**
 * The comparison. `requested` is two to four sides — `"current"`, scenario ids or names — the
 * first being the reference.
 */
export function compareScenarios(live: Sheet, requested: string[], ctx: CompareContext = {}): ScenarioComparison | { error: string } {
  const resolved = resolveSides(live, requested);
  if (typeof resolved === "string") return { error: resolved };
  const pool = ctx.pool ?? [];
  const evaluated = resolved.map((s) => evaluate(live, s, pool));
  const ref = evaluated[0];

  // The union of tasks: the reference's order first, then each other side's additions in its order.
  const order: string[] = [];
  const seen = new Set<string>();
  for (const e of evaluated) {
    for (const r of e.content.rows) {
      const id = String(r.id);
      if (!seen.has(id)) {
        seen.add(id);
        order.push(id);
      }
    }
  }
  /** A task's name from the first side that has it — a removed task's lives only on the reference. */
  const nameOf = (id: string) => {
    for (const e of evaluated) {
      const n = e.names.get(id);
      if (n !== undefined) return n;
    }
    return id;
  };

  const tasks: TaskComparison[] = order.map((rowId) => {
    const states = evaluated.map((e) => (e.blocked ? null : stateOf(e, rowId, nameOf)));
    const diffs = evaluated.map((e, i): TaskDiff => {
      if (i === 0) return { status: "reference" };
      if (e.blocked || ref.blocked) return { status: "unknown" };
      return diffTask(states[0], states[i]);
    });
    return { rowId, name: nameOf(rowId), states, diffs, changed: diffs.some((d) => d.status !== "reference" && d.status !== "same" && d.status !== "absent") };
  });

  const refCritical = ref.result && !ref.blocked ? criticalIds(ref.result) : new Set<string>();
  const refCost = ref.blocked ? null : scheduledCostTotal(ref.candidate, ref.result, pool).total;

  const sides: CompareSide[] = evaluated.map((e, i) => {
    const empty: CompareSide = {
      id: e.id,
      name: e.name,
      isCurrent: e.isCurrent,
      blocked: e.blocked,
      finish: null,
      finishDeltaDays: null,
      criticalFloat: null,
      criticalCount: null,
      becameCritical: 0,
      leftCritical: 0,
      cost: null,
      costDelta: null,
      costByCode: null,
      changedCount: 0,
    };
    if (e.blocked || !e.result) return empty;
    const r = e.result;
    const crit = criticalIds(r);
    let criticalFloat: number | null = null;
    for (const id of crit) {
      const f = r.tasks.get(id)!.totalFloat;
      if (f !== null && (criticalFloat === null || f < criticalFloat)) criticalFloat = f;
    }
    const cost = scheduledCostTotal(e.candidate, r, pool).total;
    let costByCode: CompareSide["costByCode"] = null;
    const codes = ctx.codes ?? [];
    if (live.costingEnabled && codes.length > 0) {
      const rolled = rollUpByCostCode([...costMapFor(r, live.assignments ?? {}, pool, costReadersFor(e.candidate)).values()], ctx.allocations ?? live.costAllocations ?? {}, codes);
      costByCode = [
        ...rolled.totals.map((t) => ({ codeId: t.codeId, label: t.name ? `${t.code} ${t.name}` : t.code, total: t.rolled })),
        { codeId: "", label: "Uncoded", total: rolled.uncoded + rolled.unknownCode },
      ];
    }
    const refOk = !ref.blocked && ref.result;
    return {
      ...empty,
      finish: r.projectFinish,
      finishDeltaDays: refOk ? r.projectFinishDay - ref.result!.projectFinishDay : null,
      criticalFloat,
      criticalCount: crit.size,
      becameCritical: refOk ? [...crit].filter((id) => !refCritical.has(id)).length : 0,
      leftCritical: refOk ? [...refCritical].filter((id) => !crit.has(id)).length : 0,
      cost,
      costDelta: cost !== null && refCost !== null ? cost - refCost : null,
      costByCode,
      changedCount: i === 0 ? 0 : tasks.filter((t) => t.diffs[i].status !== "same" && t.diffs[i].status !== "absent").length,
    };
  });

  return {
    sides,
    tasks,
    ...(ref.blocked ? { blocked: `${ref.blocked} Everything is measured against the first version, so nothing can be compared until it does.` } : {}),
  };
}

/** The finish movement in words — "3 days later", "2 days earlier", "no change". */
export function finishWords(days: number | null): string {
  if (days === null) return "";
  if (!days) return "no change";
  const n = Math.abs(days);
  return `${n} day${n === 1 ? "" : "s"} ${days > 0 ? "later" : "earlier"}`;
}

/**
 * The columns Adopt adds, in words — `Adds 1 column: "Pour crew".` — or "" when it adds none
 * (`adoptionColumns`: the scenario's columns the live sheet does not have).
 */
export function adoptionColumnsSentence(names: readonly string[]): string {
  if (names.length === 0) return "";
  return `Adds ${names.length} column${names.length === 1 ? "" : "s"}: ${names.map((n) => `"${n}"`).join(", ")}.`;
}

/**
 * What adopting `scenario` does to the current schedule (`live`), as one sentence — the confirmation
 * in the Compare view and `schedule.scenario.adopt`'s preview, so both say the same thing.
 */
export function adoptionSentence(
  cmp: ScenarioComparison,
  scenario: Pick<Scenario, "name" | "columns">,
  live: Pick<Forkable, "columns">,
): string {
  const adds = adoptionColumnsSentence(adoptionColumns(live, scenario).map((c) => c.name));
  const columns = adds ? `${adds} Existing columns stay as they are.` : "Columns stay as they are.";
  const side = cmp.sides[1];
  const counts = { changed: 0, added: 0, removed: 0 };
  for (const t of cmp.tasks) {
    const s = t.diffs[1]?.status;
    if (s === "changed" || s === "added" || s === "removed") counts[s]++;
  }
  const bits = [
    `${counts.changed} task${counts.changed === 1 ? "" : "s"} change`,
    `${counts.added} added`,
    `${counts.removed} removed`,
  ];
  const finish =
    side?.finish && cmp.sides[0].finish
      ? side.finishDeltaDays === 0
        ? ` The finish stays ${side.finish}.`
        : ` The finish moves ${cmp.sides[0].finish} → ${side.finish} (${finishWords(side.finishDeltaDays)}).`
      : "";
  const cost =
    side?.costDelta !== null && side?.costDelta !== undefined && side.costDelta !== 0
      ? ` Cost ${money(side.costDelta)}.`
      : "";
  return `Adopting "${scenario.name}" replaces the current schedule's tasks and schedule settings with the scenario's: ${bits.join(", ")}.${finish}${cost} ${columns} One Undo puts it back.`;
}

/**
 * A scenario's scheduled dates in the shape of a baseline, so the Gantt draws it with the baseline
 * compare view's own ghost bars rather than a second drawing of them.
 *
 * ⚠ Nothing stores this — it is rebuilt from the scenario each time it is drawn, and is never
 * added to `sheet.baselines`: a baseline is a contractual record and a what-if is not one.
 * ⚠ `undefined` when the scenario does not schedule, so the Gantt draws no ghost rather than a
 * misleading one. Rows the scenario does not have draw no ghost (a baseline's "never covered").
 */
export function scenarioGhost(live: Sheet, scenario: Scenario): Baseline | undefined {
  /**
   * ⚠ The scenario scheduled against the live sheet's other fields — `evaluate`'s candidate — and
   * nothing more: a ghost draws dates, so `evaluate`'s inputs, names and costs were work thrown away.
   *
   * ⚠⚠ Remembered for the last scenario and candidate (0.6.5 performance pass). The Gantt asks on
   * EVERY change to the sheet while a scenario is shown, because an edit can move the scenario
   * (its calendars, people and baselines are the live sheet's) — but most edits touch only the live
   * rows, which the scenario does not read. Each of those re-scheduled the whole scenario (~75 ms
   * on a 6,700-row programme). Keyed by `SCHEDULE_READS`, the bridge's own list of what the engine
   * reads, so an edit that can move it still does.
   */
  const candidate: Sheet = { ...live, columns: scenario.columns, rows: scenario.rows, schedule: scenario.schedule };
  const key = SCHEDULE_READS.map((k) => candidate[k]);
  if (lastGhost && lastGhost.scenario === scenario && lastGhost.key.every((v, i) => v === key[i])) return lastGhost.ghost;
  const result = scheduleSheet(candidate);
  let ghost: Baseline | undefined;
  if (result && !result.cycles.length && result.tasks.size > 0) {
    const rows: Baseline["rows"] = {};
    for (const [id, t] of result.tasks) {
      rows[id] = { start: t.start, finish: t.finish, durationDays: t.finishDay - t.startDay + 1, cost: null };
    }
    ghost = { id: `ghost:${scenario.id}`, name: scenario.name, takenAt: scenario.createdAt, takenBy: "", rows, partial: false };
  }
  lastGhost = { scenario, key, ghost };
  return ghost;
}

/** `scenarioGhost`'s last answer — one entry: the Gantt shows one scenario at a time. */
let lastGhost: { scenario: Scenario; key: unknown[]; ghost: Baseline | undefined } | null = null;

/**
 * The thin bars under each row and what they are: the scenario Compare scenarios has on the Gantt
 * (`compareScenarioId`), else the baseline being compared against — with the words the timeline
 * SAYS its variance against (`comparedTo`, absent for a baseline; `selectionSpeech.ts`).
 *
 * ⚠ ONE choice for the canvas and the sentence (0.6.5 accessibility re-walk). The Gantt drew the
 * scenario while the timeline went on announcing the baseline, because each picked its own; both
 * call this now. ⚠ A scenario that does not schedule draws no ghost (`scenarioGhost`), and says
 * nothing against it either — not the baseline's numbers in its place.
 */
export function comparisonBars(
  sheet: Sheet,
  compareBaselineId: string | null | undefined,
  compareScenarioId: string | null | undefined,
  /**
   * The levelling review's proposed positions (0.6.6, `levellingReviewStore.reviewGhostFor`) — while
   * a person is reviewing a levelling proposal its ghost bars are what is drawn, ahead of a scenario
   * or a baseline, and `proposal: true` tells the sentence to speak of the move rather than of a
   * variance.
   */
  levelling?: Baseline | null,
  /**
   * The scenarios colleagues shared with the room (0.6.6, the store's `sharedScenarios`) — drawn as
   * ghost bars like one of this schedule's own. They are not in `sheet.scenarios` and never will be:
   * a colleague's scenario is the room's, not this file's.
   */
  shared?: readonly Scenario[],
): { baseline: Baseline | undefined; comparedTo?: string; proposal?: true } {
  if (levelling) return { baseline: levelling, comparedTo: "the levelling proposal", proposal: true };
  const scenario = compareScenarioId
    ? (sheet.scenarios.find((x) => x.id === compareScenarioId) ?? shared?.find((x) => x.id === compareScenarioId))
    : undefined;
  if (scenario) return { baseline: scenarioGhost(sheet, scenario), comparedTo: `scenario “${scenario.name}”` };
  return { baseline: activeBaseline(sheet, compareBaselineId ?? null) };
}
