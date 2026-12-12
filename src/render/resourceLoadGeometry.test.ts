/**
 * The load chart's geometry — that it lines up under the Gantt.
 *
 * ⚠⚠ **Checked against the Gantt's OWN `xOf`, not against a copy of its arithmetic.** A test
 * that restated `(day − from) × pxPerDay` would agree with a chart that drifted alongside it;
 * `gantt/timescale.ts` is what draws the bars, so it is what the chart must match.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { bucketAt, bucketRect, chartMax, stackSegments, yOf } from "./resourceLoadGeometry";
import { buildTimescale, xOf } from "./gantt/timescale";
import { toDayIndex } from "../model/dates";

const from = "2026-01-02";
const day = (d: string) => toDayIndex(d);

test("⛔ a bucket sits exactly under the Gantt's days — at every zoom and scroll", () => {
  for (const pxPerDay of [2, 14, 37.5]) {
    const ts = buildTimescale(from, "2026-03-31", pxPerDay);
    for (const scrollLeft of [0, 123]) {
      const v = { fromDay: day(from), pxPerDay, scrollLeft };
      // A day, and a week starting Monday 5 January.
      const d = bucketRect({ startDay: day("2026-01-07"), endDay: day("2026-01-07") }, v);
      assert.equal(d.x, xOf(ts, day("2026-01-07")) - scrollLeft, `day at ${pxPerDay}px, scrolled ${scrollLeft}`);
      assert.equal(d.w, pxPerDay);
      const w = bucketRect({ startDay: day("2026-01-05"), endDay: day("2026-01-11") }, v);
      assert.equal(w.x, xOf(ts, day("2026-01-05")) - scrollLeft);
      assert.equal(w.x + w.w, xOf(ts, day("2026-01-12")) - scrollLeft, "a week ends where the next Monday begins");
    }
  }
});

test("⚠ the bucket under the pointer is the one drawn there", () => {
  const v = { fromDay: day(from), pxPerDay: 10, scrollLeft: 30 };
  const buckets = [
    { startDay: day("2026-01-05"), endDay: day("2026-01-11") },
    { startDay: day("2026-01-12"), endDay: day("2026-01-18") },
  ];
  const second = bucketRect(buckets[1], v);
  assert.equal(bucketAt(buckets, second.x + 1, v), 1);
  assert.equal(bucketAt(buckets, second.x - 1, v), 0, "a pixel left of it is the week before");
  assert.equal(bucketAt(buckets, second.x + second.w + 1, v), -1, "past the last bucket is nothing");
});

test("⛔ a stack is the peak day's rows, in sheet order, summing to the peak", () => {
  const segs = stackSegments(
    {
      rows: [
        { rowId: "b", personDays: 4, atPeak: 50 },
        { rowId: "a", personDays: 1, atPeak: 100 },
        { rowId: "c", personDays: 2, atPeak: 0 },
      ],
    },
    ["a", "b", "c"],
  );
  assert.deepEqual(segs, [
    { rowId: "a", from: 0, to: 100 },
    { rowId: "b", from: 100, to: 150 },
  ], "row c is not on the peak day, so it is not in the stack");
  // The FIRST row in sheet order sorts first wherever it arrives (mutation sweep 2026-10-06).
  const rows = [{ rowId: "a", personDays: 1, atPeak: 100 }, { rowId: "b", personDays: 1, atPeak: 50 }, { rowId: "d", personDays: 1, atPeak: 30 }];
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const segs3 = stackSegments({ rows: order.map((i) => rows[i]!) }, ["a", "b", "d"]);
    assert.deepEqual(segs3.map((s) => s.rowId), ["a", "b", "d"], `arriving as ${order.map((i) => rows[i]!.rowId).join("")}`);
  }
});

test("⚠ the scale holds one full-time unit at least, with headroom over the highest bar or capacity", () => {
  const r = (n: number) => Math.round(n * 1000) / 1000;
  assert.equal(r(chartMax([], [])), 115);
  assert.equal(r(chartMax([200, 50], [100])), 230);
  assert.equal(r(chartMax([40], [300])), 345, "a crew of three: its capacity sets the scale");
  assert.equal(yOf(0, 200, 10, 110), 110);
  assert.equal(yOf(200, 200, 10, 110), 10);
  assert.equal(yOf(100, 200, 10, 110), 60);
});
