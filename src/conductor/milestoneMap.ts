import type { Sheet } from "../model";
import type { ScheduleResult } from "../engine/schedule/types";
import { newId } from "../model/ids";
import { MAX_MEDIA_BYTES, MEDIA_EDGES, MEDIA_THUMB_EDGE, MilestoneMapSchema, mediaSizeText, type MilestoneMap } from "../model/milestoneMap";
import { bytesToImageSrc, encodePng, imageByteLength, pngScanlines, readImageSrc, readPng, base64ToBytes } from "../output/image";
import { milestoneMapPage, type MilestoneMapLayout } from "../output/milestoneMap";
import type { MeasureText } from "../output/draw";
import { PdfPageError, pdfPageCount, renderPdfPage, type PdfjsLike } from "../io/pdfPages";

/**
 * §6.5 / §6.6 — the logic behind the `map.*` and `media.*` actions, kept out of `actions.ts` so
 * that file holds registrations only.
 *
 * ⚠ The IMAGE half is the one with a platform in it. A picture arrives as a `data:` URL, in any
 * format a browser decodes, and must be STORED as the one form `output/pdf.ts` embeds — an 8-bit
 * RGB PNG with no alpha (`output/image.ts`) — or it shows on screen and vanishes from the PDF,
 * which `conductor/widgetImages.ts` records as the worst outcome this product has produced. So
 * every picture goes through `prepareImage` before it is stored, and a picture that could not be
 * made printable is REFUSED, never stored to be dropped later.
 */

/** A map to act on: the one named, else the one open in the panel, else the first. */
export function resolveMap(sheet: Sheet, mapId: string | undefined, openId: string | null): MilestoneMap | null {
  const maps = sheet.milestoneMaps ?? [];
  if (mapId) return maps.find((m) => m.id === mapId) ?? null;
  return maps.find((m) => m.id === openId) ?? maps[0] ?? null;
}

/** A fresh map with every default — what a first drag creates when the sheet has none yet. */
export function newMap(name = "Milestone map"): MilestoneMap {
  return MilestoneMapSchema.parse({ id: newId("milestoneMap"), name });
}

/** Lay a map out against the schedule as it is now — the one call screen, actions and print share. */
export function layoutMap(sheet: Sheet, derived: ScheduleResult | null, map: MilestoneMap, family: string, measure?: MeasureText, snapshotName?: string): MilestoneMapLayout {
  return milestoneMapPage({ sheet, derived, map, family, measure, snapshotName });
}

// ---------------------------------------------------------------------------
// Pictures — §6.6's media and underlays
// ---------------------------------------------------------------------------

/** A decoded picture that can be re-encoded at a chosen long edge. */
export interface DecodedPicture {
  width: number;
  height: number;
  /** An embeddable PNG data URL at this long edge (never larger than the picture), on `background`. */
  encode: (edge: number) => Promise<string>;
  close: () => void;
}

export interface PictureDeps {
  /** Picture bytes → something that can be re-encoded, or null where this platform has no canvas. */
  decode?: (bytes: Uint8Array, type: string) => Promise<DecodedPicture | null>;
  /**
   * One page of a PDF → something that can be re-encoded, or null where this platform has no
   * canvas. Defaults to pdf.js through the lazily loaded `io/pdfjsLoader`. May throw a
   * `PdfPageError` for a page that does not exist, which is said as it is.
   */
  decodePdf?: (bytes: Uint8Array, page: number) => Promise<DecodedPicture | null>;
  /** The per-item cap — `MAX_MEDIA_BYTES`, injectable so a test need not build 10 MB. */
  maxBytes?: number;
}

export interface PreparedPicture {
  src: string;
  width: number;
  height: number;
  bytes: number;
  thumb: string;
  /** Set when what is stored is not what was given — the size it was reduced FROM. */
  original: { type: string; bytes: number; width: number; height: number; page?: number | null } | null;
}

const DATA_URL = /^data:([a-z0-9.+/-]+)?(;[^,]*)?,(.*)$/is;

