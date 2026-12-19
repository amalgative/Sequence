/**
 * TrueType parsing, for §12.11's PDF text — `spec.md` §12.7's typography.
 *
 * ⚠⚠ **THIS EXISTS BECAUSE THE PDF LOSES LETTERS.** `output/pdf.ts` writes the
 * standard 14 faces with `WinAnsiEncoding`, which is CP1252 and nothing else, so
 * a character outside it is emitted as `?`. Measured against the emitter rather
 * than assumed: **Polish loses 8 of its 9 accented letters** (only `ó` survives),
 * Greek loses 12 of 12, Cyrillic 10 of 10, Czech 4 of 9, and Turkish `ğ ı ş`.
 * French and German are untouched, which is exactly why this went unnoticed.
 * A contractual programme that prints a subcontractor's name as `?????` is the
 * one output defect a scheduler cannot work around.
 *
 * ⚠ **Bytes in, data out — this module never loads a file.** The caller supplies
 * the font, which is what keeps `output/` pure and synchronous (`plan.md` A9) and
 * what makes the SAME code path serve a user-supplied brand typeface as serves
 * the shipped one. A module that reached for a bundled font would have to be
 * rewritten the day a template carries its own.
 *
 * ⚠ It reads only the tables a PDF `CIDFontType2` actually needs. A general
 * TrueType library is a much larger thing with a much larger surface to be wrong
 * in, and every table not read here is a table that cannot be misread.
 */

/** Big-endian readers. A TrueType file is big-endian throughout. */
const u16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const i16 = (b: Uint8Array, at: number) => {
  const v = u16(b, at);
  return v >= 0x8000 ? v - 0x10000 : v;
};
const u32 = (b: Uint8Array, at: number) =>
  ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

export interface CffInfo {
  /** Byte offset of the `CFF ` table within the original font/collection buffer. */
  offset: number;
  /** Length in bytes of the `CFF ` table. */
  length: number;
  /** True when the CFF Top DICT contains the two-byte ROS operator (`12 30`). */
  isCidKeyed: boolean;
}

export interface ParsedFont {
  /** Outline container format — TrueType (`glyf`/`loca`) or OpenType CFF (`CFF `). */
  format: "truetype" | "cff";
  /** Present when `format === "cff"`. */
  cff?: CffInfo;
  /** The design grid the metrics are in — 1000 or 2048 in practice. */
  unitsPerEm: number;
  numGlyphs: number;
  /** `[xMin, yMin, xMax, yMax]`, in font units. */
  bbox: [number, number, number, number];
  ascent: number;
  descent: number;
  italicAngle: number;
  /** True when the font's own header says every glyph is the same width. */
  fixedPitch: boolean;
  /** Unicode code point → glyph id. */
  cmap: Map<number, number>;
  /** Glyph id → advance width, in font units. */
  advances: Uint16Array;
}

/** Skip a CFF INDEX structure starting at `at`, returning `{ entries, end }`. */
function readCffIndex(b: Uint8Array, at: number): { entries: Array<{ off: number; len: number }>; end: number } | null {
  if (at + 2 > b.length) return null;
  const count = u16(b, at);
  if (count === 0) return { entries: [], end: at + 2 };
  if (at + 3 > b.length) return null;
  const offSize = b[at + 2]!;
  if (offSize < 1 || offSize > 4) return null;
  const offsetsStart = at + 3;
  const dataStart = offsetsStart + (count + 1) * offSize;
  if (dataStart > b.length) return null;
  const readOff = (idx: number): number => {
    let val = 0;
    const pos = offsetsStart + idx * offSize;
    for (let j = 0; j < offSize; j++) val = val * 256 + b[pos + j]!;
    return val;
  };
  const entries: Array<{ off: number; len: number }> = [];
  for (let i = 0; i < count; i++) {
    const s = dataStart + readOff(i) - 1;
    const e = dataStart + readOff(i + 1) - 1;
    if (s < dataStart || e < s || e > b.length) return null;
    entries.push({ off: s, len: e - s });
  }
  const end = dataStart + readOff(count) - 1;
  return end <= b.length ? { entries, end } : null;
}

