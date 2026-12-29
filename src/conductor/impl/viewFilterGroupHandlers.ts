import { idleReason, store } from "./handlerHelpers";
import type { Column, ColumnId, RowId, Sheet } from "../../model";
import { type ColumnType, isGroupable } from "../../model/column";
import { canGroupBy, planCardMove } from "../../model/boardLanes";
import { PEOPLE_SWIMLANES, useBoardViewStore } from "../../state/boardViewStore";
import { usePresentationDeckStore } from "../../state/presentationDeckStore";
import { NOBODY_ASSIGNED, useCalendarViewStore } from "../../state/calendarViewStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useNoticeStore } from "../../state/noticeStore";
import { collapsedForLevel } from "../../model/row";
import { resolveInsertAfter } from "../../model/columnPlacement";
import { previewConversion } from "../../model/convert";
import { computeAllColumnAutoFitWidths, computeColumnAutoFitWidth } from "../../model/columnAutoFit";
import { makeValueReader } from "../../model/formatting";
import { formatCell } from "../../model/coerce";
import { activeBaseline } from "../../model/baseline";
import { isFiltering } from "../../model/view";
import { drivenForward, drivingPathBack } from "../../engine/schedule/drivingPath";
import { criticalFilterMatch } from "../../engine/schedule/critical";
import type { BoardExportFilter } from "../../output/boardExport";
import type * as _AT from "../actions/viewFilterGroupActions";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}
function criticalSummary() {
  const { sheet, derived } = store();
  const match = criticalFilterMatch(derived);
  const nameCol = sheet.columns[0]?.id;
  const rows = sheet.rows.filter((r) => match(r.id));
  return { count: rows.length, rows: rows.slice(0, 25).map((r) => String((nameCol && r.cells[nameCol]) ?? "")) };
}
const columnByIdOrName = (sheet: Sheet, ref: string) => {
  const want = ref.trim().toLowerCase();
  return sheet.columns.find((c) => c.id === ref) ?? sheet.columns.find((c) => c.name.trim().toLowerCase() === want) ?? null;
};
const boardLaneColumn = (sheet: Sheet) => {
  const chosen = useBoardViewStore.getState().lanesBy;
  return sheet.columns.find((c) => c.id === chosen && canGroupBy(c)) ?? sheet.columns.find(canGroupBy) ?? null;
};
function buildBoardExportContext(filter?: BoardExportFilter) {
  const s = store();
  const bv = useBoardViewStore.getState();
  const pool = useResourcePoolStore.getState().pool;
  const names = new Map(pool.map((r) => [String(r.id), r.name]));
  const laneCol = boardLaneColumn(s.sheet);
  const byPeople = bv.swimlanesBy === PEOPLE_SWIMLANES;
  return {
    sheet: s.sheet,
    derived: s.derived,
    groupByColumnId: laneCol?.id ?? null,
    swimlaneColumnId: byPeople ? null : bv.swimlanesBy || null,
    swimlaneByPeople: byPeople,
    resourceNameOf: (id: string) => names.get(id) ?? id,
    wipLimits: s.view.boardWipLimits[laneCol?.id ?? ""],
    hideDates: bv.hideDates,
    filter,
  };
}

export const h_view_filter: (args: _AT.P_view_filter) => unknown = ({ search }) => {
    store().setSearch(search);
    return { search };
  };
export const h_view_toggleFilter = () => {
    const outcome = store().toggleFilter();
    return { outcome, filtering: isFiltering(store().view) };
  };
export const h_view_compareBaseline: (args: _AT.P_view_compareBaseline) => unknown = ({ baseline }) => {
    const s = store();
    if (baseline === null) {
      s.setCompareBaseline(null);
      return { comparing: null };
    }
    // ⚠ A sheet with none says so, rather than leaving the caller to wonder whether it misspelled one.
    const none = idleReason("view.compareBaseline", { baseline });
    if (none) return { error: `No baseline: ${baseline}. This sheet has none yet — ${none}` };
    const found =
      s.sheet.baselines.find((b) => b.id === baseline) ??
      s.sheet.baselines.find((b) => b.name === baseline);
    if (!found) return { error: `No baseline: ${baseline}` };
    s.setCompareBaseline(found.id);
    return { comparing: { id: found.id, name: found.name } };
  };
