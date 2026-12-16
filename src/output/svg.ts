/**
 * SVG emitter — `spec.md` §12.11, `plan.md` A9.
 *
 * Pure: a display list in, an SVG document string out. No DOM, no serializer,
 * no canvas — which means the vector export can be asserted on in a unit test
 * rather than eyeballed, and it runs identically in the browser shell, the Tauri
 * shell and a headless test.
 *
 * §12.11 lists PNG and SVG as "the drop-into-a-deck path" and PDF as the vector
 * deliverable. SVG is the substrate for all three: rasterise it for PNG, and it
 * is what the print path hands to the page.
 *
 * ⚠ **The page is sized in millimetres, with a pixel viewBox.** `width="420mm"`
 * plus `viewBox="0 0 2480 3508"` is what makes an A3 print as an A3 while the
 * ops keep working in the pixel space the plotter laid them out in. Emitting
 * pixel dimensions alone produces a document whose physical size is whatever the
 * consumer assumes, which is the trial-and-error-against-a-printer loop §12.11
 * exists to remove.
 */

import { arrowHead, gradientOf, type DrawLayer, type DrawOp, type Gradient, type PlottedPage, type TextOp } from "./draw";

export interface SvgOptions {
  /** Emit named vector layers (`<g inkscape:groupmode="layer" id="Layer_...">`) for layout and illustration tools. */
  layered?: boolean;
  /** Optional document `<title>` element (primarily used with layered vector exports). */
  title?: string;
}

const LAYER_LABELS: Record<DrawLayer, { id: string; label: string }> = {
  chrome: { id: "Layer_Chrome", label: "Chrome and Frame" },
  grid: { id: "Layer_Grid", label: "Grid Table" },
  timescale: { id: "Layer_Timescale", label: "Timescale" },
  links: { id: "Layer_Links", label: "Links" },
  bars: { id: "Layer_Bars", label: "Task Bars" },
  annotations: { id: "Layer_Annotations", label: "Annotations" },
};

/**
 * XML escaping. Not optional: task names routinely contain `&` (as in "M&E
 * first fix") and `<`, and an unescaped ampersand makes the whole document
 * unparseable — the export fails wholesale rather than one label looking odd.
 */
export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Trim float noise: `12.300000000000001` → `12.3`. Smaller files, stable diffs. */
function n(v: number): string {
  if (!Number.isFinite(v)) return "0";
  return String(Math.round(v * 100) / 100);
}

function attr(name: string, value: string | number | undefined): string {
  if (value === undefined || value === "") return "";
  return ` ${name}="${typeof value === "number" ? n(value) : escapeXml(value)}"`;
}

function paint(op: {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  dash?: number[];
  cap?: string;
}): string {
  let s = "";
  s += attr("fill", op.fill ?? "none");
  if (op.stroke) {
    s += attr("stroke", op.stroke);
    s += attr("stroke-width", op.strokeWidth ?? 1);
    // §12.7's cap. Emitted only when it is not the SVG default, so an unstyled
    // plot's markup stays as small as it was.
    if (op.cap && op.cap !== "butt") s += attr("stroke-linecap", op.cap);
  }
  if (op.dash?.length) s += ` stroke-dasharray="${op.dash.map(n).join(" ")}"`;
  if (op.opacity !== undefined && op.opacity !== 1) s += attr("opacity", op.opacity);
  return s;
}

const BASELINE: Record<NonNullable<TextOp["baseline"]>, string> = {
  top: "text-before-edge",
  middle: "central",
  alphabetic: "alphabetic",
};

const ANCHOR: Record<NonNullable<TextOp["anchor"]>, string> = {
  start: "start",
  middle: "middle",
  end: "end",
};

/**
 * A stable id for a rect's gradient — derived from the ramp itself.
 *
 * ⚠ Content-derived rather than a counter: two bars with the same gradient then
 * share one `<defs>` entry, and — more importantly — the same page rendered
 * twice produces byte-identical SVG. A counter would make the output depend on
 * draw order, which quietly breaks any comparison of two renders.
 */
