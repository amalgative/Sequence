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
import { createPortal } from "react-dom";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Column, Row, RowId, SheetId } from "../../model";
import { activeBaseline } from "../../model/baseline";
import { formatCell } from "../../model/coerce";
import { isDerivedColumn } from "../../model/column";
import { derivedCellText, summaryDurationText } from "../../model/derived";
import { formatHammockRaw } from "../../model/hammockCell";
import { formatPredecessorCell, readLinks, type SheetRef } from "../../model/predecessorCell";
import { sheetBackedReader } from "../../model/sheetBacked";
import { costOfFor } from "../../engine/cost";
import { formulaError, formulaValue } from "../../engine/formula/evaluate";
import { formulaSource } from "../../engine/formula/parse";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useCommentsStore } from "../../state/commentsStore";
import { sharedScenarioOnScreen, useSheetStore } from "../../store/sheetStore";
import {
  clampBoardCardHeight,
  clampBoardCardWidth,
  loadBoardCardLayout,
  PEOPLE_SWIMLANES,
  saveBoardCardLayout,
  useBoardViewStore,
} from "../../state/boardViewStore";
import { boardAxes } from "../../state/savedViewSettings";
import { boardKeyAction } from "../calendar/calendarKeys";
import { deleteSelectedRowsWithNotice, isDeleteItemKey, isEditableKeyTarget } from "../deleteSelectedItem";
import { selectedRowIds } from "../../store/rowSelection";
import { conductor } from "../../conductor/actions";
import { useNoticeStore } from "../../state/noticeStore";
import { shortcutLabel } from "../../keys";
import {
  buildBoard,
  canGroupBy,
  filterBoardCards,
  NOBODY,
  resolveBoardColumnSelection,
  shouldVirtualizeLane,
  sortBoardCards,
  UNCATEGORIZED,
  valueForLane,
  type BoardCard,
  type BoardDensity,
  type BoardSortBy,
} from "./layout";
import { ContextMenu, type ContextMenuItem } from "../../common/ContextMenu";
import { Select } from "../../common/Select";
import { useRowCommentsDialogStore } from "../../state/rowCommentsDialogStore";
import { ImageLightbox } from "../../common/ImageLightbox";
import { Dialog, DialogField } from "../../common/Dialog";
import { specRef } from "../../specRef";
import { makeValueReader, resolveFormat } from "../../model/formatting";
import { nextZoomFromWheel, shouldCanvasWheelZoom, wheelZoomDeltaPx } from "../zoomWheel";
import { flattenFill } from "../../model/barFill";
import {
  DROPDOWN_PILL_PALETTE,
  dropdownColorFor,
  dropdownColorsOf,
  isMultiSelectDropdown,
  parseMultiDropdown,
  valuesFor,
} from "../../model/dropdownValues";
import { addChecklistItem, type ChecklistItem } from "../../model/checklist";
import { scenarioThreadId } from "../../model/scenarioShare";
import { cellKey } from "../../model/boardLanes";
import { validateAttachmentSize } from "../../model/attachment";
import { contrastColor } from "../../theme/themes";
import { openPanel, showBoard } from "../../model/viewSurfaces";
import { useTodayIso } from "../../state/useTodayIso";
import { contactBadgeColor, contactInitials } from "../grid/contactBadge";
import { useT } from "../../i18n";
import { MoodboardView } from "./MoodboardView";
import { consumeDraggedExplorerFile, EXPLORER_DRAG_MIME, saveAttachedFile } from "../../state/fileExplorerStore";
import { usePresentationDeckStore } from "../../state/presentationDeckStore";
import { RibbonIcon, onRibbonTabListKeyDown, type RibbonIconName } from "../RibbonIcon";

