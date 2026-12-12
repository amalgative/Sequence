/**
 * Embedded images — `spec.md` §12.9's logo, `plan.md` invariant 5 and A8.
 *
 * ⚠⚠ **A LOGO IS TEMPLATE DATA. GENERAL IMAGERY IS NOT, AND THE LINE IS A
 * RULING.** `plan.md` A8 puts document bytes behind a `DocStore`, and D13
 * resolved that store to a distinct product — *"Sequence does document control,
 * the server does document storage"*. Building an asset store here would be the
 * bug. A page-anchored logo is excluded from that boundary because a few
 * kilobytes of branding carried on a template is not a document: it has no
 * revision, no access control and no lifetime of its own, and it belongs to the
 * template exactly as its title and its palette do.
 *
 * That ruling is what `MAX_IMAGE_BYTES` enforces. It is not a guess at what
 * looks reasonable — it is the boundary made checkable. An image large enough to
 * need storage is one this feature must refuse rather than quietly become the
 * DocStore nobody agreed to build.
 *
 * ⚠ **Only 8-bit, non-interlaced, non-palette PNG without alpha is embeddable,
 * and that is not a limitation of taste.** A PNG's `IDAT` is a zlib stream whose
 * per-scanline filtering is *exactly* PDF's `/FlateDecode` with `/Predictor 15`,
 * so those bytes go into the file untouched — no inflate, no re-encode, no
 * compressor shipped, and therefore no new licence obligation in
 * `notices.ts` (`output/pdf.ts`'s standing reason for hand-writing things).
 * Alpha would need an `/SMask` built from decompressed samples, and a palette an
 * `/Indexed` space; both mean inflating here, in a module that must stay pure
 * and synchronous. So the AUTHORING step normalises instead — see
 * `ui/OutputSettings.tsx`, where a canvas exists and this constraint is met
 * before the bytes are ever stored.
 */

/** The stored form: a `data:image/png;base64,…` URI on the annotation. */
export const IMAGE_DATA_URI = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;

/**
 * The ceiling on a stored image, in bytes of encoded PNG.
 *
 * ⚠ **512 KB, and the number is doing real work.** A template is workspace data
 * that syncs, so an unbounded base64 image is a payload nobody agreed to send —
 * and every reader of the template pays it on every open. A logo that will not
 * fit in half a megabyte is not a logo, it is the imagery A8 puts in a document
 * store. ⚠ Surfaced, never silently applied: invariant 8.
 */
export const MAX_IMAGE_BYTES = 512 * 1024;

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * base64 → a latin-1 string, one character per byte.
 *
 * ⚠ Hand-written rather than `atob` or `Buffer`: this module is imported by the
 * pure output pipeline, which runs in a browser, in a Tauri webview and in a
 * node test, and neither global exists in all three. Twenty lines beats a
 * platform check that is wrong in exactly one of them.
 *
 * ⚠ Returns a STRING, not a `Uint8Array`, because that is what `pdf.ts` builds
 * its document out of — one char per byte, so offsets counted in characters are
 * offsets counted in bytes.
 */
export function base64ToBytes(b64: string): string {
  let out = "";
  let acc = 0;
  let bits = 0;
  for (const ch of b64) {
    if (ch === "=") break;
    const v = B64.indexOf(ch);
    if (v < 0) continue;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((acc >> bits) & 0xff);
    }
  }
  return out;
}

export interface EmbeddedPng {
  width: number;
  height: number;
  /** 1 for greyscale, 3 for RGB — PDF's `/Colors`. */
  colors: number;
  /** The concatenated `IDAT` payload, one char per byte. */
  data: string;
}

const u32 = (s: string, at: number): number =>
  ((s.charCodeAt(at) << 24) | (s.charCodeAt(at + 1) << 16) | (s.charCodeAt(at + 2) << 8) | s.charCodeAt(at + 3)) >>> 0;

/**
 * A PNG's dimensions and its raw compressed scanlines, or `null` when the file
 * is not one this can embed.
 *
 * ⚠⚠ **Returning null is the important half, and it must never be silent at the
 * call site.** A logo that vanishes from a client's PDF while the preview shows
 * it is the worst outcome this feature can produce — worse than refusing the
 * image at all — so the authoring step normalises every image into this shape
 * BEFORE storing it, and `plot.ts` draws a visible placeholder rather than
 * nothing if one ever gets past that.
 */
