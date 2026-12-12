import type { DashboardData } from "../engine/dashboard";
import { DEFAULT_COLOURS } from "../output/dashboardPage";
import { bytesToImageSrc, encodePng, pngScanlines, readImageSrc, readPng } from "../output/image";

/**
 * §12.2 — a text widget's picture, made PRINTABLE before the dashboard is drawn.
 *
 * ⚠⚠ **The defect this closes: a web address showed on screen and vanished from the PDF, and nothing
 * said so.** The screen hands `https://…` to an `<img>`, which fetches it. The PDF writer cannot
 * fetch — `output/` is pure — so `output/pdf.ts`'s `collectImages` embeds only what `readImageSrc`
 * can read out of a `data:` URL, and DROPS the rest without a word. So the fetching happens HERE, in
 * the conductor, at export time: the picture is fetched, checked and turned into the one form the
 * writer embeds, and the widget data handed to `dashboardPages` carries that instead of the address.
 *
 * ⚠ **When it cannot be fetched, the page says WHY, in the widget's notes** — which `dashboardPage`
 * prints under the widget. Today's behaviour (the address kept, the picture missing) is otherwise
 * unchanged: a failed fetch is a sentence on the page, never a failed export.
 *
 * ⚠⚠ **Every note starts "Image not printed:" and puts the reason NEXT, in a few words.** A note is
 * one 8-pt line that `dashboardPage` cuts to the cell's width — about 80 characters in a
 * four-column dashboard. A sentence that named the host first lost its reason to the ellipsis,
 * which is the silent drop again with more words. Keep them short; `IMAGE_NOTE` is the prefix.
 *
 * ⚠⚠ **"A type the PDF writer supports" is narrower than "PNG or JPEG".** `output/image.ts`'s
 * `readPng` takes only 8-bit, non-interlaced, non-palette PNG WITHOUT alpha, because those bytes go
 * into the PDF untouched. A JPEG, or a PNG with transparency (most logos on the web), would be
 * fetched perfectly and then dropped exactly as before. So a PNG that is already embeddable goes
 * straight in, and anything else is FLATTENED onto the widget's card colour through a canvas — the
 * same composite `ui/OutputSettings.tsx`'s `normaliseImage` does for §12.9's logo, for the same
 * reason. Where there is no canvas (a headless agent), the note says it could not be converted.
 *
 * ⚠ **Desktop and web fetch the same way, and neither can do more than a browser can.** There is no
 * Tauri http plugin in `src-tauri/Cargo.toml` and `capabilities/default.json` grants none, so the
 * desktop webview's `fetch` is the webview's own — cross-origin, so the site must allow it (CORS).
 * `tauri.conf.json`'s `csp` is null, so nothing narrower than CORS applies there. A site that does
 * not allow it prints "the site blocked it or could not be reached" on both — a page cannot tell a
 * CORS refusal from an unreachable host. Widening that is a capability change nobody has agreed.
 * The web build adds one refusal the desktop does not have: served over https, it cannot fetch an
 * http:// address at all (mixed content), and says so before trying.
 */

/**
 * The largest picture fetched for a printed dashboard.
 *
 * ⚠ **5 MB, not `image.ts`'s 512 KB `MAX_IMAGE_BYTES`, and the difference is deliberate.** That
 * ceiling is for TEMPLATE data, which syncs and is paid on every open; this is a picture fetched
 * once for one export. A snapshot does keep it (see `snapshot.take`), which is why there is a cap
 * at all — a photo is fine, a video mislabelled as an image is not.
 */
export const MAX_WIDGET_IMAGE_BYTES = 5 * 1024 * 1024;

/** How long one picture may take before the export goes on without it. */
export const WIDGET_IMAGE_TIMEOUT_MS = 15_000;

/** How every note this module prints begins — the reason follows it. */
export const IMAGE_NOTE = "Image not printed:";

/** The long edge a flattened picture is scaled down to — `OutputSettings`' logo ceiling. */
const MAX_FLAT_EDGE = 1200;

/** The media types fetched at all — what a canvas can flatten into the PNG the writer embeds. */
const PRINTABLE_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/pjpeg"]);

