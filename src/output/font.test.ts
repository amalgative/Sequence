import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  advanceOf,
  descriptorFlags,
  glyphFor,
  glyphRun,
  measure,
  parseFont,
  subsetFont,
  toUnicodeCMap,
  widthsArray,
} from "./font";

/**
 * A minimal but VALID TrueType file, built here.
 *
 * ⚠⚠ **Hand-built rather than read from disk, and that is the point.** A test
 * that parses `/usr/share/fonts/...` proves the parser agrees with whatever that
 * machine happens to have, and silently stops running where the file is absent —
 * a guard that cannot fire. These bytes are chosen to exercise the rules that are
 * easy to get wrong, and the values asserted are the ones written in.
 *
 * ⚠ The parser was ALSO cross-checked against `fontTools` on the real Liberation
 * Sans — every header field, and the glyph id and advance of 28 characters
 * spanning Latin, Polish, Turkish, Greek and Cyrillic. That is recorded in
 * `HANDOFF.md`; it cannot live here without making this file machine-dependent.
 */
interface Built {
  unitsPerEm?: number;
  numGlyphs?: number;
  /** Pairs written into `hmtx`. Fewer than `numGlyphs` exercises the tail rule. */
  metrics?: number[];
  cmapFormat?: 4 | 12;
  /** code point → glyph id */
  map?: Array<[number, number]>;
  sfnt?: number;
  omit?: string[];
  /**
   * ⚠⚠ Several cmap SUBTABLES, to exercise which one `parseFont` chooses.
   * Omitted, the font carries the single `(3, 1)` subtable it always did, so
   * every existing test is untouched — the default path is not rewritten.
   *
   * Each entry names a platform, an encoding, a format and its own mapping, so
   * a test can put a symbol cmap beside a Unicode one, or a format 4 before a
   * format 12, and assert which mapping came out.
   */
  cmapSubs?: Array<{ platform: number; encoding: number; format: 4 | 12; map: Array<[number, number]> }>;
  /**
   * ⚠ `head`'s `[xMin, yMin, xMax, yMax]`, so a test can put a value on the
   * SIGN BOUNDARY. Omitted, the font keeps the bbox it always had.
   */
  bbox?: [number, number, number, number];
  /**
   * ⚠⚠ Glyph ids emitted with NO outline at all — `loca[g] === loca[g + 1]`.
   * Omitted, every glyph carries bytes exactly as it always did.
   *
   * A real font is full of these: every unmapped slot, and `space`. They are the
   * only inputs on which a span read one entry too far reads a DIFFERENT GLYPH'S
   * outline rather than merely too much of the right one.
   */
  empty?: number[];
  /**
   * ⚠⚠ Glyph ids emitted with a contour count of EXACTLY ZERO and a body long
   * enough for the component walk to read — `[glyph id, the component id its
   * bytes at `from + 12` name]`. Omitted, no glyph declares zero contours.
   *
   * ▶▶ It exists because `font.ts:430` decides SIMPLE from COMPOSITE on the sign
   * of that count, and `>= 0` and `> 0` disagree on exactly one value: zero.
   *
   * ⛔ **A header-only empty glyph is TEN bytes, and ten is the one length at
   * which the disagreement is invisible.** At a span of 10 the walk starts at
   * `at = from + 10 = to`, so its own `at + 4 > to` is `to + 4 > to` — true
   * whatever else is going on — and a reading that fell through to the walk
   * breaks before touching a component. These glyphs are SIXTEEN bytes for that
   * reason: past `:428`'s `to - from < 10`, and with four bytes after `from + 10`
   * for a component record to sit in.
   * ⚠ `empty` above gives zero-LENGTH spans, which is a third thing again and
   * reaches neither guard.
   */
  zeroContour?: Array<[number, number]>;
  /**
   * ⚠ How many ARGUMENT bytes follow the composite glyph's component id. Two is
   * well formed, and is what every other test gets. **Zero truncates the glyph
   * FLUSH with the end of the component's id** — `at + 4 === to`, the one place
   * the component walk's own bounds check can part company with itself.
   */
  compositeArgs?: number;
  /**
   * ⚠⚠ The table to write LAST in the file. Omitted, the tables keep the order
   * they have always been written in and every existing test is untouched.
   *
   * ▶▶ **It exists so a test can TRUNCATE THE FILE FLUSH WITH A BOUNDARY INSIDE
   * THAT TABLE.** Every `at + n > bytes.length` guard in the parser parts company
   * with its off-by-one on exactly one input — a buffer that ends at `at + n` —
   * and only the last table in the file can be cut there without destroying
   * everything after it.
   */
  last?: string;
  /**
   * ⚠⚠ The WHOLE `cmap` table, byte for byte, in place of anything this fixture
   * would build. Omitted, the font carries the single `(3, 1)` subtable it
   * always did.
   *
   * ▶▶ It exists because the guards inside `readCmap`, `readFormat4` and
   * `readFormat12` are about **where a subtable sits in the buffer** — a record
   * pointing at the last two bytes of the file, a glyph id at the very end of a
   * `glyphIdArray`, a group flush with the end of a table. `cmapSubs` computes
   * every offset for you, which is exactly what those rows need control of.
   */
  cmapRaw?: number[];
}

function buildFont(o: Built = {}): Uint8Array {
  const unitsPerEm = o.unitsPerEm ?? 1000;
  const numGlyphs = o.numGlyphs ?? 8;
  const metrics = o.metrics ?? [0, 500, 600, 700, 800, 900, 250, 250];
  const map = o.map ?? [[0x41, 1], [0x42, 2], [0x105, 3]];

  const be16 = (v: number) => [(v >> 8) & 0xff, v & 0xff];
  const be32 = (v: number) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];

  const head = [
    ...be32(0x00010000), ...be32(0), ...be32(0), ...be32(0x5f0f3cf5),
    ...be16(0), ...be16(unitsPerEm),
    ...new Array(16).fill(0),          // created + modified
    ...(o.bbox ?? [-100, -200, 1000, 900]).flatMap((v) => be16(v & 0xffff)), // bbox
    ...be16(0),                         // macStyle
    ...be16(8), ...be16(2), ...be16(0), ...be16(0),
  ];
  const hhea = [
    ...be32(0x00010000), ...be16(800), ...be16(-200 & 0xffff), ...be16(0),
    ...new Array(24).fill(0),
    ...be16(metrics.length),            // numberOfHMetrics
  ];
  const hmtx = metrics.flatMap((a) => [...be16(a), ...be16(0)]);
  const maxp = [...be32(0x00010000), ...be16(numGlyphs), ...new Array(26).fill(0)];

  let cmapSub: number[];
  if ((o.cmapFormat ?? 4) === 12) {
    const groups = map.map(([cp, g]) => [...be32(cp), ...be32(cp), ...be32(g)]).flat();
    cmapSub = [...be16(12), ...be16(0), ...be32(16 + groups.length), ...be32(0),
               ...be32(map.length), ...groups];
  } else {
    // One segment per mapping, plus the mandatory 0xFFFF terminator.
    const segs = [...map.map(([cp, g]) => ({ cp, g })), { cp: 0xffff, g: 0 }];
    const n = segs.length;
    cmapSub = [
      ...be16(4), ...be16(16 + n * 8), ...be16(0),
      ...be16(n * 2), ...be16(0), ...be16(0), ...be16(0),
      ...segs.flatMap((s) => be16(s.cp)),                       // endCode
      ...be16(0),                                              // reservedPad
      ...segs.flatMap((s) => be16(s.cp)),                       // startCode
      // idDelta: g - cp, so (cp + delta) & 0xffff == g
      ...segs.flatMap((s) => be16((s.g - s.cp) & 0xffff)),
      ...segs.flatMap(() => be16(0)),                           // idRangeOffset
    ];
  }
  /**
   * ⚠ The subtable BODIES are laid end to end after the records, and each
   * record's offset is computed from the running length — a fixture that got
   * those offsets wrong would have `parseFont` read one subtable as another and
   * every selection assertion would be about the wrong bytes.
   */
  const subFor = (fmt: 4 | 12, m: Array<[number, number]>) => {
    if (fmt === 12) {
      const groups = m.map(([cp, g]) => [...be32(cp), ...be32(cp), ...be32(g)]).flat();
      return [...be16(12), ...be16(0), ...be32(16 + groups.length), ...be32(0), ...be32(m.length), ...groups];
    }
    const segs = [...m.map(([cp, g]) => ({ cp, g })), { cp: 0xffff, g: 0 }];
    const n = segs.length;
    return [
      ...be16(4), ...be16(16 + n * 8), ...be16(0),
      ...be16(n * 2), ...be16(0), ...be16(0), ...be16(0),
      ...segs.flatMap((x) => be16(x.cp)), ...be16(0), ...segs.flatMap((x) => be16(x.cp)),
      ...segs.flatMap((x) => be16((x.g - x.cp) & 0xffff)), ...segs.flatMap(() => be16(0)),
    ];
  };
  let cmap: number[];
  if (o.cmapRaw) {
    cmap = o.cmapRaw;
  } else if (o.cmapSubs && o.cmapSubs.length > 0) {
    const bodies = o.cmapSubs.map((c) => subFor(c.format, c.map));
    const headerLen = 4 + o.cmapSubs.length * 8;
    let running = headerLen;
    const recs: number[] = [];
    o.cmapSubs.forEach((c, i) => {
      recs.push(...be16(c.platform), ...be16(c.encoding), ...be32(running));
      running += bodies[i].length;
    });
    cmap = [...be16(0), ...be16(o.cmapSubs.length), ...recs, ...bodies.flat()];
  } else {
    cmap = [...be16(0), ...be16(1), ...be16(3), ...be16(1), ...be32(12), ...cmapSub];
  }

  /**
   * Real `glyf` and `loca`, because a stub cannot exercise subsetting at all.
   *
   * ⚠ Glyph 3 is a COMPOSITE referencing glyph 1 — the case that matters. `Ż` is
   * drawn as a reference to `Z` plus an accent, so a subsetter that keeps the
   * composite and drops its component renders a bare accent over nothing.
   */
  const simple = (n: number) => [...be16(1), ...be16(0), ...be16(0), ...be16(100), ...be16(100),
    ...be16(0), ...be16(0), ...new Array(n).fill(0x11)];
  const composite = (component: number) => [
    ...be16(0xffff),                                   // negative contour count
    ...be16(0), ...be16(0), ...be16(100), ...be16(100),
    ...be16(0x0002), ...be16(component),               // ARGS_ARE_XY_VALUES, no MORE
    ...new Array(o.compositeArgs ?? 2).fill(0),        // byte args
  ];
  // ⚠ SIXTEEN bytes, not ten — see `Built.zeroContour`. `flags = 0` means the
  // walk reads `at += 4` then `+= 2`, no scale bits, and `!(flags & 0x20)`
  // breaks after ONE component, so it names exactly one glyph and stops.
  const zeroContour = (component: number) => [
    ...be16(0),                                        // numberOfContours = 0
    ...be16(0), ...be16(0), ...be16(100), ...be16(100),
    ...be16(0), ...be16(component),                    // flags 0, one component id
    ...be16(0),                                        // the two argument bytes
  ];
  const zc = new Map<number, number>(o.zeroContour ?? []);
  const glyphData: number[][] = [];
  for (let g = 0; g < numGlyphs; g++) {
    // ⚠ `.notdef` carries real bytes, or a test that it SURVIVES proves nothing.
    if ((o.empty ?? []).includes(g)) glyphData.push([]);
    else if (zc.has(g)) glyphData.push(zeroContour(zc.get(g)!));
    else if (g === 0) glyphData.push(simple(6));
    else if (g === 3) glyphData.push(composite(1));
    else glyphData.push(simple(4 + g * 2));
  }
  const glyf: number[] = [];
  const locaOffsets: number[] = [];
  for (const gd of glyphData) {
    locaOffsets.push(glyf.length);
    glyf.push(...gd);
    /**
     * ⚠ Padded to 2, which is all a short `loca` requires — NOT to 4.
     *
     * A first version padded to 4 here, and the effect was that every source span
     * arrived already aligned, `subsetFont`'s own padding became a no-op, and the
     * guard for it could not fire however it was broken. A fixture that satisfies
     * the property under test cannot test it.
     */
    while (glyf.length % 2) glyf.push(0);
  }
  locaOffsets.push(glyf.length);
  // Short `loca` stores offset/2, so every offset must be even — the padding
  // above guarantees it.
  const loca = locaOffsets.flatMap((o) => be16(o / 2));

  const all: Array<[string, number[]]> = [
    ["cmap", cmap], ["glyf", glyf], ["head", head], ["hhea", hhea],
    ["hmtx", hmtx], ["loca", loca], ["maxp", maxp],
  ];
  const tables = all.filter(([t]) => !(o.omit ?? []).includes(t));
  if (o.last !== undefined) {
    const i = tables.findIndex(([t]) => t === o.last);
    assert.ok(i >= 0, `buildFont({ last: ${JSON.stringify(o.last)} }) names a table this font does not carry`);
    tables.push(...tables.splice(i, 1));
  }

  const numTables = tables.length;
  let off = 12 + numTables * 16;
  const dir: number[] = [];
  const body: number[] = [];
  for (const [t, data] of tables) {
    dir.push(...[...t].map((c) => c.charCodeAt(0)), ...be32(0), ...be32(off), ...be32(data.length));
    body.push(...data);
    off += data.length;
    while (off % 4) { body.push(0); off++; }             // tables are 4-byte aligned
  }
  return new Uint8Array([...be32(o.sfnt ?? 0x00010000), ...be16(numTables),
                         ...be16(0), ...be16(0), ...be16(0), ...dir, ...body]);
}

test("a TrueType font's headers and metrics read back as written", () => {
  const f = parseFont(buildFont());
  assert.ok(f, "a valid font was refused");
  assert.equal(f.unitsPerEm, 1000);
  assert.equal(f.numGlyphs, 8);
  assert.equal(f.ascent, 800);
  assert.equal(f.descent, -200);
  assert.deepEqual(f.bbox, [-100, -200, 1000, 900]);
});

test("a cmap format 4 subtable maps code points to glyphs", () => {
  const f = parseFont(buildFont())!;
  assert.equal(glyphFor(f, 0x41), 1, "A");
  assert.equal(glyphFor(f, 0x42), 2, "B");
  assert.equal(glyphFor(f, 0x105), 3, "ą — the whole reason this module exists");
  assert.equal(glyphFor(f, 0x5a), 0, "an unmapped code point must report .notdef, not guess");
});

test("a cmap format 12 subtable reads too, and WINS where both exist", () => {
  // Format 4 cannot address above U+FFFF. A font carrying both, read through the
  // smaller one, has a limit nobody chose and nobody would find.
  const f = parseFont(buildFont({ cmapFormat: 12, map: [[0x41, 1], [0x1d400, 5]] }))!;
  assert.equal(glyphFor(f, 0x41), 1);
  assert.equal(glyphFor(f, 0x1d400), 5, "an astral code point was lost");
});

