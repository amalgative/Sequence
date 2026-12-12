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
 * ⚠ **Two honest limits, both stated rather than discovered later:**
 *
 * 1. **Fonts are the standard 14 (Helvetica), not the template's.** Embedding a
 *    font means parsing and subsetting one, which is a project of its own. A
 *    template that specifies a brand typeface plots in Helvetica, and §12.11's
 *    WYSIWYG claim holds only as far as metrics happen to agree. This is the
 *    first thing to fix when the deliverable has to carry brand type.
 * 2. **Text is WinAnsi-encoded.** Latin-1 and the common typographic characters
 *    map; anything else (CJK, most symbols, emoji) becomes `?` rather than
 *    silently vanishing, because a visible `?` is a bug report and a missing
 *    glyph is not.
 */

import { gradientOf } from "./draw";
import { readImageSrc, type EmbeddedPng } from "./image";
import type { FontLibrary } from "./fontLibrary";
import {
  descriptorFlags,
  glyphFor,
  glyphHex,
  measure,
  subsetFont,
  toUnicodeCMap,
  widthsArray,
  type ParsedFont,
} from "./font";
import type { DrawOp, Gradient, PlottedPage, TextOp } from "./draw";
import { arrowHead } from "./draw";

const MM_PER_INCH = 25.4;
const PT_PER_INCH = 72;

// ---------------------------------------------------------------------------
// Text encoding
// ---------------------------------------------------------------------------

/**
 * WinAnsi (CP1252) bytes for the characters this product actually emits which
 * are NOT at their Latin-1 code point. The 0x80–0x9F range is where CP1252 puts
 * its typographic set, and the plotter reaches for several of them: `fitText`
 * appends an ellipsis, and the title block joins with an en-dash.
 */
const WIN_ANSI: Record<string, number> = {
  "€": 0x80,
  "‚": 0x82,
  "ƒ": 0x83,
  "„": 0x84,
  "…": 0x85,
  "†": 0x86,
  "‡": 0x87,
  "ˆ": 0x88,
  "‰": 0x89,
  "Š": 0x8a,
  "‹": 0x8b,
  "Œ": 0x8c,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "•": 0x95,
  "–": 0x96,
  "—": 0x97,
  "˜": 0x98,
  "™": 0x99,
  "š": 0x9a,
  "›": 0x9b,
  "œ": 0x9c,
  "Ÿ": 0x9f,
};

/**
 * Characters with no WinAnsi byte but a near-identical one available.
 *
 * ⚠ Found by rendering a real PDF and looking at it: the Critical column emits
 * `●` (U+25CF), which has no WinAnsi byte, so every critical row printed a `?`
 * — a column of question marks down a contractual deliverable. WinAnsi's bullet
 * is visually the same mark, so substituting is faithful rather than lossy.
 *
 * Only characters the plotter actually emits belong here. A general
 * transliteration table would be a slow drift towards guessing.
 */
const SUBSTITUTE: Record<string, string> = {
  "●": "•",
  "◆": "•",
  "▪": "•",
  "→": "->",
  "≤": "<=",
  "≥": ">=",
};

/**
 * Glyphs drawn from **ZapfDingbats** rather than Helvetica, by its own built-in
 * encoding.
 *
 * ⚠⚠ `"✓"` used to live in `SUBSTITUTE` mapped to `"ü"`, commented "the closest
 * WinAnsi mark". It is not a mark at all: 0xFC is a check in ZapfDingbats and
 * u-with-diaeresis in Helvetica, which is the font the byte was being shown in.
 * `formatCell` renders a ticked `checkbox` cell as `✓`, so **every ticked row
 * printed `ü`** — a column of them down the grid strip, found by rasterising a
 * plot and looking at it rather than by reading the content stream.
 *
 * That is worse than the `?` this module argues for: a `?` is a bug report, and
 * `ü` looks like data nobody will question.
 *
 * ZapfDingbats is one of the standard 14, so this costs one font dictionary and
 * no embedding — the same bargain the oblique faces took.
 */
const DINGBAT: Record<string, number> = {
  "✓": 0x33,
  "✔": 0x34,
};

