import { test } from "node:test";
import assert from "node:assert/strict";
import { createKanbanSheet } from "../model/factory";
import { MediaSchema } from "../model/milestoneMap";
import { MoodboardConnectorSchema, MoodboardLayoutSchema, MoodboardShapeSchema, MoodboardStrokeSchema } from "../model/moodboard";
import { PROJECT_PRESETS } from "../model/projectPresets";
import { bytesToImageSrc, encodePng } from "./image";
import { autoKeyMoodboardSpecs } from "../model/moodboard";
import { moodboardPage, moodboardSectionPages } from "./moodboard";
import { pagesToPdf } from "./pdf";
import { pagesToPptx } from "./pptx";
import { pagesToSvg } from "./svg";

test("moodboardPage plots frames, swatches, embedded PNGs, and file badges deterministically to SVG and PDF", () => {
  const preset = PROJECT_PRESETS.find((p) => p.id === "preset-mood-board-design")!;
  const sheet = preset.build({ start: "2026-03-02", name: "Studio Concept" }).sheets[0]!;

  // Add an embeddable 2x2 solid RGB PNG media card as well
  const rgb = new Uint8Array([
    46, 125, 50, 46, 125, 50,
    46, 125, 50, 46, 125, 50,
  ]);
  const pngSrc = bytesToImageSrc(encodePng(rgb, 2, 2));
  const firstRow = sheet.rows[0]!;
  sheet.media = [
    ...(sheet.media ?? []).filter((m) => m.rowId !== firstRow.id),
    MediaSchema.parse({
      id: "med_png_test",
      rowId: String(firstRow.id),
      name: "facade-sample.png",
      caption: "",
      src: pngSrc,
      width: 2,
      height: 2,
      bytes: pngSrc.length,
      thumb: pngSrc,
      original: null,
      addedAt: "2026-03-02T00:00:00.000Z",
    }),
  ];

  const svgPage = moodboardPage({
    sheet,
    style: { size: "A3 landscape", family: "sans-serif" },
    embedSvg: true,
  });
  assert.ok(svgPage.ops.some((op) => op.op === "image"), "expected embedded image op for PNG/SVG card");
  assert.ok(svgPage.ops.some((op) => op.op === "text" && op.text.includes("White Oak")), "expected swatch label");
  const svgDocs = pagesToSvg([svgPage]);
  assert.equal(svgDocs.length, 1);
  assert.match(svgDocs[0]!, /<svg/);
  assert.match(svgDocs[0]!, /Studio Concept/);

  const pdfPage = moodboardPage({
    sheet,
    style: { size: "A3 landscape", family: "sans-serif" },
    embedSvg: false,
  });
  const pdfBytes = pagesToPdf([pdfPage]);
  assert.ok(pdfBytes.length > 500, "expected valid non-empty PDF output");
  assert.equal(String.fromCharCode(...pdfBytes.slice(0, 5)), "%PDF-");

  // Sticky note frame + connector with label & arrow plotting across SVG, PDF, PPTX
  const r1 = String(sheet.rows[0]!.id);
  const r2 = String(sheet.rows[1]!.id);
  const r3 = String(sheet.rows[2]!.id);
  sheet.moodboard = {
    ...sheet.moodboard!,
    background: "cork",
    cards: {
      ...sheet.moodboard!.cards,
      [r1]: { ...sheet.moodboard!.cards[r1]!, frame: "sticky", bgColor: undefined },
      [r2]: { ...sheet.moodboard!.cards[r2]!, frame: "blueprint", bgColor: undefined },
      [r3]: { ...sheet.moodboard!.cards[r3]!, frame: "polaroid", bgColor: undefined },
    },
    connectors: [
      MoodboardConnectorSchema.parse({ id: "mbc_test01", fromRowId: r1, toRowId: r2, label: "Sequence", color: "#2e7d32", style: "dashed", arrow: "end" }),
      MoodboardConnectorSchema.parse({ id: "mbc_test02", fromRowId: r2, toRowId: r3, label: "", color: "#dc2626", style: "dotted", arrow: "both" }),
    ],
    strokes: [
      MoodboardStrokeSchema.parse({ id: "mbk_test01", mode: "pen", color: "#1f2937", width: 3, points: [[50, 50], [180, 95], [260, 120]] }),
      MoodboardStrokeSchema.parse({ id: "mbk_test02", mode: "highlighter", color: "#facc15", width: 16, points: [[40, 220], [320, 220]] }),
    ],
    shapes: [
      MoodboardShapeSchema.parse({ id: "mbp_test01", kind: "circle", x: 100, y: 260, w: 96, h: 96, text: "Node", color: "#2e7d32" }),
      MoodboardShapeSchema.parse({ id: "mbp_test02", kind: "text", x: 240, y: 280, w: 180, h: 40, text: "Studio note" }),
    ],
  };
  const v3Page = moodboardPage({ sheet, style: { size: "A3 landscape", family: "sans-serif" }, embedSvg: false });
  assert.ok(v3Page.ops.some((op) => op.op === "image"), "expected PNG image op even when embedSvg=false");
  const isPolyline = (op: (typeof v3Page.ops)[number]): op is Extract<(typeof v3Page.ops)[number], { op: "polyline" }> =>
    op.op === "polyline";
  const endLines = v3Page.ops.filter(isPolyline).filter((op) => op.from === "conn:mbc_test01");
  assert.equal(endLines.length, 1);
  assert.deepEqual(endLines[0]!.dash, [6, 4]);
  assert.equal(endLines[0]!.arrow, true);
  const bothLines = v3Page.ops.filter(isPolyline).filter((op) => op.from === "conn:mbc_test02");
  assert.ok(bothLines.length === 2, "arrow='both' must emit reversed head + forward head");
  assert.deepEqual(bothLines[0]!.dash, [2, 3]);
  const penOps = v3Page.ops.filter(isPolyline).filter((op) => op.from === "stroke:mbk_test01");
  const hiOps = v3Page.ops.filter(isPolyline).filter((op) => op.from === "stroke:mbk_test02");
  assert.equal(penOps.length, 1);
  assert.equal(penOps[0]!.layer, "annotations");
  assert.equal(hiOps.length, 1);
  assert.ok((hiOps[0]!.opacity ?? 1) < 0.5);
  assert.ok(v3Page.ops.some((op) => op.op === "circle" && op.from === "shape:mbp_test01"));
  assert.ok(v3Page.ops.some((op) => op.op === "text" && op.from === "shape:mbp_test02" && op.text === "Studio note"));
  assert.ok(v3Page.ops.some((op) => op.op === "text" && op.text === "Sequence"));
  const stickyCardRect = v3Page.ops.find((op) => op.op === "rect" && op.from === `card:${r1}`);
  assert.ok(stickyCardRect && stickyCardRect.op === "rect" && stickyCardRect.fill === "#fef08a", "sticky frame fill on r1 only");
  assert.ok(!v3Page.ops.some((op) => op.op === "rect" && op.from === `card:${r2}` && op.fill === "#fef08a"), "blueprint card must not get sticky fill");
  assert.ok(v3Page.ops.some((op) => op.op === "rect" && op.fill === "#0f2942"), "blueprint fill");
  assert.ok(v3Page.ops.some((op) => op.op === "rect" && op.fill === "#fcfbf8"), "polaroid fill");
  assert.ok(v3Page.ops.some((op) => op.op === "rect" && op.layer === "chrome" && op.fill === "#efe4d5"), "cork canvas fill");
  // SVG data URLs with embedSvg=false fall back to vector badge (never emitted as raster image op)
  const badgeOnlySheet = {
    ...sheet,
    media: sheet.media?.filter((m) => m.rowId !== r1),
  };
  const svgFallbackPage = moodboardPage({ sheet: badgeOnlySheet, style: { size: "A3 landscape", family: "sans-serif" }, embedSvg: false });
  assert.equal(svgFallbackPage.ops.some((op) => op.op === "image"), false, "SVG media uses badge when embedSvg=false");

  // Also cover grid & dots backdrops
  const gridPage = moodboardPage({
    sheet: { ...sheet, moodboard: { ...sheet.moodboard!, background: "grid" } },
    style: { size: "A3 landscape", family: "sans-serif" },
  });
  assert.ok(gridPage.ops.some((op) => op.op === "line" && op.layer === "grid"));
  const dotsPage = moodboardPage({
    sheet: { ...sheet, moodboard: { ...sheet.moodboard!, background: "dots" } },
    style: { size: "A3 landscape", family: "sans-serif" },
  });
  assert.ok(dotsPage.ops.some((op) => op.op === "rect" && op.layer === "chrome" && op.fill === "#fafbfd"));

  const pptxBytes = pagesToPptx([v3Page], { title: "Studio Concept" });
  assert.equal(pptxBytes[0], 0x50);
  assert.equal(pptxBytes[1], 0x4b);
});

