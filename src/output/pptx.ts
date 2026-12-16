/**
 * Editable OOXML slide presentation (`.pptx`) backend — `spec.md` §12.11, `plan.md` A9.
 *
 * Pure: a display list (`PlottedPage[]`) in, zipped OOXML presentation bytes out.
 * Zero third-party dependencies — reuses `zipFiles` from `./zip` so notice and
 * bundle audits stay unchanged.
 *
 * Every primitive (`rect`, `line`, `polygon`, `polyline`, `circle`, `text`, `image`)
 * is emitted as a native editable slide object (shape, connector, freeform vector
 * path, text box, or embedded picture) in exact display-list paint order.
 */

import { IMAGE_DATA_URI, base64ToBytes } from "./image";
import type { CircleOp, DrawLayer, DrawOp, Gradient, LineCap, PlottedPage, PolygonOp, PolylineOp, RectOp, TextOp } from "./draw";
import { zipFiles } from "./zip";

const EMU_PER_MM = 36000;
const MM_PER_INCH = 25.4;
const PT_PER_INCH = 72;

const LAYER_PREFIX: Record<DrawLayer, string> = {
  chrome: "Chrome",
  grid: "Grid",
  timescale: "Timescale",
  links: "Links",
  bars: "Bars",
  annotations: "Annotations",
};

function shapeName(op: DrawOp, base: string, id: number): string {
  return op.layer ? `${LAYER_PREFIX[op.layer]} — ${base} ${id}` : `${base} ${id}`;
}

export interface PptxOptions {
  title?: string;
  author?: string;
  /** Fixed timestamp for deterministic zip output; defaults to the ZIP module's epoch. */
  date?: Date;
}

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

interface ParsedColor {
  hex: string;
  alpha: number;
}

function parseColor(raw: string | undefined, opacity = 1): ParsedColor | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (!s || s === "none" || s === "transparent") return null;

  let r = 0;
  let g = 0;
  let b = 0;
  let a = 1;

  if (s.startsWith("#")) {
    const h = s.slice(1);
    if (h.length === 3) {
      r = parseInt(h[0] + h[0], 16);
      g = parseInt(h[1] + h[1], 16);
      b = parseInt(h[2] + h[2], 16);
    } else if (h.length === 6) {
      r = parseInt(h.slice(0, 2), 16);
      g = parseInt(h.slice(2, 4), 16);
      b = parseInt(h.slice(4, 6), 16);
    } else if (h.length === 8) {
      r = parseInt(h.slice(0, 2), 16);
      g = parseInt(h.slice(2, 4), 16);
      b = parseInt(h.slice(4, 6), 16);
      a = parseInt(h.slice(6, 8), 16) / 255;
    } else {
      return null;
    }
  } else {
    const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(s);
    if (!m) return null;
    r = Math.max(0, Math.min(255, Math.round(Number(m[1]))));
    g = Math.max(0, Math.min(255, Math.round(Number(m[2]))));
    b = Math.max(0, Math.min(255, Math.round(Number(m[3]))));
    a = m[4] !== undefined ? Math.max(0, Math.min(1, Number(m[4]))) : 1;
  }

  if (![r, g, b, a].every(Number.isFinite)) return null;
  const effAlpha = Math.max(0, Math.min(1, a * opacity));
  if (effAlpha <= 0) return null;
  const hex = [r, g, b].map((v) => v.toString(16).padStart(2, "0").toUpperCase()).join("");
  return { hex, alpha: effAlpha };
}

function colorXml(c: ParsedColor): string {
  if (c.alpha < 0.999) {
    const val = Math.max(1, Math.min(100000, Math.round(c.alpha * 100000)));
    return `<a:srgbClr val="${c.hex}"><a:alpha val="${val}"/></a:srgbClr>`;
  }
  return `<a:srgbClr val="${c.hex}"/>`;
}

