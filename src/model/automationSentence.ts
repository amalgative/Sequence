import type { AutomationAction, AutomationConditions, AutomationRule, AutomationTrigger } from "./automation";
import { WEEKDAY_NAMES } from "./dates";

/**
 * §11.1 — a rule **reads back as a sentence**: *"When Status changes to Delayed, if Total Float is
 * less than 5 days, alert the project manager and set Priority to High."*
 *
 * ⚠⚠ **The sentence is rendered from the RULE, never stored beside it.** A stored description is a
 * second copy that drifts the first time somebody edits a condition, and then the editor shows one
 * rule and runs another. Rendering it is what lets a person check the rule they SAVED.
 *
 * ⚠ Pure and name-resolving only: every id is looked up through `SentenceNames`, and an id nothing
 * answers for is shown as missing ("a column that no longer exists") rather than as an id, because a
 * rule pointing at a deleted column is exactly the one a person needs to notice.
 */

export interface SentenceNames {
  column: (id: string) => string | undefined;
  report?: (id: string) => string | undefined;
  dashboard?: (id: string) => string | undefined;
  pack?: (id: string) => string | undefined;
  resource?: (id: string) => string | undefined;
  check?: (ref: string) => string | undefined;
  sheet?: (id: string) => string | undefined;
}

const GONE = "a column that no longer exists";
const col = (names: SentenceNames, id: string) => names.column(id) ?? GONE;
const quote = (s: string) => `“${s}”`;
const shown = (v: unknown): string => (v === null || v === undefined || v === "" ? "empty" : Array.isArray(v) ? v.join(", ") : String(v));

/** "a, b and c". */
export function joinAnd(parts: readonly string[], word = "and"): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} ${word} ${parts[parts.length - 1]}`;
}

const ORDINAL = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
};

const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

export function triggerPhrase(t: AutomationTrigger, names: SentenceNames): string {
  switch (t.kind) {
    case "rowAdded":
      return "When a row is added";
    case "rowChanged":
      return t.columnIds.length ? `When ${joinAnd(t.columnIds.map((id) => col(names, id)), "or")} changes on a row` : "When a row changes";
    case "valueChanged": {
      const c = col(names, t.columnId);
      const from = t.from !== null ? ` from ${t.from === "" ? "empty" : t.from}` : "";
      const to = t.to !== null ? ` to ${t.to === "" ? "empty" : t.to}` : "";
      return `When ${c} changes${from}${to}`;
    }
    case "dateReached": {
      const c = col(names, t.columnId);
      const n = Math.abs(t.offsetDays);
      const days = `${n} day${n === 1 ? "" : "s"}`;
      const when = t.offsetDays === 0 ? `When a row's ${c} is reached` : t.offsetDays < 0 ? `${days} before a row's ${c}` : `${days} after a row's ${c}`;
      return `${when}, at ${t.time}`;
    }
    case "recurring": {
      const working = t.workingDaysOnly;
      if (t.every === "day") return `Every ${working ? "working " : ""}day at ${t.time}`;
      const moved = working ? " (the next working day, if that is not one)" : "";
      if (t.every === "week") return `Every ${capital(WEEKDAY_NAMES[t.weekday] ?? "monday")} at ${t.time}${moved}`;
      return `On the ${ORDINAL(t.dayOfMonth)} of every month at ${t.time}${t.dayOfMonth > 28 ? " (or its last day)" : ""}${moved}`;
    }
    case "qualityCheck": {
      const which = t.check === null ? "any check" : `check ${t.check}${names.check?.(t.check) ? ` (${names.check(t.check)})` : ""}`;
      return t.onlyWhenFailing ? `When the quality check runs and ${which} fails` : t.check === null ? "When the quality check runs" : `When the quality check runs ${which}`;
    }
    case "datesMoved":
      return `When a row's ${t.measure === "either" ? "start or finish" : t.measure} moves by more than ${t.days} day${t.days === 1 ? "" : "s"}`;
    case "requestSubmitted":
      return t.ruleId ? `When an update request from rule ${t.ruleId} is submitted` : "When an update request is submitted";
    case "approvalDecided":
      return t.outcome === "any" ? "When an approval request is decided" : `When an approval request is ${t.outcome}`;
  }
}

const OP: Record<string, (v: unknown) => string> = {
  equals: (v) => `is ${shown(v)}`,
  notEquals: (v) => `is not ${shown(v)}`,
  contains: (v) => `contains ${shown(v)}`,
  notContains: (v) => `does not contain ${shown(v)}`,
  isEmpty: () => "is empty",
  isNotEmpty: () => "is not empty",
  greaterThan: (v) => `is more than ${shown(v)}`,
  lessThan: (v) => `is less than ${shown(v)}`,
  between: (v) => (Array.isArray(v) ? `is between ${shown(v[0])} and ${shown(v[1])}` : `is between ${shown(v)}`),
};

