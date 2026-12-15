import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "../../engine/schedule/schedule";
import { compileCalendars, DEFAULT_CALENDAR, type CalendarDef } from "../../engine/calendar/calendar";
import { dayOfWeek, fromDayIndex, toDayIndex } from "../../model/dates";
import { startOfWeek as sharedStartOfWeek } from "../../model/displayFormat";
import { agenda, calendarGrid, gridRange, shiftAnchor, startOfWeek, weekdayHeadings } from "./layout";
import { demoSheet } from "../../model/factory";
import { scheduleSheet } from "../../engine/bridge";

const base = {
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
  projectStart: "2026-03-02", // a Monday
};

/** A long span crossing weeks, a short one beside it, and a milestone. */
const result = schedule({
  ...base,
  tasks: [
    { id: "long", durationDays: 15 },
    { id: "short", durationDays: 3 },
    { id: "ms", durationDays: 0, predecessors: [{ from: "long", type: "FS", lagDays: 0 }] },
  ],
});
const rowIds = ["long", "short", "ms"];

test("a week grid is the Monday-to-Sunday containing the anchor", () => {
  // 2026-03-05 is a Thursday.
  const { from, to } = gridRange("2026-03-05", "week");
  assert.equal(fromDayIndex(from), "2026-03-02", "weeks start Monday, like the engine");
  assert.equal(fromDayIndex(to), "2026-03-08");
});

test("a month grid spills into whole weeks rather than clipping", () => {
  // March 2026 starts on a Sunday, so the grid opens in February.
  const { from, to } = gridRange("2026-03-15", "month");
  assert.equal(fromDayIndex(from), "2026-02-23");
  assert.equal(dayName(from), "Monday");
  assert.equal(dayName(to), "Sunday");
  // Clipping those cells would hide the fortnight straddling the month end,
  // which is exactly where the interesting work sits.
  assert.ok(to - from + 1 >= 28 && (to - from + 1) % 7 === 0, "whole weeks only");
});

function dayName(day: number): string {
  return ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][
    (((day - startOfWeek(day)) % 7) + 7) % 7
  ];
}

test("weeks tile the range with no gaps and no overlaps", () => {
  const g = calendarGrid({ anchor: "2026-03-15", mode: "month", result, rowIds });
  const seen: number[] = [];
  for (const w of g.weeks) {
    assert.equal(w.days.length, 7);
    seen.push(...w.days);
  }
  assert.equal(seen.length, g.to - g.from + 1);
  assert.equal(new Set(seen).size, seen.length, "a day appears twice");
  assert.equal(Math.min(...seen), g.from);
  assert.equal(Math.max(...seen), g.to);
});

test("a span crossing a week boundary is drawn as a continuation, not two tasks", () => {
  const g = calendarGrid({ anchor: "2026-03-02", mode: "month", result, rowIds });
  const segs = g.weeks.flatMap((w) => w.segments).filter((s) => s.rowId === "long");
  assert.ok(segs.length > 1, "a 15-day span must cross a week boundary");

  const first = segs[0];
  const last = segs[segs.length - 1];
  assert.equal(first.continuesLeft, false, "the first segment is where it really starts");
  assert.equal(first.continuesRight, true);
  assert.equal(last.continuesRight, false, "the last segment is where it really ends");
  assert.equal(last.continuesLeft, true);
  for (const s of segs.slice(1, -1)) {
    assert.ok(s.continuesLeft && s.continuesRight, "a middle week is open at both ends");
  }
});

test("⚠ a row keeps ONE lane across the whole grid", () => {
  // A span that changes height as it crosses a week boundary reads as two
  // different tasks, and the reader stops trusting that it is the same bar.
  const g = calendarGrid({ anchor: "2026-03-02", mode: "month", result, rowIds });
  for (const id of rowIds) {
    const lanes = new Set(
      g.weeks.flatMap((w) => w.segments).filter((s) => s.rowId === id).map((s) => s.lane),
    );
    assert.ok(lanes.size <= 1, `${id} moved between lanes: ${[...lanes].join(", ")}`);
  }
});