export function gradientId(g: Gradient): string {
  const key = `${g.x0},${g.y0},${g.x1},${g.y1},${g.from},${g.to}`;
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (Math.imul(31, h) + key.charCodeAt(i)) | 0;
  return `g${(h >>> 0).toString(36)}`;
}

/** The `<defs>` a page needs — one entry per distinct gradient. */
export function gradientDefs(ops: DrawOp[]): string {
  const seen = new Map<string, string>();
  for (const op of ops) {
    // ⚠ By FIELD, not by op type. A rect and a chevron both carry ramps, and
    // `op.op !== "rect"` would have dropped the chevron's `<defs>` entry — which
    // in SVG means `fill="url(#id)"` resolves to nothing and the bar is not
    // painted at all. See `gradientOf`.
    const g = gradientOf(op);
    if (!g) continue;
    const id = gradientId(g);
    if (seen.has(id)) continue;
    seen.set(
      id,
      // `gradientUnits="userSpaceOnUse"` because the endpoints are already
      // ABSOLUTE page coordinates (`model/barFill.ts`) — the default would
      // re-interpret them against each rect's own bounding box and ramp
      // differently from the canvas and the PDF.
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse"` +
        `${attr("x1", g.x0)}${attr("y1", g.y0)}${attr("x2", g.x1)}${attr("y2", g.y1)}>` +
        `<stop offset="0" stop-color="${escapeXml(g.from)}"/>` +
        `<stop offset="1" stop-color="${escapeXml(g.to)}"/>` +
        `</linearGradient>`,
    );
  }
  return seen.size === 0 ? "" : `<defs>${[...seen.values()].join("")}</defs>\n`;
}

/**
 * An op's paint attributes, with a gradient resolved into the `fill` itself.
 *
 * ⚠⚠ **A ramp must REPLACE the fill, never be appended after it.** Every
 * gradient site used to emit `paint({ ...op, fill: undefined })` — which writes
 * `fill="none"` — and then append a second `fill="url(#…)"`. Two `fill`
 * attributes on one element is not well-formed XML, so:
 *
 * - librsvg refuses the whole DOCUMENT: *"Attribute fill redefined"*. Not the
 *   one bar — the page.
 * - `output/png.ts` loads the SVG through an `<img>`, which parses it as XML, so
 *   PNG export of any plot containing a gradient failed outright.
 * - `OutputPreview`'s `dangerouslySetInnerHTML` goes through the lenient HTML
 *   parser, which DROPS the duplicate and keeps the first — `fill="none"` — so
 *   on screen the ramped bar drew as an empty outline.
 *
 * ⚠ Found by rasterising the artifact, not by reading it. The markup contained
 * the right ramp, the right stops and the right reference; every one of those
 * greps passed while the document as a whole would not parse. That is `HANDOFF`'s
 * standing lesson — a container that is right about its content and wrong as a
 * container.
 */
function rampFill<T extends { fill?: string; gradient?: Gradient }>(op: T): T {
  return op.gradient ? { ...op, fill: `url(#${gradientId(op.gradient)})` } : op;
}

export function opToSvg(op: DrawOp): string {
  /**
   * §12.11's designer needs to know what a click landed on — see `OpSource`.
   *
   * ⚠⚠ **Wrapped around the finished element rather than threaded through
   * fourteen return statements.** Every branch below builds its own tag, and
   * adding an attribute to each is fourteen chances to miss one — the shape that
   * put two `fill` attributes on one element and made every gradient SVG invalid
   * XML. One place, applied once, cannot be half-applied.
   *
   * ⚠ INERT: an unknown `data-` attribute is ignored by every renderer, and
   * ABSENT entirely when the op has no source, so output that carries no
   * annotations is byte-for-byte what it was. `output:sweep` is how that is
   * proved rather than asserted.
   */
  const el = opElement(op);
  return op.from ? el.replace(/^<([a-z]+)/, `<$1${attr("data-from", op.from)}`) : el;
}

