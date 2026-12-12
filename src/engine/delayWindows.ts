/**
 * §5.6's **windows analysis**, window by window — how the finish moved between
 * each baseline and the next, and which driving rows it is charged to.
 *
 * `windows.ts` answers "what moved between these two baselines", row by row,
 * and says plainly that it reports movement and not causation. This module is
 * the half §5.6's "attribute the movement to rows" asks for, as the clause
 * under §5.6 defines it: the contemporaneous measure, not a forensic finding.
 *
 * ## The method
 *
 * 1. **Windows.** Whole-sheet baselines in the order they were TAKEN, each one
 *    and the next bounding a window. ⚠ Partial baselines are left out and named:
 *    the latest date in a selection is not the project's finish, and a window
 *    bounded by one would report a "movement" that is only a change of subject.
 * 2. **The finish.** The latest finish of any non-summary row in each baseline,
 *    or one milestone's finish when the caller names it. Movement is counted in
 *    WORKING days on the project calendar — what a programme is argued in —
 *    with calendar days alongside.
 * 3. **The driving rows** as the window CLOSED, traced backwards from the
 *    finish row on the closing baseline's frozen dates, through the sheet's
 *    links, following any link whose dates leave no working-day gap — the same
 *    arithmetic the forward pass uses to place a successor. ⚠ The closing
 *    baseline, not the opening one: a near-critical row that slipped past its
 *    float is ON the closing path and absent from the opening one, and it is
 *    the row the window's delay belongs to.
 * 4. **Charges.** Walking the path from its start, each row is charged the
 *    movement of the date it hands on (finish for FS/FF, start for SS/SF) less
 *    what the row before it handed on. The charges TELESCOPE to the finish row's
 *    movement, so they add up to the window's movement whenever the same row
 *    held the finish at both ends. A row that moved only because its driver
 *    moved is charged nothing; a row that slipped inside its float is not on
 *    the path and is charged nothing.
 *
 * ## ⚠⚠ What a baseline does not hold
 *
 * §5.1 freezes DATES — start, finish, duration, cost. Not logic, not float. So
 * the path is traced through the links AS THEY STAND NOW, and a link changed
 * since a baseline was taken changes that window's answer. Storing float or
 * logic in a baseline would fix that going forward, and is a model change this
 * module deliberately does not make; the caveat travels in the result.
 *
 * ⚠ Summary rows are skipped as both finish and path: the engine ignores logic
 * on and to a summary (`schedule.ts` strips it), so a path through one would be
 * a path the engine never scheduled.
 */

import { toDayIndex, fromDayIndex, type DayIndex } from "../model/dates";
import { isMilestone } from "../model/duration";
import type { Baseline, BaselineRow } from "../model/baseline";
import type { RelationshipType, Sheet } from "../model";
import { calendarsFor, sheetToScheduleInput } from "./bridge";
import type { Link, TaskInput } from "./schedule/types";
import { compileCalendars, DEFAULT_CALENDAR, type CalendarDef, type WorkingCalendar } from "./calendar/calendar";

/** The parts of the schedule input a windows analysis reads. `bridge.sheetToScheduleInput` supplies them. */
export interface WindowLogic {
  tasks: readonly Pick<TaskInput, "id" | "parentId" | "predecessors" | "calendarId" | "durationDays">[];
  calendars: readonly CalendarDef[];
  projectCalendarId: string;
}

export interface WindowBound {
  baselineId: string;
  name: string;
  /** The capture instant's date. */
  takenOn: string;
}

export interface WindowPathRow {
  rowId: string;
  name: string;
  /** Dates as the window closed. */
  start: string;
  finish: string;
  /** How the previous row on the path drives this one. `null` on the first. */
  via: RelationshipType | null;
  /**
   * Other rows driving this one with no gap, which the path did not follow.
   * ⚠ Named because a single path through concurrent drivers is a choice, and
   * the reader is owed the rows it passed over.
   */
  concurrent: string[];
  /** Not in the opening baseline — new in this window. */
  added: boolean;
  /** Working days charged to this row. `null` on an added row: those are charged as a group. */
  chargedDays: number | null;
}