export const h_view_clearFilter = () => {
    const idle = idleReason("view.clearFilter");
    const before = {
      search: store().view.search,
      conditions: store().view.filter?.conditions.length ?? 0,
      criticalOnly: store().view.criticalOnly,
    };
    store().setSearch("");
    store().setFilter(undefined);
    // ⚠ "Show only critical" is the third hider `isFiltering` counts, so "every row again" clears it too.
    store().setCriticalOnly(false);
    // ⚠ Reports what it cleared rather than null: an agent calling this on an
    // unfiltered sheet should be able to tell "nothing was hiding rows" from
    // "the call did nothing", and invariant 8 is to report rather than stay
    // silent. ⚠ `changed: false` + `note` is the shape every "nothing to clear"
    // answer takes, so a person reads the sentence the greyed menu item shows.
    return {
      clearedSearch: before.search.length > 0,
      clearedConditions: before.conditions,
      clearedCriticalOnly: before.criticalOnly,
      ...(idle ? { changed: false, note: idle } : {}),
    };
  };
export const h_view_groupBy: (args: _AT.P_view_groupBy) => unknown = ({ column: wanted }) => {
    const columns = store().sheet.columns;
    const asked = Array.isArray(wanted) ? wanted : [wanted];
    const resolved: Column[] = [];
    for (const one of asked) {
      const needle = one.trim().toLowerCase();
      const column =
        columns.find((c) => c.id === one) ??
        columns.find((c) => c.name.toLowerCase() === needle);
      if (!column) {
        return {
          error: `No column "${one}". Groupable columns: ${
            columns.filter(isGroupable).map((c) => c.name).join(", ") || "none on this sheet"
          }.`,
        };
      }
      // Reported, not silently ignored — an agent that groups by a text column
      // should be told why nothing happened rather than reading back an
      // ungrouped sheet and guessing.
      if (!isGroupable(column)) {
        return {
          error: `"${column.name}" is a ${column.type} column. Grouping is by dropdown, contact, symbol or date only.`,
        };
      }
      resolved.push(column);
    }
    /*
     * ⚠⚠ REFUSED whole rather than de-duplicated quietly. The store drops a
     * repeat because a view arriving from a file has to render as something, but
     * an agent that asked for "Trade then Trade" has made a mistake, and a
     * silently shorter answer than the one requested is how a caller learns the
     * wrong lesson about what it just did.
     */
    const dup = resolved.find((c, i) => resolved.findIndex((o) => o.id === c.id) !== i);
    if (dup) {
      return { error: `"${dup.name}" is named twice. Each level groups by a different column.` };
    }
    store().setGroupBy(resolved.map((c) => c.id));
    return {
      columnIds: resolved.map((c) => c.id),
      names: resolved.map((c) => c.name),
      // ⚠ Kept singular-shaped for the common case so a caller reading `name`
      // back from a one-level group still finds it.
      columnId: resolved[0].id,
      name: resolved[0].name,
    };
  };
export const h_view_collapseToLevel: (args: _AT.P_view_collapseToLevel) => unknown = ({ level }) => {
    const s = store();
    const idle = idleReason("view.collapseToLevel", { level });
    // ⚠ Level 0 EXPANDS rather than collapsing to nothing — an explicit way back
    // out, since the menu's five items only ever go further in.
    const collapsed = level <= 0 ? new Set<string>() : collapsedForLevel(s.sheet.rows, level);
    s.setCollapsed(collapsed as never);
    return { level, collapsed: collapsed.size, rows: s.sheet.rows.length, ...(idle ? { changed: false, note: idle } : {}) };
  };
export const h_view_flatten: (args: _AT.P_view_flatten) => unknown = ({ flatten }) => {
    const s = store();
    s.setFlatten(flatten);
    const view = store().view;
    // ⚠ Invariant 8 — report rather than let it look like nothing happened.
    // ⚠ `isFiltering` is §3.4's rule, shared with the toolbar and the grid. This
    // line was a hand-written third copy when it was first added, an hour after
    // the same duplication caused `view.clearFilter` to ship a partial verb.
    const filtering = isFiltering(view);
    return { flatten: view.flatten, filtering, visibleEffect: filtering };
  };