test("⚠⚠ glyphs past `numberOfHMetrics` REPEAT the last advance", () => {
  // Not a corner case: it is how monospaced and CJK fonts store metrics. Reading
  // it as "no advance" sets those glyphs to zero width and stacks the text on
  // one spot — visible only in a language nobody testing it reads.
  const f = parseFont(buildFont({ numGlyphs: 6, metrics: [0, 500, 640] }))!;
  assert.equal(advanceOf(f, 1), 500);
  assert.equal(advanceOf(f, 2), 640);
  assert.equal(advanceOf(f, 3), 640, "glyph 3 did not inherit the last advance");
  assert.equal(advanceOf(f, 5), 640, "the last glyph did not inherit it either");
});

test("advances are scaled to a 1000-unit em, whatever the design grid", () => {
  // PDF text space is thousandths of the font size regardless of unitsPerEm, and
  // Liberation Sans is a 2048 grid — so this is not hypothetical.
  const f = parseFont(buildFont({ unitsPerEm: 2048, metrics: [0, 1024, 2048] }))!;
  assert.equal(advanceOf(f, 1), 500, "1024/2048 em must report as 500/1000");
  assert.equal(advanceOf(f, 2), 1000);
  assert.equal(measure(f, "A", 20), 10, "a half-em glyph at 20px is 10px");
});

test("⚠ a missing glyph is REPORTED, never silently substituted", () => {
  // The defect this module exists to remove is a silent `?`. Replacing one silent
  // substitution with another would be no improvement at all.
  const f = parseFont(buildFont())!;
  const r = glyphRun(f, "ABąЖ");
  assert.deepEqual(r.gids, [1, 2, 3, 0]);
  assert.deepEqual(r.missing, ["Ж"], "the unmapped character was not reported");

  // ⚠ EVERY unmapped character, the space included. The first version of this
  // module exempted the space to avoid noise — a silent exclusion inside the one
  // function whose job is to end a silent substitution. This fixture maps no
  // space, so it must say so; a real font maps one and this stays empty.
  assert.deepEqual(glyphRun(f, "A B").missing, [" "], "an unmapped space went unreported");
});

test("⚠⚠ fonts a PDF CIDFontType2 cannot carry are REFUSED, not half-read", () => {
  // Each of these would embed into a PDF that fails to render, or renders wrong —
  // worse than declining the font, because the failure lands in the deliverable.
  assert.equal(parseFont(buildFont({ sfnt: 0x4f54544f })), null, "OTTO — CFF outlines, not TrueType");
  assert.equal(parseFont(buildFont({ omit: ["glyf"] })), null, "no glyf means CFF outlines");
  assert.equal(parseFont(buildFont({ omit: ["cmap"] })), null, "no cmap means no unicode mapping");
  assert.equal(parseFont(buildFont({ omit: ["hmtx"] })), null, "no hmtx means no widths");
  assert.equal(parseFont(new Uint8Array([1, 2, 3])), null);
  assert.equal(parseFont(new Uint8Array(0)), null);
});

// ---------------------------------------------------------------------------
// Subsetting
// ---------------------------------------------------------------------------

test("⚠⚠ a subset keeps glyph NUMBERING — unused glyphs go empty, not away", () => {
  // The PDF is written with `/CIDToGIDMap /Identity`, so a CID IS a glyph index.
  // Renumbering would mean rewriting every `Tj` string and the whole `/W` array
  // to match; blanking gives that up for a few bytes of `loca`.
  const font = buildFont({ numGlyphs: 8 });
  const sub = parseFont(subsetFont(font, [1, 2])!);
  assert.ok(sub, "the subset does not parse");
  assert.equal(sub.numGlyphs, 8, "glyph count changed — every index would shift");
  assert.equal(sub.cmap.get(0x41), 1, "A no longer maps to glyph 1");
  assert.equal(sub.cmap.get(0x105), 3, "ą's mapping moved");
});

test("⚠⚠ a COMPOSITE drags its components in, or the accent floats over nothing", () => {
  // Glyph 3 in the fixture is a composite referencing glyph 1. `Ż` is exactly
  // this: a reference to `Z` plus a dot. Keep the composite, drop the component,
  // and the page renders a bare accent — a failure that shows up only in the
  // language nobody testing it reads.
  const font = buildFont({ numGlyphs: 8 });
  const kept = glyphBytes(subsetFont(font, [3])!);
  assert.ok(kept.get(3)! > 0, "the control — the composite itself was dropped");
  assert.ok(kept.get(1)! > 0, "the component glyph was dropped, leaving a dangling reference");
  // …and a glyph nobody asked for is empty, which is the point of subsetting.
  assert.equal(kept.get(5), 0, "an unused glyph kept its outline");
});

/** Each glyph id → how many bytes of outline survive in a font. */
function glyphBytes(font: Uint8Array): Map<number, number> {
  const dv = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const n = dv.getUint16(4);
  const t = new Map<string, { off: number; len: number }>();
  for (let i = 0; i < n; i++) {
    const rec = 12 + i * 16;
    const name = String.fromCharCode(font[rec], font[rec + 1], font[rec + 2], font[rec + 3]);
    t.set(name, { off: dv.getUint32(rec + 8), len: dv.getUint32(rec + 12) });
  }
  const head = t.get("head")!;
  const maxp = t.get("maxp")!;
  const loca = t.get("loca")!;
  const numGlyphs = dv.getUint16(maxp.off + 4);
  const long = dv.getInt16(head.off + 50) === 1;
  const at = (i: number) => (long ? dv.getUint32(loca.off + i * 4) : dv.getUint16(loca.off + i * 2) * 2);
  const out = new Map<number, number>();
  for (let g = 0; g < numGlyphs; g++) out.set(g, at(g + 1) - at(g));
  return out;
}

test("⚠ advances survive subsetting, or every fitted label moves", () => {
  // `hmtx` is kept whole. Text was fitted with these numbers before the PDF was
  // written; changing them would put the text somewhere else than it was measured.
  const font = buildFont({ numGlyphs: 8 });
  const before = parseFont(font)!;
  const after = parseFont(subsetFont(font, [1])!)!;
  for (let g = 0; g < before.numGlyphs; g++) {
    assert.equal(advanceOf(after, g), advanceOf(before, g), `glyph ${g}'s advance changed`);
  }
});

test("a subset is smaller, and still a font", () => {
  const font = buildFont({ numGlyphs: 8 });
  const sub = subsetFont(font, [1])!;
  assert.ok(sub.length > 0);
  assert.ok(parseFont(sub), "the subset is not parseable as TrueType");
});

test("⚠ `.notdef` is kept even when nothing is asked for", () => {
  // A font with no glyph 0 is malformed, and every unmapped character resolves
  // to it — so the one glyph that must never be blanked is the one nobody names.
  const sub = subsetFont(buildFont(), [])!;
  assert.ok(parseFont(sub), "an empty subset produced something unparseable");
  assert.equal(parseFont(sub)!.numGlyphs, 8);
  assert.ok(glyphBytes(sub).get(0)! > 0, ".notdef was blanked");
});

test("⚠ every outline stays 4-byte aligned", () => {
  // `loca` is written long here, so odd offsets are legal — but alignment is the
  // convention every other subsetter follows, and an unaligned outline is a class
  // of bug that appears on some readers and not others. Cheap to hold, so held.
  // ⚠ Glyphs whose OUTLINES are not already a multiple of four bytes. A first
  // version picked 1, 3 and 5, whose lengths happen to be aligned anyway — so
  // removing the padding changed nothing and the guard sat there proving it.
  const sub = subsetFont(buildFont({ numGlyphs: 8 }), [1, 2, 3])!;
  const spans = glyphBytes(sub);
  let at = 0;
  for (let g = 0; g < 8; g++) {
    assert.equal(at % 4, 0, `glyph ${g} starts at ${at}, which is not 4-byte aligned`);
    at += spans.get(g)!;
  }
});

test("bytes that are not a font subset to null rather than to rubbish", () => {
  assert.equal(subsetFont(new Uint8Array([1, 2, 3]), [1]), null);
  assert.equal(subsetFont(new Uint8Array(0), [1]), null);
});

/**
 * ⚠⚠ **THIS PINS GRACEFUL HANDLING, NOT THE GUARD.** Out-of-range glyph ids must
 * be ignored rather than crashing or corrupting the subset, and that is worth
 * asserting. But it does not close `font.ts:421`'s record rows: it runs on
 * `buildFont()`'s font, and that font cannot tell the readings apart.
 *
 * ⛔⛔ **RETRACTION, 2026-09-07 — THIS BLOCK USED TO CLAIM ALL THREE MUTANTS OF
 * THAT GUARD WERE EQUIVALENT, AND TO SAY "do not spend a session trying to kill
 * it". BOTH ARE WITHDRAWN. TWO OF THE THREE ARE NOW KILLED**, byte-for-byte, by
 * `⚠⚠ numGlyphs in the KEEP LIST is refused` at the foot of this file. ▶▶ Go and
 * read it before touching this one; if you are here because a keep-list guard
 * needs attention, that is the session to spend, not this comment's warning off.
 *
 * ▶▶ **WHY THE OLD MEASUREMENT CAME BACK BYTE-IDENTICAL ACROSS SEVEN KEEP
 * LISTS.** It was a real measurement and it was taken on the wrong font. The
 * mutants push `numGlyphs` onto `stack`, and the `while (stack.length)` loop
 * DEREFERENCES what it pops — `locaAt(g + 1)` at `g === numGlyphs` reads ONE
 * ENTRY PAST what `:416`'s length guard covers, i.e. whatever follows `loca`.
 * **In `buildFont()`'s font nothing after `loca` decodes large**, so `to - from`
 * stays under 10 and the walk stops before the readings can diverge. The old
 * note argued only `wanted`'s consumer, `for (g = 0; g < numGlyphs; g++)`, and
 * never mentioned the stack dereference at all. The keep-list dimension was
 * right; THE FONT WAS WRONG. A crafted copy of the shipped Liberation Sans has
 * bytes there that do decode large, and it separates them.
 *
 * ⛔ The THIRD reading, `g > 0 && g < numGlyphs`, IS still equivalent and stays
 * filed as such: `wanted` is seeded `new Set([0])` and the loop's first act is
 * `if (wanted.has(g)) continue`, so popping glyph 0 does nothing in the original
 * either. Re-measured against both crafted fonts — byte-identical output. Do not
 * spend a session on THAT one.
 */
test("⚠⚠ a subset REFUSES a glyph id outside the font, at both ends", () => {
  const n = 8;
  const font = buildFont({ numGlyphs: n });

  // The control FIRST: an in-range gid really is kept, or the assertions below
  // would hold for a subsetter that dropped everything.
  const ok = subsetFont(font, [2]);
  assert.ok(ok, "an in-range subset returned null — the assertions below are vacuous");
  assert.ok(glyphBytes(ok).get(2)! > 0, "the in-range glyph was not kept");

  /**
   * ⚠ `numGlyphs` itself is the first index PAST the end — `< numGlyphs` and
   * `<= numGlyphs` differ on exactly this value and nowhere else.
   */
  /**
   * ⚠ Glyph 0 is ALWAYS retained — `wanted` starts as `{0}` because `.notdef`
   * must survive any subset — so it is excluded from every comparison below.
   * The first draft did not exclude it and read its presence as the guard
   * failing.
   */
  const keptBeyondNotdef = (f: Uint8Array) =>
    [...glyphBytes(f).entries()].filter(([g, len]) => g !== 0 && len > 0).map(([g]) => g);

  const past = subsetFont(font, [n]);
  assert.ok(past, "a subset naming a gid past the end returned null rather than ignoring it");
  assert.deepEqual(keptBeyondNotdef(past), [], "a gid past the end of the font was admitted to the subset");

  const negative = subsetFont(font, [-1]);
  assert.ok(negative, "a subset naming a negative gid returned null rather than ignoring it");
  assert.deepEqual(keptBeyondNotdef(negative), [], "a negative gid was admitted to the subset");
});

/* ─── which cmap SUBTABLE the parser chooses ──────────────────────────────── */

/**
 * ⚠⚠ **A FONT USUALLY CARRIES SEVERAL cmap SUBTABLES, AND EVERY EXISTING TEST
 * HERE BUILDS EXACTLY ONE.** With one subtable there is nothing to choose
 * between, so both the encoding filter and the format preference were unmeasured
 * — six record rows across two lines.
 *
 * ▶▶ The wrong choice is not a crash. It is a font that maps the WRONG glyphs:
 * a symbol cmap read as Unicode gives `A` whatever glyph sits at 0x41 in a
 * dingbat, and a page renders confidently in nonsense.
 */
const cp = (f: ReturnType<typeof parseFont>, code: number) => (f ? glyphFor(f, code) : -1);

test("⚠⚠ a SYMBOL cmap (3,0) is not mistaken for Unicode", () => {
  /**
   * ⚠ (3,0) is Windows Symbol. `encoding === 1 || encoding === 10` is what keeps
   * it out; loosen either half and the parser reads a dingbat's private-use
   * layout as though it were Unicode.
   */
  const symbolOnly = parseFont(buildFont({
    cmapSubs: [{ platform: 3, encoding: 0, format: 4, map: [[0x41, 7]] }],
  }));
  assert.equal(symbolOnly, null, "a font whose only cmap is (3,0) Symbol was accepted as Unicode");

  // The control: the SAME font at (3,1) is accepted, so the rejection above is
  // about the encoding and not about the subtable being malformed.
  const winUnicode = parseFont(buildFont({
    cmapSubs: [{ platform: 3, encoding: 1, format: 4, map: [[0x41, 7]] }],
  }));
  assert.ok(winUnicode, "(3,1) Windows Unicode was rejected — the control fails");
  assert.equal(cp(winUnicode, 0x41), 7);
});

test("⚠⚠ a MACINTOSH cmap is not accepted just because its encoding number matches", () => {
  /**
   * ⛔ `platform === 3 && (encoding === 1 || …)` binds the encoding test to
   * platform 3. Turn that `&&` into `||` and encoding 1 is accepted on ANY
   * platform — so (1,1) Macintosh, whose encoding numbering means something
   * entirely different, is read as Unicode.
   */
  const macOnly = parseFont(buildFont({
    cmapSubs: [{ platform: 1, encoding: 1, format: 4, map: [[0x41, 7]] }],
  }));
  assert.equal(macOnly, null, "a (1,1) Macintosh cmap was accepted as Unicode");

  // The control: platform 0 — any Unicode-platform subtable — IS accepted.
  const uni = parseFont(buildFont({
    cmapSubs: [{ platform: 0, encoding: 3, format: 4, map: [[0x41, 7]] }],
  }));
  assert.ok(uni, "a platform-0 Unicode cmap was rejected — the control fails");
});

test("⚠⚠ format 12 WINS over format 4, whichever order they appear in", () => {
  /**
   * ▶▶ Format 12 addresses beyond the BMP; format 4 cannot. When a font offers
   * both, the parser must take 12 — and it must do so even though 4 came first
   * and was already chosen.
   *
   * ⚠ The two subtables map the SAME code point to DIFFERENT glyphs, which is
   * the only way to tell which one was read. Mapping them identically would make
   * every reading of this test pass.
   */
  const both = parseFont(buildFont({
    cmapSubs: [
      { platform: 3, encoding: 1, format: 4, map: [[0x41, 1]] },
      { platform: 3, encoding: 10, format: 12, map: [[0x41, 5]] },
    ],
  }));
  assert.ok(both, "a font with both cmap formats did not parse");
  assert.equal(cp(both, 0x41), 5, "format 4 was kept when a format 12 was available");
});

