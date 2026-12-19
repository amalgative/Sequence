import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractCffTable, isCidKeyedCff, parseFont } from "./font";
import { clearCustomFonts, registerCustomFont } from "./faceStore";
import { pagesToPdf } from "./pdf";

function u16be(n: number): number[] {
  return [(n >>> 8) & 0xff, n & 0xff];
}
function u32be(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}
function strBytes(s: string): number[] {
  return [...s].map((c) => c.charCodeAt(0));
}

function makeCffIndex(items: number[][]): number[] {
  if (items.length === 0) return u16be(0);
  const out: number[] = [...u16be(items.length), 1]; // offSize = 1
  let offset = 1;
  out.push(offset);
  for (const it of items) {
    offset += it.length;
    out.push(offset);
  }
  for (const it of items) out.push(...it);
  return out;
}

/** Build a minimal synthetic CFF v1 CID-keyed table (with ROS operator `12 30`). */
function buildSyntheticCidCff(): Uint8Array {
  const header = [1, 0, 4, 1];
  const nameIdx = makeCffIndex([strBytes("SyntheticCJK")]);
  // ROS operator operands: SID 391 (Adobe), SID 392 (Identity), 0 -> 12 30
  const topDict = [247, 139, 247, 140, 139, 12, 30];
  const topDictIdx = makeCffIndex([topDict]);
  const stringIdx = makeCffIndex([]);
  const globalSubrIdx = makeCffIndex([]);
  return new Uint8Array([...header, ...nameIdx, ...topDictIdx, ...stringIdx, ...globalSubrIdx]);
}

function buildFormat4Cmap(mappings: readonly [number, number][]): Uint8Array {
  const sorted = [...mappings].sort((a, b) => a[0] - b[0]);
  const segCount = sorted.length + 1;
  const endCodes: number[] = [];
  const startCodes: number[] = [];
  const idDeltas: number[] = [];
  const idRangeOffsets: number[] = [];
  for (const [cp, gid] of sorted) {
    endCodes.push(cp);
    startCodes.push(cp);
    idDeltas.push((gid - cp) & 0xffff);
    idRangeOffsets.push(0);
  }
  endCodes.push(0xffff);
  startCodes.push(0xffff);
  idDeltas.push(1);
  idRangeOffsets.push(0);

  const subLen = 16 + segCount * 8;
  const sub: number[] = [
    ...u16be(4),
    ...u16be(subLen),
    ...u16be(0),
    ...u16be(segCount * 2),
    ...u16be(0),
    ...u16be(0),
    ...u16be(0),
    ...endCodes.flatMap(u16be),
    ...u16be(0), // reservedPad
    ...startCodes.flatMap(u16be),
    ...idDeltas.flatMap(u16be),
    ...idRangeOffsets.flatMap(u16be),
  ];
  return new Uint8Array([
    ...u16be(0),
    ...u16be(1),
    ...u16be(3),
    ...u16be(1),
    ...u32be(12),
    ...sub,
  ]);
}

function buildSyntheticOttoFont(): Uint8Array {
  const cff = buildSyntheticCidCff();
  const numGlyphs = 5;
  const head = new Uint8Array(54);
  const hdv = new DataView(head.buffer);
  hdv.setUint16(18, 1000); // unitsPerEm
  hdv.setInt16(36, 0);
  hdv.setInt16(38, -200);
  hdv.setInt16(40, 1000);
  hdv.setInt16(42, 880);

  const hhea = new Uint8Array(36);
  const hhdv = new DataView(hhea.buffer);
  hhdv.setInt16(4, 880);
  hhdv.setInt16(6, -120);
  hhdv.setUint16(34, numGlyphs);

  const hmtx = new Uint8Array(numGlyphs * 4);
  const hmdv = new DataView(hmtx.buffer);
  for (let i = 0; i < numGlyphs; i++) hmdv.setUint16(i * 4, i === 0 ? 500 : 1000);

  const maxp = new Uint8Array(6);
  new DataView(maxp.buffer).setUint16(4, numGlyphs);

  const cmap = buildFormat4Cmap([
    [0x0041, 1], // A
    [0x4e2d, 2], // 中
    [0x65e5, 3], // 日
    [0xd55c, 4], // 한
  ]);

  const entries: Array<[string, Uint8Array]> = [
    ["CFF ", cff],
    ["cmap", cmap],
    ["head", head],
    ["hhea", hhea],
    ["hmtx", hmtx],
    ["maxp", maxp],
  ];
  let offset = 12 + entries.length * 16;
  const chunks: number[] = [...strBytes("OTTO"), ...u16be(entries.length), ...u16be(0), ...u16be(0), ...u16be(0)];
  const body: number[] = [];
  for (const [name, data] of entries) {
    chunks.push(...strBytes(name), ...u32be(0), ...u32be(offset), ...u32be(data.length));
    body.push(...data);
    offset += data.length;
  }
  return new Uint8Array([...chunks, ...body]);
}

