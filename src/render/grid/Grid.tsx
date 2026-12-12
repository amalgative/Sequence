/**
 * The grid — `spec.md` §3, `keymap.md`.
 *
 * DOM-virtualized, not canvas (`plan.md` A7): the grid needs text selection, IME
 * and accessibility, all of which canvas destroys and none of which we could
 * rebuild credibly. The Gantt is the canvas surface; this is not.
 *
 * **A bare printable key begins editing the selected cell and becomes its first
 * character** (`keymap.md`). That single rule is why Sequence can never bind bare
 * letters to commands, and it is the most-exercised behaviour in the product.
 */

import { activeBaseline } from "../../model/baseline";
import { useCollabStore } from "../../state/collabStore";
import { AssignmentSchema, assignmentFromCellText } from "../../model/assignment";
import { newId } from "../../model/ids";
import { useCommentsStore } from "../../state/commentsStore";
import { useNoticeStore } from "../../state/noticeStore";
import { commentCount } from "../../model/comment";
import { peerAt } from "../../sync/presence";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useSheetStore, hasChildren } from "../../store/sheetStore";
import { menuKeepsSelection, selectedRowIds, toggleRow } from "../../store/rowSelection";
import { linkSelectionWhy, unlinkSelectionWhy } from "../../model/linkChain";
import { painterArmed, paintRows } from "../formatPainterClick";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { costOfFor } from "../../engine/cost";
import type { DisplayModel } from "../rowModel";
import { type GroupHeader } from "../../model/group";
import { encodeLink, formatPredecessorCell, parsePredecessorCell, readLinks } from "../../model/predecessorCell";
import { childrenIndex, descendantsOf, wbsCodes, type Column, type ColumnId, type Row, type RowId, type Sheet } from "../../model";
import { ContextMenu } from "../../common/ContextMenu";
import { useColumnDialogStore } from "../../state/columnDialogStore";
import { columnStructureItems, type ColumnMenuKey } from "./columnMenu";
import { HiddenColumnsDialog } from "./HiddenColumnsDialog";
import { conductor } from "../../conductor/actions";
import { sheetBackedReader } from "../../model/sheetBacked";
import { edgeIndex, pageRows, tabStep } from "./navigate";
import { coerce, editText, formatCell, validate } from "../../model/coerce";
import { useSettingsStore } from "../../state/settingsStore";
import { rowBackground, isBanded, indentGuideOffsets, INDENT_PX, NAME_PAD_PX } from "./rowChrome";
import { sameGridRowProps, type GridCellView, type GridRowView } from "./gridRowView";
import { valuesFor } from "../../model/dropdownValues";
import { choiceContext, choicesFor, highlightFor, resolveTyped, stepHighlight, visibleChoices, withChoice } from "../../model/cellChoices";
import { symbolFor } from "../../model/symbols";
import { usePermissionsStore } from "../../state/permissionsStore";
import { CellPicker, SymbolMark, choiceDomId } from "./CellPicker";
import { Tooltip } from "../../common/Tooltip";
import { isFormula } from "../../engine/formula/parse";
import { formulaError, formulaValue } from "../../engine/formula/evaluate";
import { formulaSource, overridesColumnFormula } from "../../engine/formula/parse";

import { HEADER_CELL_PAD_X, HEADER_FONT, HEADER_HEIGHT, HEADER_PAD, lineAt } from "../layout";
import { defaultHeaderAlign, headerAnchor, headerTextRoom } from "../../model/headerAngle";
import { Dialog, DialogField } from "../../common/Dialog";
import { formFromValidation, parseValues, rulesParams, type ColumnRulesForm } from "../../model/columnRules";
import { measureScreenText } from "../textMetrics";
import { boundaryFor, canReorderRows, moveActionParams, rowDropAt, type RowDrop } from "./rowDrag";
import { makeValueReader, resolveFormat } from "../../model/formatting";
import { bindingFor, type BindingArgs } from "../../keys";
import { derivedCellText, summaryDurationText } from "../../model/derived";
import { isDerived, isDerivedColumn } from "../../model/column";
import {
  isOutOfDate,
  outOfDateText,
  // ⚠ `quantityCellText` is gone from here on purpose: the grid no longer
  // formats a quantity itself, it asks D21's reader like every other surface.
  type QuantityBinding,
} from "../../model/quantityBinding";
import {
  formatQuantity,
  readQuantityLinkDocument,
  type ExportedLink,
} from "../../model/quantityLink";
import { fillDownExtent } from "../../model/fill";
import { isDesktopSurface } from "../../state/surface";
import { cellKey, useFindReplaceStore } from "../../state/findReplaceStore";
import { specRef } from "../../specRef";

/**
 * The row gutter, which is TWO lanes: the grip lane and the WBS-number lane.
 *
 * ⚠ **The grip has its own lane rather than floating over the numbers.** It began as
 * a 10px strip absolutely positioned inside the gutter, sharing space with the WBS
 * code — which meant it had to sit at a quarter opacity to avoid colliding with a
 * `1.12` and was, predictably, hard to see. A lane of its own is what lets it be
 * drawn at full strength: nothing else is competing for those pixels.
 *
 * ⚠ **`GUTTER_WIDTH` is the sum, and everything measures from it** — the column
 * offsets, the frozen-column stops, the drop indicator's indent and the total width.
 * Change the parts, not the total, or the header stops sitting over its own data.
 */
/**
 * The DOM id of one cell, for `aria-activedescendant`.
 *
 * ⚠⚠ **`aria-activedescendant` IS THE PATTERN A SPREADSHEET NEEDS, and the
 * alternative is worse.** Focus stays on the grid container — moving real DOM
 * focus cell by cell would fight the virtualiser, which unmounts the element
 * focus is sitting on the moment it scrolls out. The container names the active
 * cell instead, and the cell is guaranteed to exist because selection scrolls
 * itself into view (`scrollToIndex`, `align: "auto"`).
 *
 * ⚠ Ids must be unique in the DOCUMENT, not just the grid, so both halves of the
 * key are in it. Row and column ids are already opaque generated strings.
 */
const cellDomId = (rowId: string, columnId: string) => `gc-${rowId}-${columnId}`;

const GRIP_WIDTH = 18;
const WBS_WIDTH = 52;
const GUTTER_WIDTH = GRIP_WIDTH + WBS_WIDTH;
/** The "+" after the last column header — opens the add-a-column dialog to insert at the end. */
const ADD_COLUMN_WIDTH = 28;

/**
 * What each command DOES — the code half of the split `keymap.md` asks for.
 *
 * Names match `src/conductor/actions.ts` where an action exists, so the same id
 * serves the keymap, the palette and MCP (A13). `grid.*` names are UI-local:
 * copy and paste need the clipboard and the current rectangle, neither of which
 * a headless conductor action has.
 *
 * ⚠ **A command missing from this table is not an error.** `keymap.md` binds
 * more than this app can do yet; an unhandled chord falls through to the cell
 * rather than being swallowed, and `defaults.ts` UNWIRED lists what is absent
 * and why.
 */
interface CommandArgs {
  store: ReturnType<typeof useSheetStore.getState>;
  row: Row | undefined;
  col: Column | undefined;
  rows: Row[];
  rowIndex: number;
  columns: Column[];
  colIndex: number;
  /**
   * What the BINDING passed — `keymap.md`'s `Ctrl/Cmd+Alt+1`…`9` are one command
   * at nine levels, and `Ctrl/Cmd+Shift+=` is `row.insert` at a position.
   *
   * ⚠ Absent for every chord that names no arguments, which is most of them, and
   * absent for a menu item routed here. A handler reads its own default then —
   * the behaviour every command in this table had before the field existed.
   */
  args?: BindingArgs;
  rangeIds: () => { rowIds: RowId[]; columnIds: ColumnId[] };
  collapsed: Set<RowId>;
  setCollapsed: (s: Set<RowId>) => void;
  sheet: Sheet;
}

/**
 * ⚠ Exported for `ui/menuActions.test.ts`, which checks that every KEY BINDING
 * dispatches something. A binding names "a conductor action name or a UI-local
 * command id" (`keys/registry.ts`), and these are the UI-local half — so a guard
 * that only knew about the conductor would report `grid.copy` and `grid.paste`
 * as dead keys while they work. ⚠ It did, on its first run.
 */
export const COMMANDS: Record<string, (a: CommandArgs) => void> = {
  /**
   * §4.3's explicit Recalculate — the spreadsheets' `F9`, for the manual-calculation mode
   * that shipped 2026-08-20.
   *
   * ⚠ `recalculate` deliberately does NOT go through `commit`: it changes no
   * row, so it must not enter the undo stack, mark the file dirty, or replicate.
   * Calling the store method IS the whole action here.
   */
  "schedule.recalculate": ({ store }) => store.recalculate(),
  "edit.undo": ({ store }) => store.undo(),
  "edit.redo": ({ store }) => store.redo(),
  // keymap.md keeps Save even though nothing is "unsaved" in the usual sense —
  // thirty years of muscle memory will press it, and a key that appears to do
  // nothing reads as a product that lost your work.
  "file.save": ({ store }) => void store.save(),
  "file.saveAs": ({ store }) => void store.saveAs(),
  "file.open": ({ store }) => void store.openFile(),
  "file.new": ({ store }) => store.newSheet(),

  "grid.fillDown": ({ store, row, col, rows, rowIndex, rangeIds }) => {
    if (!row || !col) return;
    // Fills the SELECTED range when there is one, else to the bottom.
    const { rowIds } = rangeIds();
    const count = rowIds.length > 1 ? rowIds.length - 1 : rows.length - rowIndex - 1;
    store.fillDown(rowIds[0] ?? row.id, col.id, count);
  },
  /**
   * `keymap.md`'s Fill right (`Ctrl`/`Cmd`+`R`), in BOTH of the desktop spreadsheets' senses —
   * ruled by the user 2026-08-22, because the chord means two different things
   * and guessing between them is how a fill silently overwrites a column
   * somebody was reading.
   *
   * ⚠ **The discriminator is how many COLUMNS are selected, not how many
   * cells.** A one-column range spanning forty rows is still the single-cell
   * sense, applied per row — which is what the desktop spreadsheets do and what a person dragging
   * down a column then pressing `Ctrl+R` expects.
   *
   *  - More than one column → copy the LEFTMOST of the selection into the rest.
   *  - One column → copy the column to its LEFT into it.
   *
   * ⚠ At column 0 there is nothing to the left and this does nothing, silently.
   * That is the same answer `Mod+D` gives on the last row, and the alternative —
   * wrapping, or reaching for some other column — would be a fill nobody asked
   * for.
   */
  "grid.fillRight": ({ store, columns, colIndex, rangeIds }) => {
    const { rowIds, columnIds } = rangeIds();
    if (rowIds.length === 0 || columnIds.length === 0) return;
    if (columnIds.length > 1) {
      store.fillRight(rowIds, columnIds[0], columnIds.slice(1));
      return;
    }
    // ⚠ `colIndex` rather than a lookup of `columnIds[0]`: `rangeIds` slices
    // `columns`, so for a single column the two agree, and the index is the
    // thing actually needed to step left.
    const source = columns[colIndex - 1];
    if (!source) return;
    store.fillRight(rowIds, source.id, [columnIds[0]]);
  },
  "grid.copy": ({ store, row, col, rangeIds }) => {
    if (!row || !col) return;
    const { rowIds, columnIds } = rangeIds();
    void navigator.clipboard?.writeText(store.copyBlock(rowIds, columnIds));
  },
  /**
   * `keymap.md`'s Cut (`Ctrl`/`Cmd`+`X`), the last of *Copy / Cut / Paste*.
   *
   * ⚠ **Specified by `keymap.md` and by nothing else** — `spec.md` never
   * mentions cut. So the behaviour follows from what copy and paste already
   * mean here rather than from a clause, and the two choices are recorded:
   *
   * ⚠⚠ **It clears IMMEDIATELY, the online spreadsheets' model, not the desktop ones'.** A
   * desktop spreadsheet defers the clear until the paste and marches ants around the source, which
   * needs a pending-clipboard state this grid does not have and would be a
   * feature of its own. §3.1 already chose the online model over the desktop one for `Enter`, in as
   * many words, so this follows a precedent rather than setting one.
   *
   * ⚠ **It takes the RANGE, because copy does.** Clearing only the focused cell
   * would make `Ctrl+X` differ from `Ctrl+C` then `Delete` on any selection
   * bigger than one cell — and `Delete` clearing a single cell is its own verb,
   * left alone.
   *
   * ⚠ The clipboard write is not awaited before clearing, matching `grid.copy`.
   * A clipboard that refuses is a browser permission problem the store cannot
   * see, and blocking the edit on it would leave the grid frozen behind a
   * dialog nobody granted.
   */
  "grid.cut": ({ store, row, col, rangeIds }) => {
    if (!row || !col) return;
    const { rowIds, columnIds } = rangeIds();
    void navigator.clipboard?.writeText(store.copyBlock(rowIds, columnIds));
    store.clearBlock(rowIds, columnIds);
  },
  "grid.paste": ({ store, row, col }) => {
    if (!row || !col) return;
    void navigator.clipboard?.readText().then((text) => {
      if (text) store.pasteAt(text, row.id, col.id);
    });
  },

  /**
   * `Mod+Enter` inserts below; `Mod+Shift+=` inserts ABOVE, and the difference
   * is carried entirely by the binding's `args`.
   *
   * ⚠⚠ **This is what `UNWIRED` was blocked on for weeks, under a wrong reason.**
   * Its entry said "the store inserts below only" — false since `addRow` took a
   * `position` — and the real blocker was that `Binding` had no argument channel,
   * so wiring the chord would have given it `Mod+Enter`'s exact behaviour
   * silently. Both halves now exist; neither did on its own.
   */
  "row.insert": ({ store, row, columns, args }) => {
    const position = args?.position === "above" ? "above" : "below";
    const id = store.addRow(row?.id, position);
    store.select(id, columns[0].id);
  },
  "row.delete": ({ store, row }) => {
    if (row) store.deleteRows([row.id]);
  },
  "row.indent": ({ store, row }) => {
    if (row) store.indent(row.id);
  },
  "row.outdent": ({ store, row }) => {
    if (row) store.outdent(row.id);
  },
  "row.moveUp": ({ store, row }) => {
    if (row) store.moveRow(row.id, -1);
  },
  "row.moveDown": ({ store, row }) => {
    if (row) store.moveRow(row.id, 1);
  },
  /**
   * §3.3's collapse-all and expand-all.
   *
   * ⚠⚠ **`UNWIRED` said "collapse is per-row in the grid's LOCAL state", and it
   * is not** — `setCollapsed` is a store method writing `view.collapsed`, and
   * `row.collapse` beside this has been using it all along. The reason was wrong
   * about where the state lives, which is what kept two chords `keymap.md`
   * specifies out of the product. Found 2026-08-21 by re-reading `UNWIRED` as a
   * list of unmet SPEC clauses rather than as a keymap gap.
   *
   * ⚠ Collapse-all collapses only rows that HAVE children. Adding a leaf to the
   * set would make `expand all` a no-op on it while leaving it in the set — a
   * collapsed row that shows nothing collapsed.
   */
  "row.collapseAll": ({ sheet, setCollapsed }) => {
    // ⚠ One index of the tree, not `hasChildren` per row — that scanned the sheet once per row.
    const kids = childrenIndex(sheet.rows);
    setCollapsed(new Set(sheet.rows.filter((r) => (kids.get(r.id)?.length ?? 0) > 0).map((r) => r.id)));
  },
  // ⚠ An empty set, not "expand each": the collapsed set IS the state, so
  // clearing it is the whole operation and cannot leave a stale id behind.
  "row.expandAll": ({ setCollapsed }) => setCollapsed(new Set()),
  /**
   * §6.8's Collapse to level, from the keyboard — `keymap.md` binds
   * `Ctrl`/`Cmd`+`Alt`+`1`…`9`, which is ONE command at nine levels.
   *
   * ⚠ **Dispatches the CONDUCTOR action rather than re-deriving the set.** The
   * definition of "level N" is shared with the plotter (`model/row.ts`) so the
   * view and the page cannot disagree about it, and a second copy here would be
   * a third opinion. The menu's five items dispatch the same action.
   *
   * ⚠ No `level` means 0, which the action documents as "expand everything".
   * Every chord this table serves names one, so the fallback is only reachable
   * from a hand-written binding — and expand-all is visible and reversible,
   * which a silent no-op would not be.
   */
  /**
   * §3.4's "show every row again" — `keymap.md`'s `Ctrl`/`Cmd`+`Shift`+`X`.
   *
   * ⚠ Through the conductor, so the chord, *Data ▸ Clear all filters* and an
   * agent are ONE path. That matters more than usual here: the action was a
   * PARTIAL VERB until 2026-08-22 (search only, while promising every row back),
   * and a second local implementation is how the two would drift apart again.
   */
  "view.clearFilter": () => void conductor.dispatch("view.clearFilter", {}),
  // ⚠ §3.4's Toggle filter. Through the conductor for `clearFilter`'s reason:
  // the chord, the palette and an agent are ONE path.
  "view.toggleFilter": () => void conductor.dispatch("view.toggleFilter", {}),
  "view.collapseToLevel": ({ args }) => {
    const level = typeof args?.level === "number" ? args.level : 0;
    void conductor.dispatch("view.collapseToLevel", { level });
  },
  "row.collapse": ({ row, sheet, collapsed, setCollapsed }) => {
    if (row && hasChildren(sheet, row.id)) setCollapsed(new Set(collapsed).add(row.id));
  },
  "row.expand": ({ row, sheet, collapsed, setCollapsed }) => {
    if (row && hasChildren(sheet, row.id)) {
      const next = new Set(collapsed);
      next.delete(row.id);
      setCollapsed(next);
    }
  },
};

/**
 * Engine-owned columns are read from the result, never from `row.cells` (A5).
 *
 * ⚠ The switch itself moved to `model/derived.ts`: `output/plot.ts` carried an
 * identical copy, and §3.7's detail panel would have been a third. Two answers
 * to "what does the Critical column show" is the drift this product keeps
 * finding.
 */
const derivedValue = derivedCellText;


/**
 * A group header — §3.4's "counts and per-group summary rows".
 *
 * ⚠ **Not a row.** It has no `Row` behind it, it is never selectable, and it is
 * never a fill target. The whole point of keeping line indices and row indices
 * apart (`../rowModel.ts`) is that nothing here can be mistaken for data by the
 * arithmetic that drives selection, copy and the fill handle.
 *
 * Cells with no defensible aggregate are BLANK rather than filled with
 * something plausible — see `group.ts` on why duration in particular is empty.
 */
