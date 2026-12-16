import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeQr } from "./qrEncode";
import { AnnotationSchema, annotationOps } from "./annotation";

test("encodeQr produces valid QR dimensions and 7x7 finder patterns across payload lengths", () => {
  const small = encodeQr("https://sequence.amalgative.com/");
  assert.equal(small.size, small.version * 4 + 17);
  assert.equal(small.modules.length, small.size);
  // Top-left finder corners and center dark module
  assert.equal(small.modules[0]![0], true);
  assert.equal(small.modules[0]![6], true);
  assert.equal(small.modules[6]![0], true);
  assert.equal(small.modules[1]![1], false);
  assert.equal(small.modules[3]![3], true);

  const longer = encodeQr("https://example.com/schedule/report-pack/2026-12/published-view?token=abcdef0123456789abcdef");
  assert.ok(longer.version >= 4);
  assert.equal(longer.size, longer.version * 4 + 17);

  assert.throws(() => encodeQr("x".repeat(400)), /too long/i);
});

test("annotationOps renders kind=qr into crisp vector rects plus optional label", () => {
  const ann = AnnotationSchema.parse({
    id: "ann_qr_1",
    kind: "qr",
    anchor: { kind: "page", x: 0.5, y: 0.5, onPage: 1 },
    width: 40,
    height: 40,
    qrUrl: "https://sequence.amalgative.com/",
    qrLabel: "Live schedule",
    color: "#111111",
    fill: "#ffffff",
  });
  const ops = annotationOps(
    ann,
    {
      contentX: 0,
      contentY: 0,
      contentWidth: 400,
      contentHeight: 300,
      bodyY: 20,
      bodyH: 260,
      mmToPx: 3,
      xOfDay: () => null,
      rowAt: () => null,
      pageIndex: 1,
      splitX: 120,
      titleHeightPx: 20,
      legendHeightPx: 20,
    },
    "Helvetica",
    96,
  );
  const rects = ops.filter((o): o is Extract<(typeof ops)[number], { op: "rect" }> => o.op === "rect");
  const texts = ops.filter((o): o is Extract<(typeof ops)[number], { op: "text" }> => o.op === "text");
  assert.ok(rects.length > 20, "expected white background rect plus merged dark QR module rects");
  assert.equal(rects[0]!.fill, "#ffffff");
  assert.equal(texts.length, 1);
  assert.equal(texts[0]!.text, "Live schedule");
});