function opElement(op: DrawOp): string {
  switch (op.op) {
    case "rect": {
      const r = op.radius ? attr("rx", op.radius) : "";
      // §12.7's gradient, passed to the paint helper AS the fill rather than
      // appended after it. ⚠⚠ Appending was a second `fill` attribute on the
      // same element — see `rampFill`.
      const painted = paint(rampFill(op));
      return `<rect${attr("x", op.x)}${attr("y", op.y)}${attr("width", Math.max(0, op.w))}${attr(
        "height",
        Math.max(0, op.h),
      )}${r}${painted}/>`;
    }
    case "line":
      // ⚠ `stroke-linecap` was the one stroke property a LINE op carried and the
      // SVG emitter dropped — the PDF's `case "line"` has always written `capOp`.
      // A `dots` pattern is 0.01px segments that only exist as dots BECAUSE of
      // the round cap, so dropping it painted nothing at all.
      return `<line${attr("x1", op.x1)}${attr("y1", op.y1)}${attr("x2", op.x2)}${attr("y2", op.y2)}${attr(
        "stroke",
        op.stroke,
      )}${attr("stroke-width", op.strokeWidth ?? 1)}${
        op.cap && op.cap !== "butt" ? attr("stroke-linecap", op.cap) : ""
      }${
        op.dash?.length ? ` stroke-dasharray="${op.dash.map(n).join(" ")}"` : ""
      }${op.opacity !== undefined && op.opacity !== 1 ? attr("opacity", op.opacity) : ""}/>`;
    case "polygon": {
      // §12.7's gradient on a shape that is not a rectangle. Same rule as the
      // rect above: the ramp becomes the fill, it is not appended beside it.
      const painted = paint(rampFill(op));
      return `<polygon points="${op.points.map(([x, y]) => `${n(x)},${n(y)}`).join(" ")}"${painted}/>`;
    }
    case "polyline": {
      const pts = op.points.map(([x, y]) => `${n(x)},${n(y)}`).join(" ");
      let s = `<polyline points="${pts}" fill="none"${attr("stroke", op.stroke)}${attr(
        "stroke-width",
        op.strokeWidth ?? 1,
      )}${op.dash?.length ? ` stroke-dasharray="${op.dash.map(n).join(" ")}"` : ""}${
        op.cap && op.cap !== "butt" ? attr("stroke-linecap", op.cap) : ""
      }${
        op.opacity !== undefined && op.opacity !== 1 ? attr("opacity", op.opacity) : ""
      }/>`;
      if (op.arrow) {
        const head = arrowHead(op.points, (op.strokeWidth ?? 1) * 5);
        if (head) {
          s += `<polygon points="${head.map(([x, y]) => `${n(x)},${n(y)}`).join(" ")}"${attr(
            "fill",
            op.stroke,
          )}${op.opacity !== undefined && op.opacity !== 1 ? attr("opacity", op.opacity) : ""}/>`;
        }
      }
      return s;
    }
    case "circle": {
      const painted = paint(rampFill(op));
      return `<circle${attr("cx", op.cx)}${attr("cy", op.cy)}${attr("r", Math.max(0, op.r))}${painted}/>`;
    }
    case "image":
      /**
       * §12.9's logo. ⚠ `preserveAspectRatio="none"` because the BOX is already
       * correct: `plot.ts` derives it from the PNG's own dimensions, so letting
       * the renderer fit the image again would letterbox a box that was built to
       * fit. Two things deciding the aspect ratio is how they come to disagree.
       *
       * ⚠ Plain `href`, not `xlink:href` — verified by rasterising through
       * librsvg, not assumed from the spec version.
       */
      return `<image${attr("x", op.x)}${attr("y", op.y)}${attr("width", Math.max(0, op.w))}${attr(
        "height",
        Math.max(0, op.h),
      )} preserveAspectRatio="none"${
        op.opacity !== undefined && op.opacity !== 1 ? attr("opacity", op.opacity) : ""
      } href="${escapeXml(op.src)}"/>`;
    case "text": {
      // The plotter has already truncated to fit (`fitText`), so there is no
      // clip path here — a clip would hide the overflow rather than fixing it,
      // and then a template that overflows would look fine until it was printed.
      const a = op.anchor && op.anchor !== "start" ? ` text-anchor="${ANCHOR[op.anchor]}"` : "";
      const b = op.baseline ? ` dominant-baseline="${BASELINE[op.baseline]}"` : "";
      const w = op.weight && op.weight !== 400 ? attr("font-weight", op.weight) : "";
      const i = op.italic ? ` font-style="italic"` : "";
      const o = op.opacity !== undefined && op.opacity !== 1 ? attr("opacity", op.opacity) : "";
      /**
       * §12.7's header angle. ⚠ Rotated about the text's OWN anchor, so `x`/`y`
       * keep their meaning — and NEGATED, because SVG's positive rotation is
       * clockwise while §12.7 specifies bottom-to-top.
       */
      const rot = op.angle
        ? ` transform="rotate(${n(-op.angle)} ${n(op.x)} ${n(op.y)})"`
        : "";
      return `<text${rot}${attr("x", op.x)}${attr("y", op.y)}${attr("font-family", op.family)}${attr(
        "font-size",
        op.size,
      )}${attr("fill", op.fill)}${a}${b}${w}${i}${o}>${escapeXml(op.text)}</text>`;
    }
  }
}