export const h_view_clearGroupBy = () => {
    const idle = idleReason("view.clearGroupBy");
    store().setGroupBy([]);
    // ⚠ Nothing to clear is SAID, not returned as the same `null` a real clear returns.
    return idle ? { changed: false, note: idle } : null;
  };
export const h_column_insert: (args: _AT.P_column_insert) => unknown = ({ name, type, after, before, symbolSet, values, restrictToListValues, colors, multiSelect }) => {
    // ⚠ Refused rather than ignored: a set named for a text column is a caller
    // who meant a different type, and quietly dropping it would hide that.
    if (symbolSet && type !== "symbol") {
      return { error: `A symbol set applies to a symbol column, and this one is "${type}".` };
    }
    if ((values !== undefined || restrictToListValues !== undefined || colors !== undefined || multiSelect !== undefined) && type !== "dropdown") {
      return { error: `Dropdown list options apply to a dropdown column, and this one is "${type}".` };
    }
    const s = store();
    // ⚠ One rule for where it lands — the header menu greys "Insert column left…" with the same sentence.
    const place = resolveInsertAfter(s.sheet.columns, { after, before });
    if ("error" in place) return { error: place.error };
    const frozenBefore = s.view.frozenColumnCount;
    const id = s.addColumn(name, type as ColumnType, place.after as ColumnId | null, {
      symbolSet,
      values,
      restrictToListValues,
      colors,
      multiSelect,
    });
    if (!id) return { error: `Refused: a column cannot be created as "${type}", or the name was blank.` };
    const sheet = store().sheet;
    const made = sheet.columns.find((c) => c.id === id);
    return {
      id,
      name,
      type,
      ...(type === "symbol" ? { symbolSet: made?.options.symbolSet } : {}),
      ...(type === "dropdown" && Array.isArray(made?.options.values) ? { values: made.options.values } : {}),
      ...(type === "dropdown" && made?.options.multiSelect === true ? { multiSelect: true } : {}),
      /** Invariant 8 — where it landed, because "added" does not say that. */
      index: sheet.columns.findIndex((c) => c.id === id),
      columns: sheet.columns.length,
      // Inserted inside the frozen block, the block grew to keep every frozen column frozen — said, not silent.
      ...(store().view.frozenColumnCount !== frozenBefore
        ? { frozenColumnCount: store().view.frozenColumnCount }
        : {}),
    };
  };
export const h_column_convertType: (args: _AT.P_column_convertType) => unknown = ({ to, column: wanted, apply }) => {
    const s = store();
    const columns = s.sheet.columns;
    const needle = wanted?.trim().toLowerCase();
    const column = wanted
      ? (columns.find((c) => c.id === wanted) ?? columns.find((c) => c.name.toLowerCase() === needle))
      : columns.find((c) => c.id === s.selection.columnId);

    if (!column) {
      return {
        error: wanted
          ? `No column "${wanted}". This sheet has: ${columns.map((c) => c.name).join(", ")}.`
          : "Select a column first, or name one.",
      };
    }
    if (column.type === to) return { applied: false, unchanged: `${column.name} is already ${to}.` };
    /**
     * ⚠⚠ **The same refusal `column.insert` makes, and now at the same door.**
     * `insert` takes `z.enum(CREATABLE_COLUMN_TYPES)` and this took
     * `z.enum(COLUMN_TYPES)` — the full list — so a type nobody may CREATE could
     * still be arrived at by converting something else into it.
     *
     * ⚠ Found 2026-08-21 by asking whether a `quantity` column can exist in a
     * real sheet. It could, by this route, and the answer was a mess: the grid
     * reads a bound quantity out of `sheet.quantityBindings` and shows
     * `42.50 m3`, while `rowDetailFields` and the plot know nothing about
     * quantities, so the same cell exported and printed BLANK. A value on screen
     * and absent from the deliverable is the worst shape this product has.
     *
     * ⚠⚠ **The refusal was a HANDLER branch until 2026-08-23, while the SCHEMA
     * went on advertising all 22 types.** The behaviour was right and the
     * published surface was wrong: `manifest()` is what an agent reads to decide
     * what to ask for, so this action invited twelve requests it would refuse.
     * The check is the `to` enum above now — derived from the same
     * `CREATABLE_COLUMN_TYPES` the handler used, so the two doors still cannot
     * drift, and `dispatch` validates before any handler runs. The reason a type
     * is missing moved into `.describe()`, where it is read BEFORE the call
     * rather than returned after it.
     *
     * ⚠ No leftover guard here on purpose: re-checking `isCreatable` after zod
     * has already enforced it is a branch that cannot fire, and this codebase
     * treats one of those as worse than no guard at all.
     * ⚠⚠ **Deleting the branch makes the enum the ONLY thing holding the rule**,
     * so `convertTypeAction.test.ts` carries both halves: one asserts the
     * refusal arrives as `ok: false` from the SCHEMA, the other pins the
     * advertised enum against `column.insert`'s. Widening this enum fails both.
     *
     * ⚠ The MENU never offered these: it names seven authored types explicitly.
     * This was reachable by an agent and not by a person — invariant 9's
     * asymmetry running the wrong way, which this repo has fixed twice in the
     * other direction.
     */
    // ⚠ Loud. `convertColumnType` returns the sheet untouched for this case, so a
    // silent pass-through would report success and change nothing.
    if (column.system && s.sheet.scheduleEnabled) {
      return {
        error: `"${column.name}" is a system column and the schedule is on — its type stays fixed so the engine can read it.`,
      };
    }

    const preview = previewConversion(s.sheet.rows, column, { ...column, type: to as ColumnType });
    if (!apply) return { applied: false, column: column.name, from: column.type, to, ...preview };

    s.convertColumnType(column.id as never, to as never);
    return { applied: true, column: column.name, from: column.type, to, ...preview };
  };