export interface WidgetImageDeps {
  /** The fetch to use — injected by tests; the platform's own otherwise. */
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /**
   * Picture bytes → an embeddable `data:image/png` URL, or null when this platform cannot.
   * Defaults to a canvas composite; `null` when there is no canvas.
   */
  flatten?: (bytes: Uint8Array, type: string, background: string) => Promise<string | null>;
  /** False when the platform KNOWS it is offline — the one network failure that can be named. */
  online?: () => boolean;
  /**
   * True when the app is served over https — a browser then refuses any http:// fetch (mixed
   * content) before it leaves the page. Defaults to `location.protocol`; the desktop webview's
   * `tauri:` / `http://tauri.localhost` origin is not https, so there the fetch is attempted.
   */
  secure?: () => boolean;
  timeoutMs?: number;
  maxBytes?: number;
}

/** A widget's picture for print: the source to draw, and — when it will not be there — why. */
export interface PrintableImage {
  src: string;
  note: string | null;
}

class Timeout extends Error {}
class TooLarge extends Error {}

/**
 * One picture, made printable.
 *
 * ⚠ A `data:` URL comes back UNTOUCHED — it was pasted as bytes and is printed as bytes. ⚠ But if the
 * writer cannot embed it (a JPEG, a transparent PNG), it gets a note: that is the same silent drop
 * this module exists to end, arriving by a different door.
 */
export async function printableImage(src: string, deps: WidgetImageDeps = {}): Promise<PrintableImage> {
  const s = src.trim();
  if (/^data:/i.test(s)) {
    return { src, note: readImageSrc(s) ? null : `${IMAGE_NOTE} a pasted image must be a PNG without transparency.` };
  }
  let url: URL | null = null;
  try {
    url = new URL(s);
  } catch {
    url = null;
  }
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) {
    return { src, note: `${IMAGE_NOTE} it is not a web address (https://…).` };
  }
  const target = url;
  const failed = (why: string): PrintableImage => ({ src, note: `${IMAGE_NOTE} ${why}.` });
  const doFetch = deps.fetch ?? (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null);
  if (!doFetch) return failed("this build cannot fetch web addresses");
  // ⚠ Named BEFORE trying: the browser's refusal would arrive as the same bare TypeError as a CORS
  // block, and this one the user can fix themselves by changing the address to https.
  const secure = deps.secure ? deps.secure() : (globalThis as { location?: { protocol?: string } }).location?.protocol === "https:";
  if (secure && target.protocol === "http:") return failed("http:// is blocked on a secure page; use https://");
  const timeoutMs = deps.timeoutMs ?? WIDGET_IMAGE_TIMEOUT_MS;
  const cap = deps.maxBytes ?? MAX_WIDGET_IMAGE_BYTES;

  let got: { type: string; bytes: Uint8Array } | PrintableImage;
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // ⚠ Raced, not merely aborted: an injected or odd fetch that ignores the signal must still not
    // hold the export open. The body is read INSIDE the race — a site can stall mid-picture too.
    got = await Promise.race([
      (async () => {
        const res = await doFetch(target.href, { signal: abort.signal, credentials: "omit", redirect: "follow" });
        if (!res.ok) return failed(res.status === 404 || res.status === 410 ? `the site says it is not there (${res.status})` : res.status === 401 || res.status === 403 ? `the site refused it (${res.status})` : `the site answered with an error (${res.status})`);
        const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
        if (!PRINTABLE_TYPES.has(type)) return failed(type ? `it is ${type}, not a PNG or JPEG` : "the site did not say it is an image");
        const length = Number(res.headers.get("content-length"));
        if (Number.isFinite(length) && length > cap) throw new TooLarge();
        return { type, bytes: await readCapped(res, cap) };
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          abort.abort();
          reject(new Timeout());
        }, timeoutMs);
      }),
    ]);
  } catch (e) {
    if (e instanceof TooLarge) return failed(`it is over ${cap >= 1024 * 1024 ? `${+(cap / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(cap / 1024)} KB`}`);
    if (e instanceof Timeout) return failed(`the site took over ${Math.round(timeoutMs / 1000)} seconds to answer`);
    // ⚠ A CORS refusal and an unreachable host are the SAME TypeError to a page — the browser hides
    // which, on purpose. Offline is the one case the platform will admit to, so it alone is named.
    const offline = deps.online ? !deps.online() : typeof navigator !== "undefined" && navigator.onLine === false;
    return failed(offline ? "this computer is offline" : "the site blocked it or could not be reached");
  } finally {
    clearTimeout(timer);
  }
  if ("note" in got) return got;

  const raw = latin1(got.bytes);
  // Already the one form the writer embeds: straight in, byte for byte, no canvas needed.
  if (got.type === "image/png" && readPng(raw)) return { src: bytesToImageSrc(raw), note: null };
  let flat: string | null = null;
  try {
    flat = await (deps.flatten ?? flattenOnCanvas)(got.bytes, got.type, DEFAULT_COLOURS.card);
  } catch {
    flat = null;
  }
  // ⚠ Checked, not trusted: a flattened picture the writer would still drop is the original defect.
  if (flat && readImageSrc(flat)) return { src: flat, note: null };
  return { src, note: `${IMAGE_NOTE} it was fetched but could not be converted for print here.` };
}

