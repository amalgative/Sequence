import { test } from "node:test";
import assert from "node:assert/strict";
import { WorkingCalendar, DEFAULT_CALENDAR } from "./calendar";
import { shiftMinutes } from "../../model/shifts";
import { dayOfWeek, fromDayIndex, instant, toDayIndex, toInstantStr } from "../../model/dates";

// 2026-03-02 is a Monday. Every date below was checked against a wall calendar.
const MON = "2026-03-02";
const FRI = "2026-03-06";
const SAT = "2026-03-07";
const NEXT_MON = "2026-03-09";

function cal(def = DEFAULT_CALENDAR) {
  return new WorkingCalendar(def, toDayIndex("2026-01-01"), toDayIndex("2027-01-01"));
}

test("day indices round-trip and know their weekday", () => {
  assert.equal(fromDayIndex(toDayIndex(MON)), MON);
  assert.equal(dayOfWeek(toDayIndex(MON)), 1, "2026-03-02 is a Monday");
  assert.equal(dayOfWeek(toDayIndex(SAT)), 6);
  // 1970-01-01 was a Thursday — the anchor the rest depends on.
  assert.equal(dayOfWeek(0), 4);
});

test("an impossible date is rejected rather than rolled forward", () => {
  // Date.UTC happily turns 2026-02-31 into 2026-03-03. That silent correction is
  // how a typo becomes a real date nobody questions.
  assert.throws(() => toDayIndex("2026-02-31"), /Invalid calendar date/);
  assert.throws(() => toDayIndex("2026-3-2"), /Not a YYYY-MM-DD date/);
});

test("dates are INCLUSIVE — Monday + 5d finishes Friday", () => {
  const c = cal();
  // spec.md Conventions. Off-by-one here is a day added to every task in the job.
  assert.equal(fromDayIndex(c.finishOf(toDayIndex(MON), 5)), FRI);
  assert.equal(fromDayIndex(c.finishOf(toDayIndex(MON), 1)), MON);
});

test("a 5-day calendar steps over the weekend", () => {
  const c = cal();
  // Friday + 1 working day is the following Monday, not Saturday.
  assert.equal(fromDayIndex(c.addWorkingDays(toDayIndex(FRI), 1)), NEXT_MON);
  assert.equal(c.isWorking(toDayIndex(SAT)), false);
  // Monday + 5d spans a weekend, so it finishes the NEXT Friday.
  assert.equal(fromDayIndex(c.finishOf(toDayIndex(MON), 10)), "2026-03-13");
});

test("counting is inclusive of both ends, and skips non-working days", () => {
  const c = cal();
  assert.equal(c.countWorkingDays(toDayIndex(MON), toDayIndex(FRI)), 5);
  assert.equal(c.countWorkingDays(toDayIndex(MON), toDayIndex(MON)), 1);
  assert.equal(c.countWorkingDays(toDayIndex(MON), toDayIndex(NEXT_MON)), 6);
  assert.equal(c.countWorkingDays(toDayIndex(SAT), toDayIndex("2026-03-08")), 0);
});

test("snapping moves to a working day in the asked-for direction", () => {
  const c = cal();
  assert.equal(fromDayIndex(c.snapForward(toDayIndex(SAT))), NEXT_MON);
  assert.equal(fromDayIndex(c.snapBackward(toDayIndex(SAT))), FRI);
  assert.equal(fromDayIndex(c.snapForward(toDayIndex(MON))), MON, "already working: unchanged");
});

test("exceptions run in both directions", () => {
  // spec.md §4.1 — a shutdown removes a working day, a Saturday pour adds one.
  const c = cal({
    ...DEFAULT_CALENDAR,
    id: "cal_ex",
    exceptions: [
      { date: "2026-03-04", working: false, note: "site shutdown" },
      { date: SAT, working: true, note: "Saturday pour" },
    ],
  });
  assert.equal(c.isWorking(toDayIndex("2026-03-04")), false);
  assert.equal(c.isWorking(toDayIndex(SAT)), true);
  // Wednesday is gone, so Mon + 5d now runs to the working Saturday.
  assert.equal(fromDayIndex(c.finishOf(toDayIndex(MON), 5)), SAT);
});

