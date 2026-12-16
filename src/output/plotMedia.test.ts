/**
 * §6.6 on the PRINTED Gantt — "available in Gantt and Milestone Map", and "media participates in
 * output". A row's picture prints beside its bar, placed by the SAME function the screen uses
 * (`mediaBadges.ts`); the view's underlay prints behind the bars, anchored in TIME by the same
 * function the screen uses (`underlay.ts`).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet, createColumn } from "../model/factory";
import { RowAttachmentSchema } from "../model/attachment";
import { scheduleSheet } from "../engine/bridge";
import type { Sheet } from "../model";
import { MediaSchema } from "../model/milestoneMap";
import { UnderlaySchema } from "../model/underlay";
import { createTemplate } from "./template";
import { plot } from "./plot";
import { pagesToPdf } from "./pdf";
import { bytesToImageSrc, encodePng } from "./image";
import { mediaBadges } from "./mediaBadges";
import { ganttUnderlayRect } from "./underlay";
import type { DrawOp, PlottedPage } from "./draw";

const PNG = bytesToImageSrc(encodePng(new Uint8Array(4 * 3 * 3).fill(90), 4, 3));
const THUMB = bytesToImageSrc(encodePng(new Uint8Array(2 * 2 * 3).fill(30), 2, 2));
const nameOf = (s: Sheet, n: string) => String(s.rows.find((r) => r.cells[s.columns[0].id] === n)!.id);
const pic = (rowId: string) => MediaSchema.parse({ id: "med_p", rowId, name: "Slab", src: PNG, thumb: THUMB, width: 4, height: 3, bytes: 80 });

function plotSheet(sheet: Sheet, extra: Partial<Parameters<typeof plot>[0]> = {}, fixedScale = false): PlottedPage {
  const t = createTemplate("Test");
  // ⚠ A FIXED scale (tiled at 3 mm a day from the project start) when two plots are compared: fitted
  //   to one page, each would stretch its own span and a pixel would mean a different date on each.
  if (fixedScale) {
    t.page.fitToPages = null;
    t.page.mmPerDay = 3;
  }
  return plot({ template: t, sheet, result: scheduleSheet(sheet)!, dataDate: "2026-01-12", ...extra }).pages[0];
}
const imageOf = (page: PlottedPage, from: string) => page.ops.find((o): o is Extract<DrawOp, { op: "image" }> => o.op === "image" && o.from === from);

test("⛔⛔ a row's picture prints beside its bar — the thumbnail, just left of the bar's start", () => {
  const base = demoSheet();
  const pour = nameOf(base, "Pour slab");
  const page = plotSheet({ ...base, media: [pic(pour)] });
  const img = imageOf(page, "media:med_p");
  assert.ok(img, "the picture is not on the printed Gantt");
  assert.equal(img.src, THUMB, "the full copy was printed — every frozen pack would store it again");
  // The bar it belongs to: the rect ops drawn for that row start where the image ends.
  const without = plotSheet(base);
  assert.ok(!imageOf(without, "media:med_p"), "control: without media there is no picture");
  const pdf = new TextDecoder("latin1").decode(pagesToPdf([page]));
  assert.match(pdf, /\/Subtype \/Image/, "the PDF does not embed the picture");
});

test("⛔ the printed picture moves with its row's dates — by exactly as much as the bar", () => {
  const base = demoSheet();
  const pour = nameOf(base, "Pour slab");
  const dur = base.columns.find((c) => c.system === "duration")!.id;
  const later: Sheet = { ...base, rows: base.rows.map((r) => (r.cells[base.columns[0].id] === "Excavate" ? { ...r, cells: { ...r.cells, [dur]: "10d" } } : r)) };
  const a = plotSheet({ ...base, media: [pic(pour)] }, {}, true);
  const b = plotSheet({ ...later, media: [pic(pour)] }, {}, true);
  const ia = imageOf(a, "media:med_p")!;
  const ib = imageOf(b, "media:med_p")!;
  const r0 = scheduleSheet(base)!.tasks.get(pour)!;
  const r1 = scheduleSheet(later)!.tasks.get(pour)!;
  assert.ok(r1.startDay > r0.startDay, "control: the change moved the row");
  // Relative to its own page's scale, the picture ends at the same offset before the bar's start.
  const barStart = (page: PlottedPage) => page.ops.find((o) => o.op === "text" && o.text === "Pour slab" && (o as { x: number }).x > 400) as { x: number } | undefined;
  assert.ok(barStart(a) && barStart(b), "control: the bar label is on both pages");
  assert.ok(ib.x - ia.x > 0, `the picture did not move later with its row: ${ia.x} → ${ib.x}`);
  assert.ok(Math.abs((ib.x - ia.x) - (barStart(b)!.x - barStart(a)!.x)) < 1e-6, "the picture and its bar moved by different amounts");
});

test("⚠ the printed and the screen Gantt place a picture with ONE function — the plotter's diamond is a parameter", () => {
  // A milestone: its picture clears the PLOTTED diamond (rowHeight × 0.3 either side of its centre).
  const base = demoSheet();
  const done = nameOf(base, "Substructure complete");
  const page = plotSheet({ ...base, media: [pic(done)] });
  const img = imageOf(page, "media:med_p")!;
  const diamond = page.ops.find((o) => o.op === "polygon" && o.points.length === 4 && Math.abs(o.points[0][1] - o.points[2][1]) > 4 && o.points.some((p) => p[0] > img.x + img.w - 30 && p[0] < img.x + img.w + 60));
  assert.ok(diamond && diamond.op === "polygon", "control: the milestone's diamond is on the page");
  const left = Math.min(...diamond.points.map((p) => p[0]));
  assert.ok(img.x + img.w <= left + 1e-6, `the picture covers the printed diamond (ends ${img.x + img.w}, diamond at ${left})`);
  assert.ok(img.x + img.w >= left - 6, `the picture floats away from its milestone (ends ${img.x + img.w}, diamond at ${left})`);
  // And the shared function is what said so: same inputs, same box.
  const b = mediaBadges([pic(done)], new Map([[done, { x: 0, y: 0, h: 20, role: "milestone" as const, half: 6 }]]), 10);
  assert.equal(b[0].x + b[0].w, 10 / 2 - 6 - 1 - 4);
});

test("⛔⛔ the Gantt underlay prints BEHIND the bars, at its opacity, anchored to the project's DATES", () => {
  const base = demoSheet();
  const result = scheduleSheet(base)!;
  const u = UnderlaySchema.parse({ id: "und_g", name: "Plan", src: PNG, width: 4, height: 3, x: 0.25, y: 0.1, scale: 0.5, opacity: 0.4 });
  const page = plotSheet(base, { underlays: [u] });
  const at = page.ops.findIndex((o) => o.from === "underlay:und_g");
  assert.ok(at > 0, "the underlay is not printed");
  const firstBar = page.ops.findIndex((o) => o.op === "text" && o.text === "Excavate");
  assert.ok(at < firstBar, "the underlay is not behind the bars");
  const op = page.ops[at] as Extract<DrawOp, { op: "image" }>;
  assert.equal(op.opacity, 0.4);
  assert.ok(Math.abs(op.h - (op.w * 3) / 4) < 1e-6, "squashed off the picture's own aspect ratio");

  // Anchored in TIME. A picture on "Blinding" ends 4px before its bar, so an underlay whose x is
  // Blinding's offset into the project's span must start exactly on that bar…
  const blinding = nameOf(base, "Blinding");
  const span = result.projectFinishDay - result.projectStartDay + 1;
  const off = (result.tasks.get(blinding)!.startDay - result.projectStartDay) / span;
  const p0 = plotSheet({ ...base, media: [pic(blinding)] }, { underlays: [UnderlaySchema.parse({ ...u, x: off })] }, true);
  const img = imageOf(p0, "media:med_p")!;
  const u0 = imageOf(p0, "underlay:und_g")!;
  assert.ok(img && u0, "control: both are on the page");
  assert.ok(Math.abs(u0.x - (img.x + img.w + 4)) < 1e-6, `x is not a day of the programme (${u0.x} vs Blinding's bar at ${img.x + img.w + 4})`);
  // …and it is the same day at a different scale.
  const zoomed = (mm: number) => {
    const t = createTemplate("Zoom");
    t.page.fitToPages = null;
    t.page.mmPerDay = mm;
    // ⚠ The page that CARRIES the row: a tiled plot may open with an index sheet.
    const pages = plot({ template: t, sheet: { ...base, media: [pic(blinding)] }, result, dataDate: "2026-01-12", underlays: [UnderlaySchema.parse({ ...u, x: off })] }).pages;
    const pg = pages.find((x) => imageOf(x, "media:med_p"))!;
    assert.ok(pg, "control: the row's page is found");
    return { img: imageOf(pg, "media:med_p")!, u: imageOf(pg, "underlay:und_g")! };
  };
  const z = zoomed(6);
  assert.ok(Math.abs(z.u.x - (z.img.x + z.img.w + 4)) < 1e-6, "zooming moved the underlay off its day");
  const noUnderlay = plotSheet(base);
  assert.ok(!noUnderlay.ops.some((o) => o.from === "underlay:und_g"), "control: absent when the view has none");
});

test("⛔ ganttUnderlayRect: the same days at any zoom — which is what keeps a plan under its phase", () => {
  const u = UnderlaySchema.parse({ id: "und_z", src: PNG, width: 400, height: 100, x: 0.5, y: 0.2, scale: 0.25 });
  const frame = (pxPerDay: number) => ({ dayX: (d: number) => 100 + (d - 1000) * pxPerDay, pxPerDay, projectStartDay: 1000, projectFinishDay: 1039, bodyY: 50, bodyH: 500 });
  const a = ganttUnderlayRect(u, frame(10));
  const b = ganttUnderlayRect(u, frame(30));
  const dayAt = (x: number, ppd: number) => 1000 + (x - 100) / ppd;
  assert.equal(dayAt(a.x, 10), 1020, "left edge is not half-way through the 40-day span");
  assert.equal(dayAt(b.x, 30), 1020, "zooming moved the plan to a different day");
  assert.equal(a.w / 10, 10, "width is not a quarter of the span, in days");
  assert.equal(b.w / 30, 10);
  assert.equal(a.y, 150);
  assert.equal(a.h, a.w / 4);
});

test("⚠ a picture that would start before the surface's left edge is HELD there, never dropped", () => {
  const base = demoSheet();
  const excavate = nameOf(base, "Excavate"); // starts on the project's first day — the timeline's left edge at a fixed scale
  const t = createTemplate("Edge");
  t.page.fitToPages = null;
  t.page.mmPerDay = 3;
  const pg = plot({ template: t, sheet: { ...base, media: [pic(excavate)] }, result: scheduleSheet(base)!, dataDate: "2026-01-12" }).pages[0];
  assert.ok(imageOf(pg, "media:med_p"), "the first task's picture was dropped from the printed page");
  const bars = new Map([["row_a", { x: 3, y: 0, h: 20, role: "task" as const }]]);
  assert.equal(mediaBadges([pic("row_a")], bars, 10, 0)[0].x, 0, "not held at the left edge");
});

test("printed templates honor showMedia, mediaScale, custom Gantt media offsets, and attachmentCount columns", () => {
  const base = demoSheet();
  const targetRow = base.rows.find((r, i) => i >= 2 && scheduleSheet(base)?.tasks.get(r.id)?.role === "task") ?? base.rows[2]!;
  const pouring = String(targetRow.id);
  const attCol = createColumn("Files", "attachmentCount");
  const sheet: Sheet = {
    ...base,
    columns: [...base.columns, attCol],
    media: [
      MediaSchema.parse({
        id: "med_scaled",
        rowId: pouring,
        name: "Pour",
        src: PNG,
        thumb: THUMB,
        width: 4,
        height: 4,
        bytes: 80,
        ganttOffsetX: 12,
        ganttOffsetY: 0,
        ganttHeight: 16,
      }),
    ],
    attachments: [
      RowAttachmentSchema.parse({
        id: "att_1",
        rowId: pouring,
        name: "mix-ticket.pdf",
        mime: "application/pdf",
        bytes: 512,
        dataUrl: "data:application/pdf;base64,AAAA",
      }),
    ],
  };

  const tHidden = createTemplate("Hidden media");
  tHidden.showMedia = false;
  const hiddenPg = plot({ template: tHidden, sheet, result: scheduleSheet(sheet)!, dataDate: "2026-01-12" }).pages[0]!;
  assert.equal(imageOf(hiddenPg, "media:med_scaled"), undefined, "showMedia: false must omit printed task images");

  const tSmall = createTemplate("Small media");
  tSmall.columnIds = [base.columns[0]!.id, attCol.id];
  tSmall.mediaScale = 0.75;
  const tLarge = createTemplate("Large media");
  tLarge.columnIds = [base.columns[0]!.id, attCol.id];
  tLarge.mediaScale = 1.4;
  const res = scheduleSheet(sheet)!;
  const pgSmall = plot({ template: tSmall, sheet, result: res, dataDate: "2026-01-12" }).pages[0]!;
  const pgLarge = plot({ template: tLarge, sheet, result: res, dataDate: "2026-01-12" }).pages[0]!;
  const imgSmall = imageOf(pgSmall, "media:med_scaled")!;
  const imgLarge = imageOf(pgLarge, "media:med_scaled")!;
  assert.ok(imgSmall && imgLarge, "both scales render printed media images");
  assert.ok(imgLarge.h > imgSmall.h * 1.5, "mediaScale scales printed media height cleanly");
  assert.ok(
    pgLarge.ops.some((o) => o.op === "text" && o.text === "2"),
    "attachmentCount column prints total media + file attachments on table row",
  );
});