/**
 * Every text widget's picture made printable, and the dashboard data with them substituted in.
 *
 * ⚠ The same address is fetched ONCE however many widgets show it — a logo on every card is one
 * request, not six.
 */
export async function withPrintableImages(data: DashboardData, deps: WidgetImageDeps = {}): Promise<DashboardData> {
  const pending = new Map<string, Promise<PrintableImage>>();
  const widgets = await Promise.all(
    data.widgets.map(async (w) => {
      const d = w.data;
      if (d.kind !== "text" || !d.image) return w;
      let p = pending.get(d.image);
      if (!p) pending.set(d.image, (p = printableImage(d.image, deps)));
      const { src, note } = await p;
      return { ...w, data: { ...d, image: src, notes: note && !d.notes.includes(note) ? [...d.notes, note] : d.notes } };
    }),
  );
  return { ...data, widgets };
}

/** The body, read up to `cap` bytes and no further — a missing `content-length` is not a licence. */
async function readCapped(res: Response, cap: number): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) {
    const all = new Uint8Array(await res.arrayBuffer());
    if (all.length > cap) throw new TooLarge();
    return all;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > cap) {
      await reader.cancel().catch(() => {});
      throw new TooLarge();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Bytes → the one-char-per-byte string `output/image.ts` reads, in slices (a 5 MB spread would overflow the stack). */
function latin1(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
}

/**
 * Any picture a canvas can decode → an 8-bit RGB PNG the writer embeds, composited onto `background`.
 *
 * ⚠ Painting the background FIRST is what removes the alpha without a black fringe — see
 * `ui/OutputSettings.tsx`'s `normaliseImage`, which this mirrors (it takes a `File` and lives in `ui/`,
 * which the conductor may not import). Null where there is no canvas at all.
 */
async function flattenOnCanvas(bytes: Uint8Array, type: string, background: string): Promise<string | null> {
  if (typeof createImageBitmap !== "function") return null;
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
  const long = Math.max(bitmap.width, bitmap.height);
  const k = long > MAX_FLAT_EDGE ? MAX_FLAT_EDGE / long : 1;
  const width = Math.max(1, Math.round(bitmap.width * k));
  const height = Math.max(1, Math.round(bitmap.height * k));
  // ⚠ An OffscreenCanvas that exists but will not give a 2-D context (older WebKit, which the Linux
  // desktop webview is) falls back to a DOM canvas rather than giving up.
  const offscreen = typeof OffscreenCanvas === "function" ? (new OffscreenCanvas(width, height).getContext("2d") as OffscreenCanvasRenderingContext2D | null) : null;
  const c = offscreen ?? (typeof document !== "undefined" ? Object.assign(document.createElement("canvas"), { width, height }).getContext("2d") : null);
  if (!c) {
    bitmap.close?.();
    return null;
  }
  c.fillStyle = background;
  c.fillRect(0, 0, width, height);
  c.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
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
    deflated = latin1(packed);
  }
  return bytesToImageSrc(encodePng(rgb, width, height, deflated));
}
