/**
 * §11 — the automation RUNNER: hears committed edits, the clock and the quality check, runs the
 * rules they trigger, and records what each run touched.
 *
 * ⛔⛔ **An automation's action is an ORDINARY EDIT** (owner's ruling). Every write goes through the
 * store method a person's edit uses — `setCell` after the column's own `coerce` and `validate`,
 * `assign`, `takeBaseline`, `setRowsLocked` — so it is recalculated, lands in §13.4's history and is
 * refused by a locked row exactly as a person's would be. `runAsOneStep` is the only difference:
 * **one run is one undo step**.
 *
 * ⚠ The pure half — matching, conditions, clocks, loops — is `engine/automation.ts`. This file owns
 * the order things happen in, the stores, and the questions it has to ask a person.
 *
 * ## The four things that start a run
 *
 * 1. **A committed edit** (`onCommitted`) — never an undo, a remote op or opening a file.
 * 2. **The clock** — `checkDue`, on a timer while the app is open. ⚠ What came due while it was
 *    CLOSED is not run by the clock: it is ASKED about on open (`catchUpOnOpen`), and so is what came
 *    due while this computer slept with the app open.
 * 3. **The quality check completing** (`qualityCompleted`, from `schedule.checkQuality`).
 * 4. **A person** — `runNow`, "Run now" in the panel.
 *
 * ## §11.5 — chains
 *
 * A run's own edits are diffed like anybody's and may trigger further rules, to a depth of 3; a rule
 * that would run fourth is NOT run, and the stop is recorded and alerted. A chain that loops back on
 * itself was already refused at save (`findLoop`); the depth limit is for chains no static check sees.
 */

import { useSheetStore, onCommitted } from "../store/sheetStore";
import { useAutomationStore, type CatchUpItem, type PausedRun } from "../state/automationStore";
import { useNotificationsStore } from "../state/notificationsStore";
import { useCommentsStore } from "../state/commentsStore";
import { useSettingsStore } from "../state/settingsStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { conductor } from "./conductor";
import { makeValueReader, type ValueReader } from "../model/formatting";
import { activeBaseline } from "../model/baseline";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import { rowLabel } from "../model/rowLabel";
import { ownerOf } from "../model/owner";
import { coerce, formatCell, validate } from "../model/coerce";
import { findSystemColumn, isDerived, isDerivedColumn } from "../model/column";
import { fromDayIndex } from "../model/dates";
import type { CellValue, Column, RowId, Sheet, SheetId } from "../model";
import { WorkflowRequestSchema } from "../model/workflowRequest";
import {
  enabledRules,
  clockOf,
  interpolate,
  ROW_ACTIONS,
  SHEET_TRIGGERS,
  TIME_TRIGGERS,
  type AutomationAction,
  type AutomationRule,
  type AutomationRun,
  type RunOutcome,
} from "../model/automation";
import { ruleSentence, type SentenceNames } from "../model/automationSentence";
import {
  conditionsMatch,
  dateReachedRows,
  editEvent,
  hasConditions,
  isEmptyEvent,
  LOCAL_CLOCK,
  placeholderValue,
  qualityTriggered,
  recurringOccurrences,
  rowsTriggered,
  workingDayOf,
  type EditEvent,
  type WallClock,
} from "../engine/automation";
import { calendarsFor } from "../engine/bridge";
import { evaluateSheet, formulaError, formulaValue } from "../engine/formula/evaluate";
import type { ScheduleResult } from "../engine/schedule/types";

/** §11.5: "permitted to a depth of 3, after which the chain stops and is reported". */
export const MAX_DEPTH = 3;

/** A gap between clock checks longer than this means the computer slept: what came due is ASKED about. */
const ASLEEP_MS = 10 * 60_000;

const store = () => useSheetStore.getState();

interface Job {
  rule: AutomationRule;
  rows: string[];
  cause: string;
  depth: number;
  /** The rule names that led here, for a chain's report — "your edit → Escalate → Notify". */
  chain: string[];
  through: number | null;
}

/* ───────────────────────────── configuration and state ───────────────────────────── */

let now: () => number = () => Date.now();
let clock: WallClock = LOCAL_CLOCK;
/** While > 0, a run is applying its own edits; the commit listener leaves them to the chain. */
let applying = 0;
let acting: string | null = null;
/** The serial queue: runs never interleave, and `automationIdle()` waits for it. */
let queue: Promise<void> = Promise.resolve();
/** In-session clock per rule — see `sinceFor`. */
const sessionSince = new Map<string, number>();
let lastTick: number | null = null;

/**
 * Who §13.4's history should name for an edit being applied right now — "Automation · <rule>" while a
 * rule is writing, else null (the person). ⚠ An edit a RULE made, attributed to whoever was at the
 * keyboard, is the misattribution §13.4 exists to refuse.
 */
export function automationActor(): string | null {
  return acting;
}