/** A PDF literal string: WinAnsi bytes with `(`, `)` and `\` escaped. */
export function pdfString(text: string): string {
  let out = "";
  for (const ch of text) {
    // ⚠ Recurse only on an ACTUAL substitution. Testing `ch.length > 1` instead
    // looks equivalent and is not: iterating a string yields code points, so an
    // astral character like an emoji is a two-unit string and would recurse into
    // itself forever.
    const sub = SUBSTITUTE[ch];
    if (sub !== undefined) {
      out += pdfString(sub);
      continue;
    }
    const mapped = WIN_ANSI[ch];
    const code = mapped ?? ch.codePointAt(0) ?? 63;
    // Above 255 there is no WinAnsi byte. `?` is deliberate: a glyph that
    // silently disappears makes a plot look fine and read wrong.
    const byte = mapped !== undefined || code <= 255 ? code : 63;
    const c = String.fromCharCode(byte);
    if (c === "(" || c === ")" || c === "\\") out += "\\" + c;
    else out += c;
  }
  return out;
}

/** `(`, `)` and `\` escaped — the part of `pdfString` that is not encoding. */
function escapeLiteral(bytes: string): string {
  let out = "";
  for (const c of bytes) out += c === "(" || c === ")" || c === "\\" ? "\\" + c : c;
  return out;
}

/**
 * A run of text is one font. Splitting on the dingbat set lets a single string
 * carry both — the checkbox column is a whole run on its own, but a bar label
 * someone typed a tick into is not.
 *
 * ⚠ Text with no dingbat in it comes back as ONE run, so the emitted content
 * stream is byte-for-byte what it was before this existed.
 */
