/**
 * §7.3's assignment date sub-range — parsing and the warning.
 *
 * ⚠ The distinction under test throughout is **warn, never refuse**. A
 * sub-range outside the row's dates is handled correctly by `spanOf` and
 * `rowCosts`; what is missing is the reader knowing. Refusing it would make an
 * assignment un-authorable whenever the row happens to sit elsewhere.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { describeSubRange, parseSubRange, subRangeWarning } from "./subRange";

const row = { start: "2026-03-02", finish: "2026-03-06" };

test("⚠ blank is null — 'the whole row', §7.3's default", () => {
  const r = parseSubRange({ from: "", to: "" });
  assert.deepEqual(r, { ok: true, from: null, to: null });
});

test("⚠ blank is NOT stamped with today or the row's dates", () => {
  // Storing the row's dates would freeze them, so the assignment would stop
  // following a row whose dates moved.
  const r = parseSubRange({ from: "", to: "" });
  assert.ok(r.ok && r.from === null && r.to === null);
});

test("one open end is allowed — from with no to, and the reverse", () => {
  assert.deepEqual(parseSubRange({ from: "2026-03-04", to: "" }), {
    ok: true,
    from: "2026-03-04",
    to: null,
  });
  assert.deepEqual(parseSubRange({ from: "", to: "2026-03-04" }), {
    ok: true,
    from: null,
    to: "2026-03-04",
  });
});

test("dates are trimmed", () => {
  const r = parseSubRange({ from: " 2026-03-02 ", to: " 2026-03-06 " });
  assert.ok(r.ok && r.from === "2026-03-02" && r.to === "2026-03-06");
});

test("⚠ a malformed date is refused, naming which box", () => {
  assert.match((parseSubRange({ from: "2 March", to: "" }) as { reason: string }).reason, /From/);
  assert.match((parseSubRange({ from: "", to: "soon" }) as { reason: string }).reason, /To/);
});

test("⚠⚠ a range that ends before it starts is REFUSED — it has no reading", () => {
  const r = parseSubRange({ from: "2026-03-06", to: "2026-03-02" });
  assert.equal(r.ok, false);
  assert.match((r as { reason: string }).reason, /ends before it starts/);
});

test("a range inside the row warns about nothing", () => {
  assert.equal(subRangeWarning({ from: "2026-03-03", to: "2026-03-05" }, row), null);
  assert.equal(subRangeWarning({ from: null, to: null }, row), null);
});

test("⚠⚠ a range entirely outside the row WARNS rather than being refused", () => {
  const w = subRangeWarning({ from: "2026-04-01", to: "2026-04-10" }, row);
  assert.match(String(w), /entirely outside/);
  assert.match(String(w), /no load and no cost/);
});

test("⚠ a range overhanging the row says the overhang is clamped", () => {
  assert.match(String(subRangeWarning({ from: "2026-02-01", to: "2026-03-04" }, row)), /clamped/);
  assert.match(String(subRangeWarning({ from: "2026-03-04", to: "2026-12-31" }, row)), /clamped/);
});

test("⚠ an open end is measured against the row's own edge, not treated as infinite", () => {
  // `from` alone means "from there to the row's finish", which is inside the row.
  assert.equal(subRangeWarning({ from: "2026-03-04", to: null }, row), null);
  assert.equal(subRangeWarning({ from: null, to: "2026-03-04" }, row), null);
});

test("⚠ an unscheduled row cannot be compared, so nothing is claimed", () => {
  // Warning here would assert something about dates the engine has not produced.
  assert.equal(subRangeWarning({ from: "2026-04-01", to: "2026-04-02" }, { start: null, finish: null }), null);
});

test("the description reads for each shape", () => {
  assert.equal(describeSubRange({ from: "2026-03-02", to: "2026-03-06" }), "2026-03-02 → 2026-03-06");
  assert.equal(describeSubRange({ from: "2026-03-02", to: null }), "from 2026-03-02");
  assert.equal(describeSubRange({ from: null, to: "2026-03-06" }), "until 2026-03-06");
  assert.equal(describeSubRange({ from: null, to: null }), "the whole row");
});

/* --- the boundaries, which the tests above approached and did not land on --- */

test("⛔⛔ a SINGLE-DAY sub-range is legal — 'ends before it starts' must not fire on it", () => {
  /**
   * ⚠⚠ **`to < from` mutated to `to <= from` survived sweep thirteen, and here
   * it is a REAL defect rather than an equivalent** — which is the whole reason
   * to read a line rather than pattern-match it. These are bare ISO STRINGS, so
   * `to === from` is an ordinary single-day sub-range: one day of an assignment,
   * which §7.3 has every reason to allow. The mutant refuses it with *"The
   * sub-range ends before it starts."*
   *
   * ⚠ The identically-shaped line in `panels/activityLog.ts` IS equivalent,
   * because there `to` carries `+ DAY_MS - 1` and can never equal a midnight
   * `from`. **Same operator, same shape, opposite classification.**
   */
  assert.deepEqual(parseSubRange({ from: "2026-03-04", to: "2026-03-04" }), {
    ok: true,
    from: "2026-03-04",
    to: "2026-03-04",
  });
  // The control: genuinely backwards is still refused.
  assert.equal(parseSubRange({ from: "2026-03-05", to: "2026-03-04" }).ok, false);
});

test("⛔ a sub-range touching the row by ONE DAY is not 'entirely outside'", () => {
  /**
   * ⚠⚠ Both bounds of `to < row.start || from > row.finish` survived. A
   * sub-range ending exactly ON the row's first day overlaps it by a day and
   * carries a day's load and cost — telling the reader it *"carries no load and
   * no cost"* is a wrong statement about money, not a missing one.
   */
  const touchesStart = subRangeWarning({ from: "2026-02-20", to: row.start }, row);
  assert.ok(!/entirely outside/.test(String(touchesStart)), "a one-day overlap was called entirely outside");
  assert.match(String(touchesStart), /clamped/, "the overhang should be the thing reported");

  const touchesFinish = subRangeWarning({ from: row.finish, to: "2026-04-01" }, row);
  assert.ok(!/entirely outside/.test(String(touchesFinish)), "a one-day overlap was called entirely outside");
  assert.match(String(touchesFinish), /clamped/);

  // The controls, one day further out each way: those really are outside.
  assert.match(String(subRangeWarning({ from: "2026-02-20", to: "2026-03-01" }, row)), /entirely outside/);
  assert.match(String(subRangeWarning({ from: "2026-03-07", to: "2026-04-01" }, row)), /entirely outside/);
});

test("⛔ a sub-range with ONE end still gets its warning", () => {
  /**
   * ⚠⚠ `!range.from && !range.to` mutated to `||` survived. It returns `null`
   * — *"nothing to say"* — the moment EITHER end is blank, so **every half-open
   * sub-range loses its warning entirely**, including one that sits nowhere near
   * the row. The guard is there to skip a sub-range that is not set at all;
   * one open end is a set sub-range, and the code below deliberately fills the
   * missing end from the row.
   */
  assert.match(String(subRangeWarning({ from: "2026-04-01", to: null }, row)), /entirely outside/);
  assert.match(String(subRangeWarning({ from: null, to: "2026-01-01" }, row)), /entirely outside/);
  // The control: BOTH ends blank is "the whole row" and says nothing.
  assert.equal(subRangeWarning({ from: null, to: null }, row), null);
});
