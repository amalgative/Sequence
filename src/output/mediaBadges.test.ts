/**
 * §6.6 on the Gantt — "available in Gantt and Milestone Map", and "the anchor is bound to the row,
 * so when the row moves on the timeline the media moves with it". The thumbnail is placed from the
 * BAR, which the engine placed, so moving the bar must move the thumbnail by exactly as much.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { MediaSchema } from "../model/milestoneMap";
import { badgeAt, mediaBadges, type BarPlace } from "./mediaBadges";

const pic = (id: string, rowId: string, width = 40, height = 30) =>
  MediaSchema.parse({ id, rowId, src: "data:image/png;base64,AAAA", thumb: `data:image/png;base64,${id}`, width, height, bytes: 3 });

test("⛔ a thumbnail sits just LEFT of its row's bar, and moves with the bar — never on its own", () => {
  const at = (x: number) => new Map<string, BarPlace>([["row_a", { x, y: 26, h: 26, role: "task" }]]);
  const [a] = mediaBadges([pic("med_1", "row_a")], at(300), 20);
  const [b] = mediaBadges([pic("med_1", "row_a")], at(420), 20);
  assert.ok(a.x + a.w <= 300 && a.x + a.w > 290, `not just left of the bar: ends at ${a.x + a.w}`);
  assert.equal(b.x - a.x, 120, "the bar moved 120px and the picture did not follow it");
  assert.equal(a.y, b.y);
  assert.equal(a.src, "data:image/png;base64,med_1", "the thumbnail, not the full copy, is what the row draws");
});

test("⚠ a milestone's thumbnail clears its diamond AND hugs it — the diamond is centred on its day", () => {
  // Zoomed in (60px a day), where "the start of the day" and "the diamond" are far apart.
  const bars = new Map<string, BarPlace>([["row_m", { x: 300, y: 0, h: 26, role: "milestone" }]]);
  const [m] = mediaBadges([pic("med_m", "row_m")], bars, 60);
  // The diamond spans centre ± 6: 330 ± 6 → its left point is at 324.
  const right = m.x + m.w;
  assert.ok(right <= 324, `the thumbnail covers the diamond: ends at ${right}`);
  assert.ok(right >= 316, `the thumbnail floats a day-width away from its milestone: ends at ${right}`);
});

test("⚠ a second picture on one row goes further left; a row with no bar draws none; a click finds the right one", () => {
  const bars = new Map<string, BarPlace>([["row_a", { x: 300, y: 0, h: 26, role: "task" }]]);
  const out = mediaBadges([pic("med_1", "row_a"), pic("med_2", "row_a"), pic("med_3", "row_gone")], bars, 20);
  assert.deepEqual(out.map((b) => b.id), ["med_1", "med_2"]);
  assert.ok(out[1].x + out[1].w < out[0].x, "the two overlap");
  assert.equal(badgeAt(out, out[1].x + 1, out[1].y + 1)?.id, "med_2");
  assert.equal(badgeAt(out, 299 + 50, 10), null);
  // A panorama is capped rather than swallowing the timeline.
  const [wide] = mediaBadges([pic("med_w", "row_a", 1000, 100)], bars, 20);
  assert.ok(wide.w <= wide.h * 1.8 + 1e-9);
});

/* ── the 0.6.x sweep: each test sits ON the boundary a surviving mutant moved ── */

test("⚠ the thumbnail is the row's height less six, and ends GAP px before the bar or the diamond's left point", () => {
  const [t] = mediaBadges([pic("med_t", "row_t", 30, 30)], new Map<string, BarPlace>([["row_t", { x: 300, y: 0, h: 26, role: "task" }]]), 20);
  assert.equal(t.h, 20);
  assert.equal(t.x + t.w, 296, "a bar's thumbnail ends four px before the bar");
  const [m] = mediaBadges([pic("med_m", "row_m", 30, 30)], new Map<string, BarPlace>([["row_m", { x: 300, y: 0, h: 26, role: "milestone", half: 6 }]]), 20);
  // Centre 310, left point 304, one px of clearance, then the gap: 303 − 4.
  assert.equal(m.x + m.w, 299);
});

test("⚠ badgeAt: every edge of a badge is inside it, the FIRST badge can be hit, and a point past one edge is not", () => {
  const b = { id: "med_1", rowId: "row_a", x: 100, y: 10, w: 20, h: 16, src: "" };
  const c = { ...b, id: "med_2", x: 200 };
  const list = [b, c];
  for (const [x, y] of [[100, 18], [120, 18], [110, 10], [110, 26]]) assert.equal(badgeAt(list, x, y)?.id, "med_1", `(${x}, ${y}) is on an edge`);
  for (const [x, y] of [[99, 18], [121, 18], [110, 9], [110, 27], [150, 18], [110, 60], [60, 18]]) assert.equal(badgeAt(list, x, y), null, `(${x}, ${y}) is outside`);
});

test("mediaBadges respects scale factor and custom ganttOffsetX / ganttOffsetY / ganttHeight", () => {
  const bars = new Map<string, BarPlace>([["row_a", { x: 300, y: 20, h: 26, role: "task" }]]);
  const scaled = mediaBadges([pic("med_s", "row_a", 40, 40)], bars, 20, 0, 1.5);
  assert.equal(scaled[0]!.h, 30);

  const custom = MediaSchema.parse({
    id: "med_c",
    rowId: "row_a",
    src: "data:image/png;base64,AAAA",
    width: 40,
    height: 40,
    bytes: 3,
    ganttOffsetX: 25,
    ganttOffsetY: -6,
    ganttHeight: 44,
  });
  const [placed] = mediaBadges([custom], bars, 20);
  const [baseline] = mediaBadges([pic("med_b", "row_a", 40, 40)], bars, 20);
  assert.equal(placed.h, 44);
  assert.ok(placed.x > baseline.x);
});