export interface WindowCharge {
  kind: "row" | "addedScope";
  rowIds: string[];
  names: string[];
  /** Working days. Positive is delay; negative is time recovered or float used. */
  days: number;
}

export interface DelayWindow {
  from: WindowBound;
  to: WindowBound;
  /** The finish as each baseline stood, and the row holding it. */
  finishBefore: { rowId: string; name: string; date: string } | null;
  finishAfter: { rowId: string; name: string; date: string } | null;
  /** Working days on the project calendar. Positive is later. */
  movementWorkingDays: number;
  movementCalendarDays: number;
  /** First row to the finish row, as the window closed. */
  drivingPath: WindowPathRow[];
  /** Non-zero charges, largest delay first. */
  charges: WindowCharge[];
  /**
   * Movement minus the charges. Zero when the same row held the finish at both
   * ends; otherwise the time the closing path had in hand (or lost) relative
   * to the row that held the finish when the window opened. ⚠ Reported, never
   * spread across rows.
   */
  unchargedDays: number;
  blocked?: string;
}

export interface DelayWindowsReport {
  windows: DelayWindow[];
  /** What the finish is: the project's, or one milestone's. */
  measuredTo: { rowId: string; name: string } | null;
  /** Baselines left out, and why. */
  skipped: { baselineId: string; name: string; reason: string }[];
  /** The sum of every window's movement — the first baseline to the last. */
  totalMovementWorkingDays: number;
  caveat: string;
  blocked?: string;
}

const CAVEAT =
  "A baseline keeps dates, not logic, so the driving rows are traced through the links as they stand now; a link changed since a baseline was taken changes that window. This measures how the finish moved and which driving rows it moved through. It does not settle cause, concurrency or entitlement.";

type Dates = { start: DayIndex; finish: DayIndex };

const day = (s: string): DayIndex => toDayIndex(s.slice(0, 10));
const datesOf = (r: BaselineRow): Dates => ({ start: day(r.start), finish: day(r.finish) });

/** The date a link out of `pred` reads. */
const anchorOut = (type: RelationshipType | null, d: Dates): DayIndex =>
  type === "SS" || type === "SF" ? d.start : d.finish;
/** The date a link into a row controls. The path's first row is placed by its start. */
const anchorIn = (type: RelationshipType | null, d: Dates): DayIndex =>
  type === "FF" || type === "SF" ? d.finish : d.start;

/** Working days from `a` to `b`, signed — the engine's `between`. */
function between(cal: WorkingCalendar, a: DayIndex, b: DayIndex): number {
  const x = cal.snapForward(a);
  const y = cal.snapForward(b);
  if (y >= x) return cal.countWorkingDays(x, y) - 1;
  return -(cal.countWorkingDays(y, x) - 1);
}

/**
 * Working days of slack a link leaves on the successor, from frozen dates.
 *
 * ⚠ The forward pass's own arithmetic (`schedule.ts`, the day axis): FS reads
 * `1 + lag` working days after the predecessor's finish, SS `lag` after its
 * start, FF and SF bound the successor's FINISH. Zero means the link drives.
 * A negative gap — the successor earlier than the link allows, as actuals
 * permit — is a link that did NOT drive.
 */
function linkGap(link: Link, pred: Dates, succ: Dates, cal: WorkingCalendar): number {
  const shift = (at: DayIndex, n: number) =>
    link.lagElapsed ? at + n : n >= 0 ? cal.addWorkingDays(at, n) : cal.subWorkingDays(at, -n);
  switch (link.type) {
    case "FS":
      return between(cal, shift(pred.finish, 1 + link.lagDays), succ.start);
    case "SS":
      return between(cal, shift(pred.start, link.lagDays), succ.start);
    case "FF":
      return between(cal, cal.snapBackward(shift(pred.finish, link.lagDays)), cal.snapBackward(succ.finish));
    case "SF":
      return between(cal, cal.snapBackward(shift(pred.start, link.lagDays)), cal.snapBackward(succ.finish));
  }
}

