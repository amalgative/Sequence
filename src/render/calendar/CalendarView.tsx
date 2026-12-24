/**
 * Calendar view — `spec.md` §6.4, ROADMAP 3.7.
 *
 * "Month, week and agenda. Tasks render as spans, milestones as points."
 * Overlays: holidays from the project calendar.
 *
 * DOM, not canvas — see the note in `layout.ts`. A7's canvas argument is about
 * thousands of bars; a month is thirty cells.
 *
 * §6.4's "drag to reschedule with the same auto/manual flow as §6.2" is wired,
 * and it really is the same one: both surfaces dispatch through
 * `../scheduleMove`, which owns the auto/manual decision, the move limit and the
 * notice wording. This file only works out how many days the pointer travelled.
 * ⚠ The flow stopped ASKING on 2026-10-03 (by ruling): it commits at once and the
 * notice says what was written, with Undo — see `../scheduleMove`'s header.
 *
 * ⚠ That module exists because of the note this comment used to carry: bolting a
 * parallel copy onto the calendar is how two surfaces end up disagreeing about
 * what a drag means — and the session suppression in particular was a `useRef`
 * inside the Gantt, so agreeing once on the timeline would not have counted here.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { nextStepSizeFromWheel, shouldCanvasWheelZoom, wheelZoomDeltaPx } from "../zoomWheel";
import { useSheetStore } from "../../store/sheetStore";
import { projectWorkingCalendar } from "../../engine/bridge";
import { fromDayIndex, toDayIndex, type DayIndex } from "../../model/dates";
import { agenda, calendarExceptionMap, calendarGrid, shiftAnchor, weekdayHeadings, type CalendarMode } from "./layout";
import { useSettingsStore } from "../../state/settingsStore";
import { dragConstraint, logicEarliest, type MoveLimit } from "../scheduleMove";
import { commitDragPlan, type DragPreview } from "../gantt/dragPreview";
import { todayLocal } from "../gantt/viewport";
import { useNoticeStore } from "../../state/noticeStore";
import { formatDate } from "../../model/displayFormat";
import { useLookAheadLens } from "../lookAheadLens";
import { LookAheadBanner } from "../LookAheadBanner";
import { conductor } from "../../conductor/actions";
import {
  calendarRowIds,
  countWorkingDaysInclusive,
  ghostSegments,
  isoWeekNumber,
  ownDaysOff,
  previewCalendarDrag,
  readCalendarAnchorForSheet,
  writeCalendarAnchorForSheet,
  type CalendarDragZone,
} from "./calendarDrag";
import { calendarKeyAction } from "./calendarKeys";
import { deleteSelectedRowsWithNotice, isDeleteItemKey, isEditableKeyTarget } from "../deleteSelectedItem";
import { selectedRowIds } from "../../store/rowSelection";
import { liveSnapSay } from "../dragSnap";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useCollabStore } from "../../state/collabStore";
import { davUrlsForServer } from "../../state/authCallback";
import { resolveResource } from "../../model/resource";
import { NOBODY_ASSIGNED, useCalendarViewStore } from "../../state/calendarViewStore";
import { ContextMenu } from "../../common/ContextMenu";
import { Dialog } from "../../common/Dialog";
import { Select } from "../../common/Select";
import { useRowCommentsDialogStore } from "../../state/rowCommentsDialogStore";
import { ImageLightbox } from "../../common/ImageLightbox";
import { occurrenceRowIds, recurringTaskReader } from "../../model/recurrence";
import { shortcutLabel } from "../../keys";
import { activeBaseline } from "../../model/baseline";
import { makeValueReader, resolveFormat } from "../../model/formatting";
import { flattenFill, isSolidFill, type BarFill } from "../../model/barFill";
import { openPanel } from "../../model/viewSurfaces";
import { useTodayIso } from "../../state/useTodayIso";
import { contrastColor } from "../../theme/themes";
import type { MilestoneShape } from "../../model/barShape";
import { isImageAttachment } from "../../model/attachment";
import { useMilestoneMapViewStore } from "../../state/milestoneMapViewStore";
import { PICTURE_ACCEPT, usePictureChooser } from "../milestoneMap/usePictureChooser";
import { longMonths, useT } from "../../i18n";
import { saveAttachedFile } from "../../state/fileExplorerStore";
import { useStudioModeStore } from "../../state/studioModeStore";
import { extractExecutiveMilestoneGates } from "../../engine/milestoneGates";
import {
  RibbonIcon,
  onRibbonTabListKeyDown,
  readRibbonCollapsed,
  readRibbonTab,
  writeRibbonState,
  type RibbonIconName,
} from "../RibbonIcon";

type CalendarRibbonTab = "view" | "filter" | "export";
const CALENDAR_RIBBON_TABS: readonly CalendarRibbonTab[] = ["view", "filter", "export"];
const CALENDAR_RIBBON_TAB_KEY = "amalgative.sequence.calendarRibbonTab";
const CALENDAR_RIBBON_COLLAPSED_KEY = "amalgative.sequence.calendarRibbonCollapsed";

const MILESTONE_GLYPHS: Record<MilestoneShape, string> = {
  diamond: "◆",
  triangle: "▲",
  circle: "●",
  square: "■",
  flag: "⚑",
};

function calendarFillCss(fill: BarFill): string {
  if (isSolidFill(fill)) return fill;
  if (fill.kind === "gradient") return `linear-gradient(${fill.angleDeg + 90}deg, ${fill.from}, ${fill.to})`;
  return flattenFill(fill);
}

const OWN_DAY_OFF_HATCH =
  "repeating-linear-gradient(135deg, rgba(var(--wash-rgb), 0.55) 0 2px, transparent 2px 5px)";
const OWN_DAY_OFF_EDGE = "2px dotted currentColor";

interface HeldDrag {
  rowId: string;
  zone: CalendarDragZone;
  fromDay: DayIndex;
  overDay: DayIndex;
}

export function CalendarView() {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const select = useSheetStore((s) => s.select);
  const activeViewId = useSheetStore((s) => s.view.activeViewId);
  const primaryBaseline = useMemo(() => activeBaseline(sheet), [sheet]);
  const todayIso = useTodayIso();
  const readFormat = useMemo(
    () => makeValueReader(sheet.columns, sheet.rows, derived, primaryBaseline, todayIso),
    [sheet.columns, sheet.rows, derived, primaryBaseline, todayIso],
  );
  const criticalOnly = useSheetStore((s) => s.view.criticalOnly);
  const setCriticalOnly = useSheetStore((s) => s.setCriticalOnly);
  const pool = useResourcePoolStore((s) => s.pool);
  const serverUrl = useCollabStore((s) => s.serverUrl);
  const mailDavDisabled = useCollabStore((s) => s.serverInfo?.services?.mailDav === false);
  const davUrls = useMemo(() => davUrlsForServer(serverUrl), [serverUrl]);
  const person = useCalendarViewStore((s) => s.person);
  const setPerson = useCalendarViewStore((s) => s.setPerson);
  const showImages = useCalendarViewStore((s) => s.showImages);
  const showWeekNumbers = useCalendarViewStore((s) => s.showWeekNumbers);
  const setShowWeekNumbers = useCalendarViewStore((s) => s.setShowWeekNumbers);
  const { bcp47, t, tr } = useT();
  const months = longMonths(bcp47);
  const setShowImages = useCalendarViewStore((s) => s.setShowImages);
  const [previewImg, setPreviewImg] = useState<{ title: string; src: string } | null>(null);
  const [taskMenu, setTaskMenu] = useState<{ x: number; y: number; rowId: string } | null>(null);
  const [showShading, setShowShading] = useState(true);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [milestonesOnly, setMilestonesOnly] = useState(false);
  const [clientView, setClientView] = useState(false);
  const studioMode = useStudioModeStore((s) => s.clientTimeline);
  const presentationMode = clientView || studioMode;
  const [calendarTab, setCalendarTabState] = useState<CalendarRibbonTab>(() =>
    readRibbonTab(CALENDAR_RIBBON_TAB_KEY, CALENDAR_RIBBON_TABS, "view"),
  );
  const [ribbonCollapsed, setRibbonCollapsedState] = useState<boolean>(() =>
    readRibbonCollapsed(CALENDAR_RIBBON_COLLAPSED_KEY),
  );
  const setCalendarTab = (next: CalendarRibbonTab) => {
    setCalendarTabState(next);
    writeRibbonState(CALENDAR_RIBBON_TAB_KEY, next);
  };
  const setRibbonCollapsed = (next: boolean | ((prev: boolean) => boolean)) => {
    setRibbonCollapsedState((prev) => {
      const val = typeof next === "function" ? next(prev) : next;
      writeRibbonState(CALENDAR_RIBBON_COLLAPSED_KEY, val ? "1" : "0");
      return val;
    });
  };
  const [search, setSearch] = useState("");
  const [dayHeight, setDayHeightState] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem("sequence.calendar.dayHeight"));
      if (Number.isFinite(raw) && raw >= 68 && raw <= 260) return Math.round(raw);
    } catch {
      // ignore storage errors
    }
    return 112;
  });
  const setDayHeight = useCallback((next: number | ((prev: number) => number)) => {
    setDayHeightState((prev) => {
      const raw = typeof next === "function" ? next(prev) : next;
      const clamped = Math.max(68, Math.min(260, Math.round(raw)));
      try {
        localStorage.setItem("sequence.calendar.dayHeight", String(clamped));
      } catch {
        // ignore storage errors
      }
      return clamped;
    });
  }, []);
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const rowResizeRef = useRef<{ startY: number; startHeight: number } | null>(null);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const r = rowResizeRef.current;
      if (!r) return;
      setDayHeight(r.startHeight + (e.clientY - r.startY));
    };
    const onUp = () => {
      rowResizeRef.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [setDayHeight]);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editingTitleDraft, setEditingTitleDraft] = useState("");
  const chooser = usePictureChooser((msg, error) =>
    useNoticeStore.getState().show(msg, error ? { tone: "refusal", undoAfter: null } : {}),
  );

  const milestoneGates = useMemo(
    () => extractExecutiveMilestoneGates(sheet, derived, 6),
    [sheet, derived],
  );

  const rowImages = useMemo(() => {
    const map = new Map<string, { id: string; kind: "media" | "attachment"; src: string; name: string }[]>();
    const add = (rowId: string, item: { id: string; kind: "media" | "attachment"; src: string; name: string }) => {
      let arr = map.get(rowId);
      if (!arr) {
        arr = [];
        map.set(rowId, arr);
      }
      arr.push(item);
    };
    for (const m of sheet.media ?? []) {
      const src = m.thumb || m.src;
      if (src) add(m.rowId, { id: m.id, kind: "media", src, name: m.name || "Picture" });
    }
    for (const a of sheet.attachments ?? []) {
      if (!isImageAttachment(a)) continue;
      const src = a.dataUrl || a.blobRef?.url;
      if (src) add(a.rowId, { id: a.id, kind: "attachment", src, name: a.name });
    }
    return map;
  }, [sheet.media, sheet.attachments]);

  const attachPictureToRow = async (rowId: string, file: File) => {
    const pic = await chooser.choose(file);
    if (!pic) return;
    const r = await conductor.dispatch("media.attach", {
      rowId,
      src: pic.src,
      name: pic.name,
      ...(pic.page ? { page: pic.page } : {}),
    });
    const res = (r.ok ? r.result : { error: r.error }) as { error?: string; note?: string };
    if (res.error) useNoticeStore.getState().show(res.error, { tone: "refusal", undoAfter: null });
    else {
      setShowImages(true);
      useNoticeStore.getState().show(res.note ?? `Attached “${pic.name}”.`);
    }
  };

  const dropImageOnDay = async (dayIndex: DayIndex, file: File) => {
    const existing = grid?.weeks
      .flatMap((w) => w.segments.filter((s) => w.days[s.fromCol] <= dayIndex && w.days[s.toCol] >= dayIndex))[0]?.rowId;
    if (existing) {
      await attachPictureToRow(existing, file);
      return;
    }
    const iso = fromDayIndex(dayIndex);
    const createdId = useSheetStore.getState().addRow(undefined, "below");
    const st = useSheetStore.getState();
    const titleCol = st.sheet.columns[0];
    const startCol = st.sheet.columns.find((c) => c.system === "start");
    const durCol = st.sheet.columns.find((c) => c.system === "duration");
    if (titleCol) st.setCell(createdId, titleCol.id, file.name.replace(/\.[^.]+$/, "") || "Photo note");
    if (startCol) st.setCell(createdId, startCol.id, iso);
    if (durCol) st.setCell(createdId, durCol.id, 1);
    st.select(createdId, st.selection.columnId);
    await attachPictureToRow(String(createdId), file);
  };
  const createCalendarTaskOnDays = useCallback((startDay: DayIndex, duration: number) => {
    const iso = fromDayIndex(startDay);
    let createdId: ReturnType<ReturnType<typeof useSheetStore.getState>["addRow"]> | null = null;
    useSheetStore.getState().runAsOneStep(() => {
      const st = useSheetStore.getState();
      createdId = st.addRow(undefined, "below");
      const next = useSheetStore.getState();
      const titleCol = next.sheet.columns[0];
      const startCol = next.sheet.columns.find((c) => c.system === "start");
      const durCol = next.sheet.columns.find((c) => c.system === "duration");
      const constraintCol = next.sheet.columns.find((c) => c.system === "constraint");
      const constraintDateCol = next.sheet.columns.find((c) => c.system === "constraintDate");
      const schedulingCol = next.sheet.columns.find((c) => c.system === "scheduling");
      if (titleCol) next.setCell(createdId, titleCol.id, "New task");
      if (startCol) next.setCell(createdId, startCol.id, iso);
      if (durCol) next.setCell(createdId, durCol.id, duration);
      if (next.sheet.schedule.projectStart && iso < next.sheet.schedule.projectStart && schedulingCol) {
        next.setCell(createdId, schedulingCol.id, "manual");
      } else if (constraintCol && constraintDateCol) {
        next.setCell(createdId, constraintCol.id, dragConstraint());
        next.setCell(createdId, constraintDateCol.id, iso);
      }
    });
    if (createdId) {
      const next = useSheetStore.getState();
      const titleCol = next.sheet.columns[0];
      next.select(createdId, titleCol?.id ?? next.selection.columnId);
      setEditingRowId(String(createdId));
      setEditingTitleDraft("New task");
    }
  }, []);
  const quickAddOnDay = (dayIndex: DayIndex) => {
    createCalendarTaskOnDays(dayIndex, 1);
  };
  const dateFormat = useSettingsStore((s) => s.settings.grid.dateFormat);
  const fmt = (d: string) => formatDate(d, dateFormat);
  /**
   * Settings ▸ Grid ▸ Dates and units ▸ "First day of the week" — the same value
   * the Gantt header reads, through the same `startOfWeek`. ⚠ Until 2026-10-02
   * this view drew Monday-first from its own copy whatever the setting said.
   */
  const weekStart = useSettingsStore((s) => s.settings.grid.firstDayOfWeek);

  /**
   * §5.5's look-ahead mode (2026-10-03). While it is on, this view shows only the
   * look-ahead's rows, over exactly the weeks its window covers, with the days outside the window
   * dimmed and the pulled-in predecessors ringed. Month, week and agenda are put aside, not changed:
   * Exit returns to whichever was showing.
   */
  const lens = useLookAheadLens();
  const lensRange = useMemo(
    () => (lens ? { from: toDayIndex(lens.window.from), to: toDayIndex(lens.window.to) } : null),
    [lens],
  );
  const [mode, setMode] = useState<CalendarMode>("month");

  useEffect(() => {
    const el = gridScrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!shouldCanvasWheelZoom(e)) return;
      e.preventDefault();
      const deltaPx = wheelZoomDeltaPx(e);
      if (deltaPx === 0) return;
      setDayHeight((prev) => nextStepSizeFromWheel(prev, deltaPx, 68, 260, 0.35));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [setDayHeight, mode]);
  const [anchor, setAnchorState] = useState<string>(
    () =>
      readCalendarAnchorForSheet(String(sheet.id)) ??
      sheet.schedule.dataDate ??
      sheet.schedule.projectStart ??
      "2026-01-05",
  );
  const setAnchor = useCallback(
    (next: string | ((prev: string) => string)) => {
      setAnchorState((prev) => {
        const val = typeof next === "function" ? next(prev) : next;
        writeCalendarAnchorForSheet(String(sheet.id), val);
        return val;
      });
    },
    [sheet.id],
  );
  const prevSheetIdRef = useRef<string>(String(sheet.id));
  useEffect(() => {
    const sid = String(sheet.id);
    if (prevSheetIdRef.current !== sid) {
      prevSheetIdRef.current = sid;
      setAnchorState(
        readCalendarAnchorForSheet(sid) ??
          sheet.schedule.dataDate ??
          sheet.schedule.projectStart ??
          "2026-01-05",
      );
    }
  }, [sheet.id, sheet.schedule.dataDate, sheet.schedule.projectStart]);

  const [createDrag, setCreateDrag] = useState<{ startDay: DayIndex; endDay: DayIndex } | null>(null);
  const createDragRef = useRef<{ startDay: DayIndex; endDay: DayIndex } | null>(null);
  createDragRef.current = createDrag;
  const [overflowDay, setOverflowDay] = useState<DayIndex | null>(null);

  /**
   * §6.4 — "Drag to reschedule with the same auto/manual flow as §6.2."
   *
   * ⚠ **The same flow, via the same module** (`../scheduleMove`). This view
   * decides nothing about what a drag means; it works out how many days the
   * pointer travelled and hands that over. The header note above is the reason.
   *
   * ⚠ Plain mouse events, not HTML5 drag-and-drop: the Gantt already works this
   * way, and dragging a `draggable` element cannot be driven by the test
   * harness, so a DnD version would be unverifiable.
   */
  const [drag, setDrag] = useState<HeldDrag | null>(null);
  const [preview, setPreview] = useState<DragPreview | null>(null);
  const refocus = useRef<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const dayUnderPointer = (e: MouseEvent | React.MouseEvent): DayIndex | null => {
    const stack = document.elementsFromPoint(e.clientX, e.clientY);
    const cell = stack.map((el) => el.closest<HTMLElement>("[data-day]")).find((c) => c !== null) ?? null;
    const raw = cell?.dataset.day;
    return raw === undefined ? null : Number(raw);
  };

  useEffect(() => {
    if (!createDrag) return;
    const onMove = (e: MouseEvent) => {
      const hit = dayUnderPointer(e);
      if (hit !== null && createDragRef.current && createDragRef.current.endDay !== hit) {
        setCreateDrag({ startDay: createDragRef.current.startDay, endDay: hit });
      }
    };
    const onUp = () => {
      const cur = createDragRef.current;
      setCreateDrag(null);
      if (!cur || cur.startDay === cur.endDay) return;
      const startDay = Math.min(cur.startDay, cur.endDay);
      const endDay = Math.max(cur.startDay, cur.endDay);
      const cal = projectWorkingCalendar(useSheetStore.getState().sheet, startDay, endDay);
      const duration = countWorkingDaysInclusive(startDay, endDay, (d) => cal.isWorking(d));
      createCalendarTaskOnDays(startDay, duration);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [createDrag !== null, createCalendarTaskOnDays]);

  const beginDrag = (rowId: string, zone: CalendarDragZone, e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const el = ((e.currentTarget as HTMLElement).closest("[data-cal-row]") as HTMLElement | null) ?? (e.currentTarget as HTMLElement);
    const restore = el.style.pointerEvents;
    el.style.pointerEvents = "none";
    const from = dayUnderPointer(e);
    el.style.pointerEvents = restore;

    if (from === null || !derived) return;
    e.preventDefault();
    e.stopPropagation();
    el.focus({ preventScroll: true });
    select(rowId as never, selection.columnId);
    const held: HeldDrag = { rowId, zone, fromDay: from, overDay: from };
    setDrag(held);
    let current: DragPreview | null = null;
    let earliest: MoveLimit | null | undefined;
    const today = todayLocal();

    const replan = () => {
      const st = useSheetStore.getState();
      if (!st.derived) return;
      const days = held.overDay - held.fromDay;
      if ((zone === "move" || zone === "start") && days < 0 && earliest === undefined && st.derived.tasks.get(rowId)?.status === "notStarted") {
        earliest = logicEarliest(st.sheet, rowId);
      }
      current = previewCalendarDrag(
        { sheet: st.sheet, result: st.derived, rowId, zone, fromDay: held.fromDay, overDay: held.overDay, earliest: earliest ?? null, today },
        liveSnapSay(st.sheet),
      );
      setPreview(current);
    };
    const stop = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      window.removeEventListener("keydown", key);
      setDrag(null);
      setPreview(null);
    };
    const move = (m: MouseEvent) => {
      const over = dayUnderPointer(m);
      if (over !== null && over !== held.overDay) {
        held.overDay = over;
        setDrag({ ...held });
        replan();
      }
    };
    const up = () => {
      stop();
      if (held.overDay === held.fromDay || !current) return;
      commitDragPlan(current.plan, {
        getSheet: () => useSheetStore.getState().sheet,
        setCells: (w) => useSheetStore.getState().setCells(w as never),
        show: (text, opts) => useNoticeStore.getState().show(text, opts),
      });
    };
    const key = (k: KeyboardEvent) => {
      if (k.key !== "Escape") return;
      k.preventDefault();
      stop();
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    window.addEventListener("keydown", key);
  };

  const nameOf = (id: string) =>
    String(sheet.rows.find((r) => r.id === id)?.cells[sheet.columns[0]?.id ?? ""] ?? "");
  const commitCalendarRename = (rowId: string) => {
    const titleCol = sheet.columns[0];
    const next = editingTitleDraft.trim();
    if (titleCol && next && next !== nameOf(rowId)) {
      useSheetStore.getState().setCell(rowId as never, titleCol.id, next);
    }
    setEditingRowId(null);
  };
  const personName = (id: string) => resolveResource(pool, id)?.name ?? "Unknown resource";

  const people = useMemo(() => {
    const ids = new Set(Object.values(sheet.assignments ?? {}).flat().map((a) => a.resourceId));
    return [...ids].map((id) => ({ id, name: personName(id) })).sort((a, b) => a.name.localeCompare(b.name));
  }, [sheet.assignments, pool]);

  const overdueRowIds = useMemo(() => {
    const out = new Set<string>();
    if (!derived) return out;
    const cutoffDay = toDayIndex(sheet.schedule.dataDate || todayIso);
    for (const [id, t] of derived.tasks) {
      if (t.role !== "summary" && t.finishDay < cutoffDay && t.status !== "complete") {
        out.add(String(id));
      }
    }
    return out;
  }, [derived, sheet.schedule.dataDate, todayIso]);

  const shownRowIds = useMemo(() => {
    if (!derived) return [];
    let base = calendarRowIds(sheet, derived, person, NOBODY_ASSIGNED, lens ? lens.rows.rowIds : null);
    if (!lens && criticalOnly) {
      base = base.filter((id) => derived.tasks.get(id)?.critical === true);
    }
    if (overdueOnly) {
      base = base.filter((id) => overdueRowIds.has(String(id)));
    }
    if (milestonesOnly) {
      base = base.filter((id) => derived.tasks.get(id)?.role === "milestone");
    }
    const q = search.trim().toLowerCase();
    if (q) {
      base = base.filter((id) => nameOf(String(id)).toLowerCase().includes(q));
    }
    return base;
  }, [derived, sheet, lens, person, criticalOnly, overdueOnly, overdueRowIds, milestonesOnly, search]);

  const grid = useMemo(() => {
    if (!derived) return null;
    return calendarGrid({ anchor, mode: lens ? "week" : mode, result: derived, rowIds: shownRowIds, weekStart, range: lensRange });
  }, [derived, shownRowIds, anchor, mode, weekStart, lens, lensRange]);

  const working = useMemo(() => {
    if (!grid) return () => true;
    try {
      const cal = projectWorkingCalendar(sheet, grid.from, grid.to);
      return (d: DayIndex) => cal.isWorking(d);
    } catch {
      return () => true;
    }
  }, [grid, sheet.schedule]);
  const exceptions = useMemo(() => calendarExceptionMap(sheet.schedule.projectCalendar), [sheet.schedule.projectCalendar]);

  const ownOff = useMemo(() => {
    if (!grid || !derived) return new Map<string, { days: ReadonlySet<DayIndex>; words: string }>();
    try {
      return ownDaysOff(sheet, derived, shownRowIds, grid.from, grid.to, (id) => resolveResource(pool, id)?.name);
    } catch {
      return new Map<string, { days: ReadonlySet<DayIndex>; words: string }>();
    }
  }, [grid, derived, sheet, shownRowIds, pool]);

  const occurrences = useMemo(() => occurrenceRowIds(sheet), [sheet]);
  const seriesOf = useMemo(() => recurringTaskReader(sheet), [sheet]);
  const ghosts = useMemo(() => (grid && preview ? ghostSegments(grid, preview.ghosts) : []), [grid, preview]);

  useEffect(() => {
    const id = refocus.current;
    if (!id || !grid || !derived) return;
    const t = derived.tasks.get(id);
    if (t && (t.startDay > grid.to || t.finishDay < grid.from) && !lens) {
      setAnchor(fromDayIndex(t.startDay));
      return;
    }
    refocus.current = null;
    const el = rootRef.current?.querySelector<HTMLElement>(`[data-cal-row="${CSS.escape(id)}"]`);
    el?.focus();
  }, [grid, derived, lens]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (isDeleteItemKey(e.nativeEvent) && !useSheetStore.getState().editing && !isEditableKeyTarget(e.target, "[data-cal-row]")) {
      const target = (e.target as HTMLElement).closest<HTMLElement>("[data-cal-row]");
      const store = useSheetStore.getState();
      const ids = target?.dataset.calRow
        ? [target.dataset.calRow]
        : selectedRowIds(store.selection, store.sheet.rows.map((r) => String(r.id)));
      if (ids.length > 0) {
        e.preventDefault();
        void deleteSelectedRowsWithNotice(ids);
        return;
      }
    }
    const k = calendarKeyAction(e.nativeEvent);
    if (!k) return;
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-cal-row]");
    const rowId = target?.dataset.calRow ?? selection.rowId;
    e.preventDefault();
    if (!rowId) {
      useNoticeStore.getState().show("Select a task first — Tab to one, then this key moves it.", { tone: "refusal", undoAfter: null });
      return;
    }
    refocus.current = rowId;
    void conductor.dispatch(k.action, { ...k.params, rowId });
  };

  if (!derived || !grid) {
    return (
      <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 13 }}>
        This sheet has no schedule enabled, so there is nothing to show on a calendar.
      </div>
    );
  }

  const anchorDay = toDayIndex(anchor);
  const anchorMonth = new Date(fromDayIndex(anchorDay) + "T00:00:00Z").getUTCMonth();
  const title = lens
    ? `${lens.window.from} → ${lens.window.to}`
    : mode === "month"
      ? `${months[anchorMonth]} ${new Date(fromDayIndex(anchorDay) + "T00:00:00Z").getUTCFullYear()}`
      : mode === "agenda"
        // Agenda is a rolling window, not a calendar unit, so it names its own
        // span rather than borrowing a week's label.
        ? `${fromDayIndex(grid.from)} → ${fromDayIndex(grid.to)}`
        : `${t("calendar.week")} · ${fromDayIndex(grid.from)}`;

  const laneH = Math.max(16, Math.min(24, Math.round(17 + (dayHeight - 112) * 0.045)));
  const showing =
    person === null ? null : person === NOBODY_ASSIGNED ? "Showing tasks nobody is assigned to" : `Showing ${personName(person)}'s tasks`;
  const chord = (action: string, days: number) => shortcutLabel(action, { days })?.replace(/ \([^)]*\)$/, "") ?? null;
  const keysHint = [
    chord("row.nudge", -1) && chord("row.nudge", 1) ? `${chord("row.nudge", -1)} / ${chord("row.nudge", 1)} move the task a day earlier or later` : "",
    chord("row.nudge", -7) && chord("row.nudge", 7) ? `${chord("row.nudge", -7)} / ${chord("row.nudge", 7)} a week` : "",
    chord("row.resize", 1) && chord("row.resize", -1) ? `${chord("row.resize", 1)} / ${chord("row.resize", -1)} make it a working day longer or shorter` : "",
  ].filter(Boolean).join("; ") + ".";

  return (
    <div ref={rootRef} tabIndex={-1} data-surface="calendar" onKeyDown={onKeyDown} style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, outline: "none" }}>
      {lens && <LookAheadBanner lens={lens} />}
      {(() => {
        const filterBadgeCount =
          (search.trim() ? 1 : 0) +
          (overdueOnly ? 1 : 0) +
          (milestonesOnly ? 1 : 0) +
          (criticalOnly ? 1 : 0) +
          (person ? 1 : 0);
        const calendarTabsMeta: readonly [CalendarRibbonTab, string, RibbonIconName, number][] = [
          ["view", tr("View"), "calendar", 0],
          ["filter", tr("Filter"), "filter", filterBadgeCount],
          ["export", tr("Export"), "export", 0],
        ];
        const trayOpen = !presentationMode && !ribbonCollapsed;
        return (
          <div data-board-ribbon="true" data-ribbon-open={trayOpen ? "true" : "false"}>
            <div data-ribbon-tabs="true">
              <div data-ribbon-strip-item="true">
                {/* ⚠ In look-ahead mode ‹ › step the WINDOW a week — the same action as the banner's
                    buttons — rather than paging a calendar the look-ahead has fixed to its own span. */}
                <button
                  type="button"
                  data-ribbon-btn="icon"
                  aria-label="Previous"
                  onClick={() => (lens ? void conductor.dispatch("schedule.setLookAhead", { step: -1 }) : setAnchor(shiftAnchor(anchor, mode, -1)))}
                >
                  <RibbonIcon name="chevronLeft" />
                </button>
                <button
                  type="button"
                  data-ribbon-btn="icon"
                  aria-label="Next"
                  onClick={() => (lens ? void conductor.dispatch("schedule.setLookAhead", { step: 1 }) : setAnchor(shiftAnchor(anchor, mode, 1)))}
                >
                  <RibbonIcon name="chevronRight" />
                </button>
                <strong style={{ fontSize: 12.5, color: "var(--text)", padding: "0 2px", whiteSpace: "nowrap" }}>{title}</strong>
                {showing && <span style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap" }}>· {showing}</span>}
                {!lens && (
                  <button
                    type="button"
                    data-ribbon-btn=""
                    onClick={() => setAnchor(todayLocal())}
                  >
                    <RibbonIcon name="today" />
                    <span>{t("calendar.today")}</span>
                  </button>
                )}
              </div>
              {!presentationMode && (
                <div
                  role="tablist"
                  aria-label={tr("Calendar ribbon")}
                  data-ribbon-tablist="true"
                  onKeyDown={(e) =>
                    onRibbonTabListKeyDown(e, CALENDAR_RIBBON_TABS, calendarTab, (next) => {
                      setCalendarTab(next);
                      setRibbonCollapsed(false);
                    })
                  }
                >
                  {calendarTabsMeta.map(([id, label, icon, badge]) => {
                    const isOpen = trayOpen && calendarTab === id;
                    const isRemembered = ribbonCollapsed && calendarTab === id;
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
                            setCalendarTab(id);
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
              )}
              <span style={{ flex: 1 }} />
              <div data-ribbon-strip-item="true">
                {!lens && (
                  <div
                    role="group"
                    aria-label={tr("Calendar mode")}
                    style={{
                      display: "inline-flex",
                      border: "1px solid var(--border)",
                      borderRadius: 4,
                      overflow: "hidden",
                    }}
                  >
                    {(
                      [
                        ["month", t("calendar.month")],
                        ["week", t("calendar.week")],
                        ["agenda", t("calendar.agenda")],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        data-ribbon-mode-btn=""
                        aria-pressed={mode === m}
                        onClick={() => setMode(m)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <span data-ribbon-sep="true" aria-hidden="true" />
                <button
                  type="button"
                  data-ribbon-btn=""
                  data-cal-client-view
                  aria-pressed={clientView}
                  data-active={presentationMode ? "true" : undefined}
                  onClick={() => setClientView((v) => !v)}
                  title={tr("Switch to clean client presentation calendar")}
                >
                  <RibbonIcon name="clientView" />
                  <span>{tr("Client View")}</span>
                </button>
                {!presentationMode && (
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
                )}
              </div>
            </div>

            {trayOpen && (
              <div
                key={calendarTab}
                data-ribbon-tray="true"
                role="tabpanel"
                aria-label={tr(calendarTab === "view" ? "View" : calendarTab === "filter" ? "Filter" : "Export")}
              >
                {calendarTab === "view" && (
                  <>
                    {(!lens || sheet.schedule.projectCalendar) && (
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          {!lens && (
                            <input
                              type="date"
                              data-cal-jump-date
                              aria-label={tr("Jump to date")}
                              title={tr("Jump to date")}
                              value={anchor}
                              onChange={(e) => {
                                if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setAnchor(e.target.value);
                              }}
                              style={{
                                height: 24,
                                background: "var(--bg-app)",
                                border: "1px solid var(--border)",
                                borderRadius: 4,
                                color: "var(--text)",
                                font: "inherit",
                                fontSize: 11,
                                padding: "0 6px",
                              }}
                            />
                          )}
                          {sheet.schedule.projectCalendar && (
                            <span
                              data-project-calendar
                              title={`Project calendar: ${sheet.schedule.projectCalendar.name}`}
                              style={{
                                fontSize: 11,
                                color: "var(--text-dim)",
                                padding: "2px 7px",
                                border: "1px solid var(--border)",
                                borderRadius: 4,
                                background: "var(--bg-panel)",
                              }}
                            >
                              {sheet.schedule.projectCalendar.name}
                            </span>
                          )}
                        </div>
                        <div data-ribbon-group-label="true">{tr("Date")}</div>
                      </div>
                    )}
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-calendar-images-toggle
                          aria-pressed={showImages}
                          onClick={() => setShowImages(!showImages)}
                        >
                          <RibbonIcon name="image" />
                          <span>Images</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-cal-shading-toggle
                          aria-pressed={showShading}
                          onClick={() => setShowShading((v) => !v)}
                          title={tr("Toggle non-working / weekend shading")}
                        >
                          <RibbonIcon name="calendar" />
                          <span>{tr("Weekends")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-cal-week-numbers-toggle
                          aria-pressed={showWeekNumbers}
                          onClick={() => setShowWeekNumbers(!showWeekNumbers)}
                          title={tr("Show ISO week numbers")}
                        >
                          <span>{tr("Wk #")}</span>
                        </button>
                        <button type="button" data-ribbon-btn="" onClick={() => openPanel("rules")}>
                          <RibbonIcon name="style" />
                          <span>Style…</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn="icon"
                          data-cal-card-smaller
                          aria-label={tr("Smaller day cards")}
                          title={tr("Smaller day cards")}
                          onClick={() => setDayHeight((h) => h - 16)}
                        >
                          <RibbonIcon name="zoomOut" />
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-cal-card-size
                          title={tr("Reset day card height")}
                          aria-label={`${dayHeight}px — ${tr("Reset day card height")}`}
                          onClick={() => setDayHeight(112)}
                        >
                          <span>{dayHeight}px</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn="icon"
                          data-cal-card-larger
                          aria-label={tr("Larger day cards")}
                          title={tr("Larger day cards")}
                          onClick={() => setDayHeight((h) => h + 16)}
                        >
                          <RibbonIcon name="zoomIn" />
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Display")}</div>
                    </div>
                    {people.length > 0 && (
                      <div data-ribbon-group="true">
                        <div data-ribbon-group-controls="true">
                          <Select
                            ariaLabel="Show the tasks of"
                            value={person ?? ""}
                            onChange={(v) => setPerson(v === "" ? null : v)}
                            options={[
                              { value: "", label: t("calendar.allPeople") },
                              ...people.map((p) => ({ value: p.id, label: p.name })),
                              { value: NOBODY_ASSIGNED, label: "Nobody assigned" },
                            ]}
                          />
                        </div>
                        <div data-ribbon-group-label="true">{tr("People")}</div>
                      </div>
                    )}
                  </>
                )}

                {calendarTab === "filter" && (
                  <>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <div data-ribbon-search="true">
                          <RibbonIcon name="search" size={12} />
                          <input
                            type="search"
                            aria-label="Filter calendar tasks"
                            data-cal-search
                            placeholder={tr("Filter tasks…")}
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
                        <button
                          type="button"
                          data-ribbon-btn="pill"
                          data-cal-overdue-toggle
                          aria-pressed={overdueOnly}
                          onClick={() => setOverdueOnly((v) => !v)}
                          title={tr("Show only overdue unfinished tasks")}
                          style={overdueOnly ? { borderColor: "var(--danger, #c0392b)", color: "var(--danger, #c0392b)" } : undefined}
                        >
                          {tr("Overdue")} ({overdueRowIds.size})
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn="pill"
                          data-cal-milestones-toggle
                          aria-pressed={milestonesOnly}
                          onClick={() => setMilestonesOnly((v) => !v)}
                          title={tr("Show only milestone rows")}
                        >
                          {tr("Milestones")}
                        </button>
                        {!lens && (
                          <button
                            type="button"
                            data-ribbon-btn="pill"
                            aria-pressed={criticalOnly}
                            onClick={() => setCriticalOnly(!criticalOnly)}
                          >
                            Critical only
                          </button>
                        )}
                      </div>
                      <div data-ribbon-group-label="true">{tr("Quick Filters")}</div>
                    </div>
                  </>
                )}

                {calendarTab === "export" && (
                  <>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-cal-export-png
                          onClick={async () => {
                            const r = await conductor.dispatch("calendar.exportPng", { mode, anchor, scale: 2 });
                            const res = (r.ok ? r.result : { error: r.error }) as { name?: string; dataUrl?: string; error?: string };
                            if (!res.dataUrl) {
                              useNoticeStore.getState().show(res.error ?? "Calendar PNG export failed.", { tone: "refusal", undoAfter: null });
                              return;
                            }
                            const stem = (res.name || sheet.name || "calendar").replace(/[^\w-]+/g, "_") || "calendar";
                            const fileName = `${stem}-calendar.png`;
                            await saveAttachedFile(fileName, res.dataUrl, "image/png");
                            useNoticeStore.getState().show(`Saved ${fileName}`);
                          }}
                          title={tr("Export Calendar as high-DPI PNG image")}
                        >
                          <RibbonIcon name="image" />
                          <span>PNG…</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-cal-export-pdf
                          onClick={async () => {
                            const r = await conductor.dispatch("calendar.exportPdf", { mode, anchor });
                            const res = (r.ok ? r.result : { error: r.error }) as { name?: string; base64?: string; error?: string };
                            if (!res.base64) {
                              useNoticeStore.getState().show(res.error ?? "Calendar PDF export failed.", { tone: "refusal", undoAfter: null });
                              return;
                            }
                            const stem = (res.name || sheet.name || "calendar").replace(/[^\w-]+/g, "_") || "calendar";
                            const fileName = `${stem}-calendar.pdf`;
                            await saveAttachedFile(fileName, `data:application/pdf;base64,${res.base64}`, "application/pdf");
                            useNoticeStore.getState().show(`Saved ${fileName}`);
                          }}
                        >
                          <RibbonIcon name="pdf" />
                          <span>PDF…</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-cal-export-ics
                          onClick={async () => {
                            const r = await conductor.dispatch("file.exportIcs", { scope: "all" });
                            const res = (r.ok ? r.result : { error: r.error }) as { filename?: string; text?: string; error?: string };
                            if (typeof res.text !== "string") {
                              useNoticeStore.getState().show(res.error ?? "ICS export failed.", { tone: "refusal", undoAfter: null });
                              return;
                            }
                            const stem = (sheet.name || "schedule").replace(/[^\w-]+/g, "_") || "schedule";
                            const fileName = res.filename || `${stem}.ics`;
                            const bytes = new TextEncoder().encode(res.text);
                            let bin = "";
                            for (const b of bytes) bin += String.fromCharCode(b);
                            await saveAttachedFile(fileName, `data:text/calendar;charset=utf-8;base64,${btoa(bin)}`, "text/calendar;charset=utf-8");
                            useNoticeStore.getState().show(`Saved ${fileName}`);
                          }}
                        >
                          <RibbonIcon name="calendar" />
                          <span>ICS…</span>
                        </button>
                        {davUrls && (
                          <button
                            type="button"
                            data-ribbon-btn=""
                            data-cal-copy-caldav
                            disabled={mailDavDisabled}
                            title={
                              mailDavDisabled
                                ? "CalDAV & CardDAV service is disabled on this server (/admin ▸ Services)"
                                : davUrls.caldavUrl
                            }
                            onClick={() => {
                              void navigator.clipboard
                                ?.writeText(davUrls.caldavUrl)
                                .then(() => useNoticeStore.getState().show(`Copied CalDAV URL: ${davUrls.caldavUrl}`))
                                .catch(() => useNoticeStore.getState().show(davUrls.caldavUrl));
                            }}
                          >
                            <span>{tr("CalDAV")}</span>
                          </button>
                        )}
                      </div>
                      <div data-ribbon-group-label="true">{tr("Export")}</div>
                    </div>
                    {keysHint.length > 1 && (
                      <div data-ribbon-group="true" style={{ flex: "1 1 160px", minWidth: 0 }}>
                        <div data-ribbon-group-controls="true" style={{ minWidth: 0, width: "100%" }}>
                          <span
                            title={keysHint}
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
                            {keysHint}
                          </span>
                        </div>
                        <div data-ribbon-group-label="true">{tr("Shortcuts")}</div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        );
      })()}
      {presentationMode && (
        <div
          data-cal-studio-banner
          style={{
            padding: "8px 14px",
            borderBottom: "1px solid var(--border)",
            background: "color-mix(in srgb, var(--bg-elev) 82%, var(--accent) 6%)",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            fontSize: 11,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <strong style={{ fontSize: 12.5 }}>{sheet.name || tr("Schedule")}</strong>
            <span style={{ color: "var(--text-dim)" }}>
              {mode === "month"
                ? `${months[Number(anchor.slice(5, 7)) - 1] ?? ""} ${anchor.slice(0, 4)}`
                : `${mode.toUpperCase()} · ${anchor}`}
            </span>
            {(sheet.periodBands ?? []).length > 0 && (
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                {(sheet.periodBands ?? []).slice(0, 6).map((b, i) => (
                  <span
                    key={`${b.from}-${b.to}-${i}`}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "1px 6px",
                      borderRadius: 999,
                      border: "1px solid var(--border)",
                      background: "var(--bg-panel)",
                      fontSize: 10,
                    }}
                  >
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: b.color || "var(--accent)" }} />
                    <span>{b.label || `${b.from} – ${b.to}`}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
          {milestoneGates.length > 0 && (
            <div
              data-cal-milestone-strip
              style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
            >
              <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.06em", color: "var(--text-dim)", textTransform: "uppercase" }}>
                {tr("Key milestones")}
              </span>
              {milestoneGates.map((gate) => (
                <button
                  key={gate.rowId}
                  type="button"
                  onClick={() => {
                    setAnchor(gate.date);
                    select(gate.rowId as never, null);
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "2px 7px",
                    borderRadius: 999,
                    border: "1px solid color-mix(in srgb, var(--accent) 42%, var(--border))",
                    background: "var(--bg-panel)",
                    color: "var(--text)",
                    fontSize: 10,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                  title={`${gate.title} · ${gate.date}`}
                >
                  <span style={{ color: gate.critical ? "var(--danger, #c0392b)" : "var(--accent)" }}>◆</span>
                  <span>{gate.title}</span>
                  <span style={{ color: "var(--text-dim)", fontWeight: 400 }}>{gate.date.slice(5)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {(preview || ownOff.size > 0) && mode !== "agenda" && (
        <div
          data-calendar-status
          style={{ padding: "3px 10px", fontSize: 11, color: preview?.plan.tone === "refusal" ? "var(--danger, #c0392b)" : "var(--text-dim)", borderBottom: "1px solid var(--border)", display: "flex", gap: 10, alignItems: "center" }}
        >
          {preview ? (
            <span>{preview.plan.text}</span>
          ) : (
            <>
              <span aria-hidden style={{ display: "inline-block", width: 18, height: 10, background: OWN_DAY_OFF_HATCH, border: "1px solid var(--border)", borderBottom: OWN_DAY_OFF_EDGE, color: "var(--text)" }} />
              <span>Hatched, with a dotted edge: a day off on the task's own calendar (a person's leave, a crew's shorter week). Grey days are the project's days off.</span>
            </>
          )}
        </div>
      )}

      {mode === "agenda" && !lens ? (
        <AgendaList
          entries={agenda({
            anchor,
            mode: "agenda",
            result: derived,
            rowIds: shownRowIds,
          })}
          nameOf={nameOf}
          onSelect={(id) => select(id as never, selection.columnId)}
          rowImages={showImages ? rowImages : undefined}
          onOpenImage={(img) => {
            if (img.kind === "media") useMilestoneMapViewStore.getState().openMedia(img.id);
            else setPreviewImg({ title: img.name, src: img.src });
          }}
          onContextMenuRow={(rowId, x, y) => {
            select(rowId as never, selection.columnId);
            setTaskMenu({ x, y, rowId });
          }}
        />
      ) : (
        <>
      <div style={{ display: "flex", flex: "0 0 auto" }}>
        {showWeekNumbers && (
          <div
            style={{
              width: 28,
              flexShrink: 0,
              padding: "3px 2px",
              fontSize: 10,
              textAlign: "center",
              color: "var(--text-dim)",
              borderBottom: "1px solid var(--border)",
              borderRight: "1px solid var(--border)",
            }}
          >
            {tr("Wk")}
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", flex: "1 1 auto", minWidth: 0 }}>
          {weekdayHeadings(weekStart, bcp47).map((d) => (
            <div
              key={d}
              style={{
                padding: "3px 6px",
                fontSize: 11,
                color: "var(--text-dim)",
                borderBottom: "1px solid var(--border)",
              }}
            >
              {d}
            </div>
          ))}
        </div>
      </div>

      <div ref={gridScrollRef} data-calendar-grid style={{ flex: "1 1 auto", minHeight: 0, overflow: "auto" }}>
        {grid.weeks.map((week, weekIndex) => {
          const maxVisibleLanes = Math.max(3, Math.floor((dayHeight - 28) / laneH));
          const hasOverflow = mode === "month" && !lens && week.laneCount > maxVisibleLanes;
          const visibleSegments = hasOverflow ? week.segments.filter((s) => s.lane < maxVisibleLanes) : week.segments;
          const hiddenCountByDay = new Map<DayIndex, number>();
          if (hasOverflow) {
            for (const s of week.segments) {
              if (s.lane < maxVisibleLanes) continue;
              for (let col = s.fromCol; col <= s.toCol; col++) {
                const day = week.days[col];
                if (day !== undefined) {
                  hiddenCountByDay.set(day, (hiddenCountByDay.get(day) ?? 0) + 1);
                }
              }
            }
          }
          const createMin = createDrag ? Math.min(createDrag.startDay, createDrag.endDay) : null;
          const createMax = createDrag ? Math.max(createDrag.startDay, createDrag.endDay) : null;
          const wkNum = week.days[0] !== undefined ? isoWeekNumber(week.days[0]) : null;
          return (
          <div
            key={week.days[0]}
            style={{
              position: "relative",
              display: "flex",
              minHeight: hasOverflow
                ? Math.max(dayHeight, 34 + maxVisibleLanes * laneH + 18)
                : Math.max(mode === "week" ? Math.round(dayHeight * 1.45) : dayHeight, 34 + week.laneCount * laneH),
              borderBottom: "1px solid var(--border)",
            }}
          >
            {showWeekNumbers && (
              <div
                data-cal-week-num={wkNum ?? undefined}
                style={{
                  width: 28,
                  flexShrink: 0,
                  paddingTop: 4,
                  fontSize: 9.5,
                  fontWeight: 600,
                  textAlign: "center",
                  color: "var(--text-dim)",
                  borderRight: "1px solid var(--border)",
                  background: "color-mix(in srgb, var(--bg-panel) 60%, transparent)",
                  userSelect: "none",
                }}
              >
                {wkNum !== null ? `W${String(wkNum).padStart(2, "0")}` : ""}
              </div>
            )}
            <div style={{ position: "relative", flex: "1 1 auto", minWidth: 0, display: "grid", gridTemplateColumns: "repeat(7, 1fr)" }}>
            {week.days.map((d) => {
              // ⚠ In look-ahead mode "in" means inside the WINDOW: the weeks either side of it
              // are drawn so a span crossing its edge is not cut off, and dimmed like a month
              // view's neighbouring days.
              const inMonth = lensRange
                ? d >= lensRange.from && d <= lensRange.to
                : mode === "week" ||
                  new Date(fromDayIndex(d) + "T00:00:00Z").getUTCMonth() === anchorMonth;
              const exc = exceptions.get(fromDayIndex(d));
              const target = drag !== null && d === drag.overDay;
              const inCreateRange = createMin !== null && createMax !== null && createMin !== createMax && d >= createMin && d <= createMax;
              const hiddenOnDay = hiddenCountByDay.get(d) ?? 0;
              return (
                <div
                  key={d}
                  // ⚠ The drag hit-target. A `data-day` per cell plus
                  // `elementFromPoint` gives a 2-D drag — across the week AND
                  // down to the next one — with no geometry arithmetic, and so
                  // nothing to drift out of step with the layout module.
                  data-day={d}
                  data-cal-create-preview={inCreateRange ? "true" : undefined}
                  title={exc?.note}
                  onMouseDown={(e) => {
                    if (e.button !== 0 || lens || presentationMode) return;
                    const t = e.target as HTMLElement;
                    if (t.closest("[data-cal-row], button, input, [data-cal-row-resize]")) return;
                    e.preventDefault();
                    setCreateDrag({ startDay: d, endDay: d });
                  }}
                  onDragOver={(e) => {
                    if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) {
                      e.preventDefault();
                    }
                  }}
                  onDrop={(e) => {
                    const file = e.dataTransfer?.files?.[0];
                    if (file && (PICTURE_ACCEPT.split(",").some((t) => file.type === t) || /\.(png|jpe?g|gif|webp|pdf)$/i.test(file.name))) {
                      e.preventDefault();
                      void dropImageOnDay(d, file);
                    }
                  }}
                  style={{
                    position: "relative",
                    borderRight: "1px solid var(--border)",
                    // §6.4's overlay. The SAME wash the Gantt uses for a
                    // non-working day (`Gantt.tsx`'s `nonWorking`), so the two
                    // surfaces showing the same fact do not disagree about how
                    // it looks — and a wash rather than a hue, so it reads as
                    // "nothing happens here" without competing with the spans.
                    background: inCreateRange
                      ? "color-mix(in srgb, var(--accent) 16%, transparent)"
                      : !showShading || working(d)
                        ? "transparent"
                        : "rgba(var(--wash-rgb), 0.035)",
                    boxShadow: target
                      ? "inset 0 0 0 2px var(--accent, #2c6fb5)"
                      : inCreateRange
                        ? "inset 0 0 0 1px color-mix(in srgb, var(--accent) 60%, transparent)"
                        : undefined,
                    // Days from the neighbouring month are real and carry real
                    // spans; they are dimmed, never hidden.
                    opacity: inMonth ? 1 : 0.45,
                    padding: "2px 5px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "baseline", gap: 4 }}>
                    <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                      {new Date(fromDayIndex(d) + "T00:00:00Z").getUTCDate()}
                    </span>
                    {exc?.note && (
                      <span
                        data-calendar-exception
                        style={{
                          fontSize: 10,
                          color: "var(--text-dim)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {exc.note}
                      </span>
                    )}
                    <button
                      type="button"
                      data-cal-quick-add={fromDayIndex(d)}
                      aria-label={`Add task on ${fromDayIndex(d)}`}
                      title={`Add task on ${fromDayIndex(d)}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        quickAddOnDay(d);
                      }}
                      style={{
                        marginLeft: "auto",
                        fontSize: 11,
                        lineHeight: 1,
                        padding: "0 4px",
                        background: "transparent",
                        border: "none",
                        color: "var(--text-dim)",
                        cursor: "pointer",
                      }}
                    >
                      +
                    </button>
                  </div>
                  {hiddenOnDay > 0 && (
                    <button
                      type="button"
                      data-cal-more={fromDayIndex(d)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOverflowDay(d);
                      }}
                      style={{
                        position: "absolute",
                        left: 4,
                        bottom: 4,
                        fontSize: 10,
                        fontWeight: 600,
                        lineHeight: 1.2,
                        padding: "1px 6px",
                        borderRadius: 999,
                        border: "1px solid var(--border)",
                        background: "var(--bg-panel)",
                        color: "var(--accent)",
                        cursor: "pointer",
                      }}
                    >
                      +{hiddenOnDay} {tr("more")}
                    </button>
                  )}
                </div>
              );
            })}

            {visibleSegments.map((s) => {
              const selected = s.rowId === selection.rowId;
              const label = nameOf(s.rowId);
              const own = sheet.barOverrides[s.rowId];
              const rowFmt =
                sheet.formatRules.length || own
                  ? resolveFormat(sheet.formatRules, s.rowId, readFormat, undefined, own, activeViewId).format
                  : {};
              const cellFmt =
                sheet.formatRules.length || own
                  ? resolveFormat(sheet.formatRules, s.rowId, readFormat, sheet.columns[0]?.id, own, activeViewId).format
                  : {};
              const task = derived.tasks.get(s.rowId);
              const dragging = drag?.rowId === s.rowId;
              const holdingUp = lens?.rows.predecessors.has(s.rowId) ?? false;
              const off = ownOff.get(s.rowId);
              const offHere = off ? week.days.filter((d, i) => i >= s.fromCol && i <= s.toCol && off.days.has(d)) : [];
              const occurrence = occurrences.has(s.rowId);
              const series = occurrence ? nameOf(seriesOf(s.rowId) ?? "") : "";
              const span = task ? `${fmt(task.start)} to ${fmt(task.finish)}` : "";
              const aria = [
                label || "Untitled task",
                s.milestone ? `milestone, ${task ? fmt(task.start) : ""}` : span,
                s.critical ? "critical" : "",
                occurrence ? `repeats — one occurrence of ${series || "a recurring task"}` : "",
                off ? `not worked on ${[...off.days].map((d) => fmt(fromDayIndex(d))).join(", ")} (${off.words})` : "",
              ].filter(Boolean).join(", ");
              const customFill = rowFmt.barFill ?? (!s.milestone && cellFmt.background ? cellFmt.background : undefined);
              const bgCss = s.milestone
                ? "transparent"
                : customFill
                  ? calendarFillCss(customFill)
                  : s.critical
                    ? "var(--danger, #c0392b)"
                    : "var(--accent, #22c55e)";
              const fgCss =
                rowFmt.barLabelColor ??
                cellFmt.textColor ??
                (s.milestone
                  ? "var(--text)"
                  : customFill
                    ? contrastColor(flattenFill(customFill))
                    : s.critical
                      ? "var(--danger-fg)"
                      : "var(--accent-fg)");
              const borderStyle = rowFmt.barDash?.length
                ? rowFmt.barDash[0] <= 2
                  ? "dotted"
                  : "dashed"
                : "solid";
              const radiusPx = rowFmt.barCornerRadius !== undefined ? Math.min(8, rowFmt.barCornerRadius) : rowFmt.barShape === "rounded" ? 8 : 3;
              const startEdge = !s.continuesLeft && !s.milestone;
              const edge = !s.continuesRight && !s.milestone;
              return (
                <button
                  key={`${s.rowId}-${s.fromCol}`}
                  data-cal-row={s.rowId}
                  aria-label={aria}
                  aria-describedby="calendar-keys-hint"
                  title={`${label} — ${task?.start} → ${task?.finish}${holdingUp ? " · not started, holding up work in the look-ahead" : ""}${off ? ` · hatched: not worked on its own calendar (${off.words})` : ""}${occurrence ? ` · one occurrence of ${series}` : ""}`}
                  data-lookahead-predecessor={holdingUp ? "true" : undefined}
                  onClick={() => select(s.rowId as never, selection.columnId)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setEditingRowId(s.rowId);
                    setEditingTitleDraft(label);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    select(s.rowId as never, selection.columnId);
                    setTaskMenu({ x: e.clientX, y: e.clientY, rowId: s.rowId });
                  }}
                  onFocus={() => {
                    if (useSheetStore.getState().selection.rowId !== s.rowId) select(s.rowId as never, selection.columnId);
                  }}
                  onMouseDown={(e) => beginDrag(s.rowId, "move", e)}
                  onDragOver={(e) => {
                    if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) {
                      e.preventDefault();
                      e.stopPropagation();
                    }
                  }}
                  onDrop={(e) => {
                    const file = e.dataTransfer?.files?.[0];
                    if (!file) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (PICTURE_ACCEPT.split(",").some((t) => file.type === t) || /\.(png|jpe?g|gif|webp|pdf)$/i.test(file.name)) {
                      void attachPictureToRow(s.rowId, file);
                    } else {
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result !== "string") return;
                        void conductor.dispatch("row.attachFile", {
                          rowId: s.rowId,
                          name: file.name || "attachment",
                          mime: file.type || "application/octet-stream",
                          bytes: file.size,
                          dataUrl: reader.result,
                        }).then((res) => {
                          const out = (res.ok ? res.result : { error: res.error }) as { error?: string; note?: string };
                          if (out.error) useNoticeStore.getState().show(out.error, { tone: "refusal", undoAfter: null });
                          else if (out.note) useNoticeStore.getState().show(out.note);
                        });
                      };
                      reader.readAsDataURL(file);
                    }
                  }}
                  style={{
                    position: "absolute",
                    left: `calc(${(s.fromCol / 7) * 100}% + 3px)`,
                    width: `calc(${((s.toCol - s.fromCol + 1) / 7) * 100}% - 6px)`,
                    top: 20 + s.lane * laneH,
                    height: laneH - 3,
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "0 5px",
                    fontSize: 11,
                    fontWeight: cellFmt.bold ? 700 : 400,
                    fontStyle: cellFmt.italic ? "italic" : "normal",
                    textAlign: "left",
                    color: fgCss,
                    background: bgCss,
                    border: selected
                      ? "1px solid var(--text)"
                      : rowFmt.barStroke
                        ? `${rowFmt.barStrokeWidth ?? 1}px ${borderStyle} ${rowFmt.barStroke}`
                        : "1px solid transparent",
                    boxShadow: holdingUp
                      ? "0 0 0 2px var(--danger, #c0392b)"
                      : rowFmt.barShadow
                        ? "0 1px 4px rgba(0,0,0,0.3)"
                        : undefined,
                    borderTopLeftRadius: s.continuesLeft ? 0 : radiusPx,
                    borderBottomLeftRadius: s.continuesLeft ? 0 : radiusPx,
                    borderTopRightRadius: s.continuesRight ? 0 : radiusPx,
                    borderBottomRightRadius: s.continuesRight ? 0 : radiusPx,
                    cursor: dragging ? "grabbing" : "grab",
                    pointerEvents: dragging ? "none" : "auto",
                    opacity: dragging ? 0.45 : (rowFmt.barOpacity ?? 1),
                    overflow: "hidden",
                    whiteSpace: "nowrap",
                  }}
                >
                  {startEdge && (
                    <span
                      aria-hidden
                      data-cal-start={s.rowId}
                      title="Drag to change where it starts"
                      onMouseDown={(e) => beginDrag(s.rowId, "start", e)}
                      style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 7, cursor: "ew-resize", borderLeft: "2px solid rgba(var(--wash-rgb), 0.35)" }}
                    />
                  )}
                  {offHere.map((d) => {
                    const i = week.days.indexOf(d) - s.fromCol;
                    const n = s.toCol - s.fromCol + 1;
                    return (
                      <span
                        key={`off-${d}`}
                        aria-hidden
                        data-own-day-off={d}
                        style={{ position: "absolute", top: 0, bottom: 0, left: `${(i / n) * 100}%`, width: `${100 / n}%`, boxSizing: "border-box", background: OWN_DAY_OFF_HATCH, borderBottom: OWN_DAY_OFF_EDGE, pointerEvents: "none" }}
                      />
                    );
                  })}
                  {s.milestone && (
                    <span style={{ color: rowFmt.barFill ? flattenFill(rowFmt.barFill) : s.critical ? "var(--danger, #c0392b)" : "var(--text)" }}>
                      {MILESTONE_GLYPHS[rowFmt.barMilestoneShape ?? "diamond"]}
                    </span>
                  )}
                  {occurrence && <span aria-hidden>↻</span>}
                  {showImages &&
                    (rowImages.get(s.rowId) ?? []).slice(0, 2).map((img) => (
                      <img
                        key={img.id}
                        src={img.src}
                        alt={img.name}
                        data-cal-thumb={img.id}
                        title={`${img.name} — click to preview`}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (img.kind === "media") useMilestoneMapViewStore.getState().openMedia(img.id);
                          else setPreviewImg({ title: img.name, src: img.src });
                        }}
                        style={{
                          height: 14,
                          width: 18,
                          objectFit: "cover",
                          borderRadius: 2,
                          border: "1px solid rgba(255,255,255,0.4)",
                          background: "#fff",
                          flexShrink: 0,
                          cursor: "pointer",
                        }}
                      />
                    ))}
                  {editingRowId === s.rowId ? (
                    <input
                      type="text"
                      autoFocus
                      data-cal-bar-rename-input
                      aria-label={tr("Rename task")}
                      value={editingTitleDraft}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditingTitleDraft(e.target.value)}
                      onBlur={() => commitCalendarRename(s.rowId)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitCalendarRename(s.rowId);
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          setEditingRowId(null);
                        }
                      }}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: 11,
                        padding: "0 4px",
                        border: "1px solid var(--accent)",
                        borderRadius: 2,
                        background: "var(--bg-app)",
                        color: "var(--text)",
                      }}
                    />
                  ) : (
                    <span
                      style={{
                        position: "relative",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        color: fgCss,
                      }}
                    >
                      {rowFmt.barLabel !== undefined ? rowFmt.barLabel : label}
                    </span>
                  )}
                  {edge && (
                    <span
                      aria-hidden
                      data-cal-finish={s.rowId}
                      title="Drag to change where it finishes"
                      onMouseDown={(e) => beginDrag(s.rowId, "finish", e)}
                      style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 7, cursor: "ew-resize", borderRight: "2px solid rgba(var(--wash-rgb), 0.35)" }}
                    />
                  )}
                </button>
              );
            })}
            {ghosts
              .filter((g) => g.week === weekIndex)
              .map((g) => (
                <div
                  key={`ghost-${g.rowId}-${g.fromCol}`}
                  data-cal-ghost={g.rowId}
                  aria-hidden
                  style={{
                    position: "absolute",
                    left: `calc(${(g.fromCol / 7) * 100}% + 3px)`,
                    width: `calc(${((g.toCol - g.fromCol + 1) / 7) * 100}% - 6px)`,
                    top: 20 + g.lane * laneH,
                    height: laneH - 3,
                    boxSizing: "border-box",
                    border: "2px solid var(--accent, #2c6fb5)",
                    background: "rgba(var(--wash-rgb), 0.08)",
                    borderRadius: 3,
                    pointerEvents: "none",
                  }}
                />
              ))}
            </div>
            <div
              data-cal-row-resize
              title={tr("Drag to resize day card height")}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                rowResizeRef.current = { startY: e.clientY, startHeight: dayHeight };
              }}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: -3,
                height: 6,
                cursor: "ns-resize",
                zIndex: 2,
              }}
            />
          </div>
          );
        })}
      </div>
        </>
      )}
      <span id="calendar-keys-hint" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
        {keysHint}
      </span>
      {overflowDay !== null && (() => {
        const dayIso = fromDayIndex(overflowDay);
        const rowsOnDay = shownRowIds
          .map((rid) => ({ rid, task: derived.tasks.get(rid) }))
          .filter(({ task }) => task && task.startDay <= overflowDay && task.finishDay >= overflowDay);
        return (
          <Dialog
            title={`${tr("Tasks on")} ${dayIso}`}
            confirmLabel={tr("Close")}
            onConfirm={() => setOverflowDay(null)}
            onCancel={() => setOverflowDay(null)}
          >
            <div data-cal-overflow-list style={{ display: "grid", gap: 6, maxHeight: 320, overflowY: "auto" }}>
              {rowsOnDay.map(({ rid, task }) => (
                <div
                  key={rid}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "6px 8px",
                    borderRadius: 6,
                    border: "1px solid var(--border)",
                    background: "var(--bg-app)",
                    fontSize: 12,
                  }}
                >
                  <button
                    type="button"
                    data-cal-overflow-item={rid}
                    onClick={() => {
                      select(rid as never, selection.columnId);
                      setOverflowDay(null);
                      requestAnimationFrame(() => {
                        const el = rootRef.current?.querySelector<HTMLElement>(`[data-cal-row="${CSS.escape(rid)}"]`);
                        el?.scrollIntoView({ block: "nearest" });
                        el?.focus();
                      });
                    }}
                    style={{
                      minWidth: 0,
                      flex: 1,
                      textAlign: "left",
                      background: "transparent",
                      border: "none",
                      padding: 0,
                      color: "inherit",
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {nameOf(rid) || "Untitled task"}
                    </div>
                    {task && (
                      <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                        {fmt(task.start)} → {fmt(task.finish)}
                      </div>
                    )}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    onClick={() => {
                      select(rid as never, selection.columnId);
                      setOverflowDay(null);
                      openPanel("detail");
                    }}
                  >
                    {tr("Open")}
                  </button>
                </div>
              ))}
            </div>
          </Dialog>
        );
      })()}
      {previewImg && (
        <ImageLightbox
          title={previewImg.title}
          src={previewImg.src}
          labels={{ close: tr("Close"), previous: tr("Previous"), next: tr("Next") }}
          onClose={() => setPreviewImg(null)}
        />
      )}
      {chooser.dialog}
      {taskMenu && (
        <ContextMenu
          x={taskMenu.x}
          y={taskMenu.y}
          onClose={() => setTaskMenu(null)}
          items={[
            {
              label: "Comments / Add comment…",
              onClick: () => {
                select(taskMenu.rowId as never, selection.columnId);
                useRowCommentsDialogStore.getState().openForRow(taskMenu.rowId);
              },
            },
            {
              label: "Open Row Detail",
              onClick: () => {
                select(taskMenu.rowId as never, selection.columnId);
                openPanel("detail");
              },
            },
            {
              label: "Delete task",
              separatorBefore: true,
              onClick: () => void deleteSelectedRowsWithNotice([taskMenu.rowId]),
            },
          ]}
        />
      )}
    </div>
  );
}

/**
 * §6.4's agenda — a chronological list of what starts and what finishes.
 *
 * The mode a site team reads on a phone, so it is a list and not a grid: days
 * with nothing happening are omitted entirely rather than drawn empty. A wall of
 * blank cells is what makes a month view useless on a small screen.
 */
function AgendaList({
  entries,
  nameOf,
  onSelect,
  rowImages,
  onOpenImage,
  onContextMenuRow,
}: {
  entries: ReturnType<typeof agenda>;
  nameOf: (id: string) => string;
  onSelect: (rowId: string) => void;
  rowImages?: Map<string, { id: string; kind: "media" | "attachment"; src: string; name: string }[]>;
  onOpenImage?: (img: { id: string; kind: "media" | "attachment"; src: string; name: string }) => void;
  onContextMenuRow?: (rowId: string, x: number, y: number) => void;
}) {
  if (entries.length === 0) {
    return (
      <div style={{ padding: 20, color: "var(--text-dim)", fontSize: 12 }}>
        Nothing starts or finishes in the next four weeks.
      </div>
    );
  }
  const renderThumbs = (rowId: string) =>
    (rowImages?.get(rowId) ?? []).slice(0, 3).map((img) => (
      <img
        key={img.id}
        src={img.src}
        alt={img.name}
        data-cal-agenda-thumb={img.id}
        onClick={(e) => {
          e.stopPropagation();
          onOpenImage?.(img);
        }}
        style={{
          height: 18,
          width: 24,
          objectFit: "cover",
          borderRadius: 2,
          border: "1px solid var(--border)",
          verticalAlign: "middle",
          marginRight: 6,
          cursor: "pointer",
        }}
      />
    ));
  const totalEvents = entries.reduce((sum, e) => sum + e.starting.length + e.finishing.length, 0);
  return (
    <div style={{ flex: "1 1 auto", minHeight: 0, overflow: "auto", padding: "6px 10px" }}>
      <div style={{ fontSize: 10, color: "var(--text-dim)", paddingBottom: 4, borderBottom: "1px solid var(--border)" }} data-cal-agenda-count>
        {entries.length} day{entries.length === 1 ? "" : "s"} · {totalEvents} transition{totalEvents === 1 ? "" : "s"} — click a task to select it
      </div>
      {entries.map((e) => (
        <div key={e.day} style={{ display: "flex", gap: 10, padding: "5px 0", borderBottom: "1px solid var(--border)" }}>
          <div style={{ width: 92, flex: "0 0 auto", fontSize: 11, color: "var(--text-dim)" }}>
            {fromDayIndex(e.day)}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            {e.starting.map((s) => (
              <div key={`s-${s.rowId}`} style={{ display: "flex", alignItems: "center" }}>
                {renderThumbs(s.rowId)}
                <button
                  onClick={() => onSelect(s.rowId)}
                  onContextMenu={(ev) => {
                    ev.preventDefault();
                    ev.stopPropagation();
                    onContextMenuRow?.(s.rowId, ev.clientX, ev.clientY);
                  }}
                  style={{
                    display: "block",
                    background: "transparent",
                    border: 0,
                    padding: 0,
                    font: "inherit",
                    fontSize: 12,
                    textAlign: "left",
                    cursor: "pointer",
                    color: s.critical ? "var(--danger, #c0392b)" : "var(--text)",
                  }}
                >
                  {s.milestone ? "◆ " : "▶ "}
                  {nameOf(s.rowId)}
                  <span style={{ color: "var(--text-dim)" }}>{s.milestone ? "" : " starts"}</span>
                </button>
              </div>
            ))}
            {e.finishing.map((f) => (
              <div key={`f-${f.rowId}`} style={{ display: "flex", alignItems: "center" }}>
                {renderThumbs(f.rowId)}
                <button
                  onClick={() => onSelect(f.rowId)}
                  onContextMenu={(ev) => {
                    ev.preventDefault();
                    ev.stopPropagation();
                    onContextMenuRow?.(f.rowId, ev.clientX, ev.clientY);
                  }}
                  style={{
                    display: "block",
                    background: "transparent",
                    border: 0,
                    padding: 0,
                    font: "inherit",
                    fontSize: 12,
                    textAlign: "left",
                    cursor: "pointer",
                    color: f.critical ? "var(--danger, #c0392b)" : "var(--text-dim)",
                  }}
                >
                  {"◀ "}
                  {nameOf(f.rowId)}
                  <span style={{ color: "var(--text-dim)" }}> finishes</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