/** The runner's clock — the one rules are activated and run against, so a test can pin it. */
export function automationNow(): number {
  return now();
}

/** Wait until every queued run has finished — for tests, and for an action that reports what ran. */
export async function automationIdle(): Promise<void> {
  // ⚠ Until the queue STOPS growing: a run's edits can queue more work while it is being awaited, and
  // "idle" that returned with work still queued would let a caller read a half-finished chain.
  let seen: Promise<void> | null = null;
  while (seen !== queue) {
    seen = queue;
    await seen;
  }
}

function enqueue(work: () => Promise<void> | void): Promise<void> {
  queue = queue.then(work).catch((e) => console.error("automation failed", e));
  return queue;
}

/* ───────────────────────────── helpers ───────────────────────────── */

const readerFor = (sheet: Sheet, derived: ScheduleResult | null): ValueReader => makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet));

export function sentenceNames(sheet: Sheet): SentenceNames {
  const pool = useResourcePoolStore.getState().pool;
  return {
    column: (id) => sheet.columns.find((c) => c.id === id)?.name,
    report: (id) => sheet.reports?.find((r) => r.id === id)?.name,
    dashboard: (id) => sheet.dashboards?.find((d) => d.id === id)?.name,
    pack: (id) => sheet.packs?.find((p) => p.id === id)?.name,
    resource: (id) => pool.find((r) => r.id === id)?.name,
    sheet: (id) => store().sheets.find((s) => s.id === id)?.name,
  };
}

const actorOf = (rule: Pick<AutomationRule, "name">) => `Automation · ${rule.name}`;
const today = () => fromDayIndex(clock.toLocal(now()).day);
const whenText = (ms: number) => {
  const l = clock.toLocal(ms);
  return `${fromDayIndex(l.day)} ${String(Math.floor(l.minute / 60)).padStart(2, "0")}:${String(l.minute % 60).padStart(2, "0")}`;
};

/** Does the rule act per ROW — and so count against the N-row guard? */
const actsPerRow = (rule: AutomationRule) => rule.actions.some((a) => ROW_ACTIONS.has(a.kind) || a.kind === "alert" || a.kind === "comment");

function record(runs: AutomationRun[]) {
  store().recordAutomationRuns(runs);
}

function runEntry(rule: AutomationRule, outcome: RunOutcome, fields: Partial<AutomationRun> & { cause: string }): AutomationRun {
  return {
    id: newId("automationRun"),
    ruleId: rule.id,
    ruleName: rule.name,
    at: now(),
    outcome,
    depth: 1,
    through: null,
    rows: [],
    changes: [],
    effects: [],
    problems: [],
    ...fields,
  };
}

const cellText = (v: CellValue | undefined, col: Column | undefined): string => {
  if (v === null || v === undefined || v === "") return "";
  if (!col) return Array.isArray(v) ? v.join(", ") : String(v);
  try {
    return formatCell(v, col);
  } catch {
    return String(v);
  }
};

/** What a run touched: every authored cell, the lock and the resources — before → after. */
function touched(before: Sheet, after: Sheet): AutomationRun["changes"] {
  const out: AutomationRun["changes"] = [];
  const cols = new Map(after.columns.map((c) => [c.id as string, c]));
  const prior = new Map(before.rows.map((r) => [r.id as string, r]));
  const pool = useResourcePoolStore.getState().pool;
  const label = (id: string) => rowLabel(after.rows, after.columns, id);
  for (const row of after.rows) {
    const was = prior.get(row.id);
    if (!was || was === row) continue;
    for (const id of new Set([...Object.keys(was.cells), ...Object.keys(row.cells)])) {
      const a = was.cells[id] ?? null;
      const b = row.cells[id] ?? null;
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      out.push({ rowId: row.id, row: label(row.id), column: cols.get(id)?.name ?? id, before: cellText(a, cols.get(id)), after: cellText(b, cols.get(id)) });
    }
  }
  const lockedBefore = new Set(before.lockedRows ?? []);
  const lockedAfter = new Set(after.lockedRows ?? []);
  for (const id of new Set([...lockedBefore, ...lockedAfter])) {
    if (lockedBefore.has(id) !== lockedAfter.has(id)) out.push({ rowId: id, row: label(id), column: "Lock", before: lockedBefore.has(id) ? "locked" : "unlocked", after: lockedAfter.has(id) ? "locked" : "unlocked" });
  }
  const names = (list: { resourceId: string }[] | undefined) => (list ?? []).map((a) => pool.find((r) => r.id === a.resourceId)?.name ?? a.resourceId).join(", ");
  for (const id of new Set([...Object.keys(before.assignments ?? {}), ...Object.keys(after.assignments ?? {})])) {
    if (before.assignments?.[id] !== after.assignments?.[id]) {
      const b = names(before.assignments?.[id]);
      const a = names(after.assignments?.[id]);
      if (a !== b) out.push({ rowId: id, row: label(id), column: "Resources", before: b, after: a });
    }
  }
  return out;
}