export const h_column_autoFit: (args: _AT.P_column_autoFit) => unknown = ({ columnId, all }) => {
    const s = store();
    const { sheet, derived } = s;
    const read = makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet));
    const readDisplay = (r: Sheet["rows"][number], c: Column) => formatCell(read(r.id, c.id) as never, c);

    if (all || !columnId) {
      const widths = computeAllColumnAutoFitWidths(sheet, readDisplay);
      const ids: string[] = [];
      for (const [id, w] of Object.entries(widths)) {
        s.setColumnWidth(id as ColumnId, w);
        ids.push(id);
      }
      return { resized: ids.length, columns: ids };
    }

    const idx = sheet.columns.findIndex((c) => c.id === columnId);
    if (idx < 0) return { error: `No column ${columnId} on this sheet.` };
    const col = sheet.columns[idx]!;
    const width = computeColumnAutoFitWidth(col, sheet.rows, readDisplay, { primary: idx === 0 });
    s.setColumnWidth(col.id, width);
    return { resized: 1, columns: [col.id], width };
  };
export const h_view_sort: (args: _AT.P_view_sort) => unknown = ({ column: wanted, dir }) => {
    const columns = store().sheet.columns;
    const needle = wanted.trim().toLowerCase();
    const column =
      columns.find((c) => c.id === wanted) ??
      columns.find((c) => c.name.toLowerCase() === needle);
    if (!column) {
      return { error: `No column "${wanted}". This sheet has: ${columns.map((c) => c.name).join(", ")}.` };
    }
    store().setSort([{ columnId: column.id as never, dir: dir ?? "asc" }]);
    return { column: column.name, dir: dir ?? "asc" };
  };
export const h_view_clearSort = () => {
    const idle = idleReason("view.clearSort");
    store().setSort([]);
    return idle ? { changed: false, note: idle } : null;
  };
export const h_view_linkMode: (args: _AT.P_view_linkMode) => unknown = ({ mode }) => {
    store().setLinkMode(mode);
    return { mode };
  };
export const h_view_highlightCritical: (args: _AT.P_view_highlightCritical) => unknown = ({ on }) => {
    const next = on ?? !store().view.highlightCritical;
    store().setHighlightCritical(next);
    return next ? { highlighting: true, critical: criticalSummary().count } : { highlighting: false };
  };