type KanbanRibbonTab = "organize" | "filter" | "cards" | "export";
const KANBAN_RIBBON_TABS: readonly KanbanRibbonTab[] = ["organize", "filter", "cards", "export"];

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
  const search = useBoardViewStore((s) => s.search);
  const { t, tr } = useT();
  const setSearch = useBoardViewStore((s) => s.setSearch);
  const sortBy = useBoardViewStore((s) => s.sortBy);
  const setSortBy = useBoardViewStore((s) => s.setSortBy);
  const density = useBoardViewStore((s) => s.density);
  const setDensity = useBoardViewStore((s) => s.setDensity);
  const showCovers = useBoardViewStore((s) => s.showCovers);
  const setShowCovers = useBoardViewStore((s) => s.setShowCovers);
  const hideDates = useBoardViewStore((s) => s.hideDates);
  const setHideDates = useBoardViewStore((s) => s.setHideDates);
  const cardWidth = useBoardViewStore((s) => s.cardWidth);
  const setCardWidth = useBoardViewStore((s) => s.setCardWidth);
  const cardHeights = useBoardViewStore((s) => s.cardHeights);
  const setCardHeight = useBoardViewStore((s) => s.setCardHeight);
  const setAllCardHeights = useBoardViewStore((s) => s.setAllCardHeights);
  const resetCardSizes = useBoardViewStore((s) => s.resetCardSizes);
  const hydratedSheetRef = useRef<string | null>(null);
  const mode = useBoardViewStore((s) => s.mode);
  const setMode = useBoardViewStore((s) => s.setMode);
  const deckActive = usePresentationDeckStore((s) => s.active);
  const [resizingCard, setResizingCard] = useState<{
    rowId: string;
    startX: number;
    startY: number;
    origWidth: number;
    origHeight: number;
    previewWidth: number;
    previewHeight: number;
    movedX: boolean;
    movedY: boolean;
  } | null>(null);
  const resizingCardRef = useRef(resizingCard);
  resizingCardRef.current = resizingCard;
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number; card: BoardCard } | null>(null);
  const collapsedLanes = useBoardViewStore((s) => s.collapsedLanes);
  const toggleCollapsedLane = useBoardViewStore((s) => s.toggleCollapsedLane);
  const collapsedSwimlanes = useBoardViewStore((s) => s.collapsedSwimlanes);
  const toggleCollapsedSwimlane = useBoardViewStore((s) => s.toggleCollapsedSwimlane);
  const comments = useCommentsStore((s) => s.comments);
  const effectiveHideDates = Boolean(hideDates || !sheet.scheduleEnabled);

  const groupable = sheet.columns.filter(canGroupBy);
  const axes = boardAxes(sheet, { lanesBy, swimlanesBy });
  const byPeople = axes.swimlanes === PEOPLE_SWIMLANES;
  const { groupById: effectiveGroupById, swimlaneId: effectiveSwimlaneId } = resolveBoardColumnSelection(
    groupable.map((c) => c.id),
    axes.laneColumnId,
    byPeople ? "" : axes.swimlanes,
  );
  const [dragging, setDragging] = useState<{ rowId: string; swimKey: string; laneKey: string } | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<{ swimKey: string; laneKey: string } | null>(null);
  const [fileDropCardId, setFileDropCardId] = useState<string | null>(null);
  const [editingWipLane, setEditingWipLane] = useState<string | null>(null);
  const [wipDraft, setWipDraft] = useState<string>("");
  const [addingLane, setAddingLane] = useState<{ swimKey: string; laneKey: string } | null>(null);
  const [addTitle, setAddTitle] = useState<string>("");
  const [addingColumnLane, setAddingColumnLane] = useState(false);
  const [newLaneName, setNewLaneName] = useState("");
  const [newLaneColor, setNewLaneColor] = useState<string>(DROPDOWN_PILL_PALETTE[0]);
  const [editingLaneKey, setEditingLaneKey] = useState<string | null>(null);
  const [laneRenameDraft, setLaneRenameDraft] = useState("");
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [cardTitleDraft, setCardTitleDraft] = useState("");
  const [previewCover, setPreviewCover] = useState<{ title: string; src: string } | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [compTitle, setCompTitle] = useState("");
  const [compLaneKey, setCompLaneKey] = useState("");
  const [compTags, setCompTags] = useState<string[]>([]);
  const [compChecklist, setCompChecklist] = useState("");
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [criticalOnly, setCriticalOnly] = useState(false);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [boardLinkedOnly, setBoardLinkedOnly] = useState(false);
  const [approvedOnly, setApprovedOnly] = useState(false);
  const [reviseOnly, setReviseOnly] = useState(false);
  const [submittalsOnly, setSubmittalsOnly] = useState(false);
  const [kanbanTab, setKanbanTab] = useState<KanbanRibbonTab>("organize");
  const [ribbonCollapsed, setRibbonCollapsed] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [fieldsAnchor, setFieldsAnchor] = useState<{ top: number; left: number } | null>(null);
  const fieldsBtnRef = useRef<HTMLButtonElement>(null);
  const fieldsPopoverRef = useRef<HTMLDivElement>(null);
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [bulkOwnerDraft, setBulkOwnerDraft] = useState<string>("");
  const shiftAnchorRef = useRef<string | null>(null);
  const refocus = useRef<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const boardScrollRef = useRef<HTMLDivElement>(null);
  const [kanbanZoom, setKanbanZoom] = useState(1);
  const [spacePanHeld, setSpacePanHeld] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const panDragRef = useRef<{
    startX: number;
    startY: number;
    origScrollLeft: number;
    origScrollTop: number;
  } | null>(null);
  const keysHintId = useId();

  useEffect(() => {
    if (kanbanTab !== "cards" || ribbonCollapsed) {
      setFieldsOpen(false);
    }
  }, [kanbanTab, ribbonCollapsed]);

  useEffect(() => {
    if (!fieldsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (fieldsBtnRef.current?.contains(target) || fieldsPopoverRef.current?.contains(target)) return;
      setFieldsOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFieldsOpen(false);
        fieldsBtnRef.current?.focus();
      }
    };
    const onResize = () => setFieldsOpen(false);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [fieldsOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat && !isEditableKeyTarget(e.target)) {
        setSpacePanHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpacePanHeld(false);
    };
    const onBlur = () => setSpacePanHeld(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  useEffect(() => {
    const el = boardScrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!shouldCanvasWheelZoom(e)) return;
      e.preventDefault();
      const deltaPx = wheelZoomDeltaPx(e);
      if (deltaPx === 0) return;
      setKanbanZoom((prev) => nextZoomFromWheel(prev, deltaPx, 0.75, 1.35, 0.002));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [mode]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const p = panDragRef.current;
      const el = boardScrollRef.current;
      if (!p || !el) return;
      el.scrollLeft = Math.max(0, p.origScrollLeft - (e.clientX - p.startX));
      el.scrollTop = Math.max(0, p.origScrollTop - (e.clientY - p.startY));
    };
    const onUp = () => {
      if (panDragRef.current) {
        panDragRef.current = null;
        setIsPanning(false);
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  const validSelectedIds = useMemo(() => {
    if (selectedCardIds.length === 0) return selectedCardIds;
    const valid = new Set(sheet.rows.map((r) => String(r.id)));
    return selectedCardIds.filter((id) => valid.has(id));
  }, [selectedCardIds, sheet.rows]);

  const isCardResizing = resizingCard !== null;
  useEffect(() => {
    if (!isCardResizing) return;
    const onMove = (e: MouseEvent) => {
      const cur = resizingCardRef.current;
      if (!cur) return;
      const dx = e.clientX - cur.startX;
      const dy = e.clientY - cur.startY;
      const movedX = cur.movedX || Math.abs(dx) >= 4;
      const movedY = cur.movedY || Math.abs(dy) >= 4;
      const previewWidth = movedX ? clampBoardCardWidth(cur.origWidth + dx) : cur.origWidth;
      const previewHeight = movedY ? clampBoardCardHeight(cur.origHeight + dy) : cur.origHeight;
      setResizingCard({
        ...cur,
        movedX,
        movedY,
        previewWidth,
        previewHeight,
      });
    };
    const onUp = () => {
      const cur = resizingCardRef.current;
      if (cur) {
        if (cur.movedX) setCardWidth(cur.previewWidth);
        if (cur.movedY) setCardHeight(cur.rowId, cur.previewHeight);
      }
      setResizingCard(null);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [isCardResizing, setCardHeight, setCardWidth]);

  const effectiveCardWidth = resizingCard?.movedX ? resizingCard.previewWidth : cardWidth;
  const hasCustomCardSizes = cardWidth !== null || Object.keys(cardHeights).length > 0;
  const resizeMeasureKey = `${Object.entries(cardHeights).map(([k, v]) => `${k}:${v}`).join(",")}|${resizingCard?.rowId ?? ""}:${resizingCard?.previewHeight ?? ""}`;

  useEffect(() => {
    const sid = String(sheet.id);
    if (hydratedSheetRef.current === sid) return;
    hydratedSheetRef.current = sid;
    const st = useSheetStore.getState();
    const activeView = st.view.activeViewId
      ? st.sheet.views.find((v) => v.id === st.view.activeViewId)
      : undefined;
    if (
      activeView?.board &&
      (activeView.board.cardWidth !== undefined ||
        activeView.board.cardHeights !== undefined ||
        activeView.board.showCovers !== undefined)
    ) {
      return;
    }
    const saved = loadBoardCardLayout(sid);
    if (saved) {
      useBoardViewStore.setState({
        cardWidth: saved.cardWidth,
        cardHeights: saved.cardHeights,
        showCovers: saved.showCovers,
        collapsedLanes: saved.collapsedLanes ?? {},
        collapsedSwimlanes: saved.collapsedSwimlanes ?? {},
      });
    } else {
      useBoardViewStore.setState({
        collapsedLanes: {},
        collapsedSwimlanes: {},
      });
    }
  }, [sheet.id]);

  useEffect(() => {
    const sid = String(sheet.id);
    if (hydratedSheetRef.current !== sid) return;
    saveBoardCardLayout(sid, { cardWidth, cardHeights, showCovers, collapsedLanes, collapsedSwimlanes });
  }, [sheet.id, cardWidth, cardHeights, showCovers, collapsedLanes, collapsedSwimlanes]);

  const tagCol = useMemo(
    () => sheet.columns.find((c) => c.type === "dropdown" && isMultiSelectDropdown(c)) ?? null,
    [sheet.columns],
  );
  const ownerCol = useMemo(
    () => sheet.columns.find((c) => c.type === "contact" || /\b(owner|assignee)\b/i.test(c.name)) ?? null,
    [sheet.columns],
  );
  const ownerCellByRow = useMemo(() => {
    const map = new Map<string, string>();
    if (!ownerCol) return map;
    for (const r of sheet.rows) {
      const val = formatCell(r.cells[ownerCol.id] ?? null, ownerCol).trim();
      if (val) map.set(r.id, val);
    }
    return map;
  }, [sheet.rows, ownerCol]);
  const candidateFieldColumns = useMemo(
    () => sheet.columns.filter((c) => c.id !== effectiveGroupById && c.id !== sheet.columns[0]?.id),
    [sheet.columns, effectiveGroupById],
  );
  const effectiveFieldColumnIds = useMemo(() => {
    const valid = new Set(candidateFieldColumns.map((c) => String(c.id)));
    const configured = boardFieldColumnIds.filter((id) => valid.has(id));
    if (configured.length > 0) return configured;
    return candidateFieldColumns
      .filter((c) => {
        if (c.hidden) return false;
        if (tagCol && c.id === tagCol.id) return false;
        if (effectiveHideDates && (c.type === "date" || c.type === "duration" || c.type === "predecessors")) return false;
        return true;
      })
      .slice(0, 2)
      .map((c) => c.id);
  }, [candidateFieldColumns, boardFieldColumnIds, tagCol, effectiveHideDates]);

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

  const resourceNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of pool) map.set(String(r.id), r.name);
    return map;
  }, [pool]);
  const assigneeNameOf = useCallback(
    (id: string) => resourceNameById.get(id) ?? "Unknown resource",
    [resourceNameById],
  );
  const sharedScen = useSheetStore(sharedScenarioOnScreen);
  const commentCountByThread = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of comments) {
      if (c.deletedAt !== null || !c.rowId) continue;
      counts.set(c.rowId, (counts.get(c.rowId) ?? 0) + 1);
    }
    return counts;
  }, [comments]);
  const commentCountOf = useCallback(
    (rowId: string) => {
      const tid = sharedScen ? scenarioThreadId(sharedScen, rowId) : rowId;
      return commentCountByThread.get(tid) ?? 0;
    },
    [commentCountByThread, sharedScen],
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
        ? { assignments: sheet.assignments ?? {}, nameOf: assigneeNameOf }
        : null,
      fieldColumnIds: effectiveFieldColumnIds,
      rowIds: boardRowIds,
      wipLimits: boardWipLimits[effectiveGroupById],
      cellText,
      derived,
      todayIso,
      assignments: sheet.assignments,
      assigneeNameOf,
      commentCountOf,
      hideDates: effectiveHideDates,
      allSheets: sheets,
    });
  }, [sheet, sheets, derived, effectiveGroupById, effectiveSwimlaneId, byPeople, assigneeNameOf, commentCountOf, effectiveFieldColumnIds, boardWipLimits, cellText, todayIso, effectiveHideDates]);

  useEffect(() => {
    const want = refocus.current;
    if (!want) return;
    refocus.current = null;
    rootRef.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(want)}"]`)?.focus();
  }, [board]);

  const createStarterStatusBoard = () => {
    const starterValues = ["To Do", "In Progress", "Review", "Done"];
    const starterColors: Record<string, string> = {
      "To Do": "#475569",
      "In Progress": "#2563eb",
      Review: "#d97706",
      Done: "#16a34a",
    };
    const colId = useSheetStore.getState().addColumn("Status", "dropdown", null, {
      values: starterValues,
      colors: starterColors,
    });
    if (colId) {
      setLanesBy(colId);
      useNoticeStore.getState().show("Created Status board columns — drag cards between lanes or click + Add card.");
    }
  };

  const createDesignPhaseBoard = () => {
    const phaseValues = ["Pre-Design", "SD (30%)", "DD (60%)", "CD (90%)", "IFC (100%)", "CA / Field"];
    const phaseColors: Record<string, string> = {
      "Pre-Design": "#64748b",
      "SD (30%)": "#2563eb",
      "DD (60%)": "#7c3aed",
      "CD (90%)": "#d97706",
      "IFC (100%)": "#16a34a",
      "CA / Field": "#0d9488",
    };
    const colId = useSheetStore.getState().addColumn("Phase", "dropdown", null, {
      values: phaseValues,
      colors: phaseColors,
    });
    if (colId) {
      setLanesBy(colId);
      useNoticeStore.getState().show("Created Design Phase lanes (Pre-Design · 30% SD · 60% DD · 90% CD · 100% IFC · CA).");
    }
  };

  const openStudioBoardLink = (targetSheetId: string, targetRowId: string) => {
    const live = useSheetStore.getState();
    if (targetSheetId !== live.sheet.id) {
      live.switchSheet(targetSheetId as SheetId);
    }
    setMode("moodboard");
    showBoard();
    useSheetStore.getState().select(targetRowId as RowId, null);
  };

  if (mode === "moodboard") {
    return <MoodboardView mode={mode} onChangeMode={setMode} />;
  }

  if (groupable.length === 0) {
    return (
      <div
        data-surface="board"
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
          padding: 32,
          textAlign: "center",
          gap: 12,
          color: "var(--text-dim)",
          fontSize: 13,
        }}
      >
        <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text)" }}>Set up a Board for this sheet</div>
        <div style={{ maxWidth: 420, lineHeight: 1.6 }}>
          A board groups cards by a dropdown, contact, symbol, or checkbox column{specRef("§6.3")}. Start with standard status lanes in one click, or add any dropdown column in the grid.
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
          <button
            type="button"
            data-testid="create-status-board-btn"
            onClick={createStarterStatusBoard}
            style={{
              padding: "7px 14px",
              borderRadius: 5,
              border: "1px solid var(--accent)",
              background: "var(--accent)",
              color: "var(--accent-fg)",
              fontWeight: 600,
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            Create Status Board (To Do · In Progress · Review · Done)
          </button>
          <button
            type="button"
            data-testid="create-design-board-btn"
            onClick={createDesignPhaseBoard}
            style={{
              padding: "7px 14px",
              borderRadius: 5,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              fontWeight: 600,
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            Create Design Phase Board (SD · DD · CD · IFC · CA)
          </button>
          <button
            type="button"
            data-testid="create-kanban-sheet-btn"
            onClick={() => void conductor.dispatch("project.addKanbanSheet", {})}
            style={{
              padding: "7px 14px",
              borderRadius: 5,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              fontWeight: 600,
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            New Kanban Sheet (no dates)
          </button>
          <button
            type="button"
            data-board-mode="moodboard"
            onClick={() => setMode("moodboard")}
            style={{
              padding: "7px 14px",
              borderRadius: 5,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              fontWeight: 600,
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            Open as Design Board
          </button>
        </div>
      </div>
    );
  }
  if (!board) return null;

  const drop = (swimKey: string, laneKey: string) => {
    setDragOverTarget(null);
    if (!dragging) return;
    // ⚠ §6.3: moves change grouping values only — NEVER dates.
    const nextLaneVal = valueForLane(laneKey, board.groupBy);
    const shouldMoveSwimlane = Boolean(board.swimlaneBy && !board.swimlaneByPeople && swimKey !== dragging.swimKey);
    if (shouldMoveSwimlane && board.swimlaneBy) {
      useSheetStore.getState().runAsOneStep(() => {
        const st = useSheetStore.getState();
        st.setCell(dragging.rowId as never, board.groupBy.id as never, nextLaneVal);
        st.setCell(dragging.rowId as never, board.swimlaneBy!.id as never, valueForLane(swimKey, board.swimlaneBy!));
      });
    } else {
      setCell(dragging.rowId as never, board.groupBy.id as never, nextLaneVal);
    }
    setDragging(null);
  };

  const canManageDropdownLanes = board.groupBy.type === "dropdown" && !board.groupBy.system;

  const commitAddDropdownLane = () => {
    const label = newLaneName.trim();
    setAddingColumnLane(false);
    setNewLaneName("");
    if (!label || !canManageDropdownLanes) return;
    const existing = valuesFor(board.groupBy);
    const colors = { ...dropdownColorsOf(board.groupBy), [label]: newLaneColor };
    useSheetStore.getState().setColumnValues(board.groupBy.id, [...existing, label], { colors });
  };

  const commitRenameLane = (oldKey: string) => {
    const nextName = laneRenameDraft.trim();
    setEditingLaneKey(null);
    if (!nextName || nextName === oldKey || !canManageDropdownLanes) return;
    const oldValues = valuesFor(board.groupBy);
    const nextValues = oldValues.map((v) => (v === oldKey ? nextName : v));
    if (!nextValues.includes(nextName)) nextValues.push(nextName);
    const oldColors = { ...dropdownColorsOf(board.groupBy) };
    if (oldColors[oldKey]) {
      oldColors[nextName] = oldColors[oldKey];
      delete oldColors[oldKey];
    }
    useSheetStore.getState().runAsOneStep(() => {
      const st = useSheetStore.getState();
      st.setColumnValues(board.groupBy.id, nextValues, { colors: oldColors });
      for (const r of st.sheet.rows) {
        if (cellKey(r.cells[board.groupBy.id], board.groupBy) === oldKey) {
          st.setCell(r.id, board.groupBy.id, nextName);
        }
      }
    });
  };

  const setLaneColor = (laneKey: string, color: string) => {
    if (!canManageDropdownLanes) return;
    const existing = valuesFor(board.groupBy);
    const list = existing.includes(laneKey) ? existing : [...existing, laneKey];
    const colors = { ...dropdownColorsOf(board.groupBy), [laneKey]: color };
    useSheetStore.getState().setColumnValues(board.groupBy.id, list, { colors });
  };

  const commitCardRename = (rowId: string) => {
    const nextTitle = cardTitleDraft.trim();
    setEditingCardId(null);
    const titleCol = sheet.columns[0];
    if (titleCol && nextTitle) {
      setCell(rowId as never, titleCol.id, nextTitle);
    }
  };

  const dropFilesOnCard = async (e: React.DragEvent, rowId: string) => {
    const files = e.dataTransfer?.files;
    const hasExplorer = Array.from(e.dataTransfer?.types ?? []).includes(EXPLORER_DRAG_MIME);
    if ((!files || files.length === 0) && !hasExplorer) return;
    e.preventDefault();
    e.stopPropagation();
    setFileDropCardId(null);
    if (hasExplorer) {
      const explorerItem = consumeDraggedExplorerFile();
      if (explorerItem) {
        const check = validateAttachmentSize(explorerItem.size);
        if ("error" in check) {
          useNoticeStore.getState().show(check.error, { tone: "refusal", undoAfter: null });
          return;
        }
        try {
          const dataUrl = await explorerItem.readDataUrl();
          await conductor.dispatch("row.attachFile", {
            rowId,
            name: explorerItem.name,
            mime: explorerItem.mime,
            bytes: explorerItem.size,
            dataUrl,
          });
          useNoticeStore.getState().show(`Attached ${explorerItem.name} to card.`);
        } catch (err) {
          useNoticeStore.getState().show(String(err), { tone: "refusal", undoAfter: null });
        }
        return;
      }
    }
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      const check = validateAttachmentSize(file.size);
      if ("error" in check) {
        useNoticeStore.getState().show(check.error, { tone: "refusal", undoAfter: null });
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        void conductor.dispatch("row.attachFile", {
          rowId,
          name: file.name,
          mime: file.type || "application/octet-stream",
          bytes: file.size,
          dataUrl: String(reader.result ?? ""),
        });
      };
      reader.readAsDataURL(file);
    }
    useNoticeStore.getState().show(`Attaching ${files.length} file${files.length === 1 ? "" : "s"} to card…`);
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
    if (isDeleteItemKey(e.nativeEvent) && !useSheetStore.getState().editing && !isEditableKeyTarget(e.target, "[data-card]")) {
      const card = (e.target as HTMLElement).closest<HTMLElement>("[data-card]");
      const cardRowId = card?.dataset.card?.split("|")[1];
      const store = useSheetStore.getState();
      const ids = cardRowId ? [cardRowId] : selectedRowIds(store.selection, store.sheet.rows.map((r) => String(r.id)));
      if (ids.length > 0) {
        e.preventDefault();
        void deleteSelectedRowsWithNotice(ids);
        return;
      }
    }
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
  const activeFilterCount =
    (criticalOnly ? 1 : 0) +
    (overdueOnly ? 1 : 0) +
    (assignedOnly ? 1 : 0) +
    (boardLinkedOnly ? 1 : 0) +
    (approvedOnly ? 1 : 0) +
    (reviseOnly ? 1 : 0) +
    (submittalsOnly ? 1 : 0) +
    (activeTagFilter ? 1 : 0) +
    (search.trim() ? 1 : 0);
  const clearAllFilters = () => {
    setCriticalOnly(false);
    setOverdueOnly(false);
    setAssignedOnly(false);
    setBoardLinkedOnly(false);
    setApprovedOnly(false);
    setReviseOnly(false);
    setSubmittalsOnly(false);
    setActiveTagFilter(null);
    setSearch("");
  };

  return (
    <div ref={rootRef} data-surface="board" onKeyDown={onKeyDown} style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      {!deckActive && (
      <div data-board-ribbon="true" data-ribbon-open={!ribbonCollapsed ? "true" : "false"}>
        <div data-ribbon-tabs="true">
          <div data-ribbon-strip-item="true">
            <div
              role="group"
              aria-label={tr("Board mode")}
              data-board-mode-toggle
              style={{
                display: "inline-flex",
                border: "1px solid var(--border)",
                borderRadius: 4,
                overflow: "hidden",
              }}
            >
              <button
                type="button"
                data-board-mode="kanban"
                data-ribbon-mode-btn=""
                aria-pressed={true}
                onClick={() => setMode("kanban")}
              >
                <RibbonIcon name="kanban" size={12} />
                <span>{tr("Kanban")}</span>
              </button>
              <button
                type="button"
                data-board-mode="moodboard"
                data-ribbon-mode-btn=""
                aria-pressed={false}
                onClick={() => setMode("moodboard")}
              >
                <RibbonIcon name="designBoard" size={12} />
                <span>{tr("Design Board")}</span>
              </button>
            </div>
          </div>
          <div
            role="tablist"
            aria-label={tr("Board ribbon")}
            data-ribbon-tablist="true"
            onKeyDown={(e) =>
              onRibbonTabListKeyDown(e, KANBAN_RIBBON_TABS, kanbanTab, (next) => {
                setKanbanTab(next);
                setRibbonCollapsed(false);
              })
            }
          >
            {(
              [
                ["organize", tr("Organize"), "organize", 0],
                ["filter", tr("Filter"), "filter", activeFilterCount],
                ["cards", tr("Cards"), "cards", 0],
                ["export", tr("Export"), "export", 0],
              ] as readonly [KanbanRibbonTab, string, RibbonIconName, number][]
            ).map(([id, label, icon, badge]) => {
              const isOpen = !ribbonCollapsed && kanbanTab === id;
              const isRemembered = ribbonCollapsed && kanbanTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  data-ribbon-tab={id}
                  data-ribbon-remembered={isRemembered ? "true" : undefined}
                  aria-selected={isOpen}
                  onClick={() => {
                    if (isOpen) {
                      setRibbonCollapsed(true);
                    } else {
                      setKanbanTab(id);
                      setRibbonCollapsed(false);
                    }
                  }}
                >
                  <RibbonIcon name={icon} />
                  <span>{label}</span>
                  {badge > 0 && <span data-ribbon-badge="true">{badge}</span>}
                  {isOpen && <span data-ribbon-tab-flag="true" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          <span style={{ flex: 1 }} />
          <div data-ribbon-strip-item="true">
            {activeFilterCount > 0 && (ribbonCollapsed || kanbanTab !== "filter") && (
              <button
                type="button"
                data-ribbon-btn="pill"
                data-active="true"
                data-board-filter-summary
                onClick={() => {
                  setKanbanTab("filter");
                  setRibbonCollapsed(false);
                }}
              >
                <RibbonIcon name="filter" size={11} />
                <span>{tr("Filter")}: {activeFilterCount}</span>
              </button>
            )}
            {activeFilterCount > 0 && (ribbonCollapsed || kanbanTab !== "filter") && (
              <button
                type="button"
                data-ribbon-btn=""
                data-board-filter-clear
                onClick={clearAllFilters}
              >
                <RibbonIcon name="clear" size={11} />
                <span>{tr("Clear")}</span>
              </button>
            )}
            <button
              type="button"
              data-ribbon-btn="primary"
              data-board-new-card
              onClick={() => {
                setCompTitle("");
                setCompLaneKey(board.laneKeys[0] ?? UNCATEGORIZED);
                setCompTags([]);
                setCompChecklist("");
                setComposerOpen(true);
              }}
            >
              <RibbonIcon name="plus" size={12} />
              <span>{t("board.addCard").replace(/^\+\s*/, "")}</span>
            </button>
            <button
              type="button"
              data-ribbon-collapse
              aria-expanded={!ribbonCollapsed}
              title={ribbonCollapsed ? tr("Expand ribbon") : tr("Collapse ribbon")}
              aria-label={ribbonCollapsed ? tr("Expand ribbon") : tr("Collapse ribbon")}
              onClick={() => setRibbonCollapsed((v) => !v)}
            >
              <RibbonIcon name={ribbonCollapsed ? "chevronDown" : "chevronUp"} size={12} />
            </button>
          </div>
        </div>
        {!ribbonCollapsed && (
          <div
            key={kanbanTab}
            data-ribbon-tray="true"
            role="tabpanel"
            aria-label={tr(kanbanTab === "organize" ? "Organize" : kanbanTab === "filter" ? "Filter" : kanbanTab === "cards" ? "Cards" : "Export")}
          >
            {kanbanTab === "organize" && (
              <>
                <div data-ribbon-group="true">
                  <div data-ribbon-group-controls="true">
                    <span style={{ color: "var(--text-dim)" }}>{tr("Lanes")}</span>
                    <Select
                      ariaLabel="Group by"
                      value={effectiveGroupById}
                      onChange={(v) => setLanesBy(v)}
                      options={groupable.map((c) => ({ value: c.id, label: c.name }))}
                    />
                    <span style={{ color: "var(--text-dim)" }}>{tr("Swimlanes")}</span>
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
                  </div>
                  <div data-ribbon-group-label="true">{tr("Grouping")}</div>
                </div>
                <div data-ribbon-group="true">
                  <div data-ribbon-group-controls="true">
                    <Select
                      ariaLabel="Sort cards"
                      value={effectiveHideDates && (sortBy === "start" || sortBy === "finish") ? "sheet" : sortBy}
                      onChange={(v) => setSortBy(v as BoardSortBy)}
                      options={[
                        { value: "sheet", label: "Sort: Sheet order" },
                        ...(!effectiveHideDates
                          ? [
                              { value: "start", label: "Sort: Start date" },
                              { value: "finish", label: "Sort: Finish date" },
                            ]
                          : []),
                        { value: "percent", label: "Sort: % Complete" },
                        { value: "title", label: "Sort: Title" },
                      ]}
                    />
                  </div>
                  <div data-ribbon-group-label="true">{tr("Order")}</div>
                </div>
                <div data-ribbon-group="true">
                  <div data-ribbon-group-controls="true">
                    <button
                      type="button"
                      data-ribbon-btn=""
                      data-board-collapse-all
                      onClick={() => {
                        const anyExpanded = board.laneKeys.some((k) => !collapsedLanes[k]);
                        useBoardViewStore.setState({
                          collapsedLanes: anyExpanded
                            ? Object.fromEntries(board.laneKeys.map((k) => [k, true]))
                            : {},
                        });
                      }}
                      title="Collapse or expand all board lanes"
                    >
                      <RibbonIcon name="collapseLanes" />
                      <span>{board.laneKeys.some((k) => !collapsedLanes[k]) ? tr("Collapse lanes") : tr("Expand lanes")}</span>
                    </button>
                  </div>
                  <div data-ribbon-group-label="true">{tr("Lanes")}</div>
                </div>
              </>
            )}
            {kanbanTab === "filter" && (
              <>
                <div data-ribbon-group="true">
                  <div data-ribbon-group-controls="true">
                    <div data-ribbon-search="true">
                      <RibbonIcon name="search" size={12} />
                      <input
                        type="search"
                        aria-label="Filter board cards"
                        placeholder="Filter cards…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        style={{ width: 150 }}
                      />
                    </div>
                  </div>
                  <div data-ribbon-group-label="true">{tr("Search")}</div>
                </div>
                <div data-ribbon-group="true">
                  <div data-ribbon-group-controls="true">
                    {(
                      [
                        ["critical", tr("Critical"), criticalOnly, () => setCriticalOnly((v) => !v), !sheet.scheduleEnabled || effectiveHideDates],
                        ["overdue", tr("Overdue"), overdueOnly, () => setOverdueOnly((v) => !v), !sheet.scheduleEnabled || effectiveHideDates],
                        ["assigned", tr("Assigned"), assignedOnly, () => setAssignedOnly((v) => !v), false],
                      ] as const
                    ).map(([key, label, active, toggle, disabled]) => (
                      <button
                        key={key}
                        type="button"
                        data-ribbon-btn="pill"
                        data-board-filter={key}
                        aria-pressed={active}
                        disabled={disabled}
                        onClick={toggle}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div data-ribbon-group-label="true">{tr("Schedule")}</div>
                </div>
                <div data-ribbon-group="true">
                  <div data-ribbon-group-controls="true">
                    {(
                      [
                        ["boardLinked", tr("Board-linked"), boardLinkedOnly, () => setBoardLinkedOnly((v) => !v), false],
                        ["approved", tr("Approved"), approvedOnly, () => setApprovedOnly((v) => !v), false],
                        ["revise", tr("Revise"), reviseOnly, () => setReviseOnly((v) => !v), false],
                        ["submittals", tr("Submittals"), submittalsOnly, () => setSubmittalsOnly((v) => !v), false],
                      ] as const
                    ).map(([key, label, active, toggle, disabled]) => (
                      <button
                        key={key}
                        type="button"
                        data-ribbon-btn="pill"
                        data-board-filter={key}
                        aria-pressed={active}
                        disabled={disabled}
                        onClick={toggle}
                      >
                        {label}
                      </button>
                    ))}
                    {activeTagFilter && (
                      <button
                        type="button"
                        data-ribbon-btn="pill"
                        data-active="true"
                        data-board-active-tag-filter
                        aria-label={`Clear tag filter ${activeTagFilter}`}
                        onClick={() => setActiveTagFilter(null)}
                      >
                        <span>Tag: {activeTagFilter}</span>
                        <RibbonIcon name="clear" size={10} />
                      </button>
                    )}
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        data-ribbon-btn=""
                        data-board-filter-clear
                        onClick={clearAllFilters}
                      >
                        <RibbonIcon name="clear" size={11} />
                        <span>{tr("Clear")}</span>
                      </button>
                    )}
                  </div>
                  <div data-ribbon-group-label="true">{tr("Studio")}</div>
                </div>
              </>
            )}
            {kanbanTab === "cards" && (
              <>
                <div data-ribbon-group="true">
                  <div data-ribbon-group-controls="true">
                    <button
                      type="button"
                      ref={fieldsBtnRef}
                      data-ribbon-btn=""
                      data-board-fields-toggle
                      aria-label="Card fields"
                      aria-expanded={fieldsOpen}
                      aria-haspopup="dialog"
                      onClick={() => {
                        if (fieldsOpen) {
                          setFieldsOpen(false);
                          return;
                        }
                        const r = fieldsBtnRef.current?.getBoundingClientRect();
                        if (r) {
                          setFieldsAnchor({
                            top: r.bottom + 4,
                            left: Math.max(8, Math.min(r.left, window.innerWidth - 210)),
                          });
                        }
                        setFieldsOpen(true);
                      }}
                    >
                      <RibbonIcon name="cards" />
                      <span>Fields ({effectiveFieldColumnIds.length})</span>
                    </button>
                    {fieldsOpen && fieldsAnchor && createPortal(
                      <div
                        ref={fieldsPopoverRef}
                        className="uisel-popup"
                        data-board-fields-popover
                        role="dialog"
                        aria-label="Card fields"
                        style={{
                          position: "fixed",
                          top: fieldsAnchor.top,
                          left: fieldsAnchor.left,
                          minWidth: 196,
                          padding: 8,
                          borderRadius: 4,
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
                      </div>,
                      document.body,
                    )}
                    <button
                      type="button"
                      data-ribbon-btn=""
                      data-board-dates-toggle
                      disabled={!sheet.scheduleEnabled}
                      aria-pressed={!effectiveHideDates}
                      onClick={() => setHideDates(!hideDates)}
                      title={
                        !sheet.scheduleEnabled
                          ? "This sheet has scheduling turned off (no dates)"
                          : effectiveHideDates
                            ? "Simple Kanban mode: dates hidden (click to show due dates)"
                            : "Showing schedule dates (click to hide dates on cards)"
                      }
                    >
                      <RibbonIcon name="calendar" />
                      <span>{!sheet.scheduleEnabled ? "No dates" : effectiveHideDates ? "Dates: Off" : "Dates: On"}</span>
                    </button>
                    <button
                      type="button"
                      data-ribbon-btn=""
                      aria-pressed={showCovers}
                      onClick={() => setShowCovers(!showCovers)}
                      title="Toggle image cover thumbnails on cards"
                    >
                      <RibbonIcon name="image" />
                      <span>Covers</span>
                    </button>
                  </div>
                  <div data-ribbon-group-label="true">{tr("Content")}</div>
                </div>
                <div data-ribbon-group="true">
                  <div data-ribbon-group-controls="true">
                    <Select
                      ariaLabel="Card density"
                      value={density}
                      onChange={(v) => setDensity(v as BoardDensity)}
                      options={[
                        { value: "compact", label: "Compact" },
                        { value: "comfortable", label: "Normal" },
                        { value: "detailed", label: "Detailed" },
                      ]}
                    />
                    <span data-board-card-width>
                      <Select
                        ariaLabel={tr("Card width")}
                        value={cardWidth === null ? "" : String(cardWidth)}
                        onChange={(v) => setCardWidth(v ? Number(v) : null)}
                        options={[
                          { value: "", label: tr("Width: Auto") },
                          { value: "210", label: tr("Width: Narrow (210px)") },
                          { value: "280", label: tr("Width: Medium (280px)") },
                          { value: "360", label: tr("Width: Wide (360px)") },
                          { value: "440", label: tr("Width: Extra wide (440px)") },
                          ...(cardWidth !== null && ![210, 280, 360, 440].includes(cardWidth)
                            ? [{ value: String(cardWidth), label: `${tr("Width")}: ${cardWidth}px` }]
                            : []),
                        ]}
                      />
                    </span>
                    {hasCustomCardSizes && (
                      <button
                        type="button"
                        data-ribbon-btn=""
                        data-board-reset-card-sizes
                        onClick={resetCardSizes}
                        title={tr("Reset custom card widths and heights")}
                      >
                        <RibbonIcon name="reset" size={12} />
                        <span>{tr("Reset sizes")}</span>
                      </button>
                    )}
                    {kanbanZoom !== 1 && (
                      <button
                        type="button"
                        data-ribbon-btn=""
                        data-board-zoom-reset
                        onClick={() => setKanbanZoom(1)}
                        title={tr("Reset board zoom")}
                      >
                        <span>{Math.round(kanbanZoom * 100)}%</span>
                      </button>
                    )}
                  </div>
                  <div data-ribbon-group-label="true">{tr("Sizing")}</div>
                </div>
                <div data-ribbon-group="true">
                  <div data-ribbon-group-controls="true">
                    <button
                      type="button"
                      data-ribbon-btn=""
                      onClick={() => openPanel("rules")}
                    >
                      <RibbonIcon name="style" />
                      <span>Style…</span>
                    </button>
                  </div>
                  <div data-ribbon-group-label="true">{tr("Format")}</div>
                </div>
              </>
            )}
            {kanbanTab === "export" && (
              <>
                <div data-ribbon-group="true">
                  <div data-ribbon-group-controls="true">
                    <button
                      type="button"
                      data-ribbon-btn=""
                      data-board-export-csv
                      onClick={async () => {
                        const r = await conductor.dispatch("board.exportCsv", {
                          search: search.trim() || undefined,
                          criticalOnly,
                          overdueOnly,
                          assignedOnly,
                          tag: activeTagFilter,
                          today: todayIso,
                        });
                        const res = (r.ok ? r.result : { error: r.error }) as { csv?: string; error?: string };
                        if (!res.csv) {
                          useNoticeStore.getState().show(res.error ?? "Board CSV export failed.", { tone: "refusal", undoAfter: null });
                          return;
                        }
                        const stem = (sheet.name || "board").replace(/[^\w-]+/g, "_") || "board";
                        const fileName = `${stem}-board.csv`;
                        const bytes = new TextEncoder().encode(res.csv);
                        let bin = "";
                        for (const b of bytes) bin += String.fromCharCode(b);
                        await saveAttachedFile(fileName, `data:text/csv;charset=utf-8;base64,${btoa(bin)}`, "text/csv;charset=utf-8");
                        useNoticeStore.getState().show(`Saved ${fileName}`);
                      }}
                    >
                      <RibbonIcon name="csv" />
                      <span>{tr("CSV…")}</span>
                    </button>
                    <button
                      type="button"
                      data-ribbon-btn=""
                      data-board-export-pdf
                      onClick={async () => {
                        const r = await conductor.dispatch("board.exportPdf", {
                          search: search.trim() || undefined,
                          criticalOnly,
                          overdueOnly,
                          assignedOnly,
                          tag: activeTagFilter,
                          today: todayIso,
                        });
                        const res = (r.ok ? r.result : { error: r.error }) as { pdfBase64?: string; error?: string };
                        if (!res.pdfBase64) {
                          useNoticeStore.getState().show(res.error ?? "Board PDF export failed.", { tone: "refusal", undoAfter: null });
                          return;
                        }
                        const stem = (sheet.name || "board").replace(/[^\w-]+/g, "_") || "board";
                        const fileName = `${stem}-board.pdf`;
                        await saveAttachedFile(fileName, `data:application/pdf;base64,${res.pdfBase64}`, "application/pdf");
                        useNoticeStore.getState().show(`Saved ${fileName}`);
                      }}
                    >
                      <RibbonIcon name="pdf" />
                      <span>{tr("PDF…")}</span>
                    </button>
                  </div>
                  <div data-ribbon-group-label="true">{tr("Export")}</div>
                </div>
                <div data-ribbon-group="true" style={{ flex: "1 1 160px", minWidth: 0 }}>
                  <div data-ribbon-group-controls="true" style={{ minWidth: 0, width: "100%" }}>
                    <span
                      title={`Drag cards to move lanes (dates stay unchanged)${moveKeys ? ` · ${moveKeys}` : ""}`}
                      style={{
                        fontSize: 11,
                        color: "var(--text-dim)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        maxWidth: "100%",
                        display: "block",
                      }}
                    >
                      Drag cards to move lanes (dates stay unchanged){moveKeys ? ` · ${moveKeys}` : ""}
                    </span>
                  </div>
                  <div data-ribbon-group-label="true">{tr("Shortcuts")}</div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
      )}

      {!deckActive && validSelectedIds.length >= 2 && (
        <div
          data-board-bulk-bar
          role="region"
          aria-label="Bulk card actions"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
            padding: "5px 10px",
            borderBottom: "1px solid var(--border)",
            background: "color-mix(in srgb, var(--accent) 10%, var(--bg-panel))",
            fontSize: 11,
          }}
        >
          <span style={{ fontWeight: 600 }}>{t("board.selectedCount", { count: validSelectedIds.length })}</span>
          <Select
            ariaLabel={t("board.moveToLane")}
            value=""
            onChange={(laneKey) => {
              if (!laneKey) return;
              const nextVal = valueForLane(laneKey, board.groupBy);
              useSheetStore.getState().runAsOneStep(() => {
                const st = useSheetStore.getState();
                for (const id of validSelectedIds) {
                  st.setCell(id as never, board.groupBy.id as never, nextVal);
                }
              });
            }}
            options={[
              { value: "", label: `${t("board.moveToLane")}…` },
              ...board.laneKeys.map((k) => ({ value: k, label: k === UNCATEGORIZED ? "Uncategorized" : k })),
            ]}
          />
          {tagCol && valuesFor(tagCol).length > 0 && (
            <Select
              ariaLabel="Bulk add tag"
              value=""
              onChange={(tag) => {
                if (!tag) return;
                useSheetStore.getState().runAsOneStep(() => {
                  const st = useSheetStore.getState();
                  for (const id of validSelectedIds) {
                    const row = st.sheet.rows.find((r) => String(r.id) === id);
                    if (!row) continue;
                    const existing = parseMultiDropdown(String(row.cells[tagCol.id] ?? ""));
                    if (!existing.includes(tag)) {
                      st.setCell(row.id, tagCol.id, [...existing, tag].join(", "));
                    }
                  }
                });
              }}
              options={[
                { value: "", label: "Add tag…" },
                ...valuesFor(tagCol).map((tag) => ({ value: tag, label: tag })),
              ]}
            />
          )}
          {ownerCol && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const owner = bulkOwnerDraft.trim();
                useSheetStore.getState().runAsOneStep(() => {
                  const st = useSheetStore.getState();
                  for (const id of validSelectedIds) {
                    st.setCell(id as never, ownerCol.id as never, owner);
                  }
                });
                setBulkOwnerDraft("");
              }}
              style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
            >
              <input
                type="text"
                data-board-bulk-owner
                aria-label={tr("Bulk set owner")}
                placeholder={`${tr("Set owner")}…`}
                value={bulkOwnerDraft}
                onChange={(e) => setBulkOwnerDraft(e.target.value)}
                style={{
                  fontSize: 11,
                  padding: "2px 6px",
                  width: 110,
                  background: "var(--bg-app)",
                  color: "var(--text)",
                  border: "1px solid var(--border)",
                  borderRadius: 4,
                }}
              />
              <button
                type="submit"
                data-board-bulk-owner-apply
                style={{
                  background: "transparent",
                  border: "1px solid var(--border)",
                  borderRadius: 4,
                  color: "var(--text)",
                  cursor: "pointer",
                  fontSize: 11,
                  padding: "2px 7px",
                }}
              >
                {tr("Apply")}
              </button>
            </form>
          )}
          <button
            type="button"
            onClick={() => {
              const ids = [...validSelectedIds];
              setSelectedCardIds([]);
              void deleteSelectedRowsWithNotice(ids);
            }}
            style={{
              background: "transparent",
              border: "1px solid var(--danger, #c0392b)",
              borderRadius: 4,
              color: "var(--danger, #c0392b)",
              cursor: "pointer",
              fontSize: 11,
              padding: "2px 8px",
            }}
          >
            Delete selected
          </button>
          <button
            type="button"
            onClick={() => setSelectedCardIds([])}
            style={{
              background: "transparent",
              border: "1px solid var(--border)",
              borderRadius: 4,
              color: "var(--text-dim)",
              cursor: "pointer",
              fontSize: 11,
              padding: "2px 8px",
            }}
          >
            Clear
          </button>
        </div>
      )}

      <div
        ref={boardScrollRef}
        data-board-scroll
        onMouseDownCapture={(e) => {
          const el = boardScrollRef.current;
          if (!el) return;
          if (e.button === 1 || (e.button === 0 && (e.altKey || spacePanHeld))) {
            if ((e.target as HTMLElement).closest("input, textarea, select")) return;
            e.preventDefault();
            e.stopPropagation();
            panDragRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              origScrollLeft: el.scrollLeft,
              origScrollTop: el.scrollTop,
            };
            setIsPanning(true);
          }
        }}
        onMouseDown={(e) => {
          if (e.button !== 0 || e.altKey || spacePanHeld) return;
          const target = e.target as HTMLElement;
          if (target.closest("[data-board-card], button, input, select, textarea, a, [draggable='true']")) return;
          const el = boardScrollRef.current;
          if (!el) return;
          panDragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origScrollLeft: el.scrollLeft,
            origScrollTop: el.scrollTop,
          };
          setIsPanning(true);
        }}
        style={{
          flex: "1 1 auto",
          minHeight: 0,
          overflow: "auto",
          padding: 10,
          cursor: isPanning ? "grabbing" : spacePanHeld ? "grab" : undefined,
        }}
      >
        {board.swimlanes.map((swim) => {
          const swimCollapsed = Boolean(swim.key && collapsedSwimlanes[swim.key]);
          return (
          <div key={swim.key || "all"} style={{ marginBottom: swim.label ? 16 : 0 }} role={swim.label ? "group" : undefined} aria-label={swim.label || undefined}>
            {swim.label && (
              <button
                type="button"
                onClick={() => toggleCollapsedSwimlane(swim.key)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  width: "100%",
                  textAlign: "left",
                  background: "transparent",
                  border: "none",
                  borderBottom: "1px solid var(--border)",
                  fontSize: 12,
                  fontWeight: 600,
                  color: swim.key === NOBODY ? "var(--text-dim)" : "var(--text)",
                  margin: "0 0 8px",
                  padding: "2px 0 4px",
                  cursor: "pointer",
                }}
              >
                <span style={{ fontSize: 10 }}>{swimCollapsed ? "▶" : "▼"}</span>
                <span>{swim.label}</span>
              </button>
            )}
            {!swimCollapsed && (
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              {swim.lanes.map((lane) => {
                const chipFiltered = lane.cards.filter((c) => {
                  if (activeTagFilter && !c.tags?.some((t) => t.label === activeTagFilter)) return false;
                  if (criticalOnly && !effectiveHideDates && !c.isCritical) return false;
                  if (overdueOnly && !effectiveHideDates && !c.isOverdue) return false;
                  if (assignedOnly && !(c.assignees && c.assignees.length > 0) && !ownerCellByRow.has(c.rowId)) return false;
                  if (boardLinkedOnly && !c.studioLinks?.board) return false;
                  if (approvedOnly && c.studioLinks?.board?.approval !== "approved") return false;
                  if (reviseOnly && c.studioLinks?.board?.approval !== "revise") return false;
                  if (submittalsOnly && !c.studioLinks?.submittal) return false;
                  return true;
                });
                const visibleCards = sortBoardCards(filterBoardCards(chipFiltered, search), sortBy);
                const isCollapsed = Boolean(collapsedLanes[lane.key]);
                const isDropTarget = dragOverTarget?.swimKey === swim.key && dragOverTarget?.laneKey === lane.key;
                const laneColor =
                  board.groupBy.type === "dropdown" ? dropdownColorFor(board.groupBy, lane.key) : null;
                if (isCollapsed) {
                  return (
                    <div
                      key={lane.key}
                      data-board-lane={lane.key}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverTarget({ swimKey: swim.key, laneKey: lane.key });
                      }}
                      onDragLeave={() => setDragOverTarget((prev) => (prev?.laneKey === lane.key && prev.swimKey === swim.key ? null : prev))}
                      onDrop={() => drop(swim.key, lane.key)}
                      role="group"
                      aria-label={`${lane.label}, ${visibleCards.length} card${visibleCards.length === 1 ? "" : "s"}`}
                      style={{
                        flex: "0 0 38px",
                        minHeight: 160,
                        background: isDropTarget ? "color-mix(in srgb, var(--accent) 12%, var(--bg-panel))" : "var(--bg-panel)",
                        border: isDropTarget ? "1.5px dashed var(--accent)" : "1px solid var(--border)",
                        borderRadius: 6,
                        padding: "6px 4px",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <button
                        type="button"
                        title={`Expand ${lane.label}`}
                        aria-label={`Expand ${lane.label}`}
                        onClick={() => toggleCollapsedLane(lane.key)}
                        style={{
                          background: "transparent",
                          border: "none",
                          color: "var(--text-dim)",
                          cursor: "pointer",
                          fontSize: 12,
                          padding: 2,
                        }}
                      >
                        »
                      </button>
                      <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>{visibleCards.length}</span>
                      <span
                        style={{
                          writingMode: "vertical-rl",
                          transform: "rotate(180deg)",
                          fontSize: 11,
                          fontWeight: 600,
                          color: laneColor ?? "var(--text)",
                        }}
                      >
                        {lane.label}
                      </span>
                    </div>
                  );
                }
                return (
                <div
                  key={lane.key}
                  data-board-lane={lane.key}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverTarget({ swimKey: swim.key, laneKey: lane.key });
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setDragOverTarget((prev) => (prev?.laneKey === lane.key && prev.swimKey === swim.key ? null : prev));
                    }
                  }}
                  onDrop={() => drop(swim.key, lane.key)}
                  role="group"
                  aria-label={`${lane.label}, ${visibleCards.length} card${visibleCards.length === 1 ? "" : "s"}`}
                  style={{
                    flex: effectiveCardWidth !== null ? `0 0 ${Math.round(effectiveCardWidth * kanbanZoom)}px` : `1 0 ${Math.round(210 * kanbanZoom)}px`,
                    width: effectiveCardWidth !== null ? Math.round(effectiveCardWidth * kanbanZoom) : undefined,
                    minWidth: Math.round((effectiveCardWidth ?? 210) * kanbanZoom),
                    fontSize: kanbanZoom !== 1 ? `${Math.round(kanbanZoom * 100)}%` : undefined,
                    background: isDropTarget
                      ? "color-mix(in srgb, var(--accent) 10%, var(--bg-panel))"
                      : "var(--bg-panel)",
                    color: "var(--text)",
                    border: isDropTarget
                      ? "1.5px dashed var(--accent)"
                      : lane.wipExceeded
                        ? "1px solid var(--warn, #d97706)"
                        : "1px solid var(--border)",
                    borderRadius: 6,
                    padding: 8,
                    transition: "border-color 120ms ease",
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
                      marginBottom: 8,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0, flex: 1 }}>
                      {editingLaneKey === lane.key ? (
                        <input
                          type="text"
                          autoFocus
                          aria-label={`Rename lane ${lane.label}`}
                          value={laneRenameDraft}
                          onChange={(e) => setLaneRenameDraft(e.target.value)}
                          onBlur={() => commitRenameLane(lane.key)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              commitRenameLane(lane.key);
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              setEditingLaneKey(null);
                            }
                          }}
                          style={{
                            width: "100%",
                            fontSize: 11,
                            padding: "1px 5px",
                            background: "var(--bg-app)",
                            color: "var(--text)",
                            border: "1px solid var(--accent)",
                            borderRadius: 4,
                          }}
                        />
                      ) : laneColor ? (
                        <span
                          data-board-lane-pill={lane.key}
                          onDoubleClick={() => {
                            if (canManageDropdownLanes && lane.key !== UNCATEGORIZED) {
                              setEditingLaneKey(lane.key);
                              setLaneRenameDraft(lane.label);
                            }
                          }}
                          style={{
                            background: laneColor,
                            color: contrastColor(laneColor),
                            borderRadius: 10,
                            padding: "1px 8px",
                            fontWeight: 600,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {lane.label}
                        </span>
                      ) : (
                        <span
                          onDoubleClick={() => {
                            if (canManageDropdownLanes && lane.key !== UNCATEGORIZED) {
                              setEditingLaneKey(lane.key);
                              setLaneRenameDraft(lane.label);
                            }
                          }}
                          style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                        >
                          {lane.label}
                        </span>
                      )}
                      {canManageDropdownLanes && lane.key !== UNCATEGORIZED && editingLaneKey !== lane.key && (
                        <details style={{ position: "relative" }}>
                          <summary
                            aria-label={`Lane options for ${lane.label}`}
                            title="Rename or recolor lane"
                            style={{
                              listStyle: "none",
                              cursor: "pointer",
                              color: "var(--text-dim)",
                              fontSize: 10,
                              padding: "0 3px",
                            }}
                          >
                            ✎
                          </summary>
                          <div
                            style={{
                              position: "absolute",
                              top: "100%",
                              left: 0,
                              zIndex: 20,
                              marginTop: 4,
                              padding: 8,
                              background: "var(--bg-elev)",
                              border: "1px solid var(--border)",
                              borderRadius: 5,
                              boxShadow: "0 4px 12px rgba(0,0,0,0.28)",
                              width: 156,
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLaneKey(lane.key);
                                setLaneRenameDraft(lane.label);
                              }}
                              style={{
                                width: "100%",
                                textAlign: "left",
                                background: "var(--bg-app)",
                                border: "1px solid var(--border)",
                                borderRadius: 3,
                                color: "var(--text)",
                                fontSize: 11,
                                padding: "3px 6px",
                                cursor: "pointer",
                                marginBottom: 6,
                              }}
                            >
                              Rename lane…
                            </button>
                            <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 4 }}>Lane color</div>
                            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                              {DROPDOWN_PILL_PALETTE.map((c) => (
                                <button
                                  key={c}
                                  type="button"
                                  aria-label={`Color ${c}`}
                                  onClick={() => setLaneColor(lane.key, c)}
                                  style={{
                                    width: 16,
                                    height: 16,
                                    borderRadius: "50%",
                                    border: laneColor === c ? "2px solid var(--text)" : "1px solid rgba(var(--wash-rgb), 0.25)",
                                    background: c,
                                    cursor: "pointer",
                                    padding: 0,
                                  }}
                                />
                              ))}
                            </div>
                          </div>
                        </details>
                      )}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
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
                    ) : (() => {
                      const countText = lane.wipLimit !== null ? `${visibleCards.length}/${lane.wipLimit}` : String(visibleCards.length);
                      const wipAria = lane.wipExceeded
                        ? `WIP ${countText} — Set WIP limit for ${lane.label}`
                        : `${countText} — Set WIP limit for ${lane.label}`;
                      return (
                        <button
                          type="button"
                          title={
                            lane.wipExceeded
                              ? `WIP limit exceeded (${visibleCards.length} of ${lane.wipLimit}) — click to change`
                              : lane.wipLimit !== null
                                ? `WIP limit ${lane.wipLimit} — click to change`
                                : "Click to set soft WIP limit"
                          }
                          aria-label={wipAria}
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
                            <span style={{ fontSize: 10 }}>
                              WIP
                            </span>
                          )}
                          <span>{countText}</span>
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      title={`Collapse ${lane.label}`}
                      aria-label={`Collapse ${lane.label}`}
                      onClick={() => toggleCollapsedLane(lane.key)}
                      style={{
                        background: "transparent",
                        border: "none",
                        color: "var(--text-dim)",
                        fontSize: 11,
                        padding: "0 2px",
                        cursor: "pointer",
                      }}
                    >
                      «
                    </button>
                    </div>
                  </div>

                  <BoardLaneCards
                    cards={visibleCards}
                    swimKey={swim.key}
                    fieldCount={effectiveFieldColumnIds.length}
                    density={density}
                    resizeKey={resizeMeasureKey}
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
                      const stripe = rowFmt.barFill ? flattenFill(rowFmt.barFill) : laneColor;
                      const isBulkSelected = validSelectedIds.length >= 2 && validSelectedIds.includes(card.rowId);
                      const baseBorder =
                        fileDropCardId === card.rowId
                          ? "1.5px dashed var(--accent)"
                          : card.rowId === selection.rowId || isBulkSelected
                            ? "1.5px solid var(--accent)"
                            : rowFmt.barStroke
                              ? `${rowFmt.barStrokeWidth ?? 1}px solid ${rowFmt.barStroke}`
                              : "1px solid var(--border)";
                      const showMetaRow = density !== "compact";
                      const activeCardHeight =
                        resizingCard?.rowId === card.rowId && resizingCard.movedY
                          ? resizingCard.previewHeight
                          : (cardHeights[card.rowId] ?? null);
                      return (
                      <div
                        key={card.rowId}
                        data-card={`${swim.key}|${card.rowId}`}
                        data-board-card={card.rowId}
                        data-board-card-selected={isBulkSelected ? "true" : undefined}
                        role="group"
                        tabIndex={0}
                        aria-describedby={keysHintId}
                        draggable={resizingCard?.rowId !== card.rowId}
                        onDragStart={() => setDragging({ rowId: card.rowId, swimKey: swim.key, laneKey: lane.key })}
                        onDragEnd={() => {
                          setDragging(null);
                          setDragOverTarget(null);
                        }}
                        onDragOver={(e) => {
                          const types = Array.from(e.dataTransfer?.types ?? []);
                          if (types.includes("Files") || types.includes(EXPLORER_DRAG_MIME)) {
                            e.preventDefault();
                            e.stopPropagation();
                            setFileDropCardId(card.rowId);
                          }
                        }}
                        onDragLeave={() => setFileDropCardId((prev) => (prev === card.rowId ? null : prev))}
                        onDrop={(e) => dropFilesOnCard(e, card.rowId)}
                        onMouseDown={(e) => {
                          if (e.shiftKey) {
                            shiftAnchorRef.current = String(useSheetStore.getState().selection.rowId ?? "") || null;
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          select(card.rowId as never, selection.columnId);
                          setCardMenu({ x: e.clientX, y: e.clientY, card });
                        }}
                        onClick={(e) => {
                          if (e.shiftKey || e.ctrlKey || e.metaKey) {
                            const anchor = shiftAnchorRef.current;
                            shiftAnchorRef.current = null;
                            setSelectedCardIds((prev) => {
                              const base =
                                prev.length === 0 && anchor && anchor !== card.rowId
                                  ? [anchor]
                                  : prev;
                              return base.includes(card.rowId)
                                ? base.filter((id) => id !== card.rowId)
                                : [...base, card.rowId];
                            });
                          } else {
                            setSelectedCardIds([card.rowId]);
                            select(card.rowId as never, selection.columnId);
                          }
                          if (!(e.target instanceof Element && e.target.closest("button, input, a"))) {
                            e.currentTarget.focus({ preventScroll: true });
                          }
                        }}
                        onDoubleClick={() => {
                          select(card.rowId as never, selection.columnId);
                          openPanel("detail");
                        }}
                        onFocus={() => {
                          if (useSheetStore.getState().selection.rowId !== card.rowId) select(card.rowId as never, selection.columnId);
                        }}
                        style={{
                          position: "relative",
                          boxSizing: "border-box",
                          minHeight: activeCardHeight ?? undefined,
                          display: "flex",
                          flexDirection: "column",
                          background:
                            cellFmt.background ??
                            (isBulkSelected ? "color-mix(in srgb, var(--accent) 10%, var(--bg-app))" : "var(--bg-app)"),
                          borderTop: baseBorder,
                          borderRight: baseBorder,
                          borderBottom: baseBorder,
                          borderLeft: stripe ? `4px solid ${stripe}` : baseBorder,
                          borderRadius: rowFmt.barCornerRadius !== undefined ? Math.min(12, rowFmt.barCornerRadius) : 6,
                          padding: density === "compact" ? "4px 6px" : density === "detailed" ? "8px 9px" : "6px 8px",
                          marginBottom: 6,
                          cursor: resizingCard?.rowId === card.rowId ? "nwse-resize" : "grab",
                          opacity: dragging?.rowId === card.rowId ? 0.5 : (rowFmt.barOpacity ?? 1),
                          boxShadow: rowFmt.barShadow ? "0 2px 6px rgba(0,0,0,0.28)" : "0 1px 2px rgba(0,0,0,0.08)",
                        }}
                      >
                        {showCovers && card.coverSrc && (
                          <button
                            type="button"
                            data-board-card-cover
                            title={tr("Click to preview cover image")}
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewCover({ title: card.title, src: card.coverSrc! });
                            }}
                            style={{
                              display: "block",
                              width: "100%",
                              padding: 0,
                              marginBottom: density === "compact" ? 4 : 6,
                              border: "1px solid var(--border)",
                              borderRadius: 4,
                              overflow: "hidden",
                              background: "#00000018",
                              cursor: "pointer",
                            }}
                          >
                            <img
                              src={card.coverSrc}
                              alt=""
                              style={{
                                display: "block",
                                width: "100%",
                                height: activeCardHeight
                                  ? Math.min(260, Math.max(44, Math.round(activeCardHeight * 0.45)))
                                  : density === "compact"
                                    ? 44
                                    : density === "detailed"
                                      ? 96
                                      : 68,
                                objectFit: "cover",
                              }}
                            />
                          </button>
                        )}
                        <div style={{ display: "flex", alignItems: "flex-start", gap: 4 }}>
                          {editingCardId === card.rowId ? (
                            <input
                              type="text"
                              autoFocus
                              data-board-card-title-input
                              aria-label="Edit card title"
                              value={cardTitleDraft}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setCardTitleDraft(e.target.value)}
                              onBlur={() => commitCardRename(card.rowId)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  commitCardRename(card.rowId);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  setEditingCardId(null);
                                }
                              }}
                              style={{
                                flex: 1,
                                minWidth: 0,
                                fontSize: 12,
                                padding: "1px 4px",
                                background: "var(--bg-panel)",
                                color: "var(--text)",
                                border: "1px solid var(--accent)",
                                borderRadius: 3,
                              }}
                            />
                          ) : (
                            <div
                              style={{
                                flex: 1,
                                minWidth: 0,
                                fontSize: 12,
                                lineHeight: 1.35,
                                color: cellFmt.textColor ?? "var(--text)",
                                fontWeight: cellFmt.bold ? 700 : 500,
                                fontStyle: cellFmt.italic ? "italic" : "normal",
                              }}
                            >
                              {card.isMilestone && <span title="Milestone" style={{ marginRight: 4 }}>◆</span>}
                              {card.title || <span style={HIDDEN}>Untitled task</span>}
                            </div>
                          )}
                          {density !== "compact" && editingCardId !== card.rowId && (
                            <button
                              type="button"
                              data-board-card-rename
                              aria-label="Edit card title"
                              title="Rename task"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingCardId(card.rowId);
                                setCardTitleDraft(card.title);
                              }}
                              style={{
                                background: "transparent",
                                border: "none",
                                color: "var(--text-dim)",
                                fontSize: 10,
                                padding: "0 2px",
                                cursor: "pointer",
                                opacity: 0.7,
                              }}
                            >
                              ✎
                            </button>
                          )}
                        </div>
                        <span data-card-where style={HIDDEN}>
                          {`, in ${lane.label}${swim.label ? `, ${swim.label}` : ""}.`}
                        </span>
                        {density !== "compact" && card.percentComplete !== undefined && card.percentComplete !== null && (
                          <div
                            title={`${card.percentComplete}% complete`}
                            style={{
                              marginTop: 5,
                              height: 4,
                              borderRadius: 2,
                              background: "var(--border)",
                              overflow: "hidden",
                            }}
                          >
                            <div
                              style={{
                                height: "100%",
                                width: `${card.percentComplete}%`,
                                background: card.percentComplete >= 100 ? "#16a34a" : "var(--accent)",
                              }}
                            />
                          </div>
                        )}
                        {density !== "compact" && card.tags && card.tags.length > 0 && (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 5 }}>
                            {card.tags.map((tg) => {
                              const bg = tg.color ?? "var(--bg-panel)";
                              const fg = tg.color ? contrastColor(tg.color) : "var(--text-dim)";
                              const isActiveTag = activeTagFilter === tg.label;
                              return (
                                <button
                                  key={tg.label}
                                  type="button"
                                  data-board-tag={tg.label}
                                  aria-pressed={isActiveTag}
                                  title={isActiveTag ? `Clear filter "${tg.label}"` : `Filter board by tag "${tg.label}"`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveTagFilter((prev) => (prev === tg.label ? null : tg.label));
                                  }}
                                  style={{
                                    padding: "0 6px",
                                    borderRadius: 9,
                                    fontSize: 10,
                                    fontWeight: 600,
                                    background: bg,
                                    color: fg,
                                    border: isActiveTag
                                      ? "1.5px solid var(--accent)"
                                      : tg.color
                                        ? "none"
                                        : "1px solid var(--border)",
                                    cursor: "pointer",
                                  }}
                                >
                                  {tg.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        {density !== "compact" &&
                          card.fields.slice(0, density === "detailed" ? card.fields.length : 3).map((f) => (
                            <div key={f.label} style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 3 }}>
                              {f.label}: {f.value}
                            </div>
                          ))}
                        {card.alsoWith && (
                          <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>Also with: {card.alsoWith.join(", ")}</div>
                        )}
                        {showMetaRow && (
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              flexWrap: "wrap",
                              gap: 4,
                              marginTop: 6,
                              fontSize: 10,
                            }}
                          >
                            {card.finishDate && (
                              <span
                                style={{
                                  padding: "1px 5px",
                                  borderRadius: 4,
                                  fontVariantNumeric: "tabular-nums",
                                  background: card.isOverdue
                                    ? "rgba(220, 38, 38, 0.16)"
                                    : card.isCritical
                                      ? "rgba(217, 119, 6, 0.16)"
                                      : "var(--bg-panel)",
                                  color: card.isOverdue
                                    ? "var(--danger, #dc2626)"
                                    : card.isCritical
                                      ? "var(--warn, #d97706)"
                                      : "var(--text-dim)",
                                  border: "1px solid var(--border)",
                                }}
                              >
                                {card.finishDate}
                              </span>
                            )}
                            {card.percentComplete !== undefined && card.percentComplete !== null && density === "detailed" && (
                              <span style={{ color: "var(--text-dim)", fontVariantNumeric: "tabular-nums" }}>
                                {card.percentComplete}%
                              </span>
                            )}
                            <span style={{ flex: 1 }} />
                            {card.checklist && (
                              <span
                                data-board-checklist
                                title={`Checklist: ${card.checklist.done} of ${card.checklist.total} done`}
                                style={{
                                  background:
                                    card.checklist.done === card.checklist.total
                                      ? "rgba(22, 163, 74, 0.16)"
                                      : "var(--bg-panel)",
                                  border: "1px solid var(--border)",
                                  borderRadius: 4,
                                  color: card.checklist.done === card.checklist.total ? "#16a34a" : "var(--text-dim)",
                                  fontSize: 10,
                                  fontVariantNumeric: "tabular-nums",
                                  padding: "0 4px",
                                }}
                              >
                                ✓ {card.checklist.done}/{card.checklist.total}
                              </span>
                            )}
                            {(card.attachmentCount ?? 0) > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  select(card.rowId as never, selection.columnId);
                                  openPanel("detail");
                                }}
                                title={`${card.attachmentCount} attachment(s)`}
                                style={{
                                  background: "var(--bg-panel)",
                                  border: "1px solid var(--border)",
                                  borderRadius: 4,
                                  color: "var(--text-dim)",
                                  fontSize: 10,
                                  padding: "0 4px",
                                  cursor: "pointer",
                                }}
                              >
                                📎{card.attachmentCount}
                              </button>
                            )}
                            {card.studioLinks?.board && (
                              <button
                                type="button"
                                data-board-studio-link={card.studioLinks.board.rowId}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openStudioBoardLink(
                                    card.studioLinks!.board!.sheetId,
                                    card.studioLinks!.board!.rowId,
                                  );
                                }}
                                title={`${tr("Open in Design Board")}: ${card.studioLinks.board.sheetName}`}
                                style={{
                                  background: "color-mix(in srgb, var(--accent) 12%, var(--bg-panel))",
                                  border: "1px solid color-mix(in srgb, var(--accent) 36%, var(--border))",
                                  borderRadius: 4,
                                  color: "var(--accent)",
                                  fontSize: 10,
                                  fontWeight: 600,
                                  padding: "0 4px",
                                  cursor: "pointer",
                                }}
                              >
                                {card.studioLinks.board.label}
                              </button>
                            )}
                            {card.studioLinks?.submittal && (
                              <button
                                type="button"
                                data-board-submittal-link={card.studioLinks.submittal.primaryApp}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  select(card.rowId as never, selection.columnId);
                                  openPanel("detail");
                                }}
                                title={tr("Open submittals")}
                                style={{
                                  background: "color-mix(in srgb, var(--brand, #0f766e) 12%, var(--bg-panel))",
                                  border: "1px solid color-mix(in srgb, var(--brand, #0f766e) 36%, var(--border))",
                                  borderRadius: 4,
                                  color: "var(--brand, #0f766e)",
                                  fontSize: 10,
                                  fontWeight: 600,
                                  padding: "0 4px",
                                  cursor: "pointer",
                                }}
                              >
                                {card.studioLinks.submittal.label}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                select(card.rowId as never, selection.columnId);
                                useRowCommentsDialogStore.getState().openForRow(card.rowId);
                              }}
                              aria-label={
                                (card.commentCount ?? 0) > 0
                                  ? `${card.commentCount} comment(s) on ${card.title}`
                                  : `Add comment on ${card.title}`
                              }
                              title={
                                (card.commentCount ?? 0) > 0
                                  ? `${card.commentCount} comment(s) — click to view or add`
                                  : "Add or view comments"
                              }
                              style={{
                                background: "var(--bg-panel)",
                                border: "1px solid var(--border)",
                                borderRadius: 4,
                                color: "var(--text-dim)",
                                fontSize: 10,
                                padding: "0 4px",
                                cursor: "pointer",
                              }}
                            >
                              {(card.commentCount ?? 0) > 0 ? `💬${card.commentCount}` : "💬"}
                            </button>
                            {card.assignees?.slice(0, 3).map((person) => {
                              const bg = contactBadgeColor(person);
                              return (
                                <span
                                  key={person}
                                  title={person}
                                  style={{
                                    width: 18,
                                    height: 18,
                                    borderRadius: "50%",
                                    background: bg,
                                    color: contrastColor(bg),
                                    fontSize: 9,
                                    fontWeight: 700,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                  }}
                                >
                                  {contactInitials(person)}
                                </span>
                              );
                            })}
                          </div>
                        )}
                        <div
                          data-board-card-resize={card.rowId}
                          draggable={false}
                          role="separator"
                          aria-label={tr("Resize card")}
                          title={tr("Drag to resize card (double-click to reset)")}
                          onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            e.preventDefault();
                            e.stopPropagation();
                            const cardEl = e.currentTarget.closest("[data-board-card]");
                            const rect = cardEl?.getBoundingClientRect();
                            const origWidth = clampBoardCardWidth(
                              rect && rect.width > 0 ? Math.round(rect.width) : (effectiveCardWidth ?? 260),
                            );
                            const origHeight = clampBoardCardHeight(
                              rect && rect.height > 0 ? Math.round(rect.height) : (activeCardHeight ?? 96),
                            );
                            setResizingCard({
                              rowId: card.rowId,
                              startX: e.clientX,
                              startY: e.clientY,
                              origWidth,
                              origHeight,
                              previewWidth: origWidth,
                              previewHeight: origHeight,
                              movedX: false,
                              movedY: false,
                            });
                          }}
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setCardHeight(card.rowId, null);
                          }}
                          style={{
                            position: "absolute",
                            right: 2,
                            bottom: 2,
                            width: 12,
                            height: 12,
                            cursor: "nwse-resize",
                            opacity: 0.45,
                            borderRight: "2px solid var(--text-dim)",
                            borderBottom: "2px solid var(--text-dim)",
                          }}
                        />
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
                );
              })}
              {canManageDropdownLanes && swim.key === (board.swimlanes[0]?.key ?? "") && (
                <div
                  style={{
                    flex: "0 0 185px",
                    border: "1px dashed var(--border)",
                    borderRadius: 6,
                    padding: 8,
                    background: "transparent",
                  }}
                >
                  {addingColumnLane ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <input
                        type="text"
                        autoFocus
                        aria-label="New lane name"
                        placeholder="Lane name…"
                        value={newLaneName}
                        onChange={(e) => setNewLaneName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitAddDropdownLane();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setAddingColumnLane(false);
                            setNewLaneName("");
                          }
                        }}
                        style={{
                          width: "100%",
                          boxSizing: "border-box",
                          fontSize: 11,
                          padding: "4px 6px",
                          background: "var(--bg-app)",
                          color: "var(--text)",
                          border: "1px solid var(--accent)",
                          borderRadius: 4,
                        }}
                      />
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        {DROPDOWN_PILL_PALETTE.map((c) => (
                          <button
                            key={c}
                            type="button"
                            aria-label={`Lane color ${c}`}
                            onClick={() => setNewLaneColor(c)}
                            style={{
                              width: 15,
                              height: 15,
                              borderRadius: "50%",
                              background: c,
                              border: newLaneColor === c ? "2px solid var(--text)" : "1px solid transparent",
                              cursor: "pointer",
                              padding: 0,
                            }}
                          />
                        ))}
                      </div>
                      <div style={{ display: "flex", gap: 4 }}>
                        <button
                          type="button"
                          onClick={commitAddDropdownLane}
                          style={{
                            flex: 1,
                            fontSize: 11,
                            padding: "3px 6px",
                            borderRadius: 3,
                            border: "1px solid var(--accent)",
                            background: "var(--accent)",
                            color: "var(--accent-fg)",
                            cursor: "pointer",
                          }}
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddingColumnLane(false);
                            setNewLaneName("");
                          }}
                          style={{
                            fontSize: 11,
                            padding: "3px 6px",
                            borderRadius: 3,
                            border: "1px solid var(--border)",
                            background: "transparent",
                            color: "var(--text)",
                            cursor: "pointer",
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid="add-board-lane-btn"
                      onClick={() => setAddingColumnLane(true)}
                      style={{
                        width: "100%",
                        textAlign: "center",
                        background: "transparent",
                        border: "none",
                        color: "var(--text-dim)",
                        fontSize: 11,
                        padding: "4px 6px",
                        cursor: "pointer",
                      }}
                    >
                      + Add lane
                    </button>
                  )}
                </div>
              )}
            </div>
            )}
          </div>
          );
        })}
      </div>
      {composerOpen && (
        <Dialog
          title="New card"
          confirmLabel="Create card"
          error={!compTitle.trim() ? "Give the card a title." : null}
          onCancel={() => setComposerOpen(false)}
          onConfirm={() => {
            const title = compTitle.trim();
            if (!title) return;
            const lines = compChecklist
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter(Boolean);
            useSheetStore.getState().runAsOneStep(() => {
              const st = useSheetStore.getState();
              const createdId = st.addRow(undefined, "below");
              const titleCol = st.sheet.columns[0];
              if (titleCol) st.setCell(createdId, titleCol.id, title);
              const targetLane = compLaneKey || board.laneKeys[0] || UNCATEGORIZED;
              st.setCell(createdId, board.groupBy.id, valueForLane(targetLane, board.groupBy));
              if (tagCol && compTags.length > 0) {
                st.setCell(createdId, tagCol.id, compTags.join(", "));
              }
              if (lines.length > 0) {
                let items: ChecklistItem[] = [];
                for (const line of lines) items = addChecklistItem(items, line);
                st.setRowChecklist(createdId, items);
              }
              st.select(createdId, st.selection.columnId);
            });
            setComposerOpen(false);
          }}
        >
          <DialogField label="Title">
            <input
              type="text"
              aria-label="Card title"
              placeholder="What needs to happen?"
              value={compTitle}
              onChange={(e) => setCompTitle(e.target.value)}
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: "5px 8px",
                background: "var(--bg-app)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: 4,
              }}
            />
          </DialogField>
          <DialogField label={`Lane (${board.groupBy.name})`}>
            <select
              aria-label="Card lane"
              value={compLaneKey || board.laneKeys[0] || UNCATEGORIZED}
              onChange={(e) => setCompLaneKey(e.target.value)}
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: "5px 8px",
                background: "var(--bg-app)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: 4,
              }}
            >
              {(board.swimlanes[0]?.lanes ?? []).map((ln) => (
                <option key={ln.key} value={ln.key}>
                  {ln.label}
                </option>
              ))}
            </select>
          </DialogField>
          {tagCol && valuesFor(tagCol).length > 0 && (
            <DialogField label={tagCol.name}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {valuesFor(tagCol).map((tag) => {
                  const checked = compTags.includes(tag);
                  return (
                    <label
                      key={tag}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        fontSize: 11,
                        padding: "2px 7px",
                        borderRadius: 10,
                        border: "1px solid var(--border)",
                        background: checked ? "color-mix(in srgb, var(--accent) 18%, transparent)" : "var(--bg-panel)",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setCompTags((prev) =>
                            e.target.checked ? [...prev, tag] : prev.filter((t) => t !== tag),
                          )
                        }
                      />
                      <span>{tag}</span>
                    </label>
                  );
                })}
              </div>
            </DialogField>
          )}
          <DialogField label="Checklist steps (optional, one per line)">
            <textarea
              aria-label="Initial checklist steps"
              rows={3}
              placeholder="Verify dimensions&#10;Send for review"
              value={compChecklist}
              onChange={(e) => setCompChecklist(e.target.value)}
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: "5px 8px",
                background: "var(--bg-app)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: 4,
                font: "inherit",
                resize: "vertical",
              }}
            />
          </DialogField>
        </Dialog>
      )}
      {previewCover && (
        <ImageLightbox
          title={previewCover.title}
          src={previewCover.src}
          labels={{ close: t("common.close"), previous: tr("Previous"), next: tr("Next") }}
          onClose={() => setPreviewCover(null)}
        />
      )}
      {cardMenu && (
        <ContextMenu
          x={cardMenu.x}
          y={cardMenu.y}
          onClose={() => setCardMenu(null)}
          items={[
            {
              label:
                (cardMenu.card.commentCount ?? 0) > 0
                  ? `${t("board.comments")} (${cardMenu.card.commentCount})…`
                  : `${t("board.comments")}…`,
              onClick: () => {
                select(cardMenu.card.rowId as never, selection.columnId);
                useRowCommentsDialogStore.getState().openForRow(cardMenu.card.rowId);
              },
            },
            {
              label: t("detail.title"),
              onClick: () => {
                select(cardMenu.card.rowId as never, selection.columnId);
                openPanel("detail");
              },
            },
            {
              label: "Rename card",
              separatorBefore: true,
              onClick: () => {
                setEditingCardId(cardMenu.card.rowId);
                setCardTitleDraft(cardMenu.card.title);
              },
            },
            {
              label: "Duplicate card",
              onClick: () =>
                void conductor.dispatch("rows.duplicate", { rows: [cardMenu.card.rowId] }),
            },
            {
              label: `${cardHeights[cardMenu.card.rowId] == null ? "✓ " : ""}${tr("Card height: Auto")}`,
              separatorBefore: true,
              onClick: () => setCardHeight(cardMenu.card.rowId, null),
            },
            {
              label: `${cardHeights[cardMenu.card.rowId] === 96 ? "✓ " : ""}${tr("Compact (96px)")}`,
              onClick: () => setCardHeight(cardMenu.card.rowId, 96),
            },
            {
              label: `${cardHeights[cardMenu.card.rowId] === 140 ? "✓ " : ""}${tr("Standard (140px)")}`,
              onClick: () => setCardHeight(cardMenu.card.rowId, 140),
            },
            {
              label: `${cardHeights[cardMenu.card.rowId] === 220 ? "✓ " : ""}${tr("Tall (220px)")}`,
              onClick: () => setCardHeight(cardMenu.card.rowId, 220),
            },
            ...(cardHeights[cardMenu.card.rowId] != null
              ? [
                  {
                    label: tr("Apply height to all cards"),
                    onClick: () => setAllCardHeights(rowIds.map(String), cardHeights[cardMenu.card.rowId] ?? null),
                  },
                ]
              : []),
            ...(hasCustomCardSizes
              ? [
                  {
                    label: tr("Reset all card sizes"),
                    onClick: () => resetCardSizes(),
                  },
                ]
              : []),
            {
              label: "Delete card",
              separatorBefore: true,
              onClick: () => void deleteSelectedRowsWithNotice([cardMenu.card.rowId]),
            },
          ] satisfies ContextMenuItem[]}
        />
      )}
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
  density,
  resizeKey,
  renderCard,
}: {
  cards: readonly BoardCard[];
  swimKey: string;
  fieldCount: number;
  density: BoardDensity;
  resizeKey?: string;
  renderCard: (card: BoardCard) => ReactNode;
}) {
  const virtualized = shouldVirtualizeLane(cards.length);
  const scrollRef = useRef<HTMLDivElement>(null);
  const est = density === "compact" ? 36 : (density === "detailed" ? 90 : 64) + fieldCount * 16;
  const virtualizer = useVirtualizer({
    count: virtualized ? cards.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => est,
    overscan: 8,
  });

  useEffect(() => {
    if (!virtualized) return;
    virtualizer.measure();
  }, [virtualized, cards.length, fieldCount, density, swimKey, resizeKey, virtualizer]);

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