test("moodboardPage handles an empty sheet gracefully without throwing", () => {
  const sheet = createKanbanSheet("Empty Moodboard");
  sheet.rows = [];
  const page = moodboardPage({
    sheet,
    style: { size: "A4 landscape", family: "sans-serif" },
  });
  assert.ok(page.ops.some((op) => op.op === "text" && op.text.includes("Design Board is empty")));
});

test("moodboardPage prints swatch material specification alongside hex color", () => {
  const sheet = createKanbanSheet("Swatch Spec Sheet");
  sheet.moodboard = MoodboardLayoutSchema.parse({
    swatches: [{ id: "mbs_1", label: "Limestone", hex: "#D6CFC2", spec: "Honed 20mm", x: 40, y: 40 }],
  });
  const page = moodboardPage({
    sheet,
    style: { size: "A3 landscape", family: "sans-serif" },
  });
  assert.ok(page.ops.some((op) => op.op === "text" && op.text.includes("#D6CFC2") && op.text.includes("Honed 20mm")));
});

test("moodboardPage supports 11x17 and ARCH D architectural sheets with titleBlock", () => {
  const sheet = createKanbanSheet("Canal Library Envelope");
  sheet.moodboard = MoodboardLayoutSchema.parse({
    exportHeader: { clientName: "Canal Branch Library", subtitle: "60% DD Submittal" },
    swatches: [{ id: "mbs_1", label: "Perforated Aluminum", hex: "#525860", x: 40, y: 40 }],
  });

  const tabloid = moodboardPage({
    sheet,
    style: { size: "11x17 landscape", family: "sans-serif" },
    titleBlock: true,
  });
  assert.equal(tabloid.widthMm, 431.8);
  assert.equal(tabloid.heightMm, 279.4);
  assert.ok(tabloid.ops.some((op) => op.op === "rect" && op.from === "titleblock"));
  assert.ok(tabloid.ops.some((op) => op.op === "text" && op.from === "titleblock" && op.text.includes("11X17 LANDSCAPE")));

  const archD = moodboardPage({
    sheet,
    style: { size: "ARCH D landscape", family: "sans-serif" },
    titleBlock: true,
  });
  assert.equal(archD.widthMm, 914.4);
  assert.equal(archD.heightMm, 609.6);
  const pdf = pagesToPdf([archD]);
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
});

