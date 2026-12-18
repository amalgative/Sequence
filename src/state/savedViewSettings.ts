/**
 * A saved view's board and calendar settings ⇄ the screen's choices — §6.3, §6.4, §6.8 (0.6.6).
 *
 * The file holds `BoardViewSettings` / `CalendarViewSettings` (`model/view.ts`): discriminated
 * choices, written under schema 9, which 0.6.5 reads and keeps. The screen holds
 * `boardViewStore`'s and `calendarViewStore`'s strings, where `"@people"` and `"@nobody"` share a
 * field with ids. These functions are the only translation between the two, and they are pure so
 * `saveView` and `applyView` can be tested without a board on screen.
 *
 * ## ⚠⚠ ONE rule for which axes the board shows: `boardAxes`
 *
 * The board shows the chosen lane column only while it still exists and can be lanes, otherwise
 * the first that can; and a swimlane column only while it still exists, can group, and is not the
 * lane column. `BoardView` draws through `boardAxes`, `saveView` records through it, and
 * `applyView` restores through it — so a view records what the person was LOOKING AT, and a view
 * whose columns have since been deleted or changed falls back to what the board would have shown
 * anyway, rather than to a lane column that is not there.
 *
 * ## "Absent" leaves the screen alone; a recorded choice replaces it
 *
 * A view saved before 0.6.6 has no `board` or `calendar` (and a value 0.6.5's reader could not
 * parse was dropped to absent). It says nothing about the board, so applying it changes nothing
 * there — the board's axes were never part of it.
 */

import type { Sheet } from "../model";
import type { BoardMode, BoardViewSettings, CalendarViewSettings } from "../model/view";
import type { ColumnId } from "../model/ids";
import { canGroupBy } from "../model/boardLanes";
import { PEOPLE_SWIMLANES } from "./boardViewStore";
import { NOBODY_ASSIGNED } from "./calendarViewStore";

/** The board store's two values. */
export interface BoardChoice {
  lanesBy: string | null;
  swimlanesBy: string;
  hideDates?: boolean;
  mode?: BoardMode;
  cardWidth?: number | null;
  cardHeights?: Record<string, number>;
  showCovers?: boolean;
}

/**
 * What the board actually shows for a choice: the lane column's id (`""` when the sheet has none
 * that can be lanes), and the swimlanes — `""`, `PEOPLE_SWIMLANES`, or a column id.
 */
export function boardAxes(sheet: Sheet, choice: BoardChoice): { laneColumnId: string; swimlanes: string } {
  const groupable = sheet.columns.filter(canGroupBy);
  const laneColumnId = groupable.find((c) => c.id === choice.lanesBy)?.id ?? groupable[0]?.id ?? "";
  if (choice.swimlanesBy === PEOPLE_SWIMLANES) return { laneColumnId, swimlanes: PEOPLE_SWIMLANES };
  const swim = groupable.some((c) => c.id === choice.swimlanesBy && c.id !== laneColumnId) ? choice.swimlanesBy : "";
  return { laneColumnId, swimlanes: swim };
}

/**
 * The board settings a view saves. ⚠ `lanes` is the CHOSEN column while it is valid, else `null`
 * (the first that can be lanes) — not the column auto picked: a view saved with no choice made
 * should keep following the sheet's first groupable column, as the screen did.
 */
export function boardSettingsToSave(sheet: Sheet, choice: BoardChoice): BoardViewSettings {
  const groupable = sheet.columns.filter(canGroupBy);
  const lanes = groupable.some((c) => c.id === choice.lanesBy) ? (choice.lanesBy as ColumnId) : null;
  const { swimlanes } = boardAxes(sheet, choice);
  const validRows = new Set(sheet.rows.map((r) => String(r.id)));
  const cleanHeights = choice.cardHeights
    ? Object.fromEntries(
        Object.entries(choice.cardHeights).filter(([id, h]) => validRows.has(id) && Number.isFinite(h)),
      )
    : {};
  return {
    lanes,
    swimlanes:
      swimlanes === PEOPLE_SWIMLANES
        ? { by: "people" }
        : swimlanes === ""
          ? { by: "none" }
          : { by: "column", columnId: swimlanes as ColumnId },
    ...(choice.hideDates ? { hideDates: true } : {}),
    ...(choice.mode && choice.mode !== "kanban" ? { mode: choice.mode } : {}),
    ...(choice.cardWidth !== undefined && choice.cardWidth !== null ? { cardWidth: choice.cardWidth } : {}),
    ...(Object.keys(cleanHeights).length > 0 ? { cardHeights: cleanHeights } : {}),
    ...(choice.showCovers === false ? { showCovers: false } : {}),
  };
}

/**
 * The board store's values after applying a view's settings to the `current` ones.
 *
 * ⚠ Each setting falls back on its own: a lane column that no longer exists (or can no longer be
 * lanes) becomes `null`, the first that can; a swimlane column that no longer exists, cannot group,
 * or is now the lane column becomes none. An absent setting keeps `current`'s — except that a
 * swimlane equal to the new lanes is cleared, the store's own rule (`setLanesBy`).
 */
