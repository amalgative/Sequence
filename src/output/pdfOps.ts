import { arrowHead } from "./draw";
import type { DrawOp, Gradient, TextOp } from "./draw";
import { glyphFor, glyphHex, measure, type ParsedFont } from "./font";
import { DINGBAT, escapeLiteral, n, pdfString, rgb, round2, textRuns } from "./pdfEncoding";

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
export function faceKeyOf(op: TextOp): keyof PdfFaces {
  const bold = (op.weight ?? 400) >= 600;
  return op.italic ? (bold ? "boldItalic" : "italic") : bold ? "bold" : "regular";
}

export function gradientKey(g: Gradient): string {
  return `${g.x0},${g.y0},${g.x1},${g.y1},${g.from},${g.to}`;
}

// ---------------------------------------------------------------------------
// One page's content stream
// ---------------------------------------------------------------------------

export interface PageCtx {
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
export const X = (ctx: PageCtx, x: number) => x * ctx.k;
export const Y = (ctx: PageCtx, y: number) => ctx.h - y * ctx.k;

function alphaOp(ctx: PageCtx, opacity: number | undefined): string {
  if (opacity === undefined || opacity >= 1) return "";
  const name = ctx.alpha.get(round2(opacity));
  return name ? `/${name} gs\n` : "";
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