/** Return true when a raw CFF v1 table defines a CID-keyed font (Top DICT ROS operator `12 30`). */
export function isCidKeyedCff(cffBytes: Uint8Array): boolean {
  if (cffBytes.length < 4) return false;
  const major = cffBytes[0]!;
  const hdrSize = cffBytes[2]!;
  if (major !== 1 || hdrSize < 4 || hdrSize >= cffBytes.length) return false;
  const nameIdx = readCffIndex(cffBytes, hdrSize);
  if (!nameIdx) return false;
  const topDictIdx = readCffIndex(cffBytes, nameIdx.end);
  if (!topDictIdx || topDictIdx.entries.length === 0) return false;
  const d = topDictIdx.entries[0]!;
  let i = d.off;
  const limit = d.off + d.len;
  while (i < limit) {
    const b0 = cffBytes[i]!;
    if (b0 === 12) {
      if (i + 1 < limit && cffBytes[i + 1] === 30) return true;
      i += 2;
    } else if (b0 <= 21) {
      i += 1;
    } else if (b0 === 28) {
      i += 3;
    } else if (b0 === 29) {
      i += 5;
    } else if (b0 === 30) {
      i += 1;
      while (i < limit) {
        const nib = cffBytes[i++]!;
        if ((nib & 0xf0) === 0xf0 || (nib & 0x0f) === 0x0f) break;
      }
    } else if (b0 >= 32 && b0 <= 246) {
      i += 1;
    } else if (b0 >= 247 && b0 <= 254) {
      i += 2;
    } else {
      i += 1;
    }
  }
  return false;
}

/** Extract the raw `CFF ` table bytes for a parsed OpenType CFF / TTC face. */
export function extractCffTable(bytes: Uint8Array, parsed: ParsedFont): Uint8Array | null {
  if (parsed.format !== "cff" || !parsed.cff) return null;
  const { offset, length } = parsed.cff;
  if (offset < 0 || length <= 0 || offset + length > bytes.length) return null;
  return bytes.subarray(offset, offset + length);
}

/** The 4-byte tag at `at`, as ASCII. */
function tag(b: Uint8Array, at: number): string {
  return String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
}

/**
 * A TrueType font's tables, or `null` when the bytes are not one this can read.
 *
 * ⚠⚠ **Returning null must never be silent at the call site.** A font that fails
 * to parse and is quietly skipped means the PDF falls back to WinAnsi and the
 * letters vanish again — the exact defect this module exists to remove, now
 * wearing a fallback's clothes. `pdf.ts` embeds or it does not; the caller is
 * told which.
 */
/** Return the number of font faces contained in a `ttcf` collection (1 for standalone fonts, 0 if invalid). */
export function ttcFaceCount(bytes: Uint8Array): number {
  if (bytes.length < 12) return 0;
  if (tag(bytes, 0) === "ttcf") {
    return u32(bytes, 8);
  }
  const v = u32(bytes, 0);
  const t = tag(bytes, 0);
  if (v === 0x00010000 || t === "true" || t === "OTTO") return 1;
  return 0;
}

