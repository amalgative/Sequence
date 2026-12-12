/**
 * The timeline's wheel gestures — `wheelZoom.ts`, ruled 2026-10-03.
 *
 * ⚠ Each claim here was proved by breaking the line it is about and watching it go red
 * (`tools/mutation-control.mjs`).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LINE_PX,
  MAX_ZOOM_PX_PER_EVENT,
  panPixels,
  panTo,
  wheelIntent,
  wheelPixels,
  wheelZoomFactor,
  zoomAt,
  ZOOM_PER_PX,
} from "./wheelZoom";
import { MAX_PX_PER_DAY, MIN_PX_PER_DAY, ZOOM_STEP } from "./hitTest";
import { buildTimescale } from "./timescale";

const mods = { ctrlKey: false, metaKey: false, shiftKey: false };

test("which gesture: Ctrl or Cmd zooms (a pinch arrives as Ctrl), Shift pans, plain scrolls rows", () => {
  assert.equal(wheelIntent({ ...mods }), "scroll");
  assert.equal(wheelIntent({ ...mods, ctrlKey: true }), "zoom");
  assert.equal(wheelIntent({ ...mods, metaKey: true }), "zoom");
  assert.equal(wheelIntent({ ...mods, shiftKey: true }), "pan");
  assert.equal(wheelIntent({ ...mods, ctrlKey: true, shiftKey: true }), "zoom", "the stronger request wins");
});

test("⚠ wheel deltas normalise to PIXELS — a Firefox notch (3 lines) is not 1/30th of a Chromium one", () => {
  assert.equal(wheelPixels(100, 0), 100);
  assert.equal(wheelPixels(3, 1), 3 * LINE_PX);
  assert.equal(wheelPixels(1, 2, 600), 600);
  // The factor follows the normalisation: three lines zoom like 48 px, not like 3.
  assert.equal(wheelZoomFactor({ deltaY: 3, deltaMode: 1 }), wheelZoomFactor({ deltaY: 48, deltaMode: 0 }));
  assert.notEqual(wheelZoomFactor({ deltaY: 3, deltaMode: 1 }), wheelZoomFactor({ deltaY: 3, deltaMode: 0 }));
});

test("wheel UP (negative deltaY) zooms IN, down zooms out, and nothing is nothing", () => {
  assert.ok(wheelZoomFactor({ deltaY: -10, deltaMode: 0 }) > 1);
  assert.ok(wheelZoomFactor({ deltaY: 10, deltaMode: 0 }) < 1);
  assert.equal(wheelZoomFactor({ deltaY: 0, deltaMode: 0 }), 1);
});

test("⚠⚠ a MOUSE notch is one button step; a trackpad's small deltas stay proportional (smooth)", () => {
  // A Chromium notch is ~100 px. Clamped, it zooms about as far as the + button.
  const notch = 1 / wheelZoomFactor({ deltaY: 100, deltaMode: 0 });
  assert.ok(Math.abs(notch - ZOOM_STEP) < 0.05, `a notch zoomed ×${notch.toFixed(3)}, the button ×${ZOOM_STEP}`);
  assert.equal(wheelZoomFactor({ deltaY: 100, deltaMode: 0 }), wheelZoomFactor({ deltaY: 1000, deltaMode: 0 }), "clamped");
  // Twenty 2-px pinch deltas compound to exactly one 40-px delta — no stepping, no loss.
  const many = Array.from({ length: 20 }, () => wheelZoomFactor({ deltaY: -2, deltaMode: 0 })).reduce((a, b) => a * b, 1);
  assert.ok(Math.abs(many - wheelZoomFactor({ deltaY: -MAX_ZOOM_PX_PER_EVENT, deltaMode: 0 })) < 1e-9);
  // And a small delta is small: one pinch tick moves the zoom by about 2%, not a whole step.
  assert.ok(Math.abs(wheelZoomFactor({ deltaY: -2, deltaMode: 0 }) - Math.exp(2 * ZOOM_PER_PX)) < 1e-12);
});

test("⛔⛔ zoom is ANCHORED: the day under the pointer is the day under it afterwards", () => {
  // Day offset under the pointer, before and after, at many zooms, scrolls and pointer positions.
  for (const pxPerDay of [0.5, 3, 14, 60, 200]) {
    for (const scrollLeft of [0, 137, 2400]) {
      for (const pointerX of [0, 250, 913]) {
        for (const factor of [1.3, 0.7, 2.5]) {
          const z = zoomAt({ pxPerDay, scrollLeft, pointerX, factor, min: 0.01, max: 10_000 });
          const dayBefore = (scrollLeft + pointerX) / pxPerDay;
          const dayAfter = (z.scrollLeft + pointerX) / z.pxPerDay;
          if (z.scrollLeft === 0 && dayBefore * z.pxPerDay < pointerX) continue; // the left edge, below
          assert.ok(Math.abs(dayAfter - dayBefore) < 1e-9, `px ${pxPerDay} scroll ${scrollLeft} at ${pointerX} ×${factor}: ${dayBefore} → ${dayAfter}`);
          assert.ok(Math.abs(z.pxPerDay - pxPerDay * factor) < 1e-9, "the scale changed by the factor");
        }
      }
    }
  }
});

test("a worked case: 14 px/day, scrolled 700, pointer at 300 → day 71.43 stays at 300 when doubled", () => {
  const z = zoomAt({ pxPerDay: 14, scrollLeft: 700, pointerX: 300, factor: 2 });
  assert.equal(z.pxPerDay, 28);
  assert.ok(Math.abs(z.anchorDays - 1000 / 14) < 1e-12);
  assert.ok(Math.abs(z.scrollLeft - (1000 / 14) * 28 + 300) < 1e-9);
  assert.equal(z.scrollLeft, 1700);
});

test("zoom clamps to the SAME bounds as the buttons, and the anchor still holds at the bound", () => {
  const hi = zoomAt({ pxPerDay: 200, scrollLeft: 5000, pointerX: 400, factor: 5 });
  assert.equal(hi.pxPerDay, MAX_PX_PER_DAY);
  assert.ok(Math.abs((hi.scrollLeft + 400) / hi.pxPerDay - 5400 / 200) < 1e-9);
  const lo = zoomAt({ pxPerDay: 0.5, scrollLeft: 0, pointerX: 0, factor: 0.01 });
  assert.equal(lo.pxPerDay, MIN_PX_PER_DAY);
});

test("⚠ at the left edge the scroll cannot go negative — the one place the anchor slides", () => {
  const z = zoomAt({ pxPerDay: 14, scrollLeft: 0, pointerX: 300, factor: 0.5 });
  assert.equal(z.scrollLeft, 0);
});

test("⚠⚠ the header tiers follow a wheel zoom: days → months → years", () => {
  // The tiers are chosen from px/day (`timescale.ts`), so a run of wheel-out events must walk them.
  let px = 60;
  const seen: string[] = [];
  for (let i = 0; i < 40; i++) {
    const ts = buildTimescale("2026-01-01", "2028-12-31", px, null);
    const pair = `${ts.upper.unit}/${ts.lower.unit}`;
    if (seen[seen.length - 1] !== pair) seen.push(pair);
    px = zoomAt({ pxPerDay: px, scrollLeft: 0, pointerX: 0, factor: wheelZoomFactor({ deltaY: 100, deltaMode: 0 }) }).pxPerDay;
  }
  assert.equal(seen[0], "week/day", `started on days (${seen.join(" → ")})`);
  assert.ok(seen.includes("quarter/month"), `reached months (${seen.join(" → ")})`);
  assert.ok(seen[seen.length - 1]!.startsWith("year/"), `ended on years (${seen.join(" → ")})`);
  assert.equal(px, MIN_PX_PER_DAY, "and stopped at the floor");
});

test("Shift+wheel pans by the dominant axis, normalised, inside the content", () => {
  assert.equal(panPixels({ deltaX: 0, deltaY: 120, deltaMode: 0 }), 120);
  assert.equal(panPixels({ deltaX: -90, deltaY: 0, deltaMode: 0 }), -90, "macOS turns Shift+wheel into deltaX");
  // A tie goes to the vertical wheel (mutation sweep 2026-10-06).
  assert.equal(panPixels({ deltaX: 40, deltaY: -40, deltaMode: 0 }), -40);
  assert.equal(panPixels({ deltaX: 0, deltaY: 3, deltaMode: 1 }), 3 * LINE_PX);
  assert.equal(panTo(500, 120, 2000), 620);
  assert.equal(panTo(50, -120, 2000), 0);
  assert.equal(panTo(1950, 120, 2000), 2000);
  assert.equal(panTo(0, 120, -10), 0, "content narrower than the viewport cannot pan");
});