test("a 7-day calendar never skips — the concrete-cure case", () => {
  const c = cal({
    id: "cal_7",
    name: "7-day",
    workdays: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
  });
  assert.equal(fromDayIndex(c.finishOf(toDayIndex(MON), 7)), "2026-03-08");
  assert.equal(c.countWorkingDays(toDayIndex(MON), toDayIndex(NEXT_MON)), 8);
});

test("add and subtract are inverses across a weekend", () => {
  const c = cal();
  const start = toDayIndex(MON);
  for (let n = 0; n < 25; n++) {
    assert.equal(c.subWorkingDays(c.addWorkingDays(start, n), n), start, `n=${n}`);
  }
});

test("running off the compiled window fails loudly, not silently", () => {
  const narrow = new WorkingCalendar(DEFAULT_CALENDAR, toDayIndex(MON), toDayIndex(FRI));
  assert.throws(() => narrow.addWorkingDays(toDayIndex(MON), 99), /runs past calendar/);
  assert.throws(() => narrow.isWorking(toDayIndex("2026-04-01")), /outside calendar/);
});

test("non-working days inside a span are reportable for §4.9", () => {
  const c = cal();
  const days = c.nonWorkingDaysIn(toDayIndex(MON), toDayIndex(NEXT_MON));
  assert.deepEqual(days, [SAT, "2026-03-08"]);
});

test("§4.1 shifts: a break is the GAP between shifts, and a night shift WRAPS", () => {
  /**
   * §4.2's hour precision needs to know WHEN a day is worked, not just how
   * much — `plan.md` §7.9 item 4. §4.1 defines a calendar as *"working days of
   * the week, working hours per day, and a holiday list"*, a scalar, while
   * naming `Night shift` as a calendar it must express. A scalar cannot.
   *
   * ⚠⚠ **Breaks are not a concept here.** A break is the gap between two
   * shifts, so an eight-hour day with an hour for lunch is two windows. Giving
   * breaks their own field would allow a break outside every shift — a state
   * with no meaning that every reader would then have to handle.
   */
  assert.equal(shiftMinutes([{ start: "08:00", end: "16:00" }]), 480, "a plain 8h day");
  assert.equal(
    shiftMinutes([
      { start: "08:00", end: "12:00" },
      { start: "13:00", end: "17:00" },
    ]),
    480,
    "08:00-12:00 + 13:00-17:00 is eight hours, not nine",
  );

  // ⚠ §4.1's `Night shift`: 22:00-06:00 crosses midnight and is EIGHT hours.
  assert.equal(shiftMinutes([{ start: "22:00", end: "06:00" }]), 480, "the night shift did not wrap");

  // ⚠ A wrapping shift still collides with one it overlaps on the far side of
  // midnight — the case interval arithmetic gets wrong and minute marking cannot.
  assert.throws(
    () => shiftMinutes([{ start: "22:00", end: "06:00" }, { start: "05:00", end: "09:00" }]),
    /overlap/,
    "an overlap ACROSS midnight was not detected",
  );
});

test("⚠ a shift definition that could only fail silently is REFUSED", () => {
  // No shifts: a calendar on which nothing can ever be scheduled.
  assert.throws(() => shiftMinutes([]), /no working time/);

  // ⚠⚠ `end === start` is ambiguous between zero hours and twenty-four, and
  // NOTHING downstream could tell which was meant.
  assert.throws(() => shiftMinutes([{ start: "08:00", end: "08:00" }]), /ambiguous/);

  // Plain overlap, and a bad clock string.
  assert.throws(
    () => shiftMinutes([{ start: "08:00", end: "12:00" }, { start: "11:00", end: "15:00" }]),
    /overlap at 11:00/,
  );
  assert.throws(() => shiftMinutes([{ start: "8:00", end: "16:00" }]), /HH:MM/);
});