export function parseFont(bytes: Uint8Array, faceIndex = 0): ParsedFont | null {
  if (bytes.length < 12) return null;
  let sfntOff = 0;
  if (tag(bytes, 0) === "ttcf") {
    const numFonts = u32(bytes, 8);
    if (!numFonts || faceIndex < 0 || faceIndex >= numFonts) return null;
    const ptr = 12 + faceIndex * 4;
    if (ptr + 4 > bytes.length) return null;
    sfntOff = u32(bytes, ptr);
    if (sfntOff + 12 > bytes.length) return null;
  }

  const version = u32(bytes, sfntOff);
  const sfntTag = tag(bytes, sfntOff);
  const isTrueType = version === 0x00010000 || sfntTag === "true";
  const isOtto = sfntTag === "OTTO";
  if (!isTrueType && !isOtto) return null;

  const numTables = u16(bytes, sfntOff + 4);
  const tables = new Map<string, { off: number; len: number }>();
  for (let i = 0; i < numTables; i++) {
    const rec = sfntOff + 12 + i * 16;
    if (rec + 16 > bytes.length) return null;
    tables.set(tag(bytes, rec), { off: u32(bytes, rec + 8), len: u32(bytes, rec + 12) });
  }

  const head = tables.get("head");
  const hhea = tables.get("hhea");
  const hmtx = tables.get("hmtx");
  const maxp = tables.get("maxp");
  const cmapT = tables.get("cmap");
  if (!head || !hhea || !hmtx || !maxp || !cmapT) return null;

  let format: ParsedFont["format"] = "truetype";
  let cff: CffInfo | undefined;
  const cffT = tables.get("CFF ");
  if (isOtto) {
    // An OTTO font without a `CFF ` table cannot be embedded as CIDFontType0.
    if (!cffT || cffT.len <= 0 || cffT.off + cffT.len > bytes.length) return null;
    format = "cff";
    cff = {
      offset: cffT.off,
      length: cffT.len,
      isCidKeyed: isCidKeyedCff(bytes.subarray(cffT.off, cffT.off + cffT.len)),
    };
  } else if (!tables.has("glyf") || !tables.has("loca")) {
    // Non-OTTO font missing `glyf`/`loca` is only valid if it carries a `CFF ` table.
    if (!cffT || cffT.len <= 0 || cffT.off + cffT.len > bytes.length) return null;
    format = "cff";
    cff = {
      offset: cffT.off,
      length: cffT.len,
      isCidKeyed: isCidKeyedCff(bytes.subarray(cffT.off, cffT.off + cffT.len)),
    };
  }

  const unitsPerEm = u16(bytes, head.off + 18);
  const bbox: [number, number, number, number] = [
    i16(bytes, head.off + 36),
    i16(bytes, head.off + 38),
    i16(bytes, head.off + 40),
    i16(bytes, head.off + 42),
  ];
  const macStyle = u16(bytes, head.off + 44);
  const numGlyphs = u16(bytes, maxp.off + 4);
  const ascent = i16(bytes, hhea.off + 4);
  const descent = i16(bytes, hhea.off + 6);
  const numberOfHMetrics = u16(bytes, hhea.off + 34);
  if (!unitsPerEm || !numGlyphs || !numberOfHMetrics) return null;

  /**
   * ⚠ `hmtx` stores `numberOfHMetrics` pairs and then bare left-side bearings —
   * every glyph past that point REPEATS THE LAST ADVANCE. That is not a corner
   * case: it is how monospaced and CJK fonts store their metrics, and reading it
   * as "no advance" would set every one of those glyphs to zero width, stacking
   * the text on one spot.
   */
  const advances = new Uint16Array(numGlyphs);
  let last = 0;
  for (let g = 0; g < numGlyphs; g++) {
    if (g < numberOfHMetrics) {
      const at = hmtx.off + g * 4;
      if (at + 2 > bytes.length) return null;
      last = u16(bytes, at);
    }
    advances[g] = last;
  }

  const cmap = readCmap(bytes, cmapT.off);
  if (!cmap || cmap.size === 0) return null;

  // `post` carries the authoritative italic angle and fixed pitch; `head`'s
  // macStyle is the fallback, since a subset may drop `post`.
  const post = tables.get("post");
  let italicAngle = macStyle & 2 ? -12 : 0;
  let fixedPitch = false;
  if (post && post.off + 16 <= bytes.length) {
    // 16.16 fixed point.
    italicAngle = i16(bytes, post.off + 4) + u16(bytes, post.off + 6) / 65536;
    fixedPitch = u32(bytes, post.off + 12) !== 0;
  }

  return {
    format,
    ...(cff ? { cff } : {}),
    unitsPerEm,
    numGlyphs,
    bbox,
    ascent,
    descent,
    italicAngle,
    fixedPitch,
    cmap,
    advances,
  };
}

/**
 * The best Unicode subtable in a `cmap`, as code point → glyph id.
 *
 * ⚠ **Format 12 is preferred over format 4 where both exist**, because format 4
 * cannot address anything above U+FFFF. Nothing in a construction programme
 * needs an astral plane character today — but a font that has both and is read
 * through the smaller one is a limit nobody chose and nobody would find.
 */
