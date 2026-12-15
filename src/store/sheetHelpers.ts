import { type SheetState, type CommitListener } from "./sheetTypes";
import { survivingSelection } from "./rowSelection";
import { displayOrder } from "./displayOrder";
import { childrenOf, descendantsOf, insertionIndexFor, type CellValue, type ColumnId, type Row, type RowId, type Sheet } from "../model";
import { scheduleProject, scheduleSheet } from "../engine/bridge";
import { fillValues } from "../model/fill";
import { isDerivedColumn } from "../model/column";
import { toDayIndex } from "../model/dates";
import { DEFAULT_CALENDAR, compileCalendars } from "../engine/calendar/calendar";
import { evaluateSheet, type EvaluationResult } from "../engine/formula/evaluate";
import { useRecentFilesStore } from "../state/recentFilesStore";
import { hasTauri } from "../ipc/commands";
import * as files from "../platform/file";
import type { ScheduleResult, Cycle } from "../engine/schedule/types";

export const UNDO_LIMIT = 200;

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
export const frozenOnUndo = new WeakMap<Sheet, { from: number; to: number }>();
export const frozenOnRedo = new WeakMap<Sheet, { from: number; to: number }>();


/**
 * A working-day predicate covering the window a fill could plausibly reach.
 *
 * ⚠ **Compiled around the SOURCE date, not the sheet's current span.** Dragging
 * a date series past the end of the programme is exactly when someone extends
 * it, and a calendar that stopped at today's finish would report every day
 * beyond it as non-working — bunching the whole series onto one date.
 */
export function workingDayPredicate(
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

export function recompute(sheet: Sheet, sheets?: readonly Sheet[]): ScheduleResult | null {
  return sheets && sheets.length > 1 ? scheduleProject(sheets, sheet.id) : scheduleSheet(sheet);
}

/**
 * Keep the project's sheet list synced with the edited active sheet, and propagate
 * §1.1 shared project-level schedule settings (`projectStart`, `dataDate`, `projectCalendar`,
 * thresholds, out-of-sequence, progress basis, hour precision) onto sibling sheets.
 */
export function syncProjectSheets(sheets: Sheet[], active: Sheet): Sheet[] {
  const exists = sheets.some((s) => s.id === active.id);
  const base = exists ? sheets.map((s) => (s.id === active.id ? active : s)) : [...sheets, active];
  return base.map((s) =>
    s.id === active.id
      ? s
      : {
          ...s,
          schedule: {
            ...s.schedule,
            projectStart: active.schedule.projectStart,
            dataDate: active.schedule.dataDate,
            projectCalendar: active.schedule.projectCalendar,
            hourPrecision: active.schedule.hourPrecision,
            criticalThresholdDays: active.schedule.criticalThresholdDays,
            outOfSequence: active.schedule.outOfSequence,
            progressBasis: active.schedule.progressBasis,
          },
        },
  );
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
export function gated(
  sheet: Sheet,
  previous: ScheduleResult | null,
  sheets?: readonly Sheet[],
): { derived: ScheduleResult | null; scheduleStale: boolean; blockedByCycles: Cycle[] | null } {
  if (!sheet.schedule.autoCalculate && previous) {
    return { derived: previous, scheduleStale: true, blockedByCycles: null };
  }
  const next = recompute(sheet, sheets);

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
export function rememberFile(path: string, sheet?: Pick<Sheet, "id">): void {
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

export function recomputeFormulas(sheet: Sheet, sheets?: readonly Sheet[]): EvaluationResult {
  return evaluateSheet(sheet, sheets);
}

/** True when `candidate` is inside `rowId`'s subtree — the move-into-self guard. */
/**
 * One remote row, placed by its KEY — the shared half of `applyRemoteRow` and
 * `applyRemoteRows`.
 *
 * Returns the SAME array when nothing changed, so a caller can tell a no-op from a
 * write without comparing contents.
 */
export function placeRemoteRow(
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

export function isDescendant(rows: Row[], rowId: RowId, candidate: RowId): boolean {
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

export function notifyCommitted(before: Sheet, after: Sheet, derivedBefore: ScheduleResult | null, derivedAfter: ScheduleResult | null): void {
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
export function carryRuns(target: Sheet, current: Sheet): Sheet {
  if (target.id !== current.id) return target;
  if (target.automationRuns === current.automationRuns && target.lookAhead === current.lookAhead) return target;
  return { ...target, automationRuns: current.automationRuns, lookAhead: current.lookAhead };
}

/**
 * §2.2 — the rows a bulk write may touch: every id not in the sheet's lock list. ⚠ One reading, used by every
 * fill and clear path, so a sixth path cannot be the one that forgets.
 */
export function unlockedOnly<T extends string>(sheet: Sheet, rowIds: readonly T[]): { allowed: Set<string>; skipped: number } {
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