test("⚠⚠ hoursPerDay is DERIVED from shifts, and stating both differently THROWS", () => {
  /**
   * One fact in two places is this codebase's most-repeated defect. A calendar
   * whose shifts work seven hours while `hoursPerDay` says eight would convert
   * `40h` against one number and schedule against the other.
   */
  const shifts = [{ start: "09:00", end: "16:00" }]; // seven hours
  const derived = cal({ ...DEFAULT_CALENDAR, hoursPerDay: undefined, shifts });
  assert.equal(derived.hoursPerDay, 7, "hoursPerDay was not derived from the shifts");
  assert.deepEqual(derived.shifts, shifts, "the calendar did not keep its shifts");

  assert.throws(
    () => cal({ ...DEFAULT_CALENDAR, hoursPerDay: 8, shifts }),
    /states hoursPerDay 8 but its shifts work 7/,
    "a disagreement between the two was allowed to stand",
  );

  // ⚠ Agreeing is fine — the guard is against DRIFT, not against stating it.
  assert.equal(cal({ ...DEFAULT_CALENDAR, hoursPerDay: 7, shifts }).hoursPerDay, 7);

  // ⚠ The control: a day-grained calendar is UNCHANGED, which is every stored
  // programme today. This whole slice must be inert until `hourPrecision` is on.
  assert.equal(cal().hoursPerDay, 8, "the default calendar moved");
  assert.equal(cal().shifts, null, "a day-grained calendar grew shifts from nowhere");
});

/** 08:00-12:00, 13:00-17:00 — eight hours with an hour for lunch. */
const OFFICE = { ...DEFAULT_CALENDAR, hoursPerDay: undefined, shifts: [
  { start: "08:00", end: "12:00" },
  { start: "13:00", end: "17:00" },
]};
/** §4.1's `Night shift` — eight hours, wrapping past midnight. */
const NIGHT = { ...DEFAULT_CALENDAR, hoursPerDay: undefined, shifts: [{ start: "22:00", end: "06:00" }] };

const at = (date: string, time: string) =>
  instant(toDayIndex(date), Number(time.slice(0, 2)) * 60 + Number(time.slice(3)));

test("§4.2 minutes: work stops at the end of the shift, and LUNCH is not worked", () => {
  const c = cal(OFFICE);
  const start = at(MON, "08:00");

  assert.equal(toInstantStr(c.finishOfMinutes(start, 240)), `${MON}T12:00`, "4h did not end at lunch");
  // ⚠ 5h from 08:00 is 12:00 plus one more hour AFTER the break — 14:00, not 13:00.
  assert.equal(toInstantStr(c.finishOfMinutes(start, 300)), `${MON}T14:00`, "the break was worked through");
  assert.equal(toInstantStr(c.finishOfMinutes(start, 480)), `${MON}T17:00`, "a full day did not end at 17:00");

  // ⚠⚠ A milestone is a point in time — the same rule `finishOf` states for 0d.
  assert.equal(toInstantStr(c.finishOfMinutes(start, 0)), `${MON}T08:00`);

  // ⚠ `addWorkingMinutes` answers a DIFFERENT question: when can the next task
  // begin. After a full day that is tomorrow morning, not tonight.
  assert.equal(toInstantStr(c.addWorkingMinutes(start, 480)), `2026-03-03T08:00`);

  // ⚠⚠ **The clearest case for why these are two methods.** After 4h the work
  // STOPS at 12:00, but a successor cannot BEGIN at 12:00 — nobody is working
  // then — so the next available moment is 13:00. Collapsing the two would put
  // every successor of a morning task an hour early, through the lunch break.
  assert.equal(toInstantStr(c.finishOfMinutes(start, 240)), `${MON}T12:00`);
  assert.equal(toInstantStr(c.addWorkingMinutes(start, 240)), `${MON}T13:00`);
});

test("§4.2 minutes: the weekend is skipped, and an idle moment snaps forward", () => {
  const c = cal(OFFICE);

  // Friday afternoon runs into Monday morning.
  assert.equal(toInstantStr(c.addWorkingMinutes(at(FRI, "16:00"), 60)), `${NEXT_MON}T08:00`);

  // Snapping: before the shift, in the lunch gap, and on a Saturday.
  assert.equal(toInstantStr(c.snapForwardInstant(at(MON, "03:00"))), `${MON}T08:00`);
  assert.equal(toInstantStr(c.snapForwardInstant(at(MON, "12:30"))), `${MON}T13:00`);
  assert.equal(toInstantStr(c.snapForwardInstant(at(SAT, "09:00"))), `${NEXT_MON}T08:00`);

  // ⚠ A working moment snaps to ITSELF, or every duration would gain a minute.
  assert.equal(toInstantStr(c.snapForwardInstant(at(MON, "09:30"))), `${MON}T09:30`);
  assert.ok(c.isWorkingInstant(at(MON, "09:30")));
  assert.ok(!c.isWorkingInstant(at(MON, "12:30")), "lunch counted as working time");
  assert.ok(!c.isWorkingInstant(at(SAT, "09:00")), "Saturday counted as working time");
});

