import type { ProjectCalendar } from "../model/scheduleSettings";
import type { DateFormat } from "../model/displayFormat";
import type { TimescalePair, BarLabels, BarLabelSlot, Filter, LinkMode, View } from "../model/view";
import type { Report } from "../model/report";
import type { Dashboard } from "../model/dashboard";
import type { Snapshot } from "../model/snapshot";
import type { Pack } from "../model/pack";
import type { AutomationRule, AutomationRun } from "../model/automation";
import type { WorkflowRequest } from "../model/workflowRequest";
import type { DocumentLink, RecordDelayReviewItem, RecordDelayReviewStatus, RecordTimeFeedMode } from "../model/interop";
import type { RowAttachment } from "../model/attachment";
import type { ChecklistItem } from "../model/checklist";
import type { NetworkCanvas } from "../model/networkCanvas";
import type { MoodboardLayout } from "../model/moodboard";
import type { Media, MilestoneMap } from "../model/milestoneMap";
import type { Underlay } from "../model/underlay";
import type { DockLayout } from "../model/workspace";
import type { LookaheadSettings, LookaheadTarget } from "../model/lookAheadSettings";
import type { ExportedLink } from "../model/quantityLink";
import { type ImportReport } from "../model/quantityBinding";
import type { CellValue, ColumnId, ColumnType, RowId, SchedulingMode, Sheet, SheetId } from "../model";
import type { ScopedValue } from "../model/settingScope";
import type { ColumnValidation } from "../model/column";
import type { ColumnSetConflict, ColumnSetEntry } from "../model/columnSet";
import type { SymbolSetId } from "../model/symbols";
import type { Assignment } from "../model/assignment";
import type { EacFormula } from "../model/costSettings";
import type { CostAllocation } from "../model/costCode";
import type { Fragnet, ImpactRecord } from "../model/fragnet";
import type { Scenario } from "../model/scenario";
import type { EvaluationResult } from "../engine/formula/evaluate";
import type { FormatRule, RowFormat } from "../model/formatting";
import type { RuleSet } from "../model/ruleSet";
import type { PeriodBand } from "../model/periodBand";
import type { DuplicatePlan } from "../model/duplicateRows";
import type { TaskTemplateInsertPlan } from "../model/taskTemplate";
import type { ResourceCalendar } from "../model/resourceCalendar";
import type { CreatedRecurring, RecurrenceEdit, RecurrencePattern } from "../model/recurrence";
import type { SharedScenario } from "../model/scenarioShare";
import type { ScenarioContent } from "../model/scenario";
import * as files from "../platform/file";
import type { SavedSearch } from "../model/savedSearch";
import type { ScheduleResult, Cycle } from "../engine/schedule/types";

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
  /** Optional second baseline overlaid alongside the primary/compared baseline in Gantt. */
  secondaryBaselineId?: string | null;
  /** Toggle compact inline float & variance badges next to Gantt bars. */
  showGanttBadges?: boolean;
  /**
   * Compare scenarios — which scenario the Gantt draws as ghost bars under the current schedule's,
   * in the baseline bars' place. View state like `compareBaselineId`: looking at a what-if changes
   * no cell. A dangling id (the scenario was discarded) draws the baseline again.
   */
  compareScenarioId?: string | null;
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
  /** §6.3 — soft per-lane WIP limits for the board view, keyed by grouping column id then lane key. */
  boardWipLimits: Record<string, Record<string, number>>;
  /** Currently active saved view id, if a saved view is active (`null` otherwise; runtime view state). */
  activeViewId: string | null;
  /** §6.3 — columns shown on Board cards in order (empty uses default first two visible non-grouping columns). */
  boardFieldColumnIds: string[];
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

/** A traced row and which way: what drives it, what it drives, or both directions. */
export interface TraceState {
  rowId: RowId;
  direction: "drivers" | "successors" | "both";
}

/**
 * A scenario open for editing (0.6.5) — see `sheetHelpers.ts` / `liveSheet`.
 */
