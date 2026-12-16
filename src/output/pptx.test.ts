import { test } from "node:test";
import assert from "node:assert/strict";
import { pagesToPptx } from "./pptx";
import type { PlottedPage } from "./draw";
import { conductor } from "../conductor/actions";
import { demoSheet } from "../model/factory";
import { useSheetStore } from "../store/sheetStore";

const dec = new TextDecoder();

/** Minimal ZIP reader (EOCD -> central directory -> local headers) independent of `zipFiles`. */
function readZip(z: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const eocd = z.length - 22;
  assert.equal(v.getUint32(eocd, true), 0x06054b50, "missing EOCD signature");
  const count = v.getUint16(eocd + 10, true);
  const cdSize = v.getUint32(eocd + 12, true);
  let at = v.getUint32(eocd + 16, true);
  assert.equal(at + cdSize, eocd, "central directory offset/size mismatch");
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(at, true), 0x02014b50, `bad central header ${i}`);
    const crc = v.getUint32(at + 16, true);
    const size = v.getUint32(at + 24, true);
    const nameLen = v.getUint16(at + 28, true);
    const extraLen = v.getUint16(at + 30, true);
    const commentLen = v.getUint16(at + 32, true);
    const local = v.getUint32(at + 42, true);
    const name = dec.decode(z.subarray(at + 46, at + 46 + nameLen));
    assert.equal(v.getUint32(local, true), 0x04034b50, `bad local header for ${name}`);
    assert.equal(v.getUint32(local + 14, true), crc);
    const lName = v.getUint16(local + 26, true);
    const lExtra = v.getUint16(local + 28, true);
    const start = local + 30 + lName + lExtra;
    out.set(name, z.slice(start, start + size));
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// Minimal valid 1x1 transparent PNG
const MINI_PNG_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkAAIAAAoAAv/lxKUAAAAASUVORK5CYII=";

test("pagesToPptx packages all 7 DrawOp primitives as editable OOXML shapes, paths, text boxes, and images", () => {
  const pages: PlottedPage[] = [
    {
      index: 1,
      total: 2,
      widthPx: 1190,
      heightPx: 842,
      widthMm: 297,
      heightMm: 210,
      bleedPx: 0,
      ops: [
        {
          op: "rect",
          x: 119,
          y: 40,
          w: 200,
          h: 30,
          radius: 4,
          fill: "#2563EB",
          gradient: { x0: 119, y0: 40, x1: 319, y1: 40, from: "#2563EB", to: "#1D4ED8" },
          stroke: "#111827",
          strokeWidth: 1,
        },
        {
          op: "line",
          x1: 50,
          y1: 120,
          x2: 300,
          y2: 90,
          stroke: "#DC2626",
          strokeWidth: 2,
          dash: [4, 2],
          cap: "round",
        },
        {
          op: "polygon",
          points: [
            [400, 100],
            [415, 115],
            [400, 130],
            [385, 115],
          ],
          fill: "#F59E0B",
          stroke: "#78350F",
          strokeWidth: 1,
        },
        {
          op: "polyline",
          points: [
            [420, 115],
            [460, 115],
            [460, 150],
          ],
          stroke: "rgba(15, 23, 42, 0.8)",
          strokeWidth: 1.5,
          arrow: true,
        },
        {
          op: "circle",
          cx: 520,
          cy: 150,
          r: 12,
          fill: "#10B981",
          stroke: "#065F46",
        },
        {
          op: "text",
          x: 125,
          y: 55,
          text: "Foundation Phase & Sign-off",
          size: 14,
          family: "Inter",
          fill: "#FFFFFF",
          anchor: "start",
          baseline: "middle",
          weight: 700,
          italic: true,
          angle: 45,
        },
        {
          op: "image",
          x: 900,
          y: 20,
          w: 80,
          h: 40,
          src: MINI_PNG_URI,
        },
      ],
    },
    {
      index: 2,
      total: 2,
      widthPx: 1190,
      heightPx: 842,
      widthMm: 297,
      heightMm: 210,
      bleedPx: 0,
      ops: [
        {
          op: "text",
          x: 595,
          y: 100,
          text: "Page Two Summary",
          size: 18,
          family: "Inter",
          fill: "#111827",
          anchor: "middle",
        },
      ],
    },
  ];

  const fixedDate = new Date(Date.UTC(2026, 5, 1, 12, 0, 0));
  const bytesA = pagesToPptx(pages, { title: "Executive Deck", author: "Planner", date: fixedDate });
  const bytesB = pagesToPptx(pages, { title: "Executive Deck", author: "Planner", date: fixedDate });

  assert.equal(bytesA[0], 0x50);
  assert.equal(bytesA[1], 0x4b);
  assert.deepEqual(bytesA, bytesB, "fixed-date PPTX output must be byte-identical");

  const entries = readZip(bytesA);
  for (const required of [
    "[Content_Types].xml",
    "_rels/.rels",
    "docProps/core.xml",
    "docProps/app.xml",
    "ppt/presentation.xml",
    "ppt/_rels/presentation.xml.rels",
    "ppt/slideMasters/slideMaster1.xml",
    "ppt/slideLayouts/slideLayout1.xml",
    "ppt/theme/theme1.xml",
    "ppt/slides/slide1.xml",
    "ppt/slides/_rels/slide1.xml.rels",
    "ppt/slides/slide2.xml",
    "ppt/slides/_rels/slide2.xml.rels",
    "ppt/media/image1.png",
  ]) {
    assert.ok(entries.has(required), `missing OOXML part ${required}`);
  }

  for (const [name, data] of entries) {
    if (!name.endsWith(".xml") && !name.endsWith(".rels")) continue;
    const xml = dec.decode(data);
    assert.ok(!xml.includes("NaN"), `NaN leaked into ${name}`);
    assert.ok(!xml.includes("undefined"), `undefined leaked into ${name}`);
  }

  const appXml = dec.decode(entries.get("docProps/app.xml")!);
  assert.ok(appXml.includes("<Application>Amalgative Sequence</Application>"));
  assert.ok(appXml.includes("<Slides>2</Slides>"));

  const slide1 = dec.decode(entries.get("ppt/slides/slide1.xml")!);
  assert.ok(slide1.includes('<a:prstGeom prst="roundRect">'));
  assert.ok(slide1.includes("<a:gradFill>"));
  assert.ok(slide1.includes("<p:cxnSp>"));
  assert.ok(slide1.includes("<a:custGeom>"));
  assert.ok(slide1.includes('<a:tailEnd type="triangle"'));
  assert.ok(slide1.includes('<a:prstGeom prst="ellipse">'));
  assert.ok(slide1.includes('txBox="1"'));
  assert.ok(slide1.includes("Foundation Phase &amp; Sign-off"));
  assert.ok(slide1.includes('rot="-2700000"'), "45-degree CCW draw angle must negate to CW EMU rot");
  assert.ok(slide1.includes("<p:pic>"));

  const slide1Rels = dec.decode(entries.get("ppt/slides/_rels/slide1.xml.rels")!);
  assert.ok(slide1Rels.includes('Target="../media/image1.png"'));

  const slide2 = dec.decode(entries.get("ppt/slides/slide2.xml")!);
  assert.ok(slide2.includes("Page Two Summary"));
});

