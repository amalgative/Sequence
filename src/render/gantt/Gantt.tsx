/**
 * The Gantt — `spec.md` §6.2, `plan.md` A7, ROADMAP 3.1.
 *
 * Canvas, not DOM. The grid is DOM because it needs text selection, IME and
 * accessibility; the timeline is a drawing surface with thousands of bars, links
 * and overlays, where canvas wins outright. Different problems, different
 * answers — A7.
 *
 * It draws the **row model `ScheduleView` hands it** — the same object the grid
 * gets — so the two panels always agree on which rows are visible and in what
 * order. A Gantt that disagrees with the grid beside it about row 40 is worse
 * than no Gantt.
 *
 * ⚠ It used to call `arrange()` itself, and **without the filter or the collapse
 * set**. Filtering the sheet or folding a phase therefore drew a short grid
 * against a full timeline, index for index — precisely the misalignment this
 * comment claimed was fixed. See `../rowModel.ts`.
 *
 * Every date drawn here comes from the engine result (A5). Nothing in this file
 * computes a date, and nothing it draws is stored.
 */

import { activeBaseline } from "../../model/baseline";
import { comparisonBars } from "../../engine/scenarioCompare";
import { extractExecutiveMilestoneGates } from "../../engine/milestoneGates";
import { reviewGhostFor, useLevellingReviewStore } from "../../state/levellingReviewStore";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { sharedScenarioList, useSheetStore } from "../../store/sheetStore";
import { menuKeepsSelection, sameRows, selectedRowIds, selectRowSet, toggleRow } from "../../store/rowSelection";
import { autoScrollStep, bandArea, bandBetween, barPressIntent, barsInBand, clampToContent, isBand, onBareSurface, type Band } from "./multiSelect";
import { planGroupMove } from "./groupMove";
import { useSettingsStore } from "../../state/settingsStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { AssignmentSchema, RESOURCE_DRAG_TYPE } from "../../model/assignment";
import { validateAttachmentSize } from "../../model/attachment";
import { consumeDraggedExplorerFile, EXPLORER_DRAG_MIME } from "../../state/fileExplorerStore";
import { newId } from "../../model/ids";
import { barRect, buildTimescale, dayAt, isInWindow, tickLabelPlace, xOf, xOfDate } from "./timescale";
import { commitDragPlan, planBarDrag, previewDrag, writesKey, type BarDragZone, type DragPreview } from "./dragPreview";
import { liveSnapSay } from "../dragSnap";
import { planProgressDrag } from "./progressDrag";
import { panPixels, panTo, wheelIntent, wheelZoomFactor, zoomAt } from "./wheelZoom";
import { useNoticeStore } from "../../state/noticeStore";
import { formatDate } from "../../model/displayFormat";
import { progressLine } from "../../engine/progressLine";
import { edgeKey, visibleLinks, type LinkMode } from "./linkVisibility";
import { ganttEmphasis, linkEmphasisAlpha, rowEmphasisAlpha } from "./emphasis";
import { barLabelPlacements } from "./barLabels";
import { labelledBars, labelReaches, labelRightEdges as labelRightEdgesAt, type LabelReach } from "./labelEdges";
import { BarFormatMemo } from "./barFormats";
import { contrastBand, fillSegments, flattenFill, gradientEndpoints, isSolidFill, type BarFill } from "../../model/barFill";
import { bandRect, barPolygon, hairlineRect, milestonePoints, splitBands, type MilestoneShape } from "../../model/barShape";
import {
  HIDDEN_END_DASH,
  lagLabel,
  linkState,
  linkStyle,
  type LinkState,
} from "../../model/linkStyle";
import { contrastColor } from "../../theme/themes";
import { ContextMenu, type ContextMenuItem } from "../../common/ContextMenu";
import { conductor } from "../../conductor/actions";
import { useT } from "../../i18n";
import { barMenuEntries, barStyleRows, constraintChoices, onEmptySpace, TIMELINE_MENU, unlinkChoices, type BarMenuChoice, type BarMenuEntry, type BarStyleId } from "./barMenu";
import { runInShell } from "../../state/shellActions";
import { linkRefusal } from "../../model/linkEdit";
import { OVERRIDE } from "../../model/formatting";
import { isGroupable } from "../../model/column";
import { openPanel } from "../../model/viewSurfaces";
import { logicEarliest, logicEarliestOfGroup, rowNameOf, SUMMARY_REFUSAL, type MoveLimit, type MoveWrite } from "../scheduleMove";
import { painterArmed, paintRows } from "../formatPainterClick";
import { progressCalendarFor } from "./progressCalendar";
import { nonWorkingDayOf } from "./nonWorkingShading";
import { drawDataDateMarker, drawDateOverlays } from "./dateOverlays";
import { fromDayIndex, toDayIndex } from "../../model/dates";
import { hasNeck, neckSegments, type DaySpan } from "../../model/necking";
import type { TaskResult } from "../../engine/schedule/types";
import { cursorFor, zoneAt, type BarBox, type Zone } from "./hitTest";
import { gapRects, pieceRects, planSplitDrag, splitHitAt, type PieceRect } from "./splitBar";
import { splitJoinY } from "../../model/splitPieces";
import { recurringMarks, type OccurrenceMark } from "./recurringBar";

/** No recurring task's marks — what `draw` reads before the schedule exists. */
const NO_RECURRING: ReadonlyMap<string, OccurrenceMark[]> = new Map();
import { badgeAt, mediaBadges, mediaResizeHandle, type BarPlace, type MediaBadge } from "../../output/mediaBadges";
import { ganttUnderlayRect } from "../../output/underlay";
import { useMilestoneMapViewStore } from "../../state/milestoneMapViewStore";
import { mediaScaleFactor, useGanttMediaStore } from "../../state/ganttMediaStore";
import { PICTURE_ACCEPT, usePictureChooser } from "../milestoneMap/usePictureChooser";

/**
 * §6.6's thumbnails, decoded once per picture and shared by every Gantt. ⚠ A canvas draws only an
 * image that has LOADED, so the first frame after an attach paints a placeholder and the load
 * triggers one redraw (`mediaLoaded`) — never a blank where the picture belongs.
 */
const mediaImages = new Map<string, HTMLImageElement>();
import { findSystemColumn } from "../../model";
import { readLinks } from "../../model/predecessorCell";
import { varianceFor } from "../../model/baseline";

import { ADD_ROW_HEIGHT, HEADER_HEIGHT, barGeometry, lineAt } from "../layout";
import type { DisplayModel } from "../rowModel";
import { drawnWindow, timelineWindow, todayLocal } from "./viewport";
import { makeValueReader, resolveFormat } from "../../model/formatting";
import { useTodayIso } from "../../state/useTodayIso";
import { useRulesPanelStore } from "../../state/rulesPanelStore";
import { useStudioModeStore } from "../../state/studioModeStore";

interface Palette {
  bg: string;
  panel: string;
  border: string;
  text: string;
  dim: string;
  accent: string;
  danger: string;
  nonWorking: string;
  nonWorkingBold: string;
  rowHighlight: string;
}

function palette(el: HTMLElement): Palette {
  const s = getComputedStyle(el);
  const v = (n: string, fallback: string) => s.getPropertyValue(n).trim() || fallback;
  const washRgb = v("--wash-rgb", "230, 232, 236");
  return {
    bg: v("--bg-app", "#0f1013"),
    panel: v("--bg-panel", "#16181d"),
    border: v("--border", "#2a2e37"),
    text: v("--text", "#e6e8ec"),
    dim: v("--text-dim", "#9aa0ab"),
    accent: v("--accent", "#22c55e"),
    danger: v("--danger", "#ff5c5c"),
    // Weekend shading has to read as "nothing happens here" without competing
    // with the bars, so it is a wash over the background rather than its own hue.
    // ⚠ The wash COLOUR comes from the theme (`--wash-rgb`, derived from --text)
    // and only the alpha is fixed here. It was a hardcoded white, which is a
    // wash on a dark background and invisible on a light one — measured at 1
    // level of one channel in the light theme, against 8 in the dark.
    nonWorking: `rgba(${washRgb}, 0.035)`,
    nonWorkingBold: `rgba(${washRgb}, 0.09)`,
    // The selected row's band. Same wash, heavier, for the same reason.
    rowHighlight: `rgba(${washRgb}, 0.05)`,
  };
}

/**
 * §6.2's relationship-line base weight now lives in `settings.gantt.linkWeight`.
 */

function roundedRectPath(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  c.beginPath();
  if (r <= 0) {
    c.rect(x, y, w, h);
    return;
  }
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function paintFillInPath(
  c: CanvasRenderingContext2D,
  fill: BarFill,
  barRect: { x: number; y: number; w: number; h: number },
  pathOf: () => void,
  alpha: number,
  shadow?: boolean,
): void {
  c.save();
  c.globalAlpha = alpha;
  if (shadow) {
    c.shadowColor = "rgba(0, 0, 0, 0.32)";
    c.shadowBlur = 5;
    c.shadowOffsetX = 0;
    c.shadowOffsetY = 2;
  }
  if (isSolidFill(fill)) {
    c.fillStyle = fill;
    pathOf();
    c.fill();
  } else if (fill.kind === "gradient") {
    const g = gradientEndpoints(fill, barRect);
    const ramp = c.createLinearGradient(g.x0, g.y0, g.x1, g.y1);
    ramp.addColorStop(0, fill.from);
    ramp.addColorStop(1, fill.to);
    c.fillStyle = ramp;
    pathOf();
    c.fill();
  } else {
    if (fill.background) {
      c.fillStyle = fill.background;
      pathOf();
      c.fill();
    } else if (shadow) {
      c.fillStyle = "rgba(0, 0, 0, 0.08)";
      pathOf();
      c.fill();
    }
    c.shadowColor = "transparent";
    c.shadowBlur = 0;
    c.shadowOffsetY = 0;
    c.save();
    pathOf();
    c.clip();
    c.strokeStyle = fill.color;
    c.lineWidth = fill.weight;
    c.lineCap = "round";
    c.beginPath();
    for (const [x1, y1, x2, y2] of fillSegments(fill, barRect)) {
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
    }
    c.stroke();
    c.restore();
    c.lineCap = "butt";
  }
  c.restore();
}

function drawMilestoneGlyph(
  c: CanvasRenderingContext2D,
  kind: MilestoneShape,
  cx: number,
  cy: number,
  s: number,
  fill: BarFill,
  opts: { opacity: number; stroke?: string; strokeWidth?: number; dash?: number[]; shadow?: boolean },
): void {
  const glyph = milestonePoints(kind, cx, cy, s);
  const pathOf = () => {
    c.beginPath();
    if (glyph.circle) {
      c.arc(cx, cy, s, 0, Math.PI * 2);
      c.closePath();
    } else if (glyph.points) {
      glyph.points.forEach(([px, py], idx) => (idx === 0 ? c.moveTo(px, py) : c.lineTo(px, py)));
      c.closePath();
    }
  };
  paintFillInPath(
    c,
    fill,
    { x: cx - s, y: cy - s, w: s * 2, h: s * 2 },
    pathOf,
    opts.opacity,
    opts.shadow,
  );
  if (opts.stroke || (opts.strokeWidth && opts.strokeWidth > 0)) {
    c.save();
    c.globalAlpha = opts.opacity;
    c.strokeStyle = opts.stroke ?? flattenFill(fill);
    c.lineWidth = opts.strokeWidth ?? 1;
    if (opts.dash?.length) c.setLineDash(opts.dash);
    pathOf();
    c.stroke();
    c.restore();
  }
}

/**
 * §6.2's arrowhead: a small filled triangle at the SUCCESSOR end, and nothing at
 * the predecessor end. Direction is the only thing an endpoint encodes.
 *
 * One function because it is drawn from three places (a normal link, a link with a
 * hidden end, and — were it ever needed — the plotter's equivalent), and three
 * copies of an arrow is three chances for one of them to point the wrong way.
 */
function arrowInto(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  fill: string,
  alpha: number,
): void {
  c.globalAlpha = alpha;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x - 5, y - 3);
  c.lineTo(x - 5, y + 3);
  c.closePath();
  c.fillStyle = fill;
  c.fill();
}

interface Drag {
  rowId: string;
  zone: Zone;
  startX: number;
  dx: number;
}

/** A relationship being drawn. `overId` is the row under the pointer, if valid. */
interface LinkDrag {
  fromId: string;
  x: number;
  y: number;
  overId: string | null;
  refusal: string | null;
}

/** A wheel zoom gesture ends after this long without another Ctrl/Cmd+wheel event — see `zoomPending`. */
const GESTURE_IDLE_MS = 250;

/** The canvas font every Gantt label is drawn in — `setup()` below sets the same. */
const LABEL_FONT = '11px system-ui, -apple-system, sans-serif';
let measureCtx: CanvasRenderingContext2D | null | undefined;
const labelWidths = new Map<string, number>();
/** Text width in the label font, or null where there is no canvas to ask. */
function labelMeasure(): ((text: string) => number) | null {
  if (measureCtx === undefined) {
    measureCtx = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
    if (measureCtx) measureCtx.font = LABEL_FONT;
  }
  const ctx = measureCtx;
  // ⚠ Cached by text: a label's width does not depend on the zoom, and the wheel zoom re-runs
  // `labelRightEdges` every frame — re-measuring every label of a 10,000-row programme each time.
  return ctx
    ? (text) => {
        let w = labelWidths.get(text);
        if (w === undefined) {
          if (labelWidths.size > 50_000) labelWidths.clear();
          w = ctx.measureText(text).width;
          labelWidths.set(text, w);
        }
        return w;
      }
    : null;
}

/** What a bar-menu verb says when it worked — a sentence, optionally in the refusal tone, or nothing. */
type Said = string | { text: string; tone: "info" | "refusal" } | null;

/**
 * Dispatch one of the bar menu's actions and say what happened in the transient notice — with
 * **Undo** when the sheet changed, exactly as a drag does (`state/noticeStore.ts`).
 *
 * ⚠ A refusal is SAID, never swallowed: a click on a menu item that silently did nothing reads as a
 * broken product. The two refusal shapes the actions use are read here — `{ error }`, and
 * `comment.add`'s `{ posted: false, reason }`.
 */
async function announce(action: string, params: Record<string, unknown>, said: (result: Record<string, unknown> | null) => Said): Promise<void> {
  const before = useSheetStore.getState().sheet;
  const r = await conductor.dispatch(action, params);
  const res = r.ok ? ((r.result ?? null) as Record<string, unknown> | null) : null;
  const notice = useNoticeStore.getState();
  const error = !r.ok ? r.error : typeof res?.error === "string" ? res.error : res?.posted === false ? String(res.reason ?? "") : null;
  if (error) {
    notice.show(error, { tone: "refusal", undoAfter: null });
    return;
  }
  const s = said(res);
  if (!s) return;
  const after = useSheetStore.getState().sheet;
  const { text, tone } = typeof s === "string" ? { text: s, tone: "info" as const } : s;
  notice.show(text, { tone, undoAfter: after !== before ? after : null });
}