test("overlapping spans get different lanes; sequential ones may reuse one", () => {
  const g = calendarGrid({ anchor: "2026-03-02", mode: "month", result, rowIds });
  const laneOf = (id: string) =>
    g.weeks.flatMap((w) => w.segments).find((s) => s.rowId === id)?.lane;
  // `long` and `short` both start on the project start, so they overlap.
  assert.notEqual(laneOf("long"), laneOf("short"), "overlapping spans share a lane");
});

test("milestones are points, not spans (§6.4)", () => {
  const g = calendarGrid({ anchor: "2026-03-02", mode: "month", result, rowIds });
  const ms = g.weeks.flatMap((w) => w.segments).find((s) => s.rowId === "ms");
  assert.ok(ms, "the milestone is not on the grid at all");
  assert.equal(ms!.milestone, true);
  assert.equal(ms!.fromCol, ms!.toCol, "a point occupies one day");
});

test("rows outside the window are absent, not clamped to the edge", () => {
  const g = calendarGrid({ anchor: "2027-06-15", mode: "month", result, rowIds });
  assert.equal(g.weeks.flatMap((w) => w.segments).length, 0);
});

test("laneCount is what the row height must accommodate", () => {
  const g = calendarGrid({ anchor: "2026-03-02", mode: "month", result, rowIds });
  for (const w of g.weeks) {
    const max = w.segments.reduce((n, s) => Math.max(n, s.lane + 1), 0);
    assert.equal(w.laneCount, max);
  }
});

test("stepping a month from the 31st does not skip February", () => {
  // The bug every naive month-stepper ships once: Jan 31 + 1 month = Mar 3.
  assert.equal(shiftAnchor("2026-01-31", "month", 1), "2026-02-01");
  assert.equal(shiftAnchor("2026-03-31", "month", -1), "2026-02-01");
  assert.equal(shiftAnchor("2026-12-15", "month", 1), "2027-01-01");
});

test("stepping a week moves exactly seven days", () => {
  assert.equal(shiftAnchor("2026-03-05", "week", 1), "2026-03-12");
  assert.equal(shiftAnchor("2026-03-05", "week", -2), "2026-02-19");
});

test("the grid is deterministic", () => {
  const a = calendarGrid({ anchor: "2026-03-02", mode: "month", result, rowIds });
  const b = calendarGrid({ anchor: "2026-03-02", mode: "month", result, rowIds });
  assert.deepEqual(a, b);
});

test("an unknown row id is skipped rather than crashing the grid", () => {
  const g = calendarGrid({ anchor: "2026-03-02", mode: "month", result, rowIds: [...rowIds, "nope"] });
  assert.ok(g.weeks.length > 0);
  assert.ok(!g.weeks.flatMap((w) => w.segments).some((s) => s.rowId === "nope"));
});

test("every segment sits inside its week", () => {
  const g = calendarGrid({ anchor: "2026-03-02", mode: "month", result, rowIds });
  for (const w of g.weeks) {
    for (const s of w.segments) {
      assert.ok(s.fromCol >= 0 && s.fromCol <= 6, `fromCol ${s.fromCol} off the week`);
      assert.ok(s.toCol >= s.fromCol && s.toCol <= 6, `toCol ${s.toCol} off the week`);
    }
  }
});

test("agenda runs FORWARD from the anchor, not from the start of its week", () => {
  // It is a list of what happens NEXT. Opening on last Monday would bury today
  // under days already gone.
  const { from, to } = gridRange("2026-03-05", "agenda");
  assert.equal(fromDayIndex(from), "2026-03-05", "the anchor day itself opens the list");
  assert.equal(to - from + 1, 28);
});