export function readPng(bytes: string): EmbeddedPng | null {
  // The 8-byte signature. Anything else is not a PNG, whatever it is called.
  if (bytes.length < 8) return null;
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) if (bytes.charCodeAt(i) !== sig[i]) return null;

  let at = 8;
  let width = 0;
  let height = 0;
  let colors = 0;
  let data = "";
  let sawHeader = false;

  while (at + 8 <= bytes.length) {
    const len = u32(bytes, at);
    const type = bytes.slice(at + 4, at + 8);
    const body = at + 8;
    if (body + len > bytes.length) return null;

    if (type === "IHDR") {
      width = u32(bytes, body);
      height = u32(bytes, body + 4);
      const bitDepth = bytes.charCodeAt(body + 8);
      const colorType = bytes.charCodeAt(body + 9);
      const interlace = bytes.charCodeAt(body + 12);
      // ⚠ Every one of these is a case whose bytes CANNOT go straight into a
      // PDF: 16-bit needs re-sampling, a palette needs /Indexed, alpha needs an
      // /SMask, and interlacing reorders the scanlines the predictor assumes.
      if (bitDepth !== 8 || interlace !== 0) return null;
      if (colorType === 0) colors = 1;
      else if (colorType === 2) colors = 3;
      else return null;
      sawHeader = true;
    } else if (type === "IDAT") {
      // ⚠ CONCATENATED, not "the first one". An encoder may split the zlib
      // stream across any number of IDAT chunks at any boundary, and taking one
      // gives a truncated stream that some readers render as half an image and
      // others refuse outright.
      data += bytes.slice(body, body + len);
    } else if (type === "IEND") {
      break;
    }
    // 4 bytes of CRC follow every chunk body.
    at = body + len + 4;
  }

  if (!sawHeader || !data || width <= 0 || height <= 0) return null;
  return { width, height, colors, data };
}

/** The PNG behind a stored data URI, or `null` if it is not embeddable. */
export function readImageSrc(src: string): EmbeddedPng | null {
  const m = IMAGE_DATA_URI.exec(src.trim());
  if (!m) return null;
  return readPng(base64ToBytes(m[1]));
}

/** The encoded byte length of a stored data URI — what `MAX_IMAGE_BYTES` caps. */
export function imageByteLength(src: string): number {
  const m = IMAGE_DATA_URI.exec(src.trim());
  if (!m) return 0;
  const b64 = m[1];
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
}

// ---------------------------------------------------------------------------
// Encoding — the authoring side of the same boundary
// ---------------------------------------------------------------------------

/**
 * RGB samples → a PNG this module can read back.
 *
 * ⚠⚠ **Why encode at all, when a canvas has `toDataURL('image/png')`?** Because
 * a canvas is RGBA and its encoder says so: the PNG it produces is colour type
 * 6, which is precisely the one form `readPng` must refuse, since alpha needs an
 * `/SMask` built from decompressed samples. Normalising by round-tripping
 * through the browser's encoder would produce a file the PDF path then drops —
 * the logo appearing in the preview and vanishing from the deliverable, which is
 * the worst outcome this feature can produce. So the authoring step composites
 * onto the page and hands the RGB here, and the stored bytes are embeddable BY
 * CONSTRUCTION rather than by hope.
 *
 * ⚠ **Deflate STORED blocks — no compressor.** `io/export/zip.ts` set this
 * precedent for the same reason: a dependency is not just bytes, it is a licence
 * obligation reproduced in `src/generated/notices.ts`. Stored blocks are a valid
 * zlib stream, every reader accepts them, and the cost is size — which
 * `MAX_IMAGE_BYTES` was already going to cap. A logo too big to store uncompressed
 * is a logo too big to be template data, and those are the same ruling.
 */