export const h_view_criticalOnly: (args: _AT.P_view_criticalOnly) => unknown = ({ on }) => {
    const next = on ?? !store().view.criticalOnly;
    store().setCriticalOnly(next);
    if (!next) return { criticalOnly: false };
    const { count, rows } = criticalSummary();
    // ⚠ Invariant 8 — an empty result is SAID, not left as a blank grid to be read as a fault.
    return count === 0
      ? { criticalOnly: true, matched: 0, note: "No task is critical — every one has float above the critical threshold." }
      : { criticalOnly: true, matched: count, rows };
  };
export const h_view_trace: (args: _AT.P_view_trace) => unknown = ({ direction, row }) => {
    const s = store();
    if (direction === "off") {
      const idle = idleReason("view.trace", { direction });
      s.setTrace(null);
      return idle ? { changed: false, note: idle } : { tracing: null };
    }
    const nameCol = s.sheet.columns[0]?.id;
    const needle = row?.trim().toLowerCase();
    const id = row
      ? (s.sheet.rows.find((r) => r.id === row) ?? s.sheet.rows.find((r) => String((nameCol && r.cells[nameCol]) ?? "").toLowerCase() === needle))?.id
      : s.selection.rowId;
    if (!id) return { error: row ? `No row "${row}".` : "Select a task first — the trace follows the selected row." };
    if (!s.derived?.tasks.has(id)) return { error: "That row has no computed dates, so it has no driving chain." };
    // The toggle: the same trace again is "stop tracing".
    if (s.view.trace?.rowId === id && s.view.trace.direction === direction) {
      s.setTrace(null);
      return { tracing: null };
    }
    s.setTrace({ rowId: id as RowId, direction });
    const label = (rid: string) => String((nameCol && s.sheet.rows.find((r) => r.id === rid)?.cells[nameCol]) ?? "");
    if (direction === "drivers") {
      const path = drivingPathBack(s.derived, id);
      return {
        tracing: "drivers",
        row: label(id),
        // Read as the chain reads: the start of it first, this task last.
        chain: path.map((h) => label(h.id)),
        ...(path.length === 1 ? { note: "Nothing drives this task — it starts as early as the project allows." } : {}),
      };
    }
    if (direction === "both") {
      const path = drivingPathBack(s.derived, id);
      const fwd = drivenForward(s.derived, id);
      return {
        tracing: "both",
        row: label(id),
        chain: path.map((h) => label(h.id)),
        drives: fwd.rows.slice(1).map(label),
        ...(path.length === 1 && fwd.rows.length === 1 ? { note: "Isolated task — nothing drives it and it drives nothing." } : {}),
      };
    }
    const fwd = drivenForward(s.derived, id);
    return {
      tracing: "successors",
      row: label(id),
      drives: fwd.rows.slice(1).map(label),
      ...(fwd.rows.length === 1 ? { note: "This task drives nothing — a slip here moves no other task." } : {}),
    };
  };
export const h_board_setLanes: (args: _AT.P_board_setLanes) => unknown = ({ column }) => {
    const sheet = store().sheet;
    const col = columnByIdOrName(sheet, column);
    if (!col) return { error: `No column called "${column}".` };
    if (!canGroupBy(col)) {
      const can = sheet.columns.filter(canGroupBy).map((c) => c.name);
      return { error: `${col.name} cannot be the board's lanes — a board groups by a dropdown, contact, symbol or checkbox column of your own.${can.length ? ` These can: ${can.join(", ")}.` : " This sheet has none."}` };
    }
    useBoardViewStore.getState().setLanesBy(col.id);
    return { lanes: col.name };
  };
export const h_board_setSwimlanes: (args: _AT.P_board_setSwimlanes) => unknown = ({ by }) => {
    const sheet = store().sheet;
    const want = by.trim().toLowerCase();
    const set = useBoardViewStore.getState().setSwimlanesBy;
    if (want === "none" || want === "off") {
      set("");
      return { swimlanes: "none" };
    }
    if (want === "people" || want === "person" || want === "by person") {
      set(PEOPLE_SWIMLANES);
      return { swimlanes: "people" };
    }
    const col = columnByIdOrName(sheet, by);
    if (!col) return { error: `No column called "${by}". Say "people", "none", or a column's name.` };
    if (!canGroupBy(col)) return { error: `${col.name} cannot be swimlanes — use a dropdown, contact, symbol or checkbox column of your own, or "people".` };
    if (col.id === boardLaneColumn(sheet)?.id) return { error: `${col.name} is already the lanes — swimlanes need a different column.` };
    set(col.id);
    return { swimlanes: col.name };
  };