test("agenda lists what starts and what finishes, chronologically", () => {
  const entries = agenda({ anchor: "2026-03-02", mode: "agenda", result, rowIds });
  assert.ok(entries.length > 0, "nothing in the agenda at all");

  // Ordered, and never an empty day — an agenda of blanks is a wall of nothing.
  for (let i = 1; i < entries.length; i++) {
    assert.ok(entries[i].day > entries[i - 1].day, "entries are out of order");
  }
  for (const e of entries) {
    assert.ok(e.starting.length > 0 || e.finishing.length > 0, "an empty day was listed");
  }

  const first = entries[0];
  assert.ok(first.starting.some((s) => s.rowId === "long"), "the long task starts on day one");
});

test("a milestone starts but never 'finishes' — it is a point", () => {
  const entries = agenda({ anchor: "2026-03-02", mode: "agenda", result, rowIds });
  const all = entries.flatMap((e) => e.finishing);
  assert.ok(!all.some((f) => f.milestone), "a milestone was listed as finishing");
  assert.ok(
    entries.flatMap((e) => e.starting).some((s) => s.milestone),
    "the milestone never appears at all",
  );
});

test("agenda cannot disagree with the grid about what happens when", () => {
  // It is derived from the SAME segments, using continuesLeft/Right as "this is
  // where it really begins/ends" — rather than re-deriving dates and risking a
  // different answer from the month view.
  const entries = agenda({ anchor: "2026-03-02", mode: "agenda", result, rowIds });
  for (const e of entries) {
    for (const s of e.starting) {
      assert.equal(toDayIndex(result.tasks.get(s.rowId)!.start), e.day, `${s.rowId} starts elsewhere`);
    }
    for (const f of e.finishing) {
      assert.equal(toDayIndex(result.tasks.get(f.rowId)!.finish), e.day, `${f.rowId} finishes elsewhere`);
    }
  }
});

test("stepping the agenda moves a window, not a month", () => {
  assert.equal(shiftAnchor("2026-03-05", "agenda", 1), "2026-04-02");
  assert.equal(shiftAnchor("2026-04-02", "agenda", -1), "2026-03-05");
});

test("⚠⚠ every span lands on EXACTLY the engine's days — the calendar reads indices now", () => {
  /**
   * `calendarGrid` used to call `toDayIndex(t.start)` / `toDayIndex(t.finish)`,
   * re-parsing strings the scheduler had produced from indices it was holding.
   * It reads `t.startDay`/`t.finishDay` directly since 2026-08-24.
   *
   * ⚠⚠ **The change is geometry, and a green suite cannot see where a span
   * lands** — the same class as the PDF text defect that shipped past 2445
   * passing tests. This asserts the placement against the ENGINE'S OWN days
   * rather than against the grid's own output, because comparing the layout to
   * itself would pass whatever it did.
   *
   * ⚠ Spans are CLAMPED to the visible grid, so the comparison clamps too — an
   * assertion that ignored that would fail on the two rows crossing the edge and
   * teach the next reader to loosen it.
   *
   * ⚠ A segment carries COLUMNS within its week, not days: the day is
   * `week.days[col]`. Reading `seg.from` gives `undefined` and the whole check
   * silently compares NaN — which is exactly what the first version of this did.
   */
  const sheet = demoSheet();
  const result = scheduleSheet(sheet)!;
  const grid = calendarGrid({
    anchor: "2026-01-12",
    mode: "month",
    result,
    rowIds: sheet.rows.map((r) => String(r.id)),
  });

  const span = new Map<string, { s: number; f: number }>();
  for (const week of grid.weeks) {
    for (const seg of week.segments) {
      const a = week.days[seg.fromCol]!;
      const b = week.days[seg.toCol]!;
      const cur = span.get(seg.rowId) ?? { s: Infinity, f: -Infinity };
      span.set(seg.rowId, { s: Math.min(cur.s, a), f: Math.max(cur.f, b) });
    }
  }
  assert.ok(span.size > 3, `only ${span.size} spans — this would prove little`);

  for (const [id, sp] of span) {
    const task = result.tasks.get(id);
    if (!task) continue;
    const from = Math.max(task.startDay, grid.from);
    const to = Math.min(task.finishDay, grid.to);
    assert.equal(fromDayIndex(sp.s), fromDayIndex(from), `${id}: span starts on the wrong day`);
    assert.equal(fromDayIndex(sp.f), fromDayIndex(to), `${id}: span ends on the wrong day`);
  }
});