test("moodboardSectionPages emits one numbered architectural sheet (ID-01…) per section frame", () => {
  const preset = PROJECT_PRESETS.find((p) => p.id === "preset-studio-interior")!;
  const sheet = preset.build({ start: "2026-06-01" }).sheets[0]!;
  const pages = moodboardSectionPages({
    sheet,
    style: { size: "11x17 landscape", family: "sans-serif" },
  });
  assert.equal(pages.length, 3);
  assert.equal(pages[0]!.index, 1);
  assert.equal(pages[0]!.total, 3);
  assert.ok(pages[0]!.ops.some((op) => op.op === "text" && op.from === "titleblock" && op.text.includes("ID-01")));
  assert.ok(pages[2]!.ops.some((op) => op.op === "text" && op.from === "titleblock" && op.text.includes("ID-03")));
  const pdf = pagesToPdf(pages);
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
});

test("moodboardPage draws specKey bubbles and bottom-left Material & Spec Legend when titleBlock is enabled", () => {
  const preset = PROJECT_PRESETS.find((p) => p.id === "preset-studio-interior")!;
  const sheet = preset.build({ start: "2026-06-01" }).sheets[0]!;
  const keyed = autoKeyMoodboardSpecs(sheet.moodboard!, sheet.rows.map((r) => String(r.id)));
  const page = moodboardPage({
    sheet: { ...sheet, moodboard: keyed.layout },
    style: { size: "11x17 landscape", family: "sans-serif" },
    titleBlock: true,
  });
  assert.ok(page.ops.some((op) => op.from?.startsWith("card-key:")));
  assert.ok(page.ops.some((op) => op.from === "legend" && op.op === "text" && op.text.includes("MATERIAL & SPEC LEGEND")));

  // Leader-line pins vector rendering
  const pinnedPage = moodboardPage({
    sheet: {
      ...sheet,
      moodboard: {
        ...keyed.layout,
        pins: [{ id: "pin_1" as never, x: 120, y: 80, targetX: 240, targetY: 180, code: "D-01", label: "Shadow reveal", color: "#2e7d32" }],
      },
    },
    style: { size: "11x17 landscape", family: "sans-serif" },
    titleBlock: true,
  });
  assert.ok(pinnedPage.ops.some((op) => op.from === "pin:pin_1" && op.op === "line"));
  assert.ok(pinnedPage.ops.some((op) => op.from === "pin:pin_1" && op.op === "text" && op.text === "D-01"));
});