/* ───────────────────────────── the actions ───────────────────────────── */

interface Outcome {
  effects: string[];
  problems: string[];
  /** Snapshots and packs — dispatched after the run's edits, because producing is asynchronous. */
  later: (() => Promise<void>)[];
}

/** The value a set-cell action writes to each row: coerced text, or a formula's result. */
function valuesFor(action: Extract<AutomationAction, { kind: "setCell" }>, sheet: Sheet, rows: string[], col: Column, out: Outcome): Map<string, CellValue> {
  const values = new Map<string, CellValue>();
  const label = (id: string) => rowLabel(sheet.rows, sheet.columns, id);
  let texts: Map<string, string>;
  if (action.value.startsWith("=")) {
    // §3.6's formula engine, run with the formula in each target cell; the RESULT is what is written.
    const targets = new Set(rows);
    const trial: Sheet = { ...sheet, rows: sheet.rows.map((r) => (targets.has(r.id) ? { ...r, cells: { ...r.cells, [col.id]: action.value } } : r)) };
    const result = evaluateSheet(trial, store().sheets);
    texts = new Map();
    for (const id of rows) {
      const error = formulaError(result, id, col.id);
      if (error) {
        out.problems.push(`${label(id)}: ${action.value} could not be worked out — ${error}`);
        continue;
      }
      const v = formulaValue(result, id, col.id);
      texts.set(id, v === null ? "" : typeof v === "boolean" ? (v ? "yes" : "no") : String(v));
    }
  } else texts = new Map(rows.map((id) => [id, action.value]));
  for (const [id, text] of texts) {
    // ⚠ The column's OWN coercion and validation — exactly what a person's typing goes through.
    const c = coerce(text, col);
    if (!c.ok) {
      out.problems.push(`${label(id)}: ${col.name} refused “${text}” — ${c.reason}`);
      continue;
    }
    const others = sheet.rows.filter((r) => r.id !== id).map((r) => r.cells[col.id] ?? null);
    const invalid = validate(c.value, col, { others });
    if (invalid) {
      out.problems.push(`${label(id)}: ${invalid}`);
      continue;
    }
    values.set(id, c.value);
  }
  return values;
}

