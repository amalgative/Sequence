/**
 * Board view — `spec.md` §6.3, ROADMAP 3.6.
 *
 * Kanban over any dropdown, contact, symbol or checkbox column.
 *
 * ⚠ **A drop writes ONE cell: the grouping column's value. It never touches a
 * date.** §6.3 states that rule outright, and says why: drag-to-reschedule is a
 * plausible-sounding feature that would let anyone move a critical path from a
 * phone. `onDrop` below calls `setCell` exactly once, on `board.groupBy.id`.
 * There is a test in `layout.test.ts` that re-runs the engine after a simulated
 * drop and asserts not one date moved — if this file ever gains a second write,
 * that test is what should stop it.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Column, Row } from "../../model";
import { activeBaseline } from "../../model/baseline";
import { formatCell } from "../../model/coerce";
import { isDerivedColumn } from "../../model/column";
import { derivedCellText, summaryDurationText } from "../../model/derived";
import { formatHammockRaw } from "../../model/hammockCell";
import { formatPredecessorCell, readLinks, type SheetRef } from "../../model/predecessorCell";
import { sheetBackedReader } from "../../model/sheetBacked";
import { resolveResource } from "../../model/resource";
import { costOfFor } from "../../engine/cost";
import { formulaError, formulaValue } from "../../engine/formula/evaluate";
import { formulaSource } from "../../engine/formula/parse";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useSheetStore } from "../../store/sheetStore";
import { PEOPLE_SWIMLANES, useBoardViewStore } from "../../state/boardViewStore";
import { boardAxes } from "../../state/savedViewSettings";
import { boardKeyAction } from "../calendar/calendarKeys";
import { conductor } from "../../conductor/actions";
import { useNoticeStore } from "../../state/noticeStore";
import { shortcutLabel } from "../../keys";
import { buildBoard, canGroupBy, NOBODY, resolveBoardColumnSelection, shouldVirtualizeLane, valueForLane, UNCATEGORIZED, type BoardCard } from "./layout";
import { Select } from "../../common/Select";
import { specRef } from "../../specRef";
import { makeValueReader, resolveFormat } from "../../model/formatting";
import { flattenFill } from "../../model/barFill";
import { dropdownColorFor } from "../../model/dropdownValues";
import { contrastColor } from "../../theme/themes";
import { openPanel } from "../../model/viewSurfaces";
import { useTodayIso } from "../../state/useTodayIso";

export function BoardView() {
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const formulas = useSheetStore((s) => s.formulas);
  const pool = useResourcePoolStore((s) => s.pool);
  const displayFormat = useSettingsStore((s) => s.settings.grid);
  const selection = useSheetStore((s) => s.selection);
  const select = useSheetStore((s) => s.select);
  const setCell = useSheetStore((s) => s.setCell);
  const boardWipLimits = useSheetStore((s) => s.view.boardWipLimits);
  const setBoardWipLimit = useSheetStore((s) => s.setBoardWipLimit);
  const boardFieldColumnIds = useSheetStore((s) => s.view.boardFieldColumnIds);
  const setBoardFieldColumnIds = useSheetStore((s) => s.setBoardFieldColumnIds);
  const lanesBy = useBoardViewStore((s) => s.lanesBy);
  const swimlanesBy = useBoardViewStore((s) => s.swimlanesBy);
  const setLanesBy = useBoardViewStore((s) => s.setLanesBy);
  const setSwimlanesBy = useBoardViewStore((s) => s.setSwimlanesBy);

  const groupable = sheet.columns.filter(canGroupBy);
  const axes = boardAxes(sheet, { lanesBy, swimlanesBy });
  const byPeople = axes.swimlanes === PEOPLE_SWIMLANES;
  const { groupById: effectiveGroupById, swimlaneId: effectiveSwimlaneId } = resolveBoardColumnSelection(
    groupable.map((c) => c.id),
    axes.laneColumnId,
    byPeople ? "" : axes.swimlanes,
  );
  const [dragging, setDragging] = useState<string | null>(null);
  const [editingWipLane, setEditingWipLane] = useState<string | null>(null);
  const [wipDraft, setWipDraft] = useState<string>("");
  const [addingLane, setAddingLane] = useState<{ swimKey: string; laneKey: string } | null>(null);
  const [addTitle, setAddTitle] = useState<string>("");
  const refocus = useRef<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const keysHintId = useId();

  const candidateFieldColumns = useMemo(
    () => sheet.columns.filter((c) => c.id !== effectiveGroupById && c.id !== sheet.columns[0]?.id),
    [sheet.columns, effectiveGroupById],
  );
  const effectiveFieldColumnIds = useMemo(() => {
    const valid = new Set(candidateFieldColumns.map((c) => String(c.id)));
    const configured = boardFieldColumnIds.filter((id) => valid.has(id));
    if (configured.length > 0) return configured;
    return candidateFieldColumns.filter((c) => !c.hidden).slice(0, 2).map((c) => c.id);
  }, [candidateFieldColumns, boardFieldColumnIds]);

  const rowIds = useMemo(() => sheet.rows.map((r) => r.id), [sheet.rows]);
  const otherSheets = useMemo<SheetRef[]>(
    () => sheets.filter((s) => s.id !== sheet.id).map((s) => ({ id: s.id, name: s.name, rowIds: s.rows.map((r) => r.id) })),
    [sheets, sheet.id],
  );
  const backedText = useMemo(() => sheetBackedReader(sheet, pool), [sheet, pool]);
  const primaryBaseline = useMemo(() => activeBaseline(sheet), [sheet]);
  const costOf = useMemo(() => costOfFor(sheet, derived, pool), [sheet, derived, pool]);
  const activeViewId = useSheetStore((s) => s.view.activeViewId);
  const todayIso = useTodayIso();
  const readFormat = useMemo(
    () => makeValueReader(sheet.columns, sheet.rows, derived, primaryBaseline, todayIso),
    [sheet.columns, sheet.rows, derived, primaryBaseline, todayIso],
  );

  const cellText = useCallback(
    (row: Row, col: Column): string => {
      const backed = backedText(row.id, col.id);
      if (backed !== null) return backed;
      const result = derived?.tasks.get(row.id);
      const summarySpan = summaryDurationText(col, result, displayFormat.durationDisplay);
      if (summarySpan !== null) return summarySpan;
      if (isDerivedColumn(col)) {
        return derivedCellText(col, result, row.id, primaryBaseline, costOf(row.id), displayFormat.dateFormat) ?? "";
      }
      if (col.type === "predecessors") {
        return formatPredecessorCell(readLinks(row.cells[col.id]), rowIds, otherSheets);
      }
      if (col.system === "hammock") {
        return formatHammockRaw(row.cells[col.id], rowIds);
      }
      const raw = row.cells[col.id];
      const source = formulaSource(col.formula, raw);
      if ((source === "cell" || source === "column") && formulas) {
        if (formulaError(formulas, row.id, col.id)) return "⚠";
        return formatCell(formulaValue(formulas, row.id, col.id), col, displayFormat);
      }
      return formatCell(raw ?? null, col, displayFormat);
    },
    [backedText, derived, displayFormat, primaryBaseline, costOf, rowIds, otherSheets, formulas],
  );

  const board = useMemo(() => {
    if (!effectiveGroupById) return null;
    // Summaries are rolled-up spans, not work anyone moves between lanes.
    const boardRowIds = sheet.rows
      .map((r) => r.id)
      .filter((id) => !derived || derived.tasks.get(id)?.role !== "summary");
    return buildBoard({
      sheet,
      groupByColumnId: effectiveGroupById,
      swimlaneColumnId: effectiveSwimlaneId || null,
      swimlanePeople: byPeople
        ? { assignments: sheet.assignments ?? {}, nameOf: (id) => resolveResource(pool, id)?.name ?? "Unknown resource" }
        : null,
      fieldColumnIds: effectiveFieldColumnIds,
      rowIds: boardRowIds,
      wipLimits: boardWipLimits[effectiveGroupById],
      cellText,
    });
  }, [sheet, derived, effectiveGroupById, effectiveSwimlaneId, byPeople, pool, effectiveFieldColumnIds, boardWipLimits, cellText]);

  useEffect(() => {
    const want = refocus.current;
    if (!want) return;
    refocus.current = null;
    rootRef.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(want)}"]`)?.focus();
  }, [board]);

  if (groupable.length === 0) {
    return (
      <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 13, lineHeight: 1.6 }}>
        A board groups by a dropdown, contact, symbol or checkbox column{specRef("§6.3")},
        and this sheet has none. Add one and the board will have lanes.
      </div>
    );
  }
  if (!board) return null;

  const drop = (laneKey: string) => {
    if (!dragging) return;
    // ⚠ ONE cell. See the file header. ⚠ The COLUMN goes with the lane key:
    // the key is a lane identity, and only the column says what value it means
    // — on a checkbox that is `true`/`false`, not the text on the heading.
    setCell(dragging as never, board.groupBy.id as never, valueForLane(laneKey, board.groupBy));
    setDragging(null);
  };

  const commitWipLimit = (laneKey: string) => {
    const trimmed = wipDraft.trim();
    if (trimmed === "") {
      setBoardWipLimit(board.groupBy.id, laneKey, null);
    } else {
      const parsed = Number.parseInt(trimmed, 10);
      if (Number.isFinite(parsed)) {
        setBoardWipLimit(board.groupBy.id, laneKey, parsed > 0 ? parsed : null);
      }
    }
    setEditingWipLane(null);
  };

  const commitQuickAdd = (swimKey: string, laneKey: string) => {
    const title = addTitle.trim();
    setAddingLane(null);
    setAddTitle("");
    if (!title) return;
    useSheetStore.getState().runAsOneStep(() => {
      const store = useSheetStore.getState();
      const createdId = store.addRow(undefined, "below");
      const titleCol = store.sheet.columns[0];
      if (titleCol) store.setCell(createdId, titleCol.id, title);
      store.setCell(createdId, board.groupBy.id, valueForLane(laneKey, board.groupBy));
      if (board.swimlaneBy && swimKey !== UNCATEGORIZED) {
        store.setCell(createdId, board.swimlaneBy.id, valueForLane(swimKey, board.swimlaneBy));
      }
      store.select(createdId, store.selection.columnId);
    });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const k = boardKeyAction(e.nativeEvent);
    if (!k) return;
    const card = (e.target as HTMLElement).closest<HTMLElement>("[data-card]");
    e.preventDefault();
    if (!card) {
      useNoticeStore.getState().show("Tab to a card first — then this key moves it a lane.", { tone: "refusal", undoAfter: null });
      return;
    }
    const [swim, rowId] = (card.dataset.card ?? "").split("|");
    refocus.current = `${swim}|${rowId}`;
    void conductor.dispatch(k.action, { ...k.params, rowId }).then((r) => {
      const err = r.ok ? (r.result as { error?: unknown } | null)?.error : r.error;
      if (typeof err === "string") useNoticeStore.getState().show(err, { tone: "refusal", undoAfter: null });
    });
  };

  const moveKeys = [shortcutLabel("board.moveCard", { step: -1 }), shortcutLabel("board.moveCard", { step: 1 })]
    .filter(Boolean)
    .map((l) => l!.replace(/ \(Board\)$/, ""))
    .join(" / ");
  const keysHint = moveKeys ? `${moveKeys} moves the card a lane left or right — never its dates.` : "";

  return (
    <div ref={rootRef} data-surface="board" onKeyDown={onKeyDown} style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "6px 10px",
          borderBottom: "1px solid var(--border)",
          flex: "0 0 auto",
          fontSize: 11,
          color: "var(--text-dim)",
          flexWrap: "wrap",
        }}
      >
        <span>Lanes</span>
        <Select
          ariaLabel="Group by"
          value={effectiveGroupById}
          onChange={(v) => setLanesBy(v)}
          options={groupable.map((c) => ({ value: c.id, label: c.name }))}
        />
        <span>Swimlanes</span>
        <Select
          ariaLabel="Swimlane column"
          value={byPeople ? PEOPLE_SWIMLANES : effectiveSwimlaneId}
          onChange={(v) => setSwimlanesBy(v)}
          options={[
            { value: "", label: "— none —" },
            { value: PEOPLE_SWIMLANES, label: "People (who is assigned)" },
            ...groupable.filter((c) => c.id !== effectiveGroupById).map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
        <details style={{ position: "relative" }}>
          <summary
            aria-label="Card fields"
            style={{
              cursor: "pointer",
              listStyle: "none",
              padding: "2px 6px",
              border: "1px solid var(--border)",
              borderRadius: 3,
              background: "var(--bg-app)",
              color: "var(--text)",
              userSelect: "none",
            }}
          >
            Fields ({effectiveFieldColumnIds.length})
          </summary>
          <div
            style={{
              position: "absolute",
              top: "100%",
              left: 0,
              marginTop: 4,
              zIndex: 20,
              minWidth: 190,
              maxHeight: 240,
              overflow: "auto",
              padding: 8,
              background: "var(--bg-panel)",
              border: "1px solid var(--border)",
              borderRadius: 4,
              boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
              <span style={{ fontSize: 10, color: "var(--text-dim)" }}>Card fields</span>
              <span style={{ flex: 1 }} />
              {boardFieldColumnIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBoardFieldColumnIds([])}
                  style={{
                    background: "none",
                    border: "1px solid var(--border)",
                    borderRadius: 3,
                    padding: "1px 5px",
                    fontSize: 10,
                    color: "var(--text-dim)",
                    cursor: "pointer",
                  }}
                >
                  Reset
                </button>
              )}
            </div>
            {candidateFieldColumns.map((col) => {
              const checked = effectiveFieldColumnIds.includes(col.id);
              return (
                <label
                  key={col.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "2px 0",
                    color: "var(--text)",
                    fontSize: 11,
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...effectiveFieldColumnIds, col.id]
                        : effectiveFieldColumnIds.filter((id) => id !== col.id);
                      setBoardFieldColumnIds(next);
                    }}
                  />
                  <span>{col.name}</span>
                </label>
              );
            })}
          </div>
        </details>
        <span style={{ flex: 1 }} />
        <button
          type="button"
          onClick={() => openPanel("rules")}
          style={{
            background: "transparent",
            border: "1px solid var(--border)",
            borderRadius: 3,
            color: "var(--text)",
            cursor: "pointer",
            font: "inherit",
            fontSize: 11,
            padding: "2px 7px",
          }}
        >
          Style…
        </button>
        <span>
          Dragging a card changes its {board.groupBy.name.toLowerCase()} — never its dates
          {byPeople ? ", and never who is on it" : ""}.{moveKeys ? ` ${moveKeys} moves the focused card.` : ""}
        </span>
      </div>

      <div style={{ flex: "1 1 auto", minHeight: 0, overflow: "auto", padding: 10 }}>
        {board.swimlanes.map((swim) => (
          <div key={swim.key || "all"} style={{ marginBottom: swim.label ? 16 : 0 }} role={swim.label ? "group" : undefined} aria-label={swim.label || undefined}>
            {swim.label && (
              <div
                style={{
                  fontSize: 12,
                  color: swim.key === NOBODY ? "var(--text-dim)" : "var(--text)",
                  margin: "0 0 6px",
                  paddingBottom: 3,
                  borderBottom: "1px solid var(--border)",
                }}
              >
                {swim.label}
              </div>
            )}
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              {swim.lanes.map((lane) => (
                <div
                  key={lane.key}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => drop(lane.key)}
                  role="group"
                  aria-label={`${lane.label}, ${lane.cards.length} card${lane.cards.length === 1 ? "" : "s"}`}
                  style={{
                    flex: "1 1 0",
                    minWidth: 150,
                    background: "var(--bg-panel)",
                    border: lane.wipExceeded ? "1px solid var(--warn, #d97706)" : "1px solid var(--border)",
                    borderRadius: 5,
                    padding: 7,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 6,
                      fontSize: 11,
                      color: lane.key === UNCATEGORIZED ? "var(--text-dim)" : "var(--text)",
                      marginBottom: 6,
                    }}
                  >
                    {(() => {
                      const laneColor =
                        board.groupBy.type === "dropdown" ? dropdownColorFor(board.groupBy, lane.key) : null;
                      return laneColor ? (
                        <span
                          data-board-lane-pill={lane.key}
                          style={{
                            background: laneColor,
                            color: contrastColor(laneColor),
                            borderRadius: 10,
                            padding: "1px 8px",
                            fontWeight: 600,
                          }}
                        >
                          {lane.label}
                        </span>
                      ) : (
                        <span>{lane.label}</span>
                      );
                    })()}
                    {editingWipLane === lane.key ? (
                      <input
                        type="number"
                        min={0}
                        aria-label={`WIP limit for ${lane.label}`}
                        autoFocus
                        value={wipDraft}
                        placeholder="max"
                        onChange={(e) => setWipDraft(e.target.value)}
                        onBlur={() => commitWipLimit(lane.key)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitWipLimit(lane.key);
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setEditingWipLane(null);
                          }
                        }}
                        style={{
                          width: 48,
                          fontSize: 10,
                          padding: "1px 4px",
                          background: "var(--bg-app)",
                          color: "var(--text)",
                          border: "1px solid var(--border)",
                          borderRadius: 3,
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        title={
                          lane.wipExceeded
                            ? `WIP limit exceeded (${lane.cards.length} of ${lane.wipLimit}) — click to change`
                            : lane.wipLimit !== null
                              ? `WIP limit ${lane.wipLimit} — click to change`
                              : "Click to set soft WIP limit"
                        }
                        aria-label={`Set WIP limit for ${lane.label}`}
                        onClick={() => {
                          setWipDraft(lane.wipLimit !== null ? String(lane.wipLimit) : "");
                          setEditingWipLane(lane.key);
                        }}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          background: "transparent",
                          border: "none",
                          padding: 0,
                          fontSize: 11,
                          fontVariantNumeric: "tabular-nums",
                          cursor: "pointer",
                          color: lane.wipExceeded ? "var(--warn, #d97706)" : "var(--text-dim)",
                          fontWeight: lane.wipExceeded ? 600 : 400,
                        }}
                      >
                        {lane.wipExceeded && (
                          <span aria-label="WIP limit exceeded" style={{ fontSize: 10 }}>
                            WIP
                          </span>
                        )}
                        <span>{lane.wipLimit !== null ? `${lane.cards.length}/${lane.wipLimit}` : lane.cards.length}</span>
                      </button>
                    )}
                  </div>

                  <BoardLaneCards
                    cards={lane.cards}
                    swimKey={swim.key}
                    fieldCount={effectiveFieldColumnIds.length}
                    renderCard={(card) => {
                      const own = sheet.barOverrides[card.rowId];
                      const rowFmt =
                        sheet.formatRules.length || own
                          ? resolveFormat(sheet.formatRules, card.rowId, readFormat, undefined, own, activeViewId).format
                          : {};
                      const cellFmt =
                        sheet.formatRules.length || own
                          ? resolveFormat(sheet.formatRules, card.rowId, readFormat, sheet.columns[0]?.id, own, activeViewId).format
                          : {};
                      const stripe = rowFmt.barFill ? flattenFill(rowFmt.barFill) : null;
                      const baseBorder =
                        card.rowId === selection.rowId
                          ? "1px solid var(--text)"
                          : rowFmt.barStroke
                            ? `${rowFmt.barStrokeWidth ?? 1}px solid ${rowFmt.barStroke}`
                            : "1px solid var(--border)";
                      return (
                      <div
                        key={card.rowId}
                        data-card={`${swim.key}|${card.rowId}`}
                        role="button"
                        tabIndex={0}
                        aria-describedby={keysHintId}
                        draggable
                        onDragStart={() => setDragging(card.rowId)}
                        onDragEnd={() => setDragging(null)}
                        onClick={() => select(card.rowId as never, selection.columnId)}
                        onFocus={() => {
                          if (useSheetStore.getState().selection.rowId !== card.rowId) select(card.rowId as never, selection.columnId);
                        }}
                        style={{
                          background: cellFmt.background ?? "var(--bg-app)",
                          border: baseBorder,
                          ...(stripe ? { borderLeft: `4px solid ${stripe}` } : {}),
                          borderRadius: rowFmt.barCornerRadius !== undefined ? Math.min(12, rowFmt.barCornerRadius) : 4,
                          padding: "5px 7px",
                          marginBottom: 5,
                          cursor: "grab",
                          opacity: dragging === card.rowId ? 0.5 : (rowFmt.barOpacity ?? 1),
                          boxShadow: rowFmt.barShadow ? "0 2px 6px rgba(0,0,0,0.28)" : undefined,
                        }}
                      >
                        <div
                          style={{
                            fontSize: 12,
                            color: cellFmt.textColor ?? "var(--text)",
                            fontWeight: cellFmt.bold ? 700 : 400,
                            fontStyle: cellFmt.italic ? "italic" : "normal",
                          }}
                        >
                          {card.title || <span style={HIDDEN}>Untitled task</span>}
                        </div>
                        <span data-card-where style={HIDDEN}>
                          {`, in ${lane.label}${swim.label ? `, ${swim.label}` : ""}.`}
                        </span>
                        {card.fields.map((f) => (
                          <div key={f.label} style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
                            {f.label}: {f.value}
                          </div>
                        ))}
                        {card.alsoWith && (
                          <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>Also with: {card.alsoWith.join(", ")}</div>
                        )}
                      </div>
                      );
                    }}
                  />
                  {addingLane && addingLane.swimKey === swim.key && addingLane.laneKey === lane.key ? (
                    <input
                      type="text"
                      aria-label={`New card in ${lane.label}`}
                      autoFocus
                      placeholder="Card title…"
                      value={addTitle}
                      onChange={(e) => setAddTitle(e.target.value)}
                      onBlur={() => commitQuickAdd(swim.key, lane.key)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitQuickAdd(swim.key, lane.key);
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          setAddingLane(null);
                          setAddTitle("");
                        }
                      }}
                      style={{
                        width: "100%",
                        boxSizing: "border-box",
                        fontSize: 11,
                        padding: "4px 6px",
                        background: "var(--bg-app)",
                        color: "var(--text)",
                        border: "1px solid var(--border)",
                        borderRadius: 4,
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingLane({ swimKey: swim.key, laneKey: lane.key });
                        setAddTitle("");
                      }}
                      style={{
                        width: "100%",
                        textAlign: "left",
                        background: "transparent",
                        border: "none",
                        color: "var(--text-dim)",
                        fontSize: 11,
                        padding: "3px 4px",
                        cursor: "pointer",
                      }}
                    >
                      + Add card
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <span id={keysHintId} style={HIDDEN}>
        {keysHint}
      </span>
    </div>
  );
}

function BoardLaneCards({
  cards,
  swimKey,
  fieldCount,
  renderCard,
}: {
  cards: readonly BoardCard[];
  swimKey: string;
  fieldCount: number;
  renderCard: (card: BoardCard) => ReactNode;
}) {
  const virtualized = shouldVirtualizeLane(cards.length);
  const scrollRef = useRef<HTMLDivElement>(null);
  const est = 44 + fieldCount * 16;
  const virtualizer = useVirtualizer({
    count: virtualized ? cards.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => est,
    overscan: 8,
  });

  useEffect(() => {
    if (!virtualized) return;
    virtualizer.measure();
  }, [virtualized, cards.length, fieldCount, swimKey, virtualizer]);

  if (!virtualized) {
    return <>{cards.map((card) => renderCard(card))}</>;
  }

  const items = virtualizer.getVirtualItems();
  return (
    <div
      ref={scrollRef}
      data-virtual-lane="true"
      style={{
        maxHeight: "65vh",
        overflowY: "auto",
        position: "relative",
      }}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: "relative", width: "100%" }}>
        {items.map((vi) => {
          const card = cards[vi.index];
          if (!card) return null;
          return (
            <div
              key={card.rowId}
              ref={virtualizer.measureElement}
              data-index={vi.index}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${vi.start}px)`,
              }}
            >
              {renderCard(card)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Read by a screen reader, not drawn — the Calendar's hidden keys line is the same. */
const HIDDEN: React.CSSProperties = { position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" };