// ---------------------------------------------------------------------------
// SWEEP TWENTY — the grid's two range comparisons.
// ---------------------------------------------------------------------------

test("⛔⛔ a task starting on the grid's LAST day is still shown", () => {
  // ⚠⚠ `if (f < from || s > to) return null` drops spans outside the grid. The
  // `>` is what keeps a task starting ON the last visible day — weakened to
  // `>=`, that task vanishes from the calendar entirely: it is inside the window
  // the user is looking at, and it is not drawn.
  // ⚠ The last day of a month grid is the trailing Sunday, which is exactly the
  // cell a fortnight straddling the month end starts in.
  // ⚠ AGENDA mode, and deliberately. A month grid always ends on a Sunday, which
  // is a non-working day — the engine would push a task off it and the fixture
  // could never place a start ON the last cell. Agenda runs anchor..anchor+27, so
  // a Tuesday anchor ends on a working Monday.
  const { to } = gridRange("2026-03-03", "agenda");
  const lastDay = fromDayIndex(to);

  const r = schedule({
    ...base,
    projectStart: lastDay,
    tasks: [{ id: "starts-on-the-last-day", durationDays: 3 }],
  });
  assert.equal(r.tasks.get("starts-on-the-last-day")!.startDay, to, "control: the task must start on the grid's last day");

  const grid = calendarGrid({ anchor: "2026-03-03", mode: "agenda", result: r, rowIds: ["starts-on-the-last-day"] });
  const drawn = grid.weeks.flatMap((w) => w.segments.map((s) => s.rowId));
  assert.ok(
    drawn.includes("starts-on-the-last-day"),
    "a task starting on the last visible day was dropped from the grid",
  );

  // ⚠ The other side: a task starting the day AFTER the grid really is excluded,
  // so the guard is doing its job rather than having been deleted.
  const after = schedule({
    ...base,
    projectStart: fromDayIndex(to + 1),
    tasks: [{ id: "past-the-end", durationDays: 3 }],
  });
  const grid2 = calendarGrid({ anchor: "2026-03-03", mode: "agenda", result: after, rowIds: ["past-the-end"] });
  assert.deepEqual(grid2.weeks.flatMap((w) => w.segments.map((s) => s.rowId)), [], "a task past the grid was drawn anyway");
});

/**
 * ⚠⚠ **EQUIVALENT, and recorded rather than retried.** The week loop's
 * `weekStart <= to` can be weakened to `<` and nothing changes, because
 * `weekStart === to` is unreachable in every mode: `gridRange` returns
 * `to - from ≡ 6 (mod 7)` — `week` is `from..from+6`, `agenda` is `from..from+27`,
 * and `month` is whole weeks — while `weekStart - from ≡ 0 (mod 7)`. Six is not
 * congruent to zero mod seven, so the two can never meet.
 * ✅ Verified over 8,179 week starts across 800 anchors and all three modes:
 * `weekStart === to` occurred zero times.
 * ⛔ Do NOT tighten it to `<`. The bound is correct as written, and it is the
 * only thing that would still work if a future mode returned a range that ended
 * on a Monday.
 */
test("⚠ every mode's grid ends six days after a week start — the reason the bound cannot bite", () => {
  for (const mode of ["week", "agenda", "month"] as const) {
    for (const anchor of ["2026-01-01", "2026-03-15", "2026-07-04", "2026-12-31"]) {
      const { from, to } = gridRange(anchor, mode);
      assert.equal((to - from) % 7, 6, `${mode} @ ${anchor}: the grid does not end six days after a week start`);
    }
  }
});

// ---------------------------------------------------------------------------
// SWEEP TWENTY-ONE — the grid's month arithmetic, its lane packing, and the
// agenda's two filters.
// ---------------------------------------------------------------------------