export function textRuns(text: string): { text: string; dingbat: boolean; at: number }[] {
  const out: { text: string; dingbat: boolean; at: number }[] = [];
  let at = 0;
  for (const ch of text) {
    const dingbat = DINGBAT[ch] !== undefined;
    const last = out[out.length - 1];
    if (last && last.dingbat === dingbat) last.text += ch;
    else out.push({ text: ch, dingbat, at });
    // Advance in CHARACTERS: `estimateTextWidth` gives every glyph the same
    // width, so a run's offset is its character index. Measuring runs any other
    // way would disagree with the `fitText` that already trimmed this string.
    at += 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Numbers and colour
// ---------------------------------------------------------------------------

function n(v: number): string {
  if (!Number.isFinite(v)) return "0";
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
}

/** `#rrggbb` → PDF's 0–1 components. Unparseable colours fall back to black. */
export function rgb(color: string | undefined): [number, number, number] {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((color ?? "").trim());
  if (!m) return [0, 0, 0];
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}

// ---------------------------------------------------------------------------
// One page's content stream
// ---------------------------------------------------------------------------

interface PageCtx {
  /** Page pixels → PDF points. */
  k: number;
  /** Page height in points, for the y flip. */
  h: number;
  /** alpha → ExtGState resource name. */
  alpha: Map<number, string>;
  /**
   * §12.7's gradients: a per-page key → `/Shading` resource name.
   *
   * ⚠ Per PAGE, not per document. A shading's coordinates are in that page's
   * own point space, so two pages that happen to share a ramp still need their
   * own objects — sharing one would put the second page's gradient wherever the
   * first page's bar happened to be.
   */
  shading: Map<string, string>;
  /** §12.9's logos: a per-page `src` → `/XObject` resource name. */
  images: Map<string, string>;
  /**
   * The embedded faces, keyed by which of the four a run wants, or `null` when
   * the document falls back to the standard 14.
   *
   * ⚠ Falling back is the OLD behaviour exactly — WinAnsi, and `?` for anything
   * outside CP1252. It is not a silent degradation: a caller that supplies no
   * face gets what it always got, and `plot.ts` is what decides.
   */
  /**
   * ⚠ Keyed by `${familyIndex}:${faceKey}`, not by face key alone. §12.7 lets a
   * template name a typeface and a document may legitimately carry more than one
   * — a title in a brand face over a grid in the shipped one — so "the bold
   * face" is not a unique thing in a document any more.
   */
  faces: Map<string, { name: string; face: PdfFace }> | null;
  /** Which family a text op resolves to. Returns 0 when there is only one. */
  familyOf: (family: string | undefined) => number;
}

/**
 * ⚠ **PDF's origin is bottom-left and y grows upward; the display list's is
 * top-left and y grows down.** Every coordinate is converted here rather than
 * by a global `cm` flip, because a flip transform also mirrors text and the
 * un-flipping needed per text object is a far easier thing to get wrong.
 */
const X = (ctx: PageCtx, x: number) => x * ctx.k;
const Y = (ctx: PageCtx, y: number) => ctx.h - y * ctx.k;

function alphaOp(ctx: PageCtx, opacity: number | undefined): string {
  if (opacity === undefined || opacity >= 1) return "";
  const name = ctx.alpha.get(round2(opacity));
  return name ? `/${name} gs\n` : "";
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * §12.7's cap, as PDF's `J` operator: 0 butt, 1 round, 2 projecting square.
 *
 * ⚠ Emitted whenever a cap is named, including `butt`. A content stream's graphics
 * state persists until it is changed, and these ops are wrapped in `q`/`Q` — but
 * relying on the save/restore to reset it means one un-wrapped op away from a
 * round cap leaking onto the next dashed line on the page.
 */
function capOp(cap: string | undefined): string {
  if (!cap) return "";
  return `${cap === "round" ? 1 : cap === "square" ? 2 : 0} J\n`;
}

function dashOp(dash: number[] | undefined, k: number): string {
  if (!dash?.length) return "[] 0 d\n";
  return `[${dash.map((d) => n(d * k)).join(" ")}] 0 d\n`;
}

function polygonPath(ctx: PageCtx, points: [number, number][]): string {
  if (points.length === 0) return "";
  let s = `${n(X(ctx, points[0][0]))} ${n(Y(ctx, points[0][1]))} m\n`;
  for (const [px, py] of points.slice(1)) {
    s += `${n(X(ctx, px))} ${n(Y(ctx, py))} l\n`;
  }
  return s;
}

/** A circle as four Béziers. 0.5523 is the standard circle-to-cubic constant. */
function circlePath(ctx: PageCtx, cx: number, cy: number, r: number): string {
  const k = 0.55228475 * r * ctx.k;
  const x = X(ctx, cx);
  const y = Y(ctx, cy);
  const rr = r * ctx.k;
  return (
    `${n(x - rr)} ${n(y)} m\n` +
    `${n(x - rr)} ${n(y + k)} ${n(x - k)} ${n(y + rr)} ${n(x)} ${n(y + rr)} c\n` +
    `${n(x + k)} ${n(y + rr)} ${n(x + rr)} ${n(y + k)} ${n(x + rr)} ${n(y)} c\n` +
    `${n(x + rr)} ${n(y - k)} ${n(x + k)} ${n(y - rr)} ${n(x)} ${n(y - rr)} c\n` +
    `${n(x - k)} ${n(y - rr)} ${n(x - rr)} ${n(y - k)} ${n(x - rr)} ${n(y)} c\n`
  );
}

/** `f`, `S`, or `B` — fill, stroke, or both, from what the op actually sets. */
function paintOp(fill?: string, stroke?: string): string {
  if (fill && stroke) return "B\n";
  if (fill) return "f\n";
  if (stroke) return "S\n";
  return "n\n";
}

function colourOps(fill?: string, stroke?: string, width?: number, k = 1): string {
  let s = "";
  if (fill) {
    const [r, g, b] = rgb(fill);
    s += `${n(r)} ${n(g)} ${n(b)} rg\n`;
  }
  if (stroke) {
    const [r, g, b] = rgb(stroke);
    s += `${n(r)} ${n(g)} ${n(b)} RG\n`;
    s += `${n(Math.max(0.1, (width ?? 1) * k))} w\n`;
  }
  return s;
}

function textOps(ctx: PageCtx, op: TextOp): string {
  const size = op.size * ctx.k;
  /**
   * ⚠ Italic was DROPPED here until §3.5's cell formatting reached the page:
   * `TextOp` carried the flag, SVG honoured it, and the PDF quietly set every
   * italic run upright. The same list, two pictures — which is the one thing
   * `output/` exists to prevent.
   */
  const bold = (op.weight ?? 400) >= 600;
  const font = op.italic ? (bold ? "F4" : "F3") : bold ? "F2" : "F1";
  const [r, g, b] = rgb(op.fill);

  /**
   * §12.11's embedded text. ⚠ A face is resolved with a FALLBACK CHAIN rather
   * than an exact match: a document embedding only the regular face still has to
   * set bold runs, and setting them in the standard 14 would put two different
   * typefaces on one line — the summary row in Helvetica beside its own cells in
   * Liberation, which reads as a rendering fault rather than as a missing face.
   */
  const want = faceKeyOf(op);
  /**
   * ⚠⚠ The chain runs WITHIN the op's own family before it leaves it. Falling
   * back from a missing brand bold to the SHIPPED bold would put two typefaces
   * on one line — the exact fault this chain was written to avoid, one level up.
   */
  const fam = ctx.familyOf(op.family);
  const at = (k: keyof PdfFaces) => ctx.faces?.get(`${fam}:${k}`);
  const embedded =
    at(want) ??
    (want === "boldItalic" ? (at("bold") ?? at("italic")) : undefined) ??
    at("regular") ??
    null;

  // ⚠ The anchor is positioned with the SAME measure the layout used, or the
  // text drifts from the box it was fitted to.
  const width = embedded
    ? measure(embedded.face.parsed, op.text, size)
    : op.text.length * size * 0.54;
  let x = X(ctx, op.x);
  if (op.anchor === "middle") x -= width / 2;
  else if (op.anchor === "end") x -= width;

  // PDF places text on its BASELINE. `middle` and `top` are converted with the
  // usual cap-height approximations rather than real font metrics.
  let y = Y(ctx, op.y);
  if (op.baseline === "middle") y -= size * 0.36;
  else if (op.baseline === "top") y -= size * 0.86;

  // One BT/ET per run. `BT` resets the text matrix, so each run's `Td` is
  // absolute and the runs cannot drift apart — and a string with no dingbat in
  // it is a single run, emitting exactly what it always did.
  const glyph = size * 0.54;
  let out = alphaOp(ctx, op.opacity);
  for (const run of textRuns(op.text)) {
    /**
     * ⚠ A DINGBAT RUN STAYS ON ZapfDingbats even when a face is embedded. Those
     * glyphs were substituted precisely because Helvetica lacked them, and an
     * embedded text face is no more likely to carry `●` or a ballot box. Asking
     * it to would print `.notdef` boxes down the column that today prints marks.
     */
    if (embedded && !run.dingbat) {
      const gids = [...run.text].map((c) => glyphFor(embedded.face.parsed, c.codePointAt(0)!));
      out +=
        `BT\n/${embedded.name} ${n(size)} Tf\n${n(r)} ${n(g)} ${n(b)} rg\n` +
        `${place(op, x + run.at * glyph, y)}<${glyphHex(gids)}> Tj\nET\n`;
      continue;
    }
    const body = run.dingbat
      ? escapeLiteral([...run.text].map((c) => String.fromCharCode(DINGBAT[c])).join(""))
      : pdfString(run.text);
    out +=
      `BT\n/${run.dingbat ? "F5" : font} ${n(size)} Tf\n${n(r)} ${n(g)} ${n(b)} rg\n` +
      `${place(op, x + run.at * glyph, y)}(${body}) Tj\nET\n`;
  }
  return out;
}

/**
 * A text run's placement operator — `Td` for level text, `Tm` when it is angled.
 *
 * ⚠⚠ **`Tm` REPLACES the text matrix rather than translating within it**, so the
 * rotation is expressed once and the position rides in the same operator. Using
 * `Td` after a rotation would translate along the ROTATED axes, which puts a 45°
 * header somewhere diagonal from where it was asked for — a bug that looks like
 * a layout error and is a coordinate-space error.
 *
 * ⚠ The sign is inverted against SVG's: a PDF's y axis runs up and SVG's runs
 * down, so the same visual rotation is the opposite sign in each. §12.7 fixes
 * the visual direction as bottom-to-top; each backend gets there its own way.
 *
 * ⚠⚠ **`xPt`/`yPt` ARE ALREADY POINTS — do not transform them again.** They were
 * named `px`/`py` and this function called `X()`/`Y()` on them, which DOUBLE
 * TRANSFORMED every text run in every PDF this product has ever exported. The
 * caller converts first because it has to: `anchor` subtracts a measured WIDTH
 * in points, and `baseline` subtracts a font size in points. ⚠ Found 2026-08-24
 * by RASTERISING a page and seeing the legend labels at the top of the sheet
 * while their own swatches sat correctly at the foot.
 */
function place(op: TextOp, xPt: number, yPt: number): string {
  const X0 = xPt;
  const Y0 = yPt;
  if (!op.angle) return `${n(X0)} ${n(Y0)} Td\n`;
  const rad = (op.angle * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return `${n(c)} ${n(s)} ${n(-s)} ${n(c)} ${n(X0)} ${n(Y0)} Tm\n`;
}

export function opToPdf(ctx: PageCtx, op: DrawOp): string {
  switch (op.op) {
    case "rect": {
      if (op.w <= 0 || op.h <= 0) return "";
      const re = `${n(X(ctx, op.x))} ${n(Y(ctx, op.y + op.h))} ${n(op.w * ctx.k)} ${n(op.h * ctx.k)} re\n`;

      // §12.7's gradient. ⚠ Painted as an axial SHADING inside a clip (`W n`
      // then `sh`) rather than through a shading PATTERN colour space: `sh`
      // fills the current clip directly, so it needs no pattern object, no
      // `/Pattern cs` switch and no matrix — a great deal less machinery in a
      // writer that otherwise only knows solid rgb.
      const name = op.gradient ? ctx.shading.get(gradientKey(op.gradient)) : undefined;
      if (op.gradient && name) {
        const stroked = op.stroke
          ? colourOps(undefined, op.stroke, op.strokeWidth, ctx.k) + capOp(op.cap) + re + "S\n"
          : "";
        return (
          `q\n${alphaOp(ctx, op.opacity)}` +
          `${re}W n\n/${name} sh\n` +
          `Q\n` +
          (stroked ? `q\n${alphaOp(ctx, op.opacity)}${stroked}Q\n` : "")
        );
      }

      const body =
        colourOps(op.fill, op.stroke, op.strokeWidth, ctx.k) +
        dashOp(op.dash, ctx.k) +
        capOp(op.cap) +
        re +
        paintOp(op.fill, op.stroke);
      return `q\n${alphaOp(ctx, op.opacity)}${body}Q\n`;
    }
    case "line": {
      const body =
        colourOps(undefined, op.stroke, op.strokeWidth, ctx.k) +
        dashOp(op.dash, ctx.k) +
        capOp(op.cap) +
        `${n(X(ctx, op.x1))} ${n(Y(ctx, op.y1))} m\n` +
        `${n(X(ctx, op.x2))} ${n(Y(ctx, op.y2))} l\nS\n`;
      return `q\n${alphaOp(ctx, op.opacity)}${body}Q\n`;
    }
    case "polygon": {
      const path = polygonPath(ctx, op.points) + "h\n";

      // §12.7's gradient on a shape that is not a rectangle — the same axial
      // shading inside a clip the rect case uses, with the polygon as the clip
      // path instead of a `re`. ⚠ `W n` takes the CURRENT path, so the outline
      // serves as both clip and stroke and the two cannot land apart.
      const shName = op.gradient ? ctx.shading.get(gradientKey(op.gradient)) : undefined;
      if (op.gradient && shName) {
        const stroked = op.stroke
          ? colourOps(undefined, op.stroke, op.strokeWidth, ctx.k) +
            dashOp(op.dash, ctx.k) +
            capOp(op.cap) +
            path +
            "S\n"
          : "";
        return (
          `q\n${alphaOp(ctx, op.opacity)}` +
          `${path}W n\n/${shName} sh\n` +
          `Q\n` +
          (stroked ? `q\n${alphaOp(ctx, op.opacity)}${stroked}Q\n` : "")
        );
      }

      const body =
        colourOps(op.fill, op.stroke, op.strokeWidth, ctx.k) +
        dashOp(op.dash, ctx.k) +
        capOp(op.cap) +
        path +
        paintOp(op.fill, op.stroke);
      return `q\n${alphaOp(ctx, op.opacity)}${body}Q\n`;
    }
    case "polyline": {
      let body =
        colourOps(undefined, op.stroke, op.strokeWidth, ctx.k) +
        dashOp(op.dash, ctx.k) +
        capOp(op.cap) +
        polygonPath(ctx, op.points) +
        "S\n";
      if (op.arrow) {
        const head = arrowHead(op.points, (op.strokeWidth ?? 1) * 5);
        if (head) {
          body +=
            colourOps(op.stroke, undefined, undefined, ctx.k) +
            polygonPath(ctx, head) +
            "h\nf\n";
        }
      }
      return `q\n${alphaOp(ctx, op.opacity)}${body}Q\n`;
    }
    case "circle": {
      if (op.r <= 0) return "";
      const path = circlePath(ctx, op.cx, op.cy, op.r);

      // §12.7's gradient on a circular milestone — the same axial shading inside
      // a clip the rect and polygon cases use.
      const shName = op.gradient ? ctx.shading.get(gradientKey(op.gradient)) : undefined;
      if (op.gradient && shName) {
        const stroked = op.stroke
          ? colourOps(undefined, op.stroke, op.strokeWidth, ctx.k) + path + "S\n"
          : "";
        return (
          `q\n${alphaOp(ctx, op.opacity)}${path}W n\n/${shName} sh\nQ\n` +
          (stroked ? `q\n${alphaOp(ctx, op.opacity)}${stroked}Q\n` : "")
        );
      }

      const body =
        colourOps(op.fill, op.stroke, op.strokeWidth, ctx.k) +
        path +
        paintOp(op.fill, op.stroke);
      return `q\n${alphaOp(ctx, op.opacity)}${body}Q\n`;
    }
    case "image": {
      const name = ctx.images.get(op.src);
      if (!name || op.w <= 0 || op.h <= 0) return "";
      /**
       * §12.9's logo. An image XObject is drawn into the UNIT SQUARE, so the
       * `cm` matrix is what gives it a size and a place — width and height as
       * the scale, and the BOTTOM-left corner as the translation, which is
       * `Y(y + h)` because this display list measures y downward and a PDF
       * measures it up.
       */
      return (
        `q\n${alphaOp(ctx, op.opacity)}` +
        `${n(op.w * ctx.k)} 0 0 ${n(op.h * ctx.k)} ${n(X(ctx, op.x))} ${n(Y(ctx, op.y + op.h))} cm\n` +
        `/${name} Do\n` +
        `Q\n`
      );
    }
    case "text":
      return op.text ? `q\n${textOps(ctx, op)}Q\n` : "";
  }
}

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

export function gradientKey(g: Gradient): string {
  return `${g.x0},${g.y0},${g.x1},${g.y1},${g.from},${g.to}`;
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

/**
 * The display list as a PDF document.
 *
 * Returns bytes, not a string: a PDF is binary, its `xref` offsets are counted
 * in BYTES, and handing a caller a JS string invites a UTF-8 encode somewhere
 * downstream that shifts every offset and produces a file no reader will open.
 */
/**
 * A face the document may embed. `bytes` is the untouched font file.
 *
 * ⚠ The CALLER supplies these. `output/` loads nothing (A9), and the same shape
 * carries a user-supplied brand typeface as carries the shipped one.
 */
export interface PdfFace {
  bytes: Uint8Array;
  parsed: ParsedFont;
}

export interface PdfFaces {
  regular: PdfFace;
  bold?: PdfFace;
  italic?: PdfFace;
  boldItalic?: PdfFace;
}

/** Which of the four faces a text op wants. */
function faceKeyOf(op: TextOp): keyof PdfFaces {
  const bold = (op.weight ?? 400) >= 600;
  return op.italic ? (bold ? "boldItalic" : "italic") : bold ? "bold" : "regular";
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