/**
 * The windows, the finish movement in each and the driving rows it is charged to.
 *
 * ⚠ Ordering is by `takenAt`, ties kept in the sheet's order. `windows.ts`
 * refuses to infer direction from capture dates for a PAIR the caller chose;
 * a SERIES has no caller ordering to honour unless one is given, and
 * `baselineIds` is that override.
 */
export function delayWindows(
  baselines: readonly Baseline[],
  logic: WindowLogic,
  nameOf: (rowId: string) => string,
  options: { milestoneRowId?: string | null; baselineIds?: readonly string[] | null } = {},
): DelayWindowsReport {
  const skipped: DelayWindowsReport["skipped"] = [];
  const milestoneRowId = options.milestoneRowId || null;
  const measuredTo = milestoneRowId ? { rowId: milestoneRowId, name: nameOf(milestoneRowId) } : null;
  const empty = (blocked: string): DelayWindowsReport => ({
    windows: [],
    measuredTo,
    skipped,
    totalMovementWorkingDays: 0,
    caveat: CAVEAT,
    blocked,
  });

  let series: Baseline[];
  if (options.baselineIds?.length) {
    series = [];
    for (const id of options.baselineIds) {
      const b = baselines.find((x) => x.id === id);
      if (!b) return empty(`No baseline with id ${id}.`);
      series.push(b);
    }
  } else {
    series = baselines
      .map((b, i) => ({ b, i }))
      .sort((x, y) => x.b.takenAt.localeCompare(y.b.takenAt) || x.i - y.i)
      .map((x) => x.b);
  }
  series = series.filter((b) => {
    if (!b.partial) return true;
    skipped.push({
      baselineId: b.id,
      name: b.name,
      reason: "Covers a selection, not the whole schedule, so its latest date is not the project's finish.",
    });
    return false;
  });
  if (series.length < 2) {
    return empty(
      `A window needs two whole-schedule baselines, one at each end; there ${series.length === 1 ? "is 1" : `are ${series.length}`}.`,
    );
  }

  // ── the logic, indexed ─────────────────────────────────────────────────
  const order = new Map<string, number>();
  const taskById = new Map<string, WindowLogic["tasks"][number]>();
  const parents = new Set<string>();
  logic.tasks.forEach((t, i) => {
    order.set(t.id, i);
    taskById.set(t.id, t);
    if (t.parentId) parents.add(String(t.parentId));
  });
  const isSummary = (id: string) => parents.has(id);
  const rank = (id: string) => order.get(id) ?? Number.MAX_SAFE_INTEGER;

  // ── one compiled calendar window covering every date in the series ─────
  let lo = Infinity;
  let hi = -Infinity;
  for (const b of series) {
    for (const r of Object.values(b.rows)) {
      const d = datesOf(r);
      lo = Math.min(lo, d.start, d.finish);
      hi = Math.max(hi, d.start, d.finish);
    }
  }
  if (!Number.isFinite(lo)) return empty("The baselines hold no rows.");
  let maxLag = 0;
  for (const t of logic.tasks) for (const l of t.predecessors ?? []) maxLag = Math.max(maxLag, Math.abs(l.lagDays));
  const pad = 400 + maxLag * 3;
  const defs = logic.calendars.length ? [...logic.calendars] : [DEFAULT_CALENDAR];
  const compiled = compileCalendars(defs, lo - pad, hi + pad);
  const projectCal = compiled.get(logic.projectCalendarId) ?? compiled.get(defs[0].id)!;
  const calOf = (id: string) => {
    const c = taskById.get(id)?.calendarId;
    return (c && compiled.get(c)) || projectCal;
  };

  // ── the finish row of one baseline ─────────────────────────────────────
  /**
   * Whether `id` holds the finish over `best`. ⚠ On a tie: the row the engine
   * knows, then a milestone, then the later row in the sheet — the finish
   * milestone that closes most programmes.
   */
  const laterFinish = (b: Baseline, id: string, best: string): boolean => {
    const f = day(b.rows[id].finish) - day(b.rows[best].finish);
    if (f !== 0) return f > 0;
    const key = (x: string) => [
      taskById.has(x) ? 1 : 0,
      taskById.has(x) && isMilestone(taskById.get(x)!.durationDays) ? 1 : 0,
      taskById.has(x) ? rank(x) : -1,
    ];
    const [a1, a2, a3] = key(id);
    const [b1, b2, b3] = key(best);
    return a1 !== b1 ? a1 > b1 : a2 !== b2 ? a2 > b2 : a3 > b3;
  };
  const finishRowOf = (b: Baseline): string | null => {
    if (milestoneRowId) return b.rows[milestoneRowId] ? milestoneRowId : null;
    let best: string | null = null;
    for (const id of Object.keys(b.rows)) {
      if (isSummary(id)) continue;
      if (best === null || laterFinish(b, id, best)) best = id;
    }
    return best;
  };

  const windows: DelayWindow[] = [];
  for (let w = 0; w + 1 < series.length; w++) {
    const A = series[w];
    const B = series[w + 1];
    const bound = (b: Baseline): WindowBound => ({ baselineId: b.id, name: b.name, takenOn: b.takenAt.slice(0, 10) });
    const base: DelayWindow = {
      from: bound(A),
      to: bound(B),
      finishBefore: null,
      finishAfter: null,
      movementWorkingDays: 0,
      movementCalendarDays: 0,
      drivingPath: [],
      charges: [],
      unchargedDays: 0,
    };

    const fA = finishRowOf(A);
    const fB = finishRowOf(B);
    if (!fA || !fB) {
      const missing = !fA ? A : B;
      windows.push({
        ...base,
        blocked: milestoneRowId
          ? `${nameOf(milestoneRowId)} is not in ${missing.name}.`
          : `${missing.name} holds no row to take the finish from.`,
      });
      continue;
    }
    const finishA = datesOf(A.rows[fA]).finish;
    const finishB = datesOf(B.rows[fB]).finish;
    const movement = between(projectCal, finishA, finishB);

    // ── trace the driving rows backwards on B's dates ──────────────────
    /** Δ in working days of one of a row's dates, or null when A does not hold the row. */
    const delta = (id: string, pick: (d: Dates) => DayIndex): number | null => {
      const a = A.rows[id];
      const b = B.rows[id];
      if (!a || !b) return null;
      return between(projectCal, pick(datesOf(a)), pick(datesOf(b)));
    };

    const back: { id: string; via: RelationshipType | null; concurrent: string[] }[] = [];
    const seen = new Set<string>();
    let current: string | null = fB;
    while (current && !seen.has(current)) {
      seen.add(current);
      const succ = datesOf(B.rows[current]);
      const cal = calOf(current);
      const driving: { link: Link; d: number | null }[] = [];
      for (const link of taskById.get(current)?.predecessors ?? []) {
        const p = B.rows[link.from];
        if (!p || isSummary(link.from) || seen.has(link.from)) continue;
        let gap: number;
        try {
          gap = linkGap(link, datesOf(p), succ, cal);
        } catch {
          continue; // a lag that runs off the compiled calendar drives nothing we can see
        }
        if (gap === 0) driving.push({ link, d: delta(link.from, (x) => anchorOut(link.type, x)) });
      }
      /**
       * ⚠ Through concurrent drivers, follow the one that moved LEAST in this
       * window, then the earlier row in the sheet; the others are named in
       * `concurrent`, not dropped. The least-moved driver is the one that held
       * the date anyway — the others spent float to catch up with it. Following
       * the most-moved instead charges it its whole slip and hands the row
       * after it a negative charge for float nobody used on the finish.
       */
      driving.sort(
        (x, y) => (x.d ?? Infinity) - (y.d ?? Infinity) || rank(x.link.from) - rank(y.link.from),
      );
      const next = driving[0];
      // `via` is the link INTO this row — the one from the driver followed next.
      back.push({
        id: current,
        via: next ? next.link.type : null,
        concurrent: driving.slice(1).map((x) => nameOf(x.link.from)),
      });
      current = next ? next.link.from : null;
    }

    // `back` is finish-first, and each entry's `via` is the link INTO it.
    const hops = back.reverse();

    // ── charge along the path, start to finish ─────────────────────────
    const path: WindowPathRow[] = [];
    const charges: WindowCharge[] = [];
    let lastOut = 0;
    let pending: WindowPathRow[] = [];
    for (let i = 0; i < hops.length; i++) {
      const h = hops[i];
      const outType = i + 1 < hops.length ? hops[i + 1].via : null;
      const dB = B.rows[h.id];
      const row: WindowPathRow = {
        rowId: h.id,
        name: nameOf(h.id),
        start: dB.start.slice(0, 10),
        finish: dB.finish.slice(0, 10),
        via: h.via,
        concurrent: h.concurrent,
        added: !A.rows[h.id],
        chargedDays: null,
      };
      path.push(row);
      if (row.added) {
        pending.push(row);
        continue;
      }
      const out = delta(h.id, (d) => anchorOut(outType, d))!;
      if (pending.length) {
        // ⚠ An added row has no earlier date, so it cannot be charged alone. What
        // it did is visible in where it put the next known row: the movement of
        // that row's controlling date beyond the last known hand-on.
        const into = delta(h.id, (d) => anchorIn(h.via, d))!;
        charges.push({
          kind: "addedScope",
          rowIds: pending.map((p) => p.rowId),
          names: pending.map((p) => p.name),
          days: into - lastOut,
        });
        row.chargedDays = out - into;
        pending = [];
      } else {
        row.chargedDays = out - lastOut;
      }
      if (row.chargedDays !== 0) {
        charges.push({ kind: "row", rowIds: [row.rowId], names: [row.name], days: row.chargedDays });
      }
      lastOut = out;
    }
    if (pending.length) {
      // The finish row itself is new: what is left of the movement is its.
      charges.push({
        kind: "addedScope",
        rowIds: pending.map((p) => p.rowId),
        names: pending.map((p) => p.name),
        days: movement - lastOut,
      });
    }

    const nonZero = charges
      .map((c, i) => ({ c, i }))
      .filter((x) => x.c.days !== 0)
      .sort((x, y) => y.c.days - x.c.days || x.i - y.i)
      .map((x) => x.c);
    const charged = nonZero.reduce((s, c) => s + c.days, 0);

    windows.push({
      ...base,
      finishBefore: { rowId: fA, name: nameOf(fA), date: fromDayIndex(finishA) },
      finishAfter: { rowId: fB, name: nameOf(fB), date: fromDayIndex(finishB) },
      movementWorkingDays: movement,
      movementCalendarDays: finishB - finishA,
      drivingPath: path,
      charges: nonZero,
      unchargedDays: movement - charged,
    });
  }

  return {
    windows,
    measuredTo,
    skipped,
    totalMovementWorkingDays: windows.reduce((s, w) => s + (w.blocked ? 0 : w.movementWorkingDays), 0),
    caveat: CAVEAT,
  };
}

/**
 * The same analysis over a sheet — its baselines, its links, its calendars.
 *
 * ⚠ ONE seam for the conductor action and the panel, so the two cannot read a
 * different calendar or a different set of links: `calendarsFor` puts the
 * project calendar first, which `sheetToScheduleInput` takes as the project's,
 * exactly as the engine does.
 */
export function delayWindowsForSheet(
  sheet: Sheet,
  nameOf: (rowId: string) => string,
  options: { milestoneRowId?: string | null; baselineIds?: readonly string[] | null } = {},
): DelayWindowsReport {
  const input = sheetToScheduleInput(sheet, calendarsFor(sheet));
  return delayWindows(sheet.baselines, input, nameOf, options);
}