function applyAction(rule: AutomationRule, action: AutomationAction, rows: string[], out: Outcome): void {
  const s = store();
  const sheet = s.sheet;
  const read = readerFor(sheet, s.derived);
  const label = (id: string) => rowLabel(sheet.rows, sheet.columns, id);
  const locked = new Set(sheet.lockedRows ?? []);
  const unlocked = (verb: string) =>
    rows.filter((id) => {
      if (!locked.has(id)) return true;
      out.problems.push(`${label(id)} is locked, so it was not ${verb}`);
      return false;
    });
  const fill = (text: string, rowId: string | null) => interpolate(text, placeholderValue(sheet, read, rowId, { rule: rule.name, today: today() }));

  switch (action.kind) {
    case "alert": {
      const me = useSettingsStore.getState().settings.collab.identity || "";
      for (const rowId of rows.length ? rows : [null]) {
        // ⚠ An ownerless row adds NOBODY, rather than an empty name: with no identity set, "you" IS the
        // empty name (`me`), and the store keeps it — so the two must not share a spelling.
        const owner = action.to.owner && rowId ? ownerOf(sheet, rowId) : null;
        const recipients = [...(owner ? [owner] : []), ...(action.to.me ? [me] : []), ...action.to.people];
        const message = fill(action.message, rowId);
        const filed = useNotificationsStore.getState().recordAutomationAlert({ rowId, ruleId: rule.id, cause: message, recipients, actor: actorOf(rule) }, now());
        const who = [...new Set(filed.map((n) => n.recipient || "you"))];
        out.effects.push(`Alerted ${who.join(", ")}${rowId ? ` about ${label(rowId)}` : ""}: “${message}”`);
      }
      return;
    }
    case "setCell": {
      const col = sheet.columns.find((c) => c.id === action.columnId);
      if (!col) return void out.problems.push("The column this rule sets no longer exists");
      if (isDerivedColumn(col) || isDerived(col.type)) return void out.problems.push(`${col.name} is calculated, so it was not set`);
      const targets = unlocked("changed");
      for (const [rowId, value] of valuesFor(action, sheet, targets, col, out)) s.setCell(rowId as RowId, col.id, value);
      return;
    }
    case "assignOwner": {
      const col = findSystemColumn(sheet.columns, "owner");
      if (!col) return void out.problems.push("This sheet has no Owner column");
      for (const rowId of unlocked("given an owner")) s.setCell(rowId as RowId, col.id, action.owner);
      return;
    }
    case "assignResource": {
      if (!sheet.resourcingEnabled) return void out.problems.push("Resourcing is off for this project, so nothing was assigned");
      const pool = useResourcePoolStore.getState().pool;
      const resource = pool.find((r) => r.id === action.resourceId);
      if (!resource) return void out.problems.push("The resource this rule assigns is no longer in the pool");
      for (const rowId of unlocked("assigned")) {
        // ⚠ Not twice: a rule that fires again on a row it already resourced must not stack a duplicate.
        if ((store().sheet.assignments[rowId] ?? []).some((a) => a.resourceId === action.resourceId)) continue;
        s.assign(rowId as RowId, AssignmentSchema.parse({ id: newId("assignment"), resourceId: action.resourceId, units: action.units }));
      }
      return;
    }
    case "lockRow":
      s.setRowsLocked(rows as RowId[], action.locked);
      return;
    case "comment": {
      const author = actorOf(rule);
      for (const rowId of rows.length ? rows : [null]) {
        useCommentsStore.getState().add({ rowId, parentId: null, author, body: fill(action.body, rowId), at: now(), sheetId: String(sheet.id) });
      }
      out.effects.push(rows.length ? `Commented on ${rows.length === 1 ? label(rows[0]!) : `${rows.length} rows`}` : "Commented on the sheet-level conversation");
      return;
    }
    case "baseline": {
      if (!s.derived) return void out.problems.push("This sheet has no schedule, so there is nothing to baseline");
      const name = fill(action.name, rows[0] ?? null);
      s.takeBaseline(name, new Date(now()).toISOString(), actorOf(rule));
      out.effects.push(`Recorded the baseline “${name}”`);
      return;
    }
    case "snapshot":
      out.later.push(async () => {
        const r = await conductor.dispatch("snapshot.take", { source: action.source, id: action.sourceId });
        const res = (r.ok ? r.result : { error: r.error }) as { name?: string; error?: string };
        if (res.name) out.effects.push(`Took the snapshot “${res.name}”`);
        else out.problems.push(res.error ?? "The snapshot could not be taken");
      });
      return;
    case "producePack":
      out.later.push(async () => {
        const r = await conductor.dispatch("pack.produce", { packId: action.packId });
        const res = (r.ok ? r.result : { error: r.error }) as { name?: string; error?: string };
        if (res.name) out.effects.push(`Produced the pack “${res.name}”`);
        else out.problems.push(res.error ?? "The pack could not be produced");
      });
      return;
    case "copyRow": {
      for (const rowId of rows) {
        const res = s.copyRowToSheet(rowId as RowId, action.targetSheetId as SheetId);
        if ("error" in res) out.problems.push(`${label(rowId)}: ${res.error}`);
        else out.effects.push(`Copied ${label(rowId)} to “${res.targetSheetName}”`);
      }
      return;
    }
    case "moveRow": {
      for (const rowId of unlocked("moved")) {
        const res = s.copyRowToSheet(rowId as RowId, action.targetSheetId as SheetId, { move: true });
        if ("error" in res) out.problems.push(`${label(rowId)}: ${res.error}`);
        else out.effects.push(`Moved ${label(rowId)} to “${res.targetSheetName}”`);
      }
      return;
    }
    case "createLinkedRow": {
      for (const rowId of rows) {
        const res = s.copyRowToSheet(rowId as RowId, action.targetSheetId as SheetId, {
          link: { type: action.linkType, lagDays: action.lagDays },
        });
        if ("error" in res) out.problems.push(`${label(rowId)}: ${res.error}`);
        else out.effects.push(`Created linked row for ${label(rowId)} on “${res.targetSheetName}” (${action.linkType})`);
      }
      return;
    }
    case "requestUpdate": {
      const me = useSettingsStore.getState().settings.collab.identity || "";
      for (const rowId of rows) {
        const owner = action.to.owner ? ownerOf(sheet, rowId) : null;
        const alertRecipients = [...(owner ? [owner] : []), ...(action.to.me ? [me] : []), ...action.to.people];
        const recipients = [...new Set([...(owner ? [owner] : []), ...(action.to.me ? [me || "You"] : []), ...action.to.people].filter(Boolean))];
        const message = fill(action.message, rowId);
        s.addWorkflowRequest(
          WorkflowRequestSchema.parse({
            id: newId("workflowRequest"),
            kind: "update",
            status: "pending",
            ruleId: rule.id,
            ruleName: rule.name,
            rowId,
            rowLabel: label(rowId),
            createdAt: now(),
            resolvedAt: null,
            message,
            recipients,
            columnIds: action.columnIds,
          }),
        );
        useNotificationsStore.getState().recordAutomationAlert(
          { rowId, ruleId: rule.id, cause: message, recipients: alertRecipients, actor: actorOf(rule) },
          now(),
        );
        out.effects.push(`Requested update on ${label(rowId)} from ${recipients.join(", ") || "owner"}`);
      }
      return;
    }
    case "requestApproval": {
      for (const rowId of rows) {
        const message = fill(action.message, rowId);
        s.addWorkflowRequest(
          WorkflowRequestSchema.parse({
            id: newId("workflowRequest"),
            kind: "approval",
            status: "pending",
            ruleId: rule.id,
            ruleName: rule.name,
            rowId,
            rowLabel: label(rowId),
            createdAt: now(),
            resolvedAt: null,
            message,
            recipients: action.approvers,
            columnIds: [],
            mode: action.mode,
            outcomeColumnId: action.outcomeColumnId,
            approvedValue: action.approvedValue,
            rejectedValue: action.rejectedValue,
            lockOnApprove: action.lockOnApprove,
            decisions: [],
          }),
        );
        useNotificationsStore.getState().recordAutomationAlert(
          { rowId, ruleId: rule.id, cause: message, recipients: action.approvers, actor: actorOf(rule) },
          now(),
        );
        out.effects.push(`Requested ${action.mode} approval on ${label(rowId)} from ${action.approvers.join(", ")}`);
      }
      return;
    }
  }
}