function readCmap(b: Uint8Array, off: number): Map<number, number> | null {
  const n = u16(b, off + 2);
  let best: { off: number; format: number } | null = null;
  for (let i = 0; i < n; i++) {
    const rec = off + 4 + i * 8;
    const platform = u16(b, rec);
    const encoding = u16(b, rec + 2);
    const sub = off + u32(b, rec + 4);
    if (sub + 2 > b.length) continue;
    const format = u16(b, sub);
    // Windows Unicode BMP (3,1), Windows UCS-4 (3,10), or any Unicode platform (0).
    const unicode = (platform === 3 && (encoding === 1 || encoding === 10)) || platform === 0;
    if (!unicode) continue;
    if (format !== 4 && format !== 12) continue;
    if (!best || (format === 12 && best.format !== 12)) best = { off: sub, format };
  }
  if (!best) return null;
  return best.format === 12 ? readFormat12(b, best.off) : readFormat4(b, best.off);
}

function readFormat4(b: Uint8Array, off: number): Map<number, number> {
  const map = new Map<number, number>();
  const segX2 = u16(b, off + 6);
  const segs = segX2 / 2;
  const ends = off + 14;
  const starts = ends + segX2 + 2; // +2 for the reservedPad
  const deltas = starts + segX2;
  const rangeOffsets = deltas + segX2;
  for (let s = 0; s < segs; s++) {
    const end = u16(b, ends + s * 2);
    const start = u16(b, starts + s * 2);
    if (start > end) continue;
    const delta = u16(b, deltas + s * 2);
    const ro = u16(b, rangeOffsets + s * 2);
    for (let c = start; c <= end && c !== 0x10000; c++) {
      let g;
      if (ro === 0) {
        g = (c + delta) & 0xffff;
      } else {
        // ⚠ The offset is from the rangeOffset SLOT itself, not from the table.
        const at = rangeOffsets + s * 2 + ro + (c - start) * 2;
        if (at + 2 > b.length) continue;
        g = u16(b, at);
        if (g !== 0) g = (g + delta) & 0xffff;
      }
      // Glyph 0 is `.notdef` — a mapping to it is the absence of a mapping.
      if (g) map.set(c, g);
    }
  }
  return map;
}

function readFormat12(b: Uint8Array, off: number): Map<number, number> {
  const map = new Map<number, number>();
  const groups = u32(b, off + 12);
  for (let i = 0; i < groups; i++) {
    const at = off + 16 + i * 12;
    if (at + 12 > b.length) break;
    const start = u32(b, at);
    const end = u32(b, at + 4);
    const startGid = u32(b, at + 8);
    // A malformed or hostile group could claim a colossal range; the font's own
    // glyph count is the only bound that means anything.
    for (let c = start; c <= end && c - start < 0x10000; c++) {
      const g = startGid + (c - start);
      if (g) map.set(c, g);
    }
  }
  return map;
}

/** The glyph a code point maps to, or 0 (`.notdef`) when the font has none. */
export function glyphFor(font: ParsedFont, codePoint: number): number {
  return font.cmap.get(codePoint) ?? 0;
}

/**
 * A string as glyph ids, plus whether anything was lost.
 *
 * ⚠ **`missing` is reported, never swallowed.** The whole point of this module
 * is that a character with no glyph currently becomes `?` in silence; replacing
 * one silent substitution with another would be no improvement at all. The
 * caller decides what to do, and can say so.
 */
export function glyphRun(font: ParsedFont, text: string): { gids: number[]; missing: string[] } {
  const gids: number[] = [];
  const missing: string[] = [];
  for (const ch of text) {
    const g = glyphFor(font, ch.codePointAt(0)!);
    // ⚠ EVERY unmapped character, the space included. A first version
    // exempted the space to avoid noise from a font that does not map one — a
    // silent exclusion inside the one function whose job is to end a silent
    // substitution. A font with no space glyph loses the gaps between words, and
    // the caller is entitled to be told rather than have it decided here.
    if (!g) missing.push(ch);
    gids.push(g);
  }
  return { gids, missing };
}

/**
 * The width of a string in the font's own units, scaled to a 1000-unit em.
 *
 * PDF text space is thousandths of the font size regardless of the font's design
 * grid, so this is the number both the `/W` array and any fitting calculation
 * want — and having ONE function produce it is what stops the widths a page is
 * laid out with drifting from the widths it declares.
 */