function GroupHeaderRow({
  header,
  levelName,
  top,
  columns,
  gutterWidth,
  rowHeight,
  collapsed,
  onToggle,
  rowIndex,
}: {
  header: GroupHeader;
  /**
   * The name of the column this level groups by.
   *
   * ⚠⚠ **Shown from the SECOND level in, and that is not decoration.** Nested
   * groups put two unrelated values in the same visual column — a trade above a
   * status, both bold, both with a count — and a reader who cannot tell which
   * question a header answers is reading the indent and guessing. The outermost
   * level is unambiguous on its own, so it stays clean.
   */
  levelName: string | null;
  top: number;
  columns: Column[];
  gutterWidth: number;
  /**
   * ⚠ 1-based and INCLUDING the header row, so it lines up with the data rows'
   * `aria-rowindex`. A group header occupies a row position in the grid even
   * though it is "not a row" to the selection arithmetic — those are different
   * questions and this is the presentation one.
   */
  rowIndex: number;
  /** ⚠ Passed in, not read from the store again — one value per render. */
  rowHeight: number;
  /** §3.4 — whether this group is folded shut. */
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      /**
       * ⚠ **The WHOLE header toggles, not a small chevron.** A group header is a
       * full-width bar carrying nothing else clickable, so the generous target is
       * free — and a 12px triangle is the affordance people miss, which is how a
       * collapsible list reads as a fixed one.
       */
      /**
       * ⚠⚠ **THIS WAS `role="button"` AND THAT BECAME INVALID THE MOMENT THE
       * CONTAINER BECAME A `grid`.** A grid's children must be rows; a button
       * sitting among them tells a reader the structure is broken exactly where
       * §3.4 grouping is in use. The bar is a ROW now, and the button moved to
       * the chevron inside the gutter cell below — where the affordance visually
       * is anyway.
       *
       * ⚠ `onClick` STAYS HERE, so the whole bar still toggles for a mouse. That
       * was a deliberate choice and it is untouched: what changed is only what
       * assistive technology is told, not what a pointer can hit.
       */
      role="row"
      aria-rowindex={rowIndex}
      onClick={onToggle}
      style={{
        cursor: "pointer",
        position: "absolute",
        top,
        height: rowHeight,
        display: "flex",
        width: "100%",
        borderTop: "1px solid var(--border)",
        borderBottom: "1px solid var(--border)",
        background: "var(--bg-elev)",
        fontWeight: 600,
        fontSize: 12,
        color: "var(--text)",
      }}
    >
      <div
        role="rowheader"
        aria-colindex={1}
        style={{
          // Sticky for the same reason the row gutter is — see the note there.
          position: "sticky",
          left: 0,
          zIndex: 2,
          background: "var(--bg-elev)",
          width: gutterWidth,
          flex: "0 0 auto",
          borderRight: "1px solid var(--border)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--text-dim)",
          fontSize: 10,
        }}
      >
        {/* ⚠ In the STICKY gutter, so it stays visible when the grid is scrolled
            sideways — the same reason the row gutter is sticky. A state indicator
            that scrolls off screen is one nobody can rely on. */}
        <span
          role="button"
          tabIndex={0}
          aria-expanded={!collapsed}
          aria-label={`${collapsed ? "Expand" : "Collapse"} ${levelName ? `${levelName} ` : ""}${header.label}`}
          onKeyDown={(e) => {
            // ⚠ Space and Enter, because `role="button"` promises both and a
            // span gives neither for free. ⚠ `stopPropagation` so the row's own
            // click handler does not toggle a second time and undo this one.
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              onToggle();
            }
          }}
        >
          {collapsed ? "▶" : "▼"}
        </span>
      </div>
      {columns.map((col, ci) => (
        <div
          key={col.id}
          role="gridcell"
          aria-colindex={ci + 2}
          style={{
            width: col.width ?? 120,
            flex: "0 0 auto",
            padding: "0 8px",
            display: "flex",
            alignItems: "center",
            gap: 6,
            overflow: "hidden",
            whiteSpace: "nowrap",
            textOverflow: "ellipsis",
            borderRight: "1px solid var(--border)",
            // The aggregates read as numbers, so they line up right like the
            // cells beneath them; the label reads as a heading.
            justifyContent: ci === 0 ? "flex-start" : "flex-end",
          }}
          /*
           * ⚠⚠ `header.label`, NOT `groupLabel(header.key)`. The key became a
           * PATH when levels could nest — `Electrical\u0001In progress` — and
           * running it through `groupLabel` would print the separator on screen.
           * The label has always been this level's own text.
           */
          title={ci === 0 ? `${levelName ? `${levelName}: ` : ""}${header.label} — ${header.count} row(s)` : undefined}
        >
          {ci === 0 ? (
            <>
              {/* ⚠ One indent step per level, in the first column rather than the
                  gutter: the gutter is 40px and holds the chevron, and an indent
                  there would run out at level two. */}
              <span style={{ width: header.depth * 14, flex: "0 0 auto" }} />
              {levelName && (
                <span style={{ color: "var(--text-dim)", fontWeight: 400 }}>{levelName}:</span>
              )}
              <span>{header.label}</span>
              <span style={{ color: "var(--text-dim)", fontWeight: 400 }}>{header.count}</span>
            </>
          ) : (
            <span style={{ color: "var(--text-dim)" }}>{header.summary[col.id] ?? ""}</span>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * The report strip — §3.2's "312 cells pasted, 4 could not be read as dates",
 * with a jump to the first problem. Nothing about a paste is silent: the counts,
 * the coercions that changed something, and the failures all surface here.
 */
function PasteReportStrip({
  error,
  onDismissError,
}: {
  error: string | null;
  onDismissError: () => void;
}) {
  const report = useSheetStore((s) => s.lastPaste);
  const clear = useSheetStore((s) => s.clearPasteReport);
  const select = useSheetStore((s) => s.select);
  if (!error && !report) return null;

  const bad = report?.failures.length ?? 0;
  const notes = report?.notes.length ?? 0;
  const danger = Boolean(error) || bad > 0;

  return (
    <div
      style={{
        flex: "0 0 auto",
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "4px 10px",
        fontSize: 11,
        background: danger ? "color-mix(in srgb, var(--danger) 16%, var(--bg-panel))" : "var(--bg-elev)",
        borderBottom: "1px solid var(--border)",
        color: "var(--text)",
      }}
    >
      {error ? (
        <span>⚠ {error}</span>
      ) : (
        report && (
          <>
            <span>
              {report.cellsPasted} cell{report.cellsPasted === 1 ? "" : "s"} pasted
              {report.rowsAdded > 0 ? `, ${report.rowsAdded} row(s) added` : ""}
              {bad > 0 ? `, ${bad} could not be read` : ""}
              {notes > 0 ? `, ${notes} interpreted` : ""}
              {report.columnsOverflowed > 0
                ? `, ${report.columnsOverflowed} column(s) past the last column were not pasted`
                : ""}
            </span>
            {bad > 0 && (
              <Tooltip content={report.failures[0].reason} placement="bottom">
              <button
                onClick={() => {
                  const f = report.failures[0];
                  select(f.rowId, f.columnId);
                }}
                style={{
                  background: "transparent",
                  border: "1px solid var(--border)",
                  borderRadius: 3,
                  color: "var(--text)",
                  cursor: "pointer",
                  font: "inherit",
                  padding: "1px 6px",
                }}
              >
                Jump to first problem
              </button>
              </Tooltip>
            )}
          </>
        )
      )}
      <span style={{ flex: 1 }} />
      <button
        onClick={() => (error ? onDismissError() : clear())}
        style={{
          background: "transparent",
          border: 0,
          color: "var(--text-dim)",
          cursor: "pointer",
          font: "inherit",
        }}
      >
        ✕
      </button>
    </div>
  );
}

/**
 * Read a `.amqty` through an ordinary file input.
 *
 * ⚠ **The same route the Import menu uses**, rather than a Tauri picker. A native dialog was
 * written first and deleted: every other import in this product comes through an `<input
 * type=file>`, and a second mechanism for one format is a second thing to keep working.
 */
function readQuantityFile(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".amqty";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => resolve(null);
      reader.readAsText(file);
    };
    input.click();
  });
}

/**
 * §2.2's frozen block for column `ci` — see `stickyStyle` in `Grid`, which this is, made reachable
 * from `GridRow` too (a row cannot reach into `Grid`'s scope; see there).
 */
function stickyStyleFor(
  ci: number,
  background: string,
  frozenCount: number,
  columnLefts: readonly number[],
): React.CSSProperties {
  return ci < frozenCount
    ? {
        // ⚠ `position` must be set HERE and nowhere after this spread. Both
        // call sites used to re-declare `position: "relative"` further down
        // their style object, which silently won and made freeze do nothing
        // at all — the columns rendered, held no position, and there was no
        // error to find.
        position: "sticky",
        left: columnLefts[ci],
        zIndex: 2,
        background,
        // The last frozen column carries the seam, so the boundary is
        // visible rather than a column that mysteriously will not scroll.
        boxShadow:
          ci === frozenCount - 1 ? "2px 0 0 -1px var(--border), 4px 0 6px -4px rgba(0,0,0,0.45)" : undefined,
      }
    : { position: "relative" };
}

/**
 * The handlers a row's elements call — read through `GridRow`'s `handlers` ref at EVENT time, so a
 * row that skipped its re-render (`gridRowView.ts`) still runs the CURRENT handler. Built in `Grid`.
 */
interface GridRowHandlers {
  rowContextMenu: (e: React.MouseEvent, rowId: RowId) => void;
  gripMouseDown: (e: React.MouseEvent, rowId: RowId) => void;
  cellMouseDown: (e: React.MouseEvent, rowId: RowId, columnId: ColumnId) => void;
  cellDoubleClick: () => void;
  toggleCollapsed: (e: React.MouseEvent, rowId: RowId) => void;
  fillMouseDown: (e: React.MouseEvent, ri: number, ci: number) => void;
}

interface GridRowProps {
  /** Everything the row SHOWS, as data — compared by value. See `gridRowView.ts`. */
  view: GridRowView;
  columns: Column[];
  frozenCount: number;
  columnLefts: number[];
  indentGuides: boolean;
  fillAlt: boolean;
  handlers: React.RefObject<GridRowHandlers | null>;
  /** The open editor on THIS row, else null — a row carrying one always re-renders. */
  editor: React.ReactNode;
}

/**
 * One data row of the grid — memoised, so an edit re-renders only the rows whose VIEW changed.
 *
 * ⚠⚠ **At module scope on purpose.** Nothing of `Grid`'s is in reach here, so a value this row draws
 * HAS to arrive in `view` — which is what `sameGridRowProps` compares. A row that read a closure
 * would draw whatever that closure held when the row last rendered, and a skipped row would keep it.
 * ⚠ Handlers are the one exception, and they go through `handlers` — see `GridRowHandlers`.
 */
const GridRow = memo(function GridRow({
  view,
  columns,
  frozenCount,
  columnLefts,
  indentGuides,
  fillAlt,
  handlers,
  editor,
}: GridRowProps) {
  const on = () => handlers.current!;
  const { depth, contextOnly, lookAheadPredecessor, parent } = view;
  return (
    <div
      /**
       * ⚠⚠ **`aria-rowindex` IS THE LINE INDEX, NOT THE ROW INDEX**, and
       * `+ 2` because the header is row 1. `ri` above is deliberately the
       * ROW index — the space selection and fill work in — and the two
       * differ by one per group header above this row. Using `ri` here
       * would number a grouped sheet wrongly and only when grouped,
       * which is the kind of defect that ships.
       */
      role="row"
      aria-rowindex={view.ariaRowIndex}
      aria-selected={view.selected}
      /**
       * ⚠ **Right-click SELECTS the row before opening the menu.** Every
       * item acts on "this row", and a menu whose actions applied to a
       * different row than the one under the cursor is the worst kind of
       * wrong — it looks like it worked.
       */
      onContextMenu={(e) => on().rowContextMenu(e, view.rowId)}
      style={{
        position: "absolute",
        top: view.top,
        height: view.height,
        display: "flex",
        width: "100%",
        borderBottom: "1px solid var(--border)",
        // ⚠ Selection and §18.2.1's banding, resolved by `Grid` — see `background` there.
        background: view.background,
        // ⚠ The rows being carried are dimmed — see `draggingIds`. Without
        // it the row sits perfectly still under the pointer and the grip
        // reads as broken.
        opacity: view.dimmed ? 0.4 : 1,
      }}
    >
      <div
        /**
         * ⚠ The WBS lane is the row's HEADER cell — `rowheader`, column
         * 1 — which is what lets a reader ask "which row am I on"
         * without reading every cell across.
         */
        role="rowheader"
        aria-colindex={1}
        style={{
          // ⚠ Sticky like the header's gutter. Without this the WBS
          // numbers scroll away and the columns sliding past appear in
          // the space where they were, which reads as two grids
          // overlapping rather than one scrolling under a frozen edge.
          position: "sticky",
          left: 0,
          zIndex: 2,
          background: "var(--bg-panel)",
          width: GUTTER_WIDTH,
          flex: "0 0 auto",
          fontSize: 10,
          color: "var(--text-dim)",
          borderRight: "1px solid var(--border)",
          boxShadow: lookAheadPredecessor ? "inset 3px 0 0 var(--danger)" : undefined,
          display: "flex",
          alignItems: "stretch",
        }}
        title={lookAheadPredecessor ? "Not started — holding up work in the look-ahead" : undefined}
      >
        {/**
         * §3.3's row grip — its OWN LANE in the gutter.
         *
         * ⚠ **A target of its own, not the whole gutter.** §3.3 already
         * spends a gutter drag on multi-select, so making the gutter itself
         * reorder would take a gesture the spec has already allocated.
         *
         * ⚠ **The lane is always drawn, even when reordering is refused**
         * (a sorted or grouped view). Collapsing it would shift every column
         * sideways the moment somebody sorted, which reads as the grid
         * flinching. The lane stays; only the handle inside it goes.
         */}
        <div
          onMouseDown={view.reorderable ? (e) => on().gripMouseDown(e, view.rowId) : undefined}
          title={
            view.reorderable
              ? "Drag to move this row (and everything under it)"
              : "Rows cannot be reordered while the view is sorted or grouped"
          }
          style={{
            width: GRIP_WIDTH,
            flex: "0 0 auto",
            borderRight: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: view.reorderable ? "grab" : "default",
            /**
             * ⚠ **Full strength now that it owns its lane.** At 0.25 it was
             * sharing pixels with the WBS code and had to stay out of the
             * way; with a lane of its own there is nothing to defer to, and
             * a control nobody can see is a feature nobody uses.
             */
            color: view.gripActive ? "var(--accent)" : "var(--text-dim)",
            background:
              view.gripActive ? "var(--bg-elev)" : "transparent",
            fontSize: 11,
            lineHeight: 1,
            userSelect: "none",
          }}
        >
          {view.reorderable ? "⠿" : ""}
        </div>
        <div
          style={{
            flex: "1 1 auto",
            minWidth: 0,
            padding: "0 6px",
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
          }}
          title={`WBS ${view.code ?? ""}`}
        >
        {view.code}
        {/**
         * §13.1's per-row comment indicator.
         *
         * ⚠ **In the GUTTER as well as available as a column, and the gutter
         * one is the load-bearing half.** §2.1's Comment count column can be
         * hidden, reordered, or simply never added — and a hidden column
         * would hide the fact that somebody has asked an unanswered question
         * on a row. The gutter badge cannot be turned off, so the question
         * is always visible; the column is what makes the count sortable and
         * filterable for people who want it.
         *
         * ⚠ Drawn only when there is something to say. A zero badge on every
         * row of a four-hundred-row programme is noise that trains people to
         * stop seeing the badge that matters.
         */}
        {view.commentCount > 0 && (
          <span
            title={`${view.commentCount} comment${
              view.commentCount === 1 ? "" : "s"
            } on this row${specRef("§13.1")}`}
            style={{
              marginLeft: 4,
              padding: "0 4px",
              borderRadius: 7,
              background: "var(--accent)",
              color: "var(--accent-fg)",
              fontSize: 9,
              lineHeight: "13px",
              fontWeight: 600,
              flex: "0 0 auto",
            }}
          >
            {view.commentCount}
          </span>
        )}
        {/**
         * §4.6's warning glyph for a manual row whose dates contradict
         * its own logic — "shows a warning glyph in the row gutter, and
         * the conflict is spelled out in the detail panel."
         *
         * ⚠⚠ **The detail-panel half shipped alone.** `manualConflict`
         * has been computed in `schedule.ts` and counted by §5.4's M2
         * check for as long as manual rows have existed, and reached
         * exactly one consumer — `App.tsx`'s explanation block — while
         * the spec names two. The engine was right and nothing drew it.
         *
         * ⚠ The GUTTER is load-bearing here for the same reason as the
         * comment badge beside it: the detail panel shows ONE row, the
         * one you have selected. A programme where four manual rows
         * contradict their logic shows you nothing until you happen to
         * select each one, which is precisely §4.6's "never silently
         * accepted".
         *
         * ⚠ `danger`, not the accent — this is a defect in the
         * programme, not a count of something benign.
         */}
        {view.manualConflict && (
          <span
            title={`⚠ ${view.manualConflict}${specRef("§4.6")}`}
            style={{
              marginLeft: 4,
              color: "var(--danger)",
              fontSize: 10,
              lineHeight: "13px",
              flex: "0 0 auto",
            }}
          >
            ⚠
          </span>
        )}
        {/*
          §4.4 — the rows caught in a circular dependency, marked where
          the reader is already looking for trouble.

          ⚠⚠ **Independent of `result`**, which is `undefined` for every
          row while a cycle blocks the schedule — `derived.tasks` is
          empty on the blocking calculation. Hanging this off `result`
          like `manualConflict` above would have made it unreachable
          precisely when it applies.

          ⚠ `danger` and a distinct glyph: a cycle is not the same
          defect as §4.6's contradiction, and two different problems
          wearing one mark is how a reader stops reading either.
        */}
        {view.cycle && (
          <span
            title={`⚠ This row is part of a circular dependency, so the schedule cannot be calculated${specRef("§4.4")}. The status bar names the loop.`}
            style={{
              marginLeft: 4,
              color: "var(--danger)",
              fontSize: 10,
              lineHeight: "13px",
              flex: "0 0 auto",
            }}
          >
            ⟲
          </span>
        )}
        {/* §2.2 — a locked row is "a visible state, not a silent failure". */}
        {view.locked && (
          <span
            data-row-locked
            title="This row is locked — its cells cannot be edited until it is unlocked (Edit ▸ Unlock row)."
            style={{ marginLeft: 4, color: "var(--text-dim)", fontSize: 10, lineHeight: "13px", flex: "0 0 auto" }}
          >
            🔒
          </span>
        )}
        </div>
      </div>
      {view.cells.map((cell, ci) => {
        const col = columns[ci]!;
        const { selected, inRange, engine, text, outOfDate } = cell;
        const isName = ci === 0;
        return (
          <div
            key={col.id}
            /**
             * ⚠⚠ **THE `id` IS WHAT MAKES `aria-activedescendant` MEAN
             * ANYTHING** — the container points here, and a reader is
             * told which cell is active without focus ever leaving the
             * grid. Before this, arrowing through the grid moved the
             * selection in SILENCE: measured 2026-08-27, selection
             * running *Substructure → Blinding* with nothing announced,
             * on the product's primary surface.
             *
             * ⚠ `aria-colindex` is `ci + 2` — column 1 is the WBS lane.
             */
            id={cellDomId(view.rowId, col.id)}
            role="gridcell"
            aria-colindex={ci + 2}
            aria-selected={selected}
            aria-readonly={engine || undefined}
            data-find-match={cell.findMatch ?? undefined}
            onMouseDown={(e) => on().cellMouseDown(e, view.rowId, col.id)}
            onDoubleClick={() => on().cellDoubleClick()}
            style={{
              ...stickyStyleFor(ci, "var(--bg-app)", frozenCount, columnLefts),
              width: col.width ?? 120,
              flex: "0 0 auto",
              padding: "0 8px",
              paddingLeft: isName ? NAME_PAD_PX + depth * INDENT_PX : NAME_PAD_PX,
              // §18.2.1's indentation guides live here because this is
              // the cell the indent is IN — a guide drawn in the gutter
              // would sit at a different pitch from the text it guides.
              position: "relative",
              display: "flex",
              alignItems: "center",
              fontSize: 12,
              // A rule's weight/colour wins; everything else keeps the
              // behaviour an unruled sheet already had.
              fontWeight: cell.bold ? 700 : parent && isName ? 600 : 400,
              color: cell.textColor
                ? cell.textColor
                : lookAheadPredecessor && isName
                  ? "var(--danger)"
                : contextOnly
                  ? "var(--text-dim)"
                  : engine
                    ? "var(--text-dim)"
                    : "var(--text)",
              opacity: contextOnly ? 0.55 : 1,
              fontStyle: cell.italic ? "italic" : engine ? "italic" : "normal",
              borderRight: "1px solid var(--border)",
              // ⚠ A peer's ring is drawn INSIDE this person's selection
              // ring rather than replacing it: "somebody else is here" and
              // "I am here" are both true, and dropping either one hides
              // the collision that presence exists to make visible.
              boxShadow:
                [
                  selected ? "inset 0 0 0 2px var(--accent)" : "",
                  cell.peerColor !== null ? `inset 0 0 0 ${selected ? "4px" : "2px"} ${cell.peerColor}` : "",
                ]
                  .filter(Boolean)
                  .join(", ") || undefined,
              // Selection and range highlight stay on top of a rule's
              // background — losing track of what is selected is worse
              // than losing a colour.
              // A frozen cell needs an OPAQUE background or the
              // scrolling columns show through it, which reads as a
              // rendering fault rather than a frozen column. A rule's
              // colour and the range highlight still win over it.
              // Find and replace's matches outrank a rule's colour for the same reason the range does:
              // while the dialog is open, WHERE the text is is what the person is looking for.
              background: cell.findMatch
                ? `color-mix(in srgb, var(--accent) ${cell.findMatch === "current" ? 45 : 22}%, ${ci < frozenCount ? "var(--bg-panel)" : "transparent"})`
                : !selected && inRange
                ? "color-mix(in srgb, var(--accent) 14%, transparent)"
                : (cell.background ?? (ci < frozenCount ? "var(--bg-panel)" : undefined)),
              whiteSpace: "nowrap",
              overflow: "hidden",
              cursor: "cell",
              // The drag preview. Deliberately an outline rather than a
              // fill: showing the VALUES mid-drag would mean computing
              // the series on every mouse move, and showing a solid
              // block reads as "already done" when nothing is committed.
              outline: cell.fillTarget
                ? `1px dashed ${fillAlt ? "var(--warning, #f5b301)" : "var(--accent)"}`
                : cell.findMatch
                ? "1px solid var(--accent)"
                : undefined,
              outlineOffset: -1,
            }}
            // Native `title` here on purpose: a virtualized grid draws
            // hundreds of cells, and a portaled Tooltip per cell would
            // mean hundreds of listeners and portals for a hint almost
            // nobody hovers. Buttons and chrome get the real component.
            title={cell.title ?? undefined}
          >
            {/*
              §3.6's *"permitted and FLAGGED"*, made visible rather than left to a hover.
              ⚠⚠ A `title` alone is not a flag: you have to already suspect something to
              go looking for it, and the case that needs flagging is the one nobody
              suspects — a single row quietly disagreeing with its whole column because
              somebody typed over it months ago.
              ⚠ A corner wedge, not a background tint: a tint fights §3.5's conditional
              formatting for the same pixels, and formatting is the reader's own rule.
              ⚠ `aria-hidden` — the `title` above carries the same fact in words, and a
              screen reader announcing a decorative triangle per cell is noise.
            */}
            {cell.overridesFormula && (
              <span
                aria-hidden
                data-override-flag
                style={{
                  position: "absolute",
                  top: 0,
                  right: 0,
                  width: 0,
                  height: 0,
                  borderTop: "5px solid var(--accent)",
                  borderLeft: "5px solid transparent",
                  pointerEvents: "none",
                }}
              />
            )}
            {/**
              * §18.2.1's **indentation guides** — one vertical rule per
              * ANCESTOR, drawn in the name cell because that is the cell
              * the indent is in.
              *
              * ⚠ `pointerEvents: "none"` so a guide can never eat a
              * click meant for the cell: this sits inside the element
              * that begins an edit, and a decoration that swallows the
              * most-exercised interaction in the product would be a bad
              * trade for a hairline.
              *
              * ⚠ `aria-hidden` — it restates the indent, which a screen
              * reader already gets from `aria-level` on the row.
              */}
            {isName &&
              indentGuideOffsets(depth, indentGuides).map((x) => (
                <div
                  key={x}
                  aria-hidden
                  style={{
                    position: "absolute",
                    left: x,
                    top: 0,
                    bottom: 0,
                    width: 1,
                    background: "var(--border)",
                    pointerEvents: "none",
                  }}
                />
              ))}
            {col.id === view.editingColumnId ? (
              editor
            ) : (
              <>
                {isName && parent && (
                  <span
                    onMouseDown={(e) => on().toggleCollapsed(e, view.rowId)}
                    style={{ marginRight: 6, cursor: "pointer", color: "var(--text-dim)" }}
                  >
                    {view.collapsed ? "▸" : "▾"}
                  </span>
                )}
                {outOfDate && (
                  /**
                   * ⚠ **The flag is drawn BEFORE the number**, where a reader's eye
                   * lands first — §16.2's point is that a quantity Build disagrees
                   * with must not read as settled. The old-versus-new sentence is on
                   * the cell's `title`.
                   */
                  <span
                    aria-label="Out of date"
                    style={{ marginRight: 4, color: "var(--warning, #f5b301)" }}
                  >
                    ⚠
                  </span>
                )}
                {cell.markGlyph !== null && <SymbolMark glyph={cell.markGlyph} color={cell.markColor ?? ""} />}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                  {text}
                </span>
                {cell.fillOrigin && (
                  <span
                    aria-label="Fill handle"
                    title="Drag to fill. Dates step by working days — hold Alt for calendar days. Double-click to fill to the end of the neighbouring column."
                    onMouseDown={(e) => on().fillMouseDown(e, view.ri, ci)}
                    // ⚠ Still needed even though the fill is driven by
                    // click count: the `dblclick` event is dispatched
                    // on this span and BUBBLES to the cell, whose own
                    // handler opens the editor. Without this, a
                    // double-click filled the column and left the
                    // source cell in edit mode.
                    onDoubleClick={(e) => e.stopPropagation()}
                    style={{
                      position: "absolute",
                      // ⚠ Fully INSIDE the cell. A desktop spreadsheet overhangs the
                      // corner and so did this, by 3px — which put the
                      // handle of the last visible column underneath
                      // the Gantt canvas next door, where the mousedown
                      // hit the canvas and the drag never started.
                      right: 0,
                      bottom: 0,
                      width: 7,
                      height: 7,
                      background: "var(--accent)",
                      border: "1px solid var(--bg-panel)",
                      cursor: "crosshair",
                      zIndex: 2,
                    }}
                  />
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}, sameGridRowProps);

export function Grid({
  model,
  scrollRef,
  onScroll,
  headerHeight = HEADER_HEIGHT,
}: {
  /**
   * ⚠ A PROP, not something the grid works out for itself. It called `arrange()`
   * directly and the Gantt called it separately with different options, so the
   * two panels drew different row sets against a shared geometry. See
   * `../rowModel.ts`.
   */
  model: DisplayModel;
  scrollRef?: (el: HTMLDivElement | null) => void;
  onScroll?: (top: number) => void;
  /**
   * §12.7 — the band this sheet's column angles need, decided in `ScheduleView`
   * and shared with the Gantt so the two panels start their first row together.
   * See `screenHeaderHeight` in `../layout`.
   */
  headerHeight?: number;
}) {
  const sheet = useSheetStore((s) => s.sheet);
  const compareBaselineId = useSheetStore((s) => s.view.compareBaselineId);
  const derived = useSheetStore((s) => s.derived);
  // Find and replace — the cells its dialog is highlighting, and the one it last stepped to.
  const findMatches = useFindReplaceStore((s) => s.matches);
  const findCurrent = useFindReplaceStore((s) => s.current);
  /**
   * §4.4 — *"the affected rows are **highlighted**"*.
   *
   * ⚠⚠ **Read from `blockedByCycles`, NOT from `derived.cycles`.** While the
   * logic is circular `derived` is the last GOOD result, whose `cycles` is
   * empty by definition — so the obvious source is the one that is always
   * empty exactly when this needs to fire. **A marker sourced from `derived`
   * would render never and look built.**
   */
  const blockedByCycles = useSheetStore((s) => s.blockedByCycles);
  const cycleRowIds = useMemo(
    () => new Set((blockedByCycles ?? []).flatMap((c) => c.path.map((p) => p.id))),
    [blockedByCycles],
  );
  const pool = useResourcePoolStore((s) => s.pool);
  // ⚠ The ID via its own selector rather than `view`, which is declared further
  // down this component — and subscribing to the whole view here would re-render
  // the grid on every keystroke in the filter box.
  const primaryBaseline = activeBaseline(sheet, compareBaselineId);
  /**
   * §8.2's cost, through the reader §3.7's panel and §12's page also use.
   *
   * ⚠ `costOfFor` memoises on the schedule result's identity, so calling it once
   * per render is one map per recalculation rather than one per row.
   */
  const costOf = costOfFor(sheet, derived, pool);
  // §3.5 — one reader, shared with the Gantt and the plotter.
  const readFormatValue = makeValueReader(sheet.columns, sheet.rows, derived, primaryBaseline);
  const selection = useSheetStore((s) => s.selection);
  const editing = useSheetStore((s) => s.editing);
  const store = useSheetStore();
  // §13.3's presence markers. ⚠ Subscribed narrowly: the whole collab store would
  // re-render every cell on each Lamport tick, and presence changes often.
  const peers = useCollabStore((c) => c.peers);
  /**
   * §13.1's threads, for the gutter badge and §2.1's Comment count column.
   *
   * ⚠ Subscribed to the ARRAY, not the whole store — the grid re-renders when a
   * comment is added, edited or resolved, which is rare, and not when the panel's
   * own draft state changes, which is every keystroke.
   */
  const comments = useCommentsStore((c) => c.comments);
  const collabSheetId = useCollabStore((c) => c.sheetId);
  const collapsed = useSheetStore((s) => s.view.collapsed);
  // §3.4 — which GROUPS are folded. Beside `collapsed`, which is row ids.
  const collapsedGroups = useSheetStore((s) => s.view.collapsedGroups);
  // ⚠ The LIVE row height, the same field the Gantt reads (§6.2).
  const rowHeight = useSheetStore((s) => s.view.rowHeight);
  /**
   * §18.2.1's banding and indentation guides. ⚠ Read from the settings store on
   * every render rather than seeded into `ViewState` like `rowHeight` above:
   * neither has a per-sheet gesture, so a view has nothing to override them
   * with — and re-reading keeps them clear of the hydration order that made
   * `layout.detailPane` persist correctly and do nothing.
   */
  const rowBanding = useSettingsStore((s) => s.settings.grid.rowBanding);
  const indentGuides = useSettingsStore((s) => s.settings.grid.indentGuides);
  const setCollapsed = useSheetStore((s) => s.setCollapsed);
  /** §3.1's row context menu — anchor point and the row it was opened on. */
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; rowId: RowId } | null>(null);
  /**
   * The row menu's Mark complete / Mark not started. ⚠ The changed actuals are the feedback
   * when it works; a refusal (a locked row, no schedule) or a row already in that state would
   * otherwise be a click that silently did nothing, so those are SAID.
   */
  const markProgress = (action: "row.markComplete" | "row.markNotStarted", rowId: RowId, sameState: string) =>
    void conductor.dispatch(action, { rowIds: [rowId] }).then((r) => {
      const res = r.ok ? (r.result as { error?: string; changed?: number; locked?: number } | null) : null;
      const error = r.ok ? res?.error : r.error;
      if (error) window.alert(error);
      else if (res?.locked) window.alert("That row is locked. Unlock it to record progress.");
      else if (res?.changed === 0) window.alert(sameState);
    });
  /**
   * The row menu's *Link selected tasks* / *Unlink selected tasks* (2026-10-07) — offered when
   * several rows are selected and the right-click was on one of them (it keeps the selection then).
   * The rows go in the order the grid SHOWS them, so a sorted view chains top to bottom as seen.
   * Greyed by the rule the action refuses by; the action shows its own notice, a refusal is said here.
   */
  const linkSelectionItems = (rowId: RowId) => {
    const live = useSheetStore.getState();
    const selected = selectedRowIds(live.selection, rows.map((r) => r.id as string));
    if (!sheet.scheduleEnabled || selected.length < 2 || !selected.includes(rowId)) return [];
    const run = (action: "rows.link" | "rows.unlink") =>
      void conductor.dispatch(action, { rows: selected }).then((r) => {
        const error = r.ok ? (r.result as { error?: string } | null)?.error : r.error;
        if (error) useNoticeStore.getState().show(error, { tone: "refusal", undoAfter: null });
      });
    const linkWhy = linkSelectionWhy(live.sheet, selected);
    const unlinkWhy = unlinkSelectionWhy(live.sheet, selected);
    return [
      {
        label: `Link ${selected.length} selected tasks`,
        separatorBefore: true,
        disabled: !!linkWhy,
        ...(linkWhy ? { title: linkWhy } : {}),
        onClick: () => run("rows.link"),
      },
      {
        label: "Unlink selected tasks",
        disabled: !!unlinkWhy,
        ...(unlinkWhy ? { title: unlinkWhy } : {}),
        onClick: () => run("rows.unlink"),
      },
    ];
  };
  /**
   * §2.2's column menu. ⚠ There was NO column header menu at all before
   * 2026-08-14 — the two `ContextMenu`s here were the row menu and §14.3's
   * quantity-link picker — which is why validation had nowhere to be authored
   * from even though `validate()` was already wired into the commit path below.
   */
  const [colMenu, setColMenu] = useState<{ x: number; y: number; columnId: ColumnId } | null>(null);
  /**
   * §2.2's typed validation rules and §12.7's free header angle — the two things
   * a `ContextMenu` could not author, now that there is a dialog to put them in.
   *
   * ⚠ Separate state from `colMenu`, and the menu closes on click: the dialog
   * has to carry the column it was opened for, or it would lose it the moment
   * the menu that opened it went away.
   */
  const [rulesFor, setRulesFor] = useState<ColumnId | null>(null);
  /** §3.6's column formula — the door a PERSON uses. `column.setFormula` is the agent's. */
  const [formulaFor, setFormulaFor] = useState<ColumnId | null>(null);
  const [angleFor, setAngleFor] = useState<ColumnId | null>(null);
  /** Show hidden columns… — mounted here for the reason the rules dialog is (the menu unmounts on click). */
  const [hiddenOpen, setHiddenOpen] = useState(false);
  /**
   * §16.2's link picker — the second half of *"bind to a Build quantity…"*.
   *
   * ⚠ **A second `ContextMenu` rather than a modal**, because the choice is *"which of these
   * links"* and nothing else: a dialog would need a title, a cancel and a layout to say what one
   * list already says. It opens where the first menu was, so the choice appears under the cursor
   * that asked for it.
   */
  const [linkPick, setLinkPick] = useState<{
    x: number;
    y: number;
    rowId: RowId;
    columnId: ColumnId;
    text: string;
    links: readonly ExportedLink[];
  } | null>(null);
  const [draft, setDraft] = useState("");
  /** The highlighted choice in the cell picker, `-1` for none (`model/cellChoices.ts`). */
  const [pick, setPick] = useState(-1);
  const [cellError, setCellError] = useState<string | null>(null);
  // §2.2 — a fill, Cut or Delete over a range that met LOCKED rows left them alone; say so where a single-cell
  // refusal already speaks (`beginEdit`), so the range write is not a silent partial success.
  const lockSkipped = useSheetStore((s) => s.lockSkipped);
  useEffect(() => {
    if (lockSkipped) setCellError(lockSkipped.rows === 1 ? "1 locked row was left as it was — unlock it (Edit ▸ Unlock row) to change it." : `${lockSkipped.rows} locked rows were left as they were — unlock them (Edit ▸ Unlock row) to change them.`);
  }, [lockSkipped]);
  const parentRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  /**
   * The editor as STATE as well as a ref — the cell picker is placed against it,
   * and a ref read during render is still null on the render that mounts it, so
   * the list would not appear until the first keystroke. ⚠ A stable callback: an
   * inline one is called with null and then the element on every render.
   */
  const [editorEl, setEditorEl] = useState<HTMLInputElement | null>(null);
  const editorRef = useCallback((el: HTMLInputElement | null) => {
    inputRef.current = el;
    setEditorEl(el);
  }, []);
  /**
   * ⚠⚠ **FOCUS FELL TO `<body>` ON EVERY KEYBOARD COMMIT, and the grid went deaf.**
   * The editor is the focused element; Enter, Tab and Escape close it, React
   * removes it, and the browser leaves focus on the document — where this grid's
   * key handler does not run. So after typing a value and pressing Enter, the next
   * arrow key did NOTHING. Measured 2026-10-02 by the cell-picker probe, on a plain
   * text cell as well as a picked one: `document.activeElement` was BODY.
   *
   * ⚠ Restored in an EFFECT, after the editor is gone — never synchronously in the
   * key handler. Focusing the grid while the input still exists BLURS it, and its
   * `onBlur` commits again from a stale render's draft: a pick of "Sam Reid" would
   * be overwritten by the "sam" that was typed to find him.
   * ⚠ Only for a close the KEYBOARD (or a pick) caused — a blur commit happens
   * because focus went somewhere on purpose, and taking it back would be theft.
   */
  const refocusAfterEdit = useRef(false);
  useEffect(() => {
    if (editing || !refocusAfterEdit.current) return;
    refocusAfterEdit.current = false;
    rootRef.current?.focus({ preventScroll: true });
  }, [editing]);

  const view = useSheetStore((s) => s.view);
  const { lines, lineOfRow, rowOfLine } = model;
  const arranged = model.rows;
  const rows = useMemo(() => arranged.map((a) => a.row), [arranged]);
  // §2.2 — a hidden column is invisible to rendering AND to arrow keys, or the
  // selection walks into a column nobody can see and typing goes nowhere.
  const columns = useMemo(() => sheet.columns.filter((c) => !c.hidden), [sheet.columns]);
  const codes = useMemo(() => wbsCodes(sheet.rows), [sheet.rows]);
  /**
   * Every row that is somebody's parent — `hasChildren(sheet, id)` for the whole sheet at once.
   * ⚠ It was asked per VISIBLE row on every render, and each ask scanned every row: on a
   * 10,000-row programme that was most of a scroll frame (2026-10-02).
   */
  const parentIds = useMemo(() => new Set<string | null>(sheet.rows.map((r) => r.parentId)), [sheet.rows]);
  const rowIds = useMemo(() => sheet.rows.map((r) => r.id), [sheet.rows]);

  const virtualizer = useVirtualizer({
    // ⚠ LINES, not rows. Grouped, the two differ by the number of group headers,
    // and every pixel offset below is a line offset. Row indices stay the space
    // that selection, fill and copy work in — `lineOfRow` bridges the two.
    count: lines.length,
    getScrollElement: () => parentRef.current,
    // ⚠ Per LINE, not a constant — a §3.5 bar height above 1 grows its own row,
    // and the Gantt beside it does the same. One heights array, both panels.
    estimateSize: (i) => model.metrics.heights[i] ?? rowHeight,
    overscan: 12,
  });

  const rowIndex = rows.findIndex((r) => r.id === selection.rowId);
  const colIndex = columns.findIndex((c) => c.id === selection.columnId);
  const anchorRow = rows.findIndex((r) => r.id === (selection.anchorRowId ?? selection.rowId));
  const anchorCol = columns.findIndex(
    (c) => c.id === (selection.anchorColumnId ?? selection.columnId),
  );

  /**
   * §3.2's fill handle — the drag in progress, as a target row index.
   *
   * ⚠ Row INDEX, not row id. Mid-drag the pointer is over a position, and the
   * row under it changes as the list scrolls; resolving to an id on every mouse
   * move would make a fast drag land on whichever row happened to be there when
   * the last event fired.
   */
  const [fillTo, setFillTo] = useState<number | null>(null);
  /** The target COLUMN index when the drag went sideways. */
  const [fillToCol, setFillToCol] = useState<number | null>(null);
  // Shown on the preview so the modifier is visible while dragging (§3.2).
  const [fillAlt, setFillAlt] = useState(false);

  const isInRange = useCallback(
    (r: number, c: number) => {
      if (anchorRow < 0 || anchorCol < 0) return false;
      if (anchorRow === rowIndex && anchorCol === colIndex) return false;
      return (
        r >= Math.min(anchorRow, rowIndex) &&
        r <= Math.max(anchorRow, rowIndex) &&
        c >= Math.min(anchorCol, colIndex) &&
        c <= Math.max(anchorCol, colIndex)
      );
    },
    [anchorRow, anchorCol, rowIndex, colIndex],
  );
  /** Rows picked one at a time — `Selection.rows`. Empty for an ordinary selection. */
  const pickedRows = useMemo(() => new Set<string>((selection.rows ?? []) as string[]), [selection.rows]);

  /** The selected rectangle, in sheet order — what copy and fill operate on. */
  const rangeIds = useCallback(() => {
    const r0 = Math.min(anchorRow, rowIndex);
    const r1 = Math.max(anchorRow, rowIndex);
    const c0 = Math.min(anchorCol, colIndex);
    const c1 = Math.max(anchorCol, colIndex);
    return {
      rowIds: rows.slice(r0, r1 + 1).map((r) => r.id),
      columnIds: columns.slice(c0, c1 + 1).map((c) => c.id),
    };
  }, [anchorRow, anchorCol, rowIndex, colIndex, rows, columns]);

  const formulas = useSheetStore((s) => s.formulas);

  /**
   * §16.2's Build quantities, by `rowId|columnId`.
   *
   * ⚠ **A quantity is read from HERE and never from `row.cells`.** It is a value Sequence neither
   * authored nor can derive — there is no model in this product to recompute a wall from — so it
   * is a third kind of value with a third home (`model/quantityBinding.ts`). Reading `cells` would
   * render blank, which is what this looked like before the binding existed.
   */
  const quantityAt = useMemo(() => {
    const by = new Map<string, QuantityBinding>();
    for (const b of sheet.quantityBindings) by.set(`${b.rowId}|${b.columnId}`, b);
    return by;
  }, [sheet.quantityBindings]);

  /**
   * §16.2's quantities and §7.3's assignments, through `plan.md` D21's ONE
   * reader — `model/sheetBacked.ts`.
   *
   * ⚠⚠ **The grid is what D21 was built FOR and was the last surface still
   * bypassing it.** The seam had four consumers — the CSV, the XLSX, the plot
   * and the detail panel — while this file kept its own `${rowId}|${columnId}`
   * map, the same key construction written twice.
   *
   * ⚠⚠ **And it was a live defect, not tidiness.** `cellText` had a branch for
   * `quantity` and NONE for `resourceAssignment`, so an assignment fell through
   * to `row.cells` — where it does not live, because `commitEdit` writes it via
   * `store.assign`. Driven 2026-08-22: assign a resource and the Resources cell
   * renders BLANK while the panel, the exports and the plot all show it.
   * §7.3's FIRST named assignment surface accepted a typed resource and showed
   * nothing back.
   *
   * ⚠ The binding map above stays — it answers a different question (the
   * BINDING object, for the out-of-date flag), which the reader deliberately
   * does not: its four other consumers want text and nothing else.
   */
  const backedText = useMemo(() => sheetBackedReader(sheet, pool), [sheet, pool]);

  /**
   * §18.2.1's Grid ▸ Dates and units, resolved.
   *
   * ⚠ The whole `grid` settings object is passed rather than a rebuilt literal:
   * `DisplayFormat`'s fields are a subset of it, so a new display setting reaches
   * `formatCell` by existing rather than by being copied here as well. ⚠⚠ It is
   * also the store's own object, so this does not create a new identity on every
   * render and re-run every memo below it.
   */
  const displayFormat = useSettingsStore((s) => s.settings.grid);

  const cellText = useCallback(
    (row: Row, col: Column): string => {
      // ⚠ D21's seam FIRST, and it answers for every sheet-backed column —
      // §16.2's quantities and §7.3's assignments both. `null` means "not a
      // sheet-backed column", which is different from a sheet-backed column
      // holding nothing; the reader draws that line and the grid must not
      // redraw it. ⚠ Its own notes carry why a quantity renders blank rather
      // than "0", and why an unresolved resource reads "Unknown resource"
      // rather than emptying itself.
      const backed = backedText(row.id, col.id);
      if (backed !== null) return backed;
      if (col.type === "predecessors") {
        return formatPredecessorCell(readLinks(row.cells[col.id]), rowIds);
      }
      const raw = row.cells[col.id];
      /*
       * A formula cell shows its RESULT; the source is what you get on edit.
       *
       * ⚠⚠ `formulaSource`, not `isFormula(raw)` — §3.6's COLUMN formula lives on the column and
       * the cell is EMPTY. Asking only whether the cell holds a formula made a column formula
       * compute correctly and render blank: the engine had the number and the grid drew nothing.
       * The same function decides precedence in the evaluator, so the two cannot disagree about
       * which cells have a value to show.
       */
      const source = formulaSource(col.formula, raw);
      if ((source === "cell" || source === "column") && formulas) {
        const err = formulaError(formulas, row.id, col.id);
        if (err) return "⚠";
        return formatCell(formulaValue(formulas, row.id, col.id), col, displayFormat);
      }
      return formatCell(raw ?? null, col, displayFormat);
    },
    [rowIds, formulas, backedText, displayFormat],
  );

  /** What the editor opens with — the raw value, never the formatted one. */
  const editSeed = useCallback(
    (row: Row, col: Column): string => {
      if (col.type === "predecessors") {
        return formatPredecessorCell(readLinks(row.cells[col.id]), rowIds);
      }
      return editText(row.cells[col.id] ?? null, col);
    },
    [rowIds],
  );

  /**
   * §2.1's cell PICKERS — a dropdown's values, a symbol column's palette, the
   * people a contact column knows, §7.3's resource names. What each offers is
   * `choicesFor`, the same function `column.choices` answers an agent with.
   *
   * ⚠ A contact is known from three places (`model/contacts.ts`): you and the
   * people §14's roles are granted to, the PEOPLE in §7.1's pool, and the names
   * already in this sheet's contact columns.
   */
  const collab = useSettingsStore((s) => s.settings.collab);
  const grants = usePermissionsStore((s) => s.assignments);
  const choiceCtx = useMemo(
    () => choiceContext({ pool, grants, collab, columns: sheet.columns, rows: sheet.rows }),
    [pool, collab, grants, sheet.columns, sheet.rows],
  );
  const editRow = editing ? rows[rowIndex] : undefined;
  const editCol = editing ? columns[colIndex] : undefined;
  const picker = useMemo(() => (editCol ? choicesFor(editCol, choiceCtx) : null), [editCol, choiceCtx]);
  /** What the editor OPENED with — the picker shows everything until the draft differs from it. */
  const pickSeed = editRow && editCol ? editSeed(editRow, editCol) : "";
  const shownChoices = useMemo(
    () => (picker ? visibleChoices(picker.choices, draft, pickSeed, picker.many) : []),
    [picker, draft, pickSeed],
  );
  /** A keystroke in the editor: the draft, and where the highlight now belongs. */
  const typeDraft = useCallback(
    (next: string) => {
      setDraft(next);
      if (picker) setPick(highlightFor(visibleChoices(picker.choices, next, pickSeed, picker.many), next, pickSeed, picker));
    },
    [picker, pickSeed],
  );

  const beginEdit = useCallback(
    (seed?: string) => {
      const row = rows[rowIndex];
      const col = columns[colIndex];
      /**
       * ⚠ **Two different "derived", and a column needs to fail BOTH.**
       * `isDerivedColumn` asks whether the ENGINE owns the value (keyed on
       * `col.system`); `isDerived` asks whether the column's TYPE is one the user
       * never authors — `commentCount`, `attachmentCount`, `formula`, `autoNumber`,
       * `createdBy`/`createdAt`/`modifiedBy`/`modifiedAt` (§2.1 marks all of them
       * read-only).
       *
       * ⚠ The second check was MISSING, and `DERIVED_COLUMN_TYPES` was reachable from
       * nothing but its own unit test. A `commentCount` column therefore opened for
       * editing and accepted a value that then rendered underneath the real count —
       * the A5 shape this codebase keeps rediscovering, where a write appears to work
       * and is silently discarded by whatever recomputes.
       */
      if (!row || !col || isDerivedColumn(col) || isDerived(col.type)) return;
      // §4.8 — a summary's Duration is derived too. Typing into it would write a cell
      // the display then ignores: A5's shape, where a write appears to work.
      if (summaryDurationText(col, derived?.tasks.get(row.id)) !== null) return;
      // §2.2 — said BEFORE the editor opens, rather than letting the typing be refused afterwards.
      if (sheet.lockedRows?.includes(row.id)) {
        setCellError("This row is locked — unlock it (Edit ▸ Unlock row) to edit it.");
        return;
      }
      setDraft(seed ?? editSeed(row, col));
      const opening = editSeed(row, col);
      const text = seed ?? opening;
      // ⚠ A printable key that began the edit is TYPING, so a closed list
      // highlights its first match at once — "g" then Enter is Green.
      const offered = choicesFor(col, choiceCtx);
      setPick(offered ? highlightFor(visibleChoices(offered.choices, text, opening, offered.many), text, opening, offered) : -1);
      store.setEditing(true);
      requestAnimationFrame(() => inputRef.current?.focus());
    },
    [rows, rowIndex, columns, colIndex, editSeed, store, sheet.lockedRows, derived, choiceCtx],
  );

  /*
   * ## ⛔⛔ TYPED-BUT-UNCOMMITTED TEXT IS INVISIBLE TO `dirty`, AND THE CLOSE GUARD READS `dirty`
   *
   * The draft lives here, in local state, until `commitEdit` writes it. So somebody who types into
   * a cell and closes the window loses exactly the keystrokes they just made — the guard sees a
   * clean sheet and lets it go. Measured 2026-09-15 on macOS: `setCell` sets `dirty`, an editor
   * left open does not.
   *
   * ⚠⚠ COMPARED AGAINST THE SEED, not merely "is an editor open". Opening a cell, changing nothing
   * and pressing ✕ must NOT raise a dialog claiming unsaved changes — a false alarm on a clean
   * sheet teaches people to dismiss the one that matters.
   * ⚠ The comparison is against `editSeed`, the same text the editor OPENED with, so it survives a
   * value that formats differently from how it is stored.
   */
  useEffect(() => {
    const row = rows[rowIndex];
    const col = columns[colIndex];
    const pending = editing && !!row && !!col && draft !== editSeed(row, col);
    if (pending !== store.pendingEdit) store.setPendingEdit(pending);
  }, [editing, draft, rows, rowIndex, columns, colIndex, editSeed, store]);

  const commitEdit = useCallback(
    (move: "down" | "right" | "up" | "left" | "none", chosen?: string) => {
      const row = rows[rowIndex];
      const col = columns[colIndex];
      /**
       * `chosen` is a PICK from the cell picker, which writes in place of what was
       * typed. ⚠ A typed value on a list that accepts free entry is resolved
       * against the list first, so "sam reid" is stored as the "Sam Reid" the
       * list knows (`resolveTyped` says why).
       */
      let text = chosen ?? draft;
      const offered = col && chosen === undefined ? choicesFor(col, choiceCtx) : null;
      if (offered?.free && col && (col.type === "contact" || col.type === "dropdown")) {
        text = resolveTyped(text, offered.choices, offered.many);
      }
      if (row && col) {
        if (col.type === "resourceAssignment") {
          /**
           * §7.3's FIRST named assignment surface — "assignment via the grid
           * cell, the detail panel, or drag from a resource list onto Gantt
           * bars". The third landed earlier today; this is the first.
           *
           * ⚠ The DECISION is `assignmentFromCellText` in `model/assignment.ts`,
           * not here: `Grid.tsx` cannot be unit-tested and the harness cannot
           * drive cell editing, so logic left in this file is logic nothing can
           * check. This is the switch on its answer and nothing else.
           */
          const outcome = assignmentFromCellText(text, {
            resourcingEnabled: sheet.resourcingEnabled,
            pool,
          });
          if (outcome.kind === "error") {
            setCellError(outcome.message);
            store.setEditing(false);
            return;
          }
          setCellError(null);
          if (outcome.kind === "assign") {
            store.assign(
              row.id,
              AssignmentSchema.parse({ id: newId("assignment"), resourceId: outcome.resourceId }),
            );
          }
        } else if (col.type === "predecessors") {
          const { links, errors } = parsePredecessorCell(text, rowIds, row.id);
          setCellError(errors[0] ?? null);
          store.setCell(row.id, col.id, links.map(encodeLink));
        } else {
          // Coerce, then validate. A rejected value is reported and NOT written —
          // §2.2 rejects at commit with an inline message rather than storing
          // something the column cannot mean.
          const result = coerce(text, col);
          if (!result.ok) {
            setCellError(result.reason);
            store.setEditing(false);
            return;
          }
          const others = sheet.rows.filter((r) => r.id !== row.id).map((r) => r.cells[col.id] ?? null);
          const invalid = validate(result.value, col, { others });
          if (invalid) {
            setCellError(invalid);
            store.setEditing(false);
            return;
          }
          setCellError(null);
          store.setCell(row.id, col.id, result.value);
        }
      }
      store.setEditing(false);
      const dr = move === "down" ? 1 : move === "up" ? -1 : 0;
      const dc = move === "right" ? 1 : move === "left" ? -1 : 0;
      const r = rows[Math.min(rows.length - 1, Math.max(0, rowIndex + dr))];
      const c = columns[Math.min(columns.length - 1, Math.max(0, colIndex + dc))];
      if (r && c) store.select(r.id, c.id);
    },
    [rows, rowIndex, columns, colIndex, draft, rowIds, store, sheet.rows, choiceCtx],
  );

  /**
   * The bottom-right corner of the selection — where the handle sits.
   *
   * ⚠ Bottom-RIGHT specifically, and only one cell carries it. A handle on every
   * selected cell is four handles on a 2×2 range, and the user has to guess
   * which one continues the series.
   */
  const isFillOrigin = useCallback(
    (r: number, c: number) => {
      if (editing || fillTo !== null) return false;
      if (anchorRow < 0 || anchorCol < 0) return false;
      return r === Math.max(anchorRow, rowIndex) && c === Math.max(anchorCol, colIndex);
    },
    [editing, fillTo, anchorRow, anchorCol, rowIndex, colIndex],
  );

  /** Cells the current drag would write, for the dashed preview. */
  const isFillTarget = useCallback(
    (r: number, c: number) => {
      if (fillTo === null) return false;
      // The preview follows whichever axis the drag chose, so what is outlined
      // is exactly what mouseup will write.
      const rowLo = Math.min(Math.min(anchorRow, rowIndex), fillTo);
      const rowHi = Math.max(Math.max(anchorRow, rowIndex), fillTo);
      const colLo = Math.min(Math.min(anchorCol, colIndex), fillToCol ?? colIndex);
      const colHi = Math.max(Math.max(anchorCol, colIndex), fillToCol ?? colIndex);
      return r >= rowLo && r <= rowHi && c >= colLo && c <= colHi;
    },
    [fillTo, fillToCol, anchorRow, rowIndex, anchorCol, colIndex],
  );

  /**
   * §3.2 — "double-clicking the handle fills down to the extent of the adjacent
   * column".
   */
  const fillToNeighbourExtent = useCallback(() => {
    const from = Math.max(anchorRow, rowIndex);
    const c0 = Math.min(anchorCol, colIndex);
    const c1 = Math.max(anchorCol, colIndex);
    const valuesOf = (ci: number) =>
      columns[ci] ? rows.map((r) => r.cells[columns[ci].id] ?? null) : [];
    const n = fillDownExtent({ left: valuesOf(c0 - 1), right: valuesOf(c1 + 1) }, from);
    if (n <= 0) return;
    const targets = rows.slice(from + 1, from + 1 + n).map((r) => r.id);
    const { rowIds, columnIds } = rangeIds();
    store.fillSeries(columnIds, rowIds, targets, false);
  }, [anchorRow, rowIndex, anchorCol, colIndex, columns, rows, rangeIds, store]);

  /**
   * Start a fill drag.
   *
   * ⚠ **The listeners are attached HERE, not in an effect keyed on state.** The
   * effect version raced: `mousedown` sets state, React re-renders, and only
   * then does the effect subscribe — so any drag that finished inside that gap
   * was dropped entirely. A human drag is slow enough to hide it; a synthetic
   * one is not, and neither is a very fast flick.
   *
   * The live target lives in a ref because these closures outlive the render
   * that created them — reading `fillTo` from state here would always see the
   * value it had when the drag began.
   */
  /** Left edge of each column, for mapping a pointer x back to a column. */
  const columnLefts = useMemo(() => {
    const out: number[] = [];
    let acc = GUTTER_WIDTH;
    for (const c of columns) {
      out.push(acc);
      acc += c.width ?? 120;
    }
    return out;
  }, [columns]);

  const headerRef = useRef<HTMLDivElement | null>(null);
  /**
   * §2.2's drag-to-reorder. The index the dragged column would be inserted at,
   * or null when no reorder is in progress.
   */
  const [dragCol, setDragCol] = useState<{ from: number; to: number } | null>(null);
  const dragColRef = useRef<{ from: number; to: number } | null>(null);

  /**
   * Begin a header drag.
   *
   * ⚠ **A click must still sort.** Sorting is a click and reordering is a drag
   * on the same element, so nothing happens until the pointer has moved past a
   * threshold — and once it has, the click that follows `mouseup` is swallowed.
   * Without that, every reorder would also re-sort the sheet by the column that
   * was moved, which is a destructive-looking surprise.
   *
   * Listeners attach here rather than in an effect, for the reason recorded on
   * the fill drag: an effect subscribes a render too late and drops fast drags.
   */
  const beginColumnDrag = useCallback(
    (from: number, startX: number) => {
      const el = headerRef.current;
      if (!el) return;
      let moved = false;

      const targetAt = (clientX: number) => {
        const box = el.getBoundingClientRect();
        const x = clientX - box.left + el.scrollLeft;
        // Insert BEFORE the column whose midpoint the pointer has not passed —
        // the same rule every list reorder uses, and the reason the indicator
        // sits on a boundary rather than over a column.
        for (let i = 0; i < columns.length; i++) {
          const left = columnLefts[i];
          const width = columns[i].width ?? 120;
          if (x < left + width / 2) return i;
        }
        return columns.length - 1;
      };

      const move = (e: MouseEvent) => {
        if (!moved && Math.abs(e.clientX - startX) < 4) return;
        moved = true;
        const to = targetAt(e.clientX);
        dragColRef.current = { from, to };
        setDragCol({ from, to });
      };

      const up = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
        const drag = dragColRef.current;
        dragColRef.current = null;
        setDragCol(null);
        if (!moved || !drag) return;
        // Swallow the click that follows, or the drop also toggles the sort.
        window.addEventListener("click", (e) => e.stopPropagation(), {
          capture: true,
          once: true,
        });
        if (drag.to !== drag.from) store.moveColumn(columns[from].id, drag.to);
      };

      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    },
    [columns, columnLefts, store],
  );

  /**
   * §3.3's drag-to-reorder — whether a grip is offered at all.
   *
   * ⚠ A sorted or grouped view shows an order the sheet does not hold, so there is
   * nothing coherent for a drop to mean. `rowDrag.ts` carries the full argument;
   * here it decides whether the grip renders, because a grip that refuses on
   * mouse-up is worse than one that was never drawn.
   */
  const reorderable = canReorderRows(view);

  /** The live drag: which row, and where it would land. `null` when none. */
  const [rowDrag, setRowDrag] = useState<{ rowId: RowId; drop: RowDrop | null } | null>(null);
  const rowDragRef = useRef<{ rowId: RowId; drop: RowDrop | null } | null>(null);

  /**
   * Which rows are being carried — the dragged row AND its subtree.
   *
   * ⚠⚠ **This exists because a drag with no feedback reads as a broken control.**
   * The row does not follow the pointer (it is a virtualized list; nothing reflows
   * mid-drag), so with only a 2px line to go on, a person drags a grip, sees the row
   * sit perfectly still, and concludes the grip does not work. Dimming what is being
   * carried is the cheapest honest answer: it says "I have got this row, and its
   * children, and they are going where the line is."
   *
   * ⚠ The SUBTREE, not the row, because that is what actually moves (§3.3) — seeing
   * a phase's children dim with it is the only warning before the drop that the whole
   * phase is coming along.
   */
  const draggingIds = useMemo(() => {
    if (!rowDrag) return null;
    return new Set<RowId>([
      rowDrag.rowId,
      ...descendantsOf(sheet.rows, rowDrag.rowId).map((r) => r.id),
    ]);
  }, [rowDrag, sheet.rows]);

  /**
   * Begin a row drag from the gutter grip.
   *
   * ⚠ **A movement threshold, and the same 4px the column header uses.** §3.3 gives
   * the gutter a second meaning — "multi-select by ... dragging the row gutter" — so
   * press-and-release on a grip must stay available to selection. Reusing the
   * column's threshold rather than inventing a number keeps the two gestures feeling
   * like one product.
   *
   * ⚠ **Listeners attach HERE, not in an effect keyed on state**, for the reason
   * recorded on the fill drag and the column drag both: an effect subscribes a render
   * too late, and any drag that finished inside that gap is dropped entirely. A human
   * drag is slow enough to hide it; a synthetic one is not.
   */
  const beginRowDrag = useCallback(
    (rowId: RowId, startY: number) => {
      const el = parentRef.current;
      if (!el || !reorderable) return;
      let moved = false;

      const boundaryAt = (clientY: number) => {
        const box = el.getBoundingClientRect();
        const y = clientY - box.top + el.scrollTop;
        // ⚠ Through the LINE metrics, never `y / rowHeight`: a §3.5 rule can grow a
        // row taller than its neighbours, and dividing by a constant then resolves
        // the drop to the wrong row by one more per tall row crossed.
        const line = lineAt(model.metrics, y);
        // ⚠ The midpoint tie breaks in the DIRECTION OF TRAVEL — see `boundaryFor`.
        // Without that, a one-row drag downwards lands exactly on a midpoint and
        // resolves to the slot the row already occupies, so nothing happens.
        return boundaryFor({
          y,
          top: model.metrics.offsets[line] ?? 0,
          height: model.metrics.heights[line] ?? rowHeight,
          rowIndex: rowOfLine[line] ?? line,
          draggingDown: clientY > startY,
        });
      };

      const move = (e: MouseEvent) => {
        if (!moved && Math.abs(e.clientY - startY) < 4) return;
        moved = true;
        const drop = rowDropAt(arranged, boundaryAt(e.clientY), rowId, sheet.rows);
        const next = { rowId, drop };
        rowDragRef.current = next;
        setRowDrag(next);
      };

      const up = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
        const drag = rowDragRef.current;
        rowDragRef.current = null;
        setRowDrag(null);
        if (!moved || !drag?.drop) return;
        // Swallow the click that follows, or the drop also re-selects — the same
        // swallow the column header needs so a reorder does not also sort.
        window.addEventListener("click", (e) => e.stopPropagation(), { capture: true, once: true });
        // ⚠ Through the CONDUCTOR, not `store.moveRowTo` directly. Invariant 9 wants
        // one action behind every path to a capability; dispatching the store method
        // here would leave the grip and the agent surface running different code for
        // the same edit, which is how the two drift.
        void conductor.dispatch("row.move", {
          rowId: drag.rowId,
          ...moveActionParams(drag.drop.target),
        });
      };

      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    },
    [reorderable, model.metrics, rowOfLine, rowHeight, arranged, sheet.rows],
  );

  /**
   * ⚠ **The grabbing cursor is set on the BODY, not on the grip.** Once the button is
   * down the pointer spends the whole drag over other rows, so a cursor set on the
   * grip alone reverts the instant the drag starts — precisely when the feedback is
   * needed. Cleared in an effect keyed on the drag so an interrupted drag (a thrown
   * handler, an unmount mid-gesture) cannot leave the whole app stuck on `grabbing`.
   */
  useEffect(() => {
    if (!rowDrag) return;
    const previous = document.body.style.cursor;
    document.body.style.cursor = "grabbing";
    return () => {
      document.body.style.cursor = previous;
    };
  }, [rowDrag]);

  /**
   * §2.2 — "Freeze applies to a count of leading columns; the frozen block is
   * always visible in Grid and Gantt."
   *
   * `position: sticky` against the body scroller, so the frozen block simply
   * stops moving at the left edge. ⚠ A frozen cell needs an opaque background:
   * without one the scrolling columns show straight through it, which looks like
   * a rendering fault rather than a frozen column.
   */
  const frozenCount = Math.min(view.frozenColumnCount, Math.max(0, columns.length - 1));
  const stickyStyle = useCallback(
    (ci: number, background: string): React.CSSProperties => stickyStyleFor(ci, background, frozenCount, columnLefts),
    [frozenCount, columnLefts],
  );

  const fillToRef = useRef<number | null>(null);
  const fillToColRef = useRef<number | null>(null);
  const beginFill = useCallback(
    (startIndex: number, startCol: number, altKey: boolean) => {
      const el = parentRef.current;
      if (!el) return;
      fillToRef.current = startIndex;
      fillToColRef.current = startCol;
      let alt = altKey;
      setFillTo(startIndex);
      setFillToCol(startCol);
      setFillAlt(alt);

      const columnAt = (x: number) => {
        let i = 0;
        while (i + 1 < columnLefts.length && columnLefts[i + 1] <= x) i++;
        return i;
      };

      const move = (e: MouseEvent) => {
        const box = el.getBoundingClientRect();
        // Clamped into the sheet: dragging past the last row or column fills to
        // the last one rather than quietly doing nothing.
        const y = e.clientY - box.top + el.scrollTop;
        const x = e.clientX - box.left + el.scrollLeft;
        // ⚠ `y / rowHeight` is a LINE index — pixels map to lines, and a group
        // header occupies one. Feeding it straight in as a row index is correct
        // by accident ungrouped (they are equal) and wrong the moment a header
        // exists: the drag resolves to a row one further on per header crossed,
        // and the dashed preview outlines cells the fill will not write.
        const lineTarget = lineAt(model.metrics, y);
        const rowTarget = Math.max(0, Math.min(rows.length - 1, rowOfLine[lineTarget] ?? lineTarget));
        const colTarget = Math.max(0, Math.min(columns.length - 1, columnAt(x)));

        // ⚠ **One axis at a time, chosen by which moved further.** The spreadsheets'
        // behaviour, and the reason is that a fill is a 1-D operation: a drag
        // that went four rows down and one column across almost certainly meant
        // the rows, and filling both would overwrite a column the user never
        // looked at.
        const dRow = Math.abs(rowTarget - startIndex);
        const dCol = Math.abs(colTarget - startCol);
        if (dCol > dRow) {
          fillToRef.current = startIndex;
          fillToColRef.current = colTarget;
          setFillTo(startIndex);
          setFillToCol(colTarget);
        } else {
          fillToRef.current = rowTarget;
          fillToColRef.current = startCol;
          setFillTo(rowTarget);
          setFillToCol(startCol);
        }
        // §3.2 — Alt is read live, so reaching for it mid-drag switches to
        // calendar days without starting the drag again.
        alt = e.altKey;
        setFillAlt(alt);
      };

      const up = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
        const toRow = fillToRef.current;
        const toCol = fillToColRef.current;
        fillToRef.current = null;
        fillToColRef.current = null;
        setFillTo(null);
        setFillToCol(null);
        const { rowIds: sourceRows, columnIds: sourceCols } = rangeIds();

        if (toCol !== null && toCol !== startCol) {
          const step = toCol > startCol ? 1 : -1;
          const targets: ColumnId[] = [];
          for (let i = startCol + step; step > 0 ? i <= toCol : i >= toCol; i += step) {
            const c = columns[i];
            if (c) targets.push(c.id);
          }
          store.fillSeriesAcross(
            sourceRows,
            step > 0 ? sourceCols : [...sourceCols].reverse(),
            targets,
            alt,
          );
          return;
        }

        const from = rowIndex;
        if (toRow === null || toRow === from) return;
        const step = toRow > from ? 1 : -1;
        const targets: RowId[] = [];
        for (let i = from + step; step > 0 ? i <= toRow : i >= toRow; i += step) {
          const r = rows[i];
          if (r) targets.push(r.id);
        }
        // Reversed when dragging up, so the series continues away from the
        // selection in the direction the user actually dragged.
        store.fillSeries(sourceCols, step > 0 ? sourceRows : [...sourceRows].reverse(), targets, alt);
      };

      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    },
    [rows, lines, rowOfLine, rowIndex, columns, columnLefts, rangeIds, store],
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const row = rows[rowIndex];
      const col = columns[colIndex];
      const mod = e.metaKey || e.ctrlKey;

      if (editing) {
        /**
         * ⚠⚠ **`keymap.md` line 107 specifies `Alt`+`Enter` as "newline within a
         * cell", and this branch reads only `e.shiftKey` — so Alt+Enter COMMITS.**
         * A modifier silently ignored, doing the wrong thing while reporting
         * success: the same class as `Ctrl`/`Cmd`+arrow, found by the same sweep
         * on 2026-08-22.
         *
         * ⚠ Recorded rather than built, by ruling: **the cell editor is an
         * `<input>` and cannot hold a newline.** Supporting it means a
         * `<textarea>` (or contenteditable) for text columns, which changes row
         * height, commit, paste and the fill handle — a FEATURE, not a binding.
         * `UNWIRED` carries the entry.
         */
        /**
         * §2.1's cell picker, from the keyboard. ⚠ Up and Down walk the list —
         * keys a one-line input has no use for, so nothing is taken from typing.
         * Enter and Tab write the HIGHLIGHTED choice when there is one and commit
         * exactly as they always have; with nothing highlighted they commit what
         * was typed, which is how a new contact is entered.
         */
        if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !mod && !e.altKey && shownChoices.length > 0) {
          e.preventDefault();
          setPick((i) => stepHighlight(i, e.key === "ArrowDown" ? 1 : -1, shownChoices.length));
          return;
        }
        const chosen =
          picker && pick >= 0 && shownChoices[pick] ? withChoice(draft, shownChoices[pick].value, picker.many) : undefined;
        if (e.key === "Enter") {
          e.preventDefault();
          refocusAfterEdit.current = true;
          commitEdit(e.shiftKey ? "up" : "down", chosen);
        } else if (e.key === "Tab") {
          e.preventDefault();
          refocusAfterEdit.current = true;
          commitEdit(e.shiftKey ? "left" : "right", chosen);
        } else if (e.key === "Escape") {
          e.preventDefault();
          refocusAfterEdit.current = true;
          store.setEditing(false);
        }
        return;
      }

      // --- keymap.md, via the registry (ROADMAP 2.9) ---
      //
      // ⚠ This used to be twenty hardcoded `if (mod && e.key === …)` branches,
      // which is what made `keymap.md` say of itself "this file is a
      // specification and nothing more". Bindings are data now (invariant 5);
      // what stays here is the HANDLER for each command, which is code by
      // nature. A chord the registry does not recognise falls through to
      // navigation and then to the cell, exactly as before.
      // ⚠ `bindingFor`, not `commandFor` — the binding's ARGUMENTS are half of
      // what some chords mean, and a handler reading only the name would run
      // `row.insert`'s default and insert below on the chord for above.
      // ⚠ `desktop` gates the chords §Reserved says belong to the browser.
      const binding = bindingFor(e, { app: true, grid: true, editing: false, desktop: isDesktopSurface() });
      const run = binding ? COMMANDS[binding.command] : undefined;
      /*
       * ⚠⚠ PASTE ON THE WEB IS THE BROWSER'S, NOT OURS (WEB_PARITY.md #25). `grid.paste` reads the
       * clipboard through `navigator.clipboard.readText`, which a browser may refuse — and a refusal
       * was SILENT: Ctrl+V did nothing and said nothing. The browser's own `paste` event carries the
       * text with no permission at all, but only if this keydown is left alone, so the web lets it
       * through and `onPaste` below does the work. The desktop keeps `readText`, which it is granted.
       */
      if (binding?.command === "grid.paste" && !isDesktopSurface()) return;
      if (run) {
        e.preventDefault();
        run({
          store,
          row,
          col,
          rows,
          rowIndex,
          columns,
          colIndex,
          rangeIds,
          collapsed,
          setCollapsed,
          sheet,
          args: binding?.args,
        });
        return;
      }

      /**
       * §3.1's "Move selection" and everything that lands somewhere absolute.
       *
       * ⚠ Shift extends the rectangle; without it the anchor resets (§3.1).
       * Every navigation key routes through here so that rule is written once —
       * `Home`, `End`, `PgUp`/`PgDn` and the edge jumps all extend under Shift
       * for free, and none of them can forget to.
       */
      const goTo = (ri: number, ci: number) => {
        e.preventDefault();
        const r = rows[Math.min(rows.length - 1, Math.max(0, ri))];
        const c = columns[Math.min(columns.length - 1, Math.max(0, ci))];
        if (!r || !c) return;
        if (e.shiftKey) store.extendSelection(r.id, c.id);
        else store.select(r.id, c.id);
      };
      const move = (dr: number, dc: number) => goTo(rowIndex + dr, colIndex + dc);

      /**
       * §3.1's "Jump to edge of data" — the decision is `navigate.ts`, not here.
       *
       * ⚠⚠ **`mod` was SILENTLY IGNORED until 2026-08-22.** `Ctrl`/`Cmd`+arrow
       * fell through to the plain arrow case and moved ONE cell, so the key
       * reported success while doing the wrong thing — worse than a dead key,
       * which at least admits it is not built.
       *
       * ⚠ "Filled" is asked of `cellText`, the DISPLAYED text: a quantity, an
       * assignment and a derived date all live outside `row.cells` (D21), so
       * asking the store directly would read a populated programme as empty.
       */
      const edge = (dr: -1 | 1, dc: -1 | 1 | 0) => {
        if (dc === 0) {
          const col = columns[colIndex];
          return goTo(edgeIndex(rowIndex, dr, rows.length - 1, (i) => cellText(rows[i], col).trim() !== ""), colIndex);
        }
        const row = rows[rowIndex];
        return goTo(rowIndex, edgeIndex(colIndex, dc, columns.length - 1, (i) => cellText(row, columns[i]).trim() !== ""));
      };
      switch (e.key) {
        // ⚠ `mod` chooses the edge jump; Shift is read inside `goTo`, so
        // Mod+Shift+arrow extends to the edge without a fourth branch.
        case "ArrowDown":
          return mod ? edge(1, 0) : move(1, 0);
        case "ArrowUp":
          return mod ? edge(-1, 0) : move(-1, 0);
        case "ArrowRight":
          return mod ? edge(1, 1) : move(0, 1);
        case "ArrowLeft":
          return mod ? edge(1, -1) : move(0, -1);
        /**
         * §3.1's row and sheet ends. ⚠ `keymap.md` gives Home/End as the ROW's
         * first and last cell, and Ctrl/Cmd+Home/End as the SHEET's — the
         * spreadsheet grammar §0.1 puts in Tier 1, "inherit, do not redesign".
         */
        case "Home":
          return mod ? goTo(0, 0) : goTo(rowIndex, 0);
        case "End":
          return mod ? goTo(rows.length - 1, columns.length - 1) : goTo(rowIndex, columns.length - 1);
        /**
         * ⚠⚠ **Guarded on `!mod`, and I learned this the hard way an HOUR after
         * fixing the same class.** `keymap.md` line 181 gives
         * `Ctrl`/`Cmd`+`PgDn`/`PgUp` as "next / previous saved view", which is
         * `UNWIRED` — so it must do NOTHING. Without the guard it fell through
         * here and paged the grid instead: a modifier silently ignored, doing
         * the wrong thing while reporting success, introduced by the commit that
         * removed four of them.
         *
         * ⚠ Falling through to nothing is the honest behaviour for a chord the
         * product does not implement. A dead key admits it is not built.
         */
        case "PageUp":
          if (mod) break;
          return goTo(rowIndex - pageRows(parentRef.current?.clientHeight ?? 0, rowHeight), colIndex);
        case "PageDown":
          if (mod) break;
          return goTo(rowIndex + pageRows(parentRef.current?.clientHeight ?? 0, rowHeight), colIndex);
        /**
         * §3.1's *"Select row / column"* and `keymap.md`'s checkbox toggle —
         * three different verbs on one key, which is why they are read here in
         * one place rather than as three cases that could disagree.
         *
         * ⚠⚠ **Plain `Space` falls THROUGH on any other column**, because §3.1
         * says a bare printable key begins editing and becomes the cell's first
         * character — and a space is printable. Swallowing it everywhere would
         * break the most-exercised behaviour in a spreadsheet to serve a
         * checkbox.
         */
        case " ": {
          if (e.shiftKey && !mod) {
            e.preventDefault();
            store.select(row.id, columns[0].id);
            store.extendSelection(row.id, columns[columns.length - 1].id);
            return;
          }
          if (mod && !e.shiftKey) {
            e.preventDefault();
            store.select(rows[0].id, col.id);
            store.extendSelection(rows[rows.length - 1].id, col.id);
            return;
          }
          if (!mod && !e.shiftKey && col?.type === "checkbox" && !isDerivedColumn(col)) {
            e.preventDefault();
            // ⚠ `true`/`false`, not "✓": `formatCell` renders the tick and
            // `coerce` parses the text, but the STORED value is a boolean —
            // writing the glyph would put a string where every reader expects one.
            store.setCell(row.id, col.id, row.cells[col.id] === true ? false : true);
            return;
          }
          break;
        }
        case "Tab": {
          // ⚠ At the row's edge the key goes THROUGH and focus leaves the grid — `tabStep`.
          const step = tabStep(colIndex, columns.length, e.shiftKey);
          if (step === null || !row) return;
          e.preventDefault();
          return store.select(row.id, columns[colIndex + step].id);
        }
        case "Enter":
          // The online spreadsheets, not the desktop ones: Enter OPENS the editor on a selected cell.
          // F2 needs `fn` on a default Mac keyboard, and a binding most Mac users
          // cannot press is not a binding (keymap.md).
          e.preventDefault();
          return beginEdit();
        case "F2":
          e.preventDefault();
          return beginEdit();
        case "Delete":
        case "Backspace":
          // Clears CONTENTS. Never deletes a row — that is Ctrl+-, which names
          // what it is about to remove.
          e.preventDefault();
          if (row && col && !isDerivedColumn(col)) store.setCell(row.id, col.id, "");
          return;
        /**
         * §3.1's *"Clear selection"* — `keymap.md` line 95, `Esc` when not
         * editing. Until 2026-08-22 this case was a SILENT no-op that swallowed
         * the key.
         *
         * ⚠⚠ **RULED: "clear selection" means COLLAPSE THE RECTANGLE to
         * the current cell, not select nothing.** §3.1 frames a selection as a
         * rectangle — *"Shift extends the rectangle; without it the anchor
         * resets"* — so dropping the extension IS clearing it, something stays
         * selected, and no new state is entered.
         *
         * ⚠⚠ **The literal reading was priced and REJECTED, and the difference
         * was the whole cost.** `select(null, null)` is typed for it and
         * **nothing in the product calls it**, so `edge()` and the other 60
         * users of `rowIndex` would index `rows[-1]` on the next keypress. The
         * ruling turned a hardening job into one line.
         *
         * ⚠ `select` already sets `anchorRowId`/`anchorColumnId` to the cell it
         * is given, so collapsing is what it DOES — no new store method.
         *
         * ⚠ `keymap.md` line 55 gives the full ladder ("cancel the edit, then
         * close the panel, then clear the selection") and the middle rung is not
         * this file's: panels close from their own handlers, and this case is
         * only reached when the grid is focused and not editing.
         */
        case "Escape":
          // ⚠ Guarded: with no rows there is nothing to collapse to, and
          // `rows[-1]` is how the literal reading would have thrown.
          if (row && col) {
            e.preventDefault();
            store.select(row.id, col.id);
          }
          return;
      }

      // A bare printable key starts editing and becomes the first character.
      if (e.key.length === 1 && !mod && !e.altKey) {
        e.preventDefault();
        beginEdit(e.key);
      }
    },
    [rows, rowIndex, sheet, colIndex, editing, collapsed, store, beginEdit, commitEdit, picker, pick, shownChoices, draft],
  );

  useEffect(() => {
    // ⚠ The LINE the row is drawn on. Scrolling to the row index would land a
    // group header short of the selection, by one line per group above it.
    if (rowIndex >= 0) virtualizer.scrollToIndex(lineOfRow[rowIndex] ?? rowIndex, { align: "auto" });
  }, [rowIndex, lineOfRow, virtualizer]);

  /**
   * ⚠ **Re-measure when the row height changes (§6.2).**
   *
   * `estimateSize` is read when the virtualizer MEASURES, not on every render,
   * and the measurements are cached. Changing `view.rowHeight` therefore left
   * every `v.start` at the old pitch while each row div was drawn at the new
   * height — so the grid kept ~26px rows while the Gantt resized to 46, and the
   * two panels came apart exactly as far as you scrolled.
   *
   * Found by looking at the screen. It cannot be caught structurally: both
   * panels DO read `view.rowHeight`, which is all the source can show. The grid
   * simply was not applying it.
   */
  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, model.metrics, virtualizer]);

  // ⚠ Plus the "+" after the last header: the header scrolls with the body, so the body has to be
  // wide enough to bring the button into view at the far right.
  const totalWidth = columns.reduce((n, c) => n + (c.width ?? 120), GUTTER_WIDTH) + ADD_COLUMN_WIDTH;

  /**
   * The handlers `GridRow` calls, refreshed after every commit and read at EVENT time — see
   * `GridRowHandlers`. ⚠ A layout effect, so no event can arrive between a commit and the refresh.
   */
  const rowHandlers = useRef<GridRowHandlers | null>(null);
  useLayoutEffect(() => {
    rowHandlers.current = {
      // ⚠ Right-click SELECTS the row first — see the note where `GridRow` wires it.
      rowContextMenu: (e, rowId) => {
        e.preventDefault();
        // ⚠ Except inside a multi-selection, which it KEEPS (2026-10-07): the menu then offers the
        // selection's link verbs. Every other item still names `rowMenu.rowId`, the row clicked.
        const order = rows.map((r) => r.id as string);
        if (!menuKeepsSelection(useSheetStore.getState().selection, rowId, order)) {
          store.select(rowId, selection.columnId ?? sheet.columns[0]?.id ?? null);
        }
        setRowMenu({ x: e.clientX, y: e.clientY, rowId });
      },
      gripMouseDown: (e, rowId) => {
        /**
         * ⚠ **`preventDefault` is what stops the drag from
         * SELECTING TEXT across the whole page**, and it was found
         * by looking rather than by testing: mid-drag every label
         * from the grid down through the detail panel came up
         * highlighted, because a held button dragging over text is
         * a native selection gesture and nothing had said
         * otherwise. The row's own selection is unaffected — that
         * is `store.select` below, called explicitly rather than
         * relied on as a side effect of the default action.
         */
        e.preventDefault();
        e.stopPropagation();
        store.select(rowId, columns[0].id);
        beginRowDrag(rowId, e.clientY);
      },
      cellMouseDown: (e, rowId, columnId) => {
        // Selecting is not enough — the ROOT has to take focus or
        // the next keystroke goes nowhere. Click-then-type is the
        // most-exercised interaction in the product.
        // Ctrl/Cmd-click adds the row to the selection, or takes it out — the timeline's bar click
        // does the same, and both write the one selection (`store/rowSelection.ts`).
        // ⚠ A RIGHT press inside a multi-selection keeps it, for the row menu's selection verbs
        // (2026-10-07) — `rowContextMenu` decides; this press must not collapse it first.
        if (e.button === 2 && menuKeepsSelection(useSheetStore.getState().selection, rowId, rows.map((r) => r.id as string))) {
          rootRef.current?.focus();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
          const live = useSheetStore.getState();
          live.setSelection(toggleRow(live.selection, rowId, columnId, rows.map((r) => r.id as string)));
        } else if (e.shiftKey) store.extendSelection(rowId, columnId);
        else store.select(rowId, columnId);
        rootRef.current?.focus();
        /**
         * Copy formatting is armed: this click APPLIES it (2026-10-07) — to the clicked row, or
         * with Shift to every row the range now spans. The click still selects, as it always does.
         */
        if (e.button === 0 && painterArmed()) {
          const order = rows.map((r) => r.id as string);
          void paintRows(e.shiftKey ? selectedRowIds(useSheetStore.getState().selection, order) : [rowId as string]);
        }
      },
      cellDoubleClick: () => beginEdit(),
      toggleCollapsed: (e, rowId) => {
        e.stopPropagation();
        const next = new Set(collapsed);
        next.has(rowId) ? next.delete(rowId) : next.add(rowId);
        setCollapsed(next);
      },
      fillMouseDown: (e, ri, ci) => {
        // Stop the cell's own handler, or the mousedown
        // moves the selection to this cell first and the
        // range being filled from is lost.
        e.stopPropagation();
        e.preventDefault();
        // ⚠ §3.2's double-click is detected by CLICK
        // COUNT, not an `onDoubleClick` handler. The
        // `preventDefault` above — needed to stop the
        // drag selecting text — also suppresses the
        // browser's `dblclick`, so the handler simply
        // never ran and the feature looked unbuilt.
        if (e.detail === 2) {
          fillToNeighbourExtent();
          return;
        }
        beginFill(ri, ci, e.altKey);
      },
    };
  });

  /** The open cell editor, drawn into its row by `GridRow` (which always re-renders a row carrying one). */
  const renderEditor = (col: Column) => (
    /**
     * §2.1's dropdown picker.
     *
     * ⚠⚠ **A `dropdown` cell was a text box that accepted
     * anything, and no system dropdown carried its values** —
     * so setting a constraint meant typing
     * `startNoEarlierThan` with the vocabulary written down
     * nowhere a user could reach. The 2026-08-14 menu audit
     * found that and it stayed true until 2026-08-20.
     *
     * ⚠ A list on the SAME input, not a `<select>`. Every
     * keyboard path in this grid — the bare printable key that
     * begins an edit and becomes the first character, Escape,
     * Enter, the blur commit — runs against this input, and
     * swapping the element would have rewritten all of it to
     * add a list. The list SUGGESTS; `restrictToListValues` is
     * what refuses, and it now has values to refuse against.
     *
     * ⚠ **2026-10-02: the list is `CellPicker`, no longer a
     * `<datalist>`**, and it serves the symbol palette and the
     * contact list as well — its header says why a datalist
     * could not. The input is still the editor; the combobox
     * roles tell a screen reader the list is there and which
     * choice the arrows are on.
     */
    <>
      <input
        ref={editorRef}
        role={picker ? "combobox" : undefined}
        aria-label={`Edit ${col.name}`}
        aria-autocomplete={picker ? "list" : undefined}
        aria-expanded={picker ? shownChoices.length > 0 : undefined}
        aria-controls={picker ? `pick-${col.id}` : undefined}
        aria-activedescendant={picker && pick >= 0 ? choiceDomId(`pick-${col.id}`, pick) : undefined}
        value={draft}
        onChange={(e) => typeDraft(e.target.value)}
        onBlur={() => commitEdit("none")}
        style={{
          width: "100%",
          border: 0,
          outline: "none",
          background: "transparent",
          color: "var(--text)",
          font: "inherit",
        }}
      />
      {picker && (
        <CellPicker
          anchor={editorEl}
          listId={`pick-${col.id}`}
          label={`Choices for ${col.name}`}
          shown={shownChoices}
          highlight={pick}
          onHighlight={setPick}
          onPick={(value) => {
            refocusAfterEdit.current = true;
            commitEdit("none", withChoice(draft, value, picker.many));
          }}
        />
      )}
    </>
  );

  return (
    <div
      ref={rootRef}
      className="grid-root"
      tabIndex={0}
      /**
       * ⚠⚠ **THE PRIMARY SURFACE HAD NO ACCESSIBLE NAME AT ALL**, and it was
       * found by reading the accessibility tree while checking the TIMELINE's:
       * the Gantt announced itself and the grid beside it was an unnamed
       * `generic`. A focusable pane a screen reader cannot name is a pane its
       * user cannot tell they have arrived in.
       *
       * ⚠ "Grid" is the product's own word for it — `keymap.md` §Grid
       * navigation, the View menu — not a new coinage.
       *
       * ⚠⚠ **DELIBERATELY NO `role="grid"`.** That role PROMISES `row` and
       * `gridcell` descendants and `aria-rowindex`/`aria-colindex` to go with
       * them, and this tree has none: declaring it would tell assistive
       * technology to navigate a structure that is not there, which is worse
       * than the generic container it currently is. Unlike the Gantt, the cells
       * here are real DOM text and CAN be read — what is missing is the
       * relationship between them, and that is a larger change than a label.
       */
      aria-label="Grid"
      /**
       * ⚠⚠ **`role="grid"` ARRIVED WITH ITS DESCENDANTS, NOT BEFORE THEM.** An
       * earlier commit deliberately REFUSED this role while the tree had no
       * `row` or `gridcell` beneath it — a grid role over a flat container tells
       * assistive technology to navigate a structure that is not there, which is
       * worse than the unnamed generic it replaced. The rows and cells below now
       * carry their halves, so the promise is kept.
       *
       * ⚠⚠ **THE COUNTS ARE THE WHOLE POINT UNDER VIRTUALISATION.** Only the
       * visible rows are in the DOM, so without `aria-rowcount` a reader is told
       * a 400-row programme has eleven rows — confidently, and wrongly. The count
       * is `lines`, not `rows`: group headers occupy row positions too, and
       * `aria-rowindex` below is a LINE index for the same reason.
       *
       * ⚠ `+ 1` on both: the header row is row 1, and the WBS lane is column 1.
       */
      role="grid"
      aria-rowcount={lines.length + 1}
      aria-colcount={columns.length + 1}
      /**
       * ⚠ Only a cell that is ON THE PAGE (2026-10-06, the accessibility pass). A selected row
       * hidden by a filter, collapsed under its summary, or scrolled out of the virtual window has
       * no element, and pointing at a missing id is an invalid value (axe: critical) — a reader is
       * sent to nothing. Unset, the reader announces the grid itself until a cell is shown again.
       */
      aria-activedescendant={
        selection.rowId &&
        selection.columnId &&
        columns.some((c) => c.id === selection.columnId) &&
        virtualizer.getVirtualItems().some((v) => {
          const l = lines[v.index];
          return !!l && l.kind !== "group" && rows[l.rowIndex]?.id === selection.rowId;
        })
          ? cellDomId(selection.rowId, selection.columnId)
          : undefined
      }
      onKeyDown={onKeyDown}
      onPaste={(e) => {
        // ⚠ Web only (see the keydown note), and never while a cell is being edited: the editor is
        //   an <input> and pastes into itself, and this must not also paste the block.
        if (isDesktopSurface() || editing) return;
        if ((e.target as HTMLElement).closest?.("input, textarea, [contenteditable]")) return;
        const row = rows[rowIndex];
        const col = columns[colIndex];
        const text = e.clipboardData.getData("text/plain");
        if (!row || !col || !text) return;
        e.preventDefault();
        store.pasteAt(text, row.id, col.id);
      }}
      style={{ height: "100%", display: "flex", flexDirection: "column", outline: "none" }}
    >
      {/*
        ⚠ The header is its own scroller, driven by the body's `scrollLeft`.
        It used to be a plain div outside the scrolling area, so scrolling the
        grid sideways moved the DATA and left the HEADINGS behind — every column
        mislabelled, silently, with no visual cue that anything was wrong.
        `overflow: hidden` keeps it unscrollable by hand; the body drives it.
      */}
      <div
        ref={headerRef}
        /**
         * ⚠⚠ The OTHER direction of the sync. The header cannot be scrolled by hand, but the
         * browser scrolls it to reveal something focused or brought into view inside it — Tab to
         * the "+" after the last header, a header right-clicked at the pane's edge — and it then
         * sat ~80px off its own data, every heading over the wrong column (seen driving the
         * column header menu, 2026-10-03). Following the header with the body puts them back
         * together; the body's own `onScroll` then writes the same value back, which is a no-op.
         */
        onScroll={(e) => {
          const body = parentRef.current;
          const x = e.currentTarget.scrollLeft;
          if (body && body.scrollLeft !== x) body.scrollLeft = x;
        }}
        style={{
          flex: "0 0 auto",
          height: headerHeight,
          background: "var(--bg-panel)",
          borderBottom: "1px solid var(--border)",
          overflow: "hidden",
        }}
      >
      {/*
        ⚠ `role="row"` on the flex line and `presentation` on the scroller above
        it: a `grid` expects `row` children, and an unroled div between them
        breaks that relationship in some readers. The scroller is layout only.
      */}
      <div role="row" aria-rowindex={1} style={{ display: "flex", height: "100%", alignItems: "flex-end", minWidth: totalWidth }}>
        <div
          role="columnheader"
          aria-colindex={1}
          aria-label="Row number"
          style={{
            width: GUTTER_WIDTH,
            flex: "0 0 auto",
            height: "100%",
            borderRight: "1px solid var(--border)",
            position: "sticky",
            left: 0,
            zIndex: 3,
            background: "var(--bg-panel)",
            display: "flex",
          }}
        >
          {/* ⚠ The grip lane's divider is carried in the HEADER too, or the line
              starts at the first row and the lane reads as a stray rule rather
              than a column. */}
          <div style={{ width: GRIP_WIDTH, flex: "0 0 auto", borderRight: "1px solid var(--border)" }} />
        </div>
        {/**
          * ⚠ Whether ANY column on this sheet is angled, which is what
          * `screenHeaderHeight` already answered by growing the band. Asked once
          * for the row rather than per cell: the header's cells must agree with
          * each other about their own depth.
          */}
        {columns.map((c, ci) => {
          const banded = headerHeight > HEADER_HEIGHT;
          const sorted = view.sort.find((s) => s.columnId === c.id);
          /**
           * §12.7's column header angle, ON SCREEN — *"Screen and page both.
           * §12.5 lets the published artifact look different from the working
           * view, but the constraint is identical in each: the grid on screen has
           * the same narrow columns and the same long names."*
           *
           * ⚠ The COLUMN's own angle, with no output template behind it. A
           * template layers onto the sheet's screen formatting, not the other way
           * round, so a report set to 45° must not tilt the working view.
           * `screenHeaderHeight` reads the same field and sized the band for it.
           */
          const angle = c.headerAngle ?? 0;
          const align = c.headerAlign ?? defaultHeaderAlign(angle);
          const width = c.width ?? 120;
          /**
           * ⚠⚠ §12.7's actual clause, and the reason this is not just a CSS
           * rotate: *"What bounds the text changes with the angle… A header
           * rotated without its bound moving with it is a header truncated to
           * nothing."* At 0° that is the column's width; at 90° the band's
           * height; between them neither alone. The same function the plotter
           * calls, so the two cannot disagree about what fits.
           */
          /**
           * ⚠ The pad that is actually IN PLAY, which differs between the two
           * cases: a rotated run is placed absolutely and keeps `HEADER_PAD`
           * from the rules, a level one is laid out by the box model inside the
           * cell's 8px padding. Bounding a level header by the rotated pad gives
           * it a `max-width` wider than its own content box, so the cell clips it
           * before the ellipsis can appear — the truncation would look exactly
           * like the hard cut it was meant to replace.
           */
          const padX = angle > 0 ? HEADER_PAD : HEADER_CELL_PAD_X;
          const room = headerTextRoom(angle, width - padX * 2, headerHeight - HEADER_PAD * 2);
          /**
           * ⚠ The bound as a `maxWidth` with an ellipsis rather than a clip, and
           * applied at EVERY angle including 0. The browser cuts with its own
           * metrics, which are the ones it then draws with — and applying it only
           * when rotated would change how a header truncates the instant its
           * angle left zero.
           */
          const label = (
            <span
              style={{
                display: "inline-block",
                maxWidth: Math.max(0, room),
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                verticalAlign: "bottom",
              }}
            >
              {c.name}
            </span>
          );
          /**
           * Where the run sits in its column, from the shared geometry.
           *
           * ⚠⚠ The BROWSER's own width, capped at `room` — the same measurer
           * that sized the band, so the placement and the height answer with one
           * metric. `estimateTextWidth` was used here first and it overhung: it
           * is 21% too narrow for "Owner" in this font, so an `end`-aligned 62°
           * header ran 4px past its own column rule. Found by measuring the
           * running app; no test could have seen it, because the estimator is
           * self-consistent and simply wrong.
           */
          const at =
            angle > 0
              ? headerAnchor({
                  angleDeg: angle,
                  columnX: 0,
                  columnWidth: width,
                  bandTop: 0,
                  bandHeight: headerHeight,
                  pad: HEADER_PAD,
                  align,
                  textLength: Math.min(measureScreenText(c.name, HEADER_FONT, true), room),
                })
              : null;
          const header = (
            <div
              /**
               * ⚠ `aria-colindex` is `ci + 2`, not `ci + 1`: column 1 is the WBS
               * lane's header beside the grip. An off-by-one here is not a
               * cosmetic slip — it tells a reader every value is in the wrong
               * column, confidently.
               */
              role="columnheader"
              aria-colindex={ci + 2}
              aria-sort={sorted ? (sorted.dir === "asc" ? "ascending" : "descending") : undefined}
              onClick={() => store.toggleSort(c.id)}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                beginColumnDrag(ci, e.clientX);
              }}
              /**
               * ⚠ §2.2's validation rules, and the ONLY click-reachable way to
               * author them. ⚠ `button !== 0` is already required by the drag
               * above, so a right-click cannot start a column drag on its way
               * to opening this.
               */
              onContextMenu={(e) => {
                e.preventDefault();
                setColMenu({ x: e.clientX, y: e.clientY, columnId: c.id });
              }}
              /**
               * §4.8: "Rollup weighting is stated in the column header tooltip,
               * because an unweighted average of % complete is the most common
               * way a schedule reports 60% on a job that is 20% built."
               *
               * ⚠⚠ **The clause names THIS surface and this surface said nothing
               * about weighting until 2026-08-21.** The rule was stated in the
               * Resources panel instead — true, but a different place from the
               * one the spec names, and not where somebody reading a summary's
               * 60% is looking.
               *
               * ⚠ The HEADER states the RULE, because a header is per-column and
               * the basis is per-ROW: cost weighting is all-or-nothing per
               * summary, so one sheet can hold both at once. The cell says which
               * basis produced its own number — see the `title` on the cell.
               */
              title={
                c.system === "percentCompleteDuration"
                  ? `${c.name} — on a summary this is WEIGHTED, never averaged${specRef("§4.8")}: by budget cost where every child of that summary is priced, otherwise by duration. Hover a summary's own cell for which basis it used. Click to sort, drag to reorder.`
                  : `${c.name} — click to sort, drag to reorder, right-click to insert or hide columns, set validation or angle the header`
              }
              style={{
                ...stickyStyle(ci, "var(--bg-panel)"),
                // The column being carried is dimmed; the boundary it would land
                // on gets the marker below. Showing both is what makes a drop
                // target unambiguous when columns are narrow.
                opacity: dragCol?.from === ci ? 0.45 : 1,
                boxShadow:
                  dragCol && dragCol.to === ci && dragCol.from !== ci
                    ? "inset 2px 0 0 0 var(--accent)"
                    : stickyStyle(ci, "var(--bg-panel)").boxShadow,
                width: width,
                flex: "0 0 auto",
                // ⚠ No padding when rotated: the run is placed absolutely from
                // the column's own edge by `headerAnchor`, and box padding would
                // add a second, invisible origin on top of the computed one.
                padding: angle > 0 ? 0 : `5px ${HEADER_CELL_PAD_X}px`,
                /**
                 * ⚠⚠ Full height only on a sheet that HAS an angle on it.
                 *
                 * A rotated run is positioned from the band's top, so its cell
                 * has to be the whole band — and the cells then carry their
                 * dividing rules the full depth, exactly as the plotted page
                 * draws them. But that is a visible change to the header of
                 * every sheet in existence, and no level sheet asked for it.
                 * Gated on the band having grown, so a sheet with no angles
                 * renders pixel for pixel what it rendered before, and one with
                 * an angle is consistent across all of its columns rather than
                 * carrying two lengths of rule.
                 */
                ...(banded
                  ? {
                      alignSelf: "stretch" as const,
                      display: "flex",
                      alignItems: "flex-end" as const,
                      height: "100%",
                    }
                  : {}),
                fontSize: HEADER_FONT,
                fontWeight: 600,
                color: sorted ? "var(--text)" : "var(--text-dim)",
                borderRight: "1px solid var(--border)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                cursor: "pointer",
                userSelect: "none",
              }}
            >
              {at ? (
                /**
                 * ⚠⚠ Reads BOTTOM-TO-TOP, ascending left to right (§12.7) — so
                 * the rotation is NEGATIVE in CSS, whose positive direction is
                 * clockwise. Top-to-bottom is legible and wrong in Latin script.
                 *
                 * ⚠ `translateY` is applied BEFORE the rotation (CSS composes
                 * right to left), so it shifts the box along its OWN vertical —
                 * perpendicular to the baseline — which is what puts the text's
                 * baseline on the anchor point rather than its top-left corner.
                 * `0.8em` is where the baseline sits in a `line-height: 1` box.
                 */
                <span
                  style={{
                    position: "absolute",
                    left: at.x,
                    top: at.y,
                    transformOrigin: "0 0",
                    transform: `rotate(-${angle}deg) translateY(-0.8em)`,
                    lineHeight: 1,
                    whiteSpace: "nowrap",
                    pointerEvents: "none",
                  }}
                >
                  {label}
                  {sorted && <span> {sorted.dir === "asc" ? "▲" : "▼"}</span>}
                </span>
              ) : (
                <>
                  {label}
                  {sorted && <span> {sorted.dir === "asc" ? "▲" : "▼"}</span>}
                </>
              )}
              <span
                onMouseDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  const startX = e.clientX;
                  const startW = c.width ?? 120;
                  const onMove = (m: MouseEvent) =>
                    store.setColumnWidth(c.id, startW + (m.clientX - startX));
                  const onUp = () => {
                    window.removeEventListener("mousemove", onMove);
                    window.removeEventListener("mouseup", onUp);
                  };
                  window.addEventListener("mousemove", onMove);
                  window.addEventListener("mouseup", onUp);
                }}
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: "absolute",
                  right: 0,
                  top: 0,
                  bottom: 0,
                  width: 6,
                  cursor: "col-resize",
                }}
              />
            </div>
          );
          // §2.2 — "a per-column help note surfaced on hover. Sheets shared with
          // subcontractors live or die on this." Only wrap when there is one.
          return c.description ? (
            <Tooltip key={c.id} content={c.description} placement="bottom">
              {header}
            </Tooltip>
          ) : (
            <div key={c.id} style={{ display: "contents" }}>
              {header}
            </div>
          );
        })}
        {/*
          The "+" after the last header — Insert column at the END. ⚠ Opens the same dialog as
          Insert ▸ Column… and the header menu (`columnDialogStore.ts`), so the type list and the
          symbol-set picker are the one list. ⚠ `presentation` around it: it is not a column, and a
          `columnheader` here would tell a screen reader the grid has one more column than it does.
          ⚠⚠ And the button itself is a POINTER shortcut, out of the accessibility tree and the Tab
          order (2026-10-06): a button inside a `row` is a structure a grid may not hold (axe:
          critical), there is nowhere in a grid it may stand, and as a Tab stop it sat between the
          grid and the timeline. Insert ▸ Column… is the same dialog by keyboard and screen reader.
        */}
        <div
          role="presentation"
          // Level with the header labels, which sit at the foot of the band.
          style={{ width: ADD_COLUMN_WIDTH, height: 26, flex: "0 0 auto", alignSelf: "flex-end", display: "grid", placeItems: "center" }}
        >
          <button
            aria-hidden="true"
            tabIndex={-1}
            aria-label="Add a column at the end"
            title="Add a column at the end"
            data-add-column-end
            onClick={() => useColumnDialogStore.getState().open({ at: "end" })}
            style={{
              width: 20,
              height: 20,
              padding: 0,
              border: "1px solid var(--border)",
              borderRadius: 3,
              background: "transparent",
              color: "var(--text-dim)",
              fontSize: 14,
              lineHeight: "16px",
              cursor: "pointer",
            }}
          >
            +
          </button>
        </div>
      </div>
      </div>

      <PasteReportStrip error={cellError} onDismissError={() => setCellError(null)} />

      <div
        ref={(el) => {
          parentRef.current = el;
          scrollRef?.(el);
        }}
        onScroll={(e) => {
          const el = e.target as HTMLDivElement;
          onScroll?.(el.scrollTop);
          // Keep the headings over their own data. See the note on the header.
          if (headerRef.current) headerRef.current.scrollLeft = el.scrollLeft;
        }}
        style={{ flex: "1 1 auto", overflow: "auto" }}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: "relative", minWidth: totalWidth }}>
          {/**
           * §3.3's drop indicator.
           *
           * ⚠ **Indented to the depth the drop RESOLVES to, not to the pointer.** The
           * depth rule in `rowDrag.ts` is a decision rather than a derivation — a
           * boundary is genuinely ambiguous about depth — and an indented line is what
           * turns that decision from a surprise into something the user reads before
           * releasing the button. Drawing a full-width line would hide exactly the
           * part of the outcome that is not obvious.
           *
           * ⚠ Absent when `drop` is null, which is how a refused boundary (inside the
           * dragged row's own subtree) shows as "nothing will happen" rather than as a
           * promise the store then declines.
           */}
          {rowDrag?.drop &&
            (() => {
              const b = rowDrag.drop.boundary;
              const line = b < arranged.length ? lineOfRow[b] : undefined;
              const y =
                line !== undefined ? (model.metrics.offsets[line] ?? 0) : model.metrics.total;
              return (
                <div
                  style={{
                    position: "absolute",
                    top: y - 1,
                    left: GUTTER_WIDTH + rowDrag.drop.depth * 16,
                    right: 0,
                    height: 2,
                    background: "var(--accent)",
                    zIndex: 4,
                    pointerEvents: "none",
                  }}
                >
                  {/* ⚠ A knob at the leading end. A 2px rule across a dense grid is
                      easy to lose among the row borders it looks exactly like; the
                      knob is what makes the line findable at a glance, and it sits at
                      the indent so it also marks the DEPTH the drop resolves to. */}
                  <div
                    style={{
                      position: "absolute",
                      left: -3,
                      top: -3,
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      background: "var(--accent)",
                    }}
                  />
                </div>
              );
            })()}
          {virtualizer.getVirtualItems().map((v) => {
            const line = lines[v.index];
            if (!line) return null;
            // §3.4's group header. A line with no row behind it — so it is drawn
            // and then we are done, before anything below touches `rows[...]`.
            if (line.kind === "group") {
              return (
                <GroupHeaderRow
                  key={`group:${line.header.key}`}
                  header={line.header}
                  /* ⚠ `null` at the outermost level — see the prop's note. */
                  levelName={
                    line.header.depth === 0
                      ? null
                      : (sheet.columns.find((c) => c.id === line.header.columnId)?.name ?? null)
                  }
                  top={v.start}
                  columns={columns}
                  gutterWidth={GUTTER_WIDTH}
                  rowIndex={v.index + 2}
                  rowHeight={v.size}
                  collapsed={collapsedGroups.has(line.header.key)}
                  onToggle={() => store.toggleGroupCollapsed(line.header.key)}
                />
              );
            }

            // ⚠ The ROW index, not the line index. They are the same ungrouped
            // and differ by one per group header above this row when grouped —
            // and `isInRange` / `isFillTarget` / `beginFill` all work in row
            // space, because that is the space the fill and the selection mean.
            const ri = line.rowIndex;
            const row = rows[ri];
            const result = derived?.tasks.get(row.id);
            const depth = line.arranged.depth;
            const contextOnly = line.arranged.contextOnly;
            // §5.5 — an unstarted predecessor the look-ahead pulled in: named in the danger colour,
            // as the panel names it, and marked down the gutter so it reads at any column.
            const lookAheadPredecessor = line.arranged.lookAhead === "predecessor";
            const parent = parentIds.has(row.id);
            // §3.3 — the row whose editor is open, and the open column.
            const editCell =
              editing && row.id === selection.rowId ? columns.find((c) => c.id === selection.columnId) : undefined;
            /**
             * ⚠⚠ **What each cell SHOWS, worked out here and handed to `GridRow` as data**, so the row
             * re-renders only when one of these values changes (`gridRowView.ts`). Every value below
             * is what the cell's JSX used to compute inline, unchanged.
             */
            const cells = columns.map((col, ci): GridCellView => {
              const selected = row.id === selection.rowId && col.id === selection.columnId;
              // §3.5 — resolved PER CELL, because a rule may be scoped to
              // named columns. Bar properties never come back for a cell.
              // ⚠ With the row's own override (§6.2), as the plot and the row's "why does this look
              // like this" already resolve it — the grid was the one surface that ignored an
              // override's fill, text colour, bold and italic, so a row painted by Copy formatting
              // printed formatted and showed plain.
              const own = sheet.barOverrides[row.id];
              const fmt = sheet.formatRules.length || own
                ? resolveFormat(sheet.formatRules, row.id, readFormatValue, col.id, own).format
                : {};
              // A row picked on its own (Ctrl/Cmd-click, the timeline's rubber band) is washed across
              // every cell, as a range is — the grid shows the same selected rows the timeline does.
              const inRange = isInRange(ri, ci) || pickedRows.has(row.id as string);
              // §4.8 — a SUMMARY's Duration is derived from its span, whatever its cell holds,
              // so on that row it is an engine cell: read-only, and drawn like one.
              const summarySpan = summaryDurationText(col, result, displayFormat.durationDisplay);
              const engine = isDerivedColumn(col) || summarySpan !== null;
              /**
               * §2.1's symbol, DRAWN from the stored name — the same mark the
               * palette shows, so what was picked is what the cell shows.
               * ⚠ A value outside the set (written before the set existed)
               * draws no mark and keeps its text: flagged by its plainness,
               * never rewritten (§2.2).
               */
              const mark = col.type === "symbol" ? symbolFor(col, row.cells[col.id]) : null;
              /**
               * §2.1's "Comment count — read-only, derived".
               *
               * ⚠ **Derived from the COMMENTS store, not from `row.cells`**, so
               * nothing about a count is ever stored or replicated — A5's rule,
               * reached by a different route from the engine columns beside it.
               * ⚠ `commentCount` excludes tombstones: "3 comments" that opens onto
               * two and a "(deleted)" is a count nobody can reconcile.
               * ⚠ Zero renders BLANK, not "0". A grid of noughts reads as data;
               * an empty cell reads as "nothing to see", which is the truth.
               */
              const text = summarySpan !== null
                ? summarySpan
                : engine
                ? (derivedValue(col, result, row.id, primaryBaseline, costOf(row.id)) ?? "")
                : col.type === "commentCount"
                  ? (commentCount(comments, row.id) || "")
                  : cellText(row, col);
              /**
               * §16.2's *"the row is FLAGGED out of date and shows old versus new"*.
               *
               * ⚠ **The flag is the feature, not decoration.** The clause's whole reasoning is
               * that a programme which changed without telling anyone is worse than a stale
               * one — so a quantity Build disagrees with must be visible on the cell, and the
               * old-versus-new sentence has to be reachable from it.
               */
              const stale =
                col.type === "quantity"
                  ? (quantityAt.get(`${row.id}|${col.id}`) ?? null)
                  : null;
              const outOfDate = stale ? isOutOfDate(stale) : false;
              // §13.3 — where somebody else is working. ⚠ Keyed on the COLLAB
              // session's sheet id, not this sheet's own: presence is addressed
              // by the room's id for the sheet, and matching on the local one
              // would draw nothing while looking correct.
              const peer = collabSheetId ? peerAt(peers, collabSheetId, row.id, col.id) : null;
              const title =
                // ⚠ The peer comes FIRST when there is one: "Sam is here"
                // is the answer to why the cell has a coloured ring, and a
                // formula's text is not. There is one `title` per cell and
                // it has to choose.
                peer
                  ? `${peer.name || peer.clientId} is here`
                  // ⚠ §16.2's old-versus-new sentence outranks the rest, because it is
                  // the one that asks somebody to DO something. It also carries the
                  // §14.3 basis, which is the whole reason the basis crossed the
                  // boundary — a quantity nobody can read the basis of is not usable
                  // for pricing.
                  : outOfDate && stale
                  ? (outOfDateText(stale) ?? undefined)
                  : stale
                  ? `From Build — ${stale.accepted.name}. ${stale.accepted.basisText || "a count"}`
                  // ⚠⚠ **More specific than the generic engine line below,
                  // so it must sit ABOVE it** — every derived cell matches
                  // `engine`, and a branch placed after it can never run.
                  // ⚠ This is what stops `rollupBasis` being a field with
                  // no reader, which is the exact defect the sweep that
                  // found this clause was hunting.
                  : engine && col.system === "percentCompleteDuration" && result?.rollupBasis
                  ? result.rollupBasis === "cost"
                    ? `Computed by the engine — weighted by budget cost, because every child of this summary is priced${specRef("§4.8")}`
                    : `Computed by the engine — weighted by duration${specRef("§4.8")}. Cost weighting needs every child of this summary priced.`
                  : summarySpan !== null
                  ? `A summary's duration is the working days of its span, on its calendar${specRef("§4.8")} — not editable`
                  : engine
                  ? "Computed by the engine — not editable"
                  : (formulas && formulaError(formulas, row.id, col.id)) ||
                    /*
                     * ⚠⚠ §3.6's *"permitted and FLAGGED"*. A cell that overrides its
                     * column's formula says so on hover, and the two cases read
                     * differently on purpose: a cell FORMULA is visibly a formula when you
                     * open it, but a TYPED VALUE looks like every other cell — one row
                     * quietly disagreeing with its whole column, for no reason anybody can
                     * see. That is the case the flag exists for.
                     */
                    (overridesColumnFormula(col.formula, row.cells[col.id])
                      ? isFormula(row.cells[col.id])
                        ? `${String(row.cells[col.id])} — overrides this column's formula ${col.formula}`
                        : `A typed value, overriding this column's formula ${col.formula}`
                      : undefined) ||
                    (isFormula(row.cells[col.id]) ? String(row.cells[col.id]) : undefined);
              return {
                columnId: col.id,
                selected,
                inRange,
                engine,
                bold: !!fmt.bold,
                italic: !!fmt.italic,
                textColor: fmt.textColor ?? null,
                background: fmt.background ?? null,
                text,
                markGlyph: mark ? mark.glyph : null,
                markColor: mark ? mark.color : null,
                outOfDate,
                peerColor: peer ? peer.color : null,
                title: title ?? null,
                overridesFormula: overridesColumnFormula(col.formula, row.cells[col.id]),
                fillTarget: isFillTarget(ri, ci),
                fillOrigin: isFillOrigin(ri, ci),
                findMatch: findMatches.size && findMatches.has(cellKey(row.id, col.id))
                  ? (findCurrent === cellKey(row.id, col.id) ? "current" : "match")
                  : null,
              };
            });
            const view: GridRowView = {
              rowId: row.id,
              ri,
              /**
               * ⚠⚠ **`aria-rowindex` IS THE LINE INDEX, NOT THE ROW INDEX**, and `+ 2` because the
               * header is row 1 — see the note on the row's `aria-rowindex`.
               */
              ariaRowIndex: v.index + 2,
              top: v.start,
              height: v.size,
              selected: row.id === selection.rowId,
              background: rowBackground({
                selected: row.id === selection.rowId,
                // ⚠ `ri` is the ROW index, not `v.index` — see the note on
                // `aria-rowindex` above. Banding by line makes the stripes
                // jump a row at every §3.4 group header.
                banded: isBanded(ri, rowBanding),
              }),
              // ⚠ The rows being carried are dimmed — see `draggingIds`.
              dimmed: draggingIds?.has(row.id) ?? false,
              depth,
              contextOnly,
              lookAheadPredecessor,
              parent,
              collapsed: collapsed.has(row.id),
              reorderable,
              gripActive: rowDrag?.rowId === row.id,
              code: codes.get(row.id) ?? null,
              commentCount: commentCount(comments, row.id),
              manualConflict: result?.explanation.manualConflict || null,
              cycle: cycleRowIds.has(row.id),
              locked: sheet.lockedRows?.includes(row.id) ?? false,
              editingColumnId: editCell?.id ?? null,
              cells,
            };
            return (
              <GridRow
                key={row.id}
                view={view}
                columns={columns}
                frozenCount={frozenCount}
                columnLefts={columnLefts}
                indentGuides={indentGuides}
                fillAlt={fillAlt}
                handlers={rowHandlers}
                editor={editCell ? renderEditor(editCell) : null}
              />
            );
          })}
        </div>
      </div>

      {/*
        §3.1's row menu. ⚠ **Every item dispatches a conductor ACTION**, never the
        store directly — invariant 9 works both ways, and a menu that reached past
        the registry would be a capability the command palette, the keymap and an
        agent all silently lack.
      */}
      {rowMenu && (
        <ContextMenu
          x={rowMenu.x}
          y={rowMenu.y}
          onClose={() => setRowMenu(null)}
          items={[
            {
              label: "Insert row above",
              onClick: () =>
                void conductor.dispatch("row.insert", { afterRowId: rowMenu.rowId, position: "above" }),
            },
            {
              label: "Insert row below",
              onClick: () =>
                void conductor.dispatch("row.insert", { afterRowId: rowMenu.rowId, position: "below" }),
            },
            {
              label: "Indent",
              separatorBefore: true,
              onClick: () => void conductor.dispatch("row.indent", { rowId: rowMenu.rowId }),
            },
            { label: "Outdent", onClick: () => void conductor.dispatch("row.outdent", { rowId: rowMenu.rowId }) },
            // §4.7 — the visible way to finish a task (see `row.markComplete`). Only on a
            // scheduled sheet: elsewhere there are no actuals and the item would always refuse.
            ...(sheet.scheduleEnabled
              ? [
                  {
                    label: "Mark complete",
                    separatorBefore: true,
                    onClick: () => markProgress("row.markComplete", rowMenu.rowId, "That row is already finished."),
                  },
                  {
                    label: "Mark not started",
                    onClick: () => markProgress("row.markNotStarted", rowMenu.rowId, "That row has not been started."),
                  },
                ]
              : []),
            ...linkSelectionItems(rowMenu.rowId),
            /**
             * Copy formatting (2026-10-07): the selected cell's own formatting, or the whole
             * row's with its bar; then the next click applies it. While it is armed, this row can
             * take it from here too.
             */
            {
              label: "Copy formatting",
              separatorBefore: true,
              onClick: () =>
                void conductor.dispatch("format.copy", {
                  row: rowMenu.rowId,
                  ...(selection.columnId ? { column: selection.columnId } : {}),
                }),
            },
            {
              label: "Copy row formatting",
              onClick: () => void conductor.dispatch("format.copy", { row: rowMenu.rowId }),
            },
            ...(painterArmed()
              ? [{ label: "Paste formatting", onClick: () => void paintRows([rowMenu.rowId as string]) }]
              : []),
            {
              // The right-click selected this row; a summary brings its whole subtree. The action
              // says what it did in the notice; a refusal is said there too.
              label: "Duplicate",
              separatorBefore: true,
              onClick: () =>
                void conductor.dispatch("rows.duplicate", { rows: [rowMenu.rowId] }).then((r) => {
                  const error = !r.ok ? r.error : (r.result as { error?: string } | null)?.error;
                  if (error) useNoticeStore.getState().show(error, { tone: "refusal", undoAfter: null });
                }),
            },
            {
              label: "Delete row",
              onClick: () => void conductor.dispatch("row.delete", { rowIds: [rowMenu.rowId] }),
            },
            // §16.2 — only on a quantity column, because binding is what a quantity column IS
            // for and offering it elsewhere would be an item that always refuses.
            ...(selection.columnId &&
            sheet.columns.find((c) => c.id === selection.columnId)?.type === "quantity"
              ? [
                  {
                    label: "Bind to a Build quantity…",
                    separatorBefore: true,
                    onClick: () => {
                      const rowId = rowMenu.rowId;
                      const columnId = selection.columnId as ColumnId;
                      const { x, y } = rowMenu;
                      setRowMenu(null);
                      void (async () => {
                        const text = await readQuantityFile();
                        if (text === null) return;
                        const read = readQuantityLinkDocument(text);
                        if ("refused" in read) {
                          window.alert(read.refused);
                          return;
                        }
                        if (!read.document.links.length) {
                          window.alert("That document carries no quantity links.");
                          return;
                        }
                        setLinkPick({ x, y, rowId, columnId, text, links: read.document.links });
                      })();
                    },
                  },
                  ...(quantityAt.get(`${rowMenu.rowId}|${selection.columnId}`)?.incoming
                    ? [
                        {
                          label: "Accept Build's new quantity",
                          onClick: () =>
                            void conductor.dispatch("quantity.accept", {
                              rowId: rowMenu.rowId,
                              columnId: selection.columnId,
                            }),
                        },
                      ]
                    : []),
                  ...(quantityAt.has(`${rowMenu.rowId}|${selection.columnId}`)
                    ? [
                        {
                          label: "Unbind from Build",
                          onClick: () =>
                            void store.unbindQuantity(rowMenu.rowId, selection.columnId as ColumnId),
                        },
                      ]
                    : []),
                ]
              : []),
          ]}
        />
      )}
      {colMenu && (
        <ContextMenu
          x={colMenu.x}
          y={colMenu.y}
          onClose={() => setColMenu(null)}
          items={(() => {
            const col = sheet.columns.find((c) => c.id === colMenu.columnId);
            const v = col?.validation ?? {};
            /**
             * The STRUCTURE group first — insert, hide, show — as in every spreadsheet's header menu.
             * ⚠ Greyed items keep their place and say why on hover (`columnMenu.ts`), and the reason
             * is the sentence the action itself refuses with.
             */
            const columnId = colMenu.columnId;
            const act: Record<ColumnMenuKey, () => void> = {
              insertLeft: () => useColumnDialogStore.getState().open({ at: "left", of: columnId }),
              insertRight: () => useColumnDialogStore.getState().open({ at: "right", of: columnId }),
              hide: () => void conductor.dispatch("view.columnVisible", { column: columnId, visible: false }),
              showHidden: () => setHiddenOpen(true),
            };
            const structure = columnStructureItems(sheet.columns, columnId).map((e) => ({
              label: e.label,
              disabled: e.disabledReason !== undefined,
              title: e.disabledReason,
              // ⚠ A divider between the two that open the dialog and the two about visibility.
              ...(e.key === "hide" ? { separatorBefore: true } : {}),
              onClick: act[e.key],
            }));
            /**
             * The three BOOLEAN rules stay in the menu, because a tick is the
             * right surface for a rule that is on or off — one click, no dialog
             * to dismiss.
             *
             * ⚠ `min`, `max` and `pattern` need a typed value and are in
             * "Validation rules…" below, which is what `common/Dialog.tsx`
             * was added for. Until it existed those three were reachable through
             * `column.setValidation` and nowhere else.
             *
             * ⚠ A checkmark, not a toggle switch: the menu closes on click, so
             * the state has to be readable at the moment it OPENS.
             */
            const toggle = (key: "required" | "unique" | "restrictToListValues", label: string) => ({
              label: `${v[key] ? "✓ " : "   "}${label}`,
              onClick: () =>
                void conductor.dispatch("column.setValidation", {
                  columnId: colMenu.columnId,
                  [key]: !v[key],
                }),
            });
            return [
              ...structure,
              { ...toggle("required", "Required"), separatorBefore: true },
              toggle("unique", "Must be unique"),
              // ⚠ Only meaningful on a dropdown — `validate()` reads it against
              // the column's `choices`. Shown always rather than hidden, so the
              // rule is discoverable on the column type it applies to.
              ...(col?.type === "dropdown"
                ? [toggle("restrictToListValues", "Restrict to list values")]
                : []),
              {
                // ⚠ The ellipsis is load-bearing: it says this one opens
                // something rather than acting, which is the whole difference
                // between it and the three ticks above it.
                label: "Validation rules…",
                separatorBefore: true,
                onClick: () => setRulesFor(colMenu.columnId),
              },
              {
                label: "Clear validation",
                onClick: () =>
                  void conductor.dispatch("column.setValidation", {
                    columnId: colMenu.columnId,
                    clear: true,
                  }),
              },
              /*
               * ## ⚠⚠ §3.6's COLUMN FORMULA — and without this it was an AGENT-ONLY FEATURE
               *
               * `column.setFormula` was registered and reachable from the palette and the registry,
               * and by nothing a person would find. The repo's own driving skill names that shape:
               * *"an action registered with no surface is a feature only an agent can use, and this
               * repo has shipped that more than once."* It is the converse of invariant 9 and it is
               * the easier one to miss, because the action DOES exist and every test passes.
               *
               * ⚠ The ellipsis is load-bearing, exactly as it is on "Validation rules…": it says
               * this one opens something rather than acting.
               * ⚠ A ✓ when the column HAS one, because the menu closes on click and the current
               * state has to be readable at the moment it opens — the rule the header angles follow.
               */
              {
                label: `${col?.formula ? "✓ " : "   "}Column formula…`,
                separatorBefore: true,
                onClick: () => setFormulaFor(colMenu.columnId),
              },
              ...(col?.formula
                ? [
                    {
                      label: "Clear column formula",
                      onClick: () =>
                        void conductor.dispatch("column.setFormula", {
                          columnId: colMenu.columnId,
                          clear: true,
                        }),
                    },
                  ]
                : []),
              /**
               * §12.7's header angle, per column.
               *
               * ⚠ The three presets stay: §12.7 says 0, 45 and 90 "are the ones
               * that matter and a chooser should offer them". Any other angle in
               * the range now goes through "Header angle…" below — the clause
               * refuses to fix a set, and a header tuned to exactly fill its
               * band is a legitimate thing to want.
               *
               * ⚠ A checkmark, not a toggle — the menu closes on click, so the
               * current state has to be readable at the moment it OPENS.
               */
              ...([0, 45, 90] as const).map((deg, i) => ({
                label: `${col?.headerAngle === deg ? "✓ " : "   "}Header at ${deg}°`,
                ...(i === 0 ? { separatorBefore: true } : {}),
                onClick: () =>
                  void conductor.dispatch("column.setHeaderStyle", {
                    columnId: colMenu.columnId,
                    angle: deg,
                  }),
              })),
              {
                // ⚠ "Use the template's" rather than "0°": §12.7's default
                // depends on the angle, so unset is a state of its own and there
                // is no number that means it.
                label: "Header angle…",
                onClick: () => setAngleFor(colMenu.columnId),
              },
              {
                label: `${col?.headerAngle === undefined ? "✓ " : "   "}Header from the template`,
                onClick: () =>
                  void conductor.dispatch("column.setHeaderStyle", {
                    columnId: colMenu.columnId,
                    clear: true,
                  }),
              },
            ];
          })()}
        />
      )}

      {linkPick && (
        <ContextMenu
          x={linkPick.x}
          y={linkPick.y}
          onClose={() => setLinkPick(null)}
          items={linkPick.links.map((l) => ({
            // ⚠ The value AND its basis are on the label. §14.3's whole point is that a number
            // without the sentence saying what it measures is not usable for pricing — so the
            // moment of CHOOSING is exactly when it has to be readable.
            label: `${l.name} — ${formatQuantity(l)}${l.basisText ? ` · ${l.basisText}` : ""}`,
            onClick: () =>
              void conductor.dispatch("quantity.bind", {
                rowId: linkPick.rowId,
                columnId: linkPick.columnId,
                linkId: l.id,
                text: linkPick.text,
              }),
          }))}
        />
      )}

      {/**
        * §2.2's typed validation rules, and §12.7's free header angle.
        *
        * ⚠ Mounted here rather than inside the ContextMenu's own render: the
        * menu unmounts the instant an item is clicked, and a dialog opened from
        * a child of it would go with it.
        */}
      {formulaFor && (
        <ColumnFormulaDialog
          column={sheet.columns.find((c) => c.id === formulaFor)!}
          onClose={() => setFormulaFor(null)}
        />
      )}
      {hiddenOpen && <HiddenColumnsDialog onClose={() => setHiddenOpen(false)} />}
      {rulesFor && (
        <ColumnRulesDialog
          column={sheet.columns.find((c) => c.id === rulesFor)!}
          onClose={() => setRulesFor(null)}
        />
      )}
      {angleFor && (
        <HeaderAngleDialog
          column={sheet.columns.find((c) => c.id === angleFor)!}
          onClose={() => setAngleFor(null)}
        />
      )}
    </div>
  );
}