export function encodePng(
  rgb: Uint8Array,
  width: number,
  height: number,
  /**
   * A ready-made zlib stream of the filtered scanlines, when the caller has a
   * real compressor to hand.
   *
   * ⚠ **The UI passes one and this module never asks for it.** A browser has
   * `CompressionStream('deflate')`, which emits exactly the RFC 1950 stream PNG
   * wants — but it is ASYNC, and this module is pure and synchronous because the
   * whole output pipeline is. So the asynchrony stays in the authoring step,
   * where it already exists, and the stored-block path below remains the answer
   * everywhere else. ⚠ It matters: stored blocks would put a modest logo near
   * `MAX_IMAGE_BYTES` on size alone, making the ceiling bite for the wrong reason.
   */
  deflated?: string,
): string {
  if (width <= 0 || height <= 0 || rgb.length < width * height * 3) {
    throw new Error("encodePng: the sample buffer is smaller than the stated image.");
  }

  // Each scanline is prefixed with its filter type. 0 — none — is what keeps
  // `/Predictor 15` on the reading side honest with no work here.
  const raw = pngScanlines(rgb, width, height);

  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].map((b) => String.fromCharCode(b)).join("");
  const be32 = (v: number) =>
    String.fromCharCode((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);

  const ihdr =
    be32(width) + be32(height) + String.fromCharCode(8, 2, 0, 0, 0); // 8-bit, colour type 2 (RGB)

  return (
    png +
    chunk("IHDR", ihdr) +
    chunk("IDAT", deflated ?? zlibStored(raw)) +
    chunk("IEND", "")
  );
}

/**
 * The filtered scanlines `encodePng` would compress — filter byte 0 per row.
 *
 * ⚠ Exported so the authoring step compresses the SAME bytes this module would
 * have stored. Deriving them twice is how the two come to disagree, and the
 * disagreement would be a PNG whose predictor walks the wrong stride: not a
 * failure, a smear.
 */
export function pngScanlines(rgb: Uint8Array, width: number, height: number): Uint8Array {
  const raw = new Uint8Array(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const from = y * width * 3;
    const to = y * (1 + width * 3);
    raw[to] = 0;
    raw.set(rgb.subarray(from, from + width * 3), to + 1);
  }
  return raw;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(s: string): number {
  let c = 0xffffffff;
  for (let i = 0; i < s.length; i++) c = CRC_TABLE[(c ^ s.charCodeAt(i)) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: string): string {
  const len = body.length;
  const be = (v: number) =>
    String.fromCharCode((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  return be(len) + type + body + be(crc32(type + body));
}

/** A valid zlib stream of stored (uncompressed) deflate blocks. */
function zlibStored(data: Uint8Array): string {
  // 0x78 0x01: deflate, 32K window, no preset dictionary — and (0x78<<8|0x01)
  // is divisible by 31, which is the header's own check.
  let out = String.fromCharCode(0x78, 0x01);
  const MAX = 0xffff;
  // ⚠ An EMPTY image still needs one final block, or the stream never terminates
  // and a strict reader reports a truncated file rather than an empty one.
  for (let at = 0; at < data.length || at === 0; at += MAX) {
    const len = Math.min(MAX, data.length - at);
    const last = at + len >= data.length ? 1 : 0;
    out += String.fromCharCode(last, len & 0xff, (len >> 8) & 0xff, ~len & 0xff, (~len >> 8) & 0xff);
    for (let i = 0; i < len; i++) out += String.fromCharCode(data[at + i]);
    if (last) break;
  }
  // Adler-32 of the UNCOMPRESSED bytes, big-endian.
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  const adler = ((b << 16) | a) >>> 0;
  out += String.fromCharCode((adler >>> 24) & 0xff, (adler >>> 16) & 0xff, (adler >>> 8) & 0xff, adler & 0xff);
  return out;
}

const B64_OUT = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** A latin-1 byte string → the stored `data:` URI form. */
export function bytesToImageSrc(bytes: string): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes.charCodeAt(i);
    const b1 = i + 1 < bytes.length ? bytes.charCodeAt(i + 1) : 0;
    const b2 = i + 2 < bytes.length ? bytes.charCodeAt(i + 2) : 0;
    out += B64_OUT[b0 >> 2];
    out += B64_OUT[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? B64_OUT[((b1 & 15) << 2) | (b2 >> 6)] : "=";
    out += i + 2 < bytes.length ? B64_OUT[b2 & 63] : "=";
  }
  return `data:image/png;base64,${out}`;
}
