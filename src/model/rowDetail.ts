/**
 * Per-row detail — `spec.md` §3.7.
 *
 * "Any row opens into a detail panel showing **every column (including hidden
 * ones, marked)**, the comment thread, attachments, the activity log, linked
 * records, and — on scheduled sheets — the **Why is this date?** panel (§4.9)."
 *
 * Six things. Two are buildable today: every column, and §4.9's panel, which has
 * been live since Phase 3. The other four each depend on something that does not
 * exist — comments and the activity log need accounts and history (Phase 4),
 * attachments need `DocStore` (A8, and D13 made storage its own product), and
 * linked records need §10's forms. They are declared here with the section that
 * describes them so the panel can SHOW what it is missing rather than quietly
 * omitting two thirds of the spec — the same reasoning the activity rail uses
 * for its unbuilt panels.
 *
 * This module is the pure half: which fields a row shows and how each reads.
 */

import { isDerivedColumn } from "./column";
import type { SheetBackedReader } from "./sheetBacked";
import { derivedCellText } from "./derived";
import { formatPredecessorCell, readLinks, type SheetRef } from "./predecessorCell";
import { formatHammockRaw } from "./hammockCell";
import { formatCell } from "./coerce";
import type { Baseline } from "./baseline";
import type { Column, Row } from "./index";
import type { TaskResult } from "../engine/schedule/types";

export interface DetailField {
  columnId: string;
  name: string;
  /** What the cell reads, already formatted for display. */
  text: string;
  /**
   * ⚠ §3.7 says hidden columns are SHOWN AND MARKED, not omitted. That is the
   * clause's whole point: the constraint block, §4.7's progress columns and
   * §5.2's variances all ship hidden, so on a normal sheet this panel is the
   * only place they can be read at all.
   */
  hidden: boolean;
  /**
   * Engine-owned (A5). Read-only wherever it is shown, because writing one back
   * would be storing a derived value as authored — invariant 2.
   */
  derived: boolean;
  /** Nothing entered, and nothing computed. Rendered as an em dash, not "". */
  empty: boolean;
  /**
   * The machine-readable number behind `text`, when there is one.
   *
   * ⚠⚠ **Set HERE rather than recovered by parsing `text`.** `text` is a
   * DISPLAY string — a currency cell reads `12,000.00` with a locale's grouping
   * — and re-reading it in an exporter would be a second definition of what a
   * cell holds. That is the exact thing this module was extracted to prevent,
   * and `io/export/csv.ts`'s header spells out the cost: "a client's
   * spreadsheet could disagree with the screen it was taken from, which is the
   * one thing an export must never do."
   *
   * ⚠ **AUTHORED `number` and `currency` cells ONLY**, deliberately:
   *
   * · `percent` is EXCLUDED because this product stores two different scales
   *   behind one column type. `formatCell` multiplies an authored percent by
   *   100, so an authored `0.4` is 40%; `derivedCellText` appends `%` to
   *   `percentCompleteDuration`, so a derived `40` is also 40%. **Both render
   *   identically and differ by 100×**, and a consumer taking the raw number
   *   would be wrong half the time. Reconciling them is a ruling, not a tidy-up.
   * · `duration` is EXCLUDED because `5d` and `7ed` are not numbers.
   * · DERIVED cells are excluded because their raw values are not carried out
   *   of `derivedCellText`, which returns text. Giving them values means either
   *   changing that signature or writing a second switch beside it — and a
   *   second switch over the same system columns is how two surfaces come to
   *   disagree.
   *
   * ⚠ Absent, never `0`: an uncosted row has no cost, and §5.1's
   * blank-is-not-zero rule applies to money.
   */
  value?: number;
}

export type FormulaCellReader = (row: Row, col: Column) => { text: string; value?: number } | null;

/**
 * Every column of one row, in the sheet's own column order.
 *
 * ⚠ Sheet order, not "visible first". The grid's order is the arrangement
 * someone tuned; re-sorting hidden columns to the bottom would make the panel
 * disagree with the grid about where a field lives, and a reader moving between
 * the two would have to re-find every column.
 */