/* ───────────────────────────── running ───────────────────────────── */

/**
 * Run one job — or pause it, if it would act on more rows than the person allows at once (§11.1).
 * Returns the edit the run made, for the chain.
 */
async function execute(job: Job, opts: { confirmed?: boolean } = {}): Promise<void> {
  const { rule } = job;
  const limit = useSettingsStore.getState().settings.automation.askAboveRows;
  const sentence = () => ruleSentence(rule, sentenceNames(store().sheet));
  if (!opts.confirmed && actsPerRow(rule) && job.rows.length > limit) {
    const paused: PausedRun = { id: newId("automationRun"), ruleId: rule.id, ruleName: rule.name, rows: job.rows, cause: job.cause, depth: job.depth, chain: job.chain, through: job.through, at: now(), sentence: sentence() };
    useAutomationStore.getState().addPaused(paused);
    record([runEntry(rule, "paused", { cause: job.cause, depth: job.depth, rows: job.rows, through: job.through, problems: [`It would act on ${job.rows.length} rows at once, more than the ${limit} you allow without asking — waiting for you`] })]);
    return;
  }

  const beforeSheet = store().sheet;
  const beforeDerived = store().derived;
  const out: Outcome = { effects: [], problems: [], later: [] };
  applying++;
  acting = actorOf(rule);
  try {
    // ⛔ ONE undo step for the whole run — the owner's ruling, and what a person expects of "undo".
    store().runAsOneStep(() => {
      for (const action of rule.actions) applyAction(rule, action, job.rows, out);
    });
  } finally {
    applying--;
    acting = null;
  }
  const afterSheet = store().sheet;
  const afterDerived = store().derived;
  for (const work of out.later) await work();

  const changes = touched(beforeSheet, afterSheet);
  const didSomething = changes.length > 0 || out.effects.length > 0;
  record([runEntry(rule, !didSomething && out.problems.length ? "failed" : "ran", { cause: job.cause, depth: job.depth, rows: job.rows, through: job.through, changes, effects: out.effects, problems: out.problems })]);

  // §11.5 — the run's own edits are an edit like anybody's, one level deeper.
  const event = editEvent(beforeSheet, afterSheet, beforeDerived, afterDerived);
  if (!isEmptyEvent(event)) await processEvent(event, job.depth + 1, [...job.chain, rule.name]);
}

/** The rules an edit triggers, in the stated order, each judged against the sheet as it then stands. */
async function processEvent(event: EditEvent, depth: number, chain: string[]): Promise<void> {
  const rules = (store().sheet.automations ?? []).filter((r) => !TIME_TRIGGERS.has(r.trigger.kind) && !SHEET_TRIGGERS.has(r.trigger.kind));
  for (const ruleAtStart of rules) {
    const sheet = store().sheet;
    // ⚠ Re-read, and judged ON here and only here: an earlier rule in this pass may have edited it.
    const rule = (sheet.automations ?? []).find((r) => r.id === ruleAtStart.id);
    if (!rule || !rule.enabled) continue;
    const hits = rowsTriggered(rule.trigger, event, sheet).filter((h) => sheet.rows.some((r) => r.id === h.rowId));
    if (hits.length === 0) continue;
    const read = readerFor(sheet, store().derived);
    const rows = hits.filter((h) => conditionsMatch(rule.conditions, h.rowId, read));
    if (rows.length === 0) continue;
    const cause = rows.length === 1 ? rows[0]!.why : `${rows[0]!.why}, and ${rows.length - 1} more`;
    if (depth > MAX_DEPTH) {
      // ⛔ §11.5 — the chain STOPS here, and is reported rather than silently cut.
      const path = [...chain, rule.name].join(" → ");
      record([runEntry(rule, "stopped", { cause, depth, rows: rows.map((r) => r.rowId), problems: [`A chain of rules stopped at depth ${MAX_DEPTH}: ${path}. “${rule.name}” was not run.`] })]);
      useNotificationsStore.getState().recordAutomationAlert({ rowId: rows[0]!.rowId, ruleId: rule.id, cause: `Automation stopped a chain of rules at depth ${MAX_DEPTH}: ${path}. “${rule.name}” did not run.`, recipients: [], actor: "Automation" }, now());
      continue;
    }
    await execute({ rule, rows: rows.map((r) => r.rowId), cause, depth, chain, through: null });
  }
}

