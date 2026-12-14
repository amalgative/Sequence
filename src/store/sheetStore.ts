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

import { type TraceState, type LookAheadViewState, type SheetState } from "./sheetTypes";
import { UNDO_LIMIT, frozenOnUndo, frozenOnRedo, recompute, gated, syncProjectSheets, rememberFile, recomputeFormulas, placeRemoteRow, isDescendant, notifyCommitted, carryRuns, keepSelectionOnRows } from "./sheetHelpers";
import { createArtifactsSlice } from "./slices/artifactsSlice";
import { createClipboardFillSlice } from "./slices/clipboardFillSlice";
import { hoursPerDayOf } from "../model/scheduleSettings";
import { applyDock } from "../model/viewSurfaces";
import { LookaheadSettingsSchema } from "../model/lookAheadSettings";
import { readQuantityLinkDocument } from "../model/quantityLink";
import { acceptQuantity, applyQuantityDocument } from "../model/quantityBinding";
import { create } from "zustand";
import { createColumn, createRow, createScheduleSheet } from "../model/factory";
import { newId, ancestorsOf, childrenOf, descendantsOf, findSystemColumn, orderAfter, orderBefore, orderAtEnd, reconcileOrders, type ColumnId, type Row, type RowId, type Sheet } from "../model";
import { isCreatable, isGroupable } from "../model/column";
import { frozenCountAfterInsert } from "../model/columnPlacement";
import { DEFAULT_SYMBOL_SET, isSymbolSetId } from "../model/symbols";
import type { Assignment } from "../model/assignment";
import { insertFragnet as insertFragnetRows, ImpactRecordSchema } from "../model/fragnet";
import { forkScenario as forkScenarioOf, mergeScenario as mergeScenarioInto } from "../model/scenario";
import { snapshotBrokenHammocks } from "../model/hammockCell";
import { convertCells } from "../model/convert";
import { closeTriangle, drivingUnits, durationAfterUnitsChange, toDurationType } from "../engine/triangle";
import { formatDuration, parseDuration } from "../model/duration";
import { resolveResource } from "../model/resource";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useRecentFilesStore } from "../state/recentFilesStore";
import { useHistoryStore } from "../state/historyStore";
import { useCommentsStore } from "../state/commentsStore";
import { useNotificationsStore } from "../state/notificationsStore";
import { useSettingsStore } from "../state/settingsStore";
import { hasTauri } from "../ipc/commands";
import { BarLabelsSchema, clampRowHeight, clampSplitRatio } from "../model/view";
import { applyDuplicate, planDuplicate } from "../model/duplicateRows";
import * as files from "../platform/file";
import { backupAfterSave } from "./backups";