export interface ScenarioEdit {
  scenarioId: string;
  /** The live schedule's own rows, columns, settings and patterns, parked while the scenario is on screen. */
  live: ScenarioContent;
  /** The scenario's content as it was when opened — what Undo of the visit puts back. */
  entry: ScenarioContent;
  /** The live schedule's undo history, parked: the scenario starts with an empty one of its own. */
  livePast: Sheet[];
  liveFuture: Sheet[];
  /** A colleague's SHARED scenario, open to look at (0.6.6) — every edit refused. */
  readOnly?: boolean;
}

/**
 * A scenario the room holds (0.6.6) — shared by a colleague, or by this person and held in the room
 * whether or not this file has it. `mine` is "shared by this person's identity".
 */
export interface RoomScenario extends SharedScenario {
  mine: boolean;
}

/**
 * A room scenario that was withdrawn by its sharer (0.6.6).
 */
export interface ScenarioUnshared {
  scenarioId: string;
  name: string;
  /** Who unshared it, as the badge names them — only the person who shared it can. */
  by: string;
  wasOpen: boolean;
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

export interface SheetState {
  sheet: Sheet;
  /** All sheets in the active project (contains `sheet`; length 1 for single-sheet documents). */
  sheets: Sheet[];
  /** Per-project settings overrides (§18.1), persisted with the `.amsq` document. */
  projectSettings: Record<string, ScopedValue>;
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
  /** The scenario open for editing, or null when the live schedule is on screen. */
  scenarioEdit: ScenarioEdit | null;
  /** The scenarios the ROOM holds (0.6.6). Session state, never in the file. */
  sharedScenarios: RoomScenario[];
  /** This person's own scenarios that are shared with the room, by id -> sharedAt epoch ms. */
  scenarioShares: Readonly<Record<string, number>>;
  /** The last room scenario its sharer withdrew while visible (0.6.6), or null. */
  scenarioUnshared: ScenarioUnshared | null;