test("⚠⚠ §4.1's Night shift: a shift belongs to the day it STARTS on", () => {
  const c = cal(NIGHT);

  // 4h from Monday 22:00 finishes at 02:00 on TUESDAY — the finish day differs
  // from the start day for a four-hour task, which is the point of the feature.
  assert.equal(toInstantStr(c.finishOfMinutes(at(MON, "22:00"), 240)), `2026-03-03T02:00`);
  assert.equal(toInstantStr(c.finishOfMinutes(at(MON, "22:00"), 480)), `2026-03-03T06:00`);

  // ⚠⚠ Tuesday 03:00 is MONDAY's working time. `locate` has to look at the
  // previous day, and a version that only looked at `at.day` would report the
  // busiest moment of the shift as idle.
  assert.ok(c.isWorkingInstant(at("2026-03-03", "03:00")), "the small hours read as idle");
  assert.ok(!c.isWorkingInstant(at(MON, "12:00")), "midday read as a night shift");

  // ⚠ Friday's shift runs into Saturday even though Saturday is not a working
  // day: the DAY owns the shift, so the work does not stop at midnight.
  assert.equal(toInstantStr(c.finishOfMinutes(at(FRI, "22:00"), 480)), `${SAT}T06:00`);
});

test("⚠⚠ the MINUTE path and the DAY path agree about the finish DAY", () => {
  /**
   * The gate on this whole slice. `finishOf` and `finishOfMinutes` are two
   * independent routes to the same question — one over a cumulative array of
   * working DAYS, one over a working-MINUTE ordinal — and a sub-day engine that
   * contradicted the day-grained one about whole days would be worse than no
   * sub-day engine at all.
   *
   * ⚠ Checked across a weekend and a run of whole weeks, because the two only
   * diverge where non-working days fall.
   */
  const c = cal(OFFICE);
  const perDay = 480;

  for (const startDate of [MON, FRI, "2026-03-04"]) {
    const day = toDayIndex(startDate);
    const from = c.snapForwardInstant(instant(day, 0));
    for (const days of [1, 2, 3, 5, 10, 21]) {
      const byDays = c.finishOf(day, days);
      const byMinutes = c.finishOfMinutes(from, days * perDay);
      assert.equal(
        fromDayIndex(byMinutes.day),
        fromDayIndex(byDays),
        `${days}d from ${startDate}: minutes said ${toInstantStr(byMinutes)}, days said ${fromDayIndex(byDays)}`,
      );
    }
  }
});

test("⚠ a DAY-GRAINED calendar refuses to answer a question about minutes", () => {
  /**
   * ⚠⚠ It must not guess. Answering would mean inventing a working day's shape,
   * which is the decision this design deliberately does not make implicitly —
   * and a wrong guess would be silent, which is the failure mode this codebase
   * treats as worst.
   */
  const c = cal();
  assert.equal(c.shifts, null);
  for (const call of [
    () => c.finishOfMinutes(at(MON, "08:00"), 60),
    () => c.addWorkingMinutes(at(MON, "08:00"), 60),
    () => c.snapForwardInstant(at(MON, "08:00")),
    () => c.isWorkingInstant(at(MON, "08:00")),
  ]) {
    assert.throws(call, /no shifts/, "a day-grained calendar answered a minute question");
  }
});

test("⚠ startOfMinutes is the exact inverse of finishOfMinutes", () => {
  /**
   * The backward pass needs the mirror, and an inverse that is only ALMOST an
   * inverse would put late dates a minute out and call it float. Checked as a
   * round trip rather than against hand-written expectations, because the
   * property is what the pass relies on.
   */
  for (const def of [OFFICE, NIGHT]) {
    const c = cal(def);
    const start = c.snapForwardInstant(at(MON, "00:00"));
    for (const minutes of [60, 240, 480, 481, 960, 2400]) {
      const stop = c.finishOfMinutes(start, minutes);
      assert.equal(
        toInstantStr(c.startOfMinutes(stop, minutes)),
        toInstantStr(start),
        `${def.shifts[0]!.start}-${def.shifts[0]!.end}, ${minutes}m did not round-trip`,
      );
    }
  }
});