function fillXml(fill: string | undefined, gradient: Gradient | undefined, opacity = 1): string {
  if (gradient) {
    const c0 = parseColor(gradient.from, opacity);
    const c1 = parseColor(gradient.to, opacity);
    if (c0 && c1) {
      const deg = (Math.atan2(gradient.y1 - gradient.y0, gradient.x1 - gradient.x0) * 180) / Math.PI;
      const ang = ((Math.round(deg * 60000) % 21600000) + 21600000) % 21600000;
      return `<a:gradFill><a:gsLst><a:gs pos="0">${colorXml(c0)}</a:gs><a:gs pos="100000">${colorXml(c1)}</a:gs></a:gsLst><a:lin ang="${ang}" scaled="1"/></a:gradFill>`;
    }
  }
  const c = parseColor(fill, opacity);
  return c ? `<a:solidFill>${colorXml(c)}</a:solidFill>` : "<a:noFill/>";
}

function lineCapXml(cap: LineCap | undefined): string {
  if (cap === "round") return ' cap="rnd"';
  if (cap === "square") return ' cap="sq"';
  return ' cap="flat"';
}

function lineXml(
  stroke: string | undefined,
  strokeWidthPx: number | undefined,
  avgScale: number,
  opacity = 1,
  dash?: number[],
  cap?: LineCap,
  arrow?: boolean,
): string {
  const c = parseColor(stroke, opacity);
  if (!c) return "<a:ln><a:noFill/></a:ln>";
  const widthEmu = Math.max(6350, Math.round((strokeWidthPx ?? 1) * avgScale));
  const dashName =
    dash && dash.length > 0 ? (dash[0] <= (strokeWidthPx ?? 1) * 1.5 ? "dot" : "dash") : null;
  const dashXml = dashName ? `<a:prstDash val="${dashName}"/>` : "<a:prstDash val=\"solid\"/>";
  const tailXml = arrow ? '<a:tailEnd type="triangle" w="med" len="med"/>' : "";
  return `<a:ln w="${widthEmu}"${lineCapXml(cap)}><a:solidFill>${colorXml(c)}</a:solidFill>${dashXml}${tailXml}</a:ln>`;
}

interface MediaAsset {
  filename: string;
  ext: "png" | "jpeg";
  data: Uint8Array;
  rId: string;
}