test("⚠⚠ the FIRST acceptable subtable wins among equals — a later one does not replace it", () => {
  /**
   * The other half of the same line. Once a format-4 subtable is chosen, a
   * second format-4 must NOT overwrite it: `(format === 12 && best.format !==
   * 12)` is what makes the replacement conditional, and every mutant of it
   * either replaces always or never.
   */
  const two = parseFont(buildFont({
    cmapSubs: [
      { platform: 3, encoding: 1, format: 4, map: [[0x41, 1]] },
      { platform: 0, encoding: 3, format: 4, map: [[0x41, 6]] },
    ],
  }));
  assert.ok(two, "a font with two format-4 cmaps did not parse");
  assert.equal(cp(two, 0x41), 1, "a later format-4 subtable replaced the first");
});

test("⚠⚠ a format 12 already chosen is not replaced by a second format 12", () => {
  const two12 = parseFont(buildFont({
    cmapSubs: [
      { platform: 3, encoding: 10, format: 12, map: [[0x41, 2]] },
      { platform: 0, encoding: 4, format: 12, map: [[0x41, 6]] },
    ],
  }));
  assert.ok(two12, "a font with two format-12 cmaps did not parse");
  assert.equal(cp(two12, 0x41), 2, "a later format-12 subtable replaced the first");
});

/* ─── two boundaries in the parser's own arithmetic ───────────────────────── */

test("⚠⚠ −32768 reads as −32768 — the sign boundary is INCLUSIVE", () => {
  /**
   * ▶▶ `i16` is `v >= 0x8000 ? v - 0x10000 : v`, and `0x8000` is exactly
   * −32768: the most negative value a signed 16-bit field can hold, and the ONE
   * value `>=` and `>` disagree about. Read as `>`, it comes back as **+32768**
   * — a sign flip of the largest possible magnitude, in a routine every metric
   * in the font passes through.
   *
   * ⚠ Asserted alongside an ordinary negative, so the test cannot pass by
   * `i16` simply never converting: −100 must still be −100.
   */
  const f = parseFont(buildFont({ bbox: [-32768, -100, 1000, 900] }));
  assert.ok(f, "the font did not parse");
  assert.equal(f.bbox[0], -32768, "the most negative 16-bit value came back positive");
  assert.equal(f.bbox[1], -100, "an ordinary negative stopped converting — the control fails");
  assert.equal(f.bbox[2], 1000, "a positive value was converted as though it were negative");
});

test("⚠⚠ the widths array packs CONSECUTIVE glyph ids into one run, and nothing else", () => {
  /**
   * §PDF's `/W` array is `start [w …]` per run of consecutive gids. The run is
   * extended while `used[j] === used[j - 1] + 1`, and both mutants of that break
   * it in opposite directions: `!==` extends only across GAPS, so a consecutive
   * block is emitted one gid at a time; `+ 2` treats every-other-gid as
   * consecutive, so two separate glyphs are packed into one run and **every
   * width after the first is attributed to the wrong glyph**.
   *
   * ⚠ The two fixtures are the two shapes — a consecutive block and an
   * alternating one — and the widths differ per glyph so a misattribution is
   * visible rather than merely a different string.
   */
  const font = parseFont(buildFont({ numGlyphs: 8, metrics: [0, 500, 600, 700, 800, 900, 250, 250] }))!;
  assert.ok(font, "the font did not parse");

  /**
   * ⚠⚠ **GID 0 IS IN THE INPUT ON PURPOSE, AND THAT IS WHAT MAKES `:280` VISIBLE.**
   * `.notdef` has no character and no business in `/W`; the filter is `g > 0`.
   * Read as `g >= 0` it is admitted, the run starts at 0 instead of 1, and every
   * width shifts one entry left — `[0 [0 500 600 700]]`. ⛔ This is a FIXTURE
   * gap, not an assertion gap: the assertion below was ALREADY exact against the
   * complete output string, and no strengthening of it could have seen the
   * difference while the input contained no 0.
   *
   * ⚠⚠ **THE PRECONDITION THAT WOULD SILENTLY VOID IT.** An admitted glyph 0 only
   * REACHES the output because its advance differs from `/DW`: a run that is
   * entirely `dw` is dropped by `run.every((w) => w === dw)`. Had glyph 0's
   * advance been 1000 the mutant would emit the identical string and this row
   * would reopen invisibly under a future metrics change. Asserted, not assumed.
   */
  assert.equal(advanceOf(font, 0), 0,
    "precondition: glyph 0's advance is no longer 0 — see below");
  assert.notEqual(advanceOf(font, 0), 1000,
    "precondition: glyph 0's advance now equals the default width, so an admitted gid 0 would be filtered out by the all-default-run rule and `:280` would be invisible");

  // Consecutive: one run, starting at 1, carrying three widths in order.
  assert.equal(widthsArray(font, [0, 1, 2, 3]), "[1 [500 600 700]]");
  // Alternating: three separate runs, because 1, 3, 5 are not consecutive.
  assert.equal(widthsArray(font, [1, 3, 5]), "[1 [500] 3 [700] 5 [900]]");
});

/* ─── the two guards a SYNTHETIC font cannot reach ────────────────────────── */

/**
 * ⚠⚠ **THESE TWO TESTS READ THE SHIPPED LIBERATION SANS, AND THAT IS THE POINT.**
 * Everything above builds its font with `buildFont()`, and `buildFont()` cannot
 * distinguish `font.ts:421`'s `g < numGlyphs` from `g <= numGlyphs`, nor
 * `font.ts:436`'s `comp < numGlyphs` from `comp <= numGlyphs`. Both mutants push
 * `numGlyphs` onto `stack`, and the `while (stack.length)` loop DEREFERENCES what
 * it pops — `locaAt(g + 1)` at `g === numGlyphs` is `locaAt(numGlyphs + 1)`, ONE
 * ENTRY PAST what `:416`'s length guard covers. It therefore reads whatever
 * follows `loca` and treats it as a glyph offset. In `buildFont()`'s font
 * **nothing after `loca` decodes large**, so `to - from < 10` and the walk stops
 * before it can differ. The keep-list dimension was right; the FONT was wrong.
 *
 * ⚠ The file's header argues against reading fonts from disk, and that argument
 * still holds for the machine's font directory. `public/fonts/LiberationSans-Regular.ttf`
 * is different: it SHIPS IN THIS REPOSITORY and is byte-pinned by
 * `tools/vendored.json`, so this is not machine-dependent and cannot silently
 * stop running. It is read, never written — the crafted bytes are a COPY.
 *
 * ⚠⚠ **THE FOUR CELLS, ALL MEASURED 2026-09-07, AND THE NEGATIVES ARE
 * LOAD-BEARING:**
 * | | `:421` `<=` and `\|\|` | `:436` `<=` |
 * |---|---|---|
 * | font A + keep `[36, 37, 38, numGlyphs]` | **DIFFERS** | does **NOT** differ |
 * | font B + keep `[36]`                    | does **NOT** differ | **DIFFERS** |
 * ▶▶ A font mangled enough to change the output under ANY mutation would show all
 * four cells positive and would prove NOTHING — it would say "my craft is noisy",
 * not "my craft works". So each test below asserts its own NEGATIVE cell by name,
 * as a property of the input it was handed, not merely as a green run.
 *
 * ⚠⚠ **A FIXTURE THAT SILENTLY FAILED TO APPLY A PATCH would still produce a
 * plausible font, and the positive cell could then pass for another reason.**
 * That is guarded from BOTH ends off bytes the subsetter never touches: the
 * PRECONDITIONS in `craftLiberation` say the source font is still the one the
 * recipe was written against, and the patch-landed assertions in each test read
 * the crafted INPUT back. ⛔ It is deliberately NOT guarded by pinning the
 * subset's sha or byte length — that pins `subsetFont`'s whole table layout,
 * an unrelated property, and its red has two meanings: a legitimate refactor
 * and a broken craft look identical and neither is named.
 * ⛔ **THE SHAS WENT FIRST AND THE BYTE LENGTHS OUTLIVED THEM BY A SESSION**,
 * saying `assert.equal(out.length, 26948 | 26536, "the pristine subset changed
 * length")` while this paragraph said they were not there. They are the SAME
 * SPECIES as the shas and were removed 2026-09-07 for the same reason — removing
 * one and keeping the other does not fix what either was wrong about.
 * ▶▶ **Do not re-add either.** What guards the craft is above and below this note:
 * the PRECONDITIONS, the patch-landed reads of the crafted INPUT, the kept-glyph
 * sets and the four cells' NEGATIVES. Every one of those names what it caught; a
 * length does not, and all three `font.ts` mutants still die without it.
 *
 * ⛔ `:421`'s THIRD reading, `g > 0 && g < numGlyphs`, stays filed EQUIVALENT and
 * is not attacked here: `wanted` is seeded `new Set([0])` and the loop's first act
 * is `if (wanted.has(g)) continue`, so popping glyph 0 does nothing in the
 * original either. Measured against both fonts below — byte-identical output.
 */
const LIBERATION = join(dirname(fileURLToPath(import.meta.url)), "../..", "public/fonts/LiberationSans-Regular.ttf");

const rd16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const rdI16 = (b: Uint8Array, at: number) => (rd16(b, at) >= 0x8000 ? rd16(b, at) - 0x10000 : rd16(b, at));
const rd32 = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

interface Crafted {
  bytes: Uint8Array;
  numGlyphs: number;
  loca: { off: number; len: number };
  glyf: { off: number; len: number };
  /** `locaAt(numGlyphs)` — the end of the last real outline. */
  lastEnd: number;
}

/**
 * A COPY of Liberation Sans with the bytes `locaAt(numGlyphs + 1)` lands on made
 * to decode large, and a one-component COMPOSITE fabricated at the end of `glyf`
 * for it to point at.
 *
 * ⚠ `flags = 0` in both fabricated composites is deliberate: `at += 4` then
 * `+= 2`, no scale bits, and `!(flags & 0x20)` breaks after ONE component — so
 * the walk names exactly one glyph and stops, with nothing to misread after it.
 *
 * ⚠ In Liberation `loca.len` happens to be exactly `(numGlyphs + 1) * 4`, so the
 * address patch 1 writes to IS `glyf.off`, and it therefore also overwrites glyph
 * 0's first four bytes. Harmless — both readings see the same font — but it is
 * why the pristine subsets below do not match the UNPATCHED font's.
 *
 * `composite36` additionally rewrites glyph 36 into a composite naming
 * `numGlyphs` itself as its component, which is what `:436` disagrees about.
 */
function craftLiberation(composite36: boolean): Crafted {
  const bytes = new Uint8Array(readFileSync(LIBERATION));
  const dir = new Map<string, { off: number; len: number }>();
  for (let i = 0; i < rd16(bytes, 4); i++) {
    const rec = 12 + i * 16;
    const name = String.fromCharCode(bytes[rec], bytes[rec + 1], bytes[rec + 2], bytes[rec + 3]);
    dir.set(name, { off: rd32(bytes, rec + 8), len: rd32(bytes, rec + 12) });
  }
  const loca = dir.get("loca")!;
  const glyf = dir.get("glyf")!;
  const numGlyphs = rd16(bytes, dir.get("maxp")!.off + 4);
  const lastEnd = rd32(bytes, loca.off + numGlyphs * 4);
  const put32 = (at: number, v: number) => {
    bytes[at] = (v >>> 24) & 0xff; bytes[at + 1] = (v >>> 16) & 0xff;
    bytes[at + 2] = (v >>> 8) & 0xff; bytes[at + 3] = v & 0xff;
  };

  const glyphLen = (g: number) => rd32(bytes, loca.off + (g + 1) * 4) - rd32(bytes, loca.off + g * 4);

  /**
   * ⚠⚠ **THE RECIPE'S ASSUMPTIONS ABOUT THE SOURCE FONT, MADE EXECUTABLE.**
   * Every patch below takes these for granted and the prose above states three
   * of them outright. They fire on the ACTUAL failure — "the font this craft was
   * written against is not the font it was handed" — name which assumption went,
   * and stay silent through any legitimate change to `subsetFont`.
   */
  assert.equal(rdI16(bytes, dir.get("head")!.off + 50), 1,
    "precondition: `loca` is not in LONG format — every rd32 into it below reads two entries at once");
  assert.equal(loca.len, (numGlyphs + 1) * 4,
    "precondition: `loca.len` is not exactly (numGlyphs + 1) * 4 — patch 1 no longer writes where the recipe says");
  assert.equal(loca.off + loca.len, glyf.off,
    "precondition: `glyf` does not follow `loca` — patch 1's address is no longer glyf.off, and the note about glyph 0 is stale");
  assert.ok(glyf.off + lastEnd + 14 <= bytes.length,
    `precondition: the fabricated composite runs past the end of the file (${glyf.off + lastEnd + 14} > ${bytes.length})`);
  // ⚠⚠ THE CANARY. Both kills are read as "glyph 42 appeared in the subset". An
  // EMPTY glyph 42 has no outline bytes, `keptGlyphs` filters it out, and both
  // mutants would then drag it in invisibly and survive a green test.
  assert.ok(glyphLen(42) > 0,
    "precondition: glyph 42 is empty — an unrequested glyph dragged in would not show up in `keptGlyphs` and the kill would be invisible");
  for (const g of [36, 37, 38])
    assert.ok(glyphLen(g) > 0,
      `precondition: glyph ${g} is empty — it would not appear in the kept set these tests assert`);
  if (composite36)
    assert.ok(glyphLen(36) >= 14,
      `precondition: glyph 36 holds ${glyphLen(36)} bytes, too few for the fabricated composite header patch 4 writes`);

  // 1. the address `locaAt(numGlyphs + 1)` reads, made to decode far past `lastEnd`
  //    so that `to - from >= 10` and the walk does not stop.
  put32(loca.off + (numGlyphs + 1) * 4, lastEnd + 4096);
  // 2. a negative contour count at `lastEnd` — i.e. "COMPOSITE".
  bytes[glyf.off + lastEnd] = 0xff; bytes[glyf.off + lastEnd + 1] = 0xff;
  // 3. its single component: flags 0, glyph 42 — a glyph nobody asked for.
  bytes[glyf.off + lastEnd + 10] = 0; bytes[glyf.off + lastEnd + 11] = 0;
  bytes[glyf.off + lastEnd + 12] = 0; bytes[glyf.off + lastEnd + 13] = 42;

  if (composite36) {
    const from = glyf.off + rd32(bytes, loca.off + 36 * 4);
    bytes[from] = 0xff; bytes[from + 1] = 0xff;
    bytes[from + 10] = 0; bytes[from + 11] = 0;
    bytes[from + 12] = (numGlyphs >>> 8) & 0xff; bytes[from + 13] = numGlyphs & 0xff;
  }
  return { bytes, numGlyphs, loca, glyf, lastEnd };
}

const keptGlyphs = (font: Uint8Array) =>
  [...glyphBytes(font).entries()].filter(([, len]) => len > 0).map(([g]) => g);

/**
 * Every component id named by a COMPOSITE glyph the subset kept — i.e. exactly
 * the ids `font.ts:436` passes judgement on while walking this font.
 */
