import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTemplate } from "./template";
import { plot } from "./plot";
import { scheduleSheet } from "../engine/bridge";
import { demoSheet } from "../model/factory";
import { regionHandles, moveRegion } from "../ui/output/regions";
import { moveAnchor } from "../ui/output/drag";
import { resolveAnchor, type AnchorContext } from "./annotation";
import { clearCustomFonts, customFontNames, faceLibrary, registerCustomFont } from "./faceStore";

afterEach(() => {
  clearCustomFonts();
});

test("titleBlockPosition and legendPosition swap band Y coordinates cleanly without overlap", () => {
  const sheet = demoSheet();
  const result = scheduleSheet(sheet)!;
  const swapped = {
    ...createTemplate("Swapped Bands"),
    showTitleBlock: true,
    titleBlockPosition: "bottom" as const,
    showLegend: true,
    legendPosition: "top" as const,
  };
  const out = plot({
    template: swapped,
    sheet,
    result,
    today: "2026-01-12",
  });
  const frame = out.anchors[0]!;
  const ops = out.pages[0]!.ops;

  // Legend swatch rect should appear above contentY (in [contentY - legendHeightPx, contentY])
  const taskSwatch = ops.find((op) => op.op === "rect" && op.y >= frame.contentY - frame.legendHeightPx && op.y < frame.contentY && op.w < 30);
  assert.ok(taskSwatch, "legend swatches should sit above contentY when legendPosition is top");

  // Title text should appear below bodyY + bodyH when titleBlockPosition is bottom
  const titleText = ops.find((op) => op.op === "text" && op.text.includes(sheet.name || "Schedule"));
  assert.ok(titleText && titleText.op === "text", "title block text should exist");
  assert.ok(titleText.y > frame.bodyY + frame.bodyH, "bottom title block text must sit below plot body");
});

test("regionHandles and moveRegion flip drag direction signs when bands are re-docked", () => {
  const swapped = {
    ...createTemplate("Swapped Regions"),
    showTitleBlock: true,
    titleBlockPosition: "bottom" as const,
    showLegend: true,
    legendPosition: "top" as const,
  };
  const frame: AnchorContext = {
    contentX: 100,
    contentY: 90,
    contentWidth: 1000,
    contentHeight: 740,
    bodyY: 190,
    bodyH: 580,
    mmToPx: 10,
    xOfDay: () => null,
    rowAt: () => null,
    pageIndex: 1,
    splitX: 520,
    titleHeightPx: 60,
    legendHeightPx: 40,
  };

  const handles = regionHandles(frame, swapped);
  const titleHandle = handles.find((h) => h.id === "titleBlock")!;
  const legendHandle = handles.find((h) => h.id === "legend")!;
  assert.ok(titleHandle.y > frame.bodyY + frame.bodyH - 10, "bottom title handle sits at bottom band top edge");
  assert.ok(Math.abs(legendHandle.y - (frame.contentY - 4)) <= 1, "top legend handle sits at contentY");

  // Bottom title block: dragging UP (dy = -20) grows height from 60px (6mm) to 80px (8mm)
  const titleGrow = moveRegion("titleBlock", { dx: 0, dy: -20 }, frame, swapped)!;
  assert.equal(titleGrow.patch.titleBlockHeightMm, 8);

  // Top legend: dragging DOWN (dy = +20) grows height from 40px (4mm) to 60px (6mm)
  const legendGrow = moveRegion("legend", { dx: 0, dy: 20 }, frame, swapped)!;
  assert.equal(legendGrow.patch.legendHeightMm, 6);
});

test("callout arrow tip anchor moves accurately via moveAnchor", () => {
  const frame: AnchorContext = {
    contentX: 100,
    contentY: 50,
    contentWidth: 1000,
    contentHeight: 800,
    bodyY: 150,
    bodyH: 600,
    mmToPx: 10,
    xOfDay: () => null,
    rowAt: () => null,
    pageIndex: 1,
    splitX: 520,
    titleHeightPx: 60,
    legendHeightPx: 40,
  };
  const startTip = { kind: "page" as const, x: 0.4, y: 0.5, onPage: null };
  const resolvedBefore = resolveAnchor(startTip, frame)!;
  const moved = moveAnchor(startTip, { dx: 100, dy: -80 }, frame)!;
  const resolvedAfter = resolveAnchor(moved.anchor, frame)!;
  assert.ok(Math.abs(resolvedAfter.x - (resolvedBefore.x + 100)) < 0.01);
  assert.ok(Math.abs(resolvedAfter.y - (resolvedBefore.y - 80)) < 0.01);
});

test("registerCustomFont validates TrueType bytes and exposes uploaded families to faceLibrary", () => {
  const bad = registerCustomFont("Broken.ttf", new Uint8Array([1, 2, 3, 4]));
  assert.equal(bad.ok, false);

  const bytes = new Uint8Array(readFileSync("public/fonts/LiberationSans-Regular.ttf"));
  const good = registerCustomFont("BrandSans.ttf", bytes);
  assert.deepEqual(good, { ok: true, name: "BrandSans" });
  assert.deepEqual(customFontNames(), ["BrandSans"]);
  assert.ok(faceLibrary().resolve("BrandSans"), "uploaded custom family should resolve in faceLibrary");
});

test("showQrReviewLink stamps vector QR review badge in title block for safe http(s) URLs only", () => {
  const sheet = demoSheet();
  const result = scheduleSheet(sheet)!;

  const baseTpl = { ...createTemplate("QR Off"), showTitleBlock: true, showQrReviewLink: false };
  const off = plot({ template: baseTpl, sheet, result, today: "2026-01-12", qrReviewUrl: "https://sequence.amalgative.com/open/resource?kind=sequence_room&id=r1" });
  assert.equal(off.pages[0]!.ops.some((op) => op.op === "text" && op.text === "Review"), false);

  const onTpl = { ...createTemplate("QR On"), showTitleBlock: true, showQrReviewLink: true };
  const on = plot({ template: onTpl, sheet, result, today: "2026-01-12", qrReviewUrl: "https://sequence.amalgative.com/open/resource?kind=sequence_room&id=r1" });
  const reviewLabel = on.pages[0]!.ops.find((op) => op.op === "text" && op.text === "Review");
  assert.ok(reviewLabel, "expected Review label under vector QR stamp");
  const darkModules = on.pages[0]!.ops.filter((op) => op.op === "rect" && op.fill === "#111827");
  assert.ok(darkModules.length > 50, `expected vector QR module rects, got ${darkModules.length}`);

  const unsafe = plot({ template: onTpl, sheet, result, today: "2026-01-12", qrReviewUrl: "javascript:alert(1)" });
  assert.equal(unsafe.pages[0]!.ops.some((op) => op.op === "text" && op.text === "Review"), false);
});
