import { test } from "node:test";
import assert from "node:assert/strict";
import { toDayIndex } from "../model/dates";
import { barSpan, buildOutputScale, fiscalYearOf, isoWeek, type ScaleInput } from "./scale";

const projectStart = toDayIndex("2026-03-02"); // a Monday

const base: ScaleInput = {
  from: toDayIndex("2026-03-02"),
  to: toDayIndex("2026-05-31"),
  pxPerDay: 6,
  tiers: [{ unit: "month" }, { unit: "week" }],
  projectStart,
};

test("the template's tiers are honoured exactly — no auto-picking", () => {
  // The screen chooses a tier PAIR from pixel density. §12.8 says the template
  // states them, up to three, and the plot obeys.
  const s = buildOutputScale({
    ...base,
    tiers: [{ unit: "quarter" }, { unit: "month" }, { unit: "week" }],
  });
  assert.equal(s.tiers.length, 3);
  assert.deepEqual(
    s.tiers.map((t) => t.spec.unit),
    ["quarter", "month", "week"],
  );
});

test("more than three tiers is truncated, not drawn", () => {
  const s = buildOutputScale({
    ...base,
    tiers: [{ unit: "year" }, { unit: "quarter" }, { unit: "month" }, { unit: "week" }],
  });
  assert.equal(s.tiers.length, 3, "§12.8 says up to three");
});

test("cells tile the window with no gaps and no overlaps", () => {
  const s = buildOutputScale(base);
  for (const tier of s.tiers) {
    let x = 0;
    for (const c of tier.cells) {
      assert.equal(Math.round(c.x), Math.round(x), `gap or overlap in the ${tier.spec.unit} tier`);
      x += c.width;
    }
    assert.equal(Math.round(x), Math.round(s.width), `${tier.spec.unit} tier does not fill the window`);
  }
});

test("a tile starting mid-month draws a PARTIAL first cell and says it is clipped", () => {
  // §12.6 — page two of a tiled A3 set. Drawing the March cell at full width
  // would push every later cell off the page.
  const s = buildOutputScale({
    ...base,
    from: toDayIndex("2026-03-15"),
    to: toDayIndex("2026-04-20"),
    tiers: [{ unit: "month" }],
  });
  const [march, april] = s.tiers[0].cells;
  assert.equal(march.label, "Mar");
  assert.equal(march.clipped, true, "March is entered part-way through");
  assert.equal(march.x, 0, "the partial cell still starts at the page edge");
  // 15–31 March inclusive is 17 days.
  assert.equal(march.width, 17 * base.pxPerDay);
  // The cell reports the period's TRUE first day even though it is off-page —
  // otherwise "which month is this" becomes unanswerable on a tile.
  assert.equal(march.day, toDayIndex("2026-03-01"));
  assert.equal(april.clipped, true, "April runs off the right-hand edge");
});

test("a whole period inside the window is not marked clipped", () => {
  const s = buildOutputScale({ ...base, tiers: [{ unit: "month" }] });
  const april = s.tiers[0].cells.find((c) => c.label === "Apr");
  assert.ok(april);
  assert.equal(april!.clipped, false);
});

test("ISO week numbers belong to the year containing their Thursday", () => {
  // The trap: 1 Jan 2027 is a Friday, so its week is W53 of 2026, not W01.
  // A programme that prints W01 there is wrong in a way a planner spots at once.
  assert.deepEqual(isoWeek(toDayIndex("2027-01-01")), { week: 53, year: 2026 });
  assert.deepEqual(isoWeek(toDayIndex("2026-01-01")), { week: 1, year: 2026 });
  assert.equal(isoWeek(toDayIndex("2026-03-02")).week, 10);
});

test("project weeks count from the contract start, not from a Monday", () => {
  const s = buildOutputScale({
    ...base,
    // Start mid-week on purpose: Week 1 must begin the day the contract does.
    projectStart: toDayIndex("2026-03-04"),
    from: toDayIndex("2026-03-04"),
    to: toDayIndex("2026-03-24"),
    tiers: [{ unit: "projectWeek" }],
  });
  const cells = s.tiers[0].cells;
  assert.equal(cells[0].label, "Week 1");
  assert.equal(cells[0].day, toDayIndex("2026-03-04"));
  assert.equal(cells[1].label, "Week 2");
  assert.equal(cells[1].day, toDayIndex("2026-03-11"));
});

