import { memo } from "react";
import type { Column, ColumnId, RowId } from "../../model";
import { specRef } from "../../specRef";
import { tr } from "../../i18n";
import { stickyStyleFor } from "./GroupHeaderRow";
import { indentGuideOffsets, INDENT_PX, NAME_PAD_PX } from "./rowChrome";
import { sameGridRowProps, type GridRowView } from "./gridRowView";
import { SymbolMark } from "./CellPicker";
import { dropdownColorFor, isMultiSelectDropdown, parseMultiDropdown } from "../../model/dropdownValues";
import { contrastColor } from "../../theme/themes";
import { contactBadgeColor, contactInitials } from "./contactBadge";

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
export const cellDomId = (rowId: string, columnId: string) => `gc-${rowId}-${columnId}`;

export const GRIP_WIDTH = 18;
export const WBS_WIDTH = 52;
export const GUTTER_WIDTH = GRIP_WIDTH + WBS_WIDTH;

/**
 * The handlers a row's elements call — read through `GridRow`'s `handlers` ref at EVENT time, so a
 * row that skipped its re-render (`gridRowView.ts`) still runs the CURRENT handler. Built in `Grid`.
 */
export interface GridRowHandlers {
  rowContextMenu: (e: React.MouseEvent, rowId: RowId) => void;
  gripMouseDown: (e: React.MouseEvent, rowId: RowId) => void;
  cellMouseDown: (e: React.MouseEvent, rowId: RowId, columnId: ColumnId) => void;
  cellDoubleClick: () => void;
  openCellPicker: (rowId: RowId, columnId: ColumnId) => void;
  openAttachments: (rowId: RowId) => void;
  openComments: (rowId: RowId) => void;
  openWorkflowRequests: (rowId: RowId) => void;
  openStudioBoard: (rowId: RowId) => void;
  openSubmittals: (rowId: RowId) => void;
  toggleCollapsed: (e: React.MouseEvent, rowId: RowId) => void;
  fillMouseDown: (e: React.MouseEvent, ri: number, ci: number) => void;
  externalDragOver: (e: React.DragEvent<HTMLDivElement>) => void;
  externalDragLeave: (e: React.DragEvent<HTMLDivElement>) => void;
  externalDrop: (e: React.DragEvent<HTMLDivElement>, rowId: RowId) => void;
}