export function boardChoiceFromView(sheet: Sheet, settings: BoardViewSettings | undefined, current: BoardChoice): BoardChoice {
  if (!settings) return current;
  const groupable = sheet.columns.filter(canGroupBy);
  const lanesBy =
    settings.lanes === undefined ? current.lanesBy : groupable.some((c) => c.id === settings.lanes) ? settings.lanes : null;
  const sw = settings.swimlanes;
  const wanted = sw === undefined ? current.swimlanesBy : sw.by === "people" ? PEOPLE_SWIMLANES : sw.by === "column" ? sw.columnId : "";
  const hideDates = settings.hideDates === undefined ? current.hideDates : Boolean(settings.hideDates);
  const mode = settings.mode === undefined ? current.mode : settings.mode;
  const cardWidth = settings.cardWidth === undefined ? current.cardWidth : settings.cardWidth;
  const showCovers = settings.showCovers === undefined ? current.showCovers : settings.showCovers;
  const validRows = new Set(sheet.rows.map((r) => String(r.id)));
  const cardHeights =
    settings.cardHeights === undefined
      ? current.cardHeights
      : Object.fromEntries(
          Object.entries(settings.cardHeights).filter(([id, h]) => validRows.has(id) && Number.isFinite(h)),
        );
  // `boardAxes` drops a swimlane column that is gone, cannot group, or is the lane column.
  return {
    lanesBy,
    swimlanesBy: boardAxes(sheet, { lanesBy, swimlanesBy: wanted }).swimlanes,
    ...(hideDates !== undefined ? { hideDates } : {}),
    ...(mode !== undefined ? { mode } : {}),
    ...(cardWidth !== undefined ? { cardWidth } : {}),
    ...(cardHeights !== undefined ? { cardHeights } : {}),
    ...(showCovers !== undefined ? { showCovers } : {}),
  };
}

/** The calendar settings a view saves, from the calendar store's `person`. */
export function calendarSettingsToSave(person: string | null): CalendarViewSettings {
  return {
    person:
      person === null
        ? { show: "everyone" }
        : person === NOBODY_ASSIGNED
          ? { show: "nobody" }
          : { show: "person", resourceId: person },
  };
}

/**
 * The calendar store's `person` after applying a view's settings to `current`.
 *
 * ⚠ A person is restored while the id still NAMES somebody — in the resource pool, or on an
 * assignment in this sheet (the Calendar's picker lists both; one missing from the pool shows as
 * "Unknown resource" but still has tasks). An id that names nobody at all falls back to everyone:
 * a filter on nobody would show an empty calendar headed by a name that is not there.
 */
export function calendarPersonFromView(
  sheet: Sheet,
  pool: readonly { id: string }[],
  settings: CalendarViewSettings | undefined,
  current: string | null,
): string | null {
  const p = settings?.person;
  if (!p) return current;
  if (p.show === "everyone") return null;
  if (p.show === "nobody") return NOBODY_ASSIGNED;
  const id = p.resourceId;
  const named =
    pool.some((r) => r.id === id) || Object.values(sheet.assignments ?? {}).some((list) => list.some((a) => a.resourceId === id));
  return named ? id : null;
}

/**
 * A saved view's board and calendar settings in plain words, for the Views panel's summary line —
 * one phrase per CHOICE the view carries, none for a setting it does not carry (an absent setting
 * leaves the screen alone, so a view saved before 0.6.6 says nothing about the board, and neither
 * does this).
 *
 * ⚠ The defaults — lanes left to the board (`null`), no swimlanes, everyone on the calendar — are
 * said by nothing, as the line already says nothing of no sort and no grouping. Every view saved
 * since 0.6.6 carries all three settings, so naming the defaults would put the same three phrases
 * on every view in the list and bury the one that chose something.
 *
 * ⚠ The view's own record, not what applying it would restore: a lane column since deleted is "a
 * removed column", as the summary already says of a grouping column — the line describes the view,
 * and `boardChoiceFromView` decides the fallback when it is applied. A person missing from the pool
 * is "an unknown resource", as the Calendar calls one.
 */
export function savedViewWords(
  sheet: Sheet,
  pool: readonly { id: string; name: string }[],
  view: { board?: BoardViewSettings; calendar?: CalendarViewSettings; zoomPxPerDay?: number },
): string[] {
  const column = (id: string) => sheet.columns.find((c) => c.id === id)?.name ?? "a removed column";
  const out: string[] = [];
  if (typeof view.zoomPxPerDay === "number" && Number.isFinite(view.zoomPxPerDay)) {
    out.push(`zoom ${Math.round(view.zoomPxPerDay)}px/d`);
  }
  const board: string[] = [];
  const lanes = view.board?.lanes;
  if (typeof lanes === "string") board.push(`lanes by ${column(lanes)}`);
  const sw = view.board?.swimlanes;
  if (sw?.by === "people") board.push("swimlanes by person");
  else if (sw?.by === "column") board.push(`swimlanes by ${column(sw.columnId)}`);
  if (view.board?.hideDates) board.push("dates hidden");
  if (view.board?.cardWidth) board.push(`card width ${view.board.cardWidth}px`);
  const heightCount = view.board?.cardHeights ? Object.keys(view.board.cardHeights).length : 0;
  if (heightCount > 0) board.push(`${heightCount} resized card${heightCount === 1 ? "" : "s"}`);
  if (board.length) out.push(`board ${board.join(", ")}`);
  const p = view.calendar?.person;
  if (p?.show === "nobody") out.push("calendar shows tasks nobody is assigned to");
  else if (p?.show === "person") out.push(`calendar shows ${pool.find((r) => r.id === p.resourceId)?.name ?? "an unknown resource"}'s tasks`);
  return out;
}