/** How large a data URL's payload is, in bytes. */
export function dataUrlBytes(src: string): number {
  const m = DATA_URL.exec(src.trim());
  if (!m) return 0;
  const body = m[3];
  if (!/;base64/i.test(m[2] ?? "")) return decodeURIComponent(body).length;
  const pad = body.endsWith("==") ? 2 : body.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((body.length * 3) / 4) - pad);
}

const mb = mediaSizeText;

/**
 * Any picture → the stored copy and its thumbnail, or a sentence saying why not.
 *
 * ⛔ **The cap (`MAX_MEDIA_BYTES`) DOWNSCALES, it does not refuse** — see `model/milestoneMap.ts`.
 * The picture is encoded at each long edge in `MEDIA_EDGES` in turn and the first that fits is
 * kept. An embeddable PNG already under the cap and the largest edge is stored byte for byte.
 */
export async function prepareImage(src: string, deps: PictureDeps = {}, opts: { page?: number } = {}): Promise<PreparedPicture | { error: string }> {
  const cap = deps.maxBytes ?? MAX_MEDIA_BYTES;
  const m = DATA_URL.exec(src.trim());
  if (!m) return { error: "Attach a picture as a data URL (data:image/png;base64,… or data:image/jpeg;base64,…)." };
  const type = (m[1] ?? "").toLowerCase();
  const bytes = dataUrlBytes(src);
  if (type === "application/pdf") return preparePdfPage(src, bytes, opts.page ?? 1, cap, deps);
  if (!type.startsWith("image/")) return { error: `That is ${type || "not a picture"}; attach a PNG, a JPEG or a PDF.` };

  // Already the one printable form, small enough, and no larger than the largest edge: stored as given.
  const png = type === "image/png" ? readImageSrc(src.trim()) : null;
  const decode = deps.decode ?? decodeOnCanvas;
  if (png && bytes <= cap && Math.max(png.width, png.height) <= MEDIA_EDGES[0]) {
    let thumb = "";
    if (Math.max(png.width, png.height) > MEDIA_THUMB_EDGE) {
      const pic = await safeDecode(decode, src);
      if (pic) {
        thumb = await pic.encode(MEDIA_THUMB_EDGE).catch(() => "");
        pic.close();
      }
    }
    return { src: src.trim(), width: png.width, height: png.height, bytes, thumb: thumb && readImageSrc(thumb) ? thumb : "", original: null };
  }

  const pic = await safeDecode(decode, src);
  if (!pic) {
    return {
      error: png
        ? `This PNG is ${mb(bytes)}, over the ${mb(cap)} a picture may take in the file, and it cannot be made smaller here — there is no canvas to resize it with. Attach a smaller copy.`
        : "That picture cannot be read here. Attach a PNG or JPEG — or, where there is no canvas to convert with, a PNG without transparency.",
    };
  }
  return fitUnderCap(pic, { type, bytes, page: null }, cap);
}

/**
 * The stored copy: the largest edge in `MEDIA_EDGES` (never above the picture's own) whose encoding
 * fits under the cap, plus its thumbnail. ⛔ The cap DOWNSCALES; it refuses only when even the
 * smallest edge will not fit.
 */
async function fitUnderCap(pic: DecodedPicture, from: { type: string; bytes: number; page: number | null }, cap: number): Promise<PreparedPicture | { error: string }> {
  try {
    const long = Math.max(pic.width, pic.height);
    // ⚠ Never UPSCALE: the first edge tried is the picture's own when it is smaller than the largest.
    const edges = [Math.min(long, MEDIA_EDGES[0]), ...MEDIA_EDGES.filter((e) => e < Math.min(long, MEDIA_EDGES[0]))];
    for (const edge of edges) {
      const out = await pic.encode(edge);
      const stored = readImageSrc(out);
      // ⚠ Checked, not trusted — a re-encode the PDF writer would still drop is the original defect.
      if (!stored) return { error: "That picture could not be converted into a form the PDF can print." };
      const size = imageByteLength(out);
      if (size > cap) continue;
      const thumb = long > MEDIA_THUMB_EDGE ? await pic.encode(MEDIA_THUMB_EDGE) : "";
      return {
        src: out,
        width: stored.width,
        height: stored.height,
        bytes: size,
        thumb: thumb && readImageSrc(thumb) ? thumb : "",
        original: { type: from.type, bytes: from.bytes, width: pic.width, height: pic.height, ...(from.page !== null ? { page: from.page } : {}) },
      };
    }
    return { error: `Even at ${edges[edges.length - 1]} pixels across, that picture is over the ${mb(cap)} a picture may take in the file.` };
  } finally {
    pic.close();
  }
}

