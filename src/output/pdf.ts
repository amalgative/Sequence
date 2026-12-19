/**
 * PDF emitter — `spec.md` §12.11, `plan.md` A9.
 *
 * Pure: a display list in, PDF bytes out. No DOM, no canvas, no library.
 *
 * §12.11's export table lists **PDF first** — it is what a monthly pack is
 * actually delivered as, and what a contractual submission is. SVG is the
 * drop-into-a-deck path; PDF is the deliverable.
 *
 * **Why hand-written rather than a library.** `draw.ts` was made deliberately
 * primitive — rects, lines, polygons, a circle, text — precisely so that a new
 * backend is a new file rather than a dependency negotiation. Everything below
 * is a direct transcription of those five ops into PDF content-stream operators,
 * and it is smaller than the adapter a general-purpose PDF library would need.
 *
 * ⚠ **Two honest font & encoding notes, stated rather than discovered later:**
 *
 * 1. **Embedded TrueType subsetting with standard-Helvetica fallback.** Supplied
 *    font families (bundled Liberation Sans or cached web fonts via `subsetFont` and
 *    `toUnicodeCMap`) embed Type0/CIDFontType2 subsets for searchable Unicode PDFs;
 *    only unresolvable families fall back to standard Helvetica (`F1`).
 * 2. **Text encoding follows the font path.** Embedded Unicode subsets encode BMP
 *    glyphs with a `/ToUnicode` CMap so text extracts cleanly; standard Helvetica
 *    fallback uses WinAnsi and maps unrepresented codepoints to `?` rather than
 *    silently dropping glyphs.
 */

import { gradientOf } from "./draw";
import { readImageSrc, type EmbeddedPng } from "./image";
import type { FontLibrary } from "./fontLibrary";
import {
  descriptorFlags,
  extractCffTable,
  glyphFor,
  subsetFont,
  toUnicodeCMap,
  widthsArray,
} from "./font";
import type { Gradient, PlottedPage } from "./draw";

const MM_PER_INCH = 25.4;
const PT_PER_INCH = 72;

import { n, rgb, round2, textRuns } from "./pdfEncoding";
import { X, Y, faceKeyOf, gradientKey, opToPdf, type PageCtx, type PdfFace, type PdfFaces } from "./pdfOps";
export { pdfString, rgb, textRuns } from "./pdfEncoding";
export { gradientKey, opToPdf, type PdfFace, type PdfFaces } from "./pdfOps";

// ---------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------

/**
 * A page's distinct gradients, in first-drawn order.
 *
 * The key is the resolved ramp itself, so two bars styled alike share one
 * shading object rather than one each.
 */
export function collectGradients(page: PlottedPage): Gradient[] {
  const seen = new Map<string, Gradient>();
  for (const op of page.ops) {
    // ⚠ By FIELD, not by op type — a chevron carries a ramp too, and a shading
    // this never collected would leave `/Sh0` undefined in the page resources.
    // See `gradientOf`.
    const g = gradientOf(op);
    if (!g) continue;
    seen.set(gradientKey(g), g);
  }
  return [...seen.values()];
}

/**
 * A page's distinct embeddable images, in first-drawn order.
 *
 * ⚠ Keyed by the `src` itself, so a logo placed on every page of a tiled plot
 * costs one XObject per page and not one per placement.
 *
 * ⚠⚠ An image that will not parse is DROPPED HERE and therefore never named in
 * the resources — which is what keeps `/Im0 Do` from referring to an object that
 * does not exist. The authoring step is what stops that being silent: it
 * normalises every image into an embeddable PNG before storing it.
 */
export function collectImages(page: PlottedPage): { src: string; png: EmbeddedPng }[] {
  const seen = new Map<string, EmbeddedPng>();
  for (const op of page.ops) {
    if (op.op !== "image" || seen.has(op.src)) continue;
    const png = readImageSrc(op.src);
    if (png) seen.set(op.src, png);
  }
  return [...seen.entries()].map(([src, png]) => ({ src, png }));
}

/** Every distinct sub-1 opacity on the page set, for the ExtGState resources. */
function collectAlphas(pages: PlottedPage[]): number[] {
  const set = new Set<number>();
  for (const page of pages) {
    for (const op of page.ops) {
      const a = (op as { opacity?: number }).opacity;
      if (a !== undefined && a < 1) set.add(round2(Math.max(0, a)));
    }
  }
  return [...set].sort((a, b) => a - b);
}