function componentsNamed(font: Uint8Array): Map<number, number[]> {
  const dir = new Map<string, { off: number; len: number }>();
  for (let i = 0; i < rd16(font, 4); i++) {
    const rec = 12 + i * 16;
    const name = String.fromCharCode(font[rec], font[rec + 1], font[rec + 2], font[rec + 3]);
    dir.set(name, { off: rd32(font, rec + 8), len: rd32(font, rec + 12) });
  }
  const loca = dir.get("loca")!;
  const glyf = dir.get("glyf")!;
  const out = new Map<number, number[]>();
  for (const g of keptGlyphs(font)) {
    const from = glyf.off + rd32(font, loca.off + g * 4);
    const to = glyf.off + rd32(font, loca.off + (g + 1) * 4);
    if (to - from < 10 || rdI16(font, from) >= 0) continue;
    let at = from + 10;
    const named: number[] = [];
    for (;;) {
      if (at + 4 > to) break;
      const flags = rd16(font, at);
      named.push(rd16(font, at + 2));
      at += 4;
      at += flags & 1 ? 4 : 2;
      if (flags & 8) at += 2;
      else if (flags & 0x40) at += 4;
      else if (flags & 0x80) at += 8;
      if (!(flags & 0x20)) break;
    }
    out.set(g, named);
  }
  return out;
}

test("⚠⚠ numGlyphs in the KEEP LIST is refused — the keep-list guard is not equivalent", () => {
  const { bytes, numGlyphs, loca, glyf, lastEnd } = craftLiberation(false);

  // The craft itself, checked before anything is subset. These reads do not go
  // through `subsetFont`, so a patch that failed to land is named as a patch
  // failure rather than showing up as a mysteriously passing kill.
  assert.equal(rd32(bytes, loca.off + (numGlyphs + 1) * 4), lastEnd + 4096,
    "patch 1 did not land: locaAt(numGlyphs + 1) does not decode past the last outline");
  assert.equal(rdI16(bytes, glyf.off + lastEnd), -1,
    "patch 2 did not land: the fabricated glyph does not decode as a composite");
  assert.equal(rd16(bytes, glyf.off + lastEnd + 12), 42,
    "patch 3 did not land: the fabricated composite does not name glyph 42");

  const out = subsetFont(bytes, [36, 37, 38, numGlyphs]);
  assert.ok(out, "the crafted font did not subset at all");

  /**
   * ▶▶ THE KILL. `numGlyphs` is the first index PAST the end. Admitted to
   * `stack`, it is popped and dereferenced through `locaAt(numGlyphs + 1)`,
   * which in this font reaches the fabricated composite, which names GLYPH 42 —
   * a glyph nobody asked for, dragged into the subset by an out-of-range id.
   * Both `g >= 0 && g <= numGlyphs` and `g >= 0 || g < numGlyphs` produce
   * `[0, 36, 37, 38, 42]` here.
   */
  assert.deepEqual(keptGlyphs(out), [0, 36, 37, 38],
    "a gid at numGlyphs was admitted and pulled an unrequested glyph into the subset");

  /**
   * ⚠⚠ THE NEGATIVE CELL, ASSERTED BY NAME. `font.ts:436` — the OTHER
   * `< numGlyphs` guard, inside the component walk — must NOT differ on this
   * input, and here is the reason, measured off the bytes the walk actually
   * read: the glyphs this subset keeps contain NO COMPOSITE AT ALL, so the
   * component loop `:436` lives in is never entered and its two readings cannot
   * disagree. Without this, "font A works" would be indistinguishable from
   * "font A is mangled enough to disturb everything".
   */
  assert.deepEqual([...componentsNamed(out).keys()], [],
    "font A kept a composite — `:436`'s negative cell no longer holds and this font is not aimed at one mechanism");
});

test("⚠⚠ a COMPONENT id of numGlyphs is refused — the component guard is not equivalent", () => {
  const { bytes, numGlyphs, glyf, loca } = craftLiberation(true);

  const from36 = glyf.off + rd32(bytes, loca.off + 36 * 4);
  assert.equal(rdI16(bytes, from36), -1,
    "patch 4 did not land: glyph 36 does not decode as a composite");
  assert.equal(rd16(bytes, from36 + 12), numGlyphs,
    "patch 4 did not land: glyph 36's component is not numGlyphs");

  const keep = [36];
  const out = subsetFont(bytes, keep);
  assert.ok(out, "the crafted font did not subset at all");

  // The control: the composite really is walked, or the assertions below would
  // hold for a subsetter that never looked at a component id at all.
  assert.deepEqual(componentsNamed(out).get(36), [numGlyphs],
    "the kept glyph does not name numGlyphs as a component — nothing reaches `:436`");

  /**
   * ▶▶ THE KILL. `comp <= numGlyphs` admits the component id `numGlyphs`, which
   * is then popped and dereferenced exactly as above and drags GLYPH 42 in.
   * The mutant produces `[0, 36, 42]`.
   */
  assert.deepEqual(keptGlyphs(out), [0, 36],
    "a component id at numGlyphs was admitted and pulled an unrequested glyph into the subset");

  /**
   * ⚠⚠ THE NEGATIVE CELL, ASSERTED BY NAME. `font.ts:421` — the keep-list guard
   * — must NOT differ on this input, and here is the reason: every id handed to
   * `subsetFont` is strictly inside `[0, numGlyphs)`, so `<`, `<=`, `>` and `||`
   * all admit the same set and none of the three `:421` readings can reach the
   * dereference. This test therefore measures `:436` and only `:436`.
   */
  assert.ok(keep.every((g) => g >= 0 && g < numGlyphs),
    "font B's keep list left the valid range — it no longer isolates `:436` from `:421`");
  assert.ok(!keep.includes(numGlyphs),
    "font B's keep list names numGlyphs — `:421`'s negative cell no longer holds");
});

/* ─── `post`, and the two values NOTHING had ever looked at ────────────────── */

/**
 * A copy of the shipped Liberation Sans, optionally with `post`'s `italicAngle`
 * and `isFixedPitch` rewritten.
 *
 * ⚠⚠ **`buildFont()` CANNOT REACH `font.ts:132` AT ALL** — it emits seven tables
 * and `post` is not among them, so `if (post && post.off + 16 <= bytes.length)`
 * is false, the assignment never runs, and `fixedPitch` keeps its `false`
 * initialiser however the line is read. A synthetic font is the wrong instrument
 * here for the same reason it was wrong for `:421`/`:436`: the guard above the
 * line under test excludes it.
 *
 * ⚠ Read, never written — the patch is applied to a COPY, exactly as
 * `craftLiberation` does.
 */
function liberationPost(patch?: { italicAngle?: number; isFixedPitch?: number }): {
  bytes: Uint8Array;
  post: { off: number; len: number };
} {
  const bytes = new Uint8Array(readFileSync(LIBERATION));
  let post: { off: number; len: number } | undefined;
  for (let i = 0; i < rd16(bytes, 4); i++) {
    const rec = 12 + i * 16;
    const name = String.fromCharCode(bytes[rec], bytes[rec + 1], bytes[rec + 2], bytes[rec + 3]);
    if (name === "post") post = { off: rd32(bytes, rec + 8), len: rd32(bytes, rec + 12) };
  }
  assert.ok(post,
    "precondition: the shipped Liberation Sans carries no `post` table — `font.ts:132` is unreachable from this fixture and every assertion below would pass on the initialiser");
  assert.ok(post.off + 16 <= bytes.length,
    "precondition: `post` is shorter than the parser's own 16-byte guard, so the assignment never runs");

  const put32 = (at: number, v: number) => {
    bytes[at] = (v >>> 24) & 0xff; bytes[at + 1] = (v >>> 16) & 0xff;
    bytes[at + 2] = (v >>> 8) & 0xff; bytes[at + 3] = v & 0xff;
  };
  // 16.16 fixed point at `post.off + 4`; the parser reads the integer part as
  // signed and the fraction as unsigned.
  if (patch?.italicAngle !== undefined) put32(post.off + 4, ((patch.italicAngle << 16) >>> 0));
  if (patch?.isFixedPitch !== undefined) put32(post.off + 12, patch.isFixedPitch >>> 0);
  return { bytes, post };
}

test("⚠⚠ `post` is READ — fixedPitch and /Flags are the FONT'S values, not the initialiser's", () => {
  /**
   * ▶▶ TWO FONTS, BECAUSE ONE PROVES ONLY HALF OF IT.
   *
   * ⛔ `assert.equal(f.fixedPitch, false)` on the shipped font kills `:132`'s
   * `!==`→`===` — Liberation is proportional, so `u32(post.off + 12)` is 0 and
   * the mutant flips the field `true`. **But that same assertion is equally
   * satisfied by a parser that never opens `post` at all**, because `false` is
   * what the field is initialised to. It proves the VALUE, not the READ.
   * ⛔ `assert.equal(descriptorFlags(f), 32)` kills `:353`'s `!==`→`===` the same
   * way (`0|32|0` becomes `0|32|64` = 96). **But `return 32` — a function that
   * dropped BOTH conditional terms — satisfies it exactly.**
   * ✅ So the second font puts the OTHER value in each field: a `post` with
   * `isFixedPitch` non-zero and a non-zero `italicAngle`. `fixedPitch` must then
   * be `true` (which no unread `post` can produce) and the flags `1|32|64` = 97
   * (which no dropped term can produce). One crafted font serves both rows.
   */

  // ── A. the shipped font, unpatched.
  const { bytes: plainBytes, post } = liberationPost();
  assert.equal(rd32(plainBytes, post.off + 12), 0,
    "precondition: the shipped Liberation Sans now declares itself FIXED PITCH — the `false` assertion below is about the wrong font");
  assert.equal(rd32(plainBytes, post.off + 4), 0,
    "precondition: the shipped Liberation Sans now declares a non-zero italic angle — the `32` assertion below is about the wrong font");

  const plain = parseFont(plainBytes);
  assert.ok(plain, "the shipped Liberation Sans did not parse");
  assert.equal(plain.fixedPitch, false,
    "a proportional font came back FIXED PITCH — the `post` fixed-pitch test is inverted");
  assert.equal(descriptorFlags(plain), 32,
    "a proportional, upright font's /Flags is not Nonsymbolic alone — bit 1 or bit 7 was set for a font that is neither");

  // ── B. the same font with `post` rewritten: fixed pitch, and sloped.
  //    ⚠ `isFixedPitch` is 2, not 1: the field is "non-zero", and a reading of
  //    it as `=== 1` would be as wrong as `=== 0`.
  const odd = parseFont(liberationPost({ italicAngle: -12, isFixedPitch: 2 }).bytes);
  assert.ok(odd, "the crafted font did not parse");
  assert.equal(odd.fixedPitch, true,
    "a `post` declaring isFixedPitch came back FALSE — `post` is not being read at all, and the `false` above is only the initialiser");
  assert.equal(odd.italicAngle, -12,
    "the crafted italic angle did not survive parsing — `head`'s macStyle fallback is answering instead of `post`");
  assert.equal(descriptorFlags(odd), 97,
    "/Flags is not FixedPitch|Nonsymbolic|Italic for a fixed-pitch italic face — a conditional term was dropped, and the `32` above cannot see that");

  /**
   * ⚠ The control on the CRAFT: the two fonts differ, so a patch that silently
   * failed to land cannot leave both halves passing for the same reason.
   */
  assert.notEqual(descriptorFlags(plain), descriptorFlags(odd),
    "the `post` patch did not land — both fonts report the same flags and only one behaviour was measured");
});

/* ─── /ToUnicode ───────────────────────────────────────────────────────────── */

test("⚠⚠ the /ToUnicode CMap NAMES its mappings, and gid 0 is not one of them", () => {
  /**
   * `.notdef` maps to no character. `font.ts:322` filters it with `g > 0`; read
   * as `g >= 0` a `<0000>` entry is emitted claiming glyph 0 spells something.
   *
   * ⛔⛔ **THE COUNTERFACTUAL THIS TEST EXISTS TO AVOID.** Asserting the block is
   * non-empty, or asserting a `chunk.length` count, **PASSES WITH GID 0
   * ADMITTED** — the mutant emits a block, and it emits a count, just a larger
   * one. The entries have to be NAMED.
   * ⛔ And `cmap.includes("<0000>")` is useless on the WHOLE string: the
   * mandatory `1 begincodespacerange\n<0000> <FFFF>` line contains it in every
   * font. The assertion is scoped to the bfchar body for that reason.
   *
   * ⚠ The map is handed over OUT OF GID ORDER so the sort is exercised too, and
   * one value is astral so the UTF-16 surrogate branch is named rather than
   * assumed.
   */
  const cmap = toUnicodeCMap(new Map([
    [0, "�"],            // .notdef — must not appear
    [3, "A"],                 // U+0041
    [1, "Ж"],            // U+0416 CYRILLIC CAPITAL ZHE
    [2, "\u{1F600}"],         // U+1F600 — outside the BMP, a surrogate pair
  ]));

  const afterRange = cmap.split("endcodespacerange\n");
  assert.equal(afterRange.length, 2, "the CMap has no codespacerange — the body cannot be isolated");
  const body = afterRange[1].split("endcmap")[0];

  assert.equal(
    body,
    "3 beginbfchar\n<0001> <0416>\n<0002> <D83DDE00>\n<0003> <0041>\nendbfchar\n",
    "the bfchar block is not exactly the three real glyphs in gid order — gid 0 was admitted, or an entry is misspelled",
  );

  // The same kill said as the property, so a future reformat of the block cannot
  // quietly turn the assertion above into a whitespace test.
  assert.ok(
    !body.split("\n").some((line) => line.startsWith("<0000>")),
    "the bfchar block names glyph 0 — `.notdef` was given a character it does not have",
  );
  assert.equal(body.split("\n").filter((l) => l.startsWith("<")).length, 3,
    "the bfchar block holds a number of entries other than the three glyphs above gid 0");
});

test("⚠⚠ a document that maps NOTHING emits no bfchar block — not an EMPTY one", () => {
  /**
   * `for (let i = 0; i < entries.length; i += 100)` runs one extra time whenever
   * `entries.length` is an exact multiple of 100 — and **zero is one**. `chunk`
   * is then `[]`, and the body carries `0 beginbfchar\nendbfchar\n`: a block
   * declaring nothing, in a CMap a reader is entitled to reject.
   *
   * ⛔ **THE EMPTY MAP IS THE DISTINGUISHING INPUT AND NOTHING ELSE IN THIS FILE
   * SUPPLIES ONE.** Every other `/ToUnicode` assertion hands over a map with
   * entries, where `i <= entries.length` and `i < entries.length` chunk
   * identically. A page of drawings with no text produces exactly this map.
   */
  const cmap = toUnicodeCMap(new Map());
  assert.ok(!cmap.includes("beginbfchar"),
    "an empty /ToUnicode map emitted a bfchar block — a chunk of no entries was written out");

  const afterRange = cmap.split("endcodespacerange\n");
  assert.equal(afterRange.length, 2, "the CMap has no codespacerange — the body cannot be isolated");
  assert.equal(afterRange[1].split("endcmap")[0], "",
    "the body between the codespace range and `endcmap` is not empty");

  // The control: the SAME function on a map that DOES carry an entry writes one,
  // so the assertions above are about emptiness and not about a dead emitter.
  assert.ok(toUnicodeCMap(new Map([[1, "A"]])).includes("1 beginbfchar\n<0001> <0041>\n"),
    "the control — a non-empty map emitted no block either, so the emptiness above proves nothing");

  // ⚠ A map holding ONLY gid 0 filters down to no entries too, by the same route.
  assert.ok(!toUnicodeCMap(new Map([[0, "A"]])).includes("beginbfchar"),
    "a map of nothing but `.notdef` emitted a bfchar block");
});