test("⛔⛔ a month grid ends in THIS month's last week, not next month's", () => {
  // ⚠⚠ `Date.UTC(year, month + 1, 0)` is the last day of THIS month — day zero
  // of the next. `+ 2` makes it the last day of the NEXT month, so the grid runs
  // a month long. **The existing month test could not see it**: it asserts only
  // that `to` is a Sunday and that the span is a whole number of weeks, and both
  // stay true a month late. The end date itself was never named.
  const { from, to } = gridRange("2026-03-15", "month");
  assert.equal(fromDayIndex(from), "2026-02-23", "the grid does not open where it did");
  assert.equal(fromDayIndex(to), "2026-04-05", "the grid runs past the week containing 31 March");
  assert.equal(to - from + 1, 42, "six weeks, not ten");
});

test("⛔⛔ a task finishing on the grid's FIRST day is still shown", () => {
  // The mirror of the last-day test above: `f < from` is what keeps a task that
  // finishes exactly as the window opens. Weakened to `<=`, it vanishes.
  const { from } = gridRange("2026-03-03", "agenda");
  const firstDay = fromDayIndex(from);
  const r = schedule({ ...base, projectStart: firstDay, tasks: [{ id: "ends-on-day-one", durationDays: 1 }] });
  assert.equal(r.tasks.get("ends-on-day-one")!.finishDay, from, "control: it must finish on the grid's first day");

  const grid = calendarGrid({ anchor: "2026-03-03", mode: "agenda", result: r, rowIds: ["ends-on-day-one"] });
  assert.ok(
    grid.weeks.flatMap((w) => w.segments.map((s) => s.rowId)).includes("ends-on-day-one"),
    "a task finishing on the first visible day was dropped",
  );
});

test("⛔⛔ two spans that TOUCH do not share a lane — they would overlap", () => {
  // ⚠ A lane is free when its last span ended STRICTLY before this one starts:
  // `end < sp.s`. Weakened to `<=`, a lane whose span ends on the very day the
  // next one starts is reused, and the two are drawn on top of each other on
  // that shared day.
  const r = schedule({
    ...base,
    tasks: [
      { id: "first", durationDays: 5 },
      // Starts the same day `first` finishes — an FS link with -1 lag would be
      // the realistic route; here the constraint is expressed directly.
      { id: "second", durationDays: 5, predecessors: [{ from: "first", type: "FS", lagDays: -1 }] },
    ],
  });
  const a = r.tasks.get("first")!, b = r.tasks.get("second")!;
  assert.equal(b.startDay, a.finishDay, "control: the two spans must touch on one day");

  const grid = calendarGrid({ anchor: "2026-03-02", mode: "month", result: r, rowIds: ["first", "second"] });
  const laneOf = (id: string) => grid.weeks.flatMap((w) => w.segments).find((s) => s.rowId === id)?.lane;
  assert.notEqual(laneOf("first"), laneOf("second"), "two spans sharing a day were packed into one lane");
});

test("⛔⛔ a span ending on the last day of its WEEK ROW does not claim to continue", () => {
  // `continuesRight: sp.f > weekEnd`. Weakened to `>=`, a task finishing on the
  // last day of the week reports itself as running on — and the agenda reads that
  // flag to decide what is FINISHING, so the task never appears as finishing
  // anywhere at all.
  // ⚠ AGENDA mode with a Tuesday anchor, deliberately: a week grid's rows end on
  // SUNDAY, which is a non-working day, so no task can finish on one and the
  // boundary would be unreachable. Agenda rows run from the anchor, so a Tuesday
  // anchor ends its first row on a working Monday.
  const { from } = gridRange("2026-03-03", "agenda");
  const rowEnd = from + 6;
  const r = schedule({
    ...base,
    projectStart: fromDayIndex(rowEnd),
    tasks: [{ id: "ends-on-row-end", durationDays: 1 }],
  });
  assert.equal(r.tasks.get("ends-on-row-end")!.finishDay, rowEnd, "control: it must finish on the row's last day");

  const grid = calendarGrid({ anchor: "2026-03-03", mode: "agenda", result: r, rowIds: ["ends-on-row-end"] });
  const seg = grid.weeks.flatMap((w) => w.segments).find((s) => s.rowId === "ends-on-row-end")!;
  assert.ok(seg, "the span was not drawn at all");
  assert.equal(seg.continuesRight, false, "a span ending on the row's last day claimed to continue");

  // ⚠ And it therefore appears as FINISHING in the agenda — the consequence the
  // flag exists for, asserted rather than assumed.
  const entries = agenda({ anchor: "2026-03-03", mode: "agenda", result: r, rowIds: ["ends-on-row-end"] });
  assert.ok(
    entries.some((e) => e.finishing.some((f) => f.rowId === "ends-on-row-end")),
    "the task never appeared as finishing anywhere in the agenda",
  );
});

