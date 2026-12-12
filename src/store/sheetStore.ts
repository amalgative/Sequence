/**
 * The sheet store — `spec.md` §3, ROADMAP 2.1/2.3/2.7.
 *
 * Holds **authored** state only. Dates, float and criticality are not in here;
 * they are recomputed from the engine on every change (`plan.md` A5) and read
 * from `derived`. Putting a computed date in `row.cells` would make it
 * replicable, and two clients that recalculated at different moments would then
 * fight over it under last-writer-wins.
 *
 * Undo is snapshot-based. `plan.md` §4.3's principle applies — simple and
 * obviously correct first, measured before optimising. A programme is a few
 * thousand rows of small objects; if this ever hurts, the fix is a command log,
 * and the store's API is already shaped for one.
 */

import type { ProjectCalendar } from "../model/scheduleSettings";
// ⚠ A VALUE import beside the type one: `import type` is erased, so it cannot
// carry a function. The architecture rule permits `store → model`.
import { hoursPerDayOf } from "../model/scheduleSettings";
import type { TimescalePair } from "../model/view";
import type { Report } from "../model/report";
import type { Dashboard } from "../model/dashboard";
import type { Snapshot } from "../model/snapshot";
import type { Pack } from "../model/pack";
import { trimRuns, type AutomationRule, type AutomationRun } from "../model/automation";
import type { Media, MilestoneMap } from "../model/milestoneMap";
import type { Underlay } from "../model/underlay";
import type { DockLayout } from "../model/workspace";
import { applyDock } from "../model/viewSurfaces";
import { LookaheadSettingsSchema, type LookaheadSettings, type LookaheadTarget } from "../model/lookAheadSettings";
import {
  readQuantityLinkDocument,
  type ExportedLink,
} from "../model/quantityLink";
import {
  acceptQuantity,
  applyQuantityDocument,
  type ImportReport,
} from "../model/quantityBinding";
import { create } from "zustand";
import { survivingSelection } from "./rowSelection";
import { displayOrder } from "./displayOrder";
import { createColumn, createRow } from "../model/factory";
import {
  newId,
  ancestorsOf,
  childrenOf,
  descendantsOf,
  findSystemColumn,
  insertionIndexFor,
  orderAfter,
  orderBefore,
  orderAtEnd,
  orderBetween,
  reconcileOrders,
  type CellValue,
  type ColumnId,
  type ColumnType,
  type Row,
  type RowId,
  type SchedulingMode,
  type Sheet,
} from "../model";
import { isCreatable, type ColumnValidation } from "../model/column";
import { frozenCountAfterInsert, hiddenByView } from "../model/columnPlacement";
import { DEFAULT_SYMBOL_SET, isSymbolSetId, type SymbolSetId } from "../model/symbols";
import type { Assignment } from "../model/assignment";
import type { EacFormula } from "../model/costSettings";
import type { CostAllocation } from "../model/costCode";
import {
  insertFragnet as insertFragnetRows,
  ImpactRecordSchema,
  type ImpactRecord,
} from "../model/fragnet";
import {
  forkScenario as forkScenarioOf,
  mergeScenario as mergeScenarioInto,
  type Scenario,
} from "../model/scenario";
import { scheduleSheet } from "../engine/bridge";
import { fillValues } from "../model/fill";
import { convertCells } from "../model/convert";
import { isDerivedColumn, isGroupable } from "../model/column";
import {
  closeTriangle,
  drivingUnits,
  durationAfterUnitsChange,
  toDurationType,
} from "../engine/triangle";
import { formatDuration, parseDuration } from "../model/duration";
import { resolveResource } from "../model/resource";
import { toDayIndex } from "../model/dates";
import { DEFAULT_CALENDAR, compileCalendars } from "../engine/calendar/calendar";
import { evaluateSheet, type EvaluationResult } from "../engine/formula/evaluate";
import { captureBaseline, type Baseline, type BaselineRowInput } from "../model/baseline";
import { costOfFor } from "../engine/cost";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { ViewSchema } from "../model/view";
import { useRecentFilesStore } from "../state/recentFilesStore";
import { useHistoryStore } from "../state/historyStore";
import { useCommentsStore } from "../state/commentsStore";
import { useNotificationsStore } from "../state/notificationsStore";
import { useSettingsStore } from "../state/settingsStore";
import { hasTauri } from "../ipc/commands";
import { FormatRuleSchema, type FormatRule, type RowFormat } from "../model/formatting";
// Aliased: the store method is also `applyRuleSet`, and a bare call inside it
// reading as recursion would be a trap for the next person in this file.
import { applyRuleSet as addRuleSet, type RuleSet } from "../model/ruleSet";
import { PeriodBandSchema, type PeriodBand } from "../model/periodBand";
import {
  BarLabelsSchema,
  clampRowHeight,
  clampSplitRatio,
  type BarLabels,
  type BarLabelSlot,
  type Filter,
  type LinkMode,
} from "../model/view";
import { coerce, editText } from "../model/coerce";
import { detectIndent, parseTsv, stripIndent, toTsv, type Block } from "./tsv";
import { createScheduleSheet } from "../model/factory";
import { applyDuplicate, planDuplicate, type DuplicatePlan } from "../model/duplicateRows";
import * as files from "../platform/file";
import { backupAfterSave } from "./backups";
import type { SavedSearch } from "../model/savedSearch";
import type { ScheduleResult, Cycle } from "../engine/schedule/types";

const UNDO_LIMIT = 200;

/**
 * The freeze count an undo or a redo puts back, keyed by the SHEET it restores.
 *
 * ⚠⚠ The freeze is view state, not a commit, so the undo stack never sees it — but
 * inserting a column inside the frozen block grows the freeze by one
 * (`frozenCountAfterInsert`), and undoing that insert without shrinking it again
 * would leave one more column frozen than before anybody touched anything.
 * Keyed by object identity because sheets are never mutated: the sheet pushed to
 * `past` by the insert is the exact object undo restores, and the sheet the
 * insert produced is the exact object redo restores.
 * ⚠ Only applied when the count is still what the insert left it at — a freeze
 * changed by hand since then is a decision, and an undo of an insert is not a
 * reason to overrule it.
 */
const frozenOnUndo = new WeakMap<Sheet, { from: number; to: number }>();
const frozenOnRedo = new WeakMap<Sheet, { from: number; to: number }>();

/**
 * What a paste actually did — §3.2. Nothing is silently dropped: the counts and
 * the first problem are surfaced so a person can decide whether to trust it.
 */
export interface PasteReport {
  cellsPasted: number;
  rowsAdded: number;
  failures: { rowId: RowId; columnId: ColumnId; raw: string; reason: string }[];
  notes: { rowId: RowId; columnId: ColumnId; note: string }[];
  /** Columns the block was wider than. Reported rather than quietly truncated. */
  columnsOverflowed: number;
}

export interface Selection {
  rowId: RowId | null;
  columnId: ColumnId | null;
  /** Range anchor. When set and different, the selection is a rectangle (§3.1). */
  anchorRowId?: RowId | null;
  anchorColumnId?: ColumnId | null;
  /**
   * Rows picked one at a time — Ctrl/Cmd-click on a bar or a cell, or a rubber band on empty
   * timeline space — selected IN ADDITION to the range. Absent for an ordinary selection; every
   * plain `select` drops it. Read through `selectedRowIds` (`./rowSelection.ts`), never directly:
   * the selected rows are the union, and that is the only place the union is taken.
   */
  rows?: RowId[];
}

/** View settings — §3.4. Never written back to the sheet; clearing restores it. */
export interface ViewState {
  search: string;
  sort: { columnId: ColumnId; dir: "asc" | "desc" }[];
  flatten: boolean;
  /**
   * §3.4 — "Filters are named, saved objects. A filter is a set of conditions on
   * any columns, combined with AND/OR groups."
   *
   * ⚠ Distinct from `search`, which is the free-text box. §3.4 lists both, and
   * they compose: a saved filter narrows the sheet, then search narrows that.
   * `ViewSchema.filter` has carried this since views were added and nothing had
   * ever read it.
   */
  filter?: Filter;
  /**
   * §3.4's filter, set aside by `keymap.md`'s **Toggle filter** (`Mod+Shift+L`).
   *
   * ⚠⚠ **A SEPARATE FIELD rather than a `filterSuspended` flag, and that is the
   * whole design.** A flag would mean every consumer of `view.filter` — the
   * grid's `arrange`, the toolbar's count, `isFiltering`, the plot — had to
   * learn to check it, and any one that forgot would narrow the sheet while the
   * toolbar said it was not filtering. Moving the object means **no consumer
   * changes at all**: a suspended filter is simply absent.
   *
   * ⚠ Never saved into a View. `saveView` names its fields explicitly and this
   * is not one of them, and `applyView` replaces the whole view object — so
   * applying a view discards a suspension, which is right: the view says what
   * the filter is.
   */
  suspendedFilter?: Filter;
  /**
   * §5.1's **on-demand baseline comparison** — which baseline the variance
   * columns and the Gantt's baseline bars are being read against RIGHT NOW.
   *
   * ⚠⚠ **View state, never the sheet.** §5.1 is explicit that comparing happens
   * "without changing the primary": the primary is the CONTRACTUAL baseline, what
   * a delay claim is argued against, and it lives on the sheet because it is a
   * fact about the project. Which one you happen to be looking at is not.
   *
   * ⚠ Null means "the primary", which is also what a dangling id means — see
   * `activeBaseline`, where a comparison baseline deleted while selected falls
   * back rather than blanking every variance column.
   */
  compareBaselineId?: string | null;
  /**
   * §2.2 — "Freeze applies to a count of leading columns; the frozen block is
   * always visible in Grid and Gantt."
   *
   * ⚠ A COUNT, not a set of ids, because that is what the spec says and because
   * the two disagree the moment a column is reordered: freezing "Task name and
   * Duration" by id would leave a frozen column in the middle of the sheet after
   * a drag. A count always means "the leading N", whatever they now are.
   *
   * View state rather than a commit, matching `ViewSchema.frozenColumnCount`,
   * which has carried this field since views were added and which nothing has
   * ever read.
   */
  frozenColumnCount: number;
  /**
   * §3.4 — "Group by any dropdown, contact, symbol or date column [...]
   * Grouping is a view property and coexists with the hierarchy by replacing it
   * in the display."
   *
   * ⚠ Grouping REPLACES the hierarchy while it is on: rows flatten to depth 0
   * under their group header. `parentId` is untouched, so clearing the group
   * restores the tree exactly — the contract sort already has.
   *
   * ⚠⚠ **A LIST — §3.4's levels, outermost first, empty for no grouping.** It was
   * one optional id until multi-level grouping landed; `ViewSchema` lifts the old
   * singular into `groupBy[0]` when a pre-existing view is read, in ONE place, so
   * nothing here has to know two shapes.
   */
  groupBy: ColumnId[];
  /**
   * Which summary rows are collapsed.
   *
   * ⚠ **This lives here, not in the Grid.** It was `useState` inside `Grid` and
   * the Gantt could not see it, so collapsing a phase shortened the grid and not
   * the timeline — and since the split view aligns the two panels by row index ×
   * row height, every bar below the collapse then belonged to a different task.
   * One row model, one collapse set (`render/rowModel.ts`).
   */
  collapsed: Set<RowId>;
  /**
   * §3.4's collapsed GROUPS, by group key.
   *
   * ⚠ **Beside `collapsed` and not folded into it.** A group key is not a row id
   * — the ungrouped bucket has no row at all — and one set holding both would
   * make "is this collapsed" a question about which kind of string you happen to
   * be holding.
   *
   * ⚠ Here for the reason `collapsed` records above: the Gantt and the grid share
   * one row model, and a collapse only one of them can see misaligns every bar
   * below it.
   */
  collapsedGroups: Set<string>;
  /**
   * §6.2's relationship-line mode.
   *
   * ⚠ In the store rather than in `ScheduleView`'s local state, because it was
   * reachable ONLY by clicking the toolbar — invariant 9. It is a way of looking
   * at the sheet, like sort and grouping, so it belongs beside them and is
   * captured by a saved view.
   */
  linkMode: LinkMode;
  /**
   * "Show only critical" (§4.3 read through §3.4) — keeps the critical rows, their summaries
   * greyed as context. ⚠ A FILTER: `isFiltering` counts it, so the toolbar's "N of M rows", the
   * greyed context rows and Clear all filters (which clears it) all follow from that one rule.
   * Captured by a saved view, as the filter is.
   */
  criticalOnly: boolean;
  /**
   * "Highlight critical path" (§6.2) — the Gantt draws critical bars and critical driving links
   * strongly and mutes the rest. Hides nothing. Captured by a saved view, like `linkMode`.
   */
  highlightCritical: boolean;
  /**
   * "Trace drivers" / "Trace successors" — the driving chain of ONE row, everything else muted on
   * the Gantt. `null` when nothing is traced.
   *
   * ⚠ A MODE OVER the view like `lookAhead`, never saved into a View: it is about the row you
   * are looking at now. `Esc` with the schedule in front clears it (`ui/escLadder.ts`), and
   * every door that replaces the schedule drops it (`replacingDocument`) — a trace of a row in a
   * programme that is no longer open would mute every bar of the new one.
   */
  trace: TraceState | null;
  /**
   * §6.2's tier pair, or `null` to pick one from the zoom (the original
   * behaviour, and still the default — see `model/view.ts`).
   */
  timescale: TimescalePair | null;
  /** §6.2's four bar-label slots. View state, captured by a saved view. */
  barLabels: BarLabels;
  /**
   * §6.2 — row height, in pixels.
   *
   * ⚠ **The grid and the Gantt both read THIS field.** They are one view aligned
   * by row index × row height; if either kept its own constant, the bar beside a
   * task would belong to a different task — the failure `render/layout.ts` and
   * `render/rowModel.ts` both exist to prevent.
   */
  rowHeight: number;
  /**
   * §6.2's divider, as the fraction of the width the GRID takes. `null` is the
   * default (`DEFAULT_SPLIT_RATIO`).
   *
   * ⚠ Here for `linkMode`'s reason above, arrived at the same way and later:
   * it was `useState` in `ScheduleView`, so nothing outside that component could
   * see it — and `ViewSchema.splitRatio` had carried the field, documented as
   * "the split the user left it at", since views were added with nothing ever
   * reading or writing it. §6.8 says a view is "a saved way of looking at a
   * sheet", and `ScheduleView`'s own header calls taking the divider to an
   * extreme "how you get a standalone Gantt" — so a saved view that dropped the
   * divider could not record the one layout that header points at.
   */
  splitRatio: number | null;
  /** §6.6 — pictures behind the Gantt's bars. A view property (`model/view.ts`). */
  underlays: Underlay[];
  /**
   * §5.5's look-ahead, as the view is using it RIGHT NOW: how far the window has been stepped, and
   * whether the main Gantt or Calendar is showing it (2026-10-03).
   *
   * ⚠⚠ **A MODE OVER the view, never a change to it.** Showing the look-ahead does not touch the
   * filter, the sort, the grouping or a single row — `render/rowModel.ts` draws the look-ahead's
   * rows INSTEAD of arranging the sheet while `showing` is set, so Exit is "clear this field" and
   * the view underneath comes back exactly as it was, because nothing underneath ever moved.
   *
   * ⚠ Never saved into a View and carried across `applyView` like `collapsed`: it is where you
   * are, not what a view says. A new or opened sheet starts with it off (`freshView`).
   */
  lookAhead: LookAheadViewState;
}

/** A traced row and which way: what drives it back to the start, or everything it drives. */
export interface TraceState {
  rowId: RowId;
  direction: "drivers" | "successors";
}

/** Which main surface is showing the look-ahead. */
export type LookAheadTarget = LookaheadTarget;

/** What showing the look-ahead put aside, so Exit can put it back. */
export interface LookAheadShowing {
  target: LookAheadTarget;
  /** The dock before the look-ahead brought its surface forward — `null` when there was no dock. */
  restoreDock: DockLayout | null;
  /** The divider before it, when showing it in the Gantt had to open the timeline. */
  restoreSplit: number | null;
}

export interface LookAheadViewState {
  /** Whole weeks the window is stepped from its anchor. ⚠ Not saved — `model/lookAheadSettings.ts`. */
  offsetWeeks: number;
  showing: LookAheadShowing | null;
}

/**
 * Where a `moveRowTo` lands — §3.3's "drag to reorder", stated as a destination.
 *
 * ⚠ **Every case names a SIBLING SET, never an array index**, which is the whole
 * difference from `moveRow`. An index is a statement about this client's flat array,
 * and D14's keys are a statement about order among siblings; expressing a move as an
 * index is what makes `reconcileOrders` re-key the row that was *displaced* rather
 * than the one that moved, and what makes §13.4's history say "B was re-keyed" where
 * a person would say "A was moved above B".
 */
export type RowMoveTarget =
  /** Immediately above `before`, as a sibling of it. */
  | { before: RowId }
  /** Immediately after `after` AND everything beneath it, as a sibling of it. */
  | { after: RowId }
  /**
   * Last child of `endOf`, or last top-level row when `null`.
   *
   * ⚠ `null` means the END of the sheet, and it is spelled as its own case rather
   * than folded into `before`/`after` for `orderAfter`'s reason: a `null` anchor
   * meaning "the end" reads as "the beginning" to anyone who has used a splice API.
   */
  | { endOf: RowId | null };

/**
 * What importing §16.2's document produced.
 *
 * ⚠ **A refusal is a value, not a throw.** A file that is not a quantity document is an ordinary
 * thing for somebody to pick, and the caller has to be able to say so plainly (invariant 8).
 */
export type ImportOutcome =
  | { readonly refused: string }
  | {
      readonly report: ImportReport;
      readonly warning: string | null;
      readonly links: readonly ExportedLink[];
    };

interface SheetState {
  sheet: Sheet;
  /**
   * Is a document actually OPEN, or is the window showing the start screen?
   *
   * ⛔⛔ **A FLAG RATHER THAN `sheet: Sheet | null`, AND THE TRADE IS RECORDED.** `sheet` is read in
   * 278 places; making it nullable is the truthful model and Draft's, and it was weighed against
   * this on 2026-09-14, and the flag was chosen. ▶▶ **Which makes THIS the single source of truth**: the
   * store still holds a sheet when nothing is open — an EMPTY scheduled one, never the worked
   * example — and `App` must gate the whole workspace on this rather than drawing the start screen
   * over a live sheet. A start screen you can edit behind is a lie about the state.
   *
   * ⚠ Set by every door that opens something: `setSheet`, `newSheet`, `openRecent`, `openFile`,
   * and `replaceSheet` — every IMPORT (missing until 2026-09-28).
   * `src/documentOpenDoors.test.ts` drives each and would fail if a fifth door were added without
   * it — the failure otherwise is a start screen that never goes away.
   */
  documentOpen: boolean;
  /**
   * Counts the times the schedule on screen has been REPLACED by another — opened, new, imported,
   * restored from a backup, the worked example. Never saved; starts at 0.
   *
   * ⚠ For state that lives OUTSIDE this store and belongs to the document it was made for — the
   * look-ahead panel's export message ("Written to …") said so about a file that was no longer
   * open (2026-10-03). A component keeps the epoch beside such state and drops it when the
   * number moves. ⚠ Not the sheet id: restoring a backup keeps the id and is still a replacement.
   */
  documentEpoch: number;
  derived: ScheduleResult | null;
  /**
   * §4.3 — the schedule on screen no longer follows from the rows.
   *
   * ⚠⚠ Only ever true in MANUAL mode, and it is the whole reason manual mode is
   * safe to offer. A held-back schedule that does not say so is dates nobody can
   * trust and nothing to tell them, which is worse than making them wait.
   */
  scheduleStale: boolean;
  /**
   * §4.4 — the logic is circular, so the dates on screen are the LAST VALID ones
   * rather than a calculation of the rows as they now stand. `null` when the
   * logic is sound.
   *
   * ⚠⚠ **Deliberately NOT `scheduleStale`, and the distinction is the ruling.**
   * `scheduleStale` means *you chose manual mode*, and the status bar answers it
   * with **Recalculate** — an affordance that is actively WRONG here, because
   * recomputing a circular programme hits the same cycle and changes nothing.
   * **A button that cannot work is worse than no button**: it teaches the reader
   * that the message is noise. This state offers the LOOPS instead.
   *
   * ⚠ It carries the cycles themselves, not a count. §4.4 asks for the full
   * cycle with its relationship types, and a count is the shape that clause
   * forbids by name — the same defect this repo fixed one commit earlier.
   */
  blockedByCycles: Cycle[] | null;
  /** Formula results — recomputed with the schedule, never stored (A5). */
  formulas: EvaluationResult | null;
  selection: Selection;
  view: ViewState;
  editing: boolean;
  /** Where this document lives. null means it has never been saved. */
  path: string | null;
  /** Unsaved changes. Set by every commit, cleared by save and open. */
  dirty: boolean;
  ioError: string | null;
  past: Sheet[];
  future: Sheet[];