/* ───────────────────────────── the four starts ───────────────────────────── */

/** 1 — a committed edit. */
function onEdit(before: Sheet, after: Sheet, derivedBefore: ScheduleResult | null, derivedAfter: ScheduleResult | null): void {
  if (applying > 0) return; // our own writes — the chain handles them
  if (before.id !== after.id) return; // a different document, not an edit
  if (!(after.automations ?? []).some((r) => r.enabled)) return;
  const event = editEvent(before, after, derivedBefore, derivedAfter);
  if (isEmptyEvent(event)) return;
  void enqueue(() => processEvent(event, 1, ["an edit"]));
}

/** The rows a sheet-level trigger acts on: those its conditions name, or none. */
function conditionRows(rule: AutomationRule, sheet: Sheet, derived: ScheduleResult | null): string[] {
  if (!hasConditions(rule.conditions)) return [];
  const read = readerFor(sheet, derived);
  return sheet.rows.filter((r) => conditionsMatch(rule.conditions, r.id, read)).map((r) => r.id);
}

/** A time-based rule's clock: the file's record, or — while the app is open — the last check. */
function sinceFor(rule: AutomationRule, sheet: Sheet): number {
  return Math.max(clockOf(rule, sheet.automationRuns ?? []), sessionSince.get(rule.id) ?? 0);
}

interface Due {
  rule: AutomationRule;
  count: number;
  summary: string;
  lastDue: number;
  rows: string[];
  sheetLevel: boolean;
}

/** What has come due for every enabled time-based rule, up to `at`. */
export function dueRules(at: number, sinceOf: (rule: AutomationRule) => number): Due[] {
  const { sheet, derived } = store();
  const out: Due[] = [];
  const isWorking = workingDayOf(calendarsFor(sheet)[0]!);
  for (const rule of enabledRules(sheet.automations ?? [])) {
    const t = rule.trigger;
    const since = sinceOf(rule);
    if (t.kind === "recurring") {
      const occ = recurringOccurrences(t, since, at, clock, isWorking);
      if (occ.length === 0) continue;
      const rows = conditionRows(rule, sheet, derived);
      // ⚠ A rule with conditions that name no row has nothing to do, but it DID come due — its clock
      // still advances, or the same occurrence would be found again on every check.
      out.push({ rule, count: occ.length, summary: occ.length === 1 ? `came due ${whenText(occ[0]!)}` : `came due ${occ.length} times, last ${whenText(occ[occ.length - 1]!)}`, lastDue: occ[occ.length - 1]!, rows, sheetLevel: !hasConditions(rule.conditions) });
    } else if (t.kind === "dateReached") {
      const read = readerFor(sheet, derived);
      const due = dateReachedRows(t, sheet.rows.map((r) => r.id), read, since, at, clock).filter((d) => conditionsMatch(rule.conditions, d.rowId, read));
      if (due.length === 0) continue;
      const colName = sheet.columns.find((c) => c.id === t.columnId)?.name ?? "the date";
      out.push({ rule, count: due.length, summary: `${due.length} row${due.length === 1 ? "" : "s"} reached ${colName}${t.offsetDays ? ` ${t.offsetDays < 0 ? "minus" : "plus"} ${Math.abs(t.offsetDays)} day${Math.abs(t.offsetDays) === 1 ? "" : "s"}` : ""}`, lastDue: Math.max(...due.map((d) => d.at)), rows: due.map((d) => d.rowId), sheetLevel: false });
    }
  }
  return out;
}

const worthAsking = (d: Due) => d.sheetLevel || d.rows.length > 0;

/**
 * 2 — the clock. Runs what came due since the last check — WITHOUT asking, because the app was open.
 * ⚠ Except after a gap (the computer slept): then it is asked, like a catch-up on open.
 */
