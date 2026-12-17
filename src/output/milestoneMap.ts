/**
 * §6.5's Milestone Map, drawn — ONE function for the screen and for paper.
 *
 * `milestoneMapPage` turns a saved map plus the schedule AS IT IS NOW into a `PlottedPage`: the
 * plotter's own display list, so `pagesToPdf`, `pagesToSvg` and `pageToPng` print it exactly as
 * they print a Gantt (§6.6: "media participates in output"). The dock panel draws the SAME page as
 * inline SVG, so what the panel shows is what prints — §12.11's WYSIWYG rule, kept by having only
 * one layout rather than by keeping two in step.
 *
 * ⛔⛔ **x IS ALWAYS THE ENGINE'S; y IS ALWAYS THE MAP'S.** A marker's horizontal position is
 * computed here from `derived.tasks` on every draw and is stored nowhere, so a map is never stale
 * (§6.5). Its vertical position is the map's saved fraction, or the auto layout's. Nothing in this
 * file reads a y from the schedule or an x from the map, and `markerGeometry`'s tests pin both.
 *
 * ⚠ Media is anchored to the ROW (`sheet.media`), and drawn beside that row's marker — so when a
 * duration changes and the milestone moves, its photo moves with it, because neither has an x of
 * its own to be left behind at.
 *
 * Pure: no DOM, no canvas, no store. `plan.md` A9.
 */

import type { Sheet } from "../model";
import type { ScheduleResult } from "../engine/schedule/types";
import type { DayIndex } from "../model/dates";
import { rowLabel } from "../model/rowLabel";
import { readLinks } from "../model/predecessorCell";
import { MAP_PAGE_MM, clampLaneY, type Media, type MilestoneMap } from "../model/milestoneMap";
import type { TierUnit } from "../model/view";
import { annotationLayer, type AnchorContext } from "./annotation";
import { estimateTextWidth, fitText, tagLayer, type DrawOp, type MeasureText, type PlottedPage, type Rect } from "./draw";
import { buildOutputScale, type OutputTierUnit, type TierSpec } from "./scale";

export const MAP_DPI = 96;
const PX = MAP_DPI / 25.4;

/** Print-safe on white, and the same on screen — the panel shows the page, not a themed copy. */
export const MAP_COLOURS = {
  background: "#ffffff",
  text: "#1b1f24",
  dim: "#5f6b76",
  line: "#d0d7de",
  axis: "#8c959f",
  milestone: "#1b1f24",
  critical: "#c53030",
  connector: "#1f4e79",
  logic: "#8c959f",
  phases: ["#4e79a7", "#59a14f", "#f28e2b", "#b07aa1", "#76b7b2", "#edc948"],
} as const;

export interface MilestoneMapInput {
  sheet: Sheet;
  derived: ScheduleResult | null;
  map: MilestoneMap;
  family: string;
  measure?: MeasureText;
  /**
   * A marker being dragged, drawn at this y before anything is saved — so a drag can be abandoned
   * with Escape and leave no trace, as the Gantt's does. ⚠ A y only: there is no x to preview.
   */
  preview?: { rowId: string; y: number };
  /** Draw a selection ring round this row's marker — the screen's, never the printed page's. */
  selectedRowId?: string | null;
  /** §12.11's provenance line — what this page was produced as (a pack's snapshot name). */
  snapshotName?: string;
}

export type MarkerKind = "milestone" | "phase";

/** Where one marker was drawn. Read by the panel to hit-test, drag and place a thumbnail. */
export interface MapMarker {
  rowId: string;
  kind: MarkerKind;
  name: string;
  /** The engine's dates, as the label prints them. */
  start: string;
  finish: string;
  critical: boolean;
  /** The marker's anchor: a milestone's centre, a phase's START. What annotations and media anchor to. */
  x: number;
  y: number;
  /** A phase's two ends (a milestone's are both its centre). */
  x0: number;
  x1: number;
  /** The vertical position as a fraction of the lane band — saved, or the auto layout's. */
  fraction: number;
  /** True when the map has no saved position for it. */
  auto: boolean;
}