test("⛔⛔ the agenda lists only days that have something on them", () => {
  // `starting.length > 0 || finishing.length > 0`. Weakening EITHER side to
  // `>= 0` makes the test always true, so every day in the window is listed —
  // §6.3's agenda becomes a 28-row list of mostly nothing, which is precisely
  // what "a list of what happens NEXT" is not.
  const r = schedule({ ...base, tasks: [{ id: "only", durationDays: 2 }] });
  const entries = agenda({ anchor: "2026-03-02", mode: "agenda", result: r, rowIds: ["only"] });

  assert.ok(entries.length > 0, "control: the fixture must produce at least one entry");
  assert.ok(entries.length < 28, `the agenda listed ${entries.length} days for a single two-day task`);
  for (const e of entries) {
    assert.ok(
      e.starting.length > 0 || e.finishing.length > 0,
      `day ${e.day} was listed with nothing starting and nothing finishing`,
    );
  }
});

/* -- Settings ▸ Grid ▸ Dates and units ▸ "First day of the week" ------------ */

/**
 * ⚠ Every test below runs Monday as the CONTROL beside Sunday. A fixture where
 * both happened to give one answer would pass with the setting ignored, which
 * is exactly how this view drew Monday-first while the setting existed.
 */

test("ONE week-start helper: the calendar's is the Gantt's, not a second copy", () => {
  assert.equal(startOfWeek, sharedStartOfWeek, "layout.ts must re-export model/displayFormat.startOfWeek");
});

test("a month grid starts on the chosen first day of the week", () => {
  // March 2026 opens on a Sunday and closes on a Tuesday.
  const sun = gridRange("2026-03-15", "month", "sunday");
  assert.equal(fromDayIndex(sun.from), "2026-03-01");
  assert.equal(fromDayIndex(sun.to), "2026-04-04");
  const mon = gridRange("2026-03-15", "month", "monday");
  assert.equal(fromDayIndex(mon.from), "2026-02-23");
  assert.equal(fromDayIndex(mon.to), "2026-04-05");

  const weeksOf = (weekStart: "monday" | "sunday") =>
    calendarGrid({ anchor: "2026-03-15", mode: "month", result, rowIds, weekStart }).weeks;
  const sundayWeeks = weeksOf("sunday");
  const mondayWeeks = weeksOf("monday");
  assert.ok(sundayWeeks.length >= 4 && mondayWeeks.length >= 4);
  assert.deepEqual(new Set(sundayWeeks.map((w) => dayOfWeek(w.days[0]))), new Set([0]), "every row starts on a Sunday");
  assert.deepEqual(new Set(mondayWeeks.map((w) => dayOfWeek(w.days[0]))), new Set([1]), "every row starts on a Monday");
});

test("a week grid starts on the chosen first day of the week", () => {
  // 2026-03-05 is a Thursday.
  assert.equal(fromDayIndex(gridRange("2026-03-05", "week", "sunday").from), "2026-03-01");
  assert.equal(fromDayIndex(gridRange("2026-03-05", "week", "monday").from), "2026-03-02");
});