function decodeImageDataUri(src: string): { ext: "png" | "jpeg"; data: Uint8Array } | null {
  const pngMatch = IMAGE_DATA_URI.exec(src);
  if (pngMatch) {
    const latin1 = base64ToBytes(pngMatch[1]);
    const data = new Uint8Array(latin1.length);
    for (let i = 0; i < latin1.length; i++) data[i] = latin1.charCodeAt(i);
    return { ext: "png", data };
  }
  const jpgMatch = /^data:image\/(jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(src);
  if (jpgMatch) {
    const latin1 = base64ToBytes(jpgMatch[2]);
    const data = new Uint8Array(latin1.length);
    for (let i = 0; i < latin1.length; i++) data[i] = latin1.charCodeAt(i);
    return { ext: "jpeg", data };
  }
  return null;
}

function emu(val: number): number {
  return Number.isFinite(val) ? Math.round(val) : 0;
}

function posEmu(val: number): number {
  return Math.max(1, emu(val));
}

function customPathShape(
  id: number,
  name: string,
  points: [number, number][],
  sx: number,
  sy: number,
  avgScale: number,
  closed: boolean,
  fill: string | undefined,
  gradient: Gradient | undefined,
  stroke: string | undefined,
  strokeWidth: number | undefined,
  opacity: number | undefined,
  dash: number[] | undefined,
  cap: LineCap | undefined,
  arrow: boolean | undefined,
): string {
  if (points.length < 2) return "";
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const offX = emu(minX * sx);
  const offY = emu(minY * sy);
  const extCx = posEmu((maxX - minX) * sx);
  const extCy = posEmu((maxY - minY) * sy);

  const cmds: string[] = [];
  for (let i = 0; i < points.length; i++) {
    const px = Math.max(0, emu((points[i][0] - minX) * sx));
    const py = Math.max(0, emu((points[i][1] - minY) * sy));
    const tag = i === 0 ? "moveTo" : "lnTo";
    cmds.push(`<a:${tag}><a:pt x="${px}" y="${py}"/></a:${tag}>`);
  }
  if (closed) cmds.push("<a:close/>");

  const fXml = closed ? fillXml(fill, gradient, opacity) : "<a:noFill/>";
  const lXml = lineXml(stroke, strokeWidth, avgScale, opacity, dash, cap, arrow);

  return [
    "<p:sp>",
    `<p:nvSpPr><p:cNvPr id="${id}" name="${xmlEsc(name)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`,
    "<p:spPr>",
    `<a:xfrm><a:off x="${offX}" y="${offY}"/><a:ext cx="${extCx}" cy="${extCy}"/></a:xfrm>`,
    `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="${extCx}" b="${extCy}"/><a:pathLst><a:path w="${extCx}" h="${extCy}">${cmds.join("")}</a:path></a:pathLst></a:custGeom>`,
    fXml,
    lXml,
    "</p:spPr>",
    "</p:sp>",
  ].join("");
}

function renderRect(op: RectOp, id: number, sx: number, sy: number, avgScale: number): string {
  const x = emu(op.x * sx);
  const y = emu(op.y * sy);
  const cx = posEmu(op.w * sx);
  const cy = posEmu(op.h * sy);
  const minDim = Math.max(1, Math.min(op.w, op.h));
  const prst =
    op.radius && op.radius > 0
      ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.min(50000, Math.round((op.radius / minDim) * 100000))}"/></a:avLst></a:prstGeom>`
      : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';

  return [
    "<p:sp>",
    `<p:nvSpPr><p:cNvPr id="${id}" name="${xmlEsc(shapeName(op, "Rect", id))}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`,
    "<p:spPr>",
    `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`,
    prst,
    fillXml(op.fill, op.gradient, op.opacity),
    lineXml(op.stroke, op.strokeWidth, avgScale, op.opacity, op.dash, op.cap),
    "</p:spPr>",
    "</p:sp>",
  ].join("");
}

function renderCircle(op: CircleOp, id: number, sx: number, sy: number, avgScale: number): string {
  const x = emu((op.cx - op.r) * sx);
  const y = emu((op.cy - op.r) * sy);
  const cx = posEmu(op.r * 2 * sx);
  const cy = posEmu(op.r * 2 * sy);
  return [
    "<p:sp>",
    `<p:nvSpPr><p:cNvPr id="${id}" name="${xmlEsc(shapeName(op, "Circle", id))}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`,
    "<p:spPr>",
    `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`,
    '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>',
    fillXml(op.fill, op.gradient, op.opacity),
    lineXml(op.stroke, op.strokeWidth, avgScale, op.opacity),
    "</p:spPr>",
    "</p:sp>",
  ].join("");
}

function renderLine(op: Extract<DrawOp, { op: "line" }>, id: number, sx: number, sy: number, avgScale: number): string {
  const x = emu(Math.min(op.x1, op.x2) * sx);
  const y = emu(Math.min(op.y1, op.y2) * sy);
  const cx = posEmu(Math.abs(op.x2 - op.x1) * sx);
  const cy = posEmu(Math.abs(op.y2 - op.y1) * sy);
  const flipH = op.x2 < op.x1 ? ' flipH="1"' : "";
  const flipV = op.y2 < op.y1 ? ' flipV="1"' : "";

  return [
    "<p:cxnSp>",
    `<p:nvCxnSpPr><p:cNvPr id="${id}" name="${xmlEsc(shapeName(op, "Line", id))}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>`,
    "<p:spPr>",
    `<a:xfrm${flipH}${flipV}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`,
    '<a:prstGeom prst="line"><a:avLst/></a:prstGeom>',
    lineXml(op.stroke, op.strokeWidth, avgScale, op.opacity, op.dash, op.cap),
    "</p:spPr>",
    "</p:cxnSp>",
  ].join("");
}