export interface MapMediaBox {
  id: string;
  rowId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MilestoneMapLayout {
  page: PlottedPage;
  /** The lane band — where markers live, and what a vertical fraction is a fraction OF. */
  lanes: Rect;
  from: DayIndex;
  to: DayIndex;
  pxPerDay: number;
  markers: MapMarker[];
  media: MapMediaBox[];
  /** Invariant 8 — every omission counted and printed, never silent. */
  omitted: { hidden: number; mediaOffMap: number; connectorsOffMap: number };
}

// ---------------------------------------------------------------------------
// What is on the map
// ---------------------------------------------------------------------------

export interface MapItem {
  rowId: string;
  kind: MarkerKind;
  name: string;
  startDay: DayIndex;
  finishDay: DayIndex;
  start: string;
  finish: string;
  critical: boolean;
}

/**
 * The rows a map shows, in date order: every MILESTONE, as the ENGINE decides it (`role`) — the
 * reading `conductor/pack.ts`'s `milestonesOnly` and both interchange exporters use — and the
 * summaries `map.phases` asks for, as PHASES.
 *
 * ⚠ **Phases are SPANS, not points** (the call §6.5 left open, made here): a phase has a duration
 * and a point would lie about it. A bar from its start to its finish, with its name above.
 */
export function mapItems(sheet: Sheet, derived: ScheduleResult | null, map: MilestoneMap): { items: MapItem[]; hidden: number } {
  if (!derived) return { items: [], hidden: 0 };
  const hidden = new Set(map.hidden);
  const items: MapItem[] = [];
  let hiddenCount = 0;
  for (const row of sheet.rows) {
    const t = derived.tasks.get(String(row.id));
    if (!t) continue;
    const isMilestone = t.role === "milestone";
    const isPhase = t.role === "summary" && (map.phases === "all" || (map.phases === "top" && !row.parentId));
    if (!isMilestone && !isPhase) continue;
    if (hidden.has(String(row.id))) {
      hiddenCount += 1;
      continue;
    }
    items.push({
      rowId: String(row.id),
      kind: isMilestone ? "milestone" : "phase",
      name: rowLabel(sheet.rows, sheet.columns, String(row.id)),
      startDay: t.startDay,
      finishDay: t.finishDay,
      start: t.start,
      finish: t.finish,
      critical: t.critical,
    });
  }
  // ⚠ Stable by date then by sheet order, so two milestones on one day keep the sheet's order.
  items.sort((a, b) => a.startDay - b.startDay);
  return { items, hidden: hiddenCount };
}

/**
 * The day window: every item, padded so a marker on the first or last day is not on the page edge.
 * ⚠ An empty map still gets a window — the project's own — so the timescale is never blank.
 */
export function mapWindow(items: readonly MapItem[], derived: ScheduleResult | null): { from: DayIndex; to: DayIndex } {
  let from = Infinity;
  let to = -Infinity;
  for (const it of items) {
    from = Math.min(from, it.startDay);
    to = Math.max(to, it.finishDay);
  }
  if (!Number.isFinite(from)) {
    from = derived?.projectStartDay ?? 0;
    to = derived?.projectFinishDay ?? from + 30;
  }
  const pad = Math.max(3, Math.round((to - from) * 0.04));
  return { from: from - pad, to: to + pad };
}

/** The two tiers — the map's own choice, or auto from the span, as the Gantt picks from zoom. */
export function mapTiers(map: MilestoneMap, days: number): TierSpec[] {
  const out = (u: TierUnit): OutputTierUnit => (u === "hour" ? "day" : u);
  const fmt: Record<OutputTierUnit, string> = { day: "d", week: "d-mmm", month: "mmm", quarter: "q", year: "yyyy", fiscalYear: "yyyy", projectWeek: "week-n" };
  const upperFmt: Partial<Record<OutputTierUnit, string>> = { month: "mmm-yyyy", quarter: "q-yyyy", week: "d-mmm" };
  const pair =
    map.timescale ??
    (days <= 45
      ? { upper: "week" as const, lower: "day" as const }
      : days <= 200
        ? { upper: "month" as const, lower: "week" as const }
        : days <= 900
          ? { upper: "quarter" as const, lower: "month" as const }
          : { upper: "year" as const, lower: "quarter" as const });
  const upper = out(pair.upper);
  const lower = out(pair.lower);
  return [
    { unit: upper, format: upperFmt[upper] ?? fmt[upper] },
    { unit: lower, format: fmt[lower] },
  ];
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

const MARGIN = 10 * PX;
const TITLE_H = 17 * PX;
const AXIS_H = 34;
const FOOT_H = 7 * PX;
const DIAMOND = 7;

/** The page and its lane band, for a map of this size. */
export function mapFrame(map: MilestoneMap): { widthPx: number; heightPx: number; widthMm: number; heightMm: number; lanes: Rect; axisY: number } {
  const { widthMm, heightMm } = MAP_PAGE_MM[map.size];
  const widthPx = Math.round(widthMm * PX);
  const heightPx = Math.round(heightMm * PX);
  const top = MARGIN + TITLE_H;
  const axisY = heightPx - MARGIN - FOOT_H - AXIS_H;
  return { widthPx, heightPx, widthMm, heightMm, lanes: { x: MARGIN, y: top, w: widthPx - MARGIN * 2, h: axisY - top }, axisY };
}

/** Day → the x of that day's START on this map. */
export function xOfMapDay(lanes: Rect, from: DayIndex, pxPerDay: number, day: DayIndex): number {
  return lanes.x + (day - from) * pxPerDay;
}

/**
 * Where a marker sits, from the ENGINE'S dates and the MAP'S fraction — the one place the two meet.
 *
 * ⚠ A milestone is centred on its day, the Gantt's rule (`render/gantt/Gantt.tsx`: `x + pxPerDay/2`),
 * so the two views put the same diamond on the same day. A phase runs start to finish INCLUSIVE.
 */
export function markerGeometry(
  item: MapItem,
  fraction: number,
  lanes: Rect,
  from: DayIndex,
  pxPerDay: number,
): { x: number; y: number; x0: number; x1: number } {
  const y = lanes.y + clampLaneY(fraction) * lanes.h;
  if (item.kind === "milestone") {
    const x = xOfMapDay(lanes, from, pxPerDay, item.startDay) + pxPerDay / 2;
    return { x, y, x0: x, x1: x };
  }
  const x0 = xOfMapDay(lanes, from, pxPerDay, item.startDay);
  const x1 = xOfMapDay(lanes, from, pxPerDay, item.finishDay + 1);
  return { x: x0, y, x0, x1: Math.max(x1, x0 + 2) };
}

/**
 * A pointer's page y → the vertical fraction it means. ⚠ Takes NO x, and that is the rule §6.5's
 * drag enforces by construction: a drag moves a marker up or down, never in time, because the date
 * is the schedule's.
 */
export function fractionAt(lanes: Rect, pageY: number): number {
  return clampLaneY((pageY - lanes.y) / Math.max(1, lanes.h));
}

/**
 * Snap a dragged marker fraction to the nearest peer marker's vertical fraction (or page center 0.5)
 * when within `threshold`, returning the resolved `y` and the snapped target (or `null`).
 */
export function snapMarkerFraction(
  raw: number,
  peers: readonly number[],
  threshold = 0.015,
): { y: number; snappedTo: number | null } {
  const clamped = clampLaneY(raw);
  const candidates = [...peers, 0.5];
  let bestDist = threshold;
  let snappedTo: number | null = null;
  for (const c of candidates) {
    const d = Math.abs(clamped - c);
    if (d <= bestDist) {
      bestDist = d;
      snappedTo = clampLaneY(c);
    }
  }
  return { y: snappedTo ?? clamped, snappedTo };
}

/**
 * Does a milestone's label go to the LEFT of its diamond? When it would run off the right of the page.
 * ⚠ ONE rule for the drawing and the auto layout: the layout reserving room to the right of a marker
 * whose label is then drawn to its left is how labels a few days apart near the right edge landed on
 * top of each other (found capturing the docs' screenshots).
 */
function labelFlips(x: number, width: number, lanes: Rect): boolean {
  return x + DIAMOND + 5 + width > lanes.x + lanes.w;
}

/**
 * Where a row's §6.6 thumbnails are drawn, beside its marker — ONE rule for the drawing and the
 * auto layout, for `labelFlips`' reason: a layout that reserved room somewhere the pictures are not
 * drawn is how they came to cover their neighbours' labels (2026-09-28, the amalgative.com hero).
 *
 * ⚠ A row of thumbnails that would leave the page is held AT the page edge — CLAMPED, not flipped.
 * Found by driving: a flip to the marker's left made the picture jump across its milestone the day
 * a date change carried the milestone near the edge, which reads as the picture coming loose from
 * its row. Clamped, it slides until the edge and stays over its marker.
 * Each sits above the marker, or below it when there is no room above the lane band's top.
 */
export function thumbBoxes(anchorX: number, markerY: number, sizes: readonly { w: number; h: number }[], lanes: Rect): Rect[] {
  const run = sizes.reduce((a, z) => a + z.w + 6, 0) - 6;
  let x = Math.max(lanes.x, Math.min(anchorX + 10, lanes.x + lanes.w - run));
  return sizes.map(({ w, h }) => {
    const above = markerY - 16 - h;
    const box = { x, y: above >= lanes.y ? above : markerY + 26, w, h };
    x += w + 6;
    return box;
  });
}

/**
 * The page area a marker's label is drawn over, top to bottom, relative to the marker's y — the
 * glyphs `milestoneMapPage` sets: a milestone's name above-and-on its line and its date below; a
 * phase's name above its bar and its date below it.
 */
const LABEL_BAND = { milestone: [-11, 14], phase: [-20, 21] } as const;

const overlaps = (a: Rect, b: Rect, gap: number): boolean =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * The auto layout: staggered lanes, greedy by date, so labels do not overlap — and so a marker's
 * PICTURES land on no label, and no label lands on a picture.
 *
 * ⚠⚠ **It never reads a saved position.** Every item is laid out as if none were saved, and a
 * saved position then overrides only its own item. So dragging one marker cannot move another —
 * the surprise an auto layout that "made room" for a moved marker would produce every time.
 *
 * ⚠⚠ **PICTURES ARE PART OF THE FOOTPRINT (2026-09-28).** This reserved each LABEL's span in its
 * own lane and nothing else, while §6.6's thumbnails — up to 22 mm tall, drawn above their marker —
 * reach up through the lanes over it. So the layout put a neighbour's label exactly where a picture
 * was about to be drawn: in the amalgative.com hero, the frame model covered the next milestone's
 * name. A lane is now taken only where the item's label meets no picture already placed and its own
 * pictures (`thumbBoxes`, the drawing's rule) meet no label or picture. ⚠ With no pictures the
 * answer is exactly the old one — the lane test is unchanged, and the new tests have nothing to find.
 * When no lane is clear, the one with the fewest collisions wins, then the old least-full rule.
 */
export function autoFractions(
  items: readonly MapItem[],
  lanes: Rect,
  from: DayIndex,
  pxPerDay: number,
  labelWidth: (it: MapItem) => number,
  /** §6.6's thumbnail sizes for a row, when the map shows media; nothing, when it has none. */
  pictures?: (it: MapItem) => readonly { w: number; h: number }[] | undefined,
): Map<string, number> {
  const laneCount = Math.max(3, Math.min(12, Math.floor(lanes.h / 44)));
  const ends: number[] = new Array(laneCount).fill(-Infinity);
  const placedLabels: Rect[] = [];
  const placedPictures: Rect[] = [];
  const out = new Map<string, number>();
  for (const it of items) {
    const g = markerGeometry(it, 0, lanes, from, pxPerDay);
    const w = labelWidth(it);
    // ⚠ The span the label is DRAWN over — to the left of a milestone whose label `labelFlips`.
    const flip = it.kind === "milestone" && labelFlips(g.x, w, lanes);
    const left = it.kind === "milestone" ? (flip ? g.x - DIAMOND - 6 - w : g.x - DIAMOND - 2) : g.x0;
    const right = it.kind === "milestone" ? (flip ? g.x + DIAMOND + 2 : g.x + DIAMOND + 6 + w) : Math.max(g.x1, left + w);
    const sizes = pictures?.(it) ?? [];
    const [bandTop, bandBottom] = LABEL_BAND[it.kind];
    // This item's label and pictures, were it put in lane `i`.
    const footprint = (i: number): { label: Rect; pics: Rect[] } => {
      const y = lanes.y + ((i + 0.5) / laneCount) * lanes.h;
      const label = { x: left, y: y + bandTop, w: right - left, h: bandBottom - bandTop };
      // ⚠ The frame drawn round each thumbnail is 1.5px wider on every side.
      const pics = thumbBoxes(it.kind === "milestone" ? g.x : g.x0, y, sizes, lanes).map((b) => ({ x: b.x - 1.5, y: b.y - 1.5, w: b.w + 3, h: b.h + 3 }));
      return { label, pics };
    };
    const collisions = (i: number): number => {
      const f = footprint(i);
      let n = ends[i] < left - 8 ? 0 : 1;
      for (const p of placedPictures) if (overlaps(f.label, p, 8)) n += 1;
      for (const mine of f.pics) {
        for (const l of placedLabels) if (overlaps(mine, l, 4)) n += 1;
        for (const p of placedPictures) if (overlaps(mine, p, 4)) n += 1;
      }
      return n;
    };
    // Phases fill from the top and milestones from the bottom — phases read as the frame the
    // milestones sit in, and a milestone near the axis has the shortest leader to its date.
    const order = it.kind === "phase" ? [...ends.keys()] : [...ends.keys()].reverse();
    let lane = order[0];
    let best = Infinity;
    for (const i of order) {
      const n = collisions(i);
      if (n === 0) {
        lane = i;
        break;
      }
      if (n < best || (n === best && ends[i] < ends[lane])) {
        best = n;
        lane = i;
      }
    }
    ends[lane] = Math.max(ends[lane], right);
    const placed = footprint(lane);
    placedLabels.push(placed.label);
    placedPictures.push(...placed.pics);
    out.set(it.rowId, (lane + 0.5) / laneCount);
  }
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** `2026-03-13` → `13 Mar 2026`. */
export function mapDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : date;
}

// ---------------------------------------------------------------------------
// The schedule's own logic between shown markers
// ---------------------------------------------------------------------------

export interface LogicLine {
  from: string;
  to: string;
  /** True when the dependency runs through rows the map does not show — drawn dashed (§6.2). */
  through: boolean;
}

/**
 * Which shown markers the schedule links, directly or through rows the map does not show.
 *
 * ⚠ Walks SUCCESSORS from each shown marker and stops at the first shown marker on each path, so a
 * chain M1 → task → task → M2 → M3 draws M1→M2 and M2→M3, never M1→M3 as well — a map of every
 * transitive pair is a hairball, and the chain is what a board reads.
 * ⚠ A direct link wins over a path through hidden rows between the same two markers.
 */
export function logicLines(sheet: Sheet, shown: ReadonlySet<string>, mode: MilestoneMap["logic"]): LogicLine[] {
  if (mode === "none" || shown.size < 2) return [];
  const predCol = sheet.columns.find((c) => c.system === "predecessors");
  if (!predCol) return [];
  const successors = new Map<string, string[]>();
  for (const row of sheet.rows) {
    for (const link of readLinks(row.cells[predCol.id])) {
      const list = successors.get(link.from) ?? [];
      list.push(String(row.id));
      successors.set(link.from, list);
    }
  }
  const out = new Map<string, LogicLine>();
  for (const source of shown) {
    const seen = new Set<string>([source]);
    let frontier = (successors.get(source) ?? []).map((id) => ({ id, depth: 1 }));
    while (frontier.length) {
      const next: { id: string; depth: number }[] = [];
      for (const { id, depth } of frontier) {
        if (seen.has(id)) continue;
        seen.add(id);
        if (shown.has(id)) {
          const key = `${source}\u0000${id}`;
          const through = depth > 1;
          if (mode === "all" || !through) {
            const had = out.get(key);
            if (!had || (had.through && !through)) out.set(key, { from: source, to: id, through });
          }
          continue; // stop at the first shown marker on this path
        }
        if (mode === "all") for (const s of successors.get(id) ?? []) next.push({ id: s, depth: depth + 1 });
      }
      frontier = next;
    }
  }
  return [...out.values()];
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

/** How large a thumbnail is drawn, in page px — about 30 mm by 22 mm at most. */
const THUMB_MAX_W = 32 * PX;
const THUMB_MAX_H = 22 * PX;

export function milestoneMapPage(input: MilestoneMapInput): MilestoneMapLayout {
  const { sheet, derived, map, family } = input;
  const measure = input.measure ?? estimateTextWidth;
  const c = MAP_COLOURS;
  const frame = mapFrame(map);
  const { lanes, axisY } = frame;
  const ops: DrawOp[] = [{ op: "rect", x: 0, y: 0, w: frame.widthPx, h: frame.heightPx, fill: c.background }];
  const text = (x: number, y: number, t: string, size: number, fill: string = c.text, extra: Partial<Extract<DrawOp, { op: "text" }>> = {}) => {
    if (t) ops.push({ op: "text", x, y, text: t, size, family, fill, ...extra });
  };

  const { items, hidden } = mapItems(sheet, derived, map);
  const { from, to } = mapWindow(items, derived);
  const pxPerDay = lanes.w / Math.max(1, to - from + 1);

  // ---- title band ----
  text(MARGIN, MARGIN + 20, fitText(map.name, 22, lanes.w * 0.6, measure, true), 22, c.text, { weight: 700 });
  const dataDate = sheet.schedule.dataDate ?? null;
  const sub = [sheet.name, dataDate ? `Data date ${mapDate(dataDate)}` : "No data date set", input.snapshotName ?? "Dates live from the schedule"].join(" · ");
  text(MARGIN, MARGIN + 38, fitText(sub, 10, lanes.w * 0.75, measure), 10, c.dim);
  tagLayer(ops, 0, "chrome");

  // ---- underlays, BEHIND everything (§6.6) ----
  const mapTsStart = ops.length;
  for (const u of map.underlays) {
    const w = u.scale * lanes.w;
    const h = (w * u.height) / u.width;
    ops.push({ op: "image", x: lanes.x + u.x * lanes.w, y: lanes.y + u.y * lanes.h, w, h, src: u.src, opacity: u.opacity, from: `underlay:${u.id}` });
  }

  // ---- the timescale, along the foot of the lane band ----
  const scale = buildOutputScale({ from, to, pxPerDay, tiers: mapTiers(map, to - from + 1), projectStart: derived?.projectStartDay ?? from });
  const tierH = AXIS_H / 2;
  ops.push({ op: "line", x1: lanes.x, y1: axisY, x2: lanes.x + lanes.w, y2: axisY, stroke: c.axis, strokeWidth: 1.5 });
  scale.tiers.forEach((tier, ti) => {
    const y = axisY + ti * tierH;
    for (const cell of tier.cells) {
      const x = lanes.x + cell.x;
      ops.push({ op: "line", x1: x, y1: y, x2: x, y2: y + tierH, stroke: c.line, strokeWidth: 1 });
      // A faint rule up through the lanes at each upper-tier boundary, so a date reads across.
      if (ti === 0 && x > lanes.x + 1) ops.push({ op: "line", x1: x, y1: lanes.y, x2: x, y2: axisY, stroke: c.line, strokeWidth: 0.75, opacity: 0.6 });
      const size = ti === 0 ? 10 : 9;
      const label = fitText(cell.label, size, cell.width - 6, measure, ti === 0);
      text(x + 3, y + tierH / 2 + 3.5, label, size, ti === 0 ? c.text : c.dim, ti === 0 ? { weight: 600 } : {});
    }
    ops.push({ op: "line", x1: lanes.x, y1: y + tierH, x2: lanes.x + lanes.w, y2: y + tierH, stroke: c.line, strokeWidth: 1 });
  });
  tagLayer(ops, mapTsStart, "timescale");

  // ---- where every marker goes ----
  const nameSize = 11;
  const dateSize = 9;
  const labelWidth = (it: MapItem) => Math.max(measure(it.name, nameSize, true), measure(dateLabel(it), dateSize));
  // §6.6 — each shown row's pictures and their drawn sizes, known BEFORE the layout, so the layout
  // can keep them off the labels (`autoFractions`) and the drawing below places the same boxes.
  const shown = new Set(items.map((it) => it.rowId));
  const perRow = new Map<string, Media[]>();
  let mediaOffMap = 0;
  if (map.showMedia) {
    for (const item of sheet.media ?? []) {
      if (!shown.has(item.rowId)) {
        mediaOffMap += 1;
        continue;
      }
      perRow.set(item.rowId, [...(perRow.get(item.rowId) ?? []), item]);
    }
  }
  const thumbSizes = new Map(
    [...perRow].map(([rowId, list]) => [
      rowId,
      list.map((item) => {
        const k = Math.min(THUMB_MAX_W / item.width, THUMB_MAX_H / item.height);
        return { w: item.width * k, h: item.height * k };
      }),
    ]),
  );
  const auto = autoFractions(items, lanes, from, pxPerDay, labelWidth, (it) => thumbSizes.get(it.rowId));
  const markers: MapMarker[] = items.map((it) => {
    const saved = map.markers[it.rowId];
    const fraction = input.preview?.rowId === it.rowId ? clampLaneY(input.preview.y) : saved ? saved.y : (auto.get(it.rowId) ?? 0.5);
    const g = markerGeometry(it, fraction, lanes, from, pxPerDay);
    return { rowId: it.rowId, kind: it.kind, name: it.name, start: it.start, finish: it.finish, critical: it.critical, ...g, fraction, auto: !saved };
  });
  const byRow = new Map(markers.map((m) => [m.rowId, m]));

  // ---- date leaders: each milestone's thin line down to its day on the axis ----
  const mapBarsStart = ops.length;
  for (const m of markers) {
    if (m.kind !== "milestone") continue;
    ops.push({ op: "line", x1: m.x, y1: m.y + DIAMOND, x2: m.x, y2: axisY, stroke: c.axis, strokeWidth: 0.75, opacity: 0.7, from: `marker:${m.rowId}` });
  }
  tagLayer(ops, mapBarsStart, "bars");

  // ---- connectors: the schedule's logic, then the ones a person drew ----
  const mapLinksStart = ops.length;
  const shownIds = new Set(markers.map((m) => m.rowId));
  for (const l of logicLines(sheet, shownIds, map.logic)) {
    const a = byRow.get(l.from)!;
    const b = byRow.get(l.to)!;
    const critical = a.critical && b.critical && !l.through;
    ops.push({
      op: "polyline",
      points: connectorPoints(a, b, map.connectorRouting),
      stroke: critical ? c.critical : c.logic,
      strokeWidth: critical ? 1.6 : 1,
      arrow: true,
      ...(l.through ? { dash: [5, 4] } : {}),
      from: `logic:${l.from}:${l.to}`,
    });
  }
  let connectorsOffMap = 0;
  for (const k of map.connectors) {
    const a = byRow.get(k.from);
    const b = byRow.get(k.to);
    if (!a || !b) {
      connectorsOffMap += 1;
      continue;
    }
    const pts = connectorPoints(a, b, map.connectorRouting);
    ops.push({ op: "polyline", points: pts, stroke: c.connector, strokeWidth: 2, arrow: true, from: `connector:${k.id}` });
    if (k.label) {
      const mx = (pts[0][0] + pts[pts.length - 1][0]) / 2;
      const my = (pts[0][1] + pts[pts.length - 1][1]) / 2;
      text(mx + 4, my - 4, fitText(k.label, 9, 180, measure), 9, c.connector, { from: `connector:${k.id}` });
    }
  }
  tagLayer(ops, mapLinksStart, "links");

  // ---- the markers themselves ----
  const mapMarkersStart = ops.length;
  let phaseIndex = 0;
  for (const m of markers) {
    const it = items.find((i) => i.rowId === m.rowId)!;
    const from = `marker:${m.rowId}`;
    if (input.selectedRowId === m.rowId) {
      const pad = 6;
      ops.push({ op: "rect", x: m.x0 - DIAMOND - pad, y: m.y - DIAMOND - pad, w: m.x1 - m.x0 + (DIAMOND + pad) * 2, h: (DIAMOND + pad) * 2, stroke: c.connector, strokeWidth: 1.5, radius: 4, opacity: 0.9, from });
    }
    if (m.kind === "milestone") {
      ops.push({
        op: "polygon",
        points: [
          [m.x, m.y - DIAMOND],
          [m.x + DIAMOND, m.y],
          [m.x, m.y + DIAMOND],
          [m.x - DIAMOND, m.y],
        ],
        fill: m.critical ? c.critical : c.milestone,
        from,
      });
      // ⚠ A label that would run off the right of the page is set to the LEFT of its diamond —
      //   seen in the first printed map, where the programme's last milestone ran to the sheet edge.
      const flip = labelFlips(m.x, labelWidth(it), lanes);
      const lx = flip ? m.x - DIAMOND - 5 : m.x + DIAMOND + 5;
      const anchor = flip ? { anchor: "end" as const } : {};
      text(lx, m.y - 1, m.name, nameSize, c.text, { weight: 600, from, ...anchor });
      text(lx, m.y + 11, dateLabel(it), dateSize, c.dim, { from, ...anchor });
    } else {
      const colour = c.phases[phaseIndex++ % c.phases.length];
      ops.push({ op: "rect", x: m.x0, y: m.y - 6, w: m.x1 - m.x0, h: 12, fill: colour, opacity: 0.85, radius: 3, from });
      text(m.x0, m.y - 10, m.name, nameSize, c.text, { weight: 600, from });
      text(m.x0, m.y + 18, dateLabel(it), dateSize, c.dim, { from });
    }
  }

  // ---- §6.6 media: thumbnails anchored to their ROW's marker ----
  const media: MapMediaBox[] = [];
  for (const [rowId, list] of perRow) {
    const m = byRow.get(rowId)!;
    // ⚠ `thumbBoxes` — the SAME placement the auto layout kept clear of labels.
    const boxes = thumbBoxes(m.kind === "milestone" ? m.x : m.x0, m.y, thumbSizes.get(rowId)!, lanes);
    for (const [i, item] of list.entries()) {
      const { x, y, w, h } = boxes[i];
      ops.push({ op: "rect", x: x - 1.5, y: y - 1.5, w: w + 3, h: h + 3, fill: "#ffffff", stroke: c.line, strokeWidth: 1, from: `media:${item.id}` });
      ops.push({ op: "image", x, y, w, h, src: item.thumb || item.src, from: `media:${item.id}` });
      media.push({ id: item.id, rowId, x, y, w, h });
    }
  }
  tagLayer(ops, mapMarkersStart, "bars");

  // ---- §12.9 annotations, LAST, over everything — the reason they exist is to be read ----
  const ctx: AnchorContext = {
    contentX: lanes.x,
    contentY: lanes.y,
    contentWidth: lanes.w,
    contentHeight: lanes.h,
    bodyY: lanes.y,
    bodyH: lanes.h,
    mmToPx: PX,
    measure,
    xOfDay: (day) => (day < from || day > to ? null : xOfMapDay(lanes, from, pxPerDay, day)),
    rowAt: (rowId) => {
      const m = byRow.get(rowId);
      return m ? { x: m.x, y: m.y } : null;
    },
    pageIndex: 1,
    splitX: lanes.x,
    titleHeightPx: TITLE_H,
    legendHeightPx: 0,
  };
  const mapAnnStart = ops.length;
  ops.push(...annotationLayer(map.annotations, ctx, family, MAP_DPI));
  tagLayer(ops, mapAnnStart, "annotations");

  // ---- the foot: what was left off, said rather than silent (invariant 8) ----
  const mapFootStart = ops.length;
  const notes: string[] = [];
  if (!derived) notes.push("This sheet has no schedule, so there are no milestones to place.");
  else if (items.length === 0) notes.push("No milestones or phases to show.");
  if (hidden) notes.push(`${hidden} hidden on this map`);
  if (mediaOffMap) notes.push(`${mediaOffMap} media item${mediaOffMap === 1 ? "" : "s"} on rows this map does not show`);
  if (connectorsOffMap) notes.push(`${connectorsOffMap} connector${connectorsOffMap === 1 ? "" : "s"} to a marker not shown`);
  const footY = frame.heightPx - MARGIN - 4;
  text(MARGIN, footY, fitText(["Positions across the page are the schedule's dates; up and down is this map's layout.", ...notes].join(" · "), 8, lanes.w, measure), 8, c.dim);
  tagLayer(ops, mapFootStart, "chrome");

  const page: PlottedPage = { index: 1, total: 1, widthPx: frame.widthPx, heightPx: frame.heightPx, widthMm: frame.widthMm, heightMm: frame.heightMm, bleedPx: 0, ops };
  return { page, lanes, from, to, pxPerDay, markers, media, omitted: { hidden, mediaOffMap, connectorsOffMap } };
}

function dateLabel(it: MapItem): string {
  return it.kind === "milestone" || it.start === it.finish ? mapDate(it.start) : `${mapDate(it.start)} – ${mapDate(it.finish)}`;
}

/**
 * A connector's line: out of the source's right end, into the target's left end, stopped short of
 * the target's diamond so the arrowhead is not buried in it.
 */
function connectorPoints(
  a: MapMarker,
  b: MapMarker,
  routing: "straight" | "elbow" = "straight",
): [number, number][] {
  const sx = a.kind === "milestone" ? a.x + DIAMOND : a.x1;
  const tx = b.kind === "milestone" ? b.x - DIAMOND - 2 : b.x0 - 2;
  if (routing === "elbow") {
    const midX = Math.round((sx + tx) / 2);
    return [
      [sx, a.y],
      [midX, a.y],
      [midX, b.y],
      [tx, b.y],
    ];
  }
  return [
    [sx, a.y],
    [tx, b.y],
  ];
}