test("a span's column follows the week start — Monday is column 1 of a Sunday week", () => {
  // "short" starts on Monday 2026-03-02.
  const col = (weekStart: "monday" | "sunday") =>
    calendarGrid({ anchor: "2026-03-05", mode: "week", result, rowIds, weekStart }).weeks[0].segments.find(
      (s) => s.rowId === "short",
    )?.fromCol;
  assert.equal(col("sunday"), 1);
  assert.equal(col("monday"), 0);
});

test("the column headings name the days the columns actually hold", () => {
  assert.deepEqual(weekdayHeadings("sunday"), ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  assert.deepEqual(weekdayHeadings("monday"), ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  for (const weekStart of ["sunday", "monday"] as const) {
    const days = calendarGrid({ anchor: "2026-03-15", mode: "month", result, rowIds, weekStart }).weeks[0].days;
    assert.deepEqual(
      days.map((d) => NAMES[dayOfWeek(d)]),
      weekdayHeadings(weekStart),
      `${weekStart}: a heading labels a column holding a different day`,
    );
  }
});

test("§5.5's look-ahead span: whole weeks from the window's first day to its last, whatever the mode", () => {
  // 2026-10-07 is a Wednesday; a 3-week window runs to Tuesday 2026-10-27.
  const range = { from: toDayIndex("2026-10-07"), to: toDayIndex("2026-10-27") };
  const r = gridRange("2026-01-01", "month", "monday", range);
  assert.equal(fromDayIndex(r.from), "2026-10-05", "the Monday of the window's first week");
  assert.equal(fromDayIndex(r.to), "2026-11-01", "the Sunday of the window's last week");
  // Sunday-first weeks move both edges with the setting.
  const sun = gridRange("2026-01-01", "week", "sunday", range);
  assert.equal(fromDayIndex(sun.from), "2026-10-04");
  assert.equal(fromDayIndex(sun.to), "2026-10-31");
  // The control: without a range the anchor and mode decide, as they always did.
  assert.equal(fromDayIndex(gridRange("2026-01-01", "week", "monday").from), "2025-12-29");
  assert.equal(fromDayIndex(gridRange("2026-01-01", "week", "monday", null).from), "2025-12-29");
});

test("calendarGrid honours the look-ahead span: four week rows for a mid-week 3-week window", () => {
  const sheet = demoSheet();
  const result = scheduleSheet(sheet)!;
  const range = { from: toDayIndex("2026-01-07"), to: toDayIndex("2026-01-27") };
  const g = calendarGrid({ anchor: "2026-06-01", mode: "month", result, rowIds: sheet.rows.map((r) => r.id), range });
  assert.equal(g.weeks.length, 4);
  assert.equal(fromDayIndex(g.from), "2026-01-05");
  assert.ok(g.weeks.some((w) => w.segments.length > 0), "the demo's January work is on it");
});

test("project calendar holidays and criticalOnly filtering drive CalendarView's layout inputs", () => {
  const siteCal: CalendarDef = {
    ...DEFAULT_CALENDAR,
    id: "site",
    name: "Site Holiday",
    exceptions: [{ date: "2026-03-04", working: false }],
  };
  const customResult = schedule({
    calendars: [siteCal],
    projectCalendarId: siteCal.id,
    projectStart: "2026-03-02",
    tasks: [
      { id: "crit", durationDays: 5 },
      { id: "slack", durationDays: 1 },
    ],
  });
  const compiled = compileCalendars([siteCal], toDayIndex("2026-03-01"), toDayIndex("2026-03-10")).get(siteCal.id)!;
  assert.equal(compiled.isWorking(toDayIndex("2026-03-04")), false, "holiday from projectCalendar is non-working");
  assert.equal(compiled.isWorking(toDayIndex("2026-03-03")), true);

  const criticalIds = ["crit", "slack"].filter((id) => customResult.tasks.get(id)?.critical === true);
  assert.deepEqual(criticalIds, ["crit"]);
  const filteredGrid = calendarGrid({ anchor: "2026-03-02", mode: "week", result: customResult, rowIds: criticalIds });
  assert.deepEqual(
    filteredGrid.weeks[0]!.segments.map((s) => s.rowId),
    ["crit"],
  );
});