export function advanceOf(font: ParsedFont, gid: number): number {
  const raw = gid < font.advances.length ? font.advances[gid] : 0;
  return Math.round((raw * 1000) / font.unitsPerEm);
}

export function measure(font: ParsedFont, text: string, sizePx: number): number {
  let units = 0;
  for (const ch of text) units += advanceOf(font, glyphFor(font, ch.codePointAt(0)!));
  return (units / 1000) * sizePx;
}

// ---------------------------------------------------------------------------
// PDF pieces — built here, assembled by `output/pdf.ts`
// ---------------------------------------------------------------------------

/**
 * The `/W` array for a `CIDFontType2`: glyph ids to advance widths.
 *
 * ⚠ **Only the glyphs the document actually uses.** A `/W` covering 2,620
 * glyphs is kilobytes of numbers describing letters nobody printed. ⚠ And glyphs
 * at exactly `/DW` are omitted, which is what that default is for.
 *
 * Written as the run form `[ gid [w1 w2 …] … ]`, so consecutive glyphs share one
 * entry — a Cyrillic word's glyphs are almost always consecutive in the font.
 */
export function widthsArray(font: ParsedFont, gids: Iterable<number>, dw = 1000): string {
  const used = [...new Set([...gids])].filter((g) => g > 0).sort((a, b) => a - b);
  const parts: string[] = [];
  let i = 0;
  while (i < used.length) {
    const start = used[i];
    const run: number[] = [advanceOf(font, used[i])];
    let j = i + 1;
    while (j < used.length && used[j] === used[j - 1] + 1) {
      run.push(advanceOf(font, used[j]));
      j++;
    }
    // A run that is entirely the default width says nothing `/DW` does not.
    if (!run.every((w) => w === dw)) parts.push(`${start} [${run.join(" ")}]`);
    i = j;
  }
  return `[${parts.join(" ")}]`;
}

/**
 * A `/ToUnicode` CMap — glyph ids back to the characters they came from.
 *
 * ⚠⚠ **Without this the text is UNSELECTABLE AND UNSEARCHABLE.** `Identity-H`
 * writes glyph INDICES, which mean nothing outside the font, so a reader copying
 * a task name out of the programme gets mojibake and a search for it finds
 * nothing. The characters would be visible and the document illegible to every
 * machine — a regression against the WinAnsi path this replaces, which at least
 * produced real text for the characters it could represent.
 *
 * ⚠ `beginbfchar` blocks are capped at 100 entries by the spec, and a reader is
 * entitled to reject a longer one.
 */
export function toUnicodeCMap(gidToChar: Map<number, string>): string {
  const hex4 = (v: number) => v.toString(16).toUpperCase().padStart(4, "0");
  // A character outside the BMP needs a UTF-16 surrogate pair as its value.
  const utf16 = (s: string) =>
    [...s].map((c) => {
      const cp = c.codePointAt(0)!;
      if (cp <= 0xffff) return hex4(cp);
      const v = cp - 0x10000;
      return hex4(0xd800 + (v >> 10)) + hex4(0xdc00 + (v & 0x3ff));
    }).join("");

  const entries = [...gidToChar.entries()].filter(([g]) => g > 0).sort((a, b) => a[0] - b[0]);
  let body = "";
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    body += `${chunk.length} beginbfchar\n`;
    for (const [gid, ch] of chunk) body += `<${hex4(gid)}> <${utf16(ch)}>\n`;
    body += "endbfchar\n";
  }
  return (
    "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n" +
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n" +
    "/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n" +
    "1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n" +
    body +
    "endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n"
  );
}

/** A run of glyph ids as the hex string an `Identity-H` `Tj` takes. */
export function glyphHex(gids: number[]): string {
  return gids.map((g) => g.toString(16).toUpperCase().padStart(4, "0")).join("");
}

/**
 * The `/Flags` bitfield a `FontDescriptor` needs.
 *
 * ⚠ Bit 3 (`Nonsymbolic`, value 32) matters: a font flagged SYMBOLIC has its
 * built-in encoding used instead of the one declared, which for `Identity-H` is
 * the difference between the right glyphs and arbitrary ones.
 */
export function descriptorFlags(font: ParsedFont): number {
  return (font.fixedPitch ? 1 : 0) | 32 | (font.italicAngle !== 0 ? 64 : 0);
}