test("days before the project start get week 0 and below, never a clamped week 1", () => {
  // Enabling works that predate the contract are real. Stacking them all onto
  // "Week 1" would say they happened after the start, which they did not.
  const s = buildOutputScale({
    ...base,
    projectStart: toDayIndex("2026-03-16"),
    from: toDayIndex("2026-03-02"),
    to: toDayIndex("2026-03-22"),
    tiers: [{ unit: "projectWeek" }],
  });
  const labels = s.tiers[0].cells.map((c) => c.label);
  assert.deepEqual(labels, ["Week -1", "Week 0", "Week 1"]);
});

test("a fiscal year starting in July is labelled by the year it ends in", () => {
  // UK construction convention: 1 Jul 2026 – 30 Jun 2027 is FY2027.
  assert.equal(fiscalYearOf(toDayIndex("2026-07-01"), 7).year, 2027);
  assert.equal(fiscalYearOf(toDayIndex("2026-06-30"), 7).year, 2026);
  assert.equal(fiscalYearOf(toDayIndex("2026-07-01"), 7).start, toDayIndex("2026-07-01"));
  assert.equal(fiscalYearOf(toDayIndex("2026-06-30"), 7).start, toDayIndex("2025-07-01"));
  // A January fiscal year is just the calendar year, and must not be shifted.
  assert.equal(fiscalYearOf(toDayIndex("2026-06-30"), 1).year, 2026);
});

test("formats are per tier, and an unknown one falls back rather than throwing", () => {
  const s = buildOutputScale({
    ...base,
    from: toDayIndex("2026-03-02"),
    to: toDayIndex("2026-03-15"),
    tiers: [{ unit: "month", format: "mmm-yyyy" }, { unit: "week", format: "iso" }],
  });
  assert.equal(s.tiers[0].cells[0].label, "Mar 2026");
  assert.equal(s.tiers[1].cells[0].label, "W10");

  const odd = buildOutputScale({
    ...base,
    to: toDayIndex("2026-03-15"),
    tiers: [{ unit: "month", format: "from-a-newer-version" }],
  });
  assert.equal(odd.tiers[0].cells[0].label, "Mar", "a template from the future still plots");
});

test("a bar spans start through finish INCLUSIVE", () => {
  const scale = { from: toDayIndex("2026-03-02"), pxPerDay: 6 };
  const oneDay = barSpan(scale, toDayIndex("2026-03-02"), toDayIndex("2026-03-02"));
  assert.equal(oneDay.x, 0);
  assert.equal(oneDay.width, 6, "a one-day task is one day wide, not zero");
  const fiveDay = barSpan(scale, toDayIndex("2026-03-02"), toDayIndex("2026-03-06"));
  assert.equal(fiveDay.width, 30);
});

test("⚠⚠ §4.2: an exported bar is drawn to the MINUTE, exactly as the screen is", () => {
  /**
   * ⚠⚠ **The screen and the deliverable must not disagree about a bar.** This
   * repo has already shipped one split of precisely that kind — every text run
   * in every exported PDF placed by a double coordinate transform, correct on
   * screen the whole time — and it was found by RASTERISING, not by reading.
   * So this mirrors `render/gantt/timescale.ts`'s rule exactly.
   */
  const day = toDayIndex("2026-03-02");
  const scale = { from: day, pxPerDay: 24 }; // 24px a day = 1px an hour
  const at = (h: number, m = 0) => ({ day, minute: h * 60 + m });

  const morning = barSpan(scale, day, day, at(8), at(11, 59));
  assert.equal(morning.x, 8, "08:00 is not a third of the way across the day");
  assert.equal(morning.width, 4, "a 4h bar is not four hours wide");
  // ⚠ `finishAt` is the last minute WORKED, so the bar reaches noon.
  assert.equal(morning.x + morning.width, 12, "the bar does not reach noon");

  const afternoon = barSpan(scale, day, day, at(13), at(16, 59));
  assert.equal(afternoon.x, 13, "the afternoon bar does not start at 13:00");
  assert.equal(afternoon.width, 4);

  // ⚠ The control: the SAME task with no moments is still a whole day wide, so
  // every day-grained export is untouched.
  assert.deepEqual(barSpan(scale, day, day), { x: 0, width: 24 });

  // ⚠ And the whole-day floor must not swallow a short task, nor let it vanish.
  assert.ok(barSpan(scale, day, day, at(8), at(8)).width >= 1, "a one-minute task vanished");
  assert.ok(barSpan(scale, day, day, at(8), at(9, 59)).width < 24, "a 2h bar was floored to a whole day");
});

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────── */