function renderText(op: TextOp, id: number, sx: number, sy: number, ptPerPx: number): string {
  const estWidthPx = op.maxWidth ?? Math.max(op.size * 2, op.text.length * op.size * 0.65);
  const boxHeightPx = Math.max(10, op.size * 1.4);

  let boxXPx = op.x;
  let algn: "l" | "ctr" | "r" = "l";
  if (op.anchor === "middle") {
    boxXPx = op.x - estWidthPx / 2;
    algn = "ctr";
  } else if (op.anchor === "end") {
    boxXPx = op.x - estWidthPx;
    algn = "r";
  }

  let boxYPx = op.y;
  let anchor: "t" | "ctr" | "b" = "t";
  if (op.baseline === "middle") {
    boxYPx = op.y - boxHeightPx / 2;
    anchor = "ctr";
  } else if (op.baseline === "alphabetic") {
    boxYPx = op.y - op.size * 1.05;
    anchor = "b";
  }

  const x = emu(boxXPx * sx);
  const y = emu(boxYPx * sy);
  const cx = posEmu(estWidthPx * sx);
  const cy = posEmu(boxHeightPx * sy);

  // Positive draw angle reads bottom-to-top (CCW); OOXML rot is clockwise in 1/60000 deg.
  const rotAttr = op.angle ? ` rot="${Math.round(-op.angle * 60000)}"` : "";
  const sz = Math.max(100, Math.round(op.size * ptPerPx * 100));
  const boldAttr = (op.weight ?? 400) >= 600 ? ' b="1"' : "";
  const italicAttr = op.italic ? ' i="1"' : "";
  const color = parseColor(op.fill, op.opacity) ?? { hex: "000000", alpha: 1 };

  return [
    "<p:sp>",
    `<p:nvSpPr><p:cNvPr id="${id}" name="${xmlEsc(shapeName(op, "Text", id))}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>`,
    "<p:spPr>",
    `<a:xfrm${rotAttr}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`,
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>',
    "<a:noFill/>",
    "<a:ln><a:noFill/></a:ln>",
    "</p:spPr>",
    "<p:txBody>",
    `<a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${anchor}"/>`,
    "<a:lstStyle/>",
    `<a:p><a:pPr algn="${algn}"/><a:r><a:rPr lang="en-US" sz="${sz}"${boldAttr}${italicAttr} dirty="0"><a:solidFill>${colorXml(color)}</a:solidFill><a:latin typeface="${xmlEsc(op.family)}"/><a:ea typeface="${xmlEsc(op.family)}"/><a:cs typeface="${xmlEsc(op.family)}"/></a:rPr><a:t>${xmlEsc(op.text)}</a:t></a:r></a:p>`,
    "</p:txBody>",
    "</p:sp>",
  ].join("");
}