  select: (rowId: RowId | null, columnId: ColumnId | null) => void;
  extendSelection: (rowId: RowId, columnId: ColumnId) => void;
  /**
   * Replace the selection outright — Ctrl/Cmd-click's toggle and the timeline's rubber band, both
   * built by `./rowSelection.ts`, and Esc putting back the selection a band started from.
   */
  setSelection: (selection: Selection) => void;
  setSearch: (search: string) => void;
  toggleSort: (columnId: ColumnId) => void;
  /**
   * §3.4's sort, set outright rather than cycled.
   *
   * ⚠ `toggleSort` above is the GRID HEADER's verb — asc → desc → off, which
   * is what a click should do and is useless to a caller that knows which
   * direction it wants. Sorting had no registered action at all until
   * 2026-08-14 (invariant 9), and cycling a toggle the right number of times
   * to land on "desc" is not a capability, it is a trick.
   *
   * ⚠ An empty array CLEARS. Sorting is a view property (§3.4) either way —
   * the sheet's own row order is never touched.
   */
  setSort: (sort: { columnId: ColumnId; dir: "asc" | "desc" }[]) => void;
  setFlatten: (flatten: boolean) => void;
  /** §2.2 — freeze the leading N columns. Clamped so it can never hide the sheet. */
  setFrozenColumnCount: (count: number) => void;
  /** §3.4 — set or clear the active filter. View state, never a commit. */
  setFilter: (filter: Filter | undefined) => void;
  /**
   * §5.1's on-demand comparison. ⚠ **View state, not a commit**: comparing
   * changes how the sheet is LOOKED at and touches no cell, so it must not enter
   * the undo stack beside a data edit — the rule `applyView` states.
   */
  setCompareBaseline: (baselineId: string | null) => void;
  /**
   * `keymap.md`'s **Toggle filter** — set the saved filter aside, or put it back.
   *
   * ⚠⚠ **Distinct from `clearFilter`, and `keymap.md` is why**: the two chords
   * sit on adjacent rows, one of them CLEARS, so this one cannot. The desktop
   * spreadsheets' `Ctrl+Shift+L` means the same thing — turn filtering off without losing the
   * criteria.
   *
   * ⚠ The SEARCH is deliberately untouched. It is visible in a box the person
   * can empty themselves, and suspending it would blank an input nobody asked
   * to change — the same reasoning that keeps `ViewsPanel`'s Clear narrow.
   */
  toggleFilter: () => "suspended" | "restored" | "nothing";
  /**
   * §3.4 — group by a column, or `null` to restore the hierarchy.
   *
   * ⚠ Refuses a column §3.4 does not allow (`isGroupable`) rather than grouping
   * by it anyway. Grouping by free text is one group per row, which is a slower
   * way of drawing an ungrouped sheet.
   */
  /** §3.4's grouping levels, outermost first. An empty list clears grouping. */
  setGroupBy: (columnIds: ColumnId[]) => void;
  /** Which summaries are collapsed. View state — see `ViewState.collapsed`. */
  setCollapsed: (collapsed: Set<RowId>) => void;
  /** §3.4 — fold a group shut, or open it. */
  toggleGroupCollapsed: (key: string) => void;
  /**
   * §6.2's per-bar override — "possible, and flagged as an override".
   *
   * ⚠ A COMMIT: it is styling asserted about a row, travels in the file, and
   * undoes in one press like any other edit. Passing `null` reverts the bar to
   * whatever the rules say.
   */
  setBarOverride: (rowId: RowId, format: RowFormat | null) => void;
  /**
   * Copy formatting's paste: replace the WHOLE override map in one commit — one undo step however many
   * rows were painted. The map is computed by `model/formatPainter.ts`, which skips locked rows; this
   * only writes it. The same object back is a no-op and costs no undo step.
   */
  setBarOverrides: (overrides: Record<string, RowFormat>) => void;
  /** §6.2 — all / critical only / selected chain / none. */
  setLinkMode: (mode: LinkMode) => void;
  /** "Show only critical" — a filter, counted by `isFiltering`. View state, captured by a saved view. */
  setCriticalOnly: (on: boolean) => void;
  /** "Highlight critical path" — the Gantt mutes what is not critical. View state, captured by a saved view. */
  setHighlightCritical: (on: boolean) => void;
  /** "Trace drivers" / "Trace successors" — `null` clears. A mode over the view; never saved. */
  setTrace: (trace: TraceState | null) => void;
  /** §6.2's tier pair, or null to go back to picking one from the zoom. */
  setTimescale: (pair: TimescalePair | null) => void;
  /** §6.6 — replace the Gantt's underlays. View state, not a commit: a view property, like the tier pair. */
  setUnderlays: (underlays: Underlay[]) => void;
  /** §6.2 — bind a bar-label slot to a column, or `null` to switch it off. */
  setBarLabelSlot: (slot: BarLabelSlot, columnId: string | null) => void;
  /** §6.2 — row height for BOTH panels. Clamped so a row stays a row. */
  setRowHeight: (px: number) => void;
  /**
   * §6.2 — where the divider sits, as the grid's fraction of the width. `null`
   * restores the default, which is what double-clicking the divider does.
   */
  setSplitRatio: (ratio: number | null) => void;
  /**
   * §5.5 — change the look-ahead's remembered settings (`Sheet.lookAhead`).
   *
   * ⚠⚠ **NOT A COMMIT, and that is the decision.** Picking "6 weeks" is not an edit to the
   * programme: it must not sit on the undo stack between two real edits, must not re-run the
   * schedule, and must not be rolled back by undoing a cell edit made after it — so it is written
   * straight to the sheet (dirty, so it saves) and carried across undo and redo like §11.1's run
   * history (`carryRuns`). Invalid values are refused by the schema, never half-written.
   */
  setLookAheadSettings: (patch: Partial<LookaheadSettings>) => LookaheadSettings;
  /** §5.5 — step the window by whole weeks; `0` with `absolute` returns it to its anchor. */
  stepLookAhead: (weeks: number, absolute?: boolean) => number;
  /** Put the main view into look-ahead mode, remembering what to restore. */
  showLookAhead: (showing: LookAheadShowing) => void;
  /** Leave look-ahead mode. Returns what was put aside (the caller restores the dock), or null. */
  exitLookAhead: () => LookAheadShowing | null;
  /**
   * §2.2 — change a column's type, converting every cell.
   *
   * ⚠ **One undo step**, as §2.2 requires: the retype and every converted cell
   * land in a single commit. A per-cell commit would make undoing a bad
   * conversion a four-hundred-press job.
   */
  convertColumnType: (columnId: ColumnId, type: ColumnType) => void;
  /**
   * §2.2 — move a column to a new index.
   *
   * ⚠ System columns move like any other: §2.3 says they "may be hidden and
   * reordered but not deleted or retyped while the schedule is on".
   */
  moveColumn: (columnId: ColumnId, toIndex: number) => void;
  /**
   * §2.1 — add a column. Returns its id, or `null` if the type is refused.
   *
   * ⚠⚠ **Nothing anywhere added a column until 2026-08-20.** `createColumn`'s
   * only callers were sheet creation and the two importers, so a sheet's shape
   * was fixed at birth unless you imported one — `Insert ▸ Column…` had been
   * greyed since the menu was written and `menuActions.test.ts` recorded it as
   * "a genuine product gap rather than a dead door". It is also what blocks
   * §4.1's per-ROW calendars, which need a `calendar` column to name one.
   *
   * ⚠ `after` places it; omitted, the column goes last. Never before column 0 —
   * §2.1's first column is the row's name and the grid treats it as the label.
   *
   * ⚠ `symbolSet` is §2.1's icon set for a SYMBOL column, and a new symbol
   * column always stores one — the default when none is named — so the column
   * says which set it is rather than relying on a default that could change.
   * Ignored for every other type.
   */
  addColumn: (
    name: string,
    type: ColumnType,
    after?: ColumnId | null,
    extra?: { symbolSet?: SymbolSetId },
  ) => ColumnId | null;
  /**
   * §2.1 — the values a dropdown column OFFERS. Empty clears the authored list.
   *
   * ⚠⚠ **`options.values` had four readers and no writer** — validation in
   * `coerce`, the grid's grouping, the board's lanes, and the cell picker — so
   * the column rules dialog has been offering "Restrict to list values" beside a
   * list nobody could author. Found 2026-08-20 by the schema-field sweep.
   *
   * ⚠ Separate from `setValidation`: what a column OFFERS and whether it REFUSES
   * anything else are different questions, and a dropdown that suggests without
   * restricting is a normal thing to want.
   */
  setColumnValues: (columnId: ColumnId, values: string[]) => void;
  /**
   * §7.2's per-project resourcing toggle.
   *
   * ⚠ Separate from `scheduleEnabled` because §7.2 makes it separate: "a project
   * can run scheduling without resourcing indefinitely; most first programmes
   * do." Turning it off keeps the assignments — see the implementation.
   */
  setResourcingEnabled: (on: boolean) => void;
  /**
   * §8.1's per-project costing toggle.
   *
   * ⚠⚠ **This did not exist until 2026-08-14, and `costingEnabled` was read in
   * TEN places while nothing anywhere wrote it.** Its schema default is `false`,
   * so a programme authored in Sequence could never turn costing on: §8.5's earned
   * value answered "Costing is not enabled on this project", `costOfFor` returned
   * `() => null`, the Cost panel totalled nothing, and §4.8's cost-weighted rollup
   * was unreachable. Only a file that already carried the flag could get there,
   * and nothing in the product produced one.
   *
   * ⚠ `CostPanel` has always told the reader it is "switched on in the Resources
   * panel". That sentence was pointing at a control that was not there, which is
   * why the note reads as a wiring detail rather than a missing feature.
   *
   * ⚠ Separate from `resourcingEnabled`, deliberately: §8.2's first clause is that
   * "a project may cost-load rows with fixed amounts and no resources", so costing
   * without resourcing is a supported combination and not a mistake.
   */
  setCostingEnabled: (on: boolean) => void;
  /** §7.3 — add one assignment to a row. Several per row is the point. */
  assign: (rowId: RowId, assignment: Assignment) => void;
  unassign: (rowId: RowId, assignmentId: string) => void;
  /**
   * §7.3's units, unit kind, rate selection and driving flag.
   *
   * ⚠⚠ Runs §7.4's triangle, unlike `setAssignmentRange`. Units and the driving
   * flag both change `drivingUnits`, so editing them on a Fixed Work row moves
   * the duration exactly as adding a resource does — a sub-range changes WHEN
   * somebody is on the row, and these change HOW MUCH of them is.
   */
  updateAssignment: (
    rowId: RowId,
    assignmentId: string,
    patch: Partial<Pick<Assignment, "units" | "unitKind" | "rateName" | "driving">>,
  ) => void;
  /** §7.3's optional date sub-range. `null` on either end means the row's own. */
  setAssignmentRange: (
    rowId: RowId,
    assignmentId: string,
    from: string | null,
    to: string | null,
  ) => void;
  /**
   * §8.3 — how this row's cost is split across cost codes.
   *
   * ⚠ Replaces the whole split rather than adding to it: a split is a set of
   * shares that must be read together, and an "add one code" mutation invites a
   * caller to leave the total at 130% one call at a time.
   */
  setCostAllocation: (rowId: RowId, allocations: CostAllocation[]) => void;
  /** §4.10 — fork the live programme. Returns the new scenario. */
  forkScenario: (name: string, createdAt: string, createdBy?: string) => Scenario;
  /** §4.10's "or discarded". */
  removeScenario: (scenarioId: string) => void;
  /**
   * §4.10's "merged back whole or row by row".
   *
   * ⚠ ONE commit for the whole accepted set — §7.6 states that rule for
   * levelling and it applies identically here: N commits for one decision is N
   * undo steps and N diffs on the wire.
   */
  mergeScenario: (scenarioId: string, acceptedRowIds: string[]) => void;
  /**
   * §5.6 — insert a fragnet into a scenario and record the impact.
   *
   * ⚠ Returns the record rather than only storing it, so a caller can show the
   * effect straight away. ⚠ ONE commit: the inserted rows and the impact record
   * are one decision, and §5.6 requires them "captured together".
   */
  insertFragnet: (
    fragnetId: string,
    scenarioId: string,
    attachToRowId: string,
    name: string,
    createdAt: string,
  ) => ImpactRecord | null;
  setColumnWidth: (columnId: ColumnId, width: number) => void;
  /**
   * §2.2's per-column validation rules. `null` clears them.
   *
   * ⚠⚠ **Nothing wrote `column.validation` until 2026-08-14, and the whole
   * feature was built behind it.** `coerce.ts`'s `validate()` implements
   * required, unique, min, max, pattern and restrict-to-list, and `Grid.tsx`
   * calls it on every cell commit — but with no writer, `col.validation` was
   * always `undefined` and `validate()` returned `null` on its first line for
   * every cell in the product. The rules were unreachable, not absent.
   *
   * ⚠ A commit, so it undoes: unlike a column WIDTH, a validation rule is an
   * authored decision about the sheet, not a display preference.
   */
  setColumnValidation: (columnId: ColumnId, validation: ColumnValidation | null) => void;
  /**
   * §3.6's column formula — one formula for every row in the column, and for rows added later.
   *
   * ⚠ `null` CLEARS it. An empty column formula is not a state: `""` would make "has a formula"
   * two questions instead of one, and every reader would have to know which.
   * ⚠⚠ It writes NOTHING into any cell, and that is the feature rather than an omission — see
   * `engine/formula/evaluate.ts`. Stamping it into each cell would leave every later row wrong and
   * make clearing it a migration.
   */
  setColumnFormula: (columnId: ColumnId, formula: string | null) => void;
  /**
   * §12.7's column header angle and alignment.
   *
   * ⚠ Routed through `commit()`, unlike `setColumnWidth`. A width is a drag with
   * a hundred intermediate frames and burying the undo stack in them would hide
   * the edits somebody wants back; an angle is one deliberate choice from a menu,
   * and undoing it is exactly what a reader would expect.
   */
  setColumnHeaderStyle: (
    columnId: ColumnId,
    style: { angle?: number | null; align?: "start" | "middle" | "end" | null },
  ) => void;
  setEditing: (editing: boolean) => void;
  /**
   * A cell editor is open AND its text differs from what the cell holds.
   *
   * ## ⛔⛔ TYPED-BUT-UNCOMMITTED WORK IS INVISIBLE TO `dirty`
   *
   * `dirty` is set by `commit()`, and an open editor has not committed anything — the draft lives
   * in `Grid`'s local state. So somebody who types into a cell and closes the window loses exactly
   * the keystrokes they just made, and the close guard sees a clean sheet and lets it go.
   *
   * ⚠⚠ Measured 2026-09-15 on macOS: `setCell` DOES set `dirty`, an editor left open does not. That
   * is why the guard is fed `dirty || pendingEdit` rather than `dirty` alone.
   * ⚠ It is NOT folded into `dirty`: `dirty` means the DOCUMENT has changes a save would write, and
   * a draft is not one of those — save writes nothing of it. Two different facts, two flags.
   */
  pendingEdit: boolean;
  setPendingEdit: (pending: boolean) => void;

  /**
   * §16.2 — bind a row's quantity cell to one of Build's links.
   *
   * ⚠ **The binding is the act that makes a quantity a ROW's.** An import on its own changes
   * nothing: `applyQuantityDocument` only ever touches bindings that already exist, so a document
   * full of links that nobody has bound is reported and left alone. What work a quantity
   * represents is Sequence's to author.
   */
  bindQuantity: (rowId: RowId, columnId: ColumnId, link: ExportedLink) => void;
  unbindQuantity: (rowId: RowId, columnId: ColumnId) => void;
  /**
   * §16.2 — apply a document Build wrote. **Never rewrites an accepted quantity.**
   *
   * ⚠ Returns the report rather than surfacing it, because "12 rows flagged, 3 links nobody has
   * bound" is a sentence a caller has to be able to show — invariant 8, and §16.2's whole
   * complaint is about changes that happen without telling anyone.
   */
  importQuantities: (text: string) => ImportOutcome;
  /**
   * §16.2 — take what Build now says, for one row.
   *
   * ⚠⚠ **This said "the ONLY thing that moves a quantity" and `bindQuantity`, nine
   * lines up, also writes `accepted`.** Re-binding REPLACES a binding rather than
   * adding one, so choosing a different Build quantity changes what a row is worth
   * without this being called. `model/quantityBinding.ts` retracted the identical
   * sentence on 2026-08-23; **the retraction never reached here**, and the
   * 2026-08-27 sweep found it still standing.
   *
   * ⚠ The clause §16.2 actually asks for is intact: BOTH writers are a person's
   * explicit act. What was wrong was the word "only" — and an exclusivity claim is
   * a REASON the next session acts on. `quantityBinding.test.ts` pins the writer set.
   */
  acceptQuantity: (rowId: RowId, columnId: ColumnId) => void;

  setCell: (rowId: RowId, columnId: ColumnId, value: CellValue) => void;
  /**
   * Several cells in ONE commit — §2.2's one-undo-step rule, the same reason
   * `convertColumnType` batches.
   *
   * ⚠ Dragging a bar was the case that needed it: an auto-scheduled row acquires
   * a constraint AND a constraint date (§4.5), and two `setCell` calls made that
   * one gesture take two undo presses. A user who drags and immediately undoes
   * gets a row still pinned by a constraint with no date, which is a state they
   * never asked for and cannot see.
   */
  setCells: (writes: { rowId: RowId; columnId: ColumnId; value: CellValue }[]) => void;
  /**
   * Apply cells that arrived from the room — `spec.md` §13.3, ROADMAP 4.3.
   *
   * ⚠ **Deliberately NOT `commit`, and the difference is the undo stack.** Every
   * local mutation goes through `commit` so undo can never be forgotten; a remote
   * edit must go round it, because pushing somebody else's change onto *this*
   * person's undo stack means `Ctrl+Z` reverts a colleague's work — an edit they
   * never made, undone by a key they pressed for their own.
   *
   * ⚠ **`future` is left alone too.** A remote edit is not this person's action, so
   * it must neither clear their redo stack nor become part of it.
   *
   * ⚠ **It does NOT mark the sheet dirty in the file sense**… it does, and that is
   * deliberate: `plan.md` A16 makes the `.ammg` a CACHE of the room, so a room edge
   * this cache has not written down is exactly what `dirty` is for.
   */
  applyRemoteCells: (writes: { rowId: RowId; columnId: ColumnId; value: CellValue }[]) => void;
  /**
   * Apply a row that arrived from the room — creation, re-parenting and reordering,
   * which are one op on the wire because they are one statement: *this row is here*.
   *
   * ⚠ **The KEY places it, and nothing about this client's array gets a vote.** The
   * author's position is the only thing that survived the trip, so `insertionIndexFor`
   * reads the key and the array follows. `reconcileOrders` is deliberately NOT run
   * here: it would overwrite a colleague's placement with this client's arithmetic and
   * then emit that as an edit, which is two people's rows fighting over one slot.
   *
   * ⚠ **A key that duplicates a sibling's is left alone**, and it is reachable — two
   * clients inserting between the same neighbours mint the same key. `compareOrder`'s
   * id tie-break settles it identically on every replica, which is what convergence
   * needs; tidying it would be a third opinion.
   *
   * ⚠ Undo, redo and `dirty` behave exactly as they do for a remote cell, and for the
   * same reasons — see `applyRemoteCells` above.
   */
  applyRemoteRow: (row: { rowId: RowId; parentId: RowId | null; order: string }) => void;
  /**
   * Many remote rows at once — what a JOIN delivers (`welcome`'s narrowed slice).
   *
   * ⚠ Identical placement to `applyRemoteRow`, one engine pass for the batch. A
   * reader's slice can be hundreds of rows, and recomputing the schedule per row
   * turns opening a project into a hang.
   */
  applyRemoteRows: (rows: { rowId: RowId; parentId: RowId | null; order: string }[]) => void;
  /**
   * Apply a row deletion that arrived from the room — the tombstone of §2.1.
   *
   * ⚠ **The subtree goes with it**, exactly as `deleteRows` does locally: there is no
   * mode where a child survives its parent. The deleting client emits an op per row,
   * so this is usually redundant — but a permission-filtered reader may receive the
   * parent's op and not the children's (invariant 6), and a child left pointing at a
   * row that is gone is unreachable from the tree walk. It would not error; it would
   * silently stop being drawn, which is the worst of the three outcomes.
   */
  applyRemoteRowDelete: (rowId: RowId) => void;
  /**
   * Add a row beside another. ⚠ `position` defaults to `"below"`, which is what
   * every existing caller meant and what `Mod+Enter` has always done.
   */
  addRow: (refRowId?: RowId, position?: "above" | "below") => RowId;
  deleteRows: (rowIds: RowId[]) => void;
  /**
   * Copy rows — a summary with its whole subtree — as ONE block below them, in one undo step, and
   * select the copies. `model/duplicateRows.ts` holds the rules (what is carried, what is left off).
   * Returns the plan that was applied, or null when none of `rowIds` is on the sheet.
   */
  duplicateRows: (rowIds: RowId[]) => DuplicatePlan | null;
  indent: (rowId: RowId) => void;
  outdent: (rowId: RowId) => void;
  moveRow: (rowId: RowId, direction: -1 | 1) => void;
  /**
   * §3.3's "drag to reorder" — a move to a NAMED DESTINATION, in one commit.
   *
   * ⚠ **This exists because `moveRow` is one-step-only.** A drag says "put this row
   * *there*", and reaching there by calling the one-step move N times would put N
   * commits on the undo stack, N entries in §13.4's history and N diffs on the wire,
   * through intermediate orders nobody chose. A destination is one edit and has to
   * commit as one.
   *
   * ⚠ **It carries the row's SUBTREE** (§3.3: "dragging a summary row takes its
   * children with it, always"). Moving a summary and leaving its children behind
   * would orphan a phase, and §1.3 makes a parent's role emergent from its children —
   * so the phase would not merely be misplaced, it would stop being a phase.
   */
  moveRowTo: (rowId: RowId, target: RowMoveTarget) => void;
  setSheet: (sheet: Sheet) => void;
  /**
   * Replace the whole DOCUMENT — an import, not an edit.
   *
   * ⚠⚠ **The difference from `setSheet` is which result is carried forward, and
   * it is load-bearing.** `setSheet` is `commit`, which passes the CURRENT
   * derived as `previous` — correct for an edit, because §4.4's retention and
   * §4.3's manual mode both mean *hold the dates you already had*. **For a
   * different document that is the PREVIOUS project's dates, under a name that
   * says otherwise** — the exact hazard `open` already guards, in a comment
   * calling itself load-bearing.
   *
   * ⚠ `file.importDelimited` and `file.importScheduleXml` used `setSheet` and had
   * the hazard: reachable with `autoCalculate: false` before 2026-08-28, and
   * reachable through a CYCLE in the imported logic after §4.4's retention
   * landed. **A pre-existing hole that the new branch widened.**
   */
  replaceSheet: (sheet: Sheet) => void;

  /**
   * §5.1 — capture the CURRENT computed dates. `takenAt` is supplied by the
   * caller so nothing below the UI reads a clock (`plan.md` invariant 1).
   * Passing `rowIds` takes a partial baseline, which records that it is partial.
   */
  /**
   * §3.5 — conditional formatting rules. ORDER is the semantics (first match
   * wins per property), so `moveRule` is a first-class operation rather than
   * something a list widget does to an array.
   */
  addRule: () => string;
  updateRule: (ruleId: string, patch: Partial<FormatRule>) => void;
  moveRule: (ruleId: string, direction: -1 | 1) => void;
  deleteRule: (ruleId: string) => void;
  /** §3.8 — "add, DUPLICATE, rename, enable/disable, reorder, delete". */
  duplicateRule: (ruleId: string) => string | null;
  /**
   * §3.8 — apply a named standard (§18.4). ADDS to the existing list; returns
   * how many rules landed. See `model/ruleSet.ts` for why it appends rather
   * than replaces, and why every applied rule gets a fresh id.
   */
  applyRuleSet: (ruleSet: RuleSet) => number;