test("⚠⚠ a YEAR tier cell is one year long, and a FISCAL year labels the way it was asked", () => {
  // ⚠ Two mutants:
  //
  //   `:179` the year's length becomes `year + 2` minus `year` — **730 or 731
  //          days**, so a year tier draws one cell over two years of chart and
  //          every boundary after it is wrong.
  //   `:220` `fmt === "yyyy"` → `!==`, swapping `FY 2027` for `FY27` and back.
  //
  // ⚠ Nothing had ever built a scale with a `year` or `fiscalYear` tier — the
  // fixtures here are days, weeks and months, which is what a construction
  // programme uses. **A tier nobody plots is a tier nobody tests.**
  const input: ScaleInput = {
    from: toDayIndex("2026-01-01"),
    to: toDayIndex("2027-12-31"),
    pxPerDay: 2,
    projectStart: toDayIndex("2026-01-01"),
    tiers: [{ unit: "year", format: "yyyy" }],
  };
  const scale = buildOutputScale(input);
  const cells = scale.tiers[0]!.cells;
  assert.ok(cells.length >= 2, "two calendar years produced fewer than two cells");
  // ⚠ 2026 is not a leap year; 2027 is not either. Worked out against the
  // calendar rather than read off the implementation.
  // ⚠ `width` is the cell's page width, so at 2 px per day a 365-day year is 730.
  assert.equal(cells[0]!.width / input.pxPerDay, 365, "a year tier cell is not a year long");
  // ⚠ `:217` — the fixture ASKED for `yyyy`, so the long form is what must come
  // back. Inverted, the format test picks the OTHER branch and a four-figure
  // year prints as "26": the width above and `cells.length` are both blind to it.
  assert.deepEqual(
    cells.map((c) => c.label),
    ["2026", "2027"],
    "a year tier asked for yyyy did not render four figures",
  );

  const fiscal = (format: string) =>
    buildOutputScale({ ...input, tiers: [{ unit: "fiscalYear", format }] }).tiers[0]!.cells[0]!.label;
  assert.match(fiscal("yyyy"), /^FY \d{4}$/, "the long fiscal label is not FY YYYY");
  assert.match(fiscal("yy"), /^FY\d{2}$/, "the short fiscal label is not FYNN");
  assert.notEqual(fiscal("yyyy"), fiscal("yy"), "both fiscal formats render the same string");
});

/* ── found by mutation, 2026-09-07 ─────────────────────────────────────── */

test("⚠⚠ a FISCAL year cell spans a fiscal year, and the one the page opens mid-way through is drawn CLIPPED", () => {
  /**
   * ⚠ The fiscal fixture that already existed read `.label` and nothing else, so
   * every mutant that moved the fiscal SPAN (`:183` — `y + 2`, and either
   * `m - 1` becoming `m - 0`) went through it untouched: the cell was still
   * named `FY 2027` while being drawn two years, thirteen months or eleven
   * months wide. **A `match` on the name discards the property under test.**
   *
   * ⛔ NOT `cells[0]`. This window opens on 1 January, part-way through
   * FY2026 (1 Jul 2025 – 30 Jun 2026), so the first cell is CLIPPED to the page
   * and is 181 days wide, not 365 — asserting 365 on it would fail for a reason
   * that has nothing to do with the span. `cells[1]` is the first whole one.
   *
   * ⚠ Both numbers are counted off a calendar, not read off the plot:
   *   1 Jan – 30 Jun 2026 is 31+28+31+30+31+30 = 181 days (2026 is not a leap year);
   *   1 Jul 2026 – 30 Jun 2027 is 184 + 181 = 365 (2027 is not one either).
   * ⚠ And the divisor is `pxPerDay`, an INPUT — a cell measured against a number
   * the same call derived would agree with itself whatever the span became.
   */
  const input: ScaleInput = {
    from: toDayIndex("2026-01-01"),
    to: toDayIndex("2027-12-31"),
    pxPerDay: 2,
    projectStart: toDayIndex("2026-01-01"),
    tiers: [{ unit: "fiscalYear", format: "yyyy" }],
  };
  const cells = buildOutputScale(input).tiers[0]!.cells;

  assert.equal(cells[0]!.clipped, true, "the fiscal year the page opens inside is not marked clipped");
  assert.equal(cells[0]!.width / input.pxPerDay, 181, "the clipped first cell is not drawn at the part of it on this page");

  assert.equal(cells[1]!.clipped, false, "the first whole fiscal year came back clipped");
  assert.equal(cells[1]!.width / input.pxPerDay, 365, "a fiscal year cell is not a fiscal year long");
  // ⚠ The span again from the other end: the next period begins the day after
  // the last one ends, so a mis-sized cell moves this too.
  assert.equal(cells[2]!.day, toDayIndex("2027-07-01"), "the fiscal year after it does not begin on 1 July");
});

