/**
 * File ▸ Export ▸ Gantt as PNG… — what each choice SENDS to the action, and what it refuses.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_FORM, formParams, type GanttImageForm } from "./ganttImageForm";
import { MAX_IMAGE_SCALE, MAX_IMAGE_WIDTH, MIN_IMAGE_SCALE, MIN_IMAGE_WIDTH } from "../output/ganttImage";

const send = (patch: Partial<GanttImageForm>) => formParams({ ...DEFAULT_FORM, ...patch });

test("the default is 1920 wide, the dates on screen, the view's rows, names only, light", () => {
  assert.deepEqual(send({}), { params: { range: "visible", rows: "view", grid: false, theme: "light", titleBlock: false, width: 1920 } });
});

test("each preset sends its width; custom sends the typed one; scale sends a scale and NO width", () => {
  for (const w of ["1280", "1920", "3840"] as const) assert.equal((send({ size: w }) as { params: { width: number } }).params.width, Number(w));
  assert.equal((send({ size: "custom", customWidth: "2400" }) as { params: { width: number } }).params.width, 2400);
  const s = send({ size: "scale", scale: "1.5" }) as { params: Record<string, unknown> };
  assert.equal(s.params.scale, 1.5);
  assert.ok(!("width" in s.params), "a width would win over the scale and silently ignore it");
});

test("range, rows, grid, colours and title block are passed as chosen", () => {
  const p = send({ range: "custom", from: "2026-01-05", to: "2026-02-06", rows: "all", grid: true, theme: "app", titleBlock: true }) as { params: Record<string, unknown> };
  assert.deepEqual(p.params, { range: "custom", from: "2026-01-05", to: "2026-02-06", rows: "all", grid: true, theme: "app", titleBlock: true, width: 1920 });
  assert.ok(!("from" in (send({ range: "programme", from: "2026-01-05" }) as { params: Record<string, unknown> }).params), "dates only travel with a custom range");
});

test("an impossible choice is refused with a sentence, not sent", () => {
  assert.ok("error" in send({ size: "custom", customWidth: "100" }));
  assert.ok("error" in send({ size: "custom", customWidth: "1920.5" }));
  assert.ok("error" in send({ size: "scale", scale: "20" }));
  assert.ok("error" in send({ range: "custom", from: "2026-02-06", to: "2026-01-05" }));
  assert.ok("error" in send({ range: "custom", from: "", to: "2026-01-05" }));
});

test("every limit is INCLUSIVE — the end values are sent, one step past them is refused", () => {
  // Mutation sweep 2026-10-06: the bounds were only ever tested from well outside.
  const width = (w: number) => send({ size: "custom", customWidth: String(w) });
  assert.deepEqual((width(MIN_IMAGE_WIDTH) as { params: { width: number } }).params.width, MIN_IMAGE_WIDTH);
  assert.deepEqual((width(MAX_IMAGE_WIDTH) as { params: { width: number } }).params.width, MAX_IMAGE_WIDTH);
  assert.ok("error" in width(MIN_IMAGE_WIDTH - 1));
  assert.ok("error" in width(MAX_IMAGE_WIDTH + 1));
  const scale = (x: number) => send({ size: "scale", scale: String(x) });
  assert.equal((scale(MIN_IMAGE_SCALE) as { params: { scale: number } }).params.scale, MIN_IMAGE_SCALE);
  assert.equal((scale(MAX_IMAGE_SCALE) as { params: { scale: number } }).params.scale, MAX_IMAGE_SCALE);
  assert.ok("error" in scale(MIN_IMAGE_SCALE - 0.01));
  assert.ok("error" in scale(MAX_IMAGE_SCALE + 0.01));
  // A one-day custom range — it starts and ends on the same day.
  const day = send({ range: "custom", from: "2026-01-05", to: "2026-01-05" }) as { params: Record<string, unknown> };
  assert.equal(day.params.from, "2026-01-05");
  assert.equal(day.params.to, "2026-01-05");
});