  /**
   * §6.2 / §12.8 — named period bands, drawn behind the bars on the Gantt and in
   * output.
   *
   * ⚠ **Commits, not view state.** A band is sheet DATA, like a format rule or a
   * baseline: it travels with the file and belongs on the undo stack. Grouping
   * and filters are ways of looking; a band is something you assert about the
   * programme.
   *
   * Indexed rather than keyed by id: `PeriodBandSchema` carries no id, matching
   * the shape output already shipped, and reordering bands means nothing —
   * unlike §3.5's rules, where order IS the semantics.
   */
  addPeriodBand: (band: { from: string; to: string } & Partial<PeriodBand>) => void;
  updatePeriodBand: (index: number, patch: Partial<PeriodBand>) => void;
  deletePeriodBand: (index: number) => void;

  /**
   * §6.8 — views are objects. Saving one captures the CURRENT way of looking at
   * the sheet; applying one restores it. Neither touches a single cell, which is
   * §3.4's rule: a view is never a destructive reorder.
   */
  saveView: (name: string, opts?: { description?: string; owner?: string; shared?: boolean }) => string;
  applyView: (viewId: string) => void;
  duplicateView: (viewId: string, name: string) => string | null;
  deleteView: (viewId: string) => void;
  /**
   * §12.1 — reports, saved WITH the sheet like views. Each change is one undo step (`commit`).
   * ⚠ `saveReport` both creates and replaces, keyed by id: a report is edited as a whole, from a
   * form or by an agent, and a field-by-field patch API would be a second way to half-write one.
   */
  saveReport: (report: Report) => void;
  deleteReport: (reportId: string) => void;
  /** §12.2 — dashboards, the same shape as reports: saved whole, one undo step each. */
  saveDashboard: (dashboard: Dashboard) => void;
  /** §12.10 — create or replace a pack. One undo step. */
  savePack: (pack: Pack) => void;
  deletePack: (packId: string) => void;
  /** §11 — create or replace an automation rule, in place (its position is its order). One undo step. */
  saveAutomation: (rule: AutomationRule) => void;
  deleteAutomation: (ruleId: string) => void;
  /** §11.5 — "reorderable": move a rule to `toIndex` in the stated order. One undo step. */
  moveAutomation: (ruleId: string, toIndex: number) => void;
  /**
   * §11.1's run history — APPENDED outside undo. ⚠ Not a `commit`: the record that a run happened is
   * not itself an edit to undo, and undo carries this list forward (see `undo`).
   */
  recordAutomationRuns: (runs: AutomationRun[]) => void;
  /** §2.2 — lock or unlock rows. One undo step. ⚠ A locked row refuses cell writes (`setCell`, `setCells`). */
  setRowsLocked: (rowIds: RowId[], locked: boolean) => void;
  /**
   * Run `fn` as ONE undo step, however many edits it makes — §11's "each run is one undo step".
   * ⚠ Every edit inside still goes through `commit`, so it is recalculated, recorded in history and
   * seen by everything a person's edit is; only the undo stack is shared.
   */
  runAsOneStep: (fn: () => void) => void;
  deleteDashboard: (dashboardId: string) => void;
  /**
   * §6.5 — create or replace a milestone map, saved whole like a dashboard. One undo step, so a
   * marker dragged by mistake is one Undo away. ⚠ A commit, not view state: the layout travels
   * with the file (§6.5's board pack is next month's re-run, not a rebuild).
   */
  saveMilestoneMap: (map: MilestoneMap) => void;
  deleteMilestoneMap: (mapId: string) => void;
  /** §6.6 — media anchored to a row: added and removed, one undo step each. */
  addMedia: (media: Media) => void;
  removeMedia: (mediaId: string) => void;
  /**
   * §12.3 — snapshots are ADDED and DELETED, never edited: there is deliberately no update. A
   * snapshot that could be amended would be last month's report restated, the failure §12.3 names.
   */
  addSnapshot: (snapshot: Snapshot) => void;
  deleteSnapshot: (snapshotId: string) => void;
  /** §19 — the sheet's saved searches, replaced whole. One undo step. */
  setSavedSearches: (searches: SavedSearch[]) => void;
  setDefaultView: (viewId: string | null) => void;
  /**
   * Show or hide a column (§2.3).
   *
   * ⚠ **A commit, not view state.** `hidden` lives on the column, so hiding one
   * travels with the file and belongs on the undo stack — the same reasoning
   * `applyView` already spells out for the one part of a view that is not purely
   * a way of looking.
   */
  setColumnHidden: (columnId: ColumnId, hidden: boolean) => void;

  takeBaseline: (name: string, takenAt: string, takenBy?: string, rowIds?: RowId[]) => void;
  setPrimaryBaseline: (baselineId: string | null) => void;
  /**
   * §4.3's critical threshold — `Total Float ≤ threshold` is critical.
   *
   * ⚠⚠ **The field had a READER and no writer.** `bridge.ts` passed it to the
   * engine and `schedule.ts` used it, the schema defaulted it to 0, and nothing
   * in the product could change it — while `spec.md` §4.3 says the threshold is
   * "configurable per project". This repo's signature defect, found by a menu
   * audit on 2026-08-20 rather than by anything that was watching for it.
   */
  setCriticalThreshold: (days: number) => void;
  /**
   * §4.6's project default for new rows — "New rows are Auto by default; the
   * default is a project setting."
   *
   * ⚠⚠ **The same shape as `setCriticalThreshold` above, found the same way.**
   * `defaultSchedulingMode` was declared in `ScheduleSettings` with
   * `.default("auto")` and neither read nor written by anything — the field sweep
   * missed it because it matched `SchedulingModeSchema.` rather than `z.`, so it
   * outlived the sweep that was meant to catch exactly this.
   */
  setDefaultSchedulingMode: (mode: SchedulingMode) => void;
  /**
   * §4.1's project calendar, or `null` for the built-in Monday-to-Friday.
   *
   * ⚠ Whole-object, like the pool's `update`: a calendar is workdays AND
   * exceptions, and a setter per part would let the two be written at different
   * moments and disagree about what the calendar is.
   */
  setProjectCalendar: (calendar: ProjectCalendar | null) => void;
  /**
   * §4.1's OTHER calendars — the ones a row may name in its `calendar` column.
   *
   * ⚠ Replaces the whole list rather than adding one, like `rules.setCondition`
   * and for the same reason: a list you append to silently grows every time a
   * caller retries, and the caller already holds the list it means.
   */
  setCalendars: (calendars: ProjectCalendar[]) => void;
  /**
   * §4.2's hour precision — *"a per-sheet setting, off by default"*.
   *
   * ⚠⚠ **It needs the project calendar to carry `shifts`**, or the engine keeps
   * the programme day-grained and says so in a warning. Turning it on is
   * therefore not enough on its own, which is why `CalendarDialog` edits both.
   */
  setHourPrecision: (on: boolean) => void;
  /**
   * §4.3's per-sheet calculation mode.
   *
   * ⚠ Turning it back ON recomputes immediately. Leaving a held-back schedule in
   * place while the mode says "automatic" is the one state that would be a
   * straightforward lie.
   */
  setAutoCalculate: (on: boolean) => void;
  /** §4.3's explicit Recalculate. Computes whatever the mode says. */
  recalculate: () => void;

  /**
   * §8.5 — which EAC formula this programme forecasts with.
   *
   * ⚠ On the SHEET by the owner's decision (see `model/costSettings.ts`), so it
   * travels with the file and two readers cannot quote different forecasts of
   * the same programme. It goes through `commit` like any other sheet edit, so
   * it is undoable and marks the file dirty — a forecast basis changing silently
   * and unrecoverably would be worse than one that changed by accident.
   */
  setEacFormula: (formula: EacFormula) => void;
  deleteBaseline: (baselineId: string) => void;

  /** §3.2 — expands the sheet to fit, coerces per column, reports everything. */
  pasteAt: (text: string, rowId: RowId, columnId: ColumnId) => PasteReport;
  /** §3.1 — Ctrl+D. Copies the anchor cell down `count` rows. */
  fillDown: (rowId: RowId, columnId: ColumnId, count: number) => void;
  /**
   * §3.2's fill handle — drag a series from `sourceRowIds` onto `targetRowIds`.
   *
   * Both lists are in FILL order, so dragging upwards passes them reversed and
   * this stays one code path. `calendarDays` is §3.2's Alt modifier.
   */
  fillSeries: (
    columnIds: ColumnId[],
    sourceRowIds: RowId[],
    targetRowIds: RowId[],
    calendarDays: boolean,
  ) => void;
  /**
   * The same drag, sideways — §3.2's "all four directions".
   *
   * ⚠ A separate action rather than an axis flag, because the two are not
   * symmetric: down a column every cell shares one type, across a row they do
   * not. Filling `5d` from a Duration column into a Text column has to coerce or
   * refuse per target, and folding that into the vertical path would put a
   * per-cell type check on the hot path it does not need.
   */
  fillSeriesAcross: (
    rowIds: RowId[],
    sourceColumnIds: ColumnId[],
    targetColumnIds: ColumnId[],
    calendarDays: boolean,
  ) => void;
  /**
   * `keymap.md`'s Fill right (`Ctrl`/`Cmd`+`R`) — copy one column's cells into
   * the columns beside it, for each row.
   *
   * ⚠⚠ **A COPY, not a series, and that is what `UNWIRED` got wrong.** Its entry
   * named `fillSeriesAcross` as the existing mechanism. But the vertical pair is
   * already two different operations: the CHORD (`Mod+D`) runs `fillDown`, which
   * copies, and the DRAG runs `fillSeries`, which extrapolates. `keymap.md` puts
   * *Fill right* directly under *Fill down*, so the sideways chord is this
   * method's twin and the sideways drag keeps `fillSeriesAcross`. Reusing the
   * series path would have turned `Ctrl+R` on a `5` into a `6`.
   *
   * ⚠ **Coerced per TARGET, and dropped rather than forced.** `fillSeriesAcross`
   * says why in full: down a column every cell shares one type, across a row
   * they do not, so a duration filled rightward would otherwise land in
   * Predecessors. A value that will not fit leaves the cell alone.
   */
  fillRight: (rowIds: RowId[], sourceColumnId: ColumnId, targetColumnIds: ColumnId[]) => void;
  /** TSV for the clipboard, from a rectangle of cells. */
  copyBlock: (rowIds: RowId[], columnIds: ColumnId[]) => string;
  /**
   * Empty a rectangle of cells — the second half of `keymap.md`'s Cut.
   *
   * ⚠ **The RECTANGLE, in ONE commit.** `Delete` clears the single focused cell
   * and that is its own verb; cut is the pair of COPY, which already takes the
   * range, so clearing one cell would make `Ctrl+X` differ from `Ctrl+C`
   * followed by `Delete` on every selection bigger than a cell. ⚠ One commit
   * because `commit` is what makes it one undo — the rule the fill tests pin.
   *
   * ⚠ Engine-owned columns are skipped (A5), exactly as the fills and the
   * `Delete` key skip them: writing one produces a value the next recalculation
   * discards, which reads as the clear failing at random rather than as a rule.
   */
  clearBlock: (rowIds: RowId[], columnIds: ColumnId[]) => void;
  lastPaste: PasteReport | null;
  /**
   * §2.2 — how many LOCKED rows the last bulk write (fill down/right/series, Cut, Delete over a
   * range) left alone, and when. ⚠ Found by the docs capture: those paths wrote straight through a
   * lock that `setCell` and paste respected. The store refuses; the grid SAYS so — "a visible state,
   * not a silent failure" — by watching this.
   */
  lockSkipped: { rows: number; at: number } | null;
  clearPasteReport: () => void;

  /**
   * A fresh schedule-enabled sheet.
   *
   * ⚠⚠ **`seedRows` DEFAULTS TO NONE, AND THE DOOR A PERSON USES PASSES 10.** Decided 2026-09-14:
   * a new schedule starts with about ten empty rows rather than a completely empty sheet, because
   * there was no easy way to add a cell without one already on the screen — a real
   * chicken-and-egg, because rows are inserted RELATIVE to a row and a blank sheet offers none.
   * ▶ The primitive stays blank because ten test files call it and then index from `rows[0]`;
   * `file.new` passes the seed, so both user doors get it and no fixture shifts underneath.
   */
  newSheet: (seedRows?: number, projectStart?: string) => void;
  /**
   * §18.4 — open a schedule MADE FROM A TEMPLATE as a new, unsaved document. The same reset as
   * `newSheet` (no path, no undo, a fresh view, no comments or history); only the sheet differs.
   * The sheet comes from `model/scheduleTemplate.ts`'s `instantiateTemplate`.
   */
  newFromTemplate: (sheet: Sheet) => void;
  save: () => Promise<void>;
  saveAs: () => Promise<void>;
  openFile: () => Promise<void>;
  /**
   * §19 — open a document as a NEW, UNSAVED one: a restored backup. No path, dirty, so nothing is
   * written anywhere until somebody chooses where — the file it was a backup of is never touched.
   */
  openAsNew: (opened: files.OpenedFile, name: string) => void;
  /** ROADMAP 2.10 — open a remembered path with no dialog. */
  /** ⚠ `canAsk: false` at launch — a browser may only ask to reopen a file from a click. */
  openRecent: (path: string, opts?: { canAsk?: boolean }) => Promise<void>;
  clearIoError: () => void;

  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

/**
 * A working-day predicate covering the window a fill could plausibly reach.
 *
 * ⚠ **Compiled around the SOURCE date, not the sheet's current span.** Dragging
 * a date series past the end of the programme is exactly when someone extends
 * it, and a calendar that stopped at today's finish would report every day
 * beyond it as non-working — bunching the whole series onto one date.
 */
function workingDayPredicate(
  sheet: Sheet,
  columnIds: ColumnId[],
  rowIds: RowId[],
  byId: Map<RowId, Sheet["rows"][number]>,
): ((day: number) => boolean) | undefined {
  const span = 366 * 10;
  let anchorDay: number | null = null;
  outer: for (const id of [...rowIds].reverse()) {
    for (const c of columnIds) {
      const v = byId.get(id)?.cells[c];
      if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
        try {
          anchorDay = toDayIndex(v);
          break outer;
        } catch {
          /* not a date after all */
        }
      }
    }
  }
  if (anchorDay === null) {
    try {
      anchorDay = toDayIndex(sheet.schedule.projectStart ?? "2026-01-01");
    } catch {
      return undefined;
    }
  }
  const cal = compileCalendars([DEFAULT_CALENDAR], anchorDay - span, anchorDay + span).get(
    DEFAULT_CALENDAR.id,
  );
  return cal ? (d: number) => cal.isWorking(d) : undefined;
}

function recompute(sheet: Sheet): ScheduleResult | null {
  return scheduleSheet(sheet);
}

/**
 * §4.3's calculation gate — the schedule, and whether it is now out of date.
 *
 * ⚠⚠ **`spec.md` §4.3: "Calculation runs on change by default; a per-sheet
 * manual calculation mode with an explicit Recalculate command exists for bulk
 * editing."** `sheet.schedule.autoCalculate` has carried that flag since the
 * schema was written and was read by NOTHING and written by NOTHING — one of
 * three such fields the 2026-08-20 schema sweep found, and the only one with a
 * spec behind it. `Schedule ▸ Recalculate` was greyed for the same reason, and
 * greyed honestly.
 *
 * ⚠⚠ **Returns BOTH values together because they must never disagree.** A
 * derived result held back without the staleness flag set is a schedule that
 * lies quietly — dates on screen that no longer follow from the rows above
 * them, which is the failure this whole product exists to refuse. One function,
 * spread into the caller, so a site cannot take one and forget the other.
 *
 * ⚠ With NO previous result it computes even in manual mode. Opening a file or
 * starting a sheet in manual mode must show dates; there is nothing to hold
 * back, and an empty Gantt would read as a programme with no logic.
 */
function gated(
  sheet: Sheet,
  previous: ScheduleResult | null,
): { derived: ScheduleResult | null; scheduleStale: boolean; blockedByCycles: Cycle[] | null } {
  if (!sheet.schedule.autoCalculate && previous) {
    return { derived: previous, scheduleStale: true, blockedByCycles: null };
  }
  const next = recompute(sheet);

  /**
   * §4.4 — *"the affected rows are highlighted and **the last-valid dates
   * retained**"*. The engine returns `tasks: new Map()` on a cycle, so adopting
   * its result blanks every date on the programme. **Hold the last GOOD result
   * instead and say why.**
   *
   * ⚠⚠ **Only when the previous result was itself sound.** Retaining a result
   * that was already blocked would pin the first cycle's dates forever and let
   * each later edit look harmless. `previous.cycles.length === 0` is the guard,
   * and it is the difference between *last valid* and *last seen*.
   *
   * ⚠ With no sound previous result there is nothing to retain, so the empty
   * result is adopted — the same reasoning the manual-mode branch above already
   * uses for a first calculation. **A blank Gantt with a named cycle beats a
   * blank Gantt with nothing.**
   */
  // ⚠ `recompute` answers null where the sheet has no schedule at all. Nothing
  // to retain and nothing to block on.
  if (!next) return { derived: null, scheduleStale: false, blockedByCycles: null };

  if (next.cycles.length > 0 && previous && previous.cycles.length === 0) {
    return { derived: previous, scheduleStale: false, blockedByCycles: next.cycles };
  }
  return {
    derived: next,
    scheduleStale: false,
    blockedByCycles: next.cycles.length > 0 ? next.cycles : null,
  };
}

/**
 * ROADMAP 2.10's recent-files list, fed from the two places a path appears.
 *
 * ⚠ **Desktop only, and that is not a capability nicety — it is correctness.**
 * On the web `saveAs` returns a FILENAME, not a path, because a browser download
 * has no path to return. Remembering one would build a menu whose every entry
 * throws "a browser cannot open by path" when clicked. An honest empty list
 * beats a list of items that all fail.
 */
function rememberFile(path: string, sheet?: Pick<Sheet, "id">): void {
  if (!hasTauri()) {
    // ⚠ The web has no paths: a file it can reopen is a kept File System Access handle, recorded
    //   by its key with the file's NAME shown (owner's ruling 2026-09-23, WEB_PARITY.md #5).
    const key = sheet ? files.webRecentKeyFor(sheet) : null;
    if (key) useRecentFilesStore.getState().record({ path: key, name: path.split(/[\\/]/).pop() || path });
    return;
  }
  const name = path.split(/[\\/]/).pop() || path;
  useRecentFilesStore.getState().record({ path, name });
}

function recomputeFormulas(sheet: Sheet): EvaluationResult {
  return evaluateSheet(sheet);
}

/** True when `candidate` is inside `rowId`'s subtree — the move-into-self guard. */
/**
 * One remote row, placed by its KEY — the shared half of `applyRemoteRow` and
 * `applyRemoteRows`.
 *
 * Returns the SAME array when nothing changed, so a caller can tell a no-op from a
 * write without comparing contents.
 */
function placeRemoteRow(
  rows: Row[],
  { rowId, parentId, order }: { rowId: RowId; parentId: RowId | null; order: string },
): Row[] {
  const at = rows.findIndex((r) => r.id === rowId);
  const existing = at >= 0 ? rows[at]! : undefined;
  if (existing && existing.parentId === parentId && existing.order === order) return rows;

  // ⚠ The row is placed against the sheet WITHOUT it — otherwise it is its own
  // sibling, and the index it clears is the one it already occupies.
  const rest = at >= 0 ? [...rows.slice(0, at), ...rows.slice(at + 1)] : [...rows];
  const row: Row = existing
    ? { ...existing, parentId, order }
    : { id: rowId, parentId, order, cells: {} };
  // ⚠ Only the row moves; its children keep their array slots. That leaves the
  // subtree non-contiguous, which the renderer does not care about — `arrange` walks
  // the tree — and which `insertionIndexFor` is built to tolerate. Dragging the
  // descendants along would be a second reordering nobody asked for.
  const index = insertionIndexFor(rest, row);
  return [...rest.slice(0, index), row, ...rest.slice(index)];
}

function isDescendant(rows: Row[], rowId: RowId, candidate: RowId): boolean {
  return descendantsOf(rows, rowId).some((r) => r.id === candidate);
}

/**
 * What a vertical fill WOULD write, per column — `spec.md` §3.2.
 *
 * ⚠⚠ **Extracted so the drag PREVIEW and the commit cannot disagree.** The
 * preview outlines cells and now shows the values that will land in them; if it
 * computed those itself the two would be free to diverge exactly where it
 * matters — a preview promising `Zone 3` and writing `Zone 2` is worse than no
 * preview, because it is believed. The rule `model/linkStyle.ts` and
 * `render/gantt/progressLine.ts` were both extracted under.
 *
 * ⚠ Derived columns are skipped HERE rather than at either call site (A5):
 * filling Start or Total float writes a value the next recalculation silently
 * discards, which looks like the fill failing at random — and a preview showing
 * it would be advertising that failure.
 */
export function planFillSeries(
  sheet: Sheet,
  columnIds: ColumnId[],
  sourceRowIds: RowId[],
  targetRowIds: RowId[],
  calendarDays: boolean,
): Map<ColumnId, CellValue[]> {
  const byId = new Map(sheet.rows.map((r) => [r.id, r]));
  const isWorkingDay = workingDayPredicate(sheet, columnIds, sourceRowIds, byId);
  const out = new Map<ColumnId, CellValue[]>();
  for (const columnId of columnIds) {
    const column = sheet.columns.find((c) => c.id === columnId);
    if (!column || isDerivedColumn(column)) continue;
    const source = sourceRowIds.map((id) => byId.get(id)?.cells[columnId] ?? null);
    out.set(columnId, fillValues(source, targetRowIds.length, { calendarDays, isWorkingDay }, column));
  }
  return out;
}

/**
 * How deep inside `runAsOneStep` we are — so a nested call joins the outer step rather than closing
 * its own. ⚠ Module state rather than store state: it is not something any renderer should see.
 */
let batchDepth = 0;