/* ─── the directory NOTHING had ever read: checksums and the search fields ── */

/** The table directory of an assembled font, as this file reads it back. */
function tableDir(font: Uint8Array): Map<string, { off: number; len: number }> {
  const dv = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const out = new Map<string, { off: number; len: number }>();
  for (let i = 0; i < dv.getUint16(4); i++) {
    const rec = 12 + i * 16;
    const name = String.fromCharCode(font[rec], font[rec + 1], font[rec + 2], font[rec + 3]);
    out.set(name, { off: dv.getUint32(rec + 8), len: dv.getUint32(rec + 12) });
  }
  return out;
}

/**
 * A table's checksum — the sum of its big-endian 32-bit words, mod 2^32, with a
 * short final word zero-padded.
 *
 * ⚠ Written out here rather than imported, because the thing under test IS the
 * arithmetic: a reader that called `font.ts`'s own function would agree with it
 * however wrong it was.
 */
function checksumOf(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const w = ((data[i] ?? 0) << 24) | ((data[i + 1] ?? 0) << 16) |
              ((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0);
    sum = (sum + (w >>> 0)) >>> 0;
  }
  return sum;
}

test("⚠⚠ every table's CHECKSUM is the checksum OF THAT TABLE'S BYTES", () => {
  /**
   * ⛔ **NOTHING IN THIS FILE HAD EVER READ A CHECKSUM.** `subsetFont` writes one
   * per table into the directory it assembles, and every assertion here has been
   * about glyph spans, advances or parseability — all of which survive a
   * checksum computed from the wrong bytes entirely. A validator, or a reader
   * that verifies before embedding, is the one thing that would notice.
   */
  const sub = subsetFont(buildFont({ numGlyphs: 8 }), [1, 2, 3])!;
  assert.ok(sub, "the subset was refused — there is no directory to read");
  const dv = new DataView(sub.buffer, sub.byteOffset, sub.byteLength);
  const n = dv.getUint16(4);
  assert.ok(n >= 4, `the subset carries only ${n} tables — too few for this to say much`);

  /**
   * ⚠⚠ **THE PRECONDITION THAT WOULD SILENTLY VOID IT.** A word whose second and
   * third bytes are EQUAL checksums the same whichever of the two the 16-bit
   * shift takes, so a fixture of nothing but such words could not see a misread
   * word index at all. Asserted off the bytes, not assumed.
   */
  let asymmetricWords = 0;
  for (let i = 0; i < n; i++) {
    const rec = 12 + i * 16;
    const name = String.fromCharCode(sub[rec], sub[rec + 1], sub[rec + 2], sub[rec + 3]);
    const off = dv.getUint32(rec + 8);
    const len = dv.getUint32(rec + 12);
    const data = sub.slice(off, off + len);
    assert.equal(data.length, len, `the ${name} table runs past the end of the file`);
    assert.equal(dv.getUint32(rec + 4), checksumOf(data),
      `the ${name} table's directory checksum is not the checksum of its bytes`);
    for (let b = 0; b + 2 < data.length; b += 4) if (data[b + 1] !== data[b + 2]) asymmetricWords++;
  }
  assert.ok(asymmetricWords > 0,
    "precondition: every 32-bit word in every table has equal 2nd and 3rd bytes, so a checksum that read the wrong one of them would produce the identical number and the assertions above would be blind");
});

test("⚠⚠ the directory's BINARY-SEARCH fields describe the table count", () => {
  /**
   * `searchRange`, `entrySelector` and `rangeShift` are the three fields the sfnt
   * header asks for and **no reader in practice enforces** — which is precisely
   * why nothing had ever read them here. `assembleFont`'s own comment says they
   * are correct as a matter of principle; this is that principle made checkable.
   *
   * ⚠⚠ **ONLY AN EXACT POWER OF TWO SEPARATES THE TWO READINGS.** `maxPow * 2 <= n`
   * and `maxPow * 2 < n` agree for every other table count — at n = 7 both stop
   * at 4 — so the seven-table subset every other test uses could not have seen
   * this however hard it looked. `omit` drops the three tables a subset does not
   * need, leaving glyf/head/loca/maxp: **four**.
   */
  const sub = subsetFont(buildFont({ omit: ["cmap", "hhea", "hmtx"] }), [1])!;
  assert.ok(sub, "the four-table subset was refused");
  const dv = new DataView(sub.buffer, sub.byteOffset, sub.byteLength);
  assert.equal(dv.getUint16(4), 4,
    "precondition: the subset no longer carries exactly FOUR tables — at a count that is not a power of two the two readings of `maxPow` agree and every assertion below passes either way");
  assert.deepEqual([...tableDir(sub).keys()].sort(), ["glyf", "head", "loca", "maxp"]);

  // maxPow is the largest power of two that is at most n: 4. So searchRange is
  // 4 * 16, entrySelector is log2(4), and rangeShift is 4 * 16 - searchRange.
  assert.equal(dv.getUint16(6), 64, "searchRange is not maxPow * 16 for a four-table font");
  assert.equal(dv.getUint16(8), 2, "entrySelector is not log2(maxPow) for a four-table font");
  assert.equal(dv.getUint16(10), 0, "rangeShift is not n * 16 - searchRange for a four-table font");
});

/* ─── the glyph bytes a subset copies, against the ones it copied FROM ─────── */

/**
 * The outline BYTES a font carries for each glyph, spans read off its own `loca`.
 *
 * ⚠ `glyphBytes` above answers *how many*, and every assertion that consumes it
 * asks something else of the number — that it is 4-aligned, that it is non-zero,
 * that an unwanted glyph has none. **None of them has ever compared a subset's
 * span against the SOURCE font's span for the same glyph**, and a glyph copied
 * one entry too far is aligned, non-empty and wrong.
 */
function glyphOutlines(font: Uint8Array): Map<number, Uint8Array> {
  const dv = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const t = tableDir(font);
  const head = t.get("head")!;
  const loca = t.get("loca")!;
  const glyf = t.get("glyf")!;
  const numGlyphs = dv.getUint16(t.get("maxp")!.off + 4);
  const long = dv.getInt16(head.off + 50) === 1;
  const at = (i: number) => (long ? dv.getUint32(loca.off + i * 4) : dv.getUint16(loca.off + i * 2) * 2);
  const out = new Map<number, Uint8Array>();
  for (let g = 0; g < numGlyphs; g++) out.set(g, font.slice(glyf.off + at(g), glyf.off + at(g + 1)));
  return out;
}

test("⚠⚠ a kept glyph's outline is ITS OWN outline — the span comes from the SOURCE font", () => {
  /**
   * ▶▶ **THREE RECORD ROWS MEET HERE, AND ALL THREE COPY THE RIGHT GLYPH'S FIRST
   * BYTE AND THEN THE WRONG NUMBER OF THEM.** The subset's own `loca` agrees with
   * whatever was copied, so every existing assertion — 4-byte alignment, "the
   * composite survived", "the unused glyph is empty" — is satisfied by an outline
   * that runs into the next glyph's bytes. The only witness is the font it was
   * copied FROM.
   *
   * ⚠⚠ **GLYPH 2 IS EMPTY ON PURPOSE, AND IT IS WHAT MAKES THE THIRD ROW VISIBLE.**
   * A span read one entry too far turns an EMPTY glyph into the whole of the
   * glyph after it — here a COMPOSITE, whose components are then walked and
   * dragged into the subset. Ask for an empty glyph and a subsetter reading
   * `locaAt(g + 2)` quietly keeps a glyph nobody named.
   *
   * ⚠ And the kept glyphs' source spans must be MULTIPLES OF FOUR, or `i <= to`'s
   * one extra byte per glyph disappears into the padding that rounds every
   * outline up to 4 — 22 bytes and 23 bytes both pad to 24.
   */
  const font = buildFont({ numGlyphs: 8, empty: [2] });
  const src = glyphOutlines(font);
  assert.equal(src.get(2)!.length, 0, "precondition: glyph 2 is not empty — the composite-drag reading cannot be seen");
  assert.equal(src.get(3)![0] * 256 + src.get(3)![1], 0xffff,
    "precondition: glyph 3 is no longer a COMPOSITE, so a span running into it drags nothing in");
  assert.equal(src.get(0)!.length % 4, 0,
    `precondition: glyph 0's outline is ${src.get(0)!.length} bytes, not a multiple of four — one byte too many would round away into the padding`);

  const sub = subsetFont(font, [2]);
  assert.ok(sub, "the subset was refused");
  const got = glyphOutlines(sub);

  // `.notdef` is always kept; glyph 2 was asked for. Nothing else was.
  const kept = new Set([0, 2]);
  for (let g = 0; g < 8; g++) {
    const want = src.get(g)!;
    const have = got.get(g)!;
    if (!kept.has(g)) {
      assert.equal(have.length, 0,
        `glyph ${g} was not asked for and was not reachable from one that was, yet carries ${have.length} bytes`);
      continue;
    }
    // The outline itself, byte for byte, then the padding that follows it.
    assert.deepEqual(have.slice(0, want.length), want,
      `glyph ${g}'s outline in the subset is not the outline it was copied from`);
    assert.equal(have.length, want.length + ((4 - (want.length % 4)) % 4),
      `glyph ${g} occupies ${have.length} bytes in the subset for a ${want.length}-byte outline — it was copied too long, or padded to something other than 4`);
    for (let i = want.length; i < have.length; i++)
      assert.equal(have[i], 0, `glyph ${g}'s padding at ${i} is not zero — real bytes were copied past the outline`);
  }
});

test("⚠⚠ a COMPOSITE truncated flush with its component's id still names that component", () => {
  /**
   * ▶▶ The component walk reads `flags` and `glyphIndex` — four bytes — and its
   * guard is `at + 4 > to`. **`at + 4 === to` is a component id that is entirely
   * present in a glyph with no room for the arguments that should follow it**:
   * the last four bytes of a truncated composite. Both bytes of the id are
   * there and readable; refusing them loses a component that the font names.
   *
   * ⚠⚠ **AND WHAT IS LOST IS THE FAILURE THIS MODULE EXISTS TO PREVENT.** Drop
   * the component and `Ż` keeps its reference to a glyph that was blanked — a
   * dot accent over nothing, in the language nobody testing it reads. That is
   * the same defect as dropping a component for any other reason; the guard is
   * the only difference.
   *
   * ⚠ No other test can reach this boundary: a well-formed component record is
   * at least SIX bytes (flags, id, and two argument bytes), so `at + 4` is never
   * `to` in `buildFont`'s ordinary composite — it is `to - 2`.
   */
  const font = buildFont({ numGlyphs: 8, compositeArgs: 0 });
  const src = glyphOutlines(font);
  assert.equal(src.get(3)!.length, 14,
    "precondition: glyph 3 is not 14 bytes, so the component's id does not end flush with the glyph and `at + 4 === to` is never reached");
  assert.equal(src.get(3)![0] * 256 + src.get(3)![1], 0xffff,
    "precondition: glyph 3 no longer decodes as a composite — the walk is never entered");
  // The ordinary composite, for contrast: two argument bytes, and `at + 4` two
  // bytes short of the end. The row below is about the flush case ALONE.
  assert.equal(glyphOutlines(buildFont({ numGlyphs: 8 })).get(3)!.length, 16,
    "precondition: the DEFAULT composite is no longer 16 bytes, so `compositeArgs` is not the only thing this fixture changed");

  const sub = subsetFont(font, [3]);
  assert.ok(sub, "the subset was refused");
  const kept = glyphBytes(sub);
  assert.ok(kept.get(3)! > 0, "the control — the composite itself was dropped, so nothing reached the component walk");
  assert.ok(kept.get(1)! > 0,
    "the component named by a composite truncated flush with its id was dropped, leaving a dangling reference");
});

/* ─── the flush boundary: a buffer that ends EXACTLY where a guard looks ───── */

/**
 * ⚠⚠ **THE ONE INPUT EVERY `at + n > bytes.length` GUARD IN THIS PARSER TURNS
 * ON, AND THE ONE INPUT NOTHING HERE HAD EVER SUPPLIED.** `>` and `>=` differ on
 * a single buffer length — `bytes.length === at + n` — the last field of the
 * font being also the last bytes of the file. Everything shorter is refused by
 * both readings and everything longer is accepted by both.
 *
 * ⛔ *"bytes that are not a font subset to null rather than to rubbish"* feeds
 * `[1, 2, 3]` and an empty array: **arbitrary rubbish, refused long before any
 * of these guards is reached.** Rubbish cannot land on a boundary; only a real
 * font cut to a computed offset can.
 *
 * ⚠ Cutting flush is only half of it. **The loop bound above each guard is the
 * other half**: one extra iteration steps one record, glyph, segment or group
 * PAST the end, where the guard the pristine code already carries fires and
 * refuses a font it should have accepted. So one truncated fixture answers both
 * — which is why they are asserted together, in one test, per boundary.
 */
const truncateTo = (font: Uint8Array, end: number) => font.slice(0, end);

test("⚠⚠ a font whose LAST METRIC ends flush with the file is read, not refused", () => {
  /**
   * `hmtx` holds `numberOfHMetrics` four-byte pairs — an advance and a left-side
   * bearing — and the parser reads only the advance. **A font whose file ends
   * after the last advance, with that final bearing cut off, still carries every
   * advance the parser wants**, and `at + 2 > bytes.length` is written the way it
   * is to accept exactly that.
   *
   * ⚠ `numberOfHMetrics` is EIGHT against six glyphs, which is what puts the
   * loop's extra iteration inside the `g < numberOfHMetrics` branch where it can
   * reach the guard at all. A font declaring more metrics than glyphs is
   * malformed in a way real fonts are not — but it is what makes the two
   * readings of the loop bound differ, and `advances` is sized by `numGlyphs`
   * so the extra write goes nowhere and is invisible.
   */
  const whole = buildFont({ numGlyphs: 6, metrics: [0, 500, 600, 700, 800, 900, 250, 250], last: "hmtx" });
  const hmtx = tableDir(whole).get("hmtx")!;
  assert.equal(hmtx.off + hmtx.len, whole.length,
    "precondition: `hmtx` is not the last table in the file — cutting the file flush would destroy a table the parser needs");

  // The control FIRST: the untruncated font parses and reports its advances.
  const before = parseFont(whole);
  assert.ok(before, "the control — the untruncated font does not parse, so nothing below is about the cut");
  assert.equal(advanceOf(before, 5), 900);

  // Flush with the last advance the parser reads: glyph 5's, at `hmtx.off + 20`,
  // two bytes wide. The file ends at `at + 2` — the guard's own boundary.
  const at = hmtx.off + 5 * 4;
  const cut = truncateTo(whole, at + 2);
  assert.equal(cut.length, at + 2, "the fixture did not cut where it says it did");
  assert.ok(cut.length < whole.length, "the cut removed nothing — the file was already this short");

  const f = parseFont(cut);
  assert.ok(f, "a font whose last advance ends flush with the file was REFUSED — `at + 2 > bytes.length` is reading the boundary as an overrun");
  assert.equal(advanceOf(f, 5), 900,
    "the advance sitting flush against the end of the file did not come back — it was skipped rather than read");
  assert.equal(advanceOf(f, 1), 500, "an ordinary advance stopped reading — the control fails");
  assert.equal(f.numGlyphs, 6, "the glyph count changed under the cut");
});

