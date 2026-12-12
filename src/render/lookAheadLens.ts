/**
 * §5.5's look-ahead, as the MAIN view shows it — the Gantt (with the grid beside it) or the
 * Calendar, put into look-ahead mode by the panel's "Show in Gantt" / "Show in Calendar" or by
 * `view.lookAhead` (2026-10-03).
 *
 * ⚠ One hook for both surfaces, built from the same `lookaheadFor` the panel, the actions and the
 * wall print use — so "only the look-ahead's rows" means the same rows on every surface, from the
 * same remembered settings and the same step.
 *
 * ⚠ `null` unless the view is SHOWING the look-ahead. The panel's own list is not this: it is
 * computed whether or not anything is being shown.
 */

import { useMemo } from "react";
import { useSheetStore, type LookAheadShowing } from "../store/sheetStore";
import { lookaheadFor, type Lookahead } from "../engine/lookahead";
import { LookaheadSettingsSchema, type LookaheadSettings, type LookaheadWindow } from "../model/lookAheadSettings";
import type { Sheet } from "../model";
import type { ScheduleResult } from "../engine/schedule/types";
import { todayLocal } from "./gantt/viewport";
import type { LookAheadRows } from "./rowModel";

export interface LookAheadLens {
  settings: LookaheadSettings;
  window: LookaheadWindow;
  la: Lookahead;
  /** What the row model draws. */
  rows: LookAheadRows;
  dataDate: string;
  dataDateIsFallback: boolean;
  showing: LookAheadShowing;
}

/** The row model's view of a look-ahead: its rows in order, and which are pulled-in predecessors. */
export function lookAheadRowsOf(la: Lookahead, groupBy: string | null): LookAheadRows {
  // ⚠ Group by group, so a grouped look-ahead's rows arrive in the order its groups do.
  const rowIds = la.groups.flatMap((g) => g.rows.map((r) => r.rowId));
  return {
    rowIds,
    predecessors: new Set(la.rows.filter((r) => r.reason === "predecessor").map((r) => r.rowId)),
    groupBy,
  };
}

/** The lens for a sheet, a result and the view's look-ahead state — pure but for `today`. */
export function lensFor(
  sheet: Sheet,
  derived: ScheduleResult | null,
  state: { readonly offsetWeeks: number; readonly showing: LookAheadShowing | null },
  today: string,
): LookAheadLens | null {
  if (!state.showing || !derived) return null;
  const settings = LookaheadSettingsSchema.parse(sheet.lookAhead ?? {});
  const built = lookaheadFor(sheet, derived, settings, { today, offsetWeeks: state.offsetWeeks });
  const groupBy = settings.groupBy && sheet.columns.some((c) => c.id === settings.groupBy) ? settings.groupBy : null;
  return { settings, ...built, rows: lookAheadRowsOf(built.la, groupBy), showing: state.showing };
}

/** Off — what a view state built before the field existed (a test's hand-made view) reads as. */
const LENS_OFF = { offsetWeeks: 0, showing: null } as const;

export function useLookAheadLens(): LookAheadLens | null {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const state = useSheetStore((s) => s.view.lookAhead) ?? LENS_OFF;
  return useMemo(() => lensFor(sheet, derived, state, todayLocal()), [sheet, derived, state]);
}