/** What a committed edit hands its listeners: the sheet and the engine's result, before and after. */
export type CommitListener = (before: Sheet, after: Sheet, derivedBefore: ScheduleResult | null, derivedAfter: ScheduleResult | null) => void;
const commitListeners = new Set<CommitListener>();

/**
 * Hear every COMMITTED edit — §11's data-driven triggers "run after each committed edit".
 *
 * ⚠⚠ **`commit` and paste only — never undo, redo, a remote op or opening a file.** Those change the
 * sheet without anybody editing it: an automation that re-fired on undo would re-do the thing just
 * undone, and one that fired on open would treat every row in the file as "added". A store
 * SUBSCRIPTION cannot tell those apart; this can, because only the edit paths call it.
 */
export function onCommitted(listener: CommitListener): () => void {
  commitListeners.add(listener);
  return () => void commitListeners.delete(listener);
}

function notifyCommitted(before: Sheet, after: Sheet, derivedBefore: ScheduleResult | null, derivedAfter: ScheduleResult | null): void {
  for (const l of [...commitListeners]) {
    try {
      l(before, after, derivedBefore, derivedAfter);
    } catch (e) {
      // ⚠ A listener's failure must not become the EDIT's failure — the edit has already landed.
      console.error("commit listener failed", e);
    }
  }
}

/**
 * `target` with `current`'s run history — undo and redo move the sheet, never the log.
 * ⚠ And `current`'s look-ahead settings: choosing a window is not an edit, so undoing a cell edit
 * must not snap the look-ahead back to the length it had then (`setLookAheadSettings`).
 *
 * ⛔ **Only within the SAME schedule.** Opening the Worked example goes through `setSheet`, an
 * undoable commit, so the undo stack can step from one schedule to another — and carrying across
 * that step handed schedule A the demo's run log and look-ahead window, to be saved into A's file.
 * A different sheet id is a different schedule (`replacingDocument` asks the same question here),
 * and the restored one keeps its own. ⚠ The id, not `documentEpoch`: an entry on the undo stack
 * carries no epoch, and every door that keeps the id (`openAsNew`) clears the stack.
 */
function carryRuns(target: Sheet, current: Sheet): Sheet {
  if (target.id !== current.id) return target;
  if (target.automationRuns === current.automationRuns && target.lookAhead === current.lookAhead) return target;
  return { ...target, automationRuns: current.automationRuns, lookAhead: current.lookAhead };
}

/**
 * §2.2 — the rows a bulk write may touch: every id not in the sheet's lock list. ⚠ One reading, used by every
 * fill and clear path, so a sixth path cannot be the one that forgets.
 */
function unlockedOnly<T extends string>(sheet: Sheet, rowIds: readonly T[]): { allowed: Set<string>; skipped: number } {
  const locked = new Set<string>(sheet.lockedRows ?? []);
  const allowed = new Set<string>();
  let skipped = 0;
  for (const id of rowIds) {
    if (locked.has(id)) skipped++;
    else allowed.add(id);
  }
  return { allowed, skipped };
}

/**
 * A store write whose ROWS changed, with the selection moved off any row it named that is gone —
 * `survivingSelection`'s rule (fixed 2026-10-07: after Undo of an inserted row the detail pane went
 * on describing the deleted row). Applied in `set` below, so undo, redo, delete, a collaborator's
 * delete and any write still to come all reach it without remembering to.
 *
 * ⚠ The order the view SHOWED before the change (`displayOrder`, read before React re-renders), so
 * "the row above" is the one the person was looking at, sorted or filtered.
 */
export function keepSelectionOnRows(before: SheetState, patch: Partial<SheetState>): Partial<SheetState> {
  const rows = patch.sheet?.rows;
  if (!rows || rows === before.sheet.rows) return patch;
  const sel = patch.selection ?? before.selection;
  const named = [sel.rowId, sel.anchorRowId, ...(sel.rows ?? [])].filter((id): id is RowId => !!id);
  if (named.length === 0) return patch;
  const alive = new Set<string>(rows.map((r) => r.id as string));
  if (named.every((id) => alive.has(id as string))) return patch;
  const fixed = survivingSelection(sel, alive, displayOrder(before.sheet), before.sheet.rows.map((r) => r.id as string));
  return fixed === sel ? patch : { ...patch, selection: fixed };
}