  select: (rowId: RowId | null, columnId: ColumnId | null) => void;
  extendSelection: (rowId: RowId, columnId: ColumnId) => void;
  /**
   * Replace the selection outright — Ctrl/Cmd-click's toggle and the timeline's rubber band, both
   * built by `./rowSelection.ts`, and Esc putting back the selection a band started from.
   */
  setSelection: (selection: Selection) => void;
  setSearch: (search: string) => void;
  toggleSort: (columnId: ColumnId, additive?: boolean) => void;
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
  /** Toggle an optional second baseline overlay bar in Gantt. View state, never a commit. */
  setSecondaryBaseline: (baselineId: string | null) => void;
  /** Show or hide compact inline float & variance badges beside Gantt bars. */
  setShowGanttBadges: (show: boolean) => void;
  /** The scenario the Gantt overlays as ghost bars, or null. View state, not a commit. */
  setCompareScenario: (scenarioId: string | null) => void;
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
  /** §6.3 — set or clear a soft WIP limit for a board lane (`null` or `<= 0` clears). View state, not a commit. */
  setBoardWipLimit: (columnId: string, laneKey: string, limit: number | null) => void;
  /** §6.3 — configure columns shown on each Board card (`[]` resets to default). View state, not a commit. */
  setBoardFieldColumnIds: (columnIds: string[]) => void;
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
    extra?: {
      symbolSet?: SymbolSetId;
      values?: string[];
      restrictToListValues?: boolean;
      colors?: Record<string, string>;
      multiSelect?: boolean;
    },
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
  setColumnValues: (
    columnId: ColumnId,
    values: string[],
    extra?: { colors?: Record<string, string>; multiSelect?: boolean },
  ) => void;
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
  /** Duplicate an existing own or shared scenario into a new independent scenario on this sheet. */
  duplicateScenario: (scenarioId: string, name: string, createdAt: string, createdBy?: string) => Scenario | null;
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
  /** §4.10's Adopt — merge whole + new columns from scenario in one commit. */
  adoptScenario: (scenarioId: string) => string[] | null;
  /** Open a scenario for editing (0.6.5). Returns null when opened, or reason why not. */
  editScenario: (scenarioId: string) => string | null;
  /** Return to live schedule; pushes one Undo step on live history if the scenario changed. */
  stopEditingScenario: () => { name: string; changed: boolean } | null;
  /** Share one of this schedule's scenarios with the room (0.6.6). */
  shareScenario: (scenarioId: string, at: number) => string | null;
  /** Stop sharing one of this person's scenarios. */
  unshareScenario: (scenarioId: string) => string | null;
  /** Share a copy of a scenario under a new id when a colleague already holds that id. */
  shareScenarioAsCopy: (scenarioId: string, at: number) => { copy: Scenario } | { error: string };
  /** Apply or withdraw a shared scenario from the room (0.6.6). */
  applyRemoteScenario: (scenarioId: string, shared: SharedScenario | null, mine: boolean) => void;
  /** End of session: clear room scenarios and local share tracking. */
  clearRoomScenarios: () => void;
  /** Open a room scenario read-only to look at (0.6.6), or edit if own. */
  viewScenario: (scenarioId: string) => string | null;
  /**
   * §5.6 — insert a fragnet into a scenario and record the impact.
   *
   * ⚠ Returns the record rather than only storing it, so a caller can show the
   * effect straight away. ⚠ ONE commit: the inserted rows and the impact record
   * are one decision, and §5.6 requires them "captured together".
   */
  /** §5.6 — save or replace a reusable fragnet template on the sheet. */
  saveFragnet: (fragnet: Fragnet) => void;
  insertFragnet: (
    fragnetId: string,
    scenarioId: string,
    attachToRowId: string,
    name: string,
    createdAt: string,
  ) => ImpactRecord | null;
  setColumnWidth: (columnId: ColumnId, width: number) => void;
  /** Apply a reusable column set onto the active sheet in one undo step. */
  applyColumnSet: (entries: readonly ColumnSetEntry[]) => {
    added: string[];
    skipped: string[];
    conflicts: ColumnSetConflict[];
  };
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
  /** Per-column display date format override (`null` clears back to the global setting). */
  setColumnDateFormat: (columnId: ColumnId, format: DateFormat | null) => void;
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
  applyRemoteCells: (writes: { rowId: RowId; columnId: ColumnId; value: CellValue }[], options?: { inOrder?: boolean }) => void;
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
  /** Apply a person's resource calendar that arrived from the room. */
  applyRemoteResourceCalendar: (resourceId: string, value: unknown) => boolean;
  /** Apply the room's Mood Board layout carried via `resourceId: "__moodboard__"`. */
  applyRemoteMoodboard: (value: unknown) => boolean;
  applyRemoteSummarySync: (value: unknown) => boolean;
  /** Apply a recurring task pattern that arrived from the room. */
  applyRemoteRecurrence: (summaryId: string, value: unknown) => boolean;
  /** Apply a column schema change or deletion that arrived from the room (wire 1.3.0). */
  applyRemoteColumn: (columnId: string, value: unknown, after?: string | null) => "unreadable" | "system-column" | null;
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
  /** Insert a planned task template in one commit, folding any new recurring summaries. */
  insertTaskTemplate: (plan: TaskTemplateInsertPlan) => void;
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
  reorderRule: (ruleId: string, toIndex: number) => void;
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
  updateView: (viewId: string) => boolean;
  renameView: (viewId: string, name: string) => boolean;
  applyView: (viewId: string) => void;
  duplicateView: (viewId: string, name: string) => string | null;
  importViews: (views: View[]) => number;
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
  /** Per-row checklist items (`checklists[rowId]`), committed in one undo step. */
  setRowChecklist: (rowId: RowId, items: ChecklistItem[]) => void;
  /** Interactive Network Diagram layout, mode, routing, and custom flow edges (one undo step). */
  setNetworkLayout: (updater: (prev: NetworkCanvas) => NetworkCanvas) => void;
  /** Freeform Mood Board / Design Board cards, frames, and swatches (one undo step). */
  setMoodboardLayout: (updater: (prev: MoodboardLayout) => MoodboardLayout) => void;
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
  updateMediaPlacement: (
    mediaId: string,
    patch: { ganttOffsetX?: number | null; ganttOffsetY?: number | null; ganttHeight?: number | null },
  ) => void;
  /** §13.2 — general file attachments bound to rows, one undo step each. */
  attachRowFile: (attachment: RowAttachment) => void;
  /** Create or update a sheet-level named summary variable (`[Name]#`). Returns its id. */
  upsertSummaryField: (input: {
    id?: string;
    name: string;
    type?: "number" | "currency" | "percent" | "text" | "checkbox" | "date";
    value?: string | number | boolean | null;
    description?: string;
    locked?: boolean;
  }) => string;
  /** Delete a sheet-level named summary variable by id or case-insensitive name. */
  deleteSummaryField: (idOrName: string) => void;
  /** Snapshot the current sheet's editable scalar `summaryFields` as a named VE scenario. Returns its id. */
  saveSummaryScenario: (input: { id?: string; name: string; note?: string }) => string;
  /** Apply a saved VE scenario by id or name onto the sheet's editable scalar `summaryFields`. */
  applySummaryScenario: (idOrName: string) => boolean;
  /** Delete a saved VE scenario by id or name. */
  deleteSummaryScenario: (idOrName: string) => boolean;
  removeRowAttachment: (attachmentId: string) => void;
  renameRowAttachment: (attachmentId: string, name: string) => void;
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
  /** §4.1's resource calendar — one person's week, hours and dated leave, or null. */
  setResourceCalendar: (resourceId: string, calendar: ResourceCalendar | null) => void;
  /** Insert a recurring task (summary row + occurrence rows) in one commit. */
  createRecurring: (input: { name: string; pattern: RecurrencePattern; after?: string | null }) => CreatedRecurring | { error: string };
  /** Change how a recurring task repeats, preserving started/finished occurrences. */
  editRecurrence: (summaryId: string, pattern: RecurrencePattern) => RecurrenceEdit | { error: string };
  /** Stop a task repeating; occurrences stay as ordinary tasks. */
  stopRecurrence: (summaryId: string) => boolean;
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
  setBaseCurrency: (currency: string) => void;
  setExchangeRate: (currency: string, rateToBase: number, effectiveFrom?: string | null) => void;
  removeExchangeRate: (currency: string, effectiveFrom?: string | null) => void;
  deleteBaseline: (baselineId: string) => void;