export function checkDue(at: number = now()): Promise<void> {
  return enqueue(async () => {
    if (!store().documentOpen) return;
    // ⚠ Not while a scenario is open for editing: a rule acts on the programme, and the rows on
    // screen are a what-if's. Nothing is marked as checked, so the first tick back on the live
    // schedule finds the rule still due and runs it there. ⚠ The tick IS recorded: the app was awake
    // throughout, and a long edit must not read as a sleep that asks the catch-up question.
    if (store().scenarioEdit) {
      lastTick = at;
      return;
    }
    const asleep = lastTick !== null && at - lastTick > ASLEEP_MS;
    lastTick = at;
    const pending = new Set((useAutomationStore.getState().catchUp ?? []).map((c) => c.ruleId));
    const due = dueRules(at, (rule) => sinceFor(rule, store().sheet)).filter((d) => !pending.has(d.rule.id));
    for (const rule of enabledRules(store().sheet.automations ?? [])) if (TIME_TRIGGERS.has(rule.trigger.kind) && !pending.has(rule.id)) sessionSince.set(rule.id, at);
    if (asleep) {
      const ask = due.filter(worthAsking);
      if (ask.length) useAutomationStore.getState().setCatchUp([...(useAutomationStore.getState().catchUp ?? []), ...ask.map((d) => catchUpItem(d, at))]);
      for (const d of due.filter((x) => !worthAsking(x))) record([runEntry(d.rule, "skipped", { cause: `${d.summary} — nothing matched its conditions`, through: at })]);
      return;
    }
    for (const d of due) {
      if (!worthAsking(d)) {
        record([runEntry(d.rule, "skipped", { cause: `${d.summary} — nothing matched its conditions`, through: at })]);
        continue;
      }
      await execute({ rule: d.rule, rows: d.rows, cause: capitalise(d.summary), depth: 1, chain: ["the clock"], through: at });
    }
  });
}

const capitalise = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

function catchUpItem(d: Due, through: number): CatchUpItem {
  return { ruleId: d.rule.id, ruleName: d.rule.name, sentence: ruleSentence(d.rule, sentenceNames(store().sheet)), count: d.count, summary: d.summary, lastDue: d.lastDue, through, rows: d.rows };
}

/**
 * On OPEN: what came due while the app was closed — ASKED, never run (owner's ruling). Returns what
 * it will ask about; nothing runs until `answerCatchUp`.
 */
export function catchUpOnOpen(at: number = now()): CatchUpItem[] {
  sessionSince.clear();
  lastTick = at;
  const due = dueRules(at, (rule) => clockOf(rule, store().sheet.automationRuns ?? []));
  const ask = due.filter(worthAsking).map((d) => catchUpItem(d, at));
  // ⚠ Due but with nothing to act on: recorded as skipped, so the question is not a list of no-ops.
  const quiet = due.filter((d) => !worthAsking(d));
  if (quiet.length) record(quiet.map((d) => runEntry(d.rule, "skipped", { cause: `${capitalise(d.summary)} while this was closed — nothing matched its conditions`, through: at })));
  for (const rule of enabledRules(store().sheet.automations ?? [])) if (TIME_TRIGGERS.has(rule.trigger.kind) && !ask.some((a) => a.ruleId === rule.id)) sessionSince.set(rule.id, at);
  useAutomationStore.getState().setCatchUp(ask);
  return ask;
}

/** The person's answer to the catch-up question: run these, skip the rest. Every one is recorded. */
export function answerCatchUp(run: readonly string[]): Promise<{ ran: string[]; skipped: string[] }> {
  const items = useAutomationStore.getState().catchUp ?? [];
  useAutomationStore.getState().setCatchUp(null);
  const ran: string[] = [];
  const skipped: string[] = [];
  const done = enqueue(async () => {
    for (const item of items) {
      const rule = (store().sheet.automations ?? []).find((r) => r.id === item.ruleId);
      if (!rule) continue;
      sessionSince.set(rule.id, item.through);
      if (run.includes(item.ruleId)) {
        ran.push(rule.name);
        const rows = rule.trigger.kind === "recurring" ? conditionRows(rule, store().sheet, store().derived) : item.rows.filter((id) => store().sheet.rows.some((r) => r.id === id));
        await execute({ rule, rows, cause: `Caught up: ${item.summary} while this was closed`, depth: 1, chain: ["catching up"], through: item.through });
      } else {
        skipped.push(rule.name);
        record([runEntry(rule, "skipped", { cause: `${capitalise(item.summary)} while this was closed — you chose not to run it`, through: item.through, rows: item.rows })]);
      }
    }
  });
  return done.then(() => ({ ran, skipped }));
}

/** 3 — the quality check completed. */
export function qualityCompleted(checks: readonly { ref: string; status: string; rows: readonly string[] }[]): Promise<void> {
  return enqueue(async () => {
    for (const rule of enabledRules(store().sheet.automations ?? [])) {
      if (rule.trigger.kind !== "qualityCheck") continue;
      const hit = qualityTriggered(rule.trigger, checks);
      if (!hit) continue;
      const { sheet, derived } = store();
      const read = readerFor(sheet, derived);
      const rows = rule.trigger.onlyWhenFailing ? hit.rows.filter((id) => conditionsMatch(rule.conditions, id, read)) : conditionRows(rule, sheet, derived);
      await execute({ rule, rows, cause: hit.why, depth: 1, chain: ["the quality check"], through: null });
    }
  });
}