export const useSheetStore = create<SheetState>((rawSet, get) => {
  /**
   * The store's ONE write. ⚠ Wrapped so a change of the rows can never leave the selection naming a
   * row that is gone — `keepSelectionOnRows`, in the same write, so nothing ever sees the stale one.
   */
  const set = ((partial: SheetState | Partial<SheetState> | ((s: SheetState) => SheetState | Partial<SheetState>), replace?: boolean) => {
    const before = get();
    const patch = typeof partial === "function" ? partial(before) : partial;
    (rawSet as (p: Partial<SheetState>, r?: boolean) => void)(keepSelectionOnRows(before, patch), replace);
  }) as typeof rawSet;
  /** Every mutation goes through here, so undo can never be forgotten. */
  /**
   * §7.4's triangle, applied to a row whose assignments just changed.
   *
   * ⚠⚠ **This is the ONE place in §7 that writes a date-bearing cell.**
   * `model/assignment.ts` and `model/resource.ts` both said nothing in §7
   * reaches the CPM passes; Fixed Work is what ends that, and it does so by
   * rewriting the duration cell so the bridge and both passes see it exactly as
   * they would a typed edit. There is no second path into the engine.
   *
   * ⚠ Returns the sheet unchanged for every mode but Fixed Work, and for each of
   * `durationAfterUnitsChange`'s refusals. `commit` compares by identity and
   * skips the undo entry when nothing moved, so an ordinary assignment on a
   * default row costs nothing.
   */
  const applyTriangle = (
    sheet: Sheet,
    rowId: RowId,
    before: Assignment[],
    after: Assignment[],
  ): Sheet => {
    const typeCol = findSystemColumn(sheet.columns, "durationType");
    const durationCol = findSystemColumn(sheet.columns, "duration");
    if (!typeCol || !durationCol) return sheet;

    const row = sheet.rows.find((r) => r.id === rowId);
    if (!row) return sheet;

    /**
     * ⚠ NOT short-circuited for the other two modes. §7.4's table gives them a
     * consequence too — "Fixed Duration — Duration holds. Changing units changes
     * WORK" — and bailing here left the Work column written only on Fixed Work
     * rows and silently stale, but authoritative-looking, on every other.
     * `durationAfterUnitsChange` decides what each mode does.
     */
    const type = toDurationType(row.cells[typeCol.id]);

    const current = row.cells[durationCol.id];
    if (current === undefined || current === null || current === "") return sheet;
    const duration = parseDuration(current as string | number, hoursPerDayOf(sheet.schedule));

    /**
     * ⚠ The row's own start, falling back to the project's. The date matters
     * only for an HOURS assignment, where `demandOf` resolves the resource's
     * `hoursPerDay` in force on it — §7.1's non-retroactive rule one layer down.
     * A percent or headcount assignment reads the same on any date.
     */
    const startCol = findSystemColumn(sheet.columns, "start");
    const date =
      (startCol && (row.cells[startCol.id] as string)) || sheet.schedule.projectStart || "2000-01-01";

    const pool = useResourcePoolStore.getState().pool;
    const resolve = (id: string) => resolveResource(pool, id);

    const workCol = findSystemColumn(sheet.columns, "work");
    const storedWork = workCol ? Number(row.cells[workCol.id]) : NaN;

    const moved = durationAfterUnitsChange({
      type,
      durationDays: duration.days,
      unitsBefore: drivingUnits(before, resolve, date),
      unitsAfter: drivingUnits(after, resolve, date),
      storedWork: Number.isFinite(storedWork) ? storedWork : null,
    });
    if (!moved) return sheet;

    /**
     * ⚠ The WORK is recorded even when the duration does not move — that is what
     * the first assignment on a row does, and what makes the round trip exact.
     * Re-deriving it from a rounded duration is the compounding bug
     * `engine/triangle.ts` records.
     */
    const cells: Record<string, unknown> = { ...row.cells };
    if (workCol) cells[workCol.id] = moved.workDays;
    if (moved.durationDays !== null) {
      // ⚠ Written through `formatDuration`, never as a bare number — the cell
      // stores the canonical STRING ("5d") and `bridge.ts` parses it. A number
      // here reads back as a duration nobody typed.
      cells[durationCol.id] = formatDuration({ ...duration, days: moved.durationDays });
    }

    return {
      ...sheet,
      rows: sheet.rows.map((r) =>
        r.id === rowId ? { ...r, cells: cells as typeof r.cells } : r,
      ),
    };
  };

  /**
   * §7.4's other two edges, after a Duration or Work cell was edited.
   *
   * ⚠ Runs on `setCell` only. `setCells` (paste, fill, a drag) is deliberately
   * NOT hooked: those write many cells across many rows, and re-closing the
   * triangle per cell would turn one paste into a cascade of duration rewrites
   * nobody asked for. §3.2's paste already reports what it coerced; a paste that
   * also silently re-planned the programme would be a worse surprise than a
   * stale Work figure, which the next assignment corrects.
   */
  const closeTriangleAfterEdit = (sheet: Sheet, rowId: RowId, columnId: ColumnId): Sheet => {
    const durationCol = findSystemColumn(sheet.columns, "duration");
    const workCol = findSystemColumn(sheet.columns, "work");
    const typeCol = findSystemColumn(sheet.columns, "durationType");
    if (!durationCol || !workCol || !typeCol) return sheet;

    const edited =
      columnId === durationCol.id ? "duration" : columnId === workCol.id ? "work" : null;
    if (!edited) return sheet;

    const row = sheet.rows.find((r) => r.id === rowId);
    if (!row) return sheet;

    const raw = row.cells[durationCol.id];
    if (raw === undefined || raw === null || raw === "") return sheet;
    const duration = parseDuration(raw as string | number, hoursPerDayOf(sheet.schedule));

    const startCol = findSystemColumn(sheet.columns, "start");
    const date =
      (startCol && (row.cells[startCol.id] as string)) || sheet.schedule.projectStart || "2000-01-01";
    const pool = useResourcePoolStore.getState().pool;
    const units = drivingUnits(
      sheet.assignments[rowId] ?? [],
      (id) => resolveResource(pool, id),
      date,
    );

    const editedWork = Number(row.cells[workCol.id]);
    const closed = closeTriangle({
      type: toDurationType(row.cells[typeCol.id]),
      edited,
      durationDays: duration.days,
      editedWork: Number.isFinite(editedWork) ? editedWork : null,
      units,
    });
    if (!closed) return sheet;

    const cells: Record<string, unknown> = { ...row.cells, [workCol.id]: closed.workDays };
    if (closed.durationDays !== null) {
      cells[durationCol.id] = formatDuration({ ...duration, days: closed.durationDays });
    }
    // ⚠ Identity is what `commit` reads to decide there was a change, so an edit
    // that closes to exactly what was already there must not mint a new row.
    if (
      cells[workCol.id] === row.cells[workCol.id] &&
      cells[durationCol.id] === row.cells[durationCol.id]
    ) {
      return sheet;
    }

    return {
      ...sheet,
      rows: sheet.rows.map((r) => (r.id === rowId ? { ...r, cells: cells as typeof r.cells } : r)),
    };
  };

  /** §2.2 — record that a bulk write left locked rows alone; `at` only has to change, so the grid re-reads it. */
  const noteLockSkipped = (rows: number) => {
    if (rows > 0) set({ lockSkipped: { rows, at: (get().lockSkipped?.at ?? 0) + 1 } });
  };

  /**
   * ⛔⛔ **EVERY DOOR THAT REPLACES THE SCHEDULE CALLS THIS FIRST** — `setSheet` (when the sheet is a
   * different one), `replaceSheet`, `newSheet`, `openFile`, `openRecent`, `openAsNew`.
   *
   * §5.5's look-ahead mode is about the schedule it was opened on. Opening the worked example or a
   * file with it showing left the banner up over a different programme, the dock still bent to the
   * look-ahead's surface, and the panel's export message talking about the old file
   * (2026-10-03). So the mode is left HERE, at the source, the way Exit leaves it — the dock and the
   * divider put back — rather than in each action, where the next door added would forget.
   *
   * ⚠ The doors that build a fresh view (`freshView`) would clear `showing` anyway; what they lost
   * was the DOCK, which only the captured `restoreDock` can put back. The doors that keep the view
   * (`setSheet`, `replaceSheet`) lost everything. ⚠ The step goes too: it is where you were looking
   * in THAT programme.
   *
   * ⛔ **The SELECTION goes too, onto the incoming sheet's first cell** (2026-10-06). `setSheet` and
   * `replaceSheet` kept the selection that pointed into the sheet they replaced — for the Worked
   * example and every import, the empty scaffolding behind the start screen — so Insert ▸ Column…
   * asked `column.insert` for "the right of" a column id that no longer existed and was refused
   * ("No column … on this sheet"). The doors that set their own selection afterwards still do.
   */
  const replacingDocument = (incoming: Sheet) => {
    const was = get().view.lookAhead.showing;
    set((s) => ({
      documentEpoch: s.documentEpoch + 1,
      selection: { rowId: incoming.rows[0]?.id ?? null, columnId: incoming.columns[0]?.id ?? null },
      editing: false,
      view: {
        ...s.view,
        lookAhead: { offsetWeeks: 0, showing: null },
        // ⚠ The trace too: it names a row of THAT programme (`ViewState.trace`).
        trace: null,
        ...(was && was.restoreSplit !== null ? { splitRatio: was.restoreSplit } : {}),
      },
    }));
    if (was?.restoreDock) applyDock(was.restoreDock);
  };

  /**
   * Open a NEW, unsaved document — `newSheet`'s reset, shared with `newFromTemplate` so the two doors
   * cannot drift apart.
   *
   * ⛔ **Comments and history are cleared here**, and until 2026-10-03 they were NOT: File ▸ New left
   * the previous programme's threads and change log in their stores, and the next Save wrote them
   * into the new file — another job's conversation, attached to row ids that do not exist on this
   * one. A schedule made from a template must start with neither (§18.4, `scheduleTemplate.ts`).
   */
  const openNewDocument = (seeded: Sheet) => {
    useHistoryStore.getState().load([], 0);
    useCommentsStore.getState().load([]);
    replacingDocument(seeded);
    set({
      sheet: seeded,
      // ⚠ File ▸ New opens a document — the start screen must go.
      documentOpen: true,
      /**
       * ⚠ `null`, not the current result — belt and braces HERE, and said so
       * rather than left looking load-bearing: `createScheduleSheet()` always
       * carries `autoCalculate: true`, so the gate would recompute whatever it
       * was passed. The equivalent `null` on the OPEN path below is the one
       * that matters, because a stored `.ammg` CAN be in manual mode and
       * inheriting there would put the previous project's dates on it.
       */
      ...gated(seeded, null),
      formulas: recomputeFormulas(seeded),
      /**
       * ⚠ The FIRST seeded row, not nothing. A new schedule with ten rows and no selection still
       * makes you click before you can type — which is most of the friction reported. With
       * no seed this is `null` exactly as before, so the blank primitive is unchanged.
       */
      selection: { rowId: seeded.rows[0]?.id ?? null, columnId: seeded.columns[0]?.id ?? null },
      /**
       * ⚠⚠ **The view is reset too, and it was NOT until 2026-08-14.**
       * `newSheet` cleared the sheet, the selection and the undo stack and left
       * `view` untouched, so a search, filter, grouping and sort from the
       * PREVIOUS programme survived File ▸ New. Driven: with a search of
       * "Excavate" set, a new sheet plus one row called "Site setup" rendered
       * **nothing** — one row in the model, zero on screen. To a person that
       * is "I made a new file, added a row, and it vanished."
       *
       * ⚠ `sort` and `groupBy` were worse than invisible: both key on
       * a COLUMN ID from a sheet that no longer exists, so they pointed at a
       * dead column rather than merely at the wrong one.
       *
       * ⚠ Distinct from `applyView`, which deliberately carries `collapsed`
       * across — that is "where you are in THIS sheet". Here there is no
       * previous sheet to be anywhere in.
       */
      view: freshView(),
      path: null,
      dirty: false,
      past: [],
      future: [],
      lastPaste: null,
    });
  };

  /** See `frozenOnUndo`. */
  const restoreFrozen = (pair: { from: number; to: number } | undefined) => {
    if (pair && get().view.frozenColumnCount === pair.from) {
      set((s) => ({ view: { ...s.view, frozenColumnCount: pair.to } }));
    }
  };

  const commit = (mutate: (sheet: Sheet) => Sheet) => {
    const { sheet, past, derived: derivedBefore } = get();
    const mutated = mutate(sheet);
    if (mutated === sheet) return;
    // ⚠ **D14's invariant is restored HERE, at the one place every local mutation
    // passes through**, rather than in each of `addRow` / `indent` / `outdent` /
    // `moveRow`. Each of those does compute the key it means — the intent belongs
    // where the edit is — but a structural edit can invalidate a key it never
    // touched (outdent moves a row into a sibling set it was never in; a block move
    // carries children past their cousins), and a mutation added later would not
    // know it had to. A repair that runs once, where the array is finally settled,
    // cannot be forgotten by code that does not exist yet.
    //
    // ⚠ It returns the SAME array when nothing needed re-keying, so this costs one
    // pass and no allocation on an ordinary `setCell`.
    // ⚠ And `sheet.rows` lets it skip even that pass when the edit moved nothing and the
    // rows before it were already proved settled — see `SETTLED` in `model/rowOrder.ts`.
    const rows = reconcileOrders(mutated.rows, sheet.rows);
    const next = rows === mutated.rows ? mutated : { ...mutated, rows };
    set({
      sheet: next,
      // §4.3's gate — see `gated`. In manual mode this HOLDS the last result and
      // flags it, rather than recomputing.
      ...gated(next, get().derived),
      formulas: recomputeFormulas(next),
      // ⚠ Inside `runAsOneStep` this push is provisional: the step's end REPLACES the stack with one entry.
      past: [...past, sheet].slice(-UNDO_LIMIT),
      future: [],
      dirty: true,
    });
    notifyCommitted(sheet, next, derivedBefore, get().derived);
  };

  /**
   * The view a sheet starts with.
   *
   * ⚠ A FUNCTION, not a constant: `collapsed` and `collapsedGroups` are `Set`s,
   * and a shared instance would let one sheet's folded rows follow the next one.
   *
   * ⚠⚠ Extracted 2026-08-14 because `newSheet` reset the sheet, the selection and
   * the undo stack and **left the view alone** — see its own note.
   */
  function freshView() {
    /**
     * §18.2.1's Grid ▸ Rows and columns, scoped *"User (view may override)"*.
     *
     * ⚠ Read HERE rather than baked in at module load, so a person who changes
     * the default gets it on their next new sheet without a relaunch.
     *
     * ⚠⚠ **The EFFECTIVE settings**, so a workspace standard reaches a new view
     * the same way it reaches everything else — `state/settingsStore.ts`
     * resolves §18.1 at the source and this store does not need to know it.
     */
    const grid = useSettingsStore.getState().settings.grid;
    return {
      search: "",
      sort: [] as { columnId: ColumnId; dir: "asc" | "desc" }[],
      flatten: false,
      frozenColumnCount: grid.frozenColumnCount,
      collapsed: new Set<RowId>(),
      collapsedGroups: new Set<string>(),
      // §3.4 — no levels is no grouping. ⚠ A LIST, so "not grouped" and "grouped
      // by one thing" are the same shape and no site has to test for undefined.
      groupBy: [] as ColumnId[],
      linkMode: "all" as const,
      criticalOnly: false,
      highlightCritical: false,
      trace: null as TraceState | null,
      timescale: null,
      barLabels: BarLabelsSchema.parse({}),
      // ⚠ `clampRowHeight` rather than the raw value: the schema bounds and the
      // store's clamp are the same numbers today, and a settings file written
      // by a later build must not put a row height the renderer cannot draw
      // into a view.
      rowHeight: clampRowHeight(grid.rowHeight),
      splitRatio: null,
      underlays: [],
      lookAhead: { offsetWeeks: 0, showing: null } as LookAheadViewState,
    };
  }

  /**
   * ⛔⛔ **THE WORKED EXAMPLE IS NO LONGER WHAT YOU LAND ON** (2026-09-14). It used to be
   * `demoSheet()`, so every launch opened a programme nobody asked for and closing a document
   * dropped you back into it — the behaviour Draft was told to remove: closing a drawing there
   * opened a new blank drawing by itself.
   *
   * ⚠ An EMPTY scheduled sheet still exists here because `sheet` is non-nullable by ruling. Nothing
   * renders it while `documentOpen` is false; it is scaffolding, not a document. ⚠ The demo is
   * still reachable — deliberately, through `file.openDemo` — so the worked example is a CHOICE
   * rather than a default.
   */
  const initial = createScheduleSheet();
  return {
    sheet: initial,
    documentOpen: false,
    documentEpoch: 0,
    ...gated(initial, null),
    formulas: recomputeFormulas(initial),
    selection: { rowId: initial.rows[0]?.id ?? null, columnId: initial.columns[0]?.id ?? null },
    editing: false,
    pendingEdit: false,
    view: freshView(),
    path: null,
    dirty: false,
    ioError: null,
    past: [],
    future: [],

    select: (rowId, columnId) =>
      set({
        selection: { rowId, columnId, anchorRowId: rowId, anchorColumnId: columnId },
        editing: false,
      }),
    extendSelection: (rowId, columnId) =>
      set((s) => ({
        // ⚠ Without `rows`: Shift extends the RANGE from its anchor, and rows picked one at a time
        // before it are let go — the desktop convention, and what makes "extend" mean one thing.
        selection: {
          rowId,
          columnId,
          anchorRowId: s.selection.anchorRowId ?? s.selection.rowId,
          anchorColumnId: s.selection.anchorColumnId ?? s.selection.columnId,
        },
        editing: false,
      })),
    setSelection: (selection) => set({ selection, editing: false }),
    setSearch:(search) => set((s) => ({ view: { ...s.view, search } })),
    setFlatten: (flatten) => set((s) => ({ view: { ...s.view, flatten } })),

    toggleFilter: () => {
      const v = get().view;
      if (v.filter && v.filter.conditions.length > 0) {
        set((s2) => ({ view: { ...s2.view, filter: undefined, suspendedFilter: v.filter } }));
        return "suspended";
      }
      if (v.suspendedFilter && v.suspendedFilter.conditions.length > 0) {
        set((s2) => ({ view: { ...s2.view, filter: v.suspendedFilter, suspendedFilter: undefined } }));
        return "restored";
      }
      // ⚠ Reported rather than silent (invariant 8): with nothing to toggle the
      // caller can tell "no filter here" from "the call did nothing".
      return "nothing";
    },

    setCompareBaseline: (baselineId) =>
      set((s) => ({ view: { ...s.view, compareBaselineId: baselineId } })),

    setFilter: (filter) =>
      set((s) => ({
        view: {
          ...s.view,
          // An empty condition list is not a filter — keeping one would leave the
          // toolbar claiming the sheet is filtered while every row shows.
          filter: filter && filter.conditions.length > 0 ? filter : undefined,
          /**
           * ⚠⚠ **Setting a filter always drops a SUSPENDED one**, and clearing
           * one especially. Otherwise §3.4's "show every row again" would leave
           * a ghost that `Mod+Shift+L` restores — a filter the person had
           * cleared coming back from nowhere.
           *
           * ⚠ Here rather than in `view.clearFilter` so BOTH doors get it: the
           * action and `ViewsPanel`'s own Clear button both go through this
           * setter, and a rule enforced at one door is this codebase's most
           * frequent defect.
           */
          suspendedFilter: undefined,
        },
      })),

    /**
     * Replace the grouping levels — §3.4's "group by one or more columns".
     *
     * ⚠⚠ **Whole list in, whole list out.** An `addLevel`/`removeLevel` pair
     * would put the ORDER of the levels — which is the entire semantics of
     * multi-level grouping — in two places at once, and the panel that reorders
     * them would be the copy that drifts.
     *
     * ⚠ **Ungroupable columns are dropped, not refused.** §3.4 allows four
     * column types and `isGroupable` is the one authority; a level naming a text
     * column would make one group per row, which is a list with extra lines.
     * ▶ Refusing the whole call instead would make an agent's "group by trade and
     * notes" do nothing at all, with the good half discarded for the bad.
     *
     * ⚠ And duplicates are dropped: grouping by Trade inside Trade makes a level
     * where every group holds exactly one group.
     */
    setGroupBy: (columnIds) =>
      set((s) => {
        const seen = new Set<string>();
        const levels: ColumnId[] = [];
        for (const id of columnIds ?? []) {
          const column = s.sheet.columns.find((c) => c.id === id);
          if (!column || !isGroupable(column) || seen.has(id)) continue;
          seen.add(id);
          levels.push(id);
        }
        /*
         * ⚠ Folded groups are dropped with the levels. `collapsedGroups` holds
         * COMPOSITE keys built from the old levels; kept across a regroup they
         * match nothing, and the one case where they DO match — regrouping back
         * to the same columns — restores a fold the author cannot see the cause
         * of. Same reason a saved view does not carry it.
         */
        return { view: { ...s.view, groupBy: levels, collapsedGroups: new Set<string>() } };
      }),

    setCollapsed: (collapsed) => set((s) => ({ view: { ...s.view, collapsed } })),

    toggleGroupCollapsed: (key) =>
      set((s) => {
        // ⚠ A NEW Set every time. Mutating in place leaves the reference equal,
        // and zustand's selectors compare by identity — the row model would not
        // rebuild and the group would appear not to collapse at all.
        const next = new Set(s.view.collapsedGroups);
        if (!next.delete(key)) next.add(key);
        return { view: { ...s.view, collapsedGroups: next } };
      }),

    setBarOverride: (rowId, format) =>
      commit((sheet) => {
        const next = { ...sheet.barOverrides };
        if (format === null || Object.keys(format).length === 0) {
          if (!(rowId in next)) return sheet;
          delete next[rowId];
        } else {
          next[rowId] = format;
        }
        return { ...sheet, barOverrides: next };
      }),

    setBarOverrides: (overrides) =>
      commit((sheet) => (overrides === sheet.barOverrides ? sheet : { ...sheet, barOverrides: overrides })),

    setLinkMode: (linkMode) => set((s) => ({ view: { ...s.view, linkMode } })),
    setCriticalOnly: (criticalOnly) => set((s) => ({ view: { ...s.view, criticalOnly } })),
    setHighlightCritical: (highlightCritical) => set((s) => ({ view: { ...s.view, highlightCritical } })),
    setTrace: (trace) => set((s) => ({ view: { ...s.view, trace } })),
    setTimescale: (timescale) => set((s) => ({ view: { ...s.view, timescale } })),
    setUnderlays: (underlays) => set((s) => ({ view: { ...s.view, underlays } })),

    setRowHeight: (px) =>
      set((s) => ({ view: { ...s.view, rowHeight: clampRowHeight(px) } })),

    // ⚠ `null` passes through rather than clamping to the default number: the
    // field's null means "the default", and storing 0.45 instead would make a
    // view that never touched the divider indistinguishable from one deliberately
    // saved at 0.45 — and `applyView`'s `?? null` reads the difference.
    setSplitRatio: (ratio) =>
      set((s) => ({ view: { ...s.view, splitRatio: ratio === null ? null : clampSplitRatio(ratio) } })),

    setLookAheadSettings: (patch) => {
      const current = LookaheadSettingsSchema.parse(get().sheet.lookAhead ?? {});
      // ⚠ Parsed WHOLE, so a bad field throws here and nothing is half-written.
      const next = LookaheadSettingsSchema.parse({ ...current, ...patch });
      if (JSON.stringify(next) !== JSON.stringify(current)) {
        set((s) => ({ sheet: { ...s.sheet, lookAhead: next }, dirty: true }));
      }
      return next;
    },

    stepLookAhead: (weeks, absolute) => {
      const v = get().view.lookAhead;
      // ⚠ Bounded at a year either way: past that it is not a look-AHEAD, and a runaway button
      // press should not walk the window off the end of the programme into nowhere.
      const raw = Math.trunc(absolute ? weeks : v.offsetWeeks + weeks);
      const offsetWeeks = Math.max(-52, Math.min(52, raw));
      set((s) => ({ view: { ...s.view, lookAhead: { ...s.view.lookAhead, offsetWeeks } } }));
      return offsetWeeks;
    },

    showLookAhead: (showing) =>
      set((s) => ({
        view: {
          ...s.view,
          // ⚠ Already showing: keep what the FIRST show put aside. Switching Gantt → Calendar
          // must still exit to the view from before either, not to the Gantt look-ahead.
          lookAhead: { ...s.view.lookAhead, showing: s.view.lookAhead.showing ? { ...showing, restoreDock: s.view.lookAhead.showing.restoreDock, restoreSplit: s.view.lookAhead.showing.restoreSplit } : showing },
        },
      })),

    exitLookAhead: () => {
      const was = get().view.lookAhead.showing;
      if (!was) return null;
      set((s) => ({
        view: {
          ...s.view,
          lookAhead: { ...s.view.lookAhead, showing: null },
          // ⚠ The divider back where it was, when the look-ahead had to open the timeline.
          ...(was.restoreSplit !== null ? { splitRatio: was.restoreSplit } : {}),
        },
      }));
      return was;
    },

    setBarLabelSlot: (slot, columnId) =>
      set((s) => ({ view: { ...s.view, barLabels: { ...s.view.barLabels, [slot]: columnId } } })),

    convertColumnType: (columnId, type) =>
      commit((sheet) => {
        const column = sheet.columns.find((c) => c.id === columnId);
        if (!column || column.type === type) return sheet;
        // ⚠ A SYSTEM column may not be retyped while the schedule is on (§2.3).
        // The engine reads these by type; letting Start become text would leave
        // the sheet holding dates nothing can schedule.
        if (column.system && sheet.scheduleEnabled) return sheet;

        const to = { ...column, type };
        const converted = convertCells(sheet.rows, column, to);
        return {
          ...sheet,
          columns: sheet.columns.map((c) => (c.id === columnId ? to : c)),
          rows: sheet.rows.map((r) =>
            converted.has(r.id) ? { ...r, cells: { ...r.cells, [columnId]: converted.get(r.id)! } } : r,
          ),
        };
      }),

    setFrozenColumnCount: (count) =>
      set((s) => {
        // ⚠ Clamped to leave at least one column scrollable. Freezing every
        // column looks identical to a grid that has stopped responding to
        // horizontal scroll, and the way out is not discoverable.
        const visible = s.sheet.columns.filter((c) => !c.hidden).length;
        const max = Math.max(0, visible - 1);
        return { view: { ...s.view, frozenColumnCount: Math.max(0, Math.min(max, count)) } };
      }),

    /**
     * §7.2 — turn resourcing on or off for this project.
     *
     * ⚠ A commit, so it undoes. Turning resourcing off does NOT discard the
     * assignments: §7.2 makes this a per-project mode, not a data operation, and
     * a toggle that deleted the resourcing you had just authored would be the
     * most expensive misclick in the product. DCMA 10 goes back to
     * `notApplicable` and the assignments wait.
     */
    setResourcingEnabled: (on) =>
      commit((sheet) => (sheet.resourcingEnabled === on ? sheet : { ...sheet, resourcingEnabled: on })),

    /**
     * §8.1 — turn costing on or off for this project.
     *
     * ⚠ A commit, so it undoes, and it keeps every costed figure exactly as
     * `setResourcingEnabled` keeps the assignments. §8.1 is a per-project MODE,
     * not a data operation: discarding fixed costs, unit rates and cost codes
     * because somebody switched the mode off would be the most expensive misclick
     * in the product, and §8.3's codes are a workspace standard that outlives any
     * one programme's setting anyway.
     */
    setCostingEnabled: (on) =>
      commit((sheet) => (sheet.costingEnabled === on ? sheet : { ...sheet, costingEnabled: on })),

    forkScenario: (name, createdAt, createdBy) => {
      // ⚠ Built before `set`, never inside the updater — the rule the resource
      // pool and the rule sets both record.
      const created = forkScenarioOf(get().sheet, {
        id: newId("scenario"),
        name: name.trim() || "Untitled scenario",
        createdAt,
        createdBy,
      });
      commit((sheet) => ({ ...sheet, scenarios: [...sheet.scenarios, created] }));
      return created;
    },

    removeScenario: (scenarioId) =>
      commit((sheet) => {
        const next = sheet.scenarios.filter((s2) => s2.id !== scenarioId);
        return next.length === sheet.scenarios.length ? sheet : { ...sheet, scenarios: next };
      }),

    mergeScenario: (scenarioId, acceptedRowIds) =>
      commit((sheet) => {
        const scenario = sheet.scenarios.find((s2) => s2.id === scenarioId);
        if (!scenario || acceptedRowIds.length === 0) return sheet;
        /**
         * ⚠ The scenario is KEPT after a merge, not consumed. §4.10 says one
         * "may be kept indefinitely and re-diffed as the live sheet moves", and
         * a partial merge is exactly when re-diffing matters most — deleting it
         * would throw away the rest of the plan the moment part of it landed.
         */
        return { ...sheet, ...mergeScenarioInto(sheet, scenario, acceptedRowIds) };
      }),

    insertFragnet: (fragnetId, scenarioId, attachToRowId, name, createdAt) => {
      const { sheet } = get();
      const fragnet = sheet.fragnets.find((f) => f.id === fragnetId);
      const scenario = sheet.scenarios.find((s2) => s2.id === scenarioId);
      if (!fragnet || !scenario) return null;

      /**
       * ⚠⚠ The BEFORE is the scenario as it stands, not the live sheet. §5.6
       * measures "the effect on the project finish" OF THE FRAGNET — comparing
       * against live would fold in every other change the scenario already
       * carries and attribute all of it to this delay event.
       */
      /**
       * ⚠ Only the three forkable fields are spread. `{ ...sheet, ...scenario }`
       * also copies the scenario's OWN id, name and createdAt over the sheet's —
       * and a `Sheet` whose id is a `scn_…` is a different object wearing the
       * right shape. Caught by the compiler; it would have been silent at
       * runtime and confusing anywhere downstream that keys on sheet id.
       */
      const asSheet = (content: { columns: typeof scenario.columns; rows: typeof scenario.rows; schedule: typeof scenario.schedule }) => ({
        ...sheet,
        columns: content.columns,
        rows: content.rows,
        schedule: content.schedule,
      });
      const before = recompute(asSheet(scenario));

      const { rows, inserted, droppedLinks } = insertFragnetRows(
        fragnet,
        attachToRowId,
        scenario.rows,
        scenario.columns,
        () => newId("row"),
        (i: number) => orderAtEnd([...scenario.rows], null) + String(i),
      );
      // ⚠ `rows` is the WHOLE spliced list, not just the new ones — the existing
      // rows that followed the insertion point have been re-pointed at the
      // fragnet's tail, which is what makes the delay propagate.
      const nextScenario = { ...scenario, rows };
      const after = recompute(asSheet(nextScenario));

      const blocked = !before
        ? "The scenario did not schedule before the insertion, so no effect can be measured."
        : !after
          ? "The scenario does not schedule with the fragnet inserted."
          : before.cycles.length || after.cycles.length
            ? "The logic contains a cycle, so no effect can be measured."
            : droppedLinks.length
              ? `Inserted, but ${droppedLinks.length} link(s) in the fragnet named rows it does not contain and were dropped: ${droppedLinks.join(", ")}.`
              : "";

      const measurable = Boolean(before && after && !before.cycles.length && !after.cycles.length);
      const record = ImpactRecordSchema.parse({
        id: newId("impact"),
        name: name.trim() || fragnet.name,
        createdAt,
        fragnetId,
        scenarioId,
        insertedRowIds: inserted,
        projectFinishBefore: measurable ? before!.projectFinish : "",
        projectFinishAfter: measurable ? after!.projectFinish : "",
        deltaDays:
          measurable
            ? after!.projectFinishDay - before!.projectFinishDay
            : 0,
        blocked,
      });

      commit((s2) => ({
        ...s2,
        scenarios: s2.scenarios.map((x) => (x.id === scenarioId ? nextScenario : x)),
        impacts: [...s2.impacts, record],
      }));
      return record;
    },

    setCostAllocation: (rowId, allocations) =>
      commit((sheet) => {
        const next = { ...sheet.costAllocations };
        // ⚠ The key is REMOVED when the split is emptied, not left as `[]` — the
        // rule `unassign` follows, so an `.ammg` does not accumulate a dead key
        // per row anybody ever coded and uncoded.
        if (allocations.length === 0) delete next[rowId];
        else next[rowId] = allocations;
        return { ...sheet, costAllocations: next };
      }),

    assign: (rowId, assignment) =>
      commit((sheet) => {
        const before = sheet.assignments[rowId] ?? [];
        const after = [...before, assignment];
        return applyTriangle(
          { ...sheet, assignments: { ...sheet.assignments, [rowId]: after } },
          rowId,
          before,
          after,
        );
      }),

    /**
     * §7.3's date sub-range.
     *
     * ⚠ Does NOT run the triangle. §7.4's units are the row's staffing level and
     * a sub-range does not change how many people are on it — it changes WHEN
     * they are. Re-closing the triangle here would shorten a Fixed Work row for
     * narrowing a window, which is the opposite of what narrowing it means.
     */
    updateAssignment: (rowId, assignmentId, patch) =>
      commit((sheet) => {
        const before = sheet.assignments[rowId] ?? [];
        let changed = false;
        const after = before.map((a) => {
          if (a.id !== assignmentId) return a;
          const next = { ...a, ...patch };
          // ⚠ Identity comparison keeps a no-op edit off the undo stack, the
          // rule every mutation here follows.
          if (
            next.units === a.units &&
            next.unitKind === a.unitKind &&
            next.rateName === a.rateName &&
            next.driving === a.driving
          ) {
            return a;
          }
          changed = true;
          return next;
        });
        if (!changed) return sheet;
        return applyTriangle(
          { ...sheet, assignments: { ...sheet.assignments, [rowId]: after } },
          rowId,
          before,
          after,
        );
      }),

    setAssignmentRange: (rowId, assignmentId, from, to) =>
      commit((sheet) => {
        const current = sheet.assignments[rowId] ?? [];
        let changed = false;
        const next = current.map((a) => {
          if (a.id !== assignmentId || (a.from === from && a.to === to)) return a;
          changed = true;
          return { ...a, from, to };
        });
        if (!changed) return sheet;
        return { ...sheet, assignments: { ...sheet.assignments, [rowId]: next } };
      }),

    unassign: (rowId, assignmentId) =>
      commit((sheet) => {
        const current = sheet.assignments[rowId] ?? [];
        const next = current.filter((a) => a.id !== assignmentId);
        if (next.length === current.length) return sheet;
        const assignments = { ...sheet.assignments };
        // ⚠ The key is REMOVED when the last assignment goes, not left as an
        // empty array. `isResourced` reads length so both behave the same, but an
        // empty array survives into the `.ammg` and accumulates one dead key per
        // row anybody ever assigned and unassigned.
        if (next.length === 0) delete assignments[rowId];
        else assignments[rowId] = next;
        return applyTriangle({ ...sheet, assignments }, rowId, current, next);
      }),

    addColumn: (name, type, after, extra) => {
      /**
       * ⚠ Refused rather than coerced to text. A caller asking for a derived
       * type has misunderstood what it is asking for, and silently giving them
       * a text column would produce a column named "Created at" that nothing
       * ever fills — the shape of defect this whole day has been about.
       */
      if (!isCreatable(type)) return null;
      const label = name.trim();
      if (label === "") return null;
      const column = createColumn(
        label,
        type,
        type === "symbol"
          ? { options: { symbolSet: isSymbolSetId(extra?.symbolSet) ? extra.symbolSet : DEFAULT_SYMBOL_SET } }
          : {},
      );
      const before = get().sheet;
      commit((sheet) => {
        const at = after ? sheet.columns.findIndex((c) => c.id === after) : -1;
        const columns = [...sheet.columns];
        // ⚠ Never at index 0 — §2.1's first column is the row's own name.
        if (at >= 0) columns.splice(at + 1, 0, column);
        else columns.push(column);
        return { ...sheet, columns };
      });
      // ⚠ Inside the frozen block, the block grows to keep it — see `frozenCountAfterInsert`.
      const made = get().sheet;
      const from = get().view.frozenColumnCount;
      const to = frozenCountAfterInsert(made.columns, from, column.id);
      if (to !== from) {
        set((s) => ({ view: { ...s.view, frozenColumnCount: to } }));
        frozenOnUndo.set(before, { from: to, to: from });
        frozenOnRedo.set(made, { from, to });
      }
      return column.id;
    },

    setColumnValues: (columnId, values) =>
      commit((sheet) => ({
        ...sheet,
        columns: sheet.columns.map((c) => {
          if (c.id !== columnId) return c;
          /**
           * ⚠ Trimmed, blanks dropped, duplicates removed case-insensitively.
           * A list holding "" would offer an invisible option that `coerce`
           * matches an empty cell against, and "Steel"/"steel" as two entries
           * makes a board with two lanes for one thing.
           */
          const clean: string[] = [];
          const seen = new Set<string>();
          for (const raw of values) {
            const v = raw.trim();
            if (v === "" || seen.has(v.toLowerCase())) continue;
            seen.add(v.toLowerCase());
            clean.push(v);
          }
          // ⚠ An empty list REMOVES the key rather than storing `[]`, so
          // `valuesFor` falls back to a system vocabulary as it would have
          // before anybody authored one.
          const options = { ...c.options };
          if (clean.length === 0) delete options.values;
          else options.values = clean;
          return { ...c, options };
        }),
      })),

    moveColumn: (columnId, toIndex) =>
      commit((sheet) => {
        const from = sheet.columns.findIndex((c) => c.id === columnId);
        if (from < 0) return sheet;
        const to = Math.max(0, Math.min(sheet.columns.length - 1, toIndex));
        if (from === to) return sheet;
        const columns = [...sheet.columns];
        const [moved] = columns.splice(from, 1);
        columns.splice(to, 0, moved);
        return { ...sheet, columns };
      }),
    setSort: (sort) => set((s) => ({ view: { ...s.view, sort } })),

    toggleSort: (columnId) =>
      set((s) => {
        // asc → desc → off. Sorting is a VIEW property (§3.4): the sheet's own row
        // order is never touched, so clearing restores it exactly.
        const current = s.view.sort[0];
        if (!current || current.columnId !== columnId) {
          return { view: { ...s.view, sort: [{ columnId, dir: "asc" }] } };
        }
        if (current.dir === "asc") {
          return { view: { ...s.view, sort: [{ columnId, dir: "desc" }] } };
        }
        return { view: { ...s.view, sort: [] } };
      }),
    /**
     * §2.2 — set or clear a column's validation rules.
     *
     * ⚠ Routed through `commit()`, unlike `setColumnWidth` right below: a width
     * is a display preference dragged in frames, a validation rule is an
     * authored decision about what the sheet will accept. Making "Required"
     * un-undoable would be the wrong half of that distinction.
     *
     * ⚠ An EMPTY rule object is stored as `undefined` rather than `{}`. The two
     * behave identically today — `validate()` returns null for both — but `{}`
     * would make a column that was never configured indistinguishable from one
     * whose rules were deliberately all cleared, and §2.2's tooltip is meant to
     * be able to say which.
     */
    setColumnValidation: (columnId, validation) =>
      commit((sheet) => ({
        ...sheet,
        columns: sheet.columns.map((c) => {
          if (c.id !== columnId) return c;
          const next = validation && Object.keys(validation).length > 0 ? validation : undefined;
          return { ...c, validation: next };
        }),
      })),

    setColumnFormula: (columnId, formula) =>
      commit((sheet) => ({
        ...sheet,
        columns: sheet.columns.map((c) => {
          if (c.id !== columnId) return c;
          const next = { ...c };
          // ⚠ Deleted rather than set to undefined: `ColumnSchema` is `.strict()` and the column is
          // round-tripped through it on save, so a present-but-undefined key is not the same thing
          // as an absent one to every reader downstream.
          if (formula === null || formula === "") delete next.formula;
          else next.formula = formula;
          return next;
        }),
      })),

    setColumnHeaderStyle: (columnId, style) =>
      commit((sheet) => ({
        ...sheet,
        columns: sheet.columns.map((c) => {
          if (c.id !== columnId) return c;
          const next = { ...c };
          // ⚠ `null` CLEARS and `undefined` LEAVES ALONE — they are different
          // requests. A caller setting only the alignment must not wipe an angle,
          // and one asking for "back to the default" must not be told to guess a
          // value that means unset. §12.7's default depends on the angle, so
          // there is no number that means "automatic".
          if (style.angle !== undefined) {
            if (style.angle === null) delete next.headerAngle;
            else next.headerAngle = Math.max(0, Math.min(90, style.angle));
          }
          if (style.align !== undefined) {
            if (style.align === null) delete next.headerAlign;
            else next.headerAlign = style.align;
          }
          return next;
        }),
      })),

    setColumnWidth: (columnId, width) =>
      // Deliberately NOT routed through commit(): a column width is a display
      // preference, and filling the undo stack with drag frames would bury the
      // edits someone actually wants to undo.
      set((s) => ({
        sheet: {
          ...s.sheet,
          columns: s.sheet.columns.map((c) =>
            c.id === columnId ? { ...c, width: Math.max(48, Math.round(width)) } : c,
          ),
        },
      })),
    setEditing: (editing) => set({ editing }),

    // ⚠ Cleared by whoever set it — `Grid` recomputes it on every draft change, including the one
    // that ends the edit. A flag left true after the editor closed would prompt on every close.
    setPendingEdit: (pendingEdit) => set({ pendingEdit }),

    bindQuantity: (rowId, columnId, link) =>
      commit((sheet) => {
        const rest = sheet.quantityBindings.filter(
          (b) => !(b.rowId === rowId && b.columnId === columnId),
        );
        return {
          ...sheet,
          // ⚠ One binding per (row, column). Re-binding REPLACES rather than adding a second,
          // which would give one cell two quantities and no rule for which it shows.
          quantityBindings: [...rest, { rowId, columnId, linkId: link.id, accepted: link }],
        };
      }),

    unbindQuantity: (rowId, columnId) =>
      commit((sheet) => ({
        ...sheet,
        quantityBindings: sheet.quantityBindings.filter(
          (b) => !(b.rowId === rowId && b.columnId === columnId),
        ),
      })),

    importQuantities: (text) => {
      const read = readQuantityLinkDocument(text);
      if ("refused" in read) return { refused: read.refused };
      const { bindings, report } = applyQuantityDocument(get().sheet.quantityBindings, read.document);
      // ⚠ Committed even when nothing was flagged: an import that cleared a stale flag (a wall
      // moved and moved back) has changed the sheet, and skipping the commit on "no flags" would
      // leave the flag on screen.
      commit((sheet) => ({ ...sheet, quantityBindings: bindings }));
      return { report, warning: read.warning, links: read.document.links };
    },

    acceptQuantity: (rowId, columnId) =>
      commit((sheet) => ({
        ...sheet,
        quantityBindings: sheet.quantityBindings.map((b) =>
          b.rowId === rowId && b.columnId === columnId ? acceptQuantity(b) : b,
        ),
      })),

    setCell: (rowId, columnId, value) =>
      commit((sheet) => {
        const i = sheet.rows.findIndex((r) => r.id === rowId);
        if (i < 0) return sheet;
        // §2.2 — a locked row is not written. ⚠ The grid says so before an edit opens (`Grid.beginEdit`).
        if (sheet.lockedRows?.includes(rowId)) return sheet;
        const row = sheet.rows[i];
        if (row.cells[columnId] === value) return sheet;
        const rows = [...sheet.rows];
        rows[i] = { ...row, cells: { ...row.cells, [columnId]: value } };
        // §7.4 — a Duration or Work edit closes the triangle (`closeTriangle`).
        return closeTriangleAfterEdit({ ...sheet, rows }, rowId, columnId);
      }),

    setCells: (writes) =>
      commit((sheet) => {
        if (writes.length === 0) return sheet;
        const rows = [...sheet.rows];
        let changed = false;
        const locked = new Set(sheet.lockedRows ?? []);
        for (const w of writes) {
          const i = rows.findIndex((r) => r.id === w.rowId);
          if (i < 0) continue;
          if (locked.has(w.rowId)) continue; // §2.2 — see `setCell`.
          if (rows[i].cells[w.columnId] === w.value) continue;
          rows[i] = { ...rows[i], cells: { ...rows[i].cells, [w.columnId]: w.value } };
          changed = true;
        }
        // ⚠ Returning the same sheet when nothing moved keeps a no-op drag off
        // the undo stack entirely, matching `setCell`.
        return changed ? { ...sheet, rows } : sheet;
      }),

    applyRemoteCells: (writes) => {
      if (writes.length === 0) return;
      const { sheet } = get();
      const rows = [...sheet.rows];
      let changed = false;
      for (const w of writes) {
        const i = rows.findIndex((r) => r.id === w.rowId);
        // ⚠ A cell for a row this client does not hold is DROPPED, not created.
        // A permission-filtered reader legitimately holds twelve of four hundred
        // rows (invariant 6), so an op naming an unknown row is ordinary — and
        // materialising a row from a cell op would invent a row with no parent,
        // no position and no other cells.
        if (i < 0) continue;
        if (rows[i]!.cells[w.columnId] === w.value) continue;
        rows[i] = { ...rows[i]!, cells: { ...rows[i]!.cells, [w.columnId]: w.value } };
        changed = true;
      }
      if (!changed) return;
      const next = { ...sheet, rows };
      // ⚠ No `past`, no `future` — see the declaration. Everything else a commit
      // does still happens: the engine must recompute, or a remote duration change
      // leaves this client showing dates derived from the old one.
      set({ sheet: next, ...gated(next, get().derived), formulas: recomputeFormulas(next), dirty: true });
    },

    applyRemoteRow: (op) => {
      const { sheet } = get();
      const rows = placeRemoteRow(sheet.rows, op);
      if (rows === sheet.rows) return;
      const next = { ...sheet, rows };
      set({ sheet: next, ...gated(next, get().derived), formulas: recomputeFormulas(next), dirty: true });
    },

    applyRemoteRows: (ops) => {
      if (ops.length === 0) return;
      const { sheet } = get();
      // ⚠ **One recompute for the whole batch, and that is not a micro-optimisation.**
      // A join hydrates the reader's entire slice — four hundred rows is an ordinary
      // programme — and `applyRemoteRow` recomputes the schedule on every call. Four
      // hundred engine passes to open a project is a hang, not a slow start.
      let rows = sheet.rows;
      for (const op of ops) rows = placeRemoteRow(rows, op);
      if (rows === sheet.rows) return;
      const next = { ...sheet, rows };
      set({ sheet: next, ...gated(next, get().derived), formulas: recomputeFormulas(next), dirty: true });
    },

    applyRemoteRowDelete: (rowId) => {
      const { sheet } = get();
      if (!sheet.rows.some((r) => r.id === rowId)) return;
      const doomed = new Set<RowId>([rowId, ...descendantsOf(sheet.rows, rowId).map((r) => r.id)]);
      const next = { ...sheet, rows: sheet.rows.filter((r) => !doomed.has(r.id)) };
      set({ sheet: next, ...gated(next, get().derived), formulas: recomputeFormulas(next), dirty: true });
    },

    addRow: (refRowId, position = "below") => {
      const sheet = get().sheet;
      const at = refRowId ? sheet.rows.findIndex((r) => r.id === refRowId) : -1;
      /**
       * §4.6 — "New rows are Auto by default; the default is a project setting."
       * This is the READER `defaultSchedulingMode` never had.
       *
       * ⚠⚠ **Written only when the mode is MANUAL, and that asymmetry is
       * load-bearing.** The engine reads a missing cell as auto
       * (`bridge.ts`: `scheduling === "manual" ? "manual" : "auto"`), so an
       * explicit `"auto"` would be the same schedule in a different document —
       * every new row in every existing programme gaining a cell it did not have.
       * That is exactly what the worktree-at-old-HEAD sweep exists to catch, and
       * it is the same reasoning `projectCalendar`'s `null` default is held to.
       *
       * ⚠ Recorded on the ROW rather than left to be re-read from the setting,
       * because the default applies AT CREATION. A row made while the project
       * said manual stays manual when the project setting later changes back —
       * a setting that retroactively rewrote existing rows would be a different
       * and much worse feature.
       */
      const schedulingColumn = findSystemColumn(sheet.columns, "scheduling");
      const cells: Row["cells"] =
        sheet.schedule.defaultSchedulingMode === "manual" && schedulingColumn
          ? { [schedulingColumn.id]: "manual" }
          : {};
      /**
       * §4.6's default duration — §18.2.1, Scheduling ▸ Defaults.
       *
       * ⚠⚠ **WRITTEN ONLY WHEN IT DIFFERS FROM 1, AND THAT ASYMMETRY IS
       * LOAD-BEARING** — the same one the scheduling mode above is held to.
       * `bridge.ts` reads a row with no duration cell as `duration?.days ?? 1`,
       * so an explicit `1d` on every new row would be the same schedule in a
       * different document, and every existing programme would start growing
       * cells it did not have. ⚠ **Zero IS written**, because a zero-day row is
       * a milestone and the engine cannot infer that from an absent cell.
       *
       * ⚠ Read LIVE from the workspace rather than seeded onto the sheet: there
       * is no per-sheet default duration for a workspace value to overrule, so
       * the ruling that seeds the other three does not reach this one.
       */
      const durationColumn = findSystemColumn(sheet.columns, "duration");
      const defaultDays = useSettingsStore.getState().settings.scheduling.newRowDurationDays;
      if (defaultDays !== 1 && durationColumn) cells[durationColumn.id] = `${defaultDays}d`;
      // A new row is a sibling of the one above it, which is what pressing Enter
      // at the bottom of a subtree should obviously do.
      const sibling = at >= 0 ? sheet.rows[at] : undefined;
      const row: Row = {
        id: newId("row"),
        parentId: sibling?.parentId ?? null,
        // D14. ⚠ Keyed against the SIBLING, not the array slot: the insert below
        // goes after the sibling's whole subtree, and those descendants are in a
        // different sibling set whose keys say nothing about where this row sits.
        /**
         * D14. ⚠ Keyed against the SIBLING, not the array slot: an insert below goes
         * after the sibling's whole subtree, and those descendants are in a
         * different sibling set whose keys say nothing about where this row sits.
         * ⚠ `orderBefore` is the mirror and is NOT "orderAfter of the row above" —
         * the row above in the array is often the last descendant of the previous
         * sibling, which is a different sibling set entirely.
         */
        order: sibling
          ? position === "above"
            ? orderBefore(sheet.rows, sibling.id)
            : orderAfter(sheet.rows, sibling.id)
          : orderAtEnd(sheet.rows, null),
        cells,
      };
      commit((s) => {
        const rows = [...s.rows];
        /**
         * ⚠ Below: after the whole SUBTREE, not between a parent and its children.
         * ⚠ Above: at the row's own index, which puts the new row before that row
         * AND before its children — the sibling position a person means when they
         * point at a summary row and say "above this".
         */
        const insertAt =
          at < 0
            ? rows.length
            : position === "above"
              ? at
              : at + 1 + (sibling ? descendantsOf(s.rows, sibling.id).length : 0);
        rows.splice(insertAt, 0, row);
        return { ...s, rows };
      });
      return row.id;
    },

    deleteRows: (rowIds) =>
      commit((sheet) => {
        // Deleting a parent deletes its subtree. There is no mode where a child
        // survives its parent and silently becomes top-level.
        const doomed = new Set<RowId>();
        for (const id of rowIds) {
          doomed.add(id);
          for (const d of descendantsOf(sheet.rows, id)) doomed.add(d.id);
        }
        if (doomed.size === 0) return sheet;
        return { ...sheet, rows: sheet.rows.filter((r) => !doomed.has(r.id)) };
      }),

    duplicateRows: (rowIds) => {
      const plan = planDuplicate(get().sheet, rowIds, { row: () => newId("row"), assignment: () => newId("assignment") });
      if (!plan) return null;
      // ⚠ ONE commit: one undo step, and one diff for the room — every new row before any cell.
      commit((sheet) => applyDuplicate(sheet, plan));
      const copies = plan.rows.map((r) => r.id);
      const columnId = get().selection.columnId ?? get().sheet.columns[0]?.id ?? null;
      // ⚠ The copies as a SET of rows, anchored on the first — not an anchor-to-active range, which a
      // sorted or filtered view would stretch over whatever rows it shows between them.
      set({
        selection: {
          rowId: copies[0]!,
          columnId,
          anchorRowId: copies[0]!,
          anchorColumnId: columnId,
          ...(copies.length > 1 ? { rows: copies } : {}),
        },
        editing: false,
      });
      return plan;
    },

    indent: (rowId) =>
      commit((sheet) => {
        const i = sheet.rows.findIndex((r) => r.id === rowId);
        if (i <= 0) return sheet;
        const row = sheet.rows[i];
        // The new parent is the nearest row above at the same level. Indenting
        // under a plain task turns that task into a summary immediately (§1.3) —
        // nothing is written to say so, the role is emergent.
        let newParent: Row | undefined;
        for (let j = i - 1; j >= 0; j--) {
          const c = sheet.rows[j];
          if (c.parentId === row.parentId) {
            newParent = c;
            break;
          }
          if (!ancestorsOf(sheet.rows, c.id).some((a) => a.id === row.parentId)) break;
        }
        if (!newParent) return sheet;
        const rows = [...sheet.rows];
        // ⚠ LAST among its new siblings, and the array says so: everything between
        // `newParent` and this row is `newParent`'s own subtree, or the loop above
        // would have stopped. Indenting therefore appends, never inserts.
        rows[i] = { ...row, parentId: newParent.id, order: orderAtEnd(sheet.rows, newParent.id) };
        return { ...sheet, rows };
      }),

    outdent: (rowId) =>
      commit((sheet) => {
        const i = sheet.rows.findIndex((r) => r.id === rowId);
        if (i < 0) return sheet;
        const row = sheet.rows[i];
        if (!row.parentId) return sheet;
        const parent = sheet.rows.find((r) => r.id === row.parentId);
        const rows = [...sheet.rows];
        // ⚠ Directly after the parent it just left, among that parent's siblings —
        // which is where it appears on screen, because outdenting does not move the
        // row in the array. A row keyed to the END of its new sibling set instead
        // would jump below every later phase the moment anything sorted by key.
        const order = parent ? orderAfter(sheet.rows, parent.id) : orderAtEnd(sheet.rows, null);
        rows[i] = { ...row, parentId: parent?.parentId ?? null, order };
        return { ...sheet, rows };
      }),

    /**
     * ⚠ **The only structural mutation that does NOT compute its own key**, and the
     * consequence is worth knowing rather than fixing blind. A move is expressed in
     * the flat array — the target can be a row from another sibling set entirely —
     * so `reconcileOrders` in `commit` is what re-keys afterwards, and being greedy
     * it re-keys the sibling that was *displaced* rather than the row that moved.
     *
     * Every replica ends up with the same order, which is what D14 is for. What it
     * costs is fidelity in §13.4's history: "B was re-keyed" where a person would
     * say "A was moved above B". Closing that means expressing the move against the
     * sibling set instead of the array, which is a change to what `moveRow` MEANS.
     */
    moveRow: (rowId, direction) =>
      commit((sheet) => {
        const rows = [...sheet.rows];
        const i = rows.findIndex((r) => r.id === rowId);
        if (i < 0) return sheet;
        // A summary always takes its children with it (§3.3). There is no mode
        // where a parent moves without its subtree.
        const block = 1 + descendantsOf(sheet.rows, rowId).length;
        const target = direction < 0 ? i - 1 : i + block;
        if (target < 0 || target >= rows.length) return sheet;
        const moved = rows.splice(i, block);
        const insertAt =
          direction < 0
            ? rows.findIndex((r) => r.id === sheet.rows[target].id)
            : rows.findIndex((r) => r.id === sheet.rows[target].id) +
              1 +
              descendantsOf(sheet.rows, sheet.rows[target].id).length;
        if (insertAt < 0) return sheet;
        if (isDescendant(sheet.rows, rowId, sheet.rows[target].id)) return sheet;
        rows.splice(insertAt, 0, ...moved);
        return { ...sheet, rows };
      }),

    /**
     * §3.3's drag-to-reorder. See the interface for why a destination-taking move
     * has to exist at all; this is how it stays correct.
     *
     * **The key is computed against the sheet WITHOUT the moved subtree** — `rest`,
     * not `sheet.rows` — because the key should describe the sibling set the row is
     * JOINING, and after the move the row no longer occupies its old slot. A row that
     * is already a sibling of the anchor would otherwise be its own bound.
     *
     * ⚠ **This is robustness, NOT a correctness invariant, and the difference was
     * established by breaking it on purpose.** Swapping `rest` for `sheet.rows` here
     * leaves the whole suite green, and that is not a gap in the suite: `commit` runs
     * `reconcileOrders` immediately afterwards and repairs any key that does not fit,
     * and `orderBefore`/`orderAfter` already skip a sibling holding an equal key. What
     * `rest` actually buys is a WIDER gap to mint into — against the full sheet the
     * new key is squeezed between the anchor and the row's own outgoing key, so
     * repeated moves consume key precision faster than they need to. Worth keeping,
     * not worth believing a stronger claim about. An earlier version of this comment
     * asserted a bug here that no test could show.
     *
     * ⚠ **The subtree is gathered by ID, not spliced as a contiguous block.** It
     * usually IS contiguous and `outdent` already makes it not: a row outdented out of
     * a phase keeps its array slot while its former siblings stay below it. A
     * contiguous splice would then carry a cousin along and leave a child behind —
     * `insertionIndexFor` carries the same warning for the same reason.
     *
     * ⚠ **Only the moved row's `parentId` changes; its descendants keep theirs.**
     * Their keys are statements about their own sibling set, which the move does not
     * touch, so re-keying them would be a reordering nobody asked for.
     */
    moveRowTo: (rowId, target) =>
      commit((sheet) => {
        if (!sheet.rows.some((r) => r.id === rowId)) return sheet;

        const anchorId =
          "before" in target ? target.before : "after" in target ? target.after : target.endOf;
        // ⚠ A row cannot be moved inside itself, and "inside itself" includes BEING
        // itself. Both would splice the subtree out and then look for an anchor that
        // left with it — `insertAt` would be -1 and the rows would vanish.
        if (anchorId !== null && (anchorId === rowId || isDescendant(sheet.rows, rowId, anchorId))) {
          return sheet;
        }

        const row = sheet.rows.find((r) => r.id === rowId)!;
        const anchor = anchorId === null ? null : sheet.rows.find((r) => r.id === anchorId);
        if (anchorId !== null && !anchor) return sheet;
        const parentId = "endOf" in target ? target.endOf : anchor!.parentId;

        /**
         * ⚠ **The no-op is settled BEFORE a key is minted, and that ordering is the
         * point.** `orderBefore` and `orderAfter` return a FRESH key on every call —
         * correctly, they are asked for a gap, not for an identity — so a row dropped
         * exactly where it already sat would be given a new key, and every downstream
         * test of "did anything change?" compares keys. The result is a commit, an
         * undo step, a §13.4 history entry and a diff to the room, for an edit that
         * moved nothing. Releasing a drag on the row's own position is an ordinary
         * way to change your mind, not an edit.
         */
        const siblings = childrenOf(sheet.rows, parentId);
        const here = siblings.findIndex((s) => s.id === rowId);
        if (row.parentId === parentId && here >= 0) {
          if ("endOf" in target && here === siblings.length - 1) return sheet;
          if ("before" in target && siblings[here + 1]?.id === anchorId) return sheet;
          if ("after" in target && siblings[here - 1]?.id === anchorId) return sheet;
        }

        const subtree = new Set<RowId>([
          rowId,
          ...descendantsOf(sheet.rows, rowId).map((r) => r.id),
        ]);
        // `filter` preserves relative order, so the subtree keeps its internal shape.
        const moved = sheet.rows.filter((r) => subtree.has(r.id));
        const rest = sheet.rows.filter((r) => !subtree.has(r.id));

        let order: string;
        let insertAt: number;

        if ("endOf" in target) {
          order = orderAtEnd(rest, parentId);
          if (parentId === null) {
            insertAt = rest.length;
          } else {
            const at = rest.findIndex((r) => r.id === parentId);
            if (at < 0) return sheet;
            insertAt = at + 1 + descendantsOf(rest, parentId).length;
          }
        } else {
          const at = rest.findIndex((r) => r.id === anchorId);
          if (at < 0) return sheet;
          if ("before" in target) {
            order = orderBefore(rest, anchorId!);
            insertAt = at;
          } else {
            order = orderAfter(rest, anchorId!);
            // ⚠ Past the anchor's whole SUBTREE, not merely past the anchor. "After
            // this phase" means after the phase, and landing between a summary and
            // its first child is a different edit that `{ before }` already spells.
            insertAt = at + 1 + descendantsOf(rest, anchorId!).length;
          }
        }

        const block = [{ ...moved[0]!, parentId, order }, ...moved.slice(1)];
        return { ...sheet, rows: [...rest.slice(0, insertAt), ...block, ...rest.slice(insertAt)] };
      }),

    /**
     * ⚠ `documentOpen` is raised HERE as well as in `commit`'s result, because every caller of
     * `setSheet` is opening something — a file, a fixture, a scenario. A door that set the sheet and
     * left the start screen up would look like the open had failed.
     */
    setSheet: (sheet) => {
      // ⚠ Only when it is a DIFFERENT schedule: `setSheet` is also how a whole-sheet edit commits —
      // moving the data date, accepting a levelling — and those must not throw you out of the mode.
      if (sheet.id !== get().sheet.id) replacingDocument(sheet);
      commit(() => sheet);
      set({ documentOpen: true });
    },

    // ⚠ `previous` is null: a new document inherits no dates from the old one.
    // Deliberately NOT `commit` — this is the same shape as `open`, which
    // carries the same warning.
    /**
     * ⛔ `documentOpen: true` IN THE SAME `set()`. Every caller is an importer, and an import opens a
     * document. It was missing, so an import made from the start screen installed the rows BEHIND
     * it and the screen stayed up over them — found 2026-09-28 making the amalgative.com hero, and
     * missed by `documentOpenDoors.test.ts`, whose source pin anchors on `sheet: opened.sheet` and
     * never saw this door. It is now driven there through all four importers.
     */
    replaceSheet: (sheet) => {
      replacingDocument(sheet);
      set({ sheet, ...gated(sheet, null), formulas: recomputeFormulas(sheet), dirty: false, documentOpen: true });
    },

    // ⚠ `from` and `to` are REQUIRED by the signature rather than defaulted to
    // "". A band with no dates parses fine and then draws nothing, which reads
    // as "the feature is broken" rather than "you have not said when". The
    // caller knows the programme's span — it is derived, not on the sheet — so
    // seeding belongs there.
    addPeriodBand: (band) =>
      commit((s2) => ({
        ...s2,
        periodBands: [
          ...s2.periodBands,
          PeriodBandSchema.parse({
            ...band,
            label: band.label ?? `Phase ${s2.periodBands.length + 1}`,
          }),
        ],
      })),

    updatePeriodBand: (index, patch) =>
      commit((s2) => ({
        ...s2,
        periodBands: s2.periodBands.map((b, i) => (i === index ? { ...b, ...patch } : b)),
      })),

    deletePeriodBand: (index) =>
      commit((s2) => ({
        ...s2,
        periodBands: s2.periodBands.filter((_, i) => i !== index),
      })),

    addRule: () => {
      const id = newId("rule");
      commit((s2) => ({
        ...s2,
        formatRules: [
          ...s2.formatRules,
          FormatRuleSchema.parse({ id, name: `Rule ${s2.formatRules.length + 1}` }),
        ],
      }));
      return id;
    },

    /**
     * §3.8 — apply a named standard, which **adds** rather than replaces.
     *
     * ⚠ ONE undo step for the whole set, like `setCells` (§2.2). Applying an
     * eight-rule standard and then pressing undo eight times to get back is not
     * an undo of the thing the user did.
     */
    applyRuleSet: (ruleSet) => {
      commit((s2) => ({ ...s2, formatRules: addRuleSet(s2.formatRules, ruleSet) }));
      return ruleSet.rules.length;
    },

    updateRule: (ruleId, patch) =>
      commit((s2) => ({
        ...s2,
        formatRules: s2.formatRules.map((r) => (r.id === ruleId ? { ...r, ...patch } : r)),
      })),

    moveRule: (ruleId, direction) =>
      commit((s2) => {
        const i = s2.formatRules.findIndex((r) => r.id === ruleId);
        const j = i + direction;
        if (i < 0 || j < 0 || j >= s2.formatRules.length) return s2;
        const next = [...s2.formatRules];
        [next[i], next[j]] = [next[j], next[i]];
        return { ...s2, formatRules: next };
      }),

    deleteRule: (ruleId) =>
      commit((s2) => ({ ...s2, formatRules: s2.formatRules.filter((r) => r.id !== ruleId) })),

    /**
     * §3.8's duplicate.
     *
     * ⚠ The copy lands DIRECTLY BELOW its original, not at the end. Order is
     * the semantics (§3.5 resolves first-match-per-property), so a duplicate
     * appended to the bottom would be shadowed by the rule it was copied from —
     * the feature would appear to do nothing, which is the worst way for it to
     * be wrong.
     *
     * ⚠ And it is DISABLED on arrival. Two identical enabled rules change
     * nothing about the sheet and are indistinguishable on screen; a duplicate
     * is the start of an edit, so it waits.
     */
    duplicateRule: (ruleId) => {
      const from = get().sheet.formatRules.find((r) => r.id === ruleId);
      if (!from) return null;
      const id = newId("rule");
      commit((s2) => {
        const i = s2.formatRules.findIndex((r) => r.id === ruleId);
        if (i < 0) return s2;
        const copy = { ...structuredClone(from), id, name: `${from.name} (copy)`, enabled: false };
        const next = [...s2.formatRules];
        next.splice(i + 1, 0, copy);
        return { ...s2, formatRules: next };
      });
      return id;
    },

    saveView: (name, opts) => {
      const { view, sheet } = get();
      const id = newId("view");
      commit((s2) => ({
        ...s2,
        views: [
          ...s2.views,
          ViewSchema.parse({
            id,
            name,
            type: "gantt",
            sheetId: sheet.id,
            description: opts?.description ?? "",
            owner: opts?.owner ?? "",
            shared: opts?.shared ?? false,
            // The live view state, captured as it stands.
            search: view.search,
            sort: view.sort,
            flatten: view.flatten,
            frozenColumnCount: view.frozenColumnCount,
            filter: view.filter,
            // §3.4 — grouping is a view property, so a saved view carries it.
            // ⚠ Every LEVEL, in order: a view that kept only the outermost would
            // reopen showing a coarser split than the one it was saved from, and
            // nothing on screen would say a level had been dropped.
            groupBy: view.groupBy,
            // §6.2's link mode is a Gantt-type setting, and §6.8 says a view
            // carries its type-specific settings.
            linkMode: view.linkMode,
            // "Show only critical" is a FILTER and the filter is saved; "Highlight critical path"
            // is a Gantt setting like the link mode. ⚠ The TRACE is not: it is about the row in
            // front of you now, as the look-ahead mode is (`ViewState.trace`).
            criticalOnly: view.criticalOnly,
            highlightCritical: view.highlightCritical,
            // §6.2's tier pair travels with the view for the same reason the
            // link mode does: "week / day" is part of how this view reads a
            // programme, not a global preference.
            timescale: view.timescale,
            barLabels: view.barLabels,
            rowHeight: view.rowHeight,
            // §6.2's divider. ⚠ The field was declared and unread since views
            // were added — the same gap `groupBy` above records, found
            // the same way. It matters more than it looks: §6.2's "divider that
            // can be taken to either extreme" IS how a standalone Gantt is made,
            // and a saved view that dropped it could not record one.
            splitRatio: view.splitRatio,
            // §6.6 — the Gantt's underlays are a view property, so a saved view carries them.
            underlays: view.underlays,
            // §6.8 — the COLUMN SELECTION is part of "a saved way of looking at
            // a sheet", and leaving it out was the gap ROADMAP 3.8 named. Stored
            // as the visible set: an empty array already means "every column",
            // so hiding one and saving must record the ones that remain.
            columnIds: s2.columns.filter((c) => !c.hidden).map((c) => c.id),
          }),
        ],
      }));
      return id;
    },

    applyView: (viewId) => {
      const v = get().sheet.views.find((x) => x.id === viewId);
      if (!v) return;
      // Applying a view changes only how the sheet is LOOKED at. It is not a
      // commit and never enters the undo stack — undoing a filter change would
      // put a data edit and a glance at the same sheet on the same stack.
      set((s) => ({
        view: {
          search: v.search,
          sort: v.sort,
          flatten: v.flatten,
          frozenColumnCount: v.frozenColumnCount,
          filter: v.filter,
          groupBy: v.groupBy,
          linkMode: v.linkMode,
          // ⚠ `?? false` — a view saved before these existed showed every row, unmuted.
          criticalOnly: v.criticalOnly ?? false,
          highlightCritical: v.highlightCritical ?? false,
          // ⚠ Carried, like the look-ahead below: a mode over the view, not part of it.
          trace: s.view.trace,
          // ⚠ `?? null` — a view saved before this existed has no tier pair,
          // and null is AUTO, which is exactly what it was showing.
          timescale: v.timescale ?? null,
          barLabels: v.barLabels,
          rowHeight: v.rowHeight,
          // ⚠ `?? null` for `timescale`'s reason: a view saved before this was
          // read has no ratio, and null means the default — which is what it was
          // showing. ⚠ Do NOT write `v.splitRatio || null`: 0 is a legitimate
          // saved value (§6.2's timeline-only extreme) and `||` would discard it.
          splitRatio: v.splitRatio ?? null,
          underlays: v.underlays ?? [],
          // ⚠ Collapse is carried across, not restored from the view. Which
          // phases you have folded shut is where you are in the sheet, not what
          // the view says about it — and a view saved by someone else snapping
          // your rows open is the kind of thing that makes saved views feel
          // unsafe to apply.
          collapsed: s.view.collapsed,
          // ⚠ Same reasoning as `collapsed` above: which groups you have folded
          // is where you are in the sheet, not what the view says about it.
          collapsedGroups: s.view.collapsedGroups,
          // ⚠ And the look-ahead mode: it is a mode OVER the view, so applying a view underneath it
          // changes what Exit returns to, never whether you are still in it.
          lookAhead: s.view.lookAhead,
        },
      }));

      // ⚠ Column visibility DOES live on the sheet, so restoring it is a commit
      // — it is the one part of a view that is not purely a way of looking.
      // Skipped when the view records no selection, so an older view (or one
      // meaning "every column") does not blank the sheet.
      if (v.columnIds.length > 0) {
        const wanted = new Set(v.columnIds);
        // ⚠ `hiddenByView` keeps the FIRST column (each row's name) showing whatever the view says —
        // the rule the header menu, the Views panel and `view.columnVisible` already apply.
        const cols = get().sheet.columns;
        const changes = cols.some((c) => Boolean(c.hidden) !== hiddenByView(cols, wanted, c.id));
        if (changes) {
          commit((s2) => ({
            ...s2,
            columns: s2.columns.map((c) => ({ ...c, hidden: hiddenByView(s2.columns, wanted, c.id) })),
          }));
        }
      }
    },

    setColumnHidden: (columnId, hidden) => {
      commit((s2) => ({
        ...s2,
        columns: s2.columns.map((c) => (c.id === columnId ? { ...c, hidden } : c)),
      }));
    },

    duplicateView: (viewId, name) => {
      const from = get().sheet.views.find((x) => x.id === viewId);
      if (!from) return null;
      const id = newId("view");
      commit((s2) => ({ ...s2, views: [...s2.views, { ...from, id, name }] }));
      return id;
    },

    deleteView: (viewId) => {
      commit((s2) => ({
        ...s2,
        views: s2.views.filter((v) => v.id !== viewId),
        // A default pointing at a deleted view is a dangling reference that
        // would silently do nothing on the next open.
        defaultViewId: s2.defaultViewId === viewId ? null : s2.defaultViewId,
      }));
    },

    saveReport: (report) => {
      commit((s2) => {
        const others = (s2.reports ?? []).filter((r) => r.id !== report.id);
        const at = (s2.reports ?? []).findIndex((r) => r.id === report.id);
        const reports = at === -1 ? [...others, report] : [...others.slice(0, at), report, ...others.slice(at)];
        return { ...s2, reports };
      });
    },

    saveDashboard: (dashboard) => {
      commit((s2) => {
        const list = s2.dashboards ?? [];
        const at = list.findIndex((d) => d.id === dashboard.id);
        const dashboards = at === -1 ? [...list, dashboard] : list.map((d, i) => (i === at ? dashboard : d));
        return { ...s2, dashboards };
      });
    },

    savePack: (pack) => {
      commit((s2) => {
        const list = s2.packs ?? [];
        const at = list.findIndex((x) => x.id === pack.id);
        return { ...s2, packs: at === -1 ? [...list, pack] : list.map((x, i) => (i === at ? pack : x)) };
      });
    },

    deletePack: (packId) => {
      commit((s2) => ({ ...s2, packs: (s2.packs ?? []).filter((x) => x.id !== packId) }));
    },

    saveAutomation: (rule) => {
      commit((s2) => {
        const list = s2.automations ?? [];
        const at = list.findIndex((x) => x.id === rule.id);
        return { ...s2, automations: at === -1 ? [...list, rule] : list.map((x, i) => (i === at ? rule : x)) };
      });
    },

    deleteAutomation: (ruleId) => {
      commit((s2) => ({ ...s2, automations: (s2.automations ?? []).filter((x) => x.id !== ruleId) }));
    },

    moveAutomation: (ruleId, toIndex) => {
      commit((s2) => {
        const list = [...(s2.automations ?? [])];
        const from = list.findIndex((x) => x.id === ruleId);
        const to = Math.max(0, Math.min(list.length - 1, toIndex));
        if (from === -1 || from === to) return s2;
        const [rule] = list.splice(from, 1);
        list.splice(to, 0, rule!);
        return { ...s2, automations: list };
      });
    },

    recordAutomationRuns: (runs) => {
      if (runs.length === 0) return;
      set((s) => ({ sheet: { ...s.sheet, automationRuns: trimRuns([...(s.sheet.automationRuns ?? []), ...runs]) }, dirty: true }));
    },

    setRowsLocked: (rowIds, locked) => {
      commit((s2) => {
        const current = new Set(s2.lockedRows ?? []);
        const known = new Set(s2.rows.map((r) => r.id as string));
        let changed = false;
        for (const id of rowIds) {
          if (!known.has(id)) continue;
          if (locked && !current.has(id)) (current.add(id), (changed = true));
          if (!locked && current.delete(id)) changed = true;
        }
        return changed ? { ...s2, lockedRows: [...current] } : s2;
      });
    },

    runAsOneStep: (fn) => {
      if (batchDepth > 0) return fn();
      const { sheet: start, past } = get();
      batchDepth++;
      try {
        fn();
      } finally {
        batchDepth--;
        // ⚠ Every commit inside pushed its own entry; the step is the stack as it was, plus the START.
        if (get().sheet !== start) set({ past: [...past, start].slice(-UNDO_LIMIT), future: [] });
      }
    },

    addSnapshot: (snapshot) => {
      commit((s2) => ({ ...s2, snapshots: [...(s2.snapshots ?? []), snapshot] }));
    },

    setSavedSearches: (searches) => {
      commit((s2) => ({ ...s2, savedSearches: searches }));
    },

    deleteSnapshot: (snapshotId) => {
      commit((s2) => ({ ...s2, snapshots: (s2.snapshots ?? []).filter((x) => x.id !== snapshotId) }));
    },

    deleteDashboard: (dashboardId) => {
      commit((s2) => ({ ...s2, dashboards: (s2.dashboards ?? []).filter((d) => d.id !== dashboardId) }));
    },

    saveMilestoneMap: (map) => {
      commit((s2) => {
        const list = s2.milestoneMaps ?? [];
        const at = list.findIndex((m) => m.id === map.id);
        return { ...s2, milestoneMaps: at === -1 ? [...list, map] : list.map((m, i) => (i === at ? map : m)) };
      });
    },

    deleteMilestoneMap: (mapId) => {
      commit((s2) => ({ ...s2, milestoneMaps: (s2.milestoneMaps ?? []).filter((m) => m.id !== mapId) }));
    },

    addMedia: (media) => {
      commit((s2) => ({ ...s2, media: [...(s2.media ?? []), media] }));
    },

    removeMedia: (mediaId) => {
      commit((s2) => ({ ...s2, media: (s2.media ?? []).filter((m) => m.id !== mediaId) }));
    },

    deleteReport: (reportId) => {
      commit((s2) => ({ ...s2, reports: (s2.reports ?? []).filter((r) => r.id !== reportId) }));
    },

    setDefaultView: (viewId) => {
      commit((s2) => ({
        ...s2,
        defaultViewId: viewId && s2.views.some((v) => v.id === viewId) ? viewId : null,
      }));
    },

    takeBaseline: (name, takenAt, takenBy, rowIds) => {
      const { derived } = get();
      if (!derived) return;
      commit((sheet) => {
        const targets = rowIds ?? sheet.rows.map((r) => r.id);
        const rows: Record<string, BaselineRowInput> = {};
        /**
         * §5.1's **Baseline Cost**, captured with the rest.
         *
         * ⚠⚠ `null` when costing is off, NOT 0 — the distinction §8.5's PV turns
         * on. A baseline that recorded 0 for an uncosted programme would make
         * every later cost read as a variance of the entire budget, rather than
         * as "we never said what this was meant to cost".
         */
        const costOf = costOfFor(sheet, derived, useResourcePoolStore.getState().pool);
        for (const id of targets) {
          const r = derived.tasks.get(id);
          if (!r) continue;
          rows[id] = {
            start: r.start,
            finish: r.finish,
            durationDays: Math.round(
              (Date.parse(`${r.finish}T00:00:00Z`) - Date.parse(`${r.start}T00:00:00Z`)) /
                86_400_000,
            ) + 1,
            cost: costOf(String(id)),
          };
        }
        const baseline: Baseline = captureBaseline({
          id: `bsl_${crypto.randomUUID().replace(/-/g, "").slice(0, 18)}`,
          name,
          takenAt,
          takenBy,
          rows,
          partial: targets.length < sheet.rows.length,
        });
        // Append-only. An existing baseline is never touched — re-baselining
        // supersedes, it does not overwrite (§5.1).
        return {
          ...sheet,
          baselines: [...sheet.baselines, baseline],
          // The first baseline becomes primary; later ones do not steal it,
          // because changing what every variance column compares against is a
          // decision, not a side effect of taking a snapshot.
          schedule: {
            ...sheet.schedule,
            primaryBaselineId: sheet.schedule.primaryBaselineId ?? baseline.id,
          },
        };
      });
    },

    setPrimaryBaseline: (baselineId) =>
      commit((sheet) => ({ ...sheet, schedule: { ...sheet.schedule, primaryBaselineId: baselineId } })),

    /**
     * ⚠ NEGATIVE is meaningful and must not be clamped away. §4.3: "negative
     * float is permitted, displayed, and never clamped — negative float is
     * information, and hiding it is how programmes lie." A threshold of `-5`
     * asks for "critical means already five days late", which is a real way to
     * run a recovery programme; a `Math.max(0, …)` here would refuse it
     * silently.
     *
     * ⚠ Non-finite IS refused, because `Total Float ≤ NaN` is false for every
     * row and the whole programme would quietly stop being critical.
     */
    setProjectCalendar: (calendar) =>
      commit((sheet) => ({ ...sheet, schedule: { ...sheet.schedule, projectCalendar: calendar } })),

    /**
     * ⚠ Through `commit` like `setProjectCalendar` beside it, so defining a
     * calendar joins the undo stack and re-plans in the same step — a row that
     * already names the calendar starts working to it immediately rather than
     * on the next unrelated edit.
     */
    setCalendars: (calendars) =>
      commit((sheet) => ({ ...sheet, schedule: { ...sheet.schedule, calendars } })),

    /**
     * ⚠ Through `commit` like every other per-sheet setting, so it joins the
     * undo stack and `gated` re-plans against the NEW value — switching to hour
     * precision reschedules in the same step rather than leaving day-grained
     * dates on screen under a setting that says otherwise.
     */
    setHourPrecision: (on) =>
      commit((sheet) => ({ ...sheet, schedule: { ...sheet.schedule, hourPrecision: on } })),

    setAutoCalculate: (on) => {
      /**
       * ⚠ Through `commit`, so it joins the undo stack and persists like any
       * other per-sheet setting — and so `gated` sees the NEW value: switching
       * to automatic recomputes in the same step rather than leaving the stale
       * result showing under a mode that says it is current.
       */
      commit((sheet) => ({ ...sheet, schedule: { ...sheet.schedule, autoCalculate: on } }));
      /**
       * ⚠⚠ **No explicit recalculate, and the line that was here was DEAD.**
       * `commit` runs `gated` against the sheet it just produced, so with `on`
       * true the gate recomputes in that same step — I wrote
       * `if (on) get().recalculate()` after it and breaking it changed nothing,
       * which is how it was found. A redundant call that looks load-bearing is
       * the next reader's wasted hour.
       */
    },

    recalculate: () => {
      /**
       * ⚠ NOT through `commit`: recalculating is not an edit. It changes no
       * row, so it must not enter the undo stack, must not mark the file dirty,
       * and must not be replicated to a peer — every client computes its own
       * dates from the same rows (`plan.md` A5).
       */
      const { sheet } = get();
      /**
       * ⚠⚠ **This set the two fields BY HAND and would have forgotten the third.**
       * `gated`'s own docblock says it returns its values together *"so a site
       * cannot take one and forget the other"* — and this site was already
       * outside it, so adding `blockedByCycles` to the state would have left
       * **Recalculate as the one route that clears a cycle warning without
       * clearing the cycle.** Press it on a circular programme and the banner
       * would vanish while the logic stayed broken.
       *
       * ⚠ Routed through `gated` instead of adding a third field here, so the
       * next field added cannot reintroduce this. **`previous` is `null`
       * deliberately**: Recalculate is an explicit request for the truth about
       * the rows as they stand, so it must NOT retain last-valid dates — that is
       * §4.4's behaviour for an incidental edit, not for someone asking.
       */
      set(gated(sheet, null));
    },

    setCriticalThreshold: (days) =>
      commit((sheet) =>
        Number.isFinite(days)
          ? { ...sheet, schedule: { ...sheet.schedule, criticalThresholdDays: days } }
          : sheet,
      ),

    /**
     * ⚠ **No validity gate here, deliberately, and it is NOT the dormant-guard
     * shape.** `setCriticalThreshold` guards `Number.isFinite` because a number
     * has out-of-band values; `SchedulingMode` is a two-member union that
     * TypeScript closes at the boundary and `z.enum` closes at the action. A
     * third check here would be the fourth dormant guard of 2026-08-20 — one
     * that cannot fire because the layer outside it already refused.
     */
    setDefaultSchedulingMode: (mode) =>
      commit((sheet) => ({
        ...sheet,
        schedule: { ...sheet.schedule, defaultSchedulingMode: mode },
      })),

    setEacFormula: (formula) =>
      commit((sheet) => ({ ...sheet, cost: { ...sheet.cost, eacFormula: formula } })),

    deleteBaseline: (baselineId) =>
      commit((sheet) => ({
        ...sheet,
        baselines: sheet.baselines.filter((b) => b.id !== baselineId),
        schedule: {
          ...sheet.schedule,
          primaryBaselineId:
            sheet.schedule.primaryBaselineId === baselineId ? null : sheet.schedule.primaryBaselineId,
        },
      })),

    lastPaste: null,
    lockSkipped: null,
    clearPasteReport: () => set({ lastPaste: null }),
    clearIoError: () => set({ ioError: null }),

    newSheet: (seedRows = 0, projectStart) => {
      /**
       * §18.2.1's Scheduling ▸ Defaults and ▸ Progress, SEEDED (ruled
       * 2026-09-01). ⚠ `settings`, not `user` — the store's `settings` is the
       * pair already resolved through §18.1's ladder, so a workspace value the
       * firm LOCKED is policy here and an unlocked one is a default the person
       * may have overridden. Reading `user` would ignore the workspace half of
       * the row this whole section exists to author.
       *
       * ⚠ Only `File ▸ New`. A sheet OPENED from disk carries its own three,
       * and re-seeding them there would rewrite a stored programme's
       * conventions the first time this firm's machine opened it.
       */
      const ws = useSettingsStore.getState().settings;
      const sheet = createScheduleSheet(undefined, {
        defaultSchedulingMode: ws.scheduling.newRowMode,
        progressBasis: ws.progress.statedProgressWins,
        headlinePercent: ws.progress.headlinePercent,
      });
      /**
       * ⚠ Rows are seeded HERE rather than by the caller adding them afterwards: `addRow()` goes
       * through `commit`, so ten calls would be ten undo steps and a person's first Ctrl-Z on a new
       * schedule would delete a row they never added.
       */
      const withRows = seedRows > 0 ? { ...sheet, rows: Array.from({ length: seedRows }, () => createRow({})) } : sheet;
      // The New schedule chooser's start date. Absent, the factory's own default stands.
      const seeded = projectStart ? { ...withRows, schedule: { ...withRows.schedule, projectStart } } : withRows;
      openNewDocument(seeded);
    },

    newFromTemplate: (sheet) => openNewDocument(sheet),

    save: async () => {
      const { sheet, path } = get();
      try {
        if (path) {
          const written = await files.saveTo(
            sheet,
            path,
            useHistoryStore.getState().entries,
            useCommentsStore.getState().comments,
          );
          // ⚠ `null` is a web fallback's picker, cancelled: the document is NOT saved.
          if (written === null) return;
          set({ path: written, dirty: false, ioError: null });
          // §19 — a copy of what was just written. ⚠ Never throws: a failed backup is not a failed save.
          await backupAfterSave(sheet, written);
        } else {
          await get().saveAs();
        }
      } catch (e) {
        set({ ioError: e instanceof Error ? e.message : String(e) });
      }
    },

    saveAs: async () => {
      try {
        const sheet = get().sheet;
        const path = await files.saveAs(
          sheet,
          useHistoryStore.getState().entries,
          useCommentsStore.getState().comments,
        );
        // A cancelled dialog is not an error and must not clear the dirty flag —
        // telling someone their work is saved when they cancelled is the worst
        // possible lie for a file to tell.
        if (path) {
          set({ path, dirty: false, ioError: null });
          rememberFile(path, get().sheet);
          // §19 — as `save` above.
          await backupAfterSave(sheet, path);
        }
      } catch (e) {
        set({ ioError: e instanceof Error ? e.message : String(e) });
      }
    },

    openRecent: async (path, opts) => {
      try {
        const opened = await files.openPath(path, opts);
        if (!opened) {
          // The file has moved or gone. Drop it rather than leaving an entry
          // that fails every time it is clicked.
          // ⚠ A web entry's `path` is a handle KEY, so the message names the file instead.
          const name = useRecentFilesStore.getState().recent.find((r) => r.path === path)?.name;
          useRecentFilesStore.getState().remove(path);
          set({
            ioError: hasTauri()
              ? `That file is no longer at ${path}, so it has been forgotten.`
              : `${name ?? "That file"} can no longer be found, so it has been forgotten.`,
          });
          return;
        }
        // ⚠ §13.4's log comes from the FILE, replacing whatever this session
        // accumulated: the log belongs to the programme, not to the window. Merging
        // them would attribute edits made to a DIFFERENT programme to this one.
        useHistoryStore.getState().load(opened.entries ?? [], opened.total ?? 0);
        // §13.1's threads, beside history rather than folded into it: the two
        // have different lifetimes and a file may legitimately hold either alone.
        useCommentsStore.getState().load(opened.comments ?? []);
        // §13.5's centre, from WORKSPACE storage rather than from the file — a
        // subscription is personal, and one carried in the `.ammg` would hand
        // your follow list and your read state to everybody you send the
        // programme to. Keyed by sheet, because a row id is stable but not
        // unique across programmes.
        void useNotificationsStore.getState().hydrate(String(opened.sheet.id));
        replacingDocument(opened.sheet);
        set({
          sheet: opened.sheet,
          documentOpen: true,
          /**
           * ⚠⚠ **Load-bearing.** A stored `.ammg` can carry `autoCalculate:
           * false`, and passing the outgoing sheet's result would hand the
           * PREVIOUS project's dates to this one — silently, under a filename
           * that says otherwise. ⚠ NOT covered by a test: this path goes through
           * the platform file layer, so a unit test cannot reach it without
           * mocking `files.openPath`. Written down rather than assumed.
           */
          ...gated(opened.sheet, null),
          formulas: recomputeFormulas(opened.sheet),
          selection: {
            rowId: opened.sheet.rows[0]?.id ?? null,
            columnId: opened.sheet.columns[0]?.id ?? null,
          },
          path: opened.path,
          dirty: false,
          past: [],
          future: [],
          lastPaste: null,
          ioError: null,
        });
        rememberFile(opened.path, opened.sheet);
      } catch (e) {
        set({ ioError: e instanceof Error ? e.message : String(e) });
      }
    },

    openAsNew: (restored, name) => {
      /*
       * ⚠⚠ **`path: null` and `dirty: true` are the whole of "never overwriting the current one
       * silently".** With no path, Save asks where (Save As) and autosave does nothing — autosave
       * only ever writes a document that already has a file. The NAME is changed too, so the Save
       * As dialog does not offer the original's filename by default.
       * ⚠ The sheet keeps its id: it is the same schedule, restored, and its next backups file
       * beside the ones it came from.
       */
      const opened = { ...restored, sheet: { ...restored.sheet, name } };
      useHistoryStore.getState().load(opened.entries ?? [], opened.total ?? 0);
      useCommentsStore.getState().load(opened.comments ?? []);
      void useNotificationsStore.getState().hydrate(String(opened.sheet.id));
      replacingDocument(opened.sheet);
      set({
        sheet: opened.sheet,
        documentOpen: true,
        // ⚠ `null` for `openFile`'s reason: a restored file computes once, even in manual mode.
        ...gated(opened.sheet, null),
        formulas: recomputeFormulas(opened.sheet),
        selection: {
          rowId: opened.sheet.rows[0]?.id ?? null,
          columnId: opened.sheet.columns[0]?.id ?? null,
        },
        view: freshView(),
        path: null,
        dirty: true,
        past: [],
        future: [],
        lastPaste: null,
        ioError: null,
      });
    },

    openFile: async () => {
      try {
        const opened = await files.open();
        if (!opened) return;
        // ⚠ §13.4's log comes from the FILE, replacing whatever this session
        // accumulated: the log belongs to the programme, not to the window. Merging
        // them would attribute edits made to a DIFFERENT programme to this one.
        useHistoryStore.getState().load(opened.entries ?? [], opened.total ?? 0);
        // §13.1's threads, beside history rather than folded into it: the two
        // have different lifetimes and a file may legitimately hold either alone.
        useCommentsStore.getState().load(opened.comments ?? []);
        // §13.5's centre, from WORKSPACE storage rather than from the file — a
        // subscription is personal, and one carried in the `.ammg` would hand
        // your follow list and your read state to everybody you send the
        // programme to. Keyed by sheet, because a row id is stable but not
        // unique across programmes.
        void useNotificationsStore.getState().hydrate(String(opened.sheet.id));
        replacingDocument(opened.sheet);
        set({
          sheet: opened.sheet,
          documentOpen: true,
          // ⚠ `null` — an OPENED file computes once even in manual mode. See above:
          // inheriting would put the previous project's dates on this one.
          ...gated(opened.sheet, null),
        formulas: recomputeFormulas(opened.sheet),
          selection: {
            rowId: opened.sheet.rows[0]?.id ?? null,
            columnId: opened.sheet.columns[0]?.id ?? null,
          },
          // A JSON container opened on the desktop is dirty on arrival: saving it
          // writes a real .amsq, and the user should be nudged to do that.
          // ⚠ ON THE DESKTOP ONLY, as the line above always said. On the web EVERY file is
          // the JSON container, so this marked every freshly opened file unsaved — and the
          // leave-page prompt then fired for a file nobody had touched (WEB_PARITY.md #4).
          // ⚠ And the web KEEPS the file's name as its path, as its Save does: with no path the
          // status bar called a file just opened from disk "Unsaved schedule".
          path: opened.json && hasTauri() ? null : opened.path,
          dirty: opened.json && hasTauri(),
          past: [],
          future: [],
          lastPaste: null,
          ioError: null,
        });
        // Only a real path is worth remembering. A JSON container opened on the
        // desktop has none yet, and an entry pointing nowhere is worse than a
        // shorter list.
        if (!opened.json && opened.path) rememberFile(opened.path, opened.sheet);
      } catch (e) {
        set({ ioError: e instanceof Error ? e.message : String(e) });
      }
    },

    copyBlock: (rowIds, columnIds) => {
      const sheet = get().sheet;
      const block: Block = rowIds.map((rid) => {
        const row = sheet.rows.find((r) => r.id === rid);
        return columnIds.map((cid) => {
          const col = sheet.columns.find((c) => c.id === cid);
          return row && col ? editText(row.cells[cid] ?? null, col) : "";
        });
      });
      return toTsv(block);
    },

    fillDown: (rowId, columnId, count) =>
      commit((sheet) => {
        const at = sheet.rows.findIndex((r) => r.id === rowId);
        if (at < 0) return sheet;
        const value = sheet.rows[at].cells[columnId] ?? null;
        const rows = [...sheet.rows];
        const targets = rows.slice(at + 1, at + 1 + count).map((r) => r.id as string);
        const { allowed, skipped } = unlockedOnly(sheet, targets);
        noteLockSkipped(skipped);
        for (let i = 1; i <= count && at + i < rows.length; i++) {
          if (!allowed.has(rows[at + i].id as string)) continue; // §2.2 — locked
          rows[at + i] = {
            ...rows[at + i],
            cells: { ...rows[at + i].cells, [columnId]: value },
          };
        }
        return { ...sheet, rows };
      }),

    fillSeries: (columnIds, sourceRowIds, targetRowIds, calendarDays) => {
      if (targetRowIds.length === 0 || sourceRowIds.length === 0) return;
      commit((sheet) => {
        const plan = planFillSeries(sheet, columnIds, sourceRowIds, targetRowIds, calendarDays);
        const rows = sheet.rows.map((r) => ({ ...r, cells: { ...r.cells } }));
        const indexOf = new Map(rows.map((r, i) => [r.id, i]));
        const { allowed, skipped } = unlockedOnly(sheet, targetRowIds as string[]);
        noteLockSkipped(skipped);
        for (const [columnId, values] of plan) {
          targetRowIds.forEach((id, i) => {
            const at = indexOf.get(id);
            if (at === undefined || !allowed.has(id as string)) return; // §2.2 — locked
            rows[at].cells[columnId] = values[i] ?? null;
          });
        }
        return { ...sheet, rows };
      });
    },

    clearBlock: (rowIds, columnIds) => {
      if (rowIds.length === 0 || columnIds.length === 0) return;
      commit((sheet) => {
        // §2.2 — Cut and Delete over a range clear through here; a locked row keeps its cells.
        const { allowed: wanted, skipped } = unlockedOnly(sheet, rowIds as string[]);
        noteLockSkipped(skipped);
        const colById = new Map(sheet.columns.map((c) => [c.id, c]));
        return {
          ...sheet,
          rows: sheet.rows.map((r) => {
            if (!wanted.has(r.id as string)) return r;
            const cells = { ...r.cells };
            for (const columnId of columnIds) {
              const column = colById.get(columnId);
              if (!column || isDerivedColumn(column)) continue;
              // ⚠ `""`, matching what the `Delete` key writes. `null` would be a
              // second way to say "empty" in a store that already has one, and
              // the two would eventually be compared.
              cells[columnId] = "";
            }
            return { ...r, cells };
          }),
        };
      });
    },

    fillRight: (rowIds, sourceColumnId, targetColumnIds) => {
      if (rowIds.length === 0 || targetColumnIds.length === 0) return;
      commit((sheet) => {
        const byId = new Map(sheet.rows.map((r) => [r.id, r]));
        const colById = new Map(sheet.columns.map((c) => [c.id, c]));
        const rows = sheet.rows.map((r) => ({ ...r, cells: { ...r.cells } }));
        const indexOf = new Map(rows.map((r, i) => [r.id, i]));
        const { allowed, skipped } = unlockedOnly(sheet, rowIds as string[]);
        noteLockSkipped(skipped);

        for (const rowId of rowIds) {
          const at = indexOf.get(rowId);
          if (at === undefined || !allowed.has(rowId as string)) continue; // §2.2 — locked
          const value = byId.get(rowId)?.cells[sourceColumnId] ?? null;
          for (const columnId of targetColumnIds) {
            const column = colById.get(columnId);
            if (!column || isDerivedColumn(column)) continue;
            // An empty source clears the target — the same answer `fillDown`
            // gives, and the one that lets a fill undo a fill.
            if (value === null || value === undefined) {
              rows[at].cells[columnId] = null;
              continue;
            }
            const result = coerce(String(value), column);
            if (result.ok) rows[at].cells[columnId] = result.value;
          }
        }
        return { ...sheet, rows };
      });
    },

    fillSeriesAcross: (rowIds, sourceColumnIds, targetColumnIds, calendarDays) => {
      if (rowIds.length === 0 || sourceColumnIds.length === 0 || targetColumnIds.length === 0) return;
      commit((sheet) => {
        const byId = new Map(sheet.rows.map((r) => [r.id, r]));
        const colById = new Map(sheet.columns.map((c) => [c.id, c]));
        const isWorkingDay = workingDayPredicate(sheet, sourceColumnIds, rowIds, byId);

        const rows = sheet.rows.map((r) => ({ ...r, cells: { ...r.cells } }));
        const indexOf = new Map(rows.map((r, i) => [r.id, i]));
        const { allowed, skipped } = unlockedOnly(sheet, rowIds as string[]);
        noteLockSkipped(skipped);

        for (const rowId of rowIds) {
          const at = indexOf.get(rowId);
          if (at === undefined || !allowed.has(rowId as string)) continue; // §2.2 — locked
          const source = sourceColumnIds.map((c) => byId.get(rowId)?.cells[c] ?? null);
          // The SOURCE column decides what kind of series this is; the target
          // column decides whether the value is allowed to land there.
          const values = fillValues(
            source,
            targetColumnIds.length,
            { calendarDays, isWorkingDay },
            colById.get(sourceColumnIds[sourceColumnIds.length - 1]),
          );
          targetColumnIds.forEach((columnId, i) => {
            const column = colById.get(columnId);
            if (!column || isDerivedColumn(column)) return;
            const raw = values[i];
            if (raw === null || raw === undefined) {
              rows[at].cells[columnId] = null;
              return;
            }
            // ⚠ Coerced per target, and DROPPED rather than forced when it will
            // not fit. Writing "Zone 3" into a number column as NaN, or a date
            // column as a string, corrupts the column's type quietly — §3.2's
            // paste rule is "nothing is silently dropped", and the honest
            // equivalent here is to leave the cell alone.
            const result = coerce(String(raw), column);
            if (result.ok) rows[at].cells[columnId] = result.value;
          });
        }
        return { ...sheet, rows };
      });
    },

    pasteAt: (text, rowId, columnId) => {
      const sheet = get().sheet;
      const block = parseTsv(text);
      const indents = detectIndent(block);
      const startRow = sheet.rows.findIndex((r) => r.id === rowId);
      const startCol = sheet.columns.findIndex((c) => c.id === columnId);
      const report: PasteReport = {
        cellsPasted: 0,
        rowsAdded: 0,
        failures: [],
        notes: [],
        columnsOverflowed: 0,
      };
      if (startRow < 0 || startCol < 0) return report;

      const rows = [...sheet.rows];
      // Expand to fit rather than truncating (§3.2). A paste that quietly stops
      // at the last existing row is the worst possible outcome.
      const needed = startRow + block.length - rows.length;
      // D14. ⚠ Chained from the previous key rather than recomputed per row: the
      // rows being added are consecutive siblings, so each one's key is the last
      // one's successor, and asking the array again each time would be quadratic in
      // the size of a paste for an answer that is already known.
      //
      // ⚠ These are PROVISIONAL. The indent pass below can re-parent any of them,
      // which puts them in a sibling set these keys were not computed against —
      // `reconcileOrders` at the end is what settles it.
      let prevOrder: string | null = null;
      for (let i = 0; i < needed; i++) {
        const parentId = rows[rows.length - 1]?.parentId ?? null;
        prevOrder = prevOrder === null ? orderAtEnd(rows, parentId) : orderBetween(prevOrder, null);
        rows.push({ id: newId("row"), parentId, order: prevOrder, cells: {} });
        report.rowsAdded++;
      }

      const locked = new Set(sheet.lockedRows ?? []);
      block.forEach((line, r) => {
        const target = rows[startRow + r];
        if (!target) return;
        // §2.2 — a locked row refuses the paste, and the paste REPORTS it rather than dropping it.
        if (locked.has(target.id)) {
          line.forEach((raw, c) => {
            const col = sheet.columns[startCol + c];
            if (col) report.failures.push({ rowId: target.id, columnId: col.id, raw, reason: "This row is locked — unlock it to edit." });
          });
          return;
        }
        const cells = { ...target.cells };
        line.forEach((raw, c) => {
          const col = sheet.columns[startCol + c];
          if (!col) {
            report.columnsOverflowed = Math.max(
              report.columnsOverflowed,
              startCol + line.length - sheet.columns.length,
            );
            return;
          }
          const text = c === 0 ? stripIndent(raw) : raw;
          const result = coerce(text, col);
          if (result.ok) {
            cells[col.id] = result.value;
            report.cellsPasted++;
            if (result.note) report.notes.push({ rowId: target.id, columnId: col.id, note: result.note });
          } else {
            report.failures.push({
              rowId: target.id,
              columnId: col.id,
              raw: text,
              reason: result.reason,
            });
          }
        });
        rows[startRow + r] = { ...target, cells };
      });

      // Indentation, applied after the values so parents exist to point at.
      if (indents.some((n) => n > 0)) {
        const stack: RowId[] = [];
        block.forEach((_, r) => {
          const depth = indents[r];
          const row = rows[startRow + r];
          if (!row) return;
          stack.length = Math.min(stack.length, depth);
          rows[startRow + r] = { ...row, parentId: depth > 0 ? (stack[depth - 1] ?? null) : null };
          stack[depth] = row.id;
        });
      }

      // ⚠ `pasteAt` builds its own `set` rather than going through `commit` (it has
      // a report to return), so D14's repair has to be repeated here. That is the
      // second call site of two, and it is exactly the shape of bug this codebase
      // keeps finding: a method that is correct, and a caller that never reaches it.
      const next = { ...sheet, rows: reconcileOrders(rows) };
      const derivedBefore = get().derived;
      set({
        sheet: next,
        ...gated(next, get().derived),
        formulas: recomputeFormulas(next),
        past: [...get().past, sheet].slice(-UNDO_LIMIT),
        future: [],
        lastPaste: report,
      });
      // §11 — a paste is an edit like any other, so the triggers hear it (`onCommitted`).
      notifyCommitted(sheet, next, derivedBefore, get().derived);
      return report;
    },

    undo: () => {
      const { past, sheet, future } = get();
      const restored = past[past.length - 1];
      if (!restored) return;
      // ⚠ §11.1's run history survives undo — see `AutomationRunSchema`. Undo reverses a run's edits,
      // not the record that it ran; forgetting would also rewind a time-based rule's clock.
      const previous = carryRuns(restored, sheet);
      // ⚠ Undoing the worked example back to the schedule it replaced is a replacement too.
      if (previous.id !== sheet.id) replacingDocument(previous);
      set({
        sheet: previous,
        ...gated(previous, get().derived),
        formulas: recomputeFormulas(previous),
        past: past.slice(0, -1),
        future: [sheet, ...future].slice(0, UNDO_LIMIT),
      });
      restoreFrozen(frozenOnUndo.get(restored));
    },
    redo: () => {
      const { past, sheet, future } = get();
      const redone = future[0];
      if (!redone) return;
      const next = carryRuns(redone, sheet);
      if (next.id !== sheet.id) replacingDocument(next);
      set({
        sheet: next,
        ...gated(next, get().derived),
        formulas: recomputeFormulas(next),
        past: [...past, sheet].slice(-UNDO_LIMIT),
        future: future.slice(1),
      });
      restoreFrozen(frozenOnRedo.get(redone));
    },
    canUndo: () => get().past.length > 0,
    canRedo: () => get().future.length > 0,
  };
});