/**
 * §6.6's PDF page — rendered by pdf.js, then stored exactly as a picture is: downscaled under the
 * cap, with a thumbnail. ⚠ The PDF's own bytes are NOT kept (`io/pdfPages.ts` says why); `original`
 * records the page number and how large the PDF was.
 */
async function preparePdfPage(src: string, bytes: number, page: number, cap: number, deps: PictureDeps): Promise<PreparedPicture | { error: string }> {
  const m = DATA_URL.exec(src.trim())!;
  const raw = /;base64/i.test(m[2] ?? "") ? base64ToBytes(m[3]) : decodeURIComponent(m[3]);
  const data = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
  let pic: DecodedPicture | null;
  try {
    pic = await (deps.decodePdf ?? decodePdfOnCanvas)(data, page);
  } catch (e) {
    if (e instanceof PdfPageError) return { error: e.message };
    return { error: "That PDF could not be read — it may be damaged, or protected with a password." };
  }
  if (!pic) return { error: "A PDF page needs a canvas to be turned into a picture, so it can only be attached with the app running." };
  return fitUnderCap(pic, { type: "application/pdf", bytes, page }, cap);
}

/** How many pages a PDF data URL has — what the page picker offers. */
export async function pdfPages(src: string, deps: { pdfjs?: PdfjsLike } = {}): Promise<{ pages: number } | { error: string }> {
  const m = DATA_URL.exec(src.trim());
  if (!m || (m[1] ?? "").toLowerCase() !== "application/pdf") return { error: "That is not a PDF." };
  const raw = /;base64/i.test(m[2] ?? "") ? base64ToBytes(m[3]) : decodeURIComponent(m[3]);
  const data = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
  try {
    const pdfjs = deps.pdfjs ?? (await (await import("../io/pdfjsLoader")).loadPdfjs());
    return { pages: await pdfPageCount(pdfjs, data) };
  } catch {
    return { error: "That PDF could not be read — it may be damaged, or protected with a password." };
  }
}

/**
 * The app's PDF page decoder: pdf.js (loaded on first use — `io/pdfjsLoader.ts`) renders the page
 * onto a canvas at the largest stored edge, and the canvas then goes through the SAME re-encode as
 * any picture. Null where there is no canvas.
 */
async function decodePdfOnCanvas(data: Uint8Array, page: number): Promise<DecodedPicture | null> {
  if (typeof document === "undefined" && typeof OffscreenCanvas !== "function") return null;
  const pdfjs = await (await import("../io/pdfjsLoader")).loadPdfjs();
  const rendered = await renderPdfPage(pdfjs, data, page, MEDIA_EDGES[0], (width, height) => {
    const canvas = typeof document !== "undefined" ? Object.assign(document.createElement("canvas"), { width, height }) : new OffscreenCanvas(width, height);
    return { canvas, context: canvas.getContext("2d") };
  });
  if (typeof createImageBitmap !== "function") return null;
  return pictureFromBitmap(await createImageBitmap(rendered.canvas as CanvasImageSource));
}