export const h_board_moveCard: (args: _AT.P_board_moveCard) => unknown = ({ step, lane, rowId }) => {
    const s = store();
    const col = boardLaneColumn(s.sheet);
    if (!col) return { error: "A board groups by a dropdown, contact, symbol or checkbox column, and this sheet has none." };
    const id = rowId ?? s.selection.rowId;
    if (!id) return { error: "Select a task first." };
    if ((step === undefined) === (lane === undefined)) return { error: "Give either a step or a lane." };
    const rows = s.sheet.rows.filter((r) => s.derived?.tasks.get(r.id)?.role !== "summary");
    const plan = planCardMove(col, rows, String(id), step !== undefined ? { step } : { lane: lane! });
    if ("error" in plan) return plan;
    const before = s.sheet;
    s.setCell(plan.rowId as RowId, plan.columnId as ColumnId, plan.value);
    if (store().sheet === before) return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to move it." };
    const name = String(store().sheet.rows.find((r) => r.id === plan.rowId)?.cells[store().sheet.columns[0]?.id ?? ""] ?? "") || "The task";
    const said = `${name}: moved to ${plan.to} (from ${plan.from}). Its dates did not change.`;
    useNoticeStore.getState().show(said, { undoAfter: store().sheet });
    return { moved: true, row: plan.rowId, lane: plan.to, from: plan.from, said };
  };
export const h_calendar_showPerson: (args: _AT.P_calendar_showPerson) => unknown = ({ person }) => {
    const want = person.trim().toLowerCase();
    const set = useCalendarViewStore.getState().setPerson;
    if (want === "everyone" || want === "all") {
      set(null);
      return { showing: "everyone" };
    }
    if (want === "nobody" || want === "nobody assigned" || want === "unassigned") {
      set(NOBODY_ASSIGNED);
      return { showing: "tasks nobody is assigned to" };
    }
    const pool = useResourcePoolStore.getState().pool;
    const assigned = new Set(Object.values(store().sheet.assignments).flat().map((a) => a.resourceId));
    const hit = pool.find((r) => r.id === person) ?? pool.find((r) => r.name.trim().toLowerCase() === want);
    const id = hit?.id ?? (assigned.has(person) ? person : null);
    if (!id) return { error: `Nobody called "${person}" is in the resource pool.` };
    if (!assigned.has(id)) return { error: `${hit?.name ?? person} is not assigned to any task in this schedule.` };
    set(id);
    return { showing: hit?.name ?? id };
  };
export const h_board_setHideDates: (args: _AT.P_board_setHideDates) => unknown = ({ hideDates }) => {
    useBoardViewStore.getState().setHideDates(hideDates);
    return { hideDates };
  };
export const h_board_exportCsv: (args: _AT.P_board_exportCsv) => unknown = async (params) => {
    const ctx = buildBoardExportContext(params);
    const { boardToCsv } = await import("../../output/boardExport");
    const out = boardToCsv(ctx);
    return { name: ctx.sheet.name, ...out };
  };
export const h_view_presentDeck: (args: _AT.P_view_presentDeck) => unknown = (params) => {
    const deck = usePresentationDeckStore.getState();
    const next = params?.on ?? !deck.active;
    if (next) deck.start(undefined, params?.startAt ?? 0);
    else deck.stop();
    return { presenting: next };
  };
export const h_board_exportPdf: (args: _AT.P_board_exportPdf) => unknown = async (params) => {
    const ctx = buildBoardExportContext(params);
    const [{ ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { boardToPdfPages }, { pagesToPdf }] =
      await Promise.all([
        import("../../output/faceStore"),
        import("../../output/boardExport"),
        import("../../output/pdf"),
      ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const out = boardToPdfPages(ctx, {
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
    });
    const bytes = pagesToPdf(out.pages, { library: faceLibrary() });
    return {
      name: ctx.sheet.name,
      pageCount: out.pages.length,
      rowCount: out.rowCount,
      laneCount: out.laneCount,
      pdfBase64: toBase64(bytes),
    };
  };