/* ─── cmap subtables laid out BY HAND, because their offsets are the subject ── */

const B16 = (v: number) => [(v >> 8) & 0xff, v & 0xff];
const B32 = (v: number) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];

/**
 * A format-4 subtable with its `idDelta`, `idRangeOffset` and `glyphIdArray`
 * spelled out.
 *
 * ⚠ `buildFont`'s own format 4 always writes `idRangeOffset = 0` — the delta
 * path — so **the `glyphIdArray` branch, and the bounds check inside it, have
 * never run in this file at all.**
 */
function fmt4(
  segments: Array<{ start: number; end: number; delta: number; ro: number }>,
  glyphIdArray: number[] = [],
  reservedPad = 0,
): number[] {
  const n = segments.length;
  return [
    ...B16(4), ...B16(16 + n * 8 + glyphIdArray.length * 2), ...B16(0),
    ...B16(n * 2), ...B16(0), ...B16(0), ...B16(0),
    ...segments.flatMap((s) => B16(s.end)),
    ...B16(reservedPad),
    ...segments.flatMap((s) => B16(s.start)),
    ...segments.flatMap((s) => B16(s.delta)),
    ...segments.flatMap((s) => B16(s.ro)),
    ...glyphIdArray.flatMap(B16),
  ];
}

/** A format-12 subtable from `[startCharCode, endCharCode, startGlyphId]` groups. */
function fmt12(groups: Array<[number, number, number]>): number[] {
  return [
    ...B16(12), ...B16(0), ...B32(16 + groups.length * 12), ...B32(0), ...B32(groups.length),
    ...groups.flatMap(([s, e, g]) => [...B32(s), ...B32(e), ...B32(g)]),
  ];
}

/**
 * A whole `cmap` table: the record array, then the subtable bodies.
 *
 * `ghost` writes EIGHT MORE BYTES between the records and the bodies, shaped
 * like a record and pointing at a real subtable — **the bytes a record read one
 * past `numTables` lands on.** No record names them and no reading of the
 * pristine code ever looks at them; a font with padding after its record array
 * is ordinary.
 *
 * `offsetFromEnd` overrides a record's offset to point that many bytes back from
 * the END of the table — how a test aims a record at a flush boundary without
 * knowing the file layout in advance.
 */
function cmapTable(
  subs: Array<{ platform: number; encoding: number; body: number[]; offsetFromEnd?: number }>,
  opts: {
    ghost?: { platform: number; encoding: number; sub: number };
    tail?: number[];
    /**
     * How many subtables the table DECLARES. Fewer than it carries leaves a body
     * present in the file that no record names — which is what a font that
     * dropped a subtable and left its bytes behind looks like.
     */
    declared?: number;
  } = {},
): number[] {
  const declared = opts.declared ?? subs.length;
  assert.ok(declared <= subs.length, "a cmap cannot declare more subtables than it carries");
  const headerLen = 4 + declared * 8 + (opts.ghost ? 8 : 0);
  const offsets: number[] = [];
  let run = headerLen;
  for (const s of subs) { offsets.push(run); run += s.body.length; }
  const total = run + (opts.tail ?? []).length;
  const recs = subs.slice(0, declared).flatMap((s, i) =>
    [...B16(s.platform), ...B16(s.encoding),
     ...B32(s.offsetFromEnd === undefined ? offsets[i] : total - s.offsetFromEnd)]);
  const ghost = opts.ghost
    ? [...B16(opts.ghost.platform), ...B16(opts.ghost.encoding), ...B32(offsets[opts.ghost.sub])]
    : [];
  return [...B16(0), ...B16(declared), ...recs, ...ghost, ...subs.flatMap((s) => s.body), ...(opts.tail ?? [])];
}

/** A font ending EXACTLY at the end of its `cmap` table, alignment padding cut off. */
function cmapFlush(cmapRaw: number[], rest: Built = {}): Uint8Array {
  const whole = buildFont({ ...rest, cmapRaw, last: "cmap" });
  const t = tableDir(whole).get("cmap")!;
  assert.equal(t.len, cmapRaw.length, "the directory does not describe the cmap table this fixture handed it");
  assert.ok(t.off + t.len <= whole.length, "the cmap table runs past the end of the font");
  const cut = truncateTo(whole, t.off + t.len);
  assert.equal(cut.length, t.off + cmapRaw.length,
    "the font was not cut flush with the end of its cmap table");
  return cut;
}

test("⚠⚠ a glyph id in the LAST TWO BYTES of the file is read, and one segment past the end is not", () => {
  /**
   * ▶▶ **THE `glyphIdArray` BRANCH, WHICH NOTHING HERE HAD EVER TAKEN.** When a
   * segment carries a non-zero `idRangeOffset` the glyph comes from an array at
   * the end of the subtable, addressed from the `idRangeOffset` SLOT itself. The
   * last entry of that array is the last thing in the table — and in a font whose
   * `cmap` is the last table, the last two bytes of the FILE.
   *
   * ⚠⚠ **AND THE SEGMENT LOOP'S OWN OFF-BY-ONE IS READABLE HERE FOR A REASON
   * THAT IS WORTH SPELLING OUT.** A segment one past the end reads its `endCode`
   * from the RESERVED PAD (0) and its `startCode` from the first `idDelta`, so it
   * only becomes live when that delta is ZERO — which is what a segment mapping a
   * character to the glyph of the same number has. Its own delta then comes from
   * the first `idRangeOffset` and its range offset from the first `glyphIdArray`
   * entry, so a phantom mapping of **code point 0** appears with a glyph id taken
   * from a field that is not a glyph id at all. Every one of those values is
   * ordinary here: `idDelta = 0` because the segment is addressed through the
   * array, `glyphIdArray[0] = 0` because U+0041 is deliberately unmapped.
   */
  const sub = fmt4(
    [
      // idRangeOffset 4 — from the slot, past the second segment's slot, to
      // glyphIdArray[0]. idDelta 0, so the array's value IS the glyph id.
      { start: 0x41, end: 0x43, delta: 0, ro: 4 },
      { start: 0xffff, end: 0xffff, delta: 1, ro: 0 },
    ],
    [0, 7, 9],   // U+0041 unmapped, U+0042 → 7, U+0043 → 9 (the last two bytes)
  );
  const font = cmapFlush(cmapTable([{ platform: 3, encoding: 1, body: sub }]));

  const f = parseFont(font);
  assert.ok(f, "the font did not parse at all — every assertion below would be about nothing");
  assert.equal(glyphFor(f, 0x42), 7, "the control — the glyphIdArray path is not being read at all");
  assert.equal(glyphFor(f, 0x43), 9,
    "the glyph id sitting in the LAST TWO BYTES of the file was dropped — `at + 2 > b.length` is reading the boundary as an overrun");
  assert.equal(glyphFor(f, 0x41), 0,
    "precondition: U+0041's glyphIdArray entry is no longer 0 — a segment past the end would read a non-zero range offset and this test would measure a different mechanism");
  assert.equal(glyphFor(f, 0),
    0, "code point 0 is MAPPED — a segment past the end of the segment array was walked, and the reserved pad and the first idDelta were read as its range");

  // The craft, checked off the bytes: the last glyph id really is flush with the
  // end of the file, so the boundary above is the one this test claims to be at.
  const cmapT = tableDir(font).get("cmap")!;
  const subOff = cmapT.off + 12;               // version, numTables, one record
  assert.equal(subOff + 16 + 2 * 8 + 3 * 2, font.length,
    "the fixture's last glyphIdArray entry is not the last two bytes of the file");
});

test("⚠⚠ a format-12 GROUP flush with the end of the file is read, and one group past it is not", () => {
  /**
   * ⛔⛔ **THIS PAIR CANNOT BE KILLED BY ONE FIXTURE, AND THE REASON IS
   * ARITHMETIC RATHER THAN EFFORT.** The guard `at + 12 > b.length` parts company
   * with `>=` on a buffer that ends EXACTLY at the last group — and the loop
   * bound's extra iteration starts at that same address, where the pristine guard
   * then fires and changes nothing. **A file cut flush with the group array makes
   * the guard visible and the loop bound invisible; twelve readable bytes after
   * the group array does the exact opposite.** One buffer cannot be both, so
   * there are two fonts here and one test.
   */
  const groups: Array<[number, number, number]> = [[0x41, 0x41, 1], [0x42, 0x42, 2]];

  // ── A. cut flush with the last group. `at + 12 === b.length` for group 1.
  const flush = cmapFlush(cmapTable([{ platform: 3, encoding: 10, body: fmt12(groups) }]));
  const cmapA = tableDir(flush).get("cmap")!;
  assert.equal(cmapA.off + 12 + 16 + 2 * 12, flush.length,
    "font A is not cut flush with its last group — the guard's boundary is not where this test says");

  const a = parseFont(flush);
  assert.ok(a, "font A did not parse");
  assert.equal(glyphFor(a, 0x41), 1, "the control — the first group was not read either");
  assert.equal(glyphFor(a, 0x42), 2,
    "the group ending flush with the end of the file was skipped — `at + 12 > b.length` is reading the boundary as an overrun");

  // ── B. the same table with TWELVE MORE BYTES after the group array, shaped
  //    like a group and mapping U+2660. `nGroups` still says two, so no reading
  //    of the pristine code reaches them.
  const trailing = cmapFlush(cmapTable(
    [{ platform: 3, encoding: 10, body: fmt12(groups) }],
    { tail: [...B32(0x2660), ...B32(0x2660), ...B32(5)] },
  ));
  const cmapB = tableDir(trailing).get("cmap")!;
  assert.equal(cmapB.off + 12 + 16 + 3 * 12, trailing.length,
    "font B's trailing bytes are not exactly one group's worth, flush with the end of the file");

  const b = parseFont(trailing);
  assert.ok(b, "font B did not parse");
  assert.equal(glyphFor(b, 0x42), 2, "the control — font B's declared groups were not read");
  /**
   * ⚠⚠ **THIS ASSERTION HOLDS TWO THINGS AT ONCE, AND THE SECOND IS WORTH
   * NAMING SO IT CANNOT BE WEAKENED BY ACCIDENT.** U+2660 is 0x261E code points
   * above the declared groups' own range — well inside the 0x10000 a group is
   * allowed to span. So it is unmapped only while the group loop is bounded by
   * `c <= end` AND by that span; read as `c <= end OR c - start < 0x10000`, a
   * one-character group runs 65,536 characters and swallows this one. Measured:
   * both readings die here.
   */
  assert.equal(glyphFor(b, 0x2660), 0,
    "a group PAST the declared group count was read: twelve bytes of trailing padding were taken as a mapping — or a group's own range ran past its endCharCode");
});

test("⚠⚠ a cmap subtable in the last two bytes of the file is REFUSED, not silently replaced", () => {
  /**
   * ▶▶ A record whose offset points at the final two bytes of the file names a
   * subtable whose FORMAT WORD is readable and whose BODY is not. The parser
   * reads that format word — the bytes are there — chooses the subtable it names,
   * finds no mappings in it, and refuses the font.
   *
   * ⛔ **THE ALTERNATIVE IS WORSE THAN A REFUSAL, WHICH IS WHY THIS IS PINNED.**
   * Skip the truncated record and a DIFFERENT subtable is chosen — a font that
   * declares a format-12 Unicode cmap silently maps through a format-4 one
   * instead, and the caller is told nothing. `parseFont` returning null is loud:
   * `pdf.ts` embeds or it does not, and the caller is told which.
   *
   * ⚠ The refusal is asserted against a CONTROL — the same table without the
   * truncated record — so "returns null" cannot pass for any of the dozen other
   * reasons a font is refused.
   */
  const good = { platform: 3, encoding: 1, body: fmt4([
    { start: 0x41, end: 0x41, delta: (1 - 0x41) & 0xffff, ro: 0 },
    { start: 0xffff, end: 0xffff, delta: 1, ro: 0 },
  ]) };

  // The last two bytes of the table are `00 0C` — a format-12 header with
  // nothing behind it. `offsetFromEnd: 2` aims record 0 exactly at them.
  const cut = cmapFlush(cmapTable(
    [{ ...good, offsetFromEnd: 2 }, good],
    { tail: [...B16(12)] },
  ));
  const cmapT = tableDir(cut).get("cmap")!;
  const dv = new DataView(cut.buffer, cut.byteOffset, cut.byteLength);
  assert.equal(cmapT.off + dv.getUint32(cmapT.off + 8), cut.length - 2,
    "record 0 does not point at the last two bytes of the file — the craft did not land");
  assert.equal(dv.getUint16(cut.length - 2), 12,
    "the last two bytes of the file do not read as a format-12 subtable header");

  assert.equal(parseFont(cut), null,
    "a font whose chosen cmap subtable has no body was accepted — the truncated record was skipped and a different subtable answered in its place");

  // The control: the identical table with only the intact record parses, so the
  // refusal above is about the truncated record and nothing else.
  const control = cmapFlush(cmapTable([good], { tail: [...B16(12)] }));
  const f = parseFont(control);
  assert.ok(f, "the control font was refused — the null above cannot be attributed to the truncated record");
  assert.equal(glyphFor(f, 0x41), 1, "the control font's own mapping is wrong");
});

test("⚠⚠ a subtable record PAST the declared count is not read — padding is not a record", () => {
  /**
   * ▶▶ Eight bytes of padding between a `cmap`'s record array and its first
   * subtable is ordinary. Read as a record, those bytes name a platform, an
   * encoding and an offset — and if they point at a format-12 subtable,
   * **format 12 outranks the format 4 the font actually declares** and every
   * character in the document maps to a different glyph. The wrong choice is
   * not a crash: it is a page that renders confidently in nonsense.
   *
   * ⚠ The two subtables map U+0041 to DIFFERENT glyphs, which is the only way to
   * tell which one was read. The format-12 body is present in the file and named
   * by no record — the shape a font that dropped a subtable and left its bytes
   * behind has.
   */
  const subs = [
    { platform: 3, encoding: 1, body: fmt4([
      { start: 0x41, end: 0x41, delta: (1 - 0x41) & 0xffff, ro: 0 },
      { start: 0xffff, end: 0xffff, delta: 1, ro: 0 },
    ]) },
    { platform: 3, encoding: 10, body: fmt12([[0x41, 0x41, 5]]) },
  ];

  const font = buildFont({
    cmapRaw: cmapTable(subs, { declared: 1, ghost: { platform: 3, encoding: 10, sub: 1 } }),
  });
  const dv = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const cmapT = tableDir(font).get("cmap")!;
  assert.equal(dv.getUint16(cmapT.off + 2), 1,
    "the fixture declares more than one subtable — a SECOND record would then be read by every reading and this measures nothing");

  const f = parseFont(font);
  assert.ok(f, "the font did not parse");
  assert.equal(f.cmap.size, 1, "the declared subtable maps something other than the one character it declares");
  assert.equal(glyphFor(f, 0x41), 1,
    "U+0041 came back as the UNDECLARED subtable's glyph — a record was read past `numTables`, and eight bytes of padding chose the font's cmap");

  // The control: the SAME undeclared subtable, declared. It really does map
  // U+0041 to 5, so the assertion above is about which record was read and not
  // about a subtable that never mapped anything.
  const declared = parseFont(buildFont({ cmapRaw: cmapTable(subs) }));
  assert.ok(declared, "the two-record control did not parse");
  assert.equal(glyphFor(declared, 0x41), 5,
    "the control — the format-12 subtable does not map U+0041 to 5, so the kill above could not have been seen");
});