export function Gantt({
  model,
  pxPerDay,
  linkMode,
  onScaleLabel,
  scrollRef,
  surfaceLabel,
  surfaceDescribedBy,
  onScroll,
  headerHeight = HEADER_HEIGHT,
  lookAheadWindow = null,
  onZoom,
  labelReachRef,
}: {
  /**
   * Ctrl/Cmd+scroll and pinch — the new zoom (2026-10-03). ⚠ The SAME `pxPerDay` state the
   * toolbar's − and + and the zoom chords write, owned by `ScheduleView`: one zoom, many doors.
   * The anchoring scroll is this component's, applied once the new scale has rendered.
   */
  onZoom?: (pxPerDay: number) => void;
  /** ⚠ A PROP. See the note at the top of the file, and `../rowModel.ts`. */
  model: DisplayModel;
  pxPerDay: number;
  /**
   * §6.2's link modes. ⚠ Not a boolean any more: "all" is the useless setting on
   * a real programme, where there are more links than bars and drawing them all
   * is a grey wash. See `./linkVisibility.ts`.
   */
  linkMode: LinkMode;
  onScaleLabel?: (label: string) => void;
  scrollRef?: (el: HTMLDivElement | null) => void;
  /** What is selected, for the surface's accessible name. See the element below. */
  surfaceLabel?: string;
  /** Id of the sentence that says the grid is the keyboard way through the same rows. */
  surfaceDescribedBy?: string;
  onScroll?: (top: number) => void;
  /**
   * §12.7 — the band the GRID's angled headers need, which this panel must match
   * or the two halves start their first row at different heights.
   *
   * ⚠ Decided in `ScheduleView` and handed to both, never computed here: the
   * Gantt cannot see the columns' angles and the grid cannot see the timescale's
   * minimum. See `screenHeaderHeight` in `../layout`.
   */
  headerHeight?: number;
  /**
   * §5.5 — the look-ahead's window while the main view shows it (2026-10-03), drawn as a
   * tinted band so "the next three weeks" is visible as a place on the timescale, and guaranteed
   * to be ON the timescale even when it runs past the programme's last finish. `null` otherwise.
   */
  lookAheadWindow?: { from: string; to: string } | null;
  /**
   * Where the labels of given rows end, at any zoom (`./labelEdges.ts`'s `labelReaches`; every row
   * for `null`) — read by `ScheduleView`'s fits so *Zoom to selection*, a double-clicked summary and
   * *Zoom to fit* keep the fitted rows' right-hand labels on screen (`viewport.fitView`). Published
   * here because only the Gantt holds the labels' text and their font.
   */
  labelReachRef?: { current: ((rowIds: readonly string[] | null) => LabelReach[]) | null };
}) {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  // §5.1's on-demand comparison. ⚠ The ID only, not the whole view: subscribing
  // to `view` would re-render the Gantt on every keystroke in the filter box.
  const compareBaselineId = useSheetStore((s) => s.view.compareBaselineId);
  const secondaryBaselineId = useSheetStore((s) => s.view.secondaryBaselineId ?? null);
  const showGanttBadges = useSheetStore((s) => Boolean(s.view.showGanttBadges));
  const compareScenarioId = useSheetStore((s) => s.view.compareScenarioId);
  const collapsedList = useSheetStore((s) => s.view.collapsed);
  const select = useSheetStore((s) => s.select);
  const headerRef = useRef<HTMLCanvasElement>(null);
  const bodyRef = useRef<HTMLCanvasElement>(null);
  /**
   * ⚠⚠ **The CONTENT box — the whole programme's width and height — which the canvas no longer is.**
   * The body canvas used to be as large as the programme, and at 10,000 rows that is 26,000 ×
   * 260,000 px: past every browser's canvas limit, so the timeline was BLANK (and each redraw tried
   * to allocate it again — seconds a click). It is now the size of the viewport, kept over the
   * visible part of this box, and draws only what is there (2026-10-02).
   *
   * ⚠ Every pointer position is measured against THIS box, not the canvas: a bar's `x`/`y` are
   * content coordinates, exactly as they were when the canvas was the content.
   */
  const contentRef = useRef<HTMLDivElement | null>(null);
  const hScrollRef = useRef<HTMLDivElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 800, h: 400 });
  /** §7.3 — the same writer the Resources panel's button uses. */
  const assign = useSheetStore((s) => s.assign);
  /**
   * ⚠⚠ **`resource.assign` refuses a resource that is not in the pool, and this
   * drop did not** — found 2026-08-21 by sweeping for a rule enforced at one
   * door and not another, which is the shape that produced `column.convertType`
   * the same day. The payload comes from a rendered pool row, so it is valid in
   * practice; the divergence is the defect, because "valid in practice" is what
   * every bypass says right up until the pool changes under a held drag.
   */
  const pool = useResourcePoolStore((s) => s.pool);
  const [drag, setDrag] = useState<Drag | null>(null);
  /**
   * The live preview of a move or resize — the schedule re-run as release would leave it, and every
   * row that would move (2026-10-03). See `./dragPreview.ts`. Null between drags.
   */
  const [preview, setPreview] = useState<DragPreview | null>(null);
  /** Where each ghost was drawn and where its original is — for the probe, alongside `boxes`. */
  const ghostBoxes = useRef(new Map<string, { from: { x: number; width: number }; to: { x: number; width: number } }>());
  /** §4.2 — a split bar's pieces as drawn on the last frame (ghost or not), for the hit-test and the probe. */
  const pieceBoxes = useRef(new Map<string, PieceRect[]>());
  /**
   * The emphasis each row and link was PAINTED with on the last frame — rows by id, links by
   * `pred>succ` — for the probe, alongside `boxes`: a canvas has no DOM to ask whether a bar was muted.
   */
  const drawnAlpha = useRef({ rows: new Map<string, number>(), links: new Map<string, number>() });
  /** The thin baseline (or Compare scenarios) bars as drawn on the last frame, by row — for the probe. */
  const baselineBoxes = useRef(new Map<string, { x: number; width: number }>());
  const [link, setLink] = useState<LinkDrag | null>(null);
  const [cursor, setCursor] = useState("default");
  /** §6.2's bar context menu — anchored at the cursor, null when closed. */
  const [menu, setMenu] = useState<{ x: number; y: number; rowId: string; splitAt?: { date: string; gap?: number } } | null>(null);
  /**
   * The bar menu's second level — *Unlink*'s links or *Set constraint*'s types — opened where the
   * first menu was, so the choice appears under the cursor that asked for it (the grid's quantity
   * link picker does the same). Items are built when it opens; null when closed.
   */
  const [choices, setChoices] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);
  /** The menu on EMPTY timeline space (`TIMELINE_MENU`) — anchored at the cursor, null when closed. */
  const [timelineMenu, setTimelineMenu] = useState<{ x: number; y: number; date: string | null } | null>(null);
  /** *Link to…*'s pick mode: the row a link is being drawn FROM until the next click. */
  const [picking, setPicking] = useState<string | null>(null);
  const boxes = useRef(new Map<string, BarBox>());
  /** §6.6 — the thumbnails drawn on the last frame, so a click opens the picture it landed on. */
  const mediaBoxes = useRef<MediaBadge[]>([]);
  /** §6.6 — the view's underlays, behind the bars. A view property, so read from the live view. */
  const underlays = useSheetStore((s) => s.view.underlays);
  const showMedia = useGanttMediaStore((s) => s.showMedia);
  const mediaScale = useGanttMediaStore((s) => s.mediaScale);
  const [mediaLoaded, setMediaLoaded] = useState(0);
  const attachTargetRowRef = useRef<string | null>(null);
  const imageFileRef = useRef<HTMLInputElement>(null);
  const imageChooser = usePictureChooser((msg, error) =>
    useNoticeStore.getState().show(msg, error ? { tone: "refusal", undoAfter: null } : {}),
  );
  const attachPictureFileToRow = async (rowId: string, file: File) => {
    const pic = await imageChooser.choose(file);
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
      useGanttMediaStore.getState().setShowMedia(true);
      useNoticeStore.getState().show(res.note ?? `Attached “${pic.name}”.`);
    }
  };

  /**
   * Dev-only handle, matching `__sqStore`, `__sqComments`, `__sqHistory` and the
   * rest — `NEXT_SESSION.md`'s *"how to reach any state, no display, no Tauri"*.
   *
   * ⚠⚠ **The Gantt is a CANVAS, so it has no DOM a harness can hit-test against**,
   * and every attempt to drive a bar drag by guessing coordinates off the raster
   * failed: a y between row bands picked up a link line, a colour filter found
   * only the summary bar, and a min-to-max extent measured the labels. **The
   * geometry the component itself hit-tests with is the only reliable answer**,
   * and this is that map — bar `x`/`width`/`y`/`height` in CANVAS coordinates,
   * keyed by row id, plus the canvas to turn them into client coordinates.
   *
   * ⚠ Refs, not snapshots, so it stays current as the programme redraws.
   */
  const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
  if (viteEnv?.DEV) {
    // ⚠ `canvas` is the CONTENT box since 2026-10-02 (see `contentRef`): it is what the boxes are
    // measured against and the element as wide as the programme — what a probe reading this
    // handle's `getBoundingClientRect()` and `style.width` has always meant by "the canvas".
    // `ghosts`: during a move or resize, each row that would move — its drawn original (`from`) and
    // the ghost (`to`), content coordinates like `boxes`. `pxPerDay` is the zoom drawn.
    (globalThis as unknown as { __sqGantt?: unknown }).__sqGantt = { boxes, canvas: contentRef, ghosts: ghostBoxes, pxPerDay, drawnAlpha, pieces: pieceBoxes, baselineBars: baselineBoxes };
  }

  const { rows, lines, lineOfRow, metrics } = model;
  /**
   * The selected rows, in display order — the grid's range plus rows picked one at a time (decided
   * 2026-10-06: several bars at once). ONE selection with the grid: `store/rowSelection.ts`.
   */
  const order = useMemo(() => rows.map((a) => a.row.id as string), [rows]);
  const selectedIds = useMemo(() => new Set(selectedRowIds(selection, order)), [selection, order]);
  /** The rubber band being drawn on empty timeline space, content coordinates; null otherwise. */
  const [band, setBand] = useState<Band | null>(null);
  /**
   * ⚠ Rows are NOT uniform any more — a §3.5 bar height above 1 grows its own
   * row (`layout.rowHeightFor`). `lineTop`/`lineH` replace every
   * `i * rowHeight`, and `lineAt` replaces every `y / rowHeight`. Getting one
   * wrong puts a bar, or a click, on the wrong task.
   */
  const lineTop = (li: number) => metrics.offsets[li] ?? 0;
  const lineH = (li: number) => metrics.heights[li] ?? rowHeight;
  const barLabels = useSheetStore((s) => s.view.barLabels);
  const ganttLook = useSettingsStore((s) => s.settings.gantt);
  const activeViewId = useSheetStore((s) => s.view.activeViewId);
  // §6.2 — the user's tier pair, or null to let the zoom decide (the original).
  const chosenTiers = useSheetStore((s) => s.view.timescale);
  /**
   * §18.2.1's Grid ▸ Dates and units ▸ "First day of the week".
   *
   * ⚠⚠ **`buildTimescale` took this argument from the day the row was built and
   * this call site never passed it**, so the setting was authorable, persisted,
   * searchable — and the week band started on Monday whatever it said. The
   * module's own default made the omission invisible: every caller compiled.
   * `settingsReaders.test.ts` now fails the gate on a setting nothing reads.
   */
  const weekStart = useSettingsStore((s) => s.settings.grid.firstDayOfWeek);
  const { bcp47, tr } = useT();
  // ⚠ The LIVE row height, the same field the grid reads. See ViewState.rowHeight.
  const rowHeight = useSheetStore((s) => s.view.rowHeight);
  // ⚠ `comparisonBars` — the same choice the timeline's sentence reads (`ScheduleView`), so it
  // cannot announce the baseline while this draws a scenario.
  // 0.6.6 — while a levelling proposal is being reviewed, ITS positions are the ghost bars (only for
  // the sheet it was made against: `reviewGhostFor`).
  const levellingGhost = useLevellingReviewStore((s) => reviewGhostFor(s, sheet));
  // 0.6.6 — a scenario a colleague shared with the room draws too; it is not in `sheet.scenarios`.
  const sharedScenarios = useSheetStore(sharedScenarioList);
  const comparison = useMemo(
    () => comparisonBars(sheet, compareBaselineId, compareScenarioId, levellingGhost, sharedScenarios),
    [sheet.baselines, sheet.schedule.primaryBaselineId, compareBaselineId, compareScenarioId, compareScenarioId ? sheet : null, levellingGhost, sharedScenarios],
  );
  const primaryBaseline = comparison.baseline;
  /** Drawing a levelling proposal rather than a baseline or a scenario — drawn in the accent, stronger. */
  const ghostIsProposal = comparison.proposal === true;
  const secondaryBaseline = useMemo(
    () =>
      !ghostIsProposal && secondaryBaselineId && secondaryBaselineId !== primaryBaseline?.id
        ? sheet.baselines.find((b) => b.id === secondaryBaselineId) ?? null
        : null,
    [ghostIsProposal, secondaryBaselineId, primaryBaseline?.id, sheet.baselines],
  );

  /**
   * The window: the programme's own span, padded so bars are not flush to the edge.
   *
   * ⚠ Moved to `./viewport.ts` 2026-08-27 — the keyboard's *Fit* and *Scroll to*
   * chords must move the SAME window this draws, and a second copy of the pad
   * would put them a few days apart with nothing to catch it.
   */
  const programmeWindow = useMemo(() => {
    const w = timelineWindow(derived);
    // ⚠ Only ever LATER: `from` is what every scroll calculation in `ScheduleView` measures from
    // (`timelineWindow(derived).from`), and moving it here would put every one of them off by the
    // difference. A window stepped past the last finish extends the end, which moves nothing.
    if (w && lookAheadWindow && lookAheadWindow.to > w.to) return { from: w.from, to: fromDayIndex(toDayIndex(lookAheadWindow.to) + 2) };
    return w;
  }, [derived, lookAheadWindow?.to]);

  /**
   * The value reader §3.5's rules and §6.2's labels read through — the same arguments the draw
   * built it from on every frame, now built once per change of what it reads.
   */
  const todayIso = useTodayIso();
  const readValue = useMemo(
    () => (derived ? makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet, compareBaselineId), todayIso) : null),
    [sheet, derived, compareBaselineId, todayIso],
  );

  /**
   * Each row's §3.5 bar format — `./barFormats.ts`. The rules are compiled once per change of the
   * rules; the label pass and the hit boxes ask every row for ONE property (`labelOf`, `heightOf`),
   * evaluating only the rules that set it; the full format (`formatOf`) is resolved only for the rows
   * a frame PAINTS, and kept per row across changes on what it reads — so a one-cell edit re-resolves
   * one row, not 10,000 (~14 ms on the first frame after any change, until 2026-10-07).
   *
   * ⚠ The memo outlives a change on purpose (a ref); each frame still answers only for its own
   * rules, overrides and reader — see `BarFormatMemo`.
   */
  const barFormatMemo = useRef<BarFormatMemo | null>(null);
  const barFormats = useMemo(
    () =>
      readValue
        ? (barFormatMemo.current ??= new BarFormatMemo()).frame(
            sheet.formatRules,
            sheet.barOverrides,
            readValue,
            activeViewId,
          )
        : null,
    [sheet.formatRules, sheet.barOverrides, readValue, activeViewId],
  );

  /**
   * Where each bar's labels END, in canvas x — so the timescale can run on far
   * enough to hold them (`drawnWindow`). Found 2026-09-28: the window stopped
   * seven days past the last finish and the last bars' labels were cut off.
   *
   * ⚠ The SAME placement function, value reader and §3.5 rule label the draw
   * below uses, and the same font — a second idea of where a label goes would
   * size the timeline for a label that is drawn somewhere else.
   * ⚠ Only `from` and `pxPerDay` place a bar, and `drawnWindow` never moves
   * `from`, so measuring against the programme's window is measuring the bars
   * where they are drawn.
   */
  // ⚠ In two halves (`labelEdges.ts`): the labels' TEXT once per change of what it reads, and only
  // the placing and measuring per zoom — the wheel zoom re-runs the second half every frame.
  const bars = useMemo(
    () =>
      derived && readValue && barFormats
        ? labelledBars({ sheet, rows, derived, slots: barLabels, read: readValue, ruleLabelOf: barFormats.labelOf })
        : [],
    [derived, rows, sheet, barLabels, readValue, barFormats],
  );
  const labelRightEdges = useMemo(() => {
    if (!programmeWindow || !derived || !readValue) return [];
    const measure = labelMeasure();
    if (!measure) return [];
    const base = buildTimescale(programmeWindow.from, programmeWindow.to, pxPerDay, chosenTiers, weekStart, bcp47);
    return labelRightEdgesAt(bars, base, measure);
  }, [programmeWindow, derived, readValue, bars, pxPerDay, chosenTiers, weekStart, bcp47]);

  const window_ = useMemo(
    () => (programmeWindow ? drawnWindow(programmeWindow, labelRightEdges, pxPerDay) : null),
    [programmeWindow, labelRightEdges, pxPerDay],
  );

  const ts = useMemo(
    () => (window_ ? buildTimescale(window_.from, window_.to, pxPerDay, chosenTiers, weekStart, bcp47) : null),
    [window_, pxPerDay, chosenTiers, weekStart, bcp47],
  );

  /**
   * The calendar the progress line walks (§4.7).
   *
   * ⚠ The DEFAULT calendar for every row, because a sheet cannot hold a project
   * calendar yet — the same limitation ROADMAP 3.7 records for the calendar
   * view. `progressLine` takes a `calendarFor(rowId)` seam rather than a single
   * calendar, so §4.1's per-row calendars drop in here without touching the
   * module or its tests.
   */
  // ⚠⚠ Lifted to `progressCalendar.ts` on 2026-08-28 because the timeline now
  // SAYS this deviation as well as drawing it, and the two must not be able to
  // disagree. `window_` is what `ts` was built from, so the compiled range is
  // identical — see that module for why the ±400 padding is load-bearing.
  /**
   * Recurring tasks' occurrence marks (`./recurringBar.ts`), built once per change of the schedule,
   * the rows or the zoom. ⚠ It was built inside `draw`, so every scroll frame walked the sheet's rows
   * once per recurring task (0.6.5 performance pass).
   */
  const recurringByTask = useMemo(
    () => (ts && derived ? recurringMarks(ts, sheet, derived.tasks) : null),
    [ts, derived, sheet.rows, sheet.columns, sheet.recurrences],
  );

  /**
   * The calendars the progress line walks (§4.7) — each row on the calendar the engine planned it
   * on (its own, its people's, else the project's). ⚠ The DEFAULT calendar for every row until 0.6.5.
   */
  // ⚠⚠ Lifted to `progressCalendar.ts` on 2026-08-28 because the timeline now
  // SAYS this deviation as well as drawing it, and the two must not be able to
  // disagree. `window_` is what `ts` was built from, so the compiled range is
  // identical — see that module for why the ±400 padding is load-bearing.
  // ⚠ Keyed on what `scheduleCalendarsFor` reads, so a scroll or a format edit does not recompile.
  const progressCalendar = useMemo(
    () => progressCalendarFor(sheet, derived, window_),
    [derived, window_, sheet.schedule, sheet.columns, sheet.rows, sheet.assignments, sheet.resourceCalendars, sheet.resourcingEnabled],
  );

  /**
   * Which days the timeline shades as non-working — the PROJECT calendar's, over the drawn window
   * (`./nonWorkingShading.ts`). ⚠ Saturday and Sunday, written out in `draw`, until 0.6.5.
   */
  const nonWorkingDay = useMemo(
    () => (ts ? nonWorkingDayOf(sheet, ts.from, ts.to) : () => false),
    [ts, sheet.schedule],
  );

  /**
   * Which relationship lines are shown, and §4.7's progress points — both a function of the
   * schedule, never of where the viewport is, so a SCROLL frame must not redo them. Same calls
   * the draw made, with the same arguments.
   */
  /**
   * "Highlight critical path" and "Trace drivers / successors" — which bars and links stay bright;
   * everything else is muted, never hidden. See `./emphasis.ts`. `null` when neither is on.
   */
  const highlightCritical = useSheetStore((s) => s.view.highlightCritical);
  const trace = useSheetStore((s) => s.view.trace);
  const clientTimeline = useStudioModeStore((s) => s.clientTimeline);
  const milestoneGates = useMemo(
    () => (clientTimeline ? extractExecutiveMilestoneGates(sheet, derived, 8) : []),
    [clientTimeline, sheet, derived],
  );
  const emphasis = useMemo(
    () => (derived ? ganttEmphasis({ result: derived, highlightCritical, trace }) : null),
    [derived, highlightCritical, trace],
  );
  const shownLinks = useMemo(() => {
    const effectiveMode = clientTimeline ? "none" : linkMode;
    const shown = derived ? visibleLinks({ result: derived, mode: effectiveMode, selectedRowId: selection.rowId ?? null }) : new Set<string>();
    // ⚠ The bright strand is drawn WHATEVER the link mode: a trace whose links were switched off
    // by "No links" would light up a row of bars with nothing joining them — not a chain.
    if (emphasis) for (const k of emphasis.links) shown.add(k);
    return shown;
  }, [derived, linkMode, clientTimeline, selection.rowId, emphasis]);
  const dataDate = sheet.schedule.dataDate;
  const progress = useMemo(() => {
    if (!derived || !dataDate) return null;
    const points = progressLine({
      rows: rows.map((a2) => ({ id: a2.row.id, result: derived.tasks.get(a2.row.id) })),
      dataDate,
      calendarFor: progressCalendar,
    });
    return { points, rowIndexOf: new Map<string, number>(rows.map((a2, i) => [a2.row.id, i])) };
  }, [derived, dataDate, rows, progressCalendar]);


  const [wrapEl, setWrapEl] = useState<HTMLDivElement | null>(null);
  const [visibleTick, setVisibleTick] = useState(0);

  useEffect(() => {
    const el = wrapEl;
    if (!el) return;
    const syncSize = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setSize({ w: el.clientWidth, h: el.clientHeight });
      }
    };
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          syncSize();
          setVisibleTick((n) => n + 1);
        }
      });
      io.observe(el);
    }
    syncSize();
    return () => {
      ro.disconnect();
      io?.disconnect();
    };
  }, [wrapEl]);

  /**
   * ⚠⚠ **The canvas does not follow a theme change on its own.**
   *
   * `palette()` reads the CSS custom properties at DRAW time, so the colours are
   * only as fresh as the last draw — and switching theme changes no `sheet`, no
   * `selection` and no `size`, so nothing below re-ran. Driven and measured
   * 2026-08-13: after switching to Light the canvas kept painting the DARK
   * palette until an unrelated interaction (a zoom click) forced a redraw.
   *
   * ⚠ This is not about the wash specifically. Every token-derived colour here —
   * the background, the border, the bar fills, the text — was equally stale, so
   * a live switch left the chart looking like the theme it had just left.
   *
   * ⚠⚠ **Subscribing to the theme SETTING does not fix it, and looks like it
   * does.** `applyTheme` runs in an effect in `App`, and React runs a CHILD's
   * effects before its parent's — so a redraw keyed on the setting still reads
   * the variables the theme is about to replace. Measured: the switch produced
   * a wash 1 level from the background, exactly as if nothing had been fixed.
   *
   * So the trigger is the WRITE, not the setting. This also covers the cases a
   * setting dependency would miss: §18's live theme-colour editor, and a
   * "custom" preset, both of which change the variables without changing which
   * preset is selected.
   */
  const [themeWrite, setThemeWrite] = useState(0);
  useEffect(() => {
    const mo = new MutationObserver(() => setThemeWrite((n) => n + 1));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    return () => mo.disconnect();
  }, []);

  const draw = useCallback(() => {
    const head = headerRef.current;
    const body = bodyRef.current;
    const wrap = wrapRef.current;
    if (!head || !body || !wrap || !ts || !derived) return;
    const p = palette(wrap);
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(ts.width, size.w);
    // ⚠ LINES, not rows — grouped, the grid gains a header line per group and
    // the timeline has to grow by exactly as much or the two stop lining up.
    const h = metrics.total;

    /**
     * ⚠⚠ **THE VIEWPORT, in content coordinates — the only part of the programme that is drawn.**
     * Both canvases are the size of what is on screen and sit over it (`left`/`top` below), and
     * the context is translated so every coordinate in this function is still a CONTENT
     * coordinate: a bar at `x` is drawn at `x`, hit-tested at `x` and reported at `x`, exactly as
     * when the canvas was the whole programme. See `contentRef` for why it no longer is.
     */
    const vx = Math.max(0, Math.min(wrap.scrollLeft, w));
    const vy = Math.max(0, Math.min(wrap.scrollTop, h));
    const vw = Math.ceil(Math.max(0, Math.min(wrap.clientWidth || size.w, w - vx)));
    const vh = Math.ceil(Math.max(0, Math.min(wrap.clientHeight || size.h, h - vy)));
    if (wrap.clientWidth === 0 || wrap.clientHeight === 0 || vw <= 0 || vh <= 0) return;
    /** Rows, links and days wholly outside this band are not painted. The margin covers strokes. */
    const MARGIN = 24;
    const seenY = (top: number, bottom: number) => bottom >= vy - MARGIN && top <= vy + vh + MARGIN;
    const seenX = (left: number, right: number) => right >= vx - MARGIN && left <= vx + vw + MARGIN;

    // TWO canvases, because the timescale must not scroll away vertically. It
    // was one, and the header was inside the scroller: scrolling down hid the
    // dates AND made the Gantt 40px taller than the grid, so the two halves
    // drifted apart exactly as far as you had scrolled.
    const setup = (canvas: HTMLCanvasElement, width: number, height: number, left: number, top: number) => {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      canvas.style.left = `${left}px`;
      canvas.style.top = `${top}px`;
      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, -left * dpr, -top * dpr);
      ctx.clearRect(left, top, width, height);
      ctx.font = LABEL_FONT;
      ctx.textBaseline = "middle";
      return ctx;
    };
    const hc = setup(head, vw, headerHeight, vx, 0);
    const c = setup(body, vw, vh, vx, vy);
    const bodyLabelFont = `${ganttLook.barFontSize}px system-ui, -apple-system, sans-serif`;
    c.font = bodyLabelFont;

    // ---- period bands, behind everything (§6.2) ----
    //
    // ⚠ Read from the SHEET, which is the same list the plotter draws
    // (`output/plot.ts`) — §6.2 and §12.8 are the same bands, and a screen that
    // kept its own copy would drift from the report within a week. See
    // `model/periodBand.ts`.
    //
    // "Drawn behind the bars" is literal: this runs before the non-working
    // shading and long before any bar, so a band tints the row rather than
    // hiding the work in it.
    for (const band of sheet.periodBands) {
      if (!band.from || !band.to) continue;
      const from = toDayIndex(band.from);
      const to = toDayIndex(band.to);
      // Clipped to the window rather than skipped — a band that starts before
      // the programme still colours the part of it that is on screen.
      if (to < ts.from || from > ts.to) continue;
      const x1 = xOf(ts, Math.max(from, ts.from));
      // +1 because a band's `to` is INCLUSIVE, exactly like a bar's finish. The
      // off-by-one here paints a band one day short of the phase it names.
      const x2 = xOf(ts, Math.min(to, ts.to) + 1);
      c.save();
      c.globalAlpha = band.opacity;
      c.fillStyle = band.color;
      c.fillRect(x1, 0, x2 - x1, h);
      c.restore();
      // The label sits in the first row's band of the body, centred, and is
      // CLIPPED to its own band — an unclipped name spills across neighbouring
      // phases and reads as belonging to whichever one it ends over.
      //
      // ⚠ It scrolls away vertically, like everything else on this canvas. That
      // is the honest trade for now: pinning it would mean repainting on
      // vertical scroll as well, and the vertical scroll is shared with the grid
      // (`ScheduleView`), so the repaint would ride on every row scroll.
      if (band.label && x2 - x1 > 24) {
        c.save();
        c.beginPath();
        c.rect(x1 + 3, 0, x2 - x1 - 6, rowHeight);
        c.clip();
        c.fillStyle = p.dim;
        c.textAlign = "center";
        c.fillText(band.label, (x1 + x2) / 2, rowHeight / 2);
        c.restore();
        c.textAlign = "left";
      }
    }

    // ---- §6.6 underlays: a site plan behind the bars, anchored in TIME ----
    //
    // ⚠ `output/underlay.ts` places it for this canvas AND for the plotter, so the plan sits under
    // the same phase on screen and on paper, at any zoom. Drawn after the period bands (so a band
    // still tints it) and before everything that carries information.
    for (const u of underlays) {
      const r = ganttUnderlayRect(u, {
        dayX: (day) => xOf(ts, day),
        pxPerDay: ts.pxPerDay,
        projectStartDay: derived.projectStartDay,
        projectFinishDay: derived.projectFinishDay,
        bodyY: 0,
        bodyH: h,
      });
      let img = mediaImages.get(u.src);
      if (!img) {
        img = new Image();
        img.onload = () => setMediaLoaded((n) => n + 1);
        img.src = u.src;
        mediaImages.set(u.src, img);
      }
      if (img.complete && img.naturalWidth > 0) {
        c.save();
        c.globalAlpha = u.opacity;
        c.drawImage(img, r.x, r.y, r.w, r.h);
        c.restore();
      }
    }

    // ---- §5.5's look-ahead window, behind the bars ----
    //
    // ⚠ A wash, like a period band, so it tints the rows rather than hiding the work in them; and
    // its two edges as solid hairlines so the window's ends read at any zoom. Not dashed — dash
    // means one thing on this canvas (a dependency you cannot fully see, §6.2).
    if (lookAheadWindow) {
      const from = toDayIndex(lookAheadWindow.from);
      const to = toDayIndex(lookAheadWindow.to);
      if (!(to < ts.from || from > ts.to)) {
        const x1 = xOf(ts, Math.max(from, ts.from));
        const x2 = xOf(ts, Math.min(to, ts.to) + 1);
        c.save();
        c.globalAlpha = 0.08;
        c.fillStyle = p.accent;
        c.fillRect(x1, 0, x2 - x1, h);
        c.globalAlpha = 0.6;
        c.strokeStyle = p.accent;
        c.beginPath();
        c.moveTo(Math.round(x1) + 0.5, 0);
        c.lineTo(Math.round(x1) + 0.5, h);
        c.moveTo(Math.round(x2) - 0.5, 0);
        c.lineTo(Math.round(x2) - 0.5, h);
        c.stroke();
        c.restore();
      }
    }

    // ---- non-working shading, behind everything ----
    /**
     * ⚠⚠ This read `toDayIndex(ts.from === 0 ? "1970-01-01" : fromDayIndex(ts.from))`
     * — **the identity function, written out.** `ts.from` is already a day
     * index; `fromDayIndex` then `toDayIndex` returns it unchanged, and the
     * zero branch special-cases nothing because `fromDayIndex(0)` IS
     * `"1970-01-01"`. Verified across 0, ±1 and both far bounds before
     * removing it.
     */
    // ⚠ Only the days on screen — the shading is per day, and a five-year programme is ~1,800.
    const firstDay = Math.max(ts.from, ts.from + Math.floor((vx - MARGIN) / ts.pxPerDay));
    const lastDay = Math.min(ts.to, ts.from + Math.ceil((vx + vw + MARGIN) / ts.pxPerDay));
    if (ganttLook.weekendShading !== "off") {
      for (let d = firstDay; d <= lastDay; d++) {
        if (nonWorkingDay(d)) {
          c.fillStyle = p.nonWorking;
          if (ganttLook.weekendShading === "bold") c.fillStyle = p.nonWorkingBold;
          const sx = (d - ts.from) * ts.pxPerDay;
          c.fillRect(sx, 0, ts.pxPerDay, h);
          if (ganttLook.weekendShading === "hatched") {
            c.save();
            c.beginPath();
            c.rect(sx, Math.max(0, vy - 12), ts.pxPerDay, vh + 24);
            c.clip();
            c.strokeStyle = p.nonWorkingBold;
            c.lineWidth = 1;
            c.beginPath();
            const startY = Math.floor((Math.max(0, vy - 12) - ts.pxPerDay) / 8) * 8;
            const endY = vy + vh + 24;
            for (let hy = startY; hy <= endY; hy += 8) {
              c.moveTo(sx, hy + ts.pxPerDay);
              c.lineTo(sx + ts.pxPerDay, hy);
            }
            c.stroke();
            c.restore();
          }
        }
      }
    }

    // ---- header: two tiers (§6.2) ----
    /**
     * ⚠⚠ **The tiers sit at the FOOT of the band, not the top.** §12.7 lets the
     * grid's angled headers grow the band, and the timescale must stay against
     * the body it labels — a "Jan | Feb" strip floating 60px above the first bar
     * belongs to nothing. The extra height is empty panel above, which is where
     * the grid's rotated headers are ascending into.
     *
     * ⚠ The same arithmetic as `output/plot.ts` — `top + headerHeight - tiers ×
     * tierHeight`. Screen and page place the timescale identically because
     * §12.7's band clause applies to both.
     */
    const tiersTop = headerHeight - HEADER_HEIGHT;
    hc.fillStyle = p.panel;
    hc.fillRect(0, 0, w, headerHeight);
    for (const [i, tier] of [ts.upper, ts.lower].entries()) {
      const y = tiersTop + i * (HEADER_HEIGHT / 2);
      for (const tick of tier.ticks) {
        hc.strokeStyle = p.border;
        hc.beginPath();
        hc.moveTo(Math.round(tick.x) + 0.5, y);
        hc.lineTo(Math.round(tick.x) + 0.5, headerHeight);
        hc.stroke();
        // ⚠ From the VISIBLE part of the tick — `tickLabelPlace` (a first month read "n 2026").
        const place = tickLabelPlace(tick, vx, hc.measureText(tick.label).width);
        if (place) {
          hc.fillStyle = i === 0 ? p.text : p.dim;
          hc.save();
          hc.beginPath();
          hc.rect(place.clipLeft, y, place.clipWidth, HEADER_HEIGHT / 2);
          hc.clip();
          hc.fillText(tick.label, place.x, y + HEADER_HEIGHT / 4);
          hc.restore();
        }
      }
    }
    // The data date's marker at the foot of the timescale — the printed plot labels it up here too.
    if (sheet.schedule.dataDate) {
      const dx = xOfDate(ts, sheet.schedule.dataDate);
      if (dx >= 0 && dx <= w) drawDataDateMarker(hc, dx, headerHeight, p.danger);
    }

    // ---- vertical period lines and horizontal row grid lines through the body ----
    if (ganttLook.gridLines === "both" || ganttLook.gridLines === "vertical") {
      c.strokeStyle = p.border;
      c.globalAlpha = 0.45;
      for (const tick of ts.upper.ticks) {
        c.beginPath();
        c.moveTo(Math.round(tick.x) + 0.5, 0);
        c.lineTo(Math.round(tick.x) + 0.5, h);
        c.stroke();
      }
      c.globalAlpha = 1;
    }
    if (ganttLook.gridLines === "both" || ganttLook.gridLines === "horizontal") {
      c.strokeStyle = p.border;
      c.globalAlpha = 0.25;
      c.beginPath();
      for (let li = 0; li < lines.length; li++) {
        const ly = lineTop(li) + lineH(li);
        if (!seenY(ly, ly)) continue;
        c.moveTo(vx, Math.round(ly) - 0.5);
        c.lineTo(vx + vw, Math.round(ly) - 0.5);
      }
      c.stroke();
      c.globalAlpha = 1;
    }

    // ---- group bands (§3.4) ----
    //
    // ⚠ A band, not a summary bar. The band's job is that the timeline keeps the
    // same line count as the grid — without it every bar below the first group
    // sits one row too high, which is the split-view bug all over again.
    //
    // It deliberately does NOT draw a bar spanning the group's dates. `group.ts`
    // declines to put a duration on the group header because a group's span is a
    // calendar walk the display layer has no business doing (§4.8); drawing that
    // same span as a bar here would assert exactly what the cell beside it
    // refuses to claim.
    lines.forEach((line, li) => {
      if (line.kind !== "group") return;
      const y = lineTop(li);
      if (!seenY(y, y + lineH(li))) return;
      c.fillStyle = p.panel;
      c.fillRect(0, y, w, lineH(li));
      c.strokeStyle = p.border;
      c.beginPath();
      c.moveTo(0, Math.round(y) + 0.5);
      c.lineTo(w, Math.round(y) + 0.5);
      c.moveTo(0, Math.round(y + lineH(li)) - 0.5);
      c.lineTo(w, Math.round(y + lineH(li)) - 0.5);
      c.stroke();
      // ⚠ Pinned to the VIEWPORT, not the canvas. The canvas is as wide as the
      // whole programme, so a label at x=8 scrolls out of sight on anything
      // longer than a screen and the band goes anonymous.
      //
      // That costs a repaint on horizontal scroll, which this component did not
      // do at all — the header canvas is slaved by `scrollLeft` rather than
      // redrawn. The scroll handler below therefore calls `draw()` directly:
      // imperative, so it repaints the canvas WITHOUT a React re-render.
      // ⚠ Since 2026-10-02 EVERY scroll repaints, band or not: the canvas is the
      // viewport now (see `contentRef`), so what it shows depends on scroll.
      c.fillStyle = p.dim;
      /*
       * ⚠⚠ `header.label`, NOT `groupLabel(header.key)`. The key became a PATH
       * when §3.4's levels could nest, and this drew `Concrete\u0001Open` — the
       * separator as a tofu box — on screen. Found by LOOKING at the Gantt: the
       * grid was already using `label` and every unit test passed, because the
       * canvas draws no text any assertion can read.
       * ⚠ The nesting is legible from the grid beside it, which is the same row
       * model; repeating the ancestor here would double the longest labels in
       * the narrowest panel.
       */
      c.fillText(
        `${line.header.label} · ${line.header.count}`,
        wrap.scrollLeft + 8,
        y + lineH(li) / 2,
      );
    });

    // ---- soft alternating phase bands & phase pills in Client View ----
    if (clientTimeline) {
      let bandParity = -1;
      const titleColId = sheet.columns[0]?.id;
      rows.forEach((a, i) => {
        const dt = derived.tasks.get(a.row.id);
        const isPhase = dt?.role === "summary" && !a.row.parentId;
        if (isPhase) bandParity += 1;
        else if (bandParity < 0) bandParity = 0;
        const ly = lineTop(lineOfRow[i] ?? i);
        const lh = lineH(lineOfRow[i] ?? i);
        if (bandParity % 2 === 1 && seenY(ly, ly + lh)) {
          c.save();
          c.fillStyle = p.panel;
          c.globalAlpha = 0.28;
          c.fillRect(0, ly, w, lh);
          c.restore();
        }
        if (isPhase && dt && titleColId && seenY(ly, ly + lh)) {
          const phaseTitle = String(a.row.cells[titleColId] ?? "").trim();
          if (phaseTitle) {
            c.save();
            c.font = "600 9.5px system-ui, -apple-system, sans-serif";
            const px = Math.max(wrap.scrollLeft + 8, barRect(ts, dt.startDay, dt.finishDay).x);
            const label = phaseTitle.toUpperCase().slice(0, 32);
            const tw = c.measureText(label).width + 10;
            c.fillStyle = p.panel;
            c.globalAlpha = 0.85;
            roundedRectPath(c, px, ly + 2, tw, 13, 3);
            c.fill();
            c.globalAlpha = 0.9;
            c.fillStyle = p.accent;
            c.textBaseline = "middle";
            c.fillText(label, px + 5, ly + 8.5);
            c.restore();
          }
        }
      });
    }

    // ---- bars ----
    // ⚠ Row index → LINE index → y. Ungrouped `lineOfRow` is the identity and
    // this is the old `i * ROW_HEIGHT`; grouped it steps over the headers.
    const yOf = (i: number) => lineTop(lineOfRow[i] ?? i);
    // This row's own height — no longer a constant.
    const hOf = (i: number) => lineH(lineOfRow[i] ?? i);
    const collapsedSet = new Set(collapsedList);
    const descendantSpansByParent = new Map<string, DaySpan[]>();
    if (ganttLook.neckCollapsedSummaries && collapsedSet.size > 0) {
      const rowById = new Map(sheet.rows.map((row) => [row.id, row]));
      for (const row of sheet.rows) {
        const dt = derived.tasks.get(row.id);
        if (!dt || dt.role === "summary") continue;
        const span: DaySpan = { from: dt.startDay, to: dt.finishDay };
        let pid = row.parentId;
        while (pid) {
          if (collapsedSet.has(pid)) {
            const list = descendantSpansByParent.get(pid);
            if (list) list.push(span);
            else descendantSpansByParent.set(pid, [span]);
          }
          pid = rowById.get(pid)?.parentId ?? null;
        }
      }
    }
    const barsById = new Map<string, { x: number; width: number; y: number; h: number; result: TaskResult }>();
    boxes.current.clear();
    ghostBoxes.current.clear();
    pieceBoxes.current.clear();
    baselineBoxes.current.clear();
    drawnAlpha.current.rows.clear();
    drawnAlpha.current.links.clear();

    // §3.5 — the sheet's own conditional formatting, resolved per row. Reads
    // through a function so a rule can name a DERIVED column (total float,
    // critical) as easily as a cell: A5 keeps derived values out of cells, and
    // §3.5's own worked example is `Total Float < 5d AND Critical = false`.
    // ⚠ With the BASELINE. Without it §5.2's variance columns read as
    // unbaselined, so `Finish var. > 5 → amber` matched nothing HERE while
    // matching in the grid, which passes it — one rule list, three readers, two
    // answers. The plotter had the identical gap.
    // ⚠ Both are memos now (`readValue`, `barFormats`) — the same reader and the
    // same resolution, kept across scroll frames.
    if (!readValue || !barFormats) return;
    // Recurring tasks' occurrences, drawn on the task's own line (`./recurringBar.ts`). Empty when nothing repeats.
    // ⚠ A memo (`recurringByTask`) — the marks depend on the schedule and the zoom, not the scroll.
    const recurring = recurringByTask ?? NO_RECURRING;

    rows.forEach((a, i) => {
      const r = derived.tasks.get(a.row.id);
      if (!r) return;
      // ⚠ The engine's own indices and moments — never its date STRINGS.
      let { x, width } = barRect(ts, r.startDay, r.finishDay, r.startAt, r.finishAt);
      const y = yOf(i);
      /**
       * Live preview (2026-10-03): a row the drag WOULD move — the dragged bar and everything
       * that follows it — is drawn at its new place as a ghost, with the original faded behind it.
       * Nothing is written until release, so Escape leaves no trace. ⚠ The ghost's place is the
       * ENGINE's answer on the proposed sheet (`dragPreview.ts`), not the pointer's offset: it
       * snaps to working days, stops at the move limit, and shows the successors too.
       */
      const ghost = preview?.ghosts.get(a.row.id);
      const origin = ghost ? { x, width } : null;
      if (ghost) ({ x, width } = barRect(ts, ghost.startDay, ghost.finishDay, ghost.startAt, ghost.finishAt));
      if (origin) ghostBoxes.current.set(a.row.id, { from: origin, to: { x, width } });
      // §4.2 — a split task's pieces, from where it is drawn (its ghost's, mid-drag).
      const pieces = r.role === "task" ? pieceRects(ts, ghost ?? r) : null;
      if (pieces) pieceBoxes.current.set(a.row.id, pieces);
      barsById.set(a.row.id, { x, width, y, h: hOf(i), result: r });
      // ⚠ ONE geometry for the drawn bar and the hit box. §3.5 can set a
      // per-row bar height, and a second copy of this arithmetic means you grab
      // a bar somewhere the bar is not.
      // ⚠ The HEIGHT alone for every row (`heightOf`); the full format only for a row that is painted.
      const geom = barGeometry(y, hOf(i), barFormats.heightOf(a.row.id));
      boxes.current.set(a.row.id, {
        x,
        width,
        y: geom.top,
        height: geom.height,
        role: r.role,
      });
      // ⚠ Everything below PAINTS, and only what is on screen is painted. The geometry above is
      // kept for every row: a link to an off-screen bar, and the hit-test, both need it.
      if (!seenY(y, y + hOf(i))) return;
      const fmt = barFormats.formatOf(a.row.id);

      const selected = selectedIds.has(a.row.id);
      if (selected) {
        c.fillStyle = p.rowHighlight;
        c.fillRect(0, y, w, hOf(i));
      }
      // A context row is greyed (§3.4); a row off the highlighted path or trace is muted (`./emphasis.ts`).
      const rowAlpha = (a.contextOnly ? 0.4 : 1) * rowEmphasisAlpha(emphasis, a.row.id);
      c.globalAlpha = rowAlpha;
      drawnAlpha.current.rows.set(a.row.id, rowAlpha);

      // The ghost's ORIGINAL, faded — where the row is now, under where the drag would put it.
      if (origin) {
        c.save();
        c.globalAlpha = 0.22;
        c.fillStyle = p.dim;
        if (r.role === "milestone") {
          const cx = origin.x + ts.pxPerDay / 2;
          const cy = y + hOf(i) / 2;
          c.beginPath();
          c.moveTo(cx, cy - 6);
          c.lineTo(cx + 6, cy);
          c.lineTo(cx, cy + 6);
          c.lineTo(cx - 6, cy);
          c.closePath();
          c.fill();
        } else {
          c.fillRect(origin.x, geom.top, origin.width, geom.height);
        }
        c.restore();
      }

      // Baseline bar, drawn UNDER the live bar so slippage reads as the live bar
      // having moved off it (§6.2). Rows the baseline never covered draw nothing
      // rather than a bar at today's dates, which would look like zero variance.
      const bl = primaryBaseline?.rows[a.row.id];
      if (bl && r.role !== "summary") {
        // ⚠ A BASELINE is stored data, so parsing it here is correct — this is
        // the case the re-parse rule explicitly does not cover.
        const b = barRect(ts, toDayIndex(bl.start), toDayIndex(bl.finish));
        const v = varianceFor(primaryBaseline, a.row.id, {
          start: r.start,
          finish: r.finish,
          durationDays: 0,
        });
        c.fillStyle = ghostIsProposal ? p.accent : v.status === "late" ? p.danger : p.dim;
        c.globalAlpha = rowAlpha * (ghostIsProposal ? 0.8 : 0.35);
        c.fillRect(b.x, y + hOf(i) - 6, b.width, 3);
        baselineBoxes.current.set(a.row.id, { x: b.x, width: b.width });
        c.globalAlpha = rowAlpha;
      }

      const bl2 = secondaryBaseline?.rows[a.row.id];
      if (bl2 && r.role !== "summary") {
        const b2 = barRect(ts, toDayIndex(bl2.start), toDayIndex(bl2.finish));
        c.save();
        c.strokeStyle = p.accent;
        c.globalAlpha = rowAlpha * 0.7;
        c.lineWidth = 2;
        c.setLineDash([4, 2]);
        c.beginPath();
        c.moveTo(b2.x, y + hOf(i) - 2);
        c.lineTo(b2.x + Math.max(4, b2.width), y + hOf(i) - 2);
        c.stroke();
        c.restore();
      }

      /**
       * §6.2's `inside` label sits ON the bar, so it cannot use `--text-dim`
       * like the other three slots — they sit on the programme background.
       *
       * ⚠⚠ Driven and measured 2026-08-13: `--text-dim` over the default fills
       * reads **1.05:1 on dark's accent, 1.15:1 on dark's danger, 1.66 and
       * 1.26 in light**. The label renders — turning the slot on changes 446
       * canvas pixels — and is simply unreadable, in BOTH themes.
       *
       * ⚠ It has to come from the bar's OWN fill rather than from a token,
       * because §3.5 rules and §12.7 fills mean the colour under the text is
       * whatever the sheet says. `flattenFill` is the "one colour that stands
       * in for a fill" this file already uses for the progress band; here it
       * feeds `contrastColor` instead of `contrastBand`, because a band only
       * needs to be visible and TEXT needs to be readable.
       *
       * Left as `p.dim` for a milestone and a summary: neither has a body to
       * write inside, and a milestone's `inside` label is clamped to a
       * diamond's width and never drawn.
       */
      let insideLabel = p.dim;

      if (r.role === "milestone") {
        // An endpoint glyph centred on the day (§6.2, §12.7).
        const cx = x + ts.pxPerDay / 2;
        const cy = y + hOf(i) / 2;
        const s = Math.max(4, Math.round(6 * (fmt.barHeight ? Math.min(1.5, Math.max(0.6, fmt.barHeight / 0.55)) : 1)));
        const mFill: BarFill = fmt.barFill ?? (r.critical && ganttLook.criticalHighlight ? p.danger : p.text);
        if (clientTimeline) {
          c.save();
          c.beginPath();
          c.arc(cx, cy, s + 4, 0, Math.PI * 2);
          c.fillStyle = p.panel;
          c.globalAlpha = 0.9;
          c.fill();
          c.lineWidth = 1.5;
          c.strokeStyle = p.accent;
          c.stroke();
          c.restore();
        }
        drawMilestoneGlyph(c, fmt.barMilestoneShape ?? "diamond", cx, cy, s, mFill, {
          opacity: rowAlpha * (fmt.barOpacity ?? 1),
          stroke: fmt.barStroke,
          strokeWidth: fmt.barStrokeWidth,
          dash: fmt.barDash,
          shadow: fmt.barShadow || ganttLook.studioBarFinish,
        });
      } else if (r.role === "summary" && recurring.has(a.row.id)) {
        // A recurring task: a hairline across its span and a mark on each occurrence, so a weekly
        // meeting reads as the days it happens rather than as one long activity (`./recurringBar.ts`).
        const mid = y + hOf(i) / 2;
        c.fillStyle = p.dim;
        c.fillRect(x, Math.round(mid), width, 1);
        for (const m of recurring.get(a.row.id)!) {
          if (m.milestone) {
            const cx = m.x + ts.pxPerDay / 2;
            c.beginPath();
            c.moveTo(cx, mid - 5);
            c.lineTo(cx + 5, mid);
            c.lineTo(cx, mid + 5);
            c.lineTo(cx - 5, mid);
            c.closePath();
            c.fill();
          } else {
            c.fillRect(m.x, mid - 4, Math.max(2, m.width), 8);
          }
        }
      } else if (r.role === "summary") {
        // Distinct from a task: a thin spine with end caps, so a phase never
        // looks like a very long activity. When collapsed and necked, inactive
        // gaps without child activity thin to a hairline bridge.
        const top = y + hOf(i) / 2 - 3;
        const sumFill: BarFill = fmt.barFill ?? p.dim;
        const sumFlat = flattenFill(sumFill);
        const sumAlpha = rowAlpha * (fmt.barOpacity ?? 1);
        const childSpans =
          ganttLook.neckCollapsedSummaries && collapsedSet.has(a.row.id)
            ? descendantSpansByParent.get(a.row.id)
            : undefined;
        const neck = childSpans && childSpans.length > 0
          ? neckSegments({ from: r.startDay, to: r.finishDay }, childSpans, (d) => !nonWorkingDay(d))
          : null;
        if (neck && hasNeck(neck)) {
          for (const seg of neck) {
            const sr = barRect(ts, seg.from, seg.to);
            if (seg.active) {
              paintFillInPath(
                c,
                sumFill,
                { x: sr.x, y: top, w: sr.width, h: 5 },
                () => {
                  c.beginPath();
                  c.rect(sr.x, top, sr.width, 5);
                },
                sumAlpha,
                fmt.barShadow,
              );
            } else {
              c.save();
              c.fillStyle = sumFlat;
              c.globalAlpha = sumAlpha * 0.4;
              c.fillRect(sr.x, top + 1.5, sr.width, 2);
              c.restore();
            }
          }
        } else {
          paintFillInPath(
            c,
            sumFill,
            { x, y: top, w: width, h: 5 },
            () => {
              c.beginPath();
              c.rect(x, top, width, 5);
            },
            sumAlpha,
            fmt.barShadow,
          );
        }
        if (fmt.barStroke || (fmt.barStrokeWidth && fmt.barStrokeWidth > 0)) {
          c.save();
          c.globalAlpha = sumAlpha;
          c.strokeStyle = fmt.barStroke ?? sumFlat;
          c.lineWidth = fmt.barStrokeWidth ?? 1;
          if (fmt.barDash?.length) c.setLineDash(fmt.barDash);
          c.strokeRect(Math.round(x) + 0.5, Math.round(top) + 0.5, Math.max(1, Math.round(width) - 1), 4);
          c.restore();
        }
        const capInk = fmt.barStroke ?? sumFlat;
        if (fmt.barStartCap) {
          drawMilestoneGlyph(c, fmt.barStartCap, x, top + 2.5, 5, capInk, { opacity: sumAlpha });
        } else {
          c.fillStyle = sumFlat;
          c.globalAlpha = sumAlpha;
          c.beginPath();
          c.moveTo(x, top);
          c.lineTo(x + 6, top + 10);
          c.lineTo(x, top + 10);
          c.closePath();
          c.fill();
        }
        if (fmt.barEndCap) {
          drawMilestoneGlyph(c, fmt.barEndCap, x + width, top + 2.5, 5, capInk, { opacity: sumAlpha });
        } else {
          c.fillStyle = sumFlat;
          c.globalAlpha = sumAlpha;
          c.beginPath();
          c.moveTo(x + width, top);
          c.lineTo(x + width - 6, top + 10);
          c.lineTo(x + width, top + 10);
          c.closePath();
          c.fill();
        }
        c.globalAlpha = rowAlpha;
      } else if (r.role === "hammock") {
        // §4.11: slender level-of-effort span bar with diamond anchor caps at both endpoints.
        // Broken hammocks outline solidly in danger colour (dash is reserved for hidden logic).
        const fill = fmt.barFill ?? p.accent;
        const flat = flattenFill(fill);
        insideLabel = contrastColor(flat);
        const broken = Boolean(r.explanation.hammock?.broken);
        const barH = Math.max(6, Math.round(geom.height * 0.45));
        const barTop = Math.round(y + (hOf(i) - barH) / 2);
        const barW = Math.max(2, Math.round(width));
        const edgeColor = broken ? p.danger : (fmt.barStroke ?? flat);

        c.fillStyle = flat;
        c.globalAlpha = 0.25 * rowAlpha;
        c.fillRect(x, barTop, barW, barH);
        const pct = Math.max(0, Math.min(100, r.percentCompleteDuration)) / 100;
        if (ganttLook.showProgressOverlay && pct > 0) {
          c.globalAlpha = 0.5 * rowAlpha;
          c.fillRect(x, barTop, barW * pct, barH);
        }
        c.globalAlpha = rowAlpha;
        c.strokeStyle = edgeColor;
        c.lineWidth = broken ? 2 : 1.5;
        c.strokeRect(Math.round(x) + 0.5, barTop + 0.5, Math.max(1, barW - 1), Math.max(1, barH - 1));

        const cy = barTop + barH / 2;
        const d = Math.max(3, Math.round(barH * 0.55));
        c.fillStyle = edgeColor;
        for (const cx of [x, x + barW]) {
          c.beginPath();
          c.moveTo(cx, cy - d);
          c.lineTo(cx + d, cy);
          c.lineTo(cx, cy + d);
          c.lineTo(cx - d, cy);
          c.closePath();
          c.fill();
        }
        c.lineWidth = 1;
      } else {
        // §6.2 — "including the data-driven bar height of §3.5". `barHeight` had
        // been declared in `RowFormatSchema` and read by nobody.
        const top = geom.top;
        const barH = geom.height;
        /**
         * §4.2's split task: the bar is painted as usual but CLIPPED to its pieces, so its fill,
         * progress and styling run across the work and stop at each pause; each piece is then
         * outlined and the gaps joined by a thin SOLID line at mid-height (`./splitBar.ts` — dash is
         * reserved on this canvas for a hidden dependency end).
         */
        if (pieces) {
          c.save();
          c.beginPath();
          for (const pc of pieces) c.rect(pc.x, top - 2, pc.width, barH + 4);
          c.clip();
        }
        // A rule's fill wins over the default; criticality still wins over
        // nothing, so an unruled sheet looks exactly as it did.
        // §12.7's fills. ⚠ The geometry comes from the SAME module the plotter
        // uses (`model/barFill.ts`), so a hatch phases and a gradient ramps
        // identically on screen and on the page — that is the whole reason the
        // fill resolves to segments and absolute endpoints rather than being
        // handed to each backend as an angle.
        const fill = fmt.barFill ?? (r.critical && ganttLook.criticalHighlight ? p.danger : p.accent);
        insideLabel = contrastColor(flattenFill(fill));
        // §12.7's shape, per rule. The geometry is the SAME module the plotter
        // uses, so a chevron notches identically on screen and on the page.
        const shape = fmt.barShape ?? "rectangle";
        const poly = barPolygon(shape, x, top, width, barH);
        const hair = shape === "hairline" ? hairlineRect(x, y, width, hOf(i), barH) : null;
        /**
         * §12.7's two new shapes, from the same geometry module for the same
         * reason as the chevron: a seam that sat one pixel differently on screen
         * and on the page would be a bar that changed shape when printed.
         *
         * ⚠ **`split` paints its UPPER band through the ordinary fill path**, so a
         * split bar hatches and ramps exactly like a rectangle does — that is why
         * `barRect` becomes the upper half rather than the shapes being drawn in a
         * branch of their own. The lower band and the middle band are overlays
         * drawn after it, and the STROKE goes round the whole bar (`outline`), not
         * round the half the fill happened to use.
         *
         * ⚠ **No second colour exists on screen at all.** `fillAlt` belongs to a
         * template, and the Gantt has no template — a rule sets the shape here
         * (§3.5). So both shapes derive their second colour, which is the same
         * fallback §12.7 requires of the plotter when a template leaves it unset.
         */
        const split = shape === "split" ? splitBands(x, top, width, barH) : null;
        const band = shape === "banded" ? bandRect(x, top, width, barH) : null;
        const barRect = hair ?? split?.upper ?? { x, y: top, w: width, h: barH };
        const outline = hair ?? { x, y: top, w: width, h: barH };
        const radius =
          poly || hair
            ? 0
            : (fmt.barCornerRadius ?? (shape === "rounded" ? Math.min(barH / 2, 5) : ganttLook.studioBarFinish ? Math.max(4, ganttLook.barRadius) : ganttLook.barRadius));

        // The path the fill is clipped to — a chevron or rounded bar fills its own outline
        // rather than the bounding box it happens to sit in.
        const pathOf = () => {
          if (poly) {
            c.beginPath();
            poly.forEach(([px, py], i) => (i === 0 ? c.moveTo(px, py) : c.lineTo(px, py)));
            c.closePath();
          } else {
            roundedRectPath(c, barRect.x, barRect.y, barRect.w, barRect.h, radius);
          }
        };
        const outlinePathOf = () => {
          if (poly) {
            pathOf();
          } else {
            roundedRectPath(
              c,
              Math.round(outline.x) + 0.5,
              Math.round(outline.y) + 0.5,
              Math.max(1, Math.round(outline.w) - 1),
              Math.max(1, outline.h - 1),
              radius,
            );
          }
        };

        paintFillInPath(c, fill, barRect, pathOf, rowAlpha * 0.55 * (fmt.barOpacity ?? 1), fmt.barShadow || ganttLook.studioBarFinish);

        // §12.7's second band, drawn at the same reduced emphasis the plotter uses
        // when a template supplies no second colour. Never left empty: page
        // showing through half a bar reads as a rendering fault, not as a style.
        if (split) {
          c.globalAlpha = rowAlpha * 0.55 * 0.55 * (fmt.barOpacity ?? 1);
          c.fillStyle = flattenFill(fill);
          c.fillRect(split.lower.x, split.lower.y, split.lower.w, split.lower.h);
        }
        c.globalAlpha = rowAlpha;
        // §12.7's `banded` — an annotation ON the bar. Drawn after the fill and
        // before progress, so a progressed banded bar still shows how far it got.
        if (band) {
          c.fillStyle = contrastBand(flattenFill(fill));
          c.fillRect(band.x, band.y, band.w, band.h);
        }
        // Progress shading — the solid part is what is done (§6.2).
        const pct =
          drag?.zone === "progress" && drag.rowId === a.row.id && width > 0
            ? Math.max(0, Math.min(1, (drag.startX + drag.dx - x) / width))
            : Math.max(0, Math.min(100, r.percentCompleteDuration)) / 100;
        if (ganttLook.showProgressOverlay && pct > 0) {
          c.save();
          roundedRectPath(c, outline.x, outline.y, outline.w, outline.h, radius);
          c.clip();
          c.fillStyle = fmt.barProgressColor ?? flattenFill(fill);
          c.fillRect(x, top, width * pct, barH);
          c.restore();
        }
        c.strokeStyle = fmt.barStroke ?? flattenFill(fill);
        if (fmt.barStrokeWidth !== undefined) c.lineWidth = fmt.barStrokeWidth;
        if (fmt.barDash?.length) c.setLineDash(fmt.barDash);
        if (fmt.barStrokeWidth !== 0) {
          outlinePathOf();
          c.stroke();
        }
        if (fmt.barStartCap) {
          drawMilestoneGlyph(c, fmt.barStartCap, x, top + barH / 2, Math.max(3, Math.min(6, barH * 0.42)), fmt.barStroke ?? flattenFill(fill), {
            opacity: rowAlpha * (fmt.barOpacity ?? 1),
          });
        }
        if (fmt.barEndCap) {
          drawMilestoneGlyph(c, fmt.barEndCap, x + width, top + barH / 2, Math.max(3, Math.min(6, barH * 0.42)), fmt.barStroke ?? flattenFill(fill), {
            opacity: rowAlpha * (fmt.barOpacity ?? 1),
          });
        }
        if (pieces) {
          c.restore();
          c.globalAlpha = rowAlpha;
          c.setLineDash([]);
          c.strokeStyle = fmt.barStroke ?? flattenFill(fill);
          c.lineWidth = 1;
          for (const pc of pieces) {
            c.strokeRect(Math.round(pc.x) + 0.5, Math.round(top) + 0.5, Math.max(1, Math.round(pc.width) - 1), barH - 1);
          }
          const mid = Math.round(splitJoinY(top, barH)) + 0.5;
          c.lineWidth = 1.5;
          c.beginPath();
          for (const g of gapRects(pieces)) {
            c.moveTo(g.x, mid);
            c.lineTo(g.x + g.width, mid);
          }
          c.stroke();
          c.lineWidth = 1;
        }
      }

      c.setLineDash([]);
      c.lineWidth = 1;

      // The ghost itself: the bar as drawn at its new place, ringed so it reads as "would be here".
      // ⚠ A SOLID ring — dash means a hidden dependency end on this canvas and nothing else (§6.2).
      if (origin) {
        c.save();
        c.globalAlpha = 0.95;
        c.strokeStyle = p.accent;
        c.lineWidth = 2;
        c.strokeRect(Math.round(x) - 2, geom.top - 2, Math.max(4, Math.round(width)) + 4, geom.height + 4);
        c.restore();
      }
      /**
       * A SELECTED bar is ringed in the text colour, clear of the bar (decided 2026-10-06: several bars
       * selected at once must read as selected, and the row band alone is a faint wash). Not while
       * it is a ghost — the ghost's own accent ring says where it is going, and two rings on one bar
       * read as neither. ⚠ SOLID, as every ring here: dash means a hidden dependency end.
       */
      if (selected && !origin) {
        c.save();
        c.globalAlpha = 0.9;
        c.strokeStyle = p.text;
        c.lineWidth = 1.5;
        if (r.role === "milestone") {
          const cx = Math.round(x + ts.pxPerDay / 2);
          c.strokeRect(cx - 9.5, Math.round(y + hOf(i) / 2) - 9.5, 19, 19);
        } else {
          c.strokeRect(Math.round(x) - 3.5, geom.top - 3.5, Math.max(4, Math.round(width)) + 7, geom.height + 7);
        }
        c.restore();
      }
      /**
       * §5.5 — an unstarted predecessor the look-ahead pulled in from outside its window, ringed in
       * the danger colour as the panel prints its name: it is the reason the work in the window
       * may not start. ⚠ A SOLID ring — dash is reserved (§6.2) — and outside the bar, so it reads
       * as a mark on the row rather than as the bar's own styling.
       */
      if (a.lookAhead === "predecessor") {
        c.save();
        c.globalAlpha = 1;
        c.strokeStyle = p.danger;
        c.lineWidth = 2;
        c.strokeRect(Math.round(x) - 2, geom.top - 2, Math.max(4, Math.round(width)) + 4, geom.height + 4);
        c.restore();
      }

      /**
       * §6.2's override FLAG — "a manual override on a single bar is possible
       * and is flagged as an override".
       *
       * ⚠ Screen only. It warns the AUTHOR that this bar's styling is not
       * explained by any rule; on a client's A3 it would be noise about our
       * internal model. `output/plot.ts` applies the override and draws no flag.
       *
       * A corner wedge rather than a badge: it never covers the bar, survives a
       * 16px row, and reads as "marked" rather than as data.
       */
      if (sheet.barOverrides[a.row.id]) {
        c.save();
        c.fillStyle = p.text;
        c.globalAlpha = 0.85 * rowAlpha;
        c.beginPath();
        c.moveTo(x, geom.top);
        c.lineTo(x + 6, geom.top);
        c.lineTo(x, geom.top + 6);
        c.closePath();
        c.fill();
        c.restore();
      }

      // §6.2's four label slots. Which text goes where is decided by a pure
      // module; this only moves the canvas cursor. §3.5's `barLabel` overrides
      // the RIGHT slot — see `barLabels.ts` for why that one and not all four.
      for (const label of barLabelPlacements({
        sheet,
        rowId: a.row.id,
        slots: barLabels,
        box: { x, width, top: geom.top, height: geom.height },
        read: readValue,
        ...(fmt.barLabel !== undefined ? { ruleLabel: fmt.barLabel } : {}),
      })) {
        c.fillStyle = fmt.barLabelColor ?? (label.slot === "inside" ? insideLabel : p.dim);
        c.textAlign = label.align === "center" ? "center" : label.align === "right" ? "right" : "left";
        if (label.maxWidth !== null) {
          // ⚠ maxWidth of 0 is a real answer — a bar with no room either side —
          // and `fillText` with 0 draws a smear rather than nothing.
          if (label.maxWidth > 1) c.fillText(label.text, label.x, label.y, label.maxWidth);
        } else {
          c.fillText(label.text, label.x, label.y);
        }
        c.textAlign = "left";
      }

      if (clientTimeline && r.role === "milestone") {
        const titleColId = sheet.columns[0]?.id;
        const mTitle = titleColId ? String(a.row.cells[titleColId] ?? "").trim() : "";
        const mLabel = `◆ ${mTitle ? `${mTitle} · ` : ""}${r.finish}`;
        const mx = Math.round(x + ts.pxPerDay / 2 + 13);
        const my = Math.round(y + hOf(i) / 2);
        c.save();
        c.font = "600 10px system-ui, -apple-system, sans-serif";
        const tw = c.measureText(mLabel).width + 10;
        c.fillStyle = p.panel;
        c.strokeStyle = p.accent;
        c.lineWidth = 1;
        roundedRectPath(c, mx, my - 8, tw, 16, 4);
        c.fill();
        c.stroke();
        c.fillStyle = p.text;
        c.textAlign = "left";
        c.textBaseline = "middle";
        c.fillText(mLabel, mx + 5, my + 0.5);
        c.restore();
      }

      if (showGanttBadges && r.role !== "summary" && typeof r.totalFloat === "number") {
        const parts: string[] = [r.critical ? "0d TF" : `+${Math.round(r.totalFloat)}d TF`];
        if (bl && !ghostIsProposal) {
          const v = varianceFor(primaryBaseline, a.row.id, { start: r.start, finish: r.finish, durationDays: 0 });
          if (v.finishDays !== null && v.finishDays !== 0) {
            parts.push(`${v.finishDays > 0 ? `+${v.finishDays}` : v.finishDays}d var`);
          }
        }
        const badgeText = parts.join(" · ");
        c.save();
        c.font = "10px system-ui, -apple-system, sans-serif";
        const tw = c.measureText(badgeText).width + 8;
        const bx = Math.max(4, x - tw - 6);
        const by = geom.top + Math.max(0, (geom.height - 14) / 2);
        c.fillStyle = p.panel;
        c.strokeStyle = r.critical ? p.danger : p.border;
        c.lineWidth = 1;
        roundedRectPath(c, bx, by, tw, 14, 3);
        c.fill();
        c.stroke();
        c.fillStyle = r.critical ? p.danger : p.dim;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(badgeText, bx + tw / 2, by + 7);
        c.restore();
      }

      // The move limit, said beside the bar while the drag is held — the notice says it again on
      // release. Left of the bar, where a stopped drag leaves the row empty; right of it (over its
      // own label, for the length of the drag) when the left would run off the visible timeline —
      // the first version did, and the probe's screenshot showed "…1-12 — waiting on Excavate".
      // ⚠ Clear of BOTH the ghost and its faded original, and painted AFTER the labels: an actual
      // date stops LATER (at the data date), so the ghost sits right of its original, and the
      // probe's screenshot showed the bar's own label printed through the note.
      // Several bars dragged together: EACH stopped row says its own limit beside its own bar.
      const limitNote = preview?.plan.limitNotes
        ? preview.plan.limitNotes.get(a.row.id)
        : drag?.rowId === a.row.id
          ? preview?.plan.limitNote
          : undefined;
      if (limitNote) {
        c.save();
        c.globalAlpha = 1;
        c.font = LABEL_FONT;
        const text = limitNote;
        const tw = c.measureText(text).width;
        const lx = Math.round(Math.min(x, origin?.x ?? x));
        const rx = Math.round(Math.max(x + width, origin ? origin.x + origin.width : x + width));
        const left = lx - 8 - tw >= vx + 6;
        const tx = left ? lx - 8 - tw : rx + 8;
        const ty = geom.top + geom.height / 2;
        c.textAlign = "left";
        c.fillStyle = p.panel;
        c.globalAlpha = 0.92;
        c.fillRect(tx - 4, ty - 8, tw + 8, 16);
        c.globalAlpha = 1;
        c.fillStyle = p.danger;
        c.fillText(text, tx, ty);
        c.restore();
      }
      c.globalAlpha = 1;
    });

    // ---- §6.6 media: thumbnails anchored to their ROW's bar, so they move with its dates ----
    if (showMedia) {
      const places = new Map<string, BarPlace>();
      for (const [id, b] of barsById) places.set(id, { x: b.x, y: b.y, h: b.h, role: b.result.role });
      const badges = mediaBadges(sheet.media, places, ts.pxPerDay, 0, mediaScaleFactor(mediaScale));
      for (const b of badges) {
        let img = mediaImages.get(b.src);
        if (!img) {
          img = new Image();
          img.onload = () => setMediaLoaded((n) => n + 1);
          img.src = b.src;
          mediaImages.set(b.src, img);
        }
        c.fillStyle = "#ffffff";
        c.fillRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2);
        if (img.complete && img.naturalWidth > 0) c.drawImage(img, b.x, b.y, b.w, b.h);
        c.strokeStyle = p.dim;
        c.strokeRect(Math.round(b.x) - 0.5, Math.round(b.y) - 0.5, Math.round(b.w) + 1, Math.round(b.h) + 1);
        const h = mediaResizeHandle(b);
        c.fillStyle = p.accent;
        c.fillRect(h.x, h.y, 6, 6);
      }
      mediaBoxes.current = badges;
    } else {
      mediaBoxes.current = [];
    }

    // ---- relationship lines, drawn last so they sit above the bars ----
    //
    // §6.2's three modes plus off. Which EDGES survive is decided by a pure
    // module; this loop only draws what it is handed.
    //
    // The predecessors column, for a link's LAG (§6.2's midpoint label). The
    // engine's explanation carries `lagDays` for the DRIVING predecessor only, and
    // a non-driving link's lag is just as much a decision somebody made — so it is
    // read from the row's own cell, which has all of them.
    const predColForLinks = findSystemColumn(sheet.columns, "predecessors");
    // ⚠ A memo (`shownLinks`): which links show is the schedule's business, not the scroll's.
    const shown = shownLinks;
    if (shown.size > 0) {
      /**
       * §6.2's relationship-line styling: **by STATE, never by type.**
       *
       * The question a scheduler asks of a 4,000-row programme is *which of these
       * is driving the date* — never *which of these is finish-to-start*. So
       * weight and colour encode driving / critical / non-driving, and the type is
       * left to selection and the detail panel (§3.7).
       *
       * ⚠ **Dash means one thing only: a dependency with an end you cannot see.**
       * Because it carries that meaning, nothing else here may use it — not the
       * relationship type, not a conditional format. It is §3's
       * no-silent-truncation rule applied to logic: a dependency that vanished
       * because a row was filtered out is one somebody will plan around.
       */
      // The DECISION comes from `model/linkStyle.ts` so the page cannot disagree
      // with the screen about which dependency is driving the programme; only the
      // ink and the base weight are this renderer's own.
      const inkFor = (role: "critical" | "normal" | "muted") =>
        role === "critical" && ganttLook.criticalHighlight ? p.danger : role === "normal" ? p.dim : p.dim;
      const styleFor = (state: LinkState) => {
        const st = linkStyle(state);
        return {
          stroke: inkFor(st.role),
          width: Math.max(0.5, ganttLook.linkWeight * st.weight),
          alpha: st.opacity,
        };
      };

      for (const a of rows) {
        const to = barsById.get(a.row.id);
        const links = derived.tasks.get(a.row.id)?.explanation;
        if (!to || !links) continue;
        const succCritical = derived.tasks.get(a.row.id)?.critical ?? false;
        // Lag per predecessor, from the row's OWN cell rather than only from the
        // engine's explanation — the explanation carries `lagDays` for the driving
        // predecessor alone, and a non-driving link's lag is just as much a
        // decision somebody made.
        // ⚠ Parsed only when a line on screen needs its label — every row's cell, every frame, was
        // most of a scroll frame's cost on a large programme.
        let lagOf: Map<string, string | null> | null = null;
        const lagFor = (predId: string): string | null => {
          if (!lagOf) {
            lagOf = new Map<string, string | null>();
            if (predColForLinks) {
              for (const l of readLinks(a.row.cells[predColForLinks.id])) lagOf.set(l.from, lagLabel(l.lagDays, l.lagElapsed));
            }
          }
          return lagOf.get(predId) ?? null;
        };
        const preds: { id: string; driving: boolean }[] = [
          ...(links.drivingPredecessor ? [{ id: links.drivingPredecessor.id, driving: true }] : []),
          ...links.otherPredecessors.map((p2) => ({ id: p2.id, driving: false })),
        ];
        for (const { id: predId, driving } of preds) {
          const key = edgeKey(predId, a.row.id);
          if (!shown.has(key)) continue;
          // Off the highlighted path or the trace: muted, never dropped (`./emphasis.ts`).
          const mute = linkEmphasisAlpha(emphasis, key);
          const from = barsById.get(predId);
          const x2 = to.x;
          const y2 = to.y + to.h / 2;

          /**
           * ⚠ **A predecessor that is not on screen used to `continue`** — the
           * dependency simply was not drawn, and nothing said so. §6.2 now
           * requires it dashed, stopping at the edge of what is shown.
           *
           * A short stub rather than a line to the viewport edge: we know a
           * dependency exists and that its other end is hidden, and we do NOT
           * know where that end is (it may be far off-screen, or folded inside a
           * collapsed summary). A stub states exactly that much.
           */
          if (!from) {
            if (!seenY(y2, y2) || !seenX(x2 - 16, x2)) continue;
            const s = styleFor("other");
            c.strokeStyle = s.stroke;
            c.lineWidth = s.width;
            c.globalAlpha = s.alpha * mute;
            drawnAlpha.current.links.set(key, mute);
            c.setLineDash([...HIDDEN_END_DASH]);
            c.beginPath();
            c.moveTo(Math.max(0, x2 - 16), y2);
            c.lineTo(x2, y2);
            c.stroke();
            c.setLineDash([]);
            arrowInto(c, x2, y2, s.stroke, s.alpha * mute);
            c.globalAlpha = 1;
            c.lineWidth = 1;
            continue;
          }

          const predCritical = derived.tasks.get(predId)?.critical ?? false;
          // Critical only when the link is what MAKES it critical: a driving link
          // between two critical rows. A non-driving link into a critical task is
          // not on the critical path, and drawing it as though it were would be
          // the most misleading thing this renderer could do.
          const s = styleFor(
            linkState({
              driving,
              predecessorCritical: predCritical,
              successorCritical: succCritical,
            }),
          );
          const x1 = from.x + from.width;
          const y1 = from.y + from.h / 2;
          // The line runs x1 → x1+8 → down → x2; nothing of it is on screen outside that box.
          if (!seenY(Math.min(y1, y2), Math.max(y1, y2)) || !seenX(Math.min(x1, x2), Math.max(x1 + 48, x2))) continue; // +48: the lag label
          c.strokeStyle = s.stroke;
          c.lineWidth = s.width;
          c.globalAlpha = s.alpha * mute;
          drawnAlpha.current.links.set(key, mute);
          c.beginPath();
          c.moveTo(x1, y1);
          const mid = x1 + 8;
          c.lineTo(mid, y1);
          c.lineTo(mid, y2);
          c.lineTo(x2, y2);
          c.stroke();
          arrowInto(c, x2, y2, s.stroke, s.alpha * mute);

          // §6.2 — lag labelled at the midpoint when non-zero, and not drawn at
          // all when zero. A `+0d` on every line is noise.
          const label = lagFor(predId);
          if (label) {
            c.globalAlpha = mute;
            c.fillStyle = p.text;
            c.font = "10px system-ui, -apple-system, sans-serif";
            c.textBaseline = "middle";
            c.fillText(label, mid + 3, (y1 + y2) / 2);
            c.font = bodyLabelFont;
          }
          c.globalAlpha = 1;
          c.lineWidth = 1;
        }
      }
      c.globalAlpha = 1;
      c.lineWidth = 1;
    }

    // ---- the relationship being drawn, above the bars ----
    if (link) {
      const src = boxes.current.get(link.fromId);
      if (src) {
        c.strokeStyle = link.refusal ? p.danger : p.accent;
        c.lineWidth = 2;
        c.setLineDash(link.refusal ? [3, 3] : []);
        c.beginPath();
        c.moveTo(src.x + src.width, src.y + src.height / 2);
        c.lineTo(link.x, link.y);
        c.stroke();
        c.setLineDash([]);
        c.lineWidth = 1;
        const target = link.overId ? boxes.current.get(link.overId) : null;
        if (target && !link.refusal) {
          c.strokeStyle = p.accent;
          c.lineWidth = 2;
          c.strokeRect(target.x - 2, target.y - 2, target.width + 4, target.height + 4);
          c.lineWidth = 1;
        }
      }
    }

    // ---- today, the progress line, then the data date, on top of everything (§6.2) ----
    //
    // ⚠ Today is drawn FIRST so that when the two coincide — which is the normal
    // case on a freshly updated programme — the data date is what you see. The
    // data date is the one that changes what the schedule MEANS; today is
    // orientation. A coincident pair that hid the data date instead would be the
    // wrong one to lose.
    // ⚠⚠ And the data date is drawn AFTER §4.7's progress line, in its own style: drawn under
    // it, a programme on plan put the progress line exactly over the data date and hid it
    // (2026-10-03) — `dateOverlays.ts`.
    //
    // The progress line: "Drawn at the data date, deviating left for behind and right for
    // ahead." A straight line means the programme is on plan; every kink is a row worth
    // looking at. The rule for what each row's point MEANS is a decision recorded in
    // `progressLine.ts`, not obvious from §4.7's one sentence.
    // ⚠ A memo (`progress`) — the points depend on the schedule, not on the scroll.
    // ⚠ Indexed by ROW, then mapped to a LINE for its y — the same two index spaces the fill
    // handle and the hit-test go through. `progressLine` skips summaries, so the points are a
    // SUBSET of the rows and their positions cannot be assumed contiguous.
    const today = todayLocal();
    const progressPoints: [number, number][] = [];
    if (ganttLook.showProgressLine && sheet.schedule.dataDate && progress) {
      for (const pt of progress.points) {
        const ri = progress.rowIndexOf.get(pt.rowId);
        if (ri === undefined) continue;
        progressPoints.push([xOf(ts, pt.day), lineTop(lineOfRow[ri] ?? ri) + lineH(lineOfRow[ri] ?? ri) / 2]);
      }
    }
    drawDateOverlays(c, {
      height: h,
      todayX: ganttLook.showTodayLine && isInWindow(ts, today) ? xOfDate(ts, today) : null,
      dataX: sheet.schedule.dataDate ? xOfDate(ts, sheet.schedule.dataDate) : null,
      progress: progressPoints,
      colors: { accent: p.accent, danger: p.danger, progress: ganttLook.progressLineColor.trim() || p.accent },
    });
  // ⚠ `headerHeight` among them: it sizes the header CANVAS, so a band that
  // grows without a redraw leaves a taller div over a canvas still drawn at 40 —
  // the timescale would detach from the body it labels and nothing would error.
  }, [ts, derived, rows, lines, lineOfRow, size, visibleTick, sheet, selection, selectedIds, collapsedList, drag, preview, link, primaryBaseline, secondaryBaseline, showGanttBadges, ghostIsProposal, themeWrite, headerHeight, mediaLoaded, underlays, showMedia, mediaScale, readValue, barFormats, shownLinks, emphasis, progress, progressCalendar, lookAheadWindow, recurringByTask, nonWorkingDay, ganttLook, clientTimeline]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    if (ts) onScaleLabel?.(`${ts.upper.unit} / ${ts.lower.unit}`);
  }, [ts, onScaleLabel]);

  /**
   * ---- The wheel: Ctrl/Cmd+scroll and pinch zoom at the pointer; Shift+scroll pans (2026-10-03) ----
   *
   * ⚠⚠ **A NATIVE listener with `passive: false`, not React's `onWheel`.** React attaches wheel
   * listeners as passive, and a passive listener cannot `preventDefault` — so Ctrl+scroll would
   * zoom the timescale AND the whole page (the browser's own zoom, or the webview's in the desktop
   * app). On the timeline's OWN element (header and body), so Ctrl+scroll over the grid beside it
   * never reaches here.
   *
   * ⚠⚠ **Coalesced to one zoom per FRAME.** A trackpad pinch sends dozens of tiny deltas a second,
   * and a React render per event would make the zoom lag behind the fingers. Each event compounds
   * into `zoomPending` (the arithmetic is `./wheelZoom.ts`), one frame hands the result to `onZoom`,
   * and the layout effect below puts the anchor back under the pointer before the frame paints —
   * so the date never visibly slides.
   */
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pxRef = useRef(pxPerDay);
  pxRef.current = pxPerDay;
  const onZoomRef = useRef(onZoom);
  onZoomRef.current = onZoom;
  /**
   * The wheel GESTURE's intended state — the zoom and scroll it is aiming for, kept across a burst
   * of events and only forgotten once the wheel has been still for `GESTURE_IDLE_MS`.
   *
   * ⚠⚠ **Intended, not actual, and the difference is what the first probe caught.** At the start
   * of a zoom-in on a short programme the content is barely wider than the viewport, so the browser
   * CLAMPS the anchored scroll — day 11 under the pointer slid to day 7.4 over three notches,
   * because each notch started from the clamped scroll the last one left. Building on the intended
   * scroll instead, the anchor re-acquires the moment the content is wide enough to hold it.
   * ⚠ `applied` stops a LATER zoom by the buttons, the chords or the look-ahead's fit — which change
   * `pxPerDay` with no wheel involved — from being dragged back to an old wheel anchor.
   */
  const zoomPending = useRef<{ px: number; scrollLeft: number; anchorDays: number; pointerX: number; at: number; applied: boolean } | null>(null);
  const zoomFrame = useRef(0);
  const hasTimescale = ts !== null;
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onWheel = (e: WheelEvent) => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const intent = wheelIntent(e);
      if (intent === "scroll") return;
      e.preventDefault();
      if (intent === "pan") {
        zoomPending.current = null;
        wrap.scrollLeft = panTo(wrap.scrollLeft, panPixels(e, wrap.clientWidth), wrap.scrollWidth - wrap.clientWidth);
        return;
      }
      if (!onZoomRef.current) return;
      const rect = wrap.getBoundingClientRect();
      const pointerX = Math.max(0, Math.min(wrap.clientWidth, e.clientX - rect.left));
      const now = performance.now();
      const live = zoomPending.current;
      const was = live && now - live.at < GESTURE_IDLE_MS ? live : null;
      const z = zoomAt({
        pxPerDay: was?.px ?? pxRef.current,
        scrollLeft: was?.scrollLeft ?? wrap.scrollLeft,
        pointerX,
        factor: wheelZoomFactor(e, wrap.clientHeight),
      });
      zoomPending.current = { px: z.pxPerDay, scrollLeft: z.scrollLeft, anchorDays: z.anchorDays, pointerX, at: now, applied: false };
      if (zoomFrame.current) return;
      zoomFrame.current = requestAnimationFrame(() => {
        zoomFrame.current = 0;
        const p = zoomPending.current;
        if (!p || p.applied) return;
        if (p.px === pxRef.current) {
          // At a bound the scale cannot change, so no render will come to apply the scroll.
          p.applied = true;
          wrap.scrollLeft = p.scrollLeft;
          return;
        }
        onZoomRef.current?.(p.px);
      });
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      root.removeEventListener("wheel", onWheel);
      if (zoomFrame.current) cancelAnimationFrame(zoomFrame.current);
      zoomFrame.current = 0;
    };
  }, [hasTimescale]);

  /**
   * The zoom's anchor, applied as soon as the new scale is in the DOM and before it is painted.
   *
   * ⚠ `useLayoutEffect`, not `useEffect`: a passive effect runs after the paint, so one frame would
   * show the new scale at the OLD scroll — the date under the pointer jumping away and back.
   * ⚠ Only an UNAPPLIED wheel zoom acts here; the buttons, the chords and the look-ahead's fit
   * change `pxPerDay` with nothing pending, and this does nothing for them.
   */
  useLayoutEffect(() => {
    const p = zoomPending.current;
    const wrap = wrapRef.current;
    if (!p || p.applied || !wrap) return;
    // A frame behind the wheel (more deltas arrived): hold the same anchor at the scale drawn.
    wrap.scrollLeft = p.px === pxPerDay ? p.scrollLeft : Math.max(0, p.anchorDays * pxPerDay - p.pointerX);
    if (hScrollRef.current) hScrollRef.current.scrollLeft = wrap.scrollLeft;
    if (p.px === pxPerDay) p.applied = true;
  }, [pxPerDay]);

  /**
   * §6.2's bar menu.
   *
   * ⚠ **Rule-first, override second, and in that order deliberately.** §6.2 says
   * bar styling is data-driven "not hand-painted per bar", so the first thing
   * offered styles every row LIKE this one, and the hand-painted override is
   * presented below it as the exception the spec permits rather than the obvious
   * thing to reach for.
   */
  /**
   * The bar menu's task verbs, run (2026-10-03) — `./barMenu.ts` says what each offers.
   *
   * ⚠ Every one ends in `conductor.dispatch` of the action its entry names; what happens here is
   * only the GATHERING the entry declares — the bar to link to (pick mode), the link or constraint
   * (a second list), the date or the note (a prompt, as the menu bar's Constraints items ask).
   * ⚠ Prompts run a tick later, so the menu has closed before the browser's dialog opens over it.
   */
  const runBarEntry = (entry: BarMenuEntry, rowId: string, at: { x: number; y: number }) => {
    const st = useSheetStore.getState();
    const nameOf = rowNameOf(st.sheet);
    const name = nameOf(rowId) || "The row";
    switch (entry.id) {
      case "markComplete":
      case "markNotStarted": {
        const done = entry.id === "markComplete";
        void announce(entry.action, entry.params, (res) =>
          res?.locked
            ? { text: "That row is locked. Unlock it (Edit ▸ Unlock row) to record progress.", tone: "refusal" }
            : res?.changed === 0
              ? { text: done ? `${name} is already finished.` : `${name} has not been started.`, tone: "refusal" }
              : `${name} ${done ? "marked complete" : "marked not started"}.`,
        );
        return;
      }
      case "linkTo":
        startLinkDrag(null, rowId, "pick", `Click the bar that should follow ${name}. Esc cancels.`);
        return;
      case "unlink":
        openChoices(unlinkChoices(st.sheet, rowId, nameOf), rowId, at);
        return;
      case "linkSelected":
      case "unlinkSelected":
        // The action shows its own notice, with Undo; only a refusal is said here.
        void announce(entry.action, entry.params, () => null);
        return;
      case "constraint":
        openChoices(constraintChoices(st.sheet, rowId, st.derived), rowId, at);
        return;
      case "note":
        window.setTimeout(() => {
          const body = window.prompt(`Note on ${name}:`, "")?.trim();
          if (!body) return;
          void announce(entry.action, { ...entry.params, body, at: Date.now() }, () => `Note added to ${name}.`);
        }, 0);
        return;
      case "details":
        // `schedule.rowDetail` reads the SELECTION — the right-click made it this row; say so again.
        select(rowId as never, useSheetStore.getState().selection.columnId ?? st.sheet.columns[0]?.id);
        void announce(entry.action, entry.params, () => null);
        return;
      case "splitHere":
      case "unsplit":
      case "unsplitAll":
        // §4.2 — the action's own sentence (`said`), with Undo; a refusal is said in its words.
        void announce(entry.action, entry.params, (res) => (typeof res?.said === "string" ? res.said : null));
        return;
      case "duplicate":
        // The action shows its own notice, with Undo; `announce` says a refusal.
        void announce(entry.action, entry.params, () => null);
        return;
      case "traceDrivers":
      case "traceSuccessors":
      case "traceBoth":
      case "clearTrace":
        // The trace is drawn on the Gantt, which is the feedback; only the action's own note (nothing
        // drives this task, it drives nothing) is worth a sentence — and a refusal, as always.
        void announce(entry.action, entry.params, (res) => (typeof res?.note === "string" && res.tracing !== undefined ? res.note : null));
        return;
      case "copyFormat":
        // The armed notice is the feedback; only a refusal needs a sentence.
        void announce(entry.action, entry.params, () => null);
        return;
    }
  };

  /** A second-level list (Unlink's links, Set constraint's types), opened where the menu was. */
  const openChoices = (list: BarMenuChoice[], rowId: string, at: { x: number; y: number }) =>
    setChoices({
      x: at.x,
      y: at.y,
      items: list.map((c) => ({
        label: c.current ? `✓ ${c.label}` : c.label,
        ...(c.current ? { title: "The row's current constraint" } : {}),
        separatorBefore: c.separatorBefore,
        onClick: () => runChoice(c, rowId),
      })),
    });

  const runChoice = (c: BarMenuChoice, rowId: string) => {
    const name = rowNameOf(useSheetStore.getState().sheet)(rowId) || "The row";
    const what = String(c.label).replace(/…$/, "");
    const go = (params: Record<string, unknown>) => {
      if (c.action === "schedule.constraint") {
        // ⚠ `schedule.constraint` acts on the SELECTION, so the row is selected again first — a
        // prompt is long enough for focus, and with it the selection, to have moved.
        select(rowId as never, useSheetStore.getState().selection.columnId ?? useSheetStore.getState().sheet.columns[0]?.id);
        const date = typeof params.date === "string" && params.date ? ` ${formatDate(params.date, useSettingsStore.getState().settings.grid.dateFormat, bcp47)}` : "";
        void announce(c.action, params, () => `${name}: ${what}${date}.`);
        return;
      }
      void announce(c.action, params, () => `Unlinked: ${what}.`);
    };
    if (c.date) {
      const ask = c.date;
      window.setTimeout(() => {
        const v = window.prompt(ask.message, ask.initial);
        if (v === null) return;
        go({ ...c.params, date: v.trim() });
      }, 0);
      return;
    }
    go(c.params);
  };

  const barMenuItems = (rowId: string, at: { x: number; y: number }, splitAt?: { date: string; gap?: number }): ContextMenuItem[] => {
    const store = useSheetStore.getState();
    const overridden = Boolean(store.sheet.barOverrides[rowId]);
    const fmt = resolveFormat(
      store.sheet.formatRules,
      rowId,
      makeValueReader(store.sheet.columns, store.sheet.rows, store.derived),
      undefined,
      store.sheet.barOverrides[rowId],
      store.view.activeViewId,
    );
    const ruleId = Object.values(fmt.sourceByProperty).find((v) => v && v !== OVERRIDE);
    const rule = store.sheet.formatRules.find((r) => r.id === ruleId);
    const tasks = barMenuEntries({
      sheet: store.sheet,
      result: store.derived,
      rowId,
      identity: useSettingsStore.getState().settings.collab.identity,
      nameOf: rowNameOf(store.sheet),
      trace: store.view.trace,
      // The DISPLAYED order, so Link selected chains the bars top to bottom as they are drawn.
      selected: selectedRowIds(store.selection, order),
      splitAt,
    });

    const styleAction: Record<BarStyleId, () => void> = {
      styleLike: () => {
        // Pre-fill a rule from a groupable value on this row, so the new rule
        // means something rather than matching everything.
        const col = store.sheet.columns.find((c) => !c.system && isGroupable(c));
        const value = col ? store.sheet.rows.find((r) => r.id === rowId)?.cells[col.id] : undefined;
        const id = store.addRule();
        if (col && value !== undefined && value !== null && value !== "") {
          store.updateRule(id, {
            name: `Like ${String(value)}`,
            condition: { combinator: "and", conditions: [{ columnId: col.id, op: "equals", value }] },
          });
        }
        useRulesPanelStore.getState().setActiveTab("rules");
        openPanel("rules");
      },
      styledBy: () => {
        useRulesPanelStore.getState().setActiveTab("rules");
        openPanel("rules");
      },
      override: () => {
        if (useSheetStore.getState().selection.rowId !== rowId) {
          select(rowId as never, useSheetStore.getState().selection.columnId ?? store.sheet.columns[0]?.id ?? null);
        }
        useRulesPanelStore.getState().setActiveTab("item");
        openPanel("rules");
      },
      revert: () => store.setBarOverride(rowId as never, null),
    };

    return [
      ...tasks.map((entry) => ({
        label: entry.label,
        disabled: entry.disabled,
        title: entry.title,
        separatorBefore: entry.separatorBefore,
        onClick: () => runBarEntry(entry, rowId, at),
      })),
      // The styling rows — WHICH rows, and which are captions, are `barStyleRows`'s; this only says what each does.
      ...barStyleRows({ ruleName: rule ? rule.name : null, overridden }).map((r, i): ContextMenuItem => ({
        label: r.label,
        caption: r.caption,
        separatorBefore: i === 0 ? tasks.length > 0 : r.separatorBefore,
        onClick: () => styleAction[r.id](),
      })),
      {
        label: "Attach image…",
        separatorBefore: true,
        onClick: () => {
          attachTargetRowRef.current = rowId;
          imageFileRef.current?.click();
        },
      },
    ];
  };

  /** Which bar and which zone the pointer is over. */
  const probe = useCallback(
    (e: React.MouseEvent | MouseEvent): { rowId: string; zone: Zone } | null => {
      const rect = contentRef.current?.getBoundingClientRect();
      if (!rect || !derived) return null;
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      // ⚠ The pointer lands on a LINE, and a group header is a line with no row
      // behind it. Resolving `py` straight into `rows[...]` would let a click on
      // a header drag whichever task happened to share its index.
      const line = lines[lineAt(metrics, py)];
      if (!line || line.kind !== "row") return null;
      const row = line.arranged;
      const box = boxes.current.get(row.row.id);
      if (!box) return null;
      const r = derived.tasks.get(row.row.id);
      return {
        rowId: row.row.id,
        zone: zoneAt(box, px, py, (r?.percentCompleteDuration ?? 0) / 100),
      };
    },
    [lines, metrics, derived],
  );

  /**
   * The row under a DROP, or null — which is a different question from `probe`.
   *
   * ⚠⚠ **`lineAt` CLAMPS**, and its own comment says so: "the line index at page
   * position `y`, clamped to the list". That is right for a bar drag that runs
   * off the bottom of the programme — it keeps targeting the row you grabbed —
   * and wrong for a drop, where it means releasing a resource anywhere in the
   * empty space below the last row silently assigns it to whatever row happens
   * to be last. A confident wrong answer, which is the thing this engine refuses
   * everywhere else.
   *
   * ⚠ Found by DRIVING on 2026-08-21, with 2338 tests green. Dropping at
   * y + 400 on an eight-row programme resourced "Substructure complete".
   */
  const rowAtDrop = useCallback(
    (e: React.DragEvent): string | null => {
      const rect = contentRef.current?.getBoundingClientRect();
      if (!rect || !derived) return null;
      const py = e.clientY - rect.top;
      // ⚠ The bound is the CONTENT height, not the canvas height: the canvas is
      // as tall as the viewport and a short programme leaves real empty space
      // inside it.
      if (py < 0 || py >= metrics.total) return null;
      const line = lines[lineAt(metrics, py)];
      if (!line || line.kind !== "row") return null;
      const role = derived.tasks.get(line.arranged.row.id)?.role;
      if (role === "summary" || role === "hammock") return null;
      return line.arranged.row.id;
    },
    [derived, lines, metrics],
  );

  /**
   * Whether the pointer is on a SUMMARY bar's body — which `zoneAt` calls "none" because there is
   * nothing to drag, and which the hover and the click must explain rather than ignore (decided
   * 2026-10-03: summaries are still refused, and say why).
   */
  const onSummary = useCallback(
    (e: React.MouseEvent): boolean => {
      const rect = contentRef.current?.getBoundingClientRect();
      if (!rect) return false;
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const line = lines[lineAt(metrics, py)];
      if (!line || line.kind !== "row") return false;
      const box = boxes.current.get(line.arranged.row.id);
      return !!box && box.role === "summary" && px >= box.x && px <= box.x + box.width && py >= box.y - 4 && py <= box.y + box.height + 4;
    },
    [lines, metrics],
  );

  const [hoverTitle, setHoverTitle] = useState<string | undefined>(undefined);
  const onMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (drag) return;
      const hit = probe(e);
      setCursor(hit ? cursorFor(hit.zone) : "default");
      const summary = hit?.zone === "none" && onSummary(e);
      setHoverTitle(summary ? SUMMARY_REFUSAL : undefined);
      if (summary) setCursor("not-allowed");
    },
    [drag, probe, onSummary],
  );

  /** The current timescale for code that runs between renders (a drag's frames). */
  const tsRef = useRef(ts);
  tsRef.current = ts;

  /**
   * Committing a drag — §6.2, §4.5.
   *
   * A move or a resize commits the plan its last preview frame showed (`./dragPreview.ts`): ONE
   * `setCells` batch, so one undo step, then the transient notice saying what was written, with
   * Undo. On an AUTO-scheduled row the engine owns the dates, so a move writes a Start No Earlier
   * Than constraint and what follows moves by logic. On a STARTED or FINISHED row the drag moves its
   * actual dates instead (`../scheduleMove.ts`, `proposeActualMove`).
   *
   * ⛔⛔ **No confirm (2026-10-03).** This asked first through `window.confirm`; the notice is
   * the safeguard now — nothing is silent, it is said after rather than asked before.
   */
  const commitPlan = useCallback((p: DragPreview["plan"]) => {
    commitDragPlan(p, {
      getSheet: () => useSheetStore.getState().sheet,
      // One commit — §2.2. A drag is one gesture and undoes in one press.
      setCells: (writes) => useSheetStore.getState().setCells(writes as never),
      show: (text, opts) => useNoticeStore.getState().show(text, opts),
    });
  }, []);

  /** The progress handle — writes % complete, Remaining Duration, and actuals in one undoable batch. */
  const commitProgress = useCallback(
    (d: Drag) => {
      const st = useSheetStore.getState();
      const box = boxes.current.get(d.rowId);
      if (!box || !st.derived || box.width <= 0) return;
      const pct = Math.max(0, Math.min(1, (d.startX + d.dx - box.x) / box.width));
      const plan = planProgressDrag({
        sheet: st.sheet,
        result: st.derived,
        rowId: d.rowId,
        pct,
        nameOf: rowNameOf(st.sheet),
      });
      if (!plan || plan.writes.length === 0) return;
      const before = st.sheet;
      st.setCells(plan.writes as never);
      useNoticeStore.getState().show(plan.text, { tone: "info", undoAfter: before });
    },
    [],
  );

  /**
   * Why a proposed relationship would be refused, or null if it is fine.
   *
   * Refusing at the point of drawing beats accepting it and reporting a cycle
   * afterwards: the engine would stop scheduling entirely (§4.4) and the user
   * would have to work out which of the links they just drew was the bad one.
   */
  const refusalFor = useCallback(
    // ⚠ The rule lives in `model/linkEdit.ts` since the bar menu's *Link to…* and the `row.link`
    // action needed it too — one rule for the drag, the menu and an agent.
    (fromId: string, toId: string): string | null => linkRefusal(sheet, fromId, toId),
    [sheet],
  );

  /**
   * Drawing a relationship — by DRAGGING from a bar's link handle (`mode` "drag", released over the
   * successor), or from the bar menu's *Link to…* (`mode` "pick": the line follows the pointer
   * until the next click, which picks the successor; Esc, or a click off the timeline, cancels).
   *
   * ⚠ Both commit through `row.link`, the action the palette and an agent call, so the refusals
   * and the write are one rule (`model/linkEdit.ts`). The drag stays quiet on success, as it always
   * was — the new line IS the feedback; a pick, begun from a menu, says what it linked, with Undo.
   *
   * ⚠⚠ **Pick mode is ARMED only after the press that chose the menu item is released** — on
   * `pointerup`, NOT `mouseup`. The menu fires on pointerdown, so the same press's mousedown could
   * arrive after the listener exists and read as "clicked off the timeline". And the menu calls
   * `preventDefault` on that pointerdown, which SUPPRESSES the press's compatibility mouse events —
   * so a mode armed on `mouseup` never armed, and the first probe's pick click fell through to the
   * canvas and selected the bar instead of linking it. `pointerup` is not suppressed.
   */
  const startLinkDrag = useCallback(
    (e: React.MouseEvent | null, fromId: string, mode: "drag" | "pick" = "drag", pickNote?: string) => {
      if (!contentRef.current) return;
      const at = (m: { clientX: number; clientY: number }): LinkDrag => {
        // ⚠ Measured per event: a pick can outlive a scroll, and a rect read once would aim the
        // line, and the pick, at where the bars used to be.
        const rect = contentRef.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
        const x = m.clientX - rect.left;
        const y = m.clientY - rect.top;
        // ⚠ A LINE index, not a row index — see `rowOfLine` in ../rowModel.ts.
        // Grouped, the unconverted version attached the dependency to whichever
        // task sat one further down per group header crossed, and a link drag
        // WRITES a predecessor.
        const line = lines[lineAt(metrics, y)];
        const row = line?.kind === "row" ? line.arranged : undefined;
        const overId = row ? row.row.id : null;
        return {
          fromId,
          x,
          y,
          overId,
          refusal: overId ? refusalFor(fromId, overId) : null,
        };
      };
      const src = boxes.current.get(fromId);
      let live: LinkDrag = e
        ? at(e)
        : { fromId, x: src ? src.x + src.width + 24 : 0, y: src ? src.y + src.height / 2 : 0, overId: null, refusal: null };
      setLink(live);
      if (mode === "pick") setPicking(fromId);
      /**
       * ⚠ The pick's instruction goes WITH the pick (2026-10-06). It was shown by the menu and left
       * to time out, so after Esc — or a click elsewhere — it went on saying "Click the bar that
       * should follow …" for eight seconds over a mode that had ended, and a click did nothing.
       * Dismissed by ITS id, so a notice the pick's own outcome shows is never the one closed.
       */
      const noteId = mode === "pick" && pickNote ? useNoticeStore.getState().show(pickNote, { tone: "info", undoAfter: null }) : null;
      let armed = mode === "drag";
      const stop = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("pointerup", onArm, true);
        window.removeEventListener("mousedown", onPick, true);
        window.removeEventListener("keydown", onKey);
        setLink(null);
        setPicking(null);
        if (noteId !== null) useNoticeStore.getState().dismiss(noteId);
      };
      const commit = (to: string, say: boolean) => {
        const nameOf = rowNameOf(useSheetStore.getState().sheet);
        void announce("row.link", { from: fromId, to }, () => (say ? `Linked: ${nameOf(fromId) || "the row"} → ${nameOf(to) || "the row"}.` : null));
      };
      const onMove = (m: MouseEvent) => {
        live = at(m);
        setLink(live);
      };
      const onArm = () => {
        armed = true;
      };
      const onUp = () => {
        const { overId, refusal } = live;
        stop();
        if (!overId) return;
        if (refusal) {
          useNoticeStore
            .getState()
            .show(`Not linked — ${refusal.charAt(0).toLowerCase()}${refusal.slice(1)}.`, { tone: "refusal", undoAfter: null });
          return;
        }
        commit(overId, false);
      };
      const onPick = (m: MouseEvent) => {
        if (!armed) return;
        const canvas = bodyRef.current;
        const onCanvas = !!canvas && m.target instanceof Node && canvas.contains(m.target);
        stop();
        // A click anywhere else ends the mode and goes on to do whatever it does there.
        if (!onCanvas) return;
        // ⚠ Swallowed: the same click must not ALSO select or start dragging the picked bar.
        m.preventDefault();
        m.stopPropagation();
        const hit = at(m);
        if (!hit.overId) return;
        if (hit.refusal) {
          useNoticeStore.getState().show(`Not linked — ${hit.refusal.charAt(0).toLowerCase()}${hit.refusal.slice(1)}.`, { tone: "refusal", undoAfter: null });
          return;
        }
        commit(hit.overId, true);
      };
      const onKey = (k: KeyboardEvent) => {
        if (k.key === "Escape") stop();
      };
      window.addEventListener("mousemove", onMove);
      if (mode === "drag") window.addEventListener("mouseup", onUp);
      else {
        window.addEventListener("pointerup", onArm, true);
        window.addEventListener("mousedown", onPick, true);
      }
      window.addEventListener("keydown", onKey);
    },
    [lines, metrics, refusalFor],
  );

  // The fitted rows' label ends, for `ScheduleView`'s fits — see the `labelReachRef` prop.
  useEffect(() => {
    if (!labelReachRef) return;
    labelReachRef.current = (rowIds) => {
      const measure = labelMeasure();
      return measure ? labelReaches(bars, rowIds ? new Set(rowIds) : null, measure) : [];
    };
    return () => {
      labelReachRef.current = null;
    };
  }, [labelReachRef, bars]);

  /**
   * The rubber band — a drag on EMPTY timeline space selects every bar it touches
   * (2026-10-06). The selection follows the band LIVE, so the grid's rows light up as it grows; Esc
   * puts back the selection it started from; Ctrl/Cmd (or Shift) held at the press adds to what was
   * selected instead of replacing it. Pressed and let go without travelling, it is the click it
   * always was: the row under it is selected (`rowAtPress`), or nothing below the last row.
   */
  const startBand = useCallback(
    (e: React.MouseEvent, rowAtPress: string | null) => {
      const box = contentRef.current;
      if (!box) return;
      const at = (m: { clientX: number; clientY: number }) => {
        // ⚠ Re-measured every move: the box moves when the timeline scrolls under a held band.
        const r = box.getBoundingClientRect();
        return { x: m.clientX - r.left, y: m.clientY - r.top };
      };
      const from = at(e);
      const before = useSheetStore.getState().selection;
      const columnId = before.columnId ?? sheet.columns[0]?.id ?? null;
      const add = e.ctrlKey || e.metaKey || e.shiftKey;
      let active = false;
      let last: string[] = [];
      /** Where the pointer last was, in CLIENT coordinates — the auto-scroll re-reads it each frame. */
      let pointer = { clientX: e.clientX, clientY: e.clientY };
      let raf = 0;
      const stop = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("keydown", onKey);
        cancelAnimationFrame(raf);
        raf = 0;
        setBand(null);
      };
      /** The band from the press to the pointer, and the bars it touches — after a move or a scroll. */
      const update = () => {
        // ⚠ The content box, or the visible pane where that is larger — a band started BELOW the last
        // row (no canvas there) must be able to reach its own press point (`bandArea`).
        const el = wrapRef.current;
        const area = bandArea(
          { w: box.offsetWidth, h: box.offsetHeight },
          { right: el ? el.scrollLeft + el.clientWidth : 0, bottom: el ? el.scrollTop + el.clientHeight : 0 },
        );
        const to = clampToContent(at(pointer), area.w, area.h);
        const b = bandBetween(from, to);
        setBand(b);
        const ids = barsInBand(boxes.current, b, order, tsRef.current?.pxPerDay ?? pxPerDay);
        if (sameRows(ids, last)) return;
        last = ids;
        const st = useSheetStore.getState();
        st.setSelection(ids.length ? selectRowSet(before, ids, columnId, order, add) : before);
      };
      /**
       * Past the timeline's edge, it scrolls under the band (2026-10-07) — `autoScrollStep`,
       * once a frame for as long as the band is held there. The press point is in CONTENT
       * coordinates, so it stays put while the view moves and the band grows toward the pointer.
       */
      const tick = () => {
        raf = 0;
        const el = wrapRef.current;
        if (!active || !el) return;
        const r = el.getBoundingClientRect();
        const dx = autoScrollStep(pointer.clientX, r.left, r.left + el.clientWidth);
        const dy = autoScrollStep(pointer.clientY, r.top, r.top + el.clientHeight);
        if (dx || dy) {
          const [x0, y0] = [el.scrollLeft, el.scrollTop];
          el.scrollLeft += dx;
          el.scrollTop += dy;
          if (el.scrollLeft !== x0 || el.scrollTop !== y0) update();
        }
        raf = requestAnimationFrame(tick);
      };
      const onMove = (m: MouseEvent) => {
        pointer = { clientX: m.clientX, clientY: m.clientY };
        const to = at(m);
        if (!active && !isBand(to.x - from.x, to.y - from.y)) return;
        active = true;
        update();
        if (!raf) raf = requestAnimationFrame(tick);
      };
      const onUp = () => {
        stop();
        if (!active && rowAtPress) select(rowAtPress as never, columnId as never);
      };
      const onKey = (k: KeyboardEvent) => {
        if (k.key !== "Escape") return;
        stop();
        if (active) useSheetStore.getState().setSelection(before);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      window.addEventListener("keydown", onKey);
    },
    [order, select, sheet.columns, pxPerDay],
  );

  /** A press on the timeline surface's bare space, below the last row — `onBareSurface` says what counts. */
  const pressOnBareSurface = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    return onBareSurface({
      onSurface: e.target === el || e.target === contentRef.current,
      x: e.clientX,
      y: e.clientY,
      left: r.left,
      top: r.top,
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
    });
  };

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      // §6.6 — click opens full size; drag (>4px) moves or resizes the Gantt thumbnail.
      const rect = contentRef.current?.getBoundingClientRect();
      const badge = rect ? badgeAt(mediaBoxes.current, e.clientX - rect.left, e.clientY - rect.top) : null;
      if (badge && rect) {
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        const handle = mediaResizeHandle(badge);
        const onHandle = cx >= handle.x - 2 && cy >= handle.y - 2;
        const startX = e.clientX;
        const startY = e.clientY;
        const currentMedia = (useSheetStore.getState().sheet.media ?? []).find((m) => m.id === badge.id);
        const baseOx = currentMedia?.ganttOffsetX ?? 0;
        const baseOy = currentMedia?.ganttOffsetY ?? 0;
        const baseH = currentMedia?.ganttHeight ?? badge.h;
        let moved = false;
        const onMove = (m: MouseEvent) => {
          if (Math.hypot(m.clientX - startX, m.clientY - startY) > 4) moved = true;
        };
        const onUp = (m: MouseEvent) => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          if (!moved) {
            useMilestoneMapViewStore.getState().openMedia(badge.id);
            return;
          }
          const dx = m.clientX - startX;
          const dy = m.clientY - startY;
          if (onHandle) {
            void conductor.dispatch("media.updatePlacement", {
              mediaId: badge.id,
              ganttHeight: Math.max(12, Math.min(180, Math.round(baseH + dy))),
            });
          } else {
            void conductor.dispatch("media.updatePlacement", {
              mediaId: badge.id,
              ganttOffsetX: Math.round(baseOx + dx),
              ganttOffsetY: Math.round(baseOy + dy),
            });
          }
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
        return;
      }
      if (e.button === 0 && wrapRef.current && document.activeElement !== wrapRef.current) {
        wrapRef.current.focus({ preventScroll: true });
      }
      const hit = probe(e);
      const columnId = selection.columnId ?? sheet.columns[0].id;
      // Copy formatting is armed: a click on a row's bar (or its lane) applies it there, and drags nothing.
      if (e.button === 0 && hit && painterArmed()) {
        select(hit.rowId as never, columnId);
        void paintRows([hit.rowId]);
        return;
      }
      // Empty timeline space — beside a bar on its row, or below the last row: a click selects the
      // row as it always did, a drag draws a rubber band (`./multiSelect.ts` says why that is free).
      if (!hit || onEmptySpace(hit, onSummary(e))) {
        if (e.button === 0) startBand(e, hit?.rowId ?? null);
        return;
      }
      // ⚠ A RIGHT press neither selects nor starts a drag: the menu (`onContextMenu` below) decides
      // the selection, and keeps a multi-selection the bar is part of — that is what *Link selected
      // tasks* in it acts on (2026-10-07). Before, the press's own release collapsed it to one bar.
      if (e.button === 2) return;
      const live0 = useSheetStore.getState().selection;
      const intent = barPressIntent({
        mod: e.ctrlKey || e.metaKey,
        shift: e.shiftKey,
        zone: hit.zone,
        inSelection: selectedIds.has(hit.rowId),
        selected: selectedIds.size,
      });
      // Ctrl/Cmd-click and Shift-click change the selection and nothing else — no drag follows.
      if (intent === "toggle") {
        useSheetStore.getState().setSelection(toggleRow(live0, hit.rowId, columnId, order));
        return;
      }
      if (intent === "extend") {
        useSheetStore.getState().extendSelection(hit.rowId as never, columnId as never);
        return;
      }
      if (intent === "select") select(hit.rowId as never, columnId);
      if (hit.zone === "link") {
        startLinkDrag(e, hit.rowId);
        return;
      }
      if (hit.zone === "none") {
        // A summary is refused out loud, not ignored — see `onSummary`.
        useNoticeStore.getState().show(SUMMARY_REFUSAL, { tone: "refusal", undoAfter: null });
        return;
      }
      /**
       * Several bars selected and one of them grabbed by its body: they move TOGETHER, each by its
       * own rule (`./groupMove.ts`) — the engine re-run on the combined writes for the ghosts, one
       * batch and one notice on release. The display order, so it is the rows you can see.
       */
      const group = intent === "keep" ? selectedRowIds(live0, order) : null;
      /**
       * §4.2 — the body of a LATER piece of a split bar: the drag lengthens or shortens the pause
       * before it (`./splitBar.ts`), previewed and committed like any drag. The first piece, a gap,
       * or several bars at once still move the whole task.
       */
      const pieceHit =
        !group && hit.zone === "move"
          ? splitHitAt(pieceBoxes.current.get(hit.rowId) ?? null, e.clientX - (contentRef.current?.getBoundingClientRect().left ?? 0))
          : null;
      const pauseIndex = pieceHit?.kind === "piece" && pieceHit.index > 0 ? pieceHit.splitIndex : undefined;
      const startX = e.clientX - (contentRef.current?.getBoundingClientRect().left ?? 0);
      const base: Drag = { rowId: hit.rowId, zone: hit.zone, startX, dx: 0 };
      setDrag(base);

      let live = base;
      /**
       * ⚠⚠ **The preview runs at most once a FRAME, and the engine only when the writes change.**
       * Pointer moves arrive faster than frames, and a drag snaps to whole days (or to the resize
       * step), so most of them change nothing: re-scheduling a 10,000-row programme (~90 ms) on
       * every one would stall the gesture it is previewing. See `./dragPreview.ts`.
       */
      const planned = hit.zone === "move" || hit.zone === "resize-start" || hit.zone === "resize-finish";
      let frame = 0;
      let lastKey: string | null = null;
      let current: DragPreview | null = null;
      // `logicEarliest` once per drag, the first time the pointer goes EARLIER — it does not depend
      // on how far, and a drag later never needs it.
      let earliest: MoveLimit | null | undefined;
      // A group's logic limits, once per distinct set of the group's OTHER writes (a started row's
      // actuals move with the days; with none, one engine run serves the whole drag).
      const groupLimits = new Map<string, Map<string, MoveLimit>>();
      const groupEarliest = (s: Parameters<typeof logicEarliestOfGroup>[0], ids: readonly string[], also: readonly MoveWrite[]) => {
        const key = writesKey(also);
        let got = groupLimits.get(key);
        if (!got) groupLimits.set(key, (got = logicEarliestOfGroup(s, ids, also)));
        return got;
      };
      // The as-of date for a started or finished row's actuals when the sheet has no data date —
      // read once per drag, so a drag held across midnight does not change its own limit.
      const today = todayLocal();
      const replan = () => {
        frame = 0;
        const st = useSheetStore.getState();
        const t = tsRef.current;
        if (!st.derived || !t) return;
        const dxDays = live.dx / t.pxPerDay;
        const dateFormat = useSettingsStore.getState().settings.grid.dateFormat;
        const fmt = (d: string) => formatDate(d, dateFormat, bcp47);
        let plan: DragPreview["plan"] | null;
        if (pauseIndex !== undefined) {
          plan = planSplitDrag({ sheet: st.sheet, result: st.derived, rowId: base.rowId, splitIndex: pauseIndex, dxDays, nameOf: rowNameOf(st.sheet) });
        } else if (group) {
          plan =
            Math.round(dxDays) === 0
              ? null
              : planGroupMove({ sheet: st.sheet, result: st.derived, rowIds: group, days: dxDays, nameOf: rowNameOf(st.sheet), fmt, today, earliestOf: groupEarliest });
        } else {
          // ⚠ Not for a started or finished row: logic does not hold an actual, so its answer is unused.
          const unstarted = st.derived.tasks.get(base.rowId)?.status === "notStarted";
          if ((base.zone === "move" || base.zone === "resize-start") && unstarted && Math.round(dxDays) < 0 && earliest === undefined) {
            earliest = logicEarliest(st.sheet, base.rowId);
          }
          plan = planBarDrag({
            sheet: st.sheet,
            result: st.derived,
            drag: { rowId: base.rowId, zone: base.zone as BarDragZone, dxDays },
            earliest: Math.round(dxDays) < 0 ? earliest : null,
            nameOf: rowNameOf(st.sheet),
            fmt,
            today,
          });
        }
        const key = plan ? `${writesKey(plan.writes)}|${plan.text}` : "";
        if (key === lastKey) return;
        lastKey = key;
        // ⚠ With the snap sentence (`../dragSnap.ts`): a start that lands past a day off says why.
        current = plan ? previewDrag(st.sheet, st.derived, plan, liveSnapSay(st.sheet)) : null;
        setPreview(current);
      };
      const stop = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("keydown", onKey);
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
      };
      const onMove = (m: MouseEvent) => {
        live = { ...base, dx: m.clientX - e.clientX };
        if (!planned) {
          setDrag(live);
          return;
        }
        if (!frame) frame = requestAnimationFrame(replan);
      };
      const onUp = () => {
        stop();
        if (planned) {
          // The plan for exactly where the pointer was let go — not a frame behind it.
          replan();
          setPreview(null);
          setDrag(null);
          if (current) commitPlan(current.plan);
          // A plain click on one of several selected bars — pressed and let go without moving —
          // picks that one, as a click anywhere else does. Only a DRAG keeps the group.
          else if (group && Math.abs(live.dx) < 3) select(base.rowId as never, columnId);
          return;
        }
        setDrag(null);
        if (base.zone === "progress") commitProgress(live);
      };
      // Escape abandons the drag with nothing written — the preview was only ever
      // a preview, so there is no undo entry to make and none to clean up.
      const onKey = (k: KeyboardEvent) => {
        if (k.key !== "Escape") return;
        stop();
        setPreview(null);
        setDrag(null);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      window.addEventListener("keydown", onKey);
    },
    [probe, select, selection.columnId, sheet.columns, commitPlan, commitProgress, startLinkDrag, onSummary, startBand, selectedIds, order],
  );

  if (!ts) {
    return (
      <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 13 }}>
        Nothing to draw yet — add a row with a duration.
      </div>
    );
  }
  // The programme's full extent — the same `w` and `h` the draw computes.
  const contentW = Math.max(ts.width, size.w);
  const contentH = metrics.total;

  return (
    <div ref={rootRef} style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {clientTimeline && milestoneGates.length > 0 && (
        <div
          data-gantt-milestone-strip
          role="region"
          aria-label={tr("Key milestones")}
          style={{
            flex: "0 0 auto",
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "4px 10px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-panel)",
            overflowX: "auto",
            fontSize: 10,
          }}
        >
          <span style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, color: "var(--accent)", whiteSpace: "nowrap" }}>
            {tr("Key milestones")}
          </span>
          {milestoneGates.map((g) => (
            <button
              key={g.rowId}
              type="button"
              className="tool"
              data-gantt-milestone-pill={g.rowId}
              onClick={() => {
                select(g.rowId as never, null);
                const el = wrapEl;
                if (el && ts) {
                  const targetX = xOf(ts, g.dayIndex) - el.clientWidth / 2;
                  el.scrollTo({ left: Math.max(0, targetX), behavior: "smooth" });
                }
              }}
              style={{
                padding: "1px 7px",
                borderRadius: 999,
                fontSize: 10,
                whiteSpace: "nowrap",
                border: g.critical
                  ? "1px solid var(--danger, #dc2626)"
                  : g.complete
                    ? "1px solid var(--success, #16a34a)"
                    : "1px solid var(--border)",
                color: g.critical ? "var(--danger, #dc2626)" : "var(--text)",
                background: "var(--bg-app)",
              }}
              title={`${g.title} · ${g.date}`}
            >
              ◆ {g.title} · {g.date}
            </button>
          ))}
        </div>
      )}
      <div
        ref={hScrollRef}
        style={{
          flex: "0 0 auto",
          height: headerHeight,
          overflowX: "hidden",
          overflowY: "hidden",
          borderBottom: "1px solid var(--border)",
        }}
      >
        {/* ⚠ A box as wide as the programme, so `scrollLeft` still has something to move; the canvas
            inside it is viewport-sized and placed by the draw (see `contentRef`). */}
        <div style={{ position: "relative", width: contentW, height: headerHeight }}>
          <canvas ref={headerRef} style={{ display: "block", position: "absolute", left: 0, top: 0 }} />
        </div>
      </div>
      {/*
        ⚠⚠ **THE TIMELINE BECOMES A FOCUSABLE SURFACE HERE, and that is what
        `keymap.md` open item 4 was blocking on.** Until 2026-08-27 this element
        had no `tabIndex` at all, so the Gantt could not hold focus, so NOTHING
        could tell it apart from the grid — and `Mod+-`, specified for *Delete
        row(s)* on the grid and *Timescale zoom out* here, could only ever mean
        the first. A `when` clause could not separate them either, because
        `shellContext()` reported `grid: true` unconditionally.

        ⚠ `data-surface` rather than a ref passed up through three components:
        the shell asks the DOM which surface holds focus, and this is the answer
        it reads. One attribute, and `App.tsx`'s `surfaceContext()` is the only
        reader.

        ⚠⚠ **THIS SENTENCE WAS STALE WITHIN HOURS AND IS CORRECTED 2026-08-28.**
        It read *"it does NOT give it a keyboard NAVIGATION model — no arrow-key
        bar selection, nothing for a screen reader to walk. That is the rest of
        open item 4 and is still open."* The arrow model landed the SAME DAY in
        `ScheduleView.tsx` and the announcements the next; `keymap.md` open item
        4 is now CLOSED — and ⚠⚠ **this replacement said "closed but for a detail
        chord" for about three hours, because the chord landed later the same
        day. A correction is not exempt from the thing it corrects.**
        **The navigation is not here** —
        it is one component up, which is exactly why a comment here could go on
        describing its own absence. ⚠ A note about what a file does NOT do is the
        kind most likely to rot, because the work that falsifies it happens
        somewhere else and touches nothing nearby.
      */}
      <div
        tabIndex={0}
        data-surface="timeline"
        /**
         * ⚠⚠ **A DRAG IS THE INNERMOST THING `Esc` CAN CANCEL, and the shell had
         * no way to know one was happening.** The drag's own `Escape` listener is
         * added to `window` when the drag STARTS — later than the shell's, so a
         * shell handler in either phase fires first and would have stolen it.
         * ⚠ Exposed as an attribute rather than lifted into state: the shell asks
         * the DOM one question and nothing re-renders. Same reason `data-surface`
         * is an attribute. Read by `App.tsx`'s Esc ladder, and by nothing else.
         */
        // ⚠ A link being drawn — dragged or picked from the bar menu — is a gesture Esc cancels too.
        data-dragging={drag || link || band ? "true" : undefined}
        /**
         * ⚠ The accessible NAME carries what is selected, because a screen reader
         * reads a name on FOCUS and an `aria-live` region only on CHANGE. Driven
         * 2026-08-27: with the live region alone, tabbing in announced nothing at
         * all — a reader learned what they had only after moving it.
         */
        aria-label={surfaceLabel ? `Timeline. ${surfaceLabel}` : "Timeline"}
        /**
         * ⚠ `group`: a name on a `div` with no role is not exposed at all — axe reports it
         * serious, and a reader may say nothing on arrival (2026-10-06). The description says the
         * canvas is a drawing and the grid is the way through the same rows by keyboard.
         */
        role="group"
        aria-describedby={surfaceDescribedBy}
        ref={(el) => {
          wrapRef.current = el;
          setWrapEl(el);
          scrollRef?.(el);
        }}
        onScroll={(e) => {
          const el = e.target as HTMLDivElement;
          onScroll?.(el.scrollTop);
          // The header is slaved to the body's horizontal position, so the dates
          // above a bar are always the dates under it.
          if (hScrollRef.current) hScrollRef.current.scrollLeft = el.scrollLeft;
          // ⚠⚠ EVERY scroll repaints. The canvas is the viewport (see `contentRef`), so what
          // it must show changes with the scroll. ⚠ This was `if (model.groupBy) draw()`, meant
          // to repaint only when a §3.4 band label needed moving — but `groupBy` is an ARRAY, so
          // it was always true, and every scroll frame re-allocated and repainted a canvas the
          // size of the whole programme. That, not the guard's intent, is what this replaces.
          draw();
        }}
        /**
         * Below the last row there is no canvas — the programme ends and this surface shows through
         * — so a right-click there lands HERE, and is empty space like any other: the timeline's menu
         * (`TIMELINE_MENU`). ⚠ Only a press on this element itself (or the content box), and not on
         * its scroll bars: a right-click on the canvas is the canvas's, and one inside a menu (React
         * bubbles through the portal) is the menu's.
         */
        onContextMenu={(e) => {
          if (!pressOnBareSurface(e)) return;
          e.preventDefault();
          setMenu(null);
          const ts = tsRef.current;
          const px = e.clientX - (contentRef.current?.getBoundingClientRect().left ?? 0);
          const date = ts ? fromDayIndex(dayAt(ts, px)) : null;
          setTimelineMenu({ x: e.clientX, y: e.clientY, date });
        }}
        /**
         * And a LEFT press there starts the rubber band (2026-10-18) — before, the band's only press
         * was the canvas's, so a band could not start in the empty space under the last row, the
         * natural place to begin one that sweeps up over the last few bars. The same question as the
         * menu above (`onBareSurface`): not the canvas, not a menu, not a scroll bar. Released
         * without travelling, it is a click on nothing, and selects nothing — as before.
         */
        onMouseDown={(e) => {
          if (e.button === 0 && pressOnBareSurface(e)) startBand(e, null);
        }}
        className="timeline-surface"
        style={{ flex: "1 1 auto", overflow: "auto", background: "var(--bg-app)", paddingBottom: ADD_ROW_HEIGHT }}
      >
        <div ref={contentRef} style={{ position: "relative", width: contentW, height: contentH }}>
        <canvas
          ref={bodyRef}
          onMouseDown={onMouseDown}
          /**
           * Double-click a SUMMARY bar: zoom to its span (2026-10-06) — `view.zoomToSelection`
           * with that one row, the toolbar's fit. Its notice replaces the drag refusal the two presses
           * just showed. ⚠ A task bar's double-click is left as it was: the presses select it.
           */
          onDoubleClick={(e) => {
            const rowId = onSummary(e) ? probe(e)?.rowId : null;
            if (!rowId) return;
            const name = rowNameOf(useSheetStore.getState().sheet)(rowId) || "the summary";
            void announce("view.zoomToSelection", { rows: [rowId] }, (res) => {
              const span = res?.zoomedTo as { start?: string; finish?: string } | undefined;
              if (!span?.start || !span.finish) return null;
              const fmt = (d: string) => formatDate(d, useSettingsStore.getState().settings.grid.dateFormat, bcp47);
              return `Zoomed to ${name}: ${fmt(span.start)} to ${fmt(span.finish)}.`;
            });
          }}
          onMouseMove={onMouseMove}
          // Why a summary bar will not drag, on hover — the click says it again as a notice.
          title={hoverTitle}
          /**
           * §7.3 — "Assignment via the grid cell, the detail panel, or drag from
           * a resource list onto Gantt bars." This is the third of those three,
           * and until 2026-08-21 assignment reached NONE of them: it happened
           * through the Resources panel's own button, which is not a surface
           * §7.3 names.
           *
           * ⚠⚠ **The REFUSAL is the design, and it is stated by the cursor.**
           * `preventDefault` is what accepts a drag; withholding it makes the
           * browser draw no-drop. So hovering a group header, a line with no row
           * behind it, or anywhere at all with §7.2's resourcing off shows
           * "you cannot drop here" DURING the gesture — rather than swallowing
           * the drop and leaving somebody to wonder whether it worked. The
           * dangerous failure here is silence, so the feedback is continuous.
           *
           * ⚠ `probe` takes a `MouseEvent` and a `DragEvent` is one, which is
           * why the row is resolved by exactly the code that resolves a click —
           * not by a second copy of the line maths free to disagree with it.
           */
          onDragOver={(e) => {
            if ((e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes(EXPLORER_DRAG_MIME)) && rowAtDrop(e)) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              return;
            }
            if (!e.dataTransfer.types.includes(RESOURCE_DRAG_TYPE)) return;
            if (!sheet.resourcingEnabled) return;
            if (!rowAtDrop(e)) return;
            // ⚠ The pool is checked on DROP rather than here: `dragover` cannot
            // read the payload's VALUE in any browser — only its types — so the
            // resource id is unavailable until the drop. The cursor therefore
            // says yes and the drop refuses, which is the one refusal in this
            // gesture the pointer cannot state in advance.
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }}
          onDrop={(e) => {
            if (e.dataTransfer.types.includes(EXPLORER_DRAG_MIME)) {
              const targetRow = rowAtDrop(e);
              const item = consumeDraggedExplorerFile();
              if (targetRow && item) {
                e.preventDefault();
                const check = validateAttachmentSize(item.size);
                if ("error" in check) {
                  useNoticeStore.getState().show(check.error, { tone: "refusal", undoAfter: null });
                  return;
                }
                void item
                  .readDataUrl()
                  .then((dataUrl) =>
                    conductor.dispatch("row.attachFile", {
                      rowId: String(targetRow),
                      name: item.name,
                      mime: item.mime || "application/octet-stream",
                      bytes: item.size,
                      dataUrl,
                    }),
                  )
                  .then((res) => {
                    const err = !res?.ok ? res?.error : (res.result as { error?: string } | null)?.error;
                    if (err) {
                      useNoticeStore.getState().show(err, { tone: "refusal", undoAfter: null });
                    } else {
                      useNoticeStore.getState().show(`Attached "${item.name}" to row.`);
                    }
                  })
                  .catch((err) => useNoticeStore.getState().show(String(err), { tone: "refusal", undoAfter: null }));
                return;
              }
            }
            const droppedFile = e.dataTransfer.files?.[0];
            if (
              droppedFile &&
              (PICTURE_ACCEPT.split(",").some((t) => droppedFile.type === t) ||
                /\.(png|jpe?g|gif|webp|pdf)$/i.test(droppedFile.name))
            ) {
              const targetRow = rowAtDrop(e);
              if (targetRow) {
                e.preventDefault();
                void attachPictureFileToRow(targetRow, droppedFile);
                return;
              }
            }
            const resourceId = e.dataTransfer.getData(RESOURCE_DRAG_TYPE);
            const liveSheet = useSheetStore.getState().sheet;
            if (!resourceId || !liveSheet.resourcingEnabled) return;
            // ⚠ The same refusal `resource.assign` makes. Without it a forged or
            // stale payload assigns a resource that does not exist, and the row
            // then reads "Unknown resource" — a state `assignmentLabel` handles
            // deliberately for FILES that arrive that way, not one this product
            // should be able to create.
            const res = pool.find((r) => r.id === resourceId);
            if (!res) return;
            const rowId = rowAtDrop(e);
            if (!rowId) return;
            e.preventDefault();
            const taskName = rowNameOf(liveSheet)(rowId) || "the row";
            if ((liveSheet.assignments[rowId as never] ?? []).some((a) => a.resourceId === resourceId && !a.from && !a.to)) {
              select(rowId as never, selection.columnId);
              useNoticeStore.getState().show(`${res.name} is already assigned to ${taskName}.`, { tone: "info", undoAfter: null });
              return;
            }
            const before = liveSheet;
            // ⚠ Defaults do the rest — 100%, standard rate, driving, no
            // sub-range — which is the same `AssignmentSchema.parse` the panel's
            // button uses. A drop is the QUICK way to resource a row; units and
            // rates stay where they can be edited properly.
            assign(
              rowId as never,
              AssignmentSchema.parse({ id: newId("assignment"), resourceId }),
            );
            // ⚠ Selects the row it landed on, so the panel below immediately
            // shows what was just added. A drop that changed a row you cannot
            // see reads as nothing having happened.
            select(rowId as never, selection.columnId);
            useNoticeStore.getState().show(`Assigned ${res.name} to ${taskName}.`, { tone: "info", undoAfter: before });
          }}
          onContextMenu={(e) => {
            const hit = probe(e);
            // Empty timeline space — beside a bar, between rows, below the last row: the timeline's
            // own menu (`TIMELINE_MENU`), not the bar menu of whichever row the line lookup lands on.
            if (!hit || onEmptySpace(hit, onSummary(e))) {
              e.preventDefault();
              setMenu(null);
              const ts = tsRef.current;
              const px = e.clientX - (contentRef.current?.getBoundingClientRect().left ?? 0);
              const date = ts ? fromDayIndex(dayAt(ts, px)) : null;
              setTimelineMenu({ x: e.clientX, y: e.clientY, date });
              return;
            }
            e.preventDefault();
            setTimelineMenu(null);
            // A right-click inside a multi-selection keeps it — the menu then offers the selection's
            // verbs (Link selected tasks). Anywhere else it selects the bar, as it always did.
            if (!menuKeepsSelection(useSheetStore.getState().selection, hit.rowId, order)) select(hit.rowId as never, selection.columnId);
            // §4.2 — the day under the pointer (where *Split task here* pauses from), and the pause
            // whose gap it is in, if any (*Remove split*).
            const px = e.clientX - (contentRef.current?.getBoundingClientRect().left ?? 0);
            const under = splitHitAt(pieceBoxes.current.get(hit.rowId) ?? null, px);
            const splitAt = ts ? { date: fromDayIndex(dayAt(ts, px)), ...(under?.kind === "gap" ? { gap: under.splitIndex } : {}) } : undefined;
            setMenu({ x: e.clientX, y: e.clientY, rowId: hit.rowId, splitAt });
          }}
          style={{ display: "block", position: "absolute", left: 0, top: 0, cursor: picking ? "crosshair" : cursor }}
        />
        {/* The rubber band, over the canvas in content coordinates. ⚠ No pointer events: the window
            listeners own the gesture, and the canvas below must keep its hover. */}
        {band && (
          <div
            data-gantt-band=""
            style={{
              position: "absolute",
              left: band.x0,
              top: band.y0,
              width: band.x1 - band.x0,
              height: band.y1 - band.y0,
              border: "1px solid var(--accent)",
              background: "color-mix(in srgb, var(--accent) 12%, transparent)",
              pointerEvents: "none",
            }}
          />
        )}
        </div>
        {menu && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            onClose={() => setMenu(null)}
            items={barMenuItems(menu.rowId, menu, menu.splitAt)}
          />
        )}
        {choices && <ContextMenu x={choices.x} y={choices.y} onClose={() => setChoices(null)} items={choices.items} />}
        {timelineMenu && (
          <ContextMenu
            x={timelineMenu.x}
            y={timelineMenu.y}
            onClose={() => setTimelineMenu(null)}
            items={[
              ...(sheet.scheduleEnabled
                ? [
                    {
                      label: timelineMenu.date ? `Add milestone on ${timelineMenu.date}` : "Add milestone here",
                      onClick: () => {
                        const st = useSheetStore.getState();
                        const newRowId = st.addRow(st.selection.rowId ?? undefined, "below");
                        const liveSheet = useSheetStore.getState().sheet;
                        const nameCol = liveSheet.columns[0];
                        const durCol = findSystemColumn(liveSheet.columns, "duration");
                        const cTypeCol = findSystemColumn(liveSheet.columns, "constraint");
                        const cDateCol = findSystemColumn(liveSheet.columns, "constraintDate");
                        const writes: { rowId: typeof newRowId; columnId: (typeof liveSheet.columns)[number]["id"]; value: string | number | boolean | string[] | null }[] = [];
                        if (nameCol) writes.push({ rowId: newRowId, columnId: nameCol.id, value: "New milestone" });
                        if (durCol) writes.push({ rowId: newRowId, columnId: durCol.id, value: "0d" });
                        if (timelineMenu.date && cTypeCol && cDateCol) {
                          writes.push({ rowId: newRowId, columnId: cTypeCol.id, value: "startNoEarlierThan" });
                          writes.push({ rowId: newRowId, columnId: cDateCol.id, value: timelineMenu.date });
                        }
                        if (writes.length > 0) useSheetStore.getState().setCells(writes);
                        if (nameCol) useSheetStore.getState().select(newRowId, nameCol.id);
                        const after = useSheetStore.getState().sheet;
                        useNoticeStore.getState().show(
                          timelineMenu.date ? `Added milestone on ${timelineMenu.date}.` : "Added milestone.",
                          { undoAfter: after },
                        );
                      },
                    },
                  ]
                : []),
              ...TIMELINE_MENU.map((t, idx) => ({
                label: t.label,
                ...(idx === 0 && sheet.scheduleEnabled ? { separatorBefore: true } : {}),
                // As the menu bar runs it (`state/shellActions.ts`); with no shell up (never, in the
                // app), the action is still dispatched and any refusal said.
                onClick: () => {
                  if (!runInShell(t.action, t.label)) void announce(t.action, {}, () => null);
                },
              })),
            ]}
          />
        )}
        <input
          ref={imageFileRef}
          type="file"
          accept={PICTURE_ACCEPT}
          hidden
          aria-label="Choose image to attach to row"
          onChange={(e) => {
            const f = e.target.files?.[0];
            const targetRow = attachTargetRowRef.current;
            e.target.value = "";
            attachTargetRowRef.current = null;
            if (f && targetRow) void attachPictureFileToRow(targetRow, f);
          }}
        />
        {imageChooser.dialog}
      </div>
    </div>
  );
}
