/**
 * Where a new column lands, which columns may be hidden, and what is hidden now —
 * the rules behind the column header's right-click menu, the "+" after the last
 * header, the toolbar's Insert column button and `column.insert` /
 * `view.columnVisible` for an agent.
 *
 * ⚠ ONE copy of each rule, and every door asks it. The menu greys an item with
 * the same sentence the action refuses with, so a person and an agent are told
 * the same thing for the same reason.
 *
 * ⚠ Positions are in the FULL column list, hidden columns included — that is what
 * the store stores. "Left of Duration" with a hidden column before Duration puts
 * the new column between the two: on screen it is immediately left of Duration,
 * which is what was asked for.
 */

import type { Column } from "./column";

/**
 * ⚠⚠ The first column IS each row's name, by position (`rowLabel.ts` states the
 * convention once). A column put before it would silently become the name of
 * every row, and a hidden one would leave every sentence naming rows by id.
 */
export const nameColumnRefusal = (columnName: string, doing: "insertLeft" | "hide"): string =>
  doing === "insertLeft"
    ? `"${columnName}" is the first column and holds each row's name, so a new column cannot go to its left.`
    : `"${columnName}" is the first column and holds each row's name, so it cannot be hidden.`;

export const LAST_VISIBLE_REFUSAL = "That is the last visible column — hiding it would leave an empty grid.";

/**
 * Resolve "place it after X" or "place it before X" to the one thing the store
 * takes: the id to insert AFTER, or null for the end.
 */
export function resolveInsertAfter(
  columns: readonly Column[],
  at: { after?: string; before?: string },
): { after: string | null } | { error: string } {
  if (at.after !== undefined && at.before !== undefined) {
    return { error: "Name a column to place it after or one to place it before, not both." };
  }
  if (at.before !== undefined) {
    const i = columns.findIndex((c) => c.id === at.before);
    if (i < 0) return { error: `No column "${at.before}" on this sheet.` };
    if (i === 0) return { error: nameColumnRefusal(columns[0].name, "insertLeft") };
    return { after: columns[i - 1].id };
  }
  if (at.after !== undefined) {
    // ⚠ Refused rather than quietly put at the end: a caller naming a column that
    // is not there meant somewhere specific, and "last" is not it.
    if (!columns.some((c) => c.id === at.after)) return { error: `No column "${at.after}" on this sheet.` };
    return { after: at.after };
  }
  return { after: null };
}

/**
 * The column list with `column` inserted after column `after`, or at the end when `after` is null or
 * not on the sheet — the one placement every door that ADDS a column uses (`addColumn`, and Adopt
 * bringing a scenario's new columns across, `adoptedColumns` in `model/scenario.ts`).
 *
 * ⚠ Never at index 0 — §2.1's first column is the row's own name, so there is no "before the first".
 * ⚠ Returns a new array; the list passed in is not touched.
 */
export function insertColumnAfter<C extends { id: string }>(columns: readonly C[], column: C, after: string | null | undefined): C[] {
  const at = after ? columns.findIndex((c) => c.id === after) : -1;
  const out = [...columns];
  if (at >= 0) out.splice(at + 1, 0, column);
  else out.push(column);
  return out;
}

/**
 * The freeze count once a column has been inserted.
 *
 * ⚠⚠ **A column inserted INSIDE the frozen block is frozen with it, and the block
 * grows by one.** The freeze is a count of leading columns (§2.2), so leaving the
 * count alone would push the last frozen column out into the scrolling part — the
 * column you froze to keep in view would start scrolling away because you added a
 * different one. Inserting right of the LAST frozen column (or anywhere after it)
 * leaves the count alone: that column lands in the scrolling part.
 *
 * `columns` is the list AFTER the insert; `newId` is the column just added.
 */
export function frozenCountAfterInsert(columns: readonly Column[], frozenCount: number, newId: string): number {
  const visible = columns.filter((c) => !c.hidden);
  const at = visible.findIndex((c) => c.id === newId);
  if (at < 0) return frozenCount;
  // The count the grid actually draws before the insert — `Grid.tsx` clamps it the same way.
  const effective = Math.min(frozenCount, Math.max(0, visible.length - 2));
  return at < effective ? effective + 1 : frozenCount;
}

/** Why this column cannot be hidden, or null when it can. */
export function hideRefusal(columns: readonly Column[], columnId: string): string | null {
  const col = columns.find((c) => c.id === columnId);
  if (!col) return `No column: ${columnId}`;
  if (col.hidden) return null;
  if (columns.filter((c) => !c.hidden).length <= 1) return LAST_VISIBLE_REFUSAL;
  if (columns[0].id === col.id) return nameColumnRefusal(col.name, "hide");
  return null;
}

/**
 * Whether applying a saved view's column selection (`wanted`) hides this column.
 *
 * ⚠⚠ Never the FIRST column — the same rule `hideRefusal` gives a person and an agent. A view that
 * leaves the name column out (saved before the rule, or written by hand) would otherwise hide it,
 * and the grid would indent, label and name every row from whatever column came next.
 */
export function hiddenByView(columns: readonly Column[], wanted: ReadonlySet<string>, columnId: string): boolean {
  return columns[0]?.id !== columnId && !wanted.has(columnId);
}

export interface HiddenColumn {
  id: string;
  name: string;
  /** The nearest VISIBLE column before it — where it reappears. Null: at the start. */
  after: string | null;
}

/**
 * The hidden columns, split the way a person thinks of them: the ones somebody on
 * this sheet added, and the schedule's own fields (the constraint block, the
 * actuals, the variances…), which ship hidden in their dozens and would bury the
 * first group if listed together.
 */
export function hiddenColumnGroups(columns: readonly Column[]): { yours: HiddenColumn[]; schedule: HiddenColumn[] } {
  const yours: HiddenColumn[] = [];
  const schedule: HiddenColumn[] = [];
  let lastVisible: string | null = null;
  for (const c of columns) {
    if (!c.hidden) {
      lastVisible = c.name;
      continue;
    }
    (c.system ? schedule : yours).push({ id: c.id, name: c.name, after: lastVisible });
  }
  return { yours, schedule };
}