/* ─── the table DIRECTORY, ending flush with the last byte of the file ─────── */

/**
 * A font whose table directory ends EXACTLY at the last byte of the file, with
 * every table's data inside it.
 *
 * ⚠⚠ **THAT SHAPE IS NOT A FLOURISH — IT IS THE ONLY SHAPE THE BOUNDARY HAS.**
 * `rec + 16 > bytes.length` is the directory's overrun check, and the record it
 * disagrees with `>=` about is the one ending on the final byte. A record ends
 * on the final byte only if it is the LAST record, and the last record ends on
 * the final byte only if NOTHING FOLLOWS THE DIRECTORY. So a font that reaches
 * this boundary has no room for tables after its directory, and must therefore
 * point at data inside it. ⛔ **Truncating an ordinary font to `rec + 16` does
 * NOT reach it**: every table offset then points past the end, `unitsPerEm`
 * reads 0, and BOTH readings return null for a reason that has nothing to do
 * with the guard. Measured before this was written.
 *
 * ⚠ Nothing in the format forbids it. Table offsets are absolute and
 * unconstrained; the directory is a complete, self-consistent 300 bytes. What
 * the mutant refuses is a directory that is entirely present.
 *
 * ⚠ It is built with `Uint8Array` writes rather than through `buildFont`,
 * because `buildFont` lays tables out after the directory by construction —
 * which is the one thing this font must not do.
 */
function directoryFlushFont(): Uint8Array {
  const N = 18;
  const LEN = 12 + N * 16;
  const b = new Uint8Array(LEN);
  const put = (at: number, v: number[]) => b.set(v, at);

  // The data regions, all inside the directory, in the space belonging to
  // records 7 and after — records this font declares and no table uses.
  const CMAP = 124, HEAD = 168, HHEA = 222, MAXP = 258, HMTX = 264, LOCA = 268, GLYF = 274;

  put(0, [...B32(0x00010000), ...B16(N), ...B16(0), ...B16(0), ...B16(0)]);
  const records: Array<[string, number, number]> = [
    ["head", HEAD, 54], ["hhea", HHEA, 36], ["hmtx", HMTX, 4], ["maxp", MAXP, 6],
    ["cmap", CMAP, 44], ["loca", LOCA, 6], ["glyf", GLYF, 8],
  ];
  records.forEach(([name, off, len], i) => {
    const rec = 12 + i * 16;
    put(rec, [...[...name].map((c) => c.charCodeAt(0)), ...B32(0), ...B32(off), ...B32(len)]);
  });

  put(HEAD + 18, B16(1000));                                     // unitsPerEm
  put(HEAD + 36, [-100, -200, 1000, 900].flatMap((v) => B16(v & 0xffff)));
  put(HEAD + 50, B16(0));                                        // indexToLocFormat: short
  put(HHEA + 4, B16(800));                                       // ascent
  put(HHEA + 6, B16(-200 & 0xffff));                             // descent
  put(HHEA + 34, B16(1));                                        // numberOfHMetrics
  put(MAXP + 4, B16(2));                                         // numGlyphs
  put(HMTX, [...B16(600), ...B16(0)]);                           // one metric
  put(CMAP, cmapTable([{ platform: 3, encoding: 1, body: fmt4([
    { start: 0x41, end: 0x41, delta: (1 - 0x41) & 0xffff, ro: 0 },
    { start: 0xffff, end: 0xffff, delta: 1, ro: 0 },
  ]) }]));
  put(LOCA, [...B16(0), ...B16(4), ...B16(4)]);                   // glyph 0 is 8 bytes, glyph 1 empty
  put(GLYF, [...B16(0), ...B16(0), ...B16(0), ...B16(0)]);        // a zero-contour outline

  /**
   * ⚠⚠ **THE PRECONDITIONS. The data regions sit UNDER the tag fields of records
   * 7 and after**, so four data bytes in every sixteen are also read as a table
   * name — and a name that collided with a real one would be `set` LAST and
   * silently replace the table it collides with, breaking this font for a reason
   * with nothing to do with the guard.
   */
  assert.equal(b.length, 12 + N * 16, "the directory does not end flush with the file");
  const named = records.map(([n]) => n);
  for (let i = records.length; i < N; i++) {
    const rec = 12 + i * 16;
    const t = String.fromCharCode(b[rec], b[rec + 1], b[rec + 2], b[rec + 3]);
    assert.ok(!named.includes(t),
      `precondition: the data under record ${i} spells the table name ${JSON.stringify(t)}, which would overwrite the real one`);
    assert.ok(!["post", "cvt ", "fpgm", "prep"].includes(t),
      `precondition: the data under record ${i} spells ${JSON.stringify(t)}, a table the parser or the subsetter would then read`);
  }
  return b;
}

test("⚠⚠ a table directory ending FLUSH with the last byte of the file is complete, not overrun", () => {
  /**
   * ▶▶ Two rows of the record meet in each of two functions here. The guard
   * refuses a directory whose LAST RECORD ends on the final byte; the loop bound
   * above it reads ONE RECORD PAST the count and hits that same guard, which in
   * this font is past the end of the file. **Both readings turn a font this
   * parses today into `null`** — and null is not a degradation, it is `pdf.ts`
   * falling back to WinAnsi and the accented letters vanishing from the
   * deliverable, which is the whole reason this module exists.
   */
  const font = directoryFlushFont();
  const dv = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const n = dv.getUint16(4);
  assert.equal(12 + n * 16, font.length,
    "the fixture's directory does not end on the last byte of the file — neither row's boundary is reached");

  const f = parseFont(font);
  assert.ok(f, "a font whose directory ends flush with the file was REFUSED — a complete directory was read as an overrun, or a record past the count was read");
  assert.equal(f.unitsPerEm, 1000, "the head table was not found where the directory says it is");
  assert.equal(f.numGlyphs, 2);
  assert.equal(f.ascent, 800);
  assert.equal(glyphFor(f, 0x41), 1, "the cmap inside the directory was not read");
  assert.equal(advanceOf(f, 1), 600, "the hmtx inside the directory was not read");

  // The same boundary, in the subsetter's own copy of the directory loop.
  const sub = subsetFont(font, []);
  assert.ok(sub, "the subsetter REFUSED a font whose directory ends flush with the file");
  assert.ok(glyphBytes(sub).get(0)! > 0, ".notdef came back empty — the subset is not carrying the glyf this font declares");
  const again = parseFont(sub);
  assert.ok(again, "the subset of this font does not parse");
  assert.equal(again.numGlyphs, 2, "the subset changed the glyph count");
});

/* ─── the last of the boundaries: values that sit ON a comparison, not near it ─ */

test("⚠⚠ U+FFFF is a BMP character — its /ToUnicode value is FOUR digits, not a surrogate pair", () => {
  /**
   * ▶▶ `font.ts:317`'s `cp <= 0xffff` is the whole of the decision between a
   * four-digit value and a UTF-16 surrogate pair, and `<` moves that decision by
   * one code point: **U+FFFF, the last character of the BMP, is then encoded as
   * a pair.** Not a crash — a `<D7FFDFFF>` value that a reader dutifully decodes
   * into two lone surrogates, so copying the character out of the PDF yields
   * mojibake for the one character the module was told to preserve exactly.
   *
   * ⛔ **NO FONT IS INVOLVED AND NONE IS NEEDED.** `toUnicodeCMap` takes the
   * gid → character map directly; a fixture font would only decide which
   * characters reach it, which is not what this line reads.
   *
   * ⚠ U+10000 is here as the OTHER side of the same boundary — the first
   * character that genuinely needs a pair — so a reading that dropped the
   * surrogate branch outright cannot pass either.
   */
  const cmap = toUnicodeCMap(new Map([
    [1, "￿"],        // U+FFFF — the last BMP code point
    [2, "\u{10000}"],     // U+10000 — the first that needs a surrogate pair
  ]));

  const afterRange = cmap.split("endcodespacerange\n");
  assert.equal(afterRange.length, 2, "the CMap has no codespacerange — the body cannot be isolated");
  const body = afterRange[1].split("endcmap")[0];

  assert.equal(
    body,
    "2 beginbfchar\n<0001> <FFFF>\n<0002> <D800DC00>\nendbfchar\n",
    "U+FFFF was not written as the four digits FFFF — the BMP boundary is read exclusively and the last BMP character came out as a pair of lone surrogates",
  );
});

test("⚠⚠ a glyph id PAST the last advance is ZERO width, not NaN", () => {
  /**
   * ▶▶ `font.ts:255`'s `gid < font.advances.length` guards a `Uint16Array`
   * index, and `<=` admits exactly one more: `gid === advances.length`. A typed
   * array does not throw there — **it yields `undefined`** — so the width becomes
   * `Math.round((undefined * 1000) / unitsPerEm)`, which is `NaN`.
   *
   * ⛔ **AND `NaN` IS THE WORST POSSIBLE ANSWER HERE, WHICH IS WHY THE ROW IS
   * WORTH THE FIXTURE.** It is not a wrong width that shows as crooked text: it
   * propagates through `measure()` into every fitting calculation the caller
   * makes and into the `/W` array as the token `NaN`, which is not a PDF number
   * at all. A `0` is a glyph the font does not have, reported as having no
   * width — the truth about a font that was asked for a glyph past its end.
   *
   * ⚠ Reached two ways, because they fail differently: directly, and through a
   * font whose OWN cmap names a glyph it does not have. The second is malformed
   * but real — a subsetter that dropped glyphs without rewriting the cmap makes
   * exactly this font — and it is the route by which a document reaches the line
   * without anyone passing a bad gid by hand.
   */
  const f = parseFont(buildFont({ numGlyphs: 8 }))!;
  assert.ok(f, "the fixture font did not parse");
  assert.equal(f.advances.length, f.numGlyphs,
    "precondition: `advances` is not sized by `numGlyphs`, so `numGlyphs` is not the index the guard turns on");
  assert.equal(advanceOf(f, 7), 250, "the control — the LAST real glyph's advance is already wrong");

  const past = advanceOf(f, f.numGlyphs);
  assert.ok(Number.isFinite(past),
    `a glyph id one past the last advance reported ${past} — an out-of-range typed-array read reached the arithmetic`);
  assert.equal(past, 0, "a glyph the font does not have must report no width");

  // ── the same line reached through a font whose cmap names glyph `numGlyphs`.
  const strays = buildFont({
    numGlyphs: 8,
    cmapRaw: cmapTable([{ platform: 3, encoding: 1, body: fmt4([
      { start: 0x41, end: 0x41, delta: (8 - 0x41) & 0xffff, ro: 0 },
      { start: 0xffff, end: 0xffff, delta: 1, ro: 0 },
    ]) }]),
  });
  const g = parseFont(strays)!;
  assert.ok(g, "the stray-mapping font did not parse");
  assert.equal(glyphFor(g, 0x41), g.numGlyphs,
    "precondition: U+0041 does not map to `numGlyphs` — this font does not reach the guard's boundary at all");
  assert.equal(measure(g, "A", 20), 0,
    "a character mapped to a glyph past the end of the font measured as NaN — the width of a missing glyph poisoned every fitting calculation downstream");
});

test("⚠⚠ a glyphIdArray entry gets the segment's idDelta added, and a ZERO entry stays unmapped", () => {
  /**
   * ▶▶ **THE `glyphIdArray` BRANCH'S OWN ARITHMETIC.** `font.ts:189` reads
   * `if (g !== 0) g = (g + delta) & 0xffff` — the format's rule that a non-zero
   * array entry is still offset by `idDelta`, and that a ZERO entry means "this
   * character has no glyph" and must NOT be offset into a real one.
   * `===` inverts both halves at once: every real entry loses its delta, and
   * every hole gains one.
   *
   * ⛔⛔ **A FIXTURE WITH `idDelta === 0` PROVES NOTHING HERE**, and every
   * format-4 fixture in this file until now had one — `buildFont`'s own always
   * writes `delta = g - cp` with `ro = 0`, and the one hand-laid `glyphIdArray`
   * test above deliberately uses `delta = 0` because a segment past the end of
   * its segment array only becomes live at that value. At `delta === 0` the two
   * readings agree on every entry, real or hole. So this segment carries BOTH a
   * non-zero `idRangeOffset` and a non-zero `idDelta`.
   */
  const DELTA = 2;
  const sub = fmt4(
    [
      // ro 4 — from segment 0's own slot, past segment 1's slot, to glyphIdArray[0].
      { start: 0x41, end: 0x43, delta: DELTA, ro: 4 },
      { start: 0xffff, end: 0xffff, delta: 1, ro: 0 },
    ],
    [5, 0, 3],   // U+0041 → 5+2, U+0042 → a HOLE, U+0043 → 3+2
  );
  const font = buildFont({ numGlyphs: 8, cmapRaw: cmapTable([{ platform: 3, encoding: 1, body: sub }]) });

  const f = parseFont(font);
  assert.ok(f, "the font did not parse — every assertion below would be about nothing");

  assert.equal(glyphFor(f, 0x41), 5 + DELTA,
    "the glyphIdArray entry did not get idDelta added — a non-zero entry was taken as the glyph id raw, and every character in the segment renders as the glyph two places before the right one");
  assert.equal(glyphFor(f, 0x43), 3 + DELTA,
    "the last entry of the glyphIdArray did not get idDelta added either");
  assert.equal(glyphFor(f, 0x42), 0,
    "a ZERO glyphIdArray entry was offset by idDelta into a real glyph — a character the font declares it has no glyph for now renders as an arbitrary one");

  // The whole mapping, so an entry appearing from somewhere else cannot hide.
  assert.deepEqual([...f.cmap.entries()].sort((a, b) => a[0] - b[0]), [[0x41, 7], [0x43, 5]],
    "the segment mapped something other than its two non-zero entries");

  // ⚠ The controls on the fixture, off the values it was handed: without BOTH
  // of these the two readings of `:189` produce the same map.
  assert.notEqual(DELTA, 0,
    "precondition: idDelta is zero — `g` and `(g + delta) & 0xffff` are then the same number and this test measures nothing");
  assert.notEqual(glyphFor(f, 0x41), 5,
    "precondition: the delta-applied glyph id equals the raw array entry, so the two readings cannot be told apart here");
});