// Dev-only handle. Lets the store be driven from the console when verifying
// behaviour that needs a user gesture in the real UI — the clipboard especially.
//
// `import.meta.env` is Vite's, and it does not exist in Node — so this must be
// probed, not read. It broke the moment the conductor imported the store, which
// is a warning worth heeding: `docs/hosting.md` §2.11 has the SERVER dispatching
// these same actions headlessly, and anything reaching for a bundler global will
// fail there too.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqStore?: unknown }).__sqStore = useSheetStore;
}

/** Visible rows, respecting collapse. Ancestors of a match are never hidden (§3.4). */
/**
 * Is there work on screen that closing the window would throw away?
 *
 * ## ⛔⛔ TWO FLAGS, ONE QUESTION — AND `dirty` ALONE ANSWERS IT WRONG
 *
 * `dirty` is set by `commit()`, so an OPEN CELL EDITOR sets nothing: the draft lives in `Grid`'s
 * local state until Enter. Somebody who types into a cell and presses ✕ loses exactly the keystrokes
 * they just made, and the close guard — which reads this — waves them through without a question.
 *
 * ⚠⚠ They stay SEPARATE flags rather than `pendingEdit` folding into `dirty`. `dirty` means the
 * DOCUMENT has changes a save would write, and a draft is not one of those: fold them and `save()`
 * reports success having written nothing of the draft, which is the lie `sheetStore` already refuses
 * to tell about a cancelled Save-As.
 * ▶ So the guard asks THIS, and the dialog asks the two flags apart to word itself honestly.
 */
export function hasUnsavedWork(s: { dirty: boolean; pendingEdit: boolean }): boolean {
  return s.dirty || s.pendingEdit;
}

export function visibleRows(sheet: Sheet, collapsed: Set<RowId>): Row[] {
  const hidden = new Set<RowId>();
  for (const id of collapsed) {
    for (const d of descendantsOf(sheet.rows, id)) hidden.add(d.id);
  }
  return sheet.rows.filter((r) => !hidden.has(r.id));
}

export function hasChildren(sheet: Sheet, rowId: RowId): boolean {
  return childrenOf(sheet.rows, rowId).length > 0;
}

export { findSystemColumn };
