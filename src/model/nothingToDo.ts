/**
 * Would this action, run now, change nothing? — ONE answer, read by the menu bar (which greys the
 * item and shows the sentence on hover) and by the actions themselves (which report the same
 * sentence instead of silently succeeding).
 *
 * ## Why it exists — ruled 2026-10-03, from the drive-the-app sweep
 *
 * Data ▸ Clear all filters / Clear sort / Clear grouping and View ▸ Collapse to level ▸ … stayed
 * enabled on a sheet where they had nothing to act on, while Edit ▸ Undo already greyed when its
 * stack was empty. A live item that does nothing reads as a broken one. The Baselines items that
 * pick a baseline had nothing to pick from on a sheet that had never taken one.
 *
 * ⚠⚠ **One function, two doors.** If the menu decided "nothing to clear" by one rule and the action
 * reported it by another, an agent and a person would be told different things about the same
 * sheet — the two-copies defect `ui/actionAvailability.ts` exists to prevent for Undo.
 *
 * ⚠ The sentence is read by a PERSON (the menu's hover, the result line). No internal references.
 *
 * ⚠ In `model/` because both `conductor/` and `ui/` read it, and `model/` depends on nothing.
 */

import { collapsedForLevel, type Row } from "./row";
import { isFiltering, type Filter } from "./view";

/** What the answer depends on — the view as it stands and the sheet's rows and baselines. */
export interface NothingToDoState {
  view: {
    search: string;
    filter?: Filter;
    sort: readonly unknown[];
    groupBy: readonly unknown[];
    collapsed: ReadonlySet<string>;
    /** "Show only critical" — the third hider `isFiltering` counts. Absent reads as off. */
    criticalOnly?: boolean;
    /** The traced row, or null/absent when nothing is traced. */
    trace?: unknown;
  };
  rows: readonly Row[];
  /** How many baselines the sheet has taken. */
  baselines: number;
}

export const NOTHING = {
  filter: "Nothing is filtering — every row is already showing.",
  sort: "No sort is applied — rows are already in the sheet's own order.",
  group: "Rows are not grouped.",
  expanded: "Nothing is collapsed.",
  noBaseline: "Take a baseline first.",
  noTrace: "Nothing is being traced.",
  tooShallow: (level: number) => `No row is nested deep enough for level ${level} to fold anything.`,
  alreadyAt: (level: number) => `Already collapsed to level ${level}.`,
} as const;

/**
 * The rows whose collapsing HIDES something — rows with children. ⚠ A collapsed leaf hides nothing,
 * and `collapsedForLevel` deliberately includes leaves (it matches the plot), so comparing raw sets
 * would call "Level 2" a change on a sheet where it folds nothing at all.
 */
function folding(collapsed: ReadonlySet<string>, rows: readonly Row[]): Set<string> {
  const parents = new Set<string>();
  for (const r of rows) if (r.parentId) parents.add(r.parentId);
  const out = new Set<string>();
  for (const id of collapsed) if (parents.has(id)) out.add(id);
  return out;
}

const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

/**
 * The sentence saying why `action` with `params` would change nothing on this sheet, or `null` when
 * it would do something. Actions this does not know about are never "nothing to do".
 */
export function nothingToDo(
  action: string,
  params: Record<string, unknown> | undefined,
  s: NothingToDoState,
): string | null {
  switch (action) {
    case "view.clearFilter":
      // ⚠ `isFiltering` is §3.4's one rule for "is anything hiding rows" (`view.test.ts` refuses a
      // hand-written copy). The raw search check beside it is the one thing it does not count: a
      // search of spaces hides nothing, but the action empties the box, so there IS something to clear.
      return s.view.search.length > 0 || isFiltering(s.view) ? null : NOTHING.filter;
    case "view.trace":
      // ⚠ Only "off" can be idle: tracing a row is something to do even when it is already traced
      // (it toggles off), and whether a row is selected is the action's error to report, not a grey.
      return params?.direction === "off" && !s.view.trace ? NOTHING.noTrace : null;
    case "view.clearSort":
      return s.view.sort.length > 0 ? null : NOTHING.sort;
    case "view.clearGroupBy":
      return s.view.groupBy.length > 0 ? null : NOTHING.group;
    case "view.collapseToLevel": {
      const level = typeof params?.level === "number" ? params.level : 0;
      const now = folding(s.view.collapsed, s.rows);
      // ⚠ Level 0 is "Expand all" — the action's own rule (`level <= 0` expands).
      const want = level <= 0 ? new Set<string>() : folding(collapsedForLevel(s.rows as Row[], level), s.rows);
      // ⚠ Compared as SETS: "Level 3" on a sheet collapsed to level 1 EXPANDS a level, which is
      // something to do even though level 3 alone would fold nothing on a shallow sheet.
      if (!sameSet(now, want)) return null;
      if (level <= 0) return NOTHING.expanded;
      return want.size === 0 ? NOTHING.tooShallow(level) : NOTHING.alreadyAt(level);
    }
    case "view.compareBaseline":
    case "schedule.setPrimaryBaseline":
      // ⚠ `null` is "back to the primary" / "clear the primary" — answerable with no baselines at all.
      if (params?.baseline === null) return null;
      return s.baselines > 0 ? null : NOTHING.noBaseline;
    default:
      return null;
  }
}