test("⚠⚠ a QUARTER cell begins on its quarter and is named for it", () => {
  /**
   * ⚠ Quarter tiers were built twice in this file and NEITHER read a label or a
   * day, so three mutants lived in `startOf`/`labelFor` at once.
   *
   * ⛔ The label alone is NOT enough for `:155` (`* 3 + 1` → `+ 2`): the period
   * start moves one month INTO the same quarter — January to February — so the
   * quarter NUMBER is unchanged and the name still reads "Q1 2026" while every
   * cell boundary on the sheet has moved. `day` is what says so.
   */
  const cells = buildOutputScale({ ...base, tiers: [{ unit: "quarter" }] }).tiers[0]!.cells;
  assert.deepEqual(
    cells.map((c) => ({ day: c.day, label: c.label })),
    [
      { day: toDayIndex("2026-01-01"), label: "Q1 2026" },
      { day: toDayIndex("2026-04-01"), label: "Q2 2026" },
    ],
  );

  // ⚠ The other side of the format branch: `q` is the bare form, and with no
  // format at all the year comes too. Inverting the test swaps the pair.
  const bare = buildOutputScale({ ...base, tiers: [{ unit: "quarter", format: "q" }] }).tiers[0]!.cells;
  assert.deepEqual(bare.map((c) => c.label), ["Q1", "Q2"]);
});

test("⚠ a DAY tier labels the day of the month, and the last day of the window still gets a cell", () => {
  /**
   * ⚠ `unit: "day"` was the one tier unit no test in `output/` ever built, so
   * `:194`'s `fmt === "d-mmm"` was never evaluated. Inverted it fires for every
   * OTHER format — including none — and a bare day tier reads "2 Mar" where the
   * template asked for "2".
   * ⚠ And `:242`: the window ends ON a period start here (every day is one), so
   * `while (day <= to)` → `<` drops the final cell — the last day of the page
   * with no header over it.
   */
  const cells = buildOutputScale({
    ...base,
    from: toDayIndex("2026-03-02"),
    to: toDayIndex("2026-03-04"),
    tiers: [{ unit: "day" }],
  }).tiers[0]!.cells;
  assert.deepEqual(cells.map((c) => c.label), ["2", "3", "4"]);

  // ⚠ The format that branch is FOR, so both sides of it are asserted.
  const long = buildOutputScale({
    ...base,
    from: toDayIndex("2026-03-02"),
    to: toDayIndex("2026-03-04"),
    tiers: [{ unit: "day", format: "d-mmm" }],
  }).tiers[0]!.cells;
  assert.deepEqual(long.map((c) => c.label), ["2 Mar", "3 Mar", "4 Mar"]);
});

test("⚠ a period beginning exactly on the last day of the window is still drawn", () => {
  // `:242` on a coarser tier, where the case is not automatic: May begins on the
  // very last day this page shows, and a one-day May cell is what tells the
  // reader the sheet has run into May at all.
  const cells = buildOutputScale({
    ...base,
    from: toDayIndex("2026-03-02"),
    to: toDayIndex("2026-05-01"),
    tiers: [{ unit: "month" }],
  }).tiers[0]!.cells;
  assert.deepEqual(cells.map((c) => c.label), ["Mar", "Apr", "May"]);
  assert.equal(cells[2]!.width / base.pxPerDay, 1, "the last cell is not the single day of it that is on the page");
});

test("⚠ the month format `mm` is a two-digit MONTH NUMBER", () => {
  // Month tiers run seven times in this file and never once with `format: "mm"`,
  // so `pad(month + 1)` was never evaluated — `+ 2` names every month as the
  // next one, on the one format where the reader has no name to check it against.
  const cells = buildOutputScale({ ...base, tiers: [{ unit: "month", format: "mm" }] }).tiers[0]!.cells;
  assert.deepEqual(cells.map((c) => c.label), ["03", "04", "05"]);
});
