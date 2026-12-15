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
import { UNDO_LIMIT, frozenOnUndo, frozenOnRedo, gated, syncProjectSheets, recomputeFormulas, placeRemoteRow, notifyCommitted, carryRuns, keepSelectionOnRows } from "./sheetHelpers";
import { createArtifactsSlice } from "./slices/artifactsSlice";
import { createClipboardFillSlice } from "./slices/clipboardFillSlice";
import { createColumnSlice } from "./slices/columnSlice";
import { createIoSlice } from "./slices/ioSlice";
import { createProjectSlice } from "./slices/projectSlice";
import { createResourceScenarioSlice } from "./slices/resourceScenarioSlice";
import { createRowOpsSlice } from "./slices/rowOpsSlice";
import { createViewSlice } from "./slices/viewSlice";
import { hoursPerDayOf } from "../model/scheduleSettings";
import { applyDock } from "../model/viewSurfaces";
import { readQuantityLinkDocument } from "../model/quantityLink";
import { acceptQuantity, applyQuantityDocument } from "../model/quantityBinding";
import { snapshotBrokenHammocks } from "../model/hammockCell";
import { create } from "zustand";
import { createScheduleSheet } from "../model/factory";
import { newId, descendantsOf, findSystemColumn, orderAfter, orderBefore, orderAtEnd, reconcileOrders, type ColumnId, type Row, type RowId, type Sheet } from "../model";
import type { Assignment } from "../model/assignment";
import { closeTriangle, drivingUnits, durationAfterUnitsChange, toDurationType } from "../engine/triangle";
import { formatDuration, parseDuration } from "../model/duration";
import { resolveResource } from "../model/resource";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useHistoryStore } from "../state/historyStore";
import { useCommentsStore } from "../state/commentsStore";
import { useSettingsStore } from "../state/settingsStore";
import { BarLabelsSchema, clampRowHeight } from "../model/view";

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
      formulas: recomputeFormulas(next, nextSheets),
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
      boardFieldColumnIds: [] as string[],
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

    ...createViewSlice(set, get),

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

    ...createColumnSlice(set, get, commit),

    ...createResourceScenarioSlice(get, commit, applyTriangle),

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
      set({ sheet: next, sheets: nextSheets, ...gated(next, get().derived, nextSheets), formulas: recomputeFormulas(next, nextSheets), dirty: true });
    },

    applyRemoteRow: (op) => {
      const { sheet } = get();
      const rows = placeRemoteRow(sheet.rows, op);
      if (rows === sheet.rows) return;
      const next = { ...sheet, rows };
      const nextSheets = syncProjectSheets(get().sheets, next);
      set({ sheet: next, sheets: nextSheets, ...gated(next, get().derived, nextSheets), formulas: recomputeFormulas(next, nextSheets), dirty: true });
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
      set({ sheet: next, sheets: nextSheets, ...gated(next, get().derived, nextSheets), formulas: recomputeFormulas(next, nextSheets), dirty: true });
    },

    applyRemoteRowDelete: (rowId) => {
      const { sheet, derived } = get();
      if (!sheet.rows.some((r) => r.id === rowId)) return;
      const doomed = new Set<RowId>([rowId, ...descendantsOf(sheet.rows, rowId).map((r) => r.id)]);
      const snapshotted = snapshotBrokenHammocks(sheet, derived, doomed);
      const next = { ...sheet, rows: snapshotted.filter((r) => !doomed.has(r.id)) };
      const nextSheets = syncProjectSheets(get().sheets, next);
      set({ sheet: next, sheets: nextSheets, ...gated(next, derived, nextSheets), formulas: recomputeFormulas(next, nextSheets), dirty: true });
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

    ...createRowOpsSlice(set, get, commit),

    ...createArtifactsSlice(set, get, commit),

    ...createIoSlice(set, get, commit, replacingDocument, openNewDocument, freshView),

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
        formulas: recomputeFormulas(previous, nextSheets),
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

    ...createProjectSlice(set, get, replacingDocument, freshView),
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
