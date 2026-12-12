/**
 * Where every bar's labels END — the Gantt's label-edge pass, split by what moves it.
 *
 * The timescale runs on far enough to hold the last bars' labels (`viewport.ts`'s `drawnWindow`),
 * so the Gantt needs the right-most pixel of every unbounded label on the programme — not just the
 * visible rows: the label that decides the timeline's end usually belongs to a bar off screen.
 * Until 2026-10-06 the whole pass ran on every zoom frame, reading and formatting each label's
 * text again (~23 ms a wheel-zoom frame at 10,000 rows). Two halves now:
 *
 *   - `labelledBars` — per CHANGE of the sheet, schedule, rows or slots: each bar's indices and the
 *     text of its four slots. Nothing here depends on the zoom.
 *   - `labelRightEdges` — per ZOOM: each bar's box at this zoom, its labels placed by the one
 *     placement rule (`placeBarLabels`), and the unbounded ones measured.
 *
 * ⚠ The SAME placement function, value reader and §3.5 rule label as the draw, and the same font
 * (the caller's `measure`): a second idea of where a label goes would size the timeline for a label
 * that is drawn somewhere else. `labelEdges.test.ts` holds the split to the single pass it
 * replaced, edge for edge, on the 10,000-row programme and the worked example.
 */

import type { Instant } from "../../model/dates";
import type { BarLabels } from "../../model/view";
import type { Sheet } from "../../model";
import type { ValueReader } from "../../model/formatting";
import { barRect, type Timescale } from "./timescale";
import { barLabelTexts, placeBarLabels, type BarLabelTexts } from "./barLabels";

export interface LabelledBar {
  /** Whose bar — so a fit can ask for the labels of the rows it fits and no others (`labelReaches`). */
  rowId: string;
  startDay: number;
  finishDay: number;
  startAt?: Instant;
  finishAt?: Instant;
  texts: BarLabelTexts;
}

interface TaskSpanLike {
  startDay: number;
  finishDay: number;
  startAt?: Instant;
  finishAt?: Instant;
}

export interface LabelledBarsInput {
  sheet: Sheet;
  rows: readonly { row: { id: string } }[];
  derived: { tasks: ReadonlyMap<string, TaskSpanLike> };
  slots: BarLabels;
  read: ValueReader;
  /** §3.5's `barLabel` for a row, when a rule or an override sets one. */
  ruleLabelOf: (rowId: string) => string | undefined;
}

/** Every scheduled row's bar and label texts, in row order. Once per change — not per zoom. */
export function labelledBars({ sheet, rows, derived, slots, read, ruleLabelOf }: LabelledBarsInput): LabelledBar[] {
  const out: LabelledBar[] = [];
  for (const a of rows) {
    const r = derived.tasks.get(a.row.id);
    if (!r) continue;
    const ruleLabel = ruleLabelOf(a.row.id);
    out.push({
      rowId: a.row.id,
      startDay: r.startDay,
      finishDay: r.finishDay,
      ...(r.startAt ? { startAt: r.startAt } : {}),
      ...(r.finishAt ? { finishAt: r.finishAt } : {}),
      texts: barLabelTexts({ sheet, rowId: a.row.id, slots, read, ...(ruleLabel !== undefined ? { ruleLabel } : {}) }),
    });
  }
  return out;
}

/**
 * Canvas x (0 = `ts.from`) of the right-most pixel of each unbounded label, at `ts`'s zoom.
 *
 * ⚠ A bounded label is clipped to its room by `fillText`; only the unbounded ones (right, above)
 * can reach past the programme, so only those are measured.
 */
export function labelRightEdges(bars: readonly LabelledBar[], ts: Timescale, measure: (text: string) => number): number[] {
  const edges: number[] = [];
  for (const b of bars) pushLabelEnds(edges, b, ts, measure);
  return edges;
}

/** The right-most pixel of each of one bar's unbounded labels at `ts`, appended to `out`. */
function pushLabelEnds(out: number[], b: LabelledBar, ts: Timescale, measure: (text: string) => number): void {
  const { x, width } = barRect(ts, b.startDay, b.finishDay, b.startAt, b.finishAt);
  for (const label of placeBarLabels(b.texts, { x, width, top: 0, height: 0 })) {
    if (label.maxWidth !== null) continue;
    const w = measure(label.text);
    out.push(label.align === "center" ? label.x + w / 2 : label.align === "right" ? label.x : label.x + w);
  }
}

/**
 * Where a label ENDS, at ANY zoom: `(day - from) * pxPerDay + px` is its right-most pixel on a
 * timescale starting at day index `from`. A label is a fixed number of pixels hung off a point that
 * moves with the zoom (a bar's end, a bar's middle), so its end is exactly that line.
 */
export interface LabelReach {
  /** The day index (fractional for a sub-day bar) the label's pixels are measured from. */
  day: number;
  /** How far, in pixels, the label's end lies past that day. */
  px: number;
}

/** The two zooms `labelReaches` places the labels at — high enough that no bar is clamped to 1px. */
const REACH_ZOOMS = [120, 240] as const;

/**
 * Each unbounded label of the rows in `rowIds` (every row when `null`), as a `LabelReach` — what a
 * FIT needs to keep the labels of what it fits on screen (fixed 2026-10-07: a summary's right-hand
 * label was cut off after *Zoom to selection*). `viewport.fitView` solves for the zoom with them.
 *
 * ⚠⚠ **Read off the ONE placement, not a second copy of it.** The labels are placed by
 * `placeBarLabels` at two zooms and the line through the two ends is the reach — so a change to
 * where a label goes moves the fit with it, and nothing here knows a slot's geometry.
 */
export function labelReaches(
  bars: readonly LabelledBar[],
  rowIds: ReadonlySet<string> | null,
  measure: (text: string) => number,
): LabelReach[] {
  const [lo, hi] = REACH_ZOOMS;
  // ⚠ Only `from` and `pxPerDay` place a bar (`barRect`), so a scale with no ticks is a whole one here.
  const at = (pxPerDay: number) => ({ from: 0, pxPerDay }) as Timescale;
  const out: LabelReach[] = [];
  const a: number[] = [];
  const b: number[] = [];
  for (const bar of bars) {
    if (rowIds && !rowIds.has(bar.rowId)) continue;
    a.length = 0;
    b.length = 0;
    pushLabelEnds(a, bar, at(lo), measure);
    pushLabelEnds(b, bar, at(hi), measure);
    for (let i = 0; i < a.length; i++) {
      const day = (b[i]! - a[i]!) / (hi - lo);
      out.push({ day, px: a[i]! - day * lo });
    }
  }
  return out;
}