export {
  type PasteReport,
  type Selection,
  type ViewState,
  type TraceState,
  type LookAheadTarget,
  type LookAheadShowing,
  type LookAheadViewState,
  type RowMoveTarget,
  type ImportOutcome,
  type CommitListener,
} from "./sheetTypes";
export {
  planFillSeries,
  onCommitted,
  keepSelectionOnRows,
  hasUnsavedWork,
  visibleRows,
  hasChildren,
} from "./sheetHelpers";
export { findSystemColumn };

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
    // §4.11: a hammock's duration is derived from its endpoints, not by the triangle.
    const hammockCol = findSystemColumn(sheet.columns, "hammock");
    if (hammockCol && row.cells[hammockCol.id]) return sheet;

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
    // §4.11: a hammock's duration is derived from its endpoints, not by the triangle.
    const hammockCol = findSystemColumn(sheet.columns, "hammock");
    if (hammockCol && row.cells[hammockCol.id]) return sheet;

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
    useSettingsStore.getState().applyProject({});
    replacingDocument(seeded);
    set({
      sheet: seeded,
      sheets: [seeded],
      projectSettings: {},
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
    const nextSheets = syncProjectSheets(get().sheets, next);
    set({
      sheet: next,
      sheets: nextSheets,
      // §4.3's gate — see `gated`. In manual mode this HOLDS the last result and
      // flags it, rather than recomputing.
      ...gated(next, get().derived, nextSheets),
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
      boardWipLimits: {},
      activeViewId: null as string | null,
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
    sheets: [initial],
    projectSettings: {},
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
    setBoardWipLimit: (columnId, laneKey, limit) =>
      set((s) => {
        const prevCol = s.view.boardWipLimits[columnId] ?? {};
        const nextLimits = { ...s.view.boardWipLimits };
        if (limit === null || !Number.isFinite(limit) || limit <= 0) {
          if (!(laneKey in prevCol)) return s;
          const nextCol = { ...prevCol };
          delete nextCol[laneKey];
          if (Object.keys(nextCol).length === 0) {
            delete nextLimits[columnId];
          } else {
            nextLimits[columnId] = nextCol;
          }
        } else {
          const rounded = Math.max(1, Math.round(limit));
          nextLimits[columnId] = { ...prevCol, [laneKey]: rounded };
        }
        return { view: { ...s.view, boardWipLimits: nextLimits } };
      }),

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
      const nextSheets = syncProjectSheets(get().sheets, next);
      // ⚠ No `past`, no `future` — see the declaration. Everything else a commit
      // does still happens: the engine must recompute, or a remote duration change
      // leaves this client showing dates derived from the old one.
      set({ sheet: next, sheets: nextSheets, ...gated(next, get().derived, nextSheets), formulas: recomputeFormulas(next), dirty: true });
    },

    applyRemoteRow: (op) => {
      const { sheet } = get();
      const rows = placeRemoteRow(sheet.rows, op);
      if (rows === sheet.rows) return;
      const next = { ...sheet, rows };
      const nextSheets = syncProjectSheets(get().sheets, next);
      set({ sheet: next, sheets: nextSheets, ...gated(next, get().derived, nextSheets), formulas: recomputeFormulas(next), dirty: true });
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
      const nextSheets = syncProjectSheets(get().sheets, next);
      set({ sheet: next, sheets: nextSheets, ...gated(next, get().derived, nextSheets), formulas: recomputeFormulas(next), dirty: true });
    },

    applyRemoteRowDelete: (rowId) => {
      const { sheet, derived } = get();
      if (!sheet.rows.some((r) => r.id === rowId)) return;
      const doomed = new Set<RowId>([rowId, ...descendantsOf(sheet.rows, rowId).map((r) => r.id)]);
      const snapshotted = snapshotBrokenHammocks(sheet, derived, doomed);
      const next = { ...sheet, rows: snapshotted.filter((r) => !doomed.has(r.id)) };
      const nextSheets = syncProjectSheets(get().sheets, next);
      set({ sheet: next, sheets: nextSheets, ...gated(next, derived, nextSheets), formulas: recomputeFormulas(next), dirty: true });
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
        // §4.11: preserve the last computed span on any surviving hammock whose endpoint was deleted.
        const snapshotted = snapshotBrokenHammocks(sheet, get().derived, doomed);
        return { ...sheet, rows: snapshotted.filter((r) => !doomed.has(r.id)) };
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
      if (sheet.id !== get().sheet.id) {
        replacingDocument(sheet);
        useSettingsStore.getState().applyProject({});
        set({ sheets: [sheet], projectSettings: {} });
      }
      commit(() => sheet);
      set({ documentOpen: true });
    },

    replaceSheet: (sheet) => {
      replacingDocument(sheet);
      useSettingsStore.getState().applyProject({});
      set({ sheet, sheets: [sheet], projectSettings: {}, ...gated(sheet, null), formulas: recomputeFormulas(sheet), dirty: false, documentOpen: true });
    },

    // ⚠ `from` and `to` are REQUIRED by the signature rather than defaulted to
    // "". A band with no dates parses fine and then draws nothing, which reads
    // as "the feature is broken" rather than "you have not said when". The
    // caller knows the programme's span — it is derived, not on the sheet — so
    // seeding belongs there.

    ...createArtifactsSlice(set, get, commit),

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
      const { sheet, sheets, projectSettings, path } = get();
      try {
        if (path) {
          const written = await files.saveTo(
            sheet,
            path,
            useHistoryStore.getState().entries,
            useCommentsStore.getState().comments,
            { sheets, projectSettings },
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
        const { sheet, sheets, projectSettings } = get();
        const path = await files.saveAs(
          sheet,
          useHistoryStore.getState().entries,
          useCommentsStore.getState().comments,
          { sheets, projectSettings },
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
        const openedSheets = opened.sheets ?? [opened.sheet];
        const openedSettings = opened.projectSettings ?? {};
        useSettingsStore.getState().applyProject(openedSettings);
        replacingDocument(opened.sheet);
        set({
          sheet: opened.sheet,
          documentOpen: true,
          sheets: openedSheets,
          projectSettings: openedSettings,
          /**
           * ⚠⚠ **Load-bearing.** A stored `.ammg` can carry `autoCalculate:
           * false`, and passing the outgoing sheet's result would hand the
           * PREVIOUS project's dates to this one — silently, under a filename
           * that says otherwise. ⚠ NOT covered by a test: this path goes through
           * the platform file layer, so a unit test cannot reach it without
           * mocking `files.openPath`. Written down rather than assumed.
           */
          ...gated(opened.sheet, null, openedSheets),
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
      const openedSheets = (restored.sheets ?? [restored.sheet]).map((s) =>
        s.id === restored.sheet.id ? { ...s, name } : s,
      );
      const openedSettings = restored.projectSettings ?? {};
      const opened = { ...restored, sheet: { ...restored.sheet, name } };
      useHistoryStore.getState().load(opened.entries ?? [], opened.total ?? 0);
      useCommentsStore.getState().load(opened.comments ?? []);
      void useNotificationsStore.getState().hydrate(String(opened.sheet.id));
      useSettingsStore.getState().applyProject(openedSettings);
      replacingDocument(opened.sheet);
      set({
        sheet: opened.sheet,
        documentOpen: true,
        sheets: openedSheets,
        projectSettings: openedSettings,
        // ⚠ `null` for `openFile`'s reason: a restored file computes once, even in manual mode.
        ...gated(opened.sheet, null, openedSheets),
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
        const openedSheets = opened.sheets ?? [opened.sheet];
        const openedSettings = opened.projectSettings ?? {};
        useSettingsStore.getState().applyProject(openedSettings);
        replacingDocument(opened.sheet);
        set({
          sheet: opened.sheet,
          documentOpen: true,
          sheets: openedSheets,
          projectSettings: openedSettings,
          // ⚠ `null` — an OPENED file computes once even in manual mode. See above:
          // inheriting would put the previous project's dates on this one.
          ...gated(opened.sheet, null, openedSheets),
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

    ...createClipboardFillSlice(set, get, commit, noteLockSkipped),

    undo: () => {
      const { past, sheet, future } = get();
      const restored = past[past.length - 1];
      if (!restored) return;
      // ⚠ §11.1's run history survives undo — see `AutomationRunSchema`. Undo reverses a run's edits,
      // not the record that it ran; forgetting would also rewind a time-based rule's clock.
      const previous = carryRuns(restored, sheet);
      // ⚠ Undoing the worked example back to the schedule it replaced is a replacement too.
      if (previous.id !== sheet.id) replacingDocument(previous);
      const nextSheets = syncProjectSheets(get().sheets, previous);
      set({
        sheet: previous,
        sheets: nextSheets,
        ...gated(previous, get().derived, nextSheets),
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
      const nextSheets = syncProjectSheets(get().sheets, next);
      set({
        sheet: next,
        sheets: nextSheets,
        ...gated(next, get().derived, nextSheets),
        formulas: recomputeFormulas(next),
        past: [...past, sheet].slice(-UNDO_LIMIT),
        future: future.slice(1),
      });
      restoreFrozen(frozenOnRedo.get(redone));
    },
    canUndo: () => get().past.length > 0,
    canRedo: () => get().future.length > 0,

    addSheet: (name, scheduleEnabled = true, switchTo = true) => {
      const { sheet, sheets } = get();
      const label = name?.trim() || `Sheet ${sheets.length + 1}`;
      const base = createScheduleSheet(label);
      const created: Sheet = {
        ...base,
        scheduleEnabled,
        schedule: {
          ...base.schedule,
          projectStart: sheet.schedule.projectStart,
          dataDate: sheet.schedule.dataDate,
          projectCalendar: sheet.schedule.projectCalendar,
          hourPrecision: sheet.schedule.hourPrecision,
          criticalThresholdDays: sheet.schedule.criticalThresholdDays,
          outOfSequence: sheet.schedule.outOfSequence,
          progressBasis: sheet.schedule.progressBasis,
        },
      };
      const nextSheets = [...syncProjectSheets(sheets, sheet), created];
      if (switchTo) {
        replacingDocument(created);
        set({
          sheet: created,
          sheets: nextSheets,
          documentOpen: true,
          ...gated(created, null, nextSheets),
          formulas: recomputeFormulas(created),
          past: [],
          future: [],
          dirty: true,
        });
      } else {
        set({
          sheets: nextSheets,
          ...gated(sheet, get().derived, nextSheets),
          dirty: true,
        });
      }
      return created.id;
    },

    switchSheet: (sheetId) => {
      const { sheet, sheets } = get();
      if (sheet.id === sheetId) return true;
      const synced = syncProjectSheets(sheets, sheet);
      const target = synced.find((s) => s.id === sheetId);
      if (!target) return false;
      replacingDocument(target);
      set({
        sheet: target,
        sheets: synced,
        documentOpen: true,
        ...gated(target, null, synced),
        formulas: recomputeFormulas(target),
        past: [],
        future: [],
      });
      return true;
    },

    renameSheet: (sheetId, name) => {
      const trimmed = name.trim();
      if (!trimmed) return false;
      const { sheet, sheets } = get();
      if (!sheets.some((s) => s.id === sheetId)) return false;
      const nextSheets = sheets.map((s) => (s.id === sheetId ? { ...s, name: trimmed } : s));
      const nextActive = sheet.id === sheetId ? { ...sheet, name: trimmed } : sheet;
      set({ sheet: nextActive, sheets: nextSheets, dirty: true });
      return true;
    },

    duplicateSheet: (sheetId, name) => {
      const { sheet, sheets } = get();
      const synced = syncProjectSheets(sheets, sheet);
      const idx = synced.findIndex((s) => s.id === sheetId);
      if (idx === -1) return null;
      const src = synced[idx]!;
      const clone = structuredClone(src);
      const id = newId("sheet");
      const created: Sheet = {
        ...clone,
        id,
        name: name?.trim() || `${src.name} (copy)`,
        views: clone.views.map((v) => ({ ...v, sheetId: id })),
      };
      const nextSheets = [...synced.slice(0, idx + 1), created, ...synced.slice(idx + 1)];
      replacingDocument(created);
      set({
        sheet: created,
        sheets: nextSheets,
        documentOpen: true,
        ...gated(created, null, nextSheets),
        formulas: recomputeFormulas(created),
        past: [],
        future: [],
        dirty: true,
      });
      return id;
    },

    reorderSheet: (sheetId, toIndex) => {
      const { sheet, sheets } = get();
      const synced = syncProjectSheets(sheets, sheet);
      const from = synced.findIndex((s) => s.id === sheetId);
      if (from === -1) return false;
      const clamped = Math.max(0, Math.min(synced.length - 1, Math.round(toIndex)));
      if (from === clamped) return true;
      const nextSheets = [...synced];
      const [moved] = nextSheets.splice(from, 1);
      nextSheets.splice(clamped, 0, moved!);
      const nextActive = nextSheets.find((s) => s.id === sheet.id) ?? sheet;
      set({ sheet: nextActive, sheets: nextSheets, dirty: true });
      return true;
    },

    setSheetScheduleEnabled: (sheetId, enabled) => {
      const { sheet, sheets } = get();
      const synced = syncProjectSheets(sheets, sheet);
      if (!synced.some((s) => s.id === sheetId)) return false;
      const nextSheets = synced.map((s) => (s.id === sheetId ? { ...s, scheduleEnabled: enabled } : s));
      if (sheet.id === sheetId) {
        const nextActive = nextSheets.find((s) => s.id === sheetId)!;
        set({
          sheet: nextActive,
          sheets: nextSheets,
          ...gated(nextActive, get().derived, nextSheets),
          dirty: true,
        });
      } else {
        set({
          sheets: nextSheets,
          ...gated(sheet, get().derived, nextSheets),
          dirty: true,
        });
      }
      return true;
    },

    deleteSheet: (sheetId) => {
      const { sheet, sheets } = get();
      if (sheets.length <= 1 || !sheets.some((s) => s.id === sheetId)) return false;
      const nextSheets = sheets.filter((s) => s.id !== sheetId);
      const nextActive = sheet.id === sheetId ? nextSheets[0]! : sheet;
      if (nextActive.id !== sheet.id) {
        replacingDocument(nextActive);
        set({
          sheet: nextActive,
          sheets: nextSheets,
          ...gated(nextActive, null, nextSheets),
          formulas: recomputeFormulas(nextActive),
          past: [],
          future: [],
          dirty: true,
        });
      } else {
        set({
          sheets: nextSheets,
          ...gated(nextActive, get().derived, nextSheets),
          dirty: true,
        });
      }
      return true;
    },

    setProjectSetting: (path, value) => {
      const next = { ...get().projectSettings, [path]: { value } };
      useSettingsStore.getState().applyProject(next);
      set({ projectSettings: next, dirty: true });
    },

    clearProjectSetting: (path) => {
      if (!(path in get().projectSettings)) return;
      const next = { ...get().projectSettings };
      delete next[path];
      useSettingsStore.getState().applyProject(next);
      set({ projectSettings: next, dirty: true });
    },

    openProject: (sheets, activeSheetId, projectSettings = {}, filePath = null) => {
      const list = sheets.length > 0 ? sheets : [createScheduleSheet()];
      const active = (activeSheetId ? list.find((s) => s.id === activeSheetId) : undefined) ?? list[0]!;
      const synced = syncProjectSheets(list, active);
      useHistoryStore.getState().load([], 0);
      useCommentsStore.getState().load([]);
      useSettingsStore.getState().applyProject(projectSettings);
      replacingDocument(active);
      set({
        sheet: active,
        sheets: synced,
        projectSettings,
        documentOpen: true,
        ...gated(active, null, synced),
        formulas: recomputeFormulas(active),
        view: freshView(),
        path: filePath,
        dirty: false,
        past: [],
        future: [],
        lastPaste: null,
        ioError: null,
      });
    },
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