test("⚠⚠ a format-12 group spans at most 65,536 code points — the 65,537th is NOT mapped", () => {
  /**
   * ▶▶ `font.ts:209`'s `c - start < 0x10000` is the only bound on a format-12
   * group that means anything: `endCharCode` is a 32-bit field a malformed or
   * hostile font can set to 0xFFFFFFFF, and without the span cap the loop would
   * run four billion times building a `Map` of four billion entries. `<=` does
   * not remove the cap — it moves it by one, which is why nothing had caught it.
   *
   * ⛔ **THIS IS NOT AN EXACT-COINCIDENCE INPUT THAT HAS TO BE HOPED FOR.**
   * `startCharCode` and `endCharCode` are two integers written into a byte
   * array; a group whose span is exactly 0x10000 is authored here, not found.
   *
   * ⚠ Two preconditions the fixture must hold, or the observable disappears:
   * `startGlyphId` is 1 rather than 0, and no glyph id in the range comes back
   * zero — `if (g) map.set(c, g)` drops a zero, so the boundary character would
   * be unmapped under BOTH readings if it landed on one.
   */
  const START = 0x30000;
  const END = START + 0x10000;     // the 65,537th code point of the group
  const STARTGID = 1;

  const font = buildFont({
    numGlyphs: 8,
    cmapRaw: cmapTable([{ platform: 3, encoding: 10, body: fmt12([[START, END, STARTGID]]) }]),
  });
  const f = parseFont(font);
  assert.ok(f, "the font did not parse");

  assert.equal(END - START, 0x10000,
    "precondition: the group does not span exactly 0x10000 + 1 code points, so neither reading is at its boundary");
  assert.ok(STARTGID > 0,
    "precondition: startGlyphId is 0 — the first code point of the group would map to `.notdef` and be dropped");

  // The controls: the group really is read, at both of its own ends.
  assert.equal(glyphFor(f, START), STARTGID, "the control — the group's first code point was not mapped at all");
  assert.equal(glyphFor(f, END - 1), STARTGID + 0xffff,
    "the 65,536th code point of the group was not mapped — the span cap is one short and the group is being truncated");

  assert.equal(glyphFor(f, END), 0,
    "the 65,537th code point of a format-12 group was mapped — a group's span cap admits one more character than the 0x10000 it declares, and the only bound on a hostile endCharCode is off by one");
  assert.equal(f.cmap.size, 0x10000,
    `a group declaring a span of 0x10000 produced ${f.cmap.size} mappings rather than 65,536`);
});

test("⚠⚠ the subset's `loca` is EXACTLY (numGlyphs + 1) long offsets, and the DIRECTORY says so", () => {
  /**
   * ▶▶ **AN ASSERTION GAP, NOT A FIXTURE GAP.** `font.ts:462` allocates
   * `loca` and every existing assertion in this file reads it through
   * `loca[g + 1] - loca[g]`, which four trailing zero bytes no reader consults
   * cannot disturb. So a `loca` sized one entry too long passed everything.
   *
   * ⛔ **BUT THE BYTES ARE NOT INVISIBLE: `assembleFont` writes `data.length`
   * into the TABLE DIRECTORY.** A `loca` four bytes longer than
   * `(numGlyphs + 1) * 4` is a table whose declared length disagrees with the
   * glyph count the font declares — and `subsetFont`'s own entry guard,
   * `(numGlyphs + 1) * 4 > locaT.len`, is the reader that would eventually be
   * told a lie by it. The length is the observable; here it is read.
   *
   * ⚠ Read off the SUBSET's own `maxp`, not off the fixture's argument, so the
   * two quantities being compared both come out of the produced file.
   */
  const font = buildFont({ numGlyphs: 8 });
  const sub = subsetFont(font, [1, 3]);
  assert.ok(sub, "the subset was refused");

  const dir = tableDir(sub);
  const loca = dir.get("loca");
  assert.ok(loca, "the subset carries no `loca` table at all");
  const dv = new DataView(sub.buffer, sub.byteOffset, sub.byteLength);
  const numGlyphs = dv.getUint16(dir.get("maxp")!.off + 4);
  assert.equal(numGlyphs, 8, "precondition: the subset's glyph count is not the fixture's, so the arithmetic below is about the wrong font");

  assert.equal(loca.len, (numGlyphs + 1) * 4,
    `the subset's \`loca\` is ${loca.len} bytes for ${numGlyphs} glyphs, not the ${(numGlyphs + 1) * 4} a long \`loca\` of that many glyphs is — the table declares more offsets than the font has glyphs`);
  assert.equal(dv.getInt16(dir.get("head")!.off + 50), 1,
    "precondition: the subset's `loca` is not in LONG format, so four bytes per entry is the wrong measure");

  // The last offset a reader will consult is `loca[numGlyphs]`, and it must be
  // the end of `glyf` — the table is exactly long enough and no longer.
  assert.equal(dv.getUint32(loca.off + numGlyphs * 4), dir.get("glyf")!.len,
    "the last `loca` offset is not the end of `glyf` — the subset's outlines and its offsets disagree");
});

test("⚠⚠ a ZERO-contour glyph is SIMPLE — its trailing bytes are not walked as component ids", () => {
  /**
   * ▶▶ `font.ts:430`'s `i16(bytes, from) >= 0` is how the subsetter tells a
   * simple outline from a COMPOSITE, and the two readings disagree on exactly
   * one value: a `numberOfContours` of ZERO. Read as `> 0`, a zero-contour glyph
   * is walked as a composite — **and its ordinary outline bytes are then read as
   * a component record**, so a glyph id nobody asked for and nothing references
   * is dragged into the subset off whatever those bytes happen to spell.
   *
   * ⛔⛔ **`:428` MASKS THIS ROW, AND A NATURAL FIXTURE WALKS STRAIGHT INTO IT.**
   * `to - from < 10` sits two lines above and `continue`s first. A header-only
   * empty glyph is TEN bytes, which clears `:428` — and then loses the
   * disagreement a different way: the walk starts at `at = from + 10 = to`, so
   * `at + 4 > to` is `to + 4 > to`, true unconditionally, and the mutant breaks
   * before reading a component. **Ten bytes is the one length at which this row
   * looks unreachable.** The glyph below is SIXTEEN.
   *
   * ⚠ `Built.empty` gives zero-LENGTH spans, which reaches neither guard.
   */
  const font = buildFont({ numGlyphs: 8, zeroContour: [[2, 5]] });
  const src = glyphOutlines(font);

  const g2 = src.get(2)!;
  assert.equal(g2[0] * 256 + g2[1], 0,
    "precondition: glyph 2 does not declare ZERO contours — it is not on the one value the two readings differ about");
  assert.ok(g2.length >= 14,
    `precondition: glyph 2 is ${g2.length} bytes — under 14 the component walk's own \`at + 4 > to\` breaks before reading anything and this row cannot be seen`);
  assert.ok(g2.length >= 10,
    `precondition: glyph 2 is ${g2.length} bytes — \`:428\`'s \`to - from < 10\` would \`continue\` before \`:430\` is reached at all`);
  assert.equal(g2[12] * 256 + g2[13], 5,
    "precondition: glyph 2's bytes at +12 do not spell glyph id 5 — a walk that read them as a component would name something else and the kill would be unattributable");
  assert.ok(src.get(5)!.length > 0,
    "precondition: glyph 5 has no outline — dragged in, it would carry no bytes and `keptGlyphs` could not see it");

  const sub = subsetFont(font, [2]);
  assert.ok(sub, "the subset was refused");

  assert.deepEqual(keptGlyphs(sub), [0, 2],
    "a ZERO-contour glyph was walked as a COMPOSITE and its own outline bytes were read as a component id, pulling a glyph nobody asked for into the subset");

  /**
   * The control on the fixture: the same subsetter, handed the same font and the
   * REAL composite at glyph 3, does drag its component in. Without this, "[0, 2]"
   * would be equally satisfied by a subsetter that never walked components at all.
   */
  assert.deepEqual(keptGlyphs(subsetFont(font, [3])!), [0, 1, 3],
    "the control — a genuine composite did not drag its component in either, so the assertion above is not about the contour count");
});

test("⚠⚠ a font whose `post` ends FLUSH with the file is read — the italic angle comes from it", () => {
  /**
   * ▶▶ `font.ts:129`'s `post.off + 16 <= bytes.length` and `<` differ on exactly
   * one file length: a font that ends on the last byte `post`'s first sixteen
   * occupy. Every byte the parser wants is present; `<` refuses it anyway and
   * falls back to `head`'s `macStyle`, which carries neither the real angle nor
   * any notion of fixed pitch. **A font whose `post` was truncated to the sixteen
   * bytes anything reads is what a size-conscious subsetter produces**, so this
   * is not a corner: it is the shape the field arrives in.
   *
   * ⛔ `buildFont()` CANNOT REACH THIS. It emits seven tables and `post` is not
   * among them, so the guard is false however it is read. `liberationPost()`
   * hands back `post.off` explicitly for this reason.
   */
  const { bytes, post } = liberationPost({ italicAngle: -30, isFixedPitch: 2 });
  const END = post.off + 16;

  // ⚠ The cut destroys every table after `post`. The ones the parser READS must
  // therefore all end before it, or a refusal below would be about them instead.
  const dir = tableDir(bytes);
  for (const name of ["head", "hhea", "maxp", "hmtx", "cmap"]) {
    const t = dir.get(name)!;
    assert.ok(t.off + t.len <= END,
      `precondition: \`${name}\` runs past \`post.off + 16\` — cutting the file there destroys a table the parser needs and any refusal below is about that, not about the guard`);
  }
  assert.equal(dir.get("head")!.off + 44 < END, true, "precondition: `head`'s macStyle is not inside the cut");
  assert.equal(rd16(bytes, dir.get("head")!.off + 44) & 2, 0,
    "precondition: the shipped Liberation Sans now declares itself ITALIC in macStyle — the fallback would then also report a sloped face and the two readings would agree");

  // The control FIRST: the whole patched font reads `post` and reports it.
  const whole = parseFont(bytes);
  assert.ok(whole, "the control — the untruncated patched font does not parse, so nothing below is about the cut");
  assert.equal(whole.italicAngle, -30, "the control — the patch did not land, or `post` is not being read at all");
  assert.equal(whole.fixedPitch, true, "the control — the isFixedPitch patch did not land");

  const cut = truncateTo(bytes, END);
  assert.equal(cut.length, END, "the fixture did not cut where it says it did");
  assert.ok(cut.length < bytes.length, "the cut removed nothing — the file was already this short");

  const f = parseFont(cut);
  assert.ok(f, "a font ending flush with `post`'s sixteenth byte was REFUSED outright");
  assert.equal(f.italicAngle, -30,
    "a `post` ending FLUSH with the end of the file was skipped — `post.off + 16 <= bytes.length` is reading its own boundary as an overrun, and the italic angle fell back to macStyle's two-valued guess");
  assert.equal(f.fixedPitch, true,
    "the fixed-pitch flag fell back to its `false` initialiser for a `post` that is entirely present in the file");
  assert.equal(descriptorFlags(f), 97,
    "/Flags is not FixedPitch|Nonsymbolic|Italic — the descriptor a reader gets for this font is the fallback's, not the font's");

  /**
   * ⚠ ONE BYTE SHORTER, and the block must NOT run: the last byte of the
   * `isFixedPitch` field is genuinely absent. Both readings agree here, and
   * that is the point — it shows the assertions above turn on where the cut is
   * rather than on the patch, which a font cut anywhere would carry.
   */
  const short = parseFont(truncateTo(bytes, END - 1));
  assert.ok(short, "the one-byte-shorter font was refused for some other reason");
  assert.equal(short.italicAngle, 0,
    "a `post` one byte short of its sixteenth was read anyway — the guard is not bounding the read at all");
  assert.equal(short.fixedPitch, false, "…and its fixed-pitch flag came from those absent bytes too");
});

test("⚠⚠ a `loca` offset past 65,535 keeps its HIGH byte — the subset's offsets are 32-bit, not 24", () => {
  /**
   * ▶▶ `font.ts:466` writes byte 1 of a long `loca` entry — bits 16 to 23 of the
   * offset. **Every font in this file until now had a `glyf` smaller than 64 KB,
   * where that byte is zero and writing it anywhere is the same as not writing
   * it at all.** So the row was invisible to the whole file for a reason that has
   * nothing to do with what was asserted: no fixture ever had an offset large
   * enough for the byte to carry information.
   *
   * ⚠ What the mutant produces is not a crash and not obviously wrong. Every
   * offset inside one 64 KB block loses the same high byte, so **each glyph's
   * SPAN is still right** and `glyphBytes` — the instrument most of this file
   * uses — reports the expected number for almost every glyph. The outlines are
   * simply read from 64 KB earlier in the table, and `loca` walks BACKWARDS once
   * per block boundary. Measured: exactly one negative span, and the table's own
   * end offset reading 28,044 for a 93,580-byte `glyf`.
   *
   * ⚠ This reads the SHIPPED Liberation Sans for the same reason the tests above
   * it do: it is byte-pinned by `tools/vendored.json`, so it cannot silently stop
   * running, and `buildFont` cannot produce a 64 KB `glyf`. Read, never written.
   */
  const bytes = new Uint8Array(readFileSync(LIBERATION));
  const srcNumGlyphs = rd16(bytes, tableDir(bytes).get("maxp")!.off + 4);
  const KEEP = 800;
  assert.ok(srcNumGlyphs > KEEP,
    `precondition: the shipped Liberation Sans has ${srcNumGlyphs} glyphs, too few for a keep list of ${KEEP}`);

  const sub = subsetFont(bytes, Array.from({ length: KEEP }, (_, i) => i));
  assert.ok(sub, "the subset was refused");
  const dir = tableDir(sub);
  const loca = dir.get("loca")!;
  const glyfLen = dir.get("glyf")!.len;

  assert.ok(glyfLen > 0xffff,
    `precondition: the subset's \`glyf\` is ${glyfLen} bytes — under 65,536 no offset has a non-zero byte at bits 16-23 and this row cannot be seen at all`);

  const dv = new DataView(sub.buffer, sub.byteOffset, sub.byteLength);
  const numGlyphs = dv.getUint16(dir.get("maxp")!.off + 4);
  const at = (i: number) => dv.getUint32(loca.off + i * 4);

  assert.equal(at(numGlyphs), glyfLen,
    `the subset's last \`loca\` offset is ${at(numGlyphs)} for a ${glyfLen}-byte \`glyf\` — an offset past 65,535 lost its high byte, and every outline after the first 64 KB is addressed from the wrong place`);

  // …and the same damage said as the property a reader depends on: offsets only
  // ever move forward. One byte dropped makes `loca` walk backwards at each
  // 64 KB boundary, which is a NEGATIVE span for the glyph that straddles it.
  for (let g = 0; g < numGlyphs; g++)
    assert.ok(at(g + 1) >= at(g),
      `glyph ${g}'s span is negative — \`loca\` runs backwards from ${at(g)} to ${at(g + 1)}`);

  /**
   * ▶▶ THE CONSEQUENCE, off the bytes: a glyph high in the table carries ITS OWN
   * outline. Spans survive the mutant intact — both ends of a glyph lose the same
   * high byte — so a test that only counted bytes would pass. The witness is the
   * font it was copied FROM.
   */
  const srcOutlines = glyphOutlines(bytes);
  const want = srcOutlines.get(KEEP - 1)!;
  assert.ok(want.length > 0,
    `precondition: source glyph ${KEEP - 1} is empty, so a wrongly addressed outline for it would be invisible`);
  assert.equal(want.length % 4, 0,
    `precondition: source glyph ${KEEP - 1} is ${want.length} bytes, not a multiple of four — the subset pads it and the comparison below would need to account for that`);
  assert.ok(at(KEEP - 1) > 0xffff,
    `precondition: glyph ${KEEP - 1} sits at offset ${at(KEEP - 1)}, inside the first 64 KB — the byte this row writes is zero there`);
  assert.deepEqual(glyphOutlines(sub).get(KEEP - 1), want,
    `glyph ${KEEP - 1}'s outline in the subset is not the outline it was copied from — it was addressed from an offset missing its high byte and another glyph's bytes came back`);
});