export function pagesToPdf(
  pages: PlottedPage[],
  opts: {
    /**
     * ⚠ The single-family shorthand, and what every existing caller passes: one
     * set of faces used for all text whatever the template's family says. Kept
     * because it is exactly right for a document with one typeface, which is
     * every document this shipped with.
     */
    faces?: PdfFaces;
    /**
     * §12.7's typeface, per family. When present it wins: `op.family` is
     * resolved through it, so a template naming a brand face plots in that face.
     */
    library?: FontLibrary;
  } = {},
): Uint8Array {
  const alphas = collectAlphas(pages);

  // Fixed object numbering, then two objects per page.
  const CATALOG = 1;
  const PAGES = 2;
  const FONT_REGULAR = 3;
  const FONT_BOLD = 4;
  // §3.5's italic. The standard 14 include the oblique faces, so this costs two
  // font dictionaries and no embedding — see the module note on fonts.
  const FONT_ITALIC = 5;
  const FONT_BOLD_ITALIC = 6;
  // ZapfDingbats, for the glyphs Helvetica has none of — see DINGBAT.
  const FONT_DINGBAT = 7;
  const firstAlpha = 8;
  const firstPage = firstAlpha + alphas.length;

  // §12.7's gradients: one shading object per page per distinct ramp, allocated
  // after every page object so the page numbering above is untouched.
  const pageGradients = pages.map(collectGradients);
  const firstShading = firstPage + pages.length * 2;
  const shadingBase: number[] = [];
  {
    let at = firstShading;
    for (const gs of pageGradients) {
      shadingBase.push(at);
      at += gs.length;
    }
  }

  // §12.9's logos: one image XObject per page per distinct source, allocated
  // AFTER every shading so neither block's numbering moves when the other grows.
  const pageImages = pages.map(collectImages);
  const imageBase: number[] = [];
  {
    let at = firstShading + pageGradients.reduce((n, gs) => n + gs.length, 0);
    for (const ims of pageImages) {
      imageBase.push(at);
      at += ims.length;
    }
  }

  /**
   * §12.11's embedded faces. ⚠ Only the faces the document's TEXT actually uses:
   * a plot with no italic run has no business carrying a 400 KB italic face, and
   * the four together would quadruple every file for nothing.
   */
  const usedFaces = new Map<string, PdfFace>();
  const usedGlyphs = new Map<string, Map<number, string>>();
  /**
   * §12.7's typeface, resolved per FAMILY — the gap this closes.
   *
   * ⚠⚠ Every text op has always carried `op.family` and this file has always
   * ignored it, so a template set to a brand typeface previewed in that face and
   * plotted in the shipped one. `opts.library` resolves the stack; `opts.faces`
   * remains the single-family shorthand every existing caller passes, and is
   * simply the library that answers the same faces to everything.
   *
   * ⚠ Distinct RESOLVED face sets are numbered, not distinct family strings —
   * two stacks that resolve to the same faces must not embed the font twice.
   */
  const famFaces: PdfFaces[] = [];
  const famOfStack = new Map<string, number>();
  const familyOf = (family: string | undefined): number => {
    const stack = family ?? "";
    const hit = famOfStack.get(stack);
    if (hit !== undefined) return hit;
    const resolved = opts.library ? (opts.library.resolve(stack) ?? opts.library.fallback) : (opts.faces ?? null);
    let idx = resolved ? famFaces.indexOf(resolved) : -1;
    if (idx < 0 && resolved) idx = famFaces.push(resolved) - 1;
    // ⚠ -1 means "nothing to embed", and the caller falls to the standard 14
    // exactly as it did before any face could load.
    famOfStack.set(stack, idx);
    return idx;
  };

  if (opts.faces || opts.library) {
    const pick = (set: PdfFaces, want: keyof PdfFaces): [keyof PdfFaces, PdfFace] | null => {
      const chain: (keyof PdfFaces)[] =
        want === "boldItalic" ? [want, "bold", "italic", "regular"] : [want, "regular"];
      for (const k of chain) {
        const f = set[k];
        if (f) return [k, f];
      }
      return null;
    };
    for (const page of pages) {
      for (const op of page.ops) {
        if (op.op !== "text" || !op.text) continue;
        const fam = familyOf(op.family);
        if (fam < 0) continue;
        const got = pick(famFaces[fam], faceKeyOf(op));
        if (!got) continue;
        const [faceKey, face] = got;
        const key = `${fam}:${faceKey}`;
        usedFaces.set(key, face);
        let seen = usedGlyphs.get(key);
        if (!seen) usedGlyphs.set(key, (seen = new Map()));
        // ⚠ Dingbat runs are set from ZapfDingbats, so their characters must not
        // be counted here — they would pull `.notdef` into `/W` and `/ToUnicode`.
        for (const run of textRuns(op.text)) {
          if (run.dingbat) continue;
          for (const ch of run.text) {
            const g = glyphFor(face.parsed, ch.codePointAt(0)!);
            if (g) seen.set(g, ch);
          }
        }
      }
    }
  }
  const faceOrder = [...usedFaces.keys()];
  // Five objects per face: Type0, CIDFont, descriptor, the file itself, ToUnicode.
  const firstFace =
    firstShading +
    pageGradients.reduce((n, gs) => n + gs.length, 0) +
    pageImages.reduce((n, ims) => n + ims.length, 0);
  const faceBase = new Map<string, number>();
  faceOrder.forEach((k, i) => faceBase.set(k, firstFace + i * 5));
  const faceNames = new Map<string, string>();
  faceOrder.forEach((k, i) => faceNames.set(k, `E${i}`));

  const ctxFaces =
    faceOrder.length === 0
      ? null
      : new Map<string, { name: string; face: PdfFace }>(
          faceOrder.map((k) => [k, { name: faceNames.get(k)!, face: usedFaces.get(k)! }]),
        );

  const alphaNames = new Map<number, string>();
  alphas.forEach((a, i) => alphaNames.set(a, `GS${i}`));

  const objects: string[] = [];
  const put = (num: number, body: string) => {
    objects[num - 1] = body;
  };

  const kids: string[] = [];
  pages.forEach((_, i) => kids.push(`${firstPage + i * 2} 0 R`));

  put(CATALOG, `<< /Type /Catalog /Pages ${PAGES} 0 R >>`);
  put(PAGES, `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>`);
  put(FONT_REGULAR, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  put(FONT_BOLD, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  put(
    FONT_ITALIC,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>",
  );
  put(
    FONT_BOLD_ITALIC,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-BoldOblique /Encoding /WinAnsiEncoding >>",
  );
  // ⚠ NO /Encoding. ZapfDingbats carries its own, and imposing WinAnsi on it
  // would re-map every code back to the Latin glyph that is not there.
  put(FONT_DINGBAT, "<< /Type /Font /Subtype /Type1 /BaseFont /ZapfDingbats >>");
  alphas.forEach((a, i) => {
    // Both stroke and fill alpha, so a translucent outline matches its fill.
    put(firstAlpha + i, `<< /Type /ExtGState /ca ${n(a)} /CA ${n(a)} >>`);
  });

  pages.forEach((page, i) => {
    const widthPt = (page.widthMm / MM_PER_INCH) * PT_PER_INCH;
    const heightPt = (page.heightMm / MM_PER_INCH) * PT_PER_INCH;
    const gradients = pageGradients[i];
    const shadingNames = new Map<string, string>();
    gradients.forEach((g, j) => shadingNames.set(gradientKey(g), `Sh${j}`));
    const images = pageImages[i];
    const imageNames = new Map<string, string>();
    images.forEach((im, j) => imageNames.set(im.src, `Im${j}`));

    const ctx: PageCtx = {
      k: widthPt / page.widthPx,
      h: heightPt,
      alpha: alphaNames,
      shading: shadingNames,
      images: imageNames,
      faces: ctxFaces,
      // ⚠ The SAME resolver the collection pass used, not a second one. Two
      // resolvers would let a run be collected under one family and drawn under
      // another — the glyphs embedded for a face nothing sets.
      familyOf,
    };

    const content = page.ops.map((op) => opToPdf(ctx, op)).join("");
    const pageNum = firstPage + i * 2;
    const contentNum = pageNum + 1;

    const gsRes = alphas.length
      ? ` /ExtGState << ${alphas.map((a, j) => `/${alphaNames.get(a)} ${firstAlpha + j} 0 R`).join(" ")} >>`
      : "";
    const shRes = gradients.length
      ? ` /Shading << ${gradients
          .map((g, j) => `/${shadingNames.get(gradientKey(g))} ${shadingBase[i] + j} 0 R`)
          .join(" ")} >>`
      : "";
    // ⚠ Every embedded face is declared on EVERY page. A face used only on page
    // 7 and declared only there is a `/E0 Tf` naming nothing wherever the fitter
    // put a bold row instead — cheap insurance against a resource that is one
    // layout change away from dangling.
    const faceRes = faceOrder
      .map((k) => ` /${faceNames.get(k)} ${faceBase.get(k)} 0 R`)
      .join("");
    const xoRes = images.length
      ? ` /XObject << ${images
          .map((im, j) => `/${imageNames.get(im.src)} ${imageBase[i] + j} 0 R`)
          .join(" ")} >>`
      : "";

    /**
     * §12.9's logos, as image XObjects.
     *
     * ⚠⚠ **The `IDAT` bytes go in UNTOUCHED.** A PNG's zlib stream with its
     * per-scanline filters IS `/FlateDecode` with `/Predictor 15` — the two
     * formats agree exactly — so there is no inflate here, no re-encode, and no
     * compressor shipped. That is `pdf.ts`'s standing reason for hand-writing
     * everything: a dependency is not just bytes, it is a licence obligation
     * reproduced in `src/generated/notices.ts`.
     *
     * ⚠ `/Columns` is the WIDTH IN SAMPLES, and `/Colors` the components per
     * sample. Get either wrong and the predictor walks the scanlines at the
     * wrong stride, which does not fail — it produces a smeared image, the kind
     * of wrong that looks like a corrupt file rather than a bad number.
     */
    images.forEach((im, j) => {
      const { width, height, colors, data } = im.png;
      put(
        imageBase[i] + j,
        `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
          `/ColorSpace ${colors === 1 ? "/DeviceGray" : "/DeviceRGB"} /BitsPerComponent 8 ` +
          `/Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors ${colors} ` +
          `/BitsPerComponent 8 /Columns ${width} >> /Length ${data.length} >>\n` +
          `stream\n${data}\nendstream`,
      );
    });

    // The shading objects themselves. ⚠ Coordinates are converted into THIS
    // page's point space with the same X/Y helpers every other op uses, so a
    // ramp lines up with the bar it fills rather than with the page origin.
    gradients.forEach((g, j) => {
      const [r0, g0, b0] = rgb(g.from);
      const [r1, g1, b1] = rgb(g.to);
      put(
        shadingBase[i] + j,
        `<< /ShadingType 2 /ColorSpace /DeviceRGB ` +
          `/Coords [${n(X(ctx, g.x0))} ${n(Y(ctx, g.y0))} ${n(X(ctx, g.x1))} ${n(Y(ctx, g.y1))}] ` +
          `/Function << /FunctionType 2 /Domain [0 1] ` +
          `/C0 [${n(r0)} ${n(g0)} ${n(b0)}] /C1 [${n(r1)} ${n(g1)} ${n(b1)}] /N 1 >> ` +
          // Extend both ends: without it a bar whose clip reaches a hair past an
          // endpoint gets an unpainted sliver at its edge.
          `/Extend [true true] >>`,
      );
    });
    put(
      pageNum,
      `<< /Type /Page /Parent ${PAGES} 0 R /MediaBox [0 0 ${n(widthPt)} ${n(heightPt)}] ` +
        `/Resources << /Font << /F1 ${FONT_REGULAR} 0 R /F2 ${FONT_BOLD} 0 R ` +
        `/F3 ${FONT_ITALIC} 0 R /F4 ${FONT_BOLD_ITALIC} 0 R ` +
        `/F5 ${FONT_DINGBAT} 0 R${faceRes} >>${gsRes}${shRes}${xoRes} >> ` +
        `/Contents ${contentNum} 0 R >>`,
    );
    put(contentNum, `<< /Length ${content.length} >>\nstream\n${content}endstream`);
  });

  /**
   * §12.11's embedded faces, as `Type0` fonts over `CIDFontType2` descendants.
   *
   * ⚠⚠ **`Identity-H` writes GLYPH INDICES, not characters.** That is what lifts
   * the CP1252 ceiling — any glyph the font has is reachable — and it is also why
   * `/ToUnicode` is not optional: without it the text is unselectable and
   * unsearchable, which would be a REGRESSION against the WinAnsi path, since
   * that at least produced real characters for the ones it could represent.
   *
   * ⚠ The font file is embedded WHOLE and uncompressed. Subsetting means
   * rebuilding `glyf`, `loca` and `hmtx`, and compressing means shipping a
   * compressor — a licence obligation in `notices.ts` (`io/export/zip.ts`'s
   * standing reason). `/Length1` is the uncompressed length, which is what a
   * reader uses to find the end of an unfiltered stream.
   */
  faceOrder.forEach((key) => {
    const base = faceBase.get(key)!;
    const face = usedFaces.get(key)!;
    const f = face.parsed;
    const glyphs = usedGlyphs.get(key) ?? new Map<number, string>();
    const scale = 1000 / f.unitsPerEm;
    const sc = (v: number) => Math.round(v * scale);
    // A PostScript name may not carry spaces; the tag keeps two faces of one
    // family from colliding in the resource dictionary.
    const psName = `AMGF${base}`;

    put(
      base,
      `<< /Type /Font /Subtype /Type0 /BaseFont /${psName} /Encoding /Identity-H ` +
        `/DescendantFonts [${base + 1} 0 R] /ToUnicode ${base + 4} 0 R >>`,
    );
    if (f.format === "cff") {
      const cffBytes = extractCffTable(face.bytes, f);
      if (cffBytes) {
        put(
          base + 1,
          `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /${psName} ` +
            `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
            `/FontDescriptor ${base + 2} 0 R /DW 1000 /W ${widthsArray(f, glyphs.keys())} >>`,
        );
        put(
          base + 2,
          `<< /Type /FontDescriptor /FontName /${psName} /Flags ${descriptorFlags(f)} ` +
            `/FontBBox [${sc(f.bbox[0])} ${sc(f.bbox[1])} ${sc(f.bbox[2])} ${sc(f.bbox[3])}] ` +
            `/ItalicAngle ${n(f.italicAngle)} /Ascent ${sc(f.ascent)} /Descent ${sc(f.descent)} ` +
            `/CapHeight ${sc(f.ascent)} /StemV 80 /FontFile3 ${base + 3} 0 R >>`,
        );
        let raw = "";
        for (let i = 0; i < cffBytes.length; i++) raw += String.fromCharCode(cffBytes[i]!);
        put(base + 3, `<< /Subtype /CIDFontType0C /Length ${raw.length} >>\nstream\n${raw}\nendstream`);
        const cmap = toUnicodeCMap(glyphs);
        put(base + 4, `<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`);
        return;
      }
    }
    put(
      base + 1,
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${psName} ` +
        `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
        `/FontDescriptor ${base + 2} 0 R /DW 1000 /W ${widthsArray(f, glyphs.keys())} ` +
        // ⚠ `/CIDToGIDMap /Identity` is what makes a CID *be* a glyph index. Omit
        // it and a reader may assume `/Identity` anyway — "may" is not a contract.
        `/CIDToGIDMap /Identity >>`,
    );
    put(
      base + 2,
      `<< /Type /FontDescriptor /FontName /${psName} /Flags ${descriptorFlags(f)} ` +
        `/FontBBox [${sc(f.bbox[0])} ${sc(f.bbox[1])} ${sc(f.bbox[2])} ${sc(f.bbox[3])}] ` +
        `/ItalicAngle ${n(f.italicAngle)} /Ascent ${sc(f.ascent)} /Descent ${sc(f.descent)} ` +
        // CapHeight and StemV are required and are not in the tables this parser
        // reads; these are the conventional stand-ins and affect no rendering.
        `/CapHeight ${sc(f.ascent)} /StemV 80 /FontFile2 ${base + 3} 0 R >>`,
    );
    /**
     * ⚠⚠ **SUBSET, and fall back to the whole font rather than to nothing.** A
     * plot uses on the order of 75 glyphs of Liberation's 2,620, and the
     * difference is a 415 KB deliverable against a 44 KB one — on a document
     * that gets emailed every month. If `subsetFont` cannot do it, embedding the
     * original is a big file; embedding neither is a broken one.
     *
     * ⚠ Glyph numbering survives subsetting, which is what lets `/W`, the
     * `/ToUnicode` map and every `Tj` string above stay exactly as computed.
     */
    const embedded = subsetFont(face.bytes, glyphs.keys()) ?? face.bytes;
    let raw = "";
    for (let i = 0; i < embedded.length; i++) raw += String.fromCharCode(embedded[i]);
    put(base + 3, `<< /Length ${raw.length} /Length1 ${raw.length} >>\nstream\n${raw}\nendstream`);
    const cmap = toUnicodeCMap(glyphs);
    put(base + 4, `<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`);
  });

  // ---- serialise, tracking byte offsets for the xref ----
  let out = "%PDF-1.4\n";
  // A binary comment marks the file as binary for tools that sniff it.
  out += "%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [];
  for (let i = 0; i < objects.length; i++) {
    offsets[i] = out.length;
    out += `${i + 1} 0 obj\n${objects[i] ?? "<< >>"}\nendobj\n`;
  }
  const xrefStart = out.length;
  out += `xref\n0 ${objects.length + 1}\n`;
  out += "0000000000 65535 f \n";
  for (const off of offsets) {
    out += `${String(off).padStart(10, "0")} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${CATALOG} 0 R >>\n`;
  out += `startxref\n${xrefStart}\n%%EOF\n`;

  // One byte per char — every char written above is <= 0xFF by construction
  // (`pdfString` guarantees it for text), so offsets counted in characters and
  // offsets counted in bytes are the same number.
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}