  /** §3.2 — expands the sheet to fit, coerces per column, reports everything. */
  pasteAt: (
    text: string,
    rowId: RowId,
    columnId: ColumnId,
    targetRange?: { rowIds: RowId[]; columnIds: ColumnId[] },
  ) => PasteReport;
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
  newFromTemplate: (sheet: Sheet, allSheets?: Sheet[]) => void;
  closeDocument: () => void;
  save: () => Promise<void>;
  saveAs: () => Promise<void>;
  openFile: () => Promise<void>;
  /** Open an `.amsq` / `.json` document directly from in-memory bytes (e.g. PWA file handler launch). */
  openWebBytes: (name: string, bytes: Uint8Array) => Promise<void>;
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

  /** Multi-sheet project operations (spec.md §1.1, §4.4, plan.md D20). */
  addSheet: (name?: string, scheduleEnabled?: boolean, switchTo?: boolean) => SheetId;
  /** Insert a pre-built Sheet (e.g. plain non-schedule workbook tab or locked Pay App archive). */
  insertProjectSheet: (incoming: Sheet, switchTo?: boolean, afterSheetId?: SheetId) => SheetId;
  addKanbanSheet: (name?: string, switchTo?: boolean) => SheetId;
  addChangeSheet: (name?: string, switchTo?: boolean) => SheetId;
  addSovSheet: (opts?: {
    name?: string;
    direction?: "outgoing" | "incoming";
    counterparty?: string;
    contractRef?: string;
    currency?: string;
    defaultRetentionPercent?: number;
    materialsRetentionPercent?: number | null;
    switchTo?: boolean;
  }) => SheetId;
  updateSovConfig: (
    sheetId: SheetId,
    updater: (prev: NonNullable<Sheet["sov"]>) => NonNullable<Sheet["sov"]>,
  ) => boolean;
  applySovCells: (
    sheetId: SheetId,
    updates: readonly { rowId: RowId; colId: ColumnId; value: CellValue }[],
  ) => boolean;
  /** Edit a single cell on any sheet in the project (routes through `setCell` when active). */
  setCellOnSheet: (sheetId: SheetId, rowId: RowId, columnId: ColumnId, value: CellValue) => boolean;
  /** Copy, move, or create a cross-sheet linked row on a sibling sheet in this project. */
  copyRowToSheet: (
    sourceRowId: RowId,
    targetSheetId: SheetId,
    opts?: { move?: boolean; link?: { type: "FS" | "SS" | "FF" | "SF"; lagDays: number } },
  ) => { createdRowId: RowId; targetSheetName: string } | { error: string };
  /** Record an in-app update or approval request created by automation. */
  addWorkflowRequest: (req: WorkflowRequest) => void;
  /** Apply values submitted in response to an in-app update request. */
  respondUpdateRequest: (
    requestId: string,
    values: Record<string, string>,
    opts?: { comment?: string; at?: number },
  ) => { updatedColumns: string[]; problems: string[] } | { error: string };
  /** Record an approval or rejection against a workflow approval request. */
  respondApprovalRequest: (
    requestId: string,
    approver: string,
    decision: "approved" | "rejected",
    opts?: { comment?: string; at?: number },
  ) => { status: "pending" | "approved" | "rejected"; locked: boolean; outcomeWritten: boolean } | { error: string };
  /** Configure how approved external time entries feed Units % complete. */
  setRecordTimeFeedMode: (mode: RecordTimeFeedMode) => void;
  /** Attach a document link (or plain URL fallback) to a row for days-of-cover tracking. */
  addDocumentLink: (rowId: RowId, link: DocumentLink) => void;
  /** Update fields on an existing linked document. */
  updateDocumentLink: (rowId: RowId, linkId: string, patch: Partial<DocumentLink>) => void;
  /** Remove a linked document from a row. */
  removeDocumentLink: (rowId: RowId, linkId: string) => void;
  /** Record a published calendar feed link on the active sheet. */
  recordCalendarFeed: (feed: NonNullable<Sheet["calendarFeeds"]>[number]) => void;
  /** Queue daily-log delay items imported from Record for review only (never auto-applied). */
  queueRecordDelays: (items: readonly RecordDelayReviewItem[]) => { added: number; updated: number };
  /** Update review status (and optional note) on a queued Record delay item. */
  updateRecordDelayStatus: (recordId: string, status: RecordDelayReviewStatus, note?: string) => boolean;
  /** Update column metadata (locked state, description, options) without altering column type. */
  setColumnMeta: (
    columnId: ColumnId,
    meta: { locked?: boolean; description?: string; options?: Record<string, unknown> },
  ) => void;
  switchSheet: (sheetId: SheetId) => boolean;
  renameSheet: (sheetId: SheetId, name: string) => boolean;
  duplicateSheet: (sheetId: SheetId, name?: string) => SheetId | null;
  reorderSheet: (sheetId: SheetId, toIndex: number) => boolean;
  setSheetScheduleEnabled: (sheetId: SheetId, enabled: boolean) => boolean;
  deleteSheet: (sheetId: SheetId) => boolean;
  /** Align calendar, data date, start date, precision, critical threshold, and progress basis across scheduled project sheets. */
  syncProjectScheduleConventions: () => { syncedSheets: number; names: string[] };
  /** Capture a synchronized named baseline across all scheduled sheets in the active project. */
  takeProjectBaseline: (name: string, takenAt: string, takenBy?: string) => { name: string; sheetCount: number; sheets: string[] };
  setProjectSetting: (path: string, value: unknown) => void;
  clearProjectSetting: (path: string) => void;
  openProject: (
    sheets: Sheet[],
    activeSheetId?: SheetId,
    projectSettings?: Record<string, ScopedValue>,
    filePath?: string | null,
  ) => void;
}

export type CommitListener = (before: Sheet, after: Sheet, derivedBefore: ScheduleResult | null, derivedAfter: ScheduleResult | null) => void;