function buildSlideXml(
  page: PlottedPage,
  mediaStartIndex: number,
  slideNumber: number,
): { slideXml: string; relsXml: string; media: MediaAsset[]; nextMediaIndex: number } {
  const sx = (page.widthMm * EMU_PER_MM) / Math.max(1, page.widthPx);
  const sy = (page.heightMm * EMU_PER_MM) / Math.max(1, page.heightPx);
  const avgScale = (sx + sy) / 2;
  const ptPerPx = (page.heightMm / Math.max(1, page.heightPx)) * (PT_PER_INCH / MM_PER_INCH);

  const shapes: string[] = [];
  const media: MediaAsset[] = [];
  let nextShapeId = 2;
  let nextMedia = mediaStartIndex;

  for (const op of page.ops) {
    const id = nextShapeId++;
    switch (op.op) {
      case "rect":
        shapes.push(renderRect(op, id, sx, sy, avgScale));
        break;
      case "line":
        shapes.push(renderLine(op, id, sx, sy, avgScale));
        break;
      case "polygon": {
        const p = op as PolygonOp;
        shapes.push(
          customPathShape(
            id,
            shapeName(p, "Path", id),
            p.points,
            sx,
            sy,
            avgScale,
            true,
            p.fill,
            p.gradient,
            p.stroke,
            p.strokeWidth,
            p.opacity,
            p.dash,
            p.cap,
            false,
          ),
        );
        break;
      }
      case "polyline": {
        const pl = op as PolylineOp;
        shapes.push(
          customPathShape(
            id,
            shapeName(pl, "Path", id),
            pl.points,
            sx,
            sy,
            avgScale,
            false,
            undefined,
            undefined,
            pl.stroke,
            pl.strokeWidth,
            pl.opacity,
            pl.dash,
            pl.cap,
            pl.arrow,
          ),
        );
        break;
      }
      case "circle":
        shapes.push(renderCircle(op, id, sx, sy, avgScale));
        break;
      case "text":
        shapes.push(renderText(op, id, sx, sy, ptPerPx));
        break;
      case "image": {
        const decoded = decodeImageDataUri(op.src);
        if (!decoded) break;
        const mNum = nextMedia++;
        const rId = `rId${media.length + 2}`;
        const filename = `image${mNum}.${decoded.ext}`;
        media.push({ filename, ext: decoded.ext, data: decoded.data, rId });
        const x = emu(op.x * sx);
        const y = emu(op.y * sy);
        const cx = posEmu(op.w * sx);
        const cy = posEmu(op.h * sy);
        shapes.push(
          [
            "<p:pic>",
            `<p:nvPicPr><p:cNvPr id="${id}" name="${xmlEsc(shapeName(op, "Image", id))}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>`,
            `<p:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>`,
            `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>`,
            "</p:pic>",
          ].join(""),
        );
        break;
      }
    }
  }

  const slideXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
    `<p:cSld name="Slide ${slideNumber}"><p:spTree>` +
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    shapes.join("") +
    "</p:spTree></p:cSld>" +
    '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
    "</p:sld>";

  const relsEntries = [
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>',
    ...media.map(
      (m) =>
        `<Relationship Id="${m.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${m.filename}"/>`,
    ),
  ];
  const relsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relsEntries.join("")}</Relationships>`;

  return { slideXml, relsXml, media, nextMediaIndex: nextMedia };
}

/**
 * Convert plotted display-list pages into an editable `.pptx` OOXML archive.
 */
export function pagesToPptx(pages: readonly PlottedPage[], options: PptxOptions = {}): Uint8Array {
  const effectivePages: readonly PlottedPage[] =
    pages.length > 0
      ? pages
      : [{ index: 1, total: 1, widthPx: 1122, heightPx: 794, widthMm: 297, heightMm: 210, bleedPx: 0, ops: [] }];

  const first = effectivePages[0];
  const sldCx = posEmu(first.widthMm * EMU_PER_MM);
  const sldCy = posEmu(first.heightMm * EMU_PER_MM);
  const sldType = Math.abs(first.widthMm / first.heightMm - 16 / 9) < 0.05 ? ' type="screen16x9"' : "";

  const enc = new TextEncoder();
  const entries: { name: string; data: Uint8Array }[] = [];
  const usedExts = new Set<"png" | "jpeg">();
  let mediaIndex = 1;

  for (let i = 0; i < effectivePages.length; i++) {
    const sNum = i + 1;
    const built = buildSlideXml(effectivePages[i], mediaIndex, sNum);
    mediaIndex = built.nextMediaIndex;
    entries.push({ name: `ppt/slides/slide${sNum}.xml`, data: enc.encode(built.slideXml) });
    entries.push({ name: `ppt/slides/_rels/slide${sNum}.xml.rels`, data: enc.encode(built.relsXml) });
    for (const m of built.media) {
      usedExts.add(m.ext);
      entries.push({ name: `ppt/media/${m.filename}`, data: m.data });
    }
  }

  const imageDefaults = [
    ...(usedExts.has("png") ? ['<Default Extension="png" ContentType="image/png"/>'] : []),
    ...(usedExts.has("jpeg") ? ['<Default Extension="jpeg" ContentType="image/jpeg"/>'] : []),
  ].join("");

  const slideOverrides = effectivePages
    .map(
      (_, i) =>
        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    )
    .join("");

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    imageDefaults +
    '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
    '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
    '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
    '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
    slideOverrides +
    "</Types>";

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
    "</Relationships>";

  const title = xmlEsc(options.title ?? "Amalgative Sequence");
  const author = xmlEsc(options.author ?? "Amalgative Sequence");
  const iso = (options.date ?? new Date(Date.UTC(1980, 0, 1))).toISOString().replace(/\.\d{3}Z$/, "Z");

  const coreXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${title}</dc:title><dc:creator>${author}</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified>` +
    "</cp:coreProperties>";

  const appXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
    `<Application>Amalgative Sequence</Application><Slides>${effectivePages.length}</Slides></Properties>`;

  const sldIds = effectivePages
    .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`)
    .join("");
  const presXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
    '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
    `<p:sldIdLst>${sldIds}</p:sldIdLst>` +
    `<p:sldSz cx="${sldCx}" cy="${sldCy}"${sldType}/>` +
    `<p:notesSz cx="${sldCy}" cy="${sldCx}"/>` +
    "</p:presentation>";

  const slideRels = effectivePages
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`,
    )
    .join("");
  const presRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>' +
    `<Relationship Id="rId${effectivePages.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>` +
    slideRels +
    "</Relationships>";

  const masterXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
    '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    "</p:spTree></p:cSld>" +
    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
    "</p:sldMaster>";

  const masterRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>' +
    "</Relationships>";

  const layoutXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">' +
    '<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    "</p:spTree></p:cSld>" +
    '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
    "</p:sldLayout>";

  const layoutRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>' +
    "</Relationships>";

  const themeXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Sequence">' +
    "<a:themeElements>" +
    '<a:clrScheme name="Sequence"><a:dk1><a:srgbClr val="111827"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>' +
    '<a:dk2><a:srgbClr val="374151"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2>' +
    '<a:accent1><a:srgbClr val="2563EB"/></a:accent1><a:accent2><a:srgbClr val="059669"/></a:accent2>' +
    '<a:accent3><a:srgbClr val="D97706"/></a:accent3><a:accent4><a:srgbClr val="DC2626"/></a:accent4>' +
    '<a:accent5><a:srgbClr val="7C3AED"/></a:accent5><a:accent6><a:srgbClr val="0891B2"/></a:accent6>' +
    '<a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme>' +
    '<a:fontScheme name="Sequence"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>' +
    '<a:fmtScheme name="Sequence"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
    '<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>' +
    '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
    '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>' +
    "</a:fmtScheme></a:themeElements></a:theme>";

  return zipFiles(
    [
      { name: "[Content_Types].xml", data: enc.encode(contentTypesXml) },
      { name: "_rels/.rels", data: enc.encode(rootRelsXml) },
      { name: "docProps/core.xml", data: enc.encode(coreXml) },
      { name: "docProps/app.xml", data: enc.encode(appXml) },
      { name: "ppt/presentation.xml", data: enc.encode(presXml) },
      { name: "ppt/_rels/presentation.xml.rels", data: enc.encode(presRelsXml) },
      { name: "ppt/slideMasters/slideMaster1.xml", data: enc.encode(masterXml) },
      { name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: enc.encode(masterRelsXml) },
      { name: "ppt/slideLayouts/slideLayout1.xml", data: enc.encode(layoutXml) },
      { name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", data: enc.encode(layoutRelsXml) },
      { name: "ppt/theme/theme1.xml", data: enc.encode(themeXml) },
      ...entries,
    ],
    options.date,
  );
}
