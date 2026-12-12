import { test } from "node:test";
import assert from "node:assert/strict";
import { hasNeck, mergeSpans, neckSegments } from "./necking";

const show = (segs: ReturnType<typeof neckSegments>) =>
  segs.map((s) => `${s.active ? "bar" : "NECK"} ${s.from}-${s.to}`).join(" ");

test("touching spans are one run — a neck with no idle day is a lie about the picture", () => {
  // ⚠ [1,5] and [6,9] leave nothing between them. Drawing a neck there would
  // show a gap in the bar where the programme has none, which is the failure
  // mode that makes people distrust necking in other tools.
  assert.deepEqual(mergeSpans([{ from: 6, to: 9 }, { from: 1, to: 5 }]), [{ from: 1, to: 9 }]);
  // A genuine hole survives.
  assert.deepEqual(mergeSpans([{ from: 1, to: 5 }, { from: 8, to: 9 }]), [
    { from: 1, to: 5 },
    { from: 8, to: 9 },
  ]);
});

test("overlapping children merge rather than double-counting", () => {
  assert.deepEqual(mergeSpans([{ from: 1, to: 10 }, { from: 4, to: 6 }]), [{ from: 1, to: 10 }]);
});

test("a summary is cut into the stretches its children run and the ones they do not", () => {
  const segs = neckSegments({ from: 0, to: 20 }, [{ from: 0, to: 4 }, { from: 15, to: 20 }]);
  assert.equal(show(segs), "bar 0-4 NECK 5-14 bar 15-20");
  assert.equal(hasNeck(segs), true);
});

test("a contiguous phase is a single bar — nothing to neck, nothing changed", () => {
  const segs = neckSegments({ from: 0, to: 9 }, [{ from: 0, to: 4 }, { from: 5, to: 9 }]);
  assert.equal(show(segs), "bar 0-9");
  assert.equal(hasNeck(segs), false);
});

test("no children with dates leaves the bar exactly as it was", () => {
  // ⚠ The important half of this: a summary whose children are unscheduled must
  // not render as one long neck. It is not idle — it is unknown, and drawing
  // certainty about it is worse than drawing the plain span.
  const segs = neckSegments({ from: 3, to: 8 }, []);
  assert.equal(show(segs), "bar 3-8");
});

test("a child reaching past its parent is clipped, not drawn outside the bar", () => {
  const segs = neckSegments({ from: 5, to: 10 }, [{ from: 0, to: 20 }]);
  assert.equal(show(segs), "bar 5-10");
});

test("⚠⚠ a gap made entirely of non-working days is the CALENDAR, not idleness", () => {
  // Days 5 and 6 are the weekend; everything else works.
  const working = (d: number) => d !== 5 && d !== 6;
  const spans = [{ from: 0, to: 4 }, { from: 7, to: 10 }];

  // Without a calendar the literal reading applies and it necks.
  assert.equal(show(neckSegments({ from: 0, to: 10 }, spans)), "bar 0-4 NECK 5-6 bar 7-10");

  // With one, the weekend is not a pause and the neighbours coalesce into ONE
  // bar — three touching rects would be the same picture drawn three times.
  assert.equal(show(neckSegments({ from: 0, to: 10 }, spans, working)), "bar 0-10");
});

test("a gap with even one working day in it still necks", () => {
  // ⚠ The boundary that matters: 5 and 6 are the weekend, 7 is a working day
  // nobody is using. That is real idleness and it must survive the filter.
  const working = (d: number) => d !== 5 && d !== 6;
  const segs = neckSegments({ from: 0, to: 10 }, [{ from: 0, to: 4 }, { from: 8, to: 10 }], working);
  assert.equal(show(segs), "bar 0-4 NECK 5-7 bar 8-10");
});

/* -- the one-day cases: four surviving mutants, 2026-09-17 ----------------- */

/**
 * ⛔⛔ EVERY SURVIVOR IN THIS MODULE WAS "EXACTLY ONE DAY".
 *
 * The sweep returned 4 of 19 and all four sit on a boundary that only a
 * single-day case can tell apart:
 *
 * ```
 * :46  s.from <= last.to + 1   → + 2    a one-day gap merges away
 * :81  whole.to < whole.from   → <=     a one-day summary returns nothing
 * :86  s.to >= s.from          → >      a one-day child is dropped
 * :97  at <= whole.to          → <      a one-day tail is dropped
 * ```
 *
 * The existing tests above use comfortable multi-day spans, which is exactly
 * where these four are invisible. ⚠ A one-day activity is not an edge case in a
 * construction programme — it is most of a fit-out.
 */

test("⛔ A GAP OF EXACTLY ONE DAY IS STILL A GAP", () => {
  // `+ 1` is the TOUCHING case. `+ 2` swallows a real idle day: [1,5] and [7,9]
  // have the 6th free, and merging them draws a solid bar over a day nobody works.
  assert.deepEqual(mergeSpans([{ from: 1, to: 5 }, { from: 7, to: 9 }]), [
    { from: 1, to: 5 },
    { from: 7, to: 9 },
  ]);
  // ⚠ The control beside it: the touching case must still merge.
  assert.deepEqual(mergeSpans([{ from: 1, to: 5 }, { from: 6, to: 9 }]), [{ from: 1, to: 9 }]);
});

test("⛔ A SUMMARY LASTING ONE DAY IS DRAWN, not skipped", () => {
  // `whole.to < whole.from` is the EMPTY test — a span that ends before it
  // begins. `<=` also rejects a one-day summary, and the bar vanishes entirely.
  assert.equal(show(neckSegments({ from: 5, to: 5 }, [])), "bar 5-5");
  assert.equal(show(neckSegments({ from: 5, to: 5 }, [{ from: 5, to: 5 }])), "bar 5-5");
  // ⚠ The control: a genuinely inverted span really is nothing.
  assert.deepEqual(neckSegments({ from: 6, to: 5 }, []), []);
});

test("⛔ A CHILD LASTING ONE DAY STILL HOLDS ITS DAY OPEN", () => {
  /*
   * `s.to >= s.from` keeps a single-day child after clipping. With `>` it is
   * dropped, and the day it occupies is drawn as a NECK — the picture says the
   * phase paused on a day something was happening.
   */
  assert.equal(
    show(neckSegments({ from: 1, to: 5 }, [{ from: 3, to: 3 }])),
    "NECK 1-2 bar 3-3 NECK 4-5",
    "a one-day child is a one-day bar between two necks",
  );
});

test("⛔ A TRAILING NECK OF ONE DAY IS DRAWN", () => {
  /*
   * `at <= whole.to` catches the tail. With `<`, a summary whose last child
   * finishes exactly one day early loses that day from the picture: the bar
   * simply stops short, and nothing says the phase has an idle day at its end.
   */
  assert.equal(
    show(neckSegments({ from: 1, to: 6 }, [{ from: 1, to: 5 }])),
    "bar 1-5 NECK 6-6",
    "the last day is a neck, not absent",
  );
  // ⚠ And the control: a child filling the span leaves no tail at all.
  assert.equal(show(neckSegments({ from: 1, to: 6 }, [{ from: 1, to: 6 }])), "bar 1-6");
});