/** 3b — an in-app update request was submitted or an approval request was decided. */
export function workflowEvent(ev: {
  readonly kind: "requestSubmitted" | "approvalDecided";
  readonly rowId: string;
  readonly ruleId?: string;
  readonly outcome?: "approved" | "rejected";
}): Promise<void> {
  return enqueue(async () => {
    for (const rule of enabledRules(store().sheet.automations ?? [])) {
      if (rule.trigger.kind !== ev.kind) continue;
      if (rule.trigger.kind === "requestSubmitted") {
        if (rule.trigger.ruleId && rule.trigger.ruleId !== ev.ruleId) continue;
      } else if (rule.trigger.kind === "approvalDecided") {
        if (rule.trigger.outcome !== "any" && rule.trigger.outcome !== ev.outcome) continue;
      }
      const { sheet, derived } = store();
      if (!sheet.rows.some((r) => String(r.id) === ev.rowId)) continue;
      const read = readerFor(sheet, derived);
      if (!conditionsMatch(rule.conditions, ev.rowId, read)) continue;
      const cause =
        ev.kind === "requestSubmitted"
          ? `Update request submitted for ${rowLabel(sheet.rows, sheet.columns, ev.rowId)}`
          : `Approval ${ev.outcome ?? "decided"} for ${rowLabel(sheet.rows, sheet.columns, ev.rowId)}`;
      await execute({ rule, rows: [ev.rowId], cause, depth: 1, chain: ["workflow request"], through: null });
    }
  });
}

/** 4 — a person pressed "Run now": the rule acts on the rows its conditions name (every row, with none). */
export function runNow(ruleId: string): Promise<{ error?: string; rows?: number }> {
  return new Promise((resolve) => {
    void enqueue(async () => {
      const { sheet, derived } = store();
      const rule = (sheet.automations ?? []).find((r) => r.id === ruleId);
      if (!rule) return resolve({ error: `No rule ${ruleId} on this sheet.` });
      const read = readerFor(sheet, derived);
      const sheetLevel = SHEET_TRIGGERS.has(rule.trigger.kind) || TIME_TRIGGERS.has(rule.trigger.kind);
      const rows = sheetLevel && rule.trigger.kind !== "dateReached" ? conditionRows(rule, sheet, derived) : sheet.rows.filter((r) => conditionsMatch(rule.conditions, r.id, read)).map((r) => r.id);
      await execute({ rule, rows, cause: "Run by hand", depth: 1, chain: ["you"], through: null });
      resolve({ rows: rows.length });
    });
  });
}

/** A paused run, answered. `run: false` records it declined. */
export function answerPaused(pausedId: string, run: boolean): Promise<{ error?: string; ran?: boolean }> {
  const paused = useAutomationStore.getState().paused.find((p) => p.id === pausedId);
  if (!paused) return Promise.resolve({ error: `Nothing is waiting with id ${pausedId}.` });
  useAutomationStore.getState().removePaused(pausedId);
  return enqueue(async () => {
    const rule = (store().sheet.automations ?? []).find((r) => r.id === paused.ruleId);
    if (!rule) return;
    if (!run) {
      record([runEntry(rule, "declined", { cause: paused.cause, depth: paused.depth, rows: paused.rows, through: paused.through, problems: ["You chose not to run it"] })]);
      return;
    }
    const rows = paused.rows.filter((id) => store().sheet.rows.some((r) => r.id === id));
    await execute({ rule, rows, cause: paused.cause, depth: paused.depth, chain: paused.chain, through: paused.through }, { confirmed: true });
  }).then(() => ({ ran: run }));
}

/* ───────────────────────────── start ───────────────────────────── */

export interface AutomationOptions {
  now?: () => number;
  clock?: WallClock;
  /** Milliseconds between clock checks; 0 for none (tests drive `checkDue` themselves). */
  tickMs?: number;
}

/**
 * Start listening. Returns a teardown. ⚠ Started by the app shell beside the history recorder — a
 * runner nothing starts is the shape this product keeps finding.
 */
export function startAutomation(options: AutomationOptions = {}): () => void {
  now = options.now ?? (() => Date.now());
  clock = options.clock ?? LOCAL_CLOCK;
  sessionSince.clear();
  lastTick = null;
  const stopEdits = onCommitted(onEdit);
  // On open — a document arriving, whether from a file, the demo or New.
  const stopOpen = useSheetStore.subscribe((state, prev) => {
    if (!state.documentOpen) return;
    if (prev.documentOpen && state.sheet.id === prev.sheet.id) return;
    useAutomationStore.getState().clear();
    catchUpOnOpen();
  });
  if (store().documentOpen) catchUpOnOpen();
  const tickMs = options.tickMs ?? 60_000;
  const timer = tickMs > 0 ? setInterval(() => void checkDue(), tickMs) : null;
  return () => {
    stopEdits();
    stopOpen();
    if (timer) clearInterval(timer);
  };
}
