/**
 * *Link selected* and *Unlink selected* — the several-row link verbs (2026-10-07).
 *
 * **Link selected** chains the selected tasks finish-to-start (or the type asked for) in the order
 * they are SHOWN: A → B → C. **Unlink selected** removes every link BETWEEN the selected tasks, in
 * either direction, and leaves their links to tasks outside the selection alone.
 *
 * ⚠⚠ **The order is the caller's, and it must be the DISPLAY order.** The rows arrive already in
 * the order the grid shows them (`store/displayOrder.ts`); the order they were clicked in means
 * nothing here, which is what a person expects from a desktop scheduler's Link Tasks and what the selection
 * model itself returns (`store/rowSelection.ts` — "in display order").
 *
 * The rules, decided here and nowhere else:
 * - **Summaries are left out of the chain**, with the reason said. The engine ignores logic on a
 *   summary (its dates are its children's — `linkEdit.ts`'s `SUMMARY_LINK_REFUSAL`), so a link to
 *   one would be written and do nothing. A range that spans a phase and its tasks chains the tasks.
 * - **A pair already linked — any type, any lag — is skipped and counted**, never duplicated.
 * - **A link that would close a loop refuses the WHOLE chain**, naming the pair. Half a chain is a
 *   worse surprise than none, and the engine would stop scheduling altogether on a loop.
 * - **A locked successor is skipped and named**: the link would be a write to the locked row.
 * - **Unlink includes summaries**: removing a link that does nothing is still removing it.
 *
 * Pure: a sheet and row ids in, the cell writes (one per successor row, so one `setCells` and one
 * undo step) and the sentence out — or a refusal in words.
 */

import type { RelationshipType, Sheet } from "./sheet";
import { findSystemColumn } from "./column";
import { isHammockRow } from "./hammockCell";
import { decodeLink, encodeLink } from "./predecessorCell";
import { NO_SCHEDULE } from "./linkEdit";

export interface LinkPair {
  from: string;
  to: string;
}

/** A predecessors-cell write, as `setCells` takes it. */
export interface ChainWrite {
  rowId: string;
  columnId: string;
  value: string[];
}

export interface LinkChainPlan {
  writes: ChainWrite[];
  /** The tasks chained, in order — the selection without its summaries. */
  tasks: string[];
  /** The links added, in chain order. */
  linked: LinkPair[];
  /** Neighbouring pairs that were already linked (any type) and were left as they are. */
  alreadyLinked: LinkPair[];
  /** Selected summaries, left out of the chain. */
  summaries: string[];
  /** Pairs skipped because the successor is locked. */
  locked: LinkPair[];
  /** The one sentence the notice shows. */
  text: string;
}

export interface UnlinkPlan {
  writes: ChainWrite[];
  /** The links removed. */
  unlinked: LinkPair[];
  /** Links between selected rows that were kept because the successor is locked. */
  locked: LinkPair[];
  text: string;
}

/** A row's name as the grid shows it (the first column), or its row number when it has none. */
export function rowLabel(sheet: Sheet): (rowId: string) => string {
  const nameCol = sheet.columns[0]?.id ?? "";
  return (rowId) => {
    const i = sheet.rows.findIndex((r) => r.id === rowId);
    const v = i < 0 ? "" : sheet.rows[i].cells[nameCol];
    const text = v === undefined || v === null ? "" : String(v).trim();
    return text || `row ${i + 1}`;
  };
}

/** The raw entries of a predecessors cell, kept as written — an entry this code cannot read is not ours to drop. */
const rawLinks = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const fromOf = (raw: string): string | null => decodeLink(raw)?.from ?? null;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The rows that are some row's parent — a summary. */
function summaryIds(sheet: Sheet): Set<string> {
  const out = new Set<string>();
  for (const r of sheet.rows) if (r.parentId) out.add(r.parentId as string);
  return out;
}

/** Keep only ids this sheet holds, once each, in the order given. */
function known(sheet: Sheet, rowIds: readonly string[]): string[] {
  const have = new Set(sheet.rows.map((r) => r.id as string));
  const out = new Set<string>();
  for (const id of rowIds) if (have.has(id)) out.add(id);
  return [...out];
}