/**
 * §2.2 — *"Validation may be set per column: required, unique, range, regex, or
 * 'restrict to list values'."* The three that need a typed value.
 *
 * ⚠ The parsing and every refusal live in `model/columnRules.ts`, which the
 * ACTION calls too. There is no React test harness here, so logic left in this
 * component is logic no test can reach — and a rule the dialog refused while the
 * conductor accepted it would be a limit on the person, not on the data.
 */
function ColumnRulesDialog({ column, onClose }: { column: Column; onClose: () => void }) {
  const [form, setForm] = useState(() => formFromValidation(column.validation, column.options.values));
  /**
   * ⚠ A SYSTEM dropdown already offers a vocabulary, so the box shows what it
   * would be overriding rather than an empty field that reads as "no list". An
   * author narrowing `scheduling` to `auto` needs to see the two it has.
   */
  const inherited = column.type === "dropdown" ? valuesFor({ ...column, options: {} }) : [];
  const [error, setError] = useState<string | null>(null);
  const parsed = rulesParams(form);
  const set = <K extends keyof ColumnRulesForm>(k: K, v: ColumnRulesForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const confirm = async () => {
    if (!parsed.ok) return;
    /**
     * ⚠ The VALUES first, then the rules. `restrictToListValues` refuses
     * against the list, and `column.setValidation` re-checks the merged rules —
     * so writing the flag before the list it depends on would refuse a value
     * that is about to become legal.
     */
    if (column.type === "dropdown") {
      const values = parseValues(form.values);
      const current = Array.isArray(column.options.values) ? column.options.values.map(String) : [];
      // ⚠ Only when it actually changed: `setColumnValues` commits, so writing
      // an identical list would put an empty step on the undo stack.
      if (values.join("\n") !== current.join("\n")) {
        const v = await conductor.dispatch("column.setValues", { columnId: column.id, values });
        if (!v.ok) {
          setError(v.error);
          return;
        }
      }
    }
    const res = await conductor.dispatch("column.setValidation", {
      columnId: column.id,
      ...parsed.params,
    });
    // ⚠ The action is the authority and may still refuse — it re-runs the same
    // check against the MERGED rules. Shown rather than swallowed, or the OK
    // button would appear to work and change nothing.
    if (res.ok) onClose();
    else setError(res.error);
  };

  const tick = (k: "required" | "unique" | "restrictToListValues", label: string) => (
    <DialogField label={label}>
      <input type="checkbox" checked={form[k]} onChange={(e) => set(k, e.target.checked)} />
    </DialogField>
  );

  return (
    <Dialog
      title={`Validation — ${column.name}`}
      onConfirm={confirm}
      onCancel={onClose}
      error={error ?? (parsed.ok ? null : parsed.error)}
    >
      {tick("required", "Required")}
      {tick("unique", "Must be unique")}
      {/* ⚠ Only meaningful on a dropdown — `validate()` reads it against the
          column's own choices. Hidden elsewhere rather than shown dead, because
          a dialog has the room to be specific where a menu did not. */}
      {column.type === "dropdown" && (
        <DialogField
          label="List values"
          hint={inherited.length > 0 ? `built in: ${inherited.join(", ")}` : "one per line"}
        >
          <textarea
            aria-label={`${column.name} list values`}
            value={form.values}
            rows={4}
            placeholder={inherited.length > 0 ? inherited.join("\n") : "Steel\nConcrete\nGroundworks"}
            onChange={(e) => set("values", e.target.value)}
            style={{
              background: "var(--bg-input, transparent)",
              border: "1px solid var(--border)",
              borderRadius: 3,
              color: "var(--text)",
              flex: 1,
              font: "inherit",
              fontSize: 11,
              minWidth: 0,
              padding: "2px 5px",
              resize: "vertical",
            }}
          />
        </DialogField>
      )}
      {column.type === "dropdown" && tick("restrictToListValues", "Restrict to list values")}
      <DialogField label="Minimum" hint="blank for none">
        <input
          type="text"
          inputMode="decimal"
          value={form.min}
          onChange={(e) => set("min", e.target.value)}
          style={{ width: 90 }}
        />
      </DialogField>
      <DialogField label="Maximum" hint="blank for none">
        <input
          type="text"
          inputMode="decimal"
          value={form.max}
          onChange={(e) => set("max", e.target.value)}
          style={{ width: 90 }}
        />
      </DialogField>
      <DialogField label="Pattern" hint="regular expression">
        <input
          type="text"
          value={form.pattern}
          onChange={(e) => set("pattern", e.target.value)}
          style={{ flex: "1 1 auto", minWidth: 0 }}
        />
      </DialogField>
    </Dialog>
  );
}

/**
 * §12.7's header angle at any value in the range, with its alignment.
 *
 * *"Any angle from 0° to 90° is allowed, not a fixed set… a header tuned to
 * exactly fill its band is a legitimate thing to want, and refusing it would be
 * an arbitrary limit dressed as a design."*
 */
/**
 * §3.6's column formula — *"a formula set on the column applies to every row and to new rows
 * automatically"*.
 *
 * ⚠⚠ THE DIALOG REFUSES NOTHING ITSELF. `column.setFormula` parses the formula and returns the
 * parser's own message, and that message is shown here. A second validator in the dialog would be a
 * second answer to "is this a formula" — and the one a person sees would be the one that never ran
 * against the engine.
 *
 * ⚠ The hint says what a column formula does NOT do, because that is the surprising half: it never
 * overwrites a cell somebody has already filled in.
 */
function ColumnFormulaDialog({ column, onClose }: { column: Column; onClose: () => void }) {
  const [formula, setFormula] = useState(column.formula ?? "");
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    const text = formula.trim();
    // ⚠ Emptying the box CLEARS it, rather than being refused as "not a formula". Deleting the
    // contents is what somebody does when they mean "stop computing this column".
    const res = await conductor.dispatch(
      "column.setFormula",
      text === "" ? { columnId: column.id, clear: true } : { columnId: column.id, formula: text },
    );
    const result = (res as { result?: { error?: string } }).result;
    if (res.ok && !result?.error) onClose();
    else setError(result?.error ?? (res as { error?: string }).error ?? "Refused.");
  };

  return (
    <Dialog title={`Column formula — ${column.name}`} onConfirm={confirm} onCancel={onClose} error={error}>
      <DialogField
        label="Formula"
        hint="applies to every row, and to rows added later. A cell you have already filled in keeps its own value."
      >
        <input
          type="text"
          value={formula}
          onChange={(e) => setFormula(e.target.value)}
          placeholder="=[Cost]@row * 2"
          style={{ width: 320 }}
        />
      </DialogField>
    </Dialog>
  );
}