/** "if Total float is less than 5 and Critical is true" — or "" when there are no conditions. */
export function conditionsPhrase(c: AutomationConditions, names: SentenceNames): string {
  const groups = c.groups.filter((g) => g.conditions.length > 0);
  if (groups.length === 0) return "";
  const group = (g: (typeof groups)[number]) => joinAnd(g.conditions.map((x) => `${col(names, x.columnId)} ${(OP[x.op] ?? ((v: unknown) => `${x.op} ${shown(v)}`))(x.value)}`), g.combinator);
  if (groups.length === 1) return `if ${group(groups[0]!)}`;
  // ⚠ Brackets only when there is more than one group — they are the grouping, and one group has none.
  return `if ${joinAnd(groups.map((g) => (g.conditions.length > 1 ? `(${group(g)})` : group(g))), c.combinator)}`;
}

export function actionPhrase(a: AutomationAction, names: SentenceNames): string {
  switch (a.kind) {
    case "alert": {
      const who = [...(a.to.owner ? ["the row's owner"] : []), ...(a.to.me ? ["you"] : []), ...a.to.people];
      return `alert ${who.length ? joinAnd(who) : "nobody"}: ${quote(a.message)}`;
    }
    case "setCell":
      return a.value.startsWith("=") ? `set ${col(names, a.columnId)} to the result of ${a.value}` : `set ${col(names, a.columnId)} to ${a.value === "" ? "empty" : a.value}`;
    case "assignOwner":
      return `make ${a.owner} the owner`;
    case "assignResource":
      return `assign ${names.resource?.(a.resourceId) ?? "a resource that is not in the pool"} at ${a.units}%`;
    case "lockRow":
      return a.locked ? "lock the row" : "unlock the row";
    case "comment":
      return `post the comment ${quote(a.body)}`;
    case "baseline":
      return `record a baseline named ${quote(a.name)}`;
    case "snapshot": {
      const name = a.source === "report" ? names.report?.(a.sourceId) : names.dashboard?.(a.sourceId);
      return `take a snapshot of the ${a.source} ${name ? quote(name) : "that no longer exists"}`;
    }
    case "producePack": {
      const name = names.pack?.(a.packId);
      return `produce the pack ${name ? quote(name) : "that no longer exists"}`;
    }
    case "moveRow": {
      const target = names.sheet?.(a.targetSheetId);
      return `move the row to ${target ? quote(target) : "a sheet that no longer exists"}`;
    }
    case "copyRow": {
      const target = names.sheet?.(a.targetSheetId);
      return `copy the row to ${target ? quote(target) : "a sheet that no longer exists"}`;
    }
    case "createLinkedRow": {
      const target = names.sheet?.(a.targetSheetId);
      const lag = a.lagDays === 0 ? "" : a.lagDays > 0 ? `+${a.lagDays}d` : `${a.lagDays}d`;
      return `create a linked row on ${target ? quote(target) : "a sheet that no longer exists"} (${a.linkType}${lag})`;
    }
    case "requestUpdate": {
      const who = [...(a.to.owner ? ["the row's owner"] : []), ...(a.to.me ? ["you"] : []), ...a.to.people];
      const cols = a.columnIds.length ? ` on ${joinAnd(a.columnIds.map((id) => col(names, id)))}` : "";
      return `request an update${cols} from ${who.length ? joinAnd(who) : "nobody"}: ${quote(a.message)}`;
    }
    case "requestApproval": {
      const extras: string[] = [];
      if (a.outcomeColumnId) extras.push(`writing to ${col(names, a.outcomeColumnId)}`);
      if (a.lockOnApprove) extras.push("locking the row on approval");
      const tail = extras.length ? ` (${extras.join(" and ")})` : "";
      return `request ${a.mode} approval from ${joinAnd(a.approvers)}${tail}: ${quote(a.message)}`;
    }
  }
}

/** The whole rule, as one sentence. */
export function ruleSentence(rule: Pick<AutomationRule, "trigger" | "conditions" | "actions">, names: SentenceNames): string {
  const when = triggerPhrase(rule.trigger, names);
  const cond = conditionsPhrase(rule.conditions, names);
  const actions = rule.actions.length ? joinAnd(rule.actions.map((a) => actionPhrase(a, names))) : "do nothing yet";
  return `${when}, ${cond ? `${cond}, ` : ""}${actions}.`;
}