/** Why Link selected would refuse before looking at a single link — the menus grey by this. */
export function linkSelectionWhy(sheet: Sheet, rowIds: readonly string[]): string | null {
  if (!findSystemColumn(sheet.columns, "predecessors")) return NO_SCHEDULE;
  const ids = known(sheet, rowIds);
  const summaries = summaryIds(sheet);
  const tasks = ids.filter((id) => !summaries.has(id) && !isHammockRow(sheet, id));
  if (tasks.length >= 2) return null;
  const hadHammock = ids.some((id) => !summaries.has(id) && isHammockRow(sheet, id));
  if (hadHammock) {
    return "Select two or more tasks to link. Summaries and hammocks take no links — their dates are derived.";
  }
  return tasks.length < ids.length
    ? "Select two or more tasks to link. A summary takes no links — its dates come from its tasks."
    : "Select two or more tasks to link.";
}

/** Why Unlink selected would refuse — the menus grey by this, the action refuses with it. */
export function unlinkSelectionWhy(sheet: Sheet, rowIds: readonly string[]): string | null {
  const predCol = findSystemColumn(sheet.columns, "predecessors");
  if (!predCol) return NO_SCHEDULE;
  const ids = known(sheet, rowIds);
  if (ids.length < 2) return "Select two or more tasks to remove the links between them.";
  const set = new Set(ids);
  for (const r of sheet.rows) {
    if (!set.has(r.id as string)) continue;
    for (const raw of rawLinks(r.cells[predCol.id])) {
      const from = fromOf(raw);
      if (from !== null && from !== r.id && set.has(from)) return null;
    }
  }
  return "The selected tasks are not linked to each other. Links to other tasks are left alone.";
}

/** Whether `start` reaches `target` walking BACK through predecessors. */
function upstream(preds: Map<string, string[]>, start: string, target: string): boolean {
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const p of preds.get(id) ?? []) stack.push(p);
  }
  return false;
}

/** Whether the predecessor graph holds a loop anywhere — one pass, the fast path for a long chain. */
function hasLoop(preds: Map<string, string[]>): boolean {
  const state = new Map<string, 1 | 2>(); // 1 on the path, 2 finished
  for (const root of preds.keys()) {
    if (state.has(root)) continue;
    const stack: [string, number][] = [[root, 0]];
    state.set(root, 1);
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const next = (preds.get(top[0]) ?? [])[top[1]++];
      if (next === undefined) {
        state.set(top[0], 2);
        stack.pop();
        continue;
      }
      const s = state.get(next);
      if (s === 1) return true;
      if (s === undefined) {
        state.set(next, 1);
        stack.push([next, 0]);
      }
    }
  }
  return false;
}

/**
 * The plan for *Link selected*: `rowIds` in display order, chained `type` with `lagDays`.
 */