test("pagesToPptx scales high-DPI page coordinates cleanly without double transforms", () => {
  const pages: PlottedPage[] = [
    {
      index: 1,
      total: 1,
      widthPx: 1190,
      heightPx: 842,
      widthMm: 210,
      heightMm: 297,
      bleedPx: 0,
      ops: [{ op: "rect", x: 119, y: 0, w: 119, h: 100, fill: "#000000" }],
    },
  ];
  const entries = readZip(pagesToPptx(pages));
  const slide1 = dec.decode(entries.get("ppt/slides/slide1.xml")!);
  // 119 / 1190 * 210mm * 36000 EMU/mm = 21 * 36000 = 756000 EMU
  assert.ok(slide1.includes('<a:off x="756000" y="0"/>'));
  assert.ok(slide1.includes('<a:ext cx="756000"'));
});

test("output.exportPptx conductor action returns a valid base64 PPTX deck", async () => {
  useSheetStore.getState().setSheet(demoSheet());
  const r = await conductor.dispatch("output.exportPptx", {});
  assert.equal(r.ok, true, `exportPptx failed: ${r.ok === false ? r.error : ""}`);
  const out = r.ok ? (r.result as { pages: number; bytes: number; base64: string }) : null;
  assert.ok(out && out.pages >= 1);
  assert.ok(out!.bytes > 1000);
  const decoded = new Uint8Array(Buffer.from(out!.base64, "base64"));
  const entries = readZip(decoded);
  assert.ok(entries.has("ppt/presentation.xml"));
  assert.ok(entries.has("ppt/slides/slide1.xml"));
  const slide1 = dec.decode(entries.get("ppt/slides/slide1.xml")!);
  assert.ok(slide1.includes('<p:cSld name="Slide 1">'));
  assert.ok(slide1.includes("<a:ea ") && slide1.includes("<a:cs "));
  assert.ok(slide1.includes("Bars — ") || slide1.includes("Grid — "), "semantic layer prefix expected in shape names");
});