function HeaderAngleDialog({ column, onClose }: { column: Column; onClose: () => void }) {
  const [angle, setAngle] = useState(String(column.headerAngle ?? 0));
  const [align, setAlign] = useState<string>(column.headerAlign ?? "");
  const [error, setError] = useState<string | null>(null);

  const n = Number(angle.trim());
  const bad =
    angle.trim() === "" || !Number.isFinite(n) || n < 0 || n > 90
      ? "The angle must be a number from 0 to 90 degrees."
      : null;

  const confirm = async () => {
    if (bad) return;
    const res = await conductor.dispatch("column.setHeaderStyle", {
      columnId: column.id,
      angle: n,
      // ⚠ "" is the ABSENT alignment, not a value — §12.7's default depends on
      // the angle (a level header starts, a rotated one centres), so unset is a
      // state of its own. `null` is how the action is told to drop it.
      align: align === "" ? null : (align as "start" | "middle" | "end"),
    });
    if (res.ok) onClose();
    else setError(res.error);
  };

  return (
    <Dialog
      title={`Header angle — ${column.name}`}
      onConfirm={confirm}
      onCancel={onClose}
      error={error ?? bad}
    >
      <DialogField label="Angle" hint="degrees from horizontal, 0–90">
        <input
          type="text"
          inputMode="decimal"
          value={angle}
          onChange={(e) => setAngle(e.target.value)}
          style={{ width: 70 }}
        />
      </DialogField>
      <DialogField label="Alignment">
        <select value={align} onChange={(e) => setAlign(e.target.value)}>
          <option value="">Whichever suits the angle</option>
          <option value="start">Start of the column</option>
          <option value="middle">Middle</option>
          <option value="end">End</option>
        </select>
      </DialogField>
    </Dialog>
  );
}