export function planLinkChain(
  sheet: Sheet,
  rowIds: readonly string[],
  type: RelationshipType = "FS",
  lagDays = 0,
): LinkChainPlan | { error: string } {
  const why = linkSelectionWhy(sheet, rowIds);
  if (why) return { error: why };
  const predCol = findSystemColumn(sheet.columns, "predecessors")!;
  const name = rowLabel(sheet);
  const ids = known(sheet, rowIds);
  const parents = summaryIds(sheet);
  const hammocks = new Set(ids.filter((id) => !parents.has(id) && isHammockRow(sheet, id)));
  const tasks = ids.filter((id) => !parents.has(id) && !hammocks.has(id));
  const summaries = ids.filter((id) => parents.has(id));
  const lockedRows = new Set<string>((sheet.lockedRows ?? []) as string[]);

  const preds = new Map<string, string[]>();
  for (const r of sheet.rows) {
    preds.set(
      r.id as string,
      rawLinks(r.cells[predCol.id])
        .map(fromOf)
        .filter((f): f is string => f !== null),
    );
  }

  const linked: LinkPair[] = [];
  const alreadyLinked: LinkPair[] = [];
  const locked: LinkPair[] = [];
  for (let i = 1; i < tasks.length; i++) {
    const pair = { from: tasks[i - 1]!, to: tasks[i]! };
    if ((preds.get(pair.to) ?? []).includes(pair.from)) alreadyLinked.push(pair);
    else if (lockedRows.has(pair.to)) locked.push(pair);
    else linked.push(pair);
  }

  // A loop: the whole chain added at once, checked in one pass; only when that finds one is the
  // chain walked pair by pair to NAME the link that closes it.
  const withChain = new Map(preds);
  for (const p of linked) withChain.set(p.to, [...(withChain.get(p.to) ?? []), p.from]);
  if (hasLoop(withChain)) {
    const growing = new Map(preds);
    for (const p of linked) {
      if (upstream(growing, p.from, p.to)) {
        return {
          error: `Nothing was linked: ${name(p.from)} → ${name(p.to)} would make a loop, because ${name(p.to)} already leads to ${name(p.from)}.`,
        };
      }
      growing.set(p.to, [...(growing.get(p.to) ?? []), p.from]);
    }
    // Every loop is one the sheet already had — not this chain's to refuse.
  }

  const summaryNote = summaries.length
    ? ` ${summaries.length === 1 ? `${name(summaries[0]!)} is a summary and was` : `${summaries.length} summaries were`} left out — a summary's dates come from its tasks.`
    : "";
  const lockedNames = locked.map((p) => name(p.to)).join(", ");
  const lockedIs = locked.length === 1 ? "is" : "are";
  const lockedNote = locked.length ? ` Skipped ${lockedNames} — ${locked.length === 1 ? "it is" : "they are"} locked.` : "";

  if (linked.length === 0) {
    const reason = !locked.length
      ? "every pair of the selected tasks is already linked."
      : alreadyLinked.length
        ? `${plural(alreadyLinked.length, "pair")} ${alreadyLinked.length === 1 ? "was" : "were"} already linked, and ${lockedNames} ${lockedIs} locked.`
        : `${lockedNames} ${lockedIs} locked.`;
    return { error: `Nothing was linked: ${reason}` };
  }

  const byId = new Map(sheet.rows.map((r) => [r.id as string, r]));
  const writes: ChainWrite[] = linked.map((p) => ({
    rowId: p.to,
    columnId: predCol.id,
    value: [...rawLinks(byId.get(p.to)!.cells[predCol.id]), encodeLink({ from: p.from, type, lagDays })],
  }));
  const already = alreadyLinked.length
    ? `; ${plural(alreadyLinked.length, "pair")} ${alreadyLinked.length === 1 ? "was" : "were"} already linked`
    : "";
  const text = `Linked ${tasks.length} tasks in a chain (${plural(linked.length, "link")})${already}.${summaryNote}${lockedNote}`;
  return { writes, tasks, linked, alreadyLinked, summaries, locked, text };
}

/** The plan for *Unlink selected*: every link whose two ends are both in `rowIds`. */
export function planUnlinkAmong(sheet: Sheet, rowIds: readonly string[]): UnlinkPlan | { error: string } {
  const why = unlinkSelectionWhy(sheet, rowIds);
  if (why) return { error: why };
  const predCol = findSystemColumn(sheet.columns, "predecessors")!;
  const name = rowLabel(sheet);
  const ids = known(sheet, rowIds);
  const set = new Set(ids);
  const lockedRows = new Set<string>((sheet.lockedRows ?? []) as string[]);

  const byId = new Map(sheet.rows.map((r) => [r.id as string, r]));
  const writes: ChainWrite[] = [];
  const unlinked: LinkPair[] = [];
  const locked: LinkPair[] = [];
  for (const id of ids) {
    const row = byId.get(id)!;
    const raw = rawLinks(row.cells[predCol.id]);
    const between = (s: string) => {
      const from = fromOf(s);
      return from !== null && from !== id && set.has(from);
    };
    const gone = raw.filter(between).map((s) => ({ from: fromOf(s)!, to: id }));
    if (!gone.length) continue;
    if (lockedRows.has(id)) {
      locked.push(...gone);
      continue;
    }
    unlinked.push(...gone);
    writes.push({ rowId: id, columnId: predCol.id, value: raw.filter((s) => !between(s)) });
  }

  const lockedNames = [...new Set(locked.map((p) => p.to))].map(name);
  const lockedNote = lockedNames.length
    ? ` Kept the links into ${lockedNames.join(", ")} — ${lockedNames.length === 1 ? "it is" : "they are"} locked.`
    : "";
  if (!unlinked.length) return { error: `Nothing was unlinked: ${lockedNames.join(", ")} ${lockedNames.length === 1 ? "is" : "are"} locked.` };
  const text = `Removed ${plural(unlinked.length, "link")} between the ${ids.length} selected tasks. Links to other tasks are left alone.${lockedNote}`;
  return { writes, unlinked, locked, text };
}
