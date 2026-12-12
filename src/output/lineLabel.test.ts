/**
 * A date line's label in the timescale band (fixed 2026-10-03: the printed "Data date" label lay on
 * the month's label when the window started on the data date). Pure geometry: each case states the
 * spot the label must take and why, and checks the result is clear of everything by the gap.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { placeLineLabel, type Span } from "./lineLabel";

const clear = (x1: number, width: number, gap: number, obstacles: Span[]) =>
  obstacles.every((o) => x1 + width + gap <= o.x1 || x1 >= o.x2 + gap);

const base = { width: 100, gap: 4, minX: 0, maxX: 1000 };

test("with room, the label goes where it always went — just right of its line", () => {
  assert.equal(placeLineLabel({ ...base, lineX: 300, obstacles: [{ x1: 10, x2: 60 }] }), 304);
});

test("the line at the window's LEFT EDGE, the month label there too: the label moves past the month label", () => {
  // The look-ahead's wall print anchored on the data date: line at 0, "Jan 2026" at 6..70.
  const month = { x1: 6, x2: 70 };
  const x = placeLineLabel({ ...base, lineX: 0, obstacles: [month] });
  assert.equal(x, 74, "right after the month label, clear by the gap");
  assert.ok(clear(x!, base.width, base.gap, [month]));
});

test("a line just before a cell boundary: the label goes LEFT of its line rather than onto the next label", () => {
  const next = { x1: 306, x2: 380 };
  const x = placeLineLabel({ ...base, lineX: 300, obstacles: [next] });
  assert.equal(x, 196, "left of the line, clear of it by the gap");
  assert.ok(clear(x!, base.width, base.gap, [next]));
});

test("at the timeline's RIGHT edge the label is turned to the left of its line, not run off the page", () => {
  assert.equal(placeLineLabel({ ...base, lineX: 950, obstacles: [] }), 846);
});

test("the nearest clear spot wins, and the label may not leave the timeline", () => {
  // Both sides of the line are taken; the gap after the right-hand label is nearer than past the left.
  const obstacles = [{ x1: 150, x2: 290 }, { x1: 305, x2: 340 }];
  const x = placeLineLabel({ ...base, lineX: 300, obstacles });
  assert.equal(x, 344);
  assert.ok(clear(x!, base.width, base.gap, obstacles));
  // With the timeline ending at 400, that spot does not fit; the only room left is before the first label.
  assert.equal(placeLineLabel({ ...base, maxX: 400, lineX: 300, obstacles }), 46);
});

test("CLEAR by the gap, of every obstacle and of its own line — not merely not touching", () => {
  // Right of the line ends 2px short of a label (inside the gap); left of it starts 2px after one.
  // The spots beside the obstacles that remain would straddle the line itself.
  const obstacles = [{ x1: 150, x2: 194 }, { x1: 406, x2: 500 }];
  const x = placeLineLabel({ ...base, lineX: 300, obstacles });
  assert.equal(x, 46, "the only spot clear of both labels and of the line");
  assert.ok(clear(x!, base.width, base.gap, obstacles));
});

test("nowhere clear: null — the plot omits the label rather than overprint", () => {
  assert.equal(placeLineLabel({ ...base, maxX: 150, lineX: 20, obstacles: [{ x1: 10, x2: 140 }] }), null);
});