export interface GridRowProps {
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
export const GridRow = memo(function GridRow({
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
      onDragOver={(e) => on().externalDragOver(e)}
      onDragLeave={(e) => on().externalDragLeave(e)}
      onDrop={(e) => on().externalDrop(e, view.rowId)}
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
        {view.attachmentCount > 0 && (
          <button
            type="button"
            data-attachment-badge
            aria-label={`${view.attachmentCount} attachment${view.attachmentCount === 1 ? "" : "s"} — open attachments`}
            title={`${view.attachmentCount} attachment${
              view.attachmentCount === 1 ? "" : "s"
            } on this row — click to open${specRef("§13.2")}`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              on().openAttachments(view.rowId);
            }}
            style={{
              marginLeft: 3,
              padding: "0 4px",
              border: "1px solid var(--border)",
              borderRadius: 7,
              background: "var(--bg-elev)",
              color: "var(--text)",
              fontSize: 9,
              lineHeight: "12px",
              fontWeight: 600,
              flex: "0 0 auto",
              cursor: "pointer",
            }}
          >
            📎{view.attachmentCount}
          </button>
        )}
        {view.commentCount > 0 && (
          <button
            type="button"
            data-comment-badge
            aria-label={`${view.commentCount} comment${view.commentCount === 1 ? "" : "s"} — open comments`}
            title={`${view.commentCount} comment${
              view.commentCount === 1 ? "" : "s"
            } on this row — click to open${specRef("§13.1")}`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              on().openComments(view.rowId);
            }}
            style={{
              marginLeft: 4,
              padding: "0 4px",
              border: 0,
              borderRadius: 7,
              background: "var(--accent)",
              color: "var(--accent-fg)",
              fontSize: 9,
              lineHeight: "13px",
              fontWeight: 600,
              flex: "0 0 auto",
              cursor: "pointer",
            }}
          >
            {view.commentCount}
          </button>
        )}
        {view.pendingRequestCount > 0 && (
          <button
            type="button"
            data-pending-request-badge
            aria-label={`${view.pendingRequestCount} pending workflow request${view.pendingRequestCount === 1 ? "" : "s"} — open automation requests`}
            title={`${view.pendingRequestCount} pending update/approval request${view.pendingRequestCount === 1 ? "" : "s"} — click to open`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              on().openWorkflowRequests(view.rowId);
            }}
            style={{
              marginLeft: 3,
              padding: "0 4px",
              border: "1px solid var(--accent)",
              borderRadius: 7,
              background: "color-mix(in srgb, var(--accent) 18%, transparent)",
              color: "var(--accent)",
              fontSize: 9,
              lineHeight: "12px",
              fontWeight: 600,
              flex: "0 0 auto",
              cursor: "pointer",
            }}
          >
            R{view.pendingRequestCount}
          </button>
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
        {/* A recurring task — the pattern in words on hover; Insert ▸ Change how it repeats… edits it. */}
        {view.repeats && (
          <span
            data-row-repeats
            role="img"
            aria-label={`Repeats: ${view.repeats}`}
            title={`Repeats: ${view.repeats}. Insert ▸ Change how it repeats… to edit it.`}
            style={{ marginLeft: 4, color: "var(--text-dim)", fontSize: 11, lineHeight: "13px", flex: "0 0 auto" }}
          >
            ↻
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
            {cell.dataBarRatio !== null && cell.dataBarRatio > 0 && col.id !== view.editingColumnId && (
              <div
                aria-hidden
                data-grid-databar={cell.dataBarTone ?? "progress"}
                style={{
                  position: "absolute",
                  left: 2,
                  top: 3,
                  bottom: 3,
                  width: `calc(${Math.max(4, Math.round(cell.dataBarRatio * 100))}% - 4px)`,
                  borderRadius: 3,
                  background:
                    cell.dataBarTone === "negative"
                      ? "color-mix(in srgb, var(--danger) 16%, transparent)"
                      : "color-mix(in srgb, var(--accent) 14%, transparent)",
                  pointerEvents: "none",
                }}
              />
            )}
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
                {col.type === "dropdown" && text !== "" && cell.pillSig !== null ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4, overflow: "hidden", minWidth: 0 }}>
                    {(isMultiSelectDropdown(col) ? parseMultiDropdown(String(text)) : [String(text)]).map((tok) => {
                      const bg = dropdownColorFor(col, tok);
                      return (
                        <span
                          key={tok}
                          data-dropdown-pill={tok}
                          style={{
                            background: bg ?? "var(--bg-panel)",
                            color: bg ? contrastColor(bg) : "var(--text)",
                            border: bg ? "none" : "1px solid var(--border)",
                            borderRadius: 10,
                            padding: "0 7px",
                            fontSize: 11,
                            lineHeight: "17px",
                            fontWeight: 500,
                            whiteSpace: "nowrap",
                            flex: "0 0 auto",
                          }}
                        >
                          {tok}
                        </span>
                      );
                    })}
                  </span>
                ) : (col.type === "contact" || col.type === "resourceAssignment") && text !== "" ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5, overflow: "hidden", minWidth: 0 }}>
                    {String(text)
                      .split(/[,;]+/)
                      .map((p) => p.replace(/\s*\d+%\s*$/, "").trim())
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((person) => {
                        const bg = contactBadgeColor(person);
                        return (
                          <span
                            key={person}
                            data-contact-badge={person}
                            style={{
                              width: 16,
                              height: 16,
                              borderRadius: "50%",
                              background: bg,
                              color: contrastColor(bg),
                              fontSize: 8.5,
                              fontWeight: 700,
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              flexShrink: 0,
                            }}
                          >
                            {contactInitials(person)}
                          </span>
                        );
                      })}
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{text}</span>
                  </span>
                ) : (
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                    {text}
                  </span>
                )}
                {isName && (view.studioBoardLabel || view.submittalBadge || view.selected) && (
                  <span
                    style={{
                      marginLeft: "auto",
                      paddingLeft: 4,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      flexShrink: 0,
                    }}
                  >
                    {view.studioBoardLabel && (
                      <button
                        type="button"
                        data-grid-studio-link={view.rowId}
                        title={tr("Open in Design Board")}
                        aria-label={tr("Open in Design Board")}
                        onMouseDown={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          on().openStudioBoard(view.rowId);
                        }}
                        style={{
                          padding: "0 4px",
                          border: "1px solid color-mix(in srgb, var(--accent) 38%, var(--border))",
                          borderRadius: 4,
                          background: "color-mix(in srgb, var(--accent) 12%, var(--bg-panel))",
                          color: "var(--accent)",
                          fontSize: 9,
                          fontWeight: 600,
                          lineHeight: "14px",
                          cursor: "pointer",
                          flexShrink: 0,
                        }}
                      >
                        {view.studioBoardLabel}
                      </button>
                    )}
                    {view.submittalBadge && (
                      <button
                        type="button"
                        data-grid-submittal-link={view.rowId}
                        title={tr("Open submittals")}
                        aria-label={tr("Open submittals")}
                        onMouseDown={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          on().openSubmittals(view.rowId);
                        }}
                        style={{
                          padding: "0 4px",
                          border: "1px solid color-mix(in srgb, var(--brand, #0f766e) 38%, var(--border))",
                          borderRadius: 4,
                          background: "color-mix(in srgb, var(--brand, #0f766e) 12%, var(--bg-panel))",
                          color: "var(--brand, #0f766e)",
                          fontSize: 9,
                          fontWeight: 600,
                          lineHeight: "14px",
                          cursor: "pointer",
                          flexShrink: 0,
                        }}
                      >
                        {view.submittalBadge}
                      </button>
                    )}
                    {view.selected && (
                      <button
                        type="button"
                        data-open-detail
                        aria-label="Open row details"
                        title="Open row details panel"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          on().openAttachments(view.rowId);
                        }}
                        style={{
                          padding: "0 4px",
                          border: "1px solid var(--border)",
                          borderRadius: 3,
                          background: "var(--bg-panel)",
                          color: "var(--text-dim)",
                          fontSize: 10,
                          lineHeight: "15px",
                          cursor: "pointer",
                          flexShrink: 0,
                        }}
                      >
                        ↗
                      </button>
                    )}
                    {cell.jumpUrl && cell.jumpLabel && (
                      <a
                        href={cell.jumpUrl}
                        data-cell-jump-pill
                        title={cell.jumpUrl}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          marginLeft: 4,
                          padding: "0 4px",
                          borderRadius: 3,
                          border: "1px solid var(--border)",
                          background: "var(--bg-panel)",
                          color: "var(--accent)",
                          fontSize: 9.5,
                          fontWeight: 600,
                          lineHeight: "14px",
                          textDecoration: "none",
                          flexShrink: 0,
                        }}
                      >
                        {cell.jumpLabel}
                      </a>
                    )}
                  </span>
                )}
                {col.type === "dropdown" && !engine && (
                  <button
                    type="button"
                    data-dropdown-trigger
                    aria-label={`Open ${col.name} list`}
                    tabIndex={-1}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      on().openCellPicker(view.rowId, col.id);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    style={{
                      marginLeft: "auto",
                      marginRight: cell.fillOrigin ? 6 : 0,
                      padding: "0 3px",
                      border: 0,
                      background: "transparent",
                      color: "var(--text-dim)",
                      fontSize: 10,
                      lineHeight: 1,
                      cursor: "pointer",
                      flex: "0 0 auto",
                    }}
                  >
                    ▾
                  </button>
                )}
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