function wrapInTtcf(otto: Uint8Array): Uint8Array {
  const headerLen = 16; // ttcf(4) + ver(4) + numFonts(4) + offset0(4)
  // Re-base table offsets inside the sfnt table directory by +headerLen.
  const shifted = otto.slice();
  const dv = new DataView(shifted.buffer);
  const numTables = dv.getUint16(4);
  for (let i = 0; i < numTables; i++) {
    const offPos = 12 + i * 16 + 8;
    dv.setUint32(offPos, dv.getUint32(offPos) + headerLen);
  }
  return new Uint8Array([
    ...strBytes("ttcf"),
    ...u16be(1),
    ...u16be(0),
    ...u32be(1),
    ...u32be(headerLen),
    ...shifted,
  ]);
}

describe("CJK OpenType CFF (/FontFile3 CIDFontType0) PDF emitter", () => {
  it("parses standalone OTTO and ttcf collections with CID-keyed CFF tables", () => {
    const otto = buildSyntheticOttoFont();
    const parsed = parseFont(otto);
    assert.ok(parsed);
    assert.equal(parsed.format, "cff");
    assert.equal(parsed.cff?.isCidKeyed, true);
    assert.equal(parsed.cmap.get(0x4e2d), 2);
    assert.equal(parsed.cmap.get(0x65e5), 3);
    assert.equal(parsed.cmap.get(0xd55c), 4);
    assert.equal(isCidKeyedCff(extractCffTable(otto, parsed)!), true);

    const ttc = wrapInTtcf(otto);
    const parsedTtc = parseFont(ttc, 0);
    assert.ok(parsedTtc);
    assert.equal(parsedTtc.format, "cff");
    assert.equal(parsedTtc.cff?.isCidKeyed, true);
    assert.equal(parsedTtc.cmap.get(0x4e2d), 2);
  });

  it("emits CIDFontType0, /FontFile3, /CIDFontType0C, and /ToUnicode for CJK text", () => {
    const otto = buildSyntheticOttoFont();
    const parsed = parseFont(otto)!;
    const pdfBytes = pagesToPdf(
      [
        {
          index: 1,
          total: 1,
          widthPx: 800,
          heightPx: 600,
          widthMm: 210,
          heightMm: 148,
          bleedPx: 0,
          ops: [
            { op: "text", x: 40, y: 60, text: "A中日한", size: 14, family: "sans-serif", fill: "#111111" },
          ],
        },
      ],
      { faces: { regular: { bytes: otto, parsed } } },
    );
    const pdfText = new TextDecoder("latin1").decode(pdfBytes);
    assert.match(pdfText, /\/Subtype \/CIDFontType0\b/);
    assert.match(pdfText, /\/FontFile3 \d+ 0 R/);
    assert.match(pdfText, /\/Subtype \/CIDFontType0C\b/);
    assert.match(pdfText, /<0002> <4E2D>/i);
    assert.match(pdfText, /<0003> <65E5>/i);
    assert.match(pdfText, /<0004> <D55C>/i);
    assert.ok(!pdfText.includes("/CIDToGIDMap"));
  });

  it("registers custom .otf and .ttc fonts cleanly", () => {
    clearCustomFonts();
    const r1 = registerCustomFont("TestCJK.otf", buildSyntheticOttoFont());
    assert.equal(r1.ok, true);
    const r2 = registerCustomFont("TestTTC.ttc", wrapInTtcf(buildSyntheticOttoFont()));
    assert.equal(r2.ok, true);
    clearCustomFonts();
  });
});