/** Render page 1 of a PDF data URL into a PNG data URL (used by Revision Watch thumbnail refresh). */
export async function renderPdfFirstPageDataUrl(src: string): Promise<string | null> {
  const m = DATA_URL.exec(src.trim());
  if (!m || (m[1] ?? "").toLowerCase() !== "application/pdf") return null;
  if (typeof document === "undefined" && typeof OffscreenCanvas !== "function") return null;
  try {
    const raw = /;base64/i.test(m[2] ?? "") ? base64ToBytes(m[3]) : decodeURIComponent(m[3]);
    const data = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
    const pdfjs = await (await import("../io/pdfjsLoader")).loadPdfjs();
    const rendered = await renderPdfPage(pdfjs, data, 1, MEDIA_EDGES[1] ?? MEDIA_EDGES[0], (width, height) => {
      const canvas =
        typeof document !== "undefined"
          ? Object.assign(document.createElement("canvas"), { width, height })
          : new OffscreenCanvas(width, height);
      return { canvas, context: canvas.getContext("2d") };
    });
    const c = rendered.canvas as HTMLCanvasElement;
    if (typeof c.toDataURL === "function") return c.toDataURL("image/png");
    return null;
  } catch {
    return null;
  }
}

async function safeDecode(decode: NonNullable<PictureDeps["decode"]>, src: string): Promise<DecodedPicture | null> {
  const m = DATA_URL.exec(src.trim());
  if (!m) return null;
  try {
    const raw = /;base64/i.test(m[2] ?? "") ? base64ToBytes(m[3]) : decodeURIComponent(m[3]);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return await decode(bytes, (m[1] ?? "").toLowerCase());
  } catch {
    return null;
  }
}

/**
 * The browser's decoder and a canvas, composited onto white — `widgetImages.ts`'s `flattenOnCanvas`
 * and `OutputSettings.tsx`'s `normaliseImage`, for a picture that must be re-encodable at several
 * sizes rather than one. Null where there is no canvas at all (an agent running headless).
 */
async function decodeOnCanvas(bytes: Uint8Array, type: string): Promise<DecodedPicture | null> {
  if (typeof createImageBitmap !== "function") return null;
  return pictureFromBitmap(await createImageBitmap(new Blob([bytes as BlobPart], { type })));
}

/** A decoded bitmap as a `DecodedPicture` — re-encoded at any edge, composited onto white. */
function pictureFromBitmap(bitmap: ImageBitmap): DecodedPicture {
  return {
    width: bitmap.width,
    height: bitmap.height,
    close: () => bitmap.close?.(),
    encode: async (edge) => {
      const long = Math.max(bitmap.width, bitmap.height);
      const k = long > edge ? edge / long : 1;
      const width = Math.max(1, Math.round(bitmap.width * k));
      const height = Math.max(1, Math.round(bitmap.height * k));
      const offscreen = typeof OffscreenCanvas === "function" ? (new OffscreenCanvas(width, height).getContext("2d") as OffscreenCanvasRenderingContext2D | null) : null;
      const c = offscreen ?? (typeof document !== "undefined" ? Object.assign(document.createElement("canvas"), { width, height }).getContext("2d") : null);
      if (!c) throw new Error("No 2D canvas context is available to prepare the picture.");
      // Painting the background FIRST is what removes the alpha without a black fringe.
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, width, height);
      c.drawImage(bitmap, 0, 0, width, height);
      const rgba = c.getImageData(0, 0, width, height).data;
      const rgb = new Uint8Array(width * height * 3);
      for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
        rgb[j] = rgba[i];
        rgb[j + 1] = rgba[i + 1];
        rgb[j + 2] = rgba[i + 2];
      }
      let deflated: string | undefined;
      if (typeof CompressionStream === "function") {
        const packed = new Uint8Array(await new Response(new Blob([pngScanlines(rgb, width, height) as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
        let s = "";
        for (let i = 0; i < packed.length; i += 0x8000) s += String.fromCharCode(...packed.subarray(i, i + 0x8000));
        deflated = s;
      }
      return bytesToImageSrc(encodePng(rgb, width, height, deflated));
    },
  };
}

/** A PNG data URL's pixel size, or null — for a caller that must not trust a stored width. */
export function pngSize(src: string): { width: number; height: number } | null {
  const m = /^data:image\/png;base64,(.*)$/s.exec(src.trim());
  if (!m) return null;
  const png = readPng(base64ToBytes(m[1]));
  return png ? { width: png.width, height: png.height } : null;
}