export function rowDetailFields(
  columns: Column[],
  row: Row,
  result: TaskResult | undefined,
  baseline: Baseline | undefined,
  /**
   * §8.2's computed cost for this row. ⚠ Injected for `PlotInput.costOf`'s
   * reason: this module is pure and the pool is workspace-level, and all three
   * surfaces must read one definition or the panel disagrees with the grid.
   */
  cost?: number | null,
  /**
   * Every row id on the sheet, in order — §1.4's row NUMBERS, which is how a
   * predecessor is written and read.
   *
   * ⚠⚠ **Without it a `predecessors` cell renders its RAW STORED VALUE** —
   * `row_57464573f64f424783b3e3:FS:0` where the grid shows `2`. `formatCell`
   * has no idea what a link is, and `predecessors` is authored rather than
   * derived, so it fell through to `String(value)`.
   *
   * ⚠ Found by exporting a workbook and READING IT, not by any test: the
   * §12.11 exports inherited it from here, and the row detail panel had been
   * showing raw ids the whole time. This module exists so the grid, the panel
   * and the page cannot disagree — and on this one column they did.
   *
   * ⚠ Optional only so a caller cannot be broken by adding it. Every caller
   * passes it, for `cost`'s reason above.
   */
  rowIds?: string[],
  /**
   * §16.2's Build quantities and anything else stored per (row, column) on the
   * SHEET — `plan.md` D21, `model/sheetBacked.ts`.
   *
   * ⚠⚠ **Without it a `quantity` cell renders BLANK here while the grid shows
   * its value.** A quantity is `isDerivedColumn`, so `text` fell to `engine ??
   * ""` and `derivedCellText` has never known what a quantity is — it cannot,
   * since a quantity is not derived by this engine. The detail panel, the CSV
   * and the XLSX all inherit this function, so all three were blank.
   *
   * ⚠ Optional only so a caller cannot be broken by adding it — `cost` and
   * `rowIds` above carry the same note, and every caller passes all three.
   */
  backed?: SheetBackedReader,
  otherSheets?: readonly SheetRef[],
  formula?: FormulaCellReader,
): DetailField[] {
  return columns.map((col) => {
    const derived = isDerivedColumn(col);
    const engine = derivedCellText(col, result, row.id, baseline, cost);
    const authored =
      col.type === "predecessors" && rowIds
        ? formatPredecessorCell(readLinks(row.cells[col.id]), rowIds, otherSheets)
        : col.system === "hammock" && rowIds
          ? formatHammockRaw(row.cells[col.id], rowIds)
          : formatCell(row.cells[col.id] ?? null, col);
    // ⚠ FIRST. A sheet-backed column is neither authored nor derivable, so both
    // of the fallbacks below are wrong for it: `engine` cannot know the value
    // and `row.cells` does not hold it.
    const backedText = backed?.(String(row.id), String(col.id)) ?? null;
    const formulaResult = backedText === null && engine === null ? (formula?.(row, col) ?? null) : null;
    const text = backedText ?? engine ?? (formulaResult ? formulaResult.text : derived ? "" : authored);
    /**
     * ⚠ Only when the AUTHORED branch above actually won. A sheet-backed or
     * engine-derived cell has a text that did not come from `row.cells`, so
     * reading a number out of `row.cells` beside it would attach a value to a
     * cell that is not showing it.
     */
    const raw = backedText === null && engine === null && formulaResult === null && !derived ? row.cells[col.id] : undefined;
    const value =
      formulaResult !== null
        ? formulaResult.value
        : (col.type === "number" || col.type === "currency") && typeof raw === "number" && Number.isFinite(raw)
          ? raw
          : undefined;
    return {
      columnId: col.id,
      name: col.name,
      text,
      hidden: Boolean(col.hidden),
      derived,
      empty: text === "",
      ...(value === undefined ? {} : { value }),
    };
  });
}

export interface DetailSection {
  id: string;
  label: string;
  built: boolean;
  /** Where the spec describes it — so an empty section still points somewhere. */
  spec: string;
  /** Why it is not built. Absent when it is. */
  blockedBy?: string;
}

/**
 * §3.7's six parts, and the honest status of each.
 *
 * ⚠ **Unbuilt sections are shown, not hidden.** A panel that silently omitted
 * comments, attachments, history and linked records would look complete while
 * delivering a third of the clause — and this product has already learned that
 * a spec promise you can see on screen is much harder to quietly drop than one
 * buried in a document (`panels.ts` says the same about the rail).
 */
export const DETAIL_SECTIONS: DetailSection[] = [
  { id: "fields", label: "Fields", built: true, spec: "§3.7" },
  { id: "why", label: "Why is this date?", built: true, spec: "§4.9" },
  // ⚠ Built 2026-07-31 (§13.1's threads, resolve, edit, delete-own, reactions).
  // It leaves the "not built" list the moment it renders — that list is data, and a
  // stale entry tells somebody a capability is missing while it sits on the screen.
  { id: "comments", label: "Comments", built: true, spec: "§13.1" },
  {
    id: "attachments",
    label: "Attachments",
    built: false,
    spec: "§13.2",
    // ⚠⚠ `blockedBy` is PRODUCT COPY — `RowDetailPanel` renders it verbatim as
    // "Not built — {blockedBy}." This read "needs DocStore (A8), which D13 made
    // its own product": a component name and two plan.md DECISION IDS, shown to
    // somebody with access to none of the three. Found by driving on 2026-08-30,
    // in the same sweep as `PLANNED_SECTIONS.waitingOn` and `UNWIRED.why` — and
    // found LAST, because a decision id is not a `§` and no grep was looking for
    // one. **Naming a defect family does not tell you every notation it wears.**
    blockedBy: "attachments need a document store, which is a separate product",
  },
  // ⚠ Built 2026-07-31 (D16's local half). It moves out of the "not built" list the
  // moment it renders, which is the point of that list being data: leaving it there
  // would tell somebody a capability is missing while it sits on the same screen.
  { id: "activity", label: "Activity log", built: true, spec: "§13.4" },
  // ⚠ Built 2026-08-12 (§8.5's eleven metrics). It leaves the "not built" list the
  // moment it renders — the same rule Comments and the Activity log follow.
  { id: "earnedValue", label: "Earned value", built: true, spec: "§8.5" },
  {
    id: "linked",
    label: "Linked records",
    built: false,
    spec: "§10.5",
    blockedBy: "this needs forms and document control, which are not built yet",
  },
];