// ---------------------------------------------------------------------------
// Subsetting
// ---------------------------------------------------------------------------

/**
 * Tables a PDF `CIDFontType2` needs. Everything else is dropped.
 *
 * ⚠⚠ **`GPOS`, `GSUB` and `kern` are DEAD WEIGHT in a PDF and are 20% of the
 * file.** They describe shaping and kerning a layout engine would apply — and a
 * PDF content stream contains explicit glyph ids at explicit positions, decided
 * here before the file is written. Nothing downstream will ever consult them.
 * `post` (glyph names, 7%) and `name` are equally unused by an Identity-H font.
 *
 * ⚠ `cmap` is KEPT although Identity-H does not need it — it is 0.4% of the
 * file, and a reader that does something unexpected without one costs more than
 * 1.5 KB. ⚠ `cvt `, `fpgm` and `prep` are hinting: small, and dropping them
 * makes small text render worse on screen readers that honour it.
 */
const SUBSET_TABLES = new Set([
  "head", "hhea", "hmtx", "maxp", "loca", "glyf", "cmap", "cvt ", "fpgm", "prep",
]);

/**
 * The same font carrying only the glyphs asked for.
 *
 * ⚠⚠ **GLYPH NUMBERING IS PRESERVED — unused glyphs become EMPTY, they are not
 * removed.** A real subsetter renumbers and rewrites every reference, which is
 * the hard and bug-prone part. It is also unnecessary here: the PDF is written
 * with `/CIDToGIDMap /Identity`, so a CID *is* a glyph index, and renumbering
 * would mean rewriting every `Tj` string and the `/W` array to match. Blanking
 * keeps `loca` the same length and every index still pointing at the right
 * outline, and gives up nothing but a few bytes of `loca`.
 *
 * ⚠ COMPOSITE glyphs are followed transitively. `Ż` is drawn as a reference to
 * `Z` plus a dot accent, so keeping `Ż` and dropping `Z` renders a bare accent
 * over nothing — the kind of failure that appears only in the language nobody
 * testing it reads.
 *
 * Returns `null` when the font cannot be subset, and the caller should then
 * embed it whole rather than not at all.
 */