test("⚠ snapBackwardInstant finds the last worked minute, not the shift's end", () => {
  const c = cal(OFFICE);
  // ⚠ 17:00 is the moment work STOPS and is not itself worked; 16:59 is.
  assert.equal(toInstantStr(c.snapBackwardInstant(at(MON, "17:00"))), `${MON}T16:59`);
  assert.equal(toInstantStr(c.snapBackwardInstant(at(MON, "12:30"))), `${MON}T11:59`, "lunch did not fall back");
  assert.equal(toInstantStr(c.snapBackwardInstant(at(SAT, "09:00"))), `${FRI}T16:59`, "the weekend did not fall back");
  // ⚠ A working moment is its own answer, or every duration would lose a minute.
  assert.equal(toInstantStr(c.snapBackwardInstant(at(MON, "09:30"))), `${MON}T09:30`);
});

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────────
 *
 * ⚠⚠ **EVERYTHING IN THIS PRODUCT STANDS ON THIS FILE.** A wrong picture is a
 * wrong picture; a wrong working minute moves every date downstream of it.
 */

test("⛔⛔ THE CALENDAR'S FIRST DAY IS A DAY — both snaps must see it", () => {
  // ⚠ Two mutants, one at each end of the same idea:
  //
  //   `:316` `if (day < this.from …) continue` → `<=` in `locate`, so an instant
  //          ON the first day can never be located, and a moment that is already
  //          working gets snapped forward to the next day.
  //   `:400` `for (let day = …; day >= this.from; day--)` → `>`, so the backward
  //          scan never examines the first day and **throws** instead of finding
  //          the working minute sitting on it.
  //
  // ⚠⚠ **NO FIXTURE HAD EVER ASKED ABOUT `this.from` ITSELF.** Every test in this
  // file works in March, comfortably inside a window that opens on 2026-01-01 —
  // so both ends of the range were free to move by one.
  // ⚠ `OFFICE`, not the default: `DEFAULT_CALENDAR` has no shifts and refuses
  // every question about minutes by design. The first draft used it and failed
  // with that refusal rather than with the thing under test.
  const c = cal(OFFICE);
  const FIRST = "2026-01-01"; // a Thursday, and the calendar's own first day
  assert.equal(dayOfWeek(toDayIndex(FIRST)), 4, "the first day is not a weekday — the fixture is wrong");

  const working = at(FIRST, "09:00");
  assert.equal(
    toInstantStr(c.snapForwardInstant(working)),
    `${FIRST}T09:00`,
    "a working minute on the calendar's first day was snapped forward",
  );

  // ⚠ After hours on the first day: backward must land on that day's last worked
  // minute, not throw for want of a day to look at.
  const after = at(FIRST, "20:00");
  const back = c.snapBackwardInstant(after);
  assert.ok(
    toInstantStr(back).startsWith(FIRST),
    `backward from the first day landed on ${toInstantStr(back)}`,
  );
});

/**
 * ⚠⚠ **THREE `calendar.ts` SURVIVORS ARE EQUIVALENT, PROVEN BY CONTROL — the
 * mutant applied and the FULL suite still green — and argued here so nobody
 * spends a session retrying them.**
 *
 * - **`:350`** — `if (start >= absolute)` → `>` in `snapForwardInstant`. **The
 *   equality case cannot be reached.** The scan only runs when `locate(at)`
 *   already failed, and `start === absolute` would mean `absolute` sits exactly
 *   on a window start of an in-range working day — which is precisely what
 *   `locate` returns for. Every other path makes `start` strictly greater: a day
 *   before the window starts at a larger absolute, a non-working day is skipped,
 *   and a later day's window begins later.
 * - **`:373`** — `let hi = this.cum.length - 1` → `- 0`. The guard four lines
 *   above throws unless `cum[cum.length - 1] >= target`, so the answer always
 *   lies at or below `length - 1` and the search converges on it from either
 *   upper bound. **The tighter bound is an assertion of intent, not a
 *   correction.**
 * - **`:405`** — `w.start + w.length - 1` → `- 0` in `snapBackwardInstant`. Only
 *   the COMPARISON uses it; the returned instant still subtracts one. The two
 *   readings differ only when `absolute` equals the true last worked minute —
 *   and that is a working minute, so `locate` returns it before the scan begins.
 *
 * ⛔ **None of these is a licence to change the line.** Each is exactly right as
 * written and reads as the decision it is; the mutant is invisible because the
 * input that would show it cannot arrive.
 */