function layeredOpsMarkup(ops: readonly DrawOp[]): string {
  if (ops.length === 0) return "";
  const groups: { layer: DrawLayer; ops: DrawOp[] }[] = [];
  for (const op of ops) {
    const layer: DrawLayer = op.layer ?? "chrome";
    const last = groups[groups.length - 1];
    if (last && last.layer === layer) {
      last.ops.push(op);
    } else {
      groups.push({ layer, ops: [op] });
    }
  }
  const seen = new Map<DrawLayer, number>();
  return groups
    .map((g) => {
      const count = (seen.get(g.layer) ?? 0) + 1;
      seen.set(g.layer, count);
      const meta = LAYER_LABELS[g.layer];
      const id = count === 1 ? meta.id : `${meta.id}_${count}`;
      return [
        `<g id="${id}" inkscape:groupmode="layer" inkscape:label="${escapeXml(meta.label)}" data-layer="${g.layer}">`,
        ...g.ops.map(opToSvg),
        "</g>",
      ].join("\n");
    })
    .join("\n");
}

export function pageToSvg(page: PlottedPage, opts?: SvgOptions): string {
  if (opts?.layered) {
    const titleEl = opts.title ? `\n<title>${escapeXml(opts.title)}</title>` : "";
    const body = gradientDefs(page.ops) + layeredOpsMarkup(page.ops);
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" version="1.1"`,
      ` width="${n(page.widthMm)}mm" height="${n(page.heightMm)}mm"`,
      ` viewBox="0 0 ${n(page.widthPx)} ${n(page.heightPx)}">`,
      titleEl,
      `\n<g shape-rendering="crispEdges" text-rendering="optimizeLegibility">\n`,
      body,
      `\n</g>\n</svg>`,
    ].join("");
  }
  const body = gradientDefs(page.ops) + page.ops.map(opToSvg).join("\n");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" version="1.1"`,
    ` width="${n(page.widthMm)}mm" height="${n(page.heightMm)}mm"`,
    ` viewBox="0 0 ${n(page.widthPx)} ${n(page.heightPx)}">`,
    `\n<g shape-rendering="crispEdges" text-rendering="optimizeLegibility">\n`,
    body,
    `\n</g>\n</svg>`,
  ].join("");
}

/**
 * Every page as its own document.
 *
 * SVG has no multi-page concept, so a pack (§12.10) or a tiled set is N files —
 * which is also what "one file per component" in §12.11's export table means.
 * Stitching them into one PDF is the PDF emitter's job, not this one's.
 */
export function pagesToSvg(pages: PlottedPage[], opts?: SvgOptions): string[] {
  return pages.map((p) => pageToSvg(p, opts));
}