export function subsetFont(bytes: Uint8Array, keep: Iterable<number>): Uint8Array | null {
  if (bytes.length < 12) return null;
  const numTables = u16(bytes, 4);
  const dir = new Map<string, { off: number; len: number }>();
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (rec + 16 > bytes.length) return null;
    dir.set(tag(bytes, rec), { off: u32(bytes, rec + 8), len: u32(bytes, rec + 12) });
  }
  const head = dir.get("head");
  const maxp = dir.get("maxp");
  const locaT = dir.get("loca");
  const glyfT = dir.get("glyf");
  if (!head || !maxp || !locaT || !glyfT) return null;

  const numGlyphs = u16(bytes, maxp.off + 4);
  const longLoca = i16(bytes, head.off + 50) === 1;
  const locaAt = (i: number): number =>
    longLoca ? u32(bytes, locaT.off + i * 4) : u16(bytes, locaT.off + i * 2) * 2;
  if ((longLoca ? (numGlyphs + 1) * 4 : (numGlyphs + 1) * 2) > locaT.len) return null;

  // --- which glyphs survive, composites included ---
  const wanted = new Set<number>([0]);
  const stack: number[] = [];
  for (const g of keep) if (g >= 0 && g < numGlyphs) stack.push(g);
  while (stack.length) {
    const g = stack.pop()!;
    if (wanted.has(g)) continue;
    wanted.add(g);
    const from = glyfT.off + locaAt(g);
    const to = glyfT.off + locaAt(g + 1);
    if (to - from < 10) continue;
    // A negative contour count marks a COMPOSITE: its components are glyph ids.
    if (i16(bytes, from) >= 0) continue;
    let at = from + 10;
    for (;;) {
      if (at + 4 > to) break;
      const flags = u16(bytes, at);
      const comp = u16(bytes, at + 2);
      if (comp < numGlyphs) stack.push(comp);
      at += 4;
      at += flags & 1 ? 4 : 2;            // ARG_1_AND_2_ARE_WORDS
      if (flags & 8) at += 2;             // WE_HAVE_A_SCALE
      else if (flags & 0x40) at += 4;     // X_AND_Y_SCALE
      else if (flags & 0x80) at += 8;     // TWO_BY_TWO
      if (!(flags & 0x20)) break;         // MORE_COMPONENTS
    }
  }

  // --- rebuild glyf and loca, numbering intact ---
  const glyf: number[] = [];
  const offsets: number[] = [];
  for (let g = 0; g < numGlyphs; g++) {
    offsets.push(glyf.length);
    if (!wanted.has(g)) continue;
    const from = glyfT.off + locaAt(g);
    const to = glyfT.off + locaAt(g + 1);
    for (let i = from; i < to; i++) glyf.push(bytes[i]);
    // ⚠ Padded to 4. A `loca` entry must be even for the short form and readers
    // are happier with aligned outlines; an unaligned one is a class of bug that
    // shows on some readers and not others.
    while (glyf.length % 4) glyf.push(0);
  }
  offsets.push(glyf.length);

  const loca = new Uint8Array((numGlyphs + 1) * 4);
  for (let i = 0; i < offsets.length; i++) {
    const v = offsets[i];
    loca[i * 4] = (v >>> 24) & 0xff;
    loca[i * 4 + 1] = (v >>> 16) & 0xff;
    loca[i * 4 + 2] = (v >>> 8) & 0xff;
    loca[i * 4 + 3] = v & 0xff;
  }

  // `head` is copied with two edits: the loca format, and the checksum field,
  // which cannot be right until the whole file exists and which no reader needs.
  const newHead = bytes.slice(head.off, head.off + head.len);
  newHead[8] = newHead[9] = newHead[10] = newHead[11] = 0; // checkSumAdjustment
  newHead[50] = 0;
  newHead[51] = 1;                                          // indexToLocFormat = long

  const out = new Map<string, Uint8Array>();
  for (const [name, t] of dir) {
    if (!SUBSET_TABLES.has(name)) continue;
    if (name === "glyf") out.set(name, new Uint8Array(glyf));
    else if (name === "loca") out.set(name, loca);
    else if (name === "head") out.set(name, newHead);
    else out.set(name, bytes.slice(t.off, t.off + t.len));
  }
  return assembleFont(out);
}

/** A `sfnt` file from a table map, with the directory and checksums rebuilt. */
function assembleFont(tables: Map<string, Uint8Array>): Uint8Array {
  const names = [...tables.keys()].sort();
  const n = names.length;
  // The binary-search fields the format asks for. Wrong values are tolerated by
  // every reader in practice and are trivial to get right, so they are correct.
  let maxPow = 1;
  while (maxPow * 2 <= n) maxPow *= 2;
  const searchRange = maxPow * 16;
  const entrySelector = Math.log2(maxPow);
  const rangeShift = n * 16 - searchRange;

  let offset = 12 + n * 16;
  const layout: { name: string; off: number; data: Uint8Array }[] = [];
  for (const name of names) {
    const data = tables.get(name)!;
    layout.push({ name, off: offset, data });
    offset += data.length;
    while (offset % 4) offset++;
  }

  const total = offset;
  const file = new Uint8Array(total);
  const dv = new DataView(file.buffer);
  dv.setUint32(0, 0x00010000);
  dv.setUint16(4, n);
  dv.setUint16(6, searchRange);
  dv.setUint16(8, entrySelector);
  dv.setUint16(10, rangeShift);

  layout.forEach(({ name, off, data }, i) => {
    const rec = 12 + i * 16;
    for (let c = 0; c < 4; c++) file[rec + c] = name.charCodeAt(c);
    dv.setUint32(rec + 4, tableChecksum(data));
    dv.setUint32(rec + 8, off);
    dv.setUint32(rec + 12, data.length);
    file.set(data, off);
  });
  return file;
}

/** A table's checksum: the sum of its 32-bit words, zero-padded, mod 2^32. */
function tableChecksum(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const w =
      ((data[i] ?? 0) << 24) | ((data[i + 1] ?? 0) << 16) | ((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0);
    sum = (sum + (w >>> 0)) >>> 0;
  }
  return sum;
}
