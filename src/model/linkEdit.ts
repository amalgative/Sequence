/**
 * Adding and removing ONE dependency — the rule behind the Gantt's link drag, its bar menu's
 * *Link to…* and *Unlink*, and the `row.link` / `row.unlink` actions an agent or the palette calls.
 *
 * ⚠⚠ **One rule, every door.** The refusals (a row on itself, a summary, a link that already
 * exists, a loop) lived inside `Gantt.tsx` as the drag's `refusalFor`, where nothing else could
 * reach them. A second door that re-wrote them would be free to disagree about what is refused —
 * so they live here and the drag asks this module too.
 *
 * Pure: a sheet in, a cell write (or a sentence saying why not) out. The predecessors cell holds
 * links ENCODED (`<rowId>:<type>:<lag>`, `./predecessorCell.ts`), so a write is the whole cell's
 * new list — the links it already had, plus or minus one.
 */

import type { Sheet } from "./sheet";
import type { RelationshipType } from "./sheet";
import { findSystemColumn } from "./column";
import { isHammockRow } from "./hammockCell";
import { encodeLink, readLinks } from "./predecessorCell";
import type { Link } from "../engine/schedule/types";

/** One end of a dependency as the bar menu lists it. */
export interface LinkEnd {
  /** The OTHER row — the predecessor when listing predecessors, the successor otherwise. */
  rowId: string;
  type: RelationshipType;
  lagDays: number;
  /** The lag counts calendar days (`+3ed`), not working days. */
  lagElapsed?: boolean;
}

/** Why a summary takes no logic — one wording for the drag, the menu and the action. */
export const SUMMARY_LINK_REFUSAL = "Summaries derive their dates — link the task that actually finishes";
/** Why a hammock cannot drive another row (§4.11: "driven, never driving"). */
export const HAMMOCK_DRIVING_REFUSAL = "A hammock is driven by its endpoints and cannot be a predecessor";
/** Why a hammock takes no predecessor links (§4.11). */
export const HAMMOCK_TARGET_REFUSAL = "A hammock's dates come from its endpoints, not from predecessor links";

/** The rows that are some row's parent — a summary, in §1.3's emergent sense. */
function parentIds(sheet: Sheet): Set<string> {
  return new Set<string>(sheet.rows.map((r) => r.parentId).filter((p): p is NonNullable<typeof p> => Boolean(p)) as string[]);
}

/**
 * Why `fromId → toId` would be refused, or null when it is fine.
 *
 * Refusing at the point of asking beats accepting and reporting a cycle afterwards: the engine
 * would stop scheduling entirely (§4.4) and the person would have to work out which of the links
 * they just drew was the bad one.
 */
export function linkRefusal(sheet: Sheet, fromId: string, toId: string): string | null {
  if (fromId === toId) return "A row cannot depend on itself";
  const parents = parentIds(sheet);
  if (parents.has(fromId) || parents.has(toId)) return SUMMARY_LINK_REFUSAL;
  if (isHammockRow(sheet, fromId)) return HAMMOCK_DRIVING_REFUSAL;
  if (isHammockRow(sheet, toId)) return HAMMOCK_TARGET_REFUSAL;
  const predCol = findSystemColumn(sheet.columns, "predecessors");
  if (!predCol) return null;
  const preds = new Map(sheet.rows.map((r) => [r.id as string, readLinks(r.cells[predCol.id]).map((l) => l.from)]));
  if ((preds.get(toId) ?? []).includes(fromId)) return "That link already exists";
  // Walk back from `fromId`: if `toId` is already upstream, closing this link would make a loop.
  const seen = new Set<string>();
  const stack = [fromId];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === toId) return "That would make a circular reference";
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(preds.get(id) ?? []));
  }
  return null;
}

/** A row's links both ways — what *Unlink* lists. Sheet order, so the list reads top to bottom. */
export function linksOf(sheet: Sheet, rowId: string): { predecessors: LinkEnd[]; successors: LinkEnd[] } {
  const predCol = findSystemColumn(sheet.columns, "predecessors");
  if (!predCol) return { predecessors: [], successors: [] };
  const row = sheet.rows.find((r) => r.id === rowId);
  const end = (rowId: string, l: Link): LinkEnd => ({ rowId, type: l.type, lagDays: l.lagDays, ...(l.lagElapsed ? { lagElapsed: true } : {}) });
  const predecessors = readLinks(row?.cells[predCol.id]).map((l) => end(l.from, l));
  const successors: LinkEnd[] = [];
  for (const r of sheet.rows) {
    for (const l of readLinks(r.cells[predCol.id])) {
      if (l.from === rowId) successors.push(end(r.id as string, l));
    }
  }
  return { predecessors, successors };
}

/** A predecessors-cell write, as `setCell` takes it. */
export interface LinkWrite {
  rowId: string;
  columnId: string;
  value: string[];
}

/** Why a sheet with no Predecessors column has no links — one wording for every link verb. */
export const NO_SCHEDULE = "This sheet has no schedule, so it has no links.";

/** The write that adds `from → to`, or why it cannot be added. */
export function addLinkWrite(
  sheet: Sheet,
  from: string,
  to: string,
  type: RelationshipType = "FS",
  lagDays = 0,
): LinkWrite | { error: string } {
  const predCol = findSystemColumn(sheet.columns, "predecessors");
  if (!predCol) return { error: NO_SCHEDULE };
  for (const id of [from, to]) if (!sheet.rows.some((r) => r.id === id)) return { error: `There is no row ${id} on this sheet.` };
  const refusal = linkRefusal(sheet, from, to);
  if (refusal) return { error: `${refusal}.` };
  const target = sheet.rows.find((r) => r.id === to)!;
  return {
    rowId: to,
    columnId: predCol.id,
    value: [...readLinks(target.cells[predCol.id]).map(encodeLink), encodeLink({ from, type, lagDays })],
  };
}

/** The write that removes `from → to` (every link between the two, whatever its type), or why not. */
export function removeLinkWrite(sheet: Sheet, from: string, to: string): LinkWrite | { error: string } {
  const predCol = findSystemColumn(sheet.columns, "predecessors");
  if (!predCol) return { error: NO_SCHEDULE };
  const target = sheet.rows.find((r) => r.id === to);
  if (!target) return { error: `There is no row ${to} on this sheet.` };
  const links = readLinks(target.cells[predCol.id]);
  const kept = links.filter((l) => l.from !== from);
  if (kept.length === links.length) return { error: "Those two rows are not linked." };
  return { rowId: to, columnId: predCol.id, value: kept.map(encodeLink) };
}
